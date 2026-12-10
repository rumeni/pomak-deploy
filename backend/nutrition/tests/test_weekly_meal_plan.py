from rest_framework.test import APITestCase

from accounts.models import User
from nutrition.models import MealEntry, PlannedMeal, SavedMeal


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
        self.assertEqual(PlannedMeal.objects.count(), 3)
        self.assertEqual(len(self.week().data), 2)
        self.assertEqual(MealEntry.objects.count(), 0)
        self.assertEqual(self.week('2026-12-08').status_code, 400)
        self.assertEqual(self.put(date='not-a-date').status_code, 400)
        self.assertEqual(self.put(meal='brunch').status_code, 400)

    def test_replace_remove_and_saved_meal_delete(self):
        self.put()
        replacement = SavedMeal.objects.create(owner=self.user, name='Lunch')
        self.assertEqual(self.put(replacement).data['saved_meal_id'], str(replacement.pk))
        self.assertEqual(PlannedMeal.objects.count(), 1)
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
