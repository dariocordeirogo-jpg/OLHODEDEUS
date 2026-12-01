'use strict';

const express = require('express');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR =
  process.env.DATA_DIR ||
  (process.env.VERCEL ? path.join(os.tmpdir(), 'olho-de-deus') : path.join(__dirname, 'data'));
const DB_FILE = path.join(DATA_DIR, 'cameras.json');
const KEY_FILE = path.join(DATA_DIR, '.key');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

let db = { cameras: [] };
if (fs.existsSync(DB_FILE)) {
  try {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    db = { cameras: [] };
  }
}
if (!Array.isArray(db.cameras)) db.cameras = [];

function saveDb() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function getKey() {
  if (fs.existsSync(KEY_FILE)) return Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  return key;
}

const CRYPTO_KEY = getKey();

function encrypt(plain) {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', CRYPTO_KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join('.');
}

function decrypt(blob) {
  if (!blob) return '';
  try {
    const [ivB64, tagB64, dataB64] = blob.split('.');
    const decipher = crypto.createDecipheriv('aes-256-gcm', CRYPTO_KEY, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function parseHostPort(raw) {
  try {
    const withProto = raw.includes('://') ? raw : 'rtsp://' + raw;
    const u = new URL(withProto);
    const port = u.port ? Number(u.port) : withProto.startsWith('https') ? 443 : 554;
    return { host: u.hostname, port };
  } catch {
    return null;
  }
}

function probe(host, port, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function publicCamera(c) {
  const { passwordEnc, ...rest } = c;
  return {
    ...rest,
    hasPassword: Boolean(decrypt(passwordEnc)),
    status: rest.status || 'unknown',
  };
}

const FETCH_HEADERS = { 'User-Agent': 'OlhoDeDeus/0.1 (open-data demo)' };

const digitrafficCache = { data: null, at: 0 };

async function getDigitrafficCameras() {
  if (digitrafficCache.data && Date.now() - digitrafficCache.at < 15 * 60 * 1000) {
    return digitrafficCache.data;
  }
  const res = await fetch('https://tie.digitraffic.fi/api/weathercam/v1/stations', {
    headers: { ...FETCH_HEADERS, 'Digitraffic-User': 'OlhoDeDeus' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Digitraffic HTTP ${res.status}`);
  const geo = await res.json();
  const cameras = (geo.features || [])
    .filter((f) => f.properties && f.properties.collectionStatus === 'GATHERING' && Array.isArray(f.geometry && f.geometry.coordinates))
    .map((f) => {
      const [lng, lat] = f.geometry.coordinates;
      const presets = f.properties.presets || [];
      const preset = (presets.find((p) => p.inCollection) || presets[0] || {}).id || null;
      return {
        id: 'dt-' + f.properties.id,
        kind: 'public',
        source: 'Digitraffic · Finlândia (dados abertos)',
        name: f.properties.name,
        lat,
        lng,
        snapshot: preset ? `https://weathercam.digitraffic.fi/${preset}.jpg` : null,
        pageUrl: 'https://www.digitraffic.fi/fi/liikennekamerat/',
      };
    });
  digitrafficCache.data = cameras;
  digitrafficCache.at = Date.now();
  return cameras;
}

const osmCache = new Map();

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

async function getOsmCameras(bboxRaw) {
  const parts = String(bboxRaw).split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error('bbox inválido (use minLng,minLat,maxLng,maxLat)');
  }
  const [minLng, minLat, maxLng, maxLat] = parts;
  if (Math.abs(maxLat - minLat) > 60 || Math.abs(maxLng - minLng) > 60) {
    throw new Error('área muito grande — aproxime o globo');
  }
  const key = parts.map((n) => n.toFixed(1)).join(',');
  const cached = osmCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.data;

  const query =
    `[out:json][timeout:25];` +
    `node["man_made"="surveillance"]["surveillance:type"="camera"]` +
    `(${minLat.toFixed(4)},${minLng.toFixed(4)},${maxLat.toFixed(4)},${maxLng.toFixed(4)});` +
    `out 400;`;
  const mirrors = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ];
  let data = null;
  let lastError = 'sem resposta';
  for (const url of mirrors) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { ...FETCH_HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) {
        data = await res.json();
        break;
      }
      lastError = `Overpass HTTP ${res.status} (${url})`;
    } catch (e) {
      lastError = `${e.message} (${url})`;
    }
  }
  if (!data) throw new Error(lastError);
  const cameras = (data.elements || [])
    .filter((el) => Number.isFinite(el.lat) && Number.isFinite(el.lon))
    .map((el) => ({
      id: 'osm-' + el.id,
      kind: 'osm',
      source: 'OpenStreetMap (dados abertos ODbL)',
      name: (el.tags && (el.tags.name || el.tags.operator)) || 'Câmera registrada',
      lat: el.lat,
      lng: el.lon,
      snapshot: null,
      pageUrl: 'https://www.openstreetmap.org/node/' + el.id,
    }));
  osmCache.set(key, { at: Date.now(), data: cameras });
  if (osmCache.size > 50) osmCache.delete(osmCache.keys().next().value);
  return cameras;
}

const satCache = { data: null, at: 0 };

async function getSatellites() {
  if (satCache.data && Date.now() - satCache.at < 6 * 60 * 60 * 1000) {
    return satCache.data;
  }
  const groups = ['stations', 'visual', 'weather'];
  const results = await Promise.allSettled(
    groups.map((g) =>
      fetch(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=tle`, {
        headers: { ...FETCH_HEADERS },
        signal: AbortSignal.timeout(20000),
      }).then(async (r) => {
        if (!r.ok) throw new Error(`CelesTrak HTTP ${r.status}`);
        return { group: g, text: await r.text() };
      })
    )
  );
  const sats = [];
  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    const lines = res.value.text.split(/\r?\n/);
    for (let i = 0; i < lines.length - 2; i++) {
      const name = lines[i].trim();
      const l1 = lines[i + 1].trim();
      const l2 = lines[i + 2].trim();
      if (name && l1.startsWith('1 ') && l2.startsWith('2 ')) {
        sats.push({ id: 'sat-' + l1.slice(2, 7).trim(), kind: 'sat', name, group: res.value.group, tle1: l1, tle2: l2 });
        i += 2;
      }
    }
  }
  if (sats.length === 0) throw new Error('CelesTrak indisponível');
  satCache.data = sats;
  satCache.at = Date.now();
  return sats;
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/cameras', (req, res) => {
  res.json(db.cameras.map(publicCamera));
});

app.post('/api/cameras', (req, res) => {
  const { name, lat, lng, url, username, password } = req.body || {};
  if (!name || !url || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
    return res.status(400).json({ error: 'Campos obrigatórios: name, lat, lng, url' });
  }
  const target = parseHostPort(url);
  if (!target) return res.status(400).json({ error: 'URL de câmera inválida' });

  const camera = {
    id: crypto.randomUUID(),
    name: String(name).slice(0, 120),
    lat: Number(lat),
    lng: Number(lng),
    url: String(url).slice(0, 500),
    username: username ? String(username).slice(0, 120) : '',
    passwordEnc: encrypt(password ? String(password) : ''),
    status: 'unknown',
    lastCheck: null,
    createdAt: new Date().toISOString(),
  };
  db.cameras.push(camera);
  saveDb();
  res.status(201).json(publicCamera(camera));
});

app.delete('/api/cameras/:id', (req, res) => {
  const before = db.cameras.length;
  db.cameras = db.cameras.filter((c) => c.id !== req.params.id);
  if (db.cameras.length === before) return res.status(404).json({ error: 'Câmera não encontrada' });
  saveDb();
  res.json({ ok: true });
});

async function checkCamera(camera) {
  const target = parseHostPort(camera.url);
  if (!target) {
    camera.status = 'offline';
    camera.lastCheck = new Date().toISOString();
    return;
  }
  const ok = await probe(target.host, target.port);
  camera.status = ok ? 'online' : 'offline';
  camera.lastCheck = new Date().toISOString();
}

app.post('/api/cameras/:id/check', async (req, res) => {
  const camera = db.cameras.find((c) => c.id === req.params.id);
  if (!camera) return res.status(404).json({ error: 'Câmera não encontrada' });
  await checkCamera(camera);
  saveDb();
  res.json(publicCamera(camera));
});

app.post('/api/check-all', async (req, res) => {
  await Promise.all(db.cameras.map(checkCamera));
  saveDb();
  res.json(db.cameras.map(publicCamera));
});

app.get('/api/public-cameras', async (req, res) => {
  try {
    res.json(await getDigitrafficCameras());
  } catch (e) {
    res.status(502).json({ error: 'Fonte pública indisponível: ' + e.message });
  }
});

app.get('/api/satellites', async (req, res) => {
  try {
    res.json(await getSatellites());
  } catch (e) {
    res.status(502).json({ error: 'Catálogo de satélites indisponível: ' + e.message });
  }
});

app.get('/api/osm-cameras', async (req, res) => {
  try {
    res.json(await getOsmCameras(req.query.bbox));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Olho de Deus rodando em http://localhost:${PORT}`);
  });
}

module.exports = app;
