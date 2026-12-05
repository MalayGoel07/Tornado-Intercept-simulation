import * as THREE from 'three';

export function createRoadKit(deps) {
  const { scene, labTex, createSurfaceTexture, createBatcher, addStreetLamp, streetLamps,
    terrainHeightAt, isOnOtherRoad, inWater, nearWater, onMaterial } = deps;
  const TILE = 12, PI = Math.PI;
  const materials = [];
  const track = (m, wet = true) => { if (wet) materials.push(m); if (onMaterial) onMaterial(m); return m; };
  const _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1);
  const M = (x, y, z, rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_e.set(rx, ry, rz)), _one);
  const mat = (color, metalness = 0.1, roughness = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const surfaceMat = (map, options) => {
    const material = new THREE.MeshStandardMaterial({ map, ...options });
    if (map?.userData?.surfaceNormalMap) {
      material.normalMap = map.userData.surfaceNormalMap;
      material.normalScale.set(0.22, 0.22);
      material.roughnessMap = map.userData.surfaceRoughnessMap;
    }
    return material;
  };
  function freezeStaticTransforms(root) {
    root.updateMatrixWorld(true);
    const freeze = object => {
      object.matrixAutoUpdate = false;
      object.matrixWorldAutoUpdate = false;
      for (const child of object.children) freeze(child);
    };
    freeze(root);
  }
  const ctex = (w, h, draw, repeat = false) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    return labTex(c, repeat);
  };

  function layout(width, kind) {
    const half = width / 2;
    if (kind === 'highway') {
      const lw = (half - 0.9) / 2;
      return { lanes: [-(0.35 + lw * 1.5), -(0.35 + lw * 0.5), 0.35 + lw * 0.5, 0.35 + lw * 1.5],
        yellowSolid: [-0.18, 0.18], yellowDash: [], whiteDash: [-(0.35 + lw), 0.35 + lw], whiteSolid: [-(half - 0.45), half - 0.45] };
    }
    if (kind === 'deck') return { lanes: [-half / 2, half / 2], yellowSolid: [-0.18, 0.18], yellowDash: [], whiteDash: [], whiteSolid: [-(half - 0.8), half - 0.8] };
    return { lanes: [-half / 2, half / 2], yellowSolid: [], yellowDash: [0], whiteDash: [], whiteSolid: [-(half - 0.4), half - 0.4] };
  }
  const texCache = new Map(), matCache = new Map();
  function roadTexture(width, kind) {
    const key = kind + ':' + width;
    if (texCache.has(key)) return texCache.get(key);
    const t = ctex(512, 512, (g, W, H) => {
      const ppm = W / width, py = H / TILE, X = m => W / 2 + m * ppm, L = layout(width, kind);
      g.fillStyle = '#34373b'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 9000; i++) { g.globalAlpha = Math.random() * 0.2; g.fillStyle = Math.random() < 0.5 ? '#17191c' : '#74777a'; g.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6); }
      g.globalAlpha = 1;
      g.fillStyle = 'rgba(0,0,0,0.17)';
      for (const c of L.lanes) for (const s of [-0.85, 0.85]) g.fillRect(X(c + s) - 0.35 * ppm, 0, 0.7 * ppm, H);
      g.fillStyle = 'rgba(60,50,40,0.16)';
      for (const c of L.lanes) g.fillRect(X(c) - 0.2 * ppm, 0, 0.4 * ppm, H);
      g.strokeStyle = 'rgba(8,8,8,0.55)'; g.lineWidth = 1.2;
      for (let i = 0; i < 10; i++) { let x = Math.random() * W, y = Math.random() * H; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += (Math.random() - 0.5) * 30; y += 10 + Math.random() * 26; g.lineTo(x, y); } g.stroke(); }
      for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(18,20,22,0.35)'; g.fillRect(Math.random() * W * 0.8, Math.random() * H * 0.8, 20 + Math.random() * 80, 14 + Math.random() * 50); }
      g.fillStyle = 'rgba(30,25,20,0.35)'; g.fillRect(0, 0, 0.18 * ppm, H); g.fillRect(W - 0.18 * ppm, 0, 0.18 * ppm, H);
      const line = (m, w, col, dash) => { g.fillStyle = col; g.fillRect(X(m) - w * ppm / 2, 0, w * ppm, dash ? 3 * py : H); };
      for (const m of L.yellowSolid) line(m, 0.12, '#d9b92e', false);
      for (const m of L.yellowDash) line(m, 0.14, '#d9b92e', true);
      for (const m of L.whiteDash) line(m, 0.14, '#e8e8e2', true);
      for (const m of L.whiteSolid) line(m, 0.16, '#e8e8e2', false);
      for (let i = 0; i < 2500; i++) { g.globalAlpha = Math.random() * 0.35; g.fillStyle = '#2a2c30'; g.fillRect(Math.random() * W, Math.random() * H, 1, 1 + Math.random() * 2); }
      g.globalAlpha = 1;
    }, true);
    texCache.set(key, t);
    return t;
  }
  function roadMaterial(width, kind = 'rural') {
    const key = kind + ':' + width;
    if (!matCache.has(key)) matCache.set(key, track(new THREE.MeshStandardMaterial({ map: roadTexture(width, kind), roughness: 0.93, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
    return matCache.get(key);
  }
  let shoulderMat = null;
  const shoulderMaterial = () => shoulderMat || (shoulderMat = track(surfaceMat(createSurfaceTexture('#6a6253', ['#4d483d', '#857c69', '#5b6a44'], 1, 1), { roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), false));
  const plainAsphalt = track(surfaceMat(createSurfaceTexture('#383c40', ['#22262a', '#4c5052', '#5b5c58'], 1, 1), { roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  const hazardMaterial = (() => {
    const t = ctex(128, 128, (g, w, h) => {
      g.fillStyle = '#e8b800'; g.fillRect(0, 0, w, h); g.fillStyle = '#141414';
      for (let i = -h; i < w + h; i += 32) { g.beginPath(); g.moveTo(i, h); g.lineTo(i + 16, h); g.lineTo(i + 16 + h, 0); g.lineTo(i + h, 0); g.closePath(); g.fill(); }
    }, true);
    t.repeat.set(6, 1);
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide });
  })();
  function signMaterial(l1, l2 = '', l3 = '', arrow = 0) {
    const t = ctex(1024, 384, (g, w, h) => {
      g.fillStyle = '#0a6a3b'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff'; g.lineWidth = 10; g.strokeRect(14, 14, w - 28, h - 28);
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const cx = arrow ? w * 0.40 : w / 2;
      g.font = 'bold 110px Arial, sans-serif'; g.fillText(l1, cx, h * 0.3);
      if (l2) { g.font = 'bold 76px Arial, sans-serif'; g.fillText(l2, cx, h * 0.6); }
      if (l3) { g.font = '58px Arial, sans-serif'; g.fillText(l3, cx, h * 0.85); }
      if (arrow) {
        g.save(); g.translate(w * 0.83, h * 0.55); g.rotate(arrow * PI / 5);
        g.beginPath(); g.moveTo(0, -95); g.lineTo(60, -10); g.lineTo(22, -10); g.lineTo(22, 95); g.lineTo(-22, 95); g.lineTo(-22, -10); g.lineTo(-60, -10); g.closePath(); g.fill(); g.restore();
      }
    });
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45, metalness: 0.1, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.2 });
  }

  function ribbonGeometry(pts, width, o = {}) {
    const n = pts.length, hw = width / 2, tileAlong = o.tileAlong || TILE, uMax = o.acrossTile ? width / o.acrossTile : 1;
    const pos = new Float32Array(n * 6), nor = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
    let dist = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const nx = -tz, nz = tx, p = pts[i], y = p.y || 0;
      if (i > 0) dist += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      const k = i * 6, j = i * 4, v = dist / tileAlong;
      pos[k] = p.x - nx * hw; pos[k + 1] = y; pos[k + 2] = p.z - nz * hw;
      pos[k + 3] = p.x + nx * hw; pos[k + 4] = y; pos[k + 5] = p.z + nz * hw;
      nor[k + 1] = 1; nor[k + 4] = 1;
      uv[j] = 0; uv[j + 1] = v; uv[j + 2] = uMax; uv[j + 3] = v;
      if (i < n - 1) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    return geo;
  }
  function remapPlaneUV(geo, length, width) {
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getY(i) / width + 0.5, (p.getX(i) + length / 2) / TILE);
    uv.needsUpdate = true;
  }

  function smoothPath(points, radius, closed) {
    const P = points.map(p => ({ x: p.x, z: p.z ?? p.y })), n = P.length, out = [], at = i => P[(i + n) % n];
    for (let i = 0; i < n; i++) {
      const p1 = P[i];
      if (!closed && (i === 0 || i === n - 1)) { out.push(p1); continue; }
      const p0 = at(i - 1), p2 = at(i + 1);
      let ax = p1.x - p0.x, az = p1.z - p0.z, bx = p2.x - p1.x, bz = p2.z - p1.z;
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la < 1e-3 || lb < 1e-3) { out.push(p1); continue; }
      ax /= la; az /= la; bx /= lb; bz /= lb;
      const turn = Math.acos(Math.max(-1, Math.min(1, ax * bx + az * bz)));
      if (turn < 0.03) { out.push(p1); continue; }
      const t = Math.min(radius * Math.tan(turn / 2), la * 0.45, lb * 0.45);
      const s = { x: p1.x - ax * t, z: p1.z - az * t }, e = { x: p1.x + bx * t, z: p1.z + bz * t };
      const steps = Math.max(4, Math.ceil(turn * 8));
      for (let k = 0; k <= steps; k++) { const u = k / steps, w = 1 - u; out.push({ x: w * w * s.x + 2 * w * u * p1.x + u * u * e.x, z: w * w * s.z + 2 * w * u * p1.z + u * u * e.z }); }
    }
    if (closed) out.push({ ...out[0] });
    return out;
  }
  function walk(path, step, fn) {
    let carry = step * 0.5;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      const tx = dx / len, tz = dz / len;
      let d = carry;
      while (d < len) { fn(a.x + tx * d, a.z + tz * d, tx, tz); d += step; }
      carry = d - len;
    }
  }

  const postQ = [], lampQ = [], railQ = [], pathGroups = [];
  function addPath(points, o = {}) {
    const { width = 8, kind = width >= 13 ? 'highway' : 'rural', radius = 40, closed = false, lift = 0, shoulder = 1.6, lamps = false, posts = true, rails = true } = o;
    const path = smoothPath(points, radius, closed);
    const g = new THREE.Group(); scene.add(g);
    const sh = new THREE.Mesh(ribbonGeometry(path.map(p => ({ x: p.x, y: 0.045 + lift, z: p.z })), width + shoulder * 2, { tileAlong: 6, acrossTile: 6 }), shoulderMaterial());
    sh.receiveShadow = true; g.add(sh);
    const rd = new THREE.Mesh(ribbonGeometry(path.map(p => ({ x: p.x, y: 0.07 + lift, z: p.z })), width), roadMaterial(width, kind));
    rd.receiveShadow = true; g.add(rd);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const point of path) {
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z); maxZ = Math.max(maxZ, point.z);
    }
    const lodCenterX = (minX + maxX) / 2, lodCenterZ = (minZ + maxZ) / 2;
    g.userData.lodCenterX = lodCenterX;
    g.userData.lodCenterZ = lodCenterZ;
    let lodRadius = 0;
    for (const point of path) lodRadius = Math.max(lodRadius, Math.hypot(point.x - lodCenterX, point.z - lodCenterZ));
    g.userData.lodRadius = lodRadius + (width + shoulder * 2) / 2;
    g.userData.lodDetails = [sh];
    pathGroups.push(g);
    if (posts) walk(path, 40, (x, z, tx, tz) => postQ.push({ x, z, tx, tz, hw: width / 2, shoulder }));
    if (lamps) { let s = 1; walk(path, 56, (x, z, tx, tz) => { lampQ.push({ x, z, tx, tz, hw: width / 2, shoulder, side: s }); s = -s; }); }
    if (rails) walk(path, 4, (x, z, tx, tz) => { if (nearWater(x, z) && nearWater(x + tx * 4, z + tz * 4)) railQ.push({ x, z, tx, tz, hw: width / 2, shoulder }); });
    freezeStaticTransforms(g);
    return g;
  }

  function addSign(x, z, yaw, l1, l2 = '', l3 = '') {
    if (inWater(x, z)) return;
    const g = new THREE.Group(); g.position.set(x, terrainHeightAt(x, z), z); g.rotation.y = yaw;
    const galv = mat(0xb2b9be, 0.85, 0.32), front = signMaterial(l1, l2, l3);
    const board = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.7, 0.08), [galv, galv, galv, galv, front, galv]);
    board.position.y = 3.6; g.add(board);
    for (const sx of [-1.6, 1.6]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 4.4, 8), galv); p.position.set(sx, 2.2, -0.08); g.add(p); }
    g.traverse(o => { o.castShadow = true; });
    scene.add(g);
    freezeStaticTransforms(g);
  }

  function finalize() {
    const g = new THREE.Group(); scene.add(g);
    const B = createBatcher(g, true);
    const free = (x, z) => !isOnOtherRoad(x, z) && !inWater(x, z);
    const white = mat(0xf0f0ea, 0.1, 0.6), amber = mat(0xffb000, 0.2, 0.4, { emissive: 0xff8a00, emissiveIntensity: 0.5 });
    const galv = mat(0xb2b9be, 0.85, 0.32);
    const postGeo = new THREE.BoxGeometry(0.1, 1.0, 0.04), reflGeo = new THREE.BoxGeometry(0.08, 0.14, 0.05);
    const beamA = new THREE.BoxGeometry(4.05, 0.3, 0.05), beamB = new THREE.BoxGeometry(4.05, 0.1, 0.07), railPost = new THREE.BoxGeometry(0.1, 0.85, 0.1);
    for (const p of postQ) for (const s of [-1, 1]) {
      const off = p.hw + p.shoulder * 0.6, x = p.x + (-p.tz) * s * off, z = p.z + p.tx * s * off;
      if (!free(x, z)) continue;
      const y = terrainHeightAt(x, z), yaw = Math.atan2(p.tx, p.tz);
      B.add(postGeo, white, M(x, y + 0.5, z, 0, yaw, 0));
      B.add(reflGeo, s > 0 ? white : amber, M(x + p.tx * 0.03, y + 0.82, z + p.tz * 0.03, 0, yaw, 0));
    }
    for (const r of railQ) for (const s of [-1, 1]) {
      const off = r.hw + r.shoulder * 0.8, ax = r.x + (-r.tz) * s * off, az = r.z + r.tx * s * off, bx = ax + r.tx * 4, bz = az + r.tz * 4;
      if (!free(ax, az) || !free(bx, bz)) continue;
      const gy = terrainHeightAt(ax, az), yaw = Math.atan2(-r.tz, r.tx), mx = (ax + bx) / 2, mz = (az + bz) / 2;
      B.add(beamA, galv, M(mx, gy + 0.62, mz, 0, yaw, 0));
      B.add(beamB, galv, M(mx, gy + 0.78, mz, 0, yaw, 0));
      B.add(railPost, galv, M(ax, gy + 0.42, az));
    }
    B.flush();
    freezeStaticTransforms(g);
    const host = new THREE.Group(); scene.add(host);
    for (const l of lampQ) {
      const off = l.hw + l.shoulder + 0.9, nx = -l.tz * l.side, nz = l.tx * l.side, x = l.x + nx * off, z = l.z + nz * off;
      if (!free(x, z)) continue;
      addStreetLamp(host, new THREE.Vector3(x, terrainHeightAt(x, z), z), 1, true);
      streetLamps[streetLamps.length - 1].rotation.y = Math.atan2(nx, nz);
    }
    freezeStaticTransforms(host);
    postQ.length = lampQ.length = railQ.length = 0;
  }

  return { addPath, addSign, finalize, roadMaterial, ribbonGeometry, remapPlaneUV, signMaterial, hazardMaterial, plainAsphalt, materials, pathGroups, track };
}
