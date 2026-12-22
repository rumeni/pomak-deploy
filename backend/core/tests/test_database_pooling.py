"""The production database is reached through PgBouncer in transaction mode (Neon's pooled URL)."""

from django.db import connection
from django.test import TransactionTestCase
from django.test.utils import CaptureQueriesContext

from accounts.models import User


class PooledDatabaseTests(TransactionTestCase):
    def test_iterator_never_opens_a_server_side_cursor(self):
        # Outside a transaction, as in a request: the pooler may move the next FETCH to another
        # server connection, where the cursor does not exist.
        User.objects.create_user('pooled@example.test', 'a-strong-secret')
        with CaptureQueriesContext(connection):
            opened = []
            original = connection.chunked_cursor

            def record():
                cursor = original()
                opened.append(getattr(cursor.cursor, 'name', None))
                return cursor

            connection.chunked_cursor = record
            try:
                self.assertEqual(len(list(User.objects.all().iterator(chunk_size=1))), 1)
            finally:
                del connection.chunked_cursor
        self.assertTrue(connection.settings_dict['DISABLE_SERVER_SIDE_CURSORS'])
        self.assertEqual([name for name in opened if name], [])
