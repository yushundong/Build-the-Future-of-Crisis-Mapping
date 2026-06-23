import http from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { extname, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, pbkdf2Sync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = resolve(__dirname, 'public');
const DATA_DIR = resolve(__dirname, 'data');
const UPLOAD_DIR = resolve(DATA_DIR, 'uploads');
const CATALOG_DIR = resolve(DATA_DIR, 'field-catalog');
const DB_FILE = resolve(DATA_DIR, 'db.json');
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MIN_IMAGE_SIDE = 32;
const MAX_IMAGE_SIDE = 8000;
const MAX_IMAGE_PIXELS = 24_000_000;
const DEDUPE_DISTANCE_METERS = 40;
const DEDUPE_WINDOW_MS = 72 * 60 * 60 * 1000;
const SESSION_DAYS = 14;
const RATE_LIMITS = {
  default: { windowMs: 60_000, max: 240 },
  auth: { windowMs: 60_000, max: 24 },
  reports: { windowMs: 60_000, max: 20 },
  likes: { windowMs: 60_000, max: 120 }
};
const rateBuckets = new Map();

mkdirSync(DATA_DIR, { recursive: true });
mkdirSync(UPLOAD_DIR, { recursive: true });
if (!existsSync(DB_FILE)) {
  writeFileSync(DB_FILE, JSON.stringify({ profiles: [], reports: [], likes: [], sessions: [] }, null, 2));
}

let db = loadDb();

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.kml': 'application/vnd.google-earth.kml+xml; charset=utf-8'
};

function loadDb() {
  const data = JSON.parse(readFileSync(DB_FILE, 'utf8'));
  return {
    profiles: Array.isArray(data.profiles) ? data.profiles : [],
    reports: Array.isArray(data.reports) ? data.reports : [],
    likes: Array.isArray(data.likes) ? data.likes : [],
    sessions: Array.isArray(data.sessions) ? data.sessions : []
  };
}

function saveDb() {
  const tmp = `${DB_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, DB_FILE);
}

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(payload);
}

function json(res, status, body, headers = {}) {
  send(res, status, body, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
}

function bad(res, status, message, details = undefined) {
  json(res, status, { error: message, details });
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body is too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolveBody({});
      try { resolveBody(JSON.parse(raw)); }
      catch { reject(Object.assign(new Error('Invalid JSON body'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function nowIso() {
  return new Date().toISOString();
}

function cleanString(value, max = 1000) {
  return String(value ?? '').trim().slice(0, max);
}

function cleanArray(value, allowed = null, max = 12) {
  if (!Array.isArray(value)) return [];
  return value
    .map(v => cleanString(v, 80))
    .filter(v => v && (!allowed || allowed.has(v)))
    .slice(0, max);
}

function appError(status, message, details = undefined) {
  return Object.assign(new Error(message), { status, details });
}

const UNSAFE_TEXT_PATTERN = /<\s*(script|iframe|object|embed|svg|meta|link)|javascript\s*:|data\s*:\s*text\/html|on(?:load|error|click)\s*=/i;

function safeText(label, value, max = 1000) {
  const text = cleanString(value, max);
  if (text && UNSAFE_TEXT_PATTERN.test(text)) {
    throw appError(400, `${label} contains unsupported markup or script-like content`);
  }
  return text;
}

function cleanMediaReference(value, max = 5000) {
  const ref = safeText('Media reference', value, max);
  if (!ref) return '';
  if (/^(\/uploads\/|\/catalog\/|https?:\/\/)/i.test(ref)) return ref;
  return '';
}

function clientKey(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded || req.socket?.remoteAddress || 'local';
  return String(raw).split(',')[0].trim() || 'local';
}

function rateLimitBucket(req, url) {
  if (url.pathname.startsWith('/api/auth/')) return 'auth';
  if (req.method === 'POST' && url.pathname === '/api/reports') return 'reports';
  if (req.method === 'POST' && /^\/api\/likes\//.test(url.pathname)) return 'likes';
  return 'default';
}

function applyRateLimit(req, res, bucketName) {
  const rule = RATE_LIMITS[bucketName] || RATE_LIMITS.default;
  const now = Date.now();
  const key = `${bucketName}:${clientKey(req)}`;
  let bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + rule.windowMs };
  bucket.count += 1;
  rateBuckets.set(key, bucket);
  if (rateBuckets.size > 5000) {
    for (const [storedKey, storedBucket] of rateBuckets) {
      if (storedBucket.resetAt <= now) rateBuckets.delete(storedKey);
    }
  }
  if (bucket.count > rule.max) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    json(res, 429, { error: 'Too many requests. Please retry shortly.' }, { 'Retry-After': String(retryAfter) });
    return false;
  }
  return true;
}

function publicProfile(profile) {
  if (!profile) return null;
  return {
    id: profile.id,
    username: profile.username,
    avatar_color: profile.avatar_color,
    created_at: profile.created_at
  };
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = pbkdf2Sync(String(password), salt, 120000, 32, 'sha256').toString('hex');
  return { salt, hash };
}

function verifyPassword(password, profile) {
  if (!profile?.salt || !profile?.password_hash) return false;
  const candidate = hashPassword(password, profile.salt).hash;
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(profile.password_hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

function createSession(userId) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  db.sessions.push({ token, user_id: userId, created_at: nowIso(), expires_at: expiresAt });
  saveDb();
  return token;
}

function getToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  return null;
}

function currentUser(req) {
  const token = getToken(req);
  if (!token) return null;
  const session = db.sessions.find(s => s.token === token && new Date(s.expires_at).getTime() > Date.now());
  if (!session) return null;
  return db.profiles.find(p => p.id === session.user_id) || null;
}

function requireUser(req, res) {
  const user = currentUser(req);
  if (!user) bad(res, 401, 'Authentication required');
  return user;
}

function randomColor(seed) {
  const palette = ['#38bdf8', '#818cf8', '#34d399', '#f59e0b', '#f472b6', '#22d3ee', '#a78bfa'];
  let n = 0;
  for (const ch of seed) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[n % palette.length];
}

function imageHash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function hasImageSignature(bytes, signature) {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

function rejectTextLikeImagePayload(bytes) {
  const head = bytes.subarray(0, Math.min(bytes.length, 512)).toString('utf8').toLowerCase();
  if (/<script|<svg|<html|<!doctype|<\?xml|javascript:/.test(head)) {
    throw appError(415, 'Image payload appears to contain active markup');
  }
}

function pngDimensions(bytes) {
  if (bytes.length < 24) return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function jpegDimensions(bytes) {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xd8 || marker === 0x01) continue;
    if (marker === 0xd9 || marker === 0xda) break;
    if (offset + 2 > bytes.length) break;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) break;
    const isSof = [
      0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7,
      0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf
    ].includes(marker);
    if (isSof && length >= 7) {
      return { height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
    }
    offset += length;
  }
  return null;
}

function webpDimensions(bytes) {
  if (bytes.length < 30 || bytes.subarray(0, 4).toString('ascii') !== 'RIFF' || bytes.subarray(8, 12).toString('ascii') !== 'WEBP') return null;
  const chunk = bytes.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X') {
    const width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
    const height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
    return { width, height };
  }
  if (chunk === 'VP8L' && bytes.length >= 25) {
    const b0 = bytes[21], b1 = bytes[22], b2 = bytes[23], b3 = bytes[24];
    const width = 1 + (((b1 & 0x3f) << 8) | b0);
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    return { width, height };
  }
  if (chunk === 'VP8 ' && bytes.length >= 30) {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  return null;
}

function inspectImage(bytes, declaredExt) {
  rejectTextLikeImagePayload(bytes);
  let detected = null;
  if (hasImageSignature(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    detected = { ext: 'png', mime: 'image/png', ...pngDimensions(bytes) };
  } else if (hasImageSignature(bytes, [0xff, 0xd8, 0xff])) {
    detected = { ext: 'jpg', mime: 'image/jpeg', ...jpegDimensions(bytes) };
  } else if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    detected = { ext: 'webp', mime: 'image/webp', ...webpDimensions(bytes) };
  }
  if (!detected) throw appError(415, 'Unsupported or invalid image file');
  const normalizedDeclared = declaredExt === 'jpeg' ? 'jpg' : declaredExt;
  if (normalizedDeclared !== detected.ext) throw appError(415, 'Declared image type does not match file content');
  if (!detected.width || !detected.height) throw appError(400, 'Image dimensions could not be verified');
  if (detected.width < MIN_IMAGE_SIDE || detected.height < MIN_IMAGE_SIDE) throw appError(400, 'Image is too small to be useful');
  if (detected.width > MAX_IMAGE_SIDE || detected.height > MAX_IMAGE_SIDE || detected.width * detected.height > MAX_IMAGE_PIXELS) {
    throw appError(413, 'Image dimensions are too large');
  }
  return detected;
}

function saveDataUrlImage(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return null;
  const match = dataUrl.match(/^data:image\/(png|jpe?g|webp);base64,([\s\S]+)$/i);
  if (!match) throw appError(415, 'Only PNG, JPEG, and WEBP uploads are accepted');
  const ext = match[1].toLowerCase().replace('jpeg', 'jpg');
  const base64 = match[2].replace(/\s/g, '');
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 === 1) {
    throw appError(400, 'Invalid image encoding');
  }
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length) throw appError(400, 'Empty image uploads are not accepted');
  if (bytes.length > MAX_IMAGE_BYTES) throw appError(413, 'Image upload is too large');
  const meta = inspectImage(bytes, ext);
  const hash = imageHash(bytes);
  const filename = `${hash.slice(0, 32)}.${meta.ext}`;
  const target = resolve(UPLOAD_DIR, filename);
  if (!existsSync(target)) writeFileSync(target, bytes);
  return { url: `/uploads/${filename}`, hash, bytes: bytes.length, ...meta };
}

function safeReport(input, user = null) {
  const lat = Number(input.lat);
  const lon = Number(input.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    throw appError(400, 'A valid latitude and longitude are required');
  }
  const damage = ['minimal', 'partial', 'complete'].includes(input.damage) ? input.damage : null;
  if (!damage) throw appError(400, 'Damage level is required');
  const id = safeText('Report ID', input.id, 80) || randomUUID();
  const savedPhoto = saveDataUrlImage(input.photo_data);
  const savedThumb = saveDataUrlImage(input.photo_thumb_data);
  const photo = savedPhoto?.url || cleanMediaReference(input.photo, 2000) || null;
  const thumb = savedThumb?.url || cleanMediaReference(input.photo_thumb, 5000) || null;
  return {
    id,
    lat,
    lon,
    damage,
    photo,
    photo_thumb: thumb || photo,
    photo_hash: savedPhoto?.hash || null,
    photo_thumb_hash: savedThumb?.hash || null,
    photo_meta: savedPhoto ? { mime: savedPhoto.mime, width: savedPhoto.width, height: savedPhoto.height, bytes: savedPhoto.bytes } : null,
    infra_types: cleanArray(input.infra_types),
    crisis_types: cleanArray(input.crisis_types),
    needs: cleanArray(input.needs),
    description: safeText('Description', input.description, 1200),
    reporter_name: safeText('Reporter name', input.reporter_name, 120) || '',
    reporter_contact: safeText('Reporter contact', input.reporter_contact, 160) || '',
    ai_score: Number.isFinite(Number(input.ai_score)) ? Number(input.ai_score) : null,
    ai_cls: safeText('AI class', input.ai_cls, 30) || null,
    ai_conf: Number.isFinite(Number(input.ai_conf)) ? Number(input.ai_conf) : null,
    ai_priority: safeText('AI priority', input.ai_priority, 30) || null,
    ai_breakdown: input.ai_breakdown && typeof input.ai_breakdown === 'object' ? input.ai_breakdown : null,
    user_id: user?.id || null,
    user_name: user?.username || safeText('User name', input.user_name, 80) || '',
    created_at: safeText('Created timestamp', input.created_at, 40) || nowIso(),
    updated_at: nowIso()
  };
}

function reportTime(report) {
  const value = Date.parse(report.created_at || '');
  return Number.isFinite(value) ? value : Date.now();
}

function haversineMeters(a, b) {
  const lat1 = Number(a.lat), lon1 = Number(a.lon), lat2 = Number(b.lat), lon2 = Number(b.lon);
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return Infinity;
  const toRad = value => value * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const r1 = toRad(lat1);
  const r2 = toRad(lat2);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function reportTags(report) {
  return new Set([
    ...(Array.isArray(report.infra_types) ? report.infra_types : []),
    ...(Array.isArray(report.crisis_types) ? report.crisis_types : []),
    ...(Array.isArray(report.needs) ? report.needs : [])
  ].filter(Boolean));
}

function overlapScore(a, b) {
  if (!a.size && !b.size) return 0;
  let shared = 0;
  for (const item of a) if (b.has(item)) shared += 1;
  return shared / Math.max(a.size, b.size);
}

function textTokens(text) {
  return new Set(cleanString(text, 1200).toLowerCase().split(/[^a-z0-9]+/).filter(token => token.length >= 3));
}

function textSimilarity(a, b) {
  const left = textTokens(a);
  const right = textTokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared / Math.max(left.size, right.size);
}

function findDuplicateReport(report) {
  const newTime = reportTime(report);
  const newTags = reportTags(report);
  let best = null;
  for (const existing of db.reports) {
    if (existing.id === report.id) continue;
    const distance = haversineMeters(report, existing);
    const closePlace = distance <= DEDUPE_DISTANCE_METERS;
    const timeDelta = Math.abs(newTime - reportTime(existing));
    const closeTime = timeDelta <= DEDUPE_WINDOW_MS;
    const sameDamage = report.damage === existing.damage;
    const tags = overlapScore(newTags, reportTags(existing));
    const text = textSimilarity(report.description, existing.description);
    const sameUploadedImage = !!report.photo_hash && report.photo_hash === existing.photo_hash;
    const sameLegacyMedia = !!report.photo && report.photo === existing.photo && closePlace;
    const reasons = [];
    if (sameUploadedImage) reasons.push('same uploaded image');
    if (sameLegacyMedia) reasons.push('same media reference at the same location');
    if (closePlace && closeTime && sameDamage) reasons.push('same damage level near the same location');
    if (closePlace && closeTime && tags >= 0.5) reasons.push('matching infrastructure or need tags nearby');
    if (closePlace && closeTime && text >= 0.45) reasons.push('similar description nearby');
    if (closePlace && sameDamage && tags >= 0.5) reasons.push('same damage level and matching tags at the same location');
    if (closePlace && sameDamage && text >= 0.45) reasons.push('same damage level and similar description at the same location');
    if (!reasons.length) continue;
    const score = Math.min(1, (sameUploadedImage ? 0.9 : 0) + (closePlace ? 0.35 : 0) + (closeTime ? 0.2 : 0) + (sameDamage ? 0.15 : 0) + tags * 0.15 + text * 0.15);
    if (!best || score > best.score) {
      best = {
        report_id: existing.id,
        score: Number(score.toFixed(2)),
        distance_m: Number.isFinite(distance) ? Math.round(distance) : null,
        time_delta_minutes: Math.round(timeDelta / 60000),
        reasons
      };
    }
  }
  return best;
}

function likeCounts() {
  const counts = new Map();
  for (const like of db.likes) counts.set(like.report_id, (counts.get(like.report_id) || 0) + 1);
  return counts;
}

function leaderboard() {
  const counts = likeCounts();
  return db.profiles.map(profile => {
    const reports = db.reports.filter(r => r.user_id === profile.id);
    return {
      ...publicProfile(profile),
      report_count: reports.length,
      like_count: reports.reduce((sum, r) => sum + (counts.get(r.id) || 0), 0)
    };
  }).sort((a, b) => b.report_count - a.report_count || b.like_count - a.like_count || a.username.localeCompare(b.username));
}

function csvEscape(value) {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function xmlEscape(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function exportReports(format) {
  if (format === 'csv') {
    const cols = ['id', 'lat', 'lon', 'damage', 'description', 'infra_types', 'crisis_types', 'needs', 'user_name', 'photo', 'created_at'];
    return [cols.join(','), ...db.reports.map(r => cols.map(c => csvEscape(Array.isArray(r[c]) ? r[c].join('|') : r[c])).join(','))].join('\n');
  }
  if (format === 'geojson') {
    return JSON.stringify({
      type: 'FeatureCollection',
      features: db.reports.map(r => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
        properties: { ...r, lat: undefined, lon: undefined }
      }))
    }, null, 2);
  }
  if (format === 'kml') {
    const placemarks = db.reports.map(r => `<Placemark><name>${xmlEscape(r.damage)}</name><description>${xmlEscape(r.description)}</description><Point><coordinates>${r.lon},${r.lat},0</coordinates></Point></Placemark>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${placemarks}</Document></kml>`;
  }
  return null;
}

async function api(req, res, url) {
  try {
    if (!applyRateLimit(req, res, rateLimitBucket(req, url))) return;

    if (req.method === 'GET' && url.pathname === '/api/health') {
      return json(res, 200, {
        ok: true,
        counts: { profiles: db.profiles.length, reports: db.reports.length, likes: db.likes.length },
        controls: {
          duplicate_detection: true,
          upload_validation: true,
          rate_limiting: true
        },
        generated_at: nowIso()
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/signup') {
      const body = await readBody(req);
      const username = safeText('Username', body.username, 30);
      const email = safeText('Email', body.email, 160).toLowerCase();
      const password = String(body.password || '');
      if (!username || !email || password.length < 6) return bad(res, 400, 'Username, valid email, and password of at least 6 characters are required');
      if (db.profiles.some(p => p.email === email)) return bad(res, 409, 'Email is already registered');
      if (db.profiles.some(p => p.username.toLowerCase() === username.toLowerCase())) return bad(res, 409, 'Username is already taken');
      const { salt, hash } = hashPassword(password);
      const profile = { id: randomUUID(), username, email, password_hash: hash, salt, avatar_color: randomColor(username), created_at: nowIso() };
      db.profiles.push(profile);
      const token = createSession(profile.id);
      return json(res, 201, { token, profile: publicProfile(profile) });
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/login') {
      const body = await readBody(req);
      const email = safeText('Email', body.email, 160).toLowerCase();
      const profile = db.profiles.find(p => p.email === email);
      if (!profile || !verifyPassword(body.password || '', profile)) return bad(res, 401, 'Invalid email or password');
      const token = createSession(profile.id);
      return json(res, 200, { token, profile: publicProfile(profile) });
    }

    if (req.method === 'GET' && url.pathname === '/api/auth/me') {
      const user = currentUser(req);
      return json(res, 200, { profile: publicProfile(user) });
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
      const token = getToken(req);
      if (token) db.sessions = db.sessions.filter(s => s.token !== token);
      saveDb();
      return json(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/reports') {
      const limit = Math.max(1, Math.min(5000, Number(url.searchParams.get('limit') || 5000)));
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
      const reports = [...db.reports].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return json(res, 200, reports.slice(offset, offset + limit), { 'X-Total-Count': String(reports.length) });
    }

    if (req.method === 'POST' && url.pathname === '/api/reports') {
      const user = currentUser(req);
      const body = await readBody(req);
      const report = safeReport(body, user);
      if (db.reports.some(r => r.id === report.id)) report.id = randomUUID();
      const duplicate = findDuplicateReport(report);
      if (duplicate) return json(res, 409, { error: 'A similar report already exists', duplicate_of: duplicate.report_id, duplicate });
      db.reports.push(report);
      saveDb();
      return json(res, 201, report);
    }

    if (req.method === 'GET' && url.pathname === '/api/likes/counts') {
      return json(res, 200, Object.fromEntries(likeCounts()));
    }

    if (req.method === 'GET' && url.pathname === '/api/likes/mine') {
      const user = requireUser(req, res);
      if (!user) return;
      return json(res, 200, db.likes.filter(l => l.user_id === user.id).map(l => l.report_id));
    }

    const likeMatch = url.pathname.match(/^\/api\/likes\/([^/]+)$/);
    if (req.method === 'POST' && likeMatch) {
      const user = requireUser(req, res);
      if (!user) return;
      const reportId = decodeURIComponent(likeMatch[1]);
      if (!db.reports.some(r => r.id === reportId)) return bad(res, 404, 'Report not found');
      const before = db.likes.length;
      db.likes = db.likes.filter(l => !(l.report_id === reportId && l.user_id === user.id));
      const liked = db.likes.length === before;
      if (liked) db.likes.push({ report_id: reportId, user_id: user.id, created_at: nowIso() });
      saveDb();
      return json(res, 200, { liked, count: likeCounts().get(reportId) || 0 });
    }

    if (req.method === 'GET' && url.pathname === '/api/leaderboard') {
      return json(res, 200, leaderboard());
    }

    const exportMatch = url.pathname.match(/^\/api\/export\/(csv|geojson|kml)$/);
    if (req.method === 'GET' && exportMatch) {
      const format = exportMatch[1];
      const body = exportReports(format);
      const contentType = format === 'csv' ? mime['.csv'] : format === 'kml' ? mime['.kml'] : mime['.json'];
      return send(res, 200, body, {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="rapida.${format === 'geojson' ? 'geojson' : format}"`
      });
    }

    bad(res, 404, 'API route not found');
  } catch (err) {
    bad(res, err.status || 500, err.message || 'Server error', err.details);
  }
}

function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const isUpload = pathname.startsWith('/uploads/');
  const isCatalog = pathname.startsWith('/catalog/');
  const base = isUpload ? DATA_DIR : isCatalog ? CATALOG_DIR : PUBLIC_DIR;
  const publicPath = isCatalog ? pathname.replace(/^\/catalog/, '') : pathname;
  const file = normalize(publicPath).replace(/^(\.\.[/\\])+/, '');
  const target = resolve(base, `.${file}`);
  if (!target.startsWith(base)) return bad(res, 403, 'Forbidden');
  if (!existsSync(target) || statSync(target).isDirectory()) return bad(res, 404, 'Not found');
  res.writeHead(200, {
    'Content-Type': mime[extname(target).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': isUpload || isCatalog ? 'public, max-age=31536000, immutable' : 'public, max-age=60'
  });
  createReadStream(target).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) return api(req, res, url);
  return serveStatic(req, res, url);
});

server.listen(PORT, () => {
  console.log(`RAPIDA standalone running on http://localhost:${PORT}`);
  console.log(`Database: ${DB_FILE}`);
});
