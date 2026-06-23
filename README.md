# RAPIDA Standalone Source Submission

RAPIDA is a community-first crisis mapping prototype for rapid infrastructure damage reporting after sudden-onset disasters. This standalone submission preserves the deployed product experience while removing Supabase and any managed backend dependency.

The folder can be reviewed, run, and deployed as a self-contained Node.js application.

## Highlights

- Mobile-first damage report workflow.
- Photo upload, damage classification, tags, notes, and map/GPS location.
- Interactive operational map with report popups and optional infrastructure overlays.
- Offline upload queue for low-connectivity reporting, including pending photo payloads and automatic resume.
- Local signup/sign-in with salted password hashing.
- Duplicate report detection using location, time, tags, text similarity, and image hashes.
- Upload validation for image type, signature, dimensions, byte size, and content hash storage.
- Basic per-client rate limiting for auth, reports, likes, and general API traffic.
- Leaderboard, stats, likes, CSV export, GeoJSON export, and KML export.
- File-backed database for easy inspection.
- Loadable field catalog with users, reports, likes, event metadata, and local image assets.
- No Supabase keys, cloud database, or managed backend dependency.

## Quick start

```bash
cd submission
npm install
npm run data:load:reset
npm start
```

Open:

```text
http://localhost:3000
```

To start with an empty database:

```bash
npm run data:reset
npm start
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm start` | Start the standalone Node.js server |
| `npm run dev` | Alias for local development |
| `npm run check` | Syntax-check the server and utility scripts |
| `npm run data:load` | Append the field catalog into `data/db.json` |
| `npm run data:load:reset` | Reset `data/db.json` and load the full field catalog |
| `npm run data:reset` | Clear runtime profiles, reports, likes, and sessions |
| `npm run check:health` | Check `/api/health` against a running server |

## Folder layout

```text
submission/
├── README.md
├── package.json
├── server.js
├── public/
│   ├── index.html
│   ├── manifest.json
│   └── sw.js
├── scripts/
│   ├── check-health.mjs
│   ├── load-field-catalog.mjs
│   └── reset-data.mjs
├── docs/
│   ├── API.md
│   ├── ARCHITECTURE.md
│   ├── DATA_CATALOG.md
│   ├── DEPLOYMENT.md
│   ├── EVALUATION_MAPPING.md
│   ├── OPERATIONS.md
│   └── SECURITY_PRIVACY.md
└── data/
    ├── db.json
    ├── uploads/
    └── field-catalog/
        ├── catalog-index.json
        ├── us-events/
        └── florida-hurricanes/
```

## Runtime architecture

```text
Browser PWA
  -> REST API + static media
  -> Node.js server.js
  -> data/db.json + data/uploads/ + data/field-catalog/
```

The API boundary is intentionally simple so the JSON store can be replaced with PostgreSQL/PostGIS, SQLite, or another open-source database for a larger deployment.

## Core API

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/auth/logout`
- `GET /api/reports`
- `POST /api/reports`
- `GET /api/likes/counts`
- `GET /api/likes/mine`
- `POST /api/likes/:reportId`
- `GET /api/leaderboard`
- `GET /api/export/csv`
- `GET /api/export/geojson`
- `GET /api/export/kml`
- `GET /api/health`

See [docs/API.md](docs/API.md) for request and response details.

## Challenge requirement mapping

- **Capture and Display:** the Submit view captures photo, description, damage class, tags, and location; the Map view displays geolocated reports.
- **Storage:** `server.js` validates and records structured reports in `data/db.json`; uploaded photos are retained under `data/uploads/`.
- **Export:** CSV, GeoJSON, and KML exports are available through the Stats view and API endpoints.
- **Offline:** the browser queues failed/offline submissions, keeps the photo payload with the report draft, and resumes upload as soon as connectivity returns.
- **Open-source portability:** the stack uses Node.js, standard browser APIs, Leaflet, and OpenStreetMap-compatible map layers.

See [docs/EVALUATION_MAPPING.md](docs/EVALUATION_MAPPING.md) for the full mapping.

## Field catalog

`data/field-catalog/` includes review-ready scenario records and local media assets:

- United States multi-hazard event scenarios.
- Florida hurricane event scenarios.
- Importable users, reports, likes, event metadata, and image libraries.

Load the catalog with:

```bash
npm run data:load:reset
```

See [docs/DATA_CATALOG.md](docs/DATA_CATALOG.md) for details.

## Security and privacy posture

- Passwords are stored as PBKDF2-SHA256 hashes with per-user salts.
- Public profile responses do not expose email, salts, or password hashes.
- Contact fields are optional.
- Reports can be anonymous.
- Report writes are checked for near-duplicates before persistence.
- Uploaded images are validated server-side and stored by content hash.
- API writes are protected by lightweight rate windows.
- Uploaded media stays on local storage by default.

See [docs/SECURITY_PRIVACY.md](docs/SECURITY_PRIVACY.md) for recommended production hardening.

## Deployment

Local or VPS:

```bash
cd submission
PORT=3000 node server.js
```

Container:

```text
WORKDIR /app
COPY submission/ /app/
EXPOSE 3000
CMD ["node", "server.js"]
```

Persist `data/` as a durable volume if reports and uploaded media must survive restarts.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for more options.
