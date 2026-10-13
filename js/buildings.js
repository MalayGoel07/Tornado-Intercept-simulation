import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// =====================================================================================
//  buildings.js  -  every building in the game lives here
//    1. FIXED LAYOUT      computeServiceLayout()  -> houses / gas stations / repair shops
//    2. COLLISION         worldColliders(), resolveColliders()
//    3. HOUSES            createHouseKit(), createHouseManager()
//    4. GAS STATION       buildGasStationMesh()   (real-world metres, 24 x 17 m canopy)
//    5. REPAIR SHOP       buildRepairShopMesh()   (28 x 16 m service centre)
//  All meshes use a local frame: origin = building anchor, +z = FRONT (faces the road), y up.
// =====================================================================================

const PI = Math.PI;

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// =====================================================================================
//  1. FIXED LAYOUT
// =====================================================================================
//  Lot footprints in the building's local frame (front = +z).
export const SERVICE_LOT = Object.freeze({
  gas:    Object.freeze({ halfX: 22, zMin: -27, zMax: 14 }),
  repair: Object.freeze({ halfX: 22, zMin: -18, zMax: 16 })
});
export const GAS_INTERACTION_RADIUS = 20;      // measured from the canopy centre
export const REPAIR_INTERACTION_RADIUS = 14;   // measured from REPAIR_INTERACTION_LOCAL
export const REPAIR_INTERACTION_LOCAL = Object.freeze({ x: 0, z: 8 });

//  Which road each lot's FRONT faces: W/E = the road on the west/east edge of the block,
//  S/N = the road on the south/north edge.  bi/bj = block column/row (0..5) between road lines.
const FACES = {
  W: { dx: -1, dz: 0, rot: -PI / 2 },
  E: { dx: 1, dz: 0, rot: PI / 2 },
  S: { dx: 0, dz: -1, rot: PI },
  N: { dx: 0, dz: 1, rot: 0 }
};
const GAS_SLOTS = {
  mainCity:  [{ bi: 3, bj: 3, face: 'W' }, { bi: 1, bj: 2, face: 'E' }],
  northCity: [{ bi: 2, bj: 2, face: 'E' }, { bi: 4, bj: 4, face: 'W' }]
};
const REPAIR_SLOTS = {
  mainCity:  [{ bi: 2, bj: 4, face: 'S' }, { bi: 4, bj: 2, face: 'N' }],
  northCity: [{ bi: 1, bj: 4, face: 'S' }, { bi: 4, bj: 1, face: 'N' }]
};
const HOUSE_FACES = ['S', 'W', 'N', 'E'];

export function computeServiceLayout({
  roadLayout, cityRegions, sidewalkWidth = 1.7, curbWidth = 0.2,
  houseCap = { mainCity: 50, northCity: 32 }, seed = 20260101
}) {
  const spacing = roadLayout.spacing, count = roadLayout.count;
  const edge = roadLayout.halfWidth + curbWidth + sidewalkWidth;   // road centre -> outer sidewalk edge
  const rnd = mulberry32(seed);
  const gasStations = [], repairShops = [], houses = [], lots = [];
  const line = (region, axis, k) => (axis === 'x' ? region.centerX : region.centerZ) + (k - count) * spacing;

  const place = (region, slot, def) => {
    const f = FACES[slot.face];
    const x0 = line(region, 'x', slot.bi), x1 = line(region, 'x', slot.bi + 1);
    const z0 = line(region, 'z', slot.bj), z1 = line(region, 'z', slot.bj + 1);
    const inset = edge + 0.6 + def.zMax;
    let x = (x0 + x1) / 2, z = (z0 + z1) / 2;
    if (f.dx < 0) x = x0 + inset; else if (f.dx > 0) x = x1 - inset;
    if (f.dz < 0) z = z0 + inset; else if (f.dz > 0) z = z1 - inset;
    return { x, z, rotationY: f.rot, face: slot.face };
  };
  const addLot = (p, def) => {
    const c = (def.zMin + def.zMax) / 2;
    lots.push({ cx: p.x + c * Math.sin(p.rotationY), cz: p.z + c * Math.cos(p.rotationY), halfX: def.halfX, halfZ: (def.zMax - def.zMin) / 2, rot: p.rotationY });
  };

  for (const region of cityRegions) {
    const reserved = new Set();
    for (const s of GAS_SLOTS[region.id] || []) {
      reserved.add(`${s.bi},${s.bj}`);
      const p = place(region, s, SERVICE_LOT.gas);
      gasStations.push({ ...p, name: `Gas Station ${gasStations.length + 1}`, cityId: region.id });
      addLot(p, SERVICE_LOT.gas);
    }
    for (const s of REPAIR_SLOTS[region.id] || []) {
      reserved.add(`${s.bi},${s.bj}`);
      const p = place(region, s, SERVICE_LOT.repair);
      repairShops.push({ ...p, cityId: region.id });
      addLot(p, SERVICE_LOT.repair);
    }

    // houses: two per free block, side by side along one road frontage
    const cand = [];
    for (let bj = 0; bj < count * 2; bj++) for (let bi = 0; bi < count * 2; bi++) {
      if (reserved.has(`${bi},${bj}`)) continue;
      const face = HOUSE_FACES[(bi + 2 * bj) % 4], f = FACES[face];
      const x0 = line(region, 'x', bi), x1 = line(region, 'x', bi + 1);
      const z0 = line(region, 'z', bj), z1 = line(region, 'z', bj + 1);
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      for (const side of [-1, 1]) {
        const width = 20 + rnd() * 4, depth = 18 + rnd() * 6, height = 12 + rnd() * 5;
        const drive = 6 + rnd() * 3, materialIndex = Math.floor(rnd() * 3);
        const off = edge + drive + depth / 2, lat = side * 15.5;
        let x, z;
        if (f.dx !== 0) { x = f.dx < 0 ? x0 + off : x1 - off; z = cz + lat; }
        else { z = f.dz < 0 ? z0 + off : z1 - off; x = cx + lat; }
        cand.push({ x, z, rotation: f.rot, width, depth, height, materialIndex, drive, cityId: region.id, key: rnd() });
      }
    }
    cand.sort((a, b) => a.key - b.key);
    houses.push(...cand.slice(0, houseCap[region.id] ?? cand.length));
  }

  return {
    houses, gasStations, repairShops, lots,
    isInLot(x, z, margin = 0) {
      for (const l of lots) {
        const dx = x - l.cx, dz = z - l.cz, c = Math.cos(l.rot), s = Math.sin(l.rot);
        if (Math.abs(dx * c - dz * s) <= l.halfX + margin && Math.abs(dx * s + dz * c) <= l.halfZ + margin) return true;
      }
      return false;
    }
  };
}

// =====================================================================================
//  2. COLLISION
// =====================================================================================
//  local colliders: { x, z, hw, hd } box  |  { x, z, r } circle   (local frame)
export function worldColliders(local, ox, oz, rotY) {
  const c = Math.cos(rotY), s = Math.sin(rotY);
  return local.map(l => {
    const wx = ox + l.x * c + l.z * s, wz = oz - l.x * s + l.z * c;
    return l.r !== undefined
      ? { type: 'circle', x: wx, z: wz, radius: l.r }
      : { type: 'box', x: wx, z: wz, halfWidth: l.hw, halfDepth: l.hd, rotationY: rotY };
  });
}
export function resolveColliders(colliders, vehicle, margin = 1.3, onCollision = null) {
  const p = vehicle.position;
  let hit = false;
  for (const c of colliders) {
    if (c.type === 'circle') {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = c.radius + margin;
      if (d >= min || d < 1e-4) continue;
      p.x = c.x + dx / d * min;
      p.z = c.z + dz / d * min;
      if (onCollision) onCollision(dx / d, dz / d);
    } else {
      const cs = Math.cos(c.rotationY), sn = Math.sin(c.rotationY);
      const dx = p.x - c.x, dz = p.z - c.z;
      const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
      const ox = c.halfWidth + margin - Math.abs(lx), oz = c.halfDepth + margin - Math.abs(lz);
      if (ox <= 0 || oz <= 0) continue;
      if (ox < oz) {
        const side = Math.sign(lx || 1);
        const px = side * ox;
        p.x += px * cs; p.z -= px * sn;
        if (onCollision) onCollision(side * cs, -side * sn);
      } else {
        const side = Math.sign(lz || 1);
        const pz = side * oz;
        p.x += pz * sn; p.z += pz * cs;
        if (onCollision) onCollision(side * sn, side * cs);
      }
    }
    hit = true;
  }
  return hit;
}

// =====================================================================================
//  shared mesh helpers
// =====================================================================================
const _e = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
const mat4 = (x, y, z, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_e.set(rx, ry, rz)), ONE);

function makeBatcher(target, shadow = true) {
  const buckets = new Map();
  return {
    add(geometry, material, matrix) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      if (matrix) g.applyMatrix4(matrix);
      for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
      if (!buckets.has(material)) buckets.set(material, []);
      buckets.get(material).push(g);
    },
    flush() {
      const out = [];
      for (const [material, list] of buckets) {
        const merged = mergeGeometries(list, false);
        list.forEach(g => g.dispose());
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, material);
        mesh.castShadow = shadow;
        mesh.receiveShadow = shadow;
        target.add(mesh);
        out.push(mesh);
      }
      buckets.clear();
      return out;
    }
  };
}

function tiledBox(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return g;
}

function kit(target, shadow) {
  const B = makeBatcher(target, shadow), k = { B };
  k.add = (g, m, x = 0, y = 0, z = 0, rx, ry, rz) => B.add(g, m, mat4(x, y, z, rx, ry, rz));
  k.box = (w, h, d, m, x, y, z, rx, ry, rz) => k.add(new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz);
  k.rbox = (w, h, d, r, m, x, y, z, rx, ry, rz) =>
    k.add(new RoundedBoxGeometry(w, h, d, 2, Math.max(0.005, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002))), m, x, y, z, rx, ry, rz);
  k.tbox = (w, h, d, m, x, y, z, tile = 2) => k.add(tiledBox(w, h, d, tile), m, x, y, z);
  k.cyl = (rt, rb, h, m, x, y, z, seg = 12, rx, ry, rz) => k.add(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z, rx, ry, rz);
  k.sph = (r, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, 12, 8); g.scale(sx, sy, sz); k.add(g, m, x, y, z); };
  k.plane = (w, h, m, x, y, z, rx, ry, rz) => k.add(new THREE.PlaneGeometry(w, h), m, x, y, z, rx, ry, rz);
  k.bar = (a, b, r, m, seg = 6) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    if (len < 0.001) return;
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.normalize());
    B.add(new THREE.CylinderGeometry(r, r, len, seg), m, new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, ONE));
  };
  k.tube = (pts, r, m, seg = 10) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])));
    B.add(new THREE.TubeGeometry(curve, seg, r, 5, false), m, new THREE.Matrix4());
  };
  k.flush = () => B.flush();
  return k;
}

function ctex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function textTex(lines, { w = 512, h = 128, bg = '#b22222', fg = '#ffffff', size = 40, border = true } = {}) {
  return ctex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    if (border) { g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12); }
    g.fillStyle = fg; g.font = `bold ${size}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lh = size * 1.15, y0 = h / 2 - ((lines.length - 1) * lh) / 2;
    lines.forEach((l, i) => g.fillText(l, w / 2, y0 + i * lh));
  }, false);
}

// ------------------------------------------------------------------ shared materials / textures
let MATS = null;
function mats() {
  if (MATS) return MATS;
  const R = mulberry32(90210);
  const std = (color, metalness = 0.1, roughness = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const tmat = (map, roughness = 0.8, metalness = 0.05, extra = {}) => new THREE.MeshStandardMaterial({ map, roughness, metalness, ...extra });
  const glow = (map, intensity = 0.7) => new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: intensity, roughness: 0.45 });
  const led = (color, emissive, intensity) => std(color, 0, 0.4, { emissive, emissiveIntensity: intensity });
  const speck = (base, flecks, n = 2600) => (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) {
      g.globalAlpha = R() * 0.22;
      g.fillStyle = flecks[Math.floor(R() * flecks.length)];
      const s = R() < 0.94 ? 1 : 3;
      g.fillRect(R() * w, R() * h, s, s);
    }
    g.globalAlpha = 1;
  };
  const corr = (base) => ctex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 32; i++) {
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(i * 8, 0, 3, h);
      g.fillStyle = 'rgba(0,0,0,0.20)'; g.fillRect(i * 8 + 5, 0, 3, h);
    }
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(40,30,20,${R() * 0.08})`; g.fillRect(R() * w, R() * h * 0.5, 1 + R() * 3, 30 + R() * 140); }
  });
  const brick = (base) => ctex(128, 128, (g, w, h) => {
    g.fillStyle = '#6e5f55'; g.fillRect(0, 0, w, h);
    const bh = 8, bw = 20;
    for (let r = 0; r < h / bh; r++) for (let c = -1; c < w / bw + 1; c++) {
      const s = 1 + (R() - 0.5) * 0.28, off = (r % 2) * bw / 2;
      g.fillStyle = `rgb(${Math.min(255, base[0] * s) | 0},${Math.min(255, base[1] * s) | 0},${Math.min(255, base[2] * s) | 0})`;
      g.fillRect(c * bw + off + 1, r * bh + 1, bw - 2, bh - 2);
    }
  });

  const concreteTex = ctex(256, 256, speck('#a8a59c', ['#8f8c83', '#b9b6ac', '#7f7c74']));
  const asphaltTex = ctex(256, 256, speck('#34383b', ['#222629', '#4a4e51', '#5a5c58'], 3500));
  const eifsTex = ctex(256, 256, (g, w, h) => { speck('#d8d3c4', ['#c4bfb0', '#e6e1d3'], 1800)(g, w, h); g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, 0, w, 2); g.fillRect(0, 0, 2, h); });
  const cmuTex = ctex(128, 128, (g, w, h) => {
    g.fillStyle = '#8c887d'; g.fillRect(0, 0, w, h);
    const bw = 32, bh = 16;
    for (let r = 0; r < h / bh; r++) for (let c = -1; c < w / bw + 1; c++) {
      const off = (r % 2) * bw / 2, s = 0.92 + R() * 0.12;
      g.fillStyle = `rgb(${185 * s | 0},${181 * s | 0},${170 * s | 0})`;
      g.fillRect(c * bw + off + 1, r * bh + 1, bw - 2, bh - 2);
    }
  });
  const tileTex = ctex(128, 128, (g, w, h) => {
    g.fillStyle = '#b8b6ae'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ecebe5';
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) g.fillRect(i * 64 + 2, j * 64 + 2, 60, 60);
  });
  const fasciaTex = ctex(512, 64, (g, w, h) => {
    g.fillStyle = '#f1efe8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8291f'; g.fillRect(0, 0, w, 12);
    g.fillStyle = '#153a6b'; g.fillRect(0, h - 18, w, 18);
  }, false);
  const soffitTex = ctex(256, 256, (g, w, h) => {
    g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(120,118,110,.45)'; g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke(); }
  });
  const productTex = ctex(256, 128, (g, w, h) => {
    g.fillStyle = '#e4e2da'; g.fillRect(0, 0, w, h);
    const cols = ['#c8291f', '#153a6b', '#e0b62d', '#2f7a4a', '#f08a1a', '#7b3f9e', '#d9d9d2'];
    for (let r = 0; r < 4; r++) {
      g.fillStyle = '#9aa0a5'; g.fillRect(0, r * 32 + 28, w, 3);
      for (let c = 0; c < 22; c++) { g.fillStyle = cols[Math.floor(R() * cols.length)]; g.fillRect(c * 11.6 + 1, r * 32 + 4 + R() * 6, 9, 22 - R() * 6); }
    }
  }, false);
  const coolerTex = ctex(128, 256, (g, w, h) => {
    g.fillStyle = '#dbe7ef'; g.fillRect(0, 0, w, h);
    const cols = ['#c8291f', '#2f7a4a', '#f0b020', '#153a6b', '#e8e8e8'];
    for (let r = 0; r < 5; r++) {
      g.fillStyle = '#8f9aa3'; g.fillRect(0, r * 50 + 44, w, 3);
      for (let c = 0; c < 8; c++) { g.fillStyle = cols[Math.floor(R() * cols.length)]; g.fillRect(c * 15 + 3, r * 50 + 8, 10, 36); }
    }
    g.strokeStyle = '#2a2f33'; g.lineWidth = 6; g.strokeRect(0, 0, w, h);
  }, false);
  const screenTex = ctex(128, 96, (g) => {
    g.fillStyle = '#04241a'; g.fillRect(0, 0, 128, 96);
    g.fillStyle = '#35ff9c'; g.font = 'bold 20px monospace'; g.textAlign = 'center';
    g.fillText('PRESS', 64, 30); g.fillText('START', 64, 55);
    g.fillStyle = '#1fae6a'; g.fillRect(10, 70, 108, 14);
  }, false);
  const priceTex = ctex(256, 320, (g) => {
    g.fillStyle = '#0a0a0a'; g.fillRect(0, 0, 256, 320);
    g.fillStyle = '#111'; g.fillRect(8, 8, 240, 304);
    g.font = 'bold 34px monospace'; g.textAlign = 'left'; g.textBaseline = 'middle';
    [['#ff2f2f', 'REG', '3.79'], ['#ffb52e', 'PLUS', '4.09'], ['#4dff88', 'PREM', '4.39'], ['#9fd0ff', 'DSL', '4.35']].forEach(([c, l, p], i) => {
      g.fillStyle = c; g.fillText(l, 20, 48 + i * 72); g.fillText(p, 150, 48 + i * 72);
    });
  }, false);
  const arrowTex = ctex(128, 256, (g) => {
    g.clearRect(0, 0, 128, 256);
    g.fillStyle = 'rgba(238,232,214,.9)';
    g.beginPath(); g.moveTo(64, 20); g.lineTo(104, 90); g.lineTo(80, 90); g.lineTo(80, 236); g.lineTo(48, 236); g.lineTo(48, 90); g.lineTo(24, 90); g.closePath(); g.fill();
  }, false);
  const chainTex = ctex(64, 64, (g) => {
    g.strokeStyle = 'rgba(205,210,213,0.95)'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(0, 32); g.lineTo(32, 0); g.lineTo(64, 32); g.lineTo(32, 64); g.closePath(); g.stroke();
  });
  const pegTex = ctex(64, 64, (g) => {
    g.fillStyle = '#8a7a5c'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#3d3424';
    for (let i = 4; i < 64; i += 8) for (let j = 4; j < 64; j += 8) g.fillRect(i, j, 2, 2);
  });

  MATS = {
    concrete: tmat(concreteTex, 0.92, 0.02),
    asphalt: tmat(asphaltTex, 0.95, 0.02),
    curb: std(0xc9c5b8, 0, 0.85),
    joint: std(0x55575a, 0, 0.9),
    white: std(0xe8e5d8, 0, 0.8), yellow: std(0xe0b62d, 0.2, 0.5), red: std(0xb5121b, 0.3, 0.5),
    blue: std(0x153a6b, 0.2, 0.5), blueP: std(0x1f5fb0, 0, 0.8), orange: std(0xf07a1a, 0.1, 0.6), green: std(0x2f5a3c, 0.3, 0.6),
    brick: tmat(brick([150, 78, 58]), 0.95, 0.02),
    cmu: tmat(cmuTex, 0.92, 0.02),
    eifs: tmat(eifsTex, 0.85, 0.02),
    panelRed: tmat(corr('#8f1d1d'), 0.55, 0.3),
    panelGrey: tmat(corr('#8d979c'), 0.6, 0.3),
    roof: tmat(ctex(128, 128, speck('#585d61', ['#4a4f53', '#6a6f73'], 1200)), 0.8, 0.1),
    steel: std(0x7d858b, 0.8, 0.4), galv: std(0xb2b9be, 0.85, 0.32), aluminum: std(0xc3c8cc, 0.85, 0.3),
    dark: std(0x23282c, 0.7, 0.45), black: std(0x0c0d0e, 0.3, 0.8), rubber: std(0x08090a, 0, 0.95),
    rim: std(0x9aa2a8, 0.9, 0.3),
    doorWhite: std(0xdfe2e0, 0.4, 0.45),
    glassDay: std(0x6d97ad, 0.55, 0.06, { transparent: true, opacity: 0.38, depthWrite: false }),
    glassDark: std(0x14242e, 0.7, 0.1),
    skylight: std(0xbfe0ef, 0.2, 0.2, { transparent: true, opacity: 0.55 }),
    floorTile: tmat(tileTex, 0.5, 0.05),
    epoxy: tmat(ctex(128, 128, speck('#6d747a', ['#5f666c', '#7b8288'], 900)), 0.45, 0.1),
    ceiling: glow(soffitTex, 0.55),
    soffit: glow(soffitTex, 0.5),
    ledWarm: led(0xfff1c0, 0xffd88a, 1.6), ledWhite: led(0xfffbe6, 0xfffbe6, 1.4), ledBlue: led(0x3aa0ff, 0x1d7cff, 1.8),
    grass: std(0x4c6b34, 0, 1), foliage: std(0x2f5b2e, 0, 0.95),
    columnWhite: new THREE.MeshPhysicalMaterial({ color: 0xe7e4da, roughness: 0.5, metalness: 0.08, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
    fascia: new THREE.MeshPhysicalMaterial({ map: fasciaTex, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 }),
    roofCap: std(0xe6e4dc, 0.3, 0.6),
    pumpBody: new THREE.MeshPhysicalMaterial({ color: 0xf0efe8, roughness: 0.38, metalness: 0.06, clearcoat: 0.5, clearcoatRoughness: 0.25 }),
    pumpBlue: std(0x153a6b, 0.15, 0.4), pumpRed: std(0xc8291f, 0.1, 0.4),
    pumpScreen: glow(screenTex, 0.9),
    nozzle: std(0x2a2d30, 0.7, 0.35), hose: std(0x161616, 0, 0.85),
    shelf: std(0xcfd2d4, 0.4, 0.5), counter: std(0x2f3a45, 0.2, 0.5), wood: std(0x8a6a44, 0, 0.9),
    products: glow(productTex, 0.5), cooler: glow(coolerTex, 0.8),
    liftYellow: std(0xe0b62d, 0.4, 0.45),
    peg: tmat(pegTex, 0.9, 0), iceBlue: std(0x1c5fa8, 0.1, 0.5),
    arrow: new THREE.MeshStandardMaterial({ map: arrowTex, transparent: true, roughness: 0.9, depthWrite: false }),
    chain: new THREE.MeshStandardMaterial({ map: chainTex, alphaTest: 0.25, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 }),
    dishMat: std(0xbfc3c4, 0.55, 0.35, { side: THREE.DoubleSide }),
    brandFascia: glow(textTex(['TWISTER FUEL  ·  OPEN 24 HOURS'], { w: 1024, h: 128, bg: '#153a6b', size: 62 }), 0.7),
    signMart: glow(textTex(['TWISTER MART'], { w: 1024, h: 128, bg: '#153a6b', size: 80 }), 0.7),
    pylonHeader: glow(textTex(['TWISTER', 'FUEL'], { w: 512, h: 256, bg: '#c8291f', size: 78 }), 0.8),
    pylonBoard: glow(priceTex, 0.9),
    airSign: glow(textTex(['AIR', 'FREE'], { w: 256, h: 128, bg: '#153a6b', size: 42 }), 0.6),
    signRepair: glow(textTex(['AUTO REPAIR SHOP'], { w: 1024, h: 128, bg: '#b22222', size: 82 }), 1.0),
    signRepairSub: glow(textTex(['TIRES · BRAKES · OIL · DIAGNOSTICS'], { w: 1024, h: 128, bg: '#1d2329', size: 50 }), 0.6),
    pylonRepairHeader: glow(textTex(['REPAIR', 'SHOP'], { w: 512, h: 256, bg: '#b22222', size: 84 }), 0.9),
    pylonRepair: glow(textTex(['TIRES', 'BRAKES', 'OIL'], { w: 256, h: 320, bg: '#1d2329', fg: '#ffd54a', size: 52 }), 0.7)
  };
  return MATS;
}

// ------------------------------------------------------------------ shared props
function ladder(k, m, x, z, y0, y1, ry = 0) {
  const c = Math.cos(ry), s = Math.sin(ry);
  const P = (lx, y) => [x + lx * c, y, z - lx * s];
  k.bar(P(-0.25, y0), P(-0.25, y1), 0.025, m.galv, 5);
  k.bar(P(0.25, y0), P(0.25, y1), 0.025, m.galv, 5);
  for (let y = y0 + 0.4; y < y1; y += 0.4) k.bar(P(-0.25, y), P(0.25, y), 0.015, m.galv, 4);
}
function lightMast(k, m, x, z, h = 9) {
  k.cyl(0.3, 0.36, 0.5, m.concrete, x, 0.25, z, 10);
  k.cyl(0.1, 0.17, h, m.steel, x, h / 2 + 0.5, z, 10);
  k.box(2.4, 0.1, 0.1, m.steel, x, h + 0.5, z);
  for (const s of [-1, 1]) {
    k.box(0.8, 0.18, 0.5, m.dark, x + s * 0.9, h + 0.42, z);
    k.box(0.7, 0.03, 0.42, m.ledWarm, x + s * 0.9, h + 0.32, z);
  }
}
function pylonSign(k, m, x, z, headerMat, boardMat) {
  k.cyl(0.55, 0.65, 0.5, m.concrete, x, 0.25, z, 12);
  k.cyl(0.22, 0.26, 8.4, m.steel, x, 4.7, z, 12);
  k.box(3.0, 1.2, 0.5, m.dark, x, 8.9, z);
  k.box(3.0, 2.7, 0.5, m.dark, x, 6.6, z);
  for (const sf of [-1, 1]) {
    k.plane(2.8, 1.0, headerMat, x, 8.9, z + sf * 0.26, 0, sf > 0 ? 0 : PI, 0);
    k.plane(2.8, 2.5, boardMat, x, 6.6, z + sf * 0.26, 0, sf > 0 ? 0 : PI, 0);
  }
  k.box(3.1, 0.08, 0.6, m.aluminum, x, 9.55, z);
}
function dumpsterEnclosure(k, m, x, z, w = 4.6, d = 3.6) {
  const h = 2.1;
  k.tbox(w, h, 0.28, m.cmu, x, h / 2, z - d / 2, 1.3);
  for (const s of [-1, 1]) k.tbox(0.28, h, d, m.cmu, x + s * w / 2, h / 2, z, 1.3);
  for (const s of [-1, 1]) {
    k.box(w / 2 - 0.15, 1.9, 0.07, m.steel, x + s * w / 4, 1.0, z + d / 2);
    k.box(0.12, 2.0, 0.12, m.dark, x + s * (w / 2 - 0.1), 1.0, z + d / 2);
  }
  k.box(2.0, 1.15, 1.5, m.green, x, 0.8, z - 0.3);
  k.box(2.05, 0.08, 0.75, m.dark, x, 1.4, z - 0.7);
  k.box(2.05, 0.08, 0.75, m.dark, x, 1.45, z + 0.05, -0.12);
  for (const s of [-1, 1]) k.cyl(0.1, 0.1, 0.1, m.rubber, x + s * 0.8, 0.12, z + 0.4, 8, 0, 0, PI / 2);
}
function shrubRow(k, m, x0, x1, z) {
  k.box(x1 - x0 - 0.3, 0.12, 1.6, m.grass, (x0 + x1) / 2, 0.06, z);
  for (let x = x0 + 1.0; x < x1 - 0.5; x += 2.4) k.sph(0.65, m.foliage, x, 0.7, z, 1, 0.85, 1);
}

// =====================================================================================
//  3. HOUSES
// =====================================================================================
export function createHouseKit({ scene, structures, lampGlowMaterial, litWindowMaterial, createSurfaceTexture, litWindowChance = 0.3 }) {
  const mk = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const buildingMaterials = [
    new THREE.MeshStandardMaterial({ color: 0x9b6f52, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x687d8c, roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: 0x927f67, roughness: 0.9 })
  ];
  const sidingTextures = [
    createSurfaceTexture('#9b6f52', ['#7f5a41', '#b1815f', '#8c6349'], 3, 22),
    createSurfaceTexture('#687d8c', ['#54656f', '#7a92a3', '#5f717d'], 3, 22),
    createSurfaceTexture('#927f67', ['#786655', '#a5917a', '#8a7561'], 3, 22)
  ];
  buildingMaterials.forEach((mt, i) => { mt.map = sidingTextures[i]; mt.needsUpdate = true; });
  const houseTrimMaterial = mk(0xd4d0c4, 0.78);
  const houseRoofMaterial = mk(0x34383b, 0.92);
  houseRoofMaterial.map = createSurfaceTexture('#34383b', ['#25282a', '#404448', '#2c2f31'], 10, 30);
  const houseWoodMaterial = mk(0x59402e, 0.8);
  const houseGlassMaterial = new THREE.MeshStandardMaterial({ color: 0x9dc8e8, emissive: 0x163044, emissiveIntensity: 0.3, roughness: 0.2, metalness: 0.08 });
  const houseGarageMaterial = mk(0x303437, 0.75);
  const houseMetalMaterial = mk(0x73777a, 0.62, 0.45);
  const foundationMaterial = new THREE.MeshStandardMaterial({ color: 0xb7ada0, map: createSurfaceTexture('#8a7e72', ['#6f6459', '#a09284', '#7a6e62'], 20, 4), roughness: 0.88 });
  const shutterMaterial = mk(0x2f4a3a, 0.75);
  const gutterMaterial = mk(0x54595d, 0.4, 0.5);
  const ventMaterial = mk(0x1c1e20, 0.7, 0.2);
  const mailboxPostMaterial = mk(0x3c3f42, 0.5, 0.4);
  const mailboxMaterial = mk(0x2e5f3b, 0.55, 0.15);
  const doorMaterial = mk(0x2d241e, 0.72, 0.08);
  const drivewayMaterial = mk(0x636566, 0.82, 0.03);

  function addBuilding(position, width, depth, height, materialIndex, rotation = 0, drivewayLength = 0, cityId = 'mainCity') {
    const building = new THREE.Group();
    building.position.copy(position); building.rotation.y = rotation;
    const swaps = Math.abs(Math.sin(rotation)) > 0.5;
    building.userData.collisionHalfWidth = (swaps ? depth : width) / 2;
    building.userData.collisionHalfDepth = (swaps ? width : depth) / 2;
    building.userData.dimensions = { width, depth, height, materialIndex };
    const wallMaterial = buildingMaterials[materialIndex % buildingMaterials.length], twoStory = height > 7;
    const core = makeBatcher(building, true), mid = makeBatcher(building), near = makeBatcher(building);
    const roof = makeBatcher(building, true), windows = makeBatcher(building);
    const P = (b, geo, mt, x, y, z, rx = 0, ry = 0, rz = 0) => b.add(geo, mt, mat4(x, y, z, rx, ry, rz));
    const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    if (drivewayLength > 0) {
      P(mid, B(2.8, 0.045, drivewayLength), drivewayMaterial, 0, 0.025, depth / 2 + drivewayLength / 2);
      for (let i = 0; i < 3; i++) P(mid, B(2.82, 0.01, 0.03), houseGarageMaterial, 0, 0.05, depth / 2 + drivewayLength * ((i + 1) / 4));
      P(mid, new THREE.CylinderGeometry(0.035, 0.045, 0.95, 8), mailboxPostMaterial, -1.7, 0.475, depth / 2 + drivewayLength - 0.3);
      P(mid, new RoundedBoxGeometry(0.16, 0.18, 0.36, 2, 0.05), mailboxMaterial, -1.7, 0.98, depth / 2 + drivewayLength - 0.3);
    }
    P(core, new THREE.BoxGeometry(width, height, depth, 3, 3, 3), wallMaterial, 0, height / 2, 0);
    if (twoStory) P(mid, B(width + 0.05, 0.1, depth + 0.05), houseTrimMaterial, 0, height * 0.52, 0);
    P(mid, B(width + 0.18, 0.35, depth + 0.18), foundationMaterial, 0, 0.18, 0);
    P(mid, B(width + 0.12, 0.12, depth + 0.12), houseTrimMaterial, 0, 0.38, 0);
    const ventCount = Math.max(2, Math.round(width / 5));
    for (let i = 0; i < ventCount; i++) P(mid, B(0.35, 0.14, 0.02), ventMaterial, ((i + 0.5) / ventCount - 0.5) * width * 0.85, 0.28, depth / 2 + 0.1);
    const roofHeight = THREE.MathUtils.clamp(height * 0.22, 1.5, 2.4), roofAngle = Math.atan2(roofHeight, width * 0.5);
    const roofGeo = B(width * 0.59, 0.22, depth + 0.72);
    P(roof, roofGeo, houseRoofMaterial, -width * 0.245, height + roofHeight * 0.5, 0, 0, 0, roofAngle);
    P(roof, roofGeo, houseRoofMaterial, width * 0.245, height + roofHeight * 0.5, 0, 0, 0, -roofAngle);
    for (const s of [-1, 1]) P(mid, B(0.09, 0.09, depth + 0.78), gutterMaterial, s * width * 0.497, height - width * 0.295 * Math.tan(roofAngle) + 0.02, 0);
    for (const z of [depth / 2 + 0.38, -depth / 2 - 0.38]) P(mid, B(width * 0.95, 0.12, 0.18), houseTrimMaterial, 0, height + 0.12, z);
    P(core, B(width * 0.1, 0.2, depth + 0.9), houseMetalMaterial, 0, height + roofHeight, 0);
    P(mid, B(width * 0.13, 0.1, depth + 0.96), houseTrimMaterial, 0, height + roofHeight + 0.1, 0);
    for (const zs of [-1, 1]) P(near, new THREE.CylinderGeometry(0.28, 0.28, 0.06, 6), ventMaterial, 0, height + roofHeight * 0.55, zs * (depth / 2 + 0.34), Math.PI / 2, 0, Math.PI / 6);
    const ww = Math.min(1.35, width * 0.19), wh = Math.min(1.25, height * 0.2);
    const addWindow = (x, y, z, ry = 0) => {
      const M = mat4(x, y, z, 0, ry, 0), w = (geo, mt, px, py, pz) => windows.add(geo, mt, M.clone().multiply(mat4(px, py, pz))), ft = 0.09;
      w(B(ww, wh, 0.07), Math.random() < litWindowChance ? litWindowMaterial : houseGlassMaterial, 0, 0, 0.025);
      w(B(ww + 0.16, ft, 0.11), houseTrimMaterial, 0, wh / 2 + 0.05, 0); w(B(ww + 0.16, ft, 0.11), houseTrimMaterial, 0, -wh / 2 - 0.05, 0);
      w(B(ww + 0.3, 0.06, 0.16), houseTrimMaterial, 0, -wh / 2 - 0.13, 0.03);
      w(B(ft, wh + 0.16, 0.11), houseTrimMaterial, -ww / 2 - 0.05, 0, 0); w(B(ft, wh + 0.16, 0.11), houseTrimMaterial, ww / 2 + 0.05, 0, 0);
      w(B(0.055, wh, 0.12), houseTrimMaterial, 0, 0, 0); w(B(ww, 0.055, 0.12), houseTrimMaterial, 0, 0, 0);
      for (const s of [-1, 1]) w(B(ww * 0.42, wh + 0.16, 0.05), shutterMaterial, s * (ww / 2 + 0.05 + ww * 0.24), 0, -0.01);
    };
    const fwc = width > 12 ? 3 : 2, floorY = twoStory ? [height * 0.32, height * 0.74] : [height * 0.58];
    for (const fy of floorY) for (let i = 0; i < fwc; i++) addWindow(((i + 1) / (fwc + 1) - 0.5) * width * 0.72, fy, depth / 2 + 0.055, 0);
    if (width > 11) for (const fy of floorY) { addWindow(-width * 0.25, fy, -depth / 2 - 0.055, Math.PI); addWindow(width * 0.25, fy, -depth / 2 - 0.055, Math.PI); }
    if (depth > 7) {
      const n = Math.max(2, Math.floor(depth / 5));
      for (const fy of floorY) for (let i = 0; i < n; i++) { const z = ((i + 1) / (n + 1) - 0.5) * depth * 0.72; addWindow(-width / 2 - 0.055, fy, z, Math.PI / 2); addWindow(width / 2 + 0.055, fy, z, -Math.PI / 2); }
    }
    const dw = Math.min(1.15, width * 0.15), dh = Math.min(2.25, height * 0.4);
    P(near, B(dw, dh, 0.12), doorMaterial, 0, dh / 2 + 0.35, depth / 2 + 0.07);
    P(near, B(dw * 0.3, dh * 0.35, 0.03), houseGlassMaterial, 0, dh * 0.72 + 0.35, depth / 2 + 0.135);
    P(near, B(dw + 0.25, 0.14, 0.16), houseTrimMaterial, 0, dh + 0.42, depth / 2 + 0.09);
    P(near, B(0.13, dh, 0.16), houseTrimMaterial, -dw / 2 - 0.06, dh / 2 + 0.35, depth / 2 + 0.09);
    P(near, B(0.13, dh, 0.16), houseTrimMaterial, dw / 2 + 0.06, dh / 2 + 0.35, depth / 2 + 0.09);
    P(mid, new THREE.SphereGeometry(0.055, 8, 6), houseMetalMaterial, dw * 0.27, dh * 0.48 + 0.35, depth / 2 + 0.15);
    const pw = Math.min(width * 0.42, 5.5), rh = 0.85;
    P(mid, B(pw, 0.18, 1.65), houseWoodMaterial, 0, 0.1, depth / 2 + 0.85);
    P(mid, B(pw + 0.25, 0.14, 1.8), houseRoofMaterial, 0, 3, depth / 2 + 0.85);
    for (const x of [-pw / 2 + 0.35, -pw / 6, pw / 6, pw / 2 - 0.35]) P(mid, B(0.06, rh, 0.06), houseTrimMaterial, x, rh / 2 + 0.19, depth / 2 + 1.6);
    P(mid, B(pw - 0.5, 0.06, 0.06), houseTrimMaterial, 0, rh + 0.19, depth / 2 + 1.6);
    for (const x of [-pw / 2 + 0.25, pw / 2 - 0.25]) P(mid, B(0.18, 1.7, 0.18), houseTrimMaterial, x, 0.95, depth / 2 + 1.42);
    P(mid, B(Math.min(1.7, pw * 0.45), 0.18, 0.55), houseTrimMaterial, 0, 0.1, depth / 2 + 1.9);
    if (width > 11) {
      const gw = width * 0.32, gh = 3;
      P(near, B(gw, gh, 0.13), houseGarageMaterial, width * 0.27, gh / 2 + 0.12, depth / 2 + 0.08);
      for (let i = 0; i < 5; i++) P(near, B(gw * 0.88, 0.045, 0.15), houseMetalMaterial, width * 0.27, 0.35 + i * (gh / 5), depth / 2 + 0.16);
      P(mid, B(gw + 0.16, 0.12, 0.17), houseTrimMaterial, width * 0.27, gh + 0.2, depth / 2 + 0.08);
      P(mid, B(0.12, 0.16, 0.08), lampGlowMaterial, width * 0.27 - gw / 2 - 0.15, gh * 0.75 + 0.12, depth / 2 + 0.1);
    }
    if (height > 6) {
      const cx = width * 0.22, cy = height + roofHeight * 0.65, cz = -depth * 0.12;
      P(near, B(0.65, 1.5, 0.65), houseTrimMaterial, cx, cy, cz);
      P(mid, B(0.82, 0.12, 0.82), houseMetalMaterial, cx, cy + 0.78, cz);
      P(mid, B(0.58, 0.1, 0.58), houseTrimMaterial, cx, cy + 0.86, cz);
    }
    const acX = -width * 0.28, acZ = -depth / 2 - 0.38;
    P(mid, B(0.85, 0.6, 0.7), houseMetalMaterial, acX, 0.9, acZ);
    P(mid, B(0.92, 0.08, 0.76), houseTrimMaterial, acX, 1.24, acZ);
    P(mid, new THREE.CylinderGeometry(0.18, 0.18, 0.04, 12), houseGarageMaterial, acX, 0.9, acZ - 0.36, Math.PI / 2);
    const wallMeshes = core.flush();
    building.userData.damageParts = {
      walls: wallMeshes,
      roof: roof.flush(),
      windows: windows.flush()
    };
    building.userData.lodFarDetails = mid.flush();
    building.userData.lodDetails = near.flush();
    scene.add(building);
    const rec = { object: building, type: 'building', destroyed: false, damage: 0, damageStage: 0, cityId };
    structures.push(rec);
    return rec;
  }

  return { addBuilding, buildingMaterials };
}

//  Fixed house slots: spawn once, and put the SAME house back in the SAME place after a tornado.
export function createHouseManager({ addBuilding, structures, slots }) {
  const live = new Map();
  const spawn = (s) => live.set(s, addBuilding(new THREE.Vector3(s.x, 0, s.z), s.width, s.depth, s.height, s.materialIndex, s.rotation, s.drive, s.cityId));
  return {
    populate() { slots.forEach(spawn); },
    respawn(canRespawn = () => true) {
      for (const s of slots) {
        const rec = live.get(s);
        if (rec && !rec.destroyed) continue;
        if (!canRespawn(s)) continue;
        if (rec) { const i = structures.indexOf(rec); if (i >= 0) structures.splice(i, 1); }
        spawn(s);
      }
    }
  };
}

// =====================================================================================
//  4. GAS STATION   (local metres; vehicles here are ~1.25x real size, so lanes are generous)
// =====================================================================================
//   lot x -22..22, z -27..14      canopy 24 x 17 m, 5.6 m clear (Dow-6 fits)
//   2 islands (z = +-3.5), 4 dispensers = 8 fuelling positions, store 22 x 9.5 m at the back
export function buildGasStationMesh() {
  const m = mats();
  const group = new THREE.Group();
  const S = kit(group, true), G = kit(group, false);
  const colliders = [];
  const col = (x, z, hw, hd) => colliders.push({ x, z, hw, hd });
  const colC = (x, z, r) => colliders.push({ x, z, r });
  const paint = (w, d, mt, x, z, y = 0.064) => G.box(w, 0.004, d, mt, x, y, z);

  // ---------------------------------------------------------------- ground
  G.tbox(44, 0.06, 41, m.asphalt, 0, 0.03, -6.5, 10);
  G.tbox(26, 0.09, 19, m.concrete, 0, 0.045, 0, 4);
  for (let x = -12; x <= 12; x += 4) G.box(0.04, 0.004, 19, m.joint, x, 0.092, 0);
  for (let z = -8; z <= 8; z += 4) G.box(26, 0.004, 0.04, m.joint, 0, 0.092, z);
  const driveGaps = [[-22, -18.5], [-9.5, 9.5], [18.5, 22]];
  for (const [a, b] of driveGaps) { G.box(b - a, 0.16, 0.3, m.curb, (a + b) / 2, 0.08, 13.85); shrubRow(S, m, a, b, 12.9); }
  G.box(0.3, 0.16, 41, m.curb, -21.85, 0.08, -6.5);
  G.box(0.3, 0.16, 41, m.curb, 21.85, 0.08, -6.5);
  G.box(44, 0.16, 0.3, m.curb, 0, 0.08, -26.85);
  for (const x of [-14, 14]) G.box(9, 0.1, 2.7, m.concrete, x, 0.05, 15.35);   // driveway aprons to the road
  // markings
  G.plane(1.2, 2.4, m.arrow, -14, 0.066, 9.5, -PI / 2, 0, 0);
  G.plane(1.2, 2.4, m.arrow, 14, 0.066, 9.5, -PI / 2, 0, PI);
  paint(8.4, 0.3, m.white, 14, 12.2);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) paint(5.5, 0.1, m.white, s * 19.25, -21.5 + i * 2.9);
    for (let i = 0; i < 4; i++) S.box(0.22, 0.14, 1.8, m.curb, s * 21.2, 0.07, -21.5 + i * 2.9 + 1.45);
  }
  paint(5.0, 2.6, m.blueP, 19.25, -21.5 + 3 * 2.9 + 1.45, 0.062);

  // ---------------------------------------------------------------- islands + dispensers
  const ISL = 0.24;
  const pump = (px, iz) => {
    const y0 = ISL;
    S.box(1.12, 0.16, 0.76, m.dark, px, y0 + 0.08, iz);
    S.rbox(0.98, 1.05, 0.64, 0.05, m.pumpBody, px, y0 + 0.685, iz);
    S.rbox(1.02, 0.68, 0.68, 0.07, m.pumpBlue, px, y0 + 1.55, iz);
    S.box(1.06, 0.06, 0.72, m.dark, px, y0 + 1.92, iz);
    S.box(0.8, 0.05, 0.5, m.ledBlue, px, y0 + 1.97, iz);
    for (const sf of [-1, 1]) {
      const zf = iz + sf * 0.345, ry = sf > 0 ? 0 : PI;
      S.plane(0.46, 0.24, m.pumpScreen, px, y0 + 1.66, zf + sf * 0.003, 0, ry, 0);
      S.box(0.3, 0.2, 0.06, m.dark, px, y0 + 1.38, zf + sf * 0.02);
      S.box(0.06, 0.03, 0.02, m.ledWhite, px + 0.08, y0 + 1.46, zf + sf * 0.055);
      S.plane(0.92, 0.1, m.pumpRed, px, y0 + 1.25, zf + sf * 0.003, 0, ry, 0);
      [[m.red, -0.22], [m.orange, 0], [m.green, 0.22]].forEach(([mt, dx]) => S.box(0.14, 0.08, 0.03, mt, px + dx, y0 + 1.05, iz + sf * 0.335));
      for (const sx of [-1, 1]) {
        const hx = px + sx * 0.4, hz = iz + sf * 0.43;
        S.box(0.14, 0.26, 0.12, m.dark, hx, y0 + 0.78, iz + sf * 0.38);
        S.cyl(0.04, 0.05, 0.34, m.nozzle, hx, y0 + 0.84, hz, 8);
        S.box(0.05, 0.18, 0.1, m.rubber, hx, y0 + 0.74, hz + sf * 0.04);
        S.tube([[px + sx * 0.2, y0 + 1.12, iz + sf * 0.34], [px + sx * 0.38, y0 + 0.5, iz + sf * 0.62], [hx, y0 + 0.62, hz + sf * 0.06]], 0.024, m.hose);
      }
    }
  };
  for (const iz of [-3.5, 3.5]) {
    S.rbox(16, ISL, 1.6, 0.08, m.curb, 0, ISL / 2, iz);
    for (const s of [-1, 1]) S.box(0.2, 0.3, 1.6, m.yellow, s * 7.95, 0.15, iz);
    col(0, iz, 8.1, 0.9);
    for (const px of [-3.8, 3.8]) {
      pump(px, iz);
      for (const bx of [px - 1.15, px + 1.15]) { S.cyl(0.11, 0.11, 1.0, m.yellow, bx, ISL + 0.5, iz, 10); S.cyl(0.115, 0.115, 0.1, m.black, bx, ISL + 1.0, iz, 10); }
    }
    for (const s of [-1, 1]) {
      S.cyl(0.11, 0.11, 1.0, m.yellow, s * 7.85, ISL + 0.5, iz, 10);
      S.cyl(0.115, 0.115, 0.1, m.black, s * 7.85, ISL + 1.0, iz, 10);
      // squeegee / windshield wash station
      S.cyl(0.24, 0.2, 0.46, m.iceBlue, s * 5.9, ISL + 0.23, iz + 0.45, 12);
      S.bar([s * 5.9, ISL + 0.4, iz + 0.45], [s * 5.9 + 0.1, ISL + 1.2, iz + 0.45], 0.02, m.steel, 5);
      S.box(0.5, 0.55, 0.14, m.steel, s * 5.9, ISL + 1.0, iz - 0.6);
      S.box(0.4, 0.14, 0.12, m.red, s * 5.9, ISL + 1.35, iz - 0.6);
    }
    // canopy columns on the island ends
    for (const s of [-1, 1]) {
      const cx = s * 7.2;
      S.box(0.8, 5.6 - ISL, 0.8, m.columnWhite, cx, (5.6 + ISL) / 2, iz);
      S.box(1.0, 1.0, 1.0, m.blue, cx, ISL + 0.5, iz);
      S.box(0.84, 0.3, 0.84, m.red, cx, 3.3, iz);
      S.box(1.05, 0.5, 1.05, m.steel, cx, 5.35, iz);
    }
  }

  // ---------------------------------------------------------------- canopy
  const CY = 5.6, FH = 1.2;
  S.box(24.5, FH, 0.45, m.fascia, 0, CY + FH / 2, 8.5);
  S.box(24.5, FH, 0.45, m.fascia, 0, CY + FH / 2, -8.5);
  for (const s of [-1, 1]) S.box(0.45, FH, 17.4, m.fascia, s * 12, CY + FH / 2, 0);
  S.plane(12, 1.0, m.brandFascia, 0, CY + FH / 2, 8.74, 0, 0, 0);
  S.plane(12, 1.0, m.brandFascia, 0, CY + FH / 2, -8.74, 0, PI, 0);
  for (const s of [-1, 1]) S.plane(10, 1.0, m.brandFascia, s * 12.24, CY + FH / 2, 0, 0, s * PI / 2, 0);
  S.tbox(23.6, 0.08, 16.4, m.soffit, 0, CY + 0.04, 0, 1.2);
  S.box(24.1, 0.1, 16.8, m.roofCap, 0, CY + FH - 0.25, 0);
  S.box(24.8, 0.06, 0.55, m.aluminum, 0, CY + FH + 0.03, 8.5);
  S.box(24.8, 0.06, 0.55, m.aluminum, 0, CY + FH + 0.03, -8.5);
  for (const s of [-1, 1]) S.box(0.55, 0.06, 17.6, m.aluminum, s * 12, CY + FH + 0.03, 0);
  S.box(23.6, 0.04, 0.12, m.ledWarm, 0, CY + 0.02, 8.1);
  S.box(23.6, 0.04, 0.12, m.ledWarm, 0, CY + 0.02, -8.1);
  for (const s of [-1, 1]) S.box(0.12, 0.04, 16.2, m.ledWarm, s * 11.6, CY + 0.02, 0);
  for (const z of [-5.5, 0, 5.5]) for (let i = 0; i < 5; i++) {
    const x = -9 + i * 4.5;
    S.box(1.3, 0.05, 0.62, m.aluminum, x, CY - 0.025, z);
    S.box(1.14, 0.02, 0.46, m.ledWhite, x, CY - 0.06, z);
  }
  S.box(0.12, 0.6, 0.5, m.dark, -11.9, CY - 0.4, 8.0);   // security camera arm
  S.rbox(0.18, 0.18, 0.4, 0.04, m.dark, -11.9, CY - 0.7, 8.0);
  // emergency fuel shut-off
  S.cyl(0.06, 0.06, 2.2, m.steel, -12.2, 1.1, 6.6, 8);
  S.box(0.4, 0.5, 0.2, m.red, -12.2, 2.0, 6.6);
  S.box(0.34, 0.12, 0.02, m.white, -12.2, 2.1, 6.71);
  colC(-12.2, 6.6, 0.3);

  // ---------------------------------------------------------------- pylon price sign + air/water
  pylonSign(S, m, -20.2, 12.7, m.pylonHeader, m.pylonBoard);
  colC(-20.2, 12.7, 0.7);
  {
    const ax = -17.5, az = 5;
    S.rbox(2.8, 0.2, 1.6, 0.05, m.curb, ax, 0.1, az);
    S.rbox(0.6, 1.7, 0.5, 0.06, m.pumpBody, ax, 1.05, az);
    S.box(0.62, 0.4, 0.04, m.pumpBlue, ax, 1.55, az + 0.27);
    S.plane(0.5, 0.25, m.airSign, ax, 1.55, az + 0.295, 0, 0, 0);
    S.cyl(0.17, 0.17, 0.14, m.yellow, ax, 1.0, az + 0.3, 14, PI / 2, 0, 0);
    S.tube([[ax + 0.15, 0.95, az + 0.34], [ax + 0.7, 0.4, az + 0.55], [ax + 1.0, 0.25, az + 0.2]], 0.02, m.hose);
    S.cyl(0.04, 0.04, 0.3, m.steel, ax + 1.0, 0.35, az + 0.2, 8);
    col(ax, az, 1.4, 0.8);
  }

  // ---------------------------------------------------------------- convenience store
  const SC = -19.5, SZB = -24.25, SZF = -14.75, Y0 = 0.25, WH = 4.6;
  S.tbox(22.6, 0.25, 9.9, m.concrete, 0, 0.125, SC, 4);
  S.tbox(21.6, 0.02, 9.0, m.floorTile, 0, Y0 + 0.01, SC, 1.2);
  S.tbox(22, WH, 0.3, m.eifs, 0, Y0 + WH / 2, SZB + 0.15, 2.4);
  for (const s of [-1, 1]) S.tbox(0.3, WH, 9.5, m.eifs, s * 10.85, Y0 + WH / 2, SC, 2.4);
  S.tbox(8.3, 0.9, 0.3, m.brick, -6.85, Y0 + 0.45, SZF - 0.15, 1.6);
  S.tbox(11.3, 0.9, 0.3, m.brick, 5.35, Y0 + 0.45, SZF - 0.15, 1.6);
  S.tbox(22, WH - 3.6, 0.3, m.eifs, 0, Y0 + 3.6 + (WH - 3.6) / 2, SZF - 0.15, 2.4);
  S.tbox(5.0, 2.7, 0.3, m.brick, 8.5, Y0 + 2.25, SZF - 0.15, 1.6);
  S.tbox(0.6, 2.7, 0.3, m.brick, -10.7, Y0 + 2.25, SZF - 0.15, 1.6);
  S.box(16.4, 2.7, 0.05, m.glassDay, -2.2, Y0 + 2.25, SZF - 0.15);
  S.box(2.3, 2.4, 0.05, m.glassDay, -1.5, Y0 + 1.2, SZF - 0.15);
  for (let i = 0; i <= 8; i++) S.box(0.09, 2.7, 0.14, m.aluminum, -10.4 + i * 2.05, Y0 + 2.25, SZF - 0.1);
  S.box(16.4, 0.09, 0.14, m.aluminum, -2.2, Y0 + 3.6, SZF - 0.1);
  for (const x of [-2.7, -1.5, -0.3]) S.box(0.07, 2.4, 0.16, m.aluminum, x, Y0 + 1.2, SZF - 0.1);
  S.box(2.5, 0.08, 0.16, m.aluminum, -1.5, Y0 + 2.4, SZF - 0.1);
  S.box(22.1, 0.12, 0.34, m.red, 0, Y0 + 3.66, SZF - 0.15);
  S.plane(9.5, 0.85, m.signMart, -1.5, Y0 + 4.1, SZF + 0.01, 0, 0, 0);
  S.box(0.6, 0.22, 0.03, m.ledWarm, 6.0, Y0 + 3.1, SZF + 0.02);       // OPEN sign
  // roof + parapet
  const RY = Y0 + WH + 0.3, PAR = 0.7;
  S.box(22.6, 0.3, 9.9, m.roof, 0, Y0 + WH + 0.15, SC);
  S.tbox(22.6, PAR, 0.3, m.eifs, 0, RY + PAR / 2, SZF + 0.05, 2.4);
  S.tbox(22.6, PAR, 0.3, m.eifs, 0, RY + PAR / 2, SZB - 0.05, 2.4);
  for (const s of [-1, 1]) S.tbox(0.3, PAR, 9.9, m.eifs, s * 11.15, RY + PAR / 2, SC, 2.4);
  S.box(22.8, 0.06, 0.5, m.aluminum, 0, RY + PAR + 0.03, SZF + 0.05);
  S.box(22.8, 0.06, 0.5, m.aluminum, 0, RY + PAR + 0.03, SZB - 0.05);
  for (const s of [-1, 1]) S.box(0.5, 0.06, 10.1, m.aluminum, s * 11.15, RY + PAR + 0.03, SC);
  for (const x of [-6.5, 0, 6.5]) {
    S.box(2.4, 1.1, 1.5, m.galv, x, RY + 0.55, SC + 0.5);
    S.cyl(0.55, 0.55, 0.05, m.dark, x - 0.5, RY + 1.13, SC + 0.5, 16);
    S.box(0.9, 0.7, 0.05, m.dark, x + 0.55, RY + 0.45, SC + 1.27);
  }
  for (let i = 0; i < 4; i++) { S.cyl(0.07, 0.07, 1.0, m.galv, -9 + i * 2.2, RY + 0.5, SZB + 1.0, 8); S.cyl(0.12, 0.12, 0.06, m.dark, -9 + i * 2.2, RY + 1.03, SZB + 1.0, 8); }
  S.box(1.0, 0.5, 1.0, m.galv, 9.5, RY + 0.25, SC - 2.5);
  {
    const pts = []; for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector2(0.5 * i / 8, 0.16 * (i / 8) ** 2));
    S.add(new THREE.LatheGeometry(pts, 18), m.dishMat, 8.6, RY + 0.9, SC + 2.5, -1.0, 0, 0);
    S.cyl(0.04, 0.05, 0.9, m.steel, 8.6, RY + 0.45, SC + 2.5, 6);
  }
  ladder(S, m, 9.5, SZB - 0.25, 0.1, RY + PAR + 0.9, 0);
  // interior (visible through the storefront)
  S.box(21.6, 0.1, 9.0, m.ceiling, 0, Y0 + WH - 0.05, SC);
  for (const z of [-17.2, -19.5, -21.8]) S.box(18, 0.04, 0.35, m.ledWhite, -0.5, Y0 + WH - 0.12, z);
  for (let i = 0; i < 9; i++) {
    const x = -9.9 + i * 1.1;
    S.box(1.1, 2.2, 0.9, m.dark, x, Y0 + 1.1, SZB + 0.8);
    S.plane(0.96, 1.9, m.cooler, x, Y0 + 1.15, SZB + 1.26, 0, 0, 0);
  }
  for (const z of [-18.2, -20.4]) {
    S.box(5.5, 1.55, 0.5, m.shelf, -6.25, Y0 + 0.78, z);
    S.box(5.5, 0.05, 0.56, m.dark, -6.25, Y0 + 1.57, z);
    S.plane(5.3, 1.2, m.products, -6.25, Y0 + 0.9, z + 0.26, 0, 0, 0);
    S.plane(5.3, 1.2, m.products, -6.25, Y0 + 0.9, z - 0.26, 0, PI, 0);
  }
  S.box(3.4, 1.1, 0.85, m.counter, 4.0, Y0 + 0.55, -16.4);
  S.box(3.5, 0.06, 0.95, m.dark, 4.0, Y0 + 1.13, -16.4);
  S.box(0.45, 0.32, 0.35, m.black, 3.2, Y0 + 1.32, -16.4);
  S.box(2.6, 1.9, 0.4, m.shelf, 4.0, Y0 + 0.95, -17.6);
  S.plane(2.4, 1.0, m.products, 4.0, Y0 + 1.1, -17.38, 0, 0, 0);
  // entrance: awning, crash bollards, ice merchandisers, bench, ATM
  S.box(5.0, 0.18, 2.4, m.aluminum, -1.5, Y0 + 3.45, SZF + 1.2);
  S.box(5.0, 0.3, 0.1, m.red, -1.5, Y0 + 3.45, SZF + 2.42);
  for (const x of [-3.7, 0.7]) S.cyl(0.07, 0.07, 3.4, m.steel, x, Y0 + 1.7, SZF + 2.2, 8);
  G.box(23, 0.16, 2.6, m.concrete, 0, 0.08, SZF + 1.3);
  for (const x of [-4.2, -2.9, -0.1, 1.2]) { S.cyl(0.11, 0.11, 1.0, m.yellow, x, 0.66, SZF + 2.2, 10); S.cyl(0.115, 0.115, 0.1, m.black, x, 1.16, SZF + 2.2, 10); }
  S.rbox(2.0, 1.9, 0.85, 0.05, m.iceBlue, -8.2, 1.1, SZF + 0.6);
  S.rbox(2.0, 1.9, 0.85, 0.05, m.pumpBody, -6.0, 1.1, SZF + 0.6);
  S.plane(1.6, 0.4, m.airSign, -8.2, 1.7, SZF + 1.03, 0, 0, 0);
  S.box(0.9, 1.9, 0.5, m.dark, 8.8, 1.2, SZF + 0.35);
  S.plane(0.5, 0.3, m.pumpScreen, 8.8, 1.5, SZF + 0.61, 0, 0, 0);
  S.box(1.6, 0.08, 0.5, m.wood, 5.0, 0.5, SZF + 0.5);
  for (const x of [4.3, 5.7]) S.box(0.08, 0.5, 0.4, m.dark, x, 0.25, SZF + 0.5);
  S.cyl(0.28, 0.24, 0.85, m.green, 6.6, 0.6, SZF + 0.5, 10);
  // back of house
  S.box(1.1, 2.2, 0.1, m.doorWhite, 6.5, Y0 + 1.1, SZB - 0.02);
  S.box(0.5, 0.22, 0.3, m.dark, 6.5, Y0 + 2.6, SZB - 0.2);
  S.box(0.44, 0.03, 0.26, m.ledWarm, 6.5, Y0 + 2.48, SZB - 0.2);
  S.box(0.5, 0.9, 0.3, m.dark, 11.2, Y0 + 1.4, -22);                    // meters
  S.box(1.6, 1.2, 1.2, m.green, -13.5, 0.6, -25.4);                      // transformer
  S.box(2.0, 0.1, 1.6, m.concrete, -13.5, 0.05, -25.4);
  col(0, SC, 11.0, 4.8);
  col(-13.5, -25.4, 0.9, 0.7);

  // ---------------------------------------------------------------- rear compound
  dumpsterEnclosure(S, m, 16.0, -24.5);
  col(16.0, -24.5, 2.5, 2.0);
  {
    const px = -17.5, pz = -25.3;
    for (const [dx, dz] of [[-1.2, -0.7], [1.2, -0.7], [-1.2, 0.7], [1.2, 0.7]]) S.cyl(0.04, 0.04, 2.1, m.steel, px + dx, 1.05, pz + dz, 6);
    S.plane(2.4, 2.0, m.chain, px, 1.1, pz - 0.7, 0, 0, 0);
    S.plane(1.4, 2.0, m.chain, px - 1.2, 1.1, pz, 0, PI / 2, 0);
    S.plane(1.4, 2.0, m.chain, px + 1.2, 1.1, pz, 0, PI / 2, 0);
    S.box(2.5, 0.06, 1.5, m.steel, px, 2.1, pz);
    for (let i = 0; i < 5; i++) S.cyl(0.17, 0.17, 0.5, i % 2 ? m.white : m.orange, px - 0.9 + i * 0.45, 0.3, pz - 0.3, 10);
    col(px, pz, 1.4, 0.9);
  }
  // underground tank fill covers + vent risers
  [m.green, m.red, m.yellow].forEach((mt, i) => {
    G.cyl(0.34, 0.34, 0.012, m.dark, 15.5 + i * 1.3, 0.067, -6, 16);
    G.cyl(0.28, 0.28, 0.016, mt, 15.5 + i * 1.3, 0.069, -6, 16);
  });
  for (let i = 0; i < 3; i++) {
    const z = -13.5 + i * 0.5;
    S.cyl(0.05, 0.05, 5.4, m.galv, 19.8, 2.7, z, 8);
    S.cyl(0.05, 0.05, 0.3, m.galv, 19.8 + 0.12, 5.45, z, 8, 0, 0, PI / 2);
  }
  S.box(0.12, 2.6, 1.8, m.dark, 19.5, 1.3, -12.75);
  colC(19.8, -12.7, 0.5);
  for (const x of [-20.5, 20.5]) { lightMast(S, m, x, -23.5, 9); colC(x, -23.5, 0.4); }
  lightMast(S, m, 20.5, 9, 9); colC(20.5, 9, 0.4);
  lightMast(S, m, -20.5, -6, 9); colC(-20.5, -6, 0.4);

  S.flush();
  G.flush().forEach(o => { o.castShadow = false; o.receiveShadow = true; });
  return { group, colliders, lot: SERVICE_LOT.gas, interactionRadius: GAS_INTERACTION_RADIUS };
}

// =====================================================================================
//  5. REPAIR SHOP   (28 x 16 m service centre, 3 bays + customer office)
// =====================================================================================
//   lot x -22..22, z -18..16    building z -14..2 (front = +z)
function makeWrenchTexture() {
  return ctex(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.translate(64, 64); g.rotate(-PI / 4);
    g.fillStyle = '#f2c744'; g.strokeStyle = '#7a5c00'; g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-38, -8); g.lineTo(20, -8); g.lineTo(20, -18);
    g.arc(34, -8, 20, PI, PI * 1.9);
    g.lineTo(20, 18); g.lineTo(20, 8); g.lineTo(-38, 8);
    g.arc(-38, 0, 8, -PI / 2, PI / 2);
    g.closePath(); g.fill(); g.stroke();
  }, false);
}

export function buildRepairShopMesh() {
  const m = mats();
  const group = new THREE.Group();
  const S = kit(group, true), G = kit(group, false);
  const colliders = [];
  const col = (x, z, hw, hd) => colliders.push({ x, z, hw, hd });
  const colC = (x, z, r) => colliders.push({ x, z, r });
  const paint = (w, d, mt, x, z, y = 0.064) => G.box(w, 0.004, d, mt, x, y, z);
  const Y0 = 0.2, WH = 6.2, FZ = 2, BZ = -14;

  // ---------------------------------------------------------------- ground
  G.tbox(44, 0.06, 34, m.asphalt, 0, 0.03, -1, 10);
  G.tbox(19, 0.09, 11, m.concrete, -5.5, 0.045, 7.5, 4);                 // service apron in front of the bays
  G.tbox(10, 0.16, 2.2, m.concrete, 9.3, 0.08, 3.1, 3);                  // office walk
  for (const [a, b] of [[-22, -14.5], [3.5, 8], [16, 22]]) { G.box(b - a, 0.16, 0.3, m.curb, (a + b) / 2, 0.08, 15.85); shrubRow(S, m, a, b, 14.9); }
  G.box(0.3, 0.16, 34, m.curb, -21.85, 0.08, -1);
  G.box(0.3, 0.16, 34, m.curb, 21.85, 0.08, -1);
  G.box(44, 0.16, 0.3, m.curb, 0, 0.08, -17.85);
  G.box(18, 0.1, 2.7, m.concrete, -5.5, 0.05, 17.35);
  G.box(8, 0.1, 2.7, m.concrete, 12, 0.05, 17.35);
  // parking bays in front of the office
  for (let i = 0; i < 5; i++) paint(0.1, 5.5, m.white, 5.0 + i * 2.8, 7.45);
  for (let i = 0; i < 4; i++) S.box(1.8, 0.14, 0.22, m.curb, 6.4 + i * 2.8, 0.07, 10.0);
  paint(2.4, 5.0, m.blueP, 6.4, 7.45, 0.062);
  G.plane(1.2, 2.4, m.arrow, -9, 0.066, 13.2, -PI / 2, 0, 0);
  G.plane(1.2, 2.4, m.arrow, -2, 0.066, 13.2, -PI / 2, 0, PI);

  // ---------------------------------------------------------------- shell
  S.tbox(28, 0.2, 16, m.concrete, 0, 0.1, -6, 4);
  S.tbox(28, WH, 0.3, m.panelGrey, 0, Y0 + WH / 2, BZ + 0.15, 4);
  for (const s of [-1, 1]) S.tbox(0.3, WH, 16, m.panelGrey, s * 13.85, Y0 + WH / 2, -6, 4);
  S.tbox(28.4, 1.2, 0.2, m.cmu, 0, Y0 + 0.6, BZ - 0.05, 1.3);
  for (const s of [-1, 1]) S.tbox(0.2, 1.2, 16.2, m.cmu, s * 14.0, Y0 + 0.6, -6, 1.3);
  S.tbox(0.2, WH, 15.7, m.eifs, 4.3, Y0 + WH / 2, -6, 2.4);                // bay / office partition
  // front: header band (sign), brick pilasters, bay frames, office storefront
  S.tbox(28, WH - 4.4, 0.3, m.panelRed, 0, Y0 + 4.4 + (WH - 4.4) / 2, FZ - 0.15, 3);
  for (const [a, b] of [[-14, -12.1], [-7.5, -6.5], [-1.9, -0.9], [3.7, 4.4], [13.6, 14]]) S.tbox(b - a, 4.4, 0.4, m.brick, (a + b) / 2, Y0 + 2.2, FZ - 0.1, 1.6);
  S.tbox(3.9, 0.9, 0.3, m.brick, 6.35, Y0 + 0.45, FZ - 0.15, 1.6);
  S.tbox(4.3, 0.9, 0.3, m.brick, 11.85, Y0 + 0.45, FZ - 0.15, 1.6);
  S.tbox(9.6, 0.8, 0.3, m.panelGrey, 9.2, Y0 + 4.0, FZ - 0.15, 3);
  S.box(9.0, 2.7, 0.05, m.glassDay, 9.1, Y0 + 2.25, FZ - 0.15);
  S.box(1.3, 2.4, 0.05, m.glassDay, 9.0, Y0 + 1.2, FZ - 0.15);
  for (let i = 0; i <= 6; i++) S.box(0.08, 2.7, 0.14, m.aluminum, 4.6 + i * 1.5, Y0 + 2.25, FZ - 0.1);
  for (const x of [8.35, 9.0, 9.65]) S.box(0.07, 2.4, 0.16, m.aluminum, x, Y0 + 1.2, FZ - 0.1);
  S.box(1.4, 0.08, 0.16, m.aluminum, 9.0, Y0 + 2.4, FZ - 0.1);
  S.box(3.0, 0.16, 1.6, m.aluminum, 9.0, Y0 + 3.5, FZ + 0.8);              // entrance canopy
  for (const x of [7.7, 10.3]) S.cyl(0.06, 0.06, 3.3, m.steel, x, Y0 + 1.65, FZ + 1.5, 8);
  S.plane(16.6, 1.15, m.signRepair, -4.6, Y0 + 5.55, FZ + 0.01, 0, 0, 0);
  S.plane(16.6, 0.55, m.signRepairSub, -4.6, Y0 + 4.72, FZ + 0.01, 0, 0, 0);
  S.plane(8.8, 0.95, m.signRepairSub, 9.2, Y0 + 5.3, FZ + 0.01, 0, 0, 0);

  // ---------------------------------------------------------------- service bays
  const BAYS = [-9.8, -4.2, 1.4], BW = 4.6, BH = 4.2;
  BAYS.forEach((bx, i) => {
    for (const s of [-1, 1]) S.box(0.2, BH, 0.28, m.dark, bx + s * (BW / 2 + 0.1), Y0 + BH / 2, FZ - 0.12);
    S.box(BW + 0.4, 0.22, 0.3, m.dark, bx, Y0 + BH + 0.11, FZ - 0.12);
    S.box(0.6, 0.24, 0.32, m.dark, bx, Y0 + 4.9, FZ + 0.18);                // wall pack
    S.box(0.5, 0.03, 0.26, m.ledWarm, bx, Y0 + 4.77, FZ + 0.2);
    if (i === 0) {                                                          // closed door
      S.box(BW, BH, 0.1, m.doorWhite, bx, Y0 + BH / 2, FZ - 0.05);
      for (let j = 1; j < 6; j++) S.box(BW, 0.04, 0.04, m.galv, bx, Y0 + j * 0.7, FZ + 0.01);
      S.box(BW - 0.5, 0.4, 0.03, m.glassDark, bx, Y0 + 3.5, FZ + 0.03);
    } else if (i === 1) {                                                   // half raised
      S.box(BW, 1.6, 0.1, m.doorWhite, bx, Y0 + 3.4, FZ - 0.05);
      for (let j = 0; j < 3; j++) S.box(BW, 0.04, 0.04, m.galv, bx, Y0 + 2.8 + j * 0.5, FZ + 0.01);
    } else {                                                                // fully open
      S.box(BW, 0.35, 0.35, m.doorWhite, bx, Y0 + 4.02, FZ - 0.2);
      for (const s of [-1, 1]) S.box(0.06, BH, 0.1, m.galv, bx + s * (BW / 2 - 0.05), Y0 + BH / 2, FZ - 0.25);
    }
  });
  // interior (seen through open bays and the office glass)
  S.tbox(17.6, 0.02, 15.4, m.epoxy, -4.8, Y0 + 0.01, -6, 2.4);
  for (const x of [-7.0, -1.4]) S.box(0.1, 0.01, 14.4, m.yellow, x, Y0 + 0.026, -6.3);
  S.box(17.6, 0.12, 15.4, m.ceiling, -4.8, Y0 + WH - 0.06, -6);
  for (const z of [-3, -7, -11]) S.box(15, 0.05, 0.3, m.ledWhite, -4.8, Y0 + WH - 0.15, z);
  const car = (x, z, y, paintMat) => {
    S.rbox(1.9, 0.65, 4.3, 0.15, paintMat, x, y + 0.55, z);
    S.rbox(1.6, 0.55, 2.3, 0.18, paintMat, x, y + 1.12, z + 0.1);
    S.box(1.64, 0.36, 2.34, m.glassDark, x, y + 1.14, z + 0.1);
    for (const sx of [-0.92, 0.92]) for (const sz of [-1.4, 1.4]) S.cyl(0.34, 0.34, 0.26, m.rubber, x + sx, y + 0.34, z + sz, 12, 0, 0, PI / 2);
  };
  const lift = (bx, z, h) => {
    for (const s of [-1, 1]) {
      S.box(0.5, 3.8, 0.4, m.liftYellow, bx + s * 1.9, Y0 + 1.9, z);
      S.box(1.0, 0.06, 0.9, m.dark, bx + s * 1.9, Y0 + 0.05, z);
      S.box(0.6, 0.5, 0.5, m.dark, bx + s * 1.9, Y0 + h, z);
      for (const a of [-1, 1]) { S.box(1.5, 0.12, 0.16, m.liftYellow, bx + s * 1.15, Y0 + h, z + a * 1.0); S.cyl(0.08, 0.08, 0.12, m.dark, bx + s * 0.45, Y0 + h + 0.08, z + a * 1.0, 8); }
    }
  };
  lift(-4.2, -6, 1.5); car(-4.2, -6, 1.5, m.red);
  lift(1.4, -6, 0.3); car(1.4, -6, 0.15, m.blueP);
  S.box(10, 0.9, 0.7, m.steel, -8.5, Y0 + 0.45, BZ + 0.7);
  S.box(10, 1.4, 0.08, m.peg, -8.5, Y0 + 1.8, BZ + 0.4);
  for (const x of [-1.6, -0.4]) S.rbox(1.0, 1.1, 0.6, 0.04, m.red, x, Y0 + 0.55, BZ + 0.7);
  S.cyl(0.35, 0.35, 1.6, m.green, -12.8, Y0 + 0.5, -12, 12, 0, 0, PI / 2);          // compressor
  S.box(1.2, 0.9, 1.2, m.dark, -12.4, Y0 + 0.45, -3.5);                            // tyre changer
  S.cyl(0.08, 0.08, 1.4, m.steel, -12.4, Y0 + 1.5, -3.5, 8);
  S.box(0.5, 2.2, 4, m.shelf, -13.4, Y0 + 1.1, -9);
  for (let i = 0; i < 4; i++) S.box(0.4, 0.3, 0.8, m.wood, -13.4, Y0 + 0.4 + i * 0.5, -10.2 + i * 0.9);
  for (const [x, z] of [[-12.8, -12.6], [-12.2, -12.6], [-12.5, -11.9]]) S.cyl(0.3, 0.3, 0.88, m.iceBlue, x, Y0 + 0.44, z, 12);
  // customer office
  S.box(9.4, 0.12, 15.4, m.ceiling, 9.2, Y0 + WH - 0.06, -6);
  for (const z of [-2, -8]) S.box(8, 0.05, 0.3, m.ledWhite, 9.2, Y0 + WH - 0.15, z);
  S.tbox(9.4, 0.02, 15.4, m.floorTile, 9.2, Y0 + 0.01, -6, 1.2);
  S.box(4.2, 1.1, 0.9, m.counter, 9.2, Y0 + 0.55, -1.4);
  S.box(4.3, 0.06, 1.0, m.dark, 9.2, Y0 + 1.13, -1.4);
  S.box(0.45, 0.32, 0.35, m.black, 8.2, Y0 + 1.32, -1.4);
  S.box(2.4, 0.8, 1.0, m.wood, 11, Y0 + 0.4, -11);
  for (let i = 0; i < 3; i++) S.box(0.5, 0.5, 0.5, m.pumpBlue, 5.6 + i * 0.7, Y0 + 0.25, -0.6);

  // ---------------------------------------------------------------- roof
  const RY = Y0 + WH + 0.3, PAR = 0.8;
  S.box(28.6, 0.3, 16.6, m.roof, 0, Y0 + WH + 0.15, -6);
  S.tbox(28.6, PAR, 0.3, m.panelRed, 0, RY + PAR / 2, FZ + 0.05, 3);
  S.tbox(28.6, PAR, 0.3, m.panelGrey, 0, RY + PAR / 2, BZ - 0.05, 3);
  for (const s of [-1, 1]) S.tbox(0.3, PAR, 16.6, m.panelGrey, s * 14.15, RY + PAR / 2, -6, 3);
  S.box(28.8, 0.06, 0.5, m.aluminum, 0, RY + PAR + 0.03, FZ + 0.05);
  S.box(28.8, 0.06, 0.5, m.aluminum, 0, RY + PAR + 0.03, BZ - 0.05);
  for (const s of [-1, 1]) S.box(0.5, 0.06, 16.8, m.aluminum, s * 14.15, RY + PAR + 0.03, -6);
  S.box(12, 0.18, 1.4, m.skylight, -4.8, RY + 0.09, -3);
  for (const bx of BAYS) {
    S.cyl(0.6, 0.6, 0.5, m.galv, bx, RY + 0.25, -8, 16);
    S.sph(0.55, m.galv, bx, RY + 0.55, -8, 1, 0.45, 1);
    S.cyl(0.12, 0.12, 1.8, m.galv, bx + 1.5, RY + 0.9, -11, 10);
    S.cyl(0.2, 0.12, 0.1, m.dark, bx + 1.5, RY + 1.85, -11, 10);
  }
  for (const x of [8, 11.5]) { S.box(2.2, 1.0, 1.4, m.galv, x, RY + 0.5, -5); S.cyl(0.5, 0.5, 0.05, m.dark, x - 0.4, RY + 1.03, -5, 16); }
  S.box(1, 0.5, 1, m.galv, 12.8, RY + 0.25, -11);
  ladder(S, m, 14.35, -12.5, 0.1, RY + PAR + 0.9, PI / 2);
  for (const s of [-1, 1]) S.cyl(0.07, 0.07, WH, m.galv, s * 13.9, Y0 + WH / 2, FZ + 0.2, 8);    // downspouts
  S.box(0.12, 2.2, 1.0, m.doorWhite, -14.0, Y0 + 1.1, -10);                                         // side door
  S.box(0.3, 0.22, 0.5, m.dark, -14.15, Y0 + 2.6, -10);
  S.box(0.3, 0.9, 0.6, m.dark, -14.15, Y0 + 1.5, -3);                                               // electrical panel

  // ---------------------------------------------------------------- yard
  {
    const cx = -18, cz = -6.75;                                         // tyre cage
    for (const [dx, dz] of [[-2.5, -2.25], [2.5, -2.25], [-2.5, 2.25], [2.5, 2.25]]) S.cyl(0.04, 0.04, 2.4, m.steel, cx + dx, 1.2, cz + dz, 6);
    S.plane(5, 2.2, m.chain, cx, 1.2, cz - 2.25, 0, 0, 0);
    S.plane(5, 2.2, m.chain, cx, 1.2, cz + 2.25, 0, 0, 0);
    S.plane(4.5, 2.2, m.chain, cx - 2.5, 1.2, cz, 0, PI / 2, 0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      const sx = cx - 1.4 + i * 1.4, sz = cz - 0.9 + j * 1.8, n = 4 + ((i + j) % 3);
      for (let t = 0; t < n; t++) { S.cyl(0.42, 0.42, 0.22, m.rubber, sx, 0.11 + t * 0.23, sz, 14); S.cyl(0.24, 0.24, 0.225, m.rim, sx, 0.11 + t * 0.23, sz, 10); }
    }
    col(cx, cz, 2.6, 2.35);
  }
  {
    const ox = 18.5, oz = -5;                                           // waste-oil tank + bund
    S.box(4.4, 0.25, 2.6, m.concrete, ox, 0.125, oz);
    for (const s of [-1, 1]) { S.box(4.4, 0.5, 0.15, m.concrete, ox, 0.5, oz + s * 1.3); S.box(0.15, 0.5, 2.6, m.concrete, ox + s * 2.2, 0.5, oz); }
    S.cyl(0.7, 0.7, 3.4, m.steel, ox, 1.3, oz, 18, 0, 0, PI / 2);
    for (const s of [-1, 1]) { S.box(0.3, 0.7, 1.4, m.dark, ox + s * 1.1, 0.6, oz); S.sph(0.7, m.steel, ox + s * 1.7, 1.3, oz, 0.5, 1, 1); }
    S.cyl(0.18, 0.18, 0.3, m.dark, ox, 2.1, oz, 10);
    col(ox, oz, 2.3, 1.4);
  }
  dumpsterEnclosure(S, m, 16.5, -14.5);
  col(16.5, -14.5, 2.5, 2.0);
  pylonSign(S, m, -19.5, 14.2, m.pylonRepairHeader, m.pylonRepair);
  colC(-19.5, 14.2, 0.7);
  for (const [x, z] of [[-20.5, -15.5], [20.5, -15.5], [20.5, 9]]) { lightMast(S, m, x, z, 9); colC(x, z, 0.4); }
  for (const [x, z] of [[-15.3, 4], [-15.3, 8], [-15.3, 12]]) S.cyl(0.02, 0.18, 0.7, m.orange, x, 0.35, z, 8);
  col(0, -6, 14.3, 8.3);

  // ---------------------------------------------------------------- marker (animated by repairShop.js)
  const wrenchSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeWrenchTexture(), transparent: true, depthTest: true }));
  wrenchSprite.scale.set(6.6, 6.6, 6.6);
  wrenchSprite.position.set(REPAIR_INTERACTION_LOCAL.x, 13, REPAIR_INTERACTION_LOCAL.z);
  group.add(wrenchSprite);

  S.flush();
  G.flush().forEach(o => { o.castShadow = false; o.receiveShadow = true; });
  return { group, colliders, wrenchSprite, signMaterial: m.signRepair, lot: SERVICE_LOT.repair, interactionRadius: REPAIR_INTERACTION_RADIUS };
}