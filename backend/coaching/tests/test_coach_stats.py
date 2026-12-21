import datetime
from unittest import mock

from django.db import DatabaseError
from django.utils import timezone

from accounts.export import collect
from coaching import stats
from coaching.models import CoachProfile, CoachStat, CoachStatSeen
from coaching.tests.test_directory import DirectoryTestCase


class StatsTestCase(DirectoryTestCase):
    def setUp(self):
        super().setUp()
        self.other = self.user('druga@example.test', name='Jovana')
        self.client.force_authenticate(self.athlete)

    def counted(self, coach, kind='view', **filters):
        return sum(CoachStat.objects.filter(coach=coach, kind=kind, **filters).values_list('count', flat=True))

    def view(self, coach, src=None, user=None):
        if user is not None:
            self.client.force_authenticate(user)
        params = {'src': src} if src else {}
        return self.client.get(f'/api/coach/directory/{coach.pk}/', params)

    def public(self, coach, address='203.0.113.5', src=None):
        self.client.force_authenticate(None)
        params = {'src': src} if src else {}
        return self.client.get(f'/api/public/coaches/{coach.pk}/', params, REMOTE_ADDR=address)


class CountingTests(StatsTestCase):
    def test_a_profile_view_counts_once_a_day_per_person_by_where_it_came_from(self):
        self.view(self.ana, 'map')
        self.view(self.ana, 'map')
        self.view(self.ana, 'list')  # the same person again today, from elsewhere: still once
        self.assertEqual(self.counted(self.ana), 1)
        self.assertEqual(self.counted(self.ana, source='map'), 1)
        self.view(self.ana, 'list', user=self.other)
        self.assertEqual((self.counted(self.ana), self.counted(self.ana, source='list')), (2, 1))

    def test_unknown_sources_count_as_other_and_coming_back_after_login_does_not_count(self):
        self.view(self.ana, 'spam')
        self.assertEqual(self.counted(self.ana, source='other'), 1)
        self.view(self.bojan, 'resume')
        self.assertEqual(self.counted(self.bojan), 0)

    def test_a_coach_never_counts_on_his_own_profile(self):
        self.view(self.ana, 'list', user=self.ana)
        self.public(self.ana)
        self.assertEqual(self.counted(self.ana), 1)  # only the anonymous visit

    def test_views_without_an_account_count_once_per_address_and_come_from_a_link_or_qr(self):
        self.public(self.ana)
        self.public(self.ana)
        self.public(self.ana, address='198.51.100.7', src='qr')
        self.public(self.ana, address='198.51.100.8', src='map')  # not possible without an account: a link
        self.assertEqual((self.counted(self.ana, source='link'), self.counted(self.ana, source='qr')), (2, 1))

    def test_favorites_count_once_a_day_even_when_saved_again(self):
        self.client.put(f'/api/coach/favorites/{self.ana.pk}/')
        self.client.put(f'/api/coach/favorites/{self.ana.pk}/')
        self.client.delete(f'/api/coach/favorites/{self.ana.pk}/')
        self.client.put(f'/api/coach/favorites/{self.ana.pk}/')
        self.assertEqual(self.counted(self.ana, 'favorite'), 1)

    def test_a_comparison_counts_each_coach_once_a_day(self):
        self.client.get('/api/coach/compare/', {'ids': f'{self.ana.pk},{self.bojan.pk}'})
        self.client.get('/api/coach/compare/', {'ids': f'{self.ana.pk},{self.bojan.pk},{self.full.pk}'})
        self.assertEqual((self.counted(self.ana, 'compare'), self.counted(self.bojan, 'compare'), self.counted(self.full, 'compare')), (1, 1, 1))

    def test_requests_and_accepted_requests(self):
        response = self.ask(self.ana)
        self.assertEqual(response.status_code, 201, response.data)
        self.client.force_authenticate(self.ana)
        self.assertEqual(self.client.post(f"/api/coach/requests/{response.data['id']}/accept/").status_code, 200)
        self.assertEqual((self.counted(self.ana, 'request'), self.counted(self.ana, 'accepted')), (1, 1))

    def test_the_once_a_day_marker_holds_no_account_or_address(self):
        self.view(self.ana, 'list')
        self.public(self.bojan, address='203.0.113.5')
        for seen in CoachStatSeen.objects.all():
            self.assertRegex(seen.viewer, r'^[0-9a-f]{64}$')
            self.assertNotIn(str(self.athlete.pk), seen.viewer)
            self.assertNotIn('203.0.113.5', seen.viewer)

    def test_a_failure_to_count_never_breaks_the_page(self):
        with mock.patch('coaching.stats._add', side_effect=DatabaseError('down')), self.assertLogs('coaching.stats', 'ERROR'):
            self.assertEqual(self.view(self.ana, 'list').status_code, 200)
            self.assertEqual(self.public(self.bojan).status_code, 200)

    def test_old_markers_and_totals_are_forgotten(self):
        today = timezone.localdate()
        CoachStatSeen.objects.create(coach=self.ana, day=today - datetime.timedelta(days=3), kind='view', viewer='x' * 64)
        CoachStatSeen.objects.create(coach=self.ana, day=today - datetime.timedelta(days=1), kind='view', viewer='y' * 64)
        CoachStat.objects.create(coach=self.ana, day=today - datetime.timedelta(days=500), kind='view', count=3)
        CoachStat.objects.create(coach=self.ana, day=today - datetime.timedelta(days=30), kind='view', count=2)
        stats.forget_old(today)
        self.assertEqual(CoachStatSeen.objects.count(), 1)
        self.assertEqual(list(CoachStat.objects.values_list('count', flat=True)), [2])


class CoachStatsViewTests(StatsTestCase):
    def setUp(self):
        super().setUp()
        today = timezone.localdate()
        for days_ago, kind, source, count in ((0, 'view', 'map', 3), (1, 'view', 'link', 2), (6, 'view', 'list', 1),
                                              (8, 'view', 'list', 4), (2, 'favorite', 'other', 1), (3, 'request', 'other', 1)):
            CoachStat.objects.create(coach=self.ana, day=today - datetime.timedelta(days=days_ago), kind=kind, source=source, count=count)
        CoachStat.objects.create(coach=self.bojan, day=today, kind='view', source='map', count=50)

    def test_the_coach_sees_his_own_numbers_for_the_period_and_the_one_before(self):
        self.client.force_authenticate(self.ana)
        data = self.client.get('/api/coach/stats/', {'days': 7}).data
        self.assertEqual(data['totals'], {'view': 6, 'favorite': 1, 'compare': 0, 'request': 1, 'accepted': 0})
        self.assertEqual(data['previous']['view'], 4)
        self.assertEqual(data['sources'], [{'source': 'map', 'count': 3}, {'source': 'link', 'count': 2}, {'source': 'list', 'count': 1}])
        self.assertEqual(len(data['views_by_day']), 7)
        self.assertEqual(data['views_by_day'][-1], {'date': timezone.localdate(), 'count': 3})
        self.assertEqual(self.client.get('/api/coach/stats/', {'days': 30}).data['totals']['view'], 10)

    def test_only_coaches_and_only_valid_periods(self):
        self.assertEqual(self.client.get('/api/coach/stats/').status_code, 403)  # an athlete
        self.client.force_authenticate(self.ana)
        for days in ('14', 'x', '-7'):
            self.assertEqual(self.client.get('/api/coach/stats/', {'days': days}).status_code, 400)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get('/api/coach/stats/').status_code, 401)

    def test_nothing_says_who_looked(self):
        self.client.force_authenticate(self.ana)
        body = self.client.get('/api/coach/stats/').content.decode()
        for private in ('Marko', 'athlete@', str(self.athlete.pk)):
            self.assertNotIn(private, body)

    def test_part_of_the_coachs_export_only(self):
        self.assertEqual(len(collect(self.ana)['coaching']['profile_stats']), 6)
        self.assertEqual(collect(self.athlete)['coaching']['profile_stats'], [])

    def test_deleting_the_coach_deletes_his_numbers(self):
        CoachProfile.objects.filter(user=self.ana).delete()
        self.ana.delete()
        self.assertFalse(CoachStat.objects.filter(coach_id=self.ana.pk).exists())
