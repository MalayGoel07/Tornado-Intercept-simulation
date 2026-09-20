import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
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
const rainAudio = new Audio('rain.wav');
rainAudio.loop = true;
rainAudio.volume = 0.2;
const tornadoAudio = new Audio('tornado.mp3');
tornadoAudio.loop = true;
tornadoAudio.volume = 0;
const tornadoSpawnAlert = 'alert.mp3';
const thunderAudioSources = ['t1.wav', 'close-t2.wav'];
const TORNADO_AUDIO_RANGE = 100;
let audioUnlocked = sessionStorage.getItem("gameStarted") === "true";
let rainAmount = 0;
let rainTarget = 0;
const ignitionSound = new Audio('car_ignition.wav');
ignitionSound.volume = 0.7;
const drivingSound = new Audio('car_driving.wav');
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
const originalHemiSky = 0xa7c5e6;
const originalHemiGround = 0x26301e;
const hemiLight = new THREE.HemisphereLight(originalHemiSky, originalHemiGround, 1.1);
scene.add(hemiLight);
scene.add(new THREE.AmbientLight(0x687b9c, 0.25));
const sun = new THREE.DirectionalLight(0xffe6bd, 2.2);
sun.position.set(60, 100, 40);
sun.castShadow = true;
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
const rimLight = new THREE.DirectionalLight(0x6ca9ff, 0.8);
rimLight.position.set(-70, 35, -80);
scene.add(rimLight);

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
const HOUSE_CAP = 50;
const HOUSE_RESPAWN_INTERVAL = 60;
const ROAD_LAYOUT = { count: 3, spacing: 75, length: 700, halfWidth: 4.25 };
const ROAD_SIDEWALK_WIDTH = 1.25;
const ZEBRA_CROSSING_WIDTH = 2.5;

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

function addStreetLamp(road, position, side, isHorizontal) {
  const lamp = new THREE.Group();
  lamp.position.copy(position);
  if (!isHorizontal) lamp.rotation.y = Math.PI / 2;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 7, 10), lampPoleMaterial);
  pole.position.y = 3.5;
  pole.castShadow = false;
  lamp.add(pole);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.35), lampPoleMaterial);
  arm.position.set(0, 6.75, -side * 0.65);
  lamp.add(arm);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.32), lampPoleMaterial);
  head.position.set(0, 6.68, -side * 1.3);
  lamp.add(head);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 6), lampGlowMaterial);
  bulb.position.set(0, 6.52, -side * 1.3);
  lamp.add(bulb);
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
    const sidewalk = new THREE.Mesh(
      new THREE.BoxGeometry(
        isHorizontal ? roadLength : ROAD_SIDEWALK_WIDTH,
        0.075,
        isHorizontal ? ROAD_SIDEWALK_WIDTH : roadLength
      ),
      sidewalkMaterial
    );
    sidewalk.position.set(
      isHorizontal ? 0 : side * (roadWidth / 2 + ROAD_SIDEWALK_WIDTH / 2),
      0.055,
      isHorizontal ? side * (roadWidth / 2 + ROAD_SIDEWALK_WIDTH / 2) : 0
    );
    sidewalk.receiveShadow = false;
    road.add(sidewalk);
  }

  const dashLength = 5;
  const dashSpacing = 13;
  for (let offset = -roadLength / 2 + dashLength; offset < roadLength / 2; offset += dashSpacing) {
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(isHorizontal ? dashLength : 0.16, 0.025, isHorizontal ? 0.16 : dashLength),
      roadLineMaterial
    );
    line.position.set(isHorizontal ? offset : 0, 0.095, isHorizontal ? 0 : offset);
    road.add(line);
  }

  for (const side of [-1, 1]) {
    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(isHorizontal ? size.x : 0.12, 0.06, isHorizontal ? 0.12 : size.z),
      roadEdgeMaterial
    );
    edge.position.set(isHorizontal ? 0 : side * (size.x / 2 - 0.2), 0.07, isHorizontal ? side * (size.z / 2 - 0.2) : 0);
    road.add(edge);
  }

  const lampSpacing = 45;
  let lampIndex = 0;
  for (let offset = -roadLength / 2 + 38;offset < roadLength / 2 - 20;offset += lampSpacing) {
    if (Math.abs( offset -Math.round(offset / ROAD_LAYOUT.spacing) * ROAD_LAYOUT.spacing) < 16) continue;
    const side = lampIndex++ % 2 === 0 ? -1 : 1;
    const shoulderOffset =(isHorizontal ? size.z : size.x) / 2 + 1.25;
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

function addIntersectionCrosswalks() {
  const roadWidth = ROAD_LAYOUT.halfWidth * 2;
  const intersectionSize = roadWidth + ROAD_SIDEWALK_WIDTH * 2;
  const crossingLength = roadWidth + 0.9;
  const stripeWidth = 0.42;
  const stripeGap = 0.55;
  const approachOffset = intersectionSize / 2 + ZEBRA_CROSSING_WIDTH / 2;

  for (let xIndex = -ROAD_LAYOUT.count; xIndex <= ROAD_LAYOUT.count; xIndex++) {
    for (let zIndex = -ROAD_LAYOUT.count; zIndex <= ROAD_LAYOUT.count; zIndex++) {
      const x = xIndex * ROAD_LAYOUT.spacing;
      const z = zIndex * ROAD_LAYOUT.spacing;
      const patch = new THREE.Mesh(
        new THREE.BoxGeometry(intersectionSize, 0.09, intersectionSize),
        roadMaterial
      );
      patch.position.set(x, 0.125, z);
      patch.receiveShadow = true;
      scene.add(patch);

      for (const direction of [
        { x: 0, z: -approachOffset, horizontal: true },
        { x: 0, z: approachOffset, horizontal: true },
        { x: -approachOffset, z: 0, horizontal: false },
        { x: approachOffset, z: 0, horizontal: false }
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
  }

  const body=new THREE.Mesh(
    new THREE.BoxGeometry(width,height,depth,3,3,3),
    wallMaterial
  );
  body.position.y=height/2;
  body.castShadow=false;
  body.receiveShadow=false;
  building.add(body);

  const foundation=new THREE.Mesh(
    new THREE.BoxGeometry(width+0.18,0.35,depth+0.18),
    houseTrimMaterial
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

    windowGroup.position.set(x,y,z);
    windowGroup.rotation.y=rotationY;
    building.add(windowGroup);
    lodDetails.push(windowGroup);
  }

  const frontWindowCount=width>12?3:2;

  for(let i=0;i<frontWindowCount;i++){
    const x=((i+1)/(frontWindowCount+1)-0.5)*width*0.72;
    addWindow(
      x,
      height*0.58,
      depth/2+0.055,
      0
    );
  }

  if(width>11){
    addWindow(
      -width*0.25,
      height*0.58,
      -depth/2-0.055,
      Math.PI
    );

    addWindow(
      width*0.25,
      height*0.58,
      -depth/2-0.055,
      Math.PI
    );
  }

  if(depth>7){
    const sideWindowCount=Math.max(
      2,
      Math.floor(depth/5)
    );

    for(let i=0;i<sideWindowCount;i++){
      const z=
        ((i+1)/(sideWindowCount+1)-0.5)*
        depth*0.72;

      addWindow(
        -width/2-0.055,
        height*0.58,
        z,
        Math.PI/2
      );

      addWindow(
        width/2+0.055,
        height*0.58,
        z,
        -Math.PI/2
      );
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
    2.05,
    depth/2+0.85
  );
  porchRoof.castShadow=false;
  porchRoof.receiveShadow=false;
  building.add(porchRoof);
  lodFarDetails.push(porchRoof);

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
    const garageHeight=Math.min(
      2.3,
      height*0.4
    );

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
  const width = THREE.MathUtils.randFloat(13, 22);
  const depth = THREE.MathUtils.randFloat(12, 20);
  const placement = randomHousePlacement(width, depth);
  if (!placement) return false;
  addBuilding(
    placement.position,
    width,
    depth,
    THREE.MathUtils.randFloat(7, 13),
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
const cloudLayer = new THREE.Group();
const cloudMaterial = new THREE.MeshStandardMaterial({
  color: 0x3f4d61,
  roughness: 1,
  transparent: true,
  opacity: 0.72,
});
const cloudPuffGeometry = new THREE.SphereGeometry(5, 12, 8);
for (let i = 0; i < 45; i++) {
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
    THREE.MathUtils.randFloat(68, 88),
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

  // Keep the shadow volume centered on the chase vehicle instead of losing
  // contact shadows after it drives away from the original spawn point.
  sun.position.set(vehicle.position.x + 60, vehicle.position.y + 100, vehicle.position.z + 40);
  sun.target.position.copy(vehicle.position);
  sun.target.updateMatrixWorld();

  scene.background.lerpColors(clearSkyColor, stormSkyColor, rainAmount);
  scene.fog.color.lerpColors(clearSkyColor, stormSkyColor, rainAmount);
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

  part.castShadow = true;
  part.receiveShadow = true;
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
  bar.castShadow = true;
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
                mesh.castShadow = true;
                mesh.receiveShadow = true;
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
const _tivQ = new THREE.Quaternion();
const _tivE = new THREE.Euler();
const _tivP = new THREE.Vector3();
const _tivS = new THREE.Vector3(1, 1, 1);
let _tivGrain = null;

function MIVMATRIX(x, y, z, rot = null) {
    _tivE.set((rot && rot.x) || 0, (rot && rot.y) || 0, (rot && rot.z) || 0);
    _tivQ.setFromEuler(_tivE);
    return new THREE.Matrix4().compose(_tivP.set(x, y, z), _tivQ, _tivS);
}

function MIVROUNDEDBOX(w, h, d, r = 0.05, seg = 1) {
    const radius = Math.max(0.002, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
    return new RoundedBoxGeometry(w, h, d, seg, radius);
}

function mivProfile(shape, width, bevel = 0.04) {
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

function mivGrainTexture() {
    if (_tivGrain || typeof document === 'undefined') return _tivGrain;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 128, 128);
    let seed = 1337;
    const rnd = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
    for (let i = 0; i < 2600; i++) {
        const v = 92 + Math.floor(rnd() * 76);
        ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
        ctx.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 2, 1);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    _tivGrain = tex;
    return tex;
}

function mivProjectUV(g, scale) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
        const ax = Math.abs(n.getX(i));
        const ay = Math.abs(n.getY(i));
        const az = Math.abs(n.getZ(i));
        let u;
        let v;
        if (ax >= ay && ax >= az) {
            u = p.getZ(i);
            v = p.getY(i);
        } else if (ay >= az) {
            u = p.getX(i);
            v = p.getZ(i);
        } else {
            u = p.getX(i);
            v = p.getY(i);
        }
        uv.setXY(i, u * scale, v * scale);
    }
}

function mivBatcher(target) {
    const buckets = new Map();
    return {
        add(geometry, material, matrix) {
            const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
            for (const name of Object.keys(g.attributes)) {
                if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
            }
            if (!g.attributes.normal) g.computeVertexNormals();
            if (!g.attributes.uv) {
                g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
            }
            g.clearGroups();
            g.applyMatrix4(matrix);
            if (material.userData.tile) mivProjectUV(g, material.userData.tile);
            if (!buckets.has(material)) buckets.set(material, []);
            buckets.get(material).push(g);
        },
        flush() {
            for (const [material, list] of buckets) {
                const merged = mergeGeometries(list, false);
                list.forEach(g => g.dispose());
                if (!merged) continue;
                const mesh = new THREE.Mesh(merged, material);
                mesh.castShadow = !material.transparent;
                mesh.receiveShadow = true;
                target.add(mesh);
            }
            buckets.clear();
        }
    };
}

function mivStrut(batcher, a, b, radius, mat, seg = 8) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    batcher.add(new THREE.CylinderGeometry(radius, radius, len, seg), mat,
        new THREE.Matrix4().compose(mid, quat, _tivS));
}

function mivBar(batcher, a, b, size, mat) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    batcher.add(new THREE.BoxGeometry(len + size, size, size), mat,
        new THREE.Matrix4().compose(mid, quat, _tivS));
}

function mivSlabGeometry(a, b, c, d, thick, hint) {
    let pts = [a, b, c, d];
    const n = new THREE.Vector3().crossVectors(b.clone().sub(a), d.clone().sub(a)).normalize();
    if (n.dot(hint) < 0) {
        pts = [a, d, c, b];
        n.negate();
    }
    const low = pts.map(p => p.clone().addScaledVector(n, -0.004));
    const high = pts.map(p => p.clone().addScaledVector(n, thick));
    const verts = [];
    const tri = (p, q, r) => verts.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
    tri(high[0], high[1], high[2]);
    tri(high[0], high[2], high[3]);
    for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        tri(low[i], low[j], high[j]);
        tri(low[i], high[j], high[i]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.computeVertexNormals();
    return g;
}

function mivQuadGeometry(a, b, c, d) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
        a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
        a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z
    ], 3));
    g.computeVertexNormals();
    return g;
}

function buildMIV(group) {
    const PI = Math.PI;
    const TIRE_R = 0.61;
    const ground = typeof ROAD_SURFACE_Y !== 'undefined' ? ROAD_SURFACE_Y : -0.03;
    const WHEEL_Y = ground + TIRE_R;

    const bodyGroup = new THREE.Group();
    bodyGroup.position.y = ground;
    group.add(bodyGroup);
    const body = mivBatcher(bodyGroup);
    const grain = mivGrainTexture();

    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const lerp = (a, b, t) => a.clone().lerp(b, t);

    const surface = (m, tile) => {
        if (grain && tile) {
            m.bumpMap = grain;
            m.bumpScale = 0.55;
            m.userData.tile = tile;
        }
        return m;
    };
    const std = (color, metalness, roughness, tile) =>
        surface(new THREE.MeshStandardMaterial({ color, metalness, roughness }), tile);
    const coat = (color, metalness, roughness, clearcoat, tile) =>
        surface(new THREE.MeshPhysicalMaterial({ color, metalness, roughness, clearcoat, clearcoatRoughness: 0.32 }), tile);

    const headLampMat = typeof lightMat !== 'undefined' ? lightMat
        : new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffe0a0, emissiveIntensity: 0.9, roughness: 0.3 });
    const tailLampMat = typeof redLightMat !== 'undefined' ? redLightMat
        : new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff1010, emissiveIntensity: 0.9, roughness: 0.3 });
    const amberMat = typeof amberLightMat !== 'undefined' ? amberLightMat
        : new THREE.MeshStandardMaterial({ color: 0xff9a1f, emissive: 0xff6a00, emissiveIntensity: 0.8, roughness: 0.35 });

    const M = {
        paint: coat(0xf2f2f2, 0.25, 0.42, 0.3, 1.6),
        plate: coat(0xffffff, 0.35, 0.35, 0.4, 1.6),
        armor: std(0xdfe3e6, 0.5, 0.42, 1.6),
        steel: std(0x7a8085, 0.85, 0.32),
        darkSteel: std(0x3d4247, 0.8, 0.4, 1.6),
        ring: std(0x9a9fa5, 0.85, 0.3),
        mesh: std(0x08090a, 0.7, 0.6),
        amber: std(0x080808, 0.7, 0.4),
        red: coat(0xcf1d25, 0.3, 0.4, 0.5),
        white: std(0xf2f2ee, 0.2, 0.5),
        tan: std(0xb08b58, 0.4, 0.55),
        interior: new THREE.MeshStandardMaterial({ color: 0x06080a, metalness: 0.2, roughness: 0.8, side: THREE.DoubleSide }),
        glass: new THREE.MeshPhysicalMaterial({
            color: 0x2b4553, metalness: 0.3, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03,
            transparent: true, opacity: 0.7, side: THREE.DoubleSide
        }),
        glassBlue: new THREE.MeshPhysicalMaterial({
            color: 0x1f3d63, metalness: 0.3, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03,
            transparent: true, opacity: 0.72, side: THREE.DoubleSide
        })
    };

    const put = (geo, mat, p = [0, 0, 0], r = null) =>
        body.add(geo, mat, MIVMATRIX(p[0], p[1], p[2], r ? { x: r[0], y: r[1], z: r[2] } : null));
    const box = (w, h, d, mat, p, r) => put(new THREE.BoxGeometry(w, h, d), mat, p, r);
    const rbox = (w, h, d, mat, p, r, radius = 0.02) => put(MIVROUNDEDBOX(w, h, d, radius), mat, p, r);
    const cyl = (rt, rb, h, seg, mat, p, r) => put(new THREE.CylinderGeometry(rt, rb, h, seg), mat, p, r);
    const rod = (a, b, radius, mat, seg = 8) => mivStrut(body, a, b, radius, mat, seg);
    const bar = (a, b, size, mat) => mivBar(body, a, b, size, mat);
    const boltGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.02, 6);
    const bolt = (p, dir) => {
        const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
        body.add(boltGeo, M.steel, new THREE.Matrix4().compose(V(p[0], p[1], p[2]), q, _tivS));
    };
    const slab = (a, b, c, d, thick, mat, hint) => body.add(mivSlabGeometry(a, b, c, d, thick, hint), mat, new THREE.Matrix4());

    const framedPanel = (a, b, c, d, hint, frameMat, options = {}) => {
        const n = new THREE.Vector3().crossVectors(b.clone().sub(a), d.clone().sub(a)).normalize();
        if (n.dot(hint) < 0) n.negate();
        const lift = (p, k) => p.clone().addScaledVector(n, k);
        const size = options.size || 0.06;
        const glass = options.glass || M.glass;
        body.add(mivQuadGeometry(lift(a, 0.006), lift(b, 0.006), lift(c, 0.006), lift(d, 0.006)), M.interior, new THREE.Matrix4());
        body.add(mivQuadGeometry(lift(a, 0.016), lift(b, 0.016), lift(c, 0.016), lift(d, 0.016)), glass, new THREE.Matrix4());
        const ring = [a, b, c, d];
        for (let i = 0; i < 4; i++) bar(lift(ring[i], 0.022), lift(ring[(i + 1) % 4], 0.022), size, frameMat);
        for (const t of options.uprights || []) bar(lift(lerp(a, b, t), 0.022), lift(lerp(d, c, t), 0.022), size * 0.8, frameMat);
        for (const t of options.rails || []) bar(lift(lerp(a, d, t), 0.022), lift(lerp(b, c, t), 0.022), size * 0.8, frameMat);
        if (options.cage) {
            bar(lift(a, -0.07), lift(c, -0.07), 0.035, M.amber);
            if (options.cage > 1) bar(lift(b, -0.07), lift(d, -0.07), 0.035, M.amber);
        }
    };

    const table = [
        [-4.30, 0.50, 0.98, 1.15, 0.72, 1.10, 0.86, 1.00, 0.95],
        [-3.90, 0.44, 1.22, 1.40, 0.98, 1.34, 1.14, 1.15, 1.25],
        [-3.50, 0.42, 1.32, 1.50, 1.15, 1.44, 1.36, 1.28, 1.55],
        [-2.70, 0.42, 1.32, 1.50, 1.20, 1.44, 1.46, 1.30, 1.63],
        [-2.15, 0.42, 1.32, 1.50, 1.20, 1.44, 1.56, 1.30, 1.71],
        [-0.95, 0.42, 1.32, 1.50, 1.20, 1.44, 1.55, 1.12, 2.60],
        [0.55, 0.42, 1.32, 1.50, 1.20, 1.44, 1.55, 1.12, 2.60],
        [0.552, 0.42, 1.32, 1.50, 1.20, 1.44, 2.25, 1.20, 2.6],
        [3.45, 0.42, 1.32, 1.50, 1.20, 1.44, 2.25, 1.20, 2.6],
        [3.85, 0.44, 1.22, 1.42, 1.18, 1.34, 2.18, 1.08, 2.6],
        [4.30, 0.50, 0.92, 1.02, 1.00, 0.94, 2.05, 0.80, 2.6]
    ].map(([z, yb, wb, wl, yl, wu, ys, wt, yt]) => ({ z, yb, wb, wl, yl, wu, ys, wt, yt }));

    const KEYS = ['yb', 'wb', 'wl', 'yl', 'wu', 'ys', 'wt', 'yt'];
    const at = (z, key) => {
        for (let i = 0; i < table.length - 1; i++) {
            const a = table[i];
            const b = table[i + 1];
            if (z >= a.z && z <= b.z) {
                const t = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z);
                return a[key] + (b[key] - a[key]) * t;
            }
        }
        return table[table.length - 1][key];
    };
    const stationAt = (z) => {
        const s = { z };
        for (const k of KEYS) s[k] = at(z, k);
        return s;
    };
    const ringOf = (s) => {
        const right = [[s.wb, s.yb], [s.wl, s.yb + 0.22], [s.wl, s.yl], [s.wu, s.yl + 0.04], [s.wu, s.ys], [s.wt, s.yt]];
        const left = right.map(([x, y]) => [-x, y]).reverse();
        return [...right, ...left].map(([x, y]) => V(x, y, s.z));
    };
    const R = (edge, z, u, s = 1) => {
        const ring = ringOf(stationAt(z));
        const p = lerp(ring[edge], ring[edge + 1], u);
        p.x *= s;
        return p;
    };

    const loft = (edgeList, caps) => {
        const rings = table.map(ringOf);
        const n = rings[0].length;
        const verts = [];
        const tri = (a, b, c) => verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        for (let i = 0; i < rings.length - 1; i++) {
            const a = rings[i];
            const b = rings[i + 1];
            for (const j of edgeList) {
                const k = (j + 1) % n;
                tri(a[j], a[k], b[k]);
                tri(a[j], b[k], b[j]);
            }
        }
        if (caps) {
            for (const [ring, front] of [[rings[0], true], [rings[rings.length - 1], false]]) {
                const c = ring.reduce((acc, p) => acc.add(p), V(0, 0, 0)).multiplyScalar(1 / ring.length);
                for (let k = 0; k < n; k++) {
                    const p = ring[k];
                    const q = ring[(k + 1) % n];
                    if (front) tri(c, q, p);
                    else tri(c, p, q);
                }
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        return toCreasedNormals(g, 0.55);
    };

    put(loft([3, 4, 5, 6, 7], false), M.paint);
    put(loft([0, 1, 2, 8, 9, 10, 11], false), M.armor);
    put(loft([], true), M.armor);

    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        slab(R(edge, z0, u0, s), R(edge, z1, u0, s), R(edge, z1, u1, s), R(edge, z0, u1, s), thick, mat, hint);

    const rake = Math.atan2(0.6, 0.8);
    const rakeN = V(0, Math.cos(rake), -Math.sin(rake));
    const onRake = (t, x, offset) => V(x, 0.95 + 0.6 * t, -4.3 + 0.8 * t).addScaledVector(rakeN, offset).toArray();

    box(1.62, 0.03, 0.6, M.mesh, onRake(0.45, 0, 0.02), [-rake, 0, 0]);
    for (let i = 0; i < 19; i++) {
        box(0.03, 0.035, 0.56, M.darkSteel, onRake(0.45, -0.774 + i * 0.086, 0.042), [-rake, 0, 0]);
    }
    box(1.72, 0.045, 0.055, M.steel, onRake(0.78, 0, 0.032), [-rake, 0, 0]);
    box(1.72, 0.045, 0.055, M.steel, onRake(0.12, 0, 0.032), [-rake, 0, 0]);
    box(1.3, 0.03, 0.07, M.mesh, onRake(0.05, 0, 0.024), [-rake, 0, 0]);
    for (const s of [-1, 1]) {
        box(0.055, 0.045, 0.7, M.steel, onRake(0.45, s * 0.86, 0.032), [-rake, 0, 0]);
        box(0.44, 0.04, 0.27, M.armor, onRake(0.88, s * 0.98, 0.026), [-rake, 0, 0]);
        box(0.32, 0.03, 0.17, headLampMat, onRake(0.88, s * 0.98, 0.046), [-rake, 0, 0]);
        for (let i = 0; i < 4; i++) {
            box(0.012, 0.014, 0.19, M.steel, onRake(0.88, s * (0.98 - 0.13 + i * 0.087), 0.07), [-rake, 0, 0]);
        }
        for (let i = 0; i < 3; i++) {
            box(0.34, 0.014, 0.012, M.steel, onRake(0.83 + i * 0.05, s * 0.98, 0.07), [-rake, 0, 0]);
        }
        patch(1, -4.22, -3.92, 0.06, 0.94, 0.03, M.plate, V(s, 0, -0.4), s);
        patch(1, -3.9, -3.52, 0.06, 0.94, 0.03, M.plate, V(s, 0, -0.2), s);
        cyl(0.05, 0.05, 0.05, 12, amberMat, [s * 1.04, 0.86, -4.16], [PI / 2, 0, 0.3 * s]);
    }

    rbox(2.16, 0.22, 0.14, M.armor, [0, 0.64, -4.37], [0, 0, 0], 0.03);
    rbox(1.5, 0.07, 0.1, M.steel, [0, 0.56, -4.42], [0, 0, 0], 0.02);
    box(0.9, 0.09, 0.04, M.mesh, [0, 0.72, -4.45]);
    for (const s of [-1, 1]) {
        cyl(0.075, 0.075, 0.03, 14, M.steel, [s * 0.86, 0.66, -4.45], [PI / 2, 0, 0]);
        cyl(0.055, 0.055, 0.05, 14, headLampMat, [s * 0.86, 0.66, -4.46], [PI / 2, 0, 0]);
        cyl(0.04, 0.04, 0.04, 10, headLampMat, [s * 0.5, 0.66, -4.45], [PI / 2, 0, 0]);
        rbox(0.1, 0.14, 0.14, M.red, [s * 0.32, 0.55, -4.46], [0, 0, 0], 0.02);
        bolt([s * 1.02, 0.64, -4.445], V(0, 0, -1));
    }

    for (let i = 0; i < 15; i++) {
        const z = -3.35 + i * 0.07;
        const slope = Math.atan2(at(z + 0.05, 'yt') - at(z - 0.05, 'yt'), 0.1);
        box(2.34, 0.02, 0.04, M.armor, [0, at(z, 'yt') + 0.004, z], [-slope, 0, 0]);
    }
    box(2.4, 0.06, 0.16, M.armor, [0, 1.74, -2.13], [-0.6, 0, 0]);

    const wsPoint = (t, side) => {
        const z = -2.15 + 1.2 * t;
        return V(side * (at(z, 'wt') - 0.06), 1.71 + 0.89 * t, z);
    };
    framedPanel(wsPoint(0.1, -1), wsPoint(0.1, 1), wsPoint(0.95, 1), wsPoint(0.95, -1), V(0, 0.81, -0.587), M.amber, { size: 0.065, uprights: [0.5] });
    for (const s of [-1, 1]) {
        rod(V(s * 0.1, 1.79, -2.02), V(s * 0.85, 1.98, -1.74), 0.012, M.armor, 5);
    }
    rbox(2.12, 0.07, 0.16, M.armor, [0, 2.62, -0.98], [0, 0, 0], 0.02);

    const railBase = [[-0.16, 0], [0.16, 0], [0.16, 0.04], [0.05, 0.07], [0.03, 0.18], [0.11, 0.2], [0.11, 0.27], [-0.11, 0.27], [-0.11, 0.2], [-0.03, 0.18], [-0.05, 0.07], [-0.16, 0.04]];
    const railGeoAt = (k) => {
        const shape = new THREE.Shape();
        railBase.forEach(([x, y], i) => {
            if (i === 0) shape.moveTo(x * k, y * k);
            else shape.lineTo(x * k, y * k);
        });
        shape.closePath();
        return new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false });
    };
    const railBig = railGeoAt(0.85);
    const railSmall = railGeoAt(0.5);

    const sidePane = (z0, z1, u0, u1, s, opts) =>
        framedPanel(R(4, z0, u0, s), R(4, z1, u0, s), R(4, z1, u1, s), R(4, z0, u1, s), V(s * 0.94, 0.34, 0), M.amber, opts);

    for (const s of [-1, 1]) {
        const wu = s * 1.44;
        const wl = s * 1.5;
        const out = V(s, 0, 0);

        sidePane(-1.78, -1.12, 0.16, 0.82, s, { size: 0.055 });
        sidePane(-1.04, -0.36, 0.1, 0.9, s, { uprights: [0.5], cage: 2 });
        sidePane(-0.28, 0.46, 0.1, 0.9, s, { uprights: [0.5], cage: 1 });
        sidePane(0.9, 1.72, 0.14, 0.86, s, { uprights: [0.5] });
        sidePane(1.82, 2.64, 0.14, 0.86, s, { uprights: [0.5] });
        sidePane(2.74, 3.3, 0.14, 0.86, s, {});

        for (const z of [-1.9, -0.16]) {
            box(0.014, 0.58, 0.02, M.mesh, [s * 1.506, 0.93, z]);
            box(0.014, 0.32, 0.02, M.mesh, [s * 1.446, 1.4, z]);
        }
        box(0.014, 0.02, 1.74, M.mesh, [s * 1.446, 1.26, -1.03]);
        box(0.06, 0.05, 1.9, M.darkSteel, [s * 1.53, 0.68, -1.03]);
        rbox(0.05, 0.04, 0.22, M.steel, [s * 1.465, 1.42, -0.4], [0, 0, 0], 0.01);
        rbox(0.05, 0.04, 0.22, M.steel, [s * 1.465, 1.42, -1.5], [0, 0, 0], 0.01);

        for (const y0 of [0.66, 0.93]) {
            for (const z of [-1.25, -0.95, -0.65]) {
                put(railBig, M.red, [s * 1.502, y0, z], [0, s * PI / 2, 0]);
            }
        }
        for (const y0 of [0.78, 0.96]) {
            for (let c = 0; c < 6; c++) {
                put(railSmall, M.darkSteel, [s * 1.502, y0, -3.2 + c * 0.19], [0, s * PI / 2, 0]);
            }
        }
        for (let c = 0; c < 6; c++) {
            put(railSmall, M.darkSteel, [s * 1.442, 1.27, -3.2 + c * 0.19], [0, s * PI / 2, 0]);
        }
        box(0.03, 0.55, 0.1, M.plate, [s * 1.512, 0.92, -3.05], [0, 0, 0]);

        rod(V(s * 1.44, 1.62, -1.75), V(s * 1.8, 1.72, -1.75), 0.018, M.steel);
        rbox(0.07, 0.26, 0.17, M.armor, [s * 1.82, 1.72, -1.75], [0, 0, 0], 0.02);
        box(0.02, 0.2, 0.13, M.steel, [s * 1.785, 1.72, -1.75]);
        rod(V(s * 1.44, 1.32, -3.4), V(s * 1.54, 1.42, -3.55), 0.02, M.steel);
        cyl(0.05, 0.05, 0.02, 12, M.steel, [s * 1.56, 1.44, -3.56], [0, 0, PI / 2]);

        box(0.014, 0.9, 0.02, M.mesh, [s * 1.446, 1.68, 0.58]);
        box(0.02, 0.1, 2.5, M.mesh, [s * 1.446, 2.14, 2.05]);
        for (let i = 0; i < 13; i++) {
            box(0.02, 0.07, 0.19, i % 2 ? M.white : M.red, [s * 1.452, 2.14, 0.85 + i * 0.19 + 0.095]);
        }
        rbox(0.05, 0.62, 1.9, M.plate, [s * 1.465, 1.6, 1.8], [0, 0, 0], 0.015);
        for (let i = 0; i < 7; i++) {
            bolt([s * 1.49, 1.32, 0.92 + i * 0.3], out);
            bolt([s * 1.49, 1.88, 0.92 + i * 0.3], out);
        }
        box(0.014, 0.9, 0.02, M.mesh, [s * 1.446, 1.65, 2.78]);
        box(0.014, 0.9, 0.02, M.mesh, [s * 1.446, 1.65, 3.4]);
        box(0.014, 0.02, 0.62, M.mesh, [s * 1.446, 1.22, 3.09]);
        rbox(0.05, 0.04, 0.16, M.steel, [s * 1.465, 1.6, 3.28], [0, 0, 0], 0.01);
        box(0.03, 0.85, 0.09, M.plate, [s * 1.462, 1.64, 3.5]);

        for (const y of [0.78, 1.02]) {
            rbox(0.035, 0.05, 3.1, M.darkSteel, [s * 1.515, y, 1.9], [0, 0, 0], 0.01);
        }
    }

    const cornerPole = (x, z, top, braceYs) => {
        const s = Math.sign(x);
        rbox(0.2, 0.2, 0.2, M.tan, [x, 0.24, z], [0, 0, 0], 0.03);
        box(0.12, 0.12, 0.2, M.steel, [x + s * 0.02, 0.38, z]);
        let y = 0.44;
        let i = 0;
        while (y < top - 0.001) {
            const h = Math.min(0.2, top - y);
            box(0.1, h, 0.1, i % 2 === 0 ? M.red : M.white, [x, y + h / 2, z]);
            y += h;
            i++;
        }
        rbox(0.14, 0.28, 0.46, M.red, [x, top + 0.14, z], [0, 0, 0], 0.02);
        for (const dz of [-0.16, 0, 0.16]) box(0.14, 0.1, 0.09, M.red, [x, top + 0.33, z + dz]);
        for (const by of braceYs) {
            const wallX = s * (by > 1.24 ? at(z, 'wu') : at(z, 'wl'));
            box(Math.abs(x - wallX) + 0.05, 0.06, 0.08, M.steel, [(x + wallX) / 2, by, z]);
        }
    };
    for (const s of [-1, 1]) {
        cornerPole(s * 1.62, -3.72, 1.65, [0.95]);
        cornerPole(s * 1.62, 3.45, 2.20, [0.95, 1.75]);
    }

    for (const s of [-1, 1]) {
        rbox(0.3, 0.5, 0.06, tailLampMat, [s * 0.62, 1.15, 4.325], [0, 0, 0], 0.02);
        rbox(0.36, 0.56, 0.03, M.armor, [s * 0.62, 1.15, 4.31], [0, 0, 0], 0.02);
        rbox(0.12, 0.12, 0.05, M.white, [s * 0.62, 1.6, 4.325], [0, 0, 0], 0.02);
        bolt([s * 0.8, 1.72, 4.31], V(0, 0, 1));
        bolt([s * 0.8, 0.85, 4.31], V(0, 0, 1));
        patch(1, 3.87, 4.28, 0.1, 0.9, 0.03, M.plate, V(s, 0, 0.8), s);
    }
    rbox(1.4, 0.5, 0.04, M.plate, [0, 2.0, 4.32], [0, 0, 0], 0.015);
    box(0.02, 1.6, 0.02, M.mesh, [0, 1.5, 4.315]);
    rbox(1.9, 0.2, 0.14, M.armor, [0, 0.68, 4.37], [0, 0, 0], 0.03);
    box(0.14, 0.14, 0.3, M.steel, [0, 0.6, 4.5]);
    cyl(0.04, 0.04, 0.06, 10, M.steel, [0, 0.7, 4.5]);

    const tz = 0.3;
    cyl(0.94, 1.06, 0.77, 48, M.ring, [0, 2.035, tz]);
    cyl(1.08, 1.08, 0.05, 48, M.darkSteel, [0, 1.7, tz]);
    cyl(0.98, 0.94, 0.05, 48, M.steel, [0, 2.44, tz]);
    for (let i = 0; i < 28; i++) {
        const a = i / 28 * PI * 2;
        bolt([Math.sin(a) * 1.005, 2.07, tz + Math.cos(a) * 1.005], V(Math.sin(a), 0, Math.cos(a)));
    }

    const canopyY0 = 2.6;
    const canopyY1 = 3.22;
    const canopyRb = 0.86;
    const canopyRt = 0.64;
    cyl(0.94, 0.94, 0.06, 8, M.steel, [0, 2.6, tz], [0, PI / 8, 0]);
    cyl(canopyRt, canopyRb, canopyY1 - canopyY0, 8, M.darkSteel, [0, (canopyY0 + canopyY1)/2, tz], [0, PI / 8, 0]);
    cyl(0.42, 0.66, 0.18, 8, M.plate, [0, 3.25, tz], [0, PI / 8, 0]);
    cyl(0.16, 0.16, 0.05, 16, M.steel, [0.06, 3.35, tz + 0.1]);

    const browShape = new THREE.Shape();
    browShape.moveTo(-0.5, 0);
    browShape.lineTo(-0.98, -0.02);
    browShape.lineTo(-0.98, 0.05);
    browShape.lineTo(-0.5, 0.17);
    browShape.lineTo(-0.2, 0.17);
    browShape.lineTo(-0.2, 0);
    browShape.closePath();
    put(mivProfile(browShape, 1.1, 0.02), M.plate, [0, 3.3, tz]);

    const vert = (ang, r, y) => V(Math.sin(ang) * r, y, tz + Math.cos(ang) * r);
    for (let m = 1; m < 8; m++) {
        const c = m * PI / 4;
        const b0 = vert(c - PI / 8, canopyRb, canopyY0);
        const b1 = vert(c + PI / 8, canopyRb, canopyY0);
        const t1 = vert(c + PI / 8, canopyRt, canopyY1);
        const t0 = vert(c - PI / 8, canopyRt, canopyY1);
        const pick = (u, v) => lerp(lerp(b0, b1, u), lerp(t0, t1, u), v);
        framedPanel(pick(0.14, 0.14), pick(0.86, 0.14), pick(0.86, 0.88), pick(0.14, 0.88),
            V(Math.sin(c) * 0.93, 0.36, Math.cos(c) * 0.93), M.armor,
            { size: 0.045, glass: M.glassBlue, uprights: (m >= 3 && m <= 5) ? [0.5] : [] });
    }

    const armBase = V(0.5, 3.35, tz + 0.15);
    const elbow = V(0.52, 3.5, tz - 0.25);
    const wrist = V(0.35, 3.5, tz - 0.85);
    rbox(0.24, 0.12, 0.26, M.armor, [armBase.x, armBase.y, armBase.z], [0, 0, 0], 0.02);
    rod(armBase, elbow, 0.04, M.darkSteel, 10);
    rod(elbow, wrist, 0.035, M.darkSteel, 10);
    cyl(0.06, 0.06, 0.1, 12, M.steel, [elbow.x, elbow.y, elbow.z], [0, 0, PI / 2]);
    rod(V(0.62, 3.7, tz + 0.05), V(0.55, 4, tz - 0.2), 0.026, M.steel, 8);
    rod(V(0.62, 3.7, tz + 0.05), V(0.58, 4, tz - 0.1), 0.04, M.armor, 8);
    rbox(0.2, 0.16, 0.34, M.armor, [wrist.x, wrist.y - 0.05, wrist.z - 0.12], [0, 0, 0], 0.03);
    cyl(0.06, 0.06, 0.1, 14, M.steel, [wrist.x, wrist.y - 0.05, wrist.z - 0.34], [PI / 2, 0, 0]);
    cyl(0.04, 0.04, 0.11, 14, M.mesh, [wrist.x, wrist.y - 0.05, wrist.z - 0.34], [PI / 2, 0, 0]);

    rbox(0.55, 0.1, 0.4, M.darkSteel, [0.7, 2.6, 1.75], [0, 0, 0], 0.02);
    for (let i = 0; i < 5; i++) box(0.5, 0.02, 0.02, M.armor, [0.7, 2.67, 1.6 + i * 0.075]);
    rbox(0.7, 0.05, 0.7, M.armor, [0.6, 2.73, 2.75], [0, 0, 0], 0.02);
    for (const dx of [-0.28, 0.28]) {
        for (const dz of [-0.28, 0.28]) bolt([0.6 + dx, 2.76, 2.75 + dz], V(0, 1, 0));
    }
    cyl(0.05, 0.06, 0.1, 10, M.armor, [0.85, 2.75, 3.2]);
    rod(V(0.85, 2.8, 3.2), V(0.82, 3.5, 3.12), 0.008, M.armor, 5);

    const mx = -0.62;
    const mz = 2.85;
    const roof = 2.6;
    rbox(0.8, 0.05, 0.8, M.plate, [mx, roof + 0.02, mz], [0, 0, 0], 0.015);
    cyl(0.14, 0.16, 0.06, 16, M.darkSteel, [mx, roof + 0.07, mz]);
    rod(V(mx, roof + 0.1, mz), V(mx, 4.58, mz), 0.034, M.darkSteel, 10);
    rod(V(mx, roof + 0.1, mz), V(mx, roof + 0.65, mz), 0.055, M.armor, 10);
    rbox(0.06, 0.16, 0.06, M.white, [mx + 0.06, 4.3, mz], [0, 0, 0], 0.01);

    const beamY = 4.4;
    rod(V(mx, 4.8, mz), V(mx - 0.36, beamY, mz), 0.026, M.darkSteel);
    rod(V(mx, 4.8, mz), V(mx + 0.36, beamY, mz), 0.026, M.darkSteel);
    box(1.6, 0.045, 0.045, M.darkSteel, [mx, beamY, mz]);
    for (const dx of [-0.32, 0.32]) box(0.035, 0.13, 0.035, M.darkSteel, [mx + dx, beamY + 0.09, mz]);

    const wx = mx - 0.78;
    const wy = beamY + 0.42;
    rod(V(wx, beamY, mz), V(wx, wy - 0.02, mz), 0.03, M.darkSteel);
    rod(V(wx, wy, mz + 0.26), V(wx, wy, mz - 0.1), 0.022, M.white, 10);
    put(new THREE.ConeGeometry(0.03, 0.08, 10), M.armor, [wx, wy, mz - 0.14], [-PI / 2, 0, 0]);
    box(0.34, 0.022, 0.04, M.armor, [wx, wy, mz - 0.19], [0, 0, PI / 5]);
    box(0.34, 0.022, 0.04, M.armor, [wx, wy, mz - 0.19], [0, 0, PI / 5 + PI / 2]);
    box(0.012, 0.15, 0.18, M.white, [wx, wy + 0.06, mz + 0.3]);

    const sx = mx + 0.78;
    rod(V(sx, beamY, mz), V(sx, beamY + 0.16, mz), 0.03, M.darkSteel);
    cyl(0.075, 0.075, 0.17, 16, M.white, [sx, beamY + 0.26, mz]);
    cyl(0.08, 0.08, 0.035, 16, M.armor, [sx, beamY + 0.24, mz]);
    cyl(0.05, 0.075, 0.03, 16, M.white, [sx, beamY + 0.365, mz]);

    for (const x of [-1.1, 1.1]) {
        addWheel(group, x, WHEEL_Y, -2.75, TIRE_R, 0.38);
        addWheel(group, x, WHEEL_Y, 1.8, TIRE_R, 0.38);
        addWheel(group, x, WHEEL_Y, 2.95, TIRE_R, 0.38);
    }

    body.flush();
    return bodyGroup;
}
function tivMatrix(x, y, z, rot = null) {

    _tivE.set((rot && rot.x) || 0, (rot && rot.y) || 0, (rot && rot.z) || 0);

    _tivQ.setFromEuler(_tivE);

    return new THREE.Matrix4().compose(_tivP.set(x, y, z), _tivQ, _tivS);

}

function tivRoundedBox(w, h, d, r = 0.05, seg = 1) {

    const radius = Math.max(0.002, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));

    return new RoundedBoxGeometry(w, h, d, seg, radius);

}

function tivGrainTexture() {

    if (_tivGrain || typeof document === 'undefined') return _tivGrain;

    const canvas = document.createElement('canvas');

    canvas.width = canvas.height = 128;

    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#808080';

    ctx.fillRect(0, 0, 128, 128);

    let seed = 1337;

    const rnd = () => {

        seed = (seed * 16807) % 2147483647;

        return seed / 2147483647;

    };

    for (let i = 0; i < 2600; i++) {

        const v = 92 + Math.floor(rnd() * 76);

        ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';

        ctx.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 2, 1);

    }

    const tex = new THREE.CanvasTexture(canvas);

    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;

    tex.anisotropy = 4;

    _tivGrain = tex;

    return tex;

}

function tivProjectUV(g, scale) {

    const p = g.attributes.position;

    const n = g.attributes.normal;

    const uv = g.attributes.uv;

    for (let i = 0; i < p.count; i++) {

        const ax = Math.abs(n.getX(i));

        const ay = Math.abs(n.getY(i));

        const az = Math.abs(n.getZ(i));

        let u;

        let v;

        if (ax >= ay && ax >= az) {

            u = p.getZ(i);

            v = p.getY(i);

        } else if (ay >= az) {

            u = p.getX(i);

            v = p.getZ(i);

        } else {

            u = p.getX(i);

            v = p.getY(i);

        }

        uv.setXY(i, u * scale, v * scale);

    }

}

function tivBatcher(target) {

    const buckets = new Map();

    return {

        add(geometry, material, matrix) {

            const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();

            for (const name of Object.keys(g.attributes)) {

                if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);

            }

            if (!g.attributes.normal) g.computeVertexNormals();

            if (!g.attributes.uv) {

                g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));

            }

            g.clearGroups();

            g.applyMatrix4(matrix);

            if (material.userData.tile) tivProjectUV(g, material.userData.tile);

            if (!buckets.has(material)) buckets.set(material, []);

            buckets.get(material).push(g);

        },

        flush() {

            for (const [material, list] of buckets) {

                const merged = mergeGeometries(list, false);

                list.forEach(g => g.dispose());

                if (!merged) continue;

                const mesh = new THREE.Mesh(merged, material);

                mesh.castShadow = !material.transparent;

                mesh.receiveShadow = true;

                target.add(mesh);

            }

            buckets.clear();

        }

    };

}

function tivStrut(batcher, a, b, radius, mat, seg = 8) {

    const dir = new THREE.Vector3().subVectors(b, a);

    const len = dir.length();

    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());

    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);

    batcher.add(new THREE.CylinderGeometry(radius, radius, len, seg), mat,

        new THREE.Matrix4().compose(mid, quat, _tivS));

}

function tivBar(batcher, a, b, size, mat) {

    const dir = new THREE.Vector3().subVectors(b, a);

    const len = dir.length();

    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());

    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);

    batcher.add(new THREE.BoxGeometry(len + size, size, size), mat,

        new THREE.Matrix4().compose(mid, quat, _tivS));

}

function tivSlabGeometry(a, b, c, d, thick, hint) {

    let pts = [a, b, c, d];

    const n = new THREE.Vector3().crossVectors(b.clone().sub(a), d.clone().sub(a)).normalize();

    if (n.dot(hint) < 0) {

        pts = [a, d, c, b];

        n.negate();

    }

    const low = pts.map(p => p.clone().addScaledVector(n, -0.004));

    const high = pts.map(p => p.clone().addScaledVector(n, thick));

    const verts = [];

    const tri = (p, q, r) => verts.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);

    tri(high[0], high[1], high[2]);

    tri(high[0], high[2], high[3]);

    for (let i = 0; i < 4; i++) {

        const j = (i + 1) % 4;

        tri(low[i], low[j], high[j]);

        tri(low[i], high[j], high[i]);

    }

    const g = new THREE.BufferGeometry();

    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));

    g.computeVertexNormals();

    return g;

}

function tivQuadGeometry(a, b, c, d) {

    const g = new THREE.BufferGeometry();

    g.setAttribute('position', new THREE.Float32BufferAttribute([

        a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,

        a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z

    ], 3));

    g.computeVertexNormals();

    return g;

}
function buildTIV(group) {
    const PI = Math.PI;
    const TIRE_R = 0.56;
    const ground = typeof ROAD_SURFACE_Y !== 'undefined' ? ROAD_SURFACE_Y : -0.03;
    const WHEEL_Y = ground + TIRE_R;
 
    const bodyGroup = new THREE.Group();
    bodyGroup.position.y = ground;
    group.add(bodyGroup);
    const body = tivBatcher(bodyGroup);
    const grain = tivGrainTexture();
 
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const lerp = (a, b, t) => a.clone().lerp(b, t);
 
    const surface = (m, tile) => {
        if (grain && tile) {
            m.bumpMap = grain;
            m.bumpScale = 0.5;
            m.userData.tile = tile;
        }
        return m;
    };
    const std = (color, metalness, roughness, tile) =>
        surface(new THREE.MeshStandardMaterial({ color, metalness, roughness }), tile);
    const coat = (color, metalness, roughness, clearcoat, tile) =>
        surface(new THREE.MeshPhysicalMaterial({ color, metalness, roughness, clearcoat, clearcoatRoughness: 0.35 }), tile);
 
    const headLampMat = typeof lightMat !== 'undefined' ? lightMat
        : new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffe0a0, emissiveIntensity: 0.9, roughness: 0.3 });
    const tailLampMat = typeof redLightMat !== 'undefined' ? redLightMat
        : new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff1010, emissiveIntensity: 0.9, roughness: 0.3 });
    const amberMat = typeof amberLightMat !== 'undefined' ? amberLightMat
        : new THREE.MeshStandardMaterial({ color: 0xff9a1f, emissive: 0xff6a00, emissiveIntensity: 0.8, roughness: 0.35 });
 
    // TIV-2 is matte-black steel, not the MIV's white/silver — tuned palette:
    const M = {
        paint: coat(0x0e0f11, 0.35, 0.48, 0.25, 1.6),   // main black armor skin
        plate: coat(0x121316, 0.4, 0.4, 0.35, 1.6),     // bolted armor plate patches
        armor: std(0x1a1c1f, 0.5, 0.45, 1.6),           // secondary armor panels
        steel: std(0x7a8085, 0.85, 0.32),
        darkSteel: std(0x2c2f32, 0.8, 0.4, 1.6),
        ring: std(0x8a8f93, 0.85, 0.3),
        mesh: std(0x08090a, 0.7, 0.6),
        red: coat(0xb01820, 0.3, 0.4, 0.5),
        white: std(0xd8d8d4, 0.2, 0.5),
        dome: std(0xc7cbce, 0.3, 0.3, 1.2),
        interior: new THREE.MeshStandardMaterial({ color: 0x06080a, metalness: 0.2, roughness: 0.8, side: THREE.DoubleSide }),
        glass: new THREE.MeshPhysicalMaterial({
            color: 0x1c2a33, metalness: 0.3, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03,
            transparent: true, opacity: 0.68, side: THREE.DoubleSide
        }),
        glassBlue: new THREE.MeshPhysicalMaterial({
            color: 0x16283f, metalness: 0.3, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03,
            transparent: true, opacity: 0.72, side: THREE.DoubleSide
        })
    };
 
    const put = (geo, mat, p = [0, 0, 0], r = null) =>
        body.add(geo, mat, tivMatrix(p[0], p[1], p[2], r ? { x: r[0], y: r[1], z: r[2] } : null));
    const box = (w, h, d, mat, p, r) => put(new THREE.BoxGeometry(w, h, d), mat, p, r);
    const rbox = (w, h, d, mat, p, r, radius = 0.02) => put(tivRoundedBox(w, h, d, radius), mat, p, r);
    const cyl = (rt, rb, h, seg, mat, p, r) => put(new THREE.CylinderGeometry(rt, rb, h, seg), mat, p, r);
    const rod = (a, b, radius, mat, seg = 8) => tivStrut(body, a, b, radius, mat, seg);
    const bar = (a, b, size, mat) => tivBar(body, a, b, size, mat);
    const boltGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.02, 6);
    const bolt = (p, dir) => {
        const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
        body.add(boltGeo, M.steel, new THREE.Matrix4().compose(V(p[0], p[1], p[2]), q, new THREE.Vector3(1, 1, 1)));
    };
    const slab = (a, b, c, d, thick, mat, hint) => body.add(tivSlabGeometry(a, b, c, d, thick, hint), mat, new THREE.Matrix4());
 
    const framedPanel = (a, b, c, d, hint, frameMat, options = {}) => {
        const n = new THREE.Vector3().crossVectors(b.clone().sub(a), d.clone().sub(a)).normalize();
        if (n.dot(hint) < 0) n.negate();
        const lift = (p, k) => p.clone().addScaledVector(n, k);
        const size = options.size || 0.055;
        const glass = options.glass || M.glass;
        body.add(tivQuadGeometry(lift(a, 0.006), lift(b, 0.006), lift(c, 0.006), lift(d, 0.006)), M.interior, new THREE.Matrix4());
        body.add(tivQuadGeometry(lift(a, 0.015), lift(b, 0.015), lift(c, 0.015), lift(d, 0.015)), glass, new THREE.Matrix4());
        const ring = [a, b, c, d];
        for (let i = 0; i < 4; i++) bar(lift(ring[i], 0.02), lift(ring[(i + 1) % 4], 0.02), size, frameMat);
        for (const t of options.uprights || []) bar(lift(lerp(a, b, t), 0.02), lift(lerp(d, c, t), 0.02), size * 0.8, frameMat);
        for (const t of options.rails || []) bar(lift(lerp(a, d, t), 0.02), lift(lerp(b, c, t), 0.02), size * 0.8, frameMat);
        if (options.grate) {
            for (let g = 1; g <= options.grate; g++) {
                const t = g / (options.grate + 1);
                bar(lift(lerp(a, d, t), 0.05), lift(lerp(b, c, t), 0.05), 0.02, M.mesh);
            }
        }
    };
 
    // ------------------------------------------------------------------
    // STATION TABLE — TIV-2's cross-section from the pointed prow (-4.3)
    // to the squared-off tail (4.3). Compared to the MIV, the nose is a
    // near-point (narrow prow) that fans out fast, the cab is boxier and
    // less tapered, and the whole vehicle sits noticeably lower and
    // flatter overall.
    //   z, yb(base height), wb(base width), wl(lower-shoulder width),
    //   yl(lower-shoulder height), wu(upper width), ys(shoulder height),
    //   wt(top width), yt(top height)
    // ------------------------------------------------------------------
    const table = [
        [-4.30, 0.42, 0.10, 0.10, 0.42, 0.10, 0.42, 0.10, 0.42],
        [-3.95, 0.40, 0.75, 0.95, 0.72, 0.95, 0.72, 0.60, 1.20],
        [-3.55, 0.40, 1.25, 1.42, 0.98, 1.42, 0.98, 0.95, 1.65],
        [-3.05, 0.40, 1.44, 1.52, 1.05, 1.50, 1.30, 1.05, 2.02],
        [-2.55, 0.40, 1.44, 1.54, 1.08, 1.48, 1.55, 1.02, 2.30],
        [-1.75, 0.40, 1.44, 1.56, 1.08, 1.48, 1.58, 1.48, 2.38],
        [-0.85, 0.40, 1.44, 1.56, 1.08, 1.48, 1.58, 1.48, 2.38],
        [0.10, 0.40, 1.40, 1.52, 1.06, 1.44, 1.62, 1.34, 2.44],
        [0.85, 0.40, 1.36, 1.46, 1.02, 1.38, 1.50, 1.24, 2.10],
        [1.85, 0.40, 1.34, 1.44, 1.00, 1.34, 1.42, 1.18, 1.92],
        [2.85, 0.42, 1.28, 1.36, 0.96, 1.24, 1.30, 1.02, 1.60],
        [3.55, 0.44, 1.05, 1.10, 0.90, 0.98, 1.02, 0.72, 1.30],
        [4.30, 0.50, 0.45, 0.48, 0.55, 0.44, 0.55, 0.30, 0.62]
    ].map(([z, yb, wb, wl, yl, wu, ys, wt, yt]) => ({ z, yb, wb, wl, yl, wu, ys, wt, yt }));
 
    const KEYS = ['yb', 'wb', 'wl', 'yl', 'wu', 'ys', 'wt', 'yt'];
    const at = (z, key) => {
        for (let i = 0; i < table.length - 1; i++) {
            const a = table[i], b = table[i + 1];
            if (z >= a.z && z <= b.z) {
                const t = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z);
                return a[key] + (b[key] - a[key]) * t;
            }
        }
        return table[table.length - 1][key];
    };
    const ringOf = (s) => {
        const right = [[s.wb, s.yb], [s.wl, s.yb + 0.2], [s.wl, s.yl], [s.wu, s.yl + 0.04], [s.wu, s.ys], [s.wt, s.yt]];
        const left = right.map(([x, y]) => [-x, y]).reverse();
        return [...right, ...left].map(([x, y]) => V(x, y, s.z));
    };
    const stationAt = (z) => {
        const s = { z };
        for (const k of KEYS) s[k] = at(z, k);
        return s;
    };
    const R = (edge, z, u, s = 1) => {
        const ring = ringOf(stationAt(z));
        const p = lerp(ring[edge], ring[edge + 1], u);
        p.x *= s;
        return p;
    };
    const loft = (edgeList, caps) => {
        const rings = table.map(ringOf);
        const n = rings[0].length;
        const verts = [];
        const tri = (a, b, c) => verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        for (let i = 0; i < rings.length - 1; i++) {
            const a = rings[i], b = rings[i + 1];
            for (const j of edgeList) {
                const k = (j + 1) % n;
                tri(a[j], a[k], b[k]);
                tri(a[j], b[k], b[j]);
            }
        }
        if (caps) {
            for (const [ring, front] of [[rings[0], true], [rings[rings.length - 1], false]]) {
                const c = ring.reduce((acc, p) => acc.add(p), V(0, 0, 0)).multiplyScalar(1 / ring.length);
                for (let k = 0; k < n; k++) {
                    const p = ring[k], q = ring[(k + 1) % n];
                    if (front) tri(c, q, p); else tri(c, p, q);
                }
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        return toCreasedNormals(g, 0.5);
    };
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        slab(R(edge, z0, u0, s), R(edge, z1, u0, s), R(edge, z1, u1, s), R(edge, z0, u1, s), thick, mat, hint);
 
    // ------------------------------------------------------------------
    // Emit the lofted hull directly (edge indices 0..11 as in ringOf:
    // 0-2 right flank, 3-7 roofline right-to-left, 8-11 left flank).
    // Split into two materials the way buildMIV does: dark roof/cab
    // panel vs. lower armor skirt.
    // ------------------------------------------------------------------
    put(loft([3, 4, 5, 6, 7], false), M.paint);
    put(loft([0, 1, 2, 8, 9, 10, 11], false), M.armor);
    put(loft([], true), M.armor);
 
    // shared context passed to every detail sub-builder below
    const ctx = {
        PI, V, lerp, table, at, stationAt, ringOf, R, patch,
        put, box, rbox, cyl, rod, bar, bolt, slab, framedPanel,
        M, headLampMat, tailLampMat, amberMat, body, bodyGroup
    };
 
    buildTIV2Nose(ctx);
    buildTIV2Cab(ctx);
    buildTIV2SideArmor(ctx);
    buildTIV2Turret(ctx);
 
    for (const x of [-1.05, 1.05]) {
        addWheel(group, x, WHEEL_Y, -2.45, TIRE_R, 0.36);
        addWheel(group, x, WHEEL_Y, 1.5, TIRE_R, 0.36);
        addWheel(group, x, WHEEL_Y, 2.55, TIRE_R, 0.36);
    }
 
    body.flush();
    bodyGroup.rotation.y = Math.PI
    return bodyGroup;
}

function buildTIV2Nose(ctx) {
    const { box, rbox, cyl, bolt, patch, V, PI, M, headLampMat, amberMat } = ctx;
 
    rbox(1.9, 0.2, 0.12, M.armor, [0, 0.64, -4.24], [0, 0, 0], 0.03);
    rbox(1.3, 0.06, 0.08, M.steel, [0, 0.56, -4.28], [0, 0, 0], 0.02);
    box(0.8, 0.08, 0.03, M.mesh, [0, 0.72, -4.3]);
 
    for (const s of [-1, 1]) {
        cyl(0.07, 0.07, 0.03, 14, M.steel, [s * 0.72, 0.66, -4.3], [PI / 2, 0, 0]);
        cyl(0.05, 0.05, 0.05, 14, headLampMat, [s * 0.72, 0.66, -4.31], [PI / 2, 0, 0]);
        rbox(0.09, 0.13, 0.13, M.red, [s * 0.36, 0.55, -4.31], [0, 0, 0], 0.02);
        cyl(0.045, 0.045, 0.04, 10, amberMat, [s * 1.0, 0.86, -4.05], [PI / 2, 0, 0.3 * s]);
        bolt([s * 0.85, 0.64, -4.28], V(0, 0, -1));
        patch(1, -4.22, -3.6, 0.08, 0.92, 0.03, M.plate, V(s, 0, -0.4), s);
    }
}
function buildTIV2Cab(ctx) {
    const { R, framedPanel, rod, rbox, V, M, at, bodyGroup } = ctx;

    const windshield = new THREE.Mesh(
        new THREE.BoxGeometry(2.0, 0.65, 0.06),
        M.glassBlue
    );
    windshield.position.set(0, 2.2, 0.8);
    windshield.rotation.x = -1.2;
    bodyGroup.add(windshield);

    const windshieldFrameMat = new THREE.MeshStandardMaterial({
        color: 0x171a1d,
        metalness: 0.9,
        roughness: 0.25
    });

    const windshieldFrame = new THREE.Group();
    windshieldFrame.position.set(0, 2.2, 0.8);
    windshieldFrame.rotation.x = -1.2;
    bodyGroup.add(windshieldFrame);

    const frameThickness = 0.08;
    const frameWidth = 2.15;
    const frameHeight = 0.8;

    const topFrame = new THREE.Mesh(
        new THREE.BoxGeometry(frameWidth, frameThickness, 0.1),
        windshieldFrameMat
    );
    topFrame.position.set(0, frameHeight / 2, 0);
    windshieldFrame.add(topFrame);

    const bottomFrame = new THREE.Mesh(
        new THREE.BoxGeometry(frameWidth, frameThickness, 0.1),
        windshieldFrameMat
    );
    bottomFrame.position.set(0, -frameHeight / 2, 0);
    windshieldFrame.add(bottomFrame);

    for (const x of [-frameWidth / 2, frameWidth / 2]) {
        const sideFrame = new THREE.Mesh(
            new THREE.BoxGeometry(frameThickness, frameHeight, 0.1),
            windshieldFrameMat
        );
        sideFrame.position.set(x, 0, 0);
        windshieldFrame.add(sideFrame);
    }

    const centerFrame = new THREE.Mesh(
        new THREE.BoxGeometry(frameThickness, frameHeight, 0.12),
        windshieldFrameMat
    );
    centerFrame.position.set(0, 0, 0);
    windshieldFrame.add(centerFrame);

    const windshieldBars = new THREE.Group();
    windshieldBars.position.set(0, 2.2, 0.72);
    windshieldBars.rotation.x = -1.2;
    bodyGroup.add(windshieldBars);

    const windshieldBarMat = new THREE.MeshStandardMaterial({
        color: 0x171a1d,
        metalness: 0.9,
        roughness: 0.25
    });

    for (const y of [-0.22, 0, 0.22]) {
        const bar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.035, 0.035, 2.05, 10),
            windshieldBarMat
        );
        bar.rotation.z = Math.PI / 2;
        bar.position.set(0, y, 0);
        windshieldBars.add(bar);
    }
    const redSpotMat = new THREE.MeshStandardMaterial({
    color: 0x550000,
    emissive: 0xff0000,
    emissiveIntensity: 6,
    metalness: 0.3,
    roughness: 0.2
});

const redHousingMat = new THREE.MeshStandardMaterial({
    color: 0x111416,
    metalness: 0.9,
    roughness: 0.25
});

for (const x of [-1.2,1.2]) {
    const redLamp = new THREE.Group();
    redLamp.position.set(x, 2.35, 0.65);
    bodyGroup.add(redLamp);

    const housing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.15, 0.18, 12),
        redHousingMat
    );
    housing.rotation.x = Math.PI / 2;
    housing.position.z = -0.08;
    redLamp.add(housing);

    const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.095, 0.095, 0.035, 16),
        redSpotMat
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.z = 0.025;
    redLamp.add(lens);

    const redSpotLight = new THREE.SpotLight(
        0xff0000,
        10,
        7,
        Math.PI / 10,
        0.35,
        1.5
    );

    redSpotLight.position.set(0, 0, 0.04);
    redSpotLight.target.position.set(0, -0.15, 6);

    redLamp.add(redSpotLight);
    redLamp.add(redSpotLight.target);
}

    for (const x of [-0.75, -0.38, 0, 0.38, 0.75]) {
        const bar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.035, 0.035, 0.65, 10),
            windshieldBarMat
        );
        bar.position.set(x, 0, 0);
        windshieldBars.add(bar);
    }

    const wsPoint = (t, side) => {
        const z = -2.55 + 1.0 * t;
        return V(side * (at(z, 'wt') - 0.05), 1.45 + 0.75 * t, z);
    };

    framedPanel(
        wsPoint(0.08, -1),
        wsPoint(0.08, 1),
        wsPoint(0.92, 1),
        wsPoint(0.92, -1),
        V(0, 0.75, -0.6),
        M.armor,
        { size: 0.06, uprights: [0.5] }
    );

    for (const s of [-1, 1]) {
        rod(
            V(s * 0.1, 1.7, -2.15),
            V(s * 0.8, 1.9, -1.95),
            0.012,
            M.armor,
            5
        );

        for (const [z0, z1] of [[-1.75, -1.15], [-1.0, -0.4], [-0.25, 0.35]]) {
            framedPanel(
                R(4, z0, 0.18, s),
                R(4, z1, 0.18, s),
                R(4, z1, 0.86, s),
                R(4, z0, 0.86, s),
                V(s, 0.3, 0),
                M.armor,
                { size: 0.05, grate: 3 }
            );
        }
    }

    rbox(1.7, 0.06, 0.15, M.armor, [0, 2.44, -0.35], [0, 0, 0], 0.02);

    for (const x of [-0.75, -0.35, 0, 0.35, 0.75]) {
        rbox(0.05, 0.08, 0.5, M.steel, [x, 2.46, -0.35], [0, 0, 0], 0.015);
    }
    const radiatorGroup = new THREE.Group();
radiatorGroup.position.set(0, 1.5, 3);
radiatorGroup.rotation.x = -1.2;
bodyGroup.add(radiatorGroup);

const radiatorFrameMat = new THREE.MeshStandardMaterial({
    color: 0x111416,
    metalness: 0.9,
    roughness: 0.28
});

const radiatorStripeMat = new THREE.MeshStandardMaterial({
    color: 0x252a2e,
    metalness: 0.85,
    roughness: 0.3
});

const radiatorDarkMat = new THREE.MeshStandardMaterial({
    color: 0x080a0b,
    metalness: 0.75,
    roughness: 0.4
});

// recessed radiator panel
const radiatorPanel = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 0.58, 0.08),
    radiatorDarkMat
);
radiatorGroup.add(radiatorPanel);

// outer frame
for (const y of [-0.32, 0.32]) {
    const frame = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.07, 0.13),
        radiatorFrameMat
    );
    frame.position.y = y;
    radiatorGroup.add(frame);
}

for (const x of [-0.75, 0.75]) {
    const frame = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.7, 0.13),
        radiatorFrameMat
    );
    frame.position.x = x;
    radiatorGroup.add(frame);
}

// vertical radiator fins
for (let x = -0.55; x <= 0.55; x += 0.16) {
    const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.54, 0.07),
        radiatorStripeMat
    );
    stripe.position.set(x, 0, 0.055);
    radiatorGroup.add(stripe);

    const yellowLightMat = new THREE.MeshStandardMaterial({
    color: 0x665500,
    emissive: 0xffcc00,
    emissiveIntensity: 5,
    metalness: 0.3,
    roughness: 0.2
});

const yellowHousingMat = new THREE.MeshStandardMaterial({
    color: 0x111416,
    metalness: 0.9,
    roughness: 0.25
});

for (const x of [-0.95, 0.95]) {
    const yellowLamp = new THREE.Group();
    yellowLamp.position.set(x, 0, 0.08);
    radiatorGroup.add(yellowLamp);

    const housing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.14, 0.16, 12),
        yellowHousingMat
    );
    housing.rotation.x = -1;
    housing.position.z = -0.06;
    yellowLamp.add(housing);

    const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.085, 0.035, 16),
        yellowLightMat
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.z = 0.025;
    yellowLamp.add(lens);

    const yellowSpotLight = new THREE.SpotLight(
        0xffcc00,
        7,
        5,
        Math.PI / 9,
        0.35,
        1.5
    );

    yellowSpotLight.position.set(0, 0, 0.04);
    yellowSpotLight.target.position.set(0, 0, 5);

    yellowLamp.add(yellowSpotLight);
    yellowLamp.add(yellowSpotLight.target);
}
}
}
function buildTIV2SideArmor(ctx) {
    const { rbox, bolt, M, V } = ctx;
    for (const s of [-1, 1]) {
        for (let i = 0; i < 8; i++) {
            bolt([s * 1.56, 1.7 - i * 0.18, -3.0 + i * 0.05], V(s, 0, 0));
            bolt([s * 1.56, 1.7 - i * 0.18, 2.3], V(s, 0, 0));
        }
        for (const z of [-2.85, 1.1, 2.55]) {
            rbox(0.14, 0.3, 0.85, M.darkSteel, [s * 1.6, 0.62, z], [0, 0, 0], 0.04);
        }
        rbox(0.05, 0.5, 1.1, M.steel, [s * 1.62, 0.5, 1.85], [0, 0, 0], 0.02);
    }
}
function buildTIV2Turret(ctx) {
    const { cyl, framedPanel, bolt, V, lerp, PI, M } = ctx;
    const tz = -0.85;
 
    const canopyY0 = 2.5, canopyY1 = 3, canopyRb = 0.78, canopyRt = 0.58;
    cyl(0.86, 0.86, 0.06, 8, M.steel, [0, 2.48, tz], [0, PI / 8, 0]);
    cyl(canopyRt, canopyRb, canopyY1 - canopyY0, 8, M.darkSteel, [0, (canopyY0 + canopyY1) / 2, tz], [0, PI / 8, 0]);
    cyl(0.38, 0.6, 0.16, 8, M.dome, [0, 3.02, tz], [0, PI / 8, 0]);
 
    const vert = (ang, r, y) => V(Math.sin(ang) * r, y, tz + Math.cos(ang) * r);
    for (let m = 1; m < 8; m++) {
        const c = m * PI / 4;
        const b0 = vert(c - PI / 8, canopyRb, canopyY0);
        const b1 = vert(c + PI / 8, canopyRb, canopyY0);
        const t1 = vert(c + PI / 8, canopyRt, canopyY1);
        const t0 = vert(c - PI / 8, canopyRt, canopyY1);
        const pick = (u, v) => lerp(lerp(b0, b1, u), lerp(t0, t1, u), v);
        framedPanel(pick(0.14, 0.14), pick(0.86, 0.14), pick(0.86, 0.88), pick(0.14, 0.88),
            V(Math.sin(c) * 0.93, 0.36, Math.cos(c) * 0.93), M.armor,
            { size: 0.04, glass: M.glassBlue, uprights: (m >= 3 && m <= 5) ? [0.5] : [] });
    }
}

const TIV_DEPLOY_TIME = 5;
const TIV_ARMOR_COVER_THRESHOLD = 0.55;
let tivDeploymentState = 'retracted';
let tivDeploymentProgress = 0;
let tivDeploymentArmor = null;
let tivDeploymentButton = null;
const tivWheels = [];

buildTwistexStyleCar(vehicleStyleGroups[0]);
buildHeavyDutyChaser(vehicleStyleGroups[1]);
buildMIV(vehicleStyleGroups[2]);
buildTIV(vehicleStyleGroups[3]);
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

function createTIVDeploymentArmor(group) {
    const armorGroup = new THREE.Group();

    const deploymentArmorMat = new THREE.MeshStandardMaterial({
        color: 0x15191c, metalness: 0.9, roughness: 0.3
    });
    const armorTrimMat = new THREE.MeshStandardMaterial({
        color: 0x30363a, metalness: 0.92, roughness: 0.24
    });
    const hydraulicMat = new THREE.MeshStandardMaterial({
        color: 0x8a8f94, metalness: 0.95, roughness: 0.18
    });
    const spikeMat = new THREE.MeshStandardMaterial({
        color: 0x1c1f22, metalness: 0.85, roughness: 0.22
    });
    const spikeTipMat = new THREE.MeshStandardMaterial({
        color: 0xb7bcc0, metalness: 0.95, roughness: 0.12
    });

    const rounded = (x, y, z, r = 0.07) => new RoundedBoxGeometry(x, y, z, 5, r);

    const bolt = (x, y, z, axis = 'z') => {
        const g = new THREE.CylinderGeometry(0.02, 0.02, 0.02, 6);
        const m = new THREE.Mesh(g, armorTrimMat);
        m.position.set(x, y, z);
        if (axis === 'z') m.rotation.x = Math.PI / 2;
        if (axis === 'x') m.rotation.z = Math.PI / 2;
        armorGroup.add(m);
    };

    const sideSkirts = [];

    for (const x of [-1, 1]) {
        const skirt = new THREE.Group();
        skirt.name = 'sideSkirt_' + (x < 0 ? 'L' : 'R');

        const panelLen = 6.6;
        const panel = new THREE.Mesh(
            rounded(0.08, 0.62, panelLen, 0.04),
            deploymentArmorMat
        );
        panel.position.set(0, -0.31, 0);
        panel.castShadow = true;
        panel.receiveShadow = true;
        skirt.add(panel);

        const panelTrim = new THREE.Mesh(
            rounded(0.1, 0.08, panelLen + 0.06, 0.02),
            armorTrimMat
        );
        panelTrim.position.set(0, -0.6, 0);
        skirt.add(panelTrim);

        for (const z of [-2.2, -0.75, 0.75, 2.2]) {
            const seam = new THREE.Mesh(
                rounded(0.1, 0.62, 0.03, 0.01),
                armorTrimMat
            );
            seam.position.set(0, -0.31, z);
            skirt.add(seam);
        }
        skirt.position.set(x * 1.58, 0.62, -0.2);
        skirt.userData.stowY = 0.62;
        skirt.userData.deployY = 0.08;

        armorGroup.add(skirt);
        sideSkirts.push(skirt);
    }

    const makeSpike = (x, z) => {
        const spike = new THREE.Group();
        spike.name = 'anchorSpike';

        const bracket = new THREE.Mesh(
            rounded(0.46, 0.26, 0.5, 0.04),
            deploymentArmorMat
        );
        bracket.position.set(0, 0.62, 0);
        bracket.castShadow = true;
        bracket.receiveShadow = true;
        spike.add(bracket);

        for (const dx of [-0.16, 0.16]) {
            for (const dz of [-0.18, 0.18]) {
                const b = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.018, 0.018, 0.02, 6),
                    armorTrimMat
                );
                b.position.set(dx, 0.75, dz);
                spike.add(b);
            }
        }

        const sleeve = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.13, 0.5, 12),
            hydraulicMat
        );
        sleeve.position.set(0, 0.36, 0);
        sleeve.castShadow = true;
        spike.add(sleeve);

        const ramShaft = new THREE.Group();
        ramShaft.name = 'ramShaft';

        const shaft = new THREE.Mesh(
            new THREE.CylinderGeometry(0.07, 0.07, 0.9, 10),
            hydraulicMat
        );
        shaft.position.set(0, -0.45, 0);
        shaft.castShadow = true;
        ramShaft.add(shaft);

        const spikeShaft = new THREE.Mesh(
            new THREE.CylinderGeometry(0.075, 0.055, 0.55, 10),
            spikeMat
        );
        spikeShaft.position.set(0, -1.16, 0);
        spikeShaft.castShadow = true;
        ramShaft.add(spikeShaft);

        const tip = new THREE.Mesh(
            new THREE.ConeGeometry(0.09, 0.34, 10),
            spikeTipMat
        );
        tip.position.set(0, -1.6, 0);
        tip.rotation.x = Math.PI;
        tip.castShadow = true;
        ramShaft.add(tip);

        for (let i = 0; i < 3; i++) {
            const a = i * Math.PI * 2 / 3;
            const barb = new THREE.Mesh(
                new THREE.ConeGeometry(0.035, 0.14, 6),
                spikeTipMat
            );
            barb.position.set(
                Math.cos(a) * 0.06,
                -1.46,
                Math.sin(a) * 0.06
            );
            barb.rotation.x = Math.PI * 0.62;
            barb.rotation.y = -a;
            ramShaft.add(barb);
        }

        ramShaft.position.set(0, 0.1, 0);
        ramShaft.userData.stowY = 0.1;
        ramShaft.userData.deployY = -0.85;

        spike.add(ramShaft);
        spike.userData.ramShaft = ramShaft;
        spike.position.set(x, 0, z);

        return spike;
    };

    const spikePositions = [
        [-1.55, -1.55],
        [1.55, -1.55],
        [-1.55, 2.9],
        [1.55, 2.9]
    ];

    const anchorSpikes = spikePositions.map(([x, z]) => {const spike = makeSpike(x, z);armorGroup.add(spike);
    return spike;
    });
      
    const rearDeploymentArmor = new THREE.Group();
    rearDeploymentArmor.name = 'rearDeploymentArmor';
      
    const rearSections = [
    [-1.18, 4.30],
    [-0.82, 4.05],
    [-0.42, 3.88],
    [0, 3.82],
    [0.42, 3.88],
    [0.82, 4.05],
    [1.18, 4.30]
];

for (let i = 0; i < rearSections.length - 1; i++) {
    const [x1, z1] = rearSections[i];
    const [x2, z2] = rearSections[i + 1];

    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.sqrt(dx * dx + dz * dz);

    const plate = new THREE.Mesh(
        rounded(len + 0.30, 0.7, 0.16, 0.045),
        deploymentArmorMat
    );

    plate.position.set(
        (x1 + x2) * 0.5,
        -0.05,
        (z1 + z2) * 0.5
    );

    plate.rotation.y = Math.atan2(dz, dx);

    plate.castShadow = true;
    plate.receiveShadow = true;

    rearDeploymentArmor.add(plate);
}

      const rearTrimSections = [
        [-1.20, 4.30],
        [-0.84, 4.05],
        [-0.43, 3.88],
        [0, 3.82],
        [0.43, 3.88],
        [0.84, 4.05],
        [1.20, 4.30]
    ];

    for (let i = 0; i < rearTrimSections.length - 1; i++) {
        const [x1, z1] = rearTrimSections[i];
        const [x2, z2] = rearTrimSections[i + 1];
    
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.sqrt(dx * dx + dz * dz);
    
        const trim = new THREE.Mesh(
            rounded(len + 0.06, 0.11, 0.1, 0.025),
            armorTrimMat
        );
      
        trim.position.set(
            (x1 + x2) * 0.5,
            -0.40,
            (z1 + z2) * 0.5
        );
      
        trim.rotation.y = Math.atan2(dz, dx);
        rearDeploymentArmor.add(trim);
    }

    const tailLight = new THREE.Mesh(
        rounded(1.75, 0.14, 0.08, 0.025),
        redLightMat
    );
    tailLight.position.set(0, 0, 4.39);
    rearDeploymentArmor.add(tailLight);

    for (const x of [-0.9, 0.9]) {
        const verticalTrim = new THREE.Mesh(
            rounded(0.18, 1.0, 0.22, 0.04),
            armorTrimMat
        );
      
        verticalTrim.position.set(
            x,
            0.18,
            4.02
        );
      
        verticalTrim.rotation.y = x < 0
            ? -0.35
            : 0.35;
      
        verticalTrim.castShadow = true;
        verticalTrim.receiveShadow = true;
        rearDeploymentArmor.add(verticalTrim);
    }

    armorGroup.add(rearDeploymentArmor);

    armorGroup.userData.sideSkirts = sideSkirts;
    armorGroup.userData.anchorSpikes = anchorSpikes;

    group.add(armorGroup);
    armorGroup.position.y = -0.15;
    armorGroup.visible = true;

    return armorGroup;
}

function deployTIVArmor(armorGroup, t) {
    const k = THREE.MathUtils.clamp(t, 0, 1);

    for (const skirt of armorGroup.userData.sideSkirts || []) {
        skirt.position.y = THREE.MathUtils.lerp(
            skirt.userData.stowY,
            skirt.userData.deployY,
            k
        );
    }

    for (const spike of armorGroup.userData.anchorSpikes || []) {
        const ram = spike.userData.ramShaft;
        if (ram) {
            ram.position.y = THREE.MathUtils.lerp(
                ram.userData.stowY,
                ram.userData.deployY,
                k
            );
        }
    }
}
tivDeploymentArmor=createTIVDeploymentArmor(vehicleStyleGroups[3]);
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
function updateTIVDeployment(dt){
    if(currentTierIndex!==3){
        tivDeploymentState='retracted';
        tivDeploymentProgress=0;
        return;
    }

    if(tivDeploymentState==='deploying'){
        tivDeploymentProgress=THREE.MathUtils.clamp(tivDeploymentProgress+dt/TIV_DEPLOY_TIME,0,1);
    }else if(tivDeploymentState==='retracting'){
        tivDeploymentProgress=THREE.MathUtils.clamp(tivDeploymentProgress-dt/TIV_DEPLOY_TIME,0,1);
    }

    const p=THREE.MathUtils.smoothstep(tivDeploymentProgress,0,1);
    const armorY=THREE.MathUtils.lerp(1.75,0.72,p);

    tivDeploymentArmor.visible=true;

    for(const part of tivDeploymentArmor.children){
        part.position.y=armorY;
    }

    if(tivDeploymentState==='deploying'&&tivDeploymentProgress>=1){
        tivDeploymentState='deployed';
        tivDeploymentProgress=1;
        for(const part of tivDeploymentArmor.children)part.position.y=0.72;
        vehicle.velocity=0;
        vehicle.externalVelocity.set(0,0,0);
    }

    if(tivDeploymentState==='retracting'&&tivDeploymentProgress<=0){
        tivDeploymentState='retracted';
        tivDeploymentProgress=0;
        for(const part of tivDeploymentArmor.children)part.position.y=1.75;
        vehicle.velocity=0;
        vehicle.externalVelocity.set(0,0,0);
    }

    if(tivDeploymentState==='deployed'){
        for(const part of tivDeploymentArmor.children)part.position.y=0.72;
    }

    if(tivDeploymentState==='retracted'){
        for(const part of tivDeploymentArmor.children)part.position.y=1.75;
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
const TORNADO_DANGER_RADIUS = 40;
const TORNADO_PROBE_RADIUS = 28;
const DANGER_RADIUS_BY_TIER = [1.4, 1.2, 1,0.8];
const TORNADO_CHECK_INTERVAL = 90;
const TORNADO_DIRECTION_INTERVAL = 20;
const TORNADO_DIRECTION_CHANCE = 0.5;
const MAX_DIRECTION_CHANGE = THREE.MathUtils.degToRad(45);
const TORNADO_SPEED_INTERVAL = 30;
const TORNADO_DAMAGE_INTERVAL = 2;
const TORNADO_FADE_DURATION = 12;
const TORNADO_BOUNDARY = groundSize / 2;
const TORNADO_OUTER_ZONE_WIDTH = 10;
const VORTEX_TANGENTIAL_SCALE = 3.4;  // how hard the swirl sweeps you sideways
const VORTEX_RADIAL_SUCTION_SCALE = 2.4; // inward pull toward the funnel
const VORTEX_OUTER_SUCTION_SCALE = 1.6; // long-range pull across the outer wind field
const VORTEX_SUCTION_BY_CLASS = { EF3: 1.5, EF4: 2.25, EF5: 3.25 };
const VORTEX_DRAG_SCALE = 1.5;         // how much forward speed bleeds off in the wind field
const VORTEX_EJECTION_SCALE = 1.5;     // extra radial kick for violent (EF4/EF5) cores
const VORTEX_LIFT_SCALE = 40;          // upward draft strength at the vortex core
const VORTEX_LIFT_BY_CLASS_AND_TIER = {
  EF3: [20, 5, null,null],
  EF4: [40, 20, null,null],
  EF5: [100, 40, null,null],
};
const VEHICLE_GRAVITY = 18.8;
const CORE_LAUNCH_UPWARD_SPEED = 18;
const CORE_LAUNCH_SPEED_BY_CLASS = {EF3:6, EF4: 24, EF5: 32 };
const CORE_LAUNCH_DELAY = 1.25;
const PROBE_ZONE_DRAG_SCALE = 5.5;     // extra speed loss inside the green probe line
const RED_ZONE_PULL_SPEED_BY_CLASS = {
  EF3: [40, 15, 0,0],
  EF4: [80, 30, 0,0],
  EF5: [160, 80, 5,0],
};
const RED_ZONE_DECELERATION_BY_TIER=[5,5,4,3];
const RED_ZONE_PULL_RESPONSE = 3;
const RED_ZONE_TANGENTIAL_SPEED_BY_CLASS = {
  EF1: [0, 0, 0,0],
  EF2: [5, 0, 0,0],
  EF3: [30, 10, 0,0],
  EF4: [60, 30, 0,0],
  EF5: [100, 60, 5,0],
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
  { name: 'EF5', chance: 10, size: 5, reward: 4000, repel: 100, repelByTier: [100, 65, 15, 0], damageByTier: [40, 30, 12, 1], nearbyDamageByTier: [20, 12, 5, 0], coreDecelerationByTier: [15, 10, 5, 2], coreRepel: 500 },
];
const TIV_UNDEPLOYED_REPEL = { EF1: 0, EF2: 0, EF3: 0, EF4: 3, EF5: 7 };
const TIV_UNDEPLOYED_DANGER_DAMAGE = { EF1: 0, EF2: 0, EF3: 0, EF4: 2, EF5: 5 };
const TIV_UNDEPLOYED_NEARBY_DAMAGE = { EF1: 0, EF2: 0, EF3: 0, EF4: 1, EF5: 2 };

function chooseTornadoClass() {
  const roll = Math.random() * 100;
  let chanceTotal = 0;
  for (const tornadoClass of TORNADO_CLASSES) {
    chanceTotal += tornadoClass.chance;
    if (roll < chanceTotal) return tornadoClass;
  }
  return TORNADO_CLASSES[0];
}

function createTornado(nearPosition=vehicle.position,forcedClass=null,parent=null){
  const tornadoClass=forcedClass||chooseTornadoClass();

  if(!parent&&audioUnlocked){
    const spawnAlert=new Audio('alert.mp3');
    spawnAlert.volume=0.04;
    spawnAlert.play().catch(()=>{});
    const mobileAlert=new Audio('tornadoMobile.mp3');
    mobileAlert.volume=0.04;
    mobileAlert.play().catch(()=>{});
    const reportVoice=new Audio('tornadoReport.mp3');
    reportVoice.volume=0.4;
    setTimeout(()=>{reportVoice.play().catch(()=>{});},9000);
  }

  setRain(Math.random()<0.3);

  const group=new THREE.Group();
  const orbitAngle=Math.random()*Math.PI*2;
  const orbitRadius=parent?parent.dangerRadius*THREE.MathUtils.randFloat(0.55,0.85):0;

  if(parent){
    group.position.set(
      parent.group.position.x+Math.cos(orbitAngle)*orbitRadius,
      0,
      parent.group.position.z+Math.sin(orbitAngle)*orbitRadius
    );
  }else{
    const spawnAngle=Math.random()*Math.PI*2;
    const minimumSpawnDistance=Math.max(
      55,
      (TORNADO_DANGER_RADIUS+TORNADO_OUTER_ZONE_WIDTH)*tornadoClass.size+15
    );
    const spawnDistance=THREE.MathUtils.randFloat(
      minimumSpawnDistance,
      minimumSpawnDistance+25
    );
    group.position.set(
      nearPosition.x+Math.cos(spawnAngle)*spawnDistance,
      0,
      nearPosition.z+Math.sin(spawnAngle)*spawnDistance
    );
  }

  group.scale.set(
    3*tornadoClass.size,
    tornadoClass.size,
    3*tornadoClass.size
  );

  scene.add(group);

  const funnelMaterial=new THREE.MeshStandardMaterial({
    color:0xb9c5d0,
    transparent:true,
    opacity:0.38,
    roughness:1,
    metalness:0,
    side:THREE.DoubleSide,
    depthWrite:false
  });

  const funnel=new THREE.Mesh(
    new THREE.CylinderGeometry(3.5,14,80,32,6,true),
    funnelMaterial
  );
  funnel.position.y=40;
  funnel.rotation.x=Math.PI;
  funnel.castShadow=false;
  funnel.receiveShadow=false;
  group.add(funnel);

  const innerFunnelMaterial=new THREE.MeshStandardMaterial({
    color:0x435363,
    transparent:true,
    opacity:0.42,
    roughness:1,
    metalness:0,
    side:THREE.DoubleSide,
    depthWrite:false
  });

  const innerFunnel=new THREE.Mesh(
    new THREE.CylinderGeometry(2.2,8,54,24,5,true),
    innerFunnelMaterial
  );
  innerFunnel.position.y=27;
  innerFunnel.rotation.x=Math.PI;
  innerFunnel.castShadow=false;
  innerFunnel.receiveShadow=false;
  group.add(innerFunnel);

  const dustMaterial=new THREE.MeshStandardMaterial({
    color:0x8f8273,
    transparent:true,
    opacity:0.5,
    roughness:1,
    metalness:0,
    side:THREE.DoubleSide,
    depthWrite:false
  });

  const tornadoDust=new THREE.Mesh(
    new THREE.CylinderGeometry(13,3.2,1.8,72,4,true),
    dustMaterial
  );
  tornadoDust.position.y=0.9;
  tornadoDust.castShadow=false;
  tornadoDust.receiveShadow=false;
  group.add(tornadoDust);

  const dustParticleCount=Math.round(25+tornadoClass.size*10);
  const dustPositions=new Float32Array(dustParticleCount*3);
  const dustAngles=new Float32Array(dustParticleCount);
  const dustRadii=new Float32Array(dustParticleCount);
  const dustHeights=new Float32Array(dustParticleCount);

  for(let i=0;i<dustParticleCount;i++){
    dustAngles[i]=Math.random()*Math.PI*2;
    dustRadii[i]=THREE.MathUtils.randFloat(3.5,14);
    dustHeights[i]=THREE.MathUtils.randFloat(0.15,3.2);

    dustPositions[i*3]=Math.cos(dustAngles[i])*dustRadii[i];
    dustPositions[i*3+1]=dustHeights[i];
    dustPositions[i*3+2]=Math.sin(dustAngles[i])*dustRadii[i];
  }

  const dustParticleGeometry=new THREE.BufferGeometry();
  dustParticleGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(dustPositions,3)
  );

  const dustParticles=new THREE.Points(
    dustParticleGeometry,
    new THREE.PointsMaterial({
      color:0x887b6b,
      size:0.34,
      transparent:true,
      opacity:0.44,
      depthWrite:false
    })
  );

  dustParticles.userData={
    angles:dustAngles,
    radii:dustRadii,
    heights:dustHeights
  };

  dustParticles.castShadow=false;
  dustParticles.receiveShadow=false;
  group.add(dustParticles);

  const debris=new THREE.Group();

  const debrisCount=parent
    ? Math.max(12,Math.round(16*tornadoClass.size))
    : Math.max(10,Math.round(12*tornadoClass.size));

  for(let i=0;i<debrisCount;i++){
    const debrisMaterial=new THREE.MeshStandardMaterial({
      color:Math.random()<0.5?0x4a4f55:0x68635b,
      roughness:1,
      metalness:0
    });

    const piece=new THREE.Mesh(
      new THREE.BoxGeometry(
        0.35+Math.random()*0.7*tornadoClass.size,
        0.2+Math.random()*0.35*tornadoClass.size,
        0.35+Math.random()*0.7*tornadoClass.size
      ),
      debrisMaterial
    );

    const angle=(i/debrisCount)*Math.PI*2+Math.random()*0.3;
    const radius=5+(i%4)*2.5+Math.random()*1.5;

    piece.position.set(
      Math.cos(angle)*radius,
      3.5+(i%5)*5+Math.random()*1.5,
      Math.sin(angle)*radius
    );

    piece.rotation.set(
      Math.random()*Math.PI,
      Math.random()*Math.PI,
      Math.random()*Math.PI
    );

    piece.castShadow=false;
    piece.receiveShadow=false;
    debris.add(piece);
  }

  group.add(debris);

  const cloudCluster=new THREE.Group();

  const tornadoCloudGeometry=new THREE.SphereGeometry(5,16,10);

  const tornadoCloudMaterial=new THREE.MeshStandardMaterial({
    color:0x627283,
    roughness:1,
    metalness:0,
    transparent:true,
    opacity:0.72,
    depthWrite:false
  });

  const isTinySubtornado=
    parent&&tornadoClass.name==='EF0.5';

  const isEf1=
    tornadoClass.name==='EF1';

  const cloudCount=
    isTinySubtornado
      ? 14
      : isEf1
      ? 6
      : Math.max(10,Math.round(8+tornadoClass.size*6));

  for(let i=0;i<cloudCount;i++){
    const cloudPuff=new THREE.Mesh(
      tornadoCloudGeometry,
      tornadoCloudMaterial
    );

    const cloudAngle=
      (i/cloudCount)*Math.PI*2+
      THREE.MathUtils.randFloat(-0.12,0.12);

    const cloudRadius=
      isEf1
        ? THREE.MathUtils.randFloat(9,14)
        : THREE.MathUtils.randFloat(4,8)*
          (isTinySubtornado?1:tornadoClass.size);

    cloudPuff.position.set(
      Math.cos(cloudAngle)*cloudRadius,
      isEf1
        ? THREE.MathUtils.randFloat(38,42)
        : 38+
          THREE.MathUtils.randFloatSpread(
            isTinySubtornado?3.5:2.5
          )*tornadoClass.size,
      Math.sin(cloudAngle)*cloudRadius
    );

    cloudPuff.scale.set(
      THREE.MathUtils.randFloat(1.1,2.1),
      THREE.MathUtils.randFloat(0.5,0.9),
      THREE.MathUtils.randFloat(0.8,1.4)
    );

    cloudPuff.rotation.y=Math.random()*Math.PI*2;
    cloudPuff.castShadow=false;
    cloudPuff.receiveShadow=false;

    cloudCluster.add(cloudPuff);
  }

  cloudCluster.position.y=parent?22/tornadoClass.size:62;

  if(parent){
    cloudCluster.scale.setScalar(isTinySubtornado?1:0.65);
  }

  if(tornadoClass.size<1){
    cloudCluster.scale.y/=tornadoClass.size;
  }

  cloudCluster.rotation.y=Math.random()*Math.PI*2;
  group.add(cloudCluster);

  const dangerRing=new THREE.Mesh(
    new THREE.RingGeometry(
      TORNADO_DANGER_RADIUS,
      TORNADO_DANGER_RADIUS+0.5,
      64
    ),
    new THREE.MeshBasicMaterial({
      color:0xff4d4d,
      transparent:true,
      opacity:0.75,
      side:THREE.DoubleSide,
      depthWrite:false
    })
  );

  dangerRing.rotation.x=-Math.PI/2;
  dangerRing.scale.set(1/3,1/3,1/3);
  dangerRing.position.y=0.05;
  dangerRing.castShadow=false;
  dangerRing.receiveShadow=false;
  group.add(dangerRing);

  const probeZone=new THREE.Mesh(
    new THREE.RingGeometry(9,9.4,64),
    new THREE.MeshBasicMaterial({
      color:0x4dff88,
      transparent:true,
      opacity:0.75,
      side:THREE.DoubleSide,
      depthWrite:false
    })
  );

  probeZone.rotation.x=-Math.PI/2;
  probeZone.scale.set(1/3,1/3,1/3);
  probeZone.position.y=0.06;
  probeZone.castShadow=false;
  probeZone.receiveShadow=false;
  group.add(probeZone);

  group.traverse(object=>{
    object.castShadow=false;
    object.receiveShadow=false;

    if(object.material){
      const materials=Array.isArray(object.material)
        ? object.material
        : [object.material];

      materials.forEach(material=>{
        material.userData.baseOpacity=material.opacity;
        material.fog=
          tornadoClass.name!=='EF4'&&
          tornadoClass.name!=='EF5';
      });
    }
  });

  const tornado={
    class:tornadoClass,
    group,
    baseScale:group.scale.clone(),
    funnel,
    innerFunnel,
    tornadoDust,
    dustParticles,
    debris,
    cloudCluster,
    dangerRing,
    probeZone,
    age:0,
    lifetime:THREE.MathUtils.randFloat(90,270),
    directionTimer:0,
    speedTimer:0,
    damageTimer:0,
    coreHoldTime:0,
    speed:THREE.MathUtils.randFloat(3,5),
    dangerRadius:TORNADO_DANGER_RADIUS*tornadoClass.size,
    probeRadius:TORNADO_PROBE_RADIUS*tornadoClass.size,
    outerRadius:
      TORNADO_DANGER_RADIUS*tornadoClass.size+
      TORNADO_OUTER_ZONE_WIDTH*tornadoClass.size,
    coreRadius:
      TORNADO_PROBE_RADIUS*tornadoClass.size*0.45,
    direction:new THREE.Vector2(
      Math.cos(Math.random()*Math.PI*2),
      Math.sin(Math.random()*Math.PI*2)
    ),
    parent,
    orbitAngle,
    orbitRadius,
    orbitSpeed:THREE.MathUtils.randFloat(0.5,1.2),
    spinDirection:Math.random()<0.5?1:-1
  };

  tornadoes.push(tornado);

  if(!parent&&tornadoClass.name==='EF5'){
    for(let i=0;i<3;i++){
      createTornado(
        group.position,
        Math.random()<0.5?TORNADO_CLASSES[0]:EF05_CLASS,
        tornado
      );
    }
  }else if(!parent&&tornadoClass.name==='EF4'){
    createTornado(
      group.position,
      EF05_CLASS,
      tornado
    );
  }

  return tornado;
}
createTornado();

// ---------- Vegetation ----------
const TREE_CAP = 150;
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
const TREE_FLIGHT_DURATION = 5;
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
base.castShadow=true;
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
mainBody.castShadow=true;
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
    leg.castShadow=true;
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
base.castShadow=true;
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
body.castShadow=true;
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
    leg.castShadow=true;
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

function updateTornado(dt) {
  tornadoPopulationTimer += dt;
  if (tornadoPopulationTimer >= TORNADO_CHECK_INTERVAL) {
    tornadoPopulationTimer = 0;
    const mainTornadoCount = tornadoes.filter((tornado) => !tornado.parent).length;
    if (mainTornadoCount === 0) {createTornado();}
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
      tornado.group.position.x =tornado.parent.group.position.x +Math.cos(tornado.orbitAngle) * tornado.orbitRadius;
      tornado.group.position.z =tornado.parent.group.position.z +Math.sin(tornado.orbitAngle) * tornado.orbitRadius;
    } else {
      tornado.directionTimer += dt;
      tornado.speedTimer += dt;
      tornado.group.position.x +=tornado.direction.x * tornado.speed * dt;
      tornado.group.position.z +=tornado.direction.y * tornado.speed * dt;
      if (tornado.directionTimer >= TORNADO_DIRECTION_INTERVAL) {
        tornado.directionTimer = 0;
        if (Math.random() < TORNADO_DIRECTION_CHANCE) {
          const directionChange =(Math.random() * 2 - 1) * MAX_DIRECTION_CHANGE;
          tornado.direction.rotateAround(new THREE.Vector2(0, 0),directionChange);
        }
      }
    }

    if (
      !tornado.parent &&
      (
        Math.abs(tornado.group.position.x) > TORNADO_BOUNDARY ||
        Math.abs(tornado.group.position.z) > TORNADO_BOUNDARY
      )
    ) {
      scene.remove(tornado.group);
      tornadoes.splice(i, 1);
      continue;
    }

    if (tornado.speedTimer >= TORNADO_SPEED_INTERVAL) {
      tornado.speedTimer = 0;
      tornado.speed = THREE.MathUtils.clamp(tornado.speed + THREE.MathUtils.randFloat(-3, 3),3,5);
    }

    const fadeSource = tornado.parent || tornado;
    const fadeProgress = THREE.MathUtils.clamp((fadeSource.age - fadeSource.lifetime) / TORNADO_FADE_DURATION,0,1);
    const opacityScale = 1 - fadeProgress;
    const shrinkProgress =THREE.MathUtils.smoothstep(fadeProgress, 0, 1);
    const scaleFactor =THREE.MathUtils.lerp(1, 0.2, shrinkProgress);

    tornado.group.scale.copy(tornado.baseScale).multiplyScalar(scaleFactor);
    tornado.group.traverse((object) => {
      if (
        object.material &&
        object.material.userData.baseOpacity !== undefined
      ) {
        object.material.opacity =
          object.material.userData.baseOpacity * opacityScale;
      }
    });

    tornado.funnel.rotation.y += dt * 2.5;
    tornado.innerFunnel.rotation.y -= dt * 3.4;
    tornado.tornadoDust.rotation.y += dt * 1.8;
    tornado.debris.rotation.y += dt * 2.2;
    tornado.cloudCluster.rotation.y +=dt * (0.35 + tornado.class.size * 0.2);
    tornado.debris.position.y =Math.sin(tornado.age * 3) * 0.4;
    const dustPositions = tornado.dustParticles.geometry.attributes.position.array;
    const dustData = tornado.dustParticles.userData;
    for (let dustIndex = 0; dustIndex < dustData.angles.length; dustIndex++) {
      dustData.angles[dustIndex] += dt * (2.2 + dustIndex % 5 * 0.25) * tornado.spinDirection;
      const radius = dustData.radii[dustIndex] * (1 + Math.sin(tornado.age * 2 + dustIndex) * 0.08);
      dustPositions[dustIndex * 3] = Math.cos(dustData.angles[dustIndex]) * radius;
      dustPositions[dustIndex * 3 + 1] = dustData.heights[dustIndex] + Math.sin(tornado.age * 3 + dustIndex) * 0.3;
      dustPositions[dustIndex * 3 + 2] = Math.sin(dustData.angles[dustIndex]) * radius;
    }
    tornado.dustParticles.geometry.attributes.position.needsUpdate = true;

    if (!tornado.parent && fadeProgress >= 1) {
      scene.remove(tornado.group);
      tornadoes.splice(i, 1);
    }
  }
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
function updateHUD() {
  const coinValueEl = document.getElementById('coinCount');
  if (coinValueEl) {coinValueEl.textContent = coins;}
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
  TORNADO_CLASSES.forEach((tornadoClass) => {document.getElementById(`${tornadoClass.name.toLowerCase()}Count`).textContent = classCounts[tornadoClass.name];});
  const nearestTornado = tornadoes.reduce((nearest, tornado) => {
    const distance = vehicle.position.distanceTo(tornado.group.position);
    return !nearest || distance < nearest.distance ? { tornado, distance } : nearest;}, null);
  document.getElementById('stormDist').textContent = nearestTornado ? nearestTornado.distance.toFixed(0) : '--';
  const pct = nearestTornado? THREE.MathUtils.clamp(1 - (nearestTornado.distance - nearestTornado.tornado.probeRadius) / 60, 0, 1) * 100: 0;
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
const MINIMAP_COLORS = {EF1: '#8fd6ff',EF2: '#ffd24d',EF3: '#ff9d3d',EF4: '#ff4d4d',EF5: '#ff00ff'};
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

  tornadoes.forEach((tornado) => {
  const dx = tornado.group.position.x - vehicle.position.x;
  const dz = tornado.group.position.z - vehicle.position.z;
  const distance = Math.hypot(dx, dz);

  if (distance > MINIMAP_RANGE + tornado.dangerRadius) return;

  const p = worldToLocal(
    tornado.group.position.x,
    tornado.group.position.z
  );

  const color = MINIMAP_COLORS[tornado.class.name] || '#ffffff';

  const tornadoRadius = tornado.dangerRadius * scale;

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
  const cameraDistance = 11;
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

  const radar = vehicleGroup.getObjectByName("radarDishGroup");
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
  updateWeather(dt);
  updateProbes(dt);
  updateHUD();
  updateMinimap();
  if (!fullMap.classList.contains('hidden')) {drawFullMap();}
  updateCamera(dt);
  composer.render();
}
animate();