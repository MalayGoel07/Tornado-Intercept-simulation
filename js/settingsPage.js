// Full-screen settings page: category list on the left, rows with arrow selectors in the middle, a description panel
// on the right. Everything here is local to this device: the page only calls the `actions` it is given, it never
// touches the network, so changing a setting can never affect other players or shared game state.
//
// Keyboard: Up/Down pick a row, Left/Right change it, Enter activates, Q/E switch category, Esc closes.

const CSS = String.raw`
.st-stage {
  --acc: #d9b81f; --row: #1c1c1b; --row-h: #272726; --ink: #d8d8d3; --dim: #8d8d88; --bar: #4a4a47;
  --sa-t: env(safe-area-inset-top, 0px); --sa-b: env(safe-area-inset-bottom, 0px);
  --sa-l: env(safe-area-inset-left, 0px); --sa-r: env(safe-area-inset-right, 0px);
  position: fixed; inset: 0; z-index: 45; display: none; flex-direction: column; color: var(--ink); outline: none;
  font: 500 17px/1.2 'Barlow Condensed', 'Barlow', 'Arial Narrow', Arial, sans-serif; letter-spacing: .04em;
  user-select: none; -webkit-user-select: none; touch-action: manipulation; overscroll-behavior: contain; -webkit-tap-highlight-color: transparent;
  background: radial-gradient(ellipse 80% 70% at 50% 42%, rgba(46,46,44,.5), rgba(4,4,4,.92) 80%), rgba(8,8,8,.6);
  -webkit-backdrop-filter: grayscale(1) blur(10px) brightness(.55); backdrop-filter: grayscale(1) blur(10px) brightness(.55);
}
.st-stage.open { display: flex; }
.st-stage button { font: inherit; letter-spacing: inherit; color: inherit; }
.st-stage :focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }

.st-head { display: flex; align-items: flex-end; gap: 26px; min-height: 92px; padding: calc(16px + var(--sa-t)) calc(34px + var(--sa-r)) 0 calc(34px + var(--sa-l)); }
.st-brand { display: flex; align-items: center; gap: 14px; padding-bottom: 12px; }
.st-logo { flex: none; width: 42px; height: 42px; display: grid; place-items: center; background: #ecece7; color: #111; font-weight: 800; font-size: 24px; clip-path: polygon(0 0, 100% 0, 100% 78%, 78% 100%, 0 100%); }
.st-title { margin: 0; font-weight: 800; font-size: 34px; line-height: 1; letter-spacing: .16em; color: #f3f3ee; }
.st-sub { margin-top: 4px; font-size: 13px; letter-spacing: .12em; color: var(--dim); }
.st-tabs { display: flex; align-items: flex-end; gap: 10px; margin-left: 28px; }
.st-key { flex: none; width: 28px; height: 28px; margin-bottom: 8px; display: grid; place-items: center; cursor: pointer; border: 0; border-radius: 3px; background: #e7e7e1; color: #111; font-weight: 800; font-size: 15px; }
.st-key:hover { background: #fff; }
.st-tab { min-width: 170px; padding: 10px 20px 14px; border: 2px solid #dcdcd6; border-bottom: 0; color: #f3f3ee; font-weight: 700; letter-spacing: .14em; text-align: center;
  background: repeating-linear-gradient(135deg, rgba(255,255,255,.22) 0 3px, transparent 3px 8px) left bottom / 100% 9px no-repeat; }
.st-x { margin: 0 0 14px auto; flex: none; width: 44px; height: 44px; cursor: pointer; border: 1px solid #333; border-radius: 4px; background: #181817; font-size: 20px; }
.st-x:hover { background: #2a2a28; }

.st-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(190px, 260px) minmax(0, 1fr) minmax(210px, 300px); gap: 26px; padding: 22px calc(34px + var(--sa-r)) 14px calc(34px + var(--sa-l)); }
.st-cats { display: flex; flex-direction: column; gap: 7px; overflow-y: auto; }
.st-cat { flex: none; height: 40px; padding: 0 16px; text-align: left; cursor: pointer; border: 0; border-left: 4px solid transparent; background: var(--row); font-weight: 600; letter-spacing: .1em; }
.st-cat:hover { background: var(--row-h); }
.st-cat[aria-selected="true"] { background: var(--acc); color: #16130a; border-left-color: #fff3b0; font-weight: 700; }

.st-list { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; padding-right: 12px; scrollbar-width: thin; scrollbar-color: var(--acc) transparent; }
.st-list::-webkit-scrollbar { width: 5px; }
.st-list::-webkit-scrollbar-thumb { background: var(--acc); }
.st-row { flex: none; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 46%); align-items: center; gap: 10px; min-height: 42px; padding: 0 12px 0 14px; background: var(--row); border-left: 3px solid transparent; }
.st-row.sel { background: var(--row-h); border-left-color: var(--acc); }
.st-name { font-weight: 600; font-size: 17px; letter-spacing: .05em; color: #dcdcd7; }
.st-ctl { display: flex; align-items: center; justify-content: center; gap: 6px; min-width: 0; }
.st-arr { flex: none; width: 30px; height: 30px; display: grid; place-items: center; cursor: pointer; border: 0; background: transparent; font-size: 14px; color: #ecece7; }
.st-arr:hover:not(:disabled) { color: var(--acc); }
.st-arr:disabled { opacity: .22; cursor: default; }
.st-mid { flex: 1; min-width: 0; text-align: center; padding: 3px 0 2px; }
.st-val { display: block; font-weight: 700; font-size: 16px; letter-spacing: .1em; color: #f4f4ef; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-bars { display: flex; gap: 3px; margin-top: 3px; }
.st-bars i { flex: 1; height: 4px; background: var(--bar); cursor: pointer; }
.st-bars i.on { background: #f4f4ef; }
.st-bars i:hover { background: var(--acc); }
.st-sl { gap: 14px; }
.st-sl input[type=range] { flex: 1; min-width: 0; height: 16px; margin: 0; padding: 0; cursor: pointer; -webkit-appearance: none; appearance: none; background: transparent; --p: 50%; }
.st-sl input[type=range]::-webkit-slider-runnable-track { height: 12px; background: linear-gradient(90deg, #f4f4ef var(--p), #3c3c3a var(--p)); }
.st-sl input[type=range]::-moz-range-track { height: 12px; background: linear-gradient(90deg, #f4f4ef var(--p), #3c3c3a var(--p)); }
.st-sl input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 4px; height: 20px; margin-top: -4px; background: var(--acc); border: 0; border-radius: 0; }
.st-sl input[type=range]::-moz-range-thumb { width: 4px; height: 20px; background: var(--acc); border: 0; border-radius: 0; }
.st-num { flex: none; min-width: 62px; text-align: right; font-weight: 700; letter-spacing: .06em; color: #f4f4ef; font-variant-numeric: tabular-nums; }
.st-act { min-width: 180px; height: 32px; padding: 0 18px; cursor: pointer; border: 1px solid #3a3a37; background: #2b2b29; font-weight: 700; letter-spacing: .14em; }
.st-act:hover { background: #3a3a37; border-color: var(--acc); }
.st-act.danger { background: #6d1b1b; border-color: #a52d2d; color: #fff; }
.st-act.danger:hover { background: #8d2323; }

.st-desc { padding-top: 6px; overflow-y: auto; }
.st-desc h2 { margin: 0 0 10px; font-weight: 700; font-size: 25px; line-height: 1.1; letter-spacing: .03em; color: #f3f3ee; }
.st-desc p { margin: 0 0 10px; font: 500 16px/1.35 'Barlow', 'Segoe UI', Arial, sans-serif; letter-spacing: 0; color: #bdbdb7; }
.st-desc .st-tag { display: inline-block; margin-top: 4px; padding: 2px 8px; font-weight: 700; font-size: 13px; letter-spacing: .12em; background: #2c2c2a; color: var(--acc); }

.st-busy { position: absolute; left: 50%; bottom: calc(9px + var(--sa-b)); transform: translateX(-50%); z-index: 2; display: none; align-items: center; gap: 12px;
  padding: 8px 20px 7px 16px; background: rgba(5,5,5,.94); border: 1px solid #3a3a37; border-left: 4px solid var(--acc); pointer-events: none;
  font-weight: 700; font-size: 15px; letter-spacing: .16em; color: #f3f3ee; white-space: nowrap; }
.st-busy.on { display: flex; }
.st-spin { flex: none; width: 18px; height: 18px; border: 3px solid #4a4a47; border-top-color: var(--acc); border-radius: 50%; animation: st-spin .8s linear infinite; }
@keyframes st-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .st-spin { animation-duration: 2.4s; } }
.st-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 56px; padding: 0 calc(34px + var(--sa-r)) var(--sa-b) calc(34px + var(--sa-l)); background: #050505; border-top: 1px solid #1b1b1a; }
.st-hint { display: flex; align-items: center; gap: 22px; font-weight: 700; letter-spacing: .14em; }
.st-hint span { display: inline-flex; align-items: center; gap: 10px; }
.st-kbd { padding: 3px 9px 2px; background: #e7e7e1; color: #111; border-radius: 3px; font-weight: 800; letter-spacing: .06em; }

@media (max-width: 900px) {
  .st-head { min-height: 64px; gap: 14px; padding-left: calc(14px + var(--sa-l)); padding-right: calc(14px + var(--sa-r)); }
  .st-title { font-size: 24px; } .st-logo { width: 32px; height: 32px; font-size: 18px; }
  .st-tabs, .st-sub { display: none; }
  .st-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; gap: 10px; padding: 10px calc(14px + var(--sa-r)) 8px calc(14px + var(--sa-l)); }
  .st-cats { flex-direction: row; overflow-x: auto; overflow-y: hidden; padding-bottom: 2px; }
  .st-cat { padding: 0 14px; }
  .st-desc { max-height: 22vh; padding-top: 0; }
  .st-desc h2 { font-size: 18px; margin-bottom: 4px; } .st-desc p { font-size: 14px; margin-bottom: 4px; }
  .st-row { grid-template-columns: minmax(0, 1fr) minmax(0, 52%); min-height: 46px; }
  .st-hint .st-keys { display: none; }
  .st-busy { bottom: calc(54px + var(--sa-b)); }
  .st-foot { min-height: 44px; padding-left: calc(14px + var(--sa-l)); padding-right: calc(14px + var(--sa-r)); }
}
@media (max-height: 520px) { .st-head { min-height: 52px; } .st-desc { display: none; } }
`;

function ensureStyle() {
  if (document.getElementById('st-style')) return;
  const el = document.createElement('style');
  el.id = 'st-style';
  el.textContent = CSS;
  document.head.appendChild(el);
}

const ONOFF = [[false, 'OFF'], [true, 'ON']];
const choice = (id, label, desc, opts, get, set, extra = {}) => ({ k: 'choice', id, label, desc, opts, get, set, ...extra });
const toggle = (id, label, desc, get, set, extra = {}) => choice(id, label, desc, ONOFF, (s) => !!get(s), set, extra);
const slider = (id, label, desc, min, max, step, fmt, get, set, extra = {}) => ({ k: 'slider', id, label, desc, min, max, step, fmt, get, set, ...extra });
const action = (id, label, desc, btn, run, danger = false) => ({ k: 'action', id, label, desc, btn, run, danger });
const times = (v) => `${Number(v).toFixed(2).replace(/0$/, '').replace(/\.$/, '')}\u00d7`;

const CATEGORIES = [
  { id: 'graphics', label: 'GRAPHICS', rows: [
    choice('quality', 'Graphics quality', 'Overall preset: resolution cap, shadow quality, model detail, anti-aliasing and glow. Your own choices below override parts of it.',
      [['low', 'LOW'], ['mid', 'MID'], ['high', 'HIGH'], ['ultra', 'ULTRA']], (s) => s.quality, (a, v) => a.setQuality(v)),
    choice('detail', 'Detail level', 'Model and prop detail. Auto follows the graphics quality.',
      [['auto', 'AUTO'], [0, 'LOW'], [1, 'MEDIUM'], [2, 'HIGH'], [3, 'ULTRA']], (s) => s.detail, (a, v) => a.setDetail(v)),
    slider('renderDistance', 'Render distance', 'How far buildings, farms and terrain details are drawn. Lower values give a large frame-rate gain.',
      0.5, 2, 0.1, times, (s) => s.renderDistance, (a, v) => a.setRenderDistance(v)),
    toggle('shadows', 'Shadows', 'Real-time sun shadows. One of the most expensive effects: turning it off helps weaker GPUs a lot.', (s) => s.shadows, (a, v) => a.setShadows(v)),
    toggle('bloom', 'Bloom', 'Glow around bright lights, lightning and the sun.', (s) => s.bloom, (a, v) => a.setBloom(v)),
    choice('msaa', 'Anti-aliasing', 'Smooths jagged edges. Auto follows the graphics quality. OFF uses the cheap FXAA filter instead of multisampling.',
      [['auto', 'AUTO'], [0, 'OFF'], [2, '2\u00d7'], [4, '4\u00d7'], [8, '8\u00d7']], (s) => s.msaa, (a, v) => a.setMsaa(v)),
    choice('film', 'Film grain', 'A subtle noise layer over the picture. Auto follows the graphics quality.',
      [['auto', 'AUTO'], ['on', 'ON'], ['off', 'OFF']], (s) => s.film, (a, v) => a.setFilm(v)),
  ] },
  { id: 'performance', label: 'PERFORMANCE', rows: [
    choice('frameCap', 'Frame rate limit', 'Stops the game rendering faster than your screen needs, which keeps a laptop cooler and steadier. For the smoothest result pick a value that divides your screen refresh rate evenly (60 on a 120 Hz screen, 72 on a 144 Hz screen).',
      [[0, 'UNLIMITED'], [90, '90'], [72, '72'], [60, '60'], [30, '30']], (s) => s.frameCap, (a, v) => a.setFrameCap(v), { hide: (s) => s.mobile }),
    choice('mirror', 'Rear-view mirror', 'First-person only. The mirror draws the whole world a second time. LOW refreshes it every third frame, OFF shows dark glass. Big GPU and CPU saving.',
      [['off', 'OFF'], ['low', 'LOW'], ['auto', 'AUTO']], (s) => s.mirror, (a, v) => a.setMirror(v)),
    choice('vehicleFx', 'Vehicle effects', 'Tyre trails, water spray, smoke, wheel dust and flattened grass tracks. Visual only, it never changes how the vehicle drives.',
      [['off', 'OFF'], ['low', 'LOW'], ['high', 'HIGH']], (s) => s.vehicleFx, (a, v) => a.setVehicleFx(v)),
    choice('radarRate', 'Storm radar refresh', 'How often the radar and minimap weather are recomputed while the full radar is closed. The open radar always runs at full speed.',
      [[10, '10 HZ'], [15, '15 HZ'], [30, '30 HZ']], (s) => s.radarRate, (a, v) => a.setRadarRate(v)),
    choice('hudRate', 'HUD refresh', 'How often the on-screen gauges and the minimap redraw.',
      [[15, '15 HZ'], [30, '30 HZ']], (s) => s.hudRate, (a, v) => a.setHudRate(v)),
  ] },
  { id: 'effects', label: 'WORLD & EFFECTS', rows: [
    toggle('rainDrops', 'Windscreen rain drops', 'Animated drops running down the glass.', (s) => s.rainDrops, (a, v) => a.setRainDrops(v)),
    toggle('vegetation', 'Vegetation', 'Grass, flowers and bushes. Trees are not affected.', (s) => s.vegetation, (a, v) => a.setVegetation(v)),
    toggle('debris', 'Debris', 'House, farm and windmill destruction, flying debris, stones, pebbles and boulders. Poles and trees are not affected.', (s) => s.debris, (a, v) => a.setDebris(v)),
    toggle('windDust', 'Wind dust overlay', 'The dust and haze that fills the screen near a tornado. Uses a blur layer that is costly on some machines.', (s) => s.windDust, (a, v) => a.setWindDust(v)),
  ] },
  { id: 'audio', label: 'AUDIO', rows: [
    ['master', 'Master volume'], ['vehicle', 'Vehicle volume'], ['tornado', 'Tornado & alert volume'], ['ambient', 'Ambient volume (rain)'],
  ].map(([k, l]) => slider('vol:' + k, l, `Loudness of ${l.toLowerCase().replace(' volume', '').replace(/ \(.*\)/, '')} sounds.`, 0, 100, 1, (v) => `${Math.round(v)}%`,
    (s) => Math.round((s.volumes[k] ?? 1) * 100), (a, v) => a.setVolume(k, v / 100))) },
  { id: 'controls', label: 'CONTROLS', rows: [
    slider('sensitivity', 'Mouse sensitivity', 'How fast the camera turns with the mouse or touch drag.', 0.25, 3, 0.05, times, (s) => s.sensitivity, (a, v) => a.setSensitivity(v)),
  ] },
  { id: 'account', label: 'ACCOUNT', rows: [
    action('logout', 'Log out', 'Saves your progress and returns you to the login page.', 'LOG OUT', (a) => a.logout()),
    action('delete', 'Delete account', 'Permanently removes your account and saved game data. This cannot be undone.', 'DELETE ACCOUNT', (a) => a.deleteAccount(), true),
  ] },
];

export function createSettingsPage({ getState, actions, onOpen = () => {}, onClose = () => {} }) {
  ensureStyle();

  const root = document.createElement('div');
  root.id = 'settingsStage';
  root.className = 'st-stage';
  root.tabIndex = -1;
  root.dataset.hudKeep = '';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Settings');
  root.innerHTML = `
    <header class="st-head">
      <div class="st-brand"><div class="st-logo" aria-hidden="true">\u2699</div><div><h1 class="st-title">SETTINGS</h1><div class="st-sub">THESE SETTINGS APPLY TO THIS DEVICE ONLY</div></div></div>
      <div class="st-tabs"><button type="button" class="st-key" data-cat-step="-1" aria-label="Previous category">Q</button><div class="st-tab" data-tab></div><button type="button" class="st-key" data-cat-step="1" aria-label="Next category">E</button></div>
      <button type="button" class="st-x" aria-label="Close settings">\u2715</button>
    </header>
    <div class="st-body">
      <nav class="st-cats" role="tablist" aria-label="Settings categories"></nav>
      <div class="st-list" role="list"></div>
      <aside class="st-desc" aria-live="polite"><h2></h2><p></p></aside>
    </div>
    <footer class="st-foot">
      <div class="st-hint"><span><b class="st-kbd">Esc</b> CLOSE</span></div>
      <div class="st-hint"><span class="st-keys"><b class="st-kbd">Q</b><b class="st-kbd">E</b> CATEGORY</span><span><b class="st-kbd">\u25c0 \u25b6</b> CHANGE</span></div>
    </footer>
    <div class="st-busy" role="status" aria-live="polite"><span class="st-spin" aria-hidden="true"></span><span>APPLYING SETTINGS\u2026</span></div>`;
  document.body.appendChild(root);

  const catsEl = root.querySelector('.st-cats'), listEl = root.querySelector('.st-list'), tabEl = root.querySelector('[data-tab]');
  const descTitle = root.querySelector('.st-desc h2'), descText = root.querySelector('.st-desc p');
  catsEl.innerHTML = CATEGORIES.map((c, i) => `<button type="button" class="st-cat" role="tab" data-cat="${i}" aria-selected="false">${c.label}</button>`).join('');

  const busyEl = root.querySelector('.st-busy');
  // Settings whose change does real work (shadow map, render targets, mesh swaps, shader programs). They get the
  // "applying" indicator; cheap ones (sliders, rates, volumes) apply instantly and never flash it.
  const HEAVY = new Set(['quality', 'detail', 'shadows', 'msaa', 'vegetation', 'debris']);
  const MIN_BUSY_MS = 500;                       // never flash the indicator for a blink
  let busyCount = 0, busyShownAt = 0, busyHideTimer = 0, heavyPending = false;
  // Counted, so the page and the game can both hold it open (the game keeps it on while shaders rebuild).
  function setBusy(on) {
    if (on) {
      busyCount++;
      clearTimeout(busyHideTimer);
      if (busyCount === 1) { busyShownAt = performance.now(); busyEl.classList.add('on'); }
    } else if (busyCount > 0 && --busyCount === 0) {
      const wait = Math.max(0, MIN_BUSY_MS - (performance.now() - busyShownAt));
      busyHideTimer = setTimeout(() => { if (busyCount === 0) busyEl.classList.remove('on'); }, wait);
    }
  }
  // Show the indicator first and let it paint, then run the blocking work. The spinner animates on the compositor,
  // so it keeps turning even while the main thread is busy.
  function runHeavy(fn) {
    heavyPending = true;
    setBusy(true);
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      try { fn(); } finally { heavyPending = false; paintAll(); setBusy(false); }
    };
    requestAnimationFrame(() => requestAnimationFrame(go));
    setTimeout(go, 250);                          // rAF does not fire in a hidden tab
  }

  let cat = 0, sel = 0, rows = [];   // rows = visible rows of the current category: { def, el }
  const memory = CATEGORIES.map(() => 0);

  function optIndex(def, s) {
    const cur = String(def.get(s));
    const i = def.opts.findIndex((o) => String(o[0]) === cur);
    return i < 0 ? 0 : i;
  }

  function buildRow(def, i) {
    const el = document.createElement('div');
    el.className = 'st-row';
    el.dataset.row = String(i);
    el.setAttribute('role', 'listitem');
    let ctl = '';
    if (def.k === 'choice') {
      ctl = `<div class="st-ctl"><button type="button" class="st-arr" data-dir="-1" aria-label="Previous ${def.label}">\u25c0</button><div class="st-mid"><span class="st-val"></span><div class="st-bars">${def.opts.map((_, n) => `<i data-n="${n}"></i>`).join('')}</div></div><button type="button" class="st-arr" data-dir="1" aria-label="Next ${def.label}">\u25b6</button></div>`;
    } else if (def.k === 'slider') {
      ctl = `<div class="st-ctl st-sl"><input type="range" min="${def.min}" max="${def.max}" step="${def.step}" aria-label="${def.label}"><span class="st-num"></span></div>`;
    } else {
      ctl = `<div class="st-ctl"><button type="button" class="st-act${def.danger ? ' danger' : ''}" data-act="1">${def.btn}</button></div>`;
    }
    el.innerHTML = `<span class="st-name">${def.label}</span>${ctl}`;
    return el;
  }

  function paintRow(r, s) {
    const { def, el } = r;
    if (def.k === 'choice') {
      const i = optIndex(def, s);
      el.querySelector('.st-val').textContent = def.opts[i][1];
      el.querySelectorAll('.st-bars i').forEach((b, n) => b.classList.toggle('on', n === i));
      el.querySelector('[data-dir="-1"]').disabled = i <= 0;
      el.querySelector('[data-dir="1"]').disabled = i >= def.opts.length - 1;
    } else if (def.k === 'slider') {
      const v = Number(def.get(s));
      const input = el.querySelector('input');
      if (document.activeElement !== input || input.value !== String(v)) input.value = String(v);
      input.style.setProperty('--p', `${((v - def.min) / (def.max - def.min)) * 100}%`);
      el.querySelector('.st-num').textContent = def.fmt(v);
    }
  }

  function paintAll() {
    const s = getState();
    for (const r of rows) paintRow(r, s);
  }

  function showDesc() {
    const r = rows[sel];
    descTitle.textContent = r ? r.def.label : CATEGORIES[cat].label;
    descText.textContent = r ? r.def.desc : '';
  }

  function select(i, scroll = false) {
    if (!rows.length) return;
    sel = Math.max(0, Math.min(rows.length - 1, i));
    memory[cat] = sel;
    rows.forEach((r, n) => r.el.classList.toggle('sel', n === sel));
    showDesc();
    if (scroll) rows[sel].el.scrollIntoView({ block: 'nearest' });
  }

  function renderCategory(ci) {
    cat = (ci + CATEGORIES.length) % CATEGORIES.length;
    const s = getState();
    listEl.textContent = '';
    rows = [];
    CATEGORIES[cat].rows.filter((d) => !(d.hide && d.hide(s))).forEach((def, i) => {
      const r = { def, el: buildRow(def, i) };
      rows.push(r);
      listEl.appendChild(r.el);
    });
    catsEl.querySelectorAll('.st-cat').forEach((b, n) => b.setAttribute('aria-selected', String(n === cat)));
    tabEl.textContent = CATEGORIES[cat].label;
    paintAll();
    select(Math.min(memory[cat], rows.length - 1));
    listEl.scrollTop = 0;
  }

  function setChoice(r, n) {
    const def = r.def;
    const next = Math.max(0, Math.min(def.opts.length - 1, n));
    if (heavyPending || next === optIndex(def, getState())) return;     // ignore clicks while a heavy change is applying
    if (HEAVY.has(def.id)) { runHeavy(() => def.set(actions, def.opts[next][0])); return; }
    def.set(actions, def.opts[next][0]);
    paintAll();
  }
  function adjust(dir) {
    const r = rows[sel];
    if (!r) return;
    if (r.def.k === 'choice') setChoice(r, optIndex(r.def, getState()) + dir);
    else if (r.def.k === 'slider') {
      const d = r.def, cur = Number(d.get(getState()));
      const v = Math.max(d.min, Math.min(d.max, Math.round((cur + dir * d.step) / d.step) * d.step));
      d.set(actions, Number(v.toFixed(4)));
      paintAll();
    }
  }
  function activate() {
    const r = rows[sel];
    if (!r) return;
    if (r.def.k === 'action') r.def.run(actions);
    else if (r.def.k === 'choice') {
      const i = optIndex(r.def, getState());
      setChoice(r, i >= r.def.opts.length - 1 ? 0 : i + 1);
    }
  }

  root.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('.st-x')) { close(); return; }
    const step = t.closest('[data-cat-step]');
    if (step) { renderCategory(cat + Number(step.dataset.catStep)); return; }
    const cb = t.closest('.st-cat');
    if (cb) { renderCategory(Number(cb.dataset.cat)); return; }
    const rowEl = t.closest('.st-row');
    if (!rowEl) return;
    const i = Number(rowEl.dataset.row);
    select(i);
    const r = rows[i];
    if (!r) return;
    const arrow = t.closest('.st-arr');
    const bar = t.closest('.st-bars i');
    if (arrow) setChoice(r, optIndex(r.def, getState()) + Number(arrow.dataset.dir));
    else if (bar) setChoice(r, Number(bar.dataset.n));
    else if (t.closest('.st-act')) r.def.run(actions);
  });
  root.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const rowEl = e.target.closest?.('.st-row');
    if (rowEl) { const i = Number(rowEl.dataset.row); if (i !== sel) select(i); }
  });
  root.addEventListener('input', (e) => {
    const input = e.target.closest?.('.st-sl input');
    if (!input) return;
    const rowEl = input.closest('.st-row');
    const r = rows[Number(rowEl.dataset.row)];
    if (!r) return;
    select(Number(rowEl.dataset.row));
    r.def.set(actions, Number(input.value));
    paintAll();
  });
  // keys inside the page must never drive the vehicle
  root.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case 'Escape': e.preventDefault(); close(); break;
      case 'ArrowDown': e.preventDefault(); select(sel + 1, true); break;
      case 'ArrowUp': e.preventDefault(); select(sel - 1, true); break;
      case 'ArrowLeft': e.preventDefault(); adjust(-1); break;
      case 'ArrowRight': e.preventDefault(); adjust(1); break;
      case 'q': case 'Q': renderCategory(cat - 1); break;
      case 'e': case 'E': renderCategory(cat + 1); break;
      case 'Enter': case ' ':
        if (e.target.closest?.('button, input')) break;   // let a focused button do its own click
        e.preventDefault(); activate(); break;
      default: break;
    }
  });
  root.addEventListener('keyup', (e) => e.stopPropagation());

  let isOpen = false;
  function open() {
    if (isOpen) return;
    isOpen = true;
    root.classList.add('open');
    renderCategory(cat);
    onOpen();
    root.focus({ preventScroll: true });
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    root.classList.remove('open');
    onClose();
  }
  return { open, close, toggle: () => (isOpen ? close() : open()), isOpen: () => isOpen, setBusy, refresh: () => { if (isOpen) paintAll(); } };
}
