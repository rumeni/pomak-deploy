from rest_framework.test import APITestCase

from accounts.models import User
from training.data.kal_catalog import ROWS, VARIANTS
from training.models import Exercise


class KalFullCatalogueTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(User.objects.create_user('kal-exercises@example.com', 'strong-password-123'))

    def test_every_source_row_maps_to_active_exercise(self):
        self.assertEqual(len(ROWS), 187)
        self.assertEqual([r['row'] for r in ROWS], list(range(1, 188)))
        for row in ROWS:
            with self.subTest(row=row['row']):
                exercise = Exercise.objects.get(slug=row['slug'], owner__isnull=True)
                self.assertIsNone(exercise.archived_at)
                self.assertTrue(exercise.name_en and exercise.instructions and exercise.instructions_en)
        for variant in VARIANTS:
            exercise = Exercise.objects.get(slug=variant['slug'])
            self.assertEqual(exercise.unilateral, variant['unilateral'])
            self.assertEqual(exercise.load_mode, variant['load_mode'])

    def test_category_filters_preserve_multiple_memberships(self):
        url = '/api/training/exercises/'
        response = self.client.get(url, {'muscle': 'chest', 'focus': 'upper_chest', 'joint': 'compound'})
        self.assertEqual(response.status_code, 200)
        self.assertIn('single-arm-incline-dumbbell-press', [row['slug'] for row in response.data])
        for muscle, focus in [('back', 'back_thickness'), ('shoulders', 'rear_delts')]:
            response = self.client.get(url, {'muscle': muscle, 'focus': focus})
            self.assertIn('reverse-cable-fly', [row['slug'] for row in response.data])
