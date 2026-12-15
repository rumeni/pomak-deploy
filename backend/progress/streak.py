"""Weekly workout goal and streak: computed every time from the athlete's own data.

Nothing is counted separately, so an edited, deleted or late (offline) workout changes the result
at once. The rules:

- A week runs Monday to Sunday on the athlete's local calendar. A workout belongs to the local
  day it started: its own UTC offset when the app sent one (so a later move to another time zone
  never shifts old weeks), otherwise Europe/Belgrade.
- Only finished workouts with at least one confirmed set count, each once.
- The goal of a week is the "workouts per week" goal in effect during it: the latest one set on
  or before its Sunday and not closed before its Monday. Weeks before the first goal have none,
  and none is invented for them; a week without a goal ends a streak.
- A week is successful when its workouts reach its goal. The streak is the run of successful
  weeks up to the last finished week, plus the current week once it is reached. The current
  week never breaks it while it is still going.
"""

import datetime
from collections import Counter
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db.models import Exists, OuterRef
from django.utils import timezone

from training.models import SetLog, WorkoutSession

from .models import Goal

HISTORY_WEEKS = 26
FALLBACK_ZONE = ZoneInfo(settings.TIME_ZONE)


def monday_of(day: datetime.date) -> datetime.date:
    return day - datetime.timedelta(days=day.weekday())


def local_day(started_at: datetime.datetime, offset_minutes: int | None) -> datetime.date:
    """The athlete's calendar day when the workout started."""
    if offset_minutes is None:
        return started_at.astimezone(FALLBACK_ZONE).date()
    return (started_at.astimezone(datetime.UTC) + datetime.timedelta(minutes=offset_minutes)).date()


def valid_workouts(user):
    """Finished workouts with at least one confirmed set (an emptied one does not count)."""
    has_sets = SetLog.objects.filter(session_exercise__session=OuterRef('pk'))
    return WorkoutSession.objects.filter(owner=user).filter(Exists(has_sets))


def valid_workouts_of(owner_ids):
    """The same finished workouts with sets, for several people at once (a coach's clients)."""
    has_sets = SetLog.objects.filter(session_exercise__session=OuterRef('pk'))
    return WorkoutSession.objects.filter(owner_id__in=owner_ids).filter(Exists(has_sets))


def workout_days(user, first_day: datetime.date, last_day: datetime.date | None = None) -> list[tuple[str, datetime.date]]:
    # A day of margin: a workout late on the day before in UTC can be local on first_day.
    since = datetime.datetime.combine(max(first_day, datetime.date.min + datetime.timedelta(days=1)) - datetime.timedelta(days=1), datetime.time.min, tzinfo=datetime.UTC)
    workouts = valid_workouts(user).filter(started_at__gte=since)
    if last_day is not None and last_day <= datetime.date.max - datetime.timedelta(days=2):
        until = datetime.datetime.combine(last_day + datetime.timedelta(days=2), datetime.time.min, tzinfo=datetime.UTC)
        workouts = workouts.filter(started_at__lt=until)
    rows = workouts.values_list('id', 'started_at', 'utc_offset_minutes')
    return [(str(pk), day) for pk, started, offset in rows
            if (day := local_day(started, offset)) >= first_day and (last_day is None or day <= last_day)]


def goal_for_week(goals: list[Goal], monday: datetime.date) -> Goal | None:
    """The goal that applies to the week: the latest set by its Sunday that was still open on its Monday."""
    sunday = monday + datetime.timedelta(days=6)
    best = None
    for goal in goals:  # oldest first, so the last match is the latest
        if goal.start_date <= sunday and (goal.closed_on is None or goal.closed_on >= monday):
            best = goal
    return best


def weeks_from(first: datetime.date, last: datetime.date):
    week = first
    while week <= last:
        yield week
        week += datetime.timedelta(weeks=1)


def summary(user, today: datetime.date) -> dict:
    this_monday = monday_of(today)
    goals = list(Goal.objects.filter(user=user, kind=Goal.Kind.WORKOUTS).order_by('start_date', 'created_at'))
    first_monday = min([monday_of(goals[0].start_date), this_monday]) if goals else this_monday

    days = workout_days(user, first_monday, this_monday + datetime.timedelta(days=6))
    per_week = Counter(monday_of(day) for _, day in days)
    per_day = Counter(day for _, day in days if day >= this_monday)

    weeks = []
    for monday in weeks_from(first_monday, this_monday):
        goal = goal_for_week(goals, monday)
        target = int(goal.target_value) if goal else None
        count = per_week.get(monday, 0)
        weeks.append({
            'week_start': monday, 'count': count, 'target': target,
            'met': target is not None and count >= target, 'current': monday == this_monday,
        })

    # Longest: any run of successful weeks, the current one included once reached.
    longest = run = 0
    for week in weeks:
        run = run + 1 if week['met'] else 0
        longest = max(longest, run)
    # Keep the completed-weeks maximum separately for an offline undo of a record streak.
    completed_longest = 0
    completed_run = 0
    for week in weeks[:-1]:
        completed_run = completed_run + 1 if week['met'] else 0
        completed_longest = max(completed_longest, completed_run)
    # Current: back from the last finished week; the week still going only adds, never breaks.
    current = 0
    for week in reversed(weeks[:-1]):
        if not week['met']:
            break
        current += 1
    this_week = weeks[-1]
    if this_week['met']:
        current += 1

    active = next((g for g in reversed(goals) if g.status == Goal.Status.ACTIVE), None)
    target = this_week['target']
    days_left = 6 - today.weekday()  # after today
    return {
        'today': today,
        'goal': {'id': str(active.id), 'target': int(active.target_value), 'start_date': active.start_date} if active else None,
        # From the starting questions; a suggestion only, never counted as a goal.
        'suggested_target': user.profile.weekly_workouts_target,
        'week': {
            'week_start': this_monday,
            'week_end': this_monday + datetime.timedelta(days=6),
            'count': this_week['count'],
            'target': target,
            'met': this_week['met'],
            'remaining': max(0, target - this_week['count']) if target else None,
            'days_left': days_left,
            'days': [{'date': this_monday + datetime.timedelta(days=i), 'count': per_day.get(this_monday + datetime.timedelta(days=i), 0)}
                     for i in range(7)],
            # So the app can add workouts still waiting to be sent without counting any twice.
            'session_ids': sorted(pk for pk, day in days if day >= this_monday),
        },
        'streak': {'current': current, 'longest': longest, 'includes_this_week': this_week['met']},
        'completed_longest': completed_longest,
        'session_days': {pk: day for pk, day in days if day >= this_monday},
        'history': [
            {k: w[k] for k in ('week_start', 'count', 'target', 'met', 'current')}
            for w in reversed(weeks[-HISTORY_WEEKS:]) if w['target'] is not None or w['count']
        ],
        'goals': [
            {'target': int(g.target_value), 'start_date': g.start_date, 'closed_on': g.closed_on, 'status': g.status}
            for g in reversed(goals)
        ][:20],
    }


def parse_today(value: str | None) -> datetime.date:
    """The athlete's own date (the app knows his time zone). Within a day of UTC, else server date."""
    utc_today = timezone.now().astimezone(datetime.UTC).date()
    if not value:
        return timezone.localdate()
    try:
        day = datetime.date.fromisoformat(value)
    except ValueError:
        raise ValueError('today') from None
    if abs((day - utc_today).days) > 1:
        raise ValueError('today')
    return day
