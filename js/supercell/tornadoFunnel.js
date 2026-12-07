// tornadoFunnel.js - condensation funnel + debris cloud (v2-lite: same look, much cheaper shaders).
//
// Same public API as before: tornadoFog, createFunnelGeometry, buildFunnelMaterial, driveFunnel,
// buildDebrisMaterial, createDebrisCloud. No changes needed in main.js.
//
// What changed vs v2 (perf):
//   * funnel fragment: 4 fbm -> 2 fbm, alpha computed first and discarded BEFORE any lighting math
//   * funnel vertex: 2 fbm -> 1 fbm (+ cheap sin detail), no atan(), no inverse() (was per-vertex matrix inverse)
//   * debris fragment: 3 fbm -> 2 fbm; debris vertex: 2 fbm -> 1 fbm
//   * fewer pow() calls, lower default mesh density (rings 96->64, segments 72->48)

import * as THREE from 'three';
import { CLOUD_NOISE_GLSL, cloudNoiseUniform } from './cloudNoise.js';
const _hue = new THREE.Color(), _grey = new THREE.Color(0xe4e9ee);

// shared with main.js
export const tornadoFog = {
  uFogColor: { value: new THREE.Color(0x6d767d) },
  uFogAmt:   { value: 0 },
  uFogNear:  { value: 250 },
  uFogFar:   { value: 1500 }
};

export function createFunnelGeometry({ top = 35, bottom = 10, height = 125, flare = 0.22, rings = 64, segments = 48 } = {}) {
  const pts = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    let r = bottom + (top - bottom) * Math.pow(t, 1.85);                                   // concave trumpet
    r += top * flare * Math.pow(THREE.MathUtils.smoothstep(t, 0.8, 1.0), 2.0);            // flares into the wall cloud
    pts.push(new THREE.Vector2(r, (t - 0.5) * height));
  }
  return new THREE.LatheGeometry(pts, segments);
}

// ---------------------------------------------------------------- funnel shaders
const FUNNEL_VERT = `
uniform float uTime, uTurbulence, uTwist, uSeed, uSpinDir, uRope, uLean;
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

  // one fbm for the big lumps, cheap sin products for the medium detail
  float large = cnFbm(dr * 1.3 + vec2(h * 2.5, uTime * 0.18) + uSeed) - 0.5;
  float med   = sin(dr.x * 5.0 + h * 9.0 - uTime * 0.6) * sin(dr.y * 4.0 + h * 7.0 + uSeed) * 0.18;
  float turb = large * 0.7 + med * 0.35;

  // spiral ripples climbing the column: sin(A + 2*theta) expanded so no atan() is needed
  float A = h * 26.0 - uTime * 1.4 * uSpinDir;
  float ripple = sin(A) * (dr.x * dr.x - dr.y * dr.y) + cos(A) * (2.0 * dr.x * dr.y * uSpinDir);
  float ripAmt = 0.04 * (1.0 - uRope) * smoothstep(0.08, 0.5, h);

  float newR = max(radius * (1.0 + turb * uTurbulence * (1.0 + uRope * 0.8) + ripple * ripAmt), 0.05);

  float pin = smoothstep(0.0, 0.4, h) * (1.0 - 0.45 * h);                // tip stays on the ground, body sways
  float bend = (1.6 + uRope * 16.0) * pin;
  vec2 off = vec2(sin(h * 3.4 + uTime * 0.42 + uSeed), cos(h * 2.7 - uTime * 0.37 + uSeed * 0.7)) * bend;
  off += vec2(cos(uSeed), sin(uSeed)) * uLean * pow(h, 2.2) * 9.0;      // storm-shear lean, zero at the ground

  vec3 displaced = vec3(dir.x * newR + off.x, position.y + large * 1.0, dir.y * newR + off.y);
  vec4 wp = modelMatrix * vec4(displaced, 1.0);
  vDist = length(cameraPosition - wp.xyz);
  vNW = normalize(mat3(modelMatrix) * normal);                           // no inverse(): fine for uniform-ish scaling
  vVW = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FUNNEL_FRAG = `
uniform vec3 uColorTop, uColorBottom, uSunDir, uSunColor, uFogColor;
uniform float uTime, uSeed, uSpinDir, uBottomFrac, uOpacity, uDensity, uDebris, uLight, uFogAmt, uFogNear, uFogFar, uOpaque, uRope;
varying float vH, vDist; varying vec2 vDir; varying vec3 vNW, vVW;
${CLOUD_NOISE_GLSL}
void main(){
  float h = vH;
  vec2 q = vDir;

  // two noise samples: broad spiral bands, then fine lanes warped by the first
  float n1 = cnFbm(q * 2.0 + vec2(0.0, h * 5.0 - uTime * 0.5) + uSeed);
  float n2 = cnFbm(q * 6.0 + vec2(uTime * 0.8 * uSpinDir, h * 16.0) + n1 * 1.2);
  float dens = n1 * 0.6 + n2 * 0.4;

  vec3 N = normalize(vNW), V = normalize(vVW);
  float ndv = abs(dot(N, V));
  float core = sqrt(ndv);

  // alpha first, so culled pixels skip all the lighting below
  float tatter = (n2 - 0.5) * 0.30 * (1.0 - core);
  float body = smoothstep(0.20, 0.62, dens * 0.85 + core * 0.38 + tatter);
  float a = uOpaque > 0.5 ? 1.0 : min(body * 2.2, 1.0) * mix(0.8, 1.0, core) * uOpacity;
  a *= smoothstep(uBottomFrac, uBottomFrac + 0.10, h);                   // condensation retreats upward as it lifts
  a *= mix(0.6, 1.0, uDensity);
  a *= 0.78 + 0.22 * smoothstep(0.0, 0.06, h);                           // base melts into the debris cloud
  a *= mix(1.0, 0.82 + 0.18 * n1, uRope);                                // ropes are patchier
  if (a < 0.01) discard;

  // lighting: sun diffuse + sky ambient, darker thick centre, forward-scattered rim
  vec3 L = normalize(uSunDir);
  vec3 base = mix(uColorBottom, uColorTop, h);
  float diff = max(dot(N, L), 0.0);
  vec3 amb = mix(vec3(0.40, 0.44, 0.48), vec3(0.74, 0.79, 0.86), N.y * 0.5 + 0.5);
  vec3 col = base * (uSunColor * (0.30 + 0.55 * diff) + amb * 0.38);
  col *= mix(0.74, 1.0, 1.0 - ndv);
  float back = max(dot(-V, L), 0.0); back = back * back * back;
  col += uSunColor * base * back * (1.0 - core * 0.5) * 0.55;
  col *= mix(0.62, 1.08, n2);                                            // dark lanes between striations

  // lofted dirt darkens the lower funnel in swirling patches
  float debH = 1.0 - smoothstep(0.0, 0.46, h + (n1 - 0.5) * 0.18);
  float deb = debH * uDebris * smoothstep(0.15, 0.65, n1 + 0.30);
  vec3 dirt = mix(vec3(0.20, 0.16, 0.12), vec3(0.40, 0.34, 0.27), n2) * (0.7 + 0.6 * n2);
  col = mix(col, dirt, clamp(deb * 0.85 + debH * uDebris * 0.15, 0.0, 0.92));

  col *= uLight;
  float fogF = uFogAmt * smoothstep(uFogNear, uFogFar, vDist);
  col = mix(col, uFogColor, fogF * 0.9);
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}`;

// same opts as before: { colorTop, colorBottom, turbulence, twist, seed, opacity, opaque }
export function buildFunnelMaterial(opts) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCnTex: cloudNoiseUniform,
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
      uLean: { value: opts.lean ?? 1 },            // optional: 0 = perfectly vertical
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
  // big wedges stand straighter; weak/dying ones lean over more
  u.uLean.value = THREE.MathUtils.lerp(1.4, 0.5, THREE.MathUtils.smoothstep(size, 1.0, 4.0));
  if (sunDir) u.uSunDir.value.copy(sunDir);
  if (sunColor) {
    _hue.copy(sunColor); _hue.multiplyScalar(1 / Math.max(_hue.r, _hue.g, _hue.b, 1e-3));
    u.uSunColor.value.copy(_grey).lerp(_hue, 0.7);
  }
  if (tornado.tornadoDust) tornado.tornadoDust.material.uniforms.uLight.value = light;
}

// ---------------------------------------------------------------- ground debris cloud
const DEBRIS_H = 18, DEBRIS_R = 30;

const DEBRIS_VERT = `
uniform float uTime, uSeed, uSpinDir;
varying vec3 vLocal, vNW, vVW;
${CLOUD_NOISE_GLSL}
void main(){
  vec3 p = position;
  float h = clamp(p.y / ${DEBRIS_H.toFixed(1)}, 0.0, 1.0);
  vec2 d = normalize(p.xz + vec2(1e-4));
  float lump = cnFbm(p.xz * 0.09 + vec2(uTime * 0.25 * uSpinDir, h * 3.0) + uSeed) - 0.5;
  p.xz += d * lump * 10.0 * (0.35 + h);                                  // billowing, lumpy silhouette
  p.y  += lump * 3.5 * h;                                                // reuse the same sample for vertical wobble
  vLocal = p;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vNW = normalize(mat3(modelMatrix) * normal);
  vVW = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const DEBRIS_FRAG = `
uniform float uTime, uSeed, uSpinDir, uOpacity, uLight;
varying vec3 vLocal, vNW, vVW;
${CLOUD_NOISE_GLSL}
void main(){
  float r = length(vLocal.xz);
  float h = clamp(vLocal.y / ${DEBRIS_H.toFixed(1)}, 0.0, 1.0);
  vec3 N = normalize(vNW); vec3 V = normalize(vVW);
  if (dot(N, V) < 0.0) N = -N;
  float ndv = clamp(dot(N, V), 0.0, 1.0);

  float th = r * 0.12 - uTime * 1.5 * uSpinDir;                          // spiralling ejecta arms
  float c = cos(th), s = sin(th);
  vec2 p = mat2(c, -s, s, c) * vLocal.xz;
  float arms  = cnFbm(vec2(p.x * 0.11, p.y * 0.35) + vec2(0.0, h * 2.0 - uTime * 0.4) + uSeed);
  float lumps = cnFbm(vLocal.xz * 0.24 + vec2(uTime * 0.3 * uSpinDir, h * 4.0));
  float dens = arms * 0.65 + lumps * 0.35;

  float a = uOpacity * smoothstep(0.30, 0.66, dens + 0.28 * (1.0 - h)) * (1.0 - smoothstep(0.50, 1.0, h));
  a *= mix(0.45, 1.0, ndv);                                              // soft silhouette
  a *= 1.0 - smoothstep(0.7, 1.0, r / ${DEBRIS_R.toFixed(1)});          // feathered outer rim
  if (a < 0.015) discard;

  // dark churned base -> lighter wispy dust aloft
  vec3 dirt = mix(vec3(0.20, 0.16, 0.12), vec3(0.50, 0.46, 0.40), lumps);
  dirt = mix(dirt, vec3(0.58, 0.55, 0.50), smoothstep(0.3, 1.0, h) * 0.5);
  dirt *= (0.55 + 0.65 * arms) * mix(0.85, 1.1, 0.5 + 0.5 * N.y) * uLight;
  gl_FragColor = linearToOutputTexel(vec4(dirt, a));
}`;

export function buildDebrisMaterial(seed = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { uCnTex: cloudNoiseUniform, uTime: { value: 0 }, uSeed: { value: seed }, uSpinDir: { value: 1 }, uOpacity: { value: 0.6 }, uLight: { value: 1 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    vertexShader: DEBRIS_VERT, fragmentShader: DEBRIS_FRAG
  });
}

// bowl of churned dirt: wide skirt at the ground, bulging slightly, narrowing upward. Sits at y = 0.
export function createDebrisCloud(seed = 0, segments = 40) {
  const pts = [], n = 20;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector2(
      THREE.MathUtils.lerp(DEBRIS_R, 8, Math.pow(t, 0.65)) + 5 * Math.sin(Math.PI * Math.min(1, t * 1.3)),
      t * DEBRIS_H
    ));
  }
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, segments), buildDebrisMaterial(seed));
  mesh.renderOrder = 4;
  return mesh;
}