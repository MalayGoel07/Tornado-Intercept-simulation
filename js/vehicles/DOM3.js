// =====================================================================================
//  DOM3 (Dominator 3) - built from the reference photos, structured like DIV (div.js)
//
//  Low blunt faceted nose with stacked Super-Duty headlamp blocks at both corners, raised ridge
//  hood with red V trim, big raked windshield + sun visor, three-window cab, chrome tow mirrors,
//  tumblehome armoured doors with "DOMINATOR 3" side lettering, bottom hover-lip, chamfered tail,
//  yellow sensor mast + instrument head on the roof.
//
//  DEPLOY: NO armour. The body lowers (main.js does that on `devDeploymentBody`, same as DIV)
//  and two hydraulic ground spikes drop out of the underbody between centre and front.
//
//  Same contract as DIV: group.userData.devDeploymentBody / devDeploymentArmor / divRig,
//  wheels use the same userData as addDivWheel.
// =====================================================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ----- tunables -------------------------------------------------------------------
const DM_PAD_REACH = 0.15;                 // body-local y of the ground once the body has lowered (== DEV_DEPLOY_LOWER_DISTANCE)
const DM_YB = 0.26;                        // hull bottom height. Raise it if you want more of the spikes visible when deployed
const DM_WHEEL_R = 0.62, DM_WHEEL_W = 0.5, DM_WHEEL_X = 1.15;
const DM_AXLES = [-2.5, 2.4];
const DM_SPIKE_X = 0.62, DM_SPIKE_Z = -1.45;           // between centre (z~0.15) and front (z=-4.0)
const DM_SPIKE_STOW_Y = 0.55;                          // tip height when stowed (inside the hull)
const DM_SPIKE_DEPLOY_Y = DM_PAD_REACH - 0.12;         // tip height when planted (bites 0.12 into the ground)
const DM_SPONSORS = { front: 'RESTOREX', badge: 'CAMPBELL SCIENTIFIC', team: ['PRAIRIE', 'STORM', 'CHASERS'] };

const _dE = new THREE.Euler(), _dQ = new THREE.Quaternion(), _dOne = new THREE.Vector3(1, 1, 1), _dUp = new THREE.Vector3(0, 1, 0);
const _dmColA = new THREE.Color(), _dmColB = new THREE.Color();
const _dm3Rigs = [];
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// Scale tunables - edit these to tweak DOM3 vehicle dimensions
const DOM3_SCALE_X = 1.0;  // Width (X axis)
const DOM3_SCALE_Y = 1.3;  // Height (Y axis)
const DOM3_SCALE_Z = 1;  // Length (Z axis)

// ---------------------------------------------------------------- hull stations
//            z      yb     wb    wl    yl    ws    ys    wt    yt
const DM_ST = [
  [-4.00, DM_YB, 0.95, 1.03, 0.56, 1.00, 0.95, 0.74, 1.10],   // blunt nose face
  [-3.55, DM_YB, 1.40, 1.47, 0.58, 1.42, 1.02, 1.22, 1.18],   // nose facets widen (headlamp blocks sit here)
  [-2.40, DM_YB, 1.53, 1.58, 0.60, 1.50, 1.10, 1.26, 1.30],   // end of hood
  [-2.22, DM_YB, 1.53, 1.58, 0.60, 1.50, 1.12, 1.22, 1.36],   // windshield base
  [-1.05, DM_YB, 1.53, 1.58, 0.60, 1.46, 1.32, 1.02, 2.06],   // raked windshield top / cab roof front
  [1.30, DM_YB, 1.53, 1.58, 0.60, 1.44, 1.38, 1.00, 2.10],    // cab roof rear (roof starts to fall here)
  [2.30, DM_YB, 1.52, 1.57, 0.60, 1.42, 1.36, 0.96, 1.76],    // steep rake begins
  [3.40, DM_YB, 1.46, 1.52, 0.59, 1.30, 1.22, 0.78, 1.36],    // body narrows toward the tail
  [4.50, DM_YB + 0.02, 1.20, 1.27, 0.56, 1.02, 0.90, 0.52, 1.00]   // low, narrow tail face  // chamfered tail
];
const DM_K = ['yb', 'wb', 'wl', 'yl', 'ws', 'ys', 'wt', 'yt'];
function dmSt(z, key) {
  const k = DM_K.indexOf(key) + 1, t = DM_ST;
  if (z <= t[0][0]) return t[0][k];
  for (let i = 0; i < t.length - 1; i++) {
    if (z <= t[i + 1][0]) {
      const dz = t[i + 1][0] - t[i][0];
      const f = dz < 1e-6 ? 1 : (z - t[i][0]) / dz;
      return t[i][k] + (t[i + 1][k] - t[i][k]) * f;
    }
  }
  return t[t.length - 1][k];
}
// A bottom edge, B top of lower side, C shoulder, D roof edge
function dmPt(z, name, s = 1) {
  const g = (k) => dmSt(z, k);
  if (name === 'A') return V3(s * g('wb'), g('yb'), z);
  if (name === 'B') return V3(s * g('wl'), g('yl'), z);
  if (name === 'C') return V3(s * g('ws'), g('ys'), z);
  return V3(s * g('wt'), g('yt'), z);
}
const dmSidePt = (z, from, to, t, s) => dmPt(z, from, s).lerp(dmPt(z, to, s), t);
const dmRoofPt = (z, u) => V3(dmSt(z, 'wt') * u, dmSt(z, 'yt'), z);
const hy = (z) => dmSt(z, 'yt');

function dmLoftGeometry() {
  const ringOf = (r) => {
    const [z, yb, wb, wl, yl, ws, ys, wt, yt] = r;
    const R = [[wb, yb], [wl, yl], [ws, ys], [wt, yt]];
    return [...R, ...R.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => V3(x, y, z));
  };
  const rings = DM_ST.map(ringOf);
  const n = rings[0].length;
  const verts = [];
  const pushTri = (a, b, c, dirOrMid, isDir) => {
    const nrm = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
    const test = isDir ? dirOrMid : a.clone().add(b).add(c).multiplyScalar(1 / 3).sub(dirOrMid);
    if (nrm.dot(test) < 0) { const t = b; b = c; c = t; }
    verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    const mid = V3(0, (DM_ST[i][1] + DM_ST[i + 1][8]) / 2, (DM_ST[i][0] + DM_ST[i + 1][0]) / 2);
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      pushTri(a[j], a[k], b[k], mid, false);
      pushTri(a[j], b[k], b[j], mid, false);
    }
  }
  for (const [ring, dir] of [[rings[0], V3(0, 0, -1)], [rings[rings.length - 1], V3(0, 0, 1)]]) {
    const c = ring.reduce((acc, p) => acc.add(p), V3(0, 0, 0)).multiplyScalar(1 / ring.length);
    for (let k = 0; k < n; k++) pushTri(c, ring[k], ring[(k + 1) % n], dir, true);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.computeVertexNormals();
  const p = g.attributes.position, nm = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(nm.getX(i)), ay = Math.abs(nm.getY(i)), az = Math.abs(nm.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else if (ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u * 0.35; uv[i * 2 + 1] = v * 0.35;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---------------------------------------------------------------- batching kit
function dmMat4(p, r) {
  _dE.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0);
  _dQ.setFromEuler(_dE);
  return new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), _dQ, _dOne);
}
function dmKit(parent) {
  const buckets = new Map();
  const K = {};
  const push = (mat, g) => { if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat).push(g); };
  K.geo = (geo, mat, p = [0, 0, 0], r = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(dmMat4(p, r));
    for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
    push(mat, g);
  };
  K.box = (w, h, d, mat, p, r) => K.geo(new THREE.BoxGeometry(w, h, d), mat, p, r);
  K.rbox = (w, h, d, mat, p, r, rad = 0.03) => K.geo(new RoundedBoxGeometry(w, h, d, 2, Math.max(0.004, Math.min(rad, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002))), mat, p, r);
  K.cyl = (rt, rb, h, seg, mat, p, r) => K.geo(new THREE.CylinderGeometry(rt, rb, h, seg), mat, p, r);
  K.sph = (rad, mat, p) => K.geo(new THREE.SphereGeometry(rad, 12, 8), mat, p);
  K.bar = (a, b, rad, mat, seg = 6) => {
    const d = b.clone().sub(a), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_dUp, d.normalize());
    const g = new THREE.CylinderGeometry(rad, rad, len, seg).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, _dOne));
    push(mat, g);
  };
  K.bolt = (p, dir, mat) => {
    const q = new THREE.Quaternion().setFromUnitVectors(_dUp, dir.clone().normalize());
    const g = new THREE.CylinderGeometry(0.02, 0.02, 0.025, 6).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, _dOne));
    push(mat, g);
  };
  // thick plate lying on a surface: corners a,b,c,d (c may equal d for a triangle), offset along the normal facing `hint`
  K.slab = (a, b, c, d, thick, mat, hint) => {
    let pts = [a, b, c, d];
    const n = new THREE.Vector3().crossVectors(b.clone().sub(a), d.clone().sub(a)).normalize();
    if (n.dot(hint) < 0) { pts = [a, d, c, b]; n.negate(); }
    const low = pts.map((p) => p.clone().addScaledVector(n, -0.004));
    const high = pts.map((p) => p.clone().addScaledVector(n, thick));
    const v = [];
    const tri = (p, q, r) => v.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
    tri(high[0], high[1], high[2]); tri(high[0], high[2], high[3]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tri(low[i], low[j], high[j]); tri(low[i], high[j], high[i]); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
    push(mat, g);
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
function dmCanvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// weathered black armour: hail dents, rain streaks, dust, scratches, panel seams
function dmHullTexture() {
  return dmCanvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#25272b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.07})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    for (let i = 0; i < 70; i++) {          // hail dents
      const x = Math.random() * w, y = Math.random() * h, r = 2 + Math.random() * 5;
      const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
      gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(0.7, 'rgba(60,64,70,0.25)'); gr.addColorStop(1, 'rgba(120,125,130,0.0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 24; i++) { g.fillStyle = `rgba(150,140,120,${0.04 + Math.random() * 0.08})`; g.fillRect(Math.random() * w, Math.random() * h * 0.5, 1 + Math.random() * 2, 40 + Math.random() * 150); }   // dusty rain streaks
    for (let i = 0; i < 12; i++) { g.fillStyle = `rgba(120,80,45,${0.05 + Math.random() * 0.08})`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 3 + Math.random() * 12, 2 + Math.random() * 6, 0, 0, Math.PI * 2); g.fill(); }
    for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(200,205,210,0.22)'; g.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 28, 1); }
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1; g.strokeRect(4, 4, w - 8, h - 8);
  }, true);
}
function dmGrilleTexture() {
  return dmCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#050607'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2b3036'; g.lineWidth = 2;
    for (let i = -h; i < w + h; i += 12) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke(); g.beginPath(); g.moveTo(i + h, 0); g.lineTo(i, h); g.stroke(); }
  }, true);
}
function dmDecalMat(w, h, draw) {
  const tex = dmCanvasTex(w, h, (g) => { g.clearRect(0, 0, w, h); draw(g, w, h); });
  return new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.55, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}
const DM_FONT = '900 {S}px Impact, "Arial Black", Arial, sans-serif';

// ---------------------------------------------------------------- materials
let _dmMats = null;
function dmMaterials() {
  if (_dmMats) return _dmMats;
  const grain = dmCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 90 + Math.random() * 90 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
  }, true);
  grain.repeat.set(3, 3);
  const steel = (color, metal, rough) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: 0.15, clearcoatRoughness: 0.5 });
    m.bumpMap = grain; m.bumpScale = 0.35;
    return m;
  };
  const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
  const hull = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: dmHullTexture(), metalness: 0.5, roughness: 0.55, clearcoat: 0.1, clearcoatRoughness: 0.6 });
  hull.bumpMap = grain; hull.bumpScale = 0.4;
  const hood = new THREE.MeshPhysicalMaterial({ color: 0x15171a, metalness: 0.6, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  hood.bumpMap = grain; hood.bumpScale = 0.2;
  const lamp = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 1.6, roughness: 0.3 });
  lamp.userData.domLamp = true;
  const grilleTex = dmGrilleTexture(); grilleTex.repeat.set(2, 2);
  _dmMats = {
    hull, hood,
    plate: steel(0x2a2d31, 0.65, 0.42),
    plateDark: steel(0x121416, 0.7, 0.4),
    hard: steel(0x6b7076, 0.9, 0.3),
    grille: new THREE.MeshStandardMaterial({ map: grilleTex, roughness: 0.6, metalness: 0.5 }),
    lamp,
    redGlow: new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2a1a, emissiveIntensity: 1.4, roughness: 0.3 }),
    amber: new THREE.MeshStandardMaterial({ color: 0x402000, emissive: 0xff9a1a, emissiveIntensity: 1.5, roughness: 0.3 }),
    yellow: std(0xe0b62d, 0.2, 0.5),
    steel: std(0x9aa1a6, 0.85, 0.32),
    darkSteel: std(0x3a4045, 0.8, 0.4),
    chrome: std(0xd5d8da, 0.95, 0.16),
    glass: new THREE.MeshStandardMaterial({ color: 0x0b1c28, metalness: 0.4, roughness: 0.06, transparent: true, opacity: 0.8 }),
    head: new THREE.MeshStandardMaterial({ color: 0xfff2c9, emissive: 0xffe9a0, emissiveIntensity: 0.9, roughness: 0.2 }),
    tail: Object.assign(new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.3 }), { userData: { vehicleTailLight: true, vehicleTailBaseIntensity: 1.3 } }),
    tire: std(0x0b0c0d, 0, 0.95),
    tread: std(0x1a1c1e, 0, 1),
    rim: std(0x9aa1a6, 0.9, 0.3, { side: THREE.DoubleSide }),
    disc: std(0x555b60, 0.9, 0.4),
    // decals
    decalName: dmDecalMat(1024, 256, (g, w, h) => {
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.font = DM_FONT.replace('{S}', 170);
      g.shadowColor = '#ff2a1a'; g.shadowBlur = 24; g.lineWidth = 9; g.strokeStyle = '#ff3b2c';
      g.strokeText('DOMINATOR', w * 0.46, h * 0.54);
      g.shadowBlur = 0; g.fillStyle = '#2a0a0c'; g.fillText('DOMINATOR', w * 0.46, h * 0.54);
      g.font = DM_FONT.replace('{S}', 150);
      g.shadowBlur = 18; g.lineWidth = 8; g.strokeText('3', w * 0.93, h * 0.4);
      g.shadowBlur = 0; g.fillText('3', w * 0.93, h * 0.4);
    }),
    decalFront: dmDecalMat(512, 128, (g, w, h) => {
      g.strokeStyle = '#e8261c'; g.lineWidth = 12; g.beginPath(); g.arc(64, 64, 42, 0.5, Math.PI * 2 - 0.2); g.stroke();
      g.fillStyle = '#e8261c'; g.font = DM_FONT.replace('{S}', 70); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('R', 64, 68);
      g.font = DM_FONT.replace('{S}', 72); g.textAlign = 'left'; g.lineWidth = 8; g.strokeStyle = '#000'; g.strokeText(DM_SPONSORS.front, 126, 68);
      g.fillStyle = '#ffffff'; g.fillText(DM_SPONSORS.front, 126, 68);
    }),
    decalTeam: dmDecalMat(256, 448, (g, w, h) => {
      g.fillStyle = '#d8231c'; g.beginPath(); g.moveTo(128, 20); g.lineTo(170, 90); g.lineTo(236, 80); g.lineTo(190, 140); g.lineTo(210, 200); g.lineTo(128, 170); g.lineTo(46, 200); g.lineTo(66, 140); g.lineTo(20, 80); g.lineTo(86, 90); g.closePath(); g.fill();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = DM_FONT.replace('{S}', 58);
      DM_SPONSORS.team.forEach((t, i) => g.fillText(t, 128, 270 + i * 62));
    }),
    decalBadge: dmDecalMat(256, 64, (g, w, h) => {
      g.fillStyle = '#16191c'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8a9096'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
      g.fillStyle = '#dfe3e6'; g.font = '700 22px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(DM_SPONSORS.badge, w / 2, h / 2 + 1);
    })
  };
  return _dmMats;
}

// ---------------------------------------------------------------- wheels (same userData contract as addDivWheel)
const _dmWheelGeo = new Map();
function dmWheelGeometries(r, w) {
  const key = r.toFixed(3) + '_' + w.toFixed(3);
  let d = _dmWheelGeo.get(key);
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
  _dmWheelGeo.set(key, d);
  return d;
}
function addDom3Wheel(group, x, y, z, r, w, scale) {
  const D = dmMaterials();
  const steer = new THREE.Group();
  steer.position.set(x, y, z);
  const spin = new THREE.Group();
  steer.add(spin);
  const g = dmWheelGeometries(r, w);
  for (const [geo, mat] of [[g.tire, D.tire], [g.tread, D.tread], [g.rim, D.rim], [g.disc, D.disc]]) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    spin.add(m);
  }
  Object.assign(steer.userData, { suspensionBaseY: y, suspensionRadius: r, spin, spinRadius: r * scale, isFront: z < 0, isVehicleWheel: true });
  group.add(steer);
  return steer;
}

// ---------------------------------------------------------------- body + rig
function buildDom3Body(group, addRotatingBeacon, ground) {
  const PI = Math.PI;
  const D = dmMaterials();
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'devBody';
  bodyGroup.position.y = ground;      // body-local y = 0 is the road surface; main.js lowers this group on deploy
  group.add(bodyGroup);
  const root = new THREE.Group();
  root.name = 'dom3Body';
  bodyGroup.add(root);
  const K = dmKit(root);

  // rig keeps DIV's field names (all empty except spikes) so DIV-side code never crashes on it
  const rig = {
    spikes: [], skirts: [], outriggers: [], rollers: [], plow: null, spades: [],
    mast: null, radar: null, glowMats: [], lampMats: [], spin: 0, blink: 0, t: 0, mastT: 0, root: group, seen: false
  };
  const mount = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const decalOn = (mat, w, h, pos, n) => {
    const nn = n.clone().normalize();
    const x = new THREE.Vector3().crossVectors(_dUp, nn).normalize();
    const y = new THREE.Vector3().crossVectors(nn, x);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.copy(pos).addScaledVector(nn, 0.012);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, nn));
    root.add(m);
    return m;
  };
  const sideN = (s) => V3(s * 0.983, 0.18, 0).normalize();        // B->C tumblehome door panel
  const lowN = (s) => V3(s * 0.99, 0.14, 0).normalize();          // A->B lower skirt
  const upperSideN = (s) => V3(s * 0.87, 0.49, 0).normalize();    // C->D window band
  const sp = (z, t, s) => dmSidePt(z, 'B', 'C', t, s);
  const spUpper = (z, t, s) => dmSidePt(z, 'C', 'D', t, s);

  // ---------- hull ----------
  K.geo(dmLoftGeometry(), D.hull);

  // ---------- hood: raised centre ridge, two sloped panels, end gussets, red V trim ----------
  {
    const zf = -3.85, zb = -2.45, rise = 0.14;
    const e = (z, s) => V3(s * dmSt(z, 'wt') * 0.9, hy(z), z);
    const r = (z) => V3(0, hy(z) + rise, z);
    for (const s of [-1, 1]) K.slab(e(zf, s), e(zb, s), r(zb), r(zf), 0.03, D.hood, V3(s * 0.4, 1, 0));
    K.slab(e(zf, -1), e(zf, 1), r(zf), r(zf), 0.03, D.hood, V3(0, 0, -1));
    K.slab(e(zb, -1), e(zb, 1), r(zb), r(zb), 0.03, D.hood, V3(0, 0, 1));
    for (const s of [-1, 1]) {
      K.bar(V3(0, hy(-2.55) + rise + 0.02, -2.55), V3(s * 0.86, hy(-3.7) + 0.045, -3.7), 0.016, D.redGlow);
      for (let z = -3.8; z <= -2.5; z += 0.325) K.bolt([s * dmSt(z, 'wt') * 0.9, hy(z) + 0.03, z], _dUp, D.steel);
    }
  }

  // ---------- nose: front face, headlamp blocks, grilles, fog lamps, markers ----------
  decalOn(D.decalFront, 0.95, 0.24, V3(-0.15, 0.52, -4.0), V3(0, 0, -1));
  for (const s of [-1, 1]) {
    K.rbox(0.78, 0.34, 0.05, D.plateDark, [s * 0.46, 0.82, -4.03], null, 0.02);
    K.box(0.68, 0.26, 0.012, D.grille, [s * 0.46, 0.82, -4.062]);
    K.rbox(0.26, 0.22, 0.06, D.plateDark, [s * 0.74, 0.5, -4.04], null, 0.02);          // fog lamp pods
    K.rbox(0.18, 0.14, 0.02, D.glass, [s * 0.74, 0.5, -4.075], null, 0.01);
    K.rbox(0.1, 0.45, 0.1, D.plateDark, [s * 0.99, 0.76, -3.98], null, 0.02);           // nose corner guards
    K.box(0.08, 0.12, 0.2, D.tail, [s * 0.5, 0.33, -4.08]);   // tow hooks (red)
    // stacked Super-Duty headlamp block on the 45 deg facet
    const nrm = V3(s * 0.74, 0, -0.67), c = V3(s * 1.24, 0.8, -3.78), ry = -s * 0.84;
    K.rbox(0.56, 0.56, 0.1, D.plateDark, [c.x, c.y, c.z], [0, ry, 0], 0.03);
    for (const dy of [0.13, -0.13]) {
      const p = c.clone().addScaledVector(nrm, 0.06); p.y += dy;
      K.rbox(0.44, 0.2, 0.05, D.chrome, [p.x, p.y, p.z], [0, ry, 0], 0.02);
      const q = p.clone().addScaledVector(nrm, 0.02);
      K.rbox(0.38, 0.15, 0.03, D.head, [q.x, q.y, q.z], [0, ry, 0], 0.015);
    }
    // amber side marker on the front quarter
    K.rbox(0.05, 0.08, 0.16, D.amber, [s * 1.58, 0.72, -3.2], null, 0.015);
  }
  K.rbox(1.9, 0.07, 0.1, D.plateDark, [0, 0.34, -4.04], null, 0.02);                   // chin rail
  K.bar(V3(-0.9, 0.3, -4.06), V3(0.9, 0.3, -4.06), 0.012, D.redGlow);

  // ---------- bottom hover-lip (static, hides the tyres), with a bay for the spikes ----------
  {
    const lipH = 0.1;
    const run = (zs) => {
      for (let i = 0; i < zs.length - 1; i++) for (const s of [-1, 1]) {
        const a = dmPt(zs[i], 'A', s), b = dmPt(zs[i + 1], 'A', s);
        K.slab(a, b, b.clone().setY(b.y - lipH), a.clone().setY(a.y - lipH), 0.03, D.plateDark, V3(s, 0, 0));
      }
    };
    run([-4.0, -3.55, -2.4, -2.22, -1.9]);        // front section
    run([-1.0, 1.3, 2.3, 3.4, 4.5]); 
    K.slab(V3(-dmSt(-4.0, 'wb'), DM_YB, -4.0), V3(dmSt(-4.0, 'wb'), DM_YB, -4.0), V3(dmSt(-4.0, 'wb'), DM_YB - lipH, -4.0), V3(-dmSt(-4.0, 'wb'), DM_YB - lipH, -4.0), 0.03, D.plateDark, V3(0, 0, -1));
    K.slab(V3(-dmSt(4.5, 'wb'), DM_YB + 0.02, 4.5), V3(dmSt(4.5, 'wb'), DM_YB + 0.02, 4.5), V3(dmSt(4.5, 'wb'), DM_YB - lipH + 0.02, 4.5), V3(-dmSt(4.5, 'wb'), DM_YB - lipH + 0.02, 4.5), 0.03, D.plateDark, V3(0, 0, 1));
  }

  // ---------- cab: raked windshield, frame, visor, wipers ----------
  {
    const uu = 0.9, z0 = -2.2, z1 = -1.1;
    const a = dmRoofPt(z0, uu).setX(-dmSt(z0, 'wt') * uu), b = dmRoofPt(z0, uu);
    const c = dmRoofPt(z1, uu), d = dmRoofPt(z1, uu).setX(-dmSt(z1, 'wt') * uu);
    const hint = V3(0, 0.86, -0.515);
    K.slab(a, b, c, d, 0.03, D.glass, hint);
    const off = (p) => p.clone().addScaledVector(hint, 0.035);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.04, D.plateDark);
    K.bar(off(a.clone().lerp(b, 0.5)), off(d.clone().lerp(c, 0.5)), 0.03, D.plateDark);
    K.rbox(1.9, 0.04, 0.32, D.plateDark, [0, 2.07, -1.27], [-0.54, 0, 0], 0.015);       // sun visor
    for (const s of [-1, 1]) K.bar(V3(s * 0.78, 1.47, -2.12), V3(s * 0.12, 1.59, -1.92), 0.012, D.plateDark);   // wipers
  }

  // ---------- sides ----------
  for (const s of [-1, 1]) {
    const n = upperSideN(s), nl = sideN(s), nb = lowN(s);
    // three-window cab
    for (const [z0, z1] of [[-1.75, -0.8], [-0.7, 0.35], [0.5, 1.05]]) {
      const a = spUpper(z0, 0.2, s), b = spUpper(z1, 0.2, s), c = spUpper(z1, 0.8, s), d = spUpper(z0, 0.8, s);
      K.slab(a, b, c, d, 0.03, D.glass, n);
      const off = (p) => p.clone().addScaledVector(n, 0.035);
      for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.035, D.plateDark);
    }
    // triangular rear quarter window (follows the falling roofline)
    {
      const a = spUpper(1.2, 0.2, s), b = spUpper(2.6, 0.2, s), c = spUpper(1.2, 0.85, s), d = c;
      K.slab(a, b, c, d, 0.03, D.glass, n);
      const off = (p) => p.clone().addScaledVector(n, 0.035);
      for (const [p, q] of [[a, b], [b, c], [c, a]]) K.bar(off(p), off(q), 0.035, D.plateDark);
    }
    // door seams, handles, vents
    for (const z of [-0.78, 0.42, 1.55, 3.0]) {
      K.bar(dmPt(z, 'A', s).addScaledVector(nb, 0.012), dmPt(z, 'B', s).addScaledVector(nb, 0.012), 0.013, D.plateDark);
      K.bar(dmPt(z, 'B', s).addScaledVector(nl, 0.012), dmPt(z, 'C', s).addScaledVector(nl, 0.012), 0.013, D.plateDark);
    }
    for (const z of [-0.9, 0.3]) { const p = sp(z, 0.93, s); K.rbox(0.05, 0.05, 0.2, D.chrome, [p.x + s * 0.035, p.y, z], null, 0.012); }
    for (const z of [-0.5, 0.7]) {
      const p = dmSidePt(z, 'A', 'B', 0.55, s).addScaledVector(nb, 0.01);
      K.rbox(0.05, 0.16, 0.28, D.plateDark, [p.x, p.y, p.z], null, 0.01);                 // lower vents
    }
    for (let z = -3.5; z <= 3.9; z += 0.35) { const p = dmSidePt(z, 'A', 'B', 0.12, s).addScaledVector(nb, 0.018); K.bolt([p.x, p.y, p.z], nb, D.steel); }
    // chrome tow mirror: twin arms + big housing + amber repeater
    const m0 = sp(-1.95, 0.85, s), mx = m0.x + s * 0.5;
    K.bar(m0.clone().add(V3(0, 0.1, 0)), V3(mx, m0.y + 0.28, -2.0), 0.022, D.plateDark);
    K.bar(m0.clone().add(V3(0, -0.05, 0)), V3(mx, m0.y + 0.1, -2.0), 0.022, D.plateDark);
    K.rbox(0.12, 0.52, 0.3, D.chrome, [mx, m0.y + 0.26, -2.0], null, 0.04);
    K.rbox(0.03, 0.4, 0.22, D.glass, [mx + s * 0.07, m0.y + 0.26, -2.0], null, 0.01);
    K.rbox(0.06, 0.05, 0.1, D.amber, [mx, m0.y + 0.55, -1.98], null, 0.01);
    // roof rails + low roof edge lamp strip
    K.bar(V3(s * (dmSt(-1.0, 'wt') - 0.02), hy(-1.0) + 0.02, -1.0), V3(s * (dmSt(3.0, 'wt') - 0.02), hy(3.0) + 0.02, 3.0), 0.018, D.plateDark);
  }

  // ---------- decals on the armoured doors ----------
  for (const s of [-1, 1]) {
    decalOn(D.decalName, 2.5, 0.625, sp(-0.15, 0.5, s), sideN(s));
    decalOn(D.decalTeam, 0.4, 0.7, sp(2.45, 0.5, s), sideN(s));
    decalOn(D.decalBadge, 0.5, 0.125, dmSidePt(-1.95, 'B', 'C', 0.2, s), sideN(s));
  }

  // ---------- roof ----------
  for (const x of [-0.5, 0.5]) K.bar(V3(x, hy(-0.9) + 0.012, -0.9), V3(x, hy(1.2) + 0.012, 1.2), 0.012, D.plateDark);
  for (const x of [-0.4, 0, 0.4]) K.sph(0.03, D.lamp, [x, hy(-1.0) + 0.02, -1.0]);    // red roof LEDs
  {   // skylight
    const a = V3(-0.55, hy(0.1), 0.1), b = V3(0.55, hy(0.1), 0.1), c = V3(0.55, hy(1.1), 1.1), d = V3(-0.55, hy(1.1), 1.1);
    K.slab(a, b, c, d, 0.02, D.glass, V3(0, 1, 0));
  }
  K.rbox(0.5, 0.22, 0.3, D.plateDark, [0, 2.2, -0.9], null, 0.03);                      // windshield-header camera
  K.cyl(0.07, 0.07, 0.1, 12, D.glass, [0, 2.2, -1.07], [PI / 2, 0, 0]);
  {   // sensor mast: tower + instrument head + twin yellow rods
    const z0 = 0.6, yR = hy(z0);
    K.rbox(0.7, 0.06, 0.6, D.plateDark, [0, yR + 0.03, z0], null, 0.02);
    K.rbox(0.34, 0.5, 0.3, D.plateDark, [0, yR + 0.31, z0], null, 0.03);
    K.rbox(0.44, 0.2, 0.34, D.plate, [0, yR + 0.66, z0], null, 0.03);
    for (const x of [-0.11, 0.11]) {
      K.bar(V3(x, yR + 0.76, z0), V3(x, yR + 1.75, z0), 0.028, D.yellow, 8);
      K.rbox(0.07, 0.07, 0.07, D.plateDark, [x, yR + 1.77, z0], null, 0.015);
      K.bar(V3(x - 0.17, yR + 1.55, z0), V3(x + 0.17, yR + 1.55, z0), 0.014, D.yellow);
    }
    K.bar(V3(0.28, yR, z0 - 0.15), V3(0.28, yR + 1.1, z0 - 0.15), 0.01, D.steel, 5);
  }
  {   // rear roof pods + post
    const z = 1.95, y = hy(z);
    K.rbox(0.6, 0.04, 0.7, D.plateDark, [0, y + 0.02, z], null, 0.015);
    for (const x of [-0.17, 0.17]) K.cyl(0.07, 0.07, 0.5, 10, D.plate, [x, y + 0.11, z], [PI / 2, 0, 0]);
    const zp = 2.8, yp = hy(zp);
    K.bar(V3(0, yp, zp), V3(0, yp + 0.4, zp), 0.02, D.darkSteel);
    K.bar(V3(-0.2, yp + 0.32, zp), V3(0.2, yp + 0.32, zp), 0.012, D.steel);
  }
  // whip antennas: front-left fender (behind the mirror) and rear roof
  K.bar(V3(-1.2, 1.38, -2.1), V3(-1.2, 3.1, -2.1), 0.012, D.chrome, 5);
  K.cyl(0.05, 0.07, 0.1, 8, D.plateDark, [-1.2, 1.4, -2.1]);
  K.bar(V3(0.85, hy(1.0), 1.0), V3(0.85, hy(1.0) + 1.2, 1.0), 0.01, D.steel, 5);
  // ---------- rear: raked tail (triangular side profile) ----------
  {
    const zT = 4.5;
    // raked rear glass lying on the sloping roof
    const uu = 0.8, z0 = 3.0, z1 = 4.35;
    const a = dmRoofPt(z0, -uu), b = dmRoofPt(z0, uu), c = dmRoofPt(z1, uu), d = dmRoofPt(z1, -uu);
    const hint = V3(0, 0.94, 0.34);
    K.slab(a, b, c, d, 0.03, D.glass, hint);
    const off = (p) => p.clone().addScaledVector(hint, 0.035);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.04, D.plateDark);
    K.bar(off(a.clone().lerp(d, 0.5)), off(b.clone().lerp(c, 0.5)), 0.03, D.plateDark);
    K.rbox(1.7, 0.04, 0.26, D.plateDark, [0, hy(3.0) + 0.02, 3.0], [0.34, 0, 0], 0.015);   // rear visor lip
    for (const x of [-0.45, 0, 0.45]) K.sph(0.03, D.lamp, [x, hy(4.4) + 0.03, 4.4]);          // red roof-edge LEDs

    // vertical tail face
    K.rbox(1.8, 0.62, 0.05, D.plate, [0, 0.62, zT + 0.03], null, 0.03);
    K.box(0.03, 0.62, 0.02, D.plateDark, [0, 0.62, zT + 0.06]);
    for (const s of [-1, 1]) {
      K.rbox(0.22, 0.16, 0.06, D.plateDark, [s * 0.78, 0.8, zT + 0.05], null, 0.02);        // tail-lamp housings
      K.rbox(0.16, 0.1, 0.03, D.tail, [s * 0.78, 0.8, zT + 0.09], null, 0.012);
      K.rbox(0.1, 0.06, 0.03, D.amber, [s * 0.78, 0.66, zT + 0.09], null, 0.01);
      for (const y of [0.5, 0.75]) for (const x of [0.3, 0.55]) K.bolt([s * x, y, zT + 0.06], V3(0, 0, 1), D.steel);
    }
    K.rbox(0.3, 0.14, 0.02, D.chrome, [0, 0.5, zT + 0.07], null, 0.01);                       // plate recess
    K.bar(V3(-0.5, 0.93, zT + 0.04), V3(0.5, 0.93, zT + 0.04), 0.014, D.redGlow);
    // bumper + hitch
    K.rbox(1.9, 0.16, 0.2, D.plateDark, [0, 0.34, zT + 0.07], null, 0.04);
    K.box(0.22, 0.2, 0.36, D.darkSteel, [0, 0.32, zT + 0.3]);
  }

  // ---------- underbody ----------
  K.rbox(1.5, 0.04, 2.0, D.plateDark, [0, DM_YB - 0.01, 0.9], null, 0.01);
  K.rbox(1.5, 0.04, 1.2, D.plateDark, [0, DM_YB - 0.01, -3.0], null, 0.01);
  K.flush();

  // =====================================================================
  //  DEPLOY RIG: two ground spikes, nothing else
  // =====================================================================
  for (const s of [-1, 1]) {
    const x = s * DM_SPIKE_X, z = DM_SPIKE_Z;
    const H = dmKit(root);                                                           // fixed sleeve collar + status ring
    H.cyl(0.19, 0.21, 0.07, 16, D.plateDark, [x, DM_YB + 0.0, z]);
    H.geo(new THREE.TorusGeometry(0.175, 0.014, 6, 20), D.lamp, [x, DM_YB - 0.036, z], [PI / 2, 0, 0]);
    H.flush();
    const pv = mount(root, x, DM_SPIKE_STOW_Y, z);                                   // origin = spike tip
    const P = dmKit(pv);
    P.geo(new THREE.ConeGeometry(0.13, 0.5, 12), D.hard, [0, 0.25, 0], [PI, 0, 0]);  // apex down
    P.cyl(0.15, 0.15, 0.07, 12, D.darkSteel, [0, 0.5, 0]);
    P.cyl(0.085, 0.085, 0.6, 12, D.chrome, [0, 0.8, 0]);
    for (const y of [0.62, 0.8, 0.98]) P.cyl(0.105, 0.105, 0.03, 12, D.darkSteel, [0, y, 0]);
    P.flush();
    rig.spikes.push({ pivot: pv, s });
  }

  // ---------- roof LEDs / spike rings are flagged lamp materials (registered after cloning) ----------
  return { bodyGroup, rig };
}

// ---------------------------------------------------------------- deployment animation
export function deployDom3Rig(rig, progress) {
  if (!rig) return;
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  const spikeT = THREE.MathUtils.smoothstep(p, 0.3, 0.8);
  rig.t = p;
  for (const k of rig.spikes) k.pivot.position.y = THREE.MathUtils.lerp(DM_SPIKE_STOW_Y, DM_SPIKE_DEPLOY_Y, spikeT);
  _dmColA.setHex(0xff2020);
  _dmColB.setHex(0x30ff60);
  _dmColA.lerp(_dmColB, p);
  for (const m of rig.lampMats) m.emissive.copy(_dmColA);
}
// call this instead of deployDevArmor for a DOM3 (armor.userData.divRig is the DOM3 rig)
export function deployDom3Armor(armor, progress) {
  if (armor && armor.userData) deployDom3Rig(armor.userData.divRig, progress);
}

// lamps flash while the spikes are moving; call once per frame
export function updateDom3Rigs(dt) {
  for (let i = _dm3Rigs.length - 1; i >= 0; i--) {
    const rig = _dm3Rigs[i];
    if (rig.root.parent) rig.seen = true;
    else if (rig.seen) { _dm3Rigs.splice(i, 1); continue; }   // vehicle removed from the scene
    rig.blink += dt;
    const busy = rig.t > 0.01 && rig.t < 0.99;
    const flash = busy ? (Math.sin(rig.blink * 14) > 0 ? 3.2 : 0.2) : 1.6;
    for (const m of rig.lampMats) m.emissiveIntensity = flash;
  }
}

// every instance gets its own materials
function dmCloneMaterials(root) {
  const cache = new Map();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const wasArray = Array.isArray(obj.material);
    const cloned = (wasArray ? obj.material : [obj.material]).map((mat) => {
      let c = cache.get(mat);
      if (!c) { c = mat.clone(); c.userData.domLamp = !!mat.userData.domLamp; cache.set(mat, c); }
      return c;
    });
    obj.material = wasArray ? cloned : cloned[0];
  });
}

// ---------------------------------------------------------------- public builder (same signature as buildDevInterceptor)
export function buildDominator3(group, addRotatingBeacon, opts = {}) {
  const buildOpts = addRotatingBeacon && typeof addRotatingBeacon === 'object' ? addRotatingBeacon : opts;
  const beaconAdder = typeof addRotatingBeacon === 'function' ? addRotatingBeacon : () => {};
  const ground = typeof buildOpts.ground === 'number' ? buildOpts.ground : 0.08;
  const GROUP_SCALE = typeof buildOpts.scale === 'number' ? buildOpts.scale : 1.15;

  const { bodyGroup, rig } = buildDom3Body(group, beaconAdder, ground);
  for (const z of DM_AXLES) for (const s of [-1, 1]) {
    addDom3Wheel(group, s * DM_WHEEL_X, ground + DM_WHEEL_R, z, DM_WHEEL_R, DM_WHEEL_W, GROUP_SCALE);
  }
  // main.js expects an "armor" object with .visible/.position; DOM3 has no armour, it only carries the rig
  const armor = new THREE.Group();
  armor.name = 'devDeploymentArmor';
  armor.userData.divRig = rig;
  armor.userData.dom3Rig = rig;
  group.add(armor);

  group.scale.set(DOM3_SCALE_X, DOM3_SCALE_Y, DOM3_SCALE_Z);

  group.userData.devDeploymentBody = bodyGroup;
  group.userData.devDeploymentArmor = armor;
  group.userData.divRig = rig;
  group.userData.vehicleType = 'DOM3';
  dmCloneMaterials(group);
  group.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (m.userData.domLamp && !rig.lampMats.includes(m)) rig.lampMats.push(m);
    }
  });
  _dm3Rigs.push(rig);
  deployDom3Rig(rig, 0);
  return group;
}
