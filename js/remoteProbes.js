// remoteProbes.js
// Draws OTHER players' deployed probes using the exact same
// probe geometry/design as the original probes in main.js.
//
// Own probes still render through createTornadoProbe() in main.js.

import * as THREE from 'three';

function pmat(color, metalness, roughness, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness,
    ...extra
  });
}

function pmesh(
  parent,
  geo,
  mat,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0
) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

const cylG = (rt, rb, h, s = 10) =>
  new THREE.CylinderGeometry(rt, rb, h, s);

const boxG = (w, h, d) =>
  new THREE.BoxGeometry(w, h, d);

const sphG = (r, s = 10) =>
  new THREE.SphereGeometry(r, s, s);


// ============================================================
// DOT-1
// ============================================================

function buildDot1Ghost() {
  const probe = new THREE.Group();

  const darkMat = pmat(
    0x242729,
    0.65,
    0.3
  );

  const sensorMat = pmat(
    0x777f86,
    0.5,
    0.35,
    {
      emissive: 0x111111,
      emissiveIntensity: 0.5
    }
  );

  const redMat = pmat(
    0xff2222,
    0.5,
    0.3,
    {
      emissive: 0xff0000,
      emissiveIntensity: 2
    }
  );

  const frameMat = pmat(
    0xf0b900,
    0.45,
    0.38
  );

  const frameDarkMat = pmat(
    0x242729,
    0.65,
    0.3
  );

  const tankMat = pmat(
    0x8d9294,
    0.4,
    0.45
  );

  pmesh(
    probe,
    cylG(0.62, 0.72, 0.2, 12),
    darkMat,
    0,
    0.1,
    0
  );

  pmesh(
    probe,
    cylG(0.43, 0.5, 0.95, 14),
    tankMat,
    0,
    0.65,
    0
  );

  pmesh(
    probe,
    cylG(0.45, 0.45, 0.12, 14),
    tankMat,
    0,
    1.16,
    0
  );

  pmesh(
    probe,
    cylG(0.5, 0.5, 0.1, 14),
    frameDarkMat,
    0,
    0.17,
    0
  );

  for (const x of [-0.58, 0.58]) {
    for (const z of [-0.48, 0.48]) {
      pmesh(
        probe,
        boxG(0.1, 1.15, 0.1),
        frameMat,
        x,
        0.62,
        z
      );

      pmesh(
        probe,
        boxG(0.28, 0.08, 0.28),
        frameDarkMat,
        x,
        0.06,
        z
      );
    }
  }

  for (const z of [-0.48, 0.48]) {
    pmesh(
      probe,
      boxG(1.25, 0.1, 0.1),
      frameMat,
      0,
      1.12,
      z
    );
  }

  for (const x of [-0.58, 0.58]) {
    pmesh(
      probe,
      boxG(0.1, 0.1, 0.96),
      frameMat,
      x,
      1.12,
      0
    );
  }

  pmesh(
    probe,
    boxG(1.3, 0.1, 0.1),
    frameMat,
    0,
    1.55,
    0
  );

  pmesh(
    probe,
    boxG(0.1, 0.1, 1.0),
    frameMat,
    -0.58,
    1.55,
    0
  );

  pmesh(
    probe,
    boxG(0.1, 0.1, 1.0),
    frameMat,
    0.58,
    1.55,
    0
  );

  pmesh(
    probe,
    cylG(0.055, 0.07, 1.65),
    frameDarkMat,
    0,
    2.05,
    0
  );

  const scanner = new THREE.Group();

  scanner.position.set(
    0,
    2.82,
    0
  );

  pmesh(
    scanner,
    boxG(1.55, 0.09, 0.09),
    frameDarkMat
  );

  pmesh(
    scanner,
    sphG(0.1),
    sensorMat
  );

  for (const x of [-0.65, 0.65]) {
    pmesh(
      scanner,
      boxG(0.28, 0.06, 0.06),
      frameDarkMat,
      x > 0 ? x - 0.14 : x + 0.14,
      0,
      0
    );

    pmesh(
      scanner,
      sphG(0.11),
      sensorMat,
      x,
      0,
      0
    );
  }

  probe.add(scanner);

  const sideSensorGroup = new THREE.Group();

  sideSensorGroup.position.set(
    0,
    2.38,
    0
  );

  pmesh(
    sideSensorGroup,
    boxG(1.25, 0.08, 0.08),
    frameDarkMat
  );

  for (const x of [-0.52, 0.52]) {
    pmesh(
      sideSensorGroup,
      cylG(0.12, 0.12, 0.14, 12),
      sensorMat,
      x,
      0,
      0,
      0,
      0,
      Math.PI / 2
    );
  }

  probe.add(sideSensorGroup);

  pmesh(
    probe,
    cylG(0.035, 0.035, 0.65, 8),
    frameDarkMat,
    0,
    3.42,
    0
  );

  const antennaTip = pmesh(
    probe,
    sphG(0.08),
    redMat,
    0,
    3.78,
    0
  );

  pmesh(
    probe,
    boxG(0.3, 0.42, 0.28),
    sensorMat,
    0.58,
    1.55,
    0.35
  );

  pmesh(
    probe,
    cylG(0.18, 0.2, 0.65, 12),
    tankMat,
    0.65,
    0.72,
    0.56
  );

  pmesh(
    probe,
    cylG(0.2, 0.2, 0.06, 12),
    frameDarkMat,
    0.65,
    1.08,
    0.56
  );

  pmesh(
    probe,
    boxG(0.22, 0.28, 0.22),
    sensorMat,
    0,
    0.78,
    -0.52
  );

  probe.userData.scanner = scanner;
  probe.userData.sideSensorGroup = sideSensorGroup;
  probe.userData.antennaTip = antennaTip;

  return probe;
}


// ============================================================
// DOT-5
// ============================================================

function buildDot5Ghost() {
  const probe = new THREE.Group();

  const darkMat = pmat(
    0x151719,
    0.65,
    0.3
  );

  const redMat = pmat(
    0xff2222,
    0.5,
    0.3,
    {
      emissive: 0xff0000,
      emissiveIntensity: 2
    }
  );

  const redFrameMat = pmat(
    0xb5121b,
    0.5,
    0.32
  );

  const redBodyMat = pmat(
    0xd21f26,
    0.18,
    0.42
  );

  const silverMat = pmat(
    0xbfc3c4,
    0.72,
    0.28
  );

  const blackMat = pmat(
    0x151719,
    0.65,
    0.3
  );

  const whiteMat = pmat(
    0xe4e5e3,
    0.15,
    0.5
  );

  pmesh(
    probe,
    cylG(0.58, 0.68, 0.2, 12),
    darkMat,
    0,
    0.1,
    0
  );

  pmesh(
    probe,
    cylG(0.43, 0.5, 0.92, 16),
    redBodyMat,
    0,
    0.62,
    0
  );

  pmesh(
    probe,
    cylG(0.5, 0.5, 0.1, 16),
    redFrameMat,
    0,
    1.11,
    0
  );

  pmesh(
    probe,
    new THREE.TorusGeometry(
      0.44,
      0.055,
      8,
      24
    ),
    whiteMat,
    0,
    0.3,
    0,
    Math.PI / 2,
    0,
    0
  );

  pmesh(
    probe,
    new THREE.TorusGeometry(
      0.46,
      0.055,
      8,
      24
    ),
    whiteMat,
    0,
    0.98,
    0,
    Math.PI / 2,
    0,
    0
  );

  const frame = new THREE.Group();

  probe.add(frame);

  for (const x of [-0.62, 0.62]) {
    for (const z of [-0.48, 0.48]) {
      pmesh(
        frame,
        boxG(0.1, 1.15, 0.1),
        redFrameMat,
        x,
        0.62,
        z
      );

      pmesh(
        frame,
        boxG(0.27, 0.08, 0.27),
        blackMat,
        x,
        0.06,
        z
      );
    }
  }

  for (const z of [-0.48, 0.48]) {
    pmesh(
      frame,
      boxG(1.34, 0.1, 0.1),
      redFrameMat,
      0,
      1.12,
      z
    );
  }

  for (const x of [-0.62, 0.62]) {
    pmesh(
      frame,
      boxG(0.1, 0.1, 1.0),
      redFrameMat,
      x,
      1.12,
      0
    );
  }

  pmesh(
    probe,
    boxG(0.28, 0.4, 0.24),
    whiteMat,
    0.55,
    1.45,
    0.28
  );

  pmesh(
    probe,
    cylG(0.08, 0.08, 0.06, 10),
    blackMat,
    0.55,
    1.68,
    0.28
  );

  pmesh(
    probe,
    cylG(0.045, 0.06, 1.85),
    blackMat,
    0,
    2.05,
    0
  );

  pmesh(
    probe,
    boxG(0.06, 1.05, 0.06),
    blackMat,
    -0.18,
    1.8,
    0,
    0,
    0,
    -0.18
  );

  pmesh(
    probe,
    boxG(0.06, 1.05, 0.06),
    blackMat,
    0.18,
    1.8,
    0,
    0,
    0,
    0.18
  );

  const upperScanner = new THREE.Group();

  upperScanner.position.set(
    0,
    2.9,
    0
  );

  pmesh(
    upperScanner,
    boxG(1.75, 0.08, 0.08),
    blackMat
  );

  pmesh(
    upperScanner,
    sphG(0.1),
    silverMat
  );

  for (const x of [-0.78, 0.78]) {
    pmesh(
      upperScanner,
      boxG(0.3, 0.055, 0.055),
      blackMat,
      x > 0 ? x - 0.15 : x + 0.15,
      0,
      0
    );

    pmesh(
      upperScanner,
      sphG(0.105),
      blackMat,
      x,
      0,
      0
    );
  }

  probe.add(upperScanner);

  const windVane = new THREE.Group();

  windVane.position.set(
    0,
    3.28,
    0
  );

  pmesh(
    windVane,
    boxG(1.35, 0.055, 0.055),
    blackMat
  );

  pmesh(
    windVane,
    sphG(0.09),
    silverMat
  );

  pmesh(
    windVane,
    boxG(0.42, 0.3, 0.045),
    blackMat,
    0.55,
    0.1,
    0
  );

  pmesh(
    windVane,
    sphG(0.08),
    blackMat,
    -0.62,
    0,
    0
  );

  probe.add(windVane);

  const lowerScanner = new THREE.Group();

  lowerScanner.position.set(
    0,
    2.48,
    0
  );

  pmesh(
    lowerScanner,
    boxG(1.3, 0.07, 0.07),
    blackMat
  );

  for (const x of [-0.55, 0.55]) {
    pmesh(
      lowerScanner,
      cylG(0.1, 0.1, 0.13, 10),
      silverMat,
      x,
      0,
      0,
      0,
      0,
      Math.PI / 2
    );
  }

  probe.add(lowerScanner);

  pmesh(
    probe,
    cylG(0.025, 0.025, 0.55, 8),
    blackMat,
    0,
    3.72,
    0
  );

  const antennaTip = pmesh(
    probe,
    sphG(0.075),
    redMat,
    0,
    4.02,
    0
  );

  const fan = new THREE.Group();

  fan.position.set(
    0,
    2.9,
    0.02
  );

  pmesh(
    fan,
    sphG(0.09),
    silverMat
  );

  for (let i = 0; i < 3; i++) {
    pmesh(
      fan,
      boxG(0.62, 0.045, 0.08),
      blackMat,
      0.31,
      0,
      0,
      0,
      0,
      i * Math.PI * 2 / 3
    );
  }

  probe.add(fan);

  probe.userData.fan = fan;
  probe.userData.scanner = upperScanner;
  probe.userData.windVane = windVane;
  probe.userData.lowerScanner = lowerScanner;
  probe.userData.antennaTip = antennaTip;

  return probe;
}


// ============================================================
// TWIST-X
// ============================================================

function buildTwistXGhost() {
  const probe = new THREE.Group();

  const bodyMat = pmat(
    0x303840,
    0.8,
    0.28
  );

  const darkMat = pmat(
    0x11161a,
    0.65,
    0.35
  );

  const sensorMat = pmat(
    0x35ff88,
    0.5,
    0.3,
    {
      emissive: 0x20ff70,
      emissiveIntensity: 2
    }
  );

  pmesh(
    probe,
    cylG(0.62, 0.72, 0.18, 12),
    darkMat,
    0,
    0.09,
    0
  );

  pmesh(
    probe,
    cylG(0.32, 0.4, 0.85, 12),
    bodyMat,
    0,
    0.58,
    0
  );

  pmesh(
    probe,
    cylG(0.37, 0.37, 0.08, 12),
    darkMat,
    0,
    0.25,
    0
  );

  const upperBand = pmesh(
    probe,
    cylG(0.35, 0.35, 0.08, 12),
    darkMat,
    0,
    0.9,
    0
  );

  pmesh(
    probe,
    cylG(0.065, 0.08, 1.75),
    darkMat,
    0,
    1.85,
    0
  );

  pmesh(
    probe,
    cylG(0.2, 0.24, 0.28, 12),
    bodyMat,
    0,
    2.7,
    0
  );

  const topCap = pmesh(
    probe,
    cylG(0.24, 0.24, 0.07, 12),
    darkMat,
    0,
    2.87,
    0
  );

  const scanner = new THREE.Group();

  scanner.position.set(
    0,
    2.35,
    0
  );

  pmesh(
    scanner,
    boxG(1.55, 0.1, 0.1),
    darkMat
  );

  for (const x of [-0.7, 0.7]) {
    pmesh(
      scanner,
      cylG(0.16, 0.16, 0.1, 12),
      sensorMat,
      x,
      0,
      0,
      Math.PI / 2,
      0,
      0
    );

    pmesh(
      scanner,
      cylG(0.11, 0.11, 0.08, 12),
      darkMat,
      x,
      0.08,
      0,
      Math.PI / 2,
      0,
      0
    );
  }

  probe.add(scanner);

  pmesh(
    probe,
    boxG(1.3, 0.1, 0.1),
    darkMat,
    -0.45,
    2.7,
    0
  );

  pmesh(
    probe,
    cylG(0.15, 0.15, 0.12, 12),
    sensorMat,
    -1.08,
    2.7,
    0,
    Math.PI / 2,
    0,
    0
  );

  pmesh(
    probe,
    cylG(0.1, 0.1, 0.08, 12),
    darkMat,
    -1.08,
    2.78,
    0,
    Math.PI / 2,
    0,
    0
  );

  pmesh(
    probe,
    boxG(0.95, 0.08, 0.08),
    darkMat,
    0.55,
    1.0,
    0
  );

  pmesh(
    probe,
    cylG(0.14, 0.14, 0.1, 12),
    sensorMat,
    1.05,
    1.0,
    0,
    Math.PI / 2,
    0,
    0
  );

  pmesh(
    probe,
    cylG(0.09, 0.09, 0.07, 12),
    darkMat,
    1.05,
    1.08,
    0,
    Math.PI / 2,
    0,
    0
  );

  const cableMat = pmat(
    0x202326,
    0.35,
    0.55
  );

  for (const x of [-0.38, 0.38]) {
    pmesh(
      probe,
      cylG(0.018, 0.018, 1.35, 6),
      cableMat,
      x,
      1.45,
      0
    );
  }

  const beamMat = pmat(
    0x55ffff,
    0,
    1,
    {
      emissive: 0x00ffff,
      emissiveIntensity: 1.5,
      transparent: true,
      opacity: 0.3
    }
  );

  for (const x of [-0.45, 0.45]) {
    pmesh(
      probe,
      cylG(0.018, 0.018, 1.2, 8),
      beamMat,
      x,
      0.72,
      0
    );
  }

  probe.userData.scanner = scanner;
  probe.userData.antennaTip = topCap;
  probe.userData.sensorRing = upperBand;

  return probe;
}


// ============================================================
// RADAR
// ============================================================

function buildRadarGhost() {
  const probe = new THREE.Group();

  const housingMat = pmat(
    0x444444,
    0.6,
    0.35
  );

  const dishMat = pmat(
    0x888888,
    0.5,
    0.3
  );

  const darkMat = pmat(
    0x1a1d20,
    0.75,
    0.32
  );

  const sensorMat = new THREE.MeshStandardMaterial({
    color: 0x55ffff,
    emissive: 0x00ffff,
    emissiveIntensity: 2
  });

  const redMat = pmat(
    0xff2222,
    0.5,
    0.3,
    {
      emissive: 0xff0000,
      emissiveIntensity: 2
    }
  );

  const d120 =
    THREE.MathUtils.degToRad(120);

  pmesh(
    probe,
    cylG(0.55, 0.7, 0.28, 16),
    darkMat,
    0,
    0.14,
    0
  );

  pmesh(
    probe,
    cylG(0.38, 0.48, 0.55, 12),
    housingMat,
    0,
    0.55,
    0
  );

  const radarGroup = new THREE.Group();

  radarGroup.name = 'radarDishGroup';

  radarGroup.position.y = 0.75;

  probe.add(radarGroup);

  pmesh(
    radarGroup,
    cylG(0.3, 0.3, 0.18, 12),
    darkMat,
    0,
    0.1,
    0
  );

  pmesh(
    radarGroup,
    cylG(0.07, 0.09, 0.75, 8),
    darkMat,
    0,
    0.52,
    0
  );

  for (const x of [-0.3, 0.3]) {
    pmesh(
      radarGroup,
      boxG(0.1, 0.4, 0.14),
      darkMat,
      x,
      0.9,
      0
    );
  }

  pmesh(
    radarGroup,
    cylG(0.045, 0.045, 0.7, 8),
    darkMat,
    0,
    0.9,
    0,
    0,
    0,
    Math.PI / 2
  );

  pmesh(
    radarGroup,
    cylG(0.72, 0.72, 0.1, 20),
    dishMat,
    0,
    1.05,
    -0.2,
    d120,
    0,
    0
  );

  pmesh(
    radarGroup,
    new THREE.TorusGeometry(
      0.72,
      0.045,
      6,
      20
    ),
    housingMat,
    0,
    1.05,
    -0.2,
    d120,
    0,
    0
  );

  pmesh(
    radarGroup,
    cylG(0.035, 0.035, 0.55, 8),
    darkMat,
    0,
    1.3,
    -0.48,
    d120,
    0,
    0
  );

  pmesh(
    radarGroup,
    new THREE.ConeGeometry(
      0.1,
      0.2,
      10
    ),
    housingMat,
    0,
    1.48,
    -0.62,
    d120,
    0,
    0
  );

  for (const side of [-1, 1]) {
    pmesh(
      radarGroup,
      cylG(0.025, 0.025, 0.65, 6),
      darkMat,
      side * 0.25,
      1.08,
      -0.35,
      d120,
      0,
      side * THREE.MathUtils.degToRad(12)
    );
  }

  const statusLight = pmesh(
    probe,
    sphG(0.08, 8),
    sensorMat,
    0,
    0.72,
    -0.4
  );

  pmesh(
    probe,
    cylG(0.025, 0.035, 0.65, 8),
    darkMat,
    -0.28,
    1.15,
    0
  );

  const antennaTip = pmesh(
    probe,
    sphG(0.06, 8),
    redMat,
    -0.28,
    1.5,
    0
  );

  probe.userData.radarGroup = radarGroup;
  probe.userData.statusLight = statusLight;
  probe.userData.antennaTip = antennaTip;

  return probe;
}


// ============================================================
// BUILDERS
// ============================================================

const BUILDERS = {
  dot1: buildDot1Ghost,
  dot5: buildDot5Ghost,
  twistX: buildTwistXGhost,
  radar: buildRadarGhost
};


// ============================================================
// DISPOSAL
// ============================================================

function disposeGroup(group) {
  group.traverse((obj) => {
    if (obj.geometry) {
      obj.geometry.dispose();
    }

    if (obj.material) {
      if (Array.isArray(obj.material)) {
        obj.material.forEach((mat) => mat.dispose());
      } else {
        obj.material.dispose();
      }
    }
  });
}


// ============================================================
// REMOTE PROBE RENDERER
// ============================================================

export function createRemoteProbeRenderer(scene) {
  const markers = new Map();

  function update(remoteProbes) {

    // Create/update remote probes
    for (const [id, data] of remoteProbes) {

      let marker = markers.get(id);

      if (!marker) {
        const builder =
          BUILDERS[data.probeType] ||
          BUILDERS.dot1;

        marker = builder();

        marker.rotation.y =
          Math.random() * Math.PI * 2;

        scene.add(marker);

        markers.set(id, marker);
      }

      marker.position.set(
        data.x,
        0,
        data.z
      );
    }

    // Remove probes that no longer exist
    for (const [id, marker] of markers) {
      if (!remoteProbes.has(id)) {
        scene.remove(marker);
        disposeGroup(marker);
        markers.delete(id);
      }
    }
  }

  return {
    update
  };
}