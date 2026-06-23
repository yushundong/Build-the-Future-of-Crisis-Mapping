# Deployment Guide

## Local review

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

## Local review without catalog records

```bash
cd submission
npm run data:reset
npm start
```

This starts an empty operational database for manual testing.

## VPS deployment

```bash
cd submission
PORT=3000 node server.js
```

Recommended production wrapper:

- Run Node.js with a process manager such as systemd or PM2.
- Put Caddy, Nginx, or Apache in front for HTTPS.
- Persist the `data/` directory on durable storage.

## Container deployment

Use any Node.js 18+ base image.

```text
WORKDIR /app
COPY submission/ /app/
EXPOSE 3000
CMD ["node", "server.js"]
```

Mount `/app/data` as a volume if report data and uploaded images should survive restarts.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port for the local server |
| `RAPIDA_URL` | `http://localhost:3000` | Optional base URL used by the health check script |

## Scaling path

For larger deployments, keep the REST API contract and replace only the persistence functions:

- PostgreSQL + PostGIS for spatial indexing.
- SQLite for field-office deployments.
- S3-compatible object storage or a shared filesystem for media.
- Queue-based ingestion for high-volume crisis events.
