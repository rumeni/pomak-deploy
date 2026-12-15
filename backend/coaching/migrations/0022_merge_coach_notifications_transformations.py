"""Join the independent coach notifications and marketplace migration histories."""
from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ('coaching', '0020_coach_workout_notifications'),
        ('coaching', '0021_client_transformations'),
    ]

    operations = []
