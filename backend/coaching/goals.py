"""Goals a coach suggests to a client. The client decides; his own goals stay his.

Body measurements are part of a suggestion only while the client shares them. Accepting makes an
ordinary goal through the same rules as one the client sets himself.
"""

from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from core.views import require_object_body
from notifications.push import notify
from progress.models import Goal
from progress.serializers import DEFAULT_LIMITS, LIMITS, GoalSerializer

from .errors import CollaborationChanged
from .models import CoachConnection, GoalProposal
from .plan_views import active_connection_for
from .views import access_facts, client_only, display_name

SHOWN = 20


def proposal_summary(row):
    return {
        'id': str(row.pk), 'kind': row.kind, 'target_value': str(row.target_value), 'target_date': row.target_date,
        'note': row.note, 'status': row.status, 'created_at': row.created_at, 'responded_at': row.responded_at,
        'goal_id': str(row.goal_id) if row.goal_id else None,
    }


class ProposalSerializer(serializers.Serializer):
    # Made by the app: a retry never suggests the same goal twice.
    id = serializers.UUIDField()
    connection_id = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=Goal.Kind.choices)
    target_value = serializers.DecimalField(max_digits=6, decimal_places=2)
    target_date = serializers.DateField(required=False, allow_null=True, default=None)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default='', trim_whitespace=True)

    def validate(self, data):
        value = data['target_value']
        if data['target_date'] and data['target_date'] <= timezone.localdate():
            raise serializers.ValidationError({'target_date': _('The goal date must be in the future.')})
        if data['kind'] == Goal.Kind.WORKOUTS:
            if value != int(value) or not 1 <= value <= 14:
                raise serializers.ValidationError({'target_value': _('Enter a whole number of workouts from 1 to 14.')})
        else:
            low, high = LIMITS.get(data['kind'], DEFAULT_LIMITS)
            if not low <= value <= high:
                raise serializers.ValidationError({'target_value': _('The value must be between %(low)s and %(high)s.') % {'low': low, 'high': high}})
        return data


def _shown_to_coach(connection):
    rows = connection.goal_proposals.all()
    return rows if connection.share_measurements else rows.filter(kind=Goal.Kind.WORKOUTS)


class ClientGoalProposalsView(APIView):
    def listing(self, connection):
        return {'access': access_facts(connection), 'proposals': [proposal_summary(x) for x in _shown_to_coach(connection)[:SHOWN]]}

    def get(self, request, client_id):
        return Response(self.listing(active_connection_for(request, client_id)))

    @transaction.atomic
    def post(self, request, client_id):
        serializer = ProposalSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        connection = active_connection_for(request, client_id, lock=True, expected=data.pop('connection_id'))
        existing = GoalProposal.objects.filter(pk=data['id']).first()
        if existing is not None:
            if existing.connection_id != connection.pk or any(getattr(existing, k) != data[k] for k in ('kind', 'target_value', 'target_date', 'note')):
                raise ValidationError({'id': 'This ID is already in use for another request.'})
            return Response(self.listing(connection))
        if data['kind'] != Goal.Kind.WORKOUTS and not connection.share_measurements:
            raise ValidationError({'kind': _('The client does not share body measurements with you.')})
        # A newer suggestion of the same kind takes the place of one still waiting.
        now = timezone.now()
        connection.goal_proposals.filter(kind=data['kind'], status=GoalProposal.Status.PENDING).update(
            status=GoalProposal.Status.WITHDRAWN, responded_at=now, updated_at=now)
        GoalProposal.objects.create(connection=connection, **data)
        notify(connection.client, title=display_name(request.user), body=_('Suggested a goal for you.'), url='/napredak/ciljevi', tag=f'goal-{connection.pk}')
        return Response(self.listing(connection), status=status.HTTP_201_CREATED)


class ClientGoalProposalView(APIView):
    """The coach takes back a suggestion the client has not answered."""

    @transaction.atomic
    def delete(self, request, client_id, pk):
        connection = active_connection_for(request, client_id, lock=True)
        now = timezone.now()
        found = connection.goal_proposals.filter(pk=pk)
        if not found.exists():
            raise NotFound()
        found.filter(status=GoalProposal.Status.PENDING).update(status=GoalProposal.Status.WITHDRAWN, responded_at=now, updated_at=now)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyGoalProposalsView(APIView):
    """The client: suggestions of his current coach waiting for an answer, and which of his goals
    came from the coach."""

    def get(self, request):
        client_only(request)
        connection = CoachConnection.objects.filter(client=request.user, ended_at__isnull=True).select_related('coach__profile').first()
        rows = GoalProposal.objects.filter(connection__client=request.user)
        return Response({
            'connection_id': str(connection.pk) if connection else None,
            'coach_name': display_name(connection.coach) if connection else None,
            'proposals': [proposal_summary(x) for x in rows.filter(connection=connection, status=GoalProposal.Status.PENDING)] if connection else [],
            'accepted_goal_ids': [str(pk) for pk in rows.filter(goal__isnull=False).values_list('goal_id', flat=True)],
        })


class AnswerGoalProposalView(APIView):
    class Input(serializers.Serializer):
        accept = serializers.BooleanField()
        # The client agreed to close his active goal of that kind first.
        replace = serializers.BooleanField(required=False, default=False)
        start_value = serializers.DecimalField(max_digits=6, decimal_places=2, required=False)

    @transaction.atomic
    def post(self, request, pk):
        client_only(request)
        serializer = self.Input(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        connection = CoachConnection.objects.select_for_update().filter(client=request.user, ended_at__isnull=True).first()
        if connection is None:
            raise CollaborationChanged()
        proposal = GoalProposal.objects.select_for_update().filter(pk=pk, connection=connection).first()
        if proposal is None:
            raise NotFound()
        wanted = GoalProposal.Status.ACCEPTED if data['accept'] else GoalProposal.Status.DECLINED
        if proposal.status == wanted:
            return Response(proposal_summary(proposal))
        if proposal.status != GoalProposal.Status.PENDING:
            raise ValidationError({'detail': _('This suggestion is no longer waiting for an answer.')})
        if data['accept']:
            # The same lock and rules as a goal the client makes himself.
            User.objects.select_for_update(no_key=True).get(pk=request.user.pk)
            active = Goal.objects.filter(user=request.user, kind=proposal.kind, status=Goal.Status.ACTIVE).first()
            if active is not None and data['replace']:
                active.status, active.closed_on = Goal.Status.ABANDONED, max(timezone.localdate(), active.start_date)
                active.save(update_fields=['status', 'closed_on', 'updated_at'])
            body = {'kind': proposal.kind, 'target_value': proposal.target_value, 'target_date': proposal.target_date}
            if 'start_value' in data:
                body['start_value'] = data['start_value']
            goal = GoalSerializer(data=body, context={'request': request})
            goal.is_valid(raise_exception=True)
            proposal.goal = goal.save(user=request.user)
        proposal.status, proposal.responded_at = wanted, timezone.now()
        proposal.save(update_fields=['status', 'responded_at', 'goal', 'updated_at'])
        notify(connection.coach, title=display_name(request.user), url=f'/trener/klijenti/{request.user.pk}?tab=progress', tag=f'goal-{connection.pk}',
               body=_('Accepted the goal you suggested.') if data['accept'] else _('Declined the goal you suggested.'))
        return Response(proposal_summary(proposal))
