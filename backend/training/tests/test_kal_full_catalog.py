from importlib import import_module
from types import SimpleNamespace

from django.apps import apps
from django.db import connection
from rest_framework.test import APITestCase

from accounts.models import User
from training.data.kal_catalog import ROWS, VARIANTS
from training.models import Exercise, Routine, RoutineExercise


class KalFullCatalogueTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('kal-exercises@example.com', 'strong-password-123')
        self.client.force_authenticate(self.user)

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

    def test_trapezius_memberships_in_api(self):
        url = '/api/training/exercises/'
        shrugs = {'shrug', 'barbell-shrug'}
        upright = {'upright-row', 'dumbbell-upright-row', 'cable-upright-row'}

        def slugs(**filters):
            response = self.client.get(url, filters)
            self.assertEqual(response.status_code, 200, response.data)
            return {row['slug'] for row in response.data}

        self.assertTrue(shrugs <= slugs(muscle='back', focus='back_thickness', joint='isolation'))
        self.assertTrue(upright <= slugs(muscle='back', focus='back_thickness', joint='compound'))
        self.assertTrue(shrugs.isdisjoint(slugs(muscle='shoulders')))
        self.assertTrue(upright <= slugs(muscle='shoulders', focus='side_delts'))

    def test_trapezius_migration_preserves_exercise_identity_and_editor_values(self):
        shrug = Exercise.objects.get(slug='shrug')
        row = Exercise.objects.get(slug='upright-row')
        routine = Routine.objects.create(owner=self.user, name='Existing')
        link = RoutineExercise.objects.create(routine=routine, exercise=shrug, position=0)
        source_category = {'muscle': 'back', 'focus': 'back_thickness', 'joint': 'isolation', 'source_joint': 'isolation'}
        extra_category = {'muscle': 'full_body', 'focus': 'full_body', 'joint': 'compound'}
        shoulder_category = {'muscle': 'shoulders', 'focus': 'side_delts', 'joint': 'compound'}
        Exercise.objects.filter(pk=shrug.pk).update(
            muscle='shoulders', categories=[source_category, shoulder_category, extra_category],
            instructions='Edited instructions',
        )
        Exercise.objects.filter(pk=row.pk).update(categories=[shoulder_category, extra_category])
        migration = import_module('training.migrations.0029_trapezius_classification')
        migration.move_trapezius(apps, SimpleNamespace(connection=connection))
        shrug.refresh_from_db()
        row.refresh_from_db()
        link.refresh_from_db()
        self.assertEqual(link.exercise_id, shrug.pk)
        self.assertEqual(shrug.muscle, 'back')
        self.assertEqual(shrug.instructions, 'Edited instructions')
        self.assertEqual(shrug.categories, [source_category, extra_category])
        self.assertEqual(row.muscle, 'shoulders')
        self.assertEqual(row.categories[:2], [shoulder_category, extra_category])
        self.assertIn({'muscle': 'back', 'focus': 'back_thickness', 'joint': 'compound', 'source_joint': 'unspecified'}, row.categories)
        revision = row.updated_at
        migration.move_trapezius(apps, SimpleNamespace(connection=connection))
        row.refresh_from_db()
        self.assertEqual(row.updated_at, revision)
