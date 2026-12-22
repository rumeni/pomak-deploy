import datetime

from django.conf import settings
from django.db import IntegrityError, transaction
from django.contrib.auth.password_validation import validate_password
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from nutrition.models import Meal

from .models import Profile, User


class ProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = Profile
        fields = [
            'display_name', 'language', 'is_coach', 'tracks_training', 'tracks_nutrition', 'onboarding_completed_at',
            'training_experience', 'weekly_workouts_target', 'sex', 'birth_date', 'height_cm', 'meals',
            'show_bmi_category', 'is_content_editor',
        ]
        read_only_fields = ['is_coach', 'is_content_editor', 'onboarding_completed_at']
        extra_kwargs = {
            'height_cm': {'min_value': 100, 'max_value': 250},
            'weekly_workouts_target': {'min_value': 1, 'max_value': 14},
        }

    def validate_meals(self, value):
        if value is None:
            return value
        if not isinstance(value, list) or not value:
            raise serializers.ValidationError(_('Invalid meal settings.'))
        cleaned, seen = [], set()
        for item in value:
            if not isinstance(item, dict) or item.get('key') not in Meal.values or item['key'] in seen:
                raise serializers.ValidationError(_('Invalid meal settings.'))
            name = str(item.get('name', '')).strip()
            if len(name) > 40:
                raise serializers.ValidationError(_('A meal name can have at most 40 characters.'))
            seen.add(item['key'])
            cleaned.append({'key': item['key'], 'name': name, 'enabled': bool(item.get('enabled', True))})
        if not any(m['enabled'] for m in cleaned):
            raise serializers.ValidationError(_('At least one meal must be enabled.'))
        return cleaned

    def validate_birth_date(self, value):
        if value is None:
            return value
        today = timezone.localdate()
        if value >= today:
            raise serializers.ValidationError(_('Date of birth must be in the past.'))
        if value < today - datetime.timedelta(days=110 * 366):
            raise serializers.ValidationError(_('Please check the date of birth.'))
        return value


class MeSerializer(serializers.ModelSerializer):
    profile = ProfileSerializer()
    email_verified = serializers.SerializerMethodField()
    email_verification_required = serializers.SerializerMethodField()
    # An account made with Google has none: its password screens confirm with Google instead.
    has_password = serializers.SerializerMethodField()

    # The Google account linked to this user, if any (the address Google last reported).
    google_email = serializers.SerializerMethodField()

    def get_has_password(self, obj):
        return obj.has_usable_password()

    def get_google_email(self, obj):
        identity = getattr(obj, 'google_identity', None)
        return identity.email if identity else None

    def get_email_verified(self, obj):
        return obj.email_verified_at is not None

    def get_email_verification_required(self, obj):
        # Explicitly disabled email delivery must also unlock the frontend
        # during a staged rollout rollback, without changing stored user state.
        return settings.ACCOUNT_EMAIL_ENABLED and obj.email_verification_required

    class Meta:
        model = User
        fields = ['id', 'email', 'email_verified', 'email_verification_required', 'has_password', 'google_email', 'profile']
        read_only_fields = ['id', 'email', 'email_verification_required', 'has_password', 'google_email']

    def update(self, instance, validated_data):
        profile_data = validated_data.pop('profile', {})
        # Only write fields in this PATCH. A concurrent language update must
        # not be reverted by an older request changing meal settings.
        if profile_data:
            for field, value in profile_data.items():
                setattr(instance.profile, field, value)
            instance.profile.save(update_fields=list(profile_data))
        return instance


class GoogleLoginSerializer(serializers.Serializer):
    """The choices a first Google sign-in carries; checked like registration's, 400 when malformed."""

    account_type = serializers.ChoiceField(choices=['client', 'coach'], default='client')
    # Sent by the log-in screen, which does not ask for the kind of account.
    existing_only = serializers.BooleanField(default=False)
    language = serializers.ChoiceField(choices=settings.LANGUAGES, default='sr-latn')


class RegisterSerializer(serializers.Serializer):
    ACCOUNT_TYPES = [('client', _('I train for myself')), ('coach', _('I am a coach'))]

    account_type = serializers.ChoiceField(choices=ACCOUNT_TYPES, default='client')
    language = serializers.ChoiceField(choices=settings.LANGUAGES, default='sr-latn')
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)
    display_name = serializers.CharField(max_length=80, required=False, allow_blank=True)

    def validate_email(self, value):
        value = value.lower()
        if User.objects.filter(email=value).exists():
            raise serializers.ValidationError(_('An account with this email already exists.'))
        return value

    def validate(self, attrs):
        validate_password(attrs['password'], User(email=attrs['email']))
        return attrs

    def create(self, validated_data):
        try:
            with transaction.atomic():
                user = User.objects.create_user(validated_data['email'], validated_data['password'])
        except IntegrityError:
            raise serializers.ValidationError({'email': _('An account with this email already exists.')}) from None
        user.profile.display_name = validated_data.get('display_name', '')
        user.profile.is_coach = validated_data['account_type'] == 'coach'
        user.profile.language = validated_data['language']
        user.profile.save()
        if settings.ACCOUNT_EMAIL_ENABLED:
            from .email_security import send_verification_email_safe

            user.email_verification_required = True
            user.save(update_fields=['email_verification_required'])
            transaction.on_commit(lambda pk=user.pk: send_verification_email_safe(pk))
        return user

    def to_representation(self, user):
        refresh = RefreshToken.for_user(user)
        refresh['session_version'] = user.session_version
        return {'access': str(refresh.access_token), 'refresh': str(refresh)}


class LoginSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        refresh = super().get_token(user)
        refresh['session_version'] = user.session_version
        return refresh

    default_error_messages = {'no_active_account': _('Wrong email or password.')}

    def validate(self, attrs):
        attrs[self.username_field] = attrs[self.username_field].lower()
        return super().validate(attrs)
