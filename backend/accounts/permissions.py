"""Require verified inbox ownership for accounts created under email gating."""

from django.conf import settings
from django.utils.translation import gettext_lazy as _
from rest_framework.permissions import BasePermission


class VerifiedEmailPermission(BasePermission):
    message = 'Confirm your email address to continue.'

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if settings.ACCOUNT_EMAIL_ENABLED and user.email_verification_required and user.email_verified_at is None:
            return getattr(view, 'allow_unverified_email', False)
        return True


class IsContentEditor(VerifiedEmailPermission):
    """Pomak Studio: accounts an administrator made content editors."""

    message = _('Only content editors can open Pomak Studio.')

    def has_permission(self, request, view):
        return super().has_permission(request, view) and request.user.profile.is_content_editor
