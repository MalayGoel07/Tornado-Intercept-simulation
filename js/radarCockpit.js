import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// =====================================================================================
//  RADAR COMMAND CAB (DOW-style)  -  detailed, with LIVE radar data on every screen
//  Usage: createRadarCockpit({ ..., radar: () => radarMap })   // radarMap = createRadarMap(...)
//  API unchanged: { group, show, update, fit, pick, renderMirror }
// =====================================================================================

const PI = Math.PI, TAU = PI * 2;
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

// printed gauge face: 240 degree sweep, white face like the real cluster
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
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 124, 0, TAU); g.stroke();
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
//  geometry kit: everything added is merged per material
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
  k.strap = (a, b, w, m, t = 0.005) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_fw, d.normalize());
    put(new THREE.BoxGeometry(w, t, len), m, new THREE.Matrix4().compose(
      new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, _one));
  };
  k.tube = (pts, r, m, segs = 24, radial = 6) =>
    put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2]))), segs, r, radial, false), m, new THREE.Matrix4());
  // coiled (telephone-style) cord from a to b
  k.coil = (a, b, rad, turns, tr, m, sag = 0) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
    if (len < 1e-4) return;
    const dir = B.clone().sub(A).normalize();
    const ref = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(dir, ref).normalize(), v = new THREE.Vector3().crossVectors(dir, u);
    const n = Math.max(24, Math.round(turns * 10)), pts = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n, ang = f * turns * TAU;
      const p = A.clone().addScaledVector(dir, f * len).addScaledVector(u, Math.cos(ang) * rad).addScaledVector(v, Math.sin(ang) * rad);
      p.y -= Math.sin(f * PI) * sag; pts.push([p.x, p.y, p.z]);
    }
    k.tube(pts, tr, m, n * 2, 4);
  };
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

// =====================================================================================
//  LIVE-DATA SCREEN HELPERS (all draw in a logical coordinate system, canvases scale it)
// =====================================================================================
const CLOUD_BANDS = [['CLEAR', 0], ['LIGHT', 0.12], ['MODERATE', 0.32], ['DENSE', 0.52], ['SEVERE', 0.76]];
const CLOUD_MIDS = [0.05, 0.22, 0.42, 0.64, 0.88];
const WIND_BANDS = [['LOW', 0], ['MODERATE', 20], ['STRONG', 45], ['SEVERE', 75], ['TORNADO', 110]];
const WIND_MIDS = [10, 32, 60, 92, 140];
const bandName = (bands, v) => { let n = bands[0][0]; for (const [name, lo] of bands) if (v >= lo) n = name; return n; };
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const bearingDeg = (dx, dz) => { let d = Math.atan2(dx, dz) * 180 / PI; if (d < 0) d += 360; return d; };
const compass = (dx, dz) => DIRS[Math.round(bearingDeg(dx, dz) / 45) % 8];
const rgbStr = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mono = (px, b = true) => `${b ? 'bold ' : ''}${px}px Consolas, Menlo, "Courier New", monospace`;
const GREEN = '#4dff88', AMBER = '#ffb52e', RED = '#ff4d4d', CYAN = '#7fe3ff', GREY = '#9aa7ad';

function T(g, s, x, y, col, px = 11, al = 'left', b = true) {
  g.font = mono(px, b); g.textAlign = al; g.textBaseline = 'alphabetic'; g.fillStyle = col; g.fillText(s, x, y);
}
function winBar(g, w, title, right) {
  const gr = g.createLinearGradient(0, 0, 0, 20); gr.addColorStop(0, '#34689f'); gr.addColorStop(1, '#173759');
  g.fillStyle = gr; g.fillRect(0, 0, w, 20);
  T(g, title, 8, 14, '#eaf3ff', 11);
  if (right) T(g, right, w - 56, 14, '#9fe3ff', 10, 'right');
  g.fillStyle = '#4a5560'; g.fillRect(w - 48, 3, 13, 13); g.fillRect(w - 32, 3, 13, 13);
  g.fillStyle = '#c0392b'; g.fillRect(w - 16, 3, 13, 13);
  g.fillStyle = '#fff'; g.fillRect(w - 44, 12, 6, 2);
}
function footer(g, w, h, left, right) {
  g.fillStyle = '#0f171d'; g.fillRect(0, h - 17, w, 17);
  g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, h - 17, w, 1);
  T(g, left, 8, h - 5, '#9fd4e8', 10); if (right) T(g, right, w - 8, h - 5, AMBER, 10, 'right');
}
function jam(g, w, h) {
  g.fillStyle = 'rgba(30,0,0,0.62)'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 3) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,60,60,0.16)' : 'rgba(255,255,255,0.06)'; g.fillRect(0, y, w, 1); }
  T(g, 'SIGNAL LOST', w / 2, h / 2 - 2, '#ff3b3b', 24, 'center'); T(g, 'RADAR OVERLOADED', w / 2, h / 2 + 22, '#ffb3b3', 13, 'center');
}
function noLink(g, w, h, title, t) {
  g.fillStyle = '#080d11'; g.fillRect(0, 0, w, h); winBar(g, w, title, 'OFFLINE');
  for (let y = 24; y < h - 20; y += 4) { g.fillStyle = `rgba(120,180,200,${0.03 + 0.04 * Math.abs(Math.sin(y * 0.3 + t * 4))})`; g.fillRect(0, y, w, 2); }
  T(g, 'NO DATA LINK', w / 2, h / 2, '#ffb52e', 18, 'center');
  T(g, 'radar feed not connected', w / 2, h / 2 + 20, GREY, 11, 'center', false);
}
function arrowHead(g, x, y, dx, dy, len, wid, col) {
  g.fillStyle = col; g.beginPath(); g.moveTo(x, y);
  g.lineTo(x - dx * len - dy * wid, y - dy * len + dx * wid); g.lineTo(x - dx * len + dy * wid, y - dy * len - dx * wid); g.closePath(); g.fill();
}
function row(g, x, y, k, v, col = AMBER, wdt = 184) {
  T(g, k, x, y, GREY, 11, 'left', false); T(g, v, x + wdt, y, col, 12, 'right');
  g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(x, y + 4, wdt, 1);
}

// Heading-up PPI. Uses exactly the same transform as radarMap's minimap weather layer.
function drawPPI(g, sn, img, cx, cy, rad, range, alpha, extra) {
  const v = sn.vehicle, wb = sn.worldBounds, M = sn.imageSize;
  const ww = wb.maxX - wb.minX, wd = wb.maxZ - wb.minZ;
  const s = rad / range, cs = Math.cos(v.heading), sn_ = Math.sin(v.heading);
  const proj = (x, z) => { const dx = x - v.x, dz = z - v.z; return [cx - (dx * cs - dz * sn_) * s, cy - (dx * sn_ + dz * cs) * s]; };
  const P = { proj, s, cs, sn: sn_, cx, cy, rad };
  g.save(); g.beginPath(); g.arc(cx, cy, rad, 0, TAU); g.clip();
  g.fillStyle = '#03100f'; g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  if (img) {
    const u0 = (v.x - wb.minX) * M / ww, v0 = (wb.maxZ - v.z) * M / wd, wx = ww / M, wz = wd / M;
    const a = -s * wx * cs, b = -s * wx * sn_, c = -s * wz * sn_, d = s * wz * cs;
    g.save(); g.transform(a, b, c, d, cx - a * u0 - c * v0, cy - b * u0 - d * v0);
    g.imageSmoothingEnabled = true; g.globalAlpha = alpha; g.drawImage(img, 0, 0); g.restore();
  }
  g.lineWidth = 1; g.strokeStyle = 'rgba(120,210,230,0.28)';
  for (let i = 1; i <= 3; i++) { g.beginPath(); g.arc(cx, cy, rad * i / 3, 0, TAU); g.stroke(); T(g, String(Math.round(range * i / 3)), cx + 3, cy - rad * i / 3 - 2, 'rgba(160,230,245,0.7)', 8, 'left', false); }
  g.beginPath(); g.moveTo(cx - rad, cy); g.lineTo(cx + rad, cy); g.moveTo(cx, cy - rad); g.lineTo(cx, cy + rad); g.stroke();
  // sweep (same world angle as the full radar)
  const a0 = (sn.time / (sn.sweepPeriod || 3.2)) * TAU;
  const e = (ang) => proj(v.x + Math.cos(ang) * range, v.z + Math.sin(ang) * range);
  for (let i = 0; i < 16; i++) {
    const p1 = e(a0 - i * 0.05), p2 = e(a0 - (i + 1) * 0.05);
    g.fillStyle = `rgba(80,255,170,${0.2 * Math.pow(1 - i / 16, 2)})`;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.closePath(); g.fill();
  }
  const pe = e(a0); g.strokeStyle = 'rgba(120,255,190,0.8)'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(pe[0], pe[1]); g.stroke();
  if (extra) extra(g, P);
  // other stations
  for (let i = 1; i < sn.stations.length; i++) {
    const st = sn.stations[i], p = proj(st.x, st.z);
    if (Math.hypot(p[0] - cx, p[1] - cy) > rad) continue;
    g.fillStyle = st.kind === 'probe' ? '#63d8ff' : '#ffbf5b';
    g.beginPath(); g.arc(p[0], p[1], 3, 0, TAU); g.fill();
  }
  // contacts
  for (const ct of sn.contacts) {
    const p = proj(ct.x, ct.z), dd = Math.hypot(p[0] - cx, p[1] - cy);
    if (dd <= rad - 3) {
      const dr = Math.max(5, ct.dangerR * s);
      g.lineWidth = ct.identified ? 1.6 : 1.2; g.strokeStyle = ct.identified ? ct.color : 'rgba(230,240,245,0.8)';
      g.setLineDash(ct.identified ? [] : [3, 3]); g.beginPath(); g.arc(p[0], p[1], dr, 0, TAU); g.stroke(); g.setLineDash([]);
      if (ct.identified) { g.fillStyle = ct.color; g.beginPath(); g.arc(p[0], p[1], 3.5, 0, TAU); g.fill(); }
      else { g.beginPath(); g.moveTo(p[0], p[1] - 5); g.lineTo(p[0] + 5, p[1]); g.lineTo(p[0], p[1] + 5); g.lineTo(p[0] - 5, p[1]); g.closePath(); g.stroke(); }
      if (ct.dirX || ct.dirZ) {
        const lr = ct.dirX * cs - ct.dirZ * sn_, lf = ct.dirX * sn_ + ct.dirZ * cs;
        arrowHead(g, p[0] - lr * dr, p[1] - lf * dr, -lr, -lf, 7, 4, '#fff');
      }
      T(g, ct.name, p[0], p[1] - dr - 3, ct.color, 9, 'center');
    } else {
      const ang = Math.atan2(p[1] - cy, p[0] - cx), nx = Math.cos(ang), ny = Math.sin(ang);
      arrowHead(g, cx + nx * (rad - 2), cy + ny * (rad - 2), nx, ny, 8, 4, ct.color);
      T(g, `${ct.name} ${Math.round(ct.dist)}`, cx + nx * (rad - 28), cy + ny * (rad - 28), ct.color, 8, 'center');
    }
  }
  // own vehicle
  g.fillStyle = GREEN; g.strokeStyle = '#03210f'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(cx, cy - 7); g.lineTo(cx + 5, cy + 6); g.lineTo(cx, cy + 3); g.lineTo(cx - 5, cy + 6); g.closePath(); g.fill(); g.stroke();
  g.restore();
  g.strokeStyle = '#51636c'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, rad + 1, 0, TAU); g.stroke();
  T(g, 'N', cx + sn_ * (rad + 9), cy - cs * (rad + 9) + 4, CYAN, 11, 'center');
  return P;
}

function drawWide(g, sn, x0, y0, w, h) {
  const wb = sn.worldBounds, ww = wb.maxX - wb.minX, wd = wb.maxZ - wb.minZ;
  const k = Math.min(w / ww, h / wd), mw = ww * k, mh = wd * k, ox = x0 + (w - mw) / 2, oy = y0 + (h - mh) / 2;
  const X = (x) => ox + (x - wb.minX) * k, Y = (z) => oy + (z - wb.minZ) * k;
  g.fillStyle = '#071410'; g.fillRect(ox, oy, mw, mh);
  g.strokeStyle = 'rgba(120,200,220,0.1)'; g.lineWidth = 1; g.beginPath();
  for (let x = Math.ceil(wb.minX / 100) * 100; x <= wb.maxX; x += 100) { g.moveTo(X(x), oy); g.lineTo(X(x), oy + mh); }
  for (let z = Math.ceil(wb.minZ / 100) * 100; z <= wb.maxZ; z += 100) { g.moveTo(ox, Y(z)); g.lineTo(ox + mw, Y(z)); }
  g.stroke();
  g.save(); g.translate(ox, oy + mh); g.scale(1, -1); g.imageSmoothingEnabled = true; g.globalAlpha = 0.95;
  g.drawImage(sn.cloudCanvas, 0, 0, mw, mh); g.restore();
  for (const st of sn.stations) {
    g.strokeStyle = st.kind === 'vehicle' ? 'rgba(90,255,190,0.55)' : st.kind === 'probe' ? 'rgba(99,216,255,0.45)' : 'rgba(255,191,91,0.5)';
    g.setLineDash([4, 4]); g.beginPath(); g.arc(X(st.x), Y(st.z), st.range * k, 0, TAU); g.stroke(); g.setLineDash([]);
  }
  for (const ct of sn.contacts) {
    const x = X(ct.x), y = Y(ct.z), dr = Math.max(4, ct.dangerR * k);
    g.strokeStyle = ct.identified ? ct.color : '#e6f0f5'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(x, y, dr, 0, TAU); g.stroke();
    g.fillStyle = ct.color; g.beginPath(); g.arc(x, y, 3, 0, TAU); g.fill();
    T(g, ct.name, x, y - dr - 3, ct.color, 9, 'center');
  }
  const vx = X(sn.vehicle.x), vy = Y(sn.vehicle.z);
  g.strokeStyle = 'rgba(77,255,136,0.6)'; g.lineWidth = 1.5; g.beginPath(); g.arc(vx, vy, 7 + 2 * Math.sin(sn.time * 4), 0, TAU); g.stroke();
  g.save(); g.translate(vx, vy); g.rotate(Math.atan2(Math.sin(sn.vehicle.heading), -Math.cos(sn.vehicle.heading)));
  g.fillStyle = GREEN; g.beginPath(); g.moveTo(0, -6); g.lineTo(4, 5); g.lineTo(0, 2); g.lineTo(-4, 5); g.closePath(); g.fill(); g.restore();
  g.strokeStyle = '#51636c'; g.lineWidth = 2; g.strokeRect(ox, oy, mw, mh);
}

// ---------- the individual screens: (g, D, w, h)  D = { snap, R, wx, s, time, speed, rpm, minimap }
function drawRefl(g, D, w, h) {
  const sn = D.snap;
  if (!sn) return noLink(g, w, h, 'DRX-1  REFLECTIVITY', D.time);
  g.fillStyle = '#0a1016'; g.fillRect(0, 0, w, h);
  winBar(g, w, 'DRX-1  REFLECTIVITY · CLOUD DENSITY', sn.stationName);
  const st = sn.stations[0], range = Math.max(60, st ? st.range : 300);
  drawPPI(g, sn, sn.cloudCanvas, 124, 148, 106, range, 0.92, null);
  const x0 = 252;
  T(g, 'LOCAL RETURN', x0, 40, CYAN, 11);
  const lv = D.wx.valid ? D.wx.cloud : 0;
  g.fillStyle = '#05090c'; g.fillRect(x0, 46, 184, 14);
  g.fillStyle = lv < 0.05 ? '#0a141c' : rgbStr(sn.cloudColor(lv)); g.fillRect(x0 + 1, 47, Math.max(1, 182 * Math.min(1, lv)), 12);
  T(g, `${bandName(CLOUD_BANDS, lv)}  ${(lv * 100) | 0}%`, x0, 78, lv > 0.52 ? RED : lv > 0.32 ? AMBER : GREEN, 15);
  T(g, 'COLOR KEY', x0, 98, CYAN, 11);
  CLOUD_BANDS.forEach(([name], i) => {
    const y = 104 + i * 15;
    g.fillStyle = i === 0 ? '#0a141c' : rgbStr(sn.cloudColor(CLOUD_MIDS[i])); g.fillRect(x0, y, 26, 11);
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.strokeRect(x0 + 0.5, y + 0.5, 25, 10);
    T(g, name, x0 + 34, y + 9, '#d6e4ea', 10, 'left', false);
  });
  let peak = 0; for (const c of sn.cells) peak = Math.max(peak, c.level);
  row(g, x0, 200, 'STORM CELLS', String(sn.cells.length), AMBER);
  row(g, x0, 216, 'PEAK', sn.cells.length ? bandName(CLOUD_BANDS, peak) : '--', AMBER);
  row(g, x0, 232, 'CONTACTS', String(sn.contacts.length), sn.contacts.length ? RED : GREEN);
  row(g, x0, 248, 'RANGE', `${Math.round(range)} m`, GREEN);
  row(g, x0, 264, 'SWEEP', `${(sn.sweepPeriod || 3.2).toFixed(1)} s`, GREEN);
  footer(g, w, h, 'HEADING-UP  PPI', D.s && D.s.engine ? 'ANT: SCAN' : 'ANT: STBY');
  if (sn.overloaded) jam(g, w, h);
}

function drawDopp(g, D, w, h) {
  const sn = D.snap;
  if (!sn) return noLink(g, w, h, 'DRX-1  DOPPLER', D.time);
  g.fillStyle = '#0a1016'; g.fillRect(0, 0, w, h);
  winBar(g, w, 'DRX-1  DOPPLER · WIND VELOCITY', sn.stationName);
  const st = sn.stations[0], range = Math.max(60, st ? st.range : 300);
  const wimg = D.R.getWindCanvas ? D.R.getWindCanvas() : null;
  drawPPI(g, sn, wimg, 124, 148, 106, range, 0.95, (gg, P) => {
    if (!D.R.sampleWeather) return;
    for (let gy = -3; gy <= 3; gy++) for (let gx = -3; gx <= 3; gx++) {
      const ox = gx * P.rad / 3.4, oy = gy * P.rad / 3.4;
      if (ox * ox + oy * oy > P.rad * P.rad * 0.9) continue;
      const lr = -ox / P.s, lf = -oy / P.s;
      const smp = D.R.sampleWeather(sn.vehicle.x + P.cs * lr + P.sn * lf, sn.vehicle.z - P.sn * lr + P.cs * lf);
      if (!smp || smp.wind < 14) continue;
      const wl = smp.u * P.cs - smp.v * P.sn, wf = smp.u * P.sn + smp.v * P.cs, m = Math.hypot(wl, wf) || 1;
      const dx = -wl / m, dy = -wf / m, len = Math.min(16, Math.max(5, smp.wind * 0.2));
      const x = P.cx + ox, y = P.cy + oy, col = rgbStr(sn.windColor(smp.wind), 1);
      gg.strokeStyle = col; gg.lineWidth = 1.3; gg.beginPath(); gg.moveTo(x - dx * len * 0.5, y - dy * len * 0.5); gg.lineTo(x + dx * len * 0.5, y + dy * len * 0.5); gg.stroke();
      arrowHead(gg, x + dx * len * 0.5, y + dy * len * 0.5, dx, dy, 4, 2.5, col);
    }
    // inbound/outbound couplet marks at identified tornadoes
    for (const ct of sn.contacts) {
      if (!ct.identified) continue;
      const p = P.proj(ct.x, ct.z);
      gg.fillStyle = '#ff3b3b'; gg.beginPath(); gg.arc(p[0], p[1], 6, 0, PI); gg.fill();
      gg.fillStyle = '#3bff6a'; gg.beginPath(); gg.arc(p[0], p[1], 6, PI, TAU); gg.fill();
    }
  });
  const x0 = 252, wm = D.wx.valid ? D.wx.wind : 0;
  T(g, 'LOCAL WIND', x0, 40, CYAN, 11);
  T(g, `${Math.round(wm)} mph`, x0, 66, wm > 75 ? RED : wm > 45 ? AMBER : GREEN, 22);
  const from = D.wx.valid && wm > 1 ? DIRS[(Math.round(bearingDeg(D.wx.u, D.wx.v) / 45) + 4) % 8] : '--';
  T(g, `${bandName(WIND_BANDS, wm)} · FROM ${from}`, x0, 84, '#d6e4ea', 11);
  T(g, 'COLOR KEY (mph)', x0, 104, CYAN, 11);
  WIND_BANDS.forEach(([name, lo], i) => {
    const y = 110 + i * 15;
    g.fillStyle = rgbStr(sn.windColor(WIND_MIDS[i])); g.fillRect(x0, y, 26, 11);
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.strokeRect(x0 + 0.5, y + 0.5, 25, 10);
    T(g, `${name} ${lo}+`, x0 + 34, y + 9, '#d6e4ea', 10, 'left', false);
  });
  let vmax = 0; for (const ct of sn.contacts) if (ct.identified && ct.tw) vmax = Math.max(vmax, ct.tw.vmax);
  row(g, x0, 216, 'MAX VEL (TOR)', vmax ? `${Math.round(vmax)} mph` : '--', vmax > 110 ? RED : GREEN);
  row(g, x0, 232, 'IDENTIFIED', String(sn.contacts.filter(c => c.identified).length), AMBER);
  row(g, x0, 248, 'ROTATION ONLY', String(sn.contacts.filter(c => !c.identified).length), AMBER);
  row(g, x0, 264, 'RANGE', `${Math.round(range)} m`, GREEN);
  footer(g, w, h, 'VELOCITY · ARROWS = SAMPLED FLOW', 'DOPPLER OK');
  if (sn.overloaded) jam(g, w, h);
}

function drawWideScr(g, D, w, h) {
  const sn = D.snap;
  if (!sn) return noLink(g, w, h, 'WIDE AREA', D.time);
  g.fillStyle = '#0a1016'; g.fillRect(0, 0, w, h);
  winBar(g, w, 'WIDE-AREA LAB RADAR · N-UP', sn.stationName);
  drawWide(g, sn, 6, 24, w - 12, h - 44);
  footer(g, w, h, `CELLS ${sn.cells.length}  CONTACTS ${sn.contacts.length}  STATIONS ${sn.stations.length}`, 'LAB FEED');
  if (sn.overloaded) jam(g, w, h);
}

function statusOf(sn) {
  let cls = 'ok', txt = 'NO ACTIVE STORMS', nearest = null;
  for (const ct of sn.contacts) if (!nearest || ct.dist < nearest.dist) nearest = ct;
  if (sn.cells.length) { cls = 'watch'; txt = 'STORM ACTIVITY'; }
  if (sn.contacts.length) { cls = 'warn'; txt = 'TORNADO DETECTED'; }
  if (nearest && nearest.identified && nearest.dist < nearest.dangerR + 120) { cls = 'danger'; txt = 'DANGER - TORNADO CLOSE'; }
  if (sn.overloaded) { cls = 'danger'; txt = 'RADAR OVERLOADED'; }
  return { cls, txt, nearest };
}

function drawStorm(g, D, w, h) {
  const sn = D.snap;
  if (!sn) return noLink(g, w, h, 'STORM TRACK', D.time);
  g.fillStyle = '#0a1016'; g.fillRect(0, 0, w, h);
  winBar(g, w, 'STORM TRACK · CONTACT LIST', sn.stationName);
  const st = statusOf(sn);
  const col = { ok: GREEN, watch: '#ffd24d', warn: '#ff9d3d', danger: '#ff4d4d' }[st.cls];
  const blink = st.cls === 'danger' && Math.floor(D.time * 2) % 2 === 0;
  g.fillStyle = blink ? 'rgba(255,60,60,0.5)' : 'rgba(255,255,255,0.06)'; g.fillRect(8, 26, w - 16, 24);
  g.strokeStyle = col; g.lineWidth = 1; g.strokeRect(8.5, 26.5, w - 17, 23);
  T(g, st.txt, w / 2, 43, col, 15, 'center');
  const cols = [10, 62, 120, 168, 218, 330], hd = ['CALL', 'RNG m', 'BRG', 'SIG %', 'STATUS', 'DANGER m'];
  g.fillStyle = '#16232d'; g.fillRect(8, 56, w - 16, 16);
  hd.forEach((t, i) => T(g, t, cols[i], 68, CYAN, 10));
  const list = sn.contacts.slice().sort((a, b) => a.dist - b.dist).slice(0, 8);
  if (!list.length) T(g, '- NO CONTACTS -', w / 2, 120, GREY, 13, 'center');
  list.forEach((ct, i) => {
    const y = 88 + i * 18;
    if (i % 2) { g.fillStyle = 'rgba(255,255,255,0.045)'; g.fillRect(8, y - 12, w - 16, 18); }
    g.fillStyle = ct.color; g.fillRect(cols[0] - 2, y - 9, 3, 12);
    T(g, ct.name, cols[0] + 6, y, ct.color, 12);
    T(g, String(Math.round(ct.dist)), cols[1], y, '#e8e5d8', 12);
    T(g, `${String(Math.round(bearingDeg(ct.trueX - sn.vehicle.x, ct.trueZ - sn.vehicle.z))).padStart(3, '0')} ${compass(ct.trueX - sn.vehicle.x, ct.trueZ - sn.vehicle.z)}`, cols[2], y, '#e8e5d8', 12);
    T(g, String(Math.round(ct.signal * 100)), cols[3], y, ct.signal > 0.4 ? GREEN : AMBER, 12);
    T(g, ct.identified ? 'IDENT' : 'ROT ONLY', cols[4], y, ct.identified ? GREEN : AMBER, 12);
    T(g, String(Math.round(ct.dangerR)), cols[5], y, '#e8e5d8', 12);
  });
  // EF counts
  const counts = { EF1: 0, EF2: 0, EF3: 0, EF4: 0, EF5: 0, 'EF?': 0 };
  for (const ct of sn.contacts) counts[counts[ct.name] !== undefined ? ct.name : 'EF?']++;
  const efc = { EF1: '#8fd6ff', EF2: '#ffd24d', EF3: '#ff9d3d', EF4: '#ff4d4d', EF5: '#ff00ff', 'EF?': '#dfe8ee' };
  Object.keys(counts).forEach((n, i) => {
    const x = 8 + i * 72;
    g.fillStyle = '#0b141c'; g.fillRect(x, 238, 66, 32); g.strokeStyle = 'rgba(255,255,255,0.15)'; g.strokeRect(x + 0.5, 238.5, 65, 31);
    T(g, String(counts[n]), x + 33, 258, efc[n], 17, 'center'); T(g, n, x + 33, 267, GREY, 8, 'center', false);
  });
  let peak = 0; for (const c of sn.cells) peak = Math.max(peak, c.level);
  footer(g, w, h, `CELLS ${sn.cells.length}  PEAK ${sn.cells.length ? bandName(CLOUD_BANDS, peak) : '--'}`, st.nearest ? `NEAR ${st.nearest.name} ${Math.round(st.nearest.dist)}m` : 'NEAR --');
  if (sn.overloaded) jam(g, w, h);
}

function drawSys(g, D, w, h) {
  const sn = D.snap, s = D.s || {};
  g.fillStyle = '#0a1016'; g.fillRect(0, 0, w, h);
  winBar(g, w, 'DRX / NAV · SYSTEM STATUS', sn ? sn.stationName : 'OFFLINE');
  const pct = (v) => `${Math.round(clamp01(v) * 100)}%`;
  const rig = !s.deployAvailable ? 'N/A' : s.deploy === 'deployed' ? 'DEPLOYED' : s.deploy === 'deploying' ? 'DEPLOYING' : s.deploy === 'retracting' ? 'RETRACT' : 'STOWED';
  const rows = [
    ['ENGINE', s.engine ? 'RUN' : 'OFF', s.engine ? GREEN : RED],
    ['SPEED', pct(D.speed), GREEN],
    ['FUEL', pct(s.fuel ?? 0), (s.fuel ?? 1) < 0.15 ? RED : GREEN],
    ['HULL', pct(s.health ?? 0), (s.health ?? 1) < 0.35 ? RED : GREEN],
    ['RIG', rig, s.deploy === 'deployed' ? GREEN : AMBER],
    ['LIGHTS', s.lights ? 'ON' : 'OFF', s.lights ? GREEN : GREY],
    ['WIPERS', String(s.wiper || 'off').toUpperCase(), s.wiper && s.wiper !== 'off' ? GREEN : GREY],
    ['LINK', !sn ? 'OFFLINE' : sn.overloaded ? 'JAMMED' : 'ONLINE', !sn ? RED : sn.overloaded ? RED : GREEN]
  ];
  const rows2 = [];
  if (sn) {
    const v = sn.vehicle, st = sn.stations[0], nst = statusOf(sn);
    const hd = ((v.heading * 180 / PI) % 360 + 360) % 360;
    rows2.push(['RANGE', `${Math.round(st ? st.range : 0)} m`, GREEN]);
    rows2.push(['PROBES', String(sn.stations.filter(x => x.kind === 'probe').length), AMBER]);
    rows2.push(['DOW-6 LINKS', String(sn.stations.filter(x => x.kind === 'sharedDow6').length), AMBER]);
    rows2.push(['CELLS', String(sn.cells.length), AMBER]);
    rows2.push(['CONTACTS', String(sn.contacts.length), sn.contacts.length ? RED : GREEN]);
    rows2.push(['WIND', D.wx.valid ? `${Math.round(D.wx.wind)} mph` : '--', D.wx.wind > 75 ? RED : AMBER]);
    rows2.push(['HDG', `${String(Math.round(hd)).padStart(3, '0')} ${compass(Math.sin(v.heading), Math.cos(v.heading))}`, GREEN]);
    rows2.push(['NEAREST', nst.nearest ? `${nst.nearest.name} ${Math.round(nst.nearest.dist)}m` : '--', nst.nearest ? RED : GREEN]);
  }
  const cell = (x, y, k, v, col) => {
    T(g, k, x + 6, y + 14, GREY, 10, 'left', false);
    g.fillStyle = '#05090c'; g.fillRect(x + 100, y + 2, 108, 18); g.strokeStyle = 'rgba(255,255,255,0.16)'; g.strokeRect(x + 100.5, y + 2.5, 107, 17);
    T(g, v, x + 204, y + 15, col, 12, 'right');
    g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x, y + 23, 212, 1);
  };
  rows.forEach((r, i) => cell(8, 28 + i * 28, r[0], r[1], r[2]));
  rows2.forEach((r, i) => cell(228, 28 + i * 28, r[0], r[1], r[2]));
  if (!sn) T(g, 'RADAR FEED OFFLINE', 330, 140, RED, 12, 'center');
  footer(g, w, h, sn ? `X ${Math.round(sn.vehicle.x)}  Z ${Math.round(sn.vehicle.z)}` : 'X --  Z --', '12.8V  DRX OK');
  if (sn && sn.overloaded) jam(g, w, h);
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function drawNav(g, D, w, h) {
  g.fillStyle = '#0b1118'; g.fillRect(0, 0, w, h);
  const sn = D.snap;
  winBar(g, w, 'ANTENNA NAV · TRACK MAP', sn ? sn.stationName : '');
  g.fillStyle = '#02070a'; g.fillRect(8, 26, 246, 246);
  const mc = D.minimap;
  if (mc && mc.width > 0) { try { g.drawImage(mc, 8, 26, 246, 246); } catch (e) { /* canvas not ready */ } }
  else T(g, 'NO MAP FEED', 131, 150, GREY, 12, 'center');
  g.strokeStyle = '#3a5766'; g.lineWidth = 2; g.strokeRect(9, 27, 244, 244);
  const x0 = 268;
  if (sn) {
    const v = sn.vehicle, hd = ((v.heading * 180 / PI) % 360 + 360) % 360, nst = statusOf(sn);
    T(g, 'HEADING', x0, 42, CYAN, 11);
    T(g, `${String(Math.round(hd)).padStart(3, '0')}°`, x0, 76, AMBER, 32);
    T(g, compass(Math.sin(v.heading), Math.cos(v.heading)), x0 + 150, 76, GREEN, 22, 'right');
    row(g, x0, 100, 'X', String(Math.round(v.x)), GREEN, 170);
    row(g, x0, 118, 'Z', String(Math.round(v.z)), GREEN, 170);
    row(g, x0, 136, 'SPEED', `${Math.round(D.speed * 100)}%`, GREEN, 170);
    T(g, 'NEAREST TORNADO', x0, 162, CYAN, 11);
    if (nst.nearest) {
      const c = nst.nearest;
      T(g, c.name, x0, 184, c.color, 18);
      T(g, `${Math.round(c.dist)} m  ${compass(c.trueX - v.x, c.trueZ - v.z)}`, x0, 204, '#e8e5d8', 13);
    } else T(g, '--', x0, 184, GREY, 16);
    T(g, nst.txt, x0, 240, { ok: GREEN, watch: '#ffd24d', warn: '#ff9d3d', danger: RED }[nst.cls], 11);
  } else T(g, 'NO RADAR LINK', x0, 100, RED, 13);
  footer(g, w, h, 'CLICK = FULL STORM MAP', 'GPS LOCK');
  if (sn && sn.overloaded) jam(g, w, h);
}

function drawMini(g, D, w, h) {
  g.fillStyle = '#14210f'; g.fillRect(0, 0, w, h);
  const sn = D.snap;
  if (!sn) { T(g, 'RADAR OFFLINE', 8, 24, '#9cff7a', 17); return; }
  const st = sn.stations[0];
  T(g, sn.overloaded ? 'RADAR JAMMED' : 'RADAR ONLINE', 8, 20, sn.overloaded ? '#ff7a6a' : '#9cff7a', 16);
  T(g, `RNG ${Math.round(st ? st.range : 0)}m  TOR ${sn.contacts.length}  CELL ${sn.cells.length}`, 8, 44, '#6fbf55', 13);
  T(g, `DBZ ${Math.round((D.wx.cloud || 0) * 100)}  WND ${Math.round(D.wx.wind || 0)}`, 8, 60, '#6fbf55', 12);
}

function drawScope(g, D, w, h) {
  g.fillStyle = '#04070a'; g.fillRect(0, 0, w, h);
  const gx = 12, gy = 24, gw = w - 24, gh = h - 54;
  g.strokeStyle = 'rgba(255,255,255,0.13)'; g.lineWidth = 1; g.beginPath();
  for (let i = 0; i <= 10; i++) { g.moveTo(gx + gw * i / 10, gy); g.lineTo(gx + gw * i / 10, gy + gh); }
  for (let i = 0; i <= 8; i++) { g.moveTo(gx, gy + gh * i / 8); g.lineTo(gx + gw, gy + gh * i / 8); }
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.3)'; g.strokeRect(gx + 0.5, gy + 0.5, gw, gh);
  const sn = D.snap;
  if (!sn || !D.R.sampleWeather) { T(g, 'NO SIGNAL', w / 2, h / 2, AMBER, 16, 'center'); return; }
  const v = sn.vehicle, st = sn.stations[0], range = Math.max(60, st ? st.range : 300);
  const a0 = (sn.time / (sn.sweepPeriod || 3.2)) * TAU, dx = Math.cos(a0), dz = Math.sin(a0);
  const N = 64, base1 = gy + gh * 0.58, base2 = gy + gh * 0.96, amp1 = gh * 0.52, amp2 = gh * 0.42;
  let maxC = 0, maxW = 0, maxI = 0;
  const c1 = [], c2 = [];
  for (let i = 0; i < N; i++) {
    const r = range * (i + 0.5) / N, smp = D.R.sampleWeather(v.x + dx * r, v.z + dz * r);
    const c = smp ? smp.cloud : 0, wv = smp ? Math.min(1, smp.wind / 200) : 0;
    c1.push(c); c2.push(wv);
    if (c > maxC) { maxC = c; maxI = i; }
    if (smp && smp.wind > maxW) maxW = smp.wind;
  }
  const trace = (arr, base, amp, col) => {
    g.strokeStyle = col; g.lineWidth = 1.8; g.beginPath();
    for (let i = 0; i < N; i++) {
      const x0 = gx + gw * i / N, x1 = gx + gw * (i + 1) / N, y = base - arr[i] * amp;
      if (i === 0) g.moveTo(x0, y); else g.lineTo(x0, y);
      g.lineTo(x1, y);
    }
    g.stroke();
  };
  trace(c1, base1, amp1, '#ffe14a'); trace(c2, base2, amp2, '#2fe6ff');
  if (maxC > 0.05) { const x = gx + gw * (maxI + 0.5) / N; g.strokeStyle = 'rgba(255,255,255,0.5)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, gy); g.lineTo(x, gy + gh); g.stroke(); g.setLineDash([]); }
  T(g, 'TRIG\'D', 12, 15, '#7dff9c', 11); T(g, `AZ ${String(Math.round(bearingDeg(dx, dz))).padStart(3, '0')}°`, w / 2, 15, '#e8e5d8', 11, 'center');
  T(g, `RNG ${Math.round(range)}m`, w - 12, 15, '#e8e5d8', 11, 'right');
  T(g, `1 CLOUD ${(maxC * 100) | 0}%`, 12, h - 24, '#ffe14a', 11);
  T(g, `2 WIND ${Math.round(maxW)}mph`, 12, h - 8, '#2fe6ff', 11);
  T(g, `PEAK @ ${Math.round(range * (maxI + 0.5) / N)}m`, w - 12, h - 8, '#e8e5d8', 11, 'right');
  if (sn.overloaded) { g.fillStyle = 'rgba(255,40,40,0.25)'; g.fillRect(0, 0, w, h); T(g, 'OVERLOAD', w / 2, h / 2, RED, 20, 'center'); }
}

// =====================================================================================
//  COCKPIT
// =====================================================================================
export function createRadarCockpit({ minimapCanvas = null, isMobile = false, dropsCanvas = null, dustCanvas = null, crackCanvas = null, getDustFogOpacity = null, isDustActive = null, radar = null } = {}) {
  const getRadar = () => (typeof radar === 'function' ? radar() : radar);
  const group = new THREE.Group(); group.name = 'radarCockpit';
  const body = new THREE.Group(); group.add(body); body.visible = false;
  const rnd = seeded(9104);
  const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;

  // =====================================================================================
  //  TEXTURES
  // =====================================================================================
  const plateTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#2a3035'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 2) {
      g.fillStyle = `rgba(255,255,255,${0.015 + rnd() * 0.03})`; g.fillRect(x, 0, 1, h);
      if (rnd() < 0.35) { g.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.05})`; g.fillRect(x + 1, 0, 1, h); }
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
    for (let i = 0; i < 34; i++) {
      const x = rnd() * w, y = rnd() * h;
      g.strokeStyle = `rgba(185,172,150,${0.03 + rnd() * 0.06})`; g.lineWidth = 1 + rnd();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 44, y + (rnd() - 0.5) * 10); g.stroke();
    }
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2; g.strokeRect(4, 4, w - 8, h - 8);
  }, true);
  const feltTex = canvasTex(128, 128, (g, w, h) => {            // navy headliner felt (photo)
    g.fillStyle = '#10192b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3400; i++) { g.fillStyle = rnd() < 0.5 ? `rgba(120,150,210,${rnd() * 0.07})` : `rgba(0,0,0,${rnd() * 0.2})`; g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5); }
  }, true);
  feltTex.repeat.set(6, 6);
  const seatTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#1c2024'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      g.fillStyle = ((x + y) / 4) % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.22)'; g.fillRect(x, y, 4, 4);
    }
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.05})`; g.fillRect(rnd() * w, rnd() * h, 1, 1); }
  }, true);
  seatTex.repeat.set(4, 4);
  const rubberTex = canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#0c0e10'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.07)';
    for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 2);
  }, true);
  const floorTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#181c20'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) {
      g.save(); g.translate(x + 8, y + 8); g.rotate(((x + y) / 16) % 2 ? 0.785 : -0.785);
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(-5, -1.5, 10, 3); g.restore();
    }
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(90,78,60,${rnd() * 0.1})`; g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 6, 2 + rnd() * 6); }
  }, true);
  floorTex.repeat.set(4, 4);
  const clothTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#1c7a55'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 2) { g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(i, 0, 1, h); g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(0, i, w, 1); }
    for (let i = 0; i < 80; i++) { g.fillStyle = `rgba(190,175,150,${rnd() * 0.18})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd()); }
  }, true);
  clothTex.repeat.set(4, 1);
  const leatherTex = canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#a8a08b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${rnd() * 0.12})` : `rgba(255,255,255,${rnd() * 0.1})`; g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5); }
    g.fillStyle = 'rgba(70,60,40,0.18)'; for (let i = 0; i < 10; i++) g.fillRect(rnd() * w, 0, 8 + rnd() * 20, h);
  }, true);
  leatherTex.repeat.set(10, 1);
  const hubTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#a69d89'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d4d8da'; g.fillStyle = '#d4d8da'; g.lineWidth = 8; g.lineCap = 'round';
    g.beginPath(); g.arc(44, 54, 21, 0.25 * PI, 1.55 * PI); g.stroke();
    g.beginPath(); g.arc(84, 54, 21, -0.55 * PI, 0.75 * PI); g.stroke();
    g.beginPath(); g.moveTo(50, 66); g.lineTo(78, 66); g.lineTo(71, 100); g.lineTo(57, 100); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2; g.strokeRect(2, 2, w - 4, h - 4);
  });
  const blueTapeTex = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#10161c'; g.fillRect(0, 0, w, h);
    ['ENGINE', 'LIGHTS', 'DEPLOY', 'WIPER', 'EXIT'].forEach((t, i) => {
      g.save(); g.translate(52 + i * 102, 32); g.rotate((rnd() - 0.5) * 0.04);
      g.fillStyle = '#6fb9e2'; g.fillRect(-48, -22, 96, 44);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(-48, -22, 96, 5);
      g.fillStyle = '#10131a'; g.font = 'bold 20px "Comic Sans MS", cursive'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 0, 2);
      g.restore();
    });
  });
  const tapeTex = (txt) => canvasTex(192, 40, (g, w, h) => {
    g.fillStyle = '#7cc2e8'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(0, 0, w, 4);
    g.fillStyle = '#10131a'; g.font = 'bold 20px "Comic Sans MS", cursive'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, w / 2 + (rnd() - 0.5) * 4, h / 2 + 2);
  });
  const lenovoTex = canvasTex(128, 32, (g, w, h) => {
    g.fillStyle = '#b9c0c4'; g.font = 'italic bold 22px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('lenovo', w / 2, h / 2);
  });
  const glareTex = canvasTex(64, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.02)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const gpsTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#e6ead9'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b9d9a2'; g.fillRect(150, 20, 70, 44); g.fillRect(10, 84, 60, 30);
    g.fillStyle = '#a9d0ea'; g.beginPath(); g.moveTo(180, 128); g.quadraticCurveTo(200, 90, 256, 84); g.lineTo(256, 128); g.closePath(); g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.lineCap = 'round';
    for (const [x1, y1, x2, y2] of [[0, 60, 256, 70], [100, 0, 120, 128], [30, 0, 60, 128], [0, 110, 200, 98]]) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
    g.strokeStyle = '#c0267a'; g.lineWidth = 5; g.beginPath(); g.moveTo(112, 128); g.lineTo(108, 66); g.lineTo(200, 70); g.stroke();
    g.fillStyle = '#1a73e8'; g.beginPath(); g.moveTo(112, 84); g.lineTo(104, 106); g.lineTo(112, 100); g.lineTo(120, 106); g.closePath(); g.fill();
    g.fillStyle = '#22262b'; g.fillRect(0, 0, w, 20); g.fillStyle = '#ffffff'; g.font = 'bold 12px Arial'; g.textAlign = 'left'; g.fillText('NEXT  HWY 54  2.3 mi', 8, 14);
    g.fillStyle = '#22262b'; g.fillRect(0, h - 16, w, 16); g.fillStyle = '#9cff7a'; g.fillText('ETA 4:12 PM   38 mi', 8, h - 4);
  });
  const radioTex = canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#0d0f11'; g.fillRect(0, 0, w, h); g.fillStyle = '#15240f'; g.fillRect(14, 10, 150, 44);
    g.fillStyle = '#9cff7a'; g.font = 'bold 20px monospace'; g.textAlign = 'left'; g.fillText('CB CH 19', 22, 30);
    g.fillStyle = '#6fbf55'; g.font = '14px monospace'; g.fillText('SQ 3  FM 98.7', 22, 48);
    g.fillStyle = '#3a4046'; for (let i = 0; i < 4; i++) g.fillRect(176 + i * 20, 12, 14, 10);
  });
  const hamTex = canvasTex(128, 32, (g, w, h) => {
    g.fillStyle = '#1a1405'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffb52e'; g.font = 'bold 18px monospace'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText('146.520', 6, 17); g.font = 'bold 10px monospace'; g.fillText('FM  S9', 82, 17);
  });
  const rackTex = canvasTex(512, 48, (g, w, h) => {
    g.fillStyle = '#0b0d0f'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8a9298'; g.lineWidth = 3; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#e8e5d8'; g.font = 'bold 26px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ADVANCED RADAR CORPORATION', w / 2, h / 2 + 1);
  });
  const kbTex = canvasTex(128, 48, (g, w, h) => {
    g.fillStyle = '#16191c'; g.fillRect(0, 0, w, h); g.fillStyle = '#2f353b';
    for (let r = 0; r < 5; r++) for (let c = 0; c < 15; c++) g.fillRect(3 + c * 8.2, 3 + r * 8.4, 6.6, 6.4);
  });
  const ribTex = canvasTex(64, 16, (g, w, h) => {
    g.fillStyle = '#0a0b0c'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) { g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, 0, 3, h); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x + 4, 0, 3, h); }
  }, true);
  ribTex.repeat.set(36, 1);
  const bottleLabelTex = canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#1d5fa8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, 36); g.quadraticCurveTo(32, 20, 64, 36); g.quadraticCurveTo(96, 52, 128, 36); g.lineTo(128, 64); g.lineTo(0, 64); g.closePath(); g.fill();
    g.font = 'bold 15px Arial'; g.textAlign = 'center'; g.fillText('PURE WATER', 64, 20);
  }, true);
  const stickerTex = canvasTex(128, 48, (g, w, h) => {
    g.fillStyle = '#b01820'; g.beginPath(); g.ellipse(64, 24, 62, 21, 0, 0, TAU); g.fill();
    g.strokeStyle = '#e8c850'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#f2e6b0'; g.font = 'bold 22px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DOW', 64, 26);
  });
  const grimeTex = canvasTex(1024, 512, (g, w, h) => {
    let gr = g.createLinearGradient(0, h * 0.7, 0, h);
    gr.addColorStop(0, 'rgba(190,170,130,0)'); gr.addColorStop(1, 'rgba(190,170,130,0.3)');
    g.fillStyle = gr; g.fillRect(0, h * 0.7, w, h * 0.3);
    gr = g.createLinearGradient(0, 0, 0, h * 0.16); gr.addColorStop(0, 'rgba(18,64,96,0.55)'); gr.addColorStop(1, 'rgba(18,64,96,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h * 0.16);
    for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const rg = g.createRadialGradient(cx, cy, 0, cx, cy, 260); rg.addColorStop(0, 'rgba(120,105,80,0.24)'); rg.addColorStop(1, 'rgba(120,105,80,0)');
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
    }
    for (let i = 0; i < 70; i++) {
      const x = rnd() * w, y0 = h * (0.3 + rnd() * 0.65), len = 30 + rnd() * 120;
      g.strokeStyle = `rgba(210,200,180,${0.03 + rnd() * 0.07})`; g.lineWidth = 1 + rnd() * 2;
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x + (rnd() - 0.5) * 14, y0 - len); g.stroke();
    }
    for (let i = 0; i < 170; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '60,55,40' : '235,230,210'},${0.06 + rnd() * 0.15})`;
      g.beginPath(); g.arc(rnd() * w, rnd() * h, 0.6 + rnd() * 2.4, 0, TAU); g.fill();
    }
    for (const [cx, cy] of [[170, 230], [780, 150], [600, 340]]) {
      g.strokeStyle = 'rgba(240,250,250,0.55)'; g.lineWidth = 1.2;
      for (let i = 0; i < 7; i++) { const a = rnd() * TAU, l = 8 + rnd() * 22; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.arc(cx, cy, 2.2, 0, TAU); g.fill();
    }
    g.fillStyle = 'rgba(236,226,120,0.85)'; g.fillRect(44, 54, 70, 42); g.fillStyle = '#2a2a24'; g.font = 'bold 20px Arial'; g.textAlign = 'center'; g.fillText('07', 79, 82);
  });

  // cluster LCD (odometer)
  const lcdCanvas = document.createElement('canvas'); lcdCanvas.width = 128; lcdCanvas.height = 24;
  const lcdCtx = lcdCanvas.getContext('2d');
  const lcdTex = new THREE.CanvasTexture(lcdCanvas); lcdTex.colorSpace = THREE.SRGBColorSpace;
  function drawLcd(text) {
    lcdCtx.fillStyle = '#14210f'; lcdCtx.fillRect(0, 0, 128, 24);
    lcdCtx.fillStyle = '#9cff7a'; lcdCtx.font = 'bold 16px monospace'; lcdCtx.textAlign = 'center'; lcdCtx.fillText(text, 64, 18);
    lcdTex.needsUpdate = true;
  }
  drawLcd('--------');

  // =====================================================================================
  //  MATERIALS
  // =====================================================================================
  const ledStatic = (c) => mat(c, 0, 0.4, { emissive: c, emissiveIntensity: 2 });
  const M = {
    dash: mat(0xffffff, 0.15, 0.85, { map: dashTex }), top: mat(0x111417, 0.08, 0.96, { map: dashTex }),
    plate: mat(0xffffff, 0.55, 0.48, { map: plateTex }), felt: mat(0xffffff, 0, 1, { map: feltTex }),
    steel: mat(0x9aa2a8, 0.9, 0.26), alum: mat(0xaeb4b8, 0.85, 0.35), chrome: mat(0xd0d5d9, 0.95, 0.16),
    brass: mat(0xb08d3a, 0.8, 0.35),
    rubber: mat(0xffffff, 0.05, 0.95, { map: rubberTex }), floor: mat(0xffffff, 0.35, 0.78, { map: floorTex }),
    seat: mat(0xffffff, 0, 0.92, { map: seatTex }), leather: mat(0xffffff, 0.02, 0.85, { map: leatherTex }), beige: mat(0x9d9582, 0.05, 0.7),
    hubLogo: mat(0xffffff, 0.1, 0.55, { map: hubTex }),
    liner: mat(0x0c0e0f, 0, 1), red: mat(0xb01820, 0.3, 0.5), cloth: mat(0xffffff, 0, 1, { map: clothTex }),
    black: mat(0x060708, 0.45, 0.55), sw: mat(0xb8bec4, 0.92, 0.22), yellow: mat(0xe0b62d, 0.25, 0.45),
    cage: mat(0x15181a, 0.75, 0.45), pad: mat(0x0a0b0c, 0, 0.95), cup: mat(0x050607, 0.3, 0.6, { side: THREE.DoubleSide }),
    orange: mat(0xe8641a, 0.1, 0.55), rib: mat(0xffffff, 0, 0.8, { map: ribTex }),
    web: mat(0xb3141b, 0, 0.9), webBlack: mat(0x0d0d0f, 0, 0.9), extinguisher: mat(0xb01820, 0.4, 0.4),
    fin: mat(0x15181b, 0.6, 0.5), bezel: mat(0x2a3036, 0.3, 0.6), scopeBody: mat(0x3a4046, 0.4, 0.6), capBlue: mat(0x2a6ec0, 0, 0.5),
    bottleLabel: new THREE.MeshStandardMaterial({ map: bottleLabelTex, roughness: 0.6, side: THREE.DoubleSide }),
    bottle: new THREE.MeshStandardMaterial({ color: 0xaad8f5, metalness: 0.1, roughness: 0.15, transparent: true, opacity: 0.45, depthWrite: false }),
    water: new THREE.MeshStandardMaterial({ color: 0x8fc8ee, metalness: 0.1, roughness: 0.1, transparent: true, opacity: 0.6, depthWrite: false }),
    glass: new THREE.MeshStandardMaterial({ color: 0x8fb8cc, metalness: 0.15, roughness: 0.08, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }),
    gaugeGlass: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.07, depthWrite: false }),
    lensGlass: new THREE.MeshStandardMaterial({ color: 0x0a1822, metalness: 0.9, roughness: 0.05 }),
    lightBar: mat(0xeef6ff, 0, 0.2, { emissive: 0xd8ecff, emissiveIntensity: 1.6 }),
    ledOff: mat(0x222222, 0, 0.5), ledOn: mat(0x4dff88, 0, 0.4, { emissive: 0x4dff88, emissiveIntensity: 2 }),
    ledRed: mat(0xff3b2e, 0, 0.4, { emissive: 0xff3b2e, emissiveIntensity: 2 }),
    ledAmber: mat(0xffb52e, 0, 0.4, { emissive: 0xffb52e, emissiveIntensity: 2 }),
    ledGreenS: ledStatic(0x4dff88), ledRedS: ledStatic(0xff3b2e), ledAmberS: ledStatic(0xffb52e),
    wires: [0xb01820, 0xe0b62d, 0x2f6aa8, 0xe9ebea, 0x3a7d4e].map(c => mat(c, 0, 0.6))
  };
  const glareMat = new THREE.MeshBasicMaterial({ map: glareTex, transparent: true, depthWrite: false });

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
  //  LIVE SCREENS (real radar data)
  // =====================================================================================
  const REFRESH = isMobile ? 0.2 : 0.1;
  const screens = [];
  const mkScreen = (lw, lh, mw, mh, draw, tape = null, action = null) => {
    const q = isMobile ? 0.66 : 1;
    const cv = document.createElement('canvas'); cv.width = Math.round(lw * q); cv.height = Math.round(lh * q);
    const ctx = cv.getContext('2d');
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const sc = { cv, ctx, tex, draw, lw, lh, mw, mh, tape, action, acc: screens.length * REFRESH / 8 };
    screens.push(sc); return sc;
  };
  const D = { snap: null, R: null, wx: { cloud: 0, wind: 0, u: 0, v: 0, valid: false }, s: null, time: 0, speed: 0, rpm: 0, minimap: minimapCanvas };
  const LW = 448, LH = 292;
  const scrRefl  = mkScreen(LW, LH, 0.46, 0.30, drawRefl, 'DBZ  REFL', 'map');
  const scrDopp  = mkScreen(LW, LH, 0.46, 0.30, drawDopp, 'DOPPLER VEL', 'map');
  const scrNav   = mkScreen(LW, LH, 0.46, 0.30, drawNav, 'NAV / ROUTE', 'map');
  const scrStorm = mkScreen(LW, LH, 0.46, 0.30, drawStorm, 'STORM TRACK', null);
  const scrWide  = mkScreen(LW, LH, 0.52, 0.34, drawWideScr, 'WIDE AREA', 'map');
  const scrSys   = mkScreen(LW, LH, 0.40, 0.26, drawSys, 'DRX # NAV', null);
  const scrScope = mkScreen(320, 208, 0.17, 0.11, drawScope);
  const scrMini  = mkScreen(256, 72, 0.36, 0.10, drawMini);
  const redraw = (sc) => {
    sc.ctx.setTransform(sc.cv.width / sc.lw, 0, 0, sc.cv.height / sc.lh, 0, 0);
    sc.draw(sc.ctx, D, sc.lw, sc.lh); sc.tex.needsUpdate = true;
  };

  // =====================================================================================
  //  SHELL (resized by fit())  - eye is the origin, -z is forward
  // =====================================================================================
  const dashBody = box(1, 0.44, 0.64, M.dash, [0, -0.62, -1.0]);
  const dashTop = box(1, 0.03, 0.66, M.top, [0, -0.415, -1.0]);
  const dashLip = box(1, 0.05, 0.14, M.black, [0, -0.40, -1.28]);
  const firewall = box(1, 0.72, 0.08, M.liner, [0, -0.74, -1.28]);
  const wallL = box(0.08, 0.72, 2.74, M.dash, [0, -0.73, 0.07]);
  const wallR = box(0.08, 0.72, 2.74, M.dash, [0, -0.73, 0.07]);
  const sillL = box(0.11, 0.05, 2.74, M.top, [0, -0.40, 0.07]);
  const sillR = box(0.11, 0.05, 2.74, M.top, [0, -0.40, 0.07]);
  const armL = box(0.11, 0.06, 0.65, M.seat, [0, -0.58, -0.15]);
  const handleL = box(0.03, 0.04, 0.14, M.steel, [0, -0.50, -0.35]);
  const rearWall = box(1, 1, 0.08, M.liner, [0, -0.25, 1.38]);
  const rearTrim = box(1, 0.05, 0.10, M.dash, [0, -0.39, 1.35]);
  const roof = box(1, 0.06, 2.52, M.felt, [0, 0.55, 0.18]);
  const floor = box(1, 0.06, 2.82, M.floor, [0, -1.08, 0.09]);
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), M.glass); windshield.renderOrder = 6; body.add(windshield);
  const wsGrime = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: grimeTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  wsGrime.renderOrder = 6; wsGrime.position.z = -0.001; windshield.add(wsGrime);
  const wsLayer = (canvas, z, order, visible = true) => {
    if (!canvas) return [null, null];
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.renderOrder = order; mesh.position.z = z; mesh.visible = visible; windshield.add(mesh); return [tex, mesh];
  };
  const [wsDropsTex] = wsLayer(dropsCanvas, -0.002, 7);
  const [wsDustTex, wsDustMesh] = wsLayer(dustCanvas, -0.003, 7);
  const wsFogMat = new THREE.MeshBasicMaterial({ color: 0xdce5ea, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const wsFogMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), wsFogMat);
  wsFogMesh.renderOrder = 7; wsFogMesh.position.z = -0.004; windshield.add(wsFogMesh);
  const [wsCrackTex, wsCrackMesh] = wsLayer(crackCanvas, -0.005, 8, false);
  const wsWiperPivot = new THREE.Group(); wsWiperPivot.position.set(0.46, -0.48, -0.012);
  box(0.76, 0.012, 0.012, M.black, [-0.38, 0, 0], [0, 0, 0], wsWiperPivot);
  box(0.54, 0.018, 0.018, M.rubber, [-0.46, 0.01, -0.004], [0, 0, 0], wsWiperPivot);
  add(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 10), M.steel, [0, 0, 0], [PI / 2, 0, 0], wsWiperPivot);
  windshield.add(wsWiperPivot);
  const winL = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1), M.glass); winL.rotation.y = PI / 2; body.add(winL);
  const winR = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1), M.glass); winR.rotation.y = -PI / 2; body.add(winR);
  const pillarL = new THREE.Group(), pillarR = new THREE.Group(); body.add(pillarL, pillarR);

  // ---- working rearview mirror (+ dashcam, sticker) ----
  const mirrorRT = new THREE.WebGLRenderTarget(isMobile ? 256 : 512, isMobile ? 80 : 160, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  mirrorRT.texture.wrapS = THREE.RepeatWrapping; mirrorRT.texture.repeat.x = -1; mirrorRT.texture.offset.x = 1;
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
    camera(km, 0.36, 0.30, -1.04, 0, 0.9, 0, false);
    km.bar([0.36, 0.34, -1.0], [0.36, 0.46, -1.04], 0.009, M.steel);
    km.sph(0.014, M.steel, 0.36, 0.46, -1.04);
    km.tube([[0.37, 0.3, -0.98], [0.5, 0.2, -0.95], [0.62, 0.3, -1.0], [0.7, 0.45, -1.06]], 0.004, M.black, 16, 4);
    km.flush();
  }
  const mirrorGlass = add(new THREE.PlaneGeometry(0.31, 0.075), new THREE.MeshBasicMaterial({ map: mirrorRT.texture }), [0, 0.3, -1.059], [0, 0, 0], mirror);
  add(new THREE.PlaneGeometry(0.06, 0.0225), new THREE.MeshBasicMaterial({ map: stickerTex, transparent: true }), [0.1, 0.275, -1.0585], [0, 0, 0], mirror);

  // =====================================================================================
  //  STEERING WHEEL, COLUMN, STALKS
  // =====================================================================================
  const wheelTilt = new THREE.Group(); wheelTilt.position.set(0, -0.3, -0.62); wheelTilt.rotation.x = -0.55; body.add(wheelTilt);
  const wheelPivot = new THREE.Group(); wheelTilt.add(wheelPivot);
  {
    const kw = makeKit(wheelPivot);
    kw.tor(0.19, 0.024, M.leather, 0, 0, 0, 0, 0, 0, 44, 12);
    for (const s of [-1, 1]) kw.rbox(0.045, 0.1, 0.062, 0.022, M.leather, s * 0.19, -0.015, 0);
    for (let i = 0; i < 44; i++) {
      const a = i / 44 * TAU;
      kw.box(0.014, 0.0025, 0.003, M.yellow, Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0.0245, 0, 0, a + PI / 2);
    }
    for (const a of [PI * 1.04, -PI * 0.04, -PI / 2]) kw.bar([Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.012], [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.012], 0.018, M.beige, 10);
    kw.rbox(0.17, 0.125, 0.05, 0.03, M.beige, 0, 0, 0.018);
    for (const s of [-1, 1]) {
      kw.rbox(0.05, 0.055, 0.014, 0.008, M.black, s * 0.115, -0.012, 0.04);
      for (let j = 0; j < 3; j++) kw.cyl(0.006, 0.006, 0.006, M.sw, s * 0.115, -0.03 + j * 0.017, 0.049, 8, PI / 2, 0, 0);
    }
    kw.flush();
    add(new THREE.PlaneGeometry(0.12, 0.09), M.hubLogo, [0, 0, 0.0445], [0, 0, 0], wheelPivot);
  }
  {
    const kc = makeKit(body);
    kc.bar([0, -0.3, -0.62], [0, -0.58, -0.93], 0.045, M.black, 10);
    kc.rbox(0.3, 0.14, 0.2, 0.04, M.black, 0, -0.46, -0.78, -0.4);
    kc.cyl(0.018, 0.018, 0.03, M.steel, 0.09, -0.4, -0.7, 10, PI / 2, 0, 0);
    kc.bar([0.09, -0.4, -0.69], [0.13, -0.37, -0.68], 0.004, M.steel, 4);
    kc.rbox(0.03, 0.04, 0.008, 0.004, M.black, 0.135, -0.36, -0.68);
    kc.bar([-0.05, -0.35, -0.68], [-0.21, -0.32, -0.66], 0.009, M.black);
    kc.cyl(0.011, 0.011, 0.05, M.rubber, -0.2, -0.32, -0.66, 8, 0, 0, PI / 2);
    kc.flush();
  }
  const wiperStalk = new THREE.Group(); wiperStalk.position.set(0.05, -0.35, -0.68); body.add(wiperStalk);
  rod([0, 0, 0], [0.16, 0.03, 0.02], 0.009, M.black, wiperStalk);
  add(new THREE.CylinderGeometry(0.013, 0.013, 0.03, 8), M.steel, [0.16, 0.03, 0.02], [0, 0, PI / 2], wiperStalk);
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.07, 8), M.rubber, [0.11, 0.02, 0.013], [0, 0, PI / 2], wiperStalk);

  // =====================================================================================
  //  INSTRUMENT BINNACLE
  // =====================================================================================
  const dialMats = [];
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
  const binn = new THREE.Group(); binn.position.set(0, -0.36, -0.93); binn.rotation.x = -0.45; body.add(binn);
  const kb = makeKit(binn);
  kb.rbox(0.66, 0.25, 0.05, 0.015, M.black, 0, 0, -0.03);
  kb.rbox(0.68, 0.03, 0.17, 0.01, M.top, 0, 0.13, 0.03);
  for (const s of [-1, 1]) kb.rbox(0.014, 0.1, 0.15, 0.006, M.top, s * 0.337, 0.08, 0.025);
  const needleSpeed = mkGauge(binn, kb, -0.16, 0, 0.1, dialTexture(100, 'SPEED', 0.85));
  const needleRpm = mkGauge(binn, kb, 0.02, 0, 0.08, dialTexture(80, 'RPM', 0.8));
  const needleFuel = mkGauge(binn, kb, 0.17, 0.04, 0.045, dialTexture(100, 'FUEL', 2, 50));
  const needleHull = mkGauge(binn, kb, 0.17, -0.055, 0.045, dialTexture(100, 'HULL', 2, 50));
  kb.flush();
  add(new THREE.PlaneGeometry(0.06, 0.014), new THREE.MeshBasicMaterial({ map: lcdTex }), [-0.16, -0.072, 0.012], [0, 0, 0], binn);
  const lampMats = {};
  [['oil', 0xff3b2e, -0.03], ['batt', 0xff3b2e, 0.0], ['check', 0xffb52e, 0.03], ['brake', 0xff3b2e, 0.06], ['fuel', 0xffb52e, 0.09]].forEach(([key, color, x]) => {
    const m = mat(new THREE.Color(color).multiplyScalar(0.25).getHex(), 0, 0.4, { emissive: color, emissiveIntensity: 0 });
    lampMats[key] = m; add(new THREE.SphereGeometry(0.008, 8, 6), m, [x, -0.1, 0.01], [0, 0, 0], binn);
  });

  // =====================================================================================
  //  CENTRE STACK (GPS, live radar LCD, CB radio, tape-labelled toggles)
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
    ks.rbox(0.4, 0.22, 0.018, 0.01, M.black, 0, 0.2, 0.035);
    ks.rbox(0.38, 0.1, 0.014, 0.008, M.black, 0, 0.045, 0.034);
    ks.rbox(0.34, 0.075, 0.02, 0.008, M.black, 0, -0.06, 0.035);
    for (const kx of [0.11, 0.15]) { ks.cyl(0.014, 0.014, 0.02, M.black, kx, -0.06, 0.05, 14, PI / 2, 0, 0); ks.tor(0.014, 0.0025, M.chrome, kx, -0.06, 0.06, 0, 0, 0, 14, 4); }
    ks.rbox(0.05, 0.035, 0.018, 0.005, M.bezel, -0.138, -0.06, 0.048);
    ks.bar([-0.16, -0.025, 0.045], [-0.2, 0.25, 0.03], 0.003, M.black, 4);
    camera(ks, 0.17, 0.31, 0.02, 0, 0.9, 0.35);
    ks.flush();
    add(new THREE.PlaneGeometry(0.36, 0.18), new THREE.MeshBasicMaterial({ map: gpsTex }), [0, 0.2, 0.0455], [0, 0, 0], stack);
    add(new THREE.PlaneGeometry(0.36, 0.1), new THREE.MeshBasicMaterial({ map: scrMini.tex }), [0, 0.045, 0.0415], [0, 0, 0], stack);   // LIVE radar LCD
    add(new THREE.PlaneGeometry(0.2, 0.05), new THREE.MeshBasicMaterial({ map: radioTex }), [-0.04, -0.06, 0.0455], [0, 0, 0], stack);
    add(new THREE.PlaneGeometry(0.3, 0.036), new THREE.MeshBasicMaterial({ map: blueTapeTex }), [0, -0.145, 0.036], [0, 0, 0], stack);
  }
  hit(0.18, 0.08, 0.08, [0.11, 0.02, 0.01], wiperStalk, 'wiper');
  const toggles = [];
  const toggleActions = ['engine', 'lights', 'deploy', 'wiper', 'pov'];
  for (let i = 0; i < 5; i++) {
    const t = new THREE.Group(); t.position.set(-0.12 + i * 0.06, -0.2, 0.04); stack.add(t);
    const kt = makeKit(t);
    kt.rbox(0.034, 0.03, 0.012, 0.004, M.black, 0, 0, 0); kt.cyl(0.01, 0.01, 0.008, M.steel, 0, 0, 0.007, 6, PI / 2, 0, 0); kt.flush();
    const pivot = new THREE.Group(); t.add(pivot);
    const kp = makeKit(pivot); kp.bar([0, 0, 0], [0, 0, 0.035], 0.006, M.sw, 6); kp.sph(0.01, M.sw, 0, 0, 0.037); kp.flush();
    const led = add(new THREE.SphereGeometry(0.006, 8, 6), M.ledOff, [0, 0.022, 0.007], [0, 0, 0], t);
    hit(0.056, 0.1, 0.06, [0, 0.03, 0.03], t, toggleActions[i]);
    toggles.push({ pivot, led, action: toggleActions[i] });
  }

  // =====================================================================================
  //  HYDRAULIC LEVER BANK (click = deploy dish; levers pull while deploying)
  // =====================================================================================
  const levers = new THREE.Group(); levers.position.set(0.42, -0.76, -0.9); body.add(levers);
  const leverPivots = [];
  {
    const kl = makeKit(levers);
    kl.rbox(0.38, 0.1, 0.15, 0.015, M.fin, 0, 0, 0); kl.rbox(0.4, 0.02, 0.17, 0.006, M.steel, 0, 0.055, 0);
    for (let i = 0; i < 6; i++) {
      const x = -0.165 + i * 0.066;
      kl.cyl(0.014, 0.014, 0.03, M.steel, x, 0.075, 0, 10);
      kl.cyl(0.01, 0.01, 0.04, M.alum, x, -0.07, 0.085, 8, PI / 2, 0, 0);
      kl.tube([[x, -0.075, 0.1], [x + (i % 2 ? 0.05 : -0.05), -0.2, 0.18], [x, -0.3, 0.1]], 0.009, i % 3 === 0 ? M.red : M.black, 14, 6);
    }
    for (let i = 0; i < 4; i++) kl.cyl(0.009, 0.009, 0.012, M.steel, -0.17 + i * 0.113, 0.07, 0.07, 6);
    kl.flush();
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Group(); p.position.set(-0.165 + i * 0.066, 0.08, 0); levers.add(p);
      const kp = makeKit(p), len = 0.2 + (i % 3) * 0.015;
      kp.bar([0, 0, 0], [0, len, 0], 0.007, M.sw, 8); kp.sph(0.019, i === 2 || i === 3 ? M.red : M.black, 0, len + 0.012, 0);
      kp.cyl(0.011, 0.011, 0.014, M.chrome, 0, len - 0.02, 0, 8); kp.flush();
      p.rotation.x = (i % 2 ? 1 : -1) * 0.04; leverPivots.push({ p, rest: p.rotation.x });
    }
    hit(0.42, 0.34, 0.2, [0, 0.12, 0], levers, 'deploy');
  }

  // =====================================================================================
  //  LEFT WALL: hydraulic manifold + live gauges, DRX/NAV status monitor
  // =====================================================================================
  const leftWall = new THREE.Group(); body.add(leftWall);
  const hydNeedles = [];
  {
    const kl = makeKit(leftWall);
    // manifold & gauges below the sill (photo: brass fittings, red valves, pressure gauges)
    const hyd = new THREE.Group(); hyd.position.set(0.05, -0.62, -0.25); hyd.rotation.y = PI / 2; leftWall.add(hyd);
    const kh = makeKit(hyd);
    kh.rbox(0.34, 0.2, 0.03, 0.008, M.plate, 0, 0, 0);
    hydNeedles.push(mkGauge(hyd, kh, -0.08, 0.02, 0.05, dialTexture(100, 'HYD', 0.85, 20), 0.015));
    hydNeedles.push(mkGauge(hyd, kh, 0.07, 0.02, 0.05, dialTexture(100, 'ACC', 0.9, 20), 0.015));
    for (const x of [-0.12, 0, 0.12]) { kh.cyl(0.012, 0.012, 0.06, M.brass, x, -0.07, 0.04, 10, PI / 2, 0, 0); kh.sph(0.016, M.red, x, -0.07, 0.075); }
    kh.bar([-0.12, -0.07, 0.04], [0.12, -0.07, 0.04], 0.01, M.brass, 10);
    kh.flush();
    kl.tube([[0.06, -0.7, -0.4], [0.12, -0.85, -0.2], [0.08, -0.95, 0.1]], 0.012, M.red, 16, 6);
    kl.tube([[0.07, -0.72, -0.1], [0.14, -0.88, 0.1], [0.07, -0.98, 0.35]], 0.014, M.black, 16, 6);
    kl.rbox(0.03, 0.12, 0.12, 0.006, M.plate, 0.03, 0.0, -0.85);      // bracket plate for status monitor
    kl.bar([0.03, 0.0, -0.85], [0.1, 0.0, -0.85], 0.02, M.steel, 10);
    kl.flush();
  }
  const mountMonitor = (parent, sc, x, y, z, rx, ry, { floorY = null, pole = false } = {}) => {
    const w = sc.mw, h = sc.mh;
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.order = 'YXZ'; g.rotation.set(rx, ry, 0); parent.add(g);
    const kg = makeKit(g);
    kg.rbox(w + 0.04, h + 0.04, 0.03, 0.008, M.black, 0, 0, 0);
    kg.rbox(w * 0.7, h * 0.7, 0.05, 0.01, M.black, 0, 0, -0.035);
    kg.sph(0.0035, M.ledGreenS, w / 2 - 0.02, -h / 2 - 0.0105, 0.016);
    if (floorY !== null && !pole) {
      const ly = floorY - y + 0.012;
      kg.bar([0, -h / 2, -0.045], [0, ly, -0.06], 0.012, M.black, 8);
      kg.cyl(0.075, 0.08, 0.012, M.black, 0, ly, -0.06, 16);
    }
    kg.flush();
    add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: sc.tex }), [0, 0, 0.0155], [0, 0, 0], g);
    add(new THREE.PlaneGeometry(w, h), glareMat, [0, 0, 0.0162], [0, 0, 0], g);
    add(new THREE.PlaneGeometry(0.05, 0.0125), new THREE.MeshBasicMaterial({ map: lenovoTex, transparent: true }), [-w / 2 + 0.06, -h / 2 - 0.0105, 0.0162], [0, 0, 0], g);
    if (sc.tape) add(new THREE.PlaneGeometry(0.15, 0.0165), new THREE.MeshBasicMaterial({ map: tapeTex(sc.tape) }), [0.07, -h / 2 - 0.0105, 0.0162], [0, 0, 0], g);
    if (sc.action) hit(w, h, 0.05, [0, 0, 0.02], g, sc.action);
    return g;
  };
  mountMonitor(leftWall, scrSys, 0.1, -0.02, -0.85, -0.1, 1.15);

  // =====================================================================================
  //  RIGHT OPERATOR BANK: desk, 5 live monitors, rack, fan, ham radio  (design wall x = 1.85)
  // =====================================================================================
  const rightBank = new THREE.Group(); body.add(rightBank);
  const KB = makeKit(rightBank);
  KB.rbox(0.5, 0.03, 1.4, 0.006, M.top, 1.60, -0.402, -0.40);                      // desk
  KB.box(0.02, 0.04, 1.4, M.alum, 1.34, -0.40, -0.40);
  KB.rbox(0.22, 0.012, 0.08, 0.004, M.black, 1.60, -0.378, -0.10, 0, -0.5, 0);      // keyboard
  KB.rbox(0.04, 0.015, 0.065, 0.01, M.black, 1.72, -0.378, -0.04);                   // mouse
  KB.rbox(0.07, 0.008, 0.13, 0.006, M.black, 1.46, -0.38, 0.12, 0, 0.4, 0);          // phone
  // rack (photo: 'Advanced Radar Corporation' units)
  for (const [px, pz] of [[1.42, 0.72], [1.42, 1.18], [1.82, 0.72], [1.82, 1.18]]) KB.box(0.025, 0.95, 0.025, M.black, px, -0.52, pz);
  KB.box(0.42, 0.02, 0.5, M.fin, 1.62, -0.045, 0.95);
  for (let i = 0; i < 7; i++) {
    const y = -0.12 - i * 0.115;
    KB.rbox(0.03, 0.1, 0.42, 0.004, i % 3 === 1 ? M.steel : M.fin, 1.425, y, 0.95);
    KB.rbox(0.02, 0.012, 0.045, 0.004, M.alum, 1.41, y, 0.95 - 0.17); KB.rbox(0.02, 0.012, 0.045, 0.004, M.alum, 1.41, y, 0.95 + 0.17);
    for (let j = 0; j < 5; j++) KB.sph(0.0045, (i + j) % 3 === 0 ? M.ledAmberS : (i + j) % 2 ? M.ledGreenS : M.ledRedS, 1.409, y + 0.03, 0.95 - 0.1 + j * 0.03);
    for (let j = 0; j < 4; j++) KB.box(0.004, 0.006, 0.07, M.black, 1.41, y - 0.02 - j * 0.012, 0.95 + 0.07);
  }
  KB.box(0.4, 0.02, 0.5, M.fin, 1.62, -0.99, 0.95);
  // clamp fan base + orange spring clamp
  KB.rbox(0.05, 0.03, 0.05, 0.006, M.black, 1.52, -0.025, 0.95); KB.bar([1.52, -0.02, 0.95], [1.52, 0.06, 0.95], 0.01, M.black);
  KB.bar([1.40, 0.0, 0.62], [1.49, -0.04, 0.72], 0.014, M.orange); KB.bar([1.40, -0.07, 0.62], [1.49, -0.03, 0.72], 0.014, M.orange);
  KB.cyl(0.01, 0.01, 0.05, M.steel, 1.44, -0.035, 0.67, 8, PI / 2, 0, 0); KB.sph(0.012, M.rubber, 1.49, -0.035, 0.72);
  // cable harness down the wall to the rack
  KB.tube([[1.45, -0.36, -0.9], [1.62, -0.45, -0.3], [1.77, -0.8, 0.3], [1.66, -1.0, 0.8]], 0.022, M.rib, 24, 8);
  KB.tube([[1.5, -0.37, -0.88], [1.7, -0.5, -0.3], [1.8, -0.85, 0.35], [1.7, -1.0, 0.85]], 0.012, M.orange, 24, 6);
  KB.tube([[1.4, -0.37, -0.92], [1.55, -0.55, -0.2], [1.72, -0.9, 0.4], [1.6, -1.0, 0.9]], 0.01, M.black, 24, 5);
  KB.tube([[1.55, -0.37, -0.9], [1.78, -0.6, -0.3], [1.82, -0.9, 0.2]], 0.007, M.wires[2], 16, 4);
  // ham radio + coiled mic cord
  KB.rbox(0.2, 0.07, 0.16, 0.008, M.black, 1.77, -0.60, 0.22, 0, 0, 0);
  KB.cyl(0.014, 0.014, 0.02, M.black, 1.70, -0.60, 0.17, 12, 0, 0, PI / 2); KB.cyl(0.014, 0.014, 0.02, M.black, 1.70, -0.60, 0.28, 12, 0, 0, PI / 2);
  KB.coil([1.70, -0.57, 0.22], [1.33, -0.25, 0.62], 0.012, 26, 0.0032, M.black, 0.16);
  KB.rbox(0.035, 0.085, 0.03, 0.008, M.black, 1.33, -0.22, 0.62, 0, 0, 0.3);
  KB.flush();
  add(new THREE.PlaneGeometry(0.1, 0.025), new THREE.MeshBasicMaterial({ map: hamTex }), [1.668, -0.60, 0.22], [0, -PI / 2, 0], rightBank);
  add(new THREE.PlaneGeometry(0.3, 0.03), new THREE.MeshBasicMaterial({ map: rackTex }), [1.4075, -0.37, 0.95], [0, -PI / 2, 0], rightBank);
  {
    const kbG = new THREE.Group(); kbG.position.set(1.60, -0.371, -0.10); kbG.rotation.y = -0.5; rightBank.add(kbG);
    add(new THREE.PlaneGeometry(0.2, 0.07), new THREE.MeshBasicMaterial({ map: kbTex }), [0, 0, 0], [-PI / 2, 0, 0], kbG);
    const phG = new THREE.Group(); phG.position.set(1.46, -0.375, 0.12); phG.rotation.y = 0.4; rightBank.add(phG);
    add(new THREE.PlaneGeometry(0.06, 0.11), new THREE.MeshBasicMaterial({ color: 0x9fd4ff }), [0, 0, 0], [-PI / 2, 0, 0], phG);
  }
  // clamp fan with spinning blades
  const fanG = new THREE.Group(); fanG.position.set(1.52, 0.09, 0.95); fanG.rotation.y = -PI / 2; rightBank.add(fanG);
  const fanBlades = new THREE.Group(); fanG.add(fanBlades);
  {
    const kf = makeKit(fanG);
    kf.tor(0.07, 0.005, M.steel, 0, 0, 0, 0, 0, 0, 24, 5);
    for (let i = 0; i < 6; i++) kf.bar([0, 0, 0.004], [Math.cos(i / 6 * TAU) * 0.07, Math.sin(i / 6 * TAU) * 0.07, 0.004], 0.0025, M.steel, 4);
    kf.cyl(0.012, 0.012, 0.03, M.black, 0, 0, -0.012, 10, PI / 2, 0, 0);
    kf.flush();
    const kfb = makeKit(fanBlades);
    kfb.cyl(0.014, 0.014, 0.012, M.black, 0, 0, 0.004, 10, PI / 2, 0, 0);
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; kfb.rbox(0.05, 0.022, 0.003, 0.002, M.fin, Math.cos(a) * 0.035, Math.sin(a) * 0.035, 0.004, 0.3, 0, a); }
    kfb.flush();
  }
  // monitors
  mountMonitor(rightBank, scrRefl, 1.32, 0.14, -0.92, 0.05, -0.28, { floorY: -0.40 });
  mountMonitor(rightBank, scrDopp, 1.32, -0.20, -0.92, -0.04, -0.28, { floorY: -0.40 });
  mountMonitor(rightBank, scrNav, 1.72, 0.12, -0.38, 0.04, -0.95, { floorY: -0.40 });
  mountMonitor(rightBank, scrStorm, 1.72, -0.22, -0.38, -0.04, -0.95, { floorY: -0.40 });
  const ovMon = mountMonitor(rightBank, scrWide, 1.58, 0.33, -0.55, 0.55, -0.65, { pole: true });
  const ovPole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 8), M.steel); ovPole.position.set(1.68, 0.4, -0.64); rightBank.add(ovPole);
  const monGlow = isMobile ? null : new THREE.PointLight(0x7fb8ff, 0.5, 2.4, 2);
  if (monGlow) { monGlow.position.set(1.45, 0.1, -0.35); rightBank.add(monGlow); }

  // =====================================================================================
  //  OSCILLOSCOPE + ROOF DETAIL (AC vent, fluorescent fixture, LED strips, switch panel)
  // =====================================================================================
  const scopeGroup = new THREE.Group(); body.add(scopeGroup); scopeGroup.rotation.x = 0.4;
  {
    const ks = makeKit(scopeGroup);
    ks.rbox(0.36, 0.21, 0.24, 0.012, M.scopeBody, 0, 0, 0);
    ks.rbox(0.19, 0.13, 0.012, 0.006, M.black, -0.07, 0.025, 0.121);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) ks.cyl(0.011, 0.011, 0.012, M.black, 0.05 + c * 0.04, 0.07 - r * 0.045, 0.125, 10, PI / 2, 0, 0);
    for (let i = 0; i < 6; i++) ks.rbox(0.02, 0.009, 0.007, 0.003, M.bezel, -0.15 + i * 0.03, -0.065, 0.123);
    for (let c = 0; c < 4; c++) { ks.cyl(0.009, 0.009, 0.015, M.steel, 0.04 + c * 0.045, -0.085, 0.127, 10, PI / 2, 0, 0); ks.sph(0.003, c % 2 ? M.ledGreenS : M.ledAmberS, 0.04 + c * 0.045, -0.06, 0.124); }
    ks.bar([-0.12, 0.1, 0], [-0.12, 0.3, 0], 0.01, M.steel); ks.bar([0.12, 0.1, 0], [0.12, 0.3, 0], 0.01, M.steel);
    ks.tube([[0.085, -0.085, 0.13], [0.1, -0.2, 0.2], [0.04, -0.34, 0.16]], 0.004, M.black, 14, 4);
    ks.tube([[0.04, -0.085, 0.13], [0.0, -0.22, 0.22], [-0.06, -0.36, 0.2]], 0.004, M.wires[1], 14, 4);
    ks.flush();
    add(new THREE.PlaneGeometry(0.17, 0.11), new THREE.MeshBasicMaterial({ map: scrScope.tex }), [-0.07, 0.025, 0.1275], [0, 0, 0], scopeGroup);
  }
  const roofGroup = new THREE.Group(); body.add(roofGroup);
  {
    const kr = makeKit(roofGroup);
    kr.rbox(0.52, 0.1, 0.40, 0.012, M.black, -0.30, -0.06, 0.15);                              // AC vent housing
    for (let i = 0; i < 12; i++) kr.box(0.46, 0.006, 0.012, M.fin, -0.30, -0.113, 0.0 + i * 0.027);
    kr.rbox(0.06, 0.03, 0.06, 0.008, M.black, -0.30, -0.12, 0.38);
    // fluorescent fixture (photo)
    kr.rbox(0.56, 0.04, 0.1, 0.008, M.black, 0.0, -0.1, 0.45, 0, 0.4, 0);
    kr.bar([-0.2, -0.02, 0.5], [-0.2, -0.09, 0.5], 0.008, M.steel); kr.bar([0.2, -0.02, 0.4], [0.2, -0.09, 0.4], 0.008, M.steel);
    // overhead switch panel, hanging camera + coil, grab handle
    kr.rbox(0.46, 0.03, 0.15, 0.01, M.black, 0.2, -0.065, -0.5);
    for (let i = 0; i < 8; i++) {
      const x = 0.03 + (i % 4) * 0.1, z = -0.54 + Math.floor(i / 4) * 0.07;
      kr.rbox(0.025, 0.014, 0.03, 0.004, i === 7 ? M.red : M.sw, x, -0.085, z, i % 2 ? 0.3 : -0.3);
      kr.sph(0.0035, i % 3 ? M.ledGreenS : M.ledRedS, x, -0.082, z + 0.026);
    }
    kr.bar([0.5, -0.03, -0.98], [0.5, -0.12, -0.96], 0.008, M.steel); kr.sph(0.014, M.steel, 0.5, -0.12, -0.96);
    camera(kr, 0.5, -0.17, -0.98, 0, 1.0, 0.3, false);
    kr.coil([0.52, -0.04, -0.93], [0.52, -0.2, -0.93], 0.03, 7, 0.004, M.black, 0);
    kr.tube([[0.52, -0.04, -0.93], [0.4, -0.02, -0.7], [0.2, -0.04, -0.5]], 0.005, M.black, 12, 4);
    kr.rbox(0.07, 0.03, 0.09, 0.01, M.black, -0.4, -0.05, -0.2);
    kr.tor(0.05, 0.007, M.black, 0.75, -0.1, 0.2, PI / 2, 0, 0, 14, 6);
    kr.flush();
    // emissive pieces
    const fix = box(0.52, 0.02, 0.07, M.lightBar, [0.0, -0.125, 0.45], [0, 0.4, 0], roofGroup);
    const lbA = box(0.05, 0.025, 0.9, M.lightBar, [0.45, -0.04, 0.15], [0, 0, 0], roofGroup);
    const lbB = box(0.75, 0.025, 0.04, M.lightBar, [0.75, -0.04, -0.55], [0, 0, 0], roofGroup);
    fix.name = 'fix'; lbA.name = 'lbA'; lbB.name = 'lbB';
  }

  // =====================================================================================
  //  STATIC INTERIOR: dash details, seats, tunnel, floor clutter, cables
  // =====================================================================================
  const K = makeKit(body);
  K.rbox(0.9, 0.012, 0.28, 0.004, M.cloth, -0.1, -0.395, -1.18, 0.12);
  K.box(0.9, 0.003, 0.012, M.cloth, -0.1, -0.388, -1.045, 0.12);
  for (let i = 0; i < 8; i++) K.box(0.4, 0.004, 0.008, M.black, 1.0, -0.397, -1.25 + i * 0.02);
  K.cyl(0.055, 0.055, 0.01, M.black, -0.42, -0.4, -1.0, 16);
  for (let i = -2; i <= 2; i++) K.box(0.1, 0.002, 0.004, M.fin, -0.42, -0.394, -1.0 + i * 0.016);
  K.tor(0.022, 0.012, M.black, -0.42, -0.38, -0.82, PI / 2, 0, 0, 14, 8);
  K.cyl(0.007, 0.007, 0.14, M.black, -0.3, -0.395, -0.78, 8, 0, 0, PI / 2 + 0.3);
  camera(K, -0.12, -0.36, -1.1, 0.15, 1.0);
  K.rbox(0.14, 0.07, 0.09, 0.01, M.black, -0.5, -0.5, -0.95, -0.4);
  for (let i = 0; i < 6; i++) {
    const y0 = -0.5 + (i - 3) * 0.008;
    K.tube([[-0.5, y0, -0.9], [-0.4 + i * 0.01, y0 - 0.12, -0.8 + i * 0.01], [-0.3 + i * 0.03, -0.62 - i * 0.015, -0.7]], 0.004, M.wires[i % 5], 14, 4);
  }
  K.tube([[0.1, -0.45, -1.0], [-0.1, -0.6, -0.95], [-0.35, -0.7, -0.9]], 0.01, M.black, 14, 5);
  K.tube([[0.82, -0.55, -1.12], [1.0, -0.8, -1.0], [1.1, -1.0, -0.8]], 0.018, M.orange, 20, 6);
  K.tube([[0.22, -0.84, -1.18], [0.58, -0.78, -0.95]], 0.012, M.red, 10, 5);
  K.tube([[0.24, -0.86, -1.16], [0.62, -0.82, -0.92]], 0.01, M.yellow, 10, 5);
  // seats
  const racingSeat = (cx, driver, dz) => {
    const cz = (driver ? 0.38 : 0.35) + dz;
    K.rbox(0.5, 0.1, 0.55, 0.045, M.seat, cx, -0.66, cz);
    K.rbox(0.5, 0.74, 0.1, 0.05, M.seat, cx, -0.24, 0.68 + dz, -0.12);
    K.rbox(0.36, 0.18, 0.1, 0.05, M.seat, cx, 0.2, 0.72 + dz, -0.1);
    for (const s of [-1, 1]) {
      K.rbox(0.075, 0.16, 0.5, 0.03, M.seat, cx + s * 0.25, -0.58, cz - 0.02, -0.05);
      K.rbox(0.09, 0.5, 0.16, 0.04, M.seat, cx + s * 0.27, -0.3, 0.62 + dz, -0.12, s * 0.35);
      K.rbox(0.06, 0.18, 0.12, 0.03, M.seat, cx + s * 0.2, 0.2, 0.67 + dz, -0.1, s * 0.5);
      K.box(0.03, 0.42, 0.22, M.alum, cx + s * 0.29, -0.44, 0.56 + dz, -0.12);
      K.box(0.04, 0.05, 0.7, M.alum, cx + s * 0.3, -1.0, 0.4 + dz);
    }
    if (driver) {
      for (const s of [-1, 1]) {
        K.strap([cx + s * 0.13, 0.12, 0.65], [cx + s * 0.04, -0.5, 0.44], 0.05, M.web);
        K.strap([cx + s * 0.28, -0.58, 0.66], [cx + s * 0.05, -0.56, 0.43], 0.05, M.webBlack);
      }
      K.rbox(0.07, 0.025, 0.06, 0.01, M.alum, cx, -0.55, 0.43); K.rbox(0.03, 0.012, 0.03, 0.005, M.red, cx, -0.535, 0.43);
    }
  };
  racingSeat(0, true, 0);
  racingSeat(1.15, false, 0.1);
  K.rbox(0.42, 0.34, 0.12, 0.06, M.pad, 1.15, 0.05, 0.88, -0.15);                               // jacket on operator seat (photo)
  K.cyl(0.05, 0.05, 0.4, M.pad, 1.32, -0.12, 0.86, 10, 0, 0, PI / 2 - 0.3);
  // centre tunnel, shifter, cupholder + bottle
  K.rbox(0.34, 0.24, 1.85, 0.02, M.dash, 0.42, -0.94, -0.2);
  K.rbox(0.3, 0.04, 1.65, 0.01, M.plate, 0.42, -0.8, -0.15);
  K.cyl(0.055, 0.1, 0.08, M.rubber, 0.42, -0.75, -0.55, 12);
  K.bar([0.42, -0.74, -0.55], [0.40, -0.48, -0.5], 0.012, M.steel); K.sph(0.026, M.black, 0.40, -0.46, -0.49);
  K.cyl(0.05, 0.045, 0.05, M.black, 0.42, -0.77, -0.2, 14);
  K.cyl(0.033, 0.033, 0.12, M.water, 0.42, -0.71, -0.2, 16);
  K.cyl(0.0368, 0.0368, 0.055, M.bottleLabel, 0.42, -0.715, -0.2, 16, 0, 0, 0, true);
  K.cyl(0.036, 0.036, 0.15, M.bottle, 0.42, -0.7, -0.2, 16);
  K.cyl(0.013, 0.036, 0.03, M.bottle, 0.42, -0.61, -0.2, 16);
  K.cyl(0.0135, 0.0135, 0.022, M.capBlue, 0.42, -0.585, -0.2, 10);
  K.rbox(0.16, 0.012, 0.22, 0.004, M.rubber, -0.32, -1.04, -0.55, -0.4);
  K.rbox(0.62, 0.01, 0.4, 0.004, M.rubber, 0.0, -1.045, -0.62);
  // floor clutter: hard case, cable tangle
  K.rbox(0.45, 0.2, 0.3, 0.02, M.black, 0.82, -0.95, 0.15);
  for (const z of [0.05, 0.25]) K.rbox(0.03, 0.04, 0.03, 0.006, M.yellow, 0.82, -0.84, z);
  K.rbox(0.12, 0.03, 0.04, 0.008, M.steel, 0.82, -0.84, 0.15);
  K.tube([[0.9, -1.0, -0.2], [1.0, -1.04, -0.45], [0.8, -1.04, -0.7], [0.6, -1.04, -0.9]], 0.01, M.black, 20, 5);
  K.tube([[0.7, -1.04, -0.1], [0.55, -1.05, -0.4], [0.7, -1.05, -0.8]], 0.007, M.wires[1], 16, 4);
  // rear wall rack + conduit
  K.rbox(0.5, 0.26, 0.12, 0.01, M.fin, 0.2, -0.1, 1.3);
  for (let i = 0; i < 6; i++) K.sph(0.006, i % 3 ? M.ledGreenS : M.ledRedS, 0.0 + i * 0.07, -0.02, 1.235);
  K.tube([[0.0, -0.22, 1.28], [-0.15, -0.5, 1.3], [-0.2, -0.9, 1.2]], 0.014, M.rib, 14, 6);
  K.flush();

  // pedals
  const mkPedal = (x, w, h) => {
    const p = new THREE.Group(); p.position.set(x, -0.9, -0.62); body.add(p);
    const kp = makeKit(p); kp.bar([0, 0, 0], [0, 0.1, 0.1], 0.01, M.steel, 6); kp.flush();
    const padG = new THREE.Group(); padG.position.set(0, -0.02, -0.01); padG.rotation.x = -0.6; p.add(padG);
    const kq = makeKit(padG);
    kq.rbox(w, h, 0.02, 0.006, M.rubber, 0, 0, 0);
    for (let i = -2; i <= 2; i++) kq.box(w * 0.9, 0.006, 0.006, M.black, 0, i * h * 0.17, 0.012);
    kq.flush();
    return p;
  };
  const pedalBrake = mkPedal(-0.12, 0.13, 0.07);
  const pedalGas = mkPedal(0.12, 0.07, 0.15);

  // ---- lights / state ----
  const lamp = new THREE.PointLight(0xdceeff, 0, 4.0, 2); lamp.position.set(0.6, 0.42, -0.2); group.add(lamp);
  const smooth = { rpm: 0, speed: 0 }, hyd = { p: 0.1 };
  let time = 0, odo = 12847.3, lcdText = '', lcdTimer = 0;
  const needleAngle = (f) => (120 - 240 * clamp(f, 0, 1)) * PI / 180;

  // =====================================================================================
  //  FIT
  // =====================================================================================
  const clearGroup = (grp) => {
    while (grp.children.length) { const ch = grp.children[0]; grp.remove(ch); ch.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  };
  const lp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  function rebuildSide(grp, x, s, roofY) {
    clearGroup(grp);
    const k = makeKit(grp), ix = x + s * 0.02;
    const a0 = [x, -0.4, -1.28], a1 = [ix, roofY, -1.0], b0 = [ix, -0.4, 0.62], b1 = [ix, roofY, 0.62];
    const c0 = [ix, -0.4, 1.28], c1 = [ix, roofY, 1.28], r0 = [ix, roofY, -1.0], r1 = [ix, roofY, 1.4];
    k.bar(a0, a1, 0.045, M.cage, 10); k.bar(lp(a0, a1, 0.25), lp(a0, a1, 0.62), 0.062, M.pad, 10);
    k.bar(b0, b1, 0.045, M.cage, 10); k.bar(lp(b0, b1, 0.5), lp(b0, b1, 0.95), 0.06, M.pad, 10);
    k.bar(c0, c1, 0.045, M.cage, 10);
    k.bar(r0, r1, 0.04, M.cage, 10); k.bar(lp(r0, r1, 0.12), lp(r0, r1, 0.4), 0.056, M.pad, 10);
    k.bar([x + s * 0.03, -0.3, -1.12], [x + s * 0.03, -0.3, 0.62], 0.02, M.cage, 8);
    for (const z of [-1.2, 0.62]) {
      k.rbox(0.14, 0.025, 0.14, 0.008, M.steel, x + s * 0.04, -0.395, z);
      for (const bx of [-0.05, 0.05]) for (const bz of [-0.05, 0.05]) k.cyl(0.01, 0.01, 0.012, M.alum, x + s * 0.04 + bx, -0.38, z + bz, 6);
    }
    if (s > 0) {
      for (let i = 0; i < 18; i++) {
        const t = i / 17, y = lerp(0.35, -0.2, t), sag = Math.sin(t * PI) * 0.04;
        k.tor(0.012, 0.0035, M.steel, ix + 0.03 + sag, y, -1.1, 0, i % 2 ? PI / 2 : 0, 0, 10, 5);
      }
      k.rbox(0.03, 0.03, 0.03, 0.006, M.steel, ix + 0.03, 0.36, -1.1);
      k.rbox(0.07, 0.12, 0.1, 0.01, M.red, x + 0.07, -0.2, -1.0); k.rbox(0.02, 0.17, 0.15, 0.005, M.black, x + 0.115, -0.2, -1.0);
      const ex = x + 0.12;
      k.cyl(0.045, 0.045, 0.3, M.extinguisher, ex, -0.52, 0.42, 16);
      k.cyl(0.02, 0.03, 0.04, M.chrome, ex, -0.35, 0.42, 10); k.rbox(0.03, 0.02, 0.03, 0.006, M.black, ex, -0.32, 0.42);
      k.tube([[ex, -0.33, 0.42], [ex + 0.07, -0.38, 0.35], [ex + 0.06, -0.55, 0.3]], 0.008, M.black, 12, 5);
      for (const y of [-0.45, -0.6]) k.cyl(0.049, 0.049, 0.016, M.black, ex, y, 0.42, 16);
    } else {
      k.tube([[x - 0.06, roofY, 0.6], [x - 0.08, -0.2, 0.62], [x - 0.06, -1.0, 0.6]], 0.03, M.rib, 24, 8);
      k.tube([[x - 0.1, roofY - 0.05, 0.55], [x - 0.12, -0.3, 0.58], [x - 0.1, -1.0, 0.5]], 0.012, M.orange, 20, 6);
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
    roofGroup.position.y = c.roof;
    wallL.position.x = l; wallR.position.x = r; sillL.position.x = l; sillR.position.x = r;
    armL.position.x = l + 0.03; handleL.position.x = l + 0.045;
    const wsH = Math.hypot(c.roof + 0.40, 0.28);
    windshield.position.set(cx, (c.roof - 0.40) * 0.5, -1.14);
    windshield.rotation.x = Math.atan2(0.28, c.roof + 0.40);
    windshield.scale.set(w, wsH, 1);
    const sideH = Math.max(0.2, c.roof + 0.40);
    winL.position.set(l, -0.40 + sideH * 0.5, 0.10); winL.scale.y = sideH;
    winR.position.set(r, -0.40 + sideH * 0.5, 0.10); winR.scale.y = sideH;
    mirror.position.x = Math.min(0.2, cx * 0.3 + 0.25);
    mirror.position.y = Math.min(0, c.roof - 0.55);
    leftWall.position.x = l;
    rightBank.position.x = clamp(r - 1.85, -0.45, 0.8);
    const ovY = Math.min(0.33, c.roof - 0.2); ovMon.position.y = ovY;
    const poleBase = ovY + 0.1, poleH = Math.max(0.05, c.roof - poleBase);
    ovPole.scale.y = poleH; ovPole.position.y = poleBase + poleH / 2;
    scopeGroup.position.set(Math.max(l + 0.26, -0.38), c.roof - 0.2, -0.35);
    lamp.position.y = c.roof - 0.15;
    rebuildSide(pillarL, l, 1, c.roof); rebuildSide(pillarR, r, -1, c.roof);
    fitKey = keyOf(c);
  }
  function show(on, c) {
    body.visible = on;
    if (on && c) { group.position.set(...c.eye); if (keyOf(c) !== fitKey) fit(c); }
    if (!on) { lamp.intensity = 0; if (monGlow) monGlow.intensity = 0; }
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

    const back = eng ? 0.14 + 0.5 * s.night : 0.04 + 0.1 * s.night;
    for (const m of dialMats) m.emissiveIntensity = back;
    lampMats.oil.emissiveIntensity = eng ? 0 : 2; lampMats.batt.emissiveIntensity = eng ? 0 : 2;
    lampMats.check.emissiveIntensity = s.health < 0.35 ? 2 : 0;
    lampMats.brake.emissiveIntensity = s.brake > 0.5 ? 2 : 0;
    lampMats.fuel.emissiveIntensity = s.fuel < 0.15 ? 2 : 0;
    pedalGas.rotation.x = lerp(pedalGas.rotation.x, -s.throttle * 0.3, 1 - Math.exp(-18 * dt));
    pedalBrake.rotation.x = lerp(pedalBrake.rotation.x, -s.brake * 0.3, 1 - Math.exp(-18 * dt));

    leverPivots.forEach(({ p, rest }, i) => {
      let target = rest;
      if (s.deployAvailable) {
        if (s.deploy === 'deployed') target = -0.42;
        else if (s.deploy === 'deploying') target = -0.2 + Math.sin(time * 6 + i) * 0.12;
        else if (s.deploy === 'retracting') target = 0.25 + Math.sin(time * 6 + i) * 0.1;
      }
      p.rotation.x = lerp(p.rotation.x, target, 1 - Math.exp(-10 * dt));
    });
    // hydraulic pressure follows the rig state
    const hydT = !s.deployAvailable ? 0.08 : s.deploy === 'deployed' ? 0.78 : s.deploy === 'deploying' ? 0.55 + Math.sin(time * 7) * 0.1
      : s.deploy === 'retracting' ? 0.35 + Math.sin(time * 7) * 0.08 : 0.12;
    hyd.p = lerp(hyd.p, hydT, 1 - Math.exp(-4 * dt));
    hydNeedles[0].rotation.z = needleAngle(hyd.p); hydNeedles[1].rotation.z = needleAngle(hyd.p * 0.8 + 0.05);
    fanBlades.rotation.z -= dt * 16;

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
        case 'wiper': on = s.wiper !== 'off'; led = s.wiper === 'auto' ? M.ledOn : s.wiper === 'single' ? M.ledAmber : M.ledRed; break;
        case 'pov': on = true; led = M.ledOn; break;
      }
      t.pivot.rotation.x = on ? -0.45 : 0.45; t.led.material = led;
    });
    wiperStalk.rotation.z = s.wiper === 'auto' ? 0.22 : s.wiper === 'single' ? 0.11 : 0;
    wsWiperPivot.rotation.z = -(s.wiperAngle || 0) * PI / 180;
    if (wsDropsTex) wsDropsTex.needsUpdate = true;
    if (wsDustMesh && wsDustTex) {
      const dustOn = isDustActive ? isDustActive() : false;
      wsDustMesh.visible = dustOn; if (dustOn) wsDustTex.needsUpdate = true;
    }
    const fogOp = getDustFogOpacity ? getDustFogOpacity() : 0;
    wsFogMesh.visible = fogOp > 0.005; wsFogMat.opacity = fogOp;
    if (wsCrackMesh && wsCrackTex) { const on = !!s.crackActive; wsCrackMesh.visible = on; if (on) wsCrackTex.needsUpdate = true; }
    lamp.intensity = 0.35 + 0.85 * s.night;
    if (monGlow) monGlow.intensity = 0.35 + 0.5 * s.night;
    for (const m of [roofGroup.getObjectByName('fix'), roofGroup.getObjectByName('lbA'), roofGroup.getObjectByName('lbB')]) if (m) m.material.emissiveIntensity = s.lights || s.night > 0.3 ? 1.6 : 0.9;

    // odometer LCD
    odo += smooth.speed * dt * 0.12; lcdTimer += dt;
    if (lcdTimer > 0.12) {
      lcdTimer = 0;
      const txt = eng ? odo.toFixed(1).padStart(8, '0') : '--------';
      if (txt !== lcdText) { lcdText = txt; drawLcd(txt); }
    }

    // ---- LIVE RADAR DATA -> screens ----
    const R = getRadar();
    D.R = R; D.s = s; D.time = time; D.speed = smooth.speed; D.rpm = smooth.rpm;
    D.snap = R && R.getSnapshot ? R.getSnapshot() : null;
    D.wx.valid = false;
    if (D.snap && R.sampleWeather) {
      const w = R.sampleWeather(D.snap.vehicle.x, D.snap.vehicle.z);
      if (w) { D.wx.cloud = w.cloud; D.wx.wind = w.wind; D.wx.u = w.u; D.wx.v = w.v; D.wx.valid = true; }
    }
    for (const sc of screens) { sc.acc += dt; if (sc.acc >= REFRESH) { sc.acc = 0; redraw(sc); } }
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
    mirrorCam.position.copy(_mPos); mirrorCam.up.copy(_mUp); mirrorCam.lookAt(_mLook); mirrorCam.updateMatrixWorld(true);
    const prevTarget = renderer.getRenderTarget();
    body.visible = false;
    renderer.setRenderTarget(mirrorRT); renderer.render(scene, mirrorCam); renderer.setRenderTarget(prevTarget);
    body.visible = true;
  }

  const pick = (raycaster) => {
    if (!body.visible) return null;
    const h = raycaster.intersectObjects(clickables, false)[0];
    return h ? h.object.userData.action : null;
  };
  return { group, show, update, fit, pick, renderMirror };
}