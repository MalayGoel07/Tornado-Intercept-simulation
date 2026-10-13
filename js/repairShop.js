import * as THREE from 'three';
import { REPAIR_INTERACTION_RADIUS } from './buildings.js';

// repairShop.js  -  damage model, repair UI, minimap markers, marker animation.
// Repair-shop MESHES, PLACEMENT and COLLISION now live in buildings.js / main.js.
// main.js passes in `shops` = [{ x, z, interactX, interactZ, group, wrenchSprite, ring, signMaterial }].

export const REPAIR_SHOP_DEFAULTS = {
  interactionRadius: REPAIR_INTERACTION_RADIUS,
  markerFloatHeight: 13,            // must match wrenchSprite local y in buildRepairShopMesh()
  baseRepairCost: 6,
  weightMultiplierScale: 0.35,
  valueMultiplierDivisor: 40000,
};

export const CORE_DAMAGE_PER_SECOND_BY_CLASS = {
  EF1: [1, 1, 0, 0],
  EF2: [2, 2, 1, 0],
  EF3: [4, 3, 1, 1],
  EF4: [7, 5, 2, 1],
  EF5: [11, 8, 4, 2],
  EF6: [16, 12, 8, 5],
};

export const LIGHTNING_DAMAGE = { directRadius: 4, nearRadius: 11, directDamage: 14, nearDamage: 4 };
export const SEVERE_WEATHER_DAMAGE_PER_SECOND = 1.5;
export const COLLISION_DAMAGE = { speedThreshold: 6, scale: 0.85, max: 20 };

function resistanceMitigation(tier) {
  const resistance = tier?.resistance || 0;
  return 60 / (60 + resistance);
}

function deploymentMitigation(getDeploymentFactor) {
  if (typeof getDeploymentFactor !== 'function') return 1;
  const factor = getDeploymentFactor();
  return typeof factor === 'number' && factor > 0 ? factor : 1;
}

// ------------------------------------------------------------------ UI
let stylesInjected = false;

function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    #repairShopPanel { position: fixed; left: 50%; bottom: 110px; transform: translateX(-50%); background: rgba(15,17,22,0.92); border: 2px solid #b22222; border-radius: 10px; padding: 14px 20px; color: #f2f2f2; font-family: sans-serif; z-index: 40; min-width: 240px; text-align: center; box-shadow: 0 6px 24px rgba(0,0,0,0.5); display: none; }
    #repairShopPanel.visible { display: block; }
    #repairShopPanel h3 { margin: 0 0 8px; letter-spacing: 1px; color: #ff6b6b; font-size: 16px; }
    #repairShopPanel .rsRow { display: flex; justify-content: space-between; font-size: 13px; margin: 3px 0; color: #cfd3da; }
    #repairShopPanel .rsRow b { color: #fff; }
    #repairShopHealthBar { width: 100%; height: 8px; background: #2a2d33; border-radius: 4px; overflow: hidden; margin: 8px 0; }
    #repairShopHealthFill { height: 100%; background: linear-gradient(90deg,#e74c3c,#f1c40f,#2ecc71); }
    #repairShopButton { margin-top: 8px; width: 100%; padding: 9px 0; border: none; border-radius: 6px; background: #c0392b; color: #fff; font-weight: bold; letter-spacing: 0.5px; cursor: pointer; font-size: 13px; }
    #repairShopButton:disabled { background: #555; cursor: not-allowed; opacity: 0.7; }
    #repairShopButton:not(:disabled):hover { background: #e74c3c; }
    #repairShopHint { font-size: 11px; color: #9aa0aa; margin-top: 6px; }
    #vehicleDestroyedOverlay { position: fixed; inset: 0; background: rgba(10,8,8,0.82); z-index: 60; display: none; align-items: center; justify-content: center; flex-direction: column; font-family: sans-serif; color: #fff; text-align: center; }
    #vehicleDestroyedOverlay.visible { display: flex; }
    #vehicleDestroyedOverlay h1 { color: #ff4d4d; font-size: 32px; letter-spacing: 2px; margin: 0 0 10px; }
    #vehicleDestroyedOverlay p { color: #d5d5d5; font-size: 14px; margin: 4px 0 18px; }
    #vehicleRecoverButton { padding: 12px 28px; font-size: 15px; font-weight: bold; border: none; border-radius: 8px; background: #2e7d32; color: #fff; cursor: pointer; letter-spacing: 0.5px; }
    #vehicleRecoverButton:hover { background: #388e3c; }
    #repairShopToast { position: fixed; top: 18px; left: 50%; transform: translateX(-50%); background: rgba(20,22,26,0.95); color: #fff; padding: 10px 18px; border-radius: 8px; font-family: sans-serif; font-size: 13px; z-index: 70; border: 1px solid rgba(255,255,255,0.15); opacity: 0; transition: opacity 0.25s ease; pointer-events: none; }
    #repairShopToast.visible { opacity: 1; }
  `;
  document.head.appendChild(style);
}

function buildUI() {
  injectStyles();

  const panel = document.createElement('div');
  panel.id = 'repairShopPanel';
  panel.innerHTML = `
    <h3>REPAIR SHOP</h3>
    <div class="rsRow"><span>Current Health</span><b id="repairShopHealthText">100/100</b></div>
    <div id="repairShopHealthBar"><div id="repairShopHealthFill" style="width:100%"></div></div>
    <div class="rsRow"><span>Damage</span><b id="repairShopDamageText">0%</b></div>
    <div class="rsRow"><span>Repair Cost</span><b id="repairShopCostText">0 coins</b></div>
    <button id="repairShopButton">REPAIR VEHICLE</button>
    <div id="repairShopHint"></div>
  `;
  document.body.appendChild(panel);

  const overlay = document.createElement('div');
  overlay.id = 'vehicleDestroyedOverlay';
  overlay.innerHTML = `
    <h1>VEHICLE DESTROYED</h1>
    <p>Your vehicle took critical damage and can't continue the chase.</p>
    <button id="vehicleRecoverButton">RECOVER VEHICLE</button>
  `;
  document.body.appendChild(overlay);

  const toast = document.createElement('div');
  toast.id = 'repairShopToast';
  document.body.appendChild(toast);

  return {
    panel,
    healthText: panel.querySelector('#repairShopHealthText'),
    healthFill: panel.querySelector('#repairShopHealthFill'),
    damageText: panel.querySelector('#repairShopDamageText'),
    costText: panel.querySelector('#repairShopCostText'),
    button: panel.querySelector('#repairShopButton'),
    hint: panel.querySelector('#repairShopHint'),
    overlay,
    recoverButton: overlay.querySelector('#vehicleRecoverButton'),
    toast,
  };
}

let toastTimer = null;

function showToast(el, message, duration = 2200) {
  el.textContent = message;
  el.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), duration);
}

// ------------------------------------------------------------------ system
export function createRepairSystem(options) {
  const {
    vehicle, vehicleGroup, vehicleTiers,
    shops = [],                                              // from main.js (buildRepairShopMesh + computeServiceLayout)
    interactionRadius = REPAIR_SHOP_DEFAULTS.interactionRadius,
    getTierIndex, getCoins, spendCoins,
    respawnVehicle, getDeploymentFactor,
    onVehicleDestroyed, onVehicleRecovered,
    // scene, groundSize, roadLayout, worldBounds, cityRegions, structures, shopCount are still
    // accepted by the call in main.js but ignored: placement no longer happens here.
  } = options;

  // give every shop a stable id for animation phase offsets
  shops.forEach((s, i) => { s.id = i; });

  const ui = buildUI();
  let activeShop = null;
  let destroyed = false;
  let elapsed = 0;
  let vehicleTiltGroup = null;

  function currentTier() {
    const idx = typeof getTierIndex === 'function' ? getTierIndex() : 0;
    return vehicleTiers?.[idx] || { weight: 1, resistance: 0, cost: 0, name: 'Vehicle' };
  }

  function vehicleMultiplier(tier) {
    const weightFactor = 1 + (Math.max(1, tier.weight) - 1) * REPAIR_SHOP_DEFAULTS.weightMultiplierScale;
    const valueFactor = 1 + (tier.cost || 0) / REPAIR_SHOP_DEFAULTS.valueMultiplierDivisor;
    return weightFactor * valueFactor;
  }

  function getMissingHealthPercent() {
    const missing = vehicle.maxHealth - vehicle.health;
    return THREE.MathUtils.clamp((missing / vehicle.maxHealth) * 100, 0, 100);
  }

  function getShopRepairCost() {
    const missingPct = getMissingHealthPercent();
    if (missingPct <= 0) return 0;
    return Math.ceil(REPAIR_SHOP_DEFAULTS.baseRepairCost * missingPct * vehicleMultiplier(currentTier()));
  }

  function computeHazardDamage({ hazardType, efClass, dt = 1 / 60, distance = 0 }) {
    const tier = currentTier();
    const mitigation = resistanceMitigation(tier) * deploymentMitigation(getDeploymentFactor);
    let raw = 0;

    switch (hazardType) {
      case 'core': {
        const tierIdx = typeof getTierIndex === 'function' ? getTierIndex() : 0;
        raw = (CORE_DAMAGE_PER_SECOND_BY_CLASS[efClass]?.[tierIdx] ?? 0) * dt;
        break;
      }
      case 'lightning':
        if (distance <= LIGHTNING_DAMAGE.directRadius) raw = LIGHTNING_DAMAGE.directDamage;
        else if (distance <= LIGHTNING_DAMAGE.nearRadius) raw = LIGHTNING_DAMAGE.nearDamage;
        break;
      case 'severeWeather':
        raw = SEVERE_WEATHER_DAMAGE_PER_SECOND * dt;
        break;
      case 'collision': {
        const speed = Math.max(0, distance - COLLISION_DAMAGE.speedThreshold);
        raw = Math.min(COLLISION_DAMAGE.max, speed * COLLISION_DAMAGE.scale);
        break;
      }
      default:
        raw = 0;
    }
    return raw * mitigation;
  }

  function applyDamage(amount, meta = {}) {
    if (!amount || amount <= 0 || destroyed) return;
    vehicle.health = Math.max(0, vehicle.health - amount);
    if (vehicle.health <= 0 && !destroyed) destroyVehicle(meta.source);
  }

  function ensureTiltRig() {
    if (vehicleTiltGroup || !vehicleGroup) return;
    vehicleTiltGroup = { baseRotationZ: vehicleGroup.rotation.z };
  }

  function setBrokenVisual(on) {
    if (!vehicleGroup) return;
    ensureTiltRig();
    vehicleGroup.rotation.z = on ? (vehicleTiltGroup.baseRotationZ || 0) + 0.09 : (vehicleTiltGroup ? vehicleTiltGroup.baseRotationZ : 0);
  }

  function destroyVehicle(reason = 'damage') {
    if (destroyed) return;
    destroyed = true;
    vehicle.health = 0;
    vehicle.velocity = 0;
    vehicle.externalVelocity.set(0, 0, 0);
    setBrokenVisual(true);
    ui.overlay.classList.add('visible');
    ui.panel.classList.remove('visible');
    activeShop = null;
    if (typeof onVehicleDestroyed === 'function') onVehicleDestroyed(reason);
  }

  function recoverVehicle() {
    if (!destroyed) return;
    if (typeof respawnVehicle === 'function') respawnVehicle();
    else vehicle.health = vehicle.maxHealth;
    destroyed = false;
    setBrokenVisual(false);
    ui.overlay.classList.remove('visible');
    if (typeof onVehicleRecovered === 'function') onVehicleRecovered();
  }

  ui.recoverButton.addEventListener('click', recoverVehicle);

  function tryRepair() {
    if (destroyed || !activeShop) return;
    const cost = getShopRepairCost();
    if (cost <= 0) return;
    const coins = typeof getCoins === 'function' ? getCoins() : 0;
    if (coins < cost || !(typeof spendCoins === 'function' && spendCoins(cost))) {
      showToast(ui.toast, 'Not enough coins.');
      return;
    }
    vehicle.health = vehicle.maxHealth;
    ui.panel.classList.remove('visible');
    activeShop = null;
    showToast(ui.toast, 'Vehicle fully repaired!');
  }

  ui.button.addEventListener('click', tryRepair);

  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyR' || event.repeat || !activeShop || destroyed) return;
    tryRepair();
  });

  function refreshPanel() {
    const pct = THREE.MathUtils.clamp(vehicle.health / vehicle.maxHealth, 0, 1) * 100;
    const cost = getShopRepairCost();

    ui.healthText.textContent = `${Math.round(vehicle.health)}/${Math.round(vehicle.maxHealth)}`;
    ui.healthFill.style.width = `${pct}%`;
    ui.damageText.textContent = `${Math.round(100 - pct)}%`;
    ui.costText.textContent = cost > 0 ? `${cost} coins` : '—';

    if (cost <= 0) {
      ui.button.textContent = 'VEHICLE OK';
      ui.button.disabled = true;
      ui.hint.textContent = '';
    } else {
      ui.button.textContent = 'REPAIR VEHICLE';
      const coins = typeof getCoins === 'function' ? getCoins() : 0;
      ui.button.disabled = coins < cost;
      ui.hint.textContent = coins < cost ? 'Not enough coins.' : '';
    }
  }

  // interaction point is the apron in FRONT of the bays (world-space, already rotated by main.js)
  const shopX = (s) => s.interactX ?? s.x;
  const shopZ = (s) => s.interactZ ?? s.z;

  function update(dt) {
    elapsed += dt;

    for (const shop of shops) {
      shop.wrenchSprite.position.y = REPAIR_SHOP_DEFAULTS.markerFloatHeight + Math.sin(elapsed * 1.6 + shop.id) * 0.35;
    }
    // one shared material for every shop's sign (replaces the old per-shop PointLight)
    const signMat = shops[0]?.signMaterial;
    if (signMat) signMat.emissiveIntensity = 1.0 + Math.sin(elapsed * 6) * 0.15;

    if (destroyed) return;

    let nearest = null;
    let nearestDist = Infinity;
    for (const shop of shops) {
      const d = Math.hypot(vehicle.position.x - shopX(shop), vehicle.position.z - shopZ(shop));
      if (d < nearestDist) { nearestDist = d; nearest = shop; }
    }

    if (nearest && nearestDist <= interactionRadius) {
      activeShop = nearest;
      ui.panel.classList.add('visible');
      refreshPanel();
    } else if (activeShop) {
      activeShop = null;
      ui.panel.classList.remove('visible');
    }
  }

  function drawMinimapMarkers(ctx, worldToLocal) {
    if (!ctx || typeof worldToLocal !== 'function') return;
    for (const shop of shops) {
      const p = worldToLocal(shop.x, shop.z);
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ff5555';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.6;
      ctx.stroke();
      ctx.restore();
    }
  }

  function dispose() {
    // meshes are owned by main.js now (scene.remove(shop.group) there if you ever need it)
    ui.panel.remove();
    ui.overlay.remove();
    ui.toast.remove();
  }

  return {
    shops,
    update,
    tryRepair,
    applyDamage,
    computeHazardDamage,
    destroyVehicle,
    recoverVehicle,
    getShopPositions: () => shops.map(s => ({ x: s.x, z: s.z })),
    isDestroyed: () => destroyed,
    getRepairCost: getShopRepairCost,
    getActiveShop: () => activeShop,
    drawMinimapMarkers,
    dispose,
  };
}