import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { addParkedSedan } from './parkedSedan.js';

// =====================================================================================
//  MERIDIAN INDUSTRIAL WORKS - full replacement for the old factory layout in main.js
//  Linked via: import { createIndustrialArea } from './industrial.js'
//  All scene helpers are injected through `deps` to avoid globals / circular imports.
// =====================================================================================
export function createIndustrialArea(center, deps) {
  const { scene, structures, RIVER_BRIDGE, createBatcher, labTex, labTiledBox,
    createSurfaceTexture, createLabPanelTexture, createSeededRandom, createTowerBeacon,
    labFenceMeshMat, labFenceMetalMat, lampPoleMaterial, lampGlowMaterial,
    labTireMat, labCarPaints, labConcreteRoundMat, litWindowMaterial,
    labFoliageMat, labFlagMat, staticWorld } = deps;
  const cx = center.x, cz = center.z, PI = Math.PI;
  const rnd = createSeededRandom(7741);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
  const _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0), _fwd = new THREE.Vector3(0, 0, 1);
  const M = (x, y, z, rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_e.set(rx, ry, rz)), _one);

  // access road: (1450, bridge z) -> yard centre.  K = x-shift per metre of z
  const K = (cx - 1450) / (cz - RIVER_BRIDGE.z);
  const roadYaw = Math.atan(K);
  const roadX = (z) => K * z;
  const FENCE_X = 108, FENCE_Z = 88;
  const GATE_X = roadX(FENCE_Z);

  // ------------------------------------------------------------------ textures
  const ctex = (w, h, draw, repeat = true) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    return labTex(c, repeat);
  };
  const corrTex = (base) => ctex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 32; i++) {
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(i * 8, 0, 3, h);
      g.fillStyle = 'rgba(0,0,0,0.20)'; g.fillRect(i * 8 + 5, 0, 3, h);
    }
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '60,40,25' : '20,20,20'},${rnd() * 0.09})`;
      g.fillRect(rnd() * w, rnd() * h * 0.5, 1 + rnd() * 3, 30 + rnd() * 140);
    }
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 0, w, 2);
  });
  const brickTex = (base) => ctex(128, 128, (g, w, h) => {
    g.fillStyle = '#6e5f55'; g.fillRect(0, 0, w, h);
    const bh = 8, bw = 20;
    for (let r = 0; r < h / bh; r++) for (let c = -1; c < w / bw + 1; c++) {
      const s = 1 + (rnd() - 0.5) * 0.28, off = (r % 2) * bw / 2;
      g.fillStyle = `rgb(${Math.min(255, base[0] * s) | 0},${Math.min(255, base[1] * s) | 0},${Math.min(255, base[2] * s) | 0})`;
      g.fillRect(c * bw + off + 1, r * bh + 1, bw - 2, bh - 2);
    }
  });
  const signTex = (l1, l2, bg, fg, sub) => ctex(1024, 256, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 92px Arial, sans-serif'; g.fillText(l1, w / 2, l2 ? h * 0.38 : h / 2);
    if (l2) { g.fillStyle = sub; g.font = '48px Arial, sans-serif'; g.fillText(l2, w / 2, h * 0.76); }
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
  }, false);
  const signMat = (l1, l2 = '', bg = '#12304f', fg = '#ffffff', sub = '#9fc3e6') =>
    new THREE.MeshStandardMaterial({ map: signTex(l1, l2, bg, fg, sub), roughness: 0.6 });

  // ------------------------------------------------------------------ materials
  const mat = (color, metalness = 0.1, roughness = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const mkTex = (map, roughness, metalness = 0.05) => {
    const material = new THREE.MeshStandardMaterial({ map, roughness, metalness });
    if (map?.userData?.surfaceNormalMap) {
      material.normalMap = map.userData.surfaceNormalMap;
      material.normalScale.set(0.22, 0.22);
      material.roughnessMap = map.userData.surfaceRoughnessMap;
    }
    return material;
  };
  const mk = {
    wallA: mkTex(corrTex('#8d979c'), 0.6, 0.3),
    wallB: mkTex(corrTex('#cdd0ca'), 0.6, 0.25),
    wallBlue: mkTex(corrTex('#274f7a'), 0.5, 0.35),
    roof: mkTex(corrTex('#4f565c'), 0.7, 0.25),
    concrete: mkTex(createSurfaceTexture('#a09d93', ['#8a877e', '#b4b1a7', '#7d7a72'], 1, 1), 0.92),
    asphalt: mkTex(createSurfaceTexture('#34383c', ['#22262a', '#4a4e51', '#585a57'], 1, 1), 0.95),
    gravel: mkTex(createSurfaceTexture('#77746b', ['#5d5a52', '#8d8a80', '#9b988d'], 1, 1), 1),
    brick: mkTex(brickTex([150, 78, 58]), 0.95),
    panel: mkTex(createLabPanelTexture('#d9d7d0', '#a4a29a'), 0.7, 0.1),
    steel: mat(0x7d858b, 0.8, 0.4), dark: mat(0x23282c, 0.7, 0.45), galv: mat(0xb2b9be, 0.85, 0.32),
    silver: mat(0xc9ced1, 0.9, 0.28), yellow: mat(0xe0b62d, 0.2, 0.5), red: mat(0xa8231f, 0.3, 0.5),
    white: mat(0xe9ebea, 0.15, 0.45), black: mat(0x0c0d0e, 0.3, 0.8), door: mat(0xb7bbb8, 0.5, 0.45),
    grating: mat(0x3a3f43, 0.7, 0.5), wood: mat(0x8a6a44, 0, 0.9), carton: mat(0xb08a5a, 0, 0.9),
    green: mat(0x2f5a3c, 0.3, 0.6), ceramic: mat(0x7a4a2e, 0.2, 0.4), flame: new THREE.MeshBasicMaterial({ color: 0xff8a1a }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1e3a4d, emissive: 0x07141e, emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.08 }),
    sky: new THREE.MeshStandardMaterial({ color: 0xbfe0ef, transparent: true, opacity: 0.55, roughness: 0.2, metalness: 0.2 }),
    wrap: new THREE.MeshStandardMaterial({ color: 0xdde6ea, transparent: true, opacity: 0.35, roughness: 0.2 }),
    pipe: [mat(0xb9bfc2, 0.7, 0.4), mat(0xd8b128, 0.3, 0.5), mat(0x3a7d4e, 0.3, 0.5), mat(0x2f6aa8, 0.3, 0.5), mat(0xa8231f, 0.3, 0.5)],
    tank: [0xe8e9e4, 0xcfd6db, 0xdcd6c6, 0xe8e9e4].map(c => mat(c, 0.35, 0.45)),
    boxes: ['#8b2a22', '#1f4e79', '#2f6b4a', '#b8601a', '#7b8085', '#d1d3cc'].map(c => mkTex(corrTex(c), 0.6, 0.35)),
    trailers: [mat(0xe8e9e6, 0.2, 0.5), mat(0xc9d6df, 0.2, 0.5), mat(0xd8d2c0, 0.2, 0.5), mat(0xb3262b, 0.3, 0.45)],
    cabs: [mat(0x1f4e79, 0.5, 0.35), mat(0xb3262b, 0.5, 0.35), mat(0xe8e9e6, 0.4, 0.4), mat(0x2f5a3c, 0.5, 0.35)],
    stackDouble: mat(0x7d858b, 0.8, 0.4, { side: THREE.DoubleSide })
  };

  // ------------------------------------------------------------------ geometry kit (everything is batched)
  const kit = (target, shadow = true) => {
    const B = createBatcher(target, shadow), k = { B };
    k.add = (geo, m, x, y, z, rx, ry, rz) => B.add(geo, m, M(x, y, z, rx, ry, rz));
    k.box = (w, h, d, m, x, y, z, rx, ry, rz) => B.add(new THREE.BoxGeometry(w, h, d), m, M(x, y, z, rx, ry, rz));
    k.tbox = (w, h, d, m, x, y, z, tile = 4) => B.add(labTiledBox(w, h, d, tile), m, M(x, y, z));
    k.cyl = (rt, rb, h, m, x, y, z, seg = 12, rx, ry, rz) => B.add(new THREE.CylinderGeometry(rt, rb, h, seg), m, M(x, y, z, rx, ry, rz));
    k.sph = (r, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, 14, 8); g.scale(sx, sy, sz); B.add(g, m, M(x, y, z)); };
    k.plane = (w, h, m, x, y, z, rx, ry, rz) => B.add(new THREE.PlaneGeometry(w, h), m, M(x, y, z, rx, ry, rz));
    k.bar = (a, b, r, m, seg = 6) => {
      const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
      if (len < 0.001) return;
      const q = new THREE.Quaternion().setFromUnitVectors(_up, d.normalize());
      B.add(new THREE.CylinderGeometry(r, r, len, seg), m, new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, _one));
    };
    k.strut = (a, b, t, m) => {
      const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
      if (len < 0.001) return;
      const q = new THREE.Quaternion().setFromUnitVectors(_fwd, d.normalize());
      B.add(new THREE.BoxGeometry(t, t, len), m, new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, _one));
    };
    k.at = (P, geo, m, lx, ly, lz, rx, ry, rz) => B.add(geo, m, P.clone().multiply(M(lx, ly, lz, rx, ry, rz)));
    k.flush = () => B.flush();
    return k;
  };

  const yard = new THREE.Group();            // static, non-destructible
  yard.position.set(cx, 0, cz);
  scene.add(yard);
  const S = kit(yard);                       // props that cast + receive shadows
  const G = kit(yard);                       // flat ground work (receive only)

  const newGroup = (x, z) => { const g = new THREE.Group(); g.position.set(cx + x, 0, cz + z); scene.add(g); return g; };
  // collision + destruction: every big structure is its own building entry (axis aligned, like the lab)
  const register = (g, halfW, halfD, height, w = halfW * 2, d = halfD * 2) => {
    g.userData.collisionHalfWidth = halfW;
    g.userData.collisionHalfDepth = halfD;
    g.userData.dimensions = { width: Math.min(w, 30), depth: Math.min(d, 30), height, materialIndex: 1 };   // needed by createHouseDebris / minimap
    structures.push({ object: g, type: 'building', destroyed: false, cityId: 'industrial' });
  };
  // yard-local footprint -> world collider (yard group is not rotated or scaled)
  const solid = (o) => staticWorld.add({
    x: cx + o.x, z: cz + o.z, hw: o.hw, hd: o.hd, r: o.r, rot: o.rot || 0, height: o.height ?? 3, tag: o.tag || 'industrial'
  });

  // ------------------------------------------------------------------ reusable parts
  const ladder = (b, x, z, y0, y1, ry = 0, cage = true) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    const L = (lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
    b.bar(L(-0.25, y0, 0), L(-0.25, y1, 0), 0.025, mk.galv, 5);
    b.bar(L(0.25, y0, 0), L(0.25, y1, 0), 0.025, mk.galv, 5);
    for (let y = y0 + 0.4; y < y1; y += 0.4) b.bar(L(-0.25, y, 0), L(0.25, y, 0), 0.015, mk.galv, 4);
    if (cage && y1 - y0 > 3) for (let y = y0 + 2.4; y < y1; y += 1.2) { const p = L(0, y, 0.35); b.add(new THREE.TorusGeometry(0.4, 0.015, 4, 12), mk.galv, p[0], y, p[2], PI / 2, 0, 0); }
  };
  const railRing = (b, r, y, h = 1.1, posts = 12) => {
    for (let i = 0; i < posts; i++) { const a = i / posts * PI * 2; b.bar([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a) * r, y + h, Math.sin(a) * r], 0.025, mk.yellow, 4); }
    b.add(new THREE.TorusGeometry(r, 0.03, 4, 32), mk.yellow, 0, y + h, 0, PI / 2, 0, 0);
    b.add(new THREE.TorusGeometry(r, 0.025, 4, 32), mk.yellow, 0, y + h * 0.5, 0, PI / 2, 0, 0);
  };
  const fenceRun = (b, x1, z1, x2, z2, h = 2.4, barbed = true) => {
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz), ang = -Math.atan2(dz, dx);
    const pg = new THREE.PlaneGeometry(len, h), uv = pg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 0.6, uv.getY(i) * h / 0.6);
    b.B.add(pg, labFenceMeshMat, M((x1 + x2) / 2, h / 2 + 0.05, (z1 + z2) / 2, 0, ang, 0));
    solid({ x: (x1 + x2) / 2, z: (z1 + z2) / 2, hw: len / 2, hd: 0.15, rot: ang, height: h + 0.4, tag: 'industrial-fence' });
    const n = Math.max(1, Math.round(len / 4));
    for (let i = 0; i <= n; i++) b.cyl(0.05, 0.05, h + 0.4, labFenceMetalMat, x1 + dx * i / n, (h + 0.4) / 2, z1 + dz * i / n, 6);
    b.bar([x1, h + 0.05, z1], [x2, h + 0.05, z2], 0.035, labFenceMetalMat, 5);
    if (barbed) for (const y of [h + 0.3, h + 0.45]) b.bar([x1, y, z1], [x2, y, z2], 0.01, labFenceMetalMat, 3);
  };
  const mast = (x, z, h = 12) => {
    solid({ x, z, r: 0.4, height: h });
    S.cyl(0.28, 0.34, 0.6, mk.concrete, x, 0.3, z, 10);
    S.cyl(0.1, 0.18, h, lampPoleMaterial, x, h / 2 + 0.3, z, 10);
    S.box(2.6, 0.12, 0.12, lampPoleMaterial, x, h + 0.3, z);
    for (const s of [-1, 1]) { S.box(0.8, 0.2, 0.5, mk.dark, x + s, h + 0.2, z); S.box(0.7, 0.04, 0.42, lampGlowMaterial, x + s, h + 0.08, z); }
  };
  // parked cars share the player sedan's chassis (js/parkedSedan.js) and are solid
  const addCar = (b, x, z, yaw, paint, big) => {
    const c = addParkedSedan(b.B, { x, y: 0.07, z, yaw, scale: big ? 0.98 : 0.9, paint });
    solid({ x: c.x, z: c.z, hw: c.hw, hd: c.hd, rot: c.rot, height: c.height, tag: 'industrial-car' });
  };
  const addTrailer = (b, x, z, yaw, m) => {
    const P = M(x, 0, z, 0, yaw, 0);
    solid({ x, z, hw: 1.3, hd: 6.9, rot: yaw, height: 4, tag: 'industrial-truck' });
    b.at(P, new THREE.BoxGeometry(2.55, 2.75, 13.6), m, 0, 2.5, 0);
    b.at(P, new THREE.BoxGeometry(2.4, 0.3, 13.4), mk.dark, 0, 1.0, 0);
    for (let i = 0; i < 8; i++) b.at(P, new THREE.BoxGeometry(2.6, 0.06, 0.08), mk.galv, 0, 3.9, -6.2 + i * 1.75);
    b.at(P, new THREE.BoxGeometry(2.3, 0.22, 0.16), mk.dark, 0, 0.85, -6.9);
    b.at(P, new THREE.BoxGeometry(0.1, 2.6, 0.1), mk.dark, 0, 2.5, -6.82);
    for (const s of [-1, 1]) {
      for (const wz of [-4.7, -3.4]) b.at(P, new THREE.CylinderGeometry(0.5, 0.5, 0.32, 14), labTireMat, s * 1.05, 0.5, wz, 0, 0, PI / 2);
      b.at(P, new THREE.BoxGeometry(0.15, 1.0, 0.15), mk.dark, s * 1.0, 0.55, 4.6);
      b.at(P, new THREE.BoxGeometry(0.06, 0.1, 0.1), mk.red, s * 1.2, 1.2, -6.85);
    }
  };
  const addTractor = (b, x, z, yaw, m) => {
    const P = M(x, 0, z, 0, yaw, 0);
    solid({ x: x + Math.sin(yaw) * 8, z: z + Math.cos(yaw) * 8, hw: 1.35, hd: 2.7, rot: yaw, height: 4, tag: 'industrial-truck' });
    b.at(P, new THREE.BoxGeometry(2.3, 0.4, 7.0), mk.dark, 0, 1.0, 6.8);
    b.at(P, new THREE.BoxGeometry(2.5, 2.7, 2.4), m, 0, 2.65, 7.4);
    b.at(P, new THREE.BoxGeometry(2.3, 1.0, 0.1), mk.glass, 0, 3.4, 8.62);
    b.at(P, new THREE.BoxGeometry(2.3, 1.3, 1.8), m, 0, 1.95, 9.4);
    b.at(P, new THREE.BoxGeometry(1.6, 1.0, 0.1), mk.galv, 0, 2.0, 10.32);
    b.at(P, new THREE.BoxGeometry(1.4, 0.1, 1.2), mk.dark, 0, 1.25, 5.2);
    for (const s of [-1, 1]) {
      b.at(P, new THREE.CylinderGeometry(0.09, 0.09, 3.2, 8), mk.silver, s * 1.3, 3.0, 6.1);
      b.at(P, new THREE.CylinderGeometry(0.4, 0.4, 1.8, 12), mk.galv, s * 1.3, 1.0, 7.6, 0, 0, PI / 2);
      b.at(P, new THREE.BoxGeometry(0.3, 0.22, 0.08), lampGlowMaterial, s * 0.8, 1.9, 10.32);
      b.at(P, new THREE.CylinderGeometry(0.5, 0.5, 0.36, 14), labTireMat, s * 1.1, 0.5, 9.4, 0, 0, PI / 2);
      for (const wz of [4.4, 5.6]) for (const wx of [1.0, 1.4]) b.at(P, new THREE.CylinderGeometry(0.5, 0.5, 0.3, 14), labTireMat, s * wx, 0.5, wz, 0, 0, PI / 2);
    }
  };
  const addForklift = (b, x, z, yaw) => {
    const P = M(x, 0, z, 0, yaw, 0);
    solid({ x: x + Math.sin(yaw) * 0.3, z: z + Math.cos(yaw) * 0.3, hw: 0.7, hd: 1.65, rot: yaw, height: 2.4, tag: 'industrial-prop' });
    b.at(P, new THREE.BoxGeometry(1.1, 0.8, 1.7), mk.yellow, 0, 0.75, -0.2);
    b.at(P, new THREE.BoxGeometry(1.1, 0.7, 0.6), mk.dark, 0, 0.95, -1.0);
    for (const s of [-1, 1]) {
      b.at(P, new THREE.BoxGeometry(0.08, 2.2, 0.08), mk.dark, s * 0.35, 1.2, 0.8);
      b.at(P, new THREE.BoxGeometry(0.1, 0.06, 1.1), mk.steel, s * 0.3, 0.12, 1.4);
      b.at(P, new THREE.BoxGeometry(0.05, 1.3, 0.05), mk.dark, s * 0.5, 1.75, -0.8);
      b.at(P, new THREE.BoxGeometry(0.05, 1.3, 0.05), mk.dark, s * 0.5, 1.75, 0.3);
      for (const wz of [-0.6, 0.45]) b.at(P, new THREE.CylinderGeometry(0.28, 0.28, 0.22, 10), labTireMat, s * 0.58, 0.28, wz, 0, 0, PI / 2);
    }
    b.at(P, new THREE.BoxGeometry(1.1, 0.06, 1.2), mk.dark, 0, 2.4, -0.25);
  };
  const addPallet = (b, x, z, yaw, layers) => {
    const P = M(x, 0, z, 0, yaw, 0);
    solid({ x, z, hw: 0.62, hd: 0.52, rot: yaw, height: 0.14 + layers * 0.46, tag: 'industrial-prop' });
    b.at(P, new THREE.BoxGeometry(1.2, 0.14, 1.0), mk.wood, 0, 0.07, 0);
    for (let l = 0; l < layers; l++) for (const sx of [-0.28, 0.28]) for (const sz of [-0.22, 0.22])
      b.at(P, new THREE.BoxGeometry(0.54, 0.46, 0.44), mk.carton, sx, 0.14 + 0.23 + l * 0.46, sz);
    b.at(P, new THREE.BoxGeometry(1.2, layers * 0.46, 1.0), mk.wrap, 0, 0.14 + layers * 0.23, 0);
  };
  const addContainer = (b, x, y, z, yaw, m) => {
    const P = M(x, y, z, 0, yaw, 0);
    solid({ x, z, hw: 6.15, hd: 1.25, rot: yaw, height: y + 2.6, tag: 'industrial-container' });
    b.B.add(labTiledBox(12.19, 2.59, 2.44, 4), m, P.clone().multiply(M(0, 1.3, 0)));
    for (const s of [-1, 1]) for (const px of [-0.55, 0.55]) b.at(P, new THREE.BoxGeometry(0.05, 2.3, 0.06), mk.dark, s * 6.12, 1.3, px);
    for (const s of [-1, 1]) for (const sz of [-1, 1]) b.at(P, new THREE.BoxGeometry(0.2, 2.59, 0.2), mk.dark, s * 6.0, 1.3, sz * 1.15);
  };
  const addHydrant = (x, z) => { solid({ x, z, r: 0.22, height: 0.95, tag: 'industrial-prop' }); S.cyl(0.14, 0.17, 0.75, mk.red, x, 0.4, z, 8); S.sph(0.17, mk.red, x, 0.8, z); S.box(0.5, 0.1, 0.1, mk.red, x, 0.55, z); };
  const horizVessel = (b, x, y, z, r, L, m) => {
    b.cyl(r, r, L, m, x, y, z, 20, 0, 0, PI / 2);
    for (const s of [-1, 1]) b.sph(r, m, x + s * L / 2, y, z, 0.5, 1, 1);
    for (const s of [-1, 1]) b.box(0.5, y - r * 0.4, r * 1.7, mk.steel, x + s * L * 0.3, (y - r * 0.4) / 2, z);
    for (let i = -2; i <= 2; i++) b.add(new THREE.TorusGeometry(r + 0.03, 0.04, 6, 24), mk.steel, x + i * L * 0.17, y, z, 0, PI / 2, 0);
    b.cyl(0.22, 0.22, 0.7, mk.steel, x - L * 0.2, y + r + 0.3, z, 10);
    b.cyl(0.32, 0.32, 0.1, mk.dark, x - L * 0.2, y + r + 0.68, z, 12);
    b.cyl(0.4, 0.4, 0.5, mk.steel, x + L * 0.1, y + r * 0.2, z + r + 0.2, 12, PI / 2, 0, 0);
  };
  const dockDoors = (b, w, d, n, step, baseY, withBumpers) => {
    for (let i = 0; i < n; i++) {
      const dx = (i - (n - 1) / 2) * step, fz = d / 2, open = rnd() < 0.3;
      b.box(3.9, 3.7, 0.3, mk.dark, dx, baseY + 1.85, fz + 0.1);
      if (open) { b.box(3.4, 3.1, 0.1, mk.black, dx, baseY + 1.75, fz + 0.2); b.box(3.4, 0.9, 0.14, mk.door, dx, baseY + 3.1, fz + 0.24); }
      else {
        b.box(3.4, 3.1, 0.12, mk.door, dx, baseY + 1.75, fz + 0.22);
        for (let j = 0; j < 5; j++) b.box(3.4, 0.05, 0.05, mk.dark, dx, baseY + 0.4 + j * 0.58, fz + 0.3);
      }
      if (withBumpers) for (const s of [-1, 1]) b.box(0.4, 0.6, 0.3, mk.black, dx + s * 1.6, 1.6, fz + 0.3);
      b.box(0.3, 0.15, 0.5, mk.dark, dx, baseY + 3.95, fz + 0.3);
      b.box(0.22, 0.06, 0.4, lampGlowMaterial, dx, baseY + 3.85, fz + 0.32);
      b.box(0.6, 0.45, 0.05, mk.wallBlue, dx, baseY + 4.5, fz + 0.06);
      for (const s of [-1, 1]) b.cyl(0.14, 0.14, 1.1, mk.yellow, dx + s * 2.4, 0.55, fz + 1.0, 8);
    }
  };

  // ================================================================== DISTRIBUTION WAREHOUSE
  const buildWarehouse = (x, z, w, d, h, wallMat, name, sub) => {
    const g = newGroup(x, z), b = kit(g), baseH = 1.2, wallH = h - baseH;
    b.tbox(w + 0.2, baseH, d + 0.2, mk.concrete, 0, baseH / 2, 0, 6);
    b.tbox(w, wallH, d, wallMat, 0, baseH + wallH / 2, 0, 4);
    b.tbox(w + 0.14, 1.5, d + 0.14, mk.wallBlue, 0, h - 2.2, 0, 4);
    b.box(w + 0.6, 0.3, d + 0.6, mk.roof, 0, h + 0.15, 0);
    for (const s of [-1, 1]) {
      b.tbox(w + 0.6, 0.9, 0.3, mk.wallA, 0, h + 0.75, s * (d / 2 + 0.15), 4);
      b.tbox(0.3, 0.9, d + 0.6, mk.wallA, s * (w / 2 + 0.15), h + 0.75, 0, 4);
      b.box(w + 0.8, 0.08, 0.5, mk.galv, 0, h + 1.24, s * (d / 2 + 0.15));
      b.box(0.5, 0.08, d + 0.8, mk.galv, s * (w / 2 + 0.15), h + 1.24, 0);
      b.cyl(0.09, 0.09, h - 0.5, mk.galv, s * (w / 2 + 0.1), (h - 0.5) / 2, d / 2 + 0.1, 8);
      b.cyl(0.09, 0.09, h - 0.5, mk.galv, s * (w / 2 + 0.1), (h - 0.5) / 2, -d / 2 - 0.1, 8);
    }
    // rooftop plant
    const nHv = 3 + Math.floor(rnd() * 3);
    for (let i = 0; i < nHv; i++) {
      const hx = ((i + 0.5) / nHv - 0.5) * (w - 12) + (rnd() - 0.5) * 3, hz = (rnd() - 0.5) * 3;
      b.box(3.4, 1.6, 2.2, mk.galv, hx, h + 1.1, hz);
      b.cyl(0.85, 0.85, 0.08, mk.dark, hx - 0.7, h + 1.94, hz, 16);
      b.box(1.0, 1.0, 0.06, mk.dark, hx + 0.9, h + 1.1, hz + 1.13);
    }
    for (let ix = -2; ix <= 2; ix++) for (const iz of [-1, 1]) {
      b.box(3.0, 0.4, 5.0, mk.sky, ix * (w / 6), h + 0.5, iz * d / 4);
      b.box(3.2, 0.15, 5.2, mk.galv, ix * (w / 6), h + 0.38, iz * d / 4);
    }
    for (let i = 0; i < 5; i++) { const vx = (rnd() - 0.5) * (w - 8), vz = (rnd() > 0.5 ? 1 : -1) * (d / 2 - 3.5); b.cyl(0.18, 0.18, 1.2, mk.galv, vx, h + 0.9, vz, 8); b.cyl(0.32, 0.32, 0.08, mk.dark, vx, h + 1.54, vz, 10); }
    // dock doors on the yard (south, +z) side
    dockDoors(b, w, d, Math.max(2, Math.floor((w - 10) / 8)), 8, 1.3, true);
    // clerestory ribbon windows
    const winN = Math.floor((w - 6) / 6), winM = Math.floor((d - 6) / 6);
    for (const s of [-1, 1]) {
      for (let i = 0; i < winN; i++) { const wx = (i - (winN - 1) / 2) * 6; b.box(5.6, 1.6, 0.12, mk.glass, wx, h - 5.2, s * (d / 2 + 0.06)); b.box(0.12, 1.7, 0.18, mk.galv, wx + 3, h - 5.2, s * (d / 2 + 0.08)); }
      for (let i = 0; i < winM; i++) { const wz = (i - (winM - 1) / 2) * 6; b.box(0.12, 1.6, 5.6, mk.glass, s * (w / 2 + 0.06), h - 5.2, wz); b.box(0.18, 1.7, 0.12, mk.galv, s * (w / 2 + 0.08), h - 5.2, wz + 3); }
    }
    // louvres, man doors and steps on both ends
    for (const s of [-1, 1]) {
      b.box(0.14, 2.2, 3.2, mk.dark, s * (w / 2 + 0.07), 4.0, d * 0.25);
      for (let j = 0; j < 6; j++) b.box(0.24, 0.05, 3.0, mk.galv, s * (w / 2 + 0.14), 3.1 + j * 0.35, d * 0.25);
      b.box(0.14, 2.3, 1.2, mk.door, s * (w / 2 + 0.07), 1.2 + 1.15, -d * 0.2);
      b.box(0.9, 1.2, 1.6, mk.concrete, s * (w / 2 + 0.55), 0.6, -d * 0.2);
      b.box(0.9, 0.6, 1.6, mk.concrete, s * (w / 2 + 1.45), 0.3, -d * 0.2);
    }
    b.plane(12, 3, signMat(name, sub), 0, h - 2.2, d / 2 + 0.16);
    b.flush();
    register(g, w / 2, d / 2, h);
    return g;
  };

  // ================================================================== PRODUCTION HALL (saw-tooth roof)
  const buildProductionHall = (x, z, w, d, wallH) => {
    const g = newGroup(x, z), b = kit(g), baseH = 1.4, th = 3.6, nT = Math.round(d / 11), s = d / nT;
    b.tbox(w + 0.3, baseH, d + 0.3, mk.concrete, 0, baseH / 2, 0, 6);
    b.tbox(w, wallH - baseH, d, mk.wallB, 0, baseH + (wallH - baseH) / 2, 0, 4);
    b.box(w + 0.4, 0.4, d + 0.4, mk.concrete, 0, wallH - 0.2, 0);
    const bayX = Math.round(w / 8), spX = w / bayX, bayZ = Math.round(d / 8), spZ = d / bayZ;
    for (let i = 0; i <= bayX; i++) for (const sg of [-1, 1]) b.box(0.6, wallH - 0.4, 0.4, mk.concrete, -w / 2 + i * spX, (wallH - 0.4) / 2, sg * (d / 2 + 0.2));
    for (let i = 0; i <= bayZ; i++) for (const sg of [-1, 1]) b.box(0.4, wallH - 0.4, 0.6, mk.concrete, sg * (w / 2 + 0.2), (wallH - 0.4) / 2, -d / 2 + i * spZ);
    for (let i = 0; i < bayX; i++) for (const sg of [-1, 1]) {
      const px = -w / 2 + (i + 0.5) * spX;
      if (sg === 1 && Math.abs(px) < 4.5) continue;
      b.box(spX - 1.6, 1.8, 0.12, rnd() < 0.2 ? litWindowMaterial : mk.glass, px, 5.4, sg * (d / 2 + 0.06));
    }
    for (let i = 0; i < bayZ; i++) for (const sg of [-1, 1]) b.box(0.12, 1.8, spZ - 1.6, rnd() < 0.2 ? litWindowMaterial : mk.glass, sg * (w / 2 + 0.06), 5.4, -d / 2 + (i + 0.5) * spZ);
    // saw-tooth roof
    const L = Math.hypot(s, th), a = Math.atan2(th, s);
    const tri = new THREE.Shape(); tri.moveTo(0, 0); tri.lineTo(s, 0); tri.lineTo(s, th); tri.closePath();
    for (let i = 0; i < nT; i++) {
      const z0 = -d / 2 + i * s, zf = z0 + s;
      b.box(w + 0.2, 0.18, L, mk.roof, 0, wallH + th / 2, z0 + s / 2, -a, 0, 0);
      b.box(w + 0.1, th, 0.14, mk.glass, 0, wallH + th / 2, zf);
      for (let mx = -w / 2; mx <= w / 2 + 0.1; mx += 4) b.box(0.12, th, 0.2, mk.galv, mx, wallH + th / 2, zf);
      b.box(w + 0.3, 0.16, 0.3, mk.galv, 0, wallH + th + 0.05, zf);
      for (const sx of [-1, 1]) b.add(new THREE.ExtrudeGeometry(tri, { depth: 0.25, bevelEnabled: false }), mk.wallB, sx > 0 ? w / 2 : -w / 2 + 0.25, wallH, z0, 0, -PI / 2, 0);
      for (let k = 0; k < 3; k++) { const vx = (k - 1) * w * 0.28; b.cyl(0.3, 0.3, 1.0, mk.galv, vx, wallH + th * 0.55 + 0.4, z0 + s * 0.55, 8); b.cyl(0.45, 0.45, 0.08, mk.dark, vx, wallH + th * 0.55 + 0.95, z0 + s * 0.55, 10); }
    }
    // main roll-up door + personnel doors
    b.box(6.8, 5.9, 0.2, mk.dark, 0, 3.0, d / 2 + 0.2);
    b.box(6.2, 5.4, 0.12, mk.door, 0, 2.8, d / 2 + 0.33);
    for (let j = 0; j < 9; j++) b.box(6.2, 0.05, 0.05, mk.dark, 0, 0.5 + j * 0.58, d / 2 + 0.4);
    b.box(0.4, 0.2, 0.3, mk.dark, 0, 6.3, d / 2 + 0.3); b.box(0.35, 0.05, 0.25, lampGlowMaterial, 0, 6.2, d / 2 + 0.32);
    for (const sx of [-1, 1]) {
      b.box(1.3, 2.4, 0.12, mk.door, sx * 12, 1.3, d / 2 + 0.25);
      b.cyl(0.14, 0.14, 1.1, mk.yellow, sx * 3.9, 0.55, d / 2 + 1.0, 8);
    }
    b.plane(8.8, 2.2, signMat('PRODUCTION PLANT 1', 'MERIDIAN INDUSTRIAL WORKS'), 0, 7.6, d / 2 + 0.52);
    // exterior duct run, cyclone dust collector and roof ladder
    b.box(1.2, 1.2, d * 0.55, mk.galv, -(w / 2 + 1.0), 7, -d * 0.1);
    for (let i = 0; i < 5; i++) { const pz = -d * 0.1 + (i - 2) * d * 0.12; b.box(0.2, 7, 0.2, mk.dark, -(w / 2 + 1.0), 3.5, pz); b.box(1.3, 0.12, 0.12, mk.dark, -(w / 2 + 1.0), 6.35, pz); }
    const cxp = w / 2 + 4.5, czp = -d * 0.2;
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.2, 3.2, 0.2, mk.steel, cxp + lx * 1.2, 1.6, czp + lz * 1.2);
    b.cyl(1.7, 1.7, 3.5, mk.silver, cxp, 4.9, czp, 20);
    b.cyl(0.35, 1.7, 3.0, mk.silver, cxp, 2.6 + 0.0, czp, 20);
    b.cyl(0.4, 0.4, 2.0, mk.silver, cxp, 7.6, czp, 12);
    b.bar([w / 2, 6.0, czp], [cxp - 1.3, 6.0, czp], 0.4, mk.galv, 10);
    b.bar([cxp, 8.6, czp], [cxp, 8.6, czp - 4], 0.35, mk.galv, 10);
    ladder(b, w / 2 + 0.3, d * 0.3, 0.2, wallH + 1.0, -PI / 2);
    b.flush();
    register(g, w / 2, d / 2, wallH + th);
    return g;
  };

  // ================================================================== BOILER HOUSE + STACKS
  const buildBoilerHouse = (x, z, w, d, h) => {
    const g = newGroup(x, z), b = kit(g);
    b.tbox(w + 0.3, 1.0, d + 0.3, mk.concrete, 0, 0.5, 0, 5);
    b.tbox(w, h - 1.0, d, mk.brick, 0, 1.0 + (h - 1.0) / 2, 0, 3);
    b.box(w + 0.5, 0.4, d + 0.5, mk.concrete, 0, h + 0.2, 0);
    b.box(w, 0.2, d, mk.roof, 0, h + 0.5, 0);
    b.tbox(w * 0.5, 2.2, d * 0.4, mk.wallB, 0, h + 1.7, 0, 4);
    b.box(w * 0.5 + 0.6, 0.2, d * 0.4 + 0.6, mk.roof, 0, h + 2.9, 0);
    for (const s of [-1, 1]) b.box(w * 0.46, 0.9, 0.1, mk.glass, 0, h + 1.8, s * (d * 0.2 + 0.06));
    for (const s of [-1, 1]) {
      for (const wx of [-8.0, -4.6, 4.6, 8.0]) {
        if (s === -1 && wx > 0) continue;
        b.box(1.8, 4.2, 0.14, rnd() < 0.3 ? litWindowMaterial : mk.glass, wx, 5.6, s * (d / 2 + 0.05));
        b.box(2.3, 0.3, 0.3, mk.concrete, wx, 7.85, s * (d / 2 + 0.1));
        b.box(2.3, 0.25, 0.4, mk.concrete, wx, 3.4, s * (d / 2 + 0.12));
        b.box(0.1, 4.2, 0.18, mk.galv, wx, 5.6, s * (d / 2 + 0.08));
      }
      for (const wz of [-3.5, 3.5]) { b.box(0.14, 4.2, 1.8, rnd() < 0.3 ? litWindowMaterial : mk.glass, s * (w / 2 + 0.05), 5.6, wz); b.box(0.3, 0.3, 2.3, mk.concrete, s * (w / 2 + 0.1), 7.85, wz); }
    }
    b.box(3.6, 4.4, 0.2, mk.dark, 0, 2.5, d / 2 + 0.1); b.box(3.2, 4.0, 0.12, mk.door, 0, 2.3, d / 2 + 0.2);
    for (const s of [-1, 1]) b.cyl(0.14, 0.14, 1.1, mk.yellow, s * 2.4, 0.55, d / 2 + 1.0, 8);
    b.plane(6, 1.5, signMat('BOILER HOUSE', 'AUTHORISED PERSONNEL', '#a8231f', '#ffffff', '#ffd9d6'), 0, h - 1.4, d / 2 + 0.06);
    // breeching ducts to the stacks (stacks stand at local (-6,-18) and (4,-18))
    for (const sx of [-6, 4]) {
      b.box(1.6, 1.6, 10, mk.galv, sx, 4.2, -d / 2 - 5);
      for (let i = 0; i < 3; i++) b.cyl(1.0, 1.0, 0.12, mk.dark, sx, 4.2, -d / 2 - 1.5 - i * 3, 14, PI / 2, 0, 0);
      b.cyl(0.35, 0.35, 8, mk.silver, sx + 2.0, 4.0, -d / 2 - 0.4, 10);
    }
    // feedwater tank, fuel-oil day tank and steam header
    b.cyl(1.2, 1.2, 6, mk.silver, w / 2 + 2.2, 1.9, 4, 16, PI / 2, 0, 0);
    b.cyl(2.0, 2.0, 5, mk.tank[1], w / 2 + 3.2, 2.7, -3.5, 20);
    b.sph(2.0, mk.tank[1], w / 2 + 3.2, 5.2, -3.5, 1, 0.3, 1);
    ladder(b, w / 2 + 3.2, -3.5 + 2.05, 0.2, 5.0, 0, false);
    b.bar([w / 2, 7.5, -3.5], [w / 2 + 3.2, 7.5, -3.5], 0.18, mk.pipe[0]);
    b.bar([w / 2 + 3.2, 7.5, -3.5], [w / 2 + 3.2, 5.4, -3.5], 0.18, mk.pipe[0]);
    for (let i = 0; i < 2; i++) { b.box(2.6, 1.5, 1.8, mk.galv, -4 + i * 8, h + 1.4 + 1.7, d * 0.3); b.cyl(0.7, 0.7, 0.06, mk.dark, -4 + i * 8, h + 3.95 + 0.6, d * 0.3, 14); }
    b.flush();
    register(g, w / 2, d / 2, h);
  };
  const buildStack = (x, z, H, r0, r1) => {
    const g = newGroup(x, z), b = kit(g), segs = Math.ceil(H / 4), sh = (H - 1) / segs;
    b.cyl(r0 + 0.6, r0 + 0.8, 1.0, mk.concrete, 0, 0.5, 0, 20);
    for (let i = 0; i < segs; i++) {
      const rb = r0 + (r1 - r0) * i / segs, rt = r0 + (r1 - r0) * (i + 1) / segs, band = i >= segs * 0.6;
      b.cyl(rt, rb, sh, band ? (i % 2 === 0 ? mk.red : mk.white) : labConcreteRoundMat, 0, 1 + sh * (i + 0.5), 0, 20);
      if (i % 3 === 2) b.add(new THREE.TorusGeometry(rb + 0.03, 0.06, 6, 24), mk.steel, 0, 1 + sh * i, 0, PI / 2, 0, 0);
    }
    b.cyl(r1 + 0.25, r1 + 0.15, 0.5, mk.dark, 0, H + 0.2, 0, 20);
    b.bar([0, H + 0.4, 0], [0, H + 2.4, 0], 0.03, mk.steel, 5);
    b.box(1.1, 2.0, 0.12, mk.dark, 0, 1.0, r0 + 0.5);
    ladder(b, 0, r0 + 0.45 + 0.1, 0.5, H - 0.5, 0, true);
    b.flush();
    const bc = createTowerBeacon(new THREE.SphereGeometry(0.24, 8, 6)); bc.position.set(0, H + 2.5, 0); g.add(bc);
    const bc2 = createTowerBeacon(new THREE.SphereGeometry(0.2, 8, 6)); bc2.position.set(r1 + 0.4, H * 0.55, 0); g.add(bc2);
    register(g, r0 + 0.9, r0 + 0.9, H, 4, 4);
  };

  // ================================================================== SILOS
  const buildSilo = (x, z, r, h) => {
    const g = newGroup(x, z), b = kit(g), legH = 5.0, y0 = legH + 2.6;
    for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; b.cyl(0.35, 0.45, legH + 2.6, mk.concrete, Math.cos(a) * r * 0.85, (legH + 2.6) / 2, Math.sin(a) * r * 0.85, 8); }
    b.cyl(r * 0.9, r * 0.9, 0.4, mk.steel, 0, legH + 2.4, 0, 24);
    b.cyl(0.55, r, 2.6, mk.steel, 0, legH + 1.3 + 0.0, 0, 24);
    b.cyl(0.6, 0.6, 0.5, mk.dark, 0, legH - 0.1, 0, 12);
    b.cyl(r, r, h, labConcreteRoundMat, 0, y0 + h / 2, 0, 28);
    for (let y = y0 + 3; y < y0 + h; y += 4) b.add(new THREE.TorusGeometry(r + 0.04, 0.07, 6, 32), mk.concrete, 0, y, 0, PI / 2, 0, 0);
    b.sph(r, mk.silver, 0, y0 + h, 0, 1, 0.38, 1);
    b.cyl(1.0, 1.1, 1.2, mk.steel, 0, y0 + h + r * 0.38 + 0.5, 0, 12);
    b.box(1.8, 1.6, 1.8, mk.galv, r * 0.45, y0 + h + 1.1, 0);
    ladder(b, 0, r + 0.1, 0.4, y0 + h + 0.5, 0, true);
    railRing(b, r * 0.7, y0 + h + r * 0.2, 1.0, 8);
    b.flush();
    register(g, r + 0.5, r + 0.5, y0 + h, r * 2, r * 2);
  };

  // ================================================================== STORAGE TANKS
  const buildTank = (x, z, r, h, tankMat, label, sub) => {
    const g = newGroup(x, z), b = kit(g), top = 0.5 + h;
    b.cyl(r + 0.5, r + 0.5, 0.5, mk.concrete, 0, 0.25, 0, 32);
    b.cyl(r, r, h, tankMat, 0, 0.5 + h / 2, 0, 36);
    for (let k = 1; k <= 3; k++) b.add(new THREE.TorusGeometry(r + 0.02, 0.05, 6, 40), mk.steel, 0, 0.5 + k * h / 4, 0, PI / 2, 0, 0);
    b.cyl(0.6, r, 1.6, tankMat, 0, top + 0.8, 0, 36);
    b.cyl(0.4, 0.4, 0.7, mk.galv, 0, top + 1.8, 0, 10);
    b.cyl(0.6, 0.6, 0.12, mk.dark, 0, top + 2.2, 0, 12);
    railRing(b, r - 0.15, top, 1.1, 14);
    const steps = 40, R = r + 0.8, total = PI * 2 * 0.9;
    let prev = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, a = 0.3 + t * total, y = 0.8 + t * (h - 0.3), px = Math.cos(a) * R, pz = Math.sin(a) * R;
      b.box(1.2, 0.07, 1.3, mk.grating, px, y, pz, 0, -a, 0);
      const ox = Math.cos(a) * (R + 0.6), oz = Math.sin(a) * (R + 0.6);
      b.bar([ox, y, oz], [ox, y + 1.0, oz], 0.02, mk.yellow, 4);
      if (prev) { b.bar([prev[0], prev[1] + 1.0, prev[2]], [ox, y + 1.0, oz], 0.025, mk.yellow, 4); b.bar([prev[0], prev[1] - 0.05, prev[2]], [ox, y - 0.05, oz], 0.04, mk.dark, 4); }
      prev = [ox, y, oz];
    }
    b.box(1.8, 0.1, 1.8, mk.grating, Math.cos(0.3 + total) * (r + 0.4), top + 0.05, Math.sin(0.3 + total) * (r + 0.4));
    b.bar([-r * 0.7, 0.7, r * 0.2 + r * 0.6], [-r * 0.7, top, r * 0.2 + r * 0.6], 0.1, mk.pipe[0], 8);
    b.bar([r * 0.5, 0.7, -r - 0.3], [r * 0.5, top - 1.0, -r - 0.3], 0.12, mk.pipe[1], 8);
    b.bar([r * 0.5, 1.0, -r - 0.3], [r * 0.5, 1.0, -r - 3.5], 0.14, mk.pipe[1], 8);
    b.cyl(0.35, 0.35, 0.5, mk.dark, 0, 1.3, r + 0.2, 12, PI / 2, 0, 0);
    b.plane(2.4, 0.6, signMat(label, sub, '#e8e9e4', '#1a1d20', '#a8231f'), 0, 0.5 + h * 0.55, r + 0.05);
    b.flush();
    register(g, r + 0.6, r + 0.6, top + 2, r * 2, r * 2);
  };

  // ================================================================== PROCESS UNIT
  const buildColumn = (x, z, r, h, platforms) => {
    const g = newGroup(x, z), b = kit(g), skirt = 3.0, y0 = 0.5 + skirt;
    b.cyl(r + 0.9, r + 1.1, 0.5, mk.concrete, 0, 0.25, 0, 20);
    b.cyl(r + 0.1, r + 0.1, skirt, mk.dark, 0, 0.5 + skirt / 2, 0, 20);
    b.cyl(r, r, h, mk.silver, 0, y0 + h / 2, 0, 24);
    for (let y = y0 + 2; y < y0 + h; y += 2.5) b.add(new THREE.TorusGeometry(r + 0.04, 0.05, 6, 28), mk.steel, 0, y, 0, PI / 2, 0, 0);
    b.sph(r, mk.silver, 0, y0 + h, 0, 1, 0.5, 1);
    b.cyl(0.35, 0.35, 1.2, mk.steel, 0, y0 + h + r * 0.5 + 0.4, 0, 10);
    for (const py of platforms) {
      b.cyl(r + 1.4, r + 1.4, 0.1, mk.grating, 0, y0 + py, 0, 24);
      railRing(b, r + 1.35, y0 + py, 1.1, 12);
    }
    ladder(b, 0, r + 0.5, 0.5, y0 + h - 1.0, 0, true);
    for (let i = 0; i < 6; i++) {
      const a = 0.8 + i * 1.0, py = y0 + 2 + i * (h / 7);
      b.bar([Math.cos(a) * r, py, Math.sin(a) * r], [Math.cos(a) * (r + 2.4), py, Math.sin(a) * (r + 2.4)], 0.2, mk.pipe[i % 5], 8);
      b.cyl(0.32, 0.32, 0.1, mk.steel, Math.cos(a) * (r + 0.5), py, Math.sin(a) * (r + 0.5), 10, PI / 2, -a + PI / 2, 0);
    }
    for (let i = 0; i < 3; i++) b.cyl(0.45, 0.45, 0.6, mk.steel, Math.cos(2.4 + i) * (r + 0.2), y0 + 4 + i * (h / 3.2), Math.sin(2.4 + i) * (r + 0.2), 12, 0, 0, 0);
    b.flush();
    register(g, r + 1.6, r + 1.6, y0 + h, r * 2 + 3, r * 2 + 3);
  };
  const buildHeater = (x, z) => {
    const g = newGroup(x, z), b = kit(g);
    b.tbox(7, 0.4, 6, mk.concrete, 0, 0.2, 0, 4);
    b.tbox(6, 6, 5, mk.wallA, 0, 3.4, 0, 4);
    b.tbox(5.2, 3, 3.4, mk.wallA, 0, 8.4, 0, 4);
    b.box(5.4, 0.2, 3.6, mk.roof, 0, 10.0, 0);
    b.cyl(0.8, 0.95, 14, mk.silver, 0, 17.0, 0, 16);
    b.cyl(1.0, 0.8, 0.5, mk.dark, 0, 24.2, 0, 16);
    for (let i = 0; i < 4; i++) { b.cyl(0.28, 0.28, 0.3, mk.dark, -1.8 + i * 1.2, 0.9, 2.55, 10, PI / 2, 0, 0); b.box(0.25, 0.25, 0.05, lampGlowMaterial, -1.8 + i * 1.2, 2.2, 2.52); }
    b.box(5.6, 0.1, 1.2, mk.grating, 0, 6.4, 3.0);
    for (const sx of [-2.7, 2.7]) b.bar([sx, 6.4, 3.55], [sx, 7.5, 3.55], 0.03, mk.yellow, 4);
    b.bar([-2.7, 7.5, 3.55], [2.7, 7.5, 3.55], 0.03, mk.yellow, 4);
    ladder(b, 3.1, 2.6, 0.4, 6.4, PI / 2, false);
    b.bar([-3, 4, 0], [-4.3, 4, 0], 0.3, mk.pipe[0], 8);
    b.flush();
    const bc = createTowerBeacon(new THREE.SphereGeometry(0.2, 8, 6)); bc.position.set(0, 24.8, 0); g.add(bc);
    register(g, 3.5, 3, 24);
  };
  const buildVesselGroup = (x, z, r, L) => {
    const g = newGroup(x, z), b = kit(g);
    horizVessel(b, 0, r + 1.1, 0, r, L, mk.silver);
    b.flush();
    register(g, L / 2 + 0.8, r + 1.2, r * 2 + 1.1, L, r * 2);
  };
  const buildCoolingTower = (x, z, w, d) => {
    const g = newGroup(x, z), b = kit(g), h = 7.5;
    b.tbox(w + 1, 1.0, d + 1, mk.concrete, 0, 0.5, 0, 5);
    b.tbox(w, h, d, mk.wallA, 0, 1 + h / 2, 0, 4);
    for (let i = 0; i < 14; i++) for (const s of [-1, 1]) b.box(w - 0.4, 0.1, 0.15, mk.dark, 0, 1.6 + i * 0.42, s * (d / 2 + 0.07));
    b.box(w + 0.4, 0.3, d + 0.4, mk.concrete, 0, h + 1.15, 0);
    for (const sx of [-1, 1]) {
      const fx = sx * w * 0.25, fy = h + 1.3;
      b.B.add(new THREE.CylinderGeometry(2.8, 2.8, 2.2, 28, 1, true), mk.stackDouble, M(fx, fy + 1.1, 0));
      b.cyl(0.4, 0.4, 0.4, mk.dark, fx, fy + 1.9, 0, 10);
      for (let k = 0; k < 4; k++) b.box(2.4, 0.06, 0.4, mk.dark, fx, fy + 1.9, 0, 0, k * PI / 4, 0);
      b.bar([fx - 2.8, fy + 2.2, -2.8], [fx + 2.8, fy + 2.2, 2.8], 0.04, mk.steel, 4);
      b.bar([fx - 2.8, fy + 2.2, 2.8], [fx + 2.8, fy + 2.2, -2.8], 0.04, mk.steel, 4);
    }
    for (const sx of [-1, 1]) { b.bar([sx * w * 0.38, 1, -d / 2 - 0.8], [sx * w * 0.38, h + 1.6, -d / 2 - 0.8], 0.35, mk.pipe[3], 10); b.bar([sx * w * 0.38, h + 1.6, -d / 2 - 0.8], [sx * w * 0.38, h + 1.6, 0], 0.35, mk.pipe[3], 10); }
    ladder(b, 0, d / 2 + 0.5, 1, h + 1.6, 0, false);
    b.flush();
    register(g, w / 2 + 0.5, d / 2 + 0.5, h + 4, w, d);
  };

  // ================================================================== ADMINISTRATION BUILDING
  const buildAdmin = (x, z, w, d) => {
    const g = newGroup(x, z), b = kit(g), h = 9.0;
    b.tbox(w + 0.3, 0.5, d + 0.3, mk.concrete, 0, 0.25, 0, 5);
    b.tbox(w, h - 0.5, d, mk.panel, 0, 0.5 + (h - 0.5) / 2, 0, 3);
    b.box(w + 0.2, 0.4, d + 0.2, mk.concrete, 0, 4.9, 0);
    b.box(w + 0.8, 0.35, d + 0.8, mk.roof, 0, h + 0.175, 0);
    for (const s of [-1, 1]) {
      b.box(w + 0.8, 0.8, 0.3, mk.concrete, 0, h + 0.75, s * (d / 2 + 0.25));
      b.box(0.3, 0.8, d + 0.8, mk.concrete, s * (w / 2 + 0.25), h + 0.75, 0);
    }
    const nW = Math.floor((w - 4) / 3), nD = Math.floor((d - 3) / 3);
    for (const y of [2.8, 7.2]) {
      for (const s of [-1, 1]) {
        for (let i = 0; i < nW; i++) {
          const px = (i - (nW - 1) / 2) * 3;
          if (s === 1 && y < 5 && Math.abs(px) < 4.2) continue;
          b.box(2.8, 2.1, 0.12, rnd() < 0.3 ? litWindowMaterial : mk.glass, px, y, s * (d / 2 + 0.06));
          b.box(0.1, 2.3, 0.16, mk.galv, px + 1.5, y, s * (d / 2 + 0.08));
        }
        for (let i = 0; i < nD; i++) b.box(0.12, 2.1, 2.8, rnd() < 0.3 ? litWindowMaterial : mk.glass, s * (w / 2 + 0.06), y, (i - (nD - 1) / 2) * 3);
      }
    }
    b.box(4.4, 3.4, 0.14, mk.galv, 0, 2.2, d / 2 + 0.06);
    for (const s of [-1, 1]) b.box(1.9, 3.0, 0.1, mk.glass, s * 1.05, 2.1, d / 2 + 0.14);
    b.box(0.08, 3.0, 0.14, mk.galv, 0, 2.1, d / 2 + 0.18);
    b.box(8, 0.3, 4.5, mk.galv, 0, 4.0, d / 2 + 2.3);
    for (const s of [-1, 1]) b.cyl(0.15, 0.15, 3.9, mk.galv, s * 3.6, 2.0, d / 2 + 4.1, 10);
    b.box(7, 0.6, 0.08, mk.wallBlue, 0, 3.8, d / 2 + 4.57);
    b.box(6, 0.2, 3.2, mk.concrete, 0, 0.1, d / 2 + 2.0);
    b.plane(6, 1.5, signMat('ADMINISTRATION', 'MERIDIAN INDUSTRIAL WORKS'), 0, 5.55, d / 2 + 0.2);
    for (let i = 0; i < 3; i++) { b.box(2.8, 1.5, 1.8, mk.galv, -w * 0.3 + i * w * 0.3, h + 1.35, 0); b.cyl(0.6, 0.6, 0.06, mk.dark, -w * 0.3 + i * w * 0.3, h + 2.13, 0, 12); }
    b.bar([w * 0.35, h + 0.4, -d * 0.3], [w * 0.35, h + 9, -d * 0.3], 0.05, mk.steel, 5);
    b.cyl(0.7, 0.7, 0.08, mk.galv, w * 0.35 + 0.5, h + 4.5, -d * 0.3, 14, PI / 2, 0, 0);
    for (const s of [-1, 1]) b.box(0.4, 0.2, 0.3, lampGlowMaterial, s * (w / 2 - 2), 3.3, d / 2 + 0.2);
    for (let i = 0; i < 4; i++) { const sx = (i - 1.5) * 6; b.sph(0.9, labFoliageMat, sx + (sx > 0 ? 3 : -3), 0.7, d / 2 + 1.0, 1, 0.8, 1); }
    b.flush();
    for (let i = -1; i <= 1; i += 2) {   // flag poles in front of the entrance
      const fx = cx + x + i * 9, fz = cz + z + d / 2 + 6.5;
      S.cyl(0.07, 0.1, 8, mk.silver, fx - cx, 4, fz - cz, 8); S.sph(0.12, mk.yellow, fx - cx, 8.1, fz - cz);
      S.plane(1.9, 1.2, labFlagMat, fx - cx + 1.0, 7.2, fz - cz);
    }
    register(g, w / 2, d / 2, h);
  };

  // ================================================================== PLACEMENT
  // ---- ground slab, aprons, painted markings -------------------------------------------------
  G.tbox(226, 0.04, 186, mk.asphalt, 0, 0.025, 0, 10);
  const apron = (x, z, w, d) => G.tbox(w, 0.06, d, mk.concrete, x, 0.075, z, 8);
  const WH = { x: 50, z: -54, w: 72, d: 40, h: 14 }, PH = { x: -56, z: -52, w: 76, d: 44 };
  apron(WH.x, WH.z + WH.d / 2 + 9, WH.w + 4, 18);
  apron(PH.x, PH.z + PH.d / 2 + 8, 40, 16);
  const nDock = Math.max(2, Math.floor((WH.w - 10) / 8));
  for (let i = 0; i <= nDock; i++) G.box(0.12, 0.01, 15, mk.white, WH.x + (i - nDock / 2) * 8, 0.112, WH.z + WH.d / 2 + 8);
  G.box(WH.w + 2, 0.01, 0.2, mk.yellow, WH.x, 0.112, WH.z + WH.d / 2 + 17);
  G.box(40, 0.01, 0.2, mk.yellow, PH.x, 0.112, PH.z + PH.d / 2 + 15);
  G.tbox(60, 0.06, 3, mk.concrete, 68, 0.075, 60.5, 6);                                   // admin walkway
  G.tbox(46, 0.06, 4, mk.concrete, 62, 0.075, 59.2, 6);
  // turn-around ring at the end of the access road
  G.add(new THREE.RingGeometry(12.6, 12.95, 56), mk.yellow, 0, 0.072, 0, -PI / 2, 0, 0);
  G.add(new THREE.RingGeometry(14.2, 14.35, 56), mk.white, 0, 0.072, 0, -PI / 2, 0, 0);
  // parking lot lines (admin) + cars
  const LOT = { x0: 40, rows: [67, 81], n: 20 };
  for (const zc of LOT.rows) {
    for (let i = 0; i <= LOT.n; i++) G.box(0.1, 0.01, 5, mk.white, LOT.x0 + i * 2.8, 0.066, zc);
    G.box(LOT.n * 2.8, 0.01, 0.1, mk.white, LOT.x0 + LOT.n * 1.4, 0.066, zc + (zc === 67 ? 2.5 : -2.5));
    for (let i = 0; i < LOT.n; i++) {
      G.box(1.6, 0.12, 0.2, mk.concrete, LOT.x0 + (i + 0.5) * 2.8, 0.1, zc + (zc === 67 ? -2.3 : 2.3));
      if (rnd() < 0.5) addCar(S, LOT.x0 + (i + 0.5) * 2.8, zc, (zc === 67 ? 0 : PI) + (rnd() < 0.3 ? PI : 0), pick(labCarPaints), rnd() < 0.3);
    }
  }
  G.box(2.2, 0.01, 3.6, mat(0x1f5fb0, 0, 0.8), LOT.x0 + 1.4, 0.07, 69.6);
  // truck marshalling bays with parked rigs
  for (let i = 0; i < 5; i++) {
    const bx = -36 + i * 8;
    G.box(0.12, 0.01, 20, mk.white, bx - 4, 0.066, 53);
    if (rnd() < 0.8 && i < 4) { addTrailer(S, bx, 52, 0, pick(mk.trailers)); addTractor(S, bx, 52, 0, pick(mk.cabs)); }
  }
  G.box(34, 0.01, 0.2, mk.yellow, -20, 0.066, 66);
  // gate, weighbridge, stop line
  G.box(8.4, 0.01, 0.4, mk.white, roadX(76), 0.1, 76, 0, roadYaw, 0);
  G.box(7.6, 0.08, 16, mk.dark, roadX(66), 0.06, 66, 0, roadYaw, 0);
  for (const sx of [-1, 1]) G.box(0.2, 0.012, 16, mk.yellow, roadX(66) + sx * 3.7 * Math.cos(roadYaw), 0.104, 66 - sx * 3.7 * Math.sin(roadYaw), 0, roadYaw, 0);
  S.box(2.6, 2.6, 2.6, mk.panel, roadX(66) - 7.4, 1.3, 66);
  S.box(2.8, 0.2, 2.8, mk.dark, roadX(66) - 7.4, 2.7, 66);
  S.box(0.08, 1.0, 2.0, mk.glass, roadX(66) - 7.4 + 1.32, 1.8, 66);

  // ---- perimeter fence + gate -----------------------------------------------------------------
  fenceRun(S, -FENCE_X, -FENCE_Z, FENCE_X, -FENCE_Z);
  fenceRun(S, -FENCE_X, -FENCE_Z, -FENCE_X, FENCE_Z);
  fenceRun(S, FENCE_X, -FENCE_Z, FENCE_X, FENCE_Z);
  fenceRun(S, -FENCE_X, FENCE_Z, GATE_X - 8, FENCE_Z);
  fenceRun(S, GATE_X + 8, FENCE_Z, FENCE_X, FENCE_Z);
  for (const s of [-1, 1]) {
    S.box(0.9, 3.4, 0.9, mk.concrete, GATE_X + s * 8, 1.7, FENCE_Z);
    S.box(1.1, 0.2, 1.1, mk.galv, GATE_X + s * 8, 3.5, FENCE_Z);
    S.box(0.3, 0.2, 0.3, lampGlowMaterial, GATE_X + s * 8, 3.7, FENCE_Z);
  }
  S.box(8, 0.1, 0.1, labFenceMetalMat, GATE_X + 12.4, 2.4, FENCE_Z - 0.8);
  S.box(8, 0.1, 0.1, labFenceMetalMat, GATE_X + 12.4, 0.25, FENCE_Z - 0.8);
  for (let i = 0; i <= 16; i++) S.box(0.06, 2.2, 0.06, labFenceMetalMat, GATE_X + 8.4 + i * 0.5, 1.3, FENCE_Z - 0.8);
  S.box(0.2, 0.2, 0.2, mk.dark, GATE_X + 7.9, 0.1, FENCE_Z - 0.8);
  for (const s of [-1, 1]) S.cyl(0.1, 0.1, 5, mk.steel, GATE_X + s * 11.5, 2.5, FENCE_Z + 2.4, 8);
  S.plane(6.2, 1.55, signMat('MERIDIAN INDUSTRIAL WORKS', 'AUTHORISED PERSONNEL ONLY', '#12304f', '#ffffff', '#ffd54a'), GATE_X + 0, 4.4, FENCE_Z + 2.4);
  S.box(0.1, 0.1, 0.1, mk.dark, GATE_X, 3.5, FENCE_Z + 2.4);
  // guard house + raised barrier
  const gh = { x: roadX(82) - 11.2, z: 82 };
  S.box(3.2, 0.2, 3.2, mk.concrete, gh.x, 0.1, gh.z);
  S.tbox(3.0, 2.6, 3.0, mk.panel, gh.x, 1.5, gh.z, 3);
  S.box(3.8, 0.2, 3.8, mk.roof, gh.x, 2.9, gh.z);
  for (const s of [-1, 1]) { S.box(2.0, 1.1, 0.06, mk.glass, gh.x, 1.8, gh.z + s * 1.52); S.box(0.06, 1.1, 2.0, mk.glass, gh.x + s * 1.52, 1.8, gh.z); }
  S.box(0.5, 0.2, 0.3, lampGlowMaterial, gh.x, 2.75, gh.z + 1.7);
  const pv = [roadX(84) - 5.0, 1.0, 84];
  S.box(0.5, 1.0, 0.5, mk.dark, pv[0], 0.5, pv[2]);
  for (let i = 0; i < 6; i++) { const t0 = i / 6, t1 = (i + 1) / 6; S.bar([pv[0] + 2.0 * t0, pv[1] + 5.6 * t0, pv[2]], [pv[0] + 2.0 * t1, pv[1] + 5.6 * t1, pv[2]], 0.06, i % 2 ? mk.red : mk.white, 6); }

  // gate pylons, sign posts, sliding gate leaf, guard house, barrier post
  for (const sg of [-1, 1]) {
    solid({ x: GATE_X + sg * 8, z: FENCE_Z, hw: 0.5, hd: 0.5, height: 3.6, tag: 'industrial-fence' });
    solid({ x: GATE_X + sg * 11.5, z: FENCE_Z + 2.4, r: 0.16, height: 5 });
  }
  solid({ x: GATE_X + 12.4, z: FENCE_Z - 0.8, hw: 4.1, hd: 0.12, height: 2.4, tag: 'industrial-fence' });
  solid({ x: gh.x, z: gh.z, hw: 1.9, hd: 1.9, height: 3 });
  solid({ x: pv[0], z: pv[2], r: 0.4, height: 1.0 });

  // ---- light masts, hydrants, details -----------------------------------------------------------------
  for (const [mx, mz] of [[-100, -80], [-30, -80], [30, -80], [100, -80], [-100, 0], [100, 40], [-100, 80], [-40, 80], [36, 60], [100, 80], [-12, -26], [8, 12]]) mast(mx, mz);
  for (const [hx, hz] of [[-14, -28], [14, -28], [-60, -28], [96, 36], [-70, 24], [40, 40], [-20, 30]]) addHydrant(hx, hz);
  for (const [dx, dz] of [[-44, -26], [6, -62]]) { solid({ x: dx, z: dz, hw: 1.15, hd: 0.75, height: 1.5 }); S.box(2.2, 1.3, 1.4, mk.green, dx, 0.8, dz); S.box(2.3, 0.1, 1.5, mk.dark, dx, 1.5, dz); }
  for (const [px, pz, yw, l] of [[-64, -22, 0.3, 3], [-52, -23, -0.2, 2], [-47, -20, 0.1, 4], [30, -18, 0, 3], [62, -19, 0.2, 2], [70, -17, -0.1, 4]]) addPallet(S, px, pz, yw, l);
  addForklift(S, -58, -20, 2.4); addForklift(S, 44, -17, -0.8); addForklift(S, -38, -17, 1.2);

  // ---- container yard ------------------------------------------------------------------------------------
  for (const bx of [-70, -56]) for (let r = 0; r < 6; r++) {
    const stack = 1 + Math.floor(rnd() * 3);
    if (rnd() < 0.12) continue;
    for (let lvl = 0; lvl < stack; lvl++) addContainer(S, bx, lvl * 2.59 + 0.05, 50 + r * 3.2, 0, pick(mk.boxes));
  }
  addContainer(S, -63, 0.05, 71, PI / 2, pick(mk.boxes));
  addForklift(S, -62, 46, -0.4);

  // ---- substation --------------------------------------------------------------------------------------------
  {
    const sx0 = -104, sx1 = -80, sz0 = 59, sz1 = 77;
    G.tbox(sx1 - sx0, 0.06, sz1 - sz0, mk.gravel, (sx0 + sx1) / 2, 0.08, (sz0 + sz1) / 2, 6);
    fenceRun(S, sx0, sz0, sx1, sz0, 2.4, true); fenceRun(S, sx1, sz0, sx1, sz1, 2.4, true);
    fenceRun(S, sx1, sz1, sx0, sz1, 2.4, true); fenceRun(S, sx0, sz1, sx0, sz0, 2.4, true);
    for (const tx of [-98, -88]) {
      solid({ x: tx + 0.3, z: 66, hw: 2.1, hd: 1.85, height: 4.6, tag: 'industrial-substation' });
      S.box(4, 0.3, 3.6, mk.concrete, tx, 0.25, 66);
      S.box(3.6, 3.0, 3.0, mk.green, tx, 1.9, 66);
      S.box(3.8, 0.2, 3.2, mk.dark, tx, 3.5, 66);
      for (let i = 0; i < 7; i++) S.box(0.08, 2.4, 0.9, mk.green, tx + 1.95, 1.9, 64.6 + i * 0.45);
      for (const bz of [-1, 0, 1]) { S.cyl(0.1, 0.16, 0.9, mk.ceramic, tx + bz * 0.9, 4.0, 66, 8); S.cyl(0.07, 0.07, 0.4, mk.dark, tx + bz * 0.9, 4.65, 66, 8); }
    }
    for (const px of [-100, -92, -84]) { solid({ x: px, z: 71, r: 0.3, height: 7 }); solid({ x: px, z: 74.5, r: 0.3, height: 7 }); S.box(0.3, 7, 0.3, mk.steel, px, 3.5, 71); S.box(0.3, 7, 0.3, mk.steel, px, 3.5, 74.5); S.box(0.3, 0.3, 3.8, mk.steel, px, 7.0, 72.75); }
    for (const bz of [71.6, 72.75, 73.9]) S.bar([-100, 6.8, bz], [-84, 6.8, bz], 0.05, mk.dark, 5);
    for (const px of [-100, -92, -84]) for (const bz of [71.6, 72.75, 73.9]) S.cyl(0.08, 0.08, 0.8, mk.ceramic, px, 6.4, bz, 8);
    solid({ x: -84, z: 62, hw: 2.6, hd: 1.55, height: 3.1, tag: 'industrial-substation' });
    S.box(5, 2.8, 3, mk.panel, -84, 1.4, 62);
    S.box(5.2, 0.2, 3.2, mk.roof, -84, 2.9, 62);
    S.plane(2.4, 0.6, signMat('HIGH VOLTAGE', 'DANGER', '#a8231f', '#ffffff', '#ffe08a'), -91, 2.5, 59.1);
  }

  // ---- tank farm bund -------------------------------------------------------------------------------------------
  {
    const b0 = { x0: 58, x1: 102, z0: -14, z1: 30 }, bw = b0.x1 - b0.x0, bd = b0.z1 - b0.z0, mx = (b0.x0 + b0.x1) / 2, mz = (b0.z0 + b0.z1) / 2;
    G.tbox(bw, 0.06, bd, mk.gravel, mx, 0.08, mz, 8);
    for (const s of [-1, 1]) {
      solid({ x: mx, z: mz + s * bd / 2, hw: bw / 2 + 0.25, hd: 0.3, height: 1.7, tag: 'industrial-bund' });
      solid({ x: mx + s * bw / 2, z: mz, hw: 0.3, hd: bd / 2 + 0.25, height: 1.7, tag: 'industrial-bund' });
      S.tbox(bw + 0.5, 1.6, 0.5, mk.concrete, mx, 0.8, mz + s * bd / 2, 5);
      S.tbox(0.5, 1.6, bd, mk.concrete, mx + s * bw / 2, 0.8, mz, 5);
      S.box(bw + 0.8, 0.12, 0.8, mk.galv, mx, 1.66, mz + s * bd / 2);
      S.box(0.8, 0.12, bd, mk.galv, mx + s * bw / 2, 1.66, mz);
    }
    for (let i = 0; i < 4; i++) { S.box(1.4, 0.4 + i * 0.4, 1.0, mk.concrete, b0.x0 + 3 - i * 0.0 + (-1.4 + i * 0.35), 0.2 + i * 0.2, b0.z1 + 1.3 + (i < 0 ? 0 : 0)); }
    S.box(1.2, 0.1, 1.2, mk.dark, b0.x0 + 3, 0.1, b0.z1 + 1.4);
    S.cyl(0.14, 0.14, 1.1, mk.yellow, b0.x0 - 1.5, 0.55, b0.z1 + 0.5, 8);
    S.plane(2.4, 0.6, signMat('NO NAKED FLAMES', 'TANK FARM', '#a8231f', '#ffffff', '#ffe08a'), b0.x0 + 8, 2.4, b0.z1 + 0.5);
    buildTank(69, -3, 8, 14, mk.tank[0], 'T-101', 'DIESEL');
    buildTank(91, -3, 8, 14, mk.tank[1], 'T-102', 'PETROL');
    buildTank(69, 19, 8, 16, mk.tank[2], 'T-103', 'SOLVENT');
    buildTank(91, 19, 8, 12, mk.tank[3], 'T-104', 'WATER');
  }

  // ---- pipe rack (crosses the access road on a long span) ------------------------------------------------
  {
    const z0 = 14, yT = 7.2, x0 = -66, x1 = 56, portals = [];
    for (let px = -66; px <= 54; px += 12) if (Math.abs(px - roadX(z0)) >= 9) portals.push(px);
    for (const px of portals) {
      for (const s of [-1, 1]) {
        solid({ x: px, z: z0 + s * 2.6, hw: 0.45, hd: 0.45, height: yT, tag: 'industrial-rack' });
        S.box(0.4, yT, 0.4, mk.steel, px, yT / 2, z0 + s * 2.6);
        S.box(0.9, 0.3, 0.9, mk.concrete, px, 0.15, z0 + s * 2.6);
        S.bar([px, yT - 2.2, z0 + s * 2.6], [px, yT, z0 + s * 1.3], 0.07, mk.steel, 5);
      }
      S.box(0.35, 0.5, 5.8, mk.steel, px, yT, z0);
    }
    for (let i = 0; i < portals.length - 1; i++) for (const s of [-1, 1]) S.box(portals[i + 1] - portals[i], 0.35, 0.25, mk.steel, (portals[i] + portals[i + 1]) / 2, yT + 0.12, z0 + s * 2.4);
    const lines = [[-2.0, 0.34, 0], [-1.1, 0.22, 1], [-0.3, 0.28, 2], [0.5, 0.2, 3], [1.3, 0.3, 0], [2.1, 0.16, 4]];
    for (const [dz, r, m] of lines) {
      const y = yT + 0.3 + r;
      S.cyl(r, r, x1 - x0, mk.pipe[m], (x0 + x1) / 2, y, z0 + dz, 10, 0, 0, PI / 2);
      for (const px of portals) S.add(new THREE.TorusGeometry(r + 0.04, 0.04, 5, 12), mk.steel, px, y, z0 + dz, 0, PI / 2, 0);
      for (const ex of [x0, x1]) { S.bar([ex, y, z0 + dz], [ex, 0.6, z0 + dz], r, mk.pipe[m], 8); S.sph(r * 1.25, mk.pipe[m], ex, y, z0 + dz); }
    }
    for (const ex of [x0, x1]) S.box(1.2, 0.6, 5.6, mk.steel, ex, 0.3, z0);
  }

  // ---- silo conveyor gantry + loading spout -----------------------------------------------------------------
  {
    const gx = 96, y0 = 24.6;
    S.strut([gx, y0 + 4, -40], [gx, y0 + 4, -64], 0.5, mk.steel);
    S.box(1.6, 1.4, 25, mk.galv, gx, y0 + 3.2, -52);
    S.strut([gx, y0 + 4, -64], [gx - 18, 14, -66], 0.4, mk.steel);
  }

  // ---- the buildings --------------------------------------------------------------------------------------------
  buildProductionHall(PH.x, PH.z, PH.w, PH.d, 9);
  buildWarehouse(WH.x, WH.z, WH.w, WH.d, WH.h, mk.wallA, 'MERIDIAN LOGISTICS', 'DISTRIBUTION CENTRE');
  buildBoilerHouse(-2, -62, 20, 16, 13);
  buildStack(-8, -80, 42, 1.9, 1.2);
  buildStack(2, -80, 36, 1.7, 1.1);
  buildAdmin(62, 48, 32, 18);
  for (let i = 0; i < 3; i++) buildSilo(96, -64 + i * 12, 4.5, 14);
  buildColumn(-94, -2, 2.4, 28, [6, 12, 18, 24]);
  buildColumn(-84, -2, 1.8, 22, [5, 10, 15, 20]);
  buildHeater(-72, -2);
  buildVesselGroup(-92, 9, 1.2, 8);
  buildVesselGroup(-81, 11, 0.8, 8);
  buildVesselGroup(-81, 15, 0.8, 8);
  buildCoolingTower(-92, 40, 18, 8);
  // process pumps, interconnecting pipework and flare
  for (let i = 0; i < 4; i++) {
    const px = -96 + i * 4, pz = 19;
    S.box(2.2, 0.25, 1.4, mk.concrete, px, 0.15, pz); S.box(1.0, 0.7, 0.8, mk.dark, px - 0.4, 0.6, pz);
    S.cyl(0.4, 0.4, 0.9, mk.green, px + 0.5, 0.8, pz, 12, 0, 0, PI / 2); S.sph(0.45, mk.steel, px - 0.5, 0.85, pz);
    S.bar([px - 0.5, 1.3, pz], [px - 0.5, 4.5, pz], 0.12, mk.pipe[i % 5], 8);
  }
  S.bar([-91.6, 29, -2], [-85.8, 29, -2], 0.3, mk.pipe[0], 10);
  S.bar([-75, 3, 0.8], [-92.4, 3, 0.8], 0.25, mk.pipe[1], 8);
  S.bar([-92.4, 3, 0.8], [-92.4, 0.8, 5], 0.2, mk.pipe[1], 8);
  S.bar([-84, 2, 0.5], [-84, 2, 12], 0.2, mk.pipe[2], 8);
  S.bar([-70.5, 1.0, 5], [-66, 1.0, 14], 0.18, mk.pipe[3], 8);
  {
    const fx = -106, fz = 20, fh = 38;
    S.cyl(0.55, 0.7, fh, mk.steel, fx, fh / 2, fz, 12);
    S.cyl(0.9, 0.55, 2.5, mk.steel, fx, fh + 1.2, fz, 12);
    S.cone = null;
    S.B.add(new THREE.ConeGeometry(0.28, 0.9, 8), mk.flame, M(fx, fh + 3.1, fz));
    for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2 + 0.5; S.bar([fx, fh - 4, fz], [fx + Math.cos(a) * 12, 0.2, fz + Math.sin(a) * 12], 0.02, mk.dark, 4); S.box(0.5, 0.3, 0.5, mk.concrete, fx + Math.cos(a) * 12, 0.15, fz + Math.sin(a) * 12); }
    S.cyl(1.2, 1.4, 0.4, mk.concrete, fx, 0.2, fz, 12);
  }

  S.flush();
  G.flush().forEach(m => { m.castShadow = true; m.receiveShadow = true; });
}
