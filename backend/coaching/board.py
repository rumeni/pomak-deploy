"""The coach's board: where every active client stands, in one answer.

One request for the overview and the client list, with a fixed number of queries however many
clients there are. What waits for the coach (`open`) comes from the same tasks the overview lists,
so the two never disagree and a kind he turned off is quiet everywhere; program, package and
service come from the current facts (coaching/facts.py).

The status is about work to do, separate from the collaboration's own (active / paused / ended).
It is a list of facts, never a judgement about the client or his health.
"""

from collections import defaultdict
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from core.views import require_object_body
from progress.models import Goal
from progress.streak import monday_of
from scheduling.availability import day_bounds
from scheduling.models import Booking

from .facts import checkin_state, package_state, program_state, service_state, week_adherence
from .models import ClientIntake, CoachConnection, CoachTask
from .plan_views import active_connection_for
from .tasks import active_of, open_now, shown_tasks, sync_tasks
from .views import coach_only

K = CoachTask.Kind
ATTENTION = (K.LOW_READINESS, K.INACTIVE, K.CHECKIN_MISSING)
REVIEW = (K.WORKOUT_REVIEW, K.WEEKLY_CHECKIN)


def signals_of(facts, open_tasks, program, package, service) -> list:
    """Everything that applies to the client now, most pressing first. The first is his status."""
    if facts.connection.paused_at is not None:
        return ['paused']
    found = []
    if any(open_tasks.get(kind) for kind in ATTENTION):
        found.append('attention')
    if any(open_tasks.get(kind) for kind in REVIEW):
        found.append('review')
    trains = facts.connection.client.profile.tracks_training
    if program['state'] == 'finished' or (program['state'] == 'none' and trains and not facts.has_single_workouts):
        found.append('no_program')
    if program['state'] == 'ending':
        found.append('program_ending')
    if (package and (package['low'] or package['expiring'])) or (service and service['ending']):
        found.append('package_ending')
    if trains and facts.last_workout_at is None and not found:
        found.append('no_data')
    return found or ['ok']


def _onboarding(facts, intake, program) -> dict:
    """The first steps of a collaboration. Information for the coach; nothing waits for them."""
    return {
        'intake': facts.connection.pk in intake,
        'program': program['state'] != 'none' or facts.has_single_workouts,
        'goal': any(g.status == Goal.Status.ACTIVE for g in facts.goals),
        'first_workout': any(w.counts and w.started_at >= facts.connection.created_at for w in facts.workouts)
        or (facts.last_workout_at is not None and facts.last_workout_at >= facts.connection.created_at),
    }


def client_row(facts, open_tasks, intake) -> dict:
    connection, monday = facts.connection, monday_of(facts.today)
    program, package, service = program_state(facts), package_state(facts), service_state(facts)
    signals = signals_of(facts, open_tasks, program, package, service)
    booking = facts.next_booking
    return {
        'client_id': str(connection.client_id),
        # Which collaboration and access version this was read under (see access_version).
        'connection_id': str(connection.pk), 'access_version': connection.access_version, 'connected_at': connection.created_at,
        'status': signals[0], 'signals': signals, 'open': open_tasks,
        'favorite': connection.coach_favorite, 'tags': connection.coach_tags,
        'last_workout_at': facts.last_workout_at,
        'week': week_adherence(facts, monday), 'last_week': week_adherence(facts, monday - timedelta(weeks=1)),
        'program': {k: v for k, v in program.items() if k != 'version_id'},
        'package': package and {k: package[k] for k in ('name', 'remaining', 'total', 'expires_on', 'low')}
        | {'expiring': package['expiring'] is not None},
        'service': service and {k: service[k] for k in ('name', 'ends_on', 'ending')},
        'checkin': checkin_state(facts),
        'last_checkin': facts.last_checkin,
        'next_booking': {'id': str(booking.pk), 'starts_at': booking.starts_at, 'status': booking.status, 'name': booking.type_name} if booking else None,
        'onboarding': _onboarding(facts, intake, program),
    }


def _periods(coach, facts, now) -> dict:
    """What happened today, this week and last week. Workouts count on the client's own day."""
    today = timezone.localdate(now)
    monday = monday_of(today)
    ranges = {
        'today': (today, today), 'week': (monday, monday + timedelta(days=6)),
        'last_week': (monday - timedelta(weeks=1), monday - timedelta(days=1)),
    }
    bounds = {name: day_bounds(first, last) for name, (first, last) in ranges.items()}
    counted = {}
    for name, (start, end) in bounds.items():
        within = Q(starts_at__gte=start, starts_at__lt=end)
        counted[f'{name}_all'] = Count('id', filter=within)
        counted[f'{name}_missed'] = Count('id', filter=within & Q(attendance=Booking.Attendance.NO_SHOW))
    bookings = Booking.objects.filter(
        coach=coach, status=Booking.Status.CONFIRMED,
        starts_at__gte=bounds['last_week'][0], starts_at__lt=bounds['week'][1],
    ).aggregate(**counted)
    result = {}
    for name, (first, last) in ranges.items():
        trained = [(f.connection.pk, w) for f in facts.values() for w in f.workouts if w.counts and first <= w.day <= last]
        start, end = bounds[name]
        result[name] = {
            'from': first, 'to': last, 'workouts': len(trained), 'trained': len({pk for pk, _workout in trained}),
            'sessions': bookings[f'{name}_all'], 'no_shows': bookings[f'{name}_missed'],
            'new_clients': sum(start <= f.connection.created_at < end for f in facts.values()),
            # A check-in belongs to a week, not to a day.
            'checkins': None if name == 'today' else sum(first in f.checkin_weeks for f in facts.values()),
        }
    return result


class BoardView(APIView):
    def get(self, request):
        coach_only(request)
        now = timezone.now()
        connections = list(active_of(request.user))
        facts = sync_tasks(connections, now)
        waiting = defaultdict(dict)
        rows = (shown_tasks(request.user).filter(open_now(now), connection__in=connections).order_by()
                .values('connection_id', 'kind').annotate(n=Count('id')))
        for row in rows:
            waiting[row['connection_id']][row['kind']] = row['n']
        intake = set(ClientIntake.objects.filter(connection__in=connections).values_list('connection_id', flat=True))
        return Response({
            'server_time': now,
            'periods': _periods(request.user, facts, now),
            'clients': [client_row(facts[c.pk], waiting[c.pk], intake) for c in connections],
        })


class LabelsSerializer(serializers.Serializer):
    connection_id = serializers.UUIDField()
    favorite = serializers.BooleanField(required=False)
    tags = serializers.ListField(
        child=serializers.CharField(max_length=CoachConnection.MAX_TAG_LENGTH, trim_whitespace=True), required=False,
    )

    def validate_tags(self, value):
        # The same tag once, however it is written ("Online", "online").
        tags = list({tag.casefold(): tag for tag in reversed(value)}.values())[::-1]
        if len(tags) > CoachConnection.MAX_TAGS:
            raise serializers.ValidationError(_('At most %(count)d tags for one client.') % {'count': CoachConnection.MAX_TAGS})
        return tags


class ClientLabelsView(APIView):
    """The coach's own marks on a client (favourite, tags): private, the client never gets them."""

    @transaction.atomic
    def patch(self, request, client_id):
        serializer = LabelsSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if 'favorite' not in data and 'tags' not in data:
            raise ValidationError({'detail': _('Nothing to change.')})
        connection = active_connection_for(request, client_id, lock=True, expected=data['connection_id'])
        connection.coach_favorite = data.get('favorite', connection.coach_favorite)
        connection.coach_tags = data.get('tags', connection.coach_tags)
        connection.save(update_fields=['coach_favorite', 'coach_tags', 'updated_at'])
        return Response({'connection_id': str(connection.pk), 'favorite': connection.coach_favorite, 'tags': connection.coach_tags})
