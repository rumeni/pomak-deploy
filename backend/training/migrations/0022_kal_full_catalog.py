from django.db import migrations

from core.text import normalize_search
from training.data.kal_catalog import ROWS, VARIANTS


def seed(apps, schema_editor):
    Exercise = apps.get_model('training', 'Exercise')
    db = schema_editor.connection.alias
    exercises = Exercise.objects.using(db)
    for v in VARIANTS:
        defaults = {key: val for key, val in v.items() if key not in ('slug', 'sr', 'en')}
        defaults.update(
            search_name=normalize_search(f"{v['name']} {v['name_en']} {v['aliases']}"),
            instructions='\n'.join(v['sr']), instructions_en='\n'.join(v['en']),
        )
        exercise, _ = exercises.get_or_create(slug=v['slug'], defaults=defaults)
        # Fresh installations already have some entries from the dynamic historical seed.
        # Only enrich these new shared slugs, never replace any historical exercise ID.
        if exercise.owner_id is None:
            exercises.filter(pk=exercise.pk).update(
                name_en=v['name_en'], unilateral=v['unilateral'],
                instructions=defaults['instructions'], instructions_en=defaults['instructions_en'],
            )
    # Add the Serbian source terminology as search aliases without replacing
    # the existing library names, slugs, instructions or user history.
    for row in ROWS:
        exercise = exercises.filter(slug=row['slug'], owner__isnull=True).first()
        if not exercise:
            raise ValueError(f"Unmapped Kal exercise: {row['slug']}")
        alias = row['source'].split(' (', 1)[0].strip().lower()
        for prefix in ('biceps akcenat na dugu glavu ', 'akcenat na kratku glavu ',
                       'akcenat na obe glave ', 'triceps akcenat na dugu glavu ',
                       'akcenat na lateralnu i medijalnu glavu ', 'trbuh ', 'celo telo '):
            if alias.startswith(prefix):
                alias = alias[len(prefix):]
                break
        existing = exercise.aliases
        if alias and normalize_search(alias) not in normalize_search(f'{exercise.name} {existing}'):
            proposed = ', '.join(filter(None, (existing, alias)))
            if len(proposed) <= 300:
                exercise.aliases = proposed
        exercises.filter(pk=exercise.pk).update(
            aliases=exercise.aliases,
            search_name=normalize_search(f'{exercise.name} {exercise.name_en} {exercise.aliases}'),
        )


class Migration(migrations.Migration):
    dependencies = [('training', '0021_my_program')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
