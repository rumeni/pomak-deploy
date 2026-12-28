"""Protected daily maintenance endpoint, called by Vercel Cron in production."""

import os
import secrets
from datetime import timedelta

from django.http import HttpResponseNotFound, JsonResponse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET

from .maintenance import cleanup_expired_auth_throttle_buckets


@never_cache
@require_GET
def cleanup_auth_throttle_cron(request):
    # Fail closed when no secret is configured. Do not trust cron user-agent.
    secret = os.environ.get('CRON_SECRET', '')
    if not secret:
        return HttpResponseNotFound()
    expected = f'Bearer {secret}'
    if not secrets.compare_digest(request.headers.get('Authorization', ''), expected):
        return JsonResponse({'detail': 'Unauthorized'}, status=401)
    deleted, more = cleanup_expired_auth_throttle_buckets()
    # Pictures uploaded for a message that was never sent (one daily job on the Hobby plan).
    from coaching.media import delete_orphan_images
    from notifications.push import drain

    delete_orphan_images()
    # Profile statistics: the once-a-day markers and very old daily totals.
    from coaching.stats import forget_old

    forget_old()
    # Session reminders and scheduled messages: send what is due, and plan the next days' wake-ups.
    from coaching.scheduled import next_message_due, send_due_messages
    from coaching.weeks import next_checkin_reminder, send_checkin_reminders
    from notifications.push import plan_wakeup
    from scheduling.services import next_reminder_due, send_due_reminders

    send_due_reminders(budget=5.0)
    send_due_messages(budget=5.0)
    more_checkins = send_checkin_reminders(budget=2.0)
    plan_wakeup(min((due for due in (next_reminder_due(), next_message_due(), next_checkin_reminder(), timezone.now() if more_checkins else None) if due), default=None))  # recovers a lost wake-up of the queue worker
    drain(5.0)  # delivers what is left and drops what is too old
    from notifications.models import PushRevocation

    PushRevocation.objects.filter(created_at__lt=timezone.now() - timedelta(days=7)).delete()
    return JsonResponse({'status': 'ok', 'deleted': deleted, 'more_expired': more})

