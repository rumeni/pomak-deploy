from unittest import mock

from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.export import collect
from accounts.models import User
from coaching.models import CoachConnection, CoachInvitation, CoachProfile, ConnectionRequest


class DirectoryTestCase(APITestCase):
    def user(self, email, *, coach=False, name=''):
        user = User.objects.create_user(email, 'a-strong-secret')
        user.profile.is_coach = coach
        user.profile.display_name = name
        user.profile.save()
        return user

    def coach(self, email, name, *, listed=True, accepting=True, city='Novi Sad', mode='in_person', specialties=('strength',)):
        user = self.user(email, coach=True, name=name)
        CoachProfile.objects.create(
            user=user, years_experience=5, specialties=list(specialties), work_mode=mode, city=city,
            gym_name='Teretana Pomak', address='Bulevar 1', bio='Snaga.', completed_at=timezone.now(),
            listed=listed, accepting_clients=accepting, availability='open' if accepting else 'closed',
        )
        return user

    def setUp(self):
        self.ana = self.coach('ana@example.test', 'Ana')
        self.bojan = self.coach('bojan@example.test', 'Bojan', city='Beograd', mode='online', specialties=('weight_loss',))
        self.full = self.coach('full@example.test', 'Ceca', accepting=False)
        self.hidden = self.coach('hidden@example.test', 'Hidden', listed=False)
        self.athlete = self.user('athlete@example.test', name='Marko')
        self.as_user(self.athlete)

    def as_user(self, user):
        self.client.force_authenticate(user=user)

    def ask(self, coach, **extra):
        return self.client.post('/api/coach/requests/', {'coach_id': str(coach.pk), 'message': 'Želim da ojačam.', **extra}, format='json')


class DirectoryListTests(DirectoryTestCase):
    def test_only_listed_coaches_taking_clients_first_without_address_or_email(self):
        data = self.client.get('/api/coach/directory/').data
        self.assertEqual([c['name'] for c in data['coaches']], ['Ana', 'Bojan', 'Ceca'])
        self.assertEqual([c['accepting_clients'] for c in data['coaches']], [True, True, False])
        for card in data['coaches']:
            self.assertNotIn('address', card)
            self.assertNotIn('email', card)
        self.assertEqual(data['cities'], ['Beograd', 'Novi Sad'])

    def test_filters(self):
        names = lambda **q: [c['name'] for c in self.client.get('/api/coach/directory/', q).data['coaches']]
        self.assertEqual(names(city='beograd'), ['Bojan'])
        self.assertEqual(names(mode='online'), ['Bojan'])
        self.assertEqual(names(mode='in_person'), ['Ana', 'Ceca'])
        self.assertEqual(names(specialty='weight_loss'), ['Bojan'])
        self.assertEqual(names(q='an'), ['Ana', 'Bojan'])

    def test_conditioning_and_pilates_are_independent_specialty_filters(self):
        self.coach('conditioning@example.test', 'Kondicija', specialties=('conditioning',))
        self.coach('pilates@example.test', 'Pilates', specialties=('pilates',))
        self.coach('hidden-pilates@example.test', 'Hidden Pilates', listed=False, specialties=('pilates',))
        for specialty, expected in [('conditioning', 'Kondicija'), ('pilates', 'Pilates')]:
            data = self.client.get('/api/coach/directory/', {'specialty': specialty}).data
            self.assertIn(specialty, data['specialties'])
            self.assertEqual([c['name'] for c in data['coaches']], [expected])
            self.assertEqual(data['coaches'][0]['specialties'], [specialty])

    def test_nearby_filters_before_limit_and_orders_by_distance(self):
        CoachProfile.objects.filter(user=self.ana).update(public_latitude=45.255, public_longitude=19.845)
        CoachProfile.objects.filter(user=self.full).update(public_latitude=45.270, public_longitude=19.845)
        CoachProfile.objects.filter(user__in=[self.bojan, self.hidden]).update(public_latitude=45.255, public_longitude=19.845)
        url = '/api/coach/directory/'
        query = {'lat': 45.255, 'lon': 19.845, 'radius_km': 5}
        response = self.client.get(url, query)
        self.assertEqual(response.status_code, 200, response.data)
        rows = response.data['coaches']
        self.assertEqual([c['name'] for c in rows], ['Ana', 'Ceca'])
        self.assertEqual(rows[0]['distance_km'], 0)
        self.assertAlmostEqual(rows[1]['distance_km'], 1.67, places=1)
        self.assertEqual(rows[0]['location'], {'lat': 45.255, 'lon': 19.845})
        self.assertNotIn('address', rows[0])
        self.assertEqual([c['name'] for c in self.client.get(url, {**query, 'radius_km': 1}).data['coaches']], ['Ana'])
        self.assertEqual(self.client.get(url, {**query, 'city': 'Beograd'}).data['coaches'], [])
        self.assertIsNone(self.client.get(f'/api/coach/directory/{self.bojan.pk}/').data['coach']['location'])

    def test_nearest_coach_is_selected_before_result_cap(self):
        CoachProfile.objects.filter(user=self.ana).update(public_latitude=45.270, public_longitude=19.845)
        CoachProfile.objects.filter(user=self.full).update(public_latitude=45.255, public_longitude=19.845)
        with mock.patch('coaching.directory.MAX_LISTED', 1):
            response = self.client.get('/api/coach/directory/', {'lat': 45.255, 'lon': 19.845, 'radius_km': 5})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['name'] for row in response.data['coaches']], ['Ceca'])

    def test_invalid_nearby_queries(self):
        for query in ({'lat': 'nan', 'lon': 20}, {'lat': 91, 'lon': 20},
                      {'lat': 45}, {'radius_km': 5}, {'lat': 45, 'lon': 181},
                      {'lat': 45, 'lon': 20, 'radius_km': 2}):
            with self.subTest(query=query):
                self.assertEqual(self.client.get('/api/coach/directory/', query).status_code, 400)

    def test_public_pin_is_optional_rounded_and_removable(self):
        self.as_user(self.ana)
        url = '/api/coach/profile/'
        self.assertEqual(self.client.put(url, {'public_latitude': 45}, format='json').status_code, 400)
        self.assertEqual(self.client.put(url, {'public_latitude': 95, 'public_longitude': 20}, format='json').status_code, 400)
        result = self.client.put(url, {'public_latitude': 45.25542, 'public_longitude': 19.84528}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['public_latitude'], 45.255)
        self.assertEqual(result.data['public_longitude'], 19.845)
        self.as_user(self.athlete)
        card = self.client.get(f'/api/coach/directory/{self.ana.pk}/').data['coach']
        self.assertEqual(card['location'], {'lat': 45.255, 'lon': 19.845})
        self.assertNotIn('address', card)
        self.as_user(self.ana)
        result = self.client.put(url, {'work_mode': 'online'}, format='json')
        self.assertIsNone(result.data['public_latitude'])
        self.assertIsNone(result.data['public_longitude'])
        self.assertEqual(self.client.put(url, {'public_latitude': 45, 'public_longitude': 20}, format='json').status_code, 400)

    def test_a_coach_who_did_not_finish_the_profile_is_not_listed(self):
        CoachProfile.objects.filter(user=self.ana).update(completed_at=None)
        self.assertNotIn('Ana', [c['name'] for c in self.client.get('/api/coach/directory/').data['coaches']])
        self.assertEqual(self.client.get(f'/api/coach/directory/{self.hidden.pk}/').status_code, 404)

    def test_a_coach_card_says_what_the_athlete_can_do(self):
        card = self.client.get(f'/api/coach/directory/{self.ana.pk}/').data
        self.assertIsNone(card['blocked'])
        self.assertIsNone(card['request'])
        self.assertEqual(self.client.get(f'/api/coach/directory/{self.full.pk}/').data['blocked'], 'not_accepting')

    def test_a_coach_lists_and_hides_himself_in_the_profile(self):
        self.as_user(self.hidden)
        response = self.client.put('/api/coach/profile/', {'listed': True, 'accepting_clients': False}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data['listed'], response.data['accepting_clients']), (True, False))
        self.as_user(self.athlete)
        self.assertIn('Hidden', [c['name'] for c in self.client.get('/api/coach/directory/').data['coaches']])


class RequestTests(DirectoryTestCase):
    def test_request_accept_starts_the_collaboration_with_the_chosen_consents(self):
        response = self.ask(self.ana, share_measurements=True)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['status'], 'pending')
        request_id = response.data['id']

        self.as_user(self.ana)
        inbox = self.client.get('/api/coach/requests/').data
        self.assertEqual([(r['client']['name'], r['message']) for r in inbox['results']], [('Marko', 'Želim da ojačam.')])
        self.assertEqual((inbox['count'], inbox['next']), (1, None))
        self.assertEqual(self.client.get('/api/coach/dashboard/').data['connection_requests'], 1)
        accepted = self.client.post(f'/api/coach/requests/{request_id}/accept/')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        connection = CoachConnection.objects.get(coach=self.ana, client=self.athlete, ended_at__isnull=True)
        self.assertTrue(connection.share_measurements)
        self.assertFalse(connection.share_nutrition)
        self.assertEqual(self.client.get('/api/coach/requests/').data['results'], [])

        self.as_user(self.athlete)
        self.assertEqual(self.client.get('/api/coach/dashboard/').data['connection']['coach']['name'], 'Ana')
        self.assertEqual([r['status'] for r in self.client.get('/api/coach/requests/mine/').data], ['accepted'])
        self.assertEqual(self.client.get(f'/api/coach/directory/{self.ana.pk}/').data['blocked'], 'connected')
        self.assertEqual(self.client.get(f'/api/coach/directory/{self.bojan.pk}/').data['blocked'], 'has_coach')

    def test_decline_tells_the_athlete_and_lets_him_ask_another(self):
        request_id = self.ask(self.ana).data['id']
        self.as_user(self.ana)
        self.assertEqual(self.client.post(f'/api/coach/requests/{request_id}/decline/').status_code, 200)
        self.assertFalse(CoachConnection.objects.filter(client=self.athlete).exists())
        self.as_user(self.athlete)
        self.assertEqual([r['status'] for r in self.client.get('/api/coach/requests/mine/').data], ['declined'])
        self.assertEqual(self.ask(self.bojan).status_code, 201)

    def test_one_waiting_request_at_a_time_and_a_repeat_is_harmless(self):
        first = self.ask(self.ana)
        self.assertEqual(self.ask(self.ana).status_code, 200)  # a retried send
        self.assertEqual(ConnectionRequest.objects.filter(client=self.athlete).count(), 1)
        self.assertEqual(self.ask(self.bojan).status_code, 400)
        self.assertEqual(self.client.get(f'/api/coach/directory/{self.bojan.pk}/').data['blocked'], 'pending_elsewhere')
        self.assertEqual(self.client.post(f"/api/coach/requests/{first.data['id']}/cancel/").status_code, 200)
        self.assertEqual(self.ask(self.bojan).status_code, 201)

    def test_refused_cases(self):
        self.assertEqual(self.ask(self.full).status_code, 400)  # not taking clients
        self.assertEqual(self.ask(self.hidden).status_code, 400)  # not listed
        CoachConnection.objects.create(coach=self.bojan, client=self.athlete)
        self.assertEqual(self.ask(self.ana).status_code, 400)  # already has a coach
        self.as_user(self.bojan)
        self.assertEqual(self.ask(self.ana).status_code, 403)  # a coach is never a client

    def test_daily_limit(self):
        for coach in (self.ana, self.bojan):
            request_id = self.ask(coach).data['id']
            self.client.post(f'/api/coach/requests/{request_id}/cancel/')
        others = [self.coach(f'c{i}@example.test', f'C{i}') for i in range(4)]
        for coach in others[:3]:
            request_id = self.ask(coach).data['id']
            self.client.post(f'/api/coach/requests/{request_id}/cancel/')
        self.assertEqual(self.ask(others[3]).status_code, 400)

    def test_only_the_addressed_coach_answers_and_only_once(self):
        request_id = self.ask(self.ana).data['id']
        self.as_user(self.bojan)
        self.assertEqual(self.client.post(f'/api/coach/requests/{request_id}/accept/').status_code, 404)
        self.as_user(self.athlete)
        self.assertEqual(self.client.post(f'/api/coach/requests/{request_id}/accept/').status_code, 403)
        self.as_user(self.ana)
        self.assertEqual(self.client.post(f'/api/coach/requests/{request_id}/accept/').status_code, 200)
        self.assertEqual(self.client.post(f'/api/coach/requests/{request_id}/decline/').status_code, 404)

    def test_connecting_with_a_code_meanwhile_voids_the_request(self):
        request_id = self.ask(self.ana).data['id']
        invite = CoachInvitation.objects.create(coach=self.bojan)
        connected = self.client.post('/api/coach/connect/', {'code': invite.plain_code}, format='json')
        self.assertEqual(connected.status_code, 201, connected.data)
        self.assertEqual(ConnectionRequest.objects.get(pk=request_id).status, 'cancelled')
        self.as_user(self.ana)
        self.assertEqual(self.client.post(f'/api/coach/requests/{request_id}/accept/').status_code, 404)

    def test_accepting_after_the_athlete_got_a_coach_another_way_is_refused(self):
        request_id = self.ask(self.ana).data['id']
        CoachConnection.objects.create(coach=self.bojan, client=self.athlete)
        self.as_user(self.ana)
        response = self.client.post(f'/api/coach/requests/{request_id}/accept/')
        self.assertEqual(response.status_code, 409)
        self.assertEqual(ConnectionRequest.objects.get(pk=request_id).status, 'cancelled')
        self.assertFalse(CoachConnection.objects.filter(coach=self.ana).exists())

    def test_export_has_the_requests(self):
        self.ask(self.ana)
        self.assertEqual([(r['role'], r['status']) for r in collect(self.athlete)['coaching']['connection_requests']], [('client', 'pending')])
        self.assertEqual([r['role'] for r in collect(self.ana)['coaching']['connection_requests']], ['coach'])


class ScaleTests(DirectoryTestCase):
    def test_coaches_taking_clients_are_never_cut_off_by_the_limit(self):
        # Many full coaches whose names sort first, and one coach taking clients: with a limit of 3
        # the one taking clients must still be in the list.
        for i in range(4):
            self.coach(f'aa{i}@example.test', f'Aaa {i}', accepting=False)
        # Added last: in insertion (or name) order it would fall outside the first three.
        self.coach('zoran@example.test', 'Zoran')
        with mock.patch('coaching.directory.MAX_LISTED', 3):
            names = [c['name'] for c in self.client.get('/api/coach/directory/').data['coaches']]
        self.assertEqual(names, ['Ana', 'Bojan', 'Zoran'])

    def test_every_waiting_request_can_be_reached_page_by_page(self):
        athletes = [self.user(f'a{i}@example.test', name=f'A{i:02d}') for i in range(35)]
        for athlete in athletes:
            ConnectionRequest.objects.create(coach=self.ana, client=athlete)
        self.as_user(self.ana)
        first = self.client.get('/api/coach/requests/').data
        self.assertEqual((len(first['results']), first['count']), (30, 35))
        second = self.client.get('/api/coach/requests/', {'after': first['next']}).data
        self.assertEqual((len(second['results']), second['next']), (5, None))
        seen = [r['client']['name'] for r in first['results'] + second['results']]
        self.assertEqual(seen, [f'A{i:02d}' for i in range(35)])
        self.assertEqual(self.client.get('/api/coach/requests/', {'after': 'not-an-id'}).status_code, 400)

    def test_answering_the_last_request_of_a_page_does_not_restart_the_list(self):
        athletes = [self.user(f'b{i}@example.test', name=f'B{i:02d}') for i in range(32)]
        for athlete in athletes:
            ConnectionRequest.objects.create(coach=self.ana, client=athlete)
        self.as_user(self.ana)
        first = self.client.get('/api/coach/requests/').data
        # The coach answers the last request of the first page before asking for the next one.
        self.assertEqual(self.client.post(f"/api/coach/requests/{first['next']}/decline/").status_code, 200)
        second = self.client.get('/api/coach/requests/', {'after': first['next']}).data
        self.assertEqual([r['client']['name'] for r in second['results']], ['B30', 'B31'])
        # A cursor that is not one of this coach's requests is refused, not page one again.
        self.as_user(self.bojan)
        self.assertEqual(self.client.get('/api/coach/requests/', {'after': first['next']}).status_code, 400)
