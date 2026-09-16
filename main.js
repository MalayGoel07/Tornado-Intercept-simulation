import * as THREE from 'three';

// ---------- Basic scene setup ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111b2d);
scene.fog = new THREE.Fog(0x111b2d, 35, 160);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1000);
const SCREEN_SHAKE_STRENGTH = 0.4;
const SCREEN_SHAKE_CORE_BOOST = 3;
const SCREEN_SHAKE_BY_CLASS = {
  EF1: 0.08,
  EF2: 0.14,
  EF3: 0.2,
  EF4: 0.65,
  EF5: 0.9,
};

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

// Audio attempts to start on load and retries after input if the browser blocks autoplay.
const rainAudio = new Audio('rain.wav');
rainAudio.loop = true;
rainAudio.volume = 0.28;
const tornadoAudio = new Audio('tornado.mp3');
tornadoAudio.loop = true;
tornadoAudio.volume = 0;
const tornadoSpawnAlert = 'alert.mp3';
const thunderAudioSources = ['t1.wav', 'close-t2.wav'];
const TORNADO_AUDIO_RANGE = 100;
let audioUnlocked = false;

// ================================
// 🚗 VEHICLE ENGINE SOUNDS
// ================================

const ignitionSound = new Audio('car_ignition.wav');
ignitionSound.volume = 0.7;

const drivingSound = new Audio('car_driving.wav');
drivingSound.loop = true;
drivingSound.volume = 0.4;

let engineStarted = false;

let vehicleWasMoving = false;
function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  rainAudio.play().catch(() => { audioUnlocked = false; });
  tornadoAudio.play().catch(() => { audioUnlocked = false; });
}

window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);
unlockAudio();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Lighting
const originalHemiSky = 0xa7c5e6;
const originalHemiGround = 0x26301e;
const hemiLight = new THREE.HemisphereLight(originalHemiSky, originalHemiGround, 1.1);
scene.add(hemiLight);
scene.add(new THREE.AmbientLight(0x687b9c, 0.25));
const sun = new THREE.DirectionalLight(0xffe6bd, 2.2);
sun.position.set(60, 100, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -100;
sun.shadow.camera.right = 100;
sun.shadow.camera.top = 100;
sun.shadow.camera.bottom = -100;
scene.add(sun);
const rimLight = new THREE.DirectionalLight(0x6ca9ff, 0.8);
rimLight.position.set(-70, 35, -80);
scene.add(rimLight);

// Ground
const groundSize = 800;
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(groundSize, groundSize),
  new THREE.MeshStandardMaterial({ color: 0x263724, roughness: 0.92, metalness: 0.02 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const grid = new THREE.GridHelper(groundSize, 80, 0x445566, 0x333d4d);
scene.add(grid);

// ---------- Roads and buildings ----------
const structures = [];
const largeDebris = [];
const HOUSE_CAP = 30;
const HOUSE_RESPAWN_INTERVAL = 30;
let houseRespawnTimer = 0;
const roadMaterial = new THREE.MeshStandardMaterial({ color: 0x34383d, roughness: 0.95 });
const roadLineMaterial = new THREE.MeshStandardMaterial({ color: 0xd7c979, roughness: 0.8 });
const buildingMaterials = [
  new THREE.MeshStandardMaterial({ color: 0x9b6f52, roughness: 0.9 }),
  new THREE.MeshStandardMaterial({ color: 0x687d8c, roughness: 0.85 }),
  new THREE.MeshStandardMaterial({ color: 0x927f67, roughness: 0.9 }),
];
function addRoad(position, size) {
  const road = new THREE.Group();

  road.position.copy(position);

  const surface = new THREE.Mesh(
    new THREE.BoxGeometry(size.x, 0.08, size.z),
    roadMaterial
  );

  surface.position.y = 0.04;
  road.add(surface);

  const lineLength = Math.max(size.x, size.z) * 0.08;
  const lineWidth = Math.min(size.x, size.z) * 0.08;

  const line = new THREE.Mesh(
    new THREE.BoxGeometry(
      size.x > size.z ? lineLength : lineWidth,
      0.02,
      size.z > size.x ? lineLength : lineWidth
    ),
    roadLineMaterial
  );

  line.position.y = 0.1;
  road.add(line);

  scene.add(road);

  structures.push({
    object: road,
    type: 'road',
    destroyed: false
  });
}

function generateRoads(count, spacing, roadLength) {
  for (let i = -count; i <= count; i++) {

    // Horizontal roads
    addRoad(
      new THREE.Vector3(0, 0, i * spacing),
      new THREE.Vector3(roadLength, 1, 6)
    );

    // Vertical roads
    addRoad(
      new THREE.Vector3(i * spacing, 0, 0),
      new THREE.Vector3(6, 1, roadLength)
    );
  }
}

// Generate road network
generateRoads(3, 75, 600);

function addBuilding(position, width, depth, height, materialIndex) {
  const building = new THREE.Group();
  building.position.copy(position);
  building.userData.collisionHalfWidth = width / 2;
  building.userData.collisionHalfDepth = depth / 2;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    buildingMaterials[materialIndex % buildingMaterials.length]
  );
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  building.add(body);

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(Math.max(width, depth) * 0.72, 1.8, 4),
    new THREE.MeshStandardMaterial({ color: 0x4c4140, roughness: 1 })
  );
  roof.position.y = height + 0.9;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  building.add(roof);
  scene.add(building);
  structures.push({ object: building, type: 'building', destroyed: false });
}

function randomHousePosition() {
  const position = new THREE.Vector3();

  for (let attempt = 0; attempt < 60; attempt++) {

    position.set(
      THREE.MathUtils.randFloatSpread(580),
      0,
      THREE.MathUtils.randFloatSpread(580)
    );

    // Keep buildings away from every generated road
    const roadSpacing = 75;
    const roadWidth = 6;
    const roadClearance = 12;

    const nearVerticalRoad =
      Math.abs(position.x - Math.round(position.x / roadSpacing) * roadSpacing)
      < roadWidth / 2 + roadClearance;

    const nearHorizontalRoad =
      Math.abs(position.z - Math.round(position.z / roadSpacing) * roadSpacing)
      < roadWidth / 2 + roadClearance;

    // Keep buildings away from vehicle spawn
    const nearSpawn = position.length() < 28;

    // Keep buildings separated from each other
    const nearHouse = structures.some((structure) => (
      structure.type === 'building'
      && !structure.destroyed
      && structure.object.position.distanceTo(position) < 22
    ));

    if (
      !nearVerticalRoad &&
      !nearHorizontalRoad &&
      !nearSpawn &&
      !nearHouse
    ) {
      return position.clone();
    }
  }

  return position.clone();
}

function addRandomHouse() {
  addBuilding(
    randomHousePosition(),
    THREE.MathUtils.randFloat(9, 15),
    THREE.MathUtils.randFloat(9, 15),
    THREE.MathUtils.randFloat(5, 10),
    THREE.MathUtils.randInt(0, buildingMaterials.length - 1)
  );
}

while (structures.filter((structure) => structure.type === 'building').length < HOUSE_CAP) {
  addRandomHouse();
}

function createLargeDebris(position, strength) {
  const count = THREE.MathUtils.clamp(Math.round(3 + strength * 1.5), 4, 12);
  for (let i = 0; i < count; i++) {
    const debris = new THREE.Mesh(
      new THREE.BoxGeometry(
        THREE.MathUtils.randFloat(0.45, 1.4) * strength,
        THREE.MathUtils.randFloat(0.35, 1.1) * strength,
        THREE.MathUtils.randFloat(0.45, 1.4) * strength
      ),
      new THREE.MeshStandardMaterial({ color: i % 2 ? 0x5e5146 : 0x747b7d, roughness: 1 })
    );
    debris.position.copy(position);
    debris.position.y = THREE.MathUtils.randFloat(0.5, 2.5);
    debris.userData.velocity = new THREE.Vector3(
      THREE.MathUtils.randFloatSpread(8 * strength),
      THREE.MathUtils.randFloat(8, 18) * strength,
      THREE.MathUtils.randFloatSpread(8 * strength)
    );
    debris.userData.spin = new THREE.Vector3(
      THREE.MathUtils.randFloatSpread(10),
      THREE.MathUtils.randFloatSpread(10),
      THREE.MathUtils.randFloatSpread(10)
    );
    scene.add(debris);
    largeDebris.push({ mesh: debris, life: THREE.MathUtils.randFloat(4, 7) });
  }
}

function updateLargeDebris(dt) {
  for (let i = largeDebris.length - 1; i >= 0; i--) {
    const piece = largeDebris[i];
    piece.life -= dt;
    piece.mesh.userData.velocity.y -= 18 * dt;
    piece.mesh.position.addScaledVector(piece.mesh.userData.velocity, dt);
    piece.mesh.rotation.x += piece.mesh.userData.spin.x * dt;
    piece.mesh.rotation.y += piece.mesh.userData.spin.y * dt;
    piece.mesh.rotation.z += piece.mesh.userData.spin.z * dt;
    if (piece.mesh.position.y <= 0.15) {
      piece.mesh.position.y = 0.15;
      piece.mesh.userData.velocity.y = Math.abs(piece.mesh.userData.velocity.y) * 0.35;
      piece.mesh.userData.velocity.x *= 0.7;
      piece.mesh.userData.velocity.z *= 0.7;
    }
    if (piece.life <= 0) {
      scene.remove(piece.mesh);
      piece.mesh.geometry.dispose();
      piece.mesh.material.dispose();
      largeDebris.splice(i, 1);
    }
  }
}

function updateStructures(dt) {
  for (const structure of structures) {
    if (structure.destroyed) continue;
    const destructiveClasses = structure.type === 'road'
      ? ['EF2', 'EF3', 'EF4', 'EF5']
      : ['EF3', 'EF4', 'EF5'];
    const tornado = tornadoes.find((candidate) => (
      destructiveClasses.includes(candidate.class.name)
      && structure.object.position.distanceTo(candidate.group.position) <= candidate.dangerRadius
    ));
    if (!tornado) continue;

    structure.destroyed = true;
    scene.remove(structure.object);
    const debrisStrength = { EF2: 0.45, EF3: 0.8, EF4: 1.3, EF5: 1.8 }[tornado.class.name];
    createLargeDebris(structure.object.position, debrisStrength);
  }

  houseRespawnTimer += dt;
  if (houseRespawnTimer < HOUSE_RESPAWN_INTERVAL) return;
  houseRespawnTimer = 0;
  while (structures.filter((structure) => (
    structure.type === 'building' && !structure.destroyed
  )).length < HOUSE_CAP) {
    addRandomHouse();
  }
}

// ---------- Weather ----------
const cloudLayer = new THREE.Group();
const cloudMaterial = new THREE.MeshStandardMaterial({
  color: 0x3f4d61,
  roughness: 1,
  transparent: true,
  opacity: 0.72,
  flatShading: true,
});
const cloudPuffGeometry = new THREE.SphereGeometry(5, 8, 6);
for (let i = 0; i < 40; i++) {
  const cloud = new THREE.Group();
  const puffCount = THREE.MathUtils.randInt(4, 8);
  for (let j = 0; j < puffCount; j++) {
    const puff = new THREE.Mesh(cloudPuffGeometry, cloudMaterial);
    puff.position.set(
      (j - puffCount / 2) * 4 + THREE.MathUtils.randFloatSpread(3),
      THREE.MathUtils.randFloatSpread(3),
      THREE.MathUtils.randFloatSpread(5)
    );
    puff.scale.set(
      THREE.MathUtils.randFloat(1.2, 2.4),
      THREE.MathUtils.randFloat(0.55, 1.05),
      THREE.MathUtils.randFloat(0.8, 1.5)
    );
    cloud.add(puff);
  }
  cloud.position.set(
    THREE.MathUtils.randFloatSpread(260),
    THREE.MathUtils.randFloat(42, 58),
    THREE.MathUtils.randFloatSpread(260)
  );
  cloud.rotation.y = Math.random() * Math.PI;
  cloud.scale.setScalar(THREE.MathUtils.randFloat(0.8, 1.7));
  cloudLayer.add(cloud);
}
scene.add(cloudLayer);

const lightningLight = new THREE.PointLight(0xdceeff, 0, 90, 2);
scene.add(lightningLight);
const lightningStrikes = [];
const groundDebris = [];
let lightningFlash = 0;
let hemiFlash = 0;
let thunderTimer = THREE.MathUtils.randFloat(10, 40) / 1.2;

const rainGroup = new THREE.Group();
const rainCount = 700;
const rainPositions = new Float32Array(rainCount * 3);
const rainSpeeds = new Float32Array(rainCount);
for (let i = 0; i < rainCount; i++) {
  rainPositions[i * 3] = THREE.MathUtils.randFloatSpread(70);
  rainPositions[i * 3 + 1] = THREE.MathUtils.randFloat(2, 52);
  rainPositions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(70);
  rainSpeeds[i] = THREE.MathUtils.randFloat(28, 38);
}
const rainGeometry = new THREE.BoxGeometry(0.035, 1, 0.035);
const rainMaterial = new THREE.MeshBasicMaterial({
  color: 0x9cc7e8,
  transparent: true,
  opacity: 0.62,
  depthWrite: false,
});
const rain = new THREE.InstancedMesh(rainGeometry, rainMaterial, rainCount);
const rainDrop = new THREE.Object3D();
for (let i = 0; i < rainCount; i++) {
  const speed = rainSpeeds[i];
  const streakLength = THREE.MathUtils.clamp(speed * 0.045, 0.9, 1.8);
  rainDrop.position.set(
    rainPositions[i * 3],
    rainPositions[i * 3 + 1] - streakLength / 2,
    rainPositions[i * 3 + 2]
  );
  rainDrop.scale.set(1, streakLength, 1);
  rainDrop.updateMatrix();
  rain.setMatrixAt(i, rainDrop.matrix);
}
rain.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
rain.frustumCulled = false;
rainGroup.add(rain);
rainGroup.visible = true;
scene.add(rainGroup);

function startRain() {
  rainGroup.visible = true;
}

function updateRain(dt) {
  rainGroup.position.set(vehicle.position.x, 0, vehicle.position.z);
  for (let i = 0; i < rainCount; i++) {
    const yIndex = i * 3 + 1;
    const speed = rainSpeeds[i];
    rainPositions[yIndex] -= speed * dt;
    if (rainPositions[yIndex] <= 0) {
      rainPositions[i * 3] = THREE.MathUtils.randFloatSpread(70);
      rainPositions[yIndex] = THREE.MathUtils.randFloat(35, 55);
      rainPositions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(70);
    }

    const streakLength = THREE.MathUtils.clamp(speed * 0.045, 0.9, 1.8);
    rainDrop.position.set(
      rainPositions[i * 3],
      rainPositions[yIndex] - streakLength / 2,
      rainPositions[i * 3 + 2]
    );
    rainDrop.scale.set(1, streakLength, 1);
    rainDrop.updateMatrix();
    rain.setMatrixAt(i, rainDrop.matrix);
  }
  rain.instanceMatrix.needsUpdate = true;
}

function createLightningBolt(origin, size) {
  const points = [];
  const segments = 7;
  const boltHeight = size * 5;
  let current = origin.clone();
  points.push(current.clone());
  for (let i = 1; i <= segments; i++) {
    current = current.clone().add(new THREE.Vector3(
      THREE.MathUtils.randFloatSpread(size * 0.7),
      -boltHeight / segments,
      THREE.MathUtils.randFloatSpread(size * 0.7)
    ));
    points.push(current);
  }

  const bolt = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, Math.max(0.07, size * 0.018), 5, false),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthTest: false })
  );
  bolt.renderOrder = 10;
  scene.add(bolt);
  lightningStrikes.push({ bolt, life: 0.65, maxLife: 0.65, origin: points[points.length - 1].clone() });
}

function createGroundDebris(position, size) {
  const count = THREE.MathUtils.clamp(Math.round(size * 3), 3, 12);
  for (let i = 0; i < count; i++) {
    const debris = new THREE.Mesh(
      new THREE.IcosahedronGeometry(THREE.MathUtils.randFloat(0.08, 0.22) * size, 0),
      new THREE.MeshStandardMaterial({ color: 0x4c5147, roughness: 1 })
    );
    debris.position.copy(position);
    debris.position.y = 0.15;
    debris.userData.velocity = new THREE.Vector3(
      THREE.MathUtils.randFloatSpread(size * 2.2),
      THREE.MathUtils.randFloat(size * 1.3, size * 2.8),
      THREE.MathUtils.randFloatSpread(size * 2.2)
    );
    debris.userData.spin = new THREE.Vector3(
      Math.random() * 8,
      Math.random() * 8,
      Math.random() * 8
    );
    scene.add(debris);
    groundDebris.push({ mesh: debris, life: 1.4 });
  }
}

function triggerThunder() {
  const size = THREE.MathUtils.randFloat(5, 9);
  const angle = Math.random() * Math.PI * 2;
  const distance = THREE.MathUtils.randFloat(12, 32);
  const groundPoint = new THREE.Vector3(
    vehicle.position.x + Math.cos(angle) * distance,
    0,
    vehicle.position.z + Math.sin(angle) * distance
  );
  const boltOrigin = groundPoint.clone().add(new THREE.Vector3(0, size * 5, 0));
  createLightningBolt(boltOrigin, size);
  lightningLight.position.copy(groundPoint).add(new THREE.Vector3(0, 8, 0));
  lightningLight.intensity = THREE.MathUtils.randFloat(9, 18);
  lightningFlash = 1;
  hemiLight.color.setHex(0xffffff);
  hemiLight.groundColor.setHex(0xb0d0ff);
  hemiLight.intensity = 4;
  hemiFlash = 1;
  createGroundDebris(groundPoint, size / 5);
  const thunderAudio = new Audio(thunderAudioSources[Math.floor(Math.random() * thunderAudioSources.length)]);
  thunderAudio.volume = THREE.MathUtils.randFloat(0.55, 0.85);
  thunderAudio.play().catch(() => {});
  thunderTimer = THREE.MathUtils.randFloat(10, 40) / 1.2;
}

function updateWeather(dt) {
  const gravity = new THREE.Vector3(0, -18.8, 0);
  thunderTimer -= dt;
  if (thunderTimer <= 0) triggerThunder();

  const nearestTornado = tornadoes.reduce((nearest, tornado) => {
    const distance = vehicle.position.distanceTo(tornado.group.position);
    return !nearest || distance < nearest.distance ? { tornado, distance } : nearest;
  }, null);
  const tornadoVolume = nearestTornado
    ? THREE.MathUtils.clamp(1 - nearestTornado.distance / TORNADO_AUDIO_RANGE, 0, 1) * 0.75
    : 0;
  tornadoAudio.volume = THREE.MathUtils.lerp(tornadoAudio.volume, tornadoVolume, Math.min(1, dt * 4));

  lightningLight.intensity = Math.max(0, lightningLight.intensity - dt * 38);
  lightningFlash = Math.max(0, lightningFlash - dt * 4.5);
  hemiFlash = Math.max(0, hemiFlash - dt * 8);
  if (hemiFlash <= 0) {
    hemiLight.color.setHex(originalHemiSky);
    hemiLight.groundColor.setHex(originalHemiGround);
    hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, 1.1, Math.min(1, dt * 8));
  } else {
    hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, 1.1, Math.min(1, dt * 8));
  }
  renderer.toneMappingExposure = 1.15 + lightningFlash * 2.5;
  for (let i = lightningStrikes.length - 1; i >= 0; i--) {
    const strike = lightningStrikes[i];
    strike.life -= dt;
    strike.bolt.material.opacity = THREE.MathUtils.clamp(strike.life / strike.maxLife, 0, 1);
    if (strike.life <= 0) {
      scene.remove(strike.bolt);
      strike.bolt.geometry.dispose();
      strike.bolt.material.dispose();
      lightningStrikes.splice(i, 1);
    }
  }

  for (let i = groundDebris.length - 1; i >= 0; i--) {
    const piece = groundDebris[i];
    piece.life -= dt;
    const velocity = piece.mesh.userData.velocity;
    const spin = piece.mesh.userData.spin;

    velocity.addScaledVector(gravity, dt);
    piece.mesh.position.addScaledVector(velocity, dt);

    piece.mesh.rotation.x += spin.x * dt;
    piece.mesh.rotation.y += spin.y * dt;
    piece.mesh.rotation.z += spin.z * dt;

    if (piece.mesh.position.y <= 0.15) {
      piece.mesh.position.y = 0.15;
      velocity.y = -velocity.y * 0.4;
      velocity.x *= 0.75;
      velocity.z *= 0.75;
      spin.multiplyScalar(0.6);
    }

    if (piece.life <= 0) {
      scene.remove(piece.mesh);
      piece.mesh.geometry.dispose();
      piece.mesh.material.dispose();
      groundDebris.splice(i, 1);
    }
  }
}

// ---------- Vehicle tiers ----------
const VEHICLE_TIERS = [
  { name: 'Stromer', cost: 0, speed: 25, acceleration: 7, deceleration: 10, weight: 1.0, resistance: 0, turn: 2.0, radarRange: 70, probeCapacity: 2, color: 0x996633 },
  { name: 'Chaser Rig', cost: 7500, speed: 30, acceleration: 9, deceleration: 15, weight: 1.5, resistance: 50, turn: 2.4, radarRange: 100, probeCapacity: 3, color: 0x3377cc },
  { name: 'AIV', cost: 30000, speed: 20, acceleration: 3, deceleration: 35, weight: 3, resistance: 100, turn: 3.0, radarRange: 150, probeCapacity: 5, color: 0x555555 },
];

let unlockedTiers = [0];
let currentTierIndex = 0;
let coins = 2000;

// Vehicle mesh
const vehicleGroup = new THREE.Group();
const bodyMat = new THREE.MeshStandardMaterial({ color: VEHICLE_TIERS[0].color, metalness: 0.35, roughness: 0.38 });
const trimMat = new THREE.MeshStandardMaterial({ color: 0x202a35, metalness: 0.75, roughness: 0.24 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x162f45, metalness: 0.2, roughness: 0.16 });
const lightMat = new THREE.MeshStandardMaterial({ color: 0xffe7a3, emissive: 0xff9d24, emissiveIntensity: 1.8 });

const leftHeadlight = new THREE.SpotLight(
  0xffffff,
  35,
  100,
  Math.PI / 4,
  0.3
);

const rightHeadlight = new THREE.SpotLight(
  0xffffff,
  35,
  100,
  Math.PI / 4,
  0.3
);

const leftHeadlightTarget = new THREE.Object3D();
const rightHeadlightTarget = new THREE.Object3D();

vehicleGroup.add(leftHeadlight);
vehicleGroup.add(rightHeadlight);

vehicleGroup.add(leftHeadlightTarget);
vehicleGroup.add(rightHeadlightTarget);

leftHeadlight.position.set(-0.65, 0.82, -2.25);
rightHeadlight.position.set(0.65, 0.82, -2.25);

leftHeadlightTarget.position.set(-0.65, 0.5, -25);
rightHeadlightTarget.position.set(0.65, 0.5, -25);

leftHeadlight.target = leftHeadlightTarget;
rightHeadlight.target = rightHeadlightTarget;

function addVehiclePart(geometry, material, position) {
  const part = new THREE.Mesh(geometry, material);
  part.position.copy(position);
  part.castShadow = true;
  vehicleGroup.add(part);
  return part;
}

addVehiclePart(new THREE.BoxGeometry(2.5, 0.7, 4.4), bodyMat, new THREE.Vector3(0, 0.72, 0));
addVehiclePart(new THREE.BoxGeometry(2.15, 0.62, 2.0), bodyMat, new THREE.Vector3(0, 1.28, 0.28));
addVehiclePart(new THREE.BoxGeometry(1.9, 0.46, 1.35), glassMat, new THREE.Vector3(0, 1.48, -0.12));
addVehiclePart(new THREE.BoxGeometry(2.62, 0.18, 4.55), trimMat, new THREE.Vector3(0, 0.38, 0));
addVehiclePart(new THREE.BoxGeometry(2.0, 0.18, 0.5), trimMat, new THREE.Vector3(0, 1.02, -1.78));
addVehiclePart(new THREE.BoxGeometry(2.0, 0.14, 0.22), lightMat, new THREE.Vector3(0, 0.82, -2.22));

const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.32, 16);
for (const x of [-1.28, 1.28]) {
  for (const z of [-1.38, 1.38]) {
    const wheel = addVehiclePart(wheelGeo, trimMat, new THREE.Vector3(x, 0.48, z));
    wheel.rotation.z = Math.PI / 2;
  }
}

const roofBar = addVehiclePart(new THREE.CylinderGeometry(0.08, 0.08, 1.8, 8), trimMat, new THREE.Vector3(0, 1.82, 0.35));
roofBar.rotation.z = Math.PI / 2;
addVehiclePart(new THREE.BoxGeometry(0.72, 0.12, 0.32), lightMat, new THREE.Vector3(0, 1.88, 0.35));
vehicleGroup.position.set(0, 0, 20);
vehicleGroup.rotation.y = Math.PI;
scene.add(vehicleGroup);
const vehicleSpawnPoint = vehicleGroup.position.clone();

const vehicle = {
  position: vehicleGroup.position,
  heading: 0,
  velocity: 0,
  externalVelocity: new THREE.Vector3(),
  maxHealth: 100,
  health: 100,
  lastCoreLaunchTornado: null,
};

function applyVehicleTier(index) {
  currentTierIndex = index;
  const tier = VEHICLE_TIERS[index];
  bodyMat.color.setHex(tier.color);
  document.getElementById('vehicleName').textContent = tier.name;
}
applyVehicleTier(0);

// ---------- Tornado ----------
const TORNADO_DANGER_RADIUS = 40;
const TORNADO_PROBE_RADIUS = 28;
const DANGER_RADIUS_BY_TIER = [1.2, 1, 0.8];
const MAX_TORNADOS = 1;
const TORNADO_CHECK_INTERVAL = 120;
const TORNADO_DIRECTION_INTERVAL = 60;
const TORNADO_SPEED_INTERVAL = 30;
const TORNADO_DAMAGE_INTERVAL = 2;
const TORNADO_FADE_DURATION = 12;
const TORNADO_BOUNDARY = groundSize / 2;
const TORNADO_OUTER_ZONE_WIDTH = 10;

// Tuning constants for the vortex force model (Rankine-vortex style: solid-body
// rotation inside the core, potential-flow 1/r decay outside it).
const VORTEX_TANGENTIAL_SCALE = 3.4;  // how hard the swirl sweeps you sideways
const VORTEX_RADIAL_SUCTION_SCALE = 2.4; // inward pull toward the funnel
const VORTEX_OUTER_SUCTION_SCALE = 1.6; // long-range pull across the outer wind field
const VORTEX_SUCTION_BY_CLASS = { EF3: 1.5, EF4: 2.25, EF5: 3.25 };
const VORTEX_DRAG_SCALE = 1.5;         // how much forward speed bleeds off in the wind field
const VORTEX_EJECTION_SCALE = 1.0;     // extra radial kick for violent (EF4/EF5) cores
const VORTEX_LIFT_SCALE = 40;          // upward draft strength at the vortex core
const VORTEX_LIFT_BY_CLASS_AND_TIER = {
  EF3: [20, null, null],
  EF4: [40, 20, null],
  EF5: [null, 40, null],
};
const VEHICLE_GRAVITY = 18.8;
const CORE_LAUNCH_UPWARD_SPEED = 18;
const CORE_LAUNCH_SPEED_BY_CLASS = { EF4: 24, EF5: 32 };
const CORE_LAUNCH_DELAY = 1.25;
const PROBE_ZONE_DRAG_SCALE = 5.5;     // extra speed loss inside the green probe line
const RED_ZONE_PULL_SPEED_BY_CLASS = {
  EF3: [40, 5, 0],
  EF4: [80, 30, 0],
  EF5: [160, 80, 5],
};
const RED_ZONE_PULL_RESPONSE = 3;
const RED_ZONE_TANGENTIAL_SPEED_BY_CLASS = {
  EF1: [0, 0, 0],
  EF2: [5, 0, 0],
  EF3: [30, 5, 0],
  EF4: [60, 30, 0],
  EF5: [120, 90, 0],
};
const RED_ZONE_TANGENTIAL_RESPONSE = 3;

const tornadoes = [];
let tornadoPopulationTimer = 0;

const EF05_CLASS = {
  name: 'EF0.5',
  chance: 0,
  size: 0.25,
  reward: 50,
  repel: 0.5,
  repelByTier: [0.5, 0.25, 0],
  damageByTier: [0, 0, 0],
  nearbyDamageByTier: [0, 0, 0],
  coreDecelerationByTier: [0, 0, 0],
};

const TORNADO_CLASSES = [
  { name: 'EF1', chance: 35, size: 0.5, reward: 100, repel: 1, repelByTier: [1, 0.75, 0.5], damageByTier: [1, 0, 0], nearbyDamageByTier: [0, 0, 0], coreDecelerationByTier: [0, 0, 0] },
  { name: 'EF2', chance: 30, size: 1.0, reward: 200, repel: 2, repelByTier: [3, 2, 1], damageByTier: [5, 1, 0], nearbyDamageByTier: [1, 0, 0], coreDecelerationByTier: [2, 1, 0] },
  { name: 'EF3', chance: 20, size: 1.75, reward: 500, repel: 10, repelByTier: [14, 9, 4], damageByTier: [10, 5, 0], nearbyDamageByTier: [2, 1, 0], coreDecelerationByTier: [6, 2, 0], coreRepel: 150 },
  { name: 'EF4', chance: 10, size: 3, reward: 1000, repel: 50, repelByTier: [65, 40, 18], damageByTier: [20, 10, 1], nearbyDamageByTier: [5, 2, 1], coreDecelerationByTier: [10, 5, 2], coreRepel: 250 },
  { name: 'EF5', chance: 5, size: 5, reward: 5000, repel: 100, repelByTier: [130, 85, 35], damageByTier: [40, 20, 5], nearbyDamageByTier: [10, 5, 2], coreDecelerationByTier: [15, 10, 5], coreRepel: 500 },
];

function chooseTornadoClass() {
  const roll = Math.random() * 100;
  let chanceTotal = 0;
  for (const tornadoClass of TORNADO_CLASSES) {
    chanceTotal += tornadoClass.chance;
    if (roll < chanceTotal) return tornadoClass;
  }
  return TORNADO_CLASSES[0];
}

function createTornado(nearPosition = vehicle.position, forcedClass = null, parent = null) {
  const tornadoClass = forcedClass || chooseTornadoClass();
  const spawnAlert = new Audio(tornadoSpawnAlert);
  spawnAlert.volume = 0.01;
  spawnAlert.play().catch(() => {});
  if (Math.random() < 0.5) startRain();
  const group = new THREE.Group();
  const orbitAngle = Math.random() * Math.PI * 2;
  const orbitRadius = parent
    ? parent.dangerRadius * THREE.MathUtils.randFloat(0.55, 0.85)
    : 0;
  if (parent) {
    group.position.set(
      parent.group.position.x + Math.cos(orbitAngle) * orbitRadius,
      0,
      parent.group.position.z + Math.sin(orbitAngle) * orbitRadius
    );
  } else {
    const spawnAngle = Math.random() * Math.PI * 2;
    const minimumSpawnDistance = Math.max(
      55,
      (TORNADO_DANGER_RADIUS + TORNADO_OUTER_ZONE_WIDTH) * tornadoClass.size + 15
    );
    const spawnDistance = THREE.MathUtils.randFloat(minimumSpawnDistance, minimumSpawnDistance + 25);
    group.position.set(
      nearPosition.x + Math.cos(spawnAngle) * spawnDistance,
      0,
      nearPosition.z + Math.sin(spawnAngle) * spawnDistance
    );
  }
  group.scale.set(3 * tornadoClass.size, tornadoClass.size, 3 * tornadoClass.size);
  scene.add(group);

  const funnel = new THREE.Mesh(
    new THREE.CylinderGeometry(3.5, 14, 80, 24, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0xb8c5d1,
      transparent: true,
      opacity: 0.42,
      roughness: 0.9,
      side: THREE.DoubleSide,
    })
  );
  funnel.position.y = 40;
  funnel.rotation.x = Math.PI;
  group.add(funnel);

  const innerFunnel = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 8, 54, 20, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0x4d6072,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
    })
  );
  innerFunnel.position.y = 27;
  innerFunnel.rotation.x = Math.PI;
  group.add(innerFunnel);

  const tornadoDust = new THREE.Mesh(
    new THREE.CylinderGeometry(13, 3.2, 1.8, 48, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0x9eabb7,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
    })
  );
  tornadoDust.position.y = 0.9;
  group.add(tornadoDust);

  const debris = new THREE.Group();
  const debrisCount = parent
    ? Math.max(12, Math.round(20 * tornadoClass.size))
    : Math.max(10, Math.round(16 * tornadoClass.size));
  for (let i = 0; i < debrisCount; i++) {
    const piece = new THREE.Mesh(
      new THREE.BoxGeometry(
        0.35 + Math.random() * 0.7 * tornadoClass.size,
        0.2 + Math.random() * 0.35 * tornadoClass.size,
        0.35 + Math.random() * 0.7 * tornadoClass.size
      ),
      new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 1 })
    );
    const angle = (i / debrisCount) * Math.PI * 2;
    const radius = 5 + (i % 4) * 2.5;
    piece.position.set(Math.cos(angle) * radius, 4 + (i % 5) * 5, Math.sin(angle) * radius);
    piece.castShadow = true;
    debris.add(piece);
  }
  group.add(debris);

  const cloudCluster = new THREE.Group();
  const tornadoCloudMaterial = new THREE.MeshStandardMaterial({
    color: 0x667789,
    roughness: 0.95,
    transparent: true,
    opacity: 0.86,
  });
  const isTinySubtornado = parent && tornadoClass.name === 'EF0.5';
  const isEf1 = tornadoClass.name === 'EF1';
  const cloudCount = isTinySubtornado
    ? 14
    : isEf1
    ? 6
    : parent
    ? Math.max(10, Math.round(8 + tornadoClass.size * 6))
    : Math.max(10, Math.round(8 + tornadoClass.size * 6));
  for (let i = 0; i < cloudCount; i++) {
    const cloudPuff = new THREE.Mesh(cloudPuffGeometry, tornadoCloudMaterial);
    const cloudAngle = (i / cloudCount) * Math.PI * 2;
    const cloudRadius = isEf1
      ? THREE.MathUtils.randFloat(9, 14)
      : THREE.MathUtils.randFloat(4, 8) * (isTinySubtornado ? 1 : tornadoClass.size);
    cloudPuff.position.set(
      Math.cos(cloudAngle) * cloudRadius,
      isEf1
        ? THREE.MathUtils.randFloatSpread(4)
        : THREE.MathUtils.randFloatSpread(isTinySubtornado ? 3.5 : 2.5) * tornadoClass.size,
      Math.sin(cloudAngle) * cloudRadius
    );
    cloudPuff.scale.set(
      THREE.MathUtils.randFloat(1.1, 2.1),
      THREE.MathUtils.randFloat(0.5, 0.9),
      THREE.MathUtils.randFloat(0.8, 1.4)
    );
    cloudCluster.add(cloudPuff);
  }
  // Main tornadoes use a fixed local height; subordinate clouds compensate for
  // their smaller group scale so they remain at the same relative height.
  cloudCluster.position.y = parent ? 22 / tornadoClass.size : 62;
  if (parent) cloudCluster.scale.setScalar(isTinySubtornado ? 1 : 0.65);
  if (tornadoClass.size < 1) cloudCluster.scale.y /= tornadoClass.size;
  cloudCluster.rotation.y = Math.random() * Math.PI * 2;
  group.add(cloudCluster);

  const dangerRing = new THREE.Mesh(
    new THREE.RingGeometry(TORNADO_DANGER_RADIUS, TORNADO_DANGER_RADIUS + 0.5, 48),
    new THREE.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, side: THREE.DoubleSide })
  );
  dangerRing.rotation.x = -Math.PI / 2;
  dangerRing.scale.set(1 / 3, 1 / 3, 1 / 3);
  dangerRing.position.y = 0.05;
  group.add(dangerRing);

  const probeZone = new THREE.Mesh(
    new THREE.RingGeometry(9, 9.4, 48),
    new THREE.MeshBasicMaterial({ color: 0x4dff88, transparent: true, side: THREE.DoubleSide })
  );
  probeZone.rotation.x = -Math.PI / 2;
  probeZone.scale.set(1 / 3, 1 / 3, 1 / 3);
  probeZone.position.y = 0.06;
  group.add(probeZone);

  group.traverse((object) => {
    if (object.material) {
      object.material.userData.baseOpacity = object.material.opacity;
      object.material.fog = tornadoClass.name !== 'EF4' && tornadoClass.name !== 'EF5';
    }
  });

  const tornado = {
    class: tornadoClass,
    group,
    baseScale: group.scale.clone(),
    funnel,
    innerFunnel,
    tornadoDust,
    debris,
    cloudCluster,
    dangerRing,
    probeZone,
    age: 0,
    lifetime: THREE.MathUtils.randFloat(90, 270),
    directionTimer: 0,
    speedTimer: 0,
    damageTimer: 0,
    coreHoldTime: 0,
    speed: THREE.MathUtils.randFloat(3, 5),
    dangerRadius: TORNADO_DANGER_RADIUS * tornadoClass.size,
    probeRadius: TORNADO_PROBE_RADIUS * tornadoClass.size,
    outerRadius: TORNADO_DANGER_RADIUS * tornadoClass.size + TORNADO_OUTER_ZONE_WIDTH * tornadoClass.size,
    coreRadius: TORNADO_PROBE_RADIUS * tornadoClass.size * 0.45,
    direction: new THREE.Vector2(Math.cos(Math.random() * Math.PI * 2), Math.sin(Math.random() * Math.PI * 2)),
    parent,
    orbitAngle,
    orbitRadius,
    orbitSpeed: THREE.MathUtils.randFloat(0.5, 1.2),
    // Real tornadoes spin one way or the other (cyclonic vs anticyclonic) — pick once per storm.
    spinDirection: Math.random() < 0.5 ? 1 : -1,
  };
  tornadoes.push(tornado);

  if (!parent && tornadoClass.name === 'EF5') {
    for (let i = 0; i < 3; i++) {
      createTornado(group.position, Math.random() < 0.5 ? TORNADO_CLASSES[0] : EF05_CLASS, tornado);
    }
  } else if (!parent && tornadoClass.name === 'EF4') {
    createTornado(group.position, EF05_CLASS, tornado);
  }

  return tornado;
}

createTornado();

// ---------- Vegetation ----------
const TREE_CAP = 200;
const GRASS_CAP = 1000;
const VEGETATION_RESPAWN_INTERVAL = 30;
const vegetationGroup = new THREE.Group();
scene.add(vegetationGroup);

const treeTrunkGeometry = new THREE.CylinderGeometry(0.22, 0.34, 3.5, 7);
const treeCrownGeometry = new THREE.ConeGeometry(1.7, 4.2, 8);
const treeTrunkMaterial = new THREE.MeshStandardMaterial({ color: 0x5a3822, roughness: 1 });
const treeCrownMaterial = new THREE.MeshStandardMaterial({ color: 0x315c2b, roughness: 1 });
const grassGeometry = new THREE.ConeGeometry(0.07, 0.8, 4);
const grassMaterial = new THREE.MeshStandardMaterial({ color: 0x5f8f38, roughness: 1 });
const trees = [];
const grass = [];
const TREE_FLIGHT_SPEED_BY_CLASS = {
  EF1: 0,
  EF2: 2,
  EF3: 10,
  EF4: 50,
  EF5: 100,
};
const TREE_FLIGHT_LIFT_BY_CLASS = {
  EF1: 20,
  EF2: 30,
  EF3: 40,
  EF4: 60,
  EF5: 80,
};
const TREE_FLIGHT_DURATION = 5;
let vegetationRespawnTimer = 0;

function isVegetationPositionClear(position) {
  if (position.distanceTo(vehicle.position) < 8) return false;
  return !tornadoes.some((tornado) => position.distanceTo(tornado.group.position) <= tornado.dangerRadius);
}

function randomVegetationPosition() {
  const position = new THREE.Vector3();
  for (let attempt = 0; attempt < 30; attempt++) {
    position.set(
      THREE.MathUtils.randFloatSpread(groundSize * 0.86),
      0,
      THREE.MathUtils.randFloatSpread(groundSize * 0.86)
    );
    if (isVegetationPositionClear(position)) return position.clone();
  }
  return position.clone();
}

function addTree() {
  const tree = new THREE.Group();
  tree.position.copy(randomVegetationPosition());
  tree.scale.setScalar(THREE.MathUtils.randFloat(0.8, 1.25));

  const trunk = new THREE.Mesh(treeTrunkGeometry, treeTrunkMaterial);
  trunk.position.y = 1.75;
  trunk.castShadow = true;
  tree.add(trunk);

  const crown = new THREE.Mesh(treeCrownGeometry, treeCrownMaterial);
  crown.position.y = 4.7;
  crown.castShadow = true;
  tree.add(crown);

  vegetationGroup.add(tree);
  trees.push(tree);
}

function addGrass() {
  const tuft = new THREE.Group();
  tuft.position.copy(randomVegetationPosition());
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(grassGeometry, grassMaterial);
    blade.position.set(THREE.MathUtils.randFloatSpread(0.35), 0.4, THREE.MathUtils.randFloatSpread(0.35));
    blade.rotation.z = THREE.MathUtils.randFloat(-0.25, 0.25);
    blade.rotation.y = Math.random() * Math.PI;
    blade.scale.setScalar(THREE.MathUtils.randFloat(0.7, 1.3));
    blade.castShadow = true;
    tuft.add(blade);
  }
  vegetationGroup.add(tuft);
  grass.push(tuft);
}

function removeVegetation(list, index) {
  const vegetation = list[index];
  vegetationGroup.remove(vegetation);
  list.splice(index, 1);
}

function updateVegetation(dt) {
  for (let i = trees.length - 1; i >= 0; i--) {
    const tree = trees[i];
    if (tree.userData.flight) {
      const flight = tree.userData.flight;
      flight.life -= dt;
      tree.position.addScaledVector(flight.velocity, dt);
      flight.velocity.y -= 8 * dt;
      tree.rotation.x += flight.spin.x * dt;
      tree.rotation.y += flight.spin.y * dt;
      tree.rotation.z += flight.spin.z * dt;
      if (flight.life <= 0) removeVegetation(trees, i);
      continue;
    }

    const tornado = tornadoes.find((candidate) =>
      tree.position.distanceTo(candidate.group.position) <= candidate.dangerRadius
    );
    if (tornado) {
      const offset = tree.position.clone().sub(tornado.group.position);
      offset.y = 0;
      const radialDirection = offset.lengthSq() > 0
        ? offset.normalize()
        : new THREE.Vector3(1, 0, 0);
      const tangentialDirection = new THREE.Vector3(-radialDirection.z, 0, radialDirection.x)
        .multiplyScalar(tornado.spinDirection);
      const flightSpeed = TREE_FLIGHT_SPEED_BY_CLASS[tornado.class.name] || 0;
      const liftSpeed = TREE_FLIGHT_LIFT_BY_CLASS[tornado.class.name] || 18;
      tree.userData.flight = {
        life: TREE_FLIGHT_DURATION,
        velocity: radialDirection.clone().multiplyScalar(flightSpeed)
          .addScaledVector(tangentialDirection, flightSpeed * 0.25)
          .add(new THREE.Vector3(0, liftSpeed, 0)),
        spin: new THREE.Vector3(
          THREE.MathUtils.randFloatSpread(8),
          THREE.MathUtils.randFloatSpread(8),
          THREE.MathUtils.randFloatSpread(8)
        ),
      };
      continue;
    }
  }

  for (let i = grass.length - 1; i >= 0; i--) {
    const tuft = grass[i];
    const erased = tornadoes.some((tornado) => tuft.position.distanceTo(tornado.group.position) <= tornado.dangerRadius);
    if (erased) removeVegetation(grass, i);
  }

  vegetationRespawnTimer += dt;
  if (vegetationRespawnTimer < VEGETATION_RESPAWN_INTERVAL) return;
  vegetationRespawnTimer = 0;
  while (trees.length < TREE_CAP) addTree();
  while (grass.length < GRASS_CAP) addGrass();
}

while (trees.length < TREE_CAP) addTree();
while (grass.length < GRASS_CAP) addGrass();

// ---------- Probes ----------
let probeCooldown = 0;
const PROBE_COOLDOWN_TIME = 3.0;
const probeMarkers = [];
const PROBE_TYPES = [
  { id: 'dot1', name: 'Dot-1', cost: 100, payout: 250 },
  { id: 'dot5', name: 'Dot-5', cost: 500, payout: 900 },
  { id: 'twistX', name: 'Twist-X', cost: 2000, payout: 3500 },
];
const REPAIR_TIER_COST = 25; // cost increases by this much per 10 missing HP

function getRepairCost() {
  const missingHealth = vehicle.maxHealth - vehicle.health;
  if (missingHealth <= 0) return 0;
  const tier = Math.ceil(missingHealth / 10); // 1-10 missing = tier 1, 11-20 = tier 2, etc.
  return REPAIR_TIER_COST * (tier + 1); // tier1=50, tier2=75, tier3=100...
}

const probeInventory = { dot1: 0, dot5: 0, twistX: 0 };
let activeProbeType = 'dot1';

function tryDropProbe() {
  if (probeCooldown > 0) return;
  if (probeInventory[activeProbeType] <= 0) {
    document.getElementById('probeStatus').textContent = 'Buy a probe in shop';
    return;
  }

  const nearestTornado = tornadoes.reduce((nearest, tornado) => {
    const distance = vehicle.position.distanceTo(tornado.group.position);
    return !nearest || distance < nearest.distance ? { tornado, distance } : nearest;
  }, null);
  if (!nearestTornado) return;
  const tornado = nearestTornado.tornado;
  const dist = nearestTornado.distance;
  if (dist > tornado.outerRadius) {
    document.getElementById('probeStatus').textContent = 'Move closer';
    return;
  }
  probeInventory[activeProbeType] -= 1;
  probeCooldown = PROBE_COOLDOWN_TIME;
  const marker = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.3, 0.8, 8),
    new THREE.MeshStandardMaterial({ color: dist <= tornado.probeRadius ? 0x4dff88 : 0x888888 })
  );
  marker.position.copy(vehicle.position);
  marker.position.y = 0.4;
  scene.add(marker);
  probeMarkers.push({ mesh: marker, life: 2.0 });

  if (dist <= tornado.probeRadius || dist <= tornado.dangerRadius) {
    const probe = PROBE_TYPES.find((item) => item.id === activeProbeType);
    coins += tornado.class.reward + probe.payout;
    updateCoinsUI();
  }
}

function updateCoinsUI() {
  document.getElementById('coinCount').textContent = coins;
}

function totalProbeCount() {
  return Object.values(probeInventory).reduce((total, count) => total + count, 0);
}

function renderProbeShop() {
  const capacity = VEHICLE_TIERS[currentTierIndex].probeCapacity;
  document.getElementById('probeShopCapacity').textContent =
    `Capacity: ${totalProbeCount()} / ${capacity} probes · Active: ${PROBE_TYPES.find((probe) => probe.id === activeProbeType).name}`;
  const shopList = document.getElementById('probeShopList');
  shopList.innerHTML = '';
  PROBE_TYPES.forEach((probe) => {
    const card = document.createElement('div');
    card.className = 'probeCard' + (probe.id === activeProbeType ? ' active' : '');
    const atCapacity = totalProbeCount() >= capacity;
    card.innerHTML = `
      <h3>${probe.name}</h3>
      <p>Owned: ${probeInventory[probe.id]}</p>
      <p>Cost: ${probe.cost} coins</p>
      <p>Payout: +${probe.payout} coins</p>
      <button type="button" ${atCapacity || coins < probe.cost ? 'disabled' : ''}>${probe.id === activeProbeType ? 'Selected · Buy 1' : 'Select · Buy 1'}</button>
    `;
    card.addEventListener('click', (event) => {
      if (event.target.tagName === 'BUTTON') return;
      activeProbeType = probe.id;
      renderProbeShop();
    });
    card.querySelector('button').addEventListener('click', () => {
      activeProbeType = probe.id;
      if (totalProbeCount() < capacity && coins >= probe.cost) {
        coins -= probe.cost;
        probeInventory[probe.id] += 1;
        updateCoinsUI();
      }
      renderProbeShop();
    });
    shopList.appendChild(card);
  });
}

function toggleProbeShop() {
  const shop = document.getElementById('probeShop');
  shop.classList.toggle('hidden');
  if (!shop.classList.contains('hidden')) renderProbeShop();
}

document.getElementById('garageButton').addEventListener('click', toggleGarage);
document.getElementById('probeShopButton').addEventListener('click', toggleProbeShop);
document.getElementById('garageClose').addEventListener('click', toggleGarage);
document.getElementById('probeShopClose').addEventListener('click', toggleProbeShop);
document.getElementById('repairButton').addEventListener('click', tryRepairVehicle);

const menuToggle = document.getElementById('menuToggle');
const hud = document.getElementById('hud');
menuToggle.addEventListener('click', () => {
  const hidden = hud.classList.toggle('collapsed');
  menuToggle.setAttribute('aria-expanded', String(!hidden));
  menuToggle.setAttribute('aria-label', hidden ? 'Show menu' : 'Hide menu');
  menuToggle.textContent = hidden ? '☰' : '×';
});

const fullscreenButton = document.getElementById('fullscreenButton');
fullscreenButton.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  } catch (error) {
    console.warn('Fullscreen is unavailable:', error);
  }
});
document.addEventListener('fullscreenchange', () => {
  fullscreenButton.setAttribute('aria-label', document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen');
});

// ---------- Input ----------
const keys = {};
const virtualInput = { forward: 0, turn: 0 };
const virtualCameraInput = { horizontal: 0, vertical: 0 };
let cameraDragging = false;
let cameraYaw = 0;
let cameraPitch = 0.3;
let lastPointerX = 0;
let lastPointerY = 0;
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') tryDropProbe();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
document.getElementById('probeButton').addEventListener('click', tryDropProbe);

const joystick = document.getElementById('joystick');
const joystickKnob = document.getElementById('joystickKnob');
let joystickPointerId = null;
const joystickRadius = 45;

function updateJoystick(clientX, clientY) {
  const bounds = joystick.getBoundingClientRect();
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  const offsetX = clientX - centerX;
  const offsetY = clientY - centerY;
  const length = Math.hypot(offsetX, offsetY);
  const scale = length > joystickRadius ? joystickRadius / length : 1;
  const x = offsetX * scale;
  const y = offsetY * scale;
  joystickKnob.style.transform = `translate(${x}px, ${y}px)`;
  virtualInput.turn = THREE.MathUtils.clamp(x / joystickRadius, -1, 1);
  virtualInput.forward = THREE.MathUtils.clamp(-y / joystickRadius, -1, 1);
}

function resetJoystick() {
  joystickPointerId = null;
  joystickKnob.style.transform = 'translate(0, 0)';
  virtualInput.forward = 0;
  virtualInput.turn = 0;
}

joystick.addEventListener('pointerdown', (event) => {
  joystickPointerId = event.pointerId;
  joystick.setPointerCapture(event.pointerId);
  updateJoystick(event.clientX, event.clientY);
});
joystick.addEventListener('pointermove', (event) => {
  if (event.pointerId === joystickPointerId) updateJoystick(event.clientX, event.clientY);
});
joystick.addEventListener('pointerup', resetJoystick);
joystick.addEventListener('pointercancel', resetJoystick);

const cameraJoystick = document.getElementById('cameraJoystick');
const cameraJoystickKnob = document.getElementById('cameraJoystickKnob');
let cameraJoystickPointerId = null;

function updateCameraJoystick(clientX, clientY) {
  const bounds = cameraJoystick.getBoundingClientRect();
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  const offsetX = clientX - centerX;
  const offsetY = clientY - centerY;
  const length = Math.hypot(offsetX, offsetY);
  const scale = length > joystickRadius ? joystickRadius / length : 1;
  const x = offsetX * scale;
  const y = offsetY * scale;
  cameraJoystickKnob.style.transform = `translate(${x}px, ${y}px)`;
  virtualCameraInput.horizontal = THREE.MathUtils.clamp(-x / joystickRadius, -1, 1);
  virtualCameraInput.vertical = THREE.MathUtils.clamp(y / joystickRadius, -1, 1);
}

function resetCameraJoystick() {
  cameraJoystickPointerId = null;
  cameraJoystickKnob.style.transform = 'translate(0, 0)';
  virtualCameraInput.horizontal = 0;
  virtualCameraInput.vertical = 0;
}

cameraJoystick.addEventListener('pointerdown', (event) => {
  cameraJoystickPointerId = event.pointerId;
  cameraJoystick.setPointerCapture(event.pointerId);
  updateCameraJoystick(event.clientX, event.clientY);
});
cameraJoystick.addEventListener('pointermove', (event) => {
  if (event.pointerId === cameraJoystickPointerId) updateCameraJoystick(event.clientX, event.clientY);
});
cameraJoystick.addEventListener('pointerup', resetCameraJoystick);
cameraJoystick.addEventListener('pointercancel', resetCameraJoystick);
window.addEventListener('pointerdown', (e) => {
  if (e.button !== 2) return;
  cameraDragging = true;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  renderer.domElement.style.cursor = 'grabbing';
});
window.addEventListener('pointerup', (e) => {
  if (e.button !== 2) return;
  cameraDragging = false;
  renderer.domElement.style.cursor = 'grab';
});
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('pointermove', (e) => {
  if (!cameraDragging) return;
  cameraYaw -= (e.clientX - lastPointerX) * 0.006;
  cameraPitch = THREE.MathUtils.clamp(cameraPitch + (e.clientY - lastPointerY) * 0.006, -0.5, 1.15);
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
});
renderer.domElement.style.cursor = 'grab';

// ---------- Garage ----------
const garageEl = document.getElementById('garage');
const garageListEl = document.getElementById('garageList');

function renderGarage() {
  garageListEl.innerHTML = '';
  VEHICLE_TIERS.forEach((tier, i) => {
    const unlocked = unlockedTiers.includes(i);
    const equipped = i === currentTierIndex;
    const card = document.createElement('div');
    card.className = 'vehicleCard' + (unlocked ? '' : ' locked') + (equipped ? ' equipped' : '');
    card.innerHTML = `
      <h3>${tier.name}</h3>
      <p>Speed: ${tier.speed}</p>
      <p>Tornado resistance: ${tier.resistance}</p>
      <p>Radar range: ${tier.radarRange}m</p>
      <p>Probe capacity: ${tier.probeCapacity}</p>
      <p>${unlocked ? (equipped ? 'Equipped' : 'Tap to equip') : 'Cost: ' + tier.cost + ' coins'}</p>
    `;
    card.addEventListener('click', () => {
      if (unlocked) {
        applyVehicleTier(i);
        renderGarage();
      } else if (coins >= tier.cost) {
        coins -= tier.cost;
        unlockedTiers.push(i);
        applyVehicleTier(i);
        updateCoinsUI();
        renderGarage();
      }
    });
    garageListEl.appendChild(card);
  });
}

function toggleGarage() {
  garageEl.classList.toggle('hidden');
  if (!garageEl.classList.contains('hidden')) renderGarage();
}
function tryRepairVehicle() {
  const cost = getRepairCost();
  if (cost <= 0) return;
  if (coins < cost) {
    document.getElementById('probeStatus').textContent = 'Not enough coins to repair';
    return;
  }
  coins -= cost;
  vehicle.health = vehicle.maxHealth;
  updateCoinsUI();
  updateRepairButton();
}

function updateRepairButton() {
  const cost = getRepairCost();
  const repairButton = document.getElementById('repairButton');
  if (cost <= 0) {
    repairButton.textContent = 'Vehicle OK';
    repairButton.disabled = true;
  } else {
    repairButton.textContent = `Repair · ${cost}c`;
    repairButton.disabled = coins < cost;
  }
}

// ---------- Game loop ----------
const clock = new THREE.Clock();

// Rankine-vortex radial falloff: rises linearly 0→1 across the core (solid-body
// rotation), then decays as coreRadius/r beyond it (potential flow). Continuous
// everywhere, peaks exactly at the core edge — no zone snapping.
function vortexFalloff(distance, coreRadius, outerRadius) {
  if (distance > outerRadius) return 0;
  if (distance <= coreRadius) return distance / Math.max(coreRadius, 0.001);
  return coreRadius / Math.max(distance, 0.001);
}

function resolveBuildingCollision(previousPosition) {
  const vehicleHalfWidth = 1.35;
  const vehicleHalfDepth = 2.3;
  const currentPosition = vehicle.position;

  for (const structure of structures) {
    if (structure.type !== 'building' || structure.destroyed) continue;
    const building = structure.object;
    const buildingHalfWidth = building.userData.collisionHalfWidth;
    const buildingHalfDepth = building.userData.collisionHalfDepth;
    const overlaps = currentPosition.x + vehicleHalfWidth > building.position.x - buildingHalfWidth
      && currentPosition.x - vehicleHalfWidth < building.position.x + buildingHalfWidth
      && currentPosition.z + vehicleHalfDepth > building.position.z - buildingHalfDepth
      && currentPosition.z - vehicleHalfDepth < building.position.z + buildingHalfDepth;
    if (!overlaps) continue;

    currentPosition.x = previousPosition.x;
    currentPosition.z = previousPosition.z;
    vehicle.velocity = 0;
    vehicle.externalVelocity.x = 0;
    vehicle.externalVelocity.z = 0;
    break;
  }
}

function updateVehicle(dt) {
  const previousPosition = vehicle.position.clone();
  const tier = VEHICLE_TIERS[currentTierIndex];
  const forwardInput = virtualInput.forward;
  const accelerating = keys['KeyW'] || keys['ArrowUp'] || forwardInput > 0.1;
  const braking = keys['KeyS'] || keys['ArrowDown'] || forwardInput < -0.1;
  const keyboardTurn = (keys['KeyA'] || keys['ArrowLeft']) ? 1 : (keys['KeyD'] || keys['ArrowRight']) ? -1 : 0;
  const turn = keyboardTurn || -virtualInput.turn;
  const nearestTornado = tornadoes.reduce((nearest, tornado) => {
    const distance = vehicle.position.distanceTo(tornado.group.position);
    return !nearest || distance < nearest.distance ? { tornado, distance } : nearest;
  }, null);

  // Continuous loss of control authority as you push into stronger wind field,
  // instead of a hard 1 / 0.4 / 0.95 zone snap.
  let accelerationScale = 1;
  if (nearestTornado) {
    const t = nearestTornado.tornado;
    const strength = t.class.repelByTier?.[currentTierIndex] ?? t.class.repel;
    const effective = Math.max(0, strength - tier.resistance);
    if (effective > 0) {
      const falloff = vortexFalloff(nearestTornado.distance, t.coreRadius, t.outerRadius);
      accelerationScale = THREE.MathUtils.clamp(1 - falloff * (effective / 100) * 0.9, 0.12, 1);
    }
  }

  if (accelerating) {
    vehicle.velocity += tier.acceleration * accelerationScale * dt;
  } else if (braking) {
    vehicle.velocity -= tier.acceleration * 1.4 * dt;
  } else {
    const deceleration = tier.deceleration / tier.weight;
    const speedDrop = deceleration * dt;
    vehicle.velocity = Math.sign(vehicle.velocity) * Math.max(0, Math.abs(vehicle.velocity) - speedDrop);
  }
  vehicle.velocity = THREE.MathUtils.clamp(vehicle.velocity, -tier.speed * 0.5, tier.speed);

// 🚗 ENGINE SOUND CONTROL
// ================================

// ================================
// 🚗 ENGINE SOUND CONTROL
// ================================

const isMoving = Math.abs(vehicle.velocity) > 0.5;
if (isMoving && !vehicleWasMoving) {
  if (!engineStarted) {
    ignitionSound.currentTime = 0;
    ignitionSound.play().catch(() => {});
    engineStarted = true;
    setTimeout(() => {
      if (Math.abs(vehicle.velocity) > 0.5 && drivingSound.paused) {
        drivingSound.currentTime = 0;
        drivingSound.play().catch(() => {});
      }
    }, 200);
  }
}
if (isMoving && !braking) {
  drivingSound.volume = 0.4;
}
if (braking && isMoving) {
  drivingSound.volume = 0.15;
}

if (!isMoving && vehicleWasMoving) {
  drivingSound.pause();
  drivingSound.currentTime = 0;
  drivingSound.volume = 0.4;
  engineStarted = false;
}
vehicleWasMoving = isMoving;

  if (Math.abs(vehicle.velocity) > 0.05) {
    vehicle.heading += turn * tier.turn * dt * Math.sign(vehicle.velocity);
  }

  vehicle.externalVelocity.y -= VEHICLE_GRAVITY * dt;
  vehicle.position.x += Math.sin(vehicle.heading) * vehicle.velocity * dt;
  vehicle.position.z += Math.cos(vehicle.heading) * vehicle.velocity * dt;
  vehicle.position.addScaledVector(vehicle.externalVelocity, dt);
  const horizontalDamping = Math.pow(0.18, dt);
  vehicle.externalVelocity.x *= horizontalDamping;
  vehicle.externalVelocity.z *= horizontalDamping;
  vehicle.externalVelocity.y *= Math.pow(0.55, dt);
  if (vehicle.position.y <= 0) {
    vehicle.position.y = 0;
    if (vehicle.externalVelocity.y < 0) vehicle.externalVelocity.y = 0;
  }
  resolveBuildingCollision(previousPosition);

  tornadoes.forEach((tornado) => {
    const offset = vehicle.position.clone().sub(tornado.group.position); // center -> vehicle
    offset.y = 0;
    const distance = offset.length();
    if (distance < 0.001) return;

    const baseRepel = tornado.class.repelByTier?.[currentTierIndex] ?? tornado.class.repel;
    const effectiveStrength = Math.max(0, baseRepel - tier.resistance);
    const tierDangerRadius = tornado.dangerRadius * DANGER_RADIUS_BY_TIER[currentTierIndex];

    // ---- Damage zones (unchanged gameplay pacing) ----
    const inDangerZone = distance <= tierDangerRadius;
    const inOuterZone = distance > tierDangerRadius && distance <= tornado.outerRadius;
    if (inDangerZone || inOuterZone) {
      tornado.damageTimer += dt;
      while (tornado.damageTimer >= TORNADO_DAMAGE_INTERVAL) {
        tornado.damageTimer -= TORNADO_DAMAGE_INTERVAL;
        const damageTable = inDangerZone ? tornado.class.damageByTier : tornado.class.nearbyDamageByTier;
        vehicle.health -= damageTable[currentTierIndex];
      }
    } else {
      tornado.damageTimer = 0;
    }

    // ---- Vortex force field (continuous, physically shaped) ----
    const falloff = vortexFalloff(distance, tornado.coreRadius, tornado.outerRadius);
    if (falloff > 0 && effectiveStrength > 0) {
      const radialDir = offset.clone().normalize(); // outward, center -> vehicle
      const tangentDir = new THREE.Vector3(-radialDir.z, 0, radialDir.x).multiplyScalar(tornado.spinDirection);
      const strengthFrac = effectiveStrength / 100; // 0..1+
      const classSuction = VORTEX_SUCTION_BY_CLASS[tornado.class.name] || 1;
      const outerSuctionFalloff = THREE.MathUtils.clamp(
        1 - distance / Math.max(tornado.outerRadius, 0.001),
        0,
        1
      );

      // Swirl sweeps you around the funnel; suction gently pulls you toward it.
      const tangentialAccel = strengthFrac * falloff * VORTEX_TANGENTIAL_SCALE;
      const radialAccel = strengthFrac * (
        falloff * VORTEX_RADIAL_SUCTION_SCALE
        + outerSuctionFalloff * VORTEX_OUTER_SUCTION_SCALE
      ) * classSuction;

      vehicle.externalVelocity.addScaledVector(tangentDir, tangentialAccel * dt * 10);
      vehicle.externalVelocity.addScaledVector(radialDir, -radialAccel * dt * 10);

      const liftRadius = (tornado.probeRadius + tierDangerRadius) / 2;
      const liftProximity = THREE.MathUtils.clamp(
        1 - distance / Math.max(liftRadius, 0.001),
        0,
        1
      );
      const configuredLift = VORTEX_LIFT_BY_CLASS_AND_TIER[tornado.class.name]?.[currentTierIndex];
      const liftStrength = configuredLift ?? strengthFrac * VORTEX_LIFT_SCALE;
      const liftAccel = liftProximity * liftStrength;
      vehicle.externalVelocity.y += liftAccel * dt;

      // Wind drag bleeds off forward speed, strongest where falloff peaks.
      const drag = THREE.MathUtils.clamp(strengthFrac * falloff * VORTEX_DRAG_SCALE * dt, 0, 0.95);
      vehicle.velocity *= 1 - drag;

      // If you're driving straight into the wind, it bites harder.
      const forwardDirection = new THREE.Vector3(Math.sin(vehicle.heading), 0, Math.cos(vehicle.heading));
      if (vehicle.velocity > 0 && forwardDirection.dot(radialDir) < 0) {
        vehicle.velocity *= Math.max(0, 1 - 3 * falloff * dt);
      }

      if (distance <= tornado.probeRadius) {
        const probeDrag = THREE.MathUtils.clamp(
          strengthFrac * PROBE_ZONE_DRAG_SCALE * falloff * dt,
          0,
          0.95
        );
        vehicle.velocity *= 1 - probeDrag;
      }
    }

    const redZonePullSpeed = RED_ZONE_PULL_SPEED_BY_CLASS[tornado.class.name]?.[currentTierIndex] || 0;
    if (redZonePullSpeed > 0 && distance <= tierDangerRadius && distance > tornado.coreRadius) {
      const radialDir = offset.clone().normalize();
      const currentInwardSpeed = -vehicle.externalVelocity.dot(radialDir);
      const speedCorrection = (redZonePullSpeed - currentInwardSpeed) * RED_ZONE_PULL_RESPONSE * dt;
      vehicle.externalVelocity.addScaledVector(radialDir, -speedCorrection);
    }

    const redZoneTangentialSpeed = RED_ZONE_TANGENTIAL_SPEED_BY_CLASS[tornado.class.name]?.[currentTierIndex] || 0;
    if (redZoneTangentialSpeed > 0 && distance <= tierDangerRadius) {
      const radialDir = offset.clone().normalize();
      const tangentDir = new THREE.Vector3(-radialDir.z, 0, radialDir.x).multiplyScalar(tornado.spinDirection);
      const currentTangentialSpeed = vehicle.externalVelocity.dot(tangentDir);
      const speedCorrection = (redZoneTangentialSpeed - currentTangentialSpeed)
        * RED_ZONE_TANGENTIAL_RESPONSE * dt;
      vehicle.externalVelocity.addScaledVector(tangentDir, speedCorrection);
    }

    // ---- Core deceleration (heavy chop right at the funnel) ----
    if (distance <= tornado.coreRadius) {
      tornado.coreHoldTime += dt;
      const coreDeceleration = tornado.class.coreDecelerationByTier?.[currentTierIndex] || 0;
      vehicle.velocity = Math.sign(vehicle.velocity) * Math.max(0, Math.abs(vehicle.velocity) - coreDeceleration * dt);

      const canLaunch = currentTierIndex === 0
        || (currentTierIndex === 1 && tornado.class.name === 'EF5');
      const launchSpeed = CORE_LAUNCH_SPEED_BY_CLASS[tornado.class.name] || 0;
      if (canLaunch && launchSpeed > 0
        && tornado.coreHoldTime >= CORE_LAUNCH_DELAY
        && vehicle.lastCoreLaunchTornado !== tornado) {
        const launchDirection = offset.lengthSq() > 0
          ? offset.normalize()
          : new THREE.Vector3(1, 0, 0);
        vehicle.externalVelocity.addScaledVector(launchDirection, launchSpeed);
        vehicle.externalVelocity.y = Math.max(vehicle.externalVelocity.y, CORE_LAUNCH_UPWARD_SPEED);
        vehicle.lastCoreLaunchTornado = tornado;
      }
    } else if (vehicle.lastCoreLaunchTornado === tornado) {
      tornado.coreHoldTime = 0;
      vehicle.lastCoreLaunchTornado = null;
    } else {
      tornado.coreHoldTime = 0;
    }

    // ---- Violent ejection for EF3+ cores / low tiers (multi-vortex throw) ----
    const coreEjection = distance <= tornado.coreRadius ? (tornado.class.coreRepel || 0) : 0;
    if (coreEjection > 0 && currentTierIndex < 2) {
      const ejectionFalloff = 1 - distance / Math.max(tornado.coreRadius, 0.001);
      const radialDir = offset.clone().normalize();
      vehicle.externalVelocity.addScaledVector(
        radialDir,
        coreEjection * VORTEX_EJECTION_SCALE * ejectionFalloff * dt
      );
    }

  });

  if (vehicle.health <= 0) respawnVehicle();

  vehicleGroup.rotation.y = vehicle.heading + Math.PI;
}

function respawnVehicle() {
  coins = Math.max(0, coins - 500);
  updateCoinsUI();
  vehicle.position.copy(vehicleSpawnPoint);
  vehicle.velocity = 0;
  vehicle.externalVelocity.set(0, 0, 0);
  vehicle.heading = 0;
  vehicle.health = vehicle.maxHealth;
}

function updateTornado(dt) {
  tornadoPopulationTimer += dt;
  if (tornadoPopulationTimer >= TORNADO_CHECK_INTERVAL) {
    tornadoPopulationTimer = 0;
    const mainTornadoCount = tornadoes.filter(
        (tornado) => !tornado.parent
      ).length;

      if (mainTornadoCount === 0) {
        createTornado();
      } else if (mainTornadoCount === 1 && Math.random() < 0.4) {
        const referencePosition = tornadoes.find(
          (tornado) => !tornado.parent
        ).group.position;
      
        createTornado(referencePosition);
      }
  }

  for (let i = tornadoes.length - 1; i >= 0; i--) {
    const tornado = tornadoes[i];
    tornado.age += dt;
    if (tornado.parent) {
      if (!tornadoes.includes(tornado.parent)) {
        scene.remove(tornado.group);
        tornadoes.splice(i, 1);
        continue;
      }
      tornado.orbitAngle += tornado.orbitSpeed * dt;
      tornado.group.position.x = tornado.parent.group.position.x + Math.cos(tornado.orbitAngle) * tornado.orbitRadius;
      tornado.group.position.z = tornado.parent.group.position.z + Math.sin(tornado.orbitAngle) * tornado.orbitRadius;
    } else {
      tornado.directionTimer += dt;
      tornado.speedTimer += dt;
      tornado.group.position.x += tornado.direction.x * tornado.speed * dt;
      tornado.group.position.z += tornado.direction.y * tornado.speed * dt;
    }

    if (!tornado.parent && (
      Math.abs(tornado.group.position.x) > TORNADO_BOUNDARY
      || Math.abs(tornado.group.position.z) > TORNADO_BOUNDARY
    )) {
      scene.remove(tornado.group);
      tornadoes.splice(i, 1);
      continue;
    }

    if (tornado.directionTimer >= TORNADO_DIRECTION_INTERVAL) {
      tornado.directionTimer = 0;
      const turnAngle = THREE.MathUtils.randFloat(-Math.PI / 4, Math.PI / 4);
      tornado.direction.rotateAround(new THREE.Vector2(0, 0), turnAngle).normalize();
    }
    if (tornado.speedTimer >= TORNADO_SPEED_INTERVAL) {
      tornado.speedTimer = 0;
      tornado.speed = THREE.MathUtils.clamp(
        tornado.speed + THREE.MathUtils.randFloat(-3, 3),
        3,
        5
      );
    }

    const fadeSource = tornado.parent || tornado;
    const fadeProgress = THREE.MathUtils.clamp(
      (fadeSource.age - fadeSource.lifetime) / TORNADO_FADE_DURATION,
      0,
      1
    );
    const opacityScale = 1 - fadeProgress;
    const shrinkProgress = THREE.MathUtils.smoothstep(fadeProgress, 0, 1);
    const scaleFactor = THREE.MathUtils.lerp(1, 0.2, shrinkProgress);
    tornado.group.scale.copy(tornado.baseScale).multiplyScalar(scaleFactor);
    tornado.group.traverse((object) => {
      if (object.material && object.material.userData.baseOpacity !== undefined) {
        object.material.opacity = object.material.userData.baseOpacity * opacityScale;
      }
    });

    tornado.funnel.rotation.y += dt * 2.5;
    tornado.innerFunnel.rotation.y -= dt * 3.4;
    tornado.tornadoDust.rotation.y += dt * 1.8;
    tornado.debris.rotation.y += dt * 2.2;
    tornado.cloudCluster.rotation.y += dt * (0.35 + tornado.class.size * 0.2);
    tornado.debris.position.y = Math.sin(tornado.age * 3) * 0.4;

    if (!tornado.parent && fadeProgress >= 1) {
      scene.remove(tornado.group);
      tornadoes.splice(i, 1);
    }
  }
}

function updateProbes(dt) {
  if (probeCooldown > 0) {
    probeCooldown -= dt;
  }
  document.getElementById('probeStatus').textContent = probeCooldown > 0
    ? `Cooling (${probeCooldown.toFixed(1)}s)`
    : probeInventory[activeProbeType] > 0 ? `Ready (${probeInventory[activeProbeType]})` : 'Buy a probe in shop';
  for (let i = probeMarkers.length - 1; i >= 0; i--) {
    const p = probeMarkers[i];
    p.life -= dt;
    p.mesh.material.opacity = Math.max(0, p.life / 2.0);
    p.mesh.material.transparent = true;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      probeMarkers.splice(i, 1);
    }
  }
}

function updateHUD() {
  const healthPercent = THREE.MathUtils.clamp(vehicle.health / vehicle.maxHealth, 0, 1) * 100;
  document.getElementById('healthValue').textContent = Math.ceil(vehicle.health);
  document.getElementById('healthFill').style.width = `${healthPercent}%`;

  const maxSpeed = VEHICLE_TIERS[currentTierIndex].speed;
  const currentSpeed = Math.abs(vehicle.velocity);
  document.getElementById('speedValue').textContent = currentSpeed.toFixed(0);
  document.getElementById('speedMax').textContent = maxSpeed;
  document.getElementById('speedFill').style.width = `${THREE.MathUtils.clamp(currentSpeed / maxSpeed, 0, 1) * 100}%`;

  const classCounts = Object.fromEntries(TORNADO_CLASSES.map((tornadoClass) => [tornadoClass.name, 0]));
  tornadoes.forEach((tornado) => { classCounts[tornado.class.name] += 1; });
  document.getElementById('tornadoTotal').textContent = tornadoes.length;
  TORNADO_CLASSES.forEach((tornadoClass) => {
    document.getElementById(`${tornadoClass.name.toLowerCase()}Count`).textContent = classCounts[tornadoClass.name];
  });

  const nearestTornado = tornadoes.reduce((nearest, tornado) => {
    const distance = vehicle.position.distanceTo(tornado.group.position);
    return !nearest || distance < nearest.distance ? { tornado, distance } : nearest;
  }, null);
  document.getElementById('stormDist').textContent = nearestTornado ? nearestTornado.distance.toFixed(0) : '--';
  const pct = nearestTornado
    ? THREE.MathUtils.clamp(1 - (nearestTornado.distance - nearestTornado.tornado.probeRadius) / 60, 0, 1) * 100
    : 0;
  document.getElementById('radarFill').style.width = pct + '%';
  updateRepairButton();
}

const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');
const fullMap = document.getElementById('fullMap');
const fullMapCanvas = document.getElementById('fullMapCanvas');
const fullMapClose = document.getElementById('fullMapClose');
const fullMapCtx = fullMapCanvas.getContext('2d');
const MINIMAP_RANGE = 150;
const MINIMAP_COLORS = {
  EF1: '#8fd6ff',
  EF2: '#ffd24d',
  EF3: '#ff9d3d',
  EF4: '#ff4d4d',
  EF5: '#ff00ff',
};

function updateMinimap() {
  const width = minimapCanvas.width;
  const height = minimapCanvas.height;
  const centerX = width / 2;
  const centerY = height / 2;
  const scale = (width / 2) / MINIMAP_RANGE;

  minimapCtx.clearRect(0, 0, width, height);
  minimapCtx.save();
  minimapCtx.beginPath();
  minimapCtx.arc(centerX, centerY, width / 2, 0, Math.PI * 2);
  minimapCtx.clip();
  minimapCtx.translate(centerX, centerY);
  const headingSin = Math.sin(vehicle.heading);
  const headingCos = Math.cos(vehicle.heading);

  tornadoes.forEach((tornado) => {
    const dx = tornado.group.position.x - vehicle.position.x;
    const dz = tornado.group.position.z - vehicle.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance > MINIMAP_RANGE) return;

    const localRight = dx * headingCos - dz * headingSin;
    const localForward = dx * headingSin + dz * headingCos;
    const x = -localRight * scale;
    const y = -localForward * scale;
    const color = MINIMAP_COLORS[tornado.class.name] || '#ffffff';

    minimapCtx.beginPath();
    minimapCtx.arc(x, y, 3 + tornado.class.size * 1.2, 0, Math.PI * 2);
    minimapCtx.fillStyle = color;
    minimapCtx.fill();

    minimapCtx.beginPath();
    minimapCtx.arc(x, y, tornado.dangerRadius * scale, 0, Math.PI * 2);
    minimapCtx.strokeStyle = 'rgba(255, 77, 77, 0.4)';
    minimapCtx.lineWidth = 1;
    minimapCtx.stroke();
  });

  minimapCtx.restore();
  minimapCtx.save();
  minimapCtx.translate(centerX, centerY);
  minimapCtx.beginPath();
  minimapCtx.moveTo(0, -6);
  minimapCtx.lineTo(4, 5);
  minimapCtx.lineTo(-4, 5);
  minimapCtx.closePath();
  minimapCtx.fillStyle = '#4dff88';
  minimapCtx.fill();
  minimapCtx.restore();
}

function drawFullMap() {
  const width = fullMapCanvas.width;
  const height = fullMapCanvas.height;
  const centerX = width / 2;
  const centerY = height / 2;
  const scale = width / groundSize;

  fullMapCtx.clearRect(0, 0, width, height);

  fullMapCtx.fillStyle = '#182b25';
  fullMapCtx.fillRect(0, 0, width, height);

  fullMapCtx.strokeStyle = 'rgba(127, 208, 255, 0.45)';
  fullMapCtx.lineWidth = 2;
  fullMapCtx.strokeRect(0, 0, width, height);

  // Grid
  for (
    let world = -TORNADO_BOUNDARY;
    world <= TORNADO_BOUNDARY;
    world += 100
  ) {
    const x = centerX + world * scale;
    const y = centerY - world * scale;

    fullMapCtx.strokeStyle = 'rgba(180, 220, 190, 0.14)';
    fullMapCtx.lineWidth = 1;

    fullMapCtx.beginPath();

    fullMapCtx.moveTo(x, 0);
    fullMapCtx.lineTo(x, height);

    fullMapCtx.moveTo(0, y);
    fullMapCtx.lineTo(width, y);

    fullMapCtx.stroke();
  }

  // Tornadoes
  tornadoes.forEach((tornado) => {
    const x = centerX - tornado.group.position.x * scale;
    const y = centerY - tornado.group.position.z * scale;

    const color =
      MINIMAP_COLORS[tornado.class.name] || '#ffffff';

    // Danger radius
    fullMapCtx.beginPath();
    fullMapCtx.arc(
      x,
      y,
      tornado.dangerRadius * scale,
      0,
      Math.PI * 2
    );

    fullMapCtx.strokeStyle = 'rgba(255, 77, 77, 0.45)';
    fullMapCtx.lineWidth = 2;
    fullMapCtx.stroke();

    // Tornado marker
    fullMapCtx.beginPath();
    fullMapCtx.arc(
      x,
      y,
      5 + tornado.class.size * 1.8,
      0,
      Math.PI * 2
    );

    fullMapCtx.fillStyle = color;
    fullMapCtx.fill();
  });

  // Player
  const playerX = centerX - vehicle.position.x * scale;
  const playerY = centerY - vehicle.position.z * scale;

  fullMapCtx.beginPath();
  fullMapCtx.arc(
    playerX,
    playerY,
    5,
    0,
    Math.PI * 2
  );

  fullMapCtx.fillStyle = '#4dff88';
  fullMapCtx.fill();
}
function toggleFullMap() {
  const isHidden = fullMap.classList.toggle('hidden');
  if (!isHidden) drawFullMap();
}

minimapCanvas.addEventListener('click', toggleFullMap);
fullMapClose.addEventListener('click', (event) => {
  event.stopPropagation();
  fullMap.classList.add('hidden');
});
fullMap.addEventListener('click', (event) => {
  if (event.target === fullMap) fullMap.classList.add('hidden');
});
window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape') fullMap.classList.add('hidden');
});

function updateCamera(dt) {
  const cameraControlSpeed = 1.8;
  cameraYaw += virtualCameraInput.horizontal * cameraControlSpeed * dt;
  cameraPitch = THREE.MathUtils.clamp(
    cameraPitch + virtualCameraInput.vertical * cameraControlSpeed * dt,
    -0.5,
    1.15
  );
  const cameraAngle = vehicle.heading + cameraYaw;
  const cameraDistance = 11;
  const horizontalDistance = Math.cos(cameraPitch) * cameraDistance;
  const camOffset = new THREE.Vector3(
    -Math.sin(cameraAngle) * horizontalDistance,
    4 + Math.sin(cameraPitch) * cameraDistance,
    -Math.cos(cameraAngle) * horizontalDistance
  );
  const desired = vehicle.position.clone().add(camOffset);
  camera.position.lerp(desired, 0.08);

  let shakeAmount = 0;
  tornadoes.forEach((tornado) => {
    const offset = vehicle.position.clone().sub(tornado.group.position);
    offset.y = 0;
    const distance = offset.length();
    const isViolentTornado = tornado.class.name === 'EF4' || tornado.class.name === 'EF5';
    const tierDangerRadius = tornado.dangerRadius * DANGER_RADIUS_BY_TIER[currentTierIndex];
    const shakeRadius = isViolentTornado
      ? (tornado.probeRadius + tierDangerRadius) / 2
      : tierDangerRadius;
    if (distance < shakeRadius) {
      const proximity = 1 - distance / shakeRadius;
      const coreProximity = THREE.MathUtils.clamp(
        1 - distance / Math.max(tornado.coreRadius, 0.001),
        0,
        1
      );
      const classShake = SCREEN_SHAKE_BY_CLASS[tornado.class.name] || 0;
      const coreBoost = isViolentTornado
        ? 1 + SCREEN_SHAKE_CORE_BOOST * coreProximity * coreProximity
        : 1;
      shakeAmount = Math.max(shakeAmount, proximity * classShake * coreBoost);
    }
  });
  if (shakeAmount > 0) {
    const shake = SCREEN_SHAKE_STRENGTH * Math.min(shakeAmount, 1);
    camera.position.x += THREE.MathUtils.randFloatSpread(shake);
    camera.position.y += THREE.MathUtils.randFloatSpread(shake);
    camera.position.z += THREE.MathUtils.randFloatSpread(shake);
  }
  camera.lookAt(vehicle.position.clone().add(new THREE.Vector3(0, 1, 0)));
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  updateVehicle(dt);
  updateTornado(dt);
  updateStructures(dt);
  updateLargeDebris(dt);
  updateVegetation(dt);
  updateRain(dt);
  updateWeather(dt);
  updateProbes(dt);
  updateHUD();
  updateMinimap();
  if (!fullMap.classList.contains('hidden')) drawFullMap();
  updateCamera(dt);

  renderer.render(scene, camera);
}
animate();