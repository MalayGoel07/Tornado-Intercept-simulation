import { ensureGxStyle } from './garage.js';

// Full-screen settings page in the garage's look (same stylesheet, plates, close button).
// Everything here is local to this device: the page only calls the `actions` it is given, it never touches
// the network, so changing a setting can never affect other players or shared game state.

const CSS = String.raw`
.st-stage { overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; }
.st-stage .st-wrap { position: relative; max-width: 1040px; margin: 0 auto; padding: calc(84px + var(--sa-t)) 18px calc(40px + var(--sa-b)); }
/* The close button sits above .st-wrap (which is transparent but pointer-active and paints later in the DOM),
   so it needs a higher z-index to actually receive clicks. */
.st-stage .gx-close { z-index: 2; }
.st-stage .st-title { margin: 0; font: 400 34px/1 var(--stencil); letter-spacing: .12em; color: var(--yellow); text-align: center; text-shadow: 0 2px 0 #000; }
.st-stage .st-sub { margin: 8px 0 22px; text-align: center; font: 500 14px 'Barlow Condensed', sans-serif; letter-spacing: .08em; color: var(--galv); opacity: .85; }
.st-stage .st-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.st-stage .st-card { padding: 16px 18px 18px; display: flex; flex-direction: column; gap: 14px; }
.st-stage .st-card h2 { margin: 0 0 2px; padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,.12); font: 700 17px/1 'Barlow Condensed', sans-serif; letter-spacing: .14em; color: var(--amber); }
.st-stage .st-row { display: flex; flex-direction: column; gap: 7px; }
.st-stage .st-row.inline { flex-direction: row; align-items: center; justify-content: space-between; gap: 14px; }
.st-stage .st-label { font: 600 15px/1.15 'Barlow Condensed', sans-serif; letter-spacing: .05em; color: var(--paper); }
.st-stage .st-hint { display: block; margin-top: 2px; font: 500 12.5px/1.25 'Barlow', sans-serif; letter-spacing: 0; color: #9aa4a9; }
.st-stage .st-seg { display: flex; gap: 4px; }
.st-stage .st-seg button { flex: 1; min-height: 38px; padding: 0 6px; cursor: pointer; border-radius: 4px; border: 1px solid #060808; color: var(--paper);
  font: 700 14px/1 'Barlow Condensed', sans-serif; letter-spacing: .06em; background: linear-gradient(180deg, #424d54, #1e2529); box-shadow: inset 0 1px 0 rgba(255,255,255,.18); }
.st-stage .st-seg button[aria-pressed="true"] { color: #1a1403; background: linear-gradient(180deg, #f1cf55, #c79a1d); box-shadow: inset 0 1px 0 rgba(255,255,255,.55), 0 0 10px rgba(224,182,45,.35); }
.st-stage .st-switch { position: relative; flex: none; width: 58px; height: 30px; cursor: pointer; border-radius: 15px; border: 1px solid #050707; background: linear-gradient(180deg, #0a0d0f, #1a2125); box-shadow: inset 0 2px 5px #000; }
.st-stage .st-switch::after { content: ''; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%; background: radial-gradient(circle at 36% 32%, #eef1f2, #9aa3a9 60%, #4a5258); box-shadow: 0 1px 3px #000; transition: transform .15s; }
.st-stage .st-switch[aria-checked="true"] { background: linear-gradient(180deg, #1c6b38, #2fae5b); }
.st-stage .st-switch[aria-checked="true"]::after { transform: translateX(28px); }
.st-stage .st-slider { display: flex; align-items: center; gap: 12px; }
.st-stage .st-slider input[type=range] { flex: 1; height: 28px; background: transparent; accent-color: #ffb52e; cursor: pointer; }
.st-stage .st-val { flex: none; min-width: 58px; text-align: center; padding: 3px 8px 2px; border-radius: 3px; border: 1px solid #000; background: #0b0e0c; color: var(--amber);
  font: 600 18px/1.1 'Barlow Condensed', sans-serif; font-variant-numeric: tabular-nums; text-shadow: 0 0 7px rgba(255,181,46,.55); box-shadow: inset 0 2px 6px #000, 0 0 0 2px #1a2024; }
.st-stage .st-btn { min-height: 44px; padding: 0 16px; cursor: pointer; border-radius: 5px; border: 1px solid #060808; color: var(--paper);
  font: 700 16px/1 'Barlow Condensed', sans-serif; letter-spacing: .1em; background: linear-gradient(180deg, #424d54, #1e2529); box-shadow: inset 0 1px 0 rgba(255,255,255,.18); }
.st-stage .st-btn.danger { color: #fff; border-color: #2a0b09; background: linear-gradient(180deg, #c93a3a, #8c1d1d); }
.st-stage .st-btn:active, .st-stage .st-seg button:active { transform: translateY(1px); }
.st-stage .st-note { font: 500 12.5px/1.3 'Barlow', sans-serif; color: #9aa4a9; }
@media (max-width: 760px) {
  .st-stage .st-grid { grid-template-columns: minmax(0, 1fr); }
  .st-stage .st-title { font-size: 26px; }
}
`;

function ensureStyle() {
  if (document.getElementById('st-style')) return;
  const el = document.createElement('style');
  el.id = 'st-style';
  el.textContent = CSS;
  document.head.appendChild(el);
}

const QUALITY = [['low', 'LOW'], ['mid', 'MID'], ['high', 'HIGH'], ['ultra', 'ULTRA']];
const DETAIL = [['auto', 'AUTO'], [0, 'LOW'], [1, 'MEDIUM'], [2, 'HIGH'], [3, 'ULTRA']];
const VOLUMES = [['master', 'Master volume'], ['vehicle', 'Vehicle volume'], ['tornado', 'Tornado & alert volume'], ['ambient', 'Ambient volume (rain)']];

export function createSettingsPage({ getState, actions, onOpen = () => {}, onClose = () => {} }) {
  ensureGxStyle();
  ensureStyle();

  const root = document.createElement('div');
  root.id = 'settingsStage';
  root.className = 'gx-stage st-stage';
  root.dataset.hudKeep = '';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Settings');

  const seg = (id, items) => `<div class="st-seg" data-seg="${id}" role="group">${items.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="false">${t}</button>`).join('')}</div>`;
  const toggle = (id, label, hint) => `<div class="st-row inline"><span class="st-label">${label}${hint ? `<span class="st-hint">${hint}</span>` : ''}</span><button type="button" class="st-switch" role="switch" data-toggle="${id}" aria-label="${label}" aria-checked="false"></button></div>`;
  const slider = (id, label, min, max, step) => `<div class="st-row"><span class="st-label">${label}</span><div class="st-slider"><input type="range" data-slider="${id}" min="${min}" max="${max}" step="${step}" aria-label="${label}"><span class="st-val" data-val="${id}"></span></div></div>`;

  root.innerHTML = `
    <button type="button" class="gx-close" aria-label="Close settings">\u2715</button>
    <div class="st-wrap">
      <h1 class="st-title">SETTINGS</h1>
      <p class="st-sub">THESE SETTINGS APPLY TO THIS DEVICE ONLY</p>
      <div class="st-grid">
        <section class="gx-plate st-card" aria-label="Graphics">
          <h2>GRAPHICS</h2>
          <div class="st-row"><span class="st-label">Graphics quality</span>${seg('quality', QUALITY)}</div>
          <div class="st-row"><span class="st-label">Detail level<span class="st-hint">Model and prop detail. Auto follows the graphics quality.</span></span>${seg('detail', DETAIL)}</div>
          ${toggle('bloom', 'Bloom', 'Glow around bright lights')}
          ${toggle('shadows', 'Shadows')}
          ${slider('renderDistance', 'Render distance', 0.5, 2, 0.1)}
        </section>
        <section class="gx-plate st-card" aria-label="World and effects">
          <h2>WORLD &amp; EFFECTS</h2>
          ${toggle('rainDrops', 'Windscreen rain drops', 'Animated drops running down the glass')}
          ${toggle('vegetation', 'Vegetation', 'Grass, flowers and bushes. Trees are not affected.')}
          ${toggle('debris', 'Debris', 'House, farm and windmill destruction, flying debris, stones, pebbles and boulders. Poles and trees are not affected.')}
        </section>
        <section class="gx-plate st-card" aria-label="Controls">
          <h2>CONTROLS</h2>
          ${slider('sensitivity', 'Mouse sensitivity', 0.25, 3, 0.05)}
        </section>
        <section class="gx-plate st-card" aria-label="Audio">
          <h2>AUDIO</h2>
          ${VOLUMES.map(([k, l]) => slider('vol:' + k, l, 0, 100, 1)).join('')}
        </section>
        <section class="gx-plate st-card" aria-label="Account" style="grid-column: 1 / -1">
          <h2>ACCOUNT</h2>
          <div class="st-row inline" style="flex-wrap: wrap">
            <span class="st-note">Log out returns you to the login page. Deleting your account permanently removes your saved game data.</span>
            <span style="display:flex; gap:10px; flex-wrap:wrap">
              <button type="button" class="st-btn" data-act="logout">LOG OUT</button>
              <button type="button" class="st-btn danger" data-act="delete">DELETE ACCOUNT</button>
            </span>
          </div>
        </section>
      </div>
    </div>`;
  document.body.appendChild(root);

  const $$ = (s) => [...root.querySelectorAll(s)];
  const fmtSlider = (id, v) => id === 'renderDistance' ? `${Number(v).toFixed(1)}\u00d7` : id === 'sensitivity' ? `${Number(v).toFixed(2).replace(/0$/, '')}\u00d7` : `${Math.round(v)}%`;
  const segKey = (v) => String(v);

  function refresh() {
    const s = getState();
    const setSeg = (id, value) => $$(`[data-seg="${id}"] button`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === segKey(value))));
    setSeg('quality', s.quality); setSeg('detail', s.detail);
    for (const k of ['bloom', 'shadows', 'rainDrops', 'vegetation', 'debris']) {
      root.querySelector(`[data-toggle="${k}"]`)?.setAttribute('aria-checked', String(!!s[k]));
    }
    const set = (id, v) => { const i = root.querySelector(`[data-slider="${id}"]`); if (i) i.value = String(v); const o = root.querySelector(`[data-val="${id}"]`); if (o) o.textContent = fmtSlider(id, v); };
    set('renderDistance', s.renderDistance); set('sensitivity', s.sensitivity);
    for (const [k] of VOLUMES) set('vol:' + k, Math.round((s.volumes[k] ?? 1) * 100));
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('gx-close')) { close(); return; }
    const sg = b.closest('[data-seg]');
    if (sg) {
      const v = b.dataset.v, id = sg.dataset.seg;
      if (id === 'quality') actions.setQuality(v);
      else actions.setDetail(v === 'auto' ? 'auto' : Number(v));
      refresh(); return;
    }
    if (b.dataset.toggle) {
      const on = b.getAttribute('aria-checked') !== 'true';
      const fn = { bloom: actions.setBloom, shadows: actions.setShadows, rainDrops: actions.setRainDrops, vegetation: actions.setVegetation, debris: actions.setDebris }[b.dataset.toggle];
      fn?.(on); refresh(); return;
    }
    if (b.dataset.act === 'logout') actions.logout();
    else if (b.dataset.act === 'delete') actions.deleteAccount();
  });
  root.addEventListener('input', (e) => {
    const i = e.target.closest('[data-slider]');
    if (!i) return;
    const id = i.dataset.slider, v = Number(i.value);
    if (id === 'renderDistance') actions.setRenderDistance(v);
    else if (id === 'sensitivity') actions.setSensitivity(v);
    else if (id.startsWith('vol:')) actions.setVolume(id.slice(4), v / 100);
    const o = root.querySelector(`[data-val="${id}"]`); if (o) o.textContent = fmtSlider(id, v);
  });
  // typing / arrow keys inside the page must never drive the vehicle
  root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
  root.addEventListener('keyup', (e) => e.stopPropagation());

  let isOpen = false;
  function open() { if (isOpen) return; isOpen = true; refresh(); root.classList.add('open'); root.scrollTop = 0; onOpen(); root.querySelector('.gx-close').focus({ preventScroll: true }); }
  function close() { if (!isOpen) return; isOpen = false; root.classList.remove('open'); onClose(); }
  return { open, close, toggle: () => (isOpen ? close() : open()), isOpen: () => isOpen, refresh };
}
