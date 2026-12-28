"""The starting questionnaire: what a client wants his new coach to know. Every answer is optional
and nothing in the app waits for it.

It is written for one collaboration. The coach reads it while that collaboration is active; the
client may change it or take it back at any time (that raises the access version, so an answer
still on its way cannot show it again).
"""

from django.db import transaction
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from core.views import require_object_body
from notifications.push import notify

from .errors import CollaborationChanged
from .models import ClientIntake, CoachConnection
from .plan_views import active_connection_for
from .views import access_facts, client_only, display_name

FIELDS = ('goals', 'experience', 'days_per_week', 'place', 'equipment', 'activities', 'limitations', 'expectations', 'notes')


class IntakeSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClientIntake
        fields = FIELDS


def intake_summary(intake):
    return {**{f: getattr(intake, f) for f in FIELDS}, 'updated_at': intake.updated_at} if intake else None


class MyIntakeView(APIView):
    def _connection(self, request, expected):
        client_only(request)
        connection = CoachConnection.objects.select_for_update().filter(client=request.user, ended_at__isnull=True).first()
        if connection is None or str(connection.pk) != str(expected):
            raise CollaborationChanged()
        return connection

    def get(self, request):
        client_only(request)
        connection = CoachConnection.objects.filter(client=request.user, ended_at__isnull=True).first()
        return Response({'connection_id': str(connection.pk) if connection else None,
                         'intake': intake_summary(ClientIntake.objects.filter(connection=connection).first() if connection else None)})

    @transaction.atomic
    def put(self, request):
        body = require_object_body(request)
        serializer = IntakeSerializer(data=body)
        serializer.is_valid(raise_exception=True)
        connection = self._connection(request, body.get('connection_id'))
        # The form is sent whole: what is left out was cleared.
        values = {f: serializer.validated_data.get(f, None if f == 'days_per_week' else '') for f in FIELDS}
        if not any(values.values()):
            raise serializers.ValidationError({'detail': _('Fill in at least one answer.')})
        intake, created = ClientIntake.objects.update_or_create(connection=connection, defaults=values)
        if created:
            notify(connection.coach, title=display_name(request.user), body=_('Filled in the starting questionnaire.'),
                   url=f'/trener/klijenti/{request.user.pk}', tag=f'intake-{connection.pk}')
        return Response({'connection_id': str(connection.pk), 'intake': intake_summary(intake)})

    @transaction.atomic
    def delete(self, request):
        connection = self._connection(request, request.query_params.get('connection_id'))
        deleted, _rows = ClientIntake.objects.filter(connection=connection).delete()
        if deleted:
            connection.access_version += 1
            connection.save(update_fields=['access_version', 'updated_at'])
        return Response(status=status.HTTP_204_NO_CONTENT)


class ClientIntakeView(APIView):
    def get(self, request, client_id):
        connection = active_connection_for(request, client_id)
        return Response({'access': access_facts(connection), 'intake': intake_summary(ClientIntake.objects.filter(connection=connection).first())})
