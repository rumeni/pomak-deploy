"""Coach discovery: reviews from real clients, sorting, and the visible map area (no fixed radius)."""

from datetime import timedelta
from unittest import mock

from django.utils import timezone

from accounts.export import collect
from coaching.models import CoachConnection, CoachProfile, CoachReview, ConnectionRequest

from .test_directory import DirectoryTestCase

URL = '/api/coach/directory/'


def worked_together(coach, client, days, ended_after=None):
    """A collaboration accepted `days` ago; ended `ended_after` days after it started (or active)."""
    start = timezone.now() - timedelta(days=days)
    connection = CoachConnection.objects.create(coach=coach, client=client)
    CoachConnection.objects.filter(pk=connection.pk).update(
        created_at=start, ended_at=start + timedelta(days=ended_after) if ended_after is not None else None)
    return connection


class ReviewTests(DirectoryTestCase):
    def review(self, coach, rating, text=''):
        return self.client.put(f'{URL}{coach.pk}/review/', {'rating': rating, 'text': text}, format='json')

    def page(self, coach):
        return self.client.get(f'{URL}{coach.pk}/reviews/').data

    def test_only_after_14_days_of_an_accepted_collaboration(self):
        refused = self.review(self.ana, 5)
        self.assertEqual(refused.status_code, 403)
        self.assertIn('Možeš da oceniš samo trenera sa kojim radiš ili je saradnja postojala.', str(refused.data))
        # A request alone is no collaboration.
        self.ask(self.ana)
        self.assertEqual(self.review(self.ana, 5).status_code, 403)
        ConnectionRequest.objects.update(status=ConnectionRequest.Status.CANCELLED)
        # Accepted 13 days ago: not yet; the card says from when.
        young = worked_together(self.ana, self.athlete, 13)
        young.refresh_from_db()
        early = self.review(self.ana, 5)
        self.assertEqual(early.status_code, 403)
        self.assertIn('Trenera možeš da oceniš posle 14 dana saradnje.', str(early.data))
        info = self.page(self.ana)
        self.assertEqual((info['can_review'], info['review_after_days']), (False, 14))
        self.assertEqual(info['review_available_from'].date(), (young.created_at + timedelta(days=14)).date())
        CoachConnection.objects.filter(pk=young.pk).update(created_at=timezone.now() - timedelta(days=14, minutes=1))
        saved = self.review(self.ana, 4, '  Odlična tehnika.  ')
        self.assertEqual(saved.status_code, 200, saved.data)
        self.assertEqual((saved.data['average'], saved.data['count'], saved.data['can_review']), (4.0, 1, True))
        self.assertEqual((saved.data['mine']['rating'], saved.data['mine']['text'], saved.data['mine']['verified']), (4, 'Odlična tehnika.', True))

    def test_former_clients_count_only_if_the_collaboration_lasted_14_days(self):
        short, long = self.user('short@example.test', name='Kratko'), self.user('long@example.test', name='Jelena Petrović')
        worked_together(self.ana, short, 60, ended_after=10)
        worked_together(self.ana, long, 60, ended_after=20)
        self.as_user(short)
        self.assertEqual(self.review(self.ana, 1).status_code, 403)
        self.assertIsNone(self.page(self.ana)['review_available_from'])
        self.as_user(long)
        page = self.review(self.ana, 3, 'Solidno.').data
        self.assertEqual([(r['author'], r['rating'], r['mine'], r['verified']) for r in page['reviews']], [('Jelena', 3, True, True)])

    def test_reconnecting_never_gives_a_second_review(self):
        worked_together(self.ana, self.athlete, 90, ended_after=30)
        self.review(self.ana, 2, 'Prvi put.')
        worked_together(self.ana, self.athlete, 20)
        again = self.review(self.ana, 5, 'Drugi put bolje.')
        self.assertEqual((again.data['count'], again.data['average']), (1, 5.0))
        self.assertEqual(CoachReview.objects.filter(coach=self.ana, author=self.athlete).count(), 1)

    def test_the_card_shows_the_average_and_the_rating_sort_uses_it(self):
        worked_together(self.ana, self.athlete, 30)
        self.review(self.ana, 4)
        card = next(c for c in self.client.get(URL).data['coaches'] if c['name'] == 'Ana')
        self.assertEqual(card['rating'], {'average': 4.0, 'count': 1})
        self.assertEqual(self.client.get(f'{URL}{self.ana.pk}/').data['coach']['rating'], {'average': 4.0, 'count': 1})
        unrated = next(c for c in self.client.get(URL).data['coaches'] if c['name'] == 'Bojan')
        self.assertEqual(unrated['rating'], {'average': None, 'count': 0})
        self.assertEqual([c['name'] for c in self.client.get(URL, {'sort': 'rating'}).data['coaches']][0], 'Ana')

    def test_bad_input_self_rating_and_unlisted_coaches(self):
        worked_together(self.ana, self.athlete, 30)
        for bad in (0, 6, 'five', None):
            self.assertEqual(self.review(self.ana, bad).status_code, 400, bad)
        self.assertEqual(self.client.put(f'{URL}{self.ana.pk}/review/', {'rating': 5, 'text': 'x' * 501}, format='json').status_code, 400)
        self.assertEqual(self.client.put(f'{URL}{self.ana.pk}/review/', [5], format='json').status_code, 400)
        self.as_user(self.ana)
        self.assertEqual(self.review(self.ana, 5).status_code, 403)
        other = self.user('other@example.test')
        worked_together(self.hidden, other, 30)
        self.as_user(other)
        self.assertEqual(self.review(self.hidden, 5).status_code, 404)
        self.assertEqual(self.client.get(f'{URL}{self.hidden.pk}/reviews/').status_code, 404)

    def test_the_author_edits_or_deletes_it_and_nobody_else_can(self):
        worked_together(self.ana, self.athlete, 30)
        self.review(self.ana, 2, 'Moje mišljenje.')
        # The coach can neither rate himself nor touch the review through the athlete endpoints.
        self.as_user(self.ana)
        self.assertEqual(self.review(self.ana, 5).status_code, 403)
        self.assertEqual(self.client.delete(f'{URL}{self.ana.pk}/review/').status_code, 200)
        # Another athlete deleting "their" review of this coach removes nothing of others.
        intruder = self.user('intruder@example.test')
        self.as_user(intruder)
        self.client.delete(f'{URL}{self.ana.pk}/review/')
        self.assertEqual(CoachReview.objects.get().text, 'Moje mišljenje.')
        self.as_user(self.athlete)
        self.assertEqual(self.review(self.ana, 4, 'Ipak bolje.').data['mine']['text'], 'Ipak bolje.')
        removed = self.client.delete(f'{URL}{self.ana.pk}/review/')
        self.assertEqual((removed.status_code, removed.data['count'], removed.data['mine']), (200, 0, None))
        self.assertFalse(CoachReview.objects.exists())

    def test_review_author_without_name_never_exposes_email(self):
        unnamed = self.user('private.identifier@example.test', name='')
        worked_together(self.ana, unnamed, 30)
        self.as_user(unnamed)
        saved = self.review(self.ana, 5)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.data['mine']['author'], '')
        self.as_user(self.athlete)
        self.assertEqual(self.page(self.ana)['reviews'][0]['author'], '')
        self.as_user(self.ana)
        self.assertEqual(self.client.get('/api/coach/reviews/').data['reviews'][0]['author'], '')

    def test_author_can_remove_review_after_coach_unlists_without_exposing_other_reviews(self):
        worked_together(self.ana, self.athlete, 30)
        self.assertEqual(self.review(self.ana, 2).status_code, 200)
        other = self.user('another@example.test', name='Another')
        worked_together(self.ana, other, 30)
        self.as_user(other)
        self.assertEqual(self.review(self.ana, 5, 'Other review').status_code, 200)
        CoachProfile.objects.filter(user=self.ana).update(listed=False)
        self.as_user(self.athlete)
        private = self.page(self.ana)
        self.assertEqual(private['mine']['rating'], 2)
        self.assertEqual((private['reviews'], private['count'], private['average'], private['can_review']), ([], 0, None, False))
        removed = self.client.delete(f'{URL}{self.ana.pk}/review/')
        self.assertEqual(removed.status_code, 200)
        self.assertIsNone(removed.data['mine'])
        self.assertEqual(self.client.get(f'{URL}{self.ana.pk}/reviews/').status_code, 404)
        self.assertEqual(self.client.delete(f'{URL}{self.ana.pk}/review/').status_code, 200)
        self.assertEqual(CoachReview.objects.get(coach=self.ana).author_id, other.pk)

    def test_the_coach_answers_publicly_and_reports_but_never_edits(self):
        worked_together(self.ana, self.athlete, 30)
        review_id = self.review(self.ana, 1, 'Loše.').data['mine']['id']
        reply_url, report_url = f'/api/coach/reviews/{review_id}/reply/', f'/api/coach/reviews/{review_id}/report/'
        # Not the athlete, not another coach.
        self.assertEqual(self.client.put(reply_url, {'reply': 'x'}, format='json').status_code, 403)
        self.as_user(self.bojan)
        self.assertEqual(self.client.put(reply_url, {'reply': 'x'}, format='json').status_code, 404)
        self.assertEqual(self.client.post(report_url, {'reason': 'x'}, format='json').status_code, 404)
        self.as_user(self.ana)
        answered = self.client.put(reply_url, {'reply': '  Hvala, radimo na tome.  '}, format='json')
        self.assertEqual((answered.status_code, answered.data['reply']), (200, 'Hvala, radimo na tome.'))
        self.assertEqual(self.client.put(reply_url, {'reply': ''}, format='json').status_code, 400)
        self.assertEqual(self.client.post(report_url, {'reason': ''}, format='json').status_code, 400)
        reported = self.client.post(report_url, {'reason': 'Uvredljivo.'}, format='json').data
        self.assertEqual((reported['report_reason'], reported['hidden']), ('Uvredljivo.', False))
        self.assertIsNotNone(reported['reported_at'])
        own = self.client.get('/api/coach/reviews/').data
        self.assertEqual([(r['rating'], r['text'], r['reply']) for r in own['reviews']], [(1, 'Loše.', 'Hvala, radimo na tome.')])
        # The review text is unchanged and still public until an admin decides; the answer is public.
        self.as_user(self.athlete)
        public = self.page(self.ana)
        self.assertEqual([(r['text'], r['reply']) for r in public['reviews']], [('Loše.', 'Hvala, radimo na tome.')])
        self.assertNotIn('report_reason', public['reviews'][0])
        self.as_user(self.ana)
        self.assertEqual(self.client.delete(reply_url).data['reply'], '')
        self.as_user(self.athlete)
        self.assertEqual(self.client.get('/api/coach/reviews/').status_code, 403)

    def test_an_admin_hidden_review_is_not_shown_or_counted_but_its_author_sees_it(self):
        worked_together(self.ana, self.athlete, 30)
        self.review(self.ana, 1, 'Uvreda.')
        other = self.user('fair@example.test', name='Ivana')
        worked_together(self.ana, other, 30)
        self.as_user(other)
        self.review(self.ana, 5, 'Sjajno.')
        CoachReview.objects.filter(author=self.athlete).update(hidden_at=timezone.now())
        self.as_user(self.user('visitor@example.test'))
        public = self.page(self.ana)
        self.assertEqual((public['average'], public['count'], [r['author'] for r in public['reviews']]), (5.0, 1, ['Ivana']))
        self.assertNotIn('hidden', public['reviews'][0])
        self.assertEqual(next(c for c in self.client.get(URL).data['coaches'] if c['name'] == 'Ana')['rating'], {'average': 5.0, 'count': 1})
        self.as_user(self.athlete)
        self.assertTrue(self.page(self.ana)['mine']['hidden'])
        self.as_user(self.ana)
        self.assertEqual([r['hidden'] for r in self.client.get('/api/coach/reviews/').data['reviews']], [False, True])

    def test_reviews_are_in_the_export_of_author_and_coach(self):
        worked_together(self.ana, self.athlete, 30)
        self.review(self.ana, 5, 'Top.')
        self.assertEqual([(r['role'], r['rating']) for r in collect(self.athlete)['coaching']['coach_reviews']], [('author', 5)])
        self.assertEqual([(r['role'], r['text']) for r in collect(self.ana)['coaching']['coach_reviews']], [('coach', 'Top.')])


class SortAndMapAreaTests(DirectoryTestCase):
    def setUp(self):
        super().setUp()
        self.dejan = self.coach('dejan@example.test', 'Dejan', city='Beograd')
        pins = {self.ana: (45.255, 19.845), self.full: (45.270, 19.845), self.dejan: (44.815, 20.460)}
        for coach, (lat, lon) in pins.items():
            CoachProfile.objects.filter(user=coach).update(public_latitude=lat, public_longitude=lon)
        for coach, stars in ((self.dejan, [5, 5]), (self.ana, [3]), (self.full, [5])):
            for i, rating in enumerate(stars):
                author = self.user(f'{coach.pk}-{i}@example.test', name='Klijent')
                worked_together(coach, author, 60, ended_after=30)
                CoachReview.objects.create(coach=coach, author=author, rating=rating)

    def names(self, **query):
        response = self.client.get(URL, query)
        self.assertEqual(response.status_code, 200, response.data)
        return [c['name'] for c in response.data['coaches']]

    def test_recommended_puts_coaches_taking_clients_first_then_the_best_rated(self):
        self.assertEqual(self.names(), ['Dejan', 'Ana', 'Bojan', 'Ceca'])
        self.assertEqual(self.names(sort='recommended'), ['Dejan', 'Ana', 'Bojan', 'Ceca'])

    def test_rating_sort_puts_the_best_rated_first_and_unrated_last(self):
        self.assertEqual(self.names(sort='rating'), ['Dejan', 'Ceca', 'Ana', 'Bojan'])

    def test_distance_without_a_radius_keeps_everyone_and_puts_the_nearest_first(self):
        rows = self.client.get(URL, {'sort': 'distance', 'lat': 45.255, 'lon': 19.845}).data['coaches']
        self.assertEqual([c['name'] for c in rows], ['Ana', 'Ceca', 'Dejan', 'Bojan'])
        self.assertEqual(rows[0]['distance_km'], 0)
        self.assertGreater(rows[2]['distance_km'], 60)
        # Bojan works online without a pin: no distance, listed after the others.
        self.assertNotIn('distance_km', rows[3])
        self.assertEqual(self.client.get(URL, {'sort': 'distance'}).status_code, 400)
        self.assertEqual(self.client.get(URL, {'sort': 'cheapest'}).status_code, 400)

    def test_older_apps_with_a_radius_still_get_the_nearest_within_it(self):
        self.assertEqual(self.names(lat=45.255, lon=19.845, radius_km=5), ['Ana', 'Ceca'])

    def test_the_visible_map_area_decides_who_is_shown(self):
        novi_sad = '45.2,19.7,45.3,19.9'
        self.assertEqual(self.names(bbox=novi_sad), ['Ana', 'Ceca'])
        self.assertEqual(self.names(bbox='44.0,19.0,46.0,21.0', sort='rating'), ['Dejan', 'Ceca', 'Ana'])
        # Zooming in narrows the area; the map center gives distances for the cards.
        rows = self.client.get(URL, {'bbox': '45.25,19.8,45.26,19.9', 'lat': 45.255, 'lon': 19.845}).data['coaches']
        self.assertEqual([(c['name'], c['distance_km']) for c in rows], [('Ana', 0)])
        self.assertEqual(self.names(bbox='-10,170,10,-170'), [])
        CoachProfile.objects.filter(user=self.ana).update(public_latitude=0.5, public_longitude=179.5)
        self.assertEqual(self.names(bbox='-10,170,10,-170'), ['Ana'])
        for bad in ('1,2,3', '45.3,19.7,45.2,19.9', 'a,b,c,d', '0,0,90,10', '0,-200,1,1', 'nan,0,1,1'):
            self.assertEqual(self.client.get(URL, {'bbox': bad}).status_code, 400, bad)

    def test_too_many_in_the_area_says_so(self):
        with mock.patch('coaching.directory.MAX_LISTED', 1):
            data = self.client.get(URL, {'bbox': '44.0,19.0,46.0,21.0'}).data
        self.assertEqual((len(data['coaches']), data['truncated']), (1, True))
        self.assertFalse(self.client.get(URL).data['truncated'])
