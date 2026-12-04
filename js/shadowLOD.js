// shadowLOD.js - keeps small, far-away objects out of the sun shadow pass.
//
// The shadow camera is a 120 m box that follows the vehicle. Three.js already skips casters outside that box,
// but inside it every little prop (poles, signs, bits of fence) still costs a draw call, and the shadow of a
// small object 50+ m away is a few pixels. Beyond `near` metres from the vehicle, meshes smaller than
// `bigRadius` stop casting. Big meshes (buildings, terrain, vehicles' bodies) always keep casting.
//
// Safe by construction: it only ever turns castShadow off for meshes that had it on, remembers that in
// userData.__sLOD, and turns it back on when the object is near again. Instanced meshes are never touched
// (their position is the origin, not where the instances are). Opt out per object: userData.noShadowLOD = true.
import * as THREE from 'three';

export function createShadowCasterLOD({ scene, near = 40, hysteresis = 4, bigRadius = 1.6, rescanSeconds = 4, updateMs = 250 }) {
  const tune = { enabled: true, near, hysteresis, bigRadius };
  const list = [];
  const _c = new THREE.Vector3();
  let lastScan = -1e9, lastUpdate = -1e9;
  let culled = 0, managed = 0;

  function rescan(now) {
    lastScan = now;
    list.length = 0;
    scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.geometry || o.userData.noShadowLOD) return;
      if (!o.castShadow && !o.userData.__sLOD) return;
      const g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (!g.boundingSphere) return;
      list.push(o);
    });
  }

  // Call at every shadow refresh. cx/cz = vehicle position.
  function update(cx, cz) {
    const now = performance.now();
    if (!tune.enabled) { if (managed) restoreAll(); return; }
    if (now - lastScan > rescanSeconds * 1000) rescan(now);
    if (now - lastUpdate < updateMs) return;
    lastUpdate = now;
    const offDist = tune.near, onDist = tune.near - tune.hysteresis;
    culled = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      if (!o.parent) { list.splice(i, 1); continue; }
      const ud = o.userData;
      // A mesh found for the first time may not have a valid world matrix yet: just note it, manage it next scan.
      if (!ud.__sSeen) { ud.__sSeen = true; continue; }
      const bs = o.geometry.boundingSphere;
      const r = bs.radius * o.matrixWorld.getMaxScaleOnAxis();
      if (r >= tune.bigRadius) {
        if (ud.__sLOD) { o.castShadow = true; ud.__sLOD = false; managed--; }
        continue;
      }
      _c.copy(bs.center).applyMatrix4(o.matrixWorld);
      const dx = _c.x - cx, dz = _c.z - cz;
      const d = Math.sqrt(dx * dx + dz * dz) - r;
      if (ud.__sLOD) {
        if (d < onDist) { o.castShadow = true; ud.__sLOD = false; managed--; } else culled++;
      } else if (o.castShadow && d > offDist) {
        o.castShadow = false; ud.__sLOD = true; managed++; culled++;
      }
    }
  }

  function restoreAll() {
    for (const o of list) if (o.userData.__sLOD) { o.castShadow = true; o.userData.__sLOD = false; }
    managed = 0; culled = 0;
  }

  return { update, restoreAll, tune, stats: () => ({ tracked: list.length, shadowCulled: culled }) };
}
