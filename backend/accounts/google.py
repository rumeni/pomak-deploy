"""Sign in with Google: checks the ID token Google gave the app (web or Android)."""

import hashlib
import secrets
from datetime import timedelta

import jwt
from django.conf import settings
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import ValidationError

from .models import GoogleChallenge, GoogleIdentity

CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
ISSUERS = ('accounts.google.com', 'https://accounts.google.com')

# Google's signing keys, fetched once per worker and kept while they are valid.
_keys = jwt.PyJWKClient(CERTS_URL, cache_jwk_set=True, lifespan=3600, timeout=5)


def signing_key(token: str):
    return _keys.get_signing_key_from_jwt(token).key


def enabled() -> bool:
    return bool(settings.GOOGLE_CLIENT_IDS)


def verify(credential, nonce=None) -> dict:
    """The token's claims when Google signed it for this app and the email is verified.

    The web asks Google for a token bound to a nonce it keeps; when one is given it must match.
    """
    if not isinstance(credential, str) or not credential or len(credential) > 4096:
        raise ValidationError({'credential': _('Google sign-in failed. Try again.')})
    try:
        claims = jwt.decode(
            credential, signing_key(credential), algorithms=['RS256'],
            audience=settings.GOOGLE_CLIENT_IDS, options={'require': ['exp', 'iat', 'iss', 'aud', 'sub', 'email']},
            leeway=30,
        )
    except (jwt.PyJWTError, OSError):
        raise ValidationError({'credential': _('Google sign-in failed. Try again.')}) from None
    if nonce is not None and (not isinstance(nonce, str) or claims.get('nonce') != nonce):
        raise ValidationError({'credential': _('Google sign-in failed. Try again.')})
    if claims.get('iss') not in ISSUERS:
        raise ValidationError({'credential': _('Google sign-in failed. Try again.')})
    if claims.get('email_verified') is not True:
        raise ValidationError({'credential': _('This Google account has no confirmed email address.')})
    return claims


CHALLENGE_LIFETIME = timedelta(minutes=10)


def _hash(nonce: str) -> str:
    return hashlib.sha256(nonce.encode()).hexdigest()


def issue_challenge(user, purpose: str) -> str:
    """A fresh nonce for one Google confirmation of `purpose` by `user`; replaces an older one."""
    nonce = secrets.token_urlsafe(32)
    GoogleChallenge.objects.update_or_create(
        user=user, purpose=purpose,
        defaults={'nonce_hash': _hash(nonce), 'expires_at': timezone.now() + CHALLENGE_LIFETIME},
    )
    return nonce


def answers_challenge(user, purpose: str, credential, subject: str | None = None) -> dict | None:
    """The claims of a Google token minted for this user's pending `purpose` challenge (and, when
    given, by the Google account `subject`), which is used up by it. None when there is no such
    fresh answer; a token of another Google account leaves the challenge for the right one."""
    if not enabled() or not credential:
        return None
    try:
        claims = verify(credential)
    except ValidationError:
        return None
    nonce = claims.get('nonce')
    if not isinstance(nonce, str) or not nonce or (subject is not None and claims['sub'] != subject):
        return None
    used, _rows = GoogleChallenge.objects.filter(
        user=user, purpose=purpose, nonce_hash=_hash(nonce), expires_at__gt=timezone.now(),
    ).delete()
    return claims if used else None


def confirms(user, purpose: str, credential) -> bool:
    """A Google sign-in of the account linked to `user`, made just now for this action: stands
    in for the password an account made with Google does not have."""
    identity = GoogleIdentity.objects.filter(user=user).first()
    return identity is not None and answers_challenge(user, purpose, credential, identity.subject) is not None
