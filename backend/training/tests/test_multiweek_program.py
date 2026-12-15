"""A program read from a file: its workouts saved with it, notes per week, changes for one workout
or one appearance of an exercise, and older apps that do not know these."""
import uuid

from rest_framework.test import APITestCase

from accounts.models import User
from training.models import Exercise, ProgramChange, ProgramNote, Routine, TrainingProgram
from training.progression import applies, changed_sets

URL = '/api/training/program/'
MONDAY = '2027-01-04'


class MultiWeekProgramTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('multi@example.test', 'a-strong-secret')
        self.other = User.objects.create_user('other@example.test', 'a-strong-secret')
        self.client.force_authenticate(self.user)
        self.squat = Exercise.objects.get(slug='back-squat')
        self.bench = Exercise.objects.get(slug='bench-press')

    def routine(self, routine_id, name, exercises):
        return {'id': routine_id, 'name': name, 'notes': '', 'exercises': [
            {'exercise_id': str(exercise.pk), 'rest_seconds': 90, 'notes': '', 'sets': [
                {'set_type': 'working', 'reps_min': 10, 'reps_max': 10, 'weight_kg': '50.00'} for _set in range(3)]}
            for exercise in exercises]}

    def change(self, routine_id=None, occurrence=None, exercise=None, **amounts):
        return {'exercise_id': str((exercise or self.squat).pk), 'routine_id': routine_id, 'occurrence': occurrence, 'scope': 'once',
                'reps': 0, 'weight_kg': '0.00', 'sets': 0, 'seconds': 0, 'rpe': '0.0', **amounts}

    def body(self, a, b, **extra):
        days = [{'weekday': 0, 'routine_id': a}, {'weekday': 2, 'routine_id': b}]
        return {
            'name': 'Uvezen', 'starts_on': MONDAY, 'revision': None,
            # The same squat twice in workout A, and once in B.
            'routines': [self.routine(a, 'A', [self.squat, self.bench, self.squat]), self.routine(b, 'B', [self.squat])],
            'weeks': [
                {'days': days, 'changes': [], 'notes': [
                    {'routine_id': None, 'exercise_id': None, 'occurrence': None, 'text': 'Adaptacija'},
                    {'routine_id': a, 'exercise_id': None, 'occurrence': None, 'text': 'Stomak: 3 kruga po 15'},
                    {'routine_id': a, 'exercise_id': str(self.squat.pk), 'occurrence': 2, 'text': 'Tempo 3-2-1-0, RIR 4-6'},
                ]},
                {'days': days, 'changes': [
                    self.change(a, 1, reps=2), self.change(a, 2, weight_kg='2.50'), self.change(b, None, reps=-4, weight_kg='5.00'),
                ], 'notes': []},
            ],
            **extra,
        }

    def test_workouts_notes_and_scoped_changes_are_saved_at_once_and_read_back_as_sent(self):
        a, b = str(uuid.uuid4()), str(uuid.uuid4())
        body = self.body(a, b)
        saved = self.client.put(URL, body, format='json')
        self.assertEqual(saved.status_code, 200, saved.data)
        program = saved.data['program']
        self.assertEqual(program['weeks'], body['weeks'])
        self.assertEqual(Routine.objects.filter(owner=self.user).count(), 2)
        self.assertEqual((ProgramChange.objects.count(), ProgramNote.objects.count()), (3, 3))
        # A repeated request (its response lost): the same program, no second set of workouts.
        again = self.client.put(URL, body, format='json')
        self.assertEqual((again.status_code, again.data['program']['revision']), (200, program['revision']))
        self.assertEqual(Routine.objects.filter(owner=self.user).count(), 2)

    def test_nothing_is_saved_when_any_part_is_refused(self):
        a, b = str(uuid.uuid4()), str(uuid.uuid4())
        body = self.body(a, b)
        body['weeks'][1]['changes'].append(self.change(str(uuid.uuid4()), None, reps=1))  # a workout not in the program
        response = self.client.put(URL, body, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Routine.objects.filter(owner=self.user).exists())
        self.assertFalse(TrainingProgram.objects.exists())

    def test_an_appearance_needs_its_workout_and_exercise(self):
        a, b = str(uuid.uuid4()), str(uuid.uuid4())
        body = self.body(a, b)
        body['weeks'][1]['changes'] = [self.change(None, 2, reps=1)]
        self.assertEqual(self.client.put(URL, body, format='json').status_code, 400)

    def test_another_persons_workout_is_neither_used_nor_overwritten(self):
        theirs = Routine.objects.create(owner=self.other, name='Tuđ')
        body = self.body(str(theirs.pk), str(uuid.uuid4()))
        self.assertEqual(self.client.put(URL, body, format='json').status_code, 400)
        self.assertEqual(Routine.objects.get(pk=theirs.pk).name, 'Tuđ')
        # Named only in a day, without being sent: still not his.
        body = self.body(str(uuid.uuid4()), str(uuid.uuid4()))
        body['weeks'][0]['days'][0]['routine_id'] = str(theirs.pk)
        self.assertEqual(self.client.put(URL, body, format='json').status_code, 400)

    def test_an_older_app_cannot_save_over_notes_or_scoped_changes(self):
        a, b = str(uuid.uuid4()), str(uuid.uuid4())
        saved = self.client.put(URL, self.body(a, b), format='json').data['program']
        old = {'name': 'Staro', 'starts_on': MONDAY, 'revision': saved['revision'],
               'weeks': [{'days': week['days'], 'changes': [
                   {k: v for k, v in c.items() if k not in ('routine_id', 'occurrence')} for c in week['changes']]} for week in saved['weeks']]}
        response = self.client.put(URL, old, format='json')
        self.assertEqual(response.status_code, 400)
        # In the person's language: Serbian, or English when none is set.
        self.assertTrue(any(text in str(response.data) for text in ('Ažuriraj aplikaciju', 'Update the app')), response.data)
        self.assertEqual(TrainingProgram.objects.get().name, 'Uvezen')
        # A program without them stays editable by an older app, as before.
        self.client.put(URL, {**self.body(a, b), 'revision': saved['revision'], 'weeks': [
            {'days': week['days'], 'changes': [], 'notes': []} for week in saved['weeks']]}, format='json')
        revision = self.client.get(URL).data['program']['revision']
        plain = {**old, 'revision': revision, 'weeks': [{'days': week['days'], 'changes': []} for week in saved['weeks']]}
        self.assertEqual(self.client.put(URL, plain, format='json').status_code, 200)

    def test_a_change_or_note_applies_to_its_workout_and_appearance_only(self):
        planned = [{'set_type': 'working', 'reps_min': 10, 'reps_max': 10, 'weight_kg': '50.00', 'duration_seconds': None, 'rpe': None}]
        changes = [{'exercise_id': 's', 'routine_id': 'a', 'occurrence': 2, 'reps': 2, 'sets': 0, 'seconds': 0, 'weight_kg': '0', 'rpe': '0'}]
        self.assertEqual(changed_sets(planned, 's', changes, 'a', 2)[0]['reps_min'], 12)
        for routine, occurrence in (('a', 1), ('b', 2), (None, None)):
            self.assertEqual(changed_sets(planned, 's', changes, routine, occurrence)[0]['reps_min'], 10)
        self.assertTrue(applies({'exercise_id': None, 'routine_id': None, 'occurrence': None}, 's', 'a', 1))
        # Saved before workouts and appearances existed: about every one.
        self.assertTrue(applies({'exercise_id': 's'}, 's', 'a', 3))
