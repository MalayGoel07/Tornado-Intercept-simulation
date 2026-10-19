import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {buildTIV, tiv2Materials, tiv2LampMaterials, tiv2HullModel, tivBatcher, tiv2Tools, tiv2Patch} from './vehicles/TIV2.js';
import { setDevVehicleAccess as updateDevVehicleAccess } from './api.js';

export const DEV_UID_ALLOWLIST = ['MG-DEV-07'];
let currentUid = new URLSearchParams(window.location.search).get('uid') || '';
let currentDevVehicleAccess = false;

export function getLocalUid() { return currentUid; }
export function setDevVehicleAccess(enabled) { currentDevVehicleAccess = !!enabled; }
export async function grantDevVehicleToUid(uid) { if (!uid) return; const result = await updateDevVehicleAccess(uid, true); if (uid === currentUid) currentDevVehicleAccess = true; return result; }
export async function revokeDevVehicleFromUid(uid) { if (!uid) return; const result = await updateDevVehicleAccess(uid, false); if (uid === currentUid) currentDevVehicleAccess = false; return result; }
export function hasDevVehicleAccess(uid = getLocalUid()) { return DEV_UID_ALLOWLIST.includes(uid) || (uid === currentUid && currentDevVehicleAccess); }

export const DEV_VEHICLE_TIER = {
  name: 'DIV',
  devOnly: true,
  invulnerable: true,
  cost: 0,
  speed: 100,
  acceleration: 50,
  coast: 20,        // explicit, because weight below no longer feeds the coast fallback
  weight: 250,      // wind shove scales with 1/sqrt(weight): about 20% of the old push
  resistance: 500,
  turn: 3,
  radarRange: 5000,
  probeCapacity: 10,
  color: 0xff2ea6,
  fuelCapacity: 999999,
  fuelConsumption: 0,
  fuelPricePerUnit: 0,
  refuelSpeedMultiplier: 1,
};

// ---------------------------------------------------------------- DIV materials
let _divMats = null;
function divBadgeMaterial() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#ff2ea6'; g.lineWidth = 4; g.strokeRect(3, 3, 250, 58);
  g.fillStyle = '#ffffff'; g.font = '900 44px Arial';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DIV', 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
}
function divMaterials(M) {
  if (_divMats) return _divMats;
  const grain = M.armor.bumpMap || null;
  const steel = (color, metal, rough, tint) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: 0.25, clearcoatRoughness: 0.4 });
    if (grain) { m.bumpMap = grain; m.bumpScale = 0.5; m.userData.tile = 1.6; }
    if (tint) m.userData.devTint = true;
    return m;
  };
  const glow = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 2.4, roughness: 0.3 });
  glow.userData.devTint = true; glow.userData.devGlow = true;
  _divMats = {
    plate: steel(0x2a2f33, 0.65, 0.42, false),   // gunmetal armor
    plateDark: steel(0x181b1e, 0.7, 0.4, false),
    accent: steel(0xffffff, 0.45, 0.35, true),   // rainbow-tinted trim plates
    glow,
    badge: divBadgeMaterial()
  };
  return _divMats;
}

// ---------------------------------------------------------------- DIV armor
function buildDivArmor(bodyGroup) {
  const PI = Math.PI;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const M = tiv2Materials(), L = tiv2LampMaterials(), hull = tiv2HullModel(), D = divMaterials(M);
  const R = hull.R;

  const root = new THREE.Group();
  root.name = 'devHeavyArmor';
  bodyGroup.add(root);
  const B = tivBatcher(root);
  const T = tiv2Tools(B, M);
  const { box, rbox, cyl, put, rod, bar, bolt, slab, plane } = T;
  const addRotatingBeacon = (x, y, z, phase = 0) => {
    const beacon = new THREE.Group();
    beacon.position.set(x, y, z);
    beacon.add(new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.035, 12),
      new THREE.MeshStandardMaterial({ color: 0x17191a, metalness: 0.65, roughness: 0.4 })
    ));
    const lensMat = new THREE.MeshStandardMaterial({ color: 0xff9d00, emissive: 0xff6a00, emissiveIntensity: 3.2, transparent: true, opacity: 0.68, roughness: 0.25 });
    lensMat.userData.vehicleLampLens = true;
    lensMat.userData.vehicleLampBaseIntensity = lensMat.emissiveIntensity;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.19, 12), lensMat);
    lens.position.y = 0.11;
    beacon.add(lens);
    const rotor = new THREE.Group();
    rotor.position.y = 0.11;
    const reflectorMat = new THREE.MeshBasicMaterial({ color: 0xffe3a1 });
    reflectorMat.userData.vehicleLampReflector = true;
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.07, 0.2), reflectorMat);
    reflector.position.z = 0.045;
    rotor.add(reflector);
    const shine = new THREE.SpotLight(0xffa321, 9, 8, Math.PI / 7, 0.75, 1.4);
    shine.userData.vehicleSpotlight = true;
    shine.userData.vehicleSpotlightBaseIntensity = shine.intensity;
    shine.position.set(0, 0.1, 0);
    shine.target.position.set(0, -0.8, 3.5);
    shine.castShadow = false;
    rotor.add(shine, shine.target);
    rotor.rotation.y = phase;
    rotor.userData.rotatingWarningLight = true;
    beacon.add(rotor);
    root.add(beacon);
  };
  const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
    tiv2Patch(T, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);
  const rivets = (edge, z0, z1, us, n, thick, dir, s) => {
    const d = dir.clone().normalize();
    for (const u of us) for (let i = 0; i < n; i++) {
      const p = R(edge, z0 + (z1 - z0) * (i + 0.5) / n, u, s).addScaledVector(d, thick + 0.012);
      bolt([p.x, p.y, p.z], dir, M.steel);
    }
  };
  const windowCage = (z0, z1, s) => {
    const off = V(s * 0.15, 0, 0);
    for (let i = 0; i < 6; i++) {
      const z = z0 + (z1 - z0) * (i + 0.5) / 6;
      rod(R(3, z, 0.27, s).add(off), R(3, z, 0.87, s).add(off), 0.02, M.darkSteel, 6);
    }
    for (const u of [0.27, 0.87]) bar(R(3, z0, u, s).add(off), R(3, z1, u, s).add(off), 0.05, M.plateTrim);
    for (const z of [z0, z1]) for (const u of [0.27, 0.87]) rod(R(3, z, u, s), R(3, z, u, s).add(off), 0.02, M.steel, 6);
  };
  const glassGuard = (zs, lift) => {
    for (const z of zs) {
      bar(R(5, z, 0.05).add(V(0, lift, 0)), R(5, z, 0.95).add(V(0, lift, 0)), 0.045, M.plateTrim);
      for (const u of [0.05, 0.95]) rod(R(5, z, u), R(5, z, u).add(V(0, lift, 0)), 0.02, M.steel, 6);
    }
  };

  // ---- side plating (per side) ----
  for (const s of [-1, 1]) {
    const out = V(s, 0, 0);
    patch(3, -3.0, -1.72, 0.03, 0.97, 0.10, D.plate, out, s);
    for (const [z0, z1] of [[-1.7, -0.7], [-0.4, 0.62]]) {
      patch(3, z0, z1, 0.02, 0.27, 0.10, D.accent, out, s);   // sill band
      patch(3, z0, z1, 0.87, 0.98, 0.10, D.accent, out, s);   // header band
      windowCage(z0, z1, s);
    }
    patch(3, -0.7, -0.4, 0.03, 0.97, 0.10, D.plate, out, s);
    patch(3, 0.62, 0.8, 0.03, 0.97, 0.10, D.plate, out, s);
    patch(3, 0.8, 2.45, 0.05, 0.95, 0.10, D.plate, out, s);
    patch(3, 2.55, 3.95, 0.05, 0.95, 0.10, D.plate, out, s);

    patch(1, -4.2, -3.7, 0.08, 0.92, 0.10, D.plate, out, s);   // prow cheeks (split at the hull kink)
    patch(1, -3.6, -3.35, 0.08, 0.92, 0.10, D.plate, out, s);
    patch(1, -1.6, 0.65, 0.04, 0.96, 0.14, D.plate, out, s);   // heavy belly sides between the wheel arches
    patch(1, 3.45, 4.2, 0.08, 0.92, 0.10, D.plate, out, s);
    patch(3, -4.2, -3.7, 0.08, 0.92, 0.08, D.accent, out, s);
    patch(3, -3.6, -3.1, 0.08, 0.92, 0.08, D.accent, out, s);

    rivets(1, -1.5, 0.55, [0.12, 0.88], 8, 0.14, out, s);
    rivets(3, -2.9, -1.8, [0.12, 0.88], 5, 0.10, V(s, 0.35, 0), s);
    rivets(3, 0.9, 2.4, [0.12, 0.88], 7, 0.10, V(s, 0.35, 0), s);

    // running board
    rbox(0.3, 0.08, 2.5, D.plate, [s * 1.68, 0.5, -0.45], [0, 0, 0], 0.03);
    for (const z of [-1.5, -0.45, 0.6]) rbox(0.1, 0.3, 0.1, D.plateDark, [s * 1.58, 0.65, z], [0, 0, 0], 0.02);

    // neon belt line + underglow
    bar(V(s * 1.62, 1.3, -3.0), V(s * 1.62, 1.3, 3.4), 0.035, D.glow);
    bar(V(s * 0.7, 0.36, -3.6), V(s * 0.7, 0.36, 3.6), 0.05, D.glow);

    // exhaust stack following the cab/cargo slope
    const a = R(3, 0.9, 0.02, s).add(V(s * 0.16, 0, 0));
    const b = R(4, 0.9, 1, s).add(V(s * 0.16, 0.05, 0));
    rod(a, b, 0.07, M.darkSteel, 10);
    cyl(0.09, 0.09, 0.1, 10, M.chrome, [b.x, b.y + 0.05, b.z]);
    for (const t of [0.25, 0.6]) {
      const p = a.clone().lerp(b, t);
      cyl(0.095, 0.095, 0.06, 10, M.plateTrim, [p.x, p.y, p.z]);
    }

    // ram-plough wing
    slab(V(s * 1.25, 0.3, -4.92), V(s * 1.65, 0.34, -3.95), V(s * 1.5, 1.0, -4.0), V(s * 1.05, 1.08, -4.52),
         0.1, D.plateDark, V(s, 0.3, -0.8));
    rod(V(s * 0.95, 1.0, -4.5), V(s * 0.85, 1.3, -4.0), 0.05, M.darkSteel, 8);
    rod(V(s * 0.6, 0.5, -4.5), V(s * 0.7, 0.5, -4.8), 0.05, M.darkSteel, 8);

    // rear tow ring
    put(new THREE.TorusGeometry(0.1, 0.025, 6, 14), M.steel, [s * 1.0, 0.64, 4.71]);
  }

  // ---- roof / hood plating ----
  const up = V(0, 1, 0);
  patch(5, -4.2, -3.7, 0.05, 0.95, 0.10, D.plate, up);
  patch(5, -3.6, -3.1, 0.05, 0.95, 0.10, D.plate, up);
  patch(5, -4.2, -3.7, 0.44, 0.56, 0.12, D.accent, up);
  patch(5, -3.6, -3.1, 0.44, 0.56, 0.12, D.accent, up);
  patch(5, -1.6, -0.5, 0.08, 0.92, 0.10, D.plate, up);
  patch(5, 1.45, 3.0, 0.10, 0.90, 0.10, D.plate, up);
  patch(5, 1.45, 3.0, 0.44, 0.56, 0.12, D.accent, up);
  const amberY = hull.at(2.1, 'yt') + 0.16;
  addRotatingBeacon(-0.7, amberY, 2.1);
  addRotatingBeacon(0.7, amberY, 2.1, Math.PI / 2);
  glassGuard([-2.9, -2.6, -2.3, -2.0], 0.14);   // windshield bar armor
  glassGuard([3.3, 3.5, 3.7, 3.9], 0.12);       // rear window bar armor

  // hood lamp bar
  const hy = hull.at(-3.25, 'yt') + 0.1;
  bar(V(-0.95, hy + 0.05, -3.25), V(0.95, hy + 0.05, -3.25), 0.06, M.darkSteel);
  for (const x of [-0.7, -0.25, 0.25, 0.7]) {
    cyl(0.1, 0.1, 0.14, 14, M.darkSteel, [x, hy + 0.15, -3.25], [PI / 2, 0, 0]);
    cyl(0.08, 0.08, 0.03, 14, L.head, [x, hy + 0.15, -3.33], [PI / 2, 0, 0]);
  }

  // ---- ram plough (centre blade, hazard stripes, tow rings, neon edge) ----
  slab(V(-1.25, 0.3, -4.92), V(1.25, 0.3, -4.92), V(1.05, 1.08, -4.52), V(-1.05, 1.08, -4.52),
       0.12, D.plateDark, V(0, 0.4, -1));
  for (let i = 0, x = -1.1; x <= 1.11; x += 0.14, i++) {
    box(0.14, 0.1, 0.03, i % 2 ? M.hazWhite : M.hazRed, [x, 0.5, -4.968], [0.47, 0, 0]);
  }
  bar(V(-1.05, 1.15, -4.64), V(1.05, 1.15, -4.64), 0.04, D.glow);
  for (const s of [-1, 1]) put(new THREE.TorusGeometry(0.1, 0.025, 6, 14), M.steel, [s * 0.6, 0.7, -4.99]);

  // ---- wheel-arch flares and armored hub shields ----
  const flare = new THREE.TorusGeometry(0.7, 0.06, 6, 24, PI);
  flare.rotateY(PI / 2);
  for (const s of [-1, 1]) for (const z of [-2.45, 1.5, 2.55]) {
    put(flare, M.darkSteel, [s * 1.545, 0.56, z]);
    cyl(0.33, 0.33, 0.05, 18, D.plate, [s * 1.36, 0.56, z], [0, 0, PI / 2]);
  }

  // ---- turret armor ----
  const tz = 0.45;
  cyl(0.98, 1.02, 0.14, 8, D.plate, [0, 2.66, tz], [0, PI / 8, 0]);
  put(new THREE.TorusGeometry(0.97, 0.028, 6, 32), D.glow, [0, 2.74, tz], [PI / 2, 0, 0]);
  for (let k = 0; k < 8; k++) {
    const ang = k * PI / 4 + PI / 8;
    rod(V(Math.sin(ang) * 0.9, 2.7, tz + Math.cos(ang) * 0.9), V(Math.sin(ang) * 0.66, 3.18, tz + Math.cos(ang) * 0.66), 0.025, M.darkSteel, 6);
  }
  rod(V(0, 3.28, tz), V(0, 3.8, tz), 0.025, M.steel, 6);
  put(new THREE.SphereGeometry(0.06, 8, 6), L.redBeacon, [0, 3.82, tz]);

  // ---- snorkel (left front), belly plate, rear bumper ----
  {
    const a = R(3, -3.05, 0.05, -1).add(V(-0.14, 0, 0));
    rod(a, V(a.x, 2.75, a.z), 0.075, M.darkSteel, 10);
    cyl(0.11, 0.09, 0.14, 12, M.rubber, [a.x, 2.82, a.z]);
  }
  rbox(2.3, 0.06, 2.8, D.plateDark, [0, 0.36, -0.3], [0, 0, 0], 0.01);
  rbox(2.56, 0.36, 0.28, D.plate, [0, 0.6, 4.54], [0, 0, 0], 0.05);
  for (let i = 0, x = -1.2; x <= 1.21; x += 0.14, i++) {
    box(0.14, 0.06, 0.03, i % 2 ? M.hazWhite : M.hazRed, [x, 0.45, 4.69]);
  }
  plane(0.9, 0.22, D.badge, [0, 0.64, 4.695]);
  box(0.24, 0.24, 0.4, M.darkSteel, [0, 0.62, 4.85]);   // hitch receiver

  B.flush();
}

// Clone every material per instance, so DIVs never tint TIVs. Only tagged materials get the rainbow.
function cloneAndRegisterMaterials(root, register) {
  const M = tiv2Materials();
  const tintSet = new Set([M.paint, M.plate]);          // TIV hull paint + trim plates
  const cache = new Map();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const wasArray = Array.isArray(obj.material);
    const cloned = (wasArray ? obj.material : [obj.material]).map((mat) => {
      let c = cache.get(mat);
      if (!c) {
        c = mat.clone();
        c.userData.devTint = tintSet.has(mat) || !!mat.userData.devTint;
        c.userData.devGlow = !!mat.userData.devGlow;
        cache.set(mat, c);
        if (register && c.userData.devTint) _devColorMaterials.push({ material: c, hasEmissiveGlow: c.userData.devGlow });
      }
      return c;
    });
    obj.material = wasArray ? cloned : cloned[0];
  });
}

const DEV_COLOR_CYCLE = [
  new THREE.Color(0xffffff),
];
const DEV_COLOR_STEP_SECONDS = 1.4;
const _devColorMaterials = [];
const _devColorScratch = new THREE.Color();
let _devColorTime = 0;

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
export function getDevColorTime() {
  return _devColorTime;
}
export function applyDevInterceptorRainbow(root, time) {
  if (!root) return;
  const stepCount = DEV_COLOR_CYCLE.length;
  const cyclePos = (time / DEV_COLOR_STEP_SECONDS) % stepCount;
  const indexA = Math.floor(cyclePos);
  const indexB = (indexA + 1) % stepCount;
  _devColorScratch.copy(DEV_COLOR_CYCLE[indexA]).lerp(DEV_COLOR_CYCLE[indexB], cyclePos - indexA);
  root.traverse((obj) => {
    if (!obj.material) return;
    for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (!material || !material.userData || !material.userData.devTint) continue;
      material.color.copy(_devColorScratch);
      if (material.userData.devGlow) material.emissive.copy(_devColorScratch);
    }
  });
}
export function addDevTag(group) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(5,10,16,0.9)';
  ctx.strokeStyle = '#ff2ea6';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(12, 12, 488, 136, 24);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 92px Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DEV', 256, 82);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false
  });

  const tag = new THREE.Sprite(material);
  tag.position.set(0, 5.2, 0);
  tag.scale.set(2.8, 0.88, 1);
  tag.renderOrder = 1000;
  tag.name = 'devTag';
  group.add(tag);
}
let _localDevBuilt = false;
export function buildDevInterceptor(group) {
  const isLocal = !_localDevBuilt;
  _localDevBuilt = true;
  const hiddenAmberBeacon = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, colorWrite: false, depthWrite: false });
  const bodyGroup = buildTIV(group, { lamps: { amberBeacon: hiddenAmberBeacon } });
  buildDivArmor(bodyGroup);
  group.scale.set(1.5, 1.5, 1.5);
  cloneAndRegisterMaterials(group, isLocal);
  return group;
}

export function buildEF6Class(devTierIndex = 5) {
  const damageByTier = [100, 100, 40, 20, 40, 0];
  const nearbyDamageByTier = [ 50,  30, 15, 7, 15, 0];
  const coreDecelerationByTier = [45, 32, 20, 10, 12, 0];
  const repelByTier = [420, 340, 240, 170, 200, 0];
  damageByTier[devTierIndex] = 0;
  nearbyDamageByTier[devTierIndex] = 0;
  coreDecelerationByTier[devTierIndex] = 0;
  repelByTier[devTierIndex] = 0;
  return { name: 'EF6', isDevEvent: true, chance: 0, size: 9.5, reward: 25000, repel: 260, repelByTier, damageByTier, nearbyDamageByTier, coreDecelerationByTier, coreRepel: 1400 };
}
const DEFAULT_TRIGGER_CODE = 'DEVSTORM-EF6-9X4Q';

const COUNTDOWN_SECONDS = 25;

const EVENT_LIFECYCLE = {
  formDuration: 6,
  touchdownDuration: 4,
  matureDuration: 360,
  weakenDuration: 8,
  liftDuration: 8,
  dissipateDuration: 5,
};


export function createDevEventSystem(deps) {

  const {
    scene,
    cloudLayer,
    setRain,

    audioBasePath = '../audio/',
    triggerCode = DEFAULT_TRIGGER_CODE,

    // Server-authoritative DEV event state.
    getRemoteDevEvent,
  } = deps;


  let state = 'idle';
  let countdownRemaining = 0;

  let ef6 = null;

  let sirenTicker = 0;
  let glitchFlickerTimer = 0;


  const audio = {
    alarm: safeAudio(
      audioBasePath + 'dev_event_alarm.wav',
      {
        loop: true,
        volume: 0.55,
      }
    ),

    radio: safeAudio(
      audioBasePath + 'dev_event_radio.wav',
      {
        volume: 0.7,
      }
    ),

    music: safeAudio(
      audioBasePath + 'dev_event_music.mp3',
      {
        loop: true,
        volume: 0.05,
      }
    ),
  };


  function safeAudio(src, opts = {}) {

    try {

      const a = new Audio(src);

      if (opts.loop) {
        a.loop = true;
      }

      a.volume = opts.volume ?? 1;

      return a;

    } catch (err) {

      return {
        play: () => Promise.resolve(),
        pause() {},
        currentTime: 0,
      };

    }
  }


  function playSafe(a) {

    try {
      a.play().catch(() => {});
    } catch (err) {}
  }


  function stopSafe(a) {

    try {
      a.pause();
      a.currentTime = 0;
    } catch (err) {}

  }


  // ------------------------------------------------------------
  // BANNER
  // ------------------------------------------------------------

  const banner = document.createElement('div');

  banner.id = 'devEventBanner';

  banner.style.cssText = `
    position:fixed;
    top:0;
    left:0;
    right:0;
    z-index:20000;
    text-align:center;
    padding:18px 10px;
    font-family:'Courier New',monospace;
    font-weight:900;
    letter-spacing:2px;
    color:#ff2e3a;
    background:rgba(10,0,2,0.82);
    text-shadow:0 0 12px rgba(255,40,40,0.9);
    border-bottom:3px solid #ff2e3a;
    display:none;
    pointer-events:none;
  `;

  document.body.appendChild(banner);


  // ------------------------------------------------------------
  // RADAR GLITCH
  // ------------------------------------------------------------

  const glitchOverlay = document.createElement('div');

  glitchOverlay.id = 'devEventRadarGlitch';

  glitchOverlay.style.cssText = `
    position:fixed;
    inset:0;
    z-index:19000;
    pointer-events:none;
    display:none;
    background:
      repeating-linear-gradient(
        0deg,
        rgba(255,0,30,0.05) 0px,
        rgba(255,0,30,0.05) 2px,
        transparent 2px,
        transparent 4px
      ),
      radial-gradient(
        ellipse at center,
        rgba(120,0,10,0.12),
        rgba(0,0,0,0.35) 80%
      );
    mix-blend-mode:screen;
  `;

  document.body.appendChild(glitchOverlay);


  function setBanner(text, sub = '') {

    banner.innerHTML = `
      <div style="font-size:26px;">
        ${text}
      </div>

      ${
        sub
          ? `
            <div
              style="
                font-size:14px;
                margin-top:6px;
                color:#ffb3b3;
                letter-spacing:1px;
              "
            >
              ${sub}
            </div>
          `
          : ''
      }
    `;
  }


  function showBanner() {
    banner.style.display = 'block';
  }


  function hideBanner() {
    banner.style.display = 'none';
  }


  // ------------------------------------------------------------
  // SERVER STATE
  // ------------------------------------------------------------

  function getServerDevEvent() {

    if (typeof getRemoteDevEvent !== 'function') {
      return {
        state: 'idle',
        countdown: 0,
        tornadoId: null,
      };
    }

    const event = getRemoteDevEvent();

    if (!event) {
      return {
        state: 'idle',
        countdown: 0,
        tornadoId: null,
      };
    }

    return {
      state: event.state ?? 'idle',
      countdown: Number(event.countdown) || 0,
      tornadoId: event.tornadoId ?? null,
    };
  }


  // ------------------------------------------------------------
  // LEGACY CODE HANDLER
  // ------------------------------------------------------------
  //
  // IMPORTANT:
  // This no longer starts the event locally.
  //
  // The actual trigger is now:
  //
  // redeemCode()
  //      ↓
  // networkSystem.triggerDevEvent(code)
  //      ↓
  // server
  //
  // Keeping this function prevents old callers from accidentally
  // creating a client-only EF6.
  // ------------------------------------------------------------

  function tryHandleCode(rawCode) {

    const code = (
      rawCode || ''
    )
      .trim()
      .toUpperCase();

    if (!code) {
      return {
        handled: false,
      };
    }

    if (code !== triggerCode) {
      return {
        handled: false,
      };
    }

    return {
      handled: true,
      ok: false,
      message:
        'DEV event must be triggered through the multiplayer server.',
    };
  }


  // ------------------------------------------------------------
  // SERVER STATE → PRESENTATION
  // ------------------------------------------------------------

  function syncPresentationFromServer() {

    const serverEvent =
      getServerDevEvent();

    const nextState =
      serverEvent.state;

    const previousState =
      state;


    countdownRemaining =
      Math.max(
        0,
        serverEvent.countdown
      );


    // ----------------------------------------------------------
    // IDLE
    // ----------------------------------------------------------

    if (nextState === 'idle') {

      if (
        previousState !== 'idle'
      ) {
        resolveEvent();
      }

      return;
    }


    // ----------------------------------------------------------
    // COUNTDOWN
    // ----------------------------------------------------------

    if (
      nextState === 'countdown'
    ) {

      if (
        previousState !== 'countdown'
      ) {

        state = 'countdown';

        sirenTicker = 0;

        setBanner(
          '⚠ EXTREME WEATHER EVENT INBOUND ⚠',
          `LARGE TORNADO DETECTED — T-MINUS ${Math.max(
            0,
            Math.ceil(countdownRemaining)
          )}s`
        );

        showBanner();

        playSafe(audio.alarm);
      }

      return;
    }


    // ----------------------------------------------------------
    // ACTIVE
    // ----------------------------------------------------------

    if (
      nextState === 'active'
    ) {

      if (
        previousState !== 'active'
      ) {

        state = 'active';

        stopSafe(audio.alarm);

        setBanner(
          '⚠ EF6 TORNADO ACTIVE ⚠',
          'EXTREME DANGER — SEEK ARMORED SHELTER'
        );

        showBanner();

        playSafe(audio.radio);
        playSafe(audio.music);

        glitchOverlay.style.display =
          'block';

        setRain(true);
      }

      return;
    }


    // Unknown server state.
    state = 'idle';
  }


  // ------------------------------------------------------------
  // UPDATE
  // ------------------------------------------------------------

  function update(dt) {

    syncPresentationFromServer();


    // ----------------------------------------------------------
    // COUNTDOWN PRESENTATION
    // ----------------------------------------------------------

    if (
      state === 'countdown'
    ) {

      sirenTicker += dt;

      const secs =
        Math.max(
          0,
          Math.ceil(
            countdownRemaining
          )
        );


      setBanner(
        '⚠ EXTREME WEATHER EVENT INBOUND ⚠',
        `DANGEROUS TORNADO DETECTED — T-MINUS ${secs}s`
      );


      if (
        sirenTicker > 0.4
      ) {

        sirenTicker = 0;

        banner.style.opacity =
          banner.style.opacity === '0.4'
            ? '1'
            : '0.4';
      }

      return;
    }


    // ----------------------------------------------------------
    // ACTIVE PRESENTATION
    // ----------------------------------------------------------

    if (
      state === 'active'
    ) {

      glitchFlickerTimer += dt;

      const flicker =
        0.35
        + 0.25
        * Math.abs(
          Math.sin(
            glitchFlickerTimer * 3
          )
        );

      glitchOverlay.style.opacity =
        String(flicker);

      return;
    }
  }


  // ------------------------------------------------------------
  // WEATHER OVERRIDE
  // ------------------------------------------------------------

  const _fogTarget = new THREE.Color(0x05070d);
let _cloudMats = null;
function applyWeatherOverride() {
  if (state !== 'active' && state !== 'countdown') return;
  if (cloudLayer) {
    if (!_cloudMats) {
      _cloudMats = new Set();
      cloudLayer.traverse(o => { if (o.material && o.material.opacity !== undefined) _cloudMats.add(o.material); });
    }
    for (const m of _cloudMats) {
      m.userData.__devBaseOpacity = m.userData.__devBaseOpacity ?? m.opacity;
      m.opacity = Math.min(1, m.userData.__devBaseOpacity * 1.9);
    }
  }
  if (scene.fog) {
    scene.fog.color.lerp(_fogTarget, 0.6);
    scene.fog.near = Math.min(scene.fog.near, 32);
    scene.fog.far = Math.min(scene.fog.far, 150);
  }
}


  function clearWeatherOverride() {

    if (!cloudLayer) {
      return;
    }


    for (
      const cloud
      of cloudLayer.children
    ) {

      cloud.traverse(
        (obj) => {

          if (
            obj.material
            &&
            obj.material.userData
            &&
            obj.material.userData.__devBaseOpacity !== undefined
          ) {

            obj.material.opacity =
              obj.material.userData.__devBaseOpacity;
          }

        }
      );
    }
  }


  // ------------------------------------------------------------
  // MINIMAP ERROR
  // ------------------------------------------------------------

  function renderMinimapError(
    ctx,
    width,
    height
  ) {

    if (
      state !== 'active'
    ) {
      return;
    }


    ctx.save();

    ctx.fillStyle =
      'rgba(20,0,0,0.55)';

    ctx.fillRect(
      0,
      0,
      width,
      height
    );


    for (
      let y = 0;
      y < height;
      y += 3
    ) {

      ctx.fillStyle =
        Math.random() < 0.5
          ? 'rgba(255,60,60,0.12)'
          : 'rgba(255,255,255,0.04)';

      ctx.fillRect(
        0,
        y,
        width,
        1
      );
    }

    ctx.fillStyle = '#ff3b3b';
    ctx.font ='bold 11px monospace';
    ctx.textAlign ='center';
    ctx.fillText(
      'SIGNAL LOST',
      width / 2,
      height / 2 - 6
    );
    ctx.font ='9px monospace';
    ctx.fillText(
      'RADAR OVERLOAD',
      width / 2,
      height / 2 + 8
    );

    ctx.restore();
  }


  // ------------------------------------------------------------
  // EVENT RESOLUTION
  // ------------------------------------------------------------

  function resolveEvent() {
    state = 'idle';
    countdownRemaining = 0;
    ef6 = null;
    hideBanner();
    banner.style.opacity = '1';
    glitchOverlay.style.display ='none';
    glitchOverlay.style.opacity ='1';
    stopSafe(audio.alarm);
    stopSafe(audio.radio);
    stopSafe(audio.music);
    setRain(false);
    clearWeatherOverride();
  }


  function isActive() {
    return ( state === 'active'||state === 'countdown');
  }

  function isSuppressingNormalSpawns() {
    return state !== 'idle';
  }
  function getState() {
    return state;
  }
  function getEF6Tornado() {
    return ef6;
  }
  function getCountdownRemaining() {
    return countdownRemaining;
  }
  function spawnManualTornado(tornadoClass) {
    return null;
  }


  function triggerEF6() {
    return {
      ok: false,
      message:
        'EF6 events are server-authoritative.',
    };
  }


  return {
    tryHandleCode,
    triggerEF6,
    update,
    spawnManualTornado,
    isActive,
    isSuppressingNormalSpawns,
    applyWeatherOverride,
    clearWeatherOverride,
    renderMinimapError,
    getState,
    getEF6Tornado,
    getCountdownRemaining,
    EF6_CLASS: buildEF6Class(5),
  };
}
