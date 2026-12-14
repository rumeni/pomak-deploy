"""Use the expert's exact four nutritional values without replacing food IDs.

The original USDA fixture remains the provenance for legacy portions and fiber.
Historical diary snapshots are never rewritten. Active recipes are recalculated
from current ingredients, preserving recipe/ingredient/portion IDs and masses.
"""
import json
from decimal import Decimal
from pathlib import Path

from django.db import migrations
from django.utils import timezone

DATA = Path(__file__).resolve().parent.parent / 'data'
MACROS = ('kcal', 'protein_g', 'carbs_g', 'fat_g')
PLACES = {'kcal': Decimal('0.1'), 'protein_g': Decimal('0.01'),
          'carbs_g': Decimal('0.01'), 'fat_g': Decimal('0.01'),
          'fiber_g': Decimal('0.01')}


def apply_kal_values(apps, schema_editor):
    db = schema_editor.connection.alias if schema_editor is not None else 'default'
    Food = apps.get_model('nutrition', 'Food')
    Ingredient = apps.get_model('nutrition', 'RecipeIngredient')
    foods = Food.objects.using(db)
    changed_ids = []
    rows = json.loads((DATA / 'kal_food_catalog.json').read_text(encoding='utf-8'))['rows']
    now = timezone.now()
    for row in rows:
        if row['slug'] == 'EXCLUDE':
            continue
        food = foods.get(slug=row['slug'], owner__isnull=True, source__in=('usda', 'expert'))
        values = {key: Decimal(str(row[key])) for key in MACROS}
        if any(getattr(food, key) != value for key, value in values.items()):
            changed_ids.append(food.pk)
        # Keep old names, aliases, portions and fiber (not specified by Kal).
        foods.filter(pk=food.pk).update(
            **values, source='expert',
            source_ref=f"kal:2026-12-02:{row['category']}:{row['row']}",
            category=row['category'], catalog_hidden=False, updated_at=now,
        )

    # Recipe totals are materialized, unlike saved meals which use live foods.
    # Recalculate affected active recipes with historical models; no user diary
    # snapshots, ingredient quantities, portion definitions or IDs are edited.
    recipe_ids = Ingredient.objects.using(db).filter(
        food_id__in=changed_ids, recipe__source='recipe', recipe__archived_at__isnull=True,
    ).values_list('recipe_id', flat=True).distinct()
    for recipe in foods.filter(pk__in=recipe_ids).iterator():
        ingredients = list(Ingredient.objects.using(db).filter(recipe_id=recipe.pk).select_related('food'))
        mass = recipe.recipe_mass_g or sum((i.grams for i in ingredients), Decimal(0))
        if not ingredients or not mass:
            continue
        values = {}
        for field, places in PLACES.items():
            if any(getattr(i.food, field) is None for i in ingredients):
                values[field] = None
            else:
                total = sum((getattr(i.food, field) * i.grams for i in ingredients), Decimal(0))
                values[field] = (total / mass).quantize(places)
        foods.filter(pk=recipe.pk).update(**values, updated_at=now)


class Migration(migrations.Migration):
    dependencies = [('nutrition', '0013_populate_kal_food_catalog')]
    operations = [migrations.RunPython(apply_kal_values, migrations.RunPython.noop)]
