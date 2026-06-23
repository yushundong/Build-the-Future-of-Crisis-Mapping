# API Reference

All responses are JSON unless an export endpoint is requested.

## Health

### `GET /api/health`

Returns server status and current database counts.

```json
{
  "ok": true,
  "counts": {
    "profiles": 237,
    "reports": 1437,
    "likes": 4311
  },
  "controls": {
    "duplicate_detection": true,
    "upload_validation": true,
    "rate_limiting": true
  },
  "generated_at": "2026-06-01T12:00:00.000Z"
}
```

## Authentication

### `POST /api/auth/signup`

Request:

```json
{
  "username": "field_mapper",
  "email": "field@example.org",
  "password": "MapDemo!2026"
}
```

### `POST /api/auth/login`

Request:

```json
{
  "email": "field@example.org",
  "password": "MapDemo!2026"
}
```

### `GET /api/auth/me`

Requires `Authorization: Bearer <token>`.

### `POST /api/auth/logout`

Invalidates the active bearer token.

## Reports

### `GET /api/reports?limit=5000&offset=0`

Returns reports ordered newest first. The `X-Total-Count` header contains the total stored report count.

### `POST /api/reports`

Creates a report. Authentication is optional.

```json
{
  "lat": 29.6516,
  "lon": -82.3248,
  "damage": "partial",
  "description": "Road surface is cracked and partially blocked.",
  "infra_types": ["road", "bridge"],
  "crisis_types": ["cyclone", "flood"],
  "needs": ["rescue", "info"],
  "photo_data": "data:image/jpeg;base64,..."
}
```

Damage must be one of:

- `minimal`
- `partial`
- `complete`

Upload rules:

- `photo_data` and `photo_thumb_data` accept PNG, JPEG, and WEBP data URLs.
- The server checks MIME declaration, magic bytes, image dimensions, and maximum size before saving media.
- Uploaded files are stored by SHA-256 content hash, so identical uploads reuse the same file.

Duplicate handling:

- The server checks new reports against existing records before insert.
- Matching uploaded image hash, nearby coordinates, matching damage level, overlapping tags, and similar descriptions are considered.
- A likely duplicate returns `409 Conflict`.

Example duplicate response:

```json
{
  "error": "A similar report already exists",
  "duplicate_of": "report-123",
  "duplicate": {
    "report_id": "report-123",
    "score": 0.85,
    "distance_m": 18,
    "time_delta_minutes": 42,
    "reasons": ["same damage level near the same location"]
  }
}
```

Abuse-control responses:

- `400` for invalid coordinates, unsafe text payloads, or unreadable image dimensions.
- `413` for oversized request bodies or image dimensions.
- `415` for unsupported or mismatched image formats.
- `429` when a client exceeds the active rate limit window.

Client-side offline behavior:

- Network failures and transient server failures are kept in the browser upload queue.
- The queued payload includes pending photo data so the report can be retried without reselecting the image.
- Duplicate, unsupported media, and validation failures are treated as final responses and are not retried forever.

## Likes

### `GET /api/likes/counts`

Returns a map of report ID to like count.

### `GET /api/likes/mine`

Requires authentication. Returns report IDs liked by the active user.

### `POST /api/likes/:reportId`

Requires authentication. Toggles a like and returns the updated state.

## Leaderboard

### `GET /api/leaderboard`

Returns profiles ranked by report count and engagement count.

## Exports

### `GET /api/export/csv`

Downloads `rapida.csv`.

### `GET /api/export/geojson`

Downloads `rapida.geojson`.

### `GET /api/export/kml`

Downloads `rapida.kml`.
