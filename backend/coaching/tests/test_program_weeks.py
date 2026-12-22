"""Coach programs week by week: editing, assigning, and what the client trains in each week."""

import uuid
from datetime import timedelta
from unittest import mock

from django.test import SimpleTestCase
from django.utils import timezone

from coaching.models import ClientPlanVersion, CoachConnection, ProgramTemplate
from coaching.plans import prescription_of
from progress.weekly import _plan
from training.models import Routine, WorkoutSession
from training.progression import changed_sets, changes_in_week

from .test_plans import PlanTestCase

URL = '/api/coach/templates/'


def change(week, scope, *, exercise_id='e1', reps=0, weight='0', sets=0, seconds=0):
    return {'week': week, 'exercise_id': exercise_id, 'scope': scope, 'reps': reps, 'weight_kg': weight, 'sets': sets, 'seconds': seconds}


class ProgressionTests(SimpleTestCase):
    """The same cases as the app's myProgram.test.ts: both must work out the same numbers."""

    def planned(self, **values):
        return {'set_type': 'working', 'reps_min': 8, 'reps_max': 10, 'weight_kg': '50.00', 'duration_seconds': None,
                'distance_m': None, 'rpe': None, **values}

    def test_scopes_add_up_week_by_week(self):
        changes = [change(2, 'onward', reps=2), change(2, 'weekly', weight='2.5'), change(3, 'once', sets=1)]
        for week, expected in ((1, [(8, '50.00')]), (2, [(10, '52.50')]), (3, [(10, '55.00')] * 2), (4, [(10, '57.50')])):
            sets = changed_sets([self.planned()], 'e1', changes_in_week(changes, week))
            self.assertEqual([(s['reps_min'], s['weight_kg']) for s in sets], expected, week)

    def test_warmups_open_values_and_limits(self):
        warmup = self.planned(set_type='warmup', weight_kg='20.00')
        rows = [warmup, self.planned(weight_kg=None), self.planned(reps_min=None, reps_max=None)]
        result = changed_sets(rows, 'e1', changes_in_week([change(1, 'onward', exercise_id=None, reps=-50, weight='-60')], 1))
        self.assertEqual(result[0], warmup)
        self.assertEqual((result[1]['reps_min'], result[1]['weight_kg']), (1, None))
        self.assertEqual((result[2]['reps_min'], result[2]['weight_kg']), (None, '0.00'))
        # At least one working set stays, and other exercises are not touched.
        fewer = changes_in_week([change(1, 'onward', sets=-5)], 1)
        self.assertEqual([s['set_type'] for s in changed_sets(rows, 'e1', fewer)], ['warmup', 'working'])
        self.assertIs(changed_sets(rows, 'e2', fewer), rows)

    def test_rpe_goes_up_and_an_open_value_is_set_only_by_a_change_of_that_exercise(self):
        rpe = {**change(2, 'weekly'), 'rpe': '1.0'}
        rows = [self.planned(rpe='7.5')]
        self.assertEqual([changed_sets(rows, 'e1', changes_in_week([rpe], week))[0]['rpe'] for week in (1, 2, 3, 9)], ['7.5', '8.5', '9.5', '10.0'])
        empty = [self.planned(weight_kg=None, rpe=None)]
        own = changed_sets(empty, 'e1', [{**change(2, 'onward', weight='20'), 'rpe': '7.0'}])[0]
        self.assertEqual((own['weight_kg'], own['rpe'], own['reps_min']), ('20.00', '7.0', 8))
        everyone = changed_sets(empty, 'e1', [{**change(2, 'onward', exercise_id=None, weight='20'), 'rpe': '7.0'}])[0]
        self.assertEqual((everyone['weight_kg'], everyone['rpe']), (None, None))
        # One set has a weight, so the others were left open on purpose.
        mixed = changed_sets([self.planned(), self.planned(weight_kg=None)], 'e1', [change(2, 'onward', weight='2.5')])
        self.assertEqual([s['weight_kg'] for s in mixed], ['52.50', None])


class ProgramWeeksTests(PlanTestCase):
    def week(self, days, changes=()):
        return {'days': [{'weekday': w, 'routine_id': str(r.pk)} for w, r in days], 'changes': list(changes), 'notes': []}

    def change(self, exercise, scope='onward', **values):
        return {'exercise_id': str(exercise.pk) if exercise else None, 'scope': scope, 'reps': 0, 'weight_kg': '0.00', 'sets': 0,
                'seconds': 0, 'rpe': '0.0', 'routine_id': None, 'occurrence': None, **values}

    def body(self, program_weeks, **extra):
        return {'id': str(uuid.uuid4()), 'name': 'Snaga', 'notes': '', 'weeks': None, 'program_weeks': program_weeks, **extra}

    def program(self, program_weeks, **extra):
        self.as_user(self.coach)
        response = self.client.post(URL, self.body(program_weeks, **extra), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def plan_on(self, client, day):
        self.as_user(client)
        with mock.patch('django.utils.timezone.localdate', return_value=day):
            return self.client.get('/api/coach/plan/').data

    def monday(self):
        return self.today + timedelta(days=7 - self.today.weekday())

    def test_individual_edit_preserves_weekly_progression_and_is_idempotent(self):
        saved = self.program([
            self.week([(0, self.upper)]),
            self.week([(0, self.upper)], [self.change(self.bench, weight_kg='5.00')]),
            self.week([(0, self.upper)], [self.change(self.bench, weight_kg='5.00')]),
        ], weeks=3)
        self.assign(saved['id'], [self.ana], self.monday())
        version = ClientPlanVersion.objects.get()
        days = list(version.days.all())
        before = days[0].prescription
        sets = [dict(s, weight_kg='70.00') for s in days[1].prescription['exercises'][0]['sets']]
        body = {'connection_id': self.connection_id(self.ana), 'revision': version.updated_at.isoformat(),
                'request_id': str(uuid.uuid4()), 'scope': 'onward', 'exercise_index': 0,
                'exercise_id': str(self.bench.pk), 'sets': sets}
        url = f'/api/coach/clients/{self.ana.pk}/plan/{version.pk}/weeks/2/days/0/edit/'
        self.as_user(self.coach)
        result = self.client.post(url, body, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        after = list(version.days.all())
        self.assertEqual(after[0].prescription, before)
        self.assertEqual([d.prescription['exercises'][0]['sets'][0]['weight_kg'] for d in after], ['60.00', '70.00', '75.00'])
        self.assertEqual(len({d.routine_id for d in after}), 1)
        self.assertEqual(self.client.post(url, body, format='json').status_code, 200)
        self.assertEqual(list(version.days.all())[2].prescription['exercises'][0]['sets'][0]['weight_kg'], '75.00')
        body['request_id'] = str(uuid.uuid4())
        self.assertEqual(self.client.post(url, body, format='json').status_code, 409)
        self.as_user(self.ana)
        self.assertEqual(self.client.post(url, body, format='json').status_code, 403)

    def test_individual_edit_once_and_future_scopes_leave_prior_days_intact(self):
        saved = self.program([self.week([(0, self.upper)]) for _ in range(3)], weeks=3)
        start = self.monday()
        self.assign(saved['id'], [self.ana], start)
        version = ClientPlanVersion.objects.get()
        url = f'/api/coach/clients/{self.ana.pk}/plan/{version.pk}/weeks/3/days/0/edit/'
        self.as_user(self.coach)
        def body(scope, weight):
            version.refresh_from_db()
            source = version.days.get(week=3)
            return {'connection_id': self.connection_id(self.ana), 'revision': version.updated_at.isoformat(),
                    'request_id': str(uuid.uuid4()), 'scope': scope, 'exercise_index': 0,
                    'exercise_id': str(self.bench.pk),
                    'sets': [dict(s, weight_kg=weight) for s in source.prescription['exercises'][0]['sets']]}
        def weights():
            return [d.prescription['exercises'][0]['sets'][0]['weight_kg'] for d in version.days.all()]
        response = self.client.post(url, body('once', '65.00'), format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(weights(), ['60.00', '60.00', '65.00'])
        with mock.patch('django.utils.timezone.localdate', return_value=start + timedelta(days=1)):
            response = self.client.post(url, body('future', '70.00'), format='json')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(weights(), ['60.00', '65.00', '70.00'])
            response = self.client.post(url.replace('/weeks/3/', '/weeks/1/'), body('once', '80.00'), format='json')
            self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(weights(), ['60.00', '65.00', '70.00'])

    def test_repeating_week_once_materializes_history_and_restores_pattern(self):
        from coaching.plans import plan_day_on, plan_summary

        saved = self.program([
            self.week([(0, self.upper)]),
            self.week([(0, self.upper)], [self.change(self.bench, weight_kg='5.00')]),
        ])
        start = self.monday()
        self.assign(saved['id'], [self.ana], start)
        version = ClientPlanVersion.objects.get()
        original = version.days.get(week=2).prescription
        url = f'/api/coach/clients/{self.ana.pk}/plan/{version.pk}/weeks/2/days/0/edit/'
        self.as_user(self.coach)
        today = start + timedelta(weeks=3)
        with mock.patch('django.utils.timezone.localdate', return_value=today):
            preview = self.client.get(url.split('/days/')[0] + '/')
            self.assertTrue(preview.data['days'][0]['editable'])
            self.assertEqual(preview.data['days'][0]['occurrence_date'], today)
            body = {'connection_id': self.connection_id(self.ana), 'revision': version.updated_at.isoformat(),
                    'request_id': str(uuid.uuid4()), 'scope': 'once', 'exercise_index': 0,
                    'exercise_id': str(self.bench.pk), 'occurrence_date': today.isoformat(),
                    'sets': [dict(s, weight_kg='70.00') for s in original['exercises'][0]['sets']]}
            response = self.client.post(url, body, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(self.client.post(url, body, format='json').status_code, 200)
        version.refresh_from_db()
        self.assertEqual(version.program_weeks, 5)
        self.assertEqual(version.days.get(week=2).prescription, original)
        for offset, weight in ((1, '65.00'), (2, '65.00'), (3, '70.00'), (4, '65.00'), (8, '65.00')):
            day = plan_day_on(version, start + timedelta(weeks=offset))
            self.assertEqual(day.prescription['exercises'][0]['sets'][0]['weight_kg'], weight)
        self.assertEqual(plan_summary(version.plan, start + timedelta(weeks=4))['today']['changes'][0]['weight_kg'], '5.00')

    def test_repeating_week_onward_preserves_elapsed_occurrences(self):
        from coaching.plans import plan_day_on

        saved = self.program([self.week([(0, self.upper)])])
        start = self.monday()
        self.assign(saved['id'], [self.ana], start)
        version = ClientPlanVersion.objects.get()
        source = version.days.get(week=1).prescription
        today = start + timedelta(weeks=2, days=1)
        url = f'/api/coach/clients/{self.ana.pk}/plan/{version.pk}/weeks/1/days/0/edit/'
        self.as_user(self.coach)
        body = {'connection_id': self.connection_id(self.ana), 'revision': version.updated_at.isoformat(),
                'request_id': str(uuid.uuid4()), 'scope': 'onward', 'exercise_index': 0,
                'exercise_id': str(self.bench.pk), 'occurrence_date': (today + timedelta(days=6)).isoformat(),
                'sets': [dict(s, weight_kg='70.00') for s in source['exercises'][0]['sets']]}
        with mock.patch('django.utils.timezone.localdate', return_value=today):
            response = self.client.post(url, body, format='json')
            self.assertEqual(response.status_code, 200, response.data)
        version.refresh_from_db()
        self.assertEqual(version.program_weeks, 4)
        from coaching.plans import plan_summary, sequential_program
        self.assertFalse(sequential_program(version))
        # Even the new client must keep calendar rest days for a materialized
        # single-week plan. Changing/deleting the source template is irrelevant.
        ProgramTemplate.objects.filter(pk=saved['id']).delete()
        version.refresh_from_db()
        plan = plan_summary(version.plan, today, sequential=True)
        self.assertFalse(plan['versions'][0].get('sequential', False))
        self.assertIsNone(plan['today']['routine'])
        for offset, weight in ((0, '60.00'), (2, '60.00'), (3, '70.00'), (10, '70.00')):
            self.assertEqual(plan_day_on(version, start + timedelta(weeks=offset)).prescription['exercises'][0]['sets'][0]['weight_kg'], weight)

    def test_assigned_week_preview_is_frozen_and_private_even_before_start(self):
        saved = self.program([
            self.week([(0, self.upper)]),
            self.week([(0, self.upper)], [self.change(self.bench, reps=2, weight_kg='5.00')]),
        ])
        self.assign(saved['id'], [self.ana], self.monday())
        version = ClientPlanVersion.objects.get()
        url = f'/api/coach/plan/{version.pk}/weeks/2/'
        coach_url = f'/api/coach/clients/{self.ana.pk}/plan/{version.pk}/weeks/2/'
        self.as_user(self.ana)
        result = self.client.get(url)
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['week'], 2)
        routine = result.data['days'][0]['routine']
        self.assertEqual(routine['exercises'][0]['sets'][0]['reps_min'], 10)
        self.assertEqual(routine['exercises'][0]['sets'][0]['weight_kg'], '65.00')
        self.assertEqual(routine['exercises'][0]['load_mode'], self.bench.load_mode)
        self.assertEqual(routine['exercises'][0]['unilateral'], self.bench.unilateral)
        self.assertEqual(self.client.get(url.replace('/2/', '/3/')).status_code, 404)
        self.as_user(self.coach)
        self.assertEqual(self.client.get(coach_url).data['days'], result.data['days'])
        self.as_user(self.marko)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.as_user(self.other_coach)
        self.assertEqual(self.client.get(coach_url).status_code, 404)
        CoachConnection.objects.filter(coach=self.coach, client=self.ana).update(ended_at=timezone.now())
        self.as_user(self.ana)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_weeks_are_saved_as_the_athlete_saves_his_own(self):
        weeks = [self.week([(0, self.upper)]), self.week([(0, self.upper), (3, self.lower)], [self.change(self.bench, weight_kg='2.50')])]
        saved = self.program(weeks)
        self.assertEqual(saved['program_weeks'], weeks)
        self.assertEqual([d['weekday'] for d in saved['days']], [0])  # older apps see week 1

        body = {**self.body(weeks[:1], id=saved['id'], notes='x'), 'revision': saved['updated_at']}
        first = self.client.put(f"{URL}{saved['id']}/", body, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        # A repeat after a lost response is fine; an edit made on the older copy is not.
        self.assertEqual(self.client.put(f"{URL}{saved['id']}/", body, format='json').status_code, 200)
        self.assertEqual(self.client.put(f"{URL}{saved['id']}/", {**body, 'name': 'Y'}, format='json').status_code, 409)

    def test_a_repeated_create_makes_one_program_and_never_takes_over_another(self):
        self.as_user(self.coach)
        body = self.body([self.week([])])
        self.assertEqual(self.client.post(URL, body, format='json').status_code, 201)
        self.assertEqual(self.client.post(URL, {**body, 'name': 'Novi naziv'}, format='json').status_code, 200)
        self.assertEqual(ProgramTemplate.objects.get().name, 'Novi naziv')
        self.as_user(self.other_coach)
        self.assertEqual(self.client.post(URL, {**body, 'name': 'Tuđ'}, format='json').status_code, 400)
        self.assertEqual(ProgramTemplate.objects.get().name, 'Novi naziv')

    def test_validation(self):
        self.as_user(self.coach)
        foreign = self.routine('Foreign', owner=self.other_coach)
        for weeks, extra in (
            ([], {}), ([self.week([], [self.change(self.bench, reps=1)])], {}), ([self.week([(0, foreign)])], {}),
            ([self.week([(0, self.upper), (0, self.lower)])], {}), ([self.week([])] * 3, {'weeks': 2}),
        ):
            self.assertEqual(self.client.post(URL, self.body(weeks, **extra), format='json').status_code, 400)

    def test_a_program_from_before_weeks_is_written_out_and_old_apps_cannot_flatten_a_new_one(self):
        old = self.template()
        self.assertEqual(len(old['program_weeks']), 4)
        self.assertEqual(old['program_weeks'][3], old['program_weeks'][0])
        new = self.program([self.week([(0, self.upper)]), self.week([(1, self.upper)])])
        body = {'name': 'X', 'weeks': None, 'days': [{'weekday': 0, 'routine_id': str(self.upper.pk)}]}
        self.assertEqual(self.client.put(f"{URL}{new['id']}/", body, format='json').status_code, 400)
        self.assertEqual(self.client.put(f"{URL}{old['id']}/", body, format='json').status_code, 200)

    def test_deleting_can_be_undone_by_its_coach_only(self):
        saved = self.program([self.week([(0, self.upper)])])
        self.assertEqual(self.client.delete(f"{URL}{saved['id']}/").status_code, 204)
        self.assertEqual(self.client.get(URL).data, [])
        self.as_user(self.other_coach)
        self.assertEqual(self.client.post(f"{URL}{saved['id']}/restore/").status_code, 404)
        self.as_user(self.coach)
        self.assertEqual(self.client.post(f"{URL}{saved['id']}/restore/").status_code, 200)
        self.assertEqual(self.client.get(URL).data[0]['program_weeks'], saved['program_weeks'])

    def test_the_client_trains_each_week_with_its_own_numbers(self):
        start = self.monday()
        saved = self.program([
            self.week([(0, self.upper)]),
            self.week([(0, self.upper), (3, self.lower)], [self.change(self.bench, 'weekly', weight_kg='2.50')]),
            self.week([(0, self.upper)]),
        ])
        response = self.assign(saved['id'], [self.ana], start)
        self.assertTrue(response.data['results'][0]['ok'], response.data)
        # One copy of each workout, however many weeks it is in.
        self.assertEqual(Routine.objects.filter(owner=self.ana).count(), 2)

        for days, week, weight in ((0, 1, '60.00'), (7, 2, '62.50'), (14, 3, '65.00'), (35, 3, '65.00')):
            plan = self.plan_on(self.ana, start + timedelta(days=days))
            today = plan['today']
            self.assertEqual((today['week'], today['routine']['exercises'][0]['sets'][0]['weight_kg']), (week, weight), days)
            current = next(v for v in plan['versions'] if v['state'] == 'current')
            self.assertEqual((current['week'], len(current['program_weeks'])), (week, 3))
        plan = self.plan_on(self.ana, start + timedelta(days=7))
        self.assertEqual(plan['today']['changes'], [
            {'exercise_id': str(self.bench.pk), 'routine_id': None, 'occurrence': None, 'reps': 0, 'sets': 0, 'seconds': 0, 'weight_kg': '2.50', 'rpe': '0.0'}])
        self.assertEqual([d['weekday'] for d in plan['versions'][0]['days']], [0, 3])
        # Thursday is trained only in week 2, also in the weekly review.
        self.assertEqual([_plan(self.ana, start + timedelta(days=d))['planned'] for d in (0, 7, 14)], [1, 2, 1])

    def test_one_week_assignment_repeats_and_extension_uses_new_frozen_slots(self):
        from datetime import datetime, time
        start = self.monday()
        first_week = self.week([(0, self.upper), (2, self.lower)])
        saved = self.program([first_week])
        self.assign(saved['id'], [self.ana], start)
        version = ClientPlanVersion.objects.get()
        late = start + timedelta(days=30)

        def plan():
            self.as_user(self.ana)
            with mock.patch('django.utils.timezone.localdate', return_value=late):
                return self.client.get('/api/coach/plan/?sequential=1').data['today']

        def log(n):
            slot = plan()
            stamp = timezone.make_aware(datetime.combine(start + timedelta(days=n), time(12)))
            WorkoutSession.objects.create(owner=self.ana, routine_id=slot['routine']['id'], name='Done',
                started_at=stamp, finished_at=stamp + timedelta(hours=1), plan_snapshot={'assigned_slot': slot['assigned_slot']})

        first = plan()
        self.assertEqual((first['week'], first['assigned_slot']['index']), (1, 0))
        for n in range(4):
            log(n)
        self.assertEqual(plan()['assigned_slot']['index'], 4)
        self.as_user(self.coach)
        new_week = self.week([(0, self.upper), (2, self.lower)], [self.change(self.bench, weight_kg='5.00')])
        with mock.patch('django.utils.timezone.localdate', return_value=late):
            result = self.client.put(f"{URL}{saved['id']}/", self.body([first_week, new_week]), format='json')
        self.assertEqual(result.status_code, 200, result.data)
        next_day = plan()
        self.assertEqual((next_day['week'], next_day['assigned_slot']['index']), (2, 2))
        self.assertEqual(next_day['assigned_slot']['version_id'], str(version.pk))
        self.assertNotEqual(next_day['routine']['id'], first['routine']['id'])
        self.assertEqual(next_day['routine']['exercises'][0]['sets'][0]['weight_kg'], '65.00')
        self.assertEqual(WorkoutSession.objects.filter(owner=self.ana).count(), 4)
        self.assertEqual(version.days.get(week=1, weekday=0).prescription['exercises'][0]['sets'][0]['weight_kg'], '60.00')
        log(5)
        self.assertEqual((plan()['week'], plan()['assigned_slot']['index']), (2, 3))

    def test_sequential_program_does_not_skip_missed_workouts_or_weeks(self):
        start = self.monday()
        saved = self.program([
            self.week([(0, self.upper), (2, self.lower)]),
            self.week([(0, self.upper), (2, self.lower)], [self.change(self.bench, weight_kg='5.00')]),
        ], weeks=2)
        self.assign(saved['id'], [self.ana], start)
        version = ClientPlanVersion.objects.get()
        days = list(version.days.all())
        self.as_user(self.ana)
        late = start + timedelta(days=25)

        def plan():
            with mock.patch('django.utils.timezone.localdate', return_value=late):
                return self.client.get('/api/coach/plan/?sequential=1').data

        def log(day, index, n, marker=True):
            from datetime import datetime, time
            stamp = timezone.make_aware(datetime.combine(start + timedelta(days=n), time(12)))
            return WorkoutSession.objects.create(owner=self.ana, routine=day.routine, name=day.routine.name,
                started_at=stamp, finished_at=stamp + timedelta(hours=1),
                plan_snapshot={'assigned_slot': {'version_id': str(version.id), 'index': index}} if marker else None)

        first = plan()
        from coaching.assigned_edits import next_occurrence
        self.assertIsNotNone(next_occurrence(version, days[0], today=late, sequential=True))
        self.assertEqual(first['current_version_id'], str(version.id))
        self.assertEqual((first['today']['week'], first['today']['routine']['id']), (1, str(days[0].routine_id)))
        log(days[3], 3, 0)  # a later week cannot be done before this one
        early = log(days[1], 1, 1)  # out of order in this week: done, and the first one is still next
        summary = plan()
        self.assertEqual(summary['today']['assigned_slot']['index'], 0)
        self.assertEqual(summary['versions'][0]['week_slots'],
                         [{'weekday': 0, 'index': 0, 'done': False}, {'weekday': 2, 'index': 1, 'done': True}])
        self.assertIsNotNone(next_occurrence(version, days[0], today=late, sequential=True))
        self.assertIsNone(next_occurrence(version, days[1], today=late, sequential=True))
        early.delete()
        log(days[0], 0, 2, marker=False)  # a legacy finished workout still counts
        self.assertEqual(plan()['today']['assigned_slot']['index'], 1)
        self.assertIsNone(next_occurrence(version, days[0], today=late, sequential=True))
        self.assertIsNotNone(next_occurrence(version, days[1], today=late, sequential=True))
        log(days[1], 1, 3)
        current = plan()['today']
        self.assertEqual((current['week'], current['assigned_slot']['index']), (2, 2))
        self.assertEqual(current['routine']['exercises'][0]['sets'][0]['weight_kg'], '65.00')
        log(days[0], 0, 4)  # retry/extra workout with stale slot cannot advance week 2
        self.assertEqual(plan()['today']['assigned_slot']['index'], 2)
        third = log(days[2], 2, 5)
        log(days[3], 3, 6)
        self.assertTrue(plan()['versions'][0]['sequence_complete'])
        third.delete()
        self.assertEqual(plan()['today']['assigned_slot']['index'], 2)

    def test_a_week_done_in_another_order_is_done_once_it_is_whole(self):
        from datetime import datetime, time

        start = self.monday()
        saved = self.program([self.week([(0, self.upper), (2, self.lower)]), self.week([(0, self.upper), (2, self.lower)])], weeks=2)
        self.assign(saved['id'], [self.ana], start)
        version = ClientPlanVersion.objects.get()
        upper, lower = version.days.filter(week=1)
        self.as_user(self.ana)
        for n, day in enumerate((lower, lower, upper)):  # the second "lower" is an extra workout
            stamp = timezone.make_aware(datetime.combine(start + timedelta(days=n), time(12)))
            WorkoutSession.objects.create(owner=self.ana, routine=day.routine, name=day.routine.name, started_at=stamp,
                                          finished_at=stamp + timedelta(minutes=50))
        with mock.patch('django.utils.timezone.localdate', return_value=start + timedelta(days=25)):
            today = self.client.get('/api/coach/plan/?sequential=1').data['today']
        self.assertEqual((today['week'], today['assigned_slot']['index']), (2, 2))

    def test_client_can_explicitly_skip_to_next_training_week_without_fake_history(self):
        start = self.monday()
        saved = self.program([
            self.week([(0, self.upper), (2, self.lower)]),
            self.week([(0, self.upper), (2, self.lower)]),
        ], weeks=2)
        self.assign(saved['id'], [self.ana], start)
        self.as_user(self.ana)
        url = '/api/coach/plan/?sequential=1'
        with mock.patch('django.utils.timezone.localdate', return_value=start + timedelta(days=25)):
            first = self.client.get(url).data
            marker = first['today']['assigned_slot']
            response = self.client.post(url, {'assigned_slot': marker}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            plan = response.data
            self.assertEqual((plan['today']['week'], plan['today']['assigned_slot']['index']), (2, 2))
            self.assertEqual(plan['versions'][0]['skipped_weeks'], {'1': 0})
            self.assertFalse(plan['versions'][0]['can_skip_week'])
            self.assertEqual(self.client.post(url, {'assigned_slot': marker}, format='json').status_code, 409)
            self.assertEqual(self.client.post(url, {'assigned_slot': plan['today']['assigned_slot']}, format='json').status_code, 400)
            self.assertEqual(self.client.get(url).data['today']['assigned_slot']['index'], 2)
            self.assertFalse(WorkoutSession.objects.filter(owner=self.ana).exists())

    def test_sequential_completion_survives_exercise_replacement(self):
        from datetime import datetime, time
        from coaching.plans import sequence_progress, sequential_program

        start = self.monday()
        saved = self.program([
            self.week([(0, self.upper), (2, self.lower)]),
            self.week([(0, self.upper)]),
        ], weeks=2)
        self.assign(saved['id'], [self.ana], start)
        version = ClientPlanVersion.objects.get()
        day = version.days.get(week=1, weekday=0)
        other = version.days.get(week=1, weekday=2)
        original = day.routine
        stamp = timezone.make_aware(datetime.combine(start, time(12)))
        marker = {'assigned_slot': {'version_id': str(version.pk), 'index': 0}}
        self.as_user(self.coach)
        url = f'/api/coach/clients/{self.ana.pk}/plan/{version.pk}/weeks/1/days/0/edit/?sequential=1'
        body = {'connection_id': self.connection_id(self.ana), 'revision': version.updated_at.isoformat(),
                'request_id': str(uuid.uuid4()), 'scope': 'once', 'exercise_index': 0,
                'exercise_id': str(self.bench.pk), 'replacement_id': str(self.secret.pk),
                'sets': day.prescription['exercises'][0]['sets']}
        with mock.patch('django.utils.timezone.localdate', return_value=start + timedelta(days=1)):
            response = self.client.post(url, body, format='json')
            self.assertEqual(response.status_code, 200, response.data)
        day.refresh_from_db()
        version.refresh_from_db()
        self.assertNotEqual(day.routine_id, original.pk)
        self.assertIn(str(original.pk), day.prescription['previous_routine_ids'])
        # A marker from an unrelated routine cannot advance the slot.
        unrelated = WorkoutSession.objects.create(owner=self.ana, routine=other.routine,
            name=other.routine.name, started_at=stamp, finished_at=stamp + timedelta(minutes=30), plan_snapshot=marker)
        self.assertEqual(sequence_progress(version, start + timedelta(days=1))[1], 0)
        unrelated.delete()
        # The original workout finishes after the coach replaced the exercise.
        WorkoutSession.objects.create(owner=self.ana, routine=original, name=original.name,
            started_at=stamp, finished_at=stamp + timedelta(hours=1), plan_snapshot=marker)
        self.assertEqual(sequence_progress(version, start + timedelta(days=1))[1], 1)
        # A duplicate completion for slot zero cannot count as another slot.
        WorkoutSession.objects.create(owner=self.ana, routine=original, name=original.name,
            started_at=stamp + timedelta(hours=2), finished_at=stamp + timedelta(hours=3), plan_snapshot=marker)
        self.assertEqual(sequence_progress(version, start + timedelta(days=1))[1], 1)
        ProgramTemplate.objects.filter(pk=saved['id']).delete()
        version.refresh_from_db()
        self.assertTrue(sequential_program(version))

    def test_a_program_that_ends(self):
        start = self.monday()
        saved = self.program([self.week([(0, self.upper)]), self.week([(0, self.upper)])], weeks=2)
        self.assign(saved['id'], [self.ana], start)
        self.assertIsNotNone(self.plan_on(self.ana, start + timedelta(days=7))['today'])
        self.assertIsNone(self.plan_on(self.ana, start + timedelta(days=14))['today'])

    def test_a_change_of_a_private_exercise_reaches_the_clients_copy(self):
        own = self.routine('Own', exercise=self.secret)
        start = self.monday()
        saved = self.program([self.week([(0, own)]), self.week([(0, own)], [self.change(self.secret, reps=2)])])
        self.assign(saved['id'], [self.ana], start)
        today = self.plan_on(self.ana, start + timedelta(days=7))['today']
        item = today['routine']['exercises'][0]
        self.assertNotEqual(item['exercise_id'], str(self.secret.pk))
        self.assertEqual((today['changes'][0]['exercise_id'], item['sets'][0]['reps_min']), (item['exercise_id'], 10))

    def test_cannot_delete_a_workout_used_in_any_week_of_an_active_program(self):
        saved = self.program([self.week([(0, self.upper)]), self.week([(3, self.lower)])])
        for routine in (self.upper, self.lower):
            response = self.client.delete(f'/api/training/routines/{routine.pk}/')
            self.assertEqual(response.status_code, 403, response.data)
            self.assertEqual(response.data['code'], 'routine_in_active_template')
            routine.refresh_from_db()
            self.assertIsNone(routine.archived_at)
        self.assertEqual(self.client.get(URL).data[0]['program_weeks'], saved['program_weeks'])
        self.assertTrue(self.assign(saved['id'], [self.ana], self.today).data['results'][0]['ok'])

    def test_workout_can_be_deleted_after_removing_it_from_every_active_program(self):
        saved = self.program([self.week([(0, self.upper), (3, self.lower)])])
        self.as_user(self.coach)
        response = self.client.put(f"{URL}{saved['id']}/", self.body([self.week([(0, self.upper)])]), format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.client.delete(f'/api/training/routines/{self.lower.pk}/').status_code, 204)
        self.assertEqual(self.client.delete(f'/api/training/routines/{self.upper.pk}/').status_code, 403)

    def test_archived_program_does_not_block_delete_but_restore_requires_workout(self):
        saved = self.program([self.week([(0, self.upper)])])
        self.assertEqual(self.client.delete(f"{URL}{saved['id']}/").status_code, 204)
        self.assertEqual(self.client.delete(f'/api/training/routines/{self.upper.pk}/').status_code, 204)
        response = self.client.post(f"{URL}{saved['id']}/restore/")
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(response.data['code'], 'template_has_archived_workouts')
        self.assertEqual(self.client.post(f'/api/training/routines/{self.upper.pk}/restore/').status_code, 200)
        self.assertEqual(self.client.post(f"{URL}{saved['id']}/restore/").status_code, 200)
        self.assertEqual(self.client.get(URL).data[0]['program_weeks'], saved['program_weeks'])

    def test_sequential_schedule_change_keeps_the_reached_prescription(self):
        from datetime import datetime, time

        start = self.monday()
        saved = self.program([
            self.week([(0, self.upper)]),
            self.week([(0, self.upper)], [self.change(self.bench, weight_kg='5.00')]),
        ])
        self.assign(saved['id'], [self.ana, self.marko], start)
        today = start + timedelta(days=10)
        for athlete, finished, weight in ((self.ana, False, '60.00'), (self.marko, True, '65.00')):
            with self.subTest(finished=finished):
                version = ClientPlanVersion.objects.get(plan__connection__client=athlete)
                routine = version.days.get(week=1).routine
                if finished:
                    stamp = timezone.make_aware(datetime.combine(start, time(12)))
                    WorkoutSession.objects.create(owner=athlete, routine=routine, name=routine.name,
                        started_at=stamp, finished_at=stamp + timedelta(hours=1),
                        plan_snapshot={'assigned_slot': {'version_id': str(version.id), 'index': 0}})
                self.as_user(self.coach)
                url = f'/api/coach/clients/{athlete.pk}/plan/versions/?sequential=1'
                with mock.patch('django.utils.timezone.localdate', return_value=today):
                    response = self.client.post(url, {
                        'connection_id': self.connection_id(athlete), 'request_id': str(uuid.uuid4()),
                        'weeks': None, 'name': '', 'valid_from': (today + timedelta(days=7)).isoformat(),
                        'days': [{'weekday': 1, 'keep_routine_id': str(routine.pk)}],
                    }, format='json')
                self.assertEqual(response.status_code, 201, response.data)
                day = version.plan.versions.get(valid_from=today + timedelta(days=7)).days.get()
                self.assertEqual(day.prescription['exercises'][0]['sets'][0]['weight_kg'], weight)
                self.assertEqual(day.routine.exercises.get().sets.get().weight_kg, float(weight))

    def test_changing_the_plan_midway_keeps_the_weights_reached(self):
        start = self.today
        saved = self.program([
            self.week([(0, self.upper)]), self.week([(0, self.upper), (3, self.lower)], [self.change(self.bench, weight_kg='5.00')]),
        ])
        self.assign(saved['id'], [self.ana], start)
        version = ClientPlanVersion.objects.get()
        kept = version.days.filter(weekday=0).first().routine_id
        self.as_user(self.coach)
        response = self.client.post(f'/api/coach/clients/{self.ana.pk}/plan/versions/', {
            'connection_id': self.connection_id(self.ana), 'request_id': str(uuid.uuid4()), 'weeks': None, 'name': '',
            'valid_from': (start + timedelta(days=7)).isoformat(),
            'days': [{'weekday': 1, 'keep_routine_id': str(kept)}, {'weekday': 4, 'keep_routine_id': str(kept)}],
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        days = list(ClientPlanVersion.objects.get(valid_from=start + timedelta(days=7)).days.all())
        self.assertEqual(len({d.routine_id for d in days}), 1)  # one copy for both days
        self.assertNotEqual(days[0].routine_id, kept)
        self.assertEqual(days[0].prescription['exercises'][0]['sets'][0]['weight_kg'], '65.00')
        self.assertEqual(days[0].routine.exercises.get().sets.get().weight_kg, 65)
        self.assertEqual(Routine.objects.get(pk=kept).exercises.get().sets.get().weight_kg, 60)

    def test_changing_the_plan_midway_starts_from_what_was_prescribed_not_from_the_clients_edits(self):
        saved = self.program([self.week([(0, self.upper)]), self.week([(0, self.upper)], [self.change(self.bench, weight_kg='5.00')])])
        self.assign(saved['id'], [self.ana], self.today)
        kept = ClientPlanVersion.objects.get().days.first().routine
        kept.name = 'Mine now'
        kept.save()
        kept.exercises.get().sets.update(weight_kg='80', reps_min=3)
        self.as_user(self.coach)
        valid_from = self.today + timedelta(days=7)
        response = self.client.post(f'/api/coach/clients/{self.ana.pk}/plan/versions/', {
            'connection_id': self.connection_id(self.ana), 'request_id': str(uuid.uuid4()), 'weeks': None, 'name': '',
            'valid_from': valid_from.isoformat(), 'days': [{'weekday': 1, 'keep_routine_id': str(kept.pk)}],
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        day = ClientPlanVersion.objects.get(valid_from=valid_from).days.get()
        # What he starts and what the plan says are the same numbers.
        self.assertEqual(prescription_of(day.routine), day.prescription)
        self.assertEqual((day.routine.name, day.routine.exercises.get().sets.get().weight_kg), ('Upper A', 65))

    def test_the_client_cannot_change_a_workout_his_coach_set(self):
        saved = self.program([self.week([(0, self.upper)])])
        self.assign(saved['id'], [self.ana], self.today)
        routine = Routine.objects.get(owner=self.ana)
        url = f'/api/training/routines/{routine.pk}/'
        self.as_user(self.ana)
        shown = self.client.get(url).data
        self.assertIs(shown['from_coach'], True)
        body = {'name': 'Mine', 'notes': '', 'exercises': [{'exercise_id': str(self.bench.pk), 'sets': [{'set_type': 'working', 'reps_min': 1}]}]}
        self.assertEqual(self.client.put(url, body, format='json').status_code, 403)
        self.assertEqual(self.client.delete(url).status_code, 403)
        # A copy is his own.
        copy = self.client.post(f'{url}duplicate/').data
        self.assertIs(copy['from_coach'], False)
        self.assertEqual(self.client.put(f"/api/training/routines/{copy['id']}/", body, format='json').status_code, 200)
        # So is the workout itself once they no longer work together.
        CoachConnection.objects.filter(client=self.ana).update(ended_at=timezone.now())
        self.assertIs(self.client.get(url).data['from_coach'], False)
        self.assertEqual(self.client.put(url, body, format='json').status_code, 200)
        self.assertEqual(self.client.delete(url).status_code, 204)
