import uuid

from django.db import connection
from django.test.utils import CaptureQueriesContext

from accounts.export import collect
from accounts.models import User
from coaching.models import CoachService
from coaching.tests.test_directory import DirectoryTestCase


def service(**extra):
    return {
        'category': 'individual', 'name': 'Personalni trening', 'description': 'Rad jedan na jedan.',
        'price_type': 'fixed', 'price': '2000', 'currency': 'RSD', 'billing_period': 'per_session',
        'duration_minutes': 60, **extra,
    }


class ServiceTestCase(DirectoryTestCase):
    def setUp(self):
        super().setUp()
        self.as_user(self.ana)

    def add(self, **extra):
        return self.client.post('/api/coach/services/', service(**extra), format='json')


class PriceListTests(ServiceTestCase):
    def test_add_edit_hide_delete_and_order(self):
        first = self.add()
        self.assertEqual(first.status_code, 201, first.data)
        package = self.add(category='package', name='10 treninga', price='15000', billing_period='per_package', sessions_count=10)
        self.assertEqual(package.status_code, 201, package.data)
        self.assertEqual([s['position'] for s in self.client.get('/api/coach/services/').data], [0, 1])

        edited = self.client.put(f"/api/coach/services/{first.data['id']}/", service(price='2500', visible=False), format='json')
        self.assertEqual(edited.status_code, 200, edited.data)
        self.assertEqual((edited.data['price'], edited.data['visible'], edited.data['position']), ('2500.00', False, 0))

        ordered = self.client.put('/api/coach/services/order/', {'ids': [package.data['id'], first.data['id']]}, format='json')
        self.assertEqual([s['name'] for s in ordered.data], ['10 treninga', 'Personalni trening'])

        self.assertEqual(self.client.delete(f"/api/coach/services/{first.data['id']}/").status_code, 204)
        self.assertEqual([s['name'] for s in self.client.get('/api/coach/services/').data], ['10 treninga'])

    def test_price_rules(self):
        # On request: no amount, even if one is sent.
        on_request = self.add(price_type='on_request', price='999')
        self.assertEqual(on_request.status_code, 201, on_request.data)
        self.assertIsNone(on_request.data['price'])
        self.assertEqual(self.add(price=None).status_code, 400)  # exact price without an amount
        self.assertEqual(self.add(price='0').status_code, 400)
        self.assertEqual(self.add(price='-5').status_code, 400)
        self.assertEqual(self.add(price='10000001').status_code, 400)
        # A package needs at least two sessions; per-package billing needs a count too.
        self.assertEqual(self.add(category='package', billing_period='per_package').status_code, 400)
        self.assertEqual(self.add(category='package', billing_period='per_package', sessions_count=1).status_code, 400)
        self.assertEqual(self.add(category='combo', billing_period='per_package').status_code, 400)
        self.assertEqual(self.add(currency='USD').status_code, 400)
        self.assertEqual(self.add(name='   ').status_code, 400)
        # EUR and "from" are fine.
        euro = self.add(category='online_coaching', price_type='from', price='49.90', currency='EUR', billing_period='monthly', duration_minutes=None)
        self.assertEqual(euro.status_code, 201, euro.data)
        self.assertEqual((euro.data['price'], euro.data['currency']), ('49.90', 'EUR'))

    def test_limit_and_a_repeated_send(self):
        service_id = str(uuid.uuid4())
        self.assertEqual(self.add(id=service_id).status_code, 201)
        self.assertEqual(self.add(id=service_id).status_code, 200)  # lost response, sent again
        self.assertEqual(CoachService.objects.filter(coach=self.ana).count(), 1)
        for i in range(CoachService.MAX_PER_COACH - 1):
            CoachService.objects.create(coach=self.ana, category='custom', name=f'S{i}', price=100, billing_period='one_time', position=i + 1)
        self.assertEqual(self.add().status_code, 400)

    def test_only_the_coach_changes_his_own_list(self):
        service_id = self.add().data['id']
        self.as_user(self.bojan)
        self.assertEqual(self.client.put(f'/api/coach/services/{service_id}/', service(), format='json').status_code, 404)
        self.assertEqual(self.client.delete(f'/api/coach/services/{service_id}/').status_code, 404)
        self.assertEqual(self.client.put('/api/coach/services/order/', {'ids': [service_id]}, format='json').status_code, 400)
        # Taking another coach's ID is refused, not an overwrite.
        self.assertEqual(self.add(id=service_id).status_code, 400)
        self.as_user(self.athlete)
        self.assertEqual(self.add().status_code, 403)
        self.assertEqual(self.client.get('/api/coach/services/').status_code, 403)

    def test_an_order_that_does_not_name_every_service_is_refused(self):
        a, b = self.add().data['id'], self.add(name='Drugi').data['id']
        self.assertEqual(self.client.put('/api/coach/services/order/', {'ids': [a]}, format='json').status_code, 400)
        self.assertEqual(self.client.put('/api/coach/services/order/', {'ids': [a, a]}, format='json').status_code, 400)
        self.assertEqual(self.client.put('/api/coach/services/order/', {'ids': [b, a]}, format='json').status_code, 200)

    def test_export(self):
        self.add(visible=False)
        self.assertEqual([(s['name'], s['visible']) for s in collect(self.ana)['coaching']['coach_services']], [('Personalni trening', False)])


class PublicPriceTests(ServiceTestCase):
    def card(self, coach):
        self.as_user(self.athlete)
        return next(c for c in self.client.get('/api/coach/directory/').data['coaches'] if c['id'] == str(coach.pk))

    def test_profile_shows_visible_services_in_order_only(self):
        self.add(name='Skriveno', visible=False)
        self.add(name='Prvi')
        self.add(category='package', name='Paket', price='15000', billing_period='per_package', sessions_count=10)
        self.as_user(self.athlete)
        page = self.client.get(f'/api/coach/directory/{self.ana.pk}/').data
        self.assertEqual([s['name'] for s in page['services']], ['Prvi', 'Paket'])
        self.assertNotIn('visible', page['services'][0])

    def test_card_starting_price_with_its_unit(self):
        self.assertIsNone(self.card(self.ana)['pricing'])  # no price list yet
        self.as_user(self.ana)
        self.add(category='online_coaching', price='5000', billing_period='monthly', duration_minutes=None)
        self.add(price='2000', free_consultation=True)
        self.add(category='package', price='15000', billing_period='per_package', sessions_count=10)
        pricing = self.card(self.ana)['pricing']
        self.assertEqual(pricing['starting'], {'amount': '2000.00', 'currency': 'RSD', 'billing_period': 'per_session', 'sessions_count': None, 'from': True})
        self.assertTrue(pricing['free_consultation'])
        self.assertEqual(pricing['services'], 3)

    def test_currencies_are_never_compared(self):
        # 20 EUR is not "cheaper" than 1,500 RSD: RSD prices are compared among themselves first.
        self.add(price='20', currency='EUR')
        self.add(price='1500')
        self.assertEqual(self.card(self.ana)['pricing']['starting']['currency'], 'RSD')
        CoachService.objects.filter(coach=self.ana, currency='RSD').delete()
        starting = self.card(self.ana)['pricing']['starting']
        self.assertEqual((starting['amount'], starting['currency'], starting['from']), ('20.00', 'EUR', False))

    def test_only_on_request_and_hidden_prices(self):
        self.add(price_type='on_request', price=None)
        self.add(price='100', visible=False)  # hidden: never shown, not even as a starting price
        pricing = self.card(self.ana)['pricing']
        self.assertEqual((pricing['starting'], pricing['on_request'], pricing['services']), (None, True, 1))

    def test_starting_price_on_its_own_is_exact(self):
        self.add(price='2000')
        self.assertFalse(self.card(self.ana)['pricing']['starting']['from'])
        CoachService.objects.filter(coach=self.ana).update(price_type='from')
        self.assertTrue(self.card(self.ana)['pricing']['starting']['from'])

    def test_the_directory_does_not_query_prices_per_coach(self):
        for i in range(5):
            self.coach(f'more{i}@example.test', f'More {i}')
        self.as_user(self.athlete)
        with CaptureQueriesContext(connection) as without_prices:
            self.client.get('/api/coach/directory/')
        for user in User.objects.filter(coach_profile__listed=True):
            CoachService.objects.create(coach=user, category='individual', name='T', price=1000, billing_period='per_session')
        with CaptureQueriesContext(connection) as with_prices:
            data = self.client.get('/api/coach/directory/').data
        self.assertTrue(all(c['pricing'] for c in data['coaches']))
        # The same coaches, now each with a price list: not a single query more (one prefetch).
        self.assertEqual(len(with_prices.captured_queries), len(without_prices.captured_queries))
