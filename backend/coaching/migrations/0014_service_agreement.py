import uuid

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('coaching', '0013_availability_favorites')]

    operations = [
        migrations.CreateModel(
            name='ServiceAgreement',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('name', models.CharField(max_length=80)),
                ('category', models.CharField(choices=[('individual', 'Individual training'), ('group', 'Group training'), ('package', 'Training package'), ('online_coaching', 'Online coaching'), ('training_plan', 'Training plan'), ('nutrition_plan', 'Nutrition plan'), ('combo', 'Combined package'), ('custom', 'Custom service')], max_length=20)),
                ('billing_period', models.CharField(choices=[('per_session', 'Per session'), ('one_time', 'One-time'), ('weekly', 'Weekly'), ('monthly', 'Monthly'), ('per_package', 'Per package')], max_length=12)),
                ('currency', models.CharField(choices=[('RSD', 'RSD'), ('EUR', 'EUR')], max_length=3)),
                ('price', models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True)),
                ('sessions_count', models.PositiveSmallIntegerField(blank=True, null=True)),
                ('status', models.CharField(default='requested', max_length=12)),
                ('renewal_offered', models.BooleanField(default=False)),
                ('auto_renew', models.BooleanField(default=False)),
                ('starts_on', models.DateField(blank=True, null=True)),
                ('ends_on', models.DateField(blank=True, null=True)),
                ('connection', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='service_agreements', to='coaching.coachconnection')),
                ('service', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to='coaching.coachservice')),
                ('replaces', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to='coaching.serviceagreement')),
            ],
            options={'ordering': ['-created_at', '-id'], 'constraints': [
                models.CheckConstraint(condition=models.Q(status__in=['requested', 'offered', 'active', 'declined', 'ended']), name='service_agreement_status_valid'),
                models.CheckConstraint(condition=models.Q(price__isnull=True) | models.Q(price__gt=0, price__lte=10000000), name='service_agreement_price_valid'),
                models.CheckConstraint(condition=models.Q(auto_renew=False) | (models.Q(renewal_offered=True, billing_period__in=['weekly', 'monthly'], sessions_count__isnull=True, status='active') & ~models.Q(category='package')), name='service_agreement_renewal_valid'),
                models.CheckConstraint(condition=models.Q(ends_on__isnull=True) | models.Q(starts_on__isnull=False, ends_on__gte=models.F('starts_on')), name='service_agreement_dates_valid'),
            ]},
        ),
    ]
