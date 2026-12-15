"""A coach's program read from a file: workouts saved with it, notes and workout-scoped changes,
carried to each client's own copies when it is assigned."""
import uuid
from datetime import timedelta

from coaching.models import ProgramTemplate
from training.models import Routine

from .test_plans import PlanTestCase
from .test_program_weeks import URL, ProgramWeeksTests


class MultiWeekTemplateTests(PlanTestCase):
    week, change, body, program, plan_on, monday = (
        ProgramWeeksTests.week, ProgramWeeksTests.change, ProgramWeeksTests.body, ProgramWeeksTests.program,
        ProgramWeeksTests.plan_on, ProgramWeeksTests.monday,
    )

    def imported(self):
        a = str(uuid.uuid4())
        routine = {'id': a, 'name': 'Trening 1', 'notes': '', 'exercises': [
            {'exercise_id': str(self.bench.pk), 'rest_seconds': 90, 'notes': '', 'sets': [
                {'set_type': 'working', 'reps_min': 10, 'reps_max': 10, 'weight_kg': '50.00'}]}
            for _times in range(2)]}  # the same exercise twice
        days = [{'weekday': 0, 'routine_id': a}]
        weeks = [
            {'days': days, 'changes': [], 'notes': [{'routine_id': a, 'exercise_id': None, 'occurrence': None, 'text': 'Stomak: 3 kruga'}]},
            {'days': days, 'changes': [{**self.change(self.bench, 'once', reps=2), 'routine_id': a, 'occurrence': 2}],
             'notes': [{'routine_id': a, 'exercise_id': str(self.bench.pk), 'occurrence': 2, 'text': 'Tempo 3-2-1-0'},
                       {'routine_id': None, 'exercise_id': None, 'occurrence': None, 'text': 'Deload'}]},
        ]
        return a, {**self.body(weeks), 'routines': [routine]}

    def test_saved_with_its_workouts_once_and_assigned_with_notes_and_scoped_changes(self):
        a, body = self.imported()
        self.as_user(self.coach)
        first = self.client.post(URL, body, format='json')
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(first.data['program_weeks'], body['program_weeks'])
        self.assertEqual(self.client.post(URL, body, format='json').status_code, 200)  # repeated
        self.assertEqual(Routine.objects.filter(pk=a, owner=self.coach).count(), 1)

        start = self.monday()
        self.assertTrue(self.assign(first.data['id'], [self.ana], start).data['results'][0]['ok'])
        week1 = self.plan_on(self.ana, start)['today']['routine']
        week2 = self.plan_on(self.ana, start + timedelta(days=7))['today']['routine']
        self.assertEqual(week1['week_notes'], ['Stomak: 3 kruga'])
        self.assertEqual([e['sets'][0]['reps_min'] for e in week2['exercises']], [10, 12])
        self.assertEqual([e['notes'] for e in week2['exercises']], ['', 'Tempo 3-2-1-0'])
        self.assertEqual(week2['week_notes'], ['Deload'])

    def test_a_late_repeat_of_the_first_save_does_not_write_over_later_edits(self):
        _a, body = self.imported()
        self.as_user(self.coach)
        saved = self.client.post(URL, body, format='json').data
        edited = {**{k: v for k, v in body.items() if k != 'routines'}, 'name': 'Promenjen', 'revision': saved['updated_at']}
        self.assertEqual(self.client.put(f"{URL}{saved['id']}/", edited, format='json').status_code, 200)
        late = self.client.post(f'{URL}?create_only=1', body, format='json')
        self.assertEqual(late.status_code, 409, late.data)
        self.assertEqual(ProgramTemplate.objects.get().name, 'Promenjen')

    def test_nothing_is_saved_when_the_program_is_refused(self):
        a, body = self.imported()
        body['program_weeks'][1]['changes'][0]['routine_id'] = str(uuid.uuid4())
        self.as_user(self.coach)
        self.assertEqual(self.client.post(URL, body, format='json').status_code, 400)
        self.assertFalse(Routine.objects.filter(pk=a).exists())
        self.assertFalse(ProgramTemplate.objects.exists())

    def test_an_older_app_cannot_save_over_them(self):
        _a, body = self.imported()
        self.as_user(self.coach)
        saved = self.client.post(URL, body, format='json').data
        old = {**{k: v for k, v in body.items() if k != 'routines'}, 'program_weeks': [
            {'days': w['days'], 'changes': []} for w in saved['program_weeks']]}
        response = self.client.put(f"{URL}{saved['id']}/", old, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(len(ProgramTemplate.objects.get().week_notes), 3)

    def test_an_app_from_before_weeks_cannot_save_over_notes_either(self):
        a, body = self.imported()
        body['program_weeks'] = body['program_weeks'][:1]
        self.as_user(self.coach)
        saved = self.client.post(URL, body, format='json').data
        old = {'name': 'Snaga', 'notes': '', 'weeks': None, 'days': [{'weekday': 0, 'routine_id': a}]}
        response = self.client.put(f"{URL}{saved['id']}/", old, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(len(ProgramTemplate.objects.get().week_notes), 1)

    def test_another_coachs_workout_id_is_refused(self):
        theirs = Routine.objects.create(owner=self.other_coach, name='Tuđ')
        _a, body = self.imported()
        body['routines'][0]['id'] = str(theirs.pk)
        self.as_user(self.coach)
        self.assertEqual(self.client.post(URL, body, format='json').status_code, 400)
