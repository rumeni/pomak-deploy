import datetime

from django.db import IntegrityError, transaction
from django.test import override_settings
from django.utils import timezone

from coaching.models import CoachService
from coaching.tests.test_services import ServiceTestCase, service


class IntroOfferTests(ServiceTestCase):
    def today(self, days=0):
        return (timezone.localdate() + datetime.timedelta(days=days)).isoformat()

    def test_an_offer_with_or_without_a_last_day(self):
        added = self.add(intro_offer='  Prvi mesec −20%  ', intro_offer_until=self.today(30))
        self.assertEqual(added.status_code, 201, added.data)
        self.assertEqual((added.data['intro_offer'], added.data['intro_offer_until']), ('Prvi mesec −20%', datetime.date.fromisoformat(self.today(30))))
        self.assertTrue(added.data['intro_offer_active'])
        self.assertEqual(self.add(name='Drugi', intro_offer='Prva proba gratis').status_code, 201)

    def test_invalid_offers_are_refused(self):
        for extra in ({'intro_offer': 'x' * 61}, {'intro_offer_until': self.today(10)}, {'intro_offer': '', 'intro_offer_until': self.today(10)},
                      {'intro_offer': 'Popust', 'intro_offer_until': self.today(-1)}, {'intro_offer': 'Popust', 'intro_offer_until': self.today(400)}):
            with self.subTest(extra=extra):
                response = self.add(**extra)
                if extra.get('intro_offer') == '':
                    # No offer: the date is dropped instead.
                    self.assertEqual((response.status_code, response.data['intro_offer_until']), (201, None))
                else:
                    self.assertEqual(response.status_code, 400)

    def test_an_older_app_that_does_not_send_the_offer_keeps_it_when_editing(self):
        sid = self.add(intro_offer='Prvi mesec −20%').data['id']
        edited = self.client.put(f'/api/coach/services/{sid}/', service(price='2500'), format='json')
        self.assertEqual(edited.status_code, 200, edited.data)
        self.assertEqual(CoachService.objects.get(pk=sid).intro_offer, 'Prvi mesec −20%')
        cleared = self.client.put(f'/api/coach/services/{sid}/', service(intro_offer=''), format='json')
        self.assertEqual((cleared.data['intro_offer'], CoachService.objects.get(pk=sid).intro_offer), ('', ''))

    def test_an_offer_that_ran_out_does_not_block_other_edits(self):
        sid = self.add(intro_offer='Prvi mesec −20%', intro_offer_until=self.today(5)).data['id']
        CoachService.objects.filter(pk=sid).update(intro_offer_until=timezone.localdate() - datetime.timedelta(days=3))
        past = self.today(-3)
        hidden = self.client.put(f'/api/coach/services/{sid}/', service(visible=False, intro_offer='Prvi mesec −20%', intro_offer_until=past), format='json')
        self.assertEqual(hidden.status_code, 200, hidden.data)
        self.assertFalse(CoachService.objects.get(pk=sid).visible)
        # A different past date is still refused.
        moved = self.client.put(f'/api/coach/services/{sid}/', service(intro_offer='Prvi mesec −20%', intro_offer_until=self.today(-10)), format='json')
        self.assertEqual(moved.status_code, 400)

    def test_athletes_see_an_offer_only_while_it_runs(self):
        running = self.add(intro_offer='Prvi mesec −20%', intro_offer_until=self.today(0)).data['id']
        self.add(name='Paket', intro_offer='Stara ponuda')
        CoachService.objects.filter(name='Paket').update(intro_offer_until=timezone.localdate() - datetime.timedelta(days=1))
        self.as_user(self.athlete)
        page = self.client.get(f'/api/coach/directory/{self.ana.pk}/').data
        offers = {s['name']: (s['intro_offer'], s['intro_offer_until']) for s in page['services']}
        self.assertEqual(offers['Personalni trening'][0], 'Prvi mesec −20%')
        self.assertEqual(offers['Paket'], ('', None))
        self.assertTrue(page['coach']['pricing']['intro_offer'])
        self.assertNotIn('intro_offer_active', page['services'][0])
        # The coach still sees the expired one, to renew it.
        self.as_user(self.ana)
        mine = {s['name']: s for s in self.client.get('/api/coach/services/').data}
        self.assertEqual((mine['Paket']['intro_offer'], mine['Paket']['intro_offer_active']), ('Stara ponuda', False))
        CoachService.objects.filter(pk=running).update(intro_offer='', intro_offer_until=None)
        self.as_user(self.athlete)
        self.assertFalse(self.client.get(f'/api/coach/directory/{self.ana.pk}/').data['coach']['pricing']['intro_offer'])

    def test_the_database_keeps_a_date_only_with_an_offer(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            CoachService.objects.create(coach=self.ana, category='individual', name='X', price_type='fixed', price=1000,
                                        billing_period='per_session', intro_offer='', intro_offer_until=timezone.localdate())


@override_settings(PUBLIC_WEB_URL='https://pomak.example')
class QrShareTests(ServiceTestCase):
    def test_a_poster_code_counts_as_qr_and_a_link_as_link(self):
        self.client.force_authenticate(None)
        qr = self.client.get(f'/api/public/coaches/{self.ana.pk}/share/', {'src': 'qr'}).content.decode()
        self.assertIn(f'content="0;url=https://pomak.example/treneri/{self.ana.pk}?src=qr"', qr)
        other = self.client.get(f'/api/public/coaches/{self.ana.pk}/share/', {'src': '"><script>'}).content.decode()
        self.assertIn(f'content="0;url=https://pomak.example/treneri/{self.ana.pk}?src=link"', other)
        self.assertNotIn('<script>', other)


class MarketingSourceTests(ServiceTestCase):
    def test_the_pictures_use_the_public_profile_without_counting_a_visit(self):
        from coaching.models import CoachStat
        self.ana.profile.display_name = ''
        self.ana.profile.save()
        self.client.force_authenticate(None)
        response = self.client.get(f'/api/public/coaches/{self.ana.pk}/', {'src': 'preview'})
        self.assertEqual(response.data['coach']['name'], 'Trener')  # never the start of the email
        self.assertFalse(CoachStat.objects.filter(coach=self.ana).exists())
        self.client.get(f'/api/public/coaches/{self.ana.pk}/')
        self.assertTrue(CoachStat.objects.filter(coach=self.ana, kind='view').exists())
