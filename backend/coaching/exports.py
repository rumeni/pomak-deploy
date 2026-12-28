"""CSV files of one client for his coach: the same data the screens show, under the same consents.

A column the client does not share is left out of the file, never filled in. Names and headings
are in the language of the request; numbers use a dot, dates are ISO, as in the account export.
"""

import datetime

from django.http import HttpResponse
from django.utils import timezone
from django.utils.translation import gettext as _
from rest_framework.exceptions import ValidationError
from rest_framework.views import APIView

from accounts.export import _csv
from core.i18n import localized_name
from progress.overview import week_overview
from progress.streak import goal_for_week, local_day, monday_of
from progress.weekly import _readiness
from scheduling.availability import LOCAL, day_bounds
from scheduling.models import Booking, SessionPackage
from scheduling.services import _used_counts
from training.models import Exercise, RoutineSet
from training.progress import MAX_E1RM_REPS, estimated_1rm
from training.stats import E1RM_MEASUREMENTS, _sessions, _totals

from .facts import load_facts, week_adherence
from .plan_views import active_connection_for
from .views import parse_uuid

MAX_DAYS = 366
KINDS = ('report', 'workouts', 'exercise', 'sessions', 'packages')


def _dates(request):
    today = timezone.localdate()
    try:
        last = datetime.date.fromisoformat(request.query_params['to']) if request.query_params.get('to') else today
        first = datetime.date.fromisoformat(request.query_params['from']) if request.query_params.get('from') else last - datetime.timedelta(days=29)
    except ValueError:
        raise ValidationError({'from': _('Invalid date.')}) from None
    if not 2000 <= first.year <= 2100 or not 2000 <= last.year <= 2100 or last < first or (last - first).days >= MAX_DAYS:
        raise ValidationError({'to': _('Choose a period of up to one year.')})
    return first, last


def _report(connection, first, last):
    """One row per week, oldest first (a week belongs to the period by its Monday)."""
    client, today = connection.client, timezone.localdate()
    monday, last = monday_of(first), min(last, today)
    facts = load_facts([connection], weeks=max(1, (today - monday).days // 7 + 1))[connection.pk]
    header = [_('Week from'), _('Workouts'), _('Weekly goal'), _('Planned'), _('Done from the plan'), _('Missed'), _('Extra'),
              _('Working sets'), _('Volume (kg)'), _('Average RPE'), _('Check-in received')]
    if connection.share_nutrition:
        header += [_('Complete nutrition days'), _('Average kcal'), _('Average target kcal'), _('Average protein (g)')]
    if connection.share_measurements:
        header += [_('Weight (kg)')]
    if connection.share_readiness:
        header += [_('Average readiness')]
    rows = []
    while monday <= last:
        overview = week_overview(client, monday)
        sessions = _sessions(client, monday, monday + datetime.timedelta(days=6))
        totals, went = _totals(sessions), week_adherence(facts, monday)
        planned = went['mode'] == 'calendar'
        goal = goal_for_week(facts.goals, monday)
        row = [monday, overview['workouts']['count'], int(goal.target_value) if goal else None,
               went['planned'] if planned else None, went['done'] if went['mode'] != 'none' else None,
               went['missed'] if planned else None, went['extra'] if went['mode'] != 'none' else None,
               totals['working_sets'], totals['volume_kg'], totals['avg_rpe'], _('yes') if monday in facts.checkin_weeks else _('no')]
        if connection.share_nutrition:
            food = overview['nutrition']
            row += [food['complete_days'], food['avg_kcal'], food['avg_target_kcal'], food['avg_protein_g']]
        if connection.share_measurements:
            row += [overview['weight']['latest'] if overview['weight'] else None]
        if connection.share_readiness:
            readiness = _readiness(sessions)
            row += [readiness['avg_score'] if readiness else None]
        rows.append(row)
        monday += datetime.timedelta(weeks=1)
    return header, rows


def _set_type(value):
    return RoutineSet.SetType(value).label


def _workouts(connection, first, last):
    header = [_('Date'), _('Workout'), _('Exercise'), _('Set'), _('Set type'), _('Weight (kg)'), _('Reps'), _('Duration (s)'), _('Distance (m)'), 'RPE']
    return header, [
        [local_day(s.started_at, s.utc_offset_minutes), s.name, localized_name(item.exercise), i, _set_type(x.set_type),
         x.weight_kg, x.reps, x.duration_seconds, x.distance_m, x.rpe]
        for s in _sessions(connection.client, first, last) for item in s.exercises.all() for i, x in enumerate(item.sets.all(), start=1)
    ]


def _exercise(connection, first, last, exercise_id):
    """One exercise, one row per workout: the best set and the totals of its working sets."""
    exercise = Exercise.visible_to(connection.client).filter(pk=parse_uuid(exercise_id, 'exercise_id')).first()
    if exercise is None:
        raise ValidationError({'exercise_id': _('Choose an exercise.')})
    header = [_('Date'), _('Workout'), _('Exercise'), _('Heaviest (kg)'), _('Most reps'), _('Longest (s)'), _('Farthest (m)'),
              _('Working sets'), _('Volume (kg)'), _('Estimated 1RM (kg)')]
    rows = []
    for session in _sessions(connection.client, first, last):
        for item in session.exercises.all():
            sets = [x for x in item.sets.all() if x.set_type == RoutineSet.SetType.WORKING] if item.exercise_id == exercise.pk else []
            if not sets:
                continue
            loaded = [x for x in sets if x.weight_kg is not None and x.reps]
            best = max((estimated_1rm(x.weight_kg, x.reps, x.rpe) for x in loaded if x.reps <= MAX_E1RM_REPS and x.weight_kg > 0),
                       default=None) if exercise.measurement in E1RM_MEASUREMENTS else None
            volume = sum(x.weight_kg * x.reps * exercise.volume_factor for x in loaded) if exercise.measurement == Exercise.Measurement.WEIGHT_REPS else None
            rows.append([
                local_day(session.started_at, session.utc_offset_minutes), session.name, localized_name(exercise),
                max((x.weight_kg for x in sets if x.weight_kg is not None), default=None), max((x.reps for x in sets if x.reps), default=None),
                max((x.duration_seconds for x in sets if x.duration_seconds), default=None),
                max((x.distance_m for x in sets if x.distance_m), default=None),
                len(sets), volume, round(best, 1) if best is not None else None,
            ])
    return header, rows


def _booked(connection, first, last):
    start, end = day_bounds(first, last)
    header = [_('Date'), _('From'), _('To'), _('Session'), _('Status'), _('Attendance'), _('Package'), _('Uses the package')]
    rows = Booking.objects.filter(connection=connection, starts_at__gte=start, starts_at__lt=end).select_related('package').order_by('starts_at')
    return header, [
        [b.starts_at.astimezone(LOCAL).date(), b.starts_at.astimezone(LOCAL).strftime('%H:%M'), b.ends_at.astimezone(LOCAL).strftime('%H:%M'),
         b.type_name, b.get_status_display(), b.get_attendance_display() if b.attendance else '', b.package.name if b.package_id else '',
         _('yes') if b.package_id and ((b.status == Booking.Status.CONFIRMED and not b.released) or b.charged) else _('no')]
        for b in rows
    ]


def _packages(connection):
    packages = list(SessionPackage.objects.filter(connection=connection).order_by('valid_from', 'created_at'))
    used = _used_counts(packages)
    header = [_('Package'), _('Total'), _('Used'), _('Remaining'), _('Valid from'), _('Expires'), _('Closed')]
    rows = []
    for p in packages:
        spent = used.get(p.pk, 0) + p.adjustment
        rows.append([p.name, p.total, spent, max(0, p.total - spent), p.valid_from, p.expires_on, _('yes') if p.closed_at else _('no')])
    return header, rows


class ClientExportView(APIView):
    def get(self, request, client_id):
        connection = active_connection_for(request, client_id)
        kind = request.query_params.get('kind', '')
        if kind not in KINDS:
            raise ValidationError({'kind': _('Choose what to export.')})
        if kind == 'packages':
            header, rows = _packages(connection)
        else:
            first, last = _dates(request)
            if kind == 'exercise':
                header, rows = _exercise(connection, first, last, request.query_params.get('exercise_id'))
            else:
                header, rows = {'report': _report, 'workouts': _workouts, 'sessions': _booked}[kind](connection, first, last)
        response = HttpResponse(_csv(header, rows), content_type='text/csv; charset=utf-8')
        # No name of the client in the file name: it ends up in download lists.
        response['Content-Disposition'] = f'attachment; filename="pomak-{kind}-{timezone.localdate()}.csv"'
        response['Cache-Control'] = 'no-store'
        return response
