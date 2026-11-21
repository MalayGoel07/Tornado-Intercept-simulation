// =====================================================================================
//  DOW-6 (Doppler On Wheels) - detailed heavy radar truck
//
//  6x6 conventional-cab chassis with tandem rear axles, raked glasshouse + lit interior,
//  heavy bull-bar / winch bumper, louvred hood, fenders with arch flares, fuel / battery
//  boxes, exhaust stacks, roof strobe bar, weather mast, rear electronics cabinet and a fully
//  detailed rotating Doppler dish (slew ring, yoke, trunnion, back truss, feed horn).
//  Own batcher / own wheels / own materials: no dependency on main.js internals.
//
//  Public contract (identical to the old buildHeavyDutyChaser):
//    - front of the vehicle is -z, group is scaled 0.8
//    - a group named "radarDishGroup" exists (main.js spins it while deployed)
//    - wheels use the same userData contract as main.js addWheel
//      (isVehicleWheel / spin / spinRadius / isFront / suspensionBaseY / suspensionRadius)
//    - stabilizer legs are NOT built here (main.js createChaserStabilizers adds them,
//      hard-points are kept clear at x = +-1.55 / z = -3.5 and x = +-1.8 / z = 1.05)
//
//  Light hooks understood by the main.js animate() loop:
//    userData.vehicleLampLens      -> headlights follow the lights toggle
//    userData.emergencyBeacon      -> strobes pulse red / amber
// =====================================================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;
export const DOW6_DIMS = Object.freeze({
  tireR: 0.72, frontAxleZ: -2.4, rearAxles: [2.45, 3.85], deckTop: 1.77, radarZ: 3.05, groupScale: 1
});
const { tireR: TIRE_R, frontAxleZ: FRONT_AXLE_Z, rearAxles: REAR_AXLES, deckTop: DECK_TOP, radarZ: RADAR_Z } = DOW6_DIMS;

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const _E = new THREE.Euler(), _Q = new THREE.Quaternion(), _ONE = new THREE.Vector3(1, 1, 1), _UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- batching kit
function mat4(p, r) {
  _E.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0);
  _Q.setFromEuler(_E);
  return new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), _Q, _ONE);
}
function extrudeProfile(shape, width, bevel = 0.05) {
  const depth = Math.max(width - bevel * 2, 0.01);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, steps: 1, curveSegments: 12, bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2
  });
  geo.rotateY(-PI / 2);          // shape (x,y) -> world (z,y), extrusion -> world x
  geo.translate(depth / 2, 0, 0);
  return toCreasedNormals(geo, 0.7);
}
function dwKit(parent) {
  const buckets = new Map();
  const K = {};
  const push = (mat, g) => { if (!buckets.has(mat)) buckets.set(mat, []); buckets.get(mat).push(g); };
  const clean = (g) => { for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n); return g; };
  K.geo = (geo, mat, p = [0, 0, 0], r = null) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(mat4(p, r));
    push(mat, clean(g));
  };
  K.box = (w, h, d, mat, p, r) => K.geo(new THREE.BoxGeometry(w, h, d), mat, p, r);
  K.rbox = (w, h, d, mat, p, r, rad = 0.03) =>
    K.geo(new RoundedBoxGeometry(w, h, d, 2, Math.max(0.004, Math.min(rad, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002))), mat, p, r);
  K.cyl = (rt, rb, h, seg, mat, p, r) => K.geo(new THREE.CylinderGeometry(rt, rb, h, seg), mat, p, r);
  K.sph = (rad, mat, p) => K.geo(new THREE.SphereGeometry(rad, 12, 8), mat, p);
  K.prof = (shape, width, bevel, mat, p = [0, 0, 0], r = null) => K.geo(extrudeProfile(shape, width, bevel), mat, p, r);
  K.bar = (a, b, rad, mat, seg = 6) => {
    const d = b.clone().sub(a), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_UP, d.normalize());
    const g = new THREE.CylinderGeometry(rad, rad, len, seg).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, _ONE));
    push(mat, g);
  };
  K.bolt = (p, dir, mat) => {
    const q = new THREE.Quaternion().setFromUnitVectors(_UP, dir.clone().normalize());
    const g = new THREE.CylinderGeometry(0.02, 0.02, 0.025, 6).toNonIndexed();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, _ONE));
    push(mat, g);
  };
  // thick plate lying on a surface (corners a,b,c,d), raised along the normal facing `hint`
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

// ---------------------------------------------------------------- canvas textures (shared, cached)
const _texCache = new Map();
function cTex(key, w, h, draw, repeat = false) {
  if (_texCache.has(key)) return _texCache.get(key);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  _texCache.set(key, t);
  return t;
}
const grainTex = () => cTex('grain', 128, 128, (g, w, h) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) { const v = 90 + Math.random() * 90 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
}, true);
const paintTex = () => cTex('paint', 256, 256, (g, w, h) => {
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.07})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
  for (let i = 0; i < 22; i++) { g.fillStyle = `rgba(30,30,30,${0.04 + Math.random() * 0.09})`; g.fillRect(Math.random() * w, Math.random() * h * 0.6, 1 + Math.random() * 2, 40 + Math.random() * 140); }   // rain streaks
  for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 28, 1); }                                   // scratches
  for (let i = 0; i < 10; i++) { g.fillStyle = `rgba(90,60,35,${0.05 + Math.random() * 0.08})`; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 3 + Math.random() * 12, 2 + Math.random() * 7, 0, 0, PI * 2); g.fill(); }  // mud / rust
}, true);
const hazardTex = () => cTex('hazard', 128, 128, (g, w, h) => {
  g.fillStyle = '#e0b62d'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#14161a';
  for (let i = -h; i < w + h; i += 48) { g.beginPath(); g.moveTo(i, h); g.lineTo(i + 24, h); g.lineTo(i + 24 + h, 0); g.lineTo(i + h, 0); g.closePath(); g.fill(); }
  for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 6, 1 + Math.random() * 2); }
}, true);
const chevronTex = () => cTex('chevron', 128, 128, (g, w, h) => {
  g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#c8202a';
  for (let i = -h; i < w + h; i += 48) { g.beginPath(); g.moveTo(i, h); g.lineTo(i + 24, h); g.lineTo(i + 24 + h, 0); g.lineTo(i + h, 0); g.closePath(); g.fill(); }
}, true);
const scopeTex = (variant) => cTex('scope' + variant, 256, 160, (g, w, h) => {
  g.fillStyle = '#04120c'; g.fillRect(0, 0, w, h);
  const cx = variant ? w * 0.5 : w * 0.28, cy = h * 0.52;
  g.strokeStyle = 'rgba(70,255,150,0.45)'; g.lineWidth = 1;
  for (let r = 18; r < 80; r += 18) { g.beginPath(); g.arc(cx, cy, r, 0, PI * 2); g.stroke(); }
  g.beginPath(); g.moveTo(cx - 80, cy); g.lineTo(cx + 80, cy); g.moveTo(cx, cy - 80); g.lineTo(cx, cy + 80); g.stroke();
  const blobs = [['#ff3030', 7], ['#ffd23a', 14], ['#2fe36a', 22]];
  for (let n = 0; n < 7; n++) {
    const bx = cx + (Math.random() - 0.5) * 120, by = cy + (Math.random() - 0.5) * 90;
    for (const [col, rad] of blobs) { g.fillStyle = col; g.globalAlpha = 0.55; g.beginPath(); g.arc(bx, by, rad * (0.5 + Math.random() * 0.7), 0, PI * 2); g.fill(); }
  }
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(80,255,160,0.9)'; g.font = '12px monospace';
  g.fillText('DOW6 VEL  +62  -48 m/s', 8, 14); g.fillText('REF 0.5 deg  RNG 40km', 8, h - 8);
  if (!variant) {
    g.fillStyle = 'rgba(80,255,160,0.15)'; g.fillRect(w * 0.62, 0, w * 0.38, h);
    for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(80,255,160,0.9)'; g.fillRect(w * 0.66, 20 + i * 13, 8 + Math.random() * 60, 4); }
  }
});
function decalMaterial(key, l1, l2 = '', bg = '#0b1830', fg = '#ffffff', accent = '#ffb52e', emblem = false) {
  const tex = cTex('decal' + key, 512, 128, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 12, 1); }
    g.strokeStyle = accent; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
    let tx = w / 2;
    if (emblem) {   // tornado funnel icon
      g.fillStyle = accent;
      for (let i = 0; i < 6; i++) { const ww = 52 - i * 8, y = 24 + i * 14; g.beginPath(); g.ellipse(64 + (i % 2) * 3, y, ww / 2, 5, 0, 0, PI * 2); g.fill(); }
      tx = w / 2 + 36;
    }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${l2 ? 58 : 76}px Arial, sans-serif`;
    g.fillText(l1, tx, l2 ? h * 0.38 : h / 2);
    if (l2) { g.fillStyle = accent; g.font = '700 27px Arial, sans-serif'; g.fillText(l2, tx, h * 0.78); }
  });
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.2 });
}

// ---------------------------------------------------------------- materials (fresh per vehicle instance)
function dowMaterials(paintColor) {
  const grain = grainTex();
  const phys = (color, metal, rough, map, coat = 0.3) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: coat, clearcoatRoughness: 0.45 });
    if (map) m.map = map;
    m.bumpMap = grain; m.bumpScale = 0.3;
    return m;
  };
  const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
  const hz = hazardTex(); hz.repeat.set(3, 1);
  const cv = chevronTex(); cv.repeat.set(4, 1);
  const head = new THREE.MeshStandardMaterial({ color: 0xfff2c9, emissive: 0xffe9a0, emissiveIntensity: 1.6 });
  head.userData.vehicleLampLens = true; head.userData.vehicleLampBaseIntensity = 1.6;
  const strobe = (color, em, kind) => {
    const m = new THREE.MeshStandardMaterial({ color, emissive: em, emissiveIntensity: 3 });
    m.userData.emergencyBeacon = true; m.userData.beaconBaseIntensity = 3; m.userData.beaconColor = kind;
    return m;
  };
  const screen = (v) => { const t = scopeTex(v); return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.4 }); };
  return {
    paint: phys(paintColor, 0.42, 0.34, paintTex()),
    white: phys(0xf1f3f4, 0.25, 0.4, null, 0.25),
    dishBlue: std(0x1a6cff, 0.35, 0.38, { side: THREE.DoubleSide }),
    dishWhite: std(0xdfe3e5, 0.3, 0.4, { side: THREE.DoubleSide }),
    dark: std(0x1c2024, 0.7, 0.42),
    plate: std(0x0d0f11, 0.55, 0.42),
    fender: std(0x15181b, 0.5, 0.5, { side: THREE.DoubleSide }),
    steel: std(0x9aa1a6, 0.85, 0.32),
    darkSteel: std(0x3a4045, 0.8, 0.4),
    alum: std(0xb4babe, 0.75, 0.42),
    chrome: std(0xd0d5d9, 0.95, 0.16),
    rubber: std(0x060708, 0, 0.95),
    yellow: std(0xe0b62d, 0.2, 0.5),
    red: std(0xa8231f, 0.3, 0.5),
    interior: std(0x16191c, 0, 0.85),
    seat: std(0x353b40, 0, 0.9),
    strap: std(0xd9541e, 0, 0.85),
    glass: new THREE.MeshStandardMaterial({ color: 0x18384b, metalness: 0.12, roughness: 0.1, transparent: true, opacity: 0.74 }),
    head,
    drl: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdff4ff, emissiveIntensity: 1.4 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xffb52e, emissive: 0xff6a00, emissiveIntensity: 1.2 }),
    tail: Object.assign(new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.4 }), { userData: { vehicleTailLight: true, vehicleTailBaseIntensity: 1.4 } }),
    strobeRed: strobe(0xff2a2a, 0xff0000, 'red'),
    strobeAmber: strobe(0xffb52e, 0xff6a00, 'amber'),
    lamp: new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2020, emissiveIntensity: 1.6 }),
    hazard: new THREE.MeshStandardMaterial({ map: hz, roughness: 0.55, metalness: 0.15 }),
    chevron: new THREE.MeshStandardMaterial({ map: cv, roughness: 0.5, metalness: 0.1 }),
    scopeA: screen(0), scopeB: screen(1),
    decalLogo: decalMaterial('logo', 'DOW-6', 'DOPPLER ON WHEELS', '#0b1830', '#ffffff', '#ffb52e', true),
    decalWide: decalMaterial('wide', 'MOBILE DOPPLER RADAR', 'SEVERE WEATHER RESEARCH', '#0b1830', '#ffffff', '#4dd0ff'),
    decalWarn: decalMaterial('warn', 'CAUTION', 'MICROWAVE RADIATION', '#e0b62d', '#101214', '#101214'),
    badge: decalMaterial('badge', 'DOW6', '', '#0b0d10', '#ffffff', '#4dd0ff'),
    tire: std(0x0b0c0d, 0, 0.95),
    tread: std(0x1a1c1e, 0, 1),
    rim: std(0x9aa1a6, 0.9, 0.3, { side: THREE.DoubleSide }),
    disc: std(0x555b60, 0.9, 0.4)
  };
}

// ---------------------------------------------------------------- wheels
const _wheelGeo = new Map();
function wheelGeometries(r, w) {
  const key = r.toFixed(3) + '_' + w.toFixed(3);
  let d = _wheelGeo.get(key);
  if (d) return d;
  const prof = [[0.58, -0.45], [0.7, -0.5], [0.9, -0.48], [0.985, -0.38], [1, -0.2], [1, 0.2], [0.985, 0.38], [0.9, 0.48], [0.7, 0.5], [0.58, 0.45]]
    .map(([a, b]) => new THREE.Vector2(r * a, w * b));
  const tire = new THREE.LatheGeometry(prof, 40);
  tire.rotateZ(PI / 2);
  const lugs = [], N = 26;
  for (let i = 0; i < N; i++) {                                  // chunky off-road lugs + shoulder blocks
    const g = new THREE.BoxGeometry(w * 0.86, r * 0.08, r * 0.16);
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
    for (let k = 0; k < 12; k++) {                               // beadlock bolts
      const a = k / 12 * PI * 2;
      const b = new THREE.CylinderGeometry(r * 0.022, r * 0.022, r * 0.03, 6);
      b.rotateZ(PI / 2);
      b.translate(sx * (w * 0.37 + r * 0.03), Math.cos(a) * r * 0.585, Math.sin(a) * r * 0.585);
      parts.push(b);
    }
    for (let k = 0; k < 10; k++) {                               // hub lug nuts
      const a = k / 10 * PI * 2;
      const b = new THREE.CylinderGeometry(r * 0.03, r * 0.03, r * 0.05, 6);
      b.rotateZ(PI / 2);
      b.translate(sx * w * 0.42, Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
      parts.push(b);
    }
    for (let k = 0; k < 10; k++) {                               // spokes
      const sp = new THREE.BoxGeometry(w * 0.08, r * 0.44, r * 0.07);
      sp.translate(0, r * 0.38, 0);
      sp.rotateX(k / 10 * PI * 2);
      sp.translate(sx * w * 0.2, 0, 0);
      parts.push(sp);
    }
  }
  const hub = new THREE.CylinderGeometry(r * 0.17, r * 0.17, w * 0.8, 16);
  hub.rotateZ(PI / 2);
  parts.push(hub);
  const rim = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  const disc = new THREE.CylinderGeometry(r * 0.5, r * 0.5, w * 0.08, 32);
  disc.rotateZ(PI / 2);
  d = { tire, tread, rim, disc };
  _wheelGeo.set(key, d);
  return d;
}
function addDowWheel(group, M, x, y, z, r, w, scale) {
  const steer = new THREE.Group();
  steer.position.set(x, y, z);
  const spin = new THREE.Group();
  steer.add(spin);
  const g = wheelGeometries(r, w);
  for (const [geo, mat] of [[g.tire, M.tire], [g.tread, M.tread], [g.rim, M.rim], [g.disc, M.disc]]) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    spin.add(m);
  }
  Object.assign(steer.userData, { suspensionBaseY: y, suspensionRadius: r, spin, spinRadius: r * scale, isFront: z < 0, isVehicleWheel: true });
  group.add(steer);
  return steer;
}

// ---------------------------------------------------------------- main builder
/**
 * @param {THREE.Group} group   vehicle style group (will be scaled 0.8)
 * @param {object} opts
 *   ground            road surface y inside the group (main.js ROAD_SURFACE_Y)
 *   paintColor        body colour (VEHICLE_TIERS[DOW6].color)
 *   addRotatingBeacon main.js beacon builder (parent,x,y,z,phase)
 * @returns {THREE.Group} the radar group ("radarDishGroup")
 */
export function buildDow6(group, opts = {}) {
  const ground = typeof opts.ground === 'number' ? opts.ground : 0.08;
  const paintColor = opts.paintColor ?? 0x3377cc;
  const addBeacon = typeof opts.addRotatingBeacon === 'function' ? opts.addRotatingBeacon : () => {};
  const M = dowMaterials(paintColor);
  const WY = ground + TIRE_R;                       // wheel centre height
  group.scale.set(DOW6_DIMS.groupScale, DOW6_DIMS.groupScale, DOW6_DIMS.groupScale);

  const root = new THREE.Group();
  root.name = 'dow6Body';
  group.add(root);
  const K = dwKit(root);
  const mesh = (parent, geo, mat, pos, rot) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  // flat decal on a surface with outward normal n (text upright)
  const decalOn = (mat, w, h, pos, n) => {
    const nn = n.clone().normalize();
    const x = new THREE.Vector3().crossVectors(_UP, nn).normalize();
    const y = new THREE.Vector3().crossVectors(nn, x);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.copy(pos).addScaledVector(nn, 0.012);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, nn));
    root.add(m);
    return m;
  };
  const SIDES = [-1, 1];

  // ================= chassis / underbody =================
  for (const s of SIDES) {
    K.box(0.07, 0.5, 8.5, M.dark, [s * 0.56, 1.2, 0.7]);                       // C-channel web
    K.box(0.22, 0.07, 8.5, M.dark, [s * 0.66, 1.46, 0.7]);                      // flanges
    K.box(0.22, 0.07, 8.5, M.dark, [s * 0.66, 0.95, 0.7]);
  }
  for (const z of [-3.2, -1.8, -0.4, 1.0, 2.2, 3.2, 4.5]) K.box(1.05, 0.14, 0.16, M.darkSteel, [0, 1.2, z]);
  for (const z of [FRONT_AXLE_Z, ...REAR_AXLES]) {
    K.cyl(0.1, 0.1, 2.3, 10, M.darkSteel, [0, WY, z], [0, 0, PI / 2]);
    if (z > 0) K.sph(0.27, M.darkSteel, [0, WY, z]);                            // differentials
  }
  for (const s of SIDES) {
    K.box(0.1, 0.06, 1.3, M.steel, [s * 0.82, WY + 0.2, FRONT_AXLE_Z]);         // front leaf packs
    K.cyl(0.045, 0.045, 0.55, 8, M.alum, [s * 0.9, WY + 0.3, FRONT_AXLE_Z + 0.25]);
    K.box(0.16, 0.16, 1.7, M.darkSteel, [s * 0.62, WY + 0.1, 3.15]);            // walking beams
    for (const z of REAR_AXLES) K.cyl(0.19, 0.22, 0.32, 12, M.darkSteel, [s * 0.62, WY + 0.4, z]);   // air springs
    K.bar(V3(s * 0.4, WY + 0.15, 2.45), V3(s * 0.62, 1.3, 1.6), 0.03, M.steel);                       // torque rods
    K.bar(V3(s * 0.4, WY + 0.15, 3.85), V3(s * 0.62, 1.3, 4.5), 0.03, M.steel);
  }
  K.cyl(0.06, 0.06, 3.2, 8, M.darkSteel, [0, WY + 0.05, 0.4], [PI / 2, 0, 0]);   // drive shafts
  K.cyl(0.06, 0.06, 1.6, 8, M.darkSteel, [0, WY + 0.05, -1.1], [PI / 2, 0, 0]);
  K.box(0.7, 0.55, 1.2, M.darkSteel, [0, 1.15, -0.55]);                          // gearbox
  K.rbox(1.5, 0.06, 2.0, M.plate, [0, 0.82, -3.0], null, 0.01);                  // belly skid
  // fuel tank (right) with straps + caps, battery / DEF boxes (left)
  K.cyl(0.34, 0.34, 1.5, 18, M.alum, [1.25, 0.95, -0.3], [PI / 2, 0, 0]);
  for (const z of [-0.8, -0.3, 0.2]) K.geo(new THREE.TorusGeometry(0.35, 0.022, 6, 20), M.darkSteel, [1.25, 0.95, z]);
  for (const z of [-1.06, 0.46]) K.cyl(0.3, 0.3, 0.05, 14, M.chrome, [1.25, 0.95, z], [PI / 2, 0, 0]);
  K.cyl(0.07, 0.07, 0.1, 10, M.chrome, [1.25, 1.3, -0.65]);
  K.rbox(0.5, 0.55, 1.25, M.plate, [-1.25, 1.0, -0.3], null, 0.05);
  K.rbox(0.4, 0.05, 1.0, M.darkSteel, [-1.25, 1.3, -0.3], null, 0.02);
  K.cyl(0.2, 0.2, 0.5, 14, M.red, [-1.2, 0.95, 0.75], [PI / 2, 0, 0]);
  // steps (two doors)
  for (const s of SIDES) for (const z of [-1.0, 0.25]) {
    K.box(0.48, 0.05, 0.5, M.plate, [s * 1.62, 1.04, z]);
    for (let i = 0; i < 4; i++) K.box(0.46, 0.012, 0.03, M.steel, [s * 1.62, 1.07, z - 0.18 + i * 0.12]);
    K.bar(V3(s * 1.42, 1.04, z - 0.2), V3(s * 1.42, 1.04, z + 0.2), 0.02, M.darkSteel);
  }

  // ================= hood, fenders, grille =================
  const hoodY = (z) => 2.22 + (z + 2.98) * (0.18 / 1.26);
  const hood = new THREE.Shape();
  hood.moveTo(-3.28, 1.3); hood.lineTo(-3.28, 1.98);
  hood.quadraticCurveTo(-3.26, 2.2, -2.98, 2.22);
  hood.lineTo(-1.72, 2.4); hood.lineTo(-1.72, 1.3);
  hood.closePath();
  K.prof(hood, 2.1, 0.07, M.paint);
  K.rbox(1.0, 0.1, 1.25, M.paint, [0, hoodY(-2.35) + 0.04, -2.35], [-0.142, 0, 0], 0.04);   // power dome
  for (let i = 0; i < 6; i++) K.box(0.74, 0.02, 0.06, M.plate, [0, hoodY(-2.7 + i * 0.17) + 0.11, -2.7 + i * 0.17], [-0.142, 0, 0]);
  for (const s of SIDES) {
    for (let i = 0; i < 5; i++) K.box(0.02, 0.15, 0.06, M.plate, [s * 1.055, 1.98, -2.9 + i * 0.16]);   // hood-side louvres
    K.bar(V3(s * 0.52, hoodY(-3.0) + 0.02, -3.0), V3(s * 0.52, hoodY(-1.78) + 0.02, -1.78), 0.015, M.dark);   // hood crease
    K.rbox(0.1, 0.05, 0.14, M.chrome, [s * 0.9, hoodY(-3.2) + 0.0, -3.2], null, 0.015);                      // latches
    K.rbox(0.2, 0.05, 0.12, M.chrome, [s * 0.9, 2.36, -1.78], null, 0.015);                                  // hinges
  }
  const ARCH_R = 0.86, archDy = 1.1 - WY;
  const archDz = Math.sqrt(ARCH_R * ARCH_R - archDy * archDy);
  const archLeft = Math.atan2(archDy, -archDz), archRight = Math.atan2(archDy, archDz);
  const fender = new THREE.Shape();
  fender.moveTo(-3.3, 1.1);
  fender.lineTo(FRONT_AXLE_Z - archDz, 1.1);
  fender.absarc(FRONT_AXLE_Z, WY, ARCH_R, archLeft, archRight, true);
  fender.lineTo(-1.4, 1.1); fender.lineTo(-1.4, 2.15); fender.lineTo(-3.0, 2.05);
  fender.quadraticCurveTo(-3.3, 2.0, -3.3, 1.75);
  fender.closePath();
  const fenderGeo = extrudeProfile(fender, 0.5, 0.05);
  for (const s of SIDES) {
    K.geo(fenderGeo, M.paint, [s * 1.27, 0, 0]);
    const flare = new THREE.TorusGeometry(ARCH_R + 0.01, 0.04, 5, 18, archLeft - archRight);
    flare.rotateZ(archRight); flare.rotateY(-PI / 2);
    K.geo(flare, M.plate, [s * 1.5, WY, FRONT_AXLE_Z]);
    K.box(0.34, 0.012, 0.22, M.plate, [s * 1.27, 2.13, -1.85]);
    for (let i = 0; i < 4; i++) K.box(0.3, 0.012, 0.03, M.dark, [s * 1.27, 2.14, -2.35 + i * 0.1]);          // fender vent slats
    K.box(0.05, 0.05, 1.1, M.chrome, [s * 1.54, 1.55, -2.4]);                                                // fender trim
    K.rbox(0.18, 0.06, 0.12, M.amber, [s * 1.4, 2.08, -3.15], null, 0.02);                                   // side markers
    K.box(0.36, 0.4, 0.03, M.rubber, [s * 1.38, 0.62, FRONT_AXLE_Z + 0.9]);                                  // front mud flaps
  }
  // nose / grille
  K.rbox(1.5, 0.9, 0.14, M.white, [0, 1.75, -3.3], null, 0.06);
  K.box(1.22, 0.7, 0.05, M.plate, [0, 1.75, -3.37]);
  K.box(1.1, 0.6, 0.03, M.darkSteel, [0, 1.75, -3.34]);                                                       // radiator core behind
  for (let i = 0; i < 7; i++) K.box(0.05, 0.66, 0.04, M.chrome, [-0.54 + i * 0.18, 1.75, -3.395]);
  K.rbox(1.2, 0.05, 0.05, M.chrome, [0, 2.1, -3.4], null, 0.012);
  K.rbox(1.2, 0.05, 0.05, M.chrome, [0, 1.4, -3.4], null, 0.012);
  for (const s of SIDES) {
    K.rbox(0.62, 0.42, 0.14, M.white, [s * 1.1, 1.55, -3.3], null, 0.05);                                     // headlamp pods
    K.cyl(0.14, 0.14, 0.04, 16, M.plate, [s * 0.98, 1.55, -3.37], [PI / 2, 0, 0]);
    K.cyl(0.115, 0.115, 0.05, 16, M.head, [s * 0.98, 1.55, -3.395], [PI / 2, 0, 0]);
    K.cyl(0.07, 0.07, 0.05, 12, M.amber, [s * 1.27, 1.55, -3.385], [PI / 2, 0, 0]);
    K.rbox(0.4, 0.04, 0.04, M.drl, [s * 1.1, 1.75, -3.375], null, 0.012);                                     // DRL strip
  }
  mesh(root, new THREE.PlaneGeometry(0.5, 0.12), M.badge, [0, 2.02, -3.43], [0, PI, 0]);

  // bumper, winch, bull bar, tow hooks, aux lamps
  K.rbox(2.6, 0.38, 0.46, M.plate, [0, 1.1, -3.5], null, 0.07);
  for (const s of SIDES) K.rbox(0.36, 0.38, 0.4, M.plate, [s * 1.4, 1.1, -3.35], [0, s * 0.5, 0], 0.06);       // angled end caps
  K.box(1.4, 0.05, 0.36, M.darkSteel, [0, 1.31, -3.5]);
  for (let i = 0; i < 7; i++) K.box(0.14, 0.012, 0.3, M.steel, [-0.54 + i * 0.18, 1.34, -3.5]);               // tread plate
  K.rbox(1.0, 0.22, 0.1, M.chevron, [0, 0.88, -3.74], null, 0.02);                                            // reflective chevron under bumper
  K.cyl(0.11, 0.11, 0.7, 14, M.darkSteel, [0, 1.1, -3.75], [0, 0, PI / 2]);                                   // winch drum
  K.cyl(0.13, 0.13, 0.05, 14, M.chrome, [-0.38, 1.1, -3.75], [0, 0, PI / 2]);
  K.cyl(0.13, 0.13, 0.05, 14, M.chrome, [0.38, 1.1, -3.75], [0, 0, PI / 2]);
  K.rbox(0.34, 0.05, 0.1, M.alum, [0, 0.98, -3.8], null, 0.015);                                              // fairlead
  for (const s of SIDES) {
    K.box(0.08, 0.14, 0.22, M.red, [s * 0.9, 0.88, -3.66]);
    K.cyl(0.04, 0.04, 0.72, 10, M.alum, [s * 0.62, 1.55, -3.74]);                                             // bull-bar uprights
    K.sph(0.06, M.alum, [s * 0.62, 1.93, -3.74]);
    K.bar(V3(s * 0.62, 1.85, -3.74), V3(s * 0.62, 1.55, -3.52), 0.035, M.alum);
    K.cyl(0.12, 0.12, 0.1, 14, M.plate, [s * 0.3, 1.86, -3.8], [PI / 2, 0, 0]);                               // driving lamps
    K.cyl(0.095, 0.095, 0.04, 14, M.head, [s * 0.3, 1.86, -3.86], [PI / 2, 0, 0]);
    K.cyl(0.07, 0.07, 0.04, 12, M.head, [s * 0.92, 1.12, -3.74], [PI / 2, 0, 0]);                              // fog lamps
  }
  K.cyl(0.045, 0.045, 1.3, 10, M.alum, [0, 1.86, -3.74], [0, 0, PI / 2]);
  K.cyl(0.03, 0.03, 1.24, 8, M.alum, [0, 1.5, -3.74], [0, 0, PI / 2]);
  K.rbox(0.36, 0.14, 0.02, M.white, [0, 0.98, -3.745], null, 0.01);                                           // plate

  // ================= cab =================
  K.rbox(2.84, 1.15, 2.7, M.paint, [0, 1.825, -0.4], null, 0.09);
  K.rbox(2.9, 0.2, 2.4, M.plate, [0, 1.32, -0.45], null, 0.05);                                               // rocker panel
  const gh = new THREE.Shape();
  gh.moveTo(-1.72, 2.38); gh.lineTo(-1.36, 3.3); gh.lineTo(0.93, 3.3); gh.lineTo(0.93, 2.38); gh.closePath();
  K.prof(gh, 2.7, 0.03, M.glass);
  K.rbox(2.84, 0.14, 2.5, M.paint, [0, 3.36, -0.25], null, 0.07);                                             // roof cap
  K.rbox(2.76, 0.1, 0.4, M.paint, [0, 3.27, -1.6], [-0.12, 0, 0], 0.05);                                      // sun visor
  K.rbox(2.6, 0.14, 0.9, M.white, [0, 3.5, 0.15], [0.08, 0, 0], 0.06);                                        // roof wind deflector
  for (const s of SIDES) {
    K.box(0.12, 0.98, 0.13, M.paint, [s * 1.37, 2.85, -1.54], [0.38, 0, 0]);                                  // A pillar
    K.box(0.12, 0.92, 0.16, M.paint, [s * 1.37, 2.85, -0.35]);                                                // B pillar
    K.box(0.12, 0.92, 0.2, M.paint, [s * 1.37, 2.85, 0.85]);                                                  // C pillar
    for (const z of [-1.62, -0.35, 0.85]) K.box(0.02, 1.0, 0.02, M.plate, [s * 1.43, 1.82, z]);               // door cuts
    for (const z of [-1.0, 0.25]) { K.box(0.02, 0.02, 1.15, M.plate, [s * 1.43, 1.3, z]); K.bar(V3(s * 1.43, 1.35, z - 0.55), V3(s * 1.43, 2.4, z - 0.55), 0.012, M.plate); }
    for (const z of [-0.55, 0.55]) K.rbox(0.05, 0.06, 0.26, M.chrome, [s * 1.44, 2.18, z], null, 0.015);      // handles
    for (const z of [-1.5, 0.75]) K.bar(V3(s * 1.46, 1.35, z), V3(s * 1.46, 2.25, z), 0.022, M.chrome);        // grab handles
    // window frames + belt trim
    K.box(0.04, 0.05, 2.1, M.plate, [s * 1.43, 2.43, -0.35]);
    K.box(0.04, 0.05, 2.1, M.plate, [s * 1.43, 3.2, -0.2]);
    // wing mirrors
    K.bar(V3(s * 1.42, 2.55, -1.62), V3(s * 1.8, 2.6, -1.72), 0.03, M.plate);
    K.bar(V3(s * 1.42, 3.02, -1.55), V3(s * 1.8, 2.98, -1.72), 0.03, M.plate);
    K.rbox(0.1, 0.74, 0.42, M.plate, [s * 1.86, 2.8, -1.72], null, 0.04);
    K.box(0.02, 0.6, 0.34, M.chrome, [s * 1.8, 2.8, -1.5]);
    K.box(0.02, 0.18, 0.18, M.chrome, [s * 1.82, 3.22, -1.9]);                                                // convex mirror
    // cab marker lamps + exhaust stacks
    K.rbox(0.2, 0.06, 0.05, M.amber, [s * 1.1, 3.43, -1.5], null, 0.015);
    K.bar(V3(s * 1.45, 1.2, 1.2), V3(s * 1.45, 4.1, 1.2), 0.075, M.darkSteel, 10);
    K.cyl(0.095, 0.075, 0.3, 10, M.chrome, [s * 1.45, 4.2, 1.2]);
    K.geo(new THREE.CylinderGeometry(0.11, 0.11, 1.2, 10, 1, true, -0.9, 1.8), M.alum, [s * 1.45 + s * 0.02, 2.1, 1.2]);   // heat shield
    for (const y of [1.6, 2.4, 3.2]) K.cyl(0.095, 0.095, 0.05, 10, M.plate, [s * 1.45, y, 1.2]);
    K.bar(V3(s * 1.45, 1.3, 1.2), V3(s * 1.05, 1.2, 1.6), 0.05, M.darkSteel);                                 // exhaust crossover
    // hazard stripe on the cab step edge
    mesh(root, new THREE.BoxGeometry(0.5, 0.012, 0.06), M.hazard, [s * 1.62, 1.07, -1.22]);
    // wipers
    for (const x of s > 0 ? [0.55] : [-0.2]) {
      const z0 = -1.76, z1 = -1.56;
      K.bar(V3(x + 0.1, 2.44, z0), V3(x - s * 0.7, 2.98, z1), 0.012, M.plate);
      K.bar(V3(x + 0.1, 2.44, z0 - 0.01), V3(x + 0.1, 2.4, z0 - 0.04), 0.03, M.chrome);
    }
  }
  K.rbox(2.84, 0.95, 0.07, M.paint, [0, 2.86, 0.99], null, 0.03);                                             // rear cab wall
  K.box(1.3, 0.5, 0.02, M.glass, [0, 2.95, 1.03]);                                                            // back window
  K.box(1.3, 0.05, 0.03, M.plate, [0, 3.22, 1.04]); K.box(1.3, 0.05, 0.03, M.plate, [0, 2.7, 1.04]);
  // interior seen through the glass
  K.rbox(2.5, 0.86, 2.0, M.interior, [0, 2.82, -0.3], null, 0.05);
  K.rbox(2.5, 0.3, 0.5, M.interior, [0, 2.55, -1.35], null, 0.05);                                            // dash
  for (const s of SIDES) K.rbox(0.75, 0.85, 0.5, M.seat, [s * 0.6, 2.75, -0.7], null, 0.1);
  K.rbox(2.2, 0.8, 0.45, M.seat, [0, 2.7, 0.5], null, 0.1);                                                   // rear bench
  K.geo(new THREE.TorusGeometry(0.22, 0.03, 5, 14), M.interior, [-0.6, 2.7, -1.15], [-0.9, 0, 0]);            // steering wheel
  K.rbox(0.3, 0.22, 0.5, M.dark, [0, 2.78, -0.6], null, 0.03);                                                // centre console
  K.rbox(1.0, 0.12, 0.7, M.dark, [0.45, 2.98, -0.15], null, 0.03);                                            // overhead console
  K.flush();
  // glowing displays (separate meshes: they use their own textures)
  mesh(root, new THREE.PlaneGeometry(0.6, 0.38), M.scopeA, [0.55, 2.8, -1.28], [-0.5, 0, 0]);
  mesh(root, new THREE.PlaneGeometry(0.4, 0.26), M.scopeB, [-0.05, 2.74, -1.25], [-0.5, 0, 0]);
  mesh(root, new THREE.PlaneGeometry(0.5, 0.3), M.scopeA, [0.45, 2.95, 0.12], [PI / 2, 0, 0]);
  // cab decals
  for (const s of SIDES) {
    const n = V3(s, 0, 0);
    decalOn(M.decalLogo, 0.95, 0.24, V3(s * 1.435, 1.72, -0.95), n);
    decalOn(M.decalLogo, 0.95, 0.24, V3(s * 1.435, 1.72, 0.3), n);
    mesh(root, new THREE.BoxGeometry(0.01, 0.1, 2.35), M.hazard, [s * 1.435, 1.43, -0.45]);                   // lower hazard stripe
  }

  // ================= roof equipment =================
  const rk = dwKit(root);
  rk.rbox(2.0, 0.1, 0.22, M.plate, [0, 3.47, -1.3], null, 0.02);                                             // strobe bar
  for (let i = 0; i < 8; i++) {
    const x = -0.84 + i * 0.24;
    rk.rbox(0.19, 0.075, 0.05, i % 2 ? M.strobeAmber : M.strobeRed, [x, 3.47, -1.43], null, 0.015);
  }
  for (let i = 0; i < 4; i++) rk.rbox(0.19, 0.075, 0.05, M.drl, [-0.36 + i * 0.24, 3.6, -1.3], null, 0.015);   // roof work lights
  for (const s of SIDES) {
    rk.cyl(0.04, 0.1, 0.5, 10, M.chrome, [s * 0.5, 3.52, -0.95], [PI / 2, 0, 0]);                              // air horns
    rk.cyl(0.07, 0.09, 0.06, 8, M.plate, [s * 0.95, 3.45, -1.05]);                                             // whip antenna bases
    rk.cyl(0.012, 0.016, 2.3, 5, M.plate, [s * 0.95, 4.6, -1.05]);
    rk.rbox(0.18, 0.04, 0.5, M.hazard, [s * 1.4, 3.43, 0.4], null, 0.01);
  }
  rk.cyl(0.14, 0.18, 0.1, 14, M.plate, [0.5, 3.47, 0.3]);                                                     // GPS dome
  rk.sph(0.14, M.white, [0.5, 3.52, 0.3]);
  rk.cyl(0.08, 0.1, 0.1, 12, M.plate, [-0.6, 3.5, 0.3]);                                                      // pan-tilt camera
  rk.rbox(0.16, 0.14, 0.26, M.dark, [-0.6, 3.62, 0.3], null, 0.03);
  rk.cyl(0.04, 0.04, 0.05, 8, M.glass, [-0.6, 3.62, 0.18], [PI / 2, 0, 0]);
  rk.flush();
  addBeacon(root, -0.62, 3.5, -0.35);
  addBeacon(root, 0.62, 3.5, -0.35, PI / 2);

  // ================= rear body =================
  const bk = dwKit(root);
  bk.rbox(2.96, 0.14, 3.64, M.plate, [0, 1.7, 2.8], null, 0.04);                                              // deck
  for (let i = 0; i < 14; i++) bk.box(2.6, 0.012, 0.03, M.steel, [0, 1.775, 1.15 + i * 0.25]);               // tread plate
  for (const s of SIDES) {
    bk.rbox(0.1, 0.18, 3.64, M.white, [s * 1.53, 1.72, 2.8], null, 0.03);                                     // deck edge rails
    bk.rbox(0.08, 0.2, 0.6, M.red, [s * 1.3, 1.45, 4.72], null, 0.03);
    // electronics cabinet louvres, handles, seams
    for (let i = 0; i < 8; i++) bk.box(0.02, 0.05, 0.5, M.plate, [s * 1.16, 2.0 + i * 0.07, 1.6]);
    bk.rbox(0.05, 0.05, 0.22, M.chrome, [s * 1.17, 2.28, 1.95], null, 0.015);
    bk.box(0.02, 0.9, 0.02, M.plate, [s * 1.16, 2.22, 1.6 + 0.5]);
    bk.box(0.02, 0.9, 0.02, M.plate, [s * 1.16, 2.22, 1.6 - 0.5]);
    // under-deck lockers ahead of the tandem
    bk.rbox(0.5, 0.58, 0.7, M.alum, [s * 1.3, 1.32, 1.35], null, 0.05);
    for (let i = 0; i < 4; i++) bk.box(0.02, 0.04, 0.5, M.plate, [s * 1.56, 1.18 + i * 0.1, 1.35]);
    // rear tool boxes on deck
    bk.rbox(0.5, 0.36, 0.9, M.dark, [s * 1.18, 1.95, 4.1], null, 0.04);
    bk.rbox(0.46, 0.04, 0.86, M.steel, [s * 1.18, 2.14, 4.1], null, 0.01);
    // tail lamp clusters
    bk.rbox(0.32, 0.5, 0.16, M.plate, [s * 1.38, 1.4, 4.7], null, 0.04);
    bk.box(0.24, 0.14, 0.03, M.tail, [s * 1.38, 1.55, 4.79]);
    bk.box(0.24, 0.14, 0.03, M.amber, [s * 1.38, 1.4, 4.79]);
    bk.box(0.24, 0.12, 0.03, M.head, [s * 1.38, 1.26, 4.79]);
    // rear mudguards + mud flaps
    bk.box(0.55, 0.75, 0.04, M.rubber, [s * 1.2, 0.7, 4.65]);
    bk.box(0.45, 0.6, 0.04, M.rubber, [s * 1.2, 0.75, 3.18]);
    // work-light masts
    bk.bar(V3(s * 1.4, 1.8, 4.5), V3(s * 1.4, 2.5, 4.5), 0.03, M.alum);
    bk.rbox(0.2, 0.12, 0.12, M.plate, [s * 1.4, 2.55, 4.48], null, 0.02);
    bk.rbox(0.16, 0.08, 0.04, M.drl, [s * 1.4, 2.55, 4.55], null, 0.015);
  }
  // rear wheel arches (open partial shells) over each axle, both sides
  for (const s of SIDES) for (const z of REAR_AXLES) {
    const arch = new THREE.CylinderGeometry(0.82, 0.82, 0.86, 24, 1, true, PI / 2 - 1.25, 2.5);
    arch.rotateZ(PI / 2);
    bk.geo(arch, M.fender, [s * 1.19, WY, z]);
    bk.rbox(0.9, 0.05, 0.12, M.chrome, [s * 1.19, WY + 0.82, z - 0.55], null, 0.01);
  }
  // electronics / generator cabinet
  bk.rbox(2.3, 0.9, 1.0, M.paint, [0, 2.22, 1.6], null, 0.07);
  bk.rbox(1.0, 0.3, 0.8, M.white, [0.45, 2.82, 1.55], null, 0.05);                                            // HVAC condenser
  bk.cyl(0.3, 0.3, 0.03, 20, M.dark, [0.45, 2.98, 1.55]);
  for (let i = 0; i < 4; i++) bk.box(0.6, 0.012, 0.03, M.steel, [0.45, 2.99, 1.4 + i * 0.1]);
  bk.rbox(0.9, 0.22, 0.6, M.plate, [-0.55, 2.78, 1.6], null, 0.04);                                          // cable trunk
  // anemometer mast + vane + radiation shield
  {
    const mx = -0.85, mz = 1.35, my = 2.72;
    bk.cyl(0.05, 0.06, 0.08, 8, M.plate, [mx, my + 0.04, mz]);
    bk.bar(V3(mx, my, mz), V3(mx, my + 1.45, mz), 0.025, M.darkSteel, 8);
    for (let i = 0; i < 3; i++) {
      const a = i * PI * 2 / 3, ex = mx + Math.cos(a) * 0.25, ez = mz + Math.sin(a) * 0.25;
      bk.bar(V3(mx, my + 1.45, mz), V3(ex, my + 1.45, ez), 0.012, M.steel, 5);
      bk.sph(0.05, M.steel, [ex, my + 1.45, ez]);
    }
    bk.box(0.5, 0.02, 0.02, M.steel, [mx, my + 1.0, mz]);
    bk.box(0.015, 0.12, 0.14, M.steel, [mx, my + 1.02, mz + 0.22]);
    for (let i = 0; i < 4; i++) bk.cyl(0.09, 0.09, 0.018, 14, M.white, [mx, my + 0.35 + i * 0.05, mz + 0.0]);
    bk.rbox(0.18, 0.22, 0.18, M.dark, [mx + 0.3, my + 0.15, mz - 0.15], null, 0.03);
  }
  // cable reel on the deck (left, ahead of the dish pedestal)
  bk.cyl(0.38, 0.38, 0.06, 18, M.darkSteel, [-1.0, 2.1, 2.55], [0, 0, PI / 2]);
  bk.cyl(0.38, 0.38, 0.06, 18, M.darkSteel, [-0.7, 2.1, 2.55], [0, 0, PI / 2]);
  bk.cyl(0.26, 0.26, 0.24, 16, M.rubber, [-0.85, 2.1, 2.55], [0, 0, PI / 2]);
  bk.rbox(0.2, 0.34, 0.12, M.plate, [-0.85, 1.9, 2.55], null, 0.02);
  // rear fascia: bumper + chevron panel + plate + ladder + hitch
  bk.rbox(2.96, 0.3, 0.3, M.plate, [0, 1.0, 4.78], null, 0.05);
  bk.rbox(2.9, 0.5, 0.1, M.plate, [0, 1.45, 4.66], null, 0.03);
  bk.box(0.5, 0.2, 0.4, M.darkSteel, [0, 0.82, 5.05]);                                                        // hitch receiver
  bk.rbox(0.4, 0.14, 0.02, M.white, [0, 1.45, 4.725], null, 0.01);                                            // plate
  for (const s of SIDES) {
    bk.bar(V3(s * 0.55, 0.7, 4.95), V3(s * 0.55, 1.78, 4.95), 0.03, M.alum);                                  // ladder rails
    bk.bar(V3(s * 0.55, 0.7, 4.95), V3(s * 0.55, 0.7, 4.8), 0.02, M.alum);
  }
  for (let i = 0; i < 5; i++) bk.bar(V3(-0.55, 0.85 + i * 0.24, 4.95), V3(0.55, 0.85 + i * 0.24, 4.95), 0.02, M.chrome);
  for (let i = 0; i < 4; i++) bk.bolt([-1.2 + i * 0.8, 1.36, 4.725], V3(0, 0, 1), M.steel);
  bk.flush();
  mesh(root, new THREE.BoxGeometry(2.86, 0.22, 0.012), M.chevron, [0, 1.18, 4.72]);
  mesh(root, new THREE.BoxGeometry(2.9, 0.1, 0.012), M.hazard, [0, 1.0, 4.935]);
  decalOn(M.decalWide, 1.5, 0.37, V3(0, 2.3, 2.1), V3(0, 0, 1));                                              // cabinet rear panel
  for (const s of SIDES) {
    decalOn(M.decalWide, 0.9, 0.22, V3(s * 1.165, 2.02, 1.6), V3(s, 0, 0));
    decalOn(M.decalWarn, 0.5, 0.13, V3(s * 1.165, 2.45, 1.6), V3(s, 0, 0));
  }

  // ================= radar assembly =================
  const BASE_Y = DECK_TOP + 0.05;
  const fx = dwKit(root);
  fx.cyl(0.78, 0.82, 0.1, 28, M.plate, [0, BASE_Y, RADAR_Z]);                                                  // deck plate
  fx.cyl(0.66, 0.7, 0.12, 28, M.darkSteel, [0, BASE_Y + 0.1, RADAR_Z]);
  for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2; fx.cyl(0.04, 0.04, 0.08, 6, M.chrome, [Math.cos(a) * 0.74, BASE_Y + 0.07, RADAR_Z + Math.sin(a) * 0.74]); }
  for (let i = 0; i < 36; i++) {                                                                               // slew-ring gear teeth
    const a = i / 36 * PI * 2;
    fx.box(0.05, 0.08, 0.07, M.steel, [Math.cos(a) * 0.6, BASE_Y + 0.2, RADAR_Z + Math.sin(a) * 0.6], [0, -a, 0]);
  }
  fx.rbox(0.3, 0.3, 0.24, M.dark, [0.78, BASE_Y + 0.2, RADAR_Z], null, 0.03);                                  // azimuth drive motor
  fx.bar(V3(0.78, BASE_Y + 0.2, RADAR_Z), V3(0.6, BASE_Y + 0.22, RADAR_Z), 0.05, M.chrome);
  fx.flush();
  mesh(root, new THREE.CylinderGeometry(0.81, 0.81, 0.012, 28, 1, true), M.hazard, [0, BASE_Y + 0.0, RADAR_Z]);

  const radarGroup = new THREE.Group();
  radarGroup.name = 'radarDishGroup';
  radarGroup.position.set(0, DECK_TOP + 0.1, RADAR_Z);
  root.add(radarGroup);
  const sp = dwKit(radarGroup);
  const TRUNNION_Y = 1.8, DISH_R = 1.4, DISH_DEPTH = 0.5, DISH_TILT = 0.87;
  sp.cyl(0.5, 0.5, 0.16, 20, M.plate, [0, 0.08, 0]);
  sp.cyl(0.4, 0.46, 0.5, 20, M.dishBlue, [0, 0.41, 0]);
  sp.cyl(0.17, 0.22, 0.7, 14, M.dishBlue, [0, 0.9, 0]);
  for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; sp.rbox(0.05, 0.4, 0.05, M.white, [Math.cos(a) * 0.43, 0.41, Math.sin(a) * 0.43], null, 0.01); }   // pedestal ribs
  sp.rbox(0.34, 0.2, 0.01, M.hazard, [0, 0.4, 0.465], null, 0.005);
  sp.rbox(1.7, 0.18, 0.5, M.plate, [0, 1.3, 0], null, 0.05);                                                    // yoke cross-beam
  for (const s of SIDES) {
    sp.rbox(0.16, 0.9, 0.36, M.dishBlue, [s * 0.78, 1.6, 0], null, 0.05);                                       // yoke arms
    sp.cyl(0.12, 0.12, 0.1, 14, M.chrome, [s * 0.9, TRUNNION_Y, 0], [0, 0, PI / 2]);                            // trunnion bearings
    sp.cyl(0.07, 0.07, 0.06, 10, M.plate, [s * 0.96, TRUNNION_Y, 0], [0, 0, PI / 2]);
    sp.rbox(0.18, 0.18, 0.5, M.dark, [s * 0.78, 1.95, 0.34], null, 0.03);                                       // elevation motor housing
    sp.geo(new THREE.TorusGeometry(0.5, 0.035, 6, 24, PI * 0.55), M.steel, [s * 0.9, TRUNNION_Y, 0], [0, PI / 2, PI * 0.72]);   // sector gear
    sp.bar(V3(s * 0.78, 1.15, -0.1), V3(s * 0.78, 1.3, -0.22), 0.02, M.chrome);
  }
  for (const s of SIDES) { sp.rbox(0.1, 0.08, 0.12, M.strobeRed, [s * 0.78, 2.1, -0.1], null, 0.02); }          // yoke strobes
  sp.cyl(0.07, 0.07, 1.9, 8, M.chrome, [0, TRUNNION_Y, 0], [0, 0, PI / 2]);
  sp.rbox(0.5, 0.4, 0.3, M.dark, [0, 1.0, -0.32], null, 0.04);                                                  // electronics pod on pedestal
  sp.bar(V3(0, 1.15, -0.45), V3(0.5, 1.7, -0.3), 0.02, M.plate);                                                // cable run
  for (let i = 0; i < 5; i++) sp.box(0.18, 0.02, 0.04, M.steel, [-0.0, 0.55 + i * 0.12, 0.43]);                  // maintenance rungs
  sp.flush();

  const dishAssembly = new THREE.Group();
  dishAssembly.position.set(0, TRUNNION_Y, 0);
  dishAssembly.rotation.x = -DISH_TILT;
  radarGroup.add(dishAssembly);
  const dk = dwKit(dishAssembly);
  const shellPts = [];
  for (let i = 0; i <= 14; i++) { const r = DISH_R * i / 14; shellPts.push(new THREE.Vector2(r, DISH_DEPTH * (r / DISH_R) ** 2)); }
  dk.geo(new THREE.LatheGeometry(shellPts, 40), M.dishBlue);
  dk.geo(new THREE.TorusGeometry(DISH_R, 0.045, 8, 44), M.dishWhite, [0, DISH_DEPTH, 0], [PI / 2, 0, 0]);       // rim
  for (const f of [0.25, 0.5, 0.75]) dk.geo(new THREE.TorusGeometry(DISH_R * f, 0.02, 5, 36), M.dishWhite, [0, DISH_DEPTH * f * f + 0.02, 0], [PI / 2, 0, 0]);
  const slope = Math.atan(DISH_DEPTH / DISH_R), ribLen = (DISH_R - 0.22) / Math.cos(slope), ribMid = (0.2 + DISH_R - 0.02) / 2;
  for (let k = 0; k < 12; k++) {
    const m = new THREE.Matrix4().makeRotationY(k / 12 * PI * 2).multiply(mat4([0, (DISH_DEPTH / DISH_R) * ribMid + 0.02, ribMid], [-slope, 0, 0]));
    const g = new THREE.BoxGeometry(0.04, 0.05, ribLen).toNonIndexed();
    g.applyMatrix4(m);
    dk.geo(g, M.dishWhite);
  }
  dk.geo(new THREE.CylinderGeometry(0.12, 0.12, 1.4, 12), M.darkSteel, [0, -0.14, 0], [0, 0, PI / 2]);          // axle through the dish
  dk.cyl(0.22, 0.26, 0.12, 16, M.plate, [0, -0.08, 0]);                                                         // back hub
  for (let k = 0; k < 8; k++) {                                                                                 // back truss
    const a = k / 8 * PI * 2 + PI / 8;
    dk.bar(V3(0, -0.14, 0), V3(Math.cos(a) * DISH_R * 0.98, DISH_DEPTH - 0.12, Math.sin(a) * DISH_R * 0.98), 0.025, M.darkSteel);
  }
  dk.geo(new THREE.TorusGeometry(DISH_R * 0.62, 0.02, 5, 32), M.darkSteel, [0, DISH_DEPTH * 0.38 - 0.1, 0], [PI / 2, 0, 0]);   // truss hoop
  const focus = DISH_R * DISH_R / (4 * DISH_DEPTH);
  for (let k = 0; k < 4; k++) {                                                                                 // feed struts
    const a = k / 4 * PI * 2 + PI / 4;
    dk.bar(V3(Math.cos(a) * DISH_R * 0.98, DISH_DEPTH, Math.sin(a) * DISH_R * 0.98), V3(0, focus, 0), 0.02, M.darkSteel);
  }
  dk.geo(new THREE.ConeGeometry(0.12, 0.3, 12), M.plate, [0, focus + 0.03, 0], [PI, 0, 0]);                    // feed horn
  dk.cyl(0.09, 0.09, 0.26, 12, M.plate, [0, focus + 0.27, 0]);
  dk.rbox(0.16, 0.12, 0.2, M.dark, [0, focus + 0.45, 0], null, 0.03);                                           // LNA box
  dk.sph(0.05, M.steel, [0, focus - 0.17, 0]);                                                                  // sub-reflector
  dk.bar(V3(0, focus + 0.45, 0.1), V3(Math.cos(PI / 4) * DISH_R * 0.98, DISH_DEPTH, Math.sin(PI / 4) * DISH_R * 0.98), 0.01, M.rubber, 4);   // feed cable
  dk.flush();

  // ================= wheels (stay on the group, do not belong to the body) =================
  for (const s of SIDES) addDowWheel(group, M, s * 1.3, WY, FRONT_AXLE_Z, TIRE_R, 0.46, DOW6_DIMS.groupScale);
  for (const z of REAR_AXLES) for (const s of SIDES) {
    addDowWheel(group, M, s * 1.38, WY, z, TIRE_R, 0.36, DOW6_DIMS.groupScale);
    addDowWheel(group, M, s * 0.98, WY, z, TIRE_R, 0.36, DOW6_DIMS.groupScale);
  }

  group.userData.radarGroup = radarGroup;
  group.userData.dow6Body = root;
  return radarGroup;
}
