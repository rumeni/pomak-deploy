"""The weekly check-in as an agreement between coach and client, and the coach's look at a week.

- The coach sets the weekday he expects it on; the client is reminded once on that day (from
  REMIND_AT, unless he turned that off or already sent it) and the coach may remind him once a day.
- The coach marks a week as reviewed, with a comment (an ordinary message about that week) and
  what was agreed for the next one. He never changes the client's answers.
"""

import time
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from core.views import require_object_body
from notifications.push import notify, request_handoff
from progress.models import WeeklyCheckIn
from progress.streak import monday_of

from .models import CoachConnection, CoachMessage, CoachTask, WeekFeedback
from .plan_views import active_connection_for
from .views import client_only, display_name

REMIND_AT, REMIND_UNTIL = 17, 21  # hours, schedule time zone


class AlreadyReminded(APIException):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self):
        super().__init__({'detail': _('You have already sent a reminder today.'), 'code': 'already_reminded'})


def checkin_setup(connection) -> dict:
    return {
        'connection_id': str(connection.pk), 'weekday': connection.checkin_weekday,
        'reminders': connection.client_checkin_reminders, 'reminded_on': connection.checkin_reminded_on,
    }


class CheckinSetupSerializer(serializers.Serializer):
    connection_id = serializers.UUIDField()
    weekday = serializers.IntegerField(min_value=0, max_value=6, allow_null=True)


class ClientCheckinSetupView(APIView):
    """The coach: which day of the week he expects this client's check-in (null: none expected)."""

    def get(self, request, client_id):
        return Response(checkin_setup(active_connection_for(request, client_id)))

    @transaction.atomic
    def put(self, request, client_id):
        serializer = CheckinSetupSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        connection = active_connection_for(request, client_id, lock=True, expected=data['connection_id'])
        if connection.checkin_weekday != data['weekday']:
            connection.checkin_weekday = data['weekday']
            # Expected from now on: a day already gone is never counted as not sent.
            connection.checkin_since = timezone.localdate() if data['weekday'] is not None else None
            connection.save(update_fields=['checkin_weekday', 'checkin_since', 'updated_at'])
            request_handoff()  # the queue worker plans its wake-up for the new day
        return Response(checkin_setup(connection))


class MyCheckinSetupView(APIView):
    """The client: the day agreed with his coach, and whether he wants to be reminded of it."""

    class Input(serializers.Serializer):
        connection_id = serializers.UUIDField()
        reminders = serializers.BooleanField()

    def get(self, request):
        client_only(request)
        connection = CoachConnection.objects.filter(client=request.user, ended_at__isnull=True).first()
        return Response(checkin_setup(connection) if connection else {'connection_id': None, 'weekday': None, 'reminders': True, 'reminded_on': None})

    @transaction.atomic
    def patch(self, request):
        client_only(request)
        serializer = self.Input(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        connection = CoachConnection.objects.select_for_update().filter(client=request.user, ended_at__isnull=True).first()
        if connection is None or connection.pk != serializer.validated_data['connection_id']:
            from .errors import CollaborationChanged
            raise CollaborationChanged()
        connection.client_checkin_reminders = serializer.validated_data['reminders']
        connection.save(update_fields=['client_checkin_reminders', 'updated_at'])
        request_handoff()
        return Response(checkin_setup(connection))


def _sent(connection, monday) -> bool:
    return WeeklyCheckIn.objects.filter(user_id=connection.client_id, week_start=monday, shared_with=connection).exists()


def _remind(connection, monday, today, *, automatic=False):
    """Call with the collaboration locked."""
    connection.checkin_reminded_on = today
    connection.save(update_fields=['checkin_reminded_on', 'updated_at'])
    notify(connection.client, title='POMAK', body=_('Time for your weekly check-in.'), url=f'/napredak/nedelja?od={monday.isoformat()}#osvrt',
           tag=f'checkin-{connection.pk}', valid_until=timezone.now() + timedelta(hours=12),
           guard={'kind': 'checkin_reminder', 'connection': str(connection.pk), 'week': monday.isoformat(), 'automatic': automatic})


def reminder_guard(guard) -> bool:
    """Right before a queued reminder is sent: still working together, and still not sent. An automatic
    one also needs the agreement and the client's wish to be reminded to still stand."""
    connection = CoachConnection.objects.filter(pk=guard.get('connection'), ended_at__isnull=True, paused_at__isnull=True).first()
    if connection is None or guard.get('automatic') and not (connection.client_checkin_reminders and connection.checkin_weekday is not None):
        return False
    return not _sent(connection, guard.get('week'))


class CheckinReminderView(APIView):
    """The coach reminds the client of a check-in that has not come, at most once a day."""

    class Input(serializers.Serializer):
        connection_id = serializers.UUIDField()
        week = serializers.DateField()

    @transaction.atomic
    def post(self, request, client_id):
        serializer = self.Input(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        connection = active_connection_for(request, client_id, lock=True, expected=data['connection_id'])
        today, monday = timezone.localdate(), monday_of(data['week'])
        if monday not in (monday_of(today), monday_of(today) - timedelta(weeks=1)):
            raise ValidationError({'week': _('You can ask for the check-in of this or the last week.')})
        if connection.paused_at is not None:
            raise ValidationError({'detail': _('This client is paused.')})
        if _sent(connection, monday):
            raise ValidationError({'detail': _('The check-in has already arrived.')})
        if connection.checkin_reminded_on == today:
            raise AlreadyReminded()
        _remind(connection, monday, today)
        return Response(checkin_setup(connection))


def send_checkin_reminders(now=None, *, budget=1.0, limit=20) -> bool:
    """The automatic reminder on the agreed day. Run by the polls of open apps, the queue worker
    and the daily job, like scheduled messages; each client gets it once. Returns True if some are
    left for today (time or batch limit, or a busy collaboration), so the worker continues in a new call."""
    now = now or timezone.now()
    local = timezone.localtime(now)
    if not REMIND_AT <= local.hour < REMIND_UNTIL:
        return False
    today, monday = local.date(), monday_of(local.date())
    deadline = time.monotonic() + budget
    due = CoachConnection.objects.filter(
        ended_at__isnull=True, paused_at__isnull=True, checkin_weekday=today.weekday(), client_checkin_reminders=True,
    ).exclude(checkin_reminded_on=today).exclude(pk__in=WeeklyCheckIn.objects.filter(week_start=monday, shared_with__isnull=False).values('shared_with'))
    rows = list(due.order_by('pk').values_list('pk', flat=True)[:limit + 1])
    left = len(rows) > limit
    for pk in rows[:limit]:
        if time.monotonic() > deadline:
            return True
        with transaction.atomic():
            # A collaboration busy right now is left to the next call.
            connection = due.select_for_update(skip_locked=True, of=('self',)).filter(pk=pk).first()
            if connection is not None:
                _remind(connection, monday, today, automatic=True)
            else:
                left = left or due.filter(pk=pk).exists()  # busy, not already handled
    return left


def next_checkin_reminder(now=None):
    """When the queue worker should wake up for the next automatic reminder, or None."""
    local = timezone.localtime(now or timezone.now())
    days = set(CoachConnection.objects.filter(ended_at__isnull=True, paused_at__isnull=True, client_checkin_reminders=True, checkin_weekday__isnull=False)
               .values_list('checkin_weekday', flat=True))
    for ahead in range(8):
        at = (local + timedelta(days=ahead)).replace(hour=REMIND_AT, minute=0, second=0, microsecond=0)
        if at > local and at.weekday() in days:
            return at
    return None


def feedback_summary(row):
    return {'reviewed_at': row.reviewed_at, 'next_steps': row.next_steps} if row else None


class WeekReviewedView(APIView):
    """The coach has looked at the week: closes the check-in's task, and tells the client once."""

    class Input(serializers.Serializer):
        connection_id = serializers.UUIDField()
        # The comment is a message; its ID is made by the app, so a retry never sends it twice.
        message_id = serializers.UUIDField(required=False)
        comment = serializers.CharField(max_length=800, required=False, allow_blank=True, default='', trim_whitespace=True)
        next_steps = serializers.CharField(max_length=WeekFeedback.MAX_NEXT_STEPS, required=False, allow_blank=True, trim_whitespace=True)

        def validate(self, data):
            if data['comment'] and 'message_id' not in data:
                raise serializers.ValidationError({'message_id': 'A comment needs an ID.'})
            return data

    @transaction.atomic
    def post(self, request, client_id, day):
        from progress.views import week_monday

        serializer = self.Input(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        monday = week_monday(day)
        if monday > timezone.localdate():
            raise ValidationError({'week': _('That week has not started yet.')})
        connection = active_connection_for(request, client_id, lock=True, expected=data['connection_id'])
        now = timezone.now()
        row = WeekFeedback.objects.filter(connection=connection, week_start=monday).first()
        first_time = row is None
        steps = data.get('next_steps', row.next_steps if row else '')
        news = bool(first_time or steps != row.next_steps)
        if first_time:
            row = WeekFeedback.objects.create(connection=connection, week_start=monday, reviewed_at=now, next_steps=steps)
        elif news:
            row.reviewed_at, row.next_steps = now, steps
            row.save(update_fields=['reviewed_at', 'next_steps', 'updated_at'])
        if data['comment']:
            message, created = CoachMessage.objects.get_or_create(
                pk=data['message_id'], defaults={'connection': connection, 'sender': request.user, 'text': data['comment'], 'week_start': monday},
            )
            if not created and (message.connection_id != connection.pk or message.sender_id != request.user.pk or message.week_start != monday):
                raise ValidationError({'message_id': 'This message ID is already in use.'})
            news = news or created
        connection.tasks.filter(kind=CoachTask.Kind.WEEKLY_CHECKIN, key=monday.isoformat(), status=CoachTask.Status.OPEN).update(
            status=CoachTask.Status.DONE, resolved_at=now, auto_resolved=False, snoozed_until=None, updated_at=now,
        )
        if news:
            notify(connection.client, title=display_name(request.user), body=_('Reviewed your week.'),
                   url=f'/napredak/nedelja?od={monday.isoformat()}', tag=f'week-reviewed-{connection.pk}')
        return Response(feedback_summary(row))
