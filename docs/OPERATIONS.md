# Operations Runbook

## Start the service

```bash
cd submission
npm start
```

## Load the catalog

```bash
npm run data:load:reset
```

## Verify server health

In one terminal:

```bash
npm start
```

In another:

```bash
npm run check:health
```

## Reset all runtime data

```bash
npm run data:reset
```

## Backup

Back up these paths:

```text
data/db.json
data/uploads/
```

The catalog folder is read-only review material and can be restored from source control.

## Offline upload queue

The browser stores failed report submissions in `localStorage` under `rapida_queue`.

Queued records include the report payload, compressed photo data URL, queue timestamp, retry count, and last error message. The app retries automatically when:

- the browser fires the `online` event;
- the tab becomes visible again;
- the periodic queue check runs while the browser is online.

Validation failures such as duplicate reports, unsupported media, or rejected payloads are removed from the queue instead of being retried forever. Network failures, server-side transient failures, and rate-limit responses stay queued for later retry.

If a device runs out of browser storage, remove the oversized pending photo and submit a smaller image.

## Common issues

### Map tiles do not load

The application shell can load locally, but map tiles require internet access to the configured map providers.

### The app starts empty

Run:

```bash
npm run data:load:reset
```

### Uploaded images disappear after redeploy

Persist `data/uploads/` as a durable volume.

### Queued uploads do not resume

- Confirm the browser is online.
- Keep the tab open or reopen the app so it can run the retry loop.
- Check whether the queued item was skipped by validation, duplicate detection, or upload safety checks.
