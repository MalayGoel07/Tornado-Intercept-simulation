// probeResearch.js — scientific data collection for tornado probes
//
// A deployed probe records measurements while inside a tornado's circulation. When the mission
// ends (destroyed / battery expired / tornado gone / retrieved) a data-quality score is turned
// into a research payout that is capped by the tornado's existing base reward.
//
//   reward = baseDataValue x tornadoMultiplier x dataQualityMultiplier x dangerMultiplier
//     baseDataValue         instrument factor of the probe type (Dot-1 0.90 ... Twist-X 1.10)
//     tornadoMultiplier     the tornado's existing class.reward (EF1 100 ... EF5 4000)
//     dataQualityMultiplier dataQuality / 100   (25-50 normal, 50-75 good, 75-100 excellent)
//     dangerMultiplier      1.00 - 1.25, only for high-quality data taken deep in the core
//   Final reward is capped at 125% of the tornado reward, and several probes on one tornado share
//   that budget with diminishing returns so the economy cannot inflate.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- tuning
export const PROBE_SPECS = {
  dot1:   { dataValue: 0.90, life: 60,  label: 'Dot-1' },
  dot5:   { dataValue: 1.00, life: 75,  label: 'Dot-5' },
  twistX: { dataValue: 1.10, life: 90,  label: 'Twist-X' },
  radar:  { dataValue: 0.50, life: 120, label: 'Radar', remote: true }
};
const RADAR_PROBE_RANGE = 300;   // remote-sensing range of a Radar probe (matches radarMap.js)
const RADAR_QUALITY_CAP = 35;    // remote sensing can never reach high quality
const MAX_TOTAL_MULT = 1.25;     // hard cap: total research per tornado vs tornado reward
const OVERLAP_PENALTY = 0.4;     // extra probes on the same tornado earn less
const IDLE_END_SECONDS = 8;      // mission ends this long after the tornado has left
const RETRIEVE_RANGE = 7;        // metres

const CLASS_TABLE = {
  'EF0.5': { ef: 0.5, vmax: 113, drop: 8,   reward: 50 },
  EF1:     { ef: 1,   vmax: 169, drop: 20,  reward: 100 },
  EF2:     { ef: 2,   vmax: 209, drop: 40,  reward: 400 },
  EF3:     { ef: 3,   vmax: 265, drop: 65,  reward: 800 },
  EF4:     { ef: 4,   vmax: 330, drop: 95,  reward: 2000 },
  EF5:     { ef: 5,   vmax: 402, drop: 130, reward: 4000 }
};
const EF_CURVE = [[0, 0], [100, 0.5], [169, 1], [209, 2], [265, 3], [330, 4], [402, 5]]; // km/h -> EF

export const DEPTH_CATEGORIES = [
  { name: 'OUTER CIRCULATION', value: 0.15, color: '#7fd0ff' },
  { name: 'INNER CIRCULATION', value: 0.40, color: '#7fe3a8' },
  { name: 'NEAR CORE',         value: 0.70, color: '#ffd24d' },
  { name: 'CORE',              value: 0.95, color: '#ff9d3d' },
  { name: 'CORE CENTER',       value: 1.00, color: '#ff4d6d' }
];

function classOf(t) {
  const n = t.class && t.class.name;
  if (CLASS_TABLE[n]) return CLASS_TABLE[n];
  const s = (t.class && t.class.size) || 1;
  return { ef: clamp(s, 0.5, 5), vmax: 90 + 62 * s, drop: 10 + 24 * s, reward: (t.class && t.class.reward) || 100 * s };
}
function measuredEF(kmh) {
  for (let i = 1; i < EF_CURVE.length; i++) {
    if (kmh <= EF_CURVE[i][0]) {
      const a = EF_CURVE[i - 1], b = EF_CURVE[i];
      return lerp(a[1], b[1], (kmh - a[0]) / (b[0] - a[0]));
    }
  }
  return 5;
}
function compass(u, v) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  let deg = (Math.atan2(u, v) * 180 / Math.PI) % 360; if (deg < 0) deg += 360;
  return { deg, text: dirs[Math.round(deg / 45) % 8] };
}
export function gradeOf(q) {
  if (q >= 90) return { name: 'EXCEPTIONAL', color: '#ff5cf0' };
  if (q >= 75) return { name: 'EXCELLENT', color: '#7fe3a8' };
  if (q >= 50) return { name: 'GOOD', color: '#ffd24d' };
  if (q >= 25) return { name: 'NORMAL', color: '#7fd0ff' };
  return { name: 'MINIMAL', color: '#9aa9b3' };
}
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

// Depth inside a tornado from the centre distance. Radii come from the tornado itself:
//   outerRadius > dangerRadius > probeRadius > coreRadius > core centre (35% of core)
function depthOf(t, dist) {
  const O = t.outerRadius, D = t.dangerRadius, P = t.probeRadius, C = t.coreRadius, Z = C * 0.35;
  const pts = [[O, 0], [D, 20], [P, 50], [C, 80], [Z, 95], [0, 100]];
  let pct = 0, cat = 0;
  if (dist >= O) return { pct: 0, cat: -1 };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (dist >= b[0]) { pct = lerp(a[1], b[1], (a[0] - dist) / Math.max(1e-6, a[0] - b[0])); break; }
  }
  if (dist <= Z) cat = 4; else if (dist <= C) cat = 3; else if (dist <= P) cat = 2; else if (dist <= D) cat = 1; else cat = 0;
  return { pct, cat };
}
function windRel(t, dist) {
  const Rc = Math.max(t.coreRadius * 1.7, 14);
  return dist < Rc ? 1 - 0.15 * (dist / Rc) : 0.85 * Math.pow(Rc / dist, 0.85); // strongest at the core centre
}

// ---------------------------------------------------------------- factory
export function createProbeResearch(cfg) {
  const { tornadoes, probeMarkers, addCoins, getVehiclePosition } = cfg;
  const paidByTornado = new WeakMap();
  let time = 0, selected = null, previewUntil = 0, previewType = null, uiTimer = 99;
  const resultQueue = [];

  // ================================================================= record
  function newRecord(probeType) {
    const spec = PROBE_SPECS[probeType] || PROBE_SPECS.dot1;
    return {
      type: probeType, remote: !!spec.remote, done: false, reason: null, destroyed: false,
      tAlive: 0, tInside: 0, tUseful: 0, tNearCore: 0, samples: 0, usefulSamples: 0, idle: 0, hadData: false,
      tornadoRef: null, tornadoName: null, tornadoEF: 0, tornadoReward: 0, active: false, nearestDist: Infinity,
      cur: { wind: 0, dir: 0, dirText: '--', dist: Infinity, depthPct: 0, cat: -1, intensity: 0, pressure: 1013, temp: 24, rotation: 0, debris: 0 },
      max: { wind: 0, intensity: 0, depthPct: 0, debris: 0, rotation: 0 },
      minPressure: 1013, minTemp: 24,
      quality: 0, parts: { exposureScore: 0, windScore: 0, intensityScore: 0, coreScore: 0, durationScore: 0, survivalScore: 0 },
      potential: 0, status: 'DEPLOYED', phase: Math.random() * 100
    };
  }
  function attach(p) {
    p.research = newRecord(p.probeType);
    selected = p;
    return p.research;
  }

  // ================================================================= sampling
  function sample(p, dt) {
    const r = p.research;
    if (!r || r.done) return;
    const pos = p.mesh.position;
    const range = (tt) => (r.remote ? RADAR_PROBE_RANGE : tt.outerRadius);
    const distTo = (tt) => Math.hypot(pos.x - tt.group.position.x, pos.z - tt.group.position.z);
    const valid = (tt) => tt && tt.group && tt.state !== 'removed';

    let nearest = Infinity, t = null, bd = Infinity;
    for (const tt of tornadoes) {
      if (!valid(tt)) continue;
      const d = distTo(tt);
      if (d < nearest) nearest = d;
      if (d <= range(tt) && d < bd) { bd = d; t = tt; }
    }
    r.nearestDist = nearest;
    if (r.tornadoRef && valid(r.tornadoRef) && distTo(r.tornadoRef) <= range(r.tornadoRef)) t = r.tornadoRef; // stick with the tornado we are recording

    const c = r.cur;
    r.phase += dt;
    if (!t) { // ambient conditions while nothing is in range
      r.active = false; r.idle += dt;
      c.dist = nearest; c.wind = 8 + 4 * Math.sin(r.phase * 0.7); c.dir = 0; c.dirText = '--'; c.depthPct = 0; c.cat = -1;
      c.intensity = 0; c.pressure = 1013 + 0.6 * Math.sin(r.phase * 0.5); c.temp = 24 + 0.4 * Math.sin(r.phase * 0.3); c.rotation = 0; c.debris = 0;
      r.status = statusOf(p, r);
      computeQuality(p, r);
      return;
    }

    const info = classOf(t);
    if (!r.tornadoRef || info.ef > r.tornadoEF) {
      r.tornadoRef = t; r.tornadoName = (t.class && t.class.name) || 'EF?'; r.tornadoEF = info.ef;
      r.tornadoReward = (t.class && t.class.reward) || info.reward;
    }
    r.active = true; r.idle = 0; r.hadData = true;
    r.tInside += dt; r.samples++;
    const dist = distTo(t);
    const life = 0.25 + 0.75 * (t.lifecycleStrength || 0);
    const turb = 1 + 0.04 * Math.sin(r.phase * 7.3) + 0.02 * Math.sin(r.phase * 13.1);
    const spin = t.spinDirection < 0 ? -1 : 1;
    const dx = pos.x - t.group.position.x, dz = pos.z - t.group.position.z, rr = Math.hypot(dx, dz) + 0.001;
    const dirVec = compass(spin * (-dz / rr) - 0.3 * (dx / rr), spin * (dx / rr) - 0.3 * (dz / rr));
    c.dist = dist; c.dir = dirVec.deg; c.dirText = dirVec.text;

    if (r.remote) {
      // Radar probe: Doppler estimate from a distance, no depth / pressure / core data
      const rel = 0.3 * (1 - 0.6 * dist / RADAR_PROBE_RANGE);
      c.wind = info.vmax * life * rel * turb; c.depthPct = 0; c.cat = -1;
      c.pressure = null; c.temp = 24; c.debris = 0;
      c.rotation = clamp(c.wind / 402, 0, 1);
      c.intensity = measuredEF(c.wind);
    } else {
      const d = depthOf(t, dist);
      c.depthPct = d.pct; c.cat = d.cat;
      const depthN = d.pct / 100;
      c.wind = Math.min(info.vmax * 1.02, info.vmax * life * windRel(t, dist) * turb);
      c.intensity = measuredEF(c.wind);
      c.pressure = 1013 - info.drop * (0.3 + 0.7 * life) * Math.pow(depthN, 1.3) + 1.2 * Math.sin(r.phase * 9);
      c.temp = 24 - (2 + 7 * depthN) * (0.5 + 0.5 * life) + 0.3 * Math.sin(r.phase * 5);
      c.rotation = clamp(c.wind / 402, 0, 1);
      c.debris = clamp(Math.pow(depthN, 1.1) * (0.25 + 0.15 * info.ef) * (0.9 + 0.2 * Math.sin(r.phase * 11)), 0, 1);
      const catValue = DEPTH_CATEGORIES[d.cat].value;
      r.tUseful += dt * catValue;
      if (d.cat >= 1) r.usefulSamples++;
      if (d.pct >= 50) r.tNearCore += dt;
    }
    // maxima
    const m = r.max;
    m.wind = Math.max(m.wind, c.wind); m.intensity = Math.max(m.intensity, c.intensity);
    m.depthPct = Math.max(m.depthPct, c.depthPct); m.debris = Math.max(m.debris, c.debris); m.rotation = Math.max(m.rotation, c.rotation);
    if (c.pressure !== null) r.minPressure = Math.min(r.minPressure, c.pressure);
    r.minTemp = Math.min(r.minTemp, c.temp);
    r.status = statusOf(p, r);
    computeQuality(p, r);
  }
  function statusOf(p, r) {
    if (r.done) return r.destroyed ? 'DESTROYED' : 'COMPLETE';
    if (p.maxHp && p.hp / p.maxHp < 0.35 && r.active) return 'CRITICAL';
    return r.active ? 'RECORDING' : 'DEPLOYED';
  }
  // The tornado (if any) the probe is currently inside; main.js uses it for probe damage.
  function activeTornado(p) {
    const r = p.research;
    return r && r.active && !r.remote ? r.tornadoRef : null;
  }
  function shouldEnd(p) {
    const r = p.research;
    return !!r && !r.remote && r.hadData && !r.active && r.idle >= IDLE_END_SECONDS;
  }

  // ================================================================= quality + reward
  function computeQuality(p, r) {
    if (!r.tornadoRef) { r.quality = 0; r.potential = 0; return; }
    const P = r.parts;
    if (r.remote) {
      const q = RADAR_QUALITY_CAP * clamp(r.tInside / 45, 0, 1) * (0.4 + 0.6 * clamp(r.tornadoEF / 5, 0, 1));
      P.exposureScore = q; P.windScore = P.intensityScore = P.coreScore = P.durationScore = P.survivalScore = 0;
      r.quality = clamp(q, 0, 100);
    } else {
      const info = r.tornadoRef ? classOf(r.tornadoRef) : { vmax: 200, ef: 1 };
      const depthGate = 0.35 + 0.65 * clamp(r.max.depthPct / 100, 0, 1);         // shallow data is worth less
      const hpFrac = p.maxHp ? clamp(p.hp / p.maxHp, 0, 1) : 1;
      const survival = r.destroyed ? 0.5 : 0.6 + 0.4 * hpFrac;
      P.exposureScore = 15 * clamp(r.tUseful / 12, 0, 1);                        // amount of useful measurements
      P.durationScore = 10 * clamp(r.tInside / 40, 0, 1) * depthGate;             // time in the circulation
      P.windScore = 20 * clamp(r.max.wind / (info.vmax * 0.85), 0, 1);            // max wind measured
      P.intensityScore = 10 * clamp(r.max.intensity / Math.max(0.5, r.tornadoEF), 0, 1); // max intensity recorded
      P.coreScore = 28 * Math.pow(clamp(r.max.depthPct / 100, 0, 1), 1.2) + 7 * clamp(r.tNearCore / 10, 0, 1); // core proximity
      P.survivalScore = 10 * clamp(r.tInside / 25, 0, 1) * survival * depthGate;  // probe survival
      r.quality = clamp(P.exposureScore + P.durationScore + P.windScore + P.intensityScore + P.coreScore + P.survivalScore, 0, 100);
    }
    r.potential = Math.round(rewardFor(r, !r.done)); // live estimate already accounts for the per-tornado research budget
  }
  function rewardFor(r, applyBudget) {
    if (!r.tornadoRef) return 0;
    const spec = PROBE_SPECS[r.type] || PROBE_SPECS.dot1;
    const tornadoMultiplier = r.tornadoReward;
    const q = r.quality;
    let raw;
    if (r.remote) {
      raw = tornadoMultiplier * (q / 100) * spec.dataValue;                        // remote sensing: max ~17% of tornado reward
    } else {
      const dataQualityMultiplier = q / 100;
      const dangerMultiplier = 1 + 0.25 * clamp((r.max.depthPct - 50) / 50, 0, 1) * clamp((q - 75) / 20, 0, 1);
      raw = spec.dataValue * tornadoMultiplier * dataQualityMultiplier * dangerMultiplier;
    }
    raw = Math.min(raw, tornadoMultiplier * MAX_TOTAL_MULT);
    if (applyBudget) {
      const paid = paidByTornado.get(r.tornadoRef) || 0;
      raw *= 1 - OVERLAP_PENALTY * clamp(paid / tornadoMultiplier, 0, 1);
      raw = Math.max(0, Math.min(raw, tornadoMultiplier * MAX_TOTAL_MULT - paid));
    }
    return raw;
  }

  // ================================================================= mission end
  function finish(p, reason) {
    const r = p.research;
    if (!r || r.done) return null;
    r.done = true; r.reason = reason; r.destroyed = reason === 'destroyed';
    computeQuality(p, r);
    r.status = statusOf(p, r);
    const unshared = r.hadData ? rewardFor(r, false) : 0;
    const reward = r.hadData ? Math.round(rewardFor(r, true)) : 0;
    if (reward > 0) {
      paidByTornado.set(r.tornadoRef, (paidByTornado.get(r.tornadoRef) || 0) + reward);
      addCoins(reward);
    }
    const result = {
      probeType: (PROBE_SPECS[r.type] || {}).label || r.type, reason, hadData: r.hadData,
      tornado: r.tornadoName, maxWind: r.max.wind, maxIntensity: r.max.intensity, coreDepth: r.max.depthPct,
      quality: r.quality, reward, shared: unshared - reward > 1, remote: r.remote, minPressure: r.remote ? null : r.minPressure
    };
    queueResult(result);
    if (selected === p) selected = null;
    return result;
  }

  // ================================================================= UI
  const CSS = `
#probePanel{position:fixed;right:12px;top:calc(50% - 140px);width:212px;z-index:45;display:none;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
 background:rgba(8,14,20,.82);border:1px solid rgba(99,216,255,.35);border-radius:8px;color:#d6eaf3;font-size:11px;padding:8px 10px;pointer-events:auto;user-select:none}
#probePanel .pp-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
#probePanel .pp-title{font-weight:800;letter-spacing:2px;color:#7fe3ff;font-size:11px}
#probePanel .pp-chips{display:flex;gap:3px}
#probePanel .pp-chip{width:18px;height:18px;line-height:16px;text-align:center;border:1px solid rgba(255,255,255,.25);border-radius:3px;font-size:10px;cursor:pointer;color:#9cc3d4}
#probePanel .pp-chip.on{background:#12405a;color:#fff;border-color:#63d8ff}
#probePanel .pp-row{display:flex;justify-content:space-between;margin:2px 0}
#probePanel .pp-row span:first-child{color:#8fb0c0}
#probePanel .pp-row b{color:#fff;font-weight:700}
#probePanel .pp-bar{height:5px;background:rgba(255,255,255,.12);border-radius:3px;overflow:hidden;margin:1px 0 4px}
#probePanel .pp-bar i{display:block;height:100%;width:0;background:#63d8ff;transition:width .15s}
#probePanel .pp-sub{margin-top:5px;padding-top:5px;border-top:1px solid rgba(99,216,255,.18);font-size:9px;color:#8fb0c0;line-height:1.5}
#probePanel .pp-btn{margin-top:6px;width:100%;padding:5px 0;background:#0d2a3a;border:1px solid rgba(99,216,255,.4);color:#cfeaf5;border-radius:4px;cursor:pointer;font:inherit;font-size:10px;letter-spacing:1px}
#probePanel .pp-btn:disabled{opacity:.35;cursor:default}
#probeResults{position:fixed;left:50%;top:14%;transform:translateX(-50%);z-index:60;display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.pr-card{width:280px;background:rgba(6,12,18,.94);border:1px solid #63d8ff;border-radius:10px;padding:12px 14px;color:#d6eaf3;font-size:12px;box-shadow:0 0 30px rgba(0,180,255,.25);pointer-events:auto;cursor:pointer;animation:prIn .25s ease-out}
.pr-card.lost{border-color:#ff7a5c}
@keyframes prIn{from{opacity:0;transform:translateY(-10px)}to{opacity:1;transform:none}}
.pr-title{font-weight:800;letter-spacing:2px;color:#7fe3ff;font-size:13px;text-align:center}
.pr-card.lost .pr-title{color:#ffb09c}
.pr-sub{text-align:center;font-size:10px;color:#8fb0c0;margin:2px 0 8px}
.pr-row{display:flex;justify-content:space-between;margin:3px 0}
.pr-row span{color:#8fb0c0}.pr-row b{color:#fff}
.pr-value{margin-top:8px;padding-top:8px;border-top:1px solid rgba(99,216,255,.25);display:flex;justify-content:space-between;align-items:baseline}
.pr-value b{font-size:20px;color:#7fe3a8}
.pr-grade{text-align:center;font-weight:800;letter-spacing:2px;font-size:11px;margin-top:6px}
`;
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);

  const panel = document.createElement('div');
  panel.id = 'probePanel';
  panel.innerHTML = `
<div class="pp-head"><span class="pp-title">PROBE DATA</span><span class="pp-chips" data-p="chips"></span></div>
<div class="pp-row"><span>Probe Type</span><b data-p="type">--</b></div>
<div class="pp-row"><span>Status</span><b data-p="status">--</b></div>
<div class="pp-row"><span>Distance</span><b data-p="dist">--</b></div>
<div class="pp-row"><span>Wind</span><b data-p="wind">--</b></div>
<div class="pp-row"><span>Pressure</span><b data-p="press">--</b></div>
<div class="pp-row"><span>Rotation</span><b data-p="rot">--</b></div>
<div class="pp-row"><span>Core Depth</span><b data-p="depth">--</b></div><div class="pp-bar"><i data-p="depthBar"></i></div>
<div class="pp-row"><span>Data Quality</span><b data-p="qual">--</b></div><div class="pp-bar"><i data-p="qualBar"></i></div>
<div class="pp-row"><span>Potential Reward</span><b data-p="pot">--</b></div>
<div class="pp-sub" data-p="sub"></div>
<button class="pp-btn" type="button" data-p="retrieve">RETRIEVE PROBE (E)</button>`;
  document.body.appendChild(panel);
  const results = document.createElement('div');
  results.id = 'probeResults';
  document.body.appendChild(results);
  const $ = (k) => panel.querySelector(`[data-p="${k}"]`);
  const el = { chips: $('chips'), type: $('type'), status: $('status'), dist: $('dist'), wind: $('wind'), press: $('press'), rot: $('rot'),
    depth: $('depth'), depthBar: $('depthBar'), qual: $('qual'), qualBar: $('qualBar'), pot: $('pot'), sub: $('sub'), retrieve: $('retrieve') };
  const last = new Map();
  const setText = (e, t) => { if (last.get(e) !== t) { last.set(e, t); e.textContent = t; } };
  el.retrieve.addEventListener('click', () => { if (selected && cfg.retrieveProbe) cfg.retrieveProbe(selected); });
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());

  function deployedList() {
    const list = [];
    for (const p of probeMarkers) if (p.research && !p.research.done) list.push(p);
    return list;
  }
  function renderPanel() {
    const list = deployedList();
    if (selected && !list.includes(selected)) selected = null;
    if (!selected && list.length) selected = list[list.length - 1];
    const previewing = !list.length && previewType && time < previewUntil;
    if (!list.length && !previewing) { panel.style.display = 'none'; return; }
    panel.style.display = 'block';

    // probe chips
    const chipKey = list.map(p => list.indexOf(p) + (p === selected ? '*' : '')).join(',');
    if (last.get(el.chips) !== chipKey) {
      last.set(el.chips, chipKey); el.chips.innerHTML = '';
      list.forEach((p, i) => {
        const c = document.createElement('span'); c.className = 'pp-chip' + (p === selected ? ' on' : ''); c.textContent = i + 1;
        c.addEventListener('click', () => { selected = p; last.delete(el.chips); });
        el.chips.appendChild(c);
      });
    }
    if (previewing) {
      setText(el.type, (PROBE_SPECS[previewType] || {}).label || previewType); setText(el.status, 'READY');
      for (const k of ['dist', 'wind', 'press', 'rot', 'depth', 'qual', 'pot']) setText(el[k], '--');
      el.depthBar.style.width = '0%'; el.qualBar.style.width = '0%';
      setText(el.sub, 'Drop the probe in a tornado\u2019s path. Deeper + longer = better data.');
      el.retrieve.disabled = true; return;
    }
    const p = selected, r = p.research, c = r.cur;
    const stColor = { RECORDING: '#7fe3a8', CRITICAL: '#ff6b5c', DEPLOYED: '#7fd0ff' }[r.status] || '#fff';
    setText(el.type, (PROBE_SPECS[r.type] || {}).label || r.type);
    setText(el.status, r.status); el.status.style.color = stColor;
    setText(el.dist, isFinite(r.nearestDist) ? `${Math.round(r.nearestDist)} m` : '--');
    setText(el.wind, `${Math.round(c.wind)} km/h`);
    setText(el.press, c.pressure === null ? 'N/A' : `${Math.round(c.pressure)} hPa`);
    setText(el.rot, `${Math.round(c.rotation * 100)}%`);
    const depthShown = r.remote ? null : c.depthPct;
    setText(el.depth, depthShown === null ? 'N/A' : `${Math.round(depthShown)}%`);
    el.depthBar.style.width = (depthShown || 0) + '%';
    if (depthShown !== null && c.cat >= 0) el.depthBar.style.background = DEPTH_CATEGORIES[c.cat].color;
    const g = gradeOf(r.quality);
    setText(el.qual, `${Math.round(r.quality)}%`); el.qual.style.color = g.color;
    el.qualBar.style.width = r.quality + '%'; el.qualBar.style.background = g.color;
    setText(el.pot, money(r.potential));
    const cat = r.remote ? 'REMOTE SENSING' : (c.cat >= 0 ? DEPTH_CATEGORIES[c.cat].name : 'NO CONTACT');
    const hp = p.maxHp ? `${Math.round(clamp(p.hp / p.maxHp, 0, 1) * 100)}%` : '--';
    setText(el.sub, `${cat}\nMax ${Math.round(r.max.wind)} km/h \u00B7 EF${r.max.intensity.toFixed(1)}\nDir ${c.dirText} \u00B7 Debris ${Math.round(c.debris * 100)}% \u00B7 Integrity ${hp}`);
    el.sub.style.whiteSpace = 'pre-line';
    const vp = getVehiclePosition();
    const near = Math.hypot(vp.x - p.mesh.position.x, vp.z - p.mesh.position.z) <= RETRIEVE_RANGE;
    el.retrieve.disabled = !near;
    setText(el.retrieve, near ? 'RETRIEVE PROBE (E)' : 'RETRIEVE (get within 7 m)');
  }

  function queueResult(res) { showResult(res); }
  function showResult(res) {
    const card = document.createElement('div');
    const lost = res.reason === 'destroyed';
    card.className = 'pr-card' + (lost ? ' lost' : '');
    const sub = { destroyed: 'Probe destroyed \u2014 data transmitted before loss', retrieved: 'Probe retrieved', expired: 'Probe battery depleted \u2014 mission complete', complete: 'Tornado left the area \u2014 mission complete' }[res.reason] || 'Mission complete';
    if (!res.hadData) {
      card.innerHTML = `<div class="pr-title">PROBE MISSION ENDED</div><div class="pr-sub">${res.probeType} \u00B7 ${sub}</div><div class="pr-row"><span>Result</span><b>NO TORNADO DATA</b></div>`;
    } else {
      const g = gradeOf(res.quality);
      card.innerHTML = `
<div class="pr-title">PROBE DATA RECOVERED</div><div class="pr-sub">${res.probeType} \u00B7 ${sub}</div>
<div class="pr-row"><span>Tornado</span><b>${res.tornado}</b></div>
<div class="pr-row"><span>Maximum Wind</span><b>${Math.round(res.maxWind)} km/h</b></div>
<div class="pr-row"><span>Core Depth</span><b>${res.remote ? 'N/A' : Math.round(res.coreDepth) + '%'}</b></div>
<div class="pr-row"><span>Data Quality</span><b>${Math.round(res.quality)}%</b></div>
<div class="pr-grade" style="color:${g.color}">${g.name} DATA</div>
<div class="pr-value"><span>Research Value</span><b>${money(res.reward)}</b></div>${res.shared ? '<div class="pr-sub" style="margin-top:6px">Reduced: earlier probes already covered this tornado</div>' : ''}`;
    }
    const remove = () => { if (card.parentNode) card.parentNode.removeChild(card); };
    card.addEventListener('click', remove);
    results.appendChild(card);
    while (results.children.length > 3) results.removeChild(results.firstChild);
    setTimeout(remove, 9000);
  }

  function updateUI(dt) {
    time += dt;
    uiTimer += dt;
    if (uiTimer >= 0.1) { uiTimer = 0; renderPanel(); }
  }
  function preview(type, seconds = 6) { previewType = type; previewUntil = time + seconds; uiTimer = 99; }
  function nearestRetrievable() {
    const vp = getVehiclePosition();
    let best = null, bd = RETRIEVE_RANGE;
    for (const p of probeMarkers) {
      if (!p.research || p.research.done || !p.mesh) continue;
      const d = Math.hypot(vp.x - p.mesh.position.x, vp.z - p.mesh.position.z);
      if (d <= bd) { bd = d; best = p; }
    }
    return best;
  }

  return { attach, sample, activeTornado, shouldEnd, finish, updateUI, preview, nearestRetrievable, specs: PROBE_SPECS };
}