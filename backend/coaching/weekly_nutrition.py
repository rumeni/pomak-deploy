"""The nutrition plan a coach sends to a client: one week that repeats, shown in the client's own
"Nedeljni plan ishrane" instead of his, read-only. A new plan replaces the old one.

While he has a coach, a client cannot change the plan (see nutrition.plan_views). Sending one needs his
consent to guide his nutrition, as before. Addresses with a date are for apps from when plans were
made week by week; every week is now the same plan.
"""
import datetime
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from nutrition.models import Food
from nutrition.serializers import FoodSerializer
from nutrition.views import parse_day
from notifications.push import notify
from .models import CoachConnection, NutritionTemplate, WeeklyNutritionAssignment
from .plan_views import active_connection_for
from .review_views import MealPlanItemSerializer
from .views import access_facts, coach_only, display_name


class AlternativeSerializer(serializers.Serializer):
    food_id = serializers.UUIDField()
    grams = serializers.DecimalField(max_digits=7, decimal_places=1, min_value=1, max_value=5000)


class WeeklyItemSerializer(MealPlanItemSerializer):
    """A shared food with its amount, or (`name` and `kcal`) something the client cannot look up: the
    coach's own food or recipe, written with its values."""

    weekday = serializers.IntegerField(min_value=0, max_value=6)
    # The meal it belongs to, as the coach calls it ("Ovsena kaša").
    meal_name = serializers.CharField(max_length=100, required=False, allow_blank=True)
    food_id = serializers.UUIDField(required=False)
    grams = serializers.DecimalField(max_digits=7, decimal_places=1, min_value=Decimal('0.1'), max_value=5000, required=False, allow_null=True)
    name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    kcal = serializers.DecimalField(max_digits=7, decimal_places=1, min_value=0, max_value=10000, required=False, allow_null=True)
    protein_g = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=0, max_value=1000, required=False, allow_null=True)
    carbs_g = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=0, max_value=1000, required=False, allow_null=True)
    fat_g = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=0, max_value=1000, required=False, allow_null=True)
    fiber_g = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=0, max_value=1000, required=False, allow_null=True)
    alternatives = AlternativeSerializer(many=True, max_length=3, required=False)

    def validate(self, attrs):
        if attrs.get('food_id'):
            if attrs.get('grams') is None:
                raise serializers.ValidationError({'grams': _('Enter the amount in grams.')})
        elif not attrs.get('name') or attrs.get('kcal') is None:
            raise serializers.ValidationError(_('A manual item needs a name and calories.'))
        return attrs


VALUES = ('kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g')


class WeekWrite(serializers.Serializer):
    items = WeeklyItemSerializer(many=True, max_length=280)

    def validate_items(self, items):
        ids = {item['food_id'] for item in items if item.get('food_id')}
        ids.update(option['food_id'] for item in items for option in item.get('alternatives', []))
        if Food.objects.filter(pk__in=ids, owner__isnull=True, archived_at__isnull=True).count() != len(ids):
            raise serializers.ValidationError(_('Choose foods from the shared food database.'))
        counts = [0] * 7
        result = []
        for item in items:
            counts[item['weekday']] += 1
            if counts[item['weekday']] > 40:
                raise serializers.ValidationError(_('At most 40 foods per day.'))
            if not item.get('food_id'):
                # Values as the coach's app worked them out; the client has no food to look them up by.
                result.append({
                    'meal': item['meal'], 'weekday': item['weekday'], 'portion_name': item['portion_name'],
                    **({'meal_name': item['meal_name']} if item.get('meal_name') else {}), 'name': item['name'],
                    **{key: None if item.get(key) is None else str(item[key]) for key in ('grams', *VALUES)},
                })
                continue
            alternatives = item.pop('alternatives', [])
            item = {key: value for key, value in item.items() if key not in ('name', *VALUES) and (value != '' or key == 'portion_name')}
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
    ids = {item['food_id'] for item in items if item.get('food_id')}
    ids.update(option['food_id'] for item in items for option in item.get('alternatives', []))
    foods = {str(f.pk): f for f in Food.objects.filter(pk__in=ids, owner__isnull=True, archived_at__isnull=True).prefetch_related('portions')}
    serialized = {pk: FoodSerializer(food, context={'request': request}).data for pk, food in foods.items()}
    return [{**dict.fromkeys(('food_id', 'grams', *VALUES)), 'name': '', 'meal_name': '', **item,
             'food': serialized.get(item.get('food_id')),
             'alternatives': [{**option, 'food': serialized.get(option['food_id'])}
                              for option in item.get('alternatives', [])]} for item in items]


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


def this_monday():
    today = timezone.localdate()
    return today - datetime.timedelta(days=today.weekday())


def current_plan(connection):
    """The plan in force. Data from when plans were made week by week can hold several: this week's,
    or else the last one before it, or else the next."""
    plans = sorted(WeeklyNutritionAssignment.objects.filter(connection=connection), key=lambda plan: plan.week_start)
    started = [plan for plan in plans if plan.week_start <= this_monday()]
    return started[-1] if started else plans[0] if plans else None


def plan_items(connection, plan):
    """Its rows. Before weekly plans a coach could set the same meals for every day: a week of those."""
    if plan is not None:
        return plan.items
    return [
        {'weekday': weekday, 'meal': row.meal, 'food_id': str(row.food_id), 'grams': str(row.grams), 'portion_name': row.portion_name}
        for weekday in range(7) for row in connection.meal_plan_items.all()
    ]


def assignment_data(connection, request):
    allowed = connection.coach_sets_nutrition
    plan = current_plan(connection) if allowed else None
    items = plan_items(connection, plan) if allowed else []
    return {'allowed': allowed, 'assigned': bool(items),
            'updated_at': plan.updated_at if plan else None,
            'revision': str(plan.revision) if plan else None,
            'items': hydrate(items, request),
            'access': access_facts(connection)}


class ClientNutritionPlanView(APIView):
    """The coach's side: the plan this client has, and sending another in its place (none: take it away)."""

    def get(self, request, client_id, day=None):
        if day is not None:
            week_start(day)
        return Response(assignment_data(active_connection_for(request, client_id), request))

    @transaction.atomic
    def put(self, request, client_id, day=None):
        if day is not None:
            week_start(day)
        serializer = AssignmentWrite(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        connection = active_connection_for(request, client_id, lock=True, expected=data['connection_id'])
        if not connection.coach_sets_nutrition:
            raise ValidationError({'detail': _('The client has not let you guide his nutrition.')})
        current = current_plan(connection)
        revision = current.revision if current else None
        if current and revision == data['request_id']:
            if current.items != data['items']:
                raise WriteConflict()
            return Response(assignment_data(connection, request))
        if revision != data['expected_revision'] or data['request_id'] == data['expected_revision']:
            raise WriteConflict()
        # Only the new one stays.
        WeeklyNutritionAssignment.objects.filter(connection=connection).delete()
        connection.meal_plan_items.all().delete()
        # A plan taken away stays as an empty one: its revision answers a repeated request and refuses
        # an edit that was started before.
        WeeklyNutritionAssignment.objects.create(
            connection=connection, week_start=this_monday(), items=data['items'], revision=data['request_id'],
        )
        if data['items']:
            notify(connection.client, title='POMAK', body=_('Your coach added a meal plan!'), url='/ishrana/plan', tag=f'nutrition-{connection.pk}')
        return Response(assignment_data(connection, request))


def my_connection(user):
    return CoachConnection.objects.filter(client=user, ended_at__isnull=True).select_related('coach__profile').first()


class MyNutritionPlanView(APIView):
    """The client's side: whether a coach decides his plan, and the plan. Always an object."""

    def get(self, request):
        connection = my_connection(request.user)
        if connection is None:
            return Response({'connected': False, 'allowed': False, 'coach_name': None, 'plan': None})
        allowed = connection.coach_sets_nutrition
        plan = current_plan(connection) if allowed else None
        items = plan_items(connection, plan) if allowed else []
        return Response({
            'connected': True, 'allowed': allowed, 'coach_name': display_name(connection.coach),
            'plan': {
                'revision': str(plan.revision) if plan else None, 'updated_at': plan.updated_at if plan else None,
                'new': plan is not None and plan.seen_at is None, 'items': hydrate(items, request),
            } if items else None,
        })


class MyNutritionPlanSeenView(APIView):
    """The client opened the plan or closed the message about it: {revision}."""

    def post(self, request):
        revision = serializers.UUIDField().run_validation(request.data.get('revision'))
        WeeklyNutritionAssignment.objects.filter(
            connection__client=request.user, connection__ended_at__isnull=True, revision=revision, seen_at__isnull=True,
        ).update(seen_at=timezone.now())
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyWeeklyNutritionView(APIView):
    """The same plan for apps that ask for a calendar week, or null."""

    def get(self, request, day):
        week_start(day)
        connection = my_connection(request.user)
        plan = current_plan(connection) if connection and connection.coach_sets_nutrition else None
        if plan is None or not plan.items:
            return Response(None)
        return Response({'coach_name': display_name(connection.coach), 'connection_id': str(connection.pk),
                         'updated_at': plan.updated_at, 'items': hydrate(plan.items, request)})
