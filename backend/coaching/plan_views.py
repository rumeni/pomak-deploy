"""Program templates, assigning them and client plans (T2a). Every write locks the collaboration."""

from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from core.views import AlreadySavedConflict, require_object_body
from training.models import Routine, TrainingProgram
from training.progression import changes_in_week
from training.serializers import ProgramWeekSerializer, check_program_targets, has_notes_everywhere
from training.views import create_imported_routines, requested_target

from .models import ClientPlan, ClientPlanDay, ClientPlanVersion, CoachConnection, PlanRequest, ProgramTemplate, ProgramTemplateDay
from .plans import (
    ClientExerciseConfigurationMismatch, assignable_routine, attribute, check_valid_from, copy_routine, kept_workout, payload_hash, plan_routine_ids,
    _day_summary, plan_summary, sequence_slots, prescription_in_week, prescription_of, prior_request, record_request, save_version, tailored_routine, with_contents,
)
from .errors import CollaborationChanged, collaboration_not_found
from .assigned_edits import AssignedWorkoutEditSerializer, edit_assigned_workout, next_occurrence
from .tasks import lock_active
from .views import access_facts, coach_only, display_name

MAX_TEMPLATES = 100
MAX_ASSIGN_CLIENTS = 50


class TemplateDaySerializer(serializers.Serializer):
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    routine_id = serializers.UUIDField()


class TemplateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, trim_whitespace=True)
    notes = serializers.CharField(max_length=1000, required=False, allow_blank=True, default='')
    weeks = serializers.IntegerField(min_value=1, max_value=52, required=False, allow_null=True, default=None)
    # The whole program week by week, as in the athlete's own program; week 1 is the first item.
    program_weeks = ProgramWeekSerializer(many=True, min_length=1, max_length=TrainingProgram.MAX_WEEKS, required=False)
    # Apps from before programs had weeks send only these: the same days every week.
    days = TemplateDaySerializer(many=True, required=False)
    # Chosen by the app, so repeating a request whose response was lost makes one program.
    id = serializers.UUIDField(required=False)
    # `updated_at` the app loaded; an edit of an older copy is refused.
    revision = serializers.DateTimeField(required=False)

    def validate_program_weeks(self, value):
        if value[0]['changes']:
            raise serializers.ValidationError(_('The first week is the starting plan; changes begin with week 2.'))
        return check_program_targets(value)

    def validate(self, attrs):
        if 'program_weeks' not in attrs and 'days' not in attrs:
            raise serializers.ValidationError({'days': _('Pick a workout for at least one day.')})
        if attrs['weeks'] is not None and attrs['weeks'] < len(attrs.get('program_weeks', [])):
            raise serializers.ValidationError({'weeks': _('The program cannot end before its last week.')})
        return attrs

    def validate_days(self, value):
        if not value:
            raise serializers.ValidationError(_('Pick a workout for at least one day.'))
        if len({d['weekday'] for d in value}) != len(value):
            raise serializers.ValidationError(_('One workout per day.'))
        return value


class PlanDaySerializer(serializers.Serializer):
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    # Exactly one: keep a routine already in this plan, copy one of the coach's, or a routine
    # adjusted for this client.
    keep_routine_id = serializers.UUIDField(required=False)
    routine_id = serializers.UUIDField(required=False)
    routine = serializers.DictField(required=False)

    def validate(self, attrs):
        given = [k for k in ('keep_routine_id', 'routine_id', 'routine') if k in attrs]
        if len(given) != 1:
            raise serializers.ValidationError(_('Choose one workout for the day.'))
        return attrs


class PlanVersionSerializer(serializers.Serializer):
    valid_from = serializers.DateField()
    weeks = serializers.IntegerField(min_value=1, max_value=52, required=False, allow_null=True, default=None)
    name = serializers.CharField(max_length=100, trim_whitespace=True, required=False, allow_blank=True, default='')
    reason = serializers.CharField(max_length=300, trim_whitespace=True, required=False, allow_blank=True, default='')
    # Client-made ID; its receipt makes a retry return what the first request did.
    request_id = serializers.UUIDField()
    # The collaboration the editor was opened for.
    connection_id = serializers.UUIDField()
    # Empty: no plan from that date (a pause or the end of the plan).
    days = PlanDaySerializer(many=True)

    def validate_days(self, value):
        if len({d['weekday'] for d in value}) != len(value):
            raise serializers.ValidationError(_('One workout per day.'))
        return value
    # The date is checked only for new work: an exact retry of a done request still succeeds
    # after that day has passed.


class AssignTemplateSerializer(serializers.Serializer):
    # The collaborations chosen in the wizard (not clients): a retry never lands in a newer one.
    connection_ids = serializers.ListField(child=serializers.UUIDField(), min_length=1, max_length=MAX_ASSIGN_CLIENTS)
    start_date = serializers.DateField()
    reason = serializers.CharField(max_length=300, trim_whitespace=True, required=False, allow_blank=True, default='')
    request_id = serializers.UUIDField()


def template_weeks(template, days):
    """The weeks as the app edits them. A deleted workout's day is a rest day. A program from before
    weeks existed has one week and a length: its weeks are written out."""
    weeks = [{'days': [], 'changes': [], 'notes': []} for _week in range(template.program_weeks)]
    for day in days:
        if day.routine.archived_at is None:
            weeks[day.week - 1]['days'].append({'weekday': day.weekday, 'routine_id': str(day.routine_id)})
    for change in template.changes:
        # Saved before RPE could change: no change of it; before workouts and appearances: any.
        weeks[change['week'] - 1]['changes'].append({
            'rpe': '0.0', 'routine_id': None, 'occurrence': None, **{key: value for key, value in change.items() if key != 'week'},
        })
    for note in template.week_notes:
        weeks[note['week'] - 1]['notes'].append({key: value for key, value in note.items() if key != 'week'})
    for _week in range(template.program_weeks, template.weeks or 0):
        weeks.append({'days': weeks[template.program_weeks - 1]['days'], 'changes': [], 'notes': []})
    return weeks


def template_summary(template):
    days = list(template.days.select_related('routine'))
    return {
        'id': str(template.id), 'name': template.name, 'notes': template.notes, 'weeks': template.weeks,
        'days': [
            {'weekday': d.weekday, 'routine': {'id': str(d.routine_id), 'name': d.routine.name,
                                              'archived': d.routine.archived_at is not None}}
            for d in days if d.week == 1
        ],
        'program_weeks': template_weeks(template, days),
        'updated_at': template.updated_at,
    }


def coach_template(request, pk, *, lock=False):
    coach_only(request)
    query = ProgramTemplate.objects.select_for_update() if lock else ProgramTemplate.objects
    template = query.filter(pk=pk, coach=request.user, archived_at__isnull=True).first()
    if template is None:
        raise NotFound()
    return template


def write_template(request, template, data):
    template.name, template.notes, template.weeks = data['name'], data['notes'], data['weeks']
    weeks = data.get('program_weeks')
    if weeks is None:
        template.program_weeks, template.changes, template.week_notes = 1, [], []
        days = [(1, d['weekday'], assignable_routine(request.user, d['routine_id'])) for d in data['days']]
    else:
        template.program_weeks = len(weeks)
        template.changes = [
            {'week': number, 'exercise_id': str(c['exercise_id'].pk) if c['exercise_id'] else None, 'scope': c['scope'],
             'reps': c['reps'], 'weight_kg': f"{c['weight_kg']:.2f}", 'sets': c['sets'], 'seconds': c['seconds'],
             'rpe': f"{c['rpe']:.1f}", **requested_target(c)}
            for number, week in enumerate(weeks, start=1) for c in week['changes']
        ]
        template.week_notes = [
            {'week': number, 'exercise_id': str(n['exercise_id'].pk) if n['exercise_id'] else None, **requested_target(n), 'text': n['text']}
            for number, week in enumerate(weeks, start=1) for n in week.get('notes', [])
        ]
        days = [(number, d['weekday'], d['routine_id']) for number, week in enumerate(weeks, start=1) for d in week['days']]
    template.save()
    template.days.all().delete()
    ProgramTemplateDay.objects.bulk_create([
        ProgramTemplateDay(template=template, week=week, weekday=weekday, routine=routine) for week, weekday, routine in days
    ])


def requested_weeks(weeks) -> list[dict]:
    """The validated weeks in the form of `template_weeks`, to recognise a repeated request."""
    return [{
        'days': sorted(({'weekday': d['weekday'], 'routine_id': str(d['routine_id'].pk)} for d in week['days']), key=lambda d: d['weekday']),
        'changes': [{
            'exercise_id': str(c['exercise_id'].pk) if c['exercise_id'] else None, 'scope': c['scope'], 'reps': c['reps'],
            'weight_kg': f"{c['weight_kg']:.2f}", 'sets': c['sets'], 'seconds': c['seconds'], 'rpe': f"{c['rpe']:.1f}",
            **requested_target(c),
        } for c in week['changes']],
        'notes': [{
            'exercise_id': str(n['exercise_id'].pk) if n['exercise_id'] else None, **requested_target(n), 'text': n['text'],
        } for n in week.get('notes', [])],
    } for week in weeks]


def same_template(template, data) -> bool:
    """Whether a request asks for exactly what the template already is (a repeated save)."""
    saved = template_weeks(template, list(template.days.select_related('routine')))
    return (template.name, template.notes, template.weeks, saved) == (
        data['name'], data['notes'], data['weeks'], requested_weeks(data.get('program_weeks', [])))


def refuse_older_app(template, request):
    """An app that does not know weeks, notes or workout-scoped changes would lose them by saving."""
    if 'program_weeks' not in request.data and template.program_weeks > 1:
        raise ValidationError({'detail': _('This program has several weeks. Update the app to change it.')})
    if not has_notes_everywhere(request.data.get('program_weeks')) and (template.week_notes or any(
            c.get('routine_id') or c.get('occurrence') for c in template.changes)):
        raise ValidationError({'detail': _('This program has notes or changes for single workouts. Update the app to change it.')})


class TemplatesView(APIView):
    def get(self, request):
        coach_only(request)
        templates = ProgramTemplate.objects.filter(coach=request.user, archived_at__isnull=True)
        return Response([template_summary(t) for t in templates])

    @transaction.atomic
    def post(self, request):
        coach_only(request)
        body = require_object_body(request)
        # One save of this coach at a time, so a repeated request finds what the first one made.
        User.objects.select_for_update().filter(pk=request.user.pk).first()
        # A program read from a file brings its workouts, made in the same transaction.
        create_imported_routines(request, body.get('routines'))
        serializer = TemplateSerializer(data=body, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        template = ProgramTemplate.objects.filter(pk=data['id']).first() if 'id' in data else None
        if template is not None:
            if template.coach_id != request.user.pk or template.archived_at is not None:
                raise ValidationError({'id': _('This ID is already taken.')})
            if request.query_params.get('create_only') == '1':
                # Made once (a program read from a file): a repeated request is answered with what the
                # first one saved; anything else would write over what was changed since.
                if not same_template(template, data):
                    raise AlreadySavedConflict()
                return Response(template_summary(template))
            refuse_older_app(template, request)
            write_template(request, template, data)
            extend_assigned_programs(request, template)
            return Response(template_summary(template))
        if ProgramTemplate.objects.filter(coach=request.user, archived_at__isnull=True).count() >= MAX_TEMPLATES:
            raise ValidationError({'detail': _('Archive an old program before adding another one.')})
        template = ProgramTemplate(coach=request.user, **({'id': data['id']} if 'id' in data else {}))
        write_template(request, template, data)
        return Response(template_summary(template), status=status.HTTP_201_CREATED)


class TemplateView(APIView):
    def get(self, request, pk):
        return Response(template_summary(coach_template(request, pk)))

    @transaction.atomic
    def put(self, request, pk):
        require_object_body(request)
        coach_only(request)
        User.objects.select_for_update().filter(pk=request.user.pk).first()
        template = coach_template(request, pk, lock=True)
        serializer = TemplateSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        refuse_older_app(template, request)
        if data.get('revision', template.updated_at) != template.updated_at:
            if same_template(template, data):
                return Response(template_summary(template))
            raise AlreadySavedConflict()
        # Existing prescriptions stay frozen; only new trailing weeks are appended.
        write_template(request, template, data)
        extend_assigned_programs(request, template)
        return Response(template_summary(template))

    def delete(self, request, pk):
        template = coach_template(request, pk)
        template.archived_at = timezone.now()
        template.save(update_fields=['archived_at', 'updated_at'])
        return Response(status=status.HTTP_204_NO_CONTENT)


class TemplateCopyView(APIView):
    """A second program like this one, to change without touching the first or anyone's plan. The
    app makes the ID, so a repeated request makes one copy."""

    class Input(serializers.Serializer):
        id = serializers.UUIDField()
        name = serializers.CharField(max_length=100, trim_whitespace=True)

    @transaction.atomic
    def post(self, request, pk):
        coach_only(request)
        serializer = self.Input(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        User.objects.select_for_update().filter(pk=request.user.pk).first()
        existing = ProgramTemplate.objects.filter(pk=data['id']).first()
        if existing is not None:
            if existing.coach_id != request.user.pk or existing.archived_at is not None or existing.pk == pk:
                raise ValidationError({'id': _('This ID is already taken.')})
            return Response(template_summary(existing))
        source = coach_template(request, pk)
        if ProgramTemplate.objects.filter(coach=request.user, archived_at__isnull=True).count() >= MAX_TEMPLATES:
            raise ValidationError({'detail': _('Archive an old program before adding another one.')})
        copy = ProgramTemplate.objects.create(
            id=data['id'], coach=request.user, name=data['name'], notes=source.notes, weeks=source.weeks,
            program_weeks=source.program_weeks, changes=source.changes, week_notes=source.week_notes,
        )
        ProgramTemplateDay.objects.bulk_create([
            ProgramTemplateDay(template=copy, week=d.week, weekday=d.weekday, routine_id=d.routine_id) for d in source.days.all()
        ])
        return Response(template_summary(copy), status=status.HTTP_201_CREATED)


class TemplateRestoreView(APIView):
    """Undo a deletion."""

    @transaction.atomic
    def post(self, request, pk):
        coach_only(request)
        User.objects.select_for_update().filter(pk=request.user.pk).first()
        template = ProgramTemplate.objects.select_for_update().filter(pk=pk, coach=request.user).first()
        if template is None:
            raise NotFound()
        if template.archived_at is not None:
            if template.days.filter(routine__archived_at__isnull=False).exists():
                raise ValidationError({
                    'detail': _('Restore the archived workouts before restoring this program.'),
                    'code': 'template_has_archived_workouts',
                })
            template.archived_at = None
            template.save(update_fields=['archived_at', 'updated_at'])
        return Response(template_summary(template))


def prescribed_program(template, connection, sources, days):
    """The template for one client: his own copies of the workouts, and each week's numbers worked
    out and frozen. One copy per workout, however many weeks it is in."""
    copies, starting, exercise_ids = {}, {}, {}
    for source_id, source in sources.items():
        copy = with_contents(copy_routine(source, connection.client))
        attribute(connection, copy)
        copies[source_id] = copy
        # Prescribed from the client's copy: same content, his exercise IDs.
        starting[source_id] = prescription_of(copy)
        for mine, theirs in zip(source.exercises.all(), copy.exercises.all(), strict=True):
            exercise_ids[str(mine.exercise_id)] = str(theirs.exercise_id)
    # The client's copies: the same exercise and workout under his own IDs.
    routine_ids = {str(source_id): str(copy.pk) for source_id, copy in copies.items()}

    def mapped(item):
        routine = item.get('routine_id')
        return {**item, 'exercise_id': exercise_ids.get(item['exercise_id']) if item['exercise_id'] is not None else None,
                'routine_id': routine_ids.get(routine) if routine else None}

    def kept(item):
        return ((item['exercise_id'] is None or item['exercise_id'] in exercise_ids)
                and (not item.get('routine_id') or item['routine_id'] in routine_ids))

    changes = [mapped(change) for change in template.changes if kept(change)]
    notes = [mapped(note) for note in template.week_notes if kept(note)]
    return {
        'program_weeks': template.program_weeks, 'changes': changes,
        'days': [
            (d.week, d.weekday, copies[d.routine_id],
             prescription_in_week(starting[d.routine_id], changes_in_week(changes, d.week), copies[d.routine_id].pk,
                                  [n for n in notes if n['week'] == d.week]))
            for d in days
        ],
    }


def extend_assigned_programs(request, template):
    """Append newly populated weeks to the latest live assignment, without replacing its ID.

    New weeks get fresh routine IDs: workouts from replays of the old last week cannot
    be mistaken for completion of the newly added slots, even with older app snapshots.
    Existing prescriptions, individual edits and workout history are never rewritten.
    """
    today = timezone.localdate()
    candidates = ClientPlanVersion.objects.filter(
        template=template, plan__connection__ended_at__isnull=True,
        valid_from__lte=today, program_weeks__lt=template.program_weeks,
    ).values_list('pk', 'plan__connection_id')
    for version_id, connection_id in list(candidates):
        connection = lock_active(connection_id)
        if connection is None:
            continue
        version = ClientPlanVersion.objects.filter(pk=version_id).first()
        if version is None or version.plan.versions.filter(
                valid_from__gt=version.valid_from, valid_from__lte=today).exists():
            continue
        days = list(template.days.filter(week__gt=version.program_weeks, routine__archived_at__isnull=True))
        if not days:
            continue  # An empty draft week does not interrupt the repeating prescription.
        sources = {d.routine_id: assignable_routine(request.user, d.routine_id) for d in days}
        extension = prescribed_program(template, connection, sources, days)
        ClientPlanDay.objects.bulk_create([
            ClientPlanDay(version=version, week=w, weekday=weekday, routine=routine, prescription=prescription)
            for w, weekday, routine, prescription in extension['days']
        ])
        version.program_weeks = max(d.week for d in days)
        version.weeks = template.weeks
        version.changes = [*version.changes, *extension['changes']]
        version.save(update_fields=['program_weeks', 'weeks', 'changes', 'updated_at'])


class AssignTemplateView(APIView):
    """Template → clients → start date. Each client gets his own copies, in his own transaction,
    with a receipt: a retry (also a partial one, after some clients were done) does each client once."""

    def post(self, request, pk):
        require_object_body(request)
        template = coach_template(request, pk)
        serializer = AssignTemplateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        connection_ids = list(dict.fromkeys(data['connection_ids']))
        digest = payload_hash({'template': str(template.pk), 'connection_ids': sorted(map(str, connection_ids)),
                               'start_date': data['start_date'], 'reason': data['reason']})
        mine = set(CoachConnection.objects.filter(coach=request.user, id__in=connection_ids).values_list('id', flat=True))
        done = set(PlanRequest.objects.filter(connection_id__in=mine, request_id=data['request_id'])
                   .values_list('connection_id', flat=True))
        if any(cid not in done for cid in mine):
            check_valid_from(data['start_date'])  # only new work needs a date from today on
        # A workout deleted since is a rest day, as the coach sees it in the program.
        days = list(template.days.filter(routine__archived_at__isnull=True))
        if not days and any(cid not in done for cid in mine):
            raise ValidationError({'days': _('Pick a workout for at least one day.')})
        sources = None
        results = []
        for connection_id in connection_ids:
            try:
                with transaction.atomic():
                    connection = lock_active(connection_id) if connection_id in mine else None
                    if connection is None:
                        # Ended (or never this coach's): nothing goes to whatever is active now.
                        results.append({'connection_id': str(connection_id), 'ok': False, 'error': 'collaboration_changed'})
                        continue
                    if not prior_request(connection, data['request_id'], PlanRequest.Operation.ASSIGN, digest):
                        if sources is None:
                            sources = {d.routine_id: assignable_routine(request.user, d.routine_id) for d in days}
                        save_version(
                            connection, valid_from=data['start_date'], weeks=template.weeks, name=template.name,
                            reason=data['reason'], template=template,
                            **prescribed_program(template, connection, sources, days),
                        )
                        record_request(connection, data['request_id'], PlanRequest.Operation.ASSIGN, digest)
                    results.append({'connection_id': str(connection_id), 'client_id': str(connection.client_id),
                                    'name': display_name(connection.client), 'ok': True})
            except ClientExerciseConfigurationMismatch:
                # Each client is transactional: roll back only this assignment, not the
                # already committed plans of other clients in the same request.
                results.append({
                    'connection_id': str(connection_id), 'client_id': str(connection.client_id),
                    'name': display_name(connection.client), 'ok': False,
                    'error': 'exercise_configuration_changed',
                })
        return Response({'results': results})


def active_connection_for(request, client_id, *, lock=False, expected=None):
    """The coach's active collaboration with this client. A write names the collaboration it is
    meant for (`expected`): if another one is active now (ended and reconnected since), nothing
    is written, so a delayed request can never land in a newer collaboration."""
    coach_only(request)
    query = CoachConnection.objects.filter(coach=request.user, client_id=client_id, ended_at__isnull=True)
    connection_id = query.values_list('id', flat=True).first()
    connection = (lock_active(connection_id) if lock else query.select_related('client__profile').first()) if connection_id else None
    if connection is None:
        if expected is not None:
            raise CollaborationChanged()
        raise collaboration_not_found()
    if expected is not None and connection.id != expected:
        raise CollaborationChanged()
    return connection


def plan_response(connection, *, sequential=False):
    """The plan (or null) with the access facts it was read under."""
    plan = ClientPlan.objects.filter(connection=connection).first()
    return {'access': access_facts(connection), 'plan': plan_summary(plan, sequential=sequential) if plan else None}


class ClientPlanView(APIView):
    def get(self, request, client_id):
        return Response(plan_response(active_connection_for(request, client_id), sequential=request.query_params.get('sequential') == '1'))


class CancelUpcomingPlanSerializer(serializers.Serializer):
    connection_id = serializers.UUIDField()


class CancelUpcomingPlanView(APIView):
    """Cancel only a future assignment; keep current/past plans and workout history."""

    @transaction.atomic
    def post(self, request, client_id, version_id):
        serializer = CancelUpcomingPlanSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        connection = active_connection_for(request, client_id, lock=True, expected=serializer.validated_data['connection_id'])
        plan = ClientPlan.objects.filter(connection=connection).first()
        version = plan.versions.filter(pk=version_id).first() if plan else None
        # Idempotent: a lost response or a concurrent replacement must never cancel another version.
        if version is None:
            return Response(plan_response(connection))
        if version.valid_from <= timezone.localdate():
            raise ValidationError({'detail': _('Only a future plan can be cancelled.')})
        # Leave workout copies and request receipts untouched, including any already logged sessions.
        version.delete()
        return Response(plan_response(connection))


class ClientPlanVersionsView(APIView):
    """A change of the client's plan, valid from today or later (a pause when it has no days)."""

    @transaction.atomic
    def post(self, request, client_id):
        require_object_body(request)
        serializer = PlanVersionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        connection = active_connection_for(request, client_id, lock=True, expected=data['connection_id'])
        sequential = request.query_params.get('sequential') == '1'
        payload = {k: v for k, v in request.data.items() if k != 'request_id'}
        digest = payload_hash({'sequential': True, 'payload': payload} if sequential else payload)
        if prior_request(connection, data['request_id'], PlanRequest.Operation.CHANGE, digest):
            return Response(plan_response(connection, sequential=sequential))
        check_valid_from(data['valid_from'])
        plan = ClientPlan.objects.filter(connection=connection).first()
        kept = plan_routine_ids(plan) if plan else set()
        days, carried = [], {}
        for day in data['days']:
            if 'keep_routine_id' in day:
                routine = Routine.objects.filter(pk=day['keep_routine_id'], owner=connection.client, archived_at__isnull=True).first()
                if day['keep_routine_id'] not in kept or routine is None:
                    raise ValidationError({'days': _('That workout is not part of this plan any more.')})
                if routine.pk not in carried:
                    carried[routine.pk] = kept_workout(connection, plan, routine, data['valid_from'], sequential=sequential)
                routine, prescription = carried[routine.pk]
            elif 'routine_id' in day:
                source = assignable_routine(request.user, day['routine_id'])
                routine = copy_routine(source, connection.client)
                attribute(connection, routine)
                prescription = prescription_of(with_contents(routine))
            else:
                routine = tailored_routine(request, day['routine'], connection.client)
                attribute(connection, routine)
                prescription = prescription_of(with_contents(routine))
            days.append((1, day['weekday'], routine, prescription))
        current_name = plan.versions.order_by('-valid_from').values_list('name', flat=True).first() if plan else None
        save_version(
            connection, valid_from=data['valid_from'], weeks=data['weeks'],
            name=data['name'] or current_name or str(_('Plan')), reason=data['reason'], template=None, days=days,
        )
        record_request(connection, data['request_id'], PlanRequest.Operation.CHANGE, digest)
        return Response(plan_response(connection, sequential=sequential), status=status.HTTP_201_CREATED)


class MyPlanView(APIView):
    """The client's plan from his coach (current collaboration), or null."""

    def get(self, request):
        connection = CoachConnection.objects.filter(client=request.user, ended_at__isnull=True).first()
        plan = ClientPlan.objects.filter(connection=connection).first() if connection else None
        return Response(plan_summary(plan, sequential=request.query_params.get('sequential') == '1') if plan else None)


    @transaction.atomic
    def post(self, request):
        body = require_object_body(request)
        connection = CoachConnection.objects.select_for_update().filter(client=request.user, ended_at__isnull=True).first()
        plan = ClientPlan.objects.filter(connection=connection).first() if connection else None
        if plan is None:
            raise NotFound()
        summary = plan_summary(plan, sequential=True)
        today = summary['today']
        marker = today.get('assigned_slot') if today else None
        if marker is None or body.get('assigned_slot') != marker:
            raise AlreadySavedConflict()
        version = plan.versions.get(pk=marker['version_id'])
        slots = sequence_slots(version)
        week = today['week']
        if not any(d.week > week for d in slots):
            raise ValidationError({'detail': _('There is no next training week.')})
        done = sum(d.week == week for d in slots[:marker['index']])
        version.skipped_weeks[str(week)] = {'at': timezone.now().isoformat(), 'done': done}
        version.save(update_fields=['skipped_weeks', 'updated_at'])
        return Response(plan_summary(plan, sequential=True))


def assigned_week(connection, version_id, week, *, sequential=False):
    """Read the frozen prescription for just one week, within this collaboration."""
    version = ClientPlanVersion.objects.filter(pk=version_id, plan__connection=connection).first() if connection else None
    if version is None or not 1 <= week <= version.program_weeks:
        raise NotFound({'detail': _('Not found.'), 'code': 'assigned_week_not_found'})
    days = version.days.filter(week=week).select_related('routine')
    result = []
    for day in days:
        occurrence = next_occurrence(version, day, sequential=sequential)
        result.append({'weekday': day.weekday, 'routine': _day_summary(day),
                       'editable': occurrence is not None, 'occurrence_date': occurrence})
    return {'week': week, 'revision': version.updated_at, 'days': result}


class MyAssignedWeekView(APIView):
    def get(self, request, version_id, week):
        connection = CoachConnection.objects.filter(client=request.user, ended_at__isnull=True).first()
        return Response(assigned_week(connection, version_id, week, sequential=request.query_params.get('sequential') == '1'))


class ClientAssignedWeekView(APIView):
    def get(self, request, client_id, version_id, week):
        connection = active_connection_for(request, client_id)
        return Response({'access': access_facts(connection), **assigned_week(connection, version_id, week, sequential=request.query_params.get('sequential') == '1')})


class EditAssignedWorkoutView(APIView):
    @transaction.atomic
    def post(self, request, client_id, version_id, week, weekday):
        serializer = AssignedWorkoutEditSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        connection = active_connection_for(request, client_id, lock=True, expected=data['connection_id'])
        edit_assigned_workout(request, connection, version_id, week, weekday, data)
        return Response(plan_response(connection))
