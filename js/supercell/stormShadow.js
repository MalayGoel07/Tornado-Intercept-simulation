// stormShadow.js - soft ground shadow under each supercell, visible when looking at the storm from outside.
// Once you are inside it, the real lights dim instead (updateWeather), so the shadow fades out.
import * as THREE from 'three';

function shadowTexture(size = 128) {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / size * 2 - 1, y = (j + 0.5) / size * 2 - 1;
      const a = Math.atan2(y, x);
      const r = Math.hypot(x, y) * (1 + 0.07 * Math.sin(a * 5) + 0.04 * Math.sin(a * 11 + 2));   // ragged rim
      const v = Math.round(255 * (1 - THREE.MathUtils.smoothstep(r, 0.45, 0.9)));
      data.set([v, v, v, 255], (j * size + i) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createStormShadows(scene) {
  const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const alphaMap = shadowTexture();
  const meshes = new Map();

  function update(cells, cameraCover, night) {
    const seen = new Set();
    for (const c of cells) {
      const strength = Math.min(1, c.intensity * 1.6);
      if (strength < 0.03) continue;
      seen.add(c.id);
      let m = meshes.get(c.id);
      if (!m) {
        m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x05080c, alphaMap, transparent: true, depthWrite: false }));
        m.renderOrder = 1;
        m.userData.noAO = true;
        scene.add(m);
        meshes.set(c.id, m);
      }
      m.position.set(c.x, 1.1, c.z);
      m.rotation.y = Math.atan2(-(c.dirZ || 0), c.dirX || 1);   // stretched along storm motion, like the shelf
      m.scale.set(c.radius * 3.6, 1, c.radius * 2.8);
      m.material.opacity = 0.55 * strength * (1 - cameraCover) * (1 - night);
      m.visible = m.material.opacity > 0.01;
    }
    for (const [id, m] of meshes) {
      if (seen.has(id)) continue;
      scene.remove(m);
      m.material.dispose();
      meshes.delete(id);
    }
  }
  return { update };
}
