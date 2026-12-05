// =====================================================================================
//  MIV (Mobile Intercept Vehicle) - full redesign from the reference photos
//
//  White faceted wedge hull: low sloped nose with mesh grille + bumper block + amber pods,
//  raked two-pane windshield on a black hood, side-window cab with inner frames, I-beam
//  armour plates behind the front wheel, hazard dashes under the cab windows, stepped rear
//  body with side door slot, octagonal glass turret with a sloped brow + red antenna,
//  and a rear mast carrying a wind vane (front) and cup anemometer (rear).
//
//  Detailing / pipeline borrowed from DIV: station-table hull loft, per-material geometry
//  batching (kit), canvas textures + decals, lathe tyres.
//
//  DEPLOYMENT: four road-barrier style booms. Stowed horizontally along the hull side,
//  each one swings DOWN 90 degrees about a hinge until vertical, the foot pad sits flat on
//  the road, then four ground claws fold down and grip. No pistons, no spikes.
//
//  Public API unchanged:  buildMIV(group) -> bodyGroup,  deployAIVArms(arms, progress)
//  bodyGroup.userData.aivDeploymentArms = [arm, ...]   (arm.userData.apply(p))
// =====================================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _up = V3(0, 1, 0), _one = V3(1, 1, 1);
const lerp3 = (a, b, t) => a.clone().lerp(b, t);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// ---- tunables -------------------------------------------------------------------------
const MIV_WHEEL_R = 0.58, MIV_WHEEL_W = 0.42, MIV_WHEEL_X = 1.12;
const MIV_LEN_EXTRA = 1.0;        // extra body length inserted behind the cab (raise to stretch more)
const DL = MIV_LEN_EXTRA;
const MIV_TURRET_Z = 2.2;          // turret centre (was 0.32) - moved toward the rear
const MIV_AXLES = [-1.85, 2.05 + DL, 3.45 + DL];
const MIV_ARM_X = 1.74;            // x of the swinging boom (outside the hull)
const MIV_ARM_FALL_AXIS = 'z';     // 'z': pole falls sideways (rotates about Z, x-y plane). 'x': swings fore/aft (rotates about X)
const MIV_ARM_PIVOT_Y = 1.4;       // hinge height above the road
const MIV_ARM_ZS = [-2.45, 3.0 + DL];   // front pair / rear pair hinge positions
const MIV_FOOT_PAD_TOP = 0.15;     // hinge-pin height above road once planted

// ---- hull stations ---------------------------------------------------------------------
//      z      yb    wb    wl    yl    wu    ys    wt    yt
//  yb/wb bottom edge, yl/wl top of lower wall, wu/ys top of upper wall, wt/yt roof edge
const MIV_ST = [
  [-4.40, 0.46, 0.74, 0.86, 0.70, 0.84, 0.98, 0.70, 1.04],   // front face (hidden behind the bumper)
  [-4.05, 0.40, 1.08, 1.22, 0.96, 1.20, 1.30, 0.92, 1.52],   // brow crease: steep lower glacis below it
  [-3.60, 0.37, 1.30, 1.44, 1.24, 1.42, 1.54, 1.12, 1.70],   // upper glacis ends, hood starts
  [-3.20, 0.36, 1.36, 1.50, 1.32, 1.46, 1.64, 1.30, 1.83],   // hood f
  [-2.35, 0.36, 1.36, 1.50, 1.36, 1.46, 1.72, 1.34, 1.92],   // windshield base
  [-0.60, 0.36, 1.36, 1.50, 1.36, 1.46, 2.00, 1.26, 2.50],   // windshield top
  [-0.10, 0.36, 1.36, 1.50, 1.36, 1.46, 2.05, 1.24, 2.68],   // main roof
  [ 2.70 + DL, 0.36, 1.36, 1.50, 1.36, 1.46, 2.05, 1.24, 2.68],
  [3.28 + DL, 0.3697, 1.3310, 1.4903, 1.2827, 1.4213, 1.9775, 1.1723, 2.5060],   // just before the step
  [3.31 + DL, 0.3702, 1.4495, 1.6098, 1.5587, 1.4193, 1.9737, 1.1688, 2.4970],   // step: +0.12 wider, +0.28 taller
  [3.90 + DL, 0.38, 1.42, 1.60, 1.48, 1.38, 1.90, 1.10, 2.32],                   // end of the flat section
  [4.30 + DL, 0.44, 1.26, 1.48, 1.24, 1.34, 1.50, 1.00, 1.95]                    // tail, tapered back in
];
const MIV_K = ['yb', 'wb', 'wl', 'yl', 'wu', 'ys', 'wt', 'yt'];
function mivSt(z, key) {
  const k = MIV_K.indexOf(key) + 1, t = MIV_ST;
  if (z <= t[0][0]) return t[0][k];
  for (let i = 0; i < t.length - 1; i++) {
    if (z <= t[i + 1][0]) {
      const f = (z - t[i][0]) / (t[i + 1][0] - t[i][0]);
      return t[i][k] + (t[i + 1][k] - t[i][k]) * f;
    }
  }
  return t[t.length - 1][k];
}
const mivStation = (z) => { const s = { z }; for (const k of MIV_K) s[k] = mivSt(z, k); return s; };
const mivRow = (r) => { const s = { z: r[0] }; MIV_K.forEach((k, i) => { s[k] = r[i + 1]; }); return s; };
function mivRing(s) {
  const right = [[s.wb, s.yb], [s.wl, s.yb + 0.2], [s.wl, s.yl], [s.wu, s.yl + 0.03], [s.wu, s.ys], [s.wt, s.yt]];
  const left = right.map(([x, y]) => [-x, y]).reverse();
  return [...right, ...left].map(([x, y]) => V3(x, y, s.z));
}
// point on a (right-side) ring edge, mirrored with s=-1
function mivEdge(edge, z, u, s = 1) {
  const ring = mivRing(mivStation(z));
  const p = ring[edge].clone().lerp(ring[edge + 1], u);
  p.x *= s;
  return p;
}
function mivLoft(edgeList, caps) {
  const rings = MIV_ST.map((r) => mivRing(mivRow(r)));
  const n = rings[0].length, verts = [];
  const tri = (a, b, c) => verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    for (const j of edgeList) { const k = (j + 1) % n; tri(a[j], a[k], b[k]); tri(a[j], b[k], b[j]); }
  }
  if (caps) {
    for (const [ring, front] of [[rings[0], true], [rings[rings.length - 1], false]]) {
      const c = ring.reduce((acc, p) => acc.add(p), V3()).multiplyScalar(1 / ring.length);
      for (let k = 0; k < n; k++) { const p = ring[k], q = ring[(k + 1) % n]; if (front) tri(c, q, p); else tri(c, p, q); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return toCreasedNormals(g, 0.2);
}

// ---- geometry batching kit (everything static is merged per material) -------------------
function mivPrep(g) {
  for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
function mivProjectUV(g, scale) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else if (ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u * scale, v * scale);
  }
}
function mivMat4(p, r) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0));
  return new THREE.Matrix4().compose(V3(p[0], p[1], p[2]), q, _one);
}
function mivKit(parent) {
  const buckets = new Map();
  const K = {};
  const push = (mat, g) => {
    mivPrep(g);
    if (mat.map || mat.bumpMap) mivProjectUV(g, mat.map ? 0.35 : 1.6);
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  };
  K.geo = (geo, mat, p = [0, 0, 0], r = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(mivMat4(p, r));
    push(mat, g);
  };
  K.box = (w, h, d, mat, p, r) => K.geo(new THREE.BoxGeometry(w, h, d), mat, p, r);
  K.rbox = (w, h, d, mat, p, r, rad = 0.03) => K.geo(new RoundedBoxGeometry(w, h, d, 2, Math.max(0.004, Math.min(rad, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002))), mat, p, r);
  K.cyl = (rt, rb, h, seg, mat, p, r) => K.geo(new THREE.CylinderGeometry(rt, rb, h, seg), mat, p, r);
  K.sph = (rad, mat, p) => K.geo(new THREE.SphereGeometry(rad, 12, 8), mat, p);
  K.bar = (a, b, rad, mat, seg = 6) => {
    const d = b.clone().sub(a), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_up, d.normalize());
    const g = new THREE.CylinderGeometry(rad, rad, len, seg).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, _one));
    push(mat, g);
  };
  K.beam = (a, b, size, mat) => {
    const d = b.clone().sub(a), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_up, d.normalize());
    const g = new THREE.BoxGeometry(size, len, size).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, _one));
    push(mat, g);
  };
  K.bolt = (p, dir, mat) => {
    const q = new THREE.Quaternion().setFromUnitVectors(_up, dir.clone().normalize());
    const g = new THREE.CylinderGeometry(0.02, 0.02, 0.025, 6).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(V3(p[0], p[1], p[2]), q, _one));
    push(mat, g);
  };
  K.quad = (a, b, c, d, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z], 3));
    g.computeVertexNormals();
    push(mat, g);
  };
  // thick plate lying on a surface; corners a,b,c,d, raised along the normal facing `hint`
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
    push(mat, g);
  };
  K.flush = () => {
    for (const [mat, list] of buckets) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = !mat.transparent;
      parent.add(m);
    }
    buckets.clear();
  };
  return K;
}

// framed window: black interior + tinted glass + frame bars (+ optional uprights / inner frame)
function mivPanel(K, M, a, b, c, d, hint, frameMat, o = {}) {
  const n = new THREE.Vector3().crossVectors(b.clone().sub(a), d.clone().sub(a)).normalize();
  if (n.dot(hint) < 0) n.negate();
  const lift = (p, k) => p.clone().addScaledVector(n, k);
  K.quad(lift(a, 0.006), lift(b, 0.006), lift(c, 0.006), lift(d, 0.006), M.interior);
  K.quad(lift(a, 0.016), lift(b, 0.016), lift(c, 0.016), lift(d, 0.016), o.glass || M.glass);
  const ring = [a, b, c, d], size = o.size || 0.06;
  for (let i = 0; i < 4; i++) K.beam(lift(ring[i], 0.024), lift(ring[(i + 1) % 4], 0.024), size, frameMat);
  for (const t of o.uprights || []) K.beam(lift(lerp3(a, b, t), 0.024), lift(lerp3(d, c, t), 0.024), size * 0.8, frameMat);
  for (const t of o.rails || []) K.beam(lift(lerp3(a, d, t), 0.024), lift(lerp3(b, c, t), 0.024), size * 0.8, frameMat);
  if (o.inner) {
    const cc = a.clone().add(b).add(c).add(d).multiplyScalar(0.25);
    const ia = ring.map((p) => cc.clone().lerp(p, 0.68));
    for (let i = 0; i < 4; i++) K.beam(lift(ia[i], 0.03), lift(ia[(i + 1) % 4], 0.03), 0.035, M.black);
  }
}

// ---- canvas textures ---------------------------------------------------------------------
const _mivTex = {};
const mivTex = (k, f) => _mivTex[k] || (_mivTex[k] = f());
function mivCanvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const mivGrainTex = () => mivTex('grain', () => {
  const t = mivCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    let seed = 4242; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 2600; i++) { const v = 92 + Math.floor(rnd() * 76); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1); }
  }, true);
  t.colorSpace = THREE.NoColorSpace;
  return t;
});
const mivHullTex = () => mivTex('hull', () => mivCanvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#eceeef'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '90,95,100'},${Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
  for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(60,70,80,${0.03 + Math.random() * 0.07})`; g.fillRect(Math.random() * w, Math.random() * h * 0.6, 1 + Math.random() * 2, 40 + Math.random() * 140); }   // rain streaks
  for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(120,80,50,${0.03 + Math.random() * 0.05})`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 3 + Math.random() * 12, 2 + Math.random() * 7, 0, 0, PI * 2); g.fill(); }
  for (let i = 0; i < 20; i++) { g.fillStyle = 'rgba(150,160,170,0.25)'; g.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 26, 1); }
}, true));
const mivGrilleTex = () => mivTex('grille', () => mivCanvasTex(256, 128, (g, w, h) => {
  g.fillStyle = '#07080a'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#2b3035';
  for (let y = 8; y < h - 8; y += 7) g.fillRect(8, y, w - 16, 3);
  g.fillStyle = '#050607';
  g.beginPath(); g.moveTo(w * 0.44, 8); g.lineTo(w * 0.56, h * 0.45); g.lineTo(w * 0.5, h - 8); g.lineTo(w * 0.40, h * 0.5); g.closePath(); g.fill();
  g.strokeStyle = '#aeb4b8'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
}));
function mivDecalMaterial(l1, l2, bg = '#0b0d10', fg = '#ffffff', accent = '#1d3f7a') {
  const tex = mivCanvasTex(512, 128, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = accent; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${l2 ? 58 : 76}px Arial, sans-serif`;
    g.fillText(l1, w / 2, l2 ? h * 0.38 : h / 2);
    if (l2) { g.fillStyle = '#9fb4d8'; g.font = '700 28px Arial, sans-serif'; g.fillText(l2, w / 2, h * 0.78); }
  });
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.2 });
}
function mivPlateMaterial() {
  const t = mivCanvasTex(256, 96, (g) => {
    g.fillStyle = '#ecebe4'; g.fillRect(0, 0, 256, 96);
    g.strokeStyle = '#1d3f7a'; g.lineWidth = 6; g.strokeRect(4, 4, 248, 88);
    g.fillStyle = '#22242a'; g.font = 'bold 58px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('MIV', 128, 52);
  });
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 });
}

// ---- materials ---------------------------------------------------------------------------
function mivMaterials() {
  const grain = mivGrainTex();
  const phys = (color, metal, rough, cc = 0.25, map = null) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: cc, clearcoatRoughness: 0.5 });
    if (map) m.map = map;
    m.bumpMap = grain; m.bumpScale = 0.4;
    return m;
  };
  const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
  const bumpStd = (color, metal, rough) => { const m = std(color, metal, rough); m.bumpMap = grain; m.bumpScale = 0.4; return m; };
  const amber = new THREE.MeshStandardMaterial({ color: 0xff9a1f, emissive: 0xff6a00, emissiveIntensity: 0.8, roughness: 0.35 });
  amber.userData.emergencyBeacon = true;
  amber.userData.beaconBaseIntensity = amber.emissiveIntensity;
  amber.userData.beaconColor = 'amber';
  return {
    paint: phys(0xffffff, 0.22, 0.45, 0.3, mivHullTex()),
    armor: phys(0xd2d6d9, 0.45, 0.42, 0.15),
    plate: phys(0xf6f6f6, 0.3, 0.4, 0.3),
    hood: phys(0x1a1d20, 0.5, 0.5, 0.2),
    dark: bumpStd(0x30353a, 0.8, 0.4),
    skirt: bumpStd(0x24282c, 0.6, 0.5),
    steel: std(0x80868b, 0.85, 0.32),
    chrome: std(0xd0d4d6, 0.95, 0.18),
    black: std(0x0a0b0c, 0.6, 0.5),
    red: phys(0xcf1d25, 0.3, 0.4, 0.5),
    white: std(0xf2f2ee, 0.2, 0.5),
    interior: new THREE.MeshStandardMaterial({ color: 0x06080a, metalness: 0.2, roughness: 0.8, side: THREE.DoubleSide }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x1f3d63, metalness: 0.3, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
    glassClear: new THREE.MeshStandardMaterial({ color: 0x2b4553, metalness: 0.3, roughness: 0.08, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffe0a0, emissiveIntensity: 0.9, roughness: 0.3 }),
    redLamp: Object.assign(new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff1010, emissiveIntensity: 0.9, roughness: 0.3 }), { userData: { vehicleTailLight: true, vehicleTailBaseIntensity: 0.9 } }),
    lens: new THREE.MeshStandardMaterial({ color: 0xffb030, emissive: 0xff9a10, emissiveIntensity: 1.0, roughness: 0.25 }),
    amber,
    grille: new THREE.MeshStandardMaterial({ map: mivGrilleTex(), roughness: 0.5, metalness: 0.5 }),
    plateTag: mivPlateMaterial(),
    decal: mivDecalMaterial('TIV-1', 'STORM INTERCEPT'),
    tire: std(0x0c0d0e, 0.1, 0.95),
    tread: std(0x1a1c1e, 0.1, 1),
    rim: std(0x6d7276, 0.9, 0.3, { side: THREE.DoubleSide }),
    disc: std(0x555b60, 0.9, 0.4)
  };
}

// ---- wheels (DIV-style lathe tyre; same userData contract as main.js) ------------------------
const _mivWheelGeo = new Map();
function mivWheelGeo(r, w) {
  const key = r.toFixed(3) + '_' + w.toFixed(3);
  let d = _mivWheelGeo.get(key);
  if (d) return d;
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
  _mivWheelGeo.set(key, d);
  return d;
}
function mivAddWheel(group, M, x, y, z, r, w) {
  const steer = new THREE.Group();
  steer.position.set(x, y, z);
  const spin = new THREE.Group();
  steer.add(spin);
  const g = mivWheelGeo(r, w);
  for (const [geo, mat] of [[g.tire, M.tire], [g.tread, M.tread], [g.rim, M.rim], [g.disc, M.disc]]) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    spin.add(m);
  }
  Object.assign(steer.userData, { suspensionBaseY: y, suspensionRadius: r, spin, spinRadius: r, isFront: z < 0, isVehicleWheel: true });
  group.add(steer);
  return steer;
}

// I-beam armour plate profile (extruded 0.03 thick, centred vertically)
let _mivBeamGeo = null;
function mivBeamGeo() {
  if (_mivBeamGeo) return _mivBeamGeo;
  const w = 0.17, h = 0.25, hw = w / 2, tw = w * 0.18, ft = h * 0.2;
  const pts = [[-hw, 0], [hw, 0], [hw, ft], [tw, ft], [tw, h - ft], [hw, h - ft], [hw, h], [-hw, h], [-hw, h - ft], [-tw, h - ft], [-tw, ft], [-hw, ft]];
  const shape = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  _mivBeamGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false });
  _mivBeamGeo.translate(0, -h / 2, 0);
  return _mivBeamGeo;
}

// =====================================================================================
//  BUILD
// =====================================================================================
function buildMIV(group) {
  const M = mivMaterials();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);
  const body = new THREE.Group();
  bodyGroup.add(body);
  const K = mivKit(body);
  const R = mivEdge;
  const yt = (z) => mivSt(z, 'yt');

  // flat decal on a surface with outward normal n (text upright)
  const decalOn = (mat, w, h, pos, n) => {
    const nn = n.clone().normalize();
    const x = new THREE.Vector3().crossVectors(_up, nn).normalize();
    const y = new THREE.Vector3().crossVectors(nn, x);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.copy(pos).addScaledVector(nn, 0.012);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, nn));
    body.add(m);
    return m;
  };
  // slab lying on a ring edge between z0..z1 and u0..u1
  const patch = (edge, z0, z1, u0, u1, thick, mat, s) =>
    K.slab(R(edge, z0, u0, s), R(edge, z1, u0, s), R(edge, z1, u1, s), R(edge, z0, u1, s), thick, mat, V3(s, 0.2, 0));

  // ---------- hull ----------
  K.geo(mivLoft([3, 4, 5, 6, 7], false), M.paint);
  K.geo(mivLoft([0, 1, 2, 8, 9, 10, 11], false), M.armor);
  K.geo(mivLoft([], true), M.armor);

    // ---------- nose / engine bay (redesign) ----------
  {
    const Z0 = -4.40, Z1 = -4.05, Z2 = -3.60, Z3 = -3.20;          // = first four rows of MIV_ST
    const wt = (z) => mivSt(z, 'wt'), wl = (z) => mivSt(z, 'wl'), wu = (z) => mivSt(z, 'wu');
    const top = (z, x) => V3(x, yt(z), z);                          // point on the roof / hood plane
    const darkBack = new THREE.MeshStandardMaterial({ color: 0x050607, metalness: 0.5, roughness: 0.55, side: THREE.DoubleSide });
    const phiL = Math.atan2(yt(Z1) - yt(Z0), Z1 - Z0);              // lower glacis pitch
    const phiU = Math.atan2(yt(Z2) - yt(Z1), Z2 - Z1);              // upper glacis pitch
    const above = (phi, z, x, k) => [x, yt(z) + k * Math.cos(phi), z - k * Math.sin(phi)];   // float a part k above a sloped face

    // 1. radiator grille on the steep lower glacis: real slats, chrome frame, red badge
    {
      const zb = Z0 + 0.03, zt = Z1 - 0.04;
      const hb = wt(zb) - 0.11, ht = wt(zt) - 0.11;
      mivPanel(K, M, top(zb, -hb), top(zb, hb), top(zt, ht), top(zt, -ht), V3(0, 0.6, -0.8), M.chrome,
        { size: 0.05, glass: darkBack, rails: [0.17, 0.34, 0.5, 0.66, 0.83], uprights: [0.2, 0.4, 0.6, 0.8] });
      K.rbox(0.18, 0.02, 0.1, M.red, above(phiL, -4.22, 0, 0.05), [-phiL, 0, 0], 0.008);
    }

    // 2. lower air-dam intake on the front face, just above the bumper
    mivPanel(K, M, V3(-0.6, 0.84, Z0 - 0.012), V3(0.6, 0.84, Z0 - 0.012), V3(0.56, 0.99, Z0 - 0.012), V3(-0.56, 0.99, Z0 - 0.012),
      V3(0, 0, -1), M.steel, { size: 0.035, glass: darkBack, rails: [0.25, 0.5, 0.75], uprights: [0.25, 0.5, 0.75] });

    // 3. chine lines along the faceted corners + chrome crease across the brow
    for (const s of [-1, 1]) {
      const zz = [Z0, Z1, Z2, Z3];
      for (let i = 0; i < 3; i++) K.beam(top(zz[i], s * wt(zz[i])), top(zz[i + 1], s * wt(zz[i + 1])), 0.035, M.steel);
    }
    K.beam(top(Z1, -wt(Z1)), top(Z1, wt(Z1)), 0.04, M.chrome);

    // 4. armoured bumper, skid plate, hazard dashes, plate
    K.rbox(2.3, 0.26, 0.22, M.armor, [0, 0.66, -4.5], null, 0.05);
    K.box(2.1, 0.03, 0.14, M.black, [0, 0.805, -4.52]);
    K.rbox(1.5, 0.06, 0.62, M.dark, [0, 0.4, -4.18], [0.2, 0, 0], 0.02);
    for (let i = -3; i <= 3; i++) K.box(0.2, 0.07, 0.03, i % 2 ? M.white : M.red, [i * 0.2, 0.74, -4.617]);
    {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.12), M.plateTag);
      p.position.set(0, 0.61, -4.626); p.rotation.y = PI; body.add(p);
    }

    for (const s of [-1, 1]) {
      // headlamp housing: chrome bezel + twin lenses + amber turn strip (M.amber keeps flashing)
      K.rbox(0.42, 0.22, 0.12, M.dark, [s * 0.82, 0.66, -4.6], null, 0.03);
      for (const x of [0.74, 0.9]) {
        K.cyl(0.088, 0.088, 0.02, 18, M.chrome, [s * x, 0.635, -4.662], [PI / 2, 0, 0]);
        K.cyl(0.068, 0.068, 0.03, 18, M.lamp, [s * x, 0.635, -4.668], [PI / 2, 0, 0]);
      }
      K.rbox(0.2, 0.04, 0.03, M.amber, [s * 0.82, 0.745, -4.665], null, 0.01);
      // tow hooks
      K.box(0.07, 0.05, 0.03, M.steel, [s * 0.38, 0.6, -4.614]);
      K.geo(new THREE.TorusGeometry(0.05, 0.02, 6, 14), M.red, [s * 0.38, 0.6, -4.65]);
      // bumper-end marker + corner pole with red head
      K.rbox(0.05, 0.2, 0.2, M.red, [s * 1.17, 0.66, -4.5], null, 0.015);
      K.rbox(0.1, 0.05, 0.1, M.steel, [s * 1.08, 0.82, -4.5]);
      K.beam(V3(s * 1.08, 0.84, -4.5), V3(s * 1.08, 1.58, -4.5), 0.05, M.black);
      K.rbox(0.14, 0.15, 0.1, M.red, [s * 1.08, 1.65, -4.5], null, 0.02);

      // upper-glacis heat vents + amber strobes
      const v0 = -3.99, v1 = -3.71;
      mivPanel(K, M, top(v0, s * 0.34), top(v0, s * 0.78), top(v1, s * 0.78), top(v1, s * 0.34), V3(0, 1, -0.3), M.steel,
        { size: 0.04, glass: darkBack, rails: [0.2, 0.4, 0.6, 0.8] });
      K.cyl(0.075, 0.075, 0.03, 14, M.steel, above(phiU, -3.85, s * 0.9, 0.012), [-phiU, 0, 0]);
      K.cyl(0.05, 0.05, 0.06, 14, M.amber, above(phiU, -3.85, s * 0.9, 0.04), [-phiU, 0, 0]);

      // flank: amber beacon (angled to follow the flared wall), fender gills, I-beam armour plates
      const zA = -3.97, zB = -3.67, zM = (zA + zB) / 2;
      const ang = Math.atan2(wl(zB) - wl(zA), zB - zA);
      K.rbox(0.035, 0.11, 0.3, M.amber, [s * (wl(zM) + 0.012), 0.84, zM], [0, s * ang, 0], 0.012);
      for (let i = 0; i < 5; i++) { const z0 = -3.5 + i * 0.09; patch(1, z0, z0 + 0.045, 0.28, 0.72, 0.02, M.black, s); }
      [[-3.40, M.dark], [-3.15, M.red], [-2.90, M.dark]].forEach(([z, mat]) =>
        K.geo(mivBeamGeo(), mat, [s * wu(z), 1.47, z], [0, s * PI / 2, 0]));

      // cab-corner mirror (moved back from the hood corner)
      K.bar(V3(s * 1.36, 1.84, -2.52), V3(s * 1.62, 1.9, -2.56), 0.015, M.steel);
      K.rbox(0.06, 0.24, 0.16, M.black, [s * 1.66, 1.9, -2.58], null, 0.02);
      K.box(0.04, 0.2, 0.012, M.chrome, [s * 1.66, 1.9, -2.495]);
    }

    // 5. black engine cover in two planar segments, steel border, front latches, bolts
    {
      const hz = [-3.6, -3.2, -2.46], inset = 0.17;
      for (let i = 0; i < 2; i++) {
        const a = hz[i], b = hz[i + 1], ha = wt(a) - inset, hb = wt(b) - inset;
        K.slab(V3(-ha, yt(a), a), V3(ha, yt(a), a), V3(hb, yt(b), b), V3(-hb, yt(b), b), 0.022, M.hood, _up);
        for (const s of [-1, 1]) K.beam(V3(s * ha, yt(a) + 0.02, a), V3(s * hb, yt(b) + 0.02, b), 0.028, M.steel);
      }
      const hf = wt(-3.6) - inset;
      K.beam(V3(-hf, yt(-3.6) + 0.02, -3.6), V3(hf, yt(-3.6) + 0.02, -3.6), 0.028, M.steel);
      for (const s of [-1, 1]) {
        K.rbox(0.1, 0.05, 0.08, M.chrome, [s * 0.6, yt(-3.58) + 0.04, -3.58], null, 0.015);
        for (const z of [-3.4, -3.0, -2.62]) K.bolt([s * (wt(z) - 0.085), yt(z) + 0.026, z], _up, M.steel);
      }

      // raised engine dome with louvres (profile extruded across the hood)
      const z0 = -3.1, z1 = -2.52, zc = (z0 + z1) / 2, W = 0.9, H = 0.12, rise = 0.09;
      const yy = (z) => yt(z) + 0.012;
      const sh = new THREE.Shape();
      [[z0, yy(z0)], [z0 + rise, yy(z0 + rise) + H], [z1 - rise, yy(z1 - rise) + H], [z1, yy(z1)]]
        .forEach(([z, y], i) => (i ? sh.lineTo(z - zc, y) : sh.moveTo(z - zc, y)));
      sh.closePath();
      const dome = new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: false });
      dome.rotateY(-PI / 2);
      dome.translate(W / 2, 0, zc);
      K.geo(dome, M.dark);
      const pitch = -Math.atan2(yt(z1) - yt(z0), z1 - z0);
      for (let i = 0; i < 5; i++) {
        const z = z0 + 0.2 + i * 0.07;
        K.box(0.62, 0.014, 0.035, M.black, [0, yy(z) + H + 0.004, z], [pitch, 0, 0]);
      }
    }
  }

  // ---------- windshield: two panes + centre post ----------
  {
    const z0 = -2.28, z1 = -0.66, u = 0.92;
    const w0 = mivSt(z0, 'wt') * u, w1 = mivSt(z1, 'wt') * u;
    mivPanel(K, M, V3(-w0, yt(z0), z0), V3(w0, yt(z0), z0), V3(w1, yt(z1), z1), V3(-w1, yt(z1), z1), V3(0, 1, -0.3), M.black, { size: 0.065, uprights: [0.5] });
    for (const s of [-1, 1]) K.bar(V3(s * 0.1, yt(-1.9) + 0.05, -1.9), V3(s * 0.85, yt(-2.1) + 0.05, -2.1), 0.012, M.armor, 5);   // wipers
  }

  // ---------- side details ----------
  const beamGeo = mivBeamGeo();
  const beamRows = [
    [1.50, [-2.03, -1.78, -1.53, -1.28, -1.03, -0.78], () => M.dark],
    [1.26, [-1.08, -0.80, -0.53], () => M.dark],
    [1.00, [-1.08, -0.80, -0.53, -0.26], () => M.red],
    [0.74, [-0.80, -0.53, -0.26], (i) => (i === 0 ? M.red : M.dark)]
  ];
  for (const s of [-1, 1]) {
    const out = V3(s, 0, 0);
    // windows on the sloped upper wall
    const win = (z0, z1, o) => mivPanel(K, M, R(4, z0, 0.07, s), R(4, z1, 0.07, s), R(4, z1, 0.93, s), R(4, z0, 0.93, s), V3(s * 0.94, 0.34, 0), M.black, o);
    win(-0.95, -0.28, { inner: true, uprights: [0.5] });
    win(-0.18, 0.45, { inner: true });
    win(1.76, 2.40, { uprights: [0.5] });
    if (DL > 0.3) win(2.56, 2.60 + DL, { uprights: [0.5] });
    win(2.72 + DL, 3.84 + DL, { uprights: [0.33, 0.66] });
    // dark sill band between the wheel arches
    patch(1, -0.8, 2.65 + DL, 0, 0.4, 0.04, M.skirt, s);
    patch(0, -0.8, 2.65 + DL, 0, 1, 0.03, M.skirt, s);
    patch(1, 3.0 + DL, 3.28 + DL, 0, 0.4, 0.04, M.skirt, s);
    patch(1, 3.34 + DL, 3.9 + DL, 0, 0.4, 0.04, M.skirt, s);
    // I-beam armour plates
    for (const [y, zs, matOf] of beamRows) zs.forEach((z, i) => {
      const x = s * (y > 1.37 ? mivSt(z, 'wu') : mivSt(z, 'wl'));
      K.geo(beamGeo, matOf(i), [x, y, z], [0, s * PI / 2, 0]);
    });
    // red / white hazard dashes under the cab windows
    for (let i = 0; i < 8; i++) { const z0 = 0.5 + i * 0.14; patch(3, z0, z0 + 0.14, 0.84, 0.97, 0.03, i % 2 ? M.white : M.red, s); }
    // door seams, handles, door slot, vent
    for (const z of [0.12, 1.72, 2.62 + DL]) K.box(0.014, 1.2, 0.02, M.black, [s * 1.51, 1.35, z]);
    for (const z of [1.94, 3.25 + DL]) K.rbox(0.03, 0.18, 0.05, M.dark, [s * 1.514, 1.55, z], null, 0.01);
    K.box(0.02, 1.15, 0.1, M.black, [s * 1.512, 1.4, 2.9 + DL]);
    // front flank lamps (red / orange) and rear window lamp
    K.rbox(0.05, 0.12, 0.2, M.redLamp, [s * 1.515, 1.3, -2.38], null, 0.015);
    K.rbox(0.05, 0.05, 0.2, M.lens, [s * 1.515, 1.2, -2.38], null, 0.015);
    K.rbox(0.05, 0.1, 0.12, M.redLamp, [s * mivSt(2.9 + DL, 'wu'), 2.25, 2.95 + DL], null, 0.015);
    // decal on the clean white door
    decalOn(M.decal, 0.95, 0.24, V3(s * 1.5, 1.25, 0.95), out);
    // spare grab rail on the rear body
    K.rbox(0.04, 0.04, 0.5, M.dark, [s * 1.515, 1.95, 3.4 + DL], null, 0.01);
  }

  // ---------- roof: skylight, turret, mast ----------
  K.box(0.6, 0.02, 0.35, M.glassClear, [0.1, 2.69, 2.4 + DL * 0.5]);
  {
    const tz = MIV_TURRET_Z, roofY = 2.68;
    // dome + seat ring
    const dome = new THREE.SphereGeometry(0.98, 28, 8, 0, PI * 2, 0, PI / 2);
    dome.scale(1, 0.14, 1);
    K.geo(dome, M.paint, [0, roofY - 0.04, tz]);
    K.cyl(0.94, 1.06, 0.12, 40, M.steel, [0, roofY + 0.04, tz]);
    K.cyl(1.08, 1.08, 0.04, 40, M.dark, [0, roofY + 0.0, tz]);
    for (let i = 0; i < 24; i++) { const a = i / 24 * PI * 2; K.bolt([Math.sin(a) * 1.0, roofY + 0.11, tz + Math.cos(a) * 1.0], V3(0, 1, 0), M.steel); }
    // octagonal glass canopy
    const Y0 = roofY + 0.14, Y1 = Y0 + 0.4, Rb = 0.88, Rt = 0.66;
    K.cyl(0.94, 0.94, 0.05, 8, M.steel, [0, Y0 - 0.02, tz], [0, PI / 8, 0]);
    K.cyl(Rt, Rb, Y1 - Y0, 8, M.dark, [0, (Y0 + Y1) / 2, tz], [0, PI / 8, 0]);
    K.cyl(0.4, 0.68, 0.16, 8, M.plate, [0, Y1 + 0.08, tz], [0, PI / 8, 0]);
    K.cyl(0.14, 0.14, 0.05, 16, M.steel, [0.05, Y1 + 0.18, tz + 0.1]);
    const vert = (ang, r, y) => V3(Math.sin(ang) * r, y, tz + Math.cos(ang) * r);
    for (let m = 0; m < 8; m++) {
      if (m === 4) continue;      // front face is covered by the brow wedge
      const c = m * PI / 4;
      const b0 = vert(c - PI / 8, Rb, Y0), b1 = vert(c + PI / 8, Rb, Y0), t1 = vert(c + PI / 8, Rt, Y1), t0 = vert(c - PI / 8, Rt, Y1);
      const pick = (u, v) => lerp3(lerp3(b0, b1, u), lerp3(t0, t1, u), v);
      mivPanel(K, M, pick(0.14, 0.12), pick(0.86, 0.12), pick(0.86, 0.88), pick(0.14, 0.88), V3(Math.sin(c) * 0.93, 0.3, Math.cos(c) * 0.93), M.armor, { size: 0.045, uprights: m >= 2 && m <= 6 ? [0.5] : [] });
    }
    // sloped brow wedge on the front of the turret
    {
      const sh = new THREE.Shape();
      [[-0.84, Y0 - 0.02], [-0.84, Y0 + 0.08], [-0.34, Y1 + 0.14], [-0.1, Y1 + 0.14], [-0.1, Y0 - 0.02]].forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
      sh.closePath();
      const wedge = new THREE.ExtrudeGeometry(sh, { depth: 1.0, bevelEnabled: false });
      wedge.rotateY(-PI / 2);
      wedge.translate(0.5, 0, tz);
      K.geo(wedge, M.plate);
    }
    // slanted red antenna rod on the turret top
    K.bar(V3(-0.28, Y1 + 0.14, tz - 0.34), V3(-0.28, Y1 + 0.32, tz + 0.62), 0.016, M.red, 6);
    K.sph(0.025, M.white, [-0.28, Y1 + 0.32, tz + 0.62]);
  }
  {
    // rear mast: wind vane at the front end of the arm, cup anemometer at the rear end
    const mx = -0.6, mz = 3.02 + DL, base = yt(mz), beamY = 4.1;
    K.cyl(0.03, 0.18, 0.3, 12, M.armor, [mx, base + 0.15, mz]);
    K.bar(V3(mx, base, mz), V3(mx, beamY, mz), 0.022, M.dark, 8);
    K.box(0.02, 0.42, 0.09, M.white, [mx, 3.78, mz - 0.08]);
    K.beam(V3(mx, beamY, mz - 0.42), V3(mx, beamY, mz + 0.42), 0.03, M.dark);
    // vane (front)
    const vz = mz - 0.42;
    K.bar(V3(mx, beamY, vz), V3(mx, beamY + 0.3, vz), 0.02, M.dark);
    K.bar(V3(mx, beamY + 0.3, vz - 0.32), V3(mx, beamY + 0.3, vz + 0.2), 0.02, M.white, 8);
    K.geo(new THREE.ConeGeometry(0.035, 0.1, 10), M.armor, [mx, beamY + 0.3, vz - 0.37], [-PI / 2, 0, 0]);
    K.box(0.012, 0.16, 0.2, M.white, [mx, beamY + 0.36, vz + 0.2]);
    // cups (rear)
    const cz = mz + 0.42;
    K.bar(V3(mx, beamY, cz), V3(mx, beamY + 0.16, cz), 0.02, M.dark);
    K.cyl(0.075, 0.075, 0.17, 16, M.white, [mx, beamY + 0.26, cz]);
    K.cyl(0.08, 0.08, 0.035, 16, M.armor, [mx, beamY + 0.24, cz]);
    K.cyl(0.05, 0.075, 0.03, 16, M.white, [mx, beamY + 0.365, cz]);
  }

  // ---------- rear ----------
  {
    const rearZ = 4.3 + DL;
    const rearPolygon = (points, mat, z) => {
      const shape = new THREE.Shape();
      points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
      shape.closePath();
      const geometry = new THREE.ShapeGeometry(shape);
      K.geo(geometry, mat, [0, 0, z]);
      geometry.dispose();
    };

    // Faceted corner armor frames the hatch and follows the tapered rear body.
    for (const s of [-1, 1]) {
      const points = [
        [-1.13, 0.5], [-0.53, 0.47], [-0.48, 1.48], [-1.33, 1.54]
      ].map(([x, y]) => [s * x, y]);
      if (s > 0) points.reverse();
      rearPolygon(points, M.plate, rearZ + 0.025);
    }

    rearPolygon([
      [-0.56, 0.47], [0.56, 0.47], [0.46, 1.57], [-0.46, 1.57]
    ], M.black, rearZ + 0.04);
    rearPolygon([
      [-0.49, 0.52], [0.49, 0.52], [0.4, 1.53], [-0.4, 1.53]
    ], M.dark, rearZ + 0.055);

    const windowA = V3(-0.67, 1.61, rearZ + 0.065);
    const windowB = V3(0.67, 1.61, rearZ + 0.065);
    const windowC = V3(0.55, 1.91, rearZ + 0.065);
    const windowD = V3(-0.55, 1.91, rearZ + 0.065);
    mivPanel(K, M, windowA, windowB, windowC, windowD, V3(0, 0, 1), M.dark, {
      size: 0.045,
      uprights: [0.33, 0.66],
      glass: M.glassClear
    });

    // Small red marker lamps sit between the window and lower hatch.
    for (const x of [-0.24, 0, 0.24]) {
      K.cyl(0.045, 0.045, 0.045, 14, M.redLamp, [x, 1.56, rearZ + 0.09], [PI / 2, 0, 0]);
    }

    for (const s of [-1, 1]) {
      K.cyl(0.13, 0.13, 0.06, 16, M.dark, [s * 0.91, 1.52, rearZ + 0.055], [PI / 2, 0, 0]);
      K.cyl(0.085, 0.085, 0.07, 16, M.redLamp, [s * 0.91, 1.52, rearZ + 0.1], [PI / 2, 0, 0]);
      K.cyl(0.045, 0.045, 0.035, 12, M.white, [s * 1.08, 1.38, rearZ + 0.07], [PI / 2, 0, 0]);
      K.bolt([s * 0.43, 0.65, rearZ + 0.09], V3(0, 0, 1), M.steel);
    }

    K.box(0.025, 0.82, 0.025, M.black, [0, 1.03, rearZ + 0.075]);
    K.rbox(1.75, 0.18, 0.14, M.dark, [0, 0.48, rearZ + 0.09], null, 0.025);
  }

  // ---------- rear side extensions (stepped sponsons) ----------
  {
    const zF = 3.31 + DL;                                           // step row from Edit 1
    const wl = (z) => mivSt(z, 'wl');
    for (const s of [-1, 1]) {
      const xr = (z, k = 0.002) => s * (wl(z) + k);                 // x on the extension wall at z
      // steel corner guard up the outer edge of the step
      K.beam(V3(xr(zF), mivSt(zF, 'yb') + 0.2, zF), V3(xr(zF), mivSt(zF, 'yl'), zF), 0.045, M.steel);
      // red / white hazard dashes along the ledge on top of the extension
      for (let i = 0; i < 7; i++) {
        const z0 = 3.4 + DL + i * 0.1;
        patch(2, z0, z0 + 0.1, 0.06, 0.94, 0.025, i % 2 ? M.white : M.red, s);
      }
      // panel seams, vent slot and louvres (re-made to follow the wider wall)
      for (const z of [3.5 + DL, 3.98 + DL]) K.box(0.014, 0.86, 0.02, M.black, [xr(z), 1.05, z]);
      K.box(0.02, 0.14, 0.34, M.black, [xr(3.75 + DL, 0.004), 0.8, 3.75 + DL]);
      for (let i = 0; i < 4; i++) K.box(0.03, 0.012, 0.32, M.dark, [xr(3.75 + DL, 0.006), 0.75 + i * 0.035, 3.75 + DL]);
      // tail marker lamp on the tapered end (follows the wall angle)
      const zt = 4.12 + DL, ang = Math.atan2(wl(zt + 0.08) - wl(zt - 0.08), 0.16);
      K.rbox(0.04, 0.14, 0.16, M.redLamp, [xr(zt, 0.012), 1.05, zt], [0, s * ang, 0], 0.012);
    }
  }

  // ---------- underbody ----------
  for (const z of MIV_AXLES) {
    K.cyl(0.08, 0.08, 2.4, 10, M.dark, [0, 0.56, z], [0, 0, PI / 2]);
    K.sph(0.2, M.dark, [0, 0.56, z]);
  }
  K.cyl(0.05, 0.05, 7.4 + DL, 8, M.dark, [0, 0.62, DL / 2], [PI / 2, 0, 0]);

  // =====================================================================
  //  DEPLOYMENT BOOMS (road-barrier style: stowed flat, drop 90 deg, claw the road)
  // =====================================================================
  const arms = [];
  const ARM_END = MIV_ARM_PIVOT_Y - MIV_FOOT_PAD_TOP;      // hinge -> foot-pin distance
  const boxG = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  let legIndex = 0;
  const makeArm = (s, z) => {
    const front = z < 0, dir = front ? 1 : -1;               // stow direction along z (toward vehicle centre)
    const fallZ = MIV_ARM_FALL_AXIS === 'z';
    const stowRot = fallZ ? s * PI : (front ? -PI : PI);                // stowed standing straight UP (+Y), then falls 180 deg to hang down
    const hingeRot = fallZ ? [PI / 2, 0, 0] : [0, 0, PI / 2];           // hinge barrel axis
    const py = MIV_ARM_PIVOT_Y;
    // static mount: wall plate, red hinge head, hinge barrel, braces, stow cradle
    K.rbox(0.06, 0.5, 0.5, M.armor, [s * 1.525, py, z], null, 0.015);
    K.rbox(0.14, 0.3, 0.34, M.red, [s * 1.62, py, z], null, 0.02);
    K.cyl(0.1, 0.1, 0.28, 16, M.dark, [fallZ ? s * MIV_ARM_X : s * 1.67, py, z], hingeRot);
    K.cyl(0.04, 0.04, 0.03, 10, M.redLamp, [s * 1.62, py + 0.16, z]);
    for (const dz of [-0.12, 0.12]) {
      K.beam(V3(s * 1.5, py + 0.36, z + dz), V3(s * 1.62, py + 0.12, z + dz), 0.035, M.steel);
      K.beam(V3(s * 1.5, py - 0.36, z + dz), V3(s * 1.62, py - 0.12, z + dz), 0.035, M.steel);
    }
    // upright stow clip on the hull so the standing pole looks seated
    K.rbox(0.12, 0.1, 0.14, M.dark, [s * 1.7, py + 0.34, z], null, 0.02);
    K.beam(V3(s * 1.5, py + 0.34, z), V3(s * 1.68, py + 0.34, z), 0.05, M.steel);

    // swinging boom: built hanging straight down (deployed pose), -y is its length
    const arm = new THREE.Group();
    arm.position.set(s * MIV_ARM_X, py, z);
    body.add(arm);
    const part = (parent, geo, mat, p, r) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(p[0], p[1], p[2]);
      if (r) m.rotation.set(r[0], r[1], r[2]);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    part(arm, new THREE.CylinderGeometry(0.11, 0.11, 0.12, 16), M.dark, [0, 0, 0], hingeRot);
    {
      let yy = 0.1, i = 0;
      const end = ARM_END - 0.07;
      while (yy < end - 0.001) {
        const h = Math.min(0.2, end - yy);
        part(arm, boxG(0.1, h, 0.1), i % 2 ? M.white : M.red, [0, -(yy + h / 2), 0]);
        yy += h; i++;
      }
    }
    part(arm, boxG(0.15, 0.1, 0.15), M.steel, [0, -0.14, 0]);
    part(arm, boxG(0.16, 0.12, 0.16), M.dark, [0, -(ARM_END - 0.06), 0]);

    // foot: hinge pin, neck, flat pad, four ground claws
    const foot = new THREE.Group();
    foot.position.y = -ARM_END;
    arm.add(foot);
    part(foot, new THREE.CylinderGeometry(0.05, 0.05, 0.2, 10), M.steel, [0, 0, 0], hingeRot);
    part(foot, boxG(0.1, 0.09, 0.1), M.dark, [0, -0.06, 0]);
    part(foot, new THREE.CylinderGeometry(0.26, 0.26, 0.05, 24), M.dark, [0, -0.125, 0]);
    part(foot, new THREE.CylinderGeometry(0.2, 0.2, 0.012, 24), M.red, [0, -0.099, 0]);
    const claws = [];
    for (let k = 0; k < 4; k++) {
      const a = k * PI / 2;
      const cg = new THREE.Group();
      cg.position.set(Math.cos(a) * 0.26, -0.125, Math.sin(a) * 0.26);
      cg.rotation.set(0, -a, 0);
      part(cg, boxG(0.1, 0.03, 0.12), M.steel, [0.05, 0, 0]);
      part(cg, boxG(0.03, 0.045, 0.12), M.dark, [0.095, 0, 0]);
      foot.add(cg);
      claws.push(cg);
    }

    const start = legIndex++ * 0.04;
    arm.userData.apply = (p) => {
      const t = clamp01((p - start) / 0.84);
      const drop = THREE.MathUtils.smoothstep(clamp01(t / 0.65), 0, 1);          // 180 deg fall from upright to hanging
      const grip = THREE.MathUtils.smoothstep(clamp01((t - 0.58) / 0.42), 0, 1); // claws bite
      if (fallZ) arm.rotation.z = stowRot * (1 - drop); else arm.rotation.x = stowRot * (1 - drop);
      for (const c of claws) c.rotation.z = -(PI / 2) * grip;
    };
    arm.userData.apply(0);
    arms.push(arm);
  };
  for (const s of [-1, 1]) for (const z of MIV_ARM_ZS) makeArm(s, z);

  K.flush();

  // ---------- wheels (stay on the vehicle group) ----------
  for (const z of MIV_AXLES) for (const s of [-1, 1]) {
    mivAddWheel(group, M, s * MIV_WHEEL_X, MIV_WHEEL_R, z, MIV_WHEEL_R, MIV_WHEEL_W);
  }

  bodyGroup.userData.aivDeploymentArms = arms;
  return bodyGroup;
}

function deployAIVArms(arms, progress) {
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  for (const arm of arms) arm.userData.apply(p);
}

export { buildMIV, deployAIVArms };
