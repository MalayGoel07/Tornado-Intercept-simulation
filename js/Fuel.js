import * as THREE from 'three';
import { GAS_INTERACTION_RADIUS } from './buildings.js';

// Fuel.js  -  fuel economy, HUD, gas-station panel, minimap markers.
// Gas-station MESHES, PLACEMENT and COLLISION now live in buildings.js / main.js.
// main.js passes in `stations` = [{ x, z, name, group, ... }] (canopy-centre anchor).

const FUEL_WARNING_FRACTION = 0.25;
const FUEL_CRITICAL_FRACTION = 0.10;
const REFUEL_RATE_UNITS_PER_SEC = 40;
const DEFAULT_FUEL_STATS_BY_TIER_NAME = {
  Sedan: { fuelCapacity: 100, fuelConsumption: 1.0, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 1.0 },
  'Dow-6': { fuelCapacity: 140, fuelConsumption: 1.3, fuelPricePerUnit: 1.8, refuelSpeedMultiplier: 0.9 },
  AIV: { fuelCapacity: 180, fuelConsumption: 1.6, fuelPricePerUnit: 2.1, refuelSpeedMultiplier: 0.8 },
  TIV: { fuelCapacity: 240, fuelConsumption: 2.1, fuelPricePerUnit: 2.6, refuelSpeedMultiplier: 0.65 }
};

function getFuelStats(tier) {
  const fallback = DEFAULT_FUEL_STATS_BY_TIER_NAME[tier.name] || DEFAULT_FUEL_STATS_BY_TIER_NAME.Sedan;
  return {
    fuelCapacity: tier.fuelCapacity ?? fallback.fuelCapacity,
    fuelConsumption: tier.fuelConsumption ?? fallback.fuelConsumption,
    fuelPricePerUnit: tier.fuelPricePerUnit ?? fallback.fuelPricePerUnit,
    refuelSpeedMultiplier: tier.refuelSpeedMultiplier ?? fallback.refuelSpeedMultiplier,
    fuelEfficiency: tier.fuelEfficiency ?? 1.0,
    emergencyReserveFraction: tier.emergencyReserveFraction ?? 0
  };
}

export function createFuelSystem({
  vehicle, vehicleTiers,
  stations = [],                                   // from main.js (buildGasStationMesh + computeServiceLayout)
  interactionRadius = GAS_INTERACTION_RADIUS,      // measured from the canopy centre
  getTierIndex, getCoins, spendCoins,
  getNearestTornadoDistance = () => Infinity,
  isEngineStarted = () => true
  // scene, vehicleGroup, groundSize, cityRegions, roadLayout, structures, isPointOnRoad are still
  // accepted by the call in main.js but ignored: placement no longer happens here.
}) {
  const fuelStateByTier = vehicleTiers.map(tier => ({ fuel: getFuelStats(tier).fuelCapacity }));
  const currentTier = () => vehicleTiers[getTierIndex()];
  const currentStats = () => getFuelStats(currentTier());
  const currentState = () => fuelStateByTier[getTierIndex()];

  // ------------------------------------------------------------------ UI
  const style = document.createElement('style');
  style.textContent = `
    #fuelHUD{position:fixed;right:20px;bottom:220px;z-index:0;font-family:inherit;color:#fff;user-select:none}
    #fuelHUD .fuelLabel{font-size:11px;font-weight:800;letter-spacing:1px;opacity:.85;margin-bottom:3px}
    #fuelHUD .fuelBarOuter{width:180px;height:16px;border-radius:8px;background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.25);overflow:hidden;position:relative}
    #fuelHUD .fuelBarFill{height:100%;width:100%;background:linear-gradient(90deg,#3ddc5a,#2fa845);transition:width .2s ease,background .3s ease}
    #fuelHUD .fuelBarText{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.8)}
    #fuelWarningToast{position:fixed;top:90px;left:50%;transform:translateX(-50%);z-index:9999;padding:8px 20px;border-radius:8px;font-weight:800;letter-spacing:1px;font-size:13px;display:none;box-shadow:0 4px 14px rgba(0,0,0,.5)}
    #fuelWarningToast.warning{display:block;background:rgba(153,120,0,.9);color:#fff5cf;border:1px solid #ffcf3d}
    #fuelWarningToast.critical{display:block;background:rgba(140,20,20,.92);color:#ffe0e0;border:1px solid #ff5c5c;animation:fuelPulse 1s infinite}
    @keyframes fuelPulse{0%,100%{opacity:1}50%{opacity:.55}}
    #gasPrompt{position:fixed;bottom:190px;left:50%;transform:translateX(-50%);z-index:9998;padding:8px 16px;border-radius:8px;background:rgba(20,30,20,.85);border:1px solid rgba(255,255,255,.25);color:#cfe8cf;font-weight:700;font-size:13px;display:none}
    #gasStationPanel{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:10000;width:280px;background:#14181b;border:2px solid rgba(255,255,255,.18);border-radius:12px;padding:18px;color:#fff;font-family:inherit;display:none;box-shadow:0 10px 40px rgba(0,0,0,.6)}
    #gasStationPanel h2{margin:0 0 4px;font-size:16px;letter-spacing:1px}
    #gasStationPanel .gasSub{font-size:11px;opacity:.6;margin-bottom:14px}
    #gasStationPanel .gasFuelRow{display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px}
    #gasStationPanel .gasBarOuter{width:100%;height:14px;border-radius:7px;background:rgba(0,0,0,.5);overflow:hidden;margin-bottom:14px}
    #gasStationPanel .gasBarFill{height:100%;background:linear-gradient(90deg,#3ddc5a,#2fa845);transition:width .15s linear}
    #gasStationPanel .gasCost{font-size:12px;opacity:.75;margin-bottom:10px}
    #gasStationPanel button{width:100%;padding:10px;border:none;border-radius:8px;background:linear-gradient(135deg,#2a7a4d,#175031);color:#fff;font-weight:800;letter-spacing:.5px;cursor:pointer;font-size:13px}
    #gasStationPanel button:disabled{opacity:.4;cursor:not-allowed}
    #gasStationPanel .gasClose{margin-top:8px;background:rgba(255,255,255,.08)!important}
    #gasStationPanel .gasComplete{color:#7dffa0;font-weight:800;font-size:12px;margin-top:8px;display:none;text-align:center}
  `;
  document.head.appendChild(style);

  const fuelHUD = document.createElement('div');
  fuelHUD.id = 'fuelHUD';
  fuelHUD.innerHTML = `<div class="fuelLabel">FUEL</div><div class="fuelBarOuter"><div class="fuelBarFill" id="fuelBarFill"></div><div class="fuelBarText" id="fuelBarText">100%</div></div>`;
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
  gasPanel.innerHTML = `<h2>⛽ GAS STATION</h2><div class="gasSub" id="gasStationName">Station</div><div class="gasFuelRow"><span>Fuel</span><span id="gasFuelText">0 / 0</span></div><div class="gasBarOuter"><div class="gasBarFill" id="gasBarFill"></div></div><div class="gasCost" id="gasCostText">Cost: 0 coins</div><button id="gasRefuelButton" type="button">REFUEL</button><div class="gasComplete" id="gasCompleteText">REFUEL COMPLETE</div><button class="gasClose" id="gasCloseButton" type="button">CLOSE</button>`;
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
  let costAccumulator = 0;
  let nearestStation = null;
  let lastVelocity = 0;

  function openPanel() { panelOpen = true; gasPanel.style.display = 'block'; gasCompleteText.style.display = 'none'; }
  function closePanel() { panelOpen = false; refueling = false; costAccumulator = 0; gasPanel.style.display = 'none'; }
  gasCloseButton.addEventListener('click', closePanel);

  function tryFillTick(dt) {
    const stats = currentStats(), state = currentState();
    if (state.fuel >= stats.fuelCapacity) { refueling = false; return; }
    const rate = REFUEL_RATE_UNITS_PER_SEC * stats.refuelSpeedMultiplier;
    const wanted = Math.min(rate * dt, stats.fuelCapacity - state.fuel);
    if (wanted <= 0) return;
    costAccumulator += wanted * stats.fuelPricePerUnit;
    const wholeCost = Math.floor(costAccumulator);
    if (wholeCost <= 0) {
      state.fuel = Math.min(stats.fuelCapacity, state.fuel + wanted);
    } else if (getCoins() < wholeCost) {
      costAccumulator = 0; refueling = false; return;
    } else if (spendCoins(wholeCost)) {
      costAccumulator -= wholeCost;
      state.fuel = Math.min(stats.fuelCapacity, state.fuel + wanted);
    }
    if (state.fuel >= stats.fuelCapacity - .001) {
      refueling = false; costAccumulator = 0;
      gasCompleteText.style.display = 'block';
    }
  }

  const startRefuel = () => { refueling = true; costAccumulator = 0; gasCompleteText.style.display = 'none'; };
  const stopRefuel = () => { refueling = false; };
  gasRefuelButton.addEventListener('mousedown', startRefuel);
  gasRefuelButton.addEventListener('mouseup', stopRefuel);
  gasRefuelButton.addEventListener('mouseleave', stopRefuel);
  gasRefuelButton.addEventListener('touchstart', e => { e.preventDefault(); startRefuel(); });
  gasRefuelButton.addEventListener('touchend', stopRefuel);
  gasRefuelButton.addEventListener('click', () => {
    const stats = currentStats(), state = currentState();
    const missing = stats.fuelCapacity - state.fuel;
    if (missing <= .001) return;
    const cost = Math.ceil(missing * stats.fuelPricePerUnit);
    if (getCoins() >= cost && spendCoins(cost)) {
      state.fuel = stats.fuelCapacity;
      gasCompleteText.style.display = 'block';
    }
  });

  window.addEventListener('keydown', e => {
    if (e.code !== 'KeyF') return;
    if (nearestStation && !panelOpen) openPanel();
  });

  function updateFuelHUD() {
    const stats = currentStats(), state = currentState();
    const fraction = THREE.MathUtils.clamp(state.fuel / Math.max(stats.fuelCapacity, .001), 0, 1);
    const pct = Math.round(fraction * 100);
    fuelBarFillEl.style.width = `${pct}%`;
    fuelBarTextEl.textContent = `${pct}%`;
    if (fraction <= FUEL_CRITICAL_FRACTION) fuelBarFillEl.style.background = 'linear-gradient(90deg,#ff5c3d,#c72a1a)';
    else if (fraction <= FUEL_WARNING_FRACTION) fuelBarFillEl.style.background = 'linear-gradient(90deg,#ffcf3d,#c78a1a)';
    else fuelBarFillEl.style.background = 'linear-gradient(90deg,#3ddc5a,#2fa845)';
    // --- new storm-cab HUD: mirror into hull-style fuel meter (replaces unit-name) ---
    const newFill = document.getElementById('fuelFill');
    const newValue = document.getElementById('fuelValue');
    const newMeter = document.getElementById('fuelMeter');
    if (newFill) newFill.style.width = `${pct}%`;
    if (newValue) newValue.textContent = `${pct}`;
    if (newMeter) newMeter.dataset.level = fraction <= FUEL_CRITICAL_FRACTION ? 'empty' : fraction <= FUEL_WARNING_FRACTION ? 'low' : 'ok';
    // hide the old floating fuel widget when the new cab HUD is mounted
    if (newFill && typeof fuelHUD !== 'undefined' && fuelHUD) fuelHUD.style.display = 'none';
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
    const stats = currentStats(), state = currentState();
    gasStationNameEl.textContent = nearestStation ? nearestStation.name : 'Station';
    gasFuelTextEl.textContent = `${Math.round(state.fuel)} / ${stats.fuelCapacity}`;
    gasBarFillEl.style.width = `${(state.fuel / stats.fuelCapacity) * 100}%`;
    const missing = stats.fuelCapacity - state.fuel;
    gasCostTextEl.textContent = missing <= .001 ? 'Tank is full' : `Cost to fill: ${Math.ceil(missing * stats.fuelPricePerUnit)} coins`;
    gasRefuelButton.disabled = missing <= .001;
    if (!nearestStation) closePanel();
  }

  // ------------------------------------------------------------------ fuel burn
  function consumeFuel(dt) {
    if (!isEngineStarted()) { lastVelocity = vehicle.velocity; return; }
    const stats = currentStats(), state = currentState(), tier = currentTier();
    if (state.fuel <= 0) { state.fuel = 0; return; }
    const speedFraction = THREE.MathUtils.clamp(Math.abs(vehicle.velocity) / Math.max(tier.speed, 1), 0, 1);
    const accel = Math.abs(vehicle.velocity - lastVelocity) / Math.max(dt, .0001);
    lastVelocity = vehicle.velocity;
    const accelFactor = THREE.MathUtils.clamp(accel / (tier.acceleration * 3 || 10), 0, 1);
    const stormDist = getNearestTornadoDistance();
    const stormFactor = stormDist < 60 ? THREE.MathUtils.lerp(1.35, 1, THREE.MathUtils.clamp(stormDist / 60, 0, 1)) : 1;
    const movingBurn = (.25 + speedFraction * .9 + accelFactor * .4) * (tier.weight || 1);
    const consumption = (.03 + movingBurn) * stats.fuelConsumption * stats.fuelEfficiency * stormFactor * dt;
    const reserve = stats.fuelCapacity * stats.emergencyReserveFraction;
    state.fuel = Math.max(-reserve, state.fuel - consumption);
    if (state.fuel < 0) state.fuel = Math.max(0, state.fuel);
  }

  // ------------------------------------------------------------------ stations (positions come from buildings.js layout)
  function updateStationProximity() {
    nearestStation = null;
    let best = interactionRadius;
    for (const s of stations) {
      const d = Math.hypot(vehicle.position.x - s.x, vehicle.position.z - s.z);
      if (d <= best) { best = d; nearestStation = s; }
    }
    gasPrompt.style.display = nearestStation && !panelOpen ? 'block' : 'none';
    if (!nearestStation && panelOpen) closePanel();
  }

  function enforceOutOfFuel() {
    if (currentState().fuel <= 0) {
      vehicle.velocity = 0;
      vehicle.externalVelocity.x *= .9;
      vehicle.externalVelocity.z *= .9;
    }
  }

  function getStationPositions() {
    return stations.map(s => ({ x: s.x, z: s.z, name: s.name, radius: interactionRadius }));
  }

  function drawMinimapMarkers(ctx, worldToLocal) {
    for (const s of stations) {
      const p = worldToLocal(s.x, s.z);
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

  function setTierFuelCapacity(i, capacity) {
    vehicleTiers[i].fuelCapacity = capacity;
    fuelStateByTier[i].fuel = Math.min(fuelStateByTier[i].fuel, capacity);
  }
  const setTierFuelEfficiency = (i, v) => { vehicleTiers[i].fuelEfficiency = v; };
  const setTierEmergencyReserve = (i, v) => { vehicleTiers[i].emergencyReserveFraction = v; };
  const setTierRefuelSpeed = (i, v) => { vehicleTiers[i].refuelSpeedMultiplier = v; };

  function update(dt) {
    consumeFuel(dt);
    updateStationProximity();
    enforceOutOfFuel();                       // collision is handled in main.js via resolveColliders(SERVICE_COLLIDERS)
    if (refueling) tryFillTick(dt);
    updateFuelHUD();
    updateGasPanel();
  }

  return {
    update,
    getStationPositions,
    drawMinimapMarkers,
    getFuelFraction: () => currentState().fuel / Math.max(currentStats().fuelCapacity, .001),
    isOutOfFuel: () => currentState().fuel <= 0,
    getTierFuel: (i) => fuelStateByTier[i]?.fuel ?? 0,
    setTierFuel: (i, value) => {
      if (!fuelStateByTier[i]) return;
      const capacity = getFuelStats(vehicleTiers[i]).fuelCapacity;
      fuelStateByTier[i].fuel = THREE.MathUtils.clamp(Number(value) || 0, 0, capacity);
      if (i === getTierIndex()) updateFuelHUD();
    },
    setTierFuelCapacity,
    setTierFuelEfficiency,
    setTierEmergencyReserve,
    setTierRefuelSpeed
  };
}
