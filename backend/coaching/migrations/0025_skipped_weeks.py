from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('coaching', '0024_transformation_service_goal')]
    operations = [
        migrations.AddField(
            model_name='clientplanversion',
            name='skipped_weeks',
            field=models.JSONField(blank=True, db_default={}, default=dict),
        ),
    ]
