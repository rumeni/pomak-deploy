"""The coach's public price list: services with informative prices.

A coach adds, edits, hides, deletes and orders his services; athletes see the visible ones on the
coach's public profile, and a starting price on the coach's card in the directory and on the map.
Nothing here takes payments, books sessions or charges anyone.

Every change to one coach's list (add, edit, delete, reorder) first locks that coach's user row, in
the same order, so the limit, the positions and each service's fields never interleave.
"""

from datetime import timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Max, Prefetch
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from core.views import require_object_body

from .models import SERVICE_BILLING, SERVICE_CATEGORIES, SERVICE_CURRENCIES, CoachService
from .views import coach_only

MAX_PRICE = CoachService.MAX_PRICE


def service_summary(service, *, for_owner=False):
    data = {
        'id': str(service.id), 'category': service.category, 'name': service.name,
        'description': service.description, 'price_type': service.price_type,
        'price': str(service.price) if service.price is not None else None, 'currency': service.currency,
        'billing_period': service.billing_period, 'duration_minutes': service.duration_minutes,
        'sessions_count': service.sessions_count, 'free_consultation': service.free_consultation,
    }
    active = service.intro_active()
    # Others see an offer only while it runs; the coach also sees an expired one, to renew it.
    data.update({'intro_offer': service.intro_offer if active else '', 'intro_offer_until': service.intro_offer_until if active else None})
    if for_owner:
        data.update({'visible': service.visible, 'position': service.position, 'intro_offer': service.intro_offer,
                     'intro_offer_until': service.intro_offer_until, 'intro_offer_active': active})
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


def comparable_prices(services):
    """The lowest price in each group of services whose amounts mean the same thing: the same
    category, billing period and currency. A session is never compared with a monthly plan, nor
    RSD with EUR (there is no conversion). Sorted by category, billing period, then currency, so
    later price filters can use the list as it is."""
    groups = {}
    for service in services:
        if service.price is not None:
            groups.setdefault((service.category, service.billing_period, service.currency), []).append(service)
    prices = []
    for (category, billing, currency), items in groups.items():
        best = min(items, key=lambda s: (s.price, s.position, s.created_at))
        prices.append({
            'category': category, 'billing_period': billing, 'currency': currency, 'amount': str(best.price),
            'sessions_count': best.sessions_count,
            # "From": a starting price, or the lowest of several comparable prices.
            'from': best.price_type == CoachService.PriceType.FROM or len(items) > 1,
        })
    prices.sort(key=lambda p: (SERVICE_CATEGORIES.index(p['category']), SERVICE_BILLING.index(p['billing_period']),
                               SERVICE_CURRENCIES.index(p['currency'])))
    return prices


def pricing_summary(user):
    """What a coach's card shows, or None without a visible price list.

    `starting` is the representative price: the group of the coach's first priced service in his
    own order (the coach decides what leads), with the lowest amount in that group. It names its
    category and billing unit, so "od 1.200 RSD / trening" always says what it is for. `prices`
    holds every comparable group; `on_request` is true when no visible service shows an amount."""
    services = public_services(user)
    if not services:
        return None
    prices = comparable_prices(services)
    starting = None
    lead = next((s for s in services if s.price is not None), None)
    if lead is not None:
        starting = next(p for p in prices if (p['category'], p['billing_period'], p['currency'])
                        == (lead.category, lead.billing_period, lead.currency))
    return {
        'starting': starting,
        'prices': prices,
        'on_request': starting is None,
        'free_consultation': any(s.free_consultation for s in services),
        'intro_offer': any(s.intro_active() for s in services),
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
    # No defaults: an older app that does not send them keeps the offer when it edits a service.
    intro_offer = serializers.CharField(max_length=60, allow_blank=True, required=False, trim_whitespace=True)
    intro_offer_until = serializers.DateField(required=False, allow_null=True)

    def validate(self, attrs):
        errors = {}
        until = attrs.get('intro_offer_until')
        if 'intro_offer' in attrs and not attrs['intro_offer']:
            attrs['intro_offer_until'] = None  # no offer, no date
        elif until is not None:
            today = timezone.localdate()
            if not attrs.get('intro_offer'):
                errors['intro_offer'] = _('Describe the offer.')
            elif until < today and until != self.context.get('saved_until'):
                # An offer that has simply run out must not block other edits of the service
                # (e.g. hiding it); only a newly chosen past date is refused.
                errors['intro_offer_until'] = _('This date has passed.')
            elif until > today + timedelta(days=CoachService.INTRO_MAX_DAYS):
                errors['intro_offer_until'] = _('An offer can run for at most a year.')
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


def lock_coach_list(user):
    """Inside a transaction: hold this coach's price list until it ends. Every add, edit, delete
    and reorder takes this lock first, so they run one after another for the same coach."""
    # NO KEY UPDATE: serializes these changes, but never blocks the deferred foreign-key checks
    # (KEY SHARE at commit) of rows that point at this user, which could otherwise deadlock.
    User.objects.select_for_update(no_key=True).filter(pk=user.pk).first()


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
            lock_coach_list(request.user)
            if service_id is not None and (existing := CoachService.objects.filter(pk=service_id).first()) is not None:
                if existing.coach_id != request.user.pk:
                    raise ValidationError({'id': _('This ID is already taken.')})
                # A repeated send (lost response): it is already saved.
                return Response(service_summary(existing, for_owner=True), status=status.HTTP_200_OK)
            mine = CoachService.objects.filter(coach=request.user)
            if mine.count() >= CoachService.MAX_PER_COACH:
                raise ValidationError({'detail': _('At most %(count)d services in the price list.') % {'count': CoachService.MAX_PER_COACH}})
            last = mine.aggregate(last=Max('position'))['last']
            try:
                with transaction.atomic():
                    service = CoachService.objects.create(
                        coach=request.user, position=0 if last is None else last + 1, **serializer.validated_data,
                        **({'id': service_id} if service_id is not None else {}),
                    )
            except IntegrityError:
                # Another coach saved a service with the same ID at the same moment (the locks are
                # per coach): the ID is taken. Anything else is a real error.
                if service_id is None or not CoachService.objects.filter(pk=service_id).exclude(coach=request.user).exists():
                    raise
                raise ValidationError({'id': _('This ID is already taken.')}) from None
        return Response(service_summary(service, for_owner=True), status=status.HTTP_201_CREATED)


class CoachServiceView(APIView):
    """PUT: replace a service's details (its place in the list stays). DELETE: remove it."""

    def put(self, request, pk):
        coach_only(request)
        saved_until = CoachService.objects.filter(pk=pk, coach=request.user).values_list('intro_offer_until', flat=True).first()
        serializer = ServiceSerializer(data=require_object_body(request), context={'saved_until': saved_until})
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            lock_coach_list(request.user)
            # Read after the lock: a delete or reorder that ran first is already visible here.
            service = CoachService.objects.filter(pk=pk, coach=request.user).first()
            if service is None:
                raise NotFound()
            fields = list(serializer.validated_data)
            for field in fields:
                setattr(service, field, serializer.validated_data[field])
            # Only the details: the place in the list belongs to reordering.
            service.save(update_fields=[*fields, 'updated_at'])
        return Response(service_summary(service, for_owner=True))

    def delete(self, request, pk):
        coach_only(request)
        with transaction.atomic():
            lock_coach_list(request.user)
            deleted, _rows = CoachService.objects.filter(pk=pk, coach=request.user).delete()
        if not deleted:
            raise NotFound()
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
            lock_coach_list(request.user)
            services = {s.id: s for s in CoachService.objects.filter(coach=request.user)}
            if len(ids) != len(set(ids)) or set(ids) != set(services):
                raise ValidationError({'ids': _('The list changed meanwhile. Reload it and try again.')})
            for position, service_id in enumerate(ids):
                services[service_id].position = position
            CoachService.objects.bulk_update(services.values(), ['position'])
        return Response(owner_list(request.user))
