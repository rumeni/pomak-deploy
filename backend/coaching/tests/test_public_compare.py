from unittest.mock import patch

from django.test import override_settings
from django.utils import timezone
from django.test.utils import CaptureQueriesContext
from django.db import connection

from accounts.models import AuthThrottleBucket

from coaching.models import CoachConnection, CoachPhoto, CoachProfile, CoachReview, ConnectionRequest
from coaching.tests.test_directory import DirectoryTestCase
from coaching.tests.test_favorites_filters import offer

PRIVATE = ('email', 'address', 'Bulevar 1', 'example.test')


class PublicTestCase(DirectoryTestCase):
    def setUp(self):
        super().setUp()
        self.client.force_authenticate(user=None)
        offer(self.ana, price='2500')
        offer(self.ana, 'nutrition_plan', None, 'one_time', visible=False, name='Secret plan')

    def public(self, coach_id):
        return self.client.get(f'/api/public/coaches/{coach_id}/')


class PublicProfileTests(PublicTestCase):
    def test_a_listed_coach_is_readable_without_an_account(self):
        response = self.public(self.ana.pk)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['coach']['name'], 'Ana')
        self.assertEqual([s['name'] for s in response.data['services']], ['individual'])
        self.assertEqual(response.data['coach']['availability']['status'], 'open')
        self.assertEqual(response['Cache-Control'], 'no-store')

    def test_never_shows_private_details(self):
        CoachReview.objects.create(coach=self.ana, author=self.athlete, rating=5, text='Odlično.')
        body = self.public(self.ana.pk).content.decode()
        for private in PRIVATE + ('Marko', 'Secret plan'):
            self.assertNotIn(private, body)
        review = self.public(self.ana.pk).data['reviews'][0]
        self.assertNotIn('author', review)
        self.assertEqual(review['text'], 'Odlično.')

    def test_a_coach_without_a_name_is_not_shown_by_his_email(self):
        self.ana.profile.display_name = ''
        self.ana.profile.save()
        response = self.public(self.ana.pk)
        self.assertEqual(response.data['coach']['name'], 'Trener')
        self.assertNotIn('ana@', response.content.decode())
        self.assertNotIn('"ana"', response.content.decode().lower())

    def test_hidden_reviews_are_not_public(self):
        from django.utils import timezone
        CoachReview.objects.create(coach=self.ana, author=self.athlete, rating=1, text='Skriveno.', hidden_at=timezone.now())
        response = self.public(self.ana.pk)
        self.assertEqual(response.data['reviews'], [])
        self.assertEqual(response.data['coach']['rating']['count'], 0)

    def test_an_unlisted_coach_disappears_at_once(self):
        self.assertEqual(self.public(self.ana.pk).status_code, 200)
        CoachProfile.objects.filter(user=self.ana).update(listed=False)
        self.assertEqual(self.public(self.ana.pk).status_code, 404)
        for other in (self.hidden.pk, self.athlete.pk, '00000000-0000-0000-0000-000000000000'):
            self.assertEqual(self.public(other).status_code, 404)

    def test_an_inactive_or_unfinished_coach_is_not_public(self):
        type(self.ana).objects.filter(pk=self.ana.pk).update(is_active=False)
        self.assertEqual(self.public(self.ana.pk).status_code, 404)
        CoachProfile.objects.filter(user=self.bojan).update(completed_at=None)
        self.assertEqual(self.public(self.bojan.pk).status_code, 404)

    def test_opening_the_profile_never_connects_or_asks(self):
        self.client.force_authenticate(user=self.athlete)
        self.assertEqual(self.public(self.ana.pk).status_code, 200)
        self.assertFalse(CoachConnection.objects.exists())
        self.assertFalse(ConnectionRequest.objects.exists())

    def test_writing_is_not_possible(self):
        for method in ('post', 'put', 'patch', 'delete'):
            self.assertEqual(getattr(self.client, method)(f'/api/public/coaches/{self.ana.pk}/').status_code, 405)

    def test_photo_only_of_listed_coaches(self):
        CoachPhoto.objects.create(user=self.ana, data=b'\xff\xd8jpeg')
        CoachPhoto.objects.create(user=self.hidden, data=b'\xff\xd8jpeg')
        self.assertEqual(self.client.get(f'/api/public/coaches/{self.ana.pk}/photo/').status_code, 200)
        self.assertEqual(self.client.get(f'/api/public/coaches/{self.hidden.pk}/photo/').status_code, 404)
        self.assertEqual(self.client.get(f'/api/public/coaches/{self.bojan.pk}/photo/').status_code, 404)

    def test_requests_are_limited_per_address(self):
        # A fixed clock: the budget counts per minute, and a run crossing a minute would reset it.
        now = timezone.now()
        with patch('coaching.public.PUBLIC_PER_MINUTE', 3), patch('coaching.public.timezone.now', return_value=now):
            codes = [self.public(self.ana.pk).status_code for _ in range(4)]
            # The share page and the picture count against the same budget.
            self.assertEqual(self.client.get(f'/api/public/coaches/{self.ana.pk}/share/').status_code, 429)
        self.assertEqual(codes, [200, 200, 200, 429])
        # Shared by every server instance: counted in the database, not in memory.
        self.assertTrue(AuthThrottleBucket.objects.exists())

    def test_query_count_does_not_depend_on_the_price_list(self):
        self.public(self.ana.pk)  # the minute's throttle bucket now exists, as for both below
        with CaptureQueriesContext(connection) as few:
            self.public(self.ana.pk)
        for i in range(5):
            offer(self.ana, 'group', str(1000 + i))
        with CaptureQueriesContext(connection) as many:
            self.public(self.ana.pk)
        self.assertEqual(len(few), len(many))


@override_settings(PUBLIC_WEB_URL='https://pomak.example')
class SharePageTests(PublicTestCase):
    def share(self, coach_id):
        return self.client.get(f'/api/public/coaches/{coach_id}/share/')

    def test_preview_tags_and_the_way_on_to_the_profile(self):
        response = self.share(self.ana.pk)
        html = response.content.decode()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response['Content-Type'].startswith('text/html'))
        self.assertIn('<meta property="og:title" content="Ana, trener na POMAK-u">', html)
        self.assertIn(f'content="0;url=https://pomak.example/treneri/{self.ana.pk}?src=link"', html)
        self.assertIn('content="https://pomak.example/pwa-512.png"', html)  # no picture yet
        self.assertIn('noindex', html)
        for private in PRIVATE:
            self.assertNotIn(private, html)

    def test_the_picture_is_used_when_there_is_one(self):
        CoachPhoto.objects.create(user=self.ana, data=b'\xff\xd8jpeg')
        self.assertIn(f'https://pomak.example/api/public/coaches/{self.ana.pk}/photo/', self.share(self.ana.pk).content.decode())

    def test_text_is_escaped(self):
        CoachProfile.objects.filter(user=self.ana).update(bio='"><script>alert(1)</script>')
        html = self.share(self.ana.pk).content.decode()
        self.assertNotIn('<script>', html)
        self.assertIn('&lt;script&gt;', html)

    def test_an_unlisted_coach_gets_a_plain_page(self):
        response = self.share(self.hidden.pk)
        html = response.content.decode()
        self.assertEqual(response.status_code, 404)
        self.assertNotIn('Hidden', html)
        self.assertIn('content="0;url=https://pomak.example/"', html)


class CompareTests(DirectoryTestCase):
    def compare(self, *coaches, **params):
        return self.client.get('/api/coach/compare/', {'ids': ','.join(str(c.pk) for c in coaches), **params})

    def test_two_or_three_coaches_in_the_order_asked(self):
        offer(self.bojan, price='1500')
        response = self.compare(self.bojan, self.ana)
        self.assertEqual(response.status_code, 200)
        self.assertEqual([r['coach']['name'] for r in response.data['coaches']], ['Bojan', 'Ana'])
        self.assertEqual(response.data['coaches'][0]['services'][0]['price'], '1500.00')
        self.assertEqual(response.data['coaches'][1]['services'], [])
        self.assertEqual(response.data['missing'], 0)
        self.assertEqual(len(self.compare(self.ana, self.bojan, self.full).data['coaches']), 3)

    def test_needs_an_account(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(self.compare(self.ana, self.bojan).status_code, 401)

    def test_unlisted_coaches_and_other_users_are_left_out(self):
        response = self.compare(self.ana, self.hidden, self.athlete)
        self.assertEqual([r['coach']['name'] for r in response.data['coaches']], ['Ana'])
        self.assertEqual(response.data['missing'], 2)
        for row in response.data['coaches']:
            self.assertNotIn('address', row['coach'])
            self.assertNotIn('email', row['coach'])

    def test_wrong_input_is_refused(self):
        for ids in ('', str(self.ana.pk), f'{self.ana.pk},nope', ','.join(str(c.pk) for c in (self.ana, self.bojan, self.full, self.hidden))):
            with self.subTest(ids=ids):
                self.assertEqual(self.client.get('/api/coach/compare/', {'ids': ids}).status_code, 400)
        # The same coach twice is one coach.
        self.assertEqual(self.client.get('/api/coach/compare/', {'ids': f'{self.ana.pk},{self.ana.pk}'}).status_code, 400)

    def test_favorite_flag_and_distance(self):
        self.client.put(f'/api/coach/favorites/{self.ana.pk}/')
        CoachProfile.objects.filter(user=self.ana).update(public_latitude=45.25, public_longitude=19.84)
        rows = self.compare(self.ana, self.bojan, lat='45.26', lon='19.83').data['coaches']
        self.assertTrue(rows[0]['coach']['favorite'])
        self.assertFalse(rows[1]['coach']['favorite'])
        self.assertIn('distance_km', rows[0]['coach'])

    def test_queries_do_not_grow_with_coaches(self):
        with CaptureQueriesContext(connection) as two:
            self.compare(self.ana, self.bojan)
        with CaptureQueriesContext(connection) as three:
            self.compare(self.ana, self.bojan, self.full)
        self.assertEqual(len(two), len(three))
