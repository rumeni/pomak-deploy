"""Voice messages, short videos and documents people send.

What a file is comes from its content, never from its name or the type the device claimed, and only
a few kinds are accepted. It is stored as it was sent (a document must stay the same document) and
served so that a browser never runs it: with the type found here, `nosniff`, no scripts allowed,
and documents only as a download.
"""

import json
import re
import unicodedata
import zipfile

from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import ValidationError

from .models import MessageFile

MAX_FILE_BYTES = 4 * 1024 * 1024  # also under the 4.5 MB request limit of the hosting
MAX_DURATION_MS = 10 * 60 * 1000
WAVEFORM_BARS = 64
POSTER_SIDE = 480
Kind = MessageFile.Kind

PDF = 'application/pdf'
DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
DOCUMENT_TYPES = {'pdf': PDF, 'docx': DOCX, 'xlsx': XLSX, 'doc': 'application/msword', 'xls': 'application/vnd.ms-excel'}
OLE = b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'


def clean_name(raw) -> str:
    """The file's own name, safe to show and to save: no path, no control or direction characters."""
    name = str(raw or '').replace('\\', '/').rsplit('/', 1)[-1]
    name = ''.join(c for c in unicodedata.normalize('NFC', name) if unicodedata.category(c)[0] != 'C')
    name = re.sub(r'[<>:"|?*]', '_', name).strip(' .')
    if len(name) > 120:
        stem, dot, extension = name.rpartition('.')
        name = f'{stem[:119 - len(extension)]}.{extension}' if dot and len(extension) <= 5 else name[:120]
    return name


def _media_type(head: bytes, kind) -> str | None:
    if head[4:8] == b'ftyp':
        if head[8:12] == b'qt  ':
            return 'video/quicktime' if kind == Kind.VIDEO else None
        return f'{"audio" if kind == Kind.VOICE else "video"}/mp4'
    if head[:4] == b'\x1a\x45\xdf\xa3':
        return f'{"audio" if kind == Kind.VOICE else "video"}/webm'
    if head[:4] == b'OggS' and kind == Kind.VOICE:
        return 'audio/ogg'
    return None


def _document_type(upload, head: bytes, name: str) -> str | None:
    extension = name.rpartition('.')[2].lower()
    if extension == 'pdf':
        return PDF if head[:5] == b'%PDF-' else None
    if extension in ('doc', 'xls'):
        return DOCUMENT_TYPES[extension] if head[:8] == OLE else None
    if extension not in ('docx', 'xlsx') or head[:4] != b'PK\x03\x04':
        return None
    try:
        names = set(zipfile.ZipFile(upload).namelist())
    except (zipfile.BadZipFile, ValueError, OSError, NotImplementedError):
        return None
    main = 'word/document.xml' if extension == 'docx' else 'xl/workbook.xml'
    # A document with macros is a program: not accepted under a plain document's name.
    if '[Content_Types].xml' not in names or main not in names or any(n.lower().endswith('vbaproject.bin') for n in names):
        return None
    return DOCUMENT_TYPES[extension]


REFUSED = {
    Kind.VOICE: _('That recording cannot be sent. Try recording it again.'),
    Kind.VIDEO: _('That file is not a video we can use.'),
    Kind.DOCUMENT: _('Only PDF, Word and Excel documents (without macros) can be sent.'),
}


def read_upload(upload, kind, name) -> dict:
    """The fields of a MessageFile for this upload, or a validation error."""
    if upload is None:
        raise ValidationError({'file': _('Choose a file.')})
    if upload.size > MAX_FILE_BYTES:
        raise ValidationError({'file': _('The file is too large (at most 4 MB).')})
    head = upload.read(16)
    upload.seek(0)
    name = clean_name(name or upload.name) if kind == Kind.DOCUMENT else ''
    content_type = _document_type(upload, head, name) if kind == Kind.DOCUMENT else _media_type(head, kind)
    if content_type is None:
        raise ValidationError({'file': REFUSED[kind]})
    upload.seek(0)
    data = upload.read()
    return {'kind': kind, 'name': name, 'content_type': content_type, 'data': data, 'size': len(data)}


def read_waveform(raw) -> list[int]:
    """Up to 64 whole numbers from 0 to 100; anything else is simply no drawing."""
    try:
        bars = json.loads(raw) if raw and len(raw) < 1000 else []
        if not isinstance(bars, list) or any(isinstance(b, bool) for b in bars):
            return []
        return [min(100, max(0, int(b))) for b in bars[:WAVEFORM_BARS]]
    except (ValueError, TypeError, OverflowError):
        return []
