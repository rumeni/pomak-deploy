"""Small, permission-scoped coach/client API. All access checks run on every request.

A collaboration (CoachConnection) is active until either side ends it; then it stays as an
archive: both sides can still read the conversation (and the coach his notes), nobody can write,
and the coach loses access to the client's data. Response fields of the first version are kept,
so older Android builds keep working.
"""

from collections import Counter
from datetime import timedelta
from uuid import UUID

from django.db import IntegrityError, transaction
from django.db import connection as connection_db
from django.http import HttpResponse
from django.db.models import Count, Max, Q, Sum
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.text import format_lazy
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from nutrition.models import MealEntry
from progress.models import Goal, Measurement
from progress.streak import FALLBACK_ZONE, local_day, monday_of, valid_workouts_of
from training.models import WorkoutSession
from training.readiness import readiness_answers, readiness_score
from core.views import require_object_body

from .models import (
    CoachPhoto,
    ExerciseInstruction,
    MessageFile,
    MessageImage,
    CoachAssignment, CoachConnection, CoachInvitation, CoachMessage, CoachNote, CoachProfile, CoachTask,
    ConnectionRequest,
)
from .plans import assignable_routine, copy_routine
from notifications.models import PushMessage
from notifications.push import notify, poll_kick, push_enabled, request_handoff

from .cards import KINDS as CARD_KINDS
from .cards import build as build_card
from .inbox import mark_delivered, mark_read, unread_counts
from .media import MESSAGE_SIDE, PHOTO_SIDE, process_image
from .facts import pauses_with_last
from .tasks import FACT_KINDS, active_of, lock_active, open_now, shown_tasks, sync_tasks, visible_tasks


MAX_ACTIVE_INVITES = 5
MAX_MESSAGES_RETURNED = 80
MAX_CLIENT_WORKOUTS = 12
MAX_NOTES_PER_CLIENT = 200
SNOOZE_DAYS = (1, 3, 7)


class CollaborationEnded(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = _('This collaboration has ended. The conversation can be read, but not continued.')
    default_code = 'collaboration_ended'


def coach_only(request):
    if not request.user.profile.is_coach:
        raise PermissionDenied('Only coach accounts can perform this action.')


def client_only(request):
    if request.user.profile.is_coach:
        raise PermissionDenied('A coach account cannot connect as a client.')


def active_connections():
    return CoachConnection.objects.filter(ended_at__isnull=True)


def connection_for_coach(request, client_id):
    coach_only(request)
    connection = active_connections().select_related('client__profile', 'coach__profile').filter(
        coach=request.user, client_id=client_id,
    ).first()
    if connection is None:
        raise NotFound()
    return connection


def parse_uuid(raw, field):
    try:
        return serializers.UUIDField().run_validation(raw)
    except serializers.ValidationError as error:
        raise ValidationError({field: error.detail}) from None


def participant_connection(request, connection_id):
    """Any collaboration (active or ended) the user is part of."""
    connection = CoachConnection.objects.select_related('coach__profile', 'client__profile').filter(
        Q(coach=request.user) | Q(client=request.user), pk=connection_id,
    ).first()
    if connection is None:
        raise NotFound()
    return connection


def connection_for_messages(request):
    # An ended collaboration is addressed by its ID (read-only archive).
    has_body = request.method in ('POST', 'PATCH')
    raw_connection = request.query_params.get('connection_id') or (
        request.data.get('connection_id') if has_body else None
    )
    if raw_connection:
        return participant_connection(request, parse_uuid(raw_connection, 'connection_id'))
    if request.user.profile.is_coach:
        # GET has no JSON body contract; POST validates an object first.
        raw_id = request.query_params.get('client_id') or (
            request.data.get('client_id') if has_body else None
        )
        if not raw_id:
            raise ValidationError({'client_id': 'Select a client.'})
        return connection_for_coach(request, parse_uuid(raw_id, 'client_id'))
    connection = active_connections().select_related('coach__profile', 'client__profile').filter(
        client=request.user,
    ).first()
    if connection is None:
        raise NotFound()
    return connection


def display_name(user):
    return user.profile.display_name.strip() or user.email.split('@')[0]


def connection_status(connection):
    if connection.ended_at is not None:
        return 'ended'
    return 'paused' if connection.paused_at is not None else 'active'


def connection_summary(connection):
    return {
        'id': str(connection.id),
        'coach': {'id': str(connection.coach_id), 'name': display_name(connection.coach)},
        'client': {'id': str(connection.client_id), 'name': display_name(connection.client)},
        'share_measurements': connection.share_measurements,
        'share_nutrition': connection.share_nutrition,
        'share_readiness': connection.share_readiness,
        'coach_sets_nutrition': connection.coach_sets_nutrition,
        'access_version': connection.access_version,
        'connected_at': connection.created_at,
        'status': connection_status(connection),
        'ended_at': connection.ended_at,
        'ended_by': connection.ended_by or None,
    }


def access_facts(connection):
    """What a response about a client was read under: the collaboration, its access version and
    the consents at that version. The app orders and redacts what it shows by these facts."""
    return {
        'connection_id': str(connection.id), 'client_id': str(connection.client_id),
        'access_version': connection.access_version, 'connected_at': connection.created_at,
        'share_measurements': connection.share_measurements, 'share_nutrition': connection.share_nutrition,
        'share_readiness': connection.share_readiness, 'coach_sets_nutrition': connection.coach_sets_nutrition,
    }


_UNSET = object()


def with_photo_versions(users):
    """Lists of coaches: each picture's version in the same query (photo_version reads it)."""
    from django.db.models import OuterRef, Subquery

    return users.annotate(photo_updated=Subquery(CoachPhoto.objects.filter(user=OuterRef('pk')).values('updated_at')[:1]))


def photo_version(user):
    cached = getattr(user, 'photo_updated', _UNSET)
    if cached is not _UNSET:
        return cached
    return CoachPhoto.objects.filter(user=user).values_list('updated_at', flat=True).first()


SHARED_ITEMS = {
    'share_measurements': _('body measurements'),
    'share_nutrition': _('nutrition diary'),
    'share_readiness': _('readiness answers'),
}


def sharing_change_text(changed):
    """"Now shares: body measurements. No longer shares: nutrition diary." in the reader's language."""
    def listed(keys):
        return format_lazy(', '.join('{}' for _key in keys), *(SHARED_ITEMS[k] for k in keys))
    parts = []
    started = [k for k in SHARED_ITEMS if changed.get(k) is True]
    stopped = [k for k in SHARED_ITEMS if changed.get(k) is False]
    if started:
        parts.append(format_lazy(_('Now shares: {items}.'), items=listed(started)))
    if stopped:
        parts.append(format_lazy(_('No longer shares: {items}.'), items=listed(stopped)))
    if changed.get('coach_sets_nutrition') is True:
        parts.append(_('You can now set the nutrition plan and target.'))
    elif changed.get('coach_sets_nutrition') is False:
        parts.append(_('You can no longer set the nutrition plan and target.'))
    return format_lazy(' '.join('{}' for _part in parts), *parts)


def notify_workout_reviewed(connection, coach, workout_id, name):
    """The client hears that the coach looked at a workout (from its page or from the task list)."""
    notify(connection.client, title=display_name(coach), tag=f'reviewed-{workout_id}',
           url=f'/trening/istorija/{workout_id}', body=format_lazy(_('Looked at your workout {name}.'), name=name))


def notify_coach_of_workout(session):
    """A client finished a workout: his coach hears of it, unless he turned that off."""
    connection = CoachConnection.objects.filter(client_id=session.owner_id, ended_at__isnull=True) \
        .select_related('coach__coach_profile', 'client__profile').first()
    if connection is None or not session.exercises.filter(sets__isnull=False).exists():
        return
    profile = getattr(connection.coach, 'coach_profile', None)
    if profile is not None and not profile.notify_client_workouts:
        return
    notify(connection.coach, title=display_name(connection.client), url=f'/trener/klijenti/{connection.client_id}',
           body=format_lazy(_('Finished the workout {name}.'), name=session.name), tag=f'workout-{session.id}')


FILE_NEWS = {
    MessageFile.Kind.VOICE: _('Sent a voice message.'),
    MessageFile.Kind.VIDEO: _('Sent a video.'),
    MessageFile.Kind.DOCUMENT: _('Sent a document.'),
}


def notify_message(connection, sender, message):
    """Push to the other side: who wrote, never what (no message text on a lock screen). Nothing
    while that side has this conversation muted."""
    to_coach = sender.pk == connection.client_id
    if connection.coach_muted if to_coach else connection.client_muted:
        return
    recipient = connection.coach if to_coach else connection.client
    body = (FILE_NEWS[message.file.kind] if message.file_id
            else _('Shared something from the app.') if message.card
            else _('Sent a picture.') if message.image_id and not message.text
            else _('Commented on a workout.') if message.workout_id
            else _('Commented on a week.') if message.week_start
            else _('New message.'))
    notify(recipient, title=display_name(sender), body=body,
           url=f'/trener/poruke/{connection.id}' if to_coach else '/trener?odeljak=messages', tag=f'chat-{connection.id}')


def coach_card(user):
    """What a client may see about a coach: never the email or anything private."""
    # The profile loaded with the user (select_related) when the caller did so: no query per coach.
    try:
        profile = user.coach_profile
    except CoachProfile.DoesNotExist:
        profile = None
    return {
        'id': str(user.id),
        'name': display_name(user),
        'years_experience': profile.years_experience if profile else None,
        'specialties': profile.specialties if profile else [],
        'qualifications': profile.qualifications if profile else '',
        'bio': profile.bio if profile else '',
        'work_mode': profile.work_mode if profile else '',
        'gym_name': profile.gym_name if profile else '',
        'city': profile.city if profile else '',
        'address': profile.address if profile else '',
        # Version of the profile picture (when it changed), or null without one.
        'photo': photo_version(user),
    }


def assignment_summary(item):
    return {
        'id': str(item.id), 'routine_id': str(item.routine_id), 'name': item.routine.name,
        'assigned_at': item.created_at,
    }


def messages_query():
    """Messages with all their summary needs, and never the bytes of a picture or a file."""
    return CoachMessage.objects.select_related('workout', 'file', 'reply_to', 'reply_to__file').defer(
        'file__data', 'file__poster', 'reply_to__file__data', 'reply_to__file__poster',
    ).prefetch_related('reactions')


def message_kind(item):
    if item.deleted_at is not None:
        return 'deleted'
    return (item.file.kind if item.file_id else 'card' if item.card else 'image' if item.image_id else 'text')


STAND_IN = {
    'deleted': _('This message was deleted.'), 'voice': _('Voice message'), 'video': _('Video'),
    'card': _('Shared something from the app.'),
}


def shown_text(item):
    """The text, or words standing in for what an app without voice messages, files, cards and
    deleting cannot draw (it would show an empty bubble). A picture it can."""
    if item.text:
        return item.text
    kind = message_kind(item)
    if kind == 'document':
        return item.file.name
    if kind == 'card' and item.card.get('name'):
        return item.card['name']
    return STAND_IN.get(kind, '')


def file_summary(file):
    return {
        'id': str(file.id), 'kind': file.kind, 'name': file.name, 'size': file.size, 'content_type': file.content_type,
        'duration_ms': file.duration_ms, 'waveform': file.waveform,
    }


def message_summary(item):
    workout = item.workout if item.workout_id else None
    quoted = item.reply_to if item.reply_to_id else None
    return {
        'id': str(item.id), 'sender_id': str(item.sender_id), 'text': shown_text(item),
        # What was really written: '' when there are no words (`text` is for older apps).
        'body': item.text, 'kind': message_kind(item),
        'created_at': item.created_at, 'updated_at': item.updated_at, 'edited_at': item.edited_at, 'pinned_at': item.pinned_at,
        'file': file_summary(item.file) if item.file_id else None,
        'card': item.card,
        'reply_to': {
            'id': str(quoted.id), 'sender_id': str(quoted.sender_id), 'text': shown_text(quoted), 'kind': message_kind(quoted),
        } if quoted else None,
        'reactions': [{'user_id': str(r.user_id), 'emoji': r.emoji} for r in item.reactions.all()],
        # The workout it is about (a comment), or null; never a link to something deleted.
        'workout': {'id': str(workout.id), 'name': workout.name, 'started_at': workout.started_at} if workout else None,
        # A comment on a week's review (its Monday), or null.
        'week_start': item.week_start,
        # A picture, fetched separately by participants only (GET /api/coach/images/<id>/).
        'image': {'id': str(item.image_id)} if item.image_id else None,
    }


def note_summary(note):
    return {
        'id': str(note.id), 'text': note.text, 'visible_to_client': note.visible_to_client,
        'created_at': note.created_at, 'updated_at': note.updated_at,
    }


def task_summary(task, now):
    snoozed = task.status == CoachTask.Status.OPEN and task.snoozed_until is not None and task.snoozed_until > now
    return {
        'id': str(task.id),
        'kind': task.kind,
        'state': 'done' if task.status == CoachTask.Status.DONE else ('snoozed' if snoozed else 'open'),
        'snoozed_until': task.snoozed_until if snoozed else None,
        'resolved_at': task.resolved_at,
        'event_at': task.event_at,
        'data': task.data,
        'client': {'id': str(task.connection.client_id), 'name': display_name(task.connection.client)},
        # Which collaboration and access version this task was read under (see access_version).
        'connection': {
            'id': str(task.connection_id), 'access_version': task.connection.access_version,
            'connected_at': task.connection.created_at,
        },
    }


def readiness_summary(session):
    answers = readiness_answers(session)
    return {'score': readiness_score(answers), 'answers': answers} if answers else None


class SharingSerializer(serializers.Serializer):
    share_measurements = serializers.BooleanField(required=False)
    share_nutrition = serializers.BooleanField(required=False)
    share_readiness = serializers.BooleanField(required=False)
    coach_sets_nutrition = serializers.BooleanField(required=False)


class ClientStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=['active', 'paused'])


class AssignSerializer(serializers.Serializer):
    routine_id = serializers.UUIDField()


class CardSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=CARD_KINDS)
    id = serializers.CharField(max_length=64)


class MessageSerializer(serializers.Serializer):
    id = serializers.UUIDField(required=False)
    # May be empty only when something else is sent.
    text = serializers.CharField(max_length=800, trim_whitespace=True, allow_blank=True, required=False, default='')
    image_id = serializers.UUIDField(required=False, allow_null=True)
    # A voice message, video or document uploaded before (POST /api/coach/files/).
    file_id = serializers.UUIDField(required=False, allow_null=True)
    # Something from the app: {type, id} of what the sender chose.
    card = CardSerializer(required=False, allow_null=True)
    reply_to_id = serializers.UUIDField(required=False, allow_null=True)
    # A comment on one of the client's workouts, or on a week's review (any day of the week).
    workout_id = serializers.UUIDField(required=False, allow_null=True)
    week = serializers.DateField(required=False, allow_null=True)

    def validate_week(self, value):
        if value is None:
            return None
        monday = value - timedelta(days=value.weekday())
        if monday > timezone.localdate():
            raise serializers.ValidationError(_('That week has not started yet.'))
        return monday

    def validate(self, data):
        attached = [key for key in ('image_id', 'file_id', 'card') if data.get(key)]
        if not data.get('text') and not attached:
            raise serializers.ValidationError({'text': _('Write a message or add a picture.')})
        if len(attached) > 1:
            raise serializers.ValidationError({'text': _('Send one attachment at a time.')})
        return data


class NoteSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=2000, trim_whitespace=True, allow_blank=False)
    visible_to_client = serializers.BooleanField(default=False)


class NoteUpdateSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=2000, trim_whitespace=True, allow_blank=False, required=False)
    visible_to_client = serializers.BooleanField(required=False)


class TaskActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=['done', 'reopen', 'snooze'])
    days = serializers.ChoiceField(choices=SNOOZE_DAYS, required=False)

    def validate(self, attrs):
        if attrs['action'] == 'snooze' and 'days' not in attrs:
            raise serializers.ValidationError({'days': _('Choose for how long.')})
        return attrs


class CoachProfileSerializer(serializers.ModelSerializer):
    public_latitude = serializers.FloatField(required=False, allow_null=True)
    public_longitude = serializers.FloatField(required=False, allow_null=True)
    specialties = serializers.ListField(
        child=serializers.ChoiceField(choices=CoachProfile.SPECIALTIES), max_length=len(CoachProfile.SPECIALTIES),
        required=False,
    )
    # The starting questions send complete=true; their answers are then required.
    complete = serializers.BooleanField(write_only=True, required=False, default=False)
    open_spots = serializers.IntegerField(min_value=1, max_value=CoachProfile.MAX_OPEN_SPOTS, required=False, allow_null=True)
    availability_note = serializers.CharField(max_length=140, required=False, allow_blank=True, trim_whitespace=True)
    muted_tasks = serializers.ListField(
        child=serializers.ChoiceField(choices=CoachTask.OPTIONAL_KINDS), max_length=len(CoachTask.OPTIONAL_KINDS), required=False,
    )
    inactive_days = serializers.ChoiceField(choices=CoachProfile.INACTIVE_DAYS, required=False)

    class Meta:
        model = CoachProfile
        fields = [
            'years_experience', 'specialties', 'qualifications', 'bio', 'work_mode',
            'gym_name', 'city', 'address', 'public_latitude', 'public_longitude',
            'listed', 'accepting_clients', 'availability', 'open_spots', 'availability_note', 'completed_at', 'complete',
            'notify_client_workouts', 'muted_tasks', 'inactive_days',
        ]
        read_only_fields = ['completed_at']

    def validate_muted_tasks(self, value):
        return list(dict.fromkeys(value))

    def validate_specialties(self, value):
        return list(dict.fromkeys(value))

    def validate_availability_fields(self, attrs, current):
        """Availability is the truth; accepting_clients follows it (older apps send only the flag)."""
        if 'availability' in attrs:
            attrs['accepting_clients'] = attrs['availability'] != CoachProfile.Availability.CLOSED
        elif 'accepting_clients' in attrs:
            was = current.get('availability') or CoachProfile.Availability.OPEN
            if not attrs['accepting_clients']:
                attrs['availability'] = CoachProfile.Availability.CLOSED
            elif was == CoachProfile.Availability.CLOSED:
                attrs['availability'] = CoachProfile.Availability.OPEN
        availability = attrs.get('availability', current.get('availability') or CoachProfile.Availability.OPEN)
        # Places left only make sense while "limited"; any other state clears them.
        if availability != CoachProfile.Availability.LIMITED:
            if attrs.get('open_spots') is not None:
                raise serializers.ValidationError({'open_spots': _('Places left go with "a few places left".')})
            if current.get('open_spots') is not None or 'open_spots' in attrs:
                attrs['open_spots'] = None

    def validate(self, attrs):
        current = {f: getattr(self.instance, f) for f in self.Meta.fields if f != 'complete'} if self.instance else {}
        self.validate_availability_fields(attrs, current)
        merged = {**current, **attrs}
        from .location import coordinates

        keys = ('public_latitude', 'public_longitude')
        supplied = any(key in attrs for key in keys)
        if supplied and not all(key in attrs for key in keys):
            raise serializers.ValidationError({'location': _('Both coordinates are required.')})
        if supplied:
            point = coordinates(merged.get(keys[0]), merged.get(keys[1]))
            if point and merged.get('work_mode') not in (CoachProfile.WorkMode.IN_PERSON, CoachProfile.WorkMode.BOTH):
                raise serializers.ValidationError({'location': _('Only in-person training venues can be mapped.')})
            # Persist only the approximate public location, not the precise GPS fix.
            attrs.update(dict(zip(keys, (round(point[0], 3), round(point[1], 3)) if point else (None, None))))
        elif (merged.get('work_mode') == CoachProfile.WorkMode.ONLINE
              or any(key in attrs and attrs[key] != current.get(key) for key in ('city', 'gym_name', 'address'))):
            attrs.update(dict.fromkeys(keys))
        if attrs.get('complete') or (self.instance and self.instance.completed_at):
            errors = {}
            if merged.get('years_experience') is None:
                errors['years_experience'] = _('Tell clients how long you have been coaching.')
            if not merged.get('specialties'):
                errors['specialties'] = _('Choose at least one area you work in.')
            if not merged.get('work_mode'):
                errors['work_mode'] = _('Choose how you work with clients.')
            elif merged['work_mode'] != CoachProfile.WorkMode.ONLINE and not (merged.get('city') or '').strip():
                errors['city'] = _('Enter the city where you train clients.')
            if errors:
                raise serializers.ValidationError(errors)
        return attrs

    def save(self, **kwargs):
        complete = self.validated_data.pop('complete', False)
        if complete and not (self.instance and self.instance.completed_at):
            kwargs['completed_at'] = timezone.now()
        return super().save(**kwargs)


def profile_response(user, profile):
    data = CoachProfileSerializer(profile).data if profile else {
        'years_experience': None, 'completed_at': None, 'specialties': [], 'qualifications': '', 'bio': '',
        'work_mode': '', 'gym_name': '', 'city': '', 'address': '', 'listed': False, 'accepting_clients': True,
        'availability': CoachProfile.Availability.OPEN, 'open_spots': None, 'availability_note': '',
        'public_latitude': None, 'public_longitude': None, 'notify_client_workouts': True, 'muted_tasks': [], 'inactive_days': 7,
    }
    return {**data, 'id': str(user.id), 'name': display_name(user), 'photo': photo_version(user),
            'specialty_choices': list(CoachProfile.SPECIALTIES)}


def coach_client_rows(connections, now, unread=None, kinds=CoachTask.FIRST_KINDS):
    """Client list rows: status, last workout, workouts this week, open tasks and unread messages."""
    if not connections:
        return []
    unread = unread or {}
    client_ids = [c.client_id for c in connections]
    last = dict(
        WorkoutSession.objects.filter(owner_id__in=client_ids).values('owner_id')
        .annotate(last=Max('started_at')).values_list('owner_id', 'last')
    )
    week = dict(
        WorkoutSession.objects.filter(owner_id__in=client_ids, started_at__gte=now - timedelta(days=7))
        .values('owner_id').annotate(n=Count('id')).values_list('owner_id', 'n')
    )
    # The client's own week (Monday to Sunday, finished workouts with sets), the number his app shows.
    # Monday on the client's calendar: his clock is the one his latest workout was saved with.
    recent = sorted(
        valid_workouts_of(client_ids).filter(started_at__gte=now - timedelta(days=9))
        .values_list('owner_id', 'started_at', 'utc_offset_minutes'),
        key=lambda row: row[1], reverse=True,
    )
    mondays = {}
    for owner, _started, offset in recent:
        if owner not in mondays:
            today = timezone.localdate(now, FALLBACK_ZONE) if offset is None else (now + timedelta(minutes=offset)).date()
            mondays[owner] = monday_of(today)
    calendar_week = Counter(owner for owner, started, offset in recent if local_day(started, offset) >= mondays[owner])
    open_tasks = dict(
        shown_tasks(connections[0].coach).filter(open_now(now), connection__in=connections, kind__in=kinds).order_by()
        .values('connection_id').annotate(n=Count('id')).values_list('connection_id', 'n')
    )
    return [
        {
            **connection_summary(c),
            'last_workout_at': last.get(c.client_id),
            'workouts_7d': week.get(c.client_id, 0),
            'workouts_week': calendar_week.get(c.client_id, 0),
            'open_tasks': open_tasks.get(c.id, 0),
            'unread_messages': unread.get(c.id, 0),
        }
        for c in connections
    ]


def _today_counts(coach, now):
    from scheduling.views import today_counts

    return today_counts(coach, now)


class DashboardView(APIView):
    def get(self, request):
        from .invitations import invitation_summary

        now = timezone.now()
        if request.user.profile.is_coach:
            invitations = CoachInvitation.objects.filter(
                coach=request.user, redeemed_at__isnull=True, revoked_at__isnull=True, expires_at__gt=now,
            )[:MAX_ACTIVE_INVITES]
            connections = list(active_of(request.user))
            sync_tasks(connections)
            archived = (
                CoachConnection.objects.filter(coach=request.user, ended_at__isnull=False)
                .select_related('client__profile', 'coach__profile').order_by('-ended_at')[:50]
            )
            profile = CoachProfile.objects.filter(user=request.user).first()
            day_start = timezone.localtime(now).replace(hour=0, minute=0, second=0, microsecond=0)
            unread = unread_counts(request.user)
            return Response({
                'role': 'coach',
                'invitations': [invitation_summary(i) for i in invitations],
                'clients': coach_client_rows(connections, now, unread),
                # In every conversation, archived ones included.
                'unread_messages': sum(unread.values()),
                'archived_clients': [connection_summary(c) for c in archived],
                'profile_completed': bool(profile and profile.completed_at),
                # When this list was true on the server: a collaboration that began before it and is
                # not listed has ended (or is gone).
                'server_time': now,
                'workouts_today': WorkoutSession.objects.filter(
                    owner_id__in=[c.client_id for c in connections], started_at__gte=day_start,
                ).count(),
                # Sessions today and requests waiting for the coach (calendar).
                **_today_counts(request.user, now),
                # Athletes from the directory waiting for an answer.
                'connection_requests': ConnectionRequest.objects.filter(
                    coach=request.user, status=ConnectionRequest.Status.PENDING,
                ).count(),
            })
        connection = active_connections().filter(client=request.user).select_related('client__profile', 'coach__profile').first()
        assignments = (
            CoachAssignment.objects.filter(connection=connection).select_related('routine')[:30] if connection else []
        )
        archived = (
            CoachConnection.objects.filter(client=request.user, ended_at__isnull=False)
            .select_related('client__profile', 'coach__profile').order_by('-ended_at')[:20]
        )
        unread = unread_counts(request.user)
        return Response({
            'role': 'client',
            'connection': connection_summary(connection) if connection else None,
            'coach': coach_card(connection.coach) if connection else None,
            'shared_notes': [
                note_summary(n) for n in CoachNote.objects.filter(connection=connection, visible_to_client=True)[:50]
            ] if connection else [],
            'assignments': [assignment_summary(x) for x in assignments if x.routine.archived_at is None],
            'archived': [connection_summary(c) for c in archived],
            'unread_messages': sum(unread.values()),
            # Only the current coach's conversation: the one the Coach tab and the home line open.
            'connection_unread_messages': unread.get(connection.id, 0) if connection else 0,
        })


class CoachProfileView(APIView):
    def get(self, request):
        coach_only(request)
        return Response(profile_response(request.user, CoachProfile.objects.filter(user=request.user).first()))

    @transaction.atomic
    def put(self, request):
        coach_only(request)
        require_object_body(request)
        profile, _created = CoachProfile.objects.select_for_update().get_or_create(user=request.user)
        serializer = CoachProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(profile_response(request.user, profile))


SHARING_FIELDS = ('share_measurements', 'share_nutrition', 'share_readiness', 'coach_sets_nutrition')


def start_collaboration(coach, client, sharing, *, taken):
    """The one way a collaboration starts (an accepted directory request or invitation).

    Consents are only what the client chose. Run inside a transaction; `taken` is the error when
    the client got another coach meanwhile (the database allows one active coach per client).
    """
    try:
        with transaction.atomic():
            return CoachConnection.objects.create(
                coach=coach, client=client, **{field: bool(sharing.get(field, False)) for field in SHARING_FIELDS},
            )
    except IntegrityError:
        raise ValidationError({'detail': taken}) from None


def end_connection(connection, ended_by):
    """Archive instead of delete: the conversation stays readable, access to data stops."""
    now = timezone.now()
    connection.ended_at = now
    connection.ended_by = ended_by
    connection.access_version += 1
    connection.save(update_fields=['ended_at', 'ended_by', 'access_version', 'updated_at'])
    # The other side learns it at once, from whom, and that the conversation stays.
    by_coach = ended_by == CoachConnection.EndedBy.COACH
    sender, recipient = (connection.coach, connection.client) if by_coach else (connection.client, connection.coach)
    notify(recipient, title=display_name(sender), body=_('Ended the collaboration. You can still read your conversation.'),
           url='/trener' if by_coach else '/trener/klijenti', tag=f'ended-{connection.id}')
    # Tasks are about the client's current data, which the coach may no longer see.
    connection.tasks.all().delete()
    connection.scheduled_messages.all().delete()
    # Sessions not yet held are cancelled; past ones stay in both calendars.
    from scheduling.services import cancel_future_of

    cancel_future_of(connection, now)


class ConnectionView(APIView):
    @transaction.atomic
    def patch(self, request):
        client_only(request)
        serializer = SharingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        connection = active_connections().select_for_update().filter(client=request.user).first()
        if connection is None:
            raise NotFound()
        changed = {k: v for k, v in serializer.validated_data.items() if getattr(connection, k) != v}
        for key, value in changed.items():
            setattr(connection, key, value)
        if changed:
            connection.access_version += 1
            connection.save(update_fields=[*changed.keys(), 'access_version', 'updated_at'])
            # So the coach knows why some of the client's data appeared or went away.
            notify(connection.coach, title=display_name(request.user), body=sharing_change_text(changed),
                   url=f'/trener/klijenti/{request.user.pk}', tag=f'sharing-{connection.id}')
        if not connection.share_readiness:
            # Revoked: the stored readiness answers in tasks go too, not just their display.
            connection.tasks.filter(kind=CoachTask.Kind.LOW_READINESS).delete()
        return Response(connection_summary(connection))

    @transaction.atomic
    def delete(self, request):
        client_only(request)
        connection = active_connections().select_for_update().filter(client=request.user).first()
        if connection is None:
            raise NotFound()
        end_connection(connection, CoachConnection.EndedBy.CLIENT)
        return Response(status=status.HTTP_204_NO_CONTENT)


class CoachClientView(APIView):
    def get(self, request, client_id):
        connection = connection_for_coach(request, client_id)
        client = connection.client
        since = timezone.now() - timedelta(days=30)
        recent = list(WorkoutSession.objects.filter(owner=client).prefetch_related('exercises__exercise', 'exercises__sets').order_by('-started_at')[:MAX_CLIENT_WORKOUTS])
        active_goals = Goal.objects.filter(user=client, status=Goal.Status.ACTIVE)
        goals = [
            {'kind': g.kind, 'target_value': str(g.target_value), 'target_date': g.target_date}
            for g in active_goals
            if g.kind == Goal.Kind.WORKOUTS or connection.share_measurements
        ]
        data = {
            'connection': connection_summary(connection),
            'workouts_30d': WorkoutSession.objects.filter(owner=client, started_at__gte=since).count(),
            'recent_workouts': [
                {'id': str(x.id), 'name': x.name, 'started_at': x.started_at, 'finished_at': x.finished_at,
                 'feeling': x.feeling, 'notes': x.notes, 'edited_at': x.edited_at,
                 'readiness': readiness_summary(x) if connection.share_readiness else None,
                 'exercises': [
                     {'name': item.exercise.name, 'superset': item.superset, 'unilateral': item.exercise.unilateral, 'sets': [
                         {'set_type': setlog.set_type, 'reps': setlog.reps, 'weight_kg': str(setlog.weight_kg) if setlog.weight_kg is not None else None,
                          'duration_seconds': setlog.duration_seconds, 'distance_m': setlog.distance_m,
                          'rpe': str(setlog.rpe) if setlog.rpe is not None else None}
                         for setlog in item.sets.all()
                     ]}
                     for item in x.exercises.all()
                 ]}
                for x in recent
            ],
            'goals': goals,
            'measurements': None,
            'nutrition_days': None,
            'assignments': [assignment_summary(x) for x in CoachAssignment.objects.filter(connection=connection).select_related('routine')[:30]],
        }
        if connection.share_measurements:
            data['measurements'] = [
                {'kind': x.kind, 'value': str(x.value), 'unit': x.unit, 'measured_on': x.measured_on}
                for x in Measurement.objects.filter(user=client).order_by('-measured_on', '-created_at')[:20]
            ]
        if connection.share_nutrition:
            start = timezone.localdate() - timedelta(days=6)
            # Count nulls on SOURCE columns before reusing protein_g/carbs_g/fat_g
            # as SUM aliases. In a single annotate(), those filters can resolve
            # to the aggregate alias and produce invalid PostgreSQL SQL.
            rows = MealEntry.objects.filter(owner=client, date__gte=start, date__lte=timezone.localdate()).values('date').annotate(
                protein_unknown=Count('id', filter=Q(protein_g__isnull=True)),
                carbs_unknown=Count('id', filter=Q(carbs_g__isnull=True)),
                fat_unknown=Count('id', filter=Q(fat_g__isnull=True)),
            ).annotate(
                kcal=Sum('kcal'), protein_g=Sum('protein_g'), carbs_g=Sum('carbs_g'), fat_g=Sum('fat_g'),
            ).order_by('date')
            data['nutrition_days'] = [
                # Decimal totals stay serialized as strings, but Count()
                # results MUST remain JSON numbers for i18next pluralization.
                {key: (str(value) if key in ('kcal', 'protein_g', 'carbs_g', 'fat_g') and value is not None else value)
                 for key, value in row.items()}
                for row in rows
            ]
        return Response(data)

    @transaction.atomic
    def patch(self, request, client_id):
        """Pause (no reminders about the client while away) or resume a client."""
        coach_only(request)
        serializer = ClientStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        connection = active_connections().select_for_update(of=('self',)).select_related('coach__profile', 'client__profile').filter(
            coach=request.user, client_id=client_id,
        ).first()
        if connection is None:
            raise NotFound()
        now = timezone.now()
        if serializer.validated_data['status'] == 'paused' and connection.paused_at is None:
            connection.paused_at = now
            connection.save(update_fields=['paused_at', 'updated_at'])
            connection.tasks.filter(kind__in=FACT_KINDS, status=CoachTask.Status.OPEN).update(
                status=CoachTask.Status.DONE, resolved_at=now, auto_resolved=True,
            )
        elif serializer.validated_data['status'] == 'active' and connection.paused_at is not None:
            # Inactivity counts again from now, not from before the pause.
            connection.earlier_pauses = pauses_with_last(connection)
            connection.last_paused_at = connection.paused_at
            connection.paused_at = None
            connection.active_since = now
            connection.save(update_fields=['paused_at', 'last_paused_at', 'earlier_pauses', 'active_since', 'updated_at'])
            request_handoff()  # its check-in reminders are due again
        return Response(connection_summary(connection))

    @transaction.atomic
    def delete(self, request, client_id):
        coach_only(request)
        connection = active_connections().select_for_update().filter(coach=request.user, client_id=client_id).first()
        if connection is None:
            raise NotFound()
        end_connection(connection, CoachConnection.EndedBy.COACH)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AssignRoutineView(APIView):
    @transaction.atomic
    def post(self, request, client_id):
        coach_only(request)
        # Serialize all writes on this relationship with disconnects and messages.
        connection = active_connections().select_for_update().filter(coach=request.user, client_id=client_id).first()
        if connection is None:
            raise NotFound()
        serializer = AssignSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        clone = copy_routine(assignable_routine(request.user, serializer.validated_data['routine_id']), connection.client)
        assignment = CoachAssignment.objects.create(connection=connection, routine=clone)
        return Response(assignment_summary(assignment), status=status.HTTP_201_CREATED)


class MessagesView(APIView):
    def get(self, request):
        connection = connection_for_messages(request)
        rows = messages_query().filter(connection=connection)
        params = request.query_params
        if params.get('workout_id'):
            # The comments on one workout: the same messages, seen from the workout.
            rows = rows.filter(workout_id=parse_uuid(params['workout_id'], 'workout_id'))
        if params.get('week'):
            week = serializers.DateField().to_internal_value(params['week'])
            rows = rows.filter(week_start=week - timedelta(days=week.weekday()))
        if 'before' in params or 'before_id' in params:
            raw_date, raw_id = params.get('before', ''), params.get('before_id', '')
            try:
                before = parse_datetime(raw_date) if len(raw_date) <= 64 else None
                before_id = UUID(raw_id)
            except (ValueError, TypeError, AttributeError):
                before, before_id = None, None
            if before is None or before_id is None or timezone.is_naive(before):
                raise ValidationError({'before': 'Invalid message cursor.'})
            rows = rows.filter(
                Q(created_at__lt=before) | Q(created_at=before, pk__lt=before_id)
            )
        # Retain the legacy chronological array and the last-80 default for
        # older Android clients. New clients use the FIRST (oldest) row as cursor.
        items = list(rows.order_by('-created_at', '-id')[:MAX_MESSAGES_RETURNED])
        mark_delivered(request.user, [connection])
        return Response([message_summary(x) for x in reversed(items)])

    @transaction.atomic
    def post(self, request):
        require_object_body(request)
        relation = connection_for_messages(request)
        serializer = MessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        connection = CoachConnection.objects.select_for_update().filter(pk=relation.pk).first()
        if connection is None:
            raise NotFound()
        message_id = serializer.validated_data.get('id')
        text = serializer.validated_data['text']
        if message_id:
            # A retry of a message that was already stored returns it, even after the end.
            existing = messages_query().filter(pk=message_id).first()
            if existing is not None:
                if existing.connection_id != connection.pk or existing.sender_id != request.user.pk:
                    raise ValidationError({'id': 'This message ID is already in use.'})
                # One ID identifies exactly one message AND its original destination.
                # Keep checking after workout deletion (workout FK becomes NULL).
                # A message edited or deleted since is still that message: its content is not compared.
                card = serializer.validated_data.get('card')
                if ((existing.text != text and existing.edited_at is None and existing.deleted_at is None)
                        or (existing.workout_context_id or existing.workout_id) != serializer.validated_data.get('workout_id')
                        or existing.week_start != serializer.validated_data.get('week')
                        or (existing.deleted_at is None and (
                            existing.image_id != serializer.validated_data.get('image_id')
                            or existing.file_id != serializer.validated_data.get('file_id')
                            or ((existing.card or {}).get('type'), (existing.card or {}).get('source'))
                            != ((card['type'], card['id']) if card else (None, None))))):
                    raise ValidationError({'id': 'This message ID has different content or destination.'})
                return Response(message_summary(existing), status=status.HTTP_200_OK)
        workout = None
        if serializer.validated_data.get('workout_id'):
            workout = WorkoutSession.objects.filter(pk=serializer.validated_data['workout_id'], owner_id=connection.client_id).first()
            if workout is None:
                raise ValidationError({'workout_id': _('That workout is not part of this collaboration.')})
        image = None
        if serializer.validated_data.get('image_id'):
            # The sender's own upload to this conversation, not yet in any message.
            # Locked after the collaboration (as the daily cleanup does): never attached and deleted at once.
            image = MessageImage.objects.select_for_update(of=('self',)).defer('data').filter(
                pk=serializer.validated_data['image_id'], connection=connection, uploader=request.user, message__isnull=True,
            ).first()
            if image is None:
                raise ValidationError({'image_id': _('That picture cannot be sent here.')})
        file = None
        if serializer.validated_data.get('file_id'):
            file = MessageFile.objects.select_for_update(of=('self',)).defer('data', 'poster').filter(
                pk=serializer.validated_data['file_id'], connection=connection, uploader=request.user, message__isnull=True,
            ).first()
            if file is None:
                raise ValidationError({'file_id': _('That file cannot be sent here.')})
        reply_to = None
        if serializer.validated_data.get('reply_to_id'):
            reply_to = messages_query().filter(pk=serializer.validated_data['reply_to_id'], connection=connection, deleted_at__isnull=True).first()
            if reply_to is None:
                raise ValidationError({'reply_to_id': _('The message you are replying to is gone.')})
        # Checked under the lock: an end that committed meanwhile wins.
        if connection.ended_at is not None:
            raise CollaborationEnded()
        wanted = serializer.validated_data.get('card')
        card = build_card(connection, request.user, wanted['type'], wanted['id']) if wanted else None
        message = CoachMessage.objects.create(
            **({'id': message_id} if message_id else {}),
            connection=connection, sender=request.user, text=text, workout=workout,
            workout_context_id=serializer.validated_data.get('workout_id'),
            week_start=serializer.validated_data.get('week'), image=image, file=file, card=card, reply_to=reply_to,
        )
        notify_message(connection, request.user, message)
        return Response(message_summary(message), status=status.HTTP_201_CREATED)


class ConversationsView(APIView):
    """Every conversation of the user, active first, then archived, each with its last message."""

    def get(self, request):
        rows = list(
            CoachConnection.objects.filter(Q(coach=request.user) | Q(client=request.user))
            .select_related('coach__profile', 'client__profile')
        )
        last = {
            m.connection_id: m for m in messages_query().filter(connection__in=rows)
            .order_by('connection_id', '-created_at', '-id').distinct('connection_id')
        }
        unread = unread_counts(request.user, rows)
        result = [
            {**connection_summary(c), 'last_message': message_summary(last[c.id]) if c.id in last else None,
             'unread': unread.get(c.id, 0),
             'marked_unread': c.coach_marked_unread and c.coach_id == request.user.pk,
             'muted': c.coach_muted if c.coach_id == request.user.pk else c.client_muted}
            for c in rows
        ]

        def newest(row):
            return row['last_message']['created_at'] if row['last_message'] else row['connected_at']

        result.sort(key=lambda r: (r['status'] == 'ended', -newest(r).timestamp()))
        return Response(result)


def note_connection(request, connection_id, *, write=False):
    connection = participant_connection(request, connection_id)
    is_coach = connection.coach_id == request.user.id
    if write:
        if not is_coach:
            raise PermissionDenied('Only the coach writes notes.')
        if connection.ended_at is not None:
            raise CollaborationEnded()
    return connection, is_coach


class NotesView(APIView):
    def get(self, request, connection_id):
        connection, is_coach = note_connection(request, connection_id)
        notes = CoachNote.objects.filter(connection=connection)
        # Private notes are the coach's alone; the client only ever gets shared ones.
        if not is_coach:
            notes = notes.filter(visible_to_client=True)
        return Response([note_summary(n) for n in notes[:MAX_NOTES_PER_CLIENT]])

    @transaction.atomic
    def post(self, request, connection_id):
        require_object_body(request)
        connection, _is_coach = note_connection(request, connection_id, write=True)
        connection = CoachConnection.objects.select_for_update().get(pk=connection.pk)
        if connection.ended_at is not None:
            raise CollaborationEnded()
        serializer = NoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if CoachNote.objects.filter(connection=connection).count() >= MAX_NOTES_PER_CLIENT:
            raise ValidationError({'detail': _('Delete an old note before adding another one.')})
        note = CoachNote.objects.create(connection=connection, **serializer.validated_data)
        return Response(note_summary(note), status=status.HTTP_201_CREATED)


class NoteView(APIView):
    def _note(self, request, pk):
        """The note, locked, under a lock on its collaboration (same order as ending it), so an end
        that commits meanwhile is seen and an archived note never changes. Call inside atomic()."""
        coach_only(request)
        connection_id = CoachNote.objects.filter(pk=pk, connection__coach=request.user).values_list('connection_id', flat=True).first()
        if connection_id is None:
            raise NotFound()
        connection = CoachConnection.objects.select_for_update().get(pk=connection_id)
        if connection.ended_at is not None:
            raise CollaborationEnded()
        note = CoachNote.objects.select_for_update().filter(pk=pk, connection=connection).first()
        if note is None:
            raise NotFound()
        return note

    @transaction.atomic
    def patch(self, request, pk):
        require_object_body(request)
        serializer = NoteUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        note = self._note(request, pk)
        for key, value in serializer.validated_data.items():
            setattr(note, key, value)
        note.save()
        return Response(note_summary(note))

    @transaction.atomic
    def delete(self, request, pk):
        self._note(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class TasksView(APIView):
    def get(self, request):
        coach_only(request)
        sync_tasks(list(active_of(request.user)))
        now = timezone.now()
        # An app from before the newer kinds cannot draw them, so it never gets one.
        kinds = None if request.query_params.get('kinds') == 'all' else CoachTask.FIRST_KINDS
        return Response([task_summary(t, now) for t in visible_tasks(request.user, now, kinds)])


class TaskView(APIView):
    @transaction.atomic
    def patch(self, request, pk):
        coach_only(request)
        require_object_body(request)
        serializer = TaskActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        # Collaboration first, then the task (the order every task writer uses), so consent and the
        # end are checked on what is current; a task the coach may no longer see does not exist.
        found = CoachTask.objects.filter(pk=pk, connection__coach=request.user).values_list('connection_id', 'kind').first()
        if found is None:
            raise NotFound()
        connection = lock_active(found[0])
        if connection is None or (found[1] == CoachTask.Kind.LOW_READINESS and not connection.share_readiness):
            raise NotFound()
        task = CoachTask.objects.select_for_update(of=('self',)).select_related('connection__client__profile').filter(
            pk=pk, connection=connection,
        ).first()
        if task is None:
            raise NotFound()
        now = timezone.now()
        action = serializer.validated_data['action']
        # Marked done by the coach before (not closed by itself): the client already heard of it.
        was_reviewed = task.status == CoachTask.Status.DONE and not task.auto_resolved
        if action == 'done':
            task.status, task.resolved_at, task.snoozed_until = CoachTask.Status.DONE, now, None
        elif action == 'reopen':
            task.status, task.resolved_at, task.snoozed_until = CoachTask.Status.OPEN, None, None
        else:
            task.status, task.resolved_at = CoachTask.Status.OPEN, None
            task.snoozed_until = now + timedelta(days=serializer.validated_data['days'])
        task.auto_resolved = False
        task.save(update_fields=['status', 'resolved_at', 'auto_resolved', 'snoozed_until', 'updated_at'])
        if action == 'done' and task.kind == CoachTask.Kind.WORKOUT_REVIEW and not was_reviewed:
            data = task.data or {}
            notify_workout_reviewed(connection, request.user, data.get('workout_id') or task.key, data.get('workout') or '')
        return Response(task_summary(task, now))


class MessageReadSerializer(serializers.Serializer):
    message_id = serializers.UUIDField()


class MessagesReadView(APIView):
    """The user has seen the conversation up to this message (any of his, active or archived)."""

    def post(self, request):
        serializer = MessageReadSerializer(data=require_object_body(request))
        serializer.is_valid(raise_exception=True)
        message = CoachMessage.objects.filter(
            Q(connection__coach=request.user) | Q(connection__client=request.user),
            pk=serializer.validated_data['message_id'],
        ).first()
        if message is None:
            raise NotFound()
        return Response({'connection_id': str(message.connection_id), 'unread': mark_read(request.user, message)})


class UnreadView(APIView):
    """Unread messages in all of the user's conversations: a light poll for the navigation badge."""

    def get(self, request):
        # Messages coaches scheduled go out with the polls of open apps (and with the queue worker,
        # where there is one): whoever opens the app finds what was due by then.
        from .scheduled import send_due_messages

        send_due_messages(budget=1.0, limit=10)
        from .weeks import send_checkin_reminders

        send_checkin_reminders(budget=0.5, limit=5)
        counts = unread_counts(request.user)
        if counts:
            mark_delivered(request.user, list(counts))
        marked = [str(pk) for pk in CoachConnection.objects.filter(coach=request.user, coach_marked_unread=True).values_list('pk', flat=True)
                  if pk not in counts]
        # Pushes a failed hand-off left behind are picked up by the next poll.
        if push_enabled():
            # Without the queue worker, due session reminders go out with the polls of open apps.
            from notifications.push import queue_configured
            from scheduling.services import send_due_reminders

            if not queue_configured():
                send_due_reminders(budget=1.0, limit=10)
            poll_kick()
        # A conversation put back as unread counts as one, like a new message would.
        return Response({'total': sum(counts.values()) + len(marked),
                         'by_connection': {**{str(k): v for k, v in counts.items()}, **dict.fromkeys(marked, 1)}})


def instruction_summary(item):
    return {
        'exercise_id': str(item.exercise_id), 'exercise_name': item.exercise.name,
        'text': item.text, 'updated_at': item.updated_at,
    }


class MyInstructionsView(APIView):
    """The client's instructions from the coach he has now (none after the collaboration ends)."""

    def get(self, request):
        if request.user.profile.is_coach:
            return Response({'connection_id': None, 'results': []})
        connection = active_connections().filter(client=request.user).first()
        rows = ExerciseInstruction.objects.filter(connection=connection).select_related('exercise') if connection else []
        # Which collaboration these belong to: the app shows them only for its current one.
        return Response({'connection_id': str(connection.id) if connection else None,
                         'results': [instruction_summary(x) for x in rows]})


# Never stored by the browser or a proxy: after sign-out, nobody else on the device gets it back.
IMAGE_HEADERS = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
                 'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-site'}
MAX_PENDING_IMAGES = 20
UPLOAD_LOCK = 7301  # advisory lock class: picture uploads of one person


def user_lock_key(user_id):
    """A 32-bit key for the user's advisory lock (collisions only make two people wait)."""
    value = user_id.int & 0xFFFFFFFF
    return value - (1 << 32) if value >= (1 << 31) else value
# Per person and day: protects the database (pictures live there) and the decoding work.
MAX_DAILY_IMAGES = 60
MAX_DAILY_IMAGE_BYTES = 20 * 1024 * 1024


def image_response(data):
    response = HttpResponse(bytes(data), content_type='image/jpeg')
    for name, value in IMAGE_HEADERS.items():
        response[name] = value
    return response


class MessageImagesView(APIView):
    """Upload a picture for a message in an active conversation (sent with the next message)."""

    parser_classes = [MultiPartParser]

    def post(self, request):
        relation = connection_for_messages(request)
        if relation.ended_at is not None:
            raise CollaborationEnded()
        self.check_quota(request.user)
        # The slow part (decoding) runs before taking any lock.
        data, width, height = process_image(request.FILES.get('file'), MESSAGE_SIDE)
        with transaction.atomic():
            # One upload of this person at a time (before the collaboration lock, always in this
            # order): parallel uploads cannot all pass the daily quota.
            with connection_db.cursor() as cursor:
                cursor.execute('SELECT pg_advisory_xact_lock(%s, %s)', [UPLOAD_LOCK, user_lock_key(request.user.pk)])
            # Re-checked under the collaboration lock: an end that committed meanwhile wins.
            connection = CoachConnection.objects.select_for_update().filter(pk=relation.pk).first()
            if connection is None or connection.ended_at is not None:
                raise CollaborationEnded()
            self.check_quota(request.user, len(data))
            image = MessageImage.objects.create(
                connection=connection, uploader=request.user, data=data, width=width, height=height, size=len(data),
            )
        return Response({'id': str(image.id), 'width': width, 'height': height}, status=status.HTTP_201_CREATED)

    @staticmethod
    def check_quota(user, adding=0):
        recent = MessageImage.objects.filter(uploader=user, created_at__gte=timezone.now() - timedelta(days=1))
        if recent.filter(message__isnull=True).count() >= MAX_PENDING_IMAGES:
            raise ValidationError({'file': _('Too many unsent pictures. Send or wait a day.')})
        totals = recent.aggregate(n=Count('id'), size=Sum('size'))
        if totals['n'] >= MAX_DAILY_IMAGES or (totals['size'] or 0) + adding > MAX_DAILY_IMAGE_BYTES:
            raise ValidationError({'file': _('You have sent many pictures today. Try again tomorrow.')})


class MessageImageView(APIView):
    """A picture of a conversation, for its two people only (also in the archive)."""

    def get(self, request, pk):
        image = MessageImage.objects.filter(
            Q(connection__coach=request.user) | Q(connection__client=request.user), pk=pk,
        ).filter(Q(message__isnull=False) | Q(uploader=request.user)).values_list('data', flat=True).first()
        if image is None:
            raise NotFound()
        return image_response(image)


class CoachPhotoView(APIView):
    """The coach's own profile picture: upload (replaces) or remove."""

    parser_classes = [MultiPartParser]

    def put(self, request):
        coach_only(request)
        data, _width, _height = process_image(request.FILES.get('file'), PHOTO_SIDE)
        photo, _created = CoachPhoto.objects.update_or_create(user=request.user, defaults={'data': data})
        return Response({'photo': photo.updated_at})

    def delete(self, request):
        coach_only(request)
        CoachPhoto.objects.filter(user=request.user).delete()
        return Response({'photo': None})


class CoachPhotoImageView(APIView):
    """A coach's picture: part of his card, which clients see before and during a collaboration."""

    def get(self, request, user_id):
        data = CoachPhoto.objects.filter(user_id=user_id, user__profile__is_coach=True).values_list('data', flat=True).first()
        if data is None:
            raise NotFound()
        return image_response(data)

