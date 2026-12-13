import json
from decimal import Decimal
from pathlib import Path

from rest_framework.test import APITestCase

from accounts.models import User
from nutrition.models import Food

DATA = Path(__file__).resolve().parent.parent / 'data'


class KalCatalogTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('kal-test@example.com', 'test-password-strong')
        self.client.force_authenticate(self.user)

    def test_all_159_rows_accounted_for(self):
        rows = json.loads((DATA / 'kal_food_catalog.json').read_text(encoding='utf-8'))['rows']
        self.assertEqual(len(rows), 159)
        # Independently extracted from the original DOCX, not generated from this fixture.
        sequence = '\n'.join(f"{r['category']}:{r['row']}:" + ','.join(format(r[k], 'g') for k in ('kcal', 'protein_g', 'carbs_g', 'fat_g')) for r in rows)
        checksum = 2166136261
        for byte in sequence.encode():
            checksum = ((checksum ^ byte) * 16777619) & 0xffffffff
        self.assertEqual(checksum, 0x475973d7)
        self.assertEqual(sum(r['slug'] == 'EXCLUDE' for r in rows), 1)
        self.assertEqual(len(set(r['slug'] for r in rows)), 159)
        for row in rows:
            if row['slug'] == 'EXCLUDE':
                self.assertEqual(row['state'], 'cooked')
                continue
            food = Food.objects.get(slug=row['slug'])
            self.assertEqual(food.category, row['category'], row)
            self.assertFalse(food.catalog_hidden, row)
            self.assertEqual(food.source, 'expert', row)
            self.assertEqual(food.source_ref, f"kal:2026-12-02:{row['category']}:{row['row']}", row)
            for key in ('kcal', 'protein_g', 'carbs_g', 'fat_g'):
                self.assertEqual(getattr(food, key), Decimal(str(row[key])), row)
            if row['slug'].startswith('kal-'):
                self.assertIsNone(food.fiber_g)
        self.assertEqual(Food.objects.filter(source='expert', catalog_hidden=False).count(), 158)

    def test_original_rows_retained_and_categorized(self):
        data = json.loads((DATA / 'kal_existing_catalog.json').read_text(encoding='utf-8'))
        for slug, category in data['categories'].items():
            food = Food.objects.get(slug=slug)
            self.assertEqual(food.category, category)
            self.assertEqual(food.catalog_hidden, slug in data['hidden'])
        self.assertFalse(Food.objects.filter(source='usda', state='cooked', catalog_hidden=False).exists())

    def test_search_categories_and_historical_detail(self):
        url = '/api/nutrition/foods/'
        for query, category, expected in [('kokosovo brasno', 'other', 'Kokosovo brašno'), ('grasak', 'legumes', 'Grašak (suv)'), ('kefir', 'dairy', 'Kefir 1% masti'), ('kulen', 'deli', 'Kulen'), ('papaja', 'fruit', 'Papaja')]:
            response = self.client.get(url, {'q': query, 'category': category})
            self.assertEqual(response.status_code, 200)
            self.assertIn(expected, [f['name'] for f in response.data])
            self.assertTrue(all(f['category'] == category for f in response.data))
        response = self.client.get(url, {'category': 'deli'})
        self.assertEqual(response.status_code, 200)
        self.assertGreater(len(response.data), 20)
        self.assertTrue(all(f['category'] == 'deli' for f in response.data))
        self.assertEqual(self.client.get(url, {'category': 'invalid'}).status_code, 400)
        cooked = Food.objects.get(slug='rice-white-cooked')
        self.assertEqual(self.client.get(url + str(cooked.pk) + '/').status_code, 200)
        self.assertNotIn(str(cooked.pk), [f['id'] for f in self.client.get(url, {'q': 'pirinac'}).data])

    def test_user_owned_food_not_removed(self):
        food = Food.objects.create(owner=self.user, source='custom', name='Moja kuvana hrana', state='cooked', kcal=100)
        response = self.client.get('/api/nutrition/foods/', {'q': 'moja kuvana hrana'})
        self.assertIn(str(food.pk), [f['id'] for f in response.data])

    def test_reapply_restores_expert_category_without_changing_id_or_values(self):
        from importlib import import_module
        from django.apps import apps

        food = Food.objects.get(slug='kal-coconut-flour')
        Food.objects.filter(pk=food.pk).update(category='')
        populate = import_module('nutrition.migrations.0013_populate_kal_food_catalog').populate
        populate(apps, None)
        food.refresh_from_db()
        self.assertEqual(food.category, 'other')
        self.assertEqual(food.kcal, Decimal('400'))
        self.assertEqual(Food.objects.get(slug='kal-coconut-flour').pk, food.pk)

    def test_all_expert_values_are_exposed_in_catalogue_detail(self):
        rows = json.loads((DATA / 'kal_food_catalog.json').read_text(encoding='utf-8'))['rows']
        for row in rows:
            if row['slug'] == 'EXCLUDE':
                continue
            food = Food.objects.get(slug=row['slug'])
            data = self.client.get(f'/api/nutrition/foods/{food.pk}/').data
            self.assertEqual(data['source'], 'expert')
            self.assertEqual(data['category'], row['category'])
            for field in ('kcal', 'protein_g', 'carbs_g', 'fat_g'):
                self.assertEqual(Decimal(data[field]), Decimal(str(row[field])), row['source_name'])

    def test_expert_override_preserves_food_id_recipe_and_old_diary_snapshot(self):
        from importlib import import_module
        from django.apps import apps
        from nutrition.models import MealEntry, RecipeIngredient
        from datetime import date

        tuna = Food.objects.get(slug='tuna-canned-water')
        # Simulate the old installation before the expert override.
        Food.objects.filter(pk=tuna.pk).update(source='usda', source_ref='legacy', kcal=86, protein_g=Decimal('19.44'))
        recipe = Food.objects.create(owner=self.user, source='recipe', name='Tuna recipe',
                                     recipe_mass_g=100, kcal=86, protein_g=Decimal('19.44'))
        ingredient = RecipeIngredient.objects.create(recipe=recipe, food=tuna, grams=100, position=0)
        entry = MealEntry.objects.create(owner=self.user, date=date(2026, 12, 1), meal='lunch',
                                         food=tuna, name=tuna.name, grams=100, kcal=86, per100_kcal=86)
        apply = import_module('nutrition.migrations.0014_prefer_kal_nutrition_values').apply_kal_values
        apply(apps, None)
        apply(apps, None)
        tuna.refresh_from_db()
        recipe.refresh_from_db()
        ingredient.refresh_from_db()
        entry.refresh_from_db()
        self.assertEqual((tuna.source, tuna.kcal, tuna.protein_g), ('expert', Decimal('116'), Decimal('25.5')))
        self.assertEqual(ingredient.food_id, tuna.pk)
        self.assertEqual(recipe.kcal, Decimal('116'))
        self.assertEqual(entry.kcal, Decimal('86'))
        self.assertEqual(entry.per100_kcal, Decimal('86'))
        self.assertEqual(entry.food_id, tuna.pk)
