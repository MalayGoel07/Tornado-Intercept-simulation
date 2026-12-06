// cloudNoise.js - seamless 2D value-noise + fbm shared by cellcloudrig.js and tornadoFunnel.js
// The lattice is baked once into a small tiling texture, so one noise octave is a single (cached, hardware
// bilinear) texture fetch instead of 4 hashes + 3 mixes per octave. Three octaves keep cloud detail affordable.
import * as THREE from 'three';

const NOISE_SIZE = 256;

function buildNoiseTexture() {
  const data = new Uint16Array(NOISE_SIZE * NOISE_SIZE);
  let s = 0x9e3779b9;
  const rnd = () => {                      // fixed seed: the clouds look the same on every load
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
  for (let i = 0; i < data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(rnd());
  const tex = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RedFormat, THREE.HalfFloatType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Shared by every cloud material: `uCnTex: cloudNoiseUniform` (same object, so the texture is uploaded once).
export const cloudNoiseUniform = { value: buildNoiseTexture() };

export const CLOUD_NOISE_GLSL = `
uniform sampler2D uCnTex;
float cnNoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return texture2D(uCnTex, (i + f + 0.5) * ${(1 / NOISE_SIZE).toFixed(8)}).r;
}
float cnFbm(vec2 p){
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) { s += a * cnNoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; }
  return s;
}
`;
