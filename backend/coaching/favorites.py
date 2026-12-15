"""Favorite coaches: an athlete's private list of coaches he wants to look at again.

Saved on the account (every device sees the same list). A coach never learns who saved him: no
endpoint lists that. Only listed coaches are shown; one who leaves the directory drops out of the
list at once (his row stays, so he returns if he is listed again), and nothing about him is served.
"""

from django.db import IntegrityError, transaction
from django.db.models import F, OuterRef, Subquery
from django.db.models.functions import Lower
from django.utils.translation import gettext_lazy as _
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User

from .directory import directory_card, listed_coaches, with_favorite, with_ratings
from . import stats
from .models import CoachStat, FavoriteCoach
from .services import visible_services_prefetch
from .views import with_photo_versions

FAVORITE_SORTS = ('added', 'name', 'rating')


class FavoritesView(APIView):
    """The athlete's saved coaches that are still listed. `q`: name; `sort`: added (newest first),
    name or rating. At most FavoriteCoach.MAX_PER_USER, so the list comes whole."""

    def get(self, request):
        sort = request.query_params.get('sort', 'added')
        if sort not in FAVORITE_SORTS:
            raise ValidationError({'sort': _('Unknown sort order.')})
        saved = FavoriteCoach.objects.filter(user=request.user, coach=OuterRef('pk'))
        coaches = listed_coaches().filter(favorited_by__user=request.user).exclude(pk=request.user.pk)
        coaches = with_photo_versions(with_favorite(with_ratings(coaches.select_related('profile', 'coach_profile')), request.user))
        coaches = coaches.annotate(saved_at=Subquery(saved.values('created_at')[:1])).prefetch_related(visible_services_prefetch())
        if q := request.query_params.get('q', '').strip()[:60]:
            coaches = coaches.filter(profile__display_name__icontains=q)
        name = (Lower('profile__display_name'), 'pk')
        order = {
            'added': (F('saved_at').desc(), *name),
            'name': name,
            'rating': (F('rating_avg').desc(nulls_last=True), '-rating_count', *name),
        }[sort]
        rows = [{**directory_card(c), 'saved_at': c.saved_at} for c in coaches.order_by(*order)[:FavoriteCoach.MAX_PER_USER]]
        if sort == 'name':
            rows.sort(key=lambda card: card['name'].casefold())
        return Response({'coaches': rows, 'sorts': list(FAVORITE_SORTS), 'max': FavoriteCoach.MAX_PER_USER})


class FavoriteView(APIView):
    """PUT: save a listed coach (again: nothing changes). DELETE: remove him (always possible)."""

    def put(self, request, coach_id):
        coach = listed_coaches().filter(pk=coach_id).first()
        if coach is None:
            raise NotFound()
        if coach.pk == request.user.pk:
            raise ValidationError({'detail': _('You cannot save yourself.')})
        with transaction.atomic():
            # One change of this athlete's list at a time: the limit holds. NO KEY UPDATE, so the
            # deferred foreign-key check of a concurrent insert (KEY SHARE at commit) cannot deadlock.
            User.objects.select_for_update(no_key=True).filter(pk=request.user.pk).first()
            mine = FavoriteCoach.objects.filter(user=request.user)
            if mine.filter(coach=coach).exists():
                return Response({'favorite': True}, status=status.HTTP_200_OK)
            if mine.count() >= FavoriteCoach.MAX_PER_USER:
                raise ValidationError({'detail': _('At most %(count)d favorite coaches.') % {'count': FavoriteCoach.MAX_PER_USER}})
            try:
                with transaction.atomic():
                    FavoriteCoach.objects.create(user=request.user, coach=coach)
                created = True
            except IntegrityError:
                if not mine.filter(coach=coach).exists():
                    raise
                created = False
            if created:
                # Saving, removing and saving again the same day counts once.
                stats.record(coach.pk, CoachStat.Kind.FAVORITE, request=request)
        return Response({'favorite': True}, status=status.HTTP_201_CREATED)

    def delete(self, request, coach_id):
        with transaction.atomic():
            User.objects.select_for_update(no_key=True).filter(pk=request.user.pk).first()
            FavoriteCoach.objects.filter(user=request.user, coach_id=coach_id).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
