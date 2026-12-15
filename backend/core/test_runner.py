from django.test.runner import DiscoverRunner
from django.test.utils import override_settings


class TestRunner(DiscoverRunner):
    """Tokom testova keš ne pamti ništa, a lozinke se heširaju brzo.

    Ograničenje broja pokušaja (npr. 10 prijava u minuti) broji zahteve u kešu; bez ovoga
    bi testovi koji se prijavljuju počeli da padaju zavisno od toga koliko ih je pre njih.

    Passwords: production hashes them on purpose slowly (PBKDF2, about a million rounds), and
    almost every test creates several accounts. A fast hasher in tests changes no behaviour
    under test and saves most of the run time. No test depends on the hasher.
    """

    def setup_test_environment(self, **kwargs):
        super().setup_test_environment(**kwargs)
        self._test_settings = override_settings(
            CACHES={'default': {'BACKEND': 'django.core.cache.backends.dummy.DummyCache'}},
            PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'],
        )
        self._test_settings.enable()

    def teardown_test_environment(self, **kwargs):
        self._test_settings.disable()
        super().teardown_test_environment(**kwargs)
