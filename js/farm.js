import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function createFarmKit(deps) {
  const { scene, structures, FARM_PLOTS, FARMSTEADS, WATER_TANKS,
    createBatcher, labTex, labTiledBox, createSurfaceTexture, terrainHeightAt,
    lampPoleMaterial, lampGlowMaterial, litWindowMaterial,
    onSoilMaterial = () => {}, WORLD_BOUNDS, RING_ROAD_RADIUS, LAKE,
    RIVER_BANK_OFFSET, WINDMILL_CLUSTER_ANCHORS, VILLAGE_CENTERS,
    LAB_POSITION, INDUSTRIAL_CENTER, isPointOnRoad, isPointOnRuralRoad,
    nearBypass, isRiverOrLakeAt, terrainDistanceToRiver,
    registerDirtTrack = () => {}, registerFarmCollider = () => {} } = deps;
  const PI = Math.PI;
  const rnd = () => Math.random();
  const rr = (a, b) => a + rnd() * (b - a);
  const _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0), _fwd = new THREE.Vector3(0, 0, 1);
  const M = (x, y, z, rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_e.set(rx, ry, rz)), _one);
  const TP = (P, v) => { const p = new THREE.Vector3(v[0], v[1], v[2]).applyMatrix4(P); return [p.x, p.y, p.z]; };

  const ctex = (w, h, draw, repeat = true) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    return labTex(c, repeat);
  };
  const speckle = (g, w, h, n, cols, a = 0.3, max = 2) => {
    for (let i = 0; i < n; i++) {
      g.globalAlpha = rnd() * a; g.fillStyle = cols[(rnd() * cols.length) | 0];
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * max, 1 + rnd() * max);
    }
    g.globalAlpha = 1;
  };
  const fitUV = (geo, us, vs) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * us, uv.getY(i) * vs);
    return geo;
  };
  const prism = (pts, thick) => {
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), { depth: thick, bevelEnabled: false });
    geo.translate(0, 0, -thick / 2);
    return geo;
  };

  const plankTex = (base, seam) => ctex(128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      const x = i * 32;
      g.fillStyle = `rgba(0,0,0,${0.04 + rnd() * 0.12})`; g.fillRect(x, 0, 32, h);
      for (let k = 0; k < 12; k++) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${rnd() * 0.08})`;
        g.fillRect(x + 2 + rnd() * 28, rnd() * h, 1 + rnd() * 1.5, 12 + rnd() * 70);
      }
      g.fillStyle = seam; g.fillRect(x, 0, 2, h);
    }
  });
  const clapTex = (base) => ctex(64, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(0, i * 16, w, 2);
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, i * 16 + 13, w, 3);
    }
    speckle(g, w, h, 120, ['#000', '#fff'], 0.05, 2);
  });
  const roofTex = (base, rust) => ctex(128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {
      g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(0, i * 16, w, 5);
      g.fillStyle = 'rgba(0,0,0,0.26)'; g.fillRect(0, i * 16 + 9, w, 5);
    }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${rust},${rnd() * 0.16})`; g.fillRect(rnd() * w, rnd() * h, 10 + rnd() * 50, 1 + rnd() * 5); }
  });
  const corrWallTex = (base) => ctex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 32; i++) {
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(i * 8, 0, 3, h);
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(i * 8 + 5, 0, 3, h);
    }
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(60,40,25,${rnd() * 0.09})`; g.fillRect(rnd() * w, rnd() * h * 0.5, 1 + rnd() * 3, 30 + rnd() * 140); }
  });
  const shingleTex = (base) => ctex(128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) {
      const off = (r % 2) * 16;
      g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rnd() * 0.12})`; g.fillRect(c * 32 + off + 1, r * 16 + 1, 30, 14);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(c * 32 + off, r * 16 + 14, 32, 2); g.fillRect(c * 32 + off, r * 16, 1, 16);
    }
  });
  const staveTex = () => ctex(128, 128, (g, w, h) => {
    g.fillStyle = '#b4b1a4'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) {
      const y = r * 32, off = (r % 2) * 32;
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, y, w, 2);
      for (let c = 0; c < 3; c++) g.fillRect(c * 64 + off, y, 2, 32);
    }
    speckle(g, w, h, 200, ['#6e6a5e', '#d4d1c4'], 0.25, 2);
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(40,35,20,${rnd() * 0.08})`; g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 4, 20 + rnd() * 80); }
  });
  const brickTex = (base) => ctex(128, 128, (g, w, h) => {
    g.fillStyle = '#6e5f55'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < h / 8; r++) for (let c = -1; c < w / 20 + 1; c++) {
      const s = 1 + (rnd() - 0.5) * 0.28, off = (r % 2) * 10;
      g.fillStyle = `rgb(${Math.min(255, base[0] * s) | 0},${Math.min(255, base[1] * s) | 0},${Math.min(255, base[2] * s) | 0})`;
      g.fillRect(c * 20 + off + 1, r * 8 + 1, 18, 6);
    }
  });
  const hayTex = () => ctex(128, 128, (g, w, h) => {
    g.fillStyle = '#c9a85a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      g.strokeStyle = `rgba(${rnd() < 0.5 ? '120,90,30' : '235,205,120'},${0.2 + rnd() * 0.4})`; g.lineWidth = 1 + rnd();
      const x = rnd() * w, y = rnd() * h, a = rnd() * PI;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14); g.stroke();
    }
  });
  const soilTex = (lo, hi, sp) => ctex(64, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, lo); gr.addColorStop(0.5, hi); gr.addColorStop(1, lo);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 280, sp, 0.35, 2);
  });
  const textTex = (l1, l2, fg, w = 512, h = 128) => ctex(w, h, (g) => {
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg;
    g.font = `bold ${h * 0.42}px Arial, sans-serif`; g.fillText(l1, w / 2, l2 ? h * 0.36 : h / 2);
    if (l2) { g.font = `${h * 0.22}px Arial, sans-serif`; g.fillText(l2, w / 2, h * 0.78); }
    for (let i = 0; i < 160; i++) { g.clearRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2); }
  }, false);

  const wheatTex = () => ctex(128, 256, (g, w, h) => {
    g.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      const x0 = 10 + i * 11.5 + (rnd() - 0.5) * 6, lean = (rnd() - 0.5) * 28, top = 18 + rnd() * 26, tx = x0 + lean, ey = top + 34, sd = i % 2 ? 1 : -1;
      g.strokeStyle = rnd() < 0.5 ? '#b3a04a' : '#a8933f'; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(x0, h); g.quadraticCurveTo(x0 + lean * 0.15, h * 0.55, tx, ey); g.stroke();
      g.fillStyle = '#8f9a45'; g.beginPath(); g.moveTo(x0, h * 0.8);
      g.quadraticCurveTo(x0 + sd * 18, h * 0.62, x0 + sd * 30, h * 0.58); g.quadraticCurveTo(x0 + sd * 10, h * 0.7, x0, h * 0.8); g.fill();
      g.fillStyle = '#d9b95a';
      for (let k = 0; k < 9; k++) { g.beginPath(); g.ellipse(tx + (k % 2 ? -2.6 : 2.6), ey - k * 3.7, 2.6, 4.4, k % 2 ? -0.4 : 0.4, 0, PI * 2); g.fill(); }
      g.strokeStyle = '#e8d38a'; g.lineWidth = 0.8;
      for (let k = 0; k < 8; k++) { const sx = k % 2 ? -1 : 1; g.beginPath(); g.moveTo(tx + sx * 2.6, ey - k * 3.7); g.lineTo(tx + sx * 5.5, ey - k * 3.7 - 11); g.stroke(); }
    }
  });
  const cornTex = () => ctex(128, 256, (g, w, h) => {
    g.lineCap = 'round';
    g.strokeStyle = '#6b8c32'; g.lineWidth = 5; g.beginPath(); g.moveTo(64, h); g.lineTo(64, 40); g.stroke();
    for (let i = 0; i < 7; i++) {
      const y = h - 22 - i * 28, side = i % 2 ? 1 : -1, len = 46 + rnd() * 14, droop = 14 + rnd() * 14;
      g.fillStyle = i % 3 ? '#5f9234' : '#6ea03c';
      g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(64 + side * len * 0.6, y - 26, 64 + side * len, y + droop);
      g.quadraticCurveTo(64 + side * len * 0.55, y - 10, 64, y + 5); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(64, y + 1); g.quadraticCurveTo(64 + side * len * 0.5, y - 14, 64 + side * len * 0.9, y + droop - 2); g.stroke();
    }
    g.fillStyle = '#8cae45'; g.beginPath(); g.ellipse(76, 118, 8, 22, -0.3, 0, PI * 2); g.fill();
    g.fillStyle = '#e6c84e'; g.beginPath(); g.ellipse(78, 98, 3, 6, -0.3, 0, PI * 2); g.fill();
    g.strokeStyle = '#cdb866'; g.lineWidth = 1.6;
    for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(64, 44); g.quadraticCurveTo(64 + (k - 3) * 5, 22, 64 + (k - 3) * 9, 10 + Math.abs(k - 3) * 3); g.stroke(); }
  });
  const soyTex = () => ctex(128, 128, (g) => {
    for (let i = 0; i < 46; i++) {
      const a = -PI * (0.05 + 0.9 * rnd()), r = rnd() * 52, x = 64 + Math.cos(a) * r * 1.1, y = 118 + Math.sin(a) * r * 1.2;
      g.fillStyle = `hsl(${95 + rnd() * 20},${45 + rnd() * 20}%,${28 + rnd() * 18}%)`;
      g.beginPath(); g.ellipse(x, y, 9 + rnd() * 5, 6 + rnd() * 3, rnd() * PI, 0, PI * 2); g.fill();
    }
  });
  const sunTex = () => ctex(128, 256, (g, w, h) => {
    g.strokeStyle = '#4f7a2c'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(64, h); g.lineTo(64, 86); g.stroke();
    for (let i = 0; i < 4; i++) { const y = h - 30 - i * 34, s = i % 2 ? 1 : -1; g.fillStyle = '#4d8030'; g.beginPath(); g.ellipse(64 + s * 20, y, 22, 10, s * -0.5, 0, PI * 2); g.fill(); }
    g.save(); g.translate(64, 56);
    for (let k = 0; k < 20; k++) { g.rotate(PI * 2 / 20); g.fillStyle = k % 2 ? '#f2c316' : '#f7d23a'; g.beginPath(); g.ellipse(0, -30, 6, 14, 0, 0, PI * 2); g.fill(); }
    g.fillStyle = '#3d2711'; g.beginPath(); g.arc(0, 0, 20, 0, PI * 2); g.fill();
    g.fillStyle = '#6b4a1e';
    for (let k = 0; k < 30; k++) { const a = rnd() * PI * 2, r = Math.sqrt(rnd()) * 17; g.fillRect(Math.cos(a) * r, Math.sin(a) * r, 2, 2); }
    g.restore();
  });
  const tuftTex = () => ctex(64, 128, (g, w, h) => {
    g.lineCap = 'round'; g.lineWidth = 2.2;
    for (let i = 0; i < 14; i++) {
      const x = 32 + (rnd() - 0.5) * 26, tip = x + (rnd() - 0.5) * 30, top = 14 + rnd() * 50;
      g.strokeStyle = `hsl(${70 + rnd() * 30},${40 + rnd() * 20}%,${30 + rnd() * 20}%)`;
      g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + (tip - x) * 0.2, h * 0.5, tip, top); g.stroke();
    }
  });

  const mat = (color, metalness = 0.1, roughness = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const mkTex = (map, roughness, metalness = 0.05, extra = {}) => {
    const material = new THREE.MeshStandardMaterial({ map, roughness, metalness, ...extra });
    if (map?.userData?.surfaceNormalMap) {
      material.normalMap = map.userData.surfaceNormalMap;
      material.normalScale.set(0.22, 0.22);
      material.roughnessMap = map.userData.surfaceRoughnessMap;
    }
    return material;
  };
  const offsetMat = (m, f) => { m.polygonOffset = true; m.polygonOffsetFactor = f; m.polygonOffsetUnits = f; return m; };
  const mk = {
    barn: mkTex(plankTex('#8e2f27', 'rgba(30,5,5,0.55)'), 0.85, 0),
    barnDoor: mkTex(plankTex('#7a2620', 'rgba(20,0,0,0.6)'), 0.85, 0),
    clap: mkTex(clapTex('#e4e1d4'), 0.8, 0),
    roof: mkTex(roofTex('#7d3b2c', '110,50,30'), 0.65, 0.35),
    roofGalv: mkTex(roofTex('#a5adb2', '90,70,50'), 0.5, 0.55),
    roofCap: mat(0x5a2a22, 0.4, 0.6),
    shingle: mkTex(shingleTex('#4a4846'), 0.95, 0),
    porchRoof: mkTex(roofTex('#6a7076', '80,60,40'), 0.55, 0.4),
    wallMetal: mkTex(corrWallTex('#8f9aa0'), 0.6, 0.3),
    stave: mkTex(staveTex(), 0.9, 0),
    binMetal: mkTex(roofTex('#c4cacd', '120,100,80'), 0.4, 0.6),
    brick: mkTex(brickTex([150, 78, 58]), 0.95, 0),
    stone: mkTex(createSurfaceTexture('#85807a', ['#6b665f', '#9a958c', '#5f5b55'], 1, 1), 0.95, 0),
    concrete: mkTex(createSurfaceTexture('#a09d93', ['#8a877e', '#b4b1a7', '#7d7a72'], 1, 1), 0.92, 0),
    yard: offsetMat(mkTex(createSurfaceTexture('#8b7d66', ['#6e6350', '#a39580', '#74685a'], 1, 1), 1, 0), -1),
    drive: offsetMat(mkTex(createSurfaceTexture('#6f6452', ['#564c3e', '#8a7d68', '#4a4136'], 1, 1), 1, 0), -2),
    lawn: offsetMat(mkTex(createSurfaceTexture('#3f6a30', ['#2e5224', '#58863f', '#6a9a4a'], 1, 1), 1, 0), -2),
    headland: offsetMat(mkTex(createSurfaceTexture('#6d5e44', ['#53472f', '#85765a', '#47402c'], 1, 1), 1, 0), -1),
    meadow: offsetMat(mkTex(createSurfaceTexture('#5d7a38', ['#4b6a2e', '#7d8f45', '#8a8f4e'], 1, 1), 1, 0), -1),
    hay: mkTex(hayTex(), 0.95, 0),
    bale: mat(0xdfe6e0, 0.1, 0.35),
    trim: mat(0xefece2, 0, 0.65),
    trimWhite: mat(0xf2efe6, 0, 0.6),
    shutter: mat(0x2f4a38, 0, 0.7),
    doorHouse: mat(0x2c5b66, 0.1, 0.5),
    wood: mat(0x8a6a44, 0, 0.9),
    post: mat(0x6b5538, 0, 0.95),
    log: mat(0x7a5a38, 0, 0.95),
    wire: mat(0x3a3d40, 0.7, 0.5),
    rope: mat(0xb89a62, 0, 0.9),
    galv: mat(0xb2b9be, 0.85, 0.32),
    steel: mat(0x7d858b, 0.8, 0.4),
    dark: mat(0x23282c, 0.7, 0.45),
    black: mat(0x0c0d0e, 0.3, 0.8),
    white: mat(0xe9ebea, 0.15, 0.45),
    yellow: mat(0xe0b62d, 0.2, 0.5),
    red: mat(0xa8231f, 0.3, 0.5),
    grating: mat(0x3a3f43, 0.7, 0.5),
    chute: mat(0x6b6f72, 0.7, 0.45),
    domeGreen: mat(0x4a6a52, 0.6, 0.4),
    ceramic: mat(0x7a4a2e, 0.2, 0.4),
    glass: new THREE.MeshStandardMaterial({ color: 0x1e3a4d, emissive: 0x07141e, emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.08 }),
    water: mat(0x2f6f86, 0.2, 0.15),
    tire: mat(0x0c0d0e, 0, 1),
    jdGreen: mat(0x2f6b34, 0.3, 0.45),
    massRed: mat(0xb02a22, 0.3, 0.45),
    trunk: mat(0x4b3524, 0, 1),
    pine: mat(0x214a28, 0, 0.95),
    leaf: mat(0x3a6a2a, 0, 0.95),
    leaf2: mat(0x4a7a30, 0, 0.95),
    rock: mat(0x77746c, 0, 1),
    shirt: mat(0x3a5a8a, 0, 0.9),
    tankPaint: mat(0xcfd6db, 0.35, 0.45),
    tankRoof: mat(0x9aa3a8, 0.6, 0.35),
    pipeBlue: mat(0x2f6aa8, 0.3, 0.5),
    barnText: mkTex(textTex('HARVEST HOME FARM', 'EST. 1927', '#efe9da'), 0.9, 0, { transparent: true, alphaTest: 0.25 }),
    tankSign: mkTex(textTex('FARM WATER', '', '#1a1d20', 256, 64), 0.8, 0, { transparent: true, alphaTest: 0.25 })
  };
  const soilMats = {
    loam: offsetMat(mkTex(soilTex('#3a2c1e', '#6a523a', ['#2a1f15', '#7d6446', '#4a3a28']), 1, 0), -2),
    dry: offsetMat(mkTex(soilTex('#6a5438', '#9a8058', ['#524230', '#b79a6c', '#6f5a3c']), 1, 0), -2),
    red: offsetMat(mkTex(soilTex('#5a3322', '#8a5236', ['#42261a', '#a56a48', '#5e3a28']), 1, 0), -2)
  };
  Object.values(soilMats).forEach(onSoilMaterial);
    const PART = new Map([   // [category, debris colour, kg/m² (areal mass), plate?]
    [mk.roof, ['roof', 0x7d3b2c, 7, 1]], [mk.roofGalv, ['roof', 0xa5adb2, 5, 1]], [mk.roofCap, ['roof', 0x5a2a22, 9, 0]],
    [mk.shingle, ['roof', 0x4a4846, 12, 1]], [mk.porchRoof, ['roof', 0x6a7076, 5, 1]], [mk.domeGreen, ['roof', 0x4a6a52, 6, 1]],
    [mk.barn, ['wall', 0x8e2f27, 16, 1]], [mk.barnDoor, ['wall', 0x7a2620, 18, 1]], [mk.clap, ['wall', 0xe4e1d4, 14, 1]],
    [mk.wallMetal, ['wall', 0x8f9aa0, 7, 1]], [mk.stave, ['wall', 0xb4b1a4, 220, 0]], [mk.binMetal, ['wall', 0xc4cacd, 8, 1]],
    [mk.brick, ['wall', 0x964e3a, 180, 0]], [mk.glass, ['glass', 0x4a6a7a, 10, 1]],
    [mk.trim, ['trim', 0xefece2, 10, 1]], [mk.trimWhite, ['trim', 0xf2efe6, 10, 1]], [mk.shutter, ['trim', 0x2f4a38, 9, 1]], [mk.doorHouse, ['trim', 0x2c5b66, 14, 1]],
    [mk.hay, ['cargo', 0xc9a85a, 140, 0]], [mk.bale, ['cargo', 0xdfe6e0, 140, 0]]
  ]);
  PART.set(litWindowMaterial, ['glass', 0xffefdc, 10, 1]);
  for (const m of [mk.stone, mk.concrete, mk.yard, mk.drive, mk.lawn, mk.headland, mk.meadow]) PART.set(m, ['ground']);
  const makeTrackTexture = (base, colors, seedCount) => ctex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < seedCount; i++) {
      const color = colors[(rnd() * colors.length) | 0];
      g.globalAlpha = 0.12 + rnd() * 0.34; g.fillStyle = color;
      const x = rnd() * w, y = rnd() * h, s = 1 + rnd() * 4;
      if (rnd() < 0.72) {
        g.beginPath(); g.ellipse(x, y, s * (1 + rnd() * 1.5), s * 0.65, rnd() * PI, 0, PI * 2); g.fill();
      } else {
        g.fillRect(x, y, s, s);
      }
    }
    g.globalAlpha = 1;
    // Faint lengthwise tire scuffs baked into the repeating dirt pattern.
    for (const x of [64, 192]) {
      g.strokeStyle = 'rgba(42,32,22,0.20)'; g.lineWidth = 7;
      g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x - 5, 70, x + 5, 185, x, h); g.stroke();
    }
  });
  const offroadShoulderMat = new THREE.MeshStandardMaterial({
    map: makeTrackTexture('#75664c', ['#3e382c', '#a0906e', '#596044', '#b2a17a'], 2600),
    roughness: 1, metalness: 0
  });
  const offroadSurfaceMat = new THREE.MeshStandardMaterial({
    map: makeTrackTexture('#705435', ['#4e3928', '#927148', '#a1885b', '#4f4a37'], 3400),
    roughness: 1, metalness: 0
  });
  const offroadRutMat = new THREE.MeshStandardMaterial({
    map: makeTrackTexture('#493927', ['#382c20', '#70543a', '#2e2a22'], 1800),
    roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
  });
  onSoilMaterial(offroadShoulderMat);
  onSoilMaterial(offroadSurfaceMat);
  onSoilMaterial(offroadRutMat);

  const kit = (target, shadow = true) => {
    const B = createBatcher(target, shadow), k = { B };
    k.add = (geo, m, x, y, z, rx, ry, rz) => B.add(geo, m, M(x, y, z, rx, ry, rz));
    k.box = (w, h, d, m, x, y, z, rx, ry, rz) => B.add(new THREE.BoxGeometry(w, h, d), m, M(x, y, z, rx, ry, rz));
    k.tbox = (w, h, d, m, x, y, z, tile = 1, rx, ry, rz) => B.add(labTiledBox(w, h, d, tile), m, M(x, y, z, rx, ry, rz));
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
    k.flush = () => {
      const out = B.flush();
      for (const m of out) m.userData.part = PART.get(m.material) || ['frame', m.material.color ? m.material.color.getHex() : 0x6b5538, 0, 0];
      return out;
    };
    return k;
  };

  function addFarmProp(parent, build, x = 0, z = 0, tag = 'misc') {
    const object = new THREE.Group();
    object.userData.farmProp = true; object.userData.tag = tag;
    object.position.set(x, 0, z);
    parent.add(object);
    const structureStart = structures.length;
    const propKit = kit(object);
    build(propKit);
    propKit.flush();
    if (x !== 0 || z !== 0) object.traverse(child => {
      const positions = child.isMesh && child.geometry?.attributes?.position;
      if (!positions) return;
      for (let i = 0; i < positions.count; i++) positions.setXYZ(i, positions.getX(i) - x, positions.getY(i), positions.getZ(i) - z);
      positions.needsUpdate = true;
      child.geometry.computeBoundingBox();
      child.geometry.computeBoundingSphere();
    });
    const record = { object, type: 'farmProp', destroyed: false, farmColliders: [] };
    for (let i = structureStart; i < structures.length; i++) {
      if (structures[i].type === 'farmCollider') record.farmColliders.push(structures[i]);
    }
    structures.push(record);
    return object;
  }

  const roofSlab = (b, m, axis, u1, y1, u2, y2, t, span, ext = 0.15, tile = 2) => {
    const du = u2 - u1, dy = y2 - y1, len = Math.hypot(du, dy) + ext * 2, ang = Math.atan2(dy, du);
    const mu = (u1 + u2) / 2 - Math.sin(ang) * t / 2, my = (y1 + y2) / 2 + Math.cos(ang) * t / 2;
    if (axis === 'x') b.tbox(len, t, span, m, mu, my, 0, tile, 0, 0, ang);
    else b.tbox(span, t, len, m, 0, my, mu, tile, -ang, 0, 0);
  };
  const ladder = (b, x, z, y0, y1, ry = 0, cage = true) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    const L = (lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
    b.bar(L(-0.25, y0, 0), L(-0.25, y1, 0), 0.025, mk.galv, 5);
    b.bar(L(0.25, y0, 0), L(0.25, y1, 0), 0.025, mk.galv, 5);
    for (let y = y0 + 0.4; y < y1; y += 0.4) b.bar(L(-0.25, y, 0), L(0.25, y, 0), 0.015, mk.galv, 4);
    if (cage && y1 - y0 > 3) for (let y = y0 + 2.4; y < y1; y += 1.2) { const p = L(0, y, 0.35); b.add(new THREE.TorusGeometry(0.4, 0.015, 4, 12), mk.galv, p[0], y, p[2], 0, ry, 0); }
  };
  const railRing = (b, r, y, h = 1.0, posts = 12) => {
    for (let i = 0; i < posts; i++) { const a = i / posts * PI * 2; b.bar([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a) * r, y + h, Math.sin(a) * r], 0.025, mk.yellow, 4); }
    b.add(new THREE.TorusGeometry(r, 0.03, 4, 32), mk.yellow, 0, y + h, 0, PI / 2, 0, 0);
    b.add(new THREE.TorusGeometry(r, 0.025, 4, 32), mk.yellow, 0, y + h * 0.5, 0, PI / 2, 0, 0);
  };
  const fenceLine = (b, x1, z1, x2, z2, gap = null, rails = 3, registerCollider = null) => {
    const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const segs = gap ? [[0, gap[0]], [gap[1], L]] : [[0, L]];
    for (const [s0, s1] of segs) {
      if (s1 - s0 < 0.5) continue;
      const a = [x1 + ux * s0, z1 + uz * s0], c = [x1 + ux * s1, z1 + uz * s1];
      registerCollider?.((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (s1 - s0) / 2, 0.3, Math.atan2(uz, ux));
      const n = Math.max(1, Math.round((s1 - s0) / 4));
      for (let i = 0; i <= n; i++) { const t = i / n; b.box(0.14, 1.35, 0.14, mk.post, a[0] + (c[0] - a[0]) * t, 0.67, a[1] + (c[1] - a[1]) * t); }
      for (let r = 0; r < rails; r++) { const y = 0.45 + r * (0.8 / Math.max(1, rails - 1)); b.bar([a[0], y, a[1]], [c[0], y, c[1]], 0.014, mk.wire, 3); }
    }
  };
  const tree = (b, x, z, s = 1, registerCollider = null) => {
    registerCollider?.(x, z, 0.42 * s, 0.42 * s, 0);
    b.cyl(0.2 * s, 0.3 * s, 2.4 * s, mk.trunk, x, 1.2 * s, z, 6);
    if (rnd() < 0.55) {
      b.add(new THREE.ConeGeometry(2.1 * s, 5 * s, 8), mk.pine, x, 4.4 * s, z);
      b.add(new THREE.ConeGeometry(1.6 * s, 4 * s, 8), mk.pine, x, 6.5 * s, z);
    } else {
      b.add(new THREE.IcosahedronGeometry(2 * s, 0), mk.leaf, x, 4.2 * s, z);
      b.add(new THREE.IcosahedronGeometry(1.5 * s, 0), mk.leaf2, x + 0.8 * s, 5.4 * s, z - 0.5 * s);
    }
  };
  const roundBale = (b, x, z, yaw, wrap = false, y = 0) => {
    const r = 0.72;
    b.cyl(r, r, 1.2, wrap ? mk.bale : mk.hay, x, y + r, z, 14, 0, yaw, PI / 2);
  };
  const baleStack = (b, x, z, yaw, wrap = false) => {
    const px = Math.sin(yaw) * 0.73, pz = Math.cos(yaw) * 0.73;
    roundBale(b, x + px, z + pz, yaw, wrap);
    roundBale(b, x - px, z - pz, yaw, wrap);
    roundBale(b, x, z, yaw, wrap, 1.25);
  };
  const rectStack = (b, x, z, yaw, nx, nz, ny) => {
    const P = M(x, 0, z, 0, yaw, 0);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) for (let k = 0; k < ny; k++)
      b.at(P, new THREE.BoxGeometry(0.92, 0.46, 0.46), mk.hay, (i - (nx - 1) / 2) * 0.94 + (k % 2) * 0.2, 0.23 + k * 0.47, (j - (nz - 1) / 2) * 0.48);
  };
  const tractor = (b, x, z, yaw, paint, scale = 1.15) => {
    const P = M(x, 0, z, 0, yaw, 0);
    P.scale(new THREE.Vector3(scale, scale, scale));
    const at = (geo, m, lx, ly, lz, rx, ry, rz) => b.at(P, geo, m, lx, ly, lz, rx, ry, rz);
    at(new THREE.BoxGeometry(1.6, 0.35, 3.8), mk.dark, 0, 0.95, 0.2);
    at(new RoundedBoxGeometry(1.5, 1.1, 2.4, 2, 0.12), paint, 0, 1.55, 1.3);
    at(new THREE.BoxGeometry(1.52, 0.12, 2.42), mk.yellow, 0, 1.12, 1.3);
    at(new THREE.BoxGeometry(1.3, 0.55, 0.1), mk.dark, 0, 1.45, 2.52);
    at(new THREE.BoxGeometry(1.0, 0.5, 0.35), mk.dark, 0, 0.95, 2.7);
    at(new THREE.BoxGeometry(1.8, 0.12, 1.9), mk.dark, 0, 1.8, -1.0);
    at(new THREE.BoxGeometry(1.76, 1.55, 1.8), mk.glass, 0, 2.65, -1.0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) at(new THREE.BoxGeometry(0.1, 1.7, 0.1), paint, sx * 0.9, 2.65, -1.0 + sz * 0.95);
    at(new THREE.BoxGeometry(2.0, 0.14, 2.2), paint, 0, 3.5, -1.0);
    for (const sx of [-1, 1]) {
      at(new THREE.CylinderGeometry(0.95, 0.95, 0.55, 18), mk.tire, sx * 1.1, 0.95, -1.2, 0, 0, PI / 2);
      at(new THREE.CylinderGeometry(0.42, 0.42, 0.6, 12), mk.yellow, sx * 1.1, 0.95, -1.2, 0, 0, PI / 2);
      at(new THREE.BoxGeometry(0.75, 0.12, 1.9), paint, sx * 1.1, 2.0, -1.2);
      at(new THREE.CylinderGeometry(0.6, 0.6, 0.38, 14), mk.tire, sx * 0.95, 0.6, 1.9, 0, 0, PI / 2);
      at(new THREE.CylinderGeometry(0.26, 0.26, 0.42, 10), mk.yellow, sx * 0.95, 0.6, 1.9, 0, 0, PI / 2);
      at(new THREE.BoxGeometry(0.3, 0.2, 0.08), lampGlowMaterial, sx * 0.55, 1.75, 2.54);
      at(new THREE.BoxGeometry(0.2, 0.1, 0.2), lampGlowMaterial, sx * 0.85, 3.64, -1.9);
    }
    at(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 8), mk.dark, 0.5, 2.5, 1.9);
    at(new THREE.CylinderGeometry(0.09, 0.07, 0.12, 8), mk.dark, 0.5, 3.12, 1.9);
    at(new THREE.BoxGeometry(0.4, 0.3, 0.5), mk.dark, 0, 0.8, -2.4);
  };
  const wagon = (b, x, z, yaw, loaded = true) => {
    const P = M(x, 0, z, 0, yaw, 0);
    b.at(P, new THREE.BoxGeometry(2.6, 0.2, 6), mk.wood, 0, 1.1, 0);
    b.at(P, new THREE.BoxGeometry(2.4, 0.3, 5.8), mk.dark, 0, 0.9, 0);
    for (const sx of [-1, 1]) {
      b.at(P, new THREE.BoxGeometry(0.1, 0.5, 6), mk.wood, sx * 1.25, 1.45, 0);
      for (const wz of [-2, 2]) b.at(P, new THREE.CylinderGeometry(0.62, 0.62, 0.3, 14), mk.tire, sx * 1.15, 0.62, wz, 0, 0, PI / 2);
    }
    b.at(P, new THREE.BoxGeometry(2.6, 0.5, 0.1), mk.wood, 0, 1.45, -3);
    b.at(P, new THREE.BoxGeometry(0.12, 0.12, 2.6), mk.dark, 0, 0.9, 4.2);
    if (loaded) for (let k = 0; k < 3; k++) for (let i = 0; i < 2; i++) for (let j = 0; j < 5 - k; j++)
      b.at(P, new THREE.BoxGeometry(0.92, 0.46, 0.46), mk.hay, (i - 0.5) * 0.94 + (k % 2) * 0.1, 1.45 + k * 0.47 + 0.0, -2.2 + j * 0.95 + k * 0.45);
  };
  const windpump = (b, x, z, yaw) => {
    const P = M(x, 0, z, 0, yaw, 0), T = (v) => TP(P, v), H = 9;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.box(0.5, 0.2, 0.5, mk.concrete, ...T([sx * 1.4, 0.1, sz * 1.4]));
      b.bar(T([sx * 1.4, 0.2, sz * 1.4]), T([sx * 0.4, H, sz * 0.4]), 0.06, mk.galv, 5);
    }
    for (const y of [2.5, 5.0, 7.5]) {
      const r = 1.4 - (1.4 - 0.4) * (y / H), r2 = 1.4 - (1.4 - 0.4) * ((y + 2.5) / H);
      for (const [a, c] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) {
        b.bar(T([a[0] * r, y, a[1] * r]), T([c[0] * r, y, c[1] * r]), 0.03, mk.galv, 4);
        if (y < 7.5) b.bar(T([a[0] * r, y, a[1] * r]), T([c[0] * r2, y + 2.5, c[1] * r2]), 0.02, mk.galv, 4);
      }
    }
    b.add(new THREE.BoxGeometry(1.1, 0.12, 1.1), mk.galv, ...T([0, H + 0.05, 0]).concat([0, yaw, 0]));
    b.bar(T([0, H, 0]), T([0, 0.4, 0]), 0.03, mk.dark, 4);
    b.at(P, new THREE.BoxGeometry(0.5, 0.6, 0.8), mk.dark, 0, H + 0.45, 0);
    const wy = H + 0.7;
    b.at(P, new THREE.CylinderGeometry(0.18, 0.18, 0.3, 10), mk.steel, 0.5, wy, 0, 0, 0, PI / 2);
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * PI * 2;
      b.at(P, new THREE.BoxGeometry(0.04, 0.9, 0.3), mk.galv, 0.55, wy + Math.cos(a) * 1.15, Math.sin(a) * 1.15, a, 0.3, 0);
    }
    b.at(P, new THREE.TorusGeometry(1.65, 0.025, 4, 28), mk.steel, 0.55, wy, 0, 0, PI / 2, 0);
    b.at(P, new THREE.TorusGeometry(0.85, 0.02, 4, 24), mk.steel, 0.55, wy, 0, 0, PI / 2, 0);
    b.bar(T([0, wy, 0]), T([-3.4, wy, 0]), 0.04, mk.dark, 5);
    b.at(P, new THREE.BoxGeometry(1.3, 0.9, 0.03), mk.red, -3.4, wy, 0);
    b.at(P, new THREE.CylinderGeometry(0.5, 0.5, 0.5, 14), mk.galv, 2.3, 0.25, 0);
    b.at(P, new THREE.CylinderGeometry(0.42, 0.42, 0.04, 14), mk.water, 2.3, 0.5, 0);
  };
  const mailbox = (b, x, z, yaw) => {
    const P = M(x, 0, z, 0, yaw, 0);
    b.at(P, new THREE.BoxGeometry(0.12, 1.1, 0.12), mk.post, 0, 0.55, 0);
    b.at(P, new THREE.BoxGeometry(0.3, 0.3, 0.7), mk.black, 0, 1.25, 0);
    b.at(P, new THREE.CylinderGeometry(0.15, 0.15, 0.7, 10, 1, false, 0, PI), mk.black, 0, 1.4, 0, PI / 2, 0, PI / 2);
    b.at(P, new THREE.BoxGeometry(0.04, 0.26, 0.04), mk.red, 0.2, 1.4, 0.1);
  };
  const propane = (b, x, z, yaw) => {
    const P = M(x, 0, z, 0, yaw, 0);
    b.at(P, new THREE.CylinderGeometry(0.5, 0.5, 2.4, 14), mk.white, 0, 0.85, 0, 0, 0, PI / 2);
    for (const s of [-1, 1]) { const g = new THREE.SphereGeometry(0.5, 12, 8); g.scale(0.5, 1, 1); b.at(P, g, mk.white, s * 1.2, 0.85, 0); b.at(P, new THREE.BoxGeometry(0.1, 0.4, 0.9), mk.dark, s * 0.8, 0.2, 0); }
    b.at(P, new THREE.CylinderGeometry(0.15, 0.15, 0.2, 8), mk.dark, 0, 1.42, 0);
  };
  const woodpile = (b, x, z, yaw) => {
    const P = M(x, 0, z, 0, yaw, 0);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 9 - j; i++)
      b.at(P, new THREE.CylinderGeometry(0.1, 0.1, 1.3, 6), mk.log, (i - (8 - j) / 2) * 0.21, 0.1 + j * 0.18, 0, PI / 2, 0, 0);
    for (const s of [-1, 1]) b.at(P, new THREE.BoxGeometry(0.1, 0.9, 0.1), mk.post, s * 1.0, 0.45, 0.7);
    for (const s of [-1, 1]) b.at(P, new THREE.BoxGeometry(0.1, 0.9, 0.1), mk.post, s * 1.0, 0.45, -0.7);
  };
  const trough = (b, x, z, yaw) => {
    const P = M(x, 0, z, 0, yaw, 0);
    b.at(P, new THREE.BoxGeometry(2.4, 0.6, 0.8), mk.galv, 0, 0.3, 0);
    b.at(P, new THREE.PlaneGeometry(2.2, 0.6), mk.water, 0, 0.56, 0, -PI / 2, 0, 0);
  };
  const mast = (b, x, z, h = 8) => {
    b.cyl(0.2, 0.26, 0.5, mk.concrete, x, 0.25, z, 10);
    b.cyl(0.08, 0.14, h, lampPoleMaterial, x, h / 2 + 0.3, z, 10);
    b.box(1.8, 0.1, 0.1, lampPoleMaterial, x, h + 0.3, z);
    for (const s of [-1, 1]) { b.box(0.6, 0.16, 0.4, mk.dark, x + s * 0.8, h + 0.2, z); b.box(0.5, 0.04, 0.32, lampGlowMaterial, x + s * 0.8, h + 0.1, z); }
  };

  const CROP_DEFS = {
    wheat: { tex: wheatTex(), w: 1.5, h: 1.15, n: 3, rowSp: 1.3, sp: 1.1, soil: 'dry' },
    corn: { tex: cornTex(), w: 1.5, h: 2.5, n: 3, rowSp: 1.9, sp: 1.5, soil: 'loam' },
    soy: { tex: soyTex(), w: 1.3, h: 0.75, n: 3, rowSp: 1.5, sp: 1.1, soil: 'loam' },
    sunflower: { tex: sunTex(), w: 1.3, h: 2.2, n: 2, rowSp: 2.1, sp: 1.7, soil: 'loam' },
    tuft: { tex: tuftTex(), w: 0.9, h: 0.75, n: 2 }
  };
  const cardSet = (w, h, n) => {
    const parts = [];
    for (let i = 0; i < n; i++) { const g = new THREE.PlaneGeometry(w, h); g.translate(0, h / 2 - 0.03, 0); g.rotateY(i * PI / n); parts.push(g); }
    const merged = mergeGeometries(parts, false);
    parts.forEach(g => g.dispose());
    return merged;
  };
  for (const d of Object.values(CROP_DEFS)) {
    d.geo = cardSet(d.w, d.h, d.n);
    d.mat = new THREE.MeshStandardMaterial({ map: d.tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, metalness: 0 });
  }
  const tintFor = (kind) => {
    const c = new THREE.Color(1, 1, 1);
    if (kind === 'wheat') return c.lerpColors(new THREE.Color(0.72, 1.0, 0.5), new THREE.Color(1.02, 0.98, 0.9), rnd());
    if (kind === 'corn') return c.lerpColors(new THREE.Color(0.92, 1.0, 0.88), new THREE.Color(1.0, 0.92, 0.66), rnd() * rnd());
    if (kind === 'soy') return c.lerpColors(new THREE.Color(0.9, 1.0, 0.85), new THREE.Color(1.05, 0.82, 0.5), rnd() * rnd());
    return c;
  };
  const scatterCards = (parent, def, count, x0, x1, z0, z1, tint, y = 0.02, minS = 0.7, maxS = 1.3) => {
    if (count < 1) return;
    const inst = new THREE.InstancedMesh(def.geo, def.mat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), e = new THREE.Euler(), c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      p.set(rr(x0, x1), y, rr(z0, z1));
      s.setScalar(rr(minS, maxS));
      m.compose(p, q.setFromEuler(e.set(0, rnd() * PI * 2, 0)), s);
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, c.copy(tint).multiplyScalar(rr(0.8, 1.2)));
    }
    inst.instanceMatrix.needsUpdate = true; inst.instanceColor.needsUpdate = true;
    if (inst.computeBoundingSphere) inst.computeBoundingSphere(); else inst.frustumCulled = false;
    parent.add(inst);
    return inst;
  };

  const HEAD_X = 3, HEAD_Z = 1.2, MAX_PLANTS = 5200;
  const pickKind = () => { const r = rnd(); return r < 0.3 ? 'wheat' : r < 0.55 ? 'corn' : r < 0.7 ? 'soy' : r < 0.8 ? 'sunflower' : r < 0.9 ? 'fallow' : 'meadow'; };
  const planeUV = (geo, fn) => {
    const uv = geo.attributes.uv, p = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) { const r = fn(p.getX(i), p.getY(i)); uv.setXY(i, r[0], r[1]); }
    return geo;
  };
  const flatMesh = (geo, m, x, y, z) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.rotation.x = -PI / 2; mesh.position.set(x, y, z); mesh.receiveShadow = true;
    return mesh;
  };
  const irrigator = (b, x, depth) => {
    const n = Math.max(3, Math.round(depth / 25)), span = depth / n, yT = 3.4;
    for (let i = 0; i <= n; i++) {
      const z = -depth / 2 + i * span;
      for (const s of [-1, 1]) {
        b.bar([x + s * 1.6, 0.5, z], [x, yT, z], 0.07, mk.galv, 5);
        b.add(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 14), mk.tire, x + s * 1.6, 0.55, z, 0, 0, PI / 2);
        b.add(new THREE.CylinderGeometry(0.22, 0.22, 0.44, 8), mk.yellow, x + s * 1.6, 0.55, z, 0, 0, PI / 2);
      }
      b.bar([x - 1.6, 1.4, z], [x + 1.6, 1.4, z], 0.04, mk.galv, 4);
    }
    b.cyl(0.14, 0.14, depth, mk.galv, x, yT, 0, 10, PI / 2, 0, 0);
    for (let i = 0; i < n; i++) {
      const z0 = -depth / 2 + i * span, z1 = z0 + span;
      b.bar([x, yT - 0.2, z0], [x, 2.2, (z0 + z1) / 2], 0.025, mk.steel, 4);
      b.bar([x, 2.2, (z0 + z1) / 2], [x, yT - 0.2, z1], 0.025, mk.steel, 4);
      for (const t of [0.25, 0.75]) b.bar([x, yT - 0.1, z0 + span * t], [x, 2.2 + 0.5 * Math.abs(t - 0.5), z0 + span * t], 0.02, mk.steel, 3);
    }
    for (let z = -depth / 2 + 3; z < depth / 2 - 1; z += 3) { b.bar([x, yT - 0.1, z], [x, 1.5, z], 0.02, mk.black, 3); b.sph(0.1, mk.pipeBlue, x, 1.45, z); }
    b.box(1.0, 0.9, 0.7, mk.galv, x + 0.9, 1.0, -depth / 2 + 0.6);
  };
  const scarecrow = (b, x, z) => {
    b.box(0.08, 2.2, 0.08, mk.post, x, 1.1, z);
    b.box(1.5, 0.08, 0.08, mk.post, x, 1.7, z);
    b.box(0.6, 0.8, 0.3, mk.shirt, x, 1.5, z);
    for (const s of [-1, 1]) b.box(0.1, 0.5, 0.1, mk.shirt, x + s * 0.7, 1.65, z, 0, 0, s * 0.3);
    b.sph(0.22, mk.hay, x, 2.1, z);
    b.cyl(0.38, 0.38, 0.04, mk.dark, x, 2.28, z, 12);
    b.cyl(0.2, 0.22, 0.25, mk.dark, x, 2.4, z, 12);
    for (let i = 0; i < 4; i++) b.bar([x + (i - 1.5) * 0.12, 1.1, z + 0.17], [x + (i - 1.5) * 0.18, 0.85, z + 0.18], 0.02, mk.hay, 3);
  };

  function addFarmPlot(center, width, depth, rotation, seed = 0, straight = true) {
    const kind = pickKind();
    const group = new THREE.Group();
    group.position.set(center.x, 0.03, center.y);
    group.rotation.y = rotation;
    const rw = width - HEAD_X * 2, rd = depth - HEAD_Z * 2;
    const planted = !!CROP_DEFS[kind] && kind !== 'tuft';
    const isMeadow = kind === 'meadow';
    const registerCollider = (x, z, halfWidth, halfDepth, yaw = 0) => {
      const c = Math.cos(rotation), s = Math.sin(rotation);
      registerFarmCollider({
        x: center.x + x * c - z * s,
        z: center.y + x * s + z * c,
        halfWidth,
        halfDepth,
        rotation: rotation + yaw
      });
    };

    group.add(flatMesh(planeUV(new THREE.PlaneGeometry(width, depth), (x, y) => [x / 8, y / 8]), isMeadow ? mk.meadow : mk.headland, 0, 0, 0));
    let soilMesh = null;

    let cropMesh = null;
    if (planted || kind === 'fallow') {
      const def = planted ? CROP_DEFS[kind] : null;
      let rowSp = def ? def.rowSp : 1.6, sp = def ? def.sp : 1.2;
      if (def) {
        const dens = (rw / sp) * (rd / rowSp);
        if (dens > MAX_PLANTS) { const f = Math.sqrt(dens / MAX_PLANTS); rowSp *= f; sp *= f; }
      }
      const nRows = Math.max(2, Math.floor(rd / rowSp)); rowSp = rd / nRows;
      const nCols = Math.max(2, Math.floor(rw / sp)); sp = rw / nCols;
      const soilKey = def ? def.soil : (rnd() < 0.5 ? 'dry' : 'red');
      soilMesh = flatMesh(planeUV(new THREE.PlaneGeometry(rw, rd), (x, y) => [(x + rw / 2) / 6, (rd / 2 - y) / rowSp]), soilMats[soilKey], 0, 0.02, 0);
      group.add(soilMesh);

      if (def) {
        const inst = new THREE.InstancedMesh(def.geo, def.mat, nRows * nCols);
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), e = new THREE.Euler(), c = new THREE.Color();
        const tint = tintFor(kind), ph1 = rnd() * 10, ph2 = rnd() * 10;
        let n = 0;
        for (let ri = 0; ri < nRows; ri++) for (let ci = 0; ci < nCols; ci++) {
          if (rnd() < 0.03) continue;
          const x = -rw / 2 + (ci + 0.5) * sp + rr(-0.25, 0.25) * sp;
          const z = -rd / 2 + (ri + 0.5) * rowSp + rr(-0.08, 0.08) * rowSp;
          const patch = 0.5 + 0.5 * Math.sin(x * 0.09 + ph1) * Math.sin(z * 0.07 + ph2);
          p.set(x, 0.02, z); s.setScalar(rr(0.85, 1.2) * (0.9 + 0.15 * patch));
          m.compose(p, q.setFromEuler(e.set(0, rnd() * PI * 2, 0)), s);
          inst.setMatrixAt(n, m);
          inst.setColorAt(n, c.copy(tint).multiplyScalar(0.78 + 0.28 * patch + 0.1 * rnd()));
          n++;
        }
        inst.count = n;
        inst.instanceMatrix.needsUpdate = true; inst.instanceColor.needsUpdate = true;
        if (inst.computeBoundingSphere) inst.computeBoundingSphere(); else inst.frustumCulled = false;
        group.add(inst);
        cropMesh = inst;
      } else {
        cropMesh = scatterCards(group, CROP_DEFS.tuft, Math.min(500, Math.floor(rw * rd * 0.02)), -rw / 2, rw / 2, -rd / 2, rd / 2, new THREE.Color(0.85, 0.78, 0.5), 0.02, 0.5, 1.0);
      }
    } else {
      cropMesh = scatterCards(group, CROP_DEFS.tuft, Math.min(3500, Math.floor(width * depth * 0.4)), -width / 2 + 0.5, width / 2 - 0.5, -depth / 2 + 0.5, depth / 2 - 0.5,
        new THREE.Color().setHSL(rr(0.17, 0.23), 0.4, rr(0.5, 0.65)), 0.0, 0.7, 1.4);
    }

    const gateAt = rr(8, Math.max(9, width - 14));
    if (rnd() < 0.85) addFarmProp(group, b => fenceLine(b, -width / 2, depth / 2, width / 2, depth / 2, [gateAt, gateAt + 6], 3, registerCollider), 0, 0, 'fence');
    if (rnd() < 0.7) addFarmProp(group, b => fenceLine(b, -width / 2, -depth / 2, width / 2, -depth / 2, null, 3, registerCollider), 0, 0, 'fence');
    if (rnd() < 0.85) {
      const gx = -width / 2 + gateAt, gz = depth / 2;
      addFarmProp(group, b => {
        for (const s of [0, 6]) b.box(0.26, 1.7, 0.26, mk.post, gx + s, 0.85, gz);
        const open = rr(0.5, 1.1);
        b.bar([gx, 0.5, gz], [gx + 5.7 * Math.cos(open), 0.5, gz - 5.7 * Math.sin(open)], 0.05, mk.wood, 5);
        b.bar([gx, 1.1, gz], [gx + 5.7 * Math.cos(open), 1.1, gz - 5.7 * Math.sin(open)], 0.05, mk.wood, 5);
        b.bar([gx, 0.5, gz], [gx + 5.7 * Math.cos(open), 1.1, gz - 5.7 * Math.sin(open)], 0.04, mk.wood, 5);
      }, 0, 0, 'gate');
    }
    if (rnd() < 0.55) {
      const side = rnd() < 0.5 ? -1 : 1;
      for (let z = -depth / 2 + 3; z < depth / 2 - 2; z += rr(5, 7)) {
        const tz = z + rr(-1, 1), size = rr(0.85, 1.25), tx = side * (width / 2 - 1.3);
      addFarmProp(group, b => tree(b, tx, tz, size, registerCollider), tx, tz, 'tree');
      }
    }
    for (let i = 0; i < 3; i++) if (rnd() < 0.5) {
      const rx = rr(-width / 2 + 1, width / 2 - 1), rz = (rnd() < 0.5 ? -1 : 1) * (depth / 2 - 0.6);
      addFarmProp(group, b => {
        b.add(new THREE.IcosahedronGeometry(rr(0.3, 0.7), 0), mk.rock, rx, 0.2, rz, rnd(), rnd(), rnd());
        registerCollider(rx, rz, 0.45, 0.45);
      }, rx, rz, 'rock');
    }
    if (planted && width >= 100 && depth >= 70 && rnd() < 0.65) {
      const ix = rr(-width / 4, width / 4);
      addFarmProp(group, b => {
        irrigator(b, ix, depth);
        registerCollider(ix, 0, 1.8, depth / 2);
      }, ix, 0, 'irrigator');
    }
    if (planted && kind !== 'soy' && rnd() < 0.35) {
      const sx = rr(-rw / 3, rw / 3), sz = rr(-rd / 3, rd / 3);
      addFarmProp(group, b => {
        scarecrow(b, sx, sz);
        registerCollider(sx, sz, 0.35, 0.35);
      }, sx, sz, 'scarecrow');
    }
    if (rnd() < 0.3) {
      const tx = (rnd() < 0.5 ? -1 : 1) * (width / 2 - 1.5), tz = rr(-depth / 3, depth / 3), ty = PI / 2 * (rnd() < 0.5 ? 1 : -1);
      const paint = rnd() < 0.5 ? mk.jdGreen : mk.massRed;
      addFarmProp(group, b => {
        tractor(b, tx, tz, ty, paint);
        registerCollider(tx, tz, 1.4, 2.5, ty);
      }, tx, tz, 'tractor');
    }
    if (isMeadow || kind === 'fallow') {
      const nb = 3 + Math.floor(rnd() * 5);
      for (let i = 0; i < nb; i++) {
        const bx = rr(-width / 2 + 4, width / 2 - 4), bz = rr(-depth / 2 + 4, depth / 2 - 4), yaw = rnd() * PI, wr = rnd() < 0.35;
        if (rnd() < 0.3) {
          addFarmProp(group, b => {
            baleStack(b, bx, bz, yaw, wr);
            registerCollider(bx, bz, 1.1, 1.1, yaw);
          }, bx, bz, 'baleStack');
        } else {
          addFarmProp(group, b => {
            roundBale(b, bx, bz, yaw, wr);
            registerCollider(bx, bz, 0.8, 0.8, yaw);
          }, bx, bz, 'bale');
        }
      }
    }
    group.userData.lodDetails = group.children.slice(1);
    group.userData.lodDistance = 220;
    group.userData.lodFarDistance = 420;
    group.userData.lodCullDistance = 900;
    scene.add(group);
    const plot = { group, center: new THREE.Vector2(center.x, center.y), width, depth, rotation, crop: kind, cropMesh, soilMesh, damageStage: 0 };
    FARM_PLOTS.push(plot);
    structures.push({ object: group, type: 'farmPlot', farmPlot: plot, destroyed: false, damage: 0, damageStage: 0 });
  }

  function register(g, hw, hd, height, scale, w = hw * 2, d = hd * 2) {
    g.userData.collisionHalfWidth = hw * scale;
    g.userData.collisionHalfDepth = hd * scale;
    g.userData.dimensions = { width: Math.min(w, 30), depth: Math.min(d, 30), height, materialIndex: 1 };
    structures.push({ object: g, type: 'building', destroyed: false, cityId: 'farm', farmKind: g.userData.farmKind });
  }

  function buildBarn(g) {
    g.userData.farmKind = 'barn';
    const b = kit(g), W = 14, L = 22, H = 5.2, F = 0.9, zf = L / 2;
    const prof = [[-W / 2, H], [-W * 0.36, H + 3.4], [0, H + 5.6], [W * 0.36, H + 3.4], [W / 2, H]];
    b.tbox(W + 0.4, F, L + 0.4, mk.stone, 0, F / 2, 0, 2);
    b.tbox(W, H - F, L - 0.4, mk.barn, 0, F + (H - F) / 2, 0, 1);
    const gablePts = [[-W / 2, F], [W / 2, F], ...prof.slice(0).reverse().map(p => p)];
    for (const s of [-1, 1]) b.add(prism(gablePts, 0.3), mk.barn, 0, 0, s * (L / 2 - 0.15));
    for (let i = 0; i < 4; i++) roofSlab(b, mk.roof, 'x', prof[i][0], prof[i][1], prof[i + 1][0], prof[i + 1][1], 0.22, L + 1.0, 0.15, 2);
    b.box(0.8, 0.22, L + 1.1, mk.roofCap, 0, H + 5.6 + 0.12, 0);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.bar([prof[i][0], prof[i][1] + 0.08, s * (L / 2 + 0.5)], [prof[i + 1][0], prof[i + 1][1] + 0.08, s * (L / 2 + 0.5)], 0.07, mk.trim, 5);
    for (const s of [-1, 1]) {
      b.bar([s * (W / 2 + 0.2), H - 0.1, -L / 2 - 0.4], [s * (W / 2 + 0.2), H - 0.1, L / 2 + 0.4], 0.07, mk.galv, 6);
      for (const z of [-L / 2 + 0.6, L / 2 - 0.6]) b.cyl(0.05, 0.05, H - F, mk.galv, s * (W / 2 + 0.14), (H + F) / 2, z, 6);
    }
    b.tbox(6.4, 0.35, 2.2, mk.concrete, 0, 0.17, zf + 1.3, 2);
    b.box(6.2, 0.3, 0.36, mk.trim, 0, 5.05, zf + 0.35);
    for (const s of [-1, 1]) b.box(0.24, 4.7, 0.34, mk.trim, s * 3.0, 2.65, zf + 0.35);
    for (const s of [-1, 1]) {
      const cx = s * 1.4;
      b.box(2.7, 4.5, 0.14, mk.barnDoor, cx, 2.75, zf + 0.32);
      for (const y of [0.7, 2.75, 4.8]) b.box(2.7, 0.16, 0.18, mk.trim, cx, y, zf + 0.4);
      b.strut([cx - 1.2, 0.8, zf + 0.42], [cx + 1.2, 4.7, zf + 0.42], 0.12, mk.trim);
      b.strut([cx - 1.2, 4.7, zf + 0.42], [cx + 1.2, 0.8, zf + 0.42], 0.12, mk.trim);
      b.box(0.08, 0.5, 0.1, mk.dark, -s * 0.2, 2.3, zf + 0.5);
      for (const rx of [-1, 1]) b.box(0.18, 0.28, 0.12, mk.dark, cx + rx * 1.0, 5.3, zf + 0.5);
    }
    b.box(10, 0.12, 0.14, mk.galv, 0, 5.45, zf + 0.56);
    b.box(2.4, 2.2, 0.12, mk.black, 0, 8.0, zf + 0.04);
    b.box(2.7, 0.18, 0.2, mk.trim, 0, 9.18, zf + 0.12); b.box(2.7, 0.18, 0.2, mk.trim, 0, 6.82, zf + 0.12);
    for (const s of [-1, 1]) { b.box(0.18, 2.5, 0.2, mk.trim, s * 1.28, 8.0, zf + 0.12); b.box(1.2, 2.1, 0.1, mk.barnDoor, s * 1.95, 8.0, zf + 0.12); b.strut([s * 1.4, 7.0, zf + 0.2], [s * 2.5, 9.0, zf + 0.2], 0.08, mk.trim); }
    b.box(0.28, 0.28, 2.6, mk.wood, 0, 10.2, zf + 1.1);
    b.bar([0, 10.0, zf + 0.1], [0, 10.15, zf + 1.4], 0.05, mk.wood, 5);
    b.cyl(0.18, 0.18, 0.1, mk.galv, 0, 10.0, zf + 2.2, 12, 0, 0, PI / 2);
    b.bar([0, 10.0, zf + 2.2], [0, 7.7, zf + 2.2], 0.02, mk.rope, 4);
    b.box(0.1, 0.2, 0.1, mk.dark, 0, 7.6, zf + 2.2);
    for (let j = 0; j < 4; j++) b.box(0.9, 0.06, 0.06, mk.trim, 0, 10.5 - j * 0.0, zf + 0.04);
    for (const s of [-1, 1]) {
      for (const z of [-7.5, -2.5, 2.5, 7.5]) {
        const P = M(s * (W / 2 + 0.02), 3.2, z, 0, s * PI / 2, 0);
        b.at(P, new THREE.BoxGeometry(1.3, 1.5, 0.1), mk.trim, 0, 0, 0);
        b.at(P, new THREE.BoxGeometry(1.0, 1.2, 0.12), rnd() < 0.15 ? litWindowMaterial : mk.glass, 0, 0, 0.03);
        b.at(P, new THREE.BoxGeometry(0.05, 1.2, 0.14), mk.trim, 0, 0, 0.05);
        b.at(P, new THREE.BoxGeometry(1.0, 0.05, 0.14), mk.trim, 0, 0, 0.05);
        b.at(P, new THREE.BoxGeometry(1.5, 0.1, 0.25), mk.trim, 0, -0.8, 0.1);
      }
    }
    {
      const P = M(-(W / 2 + 0.03), 1.8, -1.0, 0, -PI / 2, 0);
      b.at(P, new THREE.BoxGeometry(1.8, 2.6, 0.12), mk.barnDoor, 0, 0, 0);
      b.at(P, new THREE.BoxGeometry(2.0, 2.8, 0.08), mk.trim, 0, 0, -0.03);
      b.at(P, new THREE.BoxGeometry(1.8, 0.1, 0.16), mk.trim, 0, 0, 0.05);
      b.at(P, new THREE.BoxGeometry(0.1, 0.2, 0.1), mk.dark, 0.6, 0, 0.1);
    }
    b.plane(8, 1.4, mk.barnText, -(W / 2 + 0.03), 3.9, 5.5, 0, -PI / 2, 0);
    b.box(1.9, 1.2, 1.9, mk.trim, 0, H + 5.6 + 0.5, 0);
    for (let j = 0; j < 5; j++) {
      const y = H + 5.6 - 0.05 + j * 0.2;
      b.box(1.5, 0.07, 0.06, mk.dark, 0, y + 0.3, 0.97); b.box(1.5, 0.07, 0.06, mk.dark, 0, y + 0.3, -0.97);
      b.box(0.06, 0.07, 1.5, mk.dark, 0.97, y + 0.3, 0); b.box(0.06, 0.07, 1.5, mk.dark, -0.97, y + 0.3, 0);
    }
    b.add(new THREE.ConeGeometry(1.6, 1.2, 4), mk.roof, 0, H + 5.6 + 1.7, 0, 0, PI / 4, 0);
    b.bar([0, H + 5.6 + 2.2, 0], [0, H + 5.6 + 3.6, 0], 0.03, mk.dark, 5);
    b.box(1.2, 0.04, 0.04, mk.dark, 0, H + 5.6 + 3.2, 0);
    b.box(0.5, 0.4, 0.04, mk.dark, 0, H + 5.6 + 3.7, 0);
    const lx = W / 2;
    roofSlab(b, mk.roofGalv, 'x', lx - 0.2, 4.1, lx + 5.4, 3.0, 0.18, 12.8, 0.1, 2);
    for (let z = -9; z <= 3.1; z += 3) b.box(0.22, 3.2, 0.22, mk.post, lx + 5.0, 1.6, z);
    b.box(0.2, 0.24, 12.6, mk.post, lx + 5.0, 3.0, -3);
    b.tbox(5.2, 0.1, 12.6, mk.yard, lx + 2.7, 0.05, -3, 4);
    roundBale(b, lx + 1.6, -7.5, 0.2); roundBale(b, lx + 1.6, -5.8, -0.1); roundBale(b, lx + 3.4, -7.5, 0.4, true);
    rectStack(b, lx + 3.2, 0.5, 0, 3, 3, 4);
    b.flush();
  }

  function buildHouse(g) {
    g.userData.farmKind = 'house';
    const b = kit(g), Wd = 12, Dp = 8.5, F = 0.6, H = 5.8, rise = 3.0;
    b.tbox(Wd + 0.3, F, Dp + 0.3, mk.stone, 0, F / 2, 0, 2);
    b.tbox(Wd - 0.4, H - F, Dp, mk.clap, 0, F + (H - F) / 2, 0, 1);
    for (const s of [-1, 1]) b.add(prism([[-Dp / 2, H], [Dp / 2, H], [0, H + rise]], 0.3), mk.clap, s * (Wd / 2 - 0.15), 0, 0, 0, PI / 2, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.22, H - F, 0.22, mk.trimWhite, sx * (Wd / 2 + 0.02), F + (H - F) / 2, sz * (Dp / 2 + 0.02));
    b.box(Wd + 0.3, 0.18, Dp + 0.3, mk.trimWhite, 0, 3.4, 0);
    roofSlab(b, mk.shingle, 'z', -Dp / 2, H, 0, H + rise, 0.2, Wd + 1.0, 0.35, 1.5);
    roofSlab(b, mk.shingle, 'z', 0, H + rise, Dp / 2, H, 0.2, Wd + 1.0, 0.35, 1.5);
    b.box(Wd + 1.1, 0.2, 0.4, mk.roofCap, 0, H + rise + 0.18, 0);
    for (const s of [-1, 1]) {
      b.bar([s * (Wd / 2 + 0.5), H - 0.2, -Dp / 2 - 0.35], [s * (Wd / 2 + 0.5), H + rise + 0.1, 0], 0.06, mk.trimWhite, 5);
      b.bar([s * (Wd / 2 + 0.5), H + rise + 0.1, 0], [s * (Wd / 2 + 0.5), H - 0.2, Dp / 2 + 0.35], 0.06, mk.trimWhite, 5);
      b.bar([-Wd / 2 - 0.4, H - 0.2, s * (Dp / 2 + 0.38)], [Wd / 2 + 0.4, H - 0.2, s * (Dp / 2 + 0.38)], 0.06, mk.galv, 6);
    }
    const win = (x, y, z, ry) => {
      const P = M(x, y, z, 0, ry, 0), lit = rnd() < 0.35;
      b.at(P, new THREE.BoxGeometry(1.35, 1.85, 0.08), mk.trimWhite, 0, 0, 0.02);
      b.at(P, new THREE.BoxGeometry(1.0, 1.5, 0.1), lit ? litWindowMaterial : mk.glass, 0, 0, 0.05);
      b.at(P, new THREE.BoxGeometry(0.05, 1.5, 0.12), mk.trimWhite, 0, 0, 0.07);
      b.at(P, new THREE.BoxGeometry(1.0, 0.05, 0.12), mk.trimWhite, 0, 0.1, 0.07);
      b.at(P, new THREE.BoxGeometry(1.6, 0.1, 0.28), mk.trimWhite, 0, -0.98, 0.12);
      for (const s of [-1, 1]) b.at(P, new THREE.BoxGeometry(0.42, 1.75, 0.07), mk.shutter, s * 0.9, 0, 0.05);
    };
    for (const x of [-4.2, 4.2]) win(x, 2.2, Dp / 2, 0);
    for (const x of [-3.6, 0, 3.6]) win(x, 4.7, Dp / 2, 0);
    for (const s of [-1, 1]) for (const z of [-2, 2]) for (const y of [2.2, 4.7]) win(s * Wd / 2, y, z, s * PI / 2);
    for (const x of [3, 5]) for (const y of [2.2, 4.7]) win(x, y, -Dp / 2, PI);
    const pz = Dp / 2;
    b.tbox(Wd - 1, 0.32, 2.8, mk.wood, 0, 0.45, pz + 1.4, 1.5);
    for (let i = 0; i < 5; i++) b.cyl(0.11, 0.11, 3.2, mk.trimWhite, -5.2 + i * 2.6, 2.2, pz + 2.6, 10);
    roofSlab(b, mk.porchRoof, 'z', pz - 0.1, 3.95, pz + 3.1, 3.4, 0.16, Wd, 0.1, 2);
    for (const side of [[-5.4, -1.2], [1.2, 5.4]]) b.bar([side[0], 1.55, pz + 2.6], [side[1], 1.55, pz + 2.6], 0.04, mk.trimWhite, 5);
    for (let x = -5.4; x <= 5.4; x += 0.3) if (Math.abs(x) > 1.3) b.bar([x, 0.62, pz + 2.6], [x, 1.55, pz + 2.6], 0.015, mk.trimWhite, 3);
    b.box(2.2, 0.4, 0.55, mk.stone, 0, 0.2, pz + 3.1); b.box(2.2, 0.2, 0.55, mk.stone, 0, 0.1, pz + 3.65);
    b.box(1.6, 2.6, 0.08, mk.trimWhite, 0, 1.95, pz + 0.03);
    b.box(1.3, 2.4, 0.1, mk.doorHouse, 0, 1.85, pz + 0.07);
    b.box(0.1, 0.1, 0.1, mk.yellow, 0.45, 1.8, pz + 0.15);
    b.box(0.3, 0.24, 0.12, lampGlowMaterial, 1.2, 2.9, pz + 0.1);
    b.tbox(5, 3.6, 4, mk.clap, -3.5, F + 1.8, -Dp / 2 - 1.9, 1);
    roofSlab(b, mk.shingle, 'z', -Dp / 2 - 4.4, 3.5, -Dp / 2 + 0.1, 4.1, 0.18, 5.6, 0.2, 1.5);
    b.tbox(1.2, H + rise + 1.3 - F, 1.2, mk.brick, -3.6, F + (H + rise + 1.3 - F) / 2, -0.8, 1.2);
    b.box(1.5, 0.2, 1.5, mk.concrete, -3.6, H + rise + 1.35, -0.8);
    b.cyl(0.18, 0.18, 0.4, mk.dark, -3.6, H + rise + 1.6, -0.8, 8);
    b.cyl(0.04, 0.04, 2.8, mk.galv, 3.5, H + rise + 1.7, -1.0, 5);
    b.box(1.2, 0.04, 0.04, mk.galv, 3.5, H + rise + 2.6, -1.0);
    b.flush();
  }

  function buildShed(g) {
    g.userData.farmKind = 'shed';
    const b = kit(g), W = 18, D = 9;
    b.tbox(W, 0.12, D, mk.concrete, 0, 0.06, 0, 4);
    b.tbox(W, 5.2, 0.2, mk.wallMetal, 0, 2.7, -D / 2, 2);
    for (const s of [-1, 1]) b.tbox(0.2, 4.7, D, mk.wallMetal, s * W / 2, 2.4, 0, 2);
    for (let x = -W / 2; x <= W / 2 + 0.1; x += 4.5) b.box(0.3, 4.4, 0.3, mk.post, x, 2.2, D / 2 - 0.2);
    b.box(W + 0.2, 0.3, 0.3, mk.post, 0, 4.45, D / 2 - 0.2);
    roofSlab(b, mk.roofGalv, 'z', -D / 2 - 0.4, 5.6, D / 2 + 0.7, 4.5, 0.18, W + 0.8, 0.1, 2);
    b.box(W + 0.9, 0.12, 0.2, mk.galv, 0, 4.5, D / 2 + 0.75);
    tractor(b, -3.5, -0.8, 0.1, mk.jdGreen);
    rectStack(b, 6.8, -2.8, 0, 3, 4, 5);
    for (const [x, z] of [[-8, -3.5], [-7.2, -3.2]]) b.cyl(0.7, 0.7, 0.4, mk.tire, x, 0.35, z, 14);
    b.box(2.4, 0.9, 0.8, mk.wood, 2, 0.55, -D / 2 + 0.8);
    b.box(2.6, 0.08, 0.9, mk.dark, 2, 1.04, -D / 2 + 0.8);
    b.box(0.5, 0.9, 0.5, mk.red, 3.5, 0.5, -D / 2 + 0.7);
    b.box(0.4, 0.2, 0.3, lampGlowMaterial, 0, 4.3, D / 2 - 0.3);
    b.flush();
  }

  function buildTowerSilo(g, r = 3.1, h = 21) {
    g.userData.farmKind = 'silo';
    g.userData.farmDims = { r, h: h + 0.6 };
    const b = kit(g), y0 = 0.6;
    b.cyl(r + 0.45, r + 0.55, y0, mk.concrete, 0, y0 / 2, 0, 28);
    b.B.add(fitUV(new THREE.CylinderGeometry(r, r, h, 32, 1, true), (2 * PI * r) / 1.2, h / 1.2), mk.stave, M(0, y0 + h / 2, 0));
    for (let y = 1.0; y < h; y += (y < 9 ? 0.9 : 1.7)) b.add(new THREE.TorusGeometry(r + 0.04, 0.04, 5, 24), mk.steel, 0, y0 + y, 0, PI / 2, 0, 0);
    const dome = new THREE.SphereGeometry(r + 0.1, 28, 10, 0, PI * 2, 0, PI / 2); dome.scale(1, 0.55, 1);
    b.B.add(dome, mk.domeGreen, M(0, y0 + h, 0));
    b.cyl(0.55, 0.85, 0.5, mk.steel, 0, y0 + h + r * 0.55 + 0.2, 0, 12);
    b.cyl(0.25, 0.25, 0.7, mk.galv, 0, y0 + h + r * 0.55 + 0.7, 0, 8);
    b.bar([0, y0 + h + r * 0.55 + 1.0, 0], [0, y0 + h + r * 0.55 + 3.2, 0], 0.02, mk.steel, 5);
    b.sph(0.12, mk.steel, 0, y0 + h + r * 0.55 + 3.25, 0);
    b.box(0.9, h - 1.4, 0.55, mk.chute, 0, 0.9 + (h - 1.4) / 2, r + 0.28);
    for (let y = 1.6; y < h - 1.0; y += 1.1) { b.box(0.72, 0.5, 0.06, mk.galv, 0, y, r + 0.58); b.box(0.12, 0.12, 0.08, mk.dark, 0.25, y, r + 0.62); }
    ladder(b, 1.0, r + 0.5, 0.8, h + 0.4, 0, true);
    b.bar([-r - 1.0, 0.4, 0.8], [-r - 1.0, h - 1, 0.8], 0.16, mk.galv, 8);
    b.bar([-r - 1.0, h - 1, 0.8], [-r * 0.5, y0 + h + 0.9, 0.2], 0.16, mk.galv, 8);
    b.cyl(0.5, 0.5, 0.8, mk.steel, -r - 1.0, 0.7, 1.8, 14, PI / 2, 0, 0);
    b.box(0.7, 0.7, 0.6, mk.dark, -r - 1.0, 0.7, 2.5);
    b.bar([-r - 1.0, 0.7, 1.4], [-r - 1.0, 0.7, 0.8], 0.16, mk.galv, 8);
    b.flush();
  }

  function buildGrainBin(g, r = 5.1, h = 7.0) {
    g.userData.farmKind = 'bin';
    const b = kit(g), y0 = 0.45;
    b.cyl(r + 0.35, r + 0.35, y0, mk.concrete, 0, y0 / 2, 0, 32);
    b.B.add(fitUV(new THREE.CylinderGeometry(r, r, h, 40, 1, true), (2 * PI * r) / 2, h / 2), mk.binMetal, M(0, y0 + h / 2, 0));
    for (let i = 0; i < 28; i++) { const a = i / 28 * PI * 2; b.box(0.12, h, 0.2, mk.galv, Math.cos(a) * (r + 0.05), y0 + h / 2, Math.sin(a) * (r + 0.05), 0, -a, 0); }
    b.B.add(fitUV(new THREE.ConeGeometry(r + 0.4, 2.5, 40, 1, true), (2 * PI * r) / 2, 1.4), mk.binMetal, M(0, y0 + h + 1.25, 0));
    b.add(new THREE.TorusGeometry(r + 0.4, 0.06, 5, 40), mk.galv, 0, y0 + h, 0, PI / 2, 0, 0);
    for (let i = 0; i < 16; i++) { const a = i / 16 * PI * 2; b.bar([Math.cos(a) * (r + 0.4), y0 + h, Math.sin(a) * (r + 0.4)], [0, y0 + h + 2.5, 0], 0.03, mk.galv, 4); }
    b.cyl(0.3, 0.6, 0.5, mk.galv, 0, y0 + h + 2.55, 0, 12);
    b.add(new THREE.ConeGeometry(0.75, 0.45, 12), mk.galv, 0, y0 + h + 3.0, 0);
    b.box(0.1, 1.5, 1.0, mk.dark, r + 0.05, y0 + 0.75, 0);
    b.box(0.14, 1.6, 1.15, mk.galv, r + 0.02, y0 + 0.8, 0);
    b.box(0.1, 0.1, 0.1, mk.yellow, r + 0.12, y0 + 0.8, 0.4);
    b.cyl(0.55, 0.55, 0.9, mk.galv, 0, 0.9, r + 0.9, 16, PI / 2, 0, 0);
    b.box(0.7, 0.7, 0.6, mk.dark, 0, 0.9, r + 1.6);
    b.bar([0, 0.9, r + 0.5], [0, 0.9, r], 0.3, mk.galv, 10);
    ladder(b, -(r + 0.25), 0, 0.5, y0 + h + 0.4, -PI / 2, true);
    b.flush();
  }

  function addFarmstead(position, scale = 1, yaw = null) {
    const sx = position.x, sz = position.y;
    if (yaw === null) yaw = Math.floor(rnd() * 4) * PI / 2;
    const baseY = terrainHeightAt(sx, sz) + 0.04, c = Math.cos(yaw), s = Math.sin(yaw);
    const toWorld = (lx, lz) => [sx + (lx * c + lz * s) * scale, sz + (-lx * s + lz * c) * scale];
    const yard = new THREE.Group();
    yard.position.set(sx, baseY, sz); yard.rotation.y = yaw; yard.scale.setScalar(scale);
    scene.add(yard);
    const S = kit(yard);
    const building = (lx, lz, build, hw, hd, height, w, d) => {
      const [wx, wz] = toWorld(lx, lz);
      const g = new THREE.Group();
      g.position.set(wx, baseY, wz); g.rotation.y = yaw; g.scale.setScalar(scale);
      scene.add(g);
      build(g);
      register(g, hw, hd, height, scale, w, d);
      return g;
    };

    S.tbox(54, 0.06, 46, mk.yard, -1, 0.03, 2, 6);
    S.tbox(7, 0.07, 36, mk.drive, 0, 0.04, 21, 3);
    S.tbox(26, 0.05, 20, mk.lawn, 13, 0.025, 12.5, 6);
    S.tbox(1.8, 0.08, 6.4, mk.concrete, 12, 0.045, 25.6, 3);
    for (const [x, z, ry] of [[-4, 6, 0.3], [5, -2, 1.1]]) S.box(2.8, 0.01, 1.4, mk.dark, x, 0.075, z, 0, ry, 0);

    building(-15, -8, buildBarn, 7, 11, 10.8, 14, 22);
    building(12, 14, buildHouse, 6.2, 4.4, 8.8, 12, 8.5);
    building(-14, 18, buildShed, 9, 4.5, 5.5, 18, 9);
    building(3, -16, (g) => buildTowerSilo(g, 3.1, 21), 3.5, 3.5, 21, 7, 7);
    building(9.5, -16, (g) => buildTowerSilo(g, 3.1, 19), 3.5, 3.5, 19, 7, 7);
    building(22, -14, (g) => buildGrainBin(g, 5.1, 7), 5.4, 5.4, 9.5, 10, 10);
    building(22, -1.5, (g) => buildGrainBin(g, 5.1, 7), 5.4, 5.4, 9.5, 10, 10);

    const lx = 15.2, lz = -7.8;
    addFarmProp(yard, b => {
      b.box(0.9, 15, 0.9, mk.galv, lx, 7.5, lz);
      b.box(2.0, 1.2, 1.5, mk.steel, lx, 15.4, lz);
      b.box(1.2, 1.6, 1.2, mk.dark, lx, 0.8, lz + 1.6);
      b.bar([lx + 0.9, 14.9, lz], [20.2, 9.6, -12.8], 0.18, mk.galv, 8);
      b.bar([lx + 0.9, 14.9, lz], [20.2, 9.6, -3.0], 0.18, mk.galv, 8);
      ladder(b, lx - 0.7, lz, 0.2, 15, PI / 2, true);
      for (const [ax, az] of [[lx - 5, lz - 5], [lx - 5, lz + 5], [lx + 4, lz + 6]]) {
        b.bar([lx, 14.6, lz], [ax, 0.1, az], 0.02, mk.wire, 3);
        b.box(0.3, 0.2, 0.3, mk.concrete, ax, 0.1, az);
      }
    }, lx, lz, 'mast');

    addFarmProp(yard, b => tractor(b, -3, 2, 0.6, rnd() < 0.5 ? mk.jdGreen : mk.massRed), -3, 2, 'tractor');
    addFarmProp(yard, b => wagon(b, -9.5, 7.5, 1.3), -9.5, 7.5, 'wagon');
    addFarmProp(yard, b => windpump(b, -3, 11, rnd() * PI), -3, 11, 'windpump');
    addFarmProp(yard, b => trough(b, -6, 14, 0.1), -6, 14, 'trough');
    addFarmProp(yard, b => roundBale(b, 13, 1, 0.4), 13, 1, 'bale');
    addFarmProp(yard, b => roundBale(b, 14.6, 2, 1.0, true), 14.6, 2, 'bale');
    addFarmProp(yard, b => baleStack(b, 18, 4, 0.2), 18, 4, 'baleStack');
    addFarmProp(yard, b => rectStack(b, -5.2, -13, 0, 2, 3, 4), -5.2, -13, 'rectStack');
    addFarmProp(yard, b => propane(b, 21, 20, 0.2), 21, 20, 'propane');
    addFarmProp(yard, b => woodpile(b, 22, 7, 1.57), 22, 7, 'woodpile');
    addFarmProp(yard, b => mailbox(b, 4.2, 38, 0), 4.2, 38, 'mailbox');
    addFarmProp(yard, b => mast(b, 6, 0, 8), 6, 0, 'mast');
    addFarmProp(yard, b => mast(b, -9, 5, 8), -9, 5, 'mast');
    addFarmProp(yard, b => fenceLine(b, -30, 27, -3.5, 27, null, 3), 0, 0, 'fence');
    addFarmProp(yard, b => fenceLine(b, 3.5, 27, 30, 27, null, 3), 0, 0, 'fence');
    addFarmProp(yard, b => { for (const x of [-3.5, 3.5]) b.box(0.3, 1.8, 0.3, mk.post, x, 0.9, 27); }, 0, 0, 'gate');
    for (let x = -28; x <= 30; x += rr(5.5, 7)) {
      const tx = x, tz = -27 + rr(-1, 1), size = rr(1.0, 1.5);
      addFarmProp(yard, b => tree(b, tx, tz, size), tx, tz, 'tree');
    }
    for (let z = -20; z <= 22; z += rr(5.5, 7)) {
      const tz = z, tx = -29 + rr(-1, 1), size = rr(0.9, 1.4);
      addFarmProp(yard, b => tree(b, tx, tz, size), tx, tz, 'tree');
    }
    addFarmProp(yard, b => tree(b, 23, 11, 1.7), 23, 11, 'tree');
    addFarmProp(yard, b => tree(b, 4, 22, 1.5), 4, 22, 'tree');
    addFarmProp(yard, b => tree(b, 18, 24, 1.3), 18, 24, 'tree');
    S.flush();
    yard.userData.lodCullDistance = 850;
    yard.userData.dimensions = { width: 60, depth: 52, height: 16, materialIndex: 1 };

    const farmstead = { group: yard, x: sx, z: sz, radius: 40 * scale, collisionRadius: 0.2, destroyed: false, damageStage: 0 };
    FARMSTEADS.push(farmstead);
    return yard;
  }

  function addFarmWaterTank(position, scale = 1) {
    const g = new THREE.Group();
    g.position.set(position.x, 0, position.y); g.scale.setScalar(scale);
    scene.add(g);
    g.userData.tag = 'tank';
    const b = kit(g), top = 6.3;
    const faces = [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]];
    const rAt = (y) => 2.3 - (2.3 - 1.7) * (y / top);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.box(0.9, 0.3, 0.9, mk.concrete, sx * 2.3, 0.15, sz * 2.3);
      b.bar([sx * 2.3, 0.2, sz * 2.3], [sx * 1.7, top, sz * 1.7], 0.11, mk.steel, 8);
    }
    const lv = [0.2, 2.0, 4.1, top];
    for (let i = 1; i < 3; i++) { const r = rAt(lv[i]); for (const [a, c] of faces) b.bar([a[0] * r, lv[i], a[1] * r], [c[0] * r, lv[i], c[1] * r], 0.05, mk.steel, 5); }
    for (let i = 0; i < 3; i++) {
      const y0 = lv[i], y1 = lv[i + 1], r0 = rAt(y0), r1 = rAt(y1);
      for (const [a, c] of faces) {
        b.bar([a[0] * r0, y0, a[1] * r0], [c[0] * r1, y1, c[1] * r1], 0.025, mk.steel, 4);
        b.bar([c[0] * r0, y0, c[1] * r0], [a[0] * r1, y1, a[1] * r1], 0.025, mk.steel, 4);
      }
    }
    b.cyl(2.35, 2.35, 0.12, mk.grating, 0, top + 0.06, 0, 24);
    railRing(b, 2.25, top + 0.12, 1.0, 14);
    const tb = top + 0.12;
    b.cyl(2.05, 2.05, 3.4, mk.tankPaint, 0, tb + 1.7, 0, 28);
    for (let k = 1; k <= 3; k++) b.add(new THREE.TorusGeometry(2.07, 0.04, 5, 32), mk.steel, 0, tb + k * 0.85, 0, PI / 2, 0, 0);
    b.add(new THREE.ConeGeometry(2.15, 1.0, 28), mk.tankRoof, 0, tb + 3.9, 0);
    b.cyl(0.35, 0.35, 0.2, mk.dark, 0.8, tb + 4.35, 0.3, 12);
    b.cyl(0.08, 0.08, 0.5, mk.galv, -0.6, tb + 4.3, -0.3, 8);
    b.bar([1.0, 0.3, 0.4], [1.0, tb + 0.3, 0.4], 0.09, mk.pipeBlue, 8);
    b.cyl(0.14, 0.14, 0.2, mk.red, 1.0, 1.0, 0.4, 10, PI / 2, 0, 0);
    b.bar([2.1, tb + 3.2, 0], [2.6, tb + 3.2, 0], 0.05, mk.galv, 6);
    b.bar([2.6, tb + 3.2, 0], [2.6, 0.5, 0], 0.05, mk.galv, 6);
    ladder(b, -0.8, 2.45, 0.2, tb + 0.7, 0, true);
    b.plane(1.6, 0.4, mk.tankSign, 0, tb + 1.9, 2.07);
    b.flush();
    g.userData.lodCullDistance = 650;
    const tank = { group: g, destroyed: false, collisionRadius: 2.6 * scale };
    WATER_TANKS.push(tank);
    structures.push({ object: g, type: 'farmProp', farmFeature: tank, destroyed: false });
    return g;
  }

  function addDirtTrack(points, width = 9) {
    if (!Array.isArray(points) || points.length < 2 || width <= 0) return null;
    const path = points.map(p => ({ x: p.x, z: p.z ?? p.y }));
    registerDirtTrack(points, width);
    const group = new THREE.Group();
    const makeRibbon = (ribbonWidth, lateralOffset, lift, material, tile = 5) => {
      const positions = [], uvs = [], indices = [], normals = [], half = ribbonWidth / 2;
      let distance = 0;
      for (let i = 0; i < path.length; i++) {
        const before = path[Math.max(0, i - 1)], after = path[Math.min(path.length - 1, i + 1)];
        let tx = after.x - before.x, tz = after.z - before.z;
        const len = Math.hypot(tx, tz) || 1; tx /= len; tz /= len;
        const nx = -tz, nz = tx, p = path[i];
        if (i > 0) distance += Math.hypot(p.x - path[i - 1].x, p.z - path[i - 1].z);
        const cx = p.x + nx * lateralOffset, cz = p.z + nz * lateralOffset;
        const y = terrainHeightAt(cx, cz) + lift;
        positions.push(cx - nx * half, y, cz - nz * half, cx + nx * half, y, cz + nz * half);
        uvs.push(0, distance / tile, ribbonWidth / tile, distance / tile);
        normals.push(0, 1, 0, 0, 1, 0);
        if (i < path.length - 1) {
          const v = i * 2;
          indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    };

    // Farm tracks are layered: an irregular gravel shoulder, compacted wheel
    // lane, then shallow darker tire ruts. This gives them visible profile and
    // material variation without adding per-meter objects.
    makeRibbon(width + 2.2, 0, 0.032, offroadShoulderMat, 7);
    makeRibbon(width, 0, 0.052, offroadSurfaceMat, 4.5);
    const rutWidth = Math.min(0.72, width * 0.12), rutOffset = width * 0.22;
    makeRibbon(rutWidth, -rutOffset, 0.061, offroadRutMat, 4);
    makeRibbon(rutWidth, rutOffset, 0.061, offroadRutMat, 4);
    group.userData.lodCullDistance = 850;
    scene.add(group);
    return group;
  }

  function farmPlotBlocked(cx, cz, along, across, axis) {
    const hx = (axis === 'x' ? along : across) / 2, hz = (axis === 'x' ? across : along) / 2;
    for (const fx of [-1, 0, 1]) for (const fz of [-1, 0, 1]) {
      const x = cx + fx * hx, z = cz + fz * hz, cheb = Math.max(Math.abs(x), Math.abs(z));
      if (cheb < RING_ROAD_RADIUS + 10 || x < WORLD_BOUNDS.minX + 60 || x > WORLD_BOUNDS.maxX - 60 || z < WORLD_BOUNDS.minZ + 60 || z > WORLD_BOUNDS.maxZ - 60) return true;
      const lakeRadius = Math.hypot((x - LAKE.centerX) / LAKE.radiusX, (z - LAKE.centerZ) / LAKE.radiusZ);
      if (terrainDistanceToRiver(x, z) < RIVER_BANK_OFFSET + 20 || lakeRadius < 1.16 || terrainHeightAt(x, z) > 2) return true;
      if (WINDMILL_CLUSTER_ANCHORS.some(anchor => Math.hypot(x - anchor.x, z - anchor.z) < 380)) return true;
      if (isPointOnRoad(x, z, 5) || isPointOnRuralRoad(x, z, 6) || nearBypass(x, z, 10)) return true;
    }
    // Check the plot interior too: a connector to the river bridge can cross
    // near a plot edge without touching any of the center/corner samples above.
    const roadSampleStep = 12;
    for (let x = cx - hx; x <= cx + hx; x += roadSampleStep) {
      for (let z = cz - hz; z <= cz + hz; z += roadSampleStep) {
        if (isPointOnRoad(x, z, 6) || isPointOnRuralRoad(x, z, 6) || nearBypass(x, z, 10)) return true;
      }
    }
    if (VILLAGE_CENTERS.some(center => Math.hypot(cx - center.x, cz - center.z) < 150)) return true;
    if (Math.hypot(cx - LAB_POSITION.x, cz - LAB_POSITION.z) < 110) return true;
    if (Math.hypot(cx - INDUSTRIAL_CENTER.x, cz - INDUSTRIAL_CENTER.z) < 180) return true;
    return FARM_PLOTS.some(f => Math.hypot(f.center.x - cx, f.center.y - cz) < Math.min(along, across) * 0.9);
  }

  function generateFarmRow(from, to, opts = {}) {
    const { across = 56, along = 46, gap = 8, tankEvery = 4 } = opts;
    const lateral = across / 2 + 30;
    const dx = to.x - from.x, dz = to.y - from.y, len = Math.hypot(dx, dz);
    const axis = Math.abs(dx) >= Math.abs(dz) ? 'x' : 'z';
    const ux = axis === 'x' ? (Math.sign(dx) || 1) : 0, uz = axis === 'z' ? (Math.sign(dz) || 1) : 0;
    const nx = -uz, nz = ux;
    const count = Math.floor((len + gap) / (along + gap));
    if (count < 1) return;
    const start = (len - (count * (along + gap) - gap)) / 2 + along / 2;
    for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
      const s = start + i * (along + gap);
      const cx = from.x + ux * s + nx * side * lateral, cz = from.y + uz * s + nz * side * lateral;
      if (farmPlotBlocked(cx, cz, along, across, axis)) continue;
      addFarmPlot(new THREE.Vector2(cx, cz), along, across, axis === 'x' ? 0 : Math.PI / 2, i, true);
      if (i % tankEvery === tankEvery - 1) {
        const tx = cx + nx * side * (across / 2 + 7), tz = cz + nz * side * (across / 2 + 7);
        if (!isPointOnRoad(tx, tz, 4) && !isPointOnRuralRoad(tx, tz, 5)) addFarmWaterTank(new THREE.Vector2(tx, tz), 1);
      }
    }
  }

  function generateFarmRows() {
    for (const side of [-1, 1]) for (let cluster = 0; cluster < 2; cluster++) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const centerX = side * THREE.MathUtils.randFloat(1180, 1760);
        const centerZ = THREE.MathUtils.randFloat(WORLD_BOUNDS.minZ + 260, WORLD_BOUNDS.maxZ - 500);
        const halfLength = THREE.MathUtils.randFloat(85, 120);
        const vertical = Math.random() < 0.5;
        const from = vertical ? new THREE.Vector2(centerX, centerZ - halfLength) : new THREE.Vector2(centerX - halfLength, centerZ);
        const to = vertical ? new THREE.Vector2(centerX, centerZ + halfLength) : new THREE.Vector2(centerX + halfLength, centerZ);
        const previousCount = FARM_PLOTS.length;
        generateFarmRow(from, to, { across: 46, along: 34, gap: 7, tankEvery: 3 });
        if (FARM_PLOTS.length > previousCount) break;
      }
    }

    const farmRoadXs = [-1050, 1050];
    for (const x of farmRoadXs) {
      addDirtTrack([new THREE.Vector2(x, -690), new THREE.Vector2(x, 1740)], 9);
      for (let gapIndex = 0; gapIndex < 12; gapIndex++) {
        const z = -487 + gapIndex * 184, side = Math.sign(x);
        addDirtTrack([new THREE.Vector2(x, z), new THREE.Vector2(x + side * 360, z)], 6.5);
      }
      generateFarmRow(new THREE.Vector2(x, -650), new THREE.Vector2(x, 1700), { across: 100, along: 138, gap: 46, tankEvery: 4 });
    }

    const expresswayFarmRoadXs = [-220, 220], expresswayGapZs = [746, 938, 1130, 1322, 1514];
    for (const x of expresswayFarmRoadXs) {
      addDirtTrack([new THREE.Vector2(x, 520), new THREE.Vector2(x, 1740)], 9);
      for (const z of expresswayGapZs) {
        const side = Math.sign(x);
        addDirtTrack([new THREE.Vector2(x, z), new THREE.Vector2(x + side * 560, z)], 6.5);
      }
      generateFarmRow(new THREE.Vector2(x, 520), new THREE.Vector2(x, 1740), { across: 100, along: 138, gap: 54, tankEvery: 3 });
    }
    for (const spot of [
      new THREE.Vector2(-1450, 700), new THREE.Vector2(-1450, 1430),
      new THREE.Vector2(1450, 1510), new THREE.Vector2(-500, 1180), new THREE.Vector2(500, 1180)
    ]) {
      if (!farmPlotBlocked(spot.x, spot.y, 34, 34, 'x')) addFarmstead(spot, 0.9);
    }
  }

  return { addFarmPlot, addFarmstead, addFarmWaterTank, addDirtTrack, generateFarmRows };
}
