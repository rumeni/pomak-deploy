import json
from decimal import Decimal
from pathlib import Path

from django.db import migrations, models

from core.text import normalize_search

DATA = Path(__file__).resolve().parent.parent / 'data'


def populate(apps, schema_editor):
    Food = apps.get_model('nutrition', 'Food')
    db = schema_editor.connection.alias if schema_editor is not None else 'default'
    foods = Food.objects.using(db)
    original = json.loads((DATA / 'kal_existing_catalog.json').read_text(encoding='utf-8'))
    for slug, category in original['categories'].items():
        foods.filter(slug=slug, owner__isnull=True, source='usda').update(category=category)
    foods.filter(slug__in=original['hidden'], owner__isnull=True, source='usda').update(catalog_hidden=True)
    rows = json.loads((DATA / 'kal_food_catalog.json').read_text(encoding='utf-8'))['rows']
    for row in rows:
        slug = row['slug']
        if slug == 'EXCLUDE':
            continue
        if not slug.startswith('kal-'):
            # Equivalent USDA entry: preserve original verified values and ID.
            continue
        food, _created = foods.get_or_create(slug=slug, defaults={
            'source': 'expert',
            'source_ref': f"kal:2026-12-02:{row['category']}:{row['row']}",
            'name': row['name'],
            'name_en': row['name_en'],
            'aliases': '',
            'search_name': normalize_search(f"{row['name']} {row['name_en']}"),
            'state': row['state'],
            'category': row['category'],
            **{key: Decimal(str(row[key])) for key in ('kcal', 'protein_g', 'carbs_g', 'fat_g')},
        })
        foods.filter(pk=food.pk, source='expert', owner__isnull=True).update(category=row['category'])


class Migration(migrations.Migration):
    dependencies = [('nutrition', '0011_planned_meal')]
    operations = [
        migrations.AddField(model_name='food', name='category', field=models.CharField(blank=True, choices=[('meat', 'Meat'), ('fish', 'Fish and seafood'), ('deli', 'Deli meats'), ('dairy', 'Dairy'), ('grains', 'Grains'), ('vegetables', 'Vegetables'), ('fruit', 'Fruit'), ('legumes', 'Legumes'), ('nuts', 'Nuts and seeds'), ('fats', 'Oils and fats'), ('other', 'Other foods and additions')], db_index=True, default='', max_length=20)),
        migrations.AddField(model_name='food', name='catalog_hidden', field=models.BooleanField(default=False)),
        migrations.AlterField(model_name='food', name='source', field=models.CharField(choices=[('usda', 'USDA FoodData Central'), ('expert', 'Expert food table'), ('custom', 'Custom'), ('recipe', 'Recipe'), ('community', 'Community')], max_length=20)),
        migrations.RunPython(populate, migrations.RunPython.noop),
    ]
