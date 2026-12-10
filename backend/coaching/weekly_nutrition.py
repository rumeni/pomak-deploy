"""Weekly coaching prescriptions. Legacy daily plan endpoints remain unchanged."""
import datetime

from django.db import IntegrityError, transaction
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from nutrition.models import Food
from nutrition.serializers import FoodSerializer
from nutrition.views import parse_day
from .models import CoachConnection, NutritionTemplate, WeeklyNutritionAssignment
from .plan_views import active_connection_for
from .review_views import MealPlanItemSerializer
from .views import access_facts, coach_only, display_name


class AlternativeSerializer(serializers.Serializer):
    food_id = serializers.UUIDField()
    grams = serializers.DecimalField(max_digits=7, decimal_places=1, min_value=1, max_value=5000)


class WeeklyItemSerializer(MealPlanItemSerializer):
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    alternatives = AlternativeSerializer(many=True, max_length=3, required=False)


class WeekWrite(serializers.Serializer):
    items = WeeklyItemSerializer(many=True, max_length=280)

    def validate_items(self, items):
        ids = {item['food_id'] for item in items}
        ids.update(option['food_id'] for item in items for option in item.get('alternatives', []))
        if Food.objects.filter(pk__in=ids, owner__isnull=True, archived_at__isnull=True).count() != len(ids):
            raise serializers.ValidationError(_('Choose foods from the shared food database.'))
        counts = [0] * 7
        result = []
        for item in items:
            counts[item['weekday']] += 1
            if counts[item['weekday']] > 40:
                raise serializers.ValidationError(_('At most 40 foods per day.'))
            alternatives = item.pop('alternatives', [])
            seen = {item['food_id']}
            for option in alternatives:
                if option['food_id'] in seen:
                    raise serializers.ValidationError(_('Choose different foods for alternatives.'))
                seen.add(option['food_id'])
            row = {**item, 'food_id': str(item['food_id']), 'grams': str(item['grams'])}
            # Omit empty options to keep old stored prescriptions and exact retries compatible.
            if alternatives:
                row['alternatives'] = [
                    {'food_id': str(option['food_id']), 'grams': str(option['grams'])}
                    for option in alternatives
                ]
            result.append(row)
        return result


class TemplateWrite(WeekWrite):
    name = serializers.CharField(max_length=100)


class TemplateCreate(TemplateWrite):
    id = serializers.UUIDField()


class WriteConflict(APIException):
    status_code = 409
    default_detail = _('This plan or template has changed. Refresh before trying again.')
    default_code = 'nutrition_write_conflict'


class AssignmentWrite(WeekWrite):
    connection_id = serializers.UUIDField()
    expected_revision = serializers.UUIDField(allow_null=True)
    request_id = serializers.UUIDField()


def week_start(day):
    date = parse_day(day)
    if date.weekday() != 0 or date > datetime.date.max - datetime.timedelta(days=6):
        raise ValidationError({'date': _('Select a Monday.')})
    return date


def hydrate(items, request):
    ids = {item['food_id'] for item in items}
    ids.update(option['food_id'] for item in items for option in item.get('alternatives', []))
    foods = {str(f.pk): f for f in Food.objects.filter(pk__in=ids, owner__isnull=True, archived_at__isnull=True).prefetch_related('portions')}
    serialized = {pk: FoodSerializer(food, context={'request': request}).data for pk, food in foods.items()}
    return [{**item, 'food': serialized.get(item['food_id']),
             'alternatives': [{**option, 'food': serialized.get(option['food_id'])}
                              for option in item.get('alternatives', [])],
             'name': '', 'kcal': None, 'protein_g': None, 'carbs_g': None, 'fat_g': None, 'fiber_g': None} for item in items]


def template_data(template, request):
    return {'id': str(template.pk), 'name': template.name, 'items': hydrate(template.items, request)}


class NutritionTemplatesView(APIView):
    def get(self, request):
        coach_only(request)
        return Response([template_data(t, request) for t in NutritionTemplate.objects.filter(coach=request.user)])

    @transaction.atomic
    def post(self, request):
        coach_only(request)
        User.objects.select_for_update().get(pk=request.user.pk)
        serializer = TemplateCreate(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        existing = NutritionTemplate.objects.select_for_update().filter(coach=request.user, pk=data['id']).first()
        if existing is not None:
            if existing.name != data['name'] or existing.items != data['items']:
                raise WriteConflict()
            return Response(template_data(existing, request))
        if NutritionTemplate.objects.filter(coach=request.user).count() >= 50:
            raise ValidationError({'detail': _('At most 50 templates.')})
        try:
            with transaction.atomic():
                template = NutritionTemplate.objects.create(coach=request.user, **data)
        except IntegrityError:
            # The client-generated UUID is already occupied; never overwrite another owner.
            raise WriteConflict() from None
        return Response(template_data(template, request), status=status.HTTP_201_CREATED)


class NutritionTemplateView(APIView):
    @transaction.atomic
    def put(self, request, pk):
        coach_only(request)
        template = NutritionTemplate.objects.select_for_update().filter(coach=request.user, pk=pk).first()
        if template is None:
            raise NotFound()
        serializer = TemplateWrite(data=request.data)
        serializer.is_valid(raise_exception=True)
        template.name = serializer.validated_data['name']
        template.items = serializer.validated_data['items']
        template.save(update_fields=['name', 'items', 'updated_at'])
        return Response(template_data(template, request))

    def delete(self, request, pk):
        coach_only(request)
        NutritionTemplate.objects.filter(coach=request.user, pk=pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def assignment_data(connection, start, request):
    allowed = connection.coach_sets_nutrition
    assignment = WeeklyNutritionAssignment.objects.filter(connection=connection, week_start=start).first() if allowed else None
    return {'allowed': allowed, 'assigned': assignment is not None,
            'updated_at': assignment.updated_at if assignment else None,
            'revision': str(assignment.revision) if assignment else None,
            'items': hydrate(assignment.items, request) if assignment else [],
            'access': access_facts(connection)}


class ClientWeeklyNutritionView(APIView):
    def get(self, request, client_id, day):
        return Response(assignment_data(active_connection_for(request, client_id), week_start(day), request))

    @transaction.atomic
    def put(self, request, client_id, day):
        start = week_start(day)
        serializer = AssignmentWrite(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        connection = active_connection_for(request, client_id, lock=True, expected=data['connection_id'])
        if not connection.coach_sets_nutrition:
            raise ValidationError({'detail': _('The client has not let you guide his nutrition.')})
        current = WeeklyNutritionAssignment.objects.filter(connection=connection, week_start=start).first()
        revision = current.revision if current else None
        if current and revision == data['request_id']:
            if current.items != data['items']:
                raise WriteConflict()
            return Response(assignment_data(connection, start, request))
        if revision != data['expected_revision'] or data['request_id'] == data['expected_revision']:
            raise WriteConflict()
        WeeklyNutritionAssignment.objects.update_or_create(
            connection=connection, week_start=start,
            defaults={'items': data['items'], 'revision': data['request_id']},
        )
        return Response(assignment_data(connection, start, request))


class MyWeeklyNutritionView(APIView):
    def get(self, request, day):
        start = week_start(day)
        connection = CoachConnection.objects.filter(client=request.user, ended_at__isnull=True, coach_sets_nutrition=True).select_related('coach__profile').first()
        if connection is None:
            return Response(None)
        assignment = WeeklyNutritionAssignment.objects.filter(connection=connection, week_start=start).first()
        if assignment is None:
            return Response(None)
        return Response({'coach_name': display_name(connection.coach), 'connection_id': str(connection.pk),
                         'updated_at': assignment.updated_at, 'items': hydrate(assignment.items, request)})
