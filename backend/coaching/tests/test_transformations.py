import uuid
import datetime
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone

from accounts.export import collect
from coaching.models import CoachConnection, CoachProfile, CoachService, ServiceAgreement, Transformation
from nutrition.models import NutritionTarget
from coaching.tests.test_directory import DirectoryTestCase
from progress.models import Measurement, ProgressPhoto

TODAY = timezone.localdate()


def days_ago(n):
    return TODAY - datetime.timedelta(days=n)


class TransformationTestCase(DirectoryTestCase):
    def setUp(self):
        super().setUp()
        self.connection = CoachConnection.objects.create(coach=self.ana, client=self.athlete)
        CoachConnection.objects.filter(pk=self.connection.pk).update(created_at=timezone.now() - datetime.timedelta(days=60))
        for days, value in ((70, '92.0'), (58, '91.5'), (30, '88.0'), (2, '85.4')):
            Measurement.objects.create(user=self.athlete, kind='weight', value=Decimal(value), measured_on=days_ago(days))
        self.before = ProgressPhoto.objects.create(user=self.athlete, taken_on=days_ago(58), data=b'\xff\xd8before', width=1, height=1)
        self.after = ProgressPhoto.objects.create(user=self.athlete, taken_on=days_ago(2), data=b'\xff\xd8after', width=1, height=1)
        self.as_user(self.athlete)

    def share(self, **extra):
        return self.client.put('/api/coach/transformation/', {'coach': str(self.ana.pk), 'kind': 'weight', **extra}, format='json')

    def feature(self, item_id, on=True):
        self.as_user(self.ana)
        response = self.client.patch(f'/api/coach/transformations/{item_id}/', {'featured': on}, format='json')
        self.as_user(self.athlete)
        return response


class ClientConsentTests(TransformationTestCase):
    def test_the_numbers_come_from_the_clients_own_measurements(self):
        preview = self.client.get('/api/coach/transformation/', {'coach': str(self.ana.pk)}).data
        self.assertTrue(preview['eligible'])
        # Started 60 days ago: the last measurement before (92.0 kg, 70 days ago) to the latest.
        self.assertEqual([(o['kind'], o['start_value'], o['end_value'], o['change']) for o in preview['options']], [('weight', '92.00', '85.40', '-6.6')])
        response = self.share(start_value='50', end_value='40')  # whatever the app sends is ignored
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual((response.data['start_value'], response.data['end_value'], response.data['weeks']), ('92.00', '85.40', 10))

    def test_only_after_14_days_of_working_together(self):
        CoachConnection.objects.filter(pk=self.connection.pk).update(created_at=timezone.now() - datetime.timedelta(days=5))
        self.assertFalse(self.client.get('/api/coach/transformation/', {'coach': str(self.ana.pk)}).data['eligible'])
        self.assertEqual(self.share().status_code, 403)
        # A coach the athlete never worked with, an unlisted one, or nonsense.
        self.assertEqual(self.client.put('/api/coach/transformation/', {'coach': str(self.bojan.pk), 'kind': 'weight'}, format='json').status_code, 403)
        self.assertEqual(self.client.put('/api/coach/transformation/', {'coach': str(self.hidden.pk), 'kind': 'weight'}, format='json').status_code, 404)
        self.assertEqual(self.client.get('/api/coach/transformation/', {'coach': 'nope'}).status_code, 404)

    def test_old_pictures_stay_choosable_as_before_pictures(self):
        ProgressPhoto.objects.bulk_create([ProgressPhoto(user=self.athlete, taken_on=days_ago(1), data=b'x', width=1, height=1) for _ in range(70)])
        ids = [p['id'] for p in self.client.get('/api/coach/transformation/', {'coach': str(self.ana.pk)}).data['photos']]
        self.assertEqual(len(ids), 72)
        self.assertIn(str(self.before.pk), ids)

    def test_needs_two_measurements_two_weeks_apart(self):
        response = self.share(kind='waist')
        self.assertEqual(response.status_code, 400)

    def test_pictures_are_the_clients_own_both_or_neither_and_in_order(self):
        other = ProgressPhoto.objects.create(user=self.bojan, taken_on=days_ago(1), data=b'x', width=1, height=1)
        for extra in ({'before_photo': str(self.before.pk)}, {'before_photo': str(self.after.pk), 'after_photo': str(self.before.pk)},
                      {'before_photo': str(self.before.pk), 'after_photo': str(other.pk)}):
            with self.subTest(extra=extra):
                self.assertEqual(self.share(**extra).status_code, 400)
        self.assertEqual(self.share(before_photo=str(self.before.pk), after_photo=str(self.after.pk)).status_code, 201)

    def test_change_and_withdraw_at_any_time(self):
        self.share()
        self.assertEqual(self.share(show_name=True).status_code, 200)
        self.assertEqual(Transformation.objects.get().show_name, True)
        self.connection.ended_at = timezone.now()
        self.connection.save()
        self.assertEqual(self.client.delete(f'/api/coach/transformation/?coach={self.ana.pk}').status_code, 204)
        self.assertFalse(Transformation.objects.exists())


class WithdrawAlwaysTests(TransformationTestCase):
    def test_after_the_coach_leaves_the_directory_the_consent_can_still_be_seen_and_withdrawn(self):
        self.share()
        CoachProfile.objects.filter(user=self.ana).update(listed=False)
        page = self.client.get('/api/coach/transformation/', {'coach': str(self.ana.pk)}).data
        self.assertEqual((page['eligible'], page['consent']['change']), (False, '-6.6'))
        self.assertEqual(self.share(show_name=True).status_code, 404)  # no new sharing
        self.assertEqual(self.client.delete(f'/api/coach/transformation/?coach={self.ana.pk}').status_code, 204)
        self.assertFalse(Transformation.objects.exists())

    def test_a_coach_never_worked_with_is_not_found(self):
        self.assertEqual(self.client.get('/api/coach/transformation/', {'coach': str(self.full.pk)}).status_code, 404)

    def test_the_version_changes_with_the_result(self):
        first = self.share().data['version']
        Transformation.objects.update(updated_at=timezone.now() - datetime.timedelta(minutes=5))
        older = Transformation.objects.get().updated_at
        second = self.share(show_name=True).data['version']
        self.assertGreater(second, int(older.timestamp()))
        self.assertIsInstance(first, int)


class ProfileResultsTests(TransformationTestCase):
    def setUp(self):
        super().setUp()
        self.item = self.share(show_name=True, before_photo=str(self.before.pk), after_photo=str(self.after.pk)).data
        self.other_athlete = self.user('treci@example.test', name='Treći')

    def profile(self, anonymous=False):
        if anonymous:
            self.client.force_authenticate(None)
            return self.client.get(f'/api/public/coaches/{self.ana.pk}/').data['results']
        self.as_user(self.other_athlete)
        return self.client.get(f'/api/coach/directory/{self.ana.pk}/').data['results']

    def test_only_featured_results_show_and_pictures_only_for_signed_in_users(self):
        self.assertEqual(self.profile()['items'], [])  # the coach has not chosen it yet
        self.assertEqual(self.feature(self.item['id']).status_code, 200)
        signed_in = self.profile()['items'][0]
        self.assertEqual((signed_in['change'], signed_in['name'], signed_in['photos']), ('-6.6', 'Marko', True))
        anonymous = self.profile(anonymous=True)['items'][0]
        self.assertEqual((anonymous['change'], anonymous['photos']), ('-6.6', False))
        # Only the change: never the client's actual weight, to anyone looking at the profile.
        for shown in (signed_in, anonymous):
            self.assertNotIn('start_value', shown)
            self.assertNotIn('end_value', shown)

    def test_the_picture_endpoint_follows_the_same_rules(self):
        url = f"/api/coach/transformations/{self.item['id']}/photo/before/"
        self.as_user(self.other_athlete)
        self.assertEqual(self.client.get(url).status_code, 404)  # not featured yet
        self.feature(self.item['id'])
        self.as_user(self.other_athlete)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(url).status_code, 401)
        self.as_user(self.athlete)
        self.client.delete(f'/api/coach/transformation/?coach={self.ana.pk}')
        self.as_user(self.other_athlete)
        self.assertEqual(self.client.get(url).status_code, 404)  # withdrawn: gone at once

    def test_no_name_without_consent_and_never_an_email(self):
        self.share(show_name=False, before_photo=str(self.before.pk), after_photo=str(self.after.pk))
        self.feature(self.item['id'])
        self.assertIsNone(self.profile()['items'][0]['name'])
        self.athlete.profile.display_name = ''
        self.athlete.profile.save()
        self.share(show_name=True)
        self.assertIsNone(self.profile(anonymous=True)['items'][0]['name'])

    def test_a_deleted_picture_takes_the_pictures_off(self):
        self.feature(self.item['id'])
        self.after.delete()
        self.assertFalse(self.profile()['items'][0]['photos'])

    def test_the_coach_chooses_but_cannot_change_anything_else(self):
        self.as_user(self.ana)
        mine = self.client.get('/api/coach/transformations/').data['items']
        self.assertEqual((len(mine), mine[0]['client']), (1, 'Marko'))
        # First name only, never the start of the email.
        self.athlete.profile.display_name = ''
        self.athlete.profile.save()
        self.assertIsNone(self.client.get('/api/coach/transformations/').data['items'][0]['client'])
        response = self.client.patch(f"/api/coach/transformations/{self.item['id']}/", {'featured': True, 'end_value': '60'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Transformation.objects.get().end_value, Decimal('85.40'))
        # Another coach cannot touch it; an athlete has no list.
        self.as_user(self.bojan)
        self.assertEqual(self.client.patch(f"/api/coach/transformations/{self.item['id']}/", {'featured': False}, format='json').status_code, 404)
        self.as_user(self.athlete)
        self.assertEqual(self.client.get('/api/coach/transformations/').status_code, 403)

    def test_at_most_six_featured(self):
        self.feature(self.item['id'])
        for i in range(Transformation.MAX_FEATURED - 1):
            client = self.user(f'k{i}@example.test', name=f'K{i}')
            Transformation.objects.create(client=client, coach=self.ana, kind='weight', start_value=90, end_value=85,
                                          start_date=days_ago(60), end_date=days_ago(1), featured=True)
        extra = Transformation.objects.create(client=self.user('k9@example.test'), coach=self.ana, kind='weight', start_value=90,
                                              end_value=85, start_date=days_ago(60), end_date=days_ago(1))
        self.assertEqual(self.feature(extra.pk).status_code, 400)

    def result(self, goal, start, end, service=None, weeks=12):
        return Transformation.objects.create(
            client=self.user(f'{uuid.uuid4().hex[:8]}@example.test'), coach=self.ana, kind='weight', start_value=Decimal(start),
            end_value=Decimal(end), start_date=days_ago(weeks * 7), end_date=days_ago(0), goal=goal, service=service)

    def test_results_spread_by_goal_only_from_ten_clients(self):
        self.assertEqual(self.profile()['distributions'], [])
        for i in range(9):
            self.result('fat_loss', '100', str(100 - 2 - i))      # −2 % … −10 %
        self.assertEqual(self.profile()['distributions'], [])  # nine are not enough
        self.result('fat_loss', '100', '89')                    # −11 %
        for i in range(10):
            self.result('muscle_gain', '70', str(72 + i % 2))   # gaining never mixes with losing
        dist = {d['goal']: d for d in self.profile(anonymous=True)['distributions']}
        loss = dist['fat_loss']
        self.assertEqual((loss['count'], loss['service'], loss['weeks'], loss['weeks_min'], loss['weeks_max']), (10, None, 12, 9, 16))
        self.assertAlmostEqual(loss['median_pct'], -6.5)
        self.assertAlmostEqual(loss['low_pct'], -8.75, delta=0.06)  # one decimal
        self.assertAlmostEqual(loss['high_pct'], -4.25, delta=0.06)
        self.assertGreater(dist['muscle_gain']['median_pct'], 0)

    def test_results_without_a_goal_are_not_counted(self):
        for _ in range(12):
            self.result('', '90', '85')
        self.assertEqual(self.profile()['distributions'], [])

    def test_per_package_once_a_package_has_ten(self):
        package = CoachService.objects.create(coach=self.ana, category='individual', name='Paket', price_type='fixed', price=2000,
                                              billing_period='per_session')
        for i in range(10):
            self.result('fat_loss', '100', str(95 - i % 3), service=package)
        for _ in range(3):
            self.result('fat_loss', '100', '97')
        dist = self.profile()['distributions']
        self.assertEqual([(d['service'], d['count']) for d in dist], [(None, 13), (str(package.pk), 10)])

    def test_very_different_lengths_are_never_compared(self):
        # Five lost 2 % in 4 weeks, five lost 20 % in 40 weeks: no group of ten exists.
        for _ in range(5):
            self.result('fat_loss', '100', '98', weeks=4)
            self.result('fat_loss', '100', '80', weeks=40)
        self.assertEqual(self.profile()['distributions'], [])

    def package(self, name='Paket'):
        return CoachService.objects.create(coach=self.ana, category='individual', name=name, price_type='fixed', price=2000,
                                           billing_period='per_session')

    def agree(self, service, starts, ends=None, status='active'):
        return ServiceAgreement.objects.create(connection=self.connection, service=service, name=service.name if service else 'X',
                                               category='individual', billing_period='per_session', currency='RSD', price=2000,
                                               status=status, starts_on=starts, ends_on=ends)

    def target(self, goal, since):
        NutritionTarget.objects.create(owner=self.athlete, valid_from=since, mode='app', kcal=2000, protein_g=150, carbs_g=200,
                                       fat_g=60, method='msj-v1', inputs={'goal': goal})

    def reshare(self, **extra):
        self.as_user(self.athlete)
        self.share(**extra)
        return Transformation.objects.get(client=self.athlete)

    def test_package_and_goal_recorded_when_they_held_over_the_whole_interval(self):
        package = self.package()
        self.agree(package, days_ago(80))
        self.target('lose', days_ago(90))
        item = self.reshare(goal='muscle_gain', service=str(uuid.uuid4()))  # sent values are ignored
        self.assertEqual((item.service_id, item.goal), (package.pk, 'fat_loss'))

    def test_a_changed_package_or_goal_during_the_interval_is_left_out(self):
        a, b = self.package('A'), self.package('B')
        self.agree(a, days_ago(80), days_ago(30), status='ended')
        self.agree(b, days_ago(29))
        self.target('fat_loss', days_ago(90))
        self.target('muscle_gain', days_ago(10))
        item = self.reshare()
        self.assertEqual((item.service_id, item.goal), (None, ''))

    def test_no_target_at_the_start_or_an_agreement_starting_later_is_ambiguous(self):
        self.target('fat_loss', days_ago(20))            # began after the interval started
        self.agree(self.package(), days_ago(-5))         # starts in the future
        item = self.reshare()
        self.assertEqual((item.service_id, item.goal), (None, ''))

    def test_an_agreement_must_cover_the_whole_interval_without_gaps(self):
        package = self.package()
        self.target('fat_loss', days_ago(90))
        # The measured interval runs from 70 days ago to 2 days ago.
        for case, agreements, expected in (
            ('starts midway', [(days_ago(40), None)], None),
            ('ends early', [(days_ago(80), days_ago(20))], None),
            ('a gap', [(days_ago(80), days_ago(50)), (days_ago(40), None)], None),
            ('back to back', [(days_ago(80), days_ago(41)), (days_ago(40), None)], package.pk),
        ):
            with self.subTest(case):
                ServiceAgreement.objects.all().delete()
                for starts, ends in agreements:
                    self.agree(package, starts, ends, status='ended' if ends else 'active')
                self.assertEqual(self.reshare().service_id, expected)

    def test_ended_collaboration_caps_open_ended_agreement(self):
        package = self.package()
        self.agree(package, days_ago(80))
        self.target('fat_loss', days_ago(90))
        self.assertEqual(self.reshare().service_id, package.pk)
        # Ending collaboration does not update an agreement's ends_on.
        CoachConnection.objects.filter(pk=self.connection.pk).update(
            ended_at=timezone.now() - datetime.timedelta(days=20),
        )
        self.assertIsNone(self.reshare().service_id)

    def test_legacy_summary_is_explicitly_disabled(self):
        self.assertIsNone(self.profile()['summary'])

    def test_resharing_recomputes(self):
        self.target('fat_loss', days_ago(90))
        self.assertEqual(self.reshare().goal, 'fat_loss')
        self.target('maintenance', days_ago(5))
        self.assertEqual(self.reshare().goal, '')

    def test_export_and_account_deletion(self):
        self.assertEqual(len(collect(self.athlete)['coaching']['shared_results']), 1)
        self.assertEqual(len(collect(self.ana)['coaching']['received_results']), 1)
        self.athlete.delete()
        self.assertFalse(Transformation.objects.exists())

    def test_database_rules(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Transformation.objects.create(client=self.ana, coach=self.ana, kind='weight', start_value=1, end_value=1,
                                          start_date=days_ago(30), end_date=days_ago(1))
        with self.assertRaises(IntegrityError), transaction.atomic():
            Transformation.objects.create(client=self.bojan, coach=self.ana, kind='weight', start_value=1, end_value=1,
                                          start_date=days_ago(1), end_date=days_ago(1))
