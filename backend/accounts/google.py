"""Sign in with Google: checks the ID token Google gave the app (web or Android)."""

import jwt
from django.conf import settings
from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import ValidationError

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


def confirms(user, credential, nonce=None) -> bool:
    """A fresh Google sign-in of this same account: stands in for the password an account made
    with Google does not have (deleting it, setting a first password)."""
    if not enabled() or not credential:
        return False
    try:
        claims = verify(credential, nonce)
    except ValidationError:
        return False
    return claims['email'].lower() == user.email.lower()

