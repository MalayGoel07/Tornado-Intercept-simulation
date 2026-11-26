import * as THREE from 'three';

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

function dialTexture(max, label, redFrom = 0.85, step = 10) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#0b0d0e'; g.fillRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, n = Math.round(max / step);
    for (let i = 0; i <= n; i++) {
      const f = i / n, a = (-120 + f * 240) * PI / 180, red = f >= redFrom;
      const r0 = 92, r1 = i % 2 === 0 ? 112 : 120;
      g.strokeStyle = red ? '#ff5a4a' : '#e8e5d8'; g.lineWidth = i % 2 === 0 ? 4 : 2;
      g.beginPath(); g.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0); g.lineTo(cx + Math.sin(a) * (r1 + 8), cy - Math.cos(a) * (r1 + 8)); g.stroke();
      if (i % 2 === 0) {
        g.fillStyle = red ? '#ff5a4a' : '#e8e5d8'; g.font = 'bold 22px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(Math.round(f * max)), cx + Math.sin(a) * 70, cy - Math.cos(a) * 70);
      }
    }
    g.fillStyle = '#ffb52e'; g.font = 'bold 20px Arial'; g.textAlign = 'center'; g.fillText(label, cx, cy + 62);
  });
}

export function createRadarCockpit({ minimapCanvas = null, isMobile = false, dropsCanvas = null, dustCanvas = null, crackCanvas = null, getDustFogOpacity = null, isDustActive = null } = {}) {
  const group = new THREE.Group(); group.name = 'radarCockpit';
  const body = new THREE.Group(); group.add(body); body.visible = false;
  const rnd = seeded(9104);

  // ---- procedural industrial textures ----
  const plateTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#252b30'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 2) {
      g.fillStyle = `rgba(255,255,255,${0.015 + rnd() * 0.03})`; g.fillRect(x, 0, 1, h);
      if (rnd() < 0.35) { g.fillStyle = `rgba(0,0,0,${0.04 + rnd() * 0.05})`; g.fillRect(x + 1, 0, 1, h); }
    }
    for (let i = 0; i < 32; i++) {
      const x = rnd() * w, y = rnd() * h, l = 6 + rnd() * 18;
      g.strokeStyle = `rgba(190,200,210,${0.07 + rnd() * 0.12})`; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (rnd() - 0.5) * 5); g.stroke();
    }
  });
  const dashTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#14181b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) {
      g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${rnd() * 0.04})` : `rgba(0,0,0,${rnd() * 0.15})`;
      g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
    }
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2; g.strokeRect(4, 4, w - 8, h - 8);
  }, true);
  const floorTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#15191d'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) {
      g.save(); g.translate(x + 8, y + 8); g.rotate(((x + y) / 16) % 2 ? 0.785 : -0.785);
      g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(-5, -1.5, 10, 3);
      g.restore();
    }
  }, true);
  floorTex.repeat.set(4, 4);
  const seatTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#1c2024'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      g.fillStyle = ((x + y) / 4) % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.22)'; g.fillRect(x, y, 4, 4);
    }
  }, true);
  const rubberTex = canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#0c0e10'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.07)';
    for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 2);
  }, true);

  const M = {
    dash: mat(0xffffff, 0.15, 0.85, { map: dashTex }), top: mat(0x101316, 0.08, 0.96, { map: dashTex }),
    plate: mat(0xffffff, 0.55, 0.48, { map: plateTex }), steel: mat(0x9aa2a8, 0.9, 0.26),
    rubber: mat(0xffffff, 0.05, 0.95, { map: rubberTex }), floor: mat(0xffffff, 0.35, 0.78, { map: floorTex }),
    wheel: mat(0x282926, 0.12, 0.78), seat: mat(0xffffff, 0.0, 0.92, { map: seatTex }),
    liner: mat(0x0b0d0f, 0, 1), red: mat(0xb01820, 0.3, 0.5), black: mat(0x060708, 0.45, 0.55),
    sw: mat(0xb8bec4, 0.92, 0.22), yellow: mat(0xe0b62d, 0.25, 0.45),
    glass: new THREE.MeshStandardMaterial({ color: 0x8fb8cc, metalness: 0.15, roughness: 0.08, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }),
    lightBar: mat(0xeef6ff, 0, 0.2, { emissive: 0xd8ecff, emissiveIntensity: 1.6 }),
    ledOff: mat(0x222222, 0, 0.5), ledOn: mat(0x4dff88, 0, 0.4, { emissive: 0x4dff88, emissiveIntensity: 2 }),
    ledRed: mat(0xff3b2e, 0, 0.4, { emissive: 0xff3b2e, emissiveIntensity: 2 }),
    ledAmber: mat(0xffb52e, 0, 0.4, { emissive: 0xffb52e, emissiveIntensity: 2 }),
  };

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

  // ---- enclosed command cab shell (extended rear operations bay, no rear glass) ----
  const dashBody = box(1, 0.44, 0.64, M.dash, [0, -0.62, -1.0]);
  const dashTop = box(1, 0.03, 0.66, M.top, [0, -0.415, -1.0]);
  const dashLip = box(1, 0.05, 0.14, M.black, [0, -0.40, -1.28]);
  const firewall = box(1, 0.72, 0.08, M.liner, [0, -0.74, -1.28]);
  const wallL = box(0.08, 0.72, 2.74, M.dash, [0, -0.73, 0.07]);
  const wallR = box(0.08, 0.72, 2.74, M.dash, [0, -0.73, 0.07]);
  const sillL = box(0.11, 0.05, 2.74, M.top, [0, -0.40, 0.07]);
  const sillR = box(0.11, 0.05, 2.74, M.top, [0, -0.40, 0.07]);
  const rearWall = box(1, 1, 0.08, M.liner, [0, -0.25, 1.38]);
  const rearTrim = box(1, 0.05, 0.10, M.dash, [0, -0.39, 1.35]);
  const roof = box(1, 0.06, 2.52, M.liner, [0, 0.55, 0.18]);
  const floor = box(1, 0.06, 2.82, M.floor, [0, -1.08, 0.09]);
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), M.glass); windshield.renderOrder = 6; body.add(windshield);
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
  const wsWiperPivot = new THREE.Group(); wsWiperPivot.position.set(0.46, -0.48, -0.012);
  box(0.76, 0.012, 0.012, M.black, [-0.38, 0, 0], [0, 0, 0], wsWiperPivot);
  box(0.54, 0.018, 0.018, M.rubber, [-0.46, 0.01, -0.004], [0, 0, 0], wsWiperPivot);
  add(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 10), M.steel, [0, 0, 0], [PI / 2, 0, 0], wsWiperPivot);
  windshield.add(wsWiperPivot);
  const winL = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1), M.glass); winL.rotation.y = PI / 2; body.add(winL);
  const winR = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1), M.glass); winR.rotation.y = -PI / 2; body.add(winR);
  const pillarL = new THREE.Group(), pillarR = new THREE.Group(); body.add(pillarL, pillarR);

  // ---- working rearview mirror ----
  const mirrorRT = new THREE.WebGLRenderTarget(isMobile ? 256 : 512, isMobile ? 80 : 160, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  mirrorRT.texture.wrapS = THREE.RepeatWrapping; mirrorRT.texture.repeat.x = -1; mirrorRT.texture.offset.x = 1;
  const mirrorCam = new THREE.PerspectiveCamera(50, 0.31 / 0.075, 0.35, 900);
  const mirror = new THREE.Group(); body.add(mirror);
  rod([0, 0.48, -1.1], [0, 0.34, -1.08], 0.012, M.black, mirror);
  box(0.35, 0.105, 0.032, M.black, [0, 0.3, -1.08], [0, 0, 0], mirror);
  box(0.328, 0.088, 0.012, M.plate, [0, 0.3, -1.072], [0, 0, 0], mirror);
  const mirrorGlass = add(new THREE.PlaneGeometry(0.31, 0.075), new THREE.MeshBasicMaterial({ map: mirrorRT.texture }), [0, 0.3, -1.059], [0, 0, 0], mirror);

  // ---- overhead LED work lightbars (like DOW/RaXPol cab photo) ----
  const lightBarA = box(0.05, 0.025, 0.9, M.lightBar, [0.45, 0.48, 0.15]);
  const lightBarB = box(0.75, 0.025, 0.04, M.lightBar, [0.75, 0.48, -0.55]);

  // ---- steering wheel, column, wiper stalk, gauges ----
  const wheelTilt = new THREE.Group(); wheelTilt.position.set(0, -0.3, -0.62); wheelTilt.rotation.x = -0.55; body.add(wheelTilt);
  const wheelPivot = new THREE.Group(); wheelTilt.add(wheelPivot);
  add(new THREE.TorusGeometry(0.19, 0.022, 10, 36), M.wheel, [0, 0, 0], [0, 0, 0], wheelPivot);
  add(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 16), M.wheel, [0, 0, 0.01], [PI / 2, 0, 0], wheelPivot);
  for (const a of [PI / 2, PI * 0.83, PI * 0.17]) rod([0, 0, 0.01], [Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0.01], 0.014, M.wheel, wheelPivot);
  box(0.08, 0.06, 0.02, M.black, [0, -0.01, 0.032], [0, 0, 0], wheelPivot);
  box(0.03, 0.012, 0.008, M.yellow, [0, -0.01, 0.044], [0, 0, 0], wheelPivot);
  rod([0, -0.3, -0.62], [0, -0.58, -0.93], 0.045, M.black);
  rod([-0.05, -0.35, -0.68], [-0.21, -0.32, -0.66], 0.009, M.black);
  const wiperStalk = new THREE.Group(); wiperStalk.position.set(0.05, -0.35, -0.68); body.add(wiperStalk);
  rod([0, 0, 0], [0.16, 0.03, 0.02], 0.009, M.black, wiperStalk);
  add(new THREE.CylinderGeometry(0.013, 0.013, 0.03, 8), M.steel, [0.16, 0.03, 0.02], [0, 0, PI / 2], wiperStalk);
  box(0.3, 0.14, 0.2, M.black, [0, -0.46, -0.78], [-0.4, 0, 0]);

  const binn = new THREE.Group(); binn.position.set(0, -0.36, -0.93); binn.rotation.x = -0.45; body.add(binn);
  box(0.62, 0.22, 0.05, M.black, [0, 0, -0.03], [0, 0, 0], binn);
  box(0.64, 0.025, 0.14, M.top, [0, 0.12, 0.02], [0, 0, 0], binn);
  const mkGauge = (x, y, r, tex, parent) => {
    const g = new THREE.Group(); g.position.set(x, y, 0); parent.add(g);
    add(new THREE.TorusGeometry(r, 0.008, 8, 24), M.steel, [0, 0, 0.005], [0, 0, 0], g);
    add(new THREE.CircleGeometry(r, 28), mat(0xffffff, 0, 0.6, { map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35 }), [0, 0, 0.002], [0, 0, 0], g);
    const needle = new THREE.Group(); needle.position.z = 0.012; g.add(needle);
    box(0.006, r * 0.78, 0.004, M.red, [0, r * 0.35, 0], [0, 0, 0], needle);
    add(new THREE.CircleGeometry(0.012, 10), M.steel, [0, 0, 0], [0, 0, 0], needle);
    return needle;
  };
  const needleSpeed = mkGauge(-0.16, 0, 0.1, dialTexture(100, 'SPEED', 0.85), binn);
  const needleRpm = mkGauge(0.02, 0, 0.08, dialTexture(80, 'RPM', 0.8), binn);
  const needleFuel = mkGauge(0.17, 0.04, 0.045, dialTexture(100, 'FUEL', 2, 50), binn);
  const needleHull = mkGauge(0.17, -0.055, 0.045, dialTexture(100, 'HULL', 2, 50), binn);

  // ---- clickables & centre switch console ----
  const clickables = [];
  const hit = (w, h, d, p, parent, action) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
    m.position.set(...p); m.userData.action = action; parent.add(m); clickables.push(m); return m;
  };
  hit(0.18, 0.08, 0.08, [0.11, 0.02, 0.01], wiperStalk, 'wiper');

  const stack = new THREE.Group(); stack.position.set(0.60, -0.22, -0.88); stack.rotation.x = -0.35; body.add(stack);
  box(0.42, 0.36, 0.06, M.plate, [0, 0, 0], [0, 0, 0], stack);
  const labelTex = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#102030'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e0b62d'; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#e8e5d8'; g.font = 'bold 26px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['ENGINE', 'LIGHTS', 'DEPLOY', 'WIPER', 'EXIT'].forEach((t, i) => g.fillText(t, 52 + i * 102, 34));
  });
  add(new THREE.PlaneGeometry(0.32, 0.038), new THREE.MeshBasicMaterial({ map: labelTex }), [0, -0.06, 0.036], [0, 0, 0], stack);
  const toggles = [];
  const toggleActions = ['engine', 'lights', 'deploy', 'wiper', 'pov'];
  for (let i = 0; i < 5; i++) {
    const t = new THREE.Group(); t.position.set(-0.12 + i * 0.06, -0.115, 0.04); stack.add(t);
    box(0.034, 0.03, 0.012, M.black, [0, 0, 0], [0, 0, 0], t);
    add(new THREE.CylinderGeometry(0.01, 0.01, 0.008, 6), M.steel, [0, 0, 0.007], [PI / 2, 0, 0], t);
    const pivot = new THREE.Group(); t.add(pivot);
    rod([0, 0, 0], [0, 0, 0.035], 0.006, M.sw, pivot);
    add(new THREE.SphereGeometry(0.01, 8, 6), M.sw, [0, 0, 0.037], [0, 0, 0], pivot);
    const led = add(new THREE.SphereGeometry(0.006, 8, 6), M.ledOff, [0, 0.022, 0.007], [0, 0, 0], t);
    hit(0.056, 0.1, 0.06, [0, 0.03, 0.03], t, toggleActions[i]);
    toggles.push({ pivot, led, action: toggleActions[i] });
  }

  // ---- live animated radar workstation monitors (cloud density, wind, normal map, scope, telemetry) ----
  const mkLiveScreen = (w, h, draw) => {
    const cv = document.createElement('canvas'); cv.width = isMobile ? 256 : 384; cv.height = isMobile ? 160 : 256;
    const ctx = cv.getContext('2d');
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    return { cv, ctx, tex, draw, w, h };
  };

  // 1) Cloud Density / Reflectivity (dBZ)
  const scrCloud = mkLiveScreen(0.46, 0.30, (g, w, h, t) => {
    g.fillStyle = '#070b10'; g.fillRect(0, 0, w, h);
    const cx = w * 0.45, cy = h * 0.52, rMax = Math.min(w, h) * 0.42;
    for (let ring = 1; ring <= 3; ring++) {
      g.strokeStyle = 'rgba(120,170,210,0.22)'; g.lineWidth = 1;
      g.beginPath(); g.arc(cx, cy, rMax * ring / 3, 0, PI * 2); g.stroke();
    }
    const cols = ['#1c8c4c', '#c8c828', '#e66c1a', '#d81c2c', '#d038e0'];
    for (let i = 0; i < 5; i++) {
      const a = t * 0.4 + i * 1.1, rr = rMax * (0.18 + i * 0.11);
      g.fillStyle = cols[4 - i]; g.globalAlpha = 0.55;
      g.beginPath(); g.ellipse(cx + Math.cos(a) * 18, cy + Math.sin(a) * 14, rr * 0.7, rr * 0.48, a, 0, PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    const sw = (t * 1.8) % (PI * 2);
    g.strokeStyle = '#6aff9a'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(sw) * rMax, cy + Math.sin(sw) * rMax); g.stroke();
    g.fillStyle = '#d6eaf3'; g.font = 'bold 14px monospace'; g.fillText('CLOUD DENSITY (dBZ)', 10, 18);
    for (let i = 0; i < 5; i++) { g.fillStyle = cols[i]; g.fillRect(w - 24, 34 + i * 24, 14, 20); }
  });

  // 2) Radial Wind Velocity (m/s)
  const scrWind = mkLiveScreen(0.46, 0.30, (g, w, h, t, spd, deploy) => {
    g.fillStyle = '#080e14'; g.fillRect(0, 0, w, h);
    const cx = w * 0.48, cy = h * 0.54, r = Math.min(w, h) * 0.36;
    g.fillStyle = 'rgba(220,40,40,0.55)'; g.beginPath(); g.arc(cx - 22, cy, r * 0.55, 0, PI * 2); g.fill();
    g.fillStyle = 'rgba(40,210,90,0.55)'; g.beginPath(); g.arc(cx + 22, cy, r * 0.55, 0, PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 1.5;
    for (let i = 0; i < 8; i++) {
      const a = t * 1.4 + i * PI / 4;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
      g.lineTo(cx + Math.cos(a + 0.4) * (r * 0.85), cy + Math.sin(a + 0.4) * (r * 0.85)); g.stroke();
    }
    g.fillStyle = '#7fe3ff'; g.font = 'bold 14px monospace'; g.fillText('DOPPLER WIND VEL (m/s)', 10, 18);
    g.fillStyle = deploy === 'deployed' ? '#4dff88' : '#ffb52e';
    g.fillText(deploy === 'deployed' ? 'SCAN: ACTIVE  360°' : 'SCAN: STANDBY', 10, h - 10);
  });

  // 3) Normal Map / Surface Elevation Scan
  const scrNormal = mkLiveScreen(0.46, 0.30, (g, w, h, t) => {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#6c78ff'); grd.addColorStop(0.5, '#8c6aff'); grd.addColorStop(1, '#4ad8ff');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(18,22,42,0.55)'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#b4a8ff'; g.lineWidth = 1.5;
    for (let y = 38; y < h - 18; y += 16) {
      g.beginPath();
      for (let x = 10; x < w - 10; x += 12) {
        const dy = Math.sin(x * 0.04 + y * 0.05 + t * 0.8) * 8;
        if (x === 10) g.moveTo(x, y + dy); else g.lineTo(x, y + dy);
      }
      g.stroke();
    }
    g.fillStyle = '#ffffff'; g.font = 'bold 14px monospace'; g.fillText('NORMAL MAP / DEM CONTOUR', 10, 18);
  });

  // 4) Overhead Oscilloscope / Dish Telemetry
  const scrScope = mkLiveScreen(0.38, 0.18, (g, w, h, t, spd, deploy) => {
    g.fillStyle = '#06131a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(77,255,136,0.2)'; g.lineWidth = 1;
    for (let x = 0; x < w; x += 28) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 28) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = '#4dff88'; g.lineWidth = 2; g.beginPath();
    for (let x = 0; x < w; x += 4) g.lineTo(x, h * 0.55 + Math.sin(x * 0.09 + t * 4) * 20 + Math.cos(x * 0.23 - t * 2) * 9);
    g.stroke();
    g.fillStyle = '#ffb52e'; g.font = 'bold 14px monospace';
    g.fillText(`X-BAND ${deploy === 'deployed' ? 'TX ON' : 'IDLE'}  AZ:${Math.round((t * 50) % 360)}°`, 10, 18);
  });

  const mountMonitor = (scr, x, y, z, rx, ry, clickable = false) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.set(rx, ry, 0); body.add(g);
    box(scr.w + 0.03, scr.h + 0.03, 0.025, M.black, [0, 0, 0], [0, 0, 0], g);
    add(new THREE.PlaneGeometry(scr.w, scr.h), new THREE.MeshBasicMaterial({ map: scr.tex }), [0, 0, 0.014], [0, 0, 0], g);
    if (clickable) hit(scr.w, scr.h, 0.05, [0, 0, 0.02], g, 'map');
    return g;
  };

  // Multi-monitor command array wrapping from front-right dash along the right operations wall (matches photo!)
  mountMonitor(scrCloud,  1.22,  0.14, -0.78,  0.12, -0.35);
  mountMonitor(scrWind,   1.22, -0.18, -0.78, -0.05, -0.35);
  mountMonitor(scrNormal, 1.62,  0.14, -0.45,  0.12, -0.88);
  mountMonitor(scrScope,  0.60,  0.15, -0.88, -0.25, -0.12);
  // Large live radar map screen on right wall + clickable for full map
  let mapTex = null;
  if (minimapCanvas) { mapTex = new THREE.CanvasTexture(minimapCanvas); mapTex.colorSpace = THREE.SRGBColorSpace; }
  const mapMon = new THREE.Group(); mapMon.position.set(1.62, -0.18, -0.45); mapMon.rotation.set(-0.05, -0.88, 0); body.add(mapMon);
  box(0.49, 0.33, 0.025, M.black, [0, 0, 0], [0, 0, 0], mapMon);
  add(new THREE.PlaneGeometry(0.46, 0.30), new THREE.MeshBasicMaterial({ map: mapTex, color: mapTex ? 0xffffff : 0x1c3a5a }), [0, 0, 0.014], [0, 0, 0], mapMon);
  hit(0.46, 0.30, 0.05, [0, 0, 0.02], mapMon, 'map');

  // Equipment rack & patch cables behind right monitors + operator swivel chair
  box(0.55, 0.65, 0.45, M.plate, [1.55, -0.72, 0.35]);
  for (let i = 0; i < 6; i++) {
    add(new THREE.SphereGeometry(0.008, 6, 6), i % 2 ? M.ledOn : M.ledAmber, [1.26, -0.48 - i * 0.07, 0.25]);
  }
  rod([1.35, -0.32, -0.65], [1.48, -0.78, 0.15], 0.016, M.black);
  rod([1.30, -0.34, -0.60], [1.44, -0.75, 0.18], 0.012, M.red);

  // Driver & Operator seats
  box(0.5, 0.1, 0.55, M.seat, [0, -0.66, 0.38]);
  box(0.5, 0.74, 0.1, M.seat, [0, -0.24, 0.68], [-0.12, 0, 0]);
  box(0.36, 0.16, 0.1, M.seat, [0, 0.20, 0.72], [-0.1, 0, 0]);
  box(0.55, 0.1, 0.55, M.seat, [1.05, -0.62, 0.48]);
  box(0.55, 0.75, 0.1, M.seat, [1.05, -0.2, 0.82], [-0.12, 0, 0]);
  box(0.38, 0.16, 0.1, M.seat, [1.05, 0.22, 0.85], [-0.1, 0, 0]);

  // Pedals
  const mkPedal = (x, w, h) => {
    const p = new THREE.Group(); p.position.set(x, -0.9, -0.62); body.add(p);
    rod([0, 0, 0], [0, 0.1, 0.1], 0.01, M.steel, p);
    box(w, h, 0.02, M.rubber, [0, -0.02, -0.01], [-0.6, 0, 0], p);
    return p;
  };
  const pedalBrake = mkPedal(-0.12, 0.13, 0.07);
  const pedalGas = mkPedal(0.12, 0.07, 0.15);

  const lamp = new THREE.PointLight(0xdceeff, 0, 4.0, 2); lamp.position.set(0.6, 0.42, -0.2); group.add(lamp);
  const smooth = { rpm: 0, speed: 0 };
  let mapTimer = 0, scrTimer = 0, time = 0;
  const lerp = THREE.MathUtils.lerp;
  const needleAngle = (f) => (120 - 240 * THREE.MathUtils.clamp(f, 0, 1)) * PI / 180;

  function fit(c) {
    const l = c.left, r = c.right, cx = (l + r) / 2, w = r - l;
    for (const m of [dashBody, dashTop, dashLip, firewall, rearWall, rearTrim, floor]) { m.position.x = cx; m.scale.x = w; }
    const rearH = Math.max(1.2, c.roof + 1.12);
    rearWall.position.y = -1.10 + rearH * 0.5; rearWall.scale.y = rearH;
    roof.position.set(cx, c.roof, roof.position.z); roof.scale.x = w;
    lightBarA.position.y = c.roof - 0.04; lightBarB.position.y = c.roof - 0.04;
    wallL.position.x = l; wallR.position.x = r;
    sillL.position.x = l; sillR.position.x = r;
    const wsH = Math.hypot(c.roof + 0.40, 0.28);
    windshield.position.set(cx, (c.roof - 0.40) * 0.5, -1.14);
    windshield.rotation.x = Math.atan2(0.28, c.roof + 0.40);
    windshield.scale.set(w, wsH, 1);
    const sideH = Math.max(0.2, c.roof + 0.40);
    winL.position.set(l, -0.40 + sideH * 0.5, 0.10); winL.scale.y = sideH;
    winR.position.set(r, -0.40 + sideH * 0.5, 0.10); winR.scale.y = sideH;
    mirror.position.x = Math.min(0.2, cx * 0.3 + 0.25);
    for (const [grp, x, s] of [[pillarL, l, 1], [pillarR, r, -1]]) {
      while (grp.children.length) grp.remove(grp.children[0]);
      rod([x, -0.4, -1.28], [x + s * 0.02, c.roof, -1.0], 0.045, M.liner, grp);
      rod([x + s * 0.02, -0.4, 0.65], [x + s * 0.02, c.roof, 0.65], 0.045, M.liner, grp);
      rod([x + s * 0.02, c.roof, -1.0], [x + s * 0.02, c.roof, 1.40], 0.04, M.liner, grp);
    }
  }

  function show(on, c) {
    body.visible = on;
    if (on && c) { group.position.set(...c.eye); fit(c); }
    if (!on) lamp.intensity = 0;
  }

  function update(dt, s) {
    if (!body.visible) return;
    time += dt;
    wheelPivot.rotation.z = lerp(wheelPivot.rotation.z, s.steer * 3.4, 1 - Math.exp(-14 * dt));
    smooth.speed = lerp(smooth.speed, s.speedFrac, 1 - Math.exp(-8 * dt));
    const rpmT = s.engine ? 0.18 + smooth.speed * 0.55 + s.throttle * 0.18 : 0;
    smooth.rpm = lerp(smooth.rpm, rpmT, 1 - Math.exp(-6 * dt));
    needleSpeed.rotation.z = needleAngle(smooth.speed);
    needleRpm.rotation.z = needleAngle(smooth.rpm);
    needleFuel.rotation.z = needleAngle(s.fuel);
    needleHull.rotation.z = needleAngle(s.health);
    pedalGas.rotation.x = lerp(pedalGas.rotation.x, -s.throttle * 0.3, 1 - Math.exp(-18 * dt));
    pedalBrake.rotation.x = lerp(pedalBrake.rotation.x, -s.brake * 0.3, 1 - Math.exp(-18 * dt));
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
    lamp.intensity = 0.35 + 0.85 * s.night;

    mapTimer += dt; scrTimer += dt;
    if (mapTex && mapTimer > 0.15) { mapTimer = 0; mapTex.needsUpdate = true; }
    if (scrTimer > (isMobile ? 0.22 : 0.1)) {
      scrTimer = 0;
      for (const scr of [scrCloud, scrWind, scrNormal, scrScope]) {
        scr.draw(scr.ctx, scr.cv.width, scr.cv.height, time, smooth.speed, s.deploy);
        scr.tex.needsUpdate = true;
      }
    }
  }

  const _mPos = new THREE.Vector3(), _mLook = new THREE.Vector3(), _mUp = new THREE.Vector3(0, 1, 0);
  let mirrorFrame = 0;
  function renderMirror(renderer, scene, vehicleGroup) {
    if (!body.visible) return;
    mirrorFrame++;
    if (isMobile && mirrorFrame % 3 !== 0) return;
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
