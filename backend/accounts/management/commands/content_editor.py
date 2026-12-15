from django.core.management.base import BaseCommand, CommandError

from accounts.models import Profile


class Command(BaseCommand):
    help = 'Lets an account edit the shared foods and exercises in Pomak Studio (or takes that away).'

    def add_arguments(self, parser):
        parser.add_argument('email')
        parser.add_argument('--remove', action='store_true')

    def handle(self, *args, email, remove, **options):
        if not Profile.objects.filter(user__email=email.lower()).update(is_content_editor=not remove):
            raise CommandError('No account with that email.')
        self.stdout.write('Removed.' if remove else 'Done.')
