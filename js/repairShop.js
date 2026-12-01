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

// Indices: 0 Sedan, 1 Probe-Truck, 2 DOM2, 3 TIV-1, 4 TIV-2, 5 DOM3, 6 Dow-6, 7 DIV, 8 DOM1, 9 RaXPol, 10 TA, 11 TITUS
export const CORE_DAMAGE_PER_SECOND_BY_CLASS = {
  EF1: [1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 0],
  EF2: [2, 2, 1, 0, 0, 0, 2, 0, 1, 2, 1, 0],
  EF3: [4, 3, 1, 1, 0, 1, 3, 0, 2, 3, 2, 1],
  EF4: [7, 5, 2, 1, 1, 1, 5, 0, 3, 6, 3, 2],
  EF5: [11, 8, 4, 2, 1, 3, 8, 0, 5, 9, 5, 3],
  EF6: [16, 12, 8, 5, 3, 6, 12, 0, 9, 13, 9, 6],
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
    #repairShopPanel, #vehicleDestroyedOverlay, #repairShopToast { --rs-galv:#b2b9be; --rs-paper:#e8e5d8; --rs-yellow:#e0b62d; --rs-red:#a8231f; --rs-amber:#ffb52e; font-family:'Barlow','Segoe UI',Arial,sans-serif; }
    #repairShopPanel { position:fixed; left:50%; bottom:calc(116px + env(safe-area-inset-bottom, 0px)); transform:translateX(-50%); z-index:40; display:none; box-sizing:border-box; width:min(350px,calc(100vw - 28px)); padding:14px 16px 12px; overflow:hidden; color:var(--rs-paper); border:1px solid #050707; border-radius:4px; background:linear-gradient(180deg,#38434a 0%,#232c31 50%,#181e21 100%); box-shadow:inset 0 1px 0 rgba(255,255,255,.16),inset 0 -3px 6px rgba(0,0,0,.55),0 10px 24px rgba(0,0,0,.65); }
    #repairShopPanel::before { content:''; position:absolute; inset:0 0 auto; height:5px; background:repeating-linear-gradient(-45deg,#15130c 0 5px,var(--rs-yellow) 5px 10px); }
    #repairShopPanel.visible { display:block; }
    #repairShopPanel .rsHead { display:flex; justify-content:space-between; align-items:center; gap:10px; margin:3px 0 12px; }
    #repairShopPanel h3 { margin:0; color:var(--rs-paper); font:400 16px/1.1 'Saira Stencil One','Barlow Condensed','Arial Narrow',sans-serif; letter-spacing:.06em; }
    #repairShopPanel .rsKicker { color:var(--rs-galv); font:700 10px/1 'Barlow Condensed','Arial Narrow',sans-serif; letter-spacing:.1em; }
    #repairShopPanel .rsStatus { padding:4px 6px; color:#fff1b2; border:1px solid #6d5b20; border-radius:2px; background:linear-gradient(180deg,#3f3413,#2a220c); font:700 10px/1 'Barlow Condensed','Arial Narrow',sans-serif; letter-spacing:.07em; white-space:nowrap; }
    #repairShopPanel .rsHealth { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:8px 9px; border:1px solid #050707; border-radius:3px; background:linear-gradient(180deg,rgba(255,255,255,.07),transparent 42%),#0b0e0c; box-shadow:inset 0 2px 6px #000,0 1px 0 rgba(255,255,255,.1); }
    #repairShopPanel .rsHealthLabel { color:#c3c8c4; font:600 11px/1.1 'Barlow Condensed','Arial Narrow',sans-serif; letter-spacing:.06em; text-transform:uppercase; }
    #repairShopHealthText { color:var(--rs-amber); font:600 23px/1 'Barlow Condensed','Arial Narrow',sans-serif; font-variant-numeric:tabular-nums; text-shadow:0 0 7px rgba(255,181,46,.45); }
    #repairShopPanel .rsUnit { color:var(--rs-galv); font-size:12px; }
    #repairShopHealthBar { height:12px; margin:8px 0 10px; overflow:hidden; border:1px solid #000; border-radius:2px; background:#050707; box-shadow:inset 0 2px 4px #000,0 1px 0 rgba(255,255,255,.12); }
    #repairShopHealthFill { width:100%; height:100%; background:linear-gradient(90deg,#d4261c 0%,#d4261c 22%,#f0a21c 34%,#f0cf2a 48%,#66c23e 64%,#66c23e 100%); transition:width .18s linear; }
    #repairShopPanel .rsRow { display:flex; justify-content:space-between; align-items:center; gap:12px; margin:6px 1px; color:#c3c8c4; font:600 12px/1.1 'Barlow Condensed','Arial Narrow',sans-serif; letter-spacing:.04em; text-transform:uppercase; }
    #repairShopPanel .rsRow b { color:var(--rs-paper); font:700 13px/1 'Barlow Condensed','Arial Narrow',sans-serif; font-variant-numeric:tabular-nums; }
    #repairShopPanel .rsCost { color:var(--rs-amber) !important; }
    #repairShopButton, #vehicleRecoverButton { width:100%; min-height:38px; margin-top:8px; padding:9px 12px; cursor:pointer; border:1px solid #81681c; border-radius:3px; color:#17170f; background:linear-gradient(180deg,#f0cf48,#b88d13); box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 2px 4px rgba(0,0,0,.45); font:700 14px/1 'Barlow Condensed','Arial Narrow',sans-serif; letter-spacing:.09em; }
    #repairShopButton:not(:disabled):hover, #vehicleRecoverButton:hover { background:linear-gradient(180deg,#ffe274,#d8ad23); }
    #repairShopButton:disabled { cursor:not-allowed; color:#9aa0a2; border-color:#343b3e; background:linear-gradient(180deg,#343c40,#202629); box-shadow:inset 0 1px 0 rgba(255,255,255,.08); }
    #repairShopHint { min-height:12px; margin-top:6px; color:var(--rs-amber); text-align:center; font:500 11px/1.1 'Barlow Condensed','Arial Narrow',sans-serif; }
    #vehicleDestroyedOverlay { position:fixed; inset:0; z-index:60; display:none; align-items:center; justify-content:center; padding:18px; box-sizing:border-box; background:radial-gradient(ellipse at center,rgba(36,20,18,.78),rgba(5,7,8,.94)); color:var(--rs-paper); text-align:center; }
    #vehicleDestroyedOverlay.visible { display:flex; }
    #vehicleDestroyedOverlay .rsDestroyedCard { box-sizing:border-box; width:min(430px,100%); padding:25px 24px 20px; border:1px solid #050707; border-top:4px solid var(--rs-red); border-radius:4px; background:linear-gradient(180deg,#38434a,#232c31 55%,#181e21); box-shadow:inset 0 1px 0 rgba(255,255,255,.14),0 16px 40px rgba(0,0,0,.7); }
    #vehicleDestroyedOverlay .rsDestroyedTag { margin-bottom:9px; color:var(--rs-amber); font:700 10px/1 'Barlow Condensed','Arial Narrow',sans-serif; letter-spacing:.16em; }
    #vehicleDestroyedOverlay h1 { margin:0 0 9px; color:#ff6a58; font:400 27px/1.1 'Saira Stencil One','Barlow Condensed','Arial Narrow',sans-serif; letter-spacing:.04em; }
    #vehicleDestroyedOverlay p { margin:0 0 12px; color:#c3c8c4; font:500 13px/1.45 'Barlow','Segoe UI',Arial,sans-serif; }
    #vehicleRecoverButton { color:var(--rs-paper); border-color:#55705b; background:linear-gradient(180deg,#365640,#203529); }
    #vehicleRecoverButton:hover { background:linear-gradient(180deg,#46734f,#2b4934); }
    #repairShopToast { position:fixed; top:calc(18px + env(safe-area-inset-top, 0px)); left:50%; z-index:70; transform:translateX(-50%); box-sizing:border-box; max-width:calc(100vw - 28px); padding:10px 16px; color:var(--rs-paper); border:1px solid #6d5b20; border-radius:3px; background:linear-gradient(180deg,#303a3f,#151b1e); box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 5px 16px rgba(0,0,0,.5); font:600 13px/1.2 'Barlow Condensed','Arial Narrow',sans-serif; letter-spacing:.03em; opacity:0; transition:opacity .25s ease; pointer-events:none; }
    #repairShopToast.visible { opacity:1; }
    @media (max-width:600px) { #repairShopPanel { bottom:calc(112px + env(safe-area-inset-bottom, 0px)); padding:12px 13px 10px; } #vehicleDestroyedOverlay .rsDestroyedCard { padding:22px 18px 17px; } #vehicleDestroyedOverlay h1 { font-size:23px; } }
  `;
  document.head.appendChild(style);
}

function buildUI() {
  injectStyles();

  const panel = document.createElement('div');
  panel.id = 'repairShopPanel';
  panel.dataset.hudKeep = '';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Vehicle repair station');
  panel.innerHTML = `
    <header class="rsHead"><div><div class="rsKicker">FIELD SERVICE / BAY 01</div><h3>VEHICLE REPAIR</h3></div><span class="rsStatus">SERVICE READY</span></header>
    <div class="rsHealth"><span class="rsHealthLabel">Hull integrity</span><span><b id="repairShopHealthText">100/100</b> <small class="rsUnit">HP</small></span></div>
    <div id="repairShopHealthBar" role="progressbar" aria-label="Vehicle hull integrity" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><div id="repairShopHealthFill" style="width:100%"></div></div>
    <div class="rsRow"><span>Damage report</span><b id="repairShopDamageText">0%</b></div>
    <div class="rsRow"><span>Service charge</span><b id="repairShopCostText" class="rsCost">0 coins</b></div>
    <button id="repairShopButton" type="button">REPAIR VEHICLE</button>
    <div id="repairShopHint" aria-live="polite"></div>
  `;
  document.body.appendChild(panel);

  const overlay = document.createElement('div');
  overlay.id = 'vehicleDestroyedOverlay';
  overlay.dataset.hudKeep = '';
  overlay.setAttribute('role', 'alertdialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.innerHTML = `
    <section class="rsDestroyedCard">
      <div class="rsDestroyedTag">CRITICAL SYSTEM FAILURE</div>
      <h1>VEHICLE DESTROYED</h1>
      <p>Critical hull damage detected. Recover the vehicle to return to the field.</p>
      <button id="vehicleRecoverButton" type="button">RECOVER VEHICLE</button>
    </section>
  `;
  document.body.appendChild(overlay);

  const toast = document.createElement('div');
  toast.id = 'repairShopToast';
  toast.dataset.hudKeep = '';
  toast.setAttribute('role', 'status');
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
