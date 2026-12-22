import time
from unittest.mock import patch

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.test import override_settings
from rest_framework.test import APITestCase

from django.utils import timezone

from accounts.models import AuthThrottleBucket, GoogleChallenge, GoogleIdentity, User

CLIENT = 'web-client.apps.googleusercontent.com'
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def token(key=KEY, **claims):
    now = int(time.time())
    body = {
        'iss': 'https://accounts.google.com', 'aud': CLIENT, 'sub': '1234567890', 'iat': now, 'exp': now + 600,
        'email': 'ana@gmail.com', 'email_verified': True, 'given_name': 'Ana', **claims,
    }
    return jwt.encode(body, key, algorithm='RS256')


@override_settings(GOOGLE_CLIENT_IDS=[CLIENT])
@patch('accounts.google.signing_key', lambda _token: KEY.public_key())
class GoogleSignInTests(APITestCase):
    def sign_in(self, credential, **extra):
        return self.client.post('/api/auth/google/', {'credential': credential, **extra}, format='json')

    def test_first_sign_in_makes_a_confirmed_account_without_a_password(self):
        res = self.sign_in(token(), account_type='coach', language='en')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertTrue(res.data['created'])
        user = User.objects.get()
        self.assertEqual(user.email, 'ana@gmail.com')
        self.assertFalse(user.has_usable_password())
        self.assertIsNotNone(user.email_verified_at)
        self.assertEqual(user.profile.display_name, 'Ana')
        self.assertTrue(user.profile.is_coach)
        self.assertEqual(user.profile.language, 'en')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        me = self.client.get('/api/auth/me/')
        self.assertEqual(me.status_code, 200)
        self.assertFalse(me.data['has_password'])

    def test_the_log_in_screen_never_picks_the_kind_of_account(self):
        res = self.sign_in(token(), existing_only=True)
        self.assertEqual((res.status_code, res.data['code']), (409, 'google_no_account'))
        self.assertNotIn('access', res.data)
        self.assertFalse(User.objects.exists())
        self.assertEqual(self.sign_in(token(), account_type='coach').status_code, 201)
        self.assertEqual(self.sign_in(token(), existing_only=True).status_code, 200)

    def test_the_google_account_signs_in_through_its_id_not_its_email(self):
        first = self.sign_in(token(sub='google-ana'))
        self.assertEqual(first.status_code, 201, first.data)
        user = User.objects.get()
        self.assertEqual(GoogleIdentity.objects.get().subject, 'google-ana')
        # The Google account's address changed: the same user, its new address noted.
        again = self.sign_in(token(sub='google-ana', email='ana.nova@example.com'))
        self.assertEqual(again.status_code, 200, again.data)
        self.assertFalse(again.data['created'])
        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(GoogleIdentity.objects.get(user=user).email, 'ana.nova@example.com')

    def test_another_google_account_with_a_taken_email_gets_nothing(self):
        self.sign_in(token(sub='google-ana'))
        res = self.sign_in(token(sub='google-someone-else'))
        self.assertEqual(res.status_code, 409, res.data)
        self.assertNotIn('access', res.data)
        self.assertEqual(GoogleIdentity.objects.count(), 1)

    def test_an_unlinked_password_account_is_not_taken_over(self):
        # Registered without proving the address (email confirmation is off): maybe not by its owner.
        user = User.objects.create_user('Ana@Gmail.com', 'jaka-lozinka-123')
        res = self.sign_in(token(email='ana@gmail.com'))
        self.assertEqual(res.status_code, 409, res.data)
        self.assertEqual(res.data['code'], 'google_not_linked')
        self.assertEqual(res.data['email'], 'ana@gmail.com')
        self.assertNotIn('access', res.data)
        self.assertNotIn('refresh', res.data)
        self.assertNotIn('pomak.refresh', res.cookies)
        user.refresh_from_db()
        self.assertIsNone(user.email_verified_at)
        self.assertFalse(GoogleIdentity.objects.exists())
        self.assertEqual(User.objects.count(), 1)

    def test_unverified_email_cannot_trigger_existing_account_hint(self):
        User.objects.create_user('ana@gmail.com', 'jaka-lozinka-123')
        res = self.sign_in(token(email_verified=False))
        self.assertEqual(res.status_code, 400, res.data)
        self.assertNotEqual(res.data.get('code'), 'google_not_linked')
        self.assertNotIn('email', res.data)
        self.assertFalse(GoogleIdentity.objects.exists())

    def test_malformed_choices_are_refused_not_a_server_error(self):
        for extra in ({'language': []}, {'language': {}}, {'language': 'xx'}, {'account_type': []}, {'account_type': {}}, {'account_type': 'admin'}):
            with self.subTest(extra):
                res = self.sign_in(token(), **extra)
                self.assertEqual(res.status_code, 400, res.data)
        self.assertFalse(User.objects.exists())

    def test_rejects_tokens_not_meant_for_this_app_or_unconfirmed(self):
        cases = {
            'other app': token(aud='someone-else.apps.googleusercontent.com'),
            'expired': token(exp=int(time.time()) - 3600, iat=int(time.time()) - 7200),
            'other issuer': token(iss='https://evil.example.com'),
            'email not confirmed': token(email_verified=False),
            'not signed by Google': token(key=OTHER_KEY),
            'garbage': 'not-a-token',
        }
        for name, credential in cases.items():
            with self.subTest(name):
                self.assertEqual(self.sign_in(credential).status_code, 400)
        self.assertEqual(self.sign_in(None).status_code, 400)
        self.assertFalse(User.objects.exists())

    def test_the_web_nonce_must_match(self):
        self.assertEqual(self.sign_in(token(nonce='abc'), nonce='other').status_code, 400)
        self.assertEqual(self.sign_in(token(), nonce='abc').status_code, 400)
        self.assertEqual(self.sign_in(token(nonce='abc'), nonce='abc').status_code, 201)

    def test_inactive_account_is_not_signed_in(self):
        user = User.objects.create_user('ana@gmail.com', 'jaka-lozinka-123', is_active=False)
        GoogleIdentity.objects.create(user=user, subject='1234567890')
        self.assertEqual(self.sign_in(token()).status_code, 400)

    def test_web_gets_the_refresh_token_as_a_cookie(self):
        res = self.client.post('/api/auth/google/', {'credential': token()}, format='json', HTTP_X_POMAK_CLIENT='web')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertNotIn('refresh', res.data)
        self.assertIn('pomak.refresh', res.cookies)

    @override_settings(GOOGLE_CLIENT_IDS=[])
    def test_turned_off_without_a_client_id(self):
        self.assertEqual(self.sign_in(token()).status_code, 404)

    def signed_in_google_user(self):
        res = self.sign_in(token())
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return User.objects.get()

    def challenge(self, purpose):
        res = self.client.post('/api/auth/google/challenge/', {'purpose': purpose}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        return res.data['nonce']

    def delete(self, credential):
        return self.client.post('/api/auth/me/delete/', {'google_credential': credential}, format='json')

    def test_deleting_an_account_made_with_google_needs_a_fresh_answer_to_its_own_challenge(self):
        user = self.signed_in_google_user()
        nonce = self.challenge('delete')
        refused = {
            'no proof': None,
            'an ordinary sign-in token': token(),
            'a made-up nonce': token(nonce='made-up'),
            'another Google account': token(sub='someone-else', nonce=nonce),
            'a challenge for another action': token(nonce=self.challenge('set_password')),
        }
        for name, credential in refused.items():
            with self.subTest(name):
                self.assertEqual(self.delete(credential).status_code, 400)
        self.assertTrue(User.objects.filter(pk=user.pk).exists())
        AuthThrottleBucket.objects.all().delete()  # five tries an hour; the right answer comes sixth
        self.assertEqual(self.delete(token(nonce=nonce)).status_code, 204)
        self.assertFalse(User.objects.filter(pk=user.pk).exists())

    def test_a_challenge_answer_works_once_and_not_after_it_expires(self):
        self.signed_in_google_user()
        nonce = self.challenge('set_password')
        body = {'google_credential': token(nonce=nonce), 'new_password': 'nova-jaka-lozinka-456'}
        GoogleChallenge.objects.update(expires_at=timezone.now())
        self.assertEqual(self.client.post('/api/auth/password/change/', body, format='json').status_code, 400)
        nonce = self.challenge('set_password')
        body['google_credential'] = token(nonce=nonce)
        first = self.client.post('/api/auth/password/change/', body, format='json')
        self.assertEqual(first.status_code, 204, first.data)
        self.assertFalse(GoogleChallenge.objects.exists())

    def test_first_password_for_an_account_made_with_google(self):
        user = self.signed_in_google_user()
        refused = self.client.post('/api/auth/password/change/', {'new_password': 'nova-jaka-lozinka-456'}, format='json')
        self.assertEqual(refused.status_code, 400)
        replayed = self.client.post('/api/auth/password/change/', {
            'google_credential': token(), 'new_password': 'nova-jaka-lozinka-456',
        }, format='json')
        self.assertEqual(replayed.status_code, 400)
        res = self.client.post('/api/auth/password/change/', {
            'google_credential': token(nonce=self.challenge('set_password')), 'new_password': 'nova-jaka-lozinka-456',
        }, format='json')
        self.assertEqual(res.status_code, 204, res.data)
        user.refresh_from_db()
        self.assertTrue(user.check_password('nova-jaka-lozinka-456'))
        login = self.client.post('/api/auth/login/', {'email': 'ana@gmail.com', 'password': 'nova-jaka-lozinka-456'}, format='json')
        self.assertEqual(login.status_code, 200)

    def password_user(self):
        user = User.objects.create_user('ana@gmail.com', 'jaka-lozinka-123')
        login = self.client.post('/api/auth/login/', {'email': 'ana@gmail.com', 'password': 'jaka-lozinka-123'}, format='json')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.data['access']}")
        return user

    def link(self, credential, password='jaka-lozinka-123'):
        return self.client.post('/api/auth/google/link/', {'google_credential': credential, 'password': password}, format='json')

    def test_the_owner_links_google_with_the_password_and_a_fresh_google_sign_in(self):
        user = self.password_user()
        self.assertEqual(self.client.post('/api/auth/google/challenge/', {'purpose': 'delete'}, format='json').status_code, 400)
        nonce = self.challenge('link')
        self.assertEqual(self.link(token(nonce=nonce), password='pogresna').status_code, 400)
        self.assertEqual(self.link(token()).status_code, 400)
        # Another address at Google is fine: both sides proved themselves.
        res = self.link(token(sub='google-ana', email='ana.posao@example.com', nonce=nonce))
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(GoogleIdentity.objects.get(user=user).subject, 'google-ana')
        self.assertEqual(self.client.get('/api/auth/me/').data['google_email'], 'ana.posao@example.com')
        self.client.credentials()
        signed_in = self.sign_in(token(sub='google-ana', email='ana.posao@example.com'))
        self.assertEqual(signed_in.status_code, 200, signed_in.data)
        self.assertEqual(User.objects.count(), 1)

    def test_a_google_account_links_to_one_user_only(self):
        other = User.objects.create_user('marko@example.com', 'jaka-lozinka-123')
        GoogleIdentity.objects.create(user=other, subject='google-ana')
        self.password_user()
        res = self.link(token(sub='google-ana', nonce=self.challenge('link')))
        self.assertEqual(res.status_code, 400)
        self.assertEqual(GoogleIdentity.objects.get().user, other)
