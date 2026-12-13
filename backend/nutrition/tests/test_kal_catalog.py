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
            if row['slug'].startswith('kal-'):
                self.assertEqual(food.source, 'expert')
                for key in ('kcal', 'protein_g', 'carbs_g', 'fat_g'):
                    self.assertEqual(getattr(food, key), Decimal(str(row[key])), row)
                self.assertIsNone(food.fiber_g)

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
