import datetime

from collections.abc import Mapping

from django.db import IntegrityError, transaction
from django.db.models import Prefetch
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from core.search import search_and_order
from core.views import require_object_body
from core.views import IdempotentCreateMixin, SharedLibraryMixin

from . import open_food_facts
from .models import Food, FoodReport, Meal, MealEntry, NutritionDay, NutritionTarget, RecipeIngredient, SavedMeal, SavedMealItem
from .serializers import (
    BARCODE_RE,
    can_edit_food,
    community_used_by_other,
    barcode_clash_error,
    shared_barcode_clash,
    FoodSerializer,
    MealEntrySerializer,
    MealEntryWriteSerializer,
    EstimateSerializer,
    NutritionDaySerializer,
    NutritionTargetSerializer,
    TargetWriteSerializer,
    RecipeSerializer,
    SavedMealSerializer,
)

SEARCH_LIMIT = 50
# The whole catalogue at once (?all=1), for recognising the foods of an imported plan on the device.
CATALOG_LIMIT = 3000


class CommunityFoodInUse(APIException):
    status_code = 409
    default_detail = _('This shared food is used in another user\'s recipe or saved meal. Report an error instead.')
    default_code = 'community_food_in_use'



class FoodViewSet(
    IdempotentCreateMixin, SharedLibraryMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
    mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet,
):
    """Zajedničke namirnice (USDA) + lične. Pretraga bez kvačica i na oba jezika (?q=piletina)."""

    serializer_class = FoodSerializer
    owner_field = 'owner'
    retry_action = 'update'
    shared_readonly_message = _('Foods from the shared database cannot be changed.')
    http_method_names = ['get', 'post', 'patch', 'delete']

    def get_queryset(self):
        qs = Food.visible_to(self.request.user).filter(archived_at__isnull=True).prefetch_related('portions')
        if getattr(self, 'action', None) == 'list':
            qs = qs.filter(catalog_hidden=False)
            category = self.request.query_params.get('category', '')
            if category:
                if category not in dict(Food._meta.get_field('category').choices):
                    raise ValidationError({'category': _('Invalid category.')})
                qs = qs.filter(category=category)
        query = self.request.query_params.get('q', '').strip()
        if BARCODE_RE.fullmatch(query):
            # Typed or scanned barcode: the product itself.
            return qs.filter(barcode=query)
        return search_and_order(qs, query)

    def list(self, request, *args, **kwargs):
        limit = CATALOG_LIMIT if request.query_params.get('all') == '1' else SEARCH_LIMIT
        return Response(self.get_serializer(self.get_queryset()[:limit], many=True).data)

    def created_by_user(self, record, user) -> bool:
        # A shared community food has no owner; its author may still retry its creation.
        return record.owner_id == user.pk or (record.owner_id is None and record.created_by_id == user.pk)

    def _matches_retry(self, body, saved):
        # shared is create-only and absent from FoodSerializer output.
        if isinstance(body, Mapping) and 'shared' in body:
            saved = {**saved, 'shared': saved['source'] == Food.Source.COMMUNITY}
        return super()._matches_retry(body, saved)

    def _require_own(self, item):
        # The row was locked before this check. A shared ingredient already used by someone
        # else must never silently change their recipe (including its calories).
        if (item.source == Food.Source.COMMUNITY and item.created_by_id == self.request.user.pk
                and item.verified_at is None and community_used_by_other(item)):
            raise CommunityFoodInUse()
        if not can_edit_food(item, self.request):
            raise PermissionDenied(self.shared_readonly_message)

    def update(self, request, *args, **kwargs):
        # DRF validates input before perform_update. An in-use shared food must return
        # the conflict message (409) even if the proposed nutritional values are invalid.
        item = self.get_object()
        if (item.source == Food.Source.COMMUNITY and item.created_by_id == request.user.pk
                and item.verified_at is None and community_used_by_other(item)):
            raise CommunityFoodInUse()
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        # DRF validated before acquiring the lock. Revalidate against the locked, current
        # database row: concurrent edits to calories and macros must not combine incorrectly.
        with transaction.atomic():
            locked = Food.objects.select_for_update().get(pk=serializer.instance.pk)
            if locked.archived_at is not None:
                raise NotFound()
            self._require_own(locked)
            fresh = self.get_serializer(locked, data=self.request.data, partial=self.request.method == 'PATCH')
            fresh.is_valid(raise_exception=True)
            try:
                with transaction.atomic():
                    fresh.save()
            except IntegrityError:
                # Another author could have claimed this shared barcode since validation.
                barcode = fresh.validated_data.get('barcode', locked.barcode)
                clash = shared_barcode_clash(barcode, locked.pk) if locked.owner_id is None and barcode else None
                if clash is not None:
                    raise barcode_clash_error(clash) from None
                raise
            serializer.instance = fresh.instance

    def perform_destroy(self, item):
        with transaction.atomic():
            locked = Food.objects.select_for_update().get(pk=item.pk)
            self._require_own(locked)
            locked.archived_at = timezone.now()
            locked.save(update_fields=['archived_at', 'updated_at'])

    @action(detail=False, methods=['get'], url_path='barcode/(?P<code>[0-9]{8,14})')
    def barcode(self, request, code):
        """A scanned product: ours if we have it, else a suggestion from Open Food Facts to confirm."""
        food = Food.visible_to(request.user).filter(archived_at__isnull=True, barcode=code).order_by('owner').first()
        if food is not None:
            return Response({'food': self.get_serializer(food).data, 'suggestion': None})
        return Response({'food': None, 'suggestion': open_food_facts.lookup(code)})

    @action(detail=True, methods=['post'])
    def report(self, request, pk=None):
        """Report wrong values on a shared food; an admin reviews it."""
        food = self.get_object()
        if food.owner_id is not None:
            raise ValidationError(_('Only shared foods can be reported.'))
        reason = str(require_object_body(request).get('reason', '')).strip()[:300]
        if not reason:
            raise ValidationError({'reason': _('Say what is wrong.')})
        FoodReport.objects.update_or_create(
            food=food, reporter=request.user, resolved_at=None, defaults={'reason': reason},
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class MealEntryView(APIView):
    """PUT /entries/<id>/ upisuje ili menja stavku (isti zahtev dvaput = isti rezultat); DELETE je briše."""

    def put(self, request, entry_id):
        # Two tabs may both find the same new UUID absent. The losing insert
        # retries after the winner commits and updates only that owned entry.
        for attempt in range(2):
            try:
                with transaction.atomic():
                    existing = MealEntry.objects.select_for_update().filter(pk=entry_id).first()
                    if existing is not None and existing.owner_id != request.user.pk:
                        raise NotFound()
                    serializer = MealEntryWriteSerializer(
                        data=request.data, context={'request': request, 'existing': existing},
                    )
                    serializer.is_valid(raise_exception=True)
                    entry = serializer.save_entry(entry_id, request.user)
                    return Response(
                        MealEntrySerializer(entry).data,
                        status=status.HTTP_200_OK if existing else status.HTTP_201_CREATED,
                    )
            except IntegrityError:
                if attempt:
                    raise

    def delete(self, request, entry_id):
        # Brisanje nepostojeće stavke je uspeh: ponovljeno slanje posle prekida veze ne sme da pukne.
        entries = MealEntry.objects.filter(pk=entry_id, owner=request.user)
        # Bulk diary deletes are queued offline: an entry moved to another meal/day
        # before the request reaches the server must not be removed there.
        date = request.query_params.get('date')
        meal = request.query_params.get('meal')
        if date is not None or meal is not None:
            day = parse_day(date)
            if meal not in Meal.values:
                raise ValidationError({'meal': _('Invalid meal.')})
            entries = entries.filter(date=day, meal=meal)
        entries.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def parse_day(value: str) -> datetime.date:
    if not isinstance(value, str):
        raise ValidationError({'date': _('Invalid date.')})
    try:
        return datetime.date.fromisoformat(value)
    except (ValueError, TypeError):
        raise ValidationError({'date': _('Invalid date.')}) from None


class NutritionDayView(APIView):
    """GET: stavke i status dana. PUT: korisnik menja status (npr. potvrđuje da je dan kompletan)."""

    def get(self, request, day):
        day = parse_day(day)
        entries = MealEntry.objects.filter(owner=request.user, date=day)
        record = NutritionDay.objects.filter(owner=request.user, date=day).first()
        target = NutritionTarget.for_date(request.user, day)
        return Response({
            'date': day,
            'status': record.status if record else None,
            'entries': MealEntrySerializer(entries, many=True).data,
            'target': NutritionTargetSerializer(target).data if target else None,
        })

    def put(self, request, day):
        day = parse_day(day)
        serializer = NutritionDaySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        NutritionDay.objects.update_or_create(owner=request.user, date=day, defaults={'status': serializer.validated_data['status']})
        return Response({'date': day, 'status': serializer.validated_data['status']})


class RecentFoodsView(APIView):
    """Namirnice koje je korisnik nedavno upisivao, najnovije prve (za brzo ponavljanje)."""

    LIMIT = 20

    def get(self, request):
        portions = {}
        visible = Food.visible_to(request.user).filter(archived_at__isnull=True, catalog_hidden=False)
        recent = MealEntry.objects.filter(owner=request.user, food__in=visible)
        for food_id, grams in recent.order_by('-created_at', '-pk').values_list('food_id', 'grams')[:200]:
            if food_id not in portions:
                portions[food_id] = str(grams) if grams is not None else None
            if len(portions) == self.LIMIT:
                break
        foods = {f.id: f for f in visible.filter(pk__in=portions).prefetch_related('portions')}
        return Response([
            {**FoodSerializer(foods[i], context={'request': request}).data, 'recent_grams': portions[i]}
            for i in portions if i in foods
        ])


class SavedMealViewSet(
    IdempotentCreateMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
    mixins.DestroyModelMixin, viewsets.GenericViewSet,
):
    """Sačuvani obroci korisnika; obrisan može da se vrati (restore)."""

    serializer_class = SavedMealSerializer
    owner_field = 'owner'
    retry_action = 'compare'
    http_method_names = ['get', 'post', 'put', 'delete', 'head', 'options']

    def get_queryset(self):
        items = SavedMealItem.objects.select_related('food').prefetch_related('food__portions')
        meals = SavedMeal.objects.filter(owner=self.request.user, archived_at__isnull=True)
        if getattr(self, 'action', None) in ('destroy', 'update'):
            # Match the planner's parent lock.
            return meals.select_for_update()
        return meals.prefetch_related(Prefetch('items', queryset=items))

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        return super().destroy(request, *args, **kwargs)

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    def perform_destroy(self, meal):
        meal.archived_at = timezone.now()
        meal.save(update_fields=['archived_at', 'updated_at'])

    @action(detail=True, methods=['post'])
    def restore(self, request, pk=None):
        """Undo a deletion; the meal returns to its places in the weekly plan too."""
        if not SavedMeal.objects.filter(owner=request.user, pk=pk).exists():
            raise NotFound()
        SavedMeal.objects.filter(owner=request.user, pk=pk, archived_at__isnull=False).update(archived_at=None, updated_at=timezone.now())
        return Response(self.get_serializer(self.get_object()).data)


class RecipeViewSet(
    IdempotentCreateMixin, SharedLibraryMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
    mixins.CreateModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet,
):
    """Recepti korisnika. Brisanje je arhiviranje (ranije upisani obroci ostaju)."""

    serializer_class = RecipeSerializer
    owner_field = 'owner'
    retry_action = 'update'
    http_method_names = ['get', 'post', 'put', 'patch', 'delete']

    def get_queryset(self):
        ingredients = RecipeIngredient.objects.select_related('food').prefetch_related('food__portions')
        return (
            Food.objects.filter(owner=self.request.user, source=Food.Source.RECIPE, archived_at__isnull=True)
            .prefetch_related('portions', Prefetch('ingredients', queryset=ingredients))
            .order_by('search_name')
        )


def parse_target_day(value: str) -> datetime.date:
    """Cilj važi od danas ili kasnije: raniji dani zadržavaju tadašnji cilj (AC-07).
    Dan ranije je dozvoljen zbog razlike u vremenskoj zoni telefona i servera."""
    day = parse_day(value)
    if day < timezone.localdate() - datetime.timedelta(days=1):
        raise ValidationError({'valid_from': _('A new target can start today or later.')})
    return day


class TargetEstimateView(APIView):
    """POST: pregled predloga aplikacije pre prihvatanja (ništa se ne čuva)."""

    def post(self, request):
        require_object_body(request)
        serializer = EstimateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        valid_from = parse_target_day(request.data.get('valid_from') or timezone.localdate().isoformat())
        return Response(serializer.estimate(request.user, valid_from))


class TargetListView(APIView):
    """GET: istorija ciljeva, najnoviji prvi."""

    def get(self, request):
        return Response(NutritionTargetSerializer(NutritionTarget.objects.filter(owner=request.user), many=True).data)


class TargetView(APIView):
    """PUT /targets/<datum>/: cilj koji važi od tog datuma (isti zahtev dvaput = isti rezultat)."""

    def put(self, request, day):
        valid_from = parse_target_day(day)
        serializer = TargetWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target = serializer.save_target(request.user, valid_from)
        return Response(NutritionTargetSerializer(target).data)
