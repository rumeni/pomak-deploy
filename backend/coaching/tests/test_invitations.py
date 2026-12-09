"""Invitations: QR code, link and typed code are one mechanism; the client confirms explicitly."""

import re
import threading
from datetime import timedelta
from unittest import mock

from django.db import close_old_connections, connections
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from accounts.models import AuthThrottleBucket, User
from coaching import invitations
from coaching.invitations import (
    CODE_ALPHABET, invitations_by_code, new_code, normalize_code, shown_code,
)
from coaching.models import CoachConnection, CoachInvitation, CoachProfile, CoachReview, ConnectionRequest

WEB = 'https://pomak-web.vercel.app'


def make_user(email, *, coach=False, name=''):
    user = User.objects.create_user(email, 'a-strong-secret')
    user.profile.is_coach = coach
    user.profile.display_name = name
    user.profile.save()
    return user


class CodeTests(APITestCase):
    def test_codes_are_short_unambiguous_and_random(self):
        codes = {new_code() for _ in range(200)}
        self.assertEqual(len(codes), 200)
        for code in codes:
            self.assertEqual(len(code), 8)
            self.assertTrue(set(code) <= set(CODE_ALPHABET))
            self.assertFalse(set(code) & set('ILOU'))

    def test_typed_scanned_and_linked_forms_read_the_same(self):
        self.assertEqual(normalize_code('abcd-2345'), 'ABCD2345')
        self.assertEqual(normalize_code('  ABCD 2345 '), 'ABCD2345')
        # O read as 0, I and L as 1: a misread code still works.
        self.assertEqual(normalize_code('O0IL-2345'), '0011' + '2345')
        self.assertEqual(normalize_code(f'{WEB}/povezi/ABCD2345'), 'ABCD2345')
        self.assertEqual(normalize_code(f'{WEB}/povezi/ABCD-2345?x=1'), 'ABCD2345')
        self.assertEqual(normalize_code('pomak://povezi/abcd2345'), 'ABCD2345')
        # Codes of the first app versions keep working.
        self.assertEqual(normalize_code('abcdef0123456789'), 'ABCDEF0123456789')
        for bad in ('', 'ABC', 'ABCD23456', 'ABCD-23U5', 'https://example.com/x', None, 12345678, 'A' * 400):
            self.assertIsNone(normalize_code(bad), bad)

    def test_the_plain_code_is_never_stored(self):
        coach = make_user('coach@example.test', coach=True)
        invite = CoachInvitation.objects.create(coach=coach)
        code = invite.plain_code
        stored = CoachInvitation.objects.get(pk=invite.pk)
        self.assertIsNone(stored.code)
        self.assertNotIn(code, stored.code_hash)
        self.assertNotIn(code, stored.sealed_code)
        self.assertEqual(len(stored.code_hash), 64)
        # The coach can show it again; the hash finds it.
        self.assertEqual(shown_code(stored), code)
        self.assertEqual(invitations_by_code(code).get(), stored)
        # Without the server key the stored values reveal nothing usable.
        with override_settings(SECRET_KEY='another-key-entirely-0123456789-abcdefghijklmnop'):
            self.assertEqual(shown_code(CoachInvitation.objects.get(pk=invite.pk)), '')
            self.assertFalse(invitations_by_code(code).exists())


class InvitationTestCase(APITestCase):
    def setUp(self):
        self.coach = make_user('coach@example.test', coach=True, name='Marko Trener')
        self.other_coach = make_user('other@example.test', coach=True, name='Drugi Trener')
        self.ana = make_user('ana@example.test', name='Ana')
        self.bora = make_user('bora@example.test', name='Bora')

    def as_user(self, user):
        self.client.force_authenticate(user=user)

    def invite(self, coach=None, **body):
        self.as_user(coach or self.coach)
        response = self.client.post('/api/coach/invitations/', body, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def preview(self, user, code):
        self.as_user(user)
        return self.client.get('/api/coach/invitations/preview/', {'code': code})

    def connect(self, user, code, **sharing):
        self.as_user(user)
        return self.client.post('/api/coach/connect/', {'code': code, **sharing}, format='json')


class CoachInvitationTests(InvitationTestCase):
    def test_a_new_invitation_has_a_short_code_and_lasts_24_hours(self):
        before = timezone.now()
        invite = self.invite()
        self.assertRegex(invite['code'], r'^[0-9A-HJKMNP-TV-Z]{8}$')
        self.assertEqual(invite['status'], 'pending')
        self.assertIsNone(invite['client'])
        expires = CoachInvitation.objects.get(pk=invite['id']).expires_at
        self.assertAlmostEqual((expires - before).total_seconds(), 24 * 3600, delta=60)
        # The coach can show it again (dashboard, list, detail).
        self.assertEqual(self.client.get('/api/coach/invitations/').data[0]['code'], invite['code'])
        self.assertEqual(self.client.get('/api/coach/dashboard/').data['invitations'][0]['code'], invite['code'])
        self.assertEqual(self.client.get(f'/api/coach/invitations/{invite["id"]}/').data['code'], invite['code'])

    def test_renew_replaces_the_code_and_keeps_the_label(self):
        old = self.invite(label='Ana iz teretane')
        renewed = self.client.post(f'/api/coach/invitations/{old["id"]}/renew/')
        self.assertEqual(renewed.status_code, 201, renewed.data)
        self.assertNotEqual(renewed.data['code'], old['code'])
        self.assertEqual(renewed.data['label'], 'Ana iz teretane')
        self.assertIsNotNone(CoachInvitation.objects.get(pk=old['id']).revoked_at)
        self.assertEqual(self.connect(self.ana, old['code']).data['reason'], 'revoked')
        self.assertEqual(self.connect(self.ana, renewed.data['code']).status_code, 201)
        # A used invitation is not renewed.
        self.as_user(self.coach)
        self.assertEqual(self.client.post(f'/api/coach/invitations/{renewed.data["id"]}/renew/').status_code, 404)

    def test_renewal_is_not_repeated_on_a_revoked_invitation(self):
        old = self.invite()
        url = f'/api/coach/invitations/{old["id"]}/renew/'
        self.assertEqual(self.client.post(url).status_code, 201)
        self.assertEqual(self.client.post(url).status_code, 404)
        self.assertEqual(CoachInvitation.objects.filter(coach=self.coach, revoked_at__isnull=True).count(), 1)

    def test_renew_works_at_the_limit_and_the_limit_holds(self):
        made = [self.invite() for _ in range(5)]
        self.assertEqual(self.client.post('/api/coach/invitations/', {}, format='json').status_code, 400)
        self.assertEqual(self.client.post(f'/api/coach/invitations/{made[0]["id"]}/renew/').status_code, 201)
        self.assertEqual(len(self.client.get('/api/coach/invitations/').data), 5)

    def test_label_can_be_set_later(self):
        invite = self.invite()
        changed = self.client.patch(f'/api/coach/invitations/{invite["id"]}/', {'label': '  Bora  '}, format='json')
        self.assertEqual((changed.status_code, changed.data['label']), (200, 'Bora'))
        too_long = self.client.patch(f'/api/coach/invitations/{invite["id"]}/', {'label': 'x' * 61}, format='json')
        self.assertEqual(too_long.status_code, 400)

    def test_status_confirms_who_accepted(self):
        invite = self.invite()
        self.assertEqual(self.connect(self.ana, invite['code']).status_code, 201)
        self.as_user(self.coach)
        state = self.client.get(f'/api/coach/invitations/{invite["id"]}/').data
        self.assertEqual(state['status'], 'used')
        self.assertEqual(state['client']['name'], 'Ana')
        # The client is in the coach's list at once, like one from the directory.
        clients = self.client.get('/api/coach/dashboard/').data['clients']
        self.assertEqual([c['client']['id'] for c in clients], [str(self.ana.id)])
        self.assertEqual(self.client.get(f'/api/coach/clients/{self.ana.id}/').status_code, 200)

    def test_status_of_expired_and_revoked(self):
        invite = self.invite()
        CoachInvitation.objects.filter(pk=invite['id']).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.client.get(f'/api/coach/invitations/{invite["id"]}/').data['status'], 'expired')
        second = self.invite()
        self.assertEqual(self.client.delete(f'/api/coach/invitations/{second["id"]}/').status_code, 204)
        self.assertEqual(self.client.get(f'/api/coach/invitations/{second["id"]}/').data['status'], 'revoked')
        self.assertEqual(self.client.delete(f'/api/coach/invitations/{second["id"]}/').status_code, 404)


class AccessTests(InvitationTestCase):
    def test_anonymous_users_get_nothing(self):
        invite = self.invite()
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get('/api/coach/invitations/preview/', {'code': invite['code']}).status_code, 401)
        self.assertEqual(self.client.post('/api/coach/connect/', {'code': invite['code']}, format='json').status_code, 401)
        self.assertEqual(self.client.post('/api/coach/invitations/', {}, format='json').status_code, 401)
        self.assertEqual(self.client.get(f'/api/coach/invitations/{invite["id"]}/').status_code, 401)

    def test_roles_are_checked(self):
        invite = self.invite()
        # A coach cannot accept (nor look up) an invitation, not even their own.
        for coach in (self.coach, self.other_coach):
            self.assertEqual(self.preview(coach, invite['code']).status_code, 403)
            self.assertEqual(self.connect(coach, invite['code']).status_code, 403)
        # A client cannot make or manage invitations.
        self.as_user(self.ana)
        self.assertEqual(self.client.post('/api/coach/invitations/', {}, format='json').status_code, 403)
        self.assertEqual(self.client.get('/api/coach/invitations/').status_code, 403)
        self.assertEqual(self.client.get(f'/api/coach/invitations/{invite["id"]}/').status_code, 403)
        self.assertEqual(self.client.post(f'/api/coach/invitations/{invite["id"]}/renew/').status_code, 403)
        self.assertEqual(self.client.delete(f'/api/coach/invitations/{invite["id"]}/').status_code, 403)
        self.assertFalse(CoachConnection.objects.exists())

    def test_another_coach_cannot_reach_an_invitation(self):
        invite = self.invite()
        self.as_user(self.other_coach)
        url = f'/api/coach/invitations/{invite["id"]}/'
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.patch(url, {'label': 'x'}, format='json').status_code, 404)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.assertEqual(self.client.post(url + 'renew/').status_code, 404)
        self.assertEqual(self.client.get('/api/coach/invitations/').data, [])
        self.assertIsNone(CoachInvitation.objects.get(pk=invite['id']).revoked_at)

    def test_a_coach_who_stopped_coaching_invites_nobody(self):
        invite = self.invite()
        self.coach.profile.is_coach = False
        self.coach.profile.save()
        self.assertEqual(self.connect(self.ana, invite['code']).data['reason'], 'invalid')

    def test_preview_shows_the_coach_but_nothing_private(self):
        CoachProfile.objects.create(user=self.coach, address='Private street 123')
        invite = self.invite(label='Ana iz teretane')
        preview = self.preview(self.ana, invite['code'])
        self.assertEqual(preview.status_code, 200, preview.data)
        self.assertEqual(preview.data['coach']['name'], 'Marko Trener')
        self.assertEqual(preview.data['coach']['rating'], {'average': None, 'count': 0})
        self.assertFalse(preview.data['already_connected'])
        self.assertIsNone(preview.data['current_coach'])
        self.assertNotIn('coach@example.test', str(preview.data))
        self.assertNotIn('Ana iz teretane', str(preview.data))
        self.assertNotIn('address', preview.data['coach'])

    def test_preview_does_not_fall_back_to_email_and_inactive_coach_is_rejected(self):
        self.coach.profile.display_name = ''
        self.coach.profile.save(update_fields=['display_name'])
        invite = self.invite()
        preview = self.preview(self.ana, invite['code'])
        self.assertEqual(preview.status_code, 200)
        self.assertNotEqual(preview.data['coach']['name'], 'coach')
        self.coach.is_active = False
        self.coach.save(update_fields=['is_active'])
        self.assertEqual(self.preview(self.ana, invite['code']).data['reason'], 'invalid')
        self.assertEqual(self.connect(self.ana, invite['code']).data['reason'], 'invalid')


class ConnectTests(InvitationTestCase):
    def test_each_way_connects_and_only_on_confirmation(self):
        typed, linked, scanned = self.invite(), self.invite(), self.invite()
        cara = make_user('cara@example.test', name='Cara')
        ways = [
            (self.ana, f'{typed["code"][:4].lower()}-{typed["code"][4:].lower()}'),  # typed by hand
            (self.bora, f'{WEB}/povezi/{linked["code"]}'),  # the shared link
            (cara, f'{WEB}/povezi/{scanned["code"]}'),  # what the QR code holds
        ]
        for user, code in ways:
            self.assertEqual(self.preview(user, code).status_code, 200)
            # Looking (opening the link, scanning) connects nobody.
            self.assertFalse(CoachConnection.objects.filter(client=user).exists())
            response = self.connect(user, code, share_measurements=True)
            self.assertEqual(response.status_code, 201, response.data)
            self.assertTrue(response.data['share_measurements'])
            self.assertFalse(response.data['share_nutrition'])
        self.assertEqual(CoachConnection.objects.filter(coach=self.coach, ended_at__isnull=True).count(), 3)

    def test_the_qr_code_holds_only_the_link_with_the_code(self):
        code = self.invite()['code']
        # What the app draws: the public link. Nothing personal and no login token.
        payload = f'{WEB}/povezi/{code}'
        self.assertRegex(payload, r'^https://[^/]+/povezi/[0-9A-Z]{8}$')
        self.assertNotIn('coach', payload.lower())

    def test_coach_is_told(self):
        code = self.invite()['code']
        with mock.patch('coaching.invitations.notify') as notify:
            self.assertEqual(self.connect(self.ana, code).status_code, 201)
        notify.assert_called_once()
        self.assertEqual(notify.call_args.args[0], self.coach)
        self.assertEqual(notify.call_args.kwargs['title'], 'Ana')
        self.assertEqual(notify.call_args.kwargs['url'], f'/trener/klijenti/{self.ana.id}')

    def test_unavailable_invitations_say_why(self):
        expired, revoked, used = self.invite(), self.invite(), self.invite()
        CoachInvitation.objects.filter(pk=expired['id']).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.client.delete(f'/api/coach/invitations/{revoked["id"]}/')
        self.assertEqual(self.connect(self.bora, used['code']).status_code, 201)
        cases = [(expired, 'expired', 'istekla'), (revoked, 'revoked', 'otkazao'), (used, 'used', 'iskorišćena')]
        for invite, reason, serbian in cases:
            for response in (self.preview(self.ana, invite['code']), self.connect(self.ana, invite['code'])):
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.data['reason'], reason)
                self.assertIn(serbian, str(response.data['code']))
                self.assertNotIn('coach', response.data)
        unknown = self.connect(self.ana, 'ZZZZ-9999')
        self.assertEqual((unknown.status_code, unknown.data['reason']), (400, 'invalid'))
        malformed = self.connect(self.ana, 'abc!')
        self.assertEqual(malformed.status_code, 400)
        self.assertNotIn('reason', malformed.data)
        self.assertFalse(CoachConnection.objects.filter(client=self.ana).exists())

    def test_already_connected_with_this_coach(self):
        self.assertEqual(self.connect(self.ana, self.invite()['code']).status_code, 201)
        again = self.invite()['code']
        preview = self.preview(self.ana, again)
        self.assertEqual(preview.status_code, 200)
        self.assertTrue(preview.data['already_connected'])
        response = self.connect(self.ana, again)
        self.assertEqual((response.status_code, response.data['reason']), (400, 'already_connected'))
        self.assertEqual(CoachConnection.objects.filter(client=self.ana).count(), 1)
        # The second invitation is still there for someone else.
        self.assertEqual(self.connect(self.bora, again).status_code, 201)

    def test_one_coach_at_a_time(self):
        self.assertEqual(self.connect(self.ana, self.invite(self.other_coach)['code']).status_code, 201)
        code = self.invite()['code']
        preview = self.preview(self.ana, code)
        self.assertEqual(preview.data['current_coach'], {'name': 'Drugi Trener'})
        response = self.connect(self.ana, code)
        self.assertEqual((response.status_code, response.data['reason']), (400, 'has_coach'))
        self.assertIsNone(invitations_by_code(code).get().redeemed_at)
        # After ending the other collaboration the same invitation works.
        self.assertEqual(self.client.delete('/api/coach/connection/').status_code, 204)
        self.assertEqual(self.connect(self.ana, code).status_code, 201)

    def test_a_waiting_directory_request_is_closed(self):
        request = ConnectionRequest.objects.create(coach=self.other_coach, client=self.ana)
        self.assertEqual(self.connect(self.ana, self.invite()['code']).status_code, 201)
        request.refresh_from_db()
        self.assertEqual(request.status, ConnectionRequest.Status.CANCELLED)
        # The other coach accepting later finds the athlete taken.
        self.as_user(self.other_coach)
        self.assertEqual(self.client.post(f'/api/coach/requests/{request.id}/accept/').status_code, 404)

    def test_old_codes_still_work(self):
        legacy = CoachInvitation.objects.create(coach=self.coach, code='ABCDEF0123456789')
        self.assertEqual(self.preview(self.ana, 'abcdef0123456789').status_code, 200)
        self.assertEqual(self.connect(self.ana, legacy.code).status_code, 201)


class ReviewIntegrationTests(InvitationTestCase):
    def setUp(self):
        super().setUp()
        CoachProfile.objects.update_or_create(user=self.coach, defaults={'listed': True, 'completed_at': timezone.now()})

    def test_review_days_count_from_accepting_the_invitation(self):
        invite = self.invite()
        # Made almost a day before it was accepted: only the acceptance counts.
        CoachInvitation.objects.filter(pk=invite['id']).update(created_at=timezone.now() - timedelta(hours=23))
        before = timezone.now()
        self.assertEqual(self.connect(self.ana, invite['code']).status_code, 201)
        connection = CoachConnection.objects.get(client=self.ana)
        self.assertGreaterEqual(connection.created_at, before)
        review = self.client.put(f'/api/coach/directory/{self.coach.id}/review/', {'rating': 5}, format='json')
        self.assertEqual(review.status_code, 403)
        CoachConnection.objects.filter(pk=connection.pk).update(created_at=timezone.now() - timedelta(days=14, minutes=1))
        review = self.client.put(f'/api/coach/directory/{self.coach.id}/review/', {'rating': 5}, format='json')
        self.assertEqual(review.status_code, 200, review.data)

    def test_reconnecting_does_not_add_reviews_or_rewrite_history(self):
        self.assertEqual(self.connect(self.ana, self.invite()['code']).status_code, 201)
        first = CoachConnection.objects.get(client=self.ana)
        CoachConnection.objects.filter(pk=first.pk).update(created_at=timezone.now() - timedelta(days=20))
        self.as_user(self.ana)
        self.assertEqual(self.client.put(f'/api/coach/directory/{self.coach.id}/review/', {'rating': 4}, format='json').status_code, 200)
        self.assertEqual(self.client.delete('/api/coach/connection/').status_code, 204)
        first.refresh_from_db()
        self.assertEqual(self.connect(self.ana, self.invite()['code']).status_code, 201)
        second = CoachConnection.objects.get(client=self.ana, ended_at__isnull=True)
        self.assertNotEqual(second.pk, first.pk)
        # The ended collaboration is untouched; the new one starts now.
        self.assertEqual(CoachConnection.objects.get(pk=first.pk).created_at, first.created_at)
        self.assertGreater(second.created_at, first.ended_at)
        self.as_user(self.ana)
        self.assertEqual(self.client.put(f'/api/coach/directory/{self.coach.id}/review/', {'rating': 2}, format='json').status_code, 200)
        self.assertEqual(CoachReview.objects.filter(coach=self.coach).count(), 1)
        self.assertEqual(CoachReview.objects.get().rating, 2)


class GuessingTests(InvitationTestCase):
    def test_wrong_codes_pause_the_account_even_for_a_right_code(self):
        good = self.invite()['code']
        for index in range(invitations.FAILURES_PER_ACCOUNT):
            response = self.connect(self.ana, f'ZZZZ{index:04d}')
            self.assertEqual(response.status_code, 400)
        blocked = self.connect(self.ana, good)
        self.assertEqual(blocked.status_code, 429)
        self.assertIn('Retry-After', blocked)
        self.assertRegex(str(blocked.data['detail']), r'\d+ min')
        self.assertEqual(self.preview(self.ana, good).status_code, 429)
        self.assertFalse(CoachConnection.objects.filter(client=self.ana).exists())
        # Somebody else (another address, too) is not affected.
        self.client.force_authenticate(user=self.bora)
        response = self.client.post('/api/coach/connect/', {'code': good}, format='json', REMOTE_ADDR='10.0.0.2')
        self.assertEqual(response.status_code, 201)

    def test_the_count_survives_the_failed_request_and_expires(self):
        self.connect(self.ana, 'ZZZZ2222')
        self.assertEqual(AuthThrottleBucket.objects.count(), 3)
        self.assertEqual(set(AuthThrottleBucket.objects.values_list('attempts', flat=True)), {1})
        # Hashed identities only.
        for bucket in AuthThrottleBucket.objects.all():
            self.assertRegex(bucket.key, r'^[0-9a-f]{64}$')
        later = timezone.now() + timedelta(minutes=invitations.WINDOW_MINUTES + 1)
        for _ in range(invitations.FAILURES_PER_ACCOUNT):
            self.connect(self.ana, 'ZZZZ2222')
        self.assertEqual(self.connect(self.ana, 'ZZZZ2222').status_code, 429)
        with mock.patch('coaching.invitations.timezone.now', return_value=later):
            self.assertEqual(self.connect(self.ana, 'ZZZZ2222').status_code, 400)

    def test_one_address_is_limited_across_accounts(self):
        users = [make_user(f'guess{i}@example.test') for i in range(5)]
        attempts = 0
        for user in users:
            for _ in range(invitations.FAILURES_PER_ACCOUNT - 1):
                if attempts < invitations.FAILURES_PER_IP:
                    self.connect(user, 'ZZZZ2222')
                    attempts += 1
        self.assertEqual(self.connect(users[-1], self.invite()['code']).status_code, 429)

    def test_a_daily_cap(self):
        with mock.patch.object(invitations, 'FAILURES_PER_ACCOUNT', 1000), \
                mock.patch.object(invitations, 'FAILURES_PER_IP', 1000), \
                mock.patch.object(invitations, 'FAILURES_PER_ACCOUNT_DAY', 3):
            for _ in range(3):
                self.assertEqual(self.connect(self.ana, 'ZZZZ2222').status_code, 400)
            self.assertEqual(self.connect(self.ana, 'ZZZZ2222').status_code, 429)

    def test_right_codes_and_typos_in_format_do_not_count(self):
        good = self.invite()['code']
        for _ in range(invitations.FAILURES_PER_ACCOUNT + 2):
            self.assertEqual(self.preview(self.ana, good).status_code, 200)
            self.assertEqual(self.preview(self.ana, 'abc').status_code, 400)
        self.assertEqual(self.connect(self.ana, good).status_code, 201)


class RegistrationTests(APITestCase):
    def test_a_new_account_from_an_invitation_link_connects(self):
        coach = make_user('coach@example.test', coach=True, name='Marko')
        invite = CoachInvitation.objects.create(coach=coach)
        registered = self.client.post('/api/auth/register/', {
            'email': 'nova@primer.rs', 'password': 'jaka-lozinka-123', 'display_name': 'Nova',
        })
        self.assertEqual(registered.status_code, 201, registered.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {registered.data['access']}")
        link = f'{WEB}/povezi/{invite.plain_code}'
        self.assertEqual(self.client.get('/api/coach/invitations/preview/', {'code': link}).data['coach']['name'], 'Marko')
        response = self.client.post('/api/coach/connect/', {'code': link}, format='json')
        self.assertEqual(response.status_code, 201, response.data)


class ConcurrentAcceptTests(TransactionTestCase):
    def setUp(self):
        self.coach = make_user('race-coach@example.test', coach=True)
        self.invite = CoachInvitation.objects.create(coach=self.coach)
        self.code = self.invite.plain_code

    def race(self, users):
        barrier = threading.Barrier(len(users))
        results, problems = [], []

        def accept(user):
            close_old_connections()
            try:
                api = APIClient()
                api.force_authenticate(user=user)
                barrier.wait(timeout=5)
                response = api.post('/api/coach/connect/', {'code': self.code}, format='json')
                results.append((response.status_code, response.data.get('reason')))
            except Exception as error:  # pragma: no cover - reported below
                problems.append(error)
            finally:
                connections.close_all()

        threads = [threading.Thread(target=accept, args=(user,)) for user in users]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=15)
        self.assertFalse(problems, problems)
        return sorted(results, key=lambda r: r[0])

    def parallel(self, calls):
        barrier = threading.Barrier(len(calls))
        results, problems = [], []

        def run(user, method, url, body):
            close_old_connections()
            try:
                api = APIClient()
                api.force_authenticate(user=user)
                barrier.wait(timeout=10)
                response = getattr(api, method)(url, body, format='json')
                results.append(response.status_code)
            except Exception as error:
                problems.append(error)
            finally:
                connections.close_all()

        threads = [threading.Thread(target=run, args=call) for call in calls]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=20)
        self.assertFalse(any(thread.is_alive() for thread in threads), 'Concurrent request did not finish')
        self.assertFalse(problems, problems)
        self.assertEqual(len(results), len(calls))
        return sorted(results)

    def test_concurrent_failures_cannot_overshoot_the_account_quota(self):
        ana = make_user('quota-race@example.test')
        calls = [(ana, 'post', '/api/coach/connect/', {'code': 'ZZZZ9999'})] * 6
        with mock.patch.object(invitations, 'FAILURES_PER_ACCOUNT', 3):
            self.assertEqual(self.parallel(calls), [400, 400, 400, 429, 429, 429])
        self.assertEqual(set(AuthThrottleBucket.objects.values_list('attempts', flat=True)), {3})

    def test_accept_and_renew_are_mutually_exclusive(self):
        ana = make_user('renew-race@example.test')
        results = self.parallel([
            (ana, 'post', '/api/coach/connect/', {'code': self.code}),
            (self.coach, 'post', f'/api/coach/invitations/{self.invite.pk}/renew/', {}),
        ])
        self.assertIn(results, [[201, 400], [201, 404]])
        self.invite.refresh_from_db()
        self.assertNotEqual(self.invite.redeemed_at is None, self.invite.revoked_at is None)
        if self.invite.redeemed_at:
            self.assertEqual(CoachConnection.objects.count(), 1)
            self.assertEqual(CoachInvitation.objects.count(), 1)
        else:
            self.assertEqual(CoachConnection.objects.count(), 0)
            self.assertEqual(CoachInvitation.objects.count(), 2)

    def test_directory_and_invite_acceptance_do_not_deadlock(self):
        ana = make_user('directory-race@example.test')
        other = make_user('directory-other@example.test', coach=True)
        waiting = ConnectionRequest.objects.create(coach=other, client=ana)
        results = self.parallel([
            (ana, 'post', '/api/coach/connect/', {'code': self.code}),
            (other, 'post', f'/api/coach/requests/{waiting.pk}/accept/', {}),
        ])
        self.assertIn(results, [[200, 400], [201, 404]])
        self.assertEqual(CoachConnection.objects.filter(client=ana, ended_at__isnull=True).count(), 1)
        waiting.refresh_from_db()
        self.assertNotEqual(waiting.status, ConnectionRequest.Status.PENDING)

    def test_two_clients_one_invitation(self):
        ana, bora = make_user('race-a@example.test'), make_user('race-b@example.test')
        results = self.race([ana, bora])
        self.assertEqual(results, [(201, None), (400, 'used')])
        self.assertEqual(CoachConnection.objects.count(), 1)

    def test_double_tap(self):
        ana = make_user('race-a@example.test')
        results = self.race([ana, ana])
        self.assertEqual(results[0], (201, None))
        self.assertEqual(results[1][0], 400)
        self.assertEqual(CoachConnection.objects.filter(client=ana).count(), 1)
        self.assertTrue(re.match(r'already_connected|used', results[1][1]))
