# Kitchen GPS and delivery area integration

The application uses the existing address geocoder at `POST /api/geocode-full-address` and the existing Leaflet map. The applicant can also request browser GPS or type exact coordinates. Approximate search results and low-accuracy GPS can position the map. The applicant must move the pin before confirming an approximate result. The browser requests GPS only after the applicant selects **Use current GPS**.

O1 stores both addresses, the position, source, optional accuracy and pickup instructions in its encrypted submission. A saved PIN code can be outside coverage. Activation rechecks the PIN against active `delivery_areas` and copies the reviewed address and coordinates to the Chef master. Public Chef DTOs omit pickup coordinates. Assigned Rider access uses the existing scoped pickup path.

Pickup instructions and original accuracy remain in O1. An active self-service kitchen must be suspended before its pickup address changes. Admin can request a correction in the existing case and approve the updated submission again. The native Rider screen still needs an acceptance check for pickup instructions. Browser GPS, physical GPS, map tiles, and geocoding are independent acceptance checks.
