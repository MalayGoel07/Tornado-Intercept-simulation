import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { resolveVehicleCircle } from './vehicleCollision.js';

// =====================================================================================
//  streetFurniture.js
//    1. SPAN-WIRE TRAFFIC SIGNALS   vintage 4-way yellow heads (red/amber/green, tunnel visors)
//                                   hung from a diagonal span wire between two corner poles
//    2. UTILITY POLES               wooden poles with crossarm, insulators, sagging wires,
//                                   optional transformer / cobra-head street light
//
//  Built to match the project's conventions:
//    - geometry is batched with the injected createBatcher()
//    - every signal assembly / pole is a Group so tornadoes can topple or throw it
//    - destroyed items respawn (same spot) once the storm is gone, like houses
//    - identical templates are built ONCE and shared by every instance (cheap to build)
// =====================================================================================
export function createStreetFurniture(deps) {
  const {
    scene, createBatcher, terrainHeightAt, roadLayout, cityRegions, lampGlowMaterial,
    getTornadoes, getPlayerPosition, staticWorld = null,
    getStorm = () => 0,                    // 0..1 storm intensity (wind sway)
    getNight = () => 0,                    // 0..1 night factor (lens brightness)
    signalRule = (xi, zi) => xi === 0 || zi === 0   // which intersections get a signal
  } = deps;

  const PI = Math.PI, SQ = Math.SQRT1_2;

  // ---------------------------------------------------------------- tuning
  const CORNER = 7.7;            // signal pole distance from intersection centre (x and z)
  const SIG_POLE_H = 9.9;
  const ATTACH_Y = 9.45;         // span-wire height at the poles
  const HANG_Y = 8.95;           // span-wire height at the signal (head bottom ~ 6 m, Dow-6 clears)
  const POLE_H = 11.2;           // utility pole height
  const CULL = 280, CULL2 = CULL * CULL, SWAY2 = 130 * 130;
  const RESPAWN_AFTER = 90, LIE_TIME = 25;
  const CYCLE = 32, PHASE_STEP = 6.5;
  const RANK = { EF1: 1, EF2: 2, EF3: 3, EF4: 4, EF5: 5, EF6: 6 };
  const FLIGHT_SPEED = [0, 6, 14, 26, 42, 62, 85];
  const FLIGHT_LIFT = [0, 8, 16, 30, 48, 70, 95];
  const WIND_X = 0.94, WIND_Z = 0.34;

  // ---------------------------------------------------------------- tiny helpers
  const _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);
  const _q = new THREE.Quaternion(), _d = new THREE.Vector3();
  const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_e.set(rx, ry, rz)), _one);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const wireScratch = {
    up: new THREE.Vector3(0, 1, 0), tangent: new THREE.Vector3(), side: new THREE.Vector3(), normal: new THREE.Vector3(),
    center: new THREE.Vector3(), before: new THREE.Vector3(), after: new THREE.Vector3(),
    start: new THREE.Vector3(), end: new THREE.Vector3(), midpoint: new THREE.Vector3()
  };
  const WIRE_RING = Array.from({ length: 7 }, (_, i) => {
    const angle = i / 6 * Math.PI * 2;
    return [Math.cos(angle), Math.sin(angle)];
  });
  function freezeTransforms(root) {
    root.updateMatrixWorld(true);
    root.traverse(object => {
      object.matrixAutoUpdate = false;
      object.matrixWorldAutoUpdate = false;
    });
  }
  function wakeTransforms(root) {
    root.traverse(object => {
      object.matrixAutoUpdate = true;
      object.matrixWorldAutoUpdate = true;
    });
  }
  function freezeSignalStaticParts(group, pivot) {
    group.updateMatrixWorld(true);
    for (const child of group.children) {
      if (child !== pivot) freezeTransforms(child);
    }
  }

  function bar(B, a, b, r, m, seg = 6) {
    _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _d.length();
    if (len < 1e-3) return;
    _q.setFromUnitVectors(_up, _d.normalize());
    B.add(new THREE.CylinderGeometry(r, r, len, seg), m,
      new THREE.Matrix4().compose(V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, _one));
  }
  // sagging cable between two points
  function sagTube(a, b, sag, r = 0.025, tubular = 14) {
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      pts.push(V(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), tubular, r, 4, false);
  }
  // copy a template's meshes (shared geometry + material) into a new parent
  function instance(tpl, parent) {
    for (const src of tpl.children) {
      const m = new THREE.Mesh(src.geometry, src.material);
      m.castShadow = src.castShadow; m.receiveShadow = src.receiveShadow;
      parent.add(m);
    }
  }

  // ---------------------------------------------------------------- materials
  const mat = (color, metalness = 0.2, roughness = 0.6, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const MAT = {
    steel: mat(0x5f666b, 0.75, 0.42), galv: mat(0x9aa2a7, 0.8, 0.35), dark: mat(0x1d2024, 0.5, 0.6),
    wire: mat(0x0e0f10, 0.3, 0.7), black: mat(0x090a0b, 0.3, 0.8),
    wood: mat(0x62503f, 0, 1), woodDark: mat(0x2f261e, 0, 1),
    ceramic: mat(0xa9b4ad, 0.1, 0.25),
    signal: mat(0xd9a417, 0.35, 0.5),                       // weathered signal yellow
    visor: mat(0xd9a417, 0.35, 0.5, { side: THREE.DoubleSide }),
    cabinet: mat(0x7b8a82, 0.4, 0.55), transformer: mat(0x56605a, 0.5, 0.5), cobra: mat(0x6c7277, 0.7, 0.4)
  };

  // lenses: [red, amber, green]; animated emissive. One set per phase group per axis.
  const LENS = [
    { base: 0x3a0b0a, emit: 0xff2a1c }, { base: 0x3d2a08, emit: 0xffa414 }, { base: 0x0a2f2c, emit: 0x1ff0b0 }
  ];
  const mkLens = (d) => new THREE.MeshStandardMaterial({ color: d.base, emissive: d.emit, emissiveIntensity: 0, roughness: 0.25, metalness: 0.1 });
  const lensMats = [0, 1].map(() => ({ Z: LENS.map(mkLens), X: LENS.map(mkLens) }));

  // =====================================================================================
  //  1. SPAN-WIRE SIGNALS
  // =====================================================================================
  const WIRE_YAW = Math.atan2(1, -1);   // span wire runs along (+1,-1)
  const visorGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.56, 18, 1, true, PI / 2, PI);  // top half-tunnel
  visorGeo.rotateX(PI / 2);                                                                 // axis -> +z, open at the bottom

  // the swinging part: 4-way head, local origin = the point on the span wire
  function buildHeadTemplate(g) {
    const tpl = new THREE.Group();
    const B = createBatcher(tpl, false);
    const put = (geo, m, x, y, z, rx, ry, rz) => B.add(geo, m, M(x, y, z, rx, ry, rz));
    const TOP = -0.55, CW = 0.78, CH = 1.86;

    put(new RoundedBoxGeometry(CW, CH, CW, 2, 0.07), MAT.signal, 0, TOP - CH / 2, 0);        // housing
    for (const y of [TOP - 0.62, TOP - 1.24]) put(new THREE.BoxGeometry(CW + 0.1, 0.05, CW + 0.1), MAT.signal, 0, y, 0); // section seams
    put(new THREE.CylinderGeometry(0.22, 0.38, 0.16, 4), MAT.signal, 0, TOP + 0.08, 0, 0, PI / 4, 0);                    // top cap
    put(new THREE.CylinderGeometry(0.035, 0.035, 0.55, 8), MAT.galv, 0, TOP + 0.3, 0);                                    // hanger rod
    put(new THREE.BoxGeometry(0.16, 0.14, 0.42), MAT.signal, 0, 0, 0, 0, WIRE_YAW, 0);                                   // clamp on the wire
    put(new THREE.BoxGeometry(0.62, 0.12, 0.62), MAT.signal, 0, TOP - CH - 0.06, 0);                                      // bottom plate
    put(new RoundedBoxGeometry(0.46, 0.3, 0.46, 2, 0.05), MAT.signal, 0, TOP - CH - 0.27, 0);                             // junction box
    put(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 8), MAT.galv, 0, TOP - CH - 0.49, 0);                                // cable gland

    // four faces: z-facing = traffic on the z roads, x-facing = traffic on the x roads
    for (const [phi, axis] of [[0, 'Z'], [PI, 'Z'], [PI / 2, 'X'], [-PI / 2, 'X']]) {
      const R = M(0, 0, 0, 0, phi, 0);
      const face = (geo, m, x, y, z, rx, ry, rz) => B.add(geo, m, R.clone().multiply(M(x, y, z, rx, ry, rz)));
      for (let k = 0; k < 3; k++) {
        const y = TOP - 0.31 - 0.62 * k;
        face(new THREE.CylinderGeometry(0.26, 0.26, 0.07, 20), MAT.black, 0, y, 0.4, PI / 2, 0, 0);          // backplate door
        face(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 20), lensMats[g][axis][k], 0, y, 0.44, PI / 2, 0, 0); // lens
        face(visorGeo, MAT.visor, 0, y, 0.39 + 0.28);                                                          // tunnel visor
      }
    }
    B.flush();
    return tpl;
  }

  // the fixed part: two corner poles, brackets, span wires, controller cabinet
  const SIG_COLLIDERS = [];
  function buildSignalStaticTemplate() {
    const tpl = new THREE.Group();
    const S = createBatcher(tpl, true), W = createBatcher(tpl, false);
    const add = (geo, m, x, y, z, rx, ry, rz) => S.add(geo, m, M(x, y, z, rx, ry, rz));
    [[1, -1], [-1, 1]].forEach(([sx, sz], idx) => {
      const px = sx * CORNER, pz = sz * CORNER, dx = -sx * SQ, dz = -sz * SQ;   // (dx,dz) = toward the centre
      add(new THREE.CylinderGeometry(0.1, 0.19, SIG_POLE_H, 14), MAT.steel, px, SIG_POLE_H / 2, pz);
      add(new THREE.CylinderGeometry(0.27, 0.3, 0.6, 14), MAT.steel, px, 0.3, pz);              // base shroud
      add(new THREE.BoxGeometry(0.7, 0.08, 0.7), MAT.galv, px, 0.04, pz);
      add(new THREE.CylinderGeometry(0.03, 0.1, 0.28, 12), MAT.steel, px, SIG_POLE_H + 0.14, pz);
      const ax = px + dx * 0.55, az = pz + dz * 0.55;
      bar(S, [px, ATTACH_Y - 0.25, pz], [ax, ATTACH_Y, az], 0.045, MAT.steel);                    // bracket arm
      bar(S, [px, ATTACH_Y - 1.2, pz], [ax, ATTACH_Y - 0.05, az], 0.03, MAT.steel, 5);            // brace
      S.add(new THREE.SphereGeometry(0.07, 8, 6), MAT.galv, M(ax, ATTACH_Y - 0.05, az));          // eye bolt
      bar(S, [px + dx * 0.17, 1.0, pz + dz * 0.17], [px + dx * 0.17, ATTACH_Y - 0.4, pz + dz * 0.17], 0.03, MAT.dark, 5); // conduit
      W.add(sagTube(V(ax, ATTACH_Y - 0.05, az), V(0, HANG_Y, 0), 0.3, 0.03), MAT.wire);           // span wire half
      SIG_COLLIDERS.push({ x: px, z: pz, r: 0.25 });
      if (idx === 0) {                                                                            // controller cabinet
        const cx = px - dx * 0.95, cz = pz - dz * 0.95;
        add(new THREE.BoxGeometry(0.55, 1.35, 0.5), MAT.cabinet, cx, 0.68, cz, 0, PI / 4, 0);
        add(new THREE.BoxGeometry(0.62, 0.08, 0.56), MAT.galv, cx, 1.39, cz, 0, PI / 4, 0);
        bar(S, [cx, 1.35, cz], [px, 1.7, pz], 0.035, MAT.dark, 5);
        SIG_COLLIDERS.push({ x: cx, z: cz, r: 0.5 });
      } else {                                                                                    // pedestrian push-button
        add(new THREE.BoxGeometry(0.14, 0.24, 0.1), MAT.signal, px + dx * 0.22, 1.15, pz + dz * 0.22, 0, Math.atan2(dx, dz), 0);
        add(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 8), MAT.black, px + dx * 0.28, 1.15, pz + dz * 0.28, PI / 2, Math.atan2(dx, dz), 0);
      }
    });
    S.flush(); W.flush();
    return tpl;
  }

  // signal timing: 0 red, 1 amber, 2 green -> [z-roads, x-roads]
  function phaseAt(t) {
    t = ((t % CYCLE) + CYCLE) % CYCLE;
    if (t < 11) return [2, 0];
    if (t < 14) return [1, 0];
    if (t < 16) return [0, 0];
    if (t < 27) return [0, 2];
    if (t < 30) return [0, 1];
    return [0, 0];
  }

  // =====================================================================================
  //  2. UTILITY POLES
  // =====================================================================================
  const insulator = (B, x, y0, z = 0) => {
    B.add(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 6), MAT.galv, M(x, y0 + 0.1, z));
    B.add(new THREE.CylinderGeometry(0.055, 0.075, 0.1, 10), MAT.ceramic, M(x, y0 + 0.08, z));
    B.add(new THREE.CylinderGeometry(0.045, 0.06, 0.09, 10), MAT.ceramic, M(x, y0 + 0.17, z));
    B.add(new THREE.CylinderGeometry(0.03, 0.045, 0.08, 10), MAT.ceramic, M(x, y0 + 0.25, z));
  };
  const H = POLE_H;
  // wire attachment points in the pole's local frame (+z runs along the line)
  const POLE_WIRES = [
    { x: -1.0, y: H - 0.19, r: 0.022, sag: 1 }, { x: 1.0, y: H - 0.19, r: 0.022, sag: 1 },
    { x: 0, y: H + 0.5, r: 0.022, sag: 1 },
    { x: -0.55, y: H - 1.9, r: 0.016, sag: 0.9 },       // neutral
    { x: 0.26, y: H - 3.2, r: 0.04, sag: 1.6 }          // telephone / cable bundle
  ];
  const poleTemplates = new Map();
  function getPoleTemplate(xfmr, lampDir) {
    const key = (xfmr ? 't' : '-') + lampDir;
    if (poleTemplates.has(key)) return poleTemplates.get(key);
    const tpl = new THREE.Group();
    const S = createBatcher(tpl, true), D = createBatcher(tpl, false);
    const A = (geo, m, x, y, z, rx, ry, rz) => S.add(geo, m, M(x, y, z, rx, ry, rz));

    A(new THREE.CylinderGeometry(0.15, 0.25, H, 12), MAT.wood, 0, H / 2, 0);
    A(new THREE.CylinderGeometry(0.236, 0.254, 2.2, 12), MAT.woodDark, 0, 1.1, 0);        // creosoted butt
    A(new THREE.CylinderGeometry(0.02, 0.155, 0.2, 12), MAT.galv, 0, H + 0.1, 0);          // top cap
    for (const z of [-0.1, 0.1]) A(new THREE.BoxGeometry(2.5, 0.13, 0.07), MAT.wood, 0, H - 0.55, z);   // double crossarm
    A(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 6), MAT.galv, 0, H - 0.55, 0, PI / 2, 0, 0);        // through-bolt
    for (const s of [-1, 1]) for (const z of [-0.1, 0.1]) bar(S, [s * 1.0, H - 0.6, z], [s * 0.08, H - 1.6, z], 0.03, MAT.galv, 5);
    insulator(S, -1.0, H - 0.485); insulator(S, 1.0, H - 0.485); insulator(S, 0, H + 0.2);
    A(new THREE.BoxGeometry(0.5, 0.07, 0.09), MAT.galv, -0.3, H - 2.0, 0);                  // neutral bracket + spool
    A(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 8), MAT.ceramic, -0.55, H - 1.96, 0);
    A(new THREE.BoxGeometry(0.1, 0.1, 0.12), MAT.dark, 0.2, H - 3.2, 0);                    // cable clamp

    if (xfmr) {
      A(new THREE.BoxGeometry(0.7, 0.12, 0.12), MAT.galv, 0.35, H - 1.4, 0);
      A(new THREE.CylinderGeometry(0.3, 0.3, 0.78, 14), MAT.transformer, 0.55, H - 1.75, 0);
      A(new THREE.CylinderGeometry(0.1, 0.3, 0.12, 14), MAT.transformer, 0.55, H - 1.30, 0);
      A(new THREE.CylinderGeometry(0.04, 0.05, 0.2, 8), MAT.ceramic, 0.55, H - 1.14, 0);
      bar(S, [0.55, H - 1.05, 0], [1.0, H - 0.2, 0], 0.014, MAT.wire, 4);
    }
    if (lampDir !== 0) {                                                                    // cobra-head street light
      const d = lampDir;
      bar(S, [d * 0.18, H - 1.25, 0], [d * 2.1, H - 0.8, 0], 0.04, MAT.galv, 6);
      bar(S, [d * 0.18, H - 2.0, 0], [d * 1.2, H - 0.95, 0], 0.025, MAT.galv, 5);
      S.add(new RoundedBoxGeometry(0.95, 0.16, 0.38, 2, 0.05), MAT.cobra, M(d * 2.25, H - 0.74, 0, 0, 0, d * 0.05));
      D.add(new THREE.BoxGeometry(0.72, 0.025, 0.28), lampGlowMaterial, M(d * 2.25, H - 0.83, 0));
    }
    S.flush(); D.flush();
    const entry = { tpl };
    poleTemplates.set(key, entry);
    return entry;
  }

  // =====================================================================================
  //  runtime records, destruction, respawn
  // =====================================================================================
  const all = [], colliders = [], wires = [];
  const poleSparks = [];
  // Keep the scene's point-light count fixed. Tornado damage can break many
  // poles at once; creating a light for every spark makes Three.js compile a
  // new shader variant for each changing point-light count.
  const SPARK_LIGHT_POOL_SIZE = 8;
  const sparkLightPool = Array.from({ length: SPARK_LIGHT_POOL_SIZE }, () => {
    const light = new THREE.PointLight(0x9be6ff, 0, 10, 1.8);
    scene.add(light);
    return light;
  });
  let time = 0;

  const refreshWire = (rec) => { if (rec && rec.wire) rec.wire.visible = !!rec.next && !rec.dead && !rec.next.dead; };
  function spawnSpark(position, size = 1) {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(6 * 2 * 3);
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    const arcs = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color: 0xc9f3ff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false
    }));
    arcs.frustumCulled = false;
    const group = new THREE.Group();
    group.position.copy(position);
    group.add(arcs);
    const flash = sparkLightPool.find(light => !light.userData.sparkActive) || null;
    if (flash) {
      flash.userData.sparkActive = true;
      flash.position.copy(position);
      flash.distance = 10 * size;
    }
    scene.add(group);
    poleSparks.push({ group, geometry, arcs, flash, life: 0.65, age: 0, size });
  }

  function updatePoleSparks(dt) {
    for (let i = poleSparks.length - 1; i >= 0; i--) {
      const effect = poleSparks[i];
      effect.age += dt;
      effect.life -= dt;
      if (effect.life <= 0) {
        scene.remove(effect.group);
        if (effect.flash) {
          effect.flash.intensity = 0;
          effect.flash.userData.sparkActive = false;
        }
        effect.geometry.dispose();
        effect.arcs.material.dispose();
        poleSparks.splice(i, 1);
        continue;
      }
      const positions = effect.geometry.attributes.position.array;
      for (let branch = 0; branch < 6; branch++) {
        const angle = branch * Math.PI / 3 + Math.sin(effect.age * 39 + branch) * 0.28;
        const length = effect.size * THREE.MathUtils.randFloat(0.35, 1.15);
        const offset = branch * 6;
        positions[offset] = positions[offset + 1] = positions[offset + 2] = 0;
        positions[offset + 3] = Math.cos(angle) * length;
        positions[offset + 4] = THREE.MathUtils.randFloat(-0.65, 0.45) * length;
        positions[offset + 5] = Math.sin(angle) * length;
      }
      effect.geometry.attributes.position.needsUpdate = true;
      effect.arcs.visible = Math.sin(effect.age * 51) > -0.35;
      effect.arcs.material.opacity = THREE.MathUtils.clamp(effect.life * 2.4, 0, 1);
      if (effect.flash) effect.flash.intensity = effect.arcs.visible ? 8 * Math.min(1, effect.life * 3) : 0;
    }
  }

  // Keep enough apparent thickness to avoid subpixel aliasing at distance;
  // finer tessellation smooths the cable profile without making it look bulky.
  const WIRE_SEGMENTS = 24, WIRE_RADIAL_SEGMENTS = 6, WIRE_RADIUS = 0.022;
  function createFlexibleWire(prev, next) {
    const geometry = new THREE.BufferGeometry();
    const ringSize = WIRE_RADIAL_SEGMENTS + 1;
    const verticesPerWire = (WIRE_SEGMENTS + 1) * ringSize;
    const positions = new Float32Array(POLE_WIRES.length * verticesPerWire * 3);
    const indices = [];
    for (let wire = 0; wire < POLE_WIRES.length; wire++) {
      const base = wire * verticesPerWire;
      for (let along = 0; along < WIRE_SEGMENTS; along++) {
        for (let around = 0; around < WIRE_RADIAL_SEGMENTS; around++) {
          const a = base + along * ringSize + around, b = a + ringSize;
          indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(positions.length), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setIndex(indices);
    // Give each span its own opacity so distant subpixel wires fade smoothly
    // instead of turning into a hard, speckled horizon line.
    const wireMaterial = MAT.wire.clone();
    wireMaterial.transparent = true;
    wireMaterial.depthWrite = false;
    const mesh = new THREE.Mesh(geometry, wireMaterial);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return {
      mesh, geometry, material: wireMaterial, next,
      cables: POLE_WIRES.map((spec, index) => ({ spec, phase: index * 1.71 + prev.x * 0.017 + prev.z * 0.013 }))
    };
  }

  function updateFlexibleWire(rec, tornadoes, storm, playerPosition, dt = 0) {
    const link = rec.wireData;
    if (!link) return;
    const next = link.next;
    const live = !!next && !rec.dead && !next.dead && rec.state === 'alive' && next.state === 'alive';
    if (!live) { link.mesh.visible = false; link.calmBuilt = false; return; }
    const aPos = rec.group.position, bPos = next.group.position;
    const distanceSq = !playerPosition ? 0 : Math.min(
      (aPos.x - playerPosition.x) ** 2 + (aPos.z - playerPosition.z) ** 2,
      (bPos.x - playerPosition.x) ** 2 + (bPos.z - playerPosition.z) ** 2
    );
    const distance = Math.sqrt(distanceSq);
    const visibility = playerPosition ? 1 - THREE.MathUtils.smoothstep(distance, 105, 205) : 1;
    link.material.opacity = visibility;
    link.mesh.visible = visibility > 0.015;
    if (!link.mesh.visible) return;
    const positions = link.geometry.attributes.position.array;
    const normals = link.geometry.attributes.normal.array;
    const ringSize = WIRE_RADIAL_SEGMENTS + 1;
    const verticesPerWire = (WIRE_SEGMENTS + 1) * ringSize;
    const { up, tangent, side, normal, center, before, after, start, end, midpoint } = wireScratch;

    for (let wi = 0; wi < link.cables.length; wi++) {
      const cable = link.cables[wi], { spec } = cable;
      rec.group.localToWorld(start.set(spec.x, spec.y, 0));
      next.group.localToWorld(end.set(spec.x, spec.y, 0));
      midpoint.copy(start).add(end).multiplyScalar(0.5);
      const span = start.distanceTo(end);
      const baseSag = Math.min(5.5, span * 0.011) * spec.sag;
      let vortexLoad = 0, vortexSideX = 0, vortexSideZ = 0;
      for (const tornado of tornadoes) {
        const dx = midpoint.x - tornado.group.position.x, dz = midpoint.z - tornado.group.position.z;
        const distance = Math.hypot(dx, dz), range = (tornado.outerRadius || 45) * 1.8;
        if (distance >= range) continue;
        const load = (tornado.lifecycleStrength ?? 1) * Math.pow(1 - distance / range, 2);
        if (load > vortexLoad) {
          vortexLoad = load;
          const invDistance = 1 / Math.max(distance, 0.01);
          vortexSideX = -dz * invDistance * (tornado.spinDirection || 1);
          vortexSideZ = dx * invDistance * (tornado.spinDirection || 1);
        }
      }

      const vertexOffset = wi * verticesPerWire;
      for (let along = 0; along <= WIRE_SEGMENTS; along++) {
        const t = along / WIRE_SEGMENTS, curve = Math.sin(Math.PI * t);
        const gust = Math.sin(time * 2.1 + cable.phase + t * 4) * (0.04 + storm * 0.32);
        center.lerpVectors(start, end, t);
        center.y -= baseSag * 4 * t * (1 - t);
        center.y += curve * (gust + vortexLoad * 0.9);
        center.x += curve * (WIND_X * gust + vortexSideX * vortexLoad * 1.8);
        center.z += curve * (WIND_Z * gust + vortexSideZ * vortexLoad * 1.8);
        before.lerpVectors(start, end, Math.max(0, t - 1 / WIRE_SEGMENTS));
        after.lerpVectors(start, end, Math.min(1, t + 1 / WIRE_SEGMENTS));
        tangent.subVectors(after, before).normalize();
        side.crossVectors(tangent, up);
        if (side.lengthSq() < 1e-5) side.set(1, 0, 0); else side.normalize();
        normal.crossVectors(tangent, side).normalize();
        for (let around = 0; around <= WIRE_RADIAL_SEGMENTS; around++) {
          const [cosAngle, sinAngle] = WIRE_RING[around];
          const offset = (vertexOffset + along * ringSize + around) * 3;
          const nx = side.x * cosAngle + normal.x * sinAngle;
          const ny = side.y * cosAngle + normal.y * sinAngle;
          const nz = side.z * cosAngle + normal.z * sinAngle;
          positions[offset] = center.x + nx * WIRE_RADIUS;
          positions[offset + 1] = center.y + ny * WIRE_RADIUS;
          positions[offset + 2] = center.z + nz * WIRE_RADIUS;
          normals[offset] = nx;
          normals[offset + 1] = ny;
          normals[offset + 2] = nz;
        }
      }
    }
    link.geometry.attributes.position.needsUpdate = true;
    link.geometry.attributes.normal.needsUpdate = true;
  }

  function snapWireSpark(owner) {
    if (!owner?.wireData || !owner.next) return;
    const spec = POLE_WIRES[0];
    const a = owner.group.localToWorld(V(spec.x, spec.y, 0));
    const b = owner.next.group.localToWorld(V(spec.x, spec.y, 0));
    spawnSpark(a.lerp(b, 0.5), 1.4);
  }

  function setDead(rec, dead) {
    if (dead && !rec.dead && rec.kind === 'pole') {
      spawnSpark(rec.group.localToWorld(V(0, POLE_H - 0.35, 0)), 1.15);
      if (rec.prev?.wireData && !rec.prev.dead) snapWireSpark(rec.prev);
      if (rec.wireData && !rec.wireData.next.dead) snapWireSpark(rec);
    }
    rec.dead = dead;
    refreshWire(rec);
    refreshWire(rec.prev);
  }
  function hitBy(x, z, list) {
    for (const t of list) {
      if ((t.lifecycleStrength ?? 1) < 0.35) continue;
      const dx = x - t.group.position.x, dz = z - t.group.position.z;
      if (dx * dx + dz * dz <= t.dangerRadius * t.dangerRadius) return t;
    }
    return null;
  }
  const rankOf = (t) => RANK[t.class?.name] || 0;

  function startFlight(rec, t) {
    wakeTransforms(rec.group);
    const wp = t.group.position;
    let rx = rec.x - wp.x, rz = rec.z - wp.z;
    const l = Math.hypot(rx, rz) || 1; rx /= l; rz /= l;
    const tx = -rz * t.spinDirection, tz = rx * t.spinDirection, r = rankOf(t);
    const sp = FLIGHT_SPEED[r], lift = FLIGHT_LIFT[r];
    rec.state = 'flying'; rec.timer = 0; rec.hidden = false;
    rec.vel = V(rx * sp + tx * sp * 0.3 + THREE.MathUtils.randFloatSpread(2), lift, rz * sp + tz * sp * 0.3 + THREE.MathUtils.randFloatSpread(2));
    rec.spin = V(THREE.MathUtils.randFloatSpread(6), THREE.MathUtils.randFloatSpread(6), THREE.MathUtils.randFloatSpread(6));
    setDead(rec, true);
  }
  function startTopple(rec, t) {
    wakeTransforms(rec.group);
    const wp = t.group.position;
    let fx = rec.x - wp.x, fz = rec.z - wp.z;
    const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    rec.state = 'falling'; rec.timer = 0; rec.hidden = false;
    rec.fallAxis = V(fz, 0, -fx);
    rec.fallDur = 1.4 + Math.random() * 0.6;
    rec.yawQ = new THREE.Quaternion().setFromAxisAngle(_up, rec.yaw);
    setDead(rec, true);
  }
  function stepDead(rec, dt) {
    const g = rec.group;
    if (rec.state === 'flying') {
      rec.timer += dt;
      g.position.addScaledVector(rec.vel, dt);
      rec.vel.y -= 14 * dt;
      g.rotation.x += rec.spin.x * dt; g.rotation.y += rec.spin.y * dt; g.rotation.z += rec.spin.z * dt;
      if (rec.timer > 5 || (rec.timer > 1 && g.position.y < rec.groundY - 0.5)) { g.visible = false; rec.hidden = true; rec.state = 'down'; rec.timer = 0; }
    } else if (rec.state === 'falling') {
      rec.timer += dt;
      const k = Math.min(1, rec.timer / rec.fallDur);
      g.quaternion.setFromAxisAngle(rec.fallAxis, (PI / 2 - 0.06) * k * k).multiply(rec.yawQ);
      if (k >= 1) {
        rec.state = 'down'; rec.timer = 0;
        if (staticWorld && !rec.fallCol) {                        // a toppled pole lies across the road: solid until it is cleared
          const fx = -rec.fallAxis.z, fz = rec.fallAxis.x, L = POLE_H;
          rec.fallCol = staticWorld.add({ x: rec.x + fx * L / 2, z: rec.z + fz * L / 2, hw: 0.24, hd: L / 2, rot: Math.atan2(fx, fz), height: 0.5, tag: 'fallen-pole' });
        }
      }
    } else {                                                    // 'down'
      rec.timer += dt;
      if (!rec.hidden && rec.timer > LIE_TIME) { g.visible = false; rec.hidden = true; if (rec.fallCol) { staticWorld.remove(rec.fallCol); rec.fallCol = null; } }
      if (rec.timer > RESPAWN_AFTER) tryRespawn(rec);
    }
  }
  function tryRespawn(rec) {
    const pp = getPlayerPosition();
    if (pp && Math.hypot(pp.x - rec.x, pp.z - rec.z) < 70) return;                       // no pop-in
    for (const t of getTornadoes()) if (Math.hypot(rec.x - t.group.position.x, rec.z - t.group.position.z) < t.dangerRadius + 80) return;
    if (rec.fallCol) { staticWorld.remove(rec.fallCol); rec.fallCol = null; }
    rec.group.position.set(rec.x, rec.groundY, rec.z);
    rec.group.rotation.set(0, rec.yaw, 0);
    rec.group.visible = true; rec.hidden = false;
    if (rec.head) rec.head.rotation.set(0, 0, 0);
    rec.state = 'alive';
    if (rec.kind === 'pole') freezeTransforms(rec.group);
    else if (rec.kind === 'signal') freezeSignalStaticParts(rec.group, rec.head);
    setDead(rec, false);
  }

  function sway(rec, storm, tornadoes) {
    let amp = 0.015 + storm * 0.07;
    for (const t of tornadoes) {
      const d = Math.hypot(t.group.position.x - rec.x, t.group.position.z - rec.z), range = t.outerRadius * 2.4;
      if (d < range) amp += 0.55 * Math.pow(1 - d / range, 1.5) * (t.lifecycleStrength ?? 1);
    }
    amp = Math.min(amp, 0.8);
    const ph = rec.phase;
    rec.head.rotation.set(Math.sin(time * 1.1 + ph) * amp, Math.sin(time * 0.45 + ph * 2) * amp * 0.7, Math.sin(time * 1.35 + ph * 1.7) * amp * 0.85);
  }

  function updateLights(night) {
    const level = THREE.MathUtils.lerp(1.5, 3.4, night);
    for (let g = 0; g < 2; g++) {
      const [z, x] = phaseAt(time + g * PHASE_STEP);
      for (let k = 0; k < 3; k++) {
        lensMats[g].Z[k].emissiveIntensity = z === k ? level : 0;
        lensMats[g].X[k].emissiveIntensity = x === k ? level : 0;
      }
    }
  }

  // =====================================================================================
  //  public: build
  // =====================================================================================
  function buildSignals() {
    const staticTpl = buildSignalStaticTemplate();
    const heads = [buildHeadTemplate(0), buildHeadTemplate(1)];
    for (const region of cityRegions) {
      for (let xi = -roadLayout.count; xi <= roadLayout.count; xi++) {
        for (let zi = -roadLayout.count; zi <= roadLayout.count; zi++) {
          if (!signalRule(xi, zi)) continue;
          const cx = region.centerX + xi * roadLayout.spacing, cz = region.centerZ + zi * roadLayout.spacing;
          const group = new THREE.Group();
          group.position.set(cx, 0, cz);
          instance(staticTpl, group);
          const pivot = new THREE.Group();
          pivot.position.set(0, HANG_Y, 0);
          instance(heads[(xi + zi) & 1], pivot);
          group.add(pivot);
          scene.add(group);
          freezeSignalStaticParts(group, pivot);
          const rec = {
            kind: 'signal', group, head: pivot, x: cx, z: cz, groundY: 0, yaw: 0, minRank: 3,
            state: 'alive', dead: false, hidden: false, phase: (xi * 7 + zi * 13) * 0.41, prev: null, next: null, wire: null
          };
          all.push(rec);
          for (const c of SIG_COLLIDERS) colliders.push({ x: cx + c.x, z: cz + c.z, r: c.r, rec });
        }
      }
    }
  }

  // segments: [{ax,az,bx,bz,halfWidth}]  (the project's RING_ROAD_SEGMENTS works as-is)
  function buildPoles({ segments, rnd, isClear, spacing = 48, endClear = 62, minGap = 14 }) {
    const placed = [];
    for (const s of segments) {
      const path = s.points || [{ x: s.ax, z: s.az }, { x: s.bx, z: s.bz }];
      const lengths = [], totalLength = path.slice(1).reduce((sum, p, i) => {
        const a = path[i], len = Math.hypot(p.x - a.x, p.z - a.z);
        lengths.push(len);
        return sum + len;
      }, 0);
      const L = totalLength;
      if (L < endClear * 2 + 30) continue;                       // keep clear of smoothed road corners
      const side = rnd() < 0.5 ? -1 : 1, off = s.halfWidth + 4.4;
      let prev = null;
      for (let d = endClear; d <= L - endClear;) {
        let walked = 0, segmentIndex = 0;
        while (segmentIndex < lengths.length - 1 && walked + lengths[segmentIndex] < d) {
          walked += lengths[segmentIndex++];
        }
        const a = path[segmentIndex], b = path[segmentIndex + 1];
        const segmentLength = lengths[segmentIndex] || 1;
        const t = THREE.MathUtils.clamp((d - walked) / segmentLength, 0, 1);
        const ux = (b.x - a.x) / segmentLength, uz = (b.z - a.z) / segmentLength;
        const lx = uz, lz = -ux;                                 // local +x in world
        const x = a.x + (b.x - a.x) * t + lx * side * off;
        const z = a.z + (b.z - a.z) * t + lz * side * off;
        const yaw = Math.atan2(ux, uz);
        const nextSpacing = spacing * (0.92 + rnd() * 0.16);
        if (!isClear(x, z) || placed.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < minGap * minGap)) {
          d += nextSpacing;
          continue;
        }
        const xfmr = rnd() < 0.2, lampDir = rnd() < 0.18 ? -side : 0;   // lamp arm points toward the road
        const groundY = terrainHeightAt(x, z);
        const group = new THREE.Group();
        group.position.set(x, groundY, z);
        group.rotation.y = yaw;
        instance(getPoleTemplate(xfmr, lampDir).tpl, group);
        scene.add(group);
        freezeTransforms(group);
        const rec = {
          kind: 'pole', group, x, z, groundY, yaw, minRank: 1, state: 'alive', dead: false, hidden: false,
          phase: 0, prev, next: null, wire: null
        };
        // Keep a wire across one skipped pole location, but avoid spanning a
        // long stretch when several locations are blocked.
        if (prev && Math.hypot(x - prev.x, z - prev.z) <= spacing * 2.2) {
          prev.wireData = createFlexibleWire(prev, rec);
          prev.wire = prev.wireData.mesh;
          wires.push(prev);
          prev.next = rec;
          updateFlexibleWire(prev, [], 0, null);
        }
        placed.push(rec);
        all.push(rec);
        colliders.push({ x, z, r: 0.32, rec });
        prev = rec;
        d += nextSpacing;
      }
    }
    return placed.length;
  }

  // =====================================================================================
  //  public: per frame / collision
  // =====================================================================================
  function update(dt) {
    time += dt;
    updatePoleSparks(dt);
    const pp = getPlayerPosition(), tornadoes = getTornadoes(), storm = getStorm();
    updateLights(getNight());
    if (pp) {
      for (const rec of all) {
        if (rec.state !== 'alive') { stepDead(rec, dt); continue; }
        const dx = rec.x - pp.x, dz = rec.z - pp.z, d2 = dx * dx + dz * dz;
        const vis = d2 < CULL2;
        if (rec.group.visible !== vis) rec.group.visible = vis;
        if (!vis) continue;
        const t = hitBy(rec.x, rec.z, tornadoes);
        if (t) {
          const r = rankOf(t);
          if (r >= rec.minRank) {
            if (rec.kind === 'pole' && r === rec.minRank) startTopple(rec, t); else startFlight(rec, t);
            continue;
          }
        }
        if (rec.kind === 'signal' && d2 < SWAY2) sway(rec, storm, tornadoes);
      }
    }
    for (const rec of wires) updateFlexibleWire(rec, tornadoes, storm, pp, dt);
  }

  function resolveCollision(vehicle, margin = 0.12, onCollision = null) {
    let hit = false;
    for (const c of colliders) {
      if (c.rec.state !== 'alive') continue;
      if (Math.abs(vehicle.position.x-c.x)>9 || Math.abs(vehicle.position.z-c.z)>9) continue;
      hit = resolveVehicleCircle(vehicle,c.x,c.z,c.r+margin,onCollision) || hit;
    }
    return hit;
  }

  return {
    buildSignals, buildPoles, update, resolveCollision,
    isSignalized: (xi, zi) => signalRule(xi, zi),
    get stats() { return { signals: all.filter(r => r.kind === 'signal').length, poles: all.filter(r => r.kind === 'pole').length }; }
  };
}
