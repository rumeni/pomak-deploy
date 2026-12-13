from rest_framework.test import APITestCase

from accounts.models import User
from training import programs
from training.models import Exercise, Routine


class ProgramsTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('prog@b.rs', 'jaka-lozinka-123')
        self.client.force_authenticate(self.user)

    def get(self, **headers):
        res = self.client.get('/api/training/programs/', **headers)
        self.assertEqual(res.status_code, 200)
        return res.json()

    def test_every_exercise_of_every_program_is_in_the_shared_library(self):
        slugs = {item['slug'] for p in programs.PROGRAMS for r in p['routines'] for item in r['exercises']}
        library = set(Exercise.objects.filter(owner__isnull=True).values_list('slug', flat=True))
        self.assertEqual(slugs - library, set())
        # The new glute exercises have English names and instructions.
        for slug in ('glute-bridge', 'hip-abduction', 'cable-kickback', 'step-up', 'sumo-deadlift'):
            e = Exercise.objects.get(slug=slug)
            self.assertTrue(e.name_en and e.instructions and e.instructions_en, slug)

    def test_programs_are_routine_shaped_with_recommended_rpe_and_exact_timed_sets(self):
        data = self.get()
        self.assertEqual(len(data), len(programs.PROGRAMS))
        beginner = next(p for p in data if p['key'] == 'kal-202612r2-full-body-male')
        bench = next(i for i in beginner['routines'][0]['exercises'] if i['exercise']['slug'] == 'bench-press')
        self.assertEqual(len(bench['sets']), 3)
        self.assertEqual(bench['sets'][0], {
            'set_type': 'working', 'reps_min': 8, 'reps_max': 10, 'weight_kg': None,
            'duration_seconds': None, 'distance_m': None, 'rpe': '7.5',
        })
        self.assertEqual(bench['rest_seconds'], 180)
        fly = next(i for i in beginner['routines'][0]['exercises'] if i['exercise']['slug'] == 'dumbbell-fly')
        self.assertEqual(fly['rest_seconds'], 90)
        plank = next(i for i in beginner['routines'][0]['exercises'] if i['exercise']['slug'] == 'plank')
        self.assertEqual((plank['sets'][0]['reps_min'], plank['sets'][0]['duration_seconds'], plank['sets'][0]['rpe']), (None, 30, None))

    def test_the_profile_decides_what_is_recommended_first(self):
        profile = self.user.profile
        profile.sex, profile.training_experience = 'female', 'intermediate'
        profile.save()
        data = self.get()
        self.assertEqual(data[0]['key'], 'kal-202612r2-upper-lower-female')
        self.assertTrue(data[0]['recommended'])
        self.assertEqual(sum(p['recommended'] for p in data), 1)
        # Same-sex programs come before the others, by level.
        self.assertEqual([p['sex'] for p in data[:3]], ['female'] * 3)

        profile.sex, profile.training_experience = '', ''  # not answered
        profile.save()
        self.assertEqual(self.get()[0]['key'], 'kal-202612r2-full-body-male')

    def test_names_follow_the_app_language(self):
        sr = self.get(HTTP_ACCEPT_LANGUAGE='sr-latn')
        en = self.get(HTTP_ACCEPT_LANGUAGE='en')
        self.assertIn('Celo telo', {p['key']: p for p in sr}['kal-202612r2-full-body-male']['name'])
        self.assertEqual({p['key']: p for p in en}['kal-202612r2-full-body-male']['name'], 'Full body for beginners')

    def test_all_six_revised_programs_and_prescription_counts(self):
        data = self.get()
        self.assertEqual(len(data), 6)
        self.assertEqual(sum(len(p['routines']) for p in data), 20)
        self.assertEqual(sum(len(r['exercises']) for p in data for r in p['routines']), 154)
        expected = {
            ('male', 'beginner'): (3, [10, 10, 10]),
            ('female', 'beginner'): (3, [9, 9, 9]),
            ('male', 'intermediate'): (4, [8, 6, 8, 6]),
            ('female', 'intermediate'): (4, [6, 7, 7, 7]),
            ('male', 'advanced'): (6, [7, 7, 7]),
            ('female', 'advanced'): (6, [7, 7, 7]),
        }
        for p in data:
            self.assertEqual((p['days'], [len(r['exercises']) for r in p['routines']]), expected[(p['sex'], p['level'])])
            self.assertTrue(p['key'].startswith(('kal-202612r2-', 'kal-202612r3-')))
        male = next(p for p in data if p['sex'] == 'male' and p['level'] == 'beginner')
        dips = male['routines'][2]['exercises'][1]
        self.assertEqual(dips['exercise']['slug'], 'dips')
        self.assertEqual(len(dips['sets']), 2)
        self.assertEqual(dips['notes'], 'Do tehničkog otkaza')
        self.assertIsNone(dips['sets'][0]['reps_min'])
        self.assertIsNone(dips['sets'][0]['reps_max'])
        self.assertIsNone(dips['sets'][0]['rpe'])
        self.assertEqual(dips['rest_seconds'], 180)

    def test_leg_raise_variant_and_rest_for_every_prescription(self):
        self.assertFalse(programs.MULTI_JOINT & programs.SINGLE_JOINT_OR_CORE)
        for p in self.get():
            slugs = {i['exercise']['slug'] for r in p['routines'] for i in r['exercises']}
            if p['level'] == 'beginner':
                self.assertIn('lying-leg-raise', slugs)
                self.assertNotIn('hanging-leg-raise', slugs)
            elif p['level'] == 'intermediate':
                self.assertIn('hanging-leg-raise', slugs)
                self.assertNotIn('lying-leg-raise', slugs)
            for r in p['routines']:
                for i in r['exercises']:
                    slug = i['exercise']['slug']
                    self.assertEqual(i['rest_seconds'], 180 if slug in programs.MULTI_JOINT else 90)
                    for s in i['sets']:
                        self.assertEqual(s['rpe'], None if slug == 'plank' or s['reps_min'] is None else '7.5')

    def test_missing_exercise_does_not_expose_partial_program(self):
        Exercise.objects.filter(slug='high-cable-fly').update(archived_at=self.user.date_joined)
        data = self.get()
        self.assertNotIn('kal-202612r2-full-body-male', {p['key'] for p in data})
        self.assertNotIn('kal-202612r3-upper-lower-male', {p['key'] for p in data})
        self.assertIn('kal-202612r2-full-body-female', {p['key'] for p in data})

    def test_new_variants_have_correct_metadata_and_instructions(self):
        from training.data.kal_variants import VARIANTS
        for variant in VARIANTS:
            e = Exercise.objects.get(slug=variant['slug'], owner__isnull=True)
            self.assertEqual(e.unilateral, variant['unilateral'])
            self.assertTrue(e.name_en and e.instructions and e.instructions_en)

    def test_all_revised_routines_can_be_imported_without_touching_legacy_workouts(self):
        existing = Routine.objects.create(owner=self.user, name='Existing', program_key='full-body-beginner')
        for p in self.get():
            for r in p['routines']:
                payload = {
                    'name': r['name'], 'notes': p['name'], 'program_key': p['key'],
                    'exercises': [
                        {**{key: value for key, value in item.items() if key != 'exercise'},
                         'exercise_id': item['exercise']['id']}
                        for item in r['exercises']
                    ],
                }
                response = self.client.post('/api/training/routines/?create_only=1', payload, format='json')
                self.assertEqual(response.status_code, 201, response.data)
        existing.refresh_from_db()
        self.assertEqual(existing.name, 'Existing')
        self.assertEqual(existing.program_key, 'full-body-beginner')
        self.assertEqual(Routine.objects.filter(owner=self.user).count(), 21)

    def test_source_prescription_checksums(self):
        def fnv(text):
            checksum = 2166136261
            for byte in text.encode():
                checksum = ((checksum ^ byte) * 16777619) & 0xffffffff
            return checksum

        def cell(value):
            return 'null' if value is None else str(value)

        rows = [item for p in programs.PROGRAMS for r in p['routines'] for item in r['exercises']]
        self.assertEqual(len(rows), 154)
        seq = '\n'.join(':'.join(map(cell, (r['sets'], r['reps_min'], r['reps_max']))) for r in rows)
        self.assertEqual(fnv(seq), 0x42c82d40)
        source = [item for w in programs.STANDALONE_SOURCE for item in w['exercises']]
        self.assertEqual(len(source), 80)
        seq = '\n'.join(':'.join([cell(r['sets']), cell(r['low']), cell(r['high']), str(r['per_side']).lower()]) for r in source)
        self.assertEqual(fnv(seq), 0x134b0b1e)

    def test_all_twelve_standalone_workouts_are_exact_and_importable(self):
        response = self.client.get('/api/training/suggested-workouts/', HTTP_ACCEPT_LANGUAGE='sr-latn')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data), 12)
        self.assertEqual(sum(len(p['routines'][0]['exercises']) for p in data), 80)
        for source, p in zip(programs.STANDALONE_SOURCE, data, strict=True):
            self.assertEqual(p['key'], 'kal-202612-standalone-' + source['key'])
            self.assertEqual(p['sex'], 'all')
            self.assertEqual(p['level'], 'all')
            routine = p['routines'][0]
            self.assertEqual(routine['name'], source['title']['sr'])
            for expected, item in zip(source['exercises'], routine['exercises'], strict=True):
                self.assertEqual(item['exercise']['slug'], expected['slug'])
                self.assertEqual(len(item['sets']), expected['sets'])
                self.assertTrue(all(s['reps_min'] == expected['low'] and s['reps_max'] == expected['high'] for s in item['sets']))
                if expected['failure']:
                    self.assertEqual(item['notes'], 'Do tehničkog otkaza')
                    self.assertIsNone(item['sets'][0]['rpe'])
                if expected['per_side']:
                    self.assertTrue(item['exercise']['unilateral'])
                    self.assertEqual(item['sets'][0]['reps_min'], 8)
            payload = {
                'name': routine['name'], 'notes': p['name'], 'program_key': p['key'],
                'exercises': [
                    {**{k: v for k, v in item.items() if k != 'exercise'}, 'exercise_id': item['exercise']['id']}
                    for item in routine['exercises']
                ],
            }
            self.assertEqual(self.client.post('/api/training/routines/?create_only=1', payload, format='json').status_code, 201)
