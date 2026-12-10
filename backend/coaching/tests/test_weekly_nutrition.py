from rest_framework.test import APITestCase

from accounts.models import User
from coaching.models import CoachConnection, NutritionTemplate
from nutrition.models import Food, MealEntry


class WeeklyNutritionTests(APITestCase):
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

    def assign(self, items):
        return self.client.put(self.url, {'connection_id': str(self.connection.pk), 'items': items}, format='json')

    def test_independent_week_and_template(self):
        res = self.client.post(self.templates, {'name': 'Week A', 'items': [self.item]}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(self.assign([self.item, {**self.item, 'weekday': 6, 'grams': '90'}]).status_code, 200)
        url = self.templates + res.data['id'] + '/'
        self.assertEqual(self.client.put(url, {'name': 'Week B', 'items': [{**self.item, 'grams': '120'}]}, format='json').status_code, 200)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.client.force_authenticate(self.athlete)
        self.assertEqual([i['grams'] for i in self.client.get(self.mine).data['items']], ['60.0', '90.0'])
        self.assertIsNone(self.client.get('/api/coach/nutrition-weeks/2026-12-14/').data)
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
