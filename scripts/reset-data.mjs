import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const dataDir = resolve(root, 'data');
const dbFile = resolve(dataDir, 'db.json');
const emptyDb = { profiles: [], reports: [], likes: [], sessions: [] };

mkdirSync(dataDir, { recursive: true });
const tmp = `${dbFile}.tmp`;
writeFileSync(tmp, JSON.stringify(emptyDb, null, 2));
renameSync(tmp, dbFile);

console.log(JSON.stringify({ ok: true, database: dbFile, ...Object.fromEntries(Object.keys(emptyDb).map(key => [key, 0])) }, null, 2));
