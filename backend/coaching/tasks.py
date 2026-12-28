"""Tasks on the coach's overview, raised from facts the coach may already see.

Each event raises one task (unique connection + kind + key), so the same warning never repeats:
a task the coach closed stays closed. The texts are facts ("no workouts for 9 days"), never
conclusions about the client.

- workout_review: a finished workout (key: the workout).
- low_readiness: the check-in before a workout scored below LOW_READINESS (key: the workout).
  Only while the client shares readiness; revoking that consent deletes these tasks.
- personal_record: a workout beat the client's earlier best estimated 1RM in a lift (key: the workout).
- weekly_checkin: the client shared the check-in of a week (key: its Monday).
- The rest are facts about where the client stands (coaching/facts.py `reasons`): inactive (key: the
  start of that period), no program, a program that ends or has ended, a check-in that did not
  come, a package running out or expiring, a service that ends. They close by themselves once the
  fact is no longer true (the client trains again, is paused, gets a program), and the same one
  opens again if it becomes true again, unless the coach closed it himself.

Opening the overview is a frequent poll, so `sync_tasks` first asks, for all clients together,
whose tasks are out of date, and locks and updates only those collaborations.

Finding new workouts. A workout logged offline reaches the server later with an older start
time, so workouts are taken in the order the SERVER stored them, with a forward cursor
(created_at, id) that always moves on - many workouts stored in the same instant cannot make it
stall. A transaction that committed after a later one can land behind the cursor; a separate,
bounded pass over the last LOOK_BACK picks up such workouts that still have no review task.

Workout tasks follow their workout: a corrected workout updates (or drops) its tasks, a deleted
one removes them (see coaching/signals.py), so no stale facts stay in the inbox. Records are
current facts, not snapshots: correcting or deleting a workout also re-judges the records of
the later workouts.

Every writer of a collaboration's tasks (sync, reconciliation, a deleted workout, a consent
change, the end, a coach's action) first locks that collaboration row and re-reads it. So a
sync can never insert facts after consent was revoked or the collaboration ended, and a
deleted workout cannot get its tasks back from a sync that read it just before.
"""

from itertools import groupby
from datetime import timedelta

from django.db import transaction
from django.db.models import CharField, Exists, OuterRef, Q
from django.db.models.functions import Cast
from django.utils import timezone

from training.models import RoutineSet, WorkoutSession
from training.progress import MAX_E1RM_REPS, estimated_1rm
from training.readiness import readiness_answers, readiness_score
from training.stats import E1RM_MEASUREMENTS

from .models import CoachConnection, CoachTask

INACTIVE_DAYS = 7
LOW_READINESS = 50
LOOK_BACK = timedelta(minutes=10)
MAX_WORKOUTS_PER_SYNC = 60
WORKOUT_KINDS = (CoachTask.Kind.WORKOUT_REVIEW, CoachTask.Kind.LOW_READINESS, CoachTask.Kind.PERSONAL_RECORD)
# Raised and closed from the client's current facts (coaching/facts.py).
FACT_KINDS = (
    CoachTask.Kind.INACTIVE, CoachTask.Kind.NO_PROGRAM, CoachTask.Kind.PROGRAM_ENDING, CoachTask.Kind.PROGRAM_FINISHED,
    CoachTask.Kind.CHECKIN_MISSING, CoachTask.Kind.PACKAGE_LOW, CoachTask.Kind.PACKAGE_EXPIRING, CoachTask.Kind.SERVICE_ENDING,
)
MAX_OPEN_TASKS = 300
MAX_OTHER_TASKS = 100
# Later workouts whose records are judged again after a correction (newest collaboration first).
MAX_LATER_RECORDS = 100


def _best_lifts(session) -> dict:
    """Best estimated 1RM per exercise in one workout: {exercise_id: (value, exercise)}."""
    best = {}
    for item in session.exercises.all():
        if item.exercise.measurement not in E1RM_MEASUREMENTS:
            continue
        for s in item.sets.all():
            if s.set_type != RoutineSet.SetType.WORKING or s.weight_kg is None or not s.reps:
                continue
            if s.reps > MAX_E1RM_REPS or s.weight_kg <= 0:
                continue
            value = estimated_1rm(s.weight_kg, s.reps, s.rpe)
            if item.exercise_id not in best or value > best[item.exercise_id][0]:
                best[item.exercise_id] = (value, item.exercise)
    return best


def _records_for_sessions(owner_id, sessions) -> dict:
    """Judge any set of workouts against one chronological history scan.

    New (including late/offline) workouts need a record score relative to the owner's
    earlier workouts, NOT relative to the order those events reached the server.
    Same started_at workouts must not count against one another (strictly earlier).
    The returned dict also includes sessions without working lifts, with empty lists.
    """
    result = {session.pk: [] for session in sessions}
    if not result:
        return result

    selected_lifts = {session.pk: _best_lifts(session) for session in sessions}
    exercise_ids = {exercise_id for lifts in selected_lifts.values() for exercise_id in lifts}
    if not exercise_ids:
        return result

    history = _with_details(
        WorkoutSession.objects.filter(
            owner_id=owner_id,
            started_at__lte=max(session.started_at for session in sessions),
            exercises__exercise_id__in=exercise_ids,
        ).distinct().order_by('started_at', 'id')
    )
    previous = {}
    for _, same_time in groupby(history, key=lambda session: session.started_at):
        # Evaluate the entire timestamp with the previous best BEFORE updating it.
        batch = [
            (session, selected_lifts[session.pk] if session.pk in selected_lifts else _best_lifts(session))
            for session in same_time
        ]
        for session, lifts in batch:
            if session.pk not in result:
                continue
            result[session.pk] = [
                {'exercise_id': str(exercise_id), 'exercise': exercise.name,
                 'exercise_en': getattr(exercise, 'name_en', '') or '', 'e1rm': str(value.quantize(1))}
                for exercise_id, (value, exercise) in lifts.items()
                if exercise_id in previous and value > previous[exercise_id]
            ]
        for _, lifts in batch:
            for exercise_id, (value, _) in lifts.items():
                if exercise_id in exercise_ids and (exercise_id not in previous or value > previous[exercise_id]):
                    previous[exercise_id] = value
    return result


def _records(session) -> list:
    """Record facts for a single corrected workout, using the shared evaluator."""
    return _records_for_sessions(session.owner_id, [session])[session.pk]


def _workout_tasks(connection, session, *, records=None) -> list:
    """The tasks one workout should have now (unsaved).

    The sync passes precomputed records from one chronological history scan;
    correction paths can still judge a single session directly.
    """
    event_at = session.finished_at or session.started_at
    base = {'workout_id': str(session.id), 'workout': session.name}
    tasks = [CoachTask(connection=connection, kind=CoachTask.Kind.WORKOUT_REVIEW, key=str(session.id),
                       event_at=event_at, data=base)]
    if connection.share_readiness:
        answers = readiness_answers(session)
        score = readiness_score(answers)
        if score is not None and score < LOW_READINESS:
            tasks.append(CoachTask(connection=connection, kind=CoachTask.Kind.LOW_READINESS, key=str(session.id),
                                   event_at=session.started_at, data={**base, 'score': score, 'answers': answers}))
    if records is None:
        records = _records(session)
    if records:
        tasks.append(CoachTask(connection=connection, kind=CoachTask.Kind.PERSONAL_RECORD, key=str(session.id),
                               event_at=event_at, data={**base, 'records': records}))
    return tasks


def _eligible_workouts(connection):
    # Workouts finished before the collaboration are history, not tasks.
    return WorkoutSession.objects.filter(owner_id=connection.client_id, finished_at__gte=connection.created_at)


def _with_details(queryset):
    return queryset.prefetch_related('exercises__exercise', 'exercises__sets')


def _sync_workouts(connection) -> None:
    eligible = _eligible_workouts(connection)
    at, last_id = connection.tasks_checked_at, connection.tasks_checked_id
    ahead = eligible
    if at is not None:
        ahead = eligible.filter(Q(created_at__gt=at) | Q(created_at=at, id__gt=last_id) if last_id else Q(created_at__gt=at))
    new = list(_with_details(ahead.order_by('created_at', 'id'))[:MAX_WORKOUTS_PER_SYNC])

    # Late commits behind the cursor: bounded, and separate, so it never crowds out new work.
    late = []
    if at is not None:
        reviewed = CoachTask.objects.filter(
            connection=connection, kind=CoachTask.Kind.WORKOUT_REVIEW,
            key=Cast(OuterRef('id'), output_field=CharField()),
        )
        late = list(_with_details(
            eligible.filter(created_at__gte=at - LOOK_BACK, created_at__lte=at)
            .exclude(Exists(reviewed)).order_by('created_at', 'id')
        )[:MAX_WORKOUTS_PER_SYNC])

    sessions = new + late
    if sessions:
        # One pass across the client's history, independent of the number of
        # newly received workouts. Never run _records() once per event.
        records_by_id = _records_for_sessions(connection.client_id, sessions)
        CoachTask.objects.bulk_create(
            [task for session in sessions
             for task in _workout_tasks(connection, session, records=records_by_id[session.pk])],
            ignore_conflicts=True,
        )
    if new:
        # Only forward: a concurrent sync that got further must not be moved back.
        moved_at, moved_id = new[-1].created_at, new[-1].id
        CoachConnection.objects.filter(pk=connection.pk).filter(
            Q(tasks_checked_at__isnull=True) | Q(tasks_checked_at__lt=moved_at)
            | Q(tasks_checked_at=moved_at, tasks_checked_id__lt=moved_id) | Q(tasks_checked_at=moved_at, tasks_checked_id__isnull=True),
        ).update(tasks_checked_at=moved_at, tasks_checked_id=moved_id)


def _wanted(connection, facts, now) -> dict:
    """The fact tasks this collaboration should have open: {(kind, key): reason}."""
    from .facts import reasons

    profile = getattr(connection.coach, 'coach_profile', None)
    days = profile.inactive_days if profile is not None else INACTIVE_DAYS
    return {(r['kind'], r['key']): r for r in reasons(facts, inactive_days=days, now=now)}


def _out_of_date(wanted, existing) -> bool:
    """Whether the stored fact tasks differ from the wanted ones. `existing`: {(kind, key): task}."""
    for identity, reason in wanted.items():
        task = existing.get(identity)
        if task is None or (task.status == CoachTask.Status.DONE and task.auto_resolved):
            return True
        if task.status == CoachTask.Status.OPEN and task.data != reason['data']:
            return True
    return any(task.status == CoachTask.Status.OPEN and identity not in wanted for identity, task in existing.items())


def _sync_facts(connection, facts, now) -> None:
    """Call with the collaboration locked and the facts read under that lock."""
    wanted = _wanted(connection, facts, now)
    existing = {(t.kind, t.key): t for t in CoachTask.objects.filter(connection=connection, kind__in=FACT_KINDS)}
    stale = [t.pk for identity, t in existing.items() if t.status == CoachTask.Status.OPEN and identity not in wanted]
    if stale:
        CoachTask.objects.filter(pk__in=stale).update(status=CoachTask.Status.DONE, resolved_at=now, auto_resolved=True, updated_at=now)
    for identity, reason in wanted.items():
        task = existing.get(identity)
        if task is None:
            continue
        reopened = task.status == CoachTask.Status.DONE and task.auto_resolved
        if reopened or (task.status == CoachTask.Status.OPEN and task.data != reason['data']):
            task.data = reason['data']
            if reopened:
                task.status, task.resolved_at, task.auto_resolved, task.snoozed_until = CoachTask.Status.OPEN, None, False, None
                task.event_at = reason['event_at']
            task.save(update_fields=['data', 'status', 'resolved_at', 'auto_resolved', 'snoozed_until', 'event_at', 'updated_at'])
    CoachTask.objects.bulk_create([
        CoachTask(connection=connection, kind=kind, key=key, event_at=reason['event_at'], data=reason['data'])
        for (kind, key), reason in wanted.items() if (kind, key) not in existing
    ], ignore_conflicts=True)


def active_of(coach):
    """The coach's active collaborations with everything the facts and tasks read about both people."""
    return CoachConnection.objects.filter(coach=coach, ended_at__isnull=True).select_related(
        'client__profile', 'coach__profile', 'coach__coach_profile',
    ).order_by('created_at', 'id')


def lock_active(connection_id):
    """The collaboration, locked, if it is still active. Call inside atomic()."""
    return CoachConnection.objects.select_for_update().filter(pk=connection_id, ended_at__isnull=True).first()


def _with_new_workouts(ids) -> set:
    """Collaborations with finished workouts the sync has not turned into tasks yet."""
    mine = WorkoutSession.objects.filter(owner=OuterRef('client'), finished_at__gte=OuterRef('created_at'))
    reviewed = CoachTask.objects.filter(
        connection=OuterRef(OuterRef('pk')), kind=CoachTask.Kind.WORKOUT_REVIEW,
        key=Cast(OuterRef('id'), output_field=CharField()),
    )
    ahead = mine.filter(
        Q(created_at__gt=OuterRef('tasks_checked_at'))
        | Q(created_at=OuterRef('tasks_checked_at'), id__gt=OuterRef('tasks_checked_id'))
    )
    late = mine.filter(
        created_at__gte=OuterRef('tasks_checked_at') - LOOK_BACK, created_at__lte=OuterRef('tasks_checked_at'),
    ).exclude(Exists(reviewed))
    return set(CoachConnection.objects.filter(pk__in=ids).filter(
        Q(tasks_checked_at__isnull=True) & Exists(mine) | Q(Exists(ahead)) | Q(Exists(late))
    ).values_list('pk', flat=True))


def sync_tasks(connections, now=None) -> dict:
    """Brings the tasks of these active collaborations up to date (idempotent, safe to run
    concurrently). Returns the facts read on the way: {connection id: ClientFacts}."""
    from .facts import load_facts

    connections = [c for c in connections if c.ended_at is None]
    if not connections:
        return {}
    now = now or timezone.now()
    facts = load_facts(connections, now)
    stored = {}
    for task in CoachTask.objects.filter(connection__in=connections, kind__in=FACT_KINDS):
        stored.setdefault(task.connection_id, {})[(task.kind, task.key)] = task
    workouts = _with_new_workouts([c.pk for c in connections])
    for connection in connections:
        new_workouts = connection.pk in workouts
        if not new_workouts and not _out_of_date(_wanted(connection, facts[connection.pk], now), stored.get(connection.pk, {})):
            continue
        with transaction.atomic():
            locked = lock_active(connection.pk)  # consent, pause and end are read under the lock
            if locked is None:
                continue
            if new_workouts:
                _sync_workouts(locked)
            _sync_facts(locked, load_facts([locked], now)[locked.pk], now)
    return facts


def _set_record_task(connection, session, records) -> None:
    task = CoachTask.objects.filter(connection=connection, kind=CoachTask.Kind.PERSONAL_RECORD, key=str(session.id)).first()
    if not records:
        if task:
            task.delete()
        return
    data = {'workout_id': str(session.id), 'workout': session.name, 'records': records}
    if task:
        task.data = data
        task.save(update_fields=['data', 'updated_at'])
    else:
        CoachTask.objects.bulk_create([CoachTask(
            connection=connection, kind=CoachTask.Kind.PERSONAL_RECORD, key=str(session.id),
            event_at=session.finished_at or session.started_at, data=data,
        )], ignore_conflicts=True)


def _rejudge_later_records(connection, owner_id, after) -> None:
    """Rejudge the newest reviewed later workouts with the same batched evaluator.

    A correction/deletion must update existing record tasks without creating
    review tasks for workouts not yet discovered by the regular sync.
    """
    reviewed = CoachTask.objects.filter(
        connection=connection, kind=CoachTask.Kind.WORKOUT_REVIEW, key=Cast(OuterRef('id'), output_field=CharField()),
    )
    later = list(_with_details(
        _eligible_workouts(connection).filter(owner_id=owner_id, started_at__gt=after).filter(Exists(reviewed))
        .order_by('-started_at', '-id')
    )[:MAX_LATER_RECORDS])
    if not later:
        return

    records_by_id = _records_for_sessions(owner_id, later)
    for session in later:
        _set_record_task(connection, session, records_by_id[session.pk])


def reconcile_workout(session_id) -> None:
    """After a client corrects a workout: its tasks get the current facts, or go if no longer true,
    and the records of later workouts are judged again.

    The coach's action (done, snoozed) stays on a task that still applies. Workouts not turned
    into tasks yet are left to the sync.
    """
    owner_id = WorkoutSession.objects.filter(pk=session_id).values_list('owner_id', flat=True).first()
    if owner_id is None:
        return  # deleted meanwhile: the deletion removed its tasks
    for connection_id in CoachConnection.objects.filter(client_id=owner_id, ended_at__isnull=True).values_list('id', flat=True):
        with transaction.atomic():
            connection = lock_active(connection_id)
            if connection is None:
                continue
            # Read under the lock: the current workout, not one read before a concurrent change.
            session = _with_details(WorkoutSession.objects.filter(pk=session_id)).first()
            if session is None:
                return
            existing = {t.kind: t for t in CoachTask.objects.filter(connection=connection, key=str(session.id), kind__in=WORKOUT_KINDS)}
            if existing:
                wanted = {t.kind: t for t in _workout_tasks(connection, session)} if session.finished_at >= connection.created_at else {}
                for kind, task in existing.items():
                    if kind in wanted:
                        task.data, task.event_at = wanted[kind].data, wanted[kind].event_at
                        task.save(update_fields=['data', 'event_at', 'updated_at'])
                    else:
                        task.delete()
                CoachTask.objects.bulk_create([t for kind, t in wanted.items() if kind not in existing], ignore_conflicts=True)
            _rejudge_later_records(connection, owner_id, session.started_at)


def workout_deleted(session_id, owner_id, started_at) -> None:
    """A deleted workout leaves nothing about it in any inbox. Runs inside the deleting transaction:
    the collaborations are locked first, so a sync that read the workout just before cannot
    publish its tasks afterwards. Later records are judged again once the deletion committed."""
    list(CoachConnection.objects.select_for_update().filter(client_id=owner_id, ended_at__isnull=True).values_list('id', flat=True))
    remove_workout_tasks(session_id)

    def rejudge():
        for connection_id in CoachConnection.objects.filter(client_id=owner_id, ended_at__isnull=True).values_list('id', flat=True):
            with transaction.atomic():
                connection = lock_active(connection_id)
                if connection is not None:
                    _rejudge_later_records(connection, owner_id, started_at)

    transaction.on_commit(rejudge)


def remove_workout_tasks(session_id) -> None:
    CoachTask.objects.filter(key=str(session_id), kind__in=WORKOUT_KINDS).delete()


def shown_tasks(coach):
    """Tasks of the coach's active collaborations, without the kinds he turned off."""
    from .models import CoachProfile

    muted = CoachProfile.objects.filter(user=coach).values_list('muted_tasks', flat=True).first() or []
    return CoachTask.objects.filter(connection__coach=coach, connection__ended_at__isnull=True).exclude(
        # Defence in depth: readiness tasks only while that consent is given.
        kind=CoachTask.Kind.LOW_READINESS, connection__share_readiness=False,
    ).exclude(kind__in=[k for k in muted if k in CoachTask.OPTIONAL_KINDS])


def open_now(now):
    return Q(status=CoachTask.Status.OPEN) & (Q(snoozed_until__isnull=True) | Q(snoozed_until__lte=now))


def visible_tasks(coach, now=None, kinds=None) -> list:
    """The coach's tasks for active collaborations: every open one first (never crowded out by
    others), then snoozed and recently done ones."""
    now = now or timezone.now()
    rows = shown_tasks(coach).select_related('connection__client__profile')
    if kinds is not None:
        rows = rows.filter(kind__in=kinds)
    return [
        *rows.filter(open_now(now))[:MAX_OPEN_TASKS],
        *rows.filter(status=CoachTask.Status.OPEN, snoozed_until__gt=now)[:MAX_OTHER_TASKS],
        *rows.filter(status=CoachTask.Status.DONE, auto_resolved=False, resolved_at__gte=now - timedelta(days=14))[:MAX_OTHER_TASKS],
    ]


def weekly_checkin_task(connection_id, monday) -> None:
    """Raise one task only while the check-in is still explicitly shared with this coach."""
    from progress.models import WeeklyCheckIn

    with transaction.atomic():
        connection = lock_active(connection_id)
        if connection is None or not WeeklyCheckIn.objects.filter(
            user_id=connection.client_id, week_start=monday, shared_with_id=connection.pk,
        ).exists():
            return
        CoachTask.objects.bulk_create([CoachTask(
            connection=connection, kind=CoachTask.Kind.WEEKLY_CHECKIN, key=monday.isoformat(),
            event_at=timezone.now(), data={'week_start': monday.isoformat()},
        )], ignore_conflicts=True)

