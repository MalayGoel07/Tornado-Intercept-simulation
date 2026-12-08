// tornadoMenace.js - spiralling ground inflow (cloud-style, no particles) + ragged outer shroud.
import * as THREE from 'three';
import { buildFunnelMaterial, tornadoFog } from './tornadoFunnel.js';
import { CLOUD_NOISE_GLSL, cloudNoiseUniform } from './cloudNoise.js';

const VERT = `
uniform float uR, uReach, uLift, uBase;
varying vec2 vDir; varying float vT, vDist;
void main(){
  float t = uv.y; vT = t;                      // 0 = at the funnel, 1 = outer edge
  vDir = normalize(position.xz);
  float r = mix(uR * 0.9, uReach, t);
  float y = uBase + uLift * (1.0 - t) * (1.0 - t) * (1.0 - t);   // sweeps upward into the base
  vec4 wp = modelMatrix * vec4(vDir.x * r, y, vDir.y * r, 1.0);
  vDist = length(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = `
uniform float uTime, uSpin, uSeed, uOpacity, uLight, uFogAmt, uFogNear, uFogFar;
uniform vec3 uFogColor;
varying vec2 vDir; varying float vT, vDist;
${CLOUD_NOISE_GLSL}
void main(){
  vec2 d = normalize(vDir) * (0.12 + vT);
  float th = uSpin * (vT * 5.0 - uTime * 0.55);          // same spiral shear as the supercell shelf
  float c = cos(th), s = sin(th);
  vec2 p = mat2(c, -s, s, c) * d;
  float warp = cnFbm(d * 4.0 + uSeed + uTime * 0.12);
  float str  = cnFbm(vec2(p.x * 3.0, p.y * 8.0) + warp * 1.6 + uSeed);   // broad bands
  float fine = cnFbm(vec2(p.x * 8.0, p.y * 22.0) + warp * 3.0 - uSeed);  // thin wind lines
  float a = smoothstep(0.30, 0.68, str * 0.7 + fine * 0.3);
  a *= uOpacity * smoothstep(0.0, 0.06, vT) * pow(clamp(1.0 - vT, 0.0, 1.0), 1.2) * smoothstep(3.0, 30.0, vDist);
  if (a < 0.01) discard;
  vec3 col = mix(vec3(0.22, 0.18, 0.13), vec3(0.56, 0.52, 0.45), fine) * uLight;
  col = mix(col, uFogColor, uFogAmt * smoothstep(uFogNear, uFogFar, vDist) * 0.9);
  gl_FragColor = linearToOutputTexel(vec4(col, a));
}`;

function buildInflow(seed, { lift, base }) {
  const pts = [];
  for (let i = 0; i <= 24; i++) pts.push(new THREE.Vector2(1, i / 24));   // shader sets radius and height
  const uniforms = { uCnTex: cloudNoiseUniform, uSeed: { value: seed }, uLift: { value: lift }, uBase: { value: base } };
  for (const k of ['uTime', 'uSpin', 'uR', 'uReach', 'uOpacity', 'uLight']) uniforms[k] = { value: 0 };
  Object.assign(uniforms, tornadoFog);
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 96), new THREE.ShaderMaterial({
    uniforms, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}

function buildShroud(funnel) {
  const material = buildFunnelMaterial({ colorTop: 0x3a424a, colorBottom: 0x2b2a27, turbulence: 1.0, twist: 5.5, seed: funnel.material.uniforms.uSeed.value, opacity: 0.4 });
  const shroud = new THREE.Mesh(funnel.geometry, material);
  shroud.scale.set(1.3, 1, 1.3);
  funnel.add(shroud);
  return shroud;
}

// near layers hug the funnel; wide layers are the large rotating wind field
const LAYERS = [
  { lift: 12, base: 2.0, span: 2.5, extra: 140, opacity: 0.7 },
  { lift: 4,  base: 1.2, span: 4.0, extra: 450, opacity: 0.85 },
  { lift: 45, base: 3.0, span: 2.5, extra: 140, opacity: 0.55 },
  { lift: 14, base: 7.0, span: 3.5, extra: 360, opacity: 0.4 }
];

// sub-vortices get a scaled-down version: reach follows their own size, not the parent's wide field
const SUB_LAYERS = [
  { lift: 8,  base: 1.6, span: 5, extra: 30, opacity: 0.75 },
  { lift: 22, base: 2.5, span: 3, extra: 18, opacity: 0.5 }
];

function createFx(funnel, configs, mobile, parent) {
  const seed = funnel.material.uniforms.uSeed.value;
  const layers = configs.map((cfg, i) => buildInflow(seed + i * 17, cfg));
  parent.add(...layers);                      // disposed together with the tornado group
  return { configs, layers, shroud: mobile ? null : buildShroud(funnel) };
}

function updateFx(fx, tornado, funnel, { R, spin, cloud, ground, light }) {
  const g = tornado.group.scale, base = funnel.material.uniforms;
  for (const [i, m] of fx.layers.entries()) {
    const cfg = fx.configs[i];
    m.scale.set(1 / g.x, 1 / g.y, 1 / g.z);   // cancel group scale -> metres
    m.position.set(funnel.position.x, 0, funnel.position.z);
    const u = m.material.uniforms;
    u.uTime.value = tornado.age; u.uSpin.value = spin;
    u.uR.value = R; u.uReach.value = R * cfg.span + cfg.extra;
    u.uOpacity.value = cfg.opacity * ground; u.uLight.value = light;
  }
  if (fx.shroud) {
    const s = fx.shroud.material.uniforms;
    s.uTime.value = tornado.age * 1.8; s.uSpinDir.value = base.uSpinDir.value;
    s.uBottomFrac.value = base.uBottomFrac.value; s.uOpacity.value = 0.45 * cloud;
    s.uLean.value = base.uLean.value; s.uRope.value = base.uRope.value;
    s.uLight.value = light; s.uSunDir.value.copy(base.uSunDir.value);
  }
}

// call once per frame, after driveFunnel()
export function updateTornadoMenace(tornado, dt, { cloud, ground, light, mobile }) {
  const g = tornado.group.scale, f = tornado.funnel;
  tornado.menace ??= createFx(f, LAYERS.slice(0, mobile ? 2 : 4), mobile, tornado.group);
  updateFx(tornado.menace, tornado, f, {
    R: (tornado.visualWidth ?? 20 * g.x) / 2, spin: tornado.spinDirection, cloud, ground, light
  });

  for (const v of tornado.subVortices ?? []) {
    if (!v.menace) {
      v.menace = createFx(v.funnel, SUB_LAYERS.slice(0, mobile ? 1 : 2), mobile, tornado.group);
      v.funnel.material.uniforms.uColorTop.value.set(0x49535c);      // same darker tone as the main funnel
      v.funnel.material.uniforms.uColorBottom.value.set(0x2d3233);
    }
    const sub = v.funnel.material.uniforms;
    sub.uLight.value = light;
    const k = Math.min(1, sub.uOpacity.value / 0.65);                // weak sub-vortices get weaker effects
    updateFx(v.menace, tornado, v.funnel, {
      R: 1.4 * v.funnel.scale.x * g.x, spin: v.spinDirectionSelf,
      cloud: cloud * k, ground: ground * k, light
    });
  }
}