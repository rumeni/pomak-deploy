"""What each side hears about the other: the end of a collaboration, sharing, reviews, targets, workouts."""
import os
import uuid
from datetime import timedelta
from unittest import mock

from django.utils import timezone

from coaching.models import CoachConnection, CoachProfile, ConnectionRequest
from notifications.models import PushMessage
from notifications.tests.test_push import VAPID_ENV, PushTestCase
from training.models import Exercise


@mock.patch.dict(os.environ, VAPID_ENV)
@mock.patch('notifications.push.kick')
class CollaborationNotificationTests(PushTestCase):
    def setUp(self):
        super().setUp()
        self.coach.profile.display_name = 'Ana'
        self.coach.profile.save()
        self.ana.profile.display_name = 'Marko'
        self.ana.profile.save()

    def pushes(self, user):
        return [m.payload for m in PushMessage.objects.filter(user=user).order_by('created_at')]

    def devices(self):
        self.subscribe(self.coach)
        self.subscribe(self.ana, 'https://fcm.googleapis.com/fcm/send/sub-2')
        PushMessage.objects.all().delete()

    def test_the_other_side_hears_when_a_collaboration_ends(self, _kick):
        self.devices()
        self.as_user(self.coach)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete(f'/api/coach/clients/{self.ana.pk}/').status_code, 204)
        [message] = self.pushes(self.ana)
        self.assertEqual((message['title'], message['url']), ('Ana', '/trener'))
        self.assertIn('Saradnja je završena', message['body'])
        self.assertEqual(self.pushes(self.coach), [])

        CoachConnection.objects.create(coach=self.coach, client=self.ana)
        self.as_user(self.ana)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete('/api/coach/connection/').status_code, 204)
        [message] = self.pushes(self.coach)
        self.assertEqual((message['title'], message['url']), ('Marko', '/trener/klijenti'))

    def test_the_coach_hears_what_the_client_starts_or_stops_sharing_and_only_on_a_change(self, _kick):
        self.devices()
        self.as_user(self.ana)
        with self.captureOnCommitCallbacks(execute=True):
            self.client.patch('/api/coach/connection/', {'share_measurements': True, 'coach_sets_nutrition': True}, format='json')
            self.client.patch('/api/coach/connection/', {'share_measurements': True}, format='json')
            self.client.patch('/api/coach/connection/', {'share_measurements': False, 'share_nutrition': True}, format='json')
        first, second = self.pushes(self.coach)
        self.assertEqual(first['body'], 'Sada deli: merenja. Sada možeš da postavljaš plan ishrane i cilj.')
        self.assertEqual(second['body'], 'Sada deli: ishranu. Više ne deli: merenja.')
        self.assertEqual(first['url'], f'/trener/klijenti/{self.ana.pk}')

    def test_the_client_hears_of_a_review_once_and_of_a_new_target(self, _kick):
        self.connection.coach_sets_nutrition = True
        self.connection.save()
        workout = self.ana.workout_sessions.create(name='Upper', started_at=timezone.now() - timedelta(hours=1),
                                                   finished_at=timezone.now())
        self.devices()
        self.as_user(self.coach)
        body = {'connection_id': str(self.connection.pk)}
        with self.captureOnCommitCallbacks(execute=True):
            for _ in range(2):
                self.assertEqual(self.client.post(f'/api/coach/clients/{self.ana.pk}/workouts/{workout.pk}/reviewed/', body, format='json').status_code, 200)
            response = self.client.post(f'/api/coach/clients/{self.ana.pk}/nutrition-target/', {
                **body, 'valid_from': timezone.localdate().isoformat(), 'kcal': 2300}, format='json')
            self.assertEqual(response.status_code, 201)
        self.as_user(self.ana)
        self.assertIsNotNone(self.client.get(f'/api/training/sessions/{workout.pk}/').data['coach_reviewed_at'])
        reviewed, target = self.pushes(self.ana)
        self.assertEqual((reviewed['body'], reviewed['url']), ('Tvoj trening Upper je pregledan.', f'/trening/istorija/{workout.pk}'))
        self.assertEqual(target['body'], 'Novi dnevni cilj: 2300 kcal.')

    def test_the_coach_hears_of_a_finished_workout_unless_he_turned_it_off(self, _kick):
        bench = Exercise.objects.filter(owner__isnull=True).first()
        self.devices()
        self.as_user(self.ana)

        def finish(name):
            start = timezone.now() - timedelta(hours=1)
            return self.client.post('/api/training/sessions/', {
                'id': str(uuid.uuid4()), 'name': name, 'started_at': start.isoformat(),
                'finished_at': (start + timedelta(minutes=50)).isoformat(),
                'exercises': [{'exercise_id': str(bench.id), 'sets': [
                    {'set_type': 'working', 'weight_kg': '60', 'reps': 8, 'completed_at': start.isoformat()}]}],
            }, format='json')

        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(finish('Lower').status_code, 201)
        [message] = self.pushes(self.coach)
        self.assertEqual((message['title'], message['body']), ('Marko', 'Završen trening: Lower.'))

        CoachProfile.objects.update_or_create(user=self.coach, defaults={'notify_client_workouts': False})
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(finish('Upper').status_code, 201)
        self.assertEqual(len(self.pushes(self.coach)), 1)

    def test_the_coach_hears_when_a_request_is_withdrawn(self, _kick):
        self.connection.ended_at = timezone.now()
        self.connection.save()
        request = ConnectionRequest.objects.create(coach=self.coach, client=self.ana, message='')
        self.devices()
        self.as_user(self.ana)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.post(f'/api/coach/requests/{request.pk}/cancel/').status_code, 200)
        [message] = self.pushes(self.coach)
        self.assertEqual(message['body'], 'Zahtev za saradnju je povučen.')


class ClientListWeekTests(PushTestCase):
    def test_this_week_is_monday_to_sunday_as_the_client_counts_it(self):
        from training.models import SetLog

        bench = Exercise.objects.filter(owner__isnull=True).first()
        today = timezone.localdate()
        monday = today - timedelta(days=today.weekday())

        def workout(day, with_sets=True):
            start = timezone.make_aware(timezone.datetime.combine(day, timezone.datetime.min.time())) + timedelta(hours=12)
            session = self.ana.workout_sessions.create(name='T', started_at=start, finished_at=start + timedelta(hours=1), utc_offset_minutes=60)
            if with_sets:
                item = session.exercises.create(exercise=bench, position=0)
                SetLog.objects.create(session_exercise=item, position=0, set_type='working', weight_kg=50, reps=5)

        workout(monday - timedelta(days=1))  # last Sunday: within 7 days, but last week
        workout(today)
        workout(today, with_sets=False)  # an emptied workout does not count
        self.as_user(self.coach)
        [row] = self.client.get('/api/coach/dashboard/').data['clients']
        self.assertEqual(row['workouts_week'], 1)

    def test_the_client_counts_unread_messages_of_the_current_coach_apart(self):
        from coaching.models import CoachMessage

        CoachMessage.objects.create(connection=self.connection, sender=self.coach, text='Stara poruka')
        self.connection.ended_at = timezone.now()
        self.connection.save()
        current = CoachConnection.objects.create(coach=self.user('new-coach@example.test', coach=True), client=self.ana)
        self.as_user(self.ana)
        data = self.client.get('/api/coach/dashboard/').data
        self.assertEqual((data['unread_messages'], data['connection_unread_messages']), (1, 0))
        CoachMessage.objects.create(connection=current, sender=current.coach, text='Nova')
        self.assertEqual(self.client.get('/api/coach/dashboard/').data['connection_unread_messages'], 1)


@mock.patch.dict(os.environ, VAPID_ENV)
@mock.patch('notifications.push.kick')
class ReviewFromTaskListTests(PushTestCase):
    def test_marking_the_review_task_done_tells_the_client_once(self, _kick):
        from coaching.models import CoachTask

        workout = self.ana.workout_sessions.create(name='Upper', started_at=timezone.now() - timedelta(hours=1), finished_at=timezone.now())
        task = CoachTask.objects.create(connection=self.connection, kind=CoachTask.Kind.WORKOUT_REVIEW, key=str(workout.id),
                                        event_at=workout.finished_at, data={'workout_id': str(workout.id), 'workout': 'Upper'})
        self.subscribe(self.ana)
        PushMessage.objects.all().delete()
        self.as_user(self.coach)
        with self.captureOnCommitCallbacks(execute=True):
            for _ in range(2):
                self.assertEqual(self.client.patch(f'/api/coach/tasks/{task.pk}/', {'action': 'done'}, format='json').status_code, 200)
        [message] = [m.payload for m in PushMessage.objects.filter(user=self.ana)]
        self.assertEqual((message['body'], message['url']), ('Tvoj trening Upper je pregledan.', f'/trening/istorija/{workout.id}'))


class ClientOwnWeekTests(PushTestCase):
    def test_the_week_starts_on_the_clients_own_monday(self):
        from coaching.views import coach_client_rows
        from training.models import SetLog

        bench = Exercise.objects.filter(owner__isnull=True).first()
        # Monday 03:00 in Belgrade is still Sunday 21:00 in New York.
        now = timezone.datetime(2027, 1, 11, 2, 0, tzinfo=timezone.UTC)
        start = timezone.datetime(2027, 1, 10, 20, 0, tzinfo=timezone.UTC)  # Sunday 15:00 in New York
        session = self.ana.workout_sessions.create(name='T', started_at=start, finished_at=start + timedelta(hours=1), utc_offset_minutes=-300)
        item = session.exercises.create(exercise=bench, position=0)
        SetLog.objects.create(session_exercise=item, position=0, set_type='working', weight_kg=50, reps=5)
        [row] = coach_client_rows([self.connection], now)
        self.assertEqual(row['workouts_week'], 1)
