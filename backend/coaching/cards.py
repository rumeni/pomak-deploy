"""Things from the app sent in a conversation as cards: tapping one opens it in the app.

A card is a small snapshot (what it is called, its date, a few numbers) plus the ID each side opens.
Facts only: the app writes the labels in the reader's language and decides the address.

- What a coach sends that is his own (a workout, a meal, a private exercise) is copied to the
  client at that moment, exactly as when he assigns it, so the client can always open it.
- What belongs to the client (measurements, progress photos, reports, the diary) keeps its rules.
  Sent by the client it is his own message, so the card carries the value. Sent by the coach it needs
  the client's consent and carries only which one it is: opening it asks for the consent again.
"""

import datetime
from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import ValidationError

from core.search import search_and_order
from core.text import normalize_search
from nutrition.models import Food, Meal, MealEntry, SavedMeal, SavedMealItem
from progress.models import Measurement, ProgressPhoto
from scheduling.models import Booking
from training.models import Exercise, Routine, WorkoutSession

from .models import CoachAssignment
from .plans import assignable_routine, client_exercise, copy_routine, version_on

MAX_OPTIONS = 30
MAX_PHOTO_OPTIONS = 12
MAX_ITEMS = 12
WEEKS_BACK = 8
VALUES = ('kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g')

NOT_AVAILABLE = _('That can no longer be sent. Choose again.')


class Sender:
    """Who is sending in which collaboration."""

    def __init__(self, connection, user):
        self.connection, self.user, self.client = connection, user, connection.client
        self.is_coach = connection.coach_id == user.pk


def _named(queryset, query, field='name'):
    """Rows whose name has every word of the query (accents and script do not matter)."""
    rows = list(queryset[:200])
    words = normalize_search(query).split()
    return [r for r in rows if all(w in normalize_search(getattr(r, field)) for w in words)][:MAX_OPTIONS]


def _number(value):
    return None if value is None else f'{Decimal(value).normalize():f}'


# ---- one kind at a time: rows(sender, query) lists them, describe(sender, row) is the snapshot ---

def _exercises(sender):
    rows = Exercise.objects.filter(archived_at__isnull=True, is_draft=False)
    # The coach cannot open a client's private exercise, so a client sends shared ones.
    return rows.filter(owner__isnull=True) | rows.filter(owner=sender.user) if sender.is_coach else rows.filter(owner__isnull=True)


def exercise_rows(sender, query):
    return search_and_order(_exercises(sender), query)[:MAX_OPTIONS]


def exercise_find(sender, ident):
    return _exercises(sender).filter(pk=ident).first()


def exercise_describe(sender, row):
    return {'name': row.name, 'name_en': row.name_en, 'muscle': row.muscle}


def exercise_ids(sender, row):
    theirs = client_exercise(row, sender.client, sender.user) if sender.is_coach else row
    return {'coach': row.pk, 'client': theirs.pk}


def _workouts(sender):
    if sender.is_coach:
        return Routine.objects.filter(owner=sender.user, archived_at__isnull=True, exercises__isnull=False).distinct().order_by('-updated_at')
    return WorkoutSession.objects.filter(owner=sender.client).order_by('-started_at')


def workout_rows(sender, query):
    return _named(_workouts(sender).prefetch_related('exercises'), query)


def workout_find(sender, ident):
    return _workouts(sender).filter(pk=ident).first()


def workout_describe(sender, row):
    data = {'name': row.name, 'exercises': len(row.exercises.all())}
    if not sender.is_coach:
        data['date'] = row.started_at.isoformat()
        data['minutes'] = max(1, round((row.finished_at - row.started_at).total_seconds() / 60))
    return data


def workout_ids(sender, row):
    if not sender.is_coach:
        return {'coach': row.pk, 'client': row.pk}
    copy = copy_routine(assignable_routine(sender.user, row.pk), sender.client)
    CoachAssignment.objects.create(connection=sender.connection, routine=copy)
    return {'coach': row.pk, 'client': copy.pk}


def program_rows(sender, query=''):
    plan = getattr(sender.connection, 'plan', None)
    if plan is None:
        return []
    today = timezone.localdate()
    versions = [v for v in plan.versions.prefetch_related('days').order_by('valid_from', 'created_at') if v.days.all()]
    started = [v for v in versions if v.valid_from <= today]
    current = version_on(versions, today) or (started[-1] if started else None)
    return ([current] if current else []) + [v for v in versions if v.valid_from > today]


def program_describe(sender, row):
    return {'name': row.name, 'date': row.valid_from.isoformat(), 'weeks': row.program_weeks}


def nutrition_plan_rows(sender, query=''):
    from .weekly_nutrition import current_plan, plan_items

    connection = sender.connection
    if not connection.coach_sets_nutrition:
        return []
    plan = current_plan(connection)
    return [plan or connection] if plan_items(connection, plan) else []


def nutrition_plan_describe(sender, row):
    return {'date': timezone.localdate(row.updated_at).isoformat()}


def _total_kcal(items):
    total = Decimal(0)
    for item in items:
        if item.food_id and item.grams is not None:
            total += item.food.kcal * item.grams / 100
        elif item.kcal is not None:
            total += item.kcal
    return str(round(total))


def _food_line(name, grams, name_en=''):
    return {'name': name, 'name_en': name_en, 'grams': _number(grams)}


class DiaryMeal:
    """What the client wrote down for one meal of one day."""

    def __init__(self, date, meal, entries):
        self.date, self.meal, self.entries = date, meal, entries
        self.pk = f'{date.isoformat()}:{meal}'


def _diary_meals(owner, **filters):
    groups = {}
    for entry in MealEntry.objects.filter(owner=owner, **filters).order_by('-date', 'created_at')[:300]:
        groups.setdefault((entry.date, entry.meal), []).append(entry)
    order = list(Meal.values)
    return [DiaryMeal(d, m, rows) for (d, m), rows in sorted(groups.items(), key=lambda g: (-g[0][0].toordinal(), -order.index(g[0][1])))]


def _saved_meals(sender):
    return SavedMeal.objects.filter(owner=sender.user, archived_at__isnull=True).prefetch_related('items__food').order_by('name')


def meal_rows(sender, query):
    if sender.is_coach:
        return _named(_saved_meals(sender), query)
    today = timezone.localdate()
    return _diary_meals(sender.client, date__gte=today - datetime.timedelta(days=7), date__lte=today + datetime.timedelta(days=1))[:MAX_OPTIONS]


def meal_find(sender, ident):
    if sender.is_coach:
        return _saved_meals(sender).filter(pk=ident).first()
    raw_date, _colon, meal = str(ident).partition(':')
    return next(iter(_diary_meals(sender.client, date=datetime.date.fromisoformat(raw_date), meal=meal)), None)


def meal_describe(sender, row):
    if sender.is_coach:
        items = list(row.items.all())
        lines = [_food_line(i.food.name, i.grams, i.food.name_en) if i.food_id else _food_line(i.name, None) for i in items]
        return {'name': row.name, 'kcal': _total_kcal(items), 'items': lines[:MAX_ITEMS], 'more': max(0, len(lines) - MAX_ITEMS)}
    lines = [_food_line(e.name, e.grams) for e in row.entries]
    return {'meal': row.meal, 'date': row.date.isoformat(), 'kcal': str(round(sum(e.kcal for e in row.entries))),
            'items': lines[:MAX_ITEMS], 'more': max(0, len(lines) - MAX_ITEMS)}


def meal_ids(sender, row):
    if not sender.is_coach:
        return {'coach': None, 'client': row.pk}
    copy = SavedMeal.objects.create(owner=sender.client, name=row.name)
    items = []
    for item in row.items.all():
        food = item.food
        if food is None or (food.owner_id is None and not food.is_draft):
            fields = {f: getattr(item, f) for f in ('food', 'grams', 'portion_name', 'name', *VALUES)}
        else:
            # The coach's own food or recipe: the client gets what it amounts to, not the coach's entry.
            values = {v: getattr(food, v) for v in VALUES}
            fields = {'name': food.name, **{v: None if x is None else round(x * item.grams / 100, 1) for v, x in values.items()}}
        items.append(SavedMealItem(saved_meal=copy, position=item.position, **fields))
    SavedMealItem.objects.bulk_create(items)
    return {'coach': row.pk, 'client': copy.pk}


def food_rows(sender, query):
    return search_and_order(Food.published().filter(catalog_hidden=False), query)[:MAX_OPTIONS]


def food_find(sender, ident):
    return Food.published().filter(pk=ident).first()


def food_describe(sender, row):
    return {'name': row.name, 'name_en': row.name_en, 'kcal': _number(row.kcal), 'protein_g': _number(row.protein_g),
            'carbs_g': _number(row.carbs_g), 'fat_g': _number(row.fat_g)}


def _bookings(sender):
    since = timezone.now() - datetime.timedelta(days=14)
    return Booking.objects.filter(connection=sender.connection, status__in=Booking.HOLDS_TIME, starts_at__gte=since).order_by('starts_at')


def booking_rows(sender, query=''):
    # What is ahead first, then what was.
    now = timezone.now()
    rows = list(_bookings(sender)[:100])
    return ([b for b in rows if b.ends_at > now] + [b for b in reversed(rows) if b.ends_at <= now])[:MAX_OPTIONS]


def booking_find(sender, ident):
    return _bookings(sender).filter(pk=ident).first()


def booking_describe(sender, row):
    return {'name': row.type_name, 'date': row.starts_at.isoformat()}


class Week:
    def __init__(self, monday):
        self.monday, self.pk = monday, monday.isoformat()


def week_rows(sender, query=''):
    today = timezone.localdate()
    monday = today - datetime.timedelta(days=today.weekday())
    return [Week(monday - datetime.timedelta(weeks=n)) for n in range(WEEKS_BACK + 1)]


def week_describe(sender, row):
    return {'date': row.pk}


def _measurements(sender):
    if sender.is_coach and not sender.connection.share_measurements:
        return Measurement.objects.none()
    return Measurement.objects.filter(user=sender.client).order_by('-measured_on', '-created_at')


def measurement_rows(sender, query=''):
    return _measurements(sender)[:MAX_OPTIONS]


def measurement_find(sender, ident):
    return _measurements(sender).filter(pk=ident).first()


def measurement_describe(sender, row):
    data = {'measure': row.kind, 'date': row.measured_on.isoformat()}
    return data if sender.is_coach else {**data, 'value': _number(row.value), 'unit': row.unit}


def _photos(sender):
    if sender.is_coach and not sender.connection.share_measurements:
        return ProgressPhoto.objects.none()
    return ProgressPhoto.objects.filter(user=sender.client).defer('data')


def photo_rows(sender, query=''):
    return _photos(sender)[:MAX_PHOTO_OPTIONS]


def photo_find(sender, ident):
    return _photos(sender).filter(pk=ident).first()


def photo_describe(sender, row):
    return {'date': row.taken_on.isoformat(), 'pose': row.pose}


def _find_in_rows(rows):
    """For short lists: the one with this ID among what is offered."""
    return lambda sender, ident: next((r for r in rows(sender) if str(r.pk) == ident), None)


def _same_for_both(sender, row):
    return {'coach': row.pk, 'client': row.pk}


# rows to choose from, one by its ID, its snapshot, the ID each side opens (copying if needed)
HANDLERS = {
    'exercise': (exercise_rows, exercise_find, exercise_describe, exercise_ids),
    'workout': (workout_rows, workout_find, workout_describe, workout_ids),
    'program': (program_rows, _find_in_rows(program_rows), program_describe, _same_for_both),
    'nutrition_plan': (nutrition_plan_rows, _find_in_rows(nutrition_plan_rows), nutrition_plan_describe, _same_for_both),
    'meal': (meal_rows, meal_find, meal_describe, meal_ids),
    'food': (food_rows, food_find, food_describe, _same_for_both),
    'booking': (booking_rows, booking_find, booking_describe, _same_for_both),
    'week': (week_rows, _find_in_rows(week_rows), week_describe, _same_for_both),
    'measurement': (measurement_rows, measurement_find, measurement_describe, _same_for_both),
    'photo': (photo_rows, photo_find, photo_describe, _same_for_both),
}
KINDS = tuple(HANDLERS)


def options(connection, user, kind, query=''):
    """What this person can send of this kind, for the picker."""
    rows, _find, describe, _ids = HANDLERS[kind]
    sender = Sender(connection, user)
    return [{'id': str(row.pk), 'type': kind, **describe(sender, row)} for row in rows(sender, query)]


def build(connection, user, kind, ident) -> dict:
    """The card for one of them. Copies to the client what he needs a copy of: call it inside the
    transaction that stores the message, under the collaboration's lock."""
    _rows, find, describe, ids_of = HANDLERS[kind]
    sender = Sender(connection, user)
    try:
        row = find(sender, ident)
    except (ValueError, DjangoValidationError):  # not an ID or a date at all
        row = None
    if row is None:
        raise ValidationError({'card': NOT_AVAILABLE})
    described = describe(sender, row)
    ids = ids_of(sender, row)
    return {
        **described, 'type': kind, 'source': ident, 'by_coach': sender.is_coach,
        'coach_id': str(ids['coach']) if ids['coach'] else None, 'client_id': str(ids['client']),
    }
