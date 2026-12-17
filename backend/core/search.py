import re

from django.db.models import Case, IntegerField, Q, QuerySet, Value, When
from django.db.models.functions import Coalesce, Lower, NullIf
import unicodedata
from django.utils.translation import get_language

from core.text import normalize_search


def search_and_order(qs: QuerySet, query: str) -> QuerySet:
    """Pretraga i redosled za liste sa zajedničkim i ličnim zapisima (vežbe, namirnice).

    - svaka reč upita mora da se nađe u `search_name` (bez kvačica, oba jezika, drugi nazivi)
    - lični zapisi (owner != None) prvi
    - zatim po nazivu na jeziku korisnika; na srpskom po `search_name`, pa "Č" stoji uz "C"
    """
    # During the rollout old Cyrillic user records can retain their original
    # indexed key until the data migration runs. Match either representation.
    for raw in query.split():
        token = normalize_search(raw)
        old_key = ''.join(
            c for c in unicodedata.normalize('NFKD', raw.lower())
            if not unicodedata.combining(c)
        )
        qs = qs.filter(
            Q(search_name__contains=token) | Q(search_name__contains=old_key)
            if old_key != token else Q(search_name__contains=token)
        )
    own_first = Case(When(owner__isnull=False, then=Value(0)), default=Value(1), output_field=IntegerField())
    if get_language() == 'en':
        return qs.order_by(own_first, Lower(Coalesce(NullIf('name_en', Value('')), 'name')))
    return qs.order_by(own_first, 'search_name')


_QUALIFIER = re.compile(r'\s*\([^)]*\)')


def _plain(text: str) -> str:
    """Normalized, with hyphens as spaces: "Pull-Up" matches "pull up"."""
    return ' '.join(normalize_search(text).replace('-', ' ').split())


def match_rank(query: str, names: list[str], aliases: list[str] = ()) -> int:
    """How well a record answers a search, best first (0 to 4).

    0: a name or other name is exactly the query ("bench press" for the barbell bench press)
    1: a name without its qualifier in brackets is the query ("Bench Press (Dumbbell)")
    2: a name starts with the query
    3: the query is a whole word or words of a name
    4: found only in other names or inside words (the filter already made sure it is there)
    """
    q = _plain(query)
    if not q:
        return 4
    names = [name for name in names if name and name.strip()]
    plain = [_plain(name) for name in names]
    if q in plain or q in (_plain(alias) for alias in aliases if alias.strip()):
        return 0
    if any(_plain(_QUALIFIER.sub('', name)) == q for name in names):
        return 1
    if any(name.startswith(q) for name in plain):
        return 2
    word = re.compile(rf'(^|\s){re.escape(q)}(\s|$)')
    if any(word.search(name) for name in plain):
        return 3
    return 4
