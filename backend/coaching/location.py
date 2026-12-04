"""Shared coordinate validation and great-circle distance for public training venues."""

import math

from django.db.models import FloatField, Value
from django.db.models.functions import ACos, Cos, Greatest, Least, Radians, Sin
from django.utils.translation import gettext_lazy as _
from rest_framework import serializers

MAX_LATITUDE = 85
RADII_KM = (1, 5, 10, 25, 50)
EARTH_RADIUS_KM = 6371.0088


def coordinates(lat, lon):
    if lat is None and lon is None:
        return None
    if lat is None or lon is None:
        raise serializers.ValidationError(_('Both coordinates are required.'))
    try:
        lat, lon = float(lat), float(lon)
    except (ValueError, TypeError, OverflowError):
        raise serializers.ValidationError(_('Invalid coordinates.')) from None
    if not (math.isfinite(lat) and math.isfinite(lon)
            and -MAX_LATITUDE <= lat <= MAX_LATITUDE and -180 <= lon <= 180):
        raise serializers.ValidationError(_('Invalid coordinates.'))
    return lat, lon


def nearby_params(params):
    if not any(key in params for key in ('lat', 'lon', 'radius_km')):
        return None
    try:
        point = coordinates(params.get('lat'), params.get('lon'))
        radius = int(params.get('radius_km', '10'))
        if point is None or radius not in RADII_KM:
            raise ValueError()
    except (ValueError, TypeError, serializers.ValidationError):
        raise serializers.ValidationError({'location': _('Invalid location or radius.')}) from None
    return *point, radius


def distance_expression(lat, lon):
    """Clamped cosine law: safe when points coincide and across the antimeridian."""
    lat_rad = math.radians(lat)
    coach_lat = Radians('coach_profile__public_latitude')
    delta_lon = Radians('coach_profile__public_longitude') - Value(math.radians(lon))
    cosine = Value(math.sin(lat_rad)) * Sin(coach_lat) + Value(math.cos(lat_rad)) * Cos(coach_lat) * Cos(delta_lon)
    return Value(EARTH_RADIUS_KM, output_field=FloatField()) * ACos(
        Least(Value(1.0), Greatest(Value(-1.0), cosine))
    )
