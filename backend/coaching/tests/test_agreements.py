from datetime import date

from django.utils import timezone

from accounts.export import collect
from coaching.agreements import boundary
from coaching.models import CoachConnection, CoachService
from coaching.tests.test_directory import DirectoryTestCase


class AgreementTests(DirectoryTestCase):
    def setUp(self):
        super().setUp()
        self.connection = CoachConnection.objects.create(coach=self.ana, client=self.athlete)
        self.url = f'/api/coach/connections/{self.connection.pk}/services/'
        self.service = CoachService.objects.create(
            coach=self.ana, name='Online coaching', category='online_coaching',
            billing_period='monthly', price_type='fixed', price='12000', currency='RSD',
        )
        self.group = CoachService.objects.create(
            coach=self.ana, name='Group session', category='group',
            billing_period='per_session', price_type='fixed', price='1100', currency='RSD',
        )

    def ask_service(self, service=None, **extra):
        self.as_user(self.athlete)
        result = self.client.post(self.url, {'service_id': str((service or self.service).pk), **extra}, format='json')
        self.assertEqual(result.status_code, 201, result.data)
        return result.data['id']

    def act_on(self, pk, action, **extra):
        return self.client.post(f'{self.url}{pk}/', {'action': action, **extra}, format='json')

    def agree(self, service=None, replacement=None, renew=True):
        pk = self.ask_service(service, **({'replaces': replacement} if replacement else {}))
        self.as_user(self.ana)
        result = self.act_on(pk, 'offer', price='12000', auto_renew=renew)
        self.assertEqual(result.status_code, 200, result.data)
        self.as_user(self.athlete)
        result = self.act_on(pk, 'accept', auto_renew=renew)
        self.assertEqual(result.status_code, 200, result.data)
        return pk, result.data

    def test_renewal_needs_two_explicit_agreements_and_can_be_disabled(self):
        pk = self.ask_service()
        self.assertEqual(self.act_on(pk, 'accept', auto_renew=True).status_code, 400)
        self.as_user(self.ana)
        self.assertEqual(self.act_on(pk, 'offer', price='12000', auto_renew=True).status_code, 200)
        self.assertEqual(self.act_on(pk, 'accept', auto_renew=True).status_code, 400)
        self.as_user(self.athlete)
        result = self.act_on(pk, 'accept', auto_renew=True)
        self.assertEqual(result.status_code, 200)
        self.assertTrue(result.data['auto_renew'])
        next_date = result.data['next_renewal']
        self.service.price = '15000'
        self.service.save()
        row = self.client.get(self.url).data['agreements'][0]
        self.assertEqual(row['price'], '12000.00')
        stopped = self.act_on(pk, 'stop_renewal')
        self.assertEqual(stopped.status_code, 200)
        self.assertFalse(stopped.data['auto_renew'])
        self.assertEqual(stopped.data['ends_on'], next_date)
        self.assertEqual(stopped.data['status'], 'active')

    def test_switch_does_not_end_collaboration_or_other_services(self):
        old, _ = self.agree()
        other, _ = self.agree(self.group, renew=False)
        new, _ = self.agree(self.group, replacement=old, renew=False)
        rows = {r['id']: r for r in self.client.get(self.url).data['agreements']}
        self.assertEqual(rows[old]['status'], 'ended')
        self.assertEqual(rows[other]['status'], 'active')
        self.assertEqual(rows[new]['status'], 'active')
        self.connection.refresh_from_db()
        self.assertIsNone(self.connection.ended_at)

    def test_nonparticipant_and_ended_connection_cannot_access(self):
        pk = self.ask_service()
        self.as_user(self.bojan)
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.act_on(pk, 'offer', price='12000').status_code, 404)
        self.connection.ended_at = timezone.now()
        self.connection.save()
        self.as_user(self.athlete)
        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_session_cannot_auto_renew(self):
        pk = self.ask_service(self.group)
        self.as_user(self.ana)
        self.assertEqual(self.act_on(pk, 'offer', price='1100', auto_renew=True).status_code, 400)

    def test_monthly_package_snapshot_never_renews(self):
        self.group.category = 'package'
        self.group.billing_period = 'monthly'
        self.group.sessions_count = 8
        self.group.save()
        pk = self.ask_service(self.group)
        self.group.delete()
        self.as_user(self.ana)
        self.assertEqual(self.act_on(pk, 'offer', price='8000', auto_renew=True).status_code, 400)
        offer = self.act_on(pk, 'offer', price='8000')
        self.assertEqual(offer.status_code, 200)
        self.assertEqual(offer.data['category'], 'package')
        self.assertEqual(offer.data['sessions_count'], 8)
        self.assertFalse(offer.data['can_renew'])
        self.as_user(self.athlete)
        self.assertEqual(self.act_on(pk, 'accept', auto_renew=True).status_code, 400)
        self.assertEqual(self.act_on(pk, 'accept').status_code, 200)

    def test_export_resolves_connection(self):
        pk, _ = self.agree()
        data = collect(self.ana)['coaching']
        row = next(a for a in data['service_agreements'] if str(a['id']) == pk)
        conn = next(c for c in data['connections'] if c['id'] == row['connection_id'])
        self.assertEqual(conn['client'], 'Marko')

    def test_monthly_anchor_survives_short_month(self):
        start = date(2027, 1, 31)
        self.assertEqual(boundary(start, 'monthly', date(2027, 2, 1)), date(2027, 2, 28))
        self.assertEqual(boundary(start, 'monthly', date(2027, 2, 28)), date(2027, 3, 31))
