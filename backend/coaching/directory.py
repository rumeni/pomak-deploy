"""Finding a coach: the directory of coaches who list themselves, and connection requests.

An athlete browses listed coaches, opens one's public card and sends a request with a short
message and the data they agree to share. The coach accepts (the collaboration starts with those
consents) or declines. Invite codes, links and QR codes keep working for a coach's own clients.

The public card never shows the email or the street address: the address is part of the card
only once the two work together (views.coach_card).
"""

from datetime import timedelta

from django.db import IntegrityError, transaction
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Q
from django.db.models.functions import Lower
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from core.views import require_object_body
from notifications.push import notify

from .models import CoachConnection, CoachProfile, ConnectionRequest
from .location import distance_expression, nearby_params
from .views import active_connections, client_only, coach_card, coach_only, connection_summary, display_name, photo_version

MAX_LISTED = 200
# The coach's waiting requests come a page at a time (all of them can be reached).
REQUESTS_PAGE = 30
# Requests an athlete may send in a day (a declined or cancelled one counts too).
MAX_DAILY_REQUESTS = 5
# A decided request stays on the athlete's screen this long (accepted / declined).
RECENT_DAYS = 14


def listed_coaches():
    """Coaches who answered the starting questions and chose to be listed."""
    return User.objects.filter(
        is_active=True, profile__is_coach=True,
        coach_profile__listed=True, coach_profile__completed_at__isnull=False,
    )


def directory_card(user):
    """The public card: as a client sees it before connecting, without the street address."""
    card = coach_card(user)
    card.pop('address', None)
    profile = user.coach_profile
    card['accepting_clients'] = profile.accepting_clients
    # Only a separately chosen approximate public venue; never the private street address.
    if (profile.work_mode in (CoachProfile.WorkMode.IN_PERSON, CoachProfile.WorkMode.BOTH)
            and profile.public_latitude is not None and profile.public_longitude is not None):
        card['location'] = {'lat': profile.public_latitude, 'lon': profile.public_longitude}
    else:
        card['location'] = None
    if hasattr(user, 'distance_km'):
        card['distance_km'] = round(user.distance_km, 2)
    return card


def request_summary(item):
    return {
        'id': str(item.id), 'status': item.status, 'message': item.message,
        'created_at': item.created_at, 'responded_at': item.responded_at,
        'share_measurements': item.share_measurements, 'share_nutrition': item.share_nutrition,
        'share_readiness': item.share_readiness, 'coach_sets_nutrition': item.coach_sets_nutrition,
        'coach': {'id': str(item.coach_id), 'name': display_name(item.coach), 'photo': photo_version(item.coach)},
        'client': {'id': str(item.client_id), 'name': display_name(item.client)},
    }


def pending_request(client):
    return ConnectionRequest.objects.select_related('coach__profile', 'client__profile').filter(
        client=client, status=ConnectionRequest.Status.PENDING,
    ).first()


class DirectoryView(APIView):
    """Listed coaches, those taking new clients first. Filters: city, mode, specialty, q (name)."""

    def get(self, request):
        params = request.query_params
        coaches = listed_coaches().exclude(pk=request.user.pk).select_related('profile', 'coach_profile')
        if city := params.get('city', '').strip():
            coaches = coaches.filter(coach_profile__city__iexact=city)
        mode = params.get('mode', '')
        if mode == 'online':
            coaches = coaches.filter(coach_profile__work_mode__in=[CoachProfile.WorkMode.ONLINE, CoachProfile.WorkMode.BOTH])
        elif mode == 'in_person':
            coaches = coaches.filter(coach_profile__work_mode__in=[CoachProfile.WorkMode.IN_PERSON, CoachProfile.WorkMode.BOTH])
        if (specialty := params.get('specialty', '')) in CoachProfile.SPECIALTIES:
            coaches = coaches.filter(coach_profile__specialties__contains=[specialty])
        if q := params.get('q', '').strip()[:60]:
            coaches = coaches.filter(profile__display_name__icontains=q)
        nearby = nearby_params(params)
        # Ordered in the database BEFORE the limit: past MAX_LISTED coaches, those taking clients
        # still come first and none of them is cut off in favour of one who is not.
        if nearby:
            lat, lon, radius = nearby
            coaches = coaches.filter(
                coach_profile__work_mode__in=[CoachProfile.WorkMode.IN_PERSON, CoachProfile.WorkMode.BOTH],
                coach_profile__public_latitude__isnull=False, coach_profile__public_longitude__isnull=False,
            ).annotate(distance_km=distance_expression(lat, lon)).filter(distance_km__lte=radius)
            ordered = coaches.order_by('distance_km', '-coach_profile__accepting_clients', Lower('profile__display_name'), 'pk')
            rows = [directory_card(c) for c in ordered[:MAX_LISTED]]
        else:
            ordered = coaches.order_by('-coach_profile__accepting_clients', Lower('profile__display_name'), 'pk')
            rows = sorted(
                (directory_card(c) for c in ordered[:MAX_LISTED]),
                key=lambda card: (not card['accepting_clients'], card['name'].casefold()),
            )
        cities = sorted(
            {c.strip() for c in listed_coaches().exclude(pk=request.user.pk).values_list('coach_profile__city', flat=True) if c and c.strip()},
            key=str.casefold,
        )
        return Response({'coaches': rows, 'cities': cities, 'specialties': list(CoachProfile.SPECIALTIES)})


class DirectoryCoachView(APIView):
    """One listed coach's public card, with what this athlete can do about it."""

    def get(self, request, coach_id):
        coach = listed_coaches().select_related('profile', 'coach_profile').filter(pk=coach_id).first()
        if coach is None:
            raise NotFound()
        own = ConnectionRequest.objects.select_related('coach__profile', 'client__profile').filter(
            client=request.user, coach=coach,
        ).first()
        connection = active_connections().filter(client=request.user).first()
        return Response({
            'coach': directory_card(coach),
            # This athlete's latest request to this coach, if any.
            'request': request_summary(own) if own else None,
            # Why a request is not possible right now, or null.
            'blocked': (
                'is_coach' if request.user.profile.is_coach
                else 'connected' if connection and connection.coach_id == coach.pk
                else 'has_coach' if connection
                else 'pending_elsewhere' if (p := pending_request(request.user)) and p.coach_id != coach.pk
                else 'not_accepting' if not coach.coach_profile.accepting_clients
                else None
            ),
        })


class RequestCreateSerializer(serializers.Serializer):
    coach_id = serializers.UUIDField()
    message = serializers.CharField(max_length=500, allow_blank=True, required=False, default='', trim_whitespace=True)
    share_measurements = serializers.BooleanField(default=False)
    share_nutrition = serializers.BooleanField(default=False)
    share_readiness = serializers.BooleanField(default=False)
    coach_sets_nutrition = serializers.BooleanField(default=False)


class RequestsView(APIView):
    """GET: the coach's waiting requests. POST: an athlete asks a listed coach."""

    def get(self, request):
        """Oldest first, a page at a time: `after` is the last request of the page before (its id)."""
        coach_only(request)
        rows = ConnectionRequest.objects.select_related('coach__profile', 'client__profile').filter(
            coach=request.user, status=ConnectionRequest.Status.PENDING,
        )
        if after := request.query_params.get('after'):
            # The cursor is any of this coach's requests, whatever its status now: one answered
            # between two pages still marks where the next page starts. An unknown one is refused
            # (never silently back to the first page).
            try:
                last = ConnectionRequest.objects.filter(coach=request.user, pk=after).values('created_at', 'id').first()
            except (ValueError, DjangoValidationError):
                last = None
            if last is None:
                raise ValidationError({'after': _('Invalid ID.')})
            rows = rows.filter(Q(created_at__gt=last['created_at']) | Q(created_at=last['created_at'], id__gt=last['id']))
        page = list(rows.order_by('created_at', 'id')[:REQUESTS_PAGE + 1])
        more = len(page) > REQUESTS_PAGE
        page = page[:REQUESTS_PAGE]
        return Response({
            'results': [request_summary(r) for r in page],
            'next': str(page[-1].id) if more else None,
            'count': rows.count() if not after else None,
        })

    def post(self, request):
        client_only(request)
        serializer = RequestCreateSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        coach = listed_coaches().select_related('profile', 'coach_profile').filter(pk=data['coach_id']).first()
        if coach is None:
            raise ValidationError({'coach_id': _('This coach is not in the list.')})
        with transaction.atomic():
            # One request of this athlete at a time: the checks below cannot be passed twice at once.
            User.objects.select_for_update().filter(pk=request.user.pk).first()
            waiting = pending_request(request.user)
            if waiting is not None and waiting.coach_id == coach.pk:
                # A repeated send (lost response): the request is already there.
                return Response(request_summary(waiting), status=status.HTTP_200_OK)
            if active_connections().filter(client=request.user).exists():
                raise ValidationError({'detail': _('End the collaboration with your current coach before asking another one.')})
            if waiting is not None:
                raise ValidationError({'detail': _('You already have a request waiting. Cancel it to ask another coach.')})
            if not coach.coach_profile.accepting_clients:
                raise ValidationError({'detail': _('This coach is not taking new clients right now.')})
            since = timezone.now() - timedelta(days=1)
            if ConnectionRequest.objects.filter(client=request.user, created_at__gte=since).count() >= MAX_DAILY_REQUESTS:
                raise ValidationError({'detail': _('You have sent many requests today. Try again tomorrow.')})
            item = ConnectionRequest.objects.create(
                coach=coach, client=request.user, message=data['message'],
                share_measurements=data['share_measurements'], share_nutrition=data['share_nutrition'],
                share_readiness=data['share_readiness'], coach_sets_nutrition=data['coach_sets_nutrition'],
            )
            notify(coach, title=_('New request'), body=_('%(name)s would like to train with you.') % {'name': display_name(request.user)},
                   url='/trener', tag=f'request-{item.id}')
        return Response(request_summary(item), status=status.HTTP_201_CREATED)


class MyRequestsView(APIView):
    """The athlete's waiting request and the ones decided lately (to see the answer)."""

    def get(self, request):
        since = timezone.now() - timedelta(days=RECENT_DAYS)
        rows = ConnectionRequest.objects.select_related('coach__profile', 'client__profile').filter(
            Q(status=ConnectionRequest.Status.PENDING) | Q(responded_at__gte=since), client=request.user,
        ).exclude(status=ConnectionRequest.Status.CANCELLED)
        return Response([request_summary(r) for r in rows.order_by('-created_at')[:5]])


def locked_request(request, pk, **extra):
    item = ConnectionRequest.objects.select_for_update(of=('self',)).select_related('coach__profile', 'client__profile').filter(
        pk=pk, status=ConnectionRequest.Status.PENDING, **extra,
    ).first()
    if item is None:
        raise NotFound()
    return item


class RequestCancelView(APIView):
    @transaction.atomic
    def post(self, request, pk):
        item = locked_request(request, pk, client=request.user)
        item.status = ConnectionRequest.Status.CANCELLED
        item.responded_at = timezone.now()
        item.save(update_fields=['status', 'responded_at', 'updated_at'])
        return Response(request_summary(item))


class RequestAcceptView(APIView):
    """The coach accepts: the collaboration starts with the consents the athlete chose."""

    def post(self, request, pk):
        coach_only(request)
        with transaction.atomic():
            item = locked_request(request, pk, coach=request.user)
            now = timezone.now()
            if active_connections().filter(client=item.client).exists():
                # Connected meanwhile (e.g. with an invite code): this request is void.
                item.status = ConnectionRequest.Status.CANCELLED
                item.responded_at = now
                item.save(update_fields=['status', 'responded_at', 'updated_at'])
                return Response({'detail': _('This athlete already has a coach.'), 'request': request_summary(item)},
                                status=status.HTTP_409_CONFLICT)
            try:
                with transaction.atomic():
                    connection = CoachConnection.objects.create(
                        coach=request.user, client=item.client,
                        share_measurements=item.share_measurements, share_nutrition=item.share_nutrition,
                        share_readiness=item.share_readiness, coach_sets_nutrition=item.coach_sets_nutrition,
                    )
            except IntegrityError:
                # The one-active-collaboration constraint: another acceptance won the race.
                raise ValidationError({'detail': _('This athlete already has a coach.')}) from None
            item.status = ConnectionRequest.Status.ACCEPTED
            item.responded_at = now
            item.connection = connection
            item.save(update_fields=['status', 'responded_at', 'connection', 'updated_at'])
            notify(item.client, title=display_name(request.user), body=_('Accepted your request. You can now train together.'),
                   url='/trener', tag=f'request-{item.id}')
        return Response({'request': request_summary(item), 'connection': connection_summary(connection)})


class RequestDeclineView(APIView):
    @transaction.atomic
    def post(self, request, pk):
        coach_only(request)
        item = locked_request(request, pk, coach=request.user)
        item.status = ConnectionRequest.Status.DECLINED
        item.responded_at = timezone.now()
        item.save(update_fields=['status', 'responded_at', 'updated_at'])
        notify(item.client, title=display_name(request.user), body=_('Cannot take your request right now.'),
               url='/trener', tag=f'request-{item.id}')
        return Response(request_summary(item))
