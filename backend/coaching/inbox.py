"""Unread messages: one forward read cursor per side of a collaboration."""

from django.db import transaction
from django.db.models import Count, F, Q

from .models import CoachConnection, CoachMessage


def _after(side):
    """Messages after this side's read cursor (or all of them when it has read nothing)."""
    at, ident = f'connection__{side}_read_at', f'connection__{side}_read_id'
    return (
        Q(**{f'{at}__isnull': True})
        | Q(created_at__gt=F(at))
        | Q(created_at=F(at), id__gt=F(ident))
    )


def unread_counts(user, connections=None) -> dict:
    """Unread messages per collaboration of this user (only the other side's messages count)."""
    rows = CoachMessage.objects.filter(deleted_at__isnull=True).exclude(sender=user).filter(
        (Q(connection__coach=user) & _after('coach')) | (Q(connection__client=user) & _after('client')),
    )
    if connections is not None:
        rows = rows.filter(connection__in=connections)
    return dict(rows.values('connection_id').annotate(n=Count('id')).values_list('connection_id', 'n'))


def mark_read(user, message) -> int:
    """Everything up to this message is read for the user's side; returns what is still unread.

    The cursor only moves forward, so an older view (another tab, a delayed request) never makes
    messages unread again. The collaboration row is locked, as in every other write to it.
    """
    with transaction.atomic():
        connection = CoachConnection.objects.select_for_update().get(pk=message.connection_id)
        side = 'coach' if connection.coach_id == user.pk else 'client'
        at, ident = getattr(connection, f'{side}_read_at'), getattr(connection, f'{side}_read_id')
        if at is None or (message.created_at, str(message.pk)) > (at, str(ident)):
            setattr(connection, f'{side}_read_at', message.created_at)
            setattr(connection, f'{side}_read_id', message.pk)
            connection.save(update_fields=[f'{side}_read_at', f'{side}_read_id', 'updated_at'])
        if side == 'coach' and connection.coach_marked_unread:
            connection.coach_marked_unread = False
            connection.save(update_fields=['coach_marked_unread'])
    return unread_counts(user, [connection]).get(connection.pk, 0)


def mark_delivered(user, connections) -> None:
    """The user's app has asked for news: the other side's messages in these collaborations have
    reached it. Only moves forward, like the read cursor, and writes only when there is news."""
    newest = (
        CoachMessage.objects.filter(connection__in=connections).exclude(sender=user)
        .order_by('connection_id', '-created_at', '-id').distinct('connection_id').select_related('connection')
        .only('created_at', 'connection__coach_id', *(f'connection__{side}_delivered_{part}' for side in ('coach', 'client') for part in ('at', 'id')))
    )
    for message in newest:
        connection = message.connection
        side = 'coach' if connection.coach_id == user.pk else 'client'
        at, ident = f'{side}_delivered_at', f'{side}_delivered_id'
        known = getattr(connection, at)
        if known is not None and (known, str(getattr(connection, ident))) >= (message.created_at, str(message.pk)):
            continue
        CoachConnection.objects.filter(pk=connection.pk).filter(
            Q(**{f'{at}__isnull': True}) | Q(**{f'{at}__lt': message.created_at}) | Q(**{at: message.created_at, f'{ident}__lt': message.pk}),
        ).update(**{at: message.created_at, ident: message.pk})
