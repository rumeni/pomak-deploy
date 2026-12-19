from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from core.models import TimeStampedModel
from core.text import normalize_search

# RPE (rate of perceived exertion) in half steps, 1-10. 10 = nothing left in the tank.
RPE_VALIDATORS = [MinValueValidator(1), MaxValueValidator(10)]
SCALE_VALIDATORS = [MinValueValidator(1), MaxValueValidator(5)]
READINESS_FIELDS = ('sleep_hours', 'hydration', 'stress', 'motivation', 'soreness_upper', 'soreness_lower')


class Exercise(TimeStampedModel):
    """Vežba iz zajedničke biblioteke (owner=None) ili lična vežba korisnika."""

    class Equipment(models.TextChoices):
        BARBELL = 'barbell', _('Barbell')
        DUMBBELL = 'dumbbell', _('Dumbbells')
        MACHINE = 'machine', _('Machine')
        CABLE = 'cable', _('Cable')
        BODYWEIGHT = 'bodyweight', _('Bodyweight')
        KETTLEBELL = 'kettlebell', _('Kettlebell')
        BAND = 'band', _('Resistance band')
        OTHER = 'other', _('Other')

    class Measurement(models.TextChoices):
        WEIGHT_REPS = 'weight_reps', _('Weight and reps')
        BODYWEIGHT_REPS = 'bodyweight_reps', _('Bodyweight reps')
        WEIGHTED_BODYWEIGHT = 'weighted_bodyweight', _('Bodyweight + added weight')
        ASSISTED_BODYWEIGHT = 'assisted_bodyweight', _('Assisted bodyweight')
        DURATION = 'duration', _('Duration')
        DISTANCE_DURATION = 'distance_duration', _('Distance and duration')

    class LoadMode(models.TextChoices):
        TOTAL = 'total', _('Total weight')
        PER_SIDE = 'per_side', _('Per dumbbell / side')

    class Muscle(models.TextChoices):
        CHEST = 'chest', _('Chest')
        BACK = 'back', _('Back')
        SHOULDERS = 'shoulders', _('Shoulders')
        BICEPS = 'biceps', _('Biceps')
        TRICEPS = 'triceps', _('Triceps')
        LEGS = 'legs', _('Legs')
        GLUTES = 'glutes', _('Glutes')
        CORE = 'core', _('Core')
        FULL_BODY = 'full_body', _('Full body')
        CARDIO = 'cardio', _('Cardio')

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name='custom_exercises',
    )
    # Stabilan ključ zajedničkih vežbi, da kasnija ažuriranja biblioteke nađu isti zapis.
    slug = models.SlugField(max_length=80, unique=True, null=True, blank=True)
    name = models.CharField(max_length=120)
    # Naziv na engleskom za zajedničku biblioteku; lične vežbe imaju samo naziv koji je korisnik upisao.
    name_en = models.CharField(max_length=120, blank=True)
    aliases = models.CharField(max_length=300, blank=True, help_text=_('Other names, separated by commas.'))
    search_name = models.CharField(max_length=1300, editable=False, db_index=True)
    equipment = models.CharField(max_length=20, choices=Equipment.choices)
    measurement = models.CharField(max_length=30, choices=Measurement.choices)
    load_mode = models.CharField(max_length=10, choices=LoadMode.choices, default=LoadMode.TOTAL)
    # Done one side at a time (Bulgarian split squat, one-arm row): reps are entered per side and
    # shown as "10 + 10", and the volume counts both sides.
    unilateral = models.BooleanField(default=False, db_default=False)
    muscle = models.CharField(max_length=20, choices=Muscle.choices)
    instructions = models.TextField(blank=True)
    # Uputstvo na engleskom (zajednička biblioteka); prikazuje se po jeziku aplikacije kao i naziv.
    instructions_en = models.TextField(blank=True)
    # Where the exercise is listed in the library besides its muscle group:
    # [{"muscle": "chest", "focus": "upper_chest", "joint": "compound"}, ...]. Shared exercises only.
    categories = models.JSONField(default=list, db_default=[], blank=True)
    # Prepared in Pomak Studio and not published yet: only content editors see it.
    is_draft = models.BooleanField(default=False, db_default=False)
    # Vežba se nikad ne briše: stari rezultati moraju da ostanu čitljivi.
    archived_at = models.DateTimeField(null=True, blank=True)
    # Klijentova kopija trenerove privatne vežbe, napravljena pri dodeli treninga. Pripada klijentu
    # (ostaje mu i posle prekida saradnje) i nikad ne ulazi u zajedničku biblioteku. Ime trenera je
    # zapamćeno kao oznaka, da ostane i kad trener promeni ime ili obriše nalog.
    source_exercise = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    coach_name = models.CharField(max_length=80, blank=True, db_default='')

    class Meta:
        ordering = ['name']
        constraints = [
            # Ponovna dodela iste trenerove vežbe koristi postojeću kopiju umesto nove.
            models.UniqueConstraint(
                fields=['owner', 'source_exercise'], condition=models.Q(source_exercise__isnull=False),
                name='one_client_copy_per_coach_exercise',
            ),
        ]

    def __str__(self):
        return self.name

    @property
    def volume_factor(self) -> int:
        """Both sides count: weight entered per dumbbell, or reps entered per side (not both: a
        one-arm row is one dumbbell, its reps per arm)."""
        return 2 if self.load_mode == self.LoadMode.PER_SIDE or self.unilateral else 1

    def save(self, *args, **kwargs):
        self.search_name = normalize_search(f'{self.name} {self.name_en} {self.aliases}')
        super().save(*args, **kwargs)

    @classmethod
    def visible_to(cls, user):
        return cls.objects.filter(Q(owner__isnull=True, is_draft=False) | Q(owner=user))

    @classmethod
    def published(cls):
        """The shared library as everyone can use it now."""
        return cls.objects.filter(owner__isnull=True, is_draft=False, archived_at__isnull=True)


class Routine(TimeStampedModel):
    """Ponovljiv trening: redosled vežbi i planirane serije."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='routines')
    name = models.CharField(max_length=100)
    notes = models.TextField(blank=True)
    # Stable provenance for an imported suggested program; not shown in the editor.
    program_key = models.CharField(max_length=80, blank=True, db_index=True)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-updated_at']

    def __str__(self):
        return self.name

    @property
    def from_coach(self) -> bool:
        """Given by the athlete's current coach, who alone decides what is in it. Once the
        collaboration ends it is an ordinary workout of the athlete's."""
        assignment = getattr(self, 'coaching_assignment', None)
        return assignment is not None and assignment.connection.ended_at is None


class RoutineExercise(TimeStampedModel):
    routine = models.ForeignKey(Routine, on_delete=models.CASCADE, related_name='exercises')
    exercise = models.ForeignKey(Exercise, on_delete=models.RESTRICT, related_name='+')
    position = models.PositiveSmallIntegerField()
    rest_seconds = models.PositiveSmallIntegerField(null=True, blank=True)
    notes = models.CharField(max_length=300, blank=True)
    # Superset / tri-set: exercises next to each other with the same number are done back to back
    # (A1 -> A2 -> rest). Numbered 1, 2 ... in routine order; empty for an exercise on its own.
    superset = models.PositiveSmallIntegerField(null=True, blank=True)

    class Meta:
        ordering = ['position']


class RoutineSet(TimeStampedModel):
    """Planirana serija. Polja koja se koriste zavise od vrste merenja vežbe."""

    class SetType(models.TextChoices):
        WARMUP = 'warmup', _('Warm-up')
        WORKING = 'working', _('Working')

    routine_exercise = models.ForeignKey(RoutineExercise, on_delete=models.CASCADE, related_name='sets')
    position = models.PositiveSmallIntegerField()
    set_type = models.CharField(max_length=10, choices=SetType.choices, default=SetType.WORKING)
    reps_min = models.PositiveSmallIntegerField(null=True, blank=True)
    reps_max = models.PositiveSmallIntegerField(null=True, blank=True)
    weight_kg = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True)
    duration_seconds = models.PositiveIntegerField(null=True, blank=True)
    distance_m = models.PositiveIntegerField(null=True, blank=True)
    # Target intensity prescribed for the set (e.g. 3 x 5 @ RPE 8).
    rpe = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True, validators=RPE_VALIDATORS)

    class Meta:
        ordering = ['position']


class WorkoutSession(TimeStampedModel):
    """Odrađen trening. Čuva plan kakav je bio na početku (plan_snapshot), pa kasnije
    izmene rutine ne menjaju istoriju."""

    class Feeling(models.IntegerChoices):
        VERY_HARD = 1, _('Very hard')
        HARD = 2, _('Hard')
        OK = 3, _('Okay')
        GOOD = 4, _('Good')
        GREAT = 5, _('Great')

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='workout_sessions')
    routine = models.ForeignKey(Routine, null=True, blank=True, on_delete=models.SET_NULL, related_name='sessions')
    name = models.CharField(max_length=100)
    started_at = models.DateTimeField()
    finished_at = models.DateTimeField()
    plan_snapshot = models.JSONField(null=True, blank=True)
    feeling = models.PositiveSmallIntegerField(choices=Feeling.choices, null=True, blank=True)
    notes = models.TextField(blank=True)

    # Pre-workout readiness check-in. Every answer is optional. Scales run 1-5 where a
    # higher number means "more of it" (more stress, more soreness), not "better".
    sleep_hours = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MaxValueValidator(14)])
    hydration = models.PositiveSmallIntegerField(null=True, blank=True, validators=SCALE_VALIDATORS)
    stress = models.PositiveSmallIntegerField(null=True, blank=True, validators=SCALE_VALIDATORS)
    motivation = models.PositiveSmallIntegerField(null=True, blank=True, validators=SCALE_VALIDATORS)
    soreness_upper = models.PositiveSmallIntegerField(null=True, blank=True, validators=SCALE_VALIDATORS)
    soreness_lower = models.PositiveSmallIntegerField(null=True, blank=True, validators=SCALE_VALIDATORS)
    # Set when the athlete corrects a finished workout, so the coach can see it was changed.
    edited_at = models.DateTimeField(null=True, blank=True)
    # The athlete's clock at the start (minutes east of UTC, e.g. 60 in winter in Serbia). The
    # workout counts on that local day and week, even after a move to another time zone. Older
    # apps do not send it: then Europe/Belgrade applies.
    utc_offset_minutes = models.SmallIntegerField(null=True, blank=True)

    MAX_UTC_OFFSET = 14 * 60

    class Meta:
        ordering = ['-started_at']
        indexes = [models.Index(fields=['owner', '-started_at'])]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(utc_offset_minutes__isnull=True)
                | models.Q(utc_offset_minutes__gte=-14 * 60, utc_offset_minutes__lte=14 * 60),
                name='workout_session_utc_offset_range',
            ),
        ]

    def __str__(self):
        return f'{self.name} ({self.started_at:%Y-%m-%d})'


class SessionExercise(TimeStampedModel):
    session = models.ForeignKey(WorkoutSession, on_delete=models.CASCADE, related_name='exercises')
    exercise = models.ForeignKey(Exercise, on_delete=models.RESTRICT, related_name='+')
    position = models.PositiveSmallIntegerField()
    notes = models.CharField(max_length=300, blank=True)
    # The superset this exercise was done in (same meaning as RoutineExercise.superset).
    superset = models.PositiveSmallIntegerField(null=True, blank=True)

    class Meta:
        ordering = ['position']


class SetLog(TimeStampedModel):
    """Potvrđena serija. Nepotvrđene (samo ponuđene) vrednosti se nikad ne čuvaju kao rezultat."""

    session_exercise = models.ForeignKey(SessionExercise, on_delete=models.CASCADE, related_name='sets')
    position = models.PositiveSmallIntegerField()
    set_type = models.CharField(max_length=10, choices=RoutineSet.SetType.choices, default=RoutineSet.SetType.WORKING)
    weight_kg = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True)
    reps = models.PositiveSmallIntegerField(null=True, blank=True)
    duration_seconds = models.PositiveIntegerField(null=True, blank=True)
    distance_m = models.PositiveIntegerField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    # How hard the set felt (RPE); optional.
    rpe = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True, validators=RPE_VALIDATORS)
    # Ko je upisao rezultat; u fazi 2 to može biti i trener tokom treninga uživo.
    logged_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')

    class Meta:
        ordering = ['position']


class ScheduleDay(TimeStampedModel):
    """The athlete's own week: which of his routines he trains on a weekday (0 = Monday).

    For athletes without a coach; a coach's plan takes over while there is one. Days without a
    row are rest days. A routine deleted later simply leaves its day empty.
    """

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='schedule_days')
    weekday = models.PositiveSmallIntegerField(validators=[MaxValueValidator(6)])
    routine = models.ForeignKey(Routine, on_delete=models.CASCADE, related_name='+')

    class Meta:
        ordering = ['weekday']
        constraints = [models.UniqueConstraint(fields=['owner', 'weekday'], name='schedule_one_routine_per_day')]


class TrainingProgram(TimeStampedModel):
    """The athlete's own program: a number of weeks, each with its days, and how they progress.

    Nothing is copied per week. A day points at one of his routines (the starting sets, reps and
    weights) and `ProgramChange` rows say what is different from a week on; the app works out
    each week's workout from the two, so editing the routine carries through the whole program.
    """

    MAX_WEEKS = 52

    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='training_program')
    name = models.CharField(max_length=100)
    # History boundary for legacy clients, not a calendar schedule.
    starts_on = models.DateField()
    weeks = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(MAX_WEEKS)])
    # Earliest start allowed for a later-added week, so old unmarked repeats cannot
    # be replayed as training in a week that did not exist at the time.
    week_added_at = models.JSONField(default=dict, db_default={}, blank=True)
    # Explicit progress decisions, never synthetic workout sessions.
    skipped_weeks = models.JSONField(default=dict, db_default={}, blank=True)

    def __str__(self):
        return self.name


class ProgramDay(TimeStampedModel):
    """One of the athlete's routines on a weekday of a program week; other days are rest days."""

    program = models.ForeignKey(TrainingProgram, on_delete=models.CASCADE, related_name='days')
    week = models.PositiveSmallIntegerField()
    weekday = models.PositiveSmallIntegerField(validators=[MaxValueValidator(6)])
    routine = models.ForeignKey(Routine, on_delete=models.CASCADE, related_name='+')

    class Meta:
        ordering = ['week', 'weekday']
        constraints = [models.UniqueConstraint(fields=['program', 'week', 'weekday'], name='program_one_routine_per_day')]


class ProgramChange(TimeStampedModel):
    """What changes from week `week` on, compared with the routine: +2 reps, +2.5 kg, -1 set ..."""

    class Scope(models.TextChoices):
        ONCE = 'once', _('Only this week')
        ONWARD = 'onward', _('From this week on')
        WEEKLY = 'weekly', _('Again every week')

    program = models.ForeignKey(TrainingProgram, on_delete=models.CASCADE, related_name='changes')
    week = models.PositiveSmallIntegerField()
    position = models.PositiveSmallIntegerField()
    # Empty: every exercise of the week.
    exercise = models.ForeignKey(Exercise, null=True, blank=True, on_delete=models.CASCADE, related_name='+')
    # Empty: in every workout. Set: only in this workout of the program (the same exercise may
    # progress differently in two workouts).
    routine = models.ForeignKey(Routine, null=True, blank=True, on_delete=models.CASCADE, related_name='+')
    # Empty: every time the exercise is in the workout. N: only its Nth appearance there (an exercise
    # done twice in one workout, e.g. heavy and then light).
    occurrence = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MinValueValidator(1), MaxValueValidator(50)])
    scope = models.CharField(max_length=10, choices=Scope.choices, default=Scope.ONWARD)
    reps = models.SmallIntegerField(default=0)
    weight_kg = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    sets = models.SmallIntegerField(default=0)
    seconds = models.SmallIntegerField(default=0)
    rpe = models.DecimalField(max_digits=3, decimal_places=1, default=0, db_default=0)

    class Meta:
        ordering = ['week', 'position']


class ProgramNote(TimeStampedModel):
    """Words for one week of the program, as written: tempo, reps in reserve, a circuit, a deload.

    Only that week; a note is not a number and is never added up. Neither workout nor exercise: the
    whole week. A workout: that workout in that week. An exercise (with or without a workout, and its
    Nth appearance there): that exercise.
    """

    program = models.ForeignKey(TrainingProgram, on_delete=models.CASCADE, related_name='notes')
    week = models.PositiveSmallIntegerField()
    position = models.PositiveSmallIntegerField()
    routine = models.ForeignKey(Routine, null=True, blank=True, on_delete=models.CASCADE, related_name='+')
    exercise = models.ForeignKey(Exercise, null=True, blank=True, on_delete=models.CASCADE, related_name='+')
    occurrence = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MinValueValidator(1), MaxValueValidator(50)])
    text = models.CharField(max_length=300)

    class Meta:
        ordering = ['week', 'position']
