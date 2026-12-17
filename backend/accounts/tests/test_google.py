import time
from unittest.mock import patch

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.test import override_settings
from rest_framework.test import APITestCase

from accounts.models import User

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

    def test_an_account_with_the_same_email_is_signed_in(self):
        user = User.objects.create_user('Ana@Gmail.com', 'jaka-lozinka-123')
        res = self.sign_in(token(email='ana@gmail.com'))
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['created'])
        self.assertEqual(User.objects.count(), 1)
        user.refresh_from_db()
        self.assertTrue(user.has_usable_password())
        self.assertIsNotNone(user.email_verified_at)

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
        User.objects.create_user('ana@gmail.com', 'jaka-lozinka-123', is_active=False)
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

    def test_deleting_an_account_made_with_google_needs_that_google_account(self):
        user = self.signed_in_google_user()
        for credential in (None, token(email='someone@gmail.com')):
            res = self.client.post('/api/auth/me/delete/', {'password': '', 'google_credential': credential}, format='json')
            self.assertEqual(res.status_code, 400)
        self.assertTrue(User.objects.filter(pk=user.pk).exists())
        res = self.client.post('/api/auth/me/delete/', {'google_credential': token()}, format='json')
        self.assertEqual(res.status_code, 204)
        self.assertFalse(User.objects.filter(pk=user.pk).exists())

    def test_first_password_for_an_account_made_with_google(self):
        user = self.signed_in_google_user()
        refused = self.client.post('/api/auth/password/change/', {'new_password': 'nova-jaka-lozinka-456'}, format='json')
        self.assertEqual(refused.status_code, 400)
        res = self.client.post('/api/auth/password/change/', {
            'google_credential': token(), 'new_password': 'nova-jaka-lozinka-456',
        }, format='json')
        self.assertEqual(res.status_code, 204, res.data)
        user.refresh_from_db()
        self.assertTrue(user.check_password('nova-jaka-lozinka-456'))
        login = self.client.post('/api/auth/login/', {'email': 'ana@gmail.com', 'password': 'nova-jaka-lozinka-456'}, format='json')
        self.assertEqual(login.status_code, 200)
