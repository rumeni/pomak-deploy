import uuid

from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from coaching.models import CoachConnection, MealPlanItem, NutritionTemplate, WeeklyNutritionAssignment
from nutrition.models import Food, MealEntry


class WeeklyNutritionTestCase(APITestCase):
    def setUp(self):
        self.coach = User.objects.create_user('weekly-coach@example.test', 'strong-password-123')
        self.coach.profile.is_coach = True
        self.coach.profile.save()
        self.athlete = User.objects.create_user('weekly-athlete@example.test', 'strong-password-123')
        self.connection = CoachConnection.objects.create(coach=self.coach, client=self.athlete, coach_sets_nutrition=True)
        self.food = Food.objects.get(slug='oats')
        self.item = {'weekday': 0, 'meal': 'breakfast', 'food_id': str(self.food.pk), 'grams': '60'}
        self.url = f'/api/coach/clients/{self.athlete.pk}/nutrition-weeks/2026-12-07/'
        self.templates = '/api/coach/nutrition-templates/'
        self.mine = '/api/coach/nutrition-weeks/2026-12-07/'
        self.client.force_authenticate(self.coach)

    def assign(self, items, expected=None, request_id=None):
        return self.client.put(self.url, {
            'connection_id': str(self.connection.pk), 'items': items,
            'expected_revision': expected, 'request_id': str(request_id or uuid.uuid4()),
        }, format='json')


class WeeklyNutritionTests(WeeklyNutritionTestCase):
    def test_independent_week_and_template(self):
        res = self.client.post(self.templates, {'id': str(uuid.uuid4()), 'name': 'Week A', 'items': [self.item]}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(self.assign([self.item, {**self.item, 'weekday': 6, 'grams': '90'}]).status_code, 200)
        url = self.templates + res.data['id'] + '/'
        self.assertEqual(self.client.put(url, {'name': 'Week B', 'items': [{**self.item, 'grams': '120'}]}, format='json').status_code, 200)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.client.force_authenticate(self.athlete)
        self.assertEqual([i['grams'] for i in self.client.get(self.mine).data['items']], ['60.0', '90.0'])
        # The same plan every week.
        self.assertEqual(len(self.client.get('/api/coach/nutrition-weeks/2026-12-14/').data['items']), 2)
        self.assertIsNone(self.client.get('/api/coach/meal-plan/').data)
        self.assertEqual(MealEntry.objects.count(), 0)

    def test_consent_and_validation(self):
        self.assertEqual(self.assign([{**self.item, 'weekday': 7}]).status_code, 400)
        own = Food.objects.create(owner=self.coach, source='custom', name='Private', kcal=100)
        self.assertEqual(self.assign([{**self.item, 'food_id': str(own.pk)}]).status_code, 400)
        self.assertEqual(self.assign([self.item]).status_code, 200)
        self.connection.coach_sets_nutrition = False
        self.connection.save()
        self.assertEqual(self.assign([self.item]).status_code, 400)
        self.assertEqual(self.client.get(self.url).data['items'], [])
        self.client.force_authenticate(self.athlete)
        self.assertIsNone(self.client.get(self.mine).data)
        self.assertEqual(self.client.get(self.templates).status_code, 403)
        self.assertEqual(NutritionTemplate.objects.count(), 0)

    def test_stale_publication_and_retry_cannot_overwrite_newer_week(self):
        request_id = uuid.uuid4()
        first = self.assign([self.item], request_id=request_id)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(first.data['revision'], str(request_id))
        retry = self.assign([self.item], request_id=request_id)
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertEqual(retry.data['updated_at'], first.data['updated_at'])
        self.assertEqual(self.assign([{**self.item, 'grams': '70'}], request_id=request_id).status_code, 409)
        newer = self.assign([{**self.item, 'grams': '90'}], expected=first.data['revision'])
        self.assertEqual(newer.status_code, 200, newer.data)
        self.assertEqual(self.assign([self.item], request_id=request_id).status_code, 409)
        self.assertEqual(self.assign([self.item], expected=first.data['revision']).status_code, 409)
        self.assertEqual(self.client.get(self.url).data['items'][0]['grams'], '90.0')

    def test_template_create_retry_is_idempotent_and_owner_scoped(self):
        body = {'id': str(uuid.uuid4()), 'name': 'Week A', 'items': [self.item]}
        self.assertEqual(self.client.post(self.templates, body, format='json').status_code, 201)
        self.assertEqual(self.client.post(self.templates, body, format='json').status_code, 200)
        self.assertEqual(self.client.post(self.templates, {**body, 'name': 'Changed'}, format='json').status_code, 409)
        other = User.objects.create_user('weekly-other@example.test', 'strong-password-123')
        other.profile.is_coach = True
        other.profile.save()
        self.client.force_authenticate(other)
        self.assertEqual(self.client.post(self.templates, body, format='json').status_code, 409)
        self.assertEqual(self.client.get(self.templates).data, [])
        self.assertEqual(NutritionTemplate.objects.count(), 1)

    def test_alternatives_are_validated_and_returned_to_athlete(self):
        other_food = Food.objects.get(slug='milk-2')
        option = {'food_id': str(other_food.pk), 'grams': '200'}
        invalid = [
            {'food_id': str(self.food.pk), 'grams': '20'},
            {**option, 'grams': '0'},
            {**option, 'food_id': str(uuid.uuid4())},
        ]
        for bad in invalid:
            self.assertEqual(self.assign([{**self.item, 'alternatives': [bad]}]).status_code, 400)
        self.assertEqual(self.assign([{**self.item, 'alternatives': [option, option]}]).status_code, 400)
        self.assertEqual(self.assign([{**self.item, 'alternatives': [option] * 4}]).status_code, 400)
        own = Food.objects.create(owner=self.coach, source='custom', name='Private alternative', kcal=100)
        self.assertEqual(self.assign([{**self.item, 'alternatives': [{**option, 'food_id': str(own.pk)}]}]).status_code, 400)
        published = self.assign([{**self.item, 'alternatives': [option]}])
        self.assertEqual(published.status_code, 200, published.data)
        self.client.force_authenticate(self.athlete)
        row = self.client.get(self.mine).data['items'][0]
        self.assertEqual(row['food']['id'], str(self.food.pk))
        self.assertEqual(row['alternatives'][0]['food']['id'], str(other_food.pk))
        self.assertEqual(row['alternatives'][0]['grams'], '200.0')
        other_food.archived_at = other_food.created_at
        other_food.save()
        self.assertIsNone(self.client.get(self.mine).data['items'][0]['alternatives'][0]['food'])
        self.assertEqual(MealEntry.objects.count(), 0)

    def test_empty_alternatives_keep_legacy_retry_compatible(self):
        request_id = uuid.uuid4()
        initial = self.assign([self.item], request_id=request_id)
        self.assertEqual(initial.status_code, 200)
        retry = self.assign([{**self.item, 'alternatives': []}], request_id=request_id)
        self.assertEqual(retry.status_code, 200)
        self.assertEqual(retry.data['revision'], initial.data['revision'])


class CoachPlanTests(WeeklyNutritionTestCase):
    """One plan, sent by the coach and read by the client."""

    PLAN = '/api/coach/nutrition-plan/'
    OWN = '/api/nutrition/meal-plan/days/0/breakfast/'

    def send(self, items, expected=None):
        self.client.force_authenticate(self.coach)
        response = self.client.put(f'/api/coach/clients/{self.athlete.pk}/nutrition-plan/', {
            'connection_id': str(self.connection.pk), 'items': items, 'expected_revision': expected, 'request_id': str(uuid.uuid4()),
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.client.force_authenticate(self.athlete)
        return response.data

    def mine_now(self):
        self.client.force_authenticate(self.athlete)
        return self.client.get(self.PLAN).data

    def test_a_new_plan_replaces_the_old_one_and_is_announced_until_seen(self):
        self.assertIsNone(self.mine_now()['plan'])
        MealPlanItem.objects.create(connection=self.connection, meal='lunch', position=0, food=self.food, grams=50)
        self.assertEqual(len(self.mine_now()['plan']['items']), 7)  # an earlier "every day" plan is a week of it
        first = self.send([{**self.item, 'meal_name': 'Ovsena kaša'}])
        self.assertFalse(MealPlanItem.objects.exists())
        plan = self.mine_now()['plan']
        self.assertEqual((plan['new'], plan['items'][0]['meal_name']), (True, 'Ovsena kaša'))
        self.assertEqual(self.client.post(f'{self.PLAN}seen/', {'revision': plan['revision']}, format='json').status_code, 204)
        self.assertFalse(self.mine_now()['plan']['new'])

        self.send([{**self.item, 'weekday': 3}], expected=first['revision'])
        self.assertEqual(WeeklyNutritionAssignment.objects.count(), 1)
        plan = self.mine_now()['plan']
        self.assertEqual((plan['new'], [i['weekday'] for i in plan['items']]), (True, [3]))
        self.send([], expected=plan['revision'])
        self.assertIsNone(self.mine_now()['plan'])
        self.assertIsNone(self.client.get('/api/coach/nutrition-weeks/2026-12-14/').data)

    def test_taking_a_plan_away_can_be_repeated_and_stops_an_older_edit(self):
        first = self.send([self.item])
        self.client.force_authenticate(self.coach)
        url = f'/api/coach/clients/{self.athlete.pk}/nutrition-plan/'
        body = {'connection_id': str(self.connection.pk), 'items': [], 'expected_revision': first['revision'], 'request_id': str(uuid.uuid4())}
        for _attempt in range(2):
            response = self.client.put(url, body, format='json')
            self.assertEqual((response.status_code, response.data['assigned'], response.data['revision']), (200, False, body['request_id']))
        # An editor opened before the first plan knows of no revision.
        stale = {**body, 'items': [self.item], 'expected_revision': None, 'request_id': str(uuid.uuid4())}
        self.assertEqual(self.client.put(url, stale, format='json').status_code, 409)
        self.send([self.item], expected=body['request_id'])

    def test_a_coachs_own_food_is_sent_with_its_values(self):
        manual = {'weekday': 1, 'meal': 'dinner', 'meal_name': 'Obrok 1', 'name': 'Domaći namaz', 'grams': '30', 'kcal': '120', 'protein_g': '4'}
        self.send([manual])
        row = self.mine_now()['plan']['items'][0]
        self.assertEqual((row['food'], row['name'], row['kcal'], row['grams'], row['fat_g']), (None, 'Domaći namaz', '120.0', '30.0', None))
        self.client.force_authenticate(self.coach)
        url = f'/api/coach/clients/{self.athlete.pk}/nutrition-plan/'
        body = {'connection_id': str(self.connection.pk), 'expected_revision': None, 'request_id': str(uuid.uuid4())}
        for bad in ({**manual, 'name': ''}, {**manual, 'kcal': None}, {'weekday': 1, 'meal': 'dinner', 'food_id': str(self.food.pk)}):
            self.assertEqual(self.client.put(url, {**body, 'items': [bad]}, format='json').status_code, 400)

    def test_a_client_cannot_change_his_plan_while_his_coach_guides_nutrition(self):
        self.client.force_authenticate(self.athlete)
        saved = self.client.post('/api/nutrition/saved-meals/', {
            'name': 'Obrok 1', 'items': [{'food_id': str(self.food.pk), 'grams': '60', 'portion_name': ''}]}, format='json').data
        body = {'saved_meal_id': saved['id']}
        for url in (self.OWN, '/api/nutrition/meal-plan/slots/2026-12-14/breakfast/'):
            self.assertEqual(self.client.put(url, body, format='json').status_code, 403)
            self.assertEqual(self.client.delete(url).status_code, 403)
        # A coach who is only for training decides nothing here.
        self.connection.coach_sets_nutrition = False
        self.connection.save()
        self.assertEqual(self.client.put(self.OWN, body, format='json').status_code, 200)
        self.assertEqual({k: self.mine_now()[k] for k in ('connected', 'allowed', 'plan')}, {'connected': True, 'allowed': False, 'plan': None})
        self.connection.ended_at = timezone.now()
        self.connection.save()
        self.assertEqual(self.client.put(self.OWN, body, format='json').status_code, 200)
        self.assertFalse(self.mine_now()['connected'])

    def test_nobody_else_can_mark_it_seen(self):
        self.send([self.item])
        revision = self.mine_now()['plan']['revision']
        self.client.force_authenticate(self.coach)
        self.client.post(f'{self.PLAN}seen/', {'revision': revision}, format='json')
        self.assertTrue(self.mine_now()['plan']['new'])
