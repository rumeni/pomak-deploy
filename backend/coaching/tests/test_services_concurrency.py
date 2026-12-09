"""Price-list changes racing each other on PostgreSQL: they run one after another per coach."""

import threading
import time
import uuid

from django.db import close_old_connections, connections, transaction
from django.test import TransactionTestCase
from rest_framework.test import APIClient

from accounts.models import User
from coaching.models import CoachService


def service_body(**extra):
    return {'category': 'individual', 'name': 'Personalni', 'price_type': 'fixed', 'price': '2000',
            'currency': 'RSD', 'billing_period': 'per_session', **extra}


class PriceListRaceTests(TransactionTestCase):
    def setUp(self):
        self.coach = self.make_coach('race-coach@example.test')
        self.service = CoachService.objects.create(coach=self.coach, category='individual', name='Stari naziv',
                                                   price=1000, billing_period='per_session', position=0)

    def make_coach(self, email):
        user = User.objects.create_user(email, 'a-strong-password')
        user.profile.is_coach = True
        user.profile.save()
        return user

    def race(self, hold, request):
        """`hold` runs in a transaction that keeps the change going while `request` (an API call)
        is sent; then `hold` commits. Returns the API call's status code."""
        acquired, release = threading.Event(), threading.Event()
        outcomes, problems = [], []

        def holder():
            close_old_connections()
            try:
                with transaction.atomic():
                    hold()
                    acquired.set()
                    if not release.wait(timeout=8):
                        raise AssertionError('timed out holding the change')
            except Exception as error:
                problems.append(error)
            finally:
                connections.close_all()

        def requester():
            close_old_connections()
            try:
                outcomes.append(request())
            except Exception as error:
                problems.append(error)
            finally:
                connections.close_all()

        first, second = threading.Thread(target=holder), threading.Thread(target=requester)
        first.start()
        try:
            self.assertTrue(acquired.wait(timeout=8), 'the first change never started')
            second.start()
            time.sleep(0.3)  # let the request reach the point where it has to wait
        finally:
            release.set()
            first.join(timeout=12)
            if second.ident is not None:
                second.join(timeout=12)
        self.assertFalse(first.is_alive() or second.is_alive())
        self.assertFalse(problems, problems)
        return outcomes[0]

    def api(self, user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    def lock_list(self):
        User.objects.select_for_update().filter(pk=self.coach.pk).first()

    def test_an_edit_does_not_undo_a_reorder_in_progress(self):
        def reorder():
            self.lock_list()
            CoachService.objects.filter(pk=self.service.pk).update(position=7)

        put = lambda: self.api(self.coach).put(f'/api/coach/services/{self.service.pk}/', service_body(name='Novi naziv'), format='json').status_code  # noqa: E731
        self.assertEqual(self.race(reorder, put), 200)
        self.service.refresh_from_db()
        self.assertEqual((self.service.name, self.service.position), ('Novi naziv', 7))

    def test_an_edit_does_not_bring_back_a_deleted_service(self):
        def delete():
            self.lock_list()
            CoachService.objects.filter(pk=self.service.pk).delete()

        put = lambda: self.api(self.coach).put(f'/api/coach/services/{self.service.pk}/', service_body(), format='json').status_code  # noqa: E731
        self.assertEqual(self.race(delete, put), 404)
        self.assertFalse(CoachService.objects.filter(pk=self.service.pk).exists())

    def test_a_delete_waits_for_an_edit_in_progress(self):
        def edit():
            self.lock_list()
            CoachService.objects.filter(pk=self.service.pk).update(name='Usred izmene')

        delete = lambda: self.api(self.coach).delete(f'/api/coach/services/{self.service.pk}/').status_code  # noqa: E731
        self.assertEqual(self.race(edit, delete), 204)
        self.assertFalse(CoachService.objects.exists())

    def test_two_coaches_sending_the_same_id_at_once(self):
        other = self.make_coach('race-other@example.test')
        shared_id = uuid.uuid4()

        def other_coach_saves():
            CoachService.objects.create(id=shared_id, coach=other, category='custom', name='Tuđa', price=500, billing_period='one_time')

        post = lambda: self.api(self.coach).post('/api/coach/services/', service_body(id=str(shared_id)), format='json').status_code  # noqa: E731
        # Not a server error and not an overwrite: the ID is simply taken.
        self.assertEqual(self.race(other_coach_saves, post), 400)
        self.assertEqual(CoachService.objects.get(pk=shared_id).coach, other)
        self.assertEqual(CoachService.objects.filter(coach=self.coach).count(), 1)


class FavoriteRaceTests(PriceListRaceTests):
    def test_saving_the_same_coach_twice_at_once(self):
        from coaching.models import FavoriteCoach
        athlete = User.objects.create_user('race-athlete@example.test', 'a-strong-password')

        def other_device_saves():
            FavoriteCoach.objects.create(user=athlete, coach=self.coach)

        from coaching.models import CoachProfile
        CoachProfile.objects.create(user=self.coach, years_experience=3, specialties=['strength'], work_mode='online',
                                    completed_at='2026-01-01T00:00:00Z', listed=True)
        put = lambda: self.api(athlete).put(f'/api/coach/favorites/{self.coach.pk}/').status_code  # noqa: E731
        # No server error and still one row: the second save sees the first one's outcome.
        self.assertIn(self.race(other_device_saves, put), (200, 201))
        self.assertEqual(FavoriteCoach.objects.filter(user=athlete, coach=self.coach).count(), 1)
