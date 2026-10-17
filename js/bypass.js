import * as THREE from 'three';

export function createBypassKit(deps) {
  const { BYPASS, bWorld, bAxis, bSign, bypassGroup, deckSurfaceY, colliders, roadKit, createBatcher,
    addBypassPierAt, addBypassBarrierSegment, lampPoleMaterial, lampGlowMaterial, ringHalf } = deps;
  const PI = Math.PI, _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1);
  const M = (x, y, z, rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_e.set(rx, ry, rz)), _one);
  const mat = (color, metalness = 0.1, roughness = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const slabMat = mat(0x8d8d87, 0.05, 0.9), fasciaMat = mat(0x9c9c95, 0.05, 0.88), underMat = mat(0x6b6b66, 0.05, 0.95),
    wallMat = mat(0x9a9890, 0.05, 0.9), jointMat = mat(0x1b1d1f, 0.6, 0.5), darkMat = mat(0x23282c, 0.7, 0.45), galv = mat(0xb2b9be, 0.85, 0.32),
    reflAmber = mat(0xffb000, 0.2, 0.4, { emissive: 0xff8a00, emissiveIntensity: 0.6 }), reflWhite = mat(0xf5f5f0, 0.2, 0.4, { emissive: 0xdddddd, emissiveIntensity: 0.35 }),
    barrierMat = deps.barrierMat, barrierCapMat = deps.barrierCapMat;
  const barrierParts = [[0.5, 0.62, 0.25, barrierMat], [0.36, 0.4, 0.68, barrierMat], [0.14, 0.26, 0.93, barrierCapMat]];

  function bellyGeometry(len, topW, botW, h) {
    const sh = new THREE.Shape();
    sh.moveTo(-topW / 2, 0); sh.lineTo(topW / 2, 0); sh.lineTo(botW / 2, -h); sh.lineTo(-botW / 2, -h); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false, steps: 1 });
    g.rotateY(-PI / 2); g.translate(len / 2, 0, 0);
    return g;
  }
  function lamp(b, x, y, z, s) {
    b.add(new THREE.BoxGeometry(0.4, 0.5, 0.4), lampPoleMaterial, M(x, y + 0.25, z));
    b.add(new THREE.CylinderGeometry(0.09, 0.14, 8.4, 8), lampPoleMaterial, M(x, y + 4.2, z));
    b.add(new THREE.BoxGeometry(0.12, 0.12, 2.8), lampPoleMaterial, M(x, y + 8.45, z - s * 1.4));
    b.add(new THREE.BoxGeometry(0.5, 0.18, 1.0), darkMat, M(x, y + 8.35, z - s * 2.8));
    b.add(new THREE.BoxGeometry(0.42, 0.03, 0.9), lampGlowMaterial, M(x, y + 8.25, z - s * 2.8));
  }

  function buildDeckSide(side) {
    const axis = bAxis(side), len = BYPASS.uMax - BYPASS.uMin, uMid = (BYPASS.uMin + BYPASS.uMax) / 2;
    const rampUs = [...BYPASS.rampUs].sort((a, b) => a - b), W = BYPASS.width, topY = deckSurfaceY;
    const c = bWorld(side, uMid, 0);
    const g = new THREE.Group(); g.position.set(c.x, 0, c.z); g.rotation.y = axis === 'x' ? 0 : -PI / 2; bypassGroup.add(g);
    const B = createBatcher(g, true);
    const box = (w, h, d, m, x, y, z) => B.add(new THREE.BoxGeometry(w, h, d), m, M(x, y, z));
    const slabBottom = topY - 0.05 - 0.7;

    box(len, 0.7, W, slabMat, 0, topY - 0.05 - 0.35, 0);
    B.add(bellyGeometry(len, 10.4, 5.0, 0.85), underMat, M(0, slabBottom, 0));
    for (const s of [-1, 1]) box(len, 0.9, 0.5, fasciaMat, 0, topY - 0.05 - 0.45, s * (W / 2 - 0.25));
    for (const u of [BYPASS.uMin, BYPASS.uMax]) box(0.6, 1.1, W, barrierMat, u - uMid, topY + 0.55, 0);

    const deckRoad = new THREE.Mesh(roadKit.ribbonGeometry([{ x: -len / 2, y: topY, z: 0 }, { x: len / 2, y: topY, z: 0 }], W), roadKit.roadMaterial(W, 'deck'));
    deckRoad.receiveShadow = true; g.add(deckRoad);

    for (let u = BYPASS.uMin + 20; u < BYPASS.uMax; u += BYPASS.pierSpacing) {
      box(0.3, 0.04, W, jointMat, u - uMid, topY + 0.02, 0);
      if (rampUs.some(r => Math.abs(u - r) < 24)) continue;
      const p = bWorld(side, u, 0);
      addBypassPierAt(p.x, p.z, topY, axis === 'x' ? 'z' : 'x');
    }

    const rotY = axis === 'x' ? 0 : PI / 2, gap = 18;
    for (const es of [-1, 1]) {
      let start = BYPASS.uMin;
      const put = (a, b) => { if (b - a > 0.5) { const p = bWorld(side, (a + b) / 2, es * W / 2); addBypassBarrierSegment(p.x, topY, p.z, b - a, rotY); } };
      if (es === -1) for (const ru of rampUs) { put(start, ru - gap / 2); start = ru + gap / 2; }
      put(start, BYPASS.uMax);
    }
    const reflGeo = new THREE.BoxGeometry(0.25, 0.12, 0.03);
    for (let u = BYPASS.uMin + 12; u < BYPASS.uMax; u += 24) {
      if (rampUs.some(r => Math.abs(u - r) < 11)) continue;
      B.add(reflGeo, reflAmber, M(u - uMid, topY + 0.68, -(W / 2 - 0.2 - 0.03)));
      B.add(reflGeo, reflWhite, M(u - uMid, topY + 0.68, W / 2 - 0.2 - 0.03));
    }

    let li = 0;
    for (let u = BYPASS.uMin + 42; u < BYPASS.uMax - 30; u += 42) {
      const s = li++ % 2 === 0 ? 1 : -1;
      lamp(B, u - uMid, topY, s * (W / 2 - 0.55), s);
    }

    const innerZ = axis === 'z' ? bSign(side) : -bSign(side);
    const gl = [];
    rampUs.forEach((ru, i) => {
      const dest = ru < 1100 ? 'MAIN CITY' : 'NORTH CITY';
      gl.push({ u: ru - 300, plus: { n: i + 1, dest } });
      gl.push({ u: ru + 300, minus: { n: rampUs.length - i, dest } });
    });
    gl.sort((a, b) => a.u - b.u);
    const merged = [];
    for (const e of gl) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(e.u - last.u) < 80) { last.u = (last.u + e.u) / 2; Object.assign(last, { plus: last.plus || e.plus, minus: last.minus || e.minus }); }
      else merged.push({ ...e });
    }
    for (const e of merged) {
      if (e.u < BYPASS.uMin + 30 || e.u > BYPASS.uMax - 30) continue;
      const lx = e.u - uMid;
      for (const s of [-1, 1]) B.add(new THREE.CylinderGeometry(0.17, 0.22, 8.6, 10), galv, M(lx, topY - 1.0 + 4.3, s * (W / 2 + 0.55)));
      box(0.5, 0.6, W + 1.4, galv, lx, topY + 7.0, 0);
      const panel = (info, z, facePlus) => {
        if (!info) return;
        const exitRight = facePlus ? innerZ > 0 : innerZ < 0;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 2.0), roadKit.signMaterial('EXIT ' + info.n, info.dest, '300 m', exitRight ? 1 : -1));
        m.position.set(lx + (facePlus ? -0.35 : 0.35), topY + 5.9, z);
        m.rotation.y = facePlus ? -PI / 2 : PI / 2;
        g.add(m);
        box(0.1, 2.1, 4.9, galv, lx + (facePlus ? -0.29 : 0.29), topY + 5.9, z);
      };
      panel(e.plus, 3.0, true);
      panel(e.minus, -3.0, false);
    }

    for (const sgn of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W - 1, 1.3), roadKit.hazardMaterial);
      m.position.set(sgn * (len / 2 - 0.35), topY + 0.8, 0);
      m.rotation.y = sgn > 0 ? -PI / 2 : PI / 2;
      g.add(m);
    }
    B.flush();
  }

  function buildRampSide(side, rampU) {
    const axis = bAxis(side), depth = BYPASS.rampDepth, bottomY = BYPASS.rampBottomY, topY = deckSurfaceY, rise = topY - bottomY, W = BYPASS.width;
    const F = bWorld(side, rampU, -depth), T = bWorld(side, rampU, 0);
    const dx = (T.x - F.x) / depth, dz = (T.z - F.z) / depth, yaw = Math.atan2(-dz, dx);
    const Ls = Math.hypot(depth, rise), pitch = Math.atan2(rise, depth);
    const surf = x => bottomY + rise * x / depth;
    const W2 = (x, zl) => ({ x: F.x + dx * x - dz * zl, z: F.z + dz * x + dx * zl });
    const g = new THREE.Group(); g.position.set(F.x, 0, F.z); g.rotation.y = yaw; bypassGroup.add(g);
    const s = new THREE.Group(); s.position.y = bottomY; s.rotation.z = pitch; g.add(s);
    const B = createBatcher(s, true), B2 = createBatcher(g, true);

    const yf = x => surf(x) - 0.75;
    const x0 = (1.0 - bottomY) / rise * depth, xEnd = (4.8 + 0.75 - bottomY) / rise * depth, yfEnd = yf(xEnd);
    const xs0 = xEnd / Math.cos(pitch);

    B.add(new THREE.BoxGeometry(Ls, 0.7, W), slabMat, M(Ls / 2, -0.4, 0));
    for (const sg of [-1, 1]) B.add(new THREE.BoxGeometry(Ls, 0.8, 0.45), fasciaMat, M(Ls / 2, -0.45, sg * (W / 2 - 0.22)));
    const bl = Ls - xs0;
    B.add(bellyGeometry(bl, 10.4, 5.0, 0.85), underMat, M(xs0 + bl / 2, -0.75, 0));
    const railLen = Ls - 10;
    for (const sg of [-1, 1]) for (const [h, w, yo, m] of barrierParts) B.add(new THREE.BoxGeometry(railLen, h, w), m, M(railLen / 2, yo, sg * W / 2));

    const xr = 4 / Math.cos(pitch);
    const road = new THREE.Mesh(roadKit.ribbonGeometry([{ x: xr, y: 0, z: 0 }, { x: Ls, y: 0, z: 0 }], W), roadKit.roadMaterial(W, 'deck'));
    road.receiveShadow = true; s.add(road);

    const shape = new THREE.Shape();
    shape.moveTo(x0, 0); shape.lineTo(xEnd, 0); shape.lineTo(xEnd, yfEnd); shape.lineTo(x0, yf(x0)); shape.closePath();
    const wallGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false });
    B2.add(wallGeo, wallMat, M(0, 0, W / 2));
    B2.add(wallGeo, wallMat, M(0, 0, -(W / 2 + 0.5)));
    // The side retaining walls already support the ramp. A full-width end
    // block here crossed the roadway and made the ramp exit look/feel blocked.
    for (let x = x0; x <= xEnd; x += 2.5) for (const sg of [-1, 1]) {
      const p = W2(x, sg * (W / 2 + 0.3)); colliders.push({ x: p.x, z: p.z, radius: 0.3, topY: yf(x) });
    }
    let li = 0;
    for (let x = 60; x < depth - 40; x += 50) { const sg = li++ % 2 === 0 ? 1 : -1; lamp(B2, x, surf(x), sg * (W / 2 - 0.55), sg); }

    for (let i = 0; i < 9; i++) {
      const t = (i + 0.5) / 9, xh = depth * t;
      if (xh < xEnd + 12) continue;
      const p = bWorld(side, rampU, -depth + depth * t);
      // Keep ramp supports clear of the widened driving surface. The wider
      // cap still bridges the support columns beneath the ramp.
      addBypassPierAt(p.x, p.z, surf(xh) - 0.2, axis, W / 2 + 2.2);
    }

    const flareR = 14, N = 10;
    for (const sg of [-1, 1]) {
      const ox = ringHalf + flareR, oz = W / 2 + flareR;
      const pos = [ringHalf, 0.07, sg * 6], uv = [sg * 6 / 10, ringHalf / 10], idx = [];
      for (let k = 0; k <= N; k++) {
        const a = -PI / 2 - k * (PI / 2) / N, px = ox + flareR * Math.cos(a), pz = sg * (oz + flareR * Math.sin(a));
        pos.push(px, 0.07, pz); uv.push(pz / 10, px / 10);
        if (k > 0) idx.push(0, k, k + 1);
      }
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      fg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      fg.setIndex(idx); fg.computeVertexNormals();
      const fm = new THREE.Mesh(fg, roadKit.plainAsphalt); fm.receiveShadow = true; g.add(fm);
    }
    B.flush(); B2.flush();
    return { side, rampU, bottomWorld: F };
  }

  return { buildDeckSide, buildRampSide };
}
