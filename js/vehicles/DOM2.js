// =====================================================================================
//  DOM2 (Dominator 2) - built from the reference photos, same contract as DOM3 (dom3.js) / DIV
//
//  Low, wide, hover-skirted sedan-style hull. Dark maroon weathered body panels, black "fuzzy"
//  armour-carpet nose and lower skirt, maroon rectangular fender plates, a domed black nose with
//  mesh grille, swoopy corner headlamps, two white LED light bars (hood edge + nose face),
//  four-door cab with round black mirrors and white "TORNADO HUNT.NET" door stickers,
//  clear glass dome on the roof + white sensor pods + tall wind-monitor mast + whip antennas.
//
//  DEPLOY: no armour. The body lowers (main.js does that on `devDeploymentBody`) and two hydraulic
//  ground spikes drop out of the underbody between centre and front.
//
//  Contract: group.userData.devDeploymentBody / devDeploymentArmor / divRig,
//  wheels use the same userData as addDivWheel / addDom3Wheel.
// =====================================================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ----- tunables -------------------------------------------------------------------
const DM_PAD_REACH = 0.15;                 // body-local y of the ground once the body has lowered (== DEV_DEPLOY_LOWER_DISTANCE)
const DM_YB = 0.26;                        // hull bottom height
const DM_WHEEL_R = 0.62, DM_WHEEL_W = 0.5, DM_WHEEL_X = 1.15;
const DM_AXLES = [-2.5, 2.4];
const DM_SPIKE_X = 0.62, DM_SPIKE_Z = -1.45;
const DM_SPIKE_STOW_Y = 0.55;
const DM_SPIKE_DEPLOY_Y = DM_PAD_REACH - 0.12;
const DM_STICKER = { top: 'TORNADO', bottom: 'HUNT.NET' };

// Scale tunables - edit these to tweak DOM2 vehicle dimensions
const DOM2_SCALE_X = 1.0;  // Width (X axis)
const DOM2_SCALE_Y = 1.35; // Height (Y axis)
const DOM2_SCALE_Z = 1.0;  // Length (Z axis)

const _dE = new THREE.Euler(), _dQ = new THREE.Quaternion(), _dOne = new THREE.Vector3(1, 1, 1), _dUp = new THREE.Vector3(0, 1, 0);
const _dmColA = new THREE.Color(), _dmColB = new THREE.Color();
const _dm2Rigs = [];
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- hull stations
//            z      yb     wb    wl    yl    ws    ys    wt    yt
const DM_ST = [
  [-4.00, DM_YB, 1.00, 1.08, 0.55, 1.02, 0.85, 0.80, 0.94],   // rounded blunt nose face
  [-3.50, DM_YB, 1.40, 1.47, 0.58, 1.42, 0.92, 1.05, 1.02],   // nose bulges out (headlamps sit on this facet)
  [-2.60, DM_YB, 1.55, 1.61, 0.60, 1.54, 1.02, 1.30, 1.16],   // end of hood / front fender
  [-2.00, DM_YB, 1.56, 1.62, 0.62, 1.53, 1.06, 1.26, 1.24],   // windshield base
  [-0.90, DM_YB, 1.56, 1.62, 0.62, 1.48, 1.10, 1.04, 1.84],   // windshield top / roof front
  [1.00, DM_YB, 1.56, 1.62, 0.62, 1.44, 1.12, 1.00, 1.86],    // roof rear
  [2.20, DM_YB, 1.55, 1.61, 0.62, 1.38, 1.06, 0.90, 1.58],    // rear glass slope
  [3.40, DM_YB, 1.46, 1.52, 0.60, 1.20, 0.96, 0.72, 1.18],    // tail narrows
  [4.40, DM_YB + 0.02, 1.16, 1.23, 0.57, 0.95, 0.85, 0.55, 0.92]   // low rounded tail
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
// A bottom edge, B top of lower skirt, C shoulder/beltline, D roof edge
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
    for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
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
    // world-projected UVs so textured slabs (fuzz / panels) actually show their texture
    const p = g.attributes.position, nm = g.attributes.normal;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(nm.getX(i)), ay = Math.abs(nm.getY(i)), az = Math.abs(nm.getZ(i));
      let u, w;
      if (ax >= ay && ax >= az) { u = p.getZ(i); w = p.getY(i); }
      else if (ay >= az) { u = p.getX(i); w = p.getZ(i); }
      else { u = p.getX(i); w = p.getY(i); }
      uv[i * 2] = u * 0.35; uv[i * 2 + 1] = w * 0.35;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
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
// weathered maroon body paint: faded patches, hail dents, rain streaks, dust, scratches, panel seams
function dmBodyTexture(base, seam = true) {
  return dmCanvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,200,180' : '0,0,0'},${0.03 + Math.random() * 0.05})`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 20 + Math.random() * 60, 12 + Math.random() * 40, Math.random() * 3, 0, Math.PI * 2); g.fill(); }
    for (let i = 0; i < 2200; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.07})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    for (let i = 0; i < 70; i++) {          // hail dents
      const x = Math.random() * w, y = Math.random() * h, r = 2 + Math.random() * 5;
      const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
      gr.addColorStop(0, 'rgba(0,0,0,0.4)'); gr.addColorStop(0.7, 'rgba(90,50,50,0.2)'); gr.addColorStop(1, 'rgba(150,110,110,0.0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 24; i++) { g.fillStyle = `rgba(170,150,130,${0.04 + Math.random() * 0.08})`; g.fillRect(Math.random() * w, Math.random() * h * 0.5, 1 + Math.random() * 2, 40 + Math.random() * 150); }
    for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(210,205,200,0.2)'; g.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 28, 1); }
    if (seam) { g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1; g.strokeRect(4, 4, w - 8, h - 8); }
  }, true);
}
// black carpet-like "fuzzy" armour on the nose and skirt
function dmFuzzTexture() {
  return dmCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#0b0c0d'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4200; i++) { const v = 25 + Math.random() * 70 | 0; g.fillStyle = `rgba(${v},${v},${v + 2},${0.25 + Math.random() * 0.4})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 1.5, 1 + Math.random() * 2); }
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(140,130,120,${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 3 + Math.random() * 4); }
  }, true);
}
function dmGrilleTexture() {
  return dmCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#050607'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2b3036'; g.lineWidth = 2;
    for (let i = 0; i <= w; i += 10) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); }
    for (let j = 0; j <= h; j += 10) { g.beginPath(); g.moveTo(0, j); g.lineTo(w, j); g.stroke(); }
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
  const hull = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: dmBodyTexture('#4a191c'), metalness: 0.25, roughness: 0.62, clearcoat: 0.08, clearcoatRoughness: 0.7 });
  hull.bumpMap = grain; hull.bumpScale = 0.4;
  const panel = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: dmBodyTexture('#6a2826'), metalness: 0.15, roughness: 0.75 });
  panel.bumpMap = grain; panel.bumpScale = 0.5;
  const fuzzTex = dmFuzzTexture();
  const fuzz = new THREE.MeshStandardMaterial({ color: 0xffffff, map: fuzzTex, roughness: 1, metalness: 0 });
  fuzz.bumpMap = fuzzTex; fuzz.bumpScale = 1.2;
  const lamp = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 1.6, roughness: 0.3 });
  lamp.userData.domLamp = true;
  const grilleTex = dmGrilleTexture(); grilleTex.repeat.set(3, 2);
  _dmMats = {
    hull, panel, fuzz,
    plate: steel(0x2a2d31, 0.65, 0.42),
    plateDark: steel(0x121416, 0.7, 0.4),
    hard: steel(0x6b7076, 0.9, 0.3),
    grille: new THREE.MeshStandardMaterial({ map: grilleTex, roughness: 0.6, metalness: 0.5 }),
    lamp,
    amber: new THREE.MeshStandardMaterial({ color: 0x402000, emissive: 0xff9a1a, emissiveIntensity: 1.5, roughness: 0.3 }),
    ledWhite: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 1.6, roughness: 0.2 }),
    yellow: std(0xe0b62d, 0.2, 0.5),
    white: std(0xe9ebec, 0.1, 0.45),
    steel: std(0x9aa1a6, 0.85, 0.32),
    darkSteel: std(0x3a4045, 0.8, 0.4),
    chrome: std(0xd5d8da, 0.95, 0.16),
    glass: new THREE.MeshStandardMaterial({ color: 0x0b1c28, metalness: 0.4, roughness: 0.06, transparent: true, opacity: 0.8 }),
    dome: new THREE.MeshStandardMaterial({ color: 0xcfdde4, metalness: 0.3, roughness: 0.05, transparent: true, opacity: 0.5, side: THREE.DoubleSide }),
    lens: new THREE.MeshStandardMaterial({ color: 0xb9c0c5, emissive: 0xfff0c0, emissiveIntensity: 0.35, metalness: 0.3, roughness: 0.12 }),
    tail: Object.assign(new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.3 }), { userData: { vehicleTailLight: true, vehicleTailBaseIntensity: 1.3 } }),
    tire: std(0x0b0c0d, 0, 0.95),
    tread: std(0x1a1c1e, 0, 1),
    rim: std(0x9aa1a6, 0.9, 0.3, { side: THREE.DoubleSide }),
    disc: std(0x555b60, 0.9, 0.4),
    // white door sticker with swirl logo
    decalSticker: dmDecalMat(256, 288, (g, w, h) => {
      g.fillStyle = '#f2f2f0'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#999'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
      g.fillStyle = '#16191c'; g.beginPath(); g.arc(58, 70, 40, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#ffffff'; g.lineWidth = 8; g.beginPath(); g.arc(58, 70, 22, 0.4, Math.PI * 1.7); g.stroke();
      g.fillStyle = '#16191c'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = DM_FONT.replace('{S}', 44); g.fillText(DM_STICKER.top, 150, 150, 220);
      g.font = DM_FONT.replace('{S}', 44); g.fillText(DM_STICKER.bottom, 128, 205, 220);
      g.strokeStyle = '#cc2a22'; g.lineWidth = 5; g.beginPath(); g.moveTo(24, 240); g.lineTo(232, 240); g.stroke();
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
function addDom2Wheel(group, x, y, z, r, w, scale) {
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
function buildDom2Body(group, addRotatingBeacon, ground) {
  const PI = Math.PI;
  const D = dmMaterials();
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'devBody';
  bodyGroup.position.y = ground;      // body-local y = 0 is the road surface; main.js lowers this group on deploy
  group.add(bodyGroup);
  const root = new THREE.Group();
  root.name = 'dom2Body';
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
  const sideN = (s) => V3(s * 0.96, 0.28, 0).normalize();         // B->C door panel
  const lowN = (s) => V3(s * 0.99, -0.16, 0).normalize();         // A->B lower skirt
  const upperSideN = (s) => V3(s * 0.86, 0.51, 0).normalize();    // C->D window band
  const sp = (z, t, s) => dmSidePt(z, 'B', 'C', t, s);
  const spUpper = (z, t, s) => dmSidePt(z, 'C', 'D', t, s);
  // overlay band on the side surface between two stations
  const band = (z0, z1, from, to, t0, t1, s, mat, th) =>
    K.slab(dmSidePt(z0, from, to, t0, s), dmSidePt(z1, from, to, t0, s), dmSidePt(z1, from, to, t1, s), dmSidePt(z0, from, to, t1, s), th, mat, V3(s, 0.3, 0));

  // ---------- hull (maroon) ----------
  K.geo(dmLoftGeometry(), D.hull);

  // ---------- black fuzzy nose: wraps the front face, corner facets and front fenders ----------
  {
    for (const [z0, z1] of [[-4.0, -3.5], [-3.5, -2.6]]) for (const s of [-1, 1]) {
      band(z0, z1, 'A', 'B', 0, 1, s, D.fuzz, 0.035);
      band(z0, z1, 'B', 'C', 0, 1, s, D.fuzz, 0.035);
      band(z0, z1, 'C', 'D', 0, 1, s, D.fuzz, 0.035);
    }
    const z = -4.0, hint = V3(0, 0, -1);
    const q = (n1, n2) => K.slab(dmPt(z, n1, -1), dmPt(z, n1, 1), dmPt(z, n2, 1), dmPt(z, n2, -1), 0.035, D.fuzz, hint);
    q('A', 'B'); q('B', 'C'); q('C', 'D');
    // black skirt along the rest of the body
    const zs = [-2.6, -2.0, -0.9, 1.0, 2.2, 3.4, 4.4];
    for (let i = 0; i < zs.length - 1; i++) for (const s of [-1, 1]) band(zs[i], zs[i + 1], 'A', 'B', 0, 1, s, D.fuzz, 0.035);
    // rear lower face black
    const zr = 4.4, hr = V3(0, 0, 1);
    K.slab(dmPt(zr, 'A', -1), dmPt(zr, 'A', 1), dmPt(zr, 'B', 1), dmPt(zr, 'B', -1), 0.035, D.fuzz, hr);
    // maroon rectangular plates on the front fenders (sit on top of the black)
    for (const s of [-1, 1]) band(-3.25, -2.15, 'B', 'C', 0.06, 0.96, s, D.panel, 0.06);
  }

  // ---------- nose details: grille, light bars, headlamps, fog lamps, markers ----------
  for (const s of [-1, 1]) {
    // corner headlamp on the 45 deg facet
    const nrm = V3(s * 0.8, 0, -0.6), c = V3(s * 1.235, 0.7, -3.75), ry = -s * 0.93;
    K.rbox(0.58, 0.36, 0.08, D.plateDark, [c.x, c.y, c.z], [0, ry, 0], 0.04);
    const p = c.clone().addScaledVector(nrm, 0.04);
    K.rbox(0.5, 0.28, 0.04, D.lens, [p.x, p.y, p.z], [0, ry, 0], 0.03);
    const p2 = c.clone().addScaledVector(nrm, 0.062); p2.y += 0.02;
    K.rbox(0.36, 0.1, 0.012, D.head ?? D.lens, [p2.x, p2.y, p2.z], [0, ry, 0], 0.008);
    // lower fog / driving lamp
    const f = V3(s * 1.1, 0.4, -3.88);
    K.rbox(0.34, 0.15, 0.06, D.plateDark, [f.x, f.y, f.z], [0, ry * 0.8, 0], 0.03);
    K.rbox(0.28, 0.1, 0.03, D.lens, [f.x - s * 0.005, f.y, f.z - 0.035], [0, ry * 0.8, 0], 0.02);
    // amber side marker low on the front quarter
    const m = dmSidePt(-3.15, 'A', 'B', 0.55, s).addScaledVector(lowN(s), 0.045);
    K.rbox(0.05, 0.1, 0.2, D.amber, [m.x, m.y, m.z], null, 0.015);
    // tow hooks
    K.box(0.08, 0.1, 0.2, D.tail, [s * 0.5, 0.3, -4.1]);
  }
  // mesh grille
  K.rbox(1.05, 0.46, 0.05, D.plateDark, [0, 0.52, -4.04], null, 0.03);
  K.box(0.95, 0.38, 0.012, D.grille, [0, 0.52, -4.075]);
  // upper nose light bar (on the nose face above the grille)
  const lightBar = (w, pos, rot) => {
    K.rbox(w, 0.1, 0.06, D.plateDark, pos, rot, 0.02);
    const n = Math.round(w / 0.1);
    for (let i = 0; i < n; i++) {
      const lx = -w / 2 + (i + 0.5) * (w / n);
      K.box(w / n * 0.7, 0.05, 0.02, D.ledWhite, [pos[0] + lx, pos[1], pos[2] - 0.035]);
    }
  };
  lightBar(1.3, [0, 0.9, -4.06], null);
  // hood-edge light bar with side brackets
  lightBar(1.55, [0, hy(-3.55) + 0.1, -3.55], null);
  for (const s of [-1, 1]) K.bar(V3(s * 0.7, hy(-3.55), -3.55), V3(s * 0.7, hy(-3.55) + 0.07, -3.55), 0.015, D.plateDark);

  // ---------- bottom hover-lip (static, hides the tyres) ----------
  {
    const lipH = 0.12;
    const zs = DM_ST.map((r) => r[0]);
    for (let i = 0; i < zs.length - 1; i++) for (const s of [-1, 1]) {
      const a = dmPt(zs[i], 'A', s), b = dmPt(zs[i + 1], 'A', s);
      K.slab(a, b, b.clone().setY(b.y - lipH), a.clone().setY(a.y - lipH), 0.035, D.fuzz, V3(s, 0, 0));
    }
    K.slab(V3(-dmSt(-4.0, 'wb'), DM_YB, -4.0), V3(dmSt(-4.0, 'wb'), DM_YB, -4.0), V3(dmSt(-4.0, 'wb'), DM_YB - lipH, -4.0), V3(-dmSt(-4.0, 'wb'), DM_YB - lipH, -4.0), 0.035, D.fuzz, V3(0, 0, -1));
    K.slab(V3(-dmSt(4.4, 'wb'), DM_YB + 0.02, 4.4), V3(dmSt(4.4, 'wb'), DM_YB + 0.02, 4.4), V3(dmSt(4.4, 'wb'), DM_YB - lipH + 0.02, 4.4), V3(-dmSt(4.4, 'wb'), DM_YB - lipH + 0.02, 4.4), 0.035, D.fuzz, V3(0, 0, 1));
  }

  // ---------- cab: raked windshield, frame, wipers ----------
  {
    const uu = 0.92, z0 = -1.95, z1 = -0.95;
    const a = dmRoofPt(z0, uu).setX(-dmSt(z0, 'wt') * uu), b = dmRoofPt(z0, uu);
    const c = dmRoofPt(z1, uu), d = dmRoofPt(z1, uu).setX(-dmSt(z1, 'wt') * uu);
    const hint = V3(0, 0.89, -0.45);
    K.slab(a, b, c, d, 0.03, D.glass, hint);
    const off = (p) => p.clone().addScaledVector(hint, 0.035);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.04, D.plateDark);
    for (const s of [-1, 1]) K.bar(V3(s * 0.8, 1.31, -1.97), V3(s * 0.12, 1.47, -1.72), 0.012, D.plateDark);   // wipers
  }

  // ---------- sides ----------
  for (const s of [-1, 1]) {
    const n = upperSideN(s), nl = sideN(s);
    // front door + rear door windows
    for (const [z0, z1] of [[-1.7, -0.62], [-0.38, 0.8]]) {
      const a = spUpper(z0, 0.2, s), b = spUpper(z1, 0.2, s), c = spUpper(z1, 0.82, s), d = spUpper(z0, 0.82, s);
      K.slab(a, b, c, d, 0.03, D.glass, n);
      const off = (p) => p.clone().addScaledVector(n, 0.035);
      for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.035, D.plateDark);
    }
    // rear quarter window (trapezoid following the falling roofline)
    {
      const a = spUpper(1.05, 0.2, s), b = spUpper(2.3, 0.2, s), c = spUpper(2.0, 0.8, s), d = spUpper(1.05, 0.82, s);
      K.slab(a, b, c, d, 0.03, D.glass, n);
      const off = (p) => p.clone().addScaledVector(n, 0.035);
      for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.035, D.plateDark);
    }
    // door seams
    for (const z of [-2.0, -0.5, 1.0]) K.bar(dmPt(z, 'B', s).addScaledVector(nl, 0.04), dmPt(z, 'C', s).addScaledVector(nl, 0.04), 0.013, D.plateDark);
    // handles
    for (const z of [-0.68, 0.85]) { const p = sp(z, 0.92, s); K.rbox(0.045, 0.04, 0.17, D.plateDark, [p.x + s * 0.045, p.y, z], null, 0.012); }
    // round black side mirror
    {
      const m0 = sp(-1.9, 0.95, s);
      K.bar(m0.clone().add(V3(0, 0.1, 0)), V3(m0.x + s * 0.2, m0.y + 0.2, -1.95), 0.02, D.plateDark);
      K.rbox(0.12, 0.2, 0.26, D.plateDark, [m0.x + s * 0.25, m0.y + 0.22, -1.92], null, 0.06);
      K.rbox(0.02, 0.15, 0.2, D.glass, [m0.x + s * 0.3, m0.y + 0.22, -1.92], null, 0.01);
    }
    // black fuzzy trim bolts along the skirt
    for (let z = -3.4; z <= 4.0; z += 0.45) { const p = dmSidePt(z, 'A', 'B', 0.1, s).addScaledVector(lowN(s), 0.045); K.bolt([p.x, p.y, p.z], lowN(s), D.steel); }
  }

  // ---------- door stickers ----------
  for (const s of [-1, 1]) decalOn(D.decalSticker, 0.34, 0.38, sp(-0.95, 0.5, s), sideN(s));

  // ---------- roof: glass dome, white pods, wind-monitor mast, antennas ----------
  {
    const zd = 0.45, yR = hy(zd);
    K.cyl(0.3, 0.32, 0.08, 20, D.darkSteel, [0, yR + 0.04, zd]);                                         // dome base ring
    K.geo(new THREE.SphereGeometry(0.27, 20, 10, 0, PI * 2, 0, PI / 2), D.dome, [0, yR + 0.08, zd]);     // clear dome
    K.cyl(0.05, 0.05, 0.14, 8, D.plateDark, [0, yR + 0.15, zd]);                                         // camera inside
    K.sph(0.06, D.plateDark, [0, yR + 0.24, zd]);
    for (const x of [0.46, 0.56, 0.66]) K.cyl(0.04, 0.04, 0.2, 10, D.white, [x, yR + 0.1, zd - 0.05]);   // white sensor pods
    // wind-monitor mast (rear-left): pole + horizontal body + propeller + tail fin
    const mx = -0.55, mz = 1.15, yM = hy(mz), top = yM + 1.55;
    K.cyl(0.07, 0.09, 0.08, 10, D.plateDark, [mx, yM + 0.04, mz]);
    K.bar(V3(mx, yM, mz), V3(mx, top, mz), 0.022, D.steel, 8);
    K.cyl(0.035, 0.035, 0.34, 10, D.white, [mx, top + 0.04, mz - 0.02], [PI / 2, 0, 0]);                  // body along z
    K.cyl(0.012, 0.012, 0.03, 6, D.plateDark, [mx, top + 0.04, mz - 0.2], [PI / 2, 0, 0]);
    for (let k = 0; k < 4; k++) K.rbox(0.012, 0.15, 0.025, D.white, [mx + Math.sin(k * PI / 2) * 0.04, top + 0.04 + Math.cos(k * PI / 2) * 0.04, mz - 0.22], [0, 0, k * PI / 2 + 0.3], 0.004);
    K.rbox(0.012, 0.16, 0.2, D.white, [mx, top + 0.1, mz + 0.22], null, 0.004);                           // tail vane
    // thin whip antennas
    K.bar(V3(0.62, hy(1.0), 1.0), V3(0.62, hy(1.0) + 1.3, 1.0), 0.01, D.steel, 5);
    K.bar(V3(-0.2, hy(1.6) + 0.02, 1.6), V3(-0.25, hy(1.6) + 1.0, 1.6), 0.008, D.chrome, 5);
    K.bar(V3(1.1, 1.18, -2.1), V3(1.1, 2.6, -2.1), 0.01, D.chrome, 5);
    K.cyl(0.04, 0.06, 0.08, 8, D.plateDark, [1.1, 1.2, -2.1]);
  }

  // ---------- rear: sloped glass, tail lamps, bumper ----------
  {
    const zT = 4.4;
    const uu = 0.78, z0 = 2.0, z1 = 3.3;
    const a = dmRoofPt(z0, -uu), b = dmRoofPt(z0, uu), c = dmRoofPt(z1, uu), d = dmRoofPt(z1, -uu);
    const hint = V3(0, 0.9, 0.45);
    K.slab(a, b, c, d, 0.03, D.glass, hint);
    const off = (p) => p.clone().addScaledVector(hint, 0.035);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.04, D.plateDark);
    for (const s of [-1, 1]) {
      K.rbox(0.26, 0.16, 0.06, D.plateDark, [s * 0.8, 0.72, zT + 0.04], null, 0.02);
      K.rbox(0.2, 0.1, 0.03, D.tail, [s * 0.8, 0.72, zT + 0.08], null, 0.012);
    }
    K.rbox(0.34, 0.14, 0.02, D.chrome, [0, 0.5, zT + 0.05], null, 0.01);     // plate recess
    K.rbox(1.7, 0.14, 0.18, D.plateDark, [0, 0.34, zT + 0.05], null, 0.04);   // bumper
    K.box(0.2, 0.18, 0.34, D.darkSteel, [0, 0.32, zT + 0.28]);                // hitch
  }

  // ---------- underbody ----------
  K.rbox(1.5, 0.04, 2.0, D.plateDark, [0, DM_YB - 0.01, 0.9], null, 0.01);
  K.rbox(1.5, 0.04, 1.2, D.plateDark, [0, DM_YB - 0.01, -3.0], null, 0.01);
  K.flush();

  // =====================================================================
  //  DEPLOY RIG: two ground spikes, nothing else
  // =====================================================================
  const spikeGroup = mount(root, 0, 0, 0);
  spikeGroup.scale.y = 1 / DOM2_SCALE_Y; // preserve spike height as the chassis body is raised
  for (const s of [-1, 1]) {
    const x = s * DM_SPIKE_X, z = DM_SPIKE_Z;
    const H = dmKit(spikeGroup);                                                     // fixed sleeve collar + status ring
    H.cyl(0.19, 0.21, 0.07, 16, D.plateDark, [x, DM_YB + 0.0, z]);
    H.geo(new THREE.TorusGeometry(0.175, 0.014, 6, 20), D.lamp, [x, DM_YB - 0.036, z], [PI / 2, 0, 0]);
    H.flush();
    const pv = mount(spikeGroup, x, DM_SPIKE_STOW_Y, z);                             // origin = spike tip
    const P = dmKit(pv);
    P.geo(new THREE.ConeGeometry(0.13, 0.5, 12), D.hard, [0, 0.25, 0], [PI, 0, 0]);  // apex down
    P.cyl(0.15, 0.15, 0.07, 12, D.darkSteel, [0, 0.5, 0]);
    P.cyl(0.085, 0.085, 0.6, 12, D.chrome, [0, 0.8, 0]);
    for (const y of [0.62, 0.8, 0.98]) P.cyl(0.105, 0.105, 0.03, 12, D.darkSteel, [0, y, 0]);
    P.flush();
    rig.spikes.push({ pivot: pv, s });
  }

  return { bodyGroup, rig };
}

// ---------------------------------------------------------------- deployment animation
export function deployDom2Rig(rig, progress) {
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
// call this instead of deployDevArmor for a DOM2 (armor.userData.divRig is the DOM2 rig)
export function deployDom2Armor(armor, progress) {
  if (armor && armor.userData) deployDom2Rig(armor.userData.divRig, progress);
}

// lamps flash while the spikes are moving; call once per frame
export function updateDom2Rigs(dt) {
  for (let i = _dm2Rigs.length - 1; i >= 0; i--) {
    const rig = _dm2Rigs[i];
    if (rig.root.parent) rig.seen = true;
    else if (rig.seen) { _dm2Rigs.splice(i, 1); continue; }   // vehicle removed from the scene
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

// ---------------------------------------------------------------- public builder (same signature as buildDominator3)
export function buildDominator2(group, addRotatingBeacon, opts = {}) {
  const buildOpts = addRotatingBeacon && typeof addRotatingBeacon === 'object' ? addRotatingBeacon : opts;
  const beaconAdder = typeof addRotatingBeacon === 'function' ? addRotatingBeacon : () => {};
  const ground = typeof buildOpts.ground === 'number' ? buildOpts.ground : 0.08;
  const GROUP_SCALE = typeof buildOpts.scale === 'number' ? buildOpts.scale : 1.15;

  const { bodyGroup, rig } = buildDom2Body(group, beaconAdder, ground);
  for (const z of DM_AXLES) for (const s of [-1, 1]) {
    addDom2Wheel(group, s * DM_WHEEL_X, ground + DM_WHEEL_R, z, DM_WHEEL_R, DM_WHEEL_W, GROUP_SCALE);
  }
  // main.js expects an "armor" object with .visible/.position; DOM2 has no armour, it only carries the rig
  const armor = new THREE.Group();
  armor.name = 'devDeploymentArmor';
  armor.userData.divRig = rig;
  armor.userData.dom2Rig = rig;
  group.add(armor);

  // Raise only the chassis/body. Wheels and the underbody spike rig stay at road height.
  group.scale.set(DOM2_SCALE_X, 1, DOM2_SCALE_Z);
  bodyGroup.scale.y = DOM2_SCALE_Y;

  group.userData.devDeploymentBody = bodyGroup;
  group.userData.devDeploymentArmor = armor;
  group.userData.divRig = rig;
  group.userData.vehicleType = 'DOM2';
  dmCloneMaterials(group);
  group.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (m.userData.domLamp && !rig.lampMats.includes(m)) rig.lampMats.push(m);
    }
  });
  _dm2Rigs.push(rig);
  deployDom2Rig(rig, 0);
  return group;
}
