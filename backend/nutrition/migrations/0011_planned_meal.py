import uuid

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ('nutrition', '0010_more_usda_foods'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='PlannedMeal',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('date', models.DateField()),
                ('meal', models.CharField(choices=[('breakfast', 'Breakfast'), ('lunch', 'Lunch'), ('dinner', 'Dinner'), ('snack', 'Snack'), ('meal5', 'Meal 5'), ('meal6', 'Meal 6')], max_length=20)),
                ('owner', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='planned_meals', to=settings.AUTH_USER_MODEL)),
                ('saved_meal', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='planned_slots', to='nutrition.savedmeal')),
            ],
            options={
                'ordering': ['date', 'meal'],
                'constraints': [models.UniqueConstraint(fields=('owner', 'date', 'meal'), name='one_planned_meal_per_slot')],
            },
        ),
    ]
