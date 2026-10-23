// cloudNoise.js - seamless 2D value-noise + fbm shared by cellcloudrig.js and tornadoFunnel.js
export const CLOUD_NOISE_GLSL = `
float cnHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float cnNoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cnHash(i), cnHash(i + vec2(1.0, 0.0)), f.x),
             mix(cnHash(i + vec2(0.0, 1.0)), cnHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cnFbm(vec2 p){
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * cnNoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; }
  return s;
}
`;