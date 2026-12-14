"""The plan used to be kept by calendar date; now it is one week that repeats. Each person's plan
becomes the week they were using: this week, or else the next planned one, or else the last."""

import datetime

from django.db import migrations
from django.utils import timezone


def chosen_week(mondays, this_monday):
    if this_monday in mondays:
        return this_monday
    later = [m for m in mondays if m > this_monday]
    return min(later) if later else max(mondays)


def fill(apps, schema_editor):
    db = schema_editor.connection.alias
    PlannedMeal = apps.get_model('nutrition', 'PlannedMeal')
    WeekPlanSlot = apps.get_model('nutrition', 'WeekPlanSlot')
    today = timezone.localdate()
    this_monday = today - datetime.timedelta(days=today.weekday())
    people = {}
    for row in PlannedMeal.objects.using(db).order_by('date').iterator():
        monday = row.date - datetime.timedelta(days=row.date.weekday())
        people.setdefault(row.owner_id, {}).setdefault(monday, []).append(row)
    WeekPlanSlot.objects.using(db).bulk_create([
        WeekPlanSlot(owner_id=owner, weekday=row.date.weekday(), meal=row.meal, saved_meal_id=row.saved_meal_id)
        for owner, weeks in people.items() for row in weeks[chosen_week(set(weeks), this_monday)]
    ], ignore_conflicts=True)


class Migration(migrations.Migration):
    dependencies = [('nutrition', '0015_week_plan')]
    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
