import uuid

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('coaching', '0015_weekly_nutrition')]

    operations = [
        migrations.AddField(
            model_name='weeklynutritionassignment',
            name='revision',
            field=models.UUIDField(default=uuid.uuid4),
            preserve_default=False,
        ),
    ]
