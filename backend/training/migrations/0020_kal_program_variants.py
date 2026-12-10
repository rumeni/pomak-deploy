from django.db import migrations

from core.text import normalize_search
from training.data.kal_variants import VARIANTS


def seed(apps, schema_editor):
    Exercise = apps.get_model('training', 'Exercise')
    for variant in VARIANTS:
        defaults = {key: value for key, value in variant.items() if key not in ('slug', 'sr', 'en')}
        defaults.update(
            search_name=normalize_search(f"{variant['name']} {variant['name_en']} {variant['aliases']}"),
            instructions='\n'.join(variant['sr']),
            instructions_en='\n'.join(variant['en']),
        )
        exercise, _ = Exercise.objects.get_or_create(slug=variant['slug'], defaults=defaults)
        # Fresh databases may have received the row from the historical seed.
        # Set unilateral only on this new catalog entry; do not modify old workouts.
        if exercise.owner_id is None and variant['unilateral'] and not exercise.unilateral:
            Exercise.objects.filter(pk=exercise.pk).update(unilateral=True)


class Migration(migrations.Migration):
    dependencies = [('training', '0019_workout_utc_offset')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
