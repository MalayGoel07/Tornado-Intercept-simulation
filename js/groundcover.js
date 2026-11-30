import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { getVehicleSupport } from './vehicleCollision.js';

const PI = Math.PI, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const h3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function vn3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf), l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), l(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v),
           l(l(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), l(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v), w);
}
function mulberry(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function makeNoise(seed) {
  const h = (ix, iz) => { let n = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed | 0, 1442695041); n = Math.imul(n ^ (n >>> 13), 1274126177); n ^= n >>> 16; return (n >>> 0) / 4294967296; };
  return (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = h(ix, iz), b = h(ix + 1, iz), c = h(ix, iz + 1), d = h(ix + 1, iz + 1);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
}

// ------------------------------------------------------------------ geometry kit
const _c = new THREE.Color();
const mix = (a, b, t) => _c.set(a).lerp(new THREE.Color(b), clamp(t, 0, 1));
function fin(g) {
  if (g.index) g = g.toNonIndexed();
  for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(n)) g.deleteAttribute(n);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
function paint(g, fn) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const col = fn(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const solid = (g, col, jit = 0.12) => paint(g, (x, y, z) => _c.set(col).multiplyScalar(1 - jit + 2 * jit * h3(x * 9, y * 9, z * 9)));
function put(g, x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  return g;
}
function blade(h, w, bend, yaw, x, z, c0, c1) {
  const pos = [], rows = [[0, w], [0.5, w * 0.7], [1, 0.015]];
  for (const [t, hw] of rows) for (const s of [-1, 1]) pos.push(s * hw, t * h, t * t * bend);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]);
  g.computeVertexNormals(); g.rotateY(yaw); g.translate(x, 0, z);
  return paint(fin(g), (px, py) => mix(c0, c1, py / h).multiplyScalar(0.9 + 0.2 * h3(px * 20, py * 9, z)));
}
function blob(r, sy, seed, cD, cL, amp = 0.3) {
  let g = new THREE.IcosahedronGeometry(1, 1);
  g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, 1e-4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = (vn3(x * 1.6 + seed, y * 1.6, z * 1.6 + seed) * 2 - 1) * 0.7 + (vn3(x * 3.7, y * 3.7 + seed, z * 3.7) * 2 - 1) * 0.3;
    const k = r * (1 + amp * n); p.setXYZ(i, x * k, y * k * sy, z * k);
  }
  g.computeVertexNormals();
  return paint(fin(g), (x, y, z) => mix(cD, cL, sstep(y / (r * sy), -1, 0.9) * 0.85 + 0.1).multiplyScalar(0.88 + 0.24 * h3(x * 5, y * 5, z * 5)));
}
function rockGeo(r, seed, flat, cA, cB, detail = 1, moss = 0) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, 1e-4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = (vn3(x * 1.3 + seed, y * 1.3, z * 1.3 + seed) * 2 - 1) * 0.55 + (vn3(x * 3.1 + seed, y * 3.1, z * 3.1) * 2 - 1) * 0.25;
    const k = r * (1 + 0.38 * n);
    p.setXYZ(i, x * k * 1.1, Math.max(y * k * flat, -r * flat * 0.45), z * k * 0.9);
  }
  g.translate(0, r * flat * 0.45, 0);
  g.computeVertexNormals();
  return paint(fin(g), (x, y, z) => {
    mix(cA, cB, h3(x * 4, y * 4, z * 4));
    if (moss) _c.lerp(new THREE.Color('#4f6a35'), moss * sstep(y / (r * flat), 0.3, 0.9) * h3(x * 3, 1, z * 3));
    return _c.multiplyScalar(0.8 + 0.4 * sstep(y / (r * flat), 0, 1));
  });
}

const weedA = () => { const r = mulberry(11), P = []; for (let i = 0; i < 8; i++) P.push(blade(0.35 + r() * 0.35, 0.035, 0.1 + r() * 0.25, r() * PI * 2, (r() - 0.5) * 0.14, (r() - 0.5) * 0.14, '#3d5a2a', '#9ab45a')); return mergeGeometries(P, false); };
const weedB = () => { const r = mulberry(23), P = []; for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2 + r() * 0.4; P.push(blade(0.5, 0.1, 0.38, a, Math.cos(a) * 0.03, Math.sin(a) * 0.03, '#35502a', '#6f9a3c')); } return mergeGeometries(P, false); };
const weedC = () => { const r = mulberry(37), P = []; for (let i = 0; i < 7; i++) { const h = 0.7 + r() * 0.4, a = r() * PI * 2, x = (r() - 0.5) * 0.12, z = (r() - 0.5) * 0.12; P.push(blade(h, 0.03, 0.2 + r() * 0.2, a, x, z, '#7d7a42', '#cdbb7a')); P.push(solid(fin(put(new THREE.SphereGeometry(0.03, 5, 4), x, h * 0.98, z + 0.04, 0, 0, 0, 1, 2.6, 1)), '#b9a05a')); } return mergeGeometries(P, false); };
function flowerGeo(petal, center, seed) {
  const r = mulberry(seed), P = [], H = 0.4 + r() * 0.15;
  P.push(paint(fin(put(new THREE.CylinderGeometry(0.01, 0.016, H, 5), 0, H / 2, 0)), (x, y) => mix('#3f6a2a', '#6a9a3a', y / H)));
  P.push(blade(0.2, 0.05, 0.1, r() * PI, 0, 0, '#3f6a2a', '#6a9a3a'), blade(0.16, 0.045, 0.1, r() * PI + 2, 0, 0, '#3f6a2a', '#6a9a3a'));
  P.push(solid(fin(put(new THREE.SphereGeometry(0.034, 6, 5), 0, H, 0)), center, 0.08));
  for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; P.push(solid(fin(put(new THREE.SphereGeometry(0.05, 6, 4), Math.cos(a) * 0.065, H - 0.01, Math.sin(a) * 0.065, -a, 0, 0.35, 1, 0.3, 0.55)), petal, 0.1)); }
  return mergeGeometries(P, false);
}
const bushLeafy = (seed, berries) => () => {
  const B = [[0, 0.45, 0, 0.55], [0.4, 0.35, 0.2, 0.4], [-0.35, 0.35, 0.25, 0.42], [0.05, 0.72, -0.1, 0.36], [0.1, 0.32, -0.45, 0.38]], P = [], r = mulberry(seed);
  B.forEach(([x, y, z, rad], i) => {
    P.push(put(blob(rad, 0.8, seed + i, '#1f3d1c', '#5f8f35'), x, y, z));
    if (berries) for (let k = 0; k < 5; k++) { const a = r() * PI * 2, e = r() * 1.1; P.push(solid(fin(put(new THREE.SphereGeometry(0.035, 5, 4), x + Math.cos(a) * Math.cos(e) * rad * 0.95, y + Math.sin(e) * rad * 0.8, z + Math.sin(a) * Math.cos(e) * rad * 0.95)), '#b2182b', 0.1)); }
  });
  return mergeGeometries(P, false);
};
const bushDry = () => {
  const r = mulberry(91), P = [];
  for (let i = 0; i < 16; i++) {
    const a = r() * PI * 2, tilt = 0.35 + r() * 0.7, L = 0.7 + r() * 0.5;
    const g = new THREE.CylinderGeometry(0.012, 0.03, L, 5); g.translate(0, L / 2, 0);
    P.push(solid(fin(put(g, 0, 0, 0, a, 0, tilt)), '#6a5638', 0.15));
    if (r() < 0.55) P.push(put(blob(0.16, 0.7, i, '#5a5a2a', '#9a9a4a'), Math.sin(tilt) * L * Math.cos(a) * 0.9, Math.cos(tilt) * L * 0.9, -Math.sin(tilt) * L * Math.sin(a) * 0.9));
  }
  return mergeGeometries(P, false);
};
const pebbles = () => { const r = mulberry(5), P = []; for (let i = 0; i < 7; i++) P.push(put(rockGeo(0.07 + r() * 0.08, i * 3, 0.6, '#6f6a60', '#9a948a', 0), (r() - 0.5) * 0.7, 0, (r() - 0.5) * 0.7, r() * 6)); return mergeGeometries(P, false); };
const rockSmall = () => mergeGeometries([rockGeo(0.45, 3, 0.7, '#6a665e', '#a09a8e', 1, 0.5), put(rockGeo(0.2, 9, 0.7, '#6a665e', '#a09a8e', 1), 0.5, 0, 0.2, 1)], false);
const boulder = () => mergeGeometries([rockGeo(1.3, 7, 0.78, '#5f5b54', '#8d877c', 2, 0.6), put(rockGeo(0.7, 4, 0.7, '#5f5b54', '#8d877c', 1), 1.2, 0, 0.5, 2), put(rockGeo(0.5, 6, 0.7, '#5f5b54', '#8d877c', 1), -0.9, 0, -0.9, 4)], false);

// ------------------------------------------------------------------ variants
const FL = [['#e03a4a', '#f5d04a'], ['#f2d13a', '#8a5a1a'], ['#f4f1ea', '#e8b830'], ['#9a62d8', '#f5e06a'], ['#f08a3c', '#5a3a1a']];
const VARS = [
  { kind: 'weed', build: weedA, h: 0.7, range: 85, fade: [50, 85], dens: 70, sc: [0.8, 1.5], spread: 7, recover: 40, crush: 1, sway: 0.1 },
  { kind: 'weed', build: weedB, h: 0.5, range: 85, fade: [50, 85], dens: 40, sc: [0.8, 1.6], spread: 7, recover: 40, crush: 1, sway: 0.08 },
  { kind: 'weed', build: weedC, h: 1.1, range: 100, fade: [60, 100], dens: 35, sc: [0.8, 1.4], spread: 8, recover: 60, crush: 1, sway: 0.12 },
  ...FL.map(([p, c], i) => ({ kind: 'flower', build: () => flowerGeo(p, c, 100 + i), h: 0.55, range: 105, fade: [65, 105], dens: 3.8, sc: [0.8, 1.4], spread: 6, recover: 120, crush: 1, sway: 0.14 })),
  { kind: 'bush', build: bushLeafy(3, false), h: 1.1, range: 170, fade: [110, 170], dens: 8, sc: [0.7, 1.6], recover: 60, crush: 0.6, sway: 0.03, shadow: true },
  { kind: 'bush', build: bushLeafy(8, true), h: 1.1, range: 170, fade: [110, 170], dens: 4, sc: [0.7, 1.4], recover: 60, crush: 0.6, sway: 0.03, shadow: true },
  { kind: 'bush', build: bushDry, h: 1.2, range: 150, fade: [95, 150], dens: 5, sc: [0.7, 1.5], recover: 80, crush: 0.7, sway: 0.04, shadow: true },
  { kind: 'pebble', build: pebbles, h: 0.2, range: 70, fade: [45, 70], dens: 25.8, sc: [0.8, 1.6], spread: 6, rock: true },
  { kind: 'rock', build: rockSmall, h: 0.5, range: 160, fade: [100, 160], dens: 7.1, sc: [0.6, 1.5], rock: true, shadow: true },
  { kind: 'boulder', build: boulder, h: 2, range: 230, fade: [150, 230], dens: 1.06, sc: [0.8, 1.8], rock: true, shadow: true }
];

// ------------------------------------------------------------------ sway / vehicle-push / tornado shader (plants only)
const SW_PARS = `uniform float uTime,uH,uSway;uniform vec4 uTornA[3];uniform float uTornS[3];uniform vec3 uVeh;`;
const SW_BODY = `#include <begin_vertex>
#ifdef USE_INSTANCING
{ mat3 im=mat3(instanceMatrix);
  if(dot(im[0],im[0])>1e-8&&dot(im[1],im[1])>1e-8&&dot(im[2],im[2])>1e-8){
    vec3 ip=instanceMatrix[3].xyz; float hh=clamp(position.y/uH,0.,1.); hh*=hh;
    float ph=ip.x*.37+ip.z*.23;
    vec2 t=vec2(sin(uTime*1.6+ph)+.5*sin(uTime*3.1+ph*2.),cos(uTime*1.3+ph*1.4)+.4*sin(uTime*2.7+ph))*uSway;
    vec2 d=ip.xz-uVeh.xy; float dl=length(d); t+=d/max(dl,.05)*(1.-smoothstep(1.5,5.,dl))*uVeh.z*.45;
    for(int i=0;i<3;i++){vec4 A=uTornA[i]; if(A.w>.001){vec2 e=A.xy-ip.xz;float el=length(e); if(el<A.z&&el>.01){float q=pow(1.-el/A.z,1.6)*A.w; vec2 en=e/el; t+=(en+vec2(-en.y,en.x)*uTornS[i]*.3)*min(.6,.5*q);}}}
    vec3 wo=vec3(t.x,0.,t.y)*hh*uH*length(im[0]);
    transformed+=inverse(im)*wo;
  }}
#endif`;

// ================================================================== createGroundCover
export function createGroundCover(deps) {
  const { scene, terrainHeightAt, isClear = () => true, getObstacles = () => [], getVehicle, getTornadoes = () => [],
    resolveCircle = () => {}, onStumble = () => {}, onCrush = () => {}, lawnZones = [], worldBounds, seed = 1,
    getDistanceScale = () => 1, isMobile = false, getQuality = () => 'high' } = deps;
  const CH = 48;
  const group = new THREE.Group(); scene.add(group);
  const U = { uTime: { value: 0 }, uVeh: { value: new THREE.Vector3(0, 0, 0) },
    uTornA: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uTornS: { value: [0, 0, 0] } };
  const nF = makeNoise(seed + 1), nW = makeNoise(seed + 2), nB = makeNoise(seed + 3), nR = makeNoise(seed + 4);

  // meshes
  const maxRange = Math.max(...VARS.map(v => v.range));
  VARS.forEach((v, i) => {
    v.i = i;
    if (isMobile && (v.kind === 'weed' || v.kind === 'flower' || v.kind === 'pebble')) {
      v.disabled = true; v.cap = 0; v.mesh = { count: 0, instanceMatrix: { needsUpdate: false } }; return;
    }
    const geo = v.build();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
    if (!v.rock) {
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, { uTime: U.uTime, uVeh: U.uVeh, uTornA: U.uTornA, uTornS: U.uTornS, uH: { value: v.h }, uSway: { value: v.sway } });
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + SW_PARS).replace('#include <begin_vertex>', SW_BODY);
      };
      mat.customProgramCacheKey = () => 'gcSway1';
    }
    v.cap = Math.ceil(v.dens * Math.PI * Math.pow(v.range * 1.6 / CH + 1, 2));
    v.mesh = new THREE.InstancedMesh(geo, mat, v.cap);
    v.mesh.count = 0; v.mesh.frustumCulled = false;
    v.mesh.castShadow = !!v.shadow; v.mesh.receiveShadow = !!v.rock;
    v.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    v.dirty = true;
    for (let k = 0; k < v.cap; k++) v.mesh.setColorAt(k, new THREE.Color(1, 1, 1));
    group.add(v.mesh);
  });

  // obstacle hash (buildings, farms...) built lazily
  let obst = null; const OC = 64;
  function buildObstacles() {
    obst = new Map();
    for (const o of getObstacles()) {
      const i0 = Math.floor((o.x - o.r) / OC), i1 = Math.floor((o.x + o.r) / OC), j0 = Math.floor((o.z - o.r) / OC), j1 = Math.floor((o.z + o.r) / OC);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = i * 100003 + j; (obst.get(k) || obst.set(k, []).get(k)).push(o); }
    }
  }
  const blocked = (x, z, m) => {
    const a = obst.get(Math.floor(x / OC) * 100003 + Math.floor(z / OC));
    if (a) for (const o of a) if (Math.hypot(x - o.x, z - o.z) < o.r + m) return true;
    return false;
  };
  const inLawn = (x, z) => lawnZones.some(l => Math.hypot(x - l.x, z - l.z) < l.inner);

  function gate(v, x, z) {
    const lawn = inLawn(x, z);
    switch (v.kind) {
      case 'flower': return sstep(nF(x / 220, z / 220), 0.52, 0.78);
      case 'weed': return (0.2 + 0.8 * sstep(nW(x / 120, z / 120), 0.35, 0.7)) * (lawn ? 0.25 : 1);
      case 'bush': return (0.12 + 0.88 * sstep(nB(x / 260, z / 260), 0.5, 0.75)) * (lawn ? 0.3 : 1);
      case 'boulder': return lawn ? 0 : sstep(nR(x / 180, z / 180), 0.62, 0.85);
      default: return lawn ? 0 : 0.25 + 0.75 * sstep(nR(x / 180, z / 180), 0.55, 0.8);
    }
  }

  // ---------------------------------------------------------------- chunks
  const chunks = new Map(), key = (i, j) => i * 100003 + j;
  const hashSeed = (i, j, v) => (seed ^ Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(v, 83492791)) >>> 0;
  const uprootTrail = [];
  function genChunk(ci, cj) {
    if (!obst) buildObstacles();
    const x0 = ci * CH, z0 = cj * CH, x1 = x0 + CH, z1 = z0 + CH;
    const chunkStamps = [];
    for (let i = uprootTrail.length - 1; i >= 0; i--) {
      const s = uprootTrail[i];
      if (s.until <= T) { uprootTrail.splice(i, 1); continue; }
      if (s.x + s.r >= x0 && s.x - s.r <= x1 && s.z + s.r >= z0 && s.z - s.r <= z1) chunkStamps.push(s);
    }
    const recs = VARS.map(() => []);
    VARS.forEach((v, vi) => {
      if (v.disabled) return;
      if (!isKindEnabledByQuality(v.kind)) return;
      const rnd = mulberry(hashSeed(ci, cj, vi)), cluster = !!v.spread, ctr = [];
      if (cluster) for (let k = 0; k < 4; k++) ctr.push([(ci + rnd()) * CH, (cj + rnd()) * CH]);
      const n = Math.floor(v.dens) + (rnd() < v.dens % 1 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        let x, z;
        if (cluster) { const c = ctr[i & 3], a = rnd() * PI * 2, r = Math.sqrt(rnd()) * v.spread; x = c[0] + Math.cos(a) * r; z = c[1] + Math.sin(a) * r; }
        else { x = (ci + rnd()) * CH; z = (cj + rnd()) * CH; }
        const roll = rnd(), s = v.sc[0] + rnd() * (v.sc[1] - v.sc[0]), yaw = rnd() * PI * 2, lum = 0.85 + rnd() * 0.3, tx = (rnd() - 0.5) * 0.3, tz = (rnd() - 0.5) * 0.3;
        if (roll > gate(v, x, z)) continue;
        if (x < worldBounds.minX + 60 || x > worldBounds.maxX - 60 || z < worldBounds.minZ + 60 || z > worldBounds.maxZ - 60) continue;
        const y = terrainHeightAt(x, z);
        if (y < -0.15) continue;
        const m = v.kind === 'boulder' ? 5 : v.kind === 'bush' ? 3 : v.kind === 'rock' ? 2.5 : 1;
        if (!isClear(x, z, m) || blocked(x, z, m)) continue;
        let uprootTimer = 0;
        if (!v.rock && chunkStamps.length) {
          for (const st of chunkStamps) {
            const dx = x - st.x, dz = z - st.z;
            if (dx * dx + dz * dz <= st.r2) uprootTimer = Math.max(uprootTimer, st.until - T);
          }
        }
        const rec = { v, x, y: y - (v.rock ? 0.08 * s : 0), z, yaw, s, lum, tx, tz, crush: 0, uprootTimer, dx: 0, dz: 1, cd: 0, hot: 0, slot: -1, dead: false };
        rec.r = v.kind === 'boulder' ? s * 1.3 * 0.85 : v.kind === 'rock' ? s * 0.5 : v.kind === 'bush' ? s * 0.55 : 0.1 * s;
        if (uprootTimer > 0) crushed.add(rec);
        recs[vi].push(rec);
      }
    });
    return { ci, cj, recs };
  }

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(),
    _up = new THREE.Vector3(0, 1, 0), _ax = new THREE.Vector3(), _e = new THREE.Euler(), _col = new THREE.Color();
  function matrixFor(r) {
    _q.setFromAxisAngle(_up, r.yaw);
    if (r.v.rock) { _q2.setFromEuler(_e.set(r.tx, 0, r.tz)); _q.multiply(_q2); _s.setScalar(r.s); }
    else if (r.uprootTimer > 0) { _s.setScalar(0); }
    else if (r.crush > 0) {
      _ax.set(r.dz, 0, -r.dx);
      _q2.setFromAxisAngle(_ax, r.crush * 1.35); _q2.multiply(_q);
      _q.copy(_q2);
      _s.set(r.s * (1 + 0.25 * r.crush), r.s * (1 - 0.45 * r.crush), r.s * (1 + 0.25 * r.crush));
    } else _s.setScalar(r.s);
    return _m.compose(_p.set(r.x, r.y, r.z), _q, _s);
  }

  // ---------------------------------------------------------------- stream + rebuild
  let lastCX = 1e9, lastCZ = 1e9, needRebuild = true, streamTimer = 99;
  let populated = false, burstTicks = 0;
  function ensure(cx, cz, scale, budget) {
    const R = maxRange * scale + CH, i0 = Math.floor((cx - R) / CH), i1 = Math.floor((cx + R) / CH), j0 = Math.floor((cz - R) / CH), j1 = Math.floor((cz + R) / CH);
    const missing = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot((i + 0.5) * CH - cx, (j + 0.5) * CH - cz);
      if (d > R || chunks.has(key(i, j))) continue;
      missing.push([d, i, j]);
    }
    missing.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < Math.min(budget, missing.length); k++) { chunks.set(key(missing[k][1], missing[k][2]), genChunk(missing[k][1], missing[k][2])); needRebuild = true; }
    for (const [k, c] of chunks) if (Math.hypot((c.ci + 0.5) * CH - cx, (c.cj + 0.5) * CH - cz) > R + CH * 2) {
      for (const list of c.recs) for (const r of list) { r.dead = true; r.slot = -1; }
      chunks.delete(k); needRebuild = true;
    }
    if (needRebuild) for (const v of VARS) v.dirty = true;
  }
  function regenerateAll() {
    for (const c of chunks.values()) for (const list of c.recs) for (const r of list) { r.dead = true; r.slot = -1; }
    chunks.clear(); crushed.clear();
    burstTicks = 25;
    needRebuild = true;
    for (const v of VARS) v.dirty = true;
  }
  let currentQuality = getQuality();
  let mirrorPass = false;
  let vegOn = true, rocksOn = true;                     // player toggles: vegetation / debris-type rocks
  function isKindEnabledByQuality(kind) {
    if (kind === 'pebble' || kind === 'rock' || kind === 'boulder') return rocksOn;
    if (!vegOn) return false;
    if (currentQuality === 'low') return false;
    if (currentQuality === 'mid') return kind === 'bush' || kind === 'flower';
    return true;
  }
  function setQuality(q) {
    const prev = currentQuality;
    currentQuality = q || 'high';
    for (const v of VARS) {
      if (v.disabled) continue;
      v.mesh.visible = isKindEnabledByQuality(v.kind);
    }
    if (populated && prev !== currentQuality) regenerateAll();
    needRebuild = true;
  }
  setQuality(currentQuality);
  function setToggles(vegetation, rocks) {
    if (vegOn === !!vegetation && rocksOn === !!rocks) return;
    vegOn = !!vegetation; rocksOn = !!rocks;
    for (const v of VARS) { if (!v.disabled) v.mesh.visible = isKindEnabledByQuality(v.kind); }
    if (populated) regenerateAll();
    needRebuild = true;
  }

  function rebuild(cx, cz, scale) {
    for (const v of VARS) {
      if (v.disabled || !isKindEnabledByQuality(v.kind)) { v.mesh.count = 0; continue; }
      if (!v.dirty) continue;                                    // skip unchanged variants
      let n = 0; const r2 = (v.range * scale) ** 2;
      const fade = v.fade; const f0 = fade ? fade[0] * scale : 0; const f1 = fade ? fade[1] * scale : v.range * scale;
      const f02 = f0 * f0, f12 = f1 * f1;
      for (const c of chunks.values()) {
        for (const r of c.recs[v.i]) {
          const dx = r.x - cx, dz = r.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 > r2 || n >= v.cap) { r.slot = -1; continue; }
          // ground cover LOD: deterministic fade cull in the fade zone
          if (fade && d2 > f02 && d2 <= f12) {
            const fadeT = (Math.sqrt(d2) - f0) / (f1 - f0);
            if (h3(r.x, r.z, v.i) < fadeT) { r.slot = -1; continue; }
          }
          v.mesh.setMatrixAt(n, matrixFor(r));
          v.mesh.setColorAt(n, _col.setRGB(r.lum * (0.96 + 0.08 * (r.s % 1)), r.lum, r.lum * 0.97));
          r.slot = n++;
        }
      }
      v.mesh.count = n;
      v.mesh.instanceMatrix.needsUpdate = true;
      if (v.mesh.instanceColor) v.mesh.instanceColor.needsUpdate = true;
      v.dirty = false;
    }
    lastCX = cx; lastCZ = cz; needRebuild = false;
  }

  // ---------------------------------------------------------------- vehicle interaction
  const crushed = new Set();
  let T = 0, frame = 0;
  function interact(dt) {
    const veh = getVehicle(), ext = veh.externalVelocity;
    if (veh.position.y > 3) return;                         // bypass / bridge
    const h = veh.heading, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    let hl = 2.4, hw = 1.1;
    if (veh.collisionBounds) {
      const sf = getVehicleSupport(veh, fx, fz), sb = getVehicleSupport(veh, -fx, -fz), sr = getVehicleSupport(veh, rx, rz), sl = getVehicleSupport(veh, -rx, -rz);
      if (sf + sb > 0.5 && sr + sl > 0.5) { hl = (sf + sb) / 2; hw = (sr + sl) / 2; }
    }
    const vx = fx * veh.velocity + ext.x, vz = fz * veh.velocity + ext.z, speed = Math.hypot(vx, vz);
    const dirX = speed > 0.01 ? vx / speed : fx, dirZ = speed > 0.01 ? vz / speed : fz;
    const reach = Math.max(hl, hw) + 3, px = veh.position.x, pz = veh.position.z;
    const ci = Math.floor(px / CH), cj = Math.floor(pz / CH);
    let bushDrag = 0;
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      const c = chunks.get(key(i, j)); if (!c) continue;
      for (const list of c.recs) for (const r of list) {
        if (!isKindEnabledByQuality(r.v.kind)) continue;
        const dx = r.x - px, dz = r.z - pz;
        if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
        const v = r.v, lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
        if (v.kind === 'boulder') { if (Math.hypot(dx, dz) < r.r + reach) resolveCircle(r.x, r.z, r.r); continue; }
        if (v.kind === 'pebble') continue;
        if (v.kind === 'rock') {
          const m = r.r * 0.6;
          if (Math.abs(lf) < hl + m && Math.abs(lr) < hw + m && T > r.cd && speed > 2.5) {
            const k = clamp(speed / 28, 0.15, 1) * clamp(r.s / 1.1, 0.6, 1.3);
            ext.y += 0.6 + 1.2 * Math.min(k, 1);
            veh.velocity *= 1 - 0.06 * Math.min(k, 1);
            r.cd = T + 0.8;
            onStumble(Math.min(k, 0.5), lr >= 0 ? 1 : -1, r);
          }
          continue;
        }
        if (r.uprootTimer > 0) continue;
        const m = 0.15 + (v.kind === 'bush' ? r.r : 0);
        if (Math.abs(lf) < hl + m && Math.abs(lr) < hw + m && speed > 0.8) {
          const prev = r.crush;
          r.crush = Math.max(r.crush, Math.min(v.crush, r.crush + dt * 8));
          r.dx = dirX; r.dz = dirZ; r.hot = frame;
          crushed.add(r);
          if (prev < 0.15 && r.crush >= 0.15) onCrush(v.kind, r.x, r.y, r.z, speed);
          if (v.kind === 'bush') bushDrag += 0.25 * (1 - r.crush / v.crush * 0.7);
        }
      }
    }
    if (bushDrag > 0) veh.velocity *= 1 - Math.min(0.5, bushDrag) * dt;
  }
  function recover(dt) {
    for (const r of crushed) {
      if (r.dead) { crushed.delete(r); continue; }
      if (r.uprootTimer > 0) {
        r.uprootTimer -= dt;
        if (r.uprootTimer <= 0) {
          r.uprootTimer = 0;
          r.crush = 0;
          crushed.delete(r);
          if (r.slot >= 0) { r.v.mesh.setMatrixAt(r.slot, matrixFor(r)); r.v.mesh.instanceMatrix.needsUpdate = true; }
        }
        continue;
      }
      if (r.hot !== frame) r.crush -= dt / r.v.recover * r.v.crush;
      if (r.crush <= 0.001) { r.crush = 0; crushed.delete(r); }
      if (r.slot >= 0) { r.v.mesh.setMatrixAt(r.slot, matrixFor(r)); r.v.mesh.instanceMatrix.needsUpdate = true; }
    }
  }

  // ---------------------------------------------------------------- tornado uprooting
  const lastStampPos = new WeakMap();
  const UPROOT_DURATION = 120;
  function tornadoUproot() {
    for (let i = uprootTrail.length - 1; i >= 0; i--) {
      if (uprootTrail[i].until <= T) uprootTrail.splice(i, 1);
    }
    const tornadoes = getTornadoes();
    if (!tornadoes.length) return;
    for (const t of tornadoes) {
      if ((t.lifecycleStrength ?? 1) < 0.05) continue;
      const tx = t.group.position.x, tz = t.group.position.z;
      const radius = (t.outerRadius || 45) * 0.95;
      const r2 = radius * radius;
      const prev = lastStampPos.get(t);
      if (!prev || Math.hypot(tx - prev.x, tz - prev.z) >= radius * 0.25 || T - prev.t >= 2) {
        uprootTrail.push({ x: tx, z: tz, r: radius, r2, until: T + UPROOT_DURATION });
        lastStampPos.set(t, { x: tx, z: tz, t: T });
      }
      const ci = Math.floor(tx / CH), cj = Math.floor(tz / CH);
      const cr = Math.ceil(radius / CH) + 1;
      for (let j = cj - cr; j <= cj + cr; j++) for (let i = ci - cr; i <= ci + cr; i++) {
        const c = chunks.get(key(i, j)); if (!c) continue;
        for (const list of c.recs) for (const r of list) {
          if (r.v.rock) continue;                            // rocks/boulders/pebbles stay
          const dx = r.x - tx, dz = r.z - tz;
          if (dx * dx + dz * dz > r2) continue;
          const wasUprooted = r.uprootTimer > 0;
          r.uprootTimer = UPROOT_DURATION;
          r.crush = 0;
          crushed.add(r);
          if (!wasUprooted && r.slot >= 0) { r.v.mesh.setMatrixAt(r.slot, matrixFor(r)); r.v.mesh.instanceMatrix.needsUpdate = true; }
        }
      }
    }
  }

  // ---------------------------------------------------------------- tornado uniforms
  const _cand = [];
  function tornadoUniforms(cx, cz) {
    _cand.length = 0;
    for (const t of getTornadoes()) { if ((t.lifecycleStrength ?? 1) < 0.02) continue; _cand.push({ t, d: Math.hypot(t.group.position.x - cx, t.group.position.z - cz) }); }
    _cand.sort((a, b) => a.d - b.d);
    for (let i = 0; i < 3; i++) {
      const A = U.uTornA.value[i], c = _cand[i];
      if (!c) { A.set(0, 0, 1, 0); U.uTornS.value[i] = 0; continue; }
      const t = c.t, size = t.evolutionSize ?? t.class?.size ?? 1;
      A.set(t.group.position.x, t.group.position.z, (t.outerRadius || 45) * 2.2, (t.lifecycleStrength ?? 1) * Math.min(1.5, 0.3 + size * 0.35));
      U.uTornS.value[i] = t.spinDirection || 1;
    }
  }

  function update(dt) {
    T += dt; frame++;
    const veh = getVehicle(), cx = veh.position.x, cz = veh.position.z, scale = getDistanceScale();
    U.uTime.value += dt;
    U.uVeh.value.set(cx, cz, clamp(0.3 + Math.abs(veh.velocity || 0) / 15, 0, 1));
    tornadoUniforms(cx, cz);
    if (mirrorPass) return;  // skip chunk streaming / rebuild / interaction during mirror pass
    streamTimer += dt;
    if (streamTimer > 0.12) { streamTimer = 0; ensure(cx, cz, scale, burstTicks-- > 0 ? 40 : 2); }
    if (needRebuild || Math.hypot(cx - lastCX, cz - lastCZ) > 10) rebuild(cx, cz, scale);
    interact(dt);
    recover(dt);
    tornadoUproot();
  }
  function setMirrorPass(on) {
    mirrorPass = !!on;
  }
  function populate() {
    const veh = getVehicle(), s = getDistanceScale();
    ensure(veh.position.x, veh.position.z, s, 9999);
    rebuild(veh.position.x, veh.position.z, s);
    populated = true;
  }
  return { group, update, populate, setQuality, setToggles, setMirrorPass, stats: () => ({ chunks: chunks.size, crushed: crushed.size, instances: VARS.reduce((n, v) => n + v.mesh.count, 0) }) };
}