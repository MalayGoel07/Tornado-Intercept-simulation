import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// =====================================================================================
//  INTERCEPT-VEHICLE COCKPIT  (modelled on a real storm-chaser armoured cab)
//  - industrial.js style: one geometry "kit" per sub-assembly, merged by material
//  - procedural canvas textures (leather, gaffer tape, weave, grime, diamond plate...)
//  - live parts: wheel, gauges, aux gauges, warning lamps, LCDs, hydraulic levers,
//    toggles, pedals, wiper stalk, mirror, laptop minimap
//  API unchanged: { group, show, update, fit, pick, renderMirror }
// =====================================================================================

const PI = Math.PI;
const mat = (c, m = 0.3, r = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: r, ...extra });

function seeded(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  return t;
}

// printed gauge face: 240 degree sweep, 0 at lower-left, max at lower-right (white face like the real cluster)
function dialTexture(max, label, redFrom = 0.85, step = 10) {
  return canvasTex(256, 256, (g, w, h) => {
    const cx = w / 2, cy = h / 2, n = Math.round(max / step);
    const face = g.createRadialGradient(cx, cy * 0.85, 8, cx, cy, 134);
    face.addColorStop(0, '#f3f0e6'); face.addColorStop(1, '#c9c4b6');
    g.fillStyle = face; g.fillRect(0, 0, w, h);
    const ink = '#15171a', red = '#d62a1c';
    if (redFrom < 1) {
      g.strokeStyle = red; g.lineWidth = 8; g.beginPath();
      g.arc(cx, cy, 100, (-120 + redFrom * 240 - 90) * PI / 180, (120 - 90) * PI / 180); g.stroke();
    }
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 124, 0, PI * 2); g.stroke();
    for (let i = 0; i <= n; i++) {
      const f = i / n, a = (-120 + f * 240) * PI / 180, isRed = f >= redFrom, major = i % 2 === 0;
      const r0 = major ? 88 : 108, r1 = 120;
      g.strokeStyle = isRed ? red : ink; g.lineWidth = major ? 4 : 2;
      g.beginPath(); g.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0); g.lineTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1); g.stroke();
      if (major) {
        g.fillStyle = isRed ? red : ink; g.font = 'bold 24px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(Math.round(f * max)), cx + Math.sin(a) * 66, cy - Math.cos(a) * 66);
      }
    }
    g.fillStyle = ink; g.font = 'bold 20px Arial'; g.textAlign = 'center'; g.fillText(label, cx, cy + 62);
  });
}

// ---------------------------------------------------------------------------------------
//  geometry kit (same idea as industrial.js): everything added is merged per material
// ---------------------------------------------------------------------------------------
function makeKit(parent) {
  const buckets = new Map();
  const _E = new THREE.Euler(), _Q = new THREE.Quaternion(), _V = new THREE.Vector3(), _S = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0), _fw = new THREE.Vector3(0, 0, 1), _one = new THREE.Vector3(1, 1, 1);
  const mtx = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(_V.set(x, y, z), _Q.setFromEuler(_E.set(rx, ry, rz)), _S.set(sx, sy, sz));
  const put = (geo, m, matrix) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(matrix);
    for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
    if (!buckets.has(m)) buckets.set(m, []);
    buckets.get(m).push(g);
  };
  const k = { put, mtx };
  k.add = (geo, m, x, y, z, rx, ry, rz, sx, sy, sz) => put(geo, m, mtx(x, y, z, rx, ry, rz, sx, sy, sz));
  k.at = (P, geo, m, x, y, z, rx, ry, rz) => put(geo, m, P.clone().multiply(mtx(x, y, z, rx, ry, rz)));
  k.box = (w, h, d, m, x, y, z, rx, ry, rz) => k.add(new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz);
  k.rbox = (w, h, d, r, m, x, y, z, rx, ry, rz) =>
    k.add(new RoundedBoxGeometry(w, h, d, 2, Math.max(0.002, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001))), m, x, y, z, rx, ry, rz);
  k.tbox = (w, h, d, m, x, y, z, tile = 0.5, rx, ry, rz) => {   // box whose UVs tile every `tile` metres
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
    }
    put(g, m, mtx(x, y, z, rx, ry, rz));
  };
  k.cyl = (rt, rb, h, m, x, y, z, seg = 12, rx, ry, rz, open = false) =>
    k.add(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), m, x, y, z, rx, ry, rz);
  k.sph = (r, m, x, y, z, sx, sy, sz) => k.add(new THREE.SphereGeometry(r, 12, 8), m, x, y, z, 0, 0, 0, sx, sy, sz);
  k.tor = (R, r, m, x, y, z, rx, ry, rz, seg = 24, tub = 6) => k.add(new THREE.TorusGeometry(R, r, tub, seg), m, x, y, z, rx, ry, rz);
  k.bar = (a, b, r, m, seg = 8) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_up, d.normalize());
    put(new THREE.CylinderGeometry(r, r, len, seg), m, new THREE.Matrix4().compose(
      new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, _one));
  };
  k.strap = (a, b, w, m, t = 0.005) => {                        // flat webbing between two points
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_fw, d.normalize());
    put(new THREE.BoxGeometry(w, t, len), m, new THREE.Matrix4().compose(
      new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, _one));
  };
  k.tube = (pts, r, m, segs = 24, radial = 6) =>
    put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2]))), segs, r, radial, false), m, new THREE.Matrix4());
  k.flush = () => {
    const out = [];
    for (const [m, list] of buckets) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, m);
      mesh.castShadow = false; mesh.receiveShadow = false;
      parent.add(mesh); out.push(mesh);
    }
    buckets.clear();
    return out;
  };
  return k;
}

export function createCockpit({ minimapCanvas, isMobile = false, dropsCanvas = null, dustCanvas = null, crackCanvas = null, getDustFogOpacity = null, isDustActive = null } = {}) {
  const group = new THREE.Group(); group.name = 'cockpit';
  const body = new THREE.Group(); group.add(body); body.visible = false;
  const rnd = seeded(7741);
  const lerp = THREE.MathUtils.lerp;
  const clamp = THREE.MathUtils.clamp;

  // =====================================================================================
  //  TEXTURES
  // =====================================================================================
  const plateTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#2a3035'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 2) {
      g.fillStyle = `rgba(255,255,255,${0.015 + rnd() * 0.03})`; g.fillRect(x, 0, 1, h);
      if (rnd() < 0.35) { g.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.05})`; g.fillRect(x + 1, 0, 1, h); }
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '70,46,28' : '12,12,14'},${rnd() * 0.14})`;
      g.fillRect(rnd() * w, rnd() * h * 0.4, 1 + rnd() * 2.5, 25 + rnd() * 120);
    }
    for (let i = 0; i < 24; i++) {
      const x = rnd() * w, y = rnd() * h, l = 6 + rnd() * 20;
      g.strokeStyle = `rgba(196,204,210,${0.08 + rnd() * 0.14})`; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (rnd() - 0.5) * 6); g.stroke();
    }
  }, true);
  const dashTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#181c1f'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${rnd() * 0.045})` : `rgba(0,0,0,${rnd() * 0.16})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
    }
    for (let i = 0; i < 34; i++) {                                // dust drifts + scuffs
      const x = rnd() * w, y = rnd() * h;
      g.strokeStyle = `rgba(185,172,150,${0.03 + rnd() * 0.06})`; g.lineWidth = 1 + rnd();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 44, y + (rnd() - 0.5) * 10); g.stroke();
    }
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2; g.strokeRect(4, 4, w - 8, h - 8);
  }, true);
  const seatTex = canvasTex(128, 128, (g, w, h) => {              // racing seat cloth weave
    g.fillStyle = '#1c2024'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      g.fillStyle = ((x + y) / 4) % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.22)'; g.fillRect(x, y, 4, 4);
    }
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.05})`; g.fillRect(rnd() * w, rnd() * h, 1, 1); }
  }, true);
  seatTex.repeat.set(4, 4);
  const rubberTex = canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#0c0e10'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.07)';
    for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 2);
  }, true);
  const floorTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#181c20'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) {
      g.save(); g.translate(x + 8, y + 8); g.rotate(((x + y) / 16) % 2 ? 0.785 : -0.785);
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(-5, -1.5, 10, 3);
      g.restore();
    }
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(90,78,60,${rnd() * 0.1})`; g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 6, 2 + rnd() * 6); }
  }, true);
  floorTex.repeat.set(4, 4);
  const clothTex = canvasTex(128, 128, (g, w, h) => {              // green gaffer cloth across the dash top
    g.fillStyle = '#1c7a55'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 2) { g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(i, 0, 1, h); g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(0, i, w, 1); }
    for (let i = 0; i < 14; i++) { g.strokeStyle = `rgba(0,0,0,${0.08 + rnd() * 0.1})`; g.lineWidth = 1.5; g.beginPath(); const x = rnd() * w; g.moveTo(x, 0); g.lineTo(x + (rnd() - 0.5) * 30, h); g.stroke(); }
    for (let i = 0; i < 80; i++) { g.fillStyle = `rgba(190,175,150,${rnd() * 0.18})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd()); }
  }, true);
  clothTex.repeat.set(4, 1);
  const leatherTex = canvasTex(128, 64, (g, w, h) => {             // beige/grey leather wheel wrap
    g.fillStyle = '#a8a08b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${rnd() * 0.12})` : `rgba(255,255,255,${rnd() * 0.1})`; g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5); }
    g.fillStyle = 'rgba(70,60,40,0.18)'; for (let i = 0; i < 10; i++) g.fillRect(rnd() * w, 0, 8 + rnd() * 20, h);   // worn palm patches
  }, true);
  leatherTex.repeat.set(10, 1);
  const hubTex = canvasTex(128, 128, (g, w, h) => {                 // airbag cover with ram-head emblem
    g.fillStyle = '#a69d89'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.08})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
    g.strokeStyle = '#d4d8da'; g.fillStyle = '#d4d8da'; g.lineWidth = 8; g.lineCap = 'round';
    g.beginPath(); g.arc(44, 54, 21, 0.25 * PI, 1.55 * PI); g.stroke();
    g.beginPath(); g.arc(84, 54, 21, -0.55 * PI, 0.75 * PI); g.stroke();
    g.beginPath(); g.moveTo(50, 66); g.lineTo(78, 66); g.lineTo(71, 100); g.lineTo(57, 100); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2; g.strokeRect(2, 2, w - 4, h - 4);
  });
  const blueTapeTex = canvasTex(512, 64, (g, w, h) => {            // masking-tape switch labels with marker pen
    g.fillStyle = '#10161c'; g.fillRect(0, 0, w, h);
    ['ENGINE', 'LIGHTS', 'DEPLOY', 'WIPER', 'EXIT'].forEach((t, i) => {
      const x = 52 + i * 102;
      g.save(); g.translate(x, 32); g.rotate((rnd() - 0.5) * 0.04);
      g.fillStyle = '#6fb9e2'; g.fillRect(-48, -22, 96, 44);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(-48, -22, 96, 5);
      g.fillStyle = 'rgba(0,0,0,0.12)'; for (let j = 0; j < 7; j++) g.fillRect(-48 + rnd() * 96, -22, 1, 44);
      g.fillStyle = '#10131a'; g.font = 'bold 20px "Comic Sans MS", cursive'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(t, 0, 2);
      g.restore();
    });
  });
  const gpsTex = canvasTex(256, 128, (g, w, h) => {                 // stand-alone GPS unit map
    g.fillStyle = '#e6ead9'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b9d9a2'; g.fillRect(150, 20, 70, 44); g.fillRect(10, 84, 60, 30);
    g.fillStyle = '#a9d0ea'; g.beginPath(); g.moveTo(180, 128); g.quadraticCurveTo(200, 90, 256, 84); g.lineTo(256, 128); g.closePath(); g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.lineCap = 'round';
    for (const [x1, y1, x2, y2] of [[0, 60, 256, 70], [100, 0, 120, 128], [30, 0, 60, 128], [0, 110, 200, 98]]) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
    g.strokeStyle = '#d7c27a'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 60); g.lineTo(256, 70); g.stroke();
    g.strokeStyle = '#c0267a'; g.lineWidth = 5; g.beginPath(); g.moveTo(112, 128); g.lineTo(108, 66); g.lineTo(200, 70); g.stroke();
    g.fillStyle = '#1a73e8'; g.beginPath(); g.moveTo(112, 84); g.lineTo(104, 106); g.lineTo(112, 100); g.lineTo(120, 106); g.closePath(); g.fill();
    g.fillStyle = '#22262b'; g.fillRect(0, 0, w, 20); g.fillStyle = '#ffffff'; g.font = 'bold 12px Arial'; g.textAlign = 'left'; g.fillText('NEXT  HWY 54  2.3 mi', 8, 14);
    g.fillStyle = '#22262b'; g.fillRect(0, h - 16, w, 16); g.fillStyle = '#9cff7a'; g.fillText('ETA 4:12 PM   38 mi', 8, h - 4);
  });
  const radioTex = canvasTex(256, 64, (g, w, h) => {                // CB / radio head unit
    g.fillStyle = '#0d0f11'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#15240f'; g.fillRect(14, 10, 150, 44);
    g.fillStyle = '#9cff7a'; g.font = 'bold 20px monospace'; g.textAlign = 'left';
    g.fillText('CB CH 19', 22, 30); g.fillStyle = '#6fbf55'; g.font = '14px monospace'; g.fillText('SQ 3  FM 98.7', 22, 48);
    g.fillStyle = '#3a4046'; for (let i = 0; i < 4; i++) g.fillRect(176 + i * 20, 12, 14, 10);
  });
  const climateTex = canvasTex(128, 48, (g, w, h) => {              // climate / clock box LCD
    g.fillStyle = '#b3b49a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b2014'; g.font = 'bold 26px monospace'; g.textAlign = 'center'; g.fillText('72°F', 44, 32);
    g.font = 'bold 12px monospace'; g.fillText('AUTO', 100, 20); g.fillText('A/C', 100, 36);
  });
  const kirkeyTex = canvasTex(128, 48, (g, w, h) => {               // sticker on the mirror
    g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, w, h);
    g.fillStyle = '#b01820'; g.beginPath(); g.ellipse(64, 24, 62, 21, 0, 0, PI * 2); g.fill();
    g.strokeStyle = '#e8c850'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#f2e6b0'; g.font = 'bold 22px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KIRKEY', 64, 26);
  });
  const bottleLabelTex = canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#1d5fa8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, 36); g.quadraticCurveTo(32, 20, 64, 36); g.quadraticCurveTo(96, 52, 128, 36); g.lineTo(128, 64); g.lineTo(0, 64); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.font = 'bold 15px Arial'; g.textAlign = 'center'; g.fillText('PURE WATER', 64, 20);
  }, true);
  const ribTex = canvasTex(64, 16, (g, w, h) => {                   // corrugated conduit
    g.fillStyle = '#0a0b0c'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) { g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, 0, 3, h); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x + 4, 0, 3, h); }
  }, true);
  ribTex.repeat.set(36, 1);
  const furTex = canvasTex(128, 128, (g, w, h) => {                 // furry microphone windscreen
    g.fillStyle = '#6f7274'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) {
      const x = rnd() * w, y = rnd() * h, a = rnd() * PI * 2, l = 4 + rnd() * 8;
      g.strokeStyle = rnd() < 0.5 ? `rgba(200,204,206,${0.2 + rnd() * 0.3})` : `rgba(30,32,34,${0.2 + rnd() * 0.3})`;
      g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }, true);
  const grimeTex = canvasTex(1024, 512, (g, w, h) => {              // road film, bug spatter, chips, tint band, stickers
    g.clearRect(0, 0, w, h);
    let gr = g.createLinearGradient(0, h * 0.7, 0, h);
    gr.addColorStop(0, 'rgba(190,170,130,0)'); gr.addColorStop(1, 'rgba(190,170,130,0.3)');
    g.fillStyle = gr; g.fillRect(0, h * 0.7, w, h * 0.3);
    gr = g.createLinearGradient(0, 0, 0, h * 0.16);
    gr.addColorStop(0, 'rgba(18,64,96,0.55)'); gr.addColorStop(1, 'rgba(18,64,96,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h * 0.16);
    for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const rg = g.createRadialGradient(cx, cy, 0, cx, cy, 260);
      rg.addColorStop(0, 'rgba(120,105,80,0.24)'); rg.addColorStop(1, 'rgba(120,105,80,0)');
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }
    for (let i = 0; i < 70; i++) {
      const x = rnd() * w, y0 = h * (0.3 + rnd() * 0.65), len = 30 + rnd() * 120;
      g.strokeStyle = `rgba(210,200,180,${0.03 + rnd() * 0.07})`; g.lineWidth = 1 + rnd() * 2;
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x + (rnd() - 0.5) * 14, y0 - len); g.stroke();
    }
    for (let i = 0; i < 170; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '60,55,40' : '235,230,210'},${0.06 + rnd() * 0.15})`;
      g.beginPath(); g.arc(rnd() * w, rnd() * h, 0.6 + rnd() * 2.4, 0, PI * 2); g.fill();
    }
    for (const [cx, cy] of [[170, 230], [780, 150], [600, 340]]) {   // stone chips
      g.strokeStyle = 'rgba(240,250,250,0.55)'; g.lineWidth = 1.2;
      for (let i = 0; i < 7; i++) { const a = rnd() * PI * 2, l = 8 + rnd() * 22; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.arc(cx, cy, 2.2, 0, PI * 2); g.fill();
    }
    g.fillStyle = 'rgba(236,226,120,0.85)'; g.fillRect(44, 54, 70, 42);          // inspection sticker
    g.fillStyle = '#2a2a24'; g.font = 'bold 20px Arial'; g.textAlign = 'center'; g.fillText('07', 79, 82);
    g.fillStyle = 'rgba(20,26,30,0.8)'; g.fillRect(870, 54, 90, 34);              // toll tag
    g.save(); g.rotate(-0.4);
    gr = g.createLinearGradient(0, 0, 220, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.07)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(100, 180, 220, 900); g.fillRect(520, 40, 140, 900);
    g.restore();
  });

  // live canvases
  const telCanvas = document.createElement('canvas'); telCanvas.width = 256; telCanvas.height = 128;
  const telCtx = telCanvas.getContext('2d');
  const telTex = new THREE.CanvasTexture(telCanvas); telTex.colorSpace = THREE.SRGBColorSpace;
  const lcdCanvas = document.createElement('canvas'); lcdCanvas.width = 128; lcdCanvas.height = 24;
  const lcdCtx = lcdCanvas.getContext('2d');
  const lcdTex = new THREE.CanvasTexture(lcdCanvas); lcdTex.colorSpace = THREE.SRGBColorSpace;
  function drawTelemetry(t, sp, rp, engine) {
    const g = telCtx, w = 256, h = 128;
    g.fillStyle = engine ? '#071b24' : '#04090c'; g.fillRect(0, 0, w, h);
    if (!engine) { g.fillStyle = '#2f5566'; g.font = 'bold 14px monospace'; g.textAlign = 'left'; g.fillText('STANDBY', 8, 20); telTex.needsUpdate = true; return; }
    g.strokeStyle = 'rgba(77,255,136,0.2)'; g.lineWidth = 1;
    for (let x = 0; x < w; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = '#4dff88'; g.lineWidth = 2; g.beginPath();
    for (let x = 0; x < w; x += 3) g.lineTo(x, h * 0.5 + Math.sin(x * 0.08 + t * 3) * (10 + sp * 18) + Math.cos(x * 0.21 - t * 5) * 6);
    g.stroke();
    g.textAlign = 'left'; g.font = 'bold 12px monospace';
    g.fillStyle = '#7fe3ff'; g.fillText('BARO 984 hPa   WIND SYS', 8, 14);
    g.fillStyle = '#ffb52e'; g.fillText('LINK: ONLINE  DOPPLER OK', 8, h - 30);
    g.fillStyle = '#9cc3d4'; g.fillText(`SPD ${(sp * 100) | 0}%  RPM ${(rp * 100) | 0}%  12.8V`, 8, h - 12);
    telTex.needsUpdate = true;
  }
  function drawLcd(text) {
    lcdCtx.fillStyle = '#14210f'; lcdCtx.fillRect(0, 0, 128, 24);
    lcdCtx.fillStyle = '#9cff7a'; lcdCtx.font = 'bold 16px monospace'; lcdCtx.textAlign = 'center'; lcdCtx.fillText(text, 64, 18);
    lcdTex.needsUpdate = true;
  }
  drawTelemetry(0, 0, 0, false); drawLcd('--------');

  // =====================================================================================
  //  MATERIALS
  // =====================================================================================
  const ledStatic = (c) => mat(c, 0, 0.4, { emissive: c, emissiveIntensity: 2 });
  const M = {
    dash: mat(0xffffff, 0.15, 0.85, { map: dashTex }), top: mat(0x111417, 0.08, 0.96, { map: dashTex }),
    plate: mat(0xffffff, 0.55, 0.48, { map: plateTex }),
    steel: mat(0x9aa2a8, 0.9, 0.26), alum: mat(0xaeb4b8, 0.85, 0.35), chrome: mat(0xd0d5d9, 0.95, 0.16),
    rubber: mat(0xffffff, 0.05, 0.95, { map: rubberTex }),
    floor: mat(0xffffff, 0.35, 0.78, { map: floorTex }),
    seat: mat(0xffffff, 0, 0.92, { map: seatTex }),
    leather: mat(0xffffff, 0.02, 0.85, { map: leatherTex }), beige: mat(0x9d9582, 0.05, 0.7),
    hubLogo: mat(0xffffff, 0.1, 0.55, { map: hubTex }),
    liner: mat(0x0c0e0f, 0, 1), red: mat(0xb01820, 0.3, 0.5), cloth: mat(0xffffff, 0, 1, { map: clothTex }),
    black: mat(0x060708, 0.45, 0.55), sw: mat(0xb8bec4, 0.92, 0.22), yellow: mat(0xe0b62d, 0.25, 0.45),
    cage: mat(0x15181a, 0.75, 0.45), pad: mat(0x0a0b0c, 0, 0.95), cup: mat(0x050607, 0.3, 0.6, { side: THREE.DoubleSide }),
    orange: mat(0xe8641a, 0.1, 0.55), rib: mat(0xffffff, 0, 0.8, { map: ribTex }),
    web: mat(0xb3141b, 0, 0.9), webBlack: mat(0x0d0d0f, 0, 0.9),
    fur: mat(0xffffff, 0, 1, { map: furTex }), extinguisher: mat(0xb01820, 0.4, 0.4),
    fin: mat(0x15181b, 0.6, 0.5), bezel: mat(0x2a3036, 0.3, 0.6),
    capBlue: mat(0x2a6ec0, 0, 0.5),
    bottleLabel: new THREE.MeshStandardMaterial({ map: bottleLabelTex, roughness: 0.6, side: THREE.DoubleSide }),
    bottle: new THREE.MeshStandardMaterial({ color: 0xaad8f5, metalness: 0.1, roughness: 0.15, transparent: true, opacity: 0.45, depthWrite: false }),
    water: new THREE.MeshStandardMaterial({ color: 0x8fc8ee, metalness: 0.1, roughness: 0.1, transparent: true, opacity: 0.6, depthWrite: false }),
    glass: new THREE.MeshStandardMaterial({ color: 0x8fb8cc, metalness: 0.15, roughness: 0.08, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }),
    gaugeGlass: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.07, depthWrite: false }),
    lensGlass: new THREE.MeshStandardMaterial({ color: 0x0a1822, metalness: 0.9, roughness: 0.05 }),
    ledOff: mat(0x222222, 0, 0.5), ledOn: mat(0x4dff88, 0, 0.4, { emissive: 0x4dff88, emissiveIntensity: 2 }),
    ledRed: mat(0xff3b2e, 0, 0.4, { emissive: 0xff3b2e, emissiveIntensity: 2 }),
    ledAmber: mat(0xffb52e, 0, 0.4, { emissive: 0xffb52e, emissiveIntensity: 2 }),
    ledGreenS: ledStatic(0x4dff88), ledRedS: ledStatic(0xff3b2e),
    wires: [0xb01820, 0xe0b62d, 0x2f6aa8, 0xe9ebea, 0x3a7d4e].map(c => mat(c, 0, 0.6))
  };

  // plain (non-merged) helpers - used for shell pieces that fit() resizes and for animated parts
  const add = (geo, m, p = [0, 0, 0], r = [0, 0, 0], parent = body) => {
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(...p); mesh.rotation.set(...r); parent.add(mesh); return mesh;
  };
  const box = (w, h, d, m, p, r, parent) => add(new THREE.BoxGeometry(w, h, d), m, p, r, parent);
  const rod = (a, b, rad, m, parent = body) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, d.length(), 8), m);
    mesh.position.copy(A).add(B).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    parent.add(mesh); return mesh;
  };

  // reusable detail: camera with RAM-style mount (faces -z)
  const camera = (k, x, y, z, ry = 0, s = 1, rx = 0, mount = true) => {
    const P = k.mtx(x, y, z, rx, ry, 0);
    k.at(P, new RoundedBoxGeometry(0.07 * s, 0.055 * s, 0.1 * s, 2, 0.012 * s), M.black, 0, 0, 0);
    k.at(P, new THREE.CylinderGeometry(0.022 * s, 0.026 * s, 0.03 * s, 14), M.black, 0, 0, -0.06 * s, PI / 2, 0, 0);
    k.at(P, new THREE.CircleGeometry(0.018 * s, 12), M.lensGlass, 0, 0, -0.0755 * s, 0, PI, 0);
    k.at(P, new THREE.SphereGeometry(0.004 * s, 6, 4), M.ledRedS, 0.022 * s, 0.02 * s, -0.04 * s);
    if (mount) {
      k.at(P, new THREE.SphereGeometry(0.014 * s, 8, 6), M.steel, 0, -0.04 * s, 0.01 * s);
      k.at(P, new THREE.CylinderGeometry(0.008 * s, 0.008 * s, 0.05 * s, 8), M.steel, 0, -0.07 * s, 0.01 * s);
    }
  };

  // =====================================================================================
  //  SHELL (resized by fit())  - eye is the origin, -z is forward
  // =====================================================================================
  const dashBody = box(1, 0.44, 0.64, M.dash, [0, -0.62, -1.0]);
  const dashTop = box(1, 0.03, 0.66, M.top, [0, -0.415, -1.0]);
  const dashLip = box(1, 0.05, 0.14, M.black, [0, -0.40, -1.28]);
  const firewall = box(1, 0.72, 0.08, M.liner, [0, -0.74, -1.28]);
  const wallL = box(0.08, 0.72, 2.24, M.dash, [0, -0.73, -0.18]);
  const wallR = box(0.08, 0.72, 2.24, M.dash, [0, -0.73, -0.18]);
  const sillL = box(0.11, 0.05, 2.24, M.top, [0, -0.40, -0.18]);
  const sillR = box(0.11, 0.05, 2.24, M.top, [0, -0.40, -0.18]);
  const armL = box(0.11, 0.06, 0.65, M.seat, [0, -0.58, -0.15]);
  const armR = box(0.11, 0.06, 0.65, M.seat, [0, -0.58, -0.15]);
  const handleL = box(0.03, 0.04, 0.14, M.steel, [0, -0.50, -0.35]);
  const handleR = box(0.03, 0.04, 0.14, M.steel, [0, -0.50, -0.35]);
  const rearWall = box(1, 1, 0.08, M.liner, [0, -0.25, 0.88]);
  const rearTrim = box(1, 0.05, 0.10, M.dash, [0, -0.39, 0.85]);
  const roof = box(1, 0.06, 2.02, M.liner, [0, 0.55, -0.07]);
  const floor = box(1, 0.06, 2.32, M.floor, [0, -1.08, -0.16]);
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), M.glass); windshield.renderOrder = 6; body.add(windshield);
  const wsGrime = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: grimeTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  wsGrime.renderOrder = 6; wsGrime.position.z = -0.001; windshield.add(wsGrime);
  const wsDropsTex = dropsCanvas ? new THREE.CanvasTexture(dropsCanvas) : null;
  if (wsDropsTex) wsDropsTex.colorSpace = THREE.SRGBColorSpace;
  const wsDropsMesh = wsDropsTex ? new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: wsDropsTex, transparent: true, depthWrite: false, side: THREE.DoubleSide })) : null;
  if (wsDropsMesh) { wsDropsMesh.renderOrder = 7; windshield.add(wsDropsMesh); wsDropsMesh.position.z = -0.002; }
  const wsDustTex = dustCanvas ? new THREE.CanvasTexture(dustCanvas) : null;
  if (wsDustTex) wsDustTex.colorSpace = THREE.SRGBColorSpace;
  const wsDustMesh = wsDustTex ? new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: wsDustTex, transparent: true, depthWrite: false, side: THREE.DoubleSide })) : null;
  if (wsDustMesh) { wsDustMesh.renderOrder = 7; windshield.add(wsDustMesh); wsDustMesh.position.z = -0.003; }
  const wsFogMat = new THREE.MeshBasicMaterial({ color: 0xdce5ea, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const wsFogMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), wsFogMat);
  wsFogMesh.renderOrder = 7; wsFogMesh.position.z = -0.004; windshield.add(wsFogMesh);
  const wsCrackTex = crackCanvas ? new THREE.CanvasTexture(crackCanvas) : null;
  if (wsCrackTex) wsCrackTex.colorSpace = THREE.SRGBColorSpace;
  const wsCrackMesh = wsCrackTex ? new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: wsCrackTex, transparent: true, depthWrite: false, side: THREE.DoubleSide })) : null;
  if (wsCrackMesh) { wsCrackMesh.renderOrder = 8; wsCrackMesh.visible = false; windshield.add(wsCrackMesh); wsCrackMesh.position.z = -0.005; }
  // 3D wiper blade on the exterior bottom-right of the windshield
  const wsWiperPivot = new THREE.Group();
  wsWiperPivot.position.set(0.46, -0.48, -0.012);
  box(0.76, 0.012, 0.012, M.black, [-0.38, 0, 0], [0, 0, 0], wsWiperPivot);
  box(0.54, 0.018, 0.018, M.rubber, [-0.46, 0.01, -0.004], [0, 0, 0], wsWiperPivot);
  add(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 10), M.steel, [0, 0, 0], [PI / 2, 0, 0], wsWiperPivot);
  windshield.add(wsWiperPivot);
  const winL = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1), M.glass); winL.rotation.y = PI / 2; body.add(winL);
  const winR = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1), M.glass); winR.rotation.y = -PI / 2; body.add(winR);
  const pillarL = new THREE.Group(), pillarR = new THREE.Group(); body.add(pillarL, pillarR);

  // ---- working rearview mirror ----
  const mirrorRT = new THREE.WebGLRenderTarget(isMobile ? 256 : 512, isMobile ? 80 : 160, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  mirrorRT.texture.wrapS = THREE.RepeatWrapping;
  mirrorRT.texture.repeat.x = -1;
  mirrorRT.texture.offset.x = 1;
  const mirrorCam = new THREE.PerspectiveCamera(50, 0.31 / 0.075, 0.35, 900);
  const mirror = new THREE.Group(); body.add(mirror);
  {
    const km = makeKit(mirror);
    km.rbox(0.36, 0.115, 0.034, 0.02, M.black, 0, 0.3, -1.08);
    km.rbox(0.33, 0.092, 0.012, 0.01, M.plate, 0, 0.3, -1.072);
    km.bar([0, 0.48, -1.1], [0, 0.34, -1.08], 0.012, M.black);
    km.bar([0.04, 0.48, -1.1], [0.0, 0.34, -1.08], 0.008, M.black);
    km.sph(0.02, M.black, 0, 0.32, -1.085);
    km.rbox(0.05, 0.02, 0.03, 0.006, M.black, 0, 0.485, -1.1);
    camera(km, 0.36, 0.30, -1.04, 0, 0.9, 0, false);                  // dashcam beside the mirror
    km.bar([0.36, 0.34, -1.0], [0.36, 0.46, -1.04], 0.009, M.steel);
    km.sph(0.014, M.steel, 0.36, 0.46, -1.04);
    km.tube([[0.37, 0.3, -0.98], [0.5, 0.2, -0.95], [0.62, 0.3, -1.0], [0.7, 0.45, -1.06]], 0.004, M.black, 16, 4);
    km.flush();
  }
  const mirrorGlass = add(new THREE.PlaneGeometry(0.31, 0.075), new THREE.MeshBasicMaterial({ map: mirrorRT.texture }), [0, 0.3, -1.059], [0, 0, 0], mirror);
  add(new THREE.PlaneGeometry(0.06, 0.0225), new THREE.MeshBasicMaterial({ map: kirkeyTex, transparent: true }), [0.1, 0.275, -1.0585], [0, 0, 0], mirror);

  // =====================================================================================
  //  STEERING WHEEL, COLUMN, STALKS
  // =====================================================================================
  const wheelTilt = new THREE.Group(); wheelTilt.position.set(0, -0.3, -0.62); wheelTilt.rotation.x = -0.55; body.add(wheelTilt);
  const wheelPivot = new THREE.Group(); wheelTilt.add(wheelPivot);
  {
    const kw = makeKit(wheelPivot);
    kw.tor(0.19, 0.024, M.leather, 0, 0, 0, 0, 0, 0, 44, 12);
    for (const s of [-1, 1]) kw.rbox(0.045, 0.1, 0.062, 0.022, M.leather, s * 0.19, -0.015, 0);       // 3 & 9 o'clock thumb grips
    for (let i = 0; i < 44; i++) {                                                                  // stitching
      const a = i / 44 * PI * 2;
      kw.box(0.014, 0.0025, 0.003, M.yellow, Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0.0245, 0, 0, a + PI / 2);
    }
    for (const a of [PI * 1.04, -PI * 0.04, -PI / 2]) {                                              // three spokes
      kw.bar([Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.012], [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.012], 0.018, M.beige, 10);
    }
    kw.rbox(0.17, 0.125, 0.05, 0.03, M.beige, 0, 0, 0.018);                                           // airbag housing
    for (const s of [-1, 1]) {                                                                       // steering-wheel controls
      kw.rbox(0.05, 0.055, 0.014, 0.008, M.black, s * 0.115, -0.012, 0.04);
      for (let j = 0; j < 3; j++) kw.cyl(0.006, 0.006, 0.006, M.sw, s * 0.115, -0.03 + j * 0.017, 0.049, 8, PI / 2, 0, 0);
    }
    kw.flush();
    add(new THREE.PlaneGeometry(0.12, 0.09), M.hubLogo, [0, 0, 0.0445], [0, 0, 0], wheelPivot);
  }
  {
    const kc = makeKit(body);
    kc.bar([0, -0.3, -0.62], [0, -0.58, -0.93], 0.045, M.black, 10);                                  // column
    kc.rbox(0.3, 0.14, 0.2, 0.04, M.black, 0, -0.46, -0.78, -0.4);                                    // shroud
    kc.cyl(0.018, 0.018, 0.03, M.steel, 0.09, -0.4, -0.7, 10, PI / 2, 0, 0);                          // ignition barrel
    kc.bar([0.09, -0.4, -0.69], [0.13, -0.37, -0.68], 0.004, M.steel, 4);                             // key
    kc.rbox(0.03, 0.04, 0.008, 0.004, M.black, 0.135, -0.36, -0.68);                                  // key fob
    kc.bar([-0.05, -0.35, -0.68], [-0.21, -0.32, -0.66], 0.009, M.black);                             // turn stalk
    kc.cyl(0.011, 0.011, 0.05, M.rubber, -0.2, -0.32, -0.66, 8, 0, 0, PI / 2);
    kc.flush();
  }
  const wiperStalk = new THREE.Group(); wiperStalk.position.set(0.05, -0.35, -0.68); body.add(wiperStalk);
  rod([0, 0, 0], [0.16, 0.03, 0.02], 0.009, M.black, wiperStalk);
  add(new THREE.CylinderGeometry(0.013, 0.013, 0.03, 8), M.steel, [0.16, 0.03, 0.02], [0, 0, PI / 2], wiperStalk);
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.07, 8), M.rubber, [0.11, 0.02, 0.013], [0, 0, PI / 2], wiperStalk);

  // =====================================================================================
  //  INSTRUMENT BINNACLE  (white-face cluster, chrome bezels, warning lamps, LCD)
  // =====================================================================================
  const dialMats = [];
  const binn = new THREE.Group(); binn.position.set(0, -0.36, -0.93); binn.rotation.x = -0.45; body.add(binn);
  const kb = makeKit(binn);
  kb.rbox(0.66, 0.25, 0.05, 0.015, M.black, 0, 0, -0.03);
  kb.rbox(0.68, 0.03, 0.17, 0.01, M.top, 0, 0.13, 0.03);                                              // hood
  for (const s of [-1, 1]) kb.rbox(0.014, 0.1, 0.15, 0.006, M.top, s * 0.337, 0.08, 0.025);
  const mkGauge = (parent, kit, x, y, r, tex, z = 0) => {
    const faceMat = mat(0xffffff, 0, 0.55, { map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.15 });
    dialMats.push(faceMat);
    add(new THREE.CircleGeometry(r, 36), faceMat, [x, y, z + 0.002], [0, 0, 0], parent);
    kit.tor(r + 0.004, 0.007, M.chrome, x, y, z + 0.006, 0, 0, 0, 36, 8);
    kit.cyl(r + 0.012, r + 0.012, 0.03, M.cup, x, y, z - 0.008, 28, PI / 2, 0, 0, true);
    kit.add(new THREE.CircleGeometry(r, 28), M.gaugeGlass, x, y, z + 0.022);
    const needle = new THREE.Group(); needle.position.set(x, y, z + 0.012); parent.add(needle);
    const kn = makeKit(needle);
    kn.box(0.006, r * 0.8, 0.003, M.red, 0, r * 0.34, 0);
    kn.box(0.011, r * 0.18, 0.003, M.red, 0, -r * 0.1, 0);
    kn.cyl(0.011, 0.011, 0.012, M.black, 0, 0, 0, 10, PI / 2, 0, 0);
    kn.flush();
    return needle;
  };
  const needleSpeed = mkGauge(binn, kb, -0.16, 0, 0.1, dialTexture(100, 'SPEED', 0.85));
  const needleRpm = mkGauge(binn, kb, 0.02, 0, 0.08, dialTexture(80, 'RPM', 0.8));
  const needleFuel = mkGauge(binn, kb, 0.17, 0.04, 0.045, dialTexture(100, 'FUEL', 2, 50));
  const needleHull = mkGauge(binn, kb, 0.17, -0.055, 0.045, dialTexture(100, 'HULL', 2, 50));
  kb.flush();
  add(new THREE.PlaneGeometry(0.06, 0.014), new THREE.MeshBasicMaterial({ map: lcdTex }), [-0.16, -0.072, 0.012], [0, 0, 0], binn);
  const lampMats = {};
  [['oil', 0xff3b2e, -0.03], ['batt', 0xff3b2e, 0.0], ['check', 0xffb52e, 0.03], ['brake', 0xff3b2e, 0.06], ['fuel', 0xffb52e, 0.09]].forEach(([key, color, x]) => {
    const m = mat(new THREE.Color(color).multiplyScalar(0.25).getHex(), 0, 0.4, { emissive: color, emissiveIntensity: 0 });
    lampMats[key] = m;
    add(new THREE.SphereGeometry(0.008, 8, 6), m, [x, -0.1, 0.01], [0, 0, 0], binn);
  });

  // =====================================================================================
  //  CENTRE STACK: GPS, telemetry, radio, tape-labelled switches, camera
  // =====================================================================================
  const clickables = [];
  const hit = (w, h, d, p, parent, action) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
    m.position.set(...p); m.userData.action = action; parent.add(m); clickables.push(m); return m;
  };
  const stack = new THREE.Group(); stack.position.set(0.68, -0.16, -0.88); stack.rotation.x = -0.35; body.add(stack);
  {
    const ks = makeKit(stack);
    ks.rbox(0.54, 0.57, 0.05, 0.01, M.plate, 0, 0.015, 0);
    for (const bx of [-0.25, 0.25]) for (const by of [-0.25, 0.28]) {
      ks.cyl(0.008, 0.008, 0.012, M.steel, bx, by, 0.032, 6, PI / 2, 0, 0);
      ks.box(0.012, 0.002, 0.002, M.black, bx, by, 0.039);
    }
    ks.rbox(0.4, 0.22, 0.018, 0.01, M.black, 0, 0.2, 0.035);                                          // GPS bezel
    ks.rbox(0.38, 0.1, 0.014, 0.008, M.black, 0, 0.045, 0.034);                                       // telemetry bezel
    ks.rbox(0.34, 0.075, 0.02, 0.008, M.black, 0, -0.06, 0.035);                                      // radio head
    for (const kx of [0.11, 0.15]) {
      ks.cyl(0.014, 0.014, 0.02, M.black, kx, -0.06, 0.05, 14, PI / 2, 0, 0);
      ks.tor(0.014, 0.0025, M.chrome, kx, -0.06, 0.06, 0, 0, 0, 14, 4);
    }
    ks.rbox(0.05, 0.035, 0.018, 0.005, M.bezel, -0.138, -0.06, 0.048);
    for (let i = 0; i < 4; i++) ks.cyl(0.0035, 0.0035, 0.003, M.sw, 0.11 - i * 0.012 - 0.012, -0.088, 0.047, 6, PI / 2, 0, 0);
    ks.bar([-0.16, -0.025, 0.045], [-0.2, 0.25, 0.03], 0.003, M.black, 4);                          // coax to the roof antenna
    camera(ks, 0.17, 0.31, 0.02, 0, 0.9, 0.35);                                                      // camera on top of the stack
    ks.flush();
    add(new THREE.PlaneGeometry(0.36, 0.18), new THREE.MeshBasicMaterial({ map: gpsTex }), [0, 0.2, 0.0455], [0, 0, 0], stack);
    add(new THREE.PlaneGeometry(0.36, 0.085), new THREE.MeshBasicMaterial({ map: telTex }), [0, 0.045, 0.0415], [0, 0, 0], stack);
    add(new THREE.PlaneGeometry(0.2, 0.05), new THREE.MeshBasicMaterial({ map: radioTex }), [-0.04, -0.06, 0.0455], [0, 0, 0], stack);
    add(new THREE.PlaneGeometry(0.3, 0.036), new THREE.MeshBasicMaterial({ map: blueTapeTex }), [0, -0.145, 0.036], [0, 0, 0], stack);
  }
  hit(0.18, 0.08, 0.08, [0.11, 0.02, 0.01], wiperStalk, 'wiper');
  const toggles = [];
  const toggleActions = ['engine', 'lights', 'deploy', 'wiper', 'pov'];
  for (let i = 0; i < 5; i++) {
    const t = new THREE.Group(); t.position.set(-0.12 + i * 0.06, -0.2, 0.04); stack.add(t);
    const kt = makeKit(t);
    kt.rbox(0.034, 0.03, 0.012, 0.004, M.black, 0, 0, 0);
    kt.cyl(0.01, 0.01, 0.008, M.steel, 0, 0, 0.007, 6, PI / 2, 0, 0);
    kt.flush();
    const pivot = new THREE.Group(); t.add(pivot);                  // lever + tip rotate together
    const kp = makeKit(pivot);
    kp.bar([0, 0, 0], [0, 0, 0.035], 0.006, M.sw, 6);
    kp.sph(0.01, M.sw, 0, 0, 0.037);
    kp.flush();
    const led = add(new THREE.SphereGeometry(0.006, 8, 6), M.ledOff, [0, 0.022, 0.007], [0, 0, 0], t);
    hit(0.056, 0.1, 0.06, [0, 0.03, 0.03], t, toggleActions[i]);
    toggles.push({ pivot, led, action: toggleActions[i] });
  }

  // aftermarket gauge pod (oil / temp / volts)
  const pod = new THREE.Group(); pod.position.set(1.0, -0.2, -0.94); pod.rotation.set(-0.35, -0.2, 0); body.add(pod);
  const kpod = makeKit(pod);
  kpod.rbox(0.13, 0.37, 0.04, 0.012, M.black, 0, 0, 0);
  const auxNeedles = [0.115, 0, -0.115].map((y, i) =>
    mkGauge(pod, kpod, 0, y, 0.04, dialTexture(100, ['OIL', 'TEMP', 'VOLT'][i], 0.9, 20), 0.02));
  kpod.flush();

  // left rocker panel
  const left = new THREE.Group(); left.position.set(-0.42, -0.33, -0.84); left.rotation.set(-0.3, 0.5, 0); body.add(left);
  {
    const kl = makeKit(left);
    kl.rbox(0.22, 0.2, 0.04, 0.008, M.plate, 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      const x = -0.07 + (i % 3) * 0.07, y = 0.04 - Math.floor(i / 3) * 0.08;
      kl.rbox(0.03, 0.04, 0.015, 0.005, i % 3 ? M.black : M.red, x, y, 0.03, i % 2 ? 0.2 : -0.2);
      kl.sph(0.004, i % 2 ? M.ledGreenS : M.ledRedS, x, y + 0.03, 0.028);
    }
    kl.flush();
  }

  // climate / clock box under the dash
  add(new THREE.PlaneGeometry(0.1, 0.037), new THREE.MeshBasicMaterial({ map: climateTex }), [0.27, -0.5, -0.87], [-0.3, 0, 0]);

  // =====================================================================================
  //  HYDRAULIC LEVER BANK  (click = deploy; levers pull while deploying)
  // =====================================================================================
  const levers = new THREE.Group(); levers.position.set(0.42, -0.76, -0.9); body.add(levers);
  const leverPivots = [];
  {
    const kl = makeKit(levers);
    kl.rbox(0.38, 0.1, 0.15, 0.015, M.fin, 0, 0, 0);
    kl.rbox(0.4, 0.02, 0.17, 0.006, M.steel, 0, 0.055, 0);
    for (let i = 0; i < 6; i++) {
      const x = -0.165 + i * 0.066;
      kl.cyl(0.014, 0.014, 0.03, M.steel, x, 0.075, 0, 10);                                         // lever gaiter
      kl.cyl(0.01, 0.01, 0.04, M.alum, x, -0.07, 0.085, 8, PI / 2, 0, 0);                           // fittings
      kl.tube([[x, -0.075, 0.1], [x + (i % 2 ? 0.05 : -0.05), -0.2, 0.18], [x, -0.3, 0.1]], 0.009, i % 3 === 0 ? M.red : M.black, 14, 6);
    }
    for (let i = 0; i < 4; i++) kl.cyl(0.009, 0.009, 0.012, M.steel, -0.17 + i * 0.113, 0.07, 0.07, 6);
    kl.flush();
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Group(); p.position.set(-0.165 + i * 0.066, 0.08, 0); levers.add(p);
      const kp = makeKit(p);
      const len = 0.2 + (i % 3) * 0.015;
      kp.bar([0, 0, 0], [0, len, 0], 0.007, M.sw, 8);
      kp.sph(0.019, i === 2 || i === 3 ? M.red : M.black, 0, len + 0.012, 0);
      kp.cyl(0.011, 0.011, 0.014, M.chrome, 0, len - 0.02, 0, 8);
      kp.flush();
      p.rotation.x = (i % 2 ? 1 : -1) * 0.04;
      leverPivots.push({ p, rest: p.rotation.x });
    }
    hit(0.42, 0.34, 0.2, [0, 0.12, 0], levers, 'deploy');
  }

  // =====================================================================================
  //  LAPTOP RIG: swing arm, inverter/radio chassis, rugged laptop
  // =====================================================================================
  const laptopDeckTex = canvasTex(512, 384, (g, w, h) => {
    g.fillStyle = '#20252a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#111417'; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#0f1215'; g.fillRect(28, 28, w - 56, 186);
    for (let r = 0; r < 5; r++) {
      const cols = r === 4 ? 8 : 13, kw = (w - 84) / cols;
      for (let c = 0; c < cols; c++) {
        const isSpace = r === 4 && c === 3;
        if (r === 4 && c > 3 && c < 6) continue;
        const x = 40 + c * kw, y = 40 + r * 33, ww = isSpace ? kw * 2.8 : kw - 5;
        g.fillStyle = '#323940'; g.fillRect(x, y, ww, 26);
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, y, ww, 2);
        g.fillStyle = 'rgba(200,205,210,0.5)'; g.fillRect(x + ww / 2 - 3, y + 10, 6, 4);
      }
    }
    g.fillStyle = '#161a1e'; g.fillRect(w * 0.34, 236, w * 0.32, 92);
    g.strokeStyle = '#384048'; g.lineWidth = 2; g.strokeRect(w * 0.34, 236, w * 0.32, 92);
    g.fillStyle = '#2a3036'; g.fillRect(w * 0.34, 332, w * 0.155, 22); g.fillRect(w * 0.505, 332, w * 0.155, 22);
    g.fillStyle = '#4dff88'; g.fillRect(42, 344, 12, 6);
    g.fillStyle = '#ffb52e'; g.fillRect(62, 344, 12, 6);
    g.fillStyle = '#7a8288'; g.font = 'bold 18px Arial'; g.textAlign = 'right'; g.fillText('acer', w - 40, 350);
  });
  const glareTex = canvasTex(64, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.02)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const laptopRig = new THREE.Group(); body.add(laptopRig);
  const laptop = new THREE.Group(); laptop.position.set(1.42, -0.28, -0.8); laptop.rotation.set(0, -0.35, 0); laptopRig.add(laptop);
  const laptopBase = new THREE.Group(); laptopBase.rotation.x = 0.15; laptop.add(laptopBase);
  {
    const kl = makeKit(laptopBase);
    kl.rbox(0.46, 0.026, 0.34, 0.008, M.black, 0, 0, 0);
    for (const hx of [-0.15, 0.15]) kl.cyl(0.012, 0.012, 0.05, M.steel, hx, 0.012, -0.16, 10, 0, 0, PI / 2);
    for (const sx of [-0.23, 0.23]) for (const sz of [-0.17, 0.17]) kl.rbox(0.03, 0.03, 0.03, 0.01, M.rubber, sx, 0, sz);
    kl.flush();
    add(new THREE.PlaneGeometry(0.44, 0.32), mat(0xffffff, 0.15, 0.7, { map: laptopDeckTex }), [0, 0.014, 0], [-PI / 2, 0, 0], laptopBase);
  }
  const lid = new THREE.Group(); lid.position.set(0, 0.01, -0.16); lid.rotation.x = -0.25; laptop.add(lid);
  hit(0.48, 0.34, 0.05, [0, 0.17, 0.01], lid, 'map');                  // click the laptop = full storm map
  {
    const kl = makeKit(lid);
    kl.rbox(0.48, 0.34, 0.022, 0.01, M.black, 0, 0.17, 0);
    kl.box(0.455, 0.315, 0.002, M.bezel, 0, 0.17, 0.0115);
    for (const bx of [-0.23, 0.23]) for (const by of [0.01, 0.33]) kl.rbox(0.03, 0.03, 0.028, 0.01, M.rubber, bx, by, 0);
    kl.cyl(0.004, 0.004, 0.008, M.steel, 0, 0.326, 0.011, 8, PI / 2, 0, 0);
    kl.sph(0.0025, M.ledGreenS, 0.03, 0.326, 0.0125);
    kl.flush();
  }
  let mapTex = null;
  if (minimapCanvas) { mapTex = new THREE.CanvasTexture(minimapCanvas); mapTex.colorSpace = THREE.SRGBColorSpace; }
  add(new THREE.PlaneGeometry(0.42, 0.28), new THREE.MeshBasicMaterial({ map: mapTex, color: mapTex ? 0xffffff : 0x1c3a5a }), [0, 0.17, 0.0125], [0, 0, 0], lid);
  add(new THREE.PlaneGeometry(0.42, 0.28), new THREE.MeshBasicMaterial({ map: glareTex, transparent: true, depthWrite: false }), [0, 0.17, 0.0132], [0, 0, 0], lid);
  {
    const kr = makeKit(laptopRig);
    kr.rbox(0.5, 0.07, 0.3, 0.012, M.black, 1.42, -0.38, -0.78);                       // inverter / radio chassis
    for (let i = 0; i < 10; i++) kr.box(0.46, 0.012, 0.012, M.fin, 1.42, -0.34, -0.9 + i * 0.03);
    for (let i = 0; i < 8; i++) kr.box(0.006, 0.05, 0.3, M.fin, 1.2 + i * 0.06, -0.38, -0.78);
    kr.rbox(0.06, 0.03, 0.012, 0.004, M.bezel, 1.6, -0.38, -0.62);
    kr.sph(0.004, M.ledGreenS, 1.62, -0.38, -0.615);
    kr.bar([1.42, -0.42, -0.8], [1.31, -0.66, -0.7], 0.022, M.black, 10);              // two-piece swing arm
    kr.bar([1.31, -0.66, -0.7], [1.18, -0.95, -0.6], 0.022, M.black, 10);
    kr.sph(0.036, M.steel, 1.31, -0.66, -0.7);
    kr.cyl(0.015, 0.015, 0.05, M.red, 1.36, -0.66, -0.7, 8, 0, 0, PI / 2);
    kr.cyl(0.05, 0.05, 0.03, M.plate, 1.18, -1.03, -0.6, 12);
    kr.cyl(0.04, 0.04, 0.02, M.plate, 1.42, -0.425, -0.8, 12);
    kr.tube([[1.38, -0.27, -0.96], [1.3, -0.3, -1.05], [1.15, -0.5, -1.1], [0.9, -0.62, -1.1]], 0.007, M.black, 20, 5);   // data cable
    kr.tube([[1.55, -0.38, -0.7], [1.65, -0.6, -0.75], [1.62, -0.95, -0.85]], 0.02, M.orange, 16, 6);                  // power cable
    kr.flush();
  }

  // =====================================================================================
  //  STATIC INTERIOR (body kit): dash details, seats, tunnel, floor, cable runs, extras
  // =====================================================================================
  const K = makeKit(body);
  K.rbox(0.9, 0.012, 0.28, 0.004, M.cloth, -0.1, -0.395, -1.18, 0.12);                         // green gaffer cloth strip
  K.box(0.9, 0.003, 0.012, M.cloth, -0.1, -0.388, -1.045, 0.12);
  for (let i = 0; i < 8; i++) K.box(0.4, 0.004, 0.008, M.black, 1.2, -0.397, -1.2 + i * 0.02);   // defrost vents
  K.rbox(0.44, 0.008, 0.2, 0.004, M.black, 1.2, -0.4, -1.14);
  K.cyl(0.055, 0.055, 0.01, M.black, 1.3, -0.4, -0.88, 16);                                    // speaker grille
  for (let i = -2; i <= 2; i++) K.box(0.1, 0.002, 0.004, M.fin, 1.3, -0.394, -0.88 + i * 0.016);
  K.tor(0.022, 0.012, M.black, -0.42, -0.38, -0.86, PI / 2, 0, 0, 14, 8);                      // tape roll + marker pen
  K.cyl(0.007, 0.007, 0.14, M.black, -0.3, -0.395, -0.82, 8, 0, 0, PI / 2 + 0.3);
  camera(K, -0.12, -0.36, -1.1, 0.15, 1.0);                                                    // dash cameras
  camera(K, 1.1, -0.35, -1.1, -0.2, 0.9);
  // switch/relay loom box + wire spaghetti left of the column (like the real cab)
  K.rbox(0.14, 0.07, 0.09, 0.01, M.black, -0.5, -0.5, -0.95, -0.4);
  for (let i = 0; i < 6; i++) {
    const y0 = -0.5 + (i - 3) * 0.008;
    K.tube([[-0.5, y0, -0.9], [-0.4 + i * 0.01, y0 - 0.12, -0.8 + i * 0.01], [-0.3 + i * 0.03, -0.62 - i * 0.015, -0.7]], 0.004, M.wires[i % 5], 14, 4);
  }
  K.tube([[0.1, -0.45, -1.0], [-0.1, -0.6, -0.95], [-0.35, -0.7, -0.9]], 0.01, M.black, 14, 5);
  // under-dash harness, orange cable and corrugated conduit
  K.tube([[0.82, -0.55, -1.12], [1.0, -0.8, -1.0], [1.15, -1.0, -0.8]], 0.018, M.orange, 20, 6);
  K.tube([[0.9, -0.6, -1.1], [1.2, -0.7, -0.95], [1.3, -1.0, -0.7]], 0.03, M.rib, 24, 8);
  K.tube([[0.22, -0.84, -1.18], [0.58, -0.78, -0.95]], 0.012, M.red, 10, 5);
  K.tube([[0.24, -0.86, -1.16], [0.62, -0.82, -0.92]], 0.01, M.yellow, 10, 5);
  K.tube([[-0.38, -0.82, -1.15], [0.18, -0.85, -1.12]], 0.014, M.black, 10, 5);

  // seats
  const racingSeat = (cx, driver) => {
    const cz = driver ? 0.38 : 0.35;
    K.rbox(0.5, 0.1, 0.55, 0.045, M.seat, cx, -0.66, cz);
    K.rbox(0.5, 0.74, 0.1, 0.05, M.seat, cx, -0.24, 0.68, -0.12);
    K.rbox(0.36, 0.18, 0.1, 0.05, M.seat, cx, 0.2, 0.72, -0.1);
    for (const s of [-1, 1]) {
      K.rbox(0.075, 0.16, 0.5, 0.03, M.seat, cx + s * 0.25, -0.58, cz - 0.02, -0.05);            // cushion bolsters
      K.rbox(0.09, 0.5, 0.16, 0.04, M.seat, cx + s * 0.27, -0.3, 0.62, -0.12, s * 0.35);          // back wings
      K.rbox(0.06, 0.18, 0.12, 0.03, M.seat, cx + s * 0.2, 0.2, 0.67, -0.1, s * 0.5);             // head wings
      K.box(0.03, 0.42, 0.22, M.alum, cx + s * 0.29, -0.44, 0.56, -0.12);                        // aluminium side frame
      K.box(0.04, 0.05, 0.7, M.alum, cx + s * 0.3, -1.0, 0.4);                                    // slider rails
      K.cyl(0.012, 0.012, 0.05, M.steel, cx + s * 0.29, -0.2, 0.58, 8, 0, 0, PI / 2);
    }
    if (driver) {                                                                                // 4-point harness
      for (const s of [-1, 1]) {
        K.strap([cx + s * 0.13, 0.12, 0.65], [cx + s * 0.04, -0.5, 0.44], 0.05, M.web);
        K.strap([cx + s * 0.28, -0.58, 0.66], [cx + s * 0.05, -0.56, 0.43], 0.05, M.webBlack);
      }
      K.rbox(0.07, 0.025, 0.06, 0.01, M.alum, cx, -0.55, 0.43);
      K.rbox(0.03, 0.012, 0.03, 0.005, M.red, cx, -0.535, 0.43);
    }
  };
  racingSeat(0, true);
  racingSeat(1.15, false);

  // centre tunnel, shifter, cupholder + bottle
  K.rbox(0.34, 0.24, 1.85, 0.02, M.dash, 0.42, -0.94, -0.2);
  K.rbox(0.3, 0.04, 1.65, 0.01, M.plate, 0.42, -0.8, -0.15);
  K.cyl(0.055, 0.1, 0.08, M.rubber, 0.42, -0.75, -0.55, 12);                                    // gear/transfer boot
  K.bar([0.42, -0.74, -0.55], [0.40, -0.48, -0.5], 0.012, M.steel);
  K.sph(0.026, M.black, 0.40, -0.46, -0.49);
  K.cyl(0.05, 0.045, 0.05, M.black, 0.42, -0.77, -0.2, 14);
  K.cyl(0.033, 0.033, 0.12, M.water, 0.42, -0.71, -0.2, 16);
  K.cyl(0.0368, 0.0368, 0.055, M.bottleLabel, 0.42, -0.715, -0.2, 16, 0, 0, 0, true);
  K.cyl(0.036, 0.036, 0.15, M.bottle, 0.42, -0.7, -0.2, 16);
  K.cyl(0.013, 0.036, 0.03, M.bottle, 0.42, -0.61, -0.2, 16);
  K.cyl(0.0135, 0.0135, 0.022, M.capBlue, 0.42, -0.585, -0.2, 10);

  // pedals-area extras
  K.rbox(0.16, 0.012, 0.22, 0.004, M.rubber, -0.32, -1.04, -0.55, -0.4);                       // dead pedal
  K.rbox(0.62, 0.01, 0.4, 0.004, M.rubber, 0.0, -1.045, -0.62);                                  // floor mat

  // floor clutter on the passenger side: furry mic windscreen, camera, cable tangle
  K.cyl(0.07, 0.07, 0.26, M.fur, 0.85, -0.97, -0.25, 14, 0, 0, PI / 2);
  for (const s of [-1, 1]) K.sph(0.07, M.fur, 0.85 + s * 0.13, -0.97, -0.25, 0.55, 1, 1);
  K.rbox(0.1, 0.03, 0.08, 0.008, M.black, 0.85, -1.03, -0.25);
  camera(K, 0.74, -0.98, -0.62, 0.6, 1.1, 0, false);
  K.tube([[0.9, -1.0, -0.2], [1.0, -1.04, -0.45], [0.8, -1.04, -0.7], [0.6, -1.04, -0.9]], 0.01, M.black, 20, 5);
  K.tube([[0.7, -1.04, -0.1], [0.55, -1.05, -0.4], [0.7, -1.05, -0.8]], 0.007, M.wires[1], 16, 4);

  // rear-wall equipment rack
  K.rbox(0.5, 0.26, 0.12, 0.01, M.fin, 0.9, -0.1, 0.8);
  for (let i = 0; i < 6; i++) K.sph(0.006, i % 3 ? M.ledGreenS : M.ledRedS, 0.7 + i * 0.07, -0.02, 0.737);
  for (let i = 0; i < 5; i++) K.box(0.44, 0.012, 0.01, M.steel, 0.9, -0.17 - i * 0.015, 0.74);
  K.tube([[0.7, -0.22, 0.78], [0.55, -0.5, 0.8], [0.5, -0.9, 0.7]], 0.014, M.rib, 14, 6);
  K.flush();

  // pedals (animated)
  const mkPedal = (x, w, h) => {
    const p = new THREE.Group(); p.position.set(x, -0.9, -0.62); body.add(p);
    const kp = makeKit(p);
    kp.bar([0, 0, 0], [0, 0.1, 0.1], 0.01, M.steel, 6);
    kp.flush();
    const pad = new THREE.Group(); pad.position.set(0, -0.02, -0.01); pad.rotation.x = -0.6; p.add(pad);
    const kq = makeKit(pad);
    kq.rbox(w, h, 0.02, 0.006, M.rubber, 0, 0, 0);
    for (let i = -2; i <= 2; i++) kq.box(w * 0.9, 0.006, 0.006, M.black, 0, i * h * 0.17, 0.012);
    kq.flush();
    return p;
  };
  const pedalBrake = mkPedal(-0.12, 0.13, 0.07);
  const pedalGas = mkPedal(0.12, 0.07, 0.15);

  // =====================================================================================
  //  ROOF DETAIL: overhead switch panel, hanging camera + coil cable (positioned by fit)
  // =====================================================================================
  const roofDetail = new THREE.Group(); body.add(roofDetail);
  const domeL = add(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 14), M.red, [-0.35, 0.51, -0.65]); domeL.name = 'domeL';
  const domeR = add(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 14), M.sw, [0.75, 0.51, -0.65]); domeR.name = 'domeR';
  {
    const kr = makeKit(roofDetail);
    kr.rbox(0.46, 0.03, 0.15, 0.01, M.black, 0.2, -0.065, -0.5);
    for (let i = 0; i < 8; i++) {
      const x = 0.03 + (i % 4) * 0.1, z = -0.54 + Math.floor(i / 4) * 0.07;
      kr.rbox(0.025, 0.014, 0.03, 0.004, i === 7 ? M.red : M.sw, x, -0.085, z, i % 2 ? 0.3 : -0.3);
      kr.sph(0.0035, i % 3 ? M.ledGreenS : M.ledRedS, x, -0.082, z + 0.026);
    }
    kr.bar([0.5, -0.03, -0.98], [0.5, -0.12, -0.96], 0.008, M.steel);                           // hanging camera on an arm
    kr.sph(0.014, M.steel, 0.5, -0.12, -0.96);
    camera(kr, 0.5, -0.17, -0.98, 0, 1.0, 0.3, false);
    const coil = [];
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * PI * 4;
      coil.push([0.52 + Math.cos(a) * 0.03, -0.1 - i * 0.004 + Math.sin(a) * 0.015, -0.93 + Math.sin(a) * 0.03]);
    }
    kr.tube(coil, 0.004, M.black, 40, 4);
    kr.tube([[0.52, -0.04, -0.93], [0.4, -0.02, -0.7], [0.2, -0.04, -0.5]], 0.005, M.black, 12, 4);
    kr.rbox(0.07, 0.03, 0.09, 0.01, M.black, -0.4, -0.05, -0.2);                                // grab handle mount + loop
    kr.tor(0.05, 0.007, M.black, 0.75, -0.1, 0.2, PI / 2, 0, 0, 14, 6);
    kr.flush();
  }

  // ---- pedals / light / state ----
  const lamp = new THREE.PointLight(0xffd9a0, 0, 3.2, 2); lamp.position.set(0.4, 0.4, -0.5); group.add(lamp);
  const smooth = { rpm: 0, speed: 0 };
  const aux = { oil: 0, temp: 0.15, volt: 0.5 };
  let mapTimer = 0, time = 0, odo = 12847.3, lcdText = '', telTimer = 0;
  const needleAngle = (f) => (120 - 240 * clamp(f, 0, 1)) * PI / 180;

  // =====================================================================================
  //  FIT: per-vehicle resizing (only runs when the cabin config actually changes)
  // =====================================================================================
  const clearGroup = (grp) => {
    while (grp.children.length) {
      const ch = grp.children[0]; grp.remove(ch);
      ch.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    }
  };
  const lp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  function rebuildSide(grp, x, s, roofY) {
    clearGroup(grp);
    const k = makeKit(grp);
    const ix = x + s * 0.02;
    const a0 = [x, -0.4, -1.28], a1 = [ix, roofY, -1.0];
    const b0 = [ix, -0.4, 0.62], b1 = [ix, roofY, 0.62];
    const r0 = [ix, roofY, -1.0], r1 = [ix, roofY, 0.9];
    k.bar(a0, a1, 0.045, M.cage, 10);                                                          // roll-cage tubes
    k.bar(lp(a0, a1, 0.25), lp(a0, a1, 0.62), 0.062, M.pad, 10);                              // foam pads
    k.bar(b0, b1, 0.045, M.cage, 10);
    k.bar(lp(b0, b1, 0.5), lp(b0, b1, 0.95), 0.06, M.pad, 10);
    k.bar(r0, r1, 0.04, M.cage, 10);
    k.bar(lp(r0, r1, 0.12), lp(r0, r1, 0.4), 0.056, M.pad, 10);
    k.bar([x + s * 0.03, -0.3, -1.12], [x + s * 0.03, -0.3, 0.62], 0.02, M.cage, 8);          // door intrusion bar
    for (const z of [-1.2, 0.62]) {                                                            // base plates + bolts
      k.rbox(0.14, 0.025, 0.14, 0.008, M.steel, x + s * 0.04, -0.395, z);
      for (const bx of [-0.05, 0.05]) for (const bz of [-0.05, 0.05]) k.cyl(0.01, 0.01, 0.012, M.alum, x + s * 0.04 + bx, -0.38, z + bz, 6);
    }
    if (s > 0) {
      // hanging chain on the A-pillar
      for (let i = 0; i < 18; i++) {
        const t = i / 17, y = lerp(0.35, -0.2, t), sag = Math.sin(t * PI) * 0.04;
        k.tor(0.012, 0.0035, M.steel, ix + 0.03 + sag, y, -1.1, 0, i % 2 ? PI / 2 : 0, 0, 10, 5);
      }
      k.rbox(0.03, 0.03, 0.03, 0.006, M.steel, ix + 0.03, 0.36, -1.1);
      // red hydraulic bracket cluster + black plate
      k.rbox(0.07, 0.12, 0.1, 0.01, M.red, x + 0.07, -0.2, -1.0);
      k.rbox(0.02, 0.17, 0.15, 0.005, M.black, x + 0.115, -0.2, -1.0);
      k.cyl(0.025, 0.025, 0.2, M.red, x + 0.07, -0.08, -0.95, 12, PI / 2, 0, 0);
      k.cyl(0.012, 0.012, 0.12, M.alum, x + 0.07, -0.08, -0.82, 8, PI / 2, 0, 0);
      k.sph(0.02, M.red, x + 0.07, -0.08, -1.05);
      // fire extinguisher beside the driver seat
      const ex = x + 0.12;
      k.cyl(0.045, 0.045, 0.3, M.extinguisher, ex, -0.52, 0.42, 16);
      k.cyl(0.02, 0.03, 0.04, M.chrome, ex, -0.35, 0.42, 10);
      k.rbox(0.03, 0.02, 0.03, 0.006, M.black, ex, -0.32, 0.42);
      k.tube([[ex, -0.33, 0.42], [ex + 0.07, -0.38, 0.35], [ex + 0.06, -0.55, 0.3]], 0.008, M.black, 12, 5);
      for (const y of [-0.45, -0.6]) k.cyl(0.049, 0.049, 0.016, M.black, ex, y, 0.42, 16);
    } else {
      k.tube([[x - 0.12, -0.15, -1.1], [x - 0.18, -0.5, -0.9], [x - 0.2, -0.9, -0.6]], 0.02, M.orange, 20, 6);
      k.tube([[x - 0.1, -0.1, -1.12], [x - 0.26, -0.55, -0.95], [x - 0.12, -0.95, -0.75]], 0.03, M.rib, 24, 8);
      k.rbox(0.07, 0.12, 0.1, 0.01, M.red, x - 0.07, -0.2, -1.0);
      k.rbox(0.02, 0.17, 0.15, 0.005, M.black, x - 0.115, -0.2, -1.0);
      k.cyl(0.02, 0.02, 0.16, M.alum, x - 0.07, -0.08, -0.9, 12, PI / 2, 0, 0);
      k.rbox(0.04, 0.09, 0.05, 0.01, M.black, x - 0.06, 0.05, -0.2);                           // CB mic holder
    }
    k.flush();
  }
  let fitKey = '';
  const keyOf = (c) => `${c.eye.join(',')}|${c.left}|${c.right}|${c.roof}`;
  function fit(c) {
    const l = c.left, r = c.right, cx = (l + r) / 2, w = r - l;
    for (const m of [dashBody, dashTop, dashLip, firewall, rearWall, rearTrim, floor]) { m.position.x = cx; m.scale.x = w; }
    const rearH = Math.max(1.2, c.roof + 1.12);
    rearWall.position.y = -1.10 + rearH * 0.5; rearWall.scale.y = rearH;
    roof.position.set(cx, c.roof, roof.position.z); roof.scale.x = w;
    domeL.position.y = c.roof - 0.03; domeR.position.y = c.roof - 0.03;
    roofDetail.position.set(cx - 0.4, c.roof, 0);
    wallL.position.x = l; wallR.position.x = r;
    sillL.position.x = l; sillR.position.x = r;
    armL.position.x = l + 0.03; armR.position.x = r - 0.03;
    handleL.position.x = l + 0.045; handleR.position.x = r - 0.045;
    const wsH = Math.hypot(c.roof + 0.40, 0.28);                       // sloped windshield between dash lip and header
    windshield.position.set(cx, (c.roof - 0.40) * 0.5, -1.14);
    windshield.rotation.x = Math.atan2(0.28, c.roof + 0.40);
    windshield.scale.set(w, wsH, 1);
    const sideH = Math.max(0.2, c.roof + 0.40);
    winL.position.set(l, -0.40 + sideH * 0.5, -0.15); winL.scale.y = sideH;
    winR.position.set(r, -0.40 + sideH * 0.5, -0.15); winR.scale.y = sideH;
    mirror.position.x = Math.min(0.2, cx * 0.3 + 0.25);
    mirror.position.y = Math.min(0, c.roof - 0.55);                    // keep the stem under a low header
    laptopRig.position.x = Math.min(0, r - 0.28 - 1.42);               // never poke through a narrow cab
    rebuildSide(pillarL, l, 1, c.roof);
    rebuildSide(pillarR, r, -1, c.roof);
    fitKey = keyOf(c);
  }
  function show(on, c) {
    body.visible = on;
    if (on && c) {
      group.position.set(...c.eye);
      if (keyOf(c) !== fitKey) fit(c);                                 // called every frame by the game: only refit on change
    }
    if (!on) lamp.intensity = 0;
  }

  // =====================================================================================
  //  UPDATE
  // =====================================================================================
  // s: { steer, speedFrac, throttle, brake, engine, lights, fuel, health, night, wiper, wiperAngle, crackActive, deploy, deployAvailable }
  function update(dt, s) {
    if (!body.visible) return;
    time += dt;
    const eng = s.engine ? 1 : 0;
    wheelPivot.rotation.z = lerp(wheelPivot.rotation.z, s.steer * 3.4, 1 - Math.exp(-14 * dt));
    smooth.speed = lerp(smooth.speed, s.speedFrac, 1 - Math.exp(-8 * dt));
    const rpmT = s.engine ? 0.18 + smooth.speed * 0.55 + s.throttle * 0.18 : 0;
    smooth.rpm = lerp(smooth.rpm, rpmT, 1 - Math.exp(-6 * dt));
    needleSpeed.rotation.z = needleAngle(smooth.speed);
    needleRpm.rotation.z = needleAngle(smooth.rpm) + (eng ? Math.sin(time * 27) * 0.012 : 0);
    needleFuel.rotation.z = needleAngle(s.fuel);
    needleHull.rotation.z = needleAngle(s.health);

    // aftermarket gauges
    aux.oil = lerp(aux.oil, eng ? 0.38 + smooth.rpm * 0.4 : 0, 1 - Math.exp(-3 * dt));
    aux.temp = lerp(aux.temp, eng ? 0.5 + smooth.speed * 0.12 : 0.15, 1 - Math.exp(-0.15 * dt));
    aux.volt = lerp(aux.volt, eng ? 0.66 : 0.5, 1 - Math.exp(-2 * dt));
    auxNeedles[0].rotation.z = needleAngle(aux.oil + (eng ? Math.sin(time * 13) * 0.01 : 0));
    auxNeedles[1].rotation.z = needleAngle(aux.temp);
    auxNeedles[2].rotation.z = needleAngle(aux.volt + (eng ? Math.sin(time * 5) * 0.008 : 0));

    // cluster backlight + warning lamps
    const back = eng ? 0.14 + 0.5 * s.night : 0.04 + 0.1 * s.night;
    for (const m of dialMats) m.emissiveIntensity = back;
    lampMats.oil.emissiveIntensity = eng ? 0 : 2;
    lampMats.batt.emissiveIntensity = eng ? 0 : 2;
    lampMats.check.emissiveIntensity = s.health < 0.35 ? 2 : 0;
    lampMats.brake.emissiveIntensity = s.brake > 0.5 ? 2 : 0;
    lampMats.fuel.emissiveIntensity = s.fuel < 0.15 ? 2 : 0;

    pedalGas.rotation.x = lerp(pedalGas.rotation.x, -s.throttle * 0.3, 1 - Math.exp(-18 * dt));
    pedalBrake.rotation.x = lerp(pedalBrake.rotation.x, -s.brake * 0.3, 1 - Math.exp(-18 * dt));

    // hydraulic levers work while the rig deploys / retracts
    leverPivots.forEach(({ p, rest }, i) => {
      let target = rest;
      if (s.deployAvailable) {
        if (s.deploy === 'deployed') target = -0.42;
        else if (s.deploy === 'deploying') target = -0.2 + Math.sin(time * 6 + i) * 0.12;
        else if (s.deploy === 'retracting') target = 0.25 + Math.sin(time * 6 + i) * 0.1;
      }
      p.rotation.x = lerp(p.rotation.x, target, 1 - Math.exp(-10 * dt));
    });

    toggles.forEach((t) => {
      let on = false, led = M.ledOff;
      switch (t.action) {
        case 'engine': on = s.engine; led = on ? M.ledOn : M.ledRed; break;
        case 'lights': on = s.lights; led = on ? M.ledOn : M.ledOff; break;
        case 'deploy':
          if (!s.deployAvailable) break;
          if (s.deploy === 'deployed') { on = true; led = M.ledOn; }
          else if (s.deploy === 'deploying' || s.deploy === 'retracting') { on = true; led = M.ledAmber; }
          else led = M.ledRed;
          break;
        case 'wiper':
          on = s.wiper !== 'off';
          led = s.wiper === 'auto' ? M.ledOn : s.wiper === 'single' ? M.ledAmber : M.ledRed;
          break;
        case 'pov': on = true; led = M.ledOn; break;
      }
      t.pivot.rotation.x = on ? -0.45 : 0.45;
      t.led.material = led;
    });
    wiperStalk.rotation.z = s.wiper === 'auto' ? 0.22 : s.wiper === 'single' ? 0.11 : 0;
    wsWiperPivot.rotation.z = -(s.wiperAngle || 0) * PI / 180;
    if (wsDropsTex) wsDropsTex.needsUpdate = true;
    if (wsDustMesh && wsDustTex) {
      const dustOn = isDustActive ? isDustActive() : false;
      wsDustMesh.visible = dustOn;
      if (dustOn) wsDustTex.needsUpdate = true;
    }
    const fogOp = getDustFogOpacity ? getDustFogOpacity() : 0;
    wsFogMesh.visible = fogOp > 0.005;
    wsFogMat.opacity = fogOp;
    if (wsCrackMesh && wsCrackTex) {
      const crackOn = !!s.crackActive;
      wsCrackMesh.visible = crackOn;
      if (crackOn) wsCrackTex.needsUpdate = true;
    }
    lamp.intensity = 0.25 + 0.9 * s.night;

    // live screens (throttled)
    odo += smooth.speed * dt * 0.12;
    mapTimer += dt; telTimer += dt;
    if (mapTex && mapTimer > 0.15) { mapTimer = 0; mapTex.needsUpdate = true; }
    if (telTimer > 0.12) {
      telTimer = 0;
      drawTelemetry(time, smooth.speed, smooth.rpm, !!eng);
      const txt = eng ? odo.toFixed(1).padStart(8, '0') : '--------';
      if (txt !== lcdText) { lcdText = txt; drawLcd(txt); }
    }
  }

  const _mPos = new THREE.Vector3(), _mLook = new THREE.Vector3(), _mUp = new THREE.Vector3(0, 1, 0);
  let mirrorFrame = 0;
  let mirrorBlank = false;
  function renderMirror(renderer, scene, vehicleGroup, every = 1) {
    if (!body.visible) return;
    if (every === 0) {                         // mirror switched off: show a dark glass once, then do nothing
      if (!mirrorBlank) {
        mirrorBlank = true;
        const prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha(), prevTarget = renderer.getRenderTarget();
        renderer.setClearColor(0x15191c, 1); renderer.setRenderTarget(mirrorRT); renderer.clear();
        renderer.setRenderTarget(prevTarget); renderer.setClearColor(prevColor, prevAlpha);
      }
      return;
    }
    mirrorBlank = false;
    mirrorFrame++;
    const n = isMobile ? Math.max(3, every) : every;
    if (n > 1 && mirrorFrame % n !== 0) return;
    group.updateMatrixWorld(true);
    mirrorGlass.getWorldPosition(_mPos);
    _mLook.set(mirror.position.x, 0.25, 10).applyMatrix4(group.matrixWorld);
    _mUp.set(0, 1, 0).transformDirection(group.matrixWorld);
    mirrorCam.position.copy(_mPos);
    mirrorCam.up.copy(_mUp);
    mirrorCam.lookAt(_mLook);
    mirrorCam.updateMatrixWorld(true);
    const prevTarget = renderer.getRenderTarget();
    body.visible = false;
    renderer.setRenderTarget(mirrorRT);
    renderer.render(scene, mirrorCam);
    renderer.setRenderTarget(prevTarget);
    body.visible = true;
  }

  const pick = (raycaster) => {
    if (!body.visible) return null;
    const h = raycaster.intersectObjects(clickables, false)[0];
    return h ? h.object.userData.action : null;
  };
  return { group, show, update, fit, pick, renderMirror };
}