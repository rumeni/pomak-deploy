"""Moves the exercise categories from the checked-in expert list into the database, so that content
editors can change them. Separate from the schema change (PostgreSQL deferred triggers)."""

from django.db import migrations

from training.data.kal_catalog import CATEGORIES


def fill(apps, schema_editor):
    Exercise = apps.get_model('training', 'Exercise')
    exercises = Exercise.objects.using(schema_editor.connection.alias).filter(owner__isnull=True)
    for slug, categories in CATEGORIES.items():
        exercises.filter(slug=slug).update(categories=categories)


class Migration(migrations.Migration):
    dependencies = [('training', '0023_exercise_categories_and_draft')]
    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
