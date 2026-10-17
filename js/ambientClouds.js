import * as THREE from 'three';

const CLOUD_COUNT = 48;
const CLOUDS_PER_CLUSTER = 7;
const CLOUD_HEIGHT = 85 * 2.5; // EF3 funnel height in the game's world scale
const CLOUD_EXTENT = 1120;
const WIND = new THREE.Vector2(0.94, 0.34).normalize();
const WIND_SPEED = 5.5;
const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _rotation = new THREE.Quaternion();
const _color = new THREE.Color();
const CLOUD_WHITE = new THREE.Color(0xf5f7fa);
const CLOUD_STORM = new THREE.Color(0x59636f);

function smoothstep(a, b, x) {
  const t = THREE.MathUtils.clamp((x - a) / Math.max(0.001, b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function createAmbientClouds(scene) {
  const geometry = new THREE.SphereGeometry(1, 14, 10);
  const material = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    fog: true
  });
  const puffCount = CLOUD_COUNT * CLOUDS_PER_CLUSTER;
  const mesh = new THREE.InstancedMesh(geometry, material, puffCount);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  scene.add(mesh);

  const clusters = [];
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const puffs = [];
    const radius = THREE.MathUtils.randFloat(24, 58);
    for (let j = 0; j < CLOUDS_PER_CLUSTER; j++) {
      const angle = Math.random() * Math.PI * 2;
      const spread = j === 0 ? 0 : Math.sqrt(Math.random()) * radius;
      puffs.push({
        x: Math.cos(angle) * spread,
        z: Math.sin(angle) * spread,
        y: THREE.MathUtils.randFloat(-4, 8),
        sx: THREE.MathUtils.randFloat(24, 48) * (j === 0 ? 1.25 : 1),
        sy: THREE.MathUtils.randFloat(7, 13),
        sz: THREE.MathUtils.randFloat(22, 42)
      });
    }
    clusters.push({
      x: THREE.MathUtils.randFloatSpread(CLOUD_EXTENT * 2),
      z: THREE.MathUtils.randFloatSpread(CLOUD_EXTENT * 2),
      y: CLOUD_HEIGHT + THREE.MathUtils.randFloatSpread(16),
      puffs
    });
  }

  function update(dt, cameraPosition, stormCells = []) {
    let index = 0;
    for (const cloud of clusters) {
      cloud.x += WIND.x * WIND_SPEED * dt;
      cloud.z += WIND.y * WIND_SPEED * dt;
      let dx = cloud.x - cameraPosition.x;
      let dz = cloud.z - cameraPosition.z;
      if (dx > CLOUD_EXTENT) cloud.x -= CLOUD_EXTENT * 2;
      else if (dx < -CLOUD_EXTENT) cloud.x += CLOUD_EXTENT * 2;
      if (dz > CLOUD_EXTENT) cloud.z -= CLOUD_EXTENT * 2;
      else if (dz < -CLOUD_EXTENT) cloud.z += CLOUD_EXTENT * 2;

      let stormShade = 0;
      for (const cell of stormCells) {
        const distance = Math.hypot(cloud.x - cell.x, cloud.z - cell.z);
        const radius = Math.max(100, cell.radius || 100);
        const proximity = 1 - smoothstep(radius * 0.55, radius * 2.4, distance);
        stormShade = Math.max(stormShade, proximity * (cell.intensity ?? 0));
      }
      _color.copy(CLOUD_WHITE).lerp(CLOUD_STORM, stormShade * 0.82);

      for (const puff of cloud.puffs) {
        _position.set(cloud.x + puff.x, cloud.y + puff.y, cloud.z + puff.z);
        _scale.set(puff.sx, puff.sy, puff.sz);
        _matrix.compose(_position, _rotation, _scale);
        mesh.setMatrixAt(index, _matrix);
        mesh.setColorAt(index, _color);
        index++;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  return {
    update,
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    }
  };
}
