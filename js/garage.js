import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const coin = (n) => '©' + Math.round(n).toLocaleString('en-US');

const CSS = String.raw`
.gx-stage {
  --yellow: #e0b62d; --paper: #e8e5d8; --galv: #b2b9be; --amber: #ffb52e; --phos: #4dff88;
  --stencil: 'Saira Stencil One', 'Barlow Condensed', 'Arial Narrow', sans-serif;
  --bolt: radial-gradient(circle at 36% 32%, #eef1f2 0 10%, #9aa3a9 28%, #4a5258 58%, #0a0c0d 76%, transparent 80%);
  --sa-t: env(safe-area-inset-top, 0px); --sa-b: env(safe-area-inset-bottom, 0px);
  --sa-l: env(safe-area-inset-left, 0px); --sa-r: env(safe-area-inset-right, 0px);
  --dock-h: 232px; --panel-h: 270px;
  position: fixed; inset: 0; z-index: 45; display: none; color: var(--paper);
  font-family: 'Barlow', 'Segoe UI', Arial, sans-serif; user-select: none; -webkit-user-select: none;
  touch-action: manipulation; overscroll-behavior: contain; -webkit-tap-highlight-color: transparent;
  background: radial-gradient(ellipse 70% 60% at 38% 58%, #313c43 0%, #151b1f 62%, #080a0b 100%);
  &.open { display: block; }
  &::before {
    content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 48%; pointer-events: none;
    background: linear-gradient(180deg, transparent, rgba(0,0,0,.5)), repeating-linear-gradient(90deg, rgba(255,255,255,.025) 0 2px, transparent 2px 120px);
  }
  & :focus-visible { outline: 2px solid var(--yellow); outline-offset: 2px; }

  & .gx-plate {
    position: relative; border: 1px solid #050707; border-radius: 6px;
    background:
      var(--bolt) left 6px top 6px / 8px 8px no-repeat,
      var(--bolt) right 6px top 6px / 8px 8px no-repeat,
      var(--tex-paint, none) 0 0 / 256px 256px,
      linear-gradient(180deg, #38434a 0%, #232c31 50%, #181e21 100%);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.16), inset 0 -3px 6px rgba(0,0,0,.55), 0 10px 20px rgba(0,0,0,.55);
  }

  & .gx-view { position: absolute; left: 0; right: 0; top: 70px; bottom: var(--dock-h); }
  &.has-panel .gx-view { right: 440px; }
  & .gx-canvas { display: block; width: 100%; height: 100%; touch-action: none; cursor: grab; }
  & .gx-canvas:active { cursor: grabbing; }
  & .gx-hint { position: absolute; left: 50%; bottom: 6px; transform: translateX(-50%); font: 500 13px 'Barlow Condensed', sans-serif; letter-spacing: .08em; color: var(--galv); opacity: .7; pointer-events: none; white-space: nowrap; }

  & .gx-close {
    position: absolute; top: 12px; left: 50%; transform: translateX(-50%); width: 58px; height: 58px; cursor: pointer;
    border-radius: 8px; border: 1px solid #2a0b09; color: #fff; font: 700 28px/1 'Barlow Condensed', sans-serif;
    background: linear-gradient(180deg, #d63a4e, #a41f38); box-shadow: inset 0 1px 0 rgba(255,255,255,.35), 0 4px 10px rgba(0,0,0,.6);
  }
  & .gx-close:active { transform: translateX(-50%) translateY(1px); }

  & .gx-topleft { position: absolute; left: 14px; top: 14px; width: 270px; display: flex; flex-direction: column; gap: 8px; }
  & .gx-funds { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 14px; }
  & .gx-legend { font: 600 13px/1 'Barlow Condensed', sans-serif; letter-spacing: .06em; color: #c3c8c4; }
  & .gx-lcd {
    padding: 3px 10px 2px; border-radius: 3px; border: 1px solid #000; background: #0b0e0c; color: var(--amber);
    font: 600 22px/1.1 'Barlow Condensed', sans-serif; font-variant-numeric: tabular-nums; text-shadow: 0 0 7px rgba(255,181,46,.6);
    box-shadow: inset 0 2px 6px #000, 0 0 0 2px #1a2024;
  }
  & .gx-codebtn {
    display: none; min-height: 34px; padding: 0 12px; cursor: pointer; border-radius: 4px; border: 1px solid #060808; color: var(--paper);
    font: 700 13px/1 'Barlow Condensed', sans-serif; letter-spacing: .06em; background: linear-gradient(180deg, #424d54, #1e2529);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.18);
  }

  & .gx-panel { position: absolute; right: 14px; top: 76px; width: 412px; max-height: calc(100vh - 76px - 236px); overflow-y: auto; padding: 14px 16px 16px; }
  & .gx-panel[hidden] { display: none; }
  & .gx-ptitle { margin: 0 0 12px; font: 400 18px/1 var(--stencil); letter-spacing: .06em; }
  & .gx-grid { display: grid; gap: 8px 10px; margin-bottom: 12px; }
  & .gx-grid.two { grid-template-columns: 1fr 1.3fr; }
  & .gx-grid.four { grid-template-columns: repeat(4, 1fr); }
  & .gx-lbl { display: block; font: 600 12px/1 'Barlow Condensed', sans-serif; letter-spacing: .06em; color: var(--galv); margin-bottom: 4px; }
  & .gx-field { padding: 7px 9px; border-radius: 4px; background: rgba(255,255,255,.07); font: 500 14px/1.1 'Barlow Condensed', sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  & .gx-bar { margin-bottom: 9px; }
  & .gx-bar-head { display: flex; justify-content: space-between; font: 600 14px/1 'Barlow Condensed', sans-serif; letter-spacing: .04em; }
  & .gx-track { position: relative; height: 11px; margin-top: 4px; border-radius: 3px; overflow: hidden; background: #050707; border: 1px solid #000; box-shadow: inset 0 2px 4px #000; }
  & .gx-track::after { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 8px, rgba(5,7,8,.9) 8px 10px); }
  & .gx-fill { height: 100%; background: linear-gradient(90deg, #8a6a12, #e0b62d); box-shadow: 0 0 8px rgba(224,182,45,.35); }
  & .gx-actions { display: flex; gap: 10px; margin-top: 14px; }
  & .gx-buy, & .gx-x { cursor: pointer; border-radius: 6px; border: 1px solid #060808; color: #fff; font: 700 20px/1 'Barlow Condensed', sans-serif; letter-spacing: .04em; padding: 12px 10px; box-shadow: inset 0 1px 0 rgba(255,255,255,.3), 0 3px 8px rgba(0,0,0,.5); }
  & .gx-buy { flex: 1; background: linear-gradient(180deg, #43d68a, #25a064); }
  & .gx-buy.equip { background: linear-gradient(180deg, #e8c545, #b98f18); color: #17140a; }
  & .gx-buy:disabled { background: linear-gradient(180deg, #4a5359, #333a3f); color: #9aa3a9; cursor: not-allowed; }
  & .gx-x { width: 110px; background: linear-gradient(180deg, #d63a4e, #a41f38); }

  & .gx-dock { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); width: min(1500px, calc(100vw - 28px)); }
  & .gx-tabs { display: flex; align-items: flex-end; gap: 6px; padding-left: 18px; }
  & .gx-tab {
    padding: 8px 18px; cursor: pointer; text-transform: uppercase; font: 700 16px/1 'Barlow Condensed', sans-serif; letter-spacing: .08em; color: #c3c8c4;
    border: 1px solid #060808; border-bottom: 0; border-radius: 6px 6px 0 0; background: linear-gradient(180deg, #2c363c, #1a2125);
  }
  & .gx-tab[aria-selected="true"] { padding: 12px 28px; font-size: 22px; color: var(--paper); background: linear-gradient(180deg, #46535b, #232c31); box-shadow: inset 0 2px 0 var(--yellow); }
  & .gx-strip { padding: 12px; border-top-left-radius: 0; }
  & .gx-cards { display: flex; gap: 10px; overflow-x: auto; padding-bottom: 4px; scrollbar-width: thin; }
  & .gx-card {
    position: relative; flex: 0 0 250px; height: 136px; padding: 10px 12px; text-align: left; cursor: pointer; overflow: hidden; color: var(--paper);
    border: 2px solid #050707; border-radius: 8px; background: linear-gradient(180deg, #161c20, #0d1114); box-shadow: inset 0 0 0 1px rgba(255,255,255,.06);
  }
  @media (hover: hover) { & .gx-card:hover { border-color: #566168; } }
  & .gx-card.selected { border-color: var(--yellow); }
  & .gx-card-name { display: block; font: 700 19px/1 'Barlow Condensed', sans-serif; letter-spacing: .02em; }
  & .gx-card-price { display: block; margin-top: 3px; font: 600 15px/1 'Barlow Condensed', sans-serif; color: var(--phos); }
  & .gx-card img { position: absolute; right: 4px; bottom: 2px; width: 74%; height: 78%; object-fit: contain; object-position: right bottom; pointer-events: none; }
  & .gx-card.locked img { filter: grayscale(.85) brightness(.7); }
  & .gx-tag { position: absolute; top: 8px; right: 8px; padding: 2px 7px; border-radius: 2px; font: 400 11px/1.2 var(--stencil); letter-spacing: .04em; background: #2c363c; color: var(--galv); }
  & .gx-tag.service { background: var(--yellow); color: #17140a; }

  @media (max-width: 1100px) {
    &.has-panel .gx-view { right: 0; }
    & .gx-panel { width: min(412px, calc(100vw - 28px)); }
    & .gx-topleft { width: 220px; }
  }

  @media (max-width: 760px), (max-height: 560px) {
    & { --dock-h: calc(158px + var(--sa-b)); --panel-h: 270px; }
    & .gx-view { top: calc(56px + var(--sa-t)); bottom: var(--dock-h); }
    &.has-panel .gx-view { right: 0; bottom: calc(var(--dock-h) + var(--panel-h)); }
    & .gx-hint { display: none; }

    & .gx-close { top: calc(8px + var(--sa-t)); right: calc(8px + var(--sa-r)); left: auto; transform: none; width: 44px; height: 44px; font-size: 22px; }
    & .gx-close:active { transform: translateY(1px); }

    & .gx-topleft { left: calc(8px + var(--sa-l)); top: calc(8px + var(--sa-t)); width: min(250px, calc(100vw - 76px)); gap: 6px; }
    & .gx-funds { padding: 5px 8px 5px 12px; }
    & .gx-lcd { font-size: 18px; padding: 2px 8px 1px; }
    & .gx-codebtn { display: block; }
    & .gx-redeem { display: none; }
    &.show-code .gx-redeem { display: block; }
    & .gx-redeem #codeRedeemBox { margin: 0 !important; padding: 6px !important; }
    & .gx-redeem #codeRedeemInput { font-size: 16px !important; }
    & .gx-redeem #codeRedeemFeedback { margin: 4px 0 0 !important; }

    & .gx-panel { left: 8px; right: 8px; top: auto; bottom: calc(var(--dock-h) + 6px); width: auto; height: calc(var(--panel-h) - 12px); max-height: none; padding: 10px 12px 12px; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
    & .gx-ptitle { font-size: 14px; margin-bottom: 8px; }
    & .gx-grid { gap: 6px 8px; margin-bottom: 8px; }
    & .gx-grid.two { grid-template-columns: 1fr 1fr; }
    & .gx-lbl { font-size: 10px; margin-bottom: 2px; }
    & .gx-field { padding: 5px 6px; font-size: 12px; }
    & .gx-bars { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
    & .gx-bar { margin-bottom: 6px; }
    & .gx-bar-head { font-size: 12px; }
    & .gx-track { height: 8px; margin-top: 3px; }
    & .gx-actions { position: sticky; bottom: -12px; margin: 6px -12px -12px; padding: 8px 12px 12px; gap: 8px; background: linear-gradient(180deg, rgba(24,30,33,0), #181e21 28%); }
    & .gx-buy, & .gx-x { min-height: 46px; padding: 10px 8px; font-size: 17px; }
    & .gx-x { width: 64px; }

    & .gx-dock { left: calc(6px + var(--sa-l)); right: calc(6px + var(--sa-r)); bottom: calc(6px + var(--sa-b)); width: auto; transform: none; }
    & .gx-tabs { gap: 4px; padding-left: 6px; overflow-x: auto; scrollbar-width: none; }
    & .gx-tabs::-webkit-scrollbar { display: none; }
    & .gx-tab { flex: none; padding: 7px 12px; font-size: 13px; }
    & .gx-tab[aria-selected="true"] { padding: 9px 16px; font-size: 15px; }
    & .gx-strip { padding: 8px; }
    & .gx-cards { gap: 8px; padding-bottom: 4px; scroll-snap-type: x proximity; overscroll-behavior-x: contain; -webkit-overflow-scrolling: touch; }
    & .gx-card { flex: 0 0 150px; height: 88px; padding: 7px 9px; border-width: 2px; scroll-snap-align: start; }
    & .gx-card-name { font-size: 15px; }
    & .gx-card-price { font-size: 13px; margin-top: 2px; }
    & .gx-card img { width: 82%; height: 70%; }
    & .gx-tag { top: 5px; right: 5px; padding: 1px 5px; font-size: 9px; }
  }

  @media (max-width: 760px) and (max-height: 700px) {
    & { --panel-h: 236px; }
  }

  @media (max-height: 560px) and (orientation: landscape) {
    & { --dock-h: calc(126px + var(--sa-b)); }
    & .gx-view { top: 6px; }
    &.has-panel .gx-view { right: calc(280px + var(--sa-r)); bottom: var(--dock-h); }
    &.has-panel .gx-dock { right: calc(288px + var(--sa-r)); }
    & .gx-panel { left: auto; right: calc(8px + var(--sa-r)); top: calc(60px + var(--sa-t)); bottom: calc(6px + var(--sa-b)); width: 272px; height: auto; }
    & .gx-bars { grid-template-columns: 1fr; }
    & .gx-tab { padding: 6px 11px; }
    & .gx-tab[aria-selected="true"] { padding: 8px 14px; }
    & .gx-card { flex-basis: 128px; height: 66px; }
    & .gx-card img { height: 64%; }
    & .gx-card-name { font-size: 14px; }
  }
}
`;

const STATS = [
  { label: 'Speed', get: (t) => t.speed, fmt: (v) => v },
  { label: 'Acceleration', get: (t) => t.acceleration, fmt: (v) => v },
  { label: 'Wind Resistance', get: (t) => t.resistance, fmt: (v) => v },
  { label: 'Health', get: (t) => t.maxHealth || 100, fmt: (v) => v },
  { label: 'Fuel Capacity', get: (t) => t.fuelCapacity, fmt: (v) => v },
  { label: 'Fuel Economy', get: (t) => 100 / t.fuelConsumption, fmt: (v) => Math.round(v) },
  { label: 'Radar Range', get: (t) => t.radarRange, fmt: (v) => v + 'm' }
];
export function ensureGxStyle() {
  if (document.getElementById('garageStageStyle')) return;
  const style = document.createElement('style');
  style.id = 'garageStageStyle';
  style.textContent = CSS;
  document.head.appendChild(style);
}
export function createGarage(cfg) {
  const { tiers, families, getCoins, getCurrentTier, isUnlocked, onEquip, onPurchase, buildPreview } = cfg;
  const hasDev = cfg.hasDevAccess || (() => false);
  const coarse = !!window.matchMedia?.('(pointer: coarse)').matches;
  const MAX_DPR = coarse ? 1.5 : 2;
  const THUMB_W = coarse ? 240 : 360, THUMB_H = Math.round(THUMB_W / 1.8);
  const MIN_FRAME_MS = coarse ? 28 : 0;

  ensureGxStyle();

  const root = document.createElement('div');
  root.id = 'garageStage';
  root.className = 'gx-stage';
  root.dataset.hudKeep = '';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Garage');
  root.innerHTML = `
    <div class="gx-view"><canvas class="gx-canvas"></canvas><div class="gx-hint">DRAG TO ROTATE · SCROLL TO ZOOM</div></div>
    <button type="button" class="gx-close" aria-label="Close garage">✕</button>
    <div class="gx-topleft">
      <div class="gx-plate gx-funds"><span class="gx-legend">FUNDS</span><span class="gx-lcd gx-funds-val">0</span><button type="button" class="gx-codebtn" aria-label="Enter a code">CODE</button></div>
      <div class="gx-redeem"></div>
    </div>
    <aside class="gx-plate gx-panel" hidden></aside>
    <div class="gx-dock">
      <div class="gx-tabs" role="tablist"></div>
      <div class="gx-plate gx-strip"><div class="gx-cards"></div></div>
    </div>`;
  document.body.appendChild(root);

  const $ = (s) => root.querySelector(s);
  const view = $('.gx-view'), canvas = $('.gx-canvas'), tabsEl = $('.gx-tabs'), cardsEl = $('.gx-cards');
  const panel = $('.gx-panel'), fundsVal = $('.gx-funds-val');

  const visibleFamilies = () => families
    .map((f) => ({ ...f, vehicles: f.vehicles.filter((v) => (!v.dev || hasDev()) && tiers[v.tier]) }))
    .filter((f) => f.vehicles.length);
  const findVehicle = (tier) => {
    for (const f of families) for (const v of f.vehicles) if (v.tier === tier) return { f, v };
    return null;
  };
  const maxes = STATS.map((s) => Math.max(1e-6, ...families.flatMap((f) => f.vehicles.filter((v) => tiers[v.tier]).map((v) => s.get(tiers[v.tier])))));

  let isOpen = false, activeFamily = null, selected = null;
  let renderer = null, scene = null, camera = null, resizeObserver = null;
  let raf = 0, last = 0, shown = null, dragging = false, lastX = 0, lastY = 0, pitch = 0.2, zoom = 1, pinchDist = 0;
  const pointers = new Map();
  const cache = new Map(), thumbs = new Map(), thumbQueue = [], queued = new Set();
  let platMat = null, ringMat = null;

  function initGL() {
    if (renderer) return;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, alpha: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setClearColor(0x000000, 0);
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 600);
    scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x3a3f45, 1.3));
    const key = new THREE.DirectionalLight(0xfff0d8, 3.2);
    key.position.set(8, 12, 10);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x6ca9ff, 1.6);
    rim.position.set(-10, 6, -9);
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function getEntry(tier) {
    let e = cache.get(tier);
    if (e) return e;
    const obj = buildPreview(tier);
    const pivot = new THREE.Group();
    pivot.add(obj);
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -box.min.y, -c.z);
    const R = Math.max(size.x, size.z) * 0.68;
    const seg = coarse ? 36 : 56;
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 1.04, 0.14, seg), platMat);
    plat.position.y = -0.07;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.985, 0.04, 8, coarse ? 48 : 72), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.005;
    pivot.add(plat, ring);
    pivot.rotation.y = Math.PI + 0.6;
    e = { pivot, height: size.y, radius: Math.max(Math.hypot(size.x, size.z) / 2, size.y / 2) * 1.05 };
    cache.set(tier, e);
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
    camera.lookAt(0, e.height * 0.45, 0);
  }

  function renderThumb(tier) {
    const prev = shown;
    try {
      const e = getEntry(tier), rot = e.pivot.rotation.y;
      setShown(e);
      e.pivot.rotation.y = Math.PI + 0.6;
      renderer.setPixelRatio(1);
      renderer.setSize(THUMB_W, THUMB_H, false);
      frame(e, THUMB_W / THUMB_H, 0.2, 1);
      renderer.render(scene, camera);
      thumbs.set(tier, canvas.toDataURL('image/png'));
      e.pivot.rotation.y = rot;
    } catch (err) {
      console.warn('Garage thumbnail failed for tier', tier, err);
    }
    setShown(prev);
    resize();
    const img = cardsEl.querySelector(`.gx-card[data-tier="${tier}"] img`);
    if (img && thumbs.has(tier)) { img.src = thumbs.get(tier); img.hidden = false; }
  }

  function queueThumbs(family) {
    for (const v of family.vehicles) {
      if (thumbs.has(v.tier) || queued.has(v.tier)) continue;
      queued.add(v.tier);
      thumbQueue.push(v.tier);
    }
  }

  function currentFamily() {
    const list = visibleFamilies();
    return list.find((f) => f.label === activeFamily) || list[0];
  }

  function previewTier() {
    if (selected != null) return selected;
    const fam = currentFamily();
    const cur = getCurrentTier();
    return fam.vehicles.some((v) => v.tier === cur) ? cur : fam.vehicles[0].tier;
  }

  function showPreview() {
    if (!renderer) return;
    try { setShown(getEntry(previewTier())); } catch (err) { console.error('Garage preview failed:', err); }
  }

  function renderTabs() {
    const list = visibleFamilies();
    tabsEl.innerHTML = list.map((f) =>
      `<button type="button" role="tab" class="gx-tab" data-family="${f.label}" aria-selected="${f.label === currentFamily().label}">${f.label}</button>`).join('');
    tabsEl.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  function renderCards() {
    const fam = currentFamily();
    const cur = getCurrentTier();
    const keepScroll = cardsEl.scrollLeft;
    cardsEl.innerHTML = fam.vehicles.map((v) => {
      const t = tiers[v.tier], unlocked = isUnlocked(v.tier), equipped = cur === v.tier;
      const tag = equipped ? '<span class="gx-tag service">IN SERVICE</span>' : unlocked ? '<span class="gx-tag">OWNED</span>' : '';
      const src = thumbs.get(v.tier);
      return `<button type="button" class="gx-card${selected === v.tier ? ' selected' : ''}${unlocked ? '' : ' locked'}" data-tier="${v.tier}">
        <span class="gx-card-name">${v.label}</span><span class="gx-card-price">${unlocked ? 'Owned' : coin(t.cost)}</span>${tag}
        <img alt="" ${src ? `src="${src}"` : 'hidden'}></button>`;
    }).join('');
    cardsEl.scrollLeft = keepScroll;
    queueThumbs(fam);
  }

  function renderPanel() {
    const t = selected;
    root.classList.toggle('has-panel', t != null);
    panel.hidden = t == null;
    if (t == null) return;
    const tier = tiers[t], found = findVehicle(t);
    const unlocked = isUnlocked(t), equipped = getCurrentTier() === t, coins = getCoins();
    const bars = STATS.map((s, i) => {
      const val = s.get(tier);
      return `<div class="gx-bar"><div class="gx-bar-head"><span>${s.label}</span><span>${s.fmt(val)}</span></div><div class="gx-track"><div class="gx-fill" style="width:${(clamp(val / maxes[i], 0, 1) * 100).toFixed(1)}%"></div></div></div>`;
    }).join('');
    let label, disabled = false, cls = 'gx-buy';
    if (equipped) { label = 'In service'; disabled = true; }
    else if (unlocked) { label = `Equip ${found.v.label}`; cls += ' equip'; }
    else if (coins >= tier.cost) label = `Purchase ${found.v.label}`;
    else { label = `Need ${coin(tier.cost - coins)} more`; disabled = true; }
    const keepScroll = panel.scrollTop;
    panel.innerHTML = `
      <h2 class="gx-ptitle">Vehicle Statistics</h2>
      <div class="gx-grid two">
        <div><span class="gx-lbl">PRICE</span><div class="gx-field">${unlocked ? 'Owned' : coin(tier.cost)}</div></div>
        <div><span class="gx-lbl">VEHICLE NAME</span><div class="gx-field">${found.v.label}</div></div>
      </div>
      <div class="gx-grid four">
        <div><span class="gx-lbl">FAMILY</span><div class="gx-field">${found.f.label}</div></div>
        <div><span class="gx-lbl">DEPLOYABLE</span><div class="gx-field">${found.v.deploy ? 'Yes' : 'No'}</div></div>
        <div><span class="gx-lbl">PROBES</span><div class="gx-field">${tier.probeCapacity}</div></div>
        <div><span class="gx-lbl">WEIGHT</span><div class="gx-field">${tier.weight}</div></div>
      </div>
      <div class="gx-bars">${bars}</div>
      <div class="gx-actions"><button type="button" class="${cls}" ${disabled ? 'disabled' : ''}>${label}</button><button type="button" class="gx-x" aria-label="Close stats">✕</button></div>`;
    panel.scrollTop = keepScroll;
  }

  function refresh() {
    fundsVal.textContent = Math.round(getCoins()).toLocaleString('en-US');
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
    selected = Number(card.dataset.tier);
    refresh();
    showPreview();
  });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('.gx-x')) { selected = null; refresh(); showPreview(); return; }
    if (!e.target.closest('.gx-buy') || selected == null) return;
    if (isUnlocked(selected)) { if (getCurrentTier() !== selected) onEquip(selected); }
    else onPurchase(selected);
    refresh();
  });
  $('.gx-close').addEventListener('click', () => close());
  $('.gx-codebtn').addEventListener('click', () => {
    const on = root.classList.toggle('show-code');
    if (on) root.querySelector('#codeRedeemInput')?.focus();
  });

  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    dragging = pointers.size === 1;
    lastX = e.clientX; lastY = e.clientY;
    pinchDist = pointers.size === 2 ? spread() : 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 2) {
      const d = spread();
      if (pinchDist > 0 && d > 0) zoom = clamp(zoom * pinchDist / d, 0.55, 1.8);
      pinchDist = d;
      return;
    }
    if (!dragging || !shown) return;
    shown.pivot.rotation.y += (e.clientX - lastX) * 0.008;
    pitch = clamp(pitch + (e.clientY - lastY) * 0.004, 0.02, 1.0);
    lastX = e.clientX; lastY = e.clientY;
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    pinchDist = 0;
    dragging = pointers.size === 1;
    if (dragging) {
      const p = pointers.values().next().value;
      lastX = p.x; lastY = p.y;
    }
  };
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, endPointer);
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
    if (now - last < MIN_FRAME_MS) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (thumbQueue.length) renderThumb(thumbQueue.shift());
    if (!shown) return;
    if (!dragging && pointers.size === 0) shown.pivot.rotation.y += dt * 0.45;
    frame(shown, camera.aspect, pitch, zoom);
    renderer.render(scene, camera);
  }

  function open() {
    if (isOpen) return;
    const list = visibleFamilies();
    if (!list.length) return;
    isOpen = true;
    const cur = getCurrentTier(), found = findVehicle(cur);
    const inList = found && list.some((f) => f.label === found.f.label);
    activeFamily = inList ? found.f.label : list[0].label;
    selected = inList ? cur : null;
    zoom = 1;
    root.classList.add('open');
    initGL();
    resize();
    refresh();
    showPreview();
    last = performance.now();
    raf = requestAnimationFrame(loop);
    cfg.onOpen?.();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    root.classList.remove('open', 'has-panel', 'show-code');
    cancelAnimationFrame(raf);
    dragging = false;
    pointers.clear();
    pinchDist = 0;
    cfg.onClose?.();
  }

  function toggle() { if (isOpen) close(); else open(); }

  // The garage draws with its own WebGL renderer (a second GL context). Creating it, compiling its shaders and
  // uploading the first model all used to happen on the first click on GARAGE, which froze the game for a moment.
  // Call this once while the loading screen is still up: it builds the renderer, builds the equipped vehicle's
  // preview, compiles its shaders and draws it once off screen. Opening the garage later just reuses all of that.
  async function prewarm() {
    if (renderer || isOpen) return;
    try {
      initGL();
      const e = getEntry(getCurrentTier());
      setShown(e);
      renderer.setPixelRatio(1);
      renderer.setSize(THUMB_W, THUMB_H, false);
      frame(e, THUMB_W / THUMB_H, 0.2, 1);
      scene.updateMatrixWorld(true);
      await renderer.compileAsync(scene, camera);
      renderer.render(scene, camera);          // uploads geometry and textures
      setShown(null);                          // open() picks the preview to show
    } catch (err) {
      console.warn('Garage prewarm skipped:', err);
    }
  }

  return { open, close, toggle, refresh, prewarm, isOpen: () => isOpen, redeemSlot: $('.gx-redeem') };
}