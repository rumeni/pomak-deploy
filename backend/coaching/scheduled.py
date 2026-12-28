"""Messages a coach wrote for later.

Sent by whatever runs next once they are due: the unread poll of any open app (every 30 s), the
queue worker where there is one, or the daily job. The client opening the app is such a poll, so a
due message is always there when it is looked for; only its push may wait for the next poll.
"""

import time

from django.db import transaction
from django.utils import timezone

from .models import CoachConnection, CoachMessage, ScheduledMessage


def next_message_due():
    """When the next scheduled message is to go out (possibly in the past), or None."""
    return ScheduledMessage.objects.order_by('send_at').values_list('send_at', flat=True).first()


def send_due_messages(now=None, *, budget=None, limit=50) -> bool:
    """Send what is due. Returns True if some is left (time or batch limit, or a busy collaboration)."""
    from .views import notify_message

    deadline = time.monotonic() + budget if budget else None
    now = now or timezone.now()
    rows = list(ScheduledMessage.objects.filter(send_at__lte=now).order_by('send_at', 'id').values_list('pk', 'connection_id')[:limit + 1])
    left = len(rows) > limit
    for scheduled_id, connection_id in rows[:limit]:
        if deadline and time.monotonic() > deadline:
            return True
        with transaction.atomic():
            # Never wait for a collaboration busy right now: the next call sends it.
            connection = CoachConnection.objects.select_for_update(skip_locked=True).filter(pk=connection_id).first()
            if connection is None:
                left = True
                continue
            # Read under the lock: a change or a deletion that committed meanwhile wins.
            item = ScheduledMessage.objects.select_for_update().filter(pk=scheduled_id, send_at__lte=now).first()
            if item is None:
                continue
            if connection.ended_at is None:
                message, created = CoachMessage.objects.get_or_create(
                    pk=item.pk, defaults={'connection': connection, 'sender_id': connection.coach_id, 'text': item.text},
                )
                if created:
                    notify_message(connection, connection.coach, message)
            item.delete()
    return left
