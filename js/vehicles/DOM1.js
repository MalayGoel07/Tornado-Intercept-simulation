// =====================================================================================
//  DOM1 (Dominator 1) - rewritten from the faceted reference renders (+ the real-truck photos)
//
//  Flat-shaded faceted red hull: narrow flat nose face with big 45 deg corner chamfers, large pale
//  rectangular headlamp panels, black saw-tooth grille, round lamps, "TORNADO VIDEOS .NET" lettering,
//  raised hood with a lip bar, wide black tread-band arch behind each front fender, thick black skirt
//  with a red/white reflective tape stripe, riveted panel lines, wrap-around windshield (centre pane +
//  two side panes), A-pillar triangle windows, 4 side windows, body-coloured round mirrors, white door
//  stickers, glass dome + orange beacon, wind-monitor mast and two tall rear antennas.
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
const DM_AXLES = [-2.5, 2.5];
const DM_SPIKE_X = 0.62, DM_SPIKE_Z = -1.45;
const DM_SPIKE_STOW_Y = 0.55;
const DM_SPIKE_DEPLOY_Y = DM_PAD_REACH - 0.12;
const DM_STICKER = { top: 'TORNADO', bottom: 'HUNT.NET' };
const DM_NOSE_TEXT = 'TORNADO VIDEOS .NET';

// Scale tunables - edit these to tweak DOM1 vehicle dimensions
const DOM1_SCALE_X = 1.0;  // Width (X axis)
const DOM1_SCALE_Y = 1.3;  // Chassis height only; wheels and spikes keep their original size
const DOM1_SCALE_Z = 0.84; // Chassis length only

const _dE = new THREE.Euler(), _dQ = new THREE.Quaternion(), _dOne = new THREE.Vector3(1, 1, 1), _dUp = new THREE.Vector3(0, 1, 0);
const _dmColA = new THREE.Color(), _dmColB = new THREE.Color();
const _dm1Rigs = [];
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- hull stations
//            z      yb     wb    wl    yl    ws    ys    wt    yt
const DM_ST = [
  [-4.00, DM_YB, 0.88, 0.94, 0.60, 0.92, 0.90, 0.80, 1.00],   // narrow flat nose face
  [-3.30, DM_YB, 1.50, 1.56, 0.64, 1.52, 1.00, 1.18, 1.14],   // end of the big corner chamfers
  [-2.60, DM_YB, 1.58, 1.64, 0.66, 1.58, 1.10, 1.34, 1.22],   // flat fender / end of hood
  [-2.05, DM_YB, 1.58, 1.64, 0.66, 1.56, 1.14, 1.30, 1.28],   // windshield base
  [-0.95, DM_YB, 1.58, 1.64, 0.66, 1.50, 1.18, 1.04, 1.86],   // windshield top / roof front
  [1.70, DM_YB, 1.58, 1.64, 0.66, 1.46, 1.20, 1.00, 1.88],    // roof rear
  [2.90, DM_YB, 1.56, 1.62, 0.66, 1.40, 1.16, 0.94, 1.76],    // tail starts to taper
  [4.10, DM_YB, 1.50, 1.56, 0.62, 1.30, 1.06, 0.86, 1.42],    // upright rear
  [4.45, DM_YB + 0.02, 1.28, 1.34, 0.60, 1.14, 0.96, 0.80, 1.18]   // squarish tail face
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
  g.computeVertexNormals();                       // non-indexed -> flat facets, exactly the faceted look of the reference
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
  const strip = (g) => { for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n); };
  K.geo = (geo, mat, p = [0, 0, 0], r = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(dmMat4(p, r));
    strip(g);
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
    strip(g);
    push(mat, g);
  };
  K.bolt = (p, dir, mat, rad = 0.02) => {
    const q = new THREE.Quaternion().setFromUnitVectors(_dUp, dir.clone().normalize());
    const g = new THREE.CylinderGeometry(rad, rad, 0.025, 6).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, _dOne));
    strip(g);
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
    // world-projected UVs so textured slabs actually show their texture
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
// glossy painted steel with light road grime, a few chips and faint streaks
function dmPaintTexture(base) {
  return dmCanvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 10; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,190,170' : '0,0,0'},${0.03 + Math.random() * 0.04})`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 20 + Math.random() * 60, 12 + Math.random() * 40, Math.random() * 3, 0, Math.PI * 2); g.fill(); }
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(160,140,120,${0.03 + Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * h * 0.6, 1 + Math.random() * 2, 30 + Math.random() * 110); }
    for (let i = 0; i < 18; i++) { g.fillStyle = 'rgba(220,215,210,0.18)'; g.fillRect(Math.random() * w, Math.random() * h, 5 + Math.random() * 20, 1); }
  }, true);
}
// black rubber with transverse tyre-tread ribs
function dmRubberTexture() {
  return dmCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#101112'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 10) { g.fillStyle = 'rgba(70,72,76,0.55)'; g.fillRect(0, y, w, 3); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, y + 4, w, 2); }
    for (let i = 0; i < 1200; i++) { const v = 30 + Math.random() * 50 | 0; g.fillStyle = `rgba(${v},${v},${v},0.3)`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1 + Math.random() * 2); }
  }, true);
}
function dmGrilleTexture() {
  return dmCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#050607'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#3a4046'; g.lineWidth = 2;
    for (let i = 0; i <= w; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); }
    for (let j = 0; j <= h; j += 8) { g.beginPath(); g.moveTo(0, j); g.lineTo(w, j); g.stroke(); }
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
  const hull = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: dmPaintTexture('#7b1a20'), metalness: 0.3, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3, flatShading: true });
  const paintAlt = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: dmPaintTexture('#8a2026'), metalness: 0.3, roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.28 });
  const rubberTex = dmRubberTexture();
  const rubber = new THREE.MeshStandardMaterial({ color: 0xffffff, map: rubberTex, roughness: 0.92, metalness: 0 });
  rubber.bumpMap = rubberTex; rubber.bumpScale = 1.0;
  const skirt = new THREE.MeshStandardMaterial({ color: 0x0d0e0f, roughness: 0.85, metalness: 0.05 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 1.6, roughness: 0.3 });
  lamp.userData.domLamp = true;
  const grilleTex = dmGrilleTexture(); grilleTex.repeat.set(2, 1.5);
  _dmMats = {
    hull, paintAlt, rubber, skirt,
    plate: steel(0x2a2d31, 0.65, 0.42),
    plateDark: steel(0x121416, 0.7, 0.4),
    hard: steel(0x6b7076, 0.9, 0.3),
    grille: new THREE.MeshStandardMaterial({ map: grilleTex, roughness: 0.6, metalness: 0.5 }),
    lamp,
    amber: new THREE.MeshStandardMaterial({ color: 0x402000, emissive: 0xff9a1a, emissiveIntensity: 1.5, roughness: 0.3 }),
    lampWhite: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 1.2, roughness: 0.15 }),
    lensPale: new THREE.MeshStandardMaterial({ color: 0xc9ced2, emissive: 0xfff3d0, emissiveIntensity: 0.45, metalness: 0.2, roughness: 0.2 }),
    lensDark: new THREE.MeshStandardMaterial({ color: 0x14181b, emissive: 0xfff0c0, emissiveIntensity: 0.15, metalness: 0.5, roughness: 0.15 }),
    tapeRed: std(0xc8201a, 0.1, 0.5, { emissive: 0x330404, emissiveIntensity: 0.4 }),
    tapeWhite: std(0xf0f0ee, 0.1, 0.5, { emissive: 0x303030, emissiveIntensity: 0.3 }),
    white: std(0xe9ebec, 0.1, 0.45),
    steel: std(0xc4c9cc, 0.85, 0.3),
    darkSteel: std(0x3a4045, 0.8, 0.4),
    chrome: std(0xd5d8da, 0.95, 0.16),
    glass: new THREE.MeshStandardMaterial({ color: 0x1c4a66, metalness: 0.4, roughness: 0.06, transparent: true, opacity: 0.72 }),
    glassPale: new THREE.MeshStandardMaterial({ color: 0x9fb2bd, metalness: 0.3, roughness: 0.08, transparent: true, opacity: 0.55 }),
    dome: new THREE.MeshStandardMaterial({ color: 0xcfdde4, metalness: 0.3, roughness: 0.05, transparent: true, opacity: 0.5, side: THREE.DoubleSide }),
    tail: Object.assign(new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.3 }), { userData: { vehicleTailLight: true, vehicleTailBaseIntensity: 1.3 } }),
    tire: std(0x0b0c0d, 0, 0.95),
    tread: std(0x1a1c1e, 0, 1),
    rim: std(0x9aa1a6, 0.9, 0.3, { side: THREE.DoubleSide }),
    disc: std(0x555b60, 0.9, 0.4),
    decalSticker: dmDecalMat(256, 288, (g, w, h) => {
      g.fillStyle = '#f2f2f0'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#999'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
      g.fillStyle = '#16191c'; g.beginPath(); g.arc(58, 70, 40, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#ffffff'; g.lineWidth = 8; g.beginPath(); g.arc(58, 70, 22, 0.4, Math.PI * 1.7); g.stroke();
      g.fillStyle = '#c4231c'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = DM_FONT.replace('{S}', 44); g.fillText(DM_STICKER.top, 150, 150, 220);
      g.font = DM_FONT.replace('{S}', 44); g.fillText(DM_STICKER.bottom, 128, 205, 220);
      g.strokeStyle = '#16191c'; g.lineWidth = 5; g.beginPath(); g.moveTo(24, 240); g.lineTo(232, 240); g.stroke();
    }),
    // white hand-painted lettering on the nose
    decalNose: dmDecalMat(512, 96, (g, w, h) => {
      g.fillStyle = '#f4efe6'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = 'italic 700 40px "Brush Script MT", "Segoe Script", cursive';
      g.fillText(DM_NOSE_TEXT, w * 0.55, h * 0.55, w * 0.8);
      g.strokeStyle = '#f4efe6'; g.lineWidth = 5; g.beginPath(); g.moveTo(26, 62); g.lineTo(44, 30); g.lineTo(60, 66); g.lineTo(76, 24); g.stroke();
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
function addDom1Wheel(group, x, y, z, r, w, scale) {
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
function buildDom1Body(group, addRotatingBeacon, ground) {
  const PI = Math.PI;
  const D = dmMaterials();
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'devBody';
  bodyGroup.position.y = ground;      // body-local y = 0 is the road surface; main.js lowers this group on deploy
  group.add(bodyGroup);
  const root = new THREE.Group();
  root.name = 'dom1Body';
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
  const upperSideN = (s) => V3(s * 0.86, 0.51, 0).normalize();    // C->D window band
  const sp = (z, t, s) => dmSidePt(z, 'B', 'C', t, s);
  const spUpper = (z, t, s) => dmSidePt(z, 'C', 'D', t, s);
  const frame = (a, b, c, d, nrm, rad = 0.035) => {
    const off = (p) => p.clone().addScaledVector(nrm, 0.035);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), rad, D.plateDark);
  };

  // ---------- hull (flat-shaded faceted red paint) ----------
  K.geo(dmLoftGeometry(), D.hull);

  // ---------- hood: raised panel, vents, lip bar on posts ----------
  {
    const zf = -3.92, zb = -2.7, rise = 0.06;
    const e = (z, s) => V3(s * dmSt(z, 'wt') * 0.9, hy(z), z);
    const r = (z) => V3(0, hy(z) + rise, z);
    for (const s of [-1, 1]) K.slab(e(zf, s), e(zb, s), r(zb), r(zf), 0.025, D.paintAlt, V3(s * 0.4, 1, 0));
    K.slab(e(zf, -1), e(zf, 1), r(zf), r(zf), 0.025, D.paintAlt, V3(0, 0, -1));
    for (const s of [-1, 1]) {
      K.rbox(0.26, 0.012, 0.16, D.plateDark, [s * 0.32, hy(-2.9) + rise * 0.7 + 0.025, -2.9], null, 0.005);   // hood vents
      K.rbox(0.26, 0.012, 0.1, D.plateDark, [s * 0.32, hy(-2.9) + rise * 0.7 + 0.025, -3.1], null, 0.005);
      K.bar(V3(s * 0.62, hy(-3.55), -3.55), V3(s * 0.62, hy(-3.55) + 0.1, -3.55), 0.015, D.plateDark);
    }
    K.rbox(1.35, 0.035, 0.06, D.plateDark, [0, hy(-3.55) + 0.105, -3.55], null, 0.012);                       // lip bar across the hood front
  }

  // ---------- thick black skirt, hover-lip, red/white reflective tape ----------
  {
    const zs = DM_ST.map((r) => r[0]);
    const lipH = 0.16;
    for (let i = 0; i < zs.length - 1; i++) for (const s of [-1, 1]) {
      const a = dmPt(zs[i], 'A', s), b = dmPt(zs[i + 1], 'A', s);
      K.slab(a, b, dmSidePt(zs[i + 1], 'A', 'B', 0.3, s), dmSidePt(zs[i], 'A', 'B', 0.3, s), 0.035, D.skirt, V3(s, 0.3, 0));        // black band
      K.slab(a, b, b.clone().setY(b.y - lipH), a.clone().setY(a.y - lipH), 0.05, D.skirt, V3(s, 0, 0));                                // lip below
    }
    const z0 = -4.0, z1 = 4.45, w0 = dmSt(z0, 'wb'), w1 = dmSt(z1, 'wb');
    K.slab(V3(-w0, DM_YB, z0), V3(w0, DM_YB, z0), V3(w0, 0.46, z0), V3(-w0, 0.46, z0), 0.035, D.skirt, V3(0, 0, -1));
    K.slab(V3(-w0, DM_YB, z0), V3(w0, DM_YB, z0), V3(w0, DM_YB - lipH, z0), V3(-w0, DM_YB - lipH, z0), 0.05, D.skirt, V3(0, 0, -1));
    K.slab(V3(-w1, DM_YB + 0.02, z1), V3(w1, DM_YB + 0.02, z1), V3(w1, DM_YB - lipH + 0.02, z1), V3(-w1, DM_YB - lipH + 0.02, z1), 0.05, D.skirt, V3(0, 0, 1));
    K.slab(V3(-w1, DM_YB + 0.02, z1), V3(w1, DM_YB + 0.02, z1), V3(w1, 0.42, z1), V3(-w1, 0.42, z1), 0.035, D.skirt, V3(0, 0, 1));
    // reflective tape: alternating red / white dashes along the sides and across the nose
    let i = 0;
    for (let z = -3.99; z < 4.3; z += 0.22, i++) {
      const za = z, zb = Math.min(z + 0.2, 4.4), mat = i % 2 ? D.tapeRed : D.tapeWhite;
      for (const s of [-1, 1]) K.slab(dmSidePt(za, 'A', 'B', 0.12, s), dmSidePt(zb, 'A', 'B', 0.12, s), dmSidePt(zb, 'A', 'B', 0.3, s), dmSidePt(za, 'A', 'B', 0.3, s), 0.05, mat, V3(s, 0.1, 0));
    }
    i = 0;
    for (let x = -w0; x < w0 - 0.05; x += 0.22, i++) {
      const xb = Math.min(x + 0.2, w0), mat = i % 2 ? D.tapeRed : D.tapeWhite;
      K.slab(V3(x, 0.3, z0), V3(xb, 0.3, z0), V3(xb, 0.4, z0), V3(x, 0.4, z0), 0.05, mat, V3(0, 0, -1));
    }
  }

  // ---------- wide black tread-band arch behind each front fender ----------
  for (const s of [-1, 1]) {
    const p1 = dmSidePt(-1.88, 'A', 'B', 0.5, s), p2 = dmSidePt(-1.58, 'A', 'B', 0.5, s);
    const q1 = dmSidePt(-2.18, 'B', 'C', 0.55, s), q2 = dmSidePt(-1.9, 'B', 'C', 0.55, s);
    K.slab(p1, p2, q2, q1, 0.05, D.rubber, V3(s, 0.3, 0));
    const r1 = dmSidePt(-2.45, 'C', 'D', 0.35, s), r2 = dmSidePt(-2.17, 'C', 'D', 0.35, s);
    K.slab(q1, q2, r2, r1, 0.05, D.rubber, V3(s, 0.4, 0));
    for (let k = 0; k < 9; k++) {                                                            // serrated edge teeth
      const t = k / 8, tp = p1.clone().lerp(q1, t).lerp(r1, Math.max(0, t - 0.5) * 0.6);
      K.rbox(0.03, 0.04, 0.05, D.skirt, [tp.x + s * 0.04, tp.y, tp.z - 0.02], null, 0.008);
    }
  }

  // ---------- nose: big pale headlamp panels, chamfer slit lamps, saw-tooth grille, round lamps, lettering ----------
  for (const s of [-1, 1]) {
    K.rbox(0.38, 0.3, 0.05, D.plateDark, [s * 0.58, 0.78, -4.03], [0, 0, -s * 0.12], 0.02);       // large rectangular headlamp panels
    K.rbox(0.33, 0.25, 0.03, D.lensPale, [s * 0.58, 0.78, -4.06], [0, 0, -s * 0.12], 0.015);
    // dark slit lamp + amber marker on the 45 deg chamfer
    const nrm = V3(s * 0.76, 0, -0.65), ry = -s * 0.86, c = V3(s * 1.2, 0.8, -3.66);
    K.rbox(0.36, 0.1, 0.05, D.plateDark, [c.x, c.y, c.z], [0, ry, -s * 0.2], 0.02);
    const p = c.clone().addScaledVector(nrm, 0.03);
    K.rbox(0.3, 0.06, 0.03, D.lensDark, [p.x, p.y, p.z], [0, ry, -s * 0.2], 0.012);
    const m = c.clone().addScaledVector(nrm, 0.03); m.y -= 0.28; m.x -= s * 0.04;
    K.rbox(0.08, 0.12, 0.04, D.amber, [m.x, m.y, m.z], [0, ry, 0], 0.015);
    // round lamps either side of the grille
    K.cyl(0.062, 0.062, 0.05, 16, D.chrome, [s * 0.58, 0.46, -4.04], [PI / 2, 0, 0]);
    K.cyl(0.046, 0.046, 0.055, 16, D.lampWhite, [s * 0.58, 0.46, -4.055], [PI / 2, 0, 0]);
    K.box(0.08, 0.1, 0.2, D.tail, [s * 0.74, 0.3, -4.1]);                                        // tow hooks
  }
  K.rbox(0.9, 0.42, 0.05, D.plateDark, [0, 0.62, -4.03], null, 0.02);                            // grille frame
  K.box(0.8, 0.32, 0.012, D.grille, [0, 0.62, -4.06]);
  for (let x = -0.4; x <= 0.401; x += 0.08) {                                                    // saw teeth along top and bottom
    K.geo(new THREE.ConeGeometry(0.035, 0.1, 4), D.plateDark, [x, 0.77, -4.06], [PI, 0, 0]);
    K.geo(new THREE.ConeGeometry(0.035, 0.1, 4), D.plateDark, [x, 0.47, -4.06], [0, 0, 0]);
  }
  decalOn(D.decalNose, 0.62, 0.12, V3(0, 0.92, -4.0), V3(0, 0, -1));

  // ---------- cab: wrap-around windshield (centre pane + two side panes), pillars, wipers ----------
  {
    const z0 = -2.05, z1 = -0.95;
    const wsp = (z, u) => dmRoofPt(z, u);
    const hintC = V3(0, 0.88, -0.47);
    const pane = (u0, u1, hint) => {
      const a = wsp(z0, u0), b = wsp(z0, u1), c = wsp(z1, u1), d = wsp(z1, u0);
      K.slab(a, b, c, d, 0.03, D.glass, hint);
      frame(a, b, c, d, hint.clone().normalize());
    };
    pane(-0.62, 0.62, hintC);
    for (const s of [-1, 1]) {
      pane(s > 0 ? 0.66 : -0.96, s > 0 ? 0.96 : -0.66, V3(s * 0.35, 0.82, -0.45));
      for (let k = 0; k <= 4; k++) { const p = wsp(z0, 0.64 * s).lerp(wsp(z1, 0.64 * s), k / 4); K.bolt([p.x, p.y + 0.04, p.z], hintC, D.steel, 0.016); }   // pillar rivets
    }
    for (const s of [-1, 1]) K.bar(V3(s * 0.5, 1.42, -2.0), V3(s * 0.08, 1.57, -1.72), 0.012, D.plateDark);   // wipers
  }

  // ---------- sides ----------
  for (const s of [-1, 1]) {
    const n = upperSideN(s), nl = sideN(s);
    const win = (z0, z1, zc0, zc1, mat) => {
      const a = spUpper(z0, 0.2, s), b = spUpper(z1, 0.2, s), c = spUpper(zc1, 0.82, s), d = spUpper(zc0, 0.82, s);
      K.slab(a, b, c, d, 0.03, mat, n);
      frame(a, b, c, d, n);
    };
    {   // small triangular A-pillar window
      const a = spUpper(-1.98, 0.25, s), b = spUpper(-1.68, 0.25, s), c = spUpper(-1.68, 0.8, s);
      K.slab(a, b, c, c, 0.03, D.glass, n);
      frame(a, b, c, c, n, 0.03);
    }
    win(-1.55, -0.55, -1.5, -0.55, D.glass);       // front door
    win(-0.4, 0.8, -0.4, 0.8, D.glass);            // rear door
    win(0.95, 1.95, 0.95, 1.75, D.glassPale);      // rear quarter window
    for (const z of [-0.47, 0.9]) K.bar(dmPt(z, 'B', s).addScaledVector(nl, 0.04), dmPt(z, 'C', s).addScaledVector(nl, 0.04), 0.013, D.plateDark);   // door seams
    for (const z of [-0.65, 0.75]) { const p = sp(z, 0.92, s); K.rbox(0.045, 0.04, 0.17, D.plateDark, [p.x + s * 0.045, p.y, z], null, 0.012); }  // handles
    // body-coloured round mirror
    {
      const m0 = sp(-1.5, 0.95, s);
      K.bar(m0.clone().add(V3(0, 0.1, 0)), V3(m0.x + s * 0.2, m0.y + 0.2, -1.55), 0.02, D.plateDark);
      K.rbox(0.13, 0.17, 0.22, D.paintAlt, [m0.x + s * 0.25, m0.y + 0.22, -1.52], null, 0.06);
      K.rbox(0.02, 0.13, 0.17, D.glass, [m0.x + s * 0.32, m0.y + 0.22, -1.52], null, 0.01);
    }
    // riveted panel lines: beltline, fender edge, door seams
    for (let z = -2.5; z <= 3.9; z += 0.3) { const p = dmSidePt(z, 'B', 'C', 0.97, s).addScaledVector(nl, 0.02); K.bolt([p.x, p.y, p.z], nl, D.steel, 0.016); }
    for (let k = 0; k < 8; k++) { const p = dmSidePt(-3.3 + k * 0.09, 'B', 'C', 0.5, s).addScaledVector(nl, 0.02); K.bolt([p.x, p.y, p.z], nl, D.steel, 0.016); }
  }

  // ---------- door stickers ----------
  for (const s of [-1, 1]) decalOn(D.decalSticker, 0.34, 0.38, sp(-1.0, 0.5, s), sideN(s));

  // ---------- roof: dome + orange beacon, wind-monitor mast, two tall antennas ----------
  {
    const zd = -0.55, yR = hy(zd);
    K.cyl(0.3, 0.32, 0.08, 20, D.darkSteel, [0, yR + 0.04, zd]);                                         // dome base ring
    K.geo(new THREE.SphereGeometry(0.27, 20, 10, 0, PI * 2, 0, PI / 2), D.dome, [0, yR + 0.08, zd]);     // clear dome
    K.cyl(0.05, 0.05, 0.14, 8, D.plateDark, [0, yR + 0.15, zd]);
    K.sph(0.06, D.plateDark, [0, yR + 0.24, zd]);
    K.cyl(0.05, 0.06, 0.1, 10, D.amber, [-0.5, yR + 0.05, zd - 0.12]);                                   // orange beacon
    K.sph(0.05, D.amber, [-0.5, yR + 0.1, zd - 0.12]);
    K.cyl(0.04, 0.04, 0.16, 10, D.white, [0.5, yR + 0.08, zd - 0.05]);                                   // small white pod
    // wind-monitor mast near the rear of the roof
    const mx = -0.15, mz = 2.1, yM = hy(mz), top = yM + 1.55;
    K.cyl(0.07, 0.09, 0.08, 10, D.plateDark, [mx, yM + 0.04, mz]);
    K.bar(V3(mx, yM, mz), V3(mx, top, mz), 0.022, D.steel, 8);
    K.cyl(0.035, 0.035, 0.34, 10, D.white, [mx, top + 0.04, mz - 0.02], [PI / 2, 0, 0]);
    K.cyl(0.012, 0.012, 0.03, 6, D.plateDark, [mx, top + 0.04, mz - 0.2], [PI / 2, 0, 0]);
    for (let k = 0; k < 4; k++) K.rbox(0.012, 0.15, 0.025, D.white, [mx + Math.sin(k * PI / 2) * 0.04, top + 0.04 + Math.cos(k * PI / 2) * 0.04, mz - 0.22], [0, 0, k * PI / 2 + 0.3], 0.004);
    K.rbox(0.012, 0.16, 0.2, D.white, [mx, top + 0.1, mz + 0.22], null, 0.004);                           // tail vane
    // two tall thin antennas at the rear roof corners
    for (const s of [-1, 1]) {
      const z = 1.65, y = hy(z);
      K.cyl(0.03, 0.04, 0.05, 8, D.plateDark, [s * 0.78, y + 0.025, z]);
      K.bar(V3(s * 0.78, y, z), V3(s * 0.8, y + 1.5, z), 0.01, D.steel, 5);
    }
  }

  // ---------- rear: sloped glass, tail lamps, bumper ----------
  {
    const zT = 4.45;
    const uu = 0.8, z0 = 2.95, z1 = 4.05;
    const a = dmRoofPt(z0, -uu), b = dmRoofPt(z0, uu), c = dmRoofPt(z1, uu), d = dmRoofPt(z1, -uu);
    const hint = V3(0, 0.95, 0.3);
    K.slab(a, b, c, d, 0.03, D.glass, hint);
    frame(a, b, c, d, hint.clone().normalize(), 0.04);
    for (const s of [-1, 1]) {
      K.rbox(0.26, 0.2, 0.06, D.plateDark, [s * 0.8, 0.78, zT + 0.04], null, 0.02);
      K.rbox(0.2, 0.14, 0.03, D.tail, [s * 0.8, 0.78, zT + 0.08], null, 0.012);
    }
    K.rbox(0.34, 0.14, 0.02, D.chrome, [0, 0.52, zT + 0.05], null, 0.01);     // plate recess
    K.rbox(1.9, 0.14, 0.18, D.plateDark, [0, 0.34, zT + 0.05], null, 0.04);   // bumper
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
  spikeGroup.scale.y = 1 / DOM1_SCALE_Y; // keep stowed and deployed spikes at their original height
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
export function deployDom1Rig(rig, progress) {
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
// call this instead of deployDevArmor for a DOM1 (armor.userData.divRig is the DOM1 rig)
export function deployDom1Armor(armor, progress) {
  if (armor && armor.userData) deployDom1Rig(armor.userData.divRig, progress);
}

// lamps flash while the spikes are moving; call once per frame
export function updateDom1Rigs(dt) {
  for (let i = _dm1Rigs.length - 1; i >= 0; i--) {
    const rig = _dm1Rigs[i];
    if (rig.root.parent) rig.seen = true;
    else if (rig.seen) { _dm1Rigs.splice(i, 1); continue; }   // vehicle removed from the scene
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

// ---------------------------------------------------------------- public builder (same signature as buildDominator2 / 3)
export function buildDominator1(group, addRotatingBeacon, opts = {}) {
  const buildOpts = addRotatingBeacon && typeof addRotatingBeacon === 'object' ? addRotatingBeacon : opts;
  const beaconAdder = typeof addRotatingBeacon === 'function' ? addRotatingBeacon : () => {};
  const ground = typeof buildOpts.ground === 'number' ? buildOpts.ground : 0.08;
  const GROUP_SCALE = typeof buildOpts.scale === 'number' ? buildOpts.scale : 1.15;

  const { bodyGroup, rig } = buildDom1Body(group, beaconAdder, ground);
  for (const z of DM_AXLES) for (const s of [-1, 1]) {
    addDom1Wheel(group, s * DM_WHEEL_X, ground + DM_WHEEL_R, z * DOM1_SCALE_Z, DM_WHEEL_R, DM_WHEEL_W, GROUP_SCALE);
  }
  // main.js expects an "armor" object with .visible/.position; DOM1 has no armour, it only carries the rig
  const armor = new THREE.Group();
  armor.name = 'devDeploymentArmor';
  armor.userData.divRig = rig;
  armor.userData.dom1Rig = rig;
  group.add(armor);

  // Scale the body independently so its wheels stay round and the spike assembly stays tucked in.
  group.scale.set(DOM1_SCALE_X, 1, 1);
  bodyGroup.scale.set(1, DOM1_SCALE_Y, DOM1_SCALE_Z);

  group.userData.devDeploymentBody = bodyGroup;
  group.userData.devDeploymentArmor = armor;
  group.userData.divRig = rig;
  group.userData.vehicleType = 'DOM1';
  dmCloneMaterials(group);
  group.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (m.userData.domLamp && !rig.lampMats.includes(m)) rig.lampMats.push(m);
    }
  });
  _dm1Rigs.push(rig);
  deployDom1Rig(rig, 0);
  return group;
}
