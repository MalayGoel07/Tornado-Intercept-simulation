// =====================================================================================
//  DIV (Developer Interceptor Vehicle) - redesigned from the reference photo
//
//  Faceted wedge hull with a low blunt nose + shark-mouth decal, raked windshield cab with
//  a 4-lamp header bar, tall whip antenna + weather mast, stepped rear body with dark
//  slanted ram struts, weathered blue-grey steel, wheels hidden behind full-length skirts.
//  Own hull loft / own batcher: no dependency on TIV2.js.
//
//  This module owns the DIV vehicle builder. DevEvent.js re-exports its public API.
// =====================================================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DIV_PAD_REACH = 0.15;   // body-local y of the ground once the body has lowered (DEV_DEPLOY_LOWER_DISTANCE)
const DIV_SPADE_LEN = 0.5;
const DIV_WHEEL_R = 0.68, DIV_WHEEL_W = 0.5, DIV_WHEEL_X = 1.2;
const DIV_AXLES = [-2.9, -1.2, 1.8, 3.35];

const _dE = new THREE.Euler(), _dQ = new THREE.Quaternion(), _dOne = new THREE.Vector3(1, 1, 1), _dUp = new THREE.Vector3(0, 1, 0);
const _divColA = new THREE.Color(), _divColB = new THREE.Color();
const _divRigs = [];
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- hull stations (my own table)
//            z      yb    wb    wl    yl    ws    ys    wt    yt
//  yb/wb bottom edge, yl/wl top of the vertical lower side, ys/ws shoulder after the tumblehome, yt/wt roof edge
const DIV_ST = [
  [-4.60, 0.19, 0.95, 1.05, 0.92, 0.98, 1.04, 0.78, 1.10],   // blunt nose face, lowered to steepen the hood angle
  [-4.15, 0.29, 1.45, 1.55, 1.17, 1.50, 1.29, 1.15, 1.37],   // nose facets widen to full width
  [-2.40, 0.40, 1.55, 1.62, 1.42, 1.56, 1.68, 1.30, 1.84],   // raised engine hood
  [-2.28, 0.40, 1.55, 1.62, 1.44, 1.56, 1.70, 1.28, 1.88],   // raised windshield base
  [-1.25, 0.40, 1.55, 1.62, 1.15, 1.40, 1.85, 1.05, 2.52],   // raked windshield top / cab roof front
  [0.60, 0.40, 1.55, 1.62, 1.15, 1.38, 1.90, 1.02, 2.58],    // cab roof rear
  [0.80, 0.40, 1.55, 1.62, 1.18, 1.42, 2.00, 1.08, 2.64],    // taller rear body begins
  [2.60, 0.40, 1.55, 1.62, 1.18, 1.40, 2.02, 1.05, 2.64],
  [2.75, 0.40, 1.55, 1.62, 1.18, 1.38, 1.95, 1.02, 2.34],    // roof steps down
  [4.00, 0.42, 1.50, 1.56, 1.12, 1.30, 1.80, 0.95, 2.24],
  [4.55, 0.45, 1.25, 1.32, 1.00, 1.15, 1.45, 0.80, 1.62]     // sloped tail
];
const DIV_K = ['yb', 'wb', 'wl', 'yl', 'ws', 'ys', 'wt', 'yt'];
function divSt(z, key) {
  const k = DIV_K.indexOf(key) + 1, t = DIV_ST;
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
function divPt(z, name, s = 1) {
  const g = (k) => divSt(z, k);
  if (name === 'A') return V3(s * g('wb'), g('yb'), z);
  if (name === 'B') return V3(s * g('wl'), g('yl'), z);
  if (name === 'C') return V3(s * g('ws'), g('ys'), z);
  return V3(s * g('wt'), g('yt'), z);
}
const divSidePt = (z, from, to, t, s) => divPt(z, from, s).lerp(divPt(z, to, s), t);
const divRoofPt = (z, u) => V3(divSt(z, 'wt') * u, divSt(z, 'yt'), z);

function divLoftGeometry() {
  const ringOf = (r) => {
    const [z, yb, wb, wl, yl, ws, ys, wt, yt] = r;
    const R = [[wb, yb], [wl, yl], [ws, ys], [wt, yt]];
    return [...R, ...R.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => V3(x, y, z));
  };
  const rings = DIV_ST.map(ringOf);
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
    const mid = V3(0, (DIV_ST[i][1] + DIV_ST[i + 1][8]) / 2, (DIV_ST[i][0] + DIV_ST[i + 1][0]) / 2);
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

// ---------------------------------------------------------------- tiny batching kit
function divMat4(p, r) {
  _dE.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0);
  _dQ.setFromEuler(_dE);
  return new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), _dQ, _dOne);
}
function divKit(parent) {
  const buckets = new Map();
  const K = {};
  const push = (mat, g) => { if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat).push(g); };
  K.geo = (geo, mat, p = [0, 0, 0], r = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(divMat4(p, r));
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
  // thick plate lying on a surface: corners a,b,c,d, offset along the normal facing `hint`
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
function divHullTexture() {
  return divCanvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#5d6c78'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.08})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(20,26,32,${0.05 + Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h * 0.6, 1 + Math.random() * 2, 40 + Math.random() * 150); }   // rain streaks
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(110,70,40,${0.06 + Math.random() * 0.1})`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 3 + Math.random() * 14, 2 + Math.random() * 8, 0, 0, Math.PI * 2); g.fill(); }   // rust
    for (let i = 0; i < 30; i++) { g.fillStyle = 'rgba(200,210,220,0.3)'; g.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 30, 1); }   // scratches
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
    g.strokeRect(0, 0, w, h);
  }, true);
}
function divSharkTexture() {
  return divCanvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#4a3527'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,200,150' : '0,0,0'},${Math.random() * 0.1})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 6, 1 + Math.random() * 3); }
    const top = [[0, 0.1], [0.12, 0.28], [0.36, 0.62], [1, 0.1]].map(([x, y]) => [x * w, y * h]);
    const bot = [[0, 0.3], [0.14, 0.54], [0.36, 0.9], [1, 0.3]].map(([x, y]) => [x * w, y * h]);
    // gum band + black mouth
    g.fillStyle = '#b01820';
    g.beginPath(); g.moveTo(top[0][0], top[0][1] - 26); top.forEach(([x, y]) => g.lineTo(x, y - 26)); for (let i = top.length - 1; i >= 0; i--) g.lineTo(top[i][0], top[i][1]); g.closePath(); g.fill();
    g.fillStyle = '#050607';
    g.beginPath(); top.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1]); g.closePath(); g.fill();
    g.fillStyle = '#e9e6dc';
    g.beginPath(); bot.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1] + 30); g.closePath(); g.fill();
    const teeth = (poly, down, fill) => {
      g.lineWidth = 2.5; g.strokeStyle = '#0a0a0a'; g.fillStyle = fill;
      for (let s = 0; s < poly.length - 1; s++) {
        const [x0, y0] = poly[s], [x1, y1] = poly[s + 1];
        const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len / 36));
        let nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
        if ((ny > 0) !== down) { nx = -nx; ny = -ny; }
        for (let i = 0; i < n; i++) {
          const ax = x0 + (x1 - x0) * i / n, ay = y0 + (y1 - y0) * i / n, bx = x0 + (x1 - x0) * (i + 1) / n, by = y0 + (y1 - y0) * (i + 1) / n;
          g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo((ax + bx) / 2 + nx * 34, (ay + by) / 2 + ny * 34); g.closePath(); g.fill(); g.stroke();
        }
      }
    };
    teeth(top, true, '#f1efe6');
    teeth(bot, false, '#101214');
  });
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

// ---------------------------------------------------------------- DIV materials
let _divMats = null;
function divMaterials() {
  if (_divMats) return _divMats;
  const grain = divCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 90 + Math.random() * 90 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
  }, true);
  grain.repeat.set(3, 3);
  const steel = (color, metal, rough, tint) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: 0.2, clearcoatRoughness: 0.45 });
    m.bumpMap = grain; m.bumpScale = 0.4;
    if (tint) m.userData.devTint = true;
    return m;
  };
  const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
  const hullMap = divHullTexture();
  const hullMat = (color, metal, rough) => {
    const m = new THREE.MeshPhysicalMaterial({ color, map: hullMap, metalness: metal, roughness: rough, clearcoat: 0.15, clearcoatRoughness: 0.5 });
    m.bumpMap = grain; m.bumpScale = 0.35;
    return m;
  };
  const glow = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.3 });
  glow.userData.devTint = true; glow.userData.devGlow = true;
  const lamp = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 1.6, roughness: 0.3 });
  lamp.userData.divLamp = true;
  _divMats = {
    hull: hullMat(0x8f99a2, 0.55, 0.5),
    hood: hullMat(0xffffff, 0.45, 0.45),
    plate: steel(0x2a2f33, 0.65, 0.42, false),
    plateDark: steel(0x15181b, 0.7, 0.4, false),
    accent: steel(0xffffff, 0.45, 0.35, true),
    glow, lamp,
    shark: new THREE.MeshStandardMaterial({ map: divSharkTexture(), roughness: 0.7, metalness: 0.25 }),
    badge: (() => {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 256, 64);
      g.strokeStyle = '#ff2ea6'; g.lineWidth = 4; g.strokeRect(3, 3, 250, 58);
      g.fillStyle = '#ffffff'; g.font = '900 44px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DIV', 128, 34);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
    })(),
    hazard: divHazardMaterial(),
    decalDiv: divDecalMaterial('DIV-01', 'DEVELOPER INTERCEPTOR'),
    decalWarn: divDecalMaterial('DANGER', 'ARMOURED VEHICLE', '#a8231f', '#ffffff', '#ffd54a'),
    yellow: std(0xe0b62d, 0.2, 0.5),
    red: std(0xa8231f, 0.3, 0.5),
    white: std(0xe9ebec, 0.1, 0.45),
    steel: std(0x9aa1a6, 0.85, 0.32),
    darkSteel: std(0x3a4045, 0.8, 0.4),
    chrome: std(0xd5d8da, 0.95, 0.16),
    rubber: std(0x08090a, 0, 0.95),
    glass: new THREE.MeshStandardMaterial({ color: 0x0e2230, metalness: 0.4, roughness: 0.08, transparent: true, opacity: 0.82 }),
    head: new THREE.MeshStandardMaterial({ color: 0xfff2c9, emissive: 0xffe9a0, emissiveIntensity: 1.1 }),
    tail: Object.assign(new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.4 }), { userData: { vehicleTailLight: true, vehicleTailBaseIntensity: 1.4 } }),
    beacon: new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff0000, emissiveIntensity: 2.2 }),
    tire: std(0x0b0c0d, 0, 0.95),
    tread: std(0x1a1c1e, 0, 1),
    rim: std(0x9aa1a6, 0.9, 0.3, { side: THREE.DoubleSide }),
    disc: std(0x555b60, 0.9, 0.4)
  };
  return _divMats;
}

// ---------------------------------------------------------------- wheels (same userData contract as main.js addWheel)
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
  Object.assign(steer.userData, { suspensionBaseY: y, suspensionRadius: r, spin, spinRadius: r * scale, isFront: z < 0, isVehicleWheel: true });
  group.add(steer);
  return steer;
}

// ---------------------------------------------------------------- body + rig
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
    skirts: [], outriggers: [], rollers: [], plow: null, spades: [],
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
  // flat decal lying on a surface with outward normal n (text upright)
  const decalOn = (mat, w, h, pos, n, uRange) => {
    const nn = n.clone().normalize();
    const x = new THREE.Vector3().crossVectors(_dUp, nn).normalize();
    const y = new THREE.Vector3().crossVectors(nn, x);
    const geo = new THREE.PlaneGeometry(w, h);
    if (uRange) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uRange[0] + (uRange[1] - uRange[0]) * uv.getX(i)); }
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos).addScaledVector(nn, 0.012);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, nn));
    root.add(m);
    return m;
  };
  const sideN = (s) => V3(s * 0.954, 0.3, 0).normalize();
  const sp = (z, t, s) => divSidePt(z, 'B', 'C', t, s);
  const spUpper = (z, t, s) => divSidePt(z, 'C', 'D', t, s);
  const upperSideN = (s) => V3(s * 0.83, 0.56, 0).normalize();

  // ---------- hull: faceted wedge loft + lighter hood plate ----------
  K.geo(divLoftGeometry(), D.hull);
  K.slab(divRoofPt(-4.42, 0.9).setX(-divSt(-4.42, 'wt') * 0.9), divRoofPt(-4.42, 0.9), divRoofPt(-2.45, 0.9), divRoofPt(-2.45, 0.9).setX(-divSt(-2.45, 'wt') * 0.9), 0.03, D.hood, V3(0, 1, 0));
  for (let i = 0; i < 6; i++) { const z = -3.9 + i * 0.2; for (const s of [-1, 1]) K.box(0.62, 0.02, 0.09, D.plateDark, [s * 0.45, divSt(z, 'yt') + 0.04, z]); }
  for (const z of [-4.3, -3.6, -2.9, -2.55]) for (const u of [-0.8, -0.4, 0.4, 0.8]) K.bolt([divSt(z, 'wt') * u, divSt(z, 'yt') + 0.035, z], _dUp, D.steel);

  // ---------- nose: shark mouth wraps the front face and both facets ----------
  decalOn(D.shark, 1.7, 0.5, V3(0, 0.52, -4.6), V3(0, 0, -1), [0.207, 0.793]);
  decalOn(D.shark, 0.66, 0.5, V3(-1.2, 0.545, -4.375), V3(-0.45, 0, -0.5), [0.793, 1]);
  decalOn(D.shark, 0.66, 0.5, V3(1.2, 0.545, -4.375), V3(0.45, 0, -0.5), [0, 0.207]);
  for (const s of [-1, 1]) {
    K.rbox(0.42, 0.12, 0.1, D.plateDark, [s * 0.62, divSt(-4.45, 'yt') + 0.03, -4.5], null, 0.03);
    K.rbox(0.34, 0.07, 0.04, D.head, [s * 0.62, divSt(-4.45, 'yt') + 0.03, -4.56], null, 0.015);
    K.rbox(0.1, 0.5, 0.1, D.plateDark, [s * 0.98, 0.52, -4.58], null, 0.02);   // nose corner guards
    K.box(0.08, 0.12, 0.2, D.red, [s * 0.5, 0.2, -4.62]);                      // tow hooks
  }
  K.rbox(1.9, 0.07, 0.1, D.plateDark, [0, 0.25, -4.58], null, 0.02);           // chin rail
  K.bar(V3(-0.9, 0.32, -4.63), V3(0.9, 0.32, -4.63), 0.025, D.glow);

  // ---------- cab: raked windshield with frame + centre post ----------
  {
    const uu = 0.86, z0 = -2.2, z1 = -1.35;
    const a = divRoofPt(z0, uu).setX(-divSt(z0, 'wt') * uu), b = divRoofPt(z0, uu);
    const c = divRoofPt(z1, uu), d = divRoofPt(z1, uu).setX(-divSt(z1, 'wt') * uu);
    const hint = V3(0, 0.731, -0.682);
    K.slab(a, b, c, d, 0.03, D.glass, hint);
    const off = (p) => p.clone().addScaledVector(hint, 0.035);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.04, D.plateDark);
    K.bar(off(a.clone().lerp(b, 0.5)), off(d.clone().lerp(c, 0.5)), 0.035, D.plateDark);
    K.bar(off(a.clone().lerp(d, 0.5)), off(b.clone().lerp(c, 0.5)), 0.03, D.plateDark);
  }
  for (const s of [-1, 1]) {
    const n = upperSideN(s);
    for (const [z0, z1] of [[-0.8, 0.3]]) {
      const a = spUpper(z0, 0.22, s), b = spUpper(z1, 0.22, s), c = spUpper(z1, 0.82, s), d = spUpper(z0, 0.82, s);
      K.slab(a, b, c, d, 0.03, D.glass, n);
      const off = (p) => p.clone().addScaledVector(n, 0.035);
      for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), 0.035, D.steel);
    }
    for (const z of [-0.88, 0.38]) {
      K.bar(sp(z, 0, s).addScaledVector(n, 0.02), sp(z, 1, s).addScaledVector(n, 0.02), 0.014, D.plateDark);
      K.bar(divPt(z, 'A', s).addScaledVector(n, 0.01), divPt(z, 'B', s).addScaledVector(n, 0.01), 0.014, D.plateDark);
    }
    K.rbox(0.05, 0.05, 0.22, D.chrome, [sp(-0.15, 0.1, s).x + s * 0.04, sp(-0.15, 0.1, s).y, -0.15], null, 0.012);
    // wing mirror
    const m0 = sp(-1.95, 0.5, s);
    K.bar(m0, m0.clone().add(V3(s * 0.4, 0.08, -0.1)), 0.022, D.plateDark);
    K.rbox(0.1, 0.32, 0.18, D.plateDark, [m0.x + s * 0.44, m0.y + 0.08, m0.z - 0.12], null, 0.03);
    // neon belt line along the lower-side top edge
    const zs = [-4.15, -2.4, -1.25, 0.8, 2.6, 4.0];
    for (let i = 0; i < zs.length - 1; i++) K.bar(divPt(zs[i], 'B', s).addScaledVector(n, 0.02), divPt(zs[i + 1], 'B', s).addScaledVector(n, 0.02), 0.03, D.glow);
    K.bar(V3(s * 0.95, 0.38, -4.0), V3(s * 0.95, 0.38, 4.0), 0.045, D.glow);   // underglow
  }

  // ---------- rear body: slanted dark ram struts, seams, decals ----------
  for (const s of [-1, 1]) {
    const n = sideN(s), hw = 0.11;
    for (const zc of [1.0, 2.25, 3.5]) {
      const shifts = [['A', 'B', 0, 0.1], ['B', 'C', 0.1, 0.2], ['C', 'D', 0.2, 0.28]];
      for (const [f, t, z0s, z1s] of shifts) {
        const a = divPt(zc - hw + z0s, f, s), b = divPt(zc + hw + z0s, f, s), c = divPt(zc + hw + z1s, t, s), d = divPt(zc - hw + z1s, t, s);
        K.slab(a, b, c, d, 0.07, D.plateDark, n);
      }
      for (let k = 0; k < 4; k++) { const p = divSidePt(zc + 0.05 + k * 0.025, 'B', 'C', k / 3, s).addScaledVector(n, 0.075); K.bolt([p.x, p.y, p.z], n, D.steel); }
      const bot = divPt(zc + 0.0, 'A', s).addScaledVector(n, 0.07);
      K.cyl(0.07, 0.07, 0.08, 10, D.chrome, [bot.x + s * 0.02, bot.y + 0.04, bot.z], [0, 0, PI / 2]);
    }
    for (const z of [0.55, 1.65, 2.95]) K.bar(divPt(z, 'A', s).addScaledVector(n, 0.01), divPt(z, 'C', s).addScaledVector(n, 0.01), 0.012, D.plateDark);
    decalOn(D.decalDiv, 0.95, 0.24, sp(1.62, 0.45, s), n);
    decalOn(D.decalWarn, 0.7, 0.18, sp(2.9, 0.45, s), n);
    // exhaust stack behind the cab
    K.bar(V3(s * 1.46, 1.2, 0.35), V3(s * 1.46, 2.2, 0.35), 0.07, D.darkSteel, 10);
    K.cyl(0.09, 0.09, 0.1, 10, D.chrome, [s * 1.46, 2.25, 0.35]);
    for (const y of [1.5, 1.95]) K.cyl(0.095, 0.095, 0.06, 10, D.plateDark, [s * 1.46, y, 0.35]);
  }

  // ---------- roof: 4-lamp header bar, whip antenna, anemometer, turret, deck ----------
  {
    const z = -1.2, ry = divSt(z, 'yt');
    for (const s of [-1, 1]) K.bar(V3(s * 1.0, ry, z), V3(s * 1.0, ry + 0.3, z), 0.03, D.plateDark);
    K.rbox(2.1, 0.08, 0.12, D.plateDark, [0, ry + 0.32, z], null, 0.02);
    [-0.66, -0.22, 0.22, 0.66].forEach((x) => { K.rbox(0.22, 0.14, 0.12, D.plateDark, [x, ry + 0.43, z], null, 0.02); K.rbox(0.17, 0.09, 0.04, D.head, [x, ry + 0.43, z - 0.07], null, 0.015); });
  }
  K.bar(V3(-0.9, 2.64, 0.8), V3(-0.9, 5.7, 0.8), 0.014, D.white, 5);                 // tall whip antenna
  K.cyl(0.06, 0.08, 0.12, 8, D.plateDark, [-0.9, 2.7, 0.8]);
  {
    const mx = 0.95, mz = 0.75, my = 2.64;                                            // anemometer mast
    K.cyl(0.05, 0.06, 0.08, 8, D.plateDark, [mx, my + 0.04, mz]);
    K.bar(V3(mx, my, mz), V3(mx, my + 1.5, mz), 0.025, D.darkSteel, 8);
    K.rbox(0.18, 0.14, 0.18, D.plateDark, [mx, my + 1.5, mz], null, 0.03);
    for (let i = 0; i < 3; i++) { const a = i * PI * 2 / 3; const ex = mx + Math.cos(a) * 0.25, ez = mz + Math.sin(a) * 0.25; K.bar(V3(mx, my + 1.62, mz), V3(ex, my + 1.62, ez), 0.012, D.steel, 5); K.sph(0.05, D.steel, [ex, my + 1.62, ez]); }
    K.box(0.5, 0.02, 0.02, D.steel, [mx, my + 1.45, mz]);
  }
  const tz = 1.5;
  K.cyl(0.98, 1.02, 0.14, 8, D.plate, [0, 2.71, tz], [0, PI / 8, 0]);
  K.geo(new THREE.TorusGeometry(0.97, 0.028, 6, 32), D.glow, [0, 2.79, tz], [PI / 2, 0, 0]);
  for (const s of [-1, 1]) {
    for (const z of [3.0, 3.45, 3.9]) K.bar(V3(s * 0.85, divSt(z, 'yt'), z), V3(s * 0.85, divSt(z, 'yt') + 0.5, z), 0.022, D.yellow);
    K.bar(V3(s * 0.85, divSt(3.0, 'yt') + 0.5, 3.0), V3(s * 0.85, divSt(3.9, 'yt') + 0.5, 3.9), 0.02, D.yellow);
  }
  K.bar(V3(-0.85, divSt(3.0, 'yt') + 0.5, 3.0), V3(0.85, divSt(3.0, 'yt') + 0.5, 3.0), 0.02, D.yellow);
  K.bar(V3(-0.85, divSt(3.9, 'yt') + 0.5, 3.9), V3(0.85, divSt(3.9, 'yt') + 0.5, 3.9), 0.02, D.yellow);
  K.rbox(0.9, 0.26, 0.7, D.plateDark, [-0.3, divSt(3.45, 'yt') + 0.13, 3.45], null, 0.04);
  K.cyl(0.28, 0.28, 0.04, 16, D.steel, [-0.3, divSt(3.45, 'yt') + 0.28, 3.45]);
  K.cyl(0.3, 0.32, 0.06, 20, D.plate, [0.45, divSt(3.45, 'yt') + 0.03, 3.45]);
  for (const x of [-0.4, 0.4]) {
    K.rbox(0.18, 0.06, 0.14, D.plateDark, [x, 2.62, 0.15], null, 0.02);
    K.geo(new THREE.SphereGeometry(0.06, 10, 8), D.lamp, [x, 2.68, 0.15]);
  }
  addRotatingBeacon(root, -1.0, 2.64, 2.4);
  addRotatingBeacon(root, 1.0, 2.64, 2.4, PI / 2);

  // ---------- rear: armoured door, lamps, bumper, hitch ----------
  K.rbox(2.0, 0.92, 0.06, D.plate, [0, 1.0, 4.58], null, 0.03);
  K.box(0.03, 0.92, 0.02, D.plateDark, [0, 1.0, 4.61]);
  for (const s of [-1, 1]) {
    K.rbox(0.05, 0.28, 0.05, D.chrome, [s * 0.12, 0.95, 4.64], null, 0.015);
    K.rbox(0.18, 0.5, 0.08, D.plateDark, [s * 1.0, 1.05, 4.6], null, 0.03);
    K.rbox(0.12, 0.4, 0.05, D.tail, [s * 1.0, 1.05, 4.64], null, 0.02);
    K.geo(new THREE.TorusGeometry(0.1, 0.025, 6, 14), D.steel, [s * 0.9, 0.62, 4.85]);
    for (const y of [0.65, 1.35]) for (const x of [0.55, 0.9]) K.bolt([s * x, y, 4.62], V3(0, 0, 1), D.steel);
  }
  K.rbox(2.6, 0.26, 0.26, D.plateDark, [0, 0.62, 4.68], null, 0.05);
  K.box(0.24, 0.24, 0.4, D.darkSteel, [0, 0.58, 4.95]);
  mesh(root, new THREE.BoxGeometry(2.4, 0.1, 0.012), D.hazard, [0, 0.62, 4.815]);
  mesh(root, new THREE.PlaneGeometry(0.9, 0.22), D.badge, [0, 1.3, 4.615]);
  mesh(root, new THREE.PlaneGeometry(0.9, 0.22), D.decalWarn, [0, 0.8, 4.615]);

  // ---------- underbody ----------
  for (const z of DIV_AXLES) {
    K.cyl(0.09, 0.09, 2.5, 10, D.darkSteel, [0, 0.68, z], [0, 0, PI / 2]);
    K.sph(0.25, D.darkSteel, [0, 0.68, z]);
  }
  K.cyl(0.06, 0.06, 6.4, 8, D.darkSteel, [0, 0.73, 0.2], [PI / 2, 0, 0]);
  K.rbox(1.6, 0.05, 2.4, D.plateDark, [0, 0.4, -3.4], null, 0.01);
  K.rbox(1.6, 0.05, 2.0, D.plateDark, [0, 0.4, 0.4], null, 0.01);

  K.flush();

  // =====================================================================
  //  DEPLOYABLE ARMOUR RIG (animated by deployDivRig)
  // =====================================================================

  // ---- full-length hinged skirts (drop from the hull's lower edge) ----
  for (const s of [-1, 1]) {
    const pivot = mount(root, s * 1.58, 0.5, 0.25);
    const P = divKit(pivot);
    const SL = 6.5, SH = 0.38;
    P.rbox(0.07, SH, SL, D.plate, [0, -SH / 2, 0], null, 0.02);
    for (let z = -3.0; z <= 3.01; z += 0.75) P.box(0.1, SH - 0.1, 0.05, D.plateDark, [s * 0.045, -SH / 2, z]);
    for (let z = -3.1; z <= 3.11; z += 0.5) P.bolt([s * 0.036, -0.1, z], V3(s, 0, 0), D.steel);
    P.cyl(0.04, 0.04, SL + 0.1, 8, D.darkSteel, [0, 0, 0], [PI / 2, 0, 0]);
    P.flush();
    mesh(pivot, new THREE.BoxGeometry(0.078, 0.09, SL), D.hazard, [0, -SH + 0.045, 0]);
    rig.skirts.push({ pivot, s });
  }

  // ---- hydraulic outriggers on the hull side (front + rear) ----
  for (const s of [-1, 1]) for (const z of [-3.4, 4.2]) {
    const hx = s * (divSt(z, 'wl') + 0.05);
    const S = divKit(root);
    S.rbox(0.38, 0.3, 0.4, D.plateDark, [hx, 0.95, z], null, 0.04);
    S.cyl(0.11, 0.11, 0.4, 12, D.darkSteel, [hx, 0.6, z]);
    S.cyl(0.135, 0.135, 0.05, 12, D.chrome, [hx, 0.42, z]);
    S.cyl(0.04, 0.04, 0.06, 8, D.lamp, [hx, 1.13, z]);
    S.flush();
    const leg = mount(root, hx, DIV_PAD_REACH, z);
    const L = divKit(leg);
    L.cyl(0.07, 0.07, 0.5, 10, D.chrome, [0, 0.3, 0]);
    L.cyl(0.24, 0.27, 0.05, 20, D.plateDark, [0, 0.025, 0]);
    L.cyl(0.11, 0.11, 0.05, 12, D.steel, [0, 0.075, 0]);
    L.sph(0.09, D.steel, [0, 0.12, 0]);
    L.flush();
    mesh(leg, new THREE.CylinderGeometry(0.275, 0.275, 0.03, 24), D.hazard, [0, 0.03, 0]);
    rig.outriggers.push({ leg, s });
  }

  // ---- roller shutters over the sloped side windows ----
  for (const s of [-1, 1]) for (const [z0, z1] of [[-0.8, 0.3]]) {
    const zm = (z0 + z1) / 2, w = (z1 - z0) - 0.08, n = upperSideN(s);
    const top = spUpper(zm, 0.82, s).addScaledVector(n, 0.11), bot = spUpper(zm, 0.22, s).addScaledVector(n, 0.11);
    const d = bot.clone().sub(top), Ls = d.length();
    const T0 = divKit(root);
    T0.cyl(0.055, 0.055, w + 0.12, 10, D.plateDark, [top.x, top.y + 0.03, top.z], [PI / 2, 0, 0]);
    T0.bar(top.clone().add(V3(0, 0, w / 2)), bot.clone().add(V3(0, 0, w / 2)), 0.02, D.darkSteel);
    T0.bar(top.clone().add(V3(0, 0, -w / 2)), bot.clone().add(V3(0, 0, -w / 2)), 0.02, D.darkSteel);
    T0.flush();
    const gr = mount(root, top.x, top.y, top.z);
    gr.quaternion.setFromUnitVectors(V3(0, -1, 0), d.clone().normalize());
    const roll = new THREE.Group();
    gr.add(roll);
    const R0 = divKit(roll);
    const cnt = 8, sh = Ls / cnt;
    for (let i = 0; i < cnt; i++) R0.rbox(0.05, sh * 0.9, w, D.plate, [0, -(i + 0.5) * sh, 0], null, 0.012);
    R0.flush();
    const foot = new THREE.Group();
    gr.add(foot);
    const F = divKit(foot);
    F.rbox(0.09, 0.07, w + 0.08, D.plateDark, [0, 0, 0], null, 0.02);
    F.flush();
    mesh(foot, new THREE.BoxGeometry(0.1, 0.04, w * 0.8), D.hazard, [0, 0, 0]);
    rig.rollers.push({ roll, foot, Ls, delay: rig.rollers.length * 0.04 });
  }

  // ---- lower ram skirt: stowed inside the nose, drops out below it ----
  {
    const plowSk = mount(root, 0, 0, -4.55);
    const PK = divKit(plowSk);
    PK.rbox(1.7, 0.34, 0.05, D.plateDark, [0, 0.33, 0], null, 0.015);
    for (let i = 0; i < 5; i++) PK.box(0.06, 0.3, 0.04, D.plate, [-0.7 + i * 0.35, 0.33, -0.02]);
    PK.flush();
    mesh(plowSk, new THREE.BoxGeometry(1.6, 0.1, 0.012), D.hazard, [0, 0.26, -0.03]);
    rig.plow = plowSk;
  }

  // ---- rear anchor spades ----
  for (const s of [-1, 1]) {
    const sx = s * 0.85;
    const SB = divKit(root);
    SB.rbox(0.3, 0.22, 0.3, D.plateDark, [sx, 0.75, 4.64], null, 0.03);
    SB.flush();
    const pv = mount(root, sx, 0.65, 4.8);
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
    const mastRoot = mount(root, -0.5, 2.78, tz - 0.1);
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
  const skirtT = sm(0.1, 0.5), plowT = sm(0.3, 0.55);
  const spadeT = sm(0.35, 0.7), legT = sm(0.5, 0.9), mastT = sm(0.6, 0.95);

  for (const k of rig.skirts) k.pivot.rotation.z = lerp(-k.s * 1.52, k.s * 0.05, skirtT);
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
  ctx.strokeStyle = '#ff2ea6';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(12, 12, 488, 136, 24);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 92px Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#ff2ea6';
  ctx.strokeText('DEV', 256, 82);
  ctx.fillText('DEV', 256, 82);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, alphaTest: 0.01, depthTest: false, depthWrite: false, toneMapped: false });
  const tag = new THREE.Sprite(material);
  tag.position.set(0, 5.2, 0);
  tag.scale.set(2.8, 0.88, 1);
  tag.renderOrder = 1000;
  tag.name = 'devTag';
  tag.userData.noAO = true;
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
  // Wheels stay on the vehicle group (they do not lower with the body).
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
