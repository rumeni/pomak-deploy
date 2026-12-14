from django.conf import settings
from django.db import models

from core.models import TimeStampedModel


class ContentChange(TimeStampedModel):
    """One change of the shared library: who, when, and the values before and after.

    The item is referenced by kind and ID rather than a foreign key: the log must outlive whatever
    happens to the item. Account deletion keeps the entry and only forgets who made it.
    """

    class Kind(models.TextChoices):
        FOOD = 'food', 'Food'
        EXERCISE = 'exercise', 'Exercise'

    class Action(models.TextChoices):
        CREATE = 'create', 'Created'
        UPDATE = 'update', 'Changed'
        REVERT = 'revert', 'Reverted'
        PUBLISH = 'publish', 'Published'
        ARCHIVE = 'archive', 'Hidden'
        RESTORE = 'restore', 'Restored'
        VERIFY = 'verify', 'Verified'

    editor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+')
    kind = models.CharField(max_length=10, choices=Kind.choices)
    object_id = models.UUIDField()
    # The item's name at that time, so the log stays readable after a rename.
    name = models.CharField(max_length=150)
    action = models.CharField(max_length=10, choices=Action.choices)
    # All editable values (see serializers.snapshot); only for create, update and revert.
    before = models.JSONField(null=True)
    after = models.JSONField(null=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['-created_at', '-id'], name='studio_change_recent'),
            models.Index(fields=['object_id', '-created_at'], name='studio_change_item'),
        ]

    def __str__(self):
        return f'{self.action} {self.kind} {self.name}'
