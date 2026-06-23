# RAPIDA Standalone Architecture

RAPIDA Standalone is a single-folder crisis-mapping prototype designed for transparent source-code review. It keeps the deployed product experience while replacing managed cloud services with a local Node.js service and a file-backed database.

## System overview

```text
Browser PWA
  |
  | REST + static assets
  v
Node.js server.js
  |
  | JSON persistence + image files
  v
data/db.json
data/uploads/
data/field-catalog/
```

## Frontend

- `public/index.html` contains the full responsive application shell.
- Leaflet renders the location picker and operational map.
- Browser local storage keeps authentication tokens and queued offline reports.
- The service worker caches the application shell after the first visit.
- The app can submit reports anonymously or with a signed-in profile.

## Backend

- `server.js` serves the web app, uploaded media, catalog media, and REST endpoints.
- The API validates report geometry, damage level, and payload size.
- Uploaded images are stored under `data/uploads/`.
- Catalog images are served read-only from `data/field-catalog/`.
- Passwords are protected with PBKDF2-SHA256 and per-user salts.

## Storage model

The default persistence layer is `data/db.json`. It contains:

- `profiles`: profile metadata and password hashes.
- `reports`: geolocated damage observations.
- `likes`: one engagement record per user/report pair.
- `sessions`: bearer tokens with expiration timestamps.

The JSON store keeps the submission easy to inspect. The API boundary is intentionally narrow so the persistence layer can be replaced later with PostgreSQL/PostGIS, SQLite, or another open-source database.

## Data flow

```text
Capture photo + tags + map point
  -> client-side thumbnail and heuristic damage score
  -> POST /api/reports
  -> validate + persist
  -> map/stats/leaderboard refresh
  -> CSV, GeoJSON, or KML export
```

## Offline behavior

If report submission fails or the browser is offline, the app stores the payload under `localStorage.rapida_queue`. When the browser returns online, queued items are replayed against the same report API.

## Deployment shape

For a quick review, run the folder directly with Node.js. For a public demo, place the Node process behind HTTPS and persist the `data/` folder as a mounted volume.
