// cellCloudRig.js - parent clouds for storm cells, built in the game's OWN vertical scale.
//
// Why this exists: in this game the funnel is 85 m tall * tornado.size (EF1 = 85 m ... EF5 = 510 m) and its
// top radius is 35 * 3 * size. A cloud only looks connected if its base sits at ~85 * size, so the cloud
// base here FOLLOWS the tornado's size: it rises as the tornado grows and sinks as it shrinks.
//
// Per storm cell (exists BEFORE the tornado, so a supercell has clouds):
//   deck : a rotating ceiling of flattened puffs (4 instanced shells = 4 draw calls) centred on the cell
//   wall : a wall cloud that lowers from the deck at the tornado's spot (rear-right of the motion);
//          its bottom always lands on the funnel top, so the funnel visibly hangs from it
// The tornado's own cloudCluster / wallCloud should be hidden (see the notes in the reply).

import * as THREE from 'three';

const TUNE = {
  funnelHeight: 85,        // CylinderGeometry height in createTornado
  funnelTopRadius: 105,    // 35 * 3, multiplied by tornado.size
  minBase: 110,            // lowest the deck base ever sits (m)
  alongRadiusScale: 1.3,   // matches the radar cell's along-track cloud footprint
  crossRadiusScale: 0.85,  // matches the radar cell's cross-track cloud footprint
  wallRadiusFrac: 0.20,    // wall cloud radius = this * cell radius
  spin: 0.10,              // rad/s, mesocyclone rotation of the deck
  follow: 1.2,             // how fast base/radius chase their targets (1/s)
  mergeDuration: 12,       // seconds for a collided smaller cell to blend into the larger cell
  mergeContactMargin: 60   // allow for one server snapshot interval of storm motion
};

// inner -> outer. r0..r1 in deck radii, thick in metres. Colours/opacity are the main look knobs.
// All shells share ONE colour matching the tornado's cluster cloud (main.js shellColors[0]).
const SHELLS = [
  { n: 52,  r0: 0.00, r1: 0.48, color: 0x969da2, opacity: 0.72, thick: 48 },
  { n: 88,  r0: 0.25, r1: 0.60, color: 0x969da2, opacity: 0.66, thick: 44 },
  { n: 126, r0: 0.50, r1: 0.85, color: 0x969da2, opacity: 0.58, thick: 38 },
  { n: 164, r0: 0.75, r1: 1.00, color: 0x969da2, opacity: 0.48, thick: 32 }
];
// Wall cloud stays shaded, but is lifted slightly so the supercell remains readable.
const WALL = { n: 36, color: 0x858c91, opacity: 0.85 };

const puffGeo = new THREE.SphereGeometry(1, 16, 12);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3();
const rnd = THREE.MathUtils.randFloat;

function makeMat(color, opacity) {
  return new THREE.MeshLambertMaterial({
    color, transparent: true, opacity, depthWrite: false, fog: false,
    emissive: 0x282b2e
  });
}

// Deck puffs live in "deck radii" horizontally (the group's x/z scale = deck radius in metres)
// and in metres vertically (the group's y scale stays 1).
function fillShell(mesh, s) {
  for (let i = 0; i < s.n; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = THREE.MathUtils.lerp(s.r0, s.r1, Math.sqrt(Math.random()));
    _p.set(Math.cos(a) * r, rnd(-0.3, 1.0) * s.thick, Math.sin(a) * r);
    const w = rnd(0.10, 0.20) * (1 + 0.4 * r);
    _s.set(w, rnd(0.5, 1.0) * s.thick, w * rnd(0.8, 1.2));
    _q.setFromEuler(_e.set(0, Math.random() * Math.PI * 2, 0));
    mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
  }
  mesh.instanceMatrix.needsUpdate = true;
}

// Wall cloud puffs live in a unit cone: radius 1 at the deck (y = 0) narrowing to 0.35 at the tip (y = -1).
// group.scale = (wallRadius, drop in metres, wallRadius)
function fillWall(mesh) {
  for (let i = 0; i < WALL.n; i++) {
    const t = Math.pow(Math.random(), 0.8);
    const a = Math.random() * Math.PI * 2;
    const r = THREE.MathUtils.lerp(1.0, 0.35, t) * Math.sqrt(Math.random());
    _p.set(Math.cos(a) * r, -t, Math.sin(a) * r);
    const w = THREE.MathUtils.lerp(0.42, 0.28, t);
    _s.set(w, 0.30, w);
    _q.setFromEuler(_e.set(0, Math.random() * Math.PI * 2, 0));
    mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
  }
  mesh.instanceMatrix.needsUpdate = true;
}

export function createCellCloudRig({ scene, getTornadoSize, getTornadoHeight }) {
  const rigs = new Map();   // cell id -> rig

  function build() {
    const deck = new THREE.Group();
    const shells = SHELLS.map((s) => {
      const mesh = new THREE.InstancedMesh(puffGeo, makeMat(s.color, s.opacity), s.n);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      fillShell(mesh, s);
      deck.add(mesh);
      return { mesh, opacity: s.opacity, base: new THREE.Color(s.color) };
    });
    const wallGroup = new THREE.Group();
    const wallMesh = new THREE.InstancedMesh(puffGeo, makeMat(WALL.color, WALL.opacity), WALL.n);
    wallMesh.frustumCulled = false;
    wallMesh.renderOrder = 3;
    fillWall(wallMesh);
    wallGroup.add(wallMesh);
    scene.add(deck);
    scene.add(wallGroup);
    return {
      deck, shells, wallGroup, wallMesh,
      wallBase: new THREE.Color(WALL.color),
      base: 0, R: 0, fresh: true
    };
  }

  function dispose(rig) {
    scene.remove(rig.deck);
    scene.remove(rig.wallGroup);
    for (const sh of rig.shells) sh.mesh.material.dispose();
    rig.wallMesh.material.dispose();
  }

  // cells: [{ id, x, z, radius, intensity, wall, hasTornado, tornadoId, tornadoSize, ax, az }]
  function update(dt, cells, light = 1) {
    const seen = new Set();
    for (const c of cells) {
      if (c.intensity < 0.03) continue;
      seen.add(c.id);
      let rig = rigs.get(c.id);
      if (!rig) { rig = build(); rigs.set(c.id, rig); }
      rig.merge = null;

      // size that decides the height: the real tornado when there is one, a modest guess while it organises
      const wall = c.wall || 0;
      // A supercell organizes from a small, ragged updraft into a broad rotating
      // cloud shield. Use the server's smooth developing/decaying intensity as
      // that growth envelope instead of creating the whole deck at full size.
      const growth = THREE.MathUtils.smoothstep(c.intensity, 0.02, 0.58);
      const s = c.hasTornado ? Math.max(1, getTornadoSize(c)) : 1 + 0.8 * wall;
      const funnelTop = c.hasTornado && getTornadoHeight
        ? getTornadoHeight(c)
        : TUNE.funnelHeight * s;
      const matureBase = Math.max(TUNE.minBase, funnelTop * 1.15 + 20);
      const targetBase = THREE.MathUtils.lerp(TUNE.minBase * 0.72, matureBase, growth);
      const targetR = Math.max(1, c.radius) * growth;
      if (rig.fresh) { rig.base = targetBase; rig.R = targetR; rig.fresh = false; }
      const k = 1 - Math.exp(-dt * TUNE.follow);
      rig.base += (targetBase - rig.base) * k;
      rig.R += (targetR - rig.R) * k;

      rig.deck.position.set(c.x, rig.base, c.z);
      rig.deck.scale.set(rig.R * TUNE.alongRadiusScale, Math.max(0.08, growth), rig.R * TUNE.crossRadiusScale);
      rig.deck.rotation.y = Math.atan2(-(c.dirZ || 0), c.dirX || 1);
      rig.lastCell = {
        x: c.x, z: c.z, radius: c.radius, intensity: c.intensity,
        ax: c.ax ?? c.x, az: c.az ?? c.z
      };
      const spinDirection = c.spinDirection ?? 1;
      for (let i = 0; i < rig.shells.length; i++) {
        const sh = rig.shells[i];
        sh.mesh.rotation.y += dt * TUNE.spin * (1 - 0.15 * i) * spinDirection;
        sh.mesh.material.opacity = sh.opacity * c.intensity * growth;
        sh.mesh.material.color.copy(sh.base).multiplyScalar(light);
      }

      // wall cloud: hangs from the deck at the tornado's spot, bottom lands on the funnel top
      const drop = Math.max(0.01, (rig.base - (funnelTop - 5)) * wall);
      const Rw = Math.max(0.1, TUNE.wallRadiusFrac * c.radius * growth);
      rig.wallGroup.position.set(c.ax, rig.base, c.az);
      rig.wallGroup.scale.set(Rw, drop, Rw);
      rig.wallMesh.material.opacity = WALL.opacity * wall * c.intensity * growth;
      rig.wallMesh.material.color.copy(rig.wallBase).multiplyScalar(light);
      rig.wallGroup.visible = wall > 0.02;
      rig.wallMesh.rotation.y += dt * TUNE.spin * 2.5 * spinDirection;
    }
    const activeCells = cells.filter(c => c.intensity >= 0.03);
    const cellsById = new Map(activeCells.map(c => [c.id, c]));
    for (const [id, rig] of rigs) {
      if (seen.has(id)) continue;

      if (!rig.merge && rig.lastCell?.intensity > 0.12) {
        let target = null, bestDistance = Infinity;
        for (const c of activeCells) {
          if (c.id === id || c.radius < rig.lastCell.radius * 0.9) continue;
          const distance = Math.hypot(rig.lastCell.x - c.x, rig.lastCell.z - c.z);
          if (distance <= rig.lastCell.radius + c.radius + TUNE.mergeContactMargin && distance < bestDistance) {
            target = c;
            bestDistance = distance;
          }
        }
        if (target) {
          rig.merge = {
            targetId: target.id,
            elapsed: 0,
            fromX: rig.deck.position.x,
            fromY: rig.deck.position.y,
            fromZ: rig.deck.position.z,
            fromScale: rig.deck.scale.clone(),
            fromWallX: rig.wallGroup.position.x,
            fromWallY: rig.wallGroup.position.y,
            fromWallZ: rig.wallGroup.position.z,
            fromWallScale: rig.wallGroup.scale.clone(),
            intensity: rig.lastCell.intensity
          };
        }
      }

      if (!rig.merge) {
        dispose(rig);
        rigs.delete(id);
        continue;
      }

      const merge = rig.merge;
      const target = cellsById.get(merge.targetId);
      if (!target) {
        dispose(rig);
        rigs.delete(id);
        continue;
      }
      merge.elapsed += dt;
      const progress = THREE.MathUtils.smoothstep(merge.elapsed / TUNE.mergeDuration, 0, 1);
      const fade = 1 - progress;
      const targetRig = rigs.get(target.id);
      const targetX = target.x, targetZ = target.z;
      const targetY = targetRig?.base ?? TUNE.minBase;
      rig.deck.position.set(
        THREE.MathUtils.lerp(merge.fromX, targetX, progress),
        THREE.MathUtils.lerp(merge.fromY, targetY, progress),
        THREE.MathUtils.lerp(merge.fromZ, targetZ, progress)
      );
      rig.deck.scale.set(merge.fromScale.x * fade, merge.fromScale.y * fade, merge.fromScale.z * fade);
      rig.wallGroup.position.set(
        THREE.MathUtils.lerp(merge.fromWallX, target.ax ?? targetX, progress),
        THREE.MathUtils.lerp(merge.fromWallY, targetY, progress),
        THREE.MathUtils.lerp(merge.fromWallZ, target.az ?? targetZ, progress)
      );
      rig.wallGroup.scale.set(merge.fromWallScale.x * fade, merge.fromWallScale.y * fade, merge.fromWallScale.z * fade);
      for (const sh of rig.shells) sh.mesh.material.opacity = sh.opacity * merge.intensity * fade;
      rig.wallMesh.material.opacity = WALL.opacity * merge.intensity * fade;

      if (progress >= 1) {
        dispose(rig);
        rigs.delete(id);
      }
    }
  }

  return { update, dispose: () => { for (const rig of rigs.values()) dispose(rig); rigs.clear(); }, tune: TUNE };
}
