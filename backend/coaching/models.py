"""Opt-in coach/client collaboration. A client's data is never re-owned by a coach."""

import secrets
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from core.models import TimeStampedModel
from core.text import normalize_search


def invite_code():
    # Legacy 16-hex codes (64 bits) of the first app versions; new invitations use short codes.
    return secrets.token_hex(8).upper()


INVITE_HOURS = 24


def invite_expires_at():
    return timezone.now() + timedelta(hours=INVITE_HOURS)


class CoachInvitation(TimeStampedModel):
    """One-time invitation from a coach. A client sees the coach and confirms before connecting.

    The short code (``ABCD-EFGH``; the link and the QR code carry the same code) is never stored
    in plain text: ``code_hash`` (keyed HMAC) finds it, ``sealed_code`` (encrypted with a key from
    SECRET_KEY) lets the coach show it again. See ``coaching.invitations``.
    """

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coach_invites')
    # Plain 16-hex code of invitations made before short codes; null for new ones.
    code = models.CharField(max_length=16, unique=True, null=True, blank=True, default=None)
    code_hash = models.CharField(max_length=64, unique=True, null=True, blank=True)
    sealed_code = models.CharField(max_length=200, blank=True, default='', db_default='')
    expires_at = models.DateTimeField(default=invite_expires_at)
    redeemed_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    # The collaboration this invitation started (who accepted it), for the coach's confirmation.
    connection = models.ForeignKey(
        'CoachConnection', null=True, blank=True, on_delete=models.SET_NULL, related_name='+',
    )
    # Coach's own reminder of whom the code is for ("invited" clients); never shown to anyone else.
    label = models.CharField(max_length=60, blank=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['coach', 'expires_at'], name='coach_invite_exp_idx')]

    def save(self, *args, **kwargs):
        if self._state.adding and not self.code and not self.code_hash:
            from .invitations import issue_code

            self.plain_code = issue_code(self)
        super().save(*args, **kwargs)


class CoachConnection(TimeStampedModel):
    """A collaboration. At most one active coach per client; the client owns sharing preferences.

    Ending it keeps the row as an archive (read-only conversation) instead of deleting it: the
    coach loses access to the client's data, both sides keep what was said.
    """

    class EndedBy(models.TextChoices):
        COACH = 'coach', _('Coach')
        CLIENT = 'client', _('Client')

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coached_connections')
    client = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coach_connections')
    share_measurements = models.BooleanField(default=False)
    share_nutrition = models.BooleanField(default=False)
    # The pre-workout check-in (sleep, stress, soreness...) and its score: subjective recovery
    # data, shared only with its own consent, never implied by sharing workouts.
    share_readiness = models.BooleanField(default=False)
    # Lets the coach set the client's calorie/macro target (taking over nutrition guidance is
    # confirmed separately from sharing the diary).
    coach_sets_nutrition = models.BooleanField(default=False)
    # Server-made version of what the coach may see: +1 on every consent change and on the end.
    # Clients order access facts by it, never by when a response happened to arrive.
    access_version = models.PositiveIntegerField(default=1)
    # Coach-side workflow state: a paused client (holiday, injury) raises no inactivity tasks.
    paused_at = models.DateTimeField(null=True, blank=True)
    # When the client became active (connected or resumed); inactivity counts from here at the earliest.
    active_since = models.DateTimeField(default=timezone.now)
    # Where the last pause that is over began: planned days in it were never missed.
    last_paused_at = models.DateTimeField(null=True, blank=True)
    # The pauses before that one, as [first day, day of return]; null as the first day: not recorded.
    earlier_pauses = models.JSONField(default=list, blank=True, db_default=[])
    ended_at = models.DateTimeField(null=True, blank=True)
    ended_by = models.CharField(max_length=10, choices=EndedBy.choices, blank=True)
    # Forward cursor of task sync: workouts stored after (tasks_checked_at, tasks_checked_id),
    # in that order, have not been turned into tasks yet.
    tasks_checked_at = models.DateTimeField(null=True, blank=True)
    tasks_checked_id = models.UUIDField(null=True, blank=True)
    # Read cursors, one per side: the other side's messages after (read_at, read_id), in message
    # order, are unread. They only move forward.
    coach_read_at = models.DateTimeField(null=True, blank=True)
    coach_read_id = models.UUIDField(null=True, blank=True)
    client_read_at = models.DateTimeField(null=True, blank=True)
    client_read_id = models.UUIDField(null=True, blank=True)
    # Delivery cursors, one per side: the other side's messages up to here have reached this side's
    # app (it was open and asked), whether or not the conversation itself was opened.
    coach_delivered_at = models.DateTimeField(null=True, blank=True)
    coach_delivered_id = models.UUIDField(null=True, blank=True)
    client_delivered_at = models.DateTimeField(null=True, blank=True)
    client_delivered_id = models.UUIDField(null=True, blank=True)
    # When each side last typed in this conversation; "is typing" is a few seconds after it.
    coach_typing_at = models.DateTimeField(null=True, blank=True)
    client_typing_at = models.DateTimeField(null=True, blank=True)
    # No push for this conversation's messages on that side (the unread badge stays).
    coach_muted = models.BooleanField(default=False, db_default=False)
    client_muted = models.BooleanField(default=False, db_default=False)
    # The coach put a read conversation back as unread, to return to it. Opening it clears this.
    coach_marked_unread = models.BooleanField(default=False, db_default=False)
    # The coach's own order among his clients. Private: never part of anything the client reads.
    coach_favorite = models.BooleanField(default=False, db_default=False)
    coach_tags = models.JSONField(default=list, db_default=[], blank=True)
    MAX_TAGS = 8
    MAX_TAG_LENGTH = 24
    # The weekday (0 = Monday) by whose end the client's weekly check-in is expected; null: not agreed.
    # `checkin_since` is when that was agreed, so weeks before it are never called missing.
    checkin_weekday = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MaxValueValidator(6)])
    checkin_since = models.DateField(null=True, blank=True)
    # The client can turn off the reminder about the check-in; the last one sent (at most one a day).
    client_checkin_reminders = models.BooleanField(default=True, db_default=True)
    checkin_reminded_on = models.DateField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=~models.Q(coach=models.F('client')), name='coach_not_self'),
            models.UniqueConstraint(
                fields=['client'], condition=models.Q(ended_at__isnull=True), name='coach_one_active_per_client',
            ),
        ]
        indexes = [models.Index(fields=['coach', 'ended_at'], name='coach_conn_coach_ended_idx')]


class MessageImage(TimeStampedModel):
    """A picture in a conversation: a re-encoded JPEG (no metadata), stored in the database and
    served only to the two people of that collaboration."""

    connection = models.ForeignKey('CoachConnection', on_delete=models.CASCADE, related_name='images')
    uploader = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    data = models.BinaryField()
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    size = models.PositiveIntegerField(default=0)

    class Meta:
        indexes = [models.Index(fields=['uploader', 'created_at'], name='coach_img_uploader_idx')]


class MessageFile(TimeStampedModel):
    """A voice message, a short video or a document in a conversation. The type is what the content
    really is (see chat_files), never what the sender's device claimed. Stored in the database like
    the pictures, served only to the two people of that collaboration."""

    class Kind(models.TextChoices):
        VOICE = 'voice', _('Voice message')
        VIDEO = 'video', _('Video')
        DOCUMENT = 'document', _('Document')

    connection = models.ForeignKey('CoachConnection', on_delete=models.CASCADE, related_name='files')
    uploader = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    kind = models.CharField(max_length=10, choices=Kind.choices)
    name = models.CharField(max_length=120, blank=True)
    content_type = models.CharField(max_length=100)
    data = models.BinaryField()
    size = models.PositiveIntegerField()
    duration_ms = models.PositiveIntegerField(null=True, blank=True)
    # Voice: loudness over time, 0-100, for the drawing under the play button.
    waveform = models.JSONField(default=list, db_default=[], blank=True)
    # Video: a small still, so a conversation never downloads the whole video to show it.
    poster = models.BinaryField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=['uploader', 'created_at'], name='coach_file_uploader_idx')]


class CoachPhoto(models.Model):
    """The coach's profile picture (re-encoded, square-ish, small), shown on his card."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, primary_key=True, related_name='coach_photo')
    data = models.BinaryField()
    updated_at = models.DateTimeField(auto_now=True)


class CoachMessage(TimeStampedModel):
    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='messages')
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coaching_messages')
    text = models.CharField(max_length=800)
    # A comment on a workout is a message about it: one record, shown in the conversation and
    # with the workout. If the workout is deleted the message stays, without the link.
    workout = models.ForeignKey('training.WorkoutSession', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    # Immutable message context. Keep the original workout ID even when that workout is deleted,
    # so a retry cannot reuse this message ID for another workout.
    workout_context_id = models.UUIDField(null=True, blank=True)
    # A comment on a week (its Monday): seen in the conversation and on the week's review.
    week_start = models.DateField(null=True, blank=True)
    # A picture sent with the message (the text may then be empty).
    image = models.OneToOneField(MessageImage, null=True, blank=True, on_delete=models.SET_NULL, related_name='message')
    file = models.OneToOneField(MessageFile, null=True, blank=True, on_delete=models.SET_NULL, related_name='message')
    # Something from the app sent as a card (an exercise, a workout, a booking...): see cards.py.
    card = models.JSONField(null=True, blank=True)
    reply_to = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    edited_at = models.DateTimeField(null=True, blank=True)
    # Deleted for both sides: the row stays (its place in the conversation), its content does not.
    deleted_at = models.DateTimeField(null=True, blank=True)
    pinned_at = models.DateTimeField(null=True, blank=True)
    # What search looks through: without accents, Cyrillic as Latin, with file and card names.
    search_text = models.TextField(blank=True, default='', db_default='', editable=False)

    class Meta:
        ordering = ['created_at', 'id']
        indexes = [
            models.Index(fields=['connection', '-created_at'], name='coach_msg_recent_idx'),
            # "Did anything in this conversation change?", asked every few seconds while it is open.
            models.Index(fields=['connection', '-updated_at'], name='coach_msg_changed_idx'),
        ]

    def set_search_text(self):
        card = self.card or {}
        self.search_text = normalize_search(' '.join(filter(None, (
            self.text, self.file.name if self.file_id else '', card.get('name'), card.get('name_en'),
        ))))
        return self

    def save(self, *args, **kwargs):
        self.set_search_text()
        if kwargs.get('update_fields') is not None:
            kwargs['update_fields'] = {*kwargs['update_fields'], 'search_text', 'updated_at'}
        super().save(*args, **kwargs)


class MessageReaction(TimeStampedModel):
    """One reaction of one person to a message; choosing another replaces it."""

    EMOJI = ('❤️', '😂', '👍', '🔥', '💪')

    message = models.ForeignKey(CoachMessage, on_delete=models.CASCADE, related_name='reactions')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    emoji = models.CharField(max_length=8)

    class Meta:
        ordering = ['created_at', 'id']
        constraints = [models.UniqueConstraint(fields=['message', 'user'], name='coach_one_reaction_per_person')]


class QuickReply(TimeStampedModel):
    """An answer a coach wrote in advance, to put into any conversation."""

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='quick_replies')
    title = models.CharField(max_length=60, blank=True)
    text = models.CharField(max_length=800)

    class Meta:
        ordering = ['created_at', 'id']


class ScheduledMessage(TimeStampedModel):
    """A coach's message waiting for its time. Sending it creates the message (with this ID, so it
    can never be sent twice) and removes this row."""

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='scheduled_messages')
    text = models.CharField(max_length=800)
    send_at = models.DateTimeField(db_index=True)

    class Meta:
        ordering = ['send_at', 'id']


class ExerciseInstruction(TimeStampedModel):
    """The coach's standing instruction for one exercise of one client (technique, tempo, cues),
    shown to the client on that exercise during a workout while the collaboration is active."""

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='instructions')
    exercise = models.ForeignKey('training.Exercise', on_delete=models.CASCADE, related_name='+')
    text = models.CharField(max_length=500)

    class Meta:
        ordering = ['-updated_at', 'id']
        constraints = [models.UniqueConstraint(fields=['connection', 'exercise'], name='coach_one_instruction_per_exercise')]


class CoachAssignment(TimeStampedModel):
    """An attribution record; the copied routine belongs to the client independently."""

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='assignments')
    routine = models.OneToOneField('training.Routine', on_delete=models.CASCADE, related_name='coaching_assignment')

    class Meta:
        ordering = ['-created_at']


class CoachProfile(TimeStampedModel):
    """What a client sees before connecting. Qualifications are self-reported, never verified."""

    class WorkMode(models.TextChoices):
        IN_PERSON = 'in_person', _('In person')
        ONLINE = 'online', _('Online')
        BOTH = 'both', _('In person and online')

    SPECIALTIES = (
        'strength', 'hypertrophy', 'weight_loss', 'general_fitness', 'beginners',
        'mobility', 'injury_recovery', 'sport', 'seniors', 'women', 'conditioning', 'pilates',
    )

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coach_profile')
    years_experience = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MaxValueValidator(60)])
    specialties = models.JSONField(default=list, blank=True)
    qualifications = models.CharField(max_length=500, blank=True)
    bio = models.CharField(max_length=600, blank=True)
    work_mode = models.CharField(max_length=10, choices=WorkMode.choices, blank=True)
    gym_name = models.CharField(max_length=120, blank=True)
    city = models.CharField(max_length=80, blank=True)
    address = models.CharField(max_length=160, blank=True)
    # Optional, explicitly selected public training venue (never derived from the private address).
    public_latitude = models.FloatField(null=True, blank=True)
    public_longitude = models.FloatField(null=True, blank=True)
    # Set when the coach answered the starting questions.
    completed_at = models.DateTimeField(null=True, blank=True)
    # Shown in the directory athletes browse ("Find a coach"); off until the coach turns it on.
    listed = models.BooleanField(default=False, db_default=False)
    # Listed but full: the profile stays visible, new requests are not possible. Kept in step with
    # `availability` (a database check): False exactly when availability is "closed". Older apps
    # read and write only this flag.
    accepting_clients = models.BooleanField(default=True, db_default=True)

    class Availability(models.TextChoices):
        OPEN = 'open', _('Taking new clients')
        LIMITED = 'limited', _('A few places left')
        WAITLIST = 'waitlist', _('Waiting list')
        CLOSED = 'closed', _('Not taking new clients')

    MAX_OPEN_SPOTS = 50
    # How open the coach is to new clients: informative, not a calendar of free slots. Requests
    # are possible unless "closed"; a waiting list only tells the athlete it may take a while.
    availability = models.CharField(max_length=10, choices=Availability.choices, default=Availability.OPEN,
                                    db_default=Availability.OPEN)
    # Only with "limited": how many places are left (optional).
    open_spots = models.PositiveSmallIntegerField(null=True, blank=True)
    availability_note = models.CharField(max_length=140, blank=True, default='', db_default='')
    # A push when a client finishes a workout; a coach with many clients may turn it off.
    notify_client_workouts = models.BooleanField(default=True, db_default=True)
    # Kinds of overview tasks the coach does not want (CoachTask.OPTIONAL_KINDS), and after how
    # many days without a workout he wants to hear of it.
    muted_tasks = models.JSONField(default=list, db_default=[], blank=True)
    INACTIVE_DAYS = (5, 7, 10, 14)
    inactive_days = models.PositiveSmallIntegerField(default=7, db_default=7)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(availability__in=['open', 'limited', 'waitlist', 'closed']),
                                   name='coach_availability_valid'),
            # One truth, two shapes: old apps read accepting_clients, new ones availability.
            models.CheckConstraint(
                condition=models.Q(availability='closed', accepting_clients=False)
                | (~models.Q(availability='closed') & models.Q(accepting_clients=True)),
                name='coach_availability_matches_accepting',
            ),
            models.CheckConstraint(
                condition=models.Q(open_spots__isnull=True)
                | models.Q(availability='limited', open_spots__gte=1, open_spots__lte=50),
                name='coach_open_spots_only_when_limited',
            ),
        ]


class CoachNote(TimeStampedModel):
    """A coach's note about a client: private (only the coach) or shared (the client sees it too)."""

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='notes')
    text = models.CharField(max_length=2000)
    visible_to_client = models.BooleanField(default=False)

    class Meta:
        ordering = ['-created_at', '-id']


class CoachTask(TimeStampedModel):
    """One thing on the coach's overview, raised once per event (unique key) and never repeated."""

    class Kind(models.TextChoices):
        WORKOUT_REVIEW = 'workout_review', _('Finished workout')
        INACTIVE = 'inactive', _('No workouts')
        LOW_READINESS = 'low_readiness', _('Low readiness')
        PERSONAL_RECORD = 'personal_record', _('Personal record')
        WEEKLY_CHECKIN = 'weekly_checkin', _('Weekly check-in')
        # Raised from the state of the collaboration (see coaching.facts), closed when it changes.
        NO_PROGRAM = 'no_program', _('No program')
        PROGRAM_ENDING = 'program_ending', _('Program ends soon')
        PROGRAM_FINISHED = 'program_finished', _('Program finished')
        CHECKIN_MISSING = 'checkin_missing', _('Weekly check-in not received')
        PACKAGE_LOW = 'package_low', _('Few sessions left')
        PACKAGE_EXPIRING = 'package_expiring', _('Package expires soon')
        SERVICE_ENDING = 'service_ending', _('Service ends soon')

    # What the first versions of the app can draw. Others are sent only to an app that asks for
    # them: an installed one would break on a kind it does not know.
    FIRST_KINDS = (Kind.WORKOUT_REVIEW, Kind.INACTIVE, Kind.LOW_READINESS, Kind.PERSONAL_RECORD, Kind.WEEKLY_CHECKIN)
    # Kinds a coach may turn off; workouts and check-ins waiting for him always show.
    OPTIONAL_KINDS = (
        Kind.INACTIVE, Kind.LOW_READINESS, Kind.PERSONAL_RECORD, Kind.NO_PROGRAM, Kind.PROGRAM_ENDING, Kind.PROGRAM_FINISHED,
        Kind.CHECKIN_MISSING, Kind.PACKAGE_LOW, Kind.PACKAGE_EXPIRING, Kind.SERVICE_ENDING,
    )

    class Status(models.TextChoices):
        OPEN = 'open', _('Open')
        DONE = 'done', _('Done')

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='tasks')
    kind = models.CharField(max_length=20, choices=Kind.choices)
    # Identifies the event: a workout ID, or the start of a period without workouts.
    key = models.CharField(max_length=64)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    snoozed_until = models.DateTimeField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    # Closed by the app because it no longer applies (the client trained, was paused), not by the coach.
    auto_resolved = models.BooleanField(default=False)
    # When the event happened (the workout, the last activity), for ordering and display.
    event_at = models.DateTimeField()
    # Facts for the text: workout name, readiness answers, lifts. Only data the coach may see.
    data = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ['-event_at', '-id']
        constraints = [
            models.UniqueConstraint(fields=['connection', 'kind', 'key'], name='coach_task_once_per_event'),
        ]
        indexes = [models.Index(fields=['connection', 'status'], name='coach_task_status_idx')]


class ProgramTemplate(TimeStampedModel):
    """A coach's program: which of his routines on which weekday, for a number of weeks.

    It stays the coach's. Assigning it gives each client a plan with his own copies of the
    routines, so later changes to the template never change existing client plans.
    """

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='program_templates')
    name = models.CharField(max_length=100)
    notes = models.CharField(max_length=1000, blank=True)
    # None: no end (until the coach changes the plan).
    weeks = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MaxValueValidator(52)])
    # The program's own weeks (Nedelja 1, 2 ...), each with its days. After the last one it repeats,
    # for `weeks` in total. Programs made before weeks existed have one.
    program_weeks = models.PositiveSmallIntegerField(default=1, db_default=1)
    # How the weeks progress; see training.progression.
    changes = models.JSONField(default=list, db_default=[], blank=True)
    # Words for single weeks (tempo, a circuit, a deload); see training.models.ProgramNote.
    week_notes = models.JSONField(default=list, db_default=[], blank=True)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['name', 'id']


class ProgramTemplateDay(TimeStampedModel):
    template = models.ForeignKey(ProgramTemplate, on_delete=models.CASCADE, related_name='days')
    week = models.PositiveSmallIntegerField(default=1, db_default=1)
    # 0 = Monday ... 6 = Sunday.
    weekday = models.PositiveSmallIntegerField(validators=[MaxValueValidator(6)])
    routine = models.ForeignKey('training.Routine', on_delete=models.CASCADE, related_name='+')

    class Meta:
        ordering = ['week', 'weekday']
        constraints = [models.UniqueConstraint(fields=['template', 'week', 'weekday'], name='template_week_one_routine_per_day')]


class ClientPlan(TimeStampedModel):
    """The client's plan within one collaboration: a history of versions, each valid from a date."""

    connection = models.OneToOneField(CoachConnection, on_delete=models.CASCADE, related_name='plan')


class ClientPlanVersion(TimeStampedModel):
    """The plan from `valid_from` on (until the next version, or for `weeks`).

    Changes never touch what already happened: a new version starts today or later, and a
    workout keeps the plan it was started with (its own snapshot).
    """

    plan = models.ForeignKey(ClientPlan, on_delete=models.CASCADE, related_name='versions')
    valid_from = models.DateField()
    weeks = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MaxValueValidator(52)])
    name = models.CharField(max_length=100)
    # Why the coach changed the plan; shown to the client with the change.
    reason = models.CharField(max_length=300, blank=True)
    template = models.ForeignKey(ProgramTemplate, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    # As in ProgramTemplate, with the client's own exercises. Week 1 starts on `valid_from`.
    program_weeks = models.PositiveSmallIntegerField(default=1, db_default=1)
    changes = models.JSONField(default=list, db_default=[], blank=True)
    skipped_weeks = models.JSONField(default=dict, db_default={}, blank=True)

    class Meta:
        ordering = ['valid_from', 'created_at']
        constraints = [
            models.UniqueConstraint(fields=['plan', 'valid_from'], name='plan_one_version_per_date'),
        ]


class ClientPlanDay(TimeStampedModel):
    version = models.ForeignKey(ClientPlanVersion, on_delete=models.CASCADE, related_name='days')
    week = models.PositiveSmallIntegerField(default=1, db_default=1)
    weekday = models.PositiveSmallIntegerField(validators=[MaxValueValidator(6)])
    # The client's own routine to train with (a copy made for him, which he may edit); deleting
    # it only empties that day for training.
    routine = models.ForeignKey('training.Routine', null=True, on_delete=models.SET_NULL, related_name='+')
    # What the coach prescribed for this week, frozen when the version was made: the plan's history never
    # changes when the client edits his copy.
    prescription = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ['week', 'weekday']
        constraints = [models.UniqueConstraint(fields=['version', 'week', 'weekday'], name='plan_week_one_routine_per_day')]


class PlanRequest(TimeStampedModel):
    """A durable receipt of a plan request (assignment or change), per collaboration.

    Kept apart from the versions it made, so replacing a version later never lets a delayed
    retry of the old request run again; a retry with different content is refused.
    """

    class Operation(models.TextChoices):
        ASSIGN = 'assign', _('Assign a program')
        CHANGE = 'change', _('Change the plan')

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='plan_requests')
    request_id = models.UUIDField()
    operation = models.CharField(max_length=10, choices=Operation.choices)
    payload_hash = models.CharField(max_length=64)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['connection', 'request_id'], name='plan_request_once')]


class MealPlanItem(TimeStampedModel):
    """One food of the coach's daily meal plan for a client (T7): which meal, which shared food, how much.

    The plan is the set of items of one collaboration and applies to every day. It is shown to the
    client (and can be changed by the coach) only while the client lets the coach guide nutrition
    (`coach_sets_nutrition`). The client logs a meal of the plan with one tap; the diary then keeps
    its own snapshot of the values, so later plan changes never rewrite what was eaten.
    """

    MAX_ITEMS = 40

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='meal_plan_items')
    meal = models.CharField(max_length=20)  # nutrition.models.Meal
    position = models.PositiveSmallIntegerField()
    # Shared foods only (the client cannot see the coach's own foods); foods are archived, never deleted.
    food = models.ForeignKey('nutrition.Food', on_delete=models.PROTECT, related_name='+')
    grams = models.DecimalField(max_digits=7, decimal_places=1)
    portion_name = models.CharField(max_length=80, blank=True)

    class Meta:
        ordering = ['position']


class NutritionTemplate(TimeStampedModel):
    """Coach-owned reusable week; rows contain validated shared food IDs and amounts."""

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='nutrition_templates')
    name = models.CharField(max_length=100)
    items = models.JSONField(default=list)

    class Meta:
        ordering = ['name', 'pk']


class WeeklyNutritionAssignment(TimeStampedModel):
    """The nutrition plan a coach sent in one collaboration: a week that repeats until he sends another,
    which takes its place. `week_start` is only when it was sent for; older data may hold several."""

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='weekly_nutrition_assignments')
    week_start = models.DateField()
    revision = models.UUIDField()
    # When the client opened it, or closed the message about it. Empty: the message is still shown.
    seen_at = models.DateTimeField(null=True, blank=True)
    items = models.JSONField(default=list)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['connection', 'week_start'], name='one_coach_nutrition_week')]


class ConnectionRequest(TimeStampedModel):
    """An athlete asks a coach from the directory to work together; the coach accepts or declines.

    Accepting starts the collaboration with the consents the athlete chose when asking. An athlete
    has at most one request waiting at a time (and at most one coach).
    """

    class Status(models.TextChoices):
        PENDING = 'pending', _('Waiting')
        ACCEPTED = 'accepted', _('Accepted')
        DECLINED = 'declined', _('Declined')
        CANCELLED = 'cancelled', _('Cancelled')

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coach_requests_received')
    client = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coach_requests_sent')
    message = models.CharField(max_length=500, blank=True)
    share_measurements = models.BooleanField(default=False)
    share_nutrition = models.BooleanField(default=False)
    share_readiness = models.BooleanField(default=False)
    coach_sets_nutrition = models.BooleanField(default=False)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    responded_at = models.DateTimeField(null=True, blank=True)
    # The collaboration an accepted request started.
    connection = models.ForeignKey(CoachConnection, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(condition=~models.Q(coach=models.F('client')), name='request_not_self'),
            models.UniqueConstraint(
                fields=['client'], condition=models.Q(status='pending'), name='one_pending_request_per_client',
            ),
        ]
        indexes = [models.Index(fields=['coach', 'status'], name='coach_request_inbox_idx')]


class CoachReview(TimeStampedModel):
    """An athlete's rating of a coach: 1-5 stars and an optional comment (a confirmed collaboration).

    Only a client whose accepted collaboration with the coach has lasted at least
    REVIEW_AFTER_DAYS may write one (active or former); one per athlete and coach, also after
    reconnecting. The author can change or delete it; the coach never can. The coach may answer it
    publicly once (and change the answer) and report it; an admin can hide a reported review, and a
    hidden review is not shown or counted. Authors appear by first name only.
    """

    REVIEW_AFTER_DAYS = 14

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coach_reviews')
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='written_coach_reviews')
    rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    text = models.CharField(max_length=500, blank=True)
    # The coach's public answer.
    reply = models.CharField(max_length=500, blank=True)
    replied_at = models.DateTimeField(null=True, blank=True)
    # The coach reported it as inappropriate; an admin decides (hidden_at hides it from everyone else).
    reported_at = models.DateTimeField(null=True, blank=True)
    report_reason = models.CharField(max_length=300, blank=True)
    hidden_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-updated_at', '-id']
        constraints = [
            models.UniqueConstraint(fields=['coach', 'author'], name='one_review_per_coach_and_author'),
            models.CheckConstraint(condition=models.Q(rating__gte=1, rating__lte=5), name='review_rating_1_to_5'),
            models.CheckConstraint(condition=~models.Q(coach=models.F('author')), name='review_not_self'),
        ]


# The highest amount a price list accepts (a sanity bound, not a business rule).
SERVICE_MAX_PRICE = Decimal('10000000')
# Choice values, also spelled out for the database checks (a Meta cannot see the model's enums).
SERVICE_CATEGORIES = ['individual', 'group', 'package', 'online_coaching', 'training_plan', 'nutrition_plan', 'combo', 'custom']
SERVICE_CURRENCIES = ['RSD', 'EUR']
SERVICE_BILLING = ['per_session', 'one_time', 'weekly', 'monthly', 'per_package']


class CoachService(TimeStampedModel):
    """One service in a coach's public price list (informative only: no payment, no booking).

    A price is exact, a starting price ("from"), or on request (then no amount). Packages give the
    number of sessions; a session-based service may give its length. Hidden services stay with the
    coach only. Shown in the coach's own order (`position`).
    """

    MAX_PER_COACH = 30
    MAX_PRICE = SERVICE_MAX_PRICE

    class Category(models.TextChoices):
        INDIVIDUAL = 'individual', _('Individual training')
        GROUP = 'group', _('Group training')
        PACKAGE = 'package', _('Training package')
        ONLINE = 'online_coaching', _('Online coaching')
        TRAINING_PLAN = 'training_plan', _('Training plan')
        NUTRITION_PLAN = 'nutrition_plan', _('Nutrition plan')
        COMBO = 'combo', _('Combined package')
        CUSTOM = 'custom', _('Custom service')

    class PriceType(models.TextChoices):
        FIXED = 'fixed', _('Exact price')
        FROM = 'from', _('Starting price')
        ON_REQUEST = 'on_request', _('Price on request')

    class Currency(models.TextChoices):
        RSD = 'RSD', 'RSD'
        EUR = 'EUR', 'EUR'

    class Billing(models.TextChoices):
        PER_SESSION = 'per_session', _('Per session')
        ONE_TIME = 'one_time', _('One-time')
        WEEKLY = 'weekly', _('Weekly')
        MONTHLY = 'monthly', _('Monthly')
        PER_PACKAGE = 'per_package', _('Per package')

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='coach_services')
    category = models.CharField(max_length=20, choices=Category.choices)
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=600, blank=True)
    price_type = models.CharField(max_length=12, choices=PriceType.choices, default=PriceType.FIXED)
    price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.RSD)
    billing_period = models.CharField(max_length=12, choices=Billing.choices)
    duration_minutes = models.PositiveSmallIntegerField(null=True, blank=True)
    sessions_count = models.PositiveSmallIntegerField(null=True, blank=True)
    free_consultation = models.BooleanField(default=False)
    visible = models.BooleanField(default=True)
    position = models.PositiveSmallIntegerField(default=0)
    # An introductory offer in the coach's words ("Prvi mesec -20%"), optionally until a date.
    # Informative like the price: the app takes no payment.
    intro_offer = models.CharField(max_length=60, blank=True, default='', db_default='')
    intro_offer_until = models.DateField(null=True, blank=True)

    INTRO_MAX_DAYS = 366

    def intro_active(self, today=None) -> bool:
        today = today or timezone.localdate()
        return bool(self.intro_offer) and (self.intro_offer_until is None or self.intro_offer_until >= today)

    class Meta:
        ordering = ['position', 'created_at']
        indexes = [
            models.Index(fields=['coach', 'visible', 'position'], name='coach_service_list_idx'),
            # Price filters and sorting: the same coach, unit and currency, by amount.
            models.Index(fields=['coach', 'billing_period', 'currency', 'price'], name='coach_service_price_idx'),
        ]
        constraints = [
            models.CheckConstraint(condition=models.Q(intro_offer_until__isnull=True) | ~models.Q(intro_offer=''), name='coach_service_intro_needs_text'),
            # On request: never an amount. Exact / from: always an amount, above zero and at most
            # MAX_PRICE. `price__isnull=False` is spelled out: a CHECK passes when its expression is
            # NULL (unknown), so `price > 0` alone would let a NULL price through.
            models.CheckConstraint(
                condition=(models.Q(price_type='on_request', price__isnull=True)
                           | models.Q(price_type__in=['fixed', 'from'], price__isnull=False, price__gt=0, price__lte=SERVICE_MAX_PRICE)),
                name='coach_service_price_matches_type',
            ),
            models.CheckConstraint(condition=models.Q(category__in=SERVICE_CATEGORIES), name='coach_service_category_valid'),
            models.CheckConstraint(condition=models.Q(currency__in=SERVICE_CURRENCIES), name='coach_service_currency_valid'),
            models.CheckConstraint(condition=models.Q(billing_period__in=SERVICE_BILLING), name='coach_service_billing_valid'),
            models.CheckConstraint(condition=~models.Q(name=''), name='coach_service_has_name'),
            models.CheckConstraint(
                condition=models.Q(duration_minutes__isnull=True) | models.Q(duration_minutes__gte=5, duration_minutes__lte=600),
                name='coach_service_duration_range',
            ),
            models.CheckConstraint(
                condition=models.Q(sessions_count__isnull=True) | models.Q(sessions_count__gte=1, sessions_count__lte=500),
                name='coach_service_sessions_range',
            ),
            # A package has at least two sessions; anything paid per package says how many.
            models.CheckConstraint(
                condition=~models.Q(category='package') | models.Q(sessions_count__isnull=False, sessions_count__gte=2),
                name='coach_service_package_sessions',
            ),
            models.CheckConstraint(
                condition=~models.Q(billing_period='per_package') | models.Q(sessions_count__isnull=False),
                name='coach_service_per_package_sessions',
            ),
        ]

    def __str__(self):
        return self.name



class FavoriteCoach(TimeStampedModel):
    """A coach an athlete saved to look at later. Private to the athlete: no endpoint shows a coach
    who saved him. A coach who leaves the directory drops out of every favorites list (the row
    stays, so he comes back if he is listed again)."""

    MAX_PER_USER = 100

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='favorite_coaches')
    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='favorited_by')

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(fields=['user', 'coach'], name='favorite_coach_once'),
            models.CheckConstraint(condition=~models.Q(user=models.F('coach')), name='favorite_coach_not_self'),
        ]


class ServiceAgreement(TimeStampedModel):
    """A proposed or agreed service within one collaboration. Never a payment or booking.

    Terms are copied from the catalog and confirmed at an exact price; subsequent catalog edits
    cannot change them. For prepaid session usage, scheduling.SessionPackage remains authoritative.
    """
    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='service_agreements')
    service = models.ForeignKey(CoachService, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    replaces = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    name = models.CharField(max_length=80)
    category = models.CharField(max_length=20, choices=CoachService.Category.choices)
    billing_period = models.CharField(max_length=12, choices=CoachService.Billing.choices)
    currency = models.CharField(max_length=3, choices=CoachService.Currency.choices)
    price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    sessions_count = models.PositiveSmallIntegerField(null=True, blank=True)
    status = models.CharField(max_length=12, default='requested')
    renewal_offered = models.BooleanField(default=False)
    auto_renew = models.BooleanField(default=False)
    starts_on = models.DateField(null=True, blank=True)
    ends_on = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at', '-id']
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=['requested', 'offered', 'active', 'declined', 'ended']), name='service_agreement_status_valid'),
            models.CheckConstraint(condition=models.Q(price__isnull=True) | models.Q(price__gt=0, price__lte=SERVICE_MAX_PRICE), name='service_agreement_price_valid'),
            models.CheckConstraint(condition=models.Q(auto_renew=False) | (models.Q(renewal_offered=True, billing_period__in=['weekly', 'monthly'], sessions_count__isnull=True, status='active') & ~models.Q(category='package')), name='service_agreement_renewal_valid'),
            models.CheckConstraint(condition=models.Q(ends_on__isnull=True) | models.Q(starts_on__isnull=False, ends_on__gte=models.F('starts_on')), name='service_agreement_dates_valid'),
        ]


STAT_KINDS = ['view', 'favorite', 'compare', 'request', 'accepted']
STAT_SOURCES = ['list', 'map', 'favorites', 'compare', 'link', 'qr', 'other']


class CoachStat(models.Model):
    """How people find a coach, counted per day: never who. Only the coach sees his own."""

    class Kind(models.TextChoices):
        VIEW = 'view', _('Profile views')
        FAVORITE = 'favorite', _('Saved to favorites')
        COMPARE = 'compare', _('Compared')
        REQUEST = 'request', _('Requests')
        ACCEPTED = 'accepted', _('Accepted requests')

    class Source(models.TextChoices):
        LIST = 'list', _('Coach list')
        MAP = 'map', _('Map')
        FAVORITES = 'favorites', _('Favorites')
        COMPARE = 'compare', _('Comparison')
        LINK = 'link', _('Shared link')
        QR = 'qr', _('QR code')
        OTHER = 'other', _('Other')

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='profile_stats')
    day = models.DateField()
    kind = models.CharField(max_length=10, choices=Kind.choices)
    source = models.CharField(max_length=10, choices=Source.choices, default=Source.OTHER)
    count = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['coach', 'day', 'kind', 'source'], name='coach_stat_once_per_day'),
            models.CheckConstraint(condition=models.Q(kind__in=STAT_KINDS), name='coach_stat_kind_valid'),
            models.CheckConstraint(condition=models.Q(source__in=STAT_SOURCES), name='coach_stat_source_valid'),
        ]


class CoachStatSeen(models.Model):
    """Counts each person once a day per coach and kind. Holds only a keyed hash of the viewer
    (account or address) for that day, never the account or the address; deleted after two days."""

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    day = models.DateField()
    kind = models.CharField(max_length=10)
    viewer = models.CharField(max_length=64)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['coach', 'day', 'kind', 'viewer'], name='coach_stat_seen_once')]
        indexes = [models.Index(fields=['day'], name='coach_stat_seen_day_idx')]


class Transformation(TimeStampedModel):
    """A client's result shown on his coach's profile, only with the client's consent.

    The numbers are the client's own measurements, taken by the server (never typed by anyone):
    the last one on or before the collaboration started, and the latest. The client chooses the
    measurement, whether his first name shows and, optionally, a before and an after picture of
    his own; he can withdraw it at any time (the row is deleted). The coach only chooses which
    consents he features. Pictures are shown only to signed-in users.
    """

    KINDS = ['weight', 'waist']
    MAX_FEATURED = 6
    MIN_DAYS = 14

    client = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='shared_transformations')
    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='transformations')
    kind = models.CharField(max_length=10)
    start_value = models.DecimalField(max_digits=6, decimal_places=2)
    end_value = models.DecimalField(max_digits=6, decimal_places=2)
    start_date = models.DateField()
    end_date = models.DateField()
    show_name = models.BooleanField(default=False)
    before_photo = models.ForeignKey('progress.ProgressPhoto', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    after_photo = models.ForeignKey('progress.ProgressPhoto', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    featured = models.BooleanField(default=False)
    # Set by the server when the client shares: the service of the client's agreement with this
    # coach, and the goal of the client's nutrition target, so results compare like with like.
    service = models.ForeignKey(CoachService, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    goal = models.CharField(max_length=20, blank=True, default='', db_default='')

    class Meta:
        ordering = ['-updated_at']
        constraints = [
            models.UniqueConstraint(fields=['client', 'coach'], name='transformation_once_per_coach'),
            models.CheckConstraint(condition=models.Q(kind__in=['weight', 'waist']), name='transformation_kind_valid'),
            models.CheckConstraint(condition=models.Q(end_date__gt=models.F('start_date')), name='transformation_dates_valid'),
            models.CheckConstraint(condition=~models.Q(client=models.F('coach')), name='transformation_not_self'),
        ]
        indexes = [models.Index(fields=['coach', 'featured'], name='transformation_coach_idx')]

    @property
    def weeks(self) -> int:
        return max(1, round((self.end_date - self.start_date).days / 7))

    @property
    def has_photos(self) -> bool:
        return self.before_photo_id is not None and self.after_photo_id is not None


class WeekFeedback(TimeStampedModel):
    """The coach looked at a client's week, and what the two agreed for the next one.

    The coach's comment itself is a message about that week (CoachMessage.week_start), as before;
    this row only adds when it was reviewed and the agreement. It belongs to one collaboration.
    """

    MAX_NEXT_STEPS = 600

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='week_feedback')
    week_start = models.DateField()
    reviewed_at = models.DateTimeField()
    next_steps = models.CharField(max_length=MAX_NEXT_STEPS, blank=True)

    class Meta:
        ordering = ['-week_start']
        constraints = [models.UniqueConstraint(fields=['connection', 'week_start'], name='one_week_feedback_per_week')]


class ClientIntake(TimeStampedModel):
    """A client's answers for his coach at the start of one collaboration. All optional.

    Written by the client for this collaboration only: a later coach never sees it, and this one
    only while the collaboration is active. The client can change or withdraw (delete) it.
    """

    class Place(models.TextChoices):
        GYM = 'gym', _('Gym')
        HOME = 'home', _('Home')
        OUTDOOR = 'outdoor', _('Outdoors')
        MIXED = 'mixed', _('Different places')

    connection = models.OneToOneField(CoachConnection, on_delete=models.CASCADE, related_name='intake')
    goals = models.CharField(max_length=600, blank=True)
    experience = models.CharField(max_length=600, blank=True)
    days_per_week = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MinValueValidator(1), MaxValueValidator(7)])
    place = models.CharField(max_length=10, choices=Place.choices, blank=True)
    equipment = models.CharField(max_length=400, blank=True)
    activities = models.CharField(max_length=400, blank=True)
    # In the client's own words, only if he wants the coach to know.
    limitations = models.CharField(max_length=600, blank=True)
    expectations = models.CharField(max_length=600, blank=True)
    notes = models.CharField(max_length=600, blank=True)


class PaymentRecord(TimeStampedModel):
    """The coach's own note of an amount agreed and what of it was paid outside the app.

    Not a payment: nothing is charged or moved, and only the coach sees it. It stays with him after
    the collaboration ends.
    """

    MAX_AMOUNT = SERVICE_MAX_PRICE

    coach = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='payment_records')
    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='payment_records')
    description = models.CharField(max_length=120)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    paid = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0'))
    currency = models.CharField(max_length=3, choices=CoachService.Currency.choices, default=CoachService.Currency.RSD)
    period_from = models.DateField(null=True, blank=True)
    period_to = models.DateField(null=True, blank=True)
    due_on = models.DateField(null=True, blank=True)
    # When the last part was received (the coach's entry).
    paid_on = models.DateField(null=True, blank=True)
    # Of `paid`, what was received before the month of `paid_on` (earlier instalments).
    paid_before = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal('0'), db_default=Decimal('0'))
    note = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['coach', '-created_at'], name='payment_coach_recent_idx')]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0, amount__lte=SERVICE_MAX_PRICE), name='payment_amount_valid'),
            models.CheckConstraint(condition=models.Q(paid__gte=0, paid__lte=models.F('amount')), name='payment_paid_within_amount'),
            models.CheckConstraint(condition=models.Q(currency__in=SERVICE_CURRENCIES), name='payment_currency_valid'),
            models.CheckConstraint(condition=models.Q(period_to__isnull=True) | models.Q(period_from__isnull=False, period_to__gte=models.F('period_from')), name='payment_period_order'),
        ]

    @property
    def status(self) -> str:
        return 'paid' if self.paid >= self.amount else 'partial' if self.paid > 0 else 'unpaid'


class GoalProposal(TimeStampedModel):
    """A goal the coach suggests. It becomes the client's goal only when he accepts it; his own
    goals are never changed by it. Told apart from the client's own goals for good by this row."""

    class Status(models.TextChoices):
        PENDING = 'pending', _('Waiting')
        ACCEPTED = 'accepted', _('Accepted')
        DECLINED = 'declined', _('Declined')
        WITHDRAWN = 'withdrawn', _('Withdrawn')

    connection = models.ForeignKey(CoachConnection, on_delete=models.CASCADE, related_name='goal_proposals')
    kind = models.CharField(max_length=20)  # progress.models.Goal.Kind
    target_value = models.DecimalField(max_digits=6, decimal_places=2)
    target_date = models.DateField(null=True, blank=True)
    note = models.CharField(max_length=300, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    responded_at = models.DateTimeField(null=True, blank=True)
    goal = models.ForeignKey('progress.Goal', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')

    class Meta:
        ordering = ['-created_at', '-id']
        constraints = [
            models.UniqueConstraint(fields=['connection', 'kind'], condition=models.Q(status='pending'), name='one_pending_goal_proposal'),
        ]
