import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---------------------------------------------------------------------------
// Fuel & Gas Station System
// ---------------------------------------------------------------------------
// Self-contained module: builds gas station 3D structures, injects its own
// HUD + refuel UI (no HTML/CSS changes needed elsewhere), tracks a fuel tank
// per vehicle tier, and exposes hooks for the minimap / radar map.
//
// Usage (in main.js):
//
//   import { createFuelSystem } from './fuel.js';
//   const fuelSystem = createFuelSystem({
//     scene, vehicle, vehicleGroup, groundSize,
//     roadLayout: ROAD_LAYOUT,
//     vehicleTiers: VEHICLE_TIERS,
//     structures,                       // pass the world's structures list
//     getTierIndex: () => currentTierIndex,
//     getCoins: () => coins,
//     spendCoins: (amount) => { if (coins < amount) return false; coins -= amount; updateCoinsUI(); return true; },
//     isPointOnRoad,
//     getNearestTornadoDistance: () => tornadoes.reduce((best, t) => Math.min(best, vehicle.position.distanceTo(t.group.position)), Infinity),
//   });
//   stormRadar.setPOIs('gas', fuelSystem.getStationPositions());
//
// In animate(): call `fuelSystem.update(dt);` (anywhere after updateVehicle).
// In updateMinimap(): call `fuelSystem.drawMinimapMarkers(minimapCtx, worldToLocal);`
//
// `structures` is optional but strongly recommended: it lets station
// placement steer clear of houses that were already generated, and (see
// main.js) house respawn logic can in turn steer clear of stations by
// calling `fuelSystem.getStationPositions()` once this module has placed
// them. That two-way check is what stops houses and stations from ever
// being generated on top of each other.
// ---------------------------------------------------------------------------

const FUEL_WARNING_FRACTION = 0.25;
const FUEL_CRITICAL_FRACTION = 0.10;
const INTERACTION_RADIUS = 16;
const REFUEL_RATE_UNITS_PER_SEC = 40; // base "liters"/sec while holding refuel

// Fallback per-tier fuel stats, used only if a tier object doesn't already
// define these fields (so this module never requires editing VEHICLE_TIERS,
// though doing so is recommended for real per-vehicle balance).
const DEFAULT_FUEL_STATS_BY_TIER_NAME = {
  Sedan: { fuelCapacity: 100, fuelConsumption: 1.0, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 1.0 },
  'Dow-6': { fuelCapacity: 140, fuelConsumption: 1.3, fuelPricePerUnit: 1.8, refuelSpeedMultiplier: 0.9 },
  AIV: { fuelCapacity: 180, fuelConsumption: 1.6, fuelPricePerUnit: 2.1, refuelSpeedMultiplier: 0.8 },
  TIV: { fuelCapacity: 240, fuelConsumption: 2.1, fuelPricePerUnit: 2.6, refuelSpeedMultiplier: 0.65 },
};

function getFuelStats(tier) {
  const fallback = DEFAULT_FUEL_STATS_BY_TIER_NAME[tier.name] || DEFAULT_FUEL_STATS_BY_TIER_NAME.Sedan;
  return {
    fuelCapacity: tier.fuelCapacity ?? fallback.fuelCapacity,
    fuelConsumption: tier.fuelConsumption ?? fallback.fuelConsumption,
    fuelPricePerUnit: tier.fuelPricePerUnit ?? fallback.fuelPricePerUnit,
    refuelSpeedMultiplier: tier.refuelSpeedMultiplier ?? fallback.refuelSpeedMultiplier,
    // Future-upgrade hooks: efficiency multiplier (<1 = burns less) and an
    // emergency reserve fraction that's held back from normal stalling.
    fuelEfficiency: tier.fuelEfficiency ?? 1.0,
    emergencyReserveFraction: tier.emergencyReserveFraction ?? 0,
  };
}

export function createFuelSystem({
  scene,
  vehicle,
  vehicleGroup,
  groundSize,
  roadLayout,
  vehicleTiers,
  structures = [],
  getTierIndex,
  getCoins,
  spendCoins,
  isPointOnRoad = () => false,
  getNearestTornadoDistance = () => Infinity,
}) {
  // ---- per-tier fuel state (each vehicle keeps its own tank) -------------
  const fuelStateByTier = vehicleTiers.map((tier) => {
    const stats = getFuelStats(tier);
    return { fuel: stats.fuelCapacity, usingEmergencyReserve: false };
  });

  function currentTier() { return vehicleTiers[getTierIndex()]; }
  function currentStats() { return getFuelStats(currentTier()); }
  function currentState() { return fuelStateByTier[getTierIndex()]; }

  // ---- HUD: fuel bar + warning toast --------------------------------------
  const style = document.createElement('style');
  style.textContent = `
    #fuelHUD { position: fixed; right: 20px; bottom: 220px; z-index: 9998; font-family: inherit; color: #fff; user-select: none; }
    #fuelHUD .fuelLabel { font-size: 11px; font-weight: 800; letter-spacing: 1px; opacity: 0.85; margin-bottom: 3px; }
    #fuelHUD .fuelBarOuter { width: 180px; height: 16px; border-radius: 8px; background: rgba(0,0,0,0.45); border: 1px solid rgba(255,255,255,0.25); overflow: hidden; position: relative; }
    #fuelHUD .fuelBarFill { height: 100%; width: 100%; background: linear-gradient(90deg,#3ddc5a,#2fa845); transition: width 0.2s ease, background 0.3s ease; }
    #fuelHUD .fuelBarText { position: absolute; inset: 0; display:flex; align-items:center; justify-content:center; font-size: 10px; font-weight: 700; text-shadow: 0 1px 2px rgba(0,0,0,0.8); }
    #fuelWarningToast { position: fixed; top: 90px; left: 50%; transform: translateX(-50%); z-index: 9999; padding: 8px 20px; border-radius: 8px; font-weight: 800; letter-spacing: 1px; font-size: 13px; display: none; box-shadow: 0 4px 14px rgba(0,0,0,0.5); }
    #fuelWarningToast.warning { display: block; background: rgba(153,120,0,0.9); color: #fff5cf; border: 1px solid #ffcf3d; }
    #fuelWarningToast.critical { display: block; background: rgba(140,20,20,0.92); color: #ffe0e0; border: 1px solid #ff5c5c; animation: fuelPulse 1s infinite; }
    @keyframes fuelPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.55; } }
    #gasPrompt { position: fixed; bottom: 190px; left: 50%; transform: translateX(-50%); z-index: 9998; padding: 8px 16px; border-radius: 8px; background: rgba(20,30,20,0.85); border: 1px solid rgba(255,255,255,0.25); color: #cfe8cf; font-weight: 700; font-size: 13px; display: none; }
    #gasStationPanel { position: fixed; top: 50%; left: 50%; transform: translate(-50%,-50%); z-index: 10000; width: 280px; background: #14181b; border: 2px solid rgba(255,255,255,0.18); border-radius: 12px; padding: 18px; color: #fff; font-family: inherit; display: none; box-shadow: 0 10px 40px rgba(0,0,0,0.6); }
    #gasStationPanel h2 { margin: 0 0 4px; font-size: 16px; letter-spacing: 1px; }
    #gasStationPanel .gasSub { font-size: 11px; opacity: 0.6; margin-bottom: 14px; }
    #gasStationPanel .gasFuelRow { display:flex; justify-content:space-between; font-size: 13px; margin-bottom: 4px; }
    #gasStationPanel .gasBarOuter { width: 100%; height: 14px; border-radius: 7px; background: rgba(0,0,0,0.5); overflow: hidden; margin-bottom: 14px; }
    #gasStationPanel .gasBarFill { height: 100%; background: linear-gradient(90deg,#3ddc5a,#2fa845); transition: width 0.15s linear; }
    #gasStationPanel .gasCost { font-size: 12px; opacity: 0.75; margin-bottom: 10px; }
    #gasStationPanel button { width: 100%; padding: 10px; border: none; border-radius: 8px; background: linear-gradient(135deg,#2a7a4d,#175031); color: #fff; font-weight: 800; letter-spacing: 0.5px; cursor: pointer; font-size: 13px; }
    #gasStationPanel button:disabled { opacity: 0.4; cursor: not-allowed; }
    #gasStationPanel .gasClose { margin-top: 8px; background: rgba(255,255,255,0.08) !important; }
    #gasStationPanel .gasComplete { color: #7dffa0; font-weight: 800; font-size: 12px; margin-top: 8px; display: none; text-align: center; }
  `;
  document.head.appendChild(style);

  const fuelHUD = document.createElement('div');
  fuelHUD.id = 'fuelHUD';
  fuelHUD.innerHTML = `
    <div class="fuelLabel">FUEL</div>
    <div class="fuelBarOuter"><div class="fuelBarFill" id="fuelBarFill"></div><div class="fuelBarText" id="fuelBarText">100%</div></div>
  `;
  document.body.appendChild(fuelHUD);
  const fuelBarFillEl = fuelHUD.querySelector('#fuelBarFill');
  const fuelBarTextEl = fuelHUD.querySelector('#fuelBarText');

  const fuelWarningToast = document.createElement('div');
  fuelWarningToast.id = 'fuelWarningToast';
  document.body.appendChild(fuelWarningToast);

  const gasPrompt = document.createElement('div');
  gasPrompt.id = 'gasPrompt';
  gasPrompt.textContent = 'Press F to refuel';
  document.body.appendChild(gasPrompt);

  const gasPanel = document.createElement('div');
  gasPanel.id = 'gasStationPanel';
  gasPanel.innerHTML = `
    <h2>⛽ GAS STATION</h2>
    <div class="gasSub" id="gasStationName">Station</div>
    <div class="gasFuelRow"><span>Fuel</span><span id="gasFuelText">0 / 0</span></div>
    <div class="gasBarOuter"><div class="gasBarFill" id="gasBarFill"></div></div>
    <div class="gasCost" id="gasCostText">Cost: 0 coins</div>
    <button id="gasRefuelButton" type="button">REFUEL</button>
    <div class="gasComplete" id="gasCompleteText">REFUEL COMPLETE</div>
    <button class="gasClose" id="gasCloseButton" type="button">CLOSE</button>
  `;
  document.body.appendChild(gasPanel);
  const gasFuelTextEl = gasPanel.querySelector('#gasFuelText');
  const gasBarFillEl = gasPanel.querySelector('#gasBarFill');
  const gasCostTextEl = gasPanel.querySelector('#gasCostText');
  const gasRefuelButton = gasPanel.querySelector('#gasRefuelButton');
  const gasCompleteText = gasPanel.querySelector('#gasCompleteText');
  const gasStationNameEl = gasPanel.querySelector('#gasStationName');
  const gasCloseButton = gasPanel.querySelector('#gasCloseButton');

  let panelOpen = false;
  let refueling = false;
  let costAccumulator = 0; // fractional coin cost banked here, only spent in whole units
  function openPanel() { panelOpen = true; gasPanel.style.display = 'block'; gasCompleteText.style.display = 'none'; }
  function closePanel() { panelOpen = false; refueling = false; costAccumulator = 0; gasPanel.style.display = 'none'; }
  gasCloseButton.addEventListener('click', closePanel);

  function tryFillTick(dt) {
    const stats = currentStats();
    const state = currentState();
    if (state.fuel >= stats.fuelCapacity) { refueling = false; return; }
    const unitCost = stats.fuelPricePerUnit;
    const rate = REFUEL_RATE_UNITS_PER_SEC * stats.refuelSpeedMultiplier;
    const wanted = Math.min(rate * dt, stats.fuelCapacity - state.fuel);
    if (wanted <= 0) return;
    costAccumulator += wanted * unitCost;
    const wholeCost = Math.floor(costAccumulator);
    if (wholeCost <= 0) {
      // not enough banked yet to charge a whole coin; still deliver the fuel
      // for this tiny tick so the pump doesn't stall waiting to round up.
      state.fuel = Math.min(stats.fuelCapacity, state.fuel + wanted);
    } else if (getCoins() < wholeCost) {
      // out of money mid-fill: stop here, refund the unspent fractional banked cost.
      costAccumulator = 0;
      refueling = false;
      return;
    } else {
      if (spendCoins(wholeCost)) {
        costAccumulator -= wholeCost;
        state.fuel = Math.min(stats.fuelCapacity, state.fuel + wanted);
      }
    }
    if (state.fuel >= stats.fuelCapacity - 0.001) {
      refueling = false;
      costAccumulator = 0;
      gasCompleteText.style.display = 'block';
    }
  }
  gasRefuelButton.addEventListener('mousedown', () => { refueling = true; costAccumulator = 0; gasCompleteText.style.display = 'none'; });
  gasRefuelButton.addEventListener('mouseup', () => { refueling = false; });
  gasRefuelButton.addEventListener('mouseleave', () => { refueling = false; });
  gasRefuelButton.addEventListener('touchstart', (e) => { e.preventDefault(); refueling = true; costAccumulator = 0; gasCompleteText.style.display = 'none'; });
  gasRefuelButton.addEventListener('touchend', () => { refueling = false; });
  gasRefuelButton.addEventListener('click', () => {
    // Also support a single tap/click = fill the whole tank instantly if affordable,
    // for players not holding the button down.
    const stats = currentStats();
    const state = currentState();
    const missing = stats.fuelCapacity - state.fuel;
    if (missing <= 0.001) return;
    const cost = Math.ceil(missing * stats.fuelPricePerUnit);
    if (getCoins() >= cost) {
      if (spendCoins(cost)) {
        state.fuel = stats.fuelCapacity;
        gasCompleteText.style.display = 'block';
      }
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyF') return;
    if (nearestStation && !panelOpen) openPanel();
  });

  function updateFuelHUD() {
    const stats = currentStats();
    const state = currentState();
    const fraction = THREE.MathUtils.clamp(state.fuel / Math.max(stats.fuelCapacity, 0.001), 0, 1);
    const pct = Math.round(fraction * 100);
    fuelBarFillEl.style.width = `${pct}%`;
    fuelBarTextEl.textContent = `${pct}%`;
    if (fraction <= FUEL_CRITICAL_FRACTION) fuelBarFillEl.style.background = 'linear-gradient(90deg,#ff5c3d,#c72a1a)';
    else if (fraction <= FUEL_WARNING_FRACTION) fuelBarFillEl.style.background = 'linear-gradient(90deg,#ffcf3d,#c78a1a)';
    else fuelBarFillEl.style.background = 'linear-gradient(90deg,#3ddc5a,#2fa845)';

    if (fraction <= FUEL_CRITICAL_FRACTION) {
      fuelWarningToast.className = 'critical';
      fuelWarningToast.textContent = 'CRITICAL FUEL — FIND A GAS STATION';
    } else if (fraction <= FUEL_WARNING_FRACTION) {
      fuelWarningToast.className = 'warning';
      fuelWarningToast.textContent = 'LOW FUEL';
    } else {
      fuelWarningToast.className = '';
      fuelWarningToast.textContent = '';
    }
  }

  function updateGasPanel() {
    if (!panelOpen) return;
    const stats = currentStats();
    const state = currentState();
    gasStationNameEl.textContent = nearestStation ? nearestStation.name : 'Station';
    gasFuelTextEl.textContent = `${Math.round(state.fuel)} / ${stats.fuelCapacity}`;
    gasBarFillEl.style.width = `${(state.fuel / stats.fuelCapacity) * 100}%`;
    const missing = stats.fuelCapacity - state.fuel;
    const fullCost = Math.ceil(missing * stats.fuelPricePerUnit);
    gasCostTextEl.textContent = missing <= 0.001 ? 'Tank is full' : `Cost to fill: ${fullCost} coins`;
    gasRefuelButton.disabled = missing <= 0.001;
    // Close the panel automatically if the player drives away from the pump.
    if (!nearestStation) closePanel();
  }

  // ---- Gas station 3D structures ------------------------------------------
  const stations = [];

  // Small local batcher (mirrors the one used elsewhere in the game) so a
  // detailed station is still just a handful of draw calls.
  function createBatcher(target) {
    const buckets = new Map();
    return {
      add(geometry, material, matrix) {
        const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
        if (matrix) g.applyMatrix4(matrix);
        for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
        if (!buckets.has(material)) buckets.set(material, []);
        buckets.get(material).push(g);
      },
      flush() {
        for (const [material, list] of buckets) {
          const merged = mergeGeometries(list, false);
          list.forEach((g) => g.dispose());
          if (!merged) continue;
          const mesh = new THREE.Mesh(merged, material);
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          target.add(mesh);
        }
        buckets.clear();
      },
    };
  }
  const _fm = new THREE.Matrix4();
  const _fq = new THREE.Quaternion();
  const _fe = new THREE.Euler();
  const _fs = new THREE.Vector3(1, 1, 1);
  function fmat(x, y, z, rx = 0, ry = 0, rz = 0) {
    _fe.set(rx, ry, rz);
    _fq.setFromEuler(_fe);
    return _fm.compose(new THREE.Vector3(x, y, z), _fq, _fs);
  }
  // Diagonal strut/brace between two local points — used for canopy knee
  // braces, hose sag runs, and bollard-to-bollard chain links.
  function fstrut(batch, mat, a, b, radius) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.001) return;
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    batch.add(new THREE.CylinderGeometry(radius, radius, len, 6), mat, new THREE.Matrix4().compose(mid, quat, _fs));
  }
  // A gently sagging hose between two points, built as a tube along a
  // Catmull-Rom curve instead of a stiff straight cylinder — reads far more
  // like a real rubber fuel line.
  function fhose(batch, mat, a, b, sag = 0.12, radius = 0.022) {
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y -= sag;
    const curve = new THREE.CatmullRomCurve3([a.clone(), mid, b.clone()]);
    batch.add(new THREE.TubeGeometry(curve, 12, radius, 6, false), mat);
  }

  // ---- textures --------------------------------------------------------
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return [c, c.getContext('2d')];
  }
  function padTexture() {
    const [canvas, ctx] = makeCanvas(512, 512);
    ctx.fillStyle = '#8f8d86'; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4500; i++) {
      ctx.globalAlpha = Math.random() * 0.15;
      ctx.fillStyle = Math.random() < 0.5 ? '#77756e' : '#a4a29a';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 1, 1);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(50,48,44,0.55)'; ctx.lineWidth = 3;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo((512 / 4) * i, 0); ctx.lineTo((512 / 4) * i, 512); ctx.stroke(); }
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, (512 / 4) * i); ctx.lineTo(512, (512 / 4) * i); ctx.stroke(); }
    // hairline stress cracks radiating from a couple of expansion joints
    ctx.strokeStyle = 'rgba(40,38,34,0.35)'; ctx.lineWidth = 1;
    for (let c = 0; c < 5; c++) {
      let cx = Math.random() * 512, cy = Math.random() * 512;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      for (let s = 0; s < 6; s++) { cx += THREE.MathUtils.randFloatSpread(28); cy += THREE.MathUtils.randFloatSpread(28); ctx.lineTo(cx, cy); }
      ctx.stroke();
    }
    // oil stains
    for (let i = 0; i < 7; i++) {
      const gx = 60 + Math.random() * 392, gz = 60 + Math.random() * 392, r = 14 + Math.random() * 26;
      const grad = ctx.createRadialGradient(gx, gz, 0, gx, gz, r);
      grad.addColorStop(0, 'rgba(20,20,18,0.45)'); grad.addColorStop(1, 'rgba(20,20,18,0)');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(gx, gz, r, 0, Math.PI * 2); ctx.fill();
    }
    // faint curved tire scuff marks where cars pull up to the pumps
    ctx.strokeStyle = 'rgba(18,18,16,0.28)';
    for (let i = 0; i < 3; i++) {
      ctx.lineWidth = 3 + Math.random() * 2;
      const startX = 80 + Math.random() * 350;
      ctx.beginPath();
      ctx.moveTo(startX, 480);
      ctx.quadraticCurveTo(startX + THREE.MathUtils.randFloatSpread(60), 300, startX + THREE.MathUtils.randFloatSpread(40), 140);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  function fasciaTexture() {
    const [canvas, ctx] = makeCanvas(512, 128);
    ctx.fillStyle = '#e6e2d8'; ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#c8291f'; ctx.fillRect(0, 0, 512, 42);
    ctx.fillStyle = '#153a6b'; ctx.fillRect(0, 84, 512, 44);
    // subtle brushed-metal streaking on the white middle band
    ctx.globalAlpha = 0.06;
    for (let i = 0; i < 160; i++) { ctx.fillStyle = Math.random() < 0.5 ? '#000' : '#fff'; ctx.fillRect(Math.random() * 512, 42, Math.random() * 40 + 4, 1); }
    ctx.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(2, 1);
    return tex;
  }
  function ceilingTexture() {
    const [canvas, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#f4f2ec'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(120,118,110,0.4)'; ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo((256 / 4) * i, 0); ctx.lineTo((256 / 4) * i, 256); ctx.stroke(); }
    ctx.fillStyle = '#fff7cf';
    for (const [x, y] of [[64, 64], [192, 64], [64, 192], [192, 192]]) { ctx.fillRect(x - 26, y - 10, 52, 20); }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  function priceSignTexture() {
    const [canvas, ctx] = makeCanvas(256, 320);
    ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, 256, 320);
    ctx.fillStyle = '#c8291f'; ctx.fillRect(8, 8, 240, 70);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 46px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('GAS', 128, 46);
    ctx.fillStyle = '#111'; ctx.fillRect(8, 90, 240, 220);
    ctx.fillStyle = '#ff2f2f'; ctx.font = 'bold 34px monospace'; ctx.textAlign = 'left';
    ctx.fillText('REG', 20, 140);
    ctx.fillText('3.79', 130, 140);
    ctx.fillStyle = '#ffb52e';
    ctx.fillText('PLUS', 20, 200);
    ctx.fillText('4.09', 130, 200);
    ctx.fillStyle = '#4dff88';
    ctx.fillText('DIESEL', 20, 260);
    ctx.fillText('4.35', 20, 300);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  function pumpScreenTexture() {
    const [canvas, ctx] = makeCanvas(128, 96);
    ctx.fillStyle = '#04241a'; ctx.fillRect(0, 0, 128, 96);
    ctx.fillStyle = '#35ff9c'; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'center';
    ctx.fillText('PRESS', 64, 30);
    ctx.fillText('START', 64, 55);
    ctx.fillStyle = '#1fae6a'; ctx.fillRect(10, 70, 108, 14);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  // Small illuminated pump-number plaque ("1", "2", "3"…) so each island
  // actually reads as a distinct, numbered pump like a real forecourt.
  const pumpNumberTextureCache = new Map();
  function pumpNumberTexture(n) {
    if (pumpNumberTextureCache.has(n)) return pumpNumberTextureCache.get(n);
    const [canvas, ctx] = makeCanvas(64, 64);
    ctx.fillStyle = '#0d2a1c'; ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = '#35ff9c'; ctx.lineWidth = 3; ctx.strokeRect(3, 3, 58, 58);
    ctx.fillStyle = '#7dffc0'; ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(n), 32, 34);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    pumpNumberTextureCache.set(n, tex);
    return tex;
  }
  // Small selector decal (grade buttons) for the side of each pump body.
  function pumpGradeTexture() {
    const [canvas, ctx] = makeCanvas(64, 128);
    ctx.fillStyle = '#e9e7df'; ctx.fillRect(0, 0, 64, 128);
    const rows = [['#ff2f2f', 'REG'], ['#ffb52e', 'PLS'], ['#2fa845', 'DSL']];
    rows.forEach(([color, label], i) => {
      const y = 8 + i * 40;
      ctx.fillStyle = color; ctx.fillRect(6, y, 22, 26);
      ctx.fillStyle = '#1a1a1a'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, 32, y + 13);
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  function kioskBrickTexture() {
    const [canvas, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#d8d0bd'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(120,110,95,0.35)'; ctx.lineWidth = 2;
    for (let row = 0; row < 8; row++) {
      const y = row * 32; const offset = row % 2 === 0 ? 0 : 32;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
      for (let x = -32 + offset; x < 256; x += 64) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 32); ctx.stroke(); }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1.5, 1);
    return tex;
  }
  function foundationBrickTexture() {
    const [canvas, ctx] = makeCanvas(128, 64);
    ctx.fillStyle = '#8a7e72'; ctx.fillRect(0, 0, 128, 64);
    ctx.strokeStyle = 'rgba(60,52,44,0.45)'; ctx.lineWidth = 2;
    for (let row = 0; row < 4; row++) {
      const y = row * 16; const offset = row % 2 === 0 ? 0 : 16;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
      for (let x = -16 + offset; x < 128; x += 32) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 16); ctx.stroke(); }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    return tex;
  }

  const padMat = new THREE.MeshStandardMaterial({ map: padTexture(), roughness: 0.95 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xd8d4c6, roughness: 0.85 });
  const trussMat = new THREE.MeshStandardMaterial({ color: 0x3a3f43, metalness: 0.6, roughness: 0.4 });
  const columnMat = new THREE.MeshPhysicalMaterial({ color: 0xe7e4da, roughness: 0.5, metalness: 0.08, clearcoat: 0.35, clearcoatRoughness: 0.35 });
  const columnBaseMat = new THREE.MeshStandardMaterial({ color: 0x9a968a, roughness: 0.9 });
  const fasciaMat = new THREE.MeshPhysicalMaterial({ map: fasciaTexture(), roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 });
  const ceilingMat = new THREE.MeshStandardMaterial({ map: ceilingTexture(), emissiveMap: ceilingTexture(), emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.6 });
  const canopyEdgeGlowMat = new THREE.MeshStandardMaterial({ color: 0xfff4c9, emissive: 0xffd97a, emissiveIntensity: 1.6, roughness: 0.4 });
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xf2c21a, roughness: 0.5 });
  const bollardCapMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
  const bollardChainMat = new THREE.MeshStandardMaterial({ color: 0x2a2d30, metalness: 0.6, roughness: 0.4 });
  const pumpBodyMat = new THREE.MeshPhysicalMaterial({ color: 0xf0efe8, roughness: 0.38, metalness: 0.06, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  const pumpTrimMat = new THREE.MeshStandardMaterial({ color: 0x153a6b, roughness: 0.4, metalness: 0.15 });
  const pumpRedMat = new THREE.MeshStandardMaterial({ color: 0xc8291f, roughness: 0.4 });
  const pumpScreenMat = new THREE.MeshStandardMaterial({ map: pumpScreenTexture(), emissiveMap: pumpScreenTexture(), emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.3 });
  const pumpGradeMat = new THREE.MeshStandardMaterial({ map: pumpGradeTexture(), roughness: 0.55 });
  const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x2a2d30, metalness: 0.7, roughness: 0.35 });
  const nozzleGripMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.75 });
  const hoseMat = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.85 });
  const kioskWallMat = new THREE.MeshStandardMaterial({ map: kioskBrickTexture(), roughness: 0.85 });
  const kioskFoundationMat = new THREE.MeshStandardMaterial({ map: foundationBrickTexture(), roughness: 0.9 });
  const kioskGlassMat = new THREE.MeshPhysicalMaterial({ color: 0x9dc8e8, roughness: 0.1, metalness: 0.08, transparent: true, opacity: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.1, reflectivity: 0.6 });
  const kioskDoorMat = new THREE.MeshStandardMaterial({ color: 0x2c3236, roughness: 0.5, metalness: 0.2 });
  const kioskTrimMat = new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.6 });
  const kioskRoofMat = new THREE.MeshStandardMaterial({ color: 0x33383c, roughness: 0.7 });
  const acUnitMat = new THREE.MeshStandardMaterial({ color: 0xbdc0c2, roughness: 0.6, metalness: 0.3 });
  const openSignMat = new THREE.MeshStandardMaterial({ color: 0xff3d3d, emissive: 0xff1a1a, emissiveIntensity: 1.4 });
  const trashCanMat = new THREE.MeshStandardMaterial({ color: 0x2c5c3a, roughness: 0.6, metalness: 0.2 });
  const signPoleMat = new THREE.MeshStandardMaterial({ color: 0x2a2d30, metalness: 0.55, roughness: 0.45 });
  const priceSignMat = new THREE.MeshStandardMaterial({ map: priceSignTexture(), emissiveMap: priceSignTexture(), emissive: 0xffffff, emissiveIntensity: 0.65, side: THREE.DoubleSide });
  const cameraMat = new THREE.MeshStandardMaterial({ color: 0x1c1e20, metalness: 0.5, roughness: 0.4 });
  const cameraLensMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, metalness: 0.7, roughness: 0.15 });
  const iceMachineMat = new THREE.MeshStandardMaterial({ color: 0x1c5fa8, roughness: 0.5, metalness: 0.1 });
  const iceMachineTrimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
  const airPumpMat = new THREE.MeshStandardMaterial({ color: 0xd8d4c6, roughness: 0.6 });
  const hoseReelMat = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.6 });
  const lightFixtureMat = new THREE.MeshStandardMaterial({ color: 0xf7f2d8, emissive: 0xfff2b0, emissiveIntensity: 2.2, roughness: 0.4 });
  const lightHousingMat = new THREE.MeshStandardMaterial({ color: 0x2a2d30, metalness: 0.6, roughness: 0.35 });
  const gutterMat = new THREE.MeshStandardMaterial({ color: 0x54595d, metalness: 0.5, roughness: 0.4 });
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xbfc3c4, metalness: 0.55, roughness: 0.35, side: THREE.DoubleSide });

  function arrowTexture() {
    const [canvas, ctx] = makeCanvas(128, 256);
    ctx.clearRect(0, 0, 128, 256);
    ctx.fillStyle = 'rgba(238,232,214,0.85)';
    ctx.beginPath();
    ctx.moveTo(64, 20); ctx.lineTo(104, 90); ctx.lineTo(80, 90); ctx.lineTo(80, 236); ctx.lineTo(48, 236); ctx.lineTo(48, 90); ctx.lineTo(24, 90);
    ctx.closePath(); ctx.fill();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  const arrowMat = new THREE.MeshStandardMaterial({ map: arrowTexture(), transparent: true, roughness: 0.9 });

  // Bump this to grow/shrink the whole station uniformly (canopy, pumps,
  // kiosk, sign all scale together since they're built relative to the
  // group's own origin). 1.0 = the size modeled above.
  const STATION_SCALE = 1.6;
  // Local-space half-extents of the built station footprint (measured from
  // the sign totem at x≈-5.4 to the far kiosk corner at x≈KX+2.6≈7.1, and
  // similarly in z), used by the placement/avoidance logic below.
  const STATION_LOCAL_HALF_X = 8.4;
  const STATION_LOCAL_HALF_Z = 9.2;
  const STATION_LOCAL_CENTER_X = 1.2;
  const STATION_LOCAL_CENTER_Z = -1.0;
  const STATION_CLEARANCE_RADIUS = Math.hypot(STATION_LOCAL_HALF_X, STATION_LOCAL_HALF_Z) * STATION_SCALE;

  function buildGasStation(position, rotationY) {
    const group = new THREE.Group();
    group.position.copy(position);
    group.rotation.y = rotationY;
    const batch = createBatcher(group);
    const add = (geo, mat, x, y, z, rx, ry, rz) => batch.add(geo, mat, fmat(x, y, z, rx, ry, rz));

    // --- Concrete pad with curb border ---
    const PAD_W = 11, PAD_D = 8;
    const pad = new THREE.Mesh(new THREE.BoxGeometry(PAD_W, 0.14, PAD_D), padMat);
    pad.position.set(1.2, 0.07, 0);
    group.add(pad);
    for (const [cx, cz, cw, cd] of [[1.2, -PAD_D / 2 - 0.15, PAD_W, 0.3], [1.2, PAD_D / 2 + 0.15, PAD_W, 0.3], [1.2 - PAD_W / 2 - 0.15, 0, 0.3, PAD_D], [1.2 + PAD_W / 2 + 0.15, 0, 0.3, PAD_D]]) {
      add(new THREE.BoxGeometry(cw, 0.22, cd), curbMat, cx, 0.11, cz);
    }

    // --- Canopy: steel columns + roof trusses + fascia + lit ceiling ---
    const CANOPY_Y = 4.6;
    const colPositions = [[-3.2, -2.6], [-3.2, 2.6], [4.6, -2.6], [4.6, 2.6]];
    for (const [x, z] of colPositions) {
      add(new THREE.CylinderGeometry(0.45, 0.55, 0.25, 12), columnBaseMat, x, 0.16, z);
      add(toCreasedNormals(new THREE.CylinderGeometry(0.22, 0.22, CANOPY_Y - 0.3, 14), 0.6), columnMat, x, (CANOPY_Y - 0.3) / 2 + 0.28, z);
      add(new RoundedBoxGeometry(0.5, 0.35, 0.5, 1, 0.04), columnMat, x, CANOPY_Y - 0.05, z);
      // gusset plate where the column meets the roof deck, a small but
      // telling structural detail real canopies almost always have
      add(new THREE.BoxGeometry(0.62, 0.06, 0.36), trussMat, x, CANOPY_Y + 0.14, z);
    }
    // diagonal knee braces from each column top to the roof edge — sells
    // the idea the canopy is actually load-bearing rather than floating
    for (const [x, z] of colPositions) {
      const braceEndX = x > 0.7 ? x - 1.1 : x + 1.1;
      fstrut(batch, trussMat, new THREE.Vector3(x, CANOPY_Y - 0.55, z), new THREE.Vector3(braceEndX, CANOPY_Y + 0.55, z * 0.55), 0.05);
    }
    // roof deck + downstand fascia band on all 4 sides
    const roofDeck = new THREE.Mesh(new RoundedBoxGeometry(9.2, 0.3, 6.6, 1, 0.05), fasciaMat);
    roofDeck.position.set(0.7, CANOPY_Y + 0.55, 0);
    group.add(roofDeck);
    const roofTop = new THREE.Mesh(new RoundedBoxGeometry(9.5, 0.08, 6.9, 1, 0.03), columnMat);
    roofTop.position.set(0.7, CANOPY_Y + 0.75, 0);
    group.add(roofTop);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(8.9, 6.3), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0.7, CANOPY_Y + 0.39, 0);
    group.add(ceiling);
    // continuous glowing trim line along the bottom edge of the fascia,
    // reading as a lit LED strip at dusk/night in addition to the recessed
    // downlights further below
    for (const [ex, ez, ew, ed] of [[0.7, -3.02, 9.0, 0.05], [0.7, 3.02, 9.0, 0.05], [-3.78, 0, 0.05, 6.2], [5.18, 0, 0.05, 6.2]]) {
      add(new THREE.BoxGeometry(ew, 0.03, ed), canopyEdgeGlowMat, ex, CANOPY_Y + 0.39, ez);
    }
    // truss lattice under the deck (visual detail, batched)
    for (let i = -3; i <= 4; i++) {
      add(new THREE.BoxGeometry(0.08, 0.45, 6.2), trussMat, i * 1.05, CANOPY_Y + 0.25, 0);
    }
    add(new THREE.BoxGeometry(9.0, 0.08, 0.08), trussMat, 0.7, CANOPY_Y + 0.1, -3.0);
    add(new THREE.BoxGeometry(9.0, 0.08, 0.08), trussMat, 0.7, CANOPY_Y + 0.1, 3.0);
    // cable conduit run tucked under the truss line, a small industrial detail
    add(new THREE.CylinderGeometry(0.035, 0.035, 8.8, 8), trussMat, 0.7, CANOPY_Y + 0.02, -2.4, 0, 0, Math.PI / 2);

    // --- Pump islands (2 islands, 2-sided dispensers each) ---
    let pumpNumber = 1;
    for (const ix of [-1.2, 3.6]) {
      const islandGeo = new RoundedBoxGeometry(1.5, 0.28, 3.4, 2, 0.06);
      add(islandGeo, curbMat, ix, 0.14, 0);
      for (const iz of [-0.85, 0.85]) {
        const thisPumpNumber = pumpNumber++;
        const pumpNumberMat = new THREE.MeshStandardMaterial({ map: pumpNumberTexture(thisPumpNumber), emissiveMap: pumpNumberTexture(thisPumpNumber), emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.4 });
        // pump body — rounded + creased for soft, moulded-plastic shading
        add(toCreasedNormals(new RoundedBoxGeometry(0.7, 1.35, 0.55, 2, 0.06), 0.7), pumpBodyMat, ix, 0.28 + 0.675, iz);
        add(new THREE.BoxGeometry(0.72, 0.22, 0.02), pumpTrimMat, ix, 0.28 + 1.15, iz + 0.285);
        add(new THREE.BoxGeometry(0.72, 0.22, 0.02), pumpTrimMat, ix, 0.28 + 1.15, iz - 0.285);
        add(new THREE.BoxGeometry(0.72, 0.06, 0.57), pumpRedMat, ix, 0.28 + 1.36, iz);
        // number plaque on top of the canopy-facing side
        add(new THREE.PlaneGeometry(0.26, 0.26), pumpNumberMat, ix, 0.28 + 1.22, iz + 0.29, 0, 0, 0);
        // screen (front face)
        add(new THREE.PlaneGeometry(0.42, 0.32), pumpScreenMat, ix, 0.28 + 0.95, iz + 0.28, 0, 0, 0);
        // fuel-grade selector decal on the side
        add(new THREE.PlaneGeometry(0.22, 0.44), pumpGradeMat, ix + (iz > 0 ? 0.36 : -0.36), 0.28 + 0.8, iz, 0, Math.PI / 2 * (iz > 0 ? 1 : -1), 0);
        // nozzle holster + curved, sagging hose (replaces the old stiff cylinder)
        const holsterX = ix + 0.4, holsterY = 0.28 + 0.55, holsterZ = iz + 0.24;
        add(new THREE.CylinderGeometry(0.055, 0.055, 0.24, 8), nozzleMat, holsterX, holsterY, holsterZ, 0, 0, Math.PI / 2);
        const hoseTop = new THREE.Vector3(ix + 0.3, 0.28 + 0.95, iz + 0.24);
        const nozzleRest = new THREE.Vector3(ix + 0.62, 0.28 + 0.16, iz + 0.6);
        fhose(batch, hoseMat, hoseTop, nozzleRest, 0.22, 0.022);
        // nozzle: handle + trigger guard + tapered spout, resting in the holster
        add(new THREE.CylinderGeometry(0.045, 0.05, 0.22, 8), nozzleGripMat, nozzleRest.x, nozzleRest.y, nozzleRest.z, Math.PI / 2.3, 0, 0);
        add(new THREE.BoxGeometry(0.05, 0.1, 0.02), nozzleGripMat, nozzleRest.x - 0.03, nozzleRest.y - 0.06, nozzleRest.z + 0.05);
        add(new THREE.ConeGeometry(0.04, 0.2, 10), nozzleMat, nozzleRest.x + 0.16, nozzleRest.y - 0.05, nozzleRest.z + 0.16, Math.PI * 0.92, 0, 0);
      }
      // bollards at the four corners of the island, linked by a light chain
      const bollardOffsets = [[-0.85, -1.75], [0.85, -1.75], [-0.85, 1.75], [0.85, 1.75]];
      for (const [bx, bz] of bollardOffsets) {
        add(new THREE.CylinderGeometry(0.09, 0.1, 0.75, 10), bollardMat, ix + bx, 0.38, bz);
        add(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 10), bollardCapMat, ix + bx, 0.76, bz);
      }
      fstrut(batch, bollardChainMat, new THREE.Vector3(ix + bollardOffsets[0][0], 0.62, bollardOffsets[0][1]), new THREE.Vector3(ix + bollardOffsets[1][0], 0.62, bollardOffsets[1][1]), 0.014);
      fstrut(batch, bollardChainMat, new THREE.Vector3(ix + bollardOffsets[2][0], 0.62, bollardOffsets[2][1]), new THREE.Vector3(ix + bollardOffsets[3][0], 0.62, bollardOffsets[3][1]), 0.014);
    }

    // --- Kiosk / convenience store ---
    const KX = 4.5, KZ = -6.2;
    add(new THREE.BoxGeometry(4.6, 3.1, 3.8), kioskWallMat, KX, 1.55, KZ);
    // brick foundation course + trim cap
    add(new THREE.BoxGeometry(4.68, 0.4, 3.88), kioskFoundationMat, KX, 0.2, KZ);
    add(new THREE.BoxGeometry(4.7, 0.15, 3.9), kioskTrimMat, KX, 0.43, KZ);
    // front glazing with mullions
    add(new THREE.BoxGeometry(3.4, 1.5, 0.08), kioskGlassMat, KX, 1.55, KZ + 1.8);
    add(new THREE.BoxGeometry(3.6, 0.12, 0.1), kioskTrimMat, KX, 2.35, KZ + 1.9);
    add(new THREE.BoxGeometry(0.06, 1.5, 0.1), kioskTrimMat, KX - 1.1, 1.55, KZ + 1.9);
    add(new THREE.BoxGeometry(0.06, 1.5, 0.1), kioskTrimMat, KX + 0.5, 1.55, KZ + 1.9);
    add(new THREE.BoxGeometry(3.6, 0.06, 0.1), kioskTrimMat, KX, 1.55, KZ + 1.9);
    // door
    add(new THREE.BoxGeometry(0.95, 2.0, 0.08), kioskDoorMat, KX + 1.7, 1.0, KZ + 1.91);
    add(new THREE.BoxGeometry(0.25, 0.35, 0.1), kioskGlassMat, KX + 1.7, 1.35, KZ + 1.93);
    // roof with overhang + parapet trim
    add(new THREE.BoxGeometry(5.2, 0.3, 4.3), kioskRoofMat, KX, 3.25, KZ);
    add(new THREE.BoxGeometry(5.3, 0.12, 4.4), kioskTrimMat, KX, 3.45, KZ);
    // gutter + downspout along the front eave
    add(new THREE.CylinderGeometry(0.05, 0.05, 4.5, 8), gutterMat, KX, 3.05, KZ + 2.18, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.035, 0.035, 3.1, 6), gutterMat, KX - 2.55, 1.55, KZ + 2.18);
    // AC condenser unit + small rooftop vent stack on the roof
    add(new RoundedBoxGeometry(1.1, 0.55, 0.8, 2, 0.05), acUnitMat, KX - 1.4, 3.68, KZ - 1.2);
    add(new THREE.CylinderGeometry(0.09, 0.11, 0.5, 10), gutterMat, KX + 1.6, 3.65, KZ - 0.8);
    add(new THREE.CylinderGeometry(0.13, 0.11, 0.05, 10), gutterMat, KX + 1.6, 3.9, KZ - 0.8);
    // illuminated OPEN sign in the window
    add(new THREE.BoxGeometry(0.7, 0.25, 0.03), openSignMat, KX - 1.1, 1.9, KZ + 1.93);
    // small entrance awning
    add(new THREE.BoxGeometry(1.6, 0.08, 0.9), pumpRedMat, KX + 1.7, 2.35, KZ + 2.3);
    // trash can + air-pump stand near the store
    add(new THREE.CylinderGeometry(0.28, 0.24, 0.85, 10), trashCanMat, KX + 2.6, 0.42, KZ + 1.6);
    add(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 10), trashCanMat, KX + 2.6, 0.86, KZ + 1.6);

    // --- Recessed canopy light fixtures (match the lit ceiling texture) ---
    for (const [lx, lz] of [[-1.6, -1.6], [3.0, -1.6], [-1.6, 1.6], [3.0, 1.6]]) {
      add(new RoundedBoxGeometry(0.9, 0.06, 0.45, 1, 0.02), lightHousingMat, lx, CANOPY_Y + 0.32, lz);
      add(new THREE.BoxGeometry(0.7, 0.02, 0.3), lightFixtureMat, lx, CANOPY_Y + 0.29, lz);
    }

    // --- Security camera mounted on a canopy column ---
    add(new THREE.BoxGeometry(0.22, 0.18, 0.34), cameraMat, -3.2, CANOPY_Y - 0.55, -2.6 + 0.32, 0, Math.PI * 0.15, 0);
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 10), cameraLensMat, -3.2, CANOPY_Y - 0.55, -2.6 + 0.5, Math.PI / 2, 0, 0);

    // --- Air/vacuum pump stand beside the pump islands ---
    const AIR_X = 1.2, AIR_Z = -2.6;
    add(new THREE.CylinderGeometry(0.45, 0.5, 0.16, 10), curbMat, AIR_X, 0.08, AIR_Z);
    add(new THREE.CylinderGeometry(0.11, 0.13, 1.35, 10), airPumpMat, AIR_X, 0.75, AIR_Z);
    add(new RoundedBoxGeometry(0.5, 0.6, 0.4, 2, 0.04), airPumpMat, AIR_X, 1.5, AIR_Z);
    add(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 12), hoseReelMat, AIR_X, 1.55, AIR_Z + 0.24);
    fhose(batch, hoseMat, new THREE.Vector3(AIR_X + 0.16, 1.4, AIR_Z + 0.3), new THREE.Vector3(AIR_X + 0.95, 0.95, AIR_Z + 0.55), 0.28, 0.02);

    // --- Ice/vending machine by the kiosk entrance ---
    add(new RoundedBoxGeometry(0.9, 1.7, 0.75, 2, 0.05), iceMachineMat, KX - 2.6, 0.85, KZ + 1.7);
    add(new THREE.BoxGeometry(0.7, 0.5, 0.06), iceMachineTrimMat, KX - 2.6, 1.35, KZ + 2.08);

    // --- Lane direction arrows painted on the pad ---
    for (const [ax, az, rot] of [[-2.8, -2.6, 0], [-2.8, 2.6, Math.PI]]) {
      add(new THREE.PlaneGeometry(0.55, 1.1), arrowMat, ax, 0.16, az, -Math.PI / 2, rot, 0);
    }

    // --- Tall illuminated price-sign totem near the road ---
    const SIGN_X = -5.4, SIGN_Z = 0;
    add(new THREE.CylinderGeometry(0.35, 0.4, 0.2, 12), curbMat, SIGN_X, 0.1, SIGN_Z);
    add(new THREE.CylinderGeometry(0.16, 0.16, 5.6, 10), signPoleMat, SIGN_X, 2.9, SIGN_Z);
    const priceBoard = new THREE.Mesh(new RoundedBoxGeometry(1.9, 2.5, 0.15, 1, 0.04), priceSignMat);
    priceBoard.position.set(SIGN_X, 5.6, SIGN_Z);
    group.add(priceBoard);
    const priceBoardFrame = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.6, 0.06), signPoleMat);
    priceBoardFrame.position.set(SIGN_X, 5.6, SIGN_Z - 0.11);
    group.add(priceBoardFrame);
    // small rotating beacon + satellite dish on top of the totem for a
    // finished, "always-on" silhouette against the sky
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 10), pumpRedMat, SIGN_X, 6.98, SIGN_Z);
    add(new THREE.SphereGeometry(0.07, 8, 6), canopyEdgeGlowMat, SIGN_X, 7.08, SIGN_Z);

    // --- Small dish antenna on the kiosk roof, built with a Lathe profile
    //     so it reads as a real dish rather than a flat disc ---
    const dishProfile = [];
    for (let i = 0; i <= 10; i++) { const r = (0.34 * i) / 10; dishProfile.push(new THREE.Vector2(r, 0.12 * (r / 0.34) ** 2)); }
    const dish = new THREE.Mesh(new THREE.LatheGeometry(dishProfile, 20), dishMat);
    dish.rotation.x = -1.0;
    dish.position.set(KX + 1.6, 3.62, KZ - 1.9);
    group.add(dish);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), gutterMat, KX + 1.6, 3.48, KZ - 1.9, 1.0, 0, 0);

    batch.flush();
    group.scale.setScalar(STATION_SCALE);
    group.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    scene.add(group);

    // --- Collision footprints (world-space, computed once here since the
    // station never moves after placement) ---
    const cos = Math.cos(rotationY), sin = Math.sin(rotationY);
    const swapsAxes = Math.abs(sin) > 0.5;
    function worldCollider(localX, localZ, halfW, halfD, radius) {
      const sx = localX * STATION_SCALE, sz = localZ * STATION_SCALE;
      const worldX = position.x + (sx * cos + sz * sin);
      const worldZ = position.z + (-sx * sin + sz * cos);
      if (radius !== undefined) return { type: 'circle', x: worldX, z: worldZ, radius: radius * STATION_SCALE };
      const halfWidth = (swapsAxes ? halfD : halfW) * STATION_SCALE;
      const halfDepth = (swapsAxes ? halfW : halfD) * STATION_SCALE;
      return { type: 'box', x: worldX, z: worldZ, halfWidth, halfDepth };
    }
    const colliders = [
      worldCollider(KX, KZ, 2.4, 2.0),           // kiosk building
      worldCollider(-1.2, 0, 0.85, 1.9),         // pump island 1
      worldCollider(3.6, 0, 0.85, 1.9),          // pump island 2
      worldCollider(SIGN_X, SIGN_Z, undefined, undefined, 0.42), // sign pole
      worldCollider(AIR_X, AIR_Z, undefined, undefined, 0.5),    // air pump stand
    ];
    return { group, colliders };
  }

  // ---- Placement clearance against houses & other structures --------------
  // Returns the world-space footprint center/radius of a station that would
  // be built at `position` with the given rotation, used purely for
  // clearance checks (cheap — no geometry built).
  function stationFootprintAt(position, rotationY) {
    const cos = Math.cos(rotationY), sin = Math.sin(rotationY);
    const sx = STATION_LOCAL_CENTER_X * STATION_SCALE, sz = STATION_LOCAL_CENTER_Z * STATION_SCALE;
    return {
      x: position.x + (sx * cos + sz * sin),
      z: position.z + (-sx * sin + sz * cos),
      radius: STATION_CLEARANCE_RADIUS,
    };
  }
  function overlapsExistingBuilding(position, rotationY) {
    const footprint = stationFootprintAt(position, rotationY);
    return structures.some((structure) => {
      if (structure.type !== 'building' || structure.destroyed) return false;
      const b = structure.object;
      const buildingRadius = Math.max(b.userData.collisionHalfWidth || 8, b.userData.collisionHalfDepth || 8);
      return Math.hypot(footprint.x - b.position.x, footprint.z - b.position.z) < footprint.radius + buildingRadius + 3;
    });
  }
  function overlapsPlacedStation(position, rotationY) {
    const footprint = stationFootprintAt(position, rotationY);
    return stations.some((s) => Math.hypot(footprint.x - s.position.x, footprint.z - s.position.z) < footprint.radius * 1.6);
  }

  // ---- Strategic placement -------------------------------------------------
  // Place stations along the road grid, offset from intersections (near
  // "town" clusters of houses) and clear of the shoulder/sidewalk, similar in
  // spirit to how street lamps and houses are positioned in main.js.
  function placeStations() {
    const count = roadLayout.count;
    const spacing = roadLayout.spacing;
    const roadHalfWidth = roadLayout.halfWidth;
    // Spread stations across the whole grid (not just the intersections
    // nearest the center) by picking points out toward the edges too.
    // Fewer entries here = fewer stations. Each line is one station.
    const placements = [
      { ix: 0, iz: 0, along: spacing * 0.32, horizontal: true, side: 1 },
      { ix: -count, iz: 1, along: spacing * 0.28, horizontal: true, side: -1 },
      { ix: -1, iz: count, along: spacing * 0.3, horizontal: true, side: 1 },
    ].filter(p => Math.abs(p.ix) <= count && Math.abs(p.iz) <= count);

    placements.forEach((p, index) => {
      const shoulder = roadHalfWidth + 10.4;
      let x, z, rotationY;
      if (p.horizontal) {
        x = p.ix * spacing + p.along;
        z = p.iz * spacing + p.side * shoulder;
        rotationY = p.side > 0 ? Math.PI : 0;
      } else {
        x = p.ix * spacing + p.side * shoulder;
        z = p.iz * spacing + p.along;
        rotationY = p.side > 0 ? -Math.PI / 2 : Math.PI / 2;
      }
      let position = new THREE.Vector3(x, 0, z);
      if (isPointOnRoad(x, z, 4)) return; // safety check, skip if it lands on a road

      // If a house (or an already-placed station) already occupies this
      // spot, slide the station further along the road shoulder in either
      // direction until it finds clear ground, rather than dropping it on
      // top of a building.
      let attempt = 0;
      while ((overlapsExistingBuilding(position, rotationY) || overlapsPlacedStation(position, rotationY) || isPointOnRoad(position.x, position.z, 4)) && attempt < 10) {
        attempt++;
        const nudge = attempt * 14 * (attempt % 2 === 0 ? -1 : 1);
        if (p.horizontal) position = new THREE.Vector3(x + nudge, 0, z);
        else position = new THREE.Vector3(x, 0, z + nudge);
      }
      if (overlapsExistingBuilding(position, rotationY) || overlapsPlacedStation(position, rotationY) || isPointOnRoad(position.x, position.z, 4)) return; // give up cleanly rather than overlap something

      const { group: mesh, colliders } = buildGasStation(position, rotationY);
      stations.push({ mesh, position, name: `Gas Station ${index + 1}`, colliders });
    });
  }
  placeStations();

  // ---- Vehicle collision ---------------------------------------------------
  // Solid parts of the station (kiosk, pump islands, sign pole, air pump)
  // block the vehicle like buildings/street lamps do elsewhere in the game;
  // the open concrete pad and canopy area stay driveable.
  function resolveVehicleCollision() {
    const p = vehicle.position;
    const margin = 1.3;
    for (const station of stations) {
      for (const collider of station.colliders) {
        if (collider.type === 'circle') {
          const dx = p.x - collider.x, dz = p.z - collider.z;
          const dist = Math.hypot(dx, dz);
          const minDist = collider.radius + margin;
          if (dist >= minDist || dist < 0.0001) continue;
          const nx = dx / dist, nz = dz / dist;
          p.x = collider.x + nx * minDist;
          p.z = collider.z + nz * minDist;
        } else {
          const dx = p.x - collider.x, dz = p.z - collider.z;
          const ox = collider.halfWidth + margin - Math.abs(dx);
          const oz = collider.halfDepth + margin - Math.abs(dz);
          if (ox <= 0 || oz <= 0) continue;
          if (ox < oz) p.x += Math.sign(dx || 1) * ox;
          else p.z += Math.sign(dz || 1) * oz;
        }
        vehicle.velocity = 0;
        vehicle.externalVelocity.x = 0;
        vehicle.externalVelocity.z = 0;
      }
    }
  }

  // ---- Consumption & proximity ---------------------------------------------
  let nearestStation = null;
  let lastVelocity = 0;

  function consumeFuel(dt) {
    const stats = currentStats();
    const state = currentState();
    const tier = currentTier();
    if (state.fuel <= 0) { state.fuel = 0; return; }

    const speedFraction = THREE.MathUtils.clamp(Math.abs(vehicle.velocity) / Math.max(tier.speed, 1), 0, 1);
    const accel = Math.abs(vehicle.velocity - lastVelocity) / Math.max(dt, 0.0001);
    lastVelocity = vehicle.velocity;
    const accelFactor = THREE.MathUtils.clamp(accel / (tier.acceleration * 3 || 10), 0, 1);

    const nearestStormDistance = getNearestTornadoDistance();
    const stormFactor = nearestStormDistance < 60 ? THREE.MathUtils.lerp(1.35, 1, THREE.MathUtils.clamp(nearestStormDistance / 60, 0, 1)) : 1;

    // idle vehicles still sip a little fuel (accessories/engine), moving ones burn more.
    const baseIdleBurn = 0.03;
    const movingBurn = (0.25 + speedFraction * 0.9 + accelFactor * 0.4) * (tier.weight || 1);
    const consumption = (baseIdleBurn + movingBurn) * stats.fuelConsumption * stats.fuelEfficiency * stormFactor * dt;

    const reserve = stats.fuelCapacity * stats.emergencyReserveFraction;
    state.fuel = Math.max(-reserve, state.fuel - consumption);
    if (state.fuel < 0) state.fuel = Math.max(0, state.fuel); // reserve is for future upgrades; default reserve is 0
  }

  function updateStationProximity() {
    nearestStation = null;
    let bestDist = INTERACTION_RADIUS;
    for (const station of stations) {
      const d = vehicle.position.distanceTo(station.position);
      if (d <= bestDist) { bestDist = d; nearestStation = station; }
    }
    gasPrompt.style.display = nearestStation && !panelOpen ? 'block' : 'none';
    if (!nearestStation && panelOpen) closePanel();
  }

  function enforceOutOfFuel() {
    const state = currentState();
    if (state.fuel <= 0) {
      vehicle.velocity = 0;
      vehicle.externalVelocity.x *= 0.9;
      vehicle.externalVelocity.z *= 0.9;
    }
  }

  // ---- Minimap integration --------------------------------------------------
  function getStationPositions() {
    return stations.map((s) => ({ x: s.position.x, z: s.position.z, name: s.name, radius: STATION_CLEARANCE_RADIUS }));
  }

  function drawMinimapMarkers(ctx, worldToLocal) {
    for (const station of stations) {
      const p = worldToLocal(station.position.x, station.position.z);
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#2fa845';
      ctx.fill();
      ctx.strokeStyle = '#eaffea';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#eaffea';
      ctx.font = 'bold 6px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('G', p.x, p.y + 2);
      ctx.restore();
    }
  }

  // ---- Future-compatibility hooks -------------------------------------------
  // These let a later upgrade/economy system modify a tier's fuel behavior
  // without touching this module's internals.
  function setTierFuelCapacity(tierIndex, capacity) {
    vehicleTiers[tierIndex].fuelCapacity = capacity;
    fuelStateByTier[tierIndex].fuel = Math.min(fuelStateByTier[tierIndex].fuel, capacity);
  }
  function setTierFuelEfficiency(tierIndex, efficiencyMultiplier) {
    vehicleTiers[tierIndex].fuelEfficiency = efficiencyMultiplier;
  }
  function setTierEmergencyReserve(tierIndex, reserveFraction) {
    vehicleTiers[tierIndex].emergencyReserveFraction = reserveFraction;
  }
  function setTierRefuelSpeed(tierIndex, speedMultiplier) {
    vehicleTiers[tierIndex].refuelSpeedMultiplier = speedMultiplier;
  }

  function update(dt) {
    consumeFuel(dt);
    updateStationProximity();
    resolveVehicleCollision();
    enforceOutOfFuel();
    if (refueling) tryFillTick(dt);
    updateFuelHUD();
    updateGasPanel();
  }

  return {
    update,
    getStationPositions,
    drawMinimapMarkers,
    resolveVehicleCollision,
    getFuelFraction: () => currentState().fuel / Math.max(currentStats().fuelCapacity, 0.001),
    isOutOfFuel: () => currentState().fuel <= 0,
    setTierFuelCapacity,
    setTierFuelEfficiency,
    setTierEmergencyReserve,
    setTierRefuelSpeed,
  };
}