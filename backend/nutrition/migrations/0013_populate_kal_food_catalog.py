import json
from decimal import Decimal
from pathlib import Path

from django.db import migrations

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
            # Equivalent USDA entry: preserve original values/ID, add source terminology.
            food = foods.filter(slug=slug, owner__isnull=True, source='usda').first()
            if food is not None:
                alias = row['source_name']
                aliases = food.aliases
                if normalize_search(alias) not in normalize_search(f'{food.name} {aliases}'):
                    proposed = ', '.join(filter(None, (aliases, alias)))
                    if len(proposed) <= 300:
                        aliases = proposed
                foods.filter(pk=food.pk).update(aliases=aliases, search_name=normalize_search(f'{food.name} {food.name_en} {aliases}'))
            continue
        food, _created = foods.get_or_create(slug=slug, defaults={
            'source': 'expert',
            'source_ref': f"kal:2026-12-02:{row['category']}:{row['row']}",
            'name': row['name'],
            'name_en': row['name_en'],
            'aliases': row['source_name'],
            'search_name': normalize_search(f"{row['name']} {row['name_en']} {row['source_name']}"),
            'state': row['state'],
            'category': row['category'],
            **{key: Decimal(str(row[key])) for key in ('kcal', 'protein_g', 'carbs_g', 'fat_g')},
        })
        foods.filter(pk=food.pk, source='expert', owner__isnull=True).update(category=row['category'])



class Migration(migrations.Migration):
    dependencies = [('nutrition', '0012_kal_food_catalog')]
    operations = [migrations.RunPython(populate, migrations.RunPython.noop)]
