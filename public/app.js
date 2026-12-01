'use strict';

let cameras = [];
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
  .pointAltitude(0.03)
  .pointRadius(0.45)
  .pointsMerge(false)
  .onPointClick((d) => openDetail(d.id))
  .arcsData([])
  .arcStartLat((d) => d.lat)
  .arcStartLng((d) => d.lng)
  .arcStartAltitude(0.55)
  .arcEndLat((d) => d.lat)
  .arcEndLng((d) => d.lng)
  .arcEndAltitude(0.02)
  .arcColor(() => ['#00ffa000', colorForArc])
  .arcStroke(0.4)
  .arcDashLength(0.5)
  .arcDashGap(0.3)
  .arcDashAnimateTime(2200)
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
  if (c.status === 'online') return '#00ffa0';
  if (c.status === 'offline') return '#ff4d6d';
  return '#ffd166';
}

function colorForArc(d) {
  return colorFor(d);
}

async function loadCameras() {
  const res = await fetch('/api/cameras');
  cameras = await res.json();
  render();
}

function render() {
  const points = cameras.map((c) => ({ ...c }));
  globe.pointsData(points);
  globe.labelsData(points);
  globe.arcsData(points);
  globe.ringsData(points.filter((c) => c.status === 'online'));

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
  body.innerHTML = `
    <button class="back" id="btn-back">← Lista</button>
    <div class="cam-detail">
      <h2>${escapeHtml(cam.name)} <span class="badge ${cam.status}">${cam.status}</span></h2>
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

async function openDetail(id) {
  selectedId = id;
  document.getElementById('panel').classList.remove('hidden');
  globe.controls().autoRotate = false;
  const cam = cameras.find((c) => c.id === id);
  if (cam) globe.pointOfView({ lat: cam.lat, lng: cam.lng, altitude: 1.2 }, 1200);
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
