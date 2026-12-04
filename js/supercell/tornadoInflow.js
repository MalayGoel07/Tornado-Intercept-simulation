// tornadoInflow.js - ground-level wind veil showing the tornado pulling air in from its surroundings.
//
// Not particles: one low "bowl" mesh around the tornado (lathe, wide and flat at the outside, curving up toward the
// funnel base) with a soft noise shader in the same style as the supercell cloud layers. The shader draws streaky
// arms that spiral inward in the funnel's own rotation direction and flow toward the core, speeding up near it.
//   - fades in the distance: full strength near the tornado, gone when the camera is ~3.4 radii away
//     (and the mesh is hidden completely beyond that, so it costs nothing when far)
//   - fades out right in front of the camera so it never becomes a wall in your face
//   - strength follows the tornado's touchdown / lifecycle, like the ground dust
// Needs cloudNoise.js (the baked noise texture) for cnFbm.
import * as THREE from 'three';
import { CLOUD_NOISE_GLSL, cloudNoiseUniform } from './cloudNoise.js';

const R_OUT = 34.0;   // local units (the tornado group is scaled 3*size horizontally, size vertically)
const R_IN = 6.0;

const VERT = /* glsl */`
varying float vR;
varying float vAng;
varying vec3 vWorld;
void main() {
  vR = length(position.xz);
  vAng = atan(position.z, position.x);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */`
${CLOUD_NOISE_GLSL}
uniform float uTime, uSpin, uStrength, uFade, uLight;
varying float vR;
varying float vAng;
varying vec3 vWorld;
const float R_OUT = ${R_OUT.toFixed(1)};
const float R_IN = ${R_IN.toFixed(1)};
void main() {
  float rn = clamp((vR - R_IN) / (R_OUT - R_IN), 0.0, 1.0);          // 0 at the core, 1 at the outer edge
  // Spiral: minus uSpin * log(r) makes each arm wind inward in the funnel's rotation direction.
  float a = vAng - uSpin * log(max(vR, 1.0)) * 1.6;
  vec2 ring = vec2(cos(a), sin(a));                                   // seamless around the circle
  // Flow inward: the pattern slides toward smaller radius, faster near the core.
  float flow = vR * 0.075 + uTime * (0.32 + 0.5 * (1.0 - rn));
  float n1 = cnFbm(ring * 3.4 + vec2(flow, -flow * 0.6));
  float n2 = cnFbm(ring * 7.5 + vec2(flow * 1.7 + 4.3, -flow * 1.1));
  float streak = smoothstep(0.40, 0.78, n1) * 0.65 + smoothstep(0.45, 0.80, n2) * 0.45;
  float env = (1.0 - smoothstep(0.50, 1.0, rn)) * smoothstep(0.0, 0.16, rn);
  float camDist = distance(vWorld, cameraPosition);
  float nearFade = smoothstep(3.0, 16.0, camDist);
  float alpha = streak * env * nearFade * uFade * uStrength * 0.42;
  if (alpha < 0.004) discard;
  vec3 col = mix(vec3(0.58, 0.55, 0.50), vec3(0.80, 0.78, 0.74), n2) * uLight;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createTornadoInflow({ segments = 64 } = {}) {
  const pts = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;                                   // 0 outer ... 1 core
    pts.push(new THREE.Vector2(
      THREE.MathUtils.lerp(R_OUT, R_IN, Math.pow(t, 0.85)),
      0.5 + 12.0 * Math.pow(t, 2.4)                    // flat outside, curving up toward the funnel base
    ));
  }
  const geometry = new THREE.LatheGeometry(pts, segments);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uCnTex: cloudNoiseUniform,
      uTime: { value: 0 }, uSpin: { value: 1 }, uStrength: { value: 0 }, uFade: { value: 1 }, uLight: { value: 1 }
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 3;                                // just before the funnel and dust (4)
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.userData.noAO = true;

  // age: seconds, spin: +/-1, strength: 0..1 lifecycle, light: night/lightning factor,
  // camDist: metres from camera to the tornado, worldRadius: world size of this effect (R_OUT * group scale)
  function update(age, spin, strength, light, camDist, worldRadius) {
    const fade = 1 - THREE.MathUtils.smoothstep(camDist, worldRadius * 1.2, worldRadius * 3.4);
    const u = material.uniforms;
    u.uTime.value = age; u.uSpin.value = spin; u.uStrength.value = strength; u.uLight.value = light; u.uFade.value = fade;
    mesh.visible = strength * fade > 0.01;
  }
  return { mesh, update };
}
