"""Izvoz svih podataka korisnika: ZIP sa pomak.json (sve) i CSV tabelama (treninzi, ishrana, merenja).

JSON je potpun i mašinski čitljiv; CSV su za tabele (Excel, Google Sheets). Decimale su sa tačkom.
"""

import csv
import io
import json
import zipfile

from django.core.serializers.json import DjangoJSONEncoder
from django.db.models import Prefetch, Q
from django.utils import timezone

from nutrition.models import Food, MealEntry, NutritionDay, NutritionTarget, SavedMeal, PlannedMeal, WeekPlanSlot
from scheduling.models import Booking, SessionPackage
from studio.models import ContentChange
from coaching.models import (
    CoachAssignment, CoachConnection, CoachMessage, CoachNote, CoachProfile, CoachService, CoachStat, ConnectionRequest, Transformation, FavoriteCoach, ExerciseInstruction,
    CoachReview, MealPlanItem, QuickReply, ScheduledMessage, ServiceAgreement, NutritionTemplate, WeeklyNutritionAssignment,
    ClientIntake, GoalProposal, PaymentRecord, WeekFeedback,
)
from progress.models import Goal, Measurement, ProgressPhoto, WeeklyCheckIn
from training.models import Exercise, Routine, ScheduleDay, SessionExercise, TrainingProgram, WorkoutSession

PROFILE_FIELDS = [
    'display_name', 'language', 'is_coach', 'tracks_training', 'tracks_nutrition', 'training_experience',
    'weekly_workouts_target', 'sex', 'birth_date', 'height_cm', 'meals', 'show_bmi_category',
    'is_content_editor',
]
SET_FIELDS = ['set_type', 'weight_kg', 'reps', 'duration_seconds', 'distance_m', 'rpe', 'completed_at']
READINESS_EXPORT = ['sleep_hours', 'hydration', 'stress', 'motivation', 'soreness_upper', 'soreness_lower']
READINESS_CSV = ['sleep_hours', 'motivation', 'stress', 'soreness_upper', 'soreness_lower', 'hydration']
VALUE_FIELDS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g']


def _sets(queryset, fields):
    return [{f: getattr(s, f) for f in fields} for s in queryset]


def collect(user) -> dict:
    profile = user.profile
    sessions = WorkoutSession.objects.filter(owner=user).order_by('started_at').prefetch_related(
        Prefetch('exercises', queryset=SessionExercise.objects.select_related('exercise').prefetch_related('sets')),
    )
    routines = Routine.objects.filter(owner=user).prefetch_related('exercises__exercise', 'exercises__sets')
    foods = Food.objects.filter(owner=user).prefetch_related('portions', 'ingredients__food')
    connections = CoachConnection.objects.filter(Q(client=user) | Q(coach=user)).select_related('coach__profile', 'client__profile')
    return {
        'exported_at': timezone.now(),
        'coaching': {
            'connections': [
                {'id': c.id, 'coach': c.coach.profile.display_name or c.coach.email.split('@')[0], 'client': c.client.profile.display_name or c.client.email.split('@')[0],
                 'share_measurements': c.share_measurements, 'share_nutrition': c.share_nutrition,
                 'share_readiness': c.share_readiness, 'coach_sets_nutrition': c.coach_sets_nutrition,
                 'connected_at': c.created_at,
                 'ended_at': c.ended_at,
                 'checkin_weekday': c.checkin_weekday,
                 # The coach's own marks on his clients: only in the coach's file.
                 **({'favorite': c.coach_favorite, 'tags': c.coach_tags} if c.coach_id == user.pk else {})}
                for c in connections
            ],
            # A coach exports all of his notes; a client only the ones the coach shared with him.
            'notes': [
                {'client': n.connection.client.profile.display_name or n.connection.client.email.split('@')[0],
                 'text': n.text, 'visible_to_client': n.visible_to_client, 'created_at': n.created_at}
                for n in CoachNote.objects.filter(
                    Q(connection__coach=user) | Q(connection__client=user, visible_to_client=True),
                ).select_related('connection__client__profile').order_by('created_at')
            ],
            # The starting questionnaire is the client's: his answers, in his file.
            'starting_questionnaires': list(ClientIntake.objects.filter(connection__client=user).values(
                'connection_id', 'goals', 'experience', 'days_per_week', 'place', 'equipment', 'activities', 'limitations',
                'expectations', 'notes', 'updated_at',
            )),
            'week_feedback': list(WeekFeedback.objects.filter(connection__in=connections).order_by('week_start').values(
                'connection_id', 'week_start', 'reviewed_at', 'next_steps',
            )),
            'goal_proposals': list(GoalProposal.objects.filter(connection__in=connections).order_by('created_at').values(
                'connection_id', 'kind', 'target_value', 'target_date', 'note', 'status', 'created_at', 'responded_at',
            ).filter(Q(connection__client=user) | Q(kind=Goal.Kind.WORKOUTS) | Q(connection__share_measurements=True, connection__ended_at__isnull=True))),
            # A coach's own notes of payments; never part of the client's file.
            'payment_records': list(PaymentRecord.objects.filter(coach=user).order_by('created_at').values(
                'connection_id', 'description', 'amount', 'paid', 'currency', 'period_from', 'period_to', 'due_on', 'paid_on', 'paid_before', 'note', 'created_at',
            )),
            'service_agreements': list(ServiceAgreement.objects.filter(
                Q(connection__coach=user) | Q(connection__client=user),
            ).values('id', 'connection_id', 'service_id', 'replaces_id', 'name', 'category', 'billing_period', 'currency',
                     'price', 'sessions_count', 'status', 'renewal_offered', 'auto_renew', 'starts_on', 'ends_on', 'created_at', 'updated_at')),
            # The coach's own price list (hidden services too).
            'coach_services': list(CoachService.objects.filter(coach=user).order_by('position', 'created_at').values(
                'category', 'name', 'description', 'price_type', 'price', 'currency', 'billing_period',
                'duration_minutes', 'sessions_count', 'free_consultation', 'visible',
            )),
            'coach_profile': CoachProfile.objects.filter(user=user).values(
                'years_experience', 'specialties', 'qualifications', 'bio', 'work_mode', 'gym_name', 'city', 'address',
                'public_latitude', 'public_longitude', 'listed', 'accepting_clients', 'availability', 'open_spots',
                'availability_note',
            ).first(),
            # Results this person shared on a coach's profile, and (for a coach) the ones shared with him.
            'shared_results': list(Transformation.objects.filter(client=user).values(
                'coach_id', 'kind', 'start_value', 'end_value', 'start_date', 'end_date', 'show_name', 'featured', 'created_at')),
            'received_results': list(Transformation.objects.filter(coach=user).values(
                'kind', 'start_value', 'end_value', 'start_date', 'end_date', 'show_name', 'featured', 'created_at')),
            # A coach's profile statistics: daily totals only (who looked is never stored).
            'profile_stats': list(CoachStat.objects.filter(coach=user).order_by('day', 'kind', 'source').values('day', 'kind', 'source', 'count')),
            # Coaches this person saved (who saved a coach is never part of the coach's export).
            'favorite_coaches': [
                {'coach_id': str(f.coach_id), 'saved_at': f.created_at}
                for f in FavoriteCoach.objects.filter(user=user).order_by('created_at')
            ],
            'messages': [
                {'sender_role': 'coach' if m.sender_id == m.connection.coach_id else 'client',
                 'text': m.text, 'created_at': m.created_at, 'has_picture': m.image_id is not None,
                 'edited_at': m.edited_at, 'deleted_at': m.deleted_at, 'pinned': m.pinned_at is not None,
                 'file': {'kind': m.file.kind, 'name': m.file.name, 'size': m.file.size} if m.file_id else None,
                 'shared_item': {k: v for k, v in m.card.items() if k not in ('source', 'coach_id', 'client_id', 'by_coach')} if m.card else None,
                 'reactions': [r.emoji for r in m.reactions.all()]}
                for m in CoachMessage.objects.filter(connection__in=connections).select_related('connection', 'file')
                .defer('file__data', 'file__poster').prefetch_related('reactions').order_by('created_at')
            ],
            # A coach's prepared answers, and his messages still waiting for their time.
            'quick_replies': list(QuickReply.objects.filter(coach=user).values('title', 'text', 'created_at')),
            'scheduled_messages': list(ScheduledMessage.objects.filter(connection__coach=user).values('text', 'send_at')),
            # Requests to work with a coach from the directory, sent or received.
            'connection_requests': [
                {'role': 'coach' if r.coach_id == user.pk else 'client', 'status': r.status, 'message': r.message,
                 'created_at': r.created_at, 'responded_at': r.responded_at}
                for r in ConnectionRequest.objects.filter(Q(coach=user) | Q(client=user)).order_by('created_at')
            ],
            # Coach ratings written by this user, or received as a coach (author by first name, as shown).
            'coach_reviews': [
                {'role': 'coach' if r.coach_id == user.pk else 'author', 'rating': r.rating, 'text': r.text,
                 'created_at': r.created_at, 'updated_at': r.updated_at}
                for r in CoachReview.objects.filter(Q(coach=user) | Q(author=user)).order_by('created_at')
            ],
            'assigned_routines': list(CoachAssignment.objects.filter(connection__client=user).values('routine__name', 'created_at')),
            # Sessions booked with a coach (as client or as coach).
            'bookings': [
                {'session_type': b.type_name, 'starts_at': b.starts_at, 'ends_at': b.ends_at, 'status': b.status,
                 'role': 'coach' if b.coach_id == user.pk else 'client', 'note': b.note, 'attendance': b.attendance or None, 'released': b.released}
                for b in Booking.objects.filter(Q(coach=user) | Q(client=user)).order_by('starts_at')
            ],
            # Session packages (counters of prepaid sessions), as client or as coach.
            'session_packages': list(SessionPackage.objects.filter(Q(coach=user) | Q(client=user)).order_by('valid_from').values(
                'name', 'total', 'adjustment', 'valid_from', 'expires_on', 'note', 'closed_at',
            )),
            # Written for the client, or by the coach.
            'exercise_instructions': list(ExerciseInstruction.objects.filter(connection__in=connections).order_by('created_at').values(
                'exercise__name', 'text', 'created_at', 'updated_at',
            )),
            # The coach's daily meal plan (T7), for the client or by the coach.
            'nutrition_templates': list(NutritionTemplate.objects.filter(coach=user).values('id', 'name', 'items', 'updated_at')),
            'weekly_nutrition_assignments': list(WeeklyNutritionAssignment.objects.filter(connection__in=connections).values(
                'connection_id', 'week_start', 'items', 'updated_at',
            )),
            'meal_plan_items': list(MealPlanItem.objects.filter(connection__in=connections).order_by('connection_id', 'position').values(
                'meal', 'food__name', 'grams', 'portion_name', 'created_at',
            )),
        },
        'account': {'email': user.email, 'date_joined': user.date_joined, 'profile': {f: getattr(profile, f) for f in PROFILE_FIELDS}},
        'measurements': list(Measurement.objects.filter(user=user).order_by('measured_on').values('kind', 'value', 'measured_on', 'note')),
        # The pictures themselves are files in the ZIP (slike_napretka/).
        'progress_photos': [
            {'file': _photo_file(p), 'taken_on': p.taken_on, 'pose': p.pose, 'note': p.note}
            for p in ProgressPhoto.objects.filter(user=user).defer('data').order_by('taken_on', 'created_at')
        ],
        'weekly_checkins': list(WeeklyCheckIn.objects.filter(user=user).order_by('week_start').values(
            'week_start', 'energy', 'progress', 'nutrition', 'satisfaction', 'hardest', 'notes',
            'week_rating', 'sleep', 'recovery', 'change_wish',
        )),
        'goals': list(Goal.objects.filter(user=user).values(
            'kind', 'start_value', 'target_value', 'start_date', 'target_date', 'status', 'closed_on',
        )),
        'custom_exercises': list(Exercise.objects.filter(owner=user).values('id', 'name', 'equipment', 'measurement', 'load_mode', 'unilateral', 'muscle', 'archived_at', 'coach_name')),
        'schedule': [
            {'weekday': d.weekday, 'routine': d.routine.name}
            for d in ScheduleDay.objects.filter(owner=user).select_related('routine')
        ],
        'training_program': [
            {
                'name': p.name, 'starts_on': p.starts_on, 'weeks': p.weeks,
                'days': list(p.days.values('week', 'weekday', 'routine__name')),
                'changes': list(p.changes.values('week', 'exercise__name', 'scope', 'reps', 'weight_kg', 'sets', 'seconds', 'rpe')),
            }
            for p in TrainingProgram.objects.filter(owner=user)
        ],
        'routines': [
            {
                'name': r.name, 'notes': r.notes, 'archived_at': r.archived_at,
                'exercises': [
                    {
                        'exercise': e.exercise.name, 'rest_seconds': e.rest_seconds, 'notes': e.notes,
                        'superset': e.superset,
                        'sets': _sets(e.sets.all(), ['set_type', 'reps_min', 'reps_max', 'weight_kg', 'duration_seconds', 'distance_m', 'rpe']),
                    }
                    for e in r.exercises.all()
                ],
            }
            for r in routines
        ],
        'workouts': [
            {
                'name': s.name, 'started_at': s.started_at, 'finished_at': s.finished_at, 'feeling': s.feeling, 'notes': s.notes,
                'readiness': {f: getattr(s, f) for f in READINESS_EXPORT},
                'edited_at': s.edited_at, 'utc_offset_minutes': s.utc_offset_minutes,
                'exercises': [
                    {'exercise': e.exercise.name, 'notes': e.notes, 'superset': e.superset, 'sets': _sets(e.sets.all(), SET_FIELDS)}
                    for e in s.exercises.all()
                ],
            }
            for s in sessions
        ],
        'nutrition': {
            'entries': list(MealEntry.objects.filter(owner=user).order_by('date', 'created_at').values(
                'date', 'meal', 'name', 'grams', 'portion_name', *VALUE_FIELDS,
            )),
            'days': list(NutritionDay.objects.filter(owner=user).order_by('date').values('date', 'status')),
            'targets': list(NutritionTarget.objects.filter(owner=user).order_by('valid_from').values(
                'valid_from', 'mode', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'method', 'inputs', 'explanation',
            )),
            'foods_and_recipes': [
                {
                    'name': f.name, 'source': f.source, 'state': f.state, 'archived_at': f.archived_at,
                    'per_100g': {v: getattr(f, v) for v in VALUE_FIELDS},
                    'portions': [{'name': p.name, 'grams': p.grams} for p in f.portions.all()],
                    'recipe_mass_g': f.recipe_mass_g,
                    'recipe_servings': f.recipe_servings,
                    'ingredients': [{'food': i.food.name, 'grams': i.grams} for i in f.ingredients.all()],
                }
                for f in foods
            ],
            # Edits of the shared library made in Pomak Studio.
            'studio_changes': list(ContentChange.objects.filter(editor=user).order_by('created_at').values(
                'kind', 'name', 'action', 'created_at',
            )),
            # Foods this user added to the shared database (they stay shared after account deletion).
            'shared_foods_added': [
                {'name': f.name, 'barcode': f.barcode, 'verified': f.verified_at is not None, 'per_100g': {v: getattr(f, v) for v in VALUE_FIELDS}}
                for f in Food.objects.filter(created_by=user, owner__isnull=True)
            ],
            'week_plan': list(WeekPlanSlot.objects.filter(owner=user, saved_meal__owner=user).values(
                'weekday', 'meal', 'saved_meal__name', 'saved_meal_id',
            )),
            'planned_meals': list(PlannedMeal.objects.filter(owner=user, saved_meal__owner=user).values(
                'date', 'meal', 'saved_meal__name', 'saved_meal_id',
            )),
            'saved_meals': [
                {'name': m.name, 'items': list(m.items.values('food__name', 'grams', 'portion_name', 'name', *VALUE_FIELDS))}
                for m in SavedMeal.objects.filter(owner=user)
            ],
        },
    }


def _safe_csv_cell(value):
    # Excel/Sheets may execute a spreadsheet formula even in a quoted CSV
    # field. Escape any user-controlled string that starts like one.
    if isinstance(value, str) and value.lstrip(' \t\r\n').startswith(('=', '+', '-', '@')):
        return "'" + value
    return value


def _csv(header, rows) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(header)
    writer.writerows([_safe_csv_cell(cell) for cell in row] for row in rows)
    # BOM da Excel prepozna UTF-8 (š, đ, č).
    return '﻿' + out.getvalue()


def build_zip(user) -> bytes:
    data = collect(user)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('pomak.json', json.dumps(data, cls=DjangoJSONEncoder, ensure_ascii=False, indent=2))
        z.writestr('treninzi.csv', _csv(
            ['datum', 'trening', 'vezba', 'serija', 'vrsta', 'tezina_kg', 'ponavljanja', 'trajanje_s', 'distanca_m', 'rpe'],
            [
                [timezone.localtime(w['started_at']).date(), w['name'], e['exercise'], i + 1, s['set_type'],
                 s['weight_kg'], s['reps'], s['duration_seconds'], s['distance_m'], s['rpe']]
                for w in data['workouts'] for e in w['exercises'] for i, s in enumerate(e['sets'])
            ],
        ))
        # Pre-workout check-in: one row per workout that has one (1-5 scales, sleep in hours).
        z.writestr('spremnost.csv', _csv(
            ['datum', 'trening', 'san_h', 'motivacija', 'stres', 'upala_gornji_deo', 'upala_donji_deo', 'hidratacija'],
            [
                [timezone.localtime(w['started_at']).date(), w['name'], *[w['readiness'][f] for f in READINESS_CSV]]
                for w in data['workouts'] if any(v is not None for v in w['readiness'].values())
            ],
        ))
        z.writestr('ishrana.csv', _csv(
            ['datum', 'obrok', 'naziv', 'grami', 'kcal', 'proteini_g', 'uh_g', 'masti_g', 'vlakna_g'],
            [[e['date'], e['meal'], e['name'], e['grams'], *[e[v] for v in VALUE_FIELDS]] for e in data['nutrition']['entries']],
        ))
        z.writestr('merenja.csv', _csv(
            ['datum', 'vrsta', 'vrednost', 'napomena'],
            [[m['measured_on'], m['kind'], m['value'], m['note']] for m in data['measurements']],
        ))
        # One picture at a time, so a large collection never sits in memory twice.
        for photo in ProgressPhoto.objects.filter(user=user).only('id', 'taken_on', 'pose').iterator():
            z.writestr(_photo_file(photo), bytes(ProgressPhoto.objects.values_list('data', flat=True).get(pk=photo.pk)))
    return buffer.getvalue()


def _photo_file(photo) -> str:
    return f'slike_napretka/{photo.taken_on}-{photo.pose}-{str(photo.id)[:8]}.jpg'
