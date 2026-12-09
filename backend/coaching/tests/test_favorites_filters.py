from decimal import Decimal

from django.db import IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext

from accounts.export import collect
from coaching.models import CoachConnection, CoachInvitation, CoachProfile, CoachService, FavoriteCoach
from coaching.tests.test_directory import DirectoryTestCase


def offer(coach, category='individual', price='2000', billing='per_session', currency='RSD', **extra):
    sessions = extra.pop('sessions_count', 10 if billing == 'per_package' or category == 'package' else None)
    return CoachService.objects.create(
        coach=coach, category=category, name=extra.pop('name', category), price=None if price is None else Decimal(price),
        price_type=extra.pop('price_type', 'on_request' if price is None else 'fixed'), currency=currency,
        billing_period=billing, sessions_count=sessions, **extra,
    )


class FilterTestCase(DirectoryTestCase):
    def names(self, **params):
        response = self.client.get('/api/coach/directory/', params)
        self.assertEqual(response.status_code, 200, response.data)
        return [c['name'] for c in response.data['coaches']]


class PriceFilterTests(FilterTestCase):
    def setUp(self):
        super().setUp()
        offer(self.ana, price='2500')                                     # Ana: 2,500 RSD per session
        offer(self.ana, 'online_coaching', '40', 'monthly', 'EUR')        # and 40 EUR a month
        offer(self.bojan, price='1500')                                   # Bojan: 1,500 RSD per session
        offer(self.bojan, 'online_coaching', '9000', 'monthly')           # and 9,000 RSD a month
        offer(self.full, 'group', '800')                                  # Ceca: group, 800 RSD per session

    def test_a_price_range_compares_only_the_chosen_unit_and_currency(self):
        self.assertEqual(self.names(price_unit='per_session', price_min='1000', price_max='2000'), ['Bojan'])
        # 9,000 RSD a month is not "between 1,000 and 2,000 per session", nor is 40 EUR.
        self.assertEqual(self.names(price_unit='monthly', price_max='100', currency='EUR'), ['Ana'])
        self.assertEqual(self.names(price_unit='monthly', price_max='100'), [])
        self.assertEqual(sorted(self.names(price_unit='per_session', price_max='3000')), ['Ana', 'Bojan', 'Ceca'])

    def test_kind_of_service_and_price_together(self):
        self.assertEqual(self.names(service='group'), ['Ceca'])
        self.assertEqual(sorted(self.names(service='individual,group', price_unit='per_session', price_max='1000')), ['Ceca'])
        self.assertEqual(self.names(service='individual', price_unit='per_session', price_max='1000'), [])
        # A kind with a unit but no range still keeps only coaches offering that kind.
        self.assertEqual(sorted(self.names(service='online_coaching', price_unit='monthly')), ['Ana', 'Bojan'])

    def test_sorting_by_price_puts_coaches_without_a_comparable_price_last(self):
        self.assertEqual(self.names(sort='price_asc', price_unit='per_session'), ['Ceca', 'Bojan', 'Ana'])
        self.assertEqual(self.names(sort='price_desc', price_unit='per_session'), ['Ana', 'Bojan', 'Ceca'])
        # Only Bojan has a monthly RSD price; the others follow, never as "free".
        self.assertEqual(self.names(sort='price_asc', price_unit='monthly')[0], 'Bojan')

    def test_the_card_shows_the_price_the_filter_compared(self):
        card = next(c for c in self.client.get('/api/coach/directory/', {'price_unit': 'monthly', 'currency': 'EUR'}).data['coaches']
                    if c['name'] == 'Ana')
        self.assertEqual((card['matched_price']['amount'], card['matched_price']['currency'], card['matched_price']['billing_period']),
                         ('40.00', 'EUR', 'monthly'))
        plain = self.client.get('/api/coach/directory/').data['coaches'][0]
        self.assertNotIn('matched_price', plain)

    def test_range_display_and_sort_use_the_same_eligible_service(self):
        offer(self.ana, price='500')  # Below the requested minimum, not the displayed/sorted offer.
        params = {'price_unit': 'per_session', 'price_min': '1000', 'price_max': '3000', 'sort': 'price_asc'}
        cards = self.client.get('/api/coach/directory/', params).data['coaches']
        self.assertEqual([(c['name'], c['matched_price']['amount']) for c in cards],
                         [('Bojan', '1500.00'), ('Ana', '2500.00')])
        params['sort'] = 'price_desc'
        self.assertEqual(self.names(**params), ['Ana', 'Bojan'])

    def test_hidden_services_never_match(self):
        CoachService.objects.filter(coach=self.bojan, billing_period='per_session').update(visible=False)
        self.assertEqual(self.names(price_unit='per_session', price_max='2000'), ['Ceca'])
        self.assertEqual(self.names(service='individual'), ['Ana'])

    def test_invalid_price_filters_are_refused(self):
        for params in ({'price_min': '100'}, {'sort': 'price_asc'}, {'price_unit': 'daily'}, {'price_unit': 'monthly', 'currency': 'USD'},
                       {'price_unit': 'monthly', 'price_min': 'abc'}, {'price_unit': 'monthly', 'price_min': '-1'},
                       {'price_unit': 'monthly', 'price_min': 'NaN'}, {'price_unit': 'monthly', 'price_max': '99999999999'},
                       {'price_unit': 'monthly', 'price_min': '500', 'price_max': '100'}, {'service': 'massage'}):
            with self.subTest(params=params):
                self.assertEqual(self.client.get('/api/coach/directory/', params).status_code, 400)

    def test_free_consultation_and_accepting(self):
        CoachService.objects.filter(coach=self.bojan).update(free_consultation=True)
        self.assertEqual(self.names(free_consultation='1'), ['Bojan'])
        self.assertNotIn('Ceca', self.names(accepting='1'))

    def test_list_and_map_agree(self):
        """The map asks the same endpoint with the visible area: the same filters, the same coaches."""
        for coach, point in ((self.ana, (45.25, 19.84)), (self.full, (45.26, 19.85))):
            CoachProfile.objects.filter(user=coach).update(public_latitude=point[0], public_longitude=point[1])
        params = {'price_unit': 'per_session', 'price_max': '1000'}
        listed = self.names(**params)
        mapped = self.names(**params, bbox='45.0,19.5,45.5,20.0')
        self.assertEqual((listed, mapped), (['Ceca'], ['Ceca']))
        # The area still limits: a coach outside it is not on the map.
        self.assertEqual(self.names(**params, bbox='44.0,20.0,44.5,20.5'), [])

    def test_filters_apply_before_the_limit(self):
        from coaching import directory
        original = directory.MAX_LISTED
        directory.MAX_LISTED = 2
        try:
            # Only one coach has a group service; it is found however many coaches come before it.
            self.assertEqual(self.names(service='group'), ['Ceca'])
        finally:
            directory.MAX_LISTED = original

    def test_no_query_per_coach(self):
        self.client.get('/api/coach/directory/')  # warm-up
        with CaptureQueriesContext(connection) as few:
            self.client.get('/api/coach/directory/', {'price_unit': 'per_session', 'sort': 'price_asc'})
        for i in range(6):
            offer(self.coach(f'extra{i}@example.test', f'Extra {i}'), price='1000')
        with CaptureQueriesContext(connection) as many:
            self.client.get('/api/coach/directory/', {'price_unit': 'per_session', 'sort': 'price_asc'})
        self.assertEqual(len(many.captured_queries), len(few.captured_queries))


class FavoriteTests(FilterTestCase):
    def test_save_once_list_and_remove(self):
        self.assertEqual(self.client.put(f'/api/coach/favorites/{self.ana.pk}/').status_code, 201)
        self.assertEqual(self.client.put(f'/api/coach/favorites/{self.ana.pk}/').status_code, 200)  # a repeated tap
        self.assertEqual(FavoriteCoach.objects.filter(user=self.athlete).count(), 1)
        self.client.put(f'/api/coach/favorites/{self.bojan.pk}/')
        listing = self.client.get('/api/coach/favorites/').data['coaches']
        self.assertEqual([c['name'] for c in listing], ['Bojan', 'Ana'])  # newest first
        self.assertTrue(all(c['favorite'] for c in listing))
        self.assertEqual([c['name'] for c in self.client.get('/api/coach/favorites/', {'sort': 'name'}).data['coaches']], ['Ana', 'Bojan'])
        self.assertEqual([c['name'] for c in self.client.get('/api/coach/favorites/', {'q': 'boj'}).data['coaches']], ['Bojan'])
        self.assertEqual(self.client.delete(f'/api/coach/favorites/{self.ana.pk}/').status_code, 204)
        self.assertEqual(self.client.delete(f'/api/coach/favorites/{self.ana.pk}/').status_code, 204)
        self.assertEqual([c['name'] for c in self.client.get('/api/coach/favorites/').data['coaches']], ['Bojan'])

    def test_the_directory_marks_favorites_and_filters_them(self):
        self.client.put(f'/api/coach/favorites/{self.bojan.pk}/')
        cards = {c['name']: c['favorite'] for c in self.client.get('/api/coach/directory/').data['coaches']}
        self.assertEqual(cards, {'Ana': False, 'Bojan': True, 'Ceca': False})
        self.assertEqual(self.names(favorites='1'), ['Bojan'])
        self.assertTrue(self.client.get(f'/api/coach/directory/{self.bojan.pk}/').data['coach']['favorite'])

    def test_a_coach_who_leaves_the_directory_leaves_every_list(self):
        self.client.put(f'/api/coach/favorites/{self.ana.pk}/')
        CoachProfile.objects.filter(user=self.ana).update(listed=False)
        self.assertEqual(self.client.get('/api/coach/favorites/').data['coaches'], [])
        self.assertEqual(self.names(favorites='1'), [])
        # Removing still works; saving an unlisted coach does not.
        self.assertEqual(self.client.delete(f'/api/coach/favorites/{self.ana.pk}/').status_code, 204)
        self.assertEqual(self.client.put(f'/api/coach/favorites/{self.hidden.pk}/').status_code, 404)

    def test_favorites_are_private_to_their_owner(self):
        self.client.put(f'/api/coach/favorites/{self.ana.pk}/')
        other = self.user('other@example.test', name='Other')
        self.as_user(other)
        self.assertEqual(self.client.get('/api/coach/favorites/').data['coaches'], [])
        self.assertFalse(next(c for c in self.client.get('/api/coach/directory/').data['coaches'] if c['name'] == 'Ana')['favorite'])
        # The coach sees nobody: nothing in his export, and no endpoint lists who saved him.
        self.assertNotIn('athlete@example.test', str(collect(self.ana)))
        self.assertEqual(self.client.get('/api/coach/favorites/').status_code, 200)
        self.assertEqual([f['coach_id'] for f in collect(self.athlete)['coaching']['favorite_coaches']], [str(self.ana.pk)])

    def test_limits_and_database_rules(self):
        self.as_user(self.ana)
        self.assertEqual(self.client.put(f'/api/coach/favorites/{self.ana.pk}/').status_code, 400)  # not yourself
        with self.assertRaises(IntegrityError), transaction.atomic():
            FavoriteCoach.objects.create(user=self.ana, coach=self.ana)
        FavoriteCoach.objects.create(user=self.athlete, coach=self.bojan)
        with self.assertRaises(IntegrityError), transaction.atomic():
            FavoriteCoach.objects.create(user=self.athlete, coach=self.bojan)
        self.as_user(self.athlete)
        extra = [self.coach(f'fav{i}@example.test', f'Fav {i}') for i in range(FavoriteCoach.MAX_PER_USER - 1)]
        FavoriteCoach.objects.bulk_create([FavoriteCoach(user=self.athlete, coach=c) for c in extra])
        self.assertEqual(self.client.put(f'/api/coach/favorites/{self.ana.pk}/').status_code, 400)
        self.assertEqual(self.client.get('/api/coach/favorites/', {'sort': 'bogus'}).status_code, 400)

    def test_deleting_an_account_removes_its_favorites(self):
        self.client.put(f'/api/coach/favorites/{self.ana.pk}/')
        self.athlete.delete()
        self.assertFalse(FavoriteCoach.objects.exists())


class AvailabilityTests(FilterTestCase):
    def save_profile(self, coach, **body):
        self.as_user(coach)
        response = self.client.put('/api/coach/profile/', body, format='json')
        self.as_user(self.athlete)
        return response

    def test_states_and_the_old_flag_stay_in_step(self):
        response = self.save_profile(self.ana, availability='limited', open_spots=2, availability_note='Od marta')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data['availability'], response.data['open_spots'], response.data['accepting_clients']), ('limited', 2, True))
        card = self.client.get(f'/api/coach/directory/{self.ana.pk}/').data['coach']
        self.assertEqual(card['availability'], {'status': 'limited', 'open_spots': 2, 'note': 'Od marta'})
        closed = self.save_profile(self.ana, availability='closed')
        self.assertEqual((closed.data['accepting_clients'], closed.data['open_spots']), (False, None))
        # An older app sends only the flag: "taking clients" reopens it.
        reopened = self.save_profile(self.ana, accepting_clients=True)
        self.assertEqual(reopened.data['availability'], 'open')
        waiting = self.save_profile(self.ana, availability='waitlist')
        self.assertEqual(self.save_profile(self.ana, accepting_clients=True).data['availability'], 'waitlist')
        self.assertTrue(waiting.data['accepting_clients'])

    def test_invalid_availability_is_refused(self):
        for body in ({'availability': 'maybe'}, {'availability': 'open', 'open_spots': 3}, {'availability': 'limited', 'open_spots': 0},
                     {'availability': 'limited', 'open_spots': 51}, {'availability_note': 'x' * 141}):
            with self.subTest(body=body):
                self.assertEqual(self.save_profile(self.ana, **body).status_code, 400)
        with self.assertRaises(IntegrityError), transaction.atomic():
            CoachProfile.objects.filter(user=self.ana).update(availability='closed', accepting_clients=True)
        with self.assertRaises(IntegrityError), transaction.atomic():
            CoachProfile.objects.filter(user=self.ana).update(availability='open', open_spots=3)

    def test_legacy_database_writer_can_toggle_during_rollout(self):
        self.save_profile(self.ana, availability='limited', open_spots=2)
        # The old deployed API writes only the legacy flag while migrations are already applied.
        CoachProfile.objects.filter(user=self.ana).update(accepting_clients=False)
        profile = CoachProfile.objects.get(user=self.ana)
        self.assertEqual((profile.availability, profile.open_spots), ('closed', None))
        CoachProfile.objects.filter(user=self.ana).update(accepting_clients=True)
        profile.refresh_from_db()
        self.assertEqual(profile.availability, 'open')

    def test_requests_follow_availability(self):
        self.save_profile(self.ana, availability='waitlist')
        self.assertEqual(self.ask(self.ana).status_code, 201)  # a waiting list still takes requests
        self.client.post(f"/api/coach/requests/{self.client.get('/api/coach/requests/mine/').data[0]['id']}/cancel/")
        self.save_profile(self.ana, availability='closed')
        self.assertEqual(self.ask(self.ana).status_code, 400)
        self.assertEqual(self.client.get(f'/api/coach/directory/{self.ana.pk}/').data['blocked'], 'not_accepting')

    def test_a_private_invitation_works_while_closed(self):
        """Closed to public requests does not block the coach's own QR / code invitation."""
        self.save_profile(self.ana, availability='closed')
        self.as_user(self.ana)
        invite = self.client.post('/api/coach/invitations/', {}, format='json')
        self.assertEqual(invite.status_code, 201, invite.data)
        self.as_user(self.athlete)
        joined = self.client.post('/api/coach/connect/', {'code': invite.data['code']}, format='json')
        self.assertIn(joined.status_code, (200, 201), joined.data)
        self.assertTrue(CoachConnection.objects.filter(coach=self.ana, client=self.athlete, ended_at__isnull=True).exists())
        self.assertTrue(CoachInvitation.objects.filter(coach=self.ana).exists())
