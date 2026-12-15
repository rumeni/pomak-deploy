"""Suggested workouts transcribed from Kal's revised 7 Dec 2026 program tables.

New versioned keys deliberately leave all existing imported workouts and history intact.
Rest and RPE defaults follow the expert's 10 Dec clarification; both remain editable.
See docs/KAL_PROGRAM_ALIGNMENT.md for exercise mappings and open questions.
"""
import json
from pathlib import Path

B, I, A = 'beginner', 'intermediate', 'advanced'


# Explicit classification of the catalogue prescriptions, not a guess based on muscle group.
MULTI_JOINT = {
    'bench-press', 'incline-bench-press', 'dumbbell-bench-press', 'incline-dumbbell-press',
    'dumbbell-shoulder-press', 'overhead-press', 'chest-press-machine', 'push-up',
    'close-grip-bench-press', 'dips', 'pull-up', 'weighted-pull-up', 'lat-pulldown',
    'close-grip-pulldown', 'underhand-close-pulldown', 'machine-row', 'barbell-row',
    'dumbbell-row', 't-bar-row', 'chest-supported-row', 'seated-cable-row',
    'back-squat', 'smith-squat', 'goblet-squat', 'sumo-goblet-squat', 'leg-press',
    'dumbbell-lunge', 'reverse-lunge', 'split-squat', 'bulgarian-split-squat',
    'deadlift', 'sumo-deadlift', 'romanian-deadlift', 'dumbbell-romanian-deadlift',
    'good-morning', 'two-arm-dumbbell-row', 'single-arm-chest-press-machine',
    'machine-shoulder-press', 'arnold-press', 'narrow-goblet-squat',
    'wide-stance-leg-press', 'landmine-press', 'back-extension',
}
SINGLE_JOINT_OR_CORE = {
    'dumbbell-fly', 'high-cable-fly', 'low-cable-fly', 'cable-crossover',
    'lateral-raise', 'front-raise', 'rear-delt-fly', 'face-pull', 'rope-pushdown',
    'triceps-pushdown', 'overhead-triceps-extension', 'overhead-cable-extension',
    'dumbbell-kickback', 'dumbbell-curl', 'barbell-curl', 'cable-curl', 'hammer-curl',
    'ez-bar-curl', 'straight-arm-pulldown', 'leg-extension', 'leg-curl',
    'hip-thrust', 'glute-bridge', 'hip-abduction', 'hip-adduction', 'cable-hip-abduction',
    'smith-calf-raise', 'calf-raise', 'plank', 'crunch', 'lying-leg-raise',
    'hanging-leg-raise', 'weighted-roman-chair-crunch', 'incline-dumbbell-fly',
    'barbell-front-raise', 'concentration-curl', 'skull-crusher',
}


def ex(slug, sets, low=None, high=None, *, failure=False, generic_attachment=False):
    if slug not in MULTI_JOINT | SINGLE_JOINT_OR_CORE:
        raise ValueError(f'Classify rest for {slug}')
    notes = {'sr': 'Do tehničkog otkaza', 'en': 'To technical failure'} if failure else {
        'triceps-pushdown': {'sr': 'Ravna šipka na sajli', 'en': 'Straight bar attachment'},
        'cable-curl': {'sr': 'Šipka na sajli', 'en': 'Bar attachment'},
    }.get(slug, {}) if not generic_attachment else {}
    return {'slug': slug, 'sets': sets, 'reps_min': low, 'reps_max': high,
            'rpe': None if failure or slug == 'plank' else 7.5,
            'rest_seconds': 180 if slug in MULTI_JOINT else 90,
            **({'notes': notes} if notes else {})}


PROGRAMS = [
    {
        'key': "kal-202612r2-full-body-male", 'sex': "male", 'level': "beginner", 'days': 3,
        'name': {'sr': "Celo telo za početnike", 'en': "Full body for beginners"},
        'description': {'sr': "Tri različita treninga celog tela nedeljno.", 'en': "Three distinct full-body workouts per week."},
        'routines': [
            {'name': {'sr': "Celo telo A", 'en': "Full body A"}, 'exercises': [
                ex("bench-press", 3, 8, 10),
                ex("dumbbell-fly", 2, 10, 12),
                ex("dumbbell-shoulder-press", 3, 8, 12),
                ex("rope-pushdown", 4, 10, 14),
                ex("lat-pulldown", 3, 8, 10),
                ex("machine-row", 3, 10, 12),
                ex("dumbbell-curl", 4, 10, 12),
                ex("leg-extension", 3, 10, 14),
                ex("leg-curl", 3, 10, 14),
                ex("plank", 4, 30, 30),
            ]},
            {'name': {'sr': "Celo telo B", 'en': "Full body B"}, 'exercises': [
                ex("incline-bench-press", 3, 8, 10),
                ex("high-cable-fly", 2, 10, 12),
                ex("lateral-raise", 3, 8, 12),
                ex("triceps-pushdown", 4, 10, 14),
                ex("close-grip-pulldown", 3, 8, 10),
                ex("barbell-row", 3, 10, 12),
                ex("hammer-curl", 4, 10, 12),
                ex("leg-press", 3, 10, 14),
                ex("dumbbell-romanian-deadlift", 3, 10, 14),
                ex("crunch", 4, 10, 15),
            ]},
            {'name': {'sr': "Celo telo C", 'en': "Full body C"}, 'exercises': [
                ex("chest-press-machine", 3, 8, 10),
                ex("dips", 2, failure=True),
                ex("rear-delt-fly", 3, 8, 12),
                ex("dumbbell-kickback", 4, 10, 14),
                ex("pull-up", 3, 8, 10),
                ex("dumbbell-row", 3, 10, 12),
                ex("cable-curl", 4, 10, 12),
                ex("smith-squat", 3, 8, 12),
                ex("dumbbell-lunge", 3, 10, 14),
                ex("lying-leg-raise", 4, 10, 15),
            ]},
        ],
    },
    {
        'key': "kal-202612r2-full-body-female", 'sex': "female", 'level': "beginner", 'days': 3,
        'name': {'sr': "Celo telo za početnice", 'en': "Full body for beginners (women)"},
        'description': {'sr': "Tri različita treninga celog tela nedeljno.", 'en': "Three distinct full-body workouts per week."},
        'routines': [
            {'name': {'sr': "Celo telo A", 'en': "Full body A"}, 'exercises': [
                ex("back-squat", 3, 8, 12),
                ex("leg-extension", 2, 10, 14),
                ex("reverse-lunge", 2, 10, 12),
                ex("lat-pulldown", 3, 8, 12),
                ex("dumbbell-fly", 3, 10, 12),
                ex("lateral-raise", 3, 10, 14),
                ex("dumbbell-curl", 3, 10, 12),
                ex("rope-pushdown", 3, 10, 12),
                ex("plank", 4, 30, 30),
            ]},
            {'name': {'sr': "Celo telo B", 'en': "Full body B"}, 'exercises': [
                ex("hip-thrust", 3, 8, 12),
                ex("leg-curl", 2, 10, 14),
                ex("dumbbell-lunge", 2, 10, 12),
                ex("close-grip-pulldown", 3, 8, 12),
                ex("chest-press-machine", 3, 10, 12),
                ex("front-raise", 3, 10, 14),
                ex("hammer-curl", 3, 10, 12),
                ex("triceps-pushdown", 3, 10, 12),
                ex("crunch", 4, 10, 15),
            ]},
            {'name': {'sr': "Celo telo C", 'en': "Full body C"}, 'exercises': [
                ex("deadlift", 3, 8, 12),
                ex("leg-press", 2, 10, 14),
                ex("split-squat", 2, 10, 12),
                ex("barbell-row", 3, 8, 12),
                ex("push-up", 3, 10, 12),
                ex("face-pull", 3, 10, 14),
                ex("cable-curl", 3, 10, 12),
                ex("overhead-triceps-extension", 3, 10, 12),
                ex("lying-leg-raise", 4, 10, 15),
            ]},
        ],
    },
    {
        'key': "kal-202612r3-upper-lower-male", 'sex': "male", 'level': "intermediate", 'days': 4,
        'name': {'sr': "Upper/Lower – 4 dana", 'en': "Upper/Lower – 4 days"},
        'description': {'sr': "Dva treninga gornjeg i dva treninga donjeg dela tela.", 'en': "Two upper-body and two lower-body workouts per week."},
        'routines': [
            {'name': {'sr': "Upper 1", 'en': "Upper 1"}, 'exercises': [
                ex("bench-press", 4, 6, 10),
                ex("low-cable-fly", 3, 10, 12),
                ex("dumbbell-shoulder-press", 3, 8, 10),
                ex("t-bar-row", 3, 8, 12),
                ex("lat-pulldown", 3, 8, 12),
                ex("face-pull", 4, 10, 14),
                ex("barbell-curl", 3, 10, 14),
                ex("rope-pushdown", 3, 10, 14),
            ]},
            {'name': {'sr': "Lower 1", 'en': "Lower 1"}, 'exercises': [
                ex("back-squat", 4, 6, 10),
                ex("romanian-deadlift", 3, 8, 12),
                ex("leg-press", 3, 8, 12),
                ex("dumbbell-lunge", 3, 8, 10),
                ex("smith-calf-raise", 4, 12, 16),
                ex("hanging-leg-raise", 4, 10, 15),
            ]},
            {'name': {'sr': "Upper 2", 'en': "Upper 2"}, 'exercises': [
                ex("overhead-press", 4, 6, 10),
                ex("incline-dumbbell-press", 3, 8, 10),
                ex("high-cable-fly", 3, 10, 12),
                ex("weighted-pull-up", 3, 8, 12),
                ex("two-arm-dumbbell-row", 3, 8, 12),
                ex("lateral-raise", 4, 10, 14),
                ex("dumbbell-curl", 3, 10, 14),
                ex("triceps-pushdown", 3, 10, 14),
            ]},
            {'name': {'sr': "Lower 2", 'en': "Lower 2"}, 'exercises': [
                ex("deadlift", 4, 6, 10),
                ex("goblet-squat", 3, 8, 12),
                ex("leg-extension", 3, 10, 12),
                ex("leg-curl", 3, 10, 12),
                ex("calf-raise", 4, 12, 16),
                ex("weighted-roman-chair-crunch", 4, 10, 15),
            ]},
        ],
    },
    {
        'key': "kal-202612r2-upper-lower-female", 'sex': "female", 'level': "intermediate", 'days': 4,
        'name': {'sr': "Upper/Lower – 4 dana (žene)", 'en': "Upper/Lower – 4 days (women)"},
        'description': {'sr': "Dva treninga gornjeg i dva treninga donjeg dela tela.", 'en': "Two upper-body and two lower-body workouts per week."},
        'routines': [
            {'name': {'sr': "Upper 1", 'en': "Upper 1"}, 'exercises': [
                ex("dumbbell-bench-press", 4, 6, 10),
                ex("dumbbell-row", 3, 8, 12),
                ex("lat-pulldown", 3, 8, 12),
                ex("lateral-raise", 3, 10, 12),
                ex("barbell-curl", 3, 10, 14),
                ex("rope-pushdown", 3, 10, 14),
            ]},
            {'name': {'sr': "Lower 1", 'en': "Lower 1"}, 'exercises': [
                ex("back-squat", 4, 6, 10),
                ex("romanian-deadlift", 3, 8, 12),
                ex("bulgarian-split-squat", 3, 8, 10),
                ex("leg-extension", 3, 10, 12),
                ex("hip-abduction", 3, 10, 15),
                ex("smith-calf-raise", 4, 12, 16),
                ex("hanging-leg-raise", 4, 10, 15),
            ]},
            {'name': {'sr': "Upper 2", 'en': "Upper 2"}, 'exercises': [
                ex("dumbbell-shoulder-press", 3, 6, 10),
                ex("incline-dumbbell-press", 4, 8, 10),
                ex("lat-pulldown", 3, 8, 12),
                ex("seated-cable-row", 3, 8, 10),
                ex("front-raise", 4, 10, 14),
                ex("dumbbell-curl", 3, 10, 14),
                ex("triceps-pushdown", 3, 10, 14),
            ]},
            {'name': {'sr': "Lower 2", 'en': "Lower 2"}, 'exercises': [
                ex("sumo-deadlift", 4, 6, 10),
                ex("sumo-goblet-squat", 3, 8, 12),
                ex("dumbbell-lunge", 3, 8, 10),
                ex("leg-curl", 3, 10, 12),
                ex("cable-hip-abduction", 3, 10, 15),
                ex("calf-raise", 4, 12, 16),
                ex("weighted-roman-chair-crunch", 4, 10, 15),
            ]},
        ],
    },
    {
        'key': "kal-202612r2-ppl-male", 'sex': "male", 'level': "advanced", 'days': 6,
        'name': {'sr': "Push / Pull / Legs – 6 dana", 'en': "Push / Pull / Legs – 6 days"},
        'description': {'sr': "Tri treninga ponovljena dva puta nedeljno.", 'en': "Three workouts repeated twice per week."},
        'routines': [
            {'name': {'sr': "Push", 'en': "Push"}, 'exercises': [
                ex("overhead-press", 4, 6, 10),
                ex("dips", 3, 10, 12),
                ex("close-grip-bench-press", 3, 10, 14),
                ex("leg-press", 3, 12, 16),
                ex("high-cable-fly", 3, 10, 12),
                ex("front-raise", 4, 10, 12),
                ex("triceps-pushdown", 4, 10, 12),
            ]},
            {'name': {'sr': "Pull", 'en': "Pull"}, 'exercises': [
                ex("deadlift", 4, 6, 10),
                ex("machine-row", 3, 10, 14),
                ex("chest-supported-row", 3, 12, 16),
                ex("underhand-close-pulldown", 3, 10, 12),
                ex("rear-delt-fly", 4, 10, 12),
                ex("ez-bar-curl", 3, 10, 12),
                ex("hammer-curl", 4, 10, 12),
            ]},
            {'name': {'sr': "Legs", 'en': "Legs"}, 'exercises': [
                ex("back-squat", 4, 6, 10),
                ex("glute-bridge", 3, 10, 12),
                ex("dumbbell-lunge", 3, 8, 12),
                ex("leg-curl", 3, 10, 12),
                ex("leg-extension", 3, 10, 12),
                ex("hip-abduction", 2, 10, 14),
                ex("hip-adduction", 2, 10, 14),
            ]},
        ],
    },
    {
        'key': "kal-202612r2-ppl-female", 'sex': "female", 'level': "advanced", 'days': 6,
        'name': {'sr': "Push / Pull / Legs – 6 dana (žene)", 'en': "Push / Pull / Legs – 6 days (women)"},
        'description': {'sr': "Tri treninga ponovljena dva puta nedeljno.", 'en': "Three workouts repeated twice per week."},
        'routines': [
            {'name': {'sr': "Push", 'en': "Push"}, 'exercises': [
                ex("incline-dumbbell-press", 3, 8, 12),
                ex("dumbbell-shoulder-press", 3, 8, 12),
                ex("lateral-raise", 4, 12, 15),
                ex("leg-press", 3, 8, 12),
                ex("cable-crossover", 2, 12, 15),
                ex("triceps-pushdown", 3, 10, 12, generic_attachment=True),
                ex("overhead-cable-extension", 2, 10, 12),
            ]},
            {'name': {'sr': "Pull", 'en': "Pull"}, 'exercises': [
                ex("lat-pulldown", 4, 10, 12),
                ex("machine-row", 3, 10, 12),
                ex("straight-arm-pulldown", 3, 12, 15),
                ex("sumo-deadlift", 3, 8, 12),
                ex("rear-delt-fly", 3, 12, 15),
                ex("ez-bar-curl", 3, 10, 12),
                ex("hammer-curl", 2, 10, 12),
            ]},
            {'name': {'sr': "Legs", 'en': "Legs"}, 'exercises': [
                ex("hip-thrust", 4, 8, 12),
                ex("back-squat", 3, 8, 10),
                ex("romanian-deadlift", 3, 8, 12),
                ex("bulgarian-split-squat", 2, 8, 10),
                ex("leg-curl", 3, 10, 12),
                ex("leg-extension", 2, 10, 12),
                ex("hip-abduction", 3, 12, 15),
            ]},
        ],
    },
]

LEVEL_ORDER = {B: 0, I: 1, A: 2}


# Separate standalone catalogue: no inferred sex or experience level.
# Exact source order, sets, ranges, per-side reps and technical failure.
STANDALONE_SOURCE = json.loads(
    (Path(__file__).parent / 'data' / 'kal_workouts.json').read_text(encoding='utf-8')
)['workouts']


def standalone_exercise(workout, row):
    return ex(
        row['slug'], row['sets'], row['low'], row['high'],
        failure=row['failure'],
        generic_attachment=workout['key'] == 'arms' and row['slug'] == 'cable-curl',
    )


SUGGESTED_WORKOUTS = [
    {
        'key': 'kal-202612-standalone-' + workout['key'],
        'sex': 'all', 'level': 'all', 'days': 1,
        'name': {'sr': 'Kalov predlog treninga', 'en': 'Kal suggested workout'},
        'description': {'sr': 'Pojedinačni trening', 'en': 'Standalone workout'},
        'routines': [{
            'name': workout['title'],
            'exercises': [standalone_exercise(workout, row) for row in workout['exercises']],
        }],
    }
    for workout in STANDALONE_SOURCE
]


def program_names_using(slug) -> list[dict]:
    """Suggested programs and workouts with this exercise, as {'sr': ..., 'en': ...}; a program whose
    exercise is missing from the library is not offered at all (see ProgramsView)."""
    if not slug:
        return []
    names = [p['name'] for p in PROGRAMS if any(item['slug'] == slug for r in p['routines'] for item in r['exercises'])]
    # A standalone workout is one routine under a generic program name.
    names += [
        r['name'] for w in SUGGESTED_WORKOUTS for r in w['routines'] if any(item['slug'] == slug for item in r['exercises'])
    ]
    return [name for index, name in enumerate(names) if name not in names[:index]]
