from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('coaching', '0008_coach_directory_requests')]

    operations = [
        migrations.AddField(
            model_name='coachprofile', name='public_latitude',
            field=models.FloatField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='coachprofile', name='public_longitude',
            field=models.FloatField(blank=True, null=True),
        ),
    ]
