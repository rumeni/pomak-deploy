"""Agreed services, independent from collaboration, scheduling and payments."""
from calendar import monthrange
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError, NotFound, PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import CoachConnection, CoachService, ServiceAgreement
from .services import lock_coach_list, service_summary

PERIODIC = ('weekly', 'monthly')


def can_renew(row):
    return row.billing_period in PERIODIC and row.category != 'package' and row.sessions_count is None


def boundary(start, billing, today):
    """First renewal date strictly after today; monthly dates retain the original day anchor."""
    if billing == 'weekly':
        return start + timedelta(weeks=max(1, (today - start).days // 7 + 1))
    months = max(1, (today.year - start.year) * 12 + today.month - start.month)
    def at(offset):
        year, month = divmod(start.year * 12 + start.month - 1 + offset, 12)
        return start.replace(year=year, month=month + 1, day=min(start.day, monthrange(year, month + 1)[1]))
    result = at(months)
    return result if result > today else at(months + 1)


def effective_status(row, today):
    if row.status == 'active' and (row.connection.ended_at or (row.ends_on and row.ends_on <= today)):
        return 'ended'
    return row.status


def summary(row, today):
    status = effective_status(row, today)
    renewal = boundary(row.starts_on, row.billing_period, today) if status == 'active' and row.auto_renew else None
    return {
        'id': str(row.id), 'service_id': str(row.service_id) if row.service_id else None,
        'replaces': str(row.replaces_id) if row.replaces_id else None, 'name': row.name,
        'category': row.category, 'billing_period': row.billing_period, 'currency': row.currency,
        'can_renew': can_renew(row),
        'price': str(row.price) if row.price is not None else None, 'sessions_count': row.sessions_count,
        'status': status, 'renewal_offered': row.renewal_offered,
        'auto_renew': row.auto_renew and status == 'active', 'starts_on': row.starts_on,
        'ends_on': row.ends_on, 'next_renewal': renewal,
    }


def connection_for(user, pk, *, lock=False):
    qs = CoachConnection.objects.filter(Q(coach=user) | Q(client=user), ended_at__isnull=True)
    if lock:
        # Same lock as catalog mutations, before locking the connection. Recheck access after
        # waiting; catalog deletion cannot race the snapshot or later agreement writes.
        conn = get_object_or_404(qs, pk=pk)
        lock_coach_list(conn.coach)
        qs = qs.select_for_update(no_key=True)
    return get_object_or_404(qs, pk=pk)


class RequestSerializer(serializers.Serializer):
    service_id = serializers.UUIDField()
    replaces = serializers.UUIDField(required=False, allow_null=True)


class ActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=['offer', 'accept', 'decline', 'stop_renewal', 'end'])
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal('0.01'), max_value=CoachService.MAX_PRICE, required=False)
    auto_renew = serializers.BooleanField(required=False, default=False)


class AgreementsView(APIView):
    def get(self, request, connection_id):
        conn = connection_for(request.user, connection_id)
        today = timezone.localdate()
        rows = conn.service_agreements.select_related('connection')
        catalog = CoachService.objects.filter(coach_id=conn.coach_id, visible=True)
        return Response({'agreements': [summary(row, today) for row in rows], 'catalog': [service_summary(s) for s in catalog]})

    @transaction.atomic
    def post(self, request, connection_id):
        conn = connection_for(request.user, connection_id, lock=True)
        if request.user.pk != conn.client_id:
            raise PermissionDenied()
        data = RequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        service = get_object_or_404(CoachService, pk=data.validated_data['service_id'], coach_id=conn.coach_id, visible=True)
        replacement = data.validated_data.get('replaces')
        if replacement:
            old = get_object_or_404(conn.service_agreements, pk=replacement)
            if effective_status(old, timezone.localdate()) != 'active':
                raise ValidationError('Only an active service can be replaced.')
        if conn.service_agreements.filter(status__in=['requested', 'offered'], service=service, replaces_id=replacement).exists():
            raise ValidationError('A request for this service is already pending.')
        if conn.service_agreements.filter(status__in=['requested', 'offered']).count() >= 10:
            raise ValidationError('Too many pending service requests.')
        row = ServiceAgreement.objects.create(
            connection=conn, service=service, replaces_id=replacement, name=service.name,
            category=service.category, billing_period=service.billing_period, currency=service.currency, sessions_count=service.sessions_count,
        )
        return Response(summary(row, timezone.localdate()), status=201)


class AgreementActionView(APIView):
    @transaction.atomic
    def post(self, request, connection_id, agreement_id):
        conn = connection_for(request.user, connection_id, lock=True)
        row = get_object_or_404(conn.service_agreements, pk=agreement_id)
        data = ActionSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        action = data.validated_data['action']
        client = request.user.pk == conn.client_id
        today = timezone.localdate()
        current = effective_status(row, today)
        if action == 'offer' and current == 'requested' and not client:
            if 'price' not in data.validated_data:
                raise ValidationError('An exact agreed price is required.')
            if data.validated_data['auto_renew'] and not can_renew(row):
                raise ValidationError('Only weekly and monthly services without session packages may renew.')
            row.price = data.validated_data['price']
            row.renewal_offered = data.validated_data['auto_renew']
            row.status = 'offered'
        elif action == 'accept' and current == 'offered' and client:
            if data.validated_data['auto_renew'] and (not row.renewal_offered or not can_renew(row)):
                raise ValidationError('Renewal was not offered.')
            if row.replaces_id:
                old = get_object_or_404(conn.service_agreements, pk=row.replaces_id)
                if effective_status(old, today) != 'active':
                    raise ValidationError('The previous service is no longer active.')
                old.status = 'ended'
                old.auto_renew = False
                old.ends_on = today
                old.save()
            row.status = 'active'
            row.starts_on = today
            row.auto_renew = data.validated_data['auto_renew']
            if row.billing_period in PERIODIC and not row.auto_renew:
                row.ends_on = boundary(today, row.billing_period, today)
        elif action == 'decline' and current in ('requested', 'offered'):
            row.status = 'declined'
        elif action == 'stop_renewal' and current == 'active' and row.auto_renew:
            row.ends_on = boundary(row.starts_on, row.billing_period, today)
            row.auto_renew = False
        elif action == 'end' and current == 'active':
            row.status = 'ended'
            row.auto_renew = False
            row.ends_on = today
        else:
            raise ValidationError('This action is not available.')
        row.save()
        return Response(summary(row, today))
