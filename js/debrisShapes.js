import * as THREE from 'three';

// Debris shape library for the rigid-body engine (farmDestruction.js).
// Every geometry is normalised to the [-1, 1] cube, so the engine's half-extent scaling and box inertia
// keep working unchanged:   box · plank (long axis = x, splintered ends) · shingle · siding · metal
//                           chunk (irregular concrete / brick / hay) · cyl (axis = y: logs, posts, pipes)
// Tinting comes from instance colours; the textures are near-white so the colour shows through.

const hash3 = (a, b, c) => {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
const key = (v) => Math.round(v * 40);

function canvasTexture(w, h, draw, repeat = false) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function plankGeometry() {
  const g = new THREE.BoxGeometry(2, 2, 2, 6, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Math.abs(x) > 0.999) {                                        // broken ends: slanted, jagged
      const s = Math.sign(x), h = hash3(s, key(y), key(z));
      p.setX(i, x - s * (0.04 + 0.42 * h) * (0.55 + 0.45 * Math.abs(y)) - s * 0.2 * Math.abs(z) * h);
    }
    p.setY(i, y + 0.06 * (1 - x * x));                                // slight bow
  }
  g.computeVertexNormals();
  return g;
}

function chunkGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position, v = new THREE.Vector3();
  let mx = 0, my = 0, mz = 0;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const k = 0.62 + 0.38 * hash3(key(v.x), key(v.y), key(v.z));
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y * 0.85, v.z);
    mx = Math.max(mx, Math.abs(v.x)); my = Math.max(my, Math.abs(v.y * 0.85)); mz = Math.max(mz, Math.abs(v.z));
  }
  g.scale(1 / mx, 1 / my, 1 / mz);                                    // fill the unit cube so box physics stays honest
  g.computeVertexNormals();
  return g;
}

export function createDebrisShapes() {
  const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05, ...o });

  const woodTex = canvasTexture(128, 32, (g, w, h) => {
    g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(120,120,120,${0.18 + Math.random() * 0.25})`;
      g.lineWidth = 0.6 + Math.random() * 1.4;
      g.beginPath(); const y = Math.random() * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + (Math.random() - 0.5) * 4, w * 0.7, y + (Math.random() - 0.5) * 4, w, y); g.stroke();
    }
  });
  const shingleTex = canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, w, h);
    const row = h / 8;
    for (let r = 0; r < 8; r++) {
      g.fillStyle = `rgba(0,0,0,${0.10 + 0.05 * (r % 2)})`; g.fillRect(0, r * row + row * 0.78, w, row * 0.22);
      g.strokeStyle = 'rgba(70,70,70,0.55)'; g.lineWidth = 1.2;
      for (let x = (r % 2) * 16; x < w; x += 32) { g.beginPath(); g.moveTo(x, r * row); g.lineTo(x, r * row + row * 0.78); g.stroke(); }
    }
  }, true);
  const sidingTex = canvasTexture(64, 128, (g, w, h) => {
    g.fillStyle = '#f6f6f6'; g.fillRect(0, 0, w, h);
    const lap = h / 8;
    for (let r = 0; r < 8; r++) {
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, r * lap + lap - 3, w, 3);
      g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(0, r * lap, w, 2);
    }
  });
  const metalTex = canvasTexture(128, 64, (g, w, h) => {
    for (let x = 0; x < w; x++) {
      const b = 0.68 + 0.32 * Math.sin(x / w * Math.PI * 2 * 8);
      g.fillStyle = `rgb(${Math.round(255 * b)},${Math.round(255 * b)},${Math.round(255 * b)})`; g.fillRect(x, 0, 1, h);
    }
    g.fillStyle = 'rgba(90,60,40,0.18)';
    for (let i = 0; i < 10; i++) g.fillRect(Math.random() * w, Math.random() * h, 3 + Math.random() * 12, 2 + Math.random() * 6);
  }, true);

  const brickTex = canvasTexture(128, 64, (g, w, h) => {
    g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, w, h);                       // mortar
    const rows = 4, bh = h / rows, bw = w / 3;
    for (let r = 0; r < rows; r++) for (let c = -1; c < 4; c++) {
      const x = c * bw + (r % 2 ? bw / 2 : 0), shade = 232 + Math.floor(Math.random() * 23);
      g.fillStyle = `rgb(${shade},${shade - 8},${shade - 14})`; g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4);
    }
  });
  const plate = () => new THREE.BoxGeometry(2, 2, 2);
  return {
    box:     { geo: new THREE.BoxGeometry(2, 2, 2), mat: mat({ roughness: 0.82, metalness: 0.12 }) },
    plank:   { geo: plankGeometry(), mat: mat({ map: woodTex, roughness: 0.9 }) },
    shingle: { geo: plate(), mat: mat({ map: shingleTex, roughness: 0.95 }) },
    siding:  { geo: plate(), mat: mat({ map: sidingTex, roughness: 0.75 }) },
    metal:   { geo: plate(), mat: mat({ map: metalTex, roughness: 0.45, metalness: 0.55 }) },
    chunk:   { geo: chunkGeometry(), mat: mat({ roughness: 0.95, metalness: 0 }) },
    brick:   { geo: new THREE.BoxGeometry(2, 2, 2), mat: mat({ map: brickTex, roughness: 0.92 }) },
    cyl:     { geo: new THREE.CylinderGeometry(1, 1, 2, 10, 1), mat: mat({ roughness: 0.85 }) }
  };
}

// share of the debris pool each shape may use
export const SHAPE_SHARE = { box: 0.14, plank: 0.25, shingle: 0.13, siding: 0.13, metal: 0.08, chunk: 0.14, brick: 0.07, cyl: 0.06 };
