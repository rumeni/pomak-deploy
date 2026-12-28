"""The coach's daily work with one client: weekly check-in, reviewed week, questionnaire, suggested
goals, payment notes, new clients, files and program copies - and who may see each of them."""

import datetime
import uuid
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.utils import timezone

from coaching.models import (
    ClientIntake, CoachConnection, CoachMessage, CoachStat, CoachTask, ConnectionRequest, GoalProposal, PaymentRecord, WeekFeedback,
)
from coaching.views import end_connection
from coaching.weeks import next_checkin_reminder, send_checkin_reminders
from notifications.push import GUARDS
from progress.models import Goal, Measurement, WeeklyCheckIn
from scheduling.models import Booking, SessionPackage

from .test_plans import PlanTestCase


class DeskCase(PlanTestCase):
    def setUp(self):
        super().setUp()
        self.link = CoachConnection.objects.get(client=self.ana)
        self.monday = self.today - timedelta(days=self.today.weekday())
        self.base = f'/api/coach/clients/{self.ana.pk}/'

    def send(self, method, url, body=None, user=None):
        if user:
            self.as_user(user)
        return getattr(self.client, method)(url, body, format='json')

    def end(self):
        end_connection(CoachConnection.objects.get(pk=self.link.pk), 'client')

    def refused_for_others(self, url):
        """Another coach, the client and the coach after the end of the collaboration get nothing."""
        self.assertEqual(self.send('get', url, user=self.other_coach).status_code, 404)
        self.assertEqual(self.send('get', url, user=self.ana).status_code, 403)
        self.end()
        self.assertEqual(self.send('get', url, user=self.coach).status_code, 404)


class CheckinAgreementTests(DeskCase):
    def agree(self, weekday=None):
        return self.send('put', f'{self.base}checkin/', {
            'connection_id': str(self.link.pk), 'weekday': self.today.weekday() if weekday is None else weekday}, user=self.coach)

    def remind(self, week=None, **body):
        return self.send('post', f'{self.base}checkin/remind/', {
            'connection_id': str(self.link.pk), 'week': (week or self.today).isoformat(), **body}, user=self.coach)

    def test_agreeing_counts_from_today_and_the_client_sees_it(self):
        self.assertEqual(self.agree().status_code, 200)
        self.link.refresh_from_db()
        self.assertEqual(self.link.checkin_since, self.today)
        self.assertEqual(self.send('get', '/api/coach/checkin/', user=self.ana).data['weekday'], self.today.weekday())
        self.assertEqual(self.agree(7).status_code, 400)
        self.refused_for_others(f'{self.base}checkin/')

    @mock.patch('coaching.weeks.notify')
    def test_one_reminder_a_day_and_none_when_it_arrived(self, notify):
        self.assertEqual(self.remind().status_code, 200)
        again = self.remind()
        self.assertEqual((again.status_code, again.data['code']), (409, 'already_reminded'))
        self.assertEqual(notify.call_count, 1)
        CoachConnection.objects.update(checkin_reminded_on=None)
        self.assertEqual(self.remind(self.today - timedelta(weeks=3)).status_code, 400)
        WeeklyCheckIn.objects.create(user=self.ana, week_start=self.monday, shared_with=self.link)
        self.assertEqual(self.remind().status_code, 400)
        self.assertEqual(self.remind(connection_id=str(uuid.uuid4())).status_code, 409)

    @mock.patch('coaching.weeks.notify')
    def test_the_automatic_reminder_goes_once_on_the_agreed_day(self, notify):
        self.agree()
        at = lambda hour: timezone.make_aware(datetime.datetime.combine(self.today, datetime.time(hour)))  # noqa: E731
        send_checkin_reminders(at(9))
        self.assertEqual(notify.call_count, 0)
        self.assertEqual(next_checkin_reminder(at(9)), at(17))
        send_checkin_reminders(at(18))
        send_checkin_reminders(at(19))
        self.assertEqual(notify.call_count, 1)
        self.assertEqual(next_checkin_reminder(at(18)), at(17) + timedelta(days=7))
        guard = notify.call_args.kwargs['guard']
        self.assertTrue(GUARDS[guard['kind']](guard))
        # Turned off, or no longer agreed, while it waited; what the coach himself asks still goes.
        for change in ({'client_checkin_reminders': False}, {'checkin_weekday': None}):
            before = CoachConnection.objects.filter(pk=self.link.pk).values(*change).get()
            CoachConnection.objects.filter(pk=self.link.pk).update(**change)
            self.assertFalse(GUARDS[guard['kind']](guard))
            self.assertTrue(GUARDS[guard['kind']]({**guard, 'automatic': False}))
            CoachConnection.objects.filter(pk=self.link.pk).update(**before)
        WeeklyCheckIn.objects.create(user=self.ana, week_start=self.monday, shared_with=self.link)
        self.assertFalse(GUARDS[guard['kind']](guard))  # it came while the notification waited

    @mock.patch('coaching.weeks.notify')
    def test_a_batch_says_whether_clients_are_left_for_today(self, notify):
        CoachConnection.objects.update(checkin_weekday=self.today.weekday(), checkin_since=self.today)
        self.assertEqual(CoachConnection.objects.count(), 2)
        at = lambda hour: timezone.make_aware(datetime.datetime.combine(self.today, datetime.time(hour)))  # noqa: E731
        self.assertFalse(send_checkin_reminders(at(9), limit=1))
        self.assertTrue(send_checkin_reminders(at(17), limit=1))
        self.assertTrue(send_checkin_reminders(at(17), budget=-1))  # out of time
        self.assertEqual(notify.call_count, 1)
        self.assertFalse(send_checkin_reminders(at(17), limit=1))
        self.assertFalse(send_checkin_reminders(at(17), limit=1))
        self.assertEqual(notify.call_count, 2)

    @mock.patch('coaching.weeks.notify')
    def test_no_automatic_reminder_when_paused_turned_off_or_ended(self, notify):
        self.agree()
        now = timezone.make_aware(datetime.datetime.combine(self.today, datetime.time(18)))
        body = {'connection_id': str(self.link.pk), 'reminders': False}
        self.assertFalse(self.send('patch', '/api/coach/checkin/', body, user=self.ana).data['reminders'])
        send_checkin_reminders(now)
        CoachConnection.objects.update(client_checkin_reminders=True, paused_at=now)
        send_checkin_reminders(now)
        CoachConnection.objects.update(paused_at=None)
        self.end()
        send_checkin_reminders(now)
        notify.assert_not_called()


    @mock.patch('notifications.push.kick')
    def test_the_queue_worker_hears_of_every_change_of_the_agreement(self, kick):
        def kicks(call):
            kick.reset_mock()
            with self.captureOnCommitCallbacks(execute=True):
                self.assertEqual(call().status_code, 200)
            return kick.call_count

        status = lambda value: self.send('patch', self.base, {'status': value}, user=self.coach)  # noqa: E731
        self.assertEqual(kicks(self.agree), 1)
        self.assertEqual(kicks(self.agree), 0)  # the same day again
        body = {'connection_id': str(self.link.pk), 'reminders': True}
        self.assertEqual(kicks(lambda: self.send('patch', '/api/coach/checkin/', body, user=self.ana)), 1)
        kicks(lambda: status('paused'))
        self.assertEqual(kicks(lambda: status('active')), 1)


class ReviewedWeekTests(DeskCase):
    def review(self, **body):
        return self.send('post', f'{self.base}weeks/{self.today}/reviewed/', {'connection_id': str(self.link.pk), **body}, user=self.coach)

    def test_reviewing_closes_the_task_sends_the_comment_once_and_shows_the_agreement(self):
        WeeklyCheckIn.objects.create(user=self.ana, week_start=self.monday, shared_with=self.link, energy=4, sleep=2)
        CoachTask.objects.create(connection=self.link, kind='weekly_checkin', key=self.monday.isoformat(), event_at=timezone.now())
        body = {'message_id': str(uuid.uuid4()), 'comment': 'Bravo', 'next_steps': 'Tri treninga'}
        with mock.patch('coaching.weeks.notify') as notify:
            self.assertEqual(self.review(**body).status_code, 200)
            self.assertEqual(self.review(**body).status_code, 200)
            self.assertEqual(notify.call_count, 1)
        self.assertEqual(CoachMessage.objects.get().week_start, self.monday)
        self.assertEqual(CoachTask.objects.get(kind='weekly_checkin').status, 'done')
        mine = self.send('get', f'/api/progress/weeks/{self.today}/review/', user=self.ana).data
        self.assertEqual((mine['feedback']['next_steps'], mine['check_in']['sleep'], mine['check_in']['energy']), ('Tri treninga', 2, 4))
        # Looking again without new words keeps the agreement.
        self.assertEqual(self.review().data['next_steps'], 'Tri treninga')

    def test_only_this_coach_this_collaboration_and_a_week_that_began(self):
        self.assertEqual(self.review(connection_id=str(uuid.uuid4())).status_code, 409)
        ahead = self.send('post', f'{self.base}weeks/{self.today + timedelta(days=7)}/reviewed/', {'connection_id': str(self.link.pk)}, user=self.coach)
        self.assertEqual(ahead.status_code, 400)
        self.assertEqual(self.review(comment='x').status_code, 400)
        self.as_user(self.other_coach)
        self.assertEqual(self.client.post(f'{self.base}weeks/{self.today}/reviewed/', {'connection_id': str(self.link.pk)}, format='json').status_code, 409)
        self.assertFalse(WeekFeedback.objects.exists())

    def test_an_older_app_keeps_the_answers_it_does_not_know(self):
        url = f'/api/progress/weeks/{self.today}/review/'
        self.send('put', url, {'week_rating': 5, 'change_wish': 'Manje nogu', 'share_with': str(self.link.pk)}, user=self.ana)
        old = self.send('put', url, {'energy': 3, 'progress': None, 'nutrition': None, 'satisfaction': None, 'hardest': '', 'notes': '', 'share_with': str(self.link.pk)})
        self.assertEqual((old.data['check_in']['week_rating'], old.data['check_in']['change_wish'], old.data['check_in']['energy']), (5, 'Manje nogu', 3))
        self.assertEqual(self.send('put', url, {'sleep': 6, 'share_with': None}).status_code, 400)
        # Taken back: the coach sees neither the new nor the old answers.
        self.send('put', url, {'energy': 3, 'share_with': None})
        self.assertIsNone(self.send('get', f'{self.base}weeks/{self.today}/', user=self.coach).data['check_in'])

    def test_the_week_before_is_compared_only_in_what_is_shared(self):
        week = self.send('get', f'{self.base}weeks/{self.today}/', user=self.coach).data
        self.assertEqual((week['previous']['workouts'], week['previous']['nutrition'], week['previous']['readiness']), (0, None, None))
        CoachConnection.objects.update(share_nutrition=True)
        self.assertIsNotNone(self.send('get', f'{self.base}weeks/{self.today}/').data['previous']['nutrition'])


class IntakeTests(DeskCase):
    def test_written_for_one_collaboration_and_taken_back(self):
        body = {'connection_id': str(self.link.pk), 'goals': 'Snaga', 'days_per_week': 3, 'limitations': 'Koleno'}
        self.assertEqual(self.send('put', '/api/coach/intake/', body, user=self.ana).status_code, 200)
        self.assertEqual(self.send('put', '/api/coach/intake/', {'connection_id': str(self.link.pk)}).status_code, 400)
        self.assertEqual(self.send('put', '/api/coach/intake/', {**body, 'connection_id': str(uuid.uuid4())}).status_code, 409)
        self.assertEqual(self.send('put', '/api/coach/intake/', {**body, 'days_per_week': 9}).status_code, 400)
        self.assertEqual(self.send('get', f'{self.base}intake/', user=self.coach).data['intake']['limitations'], 'Koleno')
        before = CoachConnection.objects.get(pk=self.link.pk).access_version
        self.assertEqual(self.send('delete', f'/api/coach/intake/?connection_id={self.link.pk}', user=self.ana).status_code, 204)
        self.assertGreater(CoachConnection.objects.get(pk=self.link.pk).access_version, before)
        self.assertIsNone(self.send('get', f'{self.base}intake/', user=self.coach).data['intake'])
        self.refused_for_others(f'{self.base}intake/')

    def test_a_new_collaboration_starts_without_the_old_answers(self):
        ClientIntake.objects.create(connection=self.link, goals='Staro')
        self.end()
        CoachConnection.objects.create(coach=self.other_coach, client=self.ana)
        self.assertIsNone(self.send('get', f'{self.base}intake/', user=self.other_coach).data['intake'])
        self.assertIsNone(self.send('get', '/api/coach/intake/', user=self.ana).data['intake'])


class GoalProposalTests(DeskCase):
    def propose(self, **body):
        return self.send('post', f'{self.base}goal-proposals/', {
            'id': str(uuid.uuid4()), 'connection_id': str(self.link.pk), 'kind': 'workouts_per_week', 'target_value': '4', **body}, user=self.coach)

    def answer(self, pk, **body):
        return self.send('post', f'/api/coach/goal-proposals/{pk}/answer/', body, user=self.ana)

    def test_nothing_changes_until_the_client_accepts(self):
        own = Goal.objects.create(user=self.ana, kind='workouts_per_week', target_value=2, start_date=self.today)
        made = self.propose(note='Probaj').data['proposals'][0]
        self.assertEqual(Goal.objects.count(), 1)
        self.assertEqual(self.answer(made['id'], accept=True).status_code, 400)  # his own goal is active
        self.assertEqual(self.answer(made['id'], accept=True, replace=True).data['status'], 'accepted')
        own.refresh_from_db()
        self.assertEqual(own.status, 'abandoned')
        self.assertEqual(Goal.objects.get(status='active').target_value, 4)
        mine = self.send('get', '/api/coach/goal-proposals/', user=self.ana).data
        self.assertEqual((mine['proposals'], len(mine['accepted_goal_ids'])), ([], 1))
        self.assertEqual(self.answer(made['id'], accept=True, replace=True).status_code, 200)
        self.assertEqual(Goal.objects.count(), 2)

    def test_declined_replaced_withdrawn_and_foreign(self):
        first = self.propose().data['proposals'][0]
        second = self.propose(target_value='5').data['proposals'][0]
        self.assertEqual(GoalProposal.objects.get(pk=first['id']).status, 'withdrawn')
        self.assertEqual(self.answer(first['id'], accept=True).status_code, 400)
        self.assertEqual(self.answer(second['id'], accept=False).data['status'], 'declined')
        self.assertFalse(Goal.objects.exists())
        third = self.propose().data['proposals'][0]
        self.assertEqual(self.send('post', f"/api/coach/goal-proposals/{third['id']}/answer/", {'accept': True}, user=self.marko).status_code, 404)
        self.assertEqual(self.send('delete', f"{self.base}goal-proposals/{third['id']}/", user=self.other_coach).status_code, 404)
        self.assertEqual(self.send('delete', f"{self.base}goal-proposals/{third['id']}/", user=self.coach).status_code, 204)
        self.assertEqual(self.propose(target_value='4.5').status_code, 400)

    def test_body_measurements_only_with_consent(self):
        self.assertEqual(self.propose(kind='weight', target_value='75').status_code, 400)
        CoachConnection.objects.update(share_measurements=True)
        made = self.propose(kind='weight', target_value='75').data['proposals'][0]
        Measurement.objects.create(user=self.ana, kind='weight', value='80', measured_on=self.today)
        self.assertEqual(self.answer(made['id'], accept=True).status_code, 200)
        CoachConnection.objects.update(share_measurements=False)
        self.assertEqual(self.send('get', f'{self.base}goal-proposals/', user=self.coach).data['proposals'], [])


class BusinessTests(DeskCase):
    def pay(self, method='post', url='/api/coach/payments/', user=None, **body):
        return self.send(method, url, {'connection_id': str(self.link.pk), 'description': 'Mart', 'amount': '6000', 'paid': '0', **body}, user=user or self.coach)

    def test_records_are_the_coachs_alone_and_made_once(self):
        record = str(uuid.uuid4())
        self.assertEqual(self.pay(id=record, due_on=(self.today - timedelta(days=1)).isoformat()).status_code, 201)
        self.assertEqual(self.pay(id=record, due_on=(self.today - timedelta(days=1)).isoformat()).status_code, 200)
        self.assertEqual(self.pay(id=record, amount='1').status_code, 400)
        self.assertEqual(PaymentRecord.objects.count(), 1)
        url = f'/api/coach/payments/{record}/'
        got = self.pay('put', url, paid='2000', paid_on=self.today.isoformat())
        self.assertEqual((got.data['status'], got.data['overdue']), ('partial', False))
        money = self.send('get', '/api/coach/business/').data['money'][0]
        self.assertEqual((money['outstanding'], money['paid_this_month']), ('4000.00', '2000.00'))
        self.assertEqual(self.pay('put', url, paid='7000').status_code, 400)
        self.assertEqual(self.pay('put', url, user=self.other_coach).status_code, 404)
        self.assertEqual(self.send('delete', url).status_code, 404)
        self.assertEqual(self.pay(id=str(uuid.uuid4()), user=self.other_coach).status_code, 400)
        self.assertEqual(self.send('get', '/api/coach/payments/').data, [])
        for path in ('payments', 'business', 'leads'):
            self.assertEqual(self.send('get', f'/api/coach/{path}/', user=self.ana).status_code, 403)
        # A late payment can still be noted after the end; the client's own file never has it.
        self.end()
        self.assertEqual(self.pay('put', url, paid='6000').data['status'], 'paid')
        from accounts.export import collect

        self.assertEqual(collect(self.ana)['coaching']['payment_records'], [])
        self.assertEqual(len(collect(self.coach)['coaching']['payment_records']), 1)

    def test_an_instalment_of_an_earlier_month_is_not_received_this_month(self):
        record = str(uuid.uuid4())
        url = f'/api/coach/payments/{record}/'
        this_month = lambda: self.send('get', '/api/coach/business/', user=self.coach).data['money'][0]['paid_this_month']  # noqa: E731
        now, before = self.today.isoformat(), (self.today.replace(day=1) - timedelta(days=3)).isoformat()
        self.assertEqual(self.pay(id=record, paid='1000', paid_on=before).status_code, 201)
        self.assertEqual(Decimal(this_month()), 0)
        for _again in range(2):  # a retry changes nothing
            self.assertEqual(self.pay('put', url, paid='2500', paid_on=now).status_code, 200)
            self.assertEqual(this_month(), '1500.00')
        self.pay('put', url, paid='3000', paid_on=now)  # one more this month
        self.assertEqual(this_month(), '2000.00')
        self.pay('put', url, paid='0')  # nothing was received after all
        self.pay('put', url, paid='500', paid_on=now)
        self.assertEqual(this_month(), '500.00')
        # Only the date was wrong: all of it is of this month.
        other = str(uuid.uuid4())
        self.pay(id=other, paid='100', paid_on=before)
        self.pay('put', f'/api/coach/payments/{other}/', paid='100', paid_on=now)
        self.assertEqual(this_month(), '600.00')

    def test_leads_are_totals_without_people(self):
        CoachStat.objects.create(coach=self.coach, day=self.today, kind='view', source='qr', count=7)
        ConnectionRequest.objects.create(coach=self.coach, client=self.stranger, status='declined')
        got = self.send('get', '/api/coach/leads/?days=30', user=self.coach).data
        self.assertEqual((got['views'], got['requests']['received'], got['requests']['declined'], got['started']['total']), (7, 1, 1, 2))
        self.assertNotIn(str(self.stranger.pk), str(got))
        self.assertEqual(self.send('get', '/api/coach/leads/?days=5').status_code, 400)


class ExportTests(DeskCase):
    def file(self, kind, **params):
        self.as_user(self.coach)
        got = self.client.get(f'{self.base}export/', {'kind': kind, **params})
        return got.content.decode('utf-8') if got.status_code == 200 else got.status_code

    def test_columns_follow_the_consents(self):
        CoachConnection.objects.update(share_measurements=False)
        self.assertNotIn('kcal', self.file('report'))
        CoachConnection.objects.update(share_nutrition=True)
        self.assertIn('kcal', self.file('report'))
        Measurement.objects.create(user=self.ana, kind='weight', value='81.30', measured_on=self.today)
        self.assertNotIn('81.30', self.file('report'))
        CoachConnection.objects.update(share_measurements=True)
        self.assertIn('81.30', self.file('report'))

    def test_every_kind_and_a_formula_in_a_name_is_only_text(self):
        from training.models import SessionExercise, SetLog, WorkoutSession

        now = timezone.now()
        session = WorkoutSession.objects.create(owner=self.ana, name='=CMD()', started_at=now - timedelta(minutes=5), finished_at=now)
        item = SessionExercise.objects.create(session=session, exercise=self.bench, position=0)
        SetLog.objects.create(session_exercise=item, position=0, set_type='working', reps=5, weight_kg=60)
        self.assertIn("'=CMD()", self.file('workouts'))
        self.assertIn('60.00', self.file('exercise', exercise_id=str(self.bench.pk)))
        self.assertEqual(self.file('exercise', exercise_id='x'), 400)
        package = SessionPackage.objects.create(coach=self.coach, client=self.ana, connection=self.link, name='Deset', total=10, valid_from=self.today)
        Booking.objects.create(coach=self.coach, client=self.ana, connection=self.link, type_name='PT', type_mode='online', package=package,
                               starts_at=now - timedelta(minutes=5), ends_at=now, status='confirmed', created_by='coach')
        self.assertIn('PT', self.file('sessions'))
        self.assertIn('Deset,10,1,9', self.file('packages'))
        self.assertEqual(self.file('all'), 400)
        self.assertEqual(self.file('report', **{'from': '2020-01-01'}), 400)
        self.refused_for_others(f'{self.base}export/?kind=packages')


class ExerciseAnalyticsTests(DeskCase):
    def test_the_coach_sees_the_clients_exercises_and_nobody_elses(self):
        self.assertEqual(self.send('get', f'{self.base}exercises/', user=self.coach).data['exercises'], [])
        self.assertEqual(self.send('get', f'{self.base}exercises/{self.bench.pk}/').data['history'], [])
        gone = self.send('get', f'{self.base}exercises/{self.secret.pk}/')
        self.assertEqual((gone.status_code, gone.data['code']), (404, 'exercise_not_found'))
        self.assertEqual(self.send('get', f'{self.base}stats/?period=180').status_code, 200)
        self.refused_for_others(f'{self.base}exercises/{self.bench.pk}/')


class TemplateCopyTests(DeskCase):
    def test_a_copy_is_independent_and_made_once(self):
        source = self.template()
        url, body = f"/api/coach/templates/{source['id']}/copy/", {'id': str(uuid.uuid4()), 'name': 'Za Anu'}
        self.assertEqual(self.send('post', url, body).status_code, 201)
        again = self.send('post', url, body)
        self.assertEqual((again.status_code, again.data['days'], again.data['name']), (200, source['days'], 'Za Anu'))
        self.assertEqual(len(self.send('get', '/api/coach/templates/').data), 2)
        self.assertEqual(self.send('post', url, {**body, 'id': str(uuid.uuid4())}, user=self.other_coach).status_code, 404)
