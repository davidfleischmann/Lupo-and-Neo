# Lupo & Neo Activity Scout

Lupo & Neo is a lightweight web application that helps dog guardians discover nearby play areas, check the live weather, and get activity ideas that fit current conditions. Users can save their favorite locations in the browser and share the curated list with friends.

## Features

- **Location search, autocomplete & geolocation** – suggestions from Nominatim appear as you type, or let the browser use the current GPS location (via the Geolocation API).
- **Live weather snapshot** – powered by [Open-Meteo](https://open-meteo.com/), showing temperature, “feels like”, wind, and precipitation.
- **Dog-friendly activity suggestions** – heuristics adapt recommendations to the weather (hot, cold, windy, wet, calm).
- **Nearby play areas** – data from [OpenStreetMap / Overpass API](https://overpass-api.de/) for dog parks, green areas, and playgrounds within a selectable radius.
- **Favorites & sharing** – save favorite spots locally (`localStorage`) and share the set via the Web Share API or clipboard fallback.

## Tech Stack

- Static HTML/CSS/JS (no build step)
- OpenStreetMap Nominatim for geocoding/reverse geocoding
- OpenStreetMap Overpass for venue discovery
- Open-Meteo for weather conditions

## Getting Started

1. Install a simple static server (or use one you already have):
   ```sh
   npm install -g http-server
   ```
   or rely on Python:
   ```sh
   python3 -m http.server 4173
   ```
2. Serve the project root so HTTPS-like features (geolocation/fetch) work:
   ```sh
   http-server -p 4173
   # or
   python3 -m http.server 4173
   ```
3. Visit `http://localhost:4173` in a modern browser.
4. Use the “Use my location” button or search for a place, adjust the radius, and start saving favorites.

> **Note:** Some APIs (Nominatim/Overpass) rate limit requests. Be kind, cache locally during development, and consider hosting your own instance for heavy traffic.

## Automated Smoke Tests

1. Install browsers once (only needed the first time):
   ```sh
   npx playwright install
   ```
2. Run the suite (stubs remote APIs for deterministic results):
   ```sh
   npm test
   ```
3. Inspect HTML reports if something fails:
   ```sh
   npx playwright show-report
   ```

## Development Notes

- Keep DOM references inside `script.js`’s `el` map to avoid repeated lookups.
- Favor pure helpers for data shaping (`annotatePlaces`, `suggestActivities`) so they stay testable.
- CSS is intentionally framework-free; extend existing variables and utility classes instead of adding new global colors.

## Contributing

1. Fork or create a feature branch off `main`.
2. Run the static server locally, make changes, and test both search and geolocation flows.
3. Format your commit message in the imperative mood (e.g., `Add offline favorites badge`).
4. Open a pull request and include manual test notes plus screenshots for UI tweaks.
