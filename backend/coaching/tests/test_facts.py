"""Where a client stands: program state, how the plan went, tasks raised from facts, the board."""

import datetime
from datetime import date, timedelta
from unittest import mock

from django.db import connection as db
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from accounts.models import User
from coaching.facts import load_facts, program_state, week_adherence
from coaching.models import (
    ClientPlan, ClientPlanDay, ClientPlanVersion, CoachConnection, CoachProfile, CoachTask, ProgramTemplate, ServiceAgreement,
)
from coaching.tasks import FACT_KINDS, sync_tasks
from progress.models import Goal, WeeklyCheckIn
from scheduling.models import Booking, SessionPackage
from training.models import RoutineSet, Routine, SessionExercise, SetLog, WorkoutSession

from .test_plans import PlanTestCase

# A Wednesday at noon (UTC); its week starts on 2 March.
WED = datetime.datetime(2026, 3, 4, 12, tzinfo=datetime.UTC)
MON = date(2026, 3, 2)


class FactsCase(PlanTestCase):
    def setUp(self):
        super().setUp()
        self.link = CoachConnection.objects.get(client=self.ana)
        self.since(date(2026, 1, 1))
        self.a = Routine.objects.create(owner=self.ana, name='A')
        self.b = Routine.objects.create(owner=self.ana, name='B')

    def since(self, day, link=None):
        moment = datetime.datetime.combine(day, datetime.time(8), tzinfo=datetime.UTC)
        CoachConnection.objects.filter(pk=(link or self.link).pk).update(created_at=moment, active_since=moment)
        self.link.refresh_from_db()

    def plan(self, days, *, start=MON, weeks=None, template=False, program_weeks=1, link=None):
        """days: [(week, weekday, routine)]"""
        plan, _ = ClientPlan.objects.get_or_create(connection=link or self.link)
        source = ProgramTemplate.objects.create(coach=self.coach, name='T') if template else None
        version = ClientPlanVersion.objects.create(plan=plan, valid_from=start, weeks=weeks, name='Snaga', template=source, program_weeks=program_weeks)
        ClientPlanDay.objects.bulk_create([
            ClientPlanDay(version=version, week=w, weekday=d, routine=r, prescription={'name': r.name, 'exercises': []}) for w, d, r in days
        ])
        return version

    def train(self, day, routine=None, *, hour=10, sets=True, offset=60, owner=None):
        start = datetime.datetime.combine(day, datetime.time(hour), tzinfo=datetime.UTC)
        session = WorkoutSession.objects.create(
            owner=owner or self.ana, name='W', routine=routine, started_at=start, finished_at=start + timedelta(hours=1), utc_offset_minutes=offset,
        )
        if sets:
            item = SessionExercise.objects.create(session=session, exercise=self.bench, position=0)
            SetLog.objects.create(session_exercise=item, position=0, set_type=RoutineSet.SetType.WORKING, reps=5, weight_kg=50)
        return session

    def facts(self, now=WED, **kwargs):
        link = CoachConnection.objects.select_related('client__profile', 'coach__coach_profile').get(pk=self.link.pk)
        return load_facts([link], now, **kwargs)[link.pk]

    def week(self, monday=MON, now=WED, **kwargs):
        got = week_adherence(self.facts(now, **kwargs), monday)
        return {k: got[k] for k in ('mode', 'planned', 'done', 'missed', 'due', 'extra', 'percent')}


class AdherenceTests(FactsCase):
    def test_done_missed_due_and_extra_in_a_calendar_week(self):
        self.plan([(1, 0, self.a), (1, 1, self.b), (1, 3, self.a), (1, 5, self.b)])
        self.train(MON, self.a)
        self.train(MON, None, hour=18)  # his own workout: extra, never fills a day
        # Monday done, Tuesday missed, Thursday and Saturday still ahead: no percentage yet.
        self.assertEqual(self.week(), {'mode': 'calendar', 'planned': 4, 'done': 1, 'missed': 1, 'due': 2, 'extra': 1, 'percent': None})
        after = WED + timedelta(days=7)
        self.train(MON + timedelta(days=3), self.a)
        self.train(MON + timedelta(days=6), self.b)  # Saturday's (or Tuesday's), done on Sunday
        self.assertEqual(self.week(now=after), {'mode': 'calendar', 'planned': 4, 'done': 3, 'missed': 1, 'due': 0, 'extra': 1, 'percent': 75})

    def test_one_workout_fills_one_day_and_a_repeat_is_extra(self):
        self.plan([(1, 0, self.a), (1, 2, self.b)])
        self.train(MON, self.a)
        self.train(MON + timedelta(days=1), self.a)
        self.assertEqual(self.week()['done'], 1)
        self.assertEqual(self.week()['extra'], 1)

    def test_no_percentage_while_a_missed_day_can_still_be_made_up(self):
        self.plan([(1, 0, self.a)])
        self.assertEqual((self.week()['missed'], self.week()['percent']), (1, None))
        sunday = WED + timedelta(days=4)
        self.assertIsNone(self.week(now=sunday)['percent'])
        self.assertEqual(self.week(now=sunday + timedelta(days=1))['percent'], 0)
        self.train(MON + timedelta(days=5), self.a)
        self.assertIsNone(self.week(now=sunday)['percent'])
        self.assertEqual(self.week(now=sunday + timedelta(days=1))['percent'], 100)

    def test_an_emptied_workout_does_not_count_and_a_deleted_one_goes_away(self):
        self.plan([(1, 0, self.a)])
        self.train(MON, self.a, sets=False)
        self.assertEqual((self.week()['done'], self.week()['missed']), (0, 1))
        done = self.train(MON, self.a, hour=12)
        self.assertEqual(self.week()['done'], 1)
        done.delete()
        self.assertEqual(self.week()['missed'], 1)

    def test_the_day_is_the_clients_own_and_a_late_upload_counts_in_its_week(self):
        self.plan([(1, 0, self.a)])
        # 23:30 UTC on Sunday is Monday 00:30 at the client's.
        late = self.train(MON - timedelta(days=1), self.a, hour=23)
        WorkoutSession.objects.filter(pk=late.pk).update(created_at=WED)
        self.assertEqual(self.week()['done'], 1)
        self.assertEqual(self.week(MON - timedelta(weeks=1))['extra'], 0)

    def test_the_clients_date_is_known_also_after_a_long_break(self):
        self.train(MON - timedelta(weeks=8), offset=-300)
        # Monday 00:30 in Belgrade is still Sunday at the client's.
        now = datetime.datetime(2026, 3, 1, 23, 30, tzinfo=datetime.UTC)
        for weeks in (1, 12):
            facts = self.facts(now, weeks=weeks)
            self.assertEqual(facts.today, MON - timedelta(days=1))
            self.assertEqual(facts.last_workout_at.date(), MON - timedelta(weeks=8))

    def test_a_plan_changed_in_the_middle_of_the_week(self):
        self.plan([(1, 0, self.a), (1, 2, self.a), (1, 4, self.a)], start=MON - timedelta(weeks=2))
        self.plan([(1, 4, self.b)], start=MON + timedelta(days=2))  # from Wednesday only Friday is planned
        self.train(MON, self.a)
        self.train(MON + timedelta(days=4), self.b)
        self.assertEqual(self.week(now=WED + timedelta(days=7)), {
            'mode': 'calendar', 'planned': 2, 'done': 2, 'missed': 0, 'due': 0, 'extra': 0, 'percent': 100})

    def test_days_before_the_collaboration_and_in_a_pause_are_not_missed(self):
        self.plan([(1, d, self.a) for d in range(7)])
        self.since(MON + timedelta(days=1))
        self.assertEqual(self.week(now=WED + timedelta(days=7))['planned'], 6)
        day = datetime.datetime(2026, 3, 5, 8, tzinfo=datetime.UTC)
        # Paused from Thursday to Saturday, resumed on Saturday.
        CoachConnection.objects.filter(pk=self.link.pk).update(last_paused_at=day, active_since=day + timedelta(days=2))
        self.assertEqual(self.week(now=WED + timedelta(days=7))['planned'], 4)
        # Still paused from Thursday on.
        self.since(MON + timedelta(days=1))
        CoachConnection.objects.filter(pk=self.link.pk).update(last_paused_at=None, paused_at=day)
        self.assertEqual(self.week(now=WED + timedelta(days=7))['planned'], 2)

    def test_no_percentage_when_an_old_pause_is_not_known_to_the_day(self):
        self.plan([(1, 0, self.a), (1, 4, self.a)])
        # Resumed on Thursday, but when the pause began was not recorded (older data).
        CoachConnection.objects.filter(pk=self.link.pk).update(active_since=datetime.datetime(2026, 3, 5, 8, tzinfo=datetime.UTC))
        self.train(MON + timedelta(days=4), self.a)
        got = self.week(now=WED + timedelta(days=7))
        self.assertEqual((got['planned'], got['done'], got['missed'], got['percent']), (1, 1, 0, None))

    def test_an_earlier_pause_stays_known_after_another_one(self):
        def status(value, day):
            moment = datetime.datetime.combine(day, datetime.time(10), tzinfo=datetime.UTC)
            with mock.patch('coaching.views.timezone.now', return_value=moment):
                self.assertEqual(self.client.patch(f'/api/coach/clients/{self.ana.pk}/', {'status': value}, format='json').status_code, 200)

        self.as_user(self.coach)
        self.plan([(1, d, self.a) for d in range(7)])
        after = WED + timedelta(weeks=5)
        status('paused', MON + timedelta(days=1))
        status('active', MON + timedelta(days=4))  # Tuesday, Wednesday and Thursday
        first = self.week(now=after)
        self.assertEqual((first['planned'], first['percent']), (4, 0))
        for week in (1, 2):
            status('paused', MON + timedelta(weeks=week))
            status('active', MON + timedelta(weeks=week, days=2))
            self.assertEqual(self.week(now=after, weeks=5), first)
            self.assertEqual(self.week(MON + timedelta(weeks=week), now=after, weeks=5)['planned'], 5)
        self.link.refresh_from_db()
        self.assertEqual(self.link.earlier_pauses, [['2026-03-03', '2026-03-06'], ['2026-03-09', '2026-03-11']])
        # One whose start was never recorded stays unknown after a recorded one.
        CoachConnection.objects.filter(pk=self.link.pk).update(earlier_pauses=[], last_paused_at=None)
        status('paused', MON + timedelta(weeks=3))
        status('active', MON + timedelta(weeks=3, days=1))
        self.assertIsNone(self.week(now=after, weeks=5)['percent'])

    def test_a_program_that_goes_on_by_completion_never_misses(self):
        self.plan([(1, 0, self.a), (1, 3, self.b)], template=True, start=MON - timedelta(weeks=1))
        self.train(MON + timedelta(days=1), self.a)
        got = self.week(now=WED + timedelta(days=7))
        self.assertEqual((got['mode'], got['done'], got['missed'], got['planned'], got['percent']), ('sequence', 1, 0, None, None))

    def test_without_a_plan_only_the_workouts_are_counted(self):
        self.train(MON)
        self.assertEqual(self.week(), {'mode': 'none', 'planned': None, 'done': 0, 'missed': 0, 'due': 0, 'extra': 1, 'percent': None})


class ProgramStateTests(FactsCase):
    def state(self, now=WED):
        return program_state(self.facts(now))

    def test_calendar_plan_from_upcoming_to_finished(self):
        self.assertEqual(self.state()['state'], 'none')
        self.plan([(1, 0, self.a)], start=MON, weeks=2)
        self.assertEqual(self.state(WED - timedelta(days=7))['state'], 'upcoming')
        now = self.state()
        self.assertEqual((now['state'], now['week'], now['ends_on']), ('active', 1, date(2026, 3, 15)))
        self.assertEqual(self.state(WED + timedelta(days=7))['state'], 'ending')
        self.assertEqual(self.state(WED + timedelta(days=14))['state'], 'finished')
        self.plan([(1, 0, self.b)], start=MON + timedelta(weeks=2))
        self.assertEqual(self.state(WED + timedelta(days=7))['state'], 'active')  # the next one is ready

    def test_a_program_by_completion_ends_with_its_last_workout_not_with_the_date(self):
        self.plan([(1, 0, self.a), (1, 3, self.b)], template=True, weeks=2, start=MON - timedelta(weeks=8))
        far = self.state()
        self.assertEqual((far['state'], far['done'], far['total'], far['left']), ('active', 0, 4, 4))
        self.train(date(2026, 1, 12), self.a)
        self.train(date(2026, 1, 15), self.b)
        self.assertEqual((self.state()['state'], self.state()['week']), ('ending', 2))
        self.train(MON, self.a)
        self.train(MON + timedelta(days=1), self.b)
        self.assertEqual((self.state()['state'], self.state()['left']), ('finished', 0))

    def test_a_successor_from_tomorrow_does_not_hide_what_was_done_of_todays_program(self):
        self.plan([(1, 0, self.a), (1, 3, self.b)], template=True, weeks=4, start=MON - timedelta(weeks=8))
        self.train(date(2026, 1, 12), self.a)
        self.train(date(2026, 1, 15), self.b)
        self.train(MON, self.a)
        before = self.state()
        self.assertEqual((before['done'], before['week'], before['left']), (3, 2, 5))
        self.plan([(1, 0, self.b)], template=True, weeks=4, start=WED.date() + timedelta(days=1))
        after = self.state()
        self.assertEqual((after['done'], after['week'], after['left']), (3, 2, 5))
        self.assertEqual(after['upcoming']['valid_from'], WED.date() + timedelta(days=1))

    def test_an_open_ended_plan_never_ends_and_a_stopped_one_is_no_program(self):
        self.plan([(1, 0, self.a)], start=MON - timedelta(weeks=8))
        self.assertEqual(self.state()['state'], 'active')
        self.plan([], start=MON)
        self.assertEqual(self.state()['state'], 'none')


class FactTaskTests(FactsCase):
    """At the present moment, as the poll of the coach's app runs it."""

    def setUp(self):
        super().setUp()
        CoachConnection.objects.filter(client=self.marko).delete()
        self.recent(1)

    def recent(self, days):
        moment = timezone.now() - timedelta(days=days)
        CoachConnection.objects.filter(pk=self.link.pk).update(created_at=moment, active_since=moment)

    def sync(self):
        sync_tasks(CoachConnection.objects.filter(pk=self.link.pk).select_related('client__profile', 'coach__coach_profile'))
        return sorted(CoachTask.objects.filter(connection=self.link, status='open', kind__in=FACT_KINDS).values_list('kind', flat=True))

    def test_no_program_closes_when_one_is_assigned_and_never_repeats(self):
        self.assertEqual(self.sync(), ['no_program'])
        self.assertEqual(self.sync(), ['no_program'])
        self.assertEqual(CoachTask.objects.count(), 1)
        self.plan([(1, 0, self.a)], start=self.today + timedelta(days=3))
        self.assertEqual(self.sync(), [])

    def test_a_closed_task_stays_closed_and_one_closed_by_itself_can_come_back(self):
        self.sync()
        CoachTask.objects.update(status='done', resolved_at=timezone.now(), auto_resolved=False)
        self.assertEqual(self.sync(), [])
        CoachTask.objects.update(auto_resolved=True)
        self.assertEqual(self.sync(), ['no_program'])
        self.assertEqual(CoachTask.objects.count(), 1)

    def test_a_client_who_does_not_track_training_or_is_paused_raises_nothing(self):
        self.recent(20)
        self.ana.profile.tracks_training = False
        self.ana.profile.save()
        self.assertEqual(self.sync(), [])
        self.ana.profile.tracks_training = True
        self.ana.profile.save()
        self.assertEqual(self.sync(), ['inactive', 'no_program'])
        CoachConnection.objects.filter(pk=self.link.pk).update(paused_at=timezone.now())
        self.assertEqual(self.sync(), [])

    def test_the_coach_chooses_when_silence_is_worth_a_task(self):
        self.plan([(1, 0, self.a)], start=self.today)
        self.recent(8)
        self.assertEqual(self.sync(), ['inactive'])
        CoachProfile.objects.create(user=self.coach, inactive_days=14)
        self.assertEqual(self.sync(), [])

    def test_no_silence_before_a_program_that_starts_later(self):
        self.recent(9)
        self.plan([(1, 0, self.a)], start=self.today + timedelta(days=4))
        self.assertEqual(self.sync(), [])

    def test_checkin_missing_only_after_the_agreed_day_and_closed_when_it_arrives(self):
        self.plan([(1, 0, self.a)], start=self.today)
        yesterday = self.today - timedelta(days=1)
        self.recent(5)
        CoachConnection.objects.filter(pk=self.link.pk).update(checkin_weekday=yesterday.weekday(), checkin_since=self.today)
        self.assertEqual(self.sync(), [])  # agreed today: yesterday was not expected
        CoachConnection.objects.filter(pk=self.link.pk).update(checkin_since=yesterday)
        self.assertEqual(self.sync(), ['checkin_missing'])
        monday = yesterday - timedelta(days=yesterday.weekday())
        private = WeeklyCheckIn.objects.create(user=self.ana, week_start=monday, energy=3)
        self.assertEqual(self.sync(), ['checkin_missing'])  # a private one: the coach only learns that none came
        private.shared_with = self.link
        private.save()
        self.assertEqual(self.sync(), [])

    def test_packages_and_services_about_to_run_out(self):
        self.plan([(1, 0, self.a)], start=self.today)
        package = SessionPackage.objects.create(coach=self.coach, client=self.ana, connection=self.link, name='10', total=10,
                                                valid_from=self.today - timedelta(days=9), adjustment=7)
        self.assertEqual(self.sync(), [])
        SessionPackage.objects.filter(pk=package.pk).update(adjustment=8)
        self.assertEqual(self.sync(), ['package_low'])
        self.assertEqual(CoachTask.objects.get(kind='package_low').data['remaining'], 2)
        SessionPackage.objects.filter(pk=package.pk).update(adjustment=9, expires_on=self.today + timedelta(days=5))
        self.assertEqual(self.sync(), ['package_expiring', 'package_low'])
        self.assertEqual(CoachTask.objects.get(kind='package_low').data['remaining'], 1)  # the same task, current facts
        SessionPackage.objects.create(coach=self.coach, client=self.ana, connection=self.link, name='Novi', total=10, valid_from=self.today)
        self.assertEqual(self.sync(), ['package_expiring'])
        terms = {'connection': self.link, 'name': 'Online', 'category': 'online_coaching', 'billing_period': 'monthly', 'currency': 'RSD',
                 'status': 'active', 'starts_on': self.today - timedelta(days=25)}
        agreement = ServiceAgreement.objects.create(**terms, ends_on=self.today + timedelta(days=4))
        self.assertEqual(self.sync(), ['package_expiring', 'service_ending'])
        ServiceAgreement.objects.filter(pk=agreement.pk).update(ends_on=self.today + timedelta(days=30))
        self.assertEqual(self.sync(), ['package_expiring'])

    def test_a_package_that_starts_later_is_not_counted_yet(self):
        self.plan([(1, 0, self.a)], start=self.today)
        terms = {'coach': self.coach, 'client': self.ana, 'connection': self.link, 'total': 10}
        current = SessionPackage.objects.create(**terms, name='Sada', valid_from=self.today - timedelta(days=9), adjustment=9)
        start = self.today + timedelta(days=30)
        SessionPackage.objects.create(**terms, name='Kasnije', valid_from=start + timedelta(days=30))
        SessionPackage.objects.create(**terms, name='Novi', valid_from=start)
        self.assertEqual(self.sync(), ['package_low'])
        task = CoachTask.objects.get(kind='package_low')
        self.assertEqual((task.data['package'], task.data['remaining']), ('Sada', 1))
        self.as_user(self.coach)

        def row():
            return next(c for c in self.client.get('/api/coach/business/').data['clients'] if c['client_id'] == str(self.ana.pk))

        self.assertEqual((row()['package']['remaining'], row()['package']['total']), (1, 10))
        self.assertEqual(row()['next_package'], {'name': 'Novi', 'total': 10, 'valid_from': start})
        current.delete()
        self.assertIsNone(row()['package'])
        SessionPackage.objects.filter(name='Novi').update(valid_from=self.today)
        self.assertEqual((row()['package']['name'], row()['next_package']['name']), ('Novi', 'Kasnije'))

    def test_an_installed_app_gets_only_the_kinds_it_can_draw(self):
        self.sync()
        self.as_user(self.coach)
        self.assertEqual(self.client.get('/api/coach/tasks/').data, [])
        self.assertEqual(self.client.get('/api/coach/dashboard/').data['clients'][0]['open_tasks'], 0)
        self.assertEqual([t['kind'] for t in self.client.get('/api/coach/tasks/?kinds=all').data], ['no_program'])

    def test_a_kind_turned_off_is_quiet_everywhere(self):
        self.recent(9)
        self.as_user(self.coach)
        self.assertEqual(self.client.get('/api/coach/board/').data['clients'][0]['status'], 'attention')
        put = self.client.put('/api/coach/profile/', {'muted_tasks': ['inactive', 'inactive']}, format='json')
        self.assertEqual((put.status_code, put.data['muted_tasks']), (200, ['inactive']))
        self.assertNotIn('inactive', [t['kind'] for t in self.client.get('/api/coach/tasks/?kinds=all').data])
        self.assertEqual(self.client.get('/api/coach/board/').data['clients'][0]['status'], 'no_program')
        # What waits for the coach himself cannot be turned off.
        self.assertEqual(self.client.put('/api/coach/profile/', {'muted_tasks': ['workout_review']}, format='json').status_code, 400)
        self.assertEqual(self.client.put('/api/coach/profile/', {'inactive_days': 1}, format='json').status_code, 400)


class BoardTests(FactsCase):
    def board(self, user=None):
        self.as_user(user or self.coach)
        return self.client.get('/api/coach/board/')

    def test_a_coach_without_clients_and_a_client(self):
        got = self.board(self.other_coach)
        self.assertEqual((got.status_code, got.data['clients'], got.data['periods']['week']['workouts']), (200, [], 0))
        self.assertEqual(self.board(self.ana).status_code, 403)

    def test_rows_signals_and_periods(self):
        now = timezone.now()
        for link in CoachConnection.objects.all():
            self.since(self.today - timedelta(days=2), link)
        self.plan([(1, self.today.weekday(), self.a)], start=self.today)
        Goal.objects.create(user=self.ana, kind='workouts_per_week', target_value=3, start_date=self.today)
        WorkoutSession.objects.all().delete()
        session = self.train(now.date(), self.a, hour=0)
        # Today also when the test runs right after midnight.
        local = timezone.localtime(now)
        started = max(local - timedelta(seconds=30), local.replace(hour=0, minute=0, second=0, microsecond=0))
        WorkoutSession.objects.filter(pk=session.pk).update(
            started_at=started, finished_at=now, utc_offset_minutes=local.utcoffset().total_seconds() // 60)
        Booking.objects.create(coach=self.coach, client=self.ana, connection=self.link, type_name='PT', type_mode='in_person',
                               starts_at=now + timedelta(minutes=1), ends_at=now + timedelta(minutes=61), status='confirmed', created_by='coach')
        data = self.board().data
        ana, marko = (next(c for c in data['clients'] if c['client_id'] == str(u.pk)) for u in (self.ana, self.marko))
        self.assertEqual((ana['status'], ana['open'], ana['week']['done'], ana['week']['goal']), ('review', {'workout_review': 1}, 1, 3))
        self.assertEqual(ana['onboarding'], {'intake': False, 'program': True, 'goal': True, 'first_workout': True})
        self.assertEqual(ana['next_booking']['name'], 'PT')
        self.assertEqual(marko['signals'], ['no_program'])
        self.assertEqual(data['periods']['today']['workouts'], 1)
        self.assertEqual(data['periods']['week']['trained'], 1)

    def test_the_number_of_queries_does_not_grow_with_clients(self):
        def clients(n):
            for i in range(n):
                user = self.user(f'many-{User.objects.count()}@example.test')
                link = CoachConnection.objects.create(coach=self.coach, client=user)
                self.plan([(1, 0, self.a)], start=self.today - timedelta(days=30), template=True, link=link)
                self.train(self.today - timedelta(days=3), self.a, owner=user)
                SessionPackage.objects.create(coach=self.coach, client=user, connection=link, name='P', total=5, valid_from=self.today)

        clients(2)
        self.board()  # raises the tasks once
        with CaptureQueriesContext(db) as few:
            self.board()
        clients(6)
        self.board()
        with CaptureQueriesContext(db) as many:
            self.board()
        self.assertEqual(len(many), len(few))
        self.assertLess(len(many), 30)

    def test_labels_are_private_and_bound_to_the_collaboration(self):
        self.as_user(self.coach)
        url = f'/api/coach/clients/{self.ana.pk}/labels/'
        body = {'connection_id': str(self.link.pk), 'favorite': True, 'tags': ['Online', 'online', ' Snaga ']}
        got = self.client.patch(url, body, format='json')
        self.assertEqual((got.status_code, got.data['tags']), (200, ['Online', 'Snaga']))
        self.assertEqual(self.client.patch(url, {**body, 'tags': [str(i) for i in range(9)]}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(url, {**body, 'connection_id': str(self.coach.pk)}, format='json').status_code, 409)
        self.as_user(self.other_coach)
        self.assertEqual(self.client.patch(url, body, format='json').status_code, 409)
        self.as_user(self.ana)
        self.assertNotIn('Snaga', str(self.client.get('/api/coach/dashboard/').data))
        self.assertNotIn('Snaga', str(self.client.get('/api/coach/conversations/').data))
