import * as THREE from 'three';

// Thousands of tiny debris flecks (paper, leaves, insulation fluff, dust) swirling around active
// tornadoes. All motion is computed in the vertex shader from a handful of uniforms, so the CPU cost per
// frame is a few uniform writes no matter how many particles there are. One draw call, no shadows, no
// textures. Density follows the quality preset (`density` 0..1 -> draw range).

const VERT = /* glsl */`
uniform float uTime;
uniform float uScale;        // pixel-size scale (viewport height based)
uniform float uBright;       // 0..1 daylight tint
uniform vec3  uCam;
uniform vec4  uA[3];         // x, z, outer radius, strength 0..1
uniform vec4  uB[3];         // base y, spin direction, wind speed m/s, active
attribute vec4 aSeed;        // 4 randoms
attribute float aType;       // 0 paper 1 leaf 2 insulation 3 dust
varying vec3 vCol;
varying float vAlpha;
varying float vType;
varying float vRot;
varying float vFlutter;

float h11(float n) { return fract(sin(n * 91.3458) * 47453.5453); }

void main() {
  int k = int(floor(aSeed.x * 2.999));
  vec4 A = uA[0]; vec4 B = uB[0];
  if (k == 1) { A = uA[1]; B = uB[1]; } else if (k == 2) { A = uA[2]; B = uB[2]; }
  vType = aType;
  if (B.w < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; vCol = vec3(0.0); vRot = 0.0; vFlutter = 0.0; return; }

  float R = max(A.z, 20.0), str = A.w;
  float life = 0.55 + 0.9 * aSeed.z;
  float ph = fract(aSeed.y + uTime * 0.045 * life);                    // 0 at the ground, 1 at the top
  float typeLift = aType == 3.0 ? 0.35 : aType == 2.0 ? 0.8 : 1.0;      // dust stays low, fluff goes high
  float hmax = (40.0 + 150.0 * str) * typeLift;
  float y = B.x + 0.6 + pow(ph, 0.8) * hmax;
  float r = R * (0.12 + 0.95 * aSeed.w) * (0.55 + 0.9 * ph) + 3.0;
  float speed = B.z * (0.35 + 0.25 * aSeed.z);
  float ang = aSeed.x * 40.0 + uTime * (speed / r) * B.y;
  float wob = sin(uTime * 1.7 + aSeed.y * 31.0) * (2.0 + 6.0 * ph);
  vec3 p = vec3(A.x + cos(ang) * (r + wob), y, A.y + sin(ang) * (r + wob));

  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 1.0);

  float base = aType == 0.0 ? 0.55 : aType == 1.0 ? 0.45 : aType == 2.0 ? 0.9 : 3.2;
  gl_PointSize = clamp(base * uScale / dist * (0.7 + 0.6 * aSeed.z), 0.0, aType == 3.0 ? 90.0 : 22.0);

  vec3 c;
  if (aType == 0.0) c = vec3(0.93, 0.92, 0.86);
  else if (aType == 1.0) c = mix(vec3(0.26, 0.40, 0.13), vec3(0.50, 0.36, 0.16), h11(aSeed.y * 13.0));
  else if (aType == 2.0) c = vec3(0.90, 0.66, 0.72);
  else c = vec3(0.58, 0.50, 0.38);
  vCol = c * (0.35 + 0.65 * uBright);

  float fade = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.82, 1.0, ph));
  float fdist = 1.0 - smoothstep(500.0, 1100.0, distance(p, uCam));
  vAlpha = fade * fdist * (aType == 3.0 ? 0.28 : 0.95) * smoothstep(0.0, 0.25, str + 0.15);
  vRot = aSeed.y * 6.2831 + uTime * (1.0 + 4.0 * aSeed.z) * (aSeed.w > 0.5 ? 1.0 : -1.0);
  vFlutter = abs(cos(uTime * (2.0 + 6.0 * aSeed.z) + aSeed.x * 20.0));
}
`;

const FRAG = /* glsl */`
varying vec3 vCol;
varying float vAlpha;
varying float vType;
varying float vRot;
varying float vFlutter;
void main() {
  if (vAlpha < 0.01) discard;
  vec2 q = gl_PointCoord - 0.5;
  float a = vAlpha;
  if (vType > 2.5) {                                   // dust: soft puff
    a *= smoothstep(0.5, 0.0, length(q));
  } else {                                             // paper / leaf / insulation: tumbling flake
    float s = sin(vRot), c = cos(vRot);
    q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    q.y /= max(vFlutter, 0.18);
    float d = vType > 1.5 ? length(q) * 1.6 : (vType > 0.5 ? length(q * vec2(1.0, 1.7)) * 1.8 : max(abs(q.x), abs(q.y)) * 2.0);
    if (d > 1.0) discard;
  }
  gl_FragColor = vec4(vCol, a);
}
`;

export function createDebrisFlecks({ scene, getTornadoes, getCamera, getBrightness = () => 1, count = 2600, getViewportHeight = () => window.innerHeight }) {
  const geo = new THREE.BufferGeometry();
  const seed = new Float32Array(count * 4), type = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    seed[i * 4] = Math.random(); seed[i * 4 + 1] = Math.random(); seed[i * 4 + 2] = Math.random(); seed[i * 4 + 3] = Math.random();
    const r = Math.random();                                   // mix: 30% dust, 30% paper, 25% leaves, 15% insulation
    type[i] = r < 0.30 ? 3 : r < 0.60 ? 0 : r < 0.85 ? 1 : 2;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('aType', new THREE.BufferAttribute(type, 1));

  const uniforms = {
    uTime: { value: 0 }, uScale: { value: 600 }, uBright: { value: 1 }, uCam: { value: new THREE.Vector3() },
    uA: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uB: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: false });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; points.visible = false; points.renderOrder = 4;
  scene.add(points);

  const cand = [];
  let shown = 0;
  function update(dt, density = 1) {
    uniforms.uTime.value += dt;
    const cam = getCamera().position;
    cand.length = 0;
    for (const t of getTornadoes()) {
      const ls = t.lifecycleStrength ?? 1;
      if (ls < 0.05) continue;
      const d = Math.hypot(t.group.position.x - cam.x, t.group.position.z - cam.z);
      if (d < 1400) cand.push({ t, d, ls });
    }
    if (!cand.length) { points.visible = false; return; }
    cand.sort((a, b) => a.d - b.d);
    for (let i = 0; i < 3; i++) {
      const A = uniforms.uA.value[i], B = uniforms.uB.value[i], c = cand[i];
      if (!c) { B.set(0, 1, 0, 0); continue; }
      const t = c.t, wind = (t.evolutionWindMS ?? t.class?.windMS ?? 40) * c.ls;
      const str = THREE.MathUtils.clamp(wind / 90, 0, 1);
      A.set(t.group.position.x, t.group.position.z, t.outerRadius || 45, str);
      B.set(t.group.position.y, t.spinDirection || 1, wind, 1);
    }
    uniforms.uCam.value.copy(cam);
    uniforms.uBright.value = getBrightness();
    uniforms.uScale.value = getViewportHeight() * 0.9;
    const n = Math.max(0, Math.min(count, Math.round(count * density)));
    if (n !== shown) { geo.setDrawRange(0, n); shown = n; }
    points.visible = n > 0;
  }
  return { points, update, dispose() { scene.remove(points); geo.dispose(); mat.dispose(); } };
}
