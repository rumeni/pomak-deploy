from datetime import timedelta
from uuid import UUID

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count, Max, Prefetch, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.translation import get_language
from django.utils.translation import gettext_lazy as _
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from core.search import match_rank, search_and_order
from core.views import AlreadySavedConflict, IdempotentCreateMixin, SharedLibraryMixin, require_object_body

from . import programs, progress, stats
from .models import (
    Exercise, ProgramChange, ProgramDay, ProgramNote, Routine, RoutineExercise, ScheduleDay, SessionExercise, TrainingProgram, WorkoutSession,
)
from .progression import WeekOrder
from .serializers import (
    ExerciseSerializer, RoutineSerializer, ScheduleSerializer, SetLogSerializer, TrainingProgramSerializer,
    WorkoutSessionEditSerializer, WorkoutSessionSerializer, has_notes_everywhere,
)

MAX_PREVIOUS_LOOKUP = 50


class ExerciseViewSet(
    IdempotentCreateMixin, SharedLibraryMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
    mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet,
):
    """Zajednička biblioteka + lične vežbe. Pretraga radi i bez kvačica (?q=cucanj)."""

    serializer_class = ExerciseSerializer
    owner_field = 'owner'
    retry_action = 'update'
    shared_readonly_message = _('Exercises from the shared library cannot be changed.')
    http_method_names = ['get', 'post', 'patch', 'delete']

    def get_queryset(self):
        qs = Exercise.visible_to(self.request.user).filter(archived_at__isnull=True)
        params = self.request.query_params
        muscle = params.get('muscle', '')
        focus = params.get('focus', '')
        joint = params.get('joint', '')
        if focus or joint:
            wanted = {key: value for key, value in (('muscle', muscle), ('focus', focus), ('joint', joint)) if value}
            qs = qs.filter(owner__isnull=True, categories__contains=[wanted])
        elif muscle:
            qs = qs.filter(Q(muscle=muscle) | Q(owner__isnull=True, categories__contains=[{'muscle': muscle}]))
        if equipment := params.get('equipment'):
            qs = qs.filter(equipment=equipment)
        return search_and_order(qs, params.get('q', ''))

    def list(self, request, *args, **kwargs):
        query = request.query_params.get('q', '').strip()
        if not query:
            return super().list(request, *args, **kwargs)
        # A search puts the exercise named that way first (the barbell bench press for "bench
        # press"), then its variants; within the same match the shorter name, which is usually
        # the basic exercise, and then the usual order (own first, alphabetical).
        english = get_language() == 'en'
        found = list(self.filter_queryset(self.get_queryset()))

        def key(item):
            index, exercise = item
            shown = (exercise.name_en or exercise.name) if english else exercise.name
            rank = match_rank(query, [exercise.name, exercise.name_en], exercise.aliases.split(','))
            return rank, len(shown), index

        ordered = [exercise for _, exercise in sorted(enumerate(found), key=key)]
        return Response(self.get_serializer(ordered, many=True).data)


def in_current_plan(routine) -> bool:
    """Whether the coach's plan uses this workout now or later (an old plan's copy may be deleted)."""
    from coaching.plans import version_on

    versions = list(routine.coaching_assignment.connection.plan.versions.prefetch_related('days').order_by('valid_from', 'created_at')) \
        if hasattr(routine.coaching_assignment.connection, 'plan') else []
    today = timezone.localdate()
    current = version_on(versions, today)
    return any(
        day.routine_id == routine.pk
        for version in versions if version is current or version.valid_from > today
        for day in version.days.all()
    )


class RoutineViewSet(IdempotentCreateMixin, viewsets.ModelViewSet):
    serializer_class = RoutineSerializer
    owner_field = 'owner'
    retry_action = 'update'
    http_method_names = ['get', 'post', 'put', 'delete']

    def get_queryset(self):
        qs = Routine.objects.filter(owner=self.request.user, archived_at__isnull=True)
        if self.action == 'update':
            qs = qs.select_for_update()
        else:
            qs = qs.select_related('coaching_assignment__connection')
        return (
            qs
            .prefetch_related(
                Prefetch('exercises', queryset=RoutineExercise.objects.select_related('exercise').prefetch_related('sets')),
            )
        )

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        # Lock before comparing the submitted revision and replacing all sets.
        return super().update(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    def perform_update(self, serializer):
        if serializer.instance.from_coach:
            raise PermissionDenied(_('Your coach set this workout. Make a copy if you want one of your own to change.'))
        serializer.save()

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        # Serialize with template saves/restores for this owner.
        User.objects.select_for_update().filter(pk=request.user.pk).first()
        return super().destroy(request, *args, **kwargs)

    def perform_destroy(self, routine):
        from coaching.models import ProgramTemplateDay

        if ProgramTemplateDay.objects.filter(routine=routine, template__coach=routine.owner,
                                             template__archived_at__isnull=True).exists():
            raise PermissionDenied({
                'detail': _('This workout is used in an active program. Remove it from the program before deleting it.'),
                'code': 'routine_in_active_template',
            })
        if routine.from_coach and in_current_plan(routine):
            raise PermissionDenied(_('This workout is part of your coach\'s plan. Ask your coach to change the plan.'))
        routine.archived_at = timezone.now()
        routine.save(update_fields=['archived_at', 'updated_at'])

    @action(detail=True, methods=['post'])
    def restore(self, request, pk=None):
        """Undo a deletion. The days it was planned for kept pointing at it, so they return too."""
        routine = get_object_or_404(Routine, owner=request.user, pk=pk)
        if routine.archived_at is not None:
            routine.archived_at = None
            routine.save(update_fields=['archived_at', 'updated_at'])
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=['post'])
    def duplicate(self, request, pk=None):
        source = self.get_serializer(self.get_object()).data
        payload = {
            'name': (_('%(name)s (copy)') % {'name': source['name']})[:100],
            'notes': source['notes'],
            'exercises': [
                {**item, 'exercise_id': item['exercise']['id']} for item in source['exercises']
            ],
        }
        serializer = self.get_serializer(data=payload)
        serializer.is_valid(raise_exception=True)
        serializer.save(owner=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class WorkoutSessionViewSet(
    IdempotentCreateMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
    mixins.DestroyModelMixin, viewsets.GenericViewSet,
):
    """Odrađeni treninzi. Klijent šalje ceo trening jednom, na kraju, sa svojim ID-jem.

    PUT corrects a finished workout (set values, notes, feeling, check-in); see `update`.
    """

    serializer_class = WorkoutSessionSerializer
    owner_field = 'owner'
    HISTORY_LIMIT = 50
    http_method_names = ['get', 'post', 'put', 'delete', 'head', 'options']

    def update(self, request, *args, **kwargs):
        """Correct a finished workout, guarded by `revision` (the `updated_at` the client loaded).

        If the workout changed since, the edit is applied only when it is identical to what is
        saved (a retry after a lost response returns 200); otherwise 409 with the current
        workout, so a correction from one device never silently overwrites another.
        """
        body = require_object_body(request)
        with transaction.atomic():
            session = self.get_queryset().select_for_update(of=('self',)).filter(pk=kwargs['pk']).first()
            if session is None:
                raise NotFound()
            serializer = WorkoutSessionEditSerializer(session, data=body, context=self.get_serializer_context())
            serializer.is_valid(raise_exception=True)
            if serializer.validated_data['revision'] != session.updated_at:
                current = self.get_serializer(session).data
                if serializer.matches_saved(session):
                    return Response(current)
                return Response(
                    {'detail': _('This workout was changed elsewhere. Reload it and edit again.'), 'current': current},
                    status=status.HTTP_409_CONFLICT,
                )
            serializer.save()
        session = self.get_queryset().get(pk=session.pk)
        return Response(self.get_serializer(session).data)

    def retrieve(self, request, *args, **kwargs):
        """One workout, with when the coach marked it as looked at (the client sees the coach saw it)."""
        from coaching.models import CoachTask

        response = super().retrieve(request, *args, **kwargs)
        response.data['coach_reviewed_at'] = CoachTask.objects.filter(
            connection__client=request.user, kind=CoachTask.Kind.WORKOUT_REVIEW, key=str(kwargs['pk']),
            status=CoachTask.Status.DONE, auto_resolved=False,
        ).order_by('-resolved_at').values_list('resolved_at', flat=True).first()
        return response

    def get_queryset(self):
        return WorkoutSession.objects.filter(owner=self.request.user).prefetch_related(
            Prefetch('exercises', queryset=SessionExercise.objects.select_related('exercise').prefetch_related('sets')),
        )

    def list(self, request, *args, **kwargs):
        # Cursor pagination, but retain the original array response for old
        # Android/PWA clients. New clients pass the last received timestamp and
        # UUID; new workouts cannot shift subsequent pages or cause duplicates.
        queryset = self.get_queryset().order_by('-started_at', '-pk')
        params = request.query_params
        if 'before' in params or 'before_id' in params:
            raw_date, raw_id = params.get('before', ''), params.get('before_id', '')
            try:
                before = parse_datetime(raw_date) if len(raw_date) <= 64 else None
                before_id = UUID(raw_id)
            except (ValueError, TypeError, AttributeError):
                before, before_id = None, None
            if before is None or before_id is None or timezone.is_naive(before):
                raise ValidationError({'before': _('Invalid history cursor.')})
            queryset = queryset.filter(
                Q(started_at__lt=before) | Q(started_at=before, pk__lt=before_id)
            )
        sessions = queryset[: self.HISTORY_LIMIT]
        return Response(self.get_serializer(sessions, many=True).data)

    def perform_create(self, serializer):
        session = serializer.save(owner=self.request.user)
        from coaching.views import notify_coach_of_workout

        notify_coach_of_workout(session)

    @action(detail=False, methods=['get'])
    def previous(self, request):
        """Poslednji rezultat za svaku traženu vežbu: ?exercise_ids=a,b,c"""
        ids = [i for i in request.query_params.get('exercise_ids', '').split(',') if i][:MAX_PREVIOUS_LOOKUP]
        result = {}
        for exercise_id in ids:
            try:
                last = (
                    SessionExercise.objects.filter(session__owner=request.user, exercise_id=exercise_id)
                    .select_related('session')
                    .prefetch_related('sets')
                    .order_by('-session__started_at')
                    .first()
                )
            except (ValueError, DjangoValidationError):
                continue
            if last:
                result[exercise_id] = {
                    'session_id': str(last.session_id),
                    'started_at': last.session.started_at,
                    'sets': SetLogSerializer(last.sets.all(), many=True).data,
                }
        return Response(result)


class ProgramsView(APIView):
    """Suggested programs (see programs.py); the ones matching the profile come first."""

    catalog = programs.PROGRAMS
    standalone = False

    def get(self, request):
        lang = 'en' if get_language() == 'en' else 'sr'
        profile = getattr(request.user, 'profile', None)
        sex = getattr(profile, 'sex', None) or 'male'  # no answer: the general programs
        level = getattr(profile, 'training_experience', None) or programs.B
        exercises = {e.slug: e for e in Exercise.published().filter(slug__in={
            item['slug'] for p in self.catalog for r in p['routines'] for item in r['exercises']
        })}
        result = []
        for p in self.catalog:
            # A missing library migration must not allow importing a truncated prescription.
            if any(item['slug'] not in exercises for routine in p['routines'] for item in routine['exercises']):
                continue
            routines = []
            for routine in p['routines']:
                items = []
                for item in routine['exercises']:
                    exercise = exercises.get(item['slug'])
                    if exercise is None:
                        continue  # library not migrated yet; skip rather than fail
                    timed = exercise.measurement == Exercise.Measurement.DURATION
                    items.append({
                        'exercise': ExerciseSerializer(exercise).data,
                        'rest_seconds': item['rest_seconds'],
                        'notes': item.get('notes', {}).get(lang, ''),
                        'sets': [{
                            'set_type': 'working',
                            'reps_min': None if timed else item['reps_min'],
                            'reps_max': None if timed else item['reps_max'],
                            'weight_kg': None,
                            'duration_seconds': item['reps_max'] if timed else None,
                            'distance_m': None,
                            'rpe': None if item['rpe'] is None else str(item['rpe']),
                        }] * item['sets'],
                    })
                routines.append({'name': routine['name'][lang], 'exercises': items})
            result.append({
                'key': p['key'], 'sex': p['sex'], 'level': p['level'], 'days': p['days'],
                'name': p['name'][lang], 'description': p['description'][lang], 'routines': routines,
                'recommended': not self.standalone and p['sex'] == sex and p['level'] == level,
            })
        if not self.standalone:
            result.sort(key=lambda p: (not p['recommended'], p['sex'] != sex, programs.LEVEL_ORDER[p['level']]))
        return Response(result)


class SuggestedWorkoutsView(ProgramsView):
    """The twelve independent workouts from PRIMER TRENINGA, in source order."""
    catalog = programs.SUGGESTED_WORKOUTS
    standalone = True


class StatsView(APIView):
    """Training statistics and readiness history for ?period=7|30|90|all (see stats.py)."""

    def get(self, request):
        period = request.query_params.get('period', '30')
        if period not in stats.PERIODS:
            raise ValidationError({'period': _('Choose 7, 30 or 90 days, or all.')})
        return Response(stats.training_stats(request.user, period))


class PerformedExercisesView(APIView):
    """Vežbe koje je korisnik radio, poslednja urađena prva (ulaz u napredak po vežbi)."""

    def get(self, request):
        rows = (
            SessionExercise.objects.filter(session__owner=request.user)
            .values('exercise_id')
            .annotate(last_performed=Max('session__started_at'), sessions=Count('session', distinct=True))
            .order_by('-last_performed')
        )
        exercises = {e.id: e for e in Exercise.objects.filter(pk__in=[r['exercise_id'] for r in rows])}
        return Response([
            {
                'exercise': ExerciseSerializer(exercises[r['exercise_id']]).data,
                'last_performed': r['last_performed'],
                'sessions': r['sessions'],
            }
            for r in rows
        ])


class ExerciseProgressView(APIView):
    """Rekordi, grafikon i istorija jedne vežbe."""

    HISTORY_LIMIT = 30

    def get(self, request, exercise_id):
        exercise = Exercise.visible_to(request.user).filter(pk=exercise_id).first()
        if exercise is None:
            raise NotFound()
        done = list(
            SessionExercise.objects.filter(session__owner=request.user, exercise=exercise)
            .select_related('session')
            .prefetch_related('sets')
            .order_by('session__started_at')
        )
        result = progress.analyze(exercise.measurement, done, load_mode=exercise.load_mode, unilateral=exercise.unilateral)
        return Response({
            'exercise': ExerciseSerializer(exercise).data,
            **result,
            'history': [
                {
                    'session_id': se.session_id,
                    'name': se.session.name,
                    'started_at': se.session.started_at,
                    'sets': SetLogSerializer(se.sets.all(), many=True).data,
                }
                for se in reversed(done[-self.HISTORY_LIMIT:])
            ],
        })


class ScheduleView(APIView):
    """The athlete's own week (weekday -> one of his routines); PUT replaces the whole week.

    Replacing the whole week makes a repeated request harmless. A deleted routine's day is left
    out: it is a rest day until the athlete picks another routine.
    """

    @staticmethod
    def week(user):
        days = ScheduleDay.objects.filter(owner=user, routine__archived_at__isnull=True).select_related('routine')
        return {'days': [{'weekday': d.weekday, 'routine_id': str(d.routine_id), 'name': d.routine.name} for d in days]}

    def get(self, request):
        return Response(self.week(request.user))

    @transaction.atomic
    def put(self, request):
        serializer = ScheduleSerializer(data=require_object_body(request), context={'request': request})
        serializer.is_valid(raise_exception=True)
        # One week replacement of this person at a time: two devices saving at once both succeed,
        # one after the other (the later one wins), instead of colliding on the same weekday.
        User.objects.select_for_update().filter(pk=request.user.pk).first()
        ScheduleDay.objects.filter(owner=request.user).delete()
        ScheduleDay.objects.bulk_create([
            ScheduleDay(owner=request.user, weekday=day['weekday'], routine=day['routine_id'])
            for day in serializer.validated_data['days']
        ])
        return Response(self.week(request.user))


def target_of(row):
    """Which workout and appearance a saved change or note is about (null: any)."""
    return {'routine_id': str(row.routine_id) if row.routine_id else None, 'occurrence': row.occurrence}


def requested_target(item):
    return {'routine_id': str(item['routine_id']) if item.get('routine_id') else None, 'occurrence': item.get('occurrence')}


# 52 weeks of up to 7 workouts, each of them possibly that week's own, and the starting ones.
MAX_IMPORTED_ROUTINES = TrainingProgram.MAX_WEEKS * 7 + 7


def create_imported_routines(request, payloads):
    """The workouts of a program read from a file, made with the IDs the app chose. One that exists
    is this person's from a repeated request and stays as it is; another person's ID is refused."""
    if payloads is None:
        return
    if not isinstance(payloads, list) or len(payloads) > MAX_IMPORTED_ROUTINES:
        raise ValidationError({'routines': _('Too many workouts in one program.')})
    for payload in payloads:
        if not isinstance(payload, dict) or not payload.get('id'):
            raise ValidationError({'routines': _('Invalid workout.')})
        try:
            existing = Routine.objects.filter(pk=payload['id']).first()
        except (ValueError, TypeError, DjangoValidationError):
            raise ValidationError({'routines': _('Invalid ID.')}) from None
        if existing is not None:
            if existing.owner_id != request.user.pk:
                raise ValidationError({'routines': _('This ID is already taken.')})
            continue
        serializer = RoutineSerializer(data=payload, context={'request': request})
        serializer.is_valid(raise_exception=True)
        serializer.save(owner=request.user)


def personal_program_next(program, weeks):
    """The next workout of the program, and the weekdays of its training week already done.

    Replays the whole program, not just the latest page of workout history. The workouts of one
    training week count in any order, each once."""
    today = timezone.localdate()
    # Existing future Monday dates were scheduling artifacts. Keep the stored
    # identity for old snapshots; start counting from creation if earlier.
    history_start = min(program.starts_on, timezone.localtime(program.created_at).date())
    slots = [(week, day['weekday'], day['routine_id'])
             for week, definition in enumerate(weeks, 1) for day in definition['days']]
    if not slots:
        return None, []
    last = [slot for slot in slots if slot[0] == slots[-1][0]]

    def at(index):
        if index < len(slots):
            return slots[index], 0
        cycle, offset = divmod(index - len(slots), len(last))
        return last[offset], cycle + 1

    def marker(slot, cycle):
        return {'program_id': str(program.pk), 'starts_on': program.starts_on.isoformat(),
                'week': slot[0], 'weekday': slot[1], 'cycle': cycle}

    order = WeekOrder([slot[0] for slot in slots])
    cutoff = None
    if program.skipped_weeks:
        skipped = max(map(int, program.skipped_weeks))
        target = next((i for i, slot in enumerate(slots) if slot[0] > skipped), None)
        if target is not None:
            order.position = target
            cutoff = parse_datetime(program.skipped_weeks[str(skipped)]['at'])
    added_at = {int(week): parse_datetime(stamp) for week, stamp in program.week_added_at.items()}
    sessions = WorkoutSession.objects.filter(
        owner_id=program.owner_id, routine_id__in={s[2] for s in slots},
        started_at__date__gte=history_start - timedelta(days=1),
        started_at__date__lte=today + timedelta(days=1),
    ).order_by('started_at', 'id').values_list('routine_id', 'started_at', 'utc_offset_minutes', 'plan_snapshot')
    for routine_id, started, offset, snapshot in sessions.iterator():
        day = (started + timedelta(minutes=offset)).date() if offset is not None else timezone.localtime(started).date()
        if not history_start <= day <= today or (cutoff and started < cutoff):
            continue
        saved = None
        if isinstance(snapshot, dict):
            if snapshot.get('assigned_slot') is not None:
                continue
            saved = snapshot.get('personal_slot')
        for position in order.open():
            slot, cycle = at(position)
            if str(routine_id) != slot[2] or (added_at.get(slot[0]) and started < added_at[slot[0]]):
                continue
            if saved is None or saved == marker(slot, cycle):
                order.complete(position)
                break
    slot, cycle = at(order.position)
    remaining = {at(position)[0][1] for position in order.open()}
    done = [at(position)[0][1] for position in order.week() if at(position)[0][1] not in remaining]
    return {**marker(slot, cycle), 'routine_id': slot[2]}, done


class MyProgramView(APIView):
    """The athlete's own program (weeks, days and progression); PUT saves the whole program.

    `revision` is the `updated_at` the app loaded: an edit made on an older copy is refused (409)
    instead of silently undoing the other device's change. Repeating the same request is harmless.
    """

    @staticmethod
    def content(program):
        """The program as the app sends it (a deleted routine's day is a rest day)."""
        weeks = [{'days': [], 'changes': [], 'notes': []} for _week in range(program.weeks)]
        for day in program.days.filter(routine__archived_at__isnull=True).select_related('routine'):
            weeks[day.week - 1]['days'].append({'weekday': day.weekday, 'routine_id': str(day.routine_id)})
        for change in program.changes.all():
            weeks[change.week - 1]['changes'].append({
                'exercise_id': str(change.exercise_id) if change.exercise_id else None, 'scope': change.scope,
                'reps': change.reps, 'weight_kg': str(change.weight_kg), 'sets': change.sets, 'seconds': change.seconds,
                'rpe': str(change.rpe), **target_of(change),
            })
        for note in program.notes.all():
            weeks[note.week - 1]['notes'].append({
                'exercise_id': str(note.exercise_id) if note.exercise_id else None, **target_of(note), 'text': note.text,
            })
        return {'name': program.name, 'starts_on': program.starts_on.isoformat(), 'weeks': weeks}

    @classmethod
    def body(cls, program):
        if program is None:
            return {'program': None}
        content = cls.content(program)
        next_slot, done = personal_program_next(program, content['weeks'])
        return {'program': {**content, 'revision': program.updated_at,
                            # `done_weekdays`: what is already done of the training week next_slot is in.
                            'next_slot': next_slot, 'done_weekdays': done,
                            'skipped_weeks': {k: v['done'] for k, v in program.skipped_weeks.items()}}}

    @staticmethod
    def requested(data):
        """The validated request in the same form as `content`, to recognise a repeated one."""
        return {
            'name': data['name'], 'starts_on': data['starts_on'].isoformat(),
            'weeks': [{
                'days': sorted(
                    ({'weekday': d['weekday'], 'routine_id': str(d['routine_id'].pk)} for d in week['days']),
                    key=lambda d: d['weekday'],
                ),
                'changes': [{
                    'exercise_id': str(c['exercise_id'].pk) if c['exercise_id'] else None, 'scope': c['scope'], 'reps': c['reps'],
                    'weight_kg': f"{c['weight_kg']:.2f}", 'sets': c['sets'], 'seconds': c['seconds'], 'rpe': f"{c['rpe']:.1f}",
                    **requested_target(c),
                } for c in week['changes']],
                'notes': [{
                    'exercise_id': str(n['exercise_id'].pk) if n['exercise_id'] else None, **requested_target(n), 'text': n['text'],
                } for n in week.get('notes', [])],
            } for week in data['weeks']],
        }

    def get(self, request):
        return Response(self.body(TrainingProgram.objects.filter(owner=request.user).first()))

    @transaction.atomic
    def post(self, request):
        """Explicitly leave the current training week without recording fake workouts."""
        body = require_object_body(request)
        User.objects.select_for_update().filter(pk=request.user.pk).first()
        program = TrainingProgram.objects.filter(owner=request.user).first()
        if program is None:
            raise NotFound()
        weeks = self.content(program)['weeks']
        slot, done = personal_program_next(program, weeks)
        if not slot or body.get('next_slot') != slot:
            raise AlreadySavedConflict()
        week = slot['week']
        if not any(w['days'] for w in weeks[week:]):
            raise ValidationError({'detail': _('There is no next training week.')})
        program.skipped_weeks[str(week)] = {'at': timezone.now().isoformat(), 'done': len(done)}
        program.save(update_fields=['skipped_weeks', 'updated_at'])
        return Response(self.body(program))

    @transaction.atomic
    def put(self, request):
        body = require_object_body(request)
        # One save of this person at a time, also for the first program (no row to lock yet).
        User.objects.select_for_update().filter(pk=request.user.pk).first()
        # A program read from a file brings its workouts: made in the same transaction, so nothing
        # stays half saved. An ID already made by a repeated request is used as it is.
        create_imported_routines(request, body.get('routines'))
        serializer = TrainingProgramSerializer(data=body, context={'request': request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        program = TrainingProgram.objects.filter(owner=request.user).first()
        if program is not None and not has_notes_everywhere(body.get('weeks')) and (
                program.notes.exists() or program.changes.filter(Q(routine__isnull=False) | Q(occurrence__isnull=False)).exists()):
            # Saved by an app that does not know them, they would be lost or apply to every workout.
            raise ValidationError({'detail': _('This program has notes or changes for single workouts. Update the app to change it.')})
        if (program.updated_at if program else None) != data['revision']:
            if program is not None and self.content(program) == self.requested(data):
                return Response(self.body(program))
            raise AlreadySavedConflict()
        if program is None:
            program = TrainingProgram(owner=request.user)
        elif program.starts_on == data['starts_on']:
            # Retain these boundaries on ordinary edits; only newly appended weeks
            # get a new boundary. Removing and re-adding a week starts it anew.
            old_weeks = self.content(program)['weeks']
            new_weeks = self.requested(data)['weeks']
            program.skipped_weeks = {k: v for k, v in program.skipped_weeks.items()
                                     if int(k) < len(new_weeks) and
                                     [w['days'] for w in old_weeks[:int(k)]] ==
                                     [w['days'] for w in new_weeks[:int(k)]]}
            count = len(data['weeks'])
            program.week_added_at = {k: v for k, v in program.week_added_at.items() if int(k) <= count}
            program.week_added_at.update({str(week): timezone.now().isoformat()
                                          for week in range(program.weeks + 1, count + 1)})
        else:
            program.week_added_at = {}
            program.skipped_weeks = {}
        program.name, program.starts_on, program.weeks = data['name'], data['starts_on'], len(data['weeks'])
        program.save()
        program.days.all().delete()
        program.changes.all().delete()
        program.notes.all().delete()
        ProgramDay.objects.bulk_create([
            ProgramDay(program=program, week=number, weekday=day['weekday'], routine=day['routine_id'])
            for number, week in enumerate(data['weeks'], start=1) for day in week['days']
        ])
        ProgramChange.objects.bulk_create([
            ProgramChange(
                program=program, week=number, position=position, exercise=change['exercise_id'],
                routine_id=change['routine_id'],
                **{field: value for field, value in change.items() if field not in ('exercise_id', 'routine_id')},
            )
            for number, week in enumerate(data['weeks'], start=1) for position, change in enumerate(week['changes'])
        ])
        ProgramNote.objects.bulk_create([
            ProgramNote(program=program, week=number, position=position, routine_id=note['routine_id'],
                        exercise=note['exercise_id'], occurrence=note['occurrence'], text=note['text'])
            for number, week in enumerate(data['weeks'], start=1) for position, note in enumerate(week.get('notes', []))
        ])
        return Response(self.body(program))

    @transaction.atomic
    def delete(self, request):
        # The routines and everything already trained stay. The older weekly schedule, which week 1
        # was made from, goes too: it must not come back as today's plan.
        TrainingProgram.objects.filter(owner=request.user).delete()
        ScheduleDay.objects.filter(owner=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
