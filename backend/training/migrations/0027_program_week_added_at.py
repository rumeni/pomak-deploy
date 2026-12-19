from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('training', '0026_program_change_workout_and_notes')]

    operations = [
        migrations.AddField(
            model_name='trainingprogram',
            name='week_added_at',
            field=models.JSONField(blank=True, db_default={}, default=dict),
        ),
    ]
