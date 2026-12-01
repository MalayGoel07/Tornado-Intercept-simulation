// =====================================================================================
//  TITUS - armoured storm-intercept truck, modelled from the reference photo
//
//  Same construction approach as DIV.js (own hull loft, own geometry batcher, canvas
//  textures, per-instance material clones, same wheel userData contract), different vehicle:
//
//    - faceted camo hull: tall slab nose with slatted grille, raised hood with vent slot,
//      big raked windshield, boxy armoured cab, stepped rear body
//    - raised turret-style roof cab with 3 red beacons, twin LED light bars over the windshield
//    - round hex-lens headlights in recessed housings
//    - hazard-striped bumper with winch + chrome hooks, side step panels, corner sensor pod
//      (spherical camera gimbal on the bumper end, scans left / right)
//    - monster-size block-tread tyres on chrome flat-face rims, fender flares
//    - louvred vents, door pillars + handles, studs and bolts everywhere
//
//  Public API (drop-in with DIV.js):
//    buildTitus(group, addRotatingBeacon?, opts?)   opts.ground (default 0.08)
//    updateTitus(dt)                                 animates registered rigs (pod scan, beacons)
//    removeTitusRig(group)                           unregister when the vehicle is removed
//    deployTitusRig(rig, p) / deployTitusArmor(armor, p) / deployTitus(group, p)   p = 0..1
//        0 - 0.55: the 4 stabiliser arms swing 90 deg outward (front pair +z -> out, rear pair -z -> out)
//        0.55 - 1: the 4 spikes slide down onto the road
//    addTitusTag(group, text?)                       optional floating name tag
//
//  Axes: forward = -z, +x = vehicle right, body-local y = 0 is the road surface.
// =====================================================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TIT_WHEEL_R = 0.7, TIT_WHEEL_W = 0.58, TIT_WHEEL_X = 1.52;
const TIT_AXLES = [-2.7, 2.2];
const TIT_SCALE = 0.9;

// deployable stabiliser arms (the side step panels): 2 per side, hinged at the outer end, free ends meet at the mid
// front arm  : pivot at the front end, swings its free end from +z (stowed) outward by 90 deg   (dir = +1)
// rear arm   : pivot at the rear end,  swings its free end from -z (stowed) outward by 90 deg   (dir = -1)
// each arm carries one spike (4 in total) that slides down after the arm has swung out
const TIT_ARM_X = 1.72, TIT_ARM_Y = 0.84, TIT_ARM_SWING = Math.PI / 2;
const TIT_ARMS = [{ z: -1.75, len: 1.35, dir: 1 }, { z: 1.35, len: 1.25, dir: -1 }];
const TIT_SPIKE_STOW = 0.2, TIT_SPIKE_DOWN = -0.4;   // 0.6 m of travel; DOWN drives the tip into the road

const _tE = new THREE.Euler(), _tQ = new THREE.Quaternion(), _tOne = new THREE.Vector3(1, 1, 1), _tUp = new THREE.Vector3(0, 1, 0);
const _titRigs = [];
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- hull stations
//            z      yb    wb    wl    yl    ws    ys    wt    yt
//  yb/wb bottom edge, yl/wl top of the near-vertical lower side, ys/ws shoulder, yt/wt roof edge
const TIT_ST = [
  [-4.25, 0.66, 1.15, 1.30, 1.38, 1.22, 1.62, 0.98, 1.78],   // tall flat nose face
  [-3.55, 0.62, 1.45, 1.60, 1.52, 1.52, 1.86, 1.20, 2.00],   // nose facets widen to full width
  [-2.45, 0.62, 1.52, 1.66, 1.62, 1.56, 2.05, 1.30, 2.22],   // hood back / windshield base
  [-1.00, 0.62, 1.52, 1.66, 1.66, 1.48, 2.55, 1.22, 3.05],   // windshield top / cab roof front
  [1.50, 0.62, 1.52, 1.66, 1.66, 1.46, 2.62, 1.20, 3.10],    // cab roof rear
  [3.30, 0.62, 1.50, 1.64, 1.62, 1.44, 2.58, 1.16, 3.02],    // rear body
  [4.25, 0.68, 1.30, 1.44, 1.50, 1.26, 2.30, 0.98, 2.72]     // sloped tail
];
const TIT_K = ['yb', 'wb', 'wl', 'yl', 'ws', 'ys', 'wt', 'yt'];
function titSt(z, key) {
  const k = TIT_K.indexOf(key) + 1, t = TIT_ST;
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
function titPt(z, name, s = 1) {
  const g = (k) => titSt(z, k);
  if (name === 'A') return V3(s * g('wb'), g('yb'), z);
  if (name === 'B') return V3(s * g('wl'), g('yl'), z);
  if (name === 'C') return V3(s * g('ws'), g('ys'), z);
  return V3(s * g('wt'), g('yt'), z);
}
const titSidePt = (z, from, to, t, s) => titPt(z, from, s).lerp(titPt(z, to, s), t);
const titHoodRot = (z) => -Math.atan2(titSt(z + 0.1, 'yt') - titSt(z - 0.1, 'yt'), 0.2);   // x-rotation that lies a flat part on the hood

function titLoftGeometry() {
  const ringOf = (r) => {
    const [z, yb, wb, wl, yl, ws, ys, wt, yt] = r;
    const R = [[wb, yb], [wl, yl], [ws, ys], [wt, yt]];
    return [...R, ...R.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => V3(x, y, z));
  };
  const rings = TIT_ST.map(ringOf);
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
    const mid = V3(0, (TIT_ST[i][1] + TIT_ST[i + 1][8]) / 2, (TIT_ST[i][0] + TIT_ST[i + 1][0]) / 2);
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
    uv[i * 2] = u * 0.22; uv[i * 2 + 1] = v * 0.22;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---------------------------------------------------------------- tiny batching kit (same as DIV.js)
function titMat4(p, r) {
  _tE.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0);
  _tQ.setFromEuler(_tE);
  return new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), _tQ, _tOne);
}
function titKit(parent) {
  const buckets = new Map();
  const K = {};
  const push = (mat, g) => { if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat).push(g); };
  K.geo = (geo, mat, p = [0, 0, 0], r = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(titMat4(p, r));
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
    const g = new THREE.CylinderGeometry(0.02, 0.02, 0.025, 6).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, _tOne));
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
function titCanvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// mottled military camo (blobs are drawn wrapped so the tile has no seams) + weathering
function titCamoTexture(base, blotches, weather = true) {
  return titCanvasTex(512, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (const [col, n, rmin, rmax] of blotches) {
      for (let i = 0; i < n; i++) {
        const x = Math.random() * w, y = Math.random() * h;
        const rx = rmin + Math.random() * (rmax - rmin), ry = rx * (0.5 + Math.random() * 0.8), rot = Math.random() * Math.PI;
        g.fillStyle = col;
        for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
          g.beginPath(); g.ellipse(x + dx, y + dy, rx, ry, rot, 0, Math.PI * 2); g.fill();
        }
      }
    }
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,235' : '0,0,0'},${Math.random() * 0.07})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    if (weather) {
      for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(25,30,20,${0.05 + Math.random() * 0.1})`; g.fillRect(Math.random() * w, Math.random() * h * 0.7, 1 + Math.random() * 2, 40 + Math.random() * 170); }      // rain streaks
      for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(120,78,44,${0.05 + Math.random() * 0.09})`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 3 + Math.random() * 14, 2 + Math.random() * 8, 0, 0, Math.PI * 2); g.fill(); }  // rust
      for (let i = 0; i < 36; i++) { g.fillStyle = 'rgba(205,210,190,0.28)'; g.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 30, 1); }                                                                                             // scratches
    }
  }, true);
}
function titHexTexture() {
  return titCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#8b9296'; g.fillRect(0, 0, w, h);
    const R = 9, dx = R * 1.75, dy = R * 1.5;
    for (let row = 0, y = 6; y < h + R; y += dy, row++) {
      for (let x = (row % 2 ? dx / 2 : 0); x < w + R; x += dx) {
        g.fillStyle = '#ffffff';
        g.beginPath();
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; g.lineTo(x + Math.cos(a) * (R - 1.4), y + Math.sin(a) * (R - 1.4)); }
        g.closePath(); g.fill();
      }
    }
  });
}
function titLedTexture() {
  return titCanvasTex(256, 32, (g, w, h) => {
    g.fillStyle = '#6d7377'; g.fillRect(0, 0, w, h);
    for (let x = 4; x < w - 4; x += 16) for (const y of [4, 18]) { g.fillStyle = '#ffffff'; g.fillRect(x, y, 12, 10); }
  });
}
function titHazardMaterial() {
  const tex = titCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#58623f'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d8a440';
    for (let i = -h; i < w + h; i += 48) { g.beginPath(); g.moveTo(i, h); g.lineTo(i + 24, h); g.lineTo(i + 24 + h, 0); g.lineTo(i + h, 0); g.closePath(); g.fill(); }
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(30,24,10,${Math.random() * 0.14})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 6, 1 + Math.random() * 2); }
  }, true);
  tex.repeat.set(3, 1);
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.15 });
}
function titDecalMaterial(l1, l2 = '', bg = '#2c3324', fg = '#e9e3c8', accent = '#d8a440') {
  const tex = titCanvasTex(512, 128, (g, w, h) => {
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

// ---------------------------------------------------------------- TITUS materials
let _titMats = null;
function titMaterials() {
  if (_titMats) return _titMats;
  const grain = titCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 90 + Math.random() * 90 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
  }, true);
  grain.repeat.set(3, 3);
  const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
  const paint = (color, metal, rough, map) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: 0.12, clearcoatRoughness: 0.55 });
    if (map) m.map = map;
    m.bumpMap = grain; m.bumpScale = 0.3;
    return m;
  };
  const camo = titCamoTexture('#6b7650', [['#7f8a5f', 90, 14, 46], ['#58643f', 70, 10, 36], ['#8d9670', 60, 8, 26], ['#4a5535', 40, 6, 20]]);
  const light = titCamoTexture('#a9b0a0', [['#b9bfae', 50, 10, 40], ['#98a08e', 50, 8, 30]]);
  const hex = titHexTexture(), led = titLedTexture();
  const lamp = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 1.6, roughness: 0.3 });
  lamp.userData.titLamp = true;
  _titMats = {
    hull: paint(0xffffff, 0.2, 0.62, camo),
    facet: paint(0xffffff, 0.25, 0.5, light),
    plate: paint(0x56603f, 0.35, 0.55),
    plateDark: paint(0x2b3123, 0.5, 0.5),
    hazard: titHazardMaterial(),
    decalId: titDecalMaterial('TITUS-01', 'STORM INTERCEPT'),
    decalWarn: titDecalMaterial('DANGER', 'ARMOURED VEHICLE', '#8f2a22', '#ffffff', '#ffd54a'),
    steel: std(0x9aa1a6, 0.85, 0.32),
    darkSteel: std(0x3a4045, 0.8, 0.4),
    chrome: std(0xd5d8da, 0.95, 0.16),
    rubber: std(0x08090a, 0, 0.95),
    glass: new THREE.MeshStandardMaterial({ color: 0x14222e, metalness: 0.45, roughness: 0.07, transparent: true, opacity: 0.86 }),
    head: new THREE.MeshStandardMaterial({ color: 0xffffff, map: hex, emissive: 0xffffff, emissiveMap: hex, emissiveIntensity: 1.1, roughness: 0.3 }),
    led: new THREE.MeshStandardMaterial({ color: 0xffffff, map: led, emissive: 0xffffff, emissiveMap: led, emissiveIntensity: 1.3, roughness: 0.3 }),
    lamp,
    tail: Object.assign(new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.4 }), { userData: { vehicleTailLight: true, vehicleTailBaseIntensity: 1.4 } }),
    pod: paint(0xb9bfa8, 0.3, 0.45),
    lens: new THREE.MeshStandardMaterial({ color: 0x0a2c5c, emissive: 0x0b3a78, emissiveIntensity: 0.5, metalness: 0.6, roughness: 0.05 }),
    tire: std(0x0b0c0d, 0, 0.95),
    tread: std(0x1a1c1e, 0, 1),
    rim: std(0xc9ced1, 0.95, 0.2, { side: THREE.DoubleSide }),
    disc: std(0x555b60, 0.9, 0.4)
  };
  return _titMats;
}

// ---------------------------------------------------------------- wheels (same userData contract as DIV.js / main.js addWheel)
const _titWheelGeo = new Map();
function titWheelGeometries(r, w) {
  const key = r.toFixed(3) + '_' + w.toFixed(3);
  let d = _titWheelGeo.get(key);
  if (d) return d;
  const PI = Math.PI;
  const prof = [[0.6, -0.46], [0.72, -0.5], [0.92, -0.49], [0.99, -0.4], [1, -0.2], [1, 0.2], [0.99, 0.4], [0.92, 0.49], [0.72, 0.5], [0.6, 0.46]]
    .map(([a, b]) => new THREE.Vector2(r * a, w * b));
  const tire = new THREE.LatheGeometry(prof, 44);
  tire.rotateZ(PI / 2);
  // chunky block tread
  const lugs = [], N = 30;
  for (let i = 0; i < N; i++) {
    const g = new THREE.BoxGeometry(w * 0.9, r * 0.1, r * 0.2);
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(i / N * PI * 2).multiply(new THREE.Matrix4().makeTranslation(0, r * 0.995, 0)));
    lugs.push(g);
  }
  const tread = mergeGeometries(lugs);
  lugs.forEach((g) => g.dispose());
  // chrome flat-face rim: barrel, face discs, bead rings, lug-bolt circle, hub caps
  const parts = [];
  const barrel = new THREE.CylinderGeometry(r * 0.62, r * 0.62, w * 0.8, 32, 1, true);
  barrel.rotateZ(PI / 2);
  parts.push(barrel);
  for (const sx of [-1, 1]) {
    const face = new THREE.CylinderGeometry(r * 0.6, r * 0.6, w * 0.05, 32);
    face.rotateZ(PI / 2); face.translate(sx * w * 0.4, 0, 0);
    parts.push(face);
    const ring = new THREE.TorusGeometry(r * 0.6, r * 0.035, 8, 32);
    ring.rotateY(PI / 2); ring.translate(sx * w * 0.4, 0, 0);
    parts.push(ring);
    const ring2 = new THREE.TorusGeometry(r * 0.3, r * 0.02, 8, 24);
    ring2.rotateY(PI / 2); ring2.translate(sx * (w * 0.4 + r * 0.03), 0, 0);
    parts.push(ring2);
    for (let k = 0; k < 10; k++) {
      const a = k / 10 * PI * 2;
      const b = new THREE.CylinderGeometry(r * 0.028, r * 0.028, r * 0.05, 6);
      b.rotateZ(PI / 2);
      b.translate(sx * (w * 0.4 + r * 0.04), Math.cos(a) * r * 0.37, Math.sin(a) * r * 0.37);
      parts.push(b);
    }
    const cap = new THREE.CylinderGeometry(r * 0.14, r * 0.17, r * 0.09, 16);
    cap.rotateZ(PI / 2); cap.translate(sx * (w * 0.4 + r * 0.05), 0, 0);
    parts.push(cap);
  }
  const hub = new THREE.CylinderGeometry(r * 0.17, r * 0.17, w * 0.8, 16);
  hub.rotateZ(PI / 2);
  parts.push(hub);
  const rim = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  const disc = new THREE.CylinderGeometry(r * 0.5, r * 0.5, w * 0.08, 32);
  disc.rotateZ(PI / 2);
  d = { tire, tread, rim, disc };
  _titWheelGeo.set(key, d);
  return d;
}
function addTitWheel(group, x, y, z, r, w, scale) {
  const D = titMaterials();
  const steer = new THREE.Group();
  steer.position.set(x, y, z);
  const spin = new THREE.Group();
  steer.add(spin);
  const g = titWheelGeometries(r, w);
  for (const [geo, mat] of [[g.tire, D.tire], [g.tread, D.tread], [g.rim, D.rim], [g.disc, D.disc]]) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    spin.add(m);
  }
  Object.assign(steer.userData, { suspensionBaseY: y, suspensionRadius: r, spin, spinRadius: r * scale, isFront: z < 0, isVehicleWheel: true });
  group.add(steer);
  return steer;
}

// ---------------------------------------------------------------- body
function buildTitusBody(group, ground) {
  const PI = Math.PI;
  const D = titMaterials();
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'titusBody';
  bodyGroup.position.y = ground;      // body-local y = 0 is the road surface
  group.add(bodyGroup);
  const root = new THREE.Group();
  root.name = 'titusArmor';
  bodyGroup.add(root);
  const K = titKit(root);
  const rig = { pod: null, arms: [], lampMats: [], t: 0, deploy: 0 };

  const mount = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const mesh = (parent, geo, mat, pos, rot) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(m);
    return m;
  };
  // flat decal on a surface with outward normal n (text upright)
  const decalOn = (mat, w, h, pos, n) => {
    const nn = n.clone().normalize();
    const x = new THREE.Vector3().crossVectors(_tUp, nn).normalize();
    const y = new THREE.Vector3().crossVectors(nn, x);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.copy(pos).addScaledVector(nn, 0.012);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, nn));
    root.add(m);
    return m;
  };
  const sideN = (s) => V3(s * 0.99, 0.1, 0).normalize();
  const upN = (s) => V3(s * 0.89, 0.46, 0).normalize();
  const lowSeg = (z, t, s) => titSidePt(z, 'A', 'B', t, s);
  const spU = (z, t, s) => titSidePt(z, 'C', 'D', t, s);
  const roofL = (z, u) => V3(-titSt(z, 'wt') * u, titSt(z, 'yt'), z);
  const roofR = (z, u) => V3(titSt(z, 'wt') * u, titSt(z, 'yt'), z);
  // glass slab + frame bars around it
  const glazed = (a, b, c, d, hint, mat, rad = 0.035) => {
    K.slab(a, b, c, d, 0.03, D.glass, hint);
    const off = (p) => p.clone().addScaledVector(hint.clone().normalize(), 0.035);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) K.bar(off(p), off(q), rad, mat);
  };

  // ---------- hull: faceted loft + light hood plate + hood vent slot + studs ----------
  K.geo(titLoftGeometry(), D.hull);
  K.slab(roofL(-3.5, 0.92), roofR(-3.5, 0.92), roofR(-2.5, 0.92), roofL(-2.5, 0.92), 0.03, D.facet, V3(0, 1, 0));
  K.rbox(1.5, 0.04, 0.14, D.plateDark, [0.0, titSt(-2.8, 'yt') + 0.035, -2.8], [titHoodRot(-2.8), 0, 0], 0.01);
  for (const [x, z] of [[-0.95, -3.9], [0.95, -3.9], [-1.0, -2.6], [0.0, -2.6], [1.0, -2.6]]) {
    const y = titSt(z, 'yt');
    K.cyl(0.05, 0.065, 0.12, 8, D.plateDark, [x, y + 0.05, z]);
    K.rbox(0.1, 0.07, 0.17, D.plate, [x, y + 0.13, z], [titHoodRot(z) * 0.5, 0, 0], 0.02);
  }
  for (const s of [-1, 1]) {
    // light triangular facet on each lower nose corner (exactly one hull triangle, so it sits flush)
    K.slab(titPt(-4.25, 'A', s), titPt(-3.55, 'A', s), titPt(-3.55, 'B', s), titPt(-3.55, 'B', s), 0.03, D.facet, V3(s * 0.9, 0, -0.4));
  }

  // ---------- nose: grille, hex-lens headlights, hazard bumper, winch + hooks, sensor pod arm ----------
  K.rbox(1.35, 0.62, 0.1, D.plate, [0, 1.0, -4.3], null, 0.02);                  // grille frame
  K.rbox(1.2, 0.5, 0.06, D.plateDark, [0, 1.0, -4.355], null, 0.01);             // grille backing
  for (let i = 0; i < 6; i++) K.box(1.1, 0.03, 0.05, D.plate, [0, 0.8 + i * 0.08, -4.38]);
  for (const s of [-1, 1]) {
    K.rbox(0.56, 0.56, 0.2, D.plateDark, [s * 1.0, 1.22, -4.27], null, 0.05);    // recessed headlight housing
    K.cyl(0.22, 0.22, 0.05, 24, D.head, [s * 1.0, 1.22, -4.385], [PI / 2, 0, 0]);
    K.geo(new THREE.TorusGeometry(0.23, 0.03, 8, 24), D.chrome, [s * 1.0, 1.22, -4.385]);
    K.rbox(0.62, 0.07, 0.24, D.plate, [s * 1.0, 1.55, -4.27], null, 0.025);      // brow over the lamp
  }
  // bumper
  K.rbox(3.1, 0.46, 0.36, D.plate, [0, 0.86, -4.45], null, 0.04);
  K.rbox(3.1, 0.06, 0.38, D.plateDark, [0, 1.1, -4.45], null, 0.02);
  for (const x of [-1.4, -0.9, 0.9, 1.4]) K.bolt([x, 1.0, -4.64], V3(0, 0, -1), D.steel);
  decalOn(D.hazard, 1.25, 0.3, V3(0.85, 0.86, -4.63), V3(0, 0, -1));
  decalOn(D.hazard, 0.3, 0.3, V3(-1.4, 0.86, -4.63), V3(0, 0, -1));
  // winch + chrome fairlead + hooks
  K.rbox(0.62, 0.42, 0.38, D.plateDark, [-0.45, 0.9, -4.72], null, 0.05);
  K.rbox(0.56, 0.12, 0.1, D.chrome, [-0.45, 0.78, -4.93], null, 0.02);
  for (let i = 0; i < 5; i++) K.cyl(0.03, 0.03, 0.4, 8, D.steel, [-0.62 + i * 0.085, 0.92, -4.92], [0, 0, PI / 2]);
  K.rbox(0.3, 0.55, 0.3, D.plate, [-0.95, 0.88, -4.7], null, 0.04);              // recovery bracket
  for (const x of [-0.7, -0.2]) {
    K.cyl(0.03, 0.03, 0.2, 8, D.chrome, [x, 0.66, -4.93]);
    K.geo(new THREE.TorusGeometry(0.07, 0.022, 6, 14, PI * 1.5), D.chrome, [x, 0.52, -4.93], [0, PI / 2, 0]);
  }
  // corner sensor pod: bumper-end arm + hub (static), gimbal sphere + lens (scans, see updateTitus)
  K.rbox(0.5, 0.34, 0.34, D.plate, [-1.8, 0.95, -4.5], null, 0.05);
  K.cyl(0.17, 0.17, 0.3, 14, D.darkSteel, [-1.98, 0.98, -4.58], [0, 0, PI / 2]);
  K.cyl(0.12, 0.12, 0.34, 10, D.plateDark, [-1.62, 0.98, -4.5], [0, 0, PI / 2]);
  {
    const pod = mount(root, -2.14, 1.0, -4.6);
    const P = titKit(pod);
    P.geo(new THREE.SphereGeometry(0.4, 22, 16), D.pod);
    P.cyl(0.22, 0.22, 0.06, 22, D.lens, [0, 0, -0.37], [PI / 2, 0, 0]);
    P.geo(new THREE.TorusGeometry(0.23, 0.025, 8, 24), D.chrome, [0, 0, -0.37]);
    P.geo(new THREE.TorusGeometry(0.4, 0.02, 6, 28), D.darkSteel, [0, 0, 0], [PI / 2, 0, 0]);   // equator seam
    P.flush();
    rig.pod = pod;
  }

  // ---------- windshield: raked glass, frame, centre post, wipers ----------
  {
    const uu = 0.9, z0 = -2.32, z1 = -1.15;
    const a = roofL(z0, uu), b = roofR(z0, uu), c = roofR(z1, uu), d = roofL(z1, uu);
    const hint = V3(0, 0.87, -0.5);
    glazed(a, b, c, d, hint, D.plate, 0.045);
    const off = (p) => p.clone().addScaledVector(hint, 0.035);
    K.bar(off(a.clone().lerp(b, 0.5)), off(d.clone().lerp(c, 0.5)), 0.03, D.plate);
    for (const x of [-0.45, 0.35]) K.bar(V3(x, titSt(-2.25, 'yt') + 0.06, -2.25), V3(x + 0.55, titSt(-1.5, 'yt') + 0.06, -1.5), 0.012, D.plateDark);
  }
  // twin LED light bars over the windshield
  {
    const z = -1.0, ry = titSt(z, 'yt');
    for (const x of [-0.55, 0.55]) {
      for (const dx of [-0.4, 0.4]) K.bar(V3(x + dx, ry, z), V3(x + dx, ry + 0.1, z), 0.025, D.plateDark);
      K.rbox(1.0, 0.13, 0.12, D.plateDark, [x, ry + 0.14, z], null, 0.025);
      K.rbox(0.94, 0.08, 0.04, D.led, [x, ry + 0.14, z - 0.07], null, 0.01);
    }
  }
  // roof posts
  for (const s of [-1, 1]) for (const z of [-0.9, 1.7, 3.0]) {
    const y = titSt(z, 'yt');
    K.cyl(0.04, 0.05, 0.16, 8, D.plateDark, [s * 1.1, y + 0.07, z]);
    K.sph(0.06, D.plate, [s * 1.1, y + 0.17, z]);
  }

  // ---------- raised roof cab: boxy turret, front + side glass, 3 red beacons ----------
  {
    const zc = 0.45, bw = 2.1, bd = 1.9, bh = 0.9, by = 3.06;
    const top = by + bh, zF = zc - bd / 2;
    K.rbox(bw, bh, bd, D.hull, [0, by + bh / 2, zc], null, 0.07);
    K.rbox(bw - 0.12, 0.05, bd - 0.12, D.plate, [0, top + 0.02, zc], null, 0.02);
    glazed(V3(-0.78, by + 0.25, zF), V3(0.78, by + 0.25, zF), V3(0.78, top - 0.08, zF), V3(-0.78, top - 0.08, zF), V3(0, 0.1, -1), D.plate, 0.04);
    for (const s of [-1, 1]) {
      const x = s * bw / 2;
      glazed(V3(x, by + 0.25, zF + 0.25), V3(x, by + 0.25, zc + 0.5), V3(x, top - 0.08, zc + 0.3), V3(x, top - 0.08, zF + 0.5), V3(s, 0.05, 0), D.plate, 0.035);
      K.rbox(0.06, 0.12, 0.5, D.plateDark, [x + s * 0.03, by + 0.12, zc + 0.9], null, 0.02);
    }
    for (const x of [-0.5, 0.0, 0.5]) {
      K.cyl(0.08, 0.09, 0.05, 10, D.plateDark, [x, top + 0.07, zF + 0.2]);
      K.geo(new THREE.SphereGeometry(0.06, 10, 8), D.lamp, [x, top + 0.12, zF + 0.2]);
    }
    for (const s of [-1, 1]) K.cyl(0.07, 0.07, 0.12, 10, D.chrome, [s * 1.0, top + 0.09, zc + 0.55]);
    K.rbox(0.5, 0.16, 0.5, D.plateDark, [0.2, top + 0.1, zc + 0.5], null, 0.03);   // roof hatch / sensor box
  }

  // ---------- sides: shoulder glass, door pillars + handles, seams, studs, mirrors, vents ----------
  for (const s of [-1, 1]) {
    const nu = upN(s), nl = sideN(s);
    // front door window (angled A-pillar edge) + rear window
    glazed(spU(-1.55, 0.15, s), spU(-0.35, 0.15, s), spU(-0.35, 0.85, s), spU(-1.15, 0.85, s), nu, D.plate);
    glazed(spU(0.15, 0.15, s), spU(1.15, 0.15, s), spU(1.15, 0.85, s), spU(0.15, 0.85, s), nu, D.plate);
    // door seams
    for (const z of [-1.5, -0.2, 1.3, 2.4]) {
      K.bar(titPt(z, 'A', s).addScaledVector(nl, 0.012), titPt(z, 'B', s).addScaledVector(nl, 0.012), 0.015, D.plateDark);
      K.bar(titPt(z, 'B', s).addScaledVector(nl, 0.012), titPt(z, 'C', s).addScaledVector(nl, 0.012), 0.015, D.plateDark);
    }
    // narrow dark armour pillars + chrome handles
    for (const z of [-0.62, 0.62]) {
      K.slab(lowSeg(z - 0.07, 0.2, s), lowSeg(z + 0.07, 0.2, s), lowSeg(z + 0.07, 0.95, s), lowSeg(z - 0.07, 0.95, s), 0.05, D.plateDark, nl);
      const h = lowSeg(z, 0.58, s).addScaledVector(nl, 0.095);
      K.rbox(0.05, 0.32, 0.05, D.chrome, [h.x, h.y, h.z], null, 0.015);
    }
    // light grey fender facets over the wheels' leading edge
    K.slab(titPt(-3.4, 'B', s), titPt(-2.5, 'B', s), titPt(-2.5, 'C', s), titPt(-3.4, 'C', s), 0.025, D.facet, nl);
    // angled studs on the fender shoulder
    for (const z of [-3.2, -1.9]) {
      const p = titPt(z, 'C', s);
      K.cyl(0.035, 0.035, 0.16, 8, D.darkSteel, [p.x + s * 0.06, p.y + 0.03, z], [0, 0, -s * 1.1]);
      K.sph(0.05, D.plate, [p.x + s * 0.13, p.y + 0.08, z]);
    }
    // mirrors
    const m0 = spU(-1.4, 0.4, s);
    K.bar(m0, m0.clone().add(V3(s * 0.36, 0.06, -0.12)), 0.022, D.plateDark);
    K.rbox(0.09, 0.3, 0.17, D.plateDark, [m0.x + s * 0.4, m0.y + 0.06, m0.z - 0.16], null, 0.03);
    // louvred vent block, rear shoulder
    K.slab(spU(1.9, 0.1, s), spU(3.0, 0.1, s), spU(3.0, 0.9, s), spU(1.9, 0.9, s), 0.025, D.plateDark, nu);
    for (let k = 0; k < 7; k++) {
      const t = 0.18 + k * 0.1;
      K.bar(spU(1.97, t, s).addScaledVector(nu, 0.045), spU(2.93, t, s).addScaledVector(nu, 0.045), 0.018, D.plate);
    }
    // id decals on the lower rear flank
    decalOn(D.decalId, 0.95, 0.24, lowSeg(2.75, 0.55, s), nl);
    // fender flares: light slab over each wheel + arch lip
    for (const z of TIT_AXLES) {
      K.rbox(0.78, 0.07, 1.95, D.facet, [s * 1.5, 1.82, z], null, 0.03);
      const arc = new THREE.TorusGeometry(TIT_WHEEL_R + 0.08, 0.05, 6, 26, PI);
      arc.rotateY(PI / 2);
      K.geo(arc, D.plate, [s * 1.86, 0.88, z]);
      for (const dz of [-0.9, 0.9]) K.bolt([s * 1.86, 1.72, z + dz * 0.8], V3(s, 0, 0), D.steel);
    }
    // mud flaps behind the rear wheels
    K.rbox(0.5, 0.45, 0.04, D.rubber, [s * 1.52, 0.6, 3.08], null, 0.01);

    // hazard-striped stabiliser arms (stowed as the side step panels) + a static mid block between them
    K.rbox(0.2, 0.5, 0.4, D.plateDark, [s * 1.72, 0.8, -0.15], null, 0.04);
    for (const z of [-0.2, -0.1]) K.bolt([s * 1.83, 0.9, z], V3(s, 0, 0), D.steel);
    for (const { z: zp, len, dir } of TIT_ARMS) {
      // static hinge: chrome pin between an upper and a lower bracket plate bolted to the hull
      K.cyl(0.05, 0.05, 0.62, 10, D.chrome, [s * TIT_ARM_X, TIT_ARM_Y, zp]);
      for (const dy of [-0.26, 0.26]) K.rbox(0.34, 0.08, 0.26, D.plateDark, [s * 1.66, TIT_ARM_Y + dy, zp], null, 0.02);

      // the arm: pivot group rotates about the vertical axis (arm sweeps in the horizontal plane)
      const pivot = mount(root, s * TIT_ARM_X, TIT_ARM_Y, zp);
      pivot.name = `titusArm-${s < 0 ? 'left' : 'right'}-${dir > 0 ? 'front' : 'rear'}`;
      const A = titKit(pivot);
      const zc = dir * len / 2, zEnd = dir * (len - 0.12);
      A.rbox(0.12, 0.4, len, D.plate, [0, 0, zc], null, 0.03);
      A.cyl(0.09, 0.09, 0.4, 12, D.darkSteel, [0, 0, 0]);                     // knuckle around the pin
      A.rbox(0.2, 0.3, 0.2, D.plateDark, [0, 0, zEnd], null, 0.03);           // spike clamp at the free end
      A.cyl(0.075, 0.075, 0.14, 12, D.darkSteel, [0, -0.27, zEnd]);           // spike sleeve under the clamp
      A.bolt([0.105, 0.05, zEnd], V3(1, 0, 0), D.steel);
      A.bolt([-0.105, 0.05, zEnd], V3(-1, 0, 0), D.steel);
      A.flush();
      for (const f of [-1, 1]) mesh(pivot, new THREE.PlaneGeometry(len - 0.1, 0.3), D.hazard, [f * 0.066, 0, zc], [0, f * PI / 2, 0]);

      // spike: slides down inside the sleeve (starts tucked up, only the tip + stop plate hang below the sleeve)
      const spike = mount(pivot, 0, TIT_SPIKE_STOW, zEnd);
      spike.name = `${pivot.name}-spike`;
      const SK = titKit(spike);
      SK.cyl(0.05, 0.05, 0.52, 10, D.chrome, [0, -0.26, 0]);
      SK.cyl(0.085, 0.085, 0.04, 12, D.plateDark, [0, -0.54, 0]);
      SK.geo(new THREE.ConeGeometry(0.05, 0.2, 8), D.darkSteel, [0, -0.62, 0], [PI, 0, 0]);
      SK.flush();
      rig.arms.push({ pivot, spike, s, dir });
    }
  }

  // ---------- rear: armoured door, tail lights, bumper, hitch ----------
  K.rbox(2.0, 1.25, 0.06, D.plate, [0, 1.6, 4.27], null, 0.03);
  K.box(0.03, 1.25, 0.02, D.plateDark, [0, 1.6, 4.31]);
  for (const s of [-1, 1]) {
    K.rbox(0.05, 0.28, 0.05, D.chrome, [s * 0.12, 1.5, 4.34], null, 0.015);
    K.rbox(0.18, 0.5, 0.08, D.plateDark, [s * 1.1, 1.2, 4.3], null, 0.03);
    K.rbox(0.12, 0.4, 0.05, D.tail, [s * 1.1, 1.2, 4.35], null, 0.02);
    for (const y of [1.1, 2.1]) for (const x of [0.55, 0.9]) K.bolt([s * x, y, 4.32], V3(0, 0, 1), D.steel);
  }
  K.rbox(2.7, 0.3, 0.3, D.plate, [0, 0.8, 4.4], null, 0.05);
  K.box(0.24, 0.24, 0.4, D.darkSteel, [0, 0.76, 4.72]);
  for (const s of [-1, 1]) K.geo(new THREE.TorusGeometry(0.1, 0.025, 6, 14), D.steel, [s * 1.0, 0.65, 4.6]);
  decalOn(D.hazard, 2.4, 0.22, V3(0, 0.8, 4.555), V3(0, 0, 1));
  decalOn(D.decalWarn, 0.9, 0.22, V3(0, 1.0, 4.31), V3(0, 0, 1));

  // ---------- underbody ----------
  for (const z of TIT_AXLES) {
    K.cyl(0.09, 0.09, 3.0, 10, D.darkSteel, [0, 0.88, z], [0, 0, PI / 2]);
    K.sph(0.28, D.darkSteel, [0, 0.88, z]);
  }
  K.cyl(0.06, 0.06, 4.9, 8, D.darkSteel, [0, 0.9, -0.25], [PI / 2, 0, 0]);
  K.rbox(1.6, 0.05, 2.2, D.plateDark, [0, 0.45, -3.2], null, 0.01);
  K.rbox(1.6, 0.05, 2.0, D.plateDark, [0, 0.45, 0.2], null, 0.01);

  K.flush();
  return { bodyGroup, rig };
}

// ---------------------------------------------------------------- per-instance materials
function cloneMaterials(root, rig) {
  const cache = new Map();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const wasArray = Array.isArray(obj.material);
    const cloned = (wasArray ? obj.material : [obj.material]).map((mat) => {
      let c = cache.get(mat);
      if (!c) {
        c = mat.clone();
        c.userData = { ...mat.userData };
        cache.set(mat, c);
        if (c.userData.titLamp) rig.lampMats.push(c);
      }
      return c;
    });
    obj.material = wasArray ? cloned : cloned[0];
  });
}

// ---------------------------------------------------------------- animation
export function updateTitus(dt) {
  for (const rig of _titRigs) {
    rig.t += dt;
    if (rig.pod) rig.pod.rotation.y = Math.sin(rig.t * 0.8) * 0.55 + Math.sin(rig.t * 2.3) * 0.05;   // camera pod sweeps left / right
    const busy = rig.deploy > 0.01 && rig.deploy < 0.99;
    const pulse = Math.sin(rig.t * (busy ? 14 : 6)) > 0 ? 3.0 : 0.25;                                               // roof beacons
    for (const m of rig.lampMats) m.emissiveIntensity = pulse;
  }
}
// progress 0..1: first the 4 arms swing 90 deg outward (0 - 0.55), then the 4 spikes slide down onto the road (0.55 - 1)
export function deployTitusRig(rig, progress) {
  if (!rig) return;
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  const armT = THREE.MathUtils.smoothstep(p, 0, 0.55);
  const spikeT = THREE.MathUtils.smoothstep(p, 0.55, 1);
  rig.deploy = p;
  for (const a of rig.arms) {
    a.pivot.rotation.y = a.dir * a.s * TIT_ARM_SWING * armT;      // front arms: +z -> outward, rear arms: -z -> outward (mirrored per side)
    a.spike.position.y = THREE.MathUtils.lerp(TIT_SPIKE_STOW, TIT_SPIKE_DOWN, spikeT);
  }
}
export function deployTitusArmor(armor, progress) {
  if (armor && armor.userData) deployTitusRig(armor.userData.titusRig, progress);
}
export function deployTitus(group, progress) {
  if (group && group.userData) deployTitusRig(group.userData.titusRig, progress);
}
export function removeTitusRig(group) {
  const rig = group && group.userData && group.userData.titusRig;
  const i = _titRigs.indexOf(rig);
  if (i >= 0) _titRigs.splice(i, 1);
}
export function addTitusTag(group, text = 'TITUS') {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#d8a440'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.roundRect(12, 12, 488, 136, 24); ctx.stroke();
  ctx.font = '900 84px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = 10; ctx.strokeStyle = '#2c3324';
  ctx.strokeText(text, 256, 82);
  ctx.fillStyle = '#ffffff'; ctx.fillText(text, 256, 82);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, alphaTest: 0.01, depthTest: false, depthWrite: false, toneMapped: false });
  const tag = new THREE.Sprite(material);
  tag.position.set(0, 5.6, 0);
  tag.scale.set(2.8, 0.88, 1);
  tag.renderOrder = 1000;
  tag.name = 'titusTag';
  tag.userData.noAO = true;
  group.add(tag);
}

// ---------------------------------------------------------------- public builder
export function buildTitus(group, addRotatingBeacon, opts = {}) {
  const buildOpts = addRotatingBeacon && typeof addRotatingBeacon === 'object' ? addRotatingBeacon : opts;   // beacon adder is accepted for DIV.js parity but TITUS has fixed roof beacons
  const ground = typeof buildOpts.ground === 'number' ? buildOpts.ground : 0.08;

  const { bodyGroup, rig } = buildTitusBody(group, ground);
  // Wheels stay on the vehicle group (they follow suspension, not the body offset).
  for (const z of TIT_AXLES) for (const s of [-1, 1]) {
    addTitWheel(group, s * TIT_WHEEL_X, ground + TIT_WHEEL_R, z, TIT_WHEEL_R, TIT_WHEEL_W, TIT_SCALE);
  }
  const armor = new THREE.Group();   // same hook as DIV.js: main.js can pass this to deployTitusArmor(armor, progress)
  armor.name = 'titusDeploymentArmor';
  armor.userData.titusRig = rig;
  group.add(armor);
  group.userData.titusDeploymentArmor = armor;
  group.scale.set(TIT_SCALE, TIT_SCALE, TIT_SCALE);
  group.userData.titusBody = bodyGroup;
  group.userData.titusRig = rig;
  cloneMaterials(group, rig);
  deployTitusRig(rig, 0);
  if (buildOpts.animate !== false) _titRigs.push(rig);
  return group;
}