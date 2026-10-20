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
//  DIV (Developer Interceptor Vehicle): armour + staged deployment rig
//
//  HOW TO USE
//  In DevEvent.js, delete everything from the line
//      // ---------------------------------------------------------------- DIV materials
//  down to (but NOT including)
//      export function buildEF6Class(
//  and paste this whole file in its place. Imports at the top of DevEvent.js stay as they are.
//
//  Then in main.js (see the notes after the code block in chat):
//      import { ..., deployDevArmor } from './DevEvent.js';
//      replace every   deployTIVArmor(devDeploymentArmor,   with   deployDevArmor(devDeploymentArmor,
// =====================================================================================

// Tunables (local-space metres, body group coordinates)
const DIV_PAD_REACH = 0.0;        // y where the outrigger pads touch the ground when fully deployed
const DIV_SHUTTER_LIFT = 0.22;    // how far the windshield / rear-glass shutters stand off the glass
const DIV_SPADE_LEN = 0.5;        // rear anchor spade blade length

const _divQId = new THREE.Quaternion();
const _divColA = new THREE.Color();
const _divColB = new THREE.Color();
const _divRigs = [];

// ---------------------------------------------------------------- canvas helpers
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
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 12, 1);
    }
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
    for (let i = -h; i < w + h; i += 48) {
      g.beginPath();
      g.moveTo(i, h); g.lineTo(i + 24, h); g.lineTo(i + 24 + h, 0); g.lineTo(i + h, 0);
      g.closePath(); g.fill();
    }
    for (let i = 0; i < 220; i++) {
      g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 6, 1 + Math.random() * 2);
    }
  }, true);
  tex.repeat.set(3, 1);
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.15 });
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
function divMaterials(M) {
  if (_divMats) return _divMats;
  const grain = M.armor.bumpMap || null;
  const steel = (color, metal, rough, tint) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: 0.25, clearcoatRoughness: 0.4 });
    if (grain) { m.bumpMap = grain; m.bumpScale = 0.5; m.userData.tile = 1.6; }
    if (tint) m.userData.devTint = true;
    return m;
  };
  const glow = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.3 });
  glow.userData.devTint = true; glow.userData.devGlow = true;
  const lamp = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 1.6, roughness: 0.3 });
  lamp.userData.divLamp = true;
  _divMats = {
    plate: steel(0x2a2f33, 0.65, 0.42, false),
    plateDark: steel(0x181b1e, 0.7, 0.4, false),
    accent: steel(0xffffff, 0.45, 0.35, true),
    glow,
    lamp,
    badge: divBadgeMaterial(),
    hazard: divHazardMaterial(),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe0b62d, metalness: 0.2, roughness: 0.5 }),
    decalDiv: divDecalMaterial('DIV-01', 'DEVELOPER INTERCEPTOR'),
    decalWarn: divDecalMaterial('DANGER', 'ARMOURED VEHICLE', '#a8231f', '#ffffff', '#ffd54a')
  };
  return _divMats;
}

// ---------------------------------------------------------------- DIV armor
function buildDivArmor(bodyGroup, addRotatingBeacon) {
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

  const rig = {
    skirts: [], outriggers: [], shutters: [], rollers: [], plow: null, spades: [],
    mast: null, radar: null, glowMats: [], lampMats: [], spin: 0, blink: 0, t: 0, mastT: 0
  };
  const mount = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const part = (parent) => { const pb = tivBatcher(parent); return { B: pb, T: tiv2Tools(pb, M) }; };
  const mesh = (parent, geo, mat, pos, rot) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(m);
    return m;
  };

  // ---- side plating (per side) ----
  for (const s of [-1, 1]) {
    const out = V(s, 0, 0);
    patch(3, -3.0, -1.72, 0.03, 0.97, 0.10, D.plate, out, s);
    for (const [z0, z1] of [[-1.7, -0.7], [-0.4, 0.62]]) {
      patch(3, z0, z1, 0.02, 0.27, 0.10, D.accent, out, s);
      patch(3, z0, z1, 0.87, 0.98, 0.10, D.accent, out, s);
      windowCage(z0, z1, s);
    }
    patch(3, -0.7, -0.4, 0.03, 0.97, 0.10, D.plate, out, s);
    patch(3, 0.62, 0.8, 0.03, 0.97, 0.10, D.plate, out, s);
    patch(3, 0.8, 2.45, 0.05, 0.95, 0.10, D.plate, out, s);
    patch(3, 2.55, 3.95, 0.05, 0.95, 0.10, D.plate, out, s);

    patch(1, -4.2, -3.7, 0.08, 0.92, 0.10, D.plate, out, s);
    patch(1, -3.6, -3.35, 0.08, 0.92, 0.10, D.plate, out, s);
    patch(1, -1.6, 0.65, 0.04, 0.96, 0.14, D.plate, out, s);
    patch(1, 3.45, 4.2, 0.08, 0.92, 0.10, D.plate, out, s);
    patch(3, -4.2, -3.7, 0.08, 0.92, 0.08, D.accent, out, s);
    patch(3, -3.6, -3.1, 0.08, 0.92, 0.08, D.accent, out, s);

    rivets(1, -1.5, 0.55, [0.12, 0.88], 8, 0.14, out, s);
    rivets(3, -2.9, -1.8, [0.12, 0.88], 5, 0.10, V(s, 0.35, 0), s);
    rivets(3, 0.9, 2.4, [0.12, 0.88], 7, 0.10, V(s, 0.35, 0), s);
    rivets(3, 2.6, 3.9, [0.12, 0.88], 5, 0.10, V(s, 0.35, 0), s);
    rivets(3, -4.1, -3.2, [0.14, 0.86], 4, 0.08, V(s, 0.35, 0), s);

    // weld beads along the plate seams
    for (const z of [-1.72, -0.7, -0.4, 0.62, 0.8, 2.5]) {
      bar(R(3, z, 0.04, s).add(V(s * 0.108, 0, 0)), R(3, z, 0.96, s).add(V(s * 0.108, 0, 0)), 0.013, M.darkSteel);
    }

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

    // rear mud flaps behind the last axle
    rbox(0.04, 0.42, 0.55, M.rubber, [s * 1.46, 0.46, 3.38], [0, 0, 0], 0.01);
    bar(V(s * 1.46, 0.7, 3.12), V(s * 1.46, 0.7, 3.64), 0.02, M.steel);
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
  addRotatingBeacon(root, -0.7, amberY, 2.1);
  addRotatingBeacon(root, 0.7, amberY, 2.1, Math.PI / 2);
  glassGuard([-2.9, -2.6, -2.3, -2.0], 0.14);
  glassGuard([3.3, 3.5, 3.7, 3.9], 0.12);

  // roof handrail loop (yellow, like the gantries in the industrial yard)
  {
    const zs = [1.5, 1.95, 2.4];
    for (const u of [0.14, 0.86]) {
      const tops = [];
      for (const z of zs) {
        const base = R(5, z, u).add(V(0, 0.1, 0));
        const top = base.clone().add(V(0, 0.52, 0));
        rod(base, top, 0.022, D.yellow, 6);
        tops.push(top);
      }
      for (let i = 0; i < tops.length - 1; i++) {
        bar(tops[i], tops[i + 1], 0.02, D.yellow);
        bar(tops[i].clone().add(V(0, -0.26, 0)), tops[i + 1].clone().add(V(0, -0.26, 0)), 0.016, D.yellow);
      }
    }
    for (const z of [zs[0], zs[zs.length - 1]]) {
      bar(R(5, z, 0.14).add(V(0, 0.62, 0)), R(5, z, 0.86).add(V(0, 0.62, 0)), 0.02, D.yellow);
    }
  }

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
    for (let k = 0; k < 8; k++) {
      const ang = k * PI / 4;
      bolt([s * 1.39, 0.56 + Math.sin(ang) * 0.26, z + Math.cos(ang) * 0.26], V(s, 0, 0), M.steel);
    }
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
  box(0.24, 0.24, 0.4, M.darkSteel, [0, 0.62, 4.85]);

  // =====================================================================
  //  DEPLOYABLE ARMOUR RIG  (everything below is animated by deployDivRig)
  // =====================================================================

  // ---- hinged side skirts (fold up into the hull when stowed) ----
  for (const s of [-1, 1]) {
    const pivot = mount(root, s * 1.74, 0.98, -0.45);
    const p = part(pivot);
    const SL = 2.1, SH = 0.72;
    p.T.rbox(0.07, SH, SL, D.plate, [0, -SH / 2 - 0.02, 0], [0, 0, 0], 0.02);
    for (const z of [-0.8, -0.27, 0.27, 0.8]) p.T.box(0.11, SH - 0.2, 0.05, D.plateDark, [s * 0.05, -SH / 2 - 0.06, z]);
    for (const z of [-1.0, -0.5, 0, 0.5, 1.0]) for (const y of [-0.12, -0.5]) {
      p.T.bolt([s * 0.036, y, z], V(s, 0, 0), M.steel);
    }
    p.T.cyl(0.05, 0.05, SL + 0.1, 10, M.darkSteel, [0, 0, 0], [PI / 2, 0, 0]);
    for (const z of [-0.95, 0, 0.95]) p.T.rbox(0.12, 0.1, 0.16, D.plateDark, [s * 0.02, 0.02, z], [0, 0, 0], 0.02);
    p.B.flush();
    mesh(pivot, new THREE.BoxGeometry(0.078, 0.13, SL), D.hazard, [0, -SH + 0.02, 0]);
    mesh(pivot, new THREE.PlaneGeometry(1.0, 0.25), D.decalDiv, [s * 0.037, -0.33, -0.35], [0, s * PI / 2, 0]);
    mesh(pivot, new THREE.PlaneGeometry(0.55, 0.14), D.decalWarn, [s * 0.037, -0.3, 0.68], [0, s * PI / 2, 0]);
    rig.skirts.push({ pivot, s });
  }

  // ---- hydraulic outriggers (front + rear on each side) ----
  for (const s of [-1, 1]) for (const z of [-3.55, 3.7]) {
    const hx = s * 1.52;
    T.rbox(0.42, 0.3, 0.46, D.plateDark, [hx, 1.0, z], [0, 0, 0], 0.04);
    T.rbox(0.34, 0.14, 0.3, D.plate, [hx - s * 0.3, 1.0, z], [0, 0, 0], 0.03);
    T.cyl(0.13, 0.13, 0.54, 12, M.darkSteel, [hx, 0.63, z]);
    T.cyl(0.155, 0.155, 0.05, 12, M.chrome, [hx, 0.39, z]);
    T.cyl(0.04, 0.04, 0.06, 8, D.lamp, [hx, 1.18, z]);
    for (const k of [-1, 1]) T.bolt([hx + k * 0.15, 1.16, z + 0.1], up, M.steel);
    const leg = mount(root, hx, DIV_PAD_REACH, z);
    const lp = part(leg);
    lp.T.cyl(0.075, 0.075, 0.55, 10, M.chrome, [0, 0.325, 0]);
    lp.T.cyl(0.28, 0.31, 0.05, 20, D.plateDark, [0, 0.025, 0]);
    lp.T.cyl(0.12, 0.12, 0.05, 12, M.steel, [0, 0.075, 0]);
    lp.T.put(new THREE.SphereGeometry(0.1, 10, 8), M.steel, [0, 0.12, 0]);
    lp.B.flush();
    mesh(leg, new THREE.CylinderGeometry(0.315, 0.315, 0.03, 24), D.hazard, [0, 0.03, 0]);
    rig.outriggers.push({ leg, s });
  }

  // ---- rolled armoured window shutters (slat drum + guide rails) ----
  for (const s of [-1, 1]) for (const [z0, z1] of [[-1.7, -0.7], [-0.4, 0.62]]) {
    const zm = (z0 + z1) / 2, w = (z1 - z0) - 0.08;
    const off = V(s * 0.2, 0, 0);
    const top = R(3, zm, 0.87, s).add(off), bot = R(3, zm, 0.27, s).add(off);
    const d = bot.clone().sub(top), Ls = d.length();
    T.cyl(0.055, 0.055, w + 0.12, 10, D.plateDark, [top.x, top.y + 0.04, top.z], [PI / 2, 0, 0]);
    T.rod(top.clone().add(V(0, 0, w / 2)), bot.clone().add(V(0, 0, w / 2)), 0.02, M.darkSteel, 6);
    T.rod(top.clone().add(V(0, 0, -w / 2)), bot.clone().add(V(0, 0, -w / 2)), 0.02, M.darkSteel, 6);
    const gr = mount(root, top.x, top.y, top.z);
    gr.quaternion.setFromUnitVectors(V(0, -1, 0), d.clone().normalize());
    const roll = new THREE.Group();
    gr.add(roll);
    const rp = part(roll);
    const n = 10, sh = Ls / n;
    for (let i = 0; i < n; i++) rp.T.rbox(0.05, sh * 0.9, w, D.plate, [0, -(i + 0.5) * sh, 0], [0, 0, 0], 0.012);
    rp.B.flush();
    const foot = new THREE.Group();
    gr.add(foot);
    const fp = part(foot);
    fp.T.rbox(0.09, 0.07, w + 0.08, D.plateDark, [0, 0, 0], [0, 0, 0], 0.02);
    fp.B.flush();
    mesh(foot, new THREE.BoxGeometry(0.1, 0.04, w * 0.8), D.hazard, [0, 0, 0]);
    rig.rollers.push({ roll, foot, Ls, delay: rig.rollers.length * 0.04 });
  }

  // ---- windshield + rear-glass shutters with vision slits (hinged flaps) ----
  const makeShutter = (zTop, zBot, foldZ) => {
    const pTop = R(5, zTop, 0.5).add(V(0, DIV_SHUTTER_LIFT, 0));
    const pBot = R(5, zBot, 0.5).add(V(0, DIV_SHUTTER_LIFT, 0));
    const half = Math.abs(R(5, zTop, 0.94).x - R(5, zTop, 0.06).x) / 2 + 0.02;
    const dv = pBot.clone().sub(pTop);
    const len = dv.length();
    const dn = dv.clone().normalize();
    const pivot = mount(root, pTop.x, pTop.y, pTop.z);
    const plate = new THREE.Group();
    plate.quaternion.setFromUnitVectors(V(0, 0, 1), dn);
    pivot.add(plate);
    const sp = part(plate);
    const W = half * 2, gap = 0.14, split = len * 0.46, rest = len - split - gap;
    sp.T.rbox(W, 0.06, split, D.plate, [0, 0, split / 2], [0, 0, 0], 0.02);
    sp.T.rbox(W, 0.06, rest, D.plate, [0, 0, split + gap + rest / 2], [0, 0, 0], 0.02);
    sp.T.box(W + 0.04, 0.09, 0.04, D.plateDark, [0, 0.005, split - 0.02]);
    sp.T.box(W + 0.04, 0.09, 0.04, D.plateDark, [0, 0.005, split + gap + 0.02]);
    for (const x of [-W * 0.33, 0, W * 0.33]) {
      sp.T.box(0.05, 0.05, split, D.plateDark, [x, 0.05, split / 2]);
      sp.T.box(0.05, 0.05, rest, D.plateDark, [x, 0.05, split + gap + rest / 2]);
    }
    sp.T.box(W + 0.04, 0.09, 0.06, D.plateDark, [0, 0.01, len - 0.03]);
    for (let i = 0; i < 6; i++) for (const zz of [0.08, split - 0.08, split + gap + 0.08, len - 0.12]) {
      sp.T.bolt([-W / 2 + 0.1 + (W - 0.2) * i / 5, 0.03, zz], up, M.steel);
    }
    sp.T.rbox(0.28, 0.05, 0.05, M.chrome, [0, 0.07, 0.22], [0, 0, 0], 0.015);
    sp.B.flush();
    mesh(plate, new THREE.BoxGeometry(W * 0.92, 0.012, 0.12), D.hazard, [0, 0.036, len - 0.14]);
    const qFold = new THREE.Quaternion().setFromUnitVectors(dn, V(0, 0, foldZ));
    rig.shutters.push({ pivot, qFold });
    // hinge barrel stays on the roof
    T.cyl(0.04, 0.04, W + 0.08, 10, M.darkSteel, [pTop.x, pTop.y, pTop.z], [0, 0, PI / 2]);
  };
  makeShutter(-1.95, -3.05, 1);
  makeShutter(3.2, 4.0, -1);

  // ---- lower ram skirt (drops from behind the plough blade) ----
  {
    const plowSk = mount(root, 0, 0, -4.78);
    const pp = part(plowSk);
    pp.T.rbox(2.3, 0.3, 0.05, D.plateDark, [0, 0.19, 0], [0, 0, 0], 0.015);
    for (let i = 0; i < 6; i++) pp.T.box(0.06, 0.26, 0.04, D.plate, [-1.0 + i * 0.4, 0.19, -0.03]);
    pp.B.flush();
    mesh(plowSk, new THREE.BoxGeometry(2.2, 0.1, 0.012), D.hazard, [0, 0.12, -0.03]);
    rig.plow = plowSk;
  }

  // ---- rear anchor spades ----
  for (const s of [-1, 1]) {
    const sx = s * 0.85;
    T.rbox(0.3, 0.22, 0.3, D.plateDark, [sx, 0.5, 4.82], [0, 0, 0], 0.03);
    const pv = mount(root, sx, 0.42, 4.95);
    const sp = part(pv);
    sp.T.cyl(0.05, 0.05, 0.62, 10, M.chrome, [0, 0, 0], [0, 0, PI / 2]);
    sp.T.rbox(0.56, DIV_SPADE_LEN, 0.06, D.plate, [0, -DIV_SPADE_LEN / 2, 0], [0, 0, 0], 0.02);
    for (const x of [-0.18, 0, 0.18]) sp.T.box(0.06, DIV_SPADE_LEN * 0.9, 0.1, D.plateDark, [x, -DIV_SPADE_LEN / 2, 0.05]);
    for (const x of [-0.2, -0.07, 0.07, 0.2]) sp.T.put(new THREE.ConeGeometry(0.05, 0.12, 4), M.darkSteel, [x, -DIV_SPADE_LEN - 0.03, 0], [PI, 0, 0]);
    sp.B.flush();
    rig.spades.push({ pivot: pv });
  }

  // ---- telescopic sensor mast with spinning radar head ----
  {
    const mastRoot = mount(root, -0.5, 2.74, tz - 0.1);
    const m0 = part(mastRoot);
    m0.T.cyl(0.08, 0.09, 0.1, 12, D.plateDark, [0, 0.05, 0]);
    m0.T.cyl(0.055, 0.055, 0.6, 12, M.darkSteel, [0, 0.4, 0]);
    m0.B.flush();
    const t2 = mount(mastRoot, 0, 0.1, 0);
    const m2 = part(t2);
    m2.T.cyl(0.045, 0.045, 0.6, 12, M.steel, [0, 0.3, 0]);
    m2.B.flush();
    const t3 = mount(t2, 0, 0, 0);
    const m3 = part(t3);
    m3.T.cyl(0.033, 0.033, 0.6, 12, M.chrome, [0, 0.3, 0]);
    m3.B.flush();
    const head = mount(t3, 0, 0.6, 0);
    const hp = part(head);
    hp.T.cyl(0.06, 0.06, 0.08, 10, D.plateDark, [0, 0.04, 0]);
    hp.B.flush();
    const radar = mount(head, 0, 0.1, 0);
    const rp = part(radar);
    rp.T.rbox(0.9, 0.1, 0.08, D.plateDark, [0, 0, 0], [0, 0, 0], 0.02);
    for (const x of [-0.5, 0.5]) rp.T.put(new THREE.SphereGeometry(0.06, 8, 6), M.steel, [x, 0, 0]);
    rp.T.cyl(0.03, 0.03, 0.1, 8, D.lamp, [0, 0.09, 0]);
    rp.B.flush();
    rig.mast = { t2, t3, head };
    rig.radar = radar;
    head.visible = false;
  }

  // ---- deployment status lamps on the cab roof ----
  {
    const ly = hull.at(-0.6, 'yt') + 0.14;
    for (const x of [-0.35, 0.35]) {
      T.rbox(0.18, 0.06, 0.14, D.plateDark, [x, ly - 0.05, -0.6], [0, 0, 0], 0.02);
      T.put(new THREE.SphereGeometry(0.06, 10, 8), D.lamp, [x, ly, -0.6]);
    }
  }

  B.flush();
  return rig;
}

// ---------------------------------------------------------------- deployment animation
export function deployDivRig(rig, progress) {
  if (!rig) return;
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  const sm = (a, b) => THREE.MathUtils.smoothstep(p, a, b);
  const lerp = THREE.MathUtils.lerp;
  rig.t = p;

  // stage 1: shutters + skirts, stage 2: plough skirt + spades, stage 3: outriggers, stage 4: mast
  const shutT = sm(0.0, 0.4);
  const skirtT = sm(0.1, 0.5);
  const plowT = sm(0.3, 0.55);
  const spadeT = sm(0.35, 0.7);
  const legT = sm(0.5, 0.9);
  const mastT = sm(0.6, 0.95);

  for (const k of rig.skirts) k.pivot.rotation.z = lerp(-k.s * 1.52, k.s * 0.05, skirtT);

  for (const sh of rig.shutters) sh.pivot.quaternion.slerpQuaternions(sh.qFold, _divQId, shutT);

  for (const r of rig.rollers) {
    const t = THREE.MathUtils.smoothstep(p, r.delay, 0.4 + r.delay);
    const sc = lerp(0.02, 1, t);
    r.roll.scale.y = sc;
    r.roll.visible = t > 0.01;
    r.foot.position.y = -r.Ls * sc;
  }

  if (rig.plow) rig.plow.position.y = (1 - plowT) * 0.27;

  for (const sp of rig.spades) sp.pivot.rotation.x = lerp(1.52, -0.3, spadeT);

  for (const o of rig.outriggers) o.leg.position.y = DIV_PAD_REACH + (1 - legT) * 0.33;

  if (rig.mast) {
    const e = mastT;
    rig.mast.t2.position.y = 0.1 + 0.52 * e;
    rig.mast.t3.position.y = 0.52 * e;
    rig.mast.head.visible = e > 0.02;
    rig.mast.head.scale.setScalar(Math.max(0.01, e));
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

// Clone every material per instance, so DIVs never tint TIVs. Only tagged materials get the rainbow.
function cloneAndRegisterMaterials(root, register) {
  const M = tiv2Materials();
  const tintSet = new Set([M.paint, M.plate]);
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
export function buildDevInterceptor(group, addRotatingBeacon, opts = {}) {
  const isLocal = !_localDevBuilt;
  _localDevBuilt = true;
  const buildOpts = addRotatingBeacon && typeof addRotatingBeacon === 'object' ? addRotatingBeacon : opts;
  const beaconAdder = typeof addRotatingBeacon === 'function' ? addRotatingBeacon : null;
  const ground = typeof buildOpts.ground === 'number' ? buildOpts.ground : 0.08;
  const hiddenAmberBeacon = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, colorWrite: false, depthWrite: false });
  const bodyGroup = buildTIV(group, { ground, lamps: { amberBeacon: hiddenAmberBeacon } });
  const rig = buildDivArmor(bodyGroup, beaconAdder || (() => {}));
  const devArmor = new THREE.Group();
  devArmor.name = 'devArmorSystem';
  devArmor.userData.divRig = rig;
  group.add(devArmor);
  group.scale.set(1.15, 1.15, 1.15);
  group.userData.devDeploymentBody = bodyGroup;
  group.userData.devDeploymentArmor = devArmor;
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
}tornadoPhysics.js

export function buildEF6Class(devTierIndex = 5) {
  const damageByTier = [100, 100, 40, 20, 40, 12];
  const nearbyDamageByTier = [ 50,  30, 15, 7, 15, 5];
  const coreDecelerationByTier = [45, 32, 20, 10, 12, 4];
  const repelByTier = [420, 340, 240, 170, 200, 680];
  damageByTier[devTierIndex] = 12;
  nearbyDamageByTier[devTierIndex] = 5;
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
