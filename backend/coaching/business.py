"""The coach's own business overview: packages, services, payment notes and new clients.

Payment records are notes of what was agreed and paid outside the app. Nothing is charged, no card
is stored, and only the coach reads them (never the client, never another coach).
"""

import datetime
from collections import defaultdict
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, F, Q, Sum
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from core.views import require_object_body
from scheduling.availability import day_bounds

from .facts import load_facts, package_state, service_state
from .models import CoachConnection, CoachInvitation, CoachProfile, CoachStat, ConnectionRequest, PaymentRecord
from .stats import totals
from .tasks import active_of
from .views import coach_only, display_name

MAX_RECORDS = 500
LEAD_PERIODS = (7, 30, 90)


def payment_summary(row):
    return {
        'id': str(row.pk), 'connection_id': str(row.connection_id), 'client': {'id': str(row.connection.client_id), 'name': display_name(row.connection.client)},
        'ended': row.connection.ended_at is not None,
        'description': row.description, 'amount': str(row.amount), 'paid': str(row.paid), 'currency': row.currency, 'status': row.status,
        'period_from': row.period_from, 'period_to': row.period_to, 'due_on': row.due_on, 'paid_on': row.paid_on,
        'overdue': row.status != 'paid' and row.due_on is not None and row.due_on < timezone.localdate(),
        'note': row.note, 'created_at': row.created_at,
    }


class PaymentSerializer(serializers.ModelSerializer):
    connection_id = serializers.UUIDField()
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal('0.01'), max_value=PaymentRecord.MAX_AMOUNT)
    paid = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal('0'), required=False, default=Decimal('0'))

    class Meta:
        model = PaymentRecord
        fields = ['connection_id', 'description', 'amount', 'paid', 'currency', 'period_from', 'period_to', 'due_on', 'paid_on', 'note']

    def validate(self, data):
        if data['paid'] > data['amount']:
            raise serializers.ValidationError({'paid': _('The paid part cannot be larger than the amount.')})
        if data.get('period_to') and (not data.get('period_from') or data['period_to'] < data['period_from']):
            raise serializers.ValidationError({'period_to': _('The end must be after the start.')})
        if data['paid'] == 0:
            data['paid_on'] = None
        # The form is sent whole: what is left out was cleared.
        return {**{f: None for f in ('period_from', 'period_to', 'due_on', 'paid_on')}, 'note': '', 'currency': 'RSD', **data}


def _connection(request, connection_id):
    """One of the coach's own collaborations, also an ended one (a late payment)."""
    connection = CoachConnection.objects.filter(pk=connection_id, coach=request.user).first()
    if connection is None:
        raise ValidationError({'connection_id': _('Choose one of your clients.')})
    return connection


def _received_before(row, data):
    """What was received before the month of the new date. A larger paid part with a date in a later
    month is another instalment; any other change corrects the note."""
    old, new = row.paid_on, data['paid_on']
    if row.paid > 0 and data['paid'] > row.paid and new and (old is None or (new.year, new.month) > (old.year, old.month)):
        return row.paid
    return min(row.paid_before, data['paid'])


class PaymentsView(APIView):
    def get(self, request):
        coach_only(request)
        rows = PaymentRecord.objects.filter(coach=request.user).select_related('connection__client__profile')
        return Response([payment_summary(x) for x in rows[:MAX_RECORDS]])

    @transaction.atomic
    def post(self, request):
        coach_only(request)
        body = require_object_body(request)
        record_id = serializers.UUIDField().run_validation(body.get('id'))
        serializer = PaymentSerializer(data=body)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        connection = _connection(request, data.pop('connection_id'))
        # Same ID: the same record (a retry), never a second one and never another coach's.
        row, created = PaymentRecord.objects.get_or_create(pk=record_id, defaults={'coach': request.user, 'connection': connection, **data})
        if not created and (row.coach_id != request.user.pk or row.connection_id != connection.pk or any(getattr(row, k) != v for k, v in data.items())):
            raise ValidationError({'id': 'This ID is already in use for another request.'})
        return Response(payment_summary(row), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class PaymentView(APIView):
    def _row(self, request, pk):
        coach_only(request)
        row = PaymentRecord.objects.select_for_update().filter(pk=pk, coach=request.user).first()
        if row is None:
            raise NotFound()
        return row

    @transaction.atomic
    def put(self, request, pk):
        row = self._row(request, pk)
        serializer = PaymentSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data.pop('connection_id') != row.connection_id:
            raise ValidationError({'connection_id': _('A record stays with its client.')})
        row.paid_before = _received_before(row, data)
        for key, value in data.items():
            setattr(row, key, value)
        row.save()
        return Response(payment_summary(row))

    @transaction.atomic
    def delete(self, request, pk):
        self._row(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class BusinessView(APIView):
    """Packages and services in use, client by client, and the sums of the payment notes."""

    def get(self, request):
        coach_only(request)
        connections = list(active_of(request.user))
        facts = load_facts(connections)
        today = timezone.localdate()
        month = today.replace(day=1)
        money = defaultdict(lambda: {'agreed': Decimal(0), 'paid': Decimal(0), 'paid_this_month': Decimal(0), 'overdue': Decimal(0)})
        for row in PaymentRecord.objects.filter(coach=request.user).order_by().values('currency').annotate(
            agreed=Sum('amount'), received=Sum('paid'), this_month=Sum(F('paid') - F('paid_before'), filter=Q(paid_on__gte=month, paid_on__lte=today)),
            late=Sum(F('amount') - F('paid'), filter=Q(due_on__lt=today, paid__lt=F('amount'))),
        ):
            money[row['currency']] = {'agreed': row['agreed'], 'paid': row['received'],
                                      'paid_this_month': row['this_month'] or Decimal(0), 'overdue': row['late'] or Decimal(0)}
        return Response({
            'clients': [{
                'client_id': str(c.client_id), 'connection_id': str(c.pk), 'name': display_name(c.client),
                'package': package_state(facts[c.pk]), 'service': service_state(facts[c.pk]),
                'next_package': (p := facts[c.pk].next_package) and {'name': p.name, 'total': p.total, 'valid_from': p.valid_from},
            } for c in connections],
            'money': [{'currency': currency, **{k: str(v) for k, v in row.items()}, 'outstanding': str(row['agreed'] - row['paid'])}
                      for currency, row in sorted(money.items())],
        })


class LeadsView(APIView):
    """How new clients come: views, requests, answers and started collaborations. Totals only -
    who looked at the profile is not stored anywhere."""

    def get(self, request):
        coach_only(request)
        try:
            days = int(request.query_params.get('days', 30))
        except ValueError:
            days = 0
        if days not in LEAD_PERIODS:
            raise ValidationError({'days': _('Choose one of the offered periods.')})
        today = timezone.localdate()
        first = today - datetime.timedelta(days=days - 1)
        start, end = day_bounds(first, today)
        stats = CoachStat.objects.filter(coach=request.user, day__gte=first, day__lte=today)
        requests = ConnectionRequest.objects.filter(coach=request.user, created_at__gte=start, created_at__lt=end)
        by_status = dict(requests.order_by().values_list('status').annotate(n=Count('id')))
        started = CoachConnection.objects.filter(coach=request.user, created_at__gte=start, created_at__lt=end)
        invited = CoachInvitation.objects.filter(coach=request.user, connection__in=started).values('connection').distinct().count()
        total_started = started.count()
        profile = CoachProfile.objects.filter(user=request.user).first()
        return Response({
            'days': days, 'from': first, 'to': today,
            'views': totals(stats.values('kind').annotate(total=Sum('count')))[CoachStat.Kind.VIEW],
            'sources': [{'source': r['source'], 'count': r['total']} for r in
                        stats.filter(kind=CoachStat.Kind.VIEW).values('source').annotate(total=Sum('count')).order_by('-total', 'source')],
            'request_sources': [{'source': r['source'], 'count': r['total']} for r in
                                stats.filter(kind=CoachStat.Kind.REQUEST).values('source').annotate(total=Sum('count')).order_by('-total', 'source')],
            'requests': {'received': sum(by_status.values()), **{s: by_status.get(s, 0) for s in ConnectionRequest.Status.values}},
            'started': {'total': total_started, 'from_invitations': invited, 'from_requests': total_started - invited},
            'active_clients': CoachConnection.objects.filter(coach=request.user, ended_at__isnull=True).count(),
            'availability': {'state': profile.availability if profile else CoachProfile.Availability.OPEN,
                             'open_spots': profile.open_spots if profile else None},
        })
