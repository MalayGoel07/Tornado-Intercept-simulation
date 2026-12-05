import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// =====================================================================================
//  houseKit.js  -  realistic houses (drop-in replacement for createHouseKit in buildings.js)
//
//  Same public API:  const { addBuilding, buildingMaterials } = createHouseKit({...})
//                    addBuilding(position, width, depth, height, materialIndex, rotation, drive, cityId)
//
//  Local frame: origin = centre of footprint on the ground, +z = FRONT (faces the road), y up.
//  Every house is deterministic: its style (roof, garage side, door colour, chimney side ...)
//  is seeded from its position, so a respawned house is the SAME house in the SAME place.
//
//  Draw-call budget: ~15 merged meshes per house.  All plain-colour parts share two
//  vertex-coloured materials (paint / metal) instead of one material per colour.
//    core    walls, foundation, gable ends        -> damageParts.walls
//    roof    shingles, porch / dormer / bay roofs -> damageParts.roof
//    windows glass + casings + sashes             -> damageParts.windows, hidden beyond 400 m
//    mid     trim, gutters, porch, chimney, drive -> lodFarDetails  (hidden > 300 m)
//    near    shutters, hardware, shrubs, bins ... -> lodDetails     (hidden > 200 m)
//    lawn    lot ground                           -> lodGroundDetails (hidden > 400 m)
//    whole house                                  -> hidden beyond lodCullDistance
// =====================================================================================

const PI = Math.PI;
const clamp = THREE.MathUtils.clamp;

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashPos = (x, z, k) => ((Math.round(x * 10) * 73856093) ^ (Math.round(z * 10) * 19349663) ^ (k * 83492791)) >>> 0;

// ------------------------------------------------------------------ geometry helpers
const UP = new THREE.Vector3(0, 1, 0);
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Color();
const mtx = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitIco = new THREE.IcosahedronGeometry(1, 1);
const unitBin = new RoundedBoxGeometry(1, 1, 1, 2, 0.14);
const cylCache = new Map();
const unitCyl = (seg) => { let g = cylCache.get(seg); if (!g) cylCache.set(seg, g = new THREE.CylinderGeometry(1, 1, 1, seg, 1)); return g; };

function tiledBox(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return g;
}
const scaleUV = (g, s) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s, uv.getY(i) * s); return g; };

function makeBatcher(target, shadow = true) {
  const buckets = new Map();
  return {
    add(geometry, material, matrix, color = 0xffffff) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      if (matrix) g.applyMatrix4(matrix);
      for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
      if (material.vertexColors) {
        _c.set(color);
        const n = g.attributes.position.count, arr = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { arr[i * 3] = _c.r; arr[i * 3 + 1] = _c.g; arr[i * 3 + 2] = _c.b; }
        g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      }
      let list = buckets.get(material);
      if (!list) buckets.set(material, list = []);
      list.push(g);
    },
    flush() {
      const out = [];
      for (const [material, list] of buckets) {
        const merged = mergeGeometries(list, false);
        list.forEach(g => g.dispose());
        if (!merged) { console.warn('houseKit: batch merge failed', material.name || material.type); continue; }
        const mesh = new THREE.Mesh(merged, material);
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        target.add(mesh);
        out.push(mesh);
      }
      buckets.clear();
      return out;
    }
  };
}

//  plain-colour primitives (vertex-coloured material + hex colour)
const pb = (b, m, col, w, h, d, x, y, z, rx, ry, rz) => b.add(unitBox, m, mtx(x, y, z, rx, ry, rz, w, h, d), col);
const pc = (b, m, col, r, h, x, y, z, seg = 10, rx, ry, rz) => b.add(unitCyl(seg), m, mtx(x, y, z, rx, ry, rz, r, h, r), col);
const ps = (b, m, col, r, x, y, z, sx = 1, sy = 1, sz = 1) => b.add(unitIco, m, mtx(x, y, z, 0, 0, 0, r * sx, r * sy, r * sz), col);
const pbar = (b, m, col, a, c, r, seg = 6) => {
  const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2], len = Math.hypot(dx, dy, dz);
  if (len < 1e-3) return;
  _q.setFromUnitVectors(UP, _d.set(dx / len, dy / len, dz / len));
  b.add(unitCyl(seg), m, new THREE.Matrix4().compose(_p.set((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2), _q, _s.set(r, len, r)), col);
};
//  textured box (UVs scaled so one texture tile always covers `tile` metres)
const tb = (b, m, w, h, d, x, y, z, tile = 2, rx, ry, rz) => b.add(tiledBox(w, h, d, tile), m, mtx(x, y, z, rx, ry, rz));

//  roof / lean-to slab running from (u1,y1) to (u2,y2)  (u1 < u2). Bottom face lies on the line.
//  axis 'z': slopes in z, spans x (centre x = off).   axis 'x': slopes in x, spans z (centre z = off).
function slab(b, m, axis, u1, y1, u2, y2, t, span, ext, tile, off = 0, col = 0xffffff) {
  const du = u2 - u1, dy = y2 - y1, len = Math.hypot(du, dy) + ext * 2, ang = Math.atan2(dy, du);
  const mu = (u1 + u2) / 2 - Math.sin(ang) * t / 2, my = (y1 + y2) / 2 + Math.cos(ang) * t / 2;
  const vc = !!m.vertexColors;
  if (axis === 'x') b.add(vc ? unitBox : tiledBox(len, t, span, tile), m, vc ? mtx(mu, my, off, 0, 0, ang, len, t, span) : mtx(mu, my, off, 0, 0, ang), col);
  else b.add(vc ? unitBox : tiledBox(span, t, len, tile), m, vc ? mtx(off, my, mu, -ang, 0, 0, span, t, len) : mtx(off, my, mu, -ang, 0, 0), col);
}

//  closed hip roof solid (top, underside and eave edge) with shingle UVs
function hipRoofGeo(W, D, y0, slope, oh, thick, tile) {
  const alongX = W >= D;
  const a = (alongX ? W : D) / 2 + oh, bb = (alongX ? D : W) / 2 + oh;
  const rh = Math.max(0.2, a - bb), yr = y0 + bb * slope, sinT = slope / Math.sqrt(1 + slope * slope);
  const E = [[-a, y0, -bb], [a, y0, -bb], [a, y0, bb], [-a, y0, bb]];
  const R1 = [-rh, yr, 0], R2 = [rh, yr, 0];
  const tris = [];
  const top = [[E[3], E[2], R2, 0], [E[3], R2, R1, 0], [E[1], E[0], R1, 0], [E[1], R1, R2, 0], [E[2], E[1], R2, 1], [E[0], E[3], R1, 1]];
  for (const t of top) tris.push(t);
  const dn = (p) => [p[0], p[1] - thick, p[2]];
  for (const [p, q, r, z] of top) tris.push([dn(p), dn(r), dn(q), z]);
  const order = [3, 2, 1, 0, 3];
  for (let i = 0; i < 4; i++) {
    const p = E[order[i]], q = E[order[i + 1]], z = (i % 2) ? 1 : 0;
    tris.push([p, dn(p), dn(q), z], [p, dn(q), q, z]);
  }
  const pos = [], uv = [];
  for (const [p, q, r, useZ] of tris) for (const v of [p, q, r]) {
    pos.push(v[0], v[1], v[2]);
    uv.push((useZ ? v[2] : v[0]) / tile, (v[1] - y0) / sinT / tile);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  if (!alongX) g.rotateY(PI / 2);
  return { geo: g, rise: bb * slope, ridgeHalf: rh, alongX };
}

// ------------------------------------------------------------------ palettes
const TRIM = [0xf2efe6, 0xe4dfcf, 0xd9d5c9];
const DOOR_COLS = [0x2f4b3b, 0x6b2323, 0x1f3a5a, 0x2b2b2e, 0x5a3a22, 0x7c3b2a, 0x3c4a2c];
const SHUTTER_COLS = [0x2f4a3a, 0x1f2e45, 0x3a2a24, 0x222527, 0x5a2a22];
const GARAGE_COLS = [0xe8e4d8, 0xcfc8b6, 0x8c8f91, 0xf0eee6];
const ROOF_TINTS = [0x6a6d72, 0x7b6652, 0x5d6a62];
const FOLIAGE = [0x2f5b2e, 0x3c6b32, 0x27502c, 0x4a7a38, 0x335f3a];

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

// =====================================================================================
export function createHouseKit({ scene, structures, lampGlowMaterial, litWindowMaterial, litWindowChance = 0.3 }) {
  const hooks = { onBuilt: null };
  const TR = mulberry32(31337);
  const rgb = (c, s = 1) => `rgb(${Math.min(255, c[0] * s) | 0},${Math.min(255, c[1] * s) | 0},${Math.min(255, c[2] * s) | 0})`;
  const speckle = (g, w, h, n, cols, a = 0.25) => {
    for (let i = 0; i < n; i++) {
      g.globalAlpha = TR() * a; g.fillStyle = cols[(TR() * cols.length) | 0];
      const s = TR() < 0.94 ? 1 : 2;
      g.fillRect(TR() * w, TR() * h, s, s);
    }
    g.globalAlpha = 1;
  };

  // ---------------------------------------------------------------- textures (all tile cleanly)
  const lapTex = (base) => ctex(256, 256, (g, w, h) => {          // 10 boards per tile (tile = 2 m -> 0.2 m exposure)
    const n = 10, bh = h / n;
    for (let i = 0; i < n; i++) {
      const y = i * bh;
      g.fillStyle = rgb(base, 0.94 + TR() * 0.1); g.fillRect(0, y, w, bh);
      for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(${TR() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + TR() * 0.05})`; g.fillRect(TR() * w, y + TR() * bh, 20 + TR() * 90, 1); }
      const gr = g.createLinearGradient(0, y + bh * 0.6, 0, y + bh);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.34)');
      g.fillStyle = gr; g.fillRect(0, y + bh * 0.6, w, bh * 0.4);
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(0, y, w, 2);
    }
    speckle(g, w, h, 500, ['#000', '#fff'], 0.05);
  });
  const brickTex = (base) => ctex(256, 256, (g, w, h) => {        // 16 courses x 5 bricks per tile (tile = 1.5 m)
    g.fillStyle = '#8c8176'; g.fillRect(0, 0, w, h);
    const rows = 16, bh = h / rows, cols = 5, bw = w / cols;
    for (let r = 0; r < rows; r++) for (let c = -1; c <= cols; c++) {
      const off = (r % 2) * bw / 2, s = (0.82 + TR() * 0.3) * (TR() < 0.07 ? 0.72 : 1);
      g.fillStyle = rgb(base, s);
      g.fillRect(c * bw + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
    }
    speckle(g, w, h, 900, ['#2a1a12', '#d8b9a0', '#000'], 0.18);
  });
  const stoneTex = ctex(256, 256, (g, w, h) => {
    g.fillStyle = '#6a665e'; g.fillRect(0, 0, w, h);
    const rows = 8, bh = h / rows;
    for (let r = 0; r < rows; r++) {
      const widths = []; let sum = 0;
      while (sum < w - 30) { const bw = 40 + TR() * 50; widths.push(bw); sum += bw; }
      const k = w / sum; let x = 0;
      for (const bw0 of widths) {
        const bw = bw0 * k, s = 0.75 + TR() * 0.5;
        g.fillStyle = `rgb(${(138 * s) | 0},${(133 * s) | 0},${(124 * s) | 0})`;
        g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4); x += bw;
      }
    }
    speckle(g, w, h, 700, ['#3d3a35', '#a8a498'], 0.2);
  });
  const shingleTex = ctex(256, 256, (g, w, h) => {
    g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, w, h);
    const rows = 16, bh = h / rows, tabs = 8, bw = w / tabs;
    for (let r = 0; r < rows; r++) for (let c = -1; c <= tabs; c++) {
      const off = (r % 2) * bw / 2, s = 0.82 + TR() * 0.3;
      g.fillStyle = `rgb(${(205 * s) | 0},${(205 * s) | 0},${(205 * s) | 0})`;
      g.fillRect(c * bw + off + 1, r * bh + 0.5, bw - 2, bh - 1);
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(c * bw + off, r * bh + bh - 3, bw, 3);
    }
    speckle(g, w, h, 1400, ['#000', '#fff', '#555'], 0.22);
  });
  const concreteTex = ctex(256, 256, (g, w, h) => {
    g.fillStyle = '#a8a59c'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 2600, ['#8f8c83', '#b9b6ac', '#7f7c74'], 0.22);
    for (let i = 0; i < 12; i++) { g.fillStyle = `rgba(60,55,40,${TR() * 0.07})`; g.fillRect(TR() * w, TR() * h, 20 + TR() * 80, 4 + TR() * 20); }
  });
  const deckTex = ctex(256, 256, (g, w, h) => {                   // planks run along v (front-back)
    const n = 8, pw = w / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = rgb([122, 92, 62], 0.85 + TR() * 0.3); g.fillRect(i * pw, 0, pw, h);
      for (let k = 0; k < 10; k++) { g.fillStyle = `rgba(0,0,0,${TR() * 0.12})`; g.fillRect(i * pw + TR() * pw, TR() * h, 1, 20 + TR() * 120); }
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(i * pw, 0, 2, h);
    }
  });
  const glassTex = (curtains) => ctex(64, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#9dc0d6'); gr.addColorStop(0.45, '#46667d'); gr.addColorStop(1, '#1b2c3a');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.beginPath(); g.moveTo(w * 0.08, 0); g.lineTo(w * 0.42, 0); g.lineTo(w * 0.04, h * 0.62); g.lineTo(0, h * 0.62); g.closePath(); g.fill();
    if (curtains) {
      g.fillStyle = 'rgba(232,222,200,0.9)'; g.fillRect(0, 0, w * 0.22, h * 0.78); g.fillRect(w * 0.78, 0, w * 0.22, h * 0.78);
      g.fillStyle = 'rgba(120,100,80,0.8)'; g.fillRect(0, 2, w, 3);
      g.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 1; i < 5; i++) { g.fillRect(i * 3, 0, 1, h * 0.78); g.fillRect(w - i * 3, 0, 1, h * 0.78); }
    } else {
      g.fillStyle = 'rgba(225,220,205,0.8)'; g.fillRect(0, 0, w, h * 0.34);
      g.fillStyle = 'rgba(0,0,0,0.22)'; for (let y = 4; y < h * 0.34; y += 6) g.fillRect(0, y, w, 1.5);
    }
  }, false);

  // ---------------------------------------------------------------- materials
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const wallMats = [
    std({ map: brickTex([160, 88, 66]), roughness: 0.93, metalness: 0.02 }),
    std({ map: lapTex([108, 128, 142]), roughness: 0.8, metalness: 0.03 }),
    std({ map: lapTex([190, 170, 136]), roughness: 0.8, metalness: 0.03 })
  ];
  const buildingMaterials = wallMats;                              // debris fragments reuse these
  const roofMats = ROOF_TINTS.map(c => std({ map: shingleTex, color: c, roughness: 0.92, metalness: 0.02 }));
  const foundationMat = std({ map: concreteTex, color: 0xb9b4a8, roughness: 0.92 });
  const driveMat = std({ map: concreteTex, color: 0xd2cfc6, roughness: 0.9 });
  const stoneMat = std({ map: stoneTex, roughness: 0.95 });
  const woodMat = std({ map: deckTex, roughness: 0.85 });
  const paint = std({ vertexColors: true, roughness: 0.62, metalness: 0.04 });
  const metal = std({ vertexColors: true, roughness: 0.42, metalness: 0.75 });
  const glassOpts = { roughness: 0.14, metalness: 0.25, emissive: 0x0b1822, emissiveIntensity: 0.5 };
  const glassA = std({ map: glassTex(true), ...glassOpts });
  const glassB = std({ map: glassTex(false), ...glassOpts });
  const lawnTex = ctex(256, 256, (g, w, h) => {
    g.fillStyle = '#5f8c40';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'; g.fillRect(0, i * 32, w, 32); }
    speckle(g, w, h, 3200, ['#3e6a2b', '#7aa653', '#4b7a34', '#8fae5c', '#6d5e3a'], 0.4);
  });
  const lawnMat = std({ map: lawnTex, roughness: 1, metalness: 0 });

  // =================================================================================
  function addBuilding(position, width, depth, height, materialIndex, rotation = 0, drivewayLength = 0, cityId = 'mainCity') {
    const W = width, D = depth, H = height, W2 = W / 2, D2 = D / 2;
    const building = new THREE.Group();
    building.position.copy(position); building.rotation.y = rotation;
    const swaps = Math.abs(Math.sin(rotation)) > 0.5;
    building.userData.collisionHalfWidth = (swaps ? D : W) / 2;
    building.userData.collisionHalfDepth = (swaps ? W : D) / 2;
    building.userData.dimensions = { width: W, depth: D, height: H, materialIndex };

    const rnd = mulberry32(hashPos(position.x, position.z, materialIndex));
    const pick = (arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
    const wi = materialIndex % wallMats.length, wallMat = wallMats[wi], brick = wi === 0, wallTile = brick ? 1.5 : 2;
    const bC = makeBatcher(building, true), bR = makeBatcher(building, true), bW = makeBatcher(building, false);
    const bM = makeBatcher(building, true), bN = makeBatcher(building, false), bL = makeBatcher(building, false);
    const bG = makeBatcher(building, true);   // doors (own mesh so they can fail on their own)

    // ------------------------------------------------------------- massing & style
    const floors = H < 8 ? 1 : 2;
    const P0 = 0.5, FH = (H - P0) / floors;                        // plinth height, floor-to-floor
    const big = W >= 16;                                           // city lots vs. village / roadside houses
    const trim = pick(TRIM), doorCol = pick(DOOR_COLS), shutCol = pick(SHUTTER_COLS), garCol = pick(GARAGE_COLS);
    const roofIdx = Math.floor(rnd() * roofMats.length), roofMat = roofMats[roofIdx], roofTint = ROOF_TINTS[roofIdx];
    const useShutters = rnd() < (brick ? 0.25 : 0.6);
    const hip = rnd() < (big ? 0.4 : 0.22);
    const slope = hip ? 0.5 : 0.46;
    const oh = clamp(W * 0.03 + 0.35, 0.6, 1.0), ohx = hip ? oh : 0.6;
    const span2 = (hip ? Math.min(W, D) : D) / 2;
    const rise = clamp(span2 * slope, 1.5, 5.4), sl = rise / span2;
    const eaveY = H - oh * sl;                                     // underside of the roof at the eave edge
    const garage = big, gside = rnd() < 0.5 ? -1 : 1, gw = 5.6, gdw = 4.8, gdh = 2.7;
    const gcx = garage ? gside * (W2 - gw / 2 - 0.8) : 0;
    const dcx = garage ? -gside * (W2 - 3.6) : (rnd() < 0.5 ? -1 : 1) * W * 0.1;
    const dw = big ? 1.35 : 1.15, dh = big ? 2.8 : 2.35;
    const pw = big ? 3.8 : clamp(W * 0.34, 3.0, 4.2), pd = big ? 2.6 : 2.2;
    const winW = clamp(FH * 0.34, 1.2, 1.75), winH = clamp(FH * 0.44, 1.5, 2.5);
    const winY = (f) => P0 + f * FH + FH * 0.52;
    const chSide = rnd() < 0.5 ? -1 : 1, chZ = -D * 0.12;
    const cross = !hip && big && floors >= 2 && rnd() < 0.7;
    const ca = 4.0, cgx = clamp(dcx * 0.35, -2.6, 2.6), crise = ca * sl;
    const gz = D2 + oh - 0.04, gy = eaveY - 0.12;

    // bay window between entrance and garage
    const bayW = 3.2, bayH = FH * 0.74;
    let bay = false, bayX = 0;
    if (big) {
      const lo = gside > 0 ? dcx + pw / 2 : gcx + gw / 2, hi = gside > 0 ? gcx - gw / 2 : dcx - pw / 2;
      bayX = (lo + hi) / 2; bay = rnd() < 0.6 && hi - lo >= bayW + 1.2;
    }

    // ------------------------------------------------------------- windows (frames, sashes, shutters)
    const win = (P, ww, wh, o = {}) => {
      const L = (b, m, col, w, h, d, x, y, z) => b.add(unitBox, m, P.clone().multiply(mtx(x, y, z, 0, 0, 0, w, h, d)), col);
      const lit = rnd() < litWindowChance;
      L(bW, lit ? litWindowMaterial : (rnd() < 0.5 ? glassA : glassB), 0xffffff, ww, wh, 0.1, 0, 0, 0.02);
      const t = 0.13;
      L(bW, paint, trim, ww + 2 * t + 0.04, t, 0.14, 0, wh / 2 + t / 2, 0.06);          // head casing
      L(bW, paint, trim, t, wh, 0.14, -(ww / 2 + t / 2), 0, 0.06);                      // side casings
      L(bW, paint, trim, t, wh, 0.14, ww / 2 + t / 2, 0, 0.06);
      L(bW, paint, trim, ww + 0.4, 0.1, 0.3, 0, -wh / 2 - 0.09, 0.14);                  // projecting sill
      L(bW, paint, 0xf4f1e8, 0.07, wh, 0.06, 0, 0, 0.09);                               // sash bars
      L(bW, paint, 0xf4f1e8, ww, 0.07, 0.06, 0, wh * 0.04, 0.09);
      if (o.grid) {
        for (const sx of [-1, 1]) L(bW, paint, 0xf4f1e8, 0.04, wh, 0.05, sx * ww / 4, 0, 0.09);
        for (const sy of [-1, 1]) L(bW, paint, 0xf4f1e8, ww, 0.04, 0.05, 0, sy * wh / 4, 0.09);
      }
      if (brick && !o.noHead) L(bW, paint, 0x9b9387, ww + 0.5, 0.22, 0.1, 0, wh / 2 + t + 0.11, 0.03);   // stone lintel
      if (o.shut) for (const sx of [-1, 1]) {
        const x = sx * (ww / 2 + t + ww * 0.23 + 0.02);
        L(bN, paint, shutCol, ww * 0.46, wh + 0.15, 0.07, x, 0, 0.05);
        for (const y of [-0.28, 0, 0.28]) L(bN, paint, 0x000000, ww * 0.38, 0.03, 0.09, x, y * wh, 0.05);   // louvre shadow lines
      }
      if (o.box) {
        L(bN, paint, 0x6b4a2e, ww + 0.2, 0.28, 0.32, 0, -wh / 2 - 0.34, 0.2);
      }
    };
    const sideWin = (sx, z, f, o) => win(mtx(sx * W2, winY(f), z, 0, sx * PI / 2, 0), winW, winH, o);

    // ------------------------------------------------------------- core: foundation + walls + gable ends
    tb(bC, foundationMat, W + 0.14, P0, D + 0.14, 0, P0 / 2, 0, 1.2);
    tb(bC, wallMat, W, H - P0, D, 0, P0 + (H - P0) / 2, 0, wallTile);
    if (!hip) {
      const tri = new THREE.Shape(); tri.moveTo(-D2, 0); tri.lineTo(D2, 0); tri.lineTo(0, rise); tri.closePath();
      for (const sx of [-1, 1]) {
        const g = new THREE.ExtrudeGeometry(tri, { depth: 0.3, bevelEnabled: false }); g.translate(0, 0, -0.15); scaleUV(g, 1 / wallTile);
        bC.add(g, wallMat, mtx(sx * (W2 - 0.15), H, 0, 0, PI / 2, 0));
      }
    }

    // ------------------------------------------------------------- roof
    const ridgeY = H + rise;
    if (hip) {
      const r = hipRoofGeo(W, D, eaveY, sl, oh, 0.24, 1.6);
      bR.add(r.geo, roofMat, null);
      pb(bM, paint, roofTint, r.alongX ? r.ridgeHalf * 2 + 0.5 : 0.5, 0.2, r.alongX ? 0.5 : r.ridgeHalf * 2 + 0.5, 0, eaveY + r.rise + 0.02, 0);
      const zo = D2 + oh, xo = W2 + oh;
      pb(bM, paint, trim, 2 * xo, 0.28, 0.1, 0, eaveY - 0.08, zo); pb(bM, paint, trim, 2 * xo, 0.28, 0.1, 0, eaveY - 0.08, -zo);
      pb(bM, paint, trim, 0.1, 0.28, 2 * zo, xo, eaveY - 0.08, 0); pb(bM, paint, trim, 0.1, 0.28, 2 * zo, -xo, eaveY - 0.08, 0);
      pb(bM, paint, 0xeeeae0, 2 * xo - 0.1, 0.05, 2 * zo - 0.1, 0, eaveY - 0.28, 0);                // soffit
    } else {
      slab(bR, roofMat, 'z', 0, ridgeY, D2 + oh, eaveY, 0.24, W + 2 * ohx, 0.12, 1.6);
      slab(bR, roofMat, 'z', -(D2 + oh), eaveY, 0, ridgeY, 0.24, W + 2 * ohx, 0.12, 1.6);
      pb(bM, paint, roofTint, W + 2 * ohx + 0.1, 0.2, 0.5, 0, ridgeY + 0.14, 0);                    // ridge cap
      for (const z of [D2 + oh, -(D2 + oh)]) pb(bM, paint, trim, W + 2 * ohx, 0.28, 0.1, 0, eaveY - 0.1, z);
      pb(bM, paint, 0xeeeae0, W + 2 * ohx - 0.1, 0.05, D + 2 * oh - 0.1, 0, eaveY - 0.12, 0);       // soffit
      for (const sx of [-1, 1]) {                                                                   // rake boards
        const x = sx * (W2 + ohx + 0.04);
        slab(bM, paint, 'z', 0, ridgeY - 0.08, D2 + oh, eaveY - 0.08, 0.3, 0.1, 0.0, 1, x, trim);
        slab(bM, paint, 'z', -(D2 + oh), eaveY - 0.08, 0, ridgeY - 0.08, 0.3, 0.1, 0.0, 1, x, trim);
      }
    }

    // gutters + downspouts
    const gx = W2 + ohx - 0.1;
    pbar(bM, metal, 0xdfe1e2, [-gx, gy, gz], [gx, gy, gz], 0.1);
    pbar(bM, metal, 0xdfe1e2, [-gx, gy, -gz], [gx, gy, -gz], 0.1);
    if (hip) for (const sx of [-1, 1]) pbar(bM, metal, 0xdfe1e2, [sx * (W2 + oh - 0.04), gy, -gz], [sx * (W2 + oh - 0.04), gy, gz], 0.1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * (W2 + 0.08), z = sz * (D2 + 0.08);
      pbar(bM, metal, 0xdfe1e2, [sx * gx, gy, sz * gz], [x, gy - 0.45, z], 0.05);
      pbar(bM, metal, 0xdfe1e2, [x, gy - 0.45, z], [x, 0.12, z], 0.06);
    }

    // ------------------------------------------------------------- front cross-gable / dormers
    if (cross) {
      const sh = new THREE.Shape();
      sh.moveTo(-ca, 0); sh.lineTo(ca, 0); sh.lineTo(ca, rise - crise); sh.lineTo(0, rise); sh.lineTo(-ca, rise - crise); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false }); g.translate(0, 0, -0.15); scaleUV(g, 1 / wallTile);
      bC.add(g, wallMat, mtx(cgx, H, D2 - 0.15));
      const ohc = 0.5, zc = (D2 + ohc) / 2, zs = D2 + ohc;
      slab(bR, roofMat, 'x', cgx - ca - ohc, ridgeY - (ca + ohc) * sl, cgx, ridgeY, 0.24, zs, 0.1, 1.6, zc);
      slab(bR, roofMat, 'x', cgx, ridgeY, cgx + ca + ohc, ridgeY - (ca + ohc) * sl, 0.24, zs, 0.1, 1.6, zc);
      slab(bM, paint, 'x', cgx - ca - ohc, ridgeY - (ca + ohc) * sl - 0.08, cgx, ridgeY - 0.08, 0.3, 0.1, 0, 1, D2 + ohc + 0.04, trim);
      slab(bM, paint, 'x', cgx, ridgeY - 0.08, cgx + ca + ohc, ridgeY - (ca + ohc) * sl - 0.08, 0.3, 0.1, 0, 1, D2 + ohc + 0.04, trim);
      win(mtx(cgx, H + rise * 0.46, D2), 1.1, 1.3, { grid: true, noHead: true });
    } else if (floors >= 2 && big) {
      const xs = hip ? [-W * 0.2, W * 0.2] : (W > 20 ? [-W * 0.22, W * 0.22] : [0]);
      for (const x of xs) {
        const zf = D2 - 1.6, yb = H + rise * (1 - zf / D2), dwid = 2.6, dd = 2.4, hd = 2.1, yTop = yb + hd, dr = dwid / 2 * 0.7;
        tb(bC, wallMat, dwid, yTop - H, dd, x, H + (yTop - H) / 2, zf - dd / 2, wallTile);
        const ts = new THREE.Shape(); ts.moveTo(-dwid / 2, 0); ts.lineTo(dwid / 2, 0); ts.lineTo(0, dr); ts.closePath();
        const tg = new THREE.ExtrudeGeometry(ts, { depth: 0.2, bevelEnabled: false }); tg.translate(0, 0, -0.1); scaleUV(tg, 1 / wallTile);
        bC.add(tg, wallMat, mtx(x, yTop, zf - 0.1));
        const L = dd + 0.6, zc = zf + 0.35 - L / 2;
        slab(bR, roofMat, 'x', x - dwid / 2 - 0.3, yTop - 0.21, x, yTop + dr, 0.18, L, 0.05, 1.6, zc);
        slab(bR, roofMat, 'x', x, yTop + dr, x + dwid / 2 + 0.3, yTop - 0.21, 0.18, L, 0.05, 1.6, zc);
        win(mtx(x, yb + 1.15, zf), 1.2, 1.4, { grid: true });
        pb(bM, paint, trim, dwid + 0.6, 0.16, 0.12, x, yTop - 0.1, zf + 0.34);
      }
    }

    // ------------------------------------------------------------- chimney
    {
      const chMat = brick ? wallMat : stoneMat, cw = 1.9, cd = 1.0;
      if (!hip) {
        const topY = ridgeY + 0.9, lowTop = H - 0.2, xo = chSide * (W2 + cd / 2);
        tb(bM, chMat, cd, lowTop, cw, xo, lowTop / 2, chZ, 1.5);
        const upW = 1.3, upD = 0.8, upX = chSide * (W2 + upD / 2);
        tb(bM, chMat, upD, topY - lowTop, upW, upX, lowTop + (topY - lowTop) / 2, chZ, 1.5);
        pb(bM, paint, 0x8f8b82, upD + 0.3, 0.14, upW + 0.3, upX, lowTop + 0.04, chZ);                // wash
        pb(bM, paint, 0x9a968c, upD + 0.3, 0.18, upW + 0.3, upX, topY + 0.09, chZ);                  // cap
        for (const dz of [-0.28, 0.28]) pc(bM, paint, 0x9a5a38, 0.17, 0.5, upX, topY + 0.43, chZ + dz, 8);
      } else {
        const cx = chSide * W * 0.25, topY = ridgeY + 0.8;
        tb(bM, chMat, 1.3, topY - H + 0.5, 1.3, cx, H - 0.5 + (topY - H + 0.5) / 2, chZ, 1.5);
        pb(bM, paint, 0x9a968c, 1.6, 0.18, 1.6, cx, topY + 0.09, chZ);
        for (const dz of [-0.3, 0.3]) pc(bM, paint, 0x9a5a38, 0.17, 0.5, cx, topY + 0.43, chZ + dz, 8);
      }
    }

    // plumbing vents + box vents on the rear slope
    for (const [x, zf] of [[-W * 0.28, 0.35], [W * 0.18, 0.55]]) {
      const z = -D2 * zf, y = H + rise * (1 - zf);
      pc(bN, metal, 0x2a2b2d, 0.07, 0.7, x, y + 0.3, z, 8);
      pc(bN, metal, 0x2a2b2d, 0.11, 0.06, x, y + 0.66, z, 8);
    }
    pb(bN, paint, 0x38393b, 0.6, 0.26, 0.5, W * 0.3, H + rise * 0.6 + 0.04, -D2 * 0.4);

    // ------------------------------------------------------------- wall trim
    for (let f = 1; f < floors; f++) pb(bM, paint, brick ? 0xa39b8d : trim, W + 0.1, 0.22, D + 0.1, 0, P0 + f * FH, 0);
    if (!brick) for (const sx of [-1, 1]) for (const sz of [-1, 1]) pb(bM, paint, trim, 0.2, H - P0, 0.2, sx * (W2 + 0.02), P0 + (H - P0) / 2, sz * (D2 + 0.02));
    else for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let y = P0 + 0.6; y < H - 0.5; y += 1.35)       // brick quoins
      pb(bM, paint, 0xb8ae9e, 0.34, 0.5, 0.34, sx * (W2 + 0.01), y, sz * (D2 + 0.01));
    for (let i = 0; i < Math.max(2, Math.round(W / 5)); i++) pb(bN, paint, 0x1c1e20, 0.4, 0.16, 0.03, ((i + 0.5) / Math.max(2, Math.round(W / 5)) - 0.5) * W * 0.85, 0.32, D2 + 0.09);   // foundation vents

    // ------------------------------------------------------------- windows
    const nF = Math.max(2, Math.round(W / (big ? 3.8 : 3.2)));
    const fxs = Array.from({ length: nF }, (_, i) => -W2 + (i + 0.5) * W / nF);
    for (let f = 0; f < floors; f++) for (const x of fxs) {
      if (f === 0) {
        if (garage && Math.abs(x - gcx) < gw / 2 + winW / 2 + 0.25) continue;
        if (Math.abs(x - dcx) < pw / 2 + winW / 2 + 0.45) continue;
        if (bay && Math.abs(x - bayX) < bayW / 2 + 0.4) continue;
      }
      win(mtx(x, winY(f), D2), winW, winH, { grid: big, shut: useShutters });
    }
    // back
    const sI = Math.floor(rnd() * nF), bdX = fxs[sI];
    for (let f = 0; f < floors; f++) for (let i = 0; i < nF; i++) {
      if (f === 0 && i === sI) continue;
      win(mtx(fxs[i], winY(f), -D2, 0, PI, 0), winW, winH, { grid: big, shut: false });
    }
    // sides
    const nS = Math.max(1, Math.round(D / 4.6));
    for (let f = 0; f < floors; f++) for (let i = 0; i < nS; i++) {
      const z = -D2 + (i + 0.5) * D / nS;
      for (const sx of [-1, 1]) {
        if (!hip && sx === chSide && Math.abs(z - chZ) < 2.1) continue;
        sideWin(sx, z, f, { grid: big, shut: useShutters && z > 0 });
      }
    }
    // gable-end attic windows / louvres
    if (!hip) for (const sx of [-1, 1]) {
      const P = mtx(sx * W2, H + rise * 0.42, 0, 0, sx * PI / 2, 0);
      if (big && floors >= 3) win(P, 1.0, 1.2, { noHead: true });
      else {
        pb(bN, paint, trim, 1.5, 0.9, 0.06, sx * (W2 + 0.03), H + rise * 0.42, 0);
        pb(bN, paint, 0x26282a, 1.2, 0.6, 0.07, sx * (W2 + 0.04), H + rise * 0.42, 0);
        for (let j = 0; j < 4; j++) pb(bN, paint, 0xdedacc, 1.2, 0.03, 0.09, sx * (W2 + 0.05), H + rise * 0.42 - 0.24 + j * 0.16, 0);
      }
    }

    // ------------------------------------------------------------- front door + porch
    {
      const P = mtx(dcx, P0, D2), L = (b, m, col, w, h, d, x, y, z) => b.add(unitBox, m, P.clone().multiply(mtx(x, y, z, 0, 0, 0, w, h, d)), col);
      L(bM, paint, trim, 0.17, dh + 0.12, 0.18, -(dw / 2 + 0.09), dh / 2, 0.06);
      L(bM, paint, trim, 0.17, dh + 0.12, 0.18, dw / 2 + 0.09, dh / 2, 0.06);
      L(bM, paint, trim, dw + 0.5, 0.2, 0.2, 0, dh + 0.1, 0.07);
      L(bM, paint, trim, dw + 0.8, 0.08, 0.3, 0, dh + 0.24, 0.1);
      L(bG, paint, doorCol, dw, dh, 0.1, 0, dh / 2, 0.04);      // was bM  (front door)
      for (const cx of [-0.22, 0.22]) {
        L(bN, paint, doorCol, dw * 0.38, dh * 0.22, 0.03, cx * dw * 1.8 * 0.5 + 0, dh * 0.2, 0.1);
        L(bN, paint, doorCol, dw * 0.38, dh * 0.22, 0.03, cx * dw * 1.8 * 0.5 + 0, dh * 0.46, 0.1);
      }
      for (const cx of [-0.22, 0.22]) L(bW, glassB, 0xffffff, dw * 0.34, dh * 0.2, 0.04, cx * dw * 0.9, dh * 0.8, 0.09);
      L(bN, metal, 0xc9a24a, 0.1, 0.06, 0.08, dw * 0.34, dh * 0.45, 0.13);                      // handle
      L(bN, metal, 0xc9a24a, 0.05, 0.05, 0.08, dw * 0.34, dh * 0.5, 0.13);                      // deadbolt
      L(bN, paint, 0x3a3c3e, dw * 0.9, 0.05, 0.5, 0, 0.03, 0.4);                                 // doormat
      if (big) for (const sx of [-1, 1]) {                                                       // sidelights
        const x = sx * (dw / 2 + 0.55);
        L(bW, glassB, 0xffffff, 0.4, dh * 0.8, 0.06, x, dh * 0.45, 0.02);
        L(bW, paint, trim, 0.55, dh * 0.86, 0.12, x, dh * 0.45, -0.0);
        L(bW, glassB, 0xffffff, 0.4, dh * 0.8, 0.08, x, dh * 0.45, 0.05);
      }
      for (const sx of [-1, 1]) {                                                                // wall lanterns
        const x = sx * (dw / 2 + (big ? 1.25 : 0.7));
        L(bN, metal, 0x1f2022, 0.16, 0.26, 0.1, x, dh * 0.78, 0.06);
        L(bN, lampGlowMaterial, 0xffffff, 0.1, 0.18, 0.08, x, dh * 0.78, 0.11);
      }
    }
    {
      const pcH = Math.min(FH * 0.78, 3.7), pwY = Math.min(P0 + pcH + 0.8, P0 + FH - 0.15);
      tb(bM, foundationMat, pw, P0 - 0.12, pd, dcx, (P0 - 0.12) / 2, D2 + pd / 2, 1.2);
      tb(bM, woodMat, pw + 0.1, 0.14, pd + 0.1, dcx, P0 - 0.07, D2 + pd / 2 + 0.02, 1.2);
      for (let i = 0; i < 2; i++) { const top = P0 * (2 - i) / 3; tb(bM, driveMat, 1.9, top, 0.42, dcx, top / 2, D2 + pd + 0.21 + i * 0.42, 1); }
      for (const sx of [-1, 1]) {
        const x = dcx + sx * (pw / 2 - 0.22), z = D2 + pd - 0.22;
        tb(bM, stoneMat, 0.62, 0.9, 0.62, x, P0 + 0.38, z, 1);
        pb(bM, paint, trim, 0.3, pcH - 0.83, 0.3, x, P0 + 0.83 + (pcH - 0.83) / 2, z);
        pb(bM, paint, trim, 0.44, 0.1, 0.44, x, P0 + pcH - 0.05, z);
        const rx = dcx + sx * (pw / 2 - 0.1);                                                    // railing along each side
        pb(bN, paint, trim, 0.08, 0.08, pd - 0.4, rx, P0 + 0.95, D2 + (pd - 0.4) / 2 + 0.1);
        pb(bN, paint, trim, 0.08, 0.08, pd - 0.4, rx, P0 + 0.25, D2 + (pd - 0.4) / 2 + 0.1);
        for (let j = 0; j < 4; j++) pb(bN, paint, trim, 0.04, 0.7, 0.04, rx, P0 + 0.6, D2 + 0.4 + j * (pd - 1.0) / 3);
      }
      pb(bM, paint, trim, pw, 0.3, 0.26, dcx, P0 + pcH - 0.05, D2 + pd - 0.22);
      pb(bM, paint, 0xdedacc, pw - 0.3, 0.06, pd - 0.1, dcx, P0 + pcH + 0.02, D2 + pd / 2);
      slab(bR, roofMat, 'z', D2, pwY, D2 + pd + 0.3, P0 + pcH + 0.1, 0.16, pw + 0.7, 0.05, 1.6, dcx);
      pb(bM, paint, trim, pw + 0.7, 0.2, 0.08, dcx, P0 + pcH, D2 + pd + 0.32);
    }

    // ------------------------------------------------------------- garage
    if (garage) {
      const P = mtx(gcx, 0, D2), L = (b, m, col, w, h, d, x, y, z) => b.add(unitBox, m, P.clone().multiply(mtx(x, y, z, 0, 0, 0, w, h, d)), col);
      L(bM, paint, trim, gdw + 0.5, 0.26, 0.2, 0, gdh + 0.13, 0.1);
      for (const sx of [-1, 1]) L(bM, paint, trim, 0.25, gdh + 0.2, 0.2, sx * (gdw / 2 + 0.125), (gdh + 0.2) / 2, 0.1);
      L(bG, paint, garCol, gdw, gdh, 0.1, 0, gdh / 2, 0.1);     // was bM  (garage door)
      for (let i = 1; i < 4; i++) L(bN, paint, 0x000000, gdw - 0.1, 0.04, 0.05, 0, gdh * i / 4, 0.16);
      for (let i = 0; i < 5; i++) L(bW, glassB, 0xffffff, gdw / 5 - 0.18, 0.4, 0.04, -gdw / 2 + (i + 0.5) * gdw / 5, gdh - 0.32, 0.17);
      L(bN, metal, 0x4a4c4e, 0.5, 0.04, 0.05, 0, gdh * 0.28, 0.17);
      for (const sx of [-1, 1]) {
        L(bN, metal, 0x1f2022, 0.2, 0.3, 0.12, sx * (gdw / 2 + 0.7), gdh + 0.1, 0.1);
        L(bN, lampGlowMaterial, 0xffffff, 0.12, 0.2, 0.1, sx * (gdw / 2 + 0.7), gdh + 0.1, 0.16);
      }
    }

    // ------------------------------------------------------------- bay window
    if (bay) {
      const P0b = D2 + 0.45;
      tb(bC, foundationMat, bayW + 0.14, P0, 1.0, bayX, P0 / 2, P0b, 1.2);
      tb(bC, wallMat, bayW, bayH, 0.9, bayX, P0 + bayH / 2, P0b, wallTile);
      pb(bM, paint, trim, bayW + 0.3, 0.2, 1.2, bayX, P0 + bayH + 0.08, P0b + 0.05);
      slab(bR, roofMat, 'z', D2, P0 + bayH + 0.7, D2 + 1.3, P0 + bayH + 0.2, 0.16, bayW + 0.5, 0.05, 1.6, bayX);
      const bh = clamp(bayH * 0.62, 1.4, 2.3);
      win(mtx(bayX, P0 + 0.5 + bh / 2 + 0.2, D2 + 0.9), bayW - 0.9, bh, { grid: true, noHead: true });
    }

    // ------------------------------------------------------------- rear deck + sliding door
    {
      const P = mtx(bdX, P0 + 1.15, -D2, 0, PI, 0);
      win(P, 2.4, 2.3, { noHead: true });
      tb(bM, woodMat, 4.6, 0.14, 3.0, bdX, P0 - 0.07, -D2 - 1.5, 1.2);
      for (const [x, z] of [[-2.2, -2.9], [2.2, -2.9], [-2.2, -0.2], [2.2, -0.2]]) pb(bM, paint, 0x5b4a38, 0.16, P0, 0.16, bdX + x, P0 / 2 - 0.07, -D2 + z);
      for (const sx of [-1, 1]) { pb(bN, paint, trim, 0.08, 0.08, 2.8, bdX + sx * 2.25, P0 + 0.95, -D2 - 1.5); pb(bN, paint, trim, 0.08, 0.08, 2.8, bdX + sx * 2.25, P0 + 0.3, -D2 - 1.5); }
      pb(bN, paint, trim, 4.6, 0.08, 0.08, bdX, P0 + 0.95, -D2 - 3.0); pb(bN, paint, trim, 4.6, 0.08, 0.08, bdX, P0 + 0.3, -D2 - 3.0);
      for (let j = 0; j < 8; j++) pb(bN, paint, trim, 0.04, 0.7, 0.04, bdX - 2.1 + j * 0.6, P0 + 0.6, -D2 - 3.0);
      for (let i = 0; i < 2; i++) { const top = P0 * (2 - i) / 3; tb(bM, driveMat, 1.4, top, 0.4, bdX, top / 2, -D2 - 3.2 - i * 0.4, 1); }
      pb(bN, metal, 0x1f2022, 0.2, 0.3, 0.12, bdX + 1.7, P0 + 2.4, -D2 - 0.07);
      pb(bN, lampGlowMaterial, 0xffffff, 0.12, 0.2, 0.1, bdX + 1.7, P0 + 2.4, -D2 - 0.12);
    }

    // ------------------------------------------------------------- site: drive, path, planting, utilities
    const drive = drivewayLength;
    if (drive > 0) {
      const dX = garage ? gcx : (dcx > 0 ? -1 : 1) * W * 0.28, dWid = garage ? gw - 0.2 : 3.0;
      tb(bM, driveMat, dWid, 0.05, drive + 0.1, dX, 0.025, D2 + drive / 2, 3);
      for (let z = 3; z < drive; z += 3) pb(bM, paint, 0x6e6b64, dWid, 0.01, 0.04, dX, 0.054, D2 + z);
      if (garage) tb(bM, driveMat, dWid + 2.4, 0.045, 0.9, dX, 0.022, D2 + drive - 0.2, 3);        // curb flare
      const z0 = D2 + pd + 0.84, Lp = drive - (pd + 0.84);
      if (Lp > 0.5) tb(bM, driveMat, 1.3, 0.05, Lp, dcx, 0.025, z0 + Lp / 2, 2);
      // mailbox
      const mx = garage ? gcx - gside * 3.6 : dX + 2.4, mz = D2 + drive - 0.6;
      pb(bN, paint, 0x59402e, 0.12, 1.0, 0.12, mx, 0.5, mz);
      pb(bN, metal, 0x25272a, 0.3, 0.28, 0.6, mx, 1.12, mz);
      pb(bN, paint, 0xb5121b, 0.04, 0.24, 0.04, mx + 0.19, 1.25, mz + 0.1);
      // wheelie bins
      if (garage) for (const [dx, c] of [[0, 0x2f4a3a], [0.8, 0x1f4e79]]) {
        const bx = gcx - gside * (gdw / 2 + 1.2) - gside * dx, bz = D2 + 0.7;
        bN.add(unitBin, paint, mtx(bx, 0.55, bz, 0, 0, 0, 0.62, 1.1, 0.72), c);
        pb(bN, paint, 0x151617, 0.66, 0.06, 0.76, bx, 1.12, bz);
      }
    }
    // foundation planting
    for (let x = -W2 + 1.2; x < W2 - 0.8; x += 2.2 + rnd() * 0.8) {
      if (Math.abs(x - dcx) < pw / 2 + 0.6) continue;
      if (garage && Math.abs(x - gcx) < gw / 2 + 0.3) continue;
      if (bay && Math.abs(x - bayX) < bayW / 2 + 0.4) continue;
      const r = 0.45 + rnd() * 0.3, c = pick(FOLIAGE);
      ps(bN, paint, c, r, x, r * 0.8, D2 + 0.7, 1, 0.85, 1);
      if (rnd() < 0.5) ps(bN, paint, pick(FOLIAGE), r * 0.7, x + 0.5, r * 0.6, D2 + 0.9, 1, 0.85, 1);
    }
    // utilities on the side + rear walls
    const uz = -D2 + 2.0, usx = -chSide;
    pb(bN, metal, 0xb8bbbd, 0.2, 0.55, 0.4, usx * (W2 + 0.1), 1.5, uz);                           // electric meter
    pc(bN, metal, 0xcfd2d4, 0.15, 0.1, usx * (W2 + 0.22), 1.5, uz, 12, 0, 0, PI / 2);
    pbar(bN, metal, 0x44474a, [usx * (W2 + 0.07), 0.2, uz + 0.4], [usx * (W2 + 0.07), 1.2, uz + 0.4], 0.04);
    const acX = bdX + (bdX > 0 ? -4 : 4), acZ = -D2 - 0.9;                                        // condenser
    pb(bN, metal, 0xc9cccd, 0.95, 0.85, 0.95, acX, 0.45, acZ);
    pc(bN, metal, 0x2a2c2e, 0.38, 0.03, acX, 0.9, acZ, 14);
    pb(bN, paint, 0x888b8c, 1.1, 0.08, 1.1, acX, 0.04, acZ);
    // dumpster-style hose reel + spigot
    pb(bN, metal, 0x7b5a2c, 0.05, 0.05, 0.12, -usx * (W2 + 0.04), 0.7, D2 - 1.2);
    {
      const lawnFront = D2 + Math.max(drive - 0.15, 2.5), lawnBack = D2 + 6;
      tb(bL, lawnMat, W + 5, 0.03, lawnFront + lawnBack, 0, 0.015, (lawnFront - lawnBack) / 2, 6);
    }


    const mC = bC.flush(), mR = bR.flush(), mW = bW.flush(), mM = bM.flush(), mN = bN.flush(), mG = bG.flush(), mL = bL.flush();
    const wallCol = [0xa05842, 0x6c808e, 0xbeaa88][wi];
    const tag = (mesh, cat, color, mpa, plate = false) => { mesh.userData.hpart = { cat, color, mpa, plate }; };
    for (const m of mC) m.material === wallMat ? tag(m, 'wall', wallCol, brick ? 190 : 40, !brick) : tag(m, 'skip');
    for (const m of mR) tag(m, 'roof', roofTint, 22, true);
    for (const m of mW) m.material === paint ? tag(m, 'trim', trim, 14) : tag(m, 'glass', 0x9dc0d6, 10, true);
    for (const m of mM) {
      if (m.material === wallMat || m.material === stoneMat) tag(m, 'chimney', brick ? wallCol : 0x8a857c, 190);
      else if (m.material === foundationMat || m.material === driveMat) tag(m, 'skip');
      else if (m.material === woodMat) tag(m, 'deck', 0x7a5c3e, 35);
      else tag(m, 'trim', trim, 14);
    }
    for (const m of mN) tag(m, 'trim', trim, 14);
    for (const m of mG) tag(m, 'door', garCol, 25, true);
    building.userData.damageParts = { walls: mC, roof: mR, windows: mW };
    building.userData.lodFarDetails = mW.concat(mM, mG);
    building.userData.lodDetails = mN;
    building.userData.lodGroundDetails = mL;
    building.userData.lodCullDistance = 2000;
    building.userData.isHouse = true;
    scene.add(building);
    building.updateMatrixWorld(true);
    building.traverse(object => {
      object.matrixAutoUpdate = false;
      object.matrixWorldAutoUpdate = false;
    });
    const rec = { object: building, type: 'building', destroyed: false, damage: 0, damageStage: 0, cityId };
    structures.push(rec);
    hooks.onBuilt?.(rec);
    return rec;
  }

  return { addBuilding, buildingMaterials, hooks };
}
