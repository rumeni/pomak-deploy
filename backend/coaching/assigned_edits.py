"""Scoped updates of frozen plan days, not the reusable coach template."""
from copy import deepcopy
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError

from training.models import Exercise, WorkoutSession
from training.serializers import RoutineSetSerializer
from notifications.push import notify
from .models import ClientPlanDay, ClientPlanVersion, PlanRequest
from .plans import (RequestConflict, attribute, client_exercise, payload_hash, prior_request,
                    record_request, routine_from, sequence_order, sequence_slot, sequential_program, version_end)


class AssignedWorkoutEditSerializer(serializers.Serializer):
    connection_id = serializers.UUIDField()
    revision = serializers.DateTimeField()
    request_id = serializers.UUIDField()
    scope = serializers.ChoiceField(choices=['once', 'onward', 'future'])
    exercise_index = serializers.IntegerField(min_value=0, max_value=99)
    exercise_id = serializers.UUIDField()
    replacement_id = serializers.UUIDField(required=False)
    sets = RoutineSetSerializer(many=True, min_length=1, max_length=20)
    confirm_legacy = serializers.BooleanField(default=False)
    occurrence_date = serializers.DateField(required=False)


def scheduled_date(version, day):
    return version.valid_from + timedelta(days=(day.week - 1) * 7 + (day.weekday - version.valid_from.weekday()) % 7)


def effective_end(version):
    ends = [d for d in (version_end(version), version.plan.versions.filter(valid_from__gt=version.valid_from)
                       .order_by('valid_from').values_list('valid_from', flat=True).first()) if d is not None]
    return min(ends) if ends else None


def next_occurrence(version, day, *, today=None, sequential=False, progress=None, repeat=True):
    """The displayed final week is a repeating pattern until the version ends."""
    if not day.routine_id or not day.prescription.get('exercises') or day.routine.archived_at is not None:
        return None
    today = today or timezone.localdate()
    if sequential and sequential_program(version):
        if version.plan.versions.filter(valid_from__gt=version.valid_from, valid_from__lte=today).exists():
            return None
        slots, order = progress if progress is not None else sequence_order(version, today)
        position = next((i for i, candidate in enumerate(slots) if candidate.pk == day.pk), None)
        if position is None:
            return None
        if position < order.position or position in order.ahead:
            if not repeat or day.week != version.program_weeks:
                return None
            last_count = sum(d.week == version.program_weeks for d in slots)
            while position < order.position or position in order.ahead:
                position += last_count
        candidate, logical_week = sequence_slot(version, slots, position)
        if candidate is None or candidate.pk != day.pk:
            return None
        # A stable slot reference for the existing edit protocol, not a deadline.
        return scheduled_date(version, day) + timedelta(weeks=logical_week - day.week)
    date = scheduled_date(version, day)
    if date < today and day.week == version.program_weeks:
        date += timedelta(weeks=((today - date).days + 6) // 7)
    end = effective_end(version)
    return date if date >= today and (end is None or date < end) else None


def editable_day(version, day, *, today=None):
    return next_occurrence(version, day, today=today) is not None


def materialize_repetitions(version, days, selected, occurrence, scope, *, sequential=False):
    """Write the repeated pattern out only when editing it, keeping elapsed occurrences unchanged.

    A one-off edit also needs an untouched following week so the edit cannot become the
    new repeating pattern. The copied prescriptions already contain the final week's numbers.
    """
    if selected.week != version.program_weeks:
        return days, selected
    original_week = version.program_weeks
    target_week = (occurrence - version.valid_from).days // 7 + 1
    last_week = target_week
    end = effective_end(version)
    can_repeat = (version.weeks is None or target_week < version.weeks) if sequential else (end is None or occurrence + timedelta(weeks=1) < end)
    if scope == 'once' and can_repeat:
        last_week += 1
    if last_week <= original_week:
        return days, selected
    # Bound one request even for a very old open-ended assignment.
    if last_week - original_week > 520:
        raise ValidationError({'detail': _('This plan has repeated for too long. Assign a new plan before editing.')})
    pattern = [day for day in days if day.week == original_week]
    copies = []
    for week in range(original_week + 1, last_week + 1):
        for day in pattern:
            prescription = deepcopy(day.prescription)
            if prescription:
                prescription.setdefault('progression_week', original_week)
                if sequential:
                    prescription['sequence_repeat'] = True
            copies.append(ClientPlanDay(version=version, week=week, weekday=day.weekday,
                                        routine=day.routine, prescription=prescription))
    ClientPlanDay.objects.bulk_create(copies)
    version.program_weeks = last_week
    days = list(version.days.select_related('routine'))
    selected = next(d for d in days if d.week == target_week and d.weekday == selected.weekday)
    return days, selected


def json_set(row):
    return {key: str(value) if isinstance(value, Decimal) else value for key, value in row.items()}


def config(item, exercise, confirm):
    if item['measurement'] != exercise.measurement:
        raise ValidationError({'detail': _('The exercise measurement type has changed.')})
    for key in ('load_mode', 'unilateral'):
        value = getattr(exercise, key)
        if item.get(key) is None:
            if not confirm:
                raise ValidationError({'detail': _('Confirm the weight and side configuration of this older plan first.')})
            item[key] = value
        elif item[key] != value:
            raise ValidationError({'detail': _('The exercise configuration has changed. Choose a compatible exercise.')})


def apply_delta(base, desired, target):
    # Preserve progression: modify only the fields the coach changed in the selected week.
    if len(base) != len(target) or any(a['set_type'] != b['set_type'] for a, b in zip(base, target)):
        raise ValidationError({'detail': _('Set layout differs in another week. Edit that workout separately.')})
    result = []
    fields = ('reps_min', 'reps_max', 'weight_kg', 'duration_seconds', 'distance_m', 'rpe')
    for i, new in enumerate(desired):
        if i >= len(base):
            result.append(new)
            continue
        old, current = base[i], target[i]
        row = {**current, 'set_type': new['set_type']}
        for key in fields:
            a, b, c = old.get(key), new.get(key), current.get(key)
            if a == b or (a is not None and b is not None and Decimal(str(a)) == Decimal(str(b))):
                continue
            if a is None or b is None or c is None:
                row[key] = b
            else:
                value = Decimal(str(c)) + Decimal(str(b)) - Decimal(str(a))
                row[key] = str(value) if key in ('weight_kg', 'rpe') else int(value)
        result.append(row)
    serializer = RoutineSetSerializer(data=result, many=True)
    serializer.is_valid(raise_exception=True)
    return [json_set(s) for s in serializer.validated_data]


def edit_assigned_workout(request, connection, version_id, week, weekday, data):
    digest = payload_hash({'version': str(version_id), 'week': week, 'weekday': weekday,
                           'edit': {k: v for k, v in data.items() if k != 'request_id'}})
    if prior_request(connection, data['request_id'], PlanRequest.Operation.CHANGE, digest):
        return
    version = ClientPlanVersion.objects.filter(pk=version_id, plan__connection=connection).first()
    if version is None:
        raise NotFound()
    if version.updated_at != data['revision']:
        raise RequestConflict(_('The plan changed. Reload it before editing.'))
    days = list(version.days.select_related('routine'))
    selected = next((d for d in days if d.week == week and d.weekday == weekday), None)
    today = timezone.localdate()
    sequential = request.query_params.get('sequential') == '1' and sequential_program(version)
    progress = sequence_order(version, today) if sequential else None
    occurrence = next_occurrence(version, selected, today=today, sequential=sequential, progress=progress) if selected is not None else None
    if occurrence is None:
        raise ValidationError({'detail': _('Only a scheduled workout from today onward can be changed.')})
    if data.get('occurrence_date', occurrence) != occurrence:
        raise RequestConflict(_('The workout date changed. Reload it before editing.'))
    days, selected = materialize_repetitions(version, days, selected, occurrence, data['scope'], sequential=sequential)
    progress = sequence_order(version, today) if sequential else None
    week = selected.week
    index = data['exercise_index']
    source = selected.prescription['exercises']
    if index >= len(source) or source[index]['exercise_id'] != str(data['exercise_id']):
        raise RequestConflict(_('The workout changed. Reload it before editing.'))
    group = selected.prescription.get('edit_group', str(selected.routine_id))
    desired = [json_set(s) for s in data['sets']]
    targets = [selected] if data['scope'] == 'once' else [
        d for d in days if d.weekday == weekday
        and d.prescription.get('edit_group', str(d.routine_id)) == group
        and (data['scope'] == 'future' or d.week >= week)
        and (next_occurrence(version, d, today=today, sequential=True, progress=progress, repeat=False) is not None
             if sequential else editable_day(version, d, today=today))]
    replacement = None
    if 'replacement_id' in data:
        replacement = Exercise.objects.filter(pk=data['replacement_id'], archived_at__isnull=True, is_draft=False).first()
        if replacement is None or replacement.owner_id not in (None, request.user.pk):
            raise ValidationError({'detail': _('This exercise is not available.')})
        replacement = client_exercise(replacement, connection.client, request.user)
    copies = {}
    for day in targets:
        if not sequential and scheduled_date(version, day) == today and WorkoutSession.objects.filter(
            owner=connection.client, routine_id=day.routine_id, started_at__date=today).exists():
            raise ValidationError({'detail': _('This workout has already been logged today. Edit a future workout instead.')})
        prescription = deepcopy(day.prescription)
        items = prescription['exercises']
        if index >= len(items) or items[index]['exercise_id'] != source[index]['exercise_id']:
            raise ValidationError({'detail': _('This exercise differs in another week. Edit that workout separately.')})
        exercises = {str(k): e for k, e in Exercise.objects.in_bulk([e['exercise_id'] for e in items]).items()}
        for item in items:
            exercise = exercises.get(item['exercise_id'])
            if exercise is None or exercise.owner_id not in (None, connection.client_id) or exercise.archived_at is not None or exercise.is_draft:
                raise ValidationError({'detail': _('This exercise is not available.')})
            config(item, exercise, data['confirm_legacy'])
        item = items[index]
        item['sets'] = desired if day.pk == selected.pk else apply_delta(source[index]['sets'], desired, item['sets'])
        if replacement:
            config(item, replacement, False)
            item.update(exercise_id=str(replacement.pk), name=replacement.name, name_en=replacement.name_en or '')
            key = (day.routine_id, tuple(e['exercise_id'] for e in items))
            if key not in copies:
                copies[key] = routine_from(prescription, connection.client, notes=prescription.get('notes', day.routine.notes))
                attribute(connection, copies[key])
            # Preserve the identity of workouts already started from this slot.
            # Scope the history to this prescription, not the entire program.
            previous_ids = set(prescription.get('previous_routine_ids', []))
            previous_ids.add(str(day.routine_id))
            prescription['previous_routine_ids'] = sorted(previous_ids)
            day.routine = copies[key]
        prescription['edit_group'] = group
        prescription['individual_edit'] = True
        day.prescription = prescription
        day.save(update_fields=['prescription', 'routine', 'updated_at'])
    version.save(update_fields=['program_weeks', 'updated_at'])
    record_request(connection, data['request_id'], PlanRequest.Operation.CHANGE, digest)
    transaction.on_commit(lambda: notify(connection.client, title='POMAK', body=_('Your coach updated your plan.'), url='/trener', tag=f'plan-{connection.id}'))
