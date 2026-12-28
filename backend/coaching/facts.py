"""Where each of a coach's clients stands: program, plan realisation, check-in, package, service.

Everything here is computed from what is already recorded, for many clients at once: `load_facts`
runs the same number of queries for one client and for a hundred, so the overview never asks per
client. Nothing is stored; tasks (coaching.tasks) and the client list (coaching.board) read it.

Only facts a coach may see without any extra consent are used: workouts, his own plan, sessions,
packages and services, and whether a check-in was shared with this very collaboration.

Realisation of a plan (`week_adherence`):
- A plan with days in a calendar: a planned day counts as done when a finished workout of that
  week was made from that day's workout, on any day of the week. One workout fills one day; a
  repeated one is extra. A day before today that nothing fills is missed; today and later are due.
- An assigned program goes on by completion, not by date: nothing in it is ever "missed". It shows
  how many of its workouts were done this week and where the client is in it.
- Workouts of no assigned day are extra; they never fill a day.
- Days before the collaboration, in a pause, or without a workout to match (deleted) are left
  out. When that makes the share unreliable, no percentage is given.
"""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from django.db.models import Exists, F, OuterRef, Q
from django.db.models.fields.json import KeyTransform
from django.utils import timezone

from progress.models import Goal, WeeklyCheckIn
from progress.streak import FALLBACK_ZONE, goal_for_week, local_day, monday_of
from scheduling.models import Booking, SessionPackage
from training.models import SetLog, WorkoutSession

from .models import ClientPlanDay, ClientPlanVersion, CoachAssignment, ServiceAgreement
from .plans import plan_day_on, replay_sequence, sequence_slot, sequence_slots, sequential_program, slot_routine_ids, version_end, version_on

ENDING_DAYS = 7
LOW_SESSIONS = 2


@dataclass
class Workout:
    """A finished workout with at least one set, on the client's own calendar day."""

    id: object
    routine_id: object
    started_at: datetime
    day: date
    offset: int | None
    marker: object = None
    counts: bool = True


@dataclass
class ClientFacts:
    connection: object
    today: date  # on the client's calendar
    last_workout_at: datetime | None = None
    workouts: list = field(default_factory=list)  # oldest first
    versions: list = field(default_factory=list)
    has_single_workouts: bool = False
    goals: list = field(default_factory=list)
    checkin_weeks: set = field(default_factory=set)
    last_checkin: date | None = None
    packages: list = field(default_factory=list)  # (package, used), only those already valid
    next_package: SessionPackage | None = None  # the first one that starts later
    services: list = field(default_factory=list)
    next_booking: object = None


def _light_days(versions):
    """The plan days without their prescriptions (big, and not needed here): the routine, whether
    anything is prescribed, and what the order of the program depends on."""
    rows = (
        ClientPlanDay.objects.filter(version__in=versions).order_by('week', 'weekday')
        .annotate(
            previous=KeyTransform('previous_routine_ids', 'prescription'),
            progression=KeyTransform('progression_week', 'prescription'),
            repeat=KeyTransform('sequence_repeat', 'prescription'),
            workout_name=KeyTransform('name', 'prescription'),
        )
        .values_list('id', 'version_id', 'week', 'weekday', 'routine_id', 'previous', 'progression', 'repeat', 'workout_name')
    )
    days = defaultdict(list)
    for pk, version_id, week, weekday, routine_id, previous, progression, repeat, name in rows:
        light = {'name': name} if name is not None else {}
        if previous:
            light['previous_routine_ids'] = previous
        if progression is not None:
            light['progression_week'] = progression
        if repeat is not None:
            light['sequence_repeat'] = repeat
        days[version_id].append(ClientPlanDay(id=pk, version_id=version_id, week=week, weekday=weekday, routine_id=routine_id, prescription=light))
    for version in versions:
        prefetched = ClientPlanDay.objects.none()
        prefetched._result_cache = days[version.pk]
        prefetched._prefetch_done = True
        version._prefetched_objects_cache = {'days': prefetched}


def load_facts(connections, now=None, *, weeks=1) -> dict:
    """{connection id: ClientFacts}, in a fixed number of queries. Workouts and plans are read for
    this week and the `weeks` before it (enough for `week_adherence` of those weeks)."""
    now = now or timezone.now()
    connections = list(connections)
    if not connections:
        return {}
    server_today = timezone.localdate(now)
    client_ids = [c.client_id for c in connections]
    by_client = {c.client_id: c for c in connections}

    versions = list(
        ClientPlanVersion.objects.filter(plan__connection__in=connections).defer('changes', 'reason')
        .annotate(connection_id=F('plan__connection_id')).order_by('valid_from', 'created_at')
    )
    # Days are read only for versions that can still matter: those in effect since the first week
    # asked for (a day of margin: the client's date can differ from the server's).
    since = monday_of(server_today - timedelta(days=1)) - timedelta(weeks=weeks)
    per_connection = defaultdict(list)
    for version in versions:
        per_connection[version.connection_id].append(version)
    used = []
    for rows in per_connection.values():
        first = 0
        for i, version in enumerate(rows):
            if version.valid_from <= since:
                first = i
        used.extend(rows[first:])
    _light_days(used)

    # Workouts of those weeks, and for programs that go on by completion also the earlier
    # ones of that program. Only what is needed to place them: never the logged sets.
    window = datetime.combine(since - timedelta(days=1), datetime.min.time(), tzinfo=FALLBACK_ZONE)
    needed = Q(started_at__gte=window)
    for rows in per_connection.values():
        # Every version that can be the current one on the client's date (a day around the server's):
        # with a successor from tomorrow, today's is still the one before it.
        current = {}
        for shift in (-1, 0, 1):
            version = next((v for v in reversed(rows) if v.valid_from <= server_today + timedelta(days=shift)), None)
            if version is not None:
                current[version.pk] = version
        for version in current.values():
            if version.valid_from < since and sequential_program(version):
                ids = set().union(*(slot_routine_ids(d) for d in sequence_slots(version)), set())
                if ids:
                    needed |= Q(routine_id__in=ids, started_at__date__gte=version.valid_from - timedelta(days=1))
    workouts = defaultdict(list)
    has_sets = SetLog.objects.filter(session_exercise__session=OuterRef('pk'))
    for owner_id, pk, routine_id, started_at, offset, marker, counts in (
        WorkoutSession.objects.filter(needed, owner_id__in=client_ids).annotate(
            marker=KeyTransform('assigned_slot', 'plan_snapshot'), counts=Exists(has_sets),
        ).order_by('started_at', 'id').values_list('owner_id', 'id', 'routine_id', 'started_at', 'utc_offset_minutes', 'marker', 'counts')
    ):
        workouts[owner_id].append(Workout(pk, routine_id, started_at, local_day(started_at, offset), offset, marker, counts))

    # The latest workout however old it is: also the client's clock is read from it.
    latest = {owner_id: (started_at, offset) for owner_id, started_at, offset in WorkoutSession.objects.filter(owner_id__in=client_ids)
              .order_by('owner_id', '-started_at', '-id').distinct('owner_id').values_list('owner_id', 'started_at', 'utc_offset_minutes')}
    single = set(CoachAssignment.objects.filter(connection__in=connections, routine__archived_at__isnull=True).values_list('connection_id', flat=True))
    goals = defaultdict(list)
    for goal in Goal.objects.filter(user_id__in=client_ids, kind=Goal.Kind.WORKOUTS).order_by('start_date', 'created_at'):
        goals[goal.user_id].append(goal)
    checkins = defaultdict(set)
    for connection_id, week_start in WeeklyCheckIn.objects.filter(shared_with__in=connections).values_list('shared_with_id', 'week_start'):
        checkins[connection_id].add(week_start)

    from scheduling.services import _used_counts

    packages = list(SessionPackage.objects.filter(connection__in=connections, closed_at__isnull=True)
                    .filter(Q(expires_on__isnull=True) | Q(expires_on__gte=server_today)).order_by('expires_on', 'valid_from', 'created_at'))
    counted = _used_counts(packages) if packages else {}
    by_package, next_package = defaultdict(list), {}
    for package in packages:
        # One that starts later is not there to be used yet, just as a booking cannot take it.
        if package.valid_from > server_today:
            known = next_package.get(package.connection_id)
            if known is None or package.valid_from < known.valid_from:
                next_package[package.connection_id] = package
            continue
        by_package[package.connection_id].append((package, counted.get(package.pk, 0) + package.adjustment))
    services = defaultdict(list)
    for row in (ServiceAgreement.objects.filter(connection__in=connections, status='active')
                .filter(Q(ends_on__isnull=True) | Q(ends_on__gt=server_today)).order_by('ends_on', '-created_at')):
        services[row.connection_id].append(row)
    bookings = {}
    for booking in (Booking.objects.filter(connection__in=connections, status__in=Booking.HOLDS_TIME, ends_at__gt=now)
                    .order_by('connection_id', 'starts_at').distinct('connection_id')):
        bookings[booking.connection_id] = booking

    facts = {}
    for client_id, connection in by_client.items():
        last_at, offset = latest.get(client_id, (None, None))
        # His clock is the one his latest workout was saved with.
        today = _client_today(now, offset)
        weeks = checkins[connection.pk]
        facts[connection.pk] = ClientFacts(
            connection=connection, today=today, last_workout_at=last_at, workouts=workouts[client_id],
            versions=per_connection[connection.pk], has_single_workouts=connection.pk in single, goals=goals[client_id],
            checkin_weeks=weeks, last_checkin=max(weeks, default=None), packages=by_package[connection.pk],
            next_package=next_package.get(connection.pk), services=services[connection.pk], next_booking=bookings.get(connection.pk),
        )
    return facts


def _client_today(now, offset) -> date:
    return timezone.localdate(now, FALLBACK_ZONE) if offset is None else local_day(now, offset)


# ---- the program ----------------------------------------------------------------------------

def program_state(facts) -> dict:
    """The client's program: none, upcoming, active, ending (soon) or finished.

    A calendar plan ends on a date; an assigned program with a set length ends when its last
    workout is done. A plan with an open end never ends and never raises a warning.
    """
    versions, today = facts.versions, facts.today
    upcoming = next((v for v in versions if v.valid_from > today), None)
    latest = next((v for v in reversed(versions) if v.valid_from <= today), None)
    base = {'upcoming': {'name': upcoming.name, 'valid_from': upcoming.valid_from} if upcoming else None}
    if latest is None:
        return {'state': 'upcoming' if upcoming else 'none', 'version_id': None, **base}
    slots = sequence_slots(latest)
    info = {'version_id': str(latest.pk), 'name': latest.name, 'weeks': latest.weeks, 'program_weeks': latest.program_weeks,
            'valid_from': latest.valid_from, 'sequential': False, 'week': None, 'ends_on': None, 'left': None, **base}
    if not slots:
        # The coach ended the plan (a version without days), so there is none now.
        return {**info, 'state': 'upcoming' if upcoming else 'none'}
    if sequential_program(latest):
        done = replay_sequence(latest, slots, ((w.routine_id, w.started_at, w.offset, w.marker) for w in facts.workouts), today)
        next_day, week = sequence_slot(latest, slots, done)
        in_last = sum(d.week == slots[-1].week for d in slots)
        total = len(slots) + max(0, latest.weeks - slots[-1].week) * in_last if latest.weeks else None
        info.update(sequential=True, done=done, total=total, week=week if next_day else latest.weeks or latest.program_weeks,
                    left=max(0, total - done) if total is not None else None)
        if next_day is None:
            return {**info, 'state': 'upcoming' if upcoming else 'finished'}
        ending = total is not None and total - done <= in_last
        return {**info, 'state': 'ending' if ending and not upcoming else 'active'}
    end = version_end(latest)
    if end is not None:
        info['ends_on'] = end - timedelta(days=1)
    if end is not None and today >= end:
        return {**info, 'week': latest.weeks, 'state': 'upcoming' if upcoming else 'finished'}
    info['week'] = (today - latest.valid_from).days // 7 + 1
    ending = end is not None and (end - today).days <= ENDING_DAYS
    return {**info, 'state': 'ending' if ending and not upcoming else 'active'}


# ---- realisation of the plan ----------------------------------------------------------------

def _in_pause(connection, day) -> bool:
    if connection.paused_at is not None and day >= timezone.localdate(connection.paused_at):
        return True
    if (connection.last_paused_at is not None
            and timezone.localdate(connection.last_paused_at) <= day < timezone.localdate(connection.active_since)):
        return True
    return any(start is not None and start <= day.isoformat() < end for start, end in connection.earlier_pauses)


def _unrecorded_pause(connection) -> bool:
    """Resumed before the start of a pause was recorded."""
    return connection.last_paused_at is None and connection.active_since - connection.created_at > timedelta(minutes=1)


def _pause_unknown(connection, day) -> bool:
    """What was before the return from an unrecorded pause cannot be judged."""
    return (_unrecorded_pause(connection) and day < timezone.localdate(connection.active_since)
            or any(start is None and day.isoformat() < end for start, end in connection.earlier_pauses))


def pauses_with_last(connection) -> list:
    """`earlier_pauses` with the last one added, before a new one takes its place."""
    end = timezone.localdate(connection.active_since).isoformat()
    if _unrecorded_pause(connection):
        return [*connection.earlier_pauses, [None, end]]
    start = connection.last_paused_at and timezone.localdate(connection.last_paused_at).isoformat()
    # One within a day excluded no day of the plan.
    return [*connection.earlier_pauses, [start, end]] if start and start < end else connection.earlier_pauses


def week_adherence(facts, monday) -> dict:
    """How the plan went in the week of `monday` (see the module's text for the rules)."""
    connection, today = facts.connection, facts.today
    sunday = monday + timedelta(days=6)
    started = timezone.localdate(connection.created_at)
    trained = [w for w in facts.workouts if w.counts and monday <= w.day <= sunday]
    goal = goal_for_week(facts.goals, monday)
    result = {'mode': 'none', 'planned': None, 'done': 0, 'due': 0, 'missed': 0, 'extra': len(trained), 'percent': None,
              'workouts': len(trained), 'goal': int(goal.target_value) if goal else None, 'over': sunday < today}
    on = min(today, sunday)
    if on < monday:
        return result
    version = version_on(facts.versions, on)
    latest = next((v for v in reversed(facts.versions) if v.valid_from <= on), None)
    if latest is not None and sequence_slots(latest) and sequential_program(latest):
        ids = set().union(*(slot_routine_ids(d) for d in sequence_slots(latest)))
        done = sum(w.routine_id is not None and str(w.routine_id) in {str(i) for i in ids} for w in trained)
        return {**result, 'mode': 'sequence', 'done': done, 'extra': len(trained) - done}
    slots, unsure = [], False
    for i in range(7):
        day = monday + timedelta(days=i)
        if day < started or _in_pause(connection, day):
            continue
        active = version_on(facts.versions, day)
        if active is None or sequential_program(active):
            continue
        planned = plan_day_on(active, day)
        if planned is None or not planned.prescription:
            continue
        ids = {str(x) for x in slot_routine_ids(planned)}
        if not ids or _pause_unknown(connection, day):
            unsure = True
            continue
        slots.append((day, ids))
    if not slots and version is None and not unsure:
        return result
    left = list(trained)
    filled = {}
    # The workout of the same day first, then one made earlier or later in the week.
    for same_day in (True, False):
        for i, (day, ids) in enumerate(slots):
            if i in filled:
                continue
            match = next((w for w in left if w.routine_id is not None and str(w.routine_id) in ids and (not same_day or w.day == day)), None)
            if match is not None:
                filled[i] = match
                left.remove(match)
    open_days = [day for i, (day, _ids) in enumerate(slots) if i not in filled]
    due = sum(day >= today for day in open_days)
    return {
        **result, 'mode': 'calendar', 'planned': len(slots), 'done': len(filled), 'due': due,
        'missed': len(open_days) - due, 'extra': len(left),
        # A share only of a week that is over and wholly known: until then a missed day can still be made up.
        'percent': round(100 * len(filled) / len(slots)) if slots and not unsure and result['over'] else None,
    }


# ---- check-in, package, service -------------------------------------------------------------

def checkin_state(facts) -> dict | None:
    """Whether the agreed weekly check-in arrived: the latest week it is due for. Null when the
    coach did not agree on a day."""
    connection = facts.connection
    if connection.checkin_weekday is None:
        return None
    this_week = monday_of(facts.today)
    due_this_week = this_week + timedelta(days=connection.checkin_weekday)
    # Overdue only once the agreed day is over.
    week = this_week if facts.today > due_this_week else this_week - timedelta(weeks=1)
    due_on = week + timedelta(days=connection.checkin_weekday)
    agreed_from = max(filter(None, [connection.checkin_since, timezone.localdate(connection.active_since)]))
    received = week in facts.checkin_weeks
    missing = not received and connection.paused_at is None and due_on >= agreed_from
    return {'weekday': connection.checkin_weekday, 'next_due': due_this_week if this_week not in facts.checkin_weeks and facts.today <= due_this_week
            else due_this_week + timedelta(weeks=1),
            'missing_week': week if missing else None, 'this_week_received': this_week in facts.checkin_weeks}


def package_state(facts) -> dict | None:
    """What is left of the client's valid packages together, and the earliest date some of it is lost."""
    if not facts.packages:
        return None
    left = [(package, max(0, package.total - used)) for package, used in facts.packages]
    remaining = sum(n for _package, n in left)
    expiring = next(((p, n) for p, n in left if n and p.expires_on), None)
    newest = max(facts.packages, key=lambda row: (row[0].valid_from, row[0].created_at))[0]
    return {
        'package_id': str(newest.pk), 'name': newest.name, 'remaining': remaining, 'total': sum(p.total for p, _used in facts.packages),
        'low': remaining <= LOW_SESSIONS and any(used > 0 for _package, used in facts.packages),
        'expires_on': expiring[0].expires_on if expiring else None,
        'expiring': {'id': str(expiring[0].pk), 'name': expiring[0].name, 'remaining': expiring[1], 'expires_on': expiring[0].expires_on}
        if expiring and (expiring[0].expires_on - facts.today).days <= ENDING_DAYS else None,
    }


def service_state(facts) -> dict | None:
    """The service agreed now. One that renews by itself has no end."""
    if not facts.services:
        return None
    # Any without an end keeps the collaboration agreed; else the one that lasts longest.
    row = next((s for s in facts.services if s.ends_on is None), facts.services[-1])
    ending = row.ends_on is not None and (row.ends_on - facts.today).days <= ENDING_DAYS
    return {'id': str(row.pk), 'name': row.name, 'ends_on': row.ends_on, 'ending': ending}


# ---- what the coach should know -------------------------------------------------------------

def reasons(facts, *, inactive_days=7, now=None) -> list:
    """Facts that call for the coach, most pressing first. Each has a stable `key`, so it raises one
    task however often it is looked at. A paused client raises none."""
    now = now or timezone.now()
    connection = facts.connection
    if connection.paused_at is not None:
        return []
    result = []
    profile = connection.client.profile

    def add(kind, key, event_at, **data):
        result.append({'kind': kind, 'key': str(key)[:64], 'event_at': event_at, 'data': data})

    def moment(day):
        return min(now, timezone.make_aware(datetime.combine(day, datetime.min.time())))

    program = program_state(facts)
    trains = profile.tracks_training
    since = max(filter(None, [facts.last_workout_at, connection.active_since]))
    # Nothing to train yet, or a program that starts later: silence is expected, not a warning.
    if trains and now - since >= timedelta(days=inactive_days) and not (program['state'] == 'upcoming' and facts.last_workout_at is None):
        add('inactive', since.isoformat(), since, since=since.isoformat(),
            last_workout_at=facts.last_workout_at.isoformat() if facts.last_workout_at else None)
    checkin = checkin_state(facts)
    if checkin and checkin['missing_week']:
        week = checkin['missing_week']
        add('checkin_missing', week.isoformat(), moment(week + timedelta(days=connection.checkin_weekday + 1)), week_start=week.isoformat())
    if program['state'] == 'finished':
        ended = program['ends_on']
        add('program_finished', program['version_id'], moment(ended + timedelta(days=1)) if ended else facts.last_workout_at or now, program=program['name'])
    elif program['state'] == 'none' and trains and not facts.has_single_workouts:
        add('no_program', program['version_id'] or f'start:{connection.active_since.isoformat()}', connection.active_since)
    elif program['state'] == 'ending':
        add('program_ending', program['version_id'], now, program=program['name'],
            ends_on=program['ends_on'].isoformat() if program['ends_on'] else None, left=program['left'])
    package = package_state(facts)
    if package:
        if package['low']:
            add('package_low', package['package_id'], now, package=package['name'], remaining=package['remaining'])
        if package['expiring'] and package['expiring']['remaining']:
            e = package['expiring']
            add('package_expiring', f"{e['id']}:{e['expires_on'].isoformat()}", now, package=e['name'], remaining=e['remaining'], expires_on=e['expires_on'].isoformat())
    service = service_state(facts)
    if service and service['ending']:
        add('service_ending', f"{service['id']}:{service['ends_on'].isoformat()}", now, service=service['name'], ends_on=service['ends_on'].isoformat())
    return result
