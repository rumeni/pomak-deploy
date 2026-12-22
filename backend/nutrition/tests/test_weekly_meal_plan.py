import uuid

from rest_framework.test import APITestCase

from accounts.models import User
from coaching.models import CoachConnection
from nutrition.models import Food, MealEntry, SavedMeal, WeekPlanSlot


class WeeklyMealPlanTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('planner@example.com', 'strong-password-123')
        self.other = User.objects.create_user('other@example.com', 'strong-password-123')
        self.saved = SavedMeal.objects.create(owner=self.user, name='Breakfast')
        self.foreign = SavedMeal.objects.create(owner=self.other, name='Private meal')
        self.client.force_authenticate(self.user)

    def slot(self, date='2026-12-07', meal='breakfast'):
        return f'/api/nutrition/meal-plan/slots/{date}/{meal}/'

    def put(self, saved=None, date='2026-12-07', meal='breakfast'):
        return self.client.put(self.slot(date, meal), {'saved_meal_id': str((saved or self.saved).pk)}, format='json')

    def week(self, date='2026-12-07'):
        return self.client.get(f'/api/nutrition/meal-plan/weeks/{date}/')

    def test_week_is_bounded_and_planning_does_not_log_food(self):
        self.assertEqual(self.put().status_code, 200)
        self.assertEqual(self.put().status_code, 200)
        self.assertEqual(self.put(date='2026-12-13', meal='dinner').status_code, 200)
        self.assertEqual(self.put(date='2026-12-14').status_code, 200)
        # The same Monday breakfast, whichever week an older app names.
        self.assertEqual(WeekPlanSlot.objects.count(), 2)
        self.assertEqual([s['date'] for s in self.week('2026-12-21').data], ['2026-12-21', '2026-12-27'])
        self.assertEqual(MealEntry.objects.count(), 0)
        self.assertEqual(self.week('2026-12-08').status_code, 400)
        self.assertEqual(self.put(date='not-a-date').status_code, 400)
        self.assertEqual(self.put(meal='brunch').status_code, 400)

    def test_replace_remove_and_saved_meal_delete(self):
        self.put()
        replacement = SavedMeal.objects.create(owner=self.user, name='Lunch')
        self.assertEqual(self.put(replacement).data['saved_meal_id'], str(replacement.pk))
        self.assertEqual(WeekPlanSlot.objects.count(), 1)
        self.assertEqual(self.client.delete(self.slot()).status_code, 204)
        self.assertEqual(self.client.delete(self.slot()).status_code, 204)
        self.put(replacement)
        self.assertEqual(self.client.delete(f'/api/nutrition/saved-meals/{replacement.pk}/').status_code, 204)
        self.assertEqual(self.week().data, [])
        self.assertEqual(self.put(replacement).status_code, 400)

    def test_other_accounts_cannot_read_write_or_remove_slots(self):
        self.assertEqual(self.put(self.foreign).status_code, 400)
        self.put()
        self.client.force_authenticate(self.other)
        self.assertEqual(self.week().data, [])
        self.assertEqual(self.put(self.saved).status_code, 400)
        self.assertEqual(self.client.delete(self.slot()).status_code, 204)
        self.assertEqual(self.put(self.foreign).status_code, 200)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.week().data[0]['saved_meal_id'], str(self.saved.pk))


class WeekPlanTests(APITestCase):
    URL = '/api/nutrition/meal-plan/'

    def setUp(self):
        self.user = User.objects.create_user('week@example.com', 'strong-password-123')
        self.other = User.objects.create_user('other-week@example.com', 'strong-password-123')
        self.client.force_authenticate(self.user)
        self.food = Food.objects.create(source='expert', name='Probni ovas', kcal='380', protein_g='13', carbs_g='60', fat_g='7')
        self.oats, self.rice = self.meal('Ovsena'), self.meal('Pirinač')

    def meal(self, name):
        response = self.client.post('/api/nutrition/saved-meals/', self.body(name), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def body(self, name, grams='60'):
        return {'name': name, 'items': [{'food_id': str(self.food.pk), 'grams': grams, 'portion_name': ''}]}

    def plan(self, weekday, meal, saved):
        return self.client.put(f'{self.URL}days/{weekday}/{meal}/', {'saved_meal_id': saved['id']}, format='json')

    def slots(self):
        return [(s['weekday'], s['meal'], s['saved_meal_id']) for s in self.client.get(self.URL).data]

    def test_days_of_the_week(self):
        self.assertEqual(self.plan(0, 'breakfast', self.oats).status_code, 200)
        self.assertEqual(self.plan(0, 'breakfast', self.rice).status_code, 200)
        self.assertEqual(self.plan(6, 'dinner', self.oats).status_code, 200)
        self.assertEqual(self.slots(), [(0, 'breakfast', self.rice['id']), (6, 'dinner', self.oats['id'])])
        self.assertEqual(self.client.delete(f'{self.URL}days/6/dinner/').status_code, 204)
        self.assertEqual(len(self.slots()), 1)
        self.assertEqual(self.plan(7, 'dinner', self.oats).status_code, 400)
        self.assertEqual(self.plan(1, 'brunch', self.oats).status_code, 400)
        self.assertFalse(MealEntry.objects.exists())
        self.client.force_authenticate(self.other)
        self.assertEqual(self.slots(), [])
        self.assertEqual(self.plan(0, 'lunch', self.oats).status_code, 400)

    def test_deleting_a_meal_can_be_undone_with_its_place_in_the_plan(self):
        self.plan(0, 'breakfast', self.oats)
        url = f"/api/nutrition/saved-meals/{self.oats['id']}/"
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.slots(), [])
        self.assertEqual(len(self.client.get('/api/nutrition/saved-meals/').data), 1)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post(f'{url}restore/').status_code, 404)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.post(f'{url}restore/').data['name'], 'Ovsena')
        self.assertEqual(len(self.slots()), 1)

    def test_editing_a_meal_is_guarded_by_its_revision(self):
        url = f"/api/nutrition/saved-meals/{self.oats['id']}/"
        body = {**self.body('Veća ovsena', '90'), 'revision': self.oats['updated_at']}
        response = self.client.put(url, body, format='json')
        self.assertEqual((response.status_code, response.data['items'][0]['grams']), (200, '90.0'))
        self.assertEqual(self.client.put(url, body, format='json').status_code, 200)  # the same request again
        self.assertEqual(self.client.put(url, {**body, 'name': 'Druga'}, format='json').status_code, 409)
        # A food withdrawn since stays in the meal, but cannot be put into another one.
        Food.objects.filter(pk=self.food.pk).update(archived_at='2026-12-14T00:00:00Z')
        body = {**self.body('Ovsena 2'), 'revision': self.client.get(url).data['updated_at']}
        self.assertEqual(self.client.put(url, body, format='json').status_code, 200)
        self.assertEqual(self.client.post('/api/nutrition/saved-meals/', self.body('Nova'), format='json').status_code, 400)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.put(url, body, format='json').status_code, 404)

    def test_the_week_in_use_becomes_the_plan(self):
        from datetime import date
        from importlib import import_module
        chosen = import_module('nutrition.migrations.0016_fill_week_plan').chosen_week
        a, b, c = date(2026, 11, 30), date(2026, 12, 14), date(2026, 12, 21)
        self.assertEqual([chosen({a, b, c}, b), chosen({a, c}, b), chosen({a}, b)], [b, c, a])


class ImportedPlanTests(APITestCase):
    URL = '/api/nutrition/meal-plan/import/'

    def setUp(self):
        self.user = User.objects.create_user('importer@example.com', 'strong-password-123')
        self.food = Food.objects.filter(owner__isnull=True, archived_at__isnull=True).first()
        self.client.force_authenticate(self.user)

    def body(self):
        ids = [str(uuid.uuid4()), str(uuid.uuid4())]
        return {
            'meals': [
                {'id': ids[0], 'name': 'Obrok 1', 'items': [{'food_id': str(self.food.pk), 'grams': '100', 'portion_name': ''}]},
                {'id': ids[1], 'name': 'Obrok 2', 'items': [{'name': 'Salata po želji', 'kcal': '0'}]},
            ],
            'slots': [{'weekday': 0, 'meal': 'breakfast', 'saved_meal_id': ids[0]}, {'weekday': 3, 'meal': 'breakfast', 'saved_meal_id': ids[0]},
                      {'weekday': 3, 'meal': 'lunch', 'saved_meal_id': ids[1]}],
        }

    def post(self, body):
        return self.client.post(self.URL, body, format='json')

    def test_replaces_the_week_once(self):
        old = SavedMeal.objects.create(owner=self.user, name='Staro')
        WeekPlanSlot.objects.create(owner=self.user, weekday=6, meal='dinner', saved_meal=old)
        body = self.body()
        for _attempt in range(2):
            response = self.post(body)
            self.assertEqual(response.status_code, 200, response.data)
            self.assertCountEqual(response.data, body['slots'])
        self.assertEqual(SavedMeal.objects.filter(owner=self.user).count(), 3)
        meals = {m['name']: m for m in self.client.get('/api/nutrition/saved-meals/').data}
        self.assertEqual((meals['Obrok 1']['items'][0]['food']['id'], meals['Obrok 2']['items'][0]['kcal']), (str(self.food.pk), '0.0'))

    def test_all_or_nothing(self):
        body = self.body()
        body['meals'][1]['items'] = [{'food_id': str(uuid.uuid4()), 'grams': '100'}]
        self.assertEqual(self.post(body).status_code, 400)
        missing = self.body()
        missing['slots'][0]['saved_meal_id'] = str(uuid.uuid4())
        self.assertEqual(self.post(missing).status_code, 400)
        twice = self.body()
        twice['slots'][2]['meal'] = 'breakfast'
        self.assertEqual(self.post(twice).status_code, 400)
        taken = self.body()
        foreign = SavedMeal.objects.create(owner=User.objects.create_user('x@example.com', 'strong-password-123'), name='Tuđe')
        taken['meals'][0]['id'] = taken['slots'][0]['saved_meal_id'] = taken['slots'][1]['saved_meal_id'] = str(foreign.pk)
        self.assertEqual(self.post(taken).status_code, 400)
        self.assertFalse(SavedMeal.objects.filter(owner=self.user).exists() or WeekPlanSlot.objects.exists())

    def test_not_while_a_coach_decides_the_plan(self):
        coach = User.objects.create_user('c@example.com', 'strong-password-123')
        connection = CoachConnection.objects.create(coach=coach, client=self.user, coach_sets_nutrition=True)
        self.assertEqual(self.post(self.body()).status_code, 403)
        connection.coach_sets_nutrition = False
        connection.save()
        self.assertEqual(self.post(self.body()).status_code, 200)

    def test_the_whole_catalogue_can_be_asked_for(self):
        self.assertEqual(len(self.client.get('/api/nutrition/foods/').data), 50)
        self.assertEqual(len(self.client.get('/api/nutrition/foods/?all=1').data), Food.objects.filter(owner__isnull=True, archived_at__isnull=True, catalog_hidden=False).count())
