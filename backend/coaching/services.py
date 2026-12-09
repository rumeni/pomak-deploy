"""The coach's public price list: services with informative prices.

A coach adds, edits, hides, deletes and orders his services; athletes see the visible ones on the
coach's public profile, and the lowest price (with its unit) on the coach's card in the directory
and on the map. Nothing here takes payments, books sessions or charges anyone.
"""

from decimal import Decimal

from django.db import transaction
from django.db.models import Max, Prefetch
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from core.views import require_object_body

from .models import CoachService
from .views import coach_only

MAX_PRICE = Decimal('10000000')
# Sensible defaults the app offers per category (the coach can change every one).
SESSION_BASED = {CoachService.Category.INDIVIDUAL, CoachService.Category.GROUP}


def service_summary(service, *, for_owner=False):
    data = {
        'id': str(service.id), 'category': service.category, 'name': service.name,
        'description': service.description, 'price_type': service.price_type,
        'price': str(service.price) if service.price is not None else None, 'currency': service.currency,
        'billing_period': service.billing_period, 'duration_minutes': service.duration_minutes,
        'sessions_count': service.sessions_count, 'free_consultation': service.free_consultation,
    }
    if for_owner:
        data.update({'visible': service.visible, 'position': service.position})
    return data


def visible_services_prefetch():
    """For lists of coaches: their visible services in their order, in one extra query."""
    return Prefetch(
        'coach_services', queryset=CoachService.objects.filter(visible=True).order_by('position', 'created_at'),
        to_attr='public_services',
    )


def public_services(user):
    services = getattr(user, 'public_services', None)
    if services is None:
        services = list(CoachService.objects.filter(coach=user, visible=True).order_by('position', 'created_at'))
    return services


def pricing_summary(user):
    """What a coach's card shows: the lowest visible price with its unit, or "on request", plus
    whether a free consultation is offered. Prices in RSD are compared among themselves (and EUR
    only when there is no RSD price): amounts in different currencies are never compared."""
    services = public_services(user)
    if not services:
        return None
    priced = [s for s in services if s.price is not None]
    starting = None
    if priced:
        same_currency = [s for s in priced if s.currency == CoachService.Currency.RSD] or priced
        best = min(same_currency, key=lambda s: (s.price, s.position))
        starting = {
            'amount': str(best.price), 'currency': best.currency, 'billing_period': best.billing_period,
            'sessions_count': best.sessions_count,
            # "From": a starting price, or the lowest of several prices.
            'from': best.price_type == CoachService.PriceType.FROM or len(priced) > 1,
        }
    return {
        'starting': starting,
        'on_request': starting is None,
        'free_consultation': any(s.free_consultation for s in services),
        'services': len(services),
    }


class ServiceSerializer(serializers.Serializer):
    category = serializers.ChoiceField(choices=CoachService.Category.choices)
    name = serializers.CharField(max_length=80, trim_whitespace=True)
    description = serializers.CharField(max_length=600, allow_blank=True, required=False, default='', trim_whitespace=True)
    price_type = serializers.ChoiceField(choices=CoachService.PriceType.choices)
    price = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, allow_null=True, default=None)
    currency = serializers.ChoiceField(choices=CoachService.Currency.choices, default=CoachService.Currency.RSD)
    billing_period = serializers.ChoiceField(choices=CoachService.Billing.choices)
    duration_minutes = serializers.IntegerField(min_value=5, max_value=600, required=False, allow_null=True, default=None)
    sessions_count = serializers.IntegerField(min_value=1, max_value=500, required=False, allow_null=True, default=None)
    free_consultation = serializers.BooleanField(default=False)
    visible = serializers.BooleanField(default=True)

    def validate(self, attrs):
        errors = {}
        if attrs['price_type'] == CoachService.PriceType.ON_REQUEST:
            # On request never shows an amount, whatever the app sent.
            attrs['price'] = None
        elif attrs.get('price') is None:
            errors['price'] = _('Enter the price, or choose "price on request".')
        elif not Decimal('0') < attrs['price'] <= MAX_PRICE:
            errors['price'] = _('Enter a price above zero.')
        is_package = attrs['category'] == CoachService.Category.PACKAGE
        if (is_package or attrs['billing_period'] == CoachService.Billing.PER_PACKAGE) and not attrs.get('sessions_count'):
            errors['sessions_count'] = _('Enter how many sessions the package has.')
        elif is_package and attrs['sessions_count'] < 2:
            errors['sessions_count'] = _('A package has at least two sessions.')
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


def own_service(request, pk):
    coach_only(request)
    service = CoachService.objects.filter(pk=pk, coach=request.user).first()
    if service is None:
        raise NotFound()
    return service


def owner_list(user):
    return [service_summary(s, for_owner=True) for s in CoachService.objects.filter(coach=user).order_by('position', 'created_at')]


class CoachServicesView(APIView):
    """The coach's own price list (hidden services too). POST adds a service at the end."""

    def get(self, request):
        coach_only(request)
        return Response(owner_list(request.user))

    def post(self, request):
        coach_only(request)
        body = require_object_body(request)
        serializer = ServiceSerializer(data=body)
        serializer.is_valid(raise_exception=True)
        service_id = serializers.UUIDField(required=False).run_validation(body['id']) if body.get('id') else None
        with transaction.atomic():
            # One change of this coach's list at a time: the limit and positions hold.
            User.objects.select_for_update().filter(pk=request.user.pk).first()
            if service_id is not None and (existing := CoachService.objects.filter(pk=service_id).first()) is not None:
                if existing.coach_id != request.user.pk:
                    raise ValidationError({'id': _('This ID is already taken.')})
                # A repeated send (lost response): it is already saved.
                return Response(service_summary(existing, for_owner=True), status=status.HTTP_200_OK)
            mine = CoachService.objects.filter(coach=request.user)
            if mine.count() >= CoachService.MAX_PER_COACH:
                raise ValidationError({'detail': _('At most %(count)d services in the price list.') % {'count': CoachService.MAX_PER_COACH}})
            last = mine.aggregate(last=Max('position'))['last']
            service = CoachService.objects.create(
                coach=request.user, position=0 if last is None else last + 1, **serializer.validated_data,
                **({'id': service_id} if service_id is not None else {}),
            )
        return Response(service_summary(service, for_owner=True), status=status.HTTP_201_CREATED)


class CoachServiceView(APIView):
    """PUT: replace a service's details (its place in the list stays). DELETE: remove it."""

    def put(self, request, pk):
        service = own_service(request, pk)
        serializer = ServiceSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        for field, value in serializer.validated_data.items():
            setattr(service, field, value)
        service.save()
        return Response(service_summary(service, for_owner=True))

    def delete(self, request, pk):
        own_service(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class OrderSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.UUIDField(), max_length=CoachService.MAX_PER_COACH)


class CoachServiceOrderView(APIView):
    """PUT {ids}: the coach's services in the new order; it must name each of them exactly once."""

    def put(self, request):
        coach_only(request)
        serializer = OrderSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        ids = serializer.validated_data['ids']
        with transaction.atomic():
            User.objects.select_for_update().filter(pk=request.user.pk).first()
            services = {s.id: s for s in CoachService.objects.filter(coach=request.user)}
            if len(ids) != len(set(ids)) or set(ids) != set(services):
                raise ValidationError({'ids': _('The list changed meanwhile. Reload it and try again.')})
            for position, service_id in enumerate(ids):
                services[service_id].position = position
            CoachService.objects.bulk_update(services.values(), ['position'])
        return Response(owner_list(request.user))
