import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pbkdf2Sync, randomBytes } from 'node:crypto';

const root = resolve(new URL('..', import.meta.url).pathname);
const dataDir = resolve(root, 'data');
const dbFile = resolve(dataDir, 'db.json');
const catalogDir = resolve(dataDir, 'field-catalog');
const reset = process.argv.includes('--reset');

mkdirSync(dataDir, { recursive: true });

function readJson(file, fallback = null) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, file);
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = pbkdf2Sync(String(password), salt, 120000, 32, 'sha256').toString('hex');
  return { salt, hash };
}

function randomColor(seed) {
  const palette = ['#38bdf8', '#818cf8', '#34d399', '#f59e0b', '#f472b6', '#22d3ee', '#a78bfa'];
  let n = 0;
  for (const ch of seed) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[n % palette.length];
}

const emptyDb = { profiles: [], reports: [], likes: [], sessions: [] };
const db = reset ? structuredClone(emptyDb) : readJson(dbFile, structuredClone(emptyDb));
db.profiles ||= [];
db.reports ||= [];
db.likes ||= [];
db.sessions ||= [];

const index = readJson(resolve(catalogDir, 'catalog-index.json'));
if (!index) {
  console.error(`Catalog index not found: ${resolve(catalogDir, 'catalog-index.json')}`);
  process.exit(1);
}

let addedProfiles = 0;
let addedReports = 0;
let addedLikes = 0;

for (const collection of index.collections || []) {
  const dir = resolve(catalogDir, collection.path);
  const users = readJson(resolve(dir, 'users.json'), []);
  const reports = readJson(resolve(dir, 'reports.json'), []);
  const likes = readJson(resolve(dir, 'likes.json'), []);

  for (const user of users) {
    if (db.profiles.some(profile => profile.id === user.id || profile.email === String(user.email).toLowerCase())) continue;
    const { salt, hash } = hashPassword(user.password || 'MapDemo!2026');
    db.profiles.push({
      id: user.id,
      username: user.username,
      email: String(user.email).toLowerCase(),
      password_hash: hash,
      salt,
      avatar_color: randomColor(user.username || user.id),
      created_at: '2026-06-01T00:00:00.000Z'
    });
    addedProfiles += 1;
  }

  for (const report of reports) {
    if (db.reports.some(existing => existing.id === report.id)) continue;
    db.reports.push({
      ...report,
      updated_at: report.updated_at || report.created_at || new Date().toISOString()
    });
    addedReports += 1;
  }

  for (const like of likes) {
    if (!like.user_id || !like.report_id) continue;
    if (db.likes.some(existing => existing.user_id === like.user_id && existing.report_id === like.report_id)) continue;
    db.likes.push({
      report_id: like.report_id,
      user_id: like.user_id,
      created_at: like.created_at || '2026-06-01T12:00:00.000Z'
    });
    addedLikes += 1;
  }
}

writeJsonAtomic(dbFile, db);

console.log(JSON.stringify({
  ok: true,
  reset,
  added: {
    profiles: addedProfiles,
    reports: addedReports,
    likes: addedLikes
  },
  totals: {
    profiles: db.profiles.length,
    reports: db.reports.length,
    likes: db.likes.length
  }
}, null, 2));
