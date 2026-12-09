"""Coach invitations: one mechanism behind the QR code, the link and the typed code.

A coach makes an invitation; it carries one short code (``ABCD-EFGH``). The link
(``/povezi/ABCDEFGH``) and the QR code (that same link) only transport it. Opening or scanning
never connects anybody: the client sees the coach first and confirms (``ConnectView``).

Security:
- Codes are 8 symbols of Crockford base32 from ``secrets`` (40 bits). Guessing is stopped by
  counting failed lookups per account, per IP and per day (``attempt_guard``), shared by all
  serverless instances through ``AuthThrottleBucket``; an invitation lives 24 hours and a coach
  has at most a few at once.
- The plain code is never stored: ``code_hash`` is a keyed HMAC (SECRET_KEY) used for lookup,
  ``sealed_code`` an encrypted copy only the coach gets back. A database copy alone reveals no
  usable code.
- Accepting locks the invitation row: two people (or two taps) cannot use one invitation, and the
  database allows one active coach per client.
"""

import base64
import hashlib
import re
import secrets
from contextlib import contextmanager
from datetime import timedelta

from cryptography.fernet import Fernet, InvalidToken
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle
from rest_framework.views import APIView

from accounts.models import AuthThrottleBucket, User
from notifications.push import notify

from .models import CoachInvitation, ConnectionRequest
from .views import (
    MAX_ACTIVE_INVITES, active_connections, client_only, coach_card, coach_only, connection_summary,
    display_name, start_collaboration,
)

# Crockford base32: no I, L, O, U. Typed I/L read as 1 and O as 0, so a misread code still works.
CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
CODE_LENGTH = 8
SHORT_CODE = re.compile(f'[{CODE_ALPHABET}]{{{CODE_LENGTH}}}')
LEGACY_CODE = re.compile(r'[0-9A-F]{16}')
READ_AS = str.maketrans({'O': '0', 'I': '1', 'L': '1'})

# Failed lookups (wrong, expired, used or cancelled code) before the code entry is paused.
WINDOW_MINUTES = 15
FAILURES_PER_ACCOUNT = 8
FAILURES_PER_IP = 30
FAILURES_PER_ACCOUNT_DAY = 30


def new_code():
    return ''.join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalize_code(raw):
    """The code in a typed text, a scanned link or an old 16-character code; None if none."""
    if not isinstance(raw, str) or len(raw) > 300:
        return None
    text = raw.strip()
    link = re.search(r'/povezi/([^/?#\s]+)', text)
    if link:
        text = link.group(1)
    value = re.sub(r'[\s-]', '', text).upper()
    if LEGACY_CODE.fullmatch(value):
        return value
    value = value.translate(READ_AS)
    return value if SHORT_CODE.fullmatch(value) else None


def code_digest(code):
    return salted_hmac('pomak.coaching.invitation.code', code, algorithm='sha256').hexdigest()


def _sealer():
    key = salted_hmac('pomak.coaching.invitation.seal', 'v1', algorithm='sha256').digest()
    return Fernet(base64.urlsafe_b64encode(key))


def issue_code(invite):
    """Give a new invitation its code; returns the plain code (shown once in the response)."""
    code = new_code()
    invite.code_hash = code_digest(code)
    invite.sealed_code = _sealer().encrypt(code.encode()).decode()
    return code


def shown_code(invite):
    """The code for the coach who made it; '' if it cannot be recovered (SECRET_KEY changed)."""
    if getattr(invite, 'plain_code', None):
        return invite.plain_code
    if invite.code:
        return invite.code
    try:
        return _sealer().decrypt(invite.sealed_code.encode()).decode()
    except (InvalidToken, ValueError):
        return ''


def invitations_by_code(code):
    if LEGACY_CODE.fullmatch(code):
        return CoachInvitation.objects.filter(code=code)
    return CoachInvitation.objects.filter(code_hash=code_digest(code))


def invitation_state(invite, now):
    if invite.revoked_at is not None:
        return 'revoked'
    if invite.redeemed_at is not None:
        return 'used'
    if invite.expires_at <= now:
        return 'expired'
    return 'pending'


UNAVAILABLE = {
    'invalid': _('There is no invitation with this code. Check it, or ask your coach for a new one.'),
    'expired': _('This invitation has expired. Ask your coach for a new one.'),
    'used': _('This invitation has already been used. Ask your coach for a new one.'),
    'revoked': _('Your coach cancelled this invitation. Ask for a new one.'),
}


class UnavailableCode(ValidationError):
    """A failed code lookup, counted once by the attempt guard."""


def unavailable(reason):
    # `code` first: the app shows the first message of an error.
    return UnavailableCode({'code': UNAVAILABLE[reason], 'reason': reason})


# --- Guessing protection --------------------------------------------------------------------

def _buckets(request, now):
    window = now.replace(minute=now.minute - now.minute % WINDOW_MINUTES, second=0, microsecond=0)
    window_end = window + timedelta(minutes=WINDOW_MINUTES)
    # Daily buckets are keyed by their END (next midnight), like the password reset quota, so the
    # cleanup of rows older than two hours keeps them until the day is over.
    day_end = now.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
    ip = BaseThrottle().get_ident(request)
    user = request.user.pk
    return [
        (f'invite-fail:account:{user}', window, window_end, FAILURES_PER_ACCOUNT),
        (f'invite-fail:ip:{ip}', window, window_end, FAILURES_PER_IP),
        (f'invite-fail-day:account:{user}', day_end, day_end, FAILURES_PER_ACCOUNT_DAY),
    ]


class TooManyCodes(Throttled):
    def __init__(self, wait):
        minutes = max(1, -(-wait // 60))
        APIException.__init__(self, _('Too many wrong codes. Try again in %(minutes)d min.') % {'minutes': minutes}, 'throttled')
        self.wait = wait


def _key(identity):
    return hashlib.sha256(identity.encode('utf-8')).hexdigest()


@contextmanager
def attempt_guard(request):
    """Serialize lookups sharing any quota, including requests on different API instances.

    Lock counters in a stable order. Invalid lookups commit their failure count before the
    error is returned; valid lookups do not consume the failed-attempt budget.
    """
    failure = None
    now = timezone.now()
    buckets = sorted((_key(identity), window, until, limit)
                     for identity, window, until, limit in _buckets(request, now))
    with transaction.atomic():
        locked = []
        for key, window, until, limit in buckets:
            bucket, _created = AuthThrottleBucket.objects.get_or_create(
                key=key, window_start=window, defaults={'attempts': 0},
            )
            bucket = AuthThrottleBucket.objects.select_for_update().get(pk=bucket.pk)
            if bucket.attempts >= limit:
                raise TooManyCodes(max(1, int((until - timezone.now()).total_seconds())))
            locked.append(bucket.pk)
        try:
            # Roll back any work done by an unsuccessful lookup before recording its failure.
            with transaction.atomic():
                yield
        except UnavailableCode as error:
            AuthThrottleBucket.objects.filter(pk__in=locked).update(attempts=F('attempts') + 1)
            failure = error
    if failure is not None:
        raise failure


# --- Coach ------------------------------------------------------------------------------------

def invitation_summary(invite, now=None, *, status_fields=False):
    data = {
        'id': str(invite.id), 'code': shown_code(invite), 'expires_at': invite.expires_at,
        'label': invite.label, 'created_at': invite.created_at,
    }
    if status_fields:
        state = invitation_state(invite, now or timezone.now())
        client = invite.connection.client if state == 'used' and invite.connection_id else None
        data['status'] = state
        # Who accepted it: the coach's confirmation that the client is in.
        data['client'] = {'id': str(client.id), 'name': display_name(client)} if client else None
    return data


def pending_invitations(coach, now):
    return CoachInvitation.objects.filter(
        coach=coach, redeemed_at__isnull=True, revoked_at__isnull=True, expires_at__gt=now,
    )


class InvitationLabelSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=60, required=False, allow_blank=True, trim_whitespace=True)


def create_invitation(coach, label, *, replacing=None):
    """A new invitation under the coach's lock (at most MAX_ACTIVE_INVITES waiting at once)."""
    for _attempt in range(3):
        try:
            with transaction.atomic():
                # NO KEY UPDATE allows a concurrent collaboration to reference the coach
                # without deadlocking against the invitation row we lock next.
                User.objects.select_for_update(no_key=True).get(pk=coach.pk)
                now = timezone.now()
                if replacing is not None:
                    previous = CoachInvitation.objects.select_for_update().filter(
                        pk=replacing.pk, coach=coach, revoked_at__isnull=True, redeemed_at__isnull=True,
                    ).first()
                    if previous is None:
                        raise NotFound()
                    label = previous.label
                    previous.revoked_at = now
                    previous.save(update_fields=['revoked_at', 'updated_at'])
                if pending_invitations(coach, now).count() >= MAX_ACTIVE_INVITES:
                    raise ValidationError({'detail': _('Cancel an invitation before creating another one.')})
                return CoachInvitation.objects.create(coach=coach, label=label)
        except IntegrityError:
            continue  # A code collision (practically never): try a new code.
    raise ValidationError({'detail': _('Could not create an invitation. Try again.')})


class InvitationsView(APIView):
    def get(self, request):
        coach_only(request)
        now = timezone.now()
        return Response([invitation_summary(i) for i in pending_invitations(request.user, now)[:MAX_ACTIVE_INVITES]])

    def post(self, request):
        coach_only(request)
        # Older apps send no body; a label ("for whom") is optional.
        body = request.data if isinstance(request.data, dict) else {}
        serializer = InvitationLabelSerializer(data=body)
        serializer.is_valid(raise_exception=True)
        invite = create_invitation(request.user, serializer.validated_data.get('label', ''))
        return Response(invitation_summary(invite, status_fields=True), status=status.HTTP_201_CREATED)


def own_invitation(request, pk, *, lock=False):
    coach_only(request)
    query = CoachInvitation.objects.select_related('connection__client__profile')
    if lock:
        query = CoachInvitation.objects.select_for_update()
    invite = query.filter(pk=pk, coach=request.user).first()
    if invite is None:
        raise NotFound()
    return invite


class InvitationView(APIView):
    def get(self, request, pk):
        """Its state, polled while the coach shows it: confirms who accepted it."""
        return Response(invitation_summary(own_invitation(request, pk), status_fields=True))

    def patch(self, request, pk):
        serializer = InvitationLabelSerializer(data=request.data if isinstance(request.data, dict) else {})
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            invite = own_invitation(request, pk, lock=True)
            invite.label = serializer.validated_data.get('label', invite.label)
            invite.save(update_fields=['label', 'updated_at'])
        return Response(invitation_summary(invite, status_fields=True))

    def delete(self, request, pk):
        coach_only(request)
        now = timezone.now()
        changed = CoachInvitation.objects.filter(
            id=pk, coach=request.user, redeemed_at__isnull=True, revoked_at__isnull=True,
        ).update(revoked_at=now, updated_at=now)
        if not changed:
            raise NotFound()
        return Response(status=status.HTTP_204_NO_CONTENT)


class InvitationRenewView(APIView):
    """A new code instead of this one (sent to the wrong person, or expired); same label."""

    def post(self, request, pk):
        invite = own_invitation(request, pk)
        fresh = create_invitation(request.user, invite.label, replacing=invite)
        return Response(invitation_summary(fresh, status_fields=True), status=status.HTTP_201_CREATED)


# --- Client -----------------------------------------------------------------------------------

class CodeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=300)
    share_measurements = serializers.BooleanField(default=False)
    share_nutrition = serializers.BooleanField(default=False)
    share_readiness = serializers.BooleanField(default=False)
    coach_sets_nutrition = serializers.BooleanField(default=False)

    def validate_code(self, value):
        code = normalize_code(value)
        if code is None:
            raise serializers.ValidationError(_('A code has 8 letters and digits, e.g. ABCD-2345.'))
        return code


def client_code(request, data):
    client_only(request)
    serializer = CodeSerializer(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def coach_rating(coach):
    from .directory import rating_of

    return rating_of(coach)


class InvitationPreviewView(APIView):
    """Who invites, shown before accepting. Only for a code that can still be used."""

    def get(self, request):
        data = client_code(request, {'code': request.query_params.get('code', '')})
        with attempt_guard(request):
            return self.preview(request, data)

    def preview(self, request, data):
        invite = invitations_by_code(data['code']).select_related('coach__profile').first()
        now = timezone.now()
        if invite is None or not invite.coach.is_active or not invite.coach.profile.is_coach:
            raise unavailable('invalid')
        current = active_connections().filter(client=request.user).select_related('coach__profile').first()
        already = current is not None and current.coach_id == invite.coach_id
        state = invitation_state(invite, now)
        if state != 'pending' and not already:
            raise unavailable(state)
        card = coach_card(invite.coach)
        if not already:
            card.pop('address', None)
        # A missing display name must never reveal the email local-part before acceptance.
        if not invite.coach.profile.display_name.strip() or '@' in card['name']:
            card['name'] = str(_('Coach'))
        return Response({
            'coach': {**card, 'rating': coach_rating(invite.coach)},
            'expires_at': invite.expires_at,
            # Already working together: nothing to accept.
            'already_connected': already,
            # Another coach now: that collaboration has to end first (one coach at a time).
            'current_coach': None if current is None or already else {'name': display_name(current.coach)},
        })


class ConnectView(APIView):
    """The client's explicit yes: one transaction locks the invitation and starts the collaboration."""

    def post(self, request):
        data = client_code(request, request.data if isinstance(request.data, dict) else {})
        with attempt_guard(request):
            return self.connect(request, data)

    def connect(self, request, data):
        reason = None
        with transaction.atomic():
            # Serialize both invitation and directory acceptance for this client.
            User.objects.select_for_update(no_key=True).get(pk=request.user.pk)
            invite = invitations_by_code(data['code']).select_for_update().first()
            if invite is None or not invite.coach.is_active or not invite.coach.profile.is_coach:
                reason = 'invalid'
            else:
                if invite.coach_id == request.user.pk:
                    raise PermissionDenied(_('You cannot connect with yourself.'))
                current = active_connections().filter(client=request.user).first()
                if current is not None and current.coach_id == invite.coach_id:
                    raise ValidationError({'detail': _('You already work with this coach.'), 'reason': 'already_connected'})
                now = timezone.now()
                state = invitation_state(invite, now)
                if state != 'pending':
                    reason = state
                elif current is not None:
                    raise ValidationError({
                        'detail': _('End the collaboration with your current coach before connecting with another one.'),
                        'reason': 'has_coach',
                    })
                else:
                    connection = start_collaboration(invite.coach, request.user, data, taken=_('You already have a coach.'))
                    invite.redeemed_at = now
                    invite.connection = connection
                    invite.save(update_fields=['redeemed_at', 'connection', 'updated_at'])
                    # Connected with a code: a request waiting in the directory is no longer needed.
                    ConnectionRequest.objects.filter(client=request.user, status=ConnectionRequest.Status.PENDING).update(
                        status=ConnectionRequest.Status.CANCELLED, responded_at=now, updated_at=now,
                    )
                    notify(invite.coach, title=display_name(request.user),
                           body=_('Accepted your invitation. You can work together now.'),
                           url=f'/trener/klijenti/{request.user.pk}', tag=f'invite-{invite.id}')
        if reason is not None:
            raise unavailable(reason)
        return Response(connection_summary(connection), status=status.HTTP_201_CREATED)
