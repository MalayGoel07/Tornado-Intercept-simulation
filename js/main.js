import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { buildTIV, createTIVDeploymentArmor, deployTIVArmor } from './vehicles/TIV2.js';
import { buildMIV } from './vehicles/MIV3.js';

// ---------- Basic scene setup ----------
const scene = new THREE.Scene();
const clearSkyColor = new THREE.Color(0x111b2d);
const stormSkyColor = new THREE.Color(0x07101d);
scene.background = clearSkyColor.clone();
scene.fog = new THREE.Fog(clearSkyColor, 70, 320);
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1000);
const SCREEN_SHAKE_STRENGTH = 0.8;
const SCREEN_SHAKE_CORE_BOOST = 5;
const SCREEN_SHAKE_BY_CLASS = {EF1: 0.3,EF2: 0.45,EF3: 0.6,EF4: 0.85,EF5: 1,};
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = false;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
const ssaoPass = new SSAOPass(scene,camera,Math.floor(window.innerWidth * 0.3),Math.floor(window.innerHeight * 0.3));
ssaoPass.kernelRadius = 2;
ssaoPass.minDistance = 0.005;
ssaoPass.maxDistance = 0.06;
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.16, 0.45, 1.05);
ssaoPass.enabled = false;
bloomPass.enabled = false;
composer.addPass(renderPass);
composer.addPass(ssaoPass);
composer.addPass(bloomPass);

function createSurfaceTexture(baseColor, fleckColors, repeatX, repeatY) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = baseColor;
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 2200; i++) {
    context.globalAlpha = Math.random() * 0.22;
    context.fillStyle = fleckColors[Math.floor(Math.random() * fleckColors.length)];
    const size = Math.random() < 0.94 ? 1 : THREE.MathUtils.randInt(2, 5);
    context.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, size, size);
  }
  context.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

// Audio attempts to start on load and retries after input if the browser blocks autoplay.
const rainAudio = new Audio('../audio/rain.wav');
rainAudio.loop = true;
rainAudio.volume = 0.2;
const tornadoAudio = new Audio('../audio/tornado.mp3');
tornadoAudio.loop = true;
tornadoAudio.volume = 0;
const thunderAudioSources = ['../audio/t1.wav', '../audio/close-t2.wav'];
const TORNADO_AUDIO_RANGE = 100;
let audioUnlocked = sessionStorage.getItem("gameStarted") === "true";
let rainAmount = 0;
let rainTarget = 0;
const ignitionSound = new Audio('../audio/car_ignition.wav');
ignitionSound.volume = 0.7;
const drivingSound = new Audio('../audio/car_driving.wav');
drivingSound.loop = true;
drivingSound.volume = 0.6;
let engineStarted = false;
let vehicleWasMoving = false;

const gameStarted = sessionStorage.getItem("gameStarted");

if (gameStarted === "true") {
    tornadoAudio.volume = 0.35;
    tornadoAudio.play().catch(err => {console.log("Tornado autoplay blocked:", err);});
    sessionStorage.removeItem("gameStarted");
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  ssaoPass.setSize(window.innerWidth, window.innerHeight);
});

// Lighting
const originalHemiSky = 0xc9e2ff;
const originalHemiGround = 0x59624d;
const hemiLight = new THREE.HemisphereLight(originalHemiSky, originalHemiGround, 1.5);
scene.add(hemiLight);
const ambientLight = new THREE.AmbientLight(0xa8bdd6, 0.5);
scene.add(ambientLight);
const sun = new THREE.DirectionalLight(0xffe6bd, 4);
sun.position.set(60, 100, 40);
sun.castShadow = false;
sun.shadow.mapSize.set(512, 512);
sun.shadow.camera.left = -100;
sun.shadow.camera.right = 100;
sun.shadow.camera.top = 100;
sun.shadow.camera.bottom = -100;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 260;
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.02;
scene.add(sun);
scene.add(sun.target);
const rimLight = new THREE.DirectionalLight(0x6ca9ff, 1);
rimLight.position.set(-70, 35, -80);
scene.add(rimLight);

// ---------- Day / Night cycle dressing ----------
const nightSkyColor = new THREE.Color(0x03050a);
const duskSkyColor = new THREE.Color(0x2c2138);
const daySunColor = sun.color.clone();
const nightSunColor = new THREE.Color(0x1c2c55);
const duskSunColor = new THREE.Color(0xff9d5c);
const nightHemiSky = new THREE.Color(0x0c1220);
const nightHemiGround = new THREE.Color(0x05070a);
const duskHemiSky = new THREE.Color(0x5c4058);
const hemiSkyColor = new THREE.Color(originalHemiSky);
const hemiGroundColor = new THREE.Color(originalHemiGround);
let hemiTargetIntensity = 1.1;
const daySkyColor = clearSkyColor.clone();
let dayTimeHours = 10; // in-game clock, starts at 10:00 like the HUD's default readout
const DAY_LENGTH_SECONDS = 600; // one full in-game day every 10 real minutes
const SUN_ORBIT_RADIUS = 140;

const starGeometry = new THREE.BufferGeometry();
const STAR_COUNT = 420;
const starPositions = new Float32Array(STAR_COUNT * 3);
for (let i = 0; i < STAR_COUNT; i++) {
  const radius = THREE.MathUtils.randFloat(260, 400);
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.random() * Math.PI * 0.48;
  starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
  starPositions[i * 3 + 1] = Math.abs(radius * Math.cos(phi)) + 50;
  starPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
}
starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
const starMaterial = new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, transparent: true, opacity: 0, depthWrite: false });
const stars = new THREE.Points(starGeometry, starMaterial);
scene.add(stars);

const moonMesh = new THREE.Mesh(
  new THREE.SphereGeometry(6, 16, 16),
  new THREE.MeshBasicMaterial({ color: 0xe8ecff })
);
moonMesh.visible = false;
scene.add(moonMesh);

const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(10, 8, 8),
    new THREE.MeshBasicMaterial({color: 0xffa347})
);
sunMesh.visible = true;
scene.add(sunMesh);

// Ground
const groundSize = 1200;
const groundTexture = createSurfaceTexture('#31472a', ['#1e301d', '#49623b', '#6e7540'], 36, 36);
const groundMaterial = new THREE.MeshStandardMaterial({ color: 0x6f8562, map: groundTexture, roughness: 0.92, metalness: 0.02 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize),groundMaterial);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(groundSize, 80, 0x445566, 0x333d4d);
grid.visible = false;
scene.add(grid);

// ---------- Roads and buildings ----------
const structures = [];
const largeDebris = [];
const HOUSE_CAP = 20;
const HOUSE_RESPAWN_INTERVAL = 60;
const ROAD_LAYOUT = { count: 3, spacing: 75, length: 700, halfWidth: 4.85 };
const ROAD_SIDEWALK_WIDTH = 1.7;
const ROAD_CURB_HEIGHT = 0.16;
const ROAD_CURB_WIDTH = 0.2;
const ROAD_GUTTER_WIDTH = 0.34;
const ZEBRA_CROSSING_WIDTH = 3.1;

let houseRespawnTimer = 0;
const asphaltTexture = createSurfaceTexture('#383c40', ['#22262a', '#4c5052', '#5b5c58'], 48, 4);
const roadMaterial = new THREE.MeshStandardMaterial({ color: 0xb4b4b0, map: asphaltTexture, roughness: 0.95 });
const roadLineMaterial = new THREE.MeshStandardMaterial({ color: 0xd7c979, roughness: 0.8 });
const roadEdgeMaterial = new THREE.MeshStandardMaterial({ color: 0x7c858d, roughness: 0.88 });
const sidewalkMaterial = new THREE.MeshStandardMaterial({ color: 0x9a9689, roughness: 0.93 });
const crosswalkMaterial = new THREE.MeshStandardMaterial({ color: 0xe8e5d8, roughness: 0.82 });
const drivewayMaterial = new THREE.MeshStandardMaterial({ color: 0x636566, roughness: 0.82, metalness: 0.03 });
const lampPoleMaterial = new THREE.MeshStandardMaterial({ color: 0x27303a, metalness: 0.72, roughness: 0.38 });
const lampGlowMaterial = new THREE.MeshStandardMaterial({ color: 0xffe5a8, emissive: 0xffb347, emissiveIntensity: 2.4, roughness: 0.25 });
const streetLamps = [];
const windowMaterial = new THREE.MeshStandardMaterial({color: 0x9dc8e8,emissive: 0x18334a,emissiveIntensity: 0.35,roughness: 0.28,metalness: 0.15,});
const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x4c4140, roughness: 1 });
const doorMaterial = new THREE.MeshStandardMaterial({ color: 0x2d241e, roughness: 0.72, metalness: 0.08 });
const buildingMaterials = [
  new THREE.MeshStandardMaterial({ color: 0x9b6f52, roughness: 0.9 }),
  new THREE.MeshStandardMaterial({ color: 0x687d8c, roughness: 0.85 }),
  new THREE.MeshStandardMaterial({ color: 0x927f67, roughness: 0.9 }),
];
const houseTrimMaterial = new THREE.MeshStandardMaterial({color: 0xd4d0c4,roughness: 0.78});
const houseRoofMaterial = new THREE.MeshStandardMaterial({color: 0x34383b,roughness: 0.92});
const houseWoodMaterial = new THREE.MeshStandardMaterial({color: 0x59402e,roughness: 0.8});
const houseGlassMaterial = new THREE.MeshStandardMaterial({color: 0x9dc8e8,emissive: 0x163044,emissiveIntensity: 0.3,roughness: 0.2,metalness: 0.08});
const houseGarageMaterial = new THREE.MeshStandardMaterial({color: 0x303437,roughness: 0.75});
const houseMetalMaterial = new THREE.MeshStandardMaterial({color: 0x73777a,roughness: 0.62,metalness: 0.45});

const roadCurbMaterial = new THREE.MeshStandardMaterial({ color: 0xbdb9ac, roughness: 0.85 });
const roadGutterMaterial = new THREE.MeshStandardMaterial({ color: 0x2c2e30, roughness: 0.9 });
const roadDrainMaterial = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.6, metalness: 0.4 });
const stopLineMaterial = new THREE.MeshStandardMaterial({ color: 0xe8e5d8, roughness: 0.75 });
const signPostMaterial = new THREE.MeshStandardMaterial({ color: 0x8b8d8f, metalness: 0.7, roughness: 0.35 });
const stopSignMaterial = new THREE.MeshStandardMaterial({ color: 0xb5121b, roughness: 0.55, metalness: 0.1 });
const stopSignTrimMaterial = new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.5 });

const sidingTextures = [
  createSurfaceTexture('#9b6f52', ['#7f5a41', '#b1815f', '#8c6349'], 3, 22),
  createSurfaceTexture('#687d8c', ['#54656f', '#7a92a3', '#5f717d'], 3, 22),
  createSurfaceTexture('#927f67', ['#786655', '#a5917a', '#8a7561'], 3, 22),
];
buildingMaterials.forEach((mat, i) => { mat.map = sidingTextures[i]; mat.needsUpdate = true; });
const shingleTexture = createSurfaceTexture('#34383b', ['#25282a', '#404448', '#2c2f31'], 10, 30);
houseRoofMaterial.map = shingleTexture;
houseRoofMaterial.needsUpdate = true;
const brickFoundationTexture = createSurfaceTexture('#8a7e72', ['#6f6459', '#a09284', '#7a6e62'], 20, 4);
houseTrimMaterial.map = null;
const foundationMaterial = new THREE.MeshStandardMaterial({ color: 0xb7ada0, map: brickFoundationTexture, roughness: 0.88 });
const shutterMaterial = new THREE.MeshStandardMaterial({ color: 0x2f4a3a, roughness: 0.75 });
const gutterMaterial = new THREE.MeshStandardMaterial({ color: 0x54595d, metalness: 0.5, roughness: 0.4 });
const ventMaterial = new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.7, metalness: 0.2 });
const mailboxPostMaterial = new THREE.MeshStandardMaterial({ color: 0x3c3f42, metalness: 0.4, roughness: 0.5 });
const mailboxMaterial = new THREE.MeshStandardMaterial({ color: 0x2e5f3b, roughness: 0.55, metalness: 0.15 });

function addStreetLamp(road, position, side, isHorizontal) {
  const lamp = new THREE.Group();
  lamp.position.copy(position);
  if (!isHorizontal) lamp.rotation.y = Math.PI / 2;

  const base = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.22, 0.46, 2, 0.04), lampPoleMaterial);
  base.position.y = 0.11;
  lamp.add(base);
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.05, 12), lampPoleMaterial);
  basePlate.position.y = 0.24;
  lamp.add(basePlate);

  const poleLower = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.14, 4.2, 10), lampPoleMaterial);
  poleLower.position.y = 2.35;
  lamp.add(poleLower);
  const poleUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.115, 3.1, 10), lampPoleMaterial);
  poleUpper.position.y = 6.0;
  lamp.add(poleUpper);
  const accessPlate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.32, 0.03), lampPoleMaterial);
  accessPlate.position.set(0, 1.0, 0.14);
  lamp.add(accessPlate);

  const armBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.5, 8), lampPoleMaterial);
  armBase.position.set(0, 7.35, -side * 0.18);
  armBase.rotation.x = side * 1.05;
  lamp.add(armBase);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.55, 8), lampPoleMaterial);
  arm.position.set(0, 7.62, -side * 0.95);
  arm.rotation.x = side * 1.35;
  lamp.add(arm);

  const head = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.18, 0.4, 2, 0.03), lampPoleMaterial);
  head.position.set(0, 7.48, -side * 1.68);
  lamp.add(head);
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.03, 0.34), lampGlowMaterial);
  lens.position.set(0, 7.38, -side * 1.68);
  lamp.add(lens);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 6), lampGlowMaterial);
  bulb.position.set(0, 7.34, -side * 1.68);
  lamp.add(bulb);

  const bannerArm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 6), lampPoleMaterial);
  bannerArm.position.set(0, 4.9, side * 0.28);
  bannerArm.rotation.x = -side * 1.2;
  lamp.add(bannerArm);

  lamp.traverse((obj) => { obj.castShadow = false; obj.receiveShadow = false; });
  road.add(lamp);
  lamp.userData = { active: true, collisionRadius: 0.42, road };
  streetLamps.push(lamp);
}

function addRoad(position, size) {
  const road = new THREE.Group();
  road.position.copy(position);
  const surface = new THREE.Mesh(
    new THREE.BoxGeometry(size.x, 0.08, size.z),
    roadMaterial
  );

  surface.position.y = 0.04;
  surface.receiveShadow = true;
  road.add(surface);
  const isHorizontal = size.x > size.z;
  const roadLength = isHorizontal ? size.x : size.z;
  const roadWidth = isHorizontal ? size.z : size.x;

  for (const side of [-1, 1]) {
    const gutter = new THREE.Mesh(
      new THREE.BoxGeometry(
        isHorizontal ? roadLength : ROAD_GUTTER_WIDTH,
        0.03,
        isHorizontal ? ROAD_GUTTER_WIDTH : roadLength
      ),
      roadGutterMaterial
    );
    gutter.position.set(
      isHorizontal ? 0 : side * (roadWidth / 2 - ROAD_GUTTER_WIDTH / 2),
      0.075,
      isHorizontal ? side * (roadWidth / 2 - ROAD_GUTTER_WIDTH / 2) : 0
    );
    road.add(gutter);

    const curb = new THREE.Mesh(
      new RoundedBoxGeometry(
        isHorizontal ? roadLength : ROAD_CURB_WIDTH,
        ROAD_CURB_HEIGHT,
        isHorizontal ? ROAD_CURB_WIDTH : roadLength,
        1,
        0.025
      ),
      roadCurbMaterial
    );
    curb.position.set(
      isHorizontal ? 0 : side * (roadWidth / 2 + ROAD_CURB_WIDTH / 2),
      ROAD_CURB_HEIGHT / 2 + 0.02,
      isHorizontal ? side * (roadWidth / 2 + ROAD_CURB_WIDTH / 2) : 0
    );
    road.add(curb);

    const sidewalk = new THREE.Mesh(
      new THREE.BoxGeometry(
        isHorizontal ? roadLength : ROAD_SIDEWALK_WIDTH,
        0.075,
        isHorizontal ? ROAD_SIDEWALK_WIDTH : roadLength
      ),
      sidewalkMaterial
    );
    sidewalk.position.set(
      isHorizontal ? 0 : side * (roadWidth / 2 + ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH / 2),
      ROAD_CURB_HEIGHT + 0.035,
      isHorizontal ? side * (roadWidth / 2 + ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH / 2) : 0
    );
    sidewalk.receiveShadow = false;
    road.add(sidewalk);

    const seamCount = Math.max(2, Math.round(roadLength / 4));
    for (let i = 0; i < seamCount; i++) {
      const t = (i + 0.5) / seamCount - 0.5;
      const seam = new THREE.Mesh(
        new THREE.BoxGeometry(
          isHorizontal ? 0.03 : ROAD_SIDEWALK_WIDTH * 0.94,
          0.02,
          isHorizontal ? ROAD_SIDEWALK_WIDTH * 0.94 : 0.03
        ),
        roadGutterMaterial
      );
      seam.position.set(
        isHorizontal ? t * roadLength : sidewalk.position.x,
        ROAD_CURB_HEIGHT + 0.075,
        isHorizontal ? sidewalk.position.z : t * roadLength
      );
      road.add(seam);
    }
  }

  const laneCenter = roadWidth * 0.16;
  for (const side of [-1, 1]) {
    for (let offset = -roadLength / 2 + 4; offset < roadLength / 2; offset += 3.2) {
      const dashLen = 3.0;
      const dash = new THREE.Mesh(
        new THREE.BoxGeometry(isHorizontal ? dashLen : 0.14, 0.022, isHorizontal ? 0.14 : dashLen),
        roadLineMaterial
      );
      dash.position.set(
        isHorizontal ? offset : side * laneCenter,
        0.096,
        isHorizontal ? side * laneCenter : offset
      );
      road.add(dash);
    }
  }

  for (const side of [-1, 1]) {
    const edgeLine = new THREE.Mesh(
      new THREE.BoxGeometry(isHorizontal ? roadLength : 0.14, 0.022, isHorizontal ? 0.14 : roadLength),
      roadLineMaterial
    );
    edgeLine.position.set(
      isHorizontal ? 0 : side * (roadWidth / 2 - 0.3),
      0.096,
      isHorizontal ? side * (roadWidth / 2 - 0.3) : 0
    );
    road.add(edgeLine);
  }

  const drainSpacing = 24;
  for (let offset = -roadLength / 2 + 12; offset < roadLength / 2; offset += drainSpacing) {
    if (Math.abs(offset - Math.round(offset / ROAD_LAYOUT.spacing) * ROAD_LAYOUT.spacing) < 14) continue;
    const side = Math.round(offset / drainSpacing) % 2 === 0 ? -1 : 1;
    const drain = new THREE.Mesh(
      new THREE.BoxGeometry(isHorizontal ? 0.7 : ROAD_GUTTER_WIDTH * 0.9, 0.02, isHorizontal ? ROAD_GUTTER_WIDTH * 0.9 : 0.7),
      roadDrainMaterial
    );
    drain.position.set(
      isHorizontal ? offset : side * (roadWidth / 2 - ROAD_GUTTER_WIDTH / 2),
      0.082,
      isHorizontal ? side * (roadWidth / 2 - ROAD_GUTTER_WIDTH / 2) : offset
    );
    road.add(drain);
  }

  const lampSpacing = 45;
  let lampIndex = 0;
  for (let offset = -roadLength / 2 + 38;offset < roadLength / 2 - 20;offset += lampSpacing) {
    if (Math.abs( offset -Math.round(offset / ROAD_LAYOUT.spacing) * ROAD_LAYOUT.spacing) < 16) continue;
    const side = lampIndex++ % 2 === 0 ? -1 : 1;
    const shoulderOffset =(isHorizontal ? size.z : size.x) / 2 + ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH + 0.4;
    addStreetLamp(road,new THREE.Vector3(isHorizontal ? offset : side * shoulderOffset,0,isHorizontal ? side * shoulderOffset : offset),side,isHorizontal);
  }

scene.add(road);
  structures.push({
    object: road,
    type: 'road',
    destroyed: false
  });
}

function generateRoads(count, spacing, roadLength) {
  const roadWidth = ROAD_LAYOUT.halfWidth * 2;
  for (let i = -count; i <= count; i++) {
    addRoad(
      new THREE.Vector3(0, 0, i * spacing),
      new THREE.Vector3(roadLength, 1, roadWidth)
    );
    addRoad(
      new THREE.Vector3(i * spacing, 0, 0),
      new THREE.Vector3(roadWidth, 1, roadLength)
    );
  }
}

generateRoads(ROAD_LAYOUT.count, ROAD_LAYOUT.spacing, ROAD_LAYOUT.length);

function addStopSign(x, z, facing) {
  const sign = new THREE.Group();
  sign.position.set(x, 0, z);
  sign.rotation.y = facing;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 2.5, 8), signPostMaterial);
  post.position.y = 1.25;
  sign.add(post);
  const octagon = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.035, 8), stopSignMaterial);
  octagon.rotation.x = Math.PI / 2;
  octagon.rotation.z = Math.PI / 8;
  octagon.position.set(0, 2.35, 0.02);
  sign.add(octagon);
  const trim = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.4, 8), stopSignTrimMaterial);
  trim.rotation.z = Math.PI / 8;
  trim.position.set(0, 2.35, 0.04);
  sign.add(trim);
  sign.traverse((obj) => { obj.castShadow = false; obj.receiveShadow = false; });
  scene.add(sign);
  return sign;
}

function addIntersectionCrosswalks() {
  const roadWidth = ROAD_LAYOUT.halfWidth * 2;
  const shoulderWidth = (ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH) * 2;
  const intersectionSize = roadWidth + shoulderWidth;
  const crossingLength = roadWidth + 0.9;
  const stripeWidth = 0.42;
  const stripeGap = 0.55;
  const approachOffset = intersectionSize / 2 + ZEBRA_CROSSING_WIDTH / 2;
  const stopLineOffset = approachOffset - ZEBRA_CROSSING_WIDTH / 2 - 0.55;
  const signOffset = intersectionSize / 2 + 0.5;

  for (let xIndex = -ROAD_LAYOUT.count; xIndex <= ROAD_LAYOUT.count; xIndex++) {
    for (let zIndex = -ROAD_LAYOUT.count; zIndex <= ROAD_LAYOUT.count; zIndex++) {
      const x = xIndex * ROAD_LAYOUT.spacing;
      const z = zIndex * ROAD_LAYOUT.spacing;
      const patch = new THREE.Mesh(
        new THREE.BoxGeometry(intersectionSize, 0.09, intersectionSize),
        roadMaterial
      );
      patch.position.set(x, 0.125, z);
      patch.receiveShadow = false;
      scene.add(patch);

      for (const direction of [
        { x: 0, z: -approachOffset, horizontal: true, sx: 0, sz: -stopLineOffset },
        { x: 0, z: approachOffset, horizontal: true, sx: 0, sz: stopLineOffset },
        { x: -approachOffset, z: 0, horizontal: false, sx: -stopLineOffset, sz: 0 },
        { x: approachOffset, z: 0, horizontal: false, sx: stopLineOffset, sz: 0 }
      ]) {
        for (let offset = -crossingLength / 2; offset <= crossingLength / 2; offset += stripeWidth + stripeGap) {
          const stripe = new THREE.Mesh(
            new THREE.BoxGeometry(
              direction.horizontal ? stripeWidth : ZEBRA_CROSSING_WIDTH,
              0.035,
              direction.horizontal ? ZEBRA_CROSSING_WIDTH : stripeWidth
            ),
            crosswalkMaterial
          );
          stripe.position.set(
            x + direction.x + (direction.horizontal ? offset : 0),
            0.18,
            z + direction.z + (direction.horizontal ? 0 : offset)
          );
          stripe.receiveShadow = false;
          scene.add(stripe);
        }

        const stopLine = new THREE.Mesh(
          new THREE.BoxGeometry(
            direction.horizontal ? 0.35 : crossingLength,
            0.03,
            direction.horizontal ? crossingLength : 0.35
          ),
          stopLineMaterial
        );
        stopLine.position.set(x + direction.sx, 0.16, z + direction.sz);
        scene.add(stopLine);
      }

      for (const corner of [[1, 1], [-1, -1]]) {
        addStopSign(
          x + corner[0] * signOffset,
          z + corner[1] * signOffset,
          Math.atan2(-corner[0], -corner[1])
        );
      }
    }
  }
}

addIntersectionCrosswalks();

// Logical road geometry keeps procedural content out of asphalt and shoulders.
function isPointOnRoad(x, z, safetyMargin = 0) {
  const halfLength = ROAD_LAYOUT.length / 2 + safetyMargin;
  const halfWidth = ROAD_LAYOUT.halfWidth + ROAD_SIDEWALK_WIDTH + safetyMargin;
  for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
    const offset = i * ROAD_LAYOUT.spacing;
    if (Math.abs(z - offset) <= halfWidth && Math.abs(x) <= halfLength) return true;
    if (Math.abs(x - offset) <= halfWidth && Math.abs(z) <= halfLength) return true;
  }
  return false;
}

function addBuilding(position,width,depth,height,materialIndex,rotation=0,drivewayLength=0){
  const building=new THREE.Group();
  const lodDetails=[];
  const lodFarDetails=[];
  building.userData.lodDetails=lodDetails;
  building.userData.lodFarDetails=lodFarDetails;
  building.position.copy(position);
  building.rotation.y=rotation;

  const swapsAxes=Math.abs(Math.sin(rotation))>0.5;

  building.userData.collisionHalfWidth=(swapsAxes?depth:width)/2;
  building.userData.collisionHalfDepth=(swapsAxes?width:depth)/2;
  building.userData.dimensions={width,depth,height,materialIndex};

  const wallMaterial=buildingMaterials[materialIndex%buildingMaterials.length];
  const twoStory=height>7;

  if(drivewayLength>0){
    const driveway=new THREE.Mesh(
      new THREE.BoxGeometry(2.8,0.045,drivewayLength),
      drivewayMaterial
    );
    driveway.position.set(0,0.025,depth/2+drivewayLength/2);
    driveway.receiveShadow=false;
    driveway.castShadow=false;
    building.add(driveway);
    lodFarDetails.push(driveway);

    for(let i=0;i<3;i++){
      const seam=new THREE.Mesh(
        new THREE.BoxGeometry(2.82,0.01,0.03),
        houseGarageMaterial
      );
      seam.position.set(0,0.05,depth/2+drivewayLength*((i+1)/4));
      building.add(seam);
      lodFarDetails.push(seam);
    }

    const mailboxPost=new THREE.Mesh(
      new THREE.CylinderGeometry(0.035,0.045,0.95,8),
      mailboxPostMaterial
    );
    mailboxPost.position.set(-1.7,0.475,depth/2+drivewayLength-0.3);
    building.add(mailboxPost);
    lodFarDetails.push(mailboxPost);

    const mailbox=new THREE.Mesh(
      new RoundedBoxGeometry(0.16,0.18,0.36,2,0.05),
      mailboxMaterial
    );
    mailbox.position.set(-1.7,0.98,depth/2+drivewayLength-0.3);
    building.add(mailbox);
    lodFarDetails.push(mailbox);
  }

  const body=new THREE.Mesh(
    new THREE.BoxGeometry(width,height,depth,3,3,3),
    wallMaterial
  );
  body.position.y=height/2;
  body.castShadow=false;
  body.receiveShadow=false;
  building.add(body);

  const beltCourse=new THREE.Mesh(
    new THREE.BoxGeometry(width+0.05,0.1,depth+0.05),
    houseTrimMaterial
  );
  beltCourse.position.y=height*0.52;
  beltCourse.visible=twoStory;
  building.add(beltCourse);
  lodFarDetails.push(beltCourse);

  const foundation=new THREE.Mesh(
    new THREE.BoxGeometry(width+0.18,0.35,depth+0.18),
    foundationMaterial
  );
  foundation.position.y=0.18;
  foundation.castShadow=false;
  foundation.receiveShadow=false;
  building.add(foundation);
  lodFarDetails.push(foundation);

  const lowerTrim=new THREE.Mesh(
    new THREE.BoxGeometry(width+0.12,0.12,depth+0.12),
    houseTrimMaterial
  );
  lowerTrim.position.y=0.38;
  lowerTrim.castShadow=false;
  lowerTrim.receiveShadow=false;
  building.add(lowerTrim);
  lodFarDetails.push(lowerTrim);

  const ventCount=Math.max(2,Math.round(width/5));
  for(let i=0;i<ventCount;i++){
    const vx=((i+0.5)/ventCount-0.5)*width*0.85;
    const vent=new THREE.Mesh(
      new THREE.BoxGeometry(0.35,0.14,0.02),
      ventMaterial
    );
    vent.position.set(vx,0.28,depth/2+0.1);
    building.add(vent);
    lodFarDetails.push(vent);
  }

  const roofHeight=THREE.MathUtils.clamp(height*0.22,1.5,2.4);
  const roofAngle=Math.atan2(roofHeight,width*0.5);

  const roofPanelGeometry=new THREE.BoxGeometry(
    width*0.59,
    0.22,
    depth+0.72
  );

  const roofLeft=new THREE.Mesh(
    roofPanelGeometry,
    houseRoofMaterial
  );
  roofLeft.position.set(
    -width*0.245,
    height+roofHeight*0.5,
    0
  );
  roofLeft.rotation.z=roofAngle;
  roofLeft.castShadow=false;
  roofLeft.receiveShadow=false;
  building.add(roofLeft);

  const roofRight=new THREE.Mesh(
    roofPanelGeometry,
    houseRoofMaterial
  );
  roofRight.position.set(
    width*0.245,
    height+roofHeight*0.5,
    0
  );
  roofRight.rotation.z=-roofAngle;
  roofRight.castShadow=false;
  roofRight.receiveShadow=false;
  building.add(roofRight);

  for(const side of [-1,1]){
    const eaveDrop=width*0.295*Math.tan(roofAngle);
    const gutter=new THREE.Mesh(
      new THREE.BoxGeometry(0.09,0.09,depth+0.78),
      gutterMaterial
    );
    gutter.position.set(
      side*width*0.497,
      height-eaveDrop+0.02,
      0
    );
    building.add(gutter);
    lodFarDetails.push(gutter);
  }

  const roofFront=new THREE.Mesh(
    new THREE.BoxGeometry(width*0.95,0.12,0.18),
    houseTrimMaterial
  );
  roofFront.position.set(0,height+0.12,depth/2+0.38);
  roofFront.rotation.y=0;
  roofFront.castShadow=false;
  roofFront.receiveShadow=false;
  building.add(roofFront);
  lodFarDetails.push(roofFront);

  const roofBack=roofFront.clone();
  roofBack.position.z=-depth/2-0.38;
  building.add(roofBack);
  lodFarDetails.push(roofBack);

  const ridge=new THREE.Mesh(
    new THREE.BoxGeometry(
      width*0.1,
      0.2,
      depth+0.9
    ),
    houseMetalMaterial
  );
  ridge.position.y=height+roofHeight;
  ridge.castShadow=false;
  ridge.receiveShadow=false;
  building.add(ridge);

  const roofCap=new THREE.Mesh(
    new THREE.BoxGeometry(width*0.13,0.1,depth+0.96),
    houseTrimMaterial
  );
  roofCap.position.y=height+roofHeight+0.1;
  roofCap.castShadow=false;
  roofCap.receiveShadow=false;
  building.add(roofCap);
  lodFarDetails.push(roofCap);

  for(const zSide of [-1,1]){
    const gableVent=new THREE.Mesh(
      new THREE.CylinderGeometry(0.28,0.28,0.06,6),
      ventMaterial
    );
    gableVent.rotation.x=Math.PI/2;
    gableVent.rotation.z=Math.PI/6;
    gableVent.position.set(0,height+roofHeight*0.55,zSide*(depth/2+0.34));
    building.add(gableVent);
    lodDetails.push(gableVent);
  }

  const windowWidth=Math.min(1.35,width*0.19);
  const windowHeight=Math.min(1.25,height*0.2);

  function addWindow(x,y,z,rotationY=0){
    const windowGroup=new THREE.Group();

    const glass=new THREE.Mesh(
      new THREE.BoxGeometry(
        windowWidth,
        windowHeight,
        0.07
      ),
      houseGlassMaterial
    );
    glass.position.z=0.025;
    glass.castShadow=false;
    glass.receiveShadow=false;
    windowGroup.add(glass);

    const frameThickness=0.09;

    const top=new THREE.Mesh(
      new THREE.BoxGeometry(
        windowWidth+0.16,
        frameThickness,
        0.11
      ),
      houseTrimMaterial
    );
    top.position.y=windowHeight/2+0.05;
    top.castShadow=false;
    top.receiveShadow=false;
    windowGroup.add(top);

    const bottom=top.clone();
    bottom.position.y=-windowHeight/2-0.05;
    windowGroup.add(bottom);

    const sill=new THREE.Mesh(
      new THREE.BoxGeometry(
        windowWidth+0.3,
        0.06,
        0.16
      ),
      houseTrimMaterial
    );
    sill.position.set(0,-windowHeight/2-0.13,0.03);
    windowGroup.add(sill);

    const left=new THREE.Mesh(
      new THREE.BoxGeometry(
        frameThickness,
        windowHeight+0.16,
        0.11
      ),
      houseTrimMaterial
    );
    left.position.x=-windowWidth/2-0.05;
    left.castShadow=false;
    left.receiveShadow=false;
    windowGroup.add(left);

    const right=left.clone();
    right.position.x=windowWidth/2+0.05;
    windowGroup.add(right);

    const vertical=new THREE.Mesh(
      new THREE.BoxGeometry(
        0.055,
        windowHeight,
        0.12
      ),
      houseTrimMaterial
    );
    vertical.castShadow=false;
    vertical.receiveShadow=false;
    windowGroup.add(vertical);

    const horizontal=new THREE.Mesh(
      new THREE.BoxGeometry(
        windowWidth,
        0.055,
        0.12
      ),
      houseTrimMaterial
    );
    horizontal.castShadow=false;
    horizontal.receiveShadow=false;
    windowGroup.add(horizontal);

    for(const side of [-1,1]){
      const shutter=new THREE.Mesh(
        new THREE.BoxGeometry(
          windowWidth*0.42,
          windowHeight+0.16,
          0.05
        ),
        shutterMaterial
      );
      shutter.position.set(side*(windowWidth/2+0.05+windowWidth*0.24),0,-0.01);
      windowGroup.add(shutter);
    }

    windowGroup.position.set(x,y,z);
    windowGroup.rotation.y=rotationY;
    building.add(windowGroup);
    lodDetails.push(windowGroup);
  }

  const frontWindowCount=width>12?3:2;
  const floorY=twoStory?[height*0.32,height*0.74]:[height*0.58];

  for(const fy of floorY){
    for(let i=0;i<frontWindowCount;i++){
      const x=((i+1)/(frontWindowCount+1)-0.5)*width*0.72;
      addWindow(
        x,
        fy,
        depth/2+0.055,
        0
      );
    }
  }

  if(width>11){
    for(const fy of floorY){
      addWindow(
        -width*0.25,
        fy,
        -depth/2-0.055,
        Math.PI
      );

      addWindow(
        width*0.25,
        fy,
        -depth/2-0.055,
        Math.PI
      );
    }
  }

  if(depth>7){
    const sideWindowCount=Math.max(
      2,
      Math.floor(depth/5)
    );

    for(const fy of floorY){
      for(let i=0;i<sideWindowCount;i++){
        const z=
          ((i+1)/(sideWindowCount+1)-0.5)*
          depth*0.72;

        addWindow(
          -width/2-0.055,
          fy,
          z,
          Math.PI/2
        );

        addWindow(
          width/2+0.055,
          fy,
          z,
          -Math.PI/2
        );
      }
    }
  }

  const doorWidth=Math.min(1.15,width*0.15);
  const doorHeight=Math.min(2.25,height*0.4);

  const door=new THREE.Mesh(
    new THREE.BoxGeometry(
      doorWidth,
      doorHeight,
      0.12
    ),
    doorMaterial
  );

  door.position.set(
    0,
    doorHeight/2+0.35,
    depth/2+0.07
  );
  door.castShadow=false;
  door.receiveShadow=false;
  building.add(door);
  lodDetails.push(door);

  const doorGlass=new THREE.Mesh(
    new THREE.BoxGeometry(doorWidth*0.3,doorHeight*0.35,0.03),
    houseGlassMaterial
  );
  doorGlass.position.set(0,doorHeight*0.72+0.35,depth/2+0.135);
  building.add(doorGlass);
  lodDetails.push(doorGlass);

  const doorFrameTop=new THREE.Mesh(
    new THREE.BoxGeometry(
      doorWidth+0.25,
      0.14,
      0.16
    ),
    houseTrimMaterial
  );

  doorFrameTop.position.set(
    0,
    doorHeight+0.42,
    depth/2+0.09
  );
  doorFrameTop.castShadow=false;
  doorFrameTop.receiveShadow=false;
  building.add(doorFrameTop);
  lodDetails.push(doorFrameTop);

  const doorFrameLeft=new THREE.Mesh(
    new THREE.BoxGeometry(
      0.13,
      doorHeight,
      0.16
    ),
    houseTrimMaterial
  );

  doorFrameLeft.position.set(
    -doorWidth/2-0.06,
    doorHeight/2+0.35,
    depth/2+0.09
  );
  doorFrameLeft.castShadow=false;
  doorFrameLeft.receiveShadow=false;
  building.add(doorFrameLeft);
  lodDetails.push(doorFrameLeft);

  const doorFrameRight=doorFrameLeft.clone();
  doorFrameRight.position.x=doorWidth/2+0.06;
  building.add(doorFrameRight);
  lodDetails.push(doorFrameRight);

  const knob=new THREE.Mesh(
    new THREE.SphereGeometry(0.055,8,6),
    houseMetalMaterial
  );
  knob.position.set(
    doorWidth*0.27,
    doorHeight*0.48+0.35,
    depth/2+0.15
  );
  knob.castShadow=false;
  knob.receiveShadow=false;
  building.add(knob);
  lodFarDetails.push(knob);

  const porchWidth=Math.min(width*0.42,5.5);

  const porch=new THREE.Mesh(
    new THREE.BoxGeometry(
      porchWidth,
      0.18,
      1.65
    ),
    houseWoodMaterial
  );
  porch.position.set(
    0,
    0.1,
    depth/2+0.85
  );
  porch.castShadow=false;
  porch.receiveShadow=false;
  building.add(porch);
  lodFarDetails.push(porch);

  const porchRoof=new THREE.Mesh(
    new THREE.BoxGeometry(
      porchWidth+0.25,
      0.14,
      1.8
    ),
    houseRoofMaterial
  );
  porchRoof.position.set(
    0,
    3,
    depth/2+0.85
  );
  porchRoof.castShadow=false;
  porchRoof.receiveShadow=false;
  building.add(porchRoof);
  lodFarDetails.push(porchRoof);

  const porchRailHeight=0.85;
  for(const x of [-porchWidth/2+0.35,-porchWidth/6,porchWidth/6,porchWidth/2-0.35]){
    const baluster=new THREE.Mesh(
      new THREE.BoxGeometry(0.06,porchRailHeight,0.06),
      houseTrimMaterial
    );
    baluster.position.set(x,porchRailHeight/2+0.19,depth/2+1.6);
    building.add(baluster);
    lodFarDetails.push(baluster);
  }
  const porchRail=new THREE.Mesh(
    new THREE.BoxGeometry(porchWidth-0.5,0.06,0.06),
    houseTrimMaterial
  );
  porchRail.position.set(0,porchRailHeight+0.19,depth/2+1.6);
  building.add(porchRail);
  lodFarDetails.push(porchRail);

  for(const x of [
    -porchWidth/2+0.25,
    porchWidth/2-0.25
  ]){
    const column=new THREE.Mesh(
      new THREE.BoxGeometry(
        0.18,
        1.7,
        0.18
      ),
      houseTrimMaterial
    );
    column.position.set(
      x,
      0.95,
      depth/2+1.42
    );
    column.castShadow=false;
    column.receiveShadow=false;
    building.add(column);
    lodFarDetails.push(column);
  }

  const step=new THREE.Mesh(
    new THREE.BoxGeometry(
      Math.min(1.7,porchWidth*0.45),
      0.18,
      0.55
    ),
    houseTrimMaterial
  );
  step.position.set(
    0,
    0.1,
    depth/2+1.9
  );
  step.castShadow=false;
  step.receiveShadow=false;
  building.add(step);
  lodFarDetails.push(step);

  if(width>11){
    const garageWidth=width*0.32;
    const garageHeight=3

    const garage=new THREE.Mesh(
      new THREE.BoxGeometry(
        garageWidth,
        garageHeight,
        0.13
      ),
      houseGarageMaterial
    );

    garage.position.set(
      width*0.27,
      garageHeight/2+0.12,
      depth/2+0.08
    );
    garage.castShadow=false;
    garage.receiveShadow=false;
    building.add(garage);
    lodDetails.push(garage);

    for(let i=0;i<5;i++){
      const garageLine=new THREE.Mesh(
        new THREE.BoxGeometry(
          garageWidth*0.88,
          0.045,
          0.15
        ),
        houseMetalMaterial
      );

      garageLine.position.set(
        width*0.27,
        0.35+i*(garageHeight/5),
        depth/2+0.16
      );
      garageLine.castShadow=false;
      garageLine.receiveShadow=false;
      building.add(garageLine);
      lodDetails.push(garageLine);
    }

    const garageFrameTop=new THREE.Mesh(
      new THREE.BoxGeometry(
        garageWidth+0.16,
        0.12,
        0.17
      ),
      houseTrimMaterial
    );
    garageFrameTop.position.set(
      width*0.27,
      garageHeight+0.2,
      depth/2+0.08
    );
    garageFrameTop.castShadow=false;
    garageFrameTop.receiveShadow=false;
    building.add(garageFrameTop);
    lodFarDetails.push(garageFrameTop);

    const garageLight=new THREE.Mesh(
      new THREE.BoxGeometry(0.12,0.16,0.08),
      lampGlowMaterial
    );
    garageLight.position.set(width*0.27-garageWidth/2-0.15,garageHeight*0.75+0.12,depth/2+0.1);
    building.add(garageLight);
    lodFarDetails.push(garageLight);
  }

  if(height>6){
    const chimney=new THREE.Mesh(
      new THREE.BoxGeometry(
        0.65,
        1.5,
        0.65
      ),
      houseTrimMaterial
    );

    chimney.position.set(
      width*0.22,
      height+roofHeight*0.65,
      -depth*0.12
    );
    chimney.castShadow=false;
    chimney.receiveShadow=false;
    building.add(chimney);
    lodDetails.push(chimney);

    const chimneyCap=new THREE.Mesh(
      new THREE.BoxGeometry(
        0.82,
        0.12,
        0.82
      ),
      houseMetalMaterial
    );

    chimneyCap.position.set(
      chimney.position.x,
      chimney.position.y+0.78,
      chimney.position.z
    );
    chimneyCap.castShadow=false;
    chimneyCap.receiveShadow=false;
    building.add(chimneyCap);
    lodFarDetails.push(chimneyCap);

    const chimneyTop=new THREE.Mesh(
      new THREE.BoxGeometry(
        0.58,
        0.1,
        0.58
      ),
      houseTrimMaterial
    );
    chimneyTop.position.set(
      chimney.position.x,
      chimney.position.y+0.86,
      chimney.position.z
    );
    chimneyTop.castShadow=false;
    chimneyTop.receiveShadow=false;
    building.add(chimneyTop);
    lodFarDetails.push(chimneyTop);
  }

  const ac=new THREE.Mesh(
    new THREE.BoxGeometry(
      0.85,
      0.6,
      0.7
    ),
    houseMetalMaterial
  );
  ac.position.set(
    -width*0.28,
    0.9,
    -depth/2-0.38
  );
  ac.castShadow=false;
  ac.receiveShadow=false;
  building.add(ac);
  lodFarDetails.push(ac);

  const acTop=new THREE.Mesh(
    new THREE.BoxGeometry(
      0.92,
      0.08,
      0.76
    ),
    houseTrimMaterial
  );
  acTop.position.set(
    ac.position.x,
    ac.position.y+0.34,
    ac.position.z
  );
  acTop.castShadow=false;
  acTop.receiveShadow=false;
  building.add(acTop);
  lodFarDetails.push(acTop);

  const acFan=new THREE.Mesh(
    new THREE.CylinderGeometry(
      0.18,
      0.18,
      0.04,
      12
    ),
    houseGarageMaterial
  );
  acFan.rotation.x=Math.PI/2;
  acFan.position.set(
    ac.position.x,
    ac.position.y,
    ac.position.z-0.36
  );
  acFan.castShadow=false;
  acFan.receiveShadow=false;
  building.add(acFan);
  lodFarDetails.push(acFan);

  building.traverse(object=>{
    object.castShadow=false;
    object.receiveShadow=false;
  });

  scene.add(building);
  structures.push({
    object:building,
    type:'building',
    destroyed:false
  });
}

function randomHousePlacement(width, depth) {
  const roadHalfWidth = ROAD_LAYOUT.halfWidth;
  const roadHalfLength = ROAD_LAYOUT.length / 2;
  for (let attempt = 0; attempt < 120; attempt++) {
    const isHorizontal = Math.random() < 0.5;
    const roadOffset = THREE.MathUtils.randInt(-ROAD_LAYOUT.count, ROAD_LAYOUT.count) * ROAD_LAYOUT.spacing;
    const alongRoad = THREE.MathUtils.randFloat(-roadHalfLength + 22, roadHalfLength - 22);
    // Keep residential plots back from crossings, leaving clear intersections.
    if (Math.abs(alongRoad - Math.round(alongRoad / ROAD_LAYOUT.spacing) * ROAD_LAYOUT.spacing) < 20) continue;

    const side = Math.random() < 0.5 ? -1 : 1;
    const drivewayLength = THREE.MathUtils.randFloat(5, 12);
    const centerOffset = roadHalfWidth + ROAD_SIDEWALK_WIDTH + drivewayLength + depth / 2;
    const position = isHorizontal
      ? new THREE.Vector3(alongRoad, 0, roadOffset + side * centerOffset)
      : new THREE.Vector3(roadOffset + side * centerOffset, 0, alongRoad);
    const rotation = isHorizontal
      ? (side > 0 ? Math.PI : 0)
      : (side > 0 ? -Math.PI / 2 : Math.PI / 2);
    const nearSpawn = position.length() < 28;
    const candidateRadius = Math.max(width, depth) / 2;
    const nearHouse = structures.some((structure) => (
      structure.type === 'building'
      && !structure.destroyed
      && structure.object.position.distanceTo(position) < candidateRadius + Math.max(
        structure.object.userData.collisionHalfWidth || 8,
        structure.object.userData.collisionHalfDepth || 8
      ) + 10
    ));

    if (!nearSpawn && !nearHouse) return { position, rotation, drivewayLength };
  }
  return null;
}

function addRandomHouse() {
  const width = THREE.MathUtils.randFloat(20, 32);
  const depth = THREE.MathUtils.randFloat(18, 28);
  const placement = randomHousePlacement(width, depth);
  if (!placement) return false;
  addBuilding(
    placement.position,
    width,
    depth,
    THREE.MathUtils.randFloat(12, 18),
    THREE.MathUtils.randInt(0, buildingMaterials.length - 1),
    placement.rotation,
    placement.drivewayLength
  );
  return true;
}

while (structures.filter((structure) => structure.type === 'building').length < HOUSE_CAP && addRandomHouse()) {}

function createLargeDebris(position, strength) {

  let sizeMultiplier = 0.8;
  let minCount = 4;
  let maxCount = 12;

  if (strength >= 5) {
    sizeMultiplier = 0.28;
    minCount = 2;
    maxCount = 4;
  } else if (strength >= 4) {
    sizeMultiplier = 0.38;
    minCount = 2;
    maxCount = 5;
  }

  const count = THREE.MathUtils.clamp(
    Math.round(3 + strength * 1.5),
    minCount,
    maxCount
  );

  for (let i = 0; i < count; i++) {

    const debris = new THREE.Mesh(
      new THREE.BoxGeometry(
        THREE.MathUtils.randFloat(0.45, 1.4) * sizeMultiplier,
        THREE.MathUtils.randFloat(0.35, 1.1) * sizeMultiplier,
        THREE.MathUtils.randFloat(0.45, 1.4) * sizeMultiplier
      ),
      new THREE.MeshStandardMaterial({
        color: i % 2 ? 0x5e5146 : 0x747b7d,
        roughness: 1
      })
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

    largeDebris.push({
      mesh: debris,
      life: THREE.MathUtils.randFloat(4, 7)
    });
  }
}

function createHouseDebris(building, tornado) {
  const { width, depth, height, materialIndex } = building.userData.dimensions;
  const wallMaterial = buildingMaterials[materialIndex % buildingMaterials.length];
  const center = building.getWorldPosition(new THREE.Vector3());
  const windOffset = center.clone().sub(tornado.group.position);
  windOffset.y = 0;
  const radialDirection = windOffset.lengthSq() > 0.001 ? windOffset.normalize() : new THREE.Vector3(1, 0, 0);
  const tangentialDirection = new THREE.Vector3(-radialDirection.z, 0, radialDirection.x).multiplyScalar(tornado.spinDirection);
  const windStrength = { EF3: 10, EF4: 17, EF5: 25 }[tornado.class.name] || 8;
  const worldRotation = building.getWorldQuaternion(new THREE.Quaternion());

  function addFragment(localPosition, dimensions, material, life = THREE.MathUtils.randFloat(5, 9)) {
    const fragment = new THREE.Mesh(new THREE.BoxGeometry(dimensions.x, dimensions.y, dimensions.z), material.clone());
    building.localToWorld(fragment.position.copy(localPosition));
    fragment.quaternion.copy(worldRotation);
    fragment.rotateX(THREE.MathUtils.randFloatSpread(0.4));
    fragment.rotateY(THREE.MathUtils.randFloatSpread(0.4));
    fragment.castShadow = false;
    fragment.receiveShadow = false;
    fragment.userData.velocity = radialDirection.clone()
      .multiplyScalar(THREE.MathUtils.randFloat(windStrength * 0.45, windStrength))
      .addScaledVector(tangentialDirection, THREE.MathUtils.randFloat(-windStrength * 0.45, windStrength * 0.45))
      .add(new THREE.Vector3(THREE.MathUtils.randFloatSpread(3), THREE.MathUtils.randFloat(4, 13), THREE.MathUtils.randFloatSpread(3)));
    fragment.userData.spin = new THREE.Vector3(THREE.MathUtils.randFloatSpread(8), THREE.MathUtils.randFloatSpread(8), THREE.MathUtils.randFloatSpread(8));
    fragment.userData.tornado = tornado;
    scene.add(fragment);
    largeDebris.push({ mesh: fragment, life });
  }

  const floors = 2;
  const acrossFront = Math.max(3, Math.round(width / 3));
  const acrossSide = Math.max(3, Math.round(depth / 3));
  for (let level = 0; level < floors; level++) {
    const y = height * ((level + 0.5) / floors);
    for (let i = 0; i < acrossFront; i++) {
      const x = ((i + 0.5) / acrossFront - 0.5) * width;
      addFragment(new THREE.Vector3(x, y, -depth / 2), new THREE.Vector3(width / acrossFront * 0.92, height / floors * 0.9, 0.28), wallMaterial);
      addFragment(new THREE.Vector3(x, y, depth / 2), new THREE.Vector3(width / acrossFront * 0.92, height / floors * 0.9, 0.28), wallMaterial);
    }
    for (let i = 0; i < acrossSide; i++) {
      const z = ((i + 0.5) / acrossSide - 0.5) * depth;
      addFragment(new THREE.Vector3(-width / 2, y, z), new THREE.Vector3(0.28, height / floors * 0.9, depth / acrossSide * 0.92), wallMaterial);
      addFragment(new THREE.Vector3(width / 2, y, z), new THREE.Vector3(0.28, height / floors * 0.9, depth / acrossSide * 0.92), wallMaterial);
    }
  }

  for (let i = 0; i < 8; i++) {
    const angle = i / 8 * Math.PI * 2;
    const radius = THREE.MathUtils.randFloat(0.15, 0.55) * Math.max(width, depth);
    addFragment(new THREE.Vector3(Math.cos(angle) * radius, height + THREE.MathUtils.randFloat(0.6, 1.8), Math.sin(angle) * radius), new THREE.Vector3(THREE.MathUtils.randFloat(1.2, 2.5), 0.16, THREE.MathUtils.randFloat(1.2, 2.5)), roofMaterial, THREE.MathUtils.randFloat(6, 10));
  }
  for (let i = 0; i < 6; i++) {
    addFragment(new THREE.Vector3(THREE.MathUtils.randFloatSpread(width * 0.35), THREE.MathUtils.randFloat(height * 0.3, height * 0.8), depth / 2 + 0.08), new THREE.Vector3(THREE.MathUtils.randFloat(0.2, 0.5), THREE.MathUtils.randFloat(0.2, 0.5), 0.035), windowMaterial, THREE.MathUtils.randFloat(2, 4));
  }
}

function updateLargeDebris(dt) {
  for (let i = largeDebris.length - 1; i >= 0; i--) {
    const piece = largeDebris[i];
    piece.life -= dt;
    const debrisTornado = piece.mesh.userData.tornado;
    const stormIsActive = debrisTornado && tornadoes.includes(debrisTornado);
    if (debrisTornado && !stormIsActive) piece.life = 0;

    if (stormIsActive) {
      const toTornado = debrisTornado.group.position.clone().sub(piece.mesh.position);
      toTornado.y = 0;
      const distance = toTornado.length();
      const inwardDirection = distance > 0.001 ? toTornado.multiplyScalar(1 / distance) : new THREE.Vector3();
      const tangentialDirection = new THREE.Vector3(-inwardDirection.z, 0, inwardDirection.x)
        .multiplyScalar(debrisTornado.spinDirection);
      const pull = THREE.MathUtils.clamp(30 / Math.max(distance, 2), 1.2, 9);
      piece.mesh.userData.velocity.addScaledVector(inwardDirection, pull * dt * 10);
      piece.mesh.userData.velocity.addScaledVector(tangentialDirection, pull * dt * 7);
      piece.mesh.userData.velocity.y += (14 + debrisTornado.class.size * 5) * dt;
      if (distance <= Math.max(2, debrisTornado.coreRadius * 0.65)) piece.life = 0;
    } else {
      piece.mesh.userData.velocity.y -= 18 * dt;
    }
    piece.mesh.position.addScaledVector(piece.mesh.userData.velocity, dt);
    piece.mesh.rotation.x += piece.mesh.userData.spin.x * dt;
    piece.mesh.rotation.y += piece.mesh.userData.spin.y * dt;
    piece.mesh.rotation.z += piece.mesh.userData.spin.z * dt;
    if (!stormIsActive && piece.mesh.position.y <= 0.15) {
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
const STREETLIGHT_FLIGHT_SPEED_BY_CLASS = {
  EF1: 8,
  EF2: 15,
  EF3: 25,
  EF4: 40,
  EF5: 60
};

const STREETLIGHT_LIFT_BY_CLASS = {
  EF1: 10,
  EF2: 20,
  EF3: 40,
  EF4: 60,
  EF5: 80
};

const STREETLIGHT_FLIGHT_DURATION = 5;
function breakStreetLamp(lamp, tornado) {
  if (!lamp.userData.active || lamp.userData.flight) return;

  const basePosition = lamp.getWorldPosition(
    new THREE.Vector3()
  );

  const windOffset = basePosition
    .clone()
    .sub(tornado.group.position);

  windOffset.y = 0;

  const radialDirection =
    windOffset.lengthSq() > 0.001
      ? windOffset.normalize()
      : new THREE.Vector3(1, 0, 0);

  const tangentialDirection =
    new THREE.Vector3(
      -radialDirection.z,
      0,
      radialDirection.x
    ).multiplyScalar(tornado.spinDirection);

  const flightSpeed =
    STREETLIGHT_FLIGHT_SPEED_BY_CLASS[
      tornado.class.name
    ] || 0;

  const liftSpeed =
    STREETLIGHT_LIFT_BY_CLASS[
      tornado.class.name
    ] || 8;

  lamp.userData.active = false;

  lamp.userData.flight = {
    life: STREETLIGHT_FLIGHT_DURATION,

    velocity:
      radialDirection
        .clone()
        .multiplyScalar(flightSpeed)
        .addScaledVector(
          tangentialDirection,
          flightSpeed * 0.3
        )
        .add(
          new THREE.Vector3(
            THREE.MathUtils.randFloatSpread(2),
            liftSpeed,
            THREE.MathUtils.randFloatSpread(2)
          )
        ),

    spin: new THREE.Vector3(
      THREE.MathUtils.randFloatSpread(7),
      THREE.MathUtils.randFloatSpread(7),
      THREE.MathUtils.randFloatSpread(7)
    ),

    tornado
  };
}

function updateStreetLamps(dt){
  const playerPosition=vehicleGroup.position;
  for(const lamp of streetLamps){
    if(lamp.userData.flight){
      const flight=lamp.userData.flight;
      flight.life-=dt;
      lamp.position.addScaledVector(flight.velocity,dt);
      flight.velocity.y-=8*dt;
      lamp.rotation.x+=flight.spin.x*dt;
      lamp.rotation.y+=flight.spin.y*dt;
      lamp.rotation.z+=flight.spin.z*dt;
      if(flight.life<=0){
        lamp.userData.flight=null;
        lamp.visible=false;
      }
      continue;
    }
    if(!lamp.userData.active)continue;
    if(!lamp.userData.road||lamp.userData.road.parent!==scene){
      lamp.userData.active=false;
      continue;
    }
    const dx=lamp.position.x-playerPosition.x;
    const dz=lamp.position.z-playerPosition.z;
    lamp.visible=dx*dx+dz*dz<=STREETLIGHT_RENDER_DISTANCE_SQ;
    if(!lamp.visible)continue;
    const lampPosition=lamp.getWorldPosition(new THREE.Vector3());
    const tornado=tornadoes.find(candidate=>{
      const tx=lampPosition.x-candidate.group.position.x;
      const tz=lampPosition.z-candidate.group.position.z;
      return tx*tx+tz*tz<=candidate.dangerRadius*candidate.dangerRadius;
    });
    if(tornado)breakStreetLamp(lamp,tornado);
  }
}

function updateStructures(dt) {
  for (const structure of structures) {
    if (structure.type === 'road') continue;
    if (structure.destroyed) continue;
    if (structure.destroying) {
      structure.collapseTimer -= dt;
      structure.object.rotation.z = Math.sin(structure.collapseTimer * 45) * 0.025;
      if (structure.collapseTimer <= 0) {
        structure.destroyed = true;
        scene.remove(structure.object);
        createHouseDebris(structure.object, structure.sourceTornado);
      }
      continue;
    }
    const destructiveClasses = structure.type === 'road'
      ? ['EF2', 'EF3', 'EF4', 'EF5']
      : ['EF3', 'EF4', 'EF5'];
    const tornado = tornadoes.find((candidate) => (
      destructiveClasses.includes(candidate.class.name)
      && structure.object.position.distanceTo(candidate.group.position) <= candidate.dangerRadius
    ));
    if (!tornado) continue;

    const debrisStrength = { EF2: 0.4, EF3: 0.6, EF4: 0.8, EF5: 1.0 }[tornado.class.name];
    if (structure.type === 'building') {
      structure.destroying = true;
      structure.collapseTimer = THREE.MathUtils.randFloat(0.35, 0.7);
      structure.sourceTornado = tornado;
    } else {
      structure.destroyed = true;
      scene.remove(structure.object);
      createLargeDebris(structure.object.position, debrisStrength);
    }
  }

  houseRespawnTimer += dt;
  if (houseRespawnTimer < HOUSE_RESPAWN_INTERVAL) return;
  houseRespawnTimer = 0;
  while (structures.filter((structure) => (
    structure.type === 'building' && !structure.destroyed
  )).length < HOUSE_CAP && addRandomHouse()) {}
}

// ---------- Weather ----------
const cloudLayer=new THREE.Group();

const cloudTopMaterial=new THREE.MeshStandardMaterial({
  color:0x68778a,
  roughness:1,
  transparent:true,
  opacity:0.48,
  depthWrite:false
});

const cloudMidMaterial=new THREE.MeshStandardMaterial({
  color:0x465466,
  roughness:1,
  transparent:true,
  opacity:0.58,
  depthWrite:false
});

const cloudBottomMaterial=new THREE.MeshStandardMaterial({
  color:0x273241,
  roughness:1,
  transparent:true,
  opacity:0.72,
  depthWrite:false
});

const cloudPuffGeometry=new THREE.SphereGeometry(5,14,10);

for(let i=0;i<32;i++){
  const cloud=new THREE.Group();
  const width=THREE.MathUtils.randFloat(28,55);
  const depth=THREE.MathUtils.randFloat(18,38);
  const puffCount=THREE.MathUtils.randInt(10,20);

  for(let j=0;j<puffCount;j++){
    const t=j/(puffCount-1);
    const puff=new THREE.Mesh(
      cloudPuffGeometry,
      j<puffCount*0.28?cloudBottomMaterial:
      j<puffCount*0.65?cloudMidMaterial:cloudTopMaterial
    );

    const angle=Math.random()*Math.PI*2;
    const radius=Math.sqrt(Math.random());
    const x=Math.cos(angle)*radius*width*0.5;
    const z=Math.sin(angle)*radius*depth*0.5;

    puff.position.set(
      x+THREE.MathUtils.randFloatSpread(5),
      THREE.MathUtils.randFloat(-2.5,7),
      z+THREE.MathUtils.randFloatSpread(4)
    );

    const edge=Math.min(
      Math.abs(x)/(width*0.5),
      Math.abs(z)/(depth*0.5)
    );

    const s=THREE.MathUtils.randFloat(1.5,3.8)*(1-edge*0.25);

    puff.scale.set(
      s*THREE.MathUtils.randFloat(1.2,1.8),
      s*THREE.MathUtils.randFloat(0.55,1.15),
      s*THREE.MathUtils.randFloat(1.0,1.6)
    );

    puff.rotation.set(
      THREE.MathUtils.randFloat(-0.15,0.15),
      Math.random()*Math.PI,
      THREE.MathUtils.randFloat(-0.15,0.15)
    );

    cloud.add(puff);
  }

  const wisps=THREE.MathUtils.randInt(3,7);

  for(let j=0;j<wisps;j++){
    const wisp=new THREE.Mesh(cloudPuffGeometry,cloudTopMaterial);

    wisp.position.set(
      THREE.MathUtils.randFloatSpread(width*0.8),
      THREE.MathUtils.randFloat(4,10),
      THREE.MathUtils.randFloatSpread(depth*0.7)
    );

    wisp.scale.set(
      THREE.MathUtils.randFloat(2,5),
      THREE.MathUtils.randFloat(0.25,0.6),
      THREE.MathUtils.randFloat(1,2.5)
    );

    wisp.rotation.y=Math.random()*Math.PI;
    cloud.add(wisp);
  }
  const cloudSpread=groundSize*0.48;
  cloud.position.set(
    THREE.MathUtils.randFloat(-cloudSpread,cloudSpread),
    THREE.MathUtils.randFloat(75,105),
    THREE.MathUtils.randFloat(-cloudSpread,cloudSpread)
  );

  cloud.rotation.y=Math.random()*Math.PI;
  cloud.scale.setScalar(THREE.MathUtils.randFloat(0.8,1.5));
  cloud.userData.speed=THREE.MathUtils.randFloat(0.8,1.8);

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
const rainCount = 200;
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
rainGroup.visible = false;
rainGroup.rotation.z = 0.08;
scene.add(rainGroup);

function setRain(enabled) {
    rainTarget = enabled ? 1 : 0;

    if (enabled) {
        if (audioUnlocked && rainAudio.paused) {
            rainAudio.play().catch(() => {});
        }
    } else {
        rainAudio.pause();
        rainAudio.currentTime = 0;
    }
}

let rainUpdateAccumulator = 0;
const RAIN_UPDATE_INTERVAL = 1 / 60;

function updateRain(dt) {
  rainAmount = THREE.MathUtils.lerp(
    rainAmount,
    rainTarget,
    Math.min(1, dt * 1.5)
  );

  rainGroup.visible = rainAmount > 0.01;
rainMaterial.opacity = 0.08 + rainAmount * 0.58;

if (rainAmount <= 0.01) {
    rainAudio.pause();
    rainAudio.currentTime = 0;
}

  rainGroup.position.set(
    vehicle.position.x,
    0,
    vehicle.position.z
  );

  rainUpdateAccumulator += dt;

  if (rainUpdateAccumulator < RAIN_UPDATE_INTERVAL) {
    return;
  }

  const updateDt = rainUpdateAccumulator;
  rainUpdateAccumulator = 0;

  for (let i = 0; i < rainCount; i++) {
    const yIndex = i * 3 + 1;

    rainPositions[yIndex] -=
      rainSpeeds[i] * updateDt;

    if (rainPositions[yIndex] <= 0) {
      rainPositions[i * 3] =
        THREE.MathUtils.randFloatSpread(70);

      rainPositions[yIndex] =
        THREE.MathUtils.randFloat(35, 55);

      rainPositions[i * 3 + 2] =
        THREE.MathUtils.randFloatSpread(70);
    }

    const streakLength = THREE.MathUtils.clamp(
      rainSpeeds[i] * 0.045,
      0.9,
      1.8
    );

    rainDrop.position.set(
      rainPositions[i * 3],
      rainPositions[yIndex] - streakLength / 2,
      rainPositions[i * 3 + 2]
    );

    rainDrop.scale.set(
      1,
      streakLength,
      1
    );

    rainDrop.updateMatrix();

    rain.setMatrixAt(
      i,
      rainDrop.matrix
    );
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
  if (audioUnlocked) {
    const thunderAudio = new Audio(thunderAudioSources[Math.floor(Math.random() * thunderAudioSources.length)]);
    thunderAudio.volume = THREE.MathUtils.randFloat(0.55, 0.85);
    thunderAudio.play().catch(() => {});
}
  thunderTimer = THREE.MathUtils.randFloat(10, 40) / 1.2;
}

function updateDayNightCycle(dt) {
  dayTimeHours = (dayTimeHours + dt * (24 / DAY_LENGTH_SECONDS)) % 24;

  const angle = ((dayTimeHours - 6) / 24) * Math.PI * 2;
  const sunHeight = Math.sin(angle);
  const dayFactor = THREE.MathUtils.clamp(sunHeight, 0, 1);
  const twilightFactor = THREE.MathUtils.clamp(1 - Math.abs(sunHeight) * 1.6, 0, 1);
  
  sun.position.set(
    vehicle.position.x + Math.cos(angle) * SUN_ORBIT_RADIUS,
    vehicle.position.y + Math.max(6, sunHeight * 110 + 20),
    vehicle.position.z + 40
  );
  sun.target.position.copy(vehicle.position);
  sun.target.updateMatrixWorld();
  sun.intensity = THREE.MathUtils.lerp(0.12, 2.2, dayFactor) + twilightFactor * 0.5;
  sun.color.copy(nightSunColor).lerp(daySunColor, dayFactor).lerp(duskSunColor, twilightFactor * 0.65);

  hemiSkyColor.copy(nightHemiSky).lerp(new THREE.Color(originalHemiSky), dayFactor).lerp(duskHemiSky, twilightFactor * 0.5);
  hemiGroundColor.copy(nightHemiGround).lerp(new THREE.Color(originalHemiGround), dayFactor);
  hemiTargetIntensity = THREE.MathUtils.lerp(0.3, 1.1, dayFactor);
  ambientLight.intensity = THREE.MathUtils.lerp(0.08, 0.25, dayFactor);

  daySkyColor.copy(nightSkyColor).lerp(clearSkyColor, dayFactor).lerp(duskSkyColor, twilightFactor * 0.7);

  stars.position.copy(vehicle.position);
  stars.material.opacity = THREE.MathUtils.clamp(1 - dayFactor * 1.5, 0, 1);
  moonMesh.visible = dayFactor < 0.22;
  moonMesh.position.set(
    vehicle.position.x - Math.cos(angle) * SUN_ORBIT_RADIUS,
    vehicle.position.y + Math.max(6, -sunHeight * 110 + 20),
    vehicle.position.z - 40
  );
  sunMesh.visible = dayFactor > 0.12;
  sunMesh.position.copy(sun.position);

  const timeGlyphEl = document.querySelector('#timeSkipButton .actionGlyph');
  if (timeGlyphEl) timeGlyphEl.textContent = dayFactor > 0.06 ? '☀️' : '🌙';

  const clockEl = document.getElementById('clockValue');
  if (clockEl) {
    const h = Math.floor(dayTimeHours);
    const m = Math.floor((dayTimeHours - h) * 60);
    const ampm = h >= 12 ? 'PM' : 'AM';
    let displayHour = h % 12;
    if (displayHour === 0) displayHour = 12;
    clockEl.textContent = `${displayHour}:${m < 10 ? '0' : ''}${m}${ampm}`;
  }
}

function updateWeather(dt) {
  const gravity = new THREE.Vector3(0, -18.8, 0);
  thunderTimer -= dt;
  if (thunderTimer <= 0) triggerThunder();

  const nearestTornado = tornadoes.reduce((nearest, tornado) => {
    const distance = vehicle.position.distanceTo(tornado.group.position);
    return !nearest || distance < nearest.distance ? { tornado, distance } : nearest;
  }, null);
  const tornadoVolume = nearestTornado ? THREE.MathUtils.clamp(1 - nearestTornado.distance / TORNADO_AUDIO_RANGE, 0, 1) * 0.75: 0;
  tornadoAudio.volume = THREE.MathUtils.lerp(tornadoAudio.volume, tornadoVolume, Math.min(1, dt * 4));

  // Sun position/target and base sky color are now driven by updateDayNightCycle().
  scene.background.lerpColors(daySkyColor, stormSkyColor, rainAmount);
  scene.fog.color.lerpColors(daySkyColor, stormSkyColor, rainAmount);
  scene.fog.near = THREE.MathUtils.lerp(70, 48, rainAmount);
  scene.fog.far = THREE.MathUtils.lerp(320, 210, rainAmount);
  groundMaterial.roughness = THREE.MathUtils.lerp(0.92, 0.58, rainAmount);
  groundMaterial.metalness = THREE.MathUtils.lerp(0.02, 0.12, rainAmount);
  roadMaterial.roughness = THREE.MathUtils.lerp(0.95, 0.42, rainAmount);
  roadMaterial.metalness = THREE.MathUtils.lerp(0, 0.16, rainAmount);
  roofMaterial.roughness = THREE.MathUtils.lerp(1, 0.55, rainAmount);
  bodyMat.roughness = THREE.MathUtils.lerp(0.38, 0.2, rainAmount);

  lightningLight.intensity = Math.max(0, lightningLight.intensity - dt * 38);
  lightningFlash = Math.max(0, lightningFlash - dt * 4.5);
  hemiFlash = Math.max(0, hemiFlash - dt * 8);
  if (hemiFlash <= 0) {
    hemiLight.color.copy(hemiSkyColor);
    hemiLight.groundColor.copy(hemiGroundColor);
    hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, hemiTargetIntensity, Math.min(1, dt * 8));
  } else {
    hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, hemiTargetIntensity, Math.min(1, dt * 8));
  }
  renderer.toneMappingExposure = THREE.MathUtils.lerp(0.85, 1.15, THREE.MathUtils.clamp(Math.sin(((dayTimeHours - 6) / 24) * Math.PI * 2), 0, 1)) + lightningFlash * 2.5;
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
  { name: 'Sedan', cost: 0, speed: 35, acceleration: 9, deceleration: 15, weight: 1.0, resistance: 0, turn: 2.4, radarRange: 100, probeCapacity: 2, color: 0x996633 },
  { name: 'Dow-6', cost: 7500, speed: 15, acceleration: 4, deceleration: 20, weight: 1.5, resistance: 25, turn: 1.5, radarRange: 1500, probeCapacity: 2, color: 0x3377cc },
  { name: 'AIV', cost: 30000, speed: 25, acceleration: 7, deceleration: 35, weight: 3, resistance: 100, turn: 2.6, radarRange: 200, probeCapacity: 4, color: 0x555555 },
  {name: 'TIV',cost: 75000,speed: 20,acceleration: 6,deceleration: 40,weight: 5,resistance: 200,turn: 1.6,radarRange: 250,probeCapacity: 5,color: 0x222222}
];

let unlockedTiers = [0];
try {
  const savedTiers = JSON.parse(localStorage.getItem('unlockedTiers') || '[0]');
  if (Array.isArray(savedTiers) && savedTiers.length) unlockedTiers = savedTiers;
} catch (err) {
  unlockedTiers = [0];
}
function persistUnlockedTiers() {
  try {
    localStorage.setItem('unlockedTiers', JSON.stringify(unlockedTiers));
  } catch (err) {
    // Ignore storage failures (e.g. private browsing) — unlocks still work this session.
  }
}
let currentTierIndex = 0;
let coins = 2000;
const CHASER_DEPLOY_TIME = 5;
let chaserDeploymentState = 'retracted'; // 'retracted' | 'deploying' | 'deployed' | 'retracting'
let chaserDeploymentProgress = 0;
let chaserStabilizers = null;
let chaserPassiveTimer = 0;
let tivPassiveTimer = 0;
const vehicleGroup = new THREE.Group();
const bodyMat = new THREE.MeshStandardMaterial({color: VEHICLE_TIERS[0].color,metalness: 0.42,roughness: 0.32});
const trimMat = new THREE.MeshStandardMaterial({color: 0x171b20,metalness: 0.78,roughness: 0.24});
const darkMetalMat = new THREE.MeshStandardMaterial({color: 0x292d31,metalness: 0.82,roughness: 0.28});
const glassMat = new THREE.MeshStandardMaterial({color: 0x102b3e,metalness: 0.18,roughness: 0.12,transparent: true,opacity: 0.88});
const windshieldMat = new THREE.MeshStandardMaterial({color: 0x18384b,metalness: 0.12,roughness: 0.1,transparent: true,opacity: 0.8});
const lightMat = new THREE.MeshStandardMaterial({color: 0xffe7a3,emissive: 0xff8a18,emissiveIntensity: 2});
const redLightMat = new THREE.MeshStandardMaterial({color: 0xff1818,emissive: 0xff0000,emissiveIntensity: 2.2});
const amberLightMat = new THREE.MeshStandardMaterial({color: 0xffb52e,emissive: 0xff6a00,emissiveIntensity: 1.5});
const wheelMat = new THREE.MeshStandardMaterial({color: 0x111315,roughness: 0.9,metalness: 0.15});
const rimMat = new THREE.MeshStandardMaterial({color: 0x7e858c,roughness: 0.3,metalness: 0.85});
const tireSidewallMat = new THREE.MeshStandardMaterial({color: 0x08090a,roughness: 1
});
const vehicleStyleGroups = [
  new THREE.Group(),
  new THREE.Group(),
  new THREE.Group(),
  new THREE.Group()
];
vehicleStyleGroups.forEach((group) => vehicleGroup.add(group));
const leftHeadlight = new THREE.SpotLight(0xffffff,100,150,Math.PI / 5,0.45,1.5);
const rightHeadlight = new THREE.SpotLight(0xffffff,100,150,Math.PI / 5,0.45,1.5);
const leftHeadlightTarget = new THREE.Object3D();
const rightHeadlightTarget = new THREE.Object3D();

vehicleGroup.add(leftHeadlight);
vehicleGroup.add(rightHeadlight);
vehicleGroup.add(leftHeadlightTarget);
vehicleGroup.add(rightHeadlightTarget);

leftHeadlight.position.set(-0.65, 0.82, -2.25);
rightHeadlight.position.set(0.65, 0.82, -2.25);

leftHeadlightTarget.position.set(-0.65, 0.5, -30);
rightHeadlightTarget.position.set(0.65, 0.5, -30);

leftHeadlight.target = leftHeadlightTarget;
rightHeadlight.target = rightHeadlightTarget;

const leftTailLight = new THREE.Mesh(
  new THREE.BoxGeometry(0.45, 0.18, 0.08),
  redLightMat
);

const rightTailLight = new THREE.Mesh(
  new THREE.BoxGeometry(0.45, 0.18, 0.08),
  redLightMat
);

vehicleGroup.add(leftTailLight);
vehicleGroup.add(rightTailLight);

const suspensionWheels=[];
const ROAD_SURFACE_Y=0.08;
const SUSPENSION_STRENGTH=0.04;
const SUSPENSION_SPEED=12;
const SUSPENSION_BOUNCE_SPEED=7;

function addVehiclePart(
  group,
  geometry,
  material,
  position,
  rotation = null
) {
  const part = new THREE.Mesh(geometry, material);
  part.position.copy(position);

  if (rotation) {
    part.rotation.set(
      rotation.x || 0,
      rotation.y || 0,
      rotation.z || 0
    );
  }

  part.castShadow = false;
  part.receiveShadow = false;
  group.add(part);
  return part;
}

function addWheel(group,x,y,z,radius,width){
    const tire=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,width,24,2),tireSidewallMat);
    tire.rotation.z=Math.PI/2;
    tire.position.set(x,y,z);
    tire.castShadow=false;
    tire.userData.suspensionBaseY=y;
    tire.userData.suspensionRadius=radius;
    tire.userData.suspensionOffset=0;
    group.add(tire);

    const rim=new THREE.Mesh(new THREE.CylinderGeometry(radius*0.56,radius*0.56,width+0.03,20),rimMat);
    rim.rotation.z=Math.PI/2;
    rim.position.set(x,y,z);
    rim.castShadow=false;
    rim.userData.suspensionBaseY=y;
    rim.userData.suspensionRadius=radius;
    rim.userData.suspensionOffset=0;
    group.add(rim);

    const hub=new THREE.Mesh(new THREE.CylinderGeometry(radius*0.18,radius*0.18,width+0.05,16),darkMetalMat);
    hub.rotation.z=Math.PI/2;
    hub.position.set(x,y,z);
    hub.castShadow=false;
    hub.userData.suspensionBaseY=y;
    hub.userData.suspensionRadius=radius;
    hub.userData.suspensionOffset=0;
    group.add(hub);

    if(group===vehicleStyleGroups[3])tivWheels.push(tire,rim,hub);
    suspensionWheels.push(tire,rim,hub);
}
function updateRoadTireSuspension(dt){
    if(!suspensionWheels.length)return;
    const speed=Math.abs(Number(vehicle.velocity)||0);
    const movement=Math.min(speed/30,1);
    const airborne=vehicle.position.y>0.08;
    for(const wheel of suspensionWheels){
        if(!wheel.parent)continue;
        const baseY=wheel.userData.suspensionBaseY;
        const radius=wheel.userData.suspensionRadius;
        if(baseY===undefined||radius===undefined)continue;
        if(airborne){
            wheel.position.y=baseY;
            continue;
        }
        const restY=ROAD_SURFACE_Y+radius;
        const bounce=Math.sin(vehicle.position.x*0.08+vehicle.position.z*0.08)*SUSPENSION_STRENGTH*movement;
        const targetY=restY+bounce;
        wheel.position.y=THREE.MathUtils.lerp(wheel.position.y,targetY,1-Math.exp(-SUSPENSION_SPEED*dt));
    }
}
function addWindowPanel(group,width,height,depth,position,rotationY = 0) {
  const glass = new THREE.Mesh( new THREE.BoxGeometry(width, height, depth),windshieldMat);
  glass.position.copy(position);
  glass.rotation.y = rotationY;
  glass.castShadow = false;
  group.add(glass);
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(
      width + 0.12,
      height + 0.12,
      depth + 0.04
    ),
    trimMat
  );

  frame.position.copy(position);
  frame.rotation.y = rotationY;
  frame.scale.z = 0.25;
  group.add(frame);
  return glass;
}

function addLEDBar(group, width, position) {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.16),lightMat);
  bar.position.copy(position);
  bar.castShadow = false;
  group.add(bar);
  return bar;
}


const _sedanQ = new THREE.Quaternion();
const _sedanE = new THREE.Euler();
const _sedanP = new THREE.Vector3();
const _sedanS = new THREE.Vector3(1, 1, 1);
function sedanMatrix(x, y, z, rot = null) {
    _sedanE.set((rot && rot.x) || 0, (rot && rot.y) || 0, (rot && rot.z) || 0);
    _sedanQ.setFromEuler(_sedanE);
    return new THREE.Matrix4().compose(_sedanP.set(x, y, z), _sedanQ, _sedanS);
}
function sedanRoundedBox(w, h, d, r = 0.04, seg = 1) {
    const radius = Math.max(0.002, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
    return new RoundedBoxGeometry(w, h, d, seg, radius);
}
function sedanProfile(shape, width, bevel = 0.05) {
    const depth = Math.max(width - bevel * 2, 0.01);
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        steps: 1,
        curveSegments: 12,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelOffset: -bevel,
        bevelSegments: 2
    });
    geo.rotateY(-Math.PI / 2);
    geo.translate(depth / 2, 0, 0);
    return toCreasedNormals(geo, 0.7);
}
function sedanBatcher(target) {
    const buckets = new Map();
    return {
        add(geometry, material, matrix) {
            const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
            g.applyMatrix4(matrix);
            for (const name of Object.keys(g.attributes)) {
                if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
            }
            if (!buckets.has(material)) buckets.set(material, []);
            buckets.get(material).push(g);
        },
        flush() {
            for (const [material, list] of buckets) {
                const merged = mergeGeometries(list, false);
                list.forEach(g => g.dispose());
                if (!merged) continue;
                const mesh = new THREE.Mesh(merged, material);
                mesh.castShadow = false;
                mesh.receiveShadow = false;
                target.add(mesh);
            }
            buckets.clear();
        }
    };
}
function sedanStrut(batcher, a, b, radius, mat) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    batcher.add(new THREE.CylinderGeometry(radius, radius, len, 6), mat, new THREE.Matrix4().compose(mid, quat, _sedanS));
}
function buildTwistexStyleCar(group) {
      group.scale.set(0.8, 0.8, 0.8);
    const WHEEL_R = 0.40;
    const WHEEL_W = 0.30;
    const WHEEL_Y = ROAD_SURFACE_Y + WHEEL_R;     // 0.48, same rest height the suspension uses
    const WHEEL_X = 0.90;
    const AXLE_Z = 1.45;
    const HALF_W = 1.05;
    const BELT_Y = 1.10;                           // top of the doors / bottom of the windows
    const ROOF_Y = 1.63;
    const SIZE = 1.5;                              // overall size multiplier: 1 = 4.8 long, 1.3 = 6.2 long
    const paint = new THREE.MeshStandardMaterial({ color: 0xf2f3f4, metalness: 0.14, roughness: 0.32 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x0b0d0f, metalness: 0.4, roughness: 0.45 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1d20, metalness: 0.5, roughness: 0.4 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd5d8da, metalness: 0.95, roughness: 0.16 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xb9bec1, metalness: 0.82, roughness: 0.26 });
    const sensorWhite = new THREE.MeshStandardMaterial({ color: 0xe9ebec, metalness: 0.1, roughness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x15262d, metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.74 });
    const interiorMat = new THREE.MeshStandardMaterial({ color: 0x15181a, roughness: 0.9 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x3a4045, roughness: 0.9 });
    const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff2c9, emissive: 0xffe9a0, emissiveIntensity: 0.65 });
    const amberMat = new THREE.MeshStandardMaterial({ color: 0xff9b21, emissive: 0xff5800, emissiveIntensity: 0.45 });
    const chassisGroup = new THREE.Group();
    chassisGroup.scale.setScalar(SIZE);
    // keep the modelled wheel arches centred on the real (scaled) wheel centres
    chassisGroup.position.y = (ROAD_SURFACE_Y + WHEEL_R * SIZE) - WHEEL_Y * SIZE;
    group.add(chassisGroup);

    const body = sedanBatcher(chassisGroup);
    const add = (geo, mat, x, y, z, rot = null) => body.add(geo, mat, sedanMatrix(x, y, z, rot));
    const box = (w, h, d, mat, x, y, z, rot = null) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rot);
    const rbox = (w, h, d, r, mat, x, y, z, rot = null, seg = 1) => add(sedanRoundedBox(w, h, d, r, seg), mat, x, y, z, rot);
    const cyl = (r1, r2, h, mat, x, y, z, rot = null, radial = 10) =>
        add(new THREE.CylinderGeometry(r1, r2, h, radial), mat, x, y, z, rot);

    // ================= lower body (hood, doors, trunk) with real wheel arches =================
    const ARCH_R = 0.47;
    const BODY_BOTTOM = 0.36;
    const archDy = BODY_BOTTOM - WHEEL_Y;
    const archDz = Math.sqrt(ARCH_R * ARCH_R - archDy * archDy);
    const archRight = Math.atan2(archDy, archDz);
    const archLeft = Math.PI - archRight;

    const lower = new THREE.Shape();
    lower.moveTo(-2.4, BODY_BOTTOM);
    lower.lineTo(-2.4, 0.70);
    lower.quadraticCurveTo(-2.4, 0.88, -2.3, 0.91);      // nose
    lower.lineTo(-2.05, 0.95);
    lower.lineTo(-0.98, BELT_Y);                          // hood rises to the cowl
    lower.lineTo(1.5, BELT_Y);
    lower.lineTo(1.75, 1.14);                             // trunk lid
    lower.lineTo(2.25, 1.13);
    lower.quadraticCurveTo(2.4, 1.12, 2.4, 0.98);
    lower.lineTo(2.4, BODY_BOTTOM);
    lower.lineTo(AXLE_Z + archDz, BODY_BOTTOM);           // rear arch
    lower.absarc(AXLE_Z, WHEEL_Y, ARCH_R, archRight, archLeft, false);
    lower.lineTo(-AXLE_Z + archDz, BODY_BOTTOM);          // front arch
    lower.absarc(-AXLE_Z, WHEEL_Y, ARCH_R, archRight, archLeft, false);
    lower.closePath();
    add(sedanProfile(lower, HALF_W * 2, 0.05), paint, 0, 0, 0);

    for (const z of [-AXLE_Z, AXLE_Z]) {                   // dark wheel-well fill (also hides the tunnel from below)
        box(1.44, 0.6, 0.94, darkMat, 0, 0.66, z);
    }

    // ================= glasshouse =================
    const glasshouse = new THREE.Shape();
    glasshouse.moveTo(-0.98, BELT_Y - 0.04);              // starts slightly inside the body (no z-fighting)
    glasshouse.lineTo(-0.98, BELT_Y);
    glasshouse.lineTo(-0.28, ROOF_Y - 0.01);              // raked windshield
    glasshouse.lineTo(0.78, ROOF_Y - 0.01);
    glasshouse.lineTo(1.55, 1.16);                        // short rear window
    glasshouse.lineTo(1.55, BELT_Y - 0.04);
    glasshouse.closePath();
    add(sedanProfile(glasshouse, 1.92, 0.03), glassMat, 0, 0, 0);

    rbox(1.98, 0.07, 1.14, 0.03, paint, 0, ROOF_Y, 0.25, null, 2);          // roof

    // pillars: A (raked), B (vertical), C (raked the other way)
    const pillarX = 0.985;
    for (const s of [-1, 1]) {
        box(0.09, 0.872, 0.09, paint, s * pillarX, 1.36, -0.63, { x: 0.933 });
        box(0.09, 0.52, 0.10, paint, s * pillarX, 1.36, 0.04);
        box(0.09, 0.90, 0.12, paint, s * pillarX, 1.39, 1.165, { x: -1.03 });
    }

    // ================= simple, aligned details =================
    for (const s of [-1, 1]) {
        rbox(0.06, 0.09, 2.0, 0.02, blackMat, s * (HALF_W + 0.005), 0.41, 0);          // sill
        for (const z of [-0.9, 0.04, 0.98]) box(0.012, 0.6, 0.014, blackMat, s * (HALF_W + 0.003), 0.8, z);   // door seams
        for (const z of [-0.12, 0.84]) rbox(0.04, 0.045, 0.22, 0.015, chromeMat, s * (HALF_W + 0.012), 0.98, z);   // handles
        rbox(0.16, 0.15, 0.22, 0.04, blackMat, s * 1.12, 1.2, -0.83);                  // mirrors (small, attached)

        rbox(0.5, 0.16, 0.06, 0.04, lightMat, s * 0.68, 0.80, -2.385);                 // headlamps (on the light anchors)
        cyl(0.05, 0.05, 0.05, amberMat, s * 0.99, 0.80, -2.385, { x: Math.PI / 2 });   // indicators
        rbox(0.56, 0.26, 0.05, 0.03, blackMat, s * 0.82, 0.80, 2.39);                  // tail-lamp housings
    }
    rbox(0.95, 0.14, 0.05, 0.03, blackMat, 0, 0.50, -2.41);                             // lower intake
    rbox(0.95, 0.12, 0.05, 0.03, blackMat, 0, 0.74, -2.405);                            // grille
    box(0.95, 0.025, 0.055, chromeMat, 0, 0.74, -2.41);                                 // grille bar
    rbox(1.0, 0.10, 0.05, 0.03, blackMat, 0, 0.44, 2.39);                               // rear valance
    cyl(0.045, 0.045, 0.30, chromeMat, -0.65 / SIZE, 0.55, 2.40, { x: Math.PI / 2 });   // exhaust tip (lines up with the smoke)

    // ================= interior (minimal, visible through the glass) =================
    rbox(1.8, 0.05, 1.7, 0.02, interiorMat, 0, 1.16, 0.35);
    rbox(1.7, 0.16, 0.36, 0.05, interiorMat, 0, 1.20, -0.54);                           // dash
    for (const s of [-1, 1]) {
        rbox(0.52, 0.46, 0.13, 0.05, seatMat, s * 0.48, 1.37, 0.02, { x: 0.15 });
        rbox(0.52, 0.10, 0.50, 0.04, seatMat, s * 0.48, 1.20, -0.22);
    }
    rbox(1.7, 0.42, 0.12, 0.05, seatMat, 0, 1.34, 0.72);
    rbox(1.7, 0.10, 0.45, 0.04, seatMat, 0, 1.20, 0.48);

    // ================= roof sensor rig (TWISTEX style) =================
    const ROOF_TOP = ROOF_Y + 0.035;
    const RAIL_Y = ROOF_TOP + 0.05;
    const BAR_Y = RAIL_Y + 0.055;
    const MAST_X = -0.05;
    const MAST_Z = 0.62;

    for (const s of [-1, 1]) {
        box(0.05, 0.05, 1.0, blackMat, s * 0.62, RAIL_Y, 0.25);                          // rails
        for (const z of [-0.2, 0.7]) box(0.08, 0.05, 0.08, blackMat, s * 0.62, ROOF_TOP + 0.025, z);   // feet
    }
    for (const z of [-0.12, MAST_Z]) box(1.5, 0.045, 0.05, blackMat, 0, BAR_Y, z);       // cross bars
    rbox(0.5, 0.22, 0.36, 0.03, sensorWhite, 0.30, BAR_Y + 0.135, 0.45);                 // data-logger box
    cyl(0.06, 0.06, 0.04, blackMat, 0.5, BAR_Y + 0.045, -0.12, null, 12);                // GPS puck

    const mastBase = BAR_Y + 0.02;
    cyl(0.035, 0.035, 1.25, metalMat, MAST_X, mastBase + 0.625, MAST_Z);                 // main mast
    cyl(0.02, 0.02, 0.4, metalMat, MAST_X, mastBase + 1.45, MAST_Z);                      // top pole

    for (const s of [-1, 1]) {
        sedanStrut(body, new THREE.Vector3(MAST_X, mastBase + 0.95, MAST_Z), new THREE.Vector3(s * 0.62, BAR_Y, -0.12), 0.02, metalMat);   // front braces
        sedanStrut(body, new THREE.Vector3(MAST_X, mastBase + 1.15, MAST_Z), new THREE.Vector3(s * 0.62, RAIL_Y, 0.74), 0.008, metalMat);   // rear guy wires
    }

    const boomY = mastBase + 1.15;
    cyl(0.022, 0.022, 1.0, metalMat, MAST_X - 0.05, boomY, MAST_Z, { z: Math.PI / 2 });  // top boom
    cyl(0.05, 0.05, 0.1, blackMat, MAST_X - 0.55, boomY + 0.05, MAST_Z);                 // anemometer hub
    box(0.26, 0.02, 0.03, chromeMat, MAST_X - 0.55, boomY + 0.11, MAST_Z);               // cups
    box(0.03, 0.02, 0.26, chromeMat, MAST_X - 0.55, boomY + 0.11, MAST_Z);
    cyl(0.045, 0.045, 0.18, sensorWhite, MAST_X + 0.45, boomY + 0.09, MAST_Z);           // temp/humidity probe

    const boom2Y = mastBase + 0.78;
    cyl(0.02, 0.02, 0.9, metalMat, MAST_X, boom2Y, MAST_Z - 0.3, { x: Math.PI / 2 });    // forward boom
    box(0.09, 0.09, 0.16, sensorWhite, MAST_X, boom2Y, MAST_Z - 0.78);

    const pipeY = mastBase + 0.5;                                                        // white PVC "L" pipe
    cyl(0.04, 0.04, 0.42, sensorWhite, MAST_X + 0.21, pipeY, MAST_Z, { z: Math.PI / 2 });
    add(new THREE.SphereGeometry(0.055, 8, 6), sensorWhite, MAST_X + 0.42, pipeY, MAST_Z);
    cyl(0.04, 0.04, 0.24, sensorWhite, MAST_X + 0.42, pipeY - 0.14, MAST_Z);

    cyl(0.055, 0.07, 0.06, blackMat, -0.62, RAIL_Y + 0.05, 0.7);                         // whip antenna
    cyl(0.011, 0.011, 1.2, metalMat, -0.62, RAIL_Y + 0.68, 0.7);

    body.flush();

    for (const s of [-1, 1]) {
        addWheel(group, s * WHEEL_X * SIZE, ROAD_SURFACE_Y + WHEEL_R * SIZE, -AXLE_Z * SIZE, WHEEL_R * SIZE, WHEEL_W * SIZE);
        addWheel(group, s * WHEEL_X * SIZE, ROAD_SURFACE_Y + WHEEL_R * SIZE, AXLE_Z * SIZE, WHEEL_R * SIZE, WHEEL_W * SIZE);
    }
}

const _chaserQ = new THREE.Quaternion();
const _chaserE = new THREE.Euler();
const _chaserP = new THREE.Vector3();
const _chaserS = new THREE.Vector3(1, 1, 1);
const chaserStripeMats = new Map();
function chaserMatrix(x, y, z, rot = null) {
    _chaserE.set((rot && rot.x) || 0, (rot && rot.y) || 0, (rot && rot.z) || 0);
    _chaserQ.setFromEuler(_chaserE);
    return new THREE.Matrix4().compose(_chaserP.set(x, y, z), _chaserQ, _chaserS);
}
function chaserRoundedBox(w, h, d, r = 0.05, seg = 1) {
    const radius = Math.max(0.002, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
    return new RoundedBoxGeometry(w, h, d, seg, radius);
}
function chaserProfile(shape, width, bevel = 0.05) {
    const depth = Math.max(width - bevel * 2, 0.01);
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        steps: 1,
        curveSegments: 12,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelOffset: -bevel,
        bevelSegments: 2
    });
    geo.rotateY(-Math.PI / 2);
    geo.translate(depth / 2, 0, 0);
    return toCreasedNormals(geo, 0.7);
}
function chaserBatcher(target) {
    const buckets = new Map();
    return {
        add(geometry, material, matrix) {
            const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
            g.applyMatrix4(matrix);
            for (const name of Object.keys(g.attributes)) {
                if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
            }
            if (!buckets.has(material)) buckets.set(material, []);
            buckets.get(material).push(g);
        },
        flush() {
            for (const [material, list] of buckets) {
                const merged = mergeGeometries(list, false);
                list.forEach(g => g.dispose());
                if (!merged) continue;
                const mesh = new THREE.Mesh(merged, material);
                mesh.castShadow = false;
                mesh.receiveShadow = false;
                target.add(mesh);
            }
            buckets.clear();
        }
    };
}
function chaserStrut(batcher, a, b, radius, mat) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    batcher.add(new THREE.CylinderGeometry(radius, radius, len, 6), mat,
        new THREE.Matrix4().compose(mid, quat, _chaserS));
}
function chaserStripeTexture(repeat, vertical = false) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f2f2ee';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#cf2027';
    if (vertical) ctx.fillRect(0, 0, 64, 32);
    else ctx.fillRect(0, 0, 32, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    if (vertical) tex.repeat.set(1, repeat);
    else tex.repeat.set(repeat, 1);
    tex.anisotropy = 4;
    return tex;
}
function chaserStripedBar(parent, w, h, d, x, y, z, stripeFaces, repeat, vertical, baseMat) {
    const key = repeat + (vertical ? 'v' : 'h');
    let stripeMat = chaserStripeMats.get(key);
    if (!stripeMat) {
        stripeMat = new THREE.MeshStandardMaterial({
            map: chaserStripeTexture(repeat, vertical),
            roughness: 0.5,
            metalness: 0.1
        });
        chaserStripeMats.set(key, stripeMat);
    }
    const mats = [0, 1, 2, 3, 4, 5].map(i => (stripeFaces.includes(i) ? stripeMat : baseMat));
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    parent.add(mesh);
    return mesh;
}

function buildHeavyDutyChaser(group) {
      group.scale.set(0.8, 0.8, 0.8);
    const TIRE_R = 0.72;
    const WHEEL_Y = ROAD_SURFACE_Y + TIRE_R;   // matches updateRoadTireSuspension()
    const FRONT_AXLE_Z = -2.4;
    const REAR_AXLES = [2.45, 3.85];
    const DECK_TOP = 1.77;
    const RADAR_Z = 3.05;
    const paint = bodyMat;                       // recoloured by applyVehicleTier()
    const dishBlue = new THREE.MeshStandardMaterial({ color: 0x1a6cff, metalness: 0.35, roughness: 0.38, side: THREE.DoubleSide });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0xdfe3e5, metalness: 0.25, roughness: 0.4 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd0d5d9, metalness: 0.95, roughness: 0.16 });
    const alumMat = new THREE.MeshStandardMaterial({ color: 0xb4babe, metalness: 0.75, roughness: 0.42 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x0d0f11, metalness: 0.55, roughness: 0.42 });
    const interiorMat = new THREE.MeshStandardMaterial({ color: 0x16191c, roughness: 0.85 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x353b40, roughness: 0.9 });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x060708, roughness: 0.95 });
    const chassisGroup = new THREE.Group();
    group.add(chassisGroup);
    const body = chaserBatcher(chassisGroup);
    const add = (geo, mat, x, y, z, rot = null, b = body) => b.add(geo, mat, chaserMatrix(x, y, z, rot));
    const box = (w, h, d, mat, x, y, z, rot = null, b = body) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rot, b);
    const rbox = (w, h, d, r, mat, x, y, z, rot = null, b = body, seg = 1) =>
        add(chaserRoundedBox(w, h, d, r, seg), mat, x, y, z, rot, b);

    // ================= running gear =================
    for (const s of [-1, 1]) box(0.22, 0.62, 7.9, darkMetalMat, s * 0.55, 1.3, 0.7);   // frame rails
    for (const z of [FRONT_AXLE_Z, ...REAR_AXLES]) {
        add(new THREE.CylinderGeometry(0.1, 0.1, 2.3, 10), darkMetalMat, 0, WHEEL_Y, z, { z: Math.PI / 2 });
        if (z > 0) add(new THREE.SphereGeometry(0.27, 10, 8), darkMetalMat, 0, WHEEL_Y, z);   // differential
    }
    for (const s of [-1, 1]) addWheel(group, s * 1.3, WHEEL_Y, FRONT_AXLE_Z, TIRE_R, 0.46);
    for (const z of REAR_AXLES) {
        for (const s of [-1, 1]) {                                                       // dual rear tires
            addWheel(group, s * 1.38, WHEEL_Y, z, TIRE_R, 0.36);
            addWheel(group, s * 0.98, WHEEL_Y, z, TIRE_R, 0.36);
        }
    }

    // ================= hood + fenders =================
    const hoodShape = new THREE.Shape();
    hoodShape.moveTo(-3.28, 1.3);
    hoodShape.lineTo(-3.28, 1.98);
    hoodShape.quadraticCurveTo(-3.26, 2.2, -2.98, 2.22);
    hoodShape.lineTo(-1.72, 2.4);
    hoodShape.lineTo(-1.72, 1.3);
    hoodShape.closePath();
    add(chaserProfile(hoodShape, 2.1, 0.07), paint, 0, 0, 0);
    const ARCH_R = 0.86;
    const archDy = 1.1 - WHEEL_Y;
    const archDz = Math.sqrt(ARCH_R * ARCH_R - archDy * archDy);
    const archLeft = Math.atan2(archDy, -archDz);
    const archRight = Math.atan2(archDy, archDz);
    const fenderShape = new THREE.Shape();
    fenderShape.moveTo(-3.3, 1.1);
    fenderShape.lineTo(FRONT_AXLE_Z - archDz, 1.1);
    fenderShape.absarc(FRONT_AXLE_Z, WHEEL_Y, ARCH_R, archLeft, archRight, true);
    fenderShape.lineTo(-1.4, 1.1);
    fenderShape.lineTo(-1.4, 2.15);
    fenderShape.lineTo(-3.0, 2.05);
    fenderShape.quadraticCurveTo(-3.3, 2.0, -3.3, 1.75);
    fenderShape.closePath();
    const fenderGeo = chaserProfile(fenderShape, 0.5, 0.05);
    for (const s of [-1, 1]) {
        add(fenderGeo, paint, s * 1.27, 0, 0);

        // black wheel-arch flare
        const flare = new THREE.TorusGeometry(ARCH_R + 0.01, 0.035, 5, 18, archLeft - archRight);
        flare.rotateZ(archRight);
        flare.rotateY(-Math.PI / 2);
        add(flare, blackMat, s * 1.5, WHEEL_Y, FRONT_AXLE_Z);

        box(0.34, 0.012, 0.22, blackMat, s * 1.27, 2.13, -1.85);   // cowl vent
    }

    // ================= nose, grille, lights, bumper =================
    rbox(1.5, 0.9, 0.14, 0.06, noseMat, 0, 1.75, -3.3);
    box(1.22, 0.7, 0.05, blackMat, 0, 1.75, -3.37);
    for (let i = 0; i < 7; i++) box(0.05, 0.66, 0.04, chromeMat, -0.54 + i * 0.18, 1.75, -3.395);

    for (const s of [-1, 1]) {
        rbox(0.62, 0.42, 0.14, 0.05, noseMat, s * 1.1, 1.55, -3.3);
        add(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 14), lightMat, s * 0.98, 1.55, -3.385, { x: Math.PI / 2 });
        add(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10), amberLightMat, s * 1.27, 1.55, -3.385, { x: Math.PI / 2 });
    }

    rbox(3.0, 0.38, 0.46, 0.07, blackMat, 0, 1.1, -3.5, null, body, 2);   // big steel bumper
    box(1.4, 0.05, 0.36, darkMetalMat, 0, 1.31, -3.5);                     // bumper step plate

    // ================= crew cab =================
    rbox(2.84, 1.15, 2.7, 0.09, paint, 0, 1.825, -0.4, null, body, 2);   // lower cab / doors
    rbox(2.9, 0.2, 2.4, 0.05, blackMat, 0, 1.32, -0.45);                   // rocker panel

    const greenhouse = new THREE.Shape();                                   // glass band with raked windshield
    greenhouse.moveTo(-1.72, 2.38);
    greenhouse.lineTo(-1.36, 3.3);
    greenhouse.lineTo(0.93, 3.3);
    greenhouse.lineTo(0.93, 2.38);
    greenhouse.closePath();
    add(chaserProfile(greenhouse, 2.7, 0.03), windshieldMat, 0, 0, 0);

    rbox(2.84, 0.14, 2.5, 0.07, paint, 0, 3.36, -0.25, null, body, 2);   // roof
    rbox(2.76, 0.1, 0.4, 0.05, paint, 0, 3.27, -1.6, { x: -0.12 });      // sun visor
    for (const x of [-0.5, 0, 0.5]) {                                       // amber roof markers
        add(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 8), amberLightMat, x, 3.28, -1.81, { x: Math.PI / 2 });
    }

    for (const s of [-1, 1]) {
        box(0.12, 0.98, 0.13, paint, s * 1.37, 2.85, -1.54, { x: 0.38 });   // A pillar
        box(0.12, 0.92, 0.16, paint, s * 1.37, 2.85, -0.35);                  // B pillar
        box(0.12, 0.92, 0.2, paint, s * 1.37, 2.85, 0.85);                    // C pillar

        for (const z of [-1.62, -0.35, 0.85]) box(0.02, 1.0, 0.02, blackMat, s * 1.425, 1.82, z);   // door seams
        for (const z of [-0.55, 0.55]) box(0.05, 0.06, 0.26, chromeMat, s * 1.44, 2.18, z);          // handles

        // big tow mirrors
        chaserStrut(body, new THREE.Vector3(s * 1.42, 2.55, -1.62), new THREE.Vector3(s * 1.8, 2.6, -1.7), 0.03, blackMat);
        chaserStrut(body, new THREE.Vector3(s * 1.42, 3.02, -1.55), new THREE.Vector3(s * 1.8, 2.98, -1.7), 0.03, blackMat);
        rbox(0.1, 0.74, 0.42, 0.04, blackMat, s * 1.86, 2.8, -1.72);
        box(0.02, 0.6, 0.34, chromeMat, s * 1.86, 2.8, -1.5);

        // cab steps
        box(0.48, 0.05, 0.5, blackMat, s * 1.62, 1.04, -1.2);
        box(0.48, 0.05, 0.5, blackMat, s * 1.62, 1.04, 0.62);
    }

    // interior (visible through the glass)
    rbox(2.5, 0.86, 2.0, 0.05, interiorMat, 0, 2.82, -0.3);
    rbox(2.5, 0.3, 0.5, 0.05, interiorMat, 0, 2.55, -1.35);
    for (const s of [-1, 1]) rbox(0.75, 0.85, 0.5, 0.1, seatMat, s * 0.6, 2.75, -0.7);
    rbox(2.2, 0.8, 0.45, 0.1, seatMat, 0, 2.7, 0.5);
    add(new THREE.TorusGeometry(0.22, 0.03, 5, 14), interiorMat, -0.6, 2.7, -1.15, { x: -0.9 });

    rbox(2.84, 0.95, 0.07, 0.03, paint, 0, 2.86, 0.99);                    // cab back wall
    box(1.3, 0.5, 0.02, windshieldMat, 0, 2.95, 1.03);                     // rear window

    // ================= under-body =================
    add(new THREE.CylinderGeometry(0.34, 0.34, 1.2, 14), alumMat, 1.25, 0.95, -0.3, { x: Math.PI / 2 });   // fuel tank
    for (const z of [-0.75, -0.1]) add(new THREE.TorusGeometry(0.35, 0.02, 5, 14), darkMetalMat, 1.25, 0.95, z);
    rbox(0.52, 0.5, 1.2, 0.05, blackMat, -1.25, 1.0, -0.3);                // battery box

    // ================= flatbed =================
    rbox(2.96, 0.14, 3.64, 0.04, blackMat, 0, 1.7, 2.8);                   // deck plate

    for (const s of [-1, 1]) {
        chaserStripedBar(chassisGroup, 0.1, 0.18, 3.64, s * 1.53, 1.72, 2.8, [0, 1], Math.round(3.64 / 0.45), false, noseMat);
        rbox(0.5, 0.58, 0.6, 0.05, alumMat, s * 1.3, 1.32, 1.35);           // silver tool lockers
        rbox(0.32, 0.5, 0.16, 0.04, blackMat, s * 1.38, 1.4, 4.7);          // tail-lamp housings
        box(0.24, 0.4, 0.03, redLightMat, s * 1.38, 1.4, 4.79);
        box(0.55, 0.75, 0.04, rubberMat, s * 1.2, 1.1, 4.6);                // mud flaps
    }
    chaserStripedBar(chassisGroup, 3.16, 0.18, 0.1, 0, 1.72, 4.65, [4, 5], Math.round(3.16 / 0.45), false, noseMat);
    box(2.7, 0.22, 0.22, darkMetalMat, 0, 1.0, 4.72);                      // rear bumper bar

    // equipment cabinet behind the cab
    rbox(2.3, 0.9, 1.0, 0.07, paint, 0, DECK_TOP + 0.45, 1.6, null, body, 2);
    for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) box(0.03, 0.05, 0.5, blackMat, s * 1.16, 2.0 + i * 0.12, 1.6);      // louvers
        box(0.08, 0.14, 0.04, chromeMat, s * 0.6, 2.2, 2.12);                                           // latches
    }
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.1, 10), amberLightMat, 0.9, DECK_TOP + 0.95, 1.3);    // beacon

    // weather mast
    add(new THREE.CylinderGeometry(0.022, 0.022, 1.1, 6), trimMat, -0.85, 3.22, 1.35);
    add(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 8), blackMat, -0.85, 3.8, 1.35);
    box(0.3, 0.02, 0.03, chromeMat, -0.85, 3.87, 1.35);
    box(0.03, 0.02, 0.3, chromeMat, -0.85, 3.87, 1.35);
    box(0.02, 0.12, 0.2, blackMat, -0.85, 3.8, 1.5);

    // whip antennas
    for (const [x, z] of [[-0.95, -1.05], [1.0, 0.55]]) {
        add(new THREE.CylinderGeometry(0.07, 0.09, 0.12, 8), blackMat, x, 3.49, z);
        add(new THREE.CylinderGeometry(0.012, 0.014, 2.3, 5), trimMat, x, 4.7, z);
    }

    // ================= radar pedestal + dish =================
    add(new THREE.CylinderGeometry(0.66, 0.72, 0.1, 20), darkMetalMat, 0, DECK_TOP + 0.05, RADAR_Z);
    for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        add(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 6), chromeMat,
            Math.cos(a) * 0.56, DECK_TOP + 0.13, RADAR_Z + Math.sin(a) * 0.56);
    }

    const radarGroup = new THREE.Group();          // spins around Y (see animate())
    radarGroup.name = "radarDishGroup";
    radarGroup.position.set(0, DECK_TOP + 0.1, RADAR_Z);
    chassisGroup.add(radarGroup);
    const spin = chaserBatcher(radarGroup);

    const TRUNNION_Y = 1.8;
    const DISH_R = 1.4;
    const DISH_DEPTH = 0.5;
    const DISH_TILT = 0.87;   // radians up from vertical, faces the cab

    add(new THREE.CylinderGeometry(0.5, 0.5, 0.16, 18), darkMetalMat, 0, 0.08, 0, null, spin);
    add(new THREE.CylinderGeometry(0.4, 0.46, 0.5, 18), dishBlue, 0, 0.41, 0, null, spin);
    add(new THREE.CylinderGeometry(0.17, 0.22, 0.7, 12), dishBlue, 0, 0.9, 0, null, spin);
    rbox(1.7, 0.18, 0.5, 0.05, blackMat, 0, 1.3, 0, null, spin);
    for (const s of [-1, 1]) rbox(0.16, 0.9, 0.36, 0.05, dishBlue, s * 0.78, 1.6, 0, null, spin);
    add(new THREE.CylinderGeometry(0.07, 0.07, 1.9, 8), chromeMat, 0, TRUNNION_Y, 0, { z: Math.PI / 2 }, spin);

    const dishAssembly = new THREE.Group();
    dishAssembly.position.set(0, TRUNNION_Y, 0);
    dishAssembly.rotation.x = -DISH_TILT;
    radarGroup.add(dishAssembly);
    const dishBake = chaserBatcher(dishAssembly);

    const shellPoints = [];
    for (let i = 0; i <= 12; i++) {
        const r = (DISH_R * i) / 12;
        shellPoints.push(new THREE.Vector2(r, DISH_DEPTH * (r / DISH_R) ** 2));
    }
    add(new THREE.LatheGeometry(shellPoints, 36), dishBlue, 0, 0, 0, null, dishBake);
    add(new THREE.TorusGeometry(DISH_R, 0.035, 6, 40), dishBlue, 0, DISH_DEPTH, 0, { x: Math.PI / 2 }, dishBake);
    add(new THREE.CylinderGeometry(0.12, 0.12, 1.4, 10), darkMetalMat, 0, -0.14, 0, { z: Math.PI / 2 }, dishBake);   // hub axle (kept under the shell)
    add(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 14), darkMetalMat, 0, 0.03, 0, null, dishBake);                  // centre hub cap

    // back-side ribs
    const ribSlope = Math.atan(DISH_DEPTH / DISH_R);
    const ribLen = (DISH_R - 0.22) / Math.cos(ribSlope);
    const ribMid = (0.2 + DISH_R - 0.02) / 2;
    for (let k = 0; k < 8; k++) {
        const m = new THREE.Matrix4().makeRotationY((k / 8) * Math.PI * 2)
            .multiply(chaserMatrix(0, (DISH_DEPTH / DISH_R) * ribMid - 0.16, ribMid, { x: -ribSlope }));
        dishBake.add(new THREE.BoxGeometry(0.05, 0.07, ribLen), dishBlue, m);
    }

    // feed horn on struts
    const focus = (DISH_R * DISH_R) / (4 * DISH_DEPTH);
    for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
        chaserStrut(dishBake,
            new THREE.Vector3(Math.cos(a) * DISH_R, DISH_DEPTH, Math.sin(a) * DISH_R),
            new THREE.Vector3(0, focus, 0), 0.022, darkMetalMat);
    }
    add(new THREE.ConeGeometry(0.12, 0.3, 10), blackMat, 0, focus + 0.03, 0, { x: Math.PI }, dishBake);
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.26, 10), blackMat, 0, focus + 0.27, 0, null, dishBake);

    body.flush();
    spin.flush();
    dishBake.flush();
    return radarGroup;
}
function createChaserStabilizers(group) {
    const stabilizerGroup = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: 0x101316, metalness: 0.6, roughness: 0.4 });
    const padMat = new THREE.MeshStandardMaterial({ color: 0x2b3034, metalness: 0.6, roughness: 0.45 });
    const beaconMat = new THREE.MeshStandardMaterial({ color: 0xffb52e, emissive: 0xff6a00, emissiveIntensity: 1.5 });

    const fixed = chaserBatcher(stabilizerGroup);   // sleeves + brackets (never move)

    // [x, z, isRearPair]
    const legPositions = [[-1.55, -3.5, false], [1.55, -3.5, false], [-1.8, 1.05, true], [1.8, 1.05, true]];

    for (const [x, z, rear] of legPositions) {
        // fixed sleeve the post slides through
        fixed.add(chaserRoundedBox(0.4, 0.6, 0.4, 0.05), postMat, chaserMatrix(x, rear ? 1.72 : 1.1, z));

        if (rear) {   // bracket tying the sleeve to the flatbed
            fixed.add(new THREE.BoxGeometry(0.34, 0.22, 0.36), postMat, chaserMatrix(Math.sign(x) * 1.68, 1.72, z));
        }

        const leg = new THREE.Group();
        leg.position.set(x, 2.0, z);
        leg.userData.isChaserStabilizerLeg = true;

        const moving = chaserBatcher(leg);
        moving.add(chaserRoundedBox(0.3, 2.0, 0.3, 0.03), postMat, chaserMatrix(0, -0.35, 0));
        moving.add(chaserRoundedBox(0.7, 0.08, 0.7, 0.03), padMat, chaserMatrix(0, -1.39, 0));
        if (rear) moving.add(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 10), beaconMat, chaserMatrix(0, 0.71, 0));
        moving.flush();

        chaserStripedBar(leg, 0.12, 1.5, 0.02, 0, -0.3, 0.155, [4], 3, true, postMat);
        chaserStripedBar(leg, 0.12, 1.5, 0.02, 0, -0.3, -0.155, [5], 3, true, postMat);
        chaserStripedBar(leg, 0.02, 1.5, 0.12, Math.sign(x) * 0.155, -0.3, 0, [x > 0 ? 0 : 1], 3, true, postMat);

        stabilizerGroup.add(leg);
    }

    fixed.flush();
    group.add(stabilizerGroup);
    stabilizerGroup.visible = true;
    return stabilizerGroup;
}

const TIV_DEPLOY_TIME = 5;
const TIV_ARMOR_COVER_THRESHOLD = 0.55;
let tivDeploymentState = 'retracted';
let tivDeploymentProgress = 0;
let tivDeploymentButton = null;
let tivDeploymentArmor = null;
const tivWheels = [];

buildTwistexStyleCar(vehicleStyleGroups[0]);
buildHeavyDutyChaser(vehicleStyleGroups[1]);
buildMIV(vehicleStyleGroups[2]);
const tivBody = buildTIV(vehicleStyleGroups[3]);
tivDeploymentArmor = createTIVDeploymentArmor(vehicleStyleGroups[3]);
vehicleStyleGroups[0].position.y=0;
vehicleStyleGroups[1].position.y=0;
vehicleStyleGroups[2].position.y=0;
vehicleStyleGroups[3].position.y=0;
chaserStabilizers = createChaserStabilizers(vehicleStyleGroups[1]);

function createChaserDeploymentButton() {
  const button = document.createElement('button');
  button.id = 'chaserDeployButton';
  button.textContent = '📡 DEPLOY';
  button.style.position = 'fixed';
  button.style.right = '25px';
  button.style.top = '140px';
  button.style.zIndex = '9999';
  button.style.padding = '14px 22px';
  button.style.border = '2px solid rgba(255,255,255,0.35)';
  button.style.borderRadius = '10px';
  button.style.background = 'linear-gradient(135deg, #2a4d7a, #17314f)';
  button.style.color = '#ffffff';
  button.style.fontSize = '16px';
  button.style.fontWeight = '800';
  button.style.cursor = 'pointer';
  button.style.boxShadow = '0 5px 18px rgba(0,0,0,0.45)';
  button.style.display = 'none';
  button.addEventListener('click', toggleChaserDeployment);
  document.body.appendChild(button);
  return button;
}
const chaserDeploymentButton = createChaserDeploymentButton();
function createTIVDeploymentButton() {
  const button = document.createElement('button');
  button.id = 'tivDeploymentButton';
  button.textContent = '🛡️ DEPLOY TIV';
  button.style.position = 'fixed';
  button.style.right = '25px';
  button.style.top = '140px';
  button.style.zIndex = '9999';
  button.style.padding = '14px 22px';
  button.style.border = '2px solid rgba(255,255,255,0.35)';
  button.style.borderRadius = '10px';
  button.style.background ='linear-gradient(135deg, #252a2e, #111417)';
  button.style.color = '#ffffff';
  button.style.fontSize = '16px';
  button.style.fontWeight = '800';
  button.style.cursor = 'pointer';
  button.style.boxShadow ='0 5px 18px rgba(0,0,0,0.45)';
  button.style.display = 'none';
  button.addEventListener('click', toggleTIVDeployment);
  document.body.appendChild(button);
  return button;
}
tivDeploymentButton =createTIVDeploymentButton();
function toggleTIVDeployment() {
  if (currentTierIndex !== 3) return;
  if (tivDeploymentState === 'deploying' || tivDeploymentState === 'retracting') {return;}
  if (tivDeploymentState === 'retracted') {
  vehicle.velocity = 0;
  vehicle.externalVelocity.set(0, 0, 0);
  stopDrivingAudio();
  tivDeploymentState = 'deploying';
  }else if (tivDeploymentState === 'deployed') {
  vehicle.velocity = 0;
  vehicle.externalVelocity.set(0, 0, 0);

  stopDrivingAudio();

  tivDeploymentState = 'retracting';
}
}
let tivArmorPosedProgress=-1;
function updateTIVDeployment(dt){
    if(currentTierIndex!==3){
        tivDeploymentState='retracted';
        tivDeploymentProgress=0;
        return;
    }

    if(tivDeploymentState==='deploying'){
        tivDeploymentProgress=THREE.MathUtils.clamp(
            tivDeploymentProgress+dt/TIV_DEPLOY_TIME,
            0,
            1
        );
    }else if(tivDeploymentState==='retracting'){
        tivDeploymentProgress=THREE.MathUtils.clamp(
            tivDeploymentProgress-dt/TIV_DEPLOY_TIME,
            0,
            1
        );
    }

    tivDeploymentArmor.visible=true;

    if(tivDeploymentProgress!==tivArmorPosedProgress){
        deployTIVArmor(tivDeploymentArmor,tivDeploymentProgress);
        tivArmorPosedProgress=tivDeploymentProgress;
    }

    if(tivDeploymentState==='deploying'&&tivDeploymentProgress>=1){
        tivDeploymentState='deployed';
        tivDeploymentProgress=1;
        vehicle.velocity=0;
        vehicle.externalVelocity.set(0,0,0);
    }

    if(tivDeploymentState==='retracting'&&tivDeploymentProgress<=0){
        tivDeploymentState='retracted';
        tivDeploymentProgress=0;
        vehicle.velocity=0;
        vehicle.externalVelocity.set(0,0,0);
    }

    updateTIVDeploymentButton();
}
function updateTIVDeploymentButton() {
  if (!tivDeploymentButton) return;
  if (currentTierIndex !== 3) {
    tivDeploymentButton.style.display = 'none';
    return;
  }
  tivDeploymentButton.style.display = 'block';

  if (tivDeploymentState === 'retracted') {
    tivDeploymentButton.disabled = false;
    tivDeploymentButton.textContent ='🛡️ DEPLOY TIV';

  } else if (tivDeploymentState === 'deploying') {
    tivDeploymentButton.disabled = true;
    const elapsed =
      tivDeploymentProgress * TIV_DEPLOY_TIME;
    const remaining =Math.ceil(TIV_DEPLOY_TIME - elapsed);
    tivDeploymentButton.textContent = `DEPLOYING... (${remaining}s)`;

  } else if (tivDeploymentState === 'deployed') {
    tivDeploymentButton.disabled = false;
    tivDeploymentButton.textContent = '🔓 RETRACT TIV';

  } else if (tivDeploymentState === 'retracting') {
    tivDeploymentButton.disabled = true;
    const remaining = Math.ceil(
      tivDeploymentProgress * TIV_DEPLOY_TIME
    );
    tivDeploymentButton.textContent = `RETRACTING... (${remaining}s)`;
  }
}
function toggleChaserDeployment(){
    if(currentTierIndex!==1)return;
    if(chaserDeploymentState==='deploying'||chaserDeploymentState==='retracting')return;
    if(chaserDeploymentState==='retracted'){
        vehicle.velocity=0;
        vehicle.externalVelocity.set(0,0,0);
        stopDrivingAudio();
        chaserDeploymentState='deploying';
    }else if(chaserDeploymentState==='deployed'){
        vehicle.velocity=0;
        vehicle.externalVelocity.set(0,0,0);
        stopDrivingAudio();
        chaserDeploymentState='retracting';
    }
}

function updateChaserDeployment(dt){
    if(!chaserStabilizers)return;

    const startY=2.0;
    const endY=1.3;

    const setLegsY=y=>{
        chaserStabilizers.children.forEach(child=>{
            if(child.userData.isChaserStabilizerLeg)child.position.y=y;
        });
    };

    if(currentTierIndex!==1){
        chaserStabilizers.visible=true;
        chaserDeploymentState='retracted';
        chaserDeploymentProgress=0;
        setLegsY(startY);
        return;
    }

    if(chaserDeploymentState==='deploying'){
        chaserDeploymentProgress=THREE.MathUtils.clamp(chaserDeploymentProgress+dt/CHASER_DEPLOY_TIME,0,1);
        const smooth=THREE.MathUtils.smoothstep(chaserDeploymentProgress,0,1);
        chaserStabilizers.visible=true;
        setLegsY(THREE.MathUtils.lerp(startY,endY,smooth));
        updateChaserDeploymentButton();

        if(chaserDeploymentProgress>=1){
            chaserDeploymentState='deployed';
            setLegsY(endY);
            vehicle.velocity=0;
            vehicle.externalVelocity.set(0,0,0);
        }
        return;
    }

    if(chaserDeploymentState==='retracting'){
        chaserDeploymentProgress=THREE.MathUtils.clamp(chaserDeploymentProgress-dt/CHASER_DEPLOY_TIME,0,1);
        const smooth=THREE.MathUtils.smoothstep(chaserDeploymentProgress,0,1);
        chaserStabilizers.visible=true;
        setLegsY(THREE.MathUtils.lerp(startY,endY,smooth));
        updateChaserDeploymentButton();

        if(chaserDeploymentProgress<=0){
            chaserDeploymentState='retracted';
            chaserDeploymentProgress=0;
            setLegsY(startY);
            updateChaserDeploymentButton();
        }
        return;
    }

    if(chaserDeploymentState==='deployed'){
        chaserStabilizers.visible=true;
        setLegsY(endY);
        vehicle.velocity=0;
        vehicle.externalVelocity.set(0,0,0);
        updateChaserDeploymentButton();
        return;
    }

    if(chaserDeploymentState==='retracted'){
        chaserStabilizers.visible=true;
        setLegsY(startY);
        updateChaserDeploymentButton();
    }
}

function updateChaserDeploymentButton(){
    if(!chaserDeploymentButton)return;
    if(currentTierIndex!==1){
        chaserDeploymentButton.style.display='none';
        return;
    }

    chaserDeploymentButton.style.display='block';

    if(chaserDeploymentState==='retracted'){
        chaserDeploymentButton.disabled=false;
        chaserDeploymentButton.textContent='📡 DEPLOY';
    }else if(chaserDeploymentState==='deploying'){
        chaserDeploymentButton.disabled=true;
        const remaining=Math.ceil(CHASER_DEPLOY_TIME-chaserDeploymentProgress*CHASER_DEPLOY_TIME);
        chaserDeploymentButton.textContent=`DEPLOYING... (${remaining}s)`;
    }else if(chaserDeploymentState==='deployed'){
        chaserDeploymentButton.disabled=false;
        chaserDeploymentButton.textContent='🔓 UNDEPLOY';
    }else if(chaserDeploymentState==='retracting'){
        chaserDeploymentButton.disabled=true;
        const remaining=Math.ceil(chaserDeploymentProgress*CHASER_DEPLOY_TIME);
        chaserDeploymentButton.textContent=`RETRACTING... (${remaining}s)`;
    }
}
function stopDrivingAudio() {
  if (drivingSound) {
    drivingSound.pause();
    drivingSound.currentTime = 0;
  }
}
vehicleGroup.position.set(0, 0, 20);
vehicleGroup.rotation.y = Math.PI;
const vehicleSpawnPoint = vehicleGroup.position.clone();
const vehicle = {
  position: vehicleGroup.position,
  heading: 0,
  velocity: 0,
  externalVelocity: new THREE.Vector3(),
  maxHealth: 100,
  health: 100,
  lastCoreLaunchTornado: null
};

// ---------- Vehicle Exhaust Smoke ----------

const vehicleSmokeParticles = [];
let vehicleSmokeEmitTimer = 0;
const SMOKE_SETTINGS = [
  // Stromer - sedan
  {
    rate: 0.08,
    size: 0.55,
    life: 0.15,
    spread: 0.28,
    rise: 1.2,
    rearOffset: 2.55,
    yOffset: 0.55
  },

  // Chaser Rig - truck
  {
    rate: 0.04,
    size: 0.6,
    life: 0.3,
    spread: 0.4,
    rise: 1.5,
    rearOffset: 3.35,
    yOffset: 0.65
  },

  // AIV
  {
    rate: 0.05,
    size: 0.5,
    life: 0.2,
    spread: 0.35,
    rise: 1.35,
    rearOffset: 3.35,
    yOffset: 0.65
  },
    // TIV - heavy armored truck
  {
    rate: 0.055,
    size: 0.9,
    life: 0.2,
    spread: 0.45,
    rise: 1.4,
    rearOffset: 3.5,
    yOffset: 0.7
  }
];
function createSmokeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;

  const ctx = canvas.getContext('2d');

  const gradient = ctx.createRadialGradient(
    32, 32, 2,
    32, 32, 30
  );

  gradient.addColorStop(0, 'rgba(90,90,90,0.55)');
  gradient.addColorStop(0.35, 'rgba(80,80,80,0.35)');
  gradient.addColorStop(0.7, 'rgba(70,70,70,0.12)');
  gradient.addColorStop(1, 'rgba(60,60,60,0)');

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;

  return texture;
}
const vehicleSmokeTexture = createSmokeTexture();
function createVehicleSmokeParticle(position, velocity, size, life) {
  const material = new THREE.SpriteMaterial({
    map: vehicleSmokeTexture,
    transparent: true,
    opacity: 0.38,
    depthWrite: false
  });

  const smoke = new THREE.Sprite(material);

  smoke.position.copy(position);
  smoke.scale.set(size, size, size);

  scene.add(smoke);

  vehicleSmokeParticles.push({
    mesh: smoke,
    velocity: velocity.clone(),
    life,
    maxLife: life,
    baseSize: size,
    rotationSpeed: THREE.MathUtils.randFloat(-0.8, 0.8)
  });
}
function emitVehicleSmoke() {
  const settings = SMOKE_SETTINGS[currentTierIndex];

  if (!settings) return;
  const exhaustSide = currentTierIndex % 2 === 0 ? -1 : 1;
  const rearPosition = new THREE.Vector3(
    exhaustSide * 0.65,
    settings.yOffset,
    settings.rearOffset
  );
  vehicleGroup.localToWorld(rearPosition);
  const forwardDirection = new THREE.Vector3(
    Math.sin(vehicle.heading),
    0,
    Math.cos(vehicle.heading)
  );

  // Exhaust smoke moves backwards relative to vehicle movement.
  const backwardDirection = forwardDirection.clone().multiplyScalar(-1);
  const speedFactor = THREE.MathUtils.clamp(
    Math.abs(vehicle.velocity) / 20,
    0.35,
    1.8
  );
  const velocity = backwardDirection.multiplyScalar(THREE.MathUtils.randFloat(0.4, 1.2) * speedFactor);
  velocity.x += THREE.MathUtils.randFloatSpread(settings.spread);
  velocity.z += THREE.MathUtils.randFloatSpread(settings.spread);
  velocity.y = THREE.MathUtils.randFloat(
    settings.rise * 0.6,
    settings.rise
  );
  const size = THREE.MathUtils.randFloat(
    settings.size * 0.7,
    settings.size * 1.2
  );
  const life = THREE.MathUtils.randFloat(
    settings.life * 0.75,
    settings.life * 1.25
  );
  createVehicleSmokeParticle(rearPosition,velocity,size,life);
}

function updateVehicleSmoke(dt) {
  const speed = Math.abs(vehicle.velocity);
  if (speed > 0.5) {
    const settings = SMOKE_SETTINGS[currentTierIndex];
    vehicleSmokeEmitTimer += dt;
    const emissionInterval =settings.rate / THREE.MathUtils.clamp(speed / 12, 0.4, 2);
    if (vehicleSmokeEmitTimer >= emissionInterval) {
      vehicleSmokeEmitTimer = 0;
      const amount = currentTierIndex === 1 ? 2 : 1;
      for (let i = 0; i < amount; i++) {emitVehicleSmoke();}
    }
  } else {
    vehicleSmokeEmitTimer = 0;
  }

  for (let i = vehicleSmokeParticles.length - 1; i >= 0; i--) {
    const particle = vehicleSmokeParticles[i];
    particle.life -= dt;
    particle.mesh.position.addScaledVector(particle.velocity,dt);
    particle.velocity.y += 0.35 * dt;
    particle.velocity.x *= Math.pow(0.72, dt);
    particle.velocity.z *= Math.pow(0.72, dt);
    const lifeRatio =THREE.MathUtils.clamp(particle.life / particle.maxLife,0,1);
    const expansion =1 + (1 - lifeRatio) * 1.8;
    particle.mesh.scale.set(
      particle.baseSize * expansion,
      particle.baseSize * expansion,
      particle.baseSize * expansion
    );

    // Fade in/out.
    particle.mesh.material.opacity =
      0.38 * lifeRatio;

    if (particle.life <= 0) {
      scene.remove(particle.mesh);

      particle.mesh.material.dispose();

      vehicleSmokeParticles.splice(i, 1);
    }
  }
}

function applyVehicleTier(index) {
  currentTierIndex = index;
  const tier = VEHICLE_TIERS[index];
  bodyMat.color.setHex(tier.color);
  vehicleStyleGroups.forEach((group, i) => {group.visible = i === index;});
  if (index === 0) {
    leftHeadlight.position.set(-0.68, 0.78, -2.42);
    rightHeadlight.position.set(0.68, 0.78, -2.42);
    leftTailLight.position.set(-0.82, 0.8, 2.4);
    rightTailLight.position.set(0.82, 0.8, 2.4);
  }

  if (index === 1) {
    leftHeadlight.position.set(-0.86, 0.92, -3.0);
    rightHeadlight.position.set(0.86, 0.92, -3.0);
    leftTailLight.position.set(-0.92, 0.98, 2.9);
    rightTailLight.position.set(0.92, 0.98, 2.9);
  }

  if (index === 2) {
    leftHeadlight.position.set(-0.85, 0.85, -3.3);
    rightHeadlight.position.set(0.85, 0.85, -3.3);
    leftTailLight.position.set(-1.2, 0.85, 3.28);
    rightTailLight.position.set(1.2, 0.85, 3.28);
  }
  if (index === 3) {
  leftHeadlight.position.set(-0.58, 0.95, -3.44);
  rightHeadlight.position.set(0.58, 0.95, -3.44);
  leftTailLight.position.set(-1.05, 1.15, 3.35);
  rightTailLight.position.set(1.05, 1.15, 3.35);
}
  document.getElementById('vehicleName').textContent = tier.name;
  const topVehicleBadgeEl = document.getElementById('topVehicleBadge');
  if (topVehicleBadgeEl) topVehicleBadgeEl.textContent = tier.name;
  updateTIVDeploymentButton();
  updateChaserDeploymentButton();
  if (index !== 1) {
    chaserDeploymentState = 'retracted';
    chaserDeploymentProgress = 0;
    chaserPassiveTimer = 0;
    if (chaserStabilizers) chaserStabilizers.visible = false;
  }
  if (index !== 3) {

  tivDeploymentState = 'retracted';
  tivDeploymentProgress = 0;

  if (tivDeploymentArmor) {
    tivDeploymentArmor.visible = false;
  }
}
}
scene.add(vehicleGroup);

applyVehicleTier(0);

// ---------- Tornado ----------
// ---------- Tornado ----------
const TORNADO_DANGER_RADIUS = 40;
const TORNADO_PROBE_RADIUS = 28;
const DANGER_RADIUS_BY_TIER = [1.1, 1, 0.9, 0.85];
const TORNADO_CHECK_INTERVAL = 30;
const TORNADO_EXTRA_SPAWN_CHANCE_1 = 0.40;
const TORNADO_EXTRA_SPAWN_CHANCE_2 = 0.1;
const TORNADO_MAX_PRIMARY = 3;
const TORNADO_DIRECTION_INTERVAL = 20;
const TORNADO_DIRECTION_CHANCE = 0.5;
const MAX_DIRECTION_CHANGE = THREE.MathUtils.degToRad(30);
const TORNADO_SPEED_INTERVAL = 30;
const TORNADO_DAMAGE_INTERVAL = 2;
const TORNADO_TRAIL_SAMPLE_INTERVAL = 1.2;
const TORNADO_TRAIL_MAX_AGE = 40;
const TORNADO_TRAIL_MAX_POINTS = 40;
const TORNADO_BOUNDARY = groundSize / 2;
const TORNADO_PERIMETER_MARGIN = 45;
const TORNADO_OUTER_ZONE_WIDTH = 10;
const VORTEX_TANGENTIAL_SCALE = 2.8;
const VORTEX_RADIAL_SUCTION_SCALE = 2.0;
const VORTEX_OUTER_SUCTION_SCALE = 1.2;
const VORTEX_SUCTION_BY_CLASS = { EF3: 1.5, EF4: 2, EF5: 3 };
const VORTEX_DRAG_SCALE = 1.5;
const VORTEX_EJECTION_SCALE = 1.5;
const VORTEX_LIFT_SCALE = 40;
const VORTEX_LIFT_BY_CLASS_AND_TIER = {
  EF3: [18, 3, 0, 0],
  EF4: [45, 12, 2, 0],
  EF5: [90, 35, 8, 1],
};
const VEHICLE_GRAVITY = 18.8;
const CORE_LAUNCH_UPWARD_SPEED = 14;
const CORE_LAUNCH_SPEED_BY_CLASS = {EF3:5, EF4: 18, EF5: 28 };
const CORE_LAUNCH_DELAY = 1.25;
const PROBE_ZONE_DRAG_SCALE = 5.5;
const RED_ZONE_PULL_SPEED_BY_CLASS = {
  EF3: [35, 12, 2, 0],
  EF4: [70, 28, 6, 1],
  EF5: [140, 65, 15, 3],
};
const RED_ZONE_DECELERATION_BY_TIER=[5,5,4,3];
const RED_ZONE_PULL_RESPONSE = 3;
const RED_ZONE_TANGENTIAL_SPEED_BY_CLASS = {
  EF1: [0, 0, 0, 0],
  EF2: [4, 0, 0, 0],
  EF3: [25, 8, 1, 0],
  EF4: [55, 22, 4, 0],
  EF5: [100, 50, 10, 2],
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
  repelByTier: [0.5, 0.25, 0, 0],
  damageByTier: [0, 0, 0, 0],
  nearbyDamageByTier: [0, 0, 0, 0],
  coreDecelerationByTier: [0, 0, 0, 0],
};

const TORNADO_CLASSES = [
  { name: 'EF1', chance: 20, size: 0.5, reward: 100, repel: 1, repelByTier: [1, 0.5, 0, 0], damageByTier: [4, 2, 0, 0], nearbyDamageByTier: [1, 1, 0, 0], coreDecelerationByTier: [1, 1, 0, 0] },
  { name: 'EF2', chance: 30, size: 1.0, reward: 400, repel: 2, repelByTier: [8, 4, 0, 0], damageByTier: [7, 5, 0, 0], nearbyDamageByTier: [2, 2, 0, 0], coreDecelerationByTier: [2, 2, 0, 0] },
  { name: 'EF3', chance: 25, size: 1.75, reward: 800, repel: 10, repelByTier: [25, 15, 3, 0], damageByTier: [15, 10, 1, 0], nearbyDamageByTier: [5, 3, 0, 0], coreDecelerationByTier: [6, 4, 2, 0], coreRepel: 150 },
  { name: 'EF4', chance: 15, size: 3, reward: 2000, repel: 50, repelByTier: [75, 45, 7, 0], damageByTier: [25, 20, 7, 0], nearbyDamageByTier: [10, 6, 2, 0], coreDecelerationByTier: [10, 7, 3, 0], coreRepel: 250 },
  { name: 'EF5', chance: 10, size: 5, reward: 4000, repel: 100, repelByTier: [100, 65, 15, 0], damageByTier: [40, 30, 12, 3], nearbyDamageByTier: [20, 12, 5, 0], coreDecelerationByTier: [15, 10, 5, 2], coreRepel: 500 },
];
const TIV_UNDEPLOYED_REPEL = { EF1: 0, EF2: 0, EF3: 0, EF4: 3, EF5: 7 };
const TIV_UNDEPLOYED_DANGER_DAMAGE = { EF1: 0, EF2: 0, EF3: 0, EF4: 2, EF5: 6 };
const TIV_UNDEPLOYED_NEARBY_DAMAGE = { EF1: 0, EF2: 0, EF3: 0, EF4: 1, EF5: 3 };

function chooseTornadoClass() {
  const roll = Math.random() * 100;
  let chanceTotal = 0;
  for (const tornadoClass of TORNADO_CLASSES) {
    chanceTotal += tornadoClass.chance;
    if (roll < chanceTotal) return tornadoClass;
  }
  return TORNADO_CLASSES[0];
}
function disposeObject3D(root) {
  root.traverse((object) => {
    if (object.geometry) {
      object.geometry.dispose();
    }
    if (object.material) {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => {
        if (material.map) material.map.dispose();
        material.dispose();
      });
    }
  });
}
function getTornadoSpawnAndDirection() {
  const perimeter = TORNADO_BOUNDARY - TORNADO_PERIMETER_MARGIN;
  const sides = ['north', 'south', 'east', 'west'];
  const spawnSide = sides[Math.floor(Math.random() * sides.length)];
  const targetSides = sides.filter(side => side !== spawnSide);
  const targetSide = targetSides[Math.floor(Math.random() * targetSides.length)];
  const spawnAlong = THREE.MathUtils.randFloat(-perimeter, perimeter);
  const targetAlong = THREE.MathUtils.randFloat(-perimeter, perimeter);
  let spawn;
  let target;
  switch (spawnSide) {
    case 'north': spawn = new THREE.Vector2(spawnAlong, -perimeter); break;
    case 'south': spawn = new THREE.Vector2(spawnAlong, perimeter); break;
    case 'east': spawn = new THREE.Vector2(perimeter, spawnAlong); break;
    case 'west': spawn = new THREE.Vector2(-perimeter, spawnAlong); break;
  }
  switch (targetSide) {
    case 'north': target = new THREE.Vector2(targetAlong, -perimeter); break;
    case 'south': target = new THREE.Vector2(targetAlong, perimeter); break;
    case 'east': target = new THREE.Vector2(perimeter, targetAlong); break;
    case 'west': target = new THREE.Vector2(-perimeter, targetAlong); break;
  }
  const direction = target.clone().sub(spawn).normalize();
  return { spawn, target, direction, spawnSide, targetSide };
}

function twHash(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}
function twValueNoise3D(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const w = zf * zf * (3 - 2 * zf);
  const c000 = twHash(xi, yi, zi), c100 = twHash(xi + 1, yi, zi);
  const c010 = twHash(xi, yi + 1, zi), c110 = twHash(xi + 1, yi + 1, zi);
  const c001 = twHash(xi, yi, zi + 1), c101 = twHash(xi + 1, yi, zi + 1);
  const c011 = twHash(xi, yi + 1, zi + 1), c111 = twHash(xi + 1, yi + 1, zi + 1);
  const x00 = THREE.MathUtils.lerp(c000, c100, u), x10 = THREE.MathUtils.lerp(c010, c110, u);
  const x01 = THREE.MathUtils.lerp(c001, c101, u), x11 = THREE.MathUtils.lerp(c011, c111, u);
  const y0 = THREE.MathUtils.lerp(x00, x10, v), y1 = THREE.MathUtils.lerp(x01, x11, v);
  return THREE.MathUtils.lerp(y0, y1, w) * 2 - 1;
}
function twFbm3D(x, y, z, octaves = 4) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += twValueNoise3D(x * freq, y * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return sum / norm;
}

const TORNADO_NOISE_GLSL = `
float twHash3(vec3 p){
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float twValueNoise(vec3 p){
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = twHash3(i + vec3(0,0,0));
  float b = twHash3(i + vec3(1,0,0));
  float c = twHash3(i + vec3(0,1,0));
  float d = twHash3(i + vec3(1,1,0));
  float e = twHash3(i + vec3(0,0,1));
  float f1 = twHash3(i + vec3(1,0,1));
  float g = twHash3(i + vec3(0,1,1));
  float h = twHash3(i + vec3(1,1,1));
  float x1 = mix(a,b,u.x);
  float x2 = mix(c,d,u.x);
  float x3 = mix(e,f1,u.x);
  float x4 = mix(g,h,u.x);
  float y1 = mix(x1,x2,u.y);
  float y2 = mix(x3,x4,u.y);
  return mix(y1,y2,u.z) * 2.0 - 1.0;
}
float twFbm(vec3 p, int octaves){
  float amp = 0.5;
  float freq = 1.0;
  float sum = 0.0;
  float norm = 0.0;
  for(int i = 0; i < 6; i++){
    if(i >= octaves) break;
    sum += twValueNoise(p * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return sum / max(norm, 0.0001);
}
vec3 twCurl(vec3 p){
  float e = 0.15;
  float n1 = twFbm(p + vec3(0.0,e,0.0), 3);
  float n2 = twFbm(p - vec3(0.0,e,0.0), 3);
  float n3 = twFbm(p + vec3(0.0,0.0,e), 3);
  float n4 = twFbm(p - vec3(0.0,0.0,e), 3);
  float n5 = twFbm(p + vec3(e,0.0,0.0), 3);
  float n6 = twFbm(p - vec3(e,0.0,0.0), 3);
  float dx = (n1 - n2) / (2.0 * e);
  float dy = (n3 - n4) / (2.0 * e);
  float dz = (n5 - n6) / (2.0 * e);
  return vec3(dy - dz, dz - dx, dx - dy);
}
`;

function buildFunnelMaterial(opts) {
  const uniforms = {
    uTime: { value: 0 },
    uColorTop: { value: new THREE.Color(opts.colorTop) },
    uColorBottom: { value: new THREE.Color(opts.colorBottom) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.85, 0.3) },
    uSunColor: { value: new THREE.Color(0xfff1d8) },
    uTurbulence: { value: opts.turbulence },
    uTwist: { value: opts.twist },
    uSeed: { value: opts.seed },
    uBottomFrac: { value: 0 },
    uOpacity: { value: opts.opacity },
    uDensity: { value: 1 },
    uSpinDir: { value: 1 }
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader: `
      uniform float uTime;
      uniform float uTurbulence;
      uniform float uTwist;
      uniform float uSeed;
      uniform float uSpinDir;
      varying float vHeight;
      varying float vNoise;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      ${TORNADO_NOISE_GLSL}
      void main(){
        vHeight = uv.y;
        float angle = atan(position.z, position.x);
        float radius = length(position.xz);
        float twistAngle = angle + uTwist * uSpinDir * (1.0 - vHeight) + uTime * 0.6 * uSpinDir;
        vec3 samplePos = vec3(cos(twistAngle) * 2.0, position.y * 0.12 + uTime * 0.35, sin(twistAngle) * 2.0) + uSeed;
        float largeN = twFbm(samplePos * 0.5, 3);
        float medN = twFbm(samplePos * 1.6 + vec3(4.1,0.0,1.7), 3);
        float smallN = twFbm(samplePos * 4.2 + vec3(9.3,2.2,0.0), 2);
        float turb = largeN * 0.55 + medN * 0.32 + smallN * 0.18;
        vNoise = turb * 0.5 + 0.5;
        float newRadius = max(radius * (1.0 + turb * uTurbulence), 0.05);
        vec3 displaced = vec3(cos(angle) * newRadius, position.y + largeN * 1.1, sin(angle) * newRadius);
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColorTop;
      uniform vec3 uColorBottom;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uBottomFrac;
      uniform float uOpacity;
      uniform float uDensity;
      varying float vHeight;
      varying float vNoise;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main(){
        float heightMask = smoothstep(uBottomFrac - 0.05, uBottomFrac + 0.08, vHeight);
        float edgeBreak = mix(1.0, vNoise, 0.6);
        float diffuse = max(dot(vNormalW, normalize(uSunDir)), 0.0) * 0.55 + 0.45;
        float fresnel = pow(1.0 - max(dot(vNormalW, vViewDir), 0.0), 2.0);
        vec3 base = mix(uColorBottom, uColorTop, vHeight);
        vec3 lit = base * diffuse * uSunColor + fresnel * 0.25;
        float alpha = uOpacity * uDensity * heightMask * edgeBreak * (0.5 + 0.5 * fresnel);
        if(alpha < 0.01) discard;
        gl_FragColor = vec4(lit, alpha);
      }
    `
  });
  return material;
}

function buildDustMaterial(seed) {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(0x8f7d63) },
    uSeed: { value: seed },
    uRadiusScale: { value: 0.2 },
    uOpacity: { value: 0.55 },
    uSpinDir: { value: 1 },
    uVortexCount: { value: 0 },
    uVortexData: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main(){
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uSeed;
      uniform float uOpacity;
      uniform float uSpinDir;
      uniform int uVortexCount;
      uniform vec3 uVortexData[3];
      varying vec2 vUv;
      varying vec3 vLocalPos;
      ${TORNADO_NOISE_GLSL}
      void main(){
        float radius = length(vLocalPos.xz);
        float angle = atan(vLocalPos.z, vLocalPos.x);
        float swirl = angle * 2.5 + radius * 0.3 - uTime * 1.4 * uSpinDir;
        vec3 samplePos = vec3(cos(swirl) * radius * 0.3, radius * 0.15, sin(swirl) * radius * 0.3) + uSeed;
        float n = twFbm(samplePos, 4);
        float bulge = 0.0;
        for(int i = 0; i < 3; i++){
          if(i >= uVortexCount) break;
          vec2 vp = uVortexData[i].xy;
          float d = distance(vLocalPos.xz, vp);
          bulge += smoothstep(uVortexData[i].z, 0.0, d) * 0.4;
        }
        float edgeFalloff = smoothstep(1.0, 0.55, vUv.y);
        float alpha = uOpacity * edgeFalloff * (0.45 + 0.55 * (n * 0.5 + 0.5)) + bulge;
        if(alpha < 0.015) discard;
        gl_FragColor = vec4(uColor * (0.8 + 0.4 * n), clamp(alpha, 0.0, 1.0));
      }
    `
  });
}

function buildWallCloudMaterial(seed) {
  const uniforms = {
    uTime: { value: 0 },
    uSeed: { value: seed },
    uColor: { value: new THREE.Color(0x3c4553) },
    uOpacity: { value: 0.7 }
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    vertexShader: `
      varying vec3 vLocal;
      void main(){
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vLocal;
      ${TORNADO_NOISE_GLSL}
      void main(){
        float radius = length(vLocal.xz);
        float n = twFbm(vec3(vLocal.x * 0.15, uTime * 0.2, vLocal.z * 0.15) + uSeed, 4);
        float edge = smoothstep(1.0, 0.4, radius / 12.0 + n * 0.25);
        float darken = 1.0 - smoothstep(0.0, 6.0, radius) * 0.3;
        float alpha = uOpacity * edge;
        if(alpha < 0.02) discard;
        gl_FragColor = vec4(uColor * darken, alpha);
      }
    `
  });
}

const TORNADO_DEBRIS_TYPES = [
  { geometry: new THREE.BoxGeometry(1, 0.6, 1), color: 0x4a4f55, massScale: 1.4, riseScale: 0.5 },
  { geometry: new THREE.BoxGeometry(1, 0.08, 0.35), color: 0x6b8f4d, massScale: 0.3, riseScale: 1.4 },
  { geometry: new THREE.IcosahedronGeometry(0.5, 0), color: 0x5c5346, massScale: 2.2, riseScale: 0.25 },
  { geometry: new THREE.CylinderGeometry(0.06, 0.06, 1.2, 5), color: 0x5a4632, massScale: 0.7, riseScale: 0.8 }
];

function createTornadoDebrisSystem(tornadoClass, group) {
  const totalCount = Math.max(12, Math.round(18 + tornadoClass.size * 10));
  const perType = Math.max(4, Math.round(totalCount / TORNADO_DEBRIS_TYPES.length));
  const meshes = [];
  const data = [];
  TORNADO_DEBRIS_TYPES.forEach((type) => {
    const material = new THREE.MeshStandardMaterial({ color: type.color, roughness: 1, metalness: 0 });
    const mesh = new THREE.InstancedMesh(type.geometry, material, perType);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    meshes.push(mesh);
    for (let i = 0; i < perType; i++) {
      data.push({
        mesh,
        index: i,
        angle: Math.random() * Math.PI * 2,
        radius: THREE.MathUtils.randFloat(4, 12) * tornadoClass.size,
        height: THREE.MathUtils.randFloat(0.3, 6),
        maxHeight: THREE.MathUtils.randFloat(14, 30) * Math.max(0.6, tornadoClass.size),
        phase: Math.random() * 10,
        spinRateX: THREE.MathUtils.randFloat(1, 4),
        spinRateY: THREE.MathUtils.randFloat(1, 4),
        spinRateZ: THREE.MathUtils.randFloat(1, 4),
        massScale: type.massScale * THREE.MathUtils.randFloat(0.7, 1.3),
        riseScale: type.riseScale * THREE.MathUtils.randFloat(0.7, 1.3),
        cycle: THREE.MathUtils.randFloat(6, 14)
      });
    }
  });
  return { meshes, data, totalActive: data.length };
}

function createTornadoSubVortices(tornadoClass, parentGroup) {
  const count = tornadoClass.size >= 1.75 ? 3 : tornadoClass.size >= 1.25 ? 2 : 0;
  const list = [];
  if (!parentGroup || count === 0) return list;

  // Shared geometry for all sub-funnels on this tornado — thinner/shorter than the main funnel
  // (main funnel: CylinderGeometry(15, 4.2, 82, ...)), same open-ended stretch from ground to top.
  const subFunnelGeometry = new THREE.CylinderGeometry(3.2, 0.9, 80, 28, 28, true);

  for (let i = 0; i < count; i++) {
    const seed = Math.random() * 500;
    const funnelMaterial = buildFunnelMaterial({
      colorTop: 0x8a9aab,
      colorBottom: 0xb8c3cc,
      turbulence: 0.55,
      twist: 4.2,
      seed,
      opacity: 0.65
    });

    const funnel = new THREE.Mesh(subFunnelGeometry, funnelMaterial);
    funnel.position.y = 40; // matches main funnel's vertical placement (height 80 -> centered at 40)
    funnel.castShadow = false;
    funnel.receiveShadow = false;
    parentGroup.add(funnel);

    const dustMaterial = new THREE.MeshBasicMaterial({
      color: 0x5d5a55,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const dust = new THREE.Mesh(
      new THREE.RingGeometry(0.3, THREE.MathUtils.randFloat(0.9, 1.6), 28),
      dustMaterial
    );
    dust.rotation.x = -Math.PI / 2;
    parentGroup.add(dust);

    list.push({
      angle: Math.random() * Math.PI * 2,
      radius: THREE.MathUtils.randFloat(6, 12) * Math.min(1.15, tornadoClass.size),
      orbitSpeed: THREE.MathUtils.randFloat(0.7, 1.35),
      spinSpeed: THREE.MathUtils.randFloat(3, 6),
      strength: THREE.MathUtils.randFloat(0.9, 1.35),
      phase: Math.random() * Math.PI * 2,
      spinDirectionSelf: Math.random() < 0.5 ? 1 : -1,
      funnel,
      dust
    });
  }
  return list;
}

function getTornadoWind(tornado, position, out) {
  const result = out || new THREE.Vector3();
  const dx = position.x - tornado.group.position.x;
  const dz = position.z - tornado.group.position.z;
  const dist = Math.max(Math.hypot(dx, dz), 0.001);
  const height = Math.max(0, position.y);
  const core = Math.max(tornado.coreRadius, 0.5);
  const strengthScalar = tornado.class.size * (tornado.lifecycleStrength ?? 1);
  const tangentialMag = dist < core
    ? (dist / core) * strengthScalar * 26
    : (core / dist) * strengthScalar * 26;
  const radialMag = dist < core
    ? strengthScalar * 3 * (dist / core)
    : -strengthScalar * 5 * (core / dist);
  const updraft = strengthScalar * 9 * Math.exp(-dist / (core * 2.2)) * Math.max(0, 1 - height / 55);
  const turb = twFbm3D(dx * 0.06, height * 0.06 + tornado.age * 0.5, dz * 0.06, 3) * strengthScalar * 1.6;
  const radialX = dx / dist, radialZ = dz / dist;
  const tangX = -radialZ * tornado.spinDirection, tangZ = radialX * tornado.spinDirection;
  result.set(
    radialX * radialMag + tangX * tangentialMag + turb * radialX,
    updraft,
    radialZ * radialMag + tangZ * tangentialMag + turb * radialZ
  );
  return result;
}

function createTornado(nearPosition=vehicle.position,forcedClass=null,parent=null){
  const tornadoClass=forcedClass||chooseTornadoClass();

  if(!parent&&audioUnlocked){
    const mobileAlert=new Audio('../audio/tornadoMobile.mp3');
    mobileAlert.volume=0.04;
    mobileAlert.play().catch(()=>{});
    const reportVoice=new Audio('../audio/tornadoReport.mp3');
    reportVoice.volume=0.4;
    setTimeout(()=>{reportVoice.play().catch(()=>{});},9000);
  }

  setRain(Math.random()<0.3);

  const group=new THREE.Group();
  const orbitAngle=Math.random()*Math.PI*2;
  const orbitRadius=parent?parent.dangerRadius*THREE.MathUtils.randFloat(0.55,0.85):0;
  const path = !parent ? getTornadoSpawnAndDirection() : null;
  if(parent){
    group.position.set(
      parent.group.position.x+Math.cos(orbitAngle)*orbitRadius,
      0,
      parent.group.position.z+Math.sin(orbitAngle)*orbitRadius
    );
  }else{
    group.position.set(path.spawn.x, 0, path.spawn.y);
  }

  group.scale.set(3*tornadoClass.size, tornadoClass.size, 3*tornadoClass.size);
  scene.add(group);

  const seed = Math.random() * 500;
  const spinDirection = Math.random() < 0.5 ? 1 : -1;

  const outerFunnelMaterial = buildFunnelMaterial({
    colorTop: 0x9fb0c2,
    colorBottom: 0xc9d4de,
    turbulence: 0.42,
    twist: 3.2,
    seed,
    opacity: 1
  });
  const funnel = new THREE.Mesh(
    new THREE.CylinderGeometry(25, 8, 82, 56, 48, true),
    outerFunnelMaterial
  );
  funnel.position.y = 41;
  funnel.castShadow = false;
  funnel.receiveShadow = false;
  group.add(funnel);
  
  const dustMaterial = buildDustMaterial(seed + 71);
  const tornadoDust = new THREE.Mesh(
    new THREE.CylinderGeometry(14, 2.5, 2.2, 80, 6, true),
    dustMaterial
  );
  tornadoDust.position.y = 1.1;
  tornadoDust.castShadow = false;
  tornadoDust.receiveShadow = false;
  group.add(tornadoDust);

  const hazeMaterial = new THREE.MeshBasicMaterial({
    color: 0xcdd6e0,
    transparent: true,
    opacity: 0.08,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const haze = new THREE.Mesh(new THREE.CircleGeometry(26, 32), hazeMaterial);
  haze.rotation.x = -Math.PI / 2;
  haze.position.y = 0.4;
  haze.castShadow = false;
  haze.receiveShadow = false;
  group.add(haze);

  const debrisSystem = createTornadoDebrisSystem(tornadoClass, group);
  const subVortices = createTornadoSubVortices(tornadoClass,group);

  const cloudCluster = new THREE.Group();
  const tornadoCloudGeometry = new THREE.SphereGeometry(5, 16, 10);
  const tornadoCloudMaterial = new THREE.MeshStandardMaterial({
    color: 0x627283,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.72,
    depthWrite: false
  });
  const isTinySubtornado = parent && tornadoClass.name === 'EF0.5';
const cloudCount = isTinySubtornado
  ? 14
  : THREE.MathUtils.clamp(Math.round(14 + tornadoClass.size * 2), 14, 28);

for (let i = 0; i < cloudCount; i++) {
  const cloudPuff = new THREE.Mesh(tornadoCloudGeometry, tornadoCloudMaterial);
  const cloudAngle = Math.random() * Math.PI * 2;
  // Vary radius per-puff instead of one shared value — gives depth/volume instead of a ring
  const cloudRadius = THREE.MathUtils.randFloat(18, 26);
  // Spread puffs across a real vertical range, layered rather than flat
  const heightJitter = THREE.MathUtils.randFloat(-6, 8) * (isTinySubtornado ? 0.6 : 1);

  cloudPuff.position.set(
    Math.cos(cloudAngle) * cloudRadius,
    38 + heightJitter,
    Math.sin(cloudAngle) * cloudRadius
  );

  // Less flattening — closer to spherical so puffs read as volumetric, not disc-like
  cloudPuff.scale.set(
    THREE.MathUtils.randFloat(1.2, 2.3),
    THREE.MathUtils.randFloat(0.9, 1.5),
    THREE.MathUtils.randFloat(1.1, 2.0)
  );
  cloudPuff.rotation.set(
    THREE.MathUtils.randFloat(-0.3, 0.3),
    Math.random() * Math.PI * 2,
    THREE.MathUtils.randFloat(-0.3, 0.3)
  );
  cloudPuff.castShadow = false;
  cloudPuff.receiveShadow = false;
  cloudCluster.add(cloudPuff);
}

// A few extra puffs stacked higher to give the cluster a "top" instead of a flat cap
const topPuffCount = isTinySubtornado ? 3 : Math.round(4 + tornadoClass.size);
for (let i = 0; i < topPuffCount; i++) {
  const topPuff = new THREE.Mesh(tornadoCloudGeometry, tornadoCloudMaterial);
  const angle = Math.random() * Math.PI * 2;
  const radius = THREE.MathUtils.randFloat(2, 8);
  topPuff.position.set(
    Math.cos(angle) * radius,
    44 + THREE.MathUtils.randFloat(0, 6),
    Math.sin(angle) * radius
  );
  topPuff.scale.set(
    THREE.MathUtils.randFloat(1.0, 1.8),
    THREE.MathUtils.randFloat(0.9, 1.4),
    THREE.MathUtils.randFloat(1.0, 1.8)
  );
  topPuff.rotation.y = Math.random() * Math.PI * 2;
  cloudCluster.add(topPuff);
}

if (!parent) {
  cloudCluster.position.y = 62;
  if (tornadoClass.size < 1) { cloudCluster.scale.y /= tornadoClass.size; }
  cloudCluster.rotation.y = Math.random() * Math.PI * 2;
  group.add(cloudCluster);
}

  const wallCloudMaterial = buildWallCloudMaterial(seed + 12);
  const wallCloud = new THREE.Mesh(new THREE.CircleGeometry(11, 40), wallCloudMaterial);
  wallCloud.rotation.x = Math.PI / 2;
  wallCloud.position.y = cloudCluster.position.y - 3;
  wallCloud.castShadow = false;
  wallCloud.receiveShadow = false;
  group.add(wallCloud);

  const dangerRing = new THREE.Mesh(
    new THREE.RingGeometry(TORNADO_DANGER_RADIUS, TORNADO_DANGER_RADIUS + 0.5, 64),
    new THREE.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
  );
  dangerRing.rotation.x = -Math.PI / 2;
  dangerRing.scale.set(1 / 3, 1 / 3, 1 / 3);
  dangerRing.position.y = 0.05;
  dangerRing.castShadow = false;
  dangerRing.receiveShadow = false;
  group.add(dangerRing);

  const probeZone = new THREE.Mesh(
    new THREE.RingGeometry(9, 9.4, 64),
    new THREE.MeshBasicMaterial({ color: 0x4dff88, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
  );
  probeZone.rotation.x = -Math.PI / 2;
  probeZone.scale.set(1 / 3, 1 / 3, 1 / 3);
  probeZone.position.y = 0.06;
  probeZone.castShadow = false;
  probeZone.receiveShadow = false;
  group.add(probeZone);

  group.traverse(object => {
    object.castShadow = false;
    object.receiveShadow = false;
    if (object.material && object.material.userData) {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(material => {
        if (material.opacity !== undefined) material.userData.baseOpacity = material.opacity;
        material.fog = false;
      });
    }
  });

  const formDuration = THREE.MathUtils.randFloat(4, 7) * (tornadoClass.size < 1 ? 0.6 : 1);
  const touchdownDuration = THREE.MathUtils.randFloat(2, 4);
  const matureDuration = THREE.MathUtils.randFloat(120, 270);
  const weakenDuration = THREE.MathUtils.randFloat(3, 6);
  const liftDuration = THREE.MathUtils.randFloat(4, 7);
  const dissipateDuration = THREE.MathUtils.randFloat(2, 4);

  const tornado={
    class:tornadoClass,
    group,
    baseScale:group.scale.clone(),
    funnel,
    tornadoDust,
    haze,
    debrisSystem,
    subVortices,
    debris: { rotation: { y: 0 }, position: { y: 0 } },
    cloudCluster,
    wallCloud,
    dangerRing,
    probeZone,
    age:0,
    state: 'forming',
    stateTimer: 0,
    formDuration,
    touchdownDuration,
    matureDuration,
    weakenDuration,
    liftDuration,
    dissipateDuration,
    touchdownProgress: 0,
    liftProgress: 0,
    lifecycleStrength: 0,
    directionTimer:0,
    speedTimer:0,
    damageTimer:0,
    coreHoldTime:0,
    speed:THREE.MathUtils.randFloat(1,2),
    dangerRadius:TORNADO_DANGER_RADIUS*tornadoClass.size,
    probeRadius:TORNADO_PROBE_RADIUS*tornadoClass.size,
    outerRadius: TORNADO_DANGER_RADIUS*tornadoClass.size + TORNADO_OUTER_ZONE_WIDTH*tornadoClass.size,
    coreRadius: TORNADO_PROBE_RADIUS*tornadoClass.size*0.45,
    direction: path ? path.direction : new THREE.Vector2(Math.cos(Math.random()*Math.PI*2), Math.sin(Math.random()*Math.PI*2)),
    parent,
    orbitAngle,
    orbitRadius,
    orbitSpeed:THREE.MathUtils.randFloat(0.5,1.2),
    spinDirection
  };

  tornadoes.push(tornado);
  return tornado;
}
createTornado();

// ---------- Vegetation ----------
const TREE_CAP = 50;
const VEGETATION_RESPAWN_INTERVAL = 60;
const vegetationGroup = new THREE.Group();
scene.add(vegetationGroup);
const treeTrunkGeometry=new THREE.CylinderGeometry(0.22,0.34,3.5,6,1);
const treeCrownGeometry=new THREE.ConeGeometry(1.7,4.2,8,2);
const treeUpperCrownGeometry=new THREE.ConeGeometry(1.25,3.2,8,1);
const roundTreeCrownGeometry=new THREE.SphereGeometry(2.1,8,5);
const treeTrunkMaterials = [0x4a2c1b, 0x5a3822, 0x68432a].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.95 }));
const treeCrownMaterials = [0x244b25, 0x315c2b, 0x3a6730].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
const treeAutumnMaterials = [0x6b7f31, 0x8a7530, 0x7b4f2a].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.92 }));
const trees = [];
const TREE_FLIGHT_SPEED_BY_CLASS = {EF1: 0,EF2: 2,EF3: 10,EF4: 50,EF5: 100,};
const TREE_FLIGHT_LIFT_BY_CLASS = {EF1: 20,EF2: 30,EF3: 40,EF4: 60,EF5: 80,};
const TREE_FLIGHT_DURATION = 6;
let vegetationRespawnTimer = 0;

function isVegetationPositionClear(position) {
  if (position.distanceTo(vehicle.position) < 8) return false;
  if (isPointOnRoad(position.x, position.z, 5)) return false;
  if (structures.some((structure) => (
    structure.type === 'building'
    && !structure.destroyed
    && structure.object.position.distanceTo(position) < Math.max(
      10,
      (structure.object.userData.collisionHalfWidth || 5) + (structure.object.userData.collisionHalfDepth || 5)
    )
  ))) return false;
  return !tornadoes.some((tornado) => position.distanceTo(tornado.group.position) <= tornado.dangerRadius);
}

function randomVegetationPosition() {
  const position = new THREE.Vector3();
  for (let attempt = 0; attempt < 120; attempt++) {
    position.set(
      THREE.MathUtils.randFloatSpread(groundSize * 0.86),
      0,
      THREE.MathUtils.randFloatSpread(groundSize * 0.86)
    );
    if (isVegetationPositionClear(position)) return position.clone();
  }
  return null;
}

function addTree() {
  const position = randomVegetationPosition();
  if (!position) return false;
  const tree = new THREE.Group();
  tree.position.copy(position);
  const scale = THREE.MathUtils.randFloat(0.78, 1.32);
  const trunkScale = THREE.MathUtils.randFloat(0.82, 1.3);
  const canopyScale = THREE.MathUtils.randFloat(0.8, 1.28);
  const materialIndex = THREE.MathUtils.randInt(0, treeCrownMaterials.length - 1);
  tree.scale.setScalar(scale);
  tree.rotation.y = Math.random() * Math.PI * 2;
  tree.userData.trunkRadius = 0.34 * trunkScale * scale;

  function addTrunk(height = 3.5, radiusScale = 1) {
    const trunk = new THREE.Mesh(treeTrunkGeometry, treeTrunkMaterials[materialIndex]);
    trunk.position.y = height / 2;
    trunk.scale.set(trunkScale * radiusScale, height / 3.5, trunkScale * radiusScale);
    trunk.castShadow = false;
    trunk.receiveShadow = false;
    tree.add(trunk);
    return trunk;
  }

  function addPine() {
    addTrunk(3.5);

    const crown = new THREE.Mesh(treeCrownGeometry, treeCrownMaterials[materialIndex]);
    crown.position.y = 4.7;
    crown.scale.set(canopyScale, THREE.MathUtils.randFloat(0.9, 1.2), canopyScale);
    crown.rotation.y = THREE.MathUtils.randFloatSpread(0.3);
    crown.castShadow = false;
    tree.add(crown);

    const upperCrown = new THREE.Mesh(treeUpperCrownGeometry, treeCrownMaterials[materialIndex]);
    upperCrown.position.y = 6.25;
    upperCrown.scale.set(canopyScale * 0.9, THREE.MathUtils.randFloat(0.85, 1.15), canopyScale * 0.9);
    upperCrown.rotation.y = Math.PI / 12;
    upperCrown.castShadow = false;
    tree.add(upperCrown);
  }

  function addRoundTree() {
    addTrunk(3.2, 1.08);
    const crownMaterial = Math.random() < 0.3
      ? treeAutumnMaterials[materialIndex]
      : treeCrownMaterials[materialIndex];

    for (let i = 0; i < 4; i++) {
      const crown = new THREE.Mesh(roundTreeCrownGeometry, crownMaterial);
      const angle = i / 4 * Math.PI * 2 + THREE.MathUtils.randFloatSpread(0.35);
      crown.position.set(
        Math.cos(angle) * THREE.MathUtils.randFloat(0.35, 0.85),
        THREE.MathUtils.randFloat(4.15, 4.9),
        Math.sin(angle) * THREE.MathUtils.randFloat(0.35, 0.85)
      );
      crown.scale.set(
        canopyScale * THREE.MathUtils.randFloat(0.78, 1.05),
        canopyScale * THREE.MathUtils.randFloat(0.62, 0.9),
        canopyScale * THREE.MathUtils.randFloat(0.78, 1.05)
      );
      crown.castShadow = false;
      tree.add(crown);
    }
  }

  const treeType = Math.random();
  if (treeType < 0.6) {
    addPine();
  } else{
    addRoundTree();
  }

  vegetationGroup.add(tree);
  trees.push(tree);
  return true;
}


function removeVegetation(list, index) {
  const vegetation = list[index];
  vegetationGroup.remove(vegetation);
  list.splice(index, 1);
}

function updateVegetation(dt){
  const playerPosition=vehicleGroup.position;
  for(let i=trees.length-1;i>=0;i--){
    const tree=trees[i];
    if(!tree.userData.flight){
      const dx=tree.position.x-playerPosition.x;
      const dz=tree.position.z-playerPosition.z;
      tree.visible=dx*dx+dz*dz<=TREE_RENDER_DISTANCE_SQ;
    }
    if(tree.userData.flight){
      const flight=tree.userData.flight;
      flight.life-=dt;
      tree.position.addScaledVector(flight.velocity,dt);
      flight.velocity.y-=8*dt;
      tree.rotation.x+=flight.spin.x*dt;
      tree.rotation.y+=flight.spin.y*dt;
      tree.rotation.z+=flight.spin.z*dt;
      if(flight.life<=0)removeVegetation(trees,i);
      continue;
    }
    const tornado=tornadoes.find(candidate=>{
      const dx=tree.position.x-candidate.group.position.x;
      const dz=tree.position.z-candidate.group.position.z;
      return dx*dx+dz*dz<=candidate.dangerRadius*candidate.dangerRadius;
    });
    if(tornado){
      const offset=tree.position.clone().sub(tornado.group.position);
      offset.y=0;
      const radialDirection=offset.lengthSq()>0?offset.normalize():new THREE.Vector3(1,0,0);
      const tangentialDirection=new THREE.Vector3(-radialDirection.z,0,radialDirection.x).multiplyScalar(tornado.spinDirection);
      const flightSpeed=TREE_FLIGHT_SPEED_BY_CLASS[tornado.class.name]||0;
      const liftSpeed=TREE_FLIGHT_LIFT_BY_CLASS[tornado.class.name]||18;
      tree.userData.flight={
        life:TREE_FLIGHT_DURATION,
        velocity:radialDirection.clone().multiplyScalar(flightSpeed).addScaledVector(tangentialDirection,flightSpeed*0.25).add(new THREE.Vector3(0,liftSpeed,0)),
        spin:new THREE.Vector3(
          THREE.MathUtils.randFloatSpread(8),
          THREE.MathUtils.randFloatSpread(8),
          THREE.MathUtils.randFloatSpread(8)
        )
      };
    }
  }
  vegetationRespawnTimer+=dt;
  if(vegetationRespawnTimer<VEGETATION_RESPAWN_INTERVAL)return;
  vegetationRespawnTimer=0;
  while(trees.length<TREE_CAP&&addTree()){}
}
while(trees.length<TREE_CAP&&addTree()){}

// ---------- Probes ----------
let probeCooldown = 0;
const PROBE_COOLDOWN_TIME = 10.0;
const PROBE_LIFETIME = 60;
const probeMarkers = [];
const MAX_RADAR_PROBES=3;
const RADAR_MONEY_PER_SECOND=300;
function getOwnedRadarCount(){
  return (probeInventory.radar||0)+probeMarkers.filter(p=>p.probeType==='radar').length;
}
const PROBE_TYPES=[
{id:'dot1',name:'Dot-1',cost:100,payout:250},
{id:'dot5',name:'Dot-5',cost:250,payout:500},
{id:'twistX',name:'Twist-X',cost:1000,payout:1000},
{id:'radar',name:'Radar',cost:10000,payout:750}
];
const PROBE_HP_BY_TYPE = {dot1: 100,dot5: 125,twistX: 250};
const PROBE_DAMAGE_BY_CLASS = {EF1: 2,EF2: 5,EF3: 7,EF4: 15,EF5: 20};
const REPAIR_TIER_COST = 50;

function getRepairCost() {
  const missingHealth = vehicle.maxHealth - vehicle.health;
  if (missingHealth <= 0) return 0;
  const tier = Math.ceil(missingHealth / 10);
  return REPAIR_TIER_COST * (tier + 1);
}

const probeInventory={dot1:0,dot5:0,twistX:0,radar:0};
let activeProbeType = 'dot1';

function createTornadoProbe(position,inCore){
  const probe=new THREE.Group();
  const bodyMat=new THREE.MeshStandardMaterial({color:0x303840,metalness:0.8,roughness:0.28});
  const darkMat=new THREE.MeshStandardMaterial({color:0x11161a,metalness:0.65,roughness:0.35});
  const sensorMat=new THREE.MeshStandardMaterial({color:inCore?0x35ff88:0x777f86,emissive:inCore?0x20ff70:0x111111,emissiveIntensity:inCore?2.5:0.5});
  const redMat=new THREE.MeshStandardMaterial({color:0xff2222,emissive:0xff0000,emissiveIntensity:2});

  if(activeProbeType==='dot1'){
    const base=new THREE.Mesh(
  new THREE.CylinderGeometry(0.62,0.72,0.2,12),
  darkMat
);
base.position.y=0.1;
base.castShadow=false;
probe.add(base);

const frameMat=new THREE.MeshStandardMaterial({
  color:0xf0b900,
  metalness:0.45,
  roughness:0.38
});

const frameDarkMat=new THREE.MeshStandardMaterial({
  color:0x242729,
  metalness:0.65,
  roughness:0.3
});

const tankMat=new THREE.MeshStandardMaterial({
  color:0x8d9294,
  metalness:0.4,
  roughness:0.45
});

const mainBody=new THREE.Mesh(
  new THREE.CylinderGeometry(0.43,0.5,0.95,14),
  tankMat
);
mainBody.position.y=0.65;
mainBody.castShadow=false;
probe.add(mainBody);

const tankTop=new THREE.Mesh(
  new THREE.CylinderGeometry(0.45,0.45,0.12,14),
  tankMat
);
tankTop.position.y=1.16;
probe.add(tankTop);

const tankBottom=new THREE.Mesh(
  new THREE.CylinderGeometry(0.5,0.5,0.1,14),
  frameDarkMat
);
tankBottom.position.y=0.17;
probe.add(tankBottom);

for(const x of [-0.58,0.58]){
  for(const z of [-0.48,0.48]){
    const leg=new THREE.Mesh(
      new THREE.BoxGeometry(0.1,1.15,0.1),
      frameMat
    );
    leg.position.set(x,0.62,z);
    leg.castShadow=false;
    probe.add(leg);

    const foot=new THREE.Mesh(
      new THREE.BoxGeometry(0.28,0.08,0.28),
      frameDarkMat
    );
    foot.position.set(x,0.06,z);
    probe.add(foot);
  }
}

for(const z of [-0.48,0.48]){
  const rail=new THREE.Mesh(
    new THREE.BoxGeometry(1.25,0.1,0.1),
    frameMat
  );
  rail.position.set(0,1.12,z);
  probe.add(rail);
}

for(const x of [-0.58,0.58]){
  const rail=new THREE.Mesh(
    new THREE.BoxGeometry(0.1,0.1,0.96),
    frameMat
  );
  rail.position.set(x,1.12,0);
  probe.add(rail);
}

const upperFrame=new THREE.Mesh(
  new THREE.BoxGeometry(1.3,0.1,0.1),
  frameMat
);
upperFrame.position.set(0,1.55,0);
probe.add(upperFrame);

const upperFrame2=new THREE.Mesh(
  new THREE.BoxGeometry(0.1,0.1,1.0),
  frameMat
);
upperFrame2.position.set(-0.58,1.55,0);
probe.add(upperFrame2);

const upperFrame3=upperFrame2.clone();
upperFrame3.position.x=0.58;
probe.add(upperFrame3);

const mast=new THREE.Mesh(
  new THREE.CylinderGeometry(0.055,0.07,1.65,10),
  frameDarkMat
);
mast.position.y=2.05;
probe.add(mast);

const scanner=new THREE.Group();
scanner.position.set(0,2.82,0);

const scannerBar=new THREE.Mesh(
  new THREE.BoxGeometry(1.55,0.09,0.09),
  frameDarkMat
);
scanner.add(scannerBar);

const scannerHub=new THREE.Mesh(
  new THREE.SphereGeometry(0.1,10,10),
  sensorMat
);
scanner.add(scannerHub);

for(const x of [-0.65,0.65]){
  const arm=new THREE.Mesh(
    new THREE.BoxGeometry(0.28,0.06,0.06),
    frameDarkMat
  );
  arm.position.x=x>0?x-0.14:x+0.14;
  scanner.add(arm);

  const sensorBall=new THREE.Mesh(
    new THREE.SphereGeometry(0.11,10,10),
    sensorMat
  );
  sensorBall.position.x=x;
  scanner.add(sensorBall);
}

probe.add(scanner);

const sideSensorGroup=new THREE.Group();
sideSensorGroup.position.set(0,2.38,0);

const sideBar=new THREE.Mesh(
  new THREE.BoxGeometry(1.25,0.08,0.08),
  frameDarkMat
);
sideSensorGroup.add(sideBar);

for(const x of [-0.52,0.52]){
  const sideSensor=new THREE.Mesh(
    new THREE.CylinderGeometry(0.12,0.12,0.14,12),
    sensorMat
  );
  sideSensor.rotation.z=Math.PI/2;
  sideSensor.position.x=x;
  sideSensorGroup.add(sideSensor);
}

probe.add(sideSensorGroup);

const antenna=new THREE.Mesh(
  new THREE.CylinderGeometry(0.035,0.035,0.65,8),
  frameDarkMat
);
antenna.position.y=3.42;
probe.add(antenna);

const antennaTip=new THREE.Mesh(
  new THREE.SphereGeometry(0.08,10,10),
  redMat
);
antennaTip.position.y=3.78;
probe.add(antennaTip);

const controlBox=new THREE.Mesh(
  new THREE.BoxGeometry(0.3,0.42,0.28),
  sensorMat
);
controlBox.position.set(0.58,1.55,0.35);
probe.add(controlBox);

const sideTank=new THREE.Mesh(
  new THREE.CylinderGeometry(0.18,0.2,0.65,12),
  tankMat
);
sideTank.position.set(0.65,0.72,0.56);
probe.add(sideTank);

const sideTankTop=new THREE.Mesh(
  new THREE.CylinderGeometry(0.2,0.2,0.06,12),
  frameDarkMat
);
sideTankTop.position.set(0.65,1.08,0.56);
probe.add(sideTankTop);

const sensorUnit=new THREE.Mesh(
  new THREE.BoxGeometry(0.22,0.28,0.22),
  sensorMat
);
sensorUnit.position.set(0,0.78,-0.52);
probe.add(sensorUnit);

probe.userData.scanner=scanner;
probe.userData.sideSensorGroup=sideSensorGroup;
probe.userData.antennaTip=antennaTip;
  }else if(activeProbeType==='dot5'){
    const base=new THREE.Mesh(
  new THREE.CylinderGeometry(0.58,0.68,0.2,12),
  darkMat
);
base.position.y=0.1;
base.castShadow=false;
probe.add(base);

const redFrameMat=new THREE.MeshStandardMaterial({
  color:0xb5121b,
  metalness:0.5,
  roughness:0.32
});

const redBodyMat=new THREE.MeshStandardMaterial({
  color:0xd21f26,
  metalness:0.18,
  roughness:0.42
});

const silverMat=new THREE.MeshStandardMaterial({
  color:0xbfc3c4,
  metalness:0.72,
  roughness:0.28
});

const blackMat=new THREE.MeshStandardMaterial({
  color:0x151719,
  metalness:0.65,
  roughness:0.3
});

const whiteMat=new THREE.MeshStandardMaterial({
  color:0xe4e5e3,
  metalness:0.15,
  roughness:0.5
});

const body=new THREE.Mesh(
  new THREE.CylinderGeometry(0.43,0.5,0.92,16),
  redBodyMat
);
body.position.y=0.62;
body.castShadow=false;
probe.add(body);

const bodyTop=new THREE.Mesh(
  new THREE.CylinderGeometry(0.5,0.5,0.1,16),
  redFrameMat
);
bodyTop.position.y=1.11;
probe.add(bodyTop);

const whiteRing1=new THREE.Mesh(
  new THREE.TorusGeometry(0.44,0.055,8,24),
  whiteMat
);
whiteRing1.rotation.x=Math.PI/2;
whiteRing1.position.y=0.3;
probe.add(whiteRing1);

const whiteRing2=new THREE.Mesh(
  new THREE.TorusGeometry(0.46,0.055,8,24),
  whiteMat
);
whiteRing2.rotation.x=Math.PI/2;
whiteRing2.position.y=0.98;
probe.add(whiteRing2);

const frame=new THREE.Group();
probe.add(frame);

for(const x of [-0.62,0.62]){
  for(const z of [-0.48,0.48]){
    const leg=new THREE.Mesh(
      new THREE.BoxGeometry(0.1,1.15,0.1),
      redFrameMat
    );
    leg.position.set(x,0.62,z);
    leg.castShadow=false;
    frame.add(leg);

    const foot=new THREE.Mesh(
      new THREE.BoxGeometry(0.27,0.08,0.27),
      blackMat
    );
    foot.position.set(x,0.06,z);
    frame.add(foot);
  }
}

for(const z of [-0.48,0.48]){
  const rail=new THREE.Mesh(
    new THREE.BoxGeometry(1.34,0.1,0.1),
    redFrameMat
  );
  rail.position.set(0,1.12,z);
  frame.add(rail);
}

for(const x of [-0.62,0.62]){
  const rail=new THREE.Mesh(
    new THREE.BoxGeometry(0.1,0.1,1.0),
    redFrameMat
  );
  rail.position.set(x,1.12,0);
  frame.add(rail);
}

const equipmentBox=new THREE.Mesh(
  new THREE.BoxGeometry(0.28,0.4,0.24),
  whiteMat
);
equipmentBox.position.set(0.55,1.45,0.28);
probe.add(equipmentBox);

const equipmentCap=new THREE.Mesh(
  new THREE.CylinderGeometry(0.08,0.08,0.06,10),
  blackMat
);
equipmentCap.position.set(0.55,1.68,0.28);
probe.add(equipmentCap);

const mast=new THREE.Mesh(
  new THREE.CylinderGeometry(0.045,0.06,1.85,10),
  blackMat
);
mast.position.y=2.05;
probe.add(mast);

const mastBrace1=new THREE.Mesh(
  new THREE.BoxGeometry(0.06,1.05,0.06),
  blackMat
);
mastBrace1.position.set(-0.18,1.8,0);
mastBrace1.rotation.z=-0.18;
probe.add(mastBrace1);

const mastBrace2=new THREE.Mesh(
  new THREE.BoxGeometry(0.06,1.05,0.06),
  blackMat
);
mastBrace2.position.set(0.18,1.8,0);
mastBrace2.rotation.z=0.18;
probe.add(mastBrace2);

const upperScanner=new THREE.Group();
upperScanner.position.set(0,2.9,0);

const upperBar=new THREE.Mesh(
  new THREE.BoxGeometry(1.75,0.08,0.08),
  blackMat
);
upperScanner.add(upperBar);

const upperHub=new THREE.Mesh(
  new THREE.SphereGeometry(0.1,10,10),
  silverMat
);
upperScanner.add(upperHub);

for(const x of [-0.78,0.78]){
  const arm=new THREE.Mesh(
    new THREE.BoxGeometry(0.3,0.055,0.055),
    blackMat
  );
  arm.position.x=x>0?x-0.15:x+0.15;
  upperScanner.add(arm);

  const sensor=new THREE.Mesh(
    new THREE.SphereGeometry(0.105,10,10),
    blackMat
  );
  sensor.position.x=x;
  upperScanner.add(sensor);
}

probe.add(upperScanner);

const windVane=new THREE.Group();
windVane.position.set(0,3.28,0);

const vaneArm=new THREE.Mesh(
  new THREE.BoxGeometry(1.35,0.055,0.055),
  blackMat
);
windVane.add(vaneArm);

const vanePivot=new THREE.Mesh(
  new THREE.SphereGeometry(0.09,10,10),
  silverMat
);
windVane.add(vanePivot);

const vaneFin=new THREE.Mesh(
  new THREE.BoxGeometry(0.42,0.3,0.045),
  blackMat
);
vaneFin.position.set(0.55,0.1,0);
windVane.add(vaneFin);

const vaneTip=new THREE.Mesh(
  new THREE.SphereGeometry(0.08,10,10),
  blackMat
);
vaneTip.position.set(-0.62,0,0);
windVane.add(vaneTip);

probe.add(windVane);

const lowerScanner=new THREE.Group();
lowerScanner.position.set(0,2.48,0);

const lowerBar=new THREE.Mesh(
  new THREE.BoxGeometry(1.3,0.07,0.07),
  blackMat
);
lowerScanner.add(lowerBar);

for(const x of [-0.55,0.55]){
  const sensor=new THREE.Mesh(
    new THREE.CylinderGeometry(0.1,0.1,0.13,10),
    silverMat
  );
  sensor.rotation.z=Math.PI/2;
  sensor.position.x=x;
  lowerScanner.add(sensor);
}

probe.add(lowerScanner);

const antenna=new THREE.Mesh(
  new THREE.CylinderGeometry(0.025,0.025,0.55,8),
  blackMat
);
antenna.position.y=3.72;
probe.add(antenna);

const antennaTip=new THREE.Mesh(
  new THREE.SphereGeometry(0.075,10,10),
  redMat
);
antennaTip.position.y=4.02;
probe.add(antennaTip);

const fan=new THREE.Group();
fan.position.set(0,2.9,0.02);

const fanHub=new THREE.Mesh(
  new THREE.SphereGeometry(0.09,10,10),
  silverMat
);
fan.add(fanHub);

for(let i=0;i<3;i++){
  const blade=new THREE.Mesh(
    new THREE.BoxGeometry(0.62,0.045,0.08),
    blackMat
  );
  blade.position.x=0.31;
  blade.rotation.z=i*Math.PI*2/3;
  fan.add(blade);
}

probe.add(fan);

probe.userData.fan=fan;
probe.userData.scanner=upperScanner;
probe.userData.windVane=windVane;
probe.userData.lowerScanner=lowerScanner;
probe.userData.antennaTip=antennaTip;
  }else if(activeProbeType==='twistX'){
    const base=new THREE.Mesh(
  new THREE.CylinderGeometry(0.62,0.72,0.18,12),
  darkMat
);
base.position.y=0.09;
probe.add(base);

const body=new THREE.Mesh(
  new THREE.CylinderGeometry(0.32,0.4,0.85,12),
  bodyMat
);
body.position.y=0.58;
probe.add(body);

const lowerBand=new THREE.Mesh(
  new THREE.CylinderGeometry(0.37,0.37,0.08,12),
  darkMat
);
lowerBand.position.y=0.25;
probe.add(lowerBand);

const upperBand=new THREE.Mesh(
  new THREE.CylinderGeometry(0.35,0.35,0.08,12),
  darkMat
);
upperBand.position.y=0.9;
probe.add(upperBand);

const mast=new THREE.Mesh(
  new THREE.CylinderGeometry(0.065,0.08,1.75,10),
  darkMat
);
mast.position.y=1.85;
probe.add(mast);

const topHousing=new THREE.Mesh(
  new THREE.CylinderGeometry(0.2,0.24,0.28,12),
  bodyMat
);
topHousing.position.y=2.7;
probe.add(topHousing);

const topCap=new THREE.Mesh(
  new THREE.CylinderGeometry(0.24,0.24,0.07,12),
  darkMat
);
topCap.position.y=2.87;
probe.add(topCap);

const scanner=new THREE.Group();
scanner.position.set(0,2.35,0);

const crossBar=new THREE.Mesh(
  new THREE.BoxGeometry(1.55,0.1,0.1),
  darkMat
);
scanner.add(crossBar);

for(const x of [-0.7,0.7]){
  const sensor=new THREE.Mesh(
    new THREE.CylinderGeometry(0.16,0.16,0.1,12),
    sensorMat
  );
  sensor.rotation.x=Math.PI/2;
  sensor.position.set(x,0,0);
  scanner.add(sensor);

  const sensorCap=new THREE.Mesh(
    new THREE.CylinderGeometry(0.11,0.11,0.08,12),
    darkMat
  );
  sensorCap.rotation.x=Math.PI/2;
  sensorCap.position.set(x,0.08,0);
  scanner.add(sensorCap);
}

probe.add(scanner);

const upperArm=new THREE.Mesh(
  new THREE.BoxGeometry(1.3,0.1,0.1),
  darkMat
);
upperArm.position.set(-0.45,2.7,0);
probe.add(upperArm);

const upperSensor=new THREE.Mesh(
  new THREE.CylinderGeometry(0.15,0.15,0.12,12),
  sensorMat
);
upperSensor.rotation.x=Math.PI/2;
upperSensor.position.set(-1.08,2.7,0);
probe.add(upperSensor);

const upperSensorCap=new THREE.Mesh(
  new THREE.CylinderGeometry(0.1,0.1,0.08,12),
  darkMat
);
upperSensorCap.rotation.x=Math.PI/2;
upperSensorCap.position.set(-1.08,2.78,0);
probe.add(upperSensorCap);

const lowerArm=new THREE.Mesh(
  new THREE.BoxGeometry(0.95,0.08,0.08),
  darkMat
);
lowerArm.position.set(0.55,1.0,0);
probe.add(lowerArm);

const lowerSensor=new THREE.Mesh(
  new THREE.CylinderGeometry(0.14,0.14,0.1,12),
  sensorMat
);
lowerSensor.rotation.x=Math.PI/2;
lowerSensor.position.set(1.05,1.0,0);
probe.add(lowerSensor);

const lowerSensorCap=new THREE.Mesh(
  new THREE.CylinderGeometry(0.09,0.09,0.07,12),
  darkMat
);
lowerSensorCap.rotation.x=Math.PI/2;
lowerSensorCap.position.set(1.05,1.08,0);
probe.add(lowerSensorCap);

const cableMat=new THREE.MeshStandardMaterial({
  color:0x202326,
  metalness:0.35,
  roughness:0.55
});

for(const x of [-0.38,0.38]){
  const cable=new THREE.Mesh(
    new THREE.CylinderGeometry(0.018,0.018,1.35,6),
    cableMat
  );
  cable.position.set(x,1.45,0);
  probe.add(cable);
}

const beamMat=new THREE.MeshStandardMaterial({
  color:0x55ffff,
  emissive:0x00ffff,
  emissiveIntensity:1.5,
  transparent:true,
  opacity:0.3
});

for(const x of [-0.45,0.45]){
  const beam=new THREE.Mesh(
    new THREE.CylinderGeometry(0.018,0.018,1.2,8),
    beamMat
  );
  beam.position.set(x,0.72,0);
  probe.add(beam);
}

probe.userData.scanner=scanner;
probe.userData.antennaTip=topCap;
probe.userData.sensorRing=upperBand;
  }else if(activeProbeType==='radar'){
  const radarHousingMat=new THREE.MeshStandardMaterial({color:0x444444,metalness:0.6,roughness:0.35});
  const radarDishMat=new THREE.MeshStandardMaterial({color:0x888888,metalness:0.5,roughness:0.3});
  const radarDarkMat=new THREE.MeshStandardMaterial({color:0x1a1d20,metalness:0.75,roughness:0.32});
  const radarSensorMat=new THREE.MeshStandardMaterial({color:0x55ffff,emissive:0x00ffff,emissiveIntensity:2});

  const base=new THREE.Mesh(new THREE.CylinderGeometry(0.55,0.7,0.28,16),radarDarkMat);
  base.position.y=0.14;
  probe.add(base);

  const housing=new THREE.Mesh(new THREE.CylinderGeometry(0.38,0.48,0.55,12),radarHousingMat);
  housing.position.y=0.55;
  probe.add(housing);

  const radarGroup=new THREE.Group();
  radarGroup.name='radarDishGroup';
  radarGroup.position.y=0.75;
  probe.add(radarGroup);

  const turntable=new THREE.Mesh(new THREE.CylinderGeometry(0.3,0.3,0.18,12),radarDarkMat);
  turntable.position.y=0.1;
  radarGroup.add(turntable);

  const mast=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.09,0.75,8),radarDarkMat);
  mast.position.y=0.52;
  radarGroup.add(mast);

  for(const x of [-0.3,0.3]){
    const yoke=new THREE.Mesh(new THREE.BoxGeometry(0.1,0.4,0.14),radarDarkMat);
    yoke.position.set(x,0.9,0);
    radarGroup.add(yoke);
  }

  const axle=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.045,0.7,8),radarDarkMat);
  axle.rotation.z=Math.PI/2;
  axle.position.y=0.9;
  radarGroup.add(axle);

  const dish=new THREE.Mesh(new THREE.CylinderGeometry(0.72,0.72,0.1,20),radarDishMat);
  dish.position.set(0,1.05,-0.2);
  dish.rotation.x=THREE.MathUtils.degToRad(120);
  radarGroup.add(dish);

  const dishRing=new THREE.Mesh(new THREE.TorusGeometry(0.72,0.045,6,20),radarHousingMat);
  dishRing.position.set(0,1.05,-0.2);
  dishRing.rotation.x=THREE.MathUtils.degToRad(120);
  radarGroup.add(dishRing);

  const feedArm=new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,0.55,8),radarDarkMat);
  feedArm.position.set(0,1.3,-0.48);
  feedArm.rotation.x=THREE.MathUtils.degToRad(120);
  radarGroup.add(feedArm);

  const feedHorn=new THREE.Mesh(new THREE.ConeGeometry(0.1,0.2,10),radarHousingMat);
  feedHorn.position.set(0,1.48,-0.62);
  feedHorn.rotation.x=THREE.MathUtils.degToRad(120);
  radarGroup.add(feedHorn);

  for(const side of [-1,1]){
    const strut=new THREE.Mesh(new THREE.CylinderGeometry(0.025,0.025,0.65,6),radarDarkMat);
    strut.position.set(side*0.25,1.08,-0.35);
    strut.rotation.x=THREE.MathUtils.degToRad(120);
    strut.rotation.z=side*THREE.MathUtils.degToRad(12);
    radarGroup.add(strut);
  }

  const statusLight=new THREE.Mesh(new THREE.SphereGeometry(0.08,8,8),radarSensorMat);
  statusLight.position.set(0,0.72,-0.4);
  probe.add(statusLight);

  const antenna=new THREE.Mesh(new THREE.CylinderGeometry(0.025,0.035,0.65,8),radarDarkMat);
  antenna.position.set(-0.28,1.15,0);
  probe.add(antenna);

  const antennaTip=new THREE.Mesh(new THREE.SphereGeometry(0.06,8,8),redMat);
  antennaTip.position.set(-0.28,1.5,0);
  probe.add(antennaTip);

  probe.userData.radarGroup=radarGroup;
  probe.userData.statusLight=statusLight;
  probe.userData.antennaTip=antennaTip;
}

  probe.position.copy(position);
  probe.position.y=0;
  probe.rotation.y=Math.random()*Math.PI*2;
  return probe;
}
function tryDropProbe(){
  if(probeCooldown>0)return;
  if(activeProbeType==='radar'){
    const activeRadarCount=probeMarkers.filter(p=>p.probeType==='radar').length;
    if(activeRadarCount>=MAX_RADAR_PROBES){
      document.getElementById('probeStatus').textContent='Max 3 Radar probes deployed';
      return;
    }
  }
  if(probeInventory[activeProbeType]<=0){
    document.getElementById('probeStatus').textContent='Buy a probe in shop';
    return;
  }
  const marker=createTornadoProbe(vehicle.position.clone(),false);
  probeInventory[activeProbeType]-=1;
  probeCooldown=PROBE_COOLDOWN_TIME;
  scene.add(marker);
  probeMarkers.push({
    mesh:marker,
    tornado:null,
    probeType:activeProbeType,
    hp:PROBE_HP_BY_TYPE[activeProbeType],
    maxHp:PROBE_HP_BY_TYPE[activeProbeType],
    earnings:0,
    blink:Math.random()*Math.PI*2,
    lifetime:PROBE_LIFETIME,
    payoutTimer:0,
  });
}

function updateCoinsUI() {
  document.getElementById('coinCount').textContent = coins;
}

function totalProbeCount() {
  return Object.values(probeInventory).reduce((total, count) => total + count, 0);
}

function renderProbeShop(){
  const capacity=VEHICLE_TIERS[currentTierIndex].probeCapacity;
  document.getElementById('probeShopCapacity').textContent=`Capacity: ${totalProbeCount()} / ${capacity} probes · Active: ${PROBE_TYPES.find(probe=>probe.id===activeProbeType).name}`;
  const shopList=document.getElementById('probeShopList');
  shopList.innerHTML='';
  PROBE_TYPES.forEach(probe=>{
    const card=document.createElement('div');
    card.className='probeCard'+(probe.id===activeProbeType?' active':'');
    const atCapacity=totalProbeCount()>=capacity;
    const radarLimitReached=probe.id==='radar'&&getOwnedRadarCount()>=MAX_RADAR_PROBES;
    const cannotBuy=atCapacity||radarLimitReached||coins<probe.cost;
    card.innerHTML=`
      <h3>${probe.name}</h3>
      <p>Owned: ${probeInventory[probe.id]}</p>
      <p>Cost: ${probe.cost} coins</p>
      <p>Payout: +${probe.payout} coins</p>
      <button type="button" ${cannotBuy?'disabled':''}>${radarLimitReached?'Max 3 Owned':probe.id===activeProbeType?'Selected · Buy 1':'Select · Buy 1'}</button>
    `;
    card.addEventListener('click',event=>{
      if(event.target.tagName==='BUTTON')return;
      activeProbeType=probe.id;
      renderProbeShop();
    });
    card.querySelector('button').addEventListener('click',()=>{
      activeProbeType=probe.id;
      if(totalProbeCount()<capacity&&coins>=probe.cost&&!radarLimitReached){
        coins-=probe.cost;
        probeInventory[probe.id]+=1;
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

// ---------- Compact HUD Menu ----------
const menuToggle = document.getElementById('menuToggle');
const hudMenu = document.getElementById('hudMenu');
menuToggle.addEventListener('click', () => {
  const hidden = hudMenu.classList.toggle('hidden');
  menuToggle.setAttribute('aria-expanded',String(!hidden));
  menuToggle.setAttribute('aria-label',hidden ? 'Show menu' : 'Hide menu');menuToggle.textContent = hidden ? '☰' : '×';});

const fullscreenButton = document.getElementById('fullscreenButton');
const timeSkipButton = document.getElementById('timeSkipButton');
if (timeSkipButton) {
  timeSkipButton.addEventListener('click', () => {
    dayTimeHours = (dayTimeHours + 3) % 24;
  });
}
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
document.addEventListener('fullscreenchange', () => {fullscreenButton.setAttribute('aria-label', document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen');});

const keys = {};
const virtualInput = { forward: 0, turn: 0 };
let cameraDragging = false;
let cameraDragPointerId = null;
let cameraYaw = 0;
let cameraPitch = 0.3;
let lastPointerX = 0;
let lastPointerY = 0;
window.addEventListener('keydown', (e) => {keys[e.code] = true;if (e.code === 'Space') tryDropProbe();});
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
  joystickKnob.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  virtualInput.turn = THREE.MathUtils.clamp(x / joystickRadius, -1, 1);
  virtualInput.forward = THREE.MathUtils.clamp(-y / joystickRadius, -1, 1);
}

function resetJoystick() {
  joystickPointerId = null;
  joystickKnob.style.transform = 'translate(-50%,-50%)';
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

renderer.domElement.addEventListener('pointerdown', (e) => {
  const isRightMouseButton = e.pointerType === 'mouse' && e.button === 2;
  const isTouch = e.pointerType === 'touch';
  if (!isRightMouseButton && !isTouch) return;

  cameraDragging = true;
  cameraDragPointerId = e.pointerId;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  renderer.domElement.setPointerCapture(e.pointerId);
  renderer.domElement.style.cursor = 'grabbing';
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (e.pointerId !== cameraDragPointerId) return;
  cameraDragging = false;
  cameraDragPointerId = null;
  renderer.domElement.style.cursor = 'grab';
});
renderer.domElement.addEventListener('pointercancel', () => {
  cameraDragging = false;
  cameraDragPointerId = null;
  renderer.domElement.style.cursor = 'grab';
});
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!cameraDragging || e.pointerId !== cameraDragPointerId) return;
  cameraYaw -= (e.clientX - lastPointerX) * 0.006;
  cameraPitch = THREE.MathUtils.clamp(cameraPitch + (e.clientY - lastPointerY) * 0.006, -0.5, 1.15);
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
});
renderer.domElement.style.cursor = 'grab';

const garageEl = document.getElementById('garage');
const garageListEl = document.getElementById('garageList');
const REDEEM_CODES = {
  'STORMCHASER': { unlockAll: true, message: 'All vehicle tiers unlocked!' },
};
let redeemedCodes = [];
try {
  redeemedCodes = JSON.parse(localStorage.getItem('redeemedCodes') || '[]');
} catch (err) {
  redeemedCodes = [];
}

function persistRedeemedCodes() {
  try {localStorage.setItem('redeemedCodes', JSON.stringify(redeemedCodes));
  } catch (err) {
  }
}

function redeemCode(rawCode) {
  const code = (rawCode || '').trim().toUpperCase();
  const feedbackEl = document.getElementById('codeRedeemFeedback');
  const setFeedback = (text, color) => {
    if (!feedbackEl) return;
    feedbackEl.textContent = text;
    feedbackEl.style.color = color;
  };

  if (!code) {
    setFeedback('Enter a code first.', '#ffb52e');
    return;
  }
  if (redeemedCodes.includes(code)) {
    setFeedback('That code has already been redeemed.', '#ffb52e');
    return;
  }
  const reward = REDEEM_CODES[code];
  if (!reward) {
    setFeedback('Invalid code.', '#ff5c5c');
    return;
  }

  if (reward.unlockAll) {
    unlockedTiers = VEHICLE_TIERS.map((_, i) => i);
    persistUnlockedTiers();
  }
  if (typeof reward.unlockTier === 'number' && !unlockedTiers.includes(reward.unlockTier)) {
    unlockedTiers.push(reward.unlockTier);
    persistUnlockedTiers();
  }

  redeemedCodes.push(code);
  persistRedeemedCodes();
  setFeedback(reward.message || 'Code redeemed!', '#4dff88');
  renderGarage();
}

function createCodeRedeemUI() {
  const wrap = document.createElement('div');
  wrap.id = 'codeRedeemBox';
  wrap.style.cssText = 'display:flex;gap:8px;margin:0 0 8px;padding:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.14);border-radius:8px;';

  const input = document.createElement('input');
  input.id = 'codeRedeemInput';
  input.type = 'text';
  input.placeholder = 'Enter code';
  input.autocomplete = 'off';
  input.style.cssText = 'flex:1;min-width:0;padding:8px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.22);background:#12161a;color:#fff;text-transform:uppercase;font-size:14px;';

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Redeem';
  button.style.cssText = 'padding:8px 18px;border-radius:6px;border:none;background:#3377cc;color:#fff;font-weight:700;cursor:pointer;font-size:14px;';
  button.addEventListener('click', () => {
    redeemCode(input.value);
    input.value = '';
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      redeemCode(input.value);
      input.value = '';
    }
  });

  wrap.appendChild(input);
  wrap.appendChild(button);

  const feedback = document.createElement('div');
  feedback.id = 'codeRedeemFeedback';
  feedback.style.cssText = 'font-size:12px;min-height:14px;margin:0 0 12px;padding:0 2px;';

  garageListEl.parentNode.insertBefore(wrap, garageListEl);
  garageListEl.parentNode.insertBefore(feedback, garageListEl);
}
createCodeRedeemUI();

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
        persistUnlockedTiers();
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
function tryRepairVehicle(){
  const cost=getRepairCost();
  if(cost<=0)return;

  const inRedZone=tornadoes.some(tornado=>{
    return vehicle.position.distanceTo(tornado.group.position)<=tornado.dangerRadius;
  });

  if(inRedZone)return;
  if(coins<cost)return;

  coins-=cost;
  vehicle.health=vehicle.maxHealth;
  updateCoinsUI();
  updateRepairButton();
}

function updateRepairButton(){
  const cost=getRepairCost();
  const repairButton=document.getElementById('repairButton');
  const inRedZone=tornadoes.some(tornado=>{
    return vehicle.position.distanceTo(tornado.group.position)<=tornado.dangerRadius;
  });

  if(cost<=0){
    repairButton.textContent='Vehicle OK';
    repairButton.disabled=true;
    repairButton.style.opacity='1';
  }else{
    repairButton.textContent=`Repair · ${cost}c`;
    repairButton.disabled=coins<cost||inRedZone;
    repairButton.style.opacity=inRedZone?'0.5':'1';
  }
}

const clock = new THREE.Clock();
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

function resolveTreeCollision() {
  const vehicleRadius = 1.3;
  for (const tree of trees) {
    if (tree.userData.flight) continue;
    const treeRadius = tree.userData.trunkRadius || 0.35;
    const dx = vehicle.position.x - tree.position.x;
    const dz = vehicle.position.z - tree.position.z;
    const distance = Math.hypot(dx, dz);
    const minimumDistance = vehicleRadius + treeRadius;
    if (distance >= minimumDistance) continue;
    const normalX = distance > 0.001 ? dx / distance : Math.sin(vehicle.heading || 0);
    const normalZ = distance > 0.001 ? dz / distance : Math.cos(vehicle.heading || 0);
    vehicle.position.x = tree.position.x + normalX * minimumDistance;
    vehicle.position.z = tree.position.z + normalZ * minimumDistance;
    vehicle.velocity = 0;
    vehicle.externalVelocity.x = 0;
    vehicle.externalVelocity.z = 0;
  }
}

function resolveStreetLampCollision() {
  const vehicleRadius = 1.3;
  for (const lamp of streetLamps) {
    if (!lamp.userData.active) continue;
    const lampPosition = lamp.getWorldPosition(new THREE.Vector3());
    const dx = vehicle.position.x - lampPosition.x;
    const dz = vehicle.position.z - lampPosition.z;
    const distance = Math.hypot(dx, dz);
    const minimumDistance = vehicleRadius + lamp.userData.collisionRadius;
    if (distance >= minimumDistance) continue;
    const normalX = distance > 0.001 ? dx / distance : Math.sin(vehicle.heading || 0);
    const normalZ = distance > 0.001 ? dz / distance : Math.cos(vehicle.heading || 0);
    vehicle.position.x = lampPosition.x + normalX * minimumDistance;
    vehicle.position.z = lampPosition.z + normalZ * minimumDistance;
    vehicle.velocity = 0;
    vehicle.externalVelocity.x = 0;
    vehicle.externalVelocity.z = 0;
  }
}
function getEffectiveRepel(tornado) {
  const tier = VEHICLE_TIERS[currentTierIndex];
  const tivUndeployed = currentTierIndex === 3 && tivDeploymentState !== 'deployed';
  if (tivUndeployed) {return TIV_UNDEPLOYED_REPEL[tornado.class.name] || 0;}
  const base = tornado.class.repelByTier?.[currentTierIndex] ?? tornado.class.repel;
  return Math.max(0, base - tier.resistance);
}

function updateVehicle(dt) {
  const previousPosition = vehicle.position.clone();
  const previousHeading = vehicle.heading;
  const tier = VEHICLE_TIERS[currentTierIndex];
  const tivLocked =currentTierIndex === 3 &&tivDeploymentState !== 'retracted';
  const forwardInput = virtualInput.forward;
  const accelerating = keys['KeyW'] || keys['ArrowUp'] || forwardInput > 0.1;
  const braking = keys['KeyS'] || keys['ArrowDown'] || forwardInput < -0.1;
  const keyboardTurn = (keys['KeyA'] || keys['ArrowLeft']) ? 1 : (keys['KeyD'] || keys['ArrowRight']) ? -1 : 0;
  const turn = keyboardTurn || -virtualInput.turn;
  const nearestTornado = tornadoes.reduce((nearest, tornado) => {
  const distance = vehicle.position.distanceTo(tornado.group.position);
  return !nearest || distance < nearest.distance ? { tornado, distance } : nearest;}, null);
  if (currentTierIndex === 1 && chaserDeploymentState !== 'retracted') {
    vehicle.velocity = 0;
    vehicle.externalVelocity.set(0, 0, 0);
    return;
  }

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
  if (!tivLocked) {
  if (accelerating) {
    vehicle.velocity +=tier.acceleration *accelerationScale *dt;
  } else if (braking) {
    vehicle.velocity -=tier.acceleration *1.4 * dt;
  } else {
    const deceleration =tier.deceleration / tier.weight;
    const speedDrop = deceleration * dt;
    vehicle.velocity = Math.sign(vehicle.velocity) *Math.max( 0,Math.abs(vehicle.velocity) - speedDrop
      );
  }
  vehicle.velocity =THREE.MathUtils.clamp(vehicle.velocity,-tier.speed * 0.5,tier.speed
    );
} else {vehicle.velocity = 0;}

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

  if (!tivLocked && Math.abs(vehicle.velocity) > 0.05) {
    vehicle.heading +=turn *tier.turn *dt *Math.sign(vehicle.velocity);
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
  resolveTreeCollision();
  resolveStreetLampCollision();

  tornadoes.forEach((tornado) => {
    const offset = vehicle.position.clone().sub(tornado.group.position); // center -> vehicle
    offset.y = 0;
    const distance = offset.length();
    if (distance < 0.001) return;

    const tivUndeployed=currentTierIndex===3&&tivDeploymentState!=='deployed';
    const effectiveStrength=getEffectiveRepel(tornado);
    const damageRadiusByTier=[1,1,0.75,0.5];
    const nearbyRadiusByTier=[1.5,1.5,1.0,1.0];
    const tierDangerRadius=tornado.dangerRadius*damageRadiusByTier[currentTierIndex];
    const tierNearbyRadius=tornado.dangerRadius*nearbyRadiusByTier[currentTierIndex];
    const inDangerZone=distance<=tierDangerRadius;
    const inNearbyZone=distance>tierDangerRadius&&distance<=tierNearbyRadius;

    if(inDangerZone||inNearbyZone){
        tornado.damageTimer+=dt;
        while(tornado.damageTimer>=TORNADO_DAMAGE_INTERVAL){
            tornado.damageTimer-=TORNADO_DAMAGE_INTERVAL;
            if(tivUndeployed){
                const damage=inDangerZone ? TIV_UNDEPLOYED_DANGER_DAMAGE[tornado.class.name]??0 : TIV_UNDEPLOYED_NEARBY_DAMAGE[tornado.class.name]??0;
                vehicle.health-=damage;
            }else{
                const damageTable=inDangerZone ? tornado.class.damageByTier : tornado.class.nearbyDamageByTier;
                vehicle.health-=damageTable?.[currentTierIndex]??0;
            }
        }
    }else{
        tornado.damageTimer=0;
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

    const redZonePullSpeed=RED_ZONE_PULL_SPEED_BY_CLASS[tornado.class.name]?.[currentTierIndex]||0;
    if(redZonePullSpeed>0&&distance<=tierDangerRadius&&distance>tornado.coreRadius){
        const radialDir=offset.clone().normalize();
        const currentInwardSpeed=-vehicle.externalVelocity.dot(radialDir);
        const speedCorrection=(redZonePullSpeed-currentInwardSpeed)*RED_ZONE_PULL_RESPONSE*dt;
        vehicle.externalVelocity.addScaledVector(radialDir,-speedCorrection);
        const redZoneDeceleration=RED_ZONE_DECELERATION_BY_TIER[currentTierIndex]||0;
        vehicle.velocity=Math.sign(vehicle.velocity)*Math.max(0,Math.abs(vehicle.velocity)-redZoneDeceleration*dt);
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

if (tivLocked) {
  vehicle.position.copy(previousPosition);
  vehicle.heading = previousHeading;
  vehicle.velocity = 0;
  vehicle.externalVelocity.set(0, 0, 0);
}
if (vehicle.health <= 0) {respawnVehicle();}
vehicleGroup.rotation.y =
  vehicle.heading + Math.PI;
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
const _debrisMatrix = new THREE.Matrix4();
const _debrisQuat = new THREE.Quaternion();
const _debrisPos = new THREE.Vector3();
const _debrisScale = new THREE.Vector3(1, 1, 1);

function updateTornadoDebrisSystem(tornado, dt) {
  const sys = tornado.debrisSystem;
  if (!sys) return;
  const strength = tornado.lifecycleStrength;

  for (const d of sys.data) {
    d.height += (strength * 4 + d.riseScale * 3) * dt;
    if (d.height > d.maxHeight) d.height = 0.2; // recycle to bottom
    d.angle += dt * (2.2 / Math.max(0.3, d.massScale)) * tornado.spinDirection;

    const radius = d.radius * (0.7 + 0.3 * strength);
    _debrisPos.set(
      Math.cos(d.angle) * radius,
      d.height,
      Math.sin(d.angle) * radius
    );
    _debrisQuat.setFromEuler(new THREE.Euler(
      tornado.age * d.spinRateX,
      tornado.age * d.spinRateY,
      tornado.age * d.spinRateZ
    ));
    _debrisMatrix.compose(_debrisPos, _debrisQuat, _debrisScale);
    d.mesh.setMatrixAt(d.index, _debrisMatrix);
  }
  for (const m of sys.meshes) m.instanceMatrix.needsUpdate = true;
}
function updateTornadoVisuals(tornado, dt) {
  const bottomFrac = Math.max( 0.9 * (1 - tornado.touchdownProgress),tornado.liftProgress);
  const outerU = tornado.funnel.material.uniforms;
  outerU.uTime.value = tornado.age;
  outerU.uBottomFrac.value = bottomFrac;
  outerU.uSpinDir.value = tornado.spinDirection;
  outerU.uDensity.value = 0.5 + tornado.lifecycleStrength * 0.5;
  outerU.uOpacity.value = 0.5 + tornado.lifecycleStrength * 0.4;
  const dustStrength =THREE.MathUtils.smoothstep(tornado.touchdownProgress,0.45,1) *Math.pow(THREE.MathUtils.clamp(1 - tornado.liftProgress, 0, 1),0.7);
  const rotationSpeed =0.6 +tornado.lifecycleStrength * 1.9 +tornado.class.size * 0.15
  tornado.funnel.rotation.y +=dt * rotationSpeed * tornado.spinDirection;
  if (tornado.tornadoDust) {tornado.tornadoDust.rotation.y +=dt * rotationSpeed * 0.8 * tornado.spinDirection;}
  if (tornado.cloudCluster) {tornado.cloudCluster.rotation.y +=dt * (0.35 + tornado.class.size * 0.2);}
  if (tornado.wallCloud) {tornado.wallCloud.rotation.z +=dt * 0.15 * tornado.spinDirection;}
  const wobbleX =Math.sin(tornado.age * 0.9) * 1.6 +Math.sin( tornado.age * 2.3 + tornado.orbitAngle ) * 0.6;
  const wobbleZ = Math.cos(tornado.age * 0.75) * 1.6 +Math.cos(tornado.age * 2.1 + tornado.orbitAngle) * 0.6;
  tornado.funnel.position.x = wobbleX;
  tornado.funnel.position.z = wobbleZ;
  const funnelUniforms =tornado.funnel.material.uniforms;
  funnelUniforms.uTime.value = tornado.age;
  funnelUniforms.uBottomFrac.value = bottomFrac;
  funnelUniforms.uSpinDir.value = tornado.spinDirection;
  funnelUniforms.uDensity.value = 0.5 + tornado.lifecycleStrength * 0.5;
  if (tornado.tornadoDust) {
    const dustUniforms =tornado.tornadoDust.material.uniforms;
    dustUniforms.uTime.value = tornado.age;
    dustUniforms.uSpinDir.value =tornado.spinDirection;
    dustUniforms.uOpacity.value =dustStrength * 0.55;
    const dustRadiusScale =THREE.MathUtils.lerp(0.35,1,dustStrength);
    tornado.tornadoDust.scale.set(dustRadiusScale,1,dustRadiusScale);
  }
  if (tornado.haze) {
    tornado.haze.material.opacity =0.08 * dustStrength;
    tornado.haze.scale.setScalar(THREE.MathUtils.lerp(0.5, 1, dustStrength ));
  }
}
function updateTornado(dt) {
  tornadoPopulationTimer += dt;
  if (tornadoPopulationTimer >= TORNADO_CHECK_INTERVAL) {
    tornadoPopulationTimer = 0;
    const primaryCount = tornadoes.filter(t => !t.parent).length;
    if (primaryCount === 0) {
      createTornado();
    } else if (primaryCount === 1 && primaryCount < TORNADO_MAX_PRIMARY && Math.random() < TORNADO_EXTRA_SPAWN_CHANCE_1) {
      createTornado();
    } else if (primaryCount === 2 && primaryCount < TORNADO_MAX_PRIMARY && Math.random() < TORNADO_EXTRA_SPAWN_CHANCE_2) {
      createTornado();
    }
  }
  for (let i = tornadoes.length - 1; i >= 0; i--) {
    const tornado = tornadoes[i];
    tornado.age += dt;
    updateTornadoLifecycle(tornado, dt);
    updateTornadoVisuals(tornado, dt);
    updateTornadoDebrisSystem(tornado, dt);
    if (tornado.parent) {
      if (!tornadoes.includes(tornado.parent) || tornado.parent.state === 'removed') {
        tornado.state = 'removed';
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
      if (tornado.directionTimer >= TORNADO_DIRECTION_INTERVAL) {
        tornado.directionTimer = 0;
        if (Math.random() < TORNADO_DIRECTION_CHANCE) tornado.direction.rotateAround(new THREE.Vector2(), (Math.random() * 2 - 1) * MAX_DIRECTION_CHANGE);
      }
    }
    if (!tornado.parent && (Math.abs(tornado.group.position.x) > TORNADO_BOUNDARY || Math.abs(tornado.group.position.z) > TORNADO_BOUNDARY)) {
      disposeObject3D(tornado.group);
      scene.remove(tornado.group);
      tornadoes.splice(i, 1);
      continue;
    }
    if (!tornado.minimapTrail) { tornado.minimapTrail = []; tornado.trailSampleTimer = 0; }
    tornado.trailSampleTimer += dt;
    if (tornado.trailSampleTimer >= TORNADO_TRAIL_SAMPLE_INTERVAL) {
      tornado.trailSampleTimer = 0;
      tornado.minimapTrail.push({ x: tornado.group.position.x, z: tornado.group.position.z, age: 0 });
      if (tornado.minimapTrail.length > TORNADO_TRAIL_MAX_POINTS) tornado.minimapTrail.shift();
    }
    for (let ti = tornado.minimapTrail.length - 1; ti >= 0; ti--) {
      const trailPoint = tornado.minimapTrail[ti];
      trailPoint.age += dt;
      if (trailPoint.age >= TORNADO_TRAIL_MAX_AGE) tornado.minimapTrail.splice(ti, 1);
    }
    if (tornado.speedTimer >= TORNADO_SPEED_INTERVAL) {
      tornado.speedTimer = 0;
      tornado.speed = THREE.MathUtils.clamp(tornado.speed + THREE.MathUtils.randFloat(-3, 3), 3, 5);
    }

    const leanX = Math.sin(tornado.age * 0.55) * 1.4 + Math.sin(tornado.age * 1.7 + tornado.spinDirection) * 0.5;
    const leanZ = Math.cos(tornado.age * 0.48) * 1.4 + Math.cos(tornado.age * 1.5 + tornado.spinDirection) * 0.5;

    if (tornado.subVortices?.length) {
      const isMajorTornado = tornado.class.size >= 1.25;
      const lifecycleFactor = THREE.MathUtils.lerp(0.4, 1, tornado.lifecycleStrength);
      const bottomFrac = Math.max(0.9 * (1 - tornado.touchdownProgress), tornado.liftProgress);

      for (let v = 0; v < tornado.subVortices.length; v++) {
        const vortex = tornado.subVortices[v];
        vortex.angle += dt * vortex.orbitSpeed * tornado.spinDirection;
        const orbitPulse = 1 + Math.sin(tornado.age * 0.8 + vortex.phase) * 0.16;
        const orbitRadius = vortex.radius * orbitPulse;
        const centerX = Math.cos(vortex.angle) * orbitRadius + leanX;
        const centerZ = Math.sin(vortex.angle) * orbitRadius + leanZ;
        const strength = vortex.strength * (0.82 + 0.18 * Math.sin(tornado.age * 1.1 + vortex.phase));

        vortex.funnel.position.x = centerX;
        vortex.funnel.position.z = centerZ;
        vortex.funnel.rotation.y += dt * vortex.spinSpeed * vortex.spinDirectionSelf;

        const funnelScale = THREE.MathUtils.clamp(strength * lifecycleFactor, 0.15, 1.3);
        vortex.funnel.scale.set(funnelScale, 1, funnelScale);

        const u = vortex.funnel.material.uniforms;
        u.uTime.value = tornado.age;
        u.uBottomFrac.value = bottomFrac;
        u.uSpinDir.value = tornado.spinDirection * vortex.spinDirectionSelf;
        u.uDensity.value = 0.4 + tornado.lifecycleStrength * 0.6;
        u.uOpacity.value = (isMajorTornado ? 0.65 : 0.45) * strength * lifecycleFactor;

        vortex.dust.position.set(centerX, 0.08, centerZ);
        vortex.dust.material.opacity = (isMajorTornado ? 0.3 : 0.18) * strength * lifecycleFactor;
        vortex.dust.scale.setScalar((0.95 + strength * 0.65) * lifecycleFactor);
        vortex.dust.rotation.z += dt * vortex.spinSpeed * 0.35 * tornado.spinDirection;
      }
    }

    if (tornado.state === 'removed') {
      disposeObject3D(tornado.group);
      scene.remove(tornado.group);
      tornadoes.splice(i, 1);
    }
  }
}
function updateTornadoLifecycle(tornado, dt) {
  if (tornado.parent) {
    tornado.state = tornado.parent.state;
    tornado.touchdownProgress = tornado.parent.touchdownProgress;
    tornado.liftProgress = tornado.parent.liftProgress;
    tornado.lifecycleStrength = tornado.parent.lifecycleStrength;
    return;
  }

  tornado.stateTimer += dt;

  switch (tornado.state) {
    case 'forming': {const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.formDuration, 0, 1);
      tornado.touchdownProgress =THREE.MathUtils.smoothstep(t, 0, 1) * 0.55;
      if (tornado.stateTimer >= tornado.formDuration) {
        tornado.state = 'touchdown';
        tornado.stateTimer = 0;
      }
      break;
    }

    case 'touchdown': {const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.touchdownDuration, 0, 1);
      tornado.touchdownProgress =0.55 + THREE.MathUtils.smoothstep(t, 0, 1) * 0.45;
      if (tornado.stateTimer >= tornado.touchdownDuration) {
        tornado.state = 'mature';
        tornado.stateTimer = 0;
        tornado.touchdownProgress = 1;
      }
      break;
    }

    case 'mature': {tornado.touchdownProgress = 1;
      if (tornado.stateTimer >= tornado.matureDuration) {
        tornado.state = 'weakening';
        tornado.stateTimer = 0;
      }
      break;
    }

    case 'weakening': {const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.weakenDuration,0,1);
      tornado.touchdownProgress =1 - 0.25 * THREE.MathUtils.smoothstep(t, 0, 1);
      if (tornado.stateTimer >= tornado.weakenDuration) {
        tornado.state = 'lifting';
        tornado.stateTimer = 0;
      }
      break;
    }

    case 'lifting': {const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.liftDuration,0,1);
      tornado.liftProgress = THREE.MathUtils.smoothstep(t, 0, 1) * 0.7;
      if (tornado.stateTimer >= tornado.liftDuration) {
        tornado.state = 'dissipating';
        tornado.stateTimer = 0;
      }
      break;
    }

    case 'dissipating': { const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.dissipateDuration,0,1 );
      tornado.liftProgress =0.7 + THREE.MathUtils.smoothstep(t, 0, 1) * 0.3;
      if (tornado.stateTimer >= tornado.dissipateDuration) {tornado.state = 'removed';}
      break;
    }
  }

  tornado.lifecycleStrength = THREE.MathUtils.clamp(tornado.touchdownProgress * (1 - tornado.liftProgress), 0,1
  );
}

function updateProbes(dt){
  if(probeCooldown>0)probeCooldown-=dt;

  if(probeInventory[activeProbeType]<=0){
    probeStatus.textContent='Buy a probe in shop';
  }else if(probeCooldown>0){
    probeStatus.textContent=`Probe cooldown: ${probeCooldown.toFixed(1)}s`;
  }else{
    probeStatus.textContent='Probe ready';
  }

  for(let i=probeMarkers.length-1;i>=0;i--){
    const p=probeMarkers[i];
    p.lifetime-=dt;

    if(p.lifetime<=0){
      scene.remove(p.mesh);
      probeMarkers.splice(i,1);
      continue;
    }

    const probe=PROBE_TYPES.find(item=>item.id===p.probeType);
    if(p.probeType==='radar'){
      if(tornadoes.length>0){
        const tornado=tornadoes[0];
        const moneyPerSecond=RADAR_MONEY_PER_SECOND;
        p.earnings+=moneyPerSecond*dt;
      
        if(p.earnings>=1){
          const payout=Math.floor(p.earnings);
          coins+=payout;
          p.earnings-=payout;
          updateCoinsUI();
        }
      }

  if(p.mesh.userData.radarGroup){
    p.mesh.userData.radarGroup.rotation.y+=dt*1.8;
  }

  if(p.mesh.userData.statusLight){
    p.blink=(p.blink||0)+dt*4;
    p.mesh.userData.statusLight.material.emissiveIntensity=1.5+Math.sin(p.blink)*1.2;
  }

  if(p.mesh.userData.antennaTip){
    p.mesh.userData.antennaTip.material.emissiveIntensity=1.5+Math.sin(p.blink)*0.6;
  }

  continue;
}

    let activeTornado=null;
    let closestDistance=Infinity;

    for(const tornado of tornadoes){
      if(!tornado||!tornado.group)continue;

      const distance=p.mesh.position.distanceTo(tornado.group.position);

      if(distance<=tornado.outerRadius&&distance<closestDistance){
        activeTornado=tornado;
        closestDistance=distance;
      }
    }

    if(!activeTornado)continue;

    const tornado=activeTornado;
    const moneyPerSecond=(tornado.class.reward*0.1+probe.payout*0.05)*0.75;

    p.earnings+=moneyPerSecond*dt;

    if(p.earnings>=1){
      const payout=Math.floor(p.earnings);
      coins+=payout;
      p.earnings-=payout;
      updateCoinsUI();
    }

    const depth=THREE.MathUtils.clamp(1-closestDistance/tornado.dangerRadius,0,1);
    const baseDamage=PROBE_DAMAGE_BY_CLASS[tornado.class.name]||5;
    const damagePerSecond=baseDamage+depth*baseDamage*2;

    p.hp-=damagePerSecond*dt;

    if(p.hp<=0){
      scene.remove(p.mesh);
      probeMarkers.splice(i,1);
      continue;
    }

    if(p.mesh.userData.sensorRing)p.mesh.userData.sensorRing.rotation.z+=dt*1.5;

    if(p.mesh.userData.antennaTip){
      p.blink=(p.blink||0)+dt*5;
      p.mesh.userData.antennaTip.material.emissiveIntensity=1.5+Math.sin(p.blink)*0.8;
    }

    if(p.mesh.userData.fan)p.mesh.userData.fan.rotation.y+=dt*8;
    if(p.mesh.userData.scanner)p.mesh.userData.scanner.rotation.y+=dt*3;
  }
}
const hudEls={
  coinValue:document.getElementById('coinCount'),
  healthValue:document.getElementById('healthValue'),
  healthFill:document.getElementById('healthFill'),
  speedValue:document.getElementById('speedValue'),
  tornadoTotal:document.getElementById('tornadoTotal'),
  stormDist:document.getElementById('stormDist'),
  radarFill:document.getElementById('radarFill'),
  heading:document.getElementById('headingValue'),
  classCounts:Object.fromEntries(TORNADO_CLASSES.map(tc=>[tc.name,document.getElementById(`${tc.name.toLowerCase()}Count`)]))
};
const hudLast={coin:null,health:null,healthPct:null,speed:null,tornadoTotal:null,stormDist:null,radarPct:null,heading:null,classCounts:{}};
const hudClassCountScratch=Object.fromEntries(TORNADO_CLASSES.map(tc=>[tc.name,0]));
function updateHUD(){
if(hudEls.coinValue&&hudLast.coin!==coins){hudLast.coin=coins;hudEls.coinValue.textContent=coins;}
const healthCeil=Math.ceil(vehicle.health);
if(hudLast.health!==healthCeil){hudLast.health=healthCeil;hudEls.healthValue.textContent=healthCeil;}
const healthPercent=THREE.MathUtils.clamp(vehicle.health/vehicle.maxHealth,0,1)*100;
if(hudLast.healthPct!==healthPercent){hudLast.healthPct=healthPercent;hudEls.healthFill.style.width=`${healthPercent}%`;}
const currentSpeed=Math.abs(vehicle.velocity);
const speedRounded=currentSpeed.toFixed(0);
if(hudLast.speed!==speedRounded){hudLast.speed=speedRounded;hudEls.speedValue.textContent=speedRounded;}
updateSpeedometerNeedle(currentSpeed);
for(const key in hudClassCountScratch)hudClassCountScratch[key]=0;
let nearestTornado=null,nearestDistance=Infinity;
for(let i=0;i<tornadoes.length;i++){
  const tornado=tornadoes[i];
  hudClassCountScratch[tornado.class.name]++;
  const distance=vehicle.position.distanceTo(tornado.group.position);
  if(distance<nearestDistance){nearestDistance=distance;nearestTornado=tornado;}
}
if(hudLast.tornadoTotal!==tornadoes.length){hudLast.tornadoTotal=tornadoes.length;hudEls.tornadoTotal.textContent=tornadoes.length;}
for(const className in hudClassCountScratch){
  const count=hudClassCountScratch[className];
  if(hudLast.classCounts[className]!==count){hudLast.classCounts[className]=count;const el=hudEls.classCounts[className];if(el)el.textContent=count;}
}
const stormDistText=nearestTornado?nearestDistance.toFixed(0):'--';
if(hudLast.stormDist!==stormDistText){hudLast.stormDist=stormDistText;hudEls.stormDist.textContent=stormDistText;}
const pct=nearestTornado?THREE.MathUtils.clamp(1-(nearestDistance-nearestTornado.probeRadius)/60,0,1)*100:0;
if(hudLast.radarPct!==pct){hudLast.radarPct=pct;hudEls.radarFill.style.width=pct+'%';}
if(hudEls.heading){
  const headingText=compassFromHeading(vehicle.heading);
  if(hudLast.heading!==headingText){hudLast.heading=headingText;hudEls.heading.textContent=headingText;}
}
updateRepairButton();
}

function compassFromHeading(heading){
  const dirs=['N','NE','E','SE','S','SW','W','NW'];
  let deg=(heading*180/Math.PI)%360;
  if(deg<0)deg+=360;
  const index=Math.round(deg/45)%8;
  return dirs[index];
}

const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');
const fullMap = document.getElementById('fullMap');
const fullMapCanvas = document.getElementById('fullMapCanvas');
const fullMapClose = document.getElementById('fullMapClose');
const fullMapCtx = fullMapCanvas.getContext('2d');
const MINIMAP_RANGE = 150;
const MINIMAP_COLORS = {EF1: '#8fd6ff',EF2: '#ffd24d',EF3: '#ff9d3d',EF4: '#ff4d4d',EF5: '#ff00ff'};

const STORM_CELL_STOPS = [
  { stop: 0.00, rgb: '255,255,255', alpha: 0.95, label: 'core' },
  { stop: 0.14, rgb: '255,0,255',   alpha: 0.9,  label: null },
  { stop: 0.30, rgb: '255,40,40',   alpha: 0.82, label: 'Vortex' },
  { stop: 0.48, rgb: '255,150,40',  alpha: 0.68, label: 'Subvortex' },
  { stop: 0.64, rgb: '255,210,70',  alpha: 0.55, label: 'Strom' },
  { stop: 0.80, rgb: '60,210,90',   alpha: 0.4,  label: 'Windy' },
  { stop: 1.00, rgb: '70,190,255',  alpha: 0,    label: 'Calm' }
];

function drawStormCellGradient(ctx, x, y, radius) {
  if (radius <= 0) return;
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  for (const s of STORM_CELL_STOPS) gradient.addColorStop(s.stop, `rgba(${s.rgb},${s.alpha})`);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = gradient;
  ctx.fill();
}

const minimapLegend = document.createElement('div');
minimapLegend.id = 'minimapLegend';
minimapLegend.style.cssText = 'position:fixed;display:none;flex-direction:column;align-items:center;background:rgba(10,14,18,0.72);border:1px solid rgba(255,255,255,0.15);border-radius:8px;padding:6px 8px;font-family:sans-serif;color:#e8e8e8;z-index:40;pointer-events:none;';
const minimapLegendTitle = document.createElement('div');
minimapLegendTitle.textContent = 'STORM';
minimapLegendTitle.style.cssText = 'font-weight:700;letter-spacing:1px;margin-bottom:4px;font-size:9px;opacity:0.85;';
minimapLegend.appendChild(minimapLegendTitle);
const minimapLegendRow = document.createElement('div');
minimapLegendRow.style.cssText = 'display:flex;align-items:stretch;gap:5px;';
const minimapLegendCanvas = document.createElement('canvas');
minimapLegendCanvas.width = 14;
minimapLegendCanvas.height = 100;
minimapLegendCanvas.style.cssText = 'border-radius:3px;display:block;';
const minimapLegendLabels = document.createElement('div');
minimapLegendLabels.style.cssText = 'display:flex;flex-direction:column;justify-content:space-between;font-size:9px;line-height:1;';
{
  const lctx = minimapLegendCanvas.getContext('2d');
  const lgrad = lctx.createLinearGradient(0, 0, 0, minimapLegendCanvas.height);
  for (const s of STORM_CELL_STOPS) lgrad.addColorStop(s.stop, `rgb(${s.rgb})`);
  lctx.fillStyle = lgrad;
  lctx.fillRect(0, 0, minimapLegendCanvas.width, minimapLegendCanvas.height);
  for (const s of STORM_CELL_STOPS) {
    if (!s.label) continue;
    const el = document.createElement('div');
    el.textContent = s.label;
    minimapLegendLabels.appendChild(el);
  }
}
minimapLegendRow.appendChild(minimapLegendCanvas);
minimapLegendRow.appendChild(minimapLegendLabels);
minimapLegend.appendChild(minimapLegendRow);
document.body.appendChild(minimapLegend);
let minimapLegendVisible = false;
function positionMinimapLegend() {
  const rect = minimapCanvas.getBoundingClientRect();
  minimapLegend.style.left = `${rect.right + 8}px`;
  minimapLegend.style.top = `${rect.top}px`;
}
window.addEventListener('resize', positionMinimapLegend);
function setMinimapLegendVisible(visible) {
  if (visible === minimapLegendVisible) return;
  minimapLegendVisible = visible;
  if (visible) positionMinimapLegend();
  minimapLegend.style.display = visible ? 'flex' : 'none';
}
const MINIMAP_PERIMETER_STYLES = {
  EF1: { stroke: 'rgba(255,77,77,0.45)', lineWidth: 1 },
  EF2: { stroke: 'rgba(255,77,77,0.5)', lineWidth: 1 },
  EF3: { stroke: 'rgba(255,77,77,0.6)', lineWidth: 1.25 },
  EF4: { stroke: 'rgba(255,77,77,0.85)', lineWidth: 2 },
  EF5: { stroke: 'rgba(255,77,77,0.9)', lineWidth: 2.5 }
};

function getMinimapPerimeterStyle(tornado, scale = 1) {
  const baseStyle = MINIMAP_PERIMETER_STYLES[tornado.class.name] || {stroke: 'rgba(255,255,255,0.6)',lineWidth: 1};
  return {stroke: baseStyle.stroke,lineWidth: Math.max(baseStyle.lineWidth, scale * baseStyle.lineWidth)};
}

function minimapWorldToScreen(x, z, centerX, centerY, scale, headingSin, headingCos) {
  const dx = x - vehicle.position.x;
  const dz = z - vehicle.position.z;
  const localRight = dx * headingCos - dz * headingSin;
  const localForward = dx * headingSin + dz * headingCos;
  return {x: -localRight * scale,y: -localForward * scale,distance: Math.hypot(dx, dz)};
}

function drawMinimapRoads(scale) {
  const roadHalfWidth = ROAD_LAYOUT.halfWidth;
  const sidewalkWidth = ROAD_SIDEWALK_WIDTH * scale;
  const intersectionSize = (ROAD_LAYOUT.halfWidth * 2 + ROAD_SIDEWALK_WIDTH * 2) * scale;
  const crossingWidth = ZEBRA_CROSSING_WIDTH * scale;

  minimapCtx.save();

  for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
    const offset = i * ROAD_LAYOUT.spacing;

    const x = offset * scale;
    const z = offset * scale;
    const halfLength = ROAD_LAYOUT.length * 0.5 * scale;
    const width = roadHalfWidth * 2 * scale;

    minimapCtx.fillStyle = '#8f8b7e';

    minimapCtx.fillRect(
      -halfLength,
      -width / 2 - sidewalkWidth + z,
      ROAD_LAYOUT.length * scale,
      sidewalkWidth
    );

    minimapCtx.fillRect(
      -halfLength,
      width / 2 + z,
      ROAD_LAYOUT.length * scale,
      sidewalkWidth
    );

    minimapCtx.fillRect(
      -width / 2 - sidewalkWidth + x,
      -halfLength,
      sidewalkWidth,
      ROAD_LAYOUT.length * scale
    );

    minimapCtx.fillRect(
      width / 2 + x,
      -halfLength,
      sidewalkWidth,
      ROAD_LAYOUT.length * scale
    );

    minimapCtx.fillStyle = '#34383b';

    minimapCtx.fillRect(
      -halfLength,
      -width / 2 + z,
      ROAD_LAYOUT.length * scale,
      width
    );

    minimapCtx.fillRect(
      -width / 2 + x,
      -halfLength,
      width,
      ROAD_LAYOUT.length * scale
    );

    minimapCtx.strokeStyle = '#7f8588';
    minimapCtx.lineWidth = Math.max(1, scale * 0.45);

    minimapCtx.strokeRect(
      -halfLength,
      -width / 2 + z,
      ROAD_LAYOUT.length * scale,
      width
    );

    minimapCtx.strokeRect(
      -width / 2 + x,
      -halfLength,
      width,
      ROAD_LAYOUT.length * scale
    );

    minimapCtx.strokeStyle = '#d7c979';
    minimapCtx.lineWidth = Math.max(0.7, scale * 0.3);
    minimapCtx.setLineDash([5 * scale, 13 * scale]);

    minimapCtx.beginPath();
    minimapCtx.moveTo(-halfLength, z);
    minimapCtx.lineTo(halfLength, z);
    minimapCtx.stroke();

    minimapCtx.beginPath();
    minimapCtx.moveTo(x, -halfLength);
    minimapCtx.lineTo(x, halfLength);
    minimapCtx.stroke();

    minimapCtx.setLineDash([]);
  }

  for (let xIndex = -ROAD_LAYOUT.count; xIndex <= ROAD_LAYOUT.count; xIndex++) {
    for (let zIndex = -ROAD_LAYOUT.count; zIndex <= ROAD_LAYOUT.count; zIndex++) {
      const x = xIndex * ROAD_LAYOUT.spacing * scale;
      const z = zIndex * ROAD_LAYOUT.spacing * scale;

      minimapCtx.fillStyle = '#3c4145';
      minimapCtx.fillRect(
        x - intersectionSize / 2,
        z - intersectionSize / 2,
        intersectionSize,
        intersectionSize
      );

      minimapCtx.fillStyle = '#e8e5d8';
      const stripeWidth = Math.max(0.8, 0.42 * scale);
      const stripeGap = Math.max(1, 0.55 * scale);
      const crossingLength = (ROAD_LAYOUT.halfWidth * 2 + 0.9) * scale;
      const approachOffset = intersectionSize / 2 + crossingWidth / 2;

      for (const direction of [
        { x: 0, z: -approachOffset, horizontal: true },
        { x: 0, z: approachOffset, horizontal: true },
        { x: -approachOffset, z: 0, horizontal: false },
        { x: approachOffset, z: 0, horizontal: false }
      ]) {
        for (let offset = -crossingLength / 2; offset <= crossingLength / 2; offset += stripeWidth + stripeGap) {
          minimapCtx.fillRect(
            x + direction.x + (direction.horizontal ? offset - stripeWidth / 2 : -crossingWidth / 2),
            z + direction.z + (direction.horizontal ? -crossingWidth / 2 : offset - stripeWidth / 2),
            direction.horizontal ? stripeWidth : crossingWidth,
            direction.horizontal ? crossingWidth : stripeWidth
          );
        }
      }
    }
  }

  minimapCtx.restore();
}

function drawMinimapBuildings(scale, centerX, centerY, headingSin, headingCos) {
  structures.forEach((structure) => {
    if (structure.type !== 'building' || structure.destroyed || !structure.object) return;

    const pos = structure.object.position;
    const point = minimapWorldToScreen(
      pos.x,
      pos.z,
      centerX,
      centerY,
      scale,
      headingSin,
      headingCos
    );

    if (point.distance > MINIMAP_RANGE + 20) return;

    const dims = structure.object.userData.dimensions;

    let size = 4;

    if (dims) {
      size = THREE.MathUtils.clamp(
        Math.max(dims.width || 8, dims.depth || 8) * scale * 0.65,
        3,
        8
      );
    }

    minimapCtx.save();
    minimapCtx.translate(point.x, point.y);
    minimapCtx.rotate(-vehicle.heading + (structure.object.rotation?.y || 0));

    minimapCtx.fillStyle = '#c7b08a';
    minimapCtx.strokeStyle = '#6d6252';
    minimapCtx.lineWidth = 1;

    if (dims) {
      const w = THREE.MathUtils.clamp((dims.width || 8) * scale, 4, 12);
      const h = THREE.MathUtils.clamp((dims.depth || 8) * scale, 4, 12);

      minimapCtx.fillRect(-w / 2, -h / 2, w, h);
      minimapCtx.strokeRect(-w / 2, -h / 2, w, h);
    } else {
      minimapCtx.fillRect(-size / 2, -size / 2, size, size);
      minimapCtx.strokeRect(-size / 2, -size / 2, size, size);
    }

    minimapCtx.restore();
  });
}

function drawMinimapTrees(scale, centerX, centerY, headingSin, headingCos) {
  for (let i = 0; i < trees.length; i++) {
    const tree = trees[i];

    if (!tree || !tree.position || tree.userData?.flight) continue;

    const point = minimapWorldToScreen(
      tree.position.x,
      tree.position.z,
      centerX,
      centerY,
      scale,
      headingSin,
      headingCos
    );

    if (point.distance > MINIMAP_RANGE) continue;

    minimapCtx.beginPath();
    minimapCtx.arc(
      point.x,
      point.y,
      2.2,
      0,
      Math.PI * 2
    );

    minimapCtx.fillStyle = '#3f8f4d';
    minimapCtx.fill();

    minimapCtx.strokeStyle = '#1d5427';
    minimapCtx.lineWidth = 0.6;
    minimapCtx.stroke();
  }
}

function drawMinimapProbes(scale, centerX, centerY, headingSin, headingCos) {
  probeMarkers.forEach((probe) => {
    if (!probe.mesh) return;
    const pos = probe.mesh.position;
    const point = minimapWorldToScreen(pos.x,pos.z,centerX,centerY,scale,headingSin,headingCos);
    if (point.distance > MINIMAP_RANGE) return;
    minimapCtx.beginPath();
    minimapCtx.arc(point.x, point.y, 2.5, 0, Math.PI * 2);
    minimapCtx.fillStyle = '#ffffff';
    minimapCtx.fill();
    minimapCtx.strokeStyle = '#63d8ff';
    minimapCtx.lineWidth = 1;
    minimapCtx.stroke();
  });
}

function drawMinimapTornadoes(scale, centerX, centerY, headingSin, headingCos) {
  tornadoes.forEach((tornado) => {
    const point = minimapWorldToScreen(tornado.group.position.x,tornado.group.position.z,centerX,centerY,scale,headingSin,headingCos);
    if (point.distance > MINIMAP_RANGE + tornado.dangerRadius) return;
    const color = MINIMAP_COLORS[tornado.class.name] || '#ffffff';
    minimapCtx.beginPath();
    minimapCtx.arc(point.x,point.y,tornado.dangerRadius * scale,0,Math.PI * 2);
    const perimeterStyle = getMinimapPerimeterStyle(tornado);
    minimapCtx.strokeStyle = perimeterStyle.stroke;
    minimapCtx.lineWidth = perimeterStyle.lineWidth;
    minimapCtx.stroke();
    drawTornadoDirectionIndicator(tornado,p,tornado.dangerRadius * scale,headingSin,headingCos);
    if (point.distance <= MINIMAP_RANGE) {
      minimapCtx.beginPath();
      minimapCtx.arc(point.x,point.y,3 + tornado.class.size * 1.2,0,Math.PI * 2);
      minimapCtx.fillStyle = color;
      minimapCtx.fill();
    }
  });
}
function drawTornadoDirectionIndicator(tornado,point,radius,headingSin,headingCos) {
  const direction = tornado.direction;
  if (!direction) return;
  const dx = direction.x;
  const dz = direction.y;
  const length = Math.hypot(dx, dz);
  if (length < 0.001) return;
  const vx = dx / length;
  const vz = dz / length;
  const localRight =vx * headingCos -vz * headingSin;
  const localForward = vx * headingSin + vz * headingCos;
  const dirX = -localRight;
  const dirY = -localForward;
  const dirLength = Math.hypot(dirX, dirY);
  if (dirLength < 0.001) return;
  const nx = dirX / dirLength;
  const ny = dirY / dirLength;
  const tipX = point.x + nx * radius;
  const tipY = point.y + ny * radius;
  const triangleLength = 8;
  const triangleWidth = 5;
  const baseX = tipX - nx * triangleLength;
  const baseY = tipY - ny * triangleLength;
  const px = -ny;
  const py = nx;
  minimapCtx.beginPath();
  minimapCtx.moveTo(tipX, tipY);
  minimapCtx.lineTo(baseX + px * triangleWidth,baseY + py * triangleWidth);
  minimapCtx.lineTo(baseX - px * triangleWidth,baseY - py * triangleWidth);
  minimapCtx.closePath();
  minimapCtx.fillStyle = '#ffffff';
  minimapCtx.fill();
}
function drawFullMapTornadoDirectionIndicator(tornado,x,y,radius) {
  const direction = tornado.direction;
  if (!direction) return;
  const dx = direction.x;
  const dz = direction.y;
  const length = Math.hypot(dx, dz);
  if (length < 0.001) return;
  const vx = dx / length;
  const vz = dz / length;
  const dirX = -vx;
  const dirY = -vz;
  const dirLength = Math.hypot(dirX, dirY);
  if (dirLength < 0.001) return;
  const nx = dirX / dirLength;
  const ny = dirY / dirLength;
  const tipX = x + nx * radius;
  const tipY = y + ny * radius;
  const triangleLength = 10;
  const triangleWidth = 6;
  const baseX = tipX - nx * triangleLength;
  const baseY = tipY - ny * triangleLength;
  const px = -ny;
  const py = nx;
  fullMapCtx.beginPath();
  fullMapCtx.moveTo(tipX, tipY);
  fullMapCtx.lineTo(baseX + px * triangleWidth,baseY + py * triangleWidth);
  fullMapCtx.lineTo( baseX - px * triangleWidth, baseY - py * triangleWidth);
  fullMapCtx.closePath();
  fullMapCtx.fillStyle = '#ffffff';
  fullMapCtx.fill();
}
function updateMinimap() {
  const width = minimapCanvas.width;
  const height = minimapCanvas.height;
  const mapSize = Math.min(width, height);
  const scale = mapSize / (MINIMAP_RANGE * 2);
  const centerX = width / 2;
  const centerY = height / 2;

  minimapCtx.clearRect(0, 0, width, height);

  minimapCtx.save();
  minimapCtx.beginPath();
  minimapCtx.arc(centerX, centerY, mapSize / 2, 0, Math.PI * 2);
  minimapCtx.clip();

  minimapCtx.fillStyle = '#182b25';
  minimapCtx.fillRect(0, 0, width, height);

  const headingSin = Math.sin(vehicle.heading);
  const headingCos = Math.cos(vehicle.heading);

  const worldToLocal = (x, z) => {
    const dx = x - vehicle.position.x;
    const dz = z - vehicle.position.z;

    const localRight = dx * headingCos - dz * headingSin;
    const localForward = dx * headingSin + dz * headingCos;

    return {
      x: centerX - localRight * scale,
      y: centerY - localForward * scale
    };
  };

  structures.forEach((structure) => {
    if (structure.type !== 'building' || structure.destroyed) return;

    const pos = structure.object.position;
    const dx = pos.x - vehicle.position.x;
    const dz = pos.z - vehicle.position.z;

    if (Math.hypot(dx, dz) > MINIMAP_RANGE + 20) return;

    const p = worldToLocal(pos.x, pos.z);
    const dims = structure.object.userData?.dimensions;

    const w = Math.max(3, Math.min(10, (dims?.width || 8) * scale));
    const h = Math.max(3, Math.min(10, (dims?.depth || 8) * scale));

    minimapCtx.save();
    minimapCtx.translate(p.x, p.y);
    minimapCtx.rotate(-vehicle.heading + (structure.object.rotation?.y || 0));

    minimapCtx.fillStyle = '#77736b';
    minimapCtx.fillRect(-w / 2, -h / 2, w, h);

    minimapCtx.restore();
  });

  trees.forEach((tree) => {
    if (!tree || tree.userData?.flight) return;

    const dx = tree.position.x - vehicle.position.x;
    const dz = tree.position.z - vehicle.position.z;

    if (Math.hypot(dx, dz) > MINIMAP_RANGE) return;

    const p = worldToLocal(tree.position.x, tree.position.z);

    minimapCtx.beginPath();
    minimapCtx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
    minimapCtx.fillStyle = '#3d8c55';
    minimapCtx.fill();
  });

  for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
    const offset = i * ROAD_LAYOUT.spacing;
    const roadWidth = Math.max(3, ROAD_LAYOUT.halfWidth * 2 * scale);
    const sidewalkWidth = Math.max(1, ROAD_SIDEWALK_WIDTH * scale);

    const horizontalStart = worldToLocal(
      -ROAD_LAYOUT.length / 2,
      offset
    );

    const horizontalEnd = worldToLocal(
      ROAD_LAYOUT.length / 2,
      offset
    );

    minimapCtx.beginPath();
    minimapCtx.moveTo(horizontalStart.x, horizontalStart.y);
    minimapCtx.lineTo(horizontalEnd.x, horizontalEnd.y);
    minimapCtx.strokeStyle = '#8f8b7e';
    minimapCtx.lineWidth = roadWidth + sidewalkWidth * 2;
    minimapCtx.stroke();

    minimapCtx.beginPath();
    minimapCtx.moveTo(horizontalStart.x, horizontalStart.y);
    minimapCtx.lineTo(horizontalEnd.x, horizontalEnd.y);
    minimapCtx.strokeStyle = '#3c4145';
    minimapCtx.lineWidth = roadWidth;
    minimapCtx.stroke();

    const verticalStart = worldToLocal(
      offset,
      -ROAD_LAYOUT.length / 2
    );

    const verticalEnd = worldToLocal(
      offset,
      ROAD_LAYOUT.length / 2
    );

    minimapCtx.beginPath();
    minimapCtx.moveTo(verticalStart.x, verticalStart.y);
    minimapCtx.lineTo(verticalEnd.x, verticalEnd.y);
    minimapCtx.strokeStyle = '#8f8b7e';
    minimapCtx.lineWidth = roadWidth + sidewalkWidth * 2;
    minimapCtx.stroke();

    minimapCtx.beginPath();
    minimapCtx.moveTo(verticalStart.x, verticalStart.y);
    minimapCtx.lineTo(verticalEnd.x, verticalEnd.y);
    minimapCtx.strokeStyle = '#3c4145';
    minimapCtx.lineWidth = roadWidth;
    minimapCtx.stroke();
  }

  let anyTornadoOnMinimap = false;
  tornadoes.forEach((tornado) => {
  const dx = tornado.group.position.x - vehicle.position.x;
  const dz = tornado.group.position.z - vehicle.position.z;
  const distance = Math.hypot(dx, dz);

  if (distance > MINIMAP_RANGE + tornado.outerRadius) return;
  anyTornadoOnMinimap = true;

  const p = worldToLocal(
    tornado.group.position.x,
    tornado.group.position.z
  );

  const color = MINIMAP_COLORS[tornado.class.name] || '#ffffff';

  const tornadoRadius = tornado.dangerRadius * scale;
  const stormCellRadius = tornado.outerRadius * scale;

  if (tornado.minimapTrail) {
    for (const trailPoint of tornado.minimapTrail) {
      const fadeFrac = 1 - trailPoint.age / TORNADO_TRAIL_MAX_AGE;
      if (fadeFrac <= 0) continue;
      const tdx = trailPoint.x - vehicle.position.x;
      const tdz = trailPoint.z - vehicle.position.z;
      if (Math.hypot(tdx, tdz) > MINIMAP_RANGE + tornado.outerRadius) continue;
      const tp = worldToLocal(trailPoint.x, trailPoint.z);
      minimapCtx.save();
      minimapCtx.globalAlpha = fadeFrac * 0.85;
      drawStormCellGradient(minimapCtx, tp.x, tp.y, stormCellRadius * (0.6 + 0.4 * fadeFrac));
      minimapCtx.restore();
    }
  }

  drawStormCellGradient(minimapCtx, p.x, p.y, stormCellRadius);

  minimapCtx.beginPath();

  minimapCtx.arc(
    p.x,
    p.y,
    tornadoRadius,
    0,
    Math.PI * 2
  );

  const perimeterStyle = getMinimapPerimeterStyle(tornado);

  minimapCtx.strokeStyle = perimeterStyle.stroke;
  minimapCtx.lineWidth = perimeterStyle.lineWidth;
  minimapCtx.stroke();

  // Direction indicator
  drawTornadoDirectionIndicator(
    tornado,
    p,
    tornadoRadius,
    headingSin,
    headingCos
  );

  if (distance <= MINIMAP_RANGE) {
    minimapCtx.beginPath();

    minimapCtx.arc(
      p.x,
      p.y,
      3 + tornado.class.size * 1.2,
      0,
      Math.PI * 2
    );

    minimapCtx.fillStyle = color;
    minimapCtx.fill();
  }
});
  setMinimapLegendVisible(anyTornadoOnMinimap);

  minimapCtx.save();
minimapCtx.translate(centerX, centerY);

minimapCtx.beginPath();
minimapCtx.moveTo(0, -8);
minimapCtx.lineTo(5, 6);
minimapCtx.lineTo(0, 3);
minimapCtx.lineTo(-5, 6);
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
  const scale = Math.min(width, height) / groundSize;
  const worldToFullMap = (x, z) => ({x: centerX - x * scale,y: centerY - z * scale});
  fullMapCtx.clearRect(0, 0, width, height);
  fullMapCtx.fillStyle = '#182b25';
  fullMapCtx.fillRect(0, 0, width, height);

  // Grid
  for (let world = -TORNADO_BOUNDARY;world <= TORNADO_BOUNDARY;world += 100) {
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

  structures.forEach((structure) => {
    if (structure.type !== 'building' || structure.destroyed || !structure.object) return;
    const pos = structure.object.position;
    const point = worldToFullMap(pos.x, pos.z);
    const dims = structure.object.userData?.dimensions;
    const buildingWidth = Math.max(3, (dims?.width || 8) * scale);
    const buildingDepth = Math.max(3, (dims?.depth || 8) * scale);
    fullMapCtx.save();
    fullMapCtx.translate(point.x, point.y);
    fullMapCtx.rotate(-(structure.object.rotation?.y || 0));
    fullMapCtx.fillStyle = '#77736b';
    fullMapCtx.strokeStyle = '#4f4a43';
    fullMapCtx.lineWidth = 1;
    fullMapCtx.fillRect(
      -buildingWidth / 2,
      -buildingDepth / 2,
      buildingWidth,
      buildingDepth
    );
    fullMapCtx.strokeRect(
      -buildingWidth / 2,
      -buildingDepth / 2,
      buildingWidth,
      buildingDepth
    );

    fullMapCtx.restore();
  });

  trees.forEach((tree) => {
    if (!tree || tree.userData?.flight) return;
    const point = worldToFullMap(tree.position.x, tree.position.z);
    fullMapCtx.beginPath();
    fullMapCtx.arc(point.x, point.y, 2, 0, Math.PI * 2);
    fullMapCtx.fillStyle = '#3d8c55';
    fullMapCtx.fill();
    fullMapCtx.strokeStyle = '#1d5427';
    fullMapCtx.lineWidth = 0.6;
    fullMapCtx.stroke();
  });

  for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
    const offset = i * ROAD_LAYOUT.spacing;
    const roadStart = -ROAD_LAYOUT.length / 2;
    const roadEnd = ROAD_LAYOUT.length / 2;
    const roadWidth = Math.max(4, ROAD_LAYOUT.halfWidth * 2 * scale);
    const sidewalkWidth = Math.max(1, ROAD_SIDEWALK_WIDTH * scale);
    const horizontalStart = worldToFullMap(roadStart, offset);
    const horizontalEnd = worldToFullMap(roadEnd, offset);
    const verticalStart = worldToFullMap(offset, roadStart);
    const verticalEnd = worldToFullMap(offset, roadEnd);

    fullMapCtx.strokeStyle = '#8f8b7e';
    fullMapCtx.lineWidth = roadWidth + sidewalkWidth * 2;
    fullMapCtx.lineCap = 'butt';

    fullMapCtx.beginPath();
    fullMapCtx.moveTo(horizontalStart.x, horizontalStart.y);
    fullMapCtx.lineTo(horizontalEnd.x, horizontalEnd.y);
    fullMapCtx.stroke();

    fullMapCtx.beginPath();
    fullMapCtx.moveTo(verticalStart.x, verticalStart.y);
    fullMapCtx.lineTo(verticalEnd.x, verticalEnd.y);
    fullMapCtx.stroke();

    fullMapCtx.strokeStyle = '#3c4145';
    fullMapCtx.lineWidth = roadWidth;
    fullMapCtx.lineCap = 'butt';

    fullMapCtx.beginPath();
    fullMapCtx.moveTo(horizontalStart.x, horizontalStart.y);
    fullMapCtx.lineTo(horizontalEnd.x, horizontalEnd.y);
    fullMapCtx.stroke();

    fullMapCtx.beginPath();
    fullMapCtx.moveTo(verticalStart.x, verticalStart.y);
    fullMapCtx.lineTo(verticalEnd.x, verticalEnd.y);
    fullMapCtx.stroke();

    fullMapCtx.strokeStyle = '#7f8588';
    fullMapCtx.lineWidth = 1;

    fullMapCtx.beginPath();
    fullMapCtx.moveTo(horizontalStart.x, horizontalStart.y - roadWidth / 2);
    fullMapCtx.lineTo(horizontalEnd.x, horizontalEnd.y - roadWidth / 2);
    fullMapCtx.moveTo(horizontalStart.x, horizontalStart.y + roadWidth / 2);
    fullMapCtx.lineTo(horizontalEnd.x, horizontalEnd.y + roadWidth / 2);
    fullMapCtx.moveTo(verticalStart.x - roadWidth / 2, verticalStart.y);
    fullMapCtx.lineTo(verticalEnd.x - roadWidth / 2, verticalEnd.y);
    fullMapCtx.moveTo(verticalStart.x + roadWidth / 2, verticalStart.y);
    fullMapCtx.lineTo(verticalEnd.x + roadWidth / 2, verticalEnd.y);
    fullMapCtx.stroke();

    fullMapCtx.strokeStyle = '#d7c979';
    fullMapCtx.lineWidth = 1;
    fullMapCtx.setLineDash([5, 9]);

    fullMapCtx.beginPath();
    fullMapCtx.moveTo(horizontalStart.x, horizontalStart.y);
    fullMapCtx.lineTo(horizontalEnd.x, horizontalEnd.y);
    fullMapCtx.moveTo(verticalStart.x, verticalStart.y);
    fullMapCtx.lineTo(verticalEnd.x, verticalEnd.y);
    fullMapCtx.stroke();
    fullMapCtx.setLineDash([]);
  }

  probeMarkers.forEach((probe) => {
    if (!probe.mesh) return;

    const point = worldToFullMap(probe.mesh.position.x, probe.mesh.position.z);

    fullMapCtx.beginPath();
    fullMapCtx.arc(point.x, point.y, 3, 0, Math.PI * 2);
    fullMapCtx.fillStyle = '#ffffff';
    fullMapCtx.fill();

    fullMapCtx.strokeStyle = '#63d8ff';
    fullMapCtx.lineWidth = 1.25;
    fullMapCtx.stroke();
  });

  tornadoes.forEach((tornado) => {
  const { x, y } = worldToFullMap(
    tornado.group.position.x,
    tornado.group.position.z
  );

  const color = MINIMAP_COLORS[tornado.class.name] || '#ffffff';
  const tornadoRadius = tornado.dangerRadius * scale;
  const stormCellRadius = tornado.outerRadius * scale;

  if (tornado.minimapTrail) {
    for (const trailPoint of tornado.minimapTrail) {
      const fadeFrac = 1 - trailPoint.age / TORNADO_TRAIL_MAX_AGE;
      if (fadeFrac <= 0) continue;
      const tp = worldToFullMap(trailPoint.x, trailPoint.z);
      fullMapCtx.save();
      fullMapCtx.globalAlpha = fadeFrac * 0.85;
      drawStormCellGradient(fullMapCtx, tp.x, tp.y, stormCellRadius * (0.6 + 0.4 * fadeFrac));
      fullMapCtx.restore();
    }
  }

  drawStormCellGradient(fullMapCtx, x, y, stormCellRadius);

  // Tornado danger perimeter
  fullMapCtx.beginPath();
  fullMapCtx.arc(
    x,
    y,
    tornadoRadius,
    0,
    Math.PI * 2
  );

  const perimeterStyle = getMinimapPerimeterStyle(tornado, 2);

  fullMapCtx.strokeStyle = perimeterStyle.stroke;
  fullMapCtx.lineWidth = perimeterStyle.lineWidth;
  fullMapCtx.stroke();

  // Movement direction arrow
  drawFullMapTornadoDirectionIndicator(
    tornado,
    x,
    y,
    tornadoRadius
  );

  // Tornado center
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

  const player = worldToFullMap(vehicle.position.x, vehicle.position.z);

  fullMapCtx.beginPath();
  fullMapCtx.arc(player.x,player.y,5,0,Math.PI * 2);
  fullMapCtx.fillStyle = '#4dff88';
  fullMapCtx.fill();

  fullMapCtx.strokeStyle = 'rgba(127, 208, 255, 0.45)';
  fullMapCtx.lineWidth = 2;
  fullMapCtx.strokeRect(0, 0, width, height);
}
function toggleFullMap() {
  const isHidden = fullMap.classList.toggle('hidden');
  if (!isHidden) drawFullMap();
}

minimapCanvas.addEventListener('click', toggleFullMap);
fullMapClose.addEventListener('click', (event) => {event.stopPropagation();fullMap.classList.add('hidden');});
fullMap.addEventListener('click', (event) => {if (event.target === fullMap) fullMap.classList.add('hidden');});
window.addEventListener('keydown', (event) => {if (event.code === 'Escape') fullMap.classList.add('hidden');});
const cameraBasePosition = new THREE.Vector3();
const cameraShakeOffset = new THREE.Vector3();

function updateCamera(dt) {
  const cameraAngle = vehicle.heading + cameraYaw;
  const cameraDistance = 13;
  const horizontalDistance =Math.cos(cameraPitch) * cameraDistance;
  const camOffset = new THREE.Vector3(-Math.sin(cameraAngle) * horizontalDistance,4 + Math.sin(cameraPitch) * cameraDistance,-Math.cos(cameraAngle) * horizontalDistance);
  const desired = vehicle.position.clone().add(camOffset);
  const followSpeed = 1 - Math.exp(-8 * dt);
  cameraBasePosition.lerp(desired, followSpeed);
  let shakeAmount = 0;
  tornadoes.forEach((tornado) => {
    const offset = vehicle.position.clone().sub(tornado.group.position);
    offset.y = 0;
    const distance = offset.length();
    const isViolentTornado =tornado.class.name === 'EF4' ||tornado.class.name === 'EF5';
    const tierDangerRadius =tornado.dangerRadius *DANGER_RADIUS_BY_TIER[currentTierIndex];
    const shakeRadius = isViolentTornado? (tornado.probeRadius + tierDangerRadius) / 2: tierDangerRadius;
    if (distance < shakeRadius) {
      const proximity =1 - distance / shakeRadius;
      const coreProximity =THREE.MathUtils.clamp(1 -distance /Math.max(tornado.coreRadius, 0.001),0,1);
      const classShake =SCREEN_SHAKE_BY_CLASS[tornado.class.name] || 0;
      const coreBoost = isViolentTornado ? 1 +SCREEN_SHAKE_CORE_BOOST *coreProximity *coreProximity: 1;
      shakeAmount = Math.max(shakeAmount,proximity * classShake * coreBoost);
    }
  });
  cameraShakeOffset.set(0, 0, 0);

  if (shakeAmount > 0) {
    const shake =SCREEN_SHAKE_STRENGTH *Math.min(shakeAmount, 1);
    cameraShakeOffset.set(
      THREE.MathUtils.randFloatSpread(shake),
      THREE.MathUtils.randFloatSpread(shake),
      THREE.MathUtils.randFloatSpread(shake)
    );
  }

  camera.position.copy(cameraBasePosition);
  camera.position.add(cameraShakeOffset);
  camera.lookAt(vehicle.position.x,vehicle.position.y + 1,vehicle.position.z);
}

const TREE_RENDER_DISTANCE=200;
const TREE_RENDER_DISTANCE_SQ=TREE_RENDER_DISTANCE*TREE_RENDER_DISTANCE;
const BUILDING_LOD_DISTANCE=200;
const BUILDING_LOD_FAR_DISTANCE=300;
const BUILDING_LOD_DISTANCE_SQ=BUILDING_LOD_DISTANCE*BUILDING_LOD_DISTANCE;
const BUILDING_LOD_FAR_DISTANCE_SQ=BUILDING_LOD_FAR_DISTANCE*BUILDING_LOD_FAR_DISTANCE;
const STREETLIGHT_RENDER_DISTANCE=200;
const STREETLIGHT_RENDER_DISTANCE_SQ=STREETLIGHT_RENDER_DISTANCE*STREETLIGHT_RENDER_DISTANCE;

function updateBuildingLOD(){
  const cameraPosition=vehicleGroup.position;
  for(const structure of structures){
    if(structure.type!=='building'||structure.destroyed)continue;
    const building=structure.object;
    const details=building.userData.lodDetails;
    const farDetails=building.userData.lodFarDetails;
    if(!details&&!farDetails)continue;
    const distanceSq=building.position.distanceToSquared(cameraPosition);
    const showDetails=distanceSq<=BUILDING_LOD_DISTANCE_SQ;
    const showFarDetails=distanceSq<=BUILDING_LOD_FAR_DISTANCE_SQ;
    if(details){
      for(const object of details)object.visible=showDetails;
    }
    if(farDetails){
      for(const object of farDetails)object.visible=showFarDetails;
    }
  }
}

const speedoEls={needle:document.getElementById("speedoNeedle"),max:document.getElementById("speedMax")};
let speedoLastAngle=null;
function updateSpeedometerNeedle(speed){
  if(!speedoEls.needle)return;
  const max = Number(speedoEls.max?.textContent) || 25;
  const value = Math.max(0,Math.min(Number(speed)||0,max));
  const ratio = value / max;
  const angle = -60 + ratio * 120;
  if(speedoLastAngle===angle)return;
  speedoLastAngle=angle;
  speedoEls.needle.style.transform = `translateX(-50%) rotate(${angle}deg)`;
}

let cachedRadarDishGroup=null;
function getRadarDishGroup(){
  if(!cachedRadarDishGroup||!cachedRadarDishGroup.parent){
    cachedRadarDishGroup=vehicleGroup.getObjectByName("radarDishGroup")||null;
  }
  return cachedRadarDishGroup;
}

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);

  if (currentTierIndex === 1 && chaserDeploymentState === 'deployed' && tornadoes.length > 0) {
    chaserPassiveTimer += dt;
    if (chaserPassiveTimer >= 1.0) {
      const secondsPassed = Math.floor(chaserPassiveTimer);
      coins += secondsPassed * 40;
      chaserPassiveTimer -= secondsPassed;
      updateCoinsUI();
    }
  } else {
    chaserPassiveTimer = 0;
  }
  if (currentTierIndex === 3 && tivDeploymentState === 'deployed') {
    const inRange = tornadoes.some(t => vehicle.position.distanceTo(t.group.position) <= t.outerRadius);
    if (inRange) {
      tivPassiveTimer += dt;
      if (tivPassiveTimer >= 1.0) {
        const secondsPassed = Math.floor(tivPassiveTimer);
        coins += secondsPassed * 75;
        tivPassiveTimer -= secondsPassed;
        updateCoinsUI();
      }
    }
  } else {
    tivPassiveTimer = 0;
  }

  const radar = getRadarDishGroup();
  if (radar && currentTierIndex === 1 && chaserDeploymentState === 'deployed') {radar.rotation.y += 0.03;}
  updateTIVDeployment(dt);
  updateChaserDeployment(dt);
  updateVehicle(dt);
  updateRoadTireSuspension(dt);
  updateVehicleSmoke(dt);
  updateTornado(dt);
  updateStructures(dt);
  updateBuildingLOD();
  updateStreetLamps(dt);
  updateLargeDebris(dt);
  updateVegetation(dt);
  updateRain(dt);
  updateDayNightCycle(dt);
  updateWeather(dt);
  updateProbes(dt);
  uiUpdateAccumulator += dt;
  if (uiUpdateAccumulator >= UI_UPDATE_INTERVAL) {
    uiUpdateAccumulator = 0;
    updateHUD();
    updateMinimap();
  }
  if (!fullMap.classList.contains('hidden')) {drawFullMap();}
  updateCamera(dt);
  composer.render();
}
const UI_UPDATE_INTERVAL = 1 / 30;
let uiUpdateAccumulator = 0;
animate();