import { OUTER_SPREAD } from './supercell/cellcloudrig.js';
// radarMap.js — Advanced Storm Radar for the tornado game
//
// Replaces the old full map. Also feeds a weather layer + radar contacts into the minimap.
// Nothing here touches three.js: it only reads game state through the config object
// passed to createRadarMap() (see main.js).
//
// The full map fits the rectangular world bounds without stretching coordinates.
//
// Radar model
//   * Every radar station (the vehicle, plus any deployed radar probe) has a range R.
//   * Return strength falls off with distance:  F(d) = 1 / (1 + K * (d/R)^2)
//   * A cloud/wind cell is only shown if  intensity * F(d)  clears a noise floor, so
//     strong storms are visible farther out and weak ones only close in.
//   * A tornado has a signature strength (class + lifecycle). Weak signature -> "rotation only,
//     class unknown, position uncertain"; strong signature -> identified EF class, tight position.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- tuning
const CFG = {
  // Independent map-wide lab radar
  labOpacity: 0.24,
  labCloudFloor: 0.05,
  labCloudFull: 0.30,
  labWindFloor: 5,
  labWindFull: 35,

  // Default rotation signal
  labRotationOpacity: 0.12,
  labRotationFloor: 0.08,
  labRotationFull: 0.35,

  gridN: 64,              // low-res weather grid (cells per side)
  imageSize: 192,         // upscaled radar image (pixels per side)
  fieldInterval: 0.5,     // seconds between weather field recomputes
  falloffK: 3,            // range falloff strength
  visFloor: 0.10,         // return strength where data starts to appear
  visFull: 0.20,          // return strength where data is fully shown
  detectSignal: 0.1,    // tornado signature needed to see "rotation"
  identifySignal: 0.20,   // tornado signature needed to read the EF class
  probeRadarRange: 300,   // range of a deployed radar probe (m)
  ambientCells: 0,        // non-tornadic drifting storm cells (0 disables)
  particles: 80,          // wind flow streaks
  sweepPeriod: 3.2,       // seconds per radar sweep
  stormCellMinLevel: 0.45, // cloud level that counts as a "storm cell"
  fieldSlices: 4,          // field recompute is spread over this many frames
  noiseRefresh: 1.5,       // seconds between ambient noise refreshes (cached in between)
  drawFps: 30,             // full radar redraw rate
  contactFps: 15,          // contact/detection recompute rate
  baseRefresh: 2           // seconds between basemap redraws while open
};

const CLASS_INFO = {
  'EF0.5': { sig: 0.20, vmax: 70,  cloud: 0.50, color: '#b5e3ff' },
  EF1:     { sig: 0.34, vmax: 105, cloud: 0.62, color: '#8fd6ff' },
  EF2:     { sig: 0.50, vmax: 130, cloud: 0.72, color: '#ffd24d' },
  EF3:     { sig: 0.68, vmax: 165, cloud: 0.84, color: '#ff9d3d' },
  EF4:     { sig: 0.86, vmax: 205, cloud: 0.94, color: '#ff4d4d' },
  EF5:     { sig: 1.00, vmax: 250, cloud: 1.00, color: '#ff00ff' }
};
const EF_ORDER = ['EF1', 'EF2', 'EF3', 'EF4', 'EF5'];

const CLOUD_BANDS = [
  { name: 'CLEAR',    lo: 0,    hi: 0.12 },
  { name: 'LIGHT',    lo: 0.12, hi: 0.32 },
  { name: 'MODERATE', lo: 0.32, hi: 0.52 },
  { name: 'DENSE',    lo: 0.52, hi: 0.76 },
  { name: 'SEVERE',   lo: 0.76, hi: 1.01 }
];
const WIND_BANDS = [
  { name: 'LOW',      lo: 0,   hi: 20 },
  { name: 'MODERATE', lo: 20,  hi: 45 },
  { name: 'STRONG',   lo: 45,  hi: 75 },
  { name: 'SEVERE',   lo: 75,  hi: 110 },
  { name: 'TORNADO',  lo: 110, hi: 999 }
];
const WIND_MAX_MPH = 200;

// [position, r, g, b, alpha]
const CLOUD_STOPS = [
  [0, 0, 0, 0, 0], [0.10, 0, 0, 0, 0],
  [0.125, 150, 190, 225, 0.30], [0.30, 80, 175, 230, 0.45],
  [0.32, 70, 205, 110, 0.55], [0.50, 25, 150, 60, 0.68],
  [0.52, 250, 225, 60, 0.74], [0.74, 245, 140, 30, 0.82],
  [0.76, 235, 45, 40, 0.86], [0.90, 190, 25, 150, 0.92],
  [1.0, 255, 225, 255, 0.97]
];
const WIND_STOPS = [
  [0, 25, 70, 95, 0], [6, 30, 85, 115, 0.22], [19.9, 35, 120, 150, 0.35],
  [20, 40, 170, 215, 0.5], [44.9, 45, 205, 240, 0.62],
  [45, 110, 105, 255, 0.68], [74.9, 150, 90, 255, 0.76],
  [75, 255, 90, 200, 0.82], [109.9, 255, 60, 110, 0.9],
  [110, 255, 235, 110, 0.96], [200, 255, 255, 255, 1]
];

function sampleStops(stops, v) {
  if (v <= stops[0][0]) return stops[0].slice(1);
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    if (v <= b[0]) {
      const t = b[0] === a[0] ? 1 : (v - a[0]) / (b[0] - a[0]);
      return [lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t), lerp(a[4], b[4], t)];
    }
  }
  return stops[stops.length - 1].slice(1);
}
function buildLUT(stops, scale, steps) {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    let v = (i / 255) * scale;
    v = Math.round(v / scale * steps) / steps * scale; // quantise -> banded radar look
    const c = sampleStops(stops, v);
    lut[i * 4] = c[0]; lut[i * 4 + 1] = c[1]; lut[i * 4 + 2] = c[2]; lut[i * 4 + 3] = c[3] * 255;
  }
  return lut;
}
const CLOUD_LUT = buildLUT(CLOUD_STOPS, 1, 24);
const WIND_LUT = buildLUT(WIND_STOPS, WIND_MAX_MPH, WIND_MAX_MPH / 5);
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const cloudColor = (level) => sampleStops(CLOUD_STOPS, level);
const windColor = (mph) => sampleStops(WIND_STOPS, mph);
const WIND_STYLE = []; for (let m = 0; m <= WIND_MAX_MPH; m += 5) WIND_STYLE.push(rgba(windColor(m), 1));
const bandOf = (bands, v) => { for (let i = bands.length - 1; i >= 0; i--) if (v >= bands[i].lo) return bands[i]; return bands[0]; };

// ---------------------------------------------------------------- noise
function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, seed, oct) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { s += vnoise(x * f, y * f, seed + o * 17) * amp; norm += amp; amp *= 0.5; f *= 2; }
  return s / norm;
}

// ---------------------------------------------------------------- module
export function createRadarMap(cfg) {
  const W = cfg.groundSize;
  const worldBounds = cfg.worldBounds || { minX: -W / 2, maxX: W / 2, minZ: -W / 2, maxZ: W / 2 };
  const worldWidth = worldBounds.maxX - worldBounds.minX;
  const worldDepth = worldBounds.maxZ - worldBounds.minZ;
  const worldCenterX = (worldBounds.minX + worldBounds.maxX) / 2;
  const worldCenterZ = (worldBounds.minZ + worldBounds.maxZ) / 2;
  const {vehicle,tornadoes,structures,probeMarkers,farmPlots=[],waterTanks=[]}=cfg;
  const remotePlayers = cfg.remotePlayers || new Map();
  const roadLayout = cfg.roadLayout;
  const cityRegions = cfg.cityRegions || [{ centerX: 0, centerZ: 0 }];
  const sidewalk = cfg.roadSidewalkWidth || 1.7;
  const trailMaxAge = cfg.trailMaxAge || 40;
  const mapLines = cfg.mapLines || [];
  const waterFeatures = cfg.waterFeatures || {};
  const windmills = cfg.windmills || [];
  const minimapCanvas = cfg.minimapCanvas || null;
  const minimapRange = cfg.minimapRange || 150;
  const getServerCells = cfg.getServerCells || (() => []);
  const getVisualClouds = cfg.getVisualClouds || (() => []);

  let time = 0;
  let lastVehiclePosition = { x: vehicle.position.x, z: vehicle.position.z };
  let vehicleMovementDirection = null;
  let mode = 'combined'; // 'combined' | 'cloud' | 'wind'
  let open = false;
  let fieldAcc = 999; // force first step
  let baseDirty = true, baseTimer = 0, panelTimer = 0;
  let overloaded = false; // radar jammed / knocked out (e.g. dev EF6 event) — full map shows "OVERLOADED"

  const stations = [];
  const cells = [];
  const serverRadarCells = new Map();
  const SERVER_CELL_MERGE_DURATION = 10;
  const SERVER_CELL_MERGE_MARGIN = 60;
  const cellByTornado = new WeakMap();
  const firstSeen = new WeakMap();
  const seeds = new WeakMap();
  let seedCounter = 1;
  const contacts = [];
  const hookBlobs = [];
  const pois = { gas: [], repair: [], village: [], lab: [], industrial: [] };
  let detectedCells = [];
  let activityNearby = false;

  // ---------- weather field buffers
  const N = CFG.gridN, M = CFG.imageSize;
  const cloudBuf = new Float32Array(N * N);
  const windBuf = new Float32Array(N * N);
  const windU = new Float32Array(N * N);
  const windV = new Float32Array(N * N);
  const visCBuf = new Float32Array(N * N);
  const visWBuf = new Float32Array(N * N);
  // cached noise (static or slowly refreshed) so the per-cell loop stays cheap
  const nzS = new Float32Array(N * N), texN = new Float32Array(N * N);
  const ambC = new Float32Array(N * N), ambU = new Float32Array(N * N), ambV = new Float32Array(N * N);
  let needStatic = true, noiseRefresh = false, lastNoise = -99;
  let fieldRow = -1, windStale = true, drawAcc = 0, contactAcc = 99;
  const fld = { active: [], tws: [] };

  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const cloudOut = mk(M, M), windOut = mk(M, M);
  const cloudOutCtx = cloudOut.getContext('2d'), windOutCtx = windOut.getContext('2d');
  const cloudSrcImg = cloudOutCtx.createImageData(N, N), windSrcImg = windOutCtx.createImageData(N, N);
  const outImg = cloudOutCtx.createImageData(M, M);

  // =========================================================== stations / coverage
  function refreshStations() {
    stations.length = 0;
    stations.push({ x: vehicle.position.x, z: vehicle.position.z, range: Math.max(20, cfg.getRadarRange()), kind: 'vehicle' });
    for (const p of probeMarkers) {
      if (p.probeType === 'radar' && p.mesh) {
        stations.push({ x: p.mesh.position.x, z: p.mesh.position.z, range: CFG.probeRadarRange, kind: 'probe' });
      }
    }
    for (const [owner, player] of remotePlayers) {
      const position = player.display;
      if ((player.vehicleTier !== 4 && player.vehicleTier !== 6 && player.vehicleTier !== 9) || !position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) continue;
      stations.push({ x: position.x, z: position.z, range: 1000, kind: 'sharedDow6', owner });
    }
  }
  function falloffAt(x, z) {
    let best = 0;
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      const dx = x - s.x, dz = z - s.z;
      const f = 1 / (1 + CFG.falloffK * (dx * dx + dz * dz) / (s.range * s.range));
      if (f > best) best = f;
    }
    return best;
  }

  // =========================================================== storm cells
  function classInfo(t) {
    const info = CLASS_INFO[t.class && t.class.name];
    if (info) return info;
    const s = (t.class && t.class.size) || 1;
    return { sig: clamp(0.2 + 0.16 * s, 0.2, 1), vmax: 60 + 38 * s, cloud: clamp(0.45 + 0.11 * s, 0.4, 1), color: '#ffffff' };
  }
  function spinOf(t) { return t.spinDirection < 0 ? -1 : 1; }
  function seedOf(t) { let s = seeds.get(t); if (!s) { s = seedCounter++ * 1.618; seeds.set(t, s); } return s; }

  function spawnAmbientCell(initial) {
    const ang = Math.random() * TAU;
    const c = {
      ambient: true, tornado: null, seen: true,
      x: worldCenterX + (Math.random() - 0.5) * worldWidth * (initial ? 0.9 : 1.05),
      z: worldCenterZ + (Math.random() - 0.5) * worldDepth * (initial ? 0.9 : 1.05),
      fx: Math.cos(ang), fz: Math.sin(ang), vx: Math.cos(ang) * lerp(1.5, 4, Math.random()), vz: Math.sin(ang) * lerp(1.5, 4, Math.random()),
      radius: lerp(90, 150, Math.random()), peak: lerp(0.5, 0.72, Math.random()), level: initial ? Math.random() * 0.4 : 0, target: 0,
      phase: Math.random() * TAU, period: lerp(80, 200, Math.random()), strength: 0
    };
    cells.push(c);
    return c;
  }
  for (let i = 0; i < CFG.ambientCells; i++) spawnAmbientCell(true);

  function stepCells(dt) {
    for (const c of cells) if (!c.ambient) c.seen = false;
    const cloudCells = [...getServerCells(), ...getVisualClouds()];
    const tornadoesWithRealCloud = new Set();
    for (const s of cloudCells) {
      const linkedIds = s.tornadoIds || (s.tornadoId ? [s.tornadoId] : []);
      for (const id of linkedIds) tornadoesWithRealCloud.add(id);
      const linkedTornado = s.tornadoRef || (s.tornadoId ? tornadoes.find((t) => t.serverId === s.tornadoId) || null : null);
      if (linkedTornado) tornadoesWithRealCloud.add(linkedTornado.serverId || linkedTornado);
      let c = serverRadarCells.get(s.id);
      const fl = Math.hypot(s.dirX, s.dirZ) || 1;
      if (!c) {
        c = {
          ambient: false, serverCell: !s.cloudOnly, cloudOnly: !!s.cloudOnly, tornado: linkedTornado, seen: true,
          x: s.x, z: s.z, fx: s.dirX / fl, fz: s.dirZ / fl, vx: 0, vz: 0,
          radius: s.radius, peak: s.intensity, level: 0, target: 0, strength: 0
        };
        serverRadarCells.set(s.id, c);
        cells.push(c);
      }
      c.seen = true;
      c.tornado = linkedTornado;
      c.cloudOnly = !!s.cloudOnly;
      c.x = s.x; c.z = s.z; c.fx = s.dirX / fl; c.fz = s.dirZ / fl;
      c.radius = s.radius; c.target = s.intensity * (s.cloudOnly ? 1 : 0.9);
    }
    for (const t of tornadoes) {
      if (t.parent || t.state === 'removed') continue;
      // A visible cloud cell is the real radar return. Only synthesize a local
      // tornado echo when no real storm cloud is linked to this tornado.
      if (tornadoesWithRealCloud.has(t.serverId || t)) continue;
      let c = cellByTornado.get(t);
      const info = classInfo(t);
      const dirLen = t.direction ? Math.hypot(t.direction.x, t.direction.y) : 0;
      const fx = dirLen > 1e-3 ? t.direction.x / dirLen : 1, fz = dirLen > 1e-3 ? t.direction.y / dirLen : 0;
      const radius = 90 + t.outerRadius * 1.3;
      if (!c) {
        c = { ambient: false, tornado: t, seen: true, x: t.group.position.x, z: t.group.position.z, fx, fz, vx: 0, vz: 0, radius, peak: info.cloud, level: 0, target: 0, strength: 0 };
        cells.push(c);
        cellByTornado.set(t, c);
      }
      c.tornado = t; c.seen = true; c.radius = radius; c.peak = info.cloud;
      const life = clamp(0.45 + 0.55 * (t.touchdownProgress || 0), 0, 1) * (1 - 0.7 * (t.liftProgress || 0));
      c.target = info.cloud * life;
      c.strength = info.sig * (0.25 + 0.75 * (t.lifecycleStrength || 0));
      const a = 1 - Math.exp(-dt * 1.5);
      c.fx = lerp(c.fx, fx, a); c.fz = lerp(c.fz, fz, a);
      const fl = Math.hypot(c.fx, c.fz) || 1; c.fx /= fl; c.fz /= fl;
      const tx = t.group.position.x + c.fx * radius * 0.3, tz = t.group.position.z + c.fz * radius * 0.3;
      const b = 1 - Math.exp(-dt * 0.9);
      const px = c.x, pz = c.z;
      c.x = lerp(c.x, tx, b); c.z = lerp(c.z, tz, b);
      if (dt > 0) { c.vx = lerp(c.vx, (c.x - px) / dt, 0.2); c.vz = lerp(c.vz, (c.z - pz) / dt, 0.2); }
    }
    // The server removes the smaller cell as soon as two supercells collide.
    // Keep its radar return and blend it into the surviving, larger cell so
    // the map shows the collision instead of an abrupt disappearance.
    for (const c of cells) {
      if (!c.serverCell || c.seen || c.mergeTarget || c.level < 0.03) continue;
      let target = null, bestDistance = Infinity;
      for (const candidate of cells) {
        if (candidate === c || !candidate.serverCell || !candidate.seen || candidate.radius < c.radius * 0.9) continue;
        const distance = Math.hypot(c.x - candidate.x, c.z - candidate.z);
        if (distance <= c.radius + candidate.radius + SERVER_CELL_MERGE_MARGIN && distance < bestDistance) {
          target = candidate;
          bestDistance = distance;
        }
      }
      if (target) {
        c.mergeTarget = target;
        c.mergeElapsed = 0;
      }
    }

    for (let i = cells.length - 1; i >= 0; i--) {
      const c = cells[i];
      if (c.ambient) {
        c.x += c.vx * dt; c.z += c.vz * dt;
        c.target = c.peak * (0.55 + 0.45 * Math.sin(time * TAU / c.period + c.phase));
        if (c.x < worldBounds.minX - c.radius || c.x > worldBounds.maxX + c.radius ||
            c.z < worldBounds.minZ - c.radius || c.z > worldBounds.maxZ + c.radius) {
          cells.splice(i, 1); spawnAmbientCell(false); continue;
        }
      } else if (!c.seen) {
        c.tornado = null; c.target = 0;
        if (c.mergeTarget) {
          if (!cells.includes(c.mergeTarget)) c.mergeTarget = null;
          else {
            c.mergeElapsed += dt;
            const progress = clamp(c.mergeElapsed / SERVER_CELL_MERGE_DURATION, 0, 1);
            const eased = progress * progress * (3 - 2 * progress);
            c.x = lerp(c.x, c.mergeTarget.x, Math.min(1, dt * 1.5));
            c.z = lerp(c.z, c.mergeTarget.z, Math.min(1, dt * 1.5));
            c.level *= Math.exp(-dt / Math.max(0.01, SERVER_CELL_MERGE_DURATION * (1 - eased * 0.55)));
            if (progress >= 1 || c.level < 0.02) { cells.splice(i, 1); continue; }
          }
        } else {
          c.x += c.vx * dt; c.z += c.vz * dt;
        }
        if (c.level < 0.02) { cells.splice(i, 1); continue; }
      }
      const rate = c.target > c.level ? 1 / 3 : 1 / 6;
      c.level += (c.target - c.level) * (1 - Math.exp(-dt * rate));
    }
    for (const [id, c] of serverRadarCells) if (!cells.includes(c)) serverRadarCells.delete(id);
    // hook echo blobs (EF2+ mesocyclone signature)
    hookBlobs.length = 0;
    for (const c of cells) {
      const t = c.tornado;
      if (!t || c.level < 0.3 || classInfo(t).sig < 0.5) continue;
      const spin = spinOf(t);
      const hookR = t.dangerRadius * 1.15 + 18;
      const a0 = Math.atan2(-c.fz, -c.fx);
      for (let i = 0; i < 7; i++) {
        const f = i / 6;
        const a = a0 + spin * f * 4.2 + time * 0.12 * spin;
        const rad = hookR * (1 - 0.35 * f);
        hookBlobs.push({
          x: t.group.position.x + Math.cos(a) * rad, z: t.group.position.z + Math.sin(a) * rad,
          ir: 1 / ((0.32 - 0.18 * f) * hookR + 10), i: c.level * (0.95 - 0.35 * f)
        });
      }
    }
  }

  // =========================================================== weather field
  function vortexSpeed(tw, r) {
    if (r < tw.Rc) return tw.vmax * r / tw.Rc;
    return tw.vmax * Math.pow(tw.Rc / r, 0.85) * (1 - smoothstep(tw.outer * 1.4, tw.outer * 3.4, r));
  }
  function ringRadius(tw, mph) {
    if (vortexSpeed(tw, tw.Rc) < mph) return 0;
    let lo = tw.Rc, hi = tw.outer * 3.4;
    for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (vortexSpeed(tw, mid) > mph) lo = mid; else hi = mid; }
    return lo;
  }
  function tornadoWind(t) {
    const info = classInfo(t);
    return {
      x: t.group.position.x, z: t.group.position.z,
      Rc: Math.max((t.coreRadius || 10) * 1.7, 14), outer: t.outerRadius || 60,
      vmax: info.vmax * (0.25 + 0.75 * (t.lifecycleStrength || 0)), spin: spinOf(t)
    };
  }

  // Field recompute is sliced: prepField() once, fieldRows() a few rows per frame, finishField() at the end.
  function prepField() {
    fld.active.length = 0; fld.tws.length = 0;
    for (const c of cells) {
      if (c.level < 0.01) continue;
      fld.active.push({ x:c.x,z:c.z,fx:c.fx,fz:c.fz,ia:1/(c.radius*(c.cloudOnly?1:1.3)),ib:1/(c.radius*(c.cloudOnly?1:0.85)),R:c.radius,level:c.level,spin:c.tornado?spinOf(c.tornado):1,ambient:c.ambient,cloudOnly:c.cloudOnly,wide:!!c.tornado });    
    }
    for (const t of tornadoes) if (t.state !== 'removed') fld.tws.push(tornadoWind(t));
    noiseRefresh = time - lastNoise > CFG.noiseRefresh;
  }
  function fieldRows(j0, j1) {
    const active = fld.active, tws = fld.tws;
    const invN = 1 / N, t = time;
    for (let j = j0; j < j1; j++) {
      for (let i = 0; i < N; i++) {
        const idx = j * N + i;
        const x = worldBounds.minX + (i + 0.5) * invN * worldWidth;
        const z = worldBounds.maxZ - (j + 0.5) * invN * worldDepth;
        if (needStatic) { nzS[idx] = vnoise(x * 0.05, z * 0.05, 9); texN[idx] = fbm(x * 0.02, z * 0.02, 11, 3); }
        if (needStatic || noiseRefresh) {
          ambC[idx] = clamp((fbm(x * 0.0045 + t * 0.004, z * 0.0045 - t * 0.003, 3, 3) - 0.45) * 1.6, 0, 0.3);
          const wn = fbm(x * 0.003 - t * 0.005, z * 0.003 + t * 0.004, 7, 2);
          const ang = 0.9 + 0.4 * Math.sin(t * 0.02) + (wn - 0.5) * 0.9;
          const spd = 5 + 14 * fbm(x * 0.006 + 5, z * 0.006 - t * 0.006, 21, 2);
          ambU[idx] = Math.cos(ang) * spd; ambV[idx] = Math.sin(ang) * spd;
        }

        // ---- cloud density
        let c = ambC[idx];
        for (let k = 0; k < active.length; k++) {
          const a = active[k];
          const dx = x - a.x, dz = z - a.z;
          const along = (dx * a.fx + dz * a.fz) * a.ia, across = (-dx * a.fz + dz * a.fx) * a.ib;
          const r2 = along * along + across * across;
          const s2 = a.wide ? OUTER_SPREAD * OUTER_SPREAD : 1;
          if (r2 > 6 * s2) continue;
          let v = a.level * Math.exp(-2.2 * r2);
          if (a.wide) v = Math.max(v, 0.6 * a.level * Math.exp(-2.2 * r2 / s2));   // outer cloud deck
          c = c + v - c * v;
        }
        for (let k = 0; k < hookBlobs.length; k++) {
          const h = hookBlobs[k];
          const dx = (x - h.x) * h.ir, dz = (z - h.z) * h.ir;
          const r2 = dx * dx + dz * dz;
          if (r2 > 6) continue;
          const v = h.i * Math.exp(-2.2 * r2);
          c = c + v - c * v;
        }
        if (c > 0.05) c = clamp(c * (0.72 + 0.56 * texN[idx]), 0, 1);

        // ---- wind density (mph)
        let u = ambU[idx], v = ambV[idx], labRotationSignal = 0;
        for (let k = 0; k < active.length; k++) {
          const a = active[k];
          if (a.cloudOnly) continue;
          const dx = x - a.x, dz = z - a.z;
          const d2 = (dx * dx + dz * dz) / (a.R * a.R * 1.5625);
          if (d2 > 5) continue;
          const g = a.level * Math.exp(-1.6 * d2);
          if (a.ambient) labRotationSignal = Math.max(labRotationSignal, g);
          const d = Math.sqrt(dx * dx + dz * dz) + 0.001;
          u += (-dx / d) * 28 * g + a.spin * (-dz / d) * 14 * g;
          v += (-dz / d) * 28 * g + a.spin * (dx / d) * 14 * g;
        }
        for (let k = 0; k < tws.length; k++) {
          const w = tws[k];
          const dx = x - w.x, dz = z - w.z;
          const r2 = dx * dx + dz * dz;
          const lim = w.outer * 3.4;
          if (r2 > lim * lim) continue;
          const r = Math.sqrt(r2) + 0.001;
          const vt = vortexSpeed(w, r);
          u += w.spin * (-dz / r) * vt - (dx / r) * vt * 0.3;
          v += w.spin * (dx / r) * vt - (dz / r) * vt * 0.3;
        }
        let sp = Math.hypot(u, v);
        const boost = 1 + 0.35 * c * c;
        u *= boost; v *= boost; sp *= boost;
        windU[idx] = u; windV[idx] = v; windBuf[idx] = sp; cloudBuf[idx] = c;

        
        // ---- independent lab feed + local radar visibility
        const F = falloffAt(x, z);
        const edge = 1 - F, nz = nzS[idx];

        // Vehicle/probe radar: retain existing range-based detection.
        const sigC = c * F * (1 + (nz - 0.5) * 0.9 * edge);
        const retW = Math.min(1, 0.45 + 0.55 * Math.min(1, Math.max(c * 1.2, sp / 90)));
        const sigW = retW * F * (1 + (nz - 0.5) * 0.6 * edge);
        const localCloudVis = smoothstep(CFG.visFloor, CFG.visFull, sigC);
        const localWindVis = smoothstep(CFG.visFloor, CFG.visFull, sigW);

        // Lab radar: faint, map-wide weather activity, independent of stations.
        const labCloudVis = smoothstep(CFG.labCloudFloor, CFG.labCloudFull, c) * CFG.labOpacity;
        const labWindVis = smoothstep(CFG.labWindFloor, CFG.labWindFull, sp) * CFG.labOpacity;
        const labRotationVis = smoothstep(0.04, 0.30, labRotationSignal) * CFG.labRotationOpacity;

        visCBuf[idx] = Math.max(localCloudVis, labCloudVis);
        visWBuf[idx] = Math.max(localWindVis, labWindVis, labRotationVis);
      }
    }
  }
  function finishField() {
    if (needStatic) needStatic = false;
    if (noiseRefresh) { noiseRefresh = false; lastNoise = time; }
    const cd = cloudSrcImg.data, wd = windSrcImg.data;
    for (let p = 0; p < N * N; p++) {
      const o = p * 4;
      cd[o] = cloudBuf[p] * 255; cd[o + 1] = visCBuf[p] * 255; cd[o + 2] = 0; cd[o + 3] = 255;
      wd[o] = clamp(windBuf[p] / WIND_MAX_MPH, 0, 1) * 255; wd[o + 1] = visWBuf[p] * 255; wd[o + 2] = 0; wd[o + 3] = 255;
    }
    palettize(cloudSrcImg, cloudOutCtx, CLOUD_LUT);    // needed by the minimap, always
    // wind image is only used by the WIND view of the full radar: skip unless it is being shown
    if (open && mode === 'wind') { palettize(windSrcImg, windOutCtx, WIND_LUT); windStale = false; }
    else windStale = true;
  }
  function palettize(srcImg, outCtx, lut) {
    const inD = srcImg.data;
    const od = outImg.data;
    const scale = N / M;
    for (let y = 0; y < M; y++) {
      const sy = Math.max(0, (y + 0.5) * scale - 0.5);
      const y0 = Math.min(N - 1, Math.floor(sy)), y1 = Math.min(N - 1, y0 + 1), fy = sy - y0;
      for (let x = 0; x < M; x++) {
        const sx = Math.max(0, (x + 0.5) * scale - 0.5);
        const x0 = Math.min(N - 1, Math.floor(sx)), x1 = Math.min(N - 1, x0 + 1), fx = sx - x0;
        const i00 = (y0 * N + x0) * 4, i10 = (y0 * N + x1) * 4;
        const i01 = (y1 * N + x0) * 4, i11 = (y1 * N + x1) * 4;
        const p = (y * M + x) * 4;
        const r0 = inD[i00] + (inD[i10] - inD[i00]) * fx;
        const r1 = inD[i01] + (inD[i11] - inD[i01]) * fx;
        const g0 = inD[i00 + 1] + (inD[i10 + 1] - inD[i00 + 1]) * fx;
        const g1 = inD[i01 + 1] + (inD[i11 + 1] - inD[i01 + 1]) * fx;
        const li = Math.round(r0 + (r1 - r0) * fy) * 4;
        const visibility = (g0 + (g1 - g0) * fy) / 255;
        od[p] = lut[li]; od[p + 1] = lut[li + 1]; od[p + 2] = lut[li + 2];
        od[p + 3] = lut[li + 3] * visibility;
      }
    }
    outCtx.putImageData(outImg, 0, 0);
  }
  function sampleGrid(x, z) {
    const i = Math.floor(((x - worldBounds.minX) / worldWidth) * N);
    const j = Math.floor(((worldBounds.maxZ - z) / worldDepth) * N);
    if (i < 0 || j < 0 || i >= N || j >= N) return -1;
    return j * N + i;
  }

  // =========================================================== contacts (what the radar can see)
  function computeContacts() {
    contacts.length = 0;
    const px = vehicle.position.x, pz = vehicle.position.z;
    for (const t of tornadoes) {
      if (t.parent || t.state === 'removed') continue;
      const info = classInfo(t);
      const tx = t.group.position.x, tz = t.group.position.z;
      const strength = info.sig * (0.25 + 0.75 * (t.lifecycleStrength || 0));
      const signal = strength * falloffAt(tx, tz);
      if (signal < CFG.detectSignal) continue;
      const identified = signal >= CFG.identifySignal;
      const seed = seedOf(t);
      const amp = lerp(45, 5, smoothstep(CFG.detectSignal, 0.5, signal));
      const jx = amp * Math.sin(time * 0.37 + seed * 7), jz = amp * Math.cos(time * 0.29 + seed * 1.7);
      if (!firstSeen.has(t)) firstSeen.set(t, time);
      const dirLen = t.direction ? Math.hypot(t.direction.x, t.direction.y) : 0;
      contacts.push({
        tornado: t, x: tx + jx, z: tz + jz, trueX: tx, trueZ: tz, signal, identified,
        name: identified ? (t.class.displayName || t.class.name) : 'EF?', color: identified ? info.color : '#dfe8ee',
        dangerR: identified ? t.dangerRadius : Math.max(t.dangerRadius, 60) * (0.8 + 0.4 * Math.sin(seed)),
        dirX: dirLen > 1e-3 ? t.direction.x / dirLen : 0, dirZ: dirLen > 1e-3 ? t.direction.y / dirLen : 0,
        age: time - firstSeen.get(t), dist: Math.hypot(tx - px, tz - pz), tw: tornadoWind(t)
      });
    }
    detectedCells = [];
    activityNearby = contacts.some(c => c.dist < minimapRange * 1.5);
    for (const c of cells) {
      if (c.cloudOnly) continue;
      if (c.level < CFG.stormCellMinLevel) continue;
      if (c.level * falloffAt(c.x, c.z) < 0.13) continue;
      detectedCells.push(c);
      if (Math.hypot(c.x - px, c.z - pz) < minimapRange * 1.5) activityNearby = true;
    }
  }

  // =========================================================== DOM
  const CSS = `
#radarOverlay{position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 40%,rgba(5,8,10,.55),rgba(2,4,5,.84));backdrop-filter:blur(3px);overflow:auto;font-family:'Barlow','Segoe UI',Arial,sans-serif;color:#e8e5d8;--radar-steel:#232c31;--radar-galv:#b2b9be;--radar-yellow:#e0b62d;--radar-amber:#ffb52e}
#radarOverlay.hidden{display:none}
.rdr-shell{display:flex;gap:14px;padding:18px 20px;max-width:98vw}
.rdr-shell.rdr-portrait{flex-direction:column;align-items:center}
.rdr-shell canvas.rdr-main{display:block;border:5px solid #101518;border-radius:3px;background:#04090d;box-shadow:inset 0 0 0 1px #69747a,0 0 0 1px #080a0b,0 3px 8px #090b0c;flex:none}
.rdr-panel{width:300px;flex:none;display:flex;flex-direction:column;gap:7px;font:500 12px/1.1 'Barlow Condensed','Arial Narrow',sans-serif;overflow-y:auto;overflow-x:hidden}
.rdr-portrait .rdr-panel{width:min(94vw,560px)}
.rdr-head{position:relative;display:flex;align-items:center;justify-content:space-between;margin:0 0 5px;padding:0 0 14px;border-bottom:0}
.rdr-head::after{content:'';position:absolute;left:0;right:0;bottom:0;height:6px;background:repeating-linear-gradient(-45deg,#15130c 0 5px,#e0b62d 5px 10px);border:1px solid #060808;box-shadow:0 1px 0 rgba(255,255,255,.1)}
.rdr-title{font:400 20px/1 'Saira Stencil One','Barlow Condensed',sans-serif;letter-spacing:.06em;color:#e8e5d8;text-shadow:0 1px 0 rgba(0,0,0,.85)}
.rdr-close{padding:6px 12px;background:linear-gradient(180deg,#424d54,#1e2529);border:1px solid #060808;color:#e8e5d8;border-radius:3px;cursor:pointer;font:600 13px/1 'Barlow Condensed',sans-serif;box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 2px 4px rgba(0,0,0,.5)}
.rdr-close:hover{color:#fff3cf;background:linear-gradient(180deg,#4a565d,#273137)}
[data-r="clearRoute"]{flex:0 0 auto;align-self:flex-start;margin-top:auto;padding:7px 12px;background:linear-gradient(180deg,#c83a3a,#781c24);border:1px solid #320b10;color:#fff0f0;border-radius:3px;cursor:pointer;font:700 12px/1 'Barlow Condensed',sans-serif;letter-spacing:.06em;box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 2px 4px rgba(0,0,0,.45)}
.rdr-status{padding:7px 8px;border-radius:3px;font-weight:700;letter-spacing:.08em;text-align:center;border:1px solid;font-size:12px;text-shadow:0 1px 2px #000}
.rdr-status.ok{color:#7fe3a8;border-color:rgba(127,227,168,.4);background:rgba(127,227,168,.08)}
.rdr-status.watch{color:#ffd24d;border-color:rgba(255,210,77,.5);background:rgba(255,210,77,.10)}
.rdr-status.warn{color:#ff9d3d;border-color:rgba(255,157,61,.6);background:rgba(255,157,61,.12)}
.rdr-status.danger{color:#fff;border-color:#ff4d4d;background:rgba(255,60,60,.35);animation:rdrBlink .7s steps(2) infinite}
@keyframes rdrBlink{50%{background:rgba(255,60,60,.1)}}
.rdr-modes{display:flex;gap:5px;padding:5px;background:rgba(0,0,0,.28);border:1px solid #111719;box-shadow:inset 0 2px 5px #090b0c}
.rdr-modes button{flex:1;padding:7px 3px;background:linear-gradient(180deg,#3d484f,#232b30);border:1px solid #070909;color:#e8e5d8;border-radius:3px;cursor:pointer;font:600 12px/1 'Barlow Condensed',sans-serif;letter-spacing:.06em;box-shadow:inset 0 1px 0 rgba(255,255,255,.15),0 2px 3px rgba(0,0,0,.55)}
.rdr-modes button:hover{background:linear-gradient(180deg,#48555d,#2a343a);color:#fff3cf}
.rdr-modes button.on{background:linear-gradient(180deg,#d9b32c,#a77d12);color:#17140a;border-color:#59460e;box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 0 0 1px #080a0b}
.rdr-sec{border-top:1px solid rgba(178,185,190,.25);padding-top:5px}
.rdr-sec h4{margin:0 0 4px;font:600 11px/1 'Barlow Condensed',sans-serif;letter-spacing:.08em;color:#e0b62d;display:flex;justify-content:space-between;font-weight:700;text-shadow:0 1px #000}
.rdr-sec h4 i{font-style:normal;color:#b2b9be;font-weight:500;letter-spacing:.03em}
.rdr-bar{display:flex;height:12px;border:1px solid rgba(255,255,255,.2)}
.rdr-bar span{flex:1}
.rdr-lbls{display:flex;font-size:8px;color:#8fb0c0;margin-top:2px;letter-spacing:.3px}
.rdr-lbls span{flex:1;text-align:center}
.rdr-ef{display:grid;grid-template-columns:repeat(6,1fr);gap:3px}
.rdr-ef div{text-align:center;padding:3px 0;border:1px solid rgba(255,255,255,.15);border-radius:3px;background:#0b141c}
.rdr-ef b{display:block;font-size:14px;color:#fff}
.rdr-ef span{font-size:8px;letter-spacing:.5px}
.rdr-row{display:flex;justify-content:space-between;margin:2px 0}
.rdr-row b{color:#ffb52e;font-weight:600;text-shadow:0 0 7px rgba(255,181,46,.35)}
.rdr-big{display:inline-flex;align-items:center;min-width:42px;padding:2px 8px;border:1px solid #000;border-radius:3px;background:linear-gradient(180deg,rgba(255,255,255,.08),transparent 42%),#0b0e0c;color:#ffb52e;font:600 22px/1.15 'Barlow Condensed',sans-serif;font-variant-numeric:tabular-nums;text-shadow:0 0 7px rgba(255,181,46,.45);box-shadow:inset 0 2px 6px #000,0 1px 0 rgba(255,255,255,.14)}
.rdr-key{display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;font:500 11px/1.2 'Barlow Condensed',sans-serif;color:#c3c8c4}
#radarMiniLegend{position:fixed;display:none;flex-direction:column;align-items:center;background:rgba(10,14,18,.72);border:1px solid rgba(255,255,255,.15);border-radius:8px;padding:6px 8px;font-family:sans-serif;color:#e8e8e8;z-index:40;pointer-events:none}
`;

  const overlay = document.createElement('div');
  overlay.id = 'radarOverlay';
  overlay.className = 'hidden';
  overlay.innerHTML = `
<div class="rdr-shell plate">
  <canvas class="rdr-main"></canvas>
  <div class="rdr-panel">
    <div class="rdr-head"><span class="rdr-title">STORM RADAR · CLICK MAP TO ROUTE</span><button class="rdr-close" type="button">&#10005;</button></div>
    <div class="rdr-status ok" data-r="status">NO ACTIVE STORMS</div>
    <div class="rdr-modes">
      <button type="button" data-mode="combined" class="on">COMBINED</button>
      <button type="button" data-mode="cloud">CLOUD</button>
      <button type="button" data-mode="wind">WIND</button>
    </div>
    <div class="rdr-sec"><h4>CLOUD DENSITY <i>Low &rarr; High</i></h4><div class="rdr-bar" data-r="cloudBar"></div><div class="rdr-lbls" data-r="cloudLbl"></div></div>
    <div class="rdr-sec"><h4>WIND DENSITY <i>Low &rarr; Extreme</i></h4><div class="rdr-bar" data-r="windBar"></div><div class="rdr-lbls" data-r="windLbl"></div></div>
    <div class="rdr-sec"><h4>TORNADOES <i data-r="torTotal">0</i></h4><div class="rdr-ef" data-r="ef"></div></div>
    <div class="rdr-sec"><h4>STORM CELLS</h4>
      <div class="rdr-row"><span class="rdr-big" data-r="cells">0</span><span>PEAK <b data-r="peak">--</b></span></div></div>
    <div class="rdr-sec"><h4>RADAR</h4>
      <div class="rdr-row"><span>STATION</span><b data-r="station">--</b></div>
      <div class="rdr-row"><span>RANGE</span><b data-r="range">--</b></div>
      <div class="rdr-row"><span>REMOTE PROBES</span><b data-r="probes">0</b></div></div>
    <div class="rdr-sec"><h4>POSITION</h4>
      <div class="rdr-row"><span>HEADING</span><b data-r="hdg">--</b></div>
      <div class="rdr-row"><span>X / Z</span><b data-r="pos">--</b></div>
      <div class="rdr-row"><span>NEAREST</span><b data-r="near">--</b></div></div>
    <div class="rdr-sec"><h4>KEY</h4><div class="rdr-key">
      <span>&#9650; You (heading)</span><span>&#9679; Tornado (EF)</span>
      <span>&#9671; Rotation only</span><span>&#9632; Fuel station</span>
      <span>&#9670; Repair shop</span><span>&#9678; Radar probe</span></div></div>
    <button data-r="clearRoute" type="button">CLEAR ROUTE</button>
  </div>
</div>`;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  (document.getElementById('stormHud') || document.body).appendChild(overlay);
  // remove the old full map if it is still in index.html
  const oldFull = document.getElementById('fullMap');
  if (oldFull) oldFull.remove();

  const $ = (k) => overlay.querySelector(`[data-r="${k}"]`);
  const shell = overlay.querySelector('.rdr-shell');
  const panelEl = overlay.querySelector('.rdr-panel');
  const canvas = overlay.querySelector('canvas.rdr-main');
  const clearRouteButton = overlay.querySelector('[data-r="clearRoute"]');
  const ctx = canvas.getContext('2d');
  const baseCanvas = mk(4, 4), baseCtx = baseCanvas.getContext('2d');
  const ui = { status: $('status'), torTotal: $('torTotal'), ef: $('ef'), cells: $('cells'), peak: $('peak'), station: $('station'), range: $('range'), probes: $('probes'), hdg: $('hdg'), pos: $('pos'), near: $('near') };

  // legends (discrete swatches like a real radar key)
  function fillLegend(bar, lbl, bands, mids, colorFn) {
    bands.forEach((b, i) => {
      const s = document.createElement('span');
      const c = colorFn(mids[i]);
      s.style.background = i === 0 ? '#0a141c' : rgba(c, 1);
      bar.appendChild(s);
      const l = document.createElement('span'); l.textContent = b.name; lbl.appendChild(l);
    });
  }
  fillLegend($('cloudBar'), $('cloudLbl'), CLOUD_BANDS, [0.05, 0.22, 0.42, 0.64, 0.88], cloudColor);
  fillLegend($('windBar'), $('windLbl'), WIND_BANDS, [10, 32, 60, 92, 140], windColor);
  const efCells = {};
  for (const n of [...EF_ORDER, 'EF?']) {
    const d = document.createElement('div');
    const col = n === 'EF?' ? '#dfe8ee' : CLASS_INFO[n].color;
    d.innerHTML = `<b style="color:${col}">0</b><span>${n}</span>`;
    ui.ef.appendChild(d);
    efCells[n] = d.firstChild;
  }
  const modeBtns = overlay.querySelectorAll('.rdr-modes button');
  modeBtns.forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); setMode(b.dataset.mode); }));
  overlay.querySelector('.rdr-close').addEventListener('click', (e) => { e.stopPropagation(); close(); });
  clearRouteButton.addEventListener('click', (e) => { e.stopPropagation(); cfg.onClearWaypoint?.(); });
  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    const S = canvas.width, k = S / worldDepth, mapWidth = worldWidth * k, left = (S - mapWidth) / 2;
    const border = 5;
    const px = (event.clientX - rect.left - border) * S / (rect.width - border * 2);
    const py = (event.clientY - rect.top - border) * S / (rect.height - border * 2);
    const x = (px - left) / k + worldBounds.minX;
    const z = py / k + worldBounds.minZ;
    if (x < worldBounds.minX || x > worldBounds.maxX || z < worldBounds.minZ || z > worldBounds.maxZ) return;
    cfg.onMapClick?.({ x, z });
  });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  window.addEventListener('keydown', (e) => { if (e.code === 'Escape') close(); });
  window.addEventListener('resize', () => { if (open) layout(); positionMiniLegend(); });

  function setMode(m) {
    mode = m;
    modeBtns.forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  }
  function layout() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const portrait = vw < 860 || vh > vw * 1.1;
    shell.classList.toggle('rdr-portrait', portrait);
    let size = portrait ? Math.min(vw * 0.94 - 20, vh * 0.56) : Math.min(vh * 0.94 - 20, vw * 0.97 - 24 - 300 - 14);
    size = Math.max(240, Math.floor(size));
    canvas.style.width = size + 'px'; canvas.style.height = size + 'px';
    panelEl.style.maxHeight = portrait ? '' : size + 'px';
    const px = Math.min(1000, Math.round(size * Math.min(window.devicePixelRatio || 1, 1.5)));
    if (canvas.width !== px) { canvas.width = px; canvas.height = px; baseCanvas.width = px; baseCanvas.height = px; baseDirty = true; }
  }
  function openRadar() { open = true; overlay.classList.remove('hidden'); layout(); baseDirty = true; panelTimer = 99; }
  function close() { open = false; overlay.classList.add('hidden'); }
  function toggle() { open ? close() : openRadar(); }

  // =========================================================== basemap (dimmed so weather reads)
  function renderBase() {
    const S = baseCanvas.width, k = S / worldDepth, c = baseCtx;
    const mapWidth = worldWidth * k, left = (S - mapWidth) / 2;
    const X = (x) => left + (x - worldBounds.minX) * k;
    const Y = (z) => (z - worldBounds.minZ) * k;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#071410'; c.fillRect(0, 0, S, S);
    c.strokeStyle = 'rgba(120,200,220,0.07)'; c.lineWidth = 1;
    c.beginPath();
    for (let x = Math.ceil(worldBounds.minX / 100) * 100; x <= worldBounds.maxX; x += 100) {
      c.moveTo(X(x), Y(worldBounds.maxZ)); c.lineTo(X(x), Y(worldBounds.minZ));
    }
    for (let z = Math.ceil(worldBounds.minZ / 100) * 100; z <= worldBounds.maxZ; z += 100) {
      c.moveTo(X(worldBounds.minX), Y(z)); c.lineTo(X(worldBounds.maxX), Y(z));
    }
    c.stroke();
    if (waterFeatures.riverCenterline?.length) {
      c.save();
      c.beginPath();
      waterFeatures.riverCenterline.forEach((point, index) => {
        if (index === 0) c.moveTo(X(point.x), Y(point.z));
        else c.lineTo(X(point.x), Y(point.z));
      });
      c.strokeStyle = '#236c80';
      c.lineWidth = waterFeatures.riverHalfWidth * 2 * k;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.stroke();
      if (waterFeatures.lake) {
        c.beginPath();
        c.ellipse(
          X(waterFeatures.lake.centerX),
          Y(waterFeatures.lake.centerZ),
          waterFeatures.lake.radiusX * k,
          waterFeatures.lake.radiusZ * k,
          0, 0, TAU
        );
        c.fillStyle = '#236c80';
        c.fill();
      }
      c.restore();
    }
    // roads (arterials full length, others stop at last intersection - matches 3D)
    const rw = Math.max(2.5, roadLayout.halfWidth * 2 * k);
    for (const region of cityRegions) for (let i = -roadLayout.count; i <= roadLayout.count; i++) {
      const o = i * roadLayout.spacing, cx = region.centerX || 0, cz = region.centerZ || 0;
      const ao = Math.abs(o), art = ao < 0.01 || Math.abs(ao - 150) < 0.01;
      const half = art ? roadLayout.length / 2 : roadLayout.count * roadLayout.spacing + roadLayout.halfWidth;
      c.strokeStyle = '#1d2a33'; c.lineWidth = rw + sidewalk * 2 * k; c.lineCap = 'butt';
      c.beginPath();
      c.moveTo(X(cx - half), Y(cz + o)); c.lineTo(X(cx + half), Y(cz + o));
      c.moveTo(X(cx + o), Y(cz - half)); c.lineTo(X(cx + o), Y(cz + half)); c.stroke();
      c.strokeStyle = '#2b3b46'; c.lineWidth = rw;
      c.beginPath();
      c.moveTo(X(cx - half), Y(cz + o)); c.lineTo(X(cx + half), Y(cz + o));
      c.moveTo(X(cx + o), Y(cz - half)); c.lineTo(X(cx + o), Y(cz + half)); c.stroke();
    }
    // ring road, bypass loop, ramps
    c.lineCap = 'butt';
    for (const l of mapLines) {
      c.beginPath(); c.moveTo(X(l.ax), Y(l.az)); c.lineTo(X(l.bx), Y(l.bz));
      if (l.dirt) {
        c.lineCap = 'round';
        c.strokeStyle = '#2b261f'; c.lineWidth = Math.max(4, l.w * k + 2); c.stroke();
        c.strokeStyle = '#756448'; c.lineWidth = Math.max(2.5, l.w * k); c.stroke();
        c.lineCap = 'butt';
      } else if (l.kind === 'bypass') {
        c.strokeStyle = '#4a4433'; c.lineWidth = Math.max(3, l.w * k + 2); c.stroke();
        c.strokeStyle = '#8a8266'; c.lineWidth = Math.max(2, l.w * k); c.stroke();
      } else if (l.kind === 'ramp') {
        c.strokeStyle = '#6f6852'; c.lineWidth = Math.max(2, l.w * k); c.stroke();
      } else {
        c.strokeStyle = '#2b3b46'; c.lineWidth = Math.max(1.5, l.w * k); c.stroke();
      }
    }
    // buildings
    c.fillStyle = '#3a4954'; c.strokeStyle = '#526572'; c.lineWidth = 1;
    for (const s of structures) {
      if (s.type !== 'building' || s.destroyed || !s.object) continue;
      const d = s.object.userData && s.object.userData.dimensions;
      const bw = Math.max(3, ((d && d.width) || 8) * k), bd = Math.max(3, ((d && d.depth) || 8) * k);
      c.save(); c.translate(X(s.object.position.x), Y(s.object.position.z)); c.rotate(-(s.object.rotation ? s.object.rotation.y : 0));
      c.fillRect(-bw / 2, -bd / 2, bw, bd); c.strokeRect(-bw / 2, -bd / 2, bw, bd); c.restore();
    }
    c.fillStyle='#665b32';
    for(const f of farmPlots){
      if(!f.center)continue;
      const x=X(f.center.x),y=Y(f.center.y),w=Math.max(4,f.width*k),h=Math.max(4,f.depth*k);
      c.save();
      c.translate(x,y);
      c.rotate(-(f.rotation||0));
      c.fillRect(-w/2,-h/2,w,h);
      c.restore();
    }
    // Fields are painted after the road layer, so redraw dirt access lanes on
    // top to keep farm tracks visible where their edges meet or cross plots.
    c.save();
    c.lineCap = 'round';
    for (const l of mapLines) {
      if (!l.dirt) continue;
      c.beginPath(); c.moveTo(X(l.ax), Y(l.az)); c.lineTo(X(l.bx), Y(l.bz));
      c.strokeStyle = '#2b261f'; c.lineWidth = Math.max(4, l.w * k + 2); c.stroke();
      c.strokeStyle = '#756448'; c.lineWidth = Math.max(2.5, l.w * k); c.stroke();
    }
    c.restore();
    for(const t of waterTanks){
      if(!t.group)continue;
      c.fillStyle='#b9d6d6';
      c.beginPath();
      c.arc(X(t.group.position.x),Y(t.group.position.z),Math.max(2,3*k),0,TAU);
      c.fill();
    }
     // windmills
    c.strokeStyle = '#dff3ff'; c.fillStyle = '#dff3ff'; c.lineWidth = 1.2;
    for (const w of windmills) {
      if (w.destroyed || !w.group) continue;
      const wx = X(w.group.position.x), wy = Y(w.group.position.z);
      c.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i * TAU) / 3 - Math.PI / 2;
        c.moveTo(wx, wy); c.lineTo(wx + Math.cos(a) * 5, wy + Math.sin(a) * 5);
      }
      c.stroke();
      c.beginPath(); c.arc(wx, wy, 1.4, 0, TAU); c.fill();
    }
    // faint scan lines, baked in once per basemap redraw
    c.fillStyle = 'rgba(0,0,0,0.13)';
    for (let y = 0; y < S; y += 4) c.fillRect(0, y, S, 1);
    baseDirty = false; baseTimer = 0;
  }

  // =========================================================== wind flow streaks
  const parts = [];
  for (let i = 0; i < CFG.particles; i++) parts.push({ x: 0, z: 0, life: 0, max: 1 });
  function respawn(p) {
    for (let tries = 0; tries < 4; tries++) {
      const x = worldBounds.minX + Math.random() * worldWidth;
      const z = worldBounds.minZ + Math.random() * worldDepth;
      const idx = sampleGrid(x, z);
      if (idx < 0 || visWBuf[idx] < 0.3 || windBuf[idx] < 15) continue;
      p.x = x; p.z = z; p.max = lerp(1.2, 3, Math.random()); p.life = p.max; return;
    }
    p.life = 0; p.max = 0.3;
  }
  function stepParticles(dt) {
    for (const p of parts) {
      p.life -= dt;
      if (p.life <= 0) { respawn(p); continue; }
      const idx = sampleGrid(p.x, p.z);
      if (idx < 0 || visWBuf[idx] < 0.2) { p.life = 0; continue; }
      p.x += windU[idx] * 0.6 * dt; p.z += windV[idx] * 0.6 * dt;
    }
  }

  // =========================================================== full radar drawing
  function setCachedFont(c, font) {
    if (c.font !== font) c.font = font;
  }
  function halo(c, text, x, y, fs, color, align) {
    setCachedFont(c, `700 ${fs}px ui-monospace, Menlo, Consolas, monospace`);
    c.textAlign = align || 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = 'rgba(2,8,12,0.9)'; c.strokeText(text, x, y);
    c.fillStyle = color; c.fillText(text, x, y);
  }
  function arrowTri(c, x, y, nx, ny, len, wid, color) {
    const bx = x - nx * len, by = y - ny * len;
    c.beginPath(); c.moveTo(x, y); c.lineTo(bx - ny * wid, by + nx * wid); c.lineTo(bx + ny * wid, by - nx * wid); c.closePath();
    c.fillStyle = color; c.fill();
  }
  function drawFuelIcon(c, x, y, r) {
    c.save(); c.translate(x, y);
    c.fillStyle = '#ffb02e'; c.strokeStyle = '#1a1200'; c.lineWidth = 1;
    c.beginPath(); c.rect(-r, -r, r * 2, r * 2); c.fill(); c.stroke();
    c.fillStyle = '#1a1200'; c.fillRect(-r * 0.5, -r * 0.65, r * 0.75, r * 0.6); c.fillRect(-r * 0.5, r * 0.1, r * 0.75, r * 0.5);
    c.restore();
  }
  function drawRepairIcon(c, x, y, r) {
    c.save(); c.translate(x, y); c.rotate(Math.PI / 4);
    c.fillStyle = '#48d1ff'; c.strokeStyle = '#001a24'; c.lineWidth = 1;
    c.beginPath(); c.rect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7); c.fill(); c.stroke();
    c.rotate(-Math.PI / 4);
    c.strokeStyle = '#001a24'; c.lineWidth = Math.max(1.5, r * 0.28);
    c.beginPath(); c.moveTo(-r * 0.5, r * 0.5); c.lineTo(r * 0.4, -r * 0.4); c.stroke();
    c.restore();
  }
  function drawVillageIcon(c, x, y, r) {
  c.save(); c.translate(x, y);
  c.fillStyle = '#c9a24d'; c.strokeStyle = '#1a1200'; c.lineWidth = 1;
  c.beginPath(); c.rect(-r * 0.7, -r * 0.2, r * 1.4, r * 1.1); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(-r * 0.9, -r * 0.2); c.lineTo(0, -r * 1.1); c.lineTo(r * 0.9, -r * 0.2); c.closePath();
  c.fillStyle = '#7a4a2e'; c.fill(); c.stroke();
  c.restore();
}
function drawLabIcon(c, x, y, r) {
  c.save(); c.translate(x, y); c.rotate(Math.PI / 4);
  c.fillStyle = '#ffcc00'; c.strokeStyle = '#1a1200'; c.lineWidth = 1;
  c.beginPath(); c.rect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7); c.fill(); c.stroke();
  c.restore();
  c.fillStyle = '#1a1200'; c.textAlign = 'center'; c.textBaseline = 'middle';
  setCachedFont(c, `700 ${Math.round(r * 1.1)}px sans-serif`);
  c.fillText('!', x, y + r * 0.05);
}
function drawIndustrialIcon(c, x, y, r) {
  c.save();
  c.translate(x, y);
  c.fillStyle = '#b87945';
  c.strokeStyle = '#25180f';
  c.lineWidth = 1;
  c.fillRect(-r, -r * 0.15, r * 2, r * 1.15);
  c.strokeRect(-r, -r * 0.15, r * 2, r * 1.15);
  c.fillStyle = '#d49358';
  c.fillRect(-r * 0.7, -r * 0.85, r * 0.42, r * 0.7);
  c.fillRect(r * 0.18, -r * 1.1, r * 0.42, r * 0.95);
  c.fillStyle = '#17212a';
  for (const wx of [-0.62, 0, 0.62]) c.fillRect(wx * r, r * 0.18, r * 0.34, r * 0.36);
  c.restore();
}

  /**
   * Radar-jammed overlay for the full map — the big-canvas counterpart to
   * DevEvent.js's renderMinimapError(). Drawn last, on top of everything
   * else (weather, contacts, frame), so it fully takes over the display
   * while active.
   */
  function renderOverloadEffect(c, S) {
    c.save();
    c.fillStyle = 'rgba(20,0,0,0.55)';
    c.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 3) {
      c.fillStyle = Math.random() < 0.5 ? 'rgba(255,60,60,0.14)' : 'rgba(255,255,255,0.05)';
      c.fillRect(0, y, S, 1);
    }
    // occasional horizontal tear glitches for extra "signal jammed" texture
    for (let i = 0; i < 5; i++) {
      if (Math.random() < 0.5) continue;
      const y = Math.random() * S;
      const h = 2 + Math.random() * 6;
      const shift = (Math.random() - 0.5) * S * 0.06;
      c.drawImage(c.canvas, 0, y, S, h, shift, y, S, h);
    }
    c.fillStyle = '#ff3b3b';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    setCachedFont(c, `900 ${Math.round(S * 0.075)}px ui-monospace, Menlo, Consolas, monospace`);
    c.fillText('SIGNAL LOST', S / 2, S / 2 - S * 0.035);
    setCachedFont(c, `700 ${Math.round(S * 0.042)}px ui-monospace, Menlo, Consolas, monospace`);
    c.fillStyle = '#ffb3b3';
    c.fillText('RADAR OVERLOADED', S / 2, S / 2 + S * 0.045);
    c.restore();
  }

  function drawFull(dt) {
    const S = canvas.width, k = S / worldDepth, c = ctx;
    const mapWidth = worldWidth * k, left = (S - mapWidth) / 2;
    const X = (x) => left + (x - worldBounds.minX) * k;
    const Y = (z) => (z - worldBounds.minZ) * k;
    const fs = clamp(S / 70, 10, 16);
    baseTimer += dt;
    if (baseDirty || baseTimer > CFG.baseRefresh) renderBase();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, S, S);
    c.drawImage(baseCanvas, 0, 0);
    c.imageSmoothingEnabled = true;
    if (mode === 'wind' && windStale) { palettize(windSrcImg, windOutCtx, WIND_LUT); windStale = false; }

    // weather fill
    c.globalAlpha = 0.92;
    c.save();
    c.translate(0, S);
    c.scale(1, -1);
    c.drawImage(mode === 'wind' ? windOut : cloudOut, left, 0, mapWidth, S);
    c.restore();
    c.globalAlpha = 1;

    const waypoint = cfg.getWaypoint?.();
    if (waypoint) {
      let nearestIndex = 0, nearestD = Infinity;
      for (let i = 0; i < waypoint.points.length; i++) {
        const p = waypoint.points[i], d = (p.x - vehicle.position.x) ** 2 + (p.z - vehicle.position.z) ** 2;
        if (d < nearestD) { nearestD = d; nearestIndex = i; }
      }
      c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(X(vehicle.position.x), Y(vehicle.position.z));
      for (let i = nearestIndex; i < waypoint.points.length; i++) c.lineTo(X(waypoint.points[i].x), Y(waypoint.points[i].z));
      c.lineTo(X(waypoint.x), Y(waypoint.z));
      c.strokeStyle = '#071018'; c.lineWidth = Math.max(7, S * 0.008); c.stroke();
      c.strokeStyle = '#38bdf8'; c.lineWidth = Math.max(3.5, S * 0.0045); c.stroke();
      c.beginPath(); c.arc(X(waypoint.x), Y(waypoint.z), Math.max(5, S * 0.008), 0, TAU);
      c.fillStyle = '#38bdf8'; c.fill(); c.strokeStyle = '#effaff'; c.lineWidth = 2; c.stroke();
      c.restore();
    }

    // wind streaks
    if (mode !== 'cloud') {
      stepParticles(dt);
      c.lineCap = 'round';
      for (const p of parts) {
        if (p.life <= 0) continue;
        const idx = sampleGrid(p.x, p.z);
        if (idx < 0) continue;
        const sp = windBuf[idx];
        if (sp < 15) continue;
        const u = windU[idx] / sp, v = windV[idx] / sp;
        const len = clamp(sp * 0.3, 6, 26) * (S / 800 + 0.4);
        c.strokeStyle = WIND_STYLE[Math.min(WIND_STYLE.length - 1, (sp / 5) | 0)];
        c.globalAlpha = 0.85 * Math.sin(Math.PI * clamp(p.life / p.max, 0, 1));
        c.lineWidth = sp >= 110 ? 2.2 : 1.4;
        const hx = X(p.x), hy = Y(p.z);
        c.beginPath(); c.moveTo(hx, hy); c.lineTo(hx + u * len, hy + v * len); c.stroke();
      }
      c.globalAlpha = 1;
    }

    // range rings + sweeps
    for (const s of stations) {
      const sx = X(s.x), sy = Y(s.z), r = s.range * k;
      const shared = s.kind === 'sharedDow6';
      c.strokeStyle = shared ? 'rgba(255,191,91,0.6)' : s.kind === 'vehicle' ? 'rgba(90,255,190,0.45)' : 'rgba(99,216,255,0.4)';
      c.lineWidth = 1; c.setLineDash([6, 6]);
      c.beginPath(); c.arc(sx, sy, r, 0, TAU); c.stroke(); c.setLineDash([]);
      const sr = Math.min(r, S * 0.9);
      const a0 = (time / (s.kind === 'vehicle' || shared ? CFG.sweepPeriod : CFG.sweepPeriod * 1.6)) * TAU;
      for (let i = 0; i < 18; i++) {
        c.fillStyle = shared
          ? `rgba(255,191,91,${0.16 * Math.pow(1 - i / 18, 2)})`
          : `rgba(80,255,170,${0.16 * Math.pow(1 - i / 18, 2)})`;
        c.beginPath(); c.moveTo(sx, sy); c.arc(sx, sy, sr, a0 - (i + 1) * 0.05, a0 - i * 0.05); c.closePath(); c.fill();
      }
      c.strokeStyle = shared ? 'rgba(255,191,91,0.75)' : 'rgba(120,255,190,0.55)';
      c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + Math.cos(a0) * sr, sy + Math.sin(a0) * sr); c.stroke();
      if (s.kind === 'vehicle' && r < S * 0.55) halo(c, `${Math.round(s.range)} m`, sx, sy + r + fs, fs * 0.8, 'rgba(120,255,190,0.85)');
    }

    // tornado tracks, wind rings, danger zones, markers
    for (const ct of contacts) {
      const t = ct.tornado, x = X(ct.x), y = Y(ct.z);
      const col = ct.color;
      if (ct.identified && t.minimapTrail) {
        c.fillStyle = 'rgba(255,255,255,0.55)';
        for (const tp of t.minimapTrail) {
          const f = 1 - tp.age / trailMaxAge; if (f <= 0) continue;
          c.globalAlpha = f * 0.7; c.beginPath(); c.arc(X(tp.x), Y(tp.z), 1.8, 0, TAU); c.fill();
        }
        c.globalAlpha = 1;
      }
      if (ct.identified && mode !== 'cloud') {
        for (const thr of [45, 80, 110]) {
          const rr = ringRadius(ct.tw, thr);
          if (rr <= 0) continue;
          c.strokeStyle = rgba(windColor(thr + 1), 0.8); c.lineWidth = 1; c.setLineDash([3, 4]);
          c.beginPath(); c.arc(x, y, rr * k, 0, TAU); c.stroke(); c.setLineDash([]);
        }
      }
      const dr = ct.dangerR * k;
      if (ct.identified) {
        c.fillStyle = col + '22'; c.beginPath(); c.arc(x, y, dr, 0, TAU); c.fill();
        c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); c.arc(x, y, dr, 0, TAU); c.stroke();
      } else {
        c.strokeStyle = 'rgba(230,240,245,0.65)'; c.lineWidth = 1.5; c.setLineDash([5, 5]);
        c.beginPath(); c.arc(x, y, dr, 0, TAU); c.stroke(); c.setLineDash([]);
      }
      if (ct.dirX || ct.dirZ) arrowTri(c, x + ct.dirX * dr, y + ct.dirZ * dr, ct.dirX, ct.dirZ, 10, 6, '#ffffff');
      if (ct.age < 4) { // spawn / detection pulse
        const f = ct.age / 4;
        c.strokeStyle = `rgba(255,255,255,${1 - f})`; c.lineWidth = 2;
        c.beginPath(); c.arc(x, y, (0.3 + f * 2.2) * Math.max(dr, 14), 0, TAU); c.stroke();
      }
      if (ct.identified) {
        const rc = clamp(dr * 0.35, 6, 15), a = time * 0.8 * spinSign(t);
        c.fillStyle = '#ff3b3b'; c.beginPath(); c.arc(x, y, rc, a, a + Math.PI); c.closePath(); c.fill();
        c.fillStyle = '#3bff6a'; c.beginPath(); c.arc(x, y, rc, a + Math.PI, a + TAU); c.closePath(); c.fill();
        c.fillStyle = col; c.strokeStyle = '#fff'; c.lineWidth = 1.5;
        c.beginPath(); c.arc(x, y, 4 + t.class.size * 1.2, 0, TAU); c.fill(); c.stroke();
      } else {
        const pr = 7 + 2 * Math.sin(time * 5);
        c.strokeStyle = '#e6f0f5'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(x, y - pr); c.lineTo(x + pr, y); c.lineTo(x, y + pr); c.lineTo(x - pr, y); c.closePath(); c.stroke();
      }
      halo(c, ct.name, x, y - Math.max(dr, 14) - fs * 0.9, fs, col);
      halo(c, ct.identified ? `${Math.round(ct.dist)} m` : 'ROTATION', x, y + Math.max(dr, 14) + fs * 0.9, fs * 0.8, '#cfe6f1');
    }

    // POIs
    const ir = clamp(S / 110, 5, 9);
    for (const g of pois.gas) drawFuelIcon(c, X(g.x), Y(g.z), ir);
    for (const r of pois.repair) drawRepairIcon(c, X(r.x), Y(r.z), ir);
    for (const vpoi of pois.village) drawVillageIcon(c, X(vpoi.x), Y(vpoi.z), ir);
    for (const lpoi of pois.lab) drawLabIcon(c, X(lpoi.x), Y(lpoi.z), ir);
    for (const ipoi of pois.industrial) {
      const x = X(ipoi.x), y = Y(ipoi.z);
      drawIndustrialIcon(c, x, y, ir);
    }
    // probes
    for (const p of probeMarkers) {
      if (!p.mesh) continue;
      const x = X(p.mesh.position.x), y = Y(p.mesh.position.z), isR = p.probeType === 'radar';
      c.beginPath(); c.arc(x, y, isR ? 5 : 3, 0, TAU); c.fillStyle = '#fff'; c.fill();
      c.strokeStyle = '#63d8ff'; c.lineWidth = isR ? 2 : 1.2; c.stroke();
      if (isR) { c.beginPath(); c.arc(x, y, 8, 0, TAU); c.stroke(); }
    }
    for (const s of stations) {
      if (s.kind !== 'sharedDow6') continue;
      const x = X(s.x), y = Y(s.z);
      c.save();
      c.translate(x, y);
      c.rotate(Math.PI / 4);
      c.fillStyle = '#ffbf5b';
      c.strokeStyle = '#1b1000';
      c.lineWidth = 1.5;
      c.fillRect(-6, -6, 12, 12);
      c.strokeRect(-6, -6, 12, 12);
      c.restore();
      halo(c, `DOW-6 ${String(s.owner).slice(-8)}`, x, y - 13, fs * 0.75, '#ffbf5b');
    }

    // player
    {
      const x = X(vehicle.position.x), y = Y(vehicle.position.z);
      const pulse = 1 + 0.25 * Math.sin(time * 4);
      c.strokeStyle = 'rgba(77,255,136,0.5)'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(x, y, 11 * pulse, 0, TAU); c.stroke();
      const fx = vehicleMovementDirection?.x ?? Math.sin(vehicle.heading);
      const fy = vehicleMovementDirection ? -vehicleMovementDirection.y : Math.cos(vehicle.heading);
      c.strokeStyle = 'rgba(77,255,136,0.6)'; c.setLineDash([3, 4]);
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + fx * S * 0.07, y + fy * S * 0.07); c.stroke(); c.setLineDash([]);
      c.save(); c.translate(x, y); c.rotate(Math.atan2(fx, -fy));
      c.beginPath(); c.moveTo(0, -10); c.lineTo(7, 8); c.lineTo(0, 4); c.lineTo(-7, 8); c.closePath();
      c.fillStyle = '#4dff88'; c.fill(); c.strokeStyle = '#03210f'; c.lineWidth = 1.5; c.stroke(); c.restore();
    }

    // frame / decorations
    const m = 10, bl = S * 0.04;
    c.strokeStyle = 'rgba(127,208,255,0.7)'; c.lineWidth = 2;
    for (const [cx0, cy0, sx, sy] of [[m, m, 1, 1], [S - m, m, -1, 1], [m, S - m, 1, -1], [S - m, S - m, -1, -1]]) {
      c.beginPath(); c.moveTo(cx0, cy0 + sy * bl); c.lineTo(cx0, cy0); c.lineTo(cx0 + sx * bl, cy0); c.stroke();
    }
    halo(c, 'N', S / 2, m + fs, fs * 1.1, '#7fe3ff');
    const bar = 100 * k;
    c.strokeStyle = '#cfe6f1'; c.lineWidth = 2; c.beginPath(); c.moveTo(m + 6, S - m - 14); c.lineTo(m + 6 + bar, S - m - 14); c.stroke();
    halo(c, '100 m', m + 6 + bar / 2, S - m - 26, fs * 0.8, '#cfe6f1');
    halo(c, `${mode.toUpperCase()}  |  ${cfg.getStationName ? cfg.getStationName() : 'VEHICLE'}`, m + 8, m + fs + 12, fs * 0.85, '#7fe3ff', 'left');

    // jammed / overloaded takeover — drawn last, on top of everything above
    if (overloaded) renderOverloadEffect(c, S);
  }
  function spinSign(t) { return t.spinDirection < 0 ? -1 : 1; }

  // =========================================================== side panel readouts
  function compass(dx, dz) {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    let deg = (Math.atan2(dx, dz) * 180 / Math.PI) % 360; if (deg < 0) deg += 360;
    return dirs[Math.round(deg / 45) % 8];
  }
  const lastText = new Map();
  function setText(el, txt) { if (lastText.get(el) !== txt) { lastText.set(el, txt); el.textContent = txt; } }

  function updatePanel() {
    const counts = { 'EF1': 0, 'EF2': 0, 'EF3': 0, 'EF4': 0, 'EF5': 0, 'EF?': 0 };
    let nearest = null;
    for (const ct of contacts) {
      counts[counts[ct.name] !== undefined ? ct.name : 'EF?']++;
      if (!nearest || ct.dist < nearest.dist) nearest = ct;
    }
    for (const n in counts) setText(efCells[n], String(counts[n]));
    setText(ui.torTotal, `${contacts.length} detected`);
    setText(ui.cells, String(detectedCells.length));
    let peak = 0; for (const c of detectedCells) peak = Math.max(peak, c.level);
    setText(ui.peak, detectedCells.length ? bandOf(CLOUD_BANDS, peak).name : '--');
    const v = stations[0];
    setText(ui.station, cfg.getStationName ? cfg.getStationName() : 'VEHICLE');
    setText(ui.range, `${Math.round(v ? v.range : 0)} m`);
    setText(ui.probes, String(stations.filter(station => station.kind === 'probe').length));
    let deg = (vehicle.heading * 180 / Math.PI) % 360; if (deg < 0) deg += 360;
    setText(ui.hdg, `${String(Math.round(deg)).padStart(3, '0')}\u00B0 ${compass(Math.sin(vehicle.heading), Math.cos(vehicle.heading))}`);
    setText(ui.pos, `${Math.round(vehicle.position.x)} / ${Math.round(vehicle.position.z)}`);
    if (nearest) {
      setText(ui.near, `${nearest.name} ${Math.round(nearest.dist)} m ${compass(nearest.trueX - vehicle.position.x, nearest.trueZ - vehicle.position.z)}`);
    } else setText(ui.near, '--');
    let cls = 'ok', txt = 'NO ACTIVE STORMS';
    if (detectedCells.length) { cls = 'watch'; txt = 'STORM ACTIVITY'; }
    if (contacts.length) { cls = 'warn'; txt = 'TORNADO DETECTED'; }
    if (nearest && nearest.identified && nearest.dist < nearest.dangerR + 120) { cls = 'danger'; txt = 'DANGER \u2014 TORNADO CLOSE'; }
    // jammed radar takes over the status readout entirely, regardless of storm state
    if (overloaded) { cls = 'danger'; txt = 'RADAR OVERLOADED'; }
    setText(ui.status, txt);
    if (ui.status.dataset.cls !== cls) { ui.status.dataset.cls = cls; ui.status.className = 'rdr-status ' + cls; }
  }

  // =========================================================== minimap integration
  const miniLegend = document.createElement('div');
  miniLegend.id = 'radarMiniLegend';
  miniLegend.innerHTML = '<div style="font-weight:700;letter-spacing:1px;margin-bottom:4px;font-size:9px;opacity:.85">CLOUD</div>';
  {
    const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:stretch;gap:5px';
    const lc = mk(14, 100), lctx = lc.getContext('2d'); lc.style.cssText = 'border-radius:3px;display:block';
    const g = lctx.createLinearGradient(0, 0, 0, 100);
    for (let i = 0; i <= 10; i++) { const lv = 1 - i / 10; g.addColorStop(i / 10, lv < 0.12 ? '#0a141c' : rgba(cloudColor(lv), 1)); }
    lctx.fillStyle = g; lctx.fillRect(0, 0, 14, 100);
    const lb = document.createElement('div'); lb.style.cssText = 'display:flex;flex-direction:column;justify-content:space-between;font-size:9px;line-height:1';
    for (const n of ['SEVERE', 'DENSE', 'MOD', 'LIGHT']) { const e = document.createElement('div'); e.textContent = n; lb.appendChild(e); }
    row.appendChild(lc); row.appendChild(lb); miniLegend.appendChild(row);
  }
  document.body.appendChild(miniLegend);
  let miniLegendOn = false;
  function positionMiniLegend() {
    if (!minimapCanvas) return;
    const r = minimapCanvas.getBoundingClientRect();
    miniLegend.style.left = `${r.right + 8}px`; miniLegend.style.top = `${r.top}px`;
  }
  function setMiniLegend(on) {
    if (on === miniLegendOn) return;
    miniLegendOn = on;
    if (on) positionMiniLegend();
    miniLegend.style.display = on ? 'flex' : 'none';
  }

  // Draw the cloud layer onto the (heading-up) minimap. Call after the base map, before contacts.
  function drawMinimapWeather(mctx, o) {
    const s = o.scale, cs = o.headingCos, sn = o.headingSin;
    const u0 = (vehicle.position.x - worldBounds.minX) * M / worldWidth;
    const v0 = (worldBounds.maxZ - vehicle.position.z) * M / worldDepth;
    const wx = worldWidth / M, wz = worldDepth / M;
    const a = -s * wx * cs, b = -s * wx * sn;
    const cc = -s * wz * sn, d = s * wz * cs;
    mctx.save();
    mctx.setTransform(a, b, cc, d, o.centerX - a * u0 - cc * v0, o.centerY - b * u0 - d * v0);
    mctx.imageSmoothingEnabled = true;
    mctx.globalAlpha = 0.72;
    mctx.drawImage(cloudOut, 0, 0);
    mctx.restore();
  }

  function miniPoint(x, z, o) {
    const dx = x - vehicle.position.x, dz = z - vehicle.position.z;
    const lr = dx * o.headingCos - dz * o.headingSin, lf = dx * o.headingSin + dz * o.headingCos;
    return { x: o.centerX - lr * o.scale, y: o.centerY - lf * o.scale, dist: Math.hypot(dx, dz) };
  }
  // Radar contacts, range ring and rim pointers for the minimap.
  function drawMinimapContacts(mctx, o) {
    const rim = o.mapRadius - 7;
    const v = stations[0];
    if (v && v.range * o.scale < o.mapRadius) {
      mctx.strokeStyle = 'rgba(90,255,190,0.55)'; mctx.lineWidth = 1; mctx.setLineDash([4, 4]);
      mctx.beginPath(); mctx.arc(o.centerX, o.centerY, v.range * o.scale, 0, TAU); mctx.stroke(); mctx.setLineDash([]);
    }
    for (const ct of contacts) {
      const p = miniPoint(ct.x, ct.z, o);
      if (p.dist <= minimapRange + ct.dangerR) {
        const dr = ct.dangerR * o.scale;
        mctx.strokeStyle = ct.identified ? ct.color : 'rgba(230,240,245,0.7)'; mctx.lineWidth = ct.identified ? 1.6 : 1.2;
        if (!ct.identified) mctx.setLineDash([3, 3]);
        mctx.beginPath(); mctx.arc(p.x, p.y, dr, 0, TAU); mctx.stroke(); mctx.setLineDash([]);
        if (ct.dirX || ct.dirZ) {
          const lr = ct.dirX * o.headingCos - ct.dirZ * o.headingSin, lf = ct.dirX * o.headingSin + ct.dirZ * o.headingCos;
          arrowTri(mctx, p.x - lr * dr, p.y - lf * dr, -lr, -lf, 8, 5, '#ffffff');
        }
        if (p.dist <= minimapRange) {
          if (ct.identified) {
            mctx.beginPath(); mctx.arc(p.x, p.y, 3 + ct.tornado.class.size * 1.2, 0, TAU); mctx.fillStyle = ct.color; mctx.fill();
          } else {
            const pr = 5;
            mctx.strokeStyle = '#e6f0f5'; mctx.lineWidth = 1.5;
            mctx.beginPath(); mctx.moveTo(p.x, p.y - pr); mctx.lineTo(p.x + pr, p.y); mctx.lineTo(p.x, p.y + pr); mctx.lineTo(p.x - pr, p.y); mctx.closePath(); mctx.stroke();
          }
          halo(mctx, ct.name, p.x, p.y - Math.max(dr, 8) - 7, 9, ct.color);
        }
      } else {
        // beyond minimap view: pointer on the rim with distance
        const ang = Math.atan2(p.y - o.centerY, p.x - o.centerX);
        const nx = Math.cos(ang), ny = Math.sin(ang);
        arrowTri(mctx, o.centerX + nx * (rim + 5), o.centerY + ny * (rim + 5), nx, ny, 9, 5, ct.color);
        halo(mctx, `${ct.name} ${Math.round(ct.dist)}`, o.centerX + nx * (rim - 18), o.centerY + ny * (rim - 18), 8, ct.color);
      }
    }
    for (const g of pois.gas) { const p = miniPoint(g.x, g.z, o); if (p.dist <= minimapRange) drawFuelIcon(mctx, p.x, p.y, 4); }
    for (const r of pois.repair) { const p = miniPoint(r.x, r.z, o); if (p.dist <= minimapRange) drawRepairIcon(mctx, p.x, p.y, 4); }
    for (const vpoi of pois.village) { const p = miniPoint(vpoi.x, vpoi.z, o); if (p.dist <= minimapRange) drawVillageIcon(mctx, p.x, p.y, 4); }
    for (const lpoi of pois.lab) { const p = miniPoint(lpoi.x, lpoi.z, o); if (p.dist <= minimapRange) drawLabIcon(mctx, p.x, p.y, 4); }
    for (const s of stations) {
      if (s.kind !== 'sharedDow6') continue;
      const p = miniPoint(s.x, s.z, o);
      const owner = String(s.owner).slice(-8);
      if (p.dist <= minimapRange) {
        mctx.save();
        mctx.translate(p.x, p.y);
        mctx.rotate(Math.PI / 4);
        mctx.fillStyle = '#ffbf5b';
        mctx.strokeStyle = '#1b1000';
        mctx.lineWidth = 1;
        mctx.fillRect(-4, -4, 8, 8);
        mctx.strokeRect(-4, -4, 8, 8);
        mctx.restore();
        halo(mctx, `DOW-6 ${owner}`, p.x, p.y - 10, 7, '#ffbf5b');
      } else {
        const angle = Math.atan2(p.y - o.centerY, p.x - o.centerX);
        const nx = Math.cos(angle), ny = Math.sin(angle);
        const x = o.centerX + nx * (rim - 2), y = o.centerY + ny * (rim - 2);
        arrowTri(mctx, x, y, nx, ny, 8, 5, '#ffbf5b');
        halo(mctx, `DOW-6 ${owner}`, x, y - 9, 7, '#ffbf5b');
      }
    }

    if (v) halo(mctx, `RADAR ${Math.round(v.range)}m`, o.centerX, o.centerY + o.mapRadius - 10, 8, 'rgba(120,255,190,0.9)');
    setMiniLegend(activityNearby);
  }

  // =========================================================== main update
  function update(dt) {
    time += dt;
    const moveX = vehicle.position.x - lastVehiclePosition.x;
    const moveZ = vehicle.position.z - lastVehiclePosition.z;
    const moveLength = Math.hypot(moveX, moveZ);
    vehicleMovementDirection = moveLength > 1e-4
      ? { x: moveX / moveLength, y: -moveZ / moveLength }
      : null;
    lastVehiclePosition = { x: vehicle.position.x, z: vehicle.position.z };
    refreshStations();
    fieldAcc += dt;
    if (fieldRow < 0 && fieldAcc >= CFG.fieldInterval) {
      stepCells(Math.min(fieldAcc, 1));
      prepField();
      fieldRow = 0; fieldAcc = 0;
    }
    if (fieldRow >= 0) {
      const slice = Math.ceil(N / CFG.fieldSlices);
      const j1 = Math.min(N, fieldRow + slice);
      fieldRows(fieldRow, j1);
      fieldRow = j1;
      if (fieldRow >= N) { finishField(); fieldRow = -1; }
    }
    contactAcc += dt;
    if (contactAcc >= 1 / CFG.contactFps) { contactAcc = 0; computeContacts(); }
    if (open) {
      drawAcc += dt;
      if (drawAcc >= 1 / CFG.drawFps) {
        drawFull(drawAcc); drawAcc = 0;
      }
      panelTimer += dt;
      if (panelTimer >= 0.2) { panelTimer = 0; updatePanel(); }
    }
  }
    // ---- live data feed for the cockpit monitors ----
  const snapshot = {
    time: 0, sweepPeriod: CFG.sweepPeriod, worldBounds, imageSize: M,
    vehicle: { x: 0, z: 0, heading: 0 }, stations, contacts, cells: [],
    cloudCanvas: cloudOut, overloaded: false, stationName: 'VEHICLE', cloudColor, windColor
  };
  function getSnapshot() {
    snapshot.time = time;
    snapshot.vehicle.x = vehicle.position.x; snapshot.vehicle.z = vehicle.position.z; snapshot.vehicle.heading = vehicle.heading;
    snapshot.cells = detectedCells; snapshot.overloaded = overloaded;
    snapshot.stationName = cfg.getStationName ? cfg.getStationName() : 'VEHICLE';
    return snapshot;
  }
  function getWindCanvas() {
    if (windStale) { palettize(windSrcImg, windOutCtx, WIND_LUT); windStale = false; }
    return windOut;
  }
  const weatherSample = { cloud: 0, wind: 0, u: 0, v: 0 };   // shared object: read it immediately
  function sampleWeather(x, z) {
    const i = sampleGrid(x, z);
    if (i < 0) return null;
    weatherSample.cloud = cloudBuf[i]; weatherSample.wind = windBuf[i]; weatherSample.u = windU[i]; weatherSample.v = windV[i];
    return weatherSample;
  }
  return {
    update, toggle, open: openRadar, close, isOpen: () => open, setMode,
    getSnapshot, getWindCanvas, sampleWeather,
    drawMinimapWeather, drawMinimapContacts,
    getContacts: () => contacts,
    // Gas stations / repair shops: pass [{x, z}] (world coords). They always show, radar range doesn't hide known map data.
    setPOIs(type, list) { if (pois[type]) pois[type] = list || []; },
    addPOI(type, poi) { if (pois[type]) pois[type].push(poi); },
    clearPOIs(type) { if (type) { if (pois[type]) pois[type].length = 0; } else { pois.gas.length = 0; pois.repair.length = 0; } },
    // Jam/unjam the full radar (drives both the canvas glitch overlay and the status panel).
    setOverloaded(v) { overloaded = !!v; },
    isOverloaded: () => overloaded,
    config: CFG
  };
}
