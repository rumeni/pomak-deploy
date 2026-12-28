from django.apps import AppConfig


class CoachingConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'coaching'

    def ready(self):
        from notifications.push import GUARDS

        from . import signals  # noqa: F401

        def checkin_reminder(guard):
            from .weeks import reminder_guard

            return reminder_guard(guard)

        # A queued check-in reminder is re-checked right before it is sent.
        GUARDS['checkin_reminder'] = checkin_reminder
