import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

// Parked sedan with the exact body profile of the player's sedan (buildTwistexStyleCar in main.js):
// same extruded lower body with wheel arches, same glasshouse, same pillars, trim and lights, minus the
// roof sensor rig. Built once, then stamped into any batcher with batcher.add(geometry, material, matrix).
//
//   const car = addParkedSedan(batcher, { x, y, z, yaw, scale, paint });
//   -> { x, z, hw, hd, rot, height }   (footprint for a collider)
//
// Front is -z, like every other vehicle. scale 1 = 4.8 m long, 2.1 m wide.

const WHEEL_R = 0.40, WHEEL_W = 0.30, WHEEL_Y = WHEEL_R, WHEEL_X = 0.90, AXLE_Z = 1.45;
const HALF_W = 1.05, BELT_Y = 1.10, ROOF_Y = 1.63, ARCH_R = 0.47, BODY_BOTTOM = 0.36;

const mk = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
const MATS = {
  glass: mk(0x15262d, 0.2, 0.1, { transparent: true, opacity: 0.74 }),
  black: mk(0x0b0d0f, 0.4, 0.45),
  dark: mk(0x1a1d20, 0.5, 0.4),
  chrome: mk(0xd5d8da, 0.95, 0.16),
  interior: mk(0x15181a, 0, 0.9),
  seat: mk(0x3a4045, 0, 0.9),
  light: mk(0xfff2c9, 0, 0.3, { emissive: 0xffe9a0, emissiveIntensity: 0.25 }),
  red: mk(0x8e1016, 0, 0.35, { emissive: 0x550000, emissiveIntensity: 0.25 }),
  amber: mk(0xff9b21, 0, 0.35, { emissive: 0xff5800, emissiveIntensity: 0.2 }),
  tire: mk(0x08090a, 0, 0.95),
  rim: mk(0xb9bec1, 0.82, 0.26)
};

function profile(shape, width, bevel = 0.05) {
  const depth = Math.max(width - bevel * 2, 0.01);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, steps: 1, curveSegments: 5, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 });
  geo.rotateY(-Math.PI / 2);
  geo.translate(depth / 2, 0, 0);
  return toCreasedNormals(geo, 0.7);
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _one = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();

let PARTS = null;
function buildParts() {
  const parts = [];
  const put = (geo, slot, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    geo.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _one));
    for (const n of Object.keys(geo.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') geo.deleteAttribute(n);
    parts.push({ geo, slot });
  };
  const box = (w, h, d, slot, x, y, z, rx, ry, rz) => put(new THREE.BoxGeometry(w, h, d), slot, x, y, z, rx, ry, rz);
  // small trim pieces are plain boxes (12 tris); only chunky parts get rounded corners (108 tris)
  const rbox = (w, h, d, r, slot, x, y, z, rx, ry, rz) => {
    if (Math.min(w, h, d) < 0.2) { box(w, h, d, slot, x, y, z, rx, ry, rz); return; }
    const radius = Math.max(0.002, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
    put(new RoundedBoxGeometry(w, h, d, 1, radius), slot, x, y, z, rx, ry, rz);
  };
  const cyl = (r1, r2, h, slot, x, y, z, rx, ry, rz, radial = 10) => put(new THREE.CylinderGeometry(r1, r2, h, radial), slot, x, y, z, rx, ry, rz);

  const archDy = BODY_BOTTOM - WHEEL_Y;
  const archDz = Math.sqrt(ARCH_R * ARCH_R - archDy * archDy);
  const archRight = Math.atan2(archDy, archDz);
  const archLeft = Math.PI - archRight;

  const lower = new THREE.Shape();
  lower.moveTo(-2.4, BODY_BOTTOM);
  lower.lineTo(-2.4, 0.70);
  lower.quadraticCurveTo(-2.4, 0.88, -2.3, 0.91);
  lower.lineTo(-2.05, 0.95);
  lower.lineTo(-0.98, BELT_Y);
  lower.lineTo(1.5, BELT_Y);
  lower.lineTo(1.75, 1.14);
  lower.lineTo(2.25, 1.13);
  lower.quadraticCurveTo(2.4, 1.12, 2.4, 0.98);
  lower.lineTo(2.4, BODY_BOTTOM);
  lower.lineTo(AXLE_Z + archDz, BODY_BOTTOM);
  lower.absarc(AXLE_Z, WHEEL_Y, ARCH_R, archRight, archLeft, false);
  lower.lineTo(-AXLE_Z + archDz, BODY_BOTTOM);
  lower.absarc(-AXLE_Z, WHEEL_Y, ARCH_R, archRight, archLeft, false);
  lower.closePath();
  put(profile(lower, HALF_W * 2, 0.05), 'paint');
  for (const z of [-AXLE_Z, AXLE_Z]) box(1.44, 0.6, 0.94, 'dark', 0, 0.66, z);

  const glasshouse = new THREE.Shape();
  glasshouse.moveTo(-0.98, BELT_Y - 0.04);
  glasshouse.lineTo(-0.98, BELT_Y);
  glasshouse.lineTo(-0.28, ROOF_Y - 0.01);
  glasshouse.lineTo(0.78, ROOF_Y - 0.01);
  glasshouse.lineTo(1.55, 1.16);
  glasshouse.lineTo(1.55, BELT_Y - 0.04);
  glasshouse.closePath();
  put(profile(glasshouse, 1.92, 0.03), 'glass');
  rbox(1.98, 0.07, 1.14, 0.03, 'paint', 0, ROOF_Y, 0.25);

  for (const s of [-1, 1]) {
    box(0.09, 0.872, 0.09, 'paint', s * 0.985, 1.36, -0.63, 0.933);
    box(0.09, 0.52, 0.10, 'paint', s * 0.985, 1.36, 0.04);
    box(0.09, 0.90, 0.12, 'paint', s * 0.985, 1.39, 1.165, -1.03);
    rbox(0.06, 0.09, 2.0, 0.02, 'black', s * (HALF_W + 0.005), 0.41, 0);
    for (const z of [-0.9, 0.04, 0.98]) box(0.012, 0.6, 0.014, 'black', s * (HALF_W + 0.003), 0.8, z);
    for (const z of [-0.12, 0.84]) rbox(0.04, 0.045, 0.22, 0.015, 'chrome', s * (HALF_W + 0.012), 0.98, z);
    rbox(0.16, 0.15, 0.22, 0.04, 'black', s * 1.12, 1.2, -0.83);
    rbox(0.5, 0.16, 0.06, 0.04, 'light', s * 0.68, 0.80, -2.385);
    cyl(0.05, 0.05, 0.05, 'amber', s * 0.99, 0.80, -2.385, Math.PI / 2);
    rbox(0.56, 0.26, 0.05, 0.03, 'black', s * 0.82, 0.80, 2.39);
    rbox(0.44, 0.19, 0.04, 0.025, 'red', s * 0.82, 0.80, 2.43);
  }
  rbox(0.95, 0.14, 0.05, 0.03, 'black', 0, 0.50, -2.41);
  rbox(0.95, 0.12, 0.05, 0.03, 'black', 0, 0.74, -2.405);
  box(0.95, 0.025, 0.055, 'chrome', 0, 0.74, -2.41);
  rbox(1.0, 0.10, 0.05, 0.03, 'black', 0, 0.44, 2.39);

  rbox(1.8, 0.05, 1.7, 0.02, 'interior', 0, 1.16, 0.35);
  rbox(1.7, 0.16, 0.36, 0.05, 'interior', 0, 1.20, -0.54);
  for (const s of [-1, 1]) {
    rbox(0.52, 0.46, 0.13, 0.05, 'seat', s * 0.48, 1.37, 0.02, 0.15);
    rbox(0.52, 0.10, 0.50, 0.04, 'seat', s * 0.48, 1.20, -0.22);
  }
  rbox(1.7, 0.42, 0.12, 0.05, 'seat', 0, 1.34, 0.72);
  rbox(1.7, 0.10, 0.45, 0.04, 'seat', 0, 1.20, 0.48);

  for (const s of [-1, 1]) for (const z of [-AXLE_Z, AXLE_Z]) {
    cyl(WHEEL_R, WHEEL_R, WHEEL_W, 'tire', s * WHEEL_X, WHEEL_Y, z, 0, 0, Math.PI / 2, 14);
    cyl(0.27, 0.27, WHEEL_W + 0.012, 'rim', s * WHEEL_X, WHEEL_Y, z, 0, 0, Math.PI / 2, 8);
  }
  return parts;
}

export function addParkedSedan(batcher, { x, y = 0, z, yaw = 0, scale = 0.92, paint }) {
  if (!PARTS) PARTS = buildParts();
  const M = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(scale, scale, scale)
  );
  for (const p of PARTS) batcher.add(p.geo, p.slot === 'paint' ? paint : MATS[p.slot], M);
  return { x, z, hw: 1.12 * scale, hd: 2.42 * scale, rot: yaw, height: 1.65 * scale };
}
