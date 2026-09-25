// DevEvent.js
// ---------------------------------------------------------------------------
// Developer-only special event system.
//
// This file is intentionally self-contained and kept OUT of the normal
// tornado spawn table / normal vehicle unlock flow so that:
//   1) EF6 can never appear from chooseTornadoClass() / the weighted spawn table
//   2) The DEV Interceptor can never be bought, earned, or randomly unlocked
//   3) Future one-off "developer events" can be added as siblings of this file
//      without touching the core simulation in main.js.
//
// main.js stays the "owner" of the scene/vehicle/tornado arrays — this module
// only ever receives references to them via `deps` and never imports main.js.
// See INTEGRATION NOTES at the bottom of this file for the exact hookup.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ============================================================================
   SECTION 1 — DEV VEHICLE ACCESS (uid allowlist)
   ============================================================================ */

const DEV_ACCESS_STORAGE_KEY = 'devVehicleAccessUids';
const LOCAL_UID_STORAGE_KEY = 'playerUid';

// Hardcoded studio/developer uids. Add teammate uids here directly.
const DEV_UID_ALLOWLIST = [
  'DEV-0001',
];

export function getLocalUid() {
  try {
    let uid = localStorage.getItem(LOCAL_UID_STORAGE_KEY);
    if (!uid) {
      uid = 'PLR-' + Math.random().toString(36).slice(2, 10).toUpperCase();
      localStorage.setItem(LOCAL_UID_STORAGE_KEY, uid);
    }
    return uid;
  } catch (err) {
    return 'PLR-UNKNOWN';
  }
}

function loadGrantedUids() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DEV_ACCESS_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}
function saveGrantedUids(list) {
  try { localStorage.setItem(DEV_ACCESS_STORAGE_KEY, JSON.stringify(list)); } catch (err) {}
}

/** Dev tooling hook: hand the DEV vehicle to a specific player uid. */
export function grantDevVehicleToUid(uid) {
  if (!uid) return;
  const list = loadGrantedUids();
  if (!list.includes(uid)) { list.push(uid); saveGrantedUids(list); }
}
export function revokeDevVehicleFromUid(uid) {
  saveGrantedUids(loadGrantedUids().filter((id) => id !== uid));
}
export function hasDevVehicleAccess(uid = getLocalUid()) {
  return DEV_UID_ALLOWLIST.includes(uid) || loadGrantedUids().includes(uid);
}

/* ============================================================================
   SECTION 2 — DEV VEHICLE TIER + MODEL
   ============================================================================
   Appended by main.js as an EXTRA entry in VEHICLE_TIERS (its own index, after
   the four normal tiers). Its enormous `resistance` is what makes it shrug off
   every normal tornado's vortex force (see getEffectiveRepel in main.js —
   effective repel is `class.repel - tier.resistance`, clamped to >=0). Raw
   damage immunity against EF1-EF5 falls out for free: main.js reads
   `damageByTier?.[tierIndex] ?? 0`, and those classes' arrays simply don't
   have a slot for the DEV tier index, so the lookup is undefined -> 0.
   EF6 is the one exception: its damageByTier array below has an explicit
   slot so its core still ticks 2 damage into the DEV vehicle.
   ============================================================================ */

export const DEV_VEHICLE_TIER = {
  name: 'DEV Interceptor',
  devOnly: true,       // main.js should hide this from the normal garage list
                        // unless hasDevVehicleAccess() is true for this player
  cost: 0,
  speed: 42,
  acceleration: 16,
  deceleration: 50,
  weight: 7,
  resistance: 500,      // higher than any normal or EF6 `repel` value
  turn: 2.6,
  radarRange: 5000,
  probeCapacity: 4,
  color: 0xff2ea6,
  fuelCapacity: 999999,
  fuelConsumption: 0,
  fuelPricePerUnit: 0,
  refuelSpeedMultiplier: 1,
};

/**
 * Builds a simple, distinctive armored interceptor body directly into `group`.
 * Self-contained (own materials/geometry) so it can be dropped into
 * vehicleStyleGroups[devTierIndex] the same way buildTIV/buildMIV are used.
 */
export function buildDevInterceptor(group) {
  const paint = new THREE.MeshStandardMaterial({ color: 0xff2ea6, metalness: 0.35, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x101114, metalness: 0.6, roughness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0d1b22, metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.82 });
  const glow = new THREE.MeshStandardMaterial({ color: 0x35ffe6, emissive: 0x18e0c8, emissiveIntensity: 2.2 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd9dcdd, metalness: 0.9, roughness: 0.2 });

  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    group.add(m);
    return m;
  };

  // Reinforced chassis
  add(new RoundedBoxGeometry(2.3, 0.9, 4.6, 2, 0.12), paint, 0, 0.75, 0);
  add(new RoundedBoxGeometry(2.5, 0.35, 4.8, 2, 0.08), dark, 0, 0.25, 0);
  // Cabin
  add(new RoundedBoxGeometry(1.9, 0.85, 2.1, 2, 0.15), paint, 0, 1.55, -0.3);
  add(new RoundedBoxGeometry(1.75, 0.55, 1.9, 2, 0.1), glass, 0, 1.7, -0.35);
  // Nose ram / bull-bar
  add(new RoundedBoxGeometry(2.2, 0.55, 0.3, 1, 0.08), dark, 0, 0.85, 2.35);
  for (const x of [-0.85, 0, 0.85]) add(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8), chrome, x, 0.95, 2.5, Math.PI / 2, 0, 0);
  // Roof array / beacon rig (also doubles as a visual "storm sensor mast")
  add(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 8), dark, 0, 2.55, -0.3);
  add(new THREE.SphereGeometry(0.12, 10, 8), glow, 0, 3.05, -0.3);
  for (const x of [-0.5, 0.5]) add(new RoundedBoxGeometry(0.3, 0.14, 0.3, 1, 0.04), glow, x, 2.05, -0.3);
  // Tail lights
  for (const x of [-0.85, 0.85]) add(new RoundedBoxGeometry(0.35, 0.18, 0.08), glow, x, 0.8, -2.32);
  // Simple static wheels (no suspension coupling — kept independent of main.js internals)
  const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.4, 16);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a3, metalness: 0.8, roughness: 0.3 });
  for (const x of [-1.15, 1.15]) {
    for (const z of [-1.55, 1.55]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.5, z);
      group.add(wheel);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.42, 12), rimMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.set(x, 0.5, z);
      group.add(rim);
    }
  }
  group.traverse((obj) => { obj.castShadow = false; obj.receiveShadow = false; });
  return group;
}

/* ============================================================================
   SECTION 3 — EF6 CLASS DEFINITION (never part of TORNADO_CLASSES)
   ============================================================================
   `devTierIndex` is the index the DEV tier ends up at in VEHICLE_TIERS
   (main.js decides this — typically VEHICLE_TIERS.length before pushing
   DEV_VEHICLE_TIER). Passed in so the per-tier arrays line up correctly.
   ============================================================================ */

export function buildEF6Class(devTierIndex = 4) {
  const damageByTier = [90, 75, 55, 35];
  const nearbyDamageByTier = [45, 35, 25, 15];
  const coreDecelerationByTier = [45, 32, 20, 12];
  const repelByTier = [420, 340, 240, 170];
  damageByTier[devTierIndex] = 2;      // <- the ONE exception: EF6 core still ticks the DEV vehicle
  nearbyDamageByTier[devTierIndex] = 0;
  coreDecelerationByTier[devTierIndex] = 0;
  repelByTier[devTierIndex] = 0;

  return {
    name: 'EF6',
    isDevEvent: true,
    chance: 0,          // NEVER weighted into chooseTornadoClass()
    size: 9.5,           // ~1.9x EF5 — dangerRadius ≈ 380 units => ~30% of a 1200x1200 map
    reward: 25000,
    repel: 260,
    repelByTier,
    damageByTier,
    nearbyDamageByTier,
    coreDecelerationByTier,
    coreRepel: 1400,
  };
}

/* ============================================================================
   SECTION 4 — THE EVENT SYSTEM
   ============================================================================ */

const DEFAULT_TRIGGER_CODE = 'DEVSTORM-EF6-9X4Q'; // known only to devs; not listed anywhere player-facing
const COUNTDOWN_SECONDS = 30;
const EVENT_LIFECYCLE = {
  formDuration: 6,
  touchdownDuration: 4,
  matureDuration: 100,
  weakenDuration: 8,
  liftDuration: 8,
  dissipateDuration: 5,
};

/**
 * @param {object} deps
 * @param {THREE.Scene} deps.scene
 * @param {object} deps.vehicle              - main.js `vehicle` object ({position,...})
 * @param {THREE.Group} deps.vehicleGroup
 * @param {Array} deps.tornadoes             - main.js's shared `tornadoes` array (mutated in place)
 * @param {Function} deps.createTornado      - main.js `createTornado(nearPosition, forcedClass, parent)`
 * @param {Function} deps.disposeObject3D    - main.js `disposeObject3D(root)`
 * @param {THREE.Group} deps.cloudLayer      - main.js cloud layer group
 * @param {Function} deps.setRain            - main.js `setRain(enabled)`
 * @param {Function} deps.getGroundSize      - () => groundSize
 * @param {number}   deps.devTierIndex       - index of DEV_VEHICLE_TIER in VEHICLE_TIERS
 * @param {Function} deps.getCurrentTierIndex- () => currentTierIndex
 * @param {string}   [deps.audioBasePath]    - defaults to '../audio/'
 * @param {string}   [deps.triggerCode]      - overrides DEFAULT_TRIGGER_CODE
 */
export function createDevEventSystem(deps) {
  const {
    scene, vehicle, vehicleGroup, tornadoes,
    createTornado, disposeObject3D,
    cloudLayer, setRain, getGroundSize,
    devTierIndex, getCurrentTierIndex,
    audioBasePath = '../audio/',
    triggerCode = DEFAULT_TRIGGER_CODE,
  } = deps;

  const EF6_CLASS = buildEF6Class(devTierIndex);

  let state = 'idle'; // 'idle' | 'countdown' | 'active' | 'resolving'
  let countdownRemaining = 0;
  let ef6 = null;
  let sirenTicker = 0;
  let glitchFlickerTimer = 0;

  const audio = {
    alarm: safeAudio(audioBasePath + 'dev_event_alarm.wav', { loop: true, volume: 0.55 }),
    radio: safeAudio(audioBasePath + 'dev_event_radio.wav', { volume: 0.7 }),
    music: safeAudio(audioBasePath + 'dev_event_music.mp3', { loop: true, volume: 0.4 }),
  };
  function safeAudio(src, opts = {}) {
    try {
      const a = new Audio(src);
      if (opts.loop) a.loop = true;
      a.volume = opts.volume ?? 1;
      return a;
    } catch (err) { return { play: () => Promise.resolve(), pause() {}, currentTime: 0 }; }
  }
  function playSafe(a) { try { a.play().catch(() => {}); } catch (err) {} }
  function stopSafe(a) { try { a.pause(); a.currentTime = 0; } catch (err) {} }

  /* ---------------- UI (built entirely by this module) ---------------- */
  const banner = document.createElement('div');
  banner.id = 'devEventBanner';
  banner.style.cssText = `
    position:fixed; top:0; left:0; right:0; z-index:20000; text-align:center;
    padding:18px 10px; font-family:'Courier New',monospace; font-weight:900;
    letter-spacing:2px; color:#ff2e3a; background:rgba(10,0,2,0.82);
    text-shadow:0 0 12px rgba(255,40,40,0.9); border-bottom:3px solid #ff2e3a;
    display:none; pointer-events:none;
  `;
  document.body.appendChild(banner);

  const glitchOverlay = document.createElement('div');
  glitchOverlay.id = 'devEventRadarGlitch';
  glitchOverlay.style.cssText = `
    position:fixed; inset:0; z-index:19000; pointer-events:none; display:none;
    background:
      repeating-linear-gradient(0deg, rgba(255,0,30,0.05) 0px, rgba(255,0,30,0.05) 2px, transparent 2px, transparent 4px),
      radial-gradient(ellipse at center, rgba(120,0,10,0.12), rgba(0,0,0,0.35) 80%);
    mix-blend-mode: screen;
  `;
  document.body.appendChild(glitchOverlay);

  function setBanner(text, sub = '') {
    banner.innerHTML = `<div style="font-size:26px;">${text}</div>${sub ? `<div style="font-size:14px;margin-top:6px;color:#ffb3b3;letter-spacing:1px;">${sub}</div>` : ''}`;
  }
  function showBanner() { banner.style.display = 'block'; }
  function hideBanner() { banner.style.display = 'none'; }

  /* ---------------- Trigger ---------------- */

  /** Call this from wherever your normal code-redeem UI submits a code. */
  function tryHandleCode(rawCode) {
    const code = (rawCode || '').trim().toUpperCase();
    if (!code) return { handled: false };
    if (code !== triggerCode) return { handled: false };
    if (state !== 'idle') {
      return { handled: true, ok: false, message: 'Dev event already in progress.' };
    }
    beginCountdown();
    return { handled: true, ok: true, message: `EF6 event armed. Spawning in ${COUNTDOWN_SECONDS}s.` };
  }

  function beginCountdown() {
    state = 'countdown';
    countdownRemaining = COUNTDOWN_SECONDS;
    sirenTicker = 0;
    setBanner('⚠ EXTREME WEATHER EVENT INBOUND ⚠', `EF6 TORNADO DETECTED — T-MINUS ${COUNTDOWN_SECONDS}s`);
    showBanner();
    playSafe(audio.alarm);
  }

  function spawnEF6() {
    stopSafe(audio.alarm);

    // Suppress/remove the normal storm population — the EF6 event owns the sky now.
    for (let i = tornadoes.length - 1; i >= 0; i--) {
      const t = tornadoes[i];
      disposeObject3D(t.group);
      scene.remove(t.group);
      tornadoes.splice(i, 1);
    }

    const groundSize = getGroundSize();
    const spawnDistance = Math.min(groundSize * 0.4, 420);
    const angle = Math.random() * Math.PI * 2;
    const spawnPos = new THREE.Vector3(
      vehicle.position.x + Math.cos(angle) * spawnDistance,
      0,
      vehicle.position.z + Math.sin(angle) * spawnDistance
    );

    ef6 = createTornado(spawnPos, EF6_CLASS, null);
    // Give the scripted event a controlled, predictable lifecycle instead of
    // the randomized duration normal tornadoes get.
    Object.assign(ef6, EVENT_LIFECYCLE, { isDevEvent: true, coreHoldTime: 0 });

    state = 'active';
    setBanner('⚠ EF6 TORNADO ACTIVE ⚠', 'EXTREME DANGER — SEEK ARMORED SHELTER');
    showBanner();
    playSafe(audio.radio);
    playSafe(audio.music);
    glitchOverlay.style.display = 'block';
    setRain(true);
  }

  function resolveEvent() {
    state = 'idle';
    ef6 = null;
    hideBanner();
    glitchOverlay.style.display = 'none';
    stopSafe(audio.music);
    setRain(false);
  }

  /* ---------------- Per-frame update ---------------- */

  function update(dt) {
    if (state === 'countdown') {
      countdownRemaining -= dt;
      sirenTicker += dt;
      const secs = Math.max(0, Math.ceil(countdownRemaining));
      setBanner('⚠ EXTREME WEATHER EVENT INBOUND ⚠', `EF6 TORNADO DETECTED — T-MINUS ${secs}s`);
      if (sirenTicker > 0.4) { sirenTicker = 0; banner.style.opacity = banner.style.opacity === '0.4' ? '1' : '0.4'; }
      if (countdownRemaining <= 0) spawnEF6();
      return;
    }

    if (state === 'active') {
      glitchFlickerTimer += dt;
      const flicker = 0.35 + 0.25 * Math.abs(Math.sin(glitchFlickerTimer * 3));
      glitchOverlay.style.opacity = String(flicker);

      const stillPresent = ef6 && tornadoes.includes(ef6) && ef6.state !== 'removed';
      if (!stillPresent) {
        state = 'resolving';
      }
      return;
    }

    if (state === 'resolving') {
      resolveEvent();
    }
  }

  /* ---------------- Weather / visual overrides ---------------- */

  function applyWeatherOverride() {
    if (state !== 'active' && state !== 'countdown') return;
    if (cloudLayer) {
      for (const cloud of cloudLayer.children) {
        cloud.traverse((obj) => {
          if (obj.material && obj.material.opacity !== undefined) {
            obj.material.userData.__devBaseOpacity = obj.material.userData.__devBaseOpacity ?? obj.material.opacity;
            obj.material.opacity = Math.min(1, obj.material.userData.__devBaseOpacity * 1.9);
          }
        });
      }
    }
    if (scene.fog) {
      scene.fog.color.lerp(new THREE.Color(0x05070d), 0.6);
      scene.fog.near = Math.min(scene.fog.near, 32);
      scene.fog.far = Math.min(scene.fog.far, 150);
    }
  }

  /** Call once when the event fully ends if you boosted cloud opacity above. */
  function clearWeatherOverride() {
    if (!cloudLayer) return;
    for (const cloud of cloudLayer.children) {
      cloud.traverse((obj) => {
        if (obj.material && obj.material.userData && obj.material.userData.__devBaseOpacity !== undefined) {
          obj.material.opacity = obj.material.userData.__devBaseOpacity;
        }
      });
    }
  }

  /* ---------------- Radar / minimap error rendering ---------------- */

  function renderMinimapError(ctx, width, height) {
    if (state !== 'active') return;
    ctx.save();
    ctx.fillStyle = 'rgba(20,0,0,0.55)';
    ctx.fillRect(0, 0, width, height);
    for (let y = 0; y < height; y += 3) {
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,60,60,0.12)' : 'rgba(255,255,255,0.04)';
      ctx.fillRect(0, y, width, 1);
    }
    ctx.fillStyle = '#ff3b3b';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SIGNAL LOST', width / 2, height / 2 - 6);
    ctx.font = '9px monospace';
    ctx.fillText('RADAR OVERLOAD', width / 2, height / 2 + 8);
    ctx.restore();
  }

  /* ---------------- Public getters ---------------- */

  function isActive() { return state === 'active' || state === 'countdown'; }
  function isSuppressingNormalSpawns() { return state !== 'idle'; }
  function getState() { return state; }
  function getEF6Tornado() { return ef6; }
  function getCountdownRemaining() { return countdownRemaining; }

  return {
    tryHandleCode,
    update,
    isActive,
    isSuppressingNormalSpawns,
    applyWeatherOverride,
    clearWeatherOverride,
    renderMinimapError,
    getState,
    getEF6Tornado,
    getCountdownRemaining,
    EF6_CLASS,
  };
}

/* ============================================================================
   INTEGRATION NOTES (main.js) — nothing below this line executes; it's a
   checklist for wiring this module into the existing game loop.
   ============================================================================

1) Import at the top of main.js:

   import {
     createDevEventSystem, DEV_VEHICLE_TIER, buildDevInterceptor,
     hasDevVehicleAccess, getLocalUid, grantDevVehicleToUid,
   } from './DevEvent.js';

2) Register the DEV tier (do this right after VEHICLE_TIERS is declared):

   const DEV_TIER_INDEX = VEHICLE_TIERS.length;
   VEHICLE_TIERS.push(DEV_VEHICLE_TIER);

   Then extend the three tier-indexed arrays used in updateVehicle/updateCamera
   so index DEV_TIER_INDEX isn't `undefined` (NaN would silently zero out the
   EF6-core-does-2-damage behavior):
     damageRadiusByTier.push(0.5);
     nearbyRadiusByTier.push(1.0);
     DANGER_RADIUS_BY_TIER.push(0.8);
     SMOKE_SETTINGS.push({ rate: 0.05, size: 0.7, life: 0.22, spread: 0.4, rise: 1.4, rearOffset: 3.3, yOffset: 0.65 });

   Add a 5th vehicle body group and build it:
     vehicleStyleGroups.push(new THREE.Group());
     vehicleGroup.add(vehicleStyleGroups[DEV_TIER_INDEX]);
     buildDevInterceptor(vehicleStyleGroups[DEV_TIER_INDEX]);

   In applyVehicleTier(index), add a case for DEV_TIER_INDEX to position the
   headlights/taillights (same pattern as the existing `if (index === 3)` block),
   and gate the DEV tier out of renderGarage() unless hasDevVehicleAccess():

     VEHICLE_TIERS.forEach((tier, i) => {
       if (tier.devOnly && !hasDevVehicleAccess()) return; // skip card entirely
       ...existing card creation...
     });

3) Add 'EF6' to the screen-shake table and violent-tornado check in
   updateCamera():
     const SCREEN_SHAKE_BY_CLASS = { EF1:0.5, EF2:0.75, EF3:1, EF4:1.25, EF5:1.5, EF6:3 };
     const isViolentTornado = ['EF4','EF5','EF6'].includes(tornado.class.name);

4) Instantiate the system once, after `vehicle`, `tornadoes`, `cloudLayer`,
   `scene`, and `setRain` all exist:

     const devEventSystem = createDevEventSystem({
       scene, vehicle, vehicleGroup, tornadoes,
       createTornado, disposeObject3D,
       cloudLayer, setRain,
       getGroundSize: () => groundSize,
       devTierIndex: DEV_TIER_INDEX,
       getCurrentTierIndex: () => currentTierIndex,
     });

5) Wire the redeem-code box to it (inside redeemCode(rawCode), before the
   normal REDEEM_CODES lookup):

     const devResult = devEventSystem.tryHandleCode(rawCode);
     if (devResult.handled) {
       setFeedback(devResult.message, devResult.ok ? '#4dff88' : '#ff5c5c');
       return;
     }

6) In updateTornado(), skip the normal population/spawn block while the dev
   event owns the sky:

     if (!devEventSystem.isSuppressingNormalSpawns()) {
       tornadoPopulationTimer += dt;
       ...existing spawn-check block...
     }

7) In updateWeather(dt), near the end, add:

     devEventSystem.applyWeatherOverride();

8) In updateMinimap(), right before `minimapCtx.restore()`, add:

     devEventSystem.renderMinimapError(minimapCtx, minimapCanvas.width, minimapCanvas.height);

9) In animate(), call once per frame (anywhere near the other update*(dt) calls):

     devEventSystem.update(dt);

That's the entire integration surface — everything else (collision, structure
damage, minimap contacts, HUD tornado counts, camera shake) already works for
EF6 automatically because it's created via the real `createTornado()` and
lives in the same shared `tornadoes` array as every other storm.
============================================================================ */