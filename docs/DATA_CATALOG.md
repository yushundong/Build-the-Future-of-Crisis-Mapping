# Field Catalog

The folder `data/field-catalog/` contains a loadable scenario catalog for review and demonstration.

## Collections

```text
data/field-catalog/
├── catalog-index.json
├── us-events/
│   ├── event_catalog.json
│   ├── users.json
│   ├── reports.json
│   ├── likes.json
│   └── images/
└── florida-hurricanes/
    ├── event_catalog.json
    ├── users.json
    ├── reports.json
    ├── likes.json
    └── images/
```

## Load into the local database

```bash
cd submission
npm run data:load:reset
```

This resets `data/db.json` and loads all catalog users, reports, likes, and local media references.

To append without clearing existing reports:

```bash
npm run data:load
```

To clear the operational database:

```bash
npm run data:reset
```

## Media paths

Catalog report photos use paths under:

```text
/catalog/<collection>/images/...
```

The server maps those URLs to `data/field-catalog/<collection>/images/...`.

## Review accounts

Catalog users are importable into the local database. The `users.json` files include demo credentials so reviewers can sign in, like reports, and verify leaderboard behavior.
