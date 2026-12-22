"""The personal weekly meal plan: a saved meal for a meal of a weekday, the same every week.

Nothing here writes to the diary, and a coach has no access to it. While the person lets a coach guide
his nutrition, the coach's plan is shown instead (coaching.weekly_nutrition) and this one cannot be
changed; it is back as it was when that permission or the collaboration ends. A coach without the
permission (only for training) changes nothing here.
"""
import datetime

from django.db import transaction
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Food, Meal, SavedMeal, WeekPlanSlot
from .serializers import SavedMealSerializer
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

    if CoachConnection.objects.filter(client=user, ended_at__isnull=True, coach_sets_nutrition=True).exists():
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


class ImportedSlot(serializers.Serializer):
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    meal = serializers.ChoiceField(choices=Meal.choices)
    saved_meal_id = serializers.UUIDField()


class ImportedPlan(serializers.Serializer):
    # At most one for each field of the week.
    meals = SavedMealSerializer(many=True, min_length=1, max_length=7 * len(Meal.values))
    slots = ImportedSlot(many=True, min_length=1, max_length=7 * len(Meal.values))

    def validate(self, attrs):
        ids = [meal.get('id') for meal in attrs['meals']]
        if None in ids or len(set(ids)) != len(ids) or {slot['saved_meal_id'] for slot in attrs['slots']} != set(ids):
            raise serializers.ValidationError({'slots': _('This saved meal is not available.')})
        places = [(slot['weekday'], slot['meal']) for slot in attrs['slots']]
        if len(set(places)) != len(places):
            raise serializers.ValidationError({'slots': _('Invalid meal.')})
        return attrs


class WeekPlanImportView(APIView):
    """A whole week read from a file: its meals are saved among one's own and the week takes the place
    of the one there was, all or nothing. A repeated request does not save the meals twice."""

    @transaction.atomic
    def post(self, request):
        check_not_guided(request.user)
        serializer = ImportedPlan(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        meals, slots = serializer.validated_data['meals'], serializer.validated_data['slots']
        # One import of this person at a time, so that a repeated one finds what the first one saved.
        type(request.user).objects.select_for_update().get(pk=request.user.pk)
        owners = set(SavedMeal.objects.filter(pk__in=[meal['id'] for meal in meals]).values_list('pk', 'owner_id', 'archived_at'))
        if owners:
            if owners != {(meal['id'], request.user.pk, None) for meal in meals}:
                raise ValidationError({'meals': _('This ID is already taken.')})
        else:
            # All foods first, plain ones before recipes: the order every other save locks them in.
            foods = {item['food'].pk: item['food'] for meal in meals for item in meal['items'] if item.get('food')}
            for recipes in (False, True):
                ids = [pk for pk, food in foods.items() if (food.source == Food.Source.RECIPE) == recipes]
                list(Food.objects.filter(pk__in=ids).order_by('pk').select_for_update().values_list('pk'))
            for meal in meals:
                writer = SavedMealSerializer(context={'request': request})
                writer.create({**meal, 'owner': request.user})
        WeekPlanSlot.objects.filter(owner=request.user).delete()
        WeekPlanSlot.objects.bulk_create([
            WeekPlanSlot(owner=request.user, weekday=slot['weekday'], meal=slot['meal'], saved_meal_id=slot['saved_meal_id']) for slot in slots
        ])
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
