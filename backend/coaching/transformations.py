"""Client results on a coach's profile, shared only with the client's consent.

Client:  GET/PUT/DELETE /api/coach/transformation/?coach=<id>
Coach:   GET /api/coach/transformations/, PATCH /api/coach/transformations/<id>/ {featured}
Viewers: the featured results come with the coach's profile (directory and public); pictures
         through /api/coach/transformations/<id>/photo/<before|after>/, signed-in users only.

The numbers always come from the client's own measurements, taken here (never sent by the app).
A client may share only after a confirmed collaboration of at least 14 days (as for reviews).
"""

import uuid
from decimal import Decimal

from django.db import transaction
from django.utils.translation import gettext as _
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from progress.models import Measurement, ProgressPhoto
from progress.photos import MAX_PHOTOS

from .directory import first_name, listed_coaches, review_status
from .models import CoachConnection, Transformation
from .views import image_response

UNITS = {'weight': 'kg', 'waist': 'cm'}
MIN_SUMMARY = 5


def collaboration_start(client, coach):
    started = CoachConnection.objects.filter(client=client, coach=coach).order_by('created_at').values_list('created_at', flat=True).first()
    return started.date() if started else None


def measurement_span(client, kind, since):
    """(start, end) measurements: the last on or before `since` (else the first after it) and the
    latest, at least MIN_DAYS apart; or None."""
    mine = Measurement.objects.filter(user=client, kind=kind)
    start = mine.filter(measured_on__lte=since).order_by('-measured_on', '-created_at').first() \
        or mine.filter(measured_on__gt=since).order_by('measured_on', 'created_at').first()
    end = mine.order_by('-measured_on', '-created_at').first()
    if start is None or end is None or (end.measured_on - start.measured_on).days < Transformation.MIN_DAYS:
        return None
    return start, end


def change_text(start: Decimal, end: Decimal) -> str:
    return str((end - start).quantize(Decimal('0.1')))


def result_summary(item: Transformation, *, photos: bool) -> dict:
    """As others see it: the change, how long, the first name only if allowed, pictures only for
    signed-in viewers and only when both were shared."""
    # Never the client's actual weight or waist: only the change (the client and coach get the
    # values through consent_view).
    return {
        'id': str(item.id), 'kind': item.kind, 'unit': UNITS[item.kind],
        'change': change_text(item.start_value, item.end_value),
        'weeks': item.weeks,
        'name': (first_name(item.client) or None) if item.show_name else None,
        'photos': photos and item.has_photos,
        # Changes whenever the client changes the result, so apps fetch the new pictures.
        'version': int(item.updated_at.timestamp()),
    }


def coach_results(coach, *, signed_in: bool) -> dict:
    """The featured results and, with enough consents, the average weight change."""
    featured = Transformation.objects.filter(coach=coach, featured=True).select_related('client__profile')[:Transformation.MAX_FEATURED]
    weights = list(Transformation.objects.filter(coach=coach, kind='weight').values_list('start_value', 'end_value', 'start_date', 'end_date'))
    summary = None
    if len(weights) >= MIN_SUMMARY:
        change = sum((end - start for start, end, _, _ in weights), Decimal(0)) / len(weights)
        weeks = sum(max(1, round((e - s).days / 7)) for _, _, s, e in weights) / len(weights)
        summary = {'count': len(weights), 'change': str(change.quantize(Decimal('0.1'))), 'unit': 'kg', 'weeks': round(weeks)}
    return {'items': [result_summary(t, photos=signed_in) for t in featured], 'summary': summary}


class ConsentSerializer(serializers.Serializer):
    coach = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=Transformation.KINDS)
    show_name = serializers.BooleanField(default=False)
    before_photo = serializers.UUIDField(required=False, allow_null=True, default=None)
    after_photo = serializers.UUIDField(required=False, allow_null=True, default=None)


def coach_id_of(value):
    try:
        return uuid.UUID(str(value))
    except ValueError:
        raise NotFound() from None


def eligible_coach(request, coach_id):
    """The coach this client worked with for at least 14 days (confirmed), or 404/403."""
    coach = listed_coaches().filter(pk=coach_id_of(coach_id)).first()
    if coach is None or coach.pk == request.user.pk:
        raise NotFound()
    allowed, _soonest = review_status(request.user, coach)
    if not allowed:
        raise PermissionDenied(_('You can share your results after at least 14 days of working together.'))
    return coach


def own_photo(request, photo_id):
    if photo_id is None:
        return None
    photo = ProgressPhoto.objects.filter(pk=photo_id, user=request.user).first()
    if photo is None:
        raise ValidationError({'photo': _('This picture is not available.')})
    return photo


def consent_view(item: Transformation | None) -> dict | None:
    if item is None:
        return None
    return {
        **result_summary(item, photos=True), 'show_name': item.show_name, 'featured': item.featured,
        'start_value': str(item.start_value), 'end_value': str(item.end_value),
        'start_date': item.start_date, 'end_date': item.end_date,
        'before_photo': str(item.before_photo_id) if item.before_photo_id else None,
        'after_photo': str(item.after_photo_id) if item.after_photo_id else None,
    }


class ClientTransformationView(APIView):
    """The client's consent for one coach: preview, give or change it, withdraw it."""

    def get(self, request):
        coach_id = coach_id_of(request.query_params.get('coach'))
        # An existing consent can always be seen and withdrawn, also when the coach left the
        # directory or the collaboration ended; only new sharing needs an eligible coach.
        consent = Transformation.objects.filter(client=request.user, coach_id=coach_id).select_related('client__profile').first()
        try:
            coach = eligible_coach(request, coach_id)
        except (PermissionDenied, NotFound):
            if consent is None and not CoachConnection.objects.filter(client=request.user, coach_id=coach_id).exists():
                raise NotFound() from None
            return Response({'eligible': False, 'options': [], 'consent': consent_view(consent), 'photos': []})
        since = collaboration_start(request.user, coach)
        options = []
        for kind in Transformation.KINDS:
            span = measurement_span(request.user, kind, since)
            if span:
                start, end = span
                options.append({'kind': kind, 'unit': UNITS[kind], 'start_value': str(start.value), 'end_value': str(end.value),
                                'start_date': start.measured_on, 'end_date': end.measured_on, 'change': change_text(start.value, end.value)})
        # Every picture the app keeps (MAX_PHOTOS), so the oldest "before" ones stay choosable.
        photos = ProgressPhoto.objects.filter(user=request.user).values('id', 'taken_on', 'pose')[:MAX_PHOTOS]
        return Response({
            'eligible': True, 'options': options, 'consent': consent_view(consent),
            'photos': [{'id': str(p['id']), 'taken_on': p['taken_on'], 'pose': p['pose']} for p in photos],
        })

    def put(self, request):
        body = ConsentSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        coach = eligible_coach(request, data['coach'])
        span = measurement_span(request.user, data['kind'], collaboration_start(request.user, coach))
        if span is None:
            raise ValidationError({'kind': _('There are not enough measurements yet (two, at least 14 days apart).')})
        before, after = own_photo(request, data['before_photo']), own_photo(request, data['after_photo'])
        if (before is None) != (after is None):
            raise ValidationError({'photo': _('Choose both a before and an after picture, or neither.')})
        if before and after and before.taken_on > after.taken_on:
            raise ValidationError({'photo': _('The before picture must be the older one.')})
        start, end = span
        values = {'kind': data['kind'], 'start_value': start.value, 'end_value': end.value, 'start_date': start.measured_on,
                  'end_date': end.measured_on, 'show_name': data['show_name'], 'before_photo': before, 'after_photo': after}
        with transaction.atomic():
            item, created = Transformation.objects.select_for_update().get_or_create(client=request.user, coach=coach, defaults=values)
            if not created:
                for field, value in values.items():
                    setattr(item, field, value)
                item.save()
        return Response(consent_view(item), status=201 if created else 200)

    def delete(self, request):
        # Always possible, also after the collaboration ended or the coach left the directory.
        Transformation.objects.filter(client=request.user, coach_id=coach_id_of(request.query_params.get('coach'))).delete()
        return Response(status=204)


class FeatureSerializer(serializers.Serializer):
    featured = serializers.BooleanField()


class CoachTransformationsView(APIView):
    def get(self, request):
        if not request.user.profile.is_coach:
            raise PermissionDenied()
        items = Transformation.objects.filter(coach=request.user).select_related('client__profile')
        # First name only, as everywhere else on results (never an email in place of a name).
        return Response({'items': [{**consent_view(t), 'client': first_name(t.client) or None} for t in items],
                         'max_featured': Transformation.MAX_FEATURED})


class CoachTransformationView(APIView):
    def patch(self, request, pk):
        body = FeatureSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        with transaction.atomic():
            item = Transformation.objects.select_for_update().filter(pk=pk, coach=request.user).first()
            if item is None:
                raise NotFound()
            if body.validated_data['featured'] and not item.featured and \
                    Transformation.objects.filter(coach=request.user, featured=True).count() >= Transformation.MAX_FEATURED:
                raise ValidationError({'featured': _('At most %(count)d results on your profile.') % {'count': Transformation.MAX_FEATURED}})
            item.featured = body.validated_data['featured']
            item.save(update_fields=['featured', 'updated_at'])
        return Response({'id': str(item.id), 'featured': item.featured})


class TransformationPhotoView(APIView):
    """A before or after picture: for signed-in users while the result is featured on a listed
    coach's profile; the client and the coach may always see their own."""

    def get(self, request, pk, which):
        if which not in ('before', 'after'):
            raise NotFound()
        item = Transformation.objects.filter(pk=pk).select_related('before_photo', 'after_photo').first()
        if item is None or not item.has_photos:
            raise NotFound()
        public = item.featured and listed_coaches().filter(pk=item.coach_id).exists()
        if not (public or request.user.pk in (item.client_id, item.coach_id)):
            raise NotFound()
        photo = item.before_photo if which == 'before' else item.after_photo
        return image_response(photo.data)
