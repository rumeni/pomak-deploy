"""A listed coach's public profile, readable without an account, and coach comparison.

The public profile shows what the directory card shows (name, picture, bio, experience,
specialties, self-reported qualifications, work mode, city and the public venue pin, rating and
reviews, the visible price list and availability). Never the email, the street address, clients
or anything private. A coach who is not listed (or stops being listed) is a 404 at once: nothing
is cached.

Opening a profile link never starts a collaboration: asking a coach still needs an account and an
explicit request (POST /api/coach/requests/).
"""

import uuid

from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from django.utils.html import escape
from django.utils.translation import gettext as _
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.throttles import DatabaseAuthThrottle

from .directory import directory_card, listed_coaches, with_favorite, with_ratings
from .location import distance_expression, nearby_params
from . import stats
from .models import CoachPhoto, CoachReview, CoachStat
from .services import public_services, service_summary, visible_services_prefetch
from .transformations import coach_results
from .views import image_response, with_photo_versions

PUBLIC_REVIEWS = 10
MAX_COMPARED = 3
NO_STORE = {'Cache-Control': 'no-store'}
# Per address and minute: plenty for people (and link previews), little for scraping.
PUBLIC_PER_MINUTE = 60


class PublicProfileThrottle(DatabaseAuthThrottle):
    """The auth throttle's shared PostgreSQL buckets (an in-memory count would be per serverless
    instance), under their own key, for every request; old buckets go with the daily cleanup."""

    def allow_request(self, request, view):
        return self.consume_limit('public-profile', self.get_ident(request), PUBLIC_PER_MINUTE, timezone.now())


def public_coach(coach_id):
    coach = with_photo_versions(with_ratings(listed_coaches().select_related('profile', 'coach_profile'))).prefetch_related(
        visible_services_prefetch(),
    ).filter(pk=coach_id).first()
    if coach is None:
        raise NotFound()
    return coach


def public_card(coach):
    card = directory_card(coach)
    for private in ('favorite', 'distance_km', 'address'):
        card.pop(private, None)
    # display_name() falls back to the start of the email address: never shown without an account.
    card['name'] = coach.profile.display_name.strip() or _('Coach')
    return card


def public_review(review):
    # Without an account the author stays anonymous (clients are never named publicly).
    return {
        'rating': review.rating, 'text': review.text, 'created_at': review.created_at, 'updated_at': review.updated_at,
        'reply': review.reply, 'replied_at': review.replied_at, 'verified': True,
    }


class PublicView(APIView):
    """No account needed; limited per address, never cached."""

    authentication_classes = []
    permission_classes = [AllowAny]
    # Its own per-address budget, instead of the small anonymous one meant for sign-in pages.
    throttle_classes = [PublicProfileThrottle]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        for name, value in NO_STORE.items():
            response[name] = value
        return response


class PublicCoachView(PublicView):
    def get(self, request, coach_id):
        coach = public_coach(coach_id)
        # Without an account people arrive through a shared link or a QR code. The coach making
        # his advertising pictures reads it as "preview": not a visit.
        if request.query_params.get('src') != 'preview':
            source = stats.source_of(request)
            stats.record(coach.pk, CoachStat.Kind.VIEW, source if source in ('link', 'qr') else CoachStat.Source.LINK, request)
        reviews = CoachReview.objects.filter(coach=coach, hidden_at__isnull=True).select_related('author__profile')[:PUBLIC_REVIEWS]
        return Response({
            'coach': public_card(coach),
            'services': [service_summary(s) for s in public_services(coach)],
            'reviews': [public_review(r) for r in reviews],
            # Without an account: the numbers only, never the pictures.
            'results': coach_results(coach, signed_in=False),
        })


class PublicCoachPhotoView(PublicView):
    def get(self, request, coach_id):
        if not listed_coaches().filter(pk=coach_id).exists():
            raise NotFound()
        data = CoachPhoto.objects.filter(user_id=coach_id).values_list('data', flat=True).first()
        if data is None:
            raise NotFound()
        return image_response(data)


def share_page(title, description, url, image, target):
    """A tiny page for link previews (Open Graph): crawlers read the tags, people move on to the app."""
    tags = {
        'og:type': 'profile', 'og:site_name': 'POMAK', 'og:title': title, 'og:description': description, 'og:url': url,
        'og:image': image, 'twitter:card': 'summary', 'twitter:title': title, 'twitter:description': description,
    }
    meta = '\n'.join(f'<meta property="{k}" content="{escape(v)}">' for k, v in tags.items())
    return f"""<!doctype html>
<html lang="sr"><head><meta charset="utf-8">
<title>{escape(title)}</title>
<meta name="description" content="{escape(description)}">
{meta}
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0;url={escape(target)}">
</head><body><p><a href="{escape(target)}">{escape(title)}</a></p></body></html>"""


class PublicCoachShareView(PublicView):
    """The page behind a shared link (/t/<id> on the web app is routed here): server-made preview
    tags, then straight on to the profile in the app. An unlisted coach gets a plain page."""

    def get(self, request, coach_id):
        web = settings.PUBLIC_WEB_URL
        # The profile counts this visit by how it came: a printed QR code or a shared link.
        source = 'qr' if request.query_params.get('src') == 'qr' else 'link'
        target = f'{web}/treneri/{coach_id}?src={source}'
        coach = listed_coaches().select_related('profile', 'coach_profile').prefetch_related(
            visible_services_prefetch(),
        ).filter(pk=coach_id).first()
        if coach is None:
            html = share_page('POMAK', _('This profile is not public.'), f'{web}/t/{coach_id}', f'{web}/pwa-512.png', f'{web}/')
            return HttpResponse(html, status=404, content_type='text/html; charset=utf-8')
        card = public_card(coach)
        place = card['city'] or ''
        title = _('%(name)s, coach on POMAK') % {'name': card['name']}
        description = ' · '.join(filter(None, [place, (card['bio'] or '')[:160]])) or _('Coach profile on POMAK.')
        has_photo = CoachPhoto.objects.filter(user=coach).exists()
        image = f'{web}/api/public/coaches/{coach_id}/photo/' if has_photo else f'{web}/pwa-512.png'
        return HttpResponse(share_page(title, description, f'{web}/t/{coach_id}', image, target),
                            content_type='text/html; charset=utf-8')


class CompareView(APIView):
    """GET ?ids=a,b,c (2 or 3, optional lat/lon): listed coaches side by side, in the given order,
    with their visible services. Coaches no longer listed are left out (`missing` says how many).

    The app no longer offers comparison; this stays for installed APKs and cached web builds from
    before that, and is removed once those are no longer supported."""

    def get(self, request):
        raw = [part for part in request.query_params.get('ids', '').split(',') if part]
        try:
            ids = list(dict.fromkeys(uuid.UUID(part) for part in raw))
        except ValueError:
            raise ValidationError({'ids': _('Invalid ID.')}) from None
        if not 2 <= len(ids) <= MAX_COMPARED:
            raise ValidationError({'ids': _('Compare two or three coaches.')})
        coaches = with_photo_versions(with_favorite(with_ratings(listed_coaches().select_related('profile', 'coach_profile')), request.user))
        coaches = coaches.filter(pk__in=ids).exclude(pk=request.user.pk).prefetch_related(visible_services_prefetch())
        if nearby := nearby_params(request.query_params):
            coaches = coaches.annotate(distance_km=distance_expression(nearby[0], nearby[1]))
        found = {c.pk: c for c in coaches}
        stats.record(list(found), CoachStat.Kind.COMPARE, request=request)
        rows = [{'coach': directory_card(found[i]), 'services': [service_summary(s) for s in public_services(found[i])]}
                for i in ids if i in found]
        return Response({'coaches': rows, 'missing': len(ids) - len(rows)})
