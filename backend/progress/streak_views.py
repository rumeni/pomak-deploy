"""GET /api/progress/streak/ and PUT/DELETE /api/progress/weekly-goal/."""

from decimal import Decimal

from django.db import transaction
from django.utils.translation import gettext as _
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User

from . import streak
from .models import Goal


def athlete_today(request):
    value = request.query_params.get('today')
    if value is None and isinstance(request.data, dict):
        value = request.data.get('today')
    try:
        return streak.parse_today(value if isinstance(value, str) else None)
    except ValueError:
        raise ValidationError({'today': _('Invalid date.')}) from None


class StreakView(APIView):
    """The current week, the streak and the history, from the athlete's own data."""

    def get(self, request):
        return Response(streak.summary(request.user, athlete_today(request)))


class WeeklyGoalSerializer(serializers.Serializer):
    target = serializers.IntegerField(min_value=1, max_value=14)  # as for workouts goals (GoalSerializer)


def lock(user):
    # NO KEY: Django's deferred foreign-key checks take KEY SHARE at commit (see coaching.services).
    User.objects.select_for_update(no_key=True).filter(pk=user.pk).first()


class WeeklyGoalView(APIView):
    """Set or change the weekly workouts goal, or stop it. Never retroactive: a change applies from
    the current week (the athlete's own date), earlier weeks keep the goal they had."""

    def put(self, request):
        body = WeeklyGoalSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        target, today = Decimal(body.validated_data['target']), athlete_today(request)
        with transaction.atomic():
            lock(request.user)
            active = Goal.objects.filter(user=request.user, kind=Goal.Kind.WORKOUTS, status=Goal.Status.ACTIVE).first()
            if active and active.target_value == target:
                pass
            elif active and active.start_date >= today:
                # Set today already: correcting it changes nothing before today.
                active.target_value = target
                active.save(update_fields=['target_value', 'updated_at'])
            else:
                if active:
                    active.status, active.closed_on = Goal.Status.ABANDONED, today
                    active.save(update_fields=['status', 'closed_on', 'updated_at'])
                Goal.objects.create(user=request.user, kind=Goal.Kind.WORKOUTS, target_value=target, start_date=today)
        return Response(streak.summary(request.user, today))

    def delete(self, request):
        today = athlete_today(request)
        with transaction.atomic():
            lock(request.user)
            Goal.objects.filter(user=request.user, kind=Goal.Kind.WORKOUTS, status=Goal.Status.ACTIVE).update(
                status=Goal.Status.ABANDONED, closed_on=today)
        return Response(streak.summary(request.user, today))
