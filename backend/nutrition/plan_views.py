"""Personal weekly meal planning; no implicit diary writes or coach permissions."""
import datetime

from django.db import transaction
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Meal, PlannedMeal, SavedMeal
from .views import parse_day


def slot_data(slot):
    return {'date': slot.date.isoformat(), 'meal': slot.meal, 'saved_meal_id': str(slot.saved_meal_id)}


class PlannedMealWrite(serializers.Serializer):
    saved_meal_id = serializers.UUIDField()


class WeeklyMealPlanView(APIView):
    def get(self, request, day):
        start = parse_day(day)
        try:
            end = start + datetime.timedelta(days=6)
        except OverflowError:
            raise ValidationError({'date': _('Invalid date.')}) from None
        if start.weekday() != 0:
            raise ValidationError({'date': _('Select a Monday.')})
        slots = PlannedMeal.objects.filter(owner=request.user, saved_meal__owner=request.user, date__range=(start, end))
        return Response([slot_data(slot) for slot in slots])


class PlannedMealSlotView(APIView):
    @staticmethod
    def validate_slot(day, meal):
        date = parse_day(day)
        if meal not in Meal.values:
            raise ValidationError({'meal': _('Invalid meal.')})
        return date

    def put(self, request, day, meal):
        date = self.validate_slot(day, meal)
        serializer = PlannedMealWrite(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            saved = SavedMeal.objects.select_for_update().filter(
                owner=request.user, pk=serializer.validated_data['saved_meal_id'],
            ).first()
            if saved is None:
                raise ValidationError({'saved_meal_id': _('This saved meal is not available.')})
            slot, _created = PlannedMeal.objects.update_or_create(
                owner=request.user, date=date, meal=meal, defaults={'saved_meal': saved},
            )
        return Response(slot_data(slot))

    def delete(self, request, day, meal):
        date = self.validate_slot(day, meal)
        PlannedMeal.objects.filter(owner=request.user, date=date, meal=meal).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
