import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { GRASS_NOISE_GLSL } from './terrain_slight.js';

const PI = Math.PI;
const sstep = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ procedural tree geometry
const h3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function vnoise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), l(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v),
    l(l(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), l(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v), w);
}
const COL = {
  trunkD: new THREE.Color('#33231a'), trunkL: new THREE.Color('#5a4230'),
  leafD: new THREE.Color('#1d3a1a'), leafM: new THREE.Color('#38662a'), leafL: new THREE.Color('#6c9a3a'),
  pineD: new THREE.Color('#12301d'), pineL: new THREE.Color('#2f5c33')
};
const _tc = new THREE.Color();
const mixCol = (a, b, t) => _tc.copy(a).lerp(b, Math.min(1, Math.max(0, t)));
function paint(g, fn) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const col = fn(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
}
function makeBlob(r, detail, amp, sy, seed) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = vnoise3(x * 1.6 + seed, y * 1.6 + seed * 0.7, z * 1.6) * 2 - 1;
    const n2 = vnoise3(x * 3.7 + seed, y * 3.7, z * 3.7 + seed) * 2 - 1;
    const k = r * (1 + amp * (n * 0.7 + n2 * 0.3));
    p.setXYZ(i, x * k, y * k * sy, z * k);
  }
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}
function makeBranch(a, b, r0, r1) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, 5, 1, true);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(a.x, a.y, a.z);
  paint(g, (x, y) => mixCol(COL.trunkD, COL.trunkL, 0.5));
  return g;
}
function buildPine(o) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.09 * o.w, 0.24 * o.w, 3.0, 7, 2);
  trunk.translate(0, 1.5, 0);
  paint(trunk, (x, y) => mixCol(COL.trunkD, COL.trunkL, y / 3));
  parts.push(trunk);
  o.tiers.forEach(([r, h, y0], k) => {
    const g = new THREE.ConeGeometry(r * o.w, h, 11, 3, true);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const fr = 1 - (y + h / 2) / h, ang = Math.atan2(z, x);
      const nz = vnoise3(Math.cos(ang) * 2 + o.seed + k * 3, y * 1.3, Math.sin(ang) * 2 + k) * 2 - 1;
      const rr = 1 + 0.18 * nz * fr;
      p.setXYZ(i, x * rr, y - fr * fr * 0.45, z * rr);
    }
    g.computeVertexNormals();
    paint(g, (x, y, z) => {
      const t = (y + h / 2) / h;
      return mixCol(COL.pineD, COL.pineL, 0.15 + 0.75 * t).multiplyScalar(0.85 + 0.3 * h3(x * 7, y * 7, z * 7));
    });
    g.rotateY(k * 0.7);
    g.translate(0, y0 + h / 2, 0);
    parts.push(g);
  });
  return mergeGeometries(parts, false);
}
// Leaf fringe: small leaf-shaped polygons (real silhouette, no alpha test, no texture) scattered over the canopy
// blobs so the crown reads as foliage instead of smooth lumps. ~4 verts / 2 tris per leaf, same material and
// vertex colours as the rest of the tree, so it costs almost nothing. Tune with LEAF_DENSITY (0 turns it off).
const LEAF_DENSITY = 0.25;
function leafFringe(blobs, seed, density = LEAF_DENSITY) {
  const pos = [], nor = [], col = [], idx = [], uv = [];
  const rng = (() => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const n = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), c = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  blobs.forEach(([x, y, z, r, sy]) => {
    const count = Math.round(r * r * 3.4 * density);
    for (let i = 0; i < count; i++) {
      n.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
      if (n.lengthSq() < 0.01) continue;
      n.normalize();
      if (n.y < -0.35) n.y = -n.y * 0.5 + 0.1;                         // keep leaves off the dark underside
      n.normalize();
      c.set(x + n.x * r * 1.04, y + n.y * r * sy * 1.04, z + n.z * r * 1.04);
      t1.set(-n.z, 0, n.x); if (t1.lengthSq() < 1e-4) t1.set(1, 0, 0); t1.normalize();
      t2.crossVectors(n, t1).normalize();
      const roll = rng() * PI * 2, cr = Math.cos(roll), sr = Math.sin(roll);
      a.copy(t1).multiplyScalar(cr).addScaledVector(t2, sr);            // long axis, lying along the canopy surface
      a.addScaledVector(n, 0.35); a.y -= 0.22; a.normalize();           // lifted off the surface, drooping a little
      b.crossVectors(n, a).normalize();
      const L = (0.62 + 0.5 * rng()) * (0.8 + 0.2 * r), W = L * (0.42 + 0.12 * rng());
      const base = pos.length / 3;
      pos.push(c.x - a.x * L * 0.5, c.y - a.y * L * 0.5, c.z - a.z * L * 0.5,
               c.x + b.x * W * 0.5, c.y + b.y * W * 0.5, c.z + b.z * W * 0.5,
               c.x + a.x * L * 0.5, c.y + a.y * L * 0.5, c.z + a.z * L * 0.5,
               c.x - b.x * W * 0.5, c.y - b.y * W * 0.5, c.z - b.z * W * 0.5);
      const hue = 0.85 + 0.3 * rng(), tip = sstep(n.y, -0.4, 0.9);
      const cc = mixCol(COL.leafM, COL.leafL, 0.25 + 0.6 * tip * rng()).multiplyScalar(hue);
      for (let k = 0; k < 4; k++) { nor.push(n.x, n.y, n.z); col.push(cc.r, cc.g, cc.b); uv.push(0, 0); }
      idx.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
// snapped trunk left behind by an uprooted tree: splintered top, root flare
function buildStump() {
  const parts = [];
  const g = new THREE.CylinderGeometry(0.15, 0.3, 1.4, 7, 3);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), top = y > 0.69, low = y + 0.7;
    const f = 1 + 0.5 * Math.max(0, 1 - low / 0.4);
    p.setXYZ(i, x * f, top ? y + (h3(Math.round(x * 20), 7, Math.round(z * 20)) - 0.3) * 0.5 : y, z * f);
  }
  g.translate(0, 0.7, 0); g.computeVertexNormals();
  paint(g, (x, y) => mixCol(COL.trunkD, COL.trunkL, y / 1.4 * 0.7 + 0.15));
  parts.push(g);
  for (let i = 0; i < 3; i++) {                                           // pale splinters at the break
    const sp = new THREE.ConeGeometry(0.035, 0.5 + 0.25 * i, 4, 1, true);
    sp.translate(0, (0.5 + 0.25 * i) / 2, 0); sp.rotateZ((i - 1) * 0.22); sp.rotateY(i * 2.1);
    sp.translate(Math.cos(i * 2.1) * 0.07, 1.3, Math.sin(i * 2.1) * 0.07);
    paint(sp, () => _tc.set('#b79f78'));
    parts.push(sp);
  }
  for (const gg of parts) { if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2)); }
  return mergeGeometries(parts, false);
}
function buildRound(o) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.12 * o.tw, 0.30 * o.tw, o.trunkH, 8, 3);
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i) + o.trunkH / 2, f = 1 + 0.55 * Math.max(0, 1 - y / 0.55);
    tp.setXYZ(i, tp.getX(i) * f, tp.getY(i), tp.getZ(i) * f);
  }
  trunk.translate(0, o.trunkH / 2, 0);
  paint(trunk, (x, y) => mixCol(COL.trunkD, COL.trunkL, y / o.trunkH));
  parts.push(trunk);
  o.blobs.forEach(([x, y, z, r, sy], i) => {
    const g = makeBlob(r, 1, 0.32, sy, o.seed + i * 3.1);
    const hue = 0.85 + 0.3 * h3(i * 3.7, o.seed, 1.3);
    paint(g, (px, py, pz) => {
      const ly = py / (r * sy), ao = sstep(ly, -1, 0.9);
      return mixCol(COL.leafD, COL.leafL, ao * 0.85 + 0.1).lerp(COL.leafM, 0.25).multiplyScalar(hue * (0.88 + 0.24 * h3(px * 5, py * 5, pz * 5)));
    });
    g.translate(x, y, z);
    parts.push(g);
    if (i > 0 && i < 4) parts.push(makeBranch(new THREE.Vector3(0, o.trunkH * 0.8, 0), new THREE.Vector3(x * 0.8, y - r * 0.5, z * 0.8), 0.09, 0.04));
  });
  if (LEAF_DENSITY > 0) parts.push(leafFringe(o.blobs, o.seed + 11));
  return mergeGeometries(parts, false);
}
function buildBush(seed) {
  const blobs = [[0, 0.5, 0, 0.8, 0.8], [0.6, 0.4, 0.3, 0.6, 0.8], [-0.5, 0.4, 0.4, 0.6, 0.8], [0.1, 0.4, -0.6, 0.6, 0.8], [0.3, 0.9, 0.1, 0.5, 0.8]];
  const parts = blobs.map(([x, y, z, r, sy], i) => {
    const g = makeBlob(r, 1, 0.3, sy, seed + i);
    paint(g, (px, py, pz) => mixCol(COL.leafD, COL.leafL, sstep(py / (r * sy), -1, 1) * 0.8 + 0.1).lerp(COL.leafM, 0.3).multiplyScalar(0.88 + 0.24 * h3(px * 5, py * 5, pz * 5)));
    g.translate(x, y, z);
    return g;
  });
  if (LEAF_DENSITY > 0) parts.push(leafFringe(blobs, seed + 5, LEAF_DENSITY * 0.7));
  return mergeGeometries(parts, false);
}

const VARIANTS = [
  { id: 'pineTall', kind: 'pine', h: 8.6, trunkR: 0.26, scale: [0.8, 1.5], build: () => buildPine({ w: 1, seed: 1, tiers: [[2.2, 2.6, 1.9], [1.85, 2.4, 3.2], [1.5, 2.2, 4.4], [1.1, 2.0, 5.5], [0.7, 1.8, 6.6]] }) },
  { id: 'pineBroad', kind: 'pine', h: 7.2, trunkR: 0.3, scale: [0.8, 1.4], build: () => buildPine({ w: 1.25, seed: 7, tiers: [[2.3, 2.4, 1.6], [1.9, 2.2, 2.8], [1.4, 2.0, 3.9], [0.9, 1.8, 4.9]] }) },
  { id: 'oak', kind: 'round', h: 7.6, trunkR: 0.3, scale: [0.8, 1.4], build: () => buildRound({ tw: 1, trunkH: 3.1, seed: 2, blobs: [[0, 5.1, 0, 2.1, 0.85], [1.4, 4.3, 0.4, 1.5, 0.85], [-1.3, 4.5, -0.5, 1.6, 0.85], [0.3, 4.2, -1.5, 1.4, 0.85], [-0.4, 4.4, 1.4, 1.5, 0.85], [0.2, 6.2, 0.1, 1.4, 0.85]] }) },
  { id: 'oakWide', kind: 'round', h: 6.6, trunkR: 0.34, scale: [0.8, 1.3], build: () => buildRound({ tw: 1.25, trunkH: 2.4, seed: 5, blobs: [[0, 4.2, 0, 2.2, 0.75], [2.0, 3.7, 0.5, 1.7, 0.75], [-1.9, 3.8, -0.6, 1.8, 0.75], [0.4, 3.7, -2.0, 1.6, 0.75], [-0.6, 3.8, 2.0, 1.7, 0.75], [1.2, 5.0, 1.0, 1.3, 0.75]] }) },
  { id: 'bush', kind: 'bush', h: 1.5, trunkR: 0, scale: [0.55, 1.2], bush: true, build: () => buildBush(3) }
];
VARIANTS.push({ id: 'stump', kind: 'stump', h: 1.5, trunkR: 0.28, scale: [0.8, 1.3], build: () => buildStump() });
const ROUND_IDS = [2, 3], PINE_IDS = [0, 1], BUSH_ID = 4, STUMP_ID = 5;

// ------------------------------------------------------------------ tree wind / tornado shader
const TREE_VERT_PARS = `
uniform float uTime;
uniform float uWindAmp;
uniform float uTreeH;
uniform vec4 uTornA[3];
uniform float uTornS[3];
varying vec3 vTLocal;
`;
const TREE_VERT_BODY = `
#include <begin_vertex>
vTLocal = position;
#ifdef USE_INSTANCING
{
  mat3 im = mat3(instanceMatrix);
  float s2 = dot(im[0], im[0]);
  if (s2 > 1e-8) {
    vec3 ip = instanceMatrix[3].xyz;
    float sc = sqrt(s2);
    float hh = clamp(position.y / uTreeH, 0.0, 1.0);
    hh *= hh;
    float ph = ip.x * 0.11 + ip.z * 0.07;
    vec2 tilt = vec2(
      (sin(uTime * 1.15 + ph) + 0.6 * sin(uTime * 2.7 + ph * 1.9)) * uWindAmp,
      (cos(uTime * 0.95 + ph * 1.3) + 0.5 * sin(uTime * 2.3 + ph)) * uWindAmp * 0.8);
    for (int i = 0; i < 3; i++) {
      vec4 A = uTornA[i];
      if (A.w > 0.001) {
        vec2 d = A.xy - ip.xz;
        float dl = length(d);
        if (dl < A.z && dl > 0.01) {
          float k = pow(1.0 - dl / A.z, 1.6) * A.w;
          float lean = min(0.6, 0.5 * k * (0.7 + 0.3 * sin(uTime * 7.0 + ph * 3.0)));
          vec2 dn = d / dl;
          tilt += (dn + vec2(-dn.y, dn.x) * uTornS[i] * 0.3) * lean;
        }
      }
    }
    vec3 wo = vec3(tilt.x, 0.0, tilt.y) * (uTreeH * sc * hh);
    transformed += (transpose(im) * wo) / s2;
  }
}
#endif
`;

// ------------------------------------------------------------------ grass shaders
const GRASS_VERT = `
attribute vec2 aOffset;
attribute vec4 aRandIn;
uniform float uTime;
uniform float uWindAmp;
uniform float uWet;
uniform vec3 uCam;
uniform vec3 uVeh;
uniform sampler2D uHeightTex;
uniform sampler2D uMaskTex;
uniform sampler2D uGroundMap;
uniform vec4 uHInfo;
uniform vec2 uHHalf;
uniform vec4 uMInfo;
uniform vec2 uMHalf;
uniform vec2 uFade;
uniform vec2 uFadeIn;
uniform vec4 uSize;
uniform vec3 uColRoot;
uniform vec3 uColTip;
uniform vec4 uLawn[5];
uniform vec4 uTornA[3];
uniform float uTornS[3];
uniform sampler2D uTrTex;
uniform vec4 uTrInfo;   // xy = track-window centre (world), z = 1/span
varying vec3 vCol;
varying vec2 vUv;
#include <fog_pars_vertex>
${GRASS_NOISE_GLSL}
void main() {
  vec4 aRand = fract(aRandIn + vec4(1.0, 1.7, 2.3, 3.1) * gHash21(modelMatrix[3].xz * 0.0137));
  vec4 mvPosition = vec4(0.0);
  vCol = vec3(0.0);
  vUv = vec2(0.0);
  vec4 wb = modelMatrix * vec4(aOffset.x, 0.0, aOffset.y, 1.0);

  vec2 qH = (wb.xz - uHInfo.xy) * uHInfo.zw + uHHalf;
  vec2 qM = (wb.xz - uMInfo.xy) * uMInfo.zw + uMHalf;
  vec4 hd = texture2D(uHeightTex, qH);
  float gy = hd.r;

  // 3D distance (camera height counts) so a high camera sees less blade grass
  vec3 dv = vec3(wb.x - uCam.x, (gy - uCam.y) * 0.6, wb.z - uCam.z);
  float dist = length(dv);
  float keep = (1.0 - smoothstep(uFade.x, uFade.y, dist)) * smoothstep(uFadeIn.x, uFadeIn.y, dist);
  if (aRand.x > keep) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  vec2 mk = texture2D(uMaskTex, qM).rg;
  float fd = mk.g * 40.0;

  float lawn = 1.0;
  for (int i = 0; i < 5; i++) lawn = min(lawn, smoothstep(uLawn[i].z, uLawn[i].w, distance(wb.xz, uLawn[i].xy)));

  float region = smoothstep(0.38, 0.62, gNoise(wb.xz * 0.0035 + 11.3) * 0.65 + gNoise(wb.xz * 0.011) * 0.35);
  float clump = smoothstep(0.2, 0.6, gNoise(wb.xz * 0.8 + 3.7) + 0.25 * region);
  region = mix(1.0, region, lawn);
  clump = mix(1.0, clump, lawn);
  float verge = smoothstep(2.0, 14.0, fd);
  float density = mk.r * mix(0.06, 1.0, region) * clump * mix(0.5, 1.0, verge);
  if (fract(aRand.x * 91.7 + 0.37) > density) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  float macro = gNoise(wb.xz * 0.006);
  float tall = gNoise(wb.xz * 0.02);
  float h = uSize.y * (0.55 + 0.9 * aRand.z) * (0.6 + 0.8 * tall)
          * mix(0.45, 1.0, verge) * mix(0.75, 1.15, region) * mix(0.3, 1.0, lawn);
  float w = uSize.x * (0.8 + 0.4 * aRand.w) * (1.0 + dist * uSize.z);

  float t = position.y;
  float yaw = aRand.y * 6.2831853;
  float cy = cos(yaw), sy = sin(yaw);
  vec3 loc = vec3(position.x * w, t * h, position.z * h);
  loc.z += t * t * h * uSize.w * (0.4 + 1.2 * aRand.w);
  vec3 off = vec3(loc.x * cy + loc.z * sy, loc.y, -loc.x * sy + loc.z * cy);

  vec2 wd = vec2(0.94, 0.34);
  float ph = dot(wb.xz, wd);
  float gust = 0.5 + 0.5 * sin(ph * 0.04 - uTime * 1.2);
  float flut = sin(uTime * (2.1 + aRand.w) + aRand.z * 17.0 + ph * 0.6);
  float amp = 0.10 + uWindAmp * 14.0;
  vec2 bend = wd * (gust * amp * 0.9 + flut * amp * 0.25) * h * t * t;

  for (int i = 0; i < 3; i++) {
    vec4 A = uTornA[i];
    if (A.w > 0.001) {
      vec2 d = A.xy - wb.xz;
      float dl = length(d);
      float k = (1.0 - smoothstep(0.0, A.z * 0.7, dl)) * min(A.w, 1.2);
      if (k > 0.0) {
        vec2 dn = d / max(dl, 0.01);
        vec2 tg = vec2(-dn.y, dn.x) * uTornS[i];
        bend += (dn * 0.7 + tg * 0.8) * k * h * 1.2 * t * t;
      }
    }
  }
  vec2 vd = wb.xz - uVeh.xy;
  float vl = length(vd);
  float vp = (1.0 - smoothstep(1.0, 4.2, vl)) * uVeh.z;
  bend += (vd / max(vl, 0.05)) * vp * h * 0.8 * t * t;
  float blob = (1.0 - smoothstep(0.6, 3.2, vl)) * uVeh.z;

  float bl = length(bend);
  bend *= 1.0 / (1.0 + bl / (off.y + 0.05));
  off.y *= 1.0 - 0.4 * clamp(length(bend) / (off.y + 0.05), 0.0, 1.0);
    // persistent wheel tracks: blades are laid over along the direction of travel
  vec4 trS = texture2D(uTrTex, wb.xz * uTrInfo.z);
  float trEdge = 1.0 - smoothstep(0.30, 0.46, max(abs(wb.x - uTrInfo.x), abs(wb.z - uTrInfo.y)) * uTrInfo.z);
  float trFlat = trS.r * trEdge;
  if (trFlat > 0.004) {
    vec2 fd = trS.gb * 2.0 - 1.0;
    fd /= max(length(fd), 0.001);
    float th = trFlat * (1.25 + 0.2 * aRand.z);
    float ly = off.y;
    bend += fd * ly * sin(th);
    off.y = ly * cos(th);
  }

  vec3 wp = vec3(wb.x + off.x + bend.x, gy + off.y, wb.z + off.z + bend.y);
  mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  // colour comes from the ground itself so blades blend in instead of reading as black specks
  vec3 gc = texture2D(uGroundMap, wb.xz / 28.0).rgb * hd.gba;
  float dry = smoothstep(0.55, 0.85, macro);
  vec3 hue = mix(uColRoot, uColTip, t) * hd.gba;
  vec3 c = mix(gc * 0.85, gc * 1.2 + vec3(0.015, 0.03, 0.0), t);
  c = mix(c, hue, 0.3);
  c = mix(c, c * vec3(1.2, 1.05, 0.75), dry * 0.6);
  c *= 0.85 + 0.3 * aRand.w;
  c *= mix(0.78, 1.0, smoothstep(0.0, 0.5, t));
  c *= 1.0 - 0.28 * uWet;
  c = mix(c, c * vec3(1.15, 1.1, 0.85), trFlat * 0.5);   // crushed grass reads paler
  c *= 1.0 - 0.45 * blob * (1.0 - 0.5 * t);
  vCol = c;
  vUv = uv;
  #include <fog_vertex>
}
`;
const GRASS_FRAG = `
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uHemiS;
uniform vec3 uHemiG;
uniform vec3 uAmb;
#ifdef USE_CARD
uniform sampler2D uCardTex;
#endif
varying vec3 vCol;
varying vec2 vUv;
#include <fog_pars_fragment>
void main() {
  vec3 base = vCol;
  #ifdef USE_CARD
    vec4 tx = texture2D(uCardTex, vUv);
    if (tx.a < 0.5) discard;
    base *= tx.rgb * 1.5;
  #endif
  float ndl = max(uSunDir.y, 0.0);
  vec3 light = uAmb + mix(uHemiG, uHemiS, 0.85) + uSun * (0.2 + 0.8 * ndl);
  gl_FragColor = vec4(base * light, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

function bladeBaseGeometry() {
  const rows = [[0, 0.5], [0.4, 0.40], [0.72, 0.26]];
  const pos = [], uv = [];
  for (const [t, hw] of rows) { pos.push(-hw, t, 0, hw, t, 0); uv.push(0, t, 1, t); }
  pos.push(0, 1, 0); uv.push(0.5, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  return g;
}
function tuftBaseGeometry(blades, H0) {
  const pos = [], uv = [], idx = [];
  const rows = [[0, 0.5], [0.4, 0.40], [0.72, 0.26]];
  for (let b = 0; b < blades; b++) {
    const a = b / blades * PI * 2 + Math.random() * 0.5, ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
    const cx = ux * 0.07, cz = uz * 0.07, base = pos.length / 3, bw = 0.07, lean = 0.35;
    const put = (bx, t) => {
      const bz = t * t * lean * H0;
      pos.push(cx + vx * bx + ux * bz, t, (cz + vz * bx + uz * bz) / H0);
      uv.push(bx / bw + 0.5, t);
    };
    for (const [t, hw] of rows) { put(-hw * bw, t); put(hw * bw, t); }
    put(0, 1);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4, base + 3, base + 5, base + 4, base + 4, base + 5, base + 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
function cardBaseGeometry(planes, width, H0) {
  const pos = [], uv = [], idx = [];
  for (let k = 0; k < planes; k++) {
    const a = k / planes * PI, cx = Math.cos(a), cz = Math.sin(a), base = pos.length / 3, hw = width / 2;
    pos.push(-hw * cx, 0, -hw * cz / H0, hw * cx, 0, hw * cz / H0, -hw * cx, 1, -hw * cz / H0, hw * cx, 1, hw * cz / H0);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
function makeTuftTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  g.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const x = 32 + (Math.random() - 0.5) * 30, tip = x + (Math.random() - 0.5) * 34, top = 8 + Math.random() * 60;
    const gr = g.createLinearGradient(0, 128, 0, top);
    gr.addColorStop(0, '#555555'); gr.addColorStop(1, '#f0f0f0');
    g.strokeStyle = gr; g.lineWidth = 2 + Math.random() * 2;
    g.beginPath(); g.moveTo(x, 128); g.quadraticCurveTo(x + (tip - x) * 0.2, 64, tip, top); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

// ================================================================== createVegetation
export function createVegetation(deps) {
  const {
    scene, renderer, terrain, terrainHeightAt, isPositionClear, getTornadoes, getCamera, getVehicle, getLights,
    lawnZones = [], getRain = () => 0, getDistanceScale = () => 1, worldBounds,
    maxTrees = 1000, respawnMinDistance = 700, respawnInterval = 180, enableGrass = true,
    isGrassEnabled = () => enableGrass, staticWorld = null,
    playBounds = null, ringTrees = 0, borderTrees = 0          // wilderness ring around worldBounds + dense tree wall at the edge
  } = deps;
  const coreTrees = maxTrees, totalCap = maxTrees + (playBounds ? ringTrees + borderTrees : 0);

  const group = new THREE.Group();
  scene.add(group);

  const U = {
    uTime: { value: 0 },
    uWindAmp: { value: 0.012 },
    uTornA: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uTornS: { value: [0, 0, 0] }
  };

  const FLIGHT_SPEED = { EF1: 0, EF2: 2, EF3: 10, EF4: 50, EF5: 100, EF6: 140 };
  const FLIGHT_LIFT = { EF1: 20, EF2: 30, EF3: 40, EF4: 60, EF5: 80, EF6: 115 };
  const FLIGHT_TIME = 6;
  const MAX_TREE_FLIGHTS = 40;
  const MAX_TREE_LAUNCHES_PER_FRAME = 3;
  const UPROOT_MS = { pine: 45, round: 50, bush: 30 };

  // ---------------------------------------------------------------- tree / bush LOD
  const TREE_LOD_NEAR2 = 200 * 200;   // full detail
  const TREE_LOD_MID2  = 500 * 500;   // reduced scale
  const TREE_LOD_FAR2  = 900 * 900;   // culled
  const _lodM = new THREE.Matrix4(), _lodQ = new THREE.Quaternion(), _lodS = new THREE.Vector3(), _lodUp = new THREE.Vector3(0, 1, 0);
  let _lastLodCamX = 1e9, _lastLodCamZ = 1e9, _lastLodScale = -1, _lodDirty = true;
  function updateTreeLOD() {
    const cam = getCamera().position;
    const scale = Math.max(0.1, Number(getDistanceScale()) || 1);
    if (!_lodDirty && scale === _lastLodScale && Math.abs(cam.x - _lastLodCamX) < 15 && Math.abs(cam.z - _lastLodCamZ) < 15) return;
    _lastLodCamX = cam.x; _lastLodCamZ = cam.z;
    _lastLodScale = scale;
    _lodDirty = false;
    const near2 = TREE_LOD_NEAR2 * scale * scale;
    const mid2 = TREE_LOD_MID2 * scale * scale;
    const far2 = TREE_LOD_FAR2 * scale * scale;
    for (const rec of registry) {
      if (rec.userData.flight) continue;
      const v = variants[rec.vi];
      const dx = rec.position.x - cam.x, dz = rec.position.z - cam.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > far2) {
        _lodM.makeScale(0, 0, 0); v.mesh.setMatrixAt(rec.slot, _lodM); v.dirty = true;
      } else if (d2 > mid2) {
        _lodQ.setFromAxisAngle(_lodUp, rec.yaw);
        _lodS.set(rec.scale * 0.55, rec.scale * (v.def.bush ? 0.55 : 0.75), rec.scale * 0.55);
        _lodM.compose(rec.position, _lodQ, _lodS);
        v.mesh.setMatrixAt(rec.slot, _lodM); v.dirty = true;
      } else {
        const detailScale = d2 > near2 ? rec.scale * 0.82 : rec.scale;
        writeInstance(v, rec.slot, rec.position, rec.yaw, detailScale);
      }
    }
  }

  // ---------------------------------------------------------------- tree instancing
  const flightMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
  const variants = VARIANTS.map((def) => {
    const geo = def.build();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = U.uTime; shader.uniforms.uWindAmp = U.uWindAmp;
      shader.uniforms.uTornA = U.uTornA; shader.uniforms.uTornS = U.uTornS;
      shader.uniforms.uTreeH = { value: def.h };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + TREE_VERT_PARS)
        .replace('#include <begin_vertex>', TREE_VERT_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTLocal;')
        .replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 q = floor(vTLocal * 4.0); float sp = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453); diffuseColor.rgb *= 0.86 + 0.28 * sp; }`);
    };
    mat.customProgramCacheKey = () => 'treeSway1';
    const cap = totalCap;
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) mesh.setColorAt(i, new THREE.Color(1, 1, 1));
    group.add(mesh);
    return { def, geo, mat, mesh, cap, free: [], high: 0, dirty: true };
  });

  const registry = [];     // every vegetation record (trees + bushes)
  const trees = [];        // collidable trees only (what main.js minimap / collision use)
  const grid = new Map(), GRID = 32;
  const gkey = (ix, iz) => ix * 100003 + iz;
  const gridAdd = (r) => { const k = gkey(Math.floor(r.position.x / GRID), Math.floor(r.position.z / GRID)); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(r); r.gk = k; };
  const gridRemove = (r) => { const a = grid.get(r.gk); if (!a) return; const i = a.indexOf(r); if (i >= 0) { a[i] = a[a.length - 1]; a.pop(); } };
  function forEachNear(x, z, radius, fn) {
    const i0 = Math.floor((x - radius) / GRID), i1 = Math.floor((x + radius) / GRID);
    const j0 = Math.floor((z - radius) / GRID), j1 = Math.floor((z + radius) / GRID);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const a = grid.get(gkey(i, j));
      if (!a) continue;
      for (let n = 0; n < a.length; n++) { const r = a[n]; if (!r.userData.flight && !r.userData.noCollide) fn(r); }
    }
  }

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _col = new THREE.Color();
  function writeInstance(v, slot, pos, yaw, scale) {
    _q.setFromAxisAngle(_up, yaw);
    _s.set(scale, scale * (v.def.bush ? 1 : 1.35), scale);
    _m.compose(pos, _q, _s);
    v.mesh.setMatrixAt(slot, _m); v.dirty = true;
  }
  function hideInstance(v, slot) { _m.makeScale(0, 0, 0); v.mesh.setMatrixAt(slot, _m); v.dirty = true; }
  function flushInstances() {
    for (const v of variants) {
      if (!v.dirty) continue;
      v.mesh.instanceMatrix.needsUpdate = true;
      if (v.mesh.instanceColor) v.mesh.instanceColor.needsUpdate = true;
      v.dirty = false;
    }
  }

  function pickVariant(round) {
    if (round === true) return ROUND_IDS[Math.random() < 0.6 ? 0 : 1];
    if (round === false) return PINE_IDS[Math.random() < 0.6 ? 0 : 1];
    const r = Math.random();
    return r < 0.4 ? PINE_IDS[Math.random() < 0.6 ? 0 : 1] : ROUND_IDS[Math.random() < 0.6 ? 0 : 1];
  }

  function randomPosition(minDistance = 0) {
    const cam = getCamera().position, p = new THREE.Vector3();
    for (let a = 0; a < 120; a++) {
      p.set(
        THREE.MathUtils.randFloat(worldBounds.minX + 154, worldBounds.maxX - 154), 0,
        THREE.MathUtils.randFloat(worldBounds.minZ + 154, worldBounds.maxZ - 154)
      );
      p.y = terrainHeightAt(p.x, p.z);
      if (minDistance > 0 && Math.hypot(p.x - cam.x, p.z - cam.z) < minDistance) continue;
      if (isPositionClear(p)) return p.clone();
    }
    return null;
  }

  // opts: { scale, round (true/false/undefined), variant, minDistance }
  function addTree(fixedPosition = null, opts = {}) {
    if (trees.length >= totalCap) return false;
    const position = fixedPosition ? fixedPosition.clone() : randomPosition(opts.minDistance || 0);
    if (!position) return false;
    const vi = opts.variant ?? pickVariant(opts.round);
    const v = variants[vi];
    if (!v.free.length && v.high >= v.cap) return false;
    const slot = v.free.length ? v.free.pop() : v.high++;
    v.mesh.count = Math.max(v.mesh.count, v.high);
    const def = v.def;
    const scale = opts.scale ?? (def.scale[0] + Math.random() * (def.scale[1] - def.scale[0]));
    const yaw = Math.random() * PI * 2;
    writeInstance(v, slot, position, yaw, scale);
    const lum = 0.86 + Math.random() * 0.26;
    if (def.kind !== 'pine' && Math.random() < 0.12) _col.setRGB(1.25 * lum, 1.0 * lum, 0.55 * lum);
    else _col.setRGB(lum * (0.95 + Math.random() * 0.1), lum, lum * (0.9 + Math.random() * 0.15));
    v.mesh.setColorAt(slot, _col);
    const rec = { position, userData: { trunkRadius: def.trunkR * scale, flight: null, noCollide: !!def.bush }, vi, slot, scale, yaw };
    registry.push(rec);
    if (!def.bush) trees.push(rec);
    gridAdd(rec);
    _lodDirty = true;
    return true;
  }
  function removeRecord(rec) {
    const v = variants[rec.vi];
    hideInstance(v, rec.slot);
    v.free.push(rec.slot);
    let i = registry.indexOf(rec); if (i >= 0) registry.splice(i, 1);
    i = trees.indexOf(rec); if (i >= 0) trees.splice(i, 1);
    gridRemove(rec);
    _lodDirty = true;
  }

  // ---------------------------------------------------------------- groves, bushes, scatter
  function generateGroves(targetTrees) {
    const spacing = new Map(), SP = 4.5;
    const near = (x, z) => {
      const ix = Math.floor(x / SP), iz = Math.floor(z / SP);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const a = spacing.get(gkey(ix + i, iz + j));
        if (!a) continue;
        for (const p of a) if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < SP * SP) return true;
      }
      return false;
    };
    const mark = (x, z) => { const k = gkey(Math.floor(x / SP), Math.floor(z / SP)); let a = spacing.get(k); if (!a) spacing.set(k, a = []); a.push([x, z]); };
    let safety = 0;
    while (trees.length < targetTrees && safety++ < 400) {
      const c = randomPosition(0);
      if (!c) continue;
      const radius = THREE.MathUtils.randFloat(35, 120);
      const bias = Math.random();
      const roundShare = bias < 0.3 ? 0.1 : bias < 0.6 ? 0.5 : 0.9;
      const n = Math.round(radius * radius * THREE.MathUtils.randFloat(0.005, 0.011));
      for (let k = 0; k < n && trees.length < targetTrees; k++) {
        const a = Math.random() * PI * 2, r = radius * Math.sqrt(Math.random()) * (0.55 + 0.45 * Math.random());
        const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
        if (x < worldBounds.minX + 154 || x > worldBounds.maxX - 154 || z < worldBounds.minZ + 154 || z > worldBounds.maxZ - 154) continue;
        if (near(x, z)) continue;
        const p = new THREE.Vector3(x, terrainHeightAt(x, z), z);
        if (!isPositionClear(p)) continue;
        if (!addTree(p, { round: Math.random() < roundShare })) continue;
        mark(x, z);
        if (Math.random() < 0.35) {
          const ba = Math.random() * PI * 2, bd = THREE.MathUtils.randFloat(2.5, 5);
          const bx = x + Math.cos(ba) * bd, bz = z + Math.sin(ba) * bd;
          const bp = new THREE.Vector3(bx, terrainHeightAt(bx, bz), bz);
          if (isPositionClear(bp)) addTree(bp, { variant: BUSH_ID, force: true });
        }
      }
    }
  }
  // ---------------------------------------------------------------- wilderness ring + border wall
  function inCore(x, z) { return x > worldBounds.minX && x < worldBounds.maxX && z > worldBounds.minZ && z < worldBounds.maxZ; }
  function ringSpotOk(x, z) {
    if (inCore(x, z)) return false;
    if (x < playBounds.minX + 20 || x > playBounds.maxX - 20 || z < playBounds.minZ + 20 || z > playBounds.maxZ - 20) return false;
    const h = terrainHeightAt(x, z);
    return h > -0.2;                                              // keep out of lakes / river carve
  }
  function populateRing() {
    const taken = new Set(), key = (x, z) => Math.floor(x / 5) * 100003 + Math.floor(z / 5);
    const place = (x, z, round) => {
      if (!ringSpotOk(x, z) || taken.has(key(x, z))) return false;
      if (!addTree(new THREE.Vector3(x, terrainHeightAt(x, z), z), { round })) return false;
      taken.add(key(x, z)); return true;
    };
    // natural groves out in the wilds
    const groveTarget = ringTrees, clusters = Math.max(6, Math.round(groveTarget / 28));
    let made = 0;
    for (let c = 0, guard = 0; c < clusters && made < groveTarget && guard++ < clusters * 20;) {
      const cx = THREE.MathUtils.randFloat(playBounds.minX + 150, playBounds.maxX - 150), cz = THREE.MathUtils.randFloat(playBounds.minZ + 150, playBounds.maxZ - 150);
      if (inCore(cx, cz)) continue;
      const radius = THREE.MathUtils.randFloat(40, 130), per = Math.round(groveTarget / clusters), roundShare = Math.random() < 0.5 ? 0.2 : 0.8;
      for (let k = 0, got = 0; k < per * 3 && got < per; k++) {
        const a = Math.random() * PI * 2, r = radius * Math.sqrt(Math.random());
        if (place(cx + Math.cos(a) * r, cz + Math.sin(a) * r, Math.random() < roundShare)) { got++; made++; }
      }
      c++;
    }
    // thick forest band along the outer edge: a natural wall that visually closes the world
    const W = playBounds.maxX - playBounds.minX, D = playBounds.maxZ - playBounds.minZ, per = 2 * (W + D);
    for (let n = 0, wall = 0; n < borderTrees * 6 && wall < borderTrees; n++) {
      let t = Math.random() * per, depth = 24 + Math.random() * 120, x, z;
      if (t < W) { x = playBounds.minX + t; z = playBounds.minZ + depth; }
      else if ((t -= W) < D) { x = playBounds.maxX - depth; z = playBounds.minZ + t; }
      else if ((t -= D) < W) { x = playBounds.maxX - t; z = playBounds.maxZ - depth; }
      else { t -= W; x = playBounds.minX + depth; z = playBounds.maxZ - t; }
      if (place(x, z, Math.random() < 0.4)) wall++;
    }
  }

  function populate() {
    generateGroves(Math.floor(coreTrees * 0.8));
    let safety = 0;
    while (trees.length < coreTrees && safety++ < coreTrees * 4) addTree();
    if (playBounds) populateRing();
    flushInstances();
  }

  // ---------------------------------------------------------------- tornado interaction
  const _cand = [];
  function updateTornadoUniforms() {
    const cam = getCamera().position;
    _cand.length = 0;
    for (const t of getTornadoes()) {
      const ls = t.lifecycleStrength ?? 1;
      if (ls < 0.02) continue;
      _cand.push({ t, d: Math.hypot(t.group.position.x - cam.x, t.group.position.z - cam.z) });
    }
    _cand.sort((a, b) => a.d - b.d);
    for (let i = 0; i < 3; i++) {
      const A = U.uTornA.value[i], c = _cand[i];
      if (!c) { A.set(0, 0, 1, 0); U.uTornS.value[i] = 0; continue; }
      const t = c.t, size = t.evolutionSize ?? t.class?.size ?? 1;
      A.set(t.group.position.x, t.group.position.z, (t.outerRadius || 45) * 2.2, (t.lifecycleStrength ?? 1) * Math.min(1.5, 0.3 + size * 0.35));
      U.uTornS.value[i] = t.spinDirection || 1;
    }
  }
  function tornadoHitting(x, z) {
    for (const t of getTornadoes()) {
      const dx = x - t.group.position.x, dz = z - t.group.position.z;
      if (dx * dx + dz * dz <= t.dangerRadius * t.dangerRadius) return t;
    }
    return null;
  }
  // snapped trunks left where trees were uprooted (instanced, capped, oldest recycled)
  const stumps = [], MAX_STUMPS = Math.max(40, Math.round(coreTrees * 0.25));
  function addStump(pos, yaw, scale) {
    const v = variants[STUMP_ID];
    let slot;
    if (v.free.length) slot = v.free.pop(); else if (v.high < v.cap) slot = v.high++; else return;
    v.mesh.count = Math.max(v.mesh.count, v.high);
    writeInstance(v, slot, pos, yaw, scale * 0.9);
    const lum = 0.8 + Math.random() * 0.25;
    v.mesh.setColorAt(slot, _col.setRGB(lum, lum * 0.97, lum * 0.92));
    v.dirty = true;
    const rec = { position: pos.clone(), userData: { trunkRadius: 0.3 * scale, flight: null, noCollide: false, stump: true }, vi: STUMP_ID, slot, scale, yaw };
    gridAdd(rec); stumps.push(rec);
    if (stumps.length > MAX_STUMPS) { const o = stumps.shift(); hideInstance(v, o.slot); v.free.push(o.slot); gridRemove(o); }
  }
  // a tree that has come down is a real obstacle: trunk box + wider crown box along its lying direction
  function addFallenColliders(rec, f) {
    if (!staticWorld) return;
    const def = variants[rec.vi].def;
    if (def.bush) return;
    const sgn = rec.yaw > 3 ? -1 : 1, xr = -sgn * Math.sin(1.45), sc = rec.scale;
    let dx = xr * Math.cos(rec.yaw), dz = -xr * Math.sin(rec.yaw);
    const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const L = def.h * 1.35 * sc, cut = def.kind === 'pine' ? 0.3 : 0.4, p = f.mesh.position, rot = Math.atan2(dx, dz);
    const box = (s0, s1, hw, height) => staticWorld.add({
      x: p.x + dx * L * (s0 + s1) / 2, z: p.z + dz * L * (s0 + s1) / 2, hw, hd: L * (s1 - s0) / 2, rot, height, tag: 'fallen-tree'
    });
    f.cols = [box(0, cut, 0.4 * sc, 0.8 * sc), box(cut, 1, (def.kind === 'pine' ? 1.8 : 2.4) * sc, 1.6 * sc)];
  }
  function startFlight(rec, t) {
    const v = variants[rec.vi];
    if (!v.def.bush) addStump(rec.position, rec.yaw, rec.scale);
    hideInstance(v, rec.slot);
    const offset = rec.position.clone().sub(t.group.position); offset.y = 0;
    const radial = offset.lengthSq() > 0 ? offset.normalize() : new THREE.Vector3(1, 0, 0);
    const tang = new THREE.Vector3(-radial.z, 0, radial.x).multiplyScalar(t.spinDirection || 1);
    const speed = FLIGHT_SPEED[t.class?.name] || 0, lift = FLIGHT_LIFT[t.class?.name] || 18;
    const mesh = new THREE.Mesh(v.geo, flightMat);
    mesh.position.copy(rec.position); mesh.rotation.y = rec.yaw;
    mesh.scale.set(rec.scale, rec.scale * (v.def.bush ? 1 : 1.35), rec.scale);
    mesh.castShadow = true;
    scene.add(mesh);
    rec.userData.flight = {
      life: FLIGHT_TIME, mesh,
      grounded: false,
      velocity: radial.clone().multiplyScalar(speed).addScaledVector(tang, speed * 0.25).add(new THREE.Vector3(0, lift, 0)),
      spin: new THREE.Vector3(THREE.MathUtils.randFloatSpread(8), THREE.MathUtils.randFloatSpread(8), THREE.MathUtils.randFloatSpread(8))
    };
  }

  // ---------------------------------------------------------------- grass
  const grass = { ready: false, tiers: [], timer: 99, lastX: 1e9, lastZ: 1e9, enabled: false, lightScale: 1 / Math.PI };
  const gU = {
    uCam: { value: new THREE.Vector3() }, uVeh: { value: new THREE.Vector3(0, 0, 1) }, uWet: { value: 0 },
    uSun: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uHemiS: { value: new THREE.Color() }, uHemiG: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }
  };
  const TIER_DEFS = [
    { name: 'blades', chunk: 32, density: 6, fade: [30, 50], fadeIn: [-2, -1], lodFade: 0.6, size: [0.06, 0.30, 0.006, 0.55], geo: () => bladeBaseGeometry(), root: '#4a6b3a', tip: '#b8d080' },
    { name: 'tufts', chunk: 64, density: 0.4, fade: [120, 185], fadeIn: [30, 50], lodFade: 0.7, size: [1.0, 0.45, 0.004, 0.0], geo: () => tuftBaseGeometry(3, 0.62), root: '#4a6b3a', tip: '#b8d080' },
    { name: 'cards', chunk: 128, density: 0.07, fade: [250, 330], fadeIn: [120, 185], lodFade: 0.8, size: [1.0, 0.6, 0.0015, 0.0], geo: () => cardBaseGeometry(2, 1.5, 0.9), root: '#5a7a32', tip: '#a8c070', card: true },
  ];

  const gTerrain = {
    uHeightTex: { value: null }, uMaskTex: { value: null }, uGroundMap: { value: null },
    uHInfo: { value: new THREE.Vector4() }, uHHalf: { value: new THREE.Vector2() },
    uMInfo: { value: new THREE.Vector4() }, uMHalf: { value: new THREE.Vector2() },
    uLawn: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 0, 1)) }
  };
    // ---------------------------------------------------------------- wheel-track map (wrapped, world-aligned)
  const TR_N = 256, TR_CELL = 0.5, TR_SPAN = TR_N * TR_CELL, TR_HALF = TR_N / 2, TR_RECOVER = 180;   // seconds to spring back
  const trData = new Uint8Array(TR_N * TR_N * 4);
  const trNeutral = (i) => { trData[i] = 0; trData[i + 1] = 128; trData[i + 2] = 128; trData[i + 3] = 255; };
  for (let i = 0; i < trData.length; i += 4) trNeutral(i);
  const trTex = new THREE.DataTexture(trData, TR_N, TR_N, THREE.RGBAFormat, THREE.UnsignedByteType);
  trTex.wrapS = trTex.wrapT = THREE.RepeatWrapping;
  trTex.magFilter = trTex.minFilter = THREE.LinearFilter;
  trTex.generateMipmaps = false; trTex.needsUpdate = true;
  const gTr = { uTrTex: { value: trTex }, uTrInfo: { value: new THREE.Vector4(0, 0, 1 / TR_SPAN, 0) } };
  let trCx = null, trCz = null, trDirty = false, trActive = false, trUpload = 0, trDecay = 0;
  const wrapI = (i) => ((i % TR_N) + TR_N) % TR_N;
  const clearCol = (ci) => { const x = wrapI(ci); for (let z = 0; z < TR_N; z++) trNeutral((z * TR_N + x) * 4); };
  const clearRow = (cj) => { const z = wrapI(cj); for (let x = 0; x < TR_N; x++) trNeutral((z * TR_N + x) * 4); };
  function trScroll(cx, cz) {                       // recentre on the vehicle; clear only the cells that wrap in
    if (trCx === null) { trCx = cx; trCz = cz; return; }
    const dx = cx - trCx, dz = cz - trCz;
    if (!dx && !dz) return;
    if (Math.abs(dx) >= TR_N || Math.abs(dz) >= TR_N) { for (let i = 0; i < trData.length; i += 4) trNeutral(i); }
    else {
      if (dx > 0) for (let i = trCx + TR_HALF; i < cx + TR_HALF; i++) clearCol(i);
      else if (dx < 0) for (let i = cx - TR_HALF; i < trCx - TR_HALF; i++) clearCol(i);
      if (dz > 0) for (let j = trCz + TR_HALF; j < cz + TR_HALF; j++) clearRow(j);
      else if (dz < 0) for (let j = cz - TR_HALF; j < trCz - TR_HALF; j++) clearRow(j);
    }
    trCx = cx; trCz = cz; trDirty = true;
  }
  // press a swept disc into the map; blades lean along the sweep direction
  function addTrample(x0, z0, x1, z1, radius = 0.4, strength = 0.9) {
    let dx = x1 - x0, dz = z1 - z0; const len = Math.hypot(dx, dz);
    if (len < 0.02) return;
    dx /= len; dz /= len;
    const steps = Math.max(1, Math.ceil(len / (TR_CELL * 0.5))), rc = Math.ceil(radius / TR_CELL) + 1;
    const gr = Math.round((dx * 0.5 + 0.5) * 255), gb = Math.round((dz * 0.5 + 0.5) * 255);
    for (let s = 0; s <= steps; s++) {
      const x = x0 + (x1 - x0) * s / steps, z = z0 + (z1 - z0) * s / steps;
      const ci = Math.floor(x / TR_CELL), cj = Math.floor(z / TR_CELL);
      for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) {
        const d = Math.hypot((i + 0.5) * TR_CELL - x, (j + 0.5) * TR_CELL - z);
        if (d > radius + TR_CELL * 0.5) continue;
        const a = Math.round(255 * strength * (1 - sstep(d, radius * 0.6, radius + TR_CELL * 0.5)));
        const idx = (wrapI(j) * TR_N + wrapI(i)) * 4;
        if (a > trData[idx]) { trData[idx] = a; trData[idx + 1] = gr; trData[idx + 2] = gb; }
      }
    }
    trDirty = trActive = true;
  }
  function updateTracks(dt) {
    const v = getVehicle();
    trScroll(Math.floor(v.position.x / TR_CELL), Math.floor(v.position.z / TR_CELL));
    gTr.uTrInfo.value.set((trCx + 0.5) * TR_CELL, (trCz + 0.5) * TR_CELL, 1 / TR_SPAN, 0);
    if (trActive) {                                  // slow spring-back
      trDecay += dt;
      if (trDecay >= TR_RECOVER / 255) {
        trDecay = 0; let any = false;
        for (let i = 0; i < trData.length; i += 4) if (trData[i]) { trData[i]--; any = true; }
        trActive = any; trDirty = true;
      }
    }
    trUpload += dt;
    if (trDirty && trUpload > 0.05) { trUpload = 0; trDirty = false; trTex.needsUpdate = true; }   // 20 Hz upload
  }
  const grassGroup = new THREE.Group();
  grassGroup.name = 'grass';
  grassGroup.visible = false;
  const tuftTex = makeTuftTexture();

  const mulberry = (seed) => {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  function buildTierGeometry(def) {
    const base = def.geo();
    const nx = Math.max(2, Math.round(def.chunk * Math.sqrt(def.density)));
    const count = nx * nx, cell = def.chunk / nx, rnd = mulberry(def.chunk * 7919 + nx);
    const off = new Float32Array(count * 2), rr = new Float32Array(count * 4);
    let k = 0;
    for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++, k++) {
      off[k * 2] = (i + rnd()) * cell;
      off[k * 2 + 1] = (j + rnd()) * cell;
      rr[k * 4] = rnd(); rr[k * 4 + 1] = rnd(); rr[k * 4 + 2] = rnd(); rr[k * 4 + 3] = rnd();
    }
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 2));
    g.setAttribute('aRandIn', new THREE.InstancedBufferAttribute(rr, 4));
    g.instanceCount = count;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(def.chunk / 2, 0, def.chunk / 2), def.chunk * 0.7072 + 14);
    return g;
  }

  function makeTierMaterial(def) {
    const uniforms = Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), U, gU, gTerrain, gTr, {
      uFade: { value: new THREE.Vector2(def.fade[0], def.fade[1]) },
      uFadeIn: { value: new THREE.Vector2(def.fadeIn[0], def.fadeIn[1]) },
      uSize: { value: new THREE.Vector4(...def.size) },
      uColRoot: { value: new THREE.Color(def.root) },
      uColTip: { value: new THREE.Color(def.tip) },
      uCardTex: { value: tuftTex }
    });
    return new THREE.ShaderMaterial({
      uniforms, vertexShader: GRASS_VERT, fragmentShader: GRASS_FRAG,
      side: THREE.DoubleSide, fog: true, defines: def.card ? { USE_CARD: '' } : {}
    });
  }

  function initGrass() {
    if (!isGrassEnabled() || grass.ready || !terrain.isBaked()) return false;
    const d = terrain.getGrassData();
    gTerrain.uHeightTex.value = d.heightTex;
    gTerrain.uMaskTex.value = d.maskTex;
    gTerrain.uGroundMap.value = d.groundTex;
    lawnZones.slice(0, 5).forEach((z, i) => gTerrain.uLawn.value[i].set(z.x, z.z, z.inner, z.outer));
    gTerrain.uHInfo.value.copy(d.hInfo); gTerrain.uHHalf.value.copy(d.hHalf);
    gTerrain.uMInfo.value.copy(d.mInfo); gTerrain.uMHalf.value.copy(d.mHalf);
    for (const def of TIER_DEFS) grass.tiers.push({ def, geo: buildTierGeometry(def), mat: makeTierMaterial(def), chunks: new Map(), timer: 99 });
    grass.ready = true;
    group.add(grassGroup);
    grassGroup.visible = true;
    return true;
  }

  function streamTier(t, cx, cz, scale, budget) {
    const { def } = t, c = def.chunk, reach = def.fade[1] * scale * (def.lodFade || 1) + c * 0.72;
    const i0 = Math.floor((cx - reach) / c), i1 = Math.floor((cx + reach) / c);
    const j0 = Math.floor((cz - reach) / c), j1 = Math.floor((cz + reach) / c);
    const reach2 = reach * reach, want = new Set();
    let made = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const mx = (i + 0.5) * c, mz = (j + 0.5) * c;
      if ((mx - cx) ** 2 + (mz - cz) ** 2 > reach2) continue;
      if (mx < worldBounds.minX - c || mx > worldBounds.maxX + c || mz < worldBounds.minZ - c || mz > worldBounds.maxZ + c) continue;
      const key = i * 100003 + j;
      want.add(key);
      if (t.chunks.has(key) || made >= budget) continue;
      const mesh = new THREE.Mesh(t.geo, t.mat);
      mesh.position.set(i * c, 0, j * c);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.castShadow = false; mesh.receiveShadow = false;
      grassGroup.add(mesh);
      t.chunks.set(key, mesh);
      made++;
    }
    const drop = (reach + c * 0.5) ** 2;
    for (const [key, mesh] of t.chunks) {
      if (want.has(key)) continue;
      const dx = mesh.position.x + c / 2 - cx, dz = mesh.position.z + c / 2 - cz;
      if (dx * dx + dz * dz > drop) { grassGroup.remove(mesh); t.chunks.delete(key); }
    }
  }

  const _sunDir = new THREE.Vector3();
  function updateGrass(dt) {
    if (!isGrassEnabled()) { grassGroup.visible = false; return; }
    if (!grass.ready && !initGrass()) return;
    grassGroup.visible = true;
    const cam = getCamera().position, veh = getVehicle(), L = getLights(), k = grass.lightScale;
    const scale = getDistanceScale();
    gU.uCam.value.copy(cam);
    gU.uVeh.value.set(veh.position.x, veh.position.z, THREE.MathUtils.clamp(0.45 + Math.abs(veh.velocity || 0) / 12, 0, 1));
    gU.uWet.value = Math.min(1, getRain());
    gU.uSun.value.copy(L.sun.color).multiplyScalar(L.sun.intensity * k);
    _sunDir.copy(L.sun.position).sub(L.sun.target.position).normalize();
    gU.uSunDir.value.copy(_sunDir);
    gU.uHemiS.value.copy(L.hemi.color).multiplyScalar(L.hemi.intensity * k);
    gU.uHemiG.value.copy(L.hemi.groundColor).multiplyScalar(L.hemi.intensity * k);
    gU.uAmb.value.copy(L.ambient.color).multiplyScalar(L.ambient.intensity * k);
    for (const t of grass.tiers) {
      const u = t.mat.uniforms, d = t.def;
      u.uFade.value.set(d.fade[0] * scale, d.fade[1] * scale);
      u.uFadeIn.value.set(d.fadeIn[0] * scale, d.fadeIn[1] * scale);
      t.timer += dt;
      if (t.timer >= 0.2) { t.timer = 0; streamTier(t, cam.x, cam.z, scale, t.chunks.size === 0 ? 400 : 12); }
    }
  }

  // ---------------------------------------------------------------- per frame
  const flights = [], _hit = [];
  let respawnTimer = 0, respawnPending = false;
  function update(dt) {
    U.uTime.value += dt;
    const wet = Math.min(1, getRain());
    U.uWindAmp.value = 0.010 + wet * 0.012;
    for (const v of variants) v.mat.color.setScalar(1 - 0.18 * wet);
    flightMat.color.setScalar(1 - 0.18 * wet);
    updateTornadoUniforms();

    const tor = getTornadoes();
    const launchBudget = Math.min(MAX_TREE_LAUNCHES_PER_FRAME, MAX_TREE_FLIGHTS - flights.length);
    if (tor.length && launchBudget > 0) {
      _hit.length = 0;
      for (let i = 0; i < registry.length && _hit.length / 2 < launchBudget; i++) {
        const r = registry[i];
        if (r.userData.flight) continue;
        for (let k = 0; k < tor.length; k++) {
          const t = tor[k], dx = r.position.x - t.group.position.x, dz = r.position.z - t.group.position.z;
          const d2 = dx * dx + dz * dz;
          if (d2 > t.dangerRadius * t.dangerRadius) continue;
          const R = Math.max(t.coreRadius || 10, 8), rho = Math.sqrt(d2) / R;
          const vloc = (t.evolutionWindMS ?? t.class?.windMS ?? 40) * (t.lifecycleStrength ?? 1)
                     * (rho < 1 ? rho : Math.pow(rho, -0.75));
          const thr = UPROOT_MS[variants[r.vi].def.kind] * (0.85 + 0.2 * r.scale);
          const rate = sstep(vloc, thr * 0.75, thr * 1.4) * 2.5;
          if (rate > 0 && Math.random() < 1 - Math.exp(-rate * dt)) { _hit.push(r, t); break; }
        }
      }
      for (let i = 0; i < _hit.length; i += 2) {
        startFlight(_hit[i], _hit[i + 1]);
        flights.push(_hit[i]);
      }
    }
    for (let i = flights.length - 1; i >= 0; i--) {
      const rec = flights[i], f = rec.userData.flight;
      const p = f.mesh.position;
      if (!f.grounded) {
        p.addScaledVector(f.velocity, dt);
        f.velocity.y -= 9.8 * dt;
        f.mesh.rotation.x += f.spin.x * dt; f.mesh.rotation.y += f.spin.y * dt; f.mesh.rotation.z += f.spin.z * dt;
        const gy = terrainHeightAt(p.x, p.z) + 0.3;
        if (p.y <= gy) {
          p.y = gy;
          if (f.velocity.y < -4) { f.velocity.y *= -0.2; f.velocity.x *= 0.5; f.velocity.z *= 0.5; f.spin.multiplyScalar(0.4); }
          else { f.grounded = true; f.life = 25; f.mesh.rotation.set(0, rec.yaw, (rec.yaw > 3 ? -1 : 1) * 1.45); addFallenColliders(rec, f); }
        }
      } else f.life -= dt;
      if (f.life <= 0 && (f.grounded || p.y < -5)) { if (f.cols) for (const c of f.cols) staticWorld.remove(c); scene.remove(f.mesh); flights.splice(i, 1); removeRecord(rec); }
      else if (!f.grounded) f.life = Math.max(f.life, 1);
    }

    respawnTimer += dt;
    if (respawnTimer >= respawnInterval) { respawnTimer = 0; respawnPending = true; }
    if (respawnPending) {
      const added = trees.length < coreTrees && addTree(null, { minDistance: respawnMinDistance });
      if (!added || trees.length >= coreTrees) respawnPending = false;
    }
    flushInstances();
    updateTreeLOD();
    updateTracks(dt);
    updateGrass(dt);
  }

  return {
    group, trees, registry, addTree, populate, update, forEachNear, addTrample,
    clearTracks: () => { for (let i = 0; i < trData.length; i += 4) trNeutral(i); trTex.needsUpdate = true; trActive = false; },
    setGrassEnabled: (on) => { grassGroup.visible = !!on; },
    setBushesVisible: (on) => { variants[BUSH_ID].mesh.visible = !!on; },
    stats: () => ({ trees: trees.length, bushes: registry.length - trees.length, grassChunks: grass.tiers.reduce((n, t) => n + t.chunks.size, 0) })
  };
}
