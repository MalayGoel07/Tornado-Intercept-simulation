// =====================================================================================
//  TA (Tornado Attack) - built from the reference photos
//
//  Low faceted red body with a blunt Camaro-style nose, wide black ram bumper, trapezoid
//  headlamp pod (4 round lamps behind a clear cover), raised cowl plate at the windshield
//  base, big raked windshield with a yellow roll cage showing through, yellow-framed side
//  windows, black fender-arch surrounds with mesh covers over steel-wheel/all-terrain tyres,
//  black rocker skirts, sponsor decals, roof instrument rack, whip antennas and a weather mast.
//
//  Same public contract as DIV.js: buildTornadoAttack(group, addRotatingBeacon | opts, opts)
//  Own hull loft / own batcher: no dependency on DIV.js or TIV2.js.
// =====================================================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const TA_WHEEL_R = 0.44;
export const TA_WHEEL_W = 0.34;
export const TA_WHEEL_X = 1.0;
export const TA_AXLES = [-1.7, 1.55];
const TA_WALL = 1.0;
const TA_GROUP_SCALE = 1.15;

const _tE = new THREE.Euler(), _tQ = new THREE.Quaternion(), _tOne = new THREE.Vector3(1, 1, 1), _tUp = new THREE.Vector3(0, 1, 0);
const _taRigs = [];
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- hull stations
//            z      yb    wb    wl    yl    ws    ys    wt    yt
const TA_ST = [
  [-2.62, 0.34, 0.78, 0.84, 0.60, 0.80, 0.74, 0.72, 0.80],   // 0 blunt nose face
  [-2.38, 0.34, 0.94, 1.00, 0.70, 0.97, 0.88, 0.86, 0.94],   // 1 nose corner facets reach full width
  [-1.50, 0.36, 0.95, 1.01, 0.74, 0.98, 0.92, 0.82, 1.02],   // 2 hood
  [-0.90, 0.36, 0.95, 1.01, 0.76, 0.98, 0.98, 0.82, 1.08],   // 3 cowl / windshield base
  [-0.10, 0.36, 0.95, 1.01, 0.78, 0.96, 1.12, 0.76, 1.42],   // 4 windshield top / roof front
  [0.95, 0.36, 0.95, 1.01, 0.78, 0.96, 1.12, 0.76, 1.40],    // 5 roof rear
  [1.45, 0.36, 0.95, 1.01, 0.78, 0.98, 1.08, 0.82, 1.24],    // 6 rear hump slopes down
  [2.20, 0.36, 0.95, 1.00, 0.76, 0.97, 1.00, 0.84, 1.12],    // 7 rear deck
  [2.68, 0.38, 0.90, 0.96, 0.72, 0.92, 0.94, 0.80, 1.04]     // 8 tail
];
const TA_K = ['yb', 'wb', 'wl', 'yl', 'ws', 'ys', 'wt', 'yt'];
function taSt(z, key) {
  const k = TA_K.indexOf(key) + 1, t = TA_ST;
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
function taPt(z, name, s = 1) {
  const g = (k) => taSt(z, k);
  if (name === 'A') return V3(s * g('wb'), g('yb'), z);
  if (name === 'B') return V3(s * g('wl'), g('yl'), z);
  if (name === 'C') return V3(s * g('ws'), g('ys'), z);
  return V3(s * g('wt'), g('yt'), z);
}
const taSidePt = (z, from, to, t, s) => taPt(z, from, s).lerp(taPt(z, to, s), t);
const taRoofPt = (z, u) => V3(taSt(z, 'wt') * u, taSt(z, 'yt'), z);
const taSideX = (z, y) => {
  const yl = taSt(z, 'yl'), ys = taSt(z, 'ys'), wl = taSt(z, 'wl'), ws = taSt(z, 'ws');
  return y <= yl ? wl : wl + (ws - wl) * Math.min(1, (y - yl) / (ys - yl));
};

const TA_ALL = [0, 1, 2, 3, 4, 5, 6, 7];
const TA_LOW = [0, 1, 5, 6, 7];
const TA_LOWROOF = [0, 1, 3, 5, 6, 7];

function taRing(r) {
  const [z, yb, wb, wl, yl, ws, ys, wt, yt] = r;
  const R = [[wb, yb], [wl, yl], [ws, ys], [wt, yt]];
  return [...R, ...R.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => V3(x, y, z));
}
function taLoft(i0, i1, segs, capA, capB) {
  const rows = TA_ST.slice(i0, i1 + 1), rings = rows.map(taRing), n = 8, verts = [];
  const pushTri = (a, b, c, dirOrMid, isDir) => {
    const nrm = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
    const test = isDir ? dirOrMid : a.clone().add(b).add(c).multiplyScalar(1 / 3).sub(dirOrMid);
    if (nrm.dot(test) < 0) { const t = b; b = c; c = t; }
    verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    const mid = V3(0, (rows[i][1] + rows[i + 1][8]) / 2, (rows[i][0] + rows[i + 1][0]) / 2);
    for (const j of segs) {
      const k = (j + 1) % n;
      pushTri(a[j], a[k], b[k], mid, false);
      pushTri(a[j], b[k], b[j], mid, false);
    }
  }
  for (const [on, ring, dir] of [[capA, rings[0], V3(0, 0, -1)], [capB, rings[rings.length - 1], V3(0, 0, 1)]]) {
    if (!on) continue;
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

// wheel-arch surround: U-shaped band, tapered bell outline
function taArchOutline(hwB, hwT, vb, vt, r, n = 6) {
  const half = [new THREE.Vector2(-hwB, vb), new THREE.Vector2(-hwT, vt - r)];
  for (let i = 1; i <= n; i++) {
    const t = i / n, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
    half.push(new THREE.Vector2(-hwT * (a + b) + (-hwT + r) * c, (vt - r) * a + vt * (b + c)));
  }
  return [...half, ...half.map((p) => new THREE.Vector2(-p.x, p.y)).reverse()];
}
function taArchGeo(kind, hwB, hwT, vb, vt, r, b, depth) {
  const outer = taArchOutline(hwB, hwT, vb, vt, r);
  const inner = taArchOutline(hwB - b, hwT - b, vb, vt - b, Math.max(0.05, r - b * 0.5));
  const shape = new THREE.Shape(kind === 'frame' ? [...outer, ...inner.slice().reverse()] : inner);
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1 });
}

// ---------------------------------------------------------------- tiny batching kit
function taMat4(p, r) {
  _tE.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0);
  _tQ.setFromEuler(_tE);
  return new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), _tQ, _tOne);
}
function taKit(parent) {
  const buckets = new Map();
  const K = {};
  const push = (mat, g) => { if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat).push(g); };
  K.geo = (geo, mat, p = [0, 0, 0], r = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(taMat4(p, r));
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
    const q = new THREE.Quaternion().setFromUnitVectors(_tUp, d.normalize());
    const g = new THREE.CylinderGeometry(rad, rad, len, seg).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, _tOne));
    push(mat, g);
  };
  K.bolt = (p, dir, mat) => {
    const q = new THREE.Quaternion().setFromUnitVectors(_tUp, dir.clone().normalize());
    const g = new THREE.CylinderGeometry(0.018, 0.018, 0.022, 6).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, _tOne));
    push(mat, g);
  };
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
function taCanvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function taHullTexture() {
  return taCanvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#b3141b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,200,200' : '0,0,0'},${Math.random() * 0.07})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    for (let i = 0; i < 22; i++) { g.fillStyle = `rgba(60,10,10,${0.05 + Math.random() * 0.1})`; g.fillRect(Math.random() * w, Math.random() * h * 0.7, 1 + Math.random() * 2, 30 + Math.random() * 120); }
    const dirt = g.createLinearGradient(0, h * 0.55, 0, h);
    dirt.addColorStop(0, 'rgba(70,50,30,0)'); dirt.addColorStop(1, 'rgba(70,50,30,0.28)');
    g.fillStyle = dirt; g.fillRect(0, h * 0.55, w, h * 0.45);
    for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(255,225,225,0.25)'; g.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 26, 1); }
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h);
  }, true);
}
function taLogoTexture() {
  return taCanvasTex(1024, 320, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.lineJoin = 'round'; g.textBaseline = 'middle'; g.textAlign = 'left';
    for (let i = 0; i < 6; i++) {
      const y = 36 + i * 30, hw = 112 - i * 17, cx = 140;
      g.beginPath(); g.ellipse(cx, y, hw, 12, 0, 0, Math.PI * 2);
      g.lineWidth = 20; g.strokeStyle = '#000'; g.stroke();
      g.lineWidth = 9; g.strokeStyle = '#fff'; g.stroke();
    }
    const word = (txt, x, y, size) => {
      g.font = `italic 900 ${size}px "Arial Black", Arial, sans-serif`;
      g.lineWidth = 16; g.strokeStyle = '#000'; g.strokeText(txt, x, y);
      g.fillStyle = '#fff'; g.fillText(txt, x, y);
    };
    word('ATTACK', 290, 92, 150);
    word('TORNADO', 18, 244, 118);
    for (let i = 0; i < 260; i++) { g.clearRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 2); }
  });
}
function taFlowTexture() {
  return taCanvasTex(560, 110, (g, w, h) => {
    g.fillStyle = '#121214'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8202a'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
    g.strokeStyle = '#e9e9e9'; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'italic 900 56px "Arial Black", Arial, sans-serif';
    g.fillText('FLOWMASTER', w / 2, h * 0.46);
    g.fillStyle = '#c9c9c9'; g.font = '700 16px Arial, sans-serif';
    g.fillText('EXHAUST SYSTEMS', w / 2, h * 0.84);
  });
}
function taHydroTexture() {
  return taCanvasTex(320, 100, (g, w, h) => {
    g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c8202a'; g.lineWidth = 5; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#c8202a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 44px Arial, sans-serif'; g.fillText('Hydro Heal', w / 2, h * 0.38);
    g.font = '700 20px Arial, sans-serif'; g.fillText('LIFE CHANGING', w / 2, h * 0.76);
  });
}
function taTextTexture(lines, w, h, size, color = '#ffffff') {
  return taCanvasTex(w, h, (g) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 ${size}px Arial, sans-serif`;
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 4;
    lines.forEach((l, i) => g.fillText(l, w / 2, (h / (lines.length * 2)) * (1 + i * 2)));
  });
}
function taDecalMaterial(tex) {
  return new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.55, metalness: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}
function taMeshTexture() {
  const t = taCanvasTex(64, 64, (g, w, h) => {
    g.fillStyle = 'rgba(8,9,10,0.55)'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.9)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke();
  }, true);
  return t;
}

// ---------------------------------------------------------------- materials
let _taMats = null;
function taMaterials() {
  if (_taMats) return _taMats;
  const grain = taCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 90 + Math.random() * 90 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
  }, true);
  grain.repeat.set(3, 3);
  const steel = (color, metal, rough) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: 0.2, clearcoatRoughness: 0.45 });
    m.bumpMap = grain; m.bumpScale = 0.35;
    return m;
  };
  const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
  const hullMap = taHullTexture();
  const meshTex = taMeshTexture();
  meshTex.repeat.set(8, 8);
  _taMats = {
    hull: Object.assign(new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: hullMap, metalness: 0.15, roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.28, side: THREE.DoubleSide }), { bumpMap: grain, bumpScale: 0.3 }),
    hood: Object.assign(new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: hullMap, metalness: 0.15, roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.25 }), { bumpMap: grain, bumpScale: 0.25 }),
    plate: steel(0x23262a, 0.45, 0.55),
    plateDark: steel(0x0f1113, 0.5, 0.5),
    yellow: std(0xe6b800, 0.25, 0.45),
    steel: std(0x9aa1a6, 0.85, 0.32),
    darkSteel: std(0x3a4045, 0.8, 0.4),
    chrome: std(0xd5d8da, 0.95, 0.16),
    white: std(0xe9ebec, 0.1, 0.45),
    rubber: std(0x08090a, 0, 0.95),
    glass: new THREE.MeshStandardMaterial({ color: 0x1a2a33, metalness: 0.3, roughness: 0.06, transparent: true, opacity: 0.38, depthWrite: false }),
    lampGlass: new THREE.MeshStandardMaterial({ color: 0xcfd8dc, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }),
    head: new THREE.MeshStandardMaterial({ color: 0xfff2c9, emissive: 0xffe9a0, emissiveIntensity: 1.1 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xff9a1a, emissive: 0xff7a00, emissiveIntensity: 0.7 }),
    tail: Object.assign(new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.4 }), { userData: { vehicleTailLight: true, vehicleTailBaseIntensity: 1.4 } }),
    screen: new THREE.MeshStandardMaterial({ color: 0x0a1822, emissive: 0x2a9cff, emissiveIntensity: 0.9, roughness: 0.3 }),
    meshPanel: new THREE.MeshStandardMaterial({ map: meshTex, color: 0xffffff, transparent: true, roughness: 0.9, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false }),
    decalLogo: taDecalMaterial(taLogoTexture()),
    decalFlow: new THREE.MeshStandardMaterial({ map: taFlowTexture(), roughness: 0.5, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    decalHydro: new THREE.MeshStandardMaterial({ map: taHydroTexture(), roughness: 0.5, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    decalSponsor: taDecalMaterial(taTextTexture(['MeetSteveGreen.com', 'Water Bumper', 'Green Energy'], 512, 192, 48)),
    decalAg: taDecalMaterial(taTextTexture(['AGRICULTURAL RESEARCH VEHICLE'], 1024, 96, 56)),
    decalCowl: taDecalMaterial(taTextTexture(['TORNADOATTACK.COM'], 768, 80, 52)),
    tire: std(0x0b0c0d, 0, 0.95),
    tread: std(0x1a1c1e, 0, 1),
    rim: std(0xc3c9cd, 0.9, 0.3, { side: THREE.DoubleSide }),
    disc: std(0x4a4f54, 0.9, 0.45)
  };
  return _taMats;
}

// ---------------------------------------------------------------- wheels (same userData contract as DIV / main.js)
const _taWheelGeo = new Map();
function taWheelGeometries(r, w) {
  const key = r.toFixed(3) + '_' + w.toFixed(3);
  let d = _taWheelGeo.get(key);
  if (d) return d;
  const PI = Math.PI;
  const prof = [[0.52, -0.46], [0.64, -0.5], [0.86, -0.48], [0.97, -0.4], [1, -0.22], [1, 0.22], [0.97, 0.4], [0.86, 0.48], [0.64, 0.5], [0.52, 0.46]]
    .map(([a, b]) => new THREE.Vector2(r * a, w * b));
  const tire = new THREE.LatheGeometry(prof, 40);
  tire.rotateZ(PI / 2);
  const lugs = [], N = 30;
  for (let i = 0; i < N; i++) {
    const g = new THREE.BoxGeometry(w * 0.84, r * 0.07, r * 0.16);
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(i / N * PI * 2).multiply(new THREE.Matrix4().makeTranslation(0, r * 0.995, 0)));
    lugs.push(g);
  }
  const tread = mergeGeometries(lugs);
  lugs.forEach((g) => g.dispose());
  const parts = [];
  const barrel = new THREE.CylinderGeometry(r * 0.5, r * 0.5, w * 0.7, 32, 1, true);
  barrel.rotateZ(PI / 2);
  parts.push(barrel);
  const dish = new THREE.CylinderGeometry(r * 0.48, r * 0.48, w * 0.05, 32);
  dish.rotateZ(PI / 2); dish.translate(w * 0.28, 0, 0);
  parts.push(dish);
  const lip = new THREE.TorusGeometry(r * 0.5, r * 0.025, 8, 32);
  lip.rotateY(PI / 2); lip.translate(w * 0.34, 0, 0);
  parts.push(lip);
  const cap = new THREE.CylinderGeometry(r * 0.15, r * 0.15, w * 0.1, 20);
  cap.rotateZ(PI / 2); cap.translate(w * 0.33, 0, 0);
  parts.push(cap);
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * PI * 2;
    const nut = new THREE.CylinderGeometry(r * 0.024, r * 0.024, w * 0.06, 6);
    nut.rotateZ(PI / 2); nut.translate(w * 0.33, Math.cos(a) * r * 0.27, Math.sin(a) * r * 0.27);
    parts.push(nut);
    const hole = new THREE.CylinderGeometry(r * 0.05, r * 0.05, w * 0.02, 8);
    hole.rotateZ(PI / 2); hole.translate(w * 0.31, Math.cos(a + 0.39) * r * 0.38, Math.sin(a + 0.39) * r * 0.38);
    parts.push(hole);
  }
  const rim = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  const disc = new THREE.CylinderGeometry(r * 0.4, r * 0.4, w * 0.06, 32);
  disc.rotateZ(PI / 2); disc.translate(-w * 0.2, 0, 0);
  d = { tire, tread, rim, disc };
  _taWheelGeo.set(key, d);
  return d;
}
function addTAWheel(group, x, y, z, r, w, scale) {
  const D = taMaterials();
  const steer = new THREE.Group();
  steer.position.set(x, y, z);
  const spin = new THREE.Group();
  steer.add(spin);
  const g = taWheelGeometries(r, w);
  for (const [geo, mat] of [[g.tire, D.tire], [g.tread, D.tread], [g.rim, D.rim], [g.disc, D.disc]]) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    if (x < 0) m.rotation.y = Math.PI;
    spin.add(m);
  }
  Object.assign(steer.userData, { suspensionBaseY: y, suspensionRadius: r, spin, spinRadius: r * scale, isFront: z < 0, isVehicleWheel: true });
  group.add(steer);
  return steer;
}

// ---------------------------------------------------------------- body
function buildTABody(group, ground) {
  const PI = Math.PI;
  const D = taMaterials();
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'taBody';
  bodyGroup.position.y = ground;
  group.add(bodyGroup);
  const root = new THREE.Group();
  root.name = 'taHull';
  bodyGroup.add(root);
  const K = taKit(root);
  const rig = { anemo: null, spin: 0, windSpeed: 3 };
  const mount = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const decalOn = (mat, w, h, pos, n, rot = 0) => {
    const nn = n.clone().normalize();
    const x = new THREE.Vector3().crossVectors(_tUp, nn).normalize();
    const y = new THREE.Vector3().crossVectors(nn, x);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.copy(pos).addScaledVector(nn, 0.012);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, nn));
    if (rot) m.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), rot));
    root.add(m);
    return m;
  };
  const sidePos = (z, y, s) => V3(s * taSideX(z, y), y, z);
  const sideN = (s) => V3(s * 0.99, 0.06, 0).normalize();
  const upperN = (s) => V3(s * 0.78, 0.62, 0).normalize();
  const spUpper = (z, t, s) => taSidePt(z, 'C', 'D', t, s);
  const tube = (a, b, rad = 0.025) => K.bar(a, b, rad, D.yellow);

  // ---------- hull pieces: solid nose + tail, open cab shell in the middle ----------
  K.geo(taLoft(0, 3, TA_ALL, true, true), D.hull);
  K.geo(taLoft(3, 4, TA_LOW, false, false), D.hull);
  K.geo(taLoft(4, 5, TA_LOWROOF, false, false), D.hull);
  K.geo(taLoft(5, 8, TA_ALL, true, true), D.hull);

  // ---------- hood: seams, raised cowl plate, yellow brace rod ----------
  for (const z of [-2.05, -1.55]) K.box(1.5, 0.006, 0.012, D.plateDark, [0, taSt(z, 'yt') + 0.004, z]);
  for (const s of [-1, 1]) K.box(0.012, 0.006, 1.2, D.plateDark, [s * 0.62, taSt(-1.6, 'yt') + 0.004, -1.6]);
  {
    const zf = -1.55, zr = -0.93, hf = 0.3, hr = 0.56;
    const a = V3(-hf, taSt(zf, 'yt'), zf), b = V3(hf, taSt(zf, 'yt'), zf), c = V3(hr, taSt(zr, 'yt'), zr), d = V3(-hr, taSt(zr, 'yt'), zr);
    K.slab(a, b, c, d, 0.085, D.hood, V3(0, 1, 0));
    const yTop = (taSt(zr, 'yt') + taSt(zf, 'yt')) / 2 + 0.085;
    const t = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.065), D.decalCowl);
    t.rotation.set(-PI / 2, 0, PI);
    t.position.set(0, yTop + 0.012, -1.02);
    root.add(t);
    tube(V3(0.34, taSt(-1.75, 'yt') + 0.02, -1.75), V3(0.66, taSt(-0.95, 'yt') + 0.12, -0.95), 0.022);
    K.sph(0.035, D.yellow, [0.34, taSt(-1.75, 'yt') + 0.02, -1.75]);
  }

  // ---------- nose: lamp pod, corner lamps, rivet seams, ram bumper ----------
  {
    const z = -2.625;
    const a = V3(-0.5, 0.56, z), b = V3(0.5, 0.56, z), c = V3(0.66, 0.74, z), d = V3(-0.66, 0.74, z);
    K.slab(a, b, c, d, 0.05, D.plateDark, V3(0, 0, -1));
    const off = (p) => p.clone().add(V3(0, 0, -0.1));
    K.slab(off(a), off(b), off(c), off(d), 0.012, D.lampGlass, V3(0, 0, -1));
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p).add(V3(0, 0, -0.012)), off(q).add(V3(0, 0, -0.012)), 0.018, D.plateDark);
    for (const x of [-0.42, -0.14, 0.14, 0.42]) {
      K.cyl(0.082, 0.07, 0.06, 16, D.head, [x, 0.65, -2.68], [PI / 2, 0, 0]);
      K.geo(new THREE.TorusGeometry(0.088, 0.014, 6, 18), D.chrome, [x, 0.65, -2.71]);
    }
    tube(V3(-0.55, 0.6, -2.58), V3(-0.3, 0.7, -2.5), 0.02);
  }
  for (const s of [-1, 1]) {
    K.rbox(0.2, 0.12, 0.06, D.head, [s * 0.9, 0.62, -2.5], [0, -s * 0.98, 0], 0.025);
    K.rbox(0.12, 0.07, 0.05, D.amber, [s * 0.93, 0.5, -2.46], [0, -s * 0.98, 0], 0.02);
    for (let i = 0; i < 8; i++) {
      const t = i / 7, p = i < 4 ? taSidePt(-2.38, 'A', 'B', t * 1.0 + 0.0, s) : taSidePt(-2.38, 'B', 'C', (i - 4) / 3, s);
      K.bolt([p.x + s * 0.01, p.y, p.z - 0.005], V3(s * 0.7, 0, -0.5), D.steel);
    }
    K.rbox(0.9, 0.42, 0.2, D.plateDark, [s * 0.9, 0.31, -2.5], [0, -s * 0.98, 0], 0.04);
    K.rbox(0.08, 0.12, 0.2, D.plateDark, [s * 0.5, 0.18, -2.95], null, 0.02);
  }
  K.rbox(1.72, 0.42, 0.34, D.plateDark, [0, 0.31, -2.72], null, 0.05);
  K.rbox(1.74, 0.05, 0.36, D.plate, [0, 0.52, -2.72], null, 0.015);
  K.rbox(1.5, 0.05, 0.5, D.plateDark, [0, 0.1, -2.62], null, 0.015);
  for (const x of [-0.7, -0.35, 0, 0.35, 0.7]) K.box(0.04, 0.3, 0.02, D.plate, [x, 0.31, -2.895]);
  for (const s of [-1, 1]) K.geo(new THREE.TorusGeometry(0.06, 0.016, 6, 14), D.steel, [s * 0.5, 0.2, -2.9]);

  // ---------- cab: raked windshield + cage, wipers ----------
  {
    const z0 = -0.88, z1 = -0.12, uu = 0.94;
    const a = taRoofPt(z0, uu).setX(-taSt(z0, 'wt') * uu), b = taRoofPt(z0, uu);
    const c = taRoofPt(z1, uu), d = taRoofPt(z1, uu).setX(-taSt(z1, 'wt') * uu);
    const hint = V3(0, 0.915, -0.4);
    K.slab(a, b, c, d, 0.02, D.glass, hint);
    const off = (p, k = 0.03) => p.clone().addScaledVector(hint, k);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.03, D.plateDark);
    const P = (t) => a.clone().lerp(b, t), Q = (t) => d.clone().lerp(c, t);
    for (const [p, q] of [[0.08, 0.4], [0.92, 0.6], [0.5, 0.5]]) tube(off(P(p), -0.07), off(Q(q), -0.07), 0.022);
    tube(off(Q(0.02), -0.07), off(Q(0.98), -0.07), 0.025);
    tube(off(P(0.02), -0.07), off(P(0.98), -0.07), 0.025);
    for (const s of [-1, 1]) {
      const pivot = P(0.5 + s * 0.12).addScaledVector(hint, 0.05);
      K.bar(pivot, pivot.clone().add(V3(s * 0.42, 0.12, 0)), 0.01, D.plateDark, 4);
    }
  }
  for (const s of [-1, 1]) {
    const n = upperN(s), z0 = -0.85, z1 = 0.9;
    const a = spUpper(z0, 0.05, s), b = spUpper(z1, 0.05, s), c = spUpper(z1, 0.95, s), d = spUpper(z0, 0.95, s);
    K.slab(a, b, c, d, 0.02, D.glass, n);
    const off = (p) => p.clone().addScaledVector(n, 0.03);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.032, D.yellow);
    tube(off(spUpper(0.2, 0.05, s)), off(spUpper(0.2, 0.95, s)), 0.022);
    // door seams and latch
    for (const z of [-0.95, 0.9]) {
      const nn = sideN(s);
      K.bar(taPt(z, 'A', s).addScaledVector(nn, 0.008), taPt(z, 'C', s).addScaledVector(nn, 0.008), 0.009, D.plateDark);
    }
    K.rbox(0.05, 0.03, 0.14, D.chrome, [sidePos(0.7, 0.98, s).x + s * 0.02, 0.98, 0.7], null, 0.01);
    K.box(0.04, 0.06, 0.24, D.plateDark, [taSideX(1.12, 1.02) * s + s * 0.015, 1.02, 1.12]);
    // inner door cards
    const inN = V3(-s, 0, 0);
    K.slab(taPt(-0.88, 'A', s), taPt(0.93, 'A', s), taPt(0.93, 'B', s), taPt(-0.88, 'B', s), 0.03, D.plateDark, inN);
    K.slab(taPt(-0.88, 'B', s), taPt(0.93, 'B', s), taPt(0.93, 'C', s), taPt(-0.88, 'C', s), 0.03, D.plateDark, inN);
  }

  // ---------- interior + yellow roll cage ----------
  K.rbox(1.76, 0.2, 0.32, D.plateDark, [0, 0.9, -0.72], null, 0.03);
  K.rbox(0.62, 0.02, 0.18, D.screen, [0.4, 1.02, -0.62], [-0.5, 0, 0], 0.005);
  K.rbox(1.7, 0.04, 1.8, D.plateDark, [0, 0.42, 0.02], null, 0.01);
  for (const x of [-0.38, 0.38]) {
    K.rbox(0.48, 0.12, 0.5, D.plateDark, [x, 0.56, 0.15], null, 0.04);
    K.rbox(0.48, 0.66, 0.1, D.plateDark, [x, 0.92, 0.42], [-0.12, 0, 0], 0.04);
    K.box(0.07, 0.05, 0.4, D.yellow, [x * 1.5, 0.62, 0.15]);
  }
  K.sph(0.17, D.white, [-0.38, 1.22, 0.36]);
  K.rbox(0.3, 0.2, 0.22, D.plateDark, [-0.38, 0.98, 0.3], null, 0.05);
  K.geo(new THREE.TorusGeometry(0.15, 0.02, 6, 20), D.rubber, [-0.38, 1.0, -0.42], [-0.85, 0, 0]);
  K.rbox(0.18, 0.14, 0.24, D.plate, [0, 0.58, 0.22], null, 0.03);
  K.rbox(0.3, 0.2, 0.04, D.screen, [0.4, 0.98, -0.5], [-0.3, 0, 0], 0.01);
  const roofY = (z) => taSt(z, 'yt') - 0.05;
  for (const s of [-1, 1]) {
    tube(V3(s * 0.8, 0.44, 0.58), V3(s * 0.73, roofY(0.58), 0.58), 0.028);
    tube(V3(s * 0.84, 1.02, -0.86), V3(s * 0.74, roofY(-0.12), -0.12), 0.03);
    tube(V3(s * 0.8, 0.44, -0.8), V3(s * 0.84, 1.02, -0.86), 0.028);
    tube(V3(s * 0.74, roofY(-0.12), -0.12), V3(s * 0.73, roofY(0.58), 0.58), 0.026);
    tube(V3(s * 0.88, 0.76, -0.8), V3(s * 0.88, 0.76, 0.58), 0.024);
    tube(V3(s * 0.88, 0.96, -0.8), V3(s * 0.88, 0.96, 0.58), 0.024);
    tube(V3(s * 0.88, 0.76, 0.58), V3(s * 0.88, 0.96, -0.1), 0.02);
    tube(V3(s * 0.8, 0.5, 0.58), V3(s * 0.2, roofY(0.58), 0.58), 0.02);
    tube(V3(s * 0.5, roofY(-0.12), -0.12), V3(s * 0.5, roofY(0.58), 0.58), 0.02);
  }
  tube(V3(-0.73, roofY(0.58), 0.58), V3(0.73, roofY(0.58), 0.58), 0.028);
  tube(V3(-0.74, roofY(-0.12), -0.12), V3(0.74, roofY(-0.12), -0.12), 0.028);
  tube(V3(-0.84, 0.98, -0.86), V3(0.84, 0.98, -0.86), 0.026);

  // ---------- black fender-arch surrounds with mesh covers (wheels peek through) ----------
  for (const s of [-1, 1]) for (const zc of TA_AXLES) {
    const wall = Math.abs(taSideX(zc, 0.5));
    const make = (kind, depth, xStart, hwB, hwT, vb, vt, r, b) => {
      const g = taArchGeo(kind, hwB, hwT, vb, vt, r, b, depth);
      g.rotateY(s * PI / 2);
      g.translate(s * xStart, 0, zc);
      return g;
    };
    K.geo(make('frame', 0.26, wall - 0.01, 0.66, 0.54, 0.2, 1.0, 0.22, 0.1), D.plateDark);
    K.geo(make('fill', 0.012, wall + 0.006, 0.66, 0.54, 0.2, 1.0, 0.22, 0.1), D.plateDark);
    const panel = make('fill', 0.012, wall + 0.235, 0.66, 0.54, 0.2, 1.0, 0.22, 0.1);
    const pm = new THREE.Mesh(panel, D.meshPanel);
    root.add(pm);
    for (let i = 0; i < 6; i++) {
      const a = (i / 5) * PI;
      K.bolt([s * (wall + 0.265), 0.62 + Math.sin(a) * 0.3, zc + Math.cos(a) * 0.5 * (a > 0 ? 1 : 1)], V3(s, 0, 0), D.steel);
    }
  }

  // ---------- rocker skirts, side decals ----------
  for (const s of [-1, 1]) {
    K.rbox(0.12, 0.3, 1.95, D.plateDark, [s * 1.04, 0.35, -0.08], null, 0.03);
    K.box(0.1, 0.02, 1.9, D.plate, [s * 1.045, 0.52, -0.08]);
    for (let z = -0.95; z <= 0.8; z += 0.35) K.bolt([s * 1.105, 0.35, z], V3(s, 0, 0), D.steel);
    K.rbox(0.1, 0.16, 0.5, D.plateDark, [s * 1.03, 0.4, -1.22], null, 0.03);
    K.rbox(0.1, 0.16, 0.5, D.plateDark, [s * 1.03, 0.4, 1.12], null, 0.03);
    decalOn(D.decalLogo, 1.72, 0.54, sidePos(-0.05, 0.86, s), sideN(s), -s * 0.27);
    decalOn(D.decalFlow, 1.0, 0.196, sidePos(0.1, 0.6, s), sideN(s));
    decalOn(D.decalHydro, 0.6, 0.19, sidePos(1.12, 0.96, s), sideN(s));
    decalOn(D.decalSponsor, 0.95, 0.356, sidePos(1.95, 0.72, s), sideN(s));
    decalOn(D.decalAg, 1.4, 0.13, V3(s * 1.104, 0.36, 0.2), V3(s, 0, 0));
    K.box(0.04, 0.05, 0.22, D.plateDark, [taSideX(1.15, 0.95) * s + s * 0.015, 0.95, 1.15]);
    K.bar(taSidePt(-2.2, 'B', 'C', 0.0, s).addScaledVector(sideN(s), 0.01), taSidePt(2.4, 'B', 'C', 0.0, s).addScaledVector(sideN(s), 0.01), 0.008, D.plateDark);
  }

  // ---------- roof: instrument rack, whips, GPS, weather mast ----------
  for (const s of [-1, 1]) {
    for (const z of [0.25, 0.8]) K.bar(V3(s * 0.6, taSt(z, 'yt'), z), V3(s * 0.6, taSt(z, 'yt') + 0.14, z), 0.014, D.darkSteel);
    K.bar(V3(s * 0.6, taSt(0.25, 'yt') + 0.14, 0.25), V3(s * 0.6, taSt(0.8, 'yt') + 0.14, 0.8), 0.014, D.darkSteel);
  }
  K.bar(V3(-0.6, taSt(0.25, 'yt') + 0.14, 0.25), V3(0.6, taSt(0.25, 'yt') + 0.14, 0.25), 0.014, D.darkSteel);
  K.bar(V3(-0.6, taSt(0.8, 'yt') + 0.14, 0.8), V3(0.6, taSt(0.8, 'yt') + 0.14, 0.8), 0.014, D.darkSteel);
  K.rbox(0.42, 0.11, 0.3, D.white, [0.28, taSt(0.5, 'yt') + 0.07, 0.5], null, 0.02);
  K.rbox(0.3, 0.09, 0.26, D.plateDark, [-0.2, taSt(0.5, 'yt') + 0.06, 0.55], null, 0.02);
  K.cyl(0.08, 0.09, 0.05, 14, D.white, [0.05, taSt(0.1, 'yt') + 0.03, 0.1]);
  K.sph(0.07, D.white, [0.05, taSt(0.1, 'yt') + 0.06, 0.1]);
  K.cyl(0.07, 0.07, 0.1, 12, D.plateDark, [-0.1, taSt(0.2, 'yt') + 0.05, 0.2]);
  K.bar(V3(0.35, 1.42, -0.05), V3(0.95, 2.15, -0.45), 0.008, D.white, 4);
  K.bar(V3(-0.35, 1.42, 0.0), V3(-0.85, 2.0, -0.3), 0.008, D.white, 4);
  K.bar(V3(0.7, 1.4, 0.7), V3(1.0, 1.9, 1.4), 0.007, D.white, 4);
  for (const [x, z] of [[0.35, -0.05], [-0.35, 0.0], [0.7, 0.7]]) K.cyl(0.035, 0.045, 0.04, 8, D.plateDark, [x, 1.43, z]);
  {
    const mx = -0.5, mz = 0.85, my = taSt(0.85, 'yt');
    K.cyl(0.07, 0.08, 0.06, 12, D.plateDark, [mx, my + 0.03, mz]);
    K.bar(V3(mx, my, mz), V3(mx, my + 1.4, mz), 0.022, D.chrome, 8);
    K.rbox(0.16, 0.14, 0.12, D.white, [mx, my + 0.9, mz], null, 0.025);
    K.sph(0.05, D.white, [mx, my + 1.0, mz]);
    K.bar(V3(mx, my + 0.5, mz), V3(mx, my + 0.5, mz - 0.3), 0.01, D.steel, 5);
    K.box(0.02, 0.1, 0.16, D.steel, [mx, my + 0.5, mz - 0.34]);
    for (const k of [-1, 1]) K.bar(V3(mx, my + 0.3, mz), V3(mx + k * 0.1, my, mz + 0.18), 0.008, D.darkSteel, 4);
    const an = mount(root, mx, my + 1.44, mz);
    const A = taKit(an);
    A.cyl(0.03, 0.03, 0.06, 8, D.plateDark, [0, 0, 0]);
    for (let i = 0; i < 3; i++) {
      const a = i * PI * 2 / 3, ex = Math.cos(a) * 0.17, ez = Math.sin(a) * 0.17;
      A.bar(V3(0, 0.02, 0), V3(ex, 0.02, ez), 0.008, D.steel, 5);
      A.cyl(0.04, 0.025, 0.06, 8, D.steel, [ex, 0.02, ez]);
    }
    A.flush();
    rig.anemo = an;
  }

  // ---------- rear ----------
  for (const s of [-1, 1]) {
    K.rbox(0.34, 0.14, 0.06, D.tail, [s * 0.74, 0.72, 2.7], null, 0.025);
    K.rbox(0.38, 0.18, 0.04, D.plateDark, [s * 0.74, 0.72, 2.685], null, 0.03);
    K.cyl(0.055, 0.045, 0.2, 12, D.chrome, [s * 0.5, 0.2, 2.8], [PI / 2, 0, 0]);
    K.cyl(0.035, 0.035, 0.21, 12, D.rubber, [s * 0.5, 0.2, 2.805], [PI / 2, 0, 0]);
    K.bar(V3(s * 0.5, 0.22, 1.9), V3(s * 0.5, 0.22, 2.75), 0.05, D.darkSteel, 10);
  }
  K.rbox(2.0, 0.26, 0.22, D.plateDark, [0, 0.4, 2.76], null, 0.05);
  K.rbox(1.9, 0.04, 0.24, D.plate, [0, 0.55, 2.76], null, 0.015);
  K.box(0.2, 0.12, 0.3, D.darkSteel, [0, 0.38, 2.98]);
  for (const x of [-0.25, 0, 0.25]) K.box(0.14, 0.012, 0.03, D.plateDark, [x, taSt(1.1, 'yt') + 0.004, 1.1]);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) K.box(0.012, 0.05, 0.18, D.plateDark, [taSideX(1.55, 1.0) * s + s * 0.008, 0.86 + i * 0.04, 1.7 + i * 0.02]);

  // ---------- underbody ----------
  for (const z of TA_AXLES) {
    K.cyl(0.07, 0.07, 2.0, 10, D.darkSteel, [0, TA_WHEEL_R, z], [0, 0, PI / 2]);
    K.sph(0.2, D.darkSteel, [0, TA_WHEEL_R, z]);
  }
  K.cyl(0.05, 0.05, 3.3, 8, D.darkSteel, [0, 0.46, -0.07], [PI / 2, 0, 0]);
  K.rbox(1.5, 0.05, 1.8, D.plateDark, [0, 0.33, -1.6], null, 0.01);
  K.rbox(1.5, 0.05, 1.2, D.plateDark, [0, 0.33, 1.6], null, 0.01);

  K.flush();
  return { bodyGroup, rig };
}

function cloneMaterials(root) {
  const cache = new Map();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const wasArray = Array.isArray(obj.material);
    const cloned = (wasArray ? obj.material : [obj.material]).map((mat) => {
      let c = cache.get(mat);
      if (!c) { c = mat.clone(); cache.set(mat, c); }
      return c;
    });
    obj.material = wasArray ? cloned : cloned[0];
  });
}

export function updateTA(dt) {
  for (const rig of _taRigs) {
    if (!rig.anemo) continue;
    rig.spin += dt * (2 + rig.windSpeed * 1.5);
    rig.anemo.rotation.y = rig.spin;
  }
}
export function setTAWindSpeed(group, speed) {
  if (group && group.userData && group.userData.taRig) group.userData.taRig.windSpeed = speed;
}

export function addTATag(group) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 160);
  ctx.strokeStyle = '#ff3b30'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.roundRect(12, 12, 488, 136, 24); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = '900 92px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = 10; ctx.strokeStyle = '#ff3b30';
  ctx.strokeText('TA', 256, 82); ctx.fillText('TA', 256, 82);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, alphaTest: 0.01, depthTest: false, depthWrite: false, toneMapped: false }));
  tag.position.set(0, 3.9, 0);
  tag.scale.set(2.2, 0.69, 1);
  tag.renderOrder = 1000;
  tag.name = 'taTag';
  tag.userData.noAO = true;
  group.add(tag);
}

export const TA_DEPLOY_LOWER_DISTANCE = 0.12;
export function deployTA(group, progress) {
  const body = group && group.userData && group.userData.taBody;
  if (!body) return;
  const t = THREE.MathUtils.smoothstep(THREE.MathUtils.clamp(progress, 0, 1), 0, 1);
  body.position.y = group.userData.taGround - TA_DEPLOY_LOWER_DISTANCE * t;
}

let _localTABuilt = false;
export function buildTornadoAttack(group, addRotatingBeacon, opts = {}) {
  const isLocal = !_localTABuilt;
  _localTABuilt = true;
  const buildOpts = addRotatingBeacon && typeof addRotatingBeacon === 'object' ? addRotatingBeacon : opts;
  const ground = typeof buildOpts.ground === 'number' ? buildOpts.ground : 0.08;
  const scale = typeof buildOpts.scale === 'number' ? buildOpts.scale : TA_GROUP_SCALE;

  const { bodyGroup, rig } = buildTABody(group, ground);
  for (const z of TA_AXLES) for (const s of [-1, 1]) {
    addTAWheel(group, s * TA_WHEEL_X, ground + TA_WHEEL_R, z, TA_WHEEL_R, TA_WHEEL_W, scale);
  }
  const armor = new THREE.Group();
  armor.name = 'taDeploymentArmor';
  armor.userData.taRig = rig;
  group.add(armor);

  group.scale.set(1.5, 1.8, 1.55);
  group.userData.devDeploymentBody = bodyGroup;
  group.userData.devDeploymentArmor = armor;
  group.userData.taRig = rig;
  cloneMaterials(group);
  if (isLocal) _taRigs.push(rig);
  return group;
}
export const buildTA = buildTornadoAttack;