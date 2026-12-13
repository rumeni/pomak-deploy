from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('nutrition', '0011_planned_meal')]
    operations = [
        migrations.AddField(model_name='food', name='category', field=models.CharField(blank=True, choices=[('meat', 'Meat'), ('fish', 'Fish and seafood'), ('deli', 'Deli meats'), ('dairy', 'Dairy'), ('grains', 'Grains'), ('vegetables', 'Vegetables'), ('fruit', 'Fruit'), ('legumes', 'Legumes'), ('nuts', 'Nuts and seeds'), ('fats', 'Oils and fats'), ('other', 'Other foods and additions')], db_index=True, default='', max_length=20)),
        migrations.AddField(model_name='food', name='catalog_hidden', field=models.BooleanField(default=False)),
        migrations.AlterField(model_name='food', name='source', field=models.CharField(choices=[('usda', 'USDA FoodData Central'), ('expert', 'Expert food table'), ('custom', 'Custom'), ('recipe', 'Recipe'), ('community', 'Community')], max_length=20)),
    ]
