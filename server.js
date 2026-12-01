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

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Olho de Deus rodando em http://localhost:${PORT}`);
  });
}

module.exports = app;
