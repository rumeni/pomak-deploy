"""Shared coordinate validation and great-circle distance for public training venues."""

import math

from django.db.models import FloatField, Q, Value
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
    """The reference point for distances: (lat, lon, radius_km or None), or None without one.

    The radius is optional: without it every coach gets a distance and nobody is filtered out
    (the map searches its visible area instead). Older apps always send a radius from RADII_KM.
    """
    if not any(key in params for key in ('lat', 'lon', 'radius_km')):
        return None
    try:
        point = coordinates(params.get('lat'), params.get('lon'))
        radius = params.get('radius_km')
        if radius is not None:
            radius = int(radius)
            if radius not in RADII_KM:
                raise ValueError()
        if point is None:
            raise ValueError()
    except (ValueError, TypeError, serializers.ValidationError):
        raise serializers.ValidationError({'location': _('Invalid location or radius.')}) from None
    return *point, radius


def map_area(params):
    """The visible map area `bbox=south,west,north,east`, as a filter on coach pins, or None.

    West greater than east is an area across the antimeridian.
    """
    raw = params.get('bbox')
    if raw is None:
        return None
    try:
        south, west, north, east = (float(part) for part in raw.split(','))
        if not all(math.isfinite(v) for v in (south, west, north, east)):
            raise ValueError()
        if not (-MAX_LATITUDE <= south < north <= MAX_LATITUDE and -180 <= west <= 180 and -180 <= east <= 180):
            raise ValueError()
    except (ValueError, TypeError):
        raise serializers.ValidationError({'bbox': _('Invalid map area.')}) from None
    lat = Q(coach_profile__public_latitude__gte=south, coach_profile__public_latitude__lte=north)
    if west <= east:
        lon = Q(coach_profile__public_longitude__gte=west, coach_profile__public_longitude__lte=east)
    else:
        lon = Q(coach_profile__public_longitude__gte=west) | Q(coach_profile__public_longitude__lte=east)
    return lat & lon


def distance_expression(lat, lon):
    """Clamped cosine law: safe when points coincide and across the antimeridian."""
    lat_rad = math.radians(lat)
    coach_lat = Radians('coach_profile__public_latitude')
    delta_lon = Radians('coach_profile__public_longitude') - Value(math.radians(lon))
    cosine = Value(math.sin(lat_rad)) * Sin(coach_lat) + Value(math.cos(lat_rad)) * Cos(coach_lat) * Cos(delta_lon)
    return Value(EARTH_RADIUS_KM, output_field=FloatField()) * ACos(
        Least(Value(1.0), Greatest(Value(-1.0), cosine))
    )
