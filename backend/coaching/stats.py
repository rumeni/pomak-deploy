"""Profile statistics for coaches: how many people saw, saved, compared and asked, and from where.

Only daily totals are kept (CoachStat). To count a person once a day, CoachStatSeen holds a keyed
hash of the viewer for that day (an HMAC of the account id or the address with the server's secret)
and is deleted after two days. No endpoint tells a coach who looked at his profile.

Counting never breaks the request it belongs to: a failure is logged and the request goes on.
"""

import datetime
import hashlib
import hmac
import logging

from django.conf import settings
from django.db import DatabaseError, connection, transaction
from django.db.models import Sum
from django.utils import timezone
from django.utils.translation import gettext as _
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle
from rest_framework.views import APIView

from .models import STAT_SOURCES, CoachStat, CoachStatSeen

log = logging.getLogger(__name__)

PERIODS = (7, 30)
SEEN_DAYS = 2
KEEP_DAYS = 400


def source_of(request) -> str:
    value = request.query_params.get('src', '')
    return value if value in STAT_SOURCES else CoachStat.Source.OTHER


def viewer_key(request, day: datetime.date) -> str:
    """A keyed hash that changes every day: the same person on the same day, nothing more."""
    user = getattr(request, 'user', None)
    who = f'u:{user.pk}' if user is not None and user.is_authenticated else f'a:{BaseThrottle().get_ident(request)}'
    return hmac.new(settings.SECRET_KEY.encode(), f'{who}|{day.isoformat()}'.encode(), hashlib.sha256).hexdigest()


def _first_today(coach_ids: list, kind: str, key: str, day: datetime.date) -> list:
    """The coaches this viewer has not been counted for today (one statement for all of them)."""
    rows = ', '.join(['(%s, %s, %s, %s)'] * len(coach_ids))
    with connection.cursor() as cursor:
        cursor.execute(
            f'INSERT INTO {CoachStatSeen._meta.db_table} (coach_id, day, kind, viewer) VALUES {rows} '
            'ON CONFLICT (coach_id, day, kind, viewer) DO NOTHING RETURNING coach_id',
            [value for coach_id in coach_ids for value in (coach_id, day, kind, key)],
        )
        return [row[0] for row in cursor.fetchall()]


def _add(coach_ids: list, kind: str, source: str, day: datetime.date) -> None:
    table = CoachStat._meta.db_table
    rows = ', '.join(['(%s, %s, %s, %s, 1)'] * len(coach_ids))
    with connection.cursor() as cursor:
        cursor.execute(
            f'INSERT INTO {table} (coach_id, day, kind, source, count) VALUES {rows} '
            f'ON CONFLICT (coach_id, day, kind, source) DO UPDATE SET count = {table}.count + 1',
            [value for coach_id in coach_ids for value in (coach_id, day, kind, source)],
        )


def record(coach_ids, kind: str, source: str = CoachStat.Source.OTHER, request=None) -> None:
    """Count one event for one coach or several (a comparison). With a request, the same person
    counts once a day per coach and kind; a coach never counts on his own profile."""
    ids = [coach_ids] if not isinstance(coach_ids, (list, tuple, set)) else list(dict.fromkeys(coach_ids))
    if request is not None:
        ids = [i for i in ids if i != getattr(request.user, 'pk', None)]
    if not ids:
        return
    day = timezone.localdate()
    try:
        with transaction.atomic():
            if request is not None:
                ids = _first_today(ids, kind, viewer_key(request, day), day)
            if ids:
                _add(ids, kind, source, day)
    except DatabaseError:
        log.exception('Coach statistics not recorded')


def forget_old(today: datetime.date | None = None) -> None:
    """Daily cleanup: the once-a-day markers after two days, totals after about 13 months."""
    today = today or timezone.localdate()
    CoachStatSeen.objects.filter(day__lt=today - datetime.timedelta(days=SEEN_DAYS)).delete()
    CoachStat.objects.filter(day__lt=today - datetime.timedelta(days=KEEP_DAYS)).delete()


def totals(rows) -> dict:
    result = {kind: 0 for kind in CoachStat.Kind.values}
    for row in rows:
        result[row['kind']] += row['total']
    return result


class CoachStatsView(APIView):
    """GET ?days=7|30: the coach's own numbers for the period, the period before, where views come
    from and views per day."""

    def get(self, request):
        if not request.user.profile.is_coach:
            raise PermissionDenied()
        try:
            days = int(request.query_params.get('days', 7))
        except ValueError:
            days = 0
        if days not in PERIODS:
            raise ValidationError({'days': _('Choose 7 or 30 days.')})
        today = timezone.localdate()
        first = today - datetime.timedelta(days=days - 1)
        before = first - datetime.timedelta(days=days)
        mine = CoachStat.objects.filter(coach=request.user)
        current = mine.filter(day__gte=first, day__lte=today)
        previous = mine.filter(day__gte=before, day__lt=first)
        by_day = dict(current.filter(kind=CoachStat.Kind.VIEW).values_list('day').annotate(total=Sum('count')))
        sources = current.filter(kind=CoachStat.Kind.VIEW).values('source').annotate(total=Sum('count')).order_by('-total', 'source')
        return Response({
            'days': days,
            'from': first,
            'to': today,
            'totals': totals(current.values('kind').annotate(total=Sum('count'))),
            'previous': totals(previous.values('kind').annotate(total=Sum('count'))),
            'sources': [{'source': row['source'], 'count': row['total']} for row in sources],
            'views_by_day': [
                {'date': first + datetime.timedelta(days=i), 'count': by_day.get(first + datetime.timedelta(days=i), 0)}
                for i in range(days)
            ],
        })
