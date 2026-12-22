from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import HttpResponse
from django.utils.encoding import force_str
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import generics, status
from rest_framework.exceptions import NotAuthenticated, Throttled, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.throttling import AnonRateThrottle, ScopedRateThrottle, UserRateThrottle
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenRefreshView
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView

from core.views import require_object_body

from . import google
from .authentication import SessionVersionTokenRefreshSerializer
from .export import build_zip
from .models import GoogleChallenge, GoogleIdentity, User
from .serializers import GoogleLoginSerializer, LoginSerializer, MeSerializer, RegisterSerializer
from .token_transport import clear_refresh_cookie, incoming_refresh, output_tokens, web_request
from .throttles import DatabaseAccountDeletionThrottle, DatabaseAuthThrottle, LoginRecoveryThrottle


class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [AllowAny]
    throttle_scope = 'auth'
    throttle_classes = [DatabaseAuthThrottle, AnonRateThrottle, ScopedRateThrottle]

    def create(self, request, *args, **kwargs):
        # Native/legacy registration retains refresh in the JSON response.
        if not web_request(request):
            return output_tokens(request, super().create(request, *args, **kwargs))

        # A previous offline logout might have failed to reach the backend.
        # Do not allow a new web registration to keep the old account's
        # refresh token alive while issuing a fresh HttpOnly cookie.
        # Roll back account creation if token revocation fails unexpectedly.
        with transaction.atomic():
            response = super().create(request, *args, **kwargs)
            if response.status_code < 400:
                previous = request.COOKIES.get('pomak.refresh')
                if previous:
                    try:
                        RefreshToken(previous).blacklist()
                    except TokenError:
                        # Expired, malformed or previously revoked cookies are
                        # harmless; DB failures must propagate and roll back.
                        pass
            return output_tokens(request, response)


class LoginView(TokenObtainPairView):
    serializer_class = LoginSerializer
    throttle_scope = 'auth'
    throttle_classes = [LoginRecoveryThrottle, AnonRateThrottle, ScopedRateThrottle]

    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)
        if web_request(request) and response.status_code < 400:
            # A previous offline logout may not have reached the server.
            # When a *new* password-verified web login succeeds, revoke the
            # previous cookie before minting the replacement on this response.
            # A DB failure must abort the login rather than leave two live
            # refresh tokens. An expired/revoked old cookie is harmless.
            previous = request.COOKIES.get('pomak.refresh')
            if previous:
                try:
                    RefreshToken(previous).blacklist()
                except TokenError:
                    pass
        return output_tokens(request, response)

    def throttled(self, request, wait):
        if getattr(self, 'login_challenge_required', False):
            # DRF's Throttled constructor appends the retry duration to a
            # STRING detail. Give it a string first, then add our stable
            # machine-readable code to the structured response.
            exc = Throttled(
                wait=wait,
                detail=force_str(_('Too many sign-in attempts. Complete verification to try again.')),
            )
            exc.detail = {'detail': exc.detail, 'code': 'login_verification_required'}
            raise exc
        return super().throttled(request, wait)


class GoogleLoginView(APIView):
    """POST {credential, nonce?, account_type?, language?}: sign in (or up) with a Google ID token.

    The user is found through the Google account's stable ID (`sub`), never through the email: a
    password account with the same address may have been registered by someone else, so it is
    not taken over. It answers 409 and its owner can link Google after signing in with the
    password. A new address gets a new account, its email confirmed and with no password, unless
    `existing_only` is sent (the log-in screen): then it answers 409 too, because the kind of account
    (athlete or coach) cannot be changed later and is chosen on the sign-up screen.
    201 for a new account, 200 otherwise.
    """

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = 'auth'
    throttle_classes = [DatabaseAuthThrottle, AnonRateThrottle, ScopedRateThrottle]

    def post(self, request):
        data = require_object_body(request)
        if not google.enabled():
            return Response({'detail': _('Google sign-in is not available.')}, status=status.HTTP_404_NOT_FOUND)
        choices = GoogleLoginSerializer(data=data)
        choices.is_valid(raise_exception=True)
        claims = google.verify(data.get('credential'), data.get('nonce'))
        email = User.objects.normalize_email(claims['email']).lower()
        with transaction.atomic():
            identity = GoogleIdentity.objects.select_related('user').filter(subject=claims['sub']).first()
            created = identity is None
            if identity is not None:
                user = identity.user
                if not user.is_active:
                    raise ValidationError({'credential': _('This account is not active.')})
                if identity.email != email:
                    identity.email = email
                    identity.save(update_fields=['email'])
            elif User.objects.filter(email=email).exists():
                return Response({
                    'code': 'google_not_linked',
                    # Already proved by the verified Google token; only used to prefill login.
                    'email': email,
                    'detail': _('An account with this email already exists. Sign in with your password, then connect Google in your profile.'),
                }, status=status.HTTP_409_CONFLICT)
            elif choices.validated_data['existing_only']:
                return Response({
                    'code': 'google_no_account',
                    'detail': _('There is no account for this Google account yet. Choose the kind of account first.'),
                }, status=status.HTTP_409_CONFLICT)
            else:
                try:
                    with transaction.atomic():
                        user = self.create_account(email, claims, choices.validated_data)
                except IntegrityError:
                    # The same address or Google account was just used in another request.
                    raise ValidationError({'credential': _('Google sign-in failed. Try again.')}) from None
            if web_request(request):
                # As with a password login: an earlier session's cookie must not stay alive.
                previous = request.COOKIES.get('pomak.refresh')
                if previous:
                    try:
                        RefreshToken(previous).blacklist()
                    except TokenError:
                        pass
        refresh = RefreshToken.for_user(user)
        refresh['session_version'] = user.session_version
        response = Response(
            {'access': str(refresh.access_token), 'refresh': str(refresh), 'created': created},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )
        return output_tokens(request, response)

    @staticmethod
    def create_account(email, claims, choices):
        user = User.objects.create_user(email, None, email_verified_at=timezone.now())
        GoogleIdentity.objects.create(user=user, subject=claims['sub'], email=email)
        profile = user.profile
        profile.display_name = str(claims.get('given_name') or '')[:80]
        profile.is_coach = choices['account_type'] == 'coach'
        profile.language = choices['language']
        profile.save()
        return user


class GoogleChallengeView(APIView):
    """POST {purpose}: a one-time nonce for the Google sign-in that confirms one action of the
    signed-in user: linking Google (`link`), deleting the account (`delete`) or setting a first
    password (`set_password`). Valid for ten minutes."""

    allow_unverified_email = True  # Deleting the account works before the email is confirmed.
    throttle_classes = [UserRateThrottle]

    def post(self, request):
        data = require_object_body(request)
        if not google.enabled():
            return Response({'detail': _('Google sign-in is not available.')}, status=status.HTTP_404_NOT_FOUND)
        purpose = data.get('purpose')
        linked = GoogleIdentity.objects.filter(user=request.user).exists()
        allowed = {GoogleChallenge.LINK} if not linked else {GoogleChallenge.DELETE, GoogleChallenge.SET_PASSWORD}
        if purpose not in allowed:
            raise ValidationError({'purpose': _('Not available for this account.')})
        return Response({'nonce': google.issue_challenge(request.user, purpose)})


class GoogleLinkView(APIView):
    """POST {google_credential, password}: links a Google account to the signed-in user. Both
    sides prove themselves: the account's password, and a Google sign-in made for this link."""

    sensitive_action_scope = 'google-link'
    throttle_classes = [DatabaseAccountDeletionThrottle, UserRateThrottle]

    def post(self, request):
        data = require_object_body(request)
        if not google.enabled():
            return Response({'detail': _('Google sign-in is not available.')}, status=status.HTTP_404_NOT_FOUND)
        password = data.get('password')
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=request.user.pk)
            if GoogleIdentity.objects.filter(user=user).exists():
                raise ValidationError({'google_credential': _('Google is already connected to this account.')})
            if not isinstance(password, str) or not user.check_password(password):
                raise ValidationError({'password': _('Wrong password.')})
            claims = google.answers_challenge(user, GoogleChallenge.LINK, data.get('google_credential'))
            if claims is None:
                raise ValidationError({'google_credential': _('Google sign-in failed. Try again.')})
            if GoogleIdentity.objects.filter(subject=claims['sub']).exists():
                raise ValidationError({'google_credential': _('This Google account is connected to another account.')})
            email = User.objects.normalize_email(claims['email']).lower()
            GoogleIdentity.objects.create(user=user, subject=claims['sub'], email=email)
        return Response({'google_email': email})


class RefreshView(TokenRefreshView):
    """Every app start renews its session here. A refresh token is a signed secret that cannot be
    guessed, so it does not share the sign-in brute-force quotas (10/min, 200/day per IP): many
    people behind one mobile-carrier or gym IP open the app all day."""

    serializer_class = SessionVersionTokenRefreshSerializer
    throttle_scope = 'refresh'
    throttle_classes = [ScopedRateThrottle]

    def post(self, request, *args, **kwargs):
        require_object_body(request)
        if web_request(request) and not request.data.get('refresh') and request.COOKIES.get('pomak.refresh'):
            request._full_data = {**request.data, 'refresh': incoming_refresh(request)}
        return output_tokens(request, super().post(request, *args, **kwargs))


def forget_push_device(user_id, attempt, legacy_token=None):
    """Signing out on a device revokes its push registration attempt for that account; an older
    app (or a registration not yet upgraded) names its token instead, which removes only a
    legacy row."""
    from uuid import UUID

    from notifications.registrations import remove_legacy, revoke

    try:
        attempt = UUID(str(attempt)) if attempt else None
    except ValueError:
        attempt = None
    if user_id and attempt:
        revoke(user_id, attempt)
    if user_id and legacy_token:
        remove_legacy(user_id, legacy_token)


class LogoutView(APIView):
    # Cookie-only web logout works even after a reload cleared the access token.
    # Legacy clients without the explicit web header still require Bearer auth.
    permission_classes = [AllowAny]

    def post(self, request):
        require_object_body(request)
        if not web_request(request) and not request.user.is_authenticated:
            raise NotAuthenticated()
        token = incoming_refresh(request)
        if not isinstance(token, str) or not token:
            # Offline web logout can be retried after the cookie has expired.
            if web_request(request):
                return clear_refresh_cookie(Response(status=status.HTTP_204_NO_CONTENT))
            raise ValidationError({'refresh': _('Refresh token is required.')})
        try:
            refresh = RefreshToken(token)
            if request.user.is_authenticated and str(refresh.get('user_id')) != str(request.user.pk):
                raise ValidationError({'refresh': _('Invalid refresh token.')})
            refresh.blacklist()
            forget_push_device(refresh.get('user_id'), request.data.get('push_attempt'), request.data.get('push_token'))
        except TokenError:
            # Missing/revoked cookie is already logged out; always clear it.
            if web_request(request) and not request.data.get('refresh'):
                return clear_refresh_cookie(Response(status=status.HTTP_204_NO_CONTENT))
            raise ValidationError({'refresh': _('Invalid refresh token.')}) from None
        response = Response(status=status.HTTP_204_NO_CONTENT)
        return clear_refresh_cookie(response) if web_request(request) else response


class MeView(generics.RetrieveUpdateAPIView):
    allow_unverified_email = True
    serializer_class = MeSerializer
    http_method_names = ['get', 'patch']

    def get_object(self):
        return self.request.user


class CompleteOnboardingView(APIView):
    def post(self, request):
        profile = request.user.profile
        if profile.onboarding_completed_at is None:
            profile.onboarding_completed_at = timezone.now()
            profile.save(update_fields=['onboarding_completed_at'])
        return Response(MeSerializer(request.user).data, status=status.HTTP_200_OK)


class ExportView(APIView):
    """GET: svi podaci korisnika kao ZIP (pomak.json + CSV tabele)."""

    def get(self, request):
        response = HttpResponse(build_zip(request.user), content_type='application/zip')
        response['Content-Disposition'] = f'attachment; filename="pomak-izvoz-{timezone.localdate()}.zip"'
        return response


class DeleteAccountView(APIView):
    """POST {password}: trajno briše nalog i sve lične podatke (treninge, dnevnik, merenja, recepte...)."""

    sensitive_action_scope = 'account-delete'
    allow_unverified_email = True  # Allow deletion before email confirmation.
    throttle_classes = [DatabaseAccountDeletionThrottle, UserRateThrottle]

    def post(self, request):
        require_object_body(request)
        password = request.data.get('password', '')
        if not request.user.has_usable_password():
            # Made with Google, so no password: a fresh Google sign-in of this account confirms it.
            if not google.confirms(request.user, GoogleChallenge.DELETE, request.data.get('google_credential')):
                raise ValidationError({'google_credential': _('Confirm with the Google account you sign in with.')})
        elif not request.user.check_password(password):
            raise ValidationError({'password': _('Wrong password.')})
        request.user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
