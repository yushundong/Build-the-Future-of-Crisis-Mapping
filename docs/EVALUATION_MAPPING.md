# Challenge Requirement Mapping

## Capture and display

- Users can submit a photo, short text description, damage class, infrastructure tags, crisis type, immediate needs, and precise map location.
- The map displays submitted reports as geolocated points with photo-rich popups.
- The location picker supports GPS and manual map pinning.

## Storage

- Reports are validated and persisted through `POST /api/reports`.
- The default store is `data/db.json`.
- Uploaded photos are retained under `data/uploads/`.
- Catalog images are read-only and served from `data/field-catalog/`.
- Server-side duplicate checks run before report insertion.
- Upload validation checks image signatures, dimensions, size, and content hashes.
- API write paths include basic per-client rate limiting.

## Export

- CSV export is available from `/api/export/csv`.
- GeoJSON export is available from `/api/export/geojson`.
- KML export is available from `/api/export/kml`.
- The frontend exposes export buttons in the Stats view.

## Offline and low-connectivity use

- The service worker caches the app shell after first load.
- Failed/offline reports are queued in browser storage.
- Queued reports keep the pending photo payload with the report fields.
- Queued reports sync immediately when connectivity returns, when the tab becomes visible again, or during the periodic online retry loop.
- Validation failures are skipped instead of being retried forever.

## Accessibility

- Responsive layout supports mobile and desktop form factors.
- Large touch targets are used for tab navigation and core report controls.
- Reduced-motion browser preferences are respected.
- The interface can run with minimal backend dependencies.

## Open-source and portability

- The app is built with standard web APIs, Node.js, Leaflet, and OpenStreetMap-compatible map layers.
- There are no managed backend requirements in this submission folder.
- The JSON persistence layer can be replaced by open-source databases without changing the frontend contract.
