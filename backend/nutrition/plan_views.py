"""The personal weekly meal plan: a saved meal for a meal of a weekday, the same every week.

Nothing here writes to the diary, and a coach has no access to it. While the person has a coach, the
coach's plan is shown instead (coaching.weekly_nutrition) and this one cannot be changed; it is back as
it was when the collaboration ends.
"""
import datetime

from django.db import transaction
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Meal, SavedMeal, WeekPlanSlot
from .views import parse_day


class PlannedMealWrite(serializers.Serializer):
    saved_meal_id = serializers.UUIDField()


def week_plan(user):
    return WeekPlanSlot.objects.filter(owner=user, saved_meal__owner=user, saved_meal__archived_at__isnull=True)


def slot_data(slot):
    return {'weekday': slot.weekday, 'meal': slot.meal, 'saved_meal_id': str(slot.saved_meal_id)}


def check_meal(meal):
    if meal not in Meal.values:
        raise ValidationError({'meal': _('Invalid meal.')})


def check_not_guided(user):
    from coaching.models import CoachConnection

    if CoachConnection.objects.filter(client=user, ended_at__isnull=True).exists():
        raise PermissionDenied(_('Your coach decides your meal plan. Ask your coach if you want it changed.'))


def set_slot(request, weekday, meal):
    check_not_guided(request.user)
    serializer = PlannedMealWrite(data=request.data)
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        saved = SavedMeal.objects.select_for_update().filter(
            owner=request.user, pk=serializer.validated_data['saved_meal_id'], archived_at__isnull=True,
        ).first()
        if saved is None:
            raise ValidationError({'saved_meal_id': _('This saved meal is not available.')})
        slot, _created = WeekPlanSlot.objects.update_or_create(
            owner=request.user, weekday=weekday, meal=meal, defaults={'saved_meal': saved},
        )
    return slot


def clear_slot(request, weekday, meal):
    check_not_guided(request.user)
    WeekPlanSlot.objects.filter(owner=request.user, weekday=weekday, meal=meal).delete()


class WeekPlanView(APIView):
    def get(self, request):
        return Response([slot_data(slot) for slot in week_plan(request.user)])


class WeekPlanSlotView(APIView):
    def put(self, request, weekday, meal):
        check_meal(meal)
        return Response(slot_data(set_slot(request, self.weekday(weekday), meal)))

    def delete(self, request, weekday, meal):
        check_meal(meal)
        clear_slot(request, self.weekday(weekday), meal)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @staticmethod
    def weekday(value):
        if value > 6:
            raise ValidationError({'weekday': _('Invalid date.')})
        return value


class WeeklyMealPlanView(APIView):
    """The same plan for apps that still ask for a calendar week: every week is this one."""

    def get(self, request, day):
        start = parse_day(day)
        if start.weekday() != 0:
            raise ValidationError({'date': _('Select a Monday.')})
        try:
            dates = [start + datetime.timedelta(days=n) for n in range(7)]
        except OverflowError:
            raise ValidationError({'date': _('Invalid date.')}) from None
        return Response([
            {'date': dates[slot.weekday].isoformat(), 'meal': slot.meal, 'saved_meal_id': str(slot.saved_meal_id)}
            for slot in week_plan(request.user)
        ])


class PlannedMealSlotView(APIView):
    """As above: a change on a date is a change of its weekday."""

    def put(self, request, day, meal):
        date = parse_day(day)
        check_meal(meal)
        slot = set_slot(request, date.weekday(), meal)
        return Response({'date': date.isoformat(), 'meal': slot.meal, 'saved_meal_id': str(slot.saved_meal_id)})

    def delete(self, request, day, meal):
        date = parse_day(day)
        check_meal(meal)
        clear_slot(request, date.weekday(), meal)
        return Response(status=status.HTTP_204_NO_CONTENT)
