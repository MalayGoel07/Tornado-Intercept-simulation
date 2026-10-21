import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
  name: 'Developer Interceptor',
  devOnly: true,
  cost: 0,
  speed: 75,
  acceleration: 50,
  coast: 10,        // explicit, because weight below no longer feeds the coast fallback
  maxHealth: 200,
  weight: 15,       // twice the TIV's mass, with matching plated armor
  resistance: 400,  // twice the TIV's tornado resistance
  turn: 2.5,
  radarRange: 2500,
  probeCapacity: 5,
  color: 0xff2ea6,
  fuelCapacity: 10000,
  fuelConsumption: 1,
  fuelPricePerUnit: 1,
  refuelSpeedMultiplier: 1,
};

// =====================================================================================
const DIV_PAD_REACH = 0.15;   // body-local y of the ground once the body has lowered (matches DEV_DEPLOY_LOWER_DISTANCE)
const DIV_SPADE_LEN = 0.5;
const DIV_WHEEL_R = 0.68, DIV_WHEEL_W = 0.5, DIV_WHEEL_X = 1.38;
const DIV_AXLES = [-2.9, 1.5, 3.35];
const DIV_WY = 0.68, DIV_ARCH_R = 0.82, DIV_BELLY = 0.5;

const _dE = new THREE.Euler(), _dQ = new THREE.Quaternion(), _dOne = new THREE.Vector3(1, 1, 1), _dUp = new THREE.Vector3(0, 1, 0);
const _divQId = new THREE.Quaternion();
const _divColA = new THREE.Color(), _divColB = new THREE.Color();
const _divRigs = [];
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- tiny batching kit (no TIV2 dependency)
function divMat4(p, r) {
  _dE.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0);
  _dQ.setFromEuler(_dE);
  return new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), _dQ, _dOne);
}
function divProfile(shape, width, bevel = 0.05) {
  const depth = Math.max(width - bevel * 2, 0.01);
  const g = new THREE.ExtrudeGeometry(shape, { depth, steps: 1, curveSegments: 12, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
  g.rotateY(-Math.PI / 2);
  g.translate(depth / 2, 0, 0);
  return g;
}
function divKit(parent) {
  const buckets = new Map();
  const K = {};
  K.geo = (geo, mat, p = [0, 0, 0], r = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(divMat4(p, r));
    for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  };
  K.box = (w, h, d, mat, p, r) => K.geo(new THREE.BoxGeometry(w, h, d), mat, p, r);
  K.rbox = (w, h, d, mat, p, r, rad = 0.03) => K.geo(new RoundedBoxGeometry(w, h, d, 2, Math.max(0.004, Math.min(rad, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002))), mat, p, r);
  K.cyl = (rt, rb, h, seg, mat, p, r) => K.geo(new THREE.CylinderGeometry(rt, rb, h, seg), mat, p, r);
  K.sph = (rad, mat, p) => K.geo(new THREE.SphereGeometry(rad, 12, 8), mat, p);
  K.profile = (shape, width, bevel, mat, p, r) => K.geo(divProfile(shape, width, bevel), mat, p, r);
  K.bar = (a, b, rad, mat, seg = 6) => {
    const d = b.clone().sub(a), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_dUp, d.normalize());
    const g = new THREE.CylinderGeometry(rad, rad, len, seg).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, _dOne));
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  };
  K.bolt = (p, dir, mat) => {
    const q = new THREE.Quaternion().setFromUnitVectors(_dUp, dir.clone().normalize());
    const g = new THREE.CylinderGeometry(0.02, 0.02, 0.025, 6).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, _dOne));
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  };
  K.flush = () => {
    for (const [mat, list] of buckets) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = true;
      parent.add(m);
    }
    buckets.clear();
  };
  return K;
}

// ---------------------------------------------------------------- canvas textures
function divCanvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function divDecalMaterial(l1, l2 = '', bg = '#0b0d10', fg = '#ffffff', accent = '#ff2ea6') {
  const tex = divCanvasTex(512, 128, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 12, 1); }
    g.strokeStyle = accent; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${l2 ? 58 : 76}px Arial, sans-serif`;
    g.fillText(l1, w / 2, l2 ? h * 0.38 : h / 2);
    if (l2) { g.fillStyle = accent; g.font = '700 28px Arial, sans-serif'; g.fillText(l2, w / 2, h * 0.78); }
  });
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.2 });
}
function divHazardMaterial() {
  const tex = divCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#e0b62d'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#14161a';
    for (let i = -h; i < w + h; i += 48) { g.beginPath(); g.moveTo(i, h); g.lineTo(i + 24, h); g.lineTo(i + 24 + h, 0); g.lineTo(i + h, 0); g.closePath(); g.fill(); }
    for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 6, 1 + Math.random() * 2); }
  }, true);
  tex.repeat.set(3, 1);
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.15 });
}
function divPanelMaterial() {
  const tex = divCanvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#2b3035'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.07})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 18, 1 + Math.random() * 2); }
    g.strokeStyle = 'rgba(0,0,0,0.65)'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
    g.strokeStyle = 'rgba(200,210,220,0.22)'; g.lineWidth = 2; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = 'rgba(190,200,210,0.55)';
    for (const [x, y] of [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14], [w / 2, 14], [w / 2, h - 14]]) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(160,170,180,0.35)'; g.fillRect(Math.random() * w, Math.random() * h, 8 + Math.random() * 30, 1); }
  });
  return new THREE.MeshStandardMaterial({ map: tex, metalness: 0.55, roughness: 0.45 });
}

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
function divMaterials() {
  if (_divMats) return _divMats;
  const grain = divCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 90 + Math.random() * 90 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
  }, true);
  grain.repeat.set(3, 3);
  const steel = (color, metal, rough, tint, bump = true) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: 0.25, clearcoatRoughness: 0.4 });
    if (bump) { m.bumpMap = grain; m.bumpScale = 0.4; }
    if (tint) m.userData.devTint = true;
    return m;
  };
  const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
  const glow = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.3 });
  glow.userData.devTint = true; glow.userData.devGlow = true;
  const lamp = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 1.6, roughness: 0.3 });
  lamp.userData.divLamp = true;
  _divMats = {
    hull: steel(0x2d3338, 0.6, 0.38, false),
    plate: steel(0x2a2f33, 0.65, 0.42, false),
    plateDark: steel(0x181b1e, 0.7, 0.4, false),
    accent: steel(0xffffff, 0.45, 0.35, true),
    glow, lamp,
    panel: divPanelMaterial(),
    badge: divBadgeMaterial(),
    hazard: divHazardMaterial(),
    decalDiv: divDecalMaterial('DIV-01', 'DEVELOPER INTERCEPTOR'),
    decalWarn: divDecalMaterial('DANGER', 'ARMOURED VEHICLE', '#a8231f', '#ffffff', '#ffd54a'),
    yellow: std(0xe0b62d, 0.2, 0.5),
    red: std(0xa8231f, 0.3, 0.5),
    steel: std(0x9aa1a6, 0.85, 0.32),
    darkSteel: std(0x3a4045, 0.8, 0.4),
    chrome: std(0xd5d8da, 0.95, 0.16),
    rubber: std(0x08090a, 0, 0.95),
    glass: new THREE.MeshStandardMaterial({ color: 0x0e2230, metalness: 0.4, roughness: 0.08, transparent: true, opacity: 0.82 }),
    head: new THREE.MeshStandardMaterial({ color: 0xfff2c9, emissive: 0xffe9a0, emissiveIntensity: 1.1 }),
    tail: new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.4 }),
    beacon: new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff0000, emissiveIntensity: 2.2 }),
    tire: std(0x0b0c0d, 0, 0.95),
    tread: std(0x1a1c1e, 0, 1),
    rim: std(0x9aa1a6, 0.9, 0.3, { side: THREE.DoubleSide }),
    disc: std(0x555b60, 0.9, 0.4)
  };
  return _divMats;
}

// ---------------------------------------------------------------- hull silhouettes
function divHullShape() {
  const WY = DIV_WY, AR = DIV_ARCH_R, BE = DIV_BELLY;
  const dy = BE - WY, dz = Math.sqrt(AR * AR - dy * dy);
  const aR = Math.atan2(dy, dz), aL = Math.PI - aR;
  const sh = new THREE.Shape();
  sh.moveTo(4.55, BE + 0.12);
  sh.lineTo(4.4, BE);
  for (let i = DIV_AXLES.length - 1; i >= 0; i--) {
    const zc = DIV_AXLES[i];
    sh.lineTo(zc + dz, BE);
    sh.absarc(zc, WY, AR, aR, aL, false);
  }
  sh.lineTo(-4.3, BE);
  sh.lineTo(-4.62, BE + 0.25);
  sh.lineTo(-4.62, 1.0);
  sh.lineTo(-4.28, 1.4);
  sh.lineTo(-3.1, 1.62);
  sh.lineTo(-2.3, 1.7);
  sh.lineTo(4.55, 1.7);
  sh.closePath();
  return sh;
}
function divUpperShape() {
  const sh = new THREE.Shape();
  sh.moveTo(-2.3, 1.68); sh.lineTo(-1.3, 2.6); sh.lineTo(4.5, 2.6); sh.lineTo(4.5, 1.68);
  sh.closePath();
  return sh;
}
function divFenderShape(zc) {
  const Ro = DIV_ARCH_R + 0.17, Ri = DIV_ARCH_R + 0.01;
  const sh = new THREE.Shape();
  sh.moveTo(zc + Ro, DIV_WY);
  sh.absarc(zc, DIV_WY, Ro, 0, Math.PI, false);
  sh.lineTo(zc - Ri, DIV_WY);
  sh.absarc(zc, DIV_WY, Ri, Math.PI, 0, true);
  sh.closePath();
  return sh;
}
const divHoodY = (z) => (z < -3.1 ? 1.4 + (z + 4.28) * 0.1864 : 1.62 + (z + 3.1) * 0.1);

// ---------------------------------------------------------------- wheels (own geometry, same userData contract as addWheel)
const _divWheelGeo = new Map();
function divWheelGeometries(r, w) {
  const key = r.toFixed(3) + '_' + w.toFixed(3);
  let d = _divWheelGeo.get(key);
  if (d) return d;
  const PI = Math.PI;
  const prof = [[0.58, -0.45], [0.7, -0.5], [0.9, -0.48], [0.985, -0.38], [1, -0.2], [1, 0.2], [0.985, 0.38], [0.9, 0.48], [0.7, 0.5], [0.58, 0.45]]
    .map(([a, b]) => new THREE.Vector2(r * a, w * b));
  const tire = new THREE.LatheGeometry(prof, 40);
  tire.rotateZ(PI / 2);
  const lugs = [], N = 28;
  for (let i = 0; i < N; i++) {
    const g = new THREE.BoxGeometry(w * 0.86, r * 0.08, r * 0.15);
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(i / N * PI * 2).multiply(new THREE.Matrix4().makeTranslation(0, r * 0.995, 0)));
    lugs.push(g);
  }
  const tread = mergeGeometries(lugs);
  lugs.forEach((g) => g.dispose());
  const parts = [];
  const barrel = new THREE.CylinderGeometry(r * 0.6, r * 0.6, w * 0.74, 32, 1, true);
  barrel.rotateZ(PI / 2);
  parts.push(barrel);
  for (const sx of [-1, 1]) {
    const ring = new THREE.TorusGeometry(r * 0.585, r * 0.035, 8, 32);
    ring.rotateY(PI / 2); ring.translate(sx * w * 0.37, 0, 0);
    parts.push(ring);
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * PI * 2;
      const b = new THREE.CylinderGeometry(r * 0.022, r * 0.022, r * 0.03, 6);
      b.rotateZ(PI / 2);
      b.translate(sx * (w * 0.37 + r * 0.03), Math.cos(a) * r * 0.585, Math.sin(a) * r * 0.585);
      parts.push(b);
    }
    for (let k = 0; k < 8; k++) {
      const sp = new THREE.BoxGeometry(w * 0.08, r * 0.44, r * 0.075);
      sp.translate(0, r * 0.38, 0);
      sp.rotateX(k / 8 * PI * 2);
      sp.translate(sx * w * 0.2, 0, 0);
      parts.push(sp);
    }
  }
  const hub = new THREE.CylinderGeometry(r * 0.17, r * 0.17, w * 0.78, 16);
  hub.rotateZ(PI / 2);
  parts.push(hub);
  const rim = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  const disc = new THREE.CylinderGeometry(r * 0.5, r * 0.5, w * 0.08, 32);
  disc.rotateZ(PI / 2);
  d = { tire, tread, rim, disc };
  _divWheelGeo.set(key, d);
  return d;
}
function addDivWheel(group, x, y, z, r, w, scale) {
  const D = divMaterials();
  const steer = new THREE.Group();
  steer.position.set(x, y, z);
  const spin = new THREE.Group();
  steer.add(spin);
  const g = divWheelGeometries(r, w);
  for (const [geo, mat] of [[g.tire, D.tire], [g.tread, D.tread], [g.rim, D.rim], [g.disc, D.disc]]) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    spin.add(m);
  }
  Object.assign(steer.userData, {
    suspensionBaseY: y, suspensionRadius: r, spin, spinRadius: r * scale,
    isFront: z < 0, isVehicleWheel: true
  });
  group.add(steer);
  return steer;
}

// ---------------------------------------------------------------- body + armour + deploy rig
function buildDivBody(group, addRotatingBeacon, ground) {
  const PI = Math.PI;
  const D = divMaterials();
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'devBody';
  bodyGroup.position.y = ground;      // body-local y = 0 is the road surface; main.js lowers this group on deploy
  group.add(bodyGroup);
  const root = new THREE.Group();
  root.name = 'devHeavyArmor';
  bodyGroup.add(root);
  const K = divKit(root);

  const rig = {
    skirts: [], outriggers: [], shutters: [], rollers: [], plow: null, spades: [],
    mast: null, radar: null, glowMats: [], lampMats: [], spin: 0, blink: 0, t: 0, mastT: 0
  };
  const mount = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const mesh = (parent, geo, mat, pos, rot) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(m);
    return m;
  };
  const panel = (w, h, d, p, r) => mesh(root, new THREE.BoxGeometry(w, h, d), D.panel, p, r);

  // ---------- main hull (faceted, chamfered) ----------
  K.profile(divHullShape(), 3.0, 0.06, D.hull);
  K.profile(divUpperShape(), 2.5, 0.06, D.hull);

  for (const s of [-1, 1]) {
    // fender armour over every wheel + crease neon
    for (const zc of DIV_AXLES) {
      K.profile(divFenderShape(zc), 0.24, 0.03, D.accent, [s * 1.62, 0, 0]);
      for (let k = 0; k < 7; k++) {
        const a = PI * (0.08 + 0.84 * k / 6), rr = DIV_ARCH_R + 0.09;
        K.bolt([s * 1.745, DIV_WY + Math.sin(a) * rr, zc + Math.cos(a) * rr], V3(s, 0, 0), D.steel);
      }
    }
    K.bar(V3(s * 1.52, 1.72, -3.1), V3(s * 1.52, 1.72, 4.3), 0.035, D.glow);
    K.bar(V3(s * 0.95, 0.47, -4.0), V3(s * 0.95, 0.47, 4.0), 0.045, D.glow);

    // exhaust stacks behind the cab
    K.bar(V3(s * 1.36, 1.72, 0.55), V3(s * 1.36, 2.85, 0.55), 0.07, D.darkSteel, 10);
    K.cyl(0.09, 0.09, 0.1, 10, D.chrome, [s * 1.36, 2.9, 0.55]);
    for (const y of [1.95, 2.45]) K.cyl(0.095, 0.095, 0.06, 10, D.plateDark, [s * 1.36, y, 0.55]);

    // upper-side applique plates (textured, bolted)
    const px = s * 1.28;
    panel(0.06, 0.84, 1.2, [px, 2.15, 1.125]);
    panel(0.06, 0.84, 1.2, [px, 2.15, 2.375]);
    panel(0.06, 0.84, 1.4, [px, 2.15, 3.75]);
    panel(0.06, 0.2, 2.6, [px, 1.82, -0.85]);
    panel(0.06, 0.12, 1.75, [px, 2.54, -0.425]);
    panel(0.06, 0.58, 0.15, [px, 2.2, -0.375]);
    panel(0.06, 0.58, 0.15, [px, 2.2, -1.225]);
    panel(0.06, 0.6, 2.7, [s * 1.53, 1.35, -0.7]);
    for (const z of [0.7, 1.15, 1.55, 1.95, 2.35, 2.8, 3.2, 3.6, 4.0, 4.35]) for (const y of [1.8, 2.5]) K.bolt([s * 1.315, y, z], V3(s, 0, 0), D.steel);
    for (const z of [-1.8, -1.2, -0.6, 0, 0.45]) K.bolt([s * 1.565, 1.12, z - 0.0], V3(s, 0, 0), D.steel);
    mesh(root, new THREE.PlaneGeometry(1.0, 0.25), D.decalDiv, [s * 1.312, 2.15, 2.375], [0, s * PI / 2, 0]);
    mesh(root, new THREE.PlaneGeometry(0.7, 0.18), D.decalWarn, [s * 1.312, 2.25, 3.75], [0, s * PI / 2, 0]);

    // side glass + frames + door handles
    for (const zm of [-0.8, 0.05]) {
      K.box(0.03, 0.54, 0.7, D.glass, [s * 1.262, 2.2, zm]);
      K.rbox(0.05, 0.05, 0.74, D.plateDark, [s * 1.275, 2.48, zm], null, 0.01);
      K.rbox(0.05, 0.05, 0.74, D.plateDark, [s * 1.275, 1.92, zm], null, 0.01);
      K.rbox(0.04, 0.05, 0.22, D.chrome, [s * 1.32, 2.0, zm + 0.22], null, 0.015);
    }
    // wing mirrors
    K.bar(V3(s * 1.3, 2.25, -1.2), V3(s * 1.7, 2.3, -1.3), 0.025, D.plateDark);
    K.rbox(0.12, 0.4, 0.2, D.plateDark, [s * 1.74, 2.3, -1.3], null, 0.04);
    K.box(0.02, 0.32, 0.16, D.chrome, [s * 1.74, 2.3, -1.2]);

    // nose lamps
    K.rbox(0.55, 0.2, 0.08, D.plateDark, [s * 1.0, 0.88, -4.66], null, 0.03);
    K.rbox(0.46, 0.13, 0.04, D.head, [s * 1.0, 0.88, -4.7], null, 0.02);
    K.cyl(0.09, 0.09, 0.05, 12, D.head, [s * 1.3, 1.18, -4.45], [PI / 2, 0, 0]);
    // hood louvres
    for (let i = 0; i < 5; i++) { const z = -3.5 + i * 0.18; K.box(0.7, 0.025, 0.1, D.plateDark, [s * 0.5, divHoodY(z) + 0.015, z]); }
    // tow hooks (red)
    K.box(0.08, 0.12, 0.2, D.red, [s * 0.9, 0.62, -5.05]);
    // tail lamps
    K.rbox(0.2, 0.62, 0.08, D.plateDark, [s * 1.2, 1.25, 4.6], null, 0.03);
    K.rbox(0.14, 0.52, 0.05, D.tail, [s * 1.2, 1.25, 4.64], null, 0.02);
    // rear ladder rails
    K.bar(V3(1.0 + s * 0.22, 0.95, 4.64), V3(1.0 + s * 0.22, 2.62, 4.64), 0.024, D.yellow);
    // tow rings
    K.geo(new THREE.TorusGeometry(0.1, 0.025, 6, 14), D.steel, [s * 0.9, 0.7, 4.82]);
    // roof deck rail posts
    for (const z of [2.6, 3.2, 3.8, 4.35]) K.bar(V3(s * 1.05, 2.6, z), V3(s * 1.05, 3.12, z), 0.022, D.yellow);
    K.bar(V3(s * 1.05, 3.12, 2.6), V3(s * 1.05, 3.12, 4.35), 0.02, D.yellow);
    K.bar(V3(s * 1.05, 2.86, 2.6), V3(s * 1.05, 2.86, 4.35), 0.016, D.yellow);
  }
  for (const y of [1.0, 1.9]) K.bar(V3(0.78, y, 4.64), V3(1.22, y, 4.64), 0.015, D.yellow);
  for (let y = 1.2; y < 2.6; y += 0.32) K.bar(V3(0.78, y, 4.64), V3(1.22, y, 4.64), 0.015, D.yellow);
  for (const z of [2.6, 4.35]) K.bar(V3(-1.05, 3.12, z), V3(1.05, 3.12, z), 0.02, D.yellow);

  // ---------- nose, plough, grille ----------
  K.rbox(1.3, 0.32, 0.06, D.plateDark, [0, 0.88, -4.65], null, 0.02);
  for (let i = 0; i < 5; i++) K.box(1.2, 0.03, 0.04, D.chrome, [0, 0.76 + i * 0.07, -4.69]);
  K.rbox(1.6, 0.07, 0.1, D.head, [0, 1.5, -4.0], null, 0.02);
  K.bar(V3(-1.35, 1.6, -1.95), V3(-1.35, 2.75, -1.95), 0.07, D.darkSteel, 10);
  K.cyl(0.11, 0.09, 0.14, 12, D.rubber, [-1.35, 2.82, -1.95]);
  {
    const wedge = new THREE.Shape();
    wedge.moveTo(-4.95, 0.5); wedge.lineTo(-4.95, 0.78); wedge.lineTo(-4.75, 0.86); wedge.lineTo(-4.55, 0.86); wedge.lineTo(-4.55, 0.5);
    wedge.closePath();
    K.profile(wedge, 2.9, 0.04, D.plateDark);
    K.bar(V3(-1.3, 0.9, -4.8), V3(1.3, 0.9, -4.8), 0.035, D.glow);
    mesh(root, new THREE.BoxGeometry(2.6, 0.2, 0.012), D.hazard, [0, 0.64, -4.956]);
  }
  K.rbox(1.6, 0.05, 2.4, D.plateDark, [0, 0.47, -3.9], null, 0.01);   // skid plate
  K.rbox(1.6, 0.05, 2.0, D.plateDark, [0, 0.47, 0.1], null, 0.01);

  // ---------- rear: armoured door, bumper, hitch ----------
  K.rbox(2.3, 1.75, 0.06, D.plate, [0, 1.65, 4.57], null, 0.03);
  K.box(0.03, 1.75, 0.02, D.plateDark, [0, 1.65, 4.6]);
  K.rbox(0.05, 0.3, 0.05, D.chrome, [-0.12, 1.5, 4.63], null, 0.015);
  K.rbox(0.05, 0.3, 0.05, D.chrome, [0.12, 1.5, 4.63], null, 0.015);
  for (const x of [-1.05, -0.5, 0.5, 1.05]) for (const y of [0.9, 1.65, 2.4]) K.bolt([x, y, 4.61], V3(0, 0, 1), D.steel);
  for (const x of [-1.1, 1.1]) K.cyl(0.05, 0.05, 0.3, 8, D.darkSteel, [x, 1.0, 4.6]);
  K.rbox(2.9, 0.3, 0.28, D.plateDark, [0, 0.7, 4.65], null, 0.05);
  K.box(0.24, 0.24, 0.4, D.darkSteel, [0, 0.66, 4.95]);
  mesh(root, new THREE.BoxGeometry(2.6, 0.12, 0.012), D.hazard, [0, 0.7, 4.795]);
  mesh(root, new THREE.PlaneGeometry(0.9, 0.22), D.badge, [0, 1.0, 4.61]);
  mesh(root, new THREE.PlaneGeometry(1.0, 0.25), D.decalWarn, [0, 2.2, 4.61]);

  // ---------- underbody ----------
  for (const z of DIV_AXLES) {
    K.cyl(0.09, 0.09, 2.5, 10, D.darkSteel, [0, DIV_WY, z], [0, 0, PI / 2]);
    K.sph(0.25, D.darkSteel, [0, DIV_WY, z]);
    for (const s of [-1, 1]) K.box(0.1, 0.05, 0.9, D.darkSteel, [s * 0.7, DIV_WY + 0.22, z]);
  }
  K.cyl(0.06, 0.06, 6.4, 8, D.darkSteel, [0, DIV_WY + 0.05, 0.2], [PI / 2, 0, 0]);

  // ---------- windshield: glass + frame on the slope ----------
  const ang = Math.atan2(0.92, 1.0);
  const sdir = V3(0, 0.676, 0.735), snrm = V3(0, 0.735, -0.677), smid = V3(0, 2.14, -1.8);
  const sl = (u, x = 0, t = 0) => [x, smid.y + sdir.y * u + snrm.y * t, smid.z + sdir.z * u + snrm.z * t];
  const slr = [-ang, 0, 0];
  K.box(2.1, 0.04, 1.1, D.glass, sl(0, 0, 0.02), slr);
  K.rbox(2.3, 0.07, 0.1, D.plateDark, sl(0.6, 0, 0.035), slr, 0.02);
  K.rbox(2.3, 0.07, 0.1, D.plateDark, sl(-0.62, 0, 0.035), slr, 0.02);
  for (const x of [-1.1, 1.1]) K.rbox(0.1, 0.07, 1.3, D.plateDark, sl(0, x, 0.035), slr, 0.02);
  K.bar(V3(-0.5, 1.8, -2.35), V3(-0.4, 2.0, -2.25), 0.03, D.chrome);

  // ---------- roof: turret ring, antennas, deck equipment ----------
  const tz = 1.2;
  K.cyl(0.98, 1.02, 0.14, 8, D.plate, [0, 2.67, tz], [0, PI / 8, 0]);
  K.geo(new THREE.TorusGeometry(0.97, 0.028, 6, 32), D.glow, [0, 2.75, tz], [PI / 2, 0, 0]);
  // Keep the red warning antenna low and clear the eight decorative roof rods.
  K.bar(V3(0, 2.72, tz), V3(0, 3.05, tz), 0.025, D.steel);
  K.sph(0.06, D.beacon, [0, 3.08, tz]);
  K.rbox(1.0, 0.28, 0.8, D.plateDark, [-0.45, 2.74, 3.2], null, 0.04);
  K.cyl(0.3, 0.3, 0.04, 16, D.steel, [-0.45, 2.9, 3.2]);
  K.box(0.6, 0.02, 0.03, D.darkSteel, [-0.45, 2.93, 3.2]);
  K.box(0.03, 0.02, 0.6, D.darkSteel, [-0.45, 2.93, 3.2]);
  K.cyl(0.32, 0.34, 0.06, 20, D.plate, [0.5, 2.63, 3.3]);
  K.rbox(0.3, 0.04, 0.05, D.chrome, [0.5, 2.68, 3.3], null, 0.015);
  K.rbox(1.5, 0.1, 0.14, D.plateDark, [0, 2.67, 4.4], null, 0.03);
  K.rbox(1.38, 0.05, 0.04, D.head, [0, 2.67, 4.48], null, 0.015);
  K.bar(V3(-1.1, 2.6, 0.5), V3(-1.1, 4.4, 0.5), 0.012, D.plateDark, 5);
  K.bar(V3(1.12, 2.6, 0.2), V3(1.12, 3.9, 0.2), 0.012, D.plateDark, 5);
  K.cyl(0.055, 0.07, 0.07, 8, D.plateDark, [-1.1, 2.64, 0.5]);
  K.cyl(0.055, 0.07, 0.07, 8, D.plateDark, [1.12, 2.64, 0.2]);
  K.cyl(0.1, 0.12, 0.05, 12, D.plateDark, [0.85, 2.63, 0.05]);
  K.sph(0.1, D.steel, [0.85, 2.66, 0.05]);
  for (const x of [-0.4, 0.4]) {
    K.rbox(0.18, 0.06, 0.14, D.plateDark, [x, 2.63, 0.1], null, 0.02);
    K.geo(new THREE.SphereGeometry(0.06, 10, 8), D.lamp, [x, 2.69, 0.1]);
  }
  addRotatingBeacon(root, -1.1, 2.6, 2.35);
  addRotatingBeacon(root, 1.1, 2.6, 2.35, PI / 2);

  K.flush();

  // =====================================================================
  //  DEPLOYABLE ARMOUR RIG (animated by deployDivRig)
  // =====================================================================

  // ---- hinged side skirts ----
  for (const s of [-1, 1]) {
    const pivot = mount(root, s * 1.58, 1.05, -0.7);
    const P = divKit(pivot);
    const SL = 2.6, SH = 0.62;
    P.rbox(0.07, SH, SL, D.plate, [0, -SH / 2 - 0.02, 0], null, 0.02);
    for (const z of [-1.0, -0.5, 0, 0.5, 1.0]) P.box(0.11, SH - 0.2, 0.05, D.plateDark, [s * 0.05, -SH / 2 - 0.05, z]);
    for (const z of [-1.2, -0.6, 0, 0.6, 1.2]) for (const y of [-0.12, -0.5]) P.bolt([s * 0.036, y, z], V3(s, 0, 0), D.steel);
    P.cyl(0.05, 0.05, SL + 0.1, 10, D.darkSteel, [0, 0, 0], [PI / 2, 0, 0]);
    for (const z of [-1.2, 0, 1.2]) P.rbox(0.12, 0.1, 0.16, D.plateDark, [s * 0.02, 0.02, z], null, 0.02);
    P.flush();
    mesh(pivot, new THREE.BoxGeometry(0.078, 0.12, SL), D.hazard, [0, -SH + 0.04, 0]);
    mesh(pivot, new THREE.PlaneGeometry(1.0, 0.25), D.decalDiv, [s * 0.037, -0.32, -0.4], [0, s * PI / 2, 0]);
    mesh(pivot, new THREE.PlaneGeometry(0.55, 0.14), D.decalWarn, [s * 0.037, -0.3, 0.8], [0, s * PI / 2, 0]);
    rig.skirts.push({ pivot, s });
  }

  // ---- hydraulic outriggers ----
  for (const s of [-1, 1]) for (const z of [-4.15, 4.56]) {
    const hx = s * 1.55;
    const S = divKit(root);
    S.rbox(0.38, 0.3, 0.4, D.plateDark, [hx, 1.0, z], null, 0.04);
    S.rbox(0.3, 0.14, 0.26, D.plate, [hx - s * 0.26, 1.0, z], null, 0.03);
    S.cyl(0.11, 0.11, 0.5, 12, D.darkSteel, [hx, 0.65, z]);
    S.cyl(0.135, 0.135, 0.05, 12, D.chrome, [hx, 0.4, z]);
    S.cyl(0.04, 0.04, 0.06, 8, D.lamp, [hx, 1.18, z]);
    S.flush();
    const leg = mount(root, hx, DIV_PAD_REACH, z);
    const L = divKit(leg);
    L.cyl(0.07, 0.07, 0.55, 10, D.chrome, [0, 0.325, 0]);
    L.cyl(0.24, 0.27, 0.05, 20, D.plateDark, [0, 0.025, 0]);
    L.cyl(0.11, 0.11, 0.05, 12, D.steel, [0, 0.075, 0]);
    L.sph(0.09, D.steel, [0, 0.12, 0]);
    L.flush();
    mesh(leg, new THREE.CylinderGeometry(0.275, 0.275, 0.03, 24), D.hazard, [0, 0.03, 0]);
    rig.outriggers.push({ leg, s });
  }

  // ---- roller shutters over the side windows ----
  for (const s of [-1, 1]) for (const zm of [-0.8, 0.05]) {
    const w = 0.66, Ls = 0.6, tx = s * 1.34, ty = 2.5;
    const T0 = divKit(root);
    T0.cyl(0.055, 0.055, w + 0.12, 10, D.plateDark, [tx, ty + 0.04, zm], [PI / 2, 0, 0]);
    T0.bar(V3(tx, ty, zm + w / 2), V3(tx, ty - Ls, zm + w / 2), 0.02, D.darkSteel);
    T0.bar(V3(tx, ty, zm - w / 2), V3(tx, ty - Ls, zm - w / 2), 0.02, D.darkSteel);
    T0.flush();
    const gr = mount(root, tx, ty, zm);
    const roll = new THREE.Group();
    gr.add(roll);
    const R0 = divKit(roll);
    const n = 10, sh = Ls / n;
    for (let i = 0; i < n; i++) R0.rbox(0.05, sh * 0.9, w, D.plate, [0, -(i + 0.5) * sh, 0], null, 0.012);
    R0.flush();
    const foot = new THREE.Group();
    gr.add(foot);
    const F = divKit(foot);
    F.rbox(0.09, 0.07, w + 0.08, D.plateDark, [0, 0, 0], null, 0.02);
    F.flush();
    mesh(foot, new THREE.BoxGeometry(0.1, 0.04, w * 0.8), D.hazard, [0, 0, 0]);
    rig.rollers.push({ roll, foot, Ls, delay: rig.rollers.length * 0.04 });
  }

  // ---- windshield shutter with vision slit ----
  {
    const LIFT = 0.2, W = 2.2;
    const pTop = V3(0, 2.6, -1.3).addScaledVector(snrm, LIFT);
    const pBot = V3(0, 1.68, -2.3).addScaledVector(snrm, LIFT);
    const dv = pBot.clone().sub(pTop), len = dv.length(), dn = dv.clone().normalize();
    const pivot = mount(root, pTop.x, pTop.y, pTop.z);
    const plate = new THREE.Group();
    const qDeploy = new THREE.Quaternion().setFromUnitVectors(V3(0, 0, 1), dn);
    const qPlateStowed = qDeploy.clone().invert();
    // Counter-rotate the plate locally so it stays flat when stowed while the
    // hinge itself can swing in the reversed direction during deployment.
    plate.quaternion.copy(qPlateStowed);
    pivot.add(plate);
    const SK = divKit(plate);
    const gap = 0.14, split = len * 0.46, rest = len - split - gap;
    SK.rbox(W, 0.06, split, D.plate, [0, 0, split / 2], null, 0.02);
    SK.rbox(W, 0.06, rest, D.plate, [0, 0, split + gap + rest / 2], null, 0.02);
    SK.box(W + 0.04, 0.09, 0.04, D.plateDark, [0, 0.005, split - 0.02]);
    SK.box(W + 0.04, 0.09, 0.04, D.plateDark, [0, 0.005, split + gap + 0.02]);
    for (const x of [-W * 0.33, 0, W * 0.33]) {
      SK.box(0.05, 0.05, split, D.plateDark, [x, 0.05, split / 2]);
      SK.box(0.05, 0.05, rest, D.plateDark, [x, 0.05, split + gap + rest / 2]);
    }
    SK.box(W + 0.04, 0.09, 0.06, D.plateDark, [0, 0.01, len - 0.03]);
    for (let i = 0; i < 6; i++) for (const zz of [0.08, split - 0.08, split + gap + 0.08, len - 0.12]) SK.bolt([-W / 2 + 0.1 + (W - 0.2) * i / 5, 0.03, zz], _dUp, D.steel);
    SK.rbox(0.28, 0.05, 0.05, D.chrome, [0, 0.07, 0.22], null, 0.015);
    SK.flush();
    mesh(plate, new THREE.BoxGeometry(W * 0.92, 0.012, 0.12), D.hazard, [0, 0.036, len - 0.14]);
    const qDeployedHinge = qDeploy.clone().multiply(qDeploy);
    rig.shutters.push({ pivot, qStowedHinge: qDeploy, qDeployedHinge });
    const HS = divKit(root);
    HS.cyl(0.04, 0.04, W + 0.08, 10, D.darkSteel, [pTop.x, pTop.y, pTop.z], [0, 0, PI / 2]);
    for (const x of [-0.95, 0.95]) for (const z of [-1.2, -0.2]) HS.box(0.08, 0.12, 0.08, D.plateDark, [x, 2.66, z]);   // roof standoffs for the folded shutter
    HS.flush();
  }

  // ---- lower ram skirt ----
  {
    const plowSk = mount(root, 0, 0, -4.88);
    const PK = divKit(plowSk);
    PK.rbox(2.5, 0.34, 0.05, D.plateDark, [0, 0.33, 0], null, 0.015);
    for (let i = 0; i < 6; i++) PK.box(0.06, 0.3, 0.04, D.plate, [-1.0 + i * 0.4, 0.33, 0.03]);
    PK.flush();
    mesh(plowSk, new THREE.BoxGeometry(2.4, 0.1, 0.012), D.hazard, [0, 0.26, -0.03]);
    rig.plow = plowSk;
  }

  // ---- rear anchor spades ----
  for (const s of [-1, 1]) {
    const sx = s * 0.85;
    const SB = divKit(root);
    SB.rbox(0.3, 0.22, 0.3, D.plateDark, [sx, 0.75, 4.62], null, 0.03);
    SB.flush();
    const pv = mount(root, sx, 0.65, 4.78);
    const SP = divKit(pv);
    SP.cyl(0.05, 0.05, 0.62, 10, D.chrome, [0, 0, 0], [0, 0, PI / 2]);
    SP.rbox(0.56, DIV_SPADE_LEN, 0.06, D.plate, [0, -DIV_SPADE_LEN / 2, 0], null, 0.02);
    for (const x of [-0.18, 0, 0.18]) SP.box(0.06, DIV_SPADE_LEN * 0.9, 0.1, D.plateDark, [x, -DIV_SPADE_LEN / 2, 0.05]);
    for (const x of [-0.2, -0.07, 0.07, 0.2]) SP.geo(new THREE.ConeGeometry(0.05, 0.12, 4), D.darkSteel, [x, -DIV_SPADE_LEN - 0.03, 0], [PI, 0, 0]);
    SP.flush();
    rig.spades.push({ pivot: pv });
  }

  // ---- telescopic sensor mast with spinning radar ----
  {
    const mastRoot = mount(root, -0.5, 2.74, tz - 0.1);
    const M0 = divKit(mastRoot);
    M0.cyl(0.08, 0.09, 0.1, 12, D.plateDark, [0, 0.05, 0]);
    M0.cyl(0.055, 0.055, 0.6, 12, D.darkSteel, [0, 0.4, 0]);
    M0.flush();
    const t2 = mount(mastRoot, 0, 0.1, 0);
    const M2 = divKit(t2);
    M2.cyl(0.045, 0.045, 0.6, 12, D.steel, [0, 0.3, 0]);
    M2.flush();
    const t3 = mount(t2, 0, 0, 0);
    const M3 = divKit(t3);
    M3.cyl(0.033, 0.033, 0.6, 12, D.chrome, [0, 0.3, 0]);
    M3.flush();
    const head = mount(t3, 0, 0.6, 0);
    const MH = divKit(head);
    MH.cyl(0.06, 0.06, 0.08, 10, D.plateDark, [0, 0.04, 0]);
    MH.flush();
    const radar = mount(head, 0, 0.1, 0);
    const RD = divKit(radar);
    RD.rbox(0.9, 0.1, 0.08, D.plateDark, [0, 0, 0], null, 0.02);
    for (const x of [-0.5, 0.5]) RD.sph(0.06, D.steel, [x, 0, 0]);
    RD.cyl(0.03, 0.03, 0.1, 8, D.lamp, [0, 0.09, 0]);
    RD.flush();
    rig.mast = { t2, t3, head };
    rig.radar = radar;
    head.visible = false;
  }

  return { bodyGroup, rig };
}

// ---------------------------------------------------------------- deployment animation
export function deployDivRig(rig, progress) {
  if (!rig) return;
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  const sm = (a, b) => THREE.MathUtils.smoothstep(p, a, b);
  const lerp = THREE.MathUtils.lerp;
  rig.t = p;
  const shutT = sm(0.0, 0.4), skirtT = sm(0.1, 0.5), plowT = sm(0.3, 0.55);
  const spadeT = sm(0.35, 0.7), legT = sm(0.5, 0.9), mastT = sm(0.6, 0.95);

  for (const k of rig.skirts) k.pivot.rotation.z = lerp(-k.s * 1.52, k.s * 0.05, skirtT);
  for (const sh of rig.shutters) sh.pivot.quaternion.slerpQuaternions(sh.qStowedHinge, sh.qDeployedHinge, shutT);
  for (const r of rig.rollers) {
    const t = THREE.MathUtils.smoothstep(p, r.delay, 0.4 + r.delay);
    const sc = lerp(0.02, 1, t);
    r.roll.scale.y = sc;
    r.roll.visible = t > 0.01;
    r.foot.position.y = -r.Ls * sc;
  }
  if (rig.plow) rig.plow.position.y = (1 - plowT) * 0.35;
  for (const sp of rig.spades) sp.pivot.rotation.x = lerp(1.52, -0.3, spadeT);
  for (const o of rig.outriggers) o.leg.position.y = DIV_PAD_REACH + (1 - legT) * 0.3;
  if (rig.mast) {
    rig.mast.t2.position.y = 0.1 + 0.52 * mastT;
    rig.mast.t3.position.y = 0.52 * mastT;
    rig.mast.head.visible = mastT > 0.02;
    rig.mast.head.scale.setScalar(Math.max(0.01, mastT));
  }
  rig.mastT = mastT;
  for (const m of rig.glowMats) m.emissiveIntensity = lerp(1.2, 3.4, p);
  _divColA.setHex(0xff2020);
  _divColB.setHex(0x30ff60);
  _divColA.lerp(_divColB, p);
  for (const m of rig.lampMats) m.emissive.copy(_divColA);
}
export function deployDevArmor(armor, progress) {
  if (armor && armor.userData) deployDivRig(armor.userData.divRig, progress);
}

// Clone every material per instance so a DIV never shares state with another one. Tagged materials get the colour cycle.
function cloneAndRegisterMaterials(root, register) {
  const cache = new Map();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const wasArray = Array.isArray(obj.material);
    const cloned = (wasArray ? obj.material : [obj.material]).map((mat) => {
      let c = cache.get(mat);
      if (!c) {
        c = mat.clone();
        c.userData.devTint = !!mat.userData.devTint;
        c.userData.devGlow = !!mat.userData.devGlow;
        c.userData.divLamp = !!mat.userData.divLamp;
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
  for (const rig of _divRigs) {
    rig.blink += dt;
    if (rig.mastT > 0.02 && rig.radar) {
      rig.spin += dt * 5.5 * rig.mastT;
      rig.radar.rotation.y = rig.spin;
    }
    const busy = rig.t > 0.01 && rig.t < 0.99;
    const flash = busy ? (Math.sin(rig.blink * 14) > 0 ? 3.2 : 0.2) : 1.6;
    for (const m of rig.lampMats) m.emissiveIntensity = flash;
  }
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
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
  const tag = new THREE.Sprite(material);
  tag.position.set(0, 5.2, 0);
  tag.scale.set(2.8, 0.88, 1);
  tag.renderOrder = 1000;
  tag.name = 'devTag';
  group.add(tag);
}
let _localDevBuilt = false;
export function buildDevInterceptor(group, addRotatingBeacon, opts = {}) {
  const isLocal = !_localDevBuilt;
  _localDevBuilt = true;
  const buildOpts = addRotatingBeacon && typeof addRotatingBeacon === 'object' ? addRotatingBeacon : opts;
  const beaconAdder = typeof addRotatingBeacon === 'function' ? addRotatingBeacon : () => {};
  const ground = typeof buildOpts.ground === 'number' ? buildOpts.ground : 0.08;
  const GROUP_SCALE = 1.15;

  const { bodyGroup, rig } = buildDivBody(group, beaconAdder, ground);
  // Wheels stay on the vehicle group (they do not lower with the body), exactly like the TIV setup.
  for (const z of DIV_AXLES) for (const s of [-1, 1]) {
    addDivWheel(group, s * DIV_WHEEL_X, ground + DIV_WHEEL_R, z, DIV_WHEEL_R, DIV_WHEEL_W, GROUP_SCALE);
  }
  // main.js expects an "armor" object with .visible/.position; the real parts live on the body.
  const armor = new THREE.Group();
  armor.name = 'devDeploymentArmor';
  armor.userData.divRig = rig;
  group.add(armor);

  group.scale.set(GROUP_SCALE, GROUP_SCALE, GROUP_SCALE);
  group.userData.devDeploymentBody = bodyGroup;
  group.userData.devDeploymentArmor = armor;
  group.userData.divRig = rig;
  cloneAndRegisterMaterials(group, isLocal);
  group.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (m.userData.devGlow && !rig.glowMats.includes(m)) rig.glowMats.push(m);
      if (m.userData.divLamp && !rig.lampMats.includes(m)) rig.lampMats.push(m);
    }
  });
  if (isLocal) _divRigs.push(rig);
  deployDivRig(rig, 0);
  return group;
}

export function buildEF6Class(devTierIndex = 5) {
  const damageByTier = [100, 90, 40, 20, 60, 8];
  const nearbyDamageByTier = [ 50,  30, 15, 8, 22, 3];
  const coreDecelerationByTier = [45, 32, 20, 10, 26, 4];
  const repelByTier = [420, 340, 240, 170, 200, 680];
  damageByTier[devTierIndex] = 8;
  nearbyDamageByTier[devTierIndex] = 3;
  coreDecelerationByTier[devTierIndex] = 4;
  repelByTier[devTierIndex] = 680;
  return { name: 'EF6', displayName: 'High EF5', isDevEvent: true, chance: 0, size: 7.2, reward: 25000, repel: 260, repelByTier, damageByTier, nearbyDamageByTier, coreDecelerationByTier, coreRepel: 1400 };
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
          '⚠ HIGH EF5 TORNADO ACTIVE ⚠',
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
        'High EF5 events are server-authoritative.',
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
