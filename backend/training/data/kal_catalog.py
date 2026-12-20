"""Kal's source categorization, kept distinct from anatomy and rest defaults."""
import json
from pathlib import Path

DATA = json.loads(Path(__file__).with_name('kal_exercises.json').read_text(encoding='utf-8'))
ROWS = DATA['rows']
VARIANTS = DATA['variants']

# Source has no joint labels for arms/core and puts some multi-joint movements
# under isolation. Keep the verbatim source headings but use corrected movement
# classification for the user-facing joint filter.
COMPOUND_OVERRIDES = {
    'single-arm-machine-lat-pulldown', 'single-arm-cable-lat-pulldown',
    'dips', 'close-grip-bench-press', 'diamond-push-up',
    'clean-and-jerk', 'snatch', 'kettlebell-swing', 'turkish-get-up', 'burpee',
}
ISOLATION_OVERRIDES = {
    'sissy-squat', 'tibialis-raise', 'glute-bridge', 'single-leg-glute-bridge',
    'hip-thrust', 'single-leg-hip-thrust',
}
CATEGORIES = {}
for row in ROWS:
    slug = row['slug']
    joint = row['source_joint']
    if slug in COMPOUND_OVERRIDES:
        joint = 'compound'
    elif slug in ISOLATION_OVERRIDES:
        joint = 'isolation'
    elif row['muscle'] in ('biceps', 'triceps'):
        joint = 'isolation'
    elif joint == 'unspecified':
        joint = 'other'
    category = {key: row[key] for key in ('muscle', 'focus', 'source_joint')}
    category['joint'] = joint
    if category not in CATEGORIES.setdefault(slug, []):
        CATEGORIES[slug].append(category)

# Standalone-workout-only variants are also discoverable by their focus.
for slug, muscle, focus in (
    ('single-arm-chest-press-machine', 'chest', 'middle_chest'),
    ('narrow-goblet-squat', 'legs', 'quads'),
    ('wide-stance-leg-press', 'legs', 'quads'),
):
    CATEGORIES[slug] = [{'muscle': muscle, 'focus': focus, 'source_joint': 'unspecified', 'joint': 'compound'}]


# These are additional anatomical memberships, not changes to the source rows.
# Upright rows remain available under side delts as well as the trapezius.
for slug, joint in (
    ('barbell-shrug', 'isolation'),
    ('upright-row', 'compound'),
    ('dumbbell-upright-row', 'compound'),
    ('cable-upright-row', 'compound'),
):
    CATEGORIES.setdefault(slug, []).append({
        'muscle': 'back', 'focus': 'back_thickness',
        'source_joint': 'unspecified', 'joint': joint,
    })


def matches(muscle='', focus='', joint=''):
    return {
        slug for slug, categories in CATEGORIES.items()
        if any((not muscle or c['muscle'] == muscle)
               and (not focus or c['focus'] == focus)
               and (not joint or c['joint'] == joint) for c in categories)
    }
