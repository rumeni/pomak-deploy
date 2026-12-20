from django.db import migrations


# Frozen mappings for the existing production catalogue. Keep the original
# exercise IDs, user history, names and unrelated editor-defined categories.
SHRUGS = {'shrug', 'barbell-shrug'}
UPRIGHT_ROWS = {'upright-row', 'dumbbell-upright-row', 'cable-upright-row'}


def move_trapezius(apps, schema_editor):
    Exercise = apps.get_model('training', 'Exercise')
    exercises = Exercise.objects.using(schema_editor.connection.alias).filter(
        owner__isnull=True, slug__in=SHRUGS | UPRIGHT_ROWS,
    ).select_for_update()

    for exercise in exercises:
        muscle = exercise.muscle
        categories = exercise.categories
        if exercise.slug in SHRUGS:
            muscle = 'back'
            categories = [c for c in categories if c['muscle'] != 'shoulders']
        if not any(c['muscle'] == 'back' and c['focus'] == 'back_thickness' for c in categories):
            categories = [*categories, {
                'muscle': 'back',
                'focus': 'back_thickness',
                'joint': 'isolation' if exercise.slug in SHRUGS else 'compound',
                'source_joint': 'isolation' if exercise.slug == 'shrug' else 'unspecified',
            }]
        if exercise.muscle == muscle and exercise.categories == categories:
            continue
        exercise.muscle = muscle
        exercise.categories = categories
        # Bump the revision so a stale Studio form cannot overwrite the migration.
        exercise.save(update_fields=['muscle', 'categories', 'updated_at'])


class Migration(migrations.Migration):
    dependencies = [('training', '0028_skipped_weeks')]
    operations = [migrations.RunPython(move_trapezius, migrations.RunPython.noop)]
