# Security and Privacy Notes

This prototype is built for review, demonstration, and field-workflow exploration. It includes pragmatic protections while keeping the codebase compact and inspectable.

## Authentication

- Passwords are never stored in plaintext.
- Each password uses a per-user salt.
- The hash function is PBKDF2-SHA256 with 120,000 iterations.
- Sessions are bearer tokens with expiration timestamps.

## Data minimization

- Reports can be anonymous.
- Reporter contact information is optional.
- Public profile responses do not include email addresses, salts, or password hashes.

## Media handling

- Uploaded report images are stored under `data/uploads/`.
- The server enforces a maximum request body size.
- Data URL image uploads are restricted to PNG, JPEG, and WEBP.
- The upload path checks declared MIME type, file signature, dimensions, byte size, and obvious active-markup payloads.
- Media files are saved by SHA-256 content hash to avoid duplicate files and make exact image reuse detectable.

## Duplicate and abuse controls

- New reports are compared with existing reports before insert.
- Duplicate detection considers image hash, distance, report time, damage level, tags, and description similarity.
- Likely duplicates return `409 Conflict` with the matched report ID and the primary reasons.
- API endpoints use in-memory per-client rate windows for authentication, report submission, likes, and general API traffic.
- Report text fields reject common script-like or active-markup patterns before storage.

## Offline queue

Queued offline reports live in browser local storage until they sync. Pending records can include photo data URLs, contact fields, retry metadata, and last error messages.

The queue retries automatically after connectivity returns and skips non-retryable validation failures. For a production deployment, teams should communicate that shared or borrowed devices may retain unsent drafts and photos until upload completes or the browser storage is cleared.

## Recommended production hardening

- Serve only over HTTPS.
- Move in-memory rate windows into a shared store when scaling across multiple processes.
- Move credentials and session storage into a database.
- Add administrator tools for moderation and data retention.
- Add field-level redaction for reporter contact fields.
- Add audit logging for export actions.
- Configure regular encrypted backups for operational deployments.
