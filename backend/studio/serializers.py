"""What a content editor can read and change in Pomak Studio.

Unlike the public serializers these return both languages separately (the editor fills in both) and
always work on the shared library (owner=None).
"""

from decimal import Decimal

from django.db import transaction
from django.utils.text import slugify
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

from core.text import EXERCISE_PREMIGRATION_KEY_LIMIT, FOOD_PREMIGRATION_KEY_LIMIT, search_key_fits
from nutrition import recipes
from nutrition.models import Food, FoodPortion
from nutrition.serializers import BARCODE_RE, MACRO_FIELDS, MAX_PORTIONS, barcode_clash_error, shared_barcode_clash
from training.models import Exercise, ProgramChange, RoutineExercise, SessionExercise
from training.programs import program_names_using

from .models import ContentChange

# Pure fat: the expert table has lard at 902 kcal.
MAX_KCAL = 902
NUTRITION_FIELDS = ('kcal', *MACRO_FIELDS, 'fiber_g')
# Provenance of values entered in the studio (Food.source_ref).
STUDIO_SOURCE = 'studio'

# The parts of each muscle group the exercise picker offers as filters (KalExerciseFilters.tsx).
FOCUSES = {
    'chest': ('upper_chest', 'middle_chest', 'lower_chest'),
    'back': ('back_width', 'back_thickness', 'lower_back'),
    'shoulders': ('front_delts', 'side_delts', 'rear_delts'),
    'legs': ('quads', 'hamstrings'),
    'glutes': ('glutes',),
    'biceps': ('biceps_long', 'biceps_short', 'biceps_both'),
    'triceps': ('triceps_long', 'triceps_lateral_medial'),
    'core': ('core',),
    'full_body': ('full_body',),
}
JOINTS = ('compound', 'isolation', 'other')
MAX_CATEGORIES = 6


class StudioItemSerializer(serializers.ModelSerializer):
    """Shared parts: `revision` guards against overwriting another editor's change."""

    id = serializers.UUIDField(required=False)
    status = serializers.SerializerMethodField()
    revision = serializers.DateTimeField(source='updated_at', read_only=True)
    search_limit = 0
    # Everything an editor can change; also what the change log stores.
    editable = ()

    def get_status(self, obj) -> str:
        if obj.archived_at is not None or getattr(obj, 'catalog_hidden', False):
            return 'archived'
        return 'draft' if obj.is_draft else 'published'

    def validate_name(self, value):
        if not value.strip():
            raise serializers.ValidationError(_('Enter a name.'))
        return value.strip()

    def validate(self, attrs):
        name, name_en, aliases = (attrs.get(f, getattr(self.instance, f, '')) for f in ('name', 'name_en', 'aliases'))
        if not search_key_fits(name, name_en, aliases, max_chars=self.search_limit):
            raise serializers.ValidationError({'name': _('Name or aliases are too long for search.')})
        return attrs

    def snapshot(self, obj) -> dict:
        data = self.to_representation(obj)
        return {field: data[field] for field in self.editable}


class StudioPortionSerializer(serializers.ModelSerializer):
    class Meta:
        model = FoodPortion
        fields = ['name', 'name_en', 'grams']
        extra_kwargs = {'grams': {'min_value': Decimal('0.1'), 'max_value': Decimal('5000')}}


class StudioFoodSerializer(StudioItemSerializer):
    portions = StudioPortionSerializer(many=True, required=False)
    verified = serializers.SerializerMethodField()
    search_limit = FOOD_PREMIGRATION_KEY_LIMIT
    editable = ('name', 'name_en', 'aliases', 'category', 'state', *NUTRITION_FIELDS, 'barcode', 'portions')

    class Meta:
        model = Food
        fields = ['id', 'status', 'revision', 'source', 'source_ref', 'verified', 'name', 'name_en', 'aliases', 'category',
                  'state', *NUTRITION_FIELDS, 'barcode', 'portions']
        read_only_fields = ['source', 'source_ref']
        extra_kwargs = {
            'kcal': {'min_value': 0, 'max_value': MAX_KCAL},
            **{f: {'min_value': 0, 'max_value': 100} for f in (*MACRO_FIELDS, 'fiber_g')},
        }

    def get_verified(self, obj) -> bool:
        return obj.source != Food.Source.COMMUNITY or obj.verified_at is not None

    def validate_barcode(self, value):
        value = value.strip()
        if value and not BARCODE_RE.fullmatch(value):
            raise serializers.ValidationError(_('A barcode has 8 to 14 digits.'))
        return value

    def validate_portions(self, value):
        if len(value) > MAX_PORTIONS:
            raise serializers.ValidationError(_('At most %(count)d portions.') % {'count': MAX_PORTIONS})
        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)
        macros = [attrs.get(f, getattr(self.instance, f, None)) for f in MACRO_FIELDS]
        if sum(m for m in macros if m is not None) > 100:
            raise serializers.ValidationError(_('Protein, carbohydrates and fat together cannot exceed 100 g per 100 g.'))
        barcode = attrs.get('barcode', getattr(self.instance, 'barcode', ''))
        if barcode and (self.instance is None or self.instance.archived_at is None):
            clash = shared_barcode_clash(barcode, getattr(self.instance, 'pk', None))
            if clash is not None:
                raise barcode_clash_error(clash)
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        portions = validated_data.pop('portions', [])
        food = Food.objects.create(source=Food.Source.EXPERT, source_ref=STUDIO_SOURCE, **validated_data)
        self._write_portions(food, portions)
        return food

    @transaction.atomic
    def update(self, food, validated_data):
        validated_data.pop('id', None)
        portions = validated_data.pop('portions', None)
        if food.source != Food.Source.COMMUNITY and any(
            f in validated_data and validated_data[f] != getattr(food, f) for f in NUTRITION_FIELDS
        ):
            # The numbers are no longer those of the cited table.
            food.source, food.source_ref = Food.Source.EXPERT, STUDIO_SOURCE
        food = super().update(food, validated_data)
        if portions is not None:
            food.portions.all().delete()
            self._write_portions(food, portions)
        # Recipes follow the new values; what is already in anyone's diary does not change.
        recipes.recompute_recipes_using(food, skip_invalid=True)
        return food

    def _write_portions(self, food, portions):
        FoodPortion.objects.bulk_create([FoodPortion(food=food, position=i, **p) for i, p in enumerate(portions)])


class StudioCategorySerializer(serializers.Serializer):
    muscle = serializers.ChoiceField(choices=list(FOCUSES))
    focus = serializers.CharField()
    joint = serializers.ChoiceField(choices=JOINTS)

    def validate(self, attrs):
        if attrs['focus'] not in FOCUSES[attrs['muscle']]:
            raise serializers.ValidationError({'focus': _('Choose a part of that muscle group.')})
        return attrs


class StudioExerciseSerializer(StudioItemSerializer):
    categories = StudioCategorySerializer(many=True, required=False)
    search_limit = EXERCISE_PREMIGRATION_KEY_LIMIT
    # How results are entered and counted; see `recording_locked`.
    RECORDING_FIELDS = ('measurement', 'load_mode', 'unilateral')
    editable = ('name', 'name_en', 'aliases', 'muscle', 'equipment', *RECORDING_FIELDS, 'categories', 'instructions',
                'instructions_en')

    class Meta:
        model = Exercise
        fields = ['id', 'slug', 'status', 'revision', 'name', 'name_en', 'aliases', 'muscle', 'equipment', 'measurement',
                  'load_mode', 'unilateral', 'categories', 'instructions', 'instructions_en']
        read_only_fields = ['slug']
        extra_kwargs = {
            'instructions': {'max_length': 5000},
            'instructions_en': {'max_length': 5000},
        }

    def validate_categories(self, value):
        unique = [item for index, item in enumerate(value) if item not in value[:index]]
        if len(unique) > MAX_CATEGORIES:
            raise serializers.ValidationError(_('At most %(count)d categories.') % {'count': MAX_CATEGORIES})
        return [dict(item) for item in unique]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if self.instance is not None:
            changed = [f for f in self.RECORDING_FIELDS if f in attrs and attrs[f] != getattr(self.instance, f)]
            if changed and recording_locked(self.instance):
                raise serializers.ValidationError({changed[0]: _(
                    'This exercise is already used in workouts, so how it is measured cannot change. Add a new exercise instead.'
                )})
        return attrs

    def create(self, validated_data):
        exercise = Exercise(**validated_data)
        # Unique, and never equal to a slug a later library migration might seed.
        exercise.slug = f'studio-{slugify(exercise.name_en or exercise.name)[:50]}-{exercise.pk.hex[:8]}'
        exercise.save(force_insert=True)
        return exercise

    def update(self, exercise, validated_data):
        validated_data.pop('id', None)
        return super().update(exercise, validated_data)


def recording_locked(exercise) -> bool:
    """Once somebody trains with it, another measurement would reinterpret their saved results."""
    return (
        SessionExercise.objects.filter(exercise=exercise).exists()
        or RoutineExercise.objects.filter(exercise=exercise).exists()
        or ProgramChange.objects.filter(exercise=exercise).exists()
        or bool(program_names_using(exercise.slug))
    )


class ContentChangeSerializer(serializers.ModelSerializer):
    editor = serializers.SerializerMethodField()
    changes = serializers.SerializerMethodField()

    class Meta:
        model = ContentChange
        fields = ['id', 'kind', 'object_id', 'name', 'action', 'editor', 'created_at', 'changes']

    def get_editor(self, obj) -> str | None:
        """Null once the account is deleted."""
        if obj.editor is None:
            return None
        return obj.editor.profile.display_name.strip() or obj.editor.email.split('@')[0]

    def get_changes(self, obj) -> list[dict]:
        """Only the fields that differ; empty for everything but an edit."""
        if obj.before is None or obj.after is None:
            return []
        return [
            {'field': field, 'before': value, 'after': obj.after.get(field)}
            for field, value in obj.before.items() if value != obj.after.get(field)
        ]
