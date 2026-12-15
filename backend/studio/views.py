"""Pomak Studio: content editors maintain the shared foods and exercises for all users.

Every change is written to ContentChange in the same transaction. Nothing is ever deleted: hiding an
item archives it, so diaries, recipes and finished workouts that mention it stay readable.
"""

from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.translation import get_language
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsContentEditor
from core.search import search_and_order
from core.views import _matches_saved_payload, require_object_body
from nutrition.models import Food
from nutrition.serializers import barcode_clash_error, shared_barcode_clash
from training.models import Exercise
from training.programs import program_names_using

from .models import ContentChange
from .serializers import ContentChangeSerializer, StudioExerciseSerializer, StudioFoodSerializer, recording_locked

PAGE_SIZE = 50
Action = ContentChange.Action


def page_offset(params) -> int:
    try:
        return max(0, min(int(params.get('offset', 0)), 100_000))
    except ValueError:
        raise ValidationError({'offset': _('Invalid number.')}) from None


class StudioItemViewSet(viewsets.GenericViewSet):
    """List, add, change, hide and restore items of one shared library, with a change log."""

    permission_classes = [IsContentEditor]
    http_method_names = ['get', 'post', 'patch', 'head', 'options']
    lookup_value_converter = 'uuid'
    kind = ''
    hidden = Q(archived_at__isnull=False)

    def library(self):
        """Every shared item, whatever its status."""
        raise NotImplementedError

    def details(self, item) -> dict:
        """Extra facts for the editing screen only (a query per item)."""
        return {}

    def with_status(self, qs, wanted):
        if wanted == 'archived':
            return qs.filter(self.hidden)
        if wanted in ('published', 'draft'):
            return qs.filter(~self.hidden, is_draft=wanted == 'draft')
        raise ValidationError({'status': _('Invalid status.')})

    def with_category(self, qs, category):
        raise NotImplementedError

    def data(self, item) -> dict:
        return {**self.get_serializer(item).data, **self.details(item)}

    def find(self, pk, *, lock=False):
        qs = self.library().filter(pk=pk)
        item = (qs.select_for_update() if lock else qs).first()
        if item is None:
            raise NotFound()
        return item

    def log(self, item, action, before=None, after=None):
        ContentChange.objects.create(
            editor=self.request.user, kind=self.kind, object_id=item.pk, name=item.name, action=action,
            before=before, after=after,
        )

    def snapshot(self, item) -> dict:
        # Re-read: values in memory may still be unrounded input, not what the database stored.
        fresh = self.library().get(pk=item.pk)
        return self.get_serializer(fresh).snapshot(fresh)

    def saved(self, save, barcode=''):
        """Runs `save`; another request may have taken the barcode after it was validated."""
        try:
            with transaction.atomic():
                return save()
        except IntegrityError:
            clash = shared_barcode_clash(barcode) if self.kind == 'food' and barcode else None
            if clash is None:
                raise
            raise barcode_clash_error(clash) from None

    def write(self, item, values, action, *, partial=True):
        before = self.snapshot(item)
        serializer = self.get_serializer(item, data=values, partial=partial)
        serializer.is_valid(raise_exception=True)
        item = self.saved(serializer.save, serializer.validated_data.get('barcode', ''))
        after = self.snapshot(item)
        if before != after:
            self.log(item, action, before, after)
        return item

    def publish(self, item):
        if item.is_draft:
            item.is_draft = False
            item.save(update_fields=['is_draft', 'updated_at'])
            self.log(item, Action.PUBLISH)

    def values(self, body) -> dict:
        return {key: value for key, value in body.items() if key not in ('id', 'revision', 'publish')}

    def wants_publish(self, body) -> bool:
        return serializers.BooleanField().run_validation(body.get('publish', False))

    def conflict(self, item):
        return Response(
            {'detail': _('Someone else changed this item in the meantime. Reload it and edit again.'),
             'current': self.data(item)},
            status=status.HTTP_409_CONFLICT,
        )

    def stale(self, item, body) -> bool:
        revision = serializers.DateTimeField().run_validation(body.get('revision'))
        return revision != item.updated_at

    def list(self, request):
        params = request.query_params
        qs = self.with_status(self.library(), params.get('status', 'published'))
        if category := params.get('category', ''):
            qs = self.with_category(qs, category)
        qs = search_and_order(qs, params.get('q', ''))
        # The same name can occur twice: a total order keeps pages from overlapping.
        qs = qs.order_by(*qs.query.order_by, 'pk')
        offset = page_offset(params)
        rows = list(qs[offset:offset + PAGE_SIZE + 1])
        return Response({
            'results': self.get_serializer(rows[:PAGE_SIZE], many=True).data,
            'more': len(rows) > PAGE_SIZE,
        })

    def retrieve(self, request, pk=None):
        return Response(self.data(self.find(pk)))

    def create(self, request):
        """The client chooses the ID, so repeating a request whose response was lost adds nothing twice."""
        body = require_object_body(request)
        publish = self.wants_publish(body)
        record_id = serializers.UUIDField().run_validation(body.get('id'))
        if self.queryset.model.objects.filter(pk=record_id).exists():
            return self.repeat_create(record_id, body, publish)
        serializer = self.get_serializer(data={**self.values(body), 'id': str(record_id)})
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                item = self.saved(
                    lambda: serializer.save(is_draft=not publish), serializer.validated_data.get('barcode', ''),
                )
                self.log(item, Action.CREATE, after=self.snapshot(item))
        except IntegrityError:
            # The same request arrived twice at once.
            return self.repeat_create(record_id, body, publish)
        return Response(self.data(self.find(item.pk)), status=status.HTTP_201_CREATED)

    @transaction.atomic
    def repeat_create(self, record_id, body, publish):
        mine = ContentChange.objects.filter(object_id=record_id, editor=self.request.user, action=Action.CREATE)
        if not mine.exists():
            raise ValidationError({'id': _('This ID is already taken.')})
        item = self.find(record_id, lock=True)
        if ContentChange.objects.filter(object_id=record_id).exclude(action=Action.CREATE).exists():
            # Edited since: only an identical repeat is harmless.
            if not _matches_saved_payload(self.values(body), self.data(item)):
                return self.conflict(item)
        else:
            item = self.write(item, self.values(body), Action.UPDATE)
            if publish:
                self.publish(item)
        return Response(self.data(self.find(item.pk)))

    @transaction.atomic
    def partial_update(self, request, pk=None):
        body = require_object_body(request)
        publish = self.wants_publish(body)
        item = self.find(pk, lock=True)
        if self.stale(item, body):
            # A repeat after a lost response is not a conflict: everything in it is already saved.
            if _matches_saved_payload(self.values(body), self.data(item)) and not (publish and item.is_draft):
                return Response(self.data(item))
            return self.conflict(item)
        item = self.write(item, self.values(body), Action.UPDATE)
        if publish:
            self.publish(item)
        return Response(self.data(self.find(pk)))

    def check_can_archive(self, item):
        pass

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def archive(self, request, pk=None):
        """Hide from everyone's search; what already uses it keeps working."""
        item = self.find(pk, lock=True)
        if item.archived_at is None:
            self.check_can_archive(item)
            item.archived_at = timezone.now()
            item.save(update_fields=['archived_at', 'updated_at'])
            self.log(item, Action.ARCHIVE)
        return Response(self.data(self.find(pk)))

    def unhide(self, item):
        item.archived_at = None
        item.save(update_fields=['archived_at', 'updated_at'])

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def restore(self, request, pk=None):
        item = self.find(pk, lock=True)
        if self.library().filter(self.hidden, pk=pk).exists():
            self.saved(lambda: self.unhide(item), getattr(item, 'barcode', ''))
            self.log(item, Action.RESTORE)
        return Response(self.data(self.find(pk)))

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def revert(self, request, pk=None):
        """Put back the values from before one logged change: {change_id, revision}."""
        body = require_object_body(request)
        change_id = serializers.UUIDField().run_validation(body.get('change_id'))
        item = self.find(pk, lock=True)
        change = ContentChange.objects.filter(pk=change_id, kind=self.kind, object_id=item.pk, before__isnull=False).first()
        if change is None:
            raise NotFound()
        if self.stale(item, body):
            return self.conflict(item)
        self.write(item, change.before, Action.REVERT)
        return Response(self.data(self.find(pk)))


class StudioFoodViewSet(StudioItemViewSet):
    queryset = Food.objects.all()
    serializer_class = StudioFoodSerializer
    kind = 'food'
    hidden = Q(archived_at__isnull=False) | Q(catalog_hidden=True)

    def library(self):
        return Food.objects.filter(owner__isnull=True).exclude(source=Food.Source.RECIPE).prefetch_related('portions')

    def with_status(self, qs, wanted):
        if wanted == 'unverified':
            return qs.filter(~self.hidden, source=Food.Source.COMMUNITY, verified_at__isnull=True)
        return super().with_status(qs, wanted)

    def with_category(self, qs, category):
        if category == 'none':
            return qs.filter(category='')
        if category not in dict(Food._meta.get_field('category').choices):
            raise ValidationError({'category': _('Invalid category.')})
        return qs.filter(category=category)

    def unhide(self, item):
        item.archived_at, item.catalog_hidden = None, False
        item.save(update_fields=['archived_at', 'catalog_hidden', 'updated_at'])

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def verify(self, request, pk=None):
        """A food a user added for everyone: an editor checked its values."""
        item = self.find(pk, lock=True)
        if item.source == Food.Source.COMMUNITY and item.verified_at is None:
            item.verified_at = timezone.now()
            item.save(update_fields=['verified_at', 'updated_at'])
            self.log(item, Action.VERIFY)
        return Response(self.data(self.find(pk)))


class StudioExerciseViewSet(StudioItemViewSet):
    queryset = Exercise.objects.all()
    serializer_class = StudioExerciseSerializer
    kind = 'exercise'

    def library(self):
        return Exercise.objects.filter(owner__isnull=True)

    def with_category(self, qs, category):
        if category not in Exercise.Muscle.values:
            raise ValidationError({'category': _('Invalid category.')})
        return qs.filter(Q(muscle=category) | Q(categories__contains=[{'muscle': category}]))

    def used_in(self, item) -> list[str]:
        language = 'en' if get_language() == 'en' else 'sr'
        return [name[language] for name in program_names_using(item.slug)]

    def details(self, item) -> dict:
        return {'recording_locked': recording_locked(item), 'used_in': self.used_in(item)}

    def check_can_archive(self, item):
        if names := self.used_in(item):
            raise ValidationError({'detail': _(
                'This exercise is part of suggested workouts (%(names)s), which would disappear without it.'
            ) % {'names': ', '.join(names)}})


class ContentChangesView(APIView):
    """The change log, newest first: everything, or one item with ?object_id=. Next page: ?before=<id>."""

    permission_classes = [IsContentEditor]

    def get(self, request):
        qs = ContentChange.objects.select_related('editor__profile')
        try:
            if object_id := request.query_params.get('object_id'):
                qs = qs.filter(object_id=UUID(object_id))
            if before := request.query_params.get('before'):
                last = ContentChange.objects.filter(pk=UUID(before)).first()
                if last is None:
                    raise NotFound()
                qs = qs.filter(Q(created_at__lt=last.created_at) | Q(created_at=last.created_at, pk__lt=last.pk))
        except ValueError:
            raise ValidationError({'detail': _('Invalid ID.')}) from None
        rows = list(qs[:PAGE_SIZE + 1])
        return Response({
            'results': ContentChangeSerializer(rows[:PAGE_SIZE], many=True).data,
            'more': len(rows) > PAGE_SIZE,
        })


class StudioSummaryView(APIView):
    """What waits for the editor: numbers on the studio's home screen."""

    permission_classes = [IsContentEditor]

    def get(self, request):
        foods = StudioFoodViewSet().library()
        exercises = StudioExerciseViewSet().library()
        visible = ~StudioFoodViewSet.hidden
        return Response({
            'foods': foods.filter(visible, is_draft=False).count(),
            'food_drafts': foods.filter(visible, is_draft=True).count(),
            'foods_unverified': foods.filter(visible, source=Food.Source.COMMUNITY, verified_at__isnull=True).count(),
            'exercises': exercises.filter(archived_at__isnull=True, is_draft=False).count(),
            'exercise_drafts': exercises.filter(archived_at__isnull=True, is_draft=True).count(),
        })
