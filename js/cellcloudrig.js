// cellcloudrig.js - realistic supercell, same public API as before:
//   createCellCloudRig({ scene, getTornadoSize, getTornadoHeight }) -> { update(dt, cells, light), dispose, tune }
//
// Per storm cell (modelled on the reference photo + structure diagram):
//   shelf   : 3 stepped, smooth, spiral-striated lowered bases (the "mesocyclone shelf"), innermost lowest
//   tower   : striated, cauliflower-edged updraft column rising from the shelf
//   anvil   : wide flat anvil spread downwind, with mammatus pouches hanging under it
//   precip  : curtain of rain/hail (rear-flank downdraft) beside the updraft - the rain-free base stays clear
//   wall    : ragged, rotating wall cloud lowering from the shelf at the tornado; bottom lands on the funnel top
//   tail    : inflow ("beaver") tail streaming into the wall cloud from the storm's front
//   scud    : small fragments sucked up into the wall cloud
// Everything is shader-driven (noise striations, soft silhouettes) - no puff spheres except mammatus/scud.
//
// NOTE: the tower and anvil are tall. Raise camera far to ~5000 (near 0.2) or they get clipped.

import * as THREE from 'three';
import { CLOUD_NOISE_GLSL } from './cloudNoise.js';

const TUNE = {
  funnelHeight: 85, minBase: 110,
  alongRadiusScale: 1.3, crossRadiusScale: 0.85,
  wallRadiusFrac: 0.20,
  spin: 0.10, follow: 1.2,
  mergeDuration: 12, mergeContactMargin: 60,
  radiusScale: 3,                      // multiplies the cell footprint (shelf, tower, anvil, precip); wall cloud stays tied to the tornado
  towerBase: 260, towerPerR: 0.55,     // tower height (m) = towerBase + towerPerR * radius
  anvilThick: 80, precipFrac: 0.34,
  mammatus: 80, scud: 36
};

// stepped shelf: outer big/high -> inner small/low. r in deck radii, y/d in metres (before deck y-scale)
const TIERS = [
  { r: 1.00, y: 0,   d: 40, color: 0x62707a, spin: 0.10, order: 4 },
  { r: 0.72, y: -25, d: 55, color: 0x59676c, spin: 0.14, order: 5 },
  { r: 0.46, y: -55, d: 60, color: 0x4f5d63, spin: 0.19, order: 6 }
];

// ---------------------------------------------------------------- geometry (shared, built once)
function lensGeometry(rings = 14, seg = 56) {
  const pts = [];
  for (let i = 0; i <= rings; i++) { const r = i / rings; pts.push(new THREE.Vector2(Math.max(r, 1e-4), -Math.pow(1 - r * r, 0.65))); }
  for (let i = rings - 1; i >= 0; i--) { const r = i / rings; pts.push(new THREE.Vector2(Math.max(r, 1e-4), 0.22 * Math.pow(1 - r * r, 0.5))); }
  return new THREE.LatheGeometry(pts, seg);
}
function towerGeometry() {
  const pts = [], n = 36;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let r = 0.42 * (1 - 0.30 * t) + 0.05 * Math.sin(t * 11);
    const cap = Math.max(0, (t - 0.86) / 0.14);
    r *= Math.sqrt(Math.max(0, 1 - cap * cap));
    pts.push(new THREE.Vector2(Math.max(r, 1e-4), t));
  }
  return new THREE.LatheGeometry(pts, 48);
}
function wallGeometry() {
  const p = [[1e-4, -1], [0.3, -0.99], [0.5, -0.9], [0.72, -0.62], [0.9, -0.3], [1.0, 0], [1.22, 0.1], [1.5, 0.16]];
  return new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r, y)), 40);
}
function shaftGeometry() { const g = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true); g.translate(0, 0.5, 0); return g; }
function tailGeometry() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.3, 0.03, 0.12),
    new THREE.Vector3(0.7, 0.08, 0.2), new THREE.Vector3(1.15, 0.14, 0.1)
  ]);
  return new THREE.TubeGeometry(curve, 40, 0.05, 8, false);
}
const GEO = {
  lens: lensGeometry(), tower: towerGeometry(), wall: wallGeometry(),
  shaft: shaftGeometry(), tail: tailGeometry(), sphere: new THREE.SphereGeometry(1, 10, 8)
};

// ---------------------------------------------------------------- shaders
const VERT = `
varying vec3 vLocal, vNW, vVW; varying vec2 vUv;
void main(){
  vLocal = position; vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vNW = normalize(transpose(inverse(mat3(modelMatrix))) * normal);   // correct under non-uniform scale
  vVW = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const TOWER_VERT = `
uniform float uSeed;
varying vec3 vLocal, vNW, vVW; varying vec2 vUv;
${CLOUD_NOISE_GLSL}
void main(){
  vec3 pos = position;
  vec3 nl = normalize(vec3(position.x, 0.0, position.z) + 1e-4);
  float b  = cnFbm(vec2((position.x + position.z * 0.7) * 5.0, position.y * 9.0) + uSeed) - 0.5;
  float b2 = cnFbm(vec2(position.x * 14.0 - position.z * 9.0, position.y * 22.0)) - 0.5;
  pos.xz += nl.xz * (b * 0.16 + b2 * 0.05) * (0.3 + smoothstep(0.0, 0.6, position.y));   // cauliflower bulges
  vLocal = pos; vUv = uv;
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vNW = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  vVW = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const HEAD = `
uniform float uTime, uOpacity, uSeed, uLight, uFade, uSpin;
uniform vec3 uColor;
varying vec3 vLocal, vNW, vVW; varying vec2 vUv;
${CLOUD_NOISE_GLSL}
vec3 faceN(){ vec3 n = normalize(vNW); return dot(n, normalize(vVW)) < 0.0 ? -n : n; }
`;
const FRAG = {
  lens: HEAD + `
void main(){
  float r = length(vLocal.xz);
  vec3 N = faceN();
  float ndv = clamp(dot(N, normalize(vVW)), 0.0, 1.0);
  float th = r * 2.8 - uTime * uSpin * 3.0;
  float c = cos(th), s = sin(th);
  vec2 p = mat2(c, -s, s, c) * vLocal.xz;                       // spiral-sheared coordinates -> striations
  float warp = cnFbm(vLocal.xz * 1.7 + uSeed + uTime * 0.01);
  float str  = cnFbm(vec2(p.x * 1.4, p.y * 8.0) + warp * 1.6 + uSeed);
  float fine = cnFbm(vec2(p.x * 3.0, p.y * 30.0) + warp * 3.0);
  float dens = str * 0.65 + fine * 0.35;
  float rim = 1.0 - smoothstep(0.62 + (warp - 0.5) * 0.28, 1.0, r);
  float a = rim * smoothstep(0.16, 0.58, dens + 0.30 * (1.0 - r));
  a *= mix(0.5, 1.0, ndv);
  vec3 deep = uColor * 0.55, lite = uColor * 1.45 + vec3(0.03, 0.04, 0.045);
  vec3 col = mix(deep, lite, clamp(smoothstep(0.3, 0.95, r) * 0.65 + str * 0.45, 0.0, 1.0));
  col *= mix(0.8, 1.1, 0.5 + 0.5 * N.y) * vec3(0.92, 1.02, 1.0) * uLight;
  a *= uOpacity * uFade;
  if (a < 0.008) discard;
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}`,
  tower: HEAD + `
void main(){
  vec3 N = faceN();
  float ndv = clamp(dot(N, normalize(vVW)), 0.0, 1.0);
  float t = vLocal.y;
  float n   = cnFbm(vec2((vLocal.x + vLocal.z * 0.6) * 4.5, t * 11.0 + uTime * 0.015) + uSeed);
  float cau = cnFbm(vec2(vLocal.x * 11.0 - vLocal.z * 7.0, t * 26.0));
  float dens = n * 0.6 + cau * 0.4;
  vec3 base = mix(vec3(0.33, 0.37, 0.41), vec3(0.97, 0.98, 1.0), smoothstep(0.08, 0.9, t));   // dark base, sunlit top
  float lit = clamp(0.35 + 0.65 * (N.y * 0.5 + 0.5), 0.0, 1.0);
  vec3 col = base * (0.62 + 0.55 * dens) * lit * uLight;
  float a = mix(0.5, 1.0, ndv) * smoothstep(0.0, 0.08, t) * smoothstep(0.22, 0.52, dens + 0.3);
  a *= uOpacity * uFade;
  if (a < 0.008) discard;
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}`,
  wall: HEAD + `
void main(){
  vec3 N = faceN();
  float ndv = clamp(dot(N, normalize(vVW)), 0.0, 1.0);
  float y = vLocal.y;                                            // 0 at the deck, -1 at the lowest point
  float th = -y * 2.0 - uTime * uSpin * 6.0;
  float c = cos(th), s = sin(th);
  vec2 p = mat2(c, -s, s, c) * vLocal.xz;
  float str = cnFbm(vec2(p.x * 2.0, p.y * 10.0 + y * 4.0) + uSeed);
  float rag = cnFbm(vLocal.xz * 3.2 + uSeed + uTime * 0.03);
  float dens = str * 0.7 + rag * 0.3;
  float edge = y + 1.0;
  float bottom = smoothstep(0.02, 0.14 + 0.28 * rag, edge);      // ragged, shredded underside
  float a = bottom * smoothstep(0.18, 0.55, dens + 0.2) * mix(0.55, 1.0, ndv);
  vec3 col = uColor * (0.55 + 0.7 * str) * mix(0.85, 1.1, 0.5 + 0.5 * N.y) * uLight;
  a *= uOpacity * uFade;
  if (a < 0.01) discard;
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}`,
  tail: HEAD + `
void main(){
  vec3 N = faceN();
  float ndv = clamp(dot(N, normalize(vVW)), 0.0, 1.0);
  float t = vUv.x;
  float taper = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.55, 1.0, t));
  float n = cnFbm(vec2(t * 14.0 - uTime * 0.4, (vLocal.z + vLocal.y) * 20.0) + uSeed);
  float a = taper * smoothstep(0.25, 0.6, n + 0.25) * mix(0.35, 1.0, ndv);
  vec3 col = uColor * (0.8 + 0.5 * n) * uLight;
  a *= uOpacity * uFade;
  if (a < 0.01) discard;
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}`,
  shaft: HEAD + `
void main(){
  vec3 N = faceN();
  float ndv = clamp(dot(N, normalize(vVW)), 0.0, 1.0);
  float y = vLocal.y;                                            // 0 ground .. 1 cloud base
  float streak = cnFbm(vec2((vLocal.x + vLocal.z) * 9.0 + uSeed, y * 0.7 - uTime * 1.8));
  float body = smoothstep(0.30, 0.70, cnFbm(vec2(vLocal.x * 2.2 + vLocal.z * 1.7 + uSeed, y * 1.1)));
  float a = body * (0.5 + 0.5 * streak) * (0.4 + 0.6 * smoothstep(0.0, 0.15, y)) * (1.0 - smoothstep(0.82, 1.0, y));
  a *= pow(ndv, 0.5);
  vec3 col = mix(uColor, vec3(0.78, 0.86, 0.80), smoothstep(0.55, 0.95, body * streak * 1.6)) * uLight;   // greenish hail core
  a *= uOpacity * uFade;
  if (a < 0.01) discard;
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}`
};

// ---------------------------------------------------------------- rig
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const rnd = THREE.MathUtils.randFloat;

export function createCellCloudRig({ scene, getTornadoSize, getTornadoHeight }) {
  const rigs = new Map();

  function build() {
    const u = { uTime: { value: Math.random() * 100 }, uLight: { value: 1 }, uFade: { value: 1 } };
    const mats = [];
    const mk = (type, color, base, order, extra = {}, vert = VERT) => {
      const m = new THREE.ShaderMaterial({
        uniforms: { ...u, uOpacity: { value: 0 }, uSeed: { value: Math.random() * 50 }, uSpin: { value: 0 }, uColor: { value: new THREE.Color(color) }, ...extra },
        vertexShader: vert, fragmentShader: FRAG[type],
        transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false
      });
      mats.push({ m, base, wallDep: type === 'wall' || type === 'tail', spin: extra.__spin || 0 });
      return { m, order };
    };
    const mesh = (geo, { m, order }) => {
      const o = new THREE.Mesh(geo, m);
      o.frustumCulled = false; o.renderOrder = order;
      return o;
    };

    const frame = new THREE.Group();            // at the cell centre, rotated to the storm motion
    const deck = new THREE.Group();             // lifted to cloud-base height, scaled to the cell footprint
    frame.add(deck);

    const tiers = TIERS.map((t, i) => {
      const o = mesh(GEO.lens, mk('lens', t.color, 0.80 - i * 0.04, t.order));
      o.position.y = t.y; o.scale.set(t.r, t.d, t.r);
      o.rotation.y = Math.random() * 6.28;
      deck.add(o);
      return o;
    });
    const tower = mesh(GEO.tower, mk('tower', 0xffffff, 0.92, 3, {}, TOWER_VERT));
    deck.add(tower);

    const anvilGroup = new THREE.Group();
    const anvil = mesh(GEO.lens, mk('lens', 0xaeb6bd, 0.70, 2));
    anvil.scale.set(1.8, TUNE.anvilThick, 2.0);
    anvilGroup.add(anvil);
    // mammatus pouches under the anvil
    const mamMat = new THREE.MeshBasicMaterial({ color: 0x9aa2a8, transparent: true, opacity: 0, depthWrite: false });
    const mam = new THREE.InstancedMesh(GEO.sphere, mamMat, TUNE.mammatus);
    mam.frustumCulled = false; mam.renderOrder = 2;
    for (let i = 0; i < TUNE.mammatus; i++) {
      const a = Math.random() * 6.283, rn = Math.sqrt(Math.random()) * 0.85, sy = rnd(22, 48);
      _p.set(Math.cos(a) * rn * 1.8, -TUNE.anvilThick * Math.pow(1 - rn * rn, 0.65) - sy * 0.3, Math.sin(a) * rn * 2.0);
      _s.set(rnd(0.028, 0.042), sy, rnd(0.028, 0.042));
      mam.setMatrixAt(i, _m.compose(_p, _q.identity(), _s));
    }
    mam.instanceMatrix.needsUpdate = true;
    anvilGroup.add(mam);
    deck.add(anvilGroup);

    const shaft = mesh(GEO.shaft, mk('shaft', 0x7d8a90, 0.55, 1));
    frame.add(shaft);

    const wallGroup = new THREE.Group();
    const wallMesh = mesh(GEO.wall, mk('wall', 0x4f5a5f, 0.88, 7));
    wallGroup.add(wallMesh);

    const tailGroup = new THREE.Group();
    tailGroup.add(mesh(GEO.tail, mk('tail', 0x69757b, 0.6, 8)));

    // scud: small fragments sucked up into the wall cloud
    const scudMat = new THREE.MeshBasicMaterial({ color: 0x6c767b, transparent: true, opacity: 0.5, depthWrite: false });
    const scud = new THREE.InstancedMesh(GEO.sphere, scudMat, TUNE.scud);
    scud.frustumCulled = false; scud.renderOrder = 8;
    const scudData = Array.from({ length: TUNE.scud }, () => ({
      a: Math.random() * 6.283, r: rnd(0.5, 1.6), phase: Math.random(), speed: rnd(0.04, 0.1), size: rnd(0.6, 1.4), orbit: rnd(0.3, 0.9)
    }));

    scene.add(frame); scene.add(wallGroup); scene.add(tailGroup); scene.add(scud);
    return {
      u, mats, frame, deck, tiers, tower, anvilGroup, mam, mamMat, shaft, wallGroup, tailGroup, scud, scudMat, scudData,
      scudBase: new THREE.Color(0x6c767b), base: 0, R: 0, fresh: true, merge: null, lastCell: null
    };
  }

  function dispose(rig) {
    scene.remove(rig.frame); scene.remove(rig.wallGroup); scene.remove(rig.tailGroup); scene.remove(rig.scud);
    for (const { m } of rig.mats) m.dispose();
    rig.mamMat.dispose(); rig.scudMat.dispose();
    rig.mam.dispose(); rig.scud.dispose();
  }

  function setOpacities(rig, k, wall) {
    for (const e of rig.mats) e.m.uniforms.uOpacity.value = e.base * k * (e.wallDep ? wall : 1);
    rig.mamMat.opacity = 0.55 * k;
  }

  function updateScud(rig, dt, light, wall, drop, Rw, c) {
    const on = wall > 0.1;
    rig.scud.visible = on;
    if (!on) return;
    rig.scudMat.color.copy(rig.scudBase).multiplyScalar(light);
    rig.scudMat.opacity = 0.5 * Math.min(1, wall) * c.intensity;
    const spin = (c.spinDirection ?? 1);
    for (let i = 0; i < rig.scudData.length; i++) {
      const d = rig.scudData[i];
      d.phase = (d.phase + dt * d.speed) % 1;
      d.a += dt * d.orbit * spin;
      const rad = Rw * (1.6 - 0.9 * d.phase) * d.r;
      const sz = Math.sin(Math.PI * d.phase) * (10 + Rw * 0.12) * d.size;
      _p.set(c.ax + Math.cos(d.a) * rad, rig.base - 25 - (1 - d.phase) * Math.min(drop, 90), c.az + Math.sin(d.a) * rad);
      _s.set(sz * 1.7, sz * 0.55, sz);
      rig.scud.setMatrixAt(i, _m.compose(_p, _q.identity(), _s));
    }
    rig.scud.instanceMatrix.needsUpdate = true;
  }

  function update(dt, cells, light = 1) {
    const seen = new Set();
    for (const c of cells) {
      if (c.intensity < 0.03) continue;
      seen.add(c.id);
      let rig = rigs.get(c.id);
      if (!rig) { rig = build(); rigs.set(c.id, rig); }
      rig.merge = null;
      rig.u.uFade.value = 1; rig.u.uTime.value += dt; rig.u.uLight.value = light;

      const wall = c.wall || 0;
      const growth = THREE.MathUtils.smoothstep(c.intensity, 0.02, 0.58);   // developing -> mature envelope
      const s = c.hasTornado ? Math.max(1, getTornadoSize(c)) : 1 + 0.8 * wall;
      const funnelTop = c.hasTornado && getTornadoHeight ? getTornadoHeight(c) : TUNE.funnelHeight * s;
      const matureBase = Math.max(TUNE.minBase, funnelTop * 1.15 + 20);
      const targetBase = THREE.MathUtils.lerp(TUNE.minBase * 0.72, matureBase, growth);
      const targetR = Math.max(1, c.radius) * TUNE.radiusScale * growth;
      if (rig.fresh) { rig.base = targetBase; rig.R = targetR; rig.fresh = false; }
      const k = 1 - Math.exp(-dt * TUNE.follow);
      rig.base += (targetBase - rig.base) * k;
      rig.R += (targetR - rig.R) * k;

      const heading = Math.atan2(-(c.dirZ || 0), c.dirX || 1);
      const spinDir = c.spinDirection ?? 1;
      const ky = Math.min(1, Math.max(0.15, (rig.base - 12) / 120));   // keep the lowered shelf above the ground
      const sy = Math.max(0.08, growth) * ky;

      rig.frame.position.set(c.x, 0, c.z);
      rig.frame.rotation.y = heading;
      rig.deck.position.y = rig.base;
      rig.deck.scale.set(rig.R * TUNE.alongRadiusScale, sy, rig.R * TUNE.crossRadiusScale);

      const TH = TUNE.towerBase + TUNE.towerPerR * Math.max(1, c.radius) * TUNE.radiusScale;
      rig.tower.scale.set(1, TH, 1);
      rig.anvilGroup.position.set(0.9, TH + 60, 0);

      // precip core: rear-flank curtain beside the updraft, rain-free base left clear
      const Rs = TUNE.precipFrac * rig.R;
      rig.shaft.position.set(-0.32 * rig.R, 0, 0.30 * rig.R);
      rig.shaft.scale.set(Rs, Math.max(1, rig.base), Rs);

      // wall cloud hangs from the shelf at the tornado, bottom lands on the funnel top
      const drop = Math.max(0.01, (rig.base - (funnelTop - 5)) * wall);
      const Rw = Math.max(0.1, TUNE.wallRadiusFrac * c.radius * growth);
      rig.wallGroup.position.set(c.ax, rig.base, c.az);
      rig.wallGroup.scale.set(Rw, drop, Rw);
      rig.wallGroup.visible = wall > 0.02;
      rig.tailGroup.position.set(c.ax, rig.base - 20, c.az);
      rig.tailGroup.rotation.y = heading;
      rig.tailGroup.scale.set(rig.R * 0.8, rig.R * 0.25, rig.R * 0.8);
      rig.tailGroup.visible = wall > 0.3;

      // rotation sense per layer
      for (let i = 0; i < rig.tiers.length; i++) rig.tiers[i].material.uniforms.uSpin.value = TIERS[i].spin * spinDir;
      for (const e of rig.mats) if (e.wallDep) e.m.uniforms.uSpin.value = TUNE.spin * 2.5 * spinDir;

      setOpacities(rig, c.intensity * growth, wall);
      updateScud(rig, dt, light, wall, drop, Rw, c);
      rig.mamMat.color.setHex(0x9aa2a8).multiplyScalar(light);

      rig.lastCell = { x: c.x, z: c.z, radius: c.radius, intensity: c.intensity, ax: c.ax ?? c.x, az: c.az ?? c.z };
    }

    // cells that vanished: blend a collided smaller cell into the larger one, otherwise drop it
    const activeCells = cells.filter((c) => c.intensity >= 0.03);
    const cellsById = new Map(activeCells.map((c) => [c.id, c]));
    for (const [id, rig] of rigs) {
      if (seen.has(id)) continue;

      if (!rig.merge && rig.lastCell?.intensity > 0.12) {
        let target = null, best = Infinity;
        for (const c of activeCells) {
          if (c.id === id || c.radius < rig.lastCell.radius * 0.9) continue;
          const d = Math.hypot(rig.lastCell.x - c.x, rig.lastCell.z - c.z);
          if (d <= rig.lastCell.radius + c.radius + TUNE.mergeContactMargin && d < best) { target = c; best = d; }
        }
        if (target) {
          rig.merge = {
            targetId: target.id, elapsed: 0,
            fromX: rig.frame.position.x, fromZ: rig.frame.position.z, fromY: rig.deck.position.y,
            fromScale: rig.deck.scale.clone(),
            fromWallX: rig.wallGroup.position.x, fromWallY: rig.wallGroup.position.y, fromWallZ: rig.wallGroup.position.z,
            fromWallScale: rig.wallGroup.scale.clone(), intensity: rig.lastCell.intensity
          };
        }
      }
      if (!rig.merge) { dispose(rig); rigs.delete(id); continue; }

      const merge = rig.merge, target = cellsById.get(merge.targetId);
      if (!target) { dispose(rig); rigs.delete(id); continue; }
      merge.elapsed += dt;
      const progress = THREE.MathUtils.smoothstep(merge.elapsed / TUNE.mergeDuration, 0, 1);
      const fade = 1 - progress;
      const targetRig = rigs.get(target.id);
      const targetY = targetRig?.base ?? TUNE.minBase;
      const L = THREE.MathUtils.lerp;
      rig.u.uTime.value += dt; rig.u.uFade.value = fade;
      rig.frame.position.set(L(merge.fromX, target.x, progress), 0, L(merge.fromZ, target.z, progress));
      rig.deck.position.y = L(merge.fromY, targetY, progress);
      rig.deck.scale.copy(merge.fromScale).multiplyScalar(fade);
      rig.wallGroup.position.set(L(merge.fromWallX, target.ax ?? target.x, progress), L(merge.fromWallY, targetY, progress), L(merge.fromWallZ, target.az ?? target.z, progress));
      rig.wallGroup.scale.copy(merge.fromWallScale).multiplyScalar(fade);
      rig.tailGroup.position.set(rig.wallGroup.position.x, rig.wallGroup.position.y - 20, rig.wallGroup.position.z);
      rig.scud.visible = false;
      setOpacities(rig, merge.intensity, 1);
      if (progress >= 1) { dispose(rig); rigs.delete(id); }
    }
  }

  return { update, dispose: () => { for (const rig of rigs.values()) dispose(rig); rigs.clear(); }, tune: TUNE };
}