'use strict';

window.addEventListener('error', (e) => {
  const el = document.getElementById('toast');
  if (el) {
    el.textContent = '⚠ Erro no app: ' + (e.message || 'desconhecido') + ' — tente Ctrl+Shift+R';
    el.classList.remove('hidden');
  }
});

if (typeof Globe === 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const el = document.getElementById('toast');
    if (el) {
      el.textContent = '⚠ Biblioteca do globo não carregou (CDN bloqueada?). Verifique a conexão e recarregue.';
      el.classList.remove('hidden');
    }
  });
  throw new Error('globe.gl indisponível');
}

let cameras = [];
let publicCameras = [];
let sats = [];
let satTles = [];
let satTimer = null;
let showPublic = false;
let showSats = false;
let selectedId = null;

const globe = Globe()(document.getElementById('globe'))
  .globeImageUrl('https://unpkg.com/three-globe/example/img/earth-night.jpg')
  .bumpImageUrl('https://unpkg.com/three-globe/example/img/earth-topology.png')
  .backgroundImageUrl('https://unpkg.com/three-globe/example/img/night-sky.png')
  .atmosphereColor('#00ffa0')
  .atmosphereAltitude(0.18)
  .pointsData([])
  .pointLat((d) => d.lat)
  .pointLng((d) => d.lng)
  .pointColor((d) => colorFor(d))
  .pointAltitude((d) => (d.kind === 'sat' ? Math.min(0.8, (d.altKm || 0) / 6371) : d.kind === 'own' || !d.kind ? 0.03 : 0.012))
  .pointRadius((d) => (d.kind === 'sat' ? 0.14 : d.kind === 'own' || !d.kind ? 0.45 : 0.22))
  .pointsMerge(false)
  .onPointClick((d) => (d.kind === 'own' || !d.kind ? openDetail(d.id) : openPublicDetail(d)))
  .pathsData([])
  .pathPoints((d) => [[d.lat, d.lng, 0.55], [d.lat, d.lng, 0.01]])
  .pathPointLat((p) => p[0])
  .pathPointLng((p) => p[1])
  .pathPointAlt((p) => p[2])
  .pathColor((d) => colorFor(d))
  .pathStroke(0.6)
  .pathDashLength(0.06)
  .pathDashGap(0.03)
  .pathDashAnimateTime(2600)
  .labelsData([])
  .labelLat((d) => d.lat)
  .labelLng((d) => d.lng)
  .labelAltitude(0.06)
  .labelText((d) => d.name)
  .labelSize(0.7)
  .labelDotRadius(0)
  .labelColor(() => '#ffffff')
  .ringsData([])
  .ringLat((d) => d.lat)
  .ringLng((d) => d.lng)
  .ringColor((d) => (t) => `rgba(0,255,170,${1 - t})`)
  .ringMaxRadius(3)
  .ringPropagationSpeed(1.5)
  .ringRepeatPeriod(1200);

globe.controls().autoRotate = true;
globe.controls().autoRotateSpeed = 0.4;
globe.pointOfView({ lat: -15, lng: -50, altitude: 2.2 }, 0);

function colorFor(c) {
  if (c.kind === 'sat') return '#ffffff';
  if (c.kind === 'public') return '#4dc9ff';
  if (c.kind === 'osm') return '#b18cff';
  if (c.status === 'online') return '#00ffa0';
  if (c.status === 'offline') return '#ff4d6d';
  return '#ffd166';
}

function toast(msg, ms = 4000) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), ms);
}

async function loadCameras() {
  const res = await fetch('/api/cameras');
  cameras = await res.json();
  render();
}

function buildPoints() {
  let points = showPublic ? cameras.concat(publicCameras) : cameras.slice();
  if (showSats) points = points.concat(sats);
  return points.map((c) => ({ ...c }));
}

function render() {
  const points = buildPoints();
  globe.pointsData(points);
  globe.labelsData(cameras.map((c) => ({ ...c })));
  globe.pathsData(cameras.map((c) => ({ ...c })));
  globe.ringsData(cameras.filter((c) => c.status === 'online').map((c) => ({ ...c })));

  document.getElementById('stat-total').textContent = cameras.length;
  document.getElementById('stat-online').textContent = cameras.filter((c) => c.status === 'online').length;
  document.getElementById('stat-offline').textContent = cameras.filter((c) => c.status === 'offline').length;

  if (selectedId) {
    const cam = cameras.find((c) => c.id === selectedId);
    if (cam) renderDetail(cam);
  }
  renderList();
}

function renderList() {
  const body = document.getElementById('panel-body');
  if (!selectedId) {
    body.innerHTML =
      '<h2 style="margin-top:0;color:var(--accent);font-size:0.9rem;letter-spacing:2px">CÂMERAS</h2>' +
      (cameras.length
        ? cameras
            .map(
              (c) => `
        <div class="cam-item" data-id="${c.id}">
          <h3>${escapeHtml(c.name)} <span class="badge ${c.status}">${c.status}</span></h3>
          <div class="meta">${c.lat.toFixed(3)}, ${c.lng.toFixed(3)} · ${escapeHtml(c.url)}</div>
        </div>`
            )
            .join('')
        : '<p style="font-size:0.85rem;opacity:0.7">Nenhuma câmera cadastrada. Clique em <b>+ Câmera</b>.</p>');
    body.querySelectorAll('.cam-item').forEach((el) => {
      el.addEventListener('click', () => openDetail(el.dataset.id));
    });
  }
}

function renderDetail(cam) {
  const body = document.getElementById('panel-body');
  const ytId = youtubeId(cam.url);
  const liveEmbed = ytId
    ? `<iframe src="https://www.youtube.com/embed/${ytId}?autoplay=1&mute=1&rel=0"
         allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>`
    : '';
  body.innerHTML = `
    <button class="back" id="btn-back">← Lista</button>
    <div class="cam-detail">
      <h2>${escapeHtml(cam.name)} <span class="badge ${cam.status}">${cam.status}</span></h2>
      ${liveEmbed}
      <p><b>Localização:</b> ${cam.lat.toFixed(5)}, ${cam.lng.toFixed(5)}</p>
      <p><b>Stream:</b> ${escapeHtml(cam.url)}</p>
      <p><b>Credenciais:</b> ${escapeHtml(cam.username || '—')}${cam.hasPassword ? ' / ••••••' : ''}</p>
      <p><b>Última verificação:</b> ${cam.lastCheck ? new Date(cam.lastCheck).toLocaleString('pt-BR') : '—'}</p>
      <div class="row">
        <button id="btn-check-one">⟳ Verificar</button>
        <button id="btn-focus">◎ Centralizar</button>
        <button id="btn-delete" style="border-color:var(--danger);color:var(--danger)">Excluir</button>
      </div>
    </div>`;
  document.getElementById('btn-back').addEventListener('click', () => {
    selectedId = null;
    render();
  });
  document.getElementById('btn-check-one').addEventListener('click', async () => {
    const res = await fetch(`/api/cameras/${cam.id}/check`, { method: 'POST' });
    const updated = await res.json();
    const i = cameras.findIndex((c) => c.id === cam.id);
    if (i >= 0) cameras[i] = updated;
    render();
  });
  document.getElementById('btn-focus').addEventListener('click', () => {
    globe.pointOfView({ lat: cam.lat, lng: cam.lng, altitude: 0.7 }, 1200);
  });
  document.getElementById('btn-delete').addEventListener('click', async () => {
    await fetch(`/api/cameras/${cam.id}`, { method: 'DELETE' });
    selectedId = null;
    await loadCameras();
  });
}

function youtubeId(url) {
  const m = String(url || '').match(
    /(?:youtube\.com\/(?:watch\?v=|live\/|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/
  );
  return m ? m[1] : null;
}

async function openDetail(id) {
  selectedId = id;
  document.getElementById('panel').classList.remove('hidden');
  globe.controls().autoRotate = false;
  const cam = cameras.find((c) => c.id === id);
  if (cam) globe.pointOfView({ lat: cam.lat, lng: cam.lng, altitude: 1.2 }, 1200);
  render();
}

async function openPublicDetail(cam) {
  selectedId = cam.id;
  document.getElementById('panel').classList.remove('hidden');
  globe.controls().autoRotate = false;
  globe.pointOfView({ lat: cam.lat, lng: cam.lng, altitude: 0.6 }, 1200);
  const body = document.getElementById('panel-body');
  body.innerHTML = `
    <button class="back" id="btn-back">← Lista</button>
    <div class="cam-detail">
      <h2>${escapeHtml(cam.name)} <span class="badge online">pública</span></h2>
      <p><b>Fonte:</b> ${escapeHtml(cam.source)}</p>
      <p><b>Localização:</b> ${cam.lat.toFixed(5)}, ${cam.lng.toFixed(5)}</p>
      ${cam.snapshot ? `<img class="snapshot" src="${cam.snapshot}" alt="Snapshot" onerror="this.style.display='none'" />` : ''}
      <a href="${cam.pageUrl}" target="_blank" rel="noopener">↗ fonte oficial dos dados</a>
    </div>`;
  document.getElementById('btn-back').addEventListener('click', () => {
    selectedId = null;
    render();
  });
}

function currentBbox() {
  const pov = globe.pointOfView();
  const spanLat = Math.min(45, 40 * pov.altitude);
  const spanLng = Math.min(60, 55 * pov.altitude);
  const minLat = clamp(pov.lat - spanLat, -90, 90);
  const maxLat = clamp(pov.lat + spanLat, -90, 90);
  const minLng = clamp(pov.lng - spanLng, -180, 180);
  const maxLng = clamp(pov.lng + spanLng, -180, 180);
  return `${minLng},${minLat},${maxLng},${maxLat}`;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

async function togglePublic() {
  const btn = document.getElementById('btn-public');
  showPublic = !showPublic;
  btn.classList.toggle('active', showPublic);
  if (!showPublic) {
    publicCameras = [];
    render();
    return;
  }
  btn.disabled = true;
  btn.textContent = '🌐 Carregando…';
  toast('Buscando câmeras públicas (dados abertos)…');
  const jobs = [
    fetch('/api/public-cameras').then(async (r) => (r.ok ? r.json() : Promise.reject(new Error('fonte ' + r.status)))),
    fetch('/api/osm-cameras?bbox=' + encodeURIComponent(currentBbox())).then(async (r) => (r.ok ? r.json() : Promise.reject(new Error('fonte ' + r.status)))),
  ];
  const results = await Promise.allSettled(jobs);
  const dt = results[0].status === 'fulfilled' ? results[0].value : [];
  const osm = results[1].status === 'fulfilled' ? results[1].value : [];
  publicCameras = (Array.isArray(dt) ? dt : []).concat(Array.isArray(osm) ? osm : []);
  btn.disabled = false;
  btn.textContent = '🌐 Públicas';
  if (publicCameras.length === 0) {
    toast('Nenhuma fonte respondeu agora. Tente novamente em instantes.');
  } else if (results.some((r) => r.status === 'rejected')) {
    toast(`${publicCameras.length} câmeras carregadas (uma das fontes está indisponível — gire o globo e clique de novo)`);
  } else {
    toast(`${publicCameras.length} câmeras públicas carregadas`);
  }
  render();
}

function computeSatPositions() {
  const now = Date.now();
  const gmst = satellite.gstime(new Date(now));
  const out = [];
  for (const s of satTles) {
    try {
      const minutes = (now - s.epochMs) / 60000;
      const pv = satellite.sgp4(s.satrec, minutes);
      if (!pv || !pv.position) continue;
      const gd = satellite.eciToGeodetic(pv.position, gmst);
      const lat = satellite.degreesLat(gd.latitude);
      const lng = satellite.degreesLong(gd.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(gd.height)) continue;
      out.push({ id: s.id, kind: 'sat', name: s.name, group: s.group, lat, lng, altKm: gd.height });
    } catch {}
  }
  return out;
}

function tickSats() {
  if (!showSats || satTles.length === 0) return;
  sats = computeSatPositions();
  globe.pointsData(buildPoints());
}

async function toggleSats() {
  const btn = document.getElementById('btn-sats');
  showSats = !showSats;
  btn.classList.toggle('active', showSats);
  if (!showSats) {
    clearInterval(satTimer);
    satTimer = null;
    sats = [];
    render();
    return;
  }
  if (satTles.length === 0) {
    btn.disabled = true;
    btn.textContent = '🛰 Carregando…';
    toast('Buscando catálogo de satélites (CelesTrak)…');
    try {
      const res = await fetch('/api/satellites');
      if (!res.ok) throw new Error('catálogo ' + res.status);
      const data = await res.json();
      satTles = data
        .filter((s) => typeof window.satellite !== 'undefined')
        .map((s) => {
          const satrec = satellite.twoline2satrec(s.tle1, s.tle2);
          return { ...s, satrec, epochMs: (satrec.jdsatepoch - 2440587.5) * 86400000 };
        });
      toast(`${satTles.length} satélites em órbita — posições em tempo real`);
    } catch (e) {
      toast('⚠ Não foi possível carregar os satélites: ' + e.message);
      showSats = false;
      btn.classList.remove('active');
      btn.disabled = false;
      btn.textContent = '🛰 Satélites';
      return;
    }
    btn.disabled = false;
    btn.textContent = '🛰 Satélites';
  }
  tickSats();
  if (!satTimer) satTimer = setInterval(tickSats, 1000);
  render();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

document.getElementById('panel-close').addEventListener('click', () => {
  document.getElementById('panel').classList.add('hidden');
  selectedId = null;
  render();
});

document.getElementById('btn-add').addEventListener('click', () => {
  document.getElementById('dialog').showModal();
});

document.getElementById('btn-public').addEventListener('click', togglePublic);
document.getElementById('btn-sats').addEventListener('click', toggleSats);

document.getElementById('btn-check').addEventListener('click', async () => {
  const btn = document.getElementById('btn-check');
  btn.disabled = true;
  btn.textContent = '⟳ Verificando…';
  const res = await fetch('/api/check-all', { method: 'POST' });
  cameras = await res.json();
  btn.disabled = false;
  btn.textContent = '⟳ Verificar';
  render();
});

document.getElementById('camera-form').addEventListener('submit', async (e) => {
  if (e.submitter && e.submitter.value !== 'confirm') return;
  const form = e.target;
  const data = {
    name: form.name.value,
    lat: parseFloat(form.lat.value),
    lng: parseFloat(form.lng.value),
    url: form.url.value.trim(),
    username: form.username.value,
    password: form.password.value,
  };
  const res = await fetch('/api/cameras', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (res.ok) {
    form.reset();
    await loadCameras();
    const created = await res.json().catch(() => null);
    if (created) openDetail(created.id);
  }
});

loadCameras();
setInterval(async () => {
  const res = await fetch('/api/cameras');
  cameras = await res.json();
  render();
}, 30000);
