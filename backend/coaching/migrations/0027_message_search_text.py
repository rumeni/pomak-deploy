"""Search text of the messages written before the search existed."""

from django.db import migrations

from core.text import normalize_search


def fill(apps, _schema_editor):
    message_model = apps.get_model('coaching', 'CoachMessage')
    batch = []
    for message in message_model.objects.exclude(text='').filter(search_text='').only('id', 'text').iterator(chunk_size=500):
        message.search_text = normalize_search(message.text)
        batch.append(message)
        if len(batch) == 500:
            message_model.objects.bulk_update(batch, ['search_text'])
            batch = []
    if batch:
        message_model.objects.bulk_update(batch, ['search_text'])


class Migration(migrations.Migration):
    dependencies = [('coaching', '0026_chat')]
    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
