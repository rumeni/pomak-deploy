# Coach location, directory map and reviews

## Public training venue
Coaches can optionally choose a public training venue with the map picker. Existing coaches have no pin until they opt in. Pins are rounded to three decimal degrees and published only through the listed coach directory; exact street addresses remain private. Changing training venue text or switching to online-only clears the pin in the editor.

## Finding a coach (list or map)
- **Orders:** recommended (taking new clients first, then best rated), nearest (needs a location), top rated. Filters: name, training format, specialty. The city filter is still accepted by the API but no longer shown.
- **Map:** the visible area is the search. Every settled pan or pinch sends `bbox=south,west,north,east` (rounded outward to 3 decimals); zooming out searches a larger area, zooming in a smaller one. There are no radius chips. At most 200 coaches per answer; `truncated` asks the user to zoom in.
- **Location:** opening the map asks for the device location once per visit (an explicit action of the user); denying keeps the map usable. "Nearest" in the list asks for it too. Coordinates are rounded to 3 decimals before any request and are never stored. Without GPS, map distances are measured from the map center.
- **Markers** are MapLibre markers (they move with the map, no per-frame React work), clustered on screen once a move settles; tapping a cluster zooms in, tapping a coach opens a card with stars, distance and the profile link.
- **API compatibility:** `lat`/`lon` without `radius_km` give distances without filtering; older apps that send `radius_km` (1/5/10/25/50) keep the old nearest-within-radius behaviour.
- The map uses OpenFreeMap vector styles (configurable via `VITE_COACH_MAP_LIGHT_STYLE_URL` / `VITE_COACH_MAP_DARK_STYLE_URL`). Without WebGL the list is shown with a note. Map requests disclose the displayed area to the tile provider. Check native Android geolocation and tile delivery on a device before release.

## Reviews
- Only a client whose **accepted** collaboration with the coach lasted at least **14 days** (counted from acceptance; active or ended) can rate: 1–5 stars and an optional comment (500 characters). One review per client and coach, also after reconnecting. Until then the profile says from which date rating is possible.
- The client edits or deletes their own review; the coach never can. The coach can publish one reply per review (editable) and report a review with a reason; it stays visible until an admin hides it in Django admin (`CoachReview`, actions hide/restore). Hidden reviews are not shown or counted; their author sees that they were hidden.
- Public profile: average (one decimal), number of reviews, each review marked "confirmed collaboration", author by first name only. The directory sorts by rating (average, then count; coaches without reviews last).
- Reviews are in the data export of the author and the coach.

Migrations: `coaching/0009_coach_public_location`, `coaching/0010_coach_reviews`. Existing data is unaffected.
