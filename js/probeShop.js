import * as THREE from 'three';
import { ensureGxStyle } from './garage.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const coin = (n) => '©' + Math.round(n).toLocaleString('en-US');

const BARS = [
  { label: 'Data Value', get: (s) => s.dataValue, fmt: (v) => 'x' + v.toFixed(2) },
  { label: 'Battery Life', get: (s) => s.life, fmt: (v) => v + 's' },
  { label: 'Durability', get: (s) => s.hp, fmt: (v) => v + ' HP' },
  { label: 'Base Payout', get: (s) => s.payout, fmt: (v) => coin(v) }
];

export function createProbeShop(cfg) {
  const { families, getStats, getCoins, getCapacity, getOwned, getStock, getDeployed, getVehicleName, getBuyState, getActive, onSelect, onBuy, buildPreview } = cfg;
  ensureGxStyle();
  document.getElementById('probeShop')?.remove();

  const root = document.createElement('div');
  root.id = 'probeShop';
  root.className = 'gx-stage hidden';
  root.dataset.hudKeep = '';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Probe stores');
  root.innerHTML = `
    <div class="gx-view"><canvas class="gx-canvas"></canvas><div class="gx-hint">DRAG TO ROTATE · SCROLL TO ZOOM</div></div>
    <button type="button" class="gx-close" aria-label="Close probe stores">✕</button>
    <div class="gx-topleft">
      <div class="gx-plate gx-funds"><span class="gx-legend">FUNDS</span><span class="gx-lcd gx-funds-val">0</span></div>
      <div class="gx-plate gx-funds"><span class="gx-legend gx-veh">VEHICLE</span><span class="gx-lcd gx-cap">0 / 0</span></div>
    </div>
    <aside class="gx-plate gx-panel" hidden></aside>
    <div class="gx-dock">
      <div class="gx-tabs" role="tablist"></div>
      <div class="gx-plate gx-strip"><div class="gx-cards"></div></div>
    </div>`;
  document.body.appendChild(root);

  const $ = (s) => root.querySelector(s);
  const view = $('.gx-view'), canvas = $('.gx-canvas'), tabsEl = $('.gx-tabs'), cardsEl = $('.gx-cards');
  const panel = $('.gx-panel'), fundsVal = $('.gx-funds-val'), capVal = $('.gx-cap'), vehLbl = $('.gx-veh');

  const allItems = families.flatMap((f) => f.items);
  const findItem = (id) => {
    for (const f of families) for (const item of f.items) if (item.id === id) return { f, item };
    return null;
  };
  const maxes = BARS.map((b) => Math.max(1e-6, ...allItems.map((i) => b.get(getStats(i.id)))));

  let isOpen = false, activeFamily = families[0].label, selected = null;
  let renderer = null, scene = null, camera = null, resizeObserver = null;
  let raf = 0, last = 0, shown = null, dragging = false, lastX = 0, lastY = 0, pitch = 0.2, zoom = 1;
  let platMat = null, ringMat = null;
  const cache = new Map(), thumbs = new Map(), thumbQueue = [], queued = new Set();

  function initGL() {
    if (renderer) return;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 300);
    scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x3a3f45, 1.4));
    const key = new THREE.DirectionalLight(0xfff0d8, 3.4);
    key.position.set(6, 9, 8);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x6ca9ff, 1.8);
    rim.position.set(-8, 5, -7);
    scene.add(rim);
    platMat = new THREE.MeshStandardMaterial({ color: 0x20282c, metalness: 0.6, roughness: 0.55 });
    ringMat = new THREE.MeshStandardMaterial({ color: 0xe0b62d, emissive: 0x6a5410, emissiveIntensity: 0.6, roughness: 0.4 });
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(view);
  }

  function resize() {
    if (!renderer) return;
    const w = view.clientWidth, h = view.clientHeight;
    if (w < 2 || h < 2) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function getEntry(id) {
    let e = cache.get(id);
    if (e) return e;
    const obj = buildPreview(id);
    const pivot = new THREE.Group();
    pivot.add(obj);
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -box.min.y, -c.z);
    const R = Math.max(size.x, size.z) * 0.85;
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 1.04, 0.1, 56), platMat);
    plat.position.y = -0.05;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.985, 0.03, 8, 72), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.005;
    pivot.add(plat, ring);
    pivot.rotation.y = 0.6;
    e = { obj, pivot, height: size.y, radius: Math.max(Math.hypot(size.x, size.z) / 2, size.y / 2) * 1.1 };
    cache.set(id, e);
    return e;
  }

  function setShown(e) {
    if (shown === e) return;
    if (shown) scene.remove(shown.pivot);
    shown = e;
    if (shown) scene.add(shown.pivot);
  }

  function frame(e, aspect, pit, zm) {
    const vf = THREE.MathUtils.degToRad(camera.fov / 2), hf = Math.atan(Math.tan(vf) * aspect);
    const dist = e.radius / Math.sin(Math.min(vf, hf)) * 1.08 * zm;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.position.set(0, e.height / 2 + Math.sin(pit) * dist, Math.cos(pit) * dist);
    camera.lookAt(0, e.height * 0.48, 0);
  }

  function spin(obj, dt) {
    const u = obj.userData;
    if (u.scanner) u.scanner.rotation.y += dt * 3;
    if (u.fan) u.fan.rotation.y += dt * 8;
    if (u.radarGroup) u.radarGroup.rotation.y += dt * 1.8;
    if (u.sensorRing) u.sensorRing.rotation.z += dt * 1.5;
  }

  function renderThumb(id) {
    const prev = shown;
    try {
      const e = getEntry(id), rot = e.pivot.rotation.y;
      setShown(e);
      e.pivot.rotation.y = 0.6;
      renderer.setPixelRatio(1);
      renderer.setSize(360, 200, false);
      frame(e, 360 / 200, 0.15, 1);
      renderer.render(scene, camera);
      thumbs.set(id, canvas.toDataURL('image/png'));
      e.pivot.rotation.y = rot;
    } catch (err) {
      console.warn('Probe thumbnail failed for', id, err);
    }
    setShown(prev);
    resize();
    const img = cardsEl.querySelector(`.gx-card[data-id="${id}"] img`);
    if (img && thumbs.has(id)) { img.src = thumbs.get(id); img.hidden = false; }
  }

  const currentFamily = () => families.find((f) => f.label === activeFamily) || families[0];

  function previewId() {
    if (selected) return selected;
    const fam = currentFamily(), act = getActive();
    return fam.items.some((i) => i.id === act) ? act : fam.items[0].id;
  }

  function showPreview() {
    if (!renderer) return;
    try { setShown(getEntry(previewId())); } catch (err) { console.error('Probe preview failed:', err); }
  }

  function renderTabs() {
    tabsEl.innerHTML = families.map((f) =>
      `<button type="button" role="tab" class="gx-tab" data-family="${f.label}" aria-selected="${f.label === currentFamily().label}">${f.label}</button>`).join('');
  }

  function renderCards() {
    const fam = currentFamily();
    cardsEl.innerHTML = fam.items.map((item) => {
      const s = getStats(item.id), n = getStock(item.id) + getDeployed(item.id), src = thumbs.get(item.id);
      return `<button type="button" class="gx-card${selected === item.id ? ' selected' : ''}" data-id="${item.id}">
        <span class="gx-card-name">${item.label}</span><span class="gx-card-price">${coin(s.cost)}</span>
        ${n > 0 ? `<span class="gx-tag service">OWNED ×${n}</span>` : ''}
        <img alt="" ${src ? `src="${src}"` : 'hidden'}></button>`;
    }).join('');
    for (const item of fam.items) {
      if (thumbs.has(item.id) || queued.has(item.id)) continue;
      queued.add(item.id);
      thumbQueue.push(item.id);
    }
  }

  function renderPanel() {
    root.classList.toggle('has-panel', selected != null);
    panel.hidden = selected == null;
    if (selected == null) return;
    const found = findItem(selected), s = getStats(selected);
    const bars = BARS.map((b, i) => {
      const val = b.get(s);
      return `<div class="gx-bar"><div class="gx-bar-head"><span>${b.label}</span><span>${b.fmt(val)}</span></div><div class="gx-track"><div class="gx-fill" style="width:${(clamp(val / maxes[i], 0, 1) * 100).toFixed(1)}%"></div></div></div>`;
    }).join('');
    const buy = getBuyState(selected);
    const label = buy.ok ? `Buy ${found.item.label} · ${coin(s.cost)}` : buy.reason;
    panel.innerHTML = `
      <h2 class="gx-ptitle">Probe Statistics</h2>
      <div class="gx-grid two">
        <div><span class="gx-lbl">PRICE</span><div class="gx-field">${coin(s.cost)}</div></div>
        <div><span class="gx-lbl">PROBE NAME</span><div class="gx-field">${found.item.label}</div></div>
      </div>
      <div class="gx-grid four">
        <div><span class="gx-lbl">FAMILY</span><div class="gx-field">${found.f.label}</div></div>
        <div><span class="gx-lbl">IN STOCK</span><div class="gx-field">${getStock(selected)}</div></div>
        <div><span class="gx-lbl">DEPLOYED</span><div class="gx-field">${getDeployed(selected)}</div></div>
        <div><span class="gx-lbl">REMOTE</span><div class="gx-field">${s.remote ? 'Yes' : 'No'}</div></div>
      </div>
      ${bars}
      ${found.item.note ? `<p style="margin:10px 0 0;font:500 14px/1.3 'Barlow Condensed',sans-serif;color:#b2b9be">${found.item.note}</p>` : ''}
      <div class="gx-actions"><button type="button" class="gx-buy" ${buy.ok ? '' : 'disabled'}>${label}</button><button type="button" class="gx-x" aria-label="Close stats">✕</button></div>`;
  }

  function refresh() {
    fundsVal.textContent = Math.round(getCoins()).toLocaleString('en-US');
    capVal.textContent = `${getOwned()} / ${getCapacity()}`;
    vehLbl.textContent = String(getVehicleName()).toUpperCase();
    if (!isOpen) return;
    renderTabs();
    renderCards();
    renderPanel();
  }

  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.gx-tab');
    if (!btn) return;
    activeFamily = btn.dataset.family;
    selected = null;
    refresh();
    showPreview();
  });
  cardsEl.addEventListener('click', (e) => {
    const card = e.target.closest('.gx-card');
    if (!card) return;
    selected = card.dataset.id;
    onSelect(selected);
    refresh();
    showPreview();
  });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('.gx-x')) { selected = null; refresh(); showPreview(); return; }
    if (!e.target.closest('.gx-buy') || !selected) return;
    if (getBuyState(selected).ok) onBuy(selected);
    refresh();
  });
  $('.gx-close').addEventListener('click', () => close());

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging || !shown) return;
    shown.pivot.rotation.y += (e.clientX - lastX) * 0.008;
    pitch = clamp(pitch + (e.clientY - lastY) * 0.004, 0.02, 1.0);
    lastX = e.clientX; lastY = e.clientY;
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { dragging = false; });
  root.addEventListener('wheel', (e) => {
    e.stopPropagation();
    zoom = clamp(zoom + e.deltaY * 0.001, 0.55, 1.8);
  }, { passive: true });
  root.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') { close(); return; }
    if (e.target.closest('input, textarea, select')) e.stopPropagation();
  });
  window.addEventListener('keydown', (e) => { if (isOpen && e.code === 'Escape') close(); });

  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (thumbQueue.length) renderThumb(thumbQueue.shift());
    if (!shown) return;
    if (!dragging) shown.pivot.rotation.y += dt * 0.5;
    spin(shown.obj, dt);
    frame(shown, camera.aspect, pitch, zoom);
    renderer.render(scene, camera);
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    const act = getActive(), found = findItem(act);
    activeFamily = found ? found.f.label : families[0].label;
    selected = found ? act : null;
    zoom = 1;
    root.classList.remove('hidden');
    root.classList.add('open');
    initGL();
    resize();
    refresh();
    showPreview();
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    root.classList.remove('open', 'has-panel');
    root.classList.add('hidden');
    cancelAnimationFrame(raf);
    dragging = false;
  }

  function toggle() { if (isOpen) close(); else open(); }

  return { open, close, toggle, refresh, isOpen: () => isOpen };
}