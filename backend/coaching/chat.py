"""The conversation beyond sending and reading it: changing and deleting a message, reactions, pins,
search, shared files, what the other side is doing right now, and the coach's writing tools.

Who may do what is decided on every request, under the collaboration's lock for every write, as in
views.py. An ended collaboration is an archive: everything can be read and nothing changed.
"""

from datetime import timedelta
from uuid import uuid5

from django.db import connection as database
from django.db import transaction
from django.db.models import Count, Max, Q, Sum
from django.http import HttpResponse
from django.utils import timezone
from django.utils.http import content_disposition_header
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from core.text import normalize_search
from core.views import require_object_body
from notifications.push import request_handoff
from progress.models import ProgressPhoto

from . import cards
from .chat_files import MAX_DURATION_MS, POSTER_SIDE, read_upload, read_waveform
from .inbox import mark_delivered
from .media import process_image
from .models import CoachConnection, CoachMessage, MessageFile, MessageReaction, QuickReply, ScheduledMessage
from .views import (
    IMAGE_HEADERS, UPLOAD_LOCK, CollaborationEnded, active_connections, coach_only, connection_for_messages, image_response,
    message_summary, messages_query, notify_message, parse_uuid, user_lock_key,
)

EDIT_WINDOW = timedelta(hours=24)
MAX_PINNED = 20
MAX_SEARCH_RESULTS = 50
MEDIA_PAGE = 60
# "Is typing" is shown this long after the last sign of it (the app repeats it every 3 s).
TYPING_FOR = timedelta(seconds=7)
MAX_QUICK_REPLIES = 50
MAX_SCHEDULED = 50
MAX_SCHEDULE_AHEAD = timedelta(days=90)
MAX_BULK_CLIENTS = 100
# Per person and day: files live in the database.
MAX_PENDING_FILES = 10
MAX_DAILY_FILES = 40
MAX_DAILY_FILE_BYTES = 25 * 1024 * 1024


def side_of(connection, user) -> str:
    return 'coach' if connection.coach_id == user.pk else 'client'


# ---- one message --------------------------------------------------------------------------------

def message_for_change(request, pk):
    """The message with its collaboration locked, for either of its two people, while it lasts."""
    connection_id = CoachMessage.objects.filter(
        Q(connection__coach=request.user) | Q(connection__client=request.user), pk=pk,
    ).values_list('connection_id', flat=True).first()
    if connection_id is None:
        raise NotFound()
    connection = CoachConnection.objects.select_for_update().get(pk=connection_id)
    if connection.ended_at is not None:
        raise CollaborationEnded()
    message = messages_query().get(pk=pk)
    if message.deleted_at is not None:
        raise ValidationError({'detail': _('This message was deleted.')})
    return message


def own_message_for_change(request, pk):
    message = message_for_change(request, pk)
    if message.sender_id != request.user.pk:
        raise PermissionDenied(_('Only who wrote a message can change it.'))
    return message


class EditSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=800, trim_whitespace=True)


class MessageView(APIView):
    @transaction.atomic
    def patch(self, request, pk):
        """Change the words of one's own message; the other side sees that it was edited."""
        serializer = EditSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        message = own_message_for_change(request, pk)
        text = serializer.validated_data['text']
        if message.text != text:
            if not message.text:
                raise ValidationError({'detail': _('This message has no text to edit.')})
            if message.created_at < timezone.now() - EDIT_WINDOW:
                raise ValidationError({'detail': _('A message can be edited for 24 hours after it is sent.')})
            message.text, message.edited_at = text, timezone.now()
            message.save(update_fields=['text', 'edited_at'])
        return Response(message_summary(message))

    @transaction.atomic
    def delete(self, request, pk):
        """Delete one's own message for both sides: its place stays, everything in it is gone."""
        message = own_message_for_change(request, pk)
        image, file = message.image, message.file
        message.reactions.all().delete()
        message.text, message.card, message.image, message.file = '', None, None, None
        message.workout, message.reply_to, message.pinned_at, message.edited_at = None, None, None, None
        message.deleted_at = timezone.now()
        message.save()
        for attachment in (image, file):
            if attachment is not None:
                attachment.delete()
        # Whoever quoted it shows it as deleted too.
        CoachMessage.objects.filter(reply_to=message).update(updated_at=timezone.now())
        return Response(message_summary(messages_query().get(pk=pk)))


class ReactionSerializer(serializers.Serializer):
    emoji = serializers.ChoiceField(choices=MessageReaction.EMOJI, allow_null=True)


class MessageReactionView(APIView):
    """This person's reaction to a message: {emoji}, or null to take it back."""

    @transaction.atomic
    def put(self, request, pk):
        serializer = ReactionSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        message = message_for_change(request, pk)
        emoji = serializer.validated_data['emoji']
        if emoji is None:
            message.reactions.filter(user=request.user).delete()
        else:
            MessageReaction.objects.update_or_create(message=message, user=request.user, defaults={'emoji': emoji})
        CoachMessage.objects.filter(pk=pk).update(updated_at=timezone.now())
        return Response(message_summary(messages_query().get(pk=pk)))


class PinSerializer(serializers.Serializer):
    pinned = serializers.BooleanField()


class MessagePinView(APIView):
    """Pin a message for both sides, or unpin it."""

    @transaction.atomic
    def put(self, request, pk):
        serializer = PinSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        message = message_for_change(request, pk)
        pinned = serializer.validated_data['pinned']
        if pinned != (message.pinned_at is not None):
            if pinned and CoachMessage.objects.filter(connection=message.connection_id, pinned_at__isnull=False).count() >= MAX_PINNED:
                raise ValidationError({'detail': _('Unpin a message before pinning another one.')})
            message.pinned_at = timezone.now() if pinned else None
            message.save(update_fields=['pinned_at'])
        return Response(message_summary(message))


class MessagePhotoView(APIView):
    """The progress photo of a card. Sent by the client, it is part of his message; sent by the
    coach, it is seen only while the client shares his measurements."""

    def get(self, request, pk):
        message = CoachMessage.objects.select_related('connection').filter(
            Q(connection__coach=request.user) | Q(connection__client=request.user), pk=pk, card__type='photo',
        ).first()
        if message is None:
            raise NotFound()
        connection, card = message.connection, message.card
        if card['by_coach'] and request.user.pk == connection.coach_id and not (connection.share_measurements and connection.ended_at is None):
            raise NotFound()
        data = ProgressPhoto.objects.filter(pk=card['client_id'], user=connection.client_id).values_list('data', flat=True).first()
        if data is None:
            raise NotFound()
        return image_response(data)


# ---- finding things -----------------------------------------------------------------------------

class MessageSearchView(APIView):
    """Messages with every word of ?q=, newest first: accents and script do not matter."""

    def get(self, request):
        connection = connection_for_messages(request)
        words = normalize_search(request.query_params.get('q', '')[:200]).split()
        if not words:
            return Response([])
        rows = messages_query().filter(connection=connection, deleted_at__isnull=True)
        for word in words:
            rows = rows.filter(search_text__contains=word)
        return Response([message_summary(m) for m in rows.order_by('-created_at', '-id')[:MAX_SEARCH_RESULTS]])


class PinnedMessagesView(APIView):
    def get(self, request):
        connection = connection_for_messages(request)
        rows = messages_query().filter(connection=connection, pinned_at__isnull=False).order_by('-pinned_at', '-id')
        return Response([message_summary(m) for m in rows])


class SharedFilesView(APIView):
    """Everything exchanged of one kind, newest first: ?kind=images|videos|documents, &before=<message id>."""

    KINDS = {
        'images': Q(image__isnull=False) | Q(card__type='photo'),
        'videos': Q(file__kind=MessageFile.Kind.VIDEO),
        'documents': Q(file__kind=MessageFile.Kind.DOCUMENT),
    }

    def get(self, request):
        connection = connection_for_messages(request)
        kind = self.KINDS.get(request.query_params.get('kind', ''))
        if kind is None:
            raise ValidationError({'kind': _('Invalid choice.')})
        rows = messages_query().filter(kind, connection=connection)
        if request.query_params.get('before'):
            last = CoachMessage.objects.filter(connection=connection, pk=parse_uuid(request.query_params['before'], 'before')).first()
            if last is None:
                raise ValidationError({'before': 'Invalid message cursor.'})
            rows = rows.filter(Q(created_at__lt=last.created_at) | Q(created_at=last.created_at, pk__lt=last.pk))
        items = list(rows.order_by('-created_at', '-id')[:MEDIA_PAGE + 1])
        return Response({'results': [message_summary(m) for m in items[:MEDIA_PAGE]], 'more': len(items) > MEDIA_PAGE})


# ---- files --------------------------------------------------------------------------------------

class FileUploadSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=MessageFile.Kind.choices)
    name = serializers.CharField(max_length=300, required=False, default='', allow_blank=True)
    duration_ms = serializers.IntegerField(min_value=0, required=False)
    waveform = serializers.CharField(max_length=1000, required=False, default='', allow_blank=True)


class MessageFilesView(APIView):
    """Upload a voice message, a video or a document for the next message (as pictures are)."""

    parser_classes = [MultiPartParser]

    def post(self, request):
        relation = connection_for_messages(request)
        if relation.ended_at is not None:
            raise CollaborationEnded()
        meta = FileUploadSerializer(data=request.data)
        meta.is_valid(raise_exception=True)
        kind = meta.validated_data['kind']
        self.check_quota(request.user)
        # The slow part (reading, decoding the still) runs before taking any lock.
        fields = read_upload(request.FILES.get('file'), kind, meta.validated_data['name'])
        if kind != MessageFile.Kind.DOCUMENT and meta.validated_data.get('duration_ms') is not None:
            fields['duration_ms'] = min(meta.validated_data['duration_ms'], MAX_DURATION_MS)
        if kind == MessageFile.Kind.VOICE:
            fields['waveform'] = read_waveform(meta.validated_data['waveform'])
        if kind == MessageFile.Kind.VIDEO and request.FILES.get('poster'):
            fields['poster'] = process_image(request.FILES['poster'], POSTER_SIDE)[0]
        with transaction.atomic():
            # The same order and the same lock per person as a picture's upload.
            with database.cursor() as cursor:
                cursor.execute('SELECT pg_advisory_xact_lock(%s, %s)', [UPLOAD_LOCK, user_lock_key(request.user.pk)])
            connection = CoachConnection.objects.select_for_update().filter(pk=relation.pk).first()
            if connection is None or connection.ended_at is not None:
                raise CollaborationEnded()
            self.check_quota(request.user, fields['size'])
            file = MessageFile.objects.create(connection=connection, uploader=request.user, **fields)
        return Response({'id': str(file.id), 'kind': file.kind, 'name': file.name, 'size': file.size}, status=status.HTTP_201_CREATED)

    @staticmethod
    def check_quota(user, adding=0):
        recent = MessageFile.objects.filter(uploader=user, created_at__gte=timezone.now() - timedelta(days=1))
        if recent.filter(message__isnull=True).count() >= MAX_PENDING_FILES:
            raise ValidationError({'file': _('Too many unsent files. Send or wait a day.')})
        totals = recent.aggregate(n=Count('id'), size=Sum('size'))
        if totals['n'] >= MAX_DAILY_FILES or (totals['size'] or 0) + adding > MAX_DAILY_FILE_BYTES:
            raise ValidationError({'file': _('You have sent many files today. Try again tomorrow.')})


def visible_file(request, pk):
    """The conversation's two people; before it is sent, only who uploaded it (as with pictures)."""
    return MessageFile.objects.filter(
        Q(connection__coach=request.user) | Q(connection__client=request.user), pk=pk,
    ).filter(Q(message__isnull=False) | Q(uploader=request.user))


class MessageFileView(APIView):
    def get(self, request, pk):
        file = visible_file(request, pk).defer('poster').first()
        if file is None:
            raise NotFound()
        response = HttpResponse(bytes(file.data), content_type=file.content_type)
        for name, value in IMAGE_HEADERS.items():
            response[name] = value
        if file.kind == MessageFile.Kind.DOCUMENT:
            response['Content-Disposition'] = content_disposition_header(True, file.name)
        return response


class MessageFilePosterView(APIView):
    def get(self, request, pk):
        poster = visible_file(request, pk).values_list('poster', flat=True).first()
        if poster is None:
            raise NotFound()
        return image_response(poster)


# ---- the conversation right now -------------------------------------------------------------------

def cursor(connection, side, what):
    at = getattr(connection, f'{side}_{what}_at')
    return {'at': at, 'id': str(getattr(connection, f'{side}_{what}_id'))} if at else None


class ChatLiveView(APIView):
    """Asked every few seconds by an open conversation, so it has its own (per minute) limit and
    never uses up the day's requests of the rest of the app."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'chat_live'


class ChatStateView(ChatLiveView):
    """A light look at one conversation: `version` changes when any message in it did (then the app
    loads them), how far the other side has got, and whether it is typing."""

    def get(self, request):
        connection = connection_for_messages(request)
        mark_delivered(request.user, [connection])
        mine = side_of(connection, request.user)
        other = 'client' if mine == 'coach' else 'coach'
        typing_at = getattr(connection, f'{other}_typing_at')
        return Response({
            'connection_id': str(connection.pk),
            'ended': connection.ended_at is not None,
            'version': connection.messages.aggregate(at=Max('updated_at'))['at'],
            'typing': connection.ended_at is None and typing_at is not None and typing_at > timezone.now() - TYPING_FOR,
            'read': cursor(connection, mine, 'read'),
            'other_read': cursor(connection, other, 'read'),
            'other_delivered': cursor(connection, other, 'delivered'),
            'muted': getattr(connection, f'{mine}_muted'),
            'pinned': connection.messages.filter(pinned_at__isnull=False).count(),
            'scheduled': connection.scheduled_messages.count() if mine == 'coach' else 0,
        })


class ChatTypingView(ChatLiveView):
    def post(self, request):
        require_object_body(request)
        connection = connection_for_messages(request)
        if connection.ended_at is None:
            field = f'{side_of(connection, request.user)}_typing_at'
            # Sent with the message or after clearing the field: {"typing": false}.
            at = None if request.data.get('typing') is False else timezone.now()
            CoachConnection.objects.filter(pk=connection.pk).update(**{field: at})
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChatSettingsSerializer(serializers.Serializer):
    muted = serializers.BooleanField(required=False)
    unread = serializers.BooleanField(required=False)


class ChatSettingsView(APIView):
    """One side's own settings of a conversation: {muted}, and for the coach {unread: true}."""

    def patch(self, request):
        serializer = ChatSettingsSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        connection = connection_for_messages(request)
        side = side_of(connection, request.user)
        changes = {}
        if 'muted' in serializer.validated_data:
            changes[f'{side}_muted'] = serializer.validated_data['muted']
        if 'unread' in serializer.validated_data:
            if side != 'coach':
                raise PermissionDenied('Only coach accounts can perform this action.')
            changes['coach_marked_unread'] = serializer.validated_data['unread']
        if changes:
            CoachConnection.objects.filter(pk=connection.pk).update(**changes)
            connection.refresh_from_db(fields=list(changes))
        return Response({'muted': getattr(connection, f'{side}_muted'), 'unread': side == 'coach' and connection.coach_marked_unread})


class ChatCardsView(APIView):
    """What this person can send of ?type= as a card, narrowed by ?q=."""

    def get(self, request):
        kind = request.query_params.get('type')
        if kind not in cards.KINDS:
            raise ValidationError({'type': _('Invalid choice.')})
        connection = connection_for_messages(request)
        if connection.ended_at is not None:
            raise CollaborationEnded()
        return Response(cards.options(connection, request.user, kind, request.query_params.get('q', '')[:100]))


# ---- the coach's writing tools --------------------------------------------------------------------

class QuickReplySerializer(serializers.ModelSerializer):
    title = serializers.CharField(max_length=60, allow_blank=True, required=False)
    text = serializers.CharField(max_length=800)

    class Meta:
        model = QuickReply
        fields = ['id', 'title', 'text']


class QuickRepliesView(APIView):
    def get(self, request):
        coach_only(request)
        return Response(QuickReplySerializer(QuickReply.objects.filter(coach=request.user), many=True).data)

    def post(self, request):
        coach_only(request)
        serializer = QuickReplySerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        if QuickReply.objects.filter(coach=request.user).count() >= MAX_QUICK_REPLIES:
            raise ValidationError({'detail': _('Delete a prepared answer before adding another one.')})
        serializer.save(coach=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class QuickReplyView(APIView):
    def _find(self, request, pk):
        coach_only(request)
        reply = QuickReply.objects.filter(coach=request.user, pk=pk).first()
        if reply is None:
            raise NotFound()
        return reply

    def patch(self, request, pk):
        serializer = QuickReplySerializer(self._find(request, pk), data=require_object_body(request), partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        self._find(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ScheduledSerializer(serializers.ModelSerializer):
    # Made by the app: a repeated request never schedules the message twice.
    id = serializers.UUIDField(required=False)
    text = serializers.CharField(max_length=800)

    class Meta:
        model = ScheduledMessage
        fields = ['id', 'text', 'send_at']

    def validate_send_at(self, value):
        now = timezone.now()
        if value <= now:
            raise serializers.ValidationError(_('Choose a time in the future.'))
        if value > now + MAX_SCHEDULE_AHEAD:
            raise serializers.ValidationError(_('Choose a time within 90 days.'))
        return value


class ScheduledMessagesView(APIView):
    def get(self, request):
        coach_only(request)
        connection = connection_for_messages(request)
        return Response(ScheduledSerializer(connection.scheduled_messages.all(), many=True).data)

    @transaction.atomic
    def post(self, request):
        require_object_body(request)
        coach_only(request)
        relation = connection_for_messages(request)
        serializer = ScheduledSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        connection = CoachConnection.objects.select_for_update().get(pk=relation.pk)
        if connection.ended_at is not None:
            raise CollaborationEnded()
        ident = serializer.validated_data.get('id')
        if ident:
            existing = ScheduledMessage.objects.filter(pk=ident).first()
            if existing is not None and existing.connection_id == connection.pk:
                return Response(ScheduledSerializer(existing).data)
            if existing is not None or CoachMessage.objects.filter(pk=ident).exists():
                raise ValidationError({'id': 'This message ID is already in use.'})
        if connection.scheduled_messages.count() >= MAX_SCHEDULED:
            raise ValidationError({'detail': _('Too many scheduled messages in this conversation.')})
        serializer.save(connection=connection)
        request_handoff()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class ScheduledMessageView(APIView):
    def _find(self, request, pk):
        coach_only(request)
        connection_id = ScheduledMessage.objects.filter(pk=pk, connection__coach=request.user).values_list('connection_id', flat=True).first()
        if connection_id is None:
            raise NotFound()
        # The lock sending takes: a message being sent right now is either changed before it, or gone.
        CoachConnection.objects.select_for_update().get(pk=connection_id)
        item = ScheduledMessage.objects.filter(pk=pk).first()
        if item is None:
            raise NotFound()
        return item

    @transaction.atomic
    def patch(self, request, pk):
        body = {k: v for k, v in require_object_body(request).items() if k in ('text', 'send_at')}
        serializer = ScheduledSerializer(self._find(request, pk), data=body, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        request_handoff()
        return Response(serializer.data)

    @transaction.atomic
    def delete(self, request, pk):
        self._find(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class BulkSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    text = serializers.CharField(max_length=800)
    client_ids = serializers.ListField(child=serializers.UUIDField(), min_length=1, max_length=MAX_BULK_CLIENTS)


class BulkMessageView(APIView):
    """The same words to several clients, each in his own conversation: nobody sees who else got it."""

    @transaction.atomic
    def post(self, request):
        coach_only(request)
        serializer = BulkSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        wanted = set(data['client_ids'])
        # Locked in one order, so two such requests never wait for each other in a circle.
        connections = list(
            active_connections().select_for_update(of=('self',)).select_related('client__profile', 'coach__profile')
            .filter(coach=request.user, client_id__in=wanted).order_by('pk')
        )
        if len(connections) != len(wanted):
            raise ValidationError({'client_ids': _('One of the clients is no longer yours. Choose again.')})
        # One ID per conversation, made from the request's: a repeated request sends nothing twice.
        ids = {connection.pk: uuid5(data['id'], str(connection.pk)) for connection in connections}
        sent = {m.pk: m for m in CoachMessage.objects.filter(pk__in=ids.values())}
        if any(m.text != data['text'] and m.edited_at is None and m.deleted_at is None for m in sent.values()):
            raise ValidationError({'id': 'This message ID has different content or destination.'})
        fresh = [
            (connection, CoachMessage(id=ids[connection.pk], connection=connection, sender=request.user, text=data['text']).set_search_text())
            for connection in connections if ids[connection.pk] not in sent
        ]
        CoachMessage.objects.bulk_create([message for _connection, message in fresh])
        for connection, message in fresh:
            notify_message(connection, request.user, message)
        return Response({'sent': len(connections)}, status=status.HTTP_201_CREATED if fresh else status.HTTP_200_OK)
