import * as THREE from 'three';
import { createDebrisShapes, SHAPE_SHARE } from './debrisShapes.js';

const RHO = 1.2, G = 9.81, TAU = Math.PI * 2;
const { clamp } = THREE.MathUtils;
const sstep = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash1 = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const UP = new THREE.Vector3(0, 1, 0);
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// nominal panel capacity (Pa), external pressure coefficient, panel cell size (m)
const CAP  = { roof: 1050, wall: 1700, glass: 800, trim: 1100, frame: 3000, cargo: 4500 };
const CP   = { roof: 1.25, wall: 0.95, glass: 0.95, trim: 1.0, frame: 0.8, cargo: 0.8 };
const CELL = { roof: 2.4, wall: 1.3, glass: 0.9, trim: 0.7, frame: 1.0, cargo: 1.2 };
const KIND_CAP = { barn: 0.9, house: 1.25, shed: 0.75, silo: 1.0, bin: 0.9 };

// m kg | lin kg/m | anchor N·m (or N·m/m with anchorLin) | cd | fill (frontal solidity)
const PROP = {
  tractor:   { m: 4500, cd: 1.1, fill: 0.6, mode: 'fly', mu: 0.7, e: 0.12, vBreak: 38, color: [0x2f6b34, 0x23282c] },
  wagon:     { m: 1800, cd: 1.2, fill: 0.8, mode: 'fly', mu: 0.6, e: 0.2, vBreak: 24, color: [0x8a6a44, 0xc9a85a] },
  bale:      { shape: 'chunk', m: 650, cd: 0.9, fill: 0.9, mode: 'fly', mu: 0.8, e: 0.1, vBreak: 32, color: [0xc9a85a, 0xdfe6e0], frag: 0.7 },
  baleStack: { shape: 'chunk', m: 1900, cd: 0.9, fill: 0.9, mode: 'shatter', color: [0xc9a85a, 0xdfe6e0], frag: 1.2 },
  rectStack: { shape: 'chunk', m: 700, cd: 1.0, fill: 0.9, mode: 'shatter', color: [0xc9a85a], frag: 0.5 },
  tree:      { shape: 'chunk', m: 800, cd: 0.6, fill: 0.35, anchor: 30000, mode: 'fly', mu: 0.6, e: 0.15, vBreak: 16, color: [0x3a6a2a, 0x4b3524, 0x214a28], frag: 1.1 },
  fence:     { shape: 'plank', lin: 15, anchorLin: 150, cd: 1.0, fill: 0.15, mode: 'shatter', color: [0x6b5538, 0x3a3d40], frag: 4 },
  gate:      { shape: 'plank', m: 60, anchor: 400, cd: 1.0, fill: 0.3, mode: 'shatter', color: [0x8a6a44], frag: 1.5 },
  rock:      { shape: 'chunk', m: 600, cd: 0.6, fill: 0.8, mode: 'fly', mu: 0.9, e: 0.1, vBreak: 1e9, color: [0x77746c] },
  irrigator: { shape: 'cyl', lin: 40, cd: 1.0, fill: 0.25, mode: 'collapse', color: [0xb2b9be, 0x2f6b34], frag: 3 },
  scarecrow: { shape: 'plank', m: 4, anchor: 1400, cd: 1.1, fill: 0.4, mode: 'shatter', color: [0x6b5538, 0x3a5a8a, 0xc9a85a], frag: 0.6 },
  mailbox:   { m: 8, anchor: 500, cd: 1.1, fill: 0.5, mode: 'shatter', color: [0x0c0d0e, 0x6b5538], frag: 0.5 },
  windpump:  { shape: 'metal', m: 350, anchor: 80000, cd: 1.8, fill: 0.2, mode: 'collapse', color: [0xb2b9be, 0xa8231f], frag: 1.6 },
  mast:      { shape: 'cyl', m: 150, anchor: 30000, cd: 1.2, fill: 0.15, mode: 'collapse', color: [0x27303a], frag: 2 },
  tank:      { shape: 'metal', m: 12000, anchor: 100000, cd: 0.9, fill: 0.5, mode: 'collapse', color: [0xcfd6db, 0x7d858b], frag: 2 },
  trough:    { m: 120, cd: 1.2, fill: 1, mode: 'fly', mu: 0.5, e: 0.2, vBreak: 20, color: [0xb2b9be] },
  propane:   { m: 900, cd: 1.0, fill: 0.8, mode: 'fly', mu: 0.5, e: 0.15, vBreak: 30, color: [0xe9ebea] },
  woodpile:  { shape: 'cyl', m: 400, cd: 1.1, fill: 0.9, mode: 'shatter', color: [0x7a5a38], frag: 0.5 },
  misc:      { shape: 'chunk', m: 150, anchor: 1000, cd: 1.1, fill: 0.5, mode: 'shatter', color: [0x8a8a80], frag: 1 }
};
// crop stem lodging thresholds (m/s, smoothstep a→b) and card height
const CROP = {
  wheat: { a: 18, b: 32 }, corn: { a: 22, b: 38 }, soy: { a: 28, b: 48 },
  sunflower: { a: 20, b: 36 }, fallow: { a: 15, b: 30 }, meadow: { a: 15, b: 30 }
};

const PANEL_PATCH = (mat, uFail) => {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFail = uFail;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPanel;\nuniform float uFail;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (aPanel < uFail) transformed = vec3(0.0);');
  };
  mat.customProgramCacheKey = () => 'farmPanel1';
  return mat;
};

export function createFarmDestruction(deps) {
  const {
    scene, terrainHeightAt, getTornadoes, getTornadoWind, getVehicle,
    getVehicleVelocity = (o) => o.set(0, 0, 0), getVehicleMass = () => 3000,
    getWetness = () => 0, onVehicleHit = () => {}, spawnDust = () => {},
    getVehicleBox = null, onVehicleContact = () => {}
  } = deps;

  const _q = new THREE.Quaternion(), _m4 = new THREE.Matrix4(), _s = V3(), _tw = V3(), _box = new THREE.Box3();
  const t1 = V3(), t2 = V3(), t3 = V3(), t4 = V3(), t5 = V3(), t6 = V3(), t7 = V3();
  const axX = V3(), axY = V3(), axZ = V3(), rr = V3(), pv = V3(), wind = V3();
  let clock = 0, lastDust = 0;
  const rnd = () => Math.random();

  // ================================================================= wind
  function windAt(p, out) {
    out.set(0, 0, 0);
    const tor = getTornadoes();
    for (let i = 0; i < tor.length; i++) {
      const t = tor[i], dx = p.x - t.group.position.x, dz = p.z - t.group.position.z, R = t.outerRadius * 4;
      if (dx * dx + dz * dz > R * R) continue;
      getTornadoWind(t, p, _tw); out.add(_tw);
    }
    const f = clamp(Math.pow(Math.max(p.y, 1) / 10, 0.16), 0.6, 1.2);   // boundary-layer shear
    out.x *= f; out.z *= f;
    return out;
  }
  const dust = (p, k) => { if (clock - lastDust > 0.03) { lastDust = clock; spawnDust(p, clamp(k, 0, 1)); } };

  // ================================================================= debris pool (rigid bodies)
  const BOX_CAP = deps.boxCap ?? 600;
  // one InstancedMesh per debris shape (box, plank, shingle, siding, metal, chunk, cyl): same rigid-body pool, real silhouettes
  const SHAPES = createDebrisShapes(), bank = {};
  for (const name of Object.keys(SHAPES)) {
    const cap = Math.max(12, Math.round(BOX_CAP * (SHAPE_SHARE[name] ?? 0.1)));
    const mesh = new THREE.InstancedMesh(SHAPES[name].geo, SHAPES[name].mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.castShadow = !deps.isMobile && (name === 'box' || name === 'chunk' || name === 'cyl'); mesh.receiveShadow = !deps.isMobile; mesh.count = 0;
    const w = new THREE.Color(1, 1, 1); for (let i = 0; i < cap; i++) mesh.setColorAt(i, w);
    scene.add(mesh);
    bank[name] = { mesh, cap, high: 0, free: [], matDirty: false, colorDirty: false };
  }
  const pieces = [];
  const _qa = new THREE.Quaternion();
  function autoShape(o) {
    if (o.plate) return 'siding';
    const a = [o.h.x, o.h.y, o.h.z].sort((x, y) => y - x);
    return a[0] > 2.6 * Math.max(a[1], 0.02) ? 'plank' : 'box';
  }
  // planks: longest axis -> local x ; cylinders: longest axis -> local y (permute the half extents, rotate q to match)
  function orientLong(o, axisIdx) {
    const h = o.h.clone(), q = o.q.clone();
    const big = h.x >= h.y && h.x >= h.z ? 0 : h.y >= h.z ? 1 : 2;
    if (big !== axisIdx) {
      if (axisIdx === 0) {
        if (big === 2) { [h.x, h.z] = [h.z, h.x]; q.multiply(_qa.setFromAxisAngle(UP, -Math.PI / 2)); }
        else { [h.x, h.y] = [h.y, h.x]; q.multiply(_qa.setFromAxisAngle(V3(0, 0, 1), Math.PI / 2)); }
      } else {
        if (big === 0) { [h.x, h.y] = [h.y, h.x]; q.multiply(_qa.setFromAxisAngle(V3(0, 0, 1), -Math.PI / 2)); }
        else { [h.y, h.z] = [h.z, h.y]; q.multiply(_qa.setFromAxisAngle(V3(1, 0, 0), Math.PI / 2)); }
      }
    }
    o.h = h; o.q = q;
  }

  let enabled = true;
  function setEnabled(on) {
    enabled = !!on;
    for (const k in bank) bank[k].mesh.visible = enabled;
    if (!enabled) for (let i = pieces.length - 1; i >= 0; i--) removePiece(i);
  }
  function addPiece(o) {
    if (!enabled) { if (o.vis) o.vis.removeFromParent(); return null; }
    let slot = -1, shape = 'box';
    if (!o.vis) {
      shape = o.shape || (o.spec && o.spec.shape) || autoShape(o);
      if (!bank[shape]) shape = 'box';
      if (shape === 'plank') orientLong(o, 0); else if (shape === 'cyl') orientLong(o, 1);
      const b = bank[shape];
      if (b.free.length) slot = b.free.pop();
      else if (b.high < b.cap) slot = b.high++;
      else { const i = pieces.findIndex(P => P.sleep && !P.vis && P.shape === shape); if (i < 0) return null; removePiece(i); slot = b.free.pop(); }
      b.mesh.count = Math.max(b.mesh.count, b.high);
      b.mesh.setColorAt(slot, o.color); b.colorDirty = true;
    }
    const h = o.h; h.x = Math.max(h.x, 0.03); h.y = Math.max(h.y, 0.012); h.z = Math.max(h.z, 0.03);
    const P = Object.assign({ w: V3(), wc: V3(), wt: 0, cd: 1.05, cn: 1.28, plate: false, mu: 0.6, e: 0.2, vBreak: 30,
      sleep: false, sleepT: 0, wakeTick: 0, age: 0, life: 45, hitT: 0, gen: 0 }, o);
    P.shape = shape; P.slot = slot;
    P.S = 8 * (h.x * h.y + h.y * h.z + h.z * h.x); P.A = P.S / 4; P.Ap = 4 * h.x * h.z;
    P.Aedge = 4 * (h.x + h.z) * h.y;
    P.I = P.m * (h.x * h.x + h.y * h.y + h.z * h.z) * 2 / 9;
    P.rc = Math.max(h.x, h.y, h.z); P.hr = h.length();
    const k = P.plate ? 0.5 : 0.2;                       // centre-of-pressure offset → tumbling torque
    P.rcp = V3((rnd() - 0.5) * h.x * k, (rnd() - 0.5) * h.y * k, (rnd() - 0.5) * h.z * k);
    pieces.push(P); return P;
  }
  function removePiece(i) {
    const P = pieces[i];
    if (P.slot >= 0) { const b = bank[P.shape]; _m4.makeScale(0, 0, 0); b.mesh.setMatrixAt(P.slot, _m4); b.matDirty = true; b.free.push(P.slot); }
    if (P.vis) P.vis.removeFromParent();
    pieces[i] = pieces[pieces.length - 1]; pieces.pop();
  }
  function writePiece(P, fade = 1) {
    if (P.vis) { P.vis.quaternion.copy(P.q); P.vis.position.copy(P.p).sub(t1.copy(P.cOff).applyQuaternion(P.q)); return; }
    _s.copy(P.h).multiplyScalar(fade); _m4.compose(P.p, P.q, _s); const b = bank[P.shape]; b.mesh.setMatrixAt(P.slot, _m4); b.matDirty = true;
  }

  // split a volume into a grid of rigid fragments (momentum + outward burst)
  function fragmentBox(center, q, half, mass, spec, v0, spread) {
    const fs = spec.frag ?? 0.8, div = [clamp(Math.round(half.x * 2 / fs), 1, 10), clamp(Math.round(half.y * 2 / fs), 1, 10), clamp(Math.round(half.z * 2 / fs), 1, 10)];
    if (spec.shape === 'plank' || spec.shape === 'cyl') {            // keep the long axis in few pieces -> boards, logs, posts
      const li = half.x >= half.y && half.x >= half.z ? 0 : half.y >= half.z ? 1 : 2;
      div[li] = Math.max(1, Math.round(div[li] / 3));
    }
    while (div[0] * div[1] * div[2] > 36) div[div.indexOf(Math.max(...div))]--;
    const n = div[0] * div[1] * div[2], cols = [].concat(spec.color ?? 0x888888);
    for (let i = 0; i < div[0]; i++) for (let j = 0; j < div[1]; j++) for (let k = 0; k < div[2]; k++) {
      const off = V3(((i + 0.5) / div[0] * 2 - 1) * half.x, ((j + 0.5) / div[1] * 2 - 1) * half.y, ((k + 0.5) / div[2] * 2 - 1) * half.z).applyQuaternion(q);
      const out = off.clone().normalize().multiplyScalar(spread * (0.4 + rnd()));
      const ci = (rnd() * cols.length) | 0, shp = spec.shapes ? spec.shapes[ci % spec.shapes.length] : spec.shape;
      addPiece({
        shape: shp, p: off.clone().add(center), q: q.clone(),
        v: v0.clone().add(out).add(V3((rnd() - 0.5) * spread * 0.5, rnd() * spread * 0.6, (rnd() - 0.5) * spread * 0.5)),
        w: V3((rnd() - 0.5) * 6, (rnd() - 0.5) * 6, (rnd() - 0.5) * 6),
        h: V3(half.x / div[0] * 0.92, half.y / div[1] * 0.92, half.z / div[2] * 0.92), m: mass / n,
        color: new THREE.Color(cols[ci]).multiplyScalar(0.8 + 0.3 * rnd()),
        spec: { frag: 0.5, color: cols, shape: shp }, gen: 1
      });
    }
  }
  function breakPiece(P) {
    dust(P.p, 0.5);
    if (P.vanish) return;
    if (P.vis) {                                    // visual prop shatters
      const half = P.h.clone();
      fragmentBox(P.p, P.q, half, P.m, P.spec, P.v.clone().multiplyScalar(0.6), 4); return;
    }
    if (P.m < 2.5 || P.rc < 0.2 || P.gen >= 2) return;              // splinters: gone
    const axis = P.h.x >= P.h.y && P.h.x >= P.h.z ? axX.set(1, 0, 0) : P.h.z >= P.h.y ? axX.set(0, 0, 1) : axX.set(0, 1, 0);
    const hl = axis.x ? P.h.x : axis.z ? P.h.z : P.h.y;
    for (const sgn of [-1, 1]) {
      const h = P.h.clone(); if (axis.x) h.x *= 0.5; else if (axis.z) h.z *= 0.5; else h.y *= 0.5;
      const off = axis.clone().multiplyScalar(sgn * hl * 0.5).applyQuaternion(P.q);
      addPiece({ shape: P.shape, p: P.p.clone().add(off), q: P.q.clone(), h, m: P.m / 2, plate: P.plate, cd: P.cd, mu: P.mu, e: P.e,
        vBreak: P.vBreak * 1.3, color: P.color.clone(), spec: P.spec, gen: P.gen + 1, src: P.src,
        v: P.v.clone().multiplyScalar(0.7).add(off.clone().normalize().multiplyScalar(2 + rnd() * 3)),
        w: V3((rnd() - 0.5) * 8, (rnd() - 0.5) * 8, (rnd() - 0.5) * 8) });
    }
  }

  // ================================================================= rigid body step
  function stepPiece(P, dt, any) {
    if (P.sleep) {
      if (any && (++P.wakeTick & 7) === 0) {
        windAt(P.p, wind); const s = wind.length();
        if (0.5 * RHO * (P.plate ? 1.2 * P.Ap : P.cd * P.A) * s * s / P.m > 0.7 * G * P.mu) { P.sleep = false; P.sleepT = 0; P.life = 45; }
      }
      return false;
    }
    if (!any) wind.set(0, 0, 0);
    else if (++P.wt & 1) { windAt(P.p, wind); P.wc.copy(wind); } else wind.copy(P.wc);
    t1.copy(wind).sub(P.v);                                    // relative air velocity
    const s = t1.length(); t2.set(0, 0, 0);                    // aerodynamic force
    if (s > 1e-3) {
      if (P.plate) {                                           // flat plate: normal force dominates → lift/tumble
        t3.set(0, 1, 0).applyQuaternion(P.q);
        const vn = t1.dot(t3);
        t2.addScaledVector(t3, 0.5 * RHO * P.cn * P.Ap * Math.abs(vn) * vn);
        t4.copy(t1).addScaledVector(t3, -vn);
        t2.addScaledVector(t4, 0.5 * RHO * 0.03 * 2 * P.Ap * s);
        t2.addScaledVector(t1, 0.5 * RHO * 0.6 * P.Aedge * s);
      } else t2.copy(t1).multiplyScalar(0.5 * RHO * P.cd * P.A * s);
    }
    t5.copy(t2).multiplyScalar(dt / P.m); if (t5.length() > s) t5.setLength(s);   // can't overshoot air speed
    P.v.add(t5); P.v.y -= G * dt;
    t6.copy(P.rcp).applyQuaternion(P.q); t7.crossVectors(t6, t2);                 // r_cp × F
    const wl = P.w.length();
    P.w.addScaledVector(t7, dt / P.I);
    P.w.multiplyScalar(1 / (1 + 0.15 * RHO * P.S * P.rc ** 3 * wl * dt / P.I));   // τ = -0.15ρ S r³ |ω| ω
    if (P.w.lengthSq() > 900) P.w.setLength(30);
    P.p.addScaledVector(P.v, dt);
    const ang = P.w.length() * dt;
    if (ang > 1e-6) { t3.copy(P.w).normalize(); _q.setFromAxisAngle(t3, ang); P.q.premultiply(_q).normalize(); }

    // ---- ground: deepest corner, impulse with restitution + Coulomb friction
    const gy = terrainHeightAt(P.p.x, P.p.z);
    let depth = -1;
    if (P.p.y - P.hr > gy + 0.04) P.grounded = false;     // clearly airborne: skip corner math
    else {
    axX.set(1, 0, 0).applyQuaternion(P.q); axY.set(0, 1, 0).applyQuaternion(P.q); axZ.set(0, 0, 1).applyQuaternion(P.q);
    rr.set(0, 0, 0).addScaledVector(axX, -(axX.y >= 0 ? 1 : -1) * P.h.x)
      .addScaledVector(axY, -(axY.y >= 0 ? 1 : -1) * P.h.y).addScaledVector(axZ, -(axZ.y >= 0 ? 1 : -1) * P.h.z);
      depth = gy - (P.p.y + rr.y);
      P.grounded = depth > -0.04;
    }
    let impact = 0;
    if (depth > 0) {
      P.p.y += depth;
      pv.crossVectors(P.w, rr).add(P.v);
      const vn = pv.y;
      if (vn < 0) {
        t1.crossVectors(rr, UP);
        const den = 1 / P.m + t1.lengthSq() / P.I, e = -vn < 2.5 ? 0 : P.e, jn = -(1 + e) * vn / den;
        P.v.y += jn / P.m;
        t2.set(0, jn, 0); t3.crossVectors(rr, t2); P.w.addScaledVector(t3, 1 / P.I);
        t4.set(pv.x, 0, pv.z); const vt = t4.length();
        if (vt > 1e-4) {
          const jt = Math.min(P.mu * jn, vt / den);
          t4.multiplyScalar(-jt / vt); P.v.addScaledVector(t4, 1 / P.m);
          t5.crossVectors(rr, t4); P.w.addScaledVector(t5, 1 / P.I);
        }
        impact = -vn;
      }
    }
    if (impact > 7) dust(P.p, impact / 30 * Math.min(1, P.m / 40));
    if (impact > P.vBreak) { breakPiece(P); return true; }
    if (P.grounded && P.v.lengthSq() < 0.09 && P.w.lengthSq() < 0.16) {
      if ((P.sleepT += dt) > 0.6) { P.sleep = true; P.v.set(0, 0, 0); P.w.set(0, 0, 0); P.life = 45; }
    } else P.sleepT = 0;
    return false;
  }

    // ================================================================= vehicle <-> debris contact
  // Vehicle = oriented box (centre, half-length along heading, half-width). Piece = sphere of radius ~rc.
  // Impulse is applied at the contact point (torque -> tumbling), reduced mass uses the real vehicle mass.
  const VB = { on: false, cx: 0, cz: 0, fx: 0, fz: 1, rx: 1, rz: 0, hl: 2.5, hw: 1.1, y0: 0, y1: 2.4 };
  const NO_DV = V3(), cN = V3(), cR = V3(), cV = V3(), cT = V3(), cJ = V3();
  const E_CONTACT = 0.15;

  function vehicleContact(P, vm) {
    const dx = P.p.x - VB.cx, dz = P.p.z - VB.cz;
    const Rb = VB.hl + VB.hw + P.rc + 0.5;
    if (dx * dx + dz * dz > Rb * Rb) return false;                       // broadphase
    axX.set(1, 0, 0).applyQuaternion(P.q); axY.set(0, 1, 0).applyQuaternion(P.q); axZ.set(0, 0, 1).applyQuaternion(P.q);
    const ey = P.h.x * Math.abs(axX.y) + P.h.y * Math.abs(axY.y) + P.h.z * Math.abs(axZ.y);
    if (P.p.y + ey < VB.y0 + 0.3 || P.p.y - ey > VB.y1) return false;    // flat sheets under 30 cm: wheels roll over them
    const rh = Math.min(P.rc, 1.6) * (P.plate ? 0.75 : 0.85);

    const lx = dx * VB.rx + dz * VB.rz, lz = dx * VB.fx + dz * VB.fz;    // piece in the vehicle frame
    let qx = clamp(lx, -VB.hw, VB.hw), qz = clamp(lz, -VB.hl, VB.hl);
    const ox = lx - qx, oz = lz - qz, d2 = ox * ox + oz * oz;
    if (d2 >= rh * rh) return false;
    let nlx, nlz, depth;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); nlx = ox / d; nlz = oz / d; depth = rh - d; }
    else {                                                               // centre inside the box: eject along the shallow axis
      const px = VB.hw - Math.abs(lx), pz = VB.hl - Math.abs(lz);
      if (px < pz) { nlx = Math.sign(lx) || 1; nlz = 0; qx = nlx * VB.hw; depth = px + rh; }
      else { nlz = Math.sign(lz) || 1; nlx = 0; qz = nlz * VB.hl; depth = pz + rh; }
    }
    const nx = nlx * VB.rx + nlz * VB.fx, nz = nlx * VB.rz + nlz * VB.fz;   // from vehicle toward piece
    const cpx = VB.cx + qx * VB.rx + qz * VB.fx, cpz = VB.cz + qx * VB.rz + qz * VB.fz;
    const cpy = clamp(VB.y0 + 0.6, P.p.y - ey, P.p.y + ey);              // bumper height
    cR.set(cpx - P.p.x, cpy - P.p.y, cpz - P.p.z);

    cV.crossVectors(P.w, cR).add(P.v).sub(vehV);                         // piece velocity at contact, relative to vehicle
    const vn = cV.x * nx + cV.z * nz;
    let dvx = 0, dvz = 0, sp = 0;
    if (vn < 0) {                                                        // approaching -> impulse
      cN.set(nx, 0, nz); cT.crossVectors(cR, cN);
      const den = 1 / P.m + 1 / vm + cT.lengthSq() / P.I;
      const jn = -(1 + E_CONTACT) * vn / den;
      P.v.addScaledVector(cN, jn / P.m);
      cJ.copy(cN).multiplyScalar(jn); cT.crossVectors(cR, cJ); P.w.addScaledVector(cT, 1 / P.I);
      if (P.w.lengthSq() > 900) P.w.setLength(30);
      dvx = -nx * jn / vm; dvz = -nz * jn / vm;
      const dl = Math.hypot(dvx, dvz); if (dl > 15) { dvx *= 15 / dl; dvz *= 15 / dl; }
      sp = -vn;
    }
    // positional correction split by inverse mass: light pieces slide out, heavy ones stop the vehicle
    const wp = (1 / P.m) / (1 / P.m + 1 / vm);
    P.p.x += nx * depth * wp; P.p.z += nz * depth * wp;
    let shx = -nx * depth * (1 - wp), shz = -nz * depth * (1 - wp);
    const sl = Math.hypot(shx, shz); if (sl > 0.35) { shx *= 0.35 / sl; shz *= 0.35 / sl; }
    onVehicleContact(dvx, dvz, shx, shz, sp, P.m);

    if (sp > 7 && P.hitT <= 0 && P.m > 0.8) {                            // hard hit: damage from reduced-mass KE
      onVehicleHit(0.5 * (P.m * vm / (P.m + vm)) * sp * sp, NO_DV, sp, P.m);   // velocity already applied above
      P.hitT = 0.5; dust(P.p, 0.4);
    }
    P.sleep = false; P.sleepT = 0; P.life = Math.max(P.life, 45);
    return true;
  }

  const vehC = V3(), vehV = V3();
  function stepAll(dt, any) {
    const veh = getVehicle(); let vm = 3000;
    if (veh) { vehC.copy(veh.position); vehC.y += 1; getVehicleVelocity(vehV); vm = getVehicleMass(); }
    VB.on = !!(veh && getVehicleBox && getVehicleBox(VB));
    const sub = dt > 0.05 ? 2 : 1, h = dt / sub;
    for (let i = pieces.length - 1; i >= 0; i--) {
      const P = pieces[i]; let dead = false;
      if (P.sleep) {
        if (VB.on && vehicleContact(P, vm)) { writePiece(P); continue; }   // touched: wakes up this frame
        stepPiece(P, h, any); P.life -= dt;
        if (P.life <= 0) dead = true; else if (P.life < 2) writePiece(P, P.life / 2);
      } else {
        for (let k = 0; k < sub && !dead; k++) dead = stepPiece(P, h, any);
        if (!dead) { P.age += dt; if (P.age > 120 || P.p.y < -30) dead = true; }
        if (!dead) {
          P.hitT -= dt;
          if (VB.on) vehicleContact(P, vm);
          else if (veh && P.hitT <= 0 && P.m > 0.8) {                    // debris → vehicle: KE + momentum transfer
            t1.copy(P.p).sub(vehC); const rad = 2.3 + P.rc * 0.6;
            if (t1.lengthSq() < rad * rad) {
              t2.copy(P.v).sub(vehV); const sp = t2.length();
              if (sp > 7) {
                onVehicleHit(0.5 * P.m * sp * sp, t2.clone().multiplyScalar(P.m / (vm + P.m)).clampLength(0, 25), sp, P.m);
                P.v.multiplyScalar(0.25).addScaledVector(t1.normalize(), 3); P.hitT = 0.5;
              }
            }
          }
          const sp2 = P.v.lengthSq();
          if (sp2 > 144 && P.m > 4) for (const rg of impactTargets) {         // debris → structure (impact fatigue)
            if (rg.collapsed || (rg === P.src && P.age < 1.5)) continue;
            const dx = P.p.x - rg.pos.x, dz = P.p.z - rg.pos.z, rad = rg.R + 1.5;
            if (dx * dx + dz * dz < rad * rad && P.p.y < rg.H + 1) {
              rg.fat = Math.min(0.4, rg.fat + 0.5 * P.m * sp2 / 90000);
              P.v.multiplyScalar(0.45); dust(P.p, 0.3); break;
            }
          }
          writePiece(P);
        }
      }
      if (dead) removePiece(i);
    }
    for (const k in bank) {
      const b = bank[k];
      if (b.matDirty) { b.mesh.instanceMatrix.needsUpdate = true; b.matDirty = false; }
      if (b.colorDirty && b.mesh.instanceColor) { b.mesh.instanceColor.needsUpdate = true; b.colorDirty = false; }
    }
  }

  // ================================================================= crops (persistent lodging map)
  const plots = []; let plotIdx = 0;
  function registerPlot(plot) {
    const mesh = plot.cropMesh; if (!mesh || !mesh.isInstancedMesh) return;
    const c = CROP[plot.crop] ?? CROP.fallow, full = plot.crop === 'meadow';
    const sx = full ? plot.width : plot.width - 6, sz = full ? plot.depth : plot.depth - 2.4;   // HEAD_X*2, HEAD_Z*2 from farm.js
    const N = 24, data = new Uint8Array(N * N * 2);
    const tex = new THREE.DataTexture(data, N, N, THREE.RGFormat, THREE.UnsignedByteType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.unpackAlignment = 1; tex.needsUpdate = true;
    const mat = mesh.material.clone();
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uLodge = { value: tex }; sh.uniforms.uPlotSize = { value: new THREE.Vector2(sx, sz) };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uLodge;\nuniform vec2 uPlotSize;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  mat3 im = mat3(instanceMatrix);
  float s2 = dot(im[0], im[0]);
  vec3 ip = instanceMatrix[3].xyz;
  vec2 lm = texture2D(uLodge, ip.xz / uPlotSize + 0.5).rg;
  float L = lm.r;
  if (L > 0.004 && s2 > 1e-8) {
    float lodge = min(1.0, L / 0.75);
    float strip = smoothstep(0.78, 1.0, L);
    float ang = lm.g * 6.2831853;
    vec2 d = vec2(cos(ang), sin(ang));
    float sc = sqrt(s2);
    float hy = max(position.y, 0.0) * sc;
    float th = min(lodge * (1.3 + 0.2 * fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453)), 1.5);
    vec3 wo = vec3(d.x * hy * sin(th), hy * (cos(th) - 1.0), d.y * hy * sin(th));
    transformed += (transpose(im) * wo) / s2;
    if (fract(sin(dot(ip.xz, vec2(39.3468, 11.135))) * 24634.6345) < strip) transformed *= 0.0;
  }
}
#endif`);
    };
    mat.customProgramCacheKey = () => 'cropLodge1';
    mesh.material = mat;
    const rot = plot.rotation;
    plots.push({ plot, N, data, tex, sx, sz, c, cs: Math.cos(rot), sn: Math.sin(rot), px: plot.center.x, pz: plot.center.y, r: Math.hypot(plot.width, plot.depth) / 2 });
  }
  function plotTick(P) {
    const tor = getTornadoes(); let near = false;
    for (const t of tor) { const R = P.r + t.outerRadius * 2.2; if ((t.group.position.x - P.px) ** 2 + (t.group.position.z - P.pz) ** 2 < R * R) { near = true; break; } }
    if (!near) return;
    const wf = 1 - 0.18 * clamp(getWetness(), 0, 1);                // wet soil → weaker root anchorage
    let changed = false;
    for (let j = 0; j < P.N; j++) for (let i = 0; i < P.N; i++) {
      const lx = ((i + 0.5) / P.N - 0.5) * P.sx, lz = ((j + 0.5) / P.N - 0.5) * P.sz;
      t1.set(P.px + lx * P.cs + lz * P.sn, 1.2, P.pz - lx * P.sn + lz * P.cs); windAt(t1, wind);
      const hv = Math.hypot(wind.x, wind.z); if (hv < 8) continue;
      const v = hv / wf, val = sstep(v, P.c.a, P.c.b) * 0.75 + sstep(v, 58, 88) * 0.25;
      const b = Math.round(val * 255), idx = (j * P.N + i) * 2;
      if (b > P.data[idx]) {
        P.data[idx] = b;
        let a = Math.atan2(wind.x * P.sn + wind.z * P.cs, wind.x * P.cs - wind.z * P.sn); if (a < 0) a += TAU;
        P.data[idx + 1] = Math.round(a / TAU * 255); changed = true;
      }
    }
    if (changed) P.tex.needsUpdate = true;
  }

  // ================================================================= buildings
  const rigs = [];
  const impactTargets = [];
  function buildCells(mesh, cat, seed) {
    const g = mesh.geometry, pos = g.attributes.position;
    if (!pos || g.index) return null;
    g.computeBoundingBox(); const bb = g.boundingBox, cs = CELL[cat] ?? 1.2;
    const bcx = (bb.min.x + bb.max.x) / 2, bcz = (bb.min.z + bb.max.z) / 2;
    const tri = (pos.count / 3) | 0, map = new Map(), byId = [], triCell = new Int32Array(tri).fill(-1);
    const A = V3(), B = V3(), C = V3(), e1 = V3(), e2 = V3(), n = V3();
    for (let t = 0; t < tri; t++) {
      A.fromBufferAttribute(pos, t * 3); B.fromBufferAttribute(pos, t * 3 + 1); C.fromBufferAttribute(pos, t * 3 + 2);
      n.crossVectors(e1.subVectors(B, A), e2.subVectors(C, A));
      const a2 = n.length(); if (a2 < 1e-8) continue; n.multiplyScalar(1 / a2);
      const cx = (A.x + B.x + C.x) / 3, cy = (A.y + B.y + C.y) / 3, cz = (A.z + B.z + C.z) / 3;
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      const nd = ax > ay && ax > az ? (n.x > 0 ? 0 : 1) : ay > az ? (n.y > 0 ? 2 : 3) : (n.z > 0 ? 4 : 5);
      const key = Math.floor(cx / cs) + ',' + Math.floor(cy / cs) + ',' + Math.floor(cz / cs) + ',' + nd;
      let c = map.get(key);
      if (!c) { c = { id: byId.length, area: 0, n: V3(), c: V3(), min: V3(1e9, 1e9, 1e9), max: V3(-1e9, -1e9, -1e9), mult: 1 }; map.set(key, c); byId.push(c); }
      const a = a2 * 0.5; c.area += a; c.n.addScaledVector(n, a); c.c.x += cx * a; c.c.y += cy * a; c.c.z += cz * a;
      c.min.min(A).min(B).min(C); c.max.max(A).max(B).max(C); triCell[t] = c.id;
    }
    for (const c of byId) {
      c.c.multiplyScalar(1 / c.area); const nl = c.n.length(); c.nrm = nl > 1e-4 ? c.n.clone().multiplyScalar(1 / nl) : V3(0, 1, 0);
      c.ext = c.max.clone().sub(c.min);
      let spawn;
      if (cat === 'roof') spawn = c.nrm.y > 0.25 && c.area > 0.4;
      else if (cat === 'wall' || cat === 'glass') spawn = Math.abs(c.nrm.y) < 0.7 && c.nrm.x * (c.c.x - bcx) + c.nrm.z * (c.c.z - bcz) > 0 && c.area > (cat === 'glass' ? 0.12 : 0.3);
      else spawn = Math.max(c.ext.x, c.ext.y, c.ext.z) > 0.3 && c.area > 0.05;
      c.spawn = spawn;
      let cap = 0.65 + 0.7 * hash1(seed + c.id * 7.31);                    // per-panel capacity scatter
      const edgeD = Math.min(c.c.x - bb.min.x, bb.max.x - c.c.x, c.c.z - bb.min.z, bb.max.z - c.c.z);
      if (cat === 'roof') { if (edgeD < 2) cap *= 0.7; if (c.c.y > bb.max.y - 0.6) cap *= 0.8; }   // eave/ridge suction zones
      else cap *= 1 - 0.15 * (c.c.y - bb.min.y) / (bb.max.y - bb.min.y + 1e-3);
      c.cap = cap;
    }
    const sorted = byId.slice().sort((a, b) => a.cap - b.cap);
    sorted.forEach((c, i) => { c.prio = (i + 0.5) / sorted.length; });
    const arr = new Float32Array(pos.count);
    for (let t = 0; t < tri; t++) { const c = triCell[t] >= 0 ? byId[triCell[t]] : null; const p = c ? c.prio : 2; arr[t * 3] = arr[t * 3 + 1] = arr[t * 3 + 2] = p; }
    g.setAttribute('aPanel', new THREE.BufferAttribute(arr, 1));
    return sorted;
  }

  function registerBuilding(rec) {
    const g = rec.object, kind = g.userData.farmKind || rec.farmKind || 'shed';
    const rig = { rec, g, kind, kc: KIND_CAP[kind] ?? 1, meshes: [], fat: 0, collapsed: false, pos: g.position,
      R: Math.max(g.userData.collisionHalfWidth || 8, g.userData.collisionHalfDepth || 8) * 1.1,
      hw: (g.userData.collisionHalfWidth || 8) * 0.8, hd: (g.userData.collisionHalfDepth || 8) * 0.8,
      H: g.userData.dimensions?.height ?? 8, pend: [], spin: null };
    let seed = rigs.length * 131 + 7, elig = 0;
    g.traverse(o => {
      if (!o.isMesh || !o.userData.part || o.userData.part[0] === 'ground') return;
      const [cat, color, mpa, plate] = o.userData.part;
      const cells = buildCells(o, cat, seed += 17); if (!cells) return;
      const uFail = { value: 0 }, src = o.material;
      o.material = PANEL_PATCH(src.clone(), uFail);
      o.customDepthMaterial = PANEL_PATCH(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), uFail);
      elig += cells.reduce((a, c) => a + (c.spawn ? 1 : 0), 0);
      rig.meshes.push({ mesh: o, src, cat, color, mpa, plate, cells, failed: 0, uFail });
    });
    const stride = Math.max(1, Math.ceil(elig / 100));                   // cap pieces/building, conserve mass
    for (const m of rig.meshes) { let k = 0; for (const c of m.cells) if (c.spawn) { if (k++ % stride === 0) c.mult = stride; else c.spawn = false; } }
    if (kind === 'silo' && g.userData.farmDims) {
      const d = g.userData.farmDims;
      rig.topple = { m: 35000, r: d.r, h: d.h, anchor: 300000, jit: 0.9 + 0.2 * hash1(seed), active: false, theta: 0, omega: 0, axis: V3(), baseQ: g.quaternion.clone() };
    }
    rec.farmRig = rig; rigs.push(rig); impactTargets.push(rig);
  }

  function spawnFromCell(rig, m, cell) {
    const g = rig.g; g.updateWorldMatrix(true, false);
    const p = cell.c.clone().applyMatrix4(g.matrixWorld), gq = g.getWorldQuaternion(new THREE.Quaternion());
    const col = new THREE.Color(m.color).multiplyScalar(0.85 + 0.3 * rnd());
    const o = { p, color: col, src: rig, spec: { color: [m.color] }, h: V3(), v: V3(), w: V3((rnd() - 0.5) * 3, (rnd() - 0.5) * 3, (rnd() - 0.5) * 3), mu: 0.55, e: 0.25 };
    const cat = m.cat;
    // farm-specific debris: tin roofing + board siding off barns and sheds, shingles off the farmhouse,
    // sheet-metal off silos and bins, framing lumber, spilled hay / grain
    o.shape = cat === 'roof' ? (rig.kind === 'house' ? 'shingle' : 'metal')
      : cat === 'wall' ? ((rig.kind === 'silo' || rig.kind === 'bin') ? 'metal' : 'siding')
      : cat === 'frame' ? 'plank' : cat === 'cargo' ? 'chunk' : 'box';
    if ((cat === 'roof' || cat === 'wall' || cat === 'glass') ) {
      const area = cell.area * cell.mult, s = Math.sqrt(area);
      o.h.set(clamp(s * 0.5 * (0.85 + 0.3 * rnd()), 0.12, 1.6), m.plate ? (cat === 'roof' ? 0.012 : 0.022) : 0.09, clamp(s * 0.5 * (0.85 + 0.3 * rnd()), 0.12, 1.6));
      o.m = Math.max(0.5, m.mpa * 4 * o.h.x * o.h.z);
      o.plate = !!m.plate;
      const qn = new THREE.Quaternion().setFromUnitVectors(UP, cell.nrm), roll = new THREE.Quaternion().setFromAxisAngle(UP, rnd() * TAU);
      o.q = gq.clone().multiply(qn).multiply(roll);
      o.vBreak = cat === 'glass' ? 5 : cat === 'roof' ? 1e9 : (m.plate ? 30 : 18);
      o.vanish = cat === 'glass';
      t1.copy(cell.nrm).applyQuaternion(gq); o.v.copy(t1).multiplyScalar(1.2);
    } else {
      o.h.set(clamp(cell.ext.x / 2, 0.03, 1.4), clamp(cell.ext.y / 2, 0.03, 1.4), clamp(cell.ext.z / 2, 0.03, 1.4));
      o.m = Math.max(0.5, (cat === 'cargo' ? 140 : 450) * 8 * o.h.x * o.h.y * o.h.z);
      o.q = gq.clone(); o.vBreak = cat === 'cargo' ? 1e9 : 25;
    }
    windAt(p, wind); o.v.addScaledVector(wind, rig.collapsed ? 0.1 : 0.25); o.v.y += 1.5 + rnd() * 2.5;
    if (rig.spin) { t2.copy(rig.spin.axis).multiplyScalar(rig.spin.w); t3.copy(p).sub(rig.pos); o.v.add(t4.crossVectors(t2, t3)); }
    addPiece(o);
  }
  function flushPend(rig, max) { let n = 0; while (rig.pend.length && n++ < max) { const [m, c] = rig.pend.pop(); spawnFromCell(rig, m, c); } }

  function collapse(rig) {
    rig.collapsed = true; rig.rec.destroyed = true;
    for (const m of rig.meshes) { for (let i = m.failed; i < m.cells.length; i++) if (m.cells[i].spawn) rig.pend.push([m, m.cells[i]]); m.failed = m.cells.length; m.uFail.value = 1.1; }
    dust(rig.pos, 1); flushPend(rig, 60);
  }

  function tickBuilding(rig, dt) {
    if (rig.collapsed) return;
    const tor = getTornadoes(); let near = false, dp = 0;
    const g = rig.g;
    for (const t of tor) {
      const dx = g.position.x - t.group.position.x, dz = g.position.z - t.group.position.z, d = Math.hypot(dx, dz);
      if (d < t.outerRadius * 2.5 + rig.R) near = true;
      // Rankine pressure deficit (×0.6): sealed buildings see outward load on roof/walls
      const R = Math.max(t.coreRadius, 1), vm = (t.evolutionWindMS ?? t.class.windMS) * (t.lifecycleStrength ?? 1);
      dp += 0.6 * (d < R ? RHO * vm * vm * (1 - 0.5 * (d / R) ** 2) : 0.5 * RHO * vm * vm * (R / d) ** 2);
    }
    if (!near) return;
    // peak wind over 5 sample points around the roof line
    let qH = 0, qT = 0;
    for (const [ox, oz] of [[0, 0], [rig.hw, rig.hd], [-rig.hw, rig.hd], [rig.hw, -rig.hd], [-rig.hw, -rig.hd]]) {
      t1.set(g.position.x + ox, g.position.y + rig.H * 0.65, g.position.z + oz); windAt(t1, wind);
      const h = Math.hypot(wind.x, wind.z), a = wind.length();
      qH = Math.max(qH, 0.5 * RHO * h * h); qT = Math.max(qT, 0.5 * RHO * a * a);
    }
    let nR = 0, fR = 0, nW = 0, fW = 0, nF = 0, fF = 0;
    for (const m of rig.meshes) {
      const N = m.cells.length;
      if (m.cat === 'roof') { nR += N; fR += m.failed; } else if (m.cat === 'frame') { nF += N; fF += m.failed; }
      else if (m.cat !== 'cargo') { nW += N; fW += m.failed; }
    }
    const roofF = nR ? fR / nR : 0, wallF = nW ? fW / nW : 0, frameF = nF ? fF / nF : 0;
    const inFac = 1 + 0.55 * clamp(wallF * 2, 0, 1);                      // internal pressurisation after breach
    const dpEff = dp * (1 - clamp(wallF * 3, 0, 1));                      // venting equalises the pressure deficit
    const ratio = qT * CP.roof * inFac / (CAP.roof * rig.kc);
    if (ratio > 0.4) rig.fat = Math.min(0.4, rig.fat + dt * 0.02 * ratio * ratio);   // Miner-style fatigue
    for (const m of rig.meshes) {
      let cap = CAP[m.cat] * rig.kc * (1 - rig.fat), L;
      if (m.cat === 'roof') L = qT * CP.roof * inFac + dpEff;
      else if (m.cat === 'frame') { L = qH * CP.frame * (1 + 0.6 * roofF); cap *= 1 - 0.3 * wallF; }
      else if (m.cat === 'cargo') L = qH * CP.cargo;
      else { L = qH * CP[m.cat] + dpEff * 0.5; cap *= 1 - 0.35 * roofF; }   // roof gone → less lateral bracing
      const N = m.cells.length;
      while (m.failed < N && m.cells[m.failed].cap * cap < L) { const c = m.cells[m.failed++]; if (c.spawn) rig.pend.push([m, c]); }
      m.uFail.value = m.failed / N;
    }
    if ((roofF > 0.65 && (wallF > 0.5 || frameF > 0.35)) || wallF > 0.8 || frameF > 0.6) { collapse(rig); return; }

    const T = rig.topple;                                                  // tower silo: inverted pendulum
    if (T) {
      t1.set(g.position.x, rig.H * 0.6, g.position.z); windAt(t1, wind);
      const vh = Math.hypot(wind.x, wind.z), Mw = 0.5 * RHO * vh * vh * 0.7 * (2 * T.r * T.h) * (T.h * 0.5);
      if (!T.active && vh > 5 && Mw > (T.m * G * T.r + T.anchor) * (1 - rig.fat * 0.8) * T.jit) {
        T.active = true; T.axis.set(wind.z / vh, 0, -wind.x / vh); T.theta = 0.01; T.omega = 0;
      }
      if (T.active) {
        const I = T.m * T.h * T.h / 3, h = dt / 3;
        for (let i = 0; i < 3; i++) {
          T.omega += (Mw * Math.cos(T.theta) + T.m * G * T.h * 0.5 * Math.sin(T.theta)) / I * h;
          T.omega *= 1 - 0.1 * h; T.theta += T.omega * h;
        }
        g.quaternion.copy(T.baseQ).premultiply(_q.setFromAxisAngle(T.axis, T.theta));
        if (T.theta > 1.05) {                                              // buckles: shatter with ω×r velocity
          g.updateWorldMatrix(true, false);
          rig.spin = { axis: T.axis.clone(), w: T.omega };
          collapse(rig); g.quaternion.copy(T.baseQ); return;
        }
      }
    }
    flushPend(rig, 80);
  }

  // ================================================================= props
  const props = [];
  function adoptProp(rec) {
    const o = rec.object; o.updateWorldMatrix(true, false); o.getWorldPosition(t1);
    rec.wx = t1.x; rec.wz = t1.z; rec.spec = { ...PROP.misc, ...(PROP[o.userData.tag] || {}) }; props.push(rec);
  }
  function localBox(o) {
    _box.makeEmpty();
    for (const c of o.children) if (c.geometry) { if (!c.geometry.boundingBox) c.geometry.computeBoundingBox(); _box.union(c.geometry.boundingBox); }
    return _box;
  }
  function initProp(rec) {
    const o = rec.object, sp = rec.spec; o.updateWorldMatrix(true, true);
    const size = new THREE.Box3().setFromObject(o).getSize(V3());
    const L = Math.max(size.x, size.z), H = Math.max(size.y, 0.3), W = Math.max(Math.min(size.x, size.z), 0.15);
    const m = sp.lin ? sp.lin * L : sp.m, anchor = sp.anchorLin ? sp.anchorLin * L : (sp.anchor || 0);
    const A = L * H * sp.fill, Mr = m * G * W * 0.5 + anchor;
    const qOver = Mr / (sp.cd * A * 0.55 * H), qSlide = ((sp.mu ?? 0.6) * m * G + anchor / Math.max(H, 1)) / (sp.cd * A), qLift = m * G / (0.6 * size.x * size.z + 1e-3);
    rec.qFail = Math.min(qOver, qSlide, qLift) * (0.85 + 0.4 * hash1(rec.wx * 0.1 + rec.wz)); rec.fat = 0; rec.H = H; rec.mass = m;
  }
  function launchProp(rec) {
    const o = rec.object, sp = rec.spec;
    rec.done = rec.destroyed = true;
    if (rec.farmFeature) rec.farmFeature.destroyed = true;
    for (const c of rec.farmColliders || []) c.destroyed = true;
    o.updateWorldMatrix(true, true);
    const box = localBox(o).clone(), sc = o.getWorldScale(t1).x, q = o.getWorldQuaternion(new THREE.Quaternion());
    const cLocal = box.getCenter(V3()), half = box.getSize(V3()).multiplyScalar(0.5 * sc), center = o.localToWorld(cLocal.clone());
    windAt(center, wind); const m = rec.mass;
    dust(center, 0.8);
    if (sp.mode === 'fly') {
      scene.attach(o); o.visible = true;
      addPiece({ p: center, q: o.quaternion.clone(), v: wind.clone().multiplyScalar(0.2).add(V3(0, 1, 0)), w: V3((rnd() - 0.5) * 2, (rnd() - 0.5) * 2, (rnd() - 0.5) * 2),
        h: half, m, cd: sp.cd, mu: sp.mu ?? 0.6, e: sp.e ?? 0.2, vBreak: sp.vBreak ?? 30, vis: o, cOff: cLocal.multiplyScalar(sc), spec: sp,
        color: new THREE.Color(0xffffff), life: 60 });
    } else {
      o.removeFromParent();
      fragmentBox(center, q, half, m, sp, wind.clone().multiplyScalar(sp.mode === 'shatter' ? 0.45 : 0.15), sp.mode === 'shatter' ? 5 : 1.5);
    }
  }
  function tickProps(dt) {
    const tor = getTornadoes();
    for (const rec of props) {
      if (rec.done) continue;
      let near = false;
      for (const t of tor) { const R = t.outerRadius * 2.2; if ((rec.wx - t.group.position.x) ** 2 + (rec.wz - t.group.position.z) ** 2 < R * R) { near = true; break; } }
      if (!near) continue;
      if (rec.qFail === undefined) initProp(rec);
      t1.set(rec.wx, 1.5 + rec.H * 0.3, rec.wz); windAt(t1, wind);
      const q = 0.5 * RHO * wind.lengthSq(), eff = rec.qFail * (1 - rec.fat);
      if (q > 0.6 * eff) rec.fat = Math.min(0.35, rec.fat + dt * 0.1 * (q / eff) ** 2 * 0.1);
      if (q > eff) launchProp(rec);
    }
  }

  // ================================================================= public
  let accB = 0, accP = 0, accC = 0;
  function update(dt) {
    clock += dt;
    const any = getTornadoes().length > 0;
    if (any) {
      accB += dt; if (accB >= 0.08) { for (const r of rigs) tickBuilding(r, accB); accB = 0; }
      accP += dt; if (accP >= 0.12) { tickProps(accP); accP = 0; }
      accC += dt; if (accC >= 0.06 && plots.length) { for (let n = 0; n < 2; n++) plotTick(plots[plotIdx++ % plots.length]); accC = 0; }
    }
    for (const r of rigs) for (const m of r.meshes)                         // keep day/night emissive sync with the shared source material
      if (m.src.emissive && m.mesh.material.emissiveIntensity !== m.src.emissiveIntensity) m.mesh.material.emissiveIntensity = m.src.emissiveIntensity;
    for (const r of rigs) if (r.pend.length) flushPend(r, 30);
    stepAll(dt, any);
  }
  function adopt(structures) {
    for (const s of structures) {
      if (s.type === 'farmPlot' && s.farmPlot) registerPlot(s.farmPlot);
      else if (s.type === 'farmProp' && s.object) adoptProp(s);
      else if (s.type === 'building' && s.cityId === 'farm') registerBuilding(s);
    }
  }
  return {
    adopt, update, setEnabled, stats: () => ({ pieces: pieces.length, rigs: rigs.length, props: props.length, plots: plots.length }),
    engine: { windAt, addPiece, fragmentBox, dust, impactTargets }
  };
}