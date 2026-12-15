"""Finding a coach: the directory of coaches who list themselves, and connection requests.

An athlete browses listed coaches, opens one's public card and sends a request with a short
message and the data they agree to share. The coach accepts (the collaboration starts with those
consents) or declines. Invite codes, links and QR codes keep working for a coach's own clients.

The public card never shows the email or the street address: the address is part of the card
only once the two work together (views.coach_card).
"""

from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Avg, Case, Count, Exists, F, FloatField, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Lower
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from core.views import require_object_body
from notifications.push import notify

from . import stats
from .models import CoachConnection, CoachProfile, CoachReview, CoachService, CoachStat, ConnectionRequest, FavoriteCoach
from .location import distance_expression, map_area, nearby_params
from .services import pricing_summary, public_services, service_summary, visible_services_prefetch
from .views import (
    SHARING_FIELDS, active_connections, client_only, coach_card, coach_only, connection_summary, display_name,
    photo_version, start_collaboration, with_photo_versions,
)

MAX_LISTED = 200
# The coach's waiting requests come a page at a time (all of them can be reached).
REQUESTS_PAGE = 30
# Requests an athlete may send in a day (a declined or cancelled one counts too).
MAX_DAILY_REQUESTS = 5
# A decided request stays on the athlete's screen this long (accepted / declined).
RECENT_DAYS = 14
# Directory orders: recommended (taking clients, then best rated), nearest, best rated, and by the
# price that matches the price filter (cheapest or dearest first).
SORTS = ('recommended', 'distance', 'rating', 'price_asc', 'price_desc')
PRICE_SORTS = ('price_asc', 'price_desc')
# Reviews shown on a coach's public card, newest first.
REVIEWS_SHOWN = 50
IN_PERSON = [CoachProfile.WorkMode.IN_PERSON, CoachProfile.WorkMode.BOTH]
# A coach shown on the map: works in person and chose a public venue pin.
PINNED = Q(coach_profile__work_mode__in=IN_PERSON, coach_profile__public_latitude__isnull=False,
           coach_profile__public_longitude__isnull=False)


def listed_coaches():
    """Coaches who answered the starting questions and chose to be listed."""
    return User.objects.filter(
        is_active=True, profile__is_coach=True,
        coach_profile__listed=True, coach_profile__completed_at__isnull=False,
    )


VISIBLE_REVIEW = Q(coach_reviews__hidden_at__isnull=True)


def with_favorite(coaches, user):
    """Whether this user saved each coach (one EXISTS per row, no extra query)."""
    return coaches.annotate(is_favorite=Exists(FavoriteCoach.objects.filter(user=user, coach=OuterRef('pk'))))


def with_ratings(coaches):
    """Average and count of the coach's visible reviews (an admin-hidden review never counts)."""
    return coaches.annotate(rating_avg=Avg('coach_reviews__rating', filter=VISIBLE_REVIEW),
                            rating_count=Count('coach_reviews', filter=VISIBLE_REVIEW, distinct=True))


def rating_of(user):
    """Average stars (one decimal) and how many reviews; the average is null without reviews."""
    if hasattr(user, 'rating_avg'):
        average, count = user.rating_avg, user.rating_count
    else:
        agg = CoachReview.objects.filter(coach=user, hidden_at__isnull=True).aggregate(average=Avg('rating'), count=Count('id'))
        average, count = agg['average'], agg['count']
    return {'average': round(average, 1) if average is not None else None, 'count': count}


def directory_card(user, price_filter=None):
    """The public card: as a client sees it before connecting, without the street address."""
    card = coach_card(user)
    card.pop('address', None)
    profile = user.coach_profile
    card['accepting_clients'] = profile.accepting_clients
    card['availability'] = availability_of(profile)
    # Only a separately chosen approximate public venue; never the private street address.
    if (profile.work_mode in (CoachProfile.WorkMode.IN_PERSON, CoachProfile.WorkMode.BOTH)
            and profile.public_latitude is not None and profile.public_longitude is not None):
        card['location'] = {'lat': profile.public_latitude, 'lon': profile.public_longitude}
    else:
        card['location'] = None
    if getattr(user, 'distance_km', None) is not None and card['location'] is not None:
        card['distance_km'] = round(user.distance_km, 2)
    card['rating'] = rating_of(user)
    # The representative visible price with its category and unit, or null without a price list.
    card['pricing'] = pricing_summary(user)
    # Only for the athlete looking: whether he saved this coach (never who else did).
    if hasattr(user, 'is_favorite'):
        card['favorite'] = user.is_favorite
    if price_filter is not None:
        card['matched_price'] = matched_price(user, price_filter)
    return card


def availability_of(profile):
    """How open the coach is to new clients (informative: not a calendar of free slots)."""
    return {'status': profile.availability, 'open_spots': profile.open_spots, 'note': profile.availability_note}


class PriceFilter:
    """Which prices compare: one billing unit and one currency, optionally some categories.

    A session is never compared with a monthly plan, nor RSD with EUR (no conversion). The amount
    is the service's own (for a "from" price, its starting amount). Only visible services count."""

    def __init__(self, unit, currency, categories, low, high):
        self.unit, self.currency, self.categories, self.low, self.high = unit, currency, categories, low, high

    def services(self):
        rows = CoachService.objects.filter(
            coach=OuterRef('pk'), visible=True, price__isnull=False, billing_period=self.unit, currency=self.currency,
        )
        if self.categories:
            rows = rows.filter(category__in=self.categories)
        if self.low is not None:
            rows = rows.filter(price__gte=self.low)
        if self.high is not None:
            rows = rows.filter(price__lte=self.high)
        return rows

    def matches(self, service):
        return (service.price is not None and service.billing_period == self.unit and service.currency == self.currency
                and (not self.categories or service.category in self.categories)
                and (self.low is None or service.price >= self.low)
                and (self.high is None or service.price <= self.high))


def matched_price(user, price_filter):
    """The lowest price of this coach that the filter compares, as the card shows it."""
    candidates = [s for s in public_services(user) if price_filter.matches(s)]
    if not candidates:
        return None
    best = min(candidates, key=lambda s: (s.price, s.position, s.created_at))
    return {'category': best.category, 'amount': str(best.price), 'currency': best.currency,
            'billing_period': best.billing_period, 'sessions_count': best.sessions_count,
            'from': best.price_type == CoachService.PriceType.FROM or len(candidates) > 1}


def parse_amount(params, key):
    raw = params.get(key, '').strip()
    if not raw:
        return None
    try:
        value = Decimal(raw)
    except InvalidOperation:
        value = None
    if value is None or not value.is_finite() or not Decimal('0') <= value <= CoachService.MAX_PRICE:
        raise ValidationError({key: _('Enter a price between 0 and %(max)s.') % {'max': f'{CoachService.MAX_PRICE:,.0f}'}})
    return value


def price_filter_from(params, sort):
    """The price filter the query asks for, or None. Amounts and price sorting need a unit."""
    categories = [c for c in params.get('service', '').split(',') if c]
    if any(c not in CoachService.Category.values for c in categories) or len(categories) > len(CoachService.Category.values):
        raise ValidationError({'service': _('Unknown kind of service.')})
    unit = params.get('price_unit', '')
    low, high = parse_amount(params, 'price_min'), parse_amount(params, 'price_max')
    if not unit:
        if low is not None or high is not None or sort in PRICE_SORTS:
            raise ValidationError({'price_unit': _('Choose what the price is for (per session, monthly...).')})
        return None
    if unit not in CoachService.Billing.values:
        raise ValidationError({'price_unit': _('Unknown billing period.')})
    currency = params.get('currency', CoachService.Currency.RSD)
    if currency not in CoachService.Currency.values:
        raise ValidationError({'currency': _('Unknown currency.')})
    if low is not None and high is not None and low > high:
        raise ValidationError({'price_max': _('The highest price is below the lowest.')})
    return PriceFilter(unit, currency, categories, low, high)


def truthy(params, key):
    return params.get(key, '').lower() in ('1', 'true')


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
    """Listed coaches. Filters: city, mode, specialty, q (name), bbox (the visible map area).

    `lat`/`lon` give each pinned coach a distance (and `radius_km`, sent by older apps, keeps only
    those within it). `sort`: recommended (default: taking clients first, then best rated), distance
    (nearest first, needs lat/lon; the default when a radius is sent) or rating (best rated first).
    """

    def get(self, request):
        params = request.query_params
        coaches = with_ratings(listed_coaches().exclude(pk=request.user.pk).select_related('profile', 'coach_profile'))
        # Each card's prices and picture come with the list: no query per coach.
        coaches = with_photo_versions(with_favorite(coaches, request.user)).prefetch_related(visible_services_prefetch())
        if city := params.get('city', '').strip():
            coaches = coaches.filter(coach_profile__city__iexact=city)
        mode = params.get('mode', '')
        if mode == 'online':
            coaches = coaches.filter(coach_profile__work_mode__in=[CoachProfile.WorkMode.ONLINE, CoachProfile.WorkMode.BOTH])
        elif mode == 'in_person':
            coaches = coaches.filter(coach_profile__work_mode__in=IN_PERSON)
        if (specialty := params.get('specialty', '')) in CoachProfile.SPECIALTIES:
            coaches = coaches.filter(coach_profile__specialties__contains=[specialty])
        if q := params.get('q', '').strip()[:60]:
            coaches = coaches.filter(profile__display_name__icontains=q)
        sort = params.get('sort', '')
        if sort and sort not in SORTS:
            raise ValidationError({'sort': _('Unknown sort order.')})
        # Services, prices and the rest: all in the database, before the limit below.
        price_filter = price_filter_from(params, sort)
        visible_services = CoachService.objects.filter(coach=OuterRef('pk'), visible=True)
        # A kind of service: the coach offers (and shows) at least one of the chosen kinds.
        if categories := [c for c in params.get('service', '').split(',') if c]:
            coaches = coaches.filter(Exists(visible_services.filter(category__in=categories)))
        if price_filter is not None:
            matching = price_filter.services()
            coaches = coaches.annotate(matched_amount=Subquery(matching.order_by('price').values('price')[:1]))
            if price_filter.low is not None or price_filter.high is not None:
                coaches = coaches.filter(Exists(matching))
        if truthy(params, 'free_consultation'):
            coaches = coaches.filter(Exists(visible_services.filter(free_consultation=True)))
        if truthy(params, 'accepting'):
            coaches = coaches.filter(coach_profile__accepting_clients=True)
        if truthy(params, 'favorites'):
            coaches = coaches.filter(is_favorite=True)
        if (area := map_area(params)) is not None:
            coaches = coaches.filter(PINNED & area)
        nearby = nearby_params(params)
        if nearby:
            lat, lon, radius = nearby
            coaches = coaches.annotate(distance_km=Case(
                When(PINNED, then=distance_expression(lat, lon)), default=Value(None), output_field=FloatField(),
            ))
            if radius is not None:
                coaches = coaches.filter(PINNED, distance_km__lte=radius)
        if not sort:
            sort = 'distance' if nearby and nearby[2] is not None else 'recommended'
        if sort == 'distance' and not nearby:
            raise ValidationError({'sort': _('Sorting by distance needs a location.')})
        # Ordered in the database BEFORE the limit: past MAX_LISTED coaches, the first ones of the
        # chosen order are never cut off in favour of others.
        name = (Lower('profile__display_name'), 'pk')
        rated = (F('rating_avg').desc(nulls_last=True), '-rating_count')
        order = {
            'distance': (F('distance_km').asc(nulls_last=True), '-coach_profile__accepting_clients', *rated, *name),
            'rating': (*rated, '-coach_profile__accepting_clients', *name),
            'recommended': ('-coach_profile__accepting_clients', *rated, *name),
            # Coaches without a price the filter compares come last, never as "free".
            'price_asc': (F('matched_amount').asc(nulls_last=True), *rated, *name),
            'price_desc': (F('matched_amount').desc(nulls_last=True), *rated, *name),
        }[sort]
        page = list(coaches.order_by(*order)[:MAX_LISTED + 1])
        rows = [directory_card(c, price_filter) for c in page[:MAX_LISTED]]
        if sort == 'recommended':
            # Same order, with names compared the way people read them (case and accents).
            rows.sort(key=lambda card: (not card['accepting_clients'], card['rating']['average'] is None,
                                        -(card['rating']['average'] or 0), -card['rating']['count'], card['name'].casefold()))
        cities = sorted(
            {c.strip() for c in listed_coaches().exclude(pk=request.user.pk).values_list('coach_profile__city', flat=True) if c and c.strip()},
            key=str.casefold,
        )
        return Response({'coaches': rows, 'cities': cities, 'specialties': list(CoachProfile.SPECIALTIES),
                         'services': list(CoachService.Category.values), 'price_units': list(CoachService.Billing.values),
                         'currencies': list(CoachService.Currency.values),
                         # More coaches matched than are shown: zoom the map in or filter.
                         'truncated': len(page) > MAX_LISTED, 'sorts': list(SORTS)})


class DirectoryCoachView(APIView):
    """One listed coach's public card, with what this athlete can do about it."""

    def get(self, request, coach_id):
        from .transformations import coach_results  # it builds on this module

        coach = with_favorite(with_ratings(listed_coaches().select_related('profile', 'coach_profile')), request.user).prefetch_related(
            visible_services_prefetch(),
        ).filter(pk=coach_id).first()
        if coach is None:
            raise NotFound()
        # One view a day per person, by where they came from ("resume": back after logging in,
        # already counted when the link was opened).
        if request.query_params.get('src') != 'resume':
            stats.record(coach.pk, CoachStat.Kind.VIEW, stats.source_of(request), request)
        own = ConnectionRequest.objects.select_related('coach__profile', 'client__profile').filter(
            client=request.user, coach=coach,
        ).first()
        connection = active_connections().filter(client=request.user).first()
        return Response({
            'coach': directory_card(coach),
            # The visible price list, in the coach's order (informative: no payment or booking).
            'services': [service_summary(s) for s in public_services(coach)],
            # Results his clients chose to share (pictures: signed-in users only, as here).
            'results': coach_results(coach, signed_in=True),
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


def first_name(user):
    """Reviews name their author by first name only."""
    # Never fall back to the account email (display_name() does so elsewhere).
    name = (user.profile.display_name.strip().split() or [''])[0]
    return '' if '@' in name else name


def review_status(user, coach):
    """(may rate now, date from which they may): a confirmed collaboration of at least
    REVIEW_AFTER_DAYS, counted from when it was accepted. Active or ended; never the coach himself."""
    if user.pk == coach.pk:
        return False, None
    need = timedelta(days=CoachReview.REVIEW_AFTER_DAYS)
    soonest = None
    for connection in CoachConnection.objects.filter(coach=coach, client=user).only('created_at', 'ended_at'):
        if connection.ended_at is not None:
            if connection.ended_at - connection.created_at >= need:
                return True, None
            continue
        ready = connection.created_at + need
        if ready <= timezone.now():
            return True, None
        soonest = ready if soonest is None or ready < soonest else soonest
    return False, soonest


def review_summary(review, user):
    return {
        'id': str(review.id), 'rating': review.rating, 'text': review.text, 'author': first_name(review.author),
        'created_at': review.created_at, 'updated_at': review.updated_at, 'mine': review.author_id == user.pk,
        # Every review comes from a confirmed collaboration of at least REVIEW_AFTER_DAYS.
        'verified': True,
        'reply': review.reply, 'replied_at': review.replied_at,
        # Only the author learns that an admin hid their review.
        **({'hidden': review.hidden_at is not None} if review.author_id == user.pk else {}),
    }


def reviews_page(coach, user):
    rows = list(CoachReview.objects.filter(coach=coach, hidden_at__isnull=True).select_related('author__profile')[:REVIEWS_SHOWN])
    mine = CoachReview.objects.filter(coach=coach, author=user).select_related('author__profile').first()
    allowed, available_from = review_status(user, coach)
    return {
        **rating_of(coach),
        'reviews': [review_summary(r, user) for r in rows],
        'mine': review_summary(mine, user) if mine else None,
        'can_review': allowed,
        # While a collaboration is younger than REVIEW_AFTER_DAYS: when rating becomes possible.
        'review_available_from': available_from,
        'review_after_days': CoachReview.REVIEW_AFTER_DAYS,
    }


def listed_coach(coach_id):
    coach = listed_coaches().select_related('profile').filter(pk=coach_id).first()
    if coach is None:
        raise NotFound()
    return coach


class ReviewSerializer(serializers.Serializer):
    rating = serializers.IntegerField(min_value=1, max_value=5)
    text = serializers.CharField(max_length=500, allow_blank=True, required=False, default='', trim_whitespace=True)


def private_review_page(coach_id, user):
    """Only the author's own review for an unlisted coach; never expose other reviews."""
    mine = CoachReview.objects.filter(coach_id=coach_id, author=user).select_related('author__profile').first()
    return {
        'average': None, 'count': 0, 'reviews': [],
        'mine': review_summary(mine, user) if mine else None,
        'can_review': False, 'review_available_from': None,
        'review_after_days': CoachReview.REVIEW_AFTER_DAYS,
    }


class CoachReviewsView(APIView):
    """A listed coach's rating and reviews (newest first), this athlete's own and whether they may rate."""

    def get(self, request, coach_id):
        coach = listed_coaches().select_related('profile').filter(pk=coach_id).first()
        if coach is not None:
            return Response(reviews_page(coach, request.user))
        private = private_review_page(coach_id, request.user)
        if private['mine'] is None:
            raise NotFound()
        return Response(private)


class MyCoachReviewView(APIView):
    """The athlete's own review of a coach. PUT: rate (again: replaces it). DELETE: remove it.
    Nobody else can change or delete it, the coach included."""

    def put(self, request, coach_id):
        coach = listed_coach(coach_id)
        allowed, available_from = review_status(request.user, coach)
        if not allowed:
            if available_from is not None:
                raise PermissionDenied(_('You can rate the coach after %(days)d days of working together.')
                                       % {'days': CoachReview.REVIEW_AFTER_DAYS})
            raise PermissionDenied(_('You can rate only a coach you have worked with.'))
        serializer = ReviewSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        values = {'rating': serializer.validated_data['rating'], 'text': serializer.validated_data['text']}
        try:
            with transaction.atomic():
                CoachReview.objects.update_or_create(coach=coach, author=request.user, defaults=values)
        except IntegrityError:
            # Two saves at once: the other one created it, this one updates it.
            CoachReview.objects.filter(coach=coach, author=request.user).update(**values, updated_at=timezone.now())
        return Response(reviews_page(coach, request.user))

    def delete(self, request, coach_id):
        # Deleting your own review must not depend on the coach's directory visibility.
        CoachReview.objects.filter(coach_id=coach_id, author=request.user).delete()
        coach = listed_coaches().select_related('profile').filter(pk=coach_id).first()
        if coach is None:
            return Response(private_review_page(coach_id, request.user))
        return Response(reviews_page(coach, request.user))


def received_review(review):
    """A review as its coach sees it: with the answer, the report and whether an admin hid it."""
    return {
        'id': str(review.id), 'rating': review.rating, 'text': review.text, 'author': first_name(review.author),
        'created_at': review.created_at, 'updated_at': review.updated_at,
        'reply': review.reply, 'replied_at': review.replied_at,
        'reported_at': review.reported_at, 'report_reason': review.report_reason, 'hidden': review.hidden_at is not None,
    }


def own_review(request, pk):
    coach_only(request)
    review = CoachReview.objects.select_related('author__profile').filter(pk=pk, coach=request.user).first()
    if review is None:
        raise NotFound()
    return review


class ReceivedReviewsView(APIView):
    """The coach's reviews (hidden ones too, marked), newest first."""

    def get(self, request):
        coach_only(request)
        rows = CoachReview.objects.filter(coach=request.user).select_related('author__profile')[:REVIEWS_SHOWN]
        return Response({**rating_of(request.user), 'reviews': [received_review(r) for r in rows]})


class ReplySerializer(serializers.Serializer):
    reply = serializers.CharField(max_length=500, trim_whitespace=True)


class ReviewReplyView(APIView):
    """PUT: the coach's public answer to a review (again: replaces it). DELETE: removes the answer."""

    def put(self, request, pk):
        review = own_review(request, pk)
        serializer = ReplySerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        CoachReview.objects.filter(pk=review.pk).update(reply=serializer.validated_data['reply'], replied_at=timezone.now())
        review.refresh_from_db()
        return Response(received_review(review))

    def delete(self, request, pk):
        review = own_review(request, pk)
        CoachReview.objects.filter(pk=review.pk).update(reply='', replied_at=None)
        review.refresh_from_db()
        return Response(received_review(review))


class ReportSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=300, trim_whitespace=True)


class ReviewReportView(APIView):
    """The coach reports a review as inappropriate. It stays visible until an admin decides."""

    def post(self, request, pk):
        review = own_review(request, pk)
        serializer = ReportSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        CoachReview.objects.filter(pk=review.pk).update(
            reported_at=review.reported_at or timezone.now(), report_reason=serializer.validated_data['reason'],
        )
        review.refresh_from_db()
        return Response(received_review(review))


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
            stats.record(coach.pk, CoachStat.Kind.REQUEST)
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
        notify(item.coach, title=display_name(request.user), body=_('Withdrew the request to train with you.'),
               url='/trener', tag=f'request-{item.id}')
        return Response(request_summary(item))


class RequestAcceptView(APIView):
    """The coach accepts: the collaboration starts with the consents the athlete chose."""

    def post(self, request, pk):
        coach_only(request)
        with transaction.atomic():
            # Match the invitation flow's client-first lock order: otherwise an invite
            # can hold a connection insert while this path holds the pending request.
            client_id = ConnectionRequest.objects.filter(
                pk=pk, coach=request.user, status=ConnectionRequest.Status.PENDING,
            ).values_list('client_id', flat=True).first()
            if client_id is None:
                raise NotFound()
            User.objects.select_for_update(no_key=True).get(pk=client_id)
            item = locked_request(request, pk, coach=request.user)
            now = timezone.now()
            if active_connections().filter(client=item.client).exists():
                # Connected meanwhile (e.g. with an invite code): this request is void.
                item.status = ConnectionRequest.Status.CANCELLED
                item.responded_at = now
                item.save(update_fields=['status', 'responded_at', 'updated_at'])
                return Response({'detail': _('This athlete already has a coach.'), 'request': request_summary(item)},
                                status=status.HTTP_409_CONFLICT)
            # The one-active-collaboration constraint stops a concurrent acceptance or invitation.
            connection = start_collaboration(request.user, item.client, {
                field: getattr(item, field) for field in SHARING_FIELDS
            }, taken=_('This athlete already has a coach.'))
            item.status = ConnectionRequest.Status.ACCEPTED
            item.responded_at = now
            item.connection = connection
            item.save(update_fields=['status', 'responded_at', 'connection', 'updated_at'])
            stats.record(request.user.pk, CoachStat.Kind.ACCEPTED)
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
