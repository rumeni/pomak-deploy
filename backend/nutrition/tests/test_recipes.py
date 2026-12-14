import uuid
from unittest import mock

from django.utils import timezone

from nutrition.serializers import RecipeSerializer

from rest_framework.test import APITestCase

from accounts.models import User
from nutrition.models import Food, MealEntry

URL = '/api/nutrition/recipes/'


class RecipeTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('a@b.rs', 'jaka-lozinka-123')
        self.client.force_authenticate(self.user)
        self.rice = Food.objects.get(slug='rice-white-raw')  # Kal: 365 kcal, P 7.1, UH 80, M 0.7; USDA fiber 1.30
        self.oil = Food.objects.get(slug='olive-oil')  # 884 kcal, M 100

    def body(self, **extra):
        return {
            'name': 'Pirinač na ulju',
            'mass_g': '600',
            'servings': 3,
            'ingredients': [
                {'food_id': str(self.rice.id), 'grams': '200', 'portion_name': ''},
                {'food_id': str(self.oil.id), 'grams': '10', 'portion_name': '1 kašika'},
            ],
            **extra,
        }

    def create(self, **extra):
        res = self.client.post(URL, self.body(**extra), format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def test_values_per_100g_of_cooked_dish(self):
        recipe = self.create()
        # 200 g pirinča + 10 g ulja = 818,4 kcal u 600 g kuvanog jela
        self.assertEqual(
            [recipe[f] for f in ('kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g')],
            ['136.4', '2.37', '26.67', '1.90', '0.43'],
        )
        self.assertEqual(recipe['portions'], [{'name': '1 porcija', 'grams': '200.00'}])
        self.assertEqual(recipe['raw_mass_g'], '210.0')
        self.assertEqual(recipe['ingredients'][1]['food']['name'], self.oil.name)

    def test_without_cooked_mass_uses_sum_of_ingredients(self):
        recipe = self.create(mass_g=None, servings=1)
        self.assertEqual(recipe['kcal'], '389.7')
        self.assertEqual(recipe['portions'][0]['grams'], '210.00')

    def test_unknown_value_in_any_ingredient_is_unknown_in_recipe(self):
        sauce = Food.objects.create(owner=self.user, source='custom', name='Sos', kcal=100, protein_g=None, fat_g=5)
        recipe = self.create(ingredients=[
            {'food_id': str(self.rice.id), 'grams': '100'},
            {'food_id': str(sauce.id), 'grams': '50'},
        ])
        self.assertIsNone(recipe['protein_g'])
        self.assertIsNone(recipe['carbs_g'])
        self.assertIsNotNone(recipe['fat_g'])

    def test_recipe_is_a_food_in_search_and_diary_keeps_snapshot(self):
        recipe = self.create()
        found = self.client.get('/api/nutrition/foods/', {'q': 'pirinac na'}).data
        self.assertEqual((found[0]['id'], found[0]['source']), (recipe['id'], 'recipe'))

        entry_id = uuid.uuid4()
        res = self.client.put(
            f'/api/nutrition/entries/{entry_id}/',
            {'date': '2026-09-30', 'meal': 'lunch', 'food_id': recipe['id'], 'grams': '200', 'portion_name': '1 porcija'},
            format='json',
        )
        self.assertEqual(res.data['kcal'], '272.8')
        # Izmena recepta ne menja već upisan obrok (AC-04)
        res = self.client.patch(f"{URL}{recipe['id']}/", {'mass_g': '400'}, format='json')
        self.assertEqual(res.data['kcal'], '204.6')
        self.assertEqual(str(MealEntry.objects.get(pk=entry_id).kcal), '272.8')

    def test_editing_ingredient_food_recomputes_recipe(self):
        sauce = Food.objects.create(owner=self.user, source='custom', name='Sos', kcal=100)
        recipe = self.create(mass_g=None, servings=1, ingredients=[{'food_id': str(sauce.id), 'grams': '100'}])
        self.assertEqual(recipe['kcal'], '100.0')
        self.client.patch(f'/api/nutrition/foods/{sauce.id}/', {'kcal': '200'}, format='json')
        self.assertEqual(self.client.get(f"{URL}{recipe['id']}/").data['kcal'], '200.0')

    def test_edit_food_that_would_invalidate_recipe_is_rejected_atomically(self):
        sauce = Food.objects.create(owner=self.user, source='custom', name='Sos', kcal=100)
        recipe = self.create(mass_g='50', servings=1, ingredients=[{'food_id': str(sauce.id), 'grams': '100'}])
        self.assertEqual(recipe['kcal'], '200.0')
        res = self.client.patch(f'/api/nutrition/foods/{sauce.id}/', {'kcal': '500'}, format='json')
        self.assertEqual(res.status_code, 400, res.data)
        self.assertIn('non_field_errors', res.data)
        self.assertTrue(any(word in str(res.data['non_field_errors']).lower() for word in ('recept', 'recipe')))
        self.assertNotIn('mass_g', res.data)
        self.assertEqual(str(Food.objects.get(pk=sauce.id).kcal), '100.0')
        self.assertEqual(self.client.get(f"{URL}{recipe['id']}/").data['kcal'], '200.0')

    def test_validation(self):
        post = lambda b: self.client.post(URL, b, format='json')  # noqa: E731
        self.assertEqual(post(self.body(ingredients=[])).status_code, 400)
        self.assertEqual(post(self.body(name=' ')).status_code, 400)
        # 10 g ulja u "5 g" jela je nemoguće (177 g masti na 100 g)
        res = post(self.body(mass_g='5'))
        self.assertEqual(res.status_code, 400)
        self.assertIn('mass_g', res.data)
        other = self.create()
        res = post(self.body(ingredients=[{'food_id': other['id'], 'grams': '100'}]))
        self.assertEqual(res.status_code, 400)

    def test_archived_food_is_rejected_as_a_new_ingredient(self):
        stale = Food.objects.create(owner=self.user, source='custom', name='Obrisano', kcal=100, archived_at=timezone.now())
        body = self.body(mass_g=None, ingredients=[{'food_id': str(stale.id), 'grams': '100'}])
        response = self.client.post(URL, body, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('food_id', response.data['ingredients'][0])
        self.assertFalse(Food.objects.filter(source=Food.Source.RECIPE).exists())

        recipe = self.create()
        change = self.client.patch(f"{URL}{recipe['id']}/", {'ingredients': body['ingredients']}, format='json')
        self.assertEqual(change.status_code, 400, change.data)
        self.assertEqual(self.client.get(f"{URL}{recipe['id']}/").data['kcal'], recipe['kcal'])

    def test_recipe_rechecks_food_values_after_earlier_validation(self):
        sauce = Food.objects.create(owner=self.user, source='custom', name='Sos', kcal=100)
        original = RecipeSerializer._locked_ingredients

        def update_just_before_lock(serializer, ingredients, **kwargs):
            # Simulate a concurrent edit committed after DRF validation but before
            # the recipe transaction acquired ingredient row locks.
            Food.objects.filter(pk=sauce.pk).update(kcal=200)
            return original(serializer, ingredients, **kwargs)

        with mock.patch.object(RecipeSerializer, '_locked_ingredients', update_just_before_lock):
            response = self.client.post(URL, self.body(
                mass_g=None, ingredients=[{'food_id': str(sauce.pk), 'grams': '100'}],
            ), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['kcal'], '200.0')

    def test_recipe_rechecks_archive_after_earlier_validation(self):
        sauce = Food.objects.create(owner=self.user, source='custom', name='Sos', kcal=100)
        original = RecipeSerializer._locked_ingredients

        def archive_just_before_lock(serializer, ingredients, **kwargs):
            Food.objects.filter(pk=sauce.pk).update(archived_at=timezone.now())
            return original(serializer, ingredients, **kwargs)

        with mock.patch.object(RecipeSerializer, '_locked_ingredients', archive_just_before_lock):
            response = self.client.post(URL, self.body(
                mass_g=None, ingredients=[{'food_id': str(sauce.pk), 'grams': '100'}],
            ), format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('ingredients', response.data)
        self.assertFalse(Food.objects.filter(source=Food.Source.RECIPE).exists())

    def test_metadata_only_edit_keeps_historical_archived_ingredient(self):
        sauce = Food.objects.create(owner=self.user, source='custom', name='Sos', kcal=100)
        recipe = self.create(mass_g=None, ingredients=[{'food_id': str(sauce.pk), 'grams': '100'}])
        Food.objects.filter(pk=sauce.pk).update(archived_at=timezone.now())
        response = self.client.patch(f"{URL}{recipe['id']}/", {'name': 'Isti recept'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['kcal'], '100.0')

    def test_unchanged_historical_archived_ingredients_stay_editable_via_partial_update(self):
        sauce = Food.objects.create(owner=self.user, source=Food.Source.CUSTOM, name='Old sauce', kcal='100')
        recipe = self.create(mass_g=None, servings=1, ingredients=[{'food_id': str(sauce.pk), 'grams': '100'}])
        Food.objects.filter(pk=sauce.pk).update(archived_at=timezone.now())
        result = self.client.patch(
            f"{URL}{recipe['id']}/",
            {'name': 'Renamed', 'servings': 2, 'mass_g': '200'},
            format='json',
        )
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['name'], 'Renamed')
        self.assertEqual(result.data['servings'], 2)
        self.assertEqual(result.data['kcal'], '50.0')
        self.assertEqual(result.data['ingredients'][0]['food']['id'], str(sauce.pk))

    def test_legacy_put_keeps_identical_archived_ingredient_list(self):
        """Older APKs send the full list even when only editing the recipe metadata."""
        sauce = Food.objects.create(owner=self.user, source=Food.Source.CUSTOM, name='Old sauce', kcal=100)
        recipe = self.create(
            mass_g=None, servings=1,
            ingredients=[{'food_id': str(sauce.pk), 'grams': '100', 'portion_name': 'Kašika'}],
        )
        old_ids = list(Food.objects.get(pk=recipe['id']).ingredients.values_list('pk', flat=True))
        Food.objects.filter(pk=sauce.pk).update(archived_at=timezone.now())
        response = self.client.put(f"{URL}{recipe['id']}/", self.body(
            id=recipe['id'], name='Updated from old APK', mass_g='200', servings=2,
            ingredients=[{'food_id': str(sauce.pk), 'grams': '100.0', 'portion_name': 'Kašika'}],
        ), format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data['name'], response.data['servings'], response.data['kcal']),
                         ('Updated from old APK', 2, '50.0'))
        self.assertEqual(list(Food.objects.get(pk=recipe['id']).ingredients.values_list('pk', flat=True)), old_ids)

    def test_legacy_put_rejects_changed_or_new_archived_ingredients(self):
        archived = Food.objects.create(owner=self.user, source=Food.Source.CUSTOM, name='Archived', kcal=100)
        extra = Food.objects.create(owner=self.user, source=Food.Source.CUSTOM, name='Extra archived', kcal=200)
        recipe = self.create(mass_g=None, ingredients=[{'food_id': str(archived.pk), 'grams': '100', 'portion_name': ''}])
        Food.objects.filter(pk__in=[archived.pk, extra.pk]).update(archived_at=timezone.now())
        variants = (
            [{'food_id': str(archived.pk), 'grams': '101', 'portion_name': ''}],
            [{'food_id': str(archived.pk), 'grams': '100', 'portion_name': 'Changed'}],
            [{'food_id': str(extra.pk), 'grams': '100', 'portion_name': ''}],
            [{'food_id': str(archived.pk), 'grams': '100', 'portion_name': ''},
             {'food_id': str(extra.pk), 'grams': '20', 'portion_name': ''}],
        )
        for ingredients in variants:
            with self.subTest(ingredients=ingredients):
                response = self.client.put(f"{URL}{recipe['id']}/", self.body(
                    id=recipe['id'], name='Must not save', mass_g=None, ingredients=ingredients,
                ), format='json')
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(Food.objects.get(pk=recipe['id']).name, 'Pirinač na ulju')
                self.assertEqual(
                    list(Food.objects.get(pk=recipe['id']).ingredients.values_list('food_id', flat=True)),
                    [archived.pk],
                )
        # A new recipe has no historical grandfathered list.
        response = self.client.post(URL, self.body(
            mass_g=None, ingredients=[{'food_id': str(archived.pk), 'grams': '100'}],
        ), format='json')
        self.assertEqual(response.status_code, 400, response.data)

    def test_legacy_put_rejects_archived_ingredient_of_other_user(self):
        other = User.objects.create_user('archive-other@example.test', 'jaka-lozinka-123')
        private = Food.objects.create(owner=other, source=Food.Source.CUSTOM, name='Private', kcal=100, archived_at=timezone.now())
        recipe = self.create()
        response = self.client.put(f"{URL}{recipe['id']}/", self.body(
            id=recipe['id'], ingredients=[{'food_id': str(private.pk), 'grams': '100'}],
        ), format='json')
        self.assertEqual(response.status_code, 400, response.data)

    def test_legacy_put_rechecks_current_list_after_replacement(self):
        old = Food.objects.create(owner=self.user, source=Food.Source.CUSTOM, name='Old', kcal=100)
        newer = Food.objects.create(owner=self.user, source=Food.Source.CUSTOM, name='New', kcal=150)
        recipe = self.create(mass_g=None, ingredients=[{'food_id': str(old.pk), 'grams': '100', 'portion_name': ''}])
        Food.objects.filter(pk=old.pk).update(archived_at=timezone.now())
        real_lock = RecipeSerializer._locked_ingredients

        def replace_between_validation_and_recipe_lock(serializer, ingredients, **kwargs):
            fresh = real_lock(serializer, ingredients, **kwargs)
            # Simulate a replacement committed after the older client validated
            # its payload, but before that request acquired the recipe lock.
            Food.objects.get(pk=recipe['id']).ingredients.update(food=newer)
            return fresh

        with mock.patch.object(RecipeSerializer, '_locked_ingredients', replace_between_validation_and_recipe_lock):
            response = self.client.put(f"{URL}{recipe['id']}/", self.body(
                id=recipe['id'], name='Stale edit', mass_g=None,
                ingredients=[{'food_id': str(old.pk), 'grams': '100', 'portion_name': ''}],
            ), format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('ingredients', response.data)
        self.assertEqual(Food.objects.get(pk=recipe['id']).name, 'Pirinač na ulju')

    def test_recipe_values_cannot_be_overwritten_through_foods(self):
        recipe = self.create()
        res = self.client.patch(f"/api/nutrition/foods/{recipe['id']}/", {'kcal': '10'}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_idempotent_private_and_delete_archives(self):
        body = self.body(id=str(uuid.uuid4()))
        self.client.post(URL, body, format='json')
        self.assertEqual(self.client.post(URL, body, format='json').status_code, 200)
        self.assertEqual(Food.objects.filter(source='recipe').count(), 1)

        other = User.objects.create_user('c@d.rs', 'jaka-lozinka-123')
        self.client.force_authenticate(other)
        self.assertEqual(self.client.get(URL).data, [])
        self.assertEqual(self.client.delete(f"{URL}{body['id']}/").status_code, 404)

        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.delete(f"{URL}{body['id']}/").status_code, 204)
        self.assertEqual(self.client.get(URL).data, [])
        self.assertIsNotNone(Food.objects.get(pk=body['id']).archived_at)

    def test_retry_changed_post_updates_recipe_with_validation(self):
        recipe_id = str(uuid.uuid4())
        body = self.body(id=recipe_id, name='Prva')
        first = self.client.post(URL, body, format='json')
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(self.client.post(URL, body, format='json').status_code, 200)

        changed = self.body(id=recipe_id, name='Izmenjena', mass_g='400')
        second = self.client.post(URL, changed, format='json')
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(second.data['name'], 'Izmenjena')
        self.assertEqual(second.data['kcal'], '204.6')
        self.assertEqual(Food.objects.filter(source=Food.Source.RECIPE).count(), 1)

        invalid = self.client.post(URL, self.body(id=recipe_id, mass_g='5'), format='json')
        self.assertEqual(invalid.status_code, 400, invalid.data)
        self.assertEqual(Food.objects.get(pk=recipe_id).name, 'Izmenjena')

    def test_retry_recipe_post_cannot_mutate_regular_food_or_archived_recipe(self):
        custom = Food.objects.create(owner=self.user, source=Food.Source.CUSTOM, name='Custom', kcal=250)
        collide = self.client.post(URL, self.body(id=str(custom.id), name='Should not overwrite'), format='json')
        self.assertEqual(collide.status_code, 409, collide.data)
        custom.refresh_from_db()
        self.assertEqual((custom.name, custom.source), ('Custom', Food.Source.CUSTOM))
        recipe_id = self.create()['id']
        self.assertEqual(self.client.delete(f'{URL}{recipe_id}/').status_code, 204)
        self.assertEqual(self.client.post(URL, self.body(id=recipe_id, name='Revive'), format='json').status_code, 409)

    def test_deleting_account_removes_recipes_and_own_foods(self):
        sauce = Food.objects.create(owner=self.user, source='custom', name='Sos', kcal=100)
        self.create(ingredients=[{'food_id': str(sauce.id), 'grams': '100'}], mass_g=None)
        self.user.delete()
        self.assertFalse(Food.objects.filter(owner__isnull=False).exists())

    def test_edit_recipe_cannot_overwrite_shared_or_another_users_food(self):
        other = User.objects.create_user('other@example.test', 'jaka-lozinka-123')
        private_food = Food.objects.create(
            owner=other, source=Food.Source.CUSTOM, name='Other private food', kcal=120,
        )
        for victim in (self.rice, private_food):
            for method in ('patch', 'put'):
                with self.subTest(victim=str(victim.pk), method=method):
                    own_recipe = self.create()
                    original_victim = Food.objects.get(pk=victim.pk)
                    original_owner = original_victim.owner_id
                    original_source = original_victim.source
                    original_name = original_victim.name
                    body = {'id': str(victim.pk), 'name': 'Updated own recipe'}
                    if method == 'put':
                        body = self.body(id=str(victim.pk), name='Updated own recipe')
                    result = getattr(self.client, method)(
                        f"{URL}{own_recipe['id']}/", body, format='json',
                    )
                    self.assertEqual(result.status_code, 200, result.data)
                    self.assertEqual(result.data['id'], own_recipe['id'])
                    own = Food.objects.get(pk=own_recipe['id'])
                    self.assertEqual(own.owner_id, self.user.pk)
                    self.assertEqual(own.source, Food.Source.RECIPE)
                    self.assertEqual(own.name, 'Updated own recipe')
                    untouched = Food.objects.get(pk=victim.pk)
                    self.assertEqual(untouched.owner_id, original_owner)
                    self.assertEqual(untouched.source, original_source)
                    self.assertEqual(untouched.name, original_name)

    def test_exotic_unicode_recipe_name_is_rejected_without_inserting_row(self):
        from core.text import normalize_search
        exotic = '\ufdfa' * 100
        self.assertGreater(len(normalize_search(exotic)), 600)
        response = self.client.post(URL, self.body(name=exotic), format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('name', response.data)
        self.assertFalse(Food.objects.filter(owner=self.user, source=Food.Source.RECIPE, name=exotic).exists())
