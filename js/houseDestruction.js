import * as THREE from 'three';

const RHO = 1.2, G = 9.81;
const { clamp } = THREE.MathUtils;
const hash1 = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V3(0, 1, 0);
const qd = (v) => 0.5 * RHO * v * v;

// v = wind speed (m/s) at which |Cp|=1 loading equals the nominal panel capacity; cell = panel size (m)
const SPEC = {
  roof:    { v: 70, cell: 2.4 },
  wall:    { v: 66, cell: 1.9 },
  glass:   { v: 42, cell: 1.3 },
  door:    { v: 44, cell: 1.1 },
  trim:    { v: 60, cell: 2.2 },
  chimney: { v: 72, cell: 1.5 },
  deck:    { v: 55, cell: 1.6 }
};
const DENSITY = { trim: 450, chimney: 1800, deck: 500 };
const FRAME_V = 74;   // m/s: lateral frame capacity of an average house (EF3/EF4 boundary)

// ---------- split long triangles so a wall / roof / gutter can fail piece by piece
function subdivide(geo, maxEdge) {
  const names = ['position', 'normal', 'uv', 'color'].filter(n => geo.attributes[n]);
  const sizes = names.map(n => geo.attributes[n].itemSize);
  const offs = []; let stride = 0; for (const s of sizes) { offs.push(stride); stride += s; }
  const src = names.map(n => geo.attributes[n].array);
  const readV = (i) => { const r = new Float32Array(stride); for (let k = 0; k < names.length; k++) for (let c = 0; c < sizes[k]; c++) r[offs[k] + c] = src[k][i * sizes[k] + c]; return r; };
  const mid = (a, b) => { const r = new Float32Array(stride); for (let i = 0; i < stride; i++) r[i] = (a[i] + b[i]) * 0.5; return r; };
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const lim = maxEdge * maxEdge, out = [], stack = [], n = geo.attributes.position.count / 3;
  for (let t = 0; t < n; t++) {
    stack.push([readV(3 * t), readV(3 * t + 1), readV(3 * t + 2)]);
    while (stack.length) {
      const [a, b, c] = stack.pop(), ab = d2(a, b), bc = d2(b, c), ca = d2(c, a), mx = Math.max(ab, bc, ca);
      if (mx <= lim || out.length > 90000) { out.push(a, b, c); continue; }
      if (mx === ab) { const m = mid(a, b); stack.push([a, m, c], [m, b, c]); }
      else if (mx === bc) { const m = mid(b, c); stack.push([a, b, m], [a, m, c]); }
      else { const m = mid(c, a); stack.push([a, b, m], [b, c, m]); }
    }
  }
  const g = new THREE.BufferGeometry();
  names.forEach((nm, k) => {
    const arr = new Float32Array(out.length * sizes[k]);
    for (let i = 0; i < out.length; i++) for (let c = 0; c < sizes[k]; c++) arr[i * sizes[k] + c] = out[i][offs[k] + c];
    g.setAttribute(nm, new THREE.BufferAttribute(arr, sizes[k]));
  });
  return g;
}

// per-vertex "gone" flag: failed panels collapse to a point
const patch = (mat) => {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGone;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (aGone > 0.5) transformed = vec3(0.0);');
  };
  mat.customProgramCacheKey = () => 'houseGone1';
  return mat;
};

export function createHouseDestruction({ scene, engine, getTornadoes }) {
  const { windAt, addPiece, fragmentBox, dust, impactTargets } = engine;
  const houses = [], falling = [];
  const wind = V3(), _a = V3(), _b = V3(), _q = new THREE.Quaternion();
  const rnd = Math.random;
  const S = { qT: 0, qH: 0, cpi: 0.18, dp: 0, ux: 1, uz: 0 };
  let acc = 0, regBudget = 1;

  // ================================================================= cells
  function buildCells(mesh, hp, seed, dims) {
    const cs = SPEC[hp.cat].cell, cat = hp.cat;
    const geo = subdivide(mesh.geometry, cs);
    mesh.geometry.dispose(); mesh.geometry = geo;
    const pos = geo.attributes.position, tri = (pos.count / 3) | 0;
    geo.computeBoundingBox(); const bb = geo.boundingBox;
    const hw = dims.width / 2, hd = dims.depth / 2;
    const map = new Map(), cells = [];
    const A = V3(), B = V3(), C = V3(), e1 = V3(), e2 = V3(), n = V3();
    for (let t = 0; t < tri; t++) {
      A.fromBufferAttribute(pos, 3 * t); B.fromBufferAttribute(pos, 3 * t + 1); C.fromBufferAttribute(pos, 3 * t + 2);
      n.crossVectors(e1.subVectors(B, A), e2.subVectors(C, A));
      const a2 = n.length(); if (a2 < 1e-9) continue; n.multiplyScalar(1 / a2);
      const cx = (A.x + B.x + C.x) / 3, cy = (A.y + B.y + C.y) / 3, cz = (A.z + B.z + C.z) / 3;
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      const nd = ax > ay && ax > az ? (n.x > 0 ? 0 : 1) : ay > az ? (n.y > 0 ? 2 : 3) : (n.z > 0 ? 4 : 5);
      const key = Math.floor(cx / cs) + ',' + Math.floor(cy / cs) + ',' + Math.floor(cz / cs) + ',' + nd;
      let c = map.get(key);
      if (!c) {
        c = { id: cells.length, area: 0, n: V3(), c: V3(), min: V3(1e9, 1e9, 1e9), max: V3(-1e9, -1e9, -1e9), tris: [], tied: [],
          failed: false, slave: false, exposed: 0, mult: 1, zone: 1, dead: 0, nw: V3() };
        map.set(key, c); cells.push(c);
      }
      const a = a2 * 0.5; c.area += a; c.n.addScaledVector(n, a);
      c.c.x += cx * a; c.c.y += cy * a; c.c.z += cz * a;
      c.min.min(A).min(B).min(C); c.max.max(A).max(B).max(C); c.tris.push(t);
    }
    for (const c of cells) {
      c.c.multiplyScalar(1 / c.area);
      const nl = c.n.length(); c.nrm = nl > 1e-4 ? c.n.clone().multiplyScalar(1 / nl) : V3(0, 1, 0);
      c.ext = c.max.clone().sub(c.min);
      const outward = c.nrm.x * c.c.x + c.nrm.z * c.c.z > 0;       // house centre is the local origin
      if (cat === 'roof') c.spawn = c.nrm.y > 0.25 && c.area > 0.5;
      else if (cat === 'wall' || cat === 'glass') c.spawn = Math.abs(c.nrm.y) < 0.7 && outward && c.area > 0.1;
      else if (cat === 'door') c.spawn = Math.abs(c.nrm.y) < 0.7 && c.nrm.z > 0.5;
      else c.spawn = Math.max(c.ext.x, c.ext.y, c.ext.z) > 0.25 && c.area > 0.04;
      let cap = 0.65 + 0.7 * hash1(seed + c.id * 7.31);                    // per-panel capacity scatter
      if (cat === 'roof') {
        const ex = hw + 0.8 - Math.abs(c.c.x), ez = hd + 0.8 - Math.abs(c.c.z);
        c.zone = (ex < 1.6 && ez < 1.6) ? 2.4 : (ex < 1.6 || ez < 1.6) ? 1.8 : (c.c.y > bb.max.y - 0.9 ? 1.4 : 1);
        if (c.c.y < dims.height) c.zone = Math.max(c.zone, 1.8);           // porch / bay roofs are all edge
        c.dead = hp.mpa * G * 0.9;
      } else if (cat === 'wall') {
        const tang = Math.abs(c.nrm.x) > Math.abs(c.nrm.z) ? hd - Math.abs(c.c.z) : hw - Math.abs(c.c.x);
        c.zone = tang < 1.4 ? 1.35 : 1;                                     // corner suction zones
        cap *= 1 - 0.15 * (c.c.y - bb.min.y) / (bb.max.y - bb.min.y + 1e-3);
      }
      c.cap = cap;
    }
    // hidden faces (underside, slab edges) disappear together with the visible panel they belong to
    if (cat === 'roof' || cat === 'wall' || cat === 'door' || cat === 'glass') {
      const sp = cells.filter(c => c.spawn);
      for (const c of cells) {
        if (c.spawn || !sp.length) continue;
        let best = null, bd = cs * cs * 1.5;
        for (const s of sp) { const d = c.c.distanceToSquared(s.c); if (d < bd) { bd = d; best = s; } }
        if (best) { best.tied.push(c); c.slave = true; }
      }
    }
    return cells;
  }

  function register(rig) {
    const g = rig.g, dims = rig.dims;
    let seed = rig.seed;
    for (const o of g.children.slice()) {
      const hp = o.userData.hpart;
      if (!o.isMesh || !hp || hp.cat === 'skip') continue;
      const cells = buildCells(o, hp, seed += 17, dims);
      if (!cells.length) continue;
      const src = o.material, mat = patch(src.clone());
      if (hp.cat === 'wall') mat.side = THREE.DoubleSide;                   // see the inside of a gutted house
      o.material = mat;
      if (o.castShadow) o.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
      const attr = new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count), 1);
      attr.setUsage(THREE.DynamicDrawUsage);
      o.geometry.setAttribute('aGone', attr);
      let area = 0;
      for (const c of cells) {
        if (c.slave) continue;
        area += c.area;
        c.nw.copy(c.nrm).applyAxisAngle(UP, g.rotation.y);                  // world-space normal for wind loading
      }
      rig.area[hp.cat] += area;
      rig.meshes.push({ mesh: o, src, mat, hp, cells, live: cells.filter(c => !c.slave), minCap: cells.reduce((a, c) => c.slave ? a : Math.min(a, c.cap), 9), attr, capPa: qd(SPEC[hp.cat].v) });
    }
    let elig = 0;                                                           // cap pieces per house, conserve mass
    for (const m of rig.meshes) for (const c of m.cells) if (c.spawn && !c.slave) elig++;
    const stride = Math.max(1, Math.ceil(elig / 120));
    for (const m of rig.meshes) { let k = 0; for (const c of m.cells) if (c.spawn && !c.slave) { if (k++ % stride === 0) c.mult = stride; else c.spawn = false; } }
    rig.reg = true;
  }

  // ================================================================= loads
  function cellLoad(c, cat) {
    switch (cat) {
      case 'roof': {
        const cosW = c.nw.x * S.ux + c.nw.z * S.uz;
        const base = cosW > 0 ? 0.55 : 0.65;
        return S.qT * Math.max(0, base * c.zone * (1 + 0.2 * c.exposed) + S.cpi) + S.dp * 0.5 - c.dead;
      }
      case 'wall': case 'glass': case 'door': {
        const cosW = c.nw.x * S.ux + c.nw.z * S.uz;                          // >0 windward
        let cpe = cosW > 0 ? -0.7 + 1.5 * cosW : -0.7 - 0.2 * cosW;          // +0.8 windward, -0.7 side, -0.5 lee
        if (cpe < 0) cpe *= c.zone * (1 + 0.15 * c.exposed);
        return S.qH * Math.abs(cpe - S.cpi);
      }
      case 'chimney': return S.qH * 1.3;
      case 'deck': return S.qT * 0.5;
      default: return S.qH * (1 + 0.2 * c.exposed);
    }
  }

  function failCell(rig, m, c) {
    if (c.failed) return;
    const arr = m.mesh.geometry.attributes.aGone.array;
    for (const x of [c, ...c.tied]) { x.failed = true; for (const t of x.tris) arr[3 * t] = arr[3 * t + 1] = arr[3 * t + 2] = 1; }
    m.attr.needsUpdate = true;
    const cat = m.hp.cat;
    rig.failed[cat] += c.area;
    if (cat === 'glass' || cat === 'door') {                                  // new opening → internal pressure changes
      if (c.nw.x * rig.ux + c.nw.z * rig.uz > 0.3) rig.openW += c.area * c.mult; else rig.openO += c.area * c.mult;
    }
    if (cat === 'roof' || cat === 'wall' || cat === 'trim') {                 // neighbours become the new exposed edge
      const r2 = (SPEC[cat].cell * 1.7) ** 2;
      for (const o of m.live) if (!o.failed && o.nrm.dot(c.nrm) > 0.6 && o.c.distanceToSquared(c.c) < r2) o.exposed = Math.min(3, o.exposed + 1);
    }
    if (c.spawn) {
      rig.pend.push({ m, c, k: 'cell' });
      if (cat === 'roof' && rnd() < 0.28 * c.mult) rig.pend.push({ m, c, k: 'lumber' });
      else if (cat === 'wall' && rnd() < 0.35 * c.mult) rig.pend.push({ m, c, k: 'lumber' });
    }
  }

  // ================================================================= debris
  function spawnFromCell(rig, m, c) {
    const hp = m.hp, cat = hp.cat;
    const mw = m.mesh.matrixWorld, gq = new THREE.Quaternion();
    mw.decompose(_a, gq, _b);
    const p = c.c.clone().applyMatrix4(mw);
    const col = new THREE.Color(hp.color).multiplyScalar(0.85 + 0.3 * rnd());
    const o = { p, color: col, src: rig, spec: { color: [hp.color] }, h: V3(), v: V3(), w: V3((rnd() - .5) * 3, (rnd() - .5) * 3, (rnd() - .5) * 3), mu: 0.55, e: 0.25 };
    // house debris: roof shingles, lap siding, door slabs, glass shards, chimney brick, deck boards and trim
    o.shape = cat === 'roof' ? 'shingle' : (cat === 'wall' || cat === 'door') ? 'siding' : cat === 'glass' ? 'box' : cat === 'chimney' ? 'brick' : 'plank';
    if (cat === 'roof' || cat === 'wall' || cat === 'glass' || cat === 'door') {
      const s = Math.sqrt(c.area * c.mult);
      o.h.set(clamp(s * 0.5 * (0.85 + 0.3 * rnd()), 0.12, 1.6), hp.plate ? (cat === 'roof' ? 0.012 : 0.022) : 0.09, clamp(s * 0.5 * (0.85 + 0.3 * rnd()), 0.12, 1.6));
      o.m = Math.max(0.5, hp.mpa * 4 * o.h.x * o.h.z);
      o.plate = !!hp.plate;
      o.q = gq.clone().multiply(new THREE.Quaternion().setFromUnitVectors(UP, c.nrm)).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rnd() * 6.283));
      o.vBreak = cat === 'glass' ? 5 : cat === 'roof' ? 1e9 : (hp.plate ? 30 : 18);
      o.vanish = cat === 'glass';
      o.v.copy(c.nrm).applyQuaternion(gq).multiplyScalar(1.2);
    } else {
      o.h.set(clamp(c.ext.x / 2, 0.03, 1.4), clamp(c.ext.y / 2, 0.03, 1.4), clamp(c.ext.z / 2, 0.03, 1.4));
      o.m = Math.max(0.5, (DENSITY[cat] || 450) * 8 * o.h.x * o.h.y * o.h.z);
      o.q = gq.clone(); o.vBreak = cat === 'chimney' ? 12 : 25;
    }
    windAt(p, wind); o.v.addScaledVector(wind, rig.collapsed ? 0.1 : 0.25); o.v.y += 1.5 + rnd() * 2.5;
    if (rig.spin) { _a.copy(rig.spin.axis).multiplyScalar(rig.spin.w); _b.copy(p).sub(rig.spin.pivot); o.v.add(_a.cross(_b)); }
    addPiece(o);
  }
  function spawnLumber(rig, m, c) {            // rafters and studs: the classic windborne missile
    const roof = m.hp.cat === 'roof', len = roof ? 2.2 + rnd() * 1.6 : 1.2 + rnd();
    const p = c.c.clone().applyMatrix4(m.mesh.matrixWorld);
    const gq = new THREE.Quaternion(); m.mesh.matrixWorld.decompose(_a, gq, _b);
    const h = roof ? V3(0.045, 0.1, len / 2) : V3(0.045, len / 2, 0.09);
    const o = { shape: 'plank', p, color: new THREE.Color(0xb8935a).multiplyScalar(0.8 + 0.3 * rnd()), src: rig, spec: { color: [0xb8935a] }, h,
      m: 500 * 8 * h.x * h.y * h.z, q: gq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(UP, rnd() * 6.283)),
      v: V3(), w: V3((rnd() - .5) * 6, (rnd() - .5) * 6, (rnd() - .5) * 6), vBreak: 14, mu: 0.5, e: 0.3 };
    windAt(p, wind); o.v.copy(wind).multiplyScalar(0.3); o.v.y += 2 + rnd() * 3;
    if (rig.spin) { _a.copy(rig.spin.axis).multiplyScalar(rig.spin.w); _b.copy(p).sub(rig.spin.pivot); o.v.add(_a.cross(_b)); }
    addPiece(o);
  }
  function flushPend(rig, max) {
    let n = 0;
    while (rig.pend.length && n++ < max) {
      const e = rig.pend.pop();
      if (e.k === 'lumber') spawnLumber(rig, e.m, e.c); else spawnFromCell(rig, e.m, e.c);
    }
    if (!rig.pend.length && rig.collapsed) rig.spin = null;
  }

  // ================================================================= what was inside the house
  // [count, half extents, colour, mass kg, shape, plate]
  const CONTENTS = [
    [1, [0.95, 0.40, 0.45], 0x5b4636, 70, 'box', false],     // sofa
    [1, [1.00, 0.14, 0.90], 0xd8cfb8, 25, 'box', false],     // mattress
    [1, [0.40, 0.90, 0.40], 0xe9ebea, 90, 'box', false],     // fridge
    [2, [0.55, 0.40, 0.30], 0x8a6a44, 40, 'box', false],     // cabinets
    [1, [0.70, 0.04, 0.45], 0x8a6a44, 20, 'plank', false],   // table top
    [8, [0.60, 0.008, 1.20], 0xeeeeea, 8, 'siding', true],   // drywall sheets
    [10, [0.40, 0.07, 0.70], 0xe8a0b0, 3, 'chunk', false]    // insulation batts (lumpy, light)
  ];
  function spawnContents(rig) {
    const d = rig.dims, g = rig.g, k = clamp(d.width * d.depth / 120, 0.5, 2), cs = Math.cos(g.rotation.y), sn = Math.sin(g.rotation.y);
    for (const [cnt, hh, color, mass, shape, plate] of CONTENTS) {
      for (let i = 0, n = Math.max(1, Math.round(cnt * k)); i < n; i++) {
        const lx = (rnd() - 0.5) * d.width * 0.7, lz = (rnd() - 0.5) * d.depth * 0.7;
        const p = V3(g.position.x + lx * cs + lz * sn, g.position.y + 0.6 + rnd() * d.height * 0.4, g.position.z - lx * sn + lz * cs);
        windAt(p, wind);
        const o = {
          shape, plate, p, src: rig, color: new THREE.Color(color).multiplyScalar(0.85 + 0.3 * rnd()),
          spec: { color: [color], shape }, h: V3(hh[0], hh[1], hh[2]), m: mass,
          q: new THREE.Quaternion().setFromAxisAngle(UP, rnd() * 6.283),
          v: wind.clone().multiplyScalar(0.25).add(V3((rnd() - 0.5) * 3, 1 + rnd() * 2, (rnd() - 0.5) * 3)),
          w: V3((rnd() - 0.5) * 4, (rnd() - 0.5) * 4, (rnd() - 0.5) * 4), mu: 0.6, e: 0.15, vBreak: 1e9
        };
        if (mass <= 3) o.cd = 1.6;                                           // insulation drifts
        addPiece(o);
      }
    }
  }

  // ================================================================= racking collapse (hinge on the leeward base edge)
  function startFall(rig, wx, wz, ratio) {
    const g = rig.g, d = rig.dims, hl = Math.hypot(wx, wz) || 1;
    const dx = wx / hl, dz = wz / hl, r = g.rotation.y;
    const ex = Math.abs(dx * Math.cos(r) - dz * Math.sin(r)), ez = Math.abs(dx * Math.sin(r) + dz * Math.cos(r));
    const sup = d.width / 2 * ex + d.depth / 2 * ez + 0.4;
    const pivotW = V3(g.position.x + dx * sup, g.position.y, g.position.z + dz * sup);
    const axisW = V3(dz, 0, -dx);                                           // tips the house toward the wind direction
    g.matrixWorldAutoUpdate = true;                                         // houses are frozen; wake only this one
    const dyn = new THREE.Group();
    for (const ch of g.children.slice()) { const hp = ch.userData.hpart; if (ch.isMesh && hp && hp.cat !== 'skip') dyn.add(ch); }
    g.add(dyn);                                                             // slab, drive and lawn stay put
    const order = [];
    for (const m of rig.meshes) for (const c of m.live) if (!c.failed) order.push([m, c, c.c.y + rnd() * 3]);
    order.sort((a, b) => b[2] - a[2]);                                      // roof / upper panels go first
    rig.dyn = dyn;
    rig.fall = {
      t: 0, dur: clamp(1.7 - 4 * (ratio - 1), 0.55, 1.7), th: THREE.MathUtils.lerp(0.35, 0.8, clamp((ratio - 1) * 3, 0, 1)),
      pivotW, axisW, pivotL: g.worldToLocal(pivotW.clone()), axisL: axisW.clone().applyAxisAngle(UP, -r),
      order, idx: 0, dx, dz, sup
    };
    rig.rec.collapsing = true;                                              // vehicle collision ignores it while it deforms
    falling.push(rig);
    dust(rig.pos, 1);
  }
  function stepFall(rig, dt) {
    const f = rig.fall; f.t += dt;
    const s = Math.min(1, f.t / f.dur), th = f.th * s * s, om = s < 1 ? 2 * f.th * f.t / (f.dur * f.dur) : 0;
    _q.setFromAxisAngle(f.axisL, th);
    rig.dyn.quaternion.copy(_q);
    rig.dyn.position.copy(f.pivotL).sub(_a.copy(f.pivotL).applyQuaternion(_q));
    rig.dyn.updateMatrix(); rig.dyn.updateMatrixWorld(true);
    rig.spin = { axis: f.axisW, w: om, pivot: f.pivotW };
    const target = Math.floor(f.order.length * Math.pow(s, 1.3));
    while (f.idx < target) { const [m, c] = f.order[f.idx++]; failCell(rig, m, c); }
    if (s >= 1) finishFall(rig);
  }
  function finishFall(rig) {
    const f = rig.fall, g = rig.g, d = rig.dims;
    while (f.idx < f.order.length) { const [m, c] = f.order[f.idx++]; failCell(rig, m, c); }
    rig.spin.w = 1.0;
    fragmentBox(V3(g.position.x + f.dx * f.sup * 0.4, g.position.y + d.height * 0.3, g.position.z + f.dz * f.sup * 0.4),
      g.quaternion.clone(), V3(d.width * 0.42, d.height * 0.28, d.depth * 0.42), d.width * d.depth * d.height * 3.5,
      { frag: 2.4, color: [0x7a5a38, 0xbab4a6, 0x8d8f90], shapes: ['plank', 'chunk', 'chunk'] }, V3(f.dx * 3, 0, f.dz * 3), 3);
    spawnContents(rig);
    dust(rig.pos, 1);
    rig.collapsed = true; rig.rec.destroyed = true; rig.rec.collapsing = false;
    rig.fall = null; falling.splice(falling.indexOf(rig), 1);
  }

  // ================================================================= per-house tick
  function tickHouse(rig, dt, tors) {
    if (rig.collapsed || rig.fall) return;
    const p = rig.pos; let near = false, nearReg = false;
    for (const t of tors) {
      const dx = p.x - t.group.position.x, dz = p.z - t.group.position.z, d2 = dx * dx + dz * dz;
      const rN = t.outerRadius * 2.5 + rig.R, rR = t.outerRadius * 3.5 + rig.R + 80;
      if (d2 < rN * rN) near = true;
      if (d2 < rR * rR) nearReg = true;
    }
    if (!rig.reg) { if (nearReg && regBudget > 0) { regBudget--; register(rig); } else return; }
    if (!near) return;

    // peak wind around the roof line + direction from the centre
    let vPeak = 0, qT = 0, qH = 0, cwx = 0, cwz = 0;
    const pts = [[0, 0], [rig.hw, rig.hd], [-rig.hw, rig.hd], [rig.hw, -rig.hd], [-rig.hw, -rig.hd]];
    for (let i = 0; i < 5; i++) {
      _a.set(p.x + pts[i][0], p.y + rig.H * 0.65, p.z + pts[i][1]); windAt(_a, wind);
      const h = Math.hypot(wind.x, wind.z), a = wind.length();
      if (i === 0) { cwx = wind.x; cwz = wind.z; }
      qH = Math.max(qH, qd(h)); qT = Math.max(qT, qd(a)); vPeak = Math.max(vPeak, h);
    }
    if (vPeak < 22) return;
    const hl = Math.hypot(cwx, cwz) || 1;
    S.ux = rig.ux = -cwx / hl; S.uz = rig.uz = -cwz / hl; S.qT = qT; S.qH = qH;

    // tornado pressure deficit (Rankine), vented away once the envelope is breached
    let dp = 0;
    for (const t of tors) {
      const dx = p.x - t.group.position.x, dz = p.z - t.group.position.z, d = Math.hypot(dx, dz);
      const R = Math.max(t.coreRadius, 1), vm = (t.evolutionWindMS ?? t.class.windMS) * (t.lifecycleStrength ?? 1);
      dp += 0.4 * (d < R ? RHO * vm * vm * (1 - 0.5 * (d / R) ** 2) : 0.5 * RHO * vm * vm * (R / d) ** 2);
    }
    const openTot = rig.openW + rig.openO;
    S.dp = dp * (1 - clamp(openTot / 6, 0, 1));
    // internal pressure: dominant windward opening pressurises (extra uplift), dominant leeward opening vents
    const s = clamp(Math.max(rig.openW, rig.openO) / 4, 0, 1);
    S.cpi = rig.openW > rig.openO * 1.3 ? 0.18 + 0.37 * s : rig.openO > rig.openW * 1.3 ? -(0.18 + 0.37 * s) : 0.18;

    const roofF = rig.failed.roof / Math.max(rig.area.roof, 1e-3);
    const wallF = rig.failed.wall / Math.max(rig.area.wall, 1e-3);
    const ratio = qT * (0.65 + Math.max(S.cpi, 0)) / qd(SPEC.roof.v);
    if (ratio > 0.4) rig.fat = Math.min(0.4, rig.fat + dt * 0.02 * ratio * ratio);   // Miner-style fatigue

    for (const m of rig.meshes) {
      const cat = m.hp.cat;
      const mult = (1 - rig.fat) * (cat === 'wall' || cat === 'glass' || cat === 'door' ? 1 - 0.35 * roofF : cat === 'roof' ? 1 - 0.15 * wallF : 1);
      const capPa = m.capPa * mult, live = m.live;
      const ub = cat === 'roof' ? S.qT * 3.1 + S.dp * 0.5 : cat === 'chimney' ? S.qH * 1.3 : cat === 'deck' ? S.qT * 0.5 : S.qH * 2.0;
      if (!live.length || ub < m.minCap * capPa) continue;
      for (let i = live.length - 1; i >= 0; i--) {
        const c = live[i];
        if (c.failed) { live[i] = live[live.length - 1]; live.pop(); continue; }
        if (cellLoad(c, cat) > c.cap * capPa) { failCell(rig, m, c); live[i] = live[live.length - 1]; live.pop(); }
      }
    }

    // frame: lateral wind vs shear capacity, weakened by lost diaphragm / walls / fatigue
    const vF = rig.vFrame * (1 - 0.8 * rig.fat) * (1 - 0.3 * roofF) * (1 - 0.25 * wallF);
    if (vPeak > vF) startFall(rig, cwx, cwz, vPeak / vF);
  }

  // ================================================================= public
  function dispose(rig) {
    let i = houses.indexOf(rig); if (i >= 0) houses.splice(i, 1);
    i = impactTargets.indexOf(rig); if (i >= 0) impactTargets.splice(i, 1);
    i = falling.indexOf(rig); if (i >= 0) falling.splice(i, 1);
    for (const m of rig.meshes) { m.mat.dispose(); m.mesh.customDepthMaterial?.dispose(); m.mesh.geometry.dispose(); }
  }
  function adopt(list) {
    for (const rec of list) {
      if (rec.type !== 'building' || !rec.object?.userData?.isHouse || rec.farmRig) continue;
      const g = rec.object, d = g.userData.dimensions, seed = houses.length * 131 + 7 + Math.round(g.position.x * 0.37 + g.position.z * 0.91);
      const rig = {
        rec, g, dims: d, pos: g.position, H: d.height, seed,
        R: Math.max(g.userData.collisionHalfWidth || 8, g.userData.collisionHalfDepth || 8) * 1.1,
        hw: (g.userData.collisionHalfWidth || 8) * 0.8, hd: (g.userData.collisionHalfDepth || 8) * 0.8,
        vFrame: FRAME_V * (0.92 + 0.18 * hash1(seed)) * (d.width >= 16 ? 1 : 0.9),   // small village houses are built weaker
        fat: 0, collapsed: false, reg: false, meshes: [], pend: [], spin: null, fall: null, dyn: null,
        area: { roof: 0, wall: 0, glass: 0, door: 0, trim: 0, chimney: 0, deck: 0 },
        failed: { roof: 0, wall: 0, glass: 0, door: 0, trim: 0, chimney: 0, deck: 0 },
        openW: 0, openO: 0, ux: 1, uz: 0
      };
      rec.farmRig = rig;                   // makes the old staged-damage loop in updateStructures skip this house
      rec.onRemoved = () => dispose(rig);
      houses.push(rig); impactTargets.push(rig);
    }
  }
  function warm(n = 3) {                   // compile the patched shaders during the loading screen
    let k = 0;
    for (const r of houses) { if (k >= n) break; if (!r.reg) { register(r); k++; } }
    return k;
  }
  function update(dt) {
    regBudget = 1;
    acc += dt;
    if (acc >= 0.08) {
      const tors = getTornadoes();
      if (tors.length) for (const r of houses) tickHouse(r, acc, tors);
      acc = 0;
    }
    for (let i = falling.length - 1; i >= 0; i--) stepFall(falling[i], dt);
    for (const r of houses) {
      if (r.pend.length) flushPend(r, 40);
      for (const m of r.meshes)            // keep lit-window / lantern day-night emissive in sync with the shared source
        if (m.src.emissive && m.mat.emissiveIntensity !== m.src.emissiveIntensity) m.mat.emissiveIntensity = m.src.emissiveIntensity;
    }
  }
  return { adopt, warm, update, stats: () => ({ houses: houses.length, registered: houses.filter(h => h.reg).length, falling: falling.length }) };
}