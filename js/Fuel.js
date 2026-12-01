import * as THREE from 'three';
import { GAS_INTERACTION_RADIUS } from './buildings.js';

// Fuel.js  -  fuel economy, HUD, gas-station panel, minimap markers.
// Gas-station MESHES, PLACEMENT and COLLISION now live in buildings.js / main.js.
// main.js passes in `stations` = [{ x, z, name, group, ... }] (canopy-centre anchor).

const FUEL_WARNING_FRACTION = 0.25;
const FUEL_CRITICAL_FRACTION = 0.10;
const REFUEL_RATE_UNITS_PER_SEC = 40;
const DEFAULT_FUEL_STATS_BY_TIER_NAME = {
  Sedan: { fuelCapacity: 3000, fuelConsumption: 1.0, fuelPricePerUnit: 1.0, refuelSpeedMultiplier: 1.0 },
  'Dow-6': { fuelCapacity: 10000, fuelConsumption: 1.3, fuelPricePerUnit: 1.4, refuelSpeedMultiplier: 0.9 },
  'Probe-Truck': { fuelCapacity: 5000, fuelConsumption: 1.0, fuelPricePerUnit: 1.0, refuelSpeedMultiplier: 1.0 },
  'TIV-1': { fuelCapacity: 8000, fuelConsumption: 1.4, fuelPricePerUnit: 1.4, refuelSpeedMultiplier: 0.8 },
  'TIV-2': { fuelCapacity: 10000, fuelConsumption: 1.5, fuelPricePerUnit: 1.6, refuelSpeedMultiplier: 0.65 },
  DOM3: { fuelCapacity: 11000, fuelConsumption: 1.1, fuelPricePerUnit: 2, refuelSpeedMultiplier: 0.75 },
  TA: { fuelCapacity: 7000, fuelConsumption: 1.8, fuelPricePerUnit: 1, refuelSpeedMultiplier: 1.0 },
  TITUS: { fuelCapacity: 8000, fuelConsumption: 1.25, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 1.0 },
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
    #fuelWarningToast{position:fixed;top:calc(82px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:9999;max-width:calc(100vw - 28px);padding:9px 16px;border:1px solid #080a0b;border-radius:3px;color:#e8e5d8;font:700 13px/1.2 'Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.08em;text-align:center;display:none;box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 5px 14px rgba(0,0,0,.65)}
    #fuelWarningToast.warning{display:block;background:linear-gradient(180deg,#5d4c1b,#292315);outline:1px solid #ffcf3d;outline-offset:-4px;color:#ffe9a3}
    #fuelWarningToast.critical{display:block;background:linear-gradient(180deg,#70251f,#321714);outline:1px solid #ff5c5c;outline-offset:-4px;color:#ffe0d8;animation:fuelPulse 1s infinite}
    @keyframes fuelPulse{0%,100%{opacity:1}50%{opacity:.55}}
    #gasPrompt{position:fixed;left:50%;bottom:calc(184px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:9998;display:none;align-items:center;gap:10px;padding:8px 14px;border:1px solid #080a0b;border-radius:3px;background:linear-gradient(180deg,#38434a,#181e21);box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 5px 14px rgba(0,0,0,.65);color:#e8e5d8;font:600 14px/1.1 'Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.04em;white-space:nowrap;user-select:none}
    #gasPrompt::before{content:'F';display:grid;place-items:center;width:25px;height:25px;border:1px solid #5a4710;border-radius:2px;background:linear-gradient(180deg,#ecc83e,#c99e1a);box-shadow:inset 0 1px 0 rgba(255,255,255,.45);color:#17140a;font:400 14px/1 'Saira Stencil One','Barlow Condensed',sans-serif}
    #gasStationPanel{position:fixed;inset:0;z-index:10000;display:none;place-items:center;padding:18px;background:radial-gradient(circle at 50% 40%,rgba(5,8,10,.55),rgba(2,4,5,.84));backdrop-filter:blur(3px);color:#e8e5d8;font-family:'Barlow','Segoe UI',Arial,sans-serif}
    #gasStationPanel .gasDialog{position:relative;width:min(440px,calc(100vw - 28px));padding:22px 24px 20px;border:1px solid #050707;border-radius:4px;background:linear-gradient(180deg,#38434a 0%,#232c31 50%,#181e21 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.16),inset 0 -3px 6px rgba(0,0,0,.55),0 14px 35px rgba(0,0,0,.72)}
    #gasStationPanel .gasHeader{position:relative;display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px;padding-bottom:17px}
    #gasStationPanel .gasHeader::after{content:'';position:absolute;left:0;right:0;bottom:0;height:7px;border:1px solid #060808;background:repeating-linear-gradient(-45deg,#15130c 0 5px,#e0b62d 5px 10px);box-shadow:0 1px 0 rgba(255,255,255,.1)}
    #gasStationPanel .gasEyebrow{display:block;margin-bottom:5px;color:#b2b9be;font:600 11px/1 'Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.14em;text-transform:uppercase}
    #gasStationPanel h2{margin:0;color:#e8e5d8;font:400 23px/1.1 'Saira Stencil One','Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.04em;text-shadow:0 1px 0 rgba(0,0,0,.85)}
    #gasStationPanel .gasClose{width:auto!important;min-width:40px;padding:7px 12px!important;border:1px solid #060808!important;border-radius:3px!important;background:linear-gradient(180deg,#424d54,#1e2529)!important;color:#e8e5d8!important;font:600 14px/1 'Barlow Condensed','Arial Narrow',sans-serif!important;cursor:pointer}
    #gasStationPanel .gasSub{margin:0 0 16px;color:#ffb52e;font:500 15px/1.2 'Barlow Condensed','Arial Narrow',sans-serif}
    #gasStationPanel .gasFuelRow{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:7px;color:#c3c8c4;font:600 13px/1.2 'Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.05em;text-transform:uppercase}
    #gasStationPanel #gasFuelText{padding:3px 8px;border:1px solid #000;border-radius:2px;background:#0b0e0c;color:#ffb52e;font:600 18px/1 'Barlow Condensed','Arial Narrow',sans-serif;font-variant-numeric:tabular-nums;text-shadow:0 0 7px rgba(255,181,46,.45);box-shadow:inset 0 2px 5px #000}
    #gasStationPanel .gasBarOuter{position:relative;width:100%;height:18px;margin-bottom:15px;overflow:hidden;border:1px solid #000;border-radius:3px;background:#050707;box-shadow:inset 0 2px 4px #000,0 1px 0 rgba(255,255,255,.14)}
    #gasStationPanel .gasBarOuter::after{content:'';position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(90deg,transparent 0 10px,rgba(5,7,8,.88) 10px 12px),linear-gradient(180deg,rgba(255,255,255,.16),transparent 50%)}
    #gasStationPanel .gasBarFill{height:100%;width:100%;background:linear-gradient(180deg,#ffe08a,#e0b62d 55%,#9a7414);box-shadow:0 0 10px rgba(240,200,40,.35);transition:width .15s linear}
    #gasStationPanel .gasCost{margin-bottom:13px;color:#c3c8c4;font:500 13px/1.3 'Barlow Condensed','Arial Narrow',sans-serif}
    #gasStationPanel #gasRefuelButton{width:100%;min-height:43px;padding:10px;border:1px solid #5a4710;border-radius:3px;background:linear-gradient(180deg,#ecc83e,#c99e1a);box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 2px 4px rgba(0,0,0,.5);color:#17140a;font:400 15px/1 'Saira Stencil One','Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.05em;cursor:pointer}
    #gasStationPanel #gasRefuelButton:hover:not(:disabled){filter:brightness(1.08)}
    #gasStationPanel #gasRefuelButton:active:not(:disabled){transform:translateY(1px);box-shadow:inset 0 2px 5px rgba(0,0,0,.45)}
    #gasStationPanel #gasRefuelButton:disabled{opacity:.45;cursor:not-allowed;filter:grayscale(.6)}
    #gasStationPanel .gasHint{margin-top:7px;color:#b2b9be;font:500 11px/1.3 'Barlow Condensed','Arial Narrow',sans-serif;text-align:center;letter-spacing:.04em}
    #gasStationPanel .gasComplete{margin-top:10px;padding:7px;border:1px solid #386b45;background:linear-gradient(180deg,#1f3b2b,#14241b);color:#7dffa0;font:700 12px/1.2 'Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.08em;display:none;text-align:center}
    @media(max-width:480px){#gasStationPanel .gasDialog{padding:19px 17px 17px}#gasStationPanel h2{font-size:20px}}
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
  gasPrompt.textContent = 'OPEN FUEL SERVICE';
  document.body.appendChild(gasPrompt);
  gasPrompt.style.cursor = 'pointer';
  gasPrompt.addEventListener('click', () => { if (nearestStation && !panelOpen) openPanel(); });

  const gasPanel = document.createElement('div');
  gasPanel.id = 'gasStationPanel';
  gasPanel.innerHTML = `<section class="gasDialog" role="dialog" aria-modal="true" aria-labelledby="gasPanelTitle"><header class="gasHeader"><div><span class="gasEyebrow">FIELD SERVICE / FUEL</span><h2 id="gasPanelTitle">REFUEL STATION</h2></div><button class="gasClose" id="gasCloseButton" type="button" aria-label="Close refueling panel">CLOSE</button></header><div class="gasSub" id="gasStationName">Station</div><div class="gasFuelRow"><span>Fuel supply</span><span id="gasFuelText">0 / 0</span></div><div class="gasBarOuter"><div class="gasBarFill" id="gasBarFill"></div></div><div class="gasCost" id="gasCostText">Cost to fill: 0 coins</div><button id="gasRefuelButton" type="button">REFUEL</button><div class="gasHint">Hold to pump · Tap to fill the tank</div><div class="gasComplete" id="gasCompleteText">REFUEL COMPLETE</div></section>`;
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

  function openPanel() { panelOpen = true; gasPanel.style.display = 'grid'; gasCompleteText.style.display = 'none'; }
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

  const fillTank = () => {
    const stats = currentStats(), state = currentState();
    const missing = stats.fuelCapacity - state.fuel;
    if (missing <= .001) return;
    const cost = Math.ceil(missing * stats.fuelPricePerUnit);
    if (getCoins() >= cost && spendCoins(cost)) { state.fuel = stats.fuelCapacity; gasCompleteText.style.display = 'block'; }
  };

  let pressStart = 0;
  gasRefuelButton.addEventListener('mousedown', startRefuel);
  gasRefuelButton.addEventListener('mouseup', stopRefuel);
  gasRefuelButton.addEventListener('mouseleave', stopRefuel);
  gasRefuelButton.addEventListener('touchstart', e => { e.preventDefault(); pressStart = performance.now(); startRefuel(); });
  gasRefuelButton.addEventListener('touchend', () => { stopRefuel(); if (performance.now() - pressStart < 250) fillTank(); });
  gasRefuelButton.addEventListener('click', fillTank);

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
    gasPrompt.style.display = nearestStation && !panelOpen ? 'flex' : 'none';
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
