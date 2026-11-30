import * as THREE from 'three';

export const GRASS_NOISE_GLSL = `
float gHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash21(i), gHash21(i + vec2(1.0, 0.0)), f.x),
             mix(gHash21(i + vec2(0.0, 1.0)), gHash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function makeNoise(seed) {
  const s = seed | 0;
  const h = (ix, iz) => {
    let n = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(s, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  };
  return (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = h(ix, iz), b = h(ix + 1, iz), c = h(ix, iz + 1), d = h(ix + 1, iz + 1);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
}

function distanceField(bin, w, h, cell) {
  const INF = 1e9, d = new Float32Array(w * h), D = Math.SQRT2;
  for (let i = 0; i < d.length; i++) d[i] = bin[i] ? 0 : INF;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let v = d[i];
    if (v === 0) continue;
    if (x > 0 && d[i - 1] + 1 < v) v = d[i - 1] + 1;
    if (y > 0) {
      if (d[i - w] + 1 < v) v = d[i - w] + 1;
      if (x > 0 && d[i - w - 1] + D < v) v = d[i - w - 1] + D;
      if (x < w - 1 && d[i - w + 1] + D < v) v = d[i - w + 1] + D;
    }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; let v = d[i];
    if (v === 0) continue;
    if (x < w - 1 && d[i + 1] + 1 < v) v = d[i + 1] + 1;
    if (y < h - 1) {
      if (d[i + w] + 1 < v) v = d[i + w] + 1;
      if (x < w - 1 && d[i + w + 1] + D < v) v = d[i + w + 1] + D;
      if (x > 0 && d[i + w - 1] + D < v) v = d[i + w - 1] + D;
    }
    d[i] = v;
  }
  for (let i = 0; i < d.length; i++) d[i] *= cell;
  return d;
}

export function createTerrain(deps) {
  const { renderer, WORLD_BOUNDS, LAKE, RIVER_HALF_WIDTH, RIVER_BANK_OFFSET, terrainDistanceToRiver, cityCenters = [] } = deps;
  // Optional wilderness ring around the baked world: no textures, no bake cost. A coarse ground mesh plus
  // analytic rolling hills that fade in from the baked edge (where the baked terrain is flat).
  const PLAY = deps.playBounds ?? null, RING_CELL = deps.ringCell ?? 48, RING_AMP = deps.ringAmplitude ?? 9;
  const HILL_AMP = deps.hillAmplitude ?? 3.0;
  const HILL_FALLOFF = deps.hillFalloff ?? 110;
  const GROUND_CELL = deps.groundCell ?? 16;
  const HCELL = 4, MCELL = 2, TILE_M = 28, GRASS_EDGE = 3.2;

  const minX = WORLD_BOUNDS.minX, minZ = WORLD_BOUNDS.minZ;
  const sizeX = WORLD_BOUNDS.maxX - minX, sizeZ = WORLD_BOUNDS.maxZ - minZ;
  const HW = Math.ceil(sizeX / HCELL) + 1, HH = Math.ceil(sizeZ / HCELL) + 1;
  const MW = Math.ceil(sizeX / MCELL) + 1, MH = Math.ceil(sizeZ / MCELL) + 1;

  let hill = null, baked = false, heightTex = null, maskTex = null, wildNoise = null;
  const shapes = [];

  // ---------------------------------------------------------------- height
  function carve(x, z) {
    const lr = Math.hypot((x - LAKE.centerX) / LAKE.radiusX, (z - LAKE.centerZ) / LAKE.radiusZ);
    if (lr < 0.82) return -4.5;
    if (lr < 1.12) { const t = clamp((lr - 0.82) / 0.3, 0, 1); return -4.5 * (1 - t * t * (3 - 2 * t)); }
    const rd = terrainDistanceToRiver(x, z);
    if (rd < RIVER_HALF_WIDTH - 8) return -4.5;
    if (rd < RIVER_BANK_OFFSET + 8) {
      const a = RIVER_HALF_WIDTH - 8, t = (rd - a) / (RIVER_BANK_OFFSET + 8 - a);
      return -4.5 * (1 - t * t * (3 - 2 * t));
    }
    return null;
  }
  function ringHeight(x, z) {
    const d = Math.max(minX - x, x - (minX + sizeX), minZ - z, z - (minZ + sizeZ));
    if (d <= 0 || !wildNoise) return 0;
    const f = wildNoise(x / 1400 + 5.3, z / 1400 + 2.9) * 0.6 + wildNoise(x / 520 + 3.1, z / 520 + 8.7) * 0.3 + wildNoise(x / 190 + 9.7, z / 190 + 31.9) * 0.1;
    return RING_AMP * Math.pow(Math.max(0, (f - 0.38) / 0.62), 1.15) * sstep(d, 0, 260);
  }
  function sampleHill(x, z) {
    if (!hill) return 0;
    if (x < minX || x > minX + sizeX || z < minZ || z > minZ + sizeZ) return ringHeight(x, z);
    let fx = (x - minX) / HCELL, fz = (z - minZ) / HCELL;
    fx = clamp(fx, 0, HW - 1.001); fz = clamp(fz, 0, HH - 1.001);
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * HW + ix;
    const a = hill[i], b = hill[i + 1], c = hill[i + HW], d = hill[i + HW + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }
  function heightAt(x, z) {
    const c = carve(x, z);
    return c !== null ? c : sampleHill(x, z);
  }

  function groundTint(x, z, height, jitter = true) {
    const n = 0.5 + 0.5 * (
      Math.sin(x * 0.0031 + 1.7) * Math.sin(z * 0.0027 + 0.4) * 0.55 +
      Math.sin(x * 0.011 + z * 0.008) * 0.3 +
      Math.sin(x * 0.027 - z * 0.021 + 2.1) * 0.15
    );
    let r = 0.84 + 0.26 * n, g = 1.05 - 0.09 * n, b = 0.82 + 0.05 * n;
    let city = Infinity;
    for (const c of cityCenters) city = Math.min(city, Math.hypot(x - c.centerX, z - c.centerZ));
    const lawn = (1 - sstep(city, 380, 620)) * 0.7;
    r += (0.88 - r) * lawn; g += (1.08 - g) * lawn; b += (0.84 - b) * lawn;
    if (height < -0.3) { r *= 0.82; g *= 0.82; b *= 0.82; }
    const crest = clamp(height / 2.5, 0, 1);
    r *= 1 + 0.06 * crest; g *= 1 + 0.02 * crest;
    if (jitter) {
      const hs = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
      const j = 0.97 + 0.06 * Math.abs(hs - Math.floor(hs));
      r *= j; g *= j; b *= j;
    }
    return [r, g, b];
  }

  // ---------------------------------------------------------------- textures
  function createGroundTexture() {
    const S = 1024, k = S / 512;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = S;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#6f7f4a';
    ctx.fillRect(0, 0, S, S);
    const patch = ['#665d43', '#897653', '#5c6042', '#687d45', '#7f914e', '#526d3e', '#8a9853', '#5e7542', '#74834b'];
    for (let i = 0; i < 700; i++) {
      const x = Math.random() * S, y = Math.random() * S, rot = Math.random() * Math.PI;
      const rx = (10 + Math.random() * 46) * k, ry = (6 + Math.random() * 26) * k;
      ctx.globalAlpha = 0.06 + Math.random() * 0.12;
      ctx.fillStyle = patch[Math.floor(Math.random() * patch.length)];
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        ctx.beginPath(); ctx.ellipse(x + ox, y + oy, rx, ry, rot, 0, Math.PI * 2); ctx.fill();
      }
    }
    for (let i = 0; i < 40000; i++) {
      ctx.globalAlpha = Math.random() * 0.2;
      ctx.fillStyle = patch[Math.floor(Math.random() * patch.length)];
      const s = Math.random() < 0.94 ? 1 : 2 + Math.floor(Math.random() * 3);
      ctx.fillRect(Math.random() * S, Math.random() * S, s * k, s * k);
    }
    const blades = ['#4f6d33', '#7a9446', '#8c9a52', '#5b7a3a', '#9a8c55'];
    ctx.lineCap = 'round'; ctx.lineWidth = 1.4;
    for (let i = 0; i < 20000; i++) {
      const x = Math.random() * S, y = Math.random() * S, len = (3 + Math.random() * 6) * k;
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.2;
      ctx.globalAlpha = 0.15 + Math.random() * 0.3;
      ctx.strokeStyle = blades[Math.floor(Math.random() * blades.length)];
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }
  function createDetailTexture() {
    const S = 256, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) {
      const v = (90 + Math.random() * 80) | 0, s = 1 + Math.random() * 2.5;
      g.globalAlpha = 0.35; g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(Math.random() * S, Math.random() * S, s, s);
    }
    g.lineCap = 'round'; g.lineWidth = 1; g.globalAlpha = 0.25;
    for (let i = 0; i < 2600; i++) {
      const x = Math.random() * S, y = Math.random() * S, a = -Math.PI / 2 + (Math.random() - 0.5) * 1.4, l = 3 + Math.random() * 7;
      const v = (Math.random() < 0.5 ? 60 + Math.random() * 50 : 170 + Math.random() * 60) | 0;
      g.strokeStyle = `rgb(${v},${v},${v})`;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke();
      }
    }
    g.globalAlpha = 1;
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }

  const groundTexture = createGroundTexture();
  const detailTexture = createDetailTexture();
  const groundMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, map: groundTexture, vertexColors: true, roughness: 0.56, metalness: 0.02 });

  function installGroundShader() {
    const m = groundMaterial;
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = (shader, r) => {
      prev.call(m, shader, r);
      shader.uniforms.uGroundDetail = { value: detailTexture };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec2 vGroundXZ;
uniform sampler2D uGroundDetail;
${GRASS_NOISE_GLSL}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 gp = vGroundXZ;
  float d1 = texture2D(uGroundDetail, gp * 0.37).r;
  float d2 = texture2D(uGroundDetail, gp * 0.061 + vec2(0.31, 0.77)).r;
  float d3 = texture2D(uGroundDetail, gp * 0.0123 + vec2(0.63, 0.19)).r;
  float macro = gNoise(gp * 0.006);
  float detail = (d1 - 0.5) * 0.50 + (d2 - 0.5) * 0.40 + (d3 - 0.5) * 0.35;
  diffuseColor.rgb *= 1.0 + detail;
  float dry = smoothstep(0.55, 0.85, macro);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.04, 0.72), dry * 0.6);
}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec2 bp = vGroundXZ * 0.37;
  float e = 0.012;
  float bx = texture2D(uGroundDetail, bp + vec2(e, 0.0)).r - texture2D(uGroundDetail, bp - vec2(e, 0.0)).r;
  float bz = texture2D(uGroundDetail, bp + vec2(0.0, e)).r - texture2D(uGroundDetail, bp - vec2(0.0, e)).r;
  normal = normalize(normal + (viewMatrix * vec4(-bx * 0.9, 0.0, -bz * 0.9, 0.0)).xyz);
}`);
    };
    m.customProgramCacheKey = () => prevKey.call(m) + '|terrainGround1';
    m.needsUpdate = true;
  }

  // ---------------------------------------------------------------- feature registration
  // opts.flat  : extra metres kept perfectly flat around the feature (hills)
  // opts.grass : extra metres kept free of grass around the feature (null = grass allowed)
  const addSegment = (ax, az, bx, bz, halfWidth, o = {}) => shapes.push({ t: 's', ax, az, bx, bz, r: halfWidth, flat: o.flat ?? 24, grass: o.grass ?? null });
  const addCircle = (x, z, r, o = {}) => shapes.push({ t: 's', ax: x, az: z, bx: x, bz: z, r, flat: o.flat ?? 24, grass: o.grass ?? null });
  const addRect = (cx, cz, hx, hz, rot, o = {}) => shapes.push({ t: 'r', cx, cz, hx, hz, rot, flat: o.flat ?? 24, grass: o.grass ?? null });

  function stampCapsule(bin, W, H, cell, ax, az, bx, bz, r) {
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - minX) / cell)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + r - minX) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - r - minZ) / cell)), j1 = Math.min(H - 1, Math.ceil((Math.max(az, bz) + r - minZ) / cell));
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, r2 = r * r;
    for (let j = j0; j <= j1; j++) {
      const z = minZ + j * cell, row = j * W;
      for (let i = i0; i <= i1; i++) {
        const x = minX + i * cell;
        let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - (ax + dx * t), ez = z - (az + dz * t);
        if (ex * ex + ez * ez <= r2) bin[row + i] = 1;
      }
    }
  }
  function stampRect(bin, W, H, cell, cx, cz, hx, hz, rot, m) {
    const c = Math.cos(rot), s = Math.sin(rot), ex = hx + m, ez = hz + m, rb = Math.hypot(ex, ez);
    const i0 = Math.max(0, Math.floor((cx - rb - minX) / cell)), i1 = Math.min(W - 1, Math.ceil((cx + rb - minX) / cell));
    const j0 = Math.max(0, Math.floor((cz - rb - minZ) / cell)), j1 = Math.min(H - 1, Math.ceil((cz + rb - minZ) / cell));
    for (let j = j0; j <= j1; j++) {
      const z = minZ + j * cell, row = j * W;
      for (let i = i0; i <= i1; i++) {
        const dx = minX + i * cell - cx, dz = z - cz;
        const lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (Math.abs(lx) <= ex && Math.abs(lz) <= ez) bin[row + i] = 1;
      }
    }
  }
  function stampShape(bin, W, H, cell, s, margin) {
    if (s.t === 's') stampCapsule(bin, W, H, cell, s.ax, s.az, s.bx, s.bz, s.r + margin);
    else stampRect(bin, W, H, cell, s.cx, s.cz, s.hx, s.hz, s.rot, margin);
  }

  // ---------------------------------------------------------------- bake
  function bake(seed) {
    const noise = makeNoise(seed);
    wildNoise = noise;
    const fbm = (x, z) => noise(x / 900, z / 900) * 0.55 + noise(x / 380 + 17.3, z / 380 + 4.1) * 0.30 + noise(x / 170 + 9.7, z / 170 + 31.9) * 0.15;

    const flatBin = new Uint8Array(HW * HH);
    for (const s of shapes) stampShape(flatBin, HW, HH, HCELL, s, s.flat);
    const flatDist = distanceField(flatBin, HW, HH, HCELL);

    hill = new Float32Array(HW * HH);
    for (let j = 0; j < HH; j++) {
      const z = minZ + j * HCELL;
      for (let i = 0; i < HW; i++) {
        const idx = j * HW + i, x = minX + i * HCELL;
        const fm = sstep(flatDist[idx], 0, HILL_FALLOFF);
        if (fm <= 0.001) continue;
        const lr = Math.hypot((x - LAKE.centerX) / LAKE.radiusX, (z - LAKE.centerZ) / LAKE.radiusZ);
        const lm = sstep(lr, 1.15, 1.7);
        if (lm <= 0.001) continue;
        const rm = sstep(terrainDistanceToRiver(x, z), RIVER_BANK_OFFSET + 10, RIVER_BANK_OFFSET + 100);
        const em = sstep(Math.min(x - minX, WORLD_BOUNDS.maxX - x, z - minZ, WORLD_BOUNDS.maxZ - z), 0, 150);
        const m = fm * lm * rm * em;
        if (m <= 0.001) continue;
        let s = Math.max(0, (fbm(x, z) - 0.40) / 0.60);
        hill[idx] = HILL_AMP * Math.pow(s, 1.2) * m;
      }
    }

    // height + tint texture (RGBA half float): R = height, GBA = ground tint
    const toH = THREE.DataUtils.toHalfFloat;
    const data = new Uint16Array(HW * HH * 4);
    for (let j = 0; j < HH; j++) {
      const z = minZ + j * HCELL;
      for (let i = 0; i < HW; i++) {
        const x = minX + i * HCELL, h = heightAt(x, z), t = groundTint(x, z, h, false), k = (j * HW + i) * 4;
        data[k] = toH(h); data[k + 1] = toH(t[0]); data[k + 2] = toH(t[1]); data[k + 3] = toH(t[2]);
      }
    }
    heightTex = new THREE.DataTexture(data, HW, HH, THREE.RGBAFormat, THREE.HalfFloatType);
    heightTex.minFilter = heightTex.magFilter = THREE.LinearFilter;
    heightTex.wrapS = heightTex.wrapT = THREE.ClampToEdgeWrapping;
    heightTex.generateMipmaps = false;
    heightTex.needsUpdate = true;

    // grass mask (R8, 2 m): 0 on roads/yards/buildings/water, 1 in open land
    const gBin = new Uint8Array(MW * MH);
    for (const s of shapes) if (s.grass !== null) stampShape(gBin, MW, MH, MCELL, s, s.grass);
    const gDist = distanceField(gBin, MW, MH, MCELL);
    const mask = new Uint8Array(MW * MH * 2);
    for (let j = 0; j < MH; j++) {
      const z = minZ + j * MCELL;
      for (let i = 0; i < MW; i++) {
        const idx = j * MW + i, x = minX + i * MCELL;
        let m = sstep(gDist[idx], 0, GRASS_EDGE);
        if (m > 0) {
          const lr = Math.hypot((x - LAKE.centerX) / LAKE.radiusX, (z - LAKE.centerZ) / LAKE.radiusZ);
          if (lr < 1.5 || terrainDistanceToRiver(x, z) < RIVER_BANK_OFFSET + 30) m *= sstep(heightAt(x, z), -1.0, -0.3);
        }
        mask[idx * 2] = Math.round(m * 255);
        mask[idx * 2 + 1] = Math.round(clamp(gDist[idx] / 40, 0, 1) * 255);
      }
    }
    maskTex = new THREE.DataTexture(mask, MW, MH, THREE.RGFormat, THREE.UnsignedByteType);
    maskTex.unpackAlignment = 1;
    maskTex.minFilter = maskTex.magFilter = THREE.LinearFilter;
    maskTex.wrapS = maskTex.wrapT = THREE.ClampToEdgeWrapping;
    maskTex.generateMipmaps = false;
    maskTex.needsUpdate = true;

    baked = true;
  }

  function buildGround(parent) {
    const nx = Math.ceil(sizeX / GROUND_CELL), nz = Math.ceil(sizeZ / GROUND_CELL);
    const dx = sizeX / nx, dz = sizeZ / nz, count = (nx + 1) * (nz + 1);
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2), col = new Float32Array(count * 3);
    const e = 3;
    let v = 0;
    for (let j = 0; j <= nz; j++) {
      const z = minZ + j * dz;
      for (let i = 0; i <= nx; i++, v++) {
        const x = minX + i * dx, h = heightAt(x, z);
        const hx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
        const hz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
        const nl = Math.hypot(hx, 1, hz);
        pos[v * 3] = x; pos[v * 3 + 1] = h; pos[v * 3 + 2] = z;
        nor[v * 3] = -hx / nl; nor[v * 3 + 1] = 1 / nl; nor[v * 3 + 2] = -hz / nl;
        uv[v * 2] = x / TILE_M; uv[v * 2 + 1] = z / TILE_M;
        const t = groundTint(x, z, h);
        col[v * 3] = t[0]; col[v * 3 + 1] = t[1]; col[v * 3 + 2] = t[2];
      }
    }
    const idx = new Uint32Array(nx * nz * 6);
    let k = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b;
      idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(geo, groundMaterial);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
    return mesh;
  }

  // four coarse strips around the baked ground, same material (wet / ground shader), one draw call
  function buildRing(parent) {
    if (!PLAY) return null;
    const x0 = minX, x1 = minX + sizeX, z0 = minZ, z1 = minZ + sizeZ;
    const strips = [[PLAY.minX, PLAY.maxX, PLAY.minZ, z0], [PLAY.minX, PLAY.maxX, z1, PLAY.maxZ], [PLAY.minX, x0, z0, z1], [x1, PLAY.maxX, z0, z1]];
    const pos = [], nor = [], uv = [], col = [], idx = [];
    const e = 3;
    for (const [ax, bx, az, bz] of strips) {
      const nx = Math.max(1, Math.ceil((bx - ax) / RING_CELL)), nz = Math.max(1, Math.ceil((bz - az) / RING_CELL));
      const dx = (bx - ax) / nx, dz = (bz - az) / nz, base = pos.length / 3;
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const x = ax + i * dx, z = az + j * dz, h = heightAt(x, z);
        const hx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), hz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
        const nl = Math.hypot(hx, 1, hz), t = groundTint(x, z, h);
        pos.push(x, h, z); nor.push(-hx / nl, 1 / nl, -hz / nl); uv.push(x / TILE_M, z / TILE_M); col.push(t[0], t[1], t[2]);
      }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const a = base + j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, groundMaterial);
    mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    parent.add(mesh);
    return mesh;
  }

  function getGrassData() {
    return {
      heightTex, maskTex,
      hInfo: new THREE.Vector4(minX, minZ, 1 / (HW * HCELL), 1 / (HH * HCELL)),
      hHalf: new THREE.Vector2(0.5 / HW, 0.5 / HH),
      mInfo: new THREE.Vector4(minX, minZ, 1 / (MW * MCELL), 1 / (MH * MCELL)),
      mHalf: new THREE.Vector2(0.5 / MW, 0.5 / MH),
      groundTex: groundTexture,
    };
  }

  return {
    heightAt, groundMaterial, groundTint,
    addSegment, addCircle, addRect,
    bake, buildGround, buildRing, installGroundShader, getGrassData,
    isBaked: () => baked
  };
}
