"""Weeks of a program with progression, for what a coach prescribes to a client.

The same rules as the app uses for the athlete's own program (frontend myProgram.ts): a change made
in a week applies only then (`once`), from then on (`onward`), or is added again every week
(`weekly`). Changes are dicts with `week`, `exercise_id` (None: every exercise), `scope` and amounts.
"""

from decimal import Decimal

MAX_SETS = 20
AMOUNTS = ('reps', 'weight_kg', 'sets', 'seconds', 'rpe')


def changes_in_week(changes, week) -> list[dict]:
    """What differs from the starting workouts in week `week`, one entry per change that applies."""
    result = []
    for change in changes:
        if change['week'] > week or (change['scope'] == 'once' and change['week'] != week):
            continue
        times = week - change['week'] + 1 if change['scope'] == 'weekly' else 1
        result.append({
            'exercise_id': change['exercise_id'], 'routine_id': change.get('routine_id'), 'occurrence': change.get('occurrence'),
            'reps': change['reps'] * times, 'sets': change['sets'] * times,
            'seconds': change['seconds'] * times, 'weight_kg': str(Decimal(change['weight_kg']) * times),
            'rpe': str(Decimal(change.get('rpe', '0.0')) * times),
        })
    return result


def _clamp(value, low, high):
    return max(low, min(high, value))


def applies(change, exercise_id, routine_id=None, occurrence=None) -> bool:
    """Whether a change (or note) is about this exercise, in this workout, at this appearance there.
    Empty parts are about every one."""
    return (change.get('exercise_id') in (None, str(exercise_id))
            and change.get('routine_id') in (None, str(routine_id) if routine_id is not None else None)
            and change.get('occurrence') in (None, occurrence))


def changed_sets(sets, exercise_id, week_changes, routine_id=None, occurrence=None) -> list[dict]:
    """Planned sets (dicts) of one exercise with a week's changes. Warm-ups stay as they are. A value
    the plan leaves open has nothing to add to, but a change made for this very exercise sets it.
    `routine_id` and `occurrence`: which workout, and which appearance of the exercise there."""
    mine = [c for c in week_changes if applies(c, exercise_id, routine_id, occurrence)]
    if not any(Decimal(c.get(field, 0)) for c in mine for field in AMOUNTS):
        return sets

    def total(field, rows=mine):
        return sum((Decimal(c.get(field, 0)) for c in rows), Decimal(0))

    own = [c for c in mine if c['exercise_id'] is not None]

    def given(*fields):
        """Whether any working set has a value in `fields`."""
        return any(s.get(f) is not None for s in sets if s['set_type'] == 'working' for f in fields)

    def opened(field, *planned_fields):
        """What an open value becomes, or None."""
        value = total(field, own)
        return value if value > 0 and not given(*planned_fields) else None

    def value_of(planned, field, change, low, high, start):
        value = start if planned.get(field) is None else Decimal(planned[field]) + change
        return None if value is None else _clamp(value, Decimal(low), Decimal(high))

    more_sets = int(total('sets'))
    reps, weight, seconds, rpe = total('reps'), total('weight_kg'), total('seconds'), total('rpe')
    new_reps, new_weight = opened('reps', 'reps_min', 'reps_max'), opened('weight_kg', 'weight_kg')
    new_seconds, new_rpe = opened('seconds', 'duration_seconds'), opened('rpe', 'rpe')

    def changed(planned):
        if planned['set_type'] != 'working':
            return planned
        low, high = (value_of(planned, f, reps, 1, 1000, new_reps) for f in ('reps_min', 'reps_max'))
        kg = value_of(planned, 'weight_kg', weight, 0, 1000, new_weight)
        duration = value_of(planned, 'duration_seconds', seconds, 1, 86_400, new_seconds)
        effort = value_of(planned, 'rpe', rpe, 1, 10, new_rpe)
        return {
            **planned,
            'reps_min': None if low is None else int(low),
            'reps_max': None if high is None else int(high),
            'weight_kg': None if kg is None else f'{kg:.2f}',
            'duration_seconds': None if duration is None else int(duration),
            'rpe': None if effort is None else f'{effort:.1f}',
        }

    result = [changed(s) for s in sets]
    working = [s for s in result if s['set_type'] == 'working']
    if more_sets > 0 and working:
        result += [dict(working[-1]) for _extra in range(min(more_sets, MAX_SETS - len(result)))]
    elif more_sets < 0:
        drop = min(-more_sets, len(working) - 1)
        for index in range(len(result) - 1, -1, -1):
            if drop <= 0:
                break
            if result[index]['set_type'] == 'working':
                del result[index]
                drop -= 1
    return result


class WeekOrder:
    """Which workouts of a program are done, when each counts once and a training week may be done in
    any order. Positions are absolute: the program's slots, then its last week over and over.

    `position` is the first one not done yet. `ahead` holds the later ones of the same training week
    that are done already; the program moves on to the next week only when the whole week is done.
    """

    def __init__(self, weeks, position=0):
        # The week number of every slot, in the program's order.
        self.weeks, self.position, self.ahead = weeks, position, set()

    def week(self) -> range:
        """All positions of the current training week."""
        size = len(self.weeks)
        if self.position < size:
            number = self.weeks[self.position]
            first = self.weeks.index(number)
            return range(first, first + self.weeks.count(number))
        last = self.weeks.count(self.weeks[-1])
        first = size + (self.position - size) // last * last
        return range(first, first + last)

    def open(self) -> list[int]:
        """What is left of the current training week, the next workout first."""
        return [p for p in range(self.position, self.week().stop) if p not in self.ahead]

    def complete(self, position) -> None:
        self.ahead.add(position)
        while self.position in self.ahead:
            self.ahead.remove(self.position)
            self.position += 1
