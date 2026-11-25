// tornadoFunnel.js - realistic condensation funnel + debris cloud.
//
// Funnel: trumpet-profile lathe (same 125 m height, 10 bottom / 35 top radius as before, so
// applyTornadoEvolution() scaling still works), translucent soft-silhouette shader with spiral
// striations, ground-pinned rope sway, debris-darkened base, and "rope-out" when small or lifting.
// Debris cloud: a churning dark dome at the ground instead of the old thin ring.

import * as THREE from 'three';
import { CLOUD_NOISE_GLSL } from './cloudNoise.js';
const _hue = new THREE.Color(), _grey = new THREE.Color(0xe4e9ee);

// shared with main.js (replace its own `const tornadoFog = {...}` with this import)
export const tornadoFog = {
  uFogColor: { value: new THREE.Color(0x6d767d) },
  uFogAmt:   { value: 0 },
  uFogNear:  { value: 250 },
  uFogFar:   { value: 1500 }
};

export function createFunnelGeometry({ top = 35, bottom = 10, height = 125, flare = 0.22, rings = 64, segments = 56 } = {}) {
  const pts = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    let r = bottom + (top - bottom) * Math.pow(t, 1.85);                                   // concave trumpet
    r += top * flare * Math.pow(THREE.MathUtils.smoothstep(t, 0.8, 1.0), 2.0);            // flares into the wall cloud
    pts.push(new THREE.Vector2(r, (t - 0.5) * height));
  }
  return new THREE.LatheGeometry(pts, segments);
}

const FUNNEL_VERT = `
uniform float uTime, uTurbulence, uTwist, uSeed, uSpinDir, uRope;
varying float vH, vDist; varying vec2 vDir; varying vec3 vNW, vVW;
${CLOUD_NOISE_GLSL}
void main(){
  float h = uv.y; vH = h;
  float radius = length(position.xz);
  vec2 dir = position.xz / max(radius, 1e-3);
  float ang = uTwist * uSpinDir * (1.0 - h) + uTime * 0.6 * uSpinDir;
  float ca = cos(ang), sa = sin(ang);
  vec2 dr = vec2(dir.x * ca - dir.y * sa, dir.x * sa + dir.y * ca);
  vDir = dr;
  float large = cnFbm(dr * 1.3 + vec2(h * 2.5, uTime * 0.18) + uSeed) - 0.5;
  float med   = cnFbm(dr * 3.2 + vec2(h * 7.0, -uTime * 0.35) + uSeed * 1.7) - 0.5;
  float turb = large * 0.7 + med * 0.35;
  float newR = max(radius * (1.0 + turb * uTurbulence * (1.0 + uRope * 0.8)), 0.05);
  float pin = smoothstep(0.0, 0.4, h) * (1.0 - 0.45 * h);                // tip stays on the ground, body sways
  float bend = (1.6 + uRope * 16.0) * pin;
  vec2 off = vec2(sin(h * 3.4 + uTime * 0.42 + uSeed), cos(h * 2.7 - uTime * 0.37 + uSeed * 0.7)) * bend;
  vec3 displaced = vec3(dir.x * newR + off.x, position.y + large * 1.0, dir.y * newR + off.y);
  vec4 wp = modelMatrix * vec4(displaced, 1.0);
  vDist = length(cameraPosition - wp.xyz);
  vNW = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  vVW = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FUNNEL_FRAG = `
uniform vec3 uColorTop, uColorBottom, uSunDir, uSunColor, uFogColor;
uniform float uTime, uSeed, uSpinDir, uBottomFrac, uOpacity, uDensity, uDebris, uLight, uFogAmt, uFogNear, uFogFar, uOpaque;
varying float vH, vDist; varying vec2 vDir; varying vec3 vNW, vVW;
${CLOUD_NOISE_GLSL}
void main(){
  float h = vH;
  float n1 = cnFbm(vDir * 2.0 + vec2(0.0, h * 5.0 - uTime * 0.5) + uSeed);             // broad spiral bands
  float n2 = cnFbm(vDir * 5.5 + vec2(uTime * 0.8 * uSpinDir, h * 16.0));               // fine striations
  float dens = n1 * 0.6 + n2 * 0.4;
  vec3 N = normalize(vNW), V = normalize(vVW);
  float ndv = abs(dot(N, V));
  float core = pow(ndv, 0.7);
  float body = smoothstep(0.20, 0.62, dens * 0.85 + core * 0.38);
  float a = uOpaque > 0.5 ? 1.0 : min(body * 2.2, 1.0) * mix(0.8, 1.0, core) * uOpacity; // solid when opaque, else soft silhouette
  a *= smoothstep(uBottomFrac, uBottomFrac + 0.10, h);                                 // condensation retreats upward as it lifts
  a *= mix(0.6, 1.0, uDensity);
  vec3 base = mix(uColorBottom, uColorTop, h);
  float diff = max(dot(N, normalize(uSunDir)), 0.0) * 0.45 + 0.55;
  vec3 col = base * diff * uSunColor;
  col += (1.0 - ndv) * base * 0.22;                                                    // sunlit edges
  float back = pow(max(dot(-V, normalize(uSunDir)), 0.0), 3.0);
  col += uSunColor * base * back * (1.0 - core * 0.5) * 0.55;
  col *= mix(0.72, 1.05, n2);
  float deb = (1.0 - smoothstep(0.0, 0.42, h)) * uDebris;                              // lofted dirt darkens the base
  col = mix(col, vec3(0.26, 0.21, 0.16) * (0.7 + 0.6 * n2), deb * 0.8);
  col *= uLight;
  float fogF = uFogAmt * smoothstep(uFogNear, uFogFar, vDist);
  col = mix(col, uFogColor, fogF * 0.9);
  if (a < 0.01) discard;
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}`;

// same opts as the old buildFunnelMaterial: { colorTop, colorBottom, turbulence, twist, seed, opacity }
export function buildFunnelMaterial(opts) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColorTop: { value: new THREE.Color(opts.colorTop) },
      uColorBottom: { value: new THREE.Color(opts.colorBottom) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.85, 0.3) },
      uSunColor: { value: new THREE.Color(0xe4e9ee) },
      uTurbulence: { value: opts.turbulence },
      uTwist: { value: opts.twist },
      uSeed: { value: opts.seed },
      uBottomFrac: { value: 0 },
      uOpacity: { value: opts.opacity },
      uOpaque: { value: opts.opaque ? 1 : 0 },
      uDensity: { value: 1 },
      uSpinDir: { value: 1 },
      uRope: { value: 0 },
      uDebris: { value: 0.7 },
      uLight: { value: 1 },
      uFogColor: tornadoFog.uFogColor, uFogAmt: tornadoFog.uFogAmt,
      uFogNear: tornadoFog.uFogNear, uFogFar: tornadoFog.uFogFar
    },
    transparent: !opts.opaque, depthWrite: opts.opaque, side: THREE.DoubleSide, fog: false,
    vertexShader: FUNNEL_VERT, fragmentShader: FUNNEL_FRAG
  });
}

// call once per frame from updateTornadoVisuals (after the existing uniform block)
export function driveFunnel(tornado, dt, light = 1, sunDir = null, sunColor = null) {
  const f = tornado.funnel;
  if (!f) return;
  f.renderOrder = 5;
  const u = f.material.uniforms;
  const size = tornado.evolutionSize ?? tornado.class?.size ?? 1;
  const thin = THREE.MathUtils.smoothstep(2.0 - size, 0.0, 1.0);                      // small tornadoes are ropes
  const lifting = THREE.MathUtils.smoothstep(tornado.liftProgress || 0, 0.05, 0.9);   // rope-out while dissipating
  const rope = Math.max(thin * 0.85, lifting);
  u.uRope.value += (rope - u.uRope.value) * Math.min(1, dt * 1.5);
  u.uDebris.value = 0.35 + 0.65 * (tornado.lifecycleStrength ?? 1);
  u.uLight.value = light;
  if (sunDir) u.uSunDir.value.copy(sunDir);
  if (sunColor) {
    _hue.copy(sunColor); _hue.multiplyScalar(1 / Math.max(_hue.r, _hue.g, _hue.b, 1e-3));
    u.uSunColor.value.copy(_grey).lerp(_hue, 0.7);
  }
  if (tornado.tornadoDust) tornado.tornadoDust.material.uniforms.uLight.value = light;
}

// ---------------------------------------------------------------- ground debris cloud
const DEBRIS_H = 15, DEBRIS_R = 26;
const DEBRIS_FRAG = `
uniform float uTime, uSeed, uSpinDir, uOpacity, uLight;
varying vec3 vLocal;
${CLOUD_NOISE_GLSL}
void main(){
  float r = length(vLocal.xz);
  float h = vLocal.y / ${DEBRIS_H.toFixed(1)};
  float th = r * 0.12 - uTime * 1.5 * uSpinDir;
  float c = cos(th), s = sin(th);
  vec2 p = mat2(c, -s, s, c) * vLocal.xz;                                              // spiralling ejecta arms
  float n = cnFbm(vec2(p.x * 0.11, p.y * 0.35) + vec2(0.0, h * 2.0 - uTime * 0.4) + uSeed);
  float lumps = cnFbm(vLocal.xz * 0.24 + vec2(uTime * 0.3 * uSpinDir, h * 4.0));
  float dens = n * 0.65 + lumps * 0.35;
  float a = uOpacity * smoothstep(0.30, 0.66, dens + 0.25 * (1.0 - h)) * (1.0 - smoothstep(0.55, 1.0, h));
  vec3 dirt = mix(vec3(0.24, 0.20, 0.16), vec3(0.46, 0.42, 0.37), lumps) * (0.6 + 0.6 * n) * uLight;
  if (a < 0.015) discard;
  gl_FragColor = linearToOutputTexel(vec4(dirt, a));
}`;

export function buildDebrisMaterial(seed = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSeed: { value: seed }, uSpinDir: { value: 1 }, uOpacity: { value: 0.55 }, uLight: { value: 1 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    vertexShader: `varying vec3 vLocal; void main(){ vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: DEBRIS_FRAG
  });
}

// bowl of churned dirt: wide at the ground, narrowing and thinning upward. Sits at y = 0.
export function createDebrisCloud(seed = 0, segments = 48) {
  const pts = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    pts.push(new THREE.Vector2(THREE.MathUtils.lerp(DEBRIS_R, 7, Math.pow(t, 0.7)) + 3.5 * Math.sin(Math.PI * t), t * DEBRIS_H));
  }
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, segments), buildDebrisMaterial(seed));
  mesh.renderOrder = 4;
  return mesh;
}
