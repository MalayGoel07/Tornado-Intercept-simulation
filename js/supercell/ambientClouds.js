import * as THREE from 'three';

const CLOUD_COUNT = 32;
const CLOUDS_PER_CLUSTER = 5;
const CLOUD_HEIGHT = 85 * 2.5; // EF3 funnel height in the game's world scale
// Keep the ambient cloud field anchored to the map instead of recentering it
// around the camera (which makes clouds appear to follow the vehicle).
const CLOUD_EXTENT = 2200;
const CLOUD_CENTER_X = 0;
const CLOUD_CENTER_Z = 1100;
const WIND = new THREE.Vector2(0.94, 0.34).normalize();
const WIND_SPEED = 5.5;
const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _rotation = new THREE.Quaternion();
const _color = new THREE.Color();
const CLOUD_WHITE = new THREE.Color(0xf5f7fa);
const CLOUD_STORM = new THREE.Color(0x78828c);

function smoothstep(a, b, x) {
  const t = THREE.MathUtils.clamp((x - a) / Math.max(0.001, b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function createAmbientClouds(scene) {
  const geometry = new THREE.SphereGeometry(1, 14, 10);
  const material = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
    fog: true
  });
  const puffCount = CLOUD_COUNT * CLOUDS_PER_CLUSTER;
  const mesh = new THREE.InstancedMesh(geometry, material, puffCount);
  mesh.userData.noAO = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = -600;
  scene.add(mesh);

  const clusters = [];
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const puffs = [];
    const radius = THREE.MathUtils.randFloat(16, 34);
    for (let j = 0; j < CLOUDS_PER_CLUSTER; j++) {
      const angle = Math.random() * Math.PI * 2;
      const spread = j === 0 ? 0 : Math.sqrt(Math.random()) * radius;
      puffs.push({
        x: Math.cos(angle) * spread,
        z: Math.sin(angle) * spread,
        y: THREE.MathUtils.randFloat(-3, 5),
        sx: THREE.MathUtils.randFloat(15, 29) * (j === 0 ? 1.2 : 1),
        sy: THREE.MathUtils.randFloat(4, 8),
        sz: THREE.MathUtils.randFloat(14, 27)
      });
    }
    const radarRadius = Math.max(...puffs.map((puff) => Math.hypot(puff.x, puff.z) + Math.max(puff.sx, puff.sz)));
    clusters.push({
      x: THREE.MathUtils.randFloat(CLOUD_CENTER_X - CLOUD_EXTENT, CLOUD_CENTER_X + CLOUD_EXTENT),
      z: THREE.MathUtils.randFloat(CLOUD_CENTER_Z - CLOUD_EXTENT, CLOUD_CENTER_Z + CLOUD_EXTENT),
      y: CLOUD_HEIGHT + THREE.MathUtils.randFloatSpread(16),
      radarRadius,
      puffs
    });
  }

  function update(dt, stormCells = []) {
    let index = 0;
    for (const cloud of clusters) {
      cloud.x += WIND.x * WIND_SPEED * dt;
      cloud.z += WIND.y * WIND_SPEED * dt;
      if (cloud.x > CLOUD_CENTER_X + CLOUD_EXTENT) cloud.x -= CLOUD_EXTENT * 2;
      else if (cloud.x < CLOUD_CENTER_X - CLOUD_EXTENT) cloud.x += CLOUD_EXTENT * 2;
      if (cloud.z > CLOUD_CENTER_Z + CLOUD_EXTENT) cloud.z -= CLOUD_EXTENT * 2;
      else if (cloud.z < CLOUD_CENTER_Z - CLOUD_EXTENT) cloud.z += CLOUD_EXTENT * 2;

      let stormShade = 0;
      for (const cell of stormCells) {
        const distance = Math.hypot(cloud.x - cell.x, cloud.z - cell.z);
        const radius = Math.max(100, cell.radius || 100);
        const proximity = 1 - smoothstep(radius * 0.55, radius * 2.4, distance);
        stormShade = Math.max(stormShade, proximity * (cell.intensity ?? 0));
      }
      _color.copy(CLOUD_WHITE).lerp(CLOUD_STORM, stormShade * 0.68);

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
    getRadarClouds() {
      return clusters.map((cloud, index) => ({
        id: `visible-cloud-${index}`,
        x: cloud.x,
        z: cloud.z,
        radius: cloud.radarRadius,
        intensity: 0.28,
        dirX: WIND.x,
        dirZ: WIND.y,
        cloudOnly: true
      }));
    },
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    }
  };
}
