"""Weeks of a program with progression, for what a coach prescribes to a client.

The same rules as the app uses for the athlete's own program (frontend myProgram.ts): a change made
in a week applies only then (`once`), from then on (`onward`), or is added again every week
(`weekly`). Changes are dicts with `week`, `exercise_id` (None: every exercise), `scope` and amounts.
"""

from decimal import Decimal

MAX_SETS = 20


def changes_in_week(changes, week) -> list[dict]:
    """What differs from the starting workouts in week `week`, one entry per change that applies."""
    result = []
    for change in changes:
        if change['week'] > week or (change['scope'] == 'once' and change['week'] != week):
            continue
        times = week - change['week'] + 1 if change['scope'] == 'weekly' else 1
        result.append({
            'exercise_id': change['exercise_id'], 'reps': change['reps'] * times, 'sets': change['sets'] * times,
            'seconds': change['seconds'] * times, 'weight_kg': str(Decimal(change['weight_kg']) * times),
        })
    return result


def _clamp(value, low, high):
    return max(low, min(high, value))


def changed_sets(sets, exercise_id, week_changes) -> list[dict]:
    """Planned sets (dicts) of one exercise with a week's changes. Warm-ups stay as they are, and a
    value the plan leaves open has nothing to add to."""
    mine = [c for c in week_changes if c['exercise_id'] in (None, str(exercise_id))]
    reps, more_sets, seconds = (sum(c[field] for c in mine) for field in ('reps', 'sets', 'seconds'))
    weight = sum((Decimal(c['weight_kg']) for c in mine), Decimal(0))
    if not (reps or more_sets or seconds or weight):
        return sets

    def changed(planned):
        if planned['set_type'] != 'working':
            return planned
        low, high, kg, duration = (planned[f] for f in ('reps_min', 'reps_max', 'weight_kg', 'duration_seconds'))
        return {
            **planned,
            'reps_min': None if low is None else _clamp(low + reps, 1, 1000),
            'reps_max': None if high is None else _clamp(high + reps, 1, 1000),
            'weight_kg': None if kg is None else f'{_clamp(Decimal(kg) + weight, Decimal(0), Decimal(1000)):.2f}',
            'duration_seconds': None if duration is None else _clamp(duration + seconds, 1, 86_400),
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
