from datetime import date, datetime, time, timedelta
from unittest import mock

from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.export import collect
from accounts.models import User
from training.models import Exercise, ProgramChange, ProgramDay, Routine, TrainingProgram, WorkoutSession

URL = '/api/training/program/'
MONDAY = '2026-12-14'


class MyProgramTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('program@b.rs', 'jaka-lozinka-123')
        self.client.force_authenticate(self.user)
        self.upper = Routine.objects.create(owner=self.user, name='Upper')
        self.lower = Routine.objects.create(owner=self.user, name='Lower')
        self.bench = Exercise.objects.get(slug='bench-press')

    def day(self, weekday, routine):
        return {'weekday': weekday, 'routine_id': str(routine.pk)}

    def change(self, **extra):
        return {'exercise_id': str(self.bench.pk), 'scope': 'onward', 'reps': 0, 'weight_kg': '0.00', 'sets': 0, 'seconds': 0, 'rpe': '0.0',
                'routine_id': None, 'occurrence': None, **extra}

    def payload(self, **extra):
        week = [self.day(0, self.upper), self.day(1, self.lower)]
        return {
            'name': 'Upper / Lower', 'starts_on': MONDAY,
            'weeks': [
                {'days': week, 'changes': [], 'notes': []},
                {'days': week, 'changes': [self.change(reps=2)], 'notes': []},
                {'days': week, 'changes': [self.change(reps=-4, weight_kg='2.50', rpe='1.0'), self.change(exercise_id=None, scope='weekly', sets=1)], 'notes': []},
            ],
            **extra,
        }

    def put(self, body):
        return self.client.put(URL, body, format='json')

    def test_next_slot_repeats_then_prioritizes_new_week_over_old_repeats(self):
        body = self.payload()
        body['weeks'] = body['weeks'][:1]
        today = date.fromisoformat(MONDAY) + timedelta(days=28)
        with mock.patch('django.utils.timezone.localdate', return_value=today):
            saved = self.put(body).data['program']

            def next_slot():
                return self.client.get(URL).data['program']['next_slot']

            def log(slot, n, marked=True):
                stamp = timezone.make_aware(datetime.combine(date.fromisoformat(MONDAY) + timedelta(days=n), time(12)))
                marker = {k: v for k, v in slot.items() if k != 'routine_id'}
                return WorkoutSession.objects.create(owner=self.user, routine_id=slot['routine_id'], name='Done',
                    started_at=stamp, finished_at=stamp + timedelta(hours=1), plan_snapshot={'personal_slot': marker} if marked else None)

            first = next_slot()
            self.assertEqual((first['week'], first['weekday'], first['cycle']), (1, 0, 0))
            log(first, 0)
            second = next_slot()
            self.assertEqual((second['week'], second['weekday']), (1, 1))
            log(second, 1)
            repeat = next_slot()
            self.assertEqual((repeat['week'], repeat['weekday'], repeat['cycle']), (1, 0, 1))
            log(repeat, 2, marked=False)
            log(next_slot(), 3, marked=False)
            extended = self.payload(revision=saved['revision'])
            with mock.patch('django.utils.timezone.now', return_value=timezone.make_aware(datetime.combine(date.fromisoformat(MONDAY) + timedelta(days=4), time(0)))):
                self.assertEqual(self.put(extended).status_code, 200)
            new = next_slot()
            self.assertEqual((new['week'], new['weekday'], new['cycle']), (2, 0, 0))
            self.assertEqual(WorkoutSession.objects.filter(owner=self.user).count(), 4)
            log(new, 4)
            self.assertEqual((next_slot()['week'], next_slot()['weekday']), (2, 1))

    def test_workouts_of_a_week_count_in_any_order(self):
        with mock.patch('django.utils.timezone.localdate', return_value=date.fromisoformat(MONDAY) + timedelta(days=28)):
            program = self.put(self.payload()).data['program']
            days = program['weeks'][0]['days']
            self.assertEqual(program['done_weekdays'], [])

            def log(routine_id, n):
                stamp = timezone.make_aware(datetime.combine(date.fromisoformat(MONDAY) + timedelta(days=n), time(12)))
                WorkoutSession.objects.create(owner=self.user, routine_id=routine_id, name='Done',
                                              started_at=stamp, finished_at=stamp + timedelta(hours=1))
                return self.client.get(URL).data['program']

            after = log(days[1]['routine_id'], 0)
            self.assertEqual((after['next_slot']['week'], after['next_slot']['weekday']), (1, days[0]['weekday']))
            self.assertEqual(after['done_weekdays'], [days[1]['weekday']])
            after = log(days[0]['routine_id'], 1)
            self.assertEqual(after['next_slot']['week'], 2)
            self.assertEqual(after['done_weekdays'], [])

    def test_future_legacy_monday_does_not_prevent_training_on_friday(self):
        friday = date(2026, 12, 18)
        stamp = timezone.make_aware(datetime.combine(friday, time(12)))
        with mock.patch('django.utils.timezone.now', return_value=stamp), mock.patch('django.utils.timezone.localdate', return_value=friday):
            saved = self.put(self.payload(starts_on='2026-12-21')).data['program']
            slot = saved['next_slot']
            self.assertEqual((slot['week'], slot['weekday']), (1, 0))
            WorkoutSession.objects.create(owner=self.user, routine=self.upper, name='Done',
                started_at=stamp, finished_at=stamp + timedelta(hours=1),
                plan_snapshot={'personal_slot': {k: v for k, v in slot.items() if k != 'routine_id'}})
            next_slot = self.client.get(URL).data['program']['next_slot']
            self.assertEqual((next_slot['week'], next_slot['weekday']), (1, 1))

    def test_explicit_skip_is_not_a_workout_and_cannot_skip_twice_on_retry(self):
        friday = date(2026, 12, 18)
        stamp = timezone.make_aware(datetime.combine(friday, time(12)))
        with mock.patch('django.utils.timezone.now', return_value=stamp), mock.patch('django.utils.timezone.localdate', return_value=friday):
            saved = self.put(self.payload(starts_on=friday.isoformat())).data['program']
            first = saved['next_slot']
            WorkoutSession.objects.create(owner=self.user, routine=self.upper, name='Done',
                started_at=stamp - timedelta(minutes=30), finished_at=stamp,
                plan_snapshot={'personal_slot': {k: v for k, v in first.items() if k != 'routine_id'}})
            second = self.client.get(URL).data['program']['next_slot']
            self.assertEqual(second['weekday'], 1)
            response = self.client.post(URL, {'next_slot': second}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            program = response.data['program']
            self.assertEqual(program['skipped_weeks'], {'1': 1})
            self.assertEqual((program['next_slot']['week'], program['next_slot']['weekday']), (2, 0))
            self.assertEqual(self.client.post(URL, {'next_slot': second}, format='json').status_code, 409)
            self.assertEqual(WorkoutSession.objects.filter(owner=self.user).count(), 1)
            self.assertEqual(self.client.get(URL).data['program']['next_slot'], program['next_slot'])
            third = self.client.post(URL, {'next_slot': program['next_slot']}, format='json').data['program']
            self.assertEqual(third['next_slot']['week'], 3)
            self.assertEqual(self.client.post(URL, {'next_slot': third['next_slot']}, format='json').status_code, 400)

    def test_saved_as_sent_and_read_back(self):
        self.assertEqual(self.client.get(URL).data, {'program': None})
        saved = self.put(self.payload())
        self.assertEqual(saved.status_code, 200, saved.data)
        program = self.client.get(URL).data['program']
        self.assertEqual({k: program[k] for k in ('name', 'starts_on', 'weeks')}, self.payload())

    def test_editing_needs_the_current_revision_and_a_repeat_changes_nothing(self):
        first = self.put(self.payload()).data['program']
        # The same request again (a lost answer): same program, same revision.
        self.assertEqual(self.put(self.payload()).data['program'], first)
        edited = self.put(self.payload(name='Novi naziv', revision=first['revision']))
        self.assertEqual(edited.status_code, 200, edited.data)
        # Another device still on the first version does not undo it.
        stale = self.put(self.payload(name='Stari telefon', revision=first['revision']))
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(self.put(self.payload(name='Bez revizije')).status_code, 409)
        self.assertEqual(TrainingProgram.objects.get().name, 'Novi naziv')

    def test_a_change_can_set_the_longest_workout_or_the_heaviest_weight(self):
        body = self.payload()
        body['weeks'][1]['changes'] = [self.change(reps=1000, weight_kg='1000.00', seconds=21600, sets=-20, rpe='10.0')]
        saved = self.put(body)
        self.assertEqual(saved.status_code, 200, saved.data)
        self.assertEqual(saved.data['program']['weeks'][1]['changes'], body['weeks'][1]['changes'])
        body['weeks'][1]['changes'] = [self.change(seconds=21601)]
        self.assertEqual(self.put({**body, 'revision': saved.data['program']['revision']}).status_code, 400)

    def test_shorter_program_leaves_nothing_behind(self):
        revision = self.put(self.payload()).data['program']['revision']
        body = self.payload(revision=revision)
        body['weeks'] = body['weeks'][:1]
        self.assertEqual(self.put(body).status_code, 200)
        self.assertEqual((ProgramDay.objects.count(), ProgramChange.objects.count()), (2, 0))

    def test_refuses_what_cannot_be_a_program(self):
        other = User.objects.create_user('other-program@b.rs', 'jaka-lozinka-123')
        foreign = Routine.objects.create(owner=other, name='Tudji')
        private = Exercise.objects.create(owner=other, name='Tudja vezba', equipment='other', measurement='weight_reps', muscle='chest')
        archived = Routine.objects.create(owner=self.user, name='Obrisan', archived_at=self.upper.created_at)

        def week2(**extra):
            return {'weeks': [{'days': [], 'changes': []}, {'days': [], 'changes': [], **extra}]}

        for case, extra in {
            'invalid date': {'starts_on': 'invalid'},
            'no weeks': {'weeks': []},
            'too many weeks': {'weeks': [{'days': [], 'changes': []}] * 53},
            'empty name': {'name': '  '},
            'two workouts a day': week2(days=[self.day(0, self.upper), self.day(0, self.lower)]),
            'foreign routine': week2(days=[self.day(0, foreign)]),
            'deleted routine': week2(days=[self.day(0, archived)]),
            'foreign exercise': week2(changes=[self.change(exercise_id=str(private.pk), reps=1)]),
            'change of nothing': week2(changes=[self.change()]),
            'unknown scope': week2(changes=[self.change(reps=1, scope='sometimes')]),
            'change in week 1': {'weeks': [{'days': [], 'changes': [self.change(reps=1)]}]},
        }.items():
            with self.subTest(case):
                self.assertEqual(self.put(self.payload(**extra)).status_code, 400)
        self.assertFalse(TrainingProgram.objects.exists())

    def test_a_deleted_routine_becomes_a_rest_day(self):
        self.put(self.payload())
        self.client.delete(f'/api/training/routines/{self.upper.pk}/')
        weeks = self.client.get(URL).data['program']['weeks']
        self.assertEqual([[d['weekday'] for d in w['days']] for w in weeks], [[1], [1], [1]])

    def test_undoing_the_deletion_brings_the_days_back(self):
        self.put(self.payload())
        self.client.delete(f'/api/training/routines/{self.upper.pk}/')
        for _repeat in range(2):  # a repeated request changes nothing
            restored = self.client.post(f'/api/training/routines/{self.upper.pk}/restore/')
            self.assertEqual((restored.status_code, restored.data['name']), (200, 'Upper'))
        weeks = self.client.get(URL).data['program']['weeks']
        self.assertEqual([[d['weekday'] for d in w['days']] for w in weeks], [[0, 1], [0, 1], [0, 1]])

    def test_only_the_owner_can_undo(self):
        self.client.delete(f'/api/training/routines/{self.upper.pk}/')
        self.client.force_authenticate(User.objects.create_user('thief@b.rs', 'jaka-lozinka-123'))
        self.assertEqual(self.client.post(f'/api/training/routines/{self.upper.pk}/restore/').status_code, 404)
        self.assertEqual(self.client.post('/api/training/routines/nije-uuid/restore/').status_code, 404)
        self.upper.refresh_from_db()
        self.assertIsNotNone(self.upper.archived_at)

    def test_private_exported_and_deleted_without_the_routines(self):
        self.put(self.payload())
        exported = collect(self.user)['training_program'][0]
        self.assertEqual((exported['name'], exported['weeks'], len(exported['days']), len(exported['changes'])), ('Upper / Lower', 3, 6, 3))
        self.client.force_authenticate(User.objects.create_user('third-program@b.rs', 'jaka-lozinka-123'))
        self.assertEqual(self.client.get(URL).data, {'program': None})
        self.assertEqual(self.client.delete(URL).status_code, 204)
        self.assertTrue(TrainingProgram.objects.exists())
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.delete(URL).status_code, 204)
        self.assertEqual(self.client.get(URL).data, {'program': None})
        self.assertEqual(Routine.objects.filter(owner=self.user, archived_at__isnull=True).count(), 2)

    def test_deleting_also_clears_the_older_weekly_schedule(self):
        # Week 1 was made from it; it must not come back as today's plan.
        self.client.put('/api/training/schedule/', {'days': [self.day(0, self.upper)]}, format='json')
        self.put(self.payload())
        self.client.delete(URL)
        self.assertEqual(self.client.get('/api/training/schedule/').data, {'days': []})

    def test_any_start_day_is_accepted(self):
        self.assertEqual(self.put(self.payload(starts_on='2026-12-18')).status_code, 200)

    def test_needs_an_account(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(URL).status_code, 401)
