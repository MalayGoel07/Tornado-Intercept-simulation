// =====================================================================================
//  RAX - RaXPol (OU "Rapid X-Pol") mobile X-band radar truck
//
//  Modelled from reference photos: white crew-cab F-550 style chassis (4x2, DUAL rear
//  wheels), black flatbed with side skirts + diamond-plate under-deck tool boxes, black
//  bulkhead frame behind the cab, bolted white generator / electronics cabinet with a roof
//  A/C unit, spare tyre, whip antennas, amber roof clearance lamps, black wheel-arch flares,
//  OU crimson door logo + "RAPID X-POL" lettering, and a single big smooth white dish on a
//  grey pedestal (cantilevered elevation head with gearbox, central feed bump, rim bracket).
//  Own batcher / own wheels / own materials: no dependency on main.js internals.
//
//  Public contract (identical to buildDow6 / buildHeavyDutyChaser):
//    - front of the vehicle is -z
//    - a group named "radarDishGroup" exists (main.js spins it while deployed)
//    - wheels use the same userData contract as main.js addWheel
//      (isVehicleWheel / spin / spinRadius / isFront / suspensionBaseY / suspensionRadius)
//    - stabilizer legs are NOT built here (main.js createChaserStabilizers adds them).
//      Hard-points stay where main.js expects them (x = +-1.55 / z = -3.5 and
//      x = +-1.8 / z = 1.05); this truck is narrower than the DOW-6, so receiver
//      brackets / an outrigger beam are modelled to reach those points.
//
//  Light hooks understood by the main.js animate() loop:
//    userData.vehicleLampLens      -> headlights follow the lights toggle
//    userData.vehicleTailLight     -> tail lamps
//    userData.emergencyBeacon      -> strobes pulse red / amber
//
//  Usage in main.js:
//    import { buildRax, RAX_DIMS } from './vehicles/Rax.js';
//    const radar = buildRax(styleGroup, { ground: ROAD_SURFACE_Y, paintColor: tier.color,
//                                         addRotatingBeacon });
// =====================================================================================

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;
export const RAX_DIMS = Object.freeze({
  tireR: 0.7, frontAxleZ: -2.45, rearAxles: [2.75], deckTop: 1.8, radarZ: 3.6, groupScale: 1,
  stabilizerMounts: Object.freeze({ front: [1.55, -3.5], mid: [1.8, 1.05] })
});
const { tireR: TIRE_R, frontAxleZ: FRONT_AXLE_Z, rearAxles: REAR_AXLES, deckTop: DECK_TOP, radarZ: RADAR_Z } = RAX_DIMS;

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
function raxKit(parent) {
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
const grainTex = () => cTex('rx_grain', 128, 128, (g, w, h) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2200; i++) { const v = 100 + Math.random() * 80 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
}, true);
const paintTex = () => cTex('rx_paint', 256, 256, (g, w, h) => {
  g.fillStyle = '#f6f6f6'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
  for (let i = 0; i < 12; i++) { g.fillStyle = `rgba(60,60,60,${0.03 + Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * h * 0.6, 1 + Math.random() * 2, 30 + Math.random() * 110); }   // road-film streaks
  for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(Math.random() * w, Math.random() * h, 6 + Math.random() * 22, 1); }
}, true);
const hazardTex = () => cTex('rx_hazard', 128, 128, (g, w, h) => {
  g.fillStyle = '#e0b62d'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#14161a';
  for (let i = -h; i < w + h; i += 48) { g.beginPath(); g.moveTo(i, h); g.lineTo(i + 24, h); g.lineTo(i + 24 + h, 0); g.lineTo(i + h, 0); g.closePath(); g.fill(); }
}, true);
const chevronTex = () => cTex('rx_chevron', 128, 128, (g, w, h) => {
  g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#c8202a';
  for (let i = -h; i < w + h; i += 48) { g.beginPath(); g.moveTo(i, h); g.lineTo(i + 24, h); g.lineTo(i + 24 + h, 0); g.lineTo(i + h, 0); g.closePath(); g.fill(); }
}, true);
const diamondTex = () => cTex('rx_diamond', 64, 64, (g, w, h) => {
  g.fillStyle = '#aab0b5'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const cx = x * 16 + (y % 2) * 8 + 4, cy = y * 16 + 8;
    g.fillStyle = '#dfe3e6'; g.beginPath(); g.ellipse(cx, cy, 6, 2.2, (y % 2 ? 1 : -1) * 0.8, 0, PI * 2); g.fill();
  }
}, true);

const CRIMSON = '#8c1b1e';
function decalMat(key, w, h, draw) {
  const tex = cTex('rx_decal_' + key, w, h, draw);
  return new THREE.MeshStandardMaterial({
    map: tex, transparent: true, roughness: 0.55, metalness: 0.05,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
}
const drawOU = (g, w, h) => {
  g.lineCap = 'butt'; g.lineJoin = 'miter';
  g.strokeStyle = CRIMSON; g.lineWidth = 36;
  g.beginPath(); g.ellipse(100, 128, 62, 82, 0, 0, PI * 2); g.stroke();                        // O
  const u = () => { g.beginPath(); g.moveTo(138, 46); g.lineTo(138, 160); g.arc(172, 160, 34, PI, 0, true); g.lineTo(206, 46); g.stroke(); };
  g.strokeStyle = '#f4f4f4'; g.lineWidth = 56; u();                                            // white gap -> interlocked look
  g.strokeStyle = CRIMSON; g.lineWidth = 36; u();                                              // U
};
const drawRapid = (g, w, h) => {
  g.fillStyle = CRIMSON; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 70px Arial, sans-serif'; g.fillText('RAPID X-POL', w / 2, h / 2);
};
const drawArrc = (g, w, h) => {
  g.fillStyle = '#dcdcdc'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 52px Arial, sans-serif'; g.fillText('OU  \u2022  ARRC', w / 2, h / 2);
};
const drawWarn = (g, w, h) => {
  g.fillStyle = '#e0b62d'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#101214'; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = '#101214'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 54px Arial, sans-serif'; g.fillText('CAUTION', w / 2, h * 0.36);
  g.font = '700 28px Arial, sans-serif'; g.fillText('MICROWAVE RADIATION', w / 2, h * 0.76);
};

// ---------------------------------------------------------------- materials (fresh per vehicle instance)
function raxMaterials(paintColor) {
  const grain = grainTex();
  const phys = (color, metal, rough, map, coat = 0.4) => {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal, roughness: rough, clearcoat: coat, clearcoatRoughness: 0.4 });
    if (map) m.map = map;
    m.bumpMap = grain; m.bumpScale = 0.25;
    return m;
  };
  const std = (color, metal, rough, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, ...extra });
  const hz = hazardTex(); hz.repeat.set(3, 1);
  const cv = chevronTex(); cv.repeat.set(4, 1);
  const dm = diamondTex(); dm.repeat.set(4, 4);
  const head = new THREE.MeshStandardMaterial({ color: 0xfff2c9, emissive: 0xffe9a0, emissiveIntensity: 1.6 });
  head.userData.vehicleLampLens = true; head.userData.vehicleLampBaseIntensity = 1.6;
  const strobe = (color, em, kind) => {
    const m = new THREE.MeshStandardMaterial({ color, emissive: em, emissiveIntensity: 3 });
    m.userData.emergencyBeacon = true; m.userData.beaconBaseIntensity = 3; m.userData.beaconColor = kind;
    return m;
  };
  return {
    paint: phys(paintColor, 0.18, 0.3, paintTex(), 0.55),
    white: phys(0xf1f3f4, 0.2, 0.38, null, 0.3),
    pedestal: std(0xdde0e2, 0.3, 0.45),
    dishWhite: std(0xf5f7f8, 0.12, 0.3, { side: THREE.DoubleSide }),
    bed: std(0x14171a, 0.35, 0.55),
    dark: std(0x1c2024, 0.7, 0.42),
    plate: std(0x0d0f11, 0.55, 0.42),
    fender: std(0x14161a, 0.45, 0.5, { side: THREE.DoubleSide }),
    steel: std(0x9aa1a6, 0.85, 0.32),
    darkSteel: std(0x3a4045, 0.8, 0.4),
    alum: std(0xb4babe, 0.75, 0.42),
    diamond: std(0xffffff, 0.8, 0.4, { map: dm }),
    chrome: std(0xd0d5d9, 0.95, 0.16),
    rubber: std(0x060708, 0, 0.95),
    red: std(0xa8231f, 0.3, 0.5),
    interior: std(0x16191c, 0, 0.85),
    seat: std(0x353b40, 0, 0.9),
    glass: new THREE.MeshStandardMaterial({ color: 0x18384b, metalness: 0.12, roughness: 0.1, transparent: true, opacity: 0.74 }),
    head,
    drl: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdff4ff, emissiveIntensity: 1.4 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xffb52e, emissive: 0xff6a00, emissiveIntensity: 1.2 }),
    tail: Object.assign(new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.4 }), { userData: { vehicleTailLight: true, vehicleTailBaseIntensity: 1.4 } }),
    strobeRed: strobe(0xff2a2a, 0xff0000, 'red'),
    strobeAmber: strobe(0xffb52e, 0xff6a00, 'amber'),
    hazard: new THREE.MeshStandardMaterial({ map: hz, roughness: 0.55, metalness: 0.15 }),
    chevron: new THREE.MeshStandardMaterial({ map: cv, roughness: 0.5, metalness: 0.1 }),
    decalLogo: decalMat('ou', 256, 256, drawOU),
    decalText: decalMat('rapid', 512, 96, drawRapid),
    decalArrc: decalMat('arrc', 512, 80, drawArrc),
    decalWarn: decalMat('warn', 256, 64, drawWarn),
    tire: std(0x0b0c0d, 0, 0.95),
    tread: std(0x17191b, 0, 1),
    rim: std(0xa9b0b5, 0.9, 0.3, { side: THREE.DoubleSide }),
    disc: std(0x3c4247, 0.9, 0.45)
  };
}

// ---------------------------------------------------------------- wheels (highway tread, steel disc wheels)
const _wheelGeo = new Map();
function wheelGeometries(r, w) {
  const key = r.toFixed(3) + '_' + w.toFixed(3);
  let d = _wheelGeo.get(key);
  if (d) return d;
  const prof = [[0.6, -0.46], [0.74, -0.5], [0.92, -0.46], [0.985, -0.34], [1, -0.2], [1, 0.2], [0.985, 0.34], [0.92, 0.46], [0.74, 0.5], [0.6, 0.46]]
    .map(([a, b]) => new THREE.Vector2(r * a, w * b));
  const tire = new THREE.LatheGeometry(prof, 40);
  tire.rotateZ(PI / 2);
  const ribs = [];
  for (const k of [-0.3, -0.1, 0.1, 0.3]) {                      // circumferential tread ribs
    const t = new THREE.TorusGeometry(r * 0.99, r * 0.022, 6, 44);
    t.rotateY(PI / 2); t.translate(k * w, 0, 0);
    ribs.push(t);
  }
  const tread = mergeGeometries(ribs);
  ribs.forEach((g) => g.dispose());
  const parts = [], holes = [];
  const barrel = new THREE.CylinderGeometry(r * 0.6, r * 0.6, w * 0.7, 32, 1, true);
  barrel.rotateZ(PI / 2);
  parts.push(barrel);
  for (const sx of [-1, 1]) {
    const lip = new THREE.TorusGeometry(r * 0.6, r * 0.035, 8, 32);
    lip.rotateY(PI / 2); lip.translate(sx * w * 0.35, 0, 0);
    parts.push(lip);
    const face = new THREE.CylinderGeometry(r * 0.58, r * 0.58, w * 0.05, 32);
    face.rotateZ(PI / 2); face.translate(sx * w * 0.3, 0, 0);
    parts.push(face);
    const hub = new THREE.CylinderGeometry(r * 0.26, r * 0.3, w * 0.12, 20);
    hub.rotateZ(PI / 2); hub.translate(sx * w * 0.36, 0, 0);
    parts.push(hub);
    const cap = new THREE.CylinderGeometry(r * 0.14, r * 0.14, w * 0.06, 16);
    cap.rotateZ(PI / 2); cap.translate(sx * w * 0.43, 0, 0);
    parts.push(cap);
    for (let k = 0; k < 10; k++) {                               // lug nuts
      const a = k / 10 * PI * 2;
      const b = new THREE.CylinderGeometry(r * 0.03, r * 0.03, r * 0.05, 6);
      b.rotateZ(PI / 2);
      b.translate(sx * w * 0.42, Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2);
      parts.push(b);
    }
    for (let k = 0; k < 8; k++) {                                // hand holes (dark)
      const a = k / 8 * PI * 2 + PI / 8;
      const h = new THREE.CylinderGeometry(r * 0.065, r * 0.065, w * 0.06, 10);
      h.rotateZ(PI / 2);
      h.translate(sx * w * 0.305, Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42);
      holes.push(h);
    }
  }
  const rim = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  const inner = new THREE.CylinderGeometry(r * 0.5, r * 0.5, w * 0.5, 32);   // dark inner / brake drum seen through the holes
  inner.rotateZ(PI / 2);
  holes.push(inner);
  const disc = mergeGeometries(holes);
  holes.forEach((g) => g.dispose());
  d = { tire, tread, rim, disc };
  _wheelGeo.set(key, d);
  return d;
}
function addRaxWheel(group, M, x, y, z, r, w, scale) {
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
 * @param {THREE.Group} group   vehicle style group
 * @param {object} opts
 *   ground            road surface y inside the group (main.js ROAD_SURFACE_Y)
 *   paintColor        body colour (default white)
 *   addRotatingBeacon main.js beacon builder (parent,x,y,z,phase)
 * @returns {THREE.Group} the radar group ("radarDishGroup")
 */
export function buildRax(group, opts = {}) {
  const ground = typeof opts.ground === 'number' ? opts.ground : 0.08;
  const paintColor = opts.paintColor ?? 0xf4f5f6;
  const addBeacon = typeof opts.addRotatingBeacon === 'function' ? opts.addRotatingBeacon : () => {};
  const M = raxMaterials(paintColor);
  const WY = ground + TIRE_R;                       // wheel centre height
  group.scale.set(RAX_DIMS.groupScale, RAX_DIMS.groupScale, RAX_DIMS.groupScale);

  const root = new THREE.Group();
  root.name = 'raxBody';
  group.add(root);
  const K = raxKit(root);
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
    K.box(0.07, 0.46, 7.9, M.dark, [s * 0.5, 1.2, 0.65]);                       // C-channel web
    K.box(0.2, 0.07, 7.9, M.dark, [s * 0.58, 1.45, 0.65]);                      // flanges
    K.box(0.2, 0.07, 7.9, M.dark, [s * 0.58, 0.97, 0.65]);
  }
  for (const z of [-3.0, -1.6, -0.2, 1.0, 2.0, 3.4, 4.5]) K.box(0.95, 0.13, 0.15, M.darkSteel, [0, 1.2, z]);
  K.cyl(0.09, 0.09, 2.1, 10, M.darkSteel, [0, WY, FRONT_AXLE_Z], [0, 0, PI / 2]);
  K.cyl(0.1, 0.1, 2.1, 10, M.darkSteel, [0, WY, REAR_AXLES[0]], [0, 0, PI / 2]);
  K.sph(0.26, M.darkSteel, [0, WY, REAR_AXLES[0]]);                              // differential
  K.sph(0.15, M.darkSteel, [0.12, WY, FRONT_AXLE_Z]);
  for (const s of SIDES) {
    K.box(0.1, 0.06, 1.2, M.steel, [s * 0.78, WY + 0.2, FRONT_AXLE_Z]);          // front leaf packs
    K.cyl(0.04, 0.04, 0.5, 8, M.alum, [s * 0.9, WY + 0.3, FRONT_AXLE_Z + 0.25]); // shocks
    K.box(0.12, 0.1, 1.6, M.steel, [s * 0.72, WY + 0.2, REAR_AXLES[0]]);         // rear leaf packs
    K.cyl(0.04, 0.04, 0.5, 8, M.alum, [s * 0.5, WY + 0.3, REAR_AXLES[0] + 0.45]);
  }
  K.cyl(0.06, 0.06, 4.0, 8, M.darkSteel, [0, WY + 0.05, 0.3], [PI / 2, 0, 0]);   // drive shaft
  K.box(0.7, 0.5, 1.2, M.darkSteel, [0, 1.15, -1.0]);                            // engine / gearbox
  K.rbox(1.4, 0.06, 1.8, M.plate, [0, 0.82, -2.9], null, 0.01);                  // belly skid
  K.cyl(0.3, 0.3, 0.9, 18, M.alum, [0.85, 0.95, 0.5], [PI / 2, 0, 0]);           // fuel tank
  for (const z of [0.2, 0.8]) K.geo(new THREE.TorusGeometry(0.31, 0.02, 6, 20), M.darkSteel, [0.85, 0.95, z]);
  K.bar(V3(-0.3, 1.08, -2.0), V3(-0.3, 1.08, 4.55), 0.04, M.darkSteel, 8);        // exhaust run
  K.cyl(0.14, 0.14, 0.8, 12, M.steel, [-0.3, 1.08, 0.9], [PI / 2, 0, 0]);         // muffler
  // running boards
  for (const s of SIDES) {
    K.rbox(0.26, 0.07, 2.4, M.plate, [s * 1.3, 1.17, -0.45], null, 0.02);
    for (let i = 0; i < 10; i++) K.box(0.22, 0.01, 0.03, M.steel, [s * 1.3, 1.215, -1.6 + i * 0.24]);
    for (const z of [-1.3, 0.4]) K.bar(V3(s * 1.2, 1.3, z), V3(s * 1.3, 1.17, z), 0.025, M.dark);
  }

  // ================= hood, fenders, grille =================
  const hoodY = (z) => 2.2 + (z + 2.95) * 0.15;
  const hood = new THREE.Shape();
  hood.moveTo(-3.2, 1.3); hood.lineTo(-3.2, 1.95);
  hood.quadraticCurveTo(-3.18, 2.18, -2.95, 2.2);
  hood.lineTo(-1.75, 2.38); hood.lineTo(-1.75, 1.3);
  hood.closePath();
  K.prof(hood, 1.9, 0.07, M.paint);
  K.rbox(0.7, 0.06, 1.1, M.paint, [0, hoodY(-2.4) + 0.04, -2.4], [-0.149, 0, 0], 0.025);   // centre hood bulge
  for (const s of SIDES) {
    K.bar(V3(s * 0.4, hoodY(-3.0) + 0.02, -3.0), V3(s * 0.4, hoodY(-1.8) + 0.02, -1.8), 0.012, M.dark);   // hood crease
    K.rbox(0.1, 0.05, 0.14, M.chrome, [s * 0.5, hoodY(-3.14) - 0.02, -3.14], null, 0.015);              // latches
  }
  const ARCH_R = 0.8, archDy = 1.1 - WY;
  const archDz = Math.sqrt(Math.max(ARCH_R * ARCH_R - archDy * archDy, 0.01));
  const archLeft = Math.atan2(archDy, -archDz), archRight = Math.atan2(archDy, archDz);
  const fender = new THREE.Shape();
  fender.moveTo(-3.22, 1.1);
  fender.lineTo(FRONT_AXLE_Z - archDz, 1.1);
  fender.absarc(FRONT_AXLE_Z, WY, ARCH_R, archLeft, archRight, true);
  fender.lineTo(-1.6, 1.1); fender.lineTo(-1.6, 2.15); fender.lineTo(-2.9, 2.08);
  fender.quadraticCurveTo(-3.22, 2.03, -3.22, 1.75);
  fender.closePath();
  const fenderGeo = extrudeProfile(fender, 0.45, 0.05);
  for (const s of SIDES) {
    K.geo(fenderGeo, M.paint, [s * 1.0, 0, 0]);
    const flare = new THREE.TorusGeometry(ARCH_R + 0.01, 0.055, 5, 18, archLeft - archRight);   // black arch flare
    flare.rotateZ(archRight); flare.rotateY(-PI / 2);
    K.geo(flare, M.fender, [s * 1.23, WY, FRONT_AXLE_Z]);
    K.rbox(0.05, 0.1, 0.3, M.amber, [s * 1.0 + s * 0.24, 1.95, -3.05], null, 0.015);              // side markers
    K.box(0.3, 0.4, 0.03, M.rubber, [s * 1.05, 0.65, FRONT_AXLE_Z + 0.82]);                       // front mud flaps
    for (let i = 0; i < 3; i++) K.box(0.012, 0.03, 0.2, M.plate, [s * 1.23, 1.9 - i * 0.05, -1.95]);  // side badge slats
  }
  // nose / grille
  K.rbox(1.0, 0.75, 0.14, M.plate, [0, 1.75, -3.22], null, 0.05);
  for (let i = 0; i < 3; i++) K.rbox(0.9, 0.07, 0.04, M.chrome, [0, 1.55 + i * 0.2, -3.3], null, 0.012);
  K.rbox(0.12, 0.08, 0.03, M.chrome, [0, 2.0, -3.31], null, 0.012);
  for (const s of SIDES) {
    K.rbox(0.46, 0.38, 0.14, M.white, [s * 0.78, 1.77, -3.22], null, 0.05);                         // headlamp pods
    K.rbox(0.36, 0.2, 0.04, M.head, [s * 0.78, 1.84, -3.3], null, 0.02);
    K.rbox(0.36, 0.07, 0.04, M.amber, [s * 0.78, 1.65, -3.3], null, 0.015);
    K.rbox(0.3, 0.035, 0.04, M.drl, [s * 0.78, 1.7, -3.31], null, 0.01);
  }
  // bumper, tow hooks, fog lamps, stabilizer receivers
  K.rbox(2.5, 0.34, 0.44, M.plate, [0, 1.12, -3.45], null, 0.06);
  K.box(1.4, 0.04, 0.34, M.darkSteel, [0, 1.3, -3.45]);
  for (let i = 0; i < 7; i++) K.box(0.12, 0.012, 0.28, M.steel, [-0.54 + i * 0.18, 1.32, -3.45]);
  K.rbox(0.9, 0.2, 0.1, M.chevron, [0, 0.88, -3.58], null, 0.02);
  K.rbox(0.36, 0.14, 0.02, M.white, [0, 1.12, -3.68], null, 0.01);                                  // plate
  for (const s of SIDES) {
    K.box(0.08, 0.14, 0.22, M.red, [s * 0.75, 0.9, -3.6]);
    K.cyl(0.07, 0.07, 0.04, 12, M.head, [s * 0.9, 1.12, -3.68], [PI / 2, 0, 0]);
    K.box(0.35, 0.2, 0.2, M.darkSteel, [s * 1.4, 1.12, -3.5]);                                      // bumper -> stabilizer arm
    K.box(0.2, 0.34, 0.2, M.dark, [s * 1.55, 1.2, -3.5]);                                            // front stabilizer receiver (hard-point)
    K.cyl(0.03, 0.03, 0.06, 6, M.chrome, [s * 1.55, 1.4, -3.5]);
  }

  // ================= cab (crew cab) =================
  K.rbox(2.4, 1.1, 2.7, M.paint, [0, 1.85, -0.4], null, 0.08);
  K.rbox(2.46, 0.18, 2.5, M.plate, [0, 1.32, -0.45], null, 0.05);                                    // rocker panel
  const gh = new THREE.Shape();
  gh.moveTo(-1.7, 2.4); gh.lineTo(-1.25, 3.3); gh.lineTo(0.9, 3.3); gh.lineTo(0.9, 2.4); gh.closePath();
  K.prof(gh, 2.28, 0.03, M.glass);
  K.rbox(2.4, 0.12, 2.3, M.paint, [0, 3.36, -0.15], null, 0.05);                                     // roof cap
  K.rbox(2.2, 0.08, 0.14, M.plate, [0, 3.4, -1.3], [-0.2, 0, 0], 0.02);                              // clearance-lamp rail
  for (let i = 0; i < 5; i++) K.rbox(0.16, 0.07, 0.08, M.amber, [-0.5 + i * 0.25, 3.46, -1.3], null, 0.015);
  for (const s of SIDES) {
    const pl = Math.sqrt(0.45 * 0.45 + 0.9 * 0.9);
    K.box(0.1, pl, 0.12, M.paint, [s * 1.17, 2.85, -1.475], [Math.atan(0.45 / 0.9), 0, 0]);          // A pillar
    K.box(0.1, 0.92, 0.14, M.paint, [s * 1.17, 2.85, -0.45]);                                         // B pillar
    K.box(0.1, 0.92, 0.16, M.paint, [s * 1.17, 2.85, 0.85]);                                          // C pillar
    for (const z of [-1.6, -0.45, 0.8]) K.box(0.02, 1.0, 0.02, M.plate, [s * 1.205, 1.85, z]);       // door cuts
    for (const z of [-1.025, 0.175]) K.box(0.02, 0.02, 1.15, M.plate, [s * 1.205, 1.3, z]);
    for (const z of [-0.58, 0.62]) K.rbox(0.05, 0.05, 0.22, M.plate, [s * 1.22, 2.2, z], null, 0.015);  // handles
    K.box(0.04, 0.05, 2.0, M.plate, [s * 1.2, 2.42, -0.4]);                                           // window sill trim
    // tow mirrors
    K.bar(V3(s * 1.2, 2.55, -1.55), V3(s * 1.55, 2.65, -1.7), 0.03, M.plate);
    K.bar(V3(s * 1.2, 3.0, -1.4), V3(s * 1.55, 2.95, -1.7), 0.03, M.plate);
    K.rbox(0.1, 0.62, 0.32, M.plate, [s * 1.62, 2.78, -1.7], null, 0.04);
    K.box(0.02, 0.52, 0.26, M.chrome, [s * 1.56, 2.78, -1.52]);
    K.rbox(0.04, 0.07, 0.05, M.amber, [s * 1.64, 2.62, -1.88], null, 0.015);
    // wipers
    const wx = s > 0 ? 0.5 : -0.2;
    K.bar(V3(wx + 0.1, 2.44, -1.68), V3(wx - s * 0.6, 2.92, -1.5), 0.012, M.plate);
  }
  K.rbox(2.4, 0.95, 0.07, M.paint, [0, 2.85, 0.97], null, 0.03);                                     // rear cab wall
  K.box(1.2, 0.45, 0.02, M.glass, [0, 2.95, 1.015]);                                                 // back window
  // interior seen through the glass
  K.rbox(2.1, 0.8, 2.0, M.interior, [0, 2.8, -0.3], null, 0.05);
  K.rbox(2.0, 0.3, 0.5, M.interior, [0, 2.55, -1.35], null, 0.05);                                   // dash
  for (const s of SIDES) {
    K.rbox(0.65, 0.8, 0.5, M.seat, [s * 0.5, 2.7, -0.7], null, 0.1);
    K.rbox(0.3, 0.2, 0.12, M.seat, [s * 0.5, 3.18, -0.7], null, 0.04);                               // headrests
  }
  K.rbox(1.9, 0.75, 0.4, M.seat, [0, 2.65, 0.55], null, 0.1);                                        // rear bench
  K.geo(new THREE.TorusGeometry(0.2, 0.03, 5, 14), M.interior, [-0.5, 2.7, -1.15], [-0.9, 0, 0]);   // steering wheel
  K.rbox(0.3, 0.2, 0.5, M.dark, [0, 2.75, -0.55], null, 0.03);                                       // centre console
  K.flush();

  // cab decals: OU logo + RAPID X-POL on the rear door
  for (const s of SIDES) {
    const n = V3(s, 0, 0);
    decalOn(M.decalLogo, 0.6, 0.6, V3(s * 1.2, 1.97, 0.2), n);
    decalOn(M.decalText, 0.98, 0.18, V3(s * 1.2, 1.6, 0.2), n);
  }

  // ================= roof equipment =================
  const rk = raxKit(root);
  for (const [x, z, h] of [[1.0, 0.3, 2.5], [-0.95, 0.55, 1.7]]) {                                   // whip antennas
    rk.cyl(0.07, 0.09, 0.06, 8, M.plate, [x, 3.45, z]);
    rk.cyl(0.01, 0.016, h, 5, M.plate, [x, 3.45 + h / 2, z]);
  }
  rk.cyl(0.14, 0.18, 0.08, 14, M.plate, [0.35, 3.46, 0.45]);                                         // GPS dome
  rk.sph(0.12, M.white, [0.35, 3.5, 0.45]);
  rk.rbox(0.22, 0.16, 0.22, M.dark, [-0.4, 3.52, 0.2], null, 0.03);                                  // sensor box
  rk.flush();
  addBeacon(root, 1.15, DECK_TOP + 0.05, 4.35);
  addBeacon(root, -1.15, DECK_TOP + 0.05, 4.35, PI / 2);

  // ================= flatbed + rear body =================
  const bk = raxKit(root);
  bk.rbox(2.6, 0.14, 3.6, M.bed, [0, 1.73, 2.8], null, 0.03);                                         // deck (top = 1.8)
  for (let i = 0; i < 14; i++) bk.box(2.3, 0.008, 0.03, M.darkSteel, [0, 1.804, 1.35 + i * 0.22]);   // deck ribs
  for (const s of SIDES) {
    bk.rbox(0.08, 0.14, 3.6, M.bed, [s * 1.3, 1.87, 2.8], null, 0.02);                                // edge rails
    for (let i = 0; i < 8; i++) bk.box(0.08, 0.1, 0.12, M.steel, [s * 1.3, 1.9, 1.2 + i * 0.45]);     // stake pockets
    bk.rbox(0.06, 0.3, 1.0, M.bed, [s * 1.3, 1.51, 4.1], null, 0.02);                                 // rear skirt panel
    bk.rbox(0.5, 0.42, 0.9, M.diamond, [s * 1.05, 1.43, 1.7], null, 0.04);                             // diamond-plate tool box
    bk.box(0.02, 0.3, 0.02, M.plate, [s * 1.31, 1.43, 1.7]);
    bk.rbox(0.05, 0.05, 0.2, M.chrome, [s * 1.31, 1.5, 1.45], null, 0.012);
    // tail lamp clusters
    bk.rbox(0.28, 0.45, 0.14, M.plate, [s * 1.12, 1.4, 4.62], null, 0.04);
    bk.box(0.22, 0.13, 0.03, M.tail, [s * 1.12, 1.52, 4.7]);
    bk.box(0.22, 0.12, 0.03, M.amber, [s * 1.12, 1.4, 4.7]);
    bk.box(0.22, 0.1, 0.03, M.head, [s * 1.12, 1.28, 4.7]);
    // rear mud flaps
    bk.box(0.5, 0.55, 0.04, M.rubber, [s * 0.95, 0.7, 3.52]);
    // mid stabilizer receiver (hard-point x = +-1.8, z = 1.05)
    bk.box(0.22, 0.36, 0.22, M.dark, [s * 1.8, 1.45, 1.05]);
    bk.cyl(0.03, 0.03, 0.06, 6, M.chrome, [s * 1.8, 1.65, 1.05]);
    // black bulkhead posts
    bk.rbox(0.12, 1.4, 0.14, M.bed, [s * 1.19, 2.5, 1.1], null, 0.02);
  }
  bk.box(3.6, 0.2, 0.2, M.darkSteel, [0, 1.38, 1.05]);                                                // outrigger beam under the deck
  // wheel arch shells over the dual rears
  for (const s of SIDES) {
    const arch = new THREE.CylinderGeometry(0.82, 0.82, 0.74, 24, 1, true, PI / 2 - 1.25, 2.5);
    arch.rotateZ(PI / 2);
    bk.geo(arch, M.fender, [s * 0.94, WY, REAR_AXLES[0]]);
  }
  // black bulkhead frame behind the cab
  bk.rbox(2.4, 1.4, 0.1, M.bed, [0, 2.5, 1.1], null, 0.03);
  for (const y of [2.0, 2.5, 3.0]) bk.rbox(2.46, 0.07, 0.14, M.darkSteel, [0, y, 1.1], null, 0.02);
  // generator / electronics cabinet
  bk.rbox(2.1, 1.15, 1.25, M.white, [0, 2.4, 1.85], null, 0.05);
  bk.rbox(0.95, 0.32, 0.7, M.white, [0, 3.13, 1.7], null, 0.05);                                      // roof A/C unit
  for (let i = 0; i < 6; i++) bk.box(0.6, 0.02, 0.02, M.plate, [0, 3.05 + i * 0.04, 2.06]);           // A/C vent slats
  bk.cyl(0.22, 0.22, 0.02, 18, M.dark, [0, 3.3, 1.7]);                                                // A/C fan
  for (const s of SIDES) {
    for (let i = 0; i < 7; i++) {                                                                     // bolt rows
      const z = 1.33 + i * 0.17;
      bk.bolt([s * 1.052, 2.88, z], V3(s, 0, 0), M.steel);
      bk.bolt([s * 1.052, 1.93, z], V3(s, 0, 0), M.steel);
    }
    for (const y of [2.1, 2.4, 2.7]) {
      bk.bolt([s * 1.052, y, 1.33], V3(s, 0, 0), M.steel);
      bk.bolt([s * 1.052, y, 2.37], V3(s, 0, 0), M.steel);
    }
    bk.box(0.01, 1.0, 0.015, M.plate, [s * 1.052, 2.4, 1.85]);                                        // panel seam
    bk.rbox(0.04, 0.04, 0.2, M.chrome, [s * 1.06, 2.4, 2.1], null, 0.012);                            // latch
  }
  for (let i = 0; i < 6; i++) bk.bolt([-0.8 + i * 0.32, 2.88, 2.477], V3(0, 0, 1), M.steel);           // rear-face bolts
  // anemometer mast on the cabinet roof
  {
    const mx = -0.75, mz = 1.35, my = 2.98;
    bk.cyl(0.05, 0.06, 0.08, 8, M.plate, [mx, my + 0.04, mz]);
    bk.bar(V3(mx, my, mz), V3(mx, my + 1.1, mz), 0.022, M.darkSteel, 8);
    for (let i = 0; i < 3; i++) {
      const a = i * PI * 2 / 3, ex = mx + Math.cos(a) * 0.22, ez = mz + Math.sin(a) * 0.22;
      bk.bar(V3(mx, my + 1.1, mz), V3(ex, my + 1.1, ez), 0.012, M.steel, 5);
      bk.sph(0.045, M.steel, [ex, my + 1.1, ez]);
    }
  }
  // rear fascia
  bk.rbox(2.5, 0.5, 0.1, M.bed, [0, 1.43, 4.57], null, 0.03);
  bk.rbox(2.6, 0.28, 0.26, M.plate, [0, 1.0, 4.78], null, 0.05);                                      // rear bumper
  bk.box(0.5, 0.2, 0.4, M.darkSteel, [0, 0.82, 5.0]);                                                 // hitch receiver
  bk.rbox(0.4, 0.14, 0.02, M.white, [0, 1.43, 4.635], null, 0.01);                                    // plate
  bk.flush();
  mesh(root, new THREE.BoxGeometry(2.3, 0.14, 0.012), M.chevron, [0, 1.2, 4.628]);
  mesh(root, new THREE.BoxGeometry(2.6, 0.08, 0.012), M.hazard, [0, 1.0, 4.915]);
  for (const s of SIDES) {
    decalOn(M.decalArrc, 0.85, 0.13, V3(s * 1.3, 1.51, 4.1), V3(s, 0, 0));
    decalOn(M.decalWarn, 0.5, 0.13, V3(s * 1.05, 2.75, 2.2), V3(s, 0, 0));
  }

  // spare tyre standing beside the pedestal
  {
    const g = wheelGeometries(0.5, 0.26);
    for (const [geo, mat] of [[g.tire, M.tire], [g.tread, M.tread], [g.rim, M.rim], [g.disc, M.disc]]) mesh(root, geo, mat, [-1.05, DECK_TOP + 0.5, 2.9]);
    const sk = raxKit(root);
    sk.bar(V3(-1.05, DECK_TOP + 0.9, 2.55), V3(-1.05, DECK_TOP + 0.9, 3.25), 0.02, M.darkSteel);
    sk.rbox(0.06, 0.5, 0.06, M.darkSteel, [-1.05, DECK_TOP + 0.5, 2.38], null, 0.01);
    sk.flush();
  }

  // ================= radar assembly =================
  const BASE_Y = DECK_TOP + 0.05;
  const fx = raxKit(root);
  fx.cyl(0.74, 0.78, 0.08, 28, M.plate, [0, BASE_Y, RADAR_Z]);                                         // deck plate
  fx.cyl(0.6, 0.64, 0.1, 28, M.darkSteel, [0, BASE_Y + 0.08, RADAR_Z]);
  for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2; fx.cyl(0.04, 0.04, 0.07, 6, M.chrome, [Math.cos(a) * 0.69, BASE_Y + 0.06, RADAR_Z + Math.sin(a) * 0.69]); }
  fx.bar(V3(0.38, DECK_TOP + 0.35, RADAR_Z - 0.2), V3(0.75, DECK_TOP + 0.08, RADAR_Z - 0.55), 0.03, M.rubber);   // cable run
  fx.bar(V3(0.75, DECK_TOP + 0.08, RADAR_Z - 0.55), V3(0.75, DECK_TOP + 0.08, RADAR_Z - 1.1), 0.03, M.rubber);
  fx.flush();
  mesh(root, new THREE.CylinderGeometry(0.8, 0.8, 0.012, 28, 1, true), M.hazard, [0, BASE_Y, RADAR_Z]);

  const radarGroup = new THREE.Group();
  radarGroup.name = 'radarDishGroup';
  radarGroup.position.set(0, DECK_TOP + 0.1, RADAR_Z);
  root.add(radarGroup);
  const sp = raxKit(radarGroup);
  const TRUNNION_Y = 2.15, DISH_R = 1.2, DISH_DEPTH = 0.4, DISH_OFF = 0.42, DISH_TILT = 0.95;
  sp.cyl(0.52, 0.56, 0.14, 20, M.plate, [0, 0.07, 0]);                                                 // base flange
  sp.rbox(0.56, 1.2, 0.56, M.pedestal, [0, 0.74, 0], null, 0.05);                                      // pedestal column
  for (const sx of SIDES) for (const sz of SIDES) sp.box(0.04, 1.1, 0.04, M.white, [sx * 0.29, 0.74, sz * 0.29]);
  sp.rbox(0.3, 0.5, 0.02, M.plate, [0, 0.8, 0.285], null, 0.01);                                       // access door
  sp.rbox(0.62, 0.1, 0.62, M.plate, [0, 1.4, 0], null, 0.02);
  sp.cyl(0.36, 0.36, 0.14, 20, M.darkSteel, [0, 1.5, 0]);                                              // azimuth bearing
  sp.rbox(0.8, 0.5, 0.6, M.pedestal, [0, 1.82, 0], null, 0.05);                                        // head block
  for (const s of SIDES) {
    sp.rbox(0.12, 0.62, 0.46, M.pedestal, [s * 0.36, 2.0, 0], null, 0.04);                             // yoke cheeks
    sp.cyl(0.14, 0.14, 0.1, 14, M.chrome, [s * 0.44, TRUNNION_Y, 0], [0, 0, PI / 2]);                  // trunnion bearings
    sp.rbox(0.1, 0.08, 0.1, M.strobeRed, [s * 0.36, 2.35, 0], null, 0.02);                             // cheek strobes
  }
  sp.rbox(0.38, 0.4, 0.42, M.pedestal, [-0.65, TRUNNION_Y, 0], null, 0.04);                            // elevation gearbox
  sp.cyl(0.1, 0.1, 0.12, 12, M.darkSteel, [-0.88, TRUNNION_Y, 0], [0, 0, PI / 2]);
  sp.rbox(0.3, 0.3, 0.3, M.dark, [-0.5, TRUNNION_Y + 0.35, -0.1], null, 0.03);                         // servo
  sp.cyl(0.07, 0.07, 1.0, 8, M.chrome, [0, TRUNNION_Y, 0], [0, 0, PI / 2]);                            // elevation axle
  sp.bar(V3(0.3, 1.55, 0.3), V3(0.5, 1.9, 0.4), 0.02, M.rubber);                                       // hoses
  sp.bar(V3(0.5, 1.9, 0.4), V3(0.44, 2.15, 0.2), 0.02, M.rubber);
  sp.flush();
  mesh(radarGroup, new THREE.PlaneGeometry(0.34, 0.085), M.decalWarn, [0, 0.4, 0.302]);

  const dishAssembly = new THREE.Group();
  dishAssembly.position.set(0, TRUNNION_Y, 0);
  dishAssembly.rotation.x = -DISH_TILT;
  radarGroup.add(dishAssembly);
  const dk = raxKit(dishAssembly);
  const backY = (r) => DISH_OFF + DISH_DEPTH * (r / DISH_R) ** 2 - (0.1 + 0.28 * (1 - r / DISH_R));
  const shell = [];
  for (let i = 0; i <= 16; i++) { const r = DISH_R * i / 16; shell.push(new THREE.Vector2(r, DISH_OFF + DISH_DEPTH * (r / DISH_R) ** 2)); }
  shell.push(new THREE.Vector2(DISH_R + 0.015, DISH_OFF + DISH_DEPTH - 0.02));
  for (let i = 16; i >= 0; i--) { const r = DISH_R * i / 16; shell.push(new THREE.Vector2(r, backY(r))); }
  dk.geo(new THREE.LatheGeometry(shell, 48), M.dishWhite);                                             // smooth thick reflector
  dk.geo(new THREE.TorusGeometry(DISH_R + 0.005, 0.04, 8, 48), M.dishWhite, [0, DISH_OFF + DISH_DEPTH - 0.04, 0], [PI / 2, 0, 0]);   // rim roll
  dk.geo(new THREE.TorusGeometry(0.2, 0.025, 6, 24), M.pedestal, [0, DISH_OFF + 0.03, 0], [PI / 2, 0, 0]);                             // feed ring
  dk.cyl(0.14, 0.2, 0.1, 20, M.dishWhite, [0, DISH_OFF + 0.06, 0]);                                    // centre feed bump
  dk.sph(0.14, M.dishWhite, [0, DISH_OFF + 0.1, 0]);
  dk.cyl(0.04, 0.04, 0.16, 8, M.darkSteel, [0, DISH_OFF + 0.24, 0]);
  dk.rbox(0.5, 0.3, 0.5, M.pedestal, [0, 0.1, 0], null, 0.04);                                         // back mount block
  dk.cyl(0.2, 0.26, 0.1, 16, M.plate, [0, -0.06, 0]);
  dk.cyl(0.09, 0.09, 0.9, 12, M.chrome, [0, 0, 0], [0, 0, PI / 2]);                                    // axle stub through the mount
  for (let k = 0; k < 8; k++) {                                                                        // back stiffener ribs
    const a = k / 8 * PI * 2;
    dk.bar(V3(Math.cos(a) * 0.3, backY(0.3) + 0.01, Math.sin(a) * 0.3),
           V3(Math.cos(a) * DISH_R * 0.92, backY(DISH_R * 0.92) + 0.01, Math.sin(a) * DISH_R * 0.92), 0.022, M.dishWhite);
  }
  dk.rbox(0.12, 0.08, 0.16, M.darkSteel, [DISH_R * 0.99, DISH_OFF + DISH_DEPTH + 0.02, 0], null, 0.015);   // rim bracket + tube
  dk.cyl(0.03, 0.03, 0.3, 8, M.steel, [DISH_R * 0.99 + 0.12, DISH_OFF + DISH_DEPTH + 0.02, 0], [0, 0, PI / 2]);
  dk.flush();

  // ================= wheels (stay on the group, not part of the body) =================
  for (const s of SIDES) addRaxWheel(group, M, s * 1.05, WY, FRONT_AXLE_Z, TIRE_R, 0.34, RAX_DIMS.groupScale);
  for (const z of REAR_AXLES) for (const s of SIDES) {                                                 // dual rears
    addRaxWheel(group, M, s * 1.12, WY, z, TIRE_R, 0.3, RAX_DIMS.groupScale);
    addRaxWheel(group, M, s * 0.76, WY, z, TIRE_R, 0.3, RAX_DIMS.groupScale);
  }

  group.userData.radarGroup = radarGroup;
  group.userData.raxBody = root;
  return radarGroup;
}
export const buildRaXPol = buildRax;