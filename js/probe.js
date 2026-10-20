import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const M = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
const add = (p, g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  p.add(o);
  return o;
};
const cyl = (rt, rb, h, s = 10) => new THREE.CylinderGeometry(rt, rb, h, s);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const sph = (r, s = 10) => new THREE.SphereGeometry(r, s, s);
const tor = (r, t, a = 8, b = 24) => new THREE.TorusGeometry(r, t, a, b);
const grp = (p, x = 0, y = 0, z = 0) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  p.add(g);
  return g;
};
const RED = () => M(0xff2222, 0.5, 0.3, { emissive: 0xff0000, emissiveIntensity: 2 });
const PI2 = Math.PI / 2;

function dot1(p, { core }) {
  const dark = M(0x11161a, 0.65, 0.35);
  const sensor = M(core ? 0x35ff88 : 0x777f86, 0.5, 0.35, { emissive: core ? 0x20ff70 : 0x111111, emissiveIntensity: core ? 2.5 : 0.5 });
  const red = RED(), frame = M(0xf0b900, 0.45, 0.38), fd = M(0x242729, 0.65, 0.3), tank = M(0x8d9294, 0.4, 0.45);
  add(p, cyl(0.62, 0.72, 0.2, 12), dark, 0, 0.1, 0);
  add(p, cyl(0.43, 0.5, 0.95, 14), tank, 0, 0.65, 0);
  add(p, cyl(0.45, 0.45, 0.12, 14), tank, 0, 1.16, 0);
  add(p, cyl(0.5, 0.5, 0.1, 14), fd, 0, 0.17, 0);
  for (const x of [-0.58, 0.58]) for (const z of [-0.48, 0.48]) {
    add(p, box(0.1, 1.15, 0.1), frame, x, 0.62, z);
    add(p, box(0.28, 0.08, 0.28), fd, x, 0.06, z);
  }
  for (const z of [-0.48, 0.48]) add(p, box(1.25, 0.1, 0.1), frame, 0, 1.12, z);
  for (const x of [-0.58, 0.58]) {
    add(p, box(0.1, 0.1, 0.96), frame, x, 1.12, 0);
    add(p, box(0.1, 0.1, 1), frame, x, 1.55, 0);
  }
  add(p, box(1.3, 0.1, 0.1), frame, 0, 1.55, 0);
  add(p, cyl(0.055, 0.07, 1.65), fd, 0, 2.05, 0);
  const scanner = grp(p, 0, 2.82, 0);
  add(scanner, box(1.55, 0.09, 0.09), fd);
  add(scanner, sph(0.1), sensor);
  for (const x of [-0.65, 0.65]) {
    add(scanner, box(0.28, 0.06, 0.06), fd, x > 0 ? x - 0.14 : x + 0.14, 0, 0);
    add(scanner, sph(0.11), sensor, x, 0, 0);
  }
  const sideSensorGroup = grp(p, 0, 2.38, 0);
  add(sideSensorGroup, box(1.25, 0.08, 0.08), fd);
  for (const x of [-0.52, 0.52]) add(sideSensorGroup, cyl(0.12, 0.12, 0.14, 12), sensor, x, 0, 0, 0, 0, PI2);
  add(p, cyl(0.035, 0.035, 0.65, 8), fd, 0, 3.42, 0);
  const antennaTip = add(p, sph(0.08), red, 0, 3.78, 0);
  add(p, box(0.3, 0.42, 0.28), sensor, 0.58, 1.55, 0.35);
  add(p, cyl(0.18, 0.2, 0.65, 12), tank, 0.65, 0.72, 0.56);
  add(p, cyl(0.2, 0.2, 0.06, 12), fd, 0.65, 1.08, 0.56);
  add(p, box(0.22, 0.28, 0.22), sensor, 0, 0.78, -0.52);
  Object.assign(p.userData, { scanner, sideSensorGroup, antennaTip });
}

function dot5(p) {
  const dark = M(0x11161a, 0.65, 0.35), red = RED(), rf = M(0xb5121b, 0.5, 0.32), rb = M(0xd21f26, 0.18, 0.42);
  const silver = M(0xbfc3c4, 0.72, 0.28), black = M(0x151719, 0.65, 0.3), white = M(0xe4e5e3, 0.15, 0.5);
  add(p, cyl(0.58, 0.68, 0.2, 12), dark, 0, 0.1, 0);
  add(p, cyl(0.43, 0.5, 0.92, 16), rb, 0, 0.62, 0);
  add(p, cyl(0.5, 0.5, 0.1, 16), rf, 0, 1.11, 0);
  add(p, tor(0.44, 0.055), white, 0, 0.3, 0, PI2, 0, 0);
  add(p, tor(0.46, 0.055), white, 0, 0.98, 0, PI2, 0, 0);
  for (const x of [-0.62, 0.62]) {
    for (const z of [-0.48, 0.48]) {
      add(p, box(0.1, 1.15, 0.1), rf, x, 0.62, z);
      add(p, box(0.27, 0.08, 0.27), black, x, 0.06, z);
    }
    add(p, box(0.1, 0.1, 1), rf, x, 1.12, 0);
  }
  for (const z of [-0.48, 0.48]) add(p, box(1.34, 0.1, 0.1), rf, 0, 1.12, z);
  add(p, box(0.28, 0.4, 0.24), white, 0.55, 1.45, 0.28);
  add(p, cyl(0.08, 0.08, 0.06, 10), black, 0.55, 1.68, 0.28);
  add(p, cyl(0.045, 0.06, 1.85), black, 0, 2.05, 0);
  add(p, box(0.06, 1.05, 0.06), black, -0.18, 1.8, 0, 0, 0, -0.18);
  add(p, box(0.06, 1.05, 0.06), black, 0.18, 1.8, 0, 0, 0, 0.18);
  const scanner = grp(p, 0, 2.9, 0);
  add(scanner, box(1.75, 0.08, 0.08), black);
  add(scanner, sph(0.1), silver);
  for (const x of [-0.78, 0.78]) {
    add(scanner, box(0.3, 0.055, 0.055), black, x > 0 ? x - 0.15 : x + 0.15, 0, 0);
    add(scanner, sph(0.105), black, x, 0, 0);
  }
  const windVane = grp(p, 0, 3.28, 0);
  add(windVane, box(1.35, 0.055, 0.055), black);
  add(windVane, sph(0.09), silver);
  add(windVane, box(0.42, 0.3, 0.045), black, 0.55, 0.1, 0);
  add(windVane, sph(0.08), black, -0.62, 0, 0);
  const lowerScanner = grp(p, 0, 2.48, 0);
  add(lowerScanner, box(1.3, 0.07, 0.07), black);
  for (const x of [-0.55, 0.55]) add(lowerScanner, cyl(0.1, 0.1, 0.13, 10), silver, x, 0, 0, 0, 0, PI2);
  add(p, cyl(0.025, 0.025, 0.55, 8), black, 0, 3.72, 0);
  const antennaTip = add(p, sph(0.075), red, 0, 4.02, 0);
  const fan = grp(p, 0, 2.9, 0.02);
  add(fan, sph(0.09), silver);
  for (let i = 0; i < 3; i++) add(fan, box(0.62, 0.045, 0.08), black, 0.31, 0, 0, 0, 0, i * Math.PI * 2 / 3);
  Object.assign(p.userData, { fan, scanner, windVane, lowerScanner, antennaTip });
}

const plateTex = (() => {
  let t;
  return () => {
    if (t) return t;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#d8561a';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      g.globalAlpha = Math.random() * 0.18;
      g.fillStyle = Math.random() < 0.5 ? '#6b3a1c' : '#f09a5a';
      g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
    const gr = g.createLinearGradient(0, 120, 0, 256);
    gr.addColorStop(0, 'rgba(120,90,60,0)');
    gr.addColorStop(1, 'rgba(120,90,60,0.7)');
    g.globalAlpha = 1;
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
})();

const batch = (p) => {
  const map = new Map(), E = new THREE.Euler(), X = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), D = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
  const push = (g, m) => (map.get(m) || map.set(m, []).get(m)).push(g);
  return {
    a(g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
      g.applyMatrix4(X.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), ONE));
      push(g, m);
    },
    bar(a, b, r, m, s = 6) {
      D.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const len = D.length();
      if (len < 1e-3) return;
      const g = cyl(r, r, len, s);
      g.applyMatrix4(X.compose(V.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), Q.setFromUnitVectors(UP, D.normalize()), ONE));
      push(g, m);
    },
    flush() {
      for (const [m, l] of map) {
        const g = mergeGeometries(l);
        l.forEach((x) => x.dispose());
        if (g) p.add(new THREE.Mesh(g, m));
      }
      map.clear();
    }
  };
};

function twistX(p, { core }) {
  const blk = M(0x14171a, 0.5, 0.45), white = M(0xe8eaea, 0.15, 0.5), copper = M(0xb5683a, 0.85, 0.32), steel = M(0x9aa1a6, 0.9, 0.3);
  const can = M(0xe0480f, 0.3, 0.45), dark = M(0x23282c, 0.7, 0.4), led = M(0xff2222, 0.5, 0.3, { emissive: 0xff0000, emissiveIntensity: 2 });
  const lens = M(core ? 0x35ff88 : 0x777f86, 0.5, 0.35, { emissive: core ? 0x20ff70 : 0x111111, emissiveIntensity: core ? 2.5 : 0.5 });
  const orange = new THREE.MeshStandardMaterial({ map: plateTex(), metalness: 0.25, roughness: 0.5, side: THREE.DoubleSide });
  const b = batch(p), R = 1.3, H = 0.34, Y0 = 0.03, AP = [0, Y0 + H, 0];
  const C = [[R, 0], [0, R], [-R, 0], [0, -R]];
  b.a(new THREE.ConeGeometry(R, H, 4, 1, true), orange, 0, Y0 + H / 2, 0);
  C.forEach(([x, z], i) => {
    b.bar(AP, [x, Y0, z], 0.016, dark, 6);
    const n = C[(i + 1) % 4];
    b.bar([x, Y0, z], [n[0], Y0, n[1]], 0.02, dark, 6);
    for (const t of [0.25, 0.5, 0.75]) b.a(cyl(0.022, 0.022, 0.012, 6), steel, (x + (n[0] - x) * t) * 0.97, Y0 + 0.03, (z + (n[1] - z) * t) * 0.97);
    b.a(box(0.18, 0.05, 0.12), dark, x * 1.02, 0.06, z * 1.02, 0, x ? 0 : PI2, 0);
    b.a(tor(0.05, 0.012, 6, 12), steel, x * 1.08, 0.08, z * 1.08, PI2, 0, 0);
  });
  b.a(cyl(0.14, 0.17, 0.05, 16), blk, 0, Y0 + H + 0.01, 0);
  b.a(cyl(0.08, 0.1, 0.22, 12), blk, 0, Y0 + H + 0.12, 0);
  b.a(cyl(0.045, 0.045, 3.2, 12), blk, 0, 1.95, 0);

  b.a(cyl(0.075, 0.075, 0.3, 16), white, 0, 3.62, 0);
  b.a(cyl(0.08, 0.08, 0.03, 16), blk, 0, 3.45, 0);
  b.a(sph(0.075, 12), white, 0, 3.77, 0);
  const antennaTip = add(p, sph(0.032, 8), led, 0, 3.86, 0);

  b.a(cyl(0.045, 0.045, 1.1, 10), blk, 0, 3.3, 0, 0, 0, PI2);
  b.a(cyl(0.03, 0.03, 0.45, 8), copper, -0.775, 3.3, 0, 0, 0, PI2);
  b.a(cyl(0.03, 0.03, 0.42, 8), blk, -1, 3.42, 0);
  b.a(sph(0.04, 8), copper, -1, 3.3, 0);
  b.a(cyl(0.065, 0.065, 0.22, 14), white, 0, 3.3, 0, PI2, 0, 0);
  b.a(cyl(0.05, 0.05, 0.02, 12), blk, 0, 3.3, 0.115, PI2, 0, 0);
  b.a(sph(0.02, 8), lens, 0, 3.3, 0.125);
  b.a(cyl(0.055, 0.055, 0.1, 12), white, 0.58, 3.3, 0, 0, 0, PI2);
  b.a(cyl(0.012, 0.012, 0.95, 6), blk, 0.2, 2.78, 0);
  b.a(box(0.16, 0.025, 0.025), blk, 0.2, 3.26, 0);
  b.bar([0.045, 2.5, 0], [0.2, 2.5, 0], 0.01, blk, 5);
  const scanner = grp(p, -1, 3.68, 0);
  add(scanner, cyl(0.12, 0.12, 0.025, 16), blk, 0, 0.05, 0);
  add(scanner, cyl(0.07, 0.07, 0.08, 12), blk, 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    add(scanner, cyl(0.008, 0.008, 0.12, 4), steel, Math.cos(a) * 0.09, -0.04, Math.sin(a) * 0.09);
  }

  b.a(cyl(0.045, 0.045, 0.95, 10), blk, 0.475, 2, 0, 0, 0, PI2);
  b.a(cyl(0.032, 0.032, 0.7, 10), white, -0.5, 2, 0, 0, 0, PI2);
  b.a(cyl(0.062, 0.062, 0.2, 12), white, 0.1, 2, 0, 0, 0, PI2);
  for (const x of [-0.3, -0.7]) b.a(cyl(0.052, 0.052, 0.03, 10), blk, x, 2, 0, 0, 0, PI2);
  const hold = grp(p, -0.86, 2, 0);
  hold.rotation.z = PI2;
  const fan = grp(hold);
  add(fan, cyl(0.045, 0.045, 0.08, 10), blk);
  add(fan, new THREE.ConeGeometry(0.04, 0.1, 8), white, 0, 0.09, 0);
  for (let i = 0; i < 3; i++) {
    const g = grp(fan);
    g.rotation.y = i * Math.PI * 2 / 3;
    add(g, box(0.3, 0.012, 0.07), blk, 0.17, 0, 0, 0.35, 0, 0);
  }
  b.a(box(0.42, 0.03, 0.1), dark, 1.1, 2.17, 0);
  b.a(cyl(0.035, 0.035, 0.1, 8), blk, 0.97, 2.1, 0);
  for (const x of [1.02, 1.18]) {
    b.a(cyl(0.075, 0.075, 0.3, 14), can, x, 2, 0);
    for (const s of [-1, 1]) b.a(cyl(0.08, 0.08, 0.03, 14), dark, x, 2 + s * 0.165, 0);
    b.a(tor(0.077, 0.008, 6, 14), steel, x, 2, 0, PI2, 0, 0);
  }

  b.a(cyl(0.09, 0.09, 0.52, 16), white, 0, 1.3, 0);
  for (const y of [1.07, 1.3, 1.53]) b.a(cyl(0.094, 0.094, 0.03, 16), blk, 0, y, 0);
  b.a(cyl(0.045, 0.045, 1, 10), blk, 0, 1.12, 0, 0, 0, PI2);
  b.a(cyl(0.03, 0.03, 0.4, 8), copper, -0.7, 1.12, 0, 0, 0, PI2);
  b.a(cyl(0.03, 0.03, 0.25, 8), blk, -0.9, 1.25, 0);
  b.a(cyl(0.06, 0.06, 0.08, 12), blk, -0.9, 1.34, 0);
  b.a(cyl(0.09, 0.09, 0.025, 14), blk, -0.9, 1.4, 0);
  b.a(cyl(0.05, 0.05, 0.06, 10), blk, 0.52, 1.12, 0, 0, 0, PI2);
  b.flush();
  Object.assign(p.userData, { fan, scanner, antennaTip });
}

function radar(p) {
  const house = M(0x444444, 0.6, 0.35), dish = M(0x888888, 0.5, 0.3), dark = M(0x1a1d20, 0.75, 0.32);
  const sensor = new THREE.MeshStandardMaterial({ color: 0x55ffff, emissive: 0x00ffff, emissiveIntensity: 2 });
  const red = RED(), d = THREE.MathUtils.degToRad(120);
  add(p, cyl(0.55, 0.7, 0.28, 16), dark, 0, 0.14, 0);
  add(p, cyl(0.38, 0.48, 0.55, 12), house, 0, 0.55, 0);
  const radarGroup = grp(p, 0, 0.75, 0);
  radarGroup.name = 'radarDishGroup';
  add(radarGroup, cyl(0.3, 0.3, 0.18, 12), dark, 0, 0.1, 0);
  add(radarGroup, cyl(0.07, 0.09, 0.75, 8), dark, 0, 0.52, 0);
  for (const x of [-0.3, 0.3]) add(radarGroup, box(0.1, 0.4, 0.14), dark, x, 0.9, 0);
  add(radarGroup, cyl(0.045, 0.045, 0.7, 8), dark, 0, 0.9, 0, 0, 0, PI2);
  add(radarGroup, cyl(0.72, 0.72, 0.1, 20), dish, 0, 1.05, -0.2, d, 0, 0);
  add(radarGroup, tor(0.72, 0.045, 6, 20), house, 0, 1.05, -0.2, d, 0, 0);
  add(radarGroup, cyl(0.035, 0.035, 0.55, 8), dark, 0, 1.3, -0.48, d, 0, 0);
  add(radarGroup, new THREE.ConeGeometry(0.1, 0.2, 10), house, 0, 1.48, -0.62, d, 0, 0);
  for (const s of [-1, 1]) add(radarGroup, cyl(0.025, 0.025, 0.65, 6), dark, s * 0.25, 1.08, -0.35, d, 0, s * THREE.MathUtils.degToRad(12));
  const statusLight = add(p, sph(0.08, 8), sensor, 0, 0.72, -0.4);
  add(p, cyl(0.025, 0.035, 0.65, 8), dark, -0.28, 1.15, 0);
  const antennaTip = add(p, sph(0.06, 8), red, -0.28, 1.5, 0);
  Object.assign(p.userData, { radarGroup, statusLight, antennaTip });
}

const BUILDERS = { dot1, dot5, twistX, radar };

export const PROBE_TYPE_IDS = Object.keys(BUILDERS);

export function buildProbe(type, opts = {}) {
  const p = new THREE.Group();
  (BUILDERS[type] || dot1)(p, { core: !!opts.core });
  return p;
}