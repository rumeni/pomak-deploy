"""Program templates and client plans (T2a).

A template is the coach's: his routines on weekdays, for a number of weeks (or open-ended).
Assigning it gives the client a plan version valid from a start date, with the client's OWN
copies of the routines, so the template can change later without touching anyone's plan.

A client plan is a history of versions. A change is a new version valid from today or later:
what already happened never changes (a started workout keeps its own snapshot of the plan).
A version for a date that already has one replaces it; the routine copies only that replaced
version used are archived (hidden from the client's list, kept for workouts that point at them).

What the coach prescribed is frozen on each day (`prescription`) when the version is made, apart
from the client's copy he trains with and may edit: the plan's history never changes.

Every request carries a client-made ID with a durable receipt per collaboration (PlanRequest),
kept apart from the versions: a delayed retry never runs again after its version was replaced,
and the same ID with different content is refused.
"""

import hashlib
import json

from datetime import timedelta

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.translation import gettext_lazy as _
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError

from training.models import Exercise, Routine, RoutineExercise, RoutineSet, WorkoutSession
from training.progression import WeekOrder, applies, changed_sets, changes_in_week
from training.serializers import RoutineSerializer

from notifications.push import notify

from .models import ClientPlan, ClientPlanDay, ClientPlanVersion, CoachAssignment, PlanRequest

MAX_PLAN_DAYS_AHEAD = 366


class ClientExerciseConfigurationMismatch(ValidationError):
    """One client's edited copy cannot use the coach's original set prescription."""


class RequestConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = _('This request ID was already used for different content.')
    default_code = 'request_conflict'
PAST_VERSIONS_SHOWN = 5


def assignable_routine(coach, routine_id) -> Routine:
    """One of the coach's active routines that can be given to a client."""
    routine = Routine.objects.filter(pk=routine_id, owner=coach, archived_at__isnull=True).prefetch_related(
        'exercises__sets', 'exercises__exercise',
    ).first()
    if routine is None:
        raise ValidationError({'routine_id': _('Select one of your active workouts.')})
    rows = list(routine.exercises.all())
    if not rows:
        raise ValidationError({'routine_id': _('A workout must contain at least one exercise.')})
    # The coach's private exercises are fine: assigning copies them to the client (client_exercise).
    return routine


def coach_label(user) -> str:
    return (user.profile.display_name.strip() or user.email.split('@')[0])[:80]


def client_exercise(exercise: Exercise, client, coach) -> Exercise:
    """The exercise the client trains with: shared ones as they are, and for a coach's private one
    the client's own copy, labelled with the coach's name. One copy per coach exercise is reused on
    every later assignment; it stays the client's after the collaboration ends."""
    if exercise.owner_id is None or exercise.owner_id == client.pk:
        return exercise
    if exercise.owner_id != coach.pk:
        raise ValidationError({'routine': _('Invalid workout.')})
    copy = Exercise.objects.filter(owner=client, source_exercise=exercise).first()
    if copy is not None:
        # A client's edits are theirs, but the coach's prescribed set fields still use the
        # original measurement and weight units. Different settings make a workout that
        # cannot be logged as prescribed; never silently reinterpret loads or edit the copy.
        if copy.measurement != exercise.measurement:
            raise ClientExerciseConfigurationMismatch({
                'routine': _('The client changed the measurement type for "%(name)s". Ask them to restore the original type before reassigning this workout.') % {'name': copy.name},
            })
        if copy.load_mode != exercise.load_mode:
            raise ClientExerciseConfigurationMismatch({
                'routine': _('The client changed the weight entry mode for "%(name)s". Ask them to restore the original mode before reassigning this workout.') % {'name': copy.name},
            })
        if copy.archived_at is not None:
            copy.archived_at = None
            copy.save(update_fields=['archived_at', 'search_name', 'updated_at'])
        return copy
    return Exercise.objects.create(
        owner=client, source_exercise=exercise, coach_name=coach_label(coach),
        name=exercise.name, aliases=exercise.aliases, equipment=exercise.equipment,
        measurement=exercise.measurement, load_mode=exercise.load_mode, unilateral=exercise.unilateral, muscle=exercise.muscle,
        instructions=exercise.instructions,
    )


def copy_routine(source: Routine, owner) -> Routine:
    """The client's own, independent copy of a coach's routine (private exercises copied too)."""
    clone = Routine.objects.create(owner=owner, name=source.name, notes=source.notes)
    copies = {}
    for item in source.exercises.all():
        if item.exercise_id not in copies:
            copies[item.exercise_id] = client_exercise(item.exercise, owner, source.owner)
        exercise = RoutineExercise.objects.create(
            routine=clone, exercise=copies[item.exercise_id], position=item.position,
            rest_seconds=item.rest_seconds, notes=item.notes, superset=item.superset,
        )
        RoutineSet.objects.bulk_create([
            RoutineSet(
                routine_exercise=exercise, position=s.position, set_type=s.set_type,
                reps_min=s.reps_min, reps_max=s.reps_max, weight_kg=s.weight_kg,
                duration_seconds=s.duration_seconds, distance_m=s.distance_m, rpe=s.rpe,
            ) for s in item.sets.all()
        ])
    return clone


def tailored_routine(request, payload, owner) -> Routine:
    """A routine adjusted for one client (weights, sets, reps), saved as his own."""
    if not isinstance(payload, dict):
        raise ValidationError({'routine': _('Invalid workout.')})
    body = {key: value for key, value in payload.items() if key not in ('id', 'revision', 'program_key')}
    # The client's own exercises are allowed too: a kept plan day already uses his copies.
    serializer = RoutineSerializer(data=body, context={'request': request, 'exercise_owner_id': owner.pk})
    serializer.is_valid(raise_exception=True)
    exercises = serializer.validated_data['exercises']
    if not exercises:
        raise ValidationError({'routine': _('A workout must contain at least one exercise.')})
    copies = {}
    for item in exercises:
        source = item['exercise']
        if source.pk not in copies:
            copies[source.pk] = client_exercise(source, owner, request.user)
        item['exercise'] = copies[source.pk]
    return serializer.save(owner=owner)


def check_valid_from(day):
    today = timezone.localdate()
    if day < today:
        raise ValidationError({'valid_from': _('A plan can change from today on; what already happened stays as it was.')})
    if day > today + timedelta(days=MAX_PLAN_DAYS_AHEAD):
        raise ValidationError({'valid_from': _('Choose a date within a year.')})


def version_end(version):
    """The first day the version no longer applies by its own length (None: open-ended)."""
    return version.valid_from + timedelta(weeks=version.weeks) if version.weeks else None


def version_on(versions, day):
    """The version in effect on `day` (versions sorted by valid_from), or None."""
    current = None
    for version in versions:
        if version.valid_from <= day:
            current = version
    if current is None:
        return None
    end = version_end(current)
    return None if end is not None and day >= end else current


def week_on(version, day) -> int:
    """Which week of the version's program `day` is in; after the last one that week repeats. Weeks
    run from `valid_from`, so a start on a Wednesday leaves no workout of week 1 out."""
    return max(1, min((day - version.valid_from).days // 7 + 1, version.program_weeks))


def plan_day_on(version, day):
    """The plan's entry for a date on which this version applies, or None on a rest day."""
    week = week_on(version, day)
    return next((d for d in version.days.all() if d.week == week and d.weekday == day.weekday()), None)


def prescription_in_week(prescription, week_changes, routine_id=None, week_notes=()) -> dict:
    """A prescribed workout with the sets, reps and weights of one week of the program, and that
    week's notes: the week's and the workout's on the day, an exercise's with the exercise."""
    seen = {}
    exercises = []
    for item in prescription['exercises']:
        seen[item['exercise_id']] = occurrence = seen.get(item['exercise_id'], 0) + 1
        notes = [n['text'] for n in week_notes if n.get('exercise_id') is not None and applies(n, item['exercise_id'], routine_id, occurrence)]
        exercises.append({
            **item, 'sets': changed_sets(item['sets'], item['exercise_id'], week_changes, routine_id, occurrence),
            **({'notes': '\n'.join(filter(None, [item.get('notes', ''), *notes]))} if notes else {}),
        })
    day_notes = [n['text'] for n in week_notes if n.get('exercise_id') is None and n.get('routine_id') in (None, str(routine_id))]
    # Shown with the workout like the routine's own notes; `week_notes` keeps them apart.
    extra = {'week_notes': day_notes, 'notes': '\n'.join(filter(None, [prescription.get('notes', ''), *day_notes]))} if day_notes else {}
    return {**prescription, 'exercises': exercises, **extra}


def plan_routine_ids(plan) -> set:
    return set(ClientPlanDay.objects.filter(version__plan=plan).exclude(routine__isnull=True).values_list('routine_id', flat=True))


def save_version(connection, *, valid_from, weeks, name, reason, template, days, program_weeks=1, changes=()):
    """Create a plan version. `days`: [(week, weekday, client routine, prescription)]. Call with the
    collaboration locked."""
    plan, _created = ClientPlan.objects.get_or_create(connection=connection)
    notify(connection.client, title='POMAK', body=_('Your coach updated your plan.'), url='/trener', tag=f'plan-{connection.id}')
    replaced = set()
    old = plan.versions.filter(valid_from=valid_from).first()
    if old is not None:
        replaced = set(old.days.exclude(routine__isnull=True).values_list('routine_id', flat=True))
        old.delete()
    version = ClientPlanVersion.objects.create(
        plan=plan, valid_from=valid_from, weeks=weeks, name=name, reason=reason,
        template=template, program_weeks=program_weeks, changes=list(changes),
    )
    ClientPlanDay.objects.bulk_create([
        ClientPlanDay(version=version, week=n, weekday=w, routine=r, prescription=p) for n, w, r, p in days
    ])
    # Copies only the replaced version used (not kept by the new one) leave the client's list.
    unused = replaced - plan_routine_ids(plan)
    Routine.objects.filter(pk__in=unused, archived_at__isnull=True).update(archived_at=timezone.now())
    return version


def payload_hash(data) -> str:
    return hashlib.sha256(json.dumps(data, sort_keys=True, default=str, ensure_ascii=False).encode('utf-8')).hexdigest()


def prior_request(connection, request_id, operation, digest):
    """True if this exact request was already done for this collaboration; raises on reuse of the
    ID with different content. Call with the collaboration locked."""
    receipt = PlanRequest.objects.filter(connection=connection, request_id=request_id).first()
    if receipt is None:
        return False
    if receipt.operation != operation or receipt.payload_hash != digest:
        raise RequestConflict()
    return True


def record_request(connection, request_id, operation, digest):
    PlanRequest.objects.create(connection=connection, request_id=request_id, operation=operation, payload_hash=digest)


def kept_workout(connection, plan, routine, valid_from, *, sequential=False):
    """A workout of the plan carried into a change of it: (client routine, prescription).

    What was prescribed is kept, not whatever the client has since changed in his copy. In a program
    with progression the workout continues at the numbers prescribed by `valid_from`: they are
    written into a new workout, since the changed plan starts again from its first week.
    """
    versions = list(plan.versions.prefetch_related('days').order_by('valid_from', 'created_at'))
    holding = [v for v in versions if any(d.routine_id == routine.pk for d in v.days.all())]
    version = version_on(versions, valid_from)
    if version not in holding:
        version = holding[-1]
    by_completion = sequential and sequential_program(version)
    next_day = None
    if by_completion:
        # A future effective date cannot imply future completions. Carry the
        # prescription reached when the coach actually saves the change.
        slots, cursor = sequence_progress(version, min(valid_from, timezone.localdate()))
        next_day, _ = sequence_slot(version, slots, cursor)
        week = next_day.week if next_day else version.program_weeks
    else:
        week = week_on(version, valid_from)
    days = [d for d in version.days.all() if d.routine_id == routine.pk]
    # Prefer the exact upcoming occurrence when the same routine occurs twice.
    # Otherwise use the current week's prescription (or nearest earlier/first).
    day = next_day if next_day and next_day.routine_id == routine.pk else (
        max((d for d in days if d.week <= week), key=lambda d: d.week, default=None) or min(days, key=lambda d: d.week))
    reached = changes_in_week(version.changes, day.prescription.get('progression_week', day.week))
    exercise_ids = {item['exercise_id'] for item in day.prescription.get('exercises', [])}
    if not by_completion and not any(c['exercise_id'] in (None, *exercise_ids) for c in reached):
        return routine, day.prescription
    # A new calendar plan owns its own copy; old occurrence identity belongs
    # to the original version, not to this new schedule.
    prescription = day.prescription
    if by_completion:
        prescription = {key: value for key, value in prescription.items()
                        if key not in ('previous_routine_ids', 'progression_week', 'edit_group', 'individual_edit')}
    prescribed = routine_from(prescription, connection.client, notes=prescription.get('notes', routine.notes) if by_completion else routine.notes)
    attribute(connection, prescribed)
    return prescribed, prescription


def routine_from(prescription, owner, *, notes='') -> Routine:
    """A workout of the client's exactly as prescribed. The prescription names his own exercises."""
    routine = Routine.objects.create(owner=owner, name=prescription['name'], notes=notes)
    for position, item in enumerate(prescription['exercises']):
        exercise = RoutineExercise.objects.create(
            routine=routine, exercise_id=item['exercise_id'], position=position,
            rest_seconds=item['rest_seconds'], notes=item['notes'], superset=item.get('superset'),
        )
        RoutineSet.objects.bulk_create([
            RoutineSet(routine_exercise=exercise, position=i, **planned) for i, planned in enumerate(item['sets'])
        ])
    return routine


def attribute(connection, routine):
    """The client sees which routines his coach gave him."""
    CoachAssignment.objects.create(connection=connection, routine=routine)


def with_contents(routine) -> Routine:
    """The routine reloaded with its exercises and sets, e.g. a copy just written."""
    return Routine.objects.prefetch_related('exercises__exercise', 'exercises__sets').get(pk=routine.pk)


def set_values(planned) -> dict:
    return {
        'set_type': planned.set_type, 'reps_min': planned.reps_min, 'reps_max': planned.reps_max,
        'weight_kg': str(planned.weight_kg) if planned.weight_kg is not None else None,
        'duration_seconds': planned.duration_seconds, 'distance_m': planned.distance_m,
        'rpe': str(planned.rpe) if planned.rpe is not None else None,
    }


def prescription_of(routine) -> dict:
    """The routine as prescribed: name, exercises and planned sets (frozen on the plan day)."""
    return {
        'name': routine.name,
        'notes': routine.notes,
        'exercises': [
            {
                'exercise_id': str(item.exercise_id), 'name': item.exercise.name,
                'name_en': getattr(item.exercise, 'name_en', '') or '', 'measurement': item.exercise.measurement,
                'load_mode': item.exercise.load_mode, 'unilateral': item.exercise.unilateral,
                'rest_seconds': item.rest_seconds, 'notes': item.notes, 'superset': item.superset,
                'sets': [set_values(s) for s in item.sets.all()],
            }
            for item in routine.exercises.all()
        ],
    }


def _day_summary(day):
    """The prescription (history) and, if it still exists, the client's routine to train with."""
    if not day.prescription:
        return None
    usable = day.routine is not None and day.routine.archived_at is None
    return {**day.prescription, 'id': str(day.routine_id) if usable else None}


def sequential_program(version):
    """Assigned templates advance by completion; manually scheduled plans do not.

    Legacy calendar-only materialized repeats stay calendar-based. New
    completion-based repeats are explicitly identified in their prescriptions.
    """
    return (version.template_id is not None or version.program_weeks > 1) and not any(
        day.week > 1 and day.prescription.get('progression_week') == 1 and not day.prescription.get('sequence_repeat')
        for day in version.days.all()
    )


def slot_routine_ids(day):
    """Current and prior routine IDs authorized for this frozen slot."""
    ids = set(day.prescription.get('previous_routine_ids', []))
    if day.routine_id is not None:
        ids.add(str(day.routine_id))
    return ids


def sequence_slots(version):
    # Include unavailable prescriptions so an archived/missing routine never silently skips a slot.
    return [d for d in version.days.all() if d.prescription]


def sequence_slot(version, slots, index):
    """Return the prescribed day and logical week for an absolute zero-based position."""
    if index < len(slots):
        day = slots[index]
        return day, day.week
    last_week = slots[-1].week if slots else version.program_weeks
    last = [d for d in slots if d.week == last_week]
    if not last:
        return None, version.program_weeks
    repeats, offset = divmod(index - len(slots), len(last))
    week = last_week + repeats + 1
    if version.weeks is not None and week > version.weeks:
        return None, version.program_weeks
    return last[offset], week


def sequence_order(version, today):
    """(slots, WeekOrder): replay only finished sessions, once each. The workouts of one training week
    count in any order. New sessions identify their exact slot; sessions without one count for the
    first open workout of the week with that routine. No calendar skip."""
    slots = sequence_slots(version)
    order = WeekOrder([d.week for d in slots])
    if not slots or today < version.valid_from:
        return slots, order
    routine_ids = set().union(*(slot_routine_ids(d) for d in slots))
    sessions = WorkoutSession.objects.filter(
        owner_id=version.plan.connection.client_id, routine_id__in=routine_ids,
        started_at__date__gte=version.valid_from - timedelta(days=1),
        started_at__date__lte=today + timedelta(days=1),
    ).order_by('started_at', 'id').values_list('routine_id', 'started_at', 'utc_offset_minutes', 'plan_snapshot')
    cutoff = None
    if version.skipped_weeks:
        skipped = max(map(int, version.skipped_weeks))
        target = next((i for i, slot in enumerate(slots) if slot.week > skipped), None)
        if target is not None:
            order.position = target
            cutoff = parse_datetime(version.skipped_weeks[str(skipped)]['at'])
    for routine_id, started_at, offset, snapshot in sessions.iterator():
        day = (started_at + timedelta(minutes=offset)).date() if offset is not None else timezone.localtime(started_at).date()
        if not version.valid_from <= day <= today or (cutoff and started_at < cutoff):
            continue
        if sequence_slot(version, slots, order.position)[0] is None:
            break
        marker = snapshot.get('assigned_slot') if isinstance(snapshot, dict) else None
        if marker is not None and (not isinstance(marker, dict) or marker.get('version_id') != str(version.id)
                                   or type(marker.get('index')) is not int):
            continue
        for position in order.open():
            expected, _logical_week = sequence_slot(version, slots, position)
            if marker is not None:
                # A coach may have replaced an exercise since this session started.
                # Accept the old routine only with the matching exact occurrence.
                counts = marker['index'] == position and str(routine_id) in slot_routine_ids(expected)
            else:
                counts = routine_id == expected.routine_id
            if counts:
                order.complete(position)
                break
    return slots, order


def sequence_progress(version, today):
    """(slots, position of the next workout). See `sequence_order`."""
    slots, order = sequence_order(version, today)
    return slots, order.position


def plan_summary(plan, today=None, *, sequential=False):
    """Versions (recent past, current, upcoming) and today's planned routine."""
    today = today or timezone.localdate()
    versions = list(plan.versions.prefetch_related('days__routine').order_by('valid_from', 'created_at'))
    current = version_on(versions, today)
    latest = next((v for v in reversed(versions) if v.valid_from <= today), None)
    sequence = bool(sequential and latest is not None and sequential_program(latest))
    if sequence:
        # A missed calendar week cannot expire an unfinished assigned program.
        current = latest
        slots, order = sequence_order(current, today)
        index = order.position
        next_day, _logical_week = sequence_slot(current, slots, index)
    else:
        index, next_day = 0, None
    past = [v for v in versions if v.valid_from <= today and v is not current]
    shown = past[-PAST_VERSIONS_SHOWN:] + [v for v in versions if v not in past]

    def state(version):
        if version is current:
            return 'current'
        return 'upcoming' if version.valid_from > today else 'past'

    def until(version):
        # Its own length, or the day before the next version starts, whichever is first.
        ends = [] if sequential and sequential_program(version) else [e for e in (version_end(version),) if e]
        later = [v.valid_from for v in versions if v.valid_from > version.valid_from]
        if later:
            ends.append(min(later))
        return min(ends) - timedelta(days=1) if ends else None

    def shown_week(version):
        """This week's of the current version, the first of an upcoming and the last of a past one."""
        if version is current:
            return (next_day.week if next_day else version.program_weeks) if sequence else week_on(version, today)
        return 1 if version.valid_from > today else version.program_weeks

    def summary(version):
        days = list(version.days.all())
        return {
            'id': str(version.id), 'name': version.name, 'reason': version.reason,
            'valid_from': version.valid_from, 'valid_until': until(version),
            'weeks': version.weeks, 'template_id': str(version.template_id) if version.template_id else None,
            'created_at': version.created_at, 'state': state(version),
            # One week, as the app knew it before programs had weeks.
            'week': shown_week(version),
            **({'sequential': True, 'next_weekday': next_day.weekday if next_day else None,
                'sequence_index': index, 'sequence_complete': next_day is None,
                # The training week next_day is in, workout by workout: they can be done in any order.
                'week_slots': [
                    {'weekday': sequence_slot(version, slots, p)[0].weekday, 'index': p, 'done': p not in order.open()}
                    for p in order.week()
                ] if next_day else [],
                'can_skip_week': bool(next_day and any(d.week > next_day.week for d in slots)),
                'skipped_weeks': {k: v['done'] for k, v in version.skipped_weeks.items()}} if version is current and sequence else {}),
            'days': [{'weekday': d.weekday, 'routine': _day_summary(d)} for d in days if d.week == shown_week(version)],
            'program_weeks': [
                [{'weekday': d.weekday, 'name': d.prescription.get('name', '')} for d in days if d.week == week]
                for week in range(1, version.program_weeks + 1)
            ],
        }

    today_day = None
    if current is not None:
        day = next_day if sequence else plan_day_on(current, today)
        week = shown_week(current)
        today_day = {
            'weekday': day.weekday if sequence and day else today.weekday(), 'routine': _day_summary(day) if day else None, 'week': week,
            **({'assigned_slot': {'version_id': str(current.id), 'index': index}} if sequence and day else {}),
            # What this week adds to the client's own copy of the workout when he starts it.
            'changes': changes_in_week(current.changes, day.prescription.get('progression_week', week) if day else week),
        }
    return {
        'id': str(plan.id),
        'today': today_day,
        'current_version_id': str(current.id) if current else None,
        'versions': [summary(v) for v in shown],
    }
