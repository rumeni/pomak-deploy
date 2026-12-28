"""The conversation: replies, reactions, editing, deleting, pins, search, files, states and cards."""

import json
import os
import zipfile
from datetime import timedelta
from io import BytesIO
from unittest import mock
from uuid import uuid4

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from coaching.media import delete_orphan_images
from coaching.models import (
    ClientPlan, ClientPlanDay, ClientPlanVersion, CoachAssignment, CoachConnection, CoachMessage, MessageFile, MessageImage, QuickReply, ScheduledMessage,
    WeeklyNutritionAssignment,
)
from coaching.scheduled import next_message_due, send_due_messages
from notifications.models import PushMessage
from notifications.tests.test_push import VAPID_ENV, PushTestCase
from nutrition.models import Food, MealEntry, SavedMeal, SavedMealItem
from progress.models import Measurement, ProgressPhoto
from scheduling.models import Booking
from training.models import Exercise, Routine, RoutineExercise, RoutineSet, WorkoutSession

from .test_media import picture

WEBM = b'\x1a\x45\xdf\xa3' + b'\x00' * 200
MP4 = b'\x00\x00\x00\x20ftypisom' + b'\x00' * 200
PDF = b'%PDF-1.7\n%fake\n'


def office(main, *extra):
    out = BytesIO()
    with zipfile.ZipFile(out, 'w') as z:
        for name in ('[Content_Types].xml', main, *extra):
            z.writestr(name, '<x/>')
    return out.getvalue()


class ChatTestCase(APITestCase):
    def setUp(self):
        cache.clear()  # request limits
        self.coach = self.user('chat-coach@example.test', coach=True)
        self.ana = self.user('chat-ana@example.test')
        self.other = self.user('chat-other@example.test')
        self.other_coach = self.user('chat-other-coach@example.test', coach=True)
        self.connection = CoachConnection.objects.create(coach=self.coach, client=self.ana)
        self.other_connection = CoachConnection.objects.create(coach=self.other_coach, client=self.other)

    def user(self, email, *, coach=False):
        user = User.objects.create_user(email, 'a-strong-secret')
        user.profile.is_coach = coach
        user.profile.save()
        return user

    def as_user(self, user):
        self.client.force_authenticate(user=user)

    def send(self, user, text='Zdravo', status=201, **extra):
        self.as_user(user)
        response = self.client.post('/api/coach/messages/', {
            'id': str(uuid4()), 'text': text, 'connection_id': str(self.connection_of(user).pk), **extra,
        }, format='json')
        self.assertEqual(response.status_code, status, response.data)
        return response.data

    def connection_of(self, user):
        return self.connection if user.pk in (self.coach.pk, self.ana.pk) else self.other_connection

    def messages(self, user):
        self.as_user(user)
        return self.client.get('/api/coach/messages/', {'connection_id': str(self.connection.pk)}).data

    def state(self, user):
        self.as_user(user)
        response = self.client.get('/api/coach/chat/state/', {'connection_id': str(self.connection.pk)})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def upload(self, user, content, kind, name='x', **extra):
        self.as_user(user)
        return self.client.post('/api/coach/files/', {
            'file': SimpleUploadedFile(name, content), 'kind': kind, 'name': name,
            'connection_id': str(self.connection_of(user).pk), **extra,
        }, format='multipart')

    def end(self):
        CoachConnection.objects.filter(pk=self.connection.pk).update(ended_at=timezone.now())


class MessageChangeTests(ChatTestCase):
    def test_a_reply_quotes_a_message_of_the_same_conversation(self):
        first = self.send(self.coach, 'Kako je prošao trening?')
        reply = self.send(self.ana, 'Odlično', reply_to_id=first['id'])
        self.assertEqual(reply['reply_to'], {'id': first['id'], 'sender_id': str(self.coach.pk), 'text': 'Kako je prošao trening?', 'kind': 'text'})
        foreign = self.send(self.other, 'Tuđe')
        self.send(self.ana, 'x', status=400, reply_to_id=foreign['id'])

    def test_a_retry_of_a_reply_is_the_same_message(self):
        first = self.send(self.coach)
        body = {'id': str(uuid4()), 'text': 'Da', 'reply_to_id': first['id']}
        self.as_user(self.ana)
        self.assertEqual(self.client.post('/api/coach/messages/', body, format='json').status_code, 201)
        self.assertEqual(self.client.post('/api/coach/messages/', body, format='json').status_code, 200)
        # Also after it was edited or deleted meanwhile.
        self.client.patch(f'/api/coach/messages/{body["id"]}/', {'text': 'Ne'}, format='json')
        self.assertEqual(self.client.post('/api/coach/messages/', body, format='json').data['body'], 'Ne')
        self.client.delete(f'/api/coach/messages/{body["id"]}/')
        self.assertEqual(self.client.post('/api/coach/messages/', body, format='json').data['kind'], 'deleted')
        self.assertEqual(CoachMessage.objects.count(), 2)

    def test_only_the_author_edits_and_the_edit_shows(self):
        message = self.send(self.ana, 'Prvo')
        url = f'/api/coach/messages/{message["id"]}/'
        edited = self.client.patch(url, {'text': ' Drugo '}, format='json')
        self.assertEqual((edited.status_code, edited.data['body']), (200, 'Drugo'))
        self.assertIsNotNone(edited.data['edited_at'])
        self.assertEqual(self.client.patch(url, {'text': ' '}, format='json').status_code, 400)
        for user, status in ((self.coach, 403), (self.other, 404), (self.other_coach, 404)):
            self.as_user(user)
            self.assertEqual(self.client.patch(url, {'text': 'x'}, format='json').status_code, status)
            self.assertEqual(self.client.delete(url).status_code, status)
        CoachMessage.objects.filter(pk=message['id']).update(created_at=timezone.now() - timedelta(hours=25))
        self.as_user(self.ana)
        self.assertEqual(self.client.patch(url, {'text': 'Kasno'}, format='json').status_code, 400)

    def test_deleting_removes_the_content_for_both_and_keeps_the_place(self):
        self.as_user(self.ana)
        image = self.client.post('/api/coach/images/', {'file': picture(size=(60, 40))}, format='multipart').data['id']
        message = self.send(self.ana, 'Tajna', image_id=image)
        reply = self.send(self.coach, 'Vidim', reply_to_id=message['id'])
        self.client.put(f'/api/coach/messages/{message["id"]}/reaction/', {'emoji': '👍'}, format='json')
        self.client.put(f'/api/coach/messages/{message["id"]}/pin/', {'pinned': True}, format='json')
        self.as_user(self.ana)
        self.assertEqual(self.client.delete(f'/api/coach/messages/{message["id"]}/').status_code, 200)
        self.assertFalse(MessageImage.objects.exists())
        for user in (self.ana, self.coach):
            gone, quoting = self.messages(user)
            self.assertEqual((gone['id'], gone['kind'], gone['body'], gone['image'], gone['reactions'], gone['pinned_at']),
                             (message['id'], 'deleted', '', None, [], None))
            self.assertNotIn('Tajna', json.dumps([gone, quoting], default=str))
            self.assertEqual((quoting['id'], quoting['reply_to']['kind']), (reply['id'], 'deleted'))
        self.assertEqual(self.client.put(f'/api/coach/messages/{message["id"]}/reaction/', {'emoji': '👍'}, format='json').status_code, 400)

    def test_a_deleted_message_is_no_longer_unread(self):
        message = self.send(self.ana)
        self.as_user(self.coach)
        self.assertEqual(self.client.get('/api/coach/unread/').data['total'], 1)
        self.as_user(self.ana)
        self.client.delete(f'/api/coach/messages/{message["id"]}/')
        self.as_user(self.coach)
        self.assertEqual(self.client.get('/api/coach/unread/').data['total'], 0)

    def test_one_reaction_each_replaced_and_taken_back(self):
        message = self.send(self.coach)
        url = f'/api/coach/messages/{message["id"]}/reaction/'
        self.as_user(self.ana)
        self.client.put(url, {'emoji': '🔥'}, format='json')
        self.assertEqual(self.client.put(url, {'emoji': '💪'}, format='json').data['reactions'], [{'user_id': str(self.ana.pk), 'emoji': '💪'}])
        self.assertEqual(self.client.put(url, {'emoji': '💩'}, format='json').status_code, 400)
        self.as_user(self.coach)
        self.assertEqual(len(self.client.put(url, {'emoji': '❤️'}, format='json').data['reactions']), 2)
        self.assertEqual(len(self.client.put(url, {'emoji': None}, format='json').data['reactions']), 1)
        self.as_user(self.other)
        self.assertEqual(self.client.put(url, {'emoji': '🔥'}, format='json').status_code, 404)

    def test_pins_are_shared_and_limited(self):
        message = self.send(self.coach, 'Važno')
        self.as_user(self.ana)
        self.assertEqual(self.client.put(f'/api/coach/messages/{message["id"]}/pin/', {'pinned': True}, format='json').status_code, 200)
        self.as_user(self.coach)
        params = {'connection_id': str(self.connection.pk)}
        self.assertEqual([m['id'] for m in self.client.get('/api/coach/messages/pinned/', params).data], [message['id']])
        self.assertEqual(self.state(self.coach)['pinned'], 1)
        second = self.send(self.coach)
        with mock.patch('coaching.chat.MAX_PINNED', 1):
            self.assertEqual(self.client.put(f'/api/coach/messages/{second["id"]}/pin/', {'pinned': True}, format='json').status_code, 400)
        self.client.put(f'/api/coach/messages/{message["id"]}/pin/', {'pinned': False}, format='json')
        self.assertEqual(self.client.get('/api/coach/messages/pinned/', params).data, [])

    def test_the_number_of_queries_does_not_grow_with_the_conversation(self):
        from django.db import connection as database
        from django.test.utils import CaptureQueriesContext

        def queries():
            with CaptureQueriesContext(database, ) as captured:
                self.messages(self.ana)
            return len(captured)

        first = self.send(self.coach)
        self.send(self.ana, file_id=self.upload(self.ana, PDF, 'document', 'a.pdf').data['id'], reply_to_id=first['id'])
        self.messages(self.ana)
        few = queries()
        for n in range(5):
            self.send(self.ana, file_id=self.upload(self.ana, PDF, 'document', f'{n}.pdf').data['id'], reply_to_id=first['id'])
        self.assertEqual(queries(), few)

    def test_the_export_has_the_conversation_as_it_is(self):
        message = self.send(self.ana, 'Tajna')
        self.send(self.ana, 'Prilog', file_id=self.upload(self.ana, PDF, 'document', 'a.pdf').data['id'])
        self.client.delete(f'/api/coach/messages/{message["id"]}/')
        from accounts.export import collect

        deleted, sent = collect(self.ana)['coaching']['messages']
        self.assertEqual((deleted['text'], deleted['deleted_at'] is not None), ('', True))
        self.assertEqual((sent['text'], sent['file']['name']), ('Prilog', 'a.pdf'))

    def test_an_archive_can_be_read_and_not_changed(self):
        message = self.send(self.ana, 'Arhiva')
        self.end()
        url = f'/api/coach/messages/{message["id"]}/'
        self.assertEqual(self.client.patch(url, {'text': 'x'}, format='json').status_code, 409)
        self.assertEqual(self.client.delete(url).status_code, 409)
        self.assertEqual(self.client.put(url + 'reaction/', {'emoji': '🔥'}, format='json').status_code, 409)
        self.assertEqual(self.client.put(url + 'pin/', {'pinned': True}, format='json').status_code, 409)
        params = {'connection_id': str(self.connection.pk)}
        self.assertEqual(len(self.client.get('/api/coach/messages/search/', {**params, 'q': 'arhiva'}).data), 1)
        self.assertTrue(self.state(self.ana)['ended'])


class SearchTests(ChatTestCase):
    def test_search_ignores_accents_and_script(self):
        latin = self.send(self.ana, 'Čučanj mi je išao teško')
        cyrillic = self.send(self.coach, 'Следећи пут пробај чучањ са паузом')
        params = {'connection_id': str(self.connection.pk)}

        def found(q):
            return {m['id'] for m in self.client.get('/api/coach/messages/search/', {**params, 'q': q}).data}

        for query in ('čučanj', 'cucanj', 'чучањ', 'ЧУЧАЊ'):
            self.assertEqual(found(query), {latin['id'], cyrillic['id']}, query)
        self.assertEqual(found('пауз cucanj'), {cyrillic['id']})
        self.assertEqual(found('100%'), set())
        self.assertEqual(found('  '), set())
        self.as_user(self.other_coach)
        self.assertEqual(self.client.get('/api/coach/messages/search/', {**params, 'q': 'cucanj'}).status_code, 404)

    def test_an_edit_changes_what_is_found_and_a_deletion_hides_it(self):
        message = self.send(self.ana, 'staro')
        params = {'connection_id': str(self.connection.pk)}
        self.client.patch(f'/api/coach/messages/{message["id"]}/', {'text': 'novo'}, format='json')
        self.assertEqual(len(self.client.get('/api/coach/messages/search/', {**params, 'q': 'staro'}).data), 0)
        self.assertEqual(len(self.client.get('/api/coach/messages/search/', {**params, 'q': 'novo'}).data), 1)
        self.client.delete(f'/api/coach/messages/{message["id"]}/')
        self.assertEqual(len(self.client.get('/api/coach/messages/search/', {**params, 'q': 'novo'}).data), 0)


class FileTests(ChatTestCase):
    def test_a_voice_message_is_heard_by_the_two_people_only(self):
        uploaded = self.upload(self.ana, WEBM, 'voice', 'v.webm', duration_ms=4200, waveform=json.dumps([0, 50, 500, -3]))
        self.assertEqual(uploaded.status_code, 201, uploaded.data)
        url = f'/api/coach/files/{uploaded.data["id"]}/'
        self.as_user(self.coach)
        self.assertEqual(self.client.get(url).status_code, 404)  # not sent yet
        message = self.send(self.ana, '', file_id=uploaded.data['id'])
        self.assertEqual((message['kind'], message['body'], message['text']), ('voice', '', 'Glasovna poruka'))
        self.assertEqual((message['file']['duration_ms'], message['file']['waveform']), (4200, [0, 50, 100, 0]))
        for user, status in ((self.ana, 200), (self.coach, 200), (self.other, 404), (self.other_coach, 404)):
            self.as_user(user)
            self.assertEqual(self.client.get(url).status_code, status)
        self.as_user(self.coach)
        got = self.client.get(url)
        self.assertEqual((got.content, got['Content-Type'], got['X-Content-Type-Options'], got['Cache-Control']), (WEBM, 'audio/webm', 'nosniff', 'no-store'))
        # One file, one message.
        self.send(self.ana, '', status=400, file_id=uploaded.data['id'])

    def test_what_a_file_is_comes_from_its_content(self):
        docx, xlsx = office('word/document.xml'), office('xl/workbook.xml')
        for kind, name, content, status in (
            ('document', 'plan.pdf', PDF, 201), ('document', 'plan.docx', docx, 201), ('document', 'plan.xlsx', xlsx, 201),
            ('document', 'plan.doc', b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1' + b'0' * 50, 201),
            ('document', 'plan.pdf', b'<html><script>', 400), ('document', 'plan.html', b'<html>', 400), ('document', 'plan.exe', b'MZ', 400),
            ('document', 'plan.docx', xlsx, 400), ('document', 'plan.docx', b'PK\x03\x04broken', 400),
            ('document', 'macro.docx', office('word/document.xml', 'word/vbaProject.bin'), 400),
            ('video', 'v.mp4', MP4, 201), ('video', 'v.mp4', b'not a video at all', 400), ('voice', 'v.mp4', PDF, 400),
        ):
            response = self.upload(self.ana, content, kind, name)
            self.assertEqual(response.status_code, status, (kind, name, response.data))
            MessageFile.objects.all().delete()

    def test_a_document_keeps_its_name_and_only_downloads(self):
        uploaded = self.upload(self.coach, PDF, 'document', '../../Недељни план\u202e č.pdf')
        self.assertEqual(uploaded.data['name'], 'Недељни план č.pdf')
        message = self.send(self.coach, '', file_id=uploaded.data['id'])
        self.assertEqual(message['text'], 'Недељни план č.pdf')
        self.as_user(self.ana)
        got = self.client.get(f'/api/coach/files/{uploaded.data["id"]}/')
        self.assertTrue(got['Content-Disposition'].startswith('attachment; filename*='))
        self.assertIn("default-src 'none'", got['Content-Security-Policy'])
        # Found by name, in either script.
        found = self.client.get('/api/coach/messages/search/', {'connection_id': str(self.connection.pk), 'q': 'nedeljni plan'}).data
        self.assertEqual([m['id'] for m in found], [message['id']])

    def test_too_large_too_many_and_after_the_end(self):
        with mock.patch('coaching.chat_files.MAX_FILE_BYTES', 10):
            self.assertEqual(self.upload(self.ana, PDF, 'document', 'a.pdf').status_code, 400)
        with mock.patch('coaching.chat.MAX_DAILY_FILE_BYTES', 10):
            self.assertEqual(self.upload(self.ana, PDF, 'document', 'a.pdf').status_code, 400)
        with mock.patch('coaching.chat.MAX_PENDING_FILES', 0):
            self.assertEqual(self.upload(self.ana, PDF, 'document', 'a.pdf').status_code, 400)
        self.assertFalse(MessageFile.objects.exists())
        self.end()
        self.assertEqual(self.upload(self.ana, PDF, 'document', 'a.pdf').status_code, 409)

    def test_a_video_has_a_still_and_unsent_files_are_removed(self):
        uploaded = self.upload(self.ana, MP4, 'video', 'v.mp4', duration_ms=9000, poster=picture(size=(900, 600)))
        self.assertEqual(uploaded.status_code, 201, uploaded.data)
        self.assertEqual(self.client.get(f'/api/coach/files/{uploaded.data["id"]}/poster/')['Content-Type'], 'image/jpeg')
        left = self.upload(self.ana, PDF, 'document', 'a.pdf').data['id']
        self.send(self.ana, '', file_id=uploaded.data['id'])
        MessageFile.objects.update(created_at=timezone.now() - timedelta(days=2))
        self.assertEqual(delete_orphan_images(), 1)
        self.assertFalse(MessageFile.objects.filter(pk=left).exists())
        self.assertEqual(MessageFile.objects.count(), 1)

    def test_everything_exchanged_by_kind(self):
        self.as_user(self.ana)
        image = self.client.post('/api/coach/images/', {'file': picture(size=(60, 40))}, format='multipart').data['id']
        with_image = self.send(self.ana, '', image_id=image)
        video = self.send(self.ana, '', file_id=self.upload(self.ana, MP4, 'video', 'v.mp4').data['id'])
        documents = [self.send(self.coach, '', file_id=self.upload(self.coach, PDF, 'document', f'{n}.pdf').data['id']) for n in range(3)]
        params = {'connection_id': str(self.connection.pk)}

        def shared(**extra):
            data = self.client.get('/api/coach/messages/shared/', {**params, **extra}).data
            return [m['id'] for m in data['results']], data['more']

        self.assertEqual(shared(kind='images'), ([with_image['id']], False))
        self.assertEqual(shared(kind='videos'), ([video['id']], False))
        with mock.patch('coaching.chat.MEDIA_PAGE', 2):
            self.assertEqual(shared(kind='documents'), ([documents[2]['id'], documents[1]['id']], True))
            self.assertEqual(shared(kind='documents', before=documents[1]['id']), ([documents[0]['id']], False))
        self.assertEqual(self.client.get('/api/coach/messages/shared/', {**params, 'kind': 'x'}).status_code, 400)


class StateTests(ChatTestCase):
    def test_sent_then_delivered_then_read(self):
        message = self.send(self.ana)
        self.assertIsNone(self.state(self.ana)['other_delivered'])
        self.as_user(self.coach)
        self.client.get('/api/coach/unread/')  # the app is open somewhere
        state = self.state(self.ana)
        self.assertEqual((state['other_delivered']['id'], state['other_read']), (message['id'], None))
        self.as_user(self.coach)
        self.client.post('/api/coach/messages/read/', {'message_id': message['id']}, format='json')
        self.assertEqual(self.state(self.ana)['other_read']['id'], message['id'])

    def test_typing_shows_to_the_other_side_for_a_moment(self):
        self.as_user(self.ana)
        body = {'connection_id': str(self.connection.pk)}
        self.assertEqual(self.client.post('/api/coach/chat/typing/', body, format='json').status_code, 204)
        self.assertTrue(self.state(self.coach)['typing'])
        self.assertFalse(self.state(self.ana)['typing'])
        self.client.post('/api/coach/chat/typing/', {**body, 'typing': False}, format='json')
        self.assertFalse(self.state(self.coach)['typing'])
        CoachConnection.objects.filter(pk=self.connection.pk).update(client_typing_at=timezone.now() - timedelta(seconds=20))
        self.assertFalse(self.state(self.coach)['typing'])
        self.as_user(self.other)
        self.assertEqual(self.client.post('/api/coach/chat/typing/', body, format='json').status_code, 404)

    def test_the_version_changes_with_every_change(self):
        seen = {self.state(self.ana)['version']}
        message = self.send(self.coach)
        for change in (
            lambda: None,
            lambda: self.client.patch(f'/api/coach/messages/{message["id"]}/', {'text': 'B'}, format='json'),
            lambda: self.client.put(f'/api/coach/messages/{message["id"]}/reaction/', {'emoji': '🔥'}, format='json'),
            lambda: self.client.put(f'/api/coach/messages/{message["id"]}/reaction/', {'emoji': None}, format='json'),
            lambda: self.client.put(f'/api/coach/messages/{message["id"]}/pin/', {'pinned': True}, format='json'),
            lambda: self.client.delete(f'/api/coach/messages/{message["id"]}/'),
        ):
            self.as_user(self.coach)
            change()
            version = self.state(self.ana)['version']
            self.assertNotIn(version, seen)
            seen.add(version)

    def test_a_conversation_put_back_as_unread_until_opened(self):
        message = self.send(self.ana)
        settings = '/api/coach/chat/settings/'
        body = {'connection_id': str(self.connection.pk)}
        self.as_user(self.coach)
        self.client.post('/api/coach/messages/read/', {'message_id': message['id']}, format='json')
        self.assertEqual(self.client.get('/api/coach/unread/').data['total'], 0)
        self.assertTrue(self.client.patch(settings, {**body, 'unread': True}, format='json').data['unread'])
        self.assertEqual(self.client.get('/api/coach/unread/').data, {'total': 1, 'by_connection': {str(self.connection.pk): 1}})
        self.assertTrue(self.client.get('/api/coach/conversations/').data[0]['marked_unread'])
        self.client.post('/api/coach/messages/read/', {'message_id': message['id']}, format='json')
        self.assertEqual(self.client.get('/api/coach/unread/').data['total'], 0)
        self.as_user(self.ana)
        self.assertEqual(self.client.patch(settings, {**body, 'unread': True}, format='json').status_code, 403)


@mock.patch.dict(os.environ, VAPID_ENV)
@mock.patch('notifications.push.kick')
class ChatNotificationTests(PushTestCase):
    def test_a_muted_conversation_sends_no_push_to_that_side_only(self, _kick):
        self.subscribe(self.coach)
        self.subscribe(self.ana, 'https://fcm.googleapis.com/fcm/send/sub-2')
        body = {'connection_id': str(self.connection.pk)}
        self.as_user(self.ana)
        self.assertTrue(self.client.patch('/api/coach/chat/settings/', {**body, 'muted': True}, format='json').data['muted'])
        self.client.post('/api/coach/messages/', {**body, 'text': 'a'}, format='json')
        self.as_user(self.coach)
        self.client.post('/api/coach/messages/', {**body, 'text': 'b'}, format='json')
        self.assertEqual([m.user_id for m in PushMessage.objects.all()], [self.coach.pk])

    def test_a_push_never_says_what_was_sent(self, _kick):
        self.subscribe(self.ana)
        exercise = Exercise.objects.filter(owner__isnull=True).first()
        self.as_user(self.coach)
        body = {'connection_id': str(self.connection.pk), 'card': {'type': 'exercise', 'id': str(exercise.pk)}}
        self.assertEqual(self.client.post('/api/coach/messages/', body, format='json').status_code, 201)
        self.assertNotIn(exercise.name, json.dumps(PushMessage.objects.get().payload, ensure_ascii=False))

    def test_scheduled_messages_notify_when_they_go_out(self, _kick):
        self.subscribe(self.ana)
        item = ScheduledMessage.objects.create(connection=self.connection, text='Dobro jutro', send_at=timezone.now() - timedelta(minutes=1))
        self.assertFalse(send_due_messages())
        self.assertFalse(send_due_messages())
        self.assertEqual([m.pk for m in CoachMessage.objects.all()], [item.pk])
        self.assertEqual(PushMessage.objects.count(), 1)


class CoachToolTests(ChatTestCase):
    def test_prepared_answers_are_the_coachs_own(self):
        self.as_user(self.coach)
        reply = self.client.post('/api/coach/quick-replies/', {'title': 'Pozdrav', 'text': 'Dobrodošla!'}, format='json')
        self.assertEqual(reply.status_code, 201, reply.data)
        url = f'/api/coach/quick-replies/{reply.data["id"]}/'
        self.assertEqual(self.client.patch(url, {'text': 'Zdravo!'}, format='json').data['text'], 'Zdravo!')
        self.as_user(self.other_coach)
        self.assertEqual(self.client.get('/api/coach/quick-replies/').data, [])
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.as_user(self.ana)
        self.assertEqual(self.client.get('/api/coach/quick-replies/').status_code, 403)
        self.as_user(self.coach)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertFalse(QuickReply.objects.exists())

    def schedule(self, **changes):
        self.as_user(self.coach)
        return self.client.post('/api/coach/scheduled/', {
            'id': str(uuid4()), 'connection_id': str(self.connection.pk), 'text': 'Sutra trening',
            'send_at': (timezone.now() + timedelta(hours=2)).isoformat(), **changes,
        }, format='json')

    def test_a_scheduled_message_waits_and_is_sent_once(self):
        ident = str(uuid4())
        self.assertEqual(self.schedule(id=ident).status_code, 201)
        self.assertEqual(self.schedule(id=ident).status_code, 200)
        self.assertEqual(self.state(self.coach)['scheduled'], 1)
        # The client learns nothing of it before its time.
        self.assertEqual((self.state(self.ana)['scheduled'], self.messages(self.ana)), (0, []))
        self.assertEqual(self.client.get('/api/coach/scheduled/').status_code, 403)
        self.assertIsNotNone(next_message_due())
        ScheduledMessage.objects.update(send_at=timezone.now() - timedelta(seconds=1))
        self.as_user(self.ana)
        # Opening the app is enough: the poll sends it and already counts it.
        self.assertEqual(self.client.get('/api/coach/unread/').data['total'], 1)
        [message] = self.messages(self.ana)
        self.assertEqual((message['id'], message['body'], message['sender_id']), (ident, 'Sutra trening', str(self.coach.pk)))
        self.assertFalse(ScheduledMessage.objects.exists())
        self.assertIsNone(next_message_due())

    def test_scheduling_checks_the_time_and_can_be_changed_or_cancelled(self):
        self.assertEqual(self.schedule(send_at=(timezone.now() - timedelta(minutes=1)).isoformat()).status_code, 400)
        self.assertEqual(self.schedule(send_at=(timezone.now() + timedelta(days=200)).isoformat()).status_code, 400)
        item = self.schedule().data
        url = f'/api/coach/scheduled/{item["id"]}/'
        self.assertEqual(self.client.patch(url, {'text': 'Izmenjeno'}, format='json').data['text'], 'Izmenjeno')
        self.as_user(self.other_coach)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.as_user(self.coach)
        self.assertEqual(self.client.delete(url).status_code, 204)

    def test_the_end_of_the_collaboration_cancels_what_was_scheduled(self):
        self.schedule()
        self.assertEqual(self.client.delete(f'/api/coach/clients/{self.ana.pk}/').status_code, 204)
        self.assertFalse(ScheduledMessage.objects.exists())
        self.assertEqual(self.schedule().status_code, 409)

    def test_one_message_to_several_clients_separately_and_once(self):
        maja = self.user('chat-maja@example.test')
        second = CoachConnection.objects.create(coach=self.coach, client=maja)
        body = {'id': str(uuid4()), 'text': 'Teretana ne radi sutra', 'client_ids': [str(self.ana.pk), str(maja.pk)]}
        self.as_user(self.coach)
        self.assertEqual(self.client.post('/api/coach/messages/bulk/', body, format='json').data, {'sent': 2})
        self.assertEqual(self.client.post('/api/coach/messages/bulk/', body, format='json').status_code, 200)
        self.assertEqual(CoachMessage.objects.count(), 2)
        self.assertEqual({m.connection_id for m in CoachMessage.objects.all()}, {self.connection.pk, second.pk})
        self.assertEqual(self.client.post('/api/coach/messages/bulk/', {**body, 'text': 'Drugo'}, format='json').status_code, 400)
        found = self.client.get('/api/coach/messages/search/', {'connection_id': str(second.pk), 'q': 'teretana'}).data
        self.assertEqual(len(found), 1)
        # Somebody else's client: nobody gets anything.
        response = self.client.post('/api/coach/messages/bulk/', {'id': str(uuid4()), 'text': 'x', 'client_ids': [str(self.ana.pk), str(self.other.pk)]}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(CoachMessage.objects.count(), 2)
        self.as_user(self.ana)
        self.assertEqual(self.client.post('/api/coach/messages/bulk/', body, format='json').status_code, 403)


class CardTests(ChatTestCase):
    def setUp(self):
        super().setUp()
        self.shared = Exercise.objects.filter(owner__isnull=True, is_draft=False).first()
        self.private = Exercise.objects.create(
            owner=self.coach, slug='card-own', name='Moja vežba', equipment=Exercise.Equipment.BARBELL,
            measurement=Exercise.Measurement.WEIGHT_REPS, muscle=Exercise.Muscle.CHEST,
        )

    def options(self, user, kind, status=200, **extra):
        self.as_user(user)
        response = self.client.get('/api/coach/chat/cards/', {'type': kind, 'connection_id': str(self.connection_of(user).pk), **extra})
        self.assertEqual(response.status_code, status, response.data)
        return response.data

    def card(self, user, kind, ident, status=201):
        data = self.send(user, '', status=status, card={'type': kind, 'id': str(ident)})
        return data['card'] if status == 201 else data

    def test_an_exercise_opens_for_both_sides(self):
        card = self.card(self.coach, 'exercise', self.shared.pk)
        self.assertEqual((card['coach_id'], card['client_id'], card['name']), (str(self.shared.pk), str(self.shared.pk), self.shared.name))
        self.assertIn(str(self.private.pk), [o['id'] for o in self.options(self.coach, 'exercise', q='moja vezba')])
        copy = Exercise.objects.get(pk=self.card(self.coach, 'exercise', self.private.pk)['client_id'])
        self.assertEqual((copy.owner_id, copy.source_exercise_id), (self.ana.pk, self.private.pk))
        # The client cannot reach the coach's own, nor send it.
        self.assertNotIn(str(self.private.pk), [o['id'] for o in self.options(self.ana, 'exercise', q='moja vezba')])
        self.card(self.ana, 'exercise', self.private.pk, status=400)

    def test_a_workout_from_the_coach_is_the_clients_copy_and_a_retry_makes_one(self):
        routine = Routine.objects.create(owner=self.coach, name='Noge A')
        item = RoutineExercise.objects.create(routine=routine, exercise=self.private, position=0)
        RoutineSet.objects.create(routine_exercise=item, position=0, reps_min=8, reps_max=10)
        Routine.objects.create(owner=self.coach, name='Prazan')
        self.assertEqual([o['name'] for o in self.options(self.coach, 'workout')], ['Noge A'])
        body = {'id': str(uuid4()), 'text': '', 'connection_id': str(self.connection.pk), 'card': {'type': 'workout', 'id': str(routine.pk)}}
        self.as_user(self.coach)
        first = self.client.post('/api/coach/messages/', body, format='json')
        self.assertEqual((first.status_code, self.client.post('/api/coach/messages/', body, format='json').status_code), (201, 200))
        copy = Routine.objects.get(owner=self.ana)
        self.assertEqual((first.data['card']['client_id'], first.data['card']['exercises']), (str(copy.pk), 1))
        self.assertEqual(CoachAssignment.objects.count(), 1)

    def test_a_workout_from_the_client_is_one_he_did(self):
        now = timezone.now()
        done = WorkoutSession.objects.create(owner=self.ana, name='Leđa', started_at=now - timedelta(minutes=61), finished_at=now)
        card = self.card(self.ana, 'workout', done.pk)
        self.assertEqual((card['coach_id'], card['name'], card['minutes']), (str(done.pk), 'Leđa', 61))
        theirs = WorkoutSession.objects.create(owner=self.other, name='Tuđi', started_at=now - timedelta(hours=1), finished_at=now)
        self.card(self.ana, 'workout', theirs.pk, status=400)

    def test_a_meal_from_the_coach_is_copied_with_his_own_foods_as_numbers(self):
        shared = Food.published().first()
        own = Food.objects.create(owner=self.coach, source='custom', name='Moj šejk', kcal=200, protein_g=20)
        meal = SavedMeal.objects.create(owner=self.coach, name='Doručak')
        SavedMealItem.objects.create(saved_meal=meal, position=0, food=shared, grams=100)
        SavedMealItem.objects.create(saved_meal=meal, position=1, food=own, grams=150)
        card = self.card(self.coach, 'meal', meal.pk)
        self.assertEqual(card['kcal'], str(round(shared.kcal + 300)))
        copy = SavedMeal.objects.get(owner=self.ana)
        first, second = copy.items.all()
        self.assertEqual((card['client_id'], first.food_id, second.food_id, second.name, second.kcal), (str(copy.pk), shared.pk, None, 'Moj šejk', 300))

    def test_a_meal_from_the_client_is_what_he_ate(self):
        today = timezone.localdate()
        for name, kcal in (('Piletina', 300), ('Pirinač', 200)):
            MealEntry.objects.create(owner=self.ana, date=today, meal='lunch', name=name, kcal=kcal, grams=150)
        [option] = self.options(self.ana, 'meal')
        card = self.card(self.ana, 'meal', option['id'])
        self.assertEqual((card['meal'], card['kcal'], [i['name'] for i in card['items']]), ('lunch', '500', ['Piletina', 'Pirinač']))
        self.card(self.ana, 'meal', 'nonsense', status=400)

    def test_measurements_follow_consent_and_only_the_client_sends_the_value(self):
        row = Measurement.objects.create(user=self.ana, kind='weight', value='71.50', measured_on=timezone.localdate())
        self.assertEqual(self.options(self.coach, 'measurement'), [])
        self.card(self.coach, 'measurement', row.pk, status=400)
        CoachConnection.objects.filter(pk=self.connection.pk).update(share_measurements=True)
        self.assertNotIn('value', self.card(self.coach, 'measurement', row.pk))
        card = self.card(self.ana, 'measurement', row.pk)
        self.assertEqual((card['value'], card['unit']), ('71.5', 'kg'))

    def test_a_progress_photo_is_seen_through_the_message(self):
        photo = ProgressPhoto.objects.create(user=self.ana, taken_on=timezone.localdate(), data=b'jpeg', width=1, height=1, size=4)
        message = self.send(self.ana, '', card={'type': 'photo', 'id': str(photo.pk)})
        url = f'/api/coach/messages/{message["id"]}/photo/'
        # He sent it himself: his coach sees this one, without the consent for all of them.
        for user, status in ((self.ana, 200), (self.coach, 200), (self.other, 404), (self.other_coach, 404)):
            self.as_user(user)
            self.assertEqual(self.client.get(url).status_code, status)
        self.as_user(self.coach)
        self.assertEqual(self.client.get(f'/api/coach/clients/{self.ana.pk}/photos/{photo.pk}/image/').status_code, 404)
        # Sent by the coach: only while the client shares measurements.
        CoachConnection.objects.filter(pk=self.connection.pk).update(share_measurements=True)
        by_coach = self.send(self.coach, '', card={'type': 'photo', 'id': str(photo.pk)})
        url = f'/api/coach/messages/{by_coach["id"]}/photo/'
        self.assertEqual(self.client.get(url).status_code, 200)
        CoachConnection.objects.filter(pk=self.connection.pk).update(share_measurements=False)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_bookings_weeks_foods_and_plans(self):
        start = timezone.now() + timedelta(days=1)
        booking = Booking.objects.create(coach=self.coach, client=self.ana, connection=self.connection, type_name='Personalni', type_mode='in_person',
                                         starts_at=start, ends_at=start + timedelta(hours=1), status=Booking.Status.CONFIRMED, created_by='coach')
        self.assertEqual(self.card(self.ana, 'booking', booking.pk)['name'], 'Personalni')
        week = self.options(self.coach, 'week')[1]
        self.assertEqual(self.card(self.coach, 'week', week['id'])['date'], week['date'])
        self.card(self.ana, 'week', '2020-01-06', status=400)
        food = self.options(self.ana, 'food', q='јаје')
        self.assertTrue(food)
        self.assertEqual(self.card(self.ana, 'food', food[0]['id'])['name'], food[0]['name'])
        self.assertEqual((self.options(self.ana, 'program'), self.options(self.ana, 'nutrition_plan')), ([], []))
        self.options(self.ana, 'nothing', status=400)

    def test_the_program_and_the_meal_plan_in_force(self):
        today = timezone.localdate()
        plan = ClientPlan.objects.create(connection=self.connection)
        routine = Routine.objects.create(owner=self.ana, name='Dan A')
        versions = {}
        for name, start in (('Stari', today - timedelta(days=60)), ('Snaga', today - timedelta(days=7)), ('Sledeći', today + timedelta(days=7))):
            versions[name] = ClientPlanVersion.objects.create(plan=plan, valid_from=start, name=name, program_weeks=4)
            ClientPlanDay.objects.create(version=versions[name], weekday=0, week=1, routine=routine, prescription={'name': 'Dan A', 'exercises': []})
        for user in (self.coach, self.ana):
            self.assertEqual([o['name'] for o in self.options(user, 'program')], ['Snaga', 'Sledeći'])
        card = self.card(self.coach, 'program', versions['Snaga'].pk)
        self.assertEqual((card['client_id'], card['weeks']), (str(versions['Snaga'].pk), 4))
        self.card(self.coach, 'program', versions['Stari'].pk, status=400)

        food = Food.published().first()
        assignment = WeeklyNutritionAssignment.objects.create(
            connection=self.connection, week_start=today - timedelta(days=today.weekday()), revision=uuid4(),
            items=[{'weekday': 0, 'meal': 'lunch', 'food_id': str(food.pk), 'grams': '150', 'portion_name': ''}],
        )
        self.assertEqual(self.options(self.coach, 'nutrition_plan'), [])  # only with the client's consent
        CoachConnection.objects.filter(pk=self.connection.pk).update(coach_sets_nutrition=True)
        self.assertEqual(self.card(self.coach, 'nutrition_plan', assignment.pk)['date'], today.isoformat())

    def test_a_card_and_a_file_do_not_go_in_one_message(self):
        file_id = self.upload(self.ana, PDF, 'document', 'a.pdf').data['id']
        self.send(self.ana, 'x', status=400, file_id=file_id, card={'type': 'exercise', 'id': str(self.shared.pk)})
