import datetime
from decimal import Decimal
from unittest import mock

from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from accounts.models import User
from progress.models import Goal
from training.models import Exercise, SessionExercise, SetLog, WorkoutSession

UTC = datetime.UTC
# Wednesday; the week before spans New Year (Mon 28 Dec 2026 - Sun 3 Jan 2027).
TODAY = datetime.date(2027, 1, 6)
NOW = datetime.datetime(2027, 1, 6, 12, 0, tzinfo=UTC)
MON = datetime.date(2027, 1, 4)
WEEK = datetime.timedelta(weeks=1)


def week(n):
    """Monday n weeks before the current one."""
    return MON - n * WEEK


class StreakTestCase(APITestCase):
    def setUp(self):
        clock = mock.patch('progress.streak.timezone.now', lambda: NOW)
        clock.start()
        self.addCleanup(clock.stop)
        self.user = User.objects.create_user('a@b.rs', 'jaka-lozinka-123')
        self.client.force_authenticate(self.user)
        self.exercise = Exercise.objects.get(slug='bench-press')

    def workout(self, day, hour=18, offset=60, sets=1, owner=None):
        """A finished workout at `hour` local time on `day`, in UTC+offset minutes."""
        local = datetime.datetime.combine(day, datetime.time(hour), tzinfo=datetime.timezone(datetime.timedelta(minutes=offset or 0)))
        session = WorkoutSession.objects.create(owner=owner or self.user, name='T', started_at=local, finished_at=local + datetime.timedelta(hours=1),
                                                utc_offset_minutes=offset)
        item = SessionExercise.objects.create(session=session, exercise=self.exercise, position=0)
        for i in range(sets):
            SetLog.objects.create(session_exercise=item, position=i, reps=5)
        return session

    def goal(self, target, start, closed=None):
        return Goal.objects.create(user=self.user, kind=Goal.Kind.WORKOUTS, target_value=Decimal(target), start_date=start,
                                   status=Goal.Status.ABANDONED if closed else Goal.Status.ACTIVE, closed_on=closed)

    def summary(self, today=TODAY):
        response = self.client.get('/api/progress/streak/', {'today': today.isoformat()})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data


class StreakRulesTests(StreakTestCase):
    def test_successful_weeks_in_a_row_and_the_current_week_never_breaks_it(self):
        self.goal(2, week(3))
        for n in (3, 2, 1):
            self.workout(week(n))
            self.workout(week(n) + datetime.timedelta(days=3))  # rest days in between do not matter
        data = self.summary()
        self.assertEqual((data['streak']['current'], data['streak']['longest']), (3, 3))
        self.assertFalse(data['week']['met'])  # nothing yet this week, still 3
        self.workout(MON)
        self.workout(MON + datetime.timedelta(days=1))
        data = self.summary()
        self.assertEqual((data['streak']['current'], data['streak']['longest'], data['streak']['includes_this_week']), (4, 4, True))
        self.assertEqual(data['week']['count'], 2)

    def test_a_missed_week_ends_the_streak_but_not_the_longest(self):
        self.goal(1, week(5))
        for n in (5, 4, 3, 1):
            self.workout(week(n))
        data = self.summary()
        self.assertEqual((data['streak']['current'], data['streak']['longest']), (1, 3))

    def test_the_week_across_new_year_is_one_week(self):
        self.goal(2, week(1))
        self.workout(datetime.date(2026, 12, 31))
        self.workout(datetime.date(2027, 1, 2))
        data = self.summary()
        self.assertEqual(data['history'][1], {'week_start': week(1), 'count': 2, 'target': 2, 'met': True, 'current': False})
        self.assertEqual(data['streak']['current'], 1)

    def test_a_workout_counts_on_the_local_day_where_it_was_done(self):
        self.goal(1, week(1))
        # Sunday 23:30 in New York is Monday 04:30 UTC and 05:30 in Belgrade, a different week.
        self.workout(MON - datetime.timedelta(days=1), hour=23, offset=-300)
        data = self.summary()
        self.assertEqual((data['history'][1]['count'], data['week']['count']), (1, 0))
        # An older app (no offset) falls back to Belgrade time.
        WorkoutSession.objects.update(utc_offset_minutes=None)
        data = self.summary()
        self.assertEqual((data['history'][1]['count'], data['week']['count']), (0, 1))

    def test_week_overview_uses_same_local_day_and_valid_sets(self):
        self.goal(1, week(1))
        self.workout(MON - datetime.timedelta(days=1), hour=23, offset=-300)
        self.workout(MON, sets=0)
        for start in (week(1), MON):
            response = self.client.get('/api/progress/week/', {'start': start.isoformat()})
            self.assertEqual(response.status_code, 200, response.data)
            expected = 1 if start == week(1) else 0
            self.assertEqual(response.data['workouts']['count'], expected)
            self.assertEqual(response.data['workouts']['target'], 1)

    def test_moving_to_another_time_zone_does_not_shift_old_weeks(self):
        self.goal(1, week(1))
        self.workout(MON - datetime.timedelta(days=1), hour=23, offset=60)
        here = self.summary()
        # The athlete now lives in Tokyo: today is still asked in his own date; old weeks stay.
        there = self.summary(TODAY + datetime.timedelta(days=1))
        self.assertEqual(here['history'][1]['count'], there['history'][1]['count'])

    def test_a_goal_is_never_applied_to_weeks_before_it(self):
        for n in (4, 3, 2):
            for _ in range(5):
                self.workout(week(n))
        self.goal(3, week(1) + datetime.timedelta(days=2))  # set on Wednesday, counts for that week
        self.workout(week(1))
        data = self.summary()
        self.assertEqual(data['streak']['longest'], 0)
        targets = {h['week_start']: h['target'] for h in data['history']}
        # Weeks before the first goal are not judged at all; the week it was set uses it.
        self.assertNotIn(week(2), targets)
        self.assertEqual(targets[week(1)], 3)

    def test_each_week_keeps_the_goal_it_had(self):
        self.goal(3, week(2), closed=week(1) + datetime.timedelta(days=1))
        self.goal(1, week(1) + datetime.timedelta(days=1))
        for _ in range(3):
            self.workout(week(2))
        self.workout(week(1))
        data = self.summary()
        by_week = {h['week_start']: (h['count'], h['target'], h['met']) for h in data['history']}
        self.assertEqual(by_week[week(2)], (3, 3, True))
        self.assertEqual(by_week[week(1)], (1, 1, True))  # the change applies to the week it was made
        self.assertEqual(data['streak']['current'], 2)
        self.assertEqual([g['target'] for g in data['goals']], [1, 3])

    def test_after_stopping_the_goal_weeks_have_none_and_the_streak_ends(self):
        self.goal(1, week(3), closed=week(2) + datetime.timedelta(days=6))
        for n in (3, 2, 1):
            self.workout(week(n))
        data = self.summary()
        self.assertIsNone(data['goal'])
        self.assertEqual((data['streak']['current'], data['streak']['longest']), (0, 2))
        self.assertIsNone(data['week']['target'])

    def test_edits_and_deletes_count_at_once_and_only_workouts_with_sets(self):
        self.goal(2, week(1))
        first = self.workout(week(1))
        self.workout(week(1), sets=0)  # emptied: not a workout
        self.workout(week(1) + datetime.timedelta(days=1))
        self.assertEqual(self.summary()['streak']['current'], 1)
        first.delete()
        data = self.summary()
        self.assertEqual((data['history'][1]['count'], data['streak']['current']), (1, 0))

    def test_only_the_athletes_own_workouts(self):
        other = User.objects.create_user('c@d.rs', 'jaka-lozinka-123')
        self.goal(1, MON)
        self.workout(MON, owner=other)
        data = self.summary()
        self.assertEqual((data['week']['count'], data['week']['session_ids']), (0, []))

    def test_the_week_lists_days_and_workouts_for_the_app_to_merge_offline_ones(self):
        self.goal(3, MON)
        a = self.workout(MON)
        b = self.workout(MON + datetime.timedelta(days=2), hour=7)
        data = self.summary()
        self.assertEqual([d['count'] for d in data['week']['days']], [1, 0, 1, 0, 0, 0, 0])
        self.assertEqual(sorted(data['week']['session_ids']), sorted([str(a.id), str(b.id)]))
        self.assertEqual((data['week']['remaining'], data['week']['days_left']), (1, 4))
        self.assertEqual(data['session_days'], {str(a.id): MON, str(b.id): MON + datetime.timedelta(days=2)})

    def test_no_goal_yet_suggests_the_answer_from_the_starting_questions(self):
        self.user.profile.weekly_workouts_target = 3
        self.user.profile.save()
        self.workout(MON)
        data = self.summary()
        self.assertEqual((data['goal'], data['suggested_target'], data['week']['count'], data['week']['target']), (None, 3, 1, None))
        self.assertEqual(data['streak'], {'current': 0, 'longest': 0, 'includes_this_week': False})

    def test_the_date_must_be_the_athletes_today(self):
        for value in ('2027-01-09', 'yesterday', '2027-13-01'):
            self.assertEqual(self.client.get('/api/progress/streak/', {'today': value}).status_code, 400)
        self.assertEqual(self.client.get('/api/progress/streak/', {'today': '2027-01-05'}).status_code, 200)

    def test_query_count_does_not_grow_with_history(self):
        self.goal(1, week(20))
        self.workout(week(20))
        self.summary()
        with CaptureQueriesContext(connection) as few:
            self.summary()
        for n in range(19):
            self.workout(week(n))
        with CaptureQueriesContext(connection) as many:
            self.summary()
        self.assertEqual(len(few), len(many))

    def test_needs_an_account(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get('/api/progress/streak/').status_code, 401)


class WeeklyGoalTests(StreakTestCase):
    def put(self, target, today=TODAY):
        return self.client.put('/api/progress/weekly-goal/', {'target': target, 'today': today.isoformat()}, format='json')

    def test_set_change_and_stop_without_touching_earlier_weeks(self):
        self.assertEqual(self.put(3, TODAY - datetime.timedelta(days=1)).status_code, 200)  # yesterday, his time
        first = Goal.objects.get()
        self.assertEqual(first.start_date, TODAY - datetime.timedelta(days=1))
        # Same day correction would not touch history; a later change closes and starts anew.
        response = self.put(2)
        self.assertEqual(response.status_code, 200)
        first.refresh_from_db()
        self.assertEqual((first.status, first.closed_on, first.target_value), ('abandoned', TODAY, Decimal(3)))
        second = Goal.objects.get(status='active')
        self.assertEqual((second.target_value, second.start_date), (Decimal(2), TODAY))
        self.assertEqual(response.data['goal']['target'], 2)
        self.put(4)  # again today: corrects the same goal
        self.assertEqual(Goal.objects.count(), 2)
        self.assertEqual(Goal.objects.get(status='active').target_value, Decimal(4))
        self.assertEqual(self.client.delete(f'/api/progress/weekly-goal/?today={TODAY}').status_code, 200)
        self.assertFalse(Goal.objects.filter(status='active').exists())

    def test_legacy_delete_preserves_weekly_goal_history(self):
        goal = self.goal(1, week(1))
        self.workout(week(1))
        self.assertEqual(self.client.delete(f'/api/progress/goals/{goal.pk}/').status_code, 204)
        goal.refresh_from_db()
        self.assertEqual(goal.status, Goal.Status.ABANDONED)
        self.assertEqual(self.summary()['streak']['longest'], 1)
        self.assertEqual(self.client.delete(f'/api/progress/goals/{goal.pk}/').status_code, 204)
        self.assertTrue(Goal.objects.filter(pk=goal.pk).exists())

    def test_the_same_target_changes_nothing(self):
        self.goal(3, TODAY - WEEK)
        self.put(3)
        self.assertEqual(Goal.objects.count(), 1)

    def test_invalid_targets_are_refused(self):
        for target in (0, 15, 'x', None):
            self.assertEqual(self.put(target).status_code, 400)
        # Only the athlete's today (a day either side of UTC): no goals back-dated or set ahead.
        self.assertEqual(self.put(3, TODAY + datetime.timedelta(days=5)).status_code, 400)
        self.assertEqual(self.put(3, TODAY - WEEK).status_code, 400)
        self.assertFalse(Goal.objects.exists())


class SessionOffsetTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('a@b.rs', 'jaka-lozinka-123')
        self.client.force_authenticate(self.user)
        self.exercise = Exercise.objects.get(slug='bench-press')

    def send(self, **extra):
        return self.client.post('/api/training/sessions/', {
            'name': 'T', 'started_at': '2026-12-01T18:00:00Z', 'finished_at': '2026-12-01T19:00:00Z',
            'exercises': [{'exercise_id': str(self.exercise.id), 'notes': '', 'sets': [{'set_type': 'working', 'reps': 5}]}], **extra,
        }, format='json')

    def test_the_app_sends_its_offset_and_older_apps_do_not(self):
        self.assertEqual(self.send(utc_offset_minutes=60).data['utc_offset_minutes'], 60)
        self.assertIsNone(self.send().data['utc_offset_minutes'])
        self.assertEqual(self.send(utc_offset_minutes=15 * 60).status_code, 400)
