from django.contrib import admin
from django.utils import timezone

from .models import CoachReview


@admin.register(CoachReview)
class CoachReviewAdmin(admin.ModelAdmin):
    """Moderation of coach reviews: reported ones first; hiding removes a review from the card and the average."""

    list_display = ['coach', 'author', 'rating', 'text', 'reported_at', 'report_reason', 'hidden_at']
    list_filter = [('reported_at', admin.EmptyFieldListFilter), ('hidden_at', admin.EmptyFieldListFilter)]
    search_fields = ['text', 'report_reason', 'coach__email', 'author__email']
    raw_id_fields = ['coach', 'author']
    ordering = ['-reported_at', '-updated_at']
    actions = ['hide', 'restore']

    @admin.action(description='Hide selected reviews')
    def hide(self, request, queryset):
        queryset.filter(hidden_at__isnull=True).update(hidden_at=timezone.now())

    @admin.action(description='Show selected reviews again')
    def restore(self, request, queryset):
        queryset.update(hidden_at=None)
