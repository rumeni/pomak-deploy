# Coach location and directory map

Coaches can optionally choose a public training venue with the map picker. Existing coaches have no pin until they opt in. Pins are rounded to three decimal degrees and published only through the listed coach directory; exact street addresses remain private. Changing training venue text or switching to online-only clears the pin in the editor.

Athletes can use GPS (permission requested only on explicit action) or move the map and search its center. Radius options: 1, 5, 10, 25, 50 km. The server filters the already applicable city/mode/specialty/name filters, then computes approximate great-circle distance and orders before the 200-result limit. Online-only coaches and coaches without pins are excluded from radius searches. The list remains available without map tiles. Browser GPS coordinates are rounded before sending the search request; they are not stored in the profile.

The map uses XYZ tiles; OSM attribution is visible. For production traffic, configure a provider permitted for your use via VITE_COACH_MAP_TILE_URL (XYZ template), VITE_COACH_MAP_ATTRIBUTION and VITE_COACH_MAP_ATTRIBUTION_URL. Default is the public OpenStreetMap tile service, subject to its usage policy. No tile prefetch or offline tile download is performed. Map requests disclose the displayed area to the tile provider. Check native Android geolocation permission handling and actual map tile delivery on a device before release.

Migration: coaching/0009_coach_public_location. Existing profiles are unaffected unless a coach opts in.
