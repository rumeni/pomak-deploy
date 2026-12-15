import uuid
from io import StringIO

from django.core.management import CommandError, call_command
from rest_framework.test import APITestCase

from accounts.models import User
from nutrition.models import Food, FoodPortion, MealEntry, RecipeIngredient
from studio.models import ContentChange
from training.data.kal_catalog import CATEGORIES
from training.models import Exercise, Routine, RoutineExercise

FOODS = '/api/studio/foods/'
EXERCISES = '/api/studio/exercises/'


class StudioTestCase(APITestCase):
    def setUp(self):
        self.editor = User.objects.create_user('kal@example.com', 'strong-password-123')
        self.editor.profile.is_content_editor = True
        self.editor.profile.display_name = 'Kal'
        self.editor.profile.save()
        self.athlete = User.objects.create_user('athlete@example.com', 'strong-password-123')
        self.as_editor()

    def as_editor(self):
        self.client.force_authenticate(self.editor)

    def as_athlete(self):
        self.client.force_authenticate(self.athlete)

    def food(self, **values):
        return Food.objects.create(**{
            'source': Food.Source.USDA, 'source_ref': '123', 'name': 'Probna riža', 'name_en': 'Test rice',
            'category': 'grains', 'kcal': '350', 'protein_g': '7', 'carbs_g': '78', 'fat_g': '1', **values,
        })

    def new_food(self, **values):
        return {'id': str(uuid.uuid4()), 'name': 'Studio keks', 'category': 'other', 'state': 'prepared', 'kcal': '400',
                'protein_g': '10', 'carbs_g': '60', 'fat_g': '12', **values}

    def new_exercise(self, **values):
        return {'id': str(uuid.uuid4()), 'name': 'Studio potisak', 'muscle': 'chest', 'equipment': 'dumbbell',
                'measurement': 'weight_reps', **values}

    def edit(self, url, item_id, **values):
        revision = self.client.get(f'{url}{item_id}/').data['revision']
        return self.client.patch(f'{url}{item_id}/', {'revision': revision, **values}, format='json')


class AccessTests(StudioTestCase):
    def test_only_content_editors_can_open_the_studio(self):
        food = self.food()
        coach = User.objects.create_user('coach@example.com', 'strong-password-123')
        coach.profile.is_coach = True
        coach.profile.save()
        admin = User.objects.create_superuser('admin@example.com', 'strong-password-123')
        for user in (None, self.athlete, coach, admin):
            self.client.force_authenticate(user)
            for url in (FOODS, EXERCISES, f'{FOODS}{food.pk}/', '/api/studio/changes/', '/api/studio/summary/'):
                with self.subTest(user=user, url=url):
                    self.assertIn(self.client.get(url).status_code, (401, 403))
            self.assertIn(self.client.post(FOODS, self.new_food(), format='json').status_code, (401, 403))
            self.assertIn(self.client.post(f'{FOODS}{food.pk}/archive/').status_code, (401, 403))
        self.assertFalse(ContentChange.objects.exists())

    def test_nobody_can_make_themselves_an_editor(self):
        self.as_athlete()
        response = self.client.patch('/api/auth/me/', {'profile': {'is_content_editor': True}}, format='json')
        self.assertIs(response.data['profile']['is_content_editor'], False)
        self.athlete.profile.refresh_from_db()
        self.assertFalse(self.athlete.profile.is_content_editor)

    def test_command_grants_and_takes_away(self):
        call_command('content_editor', 'Athlete@example.com', stdout=StringIO())
        self.athlete.profile.refresh_from_db()
        self.assertTrue(self.athlete.profile.is_content_editor)
        call_command('content_editor', 'athlete@example.com', '--remove', stdout=StringIO())
        self.athlete.profile.refresh_from_db()
        self.assertFalse(self.athlete.profile.is_content_editor)
        with self.assertRaises(CommandError):
            call_command('content_editor', 'nobody@example.com', stdout=StringIO())

    def test_private_items_are_out_of_reach(self):
        food = self.food(owner=self.athlete, source=Food.Source.CUSTOM, name='Tajni kolač')
        exercise = Exercise.objects.create(
            owner=self.athlete, name='Tajna vežba', equipment='other', measurement='weight_reps', muscle='core')
        self.assertEqual(self.client.get(FOODS, {'q': 'tajni'}).data['results'], [])
        self.assertEqual(self.client.get(EXERCISES, {'q': 'tajna'}).data['results'], [])
        for url in (f'{FOODS}{food.pk}/', f'{EXERCISES}{exercise.pk}/'):
            self.assertEqual(self.client.get(url).status_code, 404)
            self.assertEqual(self.client.patch(url, {'name': 'x'}, format='json').status_code, 404)
            self.assertEqual(self.client.post(f'{url}archive/').status_code, 404)

    def test_invalid_id_is_not_found(self):
        self.assertEqual(self.client.get(f'{FOODS}abc/').status_code, 404)


class FoodTests(StudioTestCase):
    def test_draft_is_visible_only_in_the_studio_until_published(self):
        body = self.new_food()
        response = self.client.post(FOODS, body, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['status'], 'draft')
        public = f"/api/nutrition/foods/{body['id']}/"
        self.as_athlete()
        self.assertEqual(self.client.get('/api/nutrition/foods/', {'q': 'studio keks'}).data, [])
        self.assertEqual(self.client.get(public).status_code, 404)
        entry = {'date': '2026-12-14', 'meal': 'lunch', 'food_id': body['id'], 'grams': '100'}
        self.assertEqual(
            self.client.put(f'/api/nutrition/entries/{uuid.uuid4()}/', entry, format='json').status_code, 400)

        self.as_editor()
        response = self.edit(FOODS, body['id'], publish=True)
        self.assertEqual(response.data['status'], 'published')
        self.as_athlete()
        self.assertEqual(self.client.get(public).data['name'], 'Studio keks')
        self.assertEqual(list(ContentChange.objects.values_list('action', flat=True)), ['publish', 'create'])

    def test_repeated_create_adds_nothing_twice_and_keeps_the_latest_input(self):
        body = self.new_food()
        self.client.post(FOODS, body, format='json')
        self.assertEqual(self.client.post(FOODS, body, format='json').status_code, 200)
        self.assertEqual(ContentChange.objects.count(), 1)
        # The first response was lost and the editor corrected a value before trying again.
        response = self.client.post(FOODS, {**body, 'kcal': '390', 'publish': True}, format='json')
        self.assertEqual((response.status_code, response.data['kcal'], response.data['status']), (200, '390.0', 'published'))
        self.assertEqual(Food.objects.filter(name='Studio keks').count(), 1)

    def test_create_cannot_take_over_an_existing_item(self):
        for food in (self.food(), self.food(owner=self.athlete, source=Food.Source.CUSTOM)):
            response = self.client.post(FOODS, self.new_food(id=str(food.pk)), format='json')
            self.assertEqual(response.status_code, 400)
            food.refresh_from_db()
            self.assertEqual(food.name, 'Probna riža')

    def test_edit_reaches_everyone_and_recipes_but_not_the_diary(self):
        food = self.food()
        recipe = Food.objects.create(
            owner=self.athlete, source=Food.Source.RECIPE, name='Rižoto', kcal='350', recipe_servings=1)
        RecipeIngredient.objects.create(recipe=recipe, food=food, position=0, grams='200')
        # Somebody's impossible cooked mass must not block the correction.
        broken = Food.objects.create(
            owner=self.athlete, source=Food.Source.RECIPE, name='Čips', kcal='800', recipe_mass_g='80', recipe_servings=1)
        RecipeIngredient.objects.create(recipe=broken, food=food, position=0, grams='200')
        self.as_athlete()
        entry_url = f'/api/nutrition/entries/{uuid.uuid4()}/'
        entry = {'date': '2026-12-14', 'meal': 'lunch', 'food_id': str(food.pk), 'grams': '100'}
        self.assertEqual(self.client.put(entry_url, entry, format='json').status_code, 201)

        self.as_editor()
        response = self.edit(FOODS, food.pk, kcal='360', protein_g='8')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data['source'], response.data['source_ref']), ('expert', 'studio'))
        recipe.refresh_from_db()
        broken.refresh_from_db()
        self.assertEqual((recipe.kcal, broken.kcal), (360, 800))
        self.assertEqual(MealEntry.objects.get().kcal, 350)
        self.as_athlete()
        self.assertEqual(self.client.get(f'/api/nutrition/foods/{food.pk}/').data['kcal'], '360.0')

    def test_renaming_keeps_the_source_of_the_values(self):
        food = self.food()
        self.assertEqual(self.edit(FOODS, food.pk, name='Riža').data['source'], 'usda')

    def test_stale_edit_is_refused_and_an_identical_repeat_is_not(self):
        food = self.food()
        revision = self.client.get(f'{FOODS}{food.pk}/').data['revision']
        first = {'revision': revision, 'kcal': '360'}
        self.assertEqual(self.client.patch(f'{FOODS}{food.pk}/', first, format='json').status_code, 200)
        self.assertEqual(self.client.patch(f'{FOODS}{food.pk}/', first, format='json').status_code, 200)
        response = self.client.patch(f'{FOODS}{food.pk}/', {'revision': revision, 'kcal': '340'}, format='json')
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['current']['kcal'], '360.0')
        self.assertEqual(ContentChange.objects.count(), 1)
        self.assertEqual(self.client.patch(f'{FOODS}{food.pk}/', {'kcal': '1'}, format='json').status_code, 400)

    def test_change_log_and_revert(self):
        food = self.food()
        FoodPortion.objects.create(food=food, name='šolja', name_en='cup', grams='180')
        self.edit(FOODS, food.pk, kcal='360', portions=[{'name': 'šolja', 'name_en': 'cup', 'grams': '200'}])
        self.edit(FOODS, food.pk, name='Basmati')
        log = self.client.get('/api/studio/changes/', {'object_id': str(food.pk)}).data['results']
        self.assertEqual([c['editor'] for c in log], ['Kal', 'Kal'])
        self.assertEqual(log[0]['changes'], [{'field': 'name', 'before': 'Probna riža', 'after': 'Basmati'}])
        self.assertEqual({c['field'] for c in log[1]['changes']}, {'kcal', 'portions'})

        revision = self.client.get(f'{FOODS}{food.pk}/').data['revision']
        body = {'change_id': log[1]['id'], 'revision': revision}
        response = self.client.post(f'{FOODS}{food.pk}/revert/', body, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data['name'], response.data['kcal']), ('Probna riža', '350.0'))
        self.assertEqual(response.data['portions'], [{'name': 'šolja', 'name_en': 'cup', 'grams': '180.00'}])
        self.assertEqual(ContentChange.objects.first().action, 'revert')
        # The revision is used up, and a change of another item cannot be applied here.
        self.assertEqual(self.client.post(f'{FOODS}{food.pk}/revert/', body, format='json').status_code, 409)
        other = self.food(name='Druga')
        self.assertEqual(self.client.post(f'{FOODS}{other.pk}/revert/', body, format='json').status_code, 404)

    def test_saving_without_changes_logs_nothing(self):
        food = self.food()
        self.assertEqual(self.edit(FOODS, food.pk, kcal='350.0').status_code, 200)
        self.assertFalse(ContentChange.objects.exists())

    def test_hide_and_restore(self):
        food = self.food()
        self.assertEqual(self.client.post(f'{FOODS}{food.pk}/archive/').data['status'], 'archived')
        self.client.post(f'{FOODS}{food.pk}/archive/')
        self.assertEqual(self.client.get('/api/nutrition/foods/', {'q': 'probna riza'}).data, [])
        self.assertEqual(len(self.client.get(FOODS, {'q': 'probna riza', 'status': 'archived'}).data['results']), 1)
        self.assertEqual(self.client.post(f'{FOODS}{food.pk}/restore/').data['status'], 'published')
        self.assertEqual(len(self.client.get('/api/nutrition/foods/', {'q': 'probna riza'}).data), 1)
        self.assertEqual(list(ContentChange.objects.values_list('action', flat=True)), ['restore', 'archive'])

    def test_old_cooked_entries_can_be_brought_back(self):
        food = self.food(catalog_hidden=True)
        self.assertEqual(self.client.get(f'{FOODS}{food.pk}/').data['status'], 'archived')
        self.client.post(f'{FOODS}{food.pk}/restore/')
        food.refresh_from_db()
        self.assertFalse(food.catalog_hidden)

    def test_restore_refuses_a_barcode_taken_meanwhile(self):
        food = self.food(barcode='12345678')
        self.client.post(f'{FOODS}{food.pk}/archive/')
        self.food(name='Nova', barcode='12345678')
        response = self.client.post(f'{FOODS}{food.pk}/restore/')
        self.assertEqual(response.status_code, 400)
        self.assertIn('barcode', response.data)

    def test_validation(self):
        for bad in ({'kcal': '903'}, {'protein_g': '50', 'carbs_g': '60'}, {'name': ' '}, {'barcode': '12'},
                    {'category': 'sweets'}, {'portions': [{'name': 'x', 'grams': '0'}]}, {'id': 'x'}, {'publish': 'maybe'}):
            with self.subTest(bad=bad):
                self.assertEqual(self.client.post(FOODS, self.new_food(**bad), format='json').status_code, 400)
        # The expert's lard row has 902 kcal and must stay editable.
        lard = Food.objects.get(slug='lard')
        self.assertEqual(self.edit(FOODS, lard.pk, name='Domaća mast', kcal='902').status_code, 200)

    def test_verify_community_food(self):
        food = self.food(source=Food.Source.COMMUNITY, created_by=self.athlete)
        rows = self.client.get(FOODS, {'status': 'unverified'}).data['results']
        self.assertEqual([r['id'] for r in rows], [str(food.pk)])
        self.assertNotIn('created_by', rows[0])
        self.assertTrue(self.client.post(f'{FOODS}{food.pk}/verify/').data['verified'])
        self.assertEqual(self.client.get('/api/studio/summary/').data['foods_unverified'], 0)

    def test_pages_do_not_overlap(self):
        Food.objects.bulk_create([
            Food(source='expert', name='Ista', search_name='ista strana', kcal=1, category='other') for _ in range(70)
        ])
        first = self.client.get(FOODS, {'q': 'ista strana'}).data
        second = self.client.get(FOODS, {'q': 'ista strana', 'offset': 50}).data
        self.assertEqual((len(first['results']), first['more'], second['more']), (50, True, False))
        self.assertEqual(len({r['id'] for r in first['results'] + second['results']}), 70)


class ExerciseTests(StudioTestCase):
    def test_categories_moved_to_the_database_unchanged(self):
        for slug, categories in CATEGORIES.items():
            self.assertEqual(Exercise.objects.get(slug=slug).categories, categories)

    def test_new_exercise_is_found_by_its_categories(self):
        body = self.new_exercise(categories=[{'muscle': 'chest', 'focus': 'upper_chest', 'joint': 'compound'}])
        self.client.post(EXERCISES, body, format='json')
        self.as_athlete()
        search = {'muscle': 'chest', 'focus': 'upper_chest', 'joint': 'compound', 'q': 'studio potisak'}
        self.assertEqual(self.client.get('/api/training/exercises/', search).data, [])
        routine = {'name': 'A', 'exercises': [{'exercise_id': body['id'], 'sets': [{'set_type': 'working', 'reps_min': 5}]}]}
        self.assertEqual(self.client.post('/api/training/routines/', routine, format='json').status_code, 400)

        self.as_editor()
        self.assertEqual(self.edit(EXERCISES, body['id'], publish=True).status_code, 200)
        self.as_athlete()
        rows = self.client.get('/api/training/exercises/', search).data
        self.assertEqual([r['id'] for r in rows], [body['id']])
        self.assertTrue(rows[0]['slug'].startswith('studio-studio-potisak-'))
        self.assertEqual(self.client.post('/api/training/routines/', routine, format='json').status_code, 201)

    def test_focus_must_belong_to_the_muscle(self):
        for category in ({'muscle': 'chest', 'focus': 'quads', 'joint': 'compound'},
                         {'muscle': 'cardio', 'focus': 'core', 'joint': 'other'}):
            response = self.client.post(EXERCISES, self.new_exercise(categories=[category]), format='json')
            self.assertEqual(response.status_code, 400)

    def test_used_exercise_keeps_how_it_is_measured(self):
        exercise = Exercise.objects.create(
            name='Veslanje X', equipment='cable', measurement='weight_reps', muscle='back', slug='row-x')
        self.assertEqual(self.edit(EXERCISES, exercise.pk, unilateral=True).status_code, 200)
        routine = Routine.objects.create(owner=self.athlete, name='A')
        RoutineExercise.objects.create(routine=routine, exercise=exercise, position=0)
        self.assertIs(self.client.get(f'{EXERCISES}{exercise.pk}/').data['recording_locked'], True)
        self.assertEqual(self.edit(EXERCISES, exercise.pk, unilateral=False).status_code, 400)
        response = self.edit(EXERCISES, exercise.pk, unilateral=True, instructions='Povuci lakat unazad.')
        self.assertEqual(response.status_code, 200)
        self.as_athlete()
        shown = self.client.get(f'/api/training/exercises/{exercise.pk}/').data
        self.assertEqual(shown['instructions'], 'Povuci lakat unazad.')

    def test_exercise_of_a_suggested_program_cannot_be_hidden(self):
        bench = Exercise.objects.get(slug='bench-press')
        programs = len(self.client.get('/api/training/programs/').data)
        response = self.client.post(f'{EXERCISES}{bench.pk}/archive/')
        self.assertEqual(response.status_code, 400)
        self.assertIn('Ova vežba je deo predloženih treninga (Celo telo za početnike', str(response.data['detail']))
        self.assertEqual(len(self.client.get('/api/training/programs/').data), programs)

    def test_deleted_editor_leaves_the_log(self):
        self.client.post(EXERCISES, self.new_exercise(), format='json')
        second = User.objects.create_user('second@example.com', 'strong-password-123')
        second.profile.is_content_editor = True
        second.profile.save()
        self.editor.delete()
        self.client.force_authenticate(second)
        self.assertIsNone(self.client.get('/api/studio/changes/').data['results'][0]['editor'])
