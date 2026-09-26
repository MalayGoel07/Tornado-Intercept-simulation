import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildTIV } from './vehicles/TIV2.js';

const DEV_ACCESS_STORAGE_KEY = 'devVehicleAccessUids';
const LOCAL_UID_STORAGE_KEY = 'playerUid';
const DEV_UID_ALLOWLIST = ['DEV-0001',];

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
function saveGrantedUids(list) {try { localStorage.setItem(DEV_ACCESS_STORAGE_KEY, JSON.stringify(list)); } catch (err) {}}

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

export const DEV_VEHICLE_TIER = {
  name: 'DIV',
  devOnly: true,
  cost: 0,
  speed: 50,
  acceleration: 50,
  deceleration: 200,
  weight: 10,
  resistance: 500,
  turn: 2.6,
  radarRange: 5000,
  probeCapacity: 10,
  color: 0xff2ea6,
  fuelCapacity: 999999,
  fuelConsumption: 0,
  fuelPricePerUnit: 0,
  refuelSpeedMultiplier: 1,
};

const DEV_ARMOR_HULL_STATIONS = [[-4.30, 0.84], [-3.65, 1.48], [-3.05, 1.50], [-1.85, 1.50], [-0.20, 1.50],[1.10, 1.50], [2.50, 1.50], [3.40, 1.42], [4.00, 1.28], [4.30, 1.20]];
const DEV_ARMOR_WHEEL_X = 1.05;
const DEV_ARMOR_AXLES_Z = [-2.45, 1.5, 2.55];

function devArmorHullHalfWidthAt(z) {
  for (let i = 0; i < DEV_ARMOR_HULL_STATIONS.length - 1; i++) {
    const [z0, w0] = DEV_ARMOR_HULL_STATIONS[i];
    const [z1, w1] = DEV_ARMOR_HULL_STATIONS[i + 1];
    if (z >= z0 && z <= z1) {
      const t = z1 === z0 ? 0 : (z - z0) / (z1 - z0);
      return THREE.MathUtils.lerp(w0, w1, t);
    }
  }
  const clamped = THREE.MathUtils.clamp(z, DEV_ARMOR_HULL_STATIONS[0][0], DEV_ARMOR_HULL_STATIONS[DEV_ARMOR_HULL_STATIONS.length - 1][0]);
  return clamped === z ? DEV_ARMOR_HULL_STATIONS[0][1] : DEV_ARMOR_HULL_STATIONS[DEV_ARMOR_HULL_STATIONS.length - 1][1];
}

function devArmorPlate(parent, geometry, material, x, y, z, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}
function devArmorRod(parent, a, b, radius, material, radialSegments = 8) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 1e-4) return null;
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, radialSegments), material);
  mesh.position.copy(mid);
  mesh.quaternion.copy(quat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

function addHeavyStaticArmor(bodyGroup) {
  const armorMat = new THREE.MeshStandardMaterial({ color: 0x1b1e21, metalness: 0.55, roughness: 0.42 });
  const armorMatAlt = new THREE.MeshStandardMaterial({ color: 0x24282c, metalness: 0.5, roughness: 0.46 });
  const strutMat = new THREE.MeshStandardMaterial({ color: 0x3a3f43, metalness: 0.85, roughness: 0.3 });
  const rivetMat = new THREE.MeshStandardMaterial({ color: 0x8a9095, metalness: 0.9, roughness: 0.24 });
  const shackleMat = new THREE.MeshStandardMaterial({ color: 0x555a5e, metalness: 0.9, roughness: 0.22 });
  const armorGroup = new THREE.Group();
  armorGroup.name = 'devHeavyStaticArmor';
  bodyGroup.add(armorGroup);
  const rivetRow = (parent, a, b, count, radius = 0.028) => {
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      devArmorPlate(parent, new THREE.CylinderGeometry(radius, radius, 0.03, 6), rivetMat, p.x, p.y, p.z, Math.PI / 2);
    }
  };

  {
    const front = new THREE.Group();
    armorGroup.add(front);
    devArmorPlate(front, new RoundedBoxGeometry(1.9, 0.85, 0.16, 1, 0.03), armorMat, 0, 0.95, -4.52, 0.18, 0, 0);
    devArmorPlate(front, new RoundedBoxGeometry(2.05, 0.7, 0.09, 1, 0.02), armorMatAlt, 0, 0.98, -4.84, 0.18, 0, 0);
    for (const x of [-0.75, -0.25, 0.25, 0.75]) {devArmorRod(front, new THREE.Vector3(x, 0.7, -4.58), new THREE.Vector3(x, 0.72, -4.8), 0.028, strutMat);}
    for (const s of [-1, 1]) {devArmorPlate(front, new RoundedBoxGeometry(0.5, 0.7, 0.14, 1, 0.02), armorMat, s * 1.18, 0.9, -4.2, 0, -s * 0.55, 0);}
    rivetRow(front, new THREE.Vector3(-0.85, 1.32, -4.5), new THREE.Vector3(0.85, 1.32, -4.5), 9);
  }

  for (const s of [-1, 1]) {
    const side = new THREE.Group();
    armorGroup.add(side);
    const segments = [[-4.15, -2.75], [-2.75, -1.1], [-1.1, 0.65], [0.65, 2.35], [2.35, 3.9]];
    for (const [z0, z1] of segments) {
      const zc = (z0 + z1) / 2;
      const len = z1 - z0;
      const w = devArmorHullHalfWidthAt(zc);
      devArmorPlate(side, new RoundedBoxGeometry(0.1, 0.6, len - 0.06, 1, 0.02), armorMat, s * (w + 0.07), 0.62, zc);
      devArmorPlate(side, new RoundedBoxGeometry(0.06, 0.68, len - 0.16, 1, 0.015), armorMatAlt, s * (w + 0.34), 0.64, zc);
      for (const zOff of [-len * 0.3, 0, len * 0.3]) {
        devArmorRod(side, new THREE.Vector3(s * (w + 0.1), 0.5, zc + zOff), new THREE.Vector3(s * (w + 0.33), 0.5, zc + zOff), 0.024, strutMat);
        devArmorRod(side, new THREE.Vector3(s * (w + 0.1), 0.85, zc + zOff), new THREE.Vector3(s * (w + 0.33), 0.85, zc + zOff), 0.024, strutMat);
      }
      rivetRow(side, new THREE.Vector3(s * (w + 0.07), 0.9, z0 + 0.1), new THREE.Vector3(s * (w + 0.07), 0.9, z1 - 0.1), Math.max(2, Math.round(len / 0.5)));
    }
    const upperW = devArmorHullHalfWidthAt(-0.3);
    devArmorPlate(side, new RoundedBoxGeometry(0.07, 0.9, 6.2, 1, 0.02), armorMatAlt, s * (upperW + 0.05), 1.55, -0.3);
    rivetRow(side, new THREE.Vector3(s * (upperW + 0.09), 1.95, -3.1), new THREE.Vector3(s * (upperW + 0.09), 1.95, 2.5), 10);
  }

  for (const x of [-DEV_ARMOR_WHEEL_X - 0.16, DEV_ARMOR_WHEEL_X + 0.16]) {
    for (const z of DEV_ARMOR_AXLES_Z) {
      devArmorPlate(armorGroup, new RoundedBoxGeometry(0.34, 0.5, 0.85, 1, 0.03), armorMat, x, 0.78, z);
      devArmorPlate(armorGroup, new RoundedBoxGeometry(0.4, 0.1, 0.95, 1, 0.02), armorMatAlt, x, 1.02, z);
    }
  }

  {
    devArmorPlate(armorGroup, new RoundedBoxGeometry(2.1, 0.14, 3.0, 1, 0.03), armorMat, 0, 2.62, 0.2);
    devArmorPlate(armorGroup, new THREE.CylinderGeometry(1.05, 1.05, 0.22, 16), armorMatAlt, 0, 2.7, 0.45, 0, Math.PI / 8, 0);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      devArmorPlate(armorGroup, new THREE.BoxGeometry(0.1, 0.24, 0.1), rivetMat, Math.sin(a) * 1.02, 2.82, 0.45 + Math.cos(a) * 1.02);
    }
  }

  {
    devArmorPlate(armorGroup, new RoundedBoxGeometry(2.3, 0.85, 0.18, 1, 0.03), armorMat, 0, 1.0, 4.52);
    devArmorPlate(armorGroup, new RoundedBoxGeometry(2.5, 0.5, 0.1, 1, 0.02), armorMatAlt, 0, 1.28, 4.68);
    for (const s of [-1, 1]) {devArmorPlate(armorGroup, new THREE.TorusGeometry(0.14, 0.035, 8, 16), shackleMat, s * 0.85, 0.6, 4.62, Math.PI / 2, 0, 0);}
    rivetRow(armorGroup, new THREE.Vector3(-0.9, 1.34, 4.55), new THREE.Vector3(0.9, 1.34, 4.55), 9);
  }
{
  devArmorPlate(armorGroup, new RoundedBoxGeometry(3.0, 0.22, 8.4, 1, 0.03), armorMatAlt, 0, 0.28, 0.1);
  for (const s of [-1, 1]) {devArmorPlate(armorGroup, new RoundedBoxGeometry(0.16, 0.16, 8.2, 1, 0.02), armorMat, s * 1.58, 0.3, 0.1);}
  for (let i = 0; i < 10; i++) {
    const x = -1.3 + i * (2.6 / 9);
    devArmorPlate(armorGroup, new THREE.CylinderGeometry(0.028, 0.028, 0.03, 6), rivetMat, x, 0.28, -3.95, Math.PI / 2);
  }
}
}

const DEV_COLOR_CYCLE = [
  new THREE.Color(0xff0000), // red
  new THREE.Color(0xffff00), // yellow
  new THREE.Color(0x00ff00), // green
  new THREE.Color(0x0000ff), // blue
  new THREE.Color(0xee82ee), // violet
  new THREE.Color(0x4b0082), // indigo
  new THREE.Color(0x000000), // black
  new THREE.Color(0xffffff), // white
];
const DEV_COLOR_STEP_SECONDS = 1.4;
const _devColorMaterials = [];
const _devColorScratch = new THREE.Color();
let _devColorTime = 0;

function collectAndCloneMaterials(root) {
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const wasArray = Array.isArray(obj.material);
    const materials = wasArray ? obj.material : [obj.material];
    const cloned = materials.map((mat) => {
      const clone = mat.clone();
      const hasEmissiveGlow = !!clone.emissive && !clone.emissive.equals(new THREE.Color(0x000000));
      _devColorMaterials.push({ material: clone, hasEmissiveGlow });
      return clone;
    });
    obj.material = wasArray ? cloned : cloned[0];
  });
}
export function updateDevInterceptorRainbow(dt) {
  if (!_devColorMaterials.length) return;
  _devColorTime += dt;
  const stepCount = DEV_COLOR_CYCLE.length;
  const cyclePos = (_devColorTime / DEV_COLOR_STEP_SECONDS) % stepCount;
  const indexA = Math.floor(cyclePos);
  const indexB = (indexA + 1) % stepCount;
  const t = cyclePos - indexA;
  _devColorScratch.copy(DEV_COLOR_CYCLE[indexA]).lerp(DEV_COLOR_CYCLE[indexB], t);
  for (const entry of _devColorMaterials) {
    if (entry.material.color) entry.material.color.copy(_devColorScratch);
    if (entry.hasEmissiveGlow) entry.material.emissive.copy(_devColorScratch);
  }
}

export function buildDevInterceptor(group) {
  _devColorMaterials.length = 0;
  const bodyGroup = buildTIV(group);
  addHeavyStaticArmor(bodyGroup);
  group.scale.set(1.5, 1.5, 1.5);
  collectAndCloneMaterials(group);
  return group;
}

export function buildEF6Class(devTierIndex = 4) {
  const damageByTier = [100, 100, 75, 50];
  const nearbyDamageByTier = [50, 35, 25, 15];
  const coreDecelerationByTier = [45, 32, 20, 12];
  const repelByTier = [420, 340, 240, 170];
  damageByTier[devTierIndex] = 1;
  nearbyDamageByTier[devTierIndex] = 0;
  coreDecelerationByTier[devTierIndex] = 0;
  repelByTier[devTierIndex] = 0;

  return {
    name: 'EF6',
    isDevEvent: true,
    chance: 0,
    size: 9.5,
    reward: 25000,
    repel: 260,
    repelByTier,
    damageByTier,
    nearbyDamageByTier,
    coreDecelerationByTier,
    coreRepel: 1400,
  };
}

const DEFAULT_TRIGGER_CODE = 'DEVSTORM-EF6-9X4Q';
const COUNTDOWN_SECONDS = 25;
const EVENT_LIFECYCLE = {
  formDuration: 6,
  touchdownDuration: 4,
  matureDuration: 420,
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
    music: safeAudio(audioBasePath + 'dev_event_music.mp3', { loop: true, volume: 0.05 }),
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
    ef6.speed = 1.2;
    ef6.speedTimer = -Infinity;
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