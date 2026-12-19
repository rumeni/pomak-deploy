from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('training', '0027_program_week_added_at')]
    operations = [
        migrations.AddField(
            model_name='trainingprogram',
            name='skipped_weeks',
            field=models.JSONField(blank=True, db_default={}, default=dict),
        ),
    ]
