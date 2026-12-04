import './hud.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FilmPass } from 'three/addons/postprocessing/FilmPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createCockpit } from './cockpit.js';
import { createRadarCockpit } from './radarCockpit.js';
import { createFarmDestruction } from './farmDestruction.js';
import { createHouseDestruction } from './houseDestruction.js';
import { createGroundCover } from './groundcover.js';
import { buildTIV, createTIVDeploymentArmor, deployTIVArmor } from './vehicles/TIV2.js';
import { buildMIV, deployAIVArms } from './vehicles/MIV3.js';
import { buildDominator3, deployDom3Armor, updateDom3Rigs } from './vehicles/DOM3.js';
import { buildDominator2, deployDom2Armor, updateDom2Rigs } from './vehicles/DOM2.js';
import { buildDominator1, deployDom1Armor, updateDom1Rigs } from './vehicles/DOM1.js';
import { buildRax, RAX_DIMS } from './vehicles/Rax.js';
import { buildTA, updateTA, TA_DEPLOY_LOWER_DISTANCE } from './vehicles/TA.js';
import { buildTitus, deployTitusArmor, updateTitus } from './vehicles/titus.js';
import { createRadarMap } from './radarMap.js';
import { createProbeResearch } from './probeResearch.js';
import { createRepairSystem } from './repairShop.js';
import { createFuelSystem } from './Fuel.js';
import { createPerfMonitor } from './perfMonitor.js';
import {getDevColorTime,createDevEventSystem,DEV_VEHICLE_TIER,buildDevInterceptor,addDevTag,hasDevVehicleAccess,getLocalUid,grantDevVehicleToUid,revokeDevVehicleFromUid,updateDevInterceptorRainbow,setDevVehicleAccess,DEV_UID_ALLOWLIST,deployDevArmor} from './DevEvent.js';
import {API_BASE_URL, loadPlayer, savePlayer, queueSave, grantDevFriendToPlayer, deletePlayer } from './api.js';
import { createNetworkSystem } from './network.js';
import { createRemotePlayerRenderer } from './remotePlayers.js';
import { createRemoteProbeRenderer } from './remoteProbes.js';
import { buildProbe } from './probe.js';
import { createIndustrialArea } from './industrial.js';
import { createFarmKit } from './farm.js';
import { createHouseKit } from './housekit.js';
import { createRoadKit } from './roads.js';
import { createBypassKit } from './bypass.js';
import {
  computeServiceLayout, createHouseManager,
  worldColliders, resolveColliders,
  createPlayerParkingLot, PLAYER_PARKING_LOT,
  buildGasStationMesh, buildRepairShopMesh,
  GAS_INTERACTION_RADIUS, REPAIR_INTERACTION_RADIUS, REPAIR_INTERACTION_LOCAL
} from './buildings.js';
import { createStreetFurniture } from './streetFurniture.js';
import { getVehicleSupport, measureVehicleFootprint, resolveVehicleBox, resolveVehicleCircle } from './vehicleCollision.js';
import { createStaticColliders } from './staticColliders.js';
import { addParkedSedan } from './parkedSedan.js';
import { createSettingsPage } from './settingsPage.js';
import { createLocalStorm } from './supercell/stormLocal.js';
import { createCellCloudRig } from './supercell/cellcloudrig.js';
import { createCloudLayer } from './supercell/cloudLayer.js';
import { createShadowCasterLOD } from './shadowLOD.js';
import { createTornadoInflow } from './supercell/tornadoInflow.js';
import { createCellMergeTracker } from './supercell/cellMerge.js';
import { createAmbientClouds } from './supercell/ambientClouds.js';
import { createWindowDrops } from './windowDrops.js';
import { createWindDust } from './windDust.js';
import { rollEvolutionParams, stepEvolution, sizeAtLevel, heightAtLevel, widthAtLevel, windAtSize } from './supercell/tornadoEvolution.js';
import { createTornadoVehiclePhysics } from './supercell/tornadoPhysics.js';
import { tornadoFog, buildFunnelMaterial, createFunnelGeometry, createDebrisCloud, driveFunnel } from './supercell/tornadoFunnel.js';
import {buildDow6} from './vehicles/Dow6.js';
import { createTerrain } from './terrain_slight.js';
import { createVegetation } from './vegetation.js';
import { createGarage } from './garage.js';
import { createProbeShop } from './probeShop.js';
window.DevAccess = { getLocalUid, grantDevVehicleToUid, revokeDevVehicleFromUid, hasDevVehicleAccess };
let adaptivePR = Infinity;
const IS_MOBILE = (() => {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const smallTouch = ('ontouchstart' in window || navigator.maxTouchPoints > 0) && Math.min(window.innerWidth, window.innerHeight) <= 1024;
  return Boolean(coarse || smallTouch || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
})();

const gameLoadingScreen = document.getElementById('gameLoadingScreen');
const gameLoadingMessage = document.getElementById('gameLoadingMessage');
const gameLoadingFact = document.getElementById('gameLoadingFact');
const GAME_LOADING_FACTS = [
  'Use the radar and nearest-storm readout to plan your route.',
  'Probe capacity depends on the vehicle you bring into the field.',
  'Keep an eye on hull integrity and fuel during a long intercept.',
  'Repair shops can get a damaged interceptor back in shape.',
  'Deploy probes near a storm path to collect useful readings.',
  'Settings let you tune camera sensitivity and separate audio levels.'
];
let gameLoadingFactIndex = 0;
let gameLoadingFactTimer = null;
if (gameLoadingFact && GAME_LOADING_FACTS.length > 1) {
  gameLoadingFactTimer = window.setInterval(() => {
    gameLoadingFact.style.opacity = '0';
    window.setTimeout(() => {
      gameLoadingFactIndex = (gameLoadingFactIndex + 1) % GAME_LOADING_FACTS.length;
      gameLoadingFact.textContent = GAME_LOADING_FACTS[gameLoadingFactIndex];
      gameLoadingFact.style.opacity = '1';
    }, 180);
  }, 4200);
}
let gameReady = false;
await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

async function yieldLoadingFrame(message) {
  if (gameLoadingMessage && message) gameLoadingMessage.textContent = message;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

const scene = new THREE.Scene();
scene.matrixAutoUpdate = false;
function freezeStaticTransforms(root) {
  root.updateMatrixWorld(true);
  const freeze = object => {
    object.matrixAutoUpdate = false;
    object.matrixWorldAutoUpdate = false;
    for (const child of object.children) freeze(child);
  };
  freeze(root);
}
function wakeTransforms(object) {
  object.traverse(child => {
    child.matrixAutoUpdate = true;
    child.matrixWorldAutoUpdate = true;
  });
  for (let parent = object.parent; parent && parent !== scene; parent = parent.parent) {
    parent.matrixWorldAutoUpdate = true;
  }
}
const keepAlive = [];

const clearSkyColor = new THREE.Color(0x77abe9);
const stormSkyColor = new THREE.Color(0x0a0b0b);

// Keep a dark fallback background behind the sky shader.
scene.background = new THREE.Color(0x17233f);
scene.fog = new THREE.Fog(clearSkyColor, 300, 1800);

const sunsetSkyUniforms = {
  uTime: { value: 0 },
  uStorm: { value: 0 },
  uZenith: { value: new THREE.Color(0x2a6fd0) },
  uMid: { value: new THREE.Color(0x6fb0f0) },
  uHorizon: { value: new THREE.Color(0xb5d8f5) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uGlow: { value: 0 },
  uNight: { value: 0 },
  uFlash:{value:0},
  uSup:{value:0}
};

const sunsetSkyMaterial = new THREE.ShaderMaterial({
  uniforms: sunsetSkyUniforms,
  side: THREE.BackSide,
  depthWrite: false,
  depthTest: false,
  vertexShader: `
    varying vec3 vWorldPosition;
    void main() {
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorldPosition = worldPosition.xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform float uTime;
    uniform float uStorm;
    uniform float uSup;
    uniform vec3 uZenith;
    uniform vec3 uMid;
    uniform vec3 uHorizon;
    uniform vec3 uSunDir;
    uniform float uGlow;
    uniform float uNight;
    varying vec3 vWorldPosition;

    void main() {
      vec3 dir = normalize(vWorldPosition - cameraPosition);
      float h = clamp(dir.y, 0.0, 1.0);

      // horizon -> mid -> zenith
      vec3 color = mix(uHorizon, uMid, smoothstep(0.0, 0.30, h));
      color = mix(color, uZenith, smoothstep(0.20, 0.85, h));

      // below horizon fades to horizon color
      if (dir.y < 0.0) color = mix(uHorizon, uHorizon * 0.7, clamp(-dir.y * 3.0, 0.0, 1.0));

      // warm glow around the sun (strongest at sunrise/sunset)
      float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
      float wide = pow(sunDot, 4.0) * 0.35;
      float tight = pow(sunDot, 40.0) * 0.6;
      vec3 glowColor = mix(vec3(1.0, 0.55, 0.25), vec3(1.0, 0.9, 0.7), 1.0 - uGlow);
      color += glowColor * (wide * uGlow + tight * 0.5) * (1.0 - uNight) * (1.0 - uSup);

      // slight atmospheric shimmer
      color += sin(uTime * 0.025 + h * 8.0) * 0.008 * (1.0 - h);

      // storm darkening
      color = mix(color, vec3(0.04, 0.05, 0.05), uStorm * 0.72);

      // supercell overcast: desaturate toward a flat grey, lighter at the horizon, darker overhead
      vec3 supGrey = mix(vec3(0.36, 0.40, 0.38), vec3(0.15, 0.18, 0.17), smoothstep(0.0, 0.65, h));
      supGrey *= 1.0 - uNight * 0.85;
      color = mix(color, supGrey, uSup * 0.92);

      gl_FragColor = vec4(color, 1.0);
    }
  `
});

const sunsetSky = new THREE.Mesh(
  new THREE.SphereGeometry(600, 64, 32),
  sunsetSkyMaterial
);

sunsetSky.frustumCulled = false;
sunsetSky.renderOrder = -1000;

scene.add(sunsetSky);
// ===== FULL SKY STORM CLOUDS =====
const rainStormUniforms={ uTime:{value:0}, uAmount:{value:0}, uFlash:{value:0}, uCam:{value:new THREE.Vector3()}, uCloudH:{value:700} };
const rainStormCloudMaterial=new THREE.ShaderMaterial({
  uniforms:rainStormUniforms,
  side:THREE.BackSide,
  transparent:true,
  depthWrite:false,
  depthTest:true,      // was false -> clouds drew over everything
  fog:false,
  vertexShader:`
    varying vec3 vDir;
    void main(){
      vec4 wp=modelMatrix*vec4(position,1.0);
      vDir=normalize(wp.xyz-cameraPosition);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
    }
  `,
  fragmentShader:`
    uniform float uTime;
    uniform float uAmount;
    uniform float uFlash;
    uniform vec3 uCam;
    uniform float uCloudH;
    varying vec3 vDir;

    float hash(vec3 p){
      p=fract(p*0.3183099+.1);
      p*=17.0;
      return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
    }
    float noise(vec3 p){
      vec3 i=floor(p),f=fract(p);
      f=f*f*(3.0-2.0*f);
      return mix(
        mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),
            mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
        mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),
            mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),
        f.z);
    }
    float fbm(vec3 p){
      float n=0.0,a=0.5;
      for(int i=0;i<5;i++){ n+=noise(p)*a; p=p*2.0+17.0; a*=0.5; }
      return n;
    }

    void main(){
      vec3 d=normalize(vDir);
      // Keep the cloud-layer projection bounded near the horizon. A tiny
      // denominator sends sample coordinates thousands of metres away and
      // creates stretched, curtain-like streaks along the dome's horizon.
      // bounded dome mapping: no 1/d.y blow-up, so no stretched streaks at the horizon
      vec2 uv=d.xz/(d.y+0.6)*1.6;
      vec2 base=uCam.xz*0.0020 + uv*1.4;                 // keeps driving parallax
      float n=fbm(vec3(base, uTime*0.012));
      float detail=fbm(vec3(uCam.xz*0.0055 + uv*3.85 + vec2(uTime*0.02,uTime*0.015), 3.0));
      float field=n*0.78+detail*0.22;

      // clouds grow out of patches: threshold drops as uAmount rises
      float lo=mix(0.80,0.42,uAmount);
      float cloud=smoothstep(lo,lo+0.26,field);

      float overhead=smoothstep(-0.15,0.75,d.y);
      float horizonFade=smoothstep(-0.02,0.24,d.y);
      float alpha=cloud*(0.35+overhead*0.65)*horizonFade*smoothstep(0.0,0.25,uAmount)*0.88;

      vec3 col=mix(vec3(0.18,0.22,0.27),vec3(0.055,0.075,0.095),cloud);
      float lit=uFlash*(0.25+0.75*cloud)*(0.4+overhead*0.6);
      col+=vec3(0.55,0.68,1.0)*lit*1.6;
      alpha=clamp(alpha+lit*0.5*smoothstep(0.0,0.25,uAmount),0.0,1.0);
      gl_FragColor=vec4(col,alpha);
    }
  `
});

// radius MUST be < camera far (1000)
const rainStormCloudSky=new THREE.Mesh(new THREE.SphereGeometry(900,64,32),rainStormCloudMaterial);

rainStormCloudSky.frustumCulled=false;
rainStormCloudSky.renderOrder=-999;
rainStormCloudSky.visible=true;
scene.add(rainStormCloudSky);

let rainStormAmount=0;   // 0..1 cloud cover
let rainStormTarget=0;
let rainWanted=false;

const RAIN_CLOUD_FORM_TIME=25;     // seconds for clouds to fully build
const RAIN_CLOUD_CLEAR_TIME=30;    // seconds for clouds to clear
const RAIN_START_CLOUD_LEVEL=0.55; // rain begins once clouds are this thick
const RAIN_RAMP_UP=10;             // seconds rain takes to reach full
const RAIN_RAMP_DOWN=6;

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.5, 3000);
const SCREEN_SHAKE_STRENGTH = 1;
const SCREEN_SHAKE_CORE_BOOST = 5;
const SCREEN_SHAKE_BY_CLASS = {EF1: 0.5,EF2: 0.75,EF3: 1,EF4: 1.25,EF5: 1.5, EF6:3};
const renderer = new THREE.WebGLRenderer({ antialias: !IS_MOBILE, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(IS_MOBILE ? 2 : Math.min(window.devicePixelRatio, 3));
const ANISO = IS_MOBILE ? 2 : renderer.capabilities.getMaxAnisotropy();
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
// Add ground-hugging exponential fog to Three's built-in fog path. The fog
// color continues to come from the time- and weather-driven scene fog.
THREE.ShaderChunk.fog_pars_vertex += '\n#ifdef USE_FOG\nvarying float vFogWorldHeight;\n#endif\n';
THREE.ShaderChunk.fog_pars_fragment += '\n#ifdef USE_FOG\nvarying float vFogWorldHeight;\n#endif\n';
THREE.ShaderChunk.fog_vertex += '\n#ifdef USE_FOG\nvFogWorldHeight = cameraPosition.y + (mvPosition.xyz * mat3(viewMatrix)).y;\n#endif\n';
THREE.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  float fogFactor;
  #ifdef FOG_EXP2
    fogFactor = 1.0 - exp(- fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float distanceFog = smoothstep(fogNear, fogFar, vFogDepth);
    float groundFactor = exp(-max(vFogWorldHeight, 0.0) * 0.008);
    float heightFog = 1.0 - exp(-max(vFogDepth - fogNear, 0.0) * mix(0.00025, 0.00165, groundFactor));
    fogFactor = max(distanceFog * 0.28, heightFog);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif`;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Refresh dynamic shadows at 15 Hz to reduce render cost during dense storm scenes.
renderer.shadowMap.autoUpdate = false;
document.body.style.position = 'relative';
document.body.appendChild(renderer.domElement);
const windowDrops = createWindowDrops(renderer.domElement.parentElement);
const windDust = createWindDust(renderer.domElement.parentElement);
const composerTarget = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, composerTarget);
const renderPass = new RenderPass(scene, camera);
// Keep bloom focused on emissive lights and the brightest highlights, with minimal scene-wide lift.
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.32, 0.42, 1.2);
const filmPass = new FilmPass(0.1, false); // (intensity, grayscale)
filmPass.enabled = !IS_MOBILE;
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(filmPass);
composer.addPass(new OutputPass()); // applies your ACES tone mapping + sRGB

const gradePass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uNight: { value: 0 }, uStorm: { value: 0 }, uWarm: { value: 0 }, uFog: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uNight, uStorm, uWarm, uFog;
    varying vec2 vUv;
    void main() {
      vec3 c = clamp(texture2D(tDiffuse, vUv).rgb, 0.0, 1.0);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.1 - 0.3 * uStorm);
      c *= mix(vec3(1.0), vec3(0.9, 0.98, 1.1), uNight);
      c *= mix(vec3(1.0), vec3(0.94, 1.03, 0.97), uStorm);
      c *= mix(vec3(1.0), vec3(1.06, 1.0, 0.9), uWarm);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.25);
      c *= 1.0 - 0.38 * pow(length(vUv - 0.5) * 1.3, 2.0);
      c = mix(c, vec3(1.0, 0.985, 0.95), clamp(uFog, 0.0, 1.0));
      c *= 1.0 + clamp(uFog, 0.0, 1.0) * 0.15;
      gl_FragColor = vec4(c, 1.0);
    }`
});
composer.addPass(gradePass);

// FXAA Pass (added after gradePass for cheap AA rather than MSAA)
const fxaaPass = new ShaderPass(FXAAShader);
fxaaPass.enabled = false; // setComposerSamples enables it if MSAA isn't available
composer.addPass(fxaaPass); // after gradePass

function updateFxaa() {
  const pr = renderer.getPixelRatio();
  fxaaPass.material.uniforms.resolution.value.set(
    1 / (window.innerWidth * pr), 1 / (window.innerHeight * pr));
}

// Initial update
updateFxaa();

// Call updateFxaa on window resize
window.addEventListener('resize', () => {
  updateFxaa();
  composer.setSize(window.innerWidth, window.innerHeight);
});

function updateSunsetSky(dt) {
  sunsetSkyUniforms.uTime.value += dt;
  sunsetSky.position.copy(camera.position);
  rainStormCloudSky.position.copy(camera.position);   // <-- the key fix
  rainStormCloudSky.visible = false;
  sunsetSkyUniforms.uStorm.value=Math.max(rainAmount,rainStormAmount*0.85);
  rainStormUniforms.uCam.value.copy(camera.position);
  
}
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
  texture.anisotropy = ANISO;
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const width = canvas.width, height = canvas.height;
  const luminance = new Uint8Array(width * height);
  for (let i = 0; i < luminance.length; i++) {
    const p = i * 4;
    luminance[i] = (pixels[p] * 54 + pixels[p + 1] * 183 + pixels[p + 2] * 19) >> 8;
  }
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = width; normalCanvas.height = height;
  const normalContext = normalCanvas.getContext('2d');
  const normalPixels = normalContext.createImageData(width, height);
  const heightAt = (x, y) => luminance[((y + height) % height) * width + ((x + width) % width)];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const gx = -heightAt(x - 1, y - 1) + heightAt(x + 1, y - 1) - 2 * heightAt(x - 1, y) + 2 * heightAt(x + 1, y) - heightAt(x - 1, y + 1) + heightAt(x + 1, y + 1);
    const gy = -heightAt(x - 1, y - 1) - 2 * heightAt(x, y - 1) - heightAt(x + 1, y - 1) + heightAt(x - 1, y + 1) + 2 * heightAt(x, y + 1) + heightAt(x + 1, y + 1);
    const nx = -gx / 1800, ny = -gy / 1800;
    const nz = Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny));
    const p = (y * width + x) * 4;
    normalPixels.data[p] = (nx * 0.5 + 0.5) * 255;
    normalPixels.data[p + 1] = (ny * 0.5 + 0.5) * 255;
    normalPixels.data[p + 2] = nz * 255;
    normalPixels.data[p + 3] = 255;
  }
  normalContext.putImageData(normalPixels, 0, 0);
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width; roughCanvas.height = height;
  const roughContext = roughCanvas.getContext('2d');
  const roughPixels = roughContext.createImageData(width, height);
  for (let i = 0; i < luminance.length; i++) {
    const v = Math.max(150, Math.min(245, 205 + Math.abs(luminance[i] - 128) * 0.3));
    const p = i * 4;
    roughPixels.data[p] = roughPixels.data[p + 1] = roughPixels.data[p + 2] = v;
    roughPixels.data[p + 3] = 255;
  }
  roughContext.putImageData(roughPixels, 0, 0);
  const normalMap = new THREE.CanvasTexture(normalCanvas);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  normalMap.wrapS = normalMap.wrapT = roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.copy(texture.repeat); roughnessMap.repeat.copy(texture.repeat);
  normalMap.anisotropy = roughnessMap.anisotropy = texture.anisotropy;
  texture.userData.surfaceNormalMap = normalMap;
  texture.userData.surfaceRoughnessMap = roughnessMap;
  return texture;
}
function applySurfaceDetailMaps(material, texture, normalStrength = 0.3) {
  if (!texture?.userData?.surfaceNormalMap) return material;
  material.normalMap = texture.userData.surfaceNormalMap;
  material.normalScale.set(normalStrength, normalStrength);
  material.roughnessMap = texture.userData.surfaceRoughnessMap;
  return material;
}

const DEFAULT_AUDIO_LEVELS = { master: 1.0, vehicle: 0.5, tornado: 0.35, ambient: 1.0 };
let audioLevels = { ...DEFAULT_AUDIO_LEVELS };
let drivingBaseVolume = 0.4;
const audioLevel = category => audioLevels.master * (category ? audioLevels[category] : 1);
const activeTornadoAlertAudio = new Set();
function playTornadoAlertAudio(url, baseVolume) {
  const audio = new Audio(url);
  audio._baseVolume = baseVolume;
  audio.volume = baseVolume * audioLevel('tornado');
  activeTornadoAlertAudio.add(audio);
  audio.addEventListener('ended', () => activeTornadoAlertAudio.delete(audio), { once: true });
  audio.play().catch(() => activeTornadoAlertAudio.delete(audio));
  return audio;
}
const rainAudio = new Audio('../audio/rain.wav');
rainAudio.loop = true;
rainAudio.volume = 0.2;
const tornadoAudio = new Audio('../audio/tornado.mp3');
tornadoAudio.loop = true;
tornadoAudio.volume = 0;
let tornadoSpawnAlertActive = false;

function playTornadoSpawnAlert() {
  if (tornadoSpawnAlertActive) return;
  tornadoSpawnAlertActive = true;

  playTornadoAlertAudio('../audio/tornadoMobile.mp3', 0.04);
  const reportVoice = new Audio('../audio/tornadoReport.mp3');
  reportVoice._baseVolume = 0.4;
  reportVoice.volume = reportVoice._baseVolume * audioLevel('tornado');
  activeTornadoAlertAudio.add(reportVoice);

  reportVoice.addEventListener('ended', () => {
    activeTornadoAlertAudio.delete(reportVoice);
    tornadoSpawnAlertActive = false;
  }, { once: true });

  window.setTimeout(() => {
    reportVoice.play().catch(() => {
      activeTornadoAlertAudio.delete(reportVoice);
      tornadoSpawnAlertActive = false;
    });
  }, 9000);
}
const thunderAudioSources = ['../audio/t1.mp3', '../audio/close-t2.mp3'];
const TORNADO_AUDIO_RANGE = 300;
const TORNADO_AUDIO_VOLUME = 0.75;

function getTornadoAudioRange(tornado) {
  if (!tornado) return TORNADO_AUDIO_RANGE;
  return tornado.outerRadius || tornado.dangerRadius || TORNADO_AUDIO_RANGE;
}
let audioUnlocked = sessionStorage.getItem("gameStarted") === "true";
let rainAmount = 0;
let rainTarget = 0;

const ignitionSound = new Audio('../audio/car_ignition.mp3');
ignitionSound.volume = 0.7;
class GaplessDrivingLoop {
  constructor(url) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    this.context = AudioContextClass ? new AudioContextClass() : null;
    if (!this.context) {
      this.fallback = new Audio(url);
      this.fallback.loop = true;
      this.fallback.preservesPitch = false;
      this.fallback.volume = 0.6;
      return this.fallback;
    }
    this.gain = this.context.createGain();
    this.gain.gain.value = 0.6;
    this.gain.connect(this.context.destination);
    this.buffer = null;
    this.source = null;
    this.offset = 0;
    this.startedAt = 0;
    this._volume = 0.6;
    this._playbackRate = 1;
    this.paused = true;
    this.bufferPromise = fetch(url)
      .then(response => {
        if (!response.ok) throw new Error(`Driving audio request failed: ${response.status}`);
        return response.arrayBuffer();
      })
      .then(data => this.context.decodeAudioData(data))
      .then(buffer => { this.buffer = buffer; })
      .catch(error => console.warn('Could not load driving audio:', error));
  }
  // The context is created at load, before any user gesture, so it starts suspended. Waking the audio device for the
  // first time on the first drive start was a likely cause of the hitch on the first move; wake it on the first
  // key press / click instead, which always happens earlier (engine start, menus, login).
  prime() {
    if (this.fallback || !this.context || this.context.state !== 'suspended') return;
    this.context.resume().catch(() => {});
  }
  get volume() { return this.fallback ? this.fallback.volume : this._volume; }
  set volume(value) {
    if (this.fallback) this.fallback.volume = value;
    else { this._volume = value; this.gain.gain.value = value; }
  }
  get playbackRate() { return this.fallback ? this.fallback.playbackRate : this._playbackRate; }
  set playbackRate(value) {
    if (this.fallback) this.fallback.playbackRate = value;
    else {
      this._playbackRate = value;
      if (this.source) this.source.playbackRate.value = value;
    }
  }
  get currentTime() {
    if (this.fallback) return this.fallback.currentTime;
    if (!this.source || this.paused || !this.buffer) return this.offset;
    return (this.offset + (this.context.currentTime - this.startedAt) * this._playbackRate) % this.buffer.duration;
  }
  set currentTime(value) {
    if (this.fallback) { this.fallback.currentTime = value; return; }
    this.offset = this.buffer ? THREE.MathUtils.euclideanModulo(value, this.buffer.duration) : Math.max(0, value);
  }
  async play() {
    if (this.fallback) return this.fallback.play();
    await this.bufferPromise;
    if (!this.buffer || !this.paused) return;
    if (this.context.state === 'suspended') await this.context.resume();
    const source = this.context.createBufferSource();
    source.buffer = this.buffer;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = this.buffer.duration;
    source.playbackRate.value = this._playbackRate;
    source.connect(this.gain);
    this.startedAt = this.context.currentTime;
    this.paused = false;
    this.source = source;
    source.start(0, this.offset);
  }
  pause() {
    if (this.fallback) { this.fallback.pause(); return; }
    if (!this.source) { this.paused = true; return; }
    this.offset = this.currentTime;
    const source = this.source;
    this.source = null;
    this.paused = true;
    source.onended = null;
    source.stop();
    source.disconnect();
  }
}
const drivingSound = new GaplessDrivingLoop('../audio/car_driving.wav?v=2');
{
  const GESTURES = ['pointerdown', 'keydown', 'touchstart'];
  const primeAudio = () => {
    drivingSound.prime?.();
    for (const type of GESTURES) window.removeEventListener(type, primeAudio, true);
  };
  for (const type of GESTURES) window.addEventListener(type, primeAudio, { capture: true, passive: true });
}
function setDrivingBaseVolume(volume) {
  drivingBaseVolume = volume;
  drivingSound.volume = volume * audioLevel('vehicle');
}
function applyAudioLevels() {
  ignitionSound.volume = 0.7 * audioLevel('vehicle');
  setDrivingBaseVolume(drivingBaseVolume);
  rainAudio.volume = 0.2 * rainAmount * audioLevel('ambient');
  for (const audio of activeTornadoAlertAudio) audio.volume = audio._baseVolume * audioLevel('tornado');
  if (tornadoGain) tornadoGain.gain.value = _tVol * audioLevel('tornado');
  else tornadoAudio.volume = THREE.MathUtils.clamp(_tVol * audioLevel('tornado'), 0, 1);
}
let engineStarted = false;
let vehicleWasMoving = false;
const engineToggleButton = document.getElementById('engineToggleButton');
const lightsToggleButton = document.getElementById('lightsToggleButton');
let vehicleLightsOn = true;
const gameStarted = sessionStorage.getItem("gameStarted");

if (gameStarted === "true") {
  sessionStorage.removeItem("gameStarted");
}
let actx=null, tornadoLP=null, tornadoPan=null, tornadoGain=null;
let windGain = null, windFilter = null;
let screechGain = null, screechFilter = null;
function initSpatialAudio(){
  if(actx) return;
  actx=new (window.AudioContext||window.webkitAudioContext)();
  const src=actx.createMediaElementSource(tornadoAudio);
  tornadoLP=actx.createBiquadFilter(); tornadoLP.type='lowpass'; tornadoLP.frequency.value=400;
  tornadoPan=actx.createStereoPanner();
  tornadoGain=actx.createGain(); tornadoGain.gain.value=0;
  src.connect(tornadoLP); tornadoLP.connect(tornadoPan); tornadoPan.connect(tornadoGain); tornadoGain.connect(actx.destination);
  tornadoAudio.volume=1;   // volume is now controlled by tornadoGain
}
for(const ev of ['pointerdown','keydown']) window.addEventListener(ev,()=>{ initSpatialAudio(); actx&&actx.state==='suspended'&&actx.resume(); });

const _camFwd=new THREE.Vector3(), _toT=new THREE.Vector3();
let _tPan=0,_tVol=0,_tCut=400;
function updateTornadoAudio(dt){
  const n=getNearestTornado();
  let tVol=0,tPan=0,tCut=400;
  if(n&&audioUnlocked){
    const t=n.tornado,d=n.distance;
    const near=THREE.MathUtils.clamp(1-d/(getTornadoAudioRange(t)*3),0,1);   // audible ~3x farther than before
    tVol=Math.pow(near,1.6)*TORNADO_AUDIO_VOLUME*(0.4+0.6*(t.lifecycleStrength??1));
    tCut=THREE.MathUtils.lerp(300,14000,Math.pow(near,1.5));                 // far = low rumble, near = roar
    camera.getWorldDirection(_camFwd); _camFwd.y=0; _camFwd.normalize();
    _toT.set(t.group.position.x-camera.position.x,0,t.group.position.z-camera.position.z);
    if(_toT.lengthSq()>1){
      _toT.normalize();
      const side=_camFwd.x*_toT.z-_camFwd.z*_toT.x;                           // + = tornado on the right
      tPan=side*(1-0.6*near);                                                 // close = surrounds you
    }
  }
  const k=1-Math.exp(-dt*4);
  _tVol+=(tVol-_tVol)*k; _tPan+=(tPan-_tPan)*k; _tCut+=(tCut-_tCut)*k;
  if(tornadoGain){ tornadoGain.gain.value=_tVol*audioLevel('tornado'); tornadoPan.pan.value=_tPan; tornadoLP.frequency.value=_tCut; }
  else tornadoAudio.volume=THREE.MathUtils.clamp(_tVol*audioLevel('tornado'),0,1);
  if(_tVol>0.003){ if(tornadoAudio.paused) tornadoAudio.play().catch(()=>{}); }
  else if(!tornadoAudio.paused) tornadoAudio.pause();
}
function ensureWindAudio() {
  if (windGain || !actx) return;
  const len = actx.sampleRate * 2, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
  const src = actx.createBufferSource(); src.buffer = buf; src.loop = true;
  windFilter = actx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.Q.value = 0.6;
  windGain = actx.createGain(); windGain.gain.value = 0;
  src.connect(windFilter); windFilter.connect(windGain); windGain.connect(actx.destination);
  src.start();
}
function updateWindAudio(dt) {
  if (!audioUnlocked) return;
  ensureWindAudio();
  if (!windGain) return;
  const speed = Math.abs(vehicle.velocity) / VEHICLE_TIERS[currentTierIndex].speed;
  const t = THREE.MathUtils.clamp(speed * 0.6 + Math.max(rainAmount * 0.3, supFog * 0.5) + _tVol * 0.8, 0, 1);
  windFilter.frequency.value = THREE.MathUtils.lerp(250, 1400, t);
  const target = t * t * 0.5 * audioLevel('vehicle');
  windGain.gain.value += (target - windGain.gain.value) * (1 - Math.exp(-3 * dt));
}
function ensureScreechAudio() {
  if (screechGain || !actx) return;
  const len = actx.sampleRate, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = actx.createBufferSource(); src.buffer = buf; src.loop = true;
  screechFilter = actx.createBiquadFilter(); screechFilter.type = 'bandpass'; screechFilter.Q.value = 6;
  screechGain = actx.createGain(); screechGain.gain.value = 0;
  src.connect(screechFilter); screechFilter.connect(screechGain); screechGain.connect(actx.destination);
  src.start();
}
function updateScreechAudio(dt) {
  if (!audioUnlocked) return;
  ensureScreechAudio();
  if (!screechGain) return;
  const speedK = THREE.MathUtils.clamp(Math.abs(vehicle.velocity) / VEHICLE_TIERS[currentTierIndex].speed, 0, 1);
  screechFilter.frequency.value = THREE.MathUtils.lerp(1300, 2300, speedK) + Math.sin(performance.now() * 0.011) * 80;
  const target = tireSlipIntensity * (tireSlipOnRoad ? 1 : 0.4) * 0.22 * audioLevel('vehicle');
  screechGain.gain.value += (target - screechGain.gain.value) * (1 - Math.exp(-12 * dt));
}

// ===================== DEPLOY SOUND: heavy piston + airbag gas release =====================
let deployAudioCtx = null, deployNoiseBuf = null, deployAudioMaster = null;
function playDeploySound(duration = 5, retract = false) {
  if (!audioUnlocked) return;
  const vol = audioLevel('vehicle');
  if (vol <= 0) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    deployAudioCtx = deployAudioCtx || new AC();
    const ctx = deployAudioCtx;
    if (ctx.state === 'suspended') ctx.resume();

    // Fade out any previous deploy sound (e.g. deploy cancelled -> retract).
    const now = ctx.currentTime;
    if (deployAudioMaster) {
      deployAudioMaster.gain.cancelScheduledValues(now);
      deployAudioMaster.gain.setValueAtTime(deployAudioMaster.gain.value, now);
      deployAudioMaster.gain.linearRampToValueAtTime(0.0001, now + 0.15);
    }

    if (!deployNoiseBuf) {
      const len = ctx.sampleRate * 2;
      deployNoiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = deployNoiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }

    const T = duration, t0 = now + 0.03, end = t0 + T + 1.2;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    const master = ctx.createGain();
    master.gain.value = vol * 0.9 * 0.6;
    master.connect(comp); comp.connect(ctx.destination);
    deployAudioMaster = master;

    const noise = () => {
      const s = ctx.createBufferSource();
      s.buffer = deployNoiseBuf; s.loop = true;
      s.loopStart = Math.random(); // varied start so layers don't phase together
      s.start(t0, Math.random()); s.stop(end);
      return s;
    };

    // Short pneumatic burst: "PSSHT".
    const hiss = (at, dur, peak, f0, f1, q = 0.9) => {
      const n = noise(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
      bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(f0, t0 + at);
      bp.frequency.exponentialRampToValueAtTime(f1, t0 + at + dur);
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.linearRampToValueAtTime(peak, t0 + at + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
      n.connect(bp); bp.connect(g); g.connect(master);
    };

    // Heavy piston thunk: sub drop + low noise body + metallic clank.
    const thunk = (at, s) => {
      const t = t0 + at;
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(130, t);
      o.frequency.exponentialRampToValueAtTime(34, t + 0.28);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime(1.0 * s, t + 0.008);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      o.connect(og); og.connect(master); o.start(t); o.stop(t + 0.45);

      const n = noise(), lp = ctx.createBiquadFilter(), ng = ctx.createGain();
      lp.type = 'lowpass'; lp.frequency.value = 520;
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(0.8 * s, t + 0.005);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      n.connect(lp); lp.connect(ng); ng.connect(master);

      for (const f of [310, 523, 877]) {
        const m = ctx.createOscillator(), mg = ctx.createGain();
        m.type = 'triangle'; m.frequency.value = f * (0.97 + Math.random() * 0.06);
        mg.gain.setValueAtTime(0.0001, t);
        mg.gain.linearRampToValueAtTime(0.16 * s, t + 0.004);
        mg.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        m.connect(mg); mg.connect(master); m.start(t); m.stop(t + 0.2);
      }
    };

    // 1) Unlock thunk + gas release.
    thunk(0.0, 0.9);
    hiss(0.02, 0.9, 0.85, 7000, 2400);

    // 2) Hydraulic pump whine (wobbles, pitch rises on deploy / falls on retract).
    const whine = ctx.createOscillator(), whine2 = ctx.createOscillator();
    const wlp = ctx.createBiquadFilter(), wg = ctx.createGain();
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    whine.type = 'sawtooth'; whine2.type = 'square';
    const fA = retract ? 100 : 52, fB = retract ? 52 : 100;
    whine.frequency.setValueAtTime(fA, t0 + 0.1);
    whine.frequency.linearRampToValueAtTime(fB, t0 + T - 0.3);
    whine2.frequency.setValueAtTime(fA * 2.01, t0 + 0.1);
    whine2.frequency.linearRampToValueAtTime(fB * 2.01, t0 + T - 0.3);
    wlp.type = 'lowpass'; wlp.frequency.value = 520; wlp.Q.value = 2;
    lfo.frequency.value = 9; lfoG.gain.value = 0.05;
    wg.gain.setValueAtTime(0.0001, t0 + 0.1);
    wg.gain.linearRampToValueAtTime(0.16, t0 + 0.6);
    wg.gain.setValueAtTime(0.16, t0 + T - 0.5);
    wg.gain.exponentialRampToValueAtTime(0.0001, t0 + T);
    lfo.connect(lfoG); lfoG.connect(wg.gain);
    whine.connect(wlp); whine2.connect(wlp); wlp.connect(wg); wg.connect(master);
    for (const o of [whine, whine2, lfo]) { o.start(t0); o.stop(end); }

    // 3) Airbag-style gas flow: sustained hiss that sweeps up then fades.
    {
      const n = noise(), bp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
      bp.type = 'bandpass'; bp.Q.value = 0.7;
      hp.type = 'highpass'; hp.frequency.value = 500;
      const lo = retract ? 2400 : 700, hi = retract ? 700 : 2400;
      bp.frequency.setValueAtTime(lo, t0 + 0.2);
      bp.frequency.linearRampToValueAtTime((lo + hi) / 2, t0 + T * 0.45);
      bp.frequency.linearRampToValueAtTime(hi, t0 + T - 0.5);
      g.gain.setValueAtTime(0.0001, t0 + 0.2);
      g.gain.linearRampToValueAtTime(0.38, t0 + 0.7);
      g.gain.linearRampToValueAtTime(0.28, t0 + T * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + T - 0.1);
      n.connect(bp); bp.connect(hp); hp.connect(g); g.connect(master);
    }

    // 4) Leg-stage ratchet clunks with little gas puffs.
    for (const f of [0.22, 0.4, 0.58, 0.76]) {
      const at = T * f + (Math.random() - 0.5) * 0.12;
      thunk(at, 0.28 + Math.random() * 0.12);
      hiss(at, 0.28, 0.22, 5000, 2200, 1.4);
    }

    // 5) Final lock-in slam + big pressure vent.
    thunk(T - 0.12, 1.25);
    hiss(T - 0.1, 1.0, 1.0, 5500, 1500);
  } catch (e) { /* audio is optional */ }
}
let _prevDeployAudioState = 'retracted';
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

const originalHemiSky = 0xc9e2ff;
const originalHemiGround = 0x59624d;
const hemiLight = new THREE.HemisphereLight(originalHemiSky, originalHemiGround, 1.1);

scene.add(hemiLight);
const ambientLight = new THREE.AmbientLight(0xa8bdd6, 0.5);
scene.add(ambientLight);
const SUN_SHADOW_CAMERA_SIZE = 120;
const sun = new THREE.DirectionalLight(0xffe6bd, 4);
sun.position.set(60, 100, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.camera.left = -SUN_SHADOW_CAMERA_SIZE / 2;
sun.shadow.camera.right = SUN_SHADOW_CAMERA_SIZE / 2;
sun.shadow.camera.top = SUN_SHADOW_CAMERA_SIZE / 2;
sun.shadow.camera.bottom = -SUN_SHADOW_CAMERA_SIZE / 2;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 260;
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.012;
sun.shadow.radius = 3;
scene.add(sun);
scene.add(sun.target);
const _sunOff = new THREE.Vector3();
const rimLight = new THREE.DirectionalLight(0x6ca9ff, 1);
rimLight.position.set(-70, 35, -80);
if (!IS_MOBILE) scene.add(rimLight);
const moonLight = new THREE.DirectionalLight(0x8aa6ff, 0);
scene.add(moonLight);
const nightSkyColor = new THREE.Color(0x03050a);
const duskSkyColor = new THREE.Color(0x2c2138);
const daySunColor = sun.color.clone();
const nightSunColor = new THREE.Color(0x2a2a2c);
const duskSunColor = new THREE.Color(0xff9d5c);
const nightHemiSky = new THREE.Color(0x1b2745);
const nightHemiGround = new THREE.Color(0x0b0e16);
const duskHemiSky = new THREE.Color(0x5c4058);
const hemiSkyColor = new THREE.Color(originalHemiSky);
const hemiGroundColor = new THREE.Color(originalHemiGround);
const originalHemiSkyColor = new THREE.Color(originalHemiSky);
const originalHemiGroundColor = new THREE.Color(originalHemiGround);
let hemiTargetIntensity = 1.1;
const daySkyColor = clearSkyColor.clone();
let dayTimeHours = 10;
let adaptedExposure = 1.0;
let serverClockOffsetMs = 0;
let nightFactor = 0;
let enhancedTwilight = 0;
const DAY_LENGTH_SECONDS = 600;
const SUN_ORBIT_RADIUS = 1500;
const CELESTIAL_RADIUS = 950;
const _celestialDir = new THREE.Vector3();
const starGeometry = new THREE.BufferGeometry();
const STAR_COUNT = 420;
const starPositions = new Float32Array(STAR_COUNT * 3);
const starColors = new Float32Array(STAR_COUNT * 3).fill(1);
const twinklingStars = [];
for (let i = 0; i < STAR_COUNT; i++) {
  const radius = THREE.MathUtils.randFloat(260, 400);
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.random() * Math.PI * 0.48;
  starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
  starPositions[i * 3 + 1] = Math.abs(radius * Math.cos(phi)) + 50;
  starPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  if (i < 22) twinklingStars.push({ index:i, phase:Math.random() * Math.PI * 2, speed:THREE.MathUtils.randFloat(0.7, 1.5) });
}
starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
const starMaterial = new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, vertexColors: true });
const stars = new THREE.Points(starGeometry, starMaterial);
stars.renderOrder = -900;
scene.add(stars);
function updateStarTwinkle(time) {
  for (const star of twinklingStars) {
    const brightness = 0.68 + 0.42 * (0.5 + 0.5 * Math.sin(time * star.speed + star.phase));
    const offset = star.index * 3;
    starColors[offset] = starColors[offset + 1] = starColors[offset + 2] = brightness;
  }
  starGeometry.attributes.color.needsUpdate = true;
}
function createMoonTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c5cbd6'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(94,105,122,0.16)';
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    ctx.ellipse(Math.random() * canvas.width, Math.random() * canvas.height, 14 + Math.random() * 40, 8 + Math.random() * 22, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 150; i++) {
    const x = Math.random() * canvas.width, y = 8 + Math.random() * (canvas.height - 16);
    const radius = 1.5 + Math.random() * 8;
    const crater = ctx.createRadialGradient(x - radius * 0.25, y - radius * 0.25, radius * 0.08, x, y, radius);
    crater.addColorStop(0, 'rgba(244,247,250,0.32)');
    crater.addColorStop(0.62, 'rgba(112,122,138,0.16)');
    crater.addColorStop(1, 'rgba(76,86,103,0.28)');
    ctx.fillStyle = crater; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
const moonMesh=new THREE.Mesh(
  new THREE.SphereGeometry(15,32,24),
  new THREE.MeshBasicMaterial({map:createMoonTexture(), color:0xe8ecff, fog:false})
);
const sunMesh=new THREE.Mesh(
  new THREE.SphereGeometry(25,32,32),
  new THREE.MeshBasicMaterial({color:0xffa347,fog:false})
);
const glareCanvas = document.createElement('canvas');
glareCanvas.width = glareCanvas.height = 128;
const glareCtx = glareCanvas.getContext('2d');
const glareGradient = glareCtx.createRadialGradient(64, 64, 2, 64, 64, 64);
glareGradient.addColorStop(0, 'rgba(255,242,208,0.72)');
glareGradient.addColorStop(0.16, 'rgba(255,205,130,0.32)');
glareGradient.addColorStop(0.48, 'rgba(255,160,80,0.10)');
glareGradient.addColorStop(1, 'rgba(255,140,60,0)');
glareCtx.fillStyle = glareGradient; glareCtx.fillRect(0, 0, 128, 128);
const sunGlareMap = new THREE.CanvasTexture(glareCanvas);
sunGlareMap.colorSpace = THREE.SRGBColorSpace;
const sunGlare = new THREE.Sprite(new THREE.SpriteMaterial({
  map: sunGlareMap, color: 0xffd7a1, transparent: true, opacity: 0.45,
  blending: THREE.AdditiveBlending, depthWrite: false, fog: false
}));
sunGlare.scale.set(115, 115, 1);
sunGlare.renderOrder = -1001;
scene.add(sunGlare);
// where you create them
sunMesh.renderOrder = moonMesh.renderOrder = -1000;
sunMesh.material.transparent = moonMesh.material.transparent = true;
sunMesh.visible = true;
scene.add(sunMesh);
moonMesh.visible = true;
scene.add(moonMesh);
const WORLD_BOUNDS = Object.freeze({ minX: -2200, maxX: 2200, minZ: -1100, maxZ: 3300 });
// Drivable area = baked world + a wilderness ring (coarse ground, rolling hills, forest, soft border).
// The ring costs no textures / bake time; the radar, minimap and tornado bounds stay on WORLD_BOUNDS.
const WORLD_RING = 500;
const PLAY_BOUNDS = Object.freeze({
  minX: WORLD_BOUNDS.minX - WORLD_RING, maxX: WORLD_BOUNDS.maxX + WORLD_RING,
  minZ: WORLD_BOUNDS.minZ - WORLD_RING, maxZ: WORLD_BOUNDS.maxZ + WORLD_RING
});
const REGIONS = Object.freeze({
  mainCity: Object.freeze({ id: 'mainCity', centerX: 0, centerZ: 0 }),
  northCity: Object.freeze({ id: 'northCity', centerX: 0, centerZ: 2200 })
});
const WINDMILL_CLUSTER_ANCHORS = [
  { x: -1680, z: -300 },
  { x: -1680, z: 1850 },
  { x: 1370, z: -350 },
  { x: 1900, z: 1800, vertical: true }
];
// Keep the land flat for now; raised terrain was interfering with bypass
// surface selection and could lift the vehicle onto the elevated roadway.
const RIVER_CENTERLINE = [
  { x: 2050, z: -1050 },
  { x: 1920, z: -400 },
  { x: 1770, z: 350 },
  { x: 1700, z: 1200 },
  { x: 1570, z: 1900 },
  { x: 1210, z: 2550 },
  { x: 850, z: 2950 }
];
const RIVER_HALF_WIDTH = 52;
const RIVER_BANK_OFFSET = 82;
const RIVER_WATER_Y = -1.2;
const BRIDGE_APPROACH_Y = 0.08;
const RIVER_BRIDGE_Z = 1200;
const RIVER_BRIDGE = Object.freeze({ startX: 1430, riseStartX: 1570, deckEndX: 1810, endX: 1950, z: RIVER_BRIDGE_Z, width: 14, deckY: 4 });
const NORTH_RIVER_BRIDGE = Object.freeze({
  start: new THREE.Vector2(1136, 2498),
  end: new THREE.Vector2(1246, 2644),
  width: 12,
  deckY: 0.25
});
const LAKE = Object.freeze({ centerX: 690, centerZ: 3020, radiusX: 285, radiusZ: 215 });
const RIVER_BARRIER_SEGMENTS = [];
const riverRailMaterial = new THREE.MeshStandardMaterial({ color: 0x68737a, metalness: 0.78, roughness: 0.38 });
function terrainDistanceToRiver(x, z) {
  let minDistanceSq = Infinity;
  for (let i = 0; i < RIVER_CENTERLINE.length - 1; i++) {
    const a = RIVER_CENTERLINE[i], b = RIVER_CENTERLINE[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    const rx = x - (a.x + dx * t), rz = z - (a.z + dz * t);
    minDistanceSq = Math.min(minDistanceSq, rx * rx + rz * rz);
  }
  return Math.sqrt(minDistanceSq);
}

const terrain = createTerrain({
  renderer,
  WORLD_BOUNDS,
  playBounds: PLAY_BOUNDS, ringCell: IS_MOBILE ? 64 : 40, ringAmplitude: 9,
  LAKE,
  RIVER_HALF_WIDTH,
  RIVER_BANK_OFFSET,
  terrainDistanceToRiver,
  cityCenters: [REGIONS.mainCity, REGIONS.northCity]
});

function terrainHeightAt(x, z) {
  return terrain.heightAt(x, z);
}
function isRiverOrLakeAt(x, z) {
  const lakeRadius = Math.hypot((x - LAKE.centerX) / LAKE.radiusX, (z - LAKE.centerZ) / LAKE.radiusZ);
  return lakeRadius <= 0.88 || terrainDistanceToRiver(x, z) <= RIVER_HALF_WIDTH - 8;
}
function northRiverBridgeSurfaceAt(x, z) {
  const dx = NORTH_RIVER_BRIDGE.end.x - NORTH_RIVER_BRIDGE.start.x;
  const dz = NORTH_RIVER_BRIDGE.end.y - NORTH_RIVER_BRIDGE.start.y;
  const t = THREE.MathUtils.clamp(
    ((x - NORTH_RIVER_BRIDGE.start.x) * dx + (z - NORTH_RIVER_BRIDGE.start.y) * dz) / (dx * dx + dz * dz),
    0,
    1
  );
  const nearestX = NORTH_RIVER_BRIDGE.start.x + dx * t;
  const nearestZ = NORTH_RIVER_BRIDGE.start.y + dz * t;
  if (Math.hypot(x - nearestX, z - nearestZ) > NORTH_RIVER_BRIDGE.width / 2) return null;
  return NORTH_RIVER_BRIDGE.deckY;
}
function sampleRiverCenterline(spacing = 28) {
  const points = [];
  for (let i = 0; i < RIVER_CENTERLINE.length - 1; i++) {
    const a = RIVER_CENTERLINE[i], b = RIVER_CENTERLINE[i + 1];
    const count = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / spacing);
    for (let j = 0; j < count; j++) {
      const t = j / count;
      points.push({ x: THREE.MathUtils.lerp(a.x, b.x, t), z: THREE.MathUtils.lerp(a.z, b.z, t) });
    }
  }
  points.push(RIVER_CENTERLINE[RIVER_CENTERLINE.length - 1]);
  return points;
}
function makeRailMatrix(a, b, thickness = 0.18) {
  const start = new THREE.Vector3(a.x, a.y, a.z), end = new THREE.Vector3(b.x, b.y, b.z);
  const direction = end.clone().sub(start), length = direction.length();
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), direction.normalize());
  return new THREE.Matrix4().compose(
    start.add(end).multiplyScalar(0.5),
    quaternion,
    new THREE.Vector3(length + 0.2, thickness, thickness)
  );
}
function addRailInstances(barMatrices, postMatrices) {
  const railGeometry = new THREE.BoxGeometry(1, 1, 1);
  if (barMatrices.length) {
    const bars = new THREE.InstancedMesh(railGeometry, riverRailMaterial, barMatrices.length);
    barMatrices.forEach((matrix, index) => bars.setMatrixAt(index, matrix));
    bars.castShadow = true;
    bars.receiveShadow = true;
    scene.add(bars);
  }
  if (postMatrices.length) {
    const posts = new THREE.InstancedMesh(railGeometry, riverRailMaterial, postMatrices.length);
    postMatrices.forEach((matrix, index) => posts.setMatrixAt(index, matrix));
    posts.castShadow = true;
    scene.add(posts);
  }
}
function createRiverBankRails() {
  const samples = sampleRiverCenterline();
  const bars = [], posts = [];
  const nearBridge = (x, z) => x >= RIVER_BRIDGE.startX - 30 && x <= RIVER_BRIDGE.endX + 30 && Math.abs(z - RIVER_BRIDGE.z) < RIVER_BRIDGE.width / 2 + 25;
  const northBridgeCenter = NORTH_RIVER_BRIDGE.start.clone().add(NORTH_RIVER_BRIDGE.end).multiplyScalar(0.5);
  const nearNorthBridge = (x, z) => Math.hypot(x - northBridgeCenter.x, z - northBridgeCenter.y) < RIVER_HALF_WIDTH + 40;
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i], b = samples[i + 1];
    const midX = (a.x + b.x) / 2, midZ = (a.z + b.z) / 2;
    if (nearBridge(midX, midZ) || nearNorthBridge(midX, midZ)) continue;
    const before = samples[Math.max(0, i - 1)], after = samples[Math.min(samples.length - 1, i + 2)];
    const dx = after.x - before.x, dz = after.z - before.z, length = Math.hypot(dx, dz) || 1;
    const nx = -dz / length, nz = dx / length;
    for (const side of [-1, 1]) {
      const ax = a.x + nx * side * RIVER_BANK_OFFSET, az = a.z + nz * side * RIVER_BANK_OFFSET;
      const bx = b.x + nx * side * RIVER_BANK_OFFSET, bz = b.z + nz * side * RIVER_BANK_OFFSET;
      const ay = terrainHeightAt(ax, az), by = terrainHeightAt(bx, bz);
      bars.push(makeRailMatrix({ x: ax, y: ay + 1.5, z: az }, { x: bx, y: by + 1.5, z: bz }));
      bars.push(makeRailMatrix({ x: ax, y: ay + 0.75, z: az }, { x: bx, y: by + 0.75, z: bz }));
      if (i % 2 === 0) {
        posts.push(new THREE.Matrix4().compose(
          new THREE.Vector3(ax, ay + 0.8, az), new THREE.Quaternion(), new THREE.Vector3(0.26, 1.9, 0.26)
        ));
      }
      RIVER_BARRIER_SEGMENTS.push({ ax, az, bx, bz, nx: nx * side, nz: nz * side, maxY: Math.max(ay, by) + 2 });
    }
  }

  const lakeBars = [], lakePosts = [];
  const segments = 96;
  for (let i = 0; i < segments; i++) {
    const a = i / segments * Math.PI * 2, b = (i + 1) / segments * Math.PI * 2;
    const mid = (a + b) / 2;
    if (Math.abs(Math.atan2(Math.sin(mid + 0.44), Math.cos(mid + 0.44))) < 0.22) continue;
    const ax = LAKE.centerX + Math.cos(a) * LAKE.radiusX * 1.08;
    const az = LAKE.centerZ + Math.sin(a) * LAKE.radiusZ * 1.08;
    const bx = LAKE.centerX + Math.cos(b) * LAKE.radiusX * 1.08;
    const bz = LAKE.centerZ + Math.sin(b) * LAKE.radiusZ * 1.08;
    const ay = terrainHeightAt(ax, az), by = terrainHeightAt(bx, bz);
    lakeBars.push(makeRailMatrix({ x: ax, y: ay + 1.5, z: az }, { x: bx, y: by + 1.5, z: bz }));
    lakeBars.push(makeRailMatrix({ x: ax, y: ay + 0.75, z: az }, { x: bx, y: by + 0.75, z: bz }));
    if (i % 4 === 0) lakePosts.push(new THREE.Matrix4().compose(
      new THREE.Vector3(ax, ay + 0.8, az), new THREE.Quaternion(), new THREE.Vector3(0.26, 1.9, 0.26)
    ));
    const nx = Math.cos(mid) / LAKE.radiusX, nz = Math.sin(mid) / LAKE.radiusZ;
    const normalLength = Math.hypot(nx, nz) || 1;
    RIVER_BARRIER_SEGMENTS.push({ ax, az, bx, bz, nx: nx / normalLength, nz: nz / normalLength, maxY: Math.max(ay, by) + 2 });
  }
  addRailInstances(bars.concat(lakeBars), posts.concat(lakePosts));
}
const groundSize = 2200;
const groundMaterial = terrain.groundMaterial;
const WET_CELL_MAX = 12, WET_TRAIL_MAX = 32, WET_MAP_SIZE = IS_MOBILE ? 64 : 128;
const wetMapPixels = new Uint8Array(WET_MAP_SIZE * WET_MAP_SIZE);
const wetMapTexture = new THREE.DataTexture(wetMapPixels, WET_MAP_SIZE, WET_MAP_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
wetMapTexture.magFilter = THREE.LinearFilter;
wetMapTexture.minFilter = THREE.LinearFilter;
wetMapTexture.generateMipmaps = false;
wetMapTexture.needsUpdate = true;
const wetFootprintUniforms = {
  uWetMap: { value: wetMapTexture },
  uWetMapBounds: { value: new THREE.Vector4(WORLD_BOUNDS.minX, WORLD_BOUNDS.minZ,
    WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX, WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ) }
};
const WET_FIELD_GLSL = `
uniform sampler2D uWetMap;
uniform vec4 uWetMapBounds;
float stormWetAt(vec2 p) {
  vec2 uv = (p - uWetMapBounds.xy) / uWetMapBounds.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
  return texture2D(uWetMap, clamp(uv, 0.0, 1.0)).r;
}`;
const waterUniforms = {
  uTime: { value: 0 }
};
function applyWaterSurfaceShader(material) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uWaterTime = waterUniforms.uTime;
    shader.uniforms.uWetMap = wetFootprintUniforms.uWetMap;
    shader.uniforms.uWetMapBounds = wetFootprintUniforms.uWetMapBounds;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float waterDepth;
varying vec3 vWaterWorld;
varying float vWaterDepth;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 waterWorldPosition = modelMatrix * vec4(transformed, 1.0);
vWaterWorld = waterWorldPosition.xyz;
vWaterDepth = waterDepth;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWaterWorld;
varying float vWaterDepth;
uniform float uWaterTime;
${WET_FIELD_GLSL}
float waterWave(vec2 p) {
  float t = uWaterTime;
  float broad = sin(p.x * 0.12 + t * 0.55) * 0.45 + sin(p.y * 0.16 - t * 0.42) * 0.35;
  float detail = sin((p.x + p.y) * 0.48 + t * 0.9) * 0.12;
  float rain = sin(p.x * 1.35 + t * 2.4) * sin(p.y * 1.55 - t * 2.1) * stormWetAt(p) * 0.08;
  return broad + detail + rain;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float waterDepthBlend = smoothstep(0.08, 3.4, vWaterDepth);
float waterViewZ = normalize((viewMatrix * vec4(vWaterWorld, 1.0)).xyz).z;
float waterFresnel = pow(1.0 - abs(waterViewZ), 4.0);
float waterFoam = (1.0 - smoothstep(0.12, 0.85, vWaterDepth)) * 0.32;
vec3 shallowWater = vec3(0.12, 0.40, 0.43);
vec3 deepWater = vec3(0.018, 0.105, 0.16);
vec3 waterColor = mix(shallowWater, deepWater, waterDepthBlend);
waterColor = mix(waterColor, vec3(0.68, 0.78, 0.76), waterFoam);
waterColor = mix(waterColor, vec3(0.56, 0.72, 0.82), waterFresnel * 0.48);
diffuseColor.rgb = waterColor;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
float waterHeight = waterWave(vWaterWorld.xz);
normal = normalize(normal + vec3(-dFdx(waterHeight) * 1.8, -dFdy(waterHeight) * 1.8, 0.0));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.08, waterFresnel * 0.65);`);
  };
  material.customProgramCacheKey = () => 'realistic-water-surface-v1';
  material.needsUpdate = true;
}
function createRiverWater() {
  const waterMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.04, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  applyWaterSurfaceShader(waterMaterial);
  const samples = sampleRiverCenterline();
  const positions = [], uvs = [], depths = [], indices = [];
  for (let i = 0; i < samples.length; i++) {
    const before = samples[Math.max(0, i - 1)], after = samples[Math.min(samples.length - 1, i + 1)];
    const dx = after.x - before.x, dz = after.z - before.z, length = Math.hypot(dx, dz) || 1;
    const nx = -dz / length, nz = dx / length;
    for (const side of [-1, 1]) {
      const x = samples[i].x + nx * side * RIVER_HALF_WIDTH;
      const z = samples[i].z + nz * side * RIVER_HALF_WIDTH;
      positions.push(x, RIVER_WATER_Y, z);
      depths.push(Math.max(0, RIVER_WATER_Y - terrainHeightAt(x, z)));
      uvs.push(i / 8, side > 0 ? 1 : 0);
    }
    if (i < samples.length - 1) {
      const v = i * 2;
      indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const riverGeometry = new THREE.BufferGeometry();
  riverGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  riverGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  riverGeometry.setAttribute('waterDepth', new THREE.Float32BufferAttribute(depths, 1));
  riverGeometry.setIndex(indices);
  riverGeometry.computeVertexNormals();
  const river = new THREE.Mesh(riverGeometry, waterMaterial);
  river.receiveShadow = true;
  river.renderOrder = 2;
  scene.add(river);
  freezeStaticTransforms(river);

  const lakeGeometry = new THREE.CircleGeometry(1, 80);
  const lakePositions = lakeGeometry.attributes.position;
  const lakeDepths = new Float32Array(lakePositions.count);
  for (let i = 0; i < lakePositions.count; i++) {
    const x = LAKE.centerX + lakePositions.getX(i) * LAKE.radiusX;
    const z = LAKE.centerZ - lakePositions.getY(i) * LAKE.radiusZ;
    lakeDepths[i] = Math.max(0, RIVER_WATER_Y - terrainHeightAt(x, z));
  }
  lakeGeometry.setAttribute('waterDepth', new THREE.BufferAttribute(lakeDepths, 1));
  const lake = new THREE.Mesh(lakeGeometry, waterMaterial);
  lake.rotation.x = -Math.PI / 2;
  lake.scale.set(LAKE.radiusX, LAKE.radiusZ, 1);
  lake.position.set(LAKE.centerX, RIVER_WATER_Y, LAKE.centerZ);
  lake.renderOrder = 2;
  scene.add(lake);
  freezeStaticTransforms(lake);
  createRiverBankRails();
}
createRiverWater();
const grid = new THREE.GridHelper(groundSize, 80, 0x445566, 0x333d4d);
grid.visible = false;
scene.add(grid);
const structures = [];
const farmFlyingProps = [];
const largeDebris = [];
// Bound flying debris so a tornado moving through a populated area cannot
// flood the scene with thousands of independently simulated meshes.
const MAX_LARGE_DEBRIS = IS_MOBILE ? 35 : 105;
const MAX_LARGE_DEBRIS_SPAWNS_PER_FRAME = IS_MOBILE ? 3 : 9;
let largeDebrisSpawnsThisFrame = 0;
const LARGE_DEBRIS_LIE_TIME = 30;
const HOUSE_CAP = 30;
const NORTH_CITY_HOUSE_CAP = 25;
const HOUSE_RESPAWN_INTERVAL = 120;
const ROAD_LAYOUT = { count: 3, spacing: 75, length: 700, halfWidth: 6.5 };
const CITY_ROAD_REGIONS = [REGIONS.mainCity, REGIONS.northCity];
const RING_ROAD_RADIUS = 450;
const BYPASS = { ringDist: 860, uMin: -760, uMax: 2960, deckY: 12, width: 20, rampBottomY: 0.08, pierSpacing: 42, rampUs: [-304, 304, 1975, 2425] };
BYPASS.rampDepth = BYPASS.ringDist - RING_ROAD_RADIUS; // ramps land exactly on the ring road
const BYPASS_DECK_SURFACE_Y = BYPASS.deckY + 0.35;
const BYPASS_RAMP_SNAP_TOLERANCE = 2.4;
const BYPASS_SIDES = ['W', 'E'];
const BYPASS_COLLIDERS = [];
const BYPASS_RAMP_US = { N: [], S: [], E: [], W: [] };
let BYPASS_SPECIAL_RAMP = null;
const RING_ROAD_WIDTH = 8;
const RING_ROAD_SEGMENTS = [];
const RING_ROAD_POLE_PATHS = [];
const RING_SPURS = [];
const ROAD_SIDEWALK_WIDTH = 1.7;
const ROAD_CURB_HEIGHT = 0.16;
const ROAD_CURB_WIDTH = 0.2;
const ROAD_GUTTER_WIDTH = 0.34;
const ZEBRA_CROSSING_WIDTH = 3.1;
let houseRespawnTimer = 0;
let houseRespawnPending = false;
const asphaltTexture = createSurfaceTexture('#383c40', ['#22262a', '#4c5052', '#5b5c58'], 1, 1);
const roadMaterial = new THREE.MeshStandardMaterial({ color: 0xb4b4b0, map: asphaltTexture, roughness: 0.95 });
applySurfaceDetailMaps(roadMaterial, asphaltTexture, 0.22);
const roadLineMaterial = new THREE.MeshStandardMaterial({ color: 0xd7c979, roughness: 0.8 });
const roadEdgeMaterial = new THREE.MeshStandardMaterial({ color: 0x7c858d, roughness: 0.88 });
const sidewalkMaterial = new THREE.MeshStandardMaterial({ color: 0x9a9689, roughness: 0.93 });
const crosswalkMaterial = new THREE.MeshStandardMaterial({ color: 0xe8e5d8, roughness: 0.82 });
const drivewayMaterial = new THREE.MeshStandardMaterial({ color: 0x636566, roughness: 0.82, metalness: 0.03 });
const roadWhiteMaterial = new THREE.MeshStandardMaterial({ color: 0xe9e7dc, roughness: 0.75 });
const roadYellowMaterial = new THREE.MeshStandardMaterial({ color: 0xe0b52a, roughness: 0.75 });
const ROAD_TILE = 8;
function worldUVBox(w, h, d, wx, wz, tile = ROAD_TILE) {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (wx + p.getX(i)) / tile, (wz + p.getZ(i)) / tile);
  return g;
}
function roadSpans(length, gapHalf) {
  const out = [];
  let start = -length / 2;
  for (let j = -ROAD_LAYOUT.count; j <= ROAD_LAYOUT.count; j++) {
    const c = j * ROAD_LAYOUT.spacing, a = c - gapHalf, b = c + gapHalf;
    if (b <= start || a >= length / 2) continue;
    if (a - start > 0.05) out.push([start, a]);
    start = Math.max(start, b);
  }
  if (length / 2 - start > 0.05) out.push([start, length / 2]);
  return out;
}
const lampPoleMaterial = new THREE.MeshStandardMaterial({ color: 0x27303a, metalness: 0.72, roughness: 0.38 });
const lampGlowMaterial = new THREE.MeshStandardMaterial({ color: 0xffedcf, emissive: 0xffd09a, emissiveIntensity: 3, roughness: 0.25 });
const streetLamps = [];
const windowMaterial = new THREE.MeshStandardMaterial({color: 0x9dc8e8,emissive: 0x18334a,emissiveIntensity: 0.35,roughness: 0.28,metalness: 0.15,});
const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x4c4140, roughness: 1 });
const litWindowMaterial = new THREE.MeshStandardMaterial({color: 0xffefdc,emissive: 0xffd9b3,emissiveIntensity: 0,roughness: 0.35,metalness: 0.05});
const LIT_WINDOW_CHANCE = 0.3;
const roadCurbMaterial = new THREE.MeshStandardMaterial({ color: 0xbdb9ac, roughness: 0.85 });
const roadGutterMaterial = new THREE.MeshStandardMaterial({ color: 0x2c2e30, roughness: 0.9 });
const roadDrainMaterial = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.6, metalness: 0.4 });
const stopLineMaterial = new THREE.MeshStandardMaterial({ color: 0xe8e5d8, roughness: 0.75 });
const signPostMaterial = new THREE.MeshStandardMaterial({ color: 0x8b8d8f, metalness: 0.7, roughness: 0.35 });
const stopSignMaterial = new THREE.MeshStandardMaterial({ color: 0xb5121b, roughness: 0.55, metalness: 0.1 });
const stopSignTrimMaterial = new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.5 });
const _lampMatrix = new THREE.Matrix4();
const _lampQuat = new THREE.Quaternion();
const _lampEuler = new THREE.Euler();
const _lampScale = new THREE.Vector3(1, 1, 1);
function lampMat(x, y, z, rotX = 0) {
  _lampEuler.set(rotX, 0, 0);
  _lampQuat.setFromEuler(_lampEuler);
  return _lampMatrix.compose(new THREE.Vector3(x, y, z), _lampQuat, _lampScale);
}
function addStreetLamp(road, position, side, isHorizontal) {
  const lamp = new THREE.Group();
  lamp.position.copy(position);
  if (!isHorizontal) lamp.rotation.y = Math.PI / 2;
  const poleBatcher = createBatcher(lamp, true);
  const glowBatcher = createBatcher(lamp, false);
  poleBatcher.add(new RoundedBoxGeometry(0.46, 0.22, 0.46, 2, 0.04), lampPoleMaterial, lampMat(0, 0.11, 0));
  poleBatcher.add(new THREE.CylinderGeometry(0.19, 0.22, 0.05, 12), lampPoleMaterial, lampMat(0, 0.24, 0));
  poleBatcher.add(new THREE.CylinderGeometry(0.115, 0.14, 4.2, 10), lampPoleMaterial, lampMat(0, 2.35, 0));
  poleBatcher.add(new THREE.CylinderGeometry(0.08, 0.115, 3.1, 10), lampPoleMaterial, lampMat(0, 6.0, 0));
  poleBatcher.add(new THREE.BoxGeometry(0.1, 0.32, 0.03), lampPoleMaterial, lampMat(0, 1.0, 0.14));
  poleBatcher.add(new THREE.CylinderGeometry(0.06, 0.075, 0.5, 8), lampPoleMaterial, lampMat(0, 7.35, -side * 0.18, side * 1.05));
  poleBatcher.add(new THREE.CylinderGeometry(0.045, 0.06, 1.55, 8), lampPoleMaterial, lampMat(0, 7.62, -side * 0.95, side * 1.35));
  poleBatcher.add(new RoundedBoxGeometry(0.55, 0.18, 0.4, 2, 0.03), lampPoleMaterial, lampMat(0, 7.48, -side * 1.68));
  poleBatcher.add(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 6), lampPoleMaterial, lampMat(0, 4.9, side * 0.28, -side * 1.2));
  glowBatcher.add(new THREE.BoxGeometry(0.48, 0.03, 0.34), lampGlowMaterial, lampMat(0, 7.38, -side * 1.68));
  poleBatcher.flush();
  glowBatcher.flush();
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 6), lampGlowMaterial);
  bulb.position.set(0, 7.34, -side * 1.68);
  bulb.castShadow = false;
  bulb.receiveShadow = false;
  lamp.add(bulb);
  road.add(lamp);
  lamp.userData={active:true,collisionRadius:0.42,road,bulb,wx:road.position.x+position.x,wz:road.position.z+position.z};
  streetLamps.push(lamp);
}
const STREETLAMP_LIGHT_POOL_SIZE = IS_MOBILE ? 2 : 8;
const STREETLAMP_LIGHT_RADIUS = 180;
const STREETLAMP_LIGHT_RADIUS_SQ = STREETLAMP_LIGHT_RADIUS * STREETLAMP_LIGHT_RADIUS;
const STREETLAMP_LIGHTING_INTERVAL = 0.2;
const streetLampLightPool = [];
for (let i = 0; i < STREETLAMP_LIGHT_POOL_SIZE; i++) {
  const spot = new THREE.SpotLight(0xffe2c2, 0, 55, Math.PI / 2.9, 0.72, 1.25);
  spot.visible = true;
  spot.castShadow = false;
  scene.add(spot);
  scene.add(spot.target);
  streetLampLightPool.push(spot);
}
let streetLampLightingTimer = STREETLAMP_LIGHTING_INTERVAL;
const scratchLampWorldPos = new THREE.Vector3();
const streetLampLightCandidates = [];
function updateStreetLampGroundLighting(dt) {
  streetLampLightingTimer += dt;
  if (streetLampLightingTimer < STREETLAMP_LIGHTING_INTERVAL) return;
  streetLampLightingTimer = 0;
  if (nightFactor <= 0.02) {
    for (const spot of streetLampLightPool) spot.intensity = 0;
    return;
  }
  const playerPosition = vehicleGroup.position;
  streetLampLightCandidates.length = 0;
  for (const lamp of streetLamps) {
    if (!lamp.userData.active || lamp.userData.flight || !lamp.visible) continue;
    const dx = lamp.userData.wx - playerPosition.x;
    const dz = lamp.userData.wz - playerPosition.z;
    const distSq = dx * dx + dz * dz;
    if (distSq <= STREETLAMP_LIGHT_RADIUS_SQ) streetLampLightCandidates.push({ lamp, distSq });
  }
  streetLampLightCandidates.sort((a, b) => a.distSq - b.distSq);
  for (let i = 0; i < streetLampLightPool.length; i++) {
    const spot = streetLampLightPool[i];
    const candidate = streetLampLightCandidates[i];
    if (!candidate) {
      spot.intensity = 0;
      continue;
    }
    candidate.lamp.userData.bulb.getWorldPosition(scratchLampWorldPos);
    spot.position.copy(scratchLampWorldPos);
    spot.target.position.set(scratchLampWorldPos.x, 0, scratchLampWorldPos.z);
    spot.target.updateMatrixWorld();
    spot.intensity = 65 * nightFactor;
  }
}
function createBatcher(target, shadow=false) {
  const buckets = new Map();
  return {
    add(geometry, material, matrix) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      if (matrix) g.applyMatrix4(matrix);
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
      if (!buckets.has(material)) buckets.set(material, []);
      buckets.get(material).push(g);
    },
    flush() {
      const out = [];
      for (const [material, list] of buckets) {
        const merged = mergeGeometries(list, false);
        list.forEach(g => g.dispose());
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, material);
        mesh.castShadow = shadow; mesh.receiveShadow = shadow;
        target.add(mesh); out.push(mesh);
      }
      buckets.clear();
      return out;
    }
  };
}
const _roadMatrix = new THREE.Matrix4();
function roadMat(x, y, z) {return _roadMatrix.identity().setPosition(x, y, z);}
const roadSeamHGeo = new THREE.BoxGeometry(0.03, 0.02, ROAD_SIDEWALK_WIDTH * 0.94);
const roadSeamVGeo = new THREE.BoxGeometry(ROAD_SIDEWALK_WIDTH * 0.94, 0.02, 0.03);
const roadDashHGeo = new THREE.BoxGeometry(3.0, 0.022, 0.14);
const roadDashVGeo = new THREE.BoxGeometry(0.14, 0.022, 3.0);
const roadDrainHGeo = new THREE.BoxGeometry(0.7, 0.02, ROAD_GUTTER_WIDTH * 0.9);
const roadDrainVGeo = new THREE.BoxGeometry(ROAD_GUTTER_WIDTH * 0.9, 0.02, 0.7);
function addRoad(position, size) {
  const road = new THREE.Group();
  road.position.copy(position);
  const isHorizontal = size.x > size.z;
  const roadLength = isHorizontal ? size.x : size.z;
  const roadWidth = isHorizontal ? size.z : size.x;
  const hw = roadWidth / 2;
  const surface = new THREE.Mesh(worldUVBox(size.x, 0.08, size.z, position.x, position.z), roadMaterial);
  surface.position.y = 0.04;
  surface.receiveShadow = true;
  road.add(surface);

  const paintB = createBatcher(road, false);
  const solidB = createBatcher(road, true);
  const strip = (len, h, wid) => new THREE.BoxGeometry(isHorizontal ? len : wid, h, isHorizontal ? wid : len);
  const put = (b, geo, mat, t, s, y) => b.add(geo, mat, roadMat(isHorizontal ? t : s, y, isHorizontal ? s : t));

  // curbs end at the crossing kerb line; sidewalks of horizontal roads end there and
  // those of vertical roads end at the far sidewalk edge, so corners are covered exactly once
  const curbSpans = roadSpans(roadLength, hw + ROAD_CURB_WIDTH);
  const walkSpans = roadSpans(roadLength, isHorizontal ? hw + ROAD_CURB_WIDTH : hw + ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH);
  const gutterOff = hw - ROAD_GUTTER_WIDTH / 2;
  const curbOff = hw + ROAD_CURB_WIDTH / 2;
  const walkOff = hw + ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH / 2;
  const seamGeo = isHorizontal ? roadSeamHGeo : roadSeamVGeo;
  for (const side of [-1, 1]) {
    put(paintB, strip(roadLength, 0.03, ROAD_GUTTER_WIDTH), roadGutterMaterial, 0, side * gutterOff, 0.075);
    for (const [a, b] of curbSpans) put(solidB, strip(b - a, 0.2, ROAD_CURB_WIDTH), roadCurbMaterial, (a + b) / 2, side * curbOff, 0.1);
    for (const [a, b] of walkSpans) {
      put(solidB, strip(b - a, 0.2, ROAD_SIDEWALK_WIDTH), sidewalkMaterial, (a + b) / 2, side * walkOff, 0.1);
      for (let t = a + 5; t < b - 1; t += 10) put(paintB, seamGeo, roadGutterMaterial, t, side * walkOff, 0.2);
    }
  }

  // double yellow centre, white dashed lane lines, white edge lines, all stopping at the stop bars
  for (const [a, b] of roadSpans(roadLength, 12.6)) {
    const len = b - a, mid = (a + b) / 2;
    for (const s of [-0.17, 0.17]) put(paintB, strip(len, 0.022, 0.1), roadYellowMaterial, mid, s, 0.096);
    for (const s of [-1, 1]) put(paintB, strip(len, 0.022, 0.15), roadWhiteMaterial, mid, s * (hw - 0.35), 0.096);
    for (let t = a + 2; t + 4 <= b; t += 9) {
      for (const s of [-1, 1]) put(paintB, strip(3, 0.022, 0.12), roadWhiteMaterial, t + 1.5, s * hw / 2, 0.096);
    }
  }

  const drainSpacing = 24;
  const drainGeo = isHorizontal ? roadDrainHGeo : roadDrainVGeo;
  for (let offset = -roadLength / 2 + 12; offset < roadLength / 2; offset += drainSpacing) {
    if (Math.abs(offset - Math.round(offset / ROAD_LAYOUT.spacing) * ROAD_LAYOUT.spacing) < 14) continue;
    const side = Math.round(offset / drainSpacing) % 2 === 0 ? -1 : 1;
    put(paintB, drainGeo, roadDrainMaterial, offset, side * (hw - ROAD_GUTTER_WIDTH / 2), 0.082);
  }
  paintB.flush();
  solidB.flush().forEach(m => { m.castShadow = false; m.receiveShadow = true; });

  const lampSpacing = 45;
  let lampIndex = 0;
  for (let offset = -roadLength / 2 + 38; offset < roadLength / 2 - 20; offset += lampSpacing) {
    if (Math.abs(offset - Math.round(offset / ROAD_LAYOUT.spacing) * ROAD_LAYOUT.spacing) < 16) continue;
    const side = lampIndex++ % 2 === 0 ? -1 : 1;
    const shoulderOffset = hw + ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH + 0.4;
    addStreetLamp(road, new THREE.Vector3(isHorizontal ? offset : side * shoulderOffset, 0, isHorizontal ? side * shoulderOffset : offset), side, isHorizontal);
  }
  scene.add(road);
  freezeStaticTransforms(road);
  structures.push({ object: road, type: 'road', destroyed: false });
}
function cityRoadHalfLength(offset) {
  // Only the 3 central avenues (-150,0,150) run full 700m to meet the ring
  // connectors. All other streets stop flush at the last intersection
  // (±225 + half asphalt width) so no dead-end stubs stick out into grass.
  const a = Math.abs(offset);
  const arterial = a < 0.01 || Math.abs(a - 150) < 0.01;
  return arterial ? ROAD_LAYOUT.length / 2 : ROAD_LAYOUT.count * ROAD_LAYOUT.spacing + ROAD_LAYOUT.halfWidth;
}
function generateRoads(count, spacing, roadLength, centerX = 0, centerZ = 0) {
  const roadWidth = ROAD_LAYOUT.halfWidth * 2;
  for (let i = -count; i <= count; i++) {
    const offset = i * spacing, half = cityRoadHalfLength(offset);
    const len = half * 2;
    void roadLength;
    addRoad(new THREE.Vector3(centerX, 0, centerZ + offset), new THREE.Vector3(len, 1, roadWidth));
    addRoad(new THREE.Vector3(centerX + offset, 0, centerZ), new THREE.Vector3(roadWidth, 1, len));
  }
}
generateRoads(ROAD_LAYOUT.count, ROAD_LAYOUT.spacing, ROAD_LAYOUT.length);
generateRoads(ROAD_LAYOUT.count, ROAD_LAYOUT.spacing, ROAD_LAYOUT.length, REGIONS.northCity.centerX, REGIONS.northCity.centerZ);

const roadKit = createRoadKit({
  scene, labTex, createSurfaceTexture, createBatcher, addStreetLamp, streetLamps, terrainHeightAt,
  isOnOtherRoad: (x, z) => isPointOnRoad(x, z, 0.4),
  inWater: (x, z) => isRiverOrLakeAt(x, z),
  nearWater: (x, z) => terrainDistanceToRiver(x, z) < RIVER_BANK_OFFSET + 70 ||
    Math.hypot((x - LAKE.centerX) / LAKE.radiusX, (z - LAKE.centerZ) / LAKE.radiusZ) < 1.4,
  onMaterial: (m) => applyWetShader(m, { darken: 0.3, rough: 0.05, metal: 0.55, scale: 0.06 })
});

const bypassGroup=new THREE.Group();
scene.add(bypassGroup);

const bypassRoadMat=roadMaterial; // reuse the same paved-asphalt look as the ground roads
const bypassLineMat=new THREE.MeshStandardMaterial({color:0xf4f4f4,roughness:0.7});
const bypassYellowLineMat=new THREE.MeshStandardMaterial({color:0xe8c33c,roughness:0.7});
const bypassBarrierMat=new THREE.MeshStandardMaterial({color:0xbdbdb7,roughness:0.88,metalness:0.02});
const bypassBarrierCapMat=new THREE.MeshStandardMaterial({color:0x8f8f89,roughness:0.85});
const bypassSupportMat=new THREE.MeshStandardMaterial({color:0x6c6c67,roughness:0.86,metalness:0.04});
const bypassPierCapMat=new THREE.MeshStandardMaterial({color:0x5c5c58,roughness:0.84});
const bypassAbutmentMat=new THREE.MeshStandardMaterial({color:0x76766f,roughness:0.9});

const bAxis = s => (s === 'N' || s === 'S') ? 'x' : 'z';
const bSign = s => (s === 'N' || s === 'E') ? 1 : -1;
// u = along the deck, v = offset from the deck centerline (positive = outward)
function bWorld(side, u, v) {
  const f = bSign(side) * (BYPASS.ringDist + v);
  return bAxis(side) === 'x' ? { x: u, z: f } : { x: f, z: u };
}
function bLocal(side, x, z) {
  const ax = bAxis(side);
  return { u: ax === 'x' ? x : z, v: bSign(side) * (ax === 'x' ? z : x) - BYPASS.ringDist };
}
function bSize(side, along, across, h) {
  return bAxis(side) === 'x' ? { x: along, y: h, z: across } : { x: across, y: h, z: along };
}
function addBypassBarrierSegment(x, surfaceY, z, length, rotationY = 0) {
  const g = new THREE.Group();
  g.position.set(x, surfaceY, z);
  g.rotation.y = rotationY;
  bypassGroup.add(g);
  const parts = [[0.5, 0.62, 0.25, bypassBarrierMat], [0.36, 0.4, 0.68, bypassBarrierMat], [0.14, 0.26, 0.93, bypassBarrierCapMat]];
  for (const [h, w, y, mat] of parts) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(length, h, w), mat);
    m.position.y = y;
    g.add(m);
  }
}
function addBypassPierAt(x,z,surfaceY,axis,supportOffset=null){
  // axis: 'x' | 'z' | angle in radians = direction the two columns are spread along
  const gy=Math.min(0,terrainHeightAt(x,z));
  const a=axis==='x'?0:axis==='z'?Math.PI/2:axis;
  const capT=0.7,capTop=Math.max(1.4,surfaceY-0.35),capBot=capTop-capT;
  const colH=Math.max(0.5,capBot)-gy,off=supportOffset??BYPASS.width*0.27;
  const g=new THREE.Group();
  g.position.set(x,0,z);
  g.rotation.y=-a;
  bypassGroup.add(g);
  for(const s of [-1,1]){
    const col=new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.68,colH,12),bypassSupportMat);
    col.position.set(s*off,gy+colH/2,0);
    const foot=new THREE.Mesh(new THREE.BoxGeometry(1.7,0.5,2.3),bypassSupportMat);
    foot.position.set(s*off,gy+0.25,0);
    g.add(col);g.add(foot);
    // Ramp supports sit beyond the roadway edge; don't leave an invisible
    // circular blocker in the ramp's vehicle path for these support columns.
    if(supportOffset===null) BYPASS_COLLIDERS.push({x:x+Math.cos(a)*s*off,z:z+Math.sin(a)*s*off,radius:0.8,topY:Math.max(0.5,capBot)});
  }
  const capWidth=supportOffset===null?BYPASS.width*0.74:supportOffset*2+1.7;
  const cap=new THREE.Mesh(new THREE.BoxGeometry(capWidth,capT,2),bypassPierCapMat);
  cap.position.y=capBot+capT/2;
  g.add(cap);
}

const bypassKit = createBypassKit({
  BYPASS, bWorld, bAxis, bSign, bypassGroup, deckSurfaceY: BYPASS_DECK_SURFACE_Y, colliders: BYPASS_COLLIDERS,
  roadKit, createBatcher, addBypassPierAt, addBypassBarrierSegment, lampPoleMaterial, lampGlowMaterial,
  barrierMat: bypassBarrierMat, barrierCapMat: bypassBarrierCapMat, ringHalf: RING_ROAD_WIDTH / 2
});
function buildBypassLoop() {
  for (const side of BYPASS_SIDES) {
    bypassKit.buildDeckSide(side);
    BYPASS_RAMP_US[side] = [...BYPASS.rampUs];
    BYPASS.rampUs.forEach(u => bypassKit.buildRampSide(side, u));
  }
}
buildBypassLoop();
freezeStaticTransforms(bypassGroup);
const BYPASS_CURVE_SEGMENTS=[];

function addRingRoadSegment(ax, az, bx, bz, width) {
  RING_ROAD_SEGMENTS.push({ ax, az, bx, bz, halfWidth: width / 2 });
}
function buildRingRoad(r, centerX = 0, centerZ = 0) {
  const c = [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]];
  const radius = 46;
  const rounded = [];
  for (let i = 0; i < 4; i++) {
    const prev = c[(i + 3) % 4], corner = c[i], next = c[i + 1];
    const inX = corner[0] + Math.sign(prev[0] - corner[0]) * radius;
    const inZ = corner[1] + Math.sign(prev[1] - corner[1]) * radius;
    const outX = corner[0] + Math.sign(next[0] - corner[0]) * radius;
    const outZ = corner[1] + Math.sign(next[1] - corner[1]) * radius;
    if (i === 0) rounded.push({ x: centerX + inX, z: centerZ + inZ });
    for (let k = 0; k <= 6; k++) {
      const u = k / 6, w = 1 - u;
      rounded.push({
        x: centerX + w * w * inX + 2 * w * u * corner[0] + u * u * outX,
        z: centerZ + w * w * inZ + 2 * w * u * corner[1] + u * u * outZ
      });
    }
    const nextCorner = c[(i + 1) % 4];
    rounded.push({
      x: centerX + nextCorner[0] - Math.sign(nextCorner[0] - corner[0]) * radius,
      z: centerZ + nextCorner[1] - Math.sign(nextCorner[1] - corner[1]) * radius
    });
  }
  for (let i = 0; i < rounded.length - 1; i++) {
    const a = rounded[i], b = rounded[i + 1];
    RING_ROAD_SEGMENTS.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, halfWidth: RING_ROAD_WIDTH / 2 });
  }
  RING_ROAD_POLE_PATHS.push({ points: rounded, halfWidth: RING_ROAD_WIDTH / 2 });
  roadKit.addPath(c.slice(0, 4).map(p => ({ x: centerX + p[0], z: centerZ + p[1] })), { width: RING_ROAD_WIDTH, kind: 'rural', radius: 46, closed: true });
  // Random branched spurs near main city removed - ring stays clean.
}
buildRingRoad(RING_ROAD_RADIUS);
buildRingRoad(RING_ROAD_RADIUS, REGIONS.northCity.centerX, REGIONS.northCity.centerZ);

const BYPASS_CITY_CONNECTORS = [];
function isPointOnRingRoad(x, z, margin = 0) {
  for (const s of RING_ROAD_SEGMENTS) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const t = THREE.MathUtils.clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    if (Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) <= s.halfWidth + margin) return true;
  }
  return false;
}

function nearestBypassCurve(x, z) {
  if (!BYPASS_CURVE_SEGMENTS.length) return null;
  if (!isNearBypassCurveRegion(x, z)) return null;
  let best = null, bestD = Infinity;
  for (const s of BYPASS_CURVE_SEGMENTS) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const t = THREE.MathUtils.clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const cx = s.ax + dx * t, cz = s.az + dz * t, d = Math.hypot(x - cx, z - cz);
    if (d < bestD) { bestD = d; best = { d, cx, cz, hw: s.halfWidth }; }
  }
  return best && best.d <= best.hw ? best : null;
}
function isNearBypassCurve(x, z, margin = 0) {
  if (!BYPASS_CURVE_SEGMENTS.length) return false;
  if (!isNearBypassCurveRegion(x, z, margin)) return false;
  for (const s of BYPASS_CURVE_SEGMENTS) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const t = THREE.MathUtils.clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    if (Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) <= s.halfWidth + margin) return true;
  }
  return false;
}
function isNearBypassCurveRegion(x, z, margin = 0) {
  const nearEnd = value => value <= BYPASS.uMin + 8 + margin || value >= BYPASS.uMax - 8 - margin;
  return nearEnd(x) && nearEnd(z);
}
function getBypassSurfaceY(x, z, currentY = ROAD_SURFACE_Y) {
  const hw = BYPASS.width * 0.5;
  const terrainY = terrainHeightAt(x, z);
  const deckIsAboveTerrain = BYPASS_DECK_SURFACE_Y > terrainY + 0.35;
  for (const side of BYPASS_SIDES) {
    const { u, v } = bLocal(side, x, z);
    if (
      deckIsAboveTerrain &&
      u >= BYPASS.uMin && u <= BYPASS.uMax && Math.abs(v) <= hw &&
      Math.abs(currentY - BYPASS_DECK_SURFACE_Y) <= BYPASS_RAMP_SNAP_TOLERANCE
    ) return BYPASS_DECK_SURFACE_Y;
    for (const ru of BYPASS_RAMP_US[side]) {
      if (Math.abs(u - ru) > hw || v < -BYPASS.rampDepth || v > 0) continue;
      const rampY = THREE.MathUtils.lerp(BYPASS.rampBottomY, BYPASS_DECK_SURFACE_Y, (v + BYPASS.rampDepth) / BYPASS.rampDepth);
      // A hillside can overlap the ramp footprint. If its surface is above
      // the ramp, keep the vehicle on terrain instead of lifting it onto the
      // bypass as it climbs.
      if (rampY > terrainY + 0.35 && Math.abs(currentY - rampY) <= BYPASS_RAMP_SNAP_TOLERANCE) return rampY;
    }
  }
  if (deckIsAboveTerrain && Math.abs(currentY - BYPASS_DECK_SURFACE_Y) <= BYPASS_RAMP_SNAP_TOLERANCE && nearestBypassCurve(x, z)) return BYPASS_DECK_SURFACE_Y;
  return null;
}
function isInBypassFootprint(x, z) {
  const hw = BYPASS.width * 0.5;
  for (const side of BYPASS_SIDES) {
    const { u, v } = bLocal(side, x, z);
    if (u >= BYPASS.uMin && u <= BYPASS.uMax && Math.abs(v) <= hw) return true;
    for (const ru of BYPASS_RAMP_US[side]) if (Math.abs(u - ru) <= hw && v >= -BYPASS.rampDepth && v <= 0) return true;
  }
  return false;
}

function getDrivingSurfaceY(x,z,currentY=ROAD_SURFACE_Y){
  const bypassY = getBypassSurfaceY(x,z,currentY);
  if (bypassY !== null) return bypassY;
  const northBridgeY = northRiverBridgeSurfaceAt(x,z);
  if (northBridgeY !== null) return northBridgeY;
  if (
    x >= RIVER_BRIDGE.startX && x <= RIVER_BRIDGE.endX &&
    Math.abs(z - RIVER_BRIDGE.z) <= RIVER_BRIDGE.width / 2
  ) return bridgeHeightAt(x);
  if (isPointOnRoad(x, z, 1.2) || isPointOnRuralRoad(x, z, 1.2)) return ROAD_SURFACE_Y;
  return terrainHeightAt(x, z);
}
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
  sign.traverse((obj) => { obj.castShadow = true; obj.receiveShadow = false; });
  scene.add(sign);
  return sign;
}
const crosswalkStripeHGeo = new THREE.BoxGeometry(0.42, 0.035, ZEBRA_CROSSING_WIDTH);
const crosswalkStripeVGeo = new THREE.BoxGeometry(ZEBRA_CROSSING_WIDTH, 0.035, 0.42);
const _crosswalkMatrix = new THREE.Matrix4();
function crosswalkMat(x, y, z) { return _crosswalkMatrix.identity().setPosition(x, y, z); }
function addIntersectionCrosswalks() {
  const roadWidth = ROAD_LAYOUT.halfWidth * 2;
  const shoulderWidth = (ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH) * 2;
  const intersectionSize = roadWidth + shoulderWidth;
  const crossingLength = roadWidth - 0.3;
  const stripeWidth = 0.42;
  const stripeGap = 0.55;
  const approachOffset = intersectionSize / 2 + ZEBRA_CROSSING_WIDTH / 2;
  const stopLineOffset = approachOffset + ZEBRA_CROSSING_WIDTH / 2 + 0.7;
  const laneShift = roadWidth / 4;
  const stopLen = roadWidth / 2 - 0.7;
  const signOffset = intersectionSize / 2 + 0.5;
  const stopAcrossGeo = new THREE.BoxGeometry(stopLen, 0.03, 0.35);
  const stopAlongGeo = new THREE.BoxGeometry(0.35, 0.03, stopLen);
  const patchBatcher = createBatcher(scene);
  const stripeBatcher = createBatcher(scene);
  const stopLineBatcher = createBatcher(scene);
  for (const region of CITY_ROAD_REGIONS) {
    for (let xIndex = -ROAD_LAYOUT.count; xIndex <= ROAD_LAYOUT.count; xIndex++) {
      for (let zIndex = -ROAD_LAYOUT.count; zIndex <= ROAD_LAYOUT.count; zIndex++) {
        const x = region.centerX + xIndex * ROAD_LAYOUT.spacing;
        const z = region.centerZ + zIndex * ROAD_LAYOUT.spacing;
        patchBatcher.add(worldUVBox(intersectionSize, 0.03, intersectionSize, x, z), roadMaterial, crosswalkMat(x, 0.1, z));
        const vHalf = cityRoadHalfLength(xIndex * ROAD_LAYOUT.spacing);
        const hHalf = cityRoadHalfLength(zIndex * ROAD_LAYOUT.spacing);
        const lx = x - region.centerX, lz = z - region.centerZ;
        const continuesN = (lz - approachOffset) >= -vHalf;
        const continuesS = (lz + approachOffset) <= vHalf;
        const continuesW = (lx - approachOffset) >= -hHalf;
        const continuesE = (lx + approachOffset) <= hHalf;
        // right-hand traffic: each stop bar covers only the lane that approaches the junction
        for (const direction of [
          { x: 0, z: -approachOffset, horizontal: true, sx: -laneShift, sz: -stopLineOffset, ok: continuesN },
          { x: 0, z: approachOffset, horizontal: true, sx: laneShift, sz: stopLineOffset, ok: continuesS },
          { x: -approachOffset, z: 0, horizontal: false, sx: -stopLineOffset, sz: laneShift, ok: continuesW },
          { x: approachOffset, z: 0, horizontal: false, sx: stopLineOffset, sz: -laneShift, ok: continuesE }
        ]) {
          if (!direction.ok) continue;
          const stripeGeo = direction.horizontal ? crosswalkStripeHGeo : crosswalkStripeVGeo;
          for (let offset = -crossingLength / 2; offset <= crossingLength / 2; offset += stripeWidth + stripeGap) {
            const sx = x + direction.x + (direction.horizontal ? offset : 0);
            const sz = z + direction.z + (direction.horizontal ? 0 : offset);
            stripeBatcher.add(stripeGeo, crosswalkMaterial, crosswalkMat(sx, 0.105, sz));
          }
          stopLineBatcher.add(direction.horizontal ? stopAcrossGeo : stopAlongGeo, stopLineMaterial,
            crosswalkMat(x + direction.sx, 0.108, z + direction.sz));
        }
        if (!furniture.isSignalized(xIndex, zIndex))
          for (const corner of [[1, 1], [-1, -1]]) {
            if (lx !== 0 && Math.sign(corner[0]) === Math.sign(lx) && Math.abs(lx) >= ROAD_LAYOUT.count * ROAD_LAYOUT.spacing) continue;
            if (lz !== 0 && Math.sign(corner[1]) === Math.sign(lz) && Math.abs(lz) >= ROAD_LAYOUT.count * ROAD_LAYOUT.spacing) continue;
            addStopSign(x + corner[0] * signOffset, z + corner[1] * signOffset, Math.atan2(-corner[0], -corner[1]));
          }
      }
    }
  }
  patchBatcher.flush();
  stripeBatcher.flush();
  stopLineBatcher.flush();
}
const staticWorld = createStaticColliders({ groundAt: (x, z) => terrainHeightAt(x, z) });   // fences, parked cars, fallen poles / lamps
const furniture = createStreetFurniture({
  scene, createBatcher, terrainHeightAt, lampGlowMaterial, staticWorld,
  roadLayout: ROAD_LAYOUT, cityRegions: CITY_ROAD_REGIONS,
  getTornadoes: () => tornadoes,
  getPlayerPosition: () => vehicle.position,
  getStorm: () => Math.max(rainAmount, rainStormAmount * 0.7),
  getNight: () => nightFactor
  // signalRule: (xi, zi) => xi === 0 || zi === 0   // default: the two main avenues of each city
});
furniture.buildSignals();
addIntersectionCrosswalks();
const OFFROAD_ZONES = [];
const EXPRESSWAY_SEGMENTS = [];
function addDirtTrack(points, width = 9) {
  return farmKit.addDirtTrack(points, width);
}
function isPointOnDirtTrack(x, z, margin = 0) {
  for (const zone of OFFROAD_ZONES) {
    const { a, b, halfWidth } = zone;
    const abx = b.x - a.x, abz = b.y - a.y;
    const t = THREE.MathUtils.clamp(((x - a.x) * abx + (z - a.y) * abz) / (abx * abx + abz * abz || 1), 0, 1);
    if (Math.hypot(x - (a.x + abx * t), z - (a.y + abz * t)) <= halfWidth + margin) return true;
  }
  return false;
}
const OFFROAD_LEGS = [];
const LAB_POSITION = new THREE.Vector3(-1740, 0, 2850);
// Lab group is scaled 1.2 and rotated +90deg about Y, so lab-local +z points along world +x.
const LAB_SCALE = 1.2;
const LAB_LOT_CENTER = new THREE.Vector2(
  LAB_POSITION.x + PLAYER_PARKING_LOT.localZ * LAB_SCALE, LAB_POSITION.z);
const LAB_LOT_MOUTH_X = LAB_POSITION.x +
  (PLAYER_PARKING_LOT.localZ + PLAYER_PARKING_LOT.halfDepth + PLAYER_PARKING_LOT.apronLength) * LAB_SCALE;
function isInPlayerParkingLot(x, z, margin = 0) {
  const dz = Math.abs(z - LAB_LOT_CENTER.y);
  if (Math.abs(x - LAB_LOT_CENTER.x) <= PLAYER_PARKING_LOT.halfDepth * LAB_SCALE + margin &&
      dz <= PLAYER_PARKING_LOT.halfWidth * LAB_SCALE + margin) return true;
  if (x >= LAB_POSITION.x + PLAYER_PARKING_LOT.labAsphaltEndZ * LAB_SCALE - margin &&
      x <= LAB_LOT_MOUTH_X + margin &&
      dz <= (PLAYER_PARKING_LOT.driveWidth * 0.5 + 4) * LAB_SCALE + margin) return true;
  return false;
}
const VILLAGE_CENTER = new THREE.Vector3(1740, 0, 2850);
const VILLAGE_CENTERS = [
  VILLAGE_CENTER,
  new THREE.Vector3(-1740, 0, 500),
  new THREE.Vector3(1990, 0, 450)
];
const INDUSTRIAL_CENTER = new THREE.Vector3(1360, 0, 900);
const VILLAGE_CONNECTOR_ROUTES = [];
function isNearVillage(position, radius) {
  return VILLAGE_CENTERS.some(center => position.distanceTo(center) < radius);
}
function buildOffroadNetwork(){
  const V2=(x,z)=>new THREE.Vector2(x,z);
  const cityEdge=ROAD_LAYOUT.length/2, lip=RING_ROAD_WIDTH/2+0.5;
  // Paved city -> ring connectors (matches screenshot: asphalt + shoulder, not dirt).
  // Perfect joints: same asphalt width as city streets, deep overlap into
  // city (+15m) and end exactly at ring centreline so the T has no gap or stub.
  // Small lift (+0.025) puts connector 1.5cm above city top (0.08) and 2.5cm
  // above ring (0.07) -> no z-fighting, step invisible from driving cam.
  // Posts/rails off here - they would spawn inside the junction.
  {
    const connW = ROAD_LAYOUT.halfWidth * 2, connLift = 0.06;
    const connOpts = { kind: 'rural', shoulder: 1.6, posts: false, rails: false, lamps: false };
    const cIn = cityEdge - 15, cOut = RING_ROAD_RADIUS; // ring centreline
    for (const region of CITY_ROAD_REGIONS) for (const o of [-150, 0, 150]) {
      const { centerX: cx, centerZ: cz } = region;
      addStraightRoad(V2(cx + cIn, cz + o), V2(cx + cOut, cz + o), connW, connLift, connOpts);
      addStraightRoad(V2(cx - cIn, cz + o), V2(cx - cOut, cz + o), connW, connLift, connOpts);
      addStraightRoad(V2(cx + o, cz + cIn), V2(cx + o, cz + cOut), connW, connLift, connOpts);
      addStraightRoad(V2(cx + o, cz - cIn), V2(cx + o, cz - cOut), connW, connLift, connOpts);
    }
  }
  const segmentCrossesWater=(a,b)=>{
    const steps=Math.max(1,Math.ceil(a.distanceTo(b)/10));
    for(let i=0;i<=steps;i++){const t=i/steps;if(isRiverOrLakeAt(THREE.MathUtils.lerp(a.x,b.x,t),THREE.MathUtils.lerp(a.y,b.y,t)))return true;}
    return false;
  };
  const registerLeg=(a,b)=>{
    if(segmentCrossesWater(a,b))console.warn('Road crosses water:',a,b);
    registerRoadSegment(a,b,8);
    OFFROAD_LEGS.push({a,b,width:8});
  };
  const leg=(a,b)=>{registerLeg(a,b);roadKit.addPath([a,b],{width:8,kind:'rural',lift:0.02});};
  const km=(a,b)=>(a.distanceTo(b)/1000).toFixed(1)+' km';
  const signAt=(a,b,dist,title,sub)=>{
    const ex=b.x-a.x,ez=b.y-a.y,L=Math.hypot(ex,ez),ux=ex/L,uz=ez/L,off=11;
    roadKit.addSign(a.x+ux*dist-uz*off,a.y+uz*dist+ux*off,Math.atan2(-ux,-uz),title,sub);
  };
  const addRoute=(points,label,lift=0.02,opts={})=>{
    VILLAGE_CONNECTOR_ROUTES.push(points);
    for(let i=0;i<points.length-1;i++)registerLeg(points[i],points[i+1]);
    roadKit.addPath(points,{width:8,kind:'rural',radius:60,lift,...opts});
    if(label)signAt(points[0],points[1],90,label,km(points[0],points[points.length-1]));
  };

  for(const side of BYPASS_SIDES) for(const u of BYPASS.rampUs){
  const foot=bWorld(side,u,-BYPASS.rampDepth);
  if(foot.z<REGIONS.northCity.centerZ-cityEdge)continue;
  const region=CITY_ROAD_REGIONS.reduce((a,b)=>Math.abs(b.centerZ-foot.z)<Math.abs(a.centerZ-foot.z)?b:a);
  const sx=Math.sign(foot.x);
  // start 15 m inside the end of the matching city street, so it overlaps the street
  const startX=region.centerX+sx*(cityRoadHalfLength(foot.z-region.centerZ)-15);
  addStraightRoad(V2(startX,foot.z),V2(foot.x+sx*4,foot.z),ROAD_LAYOUT.halfWidth*2,0.04,{kind:'rural',shoulder:1.6,posts:false,rails:false,lamps:false});
}
  const hwA=V2(0,RING_ROAD_RADIUS+lip), hwB=V2(0,REGIONS.northCity.centerZ-cityEdge);
  // Expressway overlaps ring + city edge: +0.08 lift kills z-fight vs ring (0.07).
  // 8cm step is invisible from car cam but depth buffer sees clear separation.
  addStraightRoad(hwA,hwB,20,0.08,{lamps:true,posts:false});
  EXPRESSWAY_SEGMENTS.push({a:hwA,b:hwB,halfWidth:10});
  signAt(hwA,hwB,140,'NORTH CITY',km(hwA,hwB));
  signAt(hwB,hwA,140,'MAIN CITY',km(hwA,hwB));

  // One continuous Main City to North City route with the lab branch as a separate spur.
  const northCityStart=V2(REGIONS.northCity.centerX,REGIONS.northCity.centerZ+RING_ROAD_RADIUS);
  addRoute([V2(-RING_ROAD_RADIUS,0),V2(-850,0),V2(-850,-1030),V2(-2020,-1030),V2(-2020,3000),V2(0,3000),northCityStart],'STORM LAB');
  signAt(northCityStart,V2(0,3000),90,'STORM LAB - NORTH CITY',km(northCityStart,V2(-2020,3000)));

  // T-junction spur enters the parking lot's flared road-side mouth.
  addRoute([V2(-1450,3000),V2(-1450,LAB_POSITION.z),V2(LAB_LOT_MOUTH_X,LAB_POSITION.z)],null,0.06,{radius:40,posts:false,rails:false});
  addRoute([V2(cityEdge,350),V2(1100,350),V2(1100,2450)],'EAST VILLAGE');
  const northVillageBridgeRoute=[V2(1100,2450),NORTH_RIVER_BRIDGE.start,NORTH_RIVER_BRIDGE.end,V2(1400,2850)];
  VILLAGE_CONNECTOR_ROUTES.push(northVillageBridgeRoute);
  leg(northVillageBridgeRoute[0],northVillageBridgeRoute[1]);
  createNorthRiverBridge();
  leg(northVillageBridgeRoute[2],northVillageBridgeRoute[3]);
  addRoute([V2(1400,2850),V2(VILLAGE_CENTER.x,VILLAGE_CENTER.z)]);
  // Fork off the lab road instead of re-laying its shared section along z=0.
  addRoute([V2(-800,0),V2(-1250,0),V2(-1250,500),V2(VILLAGE_CENTERS[1].x,VILLAGE_CENTERS[1].z)],'WEST VILLAGE',0.04);
  addRoute([V2(RING_ROAD_RADIUS,0),V2(1050,0),V2(1050,RIVER_BRIDGE.z)],'RIVER BRIDGE');
  leg(V2(1050,RIVER_BRIDGE.z),V2(RIVER_BRIDGE.startX,RIVER_BRIDGE.z));
  createRiverBridge();
  leg(V2(RIVER_BRIDGE.endX,RIVER_BRIDGE.z),V2(2150,RIVER_BRIDGE.z));
  addRoute([V2(2150,RIVER_BRIDGE.z),V2(2100,RIVER_BRIDGE.z),V2(2100,VILLAGE_CENTERS[2].z),V2(VILLAGE_CENTERS[2].x,VILLAGE_CENTERS[2].z)]);
  addRoute([V2(2100,RIVER_BRIDGE.z),V2(2100,2850),V2(VILLAGE_CENTER.x,VILLAGE_CENTER.z)]);
  const indA=V2(1450,RIVER_BRIDGE.z), indB=V2(INDUSTRIAL_CENTER.x,INDUSTRIAL_CENTER.z);
  leg(indA,indB);
  signAt(indA,indB,80,'MERIDIAN WORKS',km(indA,indB));
  roadKit.finalize();
}
buildOffroadNetwork();

const FARM_PLOTS=[];
const WATER_TANKS=[];
const SIGNAL_TOWERS = [];
const FARMSTEADS=[];
 
function resolveWaterTankCollision(){
  for(const list of [WATER_TANKS,SIGNAL_TOWERS,FARMSTEADS])for(const t of list){
    if(t.destroyed||!t.group)continue;
    resolveVehicleCircle(vehicle,t.group.position.x,t.group.position.z,t.collisionRadius+0.12,bumpVehicle);
  }
}
function resolveRiverBarrierCollision() {
  const p = vehicle.position;
  for (const barrier of RIVER_BARRIER_SEGMENTS) {
    if (p.y > barrier.maxY + 0.8) continue;
    const dx = barrier.bx - barrier.ax, dz = barrier.bz - barrier.az;
    const t = THREE.MathUtils.clamp(((p.x - barrier.ax) * dx + (p.z - barrier.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const cx = barrier.ax + dx * t, cz = barrier.az + dz * t;
    resolveVehicleCircle(vehicle,cx,cz,0.15,bumpVehicle);
  }
}
function isPointOnRuralRoad(x,z,r=12){
  if(typeof BYPASS_CURVE_SEGMENTS!=='undefined')for(const s of BYPASS_CURVE_SEGMENTS){
    const dx=s.bx-s.ax,dz=s.bz-s.az,t=THREE.MathUtils.clamp(((x-s.ax)*dx+(z-s.az)*dz)/(dx*dx+dz*dz||1),0,1);
    if(Math.hypot(x-(s.ax+dx*t),z-(s.az+dz*t))<=r+s.halfWidth)return true;
  }
  for(const s of EXPRESSWAY_SEGMENTS){
    const dx=s.b.x-s.a.x,dz=s.b.y-s.a.y,t=THREE.MathUtils.clamp(((x-s.a.x)*dx+(z-s.a.y)*dz)/(dx*dx+dz*dz||1),0,1);
    if(Math.hypot(x-(s.a.x+dx*t),z-(s.a.y+dz*t))<=r+s.halfWidth)return true;
  }
  if(typeof BYPASS_CITY_CONNECTORS!=='undefined')for(const pts of BYPASS_CITY_CONNECTORS)for(let i=0;i<pts.length-1;i++){
    const a=pts[i],b=pts[i+1],dx=b.x-a.x,dz=b.y-a.y,t=THREE.MathUtils.clamp(((x-a.x)*dx+(z-a.y)*dz)/(dx*dx+dz*dz||1),0,1);
    if(Math.hypot(x-(a.x+dx*t),z-(a.y+dz*t))<=r+4)return true;
  }
  for(const route of VILLAGE_CONNECTOR_ROUTES)for(let i=0;i<route.length-1;i++){
    const a=route[i],b=route[i+1],dx=b.x-a.x,dz=b.y-a.y,t=THREE.MathUtils.clamp(((x-a.x)*dx+(z-a.y)*dz)/(dx*dx+dz*dz||1),0,1);
    if(Math.hypot(x-(a.x+dx*t),z-(a.y+dz*t))<=r+4)return true;
  }
  return false;
}
function nearBypass(x, z, m) {
  const hw = BYPASS.width * 0.5;
  for (const side of BYPASS_SIDES) {
    const { u, v } = bLocal(side, x, z);
    if (u >= BYPASS.uMin - m && u <= BYPASS.uMax + m && Math.abs(v) <= hw + m) return true;
    for (const ru of BYPASS_RAMP_US[side]) if (Math.abs(u - ru) <= hw + m && v >= -BYPASS.rampDepth - m && v <= m) return true;
  }
  return isNearBypassCurve(x, z, m);
}
const towerSteelMat = new THREE.MeshStandardMaterial({ color: 0xc9cdd0, metalness: 0.55, roughness: 0.5 });
const towerPanelMat = new THREE.MeshStandardMaterial({ color: 0xe8eaeb, roughness: 0.6 });
const towerShedMat = new THREE.MeshStandardMaterial({ color: 0x8d918f, roughness: 0.85 });
const towerBeaconMat = new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff0000, emissiveIntensity: 2.5 });
const towerBeacons = [];
function createTowerBeacon(geometry) {
  const beacon = new THREE.Mesh(geometry, towerBeaconMat.clone());
  beacon.userData.twinklePhase = Math.random() * Math.PI * 2;
  towerBeacons.push(beacon);
  return beacon;
}
function addSignalTower(position) {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = Math.random() * Math.PI * 2;
  const H = THREE.MathUtils.randFloat(28, 36), baseR = 2.3, topR = 0.55, levels = 7;
  const up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const steel = createBatcher(group);
  const strut = (a, b, r) => {
    const dir = new THREE.Vector3().subVectors(b, a), len = dir.length();
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    steel.add(new THREE.CylinderGeometry(r, r, len, 5), towerSteelMat, new THREE.Matrix4().compose(mid, new THREE.Quaternion().setFromUnitVectors(up, dir.normalize()), one));
  };
  const cs = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const at = (c, y) => { const r = THREE.MathUtils.lerp(baseR, topR, y / H); return new THREE.Vector3(cs[c][0] * r, y, cs[c][1] * r); };
  for (let k = 0; k < levels; k++) {
    const y0 = H * k / levels, y1 = H * (k + 1) / levels;
    for (let c = 0; c < 4; c++) {
      const n = (c + 1) % 4;
      strut(at(c, y0), at(c, y1), 0.14);
      strut(at(c, y1), at(n, y1), 0.06);
      strut(at(c, y0), at(n, y1), 0.05);
    }
  }
  steel.add(new THREE.BoxGeometry(2.6, 0.25, 2.6), towerSteelMat, new THREE.Matrix4().makeTranslation(0, H, 0));
  steel.add(new THREE.CylinderGeometry(0.06, 0.08, 5, 6), towerSteelMat, new THREE.Matrix4().makeTranslation(0, H + 2.5, 0));
  steel.flush();
  const extras = createBatcher(group);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    extras.add(new THREE.BoxGeometry(0.15, 2.2, 0.5), towerPanelMat, new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * 1.5, H + 1.2, Math.sin(a) * 1.5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2 - a, 0)), one));
  }
  extras.add(new THREE.BoxGeometry(3.2, 2.2, 2.6), towerShedMat, new THREE.Matrix4().makeTranslation(3.4, 1.1, 0));
  extras.flush();
  const beacon = createTowerBeacon(new THREE.SphereGeometry(0.28, 8, 6));
  beacon.position.set(0, H + 5.2, 0);
  group.add(beacon);
  group.traverse(o => { o.castShadow = true; o.receiveShadow = false; });
  scene.add(group);
  const rec = { object: group, group, type: 'tower', destroyed: false, collisionRadius: 3.2 };
  structures.push(rec);
  SIGNAL_TOWERS.push(rec);
}
function roadsideSpotClear(p, r, away) {
  if (p.x < WORLD_BOUNDS.minX + 70 || p.x > WORLD_BOUNDS.maxX - 70 || p.z < WORLD_BOUNDS.minZ + 70 || p.z > WORLD_BOUNDS.maxZ - 70) return false;
  if (CITY_ROAD_REGIONS.some(region => Math.max(Math.abs(p.x - region.centerX), Math.abs(p.z - region.centerZ)) < ROAD_LAYOUT.length / 2 + 30)) return false;
  if (p.distanceTo(LAB_POSITION) < 75 || isNearVillage(p, 150) || p.distanceTo(INDUSTRIAL_CENTER) < 180) return false;
  if (nearBypass(p.x, p.z, r + 14)) return false;
  // test centre + back + sides (not the side facing the road, that's where the driveway is)
  for (const [ox, oz] of [[0, 0], [away.x * r, away.y * r], [-away.y * r, away.x * r], [away.y * r, -away.x * r]])
    if (isPointOnRoad(p.x + ox, p.z + oz, 2) || isPointOnRuralRoad(p.x + ox, p.z + oz, 2)) return false;
  if (structures.some(s => (s.type === 'building' || s.type === 'tower') && !s.destroyed &&
      s.object.position.distanceTo(p) < r + (s.type === 'tower' ? 6 : Math.max(s.object.userData.collisionHalfWidth || 8, s.object.userData.collisionHalfDepth || 8)) + 6)) return false;
  if (FARMSTEADS.some(f => Math.hypot(f.x-p.x,f.z-p.z)<r+f.radius+8)) return false;
  return !FARM_PLOTS.some(f => Math.hypot(f.center.x - p.x, f.center.y - p.z) < Math.hypot(f.width, f.depth) / 2 + r + 4);
}

const houseKit = createHouseKit({
  scene, structures, lampGlowMaterial, litWindowMaterial,
  litWindowChance: LIT_WINDOW_CHANCE
});
const { addBuilding, buildingMaterials } = houseKit;

const serviceLayout = computeServiceLayout({
  roadLayout: ROAD_LAYOUT,
  cityRegions: CITY_ROAD_REGIONS,
  sidewalkWidth: ROAD_SIDEWALK_WIDTH,
  curbWidth: ROAD_CURB_WIDTH,
  houseCap: { mainCity: HOUSE_CAP, northCity: NORTH_CITY_HOUSE_CAP }
});   // default seed is fixed, so every multiplayer client gets the identical layout

const houseManager = createHouseManager({addBuilding, structures, slots: serviceLayout.houses});
const SERVICE_COLLIDERS = [];
const gasStations = [], repairShops = [];

for (const g of serviceLayout.gasStations) {
  const b = buildGasStationMesh({ applySurfaceDetails: applySurfaceDetailMaps });
  b.group.position.set(g.x, 0, g.z);
  b.group.rotation.y = g.rotationY;
  scene.add(b.group);
  SERVICE_COLLIDERS.push(...worldColliders(b.colliders, g.x, g.z, g.rotationY));
  gasStations.push({ ...g, ...b });   // x, z, name, cityId, group, interactionRadius
}

for (const r of serviceLayout.repairShops) {
  const b = buildRepairShopMesh();
  b.group.position.set(r.x, 0, r.z);
  b.group.rotation.y = r.rotationY;
  scene.add(b.group);
  SERVICE_COLLIDERS.push(...worldColliders(b.colliders, r.x, r.z, r.rotationY));
  const c = Math.cos(r.rotationY), s = Math.sin(r.rotationY), L = REPAIR_INTERACTION_LOCAL;
  repairShops.push({            // world-space interaction point (same rotation maths as worldColliders)
    ...r, ...b,
    interactX: r.x + L.x * c + L.z * s,
    interactZ: r.z - L.x * s + L.z * c
  });
}

function scatterRoadside(a, b, roadWidth, rnd, spacing, towerChance, houseChance) {
  const dx = b.x - a.x, dz = b.y - a.y, len = Math.hypot(dx, dz);
  if (len < 40) return;
  const ux = dx / len, uz = dz / len, nx = -uz, nz = ux;
  for (let d = spacing * 0.5; d < len - 20; d += spacing * (0.8 + rnd() * 0.7)) {
    const roll = rnd(), side = rnd() < 0.5 ? -1 : 1;
    const px = a.x + ux * d, pz = a.y + uz * d;
    const away = new THREE.Vector2(nx * side, nz * side);
    if (roll < towerChance) {
      const off = roadWidth / 2 + 6 + rnd() * 4;
      const pos = new THREE.Vector3(px + away.x * off, 0, pz + away.y * off);
      if (roadsideSpotClear(pos, 4, away)) addSignalTower(pos);
    } else if (roll < towerChance + houseChance) {
      const w = 9 + rnd() * 4, dp = 8 + rnd() * 3, h = 5.4 + rnd() * 1.2, drive = 4 + rnd() * 3;
      const off = roadWidth / 2 + drive + dp / 2 - 0.3;               // driveway touches the road
      const pos = new THREE.Vector3(px + away.x * off, 0, pz + away.y * off);
      if (roadsideSpotClear(pos, Math.max(w, dp) / 2 + 2, away))
        addBuilding(pos, w, dp, h, Math.floor(rnd() * buildingMaterials.length), Math.atan2(-away.x, -away.y), drive);
    }
  }
}
function addRoadsideStructures() {
  const rnd = createSeededRandom(WORLD_SEED + 303);
  for (const l of OFFROAD_LEGS) scatterRoadside(l.a, l.b, l.width, rnd, 110, 0.18, 0.45);
  for (const s of RING_SPURS) scatterRoadside(s.a, s.b, s.width, rnd, 70, 0.2, 0.4);
}
function buildRusticHouse(position, rotation) {
  addBuilding(position, THREE.MathUtils.randFloat(9, 15), THREE.MathUtils.randFloat(8, 13), THREE.MathUtils.randFloat(5, 7), THREE.MathUtils.randInt(0, buildingMaterials.length - 1), rotation, THREE.MathUtils.randFloat(3, 7));
}
function addVillage(center, houseCount = 12) {
  const spots = [], placed = [];
  for (let i = 0; i < houseCount; i++) {
    let position = null, rotation = 0;
    for (let attempt = 0; attempt < 40; attempt++) {
      const angle = (i / houseCount) * Math.PI * 2 + THREE.MathUtils.randFloat(-0.35, 0.35);
      const radius = THREE.MathUtils.randFloat(40, 140);
      const candidate = new THREE.Vector3(center.x + Math.cos(angle) * radius, 0, center.z + Math.sin(angle) * radius);
      const tooClose = placed.some(p => candidate.distanceTo(p) < 22) || isPointOnRoad(candidate.x, candidate.z, 16);
      if (!tooClose) { position = candidate; rotation = Math.random() * Math.PI * 2; break; }
    }
    if (!position) continue;
    buildRusticHouse(position, rotation);
    placed.push(position);
    spots.push(new THREE.Vector2(position.x, position.z));
  }
  if (spots.length) addDirtTrack([new THREE.Vector2(center.x, center.z), ...spots, spots[0]], 6);
}
function computeCityEdgePoint(target) {
  const halfLength = ROAD_LAYOUT.length / 2;
  const scale = halfLength / Math.max(Math.abs(target.x), Math.abs(target.z), 0.001);
  return new THREE.Vector2(target.x * scale, target.z * scale);
}
const labCityEdge = computeCityEdgePoint(LAB_POSITION);
function registerRoadSegment(from, to, width) {
  RING_ROAD_SEGMENTS.push({ ax: from.x, az: from.y, bx: to.x, bz: to.y, halfWidth: width / 2 });
}
function addStraightRoad(from, to, width = 9, lift = 0, opts = {}) {
  registerRoadSegment(from, to, width);
  return roadKit.addPath([from, to], { width, lift, ...opts });
}
function bridgeHeightAt(x) {
  if (x < RIVER_BRIDGE.startX || x > RIVER_BRIDGE.endX) return BRIDGE_APPROACH_Y;
  if (x < RIVER_BRIDGE.riseStartX) {
    const t = (x - RIVER_BRIDGE.startX) / (RIVER_BRIDGE.riseStartX - RIVER_BRIDGE.startX);
    return THREE.MathUtils.lerp(BRIDGE_APPROACH_Y, RIVER_BRIDGE.deckY, t);
  }
  if (x <= RIVER_BRIDGE.deckEndX) return RIVER_BRIDGE.deckY;
  const t = (x - RIVER_BRIDGE.deckEndX) / (RIVER_BRIDGE.endX - RIVER_BRIDGE.deckEndX);
  return THREE.MathUtils.lerp(RIVER_BRIDGE.deckY, BRIDGE_APPROACH_Y, t);
}
function createRiverBridge() {
  const length = RIVER_BRIDGE.endX - RIVER_BRIDGE.startX;
  const centerX = (RIVER_BRIDGE.startX + RIVER_BRIDGE.endX) / 2;
  const geometry = new THREE.PlaneGeometry(length, RIVER_BRIDGE.width, 52, 1);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) positions.setZ(i, bridgeHeightAt(centerX + positions.getX(i)));
  geometry.computeVertexNormals();
  roadKit.remapPlaneUV(geometry,length,RIVER_BRIDGE.width);
  const deck = new THREE.Mesh(geometry, roadKit.roadMaterial(RIVER_BRIDGE.width,'highway'));
  deck.rotation.x = -Math.PI / 2;
  deck.position.set(centerX, 0, RIVER_BRIDGE.z);
  deck.receiveShadow = true;
  deck.castShadow = true;
  scene.add(deck);

  // underside slab so the deck is visible from below
  const slab = new THREE.Mesh(geometry.clone(), new THREE.MeshStandardMaterial({ color: 0x5b5e60, roughness: 0.9, side: THREE.BackSide }));
  slab.rotation.x = -Math.PI / 2;
  slab.position.set(centerX, -0.5, RIVER_BRIDGE.z);
  scene.add(slab);

  // piers stand in the water, under the deck, from the riverbed up
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x6c6c67, roughness: 0.86 });
  for (const px of [1660, 1740]) for (const dz of [-4, 4]) {
    const z = RIVER_BRIDGE.z + dz;
    const bed = terrainHeightAt(px, z);
    const h = bridgeHeightAt(px) - 0.5 - bed;
    const pier = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, h, 10), pierMat);
    pier.position.set(px, bed + h / 2, z);
    pier.castShadow = true;
    pier.receiveShadow = true;
    scene.add(pier);
  }

  const bridgeBars = [], bridgePosts = [];
  for (const side of [-1, 1]) {
    const railZ = RIVER_BRIDGE.z + side * (RIVER_BRIDGE.width / 2 - 0.35);
    for (let x = RIVER_BRIDGE.startX; x < RIVER_BRIDGE.endX; x += 8) {
      const endX = Math.min(x + 8, RIVER_BRIDGE.endX);
      for (const offset of [0.75, 1.5]) {
        bridgeBars.push(makeRailMatrix(
          { x, y: bridgeHeightAt(x) + offset, z: railZ },
          { x: endX, y: bridgeHeightAt(endX) + offset, z: railZ }
        ));
      }
      if (Math.round(x - RIVER_BRIDGE.startX) % 24 === 0) {
        bridgePosts.push(new THREE.Matrix4().compose(
          new THREE.Vector3(x, bridgeHeightAt(x) + 0.95, railZ),
          new THREE.Quaternion(),
          new THREE.Vector3(0.26, 1.9, 0.26)
        ));
      }
      RIVER_BARRIER_SEGMENTS.push({
        ax: x, az: railZ, bx: endX, bz: railZ,
        nx: 0, nz: -side, maxY: bridgeHeightAt((x + endX) / 2) + 2
      });
    }
  }
  addRailInstances(bridgeBars, bridgePosts);

  RING_ROAD_SEGMENTS.push({
    ax: RIVER_BRIDGE.startX, az: RIVER_BRIDGE.z,
    bx: RIVER_BRIDGE.endX, bz: RIVER_BRIDGE.z,
    halfWidth: RIVER_BRIDGE.width / 2
  });
  EXPRESSWAY_SEGMENTS.push({
    a: new THREE.Vector2(RIVER_BRIDGE.startX, RIVER_BRIDGE.z),
    b: new THREE.Vector2(RIVER_BRIDGE.endX, RIVER_BRIDGE.z),
    halfWidth: RIVER_BRIDGE.width / 2
  });
}
function createNorthRiverBridge() {
  
  const start = NORTH_RIVER_BRIDGE.start, end = NORTH_RIVER_BRIDGE.end;
  const dx = end.x - start.x, dz = end.y - start.y;
  const length = Math.hypot(dx, dz), angle = Math.atan2(dz, dx);
  const centerX = (start.x + end.x) / 2, centerZ = (start.y + end.y) / 2;
  const group = new THREE.Group();
  group.position.set(centerX, NORTH_RIVER_BRIDGE.deckY, centerZ);
  group.rotation.y = -angle;

  const deckGeo = new THREE.PlaneGeometry(length, NORTH_RIVER_BRIDGE.width, 24, 2);
  roadKit.remapPlaneUV(deckGeo, length, NORTH_RIVER_BRIDGE.width);
  const deck = new THREE.Mesh(deckGeo, roadKit.roadMaterial(NORTH_RIVER_BRIDGE.width, 'rural'));
  deck.rotation.x = -Math.PI / 2;
  deck.position.y = 0.03;
  deck.receiveShadow = true;
  deck.castShadow = true;
  group.add(deck);
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(length, 0.5, NORTH_RIVER_BRIDGE.width),
    new THREE.MeshStandardMaterial({ color: 0x5b5e60, roughness: 0.9 })
  );
  slab.position.y = -0.25;
  slab.castShadow = true;
  slab.receiveShadow = true;
  group.add(slab);
  scene.add(group);

  const pierMat = new THREE.MeshStandardMaterial({ color: 0x6c6c67, roughness: 0.86 });
  const nx = -dz / length, nz = dx / length;
  for (const t of [0.32, 0.68]) {
    const centerPierX = THREE.MathUtils.lerp(start.x, end.x, t);
    const centerPierZ = THREE.MathUtils.lerp(start.y, end.y, t);
    for (const side of [-1, 1]) {
      const x = centerPierX + nx * side * 3.4, z = centerPierZ + nz * side * 3.4;
      const bed = terrainHeightAt(x, z), height = NORTH_RIVER_BRIDGE.deckY - 0.25 - bed;
      if (height <= 0) continue;
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, height, 10), pierMat);
      pier.position.set(x, bed + height / 2, z);
      pier.castShadow = true;
      pier.receiveShadow = true;
      scene.add(pier);
    }
  }

  const bridgeBars = [], bridgePosts = [];
  for (const side of [-1, 1]) {
    const railOffset = side * (NORTH_RIVER_BRIDGE.width / 2 - 0.35);
    const railStart = { x: start.x + nx * railOffset, z: start.y + nz * railOffset };
    const railEnd = { x: end.x + nx * railOffset, z: end.y + nz * railOffset };
    for (let i = 0; i < length; i += 8) {
      const t0 = i / length, t1 = Math.min(i + 8, length) / length;
      const x0 = THREE.MathUtils.lerp(railStart.x, railEnd.x, t0);
      const z0 = THREE.MathUtils.lerp(railStart.z, railEnd.z, t0);
      const x1 = THREE.MathUtils.lerp(railStart.x, railEnd.x, t1);
      const z1 = THREE.MathUtils.lerp(railStart.z, railEnd.z, t1);
      for (const offset of [0.75, 1.5]) {
        bridgeBars.push(makeRailMatrix(
          { x: x0, y: NORTH_RIVER_BRIDGE.deckY + offset, z: z0 },
          { x: x1, y: NORTH_RIVER_BRIDGE.deckY + offset, z: z1 }
        ));
      }
      if (i % 24 === 0) bridgePosts.push(new THREE.Matrix4().compose(
        new THREE.Vector3(x0, NORTH_RIVER_BRIDGE.deckY + 0.95, z0),
        new THREE.Quaternion(),
        new THREE.Vector3(0.26, 1.9, 0.26)
      ));
      RIVER_BARRIER_SEGMENTS.push({
        ax: x0, az: z0, bx: x1, bz: z1,
        nx: -nx * side, nz: -nz * side, maxY: NORTH_RIVER_BRIDGE.deckY + 2
      });
    }
  }
  addRailInstances(bridgeBars, bridgePosts);
  RING_ROAD_SEGMENTS.push({
    ax: start.x, az: start.y, bx: end.x, bz: end.y,
    halfWidth: NORTH_RIVER_BRIDGE.width / 2
  });
}
let LAB_DISH_YAW = null;
function labTex(canvas, repeat = false) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISO;
  return t;
}
function createLabPanelTexture(base, seam) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) {
    g.globalAlpha = Math.random() * 0.05;
    g.fillStyle = Math.random() < 0.5 ? '#000' : '#fff';
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 10 + Math.random() * 60);
  }
  g.globalAlpha = 1; g.fillStyle = seam;
  g.fillRect(0, 0, 3, 256); g.fillRect(0, 0, 256, 2);
  return labTex(c, true);
}
function createLabChainLinkTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(205,210,213,0.95)'; g.lineWidth = 2.4;
  g.beginPath(); g.moveTo(0, 32); g.lineTo(32, 0); g.lineTo(64, 32); g.lineTo(32, 64); g.closePath(); g.stroke();
  return labTex(c, true);
}
function createLabSignTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#12304f'; g.fillRect(0, 0, 1024, 128);
  g.fillStyle = '#dfe8ef'; g.fillRect(0, 118, 1024, 10);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffffff'; g.font = 'bold 58px Arial, sans-serif';
  g.fillText('STORM RESEARCH LABORATORY', 512, 46);
  g.fillStyle = '#9fc3e6'; g.font = '28px Arial, sans-serif';
  g.fillText('SEVERE WEATHER OPERATIONS CENTER', 512, 94);
  return labTex(c);
}
function createLabSolarTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#14284a'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#5a78a4'; g.lineWidth = 2;
  for (let i = 0; i <= 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
  return labTex(c);
}
// Box whose UVs are scaled so a texture tile always covers `tile` metres
function labTiledBox(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return g;
}
const labWallMat = new THREE.MeshStandardMaterial({ map: createLabPanelTexture('#d3d6d8', '#8c9296'), roughness: 0.68, metalness: 0.2 });
const labBlueMat = new THREE.MeshStandardMaterial({ map: createLabPanelTexture('#245783', '#0f2a44'), roughness: 0.42, metalness: 0.35 });
const labConcreteTexture = createSurfaceTexture('#a09d93', ['#8a877e', '#b4b1a7', '#7d7a72'], 1, 1);
const labConcreteRoundTexture = createSurfaceTexture('#a09d93', ['#8a877e', '#b4b1a7', '#7d7a72'], 8, 10);
const labAsphaltTexture = createSurfaceTexture('#34383c', ['#22262a', '#4a4e51', '#585a57'], 1, 1);
const labConcreteMat = applySurfaceDetailMaps(new THREE.MeshStandardMaterial({ map: labConcreteTexture, roughness: 0.92 }), labConcreteTexture, 0.24);
const labConcreteRoundMat = applySurfaceDetailMaps(new THREE.MeshStandardMaterial({ map: labConcreteRoundTexture, roughness: 0.92 }), labConcreteRoundTexture, 0.24);
const labAsphaltMat = applySurfaceDetailMaps(new THREE.MeshStandardMaterial({ map: labAsphaltTexture, roughness: 0.95 }), labAsphaltTexture, 0.22);
const labRoofMat = new THREE.MeshStandardMaterial({ color: 0x3a3e41, roughness: 1 });
const labGlassMat = new THREE.MeshStandardMaterial({ color: 0x24465f, emissive: 0x081622, emissiveIntensity: 0.6, metalness: 0.85, roughness: 0.07 });
const labAlumMat = new THREE.MeshStandardMaterial({ color: 0xb9bfc4, metalness: 0.85, roughness: 0.3 });
const labTrimMat = new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.6, metalness: 0.4 });
const labDarkMat = new THREE.MeshStandardMaterial({ color: 0x14171a, roughness: 0.7, metalness: 0.3 });
const labDishMat = new THREE.MeshStandardMaterial({ color: 0xd8dadb, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide });
const labUtilityMat = new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.6, metalness: 0.35 });
const labPipeMat = new THREE.MeshStandardMaterial({ color: 0xe6e8e9, roughness: 0.35, metalness: 0.25 });
const labYellowMat = new THREE.MeshStandardMaterial({ color: 0xe0b62d, roughness: 0.5 });
const labStripeMat = new THREE.MeshStandardMaterial({ color: 0xe8e5d8, roughness: 0.8 });
const labSolarMat = new THREE.MeshStandardMaterial({ map: createLabSolarTexture(), roughness: 0.25, metalness: 0.6 });
const labFenceMeshMat = new THREE.MeshStandardMaterial({ map: createLabChainLinkTexture(), alphaTest: 0.25, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 });
const labFenceMetalMat = new THREE.MeshStandardMaterial({ color: 0xa5abb0, metalness: 0.8, roughness: 0.4 });
const labGenMat = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.55, metalness: 0.3 });
const labTransformerMat = new THREE.MeshStandardMaterial({ color: 0x3f5a48, roughness: 0.6, metalness: 0.3 });
const labWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f3f4, roughness: 0.35 });
const labTireMat = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 1 });
const labTrunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3524, roughness: 1 });
const labFoliageMat = new THREE.MeshStandardMaterial({ color: 0x2f5b2e, roughness: 0.95 });
const labFlagMat = new THREE.MeshStandardMaterial({ color: 0x244a8c, roughness: 0.8, side: THREE.DoubleSide });
const labCarPaints = [0xb22222, 0x1f3f7a, 0xd9d9d9, 0x222629, 0x6b7178, 0xc8c2a8].map(c => new THREE.MeshStandardMaterial({ color: c, metalness: 0.5, roughness: 0.3 }));

function addLaboratory(position) {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = Math.PI / 2; // compound front (local +z) faces world +x, where the access road arrives
  const labScale = LAB_SCALE;
  const rnd = createSeededRandom(9151);
  const T = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  const B = createBatcher(group);
  // lab-local (unscaled) footprint -> world collider. group is rotated about Y and scaled by labScale.
  const labSolid = (o) => {
    const cs = Math.cos(group.rotation.y), sn = Math.sin(group.rotation.y);
    staticWorld.add({
      x: position.x + (o.x * cs + o.z * sn) * labScale,
      z: position.z + (-o.x * sn + o.z * cs) * labScale,
      hw: o.hw !== undefined ? o.hw * labScale : undefined,
      hd: o.hd !== undefined ? o.hd * labScale : undefined,
      r: o.r !== undefined ? o.r * labScale : undefined,
      rot: group.rotation.y + (o.rot || 0),
      height: (o.height ?? 3) * labScale,
      tag: o.tag || 'lab'
    });
  };
  const box = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) => B.add(new THREE.BoxGeometry(w, h, d), mat, T(x, y, z, rx, ry, rz));
  const tbox = (w, h, d, mat, x, y, z, tile = 2) => B.add(labTiledBox(w, h, d, tile), mat, T(x, y, z));
  const cyl = (rt, rb, h, mat, x, y, z, rx = 0, ry = 0, rz = 0, seg = 10) => B.add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, T(x, y, z, rx, ry, rz));
  const sph = (r, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, 10, 8); g.scale(sx, sy, sz); B.add(g, mat, T(x, y, z)); };

  // ---------- main building ----------
  const BZ = -22, Y0 = 0.5, FZ = BZ + 12, lowH = 8, offH = 11.5, hbH = 13.5;
  const lowTop = Y0 + lowH, offTop = Y0 + offH, hbTop = Y0 + hbH, fz = FZ + 0.06;
  tbox(52.4, 0.5, 24.4, labConcreteMat, 0, 0.25, BZ, 3);
  tbox(54, 0.14, 4.6, labConcreteMat, 0, 0.07, FZ + 2.3, 3);   // front sidewalk
  box(54, 0.2, 0.3, labConcreteMat, 0, 0.1, FZ + 4.75);        // curb
  tbox(36, lowH, 24, labWallMat, -8, Y0 + lowH / 2, BZ, 1.5);  // lab wing
  tbox(16, offH, 24, labWallMat, 18, Y0 + offH / 2, BZ, 1.5);  // office block
  tbox(23.6, hbH, 15.6, labBlueMat, -12, Y0 + hbH / 2, BZ - 4, 1.5); // high bay
  box(36, 0.08, 24, labRoofMat, -8, lowTop + 0.04, BZ);
  box(16, 0.08, 24, labRoofMat, 18, offTop + 0.04, BZ);
  box(23.6, 0.08, 15.6, labRoofMat, -12, hbTop + 0.04, BZ - 4);
  const parapet = (cx, cz, len, alongX, top) => {
    tbox(alongX ? len : 0.35, 0.7, alongX ? 0.35 : len, labWallMat, cx, top + 0.35, cz, 1.5);
    box(alongX ? len + 0.1 : 0.5, 0.1, alongX ? 0.5 : len + 0.1, labAlumMat, cx, top + 0.75, cz);
  };
  parapet(-8, FZ - 0.175, 36, true, lowTop); parapet(-8, BZ - 12 + 0.175, 36, true, lowTop); parapet(-26 + 0.175, BZ, 24, false, lowTop);
  parapet(18, FZ - 0.175, 16, true, offTop); parapet(18, BZ - 12 + 0.175, 16, true, offTop); parapet(26 - 0.175, BZ, 24, false, offTop);

  // vehicle bays
  for (const bx of [-20, -10]) {
    box(6.9, 5.7, 0.2, labTrimMat, bx, Y0 + 2.85, fz);
    box(6.5, 5.3, 0.14, labDarkMat, bx, Y0 + 2.65, fz + 0.1);
    for (let r = 0; r < 9; r++) box(6.4, 0.05, 0.06, labTrimMat, bx, Y0 + 0.45 + r * 0.58, fz + 0.19);
    box(6.9, 0.35, 0.5, labTrimMat, bx, Y0 + 5.85, fz + 0.15);
    box(0.5, 0.18, 0.2, lampGlowMaterial, bx, Y0 + 6.3, fz + 0.15);
  }
  for (const x of [-24.5, -15, -5.5]) cyl(0.14, 0.14, 1.1, labYellowMat, x, 0.7, FZ + 1.6);
  box(1.5, 2.6, 0.16, labTrimMat, -3.2, Y0 + 1.3, fz);
  box(1.1, 2.3, 0.12, labDarkMat, -3.2, Y0 + 1.15, fz + 0.08);
  for (let i = 0; i < 4; i++) {
    const wx = -0.2 + i * 2.7;
    box(2.6, 1.9, 0.14, labAlumMat, wx, Y0 + 4.6, fz + 0.02);
    box(2.4, 1.7, 0.1, rnd() < 0.3 ? litWindowMaterial : labGlassMat, wx, Y0 + 4.6, fz + 0.09);
    box(0.06, 1.7, 0.12, labAlumMat, wx, Y0 + 4.6, fz + 0.12);
  }
  // office curtain wall + entrance
  for (let r = 0; r < 2; r++) for (let c = 0; c < 5; c++) {
    if (r === 0 && c === 2) continue;
    const px = 12 + c * 3, py = Y0 + (r === 0 ? 3.0 : 8.7);
    box(3.0, 3.9, 0.12, labAlumMat, px, py, fz + 0.02);
    box(2.8, 3.7, 0.1, rnd() < 0.25 ? litWindowMaterial : labGlassMat, px, py, fz + 0.09);
  }
  for (let c = 0; c <= 5; c++) box(0.14, offH - 0.4, 0.22, labAlumMat, 10.5 + c * 3, Y0 + offH / 2, fz + 0.1);
  for (const y of [0.7, 5.75, 11.0]) box(15.2, 0.16, 0.22, labAlumMat, 18, Y0 + y, fz + 0.1);
  box(3.0, 2.9, 0.14, labAlumMat, 18, Y0 + 1.45, fz + 0.05);
  for (const dx of [-0.72, 0.72]) box(1.3, 2.6, 0.08, labGlassMat, 18 + dx, Y0 + 1.35, fz + 0.12);
  box(0.08, 2.6, 0.12, labAlumMat, 18, Y0 + 1.35, fz + 0.14);
  box(7, 0.28, 3.6, labAlumMat, 18, Y0 + 3.9, FZ + 1.8);
  for (const x of [15, 21]) cyl(0.1, 0.1, 3.9, labAlumMat, x, Y0 + 2.05, FZ + 3.3);
  for (const x of [16.5, 18, 19.5]) box(0.5, 0.05, 0.5, lampGlowMaterial, x, Y0 + 3.74, FZ + 2.6);
  for (const x of [12.2, 23.8]) { box(1.6, 0.6, 1.6, labConcreteMat, x, 0.44, FZ + 1.6); sph(0.85, labFoliageMat, x, 1.1, FZ + 1.6, 1, 0.8, 1); }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(12.5, 1.5), new THREE.MeshStandardMaterial({ map: createLabSignTexture(), roughness: 0.6 }));
  sign.position.set(18, Y0 + 10.75, fz + 0.16);
  group.add(sign);
  // sides & rear
  box(0.16, 2.6, 1.5, labTrimMat, -26.06, Y0 + 1.3, BZ + 4);
  box(0.12, 2.3, 1.1, labDarkMat, -26.1, Y0 + 1.15, BZ + 4);
  for (const z of [BZ - 11.8, BZ + 11.8]) cyl(0.06, 0.06, lowH, labPipeMat, -26.15, Y0 + lowH / 2, z);
  for (let i = 0; i < 3; i++) {
    const lx = -20 + i * 9;
    box(3.4, 2.4, 0.12, labDarkMat, lx, Y0 + 3.5, BZ - 12.06);
    for (let s = 0; s < 10; s++) box(3.3, 0.05, 0.16, labTrimMat, lx, Y0 + 2.4 + s * 0.24, BZ - 12.1);
  }

  // ---------- rooftop ----------
  const rt = lowTop + 0.08;
  for (const x of [-20, -13, -6]) {
    box(3.4, 1.5, 2.2, labPipeMat, x, rt + 0.75, BZ + 8);
    cyl(0.75, 0.75, 0.06, labDarkMat, x - 0.7, rt + 1.53, BZ + 8, 0, 0, 0, 16);
    box(1.0, 0.9, 0.05, labDarkMat, x + 0.5, rt + 0.6, BZ + 9.12);
  }
  box(16, 0.5, 0.5, labAlumMat, -13, rt + 0.55, BZ + 6.4);
  for (const x of [4, 7]) { cyl(0.25, 0.25, 3.2, labUtilityMat, x, rt + 1.6, BZ + 9); cyl(0.05, 0.4, 0.4, labUtilityMat, x, rt + 3.4, BZ + 9); }
  for (const z of [BZ - 8, BZ - 3, BZ + 2]) for (const x of [2.2, 5.2, 8.2]) {
    box(2.8, 0.06, 1.9, labSolarMat, x, rt + 0.6, z, 0.4);
    box(0.06, 0.6, 0.06, labUtilityMat, x - 1.2, rt + 0.3, z + 0.7); box(0.06, 0.6, 0.06, labUtilityMat, x + 1.2, rt + 0.3, z + 0.7);
  }
  for (const x of [3, 7]) { box(2.2, 1.3, 2.2, labUtilityMat, x, rt + 0.65, BZ - 10.5); cyl(0.8, 0.8, 0.06, labDarkMat, x, rt + 1.33, BZ - 10.5, 0, 0, 0, 16); }
  const hr = hbTop + 0.08;
  cyl(0.05, 0.07, 7, labAlumMat, -6, hr + 3.5, BZ - 4);
  box(1.4, 0.04, 0.04, labAlumMat, -6, hr + 6.6, BZ - 4);
  for (const dx of [-0.7, 0.7]) sph(0.11, labAlumMat, -6 + dx, hr + 6.6, BZ - 4, 1, 0.6, 1);
  box(0.5, 0.25, 0.03, labAlumMat, -6, hr + 7.0, BZ - 4);
  for (const [x, z] of [[-23, BZ - 11], [-1.2, BZ - 11], [-23, BZ + 2.8], [-1.2, BZ + 2.8]]) cyl(0.03, 0.03, 1.6, labAlumMat, x, hr + 0.8, z, 0, 0, 0, 5);
  box(1.4, 0.6, 1.4, labUtilityMat, -16, hr + 0.4, BZ - 9);
  const smallDish = (x, y, z, ry) => {
    const pts = []; for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector2(1.2 * i / 8, 0.35 * (i / 8) ** 2));
    B.add(new THREE.LatheGeometry(pts, 20), labDishMat, T(x, y + 1.0, z, -1.0, ry, 0));
    cyl(0.06, 0.08, 1.0, labUtilityMat, x, y + 0.5, z);
  };
  smallDish(-18, hr, BZ - 7, 0.6); smallDish(14, offTop + 0.08, BZ + 3, -0.8);
  box(2.4, 1.2, 1.8, labPipeMat, 21, offTop + 0.68, BZ - 3); cyl(0.6, 0.6, 0.06, labDarkMat, 21, offTop + 1.31, BZ - 3, 0, 0, 0, 14);

  // ---------- parking lot ----------
  tbox(90, 0.06, 50, labAsphaltMat, 0, 0.03, 19.5, 8);
  const rows = [[-5.0, 0.4], [10.4, 15.8], [15.8, 21.2]];
  for (const s of [-1, 1]) for (const [z0, z1] of rows) {
    for (let i = 0; i <= 12; i++) box(0.1, 0.01, z1 - z0, labStripeMat, s * (8 + i * 2.8), 0.068, (z0 + z1) / 2);
    box(33.6, 0.01, 0.1, labStripeMat, s * (8 + 16.8), 0.068, z1 === 0.4 ? 0.4 : z1);
  }
  box(2.2, 0.01, 3.6, new THREE.MeshStandardMaterial({ color: 0x1f5fb0, roughness: 0.8 }), 9.4, 0.07, -2.6);
  // parked cars use the player sedan's chassis (js/parkedSedan.js) and are solid
  const addCar = (x, z, paint, big, yaw) => {
    const c = addParkedSedan(B, { x, y: 0.06, z, yaw, scale: big ? 0.98 : 0.9, paint });
    labSolid({ x: c.x, z: c.z, hw: c.hw, hd: c.hd, rot: c.rot, height: c.height, tag: 'lab-car' });
  };
  for (const s of [-1, 1]) for (const [ri, [z0, z1]] of rows.entries()) for (let i = 0; i < 12; i++) {
    if (rnd() < 0.55) continue;
    addCar(s * (8 + (i + 0.5) * 2.8), (z0 + z1) / 2, labCarPaints[Math.floor(rnd() * labCarPaints.length)], rnd() < 0.3, ri === 1 ? Math.PI : 0);
  }
  for (const [x, z] of [[-24, 0.4], [24, 0.4], [-24, 22.4], [24, 22.4], [-38, 10.4], [38, 10.4]]) {
    cyl(0.25, 0.3, 0.5, labConcreteMat, x, 0.25, z);
    cyl(0.1, 0.14, 9, lampPoleMaterial, x, 4.5, z);
    box(0.12, 0.12, 1.6, lampPoleMaterial, x, 9.0, z + 0.7);
    box(0.5, 0.12, 0.9, labDarkMat, x, 8.95, z + 1.4);
    box(0.42, 0.03, 0.8, lampGlowMaterial, x, 8.87, z + 1.4);
  }
  const tree = (x, z, s) => {
    cyl(0.18 * s, 0.26 * s, 3 * s, labTrunkMat, x, 1.5 * s, z, 0, 0, 0, 6);
    B.add(new THREE.IcosahedronGeometry(1.9 * s, 1), labFoliageMat, T(x, 4.0 * s, z));
    B.add(new THREE.IcosahedronGeometry(1.4 * s, 1), labFoliageMat, T(x + 0.5 * s, 5.2 * s, z - 0.3 * s));
  };
  for (const [x, z, s] of [[-46, 2, 1], [46, 2, 1.1], [-46, 26, 1.1], [46, 26, 1], [-46, 40, 0.9], [46, 40, 1], [-46, -40, 1.1]]) tree(x, z, s);
  cyl(0.06, 0.09, 10, labAlumMat, -28.5, 5, FZ + 2.5);
  sph(0.14, labYellowMat, -28.5, 10.1, FZ + 2.5);

  // ---------- perimeter fence, gate, guard booth ----------
  const fenceH = 2.4;
  const fenceRun = (x1, z1, x2, z2) => {
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz), ang = -Math.atan2(dz, dx), mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    const g = new THREE.PlaneGeometry(len, fenceH), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 0.6, uv.getY(i) * fenceH / 0.6);
    B.add(g, labFenceMeshMat, T(mx, fenceH / 2 + 0.05, mz, 0, ang, 0));
    labSolid({ x: mx, z: mz, hw: len / 2, hd: 0.12, rot: ang, height: fenceH + 0.3, tag: 'lab-fence' });
    const n = Math.max(1, Math.round(len / 3));
    for (let i = 0; i <= n; i++) cyl(0.045, 0.045, fenceH + 0.3, labFenceMetalMat, x1 + dx * i / n, (fenceH + 0.3) / 2, z1 + dz * i / n, 0, 0, 0, 6);
    cyl(0.03, 0.03, len, labFenceMetalMat, mx, fenceH + 0.02, mz, 0, ang, Math.PI / 2, 5);
    for (const y of [fenceH + 0.22, fenceH + 0.34]) cyl(0.008, 0.008, len, labFenceMetalMat, mx, y, mz, 0, ang, Math.PI / 2, 3);
  };
  fenceRun(-50, -46, 50, -46); fenceRun(-50, -46, -50, 46); fenceRun(50, -46, 50, 46);
  fenceRun(-50, 46, -6.5, 46); fenceRun(6.5, 46, 50, 46);
  for (const x of [-6.5, 6.5]) box(0.3, 3.2, 0.3, labFenceMetalMat, x, 1.6, 46);
  box(6.5, 0.08, 0.08, labFenceMetalMat, 10.05, 2.3, 46.5); box(6.5, 0.08, 0.08, labFenceMetalMat, 10.05, 0.2, 46.5);
  for (let i = 0; i <= 5; i++) box(0.06, 2.1, 0.06, labFenceMetalMat, 6.8 + i * 1.3, 1.25, 46.5);
  { const g = new THREE.PlaneGeometry(6.5, 2.1), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6.5 / 0.6, uv.getY(i) * 2.1 / 0.6); B.add(g, labFenceMeshMat, T(10.05, 1.25, 46.5)); }
  box(20, 0.05, 0.1, labFenceMetalMat, 6, 0.03, 46.5);
  box(4.4, 0.15, 3.8, labConcreteMat, 10.5, 0.075, 38.5);
  tbox(3.2, 2.7, 2.6, labWallMat, 10.5, 1.5, 38.5, 1.5);
  box(0.05, 1.1, 2.0, labGlassMat, 8.88, 1.9, 38.5); box(2.4, 1.1, 0.05, labGlassMat, 10.5, 1.9, 39.82);
  box(4.0, 0.15, 3.4, labAlumMat, 10.5, 2.95, 38.5);
  box(0.4, 1.1, 0.4, labYellowMat, 4.6, 0.7, 38.5);
  cyl(0.045, 0.045, 4.4, labStripeMat, 4.6 - Math.sin(0.45) * 2.2, 1.25 + Math.cos(0.45) * 2.2, 38.5, 0, 0, 0.45, 6);

  // ---------- utility yard ----------
  tbox(16, 0.2, 16, labConcreteMat, 38, 0.1, -36, 3);
  box(2.4, 1.9, 1.8, labTransformerMat, 33, 1.15, -38);
  for (const dx of [-0.7, 0, 0.7]) cyl(0.1, 0.14, 0.5, labWallMat, 33 + dx, 2.35, -38);
  for (let i = 0; i < 6; i++) box(0.06, 1.4, 0.35, labTransformerMat, 34.3, 1.15, -38.7 + i * 0.28);
  box(5, 0.4, 2.1, labDarkMat, 40, 0.4, -33); box(5, 2.2, 2.1, labGenMat, 40, 1.7, -33);
  cyl(0.12, 0.12, 2.8, labUtilityMat, 38.5, 4.2, -33); cyl(0.3, 0.3, 1.2, labUtilityMat, 38.5, 3.2, -33);
  cyl(1.2, 1.2, 6, labPipeMat, 40, 1.7, -41, 0, 0, Math.PI / 2, 16);
  for (const dx of [-2, 2]) box(0.3, 0.9, 2.2, labConcreteMat, 40 + dx, 0.65, -41);
  for (const z of [-31, -28.6]) { box(2.2, 1.4, 2.0, labUtilityMat, 34, 0.9, z); cyl(0.8, 0.8, 0.06, labDarkMat, 34, 1.63, z, 0, 0, 0, 16); }

  // ---------- radar tower + rotating dish ----------
  const TX = 37, TZ = -14, TH = 22;
  cyl(1.4, 2.6, TH, labConcreteRoundMat, TX, TH / 2, TZ, 0, 0, 0, 24);
  for (const y of [6, 12, 18]) cyl(2.6 - 1.2 * y / TH + 0.1, 2.6 - 1.2 * y / TH + 0.1, 0.25, labConcreteMat, TX, y, TZ, 0, 0, 0, 24);
  for (const dz of [-0.25, 0.25]) cyl(0.03, 0.03, 22, labAlumMat, TX + 2.08, 11, TZ + dz, 0, 0, 0.0545, 5);
  for (let y = 0.6; y < TH - 0.5; y += 0.6) box(0.04, 0.04, 0.5, labAlumMat, TX + 2.68 - 1.2 * y / TH, y, TZ);
  box(1.2, 2.4, 0.12, labDarkMat, TX - 2.5, 1.2, TZ + 0.6, 0, 0.4, 0);
  cyl(2.4, 2.4, 0.3, labTrimMat, TX, TH + 0.15, TZ, 0, 0, 0, 24);
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; cyl(0.03, 0.03, 1.1, labTrimMat, TX + Math.cos(a) * 2.3, TH + 0.85, TZ + Math.sin(a) * 2.3, 0, 0, 0, 5); }
  B.add(new THREE.TorusGeometry(2.3, 0.03, 4, 32), labTrimMat, T(TX, TH + 1.4, TZ, Math.PI / 2, 0, 0));
  cyl(0.04, 0.04, 3, labAlumMat, TX - 1.9, TH + 1.7, TZ, 0, 0, 0, 5);
  const beaconA = createTowerBeacon(new THREE.SphereGeometry(0.25, 8, 6)); beaconA.position.set(TX - 1.9, TH + 3.3, TZ); group.add(beaconA);

  const dishYaw = new THREE.Group(); dishYaw.position.set(TX, TH + 0.3, TZ); group.add(dishYaw);
  const YB = createBatcher(dishYaw);
  YB.add(new THREE.CylinderGeometry(0.6, 0.8, 2.2, 14), labTrimMat, T(0, 1.1, 0));
  for (const dx of [-1.4, 1.4]) YB.add(new THREE.BoxGeometry(0.3, 2.8, 0.6), labTrimMat, T(dx, 3.0, 0));
  YB.add(new THREE.CylinderGeometry(0.12, 0.12, 3.2, 8), labAlumMat, T(0, 3.8, 0, 0, 0, Math.PI / 2));
  YB.flush();
  const dishTilt = new THREE.Group(); dishTilt.position.set(0, 3.8, 0); dishTilt.rotation.x = -0.75; dishYaw.add(dishTilt);
  const DB = createBatcher(dishTilt), DR = 8, DD = 2.4, pts = [];
  for (let i = 0; i <= 16; i++) pts.push(new THREE.Vector2(DR * i / 16, DD * (i / 16) ** 2));
  DB.add(new THREE.LatheGeometry(pts, 48), labDishMat, T(0, 0, 0));
  DB.add(new THREE.TorusGeometry(DR, 0.16, 8, 48), labTrimMat, T(0, DD, 0, Math.PI / 2, 0, 0));
  for (const f of [0.33, 0.66]) DB.add(new THREE.TorusGeometry(DR * f, 0.05, 5, 40), labTrimMat, T(0, DD * f * f + 0.03, 0, Math.PI / 2, 0, 0));
  const focus = DR * DR / (4 * DD);
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI * 2 + Math.PI / 4;
    const s0 = new THREE.Vector3(Math.cos(a) * DR, DD, Math.sin(a) * DR), dir = new THREE.Vector3(0, focus, 0).sub(s0), len = dir.length();
    DB.add(new THREE.CylinderGeometry(0.08, 0.08, len, 6), labTrimMat, new THREE.Matrix4().compose(s0.clone().addScaledVector(dir, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()), new THREE.Vector3(1, 1, 1)));
  }
  DB.add(new THREE.ConeGeometry(0.5, 1.4, 10), labDarkMat, T(0, focus, 0, Math.PI, 0, 0));
  DB.add(new THREE.CylinderGeometry(0.4, 0.4, 0.5, 12), labDarkMat, T(0, 0.1, 0));
  DB.flush();
  LAB_DISH_YAW = dishYaw;

  // ---------- radome tower ----------
  const RX = -38, RZ = -26;
  cyl(2.3, 2.7, 9, labConcreteRoundMat, RX, 4.5, RZ, 0, 0, 0, 24);
  cyl(3.2, 3.2, 0.4, labTrimMat, RX, 9.2, RZ, 0, 0, 0, 24);
  for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; cyl(0.03, 0.03, 1.1, labTrimMat, RX + Math.cos(a) * 3.1, 9.95, RZ + Math.sin(a) * 3.1, 0, 0, 0, 5); }
  B.add(new THREE.TorusGeometry(3.1, 0.03, 4, 36), labTrimMat, T(RX, 10.5, RZ, Math.PI / 2, 0, 0));
  B.add(new THREE.SphereGeometry(4.6, 32, 24), labWhiteMat, T(RX, 13.8, RZ));
  for (let k = 0; k < 8; k++) B.add(new THREE.TorusGeometry(4.63, 0.03, 4, 40), labUtilityMat, T(RX, 13.8, RZ, 0, k * Math.PI / 8, 0));
  B.add(new THREE.TorusGeometry(4.63, 0.03, 4, 40), labUtilityMat, T(RX, 13.8, RZ, Math.PI / 2, 0, 0));
  box(1.2, 2.4, 0.12, labDarkMat, RX + 2.6, 1.2, RZ + 0.6, 0, 1.2, 0);
  const beaconB = createTowerBeacon(new THREE.SphereGeometry(0.22, 8, 6)); beaconB.position.set(RX, 18.6, RZ); group.add(beaconB);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.4), labFlagMat); flag.position.set(-28.5 + 1.3, 9.1, FZ + 2.5); group.add(flag);

  // ---------- collision footprints (lab-local, unscaled) ----------
  labSolid({ x: 0, z: BZ, hw: 26, hd: 12, height: hbH + 1, tag: 'lab-building' });           // lab wing + office block
  for (const x of [12.2, 23.8]) labSolid({ x, z: FZ + 1.6, hw: 0.8, hd: 0.8, height: 1.4 });  // planters
  for (const x of [15, 21]) labSolid({ x, z: FZ + 3.3, r: 0.2, height: 4 });                  // canopy columns
  for (const x of [-24.5, -15, -5.5]) labSolid({ x, z: FZ + 1.6, r: 0.2, height: 1.1 });      // bollards
  labSolid({ x: -28.5, z: FZ + 2.5, r: 0.14, height: 10 });                                   // flagpole
  for (const [x, z] of [[-24, 0.4], [24, 0.4], [-24, 22.4], [24, 22.4], [-38, 10.4], [38, 10.4]]) labSolid({ x, z, r: 0.32, height: 9 });
  for (const [x, z, s] of [[-46, 2, 1], [46, 2, 1.1], [-46, 26, 1.1], [46, 26, 1], [-46, 40, 0.9], [46, 40, 1], [-46, -40, 1.1]]) labSolid({ x, z, r: 0.32 * s, height: 3 * s });
  labSolid({ x: 10.5, z: 38.5, hw: 1.7, hd: 1.4, height: 3 });                                // guard booth
  labSolid({ x: 4.6, z: 38.5, r: 0.26, height: 1.2 });                                        // gate-arm post
  for (const x of [-6.5, 6.5]) labSolid({ x, z: 46, r: 0.22, height: 3.2 });                  // gate posts
  labSolid({ x: 10.05, z: 46.5, hw: 3.3, hd: 0.14, height: 2.4, tag: 'lab-fence' });          // sliding gate leaf
  labSolid({ x: 33, z: -38, hw: 1.25, hd: 0.95, height: 3 });                                 // transformer
  labSolid({ x: 40, z: -33, hw: 2.5, hd: 1.1, height: 4 });                                   // generator
  labSolid({ x: 40, z: -41, hw: 3.05, hd: 1.25, height: 2.8 });                               // tank
  for (const z of [-31, -28.6]) labSolid({ x: 34, z, hw: 1.1, hd: 1.0, height: 1.6 });        // HVAC units
  labSolid({ x: TX, z: TZ, r: 2.7, height: TH + 2 });                                         // radar tower
  labSolid({ x: RX, z: RZ, r: 2.9, height: 18 });                                             // radome tower
  group.userData.useStaticColliders = true;                                                    // replaces the old coarse lab box

  B.flush();
  group.traverse(o => { o.castShadow = true; o.receiveShadow = true; });
  group.scale.setScalar(labScale);
  const parkingLot = createPlayerParkingLot({
    parent: group,
    asphaltMaterial: labAsphaltMat,
    stripeMaterial: labStripeMat,
    accentMaterial: labYellowMat
  });
  group.userData.collisionHalfWidth = 16 * labScale;
  group.userData.collisionHalfDepth = 26 * labScale;
  group.userData.collisionCenterOffsetX = -26 * labScale;
  group.userData.dimensions = { width: 30, depth: 30, height: 24, materialIndex: 1 };
  scene.add(group);
  structures.push({ object: group, type: 'laboratory', destroyed: false, damage: 0, damageStage: 0 });
  return parkingLot.spawnPoint;
}
const PLAYER_PARKING_SPAWN = addLaboratory(LAB_POSITION);
function addPerimeterRoad(radius, width = 10) {
  const corners = [
    new THREE.Vector2(-radius, -radius), new THREE.Vector2(radius, -radius),
    new THREE.Vector2(radius, radius), new THREE.Vector2(-radius, radius),
    new THREE.Vector2(-radius, -radius)
  ];
  for (let i = 0; i < corners.length - 1; i++) addStraightRoad(corners[i], corners[i + 1], width);
  return corners;
}
const PERIMETER_RADIUS = groundSize * 0.46;
if (BYPASS_SPECIAL_RAMP) {
  const b = BYPASS_SPECIAL_RAMP.bottomWorld;
  addStraightRoad(new THREE.Vector2(b.x, b.z), new THREE.Vector2(b.x, Math.sign(b.z) * PERIMETER_RADIUS), 9, 0.05, { posts: false });
  if (b.z > 0) {
    const expresswayStart = new THREE.Vector2(b.x, PERIMETER_RADIUS);
    const citySouthEdge = REGIONS.northCity.centerZ - ROAD_LAYOUT.length / 2;
    const cityRoadX = REGIONS.northCity.centerX - ROAD_LAYOUT.count * ROAD_LAYOUT.spacing;
    const expresswaySegments = [
      [expresswayStart, new THREE.Vector2(b.x, citySouthEdge)],
      [new THREE.Vector2(b.x, citySouthEdge), new THREE.Vector2(cityRoadX, citySouthEdge)]
    ];
    for (const [a, end] of expresswaySegments) {
      addStraightRoad(a, end, 20, 0.08, { posts: false });
      EXPRESSWAY_SEGMENTS.push({ a, b: end, halfWidth: 10 });
    }
  }
}
const BRANCH_OFFSETS = [-0.6, -0.2, 0.25, 0.65];
function addPerimeterBranches(radius, depth = 240, width = 7) {
  const sides = [
    { fixed: -radius, varies: 'x', dir: new THREE.Vector2(0, 1) },
    { fixed: radius,  varies: 'x', dir: new THREE.Vector2(0, -1) },
    { fixed: -radius, varies: 'z', dir: new THREE.Vector2(1, 0) },
    { fixed: radius,  varies: 'z', dir: new THREE.Vector2(-1, 0) }
  ];
  for (const side of sides) {
    for (const frac of BRANCH_OFFSETS) {
      const varyingCoord = frac * radius * 0.85;
      const start = side.varies === 'x' ? new THREE.Vector2(varyingCoord, side.fixed) : new THREE.Vector2(side.fixed, varyingCoord);
      const end = start.clone().add(side.dir.clone().multiplyScalar(depth));
      addStraightRoad(start, end, width);
    }
  }
}

function isPointOnRoad(x, z, safetyMargin = 0) {
  const halfWidth = ROAD_LAYOUT.halfWidth + ROAD_SIDEWALK_WIDTH + safetyMargin;
  for (const region of CITY_ROAD_REGIONS) {
    for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
      const offset = i * ROAD_LAYOUT.spacing;
      const halfLength = cityRoadHalfLength(offset) + safetyMargin;
      if (Math.abs(z - (region.centerZ + offset)) <= halfWidth && Math.abs(x - region.centerX) <= halfLength) return true;
      if (Math.abs(x - (region.centerX + offset)) <= halfWidth && Math.abs(z - region.centerZ) <= halfLength) return true;
    }
  }
  if (isInBypassFootprint(x, z) || isNearBypassCurve(x, z, safetyMargin)) return true;
  if (isPointOnRingRoad(x, z, safetyMargin)) return true;
  if(isPointOnDirtTrack(x, z, safetyMargin))return true;
  return false;
}

function createSeededRandom(seed) {
  let s = seed >>> 0;
  return function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const _originalMathRandom = Math.random;
let WORLD_SEED = Date.now();
try {
  const worldClockRequestStarted = Date.now();
  const seedRes = await fetch(`${API_BASE_URL}/api/world/seed`);
  const seedData = await seedRes.json();
  if (typeof seedData.seed === 'number') WORLD_SEED = seedData.seed;
  if (typeof seedData.serverTimeMs === 'number') {
    const requestMidpoint = (worldClockRequestStarted + Date.now()) / 2;
    serverClockOffsetMs = seedData.serverTimeMs - requestMidpoint;
  }
} catch (err) {
  console.warn('Could not fetch shared world seed (offline?) - using a local one:', err);
}
Math.random = createSeededRandom(WORLD_SEED);
const farmKit = createFarmKit({
  scene, structures, FARM_PLOTS, FARMSTEADS, WATER_TANKS,
  createBatcher, labTex, labTiledBox, createSurfaceTexture, terrainHeightAt,
  lampPoleMaterial, lampGlowMaterial, litWindowMaterial,
  onSoilMaterial: material => applyWetShader(material, { darken: 0.32, rough: 0.08, metal: 0.3, scale: 0.035 }),
  WORLD_BOUNDS, RING_ROAD_RADIUS, LAKE, RIVER_BANK_OFFSET, WINDMILL_CLUSTER_ANCHORS,
  VILLAGE_CENTERS, LAB_POSITION, INDUSTRIAL_CENTER,
  isPointOnRoad, isPointOnRuralRoad, nearBypass, isRiverOrLakeAt, terrainDistanceToRiver,
  registerFarmCollider: ({ x, z, halfWidth, halfDepth, rotation = 0 }) => {
    const object = new THREE.Object3D();
    object.position.set(x, 0, z);
    object.rotation.y = rotation;
    object.userData.collisionHalfWidth = halfWidth;
    object.userData.collisionHalfDepth = halfDepth;
    structures.push({ object, type: 'farmCollider', collisionOnly: true, destroyed: false });
  },
  registerDirtTrack: (points, width) => {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const az = a.z ?? a.y, bz = b.z ?? b.y;
      if (Math.hypot(b.x - a.x, bz - az) < 0.01) continue;
      OFFROAD_ZONES.push({
        a: { x: a.x, y: az },
        b: { x: b.x, y: bz },
        halfWidth: width / 2
      });
    }
  }
});
houseManager.populate(); 
for(const center of VILLAGE_CENTERS)addVillage(center);
createIndustrialArea(INDUSTRIAL_CENTER, { scene, structures, RIVER_BRIDGE, createBatcher, labTex, labTiledBox, createSurfaceTexture, createLabPanelTexture, createSeededRandom, createTowerBeacon, labFenceMeshMat, labFenceMetalMat, lampPoleMaterial, lampGlowMaterial, labTireMat, labCarPaints, labConcreteRoundMat, litWindowMaterial, labFoliageMat, labFlagMat, staticWorld });
farmKit.generateFarmRows();
addRoadsideStructures();
Math.random = _originalMathRandom;
const farmDestruction = createFarmDestruction({
  scene, terrainHeightAt,
  boxCap: IS_MOBILE ? 220 : 900,
  isMobile: IS_MOBILE,
  getTornadoes: () => tornadoes,
  getTornadoWind,
  getVehicle: () => vehicle,
  getVehicleVelocity: o => o.set(
    Math.sin(vehicle.heading) * vehicle.velocity + vehicle.externalVelocity.x, vehicle.externalVelocity.y,
    Math.cos(vehicle.heading) * vehicle.velocity + vehicle.externalVelocity.z),
  getVehicleMass: () => (VEHICLE_TIERS[currentTierIndex]?.weight || 5) * 1000,
  getWetness: () => groundWetness,
  onVehicleHit: (E, dv, speed) => {
    if (currentTierIndex === DEV_TIER_INDEX) return;
    const w = VEHICLE_TIERS[currentTierIndex]?.weight || 5;
    repairSystem.applyDamage(Math.min(40, E / (w * 600 + 4000)), { source: 'debris' });
    vehicle.externalVelocity.add(dv);
    impactShake = Math.max(impactShake, Math.min(1, speed / 45));
  },
  spawnDust: (p, k) => {
    if (vehicleSmokeParticles.length > (IS_MOBILE ? 60 : 240)) return;
    for (let i = 0; i < 2; i++) {
      createVehicleSmokeParticle(p,
        new THREE.Vector3(THREE.MathUtils.randFloatSpread(3), THREE.MathUtils.randFloat(0.8, 2.5) * (0.5 + k), THREE.MathUtils.randFloatSpread(3)),
        THREE.MathUtils.randFloat(1.5, 3.5) * (0.5 + k), THREE.MathUtils.randFloat(0.8, 1.6));
      const last = vehicleSmokeParticles[vehicleSmokeParticles.length - 1];
      last.mesh.material.color.setHex(0x9b8465); last.mesh.material.blending = THREE.NormalBlending;
    }
  },
  getVehicleBox: (o) => {
    if (!vehicle.collisionBounds) return false;
    const h = vehicle.heading, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const sf = getVehicleSupport(vehicle, fx, fz), sb = getVehicleSupport(vehicle, -fx, -fz);
    const sr = getVehicleSupport(vehicle, rx, rz), sl = getVehicleSupport(vehicle, -rx, -rz);
    if (!(sf + sb > 0.5) || !(sr + sl > 0.5)) return false;
    const cf = (sf - sb) / 2, cr = (sr - sl) / 2;           // handles an off-centre footprint
    o.hl = (sf + sb) / 2; o.hw = (sr + sl) / 2;
    o.fx = fx; o.fz = fz; o.rx = rx; o.rz = rz;
    o.cx = vehicle.position.x + fx * cf + rx * cr;
    o.cz = vehicle.position.z + fz * cf + rz * cr;
    o.y0 = vehicle.position.y; o.y1 = vehicle.position.y + 2.4;
    return true;
  },
  onVehicleContact: (dvx, dvz, shx, shz) => {
    vehicle.position.x += shx; vehicle.position.z += shz;
    if (isCurrentVehicleDeployed()) return;                  // deployed rigs are braked: shove only
    const fx = Math.sin(vehicle.heading), fz = Math.cos(vehicle.heading);
    const along = dvx * fx + dvz * fz;
    vehicle.velocity += along;                                // plowing into heavy debris slows you down
    vehicle.externalVelocity.x += dvx - along * fx;           // sideways kick goes through the existing external velocity
    vehicle.externalVelocity.z += dvz - along * fz;
  },
});
farmDestruction.adopt(structures);
const houseDestruction = createHouseDestruction({
  scene, engine: farmDestruction.engine, getTornadoes: () => tornadoes
});
houseDestruction.adopt(structures);
{
  // Registering a house splits its meshes and clones its materials. Do all of it now, a few houses per frame,
  // instead of freezing a frame each time a tornado first gets near a house.
  while (houseDestruction.warm(2) > 0) await yieldLoadingFrame('Preparing buildings...');
}
houseKit.hooks.onBuilt = rec => houseDestruction.adopt([rec]);   // respawned houses
function registerTerrainFeatures() {
  const T = terrain;
  for (const region of CITY_ROAD_REGIONS) {
    T.addRect(region.centerX, region.centerZ, ROAD_LAYOUT.length / 2 + 20, ROAD_LAYOUT.length / 2 + 20, 0, { flat: 30, grass: null });
    const hw = ROAD_LAYOUT.halfWidth + ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH;
    for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
      const o = i * ROAD_LAYOUT.spacing, half = cityRoadHalfLength(o);
      T.addSegment(region.centerX - half, region.centerZ + o, region.centerX + half, region.centerZ + o, hw, { flat: 30, grass: 0.8 });
      T.addSegment(region.centerX + o, region.centerZ - half, region.centerX + o, region.centerZ + half, hw, { flat: 30, grass: 0.8 });
    }
  }
  for (const s of RING_ROAD_SEGMENTS) T.addSegment(s.ax, s.az, s.bx, s.bz, s.halfWidth + 1.6, { flat: 30, grass: 1.5 });
  for (const s of EXPRESSWAY_SEGMENTS) T.addSegment(s.a.x, s.a.y, s.b.x, s.b.y, s.halfWidth + 1.6, { flat: 30, grass: 1.5 });
  for (const route of VILLAGE_CONNECTOR_ROUTES) for (let i = 0; i < route.length - 1; i++)
    T.addSegment(route[i].x, route[i].y, route[i + 1].x, route[i + 1].y, 5.6, { flat: 30, grass: 1.5 });
  for (const z of OFFROAD_ZONES) T.addSegment(z.a.x, z.a.y, z.b.x, z.b.y, z.halfWidth + 1.1, { flat: 12, grass: 0.5 });
  for (const side of BYPASS_SIDES) {
    const a = bWorld(side, BYPASS.uMin, 0), b = bWorld(side, BYPASS.uMax, 0);
    T.addSegment(a.x, a.z, b.x, b.z, BYPASS.width / 2 + 3, { flat: 25, grass: 1 });
    for (const ru of BYPASS.rampUs) {
      const r0 = bWorld(side, ru, 0), r1 = bWorld(side, ru, -BYPASS.rampDepth);
      T.addSegment(r0.x, r0.z, r1.x, r1.z, BYPASS.width / 2 + 3, { flat: 25, grass: 1 });
    }
  }
  for (const f of FARM_PLOTS) T.addRect(f.center.x, f.center.y, f.width / 2, f.depth / 2, f.rotation, { flat: 14, grass: 1 });
  for (const f of FARMSTEADS) T.addCircle(f.x, f.z, f.radius * 0.85, { flat: 20, grass: 0 });
  for (const t of WATER_TANKS) if (t.group) T.addCircle(t.group.position.x, t.group.position.z, 4, { flat: 10, grass: 1 });
  for (const t of SIGNAL_TOWERS) T.addCircle(t.group.position.x, t.group.position.z, 5, { flat: 10, grass: 1 });
  for (const s of structures) {
    if (s.type !== 'building' && s.type !== 'laboratory') continue;
    const o = s.object, u = o.userData;
    T.addRect(o.position.x + (u.collisionCenterOffsetX || 0), o.position.z + (u.collisionCenterOffsetZ || 0),
      u.collisionHalfWidth || 6, u.collisionHalfDepth || 6, o.rotation.y, { flat: 16, grass: 2 });
  }
  T.addCircle(LAB_POSITION.x, LAB_POSITION.z, 110, { flat: 30, grass: 0 });
  T.addRect(LAB_LOT_CENTER.x, LAB_LOT_CENTER.y,
    PLAYER_PARKING_LOT.halfDepth * LAB_SCALE, PLAYER_PARKING_LOT.halfWidth * LAB_SCALE, 0, { flat: 16, grass: 0 });
  {
    const driveMinX = LAB_POSITION.x + PLAYER_PARKING_LOT.labAsphaltEndZ * LAB_SCALE;
    const driveMaxX = LAB_LOT_MOUTH_X;
    T.addRect((driveMinX + driveMaxX) * 0.5, LAB_LOT_CENTER.y,
      (driveMaxX - driveMinX) * 0.5, (PLAYER_PARKING_LOT.driveWidth * 0.5 + 4) * LAB_SCALE, 0, { flat: 12, grass: 0 });
  }
  T.addRect(INDUSTRIAL_CENTER.x, INDUSTRIAL_CENTER.z, 125, 105, 0, { flat: 40, grass: 0 });
  for (const c of VILLAGE_CENTERS) T.addCircle(c.x, c.z, 150, { flat: 20, grass: null });
}
registerTerrainFeatures();
terrain.bake(WORLD_SEED);
freezeStaticTransforms(terrain.buildGround(scene));
terrain.buildRing(scene);
function poleSpotClear(x, z, allowCity = false) {
  if (x < WORLD_BOUNDS.minX + 50 || x > WORLD_BOUNDS.maxX - 50 || z < WORLD_BOUNDS.minZ + 50 || z > WORLD_BOUNDS.maxZ - 50) return false;
  const h = terrainHeightAt(x, z);
  if (h > 1.2 || h < -0.3) return false;
  if (terrainDistanceToRiver(x, z) < RIVER_BANK_OFFSET + 12) return false;
  if (Math.hypot((x - LAKE.centerX) / LAKE.radiusX, (z - LAKE.centerZ) / LAKE.radiusZ) < 1.3) return false;
  if (nearBypass(x, z, 8)) return false;
  if (!allowCity && CITY_ROAD_REGIONS.some(r => Math.max(Math.abs(x - r.centerX), Math.abs(z - r.centerZ)) < ROAD_LAYOUT.length / 2 + 12)) return false;
  // Keep poles beside streets, and out of perpendicular road surfaces at intersections.
  const cityPoleClearance = ROAD_LAYOUT.halfWidth + ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH + 0.35;
  for (const region of CITY_ROAD_REGIONS) {
    for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
      const offset = i * ROAD_LAYOUT.spacing;
      const halfLength = cityRoadHalfLength(offset);
      if (Math.abs(x - (region.centerX + offset)) <= cityPoleClearance && Math.abs(z - region.centerZ) <= halfLength) return false;
      if (Math.abs(z - (region.centerZ + offset)) <= cityPoleClearance && Math.abs(x - region.centerX) <= halfLength) return false;
    }
  }
  if (isPointOnRingRoad(x, z, 1.8) || isPointOnDirtTrack(x, z, 1.5)) return false;      // not on a crossing road
  if (Math.hypot(x - LAB_POSITION.x, z - LAB_POSITION.z) < 140 || Math.hypot(x - INDUSTRIAL_CENTER.x, z - INDUSTRIAL_CENTER.z) < 150) return false;
  if (FARM_PLOTS.some(f => Math.hypot(f.center.x - x, f.center.y - z) < Math.hypot(f.width, f.depth) / 2 + 3)) return false;
  return !structures.some(s => {
    if (s.destroyed || (s.type !== 'building' && s.type !== 'tower')) return false;
    const p = s.object.position, u = s.object.userData;
    const r = s.collisionRadius ?? Math.max(u.collisionHalfWidth || 4, u.collisionHalfDepth || 4);
    return Math.hypot(p.x - x, p.z - z) < r + 8;
  });
}
const CITY_POLE_SEGMENTS = [];
for (const region of CITY_ROAD_REGIONS) {
  for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
    const offset = i * ROAD_LAYOUT.spacing;
    const half = cityRoadHalfLength(offset);
    CITY_POLE_SEGMENTS.push(
      { ax: region.centerX + offset, az: region.centerZ - half, bx: region.centerX + offset, bz: region.centerZ + half, halfWidth: ROAD_LAYOUT.halfWidth },
      { ax: region.centerX - half, az: region.centerZ + offset, bx: region.centerX + half, bz: region.centerZ + offset, halfWidth: ROAD_LAYOUT.halfWidth }
    );
  }
}
furniture.buildPoles({
  segments: [...RING_ROAD_SEGMENTS, ...RING_ROAD_POLE_PATHS], // include the rounded ring path for continuous pole placement
  rnd: createSeededRandom(WORLD_SEED + 404),    // same layout on every multiplayer client
  isClear: poleSpotClear
});
furniture.buildPoles({
  segments: CITY_POLE_SEGMENTS,
  rnd: createSeededRandom(WORLD_SEED + 405),
  spacing: 52,
  endClear: 24,
  minGap: 18,
  isClear: (x, z) => poleSpotClear(x, z, true)
});

const debrisFragmentGeometry = new THREE.BoxGeometry(1, 1, 1);
const largeDebrisMaterials = [
  new THREE.MeshStandardMaterial({ color: 0x747b7d, roughness: 1 }),
  new THREE.MeshStandardMaterial({ color: 0x5e5146, roughness: 1 })
];
// Debris for everything the rigid-body engine does not own (industrial buildings, windmills, legacy props).
// It now goes through the same engine as houses and farms: real shapes, wind-driven flight, lands on the
// terrain, sleeps, and is shoved or blocked by the vehicle.
const _dbQ = new THREE.Quaternion(), _dbE = new THREE.Euler();
function createLargeDebris(position, strength) {
  if (!debrisEnabled) return;
  const E = farmDestruction.engine, k = 0.6 + strength;
  const c = position.clone(); c.y = terrainHeightAt(c.x, c.z) + 1.5;
  const q = _dbQ.setFromEuler(_dbE.set(0, Math.random() * 6.283, 0)).clone();
  E.fragmentBox(c, q, new THREE.Vector3(2.4 * k, 1.2 * k, 2.4 * k), 2500 * k,
    { frag: 1.1, color: [0x747b7d, 0x5e5146, 0xb2b9be, 0x8a6a44], shapes: ['chunk', 'chunk', 'metal', 'plank'] },
    new THREE.Vector3(0, 3 * strength, 0), 3 + 6 * strength);
}
function createHouseDebris(building, tornado) {
  if (!debrisEnabled) return;
  const E = farmDestruction.engine, rnd = Math.random;
  const { width, depth, height, materialIndex } = building.userData.dimensions;
  const wallMat = buildingMaterials[materialIndex % buildingMaterials.length];
  const wallColor = (wallMat && wallMat.color) ? wallMat.color.clone() : new THREE.Color(0xbab4a6);
  const center = building.getWorldPosition(new THREE.Vector3());
  const radial = center.clone().sub(tornado.group.position); radial.y = 0;
  if (radial.lengthSq() < 0.001) radial.set(1, 0, 0); radial.normalize();
  const tangent = new THREE.Vector3(-radial.z, 0, radial.x).multiplyScalar(tornado.spinDirection || 1);
  const windStrength = { EF3: 10, EF4: 17, EF5: 25, EF6: 40 }[tornado.class.name] || 8;
  const gq = building.getWorldQuaternion(new THREE.Quaternion());
  const gy = terrainHeightAt(center.x, center.z);
  const scale = THREE.MathUtils.clamp(width * depth / 200, 0.6, 2.5);
  const vel = (mul) => radial.clone().multiplyScalar(windStrength * (0.3 + 0.5 * rnd()) * mul)
    .addScaledVector(tangent, windStrength * (rnd() - 0.3) * 0.35 * mul).add(new THREE.Vector3((rnd() - 0.5) * 2, 2 + rnd() * 5, (rnd() - 0.5) * 2));
  const spin = () => new THREE.Vector3((rnd() - 0.5) * 6, (rnd() - 0.5) * 6, (rnd() - 0.5) * 6);
  const up = new THREE.Vector3(0, 1, 0);
  // wall panels, peeled off the perimeter
  for (let i = 0, n = Math.round(18 * scale); i < n; i++) {
    const side = (rnd() * 4) | 0, along = (rnd() - 0.5), y = 0.8 + rnd() * Math.max(1, height - 1.6);
    const local = side < 2 ? new THREE.Vector3(along * width, y, (side ? 1 : -1) * depth / 2) : new THREE.Vector3((side === 2 ? 1 : -1) * width / 2, y, along * depth);
    const nrm = side < 2 ? new THREE.Vector3(0, 0, side ? 1 : -1) : new THREE.Vector3(side === 2 ? 1 : -1, 0, 0);
    const h = new THREE.Vector3(0.7 + rnd() * 0.8, 0.022, 0.9 + rnd() * 0.6);
    const q = gq.clone().multiply(new THREE.Quaternion().setFromUnitVectors(up, nrm)).multiply(new THREE.Quaternion().setFromAxisAngle(up, rnd() * 6.283));
    E.addPiece({ shape: 'siding', plate: true, p: building.localToWorld(local), q, h, m: Math.max(2, 12 * 4 * h.x * h.z),
      color: wallColor.clone().multiplyScalar(0.85 + 0.3 * rnd()), spec: { color: [wallColor.getHex()] },
      v: vel(1), w: spin(), mu: 0.55, e: 0.25, vBreak: 30 });
  }
  // roof sheets
  for (let i = 0, n = Math.round(10 * scale); i < n; i++) {
    const local = new THREE.Vector3((rnd() - 0.5) * width * 0.9, height + 0.2, (rnd() - 0.5) * depth * 0.9);
    const h = new THREE.Vector3(1.0 + rnd() * 0.6, 0.012, 1.3 + rnd() * 0.7);
    const q = gq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(up, rnd() * 6.283));
    E.addPiece({ shape: 'metal', plate: true, p: building.localToWorld(local), q, h, m: Math.max(2, 8 * 4 * h.x * h.z),
      color: new THREE.Color(0x7b8186).multiplyScalar(0.85 + 0.3 * rnd()), spec: { color: [0x7b8186] },
      v: vel(1.2), w: spin(), mu: 0.5, e: 0.2, vBreak: 1e9 });
  }
  // structural members
  for (let i = 0, n = Math.round(9 * scale); i < n; i++) {
    const local = new THREE.Vector3((rnd() - 0.5) * width * 0.8, 1 + rnd() * height * 0.8, (rnd() - 0.5) * depth * 0.8);
    const h = new THREE.Vector3(0.07, 0.14, 1.4 + rnd() * 1.1);
    const q = gq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(up, rnd() * 6.283));
    E.addPiece({ shape: 'plank', p: building.localToWorld(local), q, h, m: 90 * 8 * h.x * h.y * h.z * 6,
      color: new THREE.Color(0x8d8f90).multiplyScalar(0.8 + 0.3 * rnd()), spec: { color: [0x8d8f90] },
      v: vel(0.8), w: spin(), mu: 0.4, e: 0.3, vBreak: 25 });
  }
  // foundation / block rubble stays close to the footprint
  E.fragmentBox(new THREE.Vector3(center.x, gy + 0.8, center.z), gq.clone(), new THREE.Vector3(width * 0.4, 0.6, depth * 0.4),
    width * depth * 60, { frag: 1.6, color: [0xa09d93, 0x8a877e, 0xbab4a6], shapes: ['brick', 'chunk', 'brick'] }, radial.clone().multiplyScalar(windStrength * 0.1), 2.5);
}
function updateLargeDebris(dt) {
  for (let i = largeDebris.length - 1; i >= 0; i--) {
    const piece = largeDebris[i];
    const debrisTornado = piece.mesh.userData.tornado;
    const stormIsActive = debrisTornado && tornadoes.includes(debrisTornado);
    if (piece.grounded) {
      piece.groundTimer += dt;
      if (piece.groundTimer >= LARGE_DEBRIS_LIE_TIME) piece.life = 0;
    } else {
      piece.life -= dt;
      if (debrisTornado && !stormIsActive) piece.life = LARGE_DEBRIS_LIE_TIME;
    }
    if (!piece.grounded && stormIsActive) {
      // Reuse the shared wind model so debris matches the funnel's actual
      // tangential + suction + updraft + turbulence field. The helper returns
      // m/s-scale wind; blend it as acceleration toward that wind so pieces
      // swirl/lift without snapping to full speed instantly.
      getTornadoWind(debrisTornado, piece.mesh.position, _debrisWind);
      const blend = THREE.MathUtils.clamp(2.2 * dt, 0, 0.5);
      piece.mesh.userData.velocity.lerp(_debrisWind, blend);
      piece.mesh.userData.velocity.y += (14 + debrisTornado.class.size * 5) * dt * 0.35;
      const toTornado = _debrisTowardTornado.subVectors(debrisTornado.group.position, piece.mesh.position);
      toTornado.y = 0;
      const distance = toTornado.length();
      if (distance <= Math.max(2, debrisTornado.coreRadius * 0.65)) piece.life = 0;
    } else if (!piece.grounded) {
      piece.mesh.userData.velocity.y -= 18 * dt;
    }
    if (!piece.grounded) {
      piece.mesh.position.addScaledVector(piece.mesh.userData.velocity, dt);
      piece.mesh.rotation.x += piece.mesh.userData.spin.x * dt;
      piece.mesh.rotation.y += piece.mesh.userData.spin.y * dt;
      piece.mesh.rotation.z += piece.mesh.userData.spin.z * dt;
      if (!stormIsActive && piece.mesh.position.y <= 0.15) {
        piece.mesh.position.y = 0.15;
        piece.mesh.userData.velocity.set(0, 0, 0);
        piece.grounded = true;
        piece.groundTimer = 0;
      }
    }
    if (piece.life <= 0) {
      scene.remove(piece.mesh);
      largeDebris.splice(i, 1);
    }
  }
}
const STREETLIGHT_FLIGHT_SPEED_BY_CLASS = { EF1: 8, EF2: 15, EF3: 25, EF4: 40, EF5: 60, EF6: 90 };
const STREETLIGHT_LIFT_BY_CLASS = { EF1: 10, EF2: 20, EF3: 40, EF4: 60, EF5: 80, EF6: 115 };
const STREETLIGHT_LIE_TIME = 20;
function breakStreetLamp(lamp, tornado) {
  if (!lamp.userData.active || lamp.userData.flight) return;
  wakeTransforms(lamp);
  const basePosition = lamp.getWorldPosition(new THREE.Vector3());
  scene.attach(lamp);
  const windOffset = basePosition.clone().sub(tornado.group.position);
  windOffset.y = 0;
  const radialDirection = windOffset.lengthSq() > 0.001 ? windOffset.normalize() : new THREE.Vector3(1, 0, 0);
  const tangentialDirection = new THREE.Vector3(-radialDirection.z, 0, radialDirection.x).multiplyScalar(tornado.spinDirection);
  const flightSpeed = STREETLIGHT_FLIGHT_SPEED_BY_CLASS[tornado.class.name] || 0;
  const liftSpeed = STREETLIGHT_LIFT_BY_CLASS[tornado.class.name] || 8;
  lamp.userData.active = false;
  lamp.userData.flight = {
    grounded: false,
    life: STREETLIGHT_LIE_TIME,
    velocity: radialDirection.clone().multiplyScalar(flightSpeed).addScaledVector(tangentialDirection, flightSpeed * 0.3).add(new THREE.Vector3(THREE.MathUtils.randFloatSpread(2), liftSpeed, THREE.MathUtils.randFloatSpread(2))),
    spin: new THREE.Vector3(THREE.MathUtils.randFloatSpread(7), THREE.MathUtils.randFloatSpread(7), THREE.MathUtils.randFloatSpread(7)),
    tornado
  };
}
let lampVisTimer = 0;
function updateStreetLamps(dt){
  lampVisTimer += dt;
  const doVis = lampVisTimer >= 0.2;
  if (doVis) lampVisTimer = 0;
  const p = vehicleGroup.position;
  for (let i = streetLamps.length - 1; i >= 0; i--) {
    const lamp = streetLamps[i], ud = lamp.userData, f = ud.flight;
    if (f) {
      if (!f.grounded) {
        f.velocity.y -= 9.8 * dt;
        lamp.position.addScaledVector(f.velocity, dt);
        lamp.rotation.x += f.spin.x * dt; lamp.rotation.y += f.spin.y * dt; lamp.rotation.z += f.spin.z * dt;
        const gy = terrainHeightAt(lamp.position.x, lamp.position.z) + 0.2;
        if (lamp.position.y <= gy) {
          lamp.position.y = gy;
          if (f.velocity.y < -3) { f.velocity.y *= -0.25; f.velocity.x *= 0.5; f.velocity.z *= 0.5; f.spin.multiplyScalar(0.4); }
          else {
            f.grounded = true; lamp.rotation.set(0, lamp.rotation.y, 1.45);
            // the toppled pole lies along (-cos yaw, sin yaw): solid until it despawns
            const yaw = lamp.rotation.y, L = 7.7, dx = -Math.cos(yaw), dz = Math.sin(yaw);
            f.col = staticWorld.add({ x: lamp.position.x + dx * L / 2, z: lamp.position.z + dz * L / 2, hw: 0.26, hd: L / 2, rot: Math.atan2(dx, dz), height: 0.5, tag: 'fallen-lamp' });
          }
        }
      } else if ((f.life -= dt) <= 0) {
        if (f.col) staticWorld.remove(f.col);
        scene.remove(lamp);
        lamp.traverse(o => o.geometry?.dispose());
        streetLamps.splice(i, 1);
      }
      continue;
    }
    if (!ud.active || !doVis) continue;
    const dx = ud.wx - p.x, dz = ud.wz - p.z;
    const distSq = dx * dx + dz * dz;
    const renderDist = STREETLIGHT_RENDER_DISTANCE * renderDistanceMultiplier;
    const nearDist = STREETLIGHT_LOD_NEAR * renderDistanceMultiplier;
    const midDist = STREETLIGHT_LOD_MID * renderDistanceMultiplier;
    lamp.visible = distSq <= renderDist * renderDist;
    if (!lamp.visible) continue;
    // streetlight LOD: hide bulb + glow at mid distance, pole only
    const showGlow = distSq <= nearDist * nearDist;
    if (ud.bulb) ud.bulb.visible = showGlow;
    for (let g = 0; g < lamp.children.length; g++) {
      const c = lamp.children[g];
      if (c !== ud.bulb && c.material === lampGlowMaterial) c.visible = showGlow;
    }
    const t = tornadoHitting(ud.wx, ud.wz);
    if (t) breakStreetLamp(lamp, t);
  }
}
const TORNADO_DAMAGE_RATE = { EF1: 0, EF2: 0.22, EF3: 0.6, EF4: 1.4, EF5: 3.2, EF6: 7 };
const BUILDING_DAMAGE_LIMIT = { EF1: 0, EF2: 1, EF3: 2, EF4: 3, EF5: 4, EF6: 4 };
const BUILDING_DAMAGE_THRESHOLDS = [0, 0.45, 1.15, 2.15, 3.1];
const structureTornadoHit = { tornado: null, distance: 0 };
function hideDamagePartFraction(parts, fraction) {
  const count = Math.ceil(parts.length * fraction);
  for (let i = 0; i < count; i++) parts[i].visible = false;
}
const farmPropWorldPosition = new THREE.Vector3();
const farmPropRadial = new THREE.Vector3();
const farmPropTangent = new THREE.Vector3();
function launchFarmProp(structure, tornado) {
  const object = structure.object;
  object.updateWorldMatrix(true, true);
  object.getWorldPosition(farmPropWorldPosition);
  const away = farmPropRadial.set(
    farmPropWorldPosition.x - tornado.group.position.x,
    0,
    farmPropWorldPosition.z - tornado.group.position.z
  );
  if (away.lengthSq() < 0.001) away.set(1, 0, 0);
  away.normalize();
  farmPropTangent.set(-away.z, 0, away.x).multiplyScalar(tornado.spinDirection || 1);
  const className = tornado.class.name;
  const flightSpeed = (STREETLIGHT_FLIGHT_SPEED_BY_CLASS[className] || 12) * 0.42;
  const liftSpeed = (STREETLIGHT_LIFT_BY_CLASS[className] || 12) * 0.42;
  scene.attach(object);
  object.visible = true;
  object.userData.farmPropFlight = true;
  if (structure.farmFeature) structure.farmFeature.destroyed = true;
  for (const collider of structure.farmColliders || []) collider.destroyed = true;
  structure.destroyed = true;
  const chunks = object.children;
  if (chunks.length >= 3) {
    const breakCount = Math.max(1, Math.floor(chunks.length * 0.12));
    for (let i = 0; i < breakCount; i++) chunks[THREE.MathUtils.randInt(0, chunks.length - 1)].visible = false;
  }
  const velocity = away.clone().multiplyScalar(flightSpeed)
    .addScaledVector(farmPropTangent, flightSpeed * 0.35)
    .add(new THREE.Vector3(THREE.MathUtils.randFloatSpread(3), liftSpeed, THREE.MathUtils.randFloatSpread(3)));
  const spin = new THREE.Vector3(THREE.MathUtils.randFloatSpread(6), THREE.MathUtils.randFloatSpread(8), THREE.MathUtils.randFloatSpread(6));
  farmFlyingProps.push({ object, velocity, spin, life: 22, grounded: false });
  createLargeDebris(farmPropWorldPosition, THREE.MathUtils.clamp((TORNADO_DAMAGE_RATE[className] || 1) / 7, 0.2, 0.75));
}
function updateFarmPropFlight(dt) {
  for (let i = farmFlyingProps.length - 1; i >= 0; i--) {
    const prop = farmFlyingProps[i], object = prop.object;
    prop.life -= dt;
    if (!prop.grounded) {
      prop.velocity.y -= 9.8 * dt;
      object.position.addScaledVector(prop.velocity, dt);
      object.rotation.x += prop.spin.x * dt;
      object.rotation.y += prop.spin.y * dt;
      object.rotation.z += prop.spin.z * dt;
      const groundY = terrainHeightAt(object.position.x, object.position.z) + 0.12;
      if (object.position.y <= groundY) {
        object.position.y = groundY;
        if (prop.velocity.y < -2) {
          prop.velocity.y *= -0.24;
          prop.velocity.x *= 0.58;
          prop.velocity.z *= 0.58;
        } else {
          prop.velocity.set(0, 0, 0);
          prop.grounded = true;
        }
      }
    } else {
      object.rotation.x = THREE.MathUtils.damp(object.rotation.x, 0, 2.0, dt);
      object.rotation.z = THREE.MathUtils.damp(object.rotation.z, 0, 2.0, dt);
    }
    if (prop.life <= 0) farmFlyingProps.splice(i, 1);
  }
}
function strongestTornadoAt(position) {
  let strongest = null;
  let strongestRate = -1;
  let strongestDistance = 0;
  for (const tornado of tornadoes) {
    const dx = position.x - tornado.group.position.x;
    const dz = position.z - tornado.group.position.z;
    const distanceSq = dx * dx + dz * dz;
    const dangerRadius = tornado.dangerRadius;
    if (distanceSq > dangerRadius * dangerRadius) continue;
    const rate = TORNADO_DAMAGE_RATE[tornado.class.name] || 0;
    if (rate > strongestRate) {
      strongest = tornado;
      strongestRate = rate;
      strongestDistance = Math.sqrt(distanceSq);
    }
  }
  if (!strongest) return null;
  structureTornadoHit.tornado = strongest;
  structureTornadoHit.distance = strongestDistance;
  return structureTornadoHit;
}
function updateStructures(dt) {
  largeDebrisSpawnsThisFrame = 0;
  const anyTornado = tornadoes.length > 0;
  for (const structure of structures) {
    if (structure.type === 'road') continue;
    if (structure.destroyed) continue;
    if (!anyTornado && !structure.destroying) continue;   // nothing to damage; only finish running collapses
    if (structure.type === 'farmPlot' || structure.type === 'farmProp' || structure.type === 'farmCollider' || structure.farmRig) continue;
    if (structure.destroying) {
      structure.collapseTimer -= dt;
      structure.object.rotation.z = Math.sin(structure.collapseTimer * 45) * 0.025;
      if (structure.collapseTimer <= 0) {
        structure.destroyed = true;
        scene.remove(structure.object);
        createHouseDebris(structure.object, structure.sourceTornado);
        structure.object.traverse(o=>{if(o.geometry)o.geometry.dispose();});
      }
      continue;
    }
    if (structure.type === 'building' || structure.type === 'farmPlot' || structure.type === 'laboratory') {
      const hit = strongestTornadoAt(structure.object.position);
      if (hit) {
        const damageTornado = hit.tornado;
        const proximity = THREE.MathUtils.clamp(1 - hit.distance / Math.max(damageTornado.dangerRadius, 0.001), 0, 1);
        const damageRate = TORNADO_DAMAGE_RATE[damageTornado.class.name] || 0;
        if (damageTornado.class.name === 'EF1') continue;
        structure.damage = Math.min(4, (structure.damage || 0) + damageRate * (0.35 + proximity * 0.65) * damageTornado.lifecycleStrength * dt);
        const damageStage = BUILDING_DAMAGE_THRESHOLDS.reduce((stage, threshold, index) =>
          structure.damage >= threshold ? index : stage, 0);
        const nextStage = Math.min(damageStage, BUILDING_DAMAGE_LIMIT[damageTornado.class.name] || 0);
        if (nextStage !== structure.damageStage) {
          structure.damageStage = nextStage;
          const parts = structure.object.userData.damageParts;
          if (structure.type === 'farmPlot') {
            structure.farmPlot.damageStage = nextStage;
            if (nextStage >= 1 && structure.farmPlot?.cropMesh) structure.farmPlot.cropMesh.visible = false;
            if (nextStage >= 3 && structure.farmPlot?.soilMesh) structure.farmPlot.soilMesh.visible = false;
          }
          if (parts) {
            if (nextStage >= 1) hideDamagePartFraction(parts.windows, 0.5);
            if (nextStage >= 2) {
              parts.windows.forEach(mesh => { mesh.visible = false; });
              hideDamagePartFraction(parts.roof, 0.35);
              hideDamagePartFraction(parts.walls, 0.2);
            }
            if (nextStage >= 3) {
              parts.roof.forEach(mesh => { mesh.visible = false; });
              hideDamagePartFraction(parts.walls, 0.65);
            }
            if (nextStage >= 4) {
              parts.walls.forEach(mesh => { mesh.visible = false; });
            }
          }
          if ((structure.cityId === 'farm' || structure.cityId === 'industrial' || structure.type === 'laboratory') && !parts) {
            const children = structure.object.children;
            const fraction = [0, 0.2, 0.45, 0.72, 1][nextStage] ?? 1;
            const hideCount = Math.ceil(children.length * fraction);
            for (let i = 0; i < hideCount; i++) children[i].visible = false;
          }
          if (nextStage >= 4) {
            wakeTransforms(structure.object);
            structure.destroying = true;
            structure.collapseTimer = THREE.MathUtils.randFloat(0.35, 0.7);
            structure.sourceTornado = damageTornado;
          }
        }
      }
      continue;
    }
    const hit = strongestTornadoAt(structure.object.position);
    if (!hit) continue;
    const tornado = hit.tornado;
    const proximity = THREE.MathUtils.clamp(1 - hit.distance / Math.max(tornado.dangerRadius, 0.001), 0, 1);
    const damageRate = TORNADO_DAMAGE_RATE[tornado.class.name] || 0;
    structure.damage = Math.min(structure.type === 'windmill' ? 4 : 2, (structure.damage || 0) + damageRate * (0.35 + proximity * 0.65) * tornado.lifecycleStrength * dt);
    structure.damageStage = structure.damage >= 2.15 ? 3 : structure.damage >= 1.15 ? 2 : structure.damage >= 0.45 ? 1 : 0;
    if (structure.type === 'windmill') {
      structure.windmillRef.damageStage = structure.damageStage;
      const parts = structure.object.userData.damageParts;
      if (structure.damageStage >= 1) parts.blades.forEach(mesh => { mesh.visible = false; });
      if (structure.damageStage >= 2) parts.nacelle.forEach(mesh => { mesh.visible = false; });
      if (structure.damageStage >= 3) parts.tower.forEach(mesh => { mesh.visible = false; });
    }
    const destructionThreshold = structure.type === 'windmill' ? 3.1 : 1;
    if (structure.damage < destructionThreshold) continue;
    {
      structure.destroyed = true;
      scene.remove(structure.object);
      if (structure.windmillRef) structure.windmillRef.destroyed = true;
      const debrisStrength = THREE.MathUtils.clamp(damageRate / 7, 0.15, 1);
      createLargeDebris(structure.object.position, debrisStrength);
    }
  }
  updateFarmPropFlight(dt);
  houseRespawnTimer += dt;
  windmillRespawnTimer += dt;
  if (windmillRespawnTimer >= WINDMILL_RESPAWN_INTERVAL) {
    windmillRespawnTimer = 0;
    windmillRespawnPending = true;
  }
  if (houseRespawnTimer >= HOUSE_RESPAWN_INTERVAL) {
    houseRespawnTimer = 0;
    houseRespawnPending = true;
  }
  if (windmillRespawnPending) {
    const activeWindmills = windmills.reduce((count, w) => count + !w.destroyed, 0);
    if (activeWindmills >= WINDMILL_CAP || !addWindmill()) windmillRespawnPending = false;
  }
  if (houseRespawnPending) {
    const spawned = houseManager.respawn(s =>
      !tornadoes.some(t => Math.hypot(s.x - t.group.position.x, s.z - t.group.position.z) <= t.dangerRadius + 40) &&
      Math.hypot(s.x - vehicle.position.x, s.z - vehicle.position.z) > 60, 1);
    if (!spawned) houseRespawnPending = false;
  }
}
const cloudLayer = new THREE.Group();
scene.add(cloudLayer);
const lightningLight = new THREE.PointLight(0xdceeff, 0, 90, 2);
scene.add(lightningLight);
const lightningStrikes = [];
const groundDebris = [];
let lightningFlash = 0;
let hemiFlash = 0;
let thunderTimer = THREE.MathUtils.randFloat(10, 40) / 1.2;

const rainGroup = new THREE.Group();
const RAIN_COUNT = IS_MOBILE ? 550 : 1800, RAIN_AREA = 90, RAIN_HEIGHT = 60;
let devVehicleAccess=false;
const rainUniforms = {
  uTime:{value:0}, uOpacity:{value:0}, uArea:{value:RAIN_AREA}, uHeight:{value:RAIN_HEIGHT},
  uOrigin:{value:new THREE.Vector3()}, uColor:{value:new THREE.Color(0x9cc7e8)}
};
const rainMaterial = new THREE.ShaderMaterial({
  uniforms: rainUniforms, transparent:true, depthWrite:false,
  vertexShader:`
    attribute vec3 aOffset; attribute vec2 aSpeedLen;
    uniform float uTime,uArea,uHeight; uniform vec3 uOrigin;
    varying float vFade;
    void main(){
      float y = mod(aOffset.y - aSpeedLen.x*uTime, uHeight);
      vec2 xz = mod(aOffset.xz - uOrigin.xz + uArea*0.5, uArea) - uArea*0.5;
      vec3 p = position; p.y *= aSpeedLen.y;
      p += vec3(xz.x, y, xz.y);
      vFade = smoothstep(0.0,5.0,y) * smoothstep(uHeight,uHeight-10.0,y);
      gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.0);
    }`,
  fragmentShader:`uniform vec3 uColor; uniform float uOpacity; varying float vFade;
    void main(){ gl_FragColor = vec4(uColor, uOpacity*vFade); }`
});
const rainBase = new THREE.BoxGeometry(0.018,1,0.018); rainBase.translate(0,0.5,0);
const rainGeo = new THREE.InstancedBufferGeometry();
rainGeo.index = rainBase.index;
rainGeo.setAttribute('position', rainBase.attributes.position);
rainGeo.instanceCount = RAIN_COUNT;
{
  const off = new Float32Array(RAIN_COUNT*3), sl = new Float32Array(RAIN_COUNT*2);
  for (let i=0;i<RAIN_COUNT;i++){
    off[i*3]=Math.random()*RAIN_AREA; off[i*3+1]=Math.random()*RAIN_HEIGHT; off[i*3+2]=Math.random()*RAIN_AREA;
    sl[i*2]=THREE.MathUtils.randFloat(28,38); sl[i*2+1]=THREE.MathUtils.randFloat(0.9,1.8);
  }
  rainGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off,3));
  rainGeo.setAttribute('aSpeedLen', new THREE.InstancedBufferAttribute(sl,2));
}
const rain = new THREE.Mesh(rainGeo, rainMaterial);
rain.frustumCulled = false;
rainGroup.add(rain);
rainGroup.visible = false;
scene.add(rainGroup);
const _rainTilt = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0);
const _tmpQ = new THREE.Quaternion();


function moveToward(cur,target,maxStep){
  return Math.abs(target-cur)<=maxStep?target:cur+Math.sign(target-cur)*maxStep;
}

let rainDuration = 0;
function setRain(enabled, duration = THREE.MathUtils.randInt(180, 240)){
  rainWanted = enabled;
  rainStormTarget = enabled ? 1 : 0;
  rainDuration = enabled ? duration : 0;
  if(!enabled) rainTarget = 0;
}
let lastWeatherVersion=-1;
function syncServerWeather(){
  if(!networkSystem.isConnected())return;
  if(devEventSystem.isActive()){lastWeatherVersion=-1;return;}
  const w=networkSystem.getRemoteWeather();
  if(w&&w.version!==lastWeatherVersion){
    lastWeatherVersion=w.version;
    if(w.raining){
      setRain(true,Math.max(5,w.duration-w.elapsed));
      if(w.elapsed>2)rainStormAmount=Math.max(rainStormAmount,Math.min(1,w.elapsed/RAIN_CLOUD_FORM_TIME));
    }else setRain(false);
  }
    for(const s of networkSystem.drainThunder())spawnLightning(s.x,s.z,s.size);
}

function updateRain(dt){
  // legacy timer: now only used by the dev EF6 override
  if(rainWanted && rainDuration > 0){
    rainDuration -= dt;
    if(rainDuration <= 0) setRain(false);
  }
  const ls = localStorm.update(vehicle.position, dt);
  if (devEventSystem.isActive()) {
    const cloudRate=(rainStormTarget>rainStormAmount)?1/RAIN_CLOUD_FORM_TIME:1/RAIN_CLOUD_CLEAR_TIME;
    rainStormAmount=moveToward(rainStormAmount,rainStormTarget,cloudRate*dt);
    rainTarget=(rainWanted&&rainStormAmount>=RAIN_START_CLOUD_LEVEL)?1:0;
  } else {
    rainStormTarget = ls.cloud;
    rainStormAmount = moveToward(rainStormAmount, ls.cloud, dt / 6);
    rainTarget = rainStormAmount >= 0.3 ? Math.max(ls.rain, hpRain) : 0;
  }
  rainStormUniforms.uTime.value+=dt;
  rainStormUniforms.uAmount.value=0.28+0.72*THREE.MathUtils.smoothstep(rainStormAmount,0,1);

  const rainRate=rainTarget>rainAmount?1/8:1/5;
  rainAmount=moveToward(rainAmount,rainTarget,rainRate*dt);

  rainGroup.visible=rainAmount>0.01;
  rainUniforms.uOpacity.value=0.08+rainAmount*0.5;
  rainUniforms.uTime.value+=dt;
  rainUniforms.uOrigin.value.copy(vehicle.position);

  // audio fades with the rain
  if(rainAmount>0.01){
    if(audioUnlocked&&rainAudio.paused)rainAudio.play().catch(()=>{});
    rainAudio.volume=0.2*rainAmount*audioLevel('ambient');
  }else if(!rainAudio.paused){
    rainAudio.pause();
    rainAudio.currentTime=0;
  }
  rainGroup.position.set(vehicle.position.x,0,vehicle.position.z);
  const fall = 33;
  const vx = Math.sin(vehicle.heading) * vehicle.velocity + vehicle.externalVelocity.x;
  const vz = Math.cos(vehicle.heading) * vehicle.velocity + vehicle.externalVelocity.z;
  _rainTilt.set(vx / fall + 0.08, 1, vz / fall).normalize();
  rainGroup.quaternion.slerp(_tmpQ.setFromUnitVectors(_UP, _rainTilt), 1 - Math.exp(-6 * dt));
}
const SPLASH_MAX=80, splashes=Array.from({length:SPLASH_MAX},()=>({x:0,y:0,z:0,age:9,life:0.4}));
const splashGeo=new THREE.RingGeometry(0.6,1,16); splashGeo.rotateX(-Math.PI/2);
const splashMesh=new THREE.InstancedMesh(splashGeo,new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}),SPLASH_MAX);
splashMesh.frustumCulled=false; splashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(splashMesh);
let splashCursor=0,splashAcc=0;
const _sM=new THREE.Matrix4(),_sC=new THREE.Color(),_sQ=new THREE.Quaternion(),_sP=new THREE.Vector3(),_sS=new THREE.Vector3();
function updateSplashes(dt){
  splashMesh.visible=rainAmount>0.01;
  if(!splashMesh.visible)return;
  if(vehicle.position.y<3){
    splashAcc+=dt*60*rainAmount;
    while(splashAcc>=1){
      splashAcc--;
      const s=splashes[splashCursor++%SPLASH_MAX],a=Math.random()*6.283,r=Math.sqrt(Math.random())*28;
      s.x=vehicle.position.x+Math.cos(a)*r; s.z=vehicle.position.z+Math.sin(a)*r; s.y=0.12; s.age=0; s.life=0.3+Math.random()*0.2;
    }
  }
  for(let i=0;i<SPLASH_MAX;i++){
    const s=splashes[i]; s.age+=dt;
    const t=Math.min(1,s.age/s.life), alive=s.age<s.life;
    _sS.setScalar(alive?0.12+t*0.8:0.0001);
    _sM.compose(_sP.set(s.x,s.y,s.z),_sQ,_sS);
    splashMesh.setMatrixAt(i,_sM);
    splashMesh.setColorAt(i,_sC.setScalar(alive?0.6*(1-t):0));
  }
  splashMesh.instanceMatrix.needsUpdate=true; splashMesh.instanceColor.needsUpdate=true;
}
const TIRE_WATER_SPRAY_CAPACITY = 220;
const tireWaterSpray = Array.from({ length: TIRE_WATER_SPRAY_CAPACITY }, () => ({
  position: new THREE.Vector3(), velocity: new THREE.Vector3(), life: 0, maxLife: 1, size: 0.1
}));
const tireWaterDropMesh = new THREE.InstancedMesh(
  new THREE.IcosahedronGeometry(0.14, 0),
  new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.78, depthWrite: false }),
  TIRE_WATER_SPRAY_CAPACITY
);
tireWaterDropMesh.frustumCulled = false;
tireWaterDropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
tireWaterDropMesh.visible = false;
scene.add(tireWaterDropMesh);
let tireWaterSprayCursor = 0;
const tireWaterForward = new THREE.Vector3();
const tireWaterSide = new THREE.Vector3();
const tireWaterWheelPosition = new THREE.Vector3();
const tireWaterDropMatrix = new THREE.Matrix4();
const tireWaterDropPosition = new THREE.Vector3();
const tireWaterDropScale = new THREE.Vector3();
const tireWaterDropEuler = new THREE.Euler();
const tireWaterDropQuaternion = new THREE.Quaternion();
const tireWaterDropColor = new THREE.Color();
const tireWaterRandomKick = new THREE.Vector3();
function spawnTireWaterDroplet(wheel, speed, massFactor, surfaceY, sprayFactor) {
  const particle = tireWaterSpray[tireWaterSprayCursor++ % TIRE_WATER_SPRAY_CAPACITY];
  wheel.getWorldPosition(tireWaterWheelPosition);
  particle.position.set(tireWaterWheelPosition.x, Math.max(surfaceY + 0.06, tireWaterWheelPosition.y - 0.12), tireWaterWheelPosition.z);
  tireWaterSide.set(tireWaterWheelPosition.x - vehicle.position.x, 0, tireWaterWheelPosition.z - vehicle.position.z);
  if (tireWaterSide.lengthSq() < 0.001) tireWaterSide.set(1, 0, 0);
  tireWaterSide.normalize();
  particle.velocity.copy(tireWaterForward).multiplyScalar(-speed * THREE.MathUtils.randFloat(0.18, 0.38))
    .addScaledVector(tireWaterSide, (THREE.MathUtils.randFloat(1.2, 5.5) + speed * 0.035) * sprayFactor)
    .add(tireWaterRandomKick.set(THREE.MathUtils.randFloatSpread(2) * sprayFactor, (speed * 0.075 * massFactor + THREE.MathUtils.randFloat(0.5, 2.2)) * sprayFactor, THREE.MathUtils.randFloatSpread(2) * sprayFactor));
  particle.life = particle.maxLife = THREE.MathUtils.randFloat(0.4, 0.9 + 0.35 * sprayFactor);
  particle.size = THREE.MathUtils.randFloat(0.55, 1.1) * (0.7 + speed * 0.012) * (0.78 + massFactor * 0.18) * sprayFactor;
  tireWaterDropMesh.visible = true;
}
function updateTireWaterSpray(dt) {
  const speed = Math.abs(vehicle.velocity);
  const vx = vehicle.position.x, vz = vehicle.position.z;
  const mayHaveWater = groundWetness > 0.08
    || terrainDistanceToRiver(vx, vz) < RIVER_HALF_WIDTH + 8
    || Math.hypot((vx - LAKE.centerX) / LAKE.radiusX, (vz - LAKE.centerZ) / LAKE.radiusZ) < 1.1;
  if (!tireWaterDropMesh.visible && !mayHaveWater) return;
  const grounded = vehicle.position.y <= getDrivingSurfaceY(vx, vz, vehicle.position.y) + 1.0;
  tireWaterForward.set(Math.sin(vehicle.heading), 0, Math.cos(vehicle.heading));
  const massFactor = THREE.MathUtils.clamp(Math.sqrt((VEHICLE_TIERS[currentTierIndex]?.weight || 5) / 5), 0.65, 1.8);
  let active = false;
  if (grounded && speed > 3) {
    for (const wheel of vehicleWheels) {
      let node = wheel, visible = true;
      while (node && node !== vehicleGroup) {
        if (!node.visible) { visible = false; break; }
        node = node.parent;
      }
      if (!visible || node !== vehicleGroup) continue;
      wheel.getWorldPosition(tireWaterWheelPosition);
      const wx = tireWaterWheelPosition.x, wz = tireWaterWheelPosition.z;
      const inWater = isRiverOrLakeAt(wx, wz);
      const onMainBridge = Math.abs(wz - RIVER_BRIDGE.z) < RIVER_BRIDGE.width / 2 + 2
        && wx >= RIVER_BRIDGE.startX && wx <= RIVER_BRIDGE.endX;
      const onBridge = northRiverBridgeSurfaceAt(wx, wz) !== null || onMainBridge;
      if (inWater && !onBridge) {
        // A larger plume from actual wheel-in-water contact.
        wheel.userData.waterSprayFactor = 1;
        wheel.userData.waterSpraySurface = RIVER_WATER_Y;
        wheel.userData.waterSprayRate = 0.5 + speed * 0.14 * massFactor;
      } else if (groundWetness > 0.08) {
        const wetness = THREE.MathUtils.smoothstep(groundWetness, 0.08, 0.8);
        wheel.userData.waterSprayFactor = 0.18 + wetness * 0.48;
        wheel.userData.waterSpraySurface = getDrivingSurfaceY(wx, wz, vehicle.position.y);
        wheel.userData.waterSprayRate = (0.25 + speed * 0.075 * massFactor) * wetness;
      } else {
        wheel.userData.waterSprayAccumulator = 0;
        continue;
      }
      wheel.userData.waterSprayAccumulator = (wheel.userData.waterSprayAccumulator || 0) + wheel.userData.waterSprayRate * dt;
      while (wheel.userData.waterSprayAccumulator >= 1) {
        wheel.userData.waterSprayAccumulator -= 1;
        spawnTireWaterDroplet(wheel, speed, massFactor, wheel.userData.waterSpraySurface, wheel.userData.waterSprayFactor);
      }
    }
  }
  for (let i = 0; i < TIRE_WATER_SPRAY_CAPACITY; i++) {
    const particle = tireWaterSpray[i];
    if (particle.life > 0) {
      particle.life -= dt;
      particle.velocity.y -= 9.8 * dt;
      particle.position.addScaledVector(particle.velocity, dt);
      const fade = THREE.MathUtils.clamp(particle.life / particle.maxLife, 0, 1);
      const scale = Math.max(0.0001, particle.size * fade);
      tireWaterDropPosition.copy(particle.position);
      tireWaterDropScale.set(scale * 0.8, scale * 1.35, scale * 0.8);
      tireWaterDropEuler.set(particle.velocity.z * 0.025, 0, -particle.velocity.x * 0.025);
      tireWaterDropMatrix.compose(tireWaterDropPosition, tireWaterDropQuaternion.setFromEuler(tireWaterDropEuler), tireWaterDropScale);
      tireWaterDropMesh.setMatrixAt(i, tireWaterDropMatrix);
      tireWaterDropMesh.setColorAt(i, tireWaterDropColor.setRGB(0.55 + 0.35 * fade, 0.72 + 0.25 * fade, 0.82 + 0.18 * fade));
      active = true;
    } else {
      tireWaterDropScale.setScalar(0.0001);
      tireWaterDropMatrix.compose(tireWaterDropPosition.set(0, -1000, 0), tireWaterDropQuaternion.identity(), tireWaterDropScale);
      tireWaterDropMesh.setMatrixAt(i, tireWaterDropMatrix);
      tireWaterDropMesh.setColorAt(i, tireWaterDropColor.setRGB(0, 0, 0));
    }
  }
  tireWaterDropMesh.visible = active;
  tireWaterDropMesh.instanceMatrix.needsUpdate = true;
  if (tireWaterDropMesh.instanceColor) tireWaterDropMesh.instanceColor.needsUpdate = true;
}
function getWindowRainIntensity() {
  const localRain = THREE.MathUtils.clamp(localStorm.sample().rain, 0, 1);
  const remoteWeather = networkSystem.getRemoteWeather();
  const raining = remoteWeather?.raining === true
    || rainWanted
    || localRain > 0.01
    || rainAmount > 0.01;
  if (!raining) return 0;
  return THREE.MathUtils.clamp(Math.max(rainAmount, localRain * rainAmount), 0, 1);
}
const _dustWind = new THREE.Vector3(), _dustRight = new THREE.Vector3();
const _dustState = { intensity: 0, wind: 1 };
function getTornadoDustState() {
  let best = 0, bestT = null;
  const p = vehicle.position;
  for (const t of tornadoes) {
    const d = Math.hypot(p.x - t.group.position.x, p.z - t.group.position.z);
    const reach = t.outerRadius * 1.5;
    if (d >= reach) continue;
    const size = t.evolutionSize ?? t.class.size;
    const k = (1 - THREE.MathUtils.smoothstep(d, t.dangerRadius * 0.5, reach))
      * (t.lifecycleStrength ?? 1)
      * THREE.MathUtils.clamp(0.35 + size * 0.2, 0.4, 1);
    if (k > best) { best = k; bestT = t; }
  }
  _dustState.intensity = best;
  if (bestT) {
    const dx = p.x - bestT.group.position.x;
    const dz = p.z - bestT.group.position.z;
    const distance = Math.hypot(dx, dz) || 1;
    const radialX = dx / distance;
    const radialZ = dz / distance;
    const spinDirection = bestT.spinDirection ?? 1;
    _dustWind.set(-radialZ * spinDirection, 0, radialX * spinDirection);
    _dustRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const speed = Math.hypot(_dustWind.x, _dustWind.z) || 1;
    _dustState.wind = (_dustWind.x * _dustRight.x + _dustWind.z * _dustRight.z) / speed;
  }
  return _dustState;
}
function createLightningBolt(origin, size) {
  const points = [];
  const segments = 7;
  const boltHeight = size * 5;
  let current = origin.clone();
  points.push(current.clone());
  for (let i = 1; i <= segments; i++) {
    current = current.clone().add(new THREE.Vector3(THREE.MathUtils.randFloatSpread(size * 0.7), -boltHeight / segments, THREE.MathUtils.randFloatSpread(size * 0.7)));
    points.push(current);
  }
  const bolt = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, Math.max(0.07, size * 0.018), 5, false), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthTest: false }));
  bolt.renderOrder = 10;
  scene.add(bolt);
  lightningStrikes.push({ bolt, life: 0.65, maxLife: 0.65, origin: points[points.length - 1].clone() });
}
function createGroundDebris(position, size) {
  const count = THREE.MathUtils.clamp(Math.round(size * 3), 3, 12);
  for (let i = 0; i < count; i++) {
    const debris = new THREE.Mesh(new THREE.IcosahedronGeometry(THREE.MathUtils.randFloat(0.08, 0.22) * size, 0), new THREE.MeshStandardMaterial({ color: 0x4c5147, roughness: 1 }));
    debris.position.copy(position);
    debris.position.y = 0.15;
    debris.userData.velocity = new THREE.Vector3(THREE.MathUtils.randFloatSpread(size * 2.2), THREE.MathUtils.randFloat(size * 1.3, size * 2.8), THREE.MathUtils.randFloatSpread(size * 2.2));
    debris.userData.spin = new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8);
    scene.add(debris);
    groundDebris.push({ mesh: debris, life: 1.4 });
  }
}
function spawnLightning(gx,gz,size){
  const dist=Math.hypot(gx-vehicle.position.x,gz-vehicle.position.z);
  const near=THREE.MathUtils.clamp(1-dist/1800,0,1);
  if(dist<1600){
    const s=size*THREE.MathUtils.clamp(dist/60,1,16);
    createLightningBolt(new THREE.Vector3(gx,s*5,gz),s);
  }
  const flash=0.04+0.96*near*near;                 // far strikes: faint flicker, near: full flash
  lightningFlash=Math.max(lightningFlash,flash);
  setTimeout(()=>{lightningFlash=Math.max(lightningFlash,0.7*flash);},90);
  if(audioUnlocked){
    setTimeout(()=>{
      playTornadoAlertAudio(
        thunderAudioSources[Math.floor(Math.random()*thunderAudioSources.length)],
        THREE.MathUtils.lerp(0.85,0.08,THREE.MathUtils.clamp(dist/2000,0,1))
      );
    },dist/343*1000);
  }
}
function triggerThunder(){
  const a=Math.random()*Math.PI*2,d=THREE.MathUtils.randFloat(12,32);
  spawnLightning(vehicle.position.x+Math.cos(a)*d,vehicle.position.z+Math.sin(a)*d,THREE.MathUtils.randFloat(5,9));
  thunderTimer=THREE.MathUtils.randFloat(10,40)/1.2;
}
const SKY_KEYS = [
  { h: 0,    z: 0x030303, m: 0x050505, o: 0x0a0a0b },
  { h: 4,    z: 0x040405, m: 0x0a0a0c, o: 0x151517 },
  { h: 5,    z: 0x0a0a10, m: 0x2e2630, o: 0x6a4a4e },
  { h: 5.75, z: 0x1f2f66, m: 0xb45a7a, o: 0xff7a45 }, // dawn: pink + orange/red
  { h: 6.5,  z: 0x3a6fc0, m: 0xe89a9a, o: 0xffc27a }, // sunrise: soft pink, gold
  { h: 8,    z: 0x3f7fd6, m: 0x8fbdea, o: 0xcfe4f2 }, // morning blue
  { h: 12,   z: 0x2a6fd0, m: 0x6fb0f0, o: 0xb5d8f5 }, // noon sky blue
  { h: 16,   z: 0x3670c4, m: 0x7fb0e0, o: 0xd6e2ea }, // afternoon
  { h: 17.5, z: 0x3a5fa8, m: 0xd9a08a, o: 0xffc36b }, // golden hour
  { h: 18.25,z: 0x2b3a82, m: 0xd0507a, o: 0xff5a2e }, // sunset: red + pink
  { h: 19,   z: 0x1a2260, m: 0x7a3a7a, o: 0xd9603f }, // dusk: purple + red-orange
  { h: 19.75,z: 0x0a0a0d, m: 0x1e1a22, o: 0x4a3a42 },
  { h: 21,   z: 0x030304, m: 0x060607, o: 0x0c0c0e },
  { h: 24,   z: 0x030303, m: 0x050505, o: 0x0a0a0b }
];
const skyZenith = new THREE.Color();
const skyMid = new THREE.Color();
const skyHorizon = new THREE.Color();
const _kA = new THREE.Color(), _kB = new THREE.Color();
const daySkyColorTarget = new THREE.Color(originalHemiSky);
const dayGroundColorTarget = new THREE.Color(originalHemiGround);
const sunMeshNightColor = new THREE.Color(0xfff2c0);
const moonLightColor = new THREE.Color(0xe8ecff);
const clockEl = document.getElementById('clockValue');
let lastClockText = '';
const SKY_N = SKY_KEYS.length - 1;               // last key (24h) duplicates key 0
const SKY_KEY_RGB = SKY_KEYS.map(k => ({
  z: new THREE.Color(k.z).toArray(),
  m: new THREE.Color(k.m).toArray(),
  o: new THREE.Color(k.o).toArray()
}));
function skyKey(i) {                              // ring access, time shifted by whole days
  const w = Math.floor(i / SKY_N), k = ((i % SKY_N) + SKY_N) % SKY_N;
  return { h: SKY_KEYS[k].h + w * 24, rgb: SKY_KEY_RGB[k] };
}
// keep tangent from creating overshoot (Fritsch–Carlson style)
function limitTangent(m, d) {
  if (d === 0 || m * d <= 0) return 0;
  return Math.sign(d) * Math.min(Math.abs(m), 3 * Math.abs(d));
}
function sampleSkyColors(hour) {
  let i = 0;
  while (i < SKY_N - 1 && hour >= SKY_KEYS[i + 1].h) i++;
  const p0 = skyKey(i - 1), p1 = skyKey(i), p2 = skyKey(i + 1), p3 = skyKey(i + 2);
  const span = p2.h - p1.h, t = (hour - p1.h) / span, t2 = t * t, t3 = t2 * t;
  const h00 = 2*t3 - 3*t2 + 1, h10 = t3 - 2*t2 + t, h01 = -2*t3 + 3*t2, h11 = t3 - t2;
  for (const [key, out] of [['z', skyZenith], ['m', skyMid], ['o', skyHorizon]]) {
    const v = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const a = p1.rgb[key][c], b = p2.rgb[key][c], d = b - a;
      const m1 = limitTangent((b - p0.rgb[key][c]) / (p2.h - p0.h) * span, d);
      const m2 = limitTangent((p3.rgb[key][c] - a) / (p3.h - p1.h) * span, d);
      v[c] = THREE.MathUtils.clamp(h00*a + h10*m1 + h01*b + h11*m2, 0, 1);
    }
    out.setRGB(v[0], v[1], v[2]);
  }
}
function updateDayNightCycle(dt){
  const sharedWorldSeconds = (Date.now() + serverClockOffsetMs) / 1000;
  dayTimeHours = (10 + (sharedWorldSeconds % DAY_LENGTH_SECONDS) * (24 / DAY_LENGTH_SECONDS)) % 24;
  const angle=((dayTimeHours-6)/24)*Math.PI*2;
  const sunHeight = Math.sin(angle);
  // smooth ReLU instead of clamp(sin,0,1): no kink at sunrise/sunset
  const softRelu = (x, k) => 0.5 * (x + Math.sqrt(x * x + k * k));
  const dayFactor = THREE.MathUtils.clamp(softRelu(sunHeight, 0.07), 0, 1);

  const eveningWindow = THREE.MathUtils.smoothstep(dayTimeHours, 15.5, 16.5) * (1 - THREE.MathUtils.smoothstep(dayTimeHours, 16.5, 18.0));
  // gaussian bump instead of the |x| cusp, soft-union with the evening window
  const twilightFactor = Math.exp(-((sunHeight / 0.36) ** 2));
  enhancedTwilight = 1 - (1 - twilightFactor) * (1 - eveningWindow * 0.55);
  sun.color.copy(daySunColor).lerp(duskSunColor,enhancedTwilight).lerp(nightSunColor,1-dayFactor);
  const SUN_HEIGHT=440;
  _sunOff.set(Math.cos(angle)*SUN_ORBIT_RADIUS, sunHeight*SUN_HEIGHT, 40).setLength(150);
  // Keep the shadow camera centre aligned to its texel grid to reduce crawl
  // as the player moves through the world.
  const shadowTexel = SUN_SHADOW_CAMERA_SIZE / sun.shadow.mapSize.x;
  const shadowSnap = value => Math.round(value / shadowTexel) * shadowTexel;
  const shadowX = shadowSnap(vehicle.position.x), shadowZ = shadowSnap(vehicle.position.z);
  sun.target.position.set(shadowX, 0, shadowZ);
  sun.position.set(shadowX, 0, shadowZ).add(_sunOff);
  sun.target.updateMatrixWorld();
  sun.intensity=THREE.MathUtils.lerp(0.05,2.2,dayFactor);
  rimLight.intensity = THREE.MathUtils.lerp(0.05, 1, dayFactor);
  sunMesh.material.color.setHex(0xff7a30).lerp(sunMeshNightColor,THREE.MathUtils.clamp(sunHeight*2.5,0,1));
  moonMesh.material.color.copy(moonLightColor);
  hemiSkyColor.copy(nightHemiSky).lerp(daySkyColorTarget,dayFactor).lerp(duskHemiSky,enhancedTwilight*0.5);
  hemiGroundColor.copy(nightHemiGround).lerp(dayGroundColorTarget,dayFactor);
  hemiTargetIntensity=THREE.MathUtils.lerp(0.14,0.56,dayFactor);
  ambientLight.intensity=THREE.MathUtils.lerp(0.05,0.16,dayFactor);
  nightFactor = 1 - THREE.MathUtils.smoothstep(dayFactor, 0, 0.74);
  scene.environmentIntensity = THREE.MathUtils.lerp(0.15, 0.8, 1 - nightFactor) * (1 - supFog * 0.5);
  lampGlowMaterial.emissiveIntensity=THREE.MathUtils.lerp(0.35,3.5,nightFactor);
  litWindowMaterial.emissiveIntensity=THREE.MathUtils.lerp(0,0.45,nightFactor);
  sampleSkyColors(dayTimeHours);
  sunsetSkyUniforms.uZenith.value.copy(skyZenith);
  sunsetSkyUniforms.uMid.value.copy(skyMid);
  sunsetSkyUniforms.uHorizon.value.copy(skyHorizon);
  sunsetSkyUniforms.uSunDir.value.set(Math.cos(angle),sunHeight*0.8,0.1).normalize();
  sunsetSkyUniforms.uGlow.value=enhancedTwilight;
  sunsetSkyUniforms.uNight.value = 1 - THREE.MathUtils.smoothstep(sunHeight, -0.2, 0.2);
  daySkyColor.copy(skyHorizon);
  stars.position.copy(vehicle.position);
  stars.material.opacity = (1 - THREE.MathUtils.smoothstep(dayFactor, 0, 0.667)) * (1 - supCover);

  // same direction the sky shader uses for its sun glow, so they line up
  _celestialDir.set(Math.cos(angle), sunHeight*0.8, 0.1).normalize();

  sunMesh.position.copy(camera.position).addScaledVector(_celestialDir, CELESTIAL_RADIUS);
  sunMesh.visible = _celestialDir.y > -0.05;
  sunGlare.position.copy(sunMesh.position);
  sunGlare.visible = sunMesh.visible;
  sunGlare.scale.setScalar(THREE.MathUtils.lerp(105, 135, enhancedTwilight));

  moonMesh.position.copy(camera.position).addScaledVector(_celestialDir, -CELESTIAL_RADIUS);
  moonMesh.visible = -_celestialDir.y > -0.05;
  moonLight.position.copy(_celestialDir).multiplyScalar(-100);
  moonLight.intensity = 0.45 * THREE.MathUtils.smoothstep(-_celestialDir.y, -0.05, 0.25) * nightFactor * (1 - supCover * 0.5);

  if(clockEl){
    const h=Math.floor(dayTimeHours);
    const m=Math.floor((dayTimeHours-h)*60);
    const ampm=h>=12?'PM':'AM';
    let displayHour=h%12;
    if(displayHour===0)displayHour=12;
    const clockText=`${displayHour}:${m<10?'0':''}${m}${ampm}`;
    if(clockText!==lastClockText){clockEl.textContent=clockText;lastClockText=clockText;}
  }
}
let groundWetness = 0;
const wetUniforms = { uWet: { value: 0 }, ...wetFootprintUniforms };
function applyWetShader(material, o = {}) {
  const darken = (o.darken ?? 0.28).toFixed(3), rough = (o.rough ?? 0.05).toFixed(3), metal = (o.metal ?? 0.55).toFixed(3);
  const scale = o.scale ?? 0.045;
  const wr = (o.wetRough ?? 0.14).toFixed(3);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWet = wetUniforms.uWet;
    shader.uniforms.uWetMap = wetUniforms.uWetMap;
    shader.uniforms.uWetMapBounds = wetUniforms.uWetMapBounds;
    shader.uniforms.uPuddleScale = { value: scale };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWetXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWetXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vWetXZ;
uniform float uWet;
uniform float uPuddleScale;
${WET_FIELD_GLSL}
float wHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(wHash(i), wHash(i+vec2(1.0,0.0)), f.x), mix(wHash(i+vec2(0.0,1.0)), wHash(i+vec2(1.0,1.0)), f.x), f.y); }
float puddleMask(vec2 p, float wet){ ${IS_MOBILE ? 'float n = wNoise(p*uPuddleScale);' : 'float n = wNoise(p*uPuddleScale)*0.65 + wNoise(p*uPuddleScale*2.7)*0.35;'}
  return smoothstep(0.5, 0.68, n) * smoothstep(0.0, 0.6, wet); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float localWet = stormWetAt(vWetXZ);
float wetPud = puddleMask(vWetXZ, localWet);
diffuseColor.rgb *= 1.0 - localWet * 0.18 - wetPud * ${darken};`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, mix(roughnessFactor, ${wr}, localWet * 0.7), 0.7);
roughnessFactor = mix(roughnessFactor, ${rough}, wetPud);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, ${metal}, wetPud);`);
  };
  material.customProgramCacheKey = () => 'wet' + darken + rough + metal + scale + wr;
  material.needsUpdate = true;
}
applyWetShader(roadMaterial, { darken: 0.3, rough: 0.05, metal: 0.55, scale: 0.06 });
applyWetShader(groundMaterial, { darken: 0.15, rough: 0.3, metal: 0.0, scale: 0.06, wetRough: 0.45 });
for (const material of roadKit.materials) applyWetShader(material, { darken: 0.3, rough: 0.05, metal: 0.55, scale: 0.06 });
terrain.installGroundShader();

const wetEnvScene = new THREE.Scene();
const wetEnvSky = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), sunsetSkyMaterial); // shares the live sky uniforms
wetEnvSky.frustumCulled = false;
wetEnvScene.add(wetEnvSky);
const wetPMREM = new THREE.PMREMGenerator(renderer);
let wetEnvTarget = null, wetMapTimer = 0;
let wetMapJob = null;
const WET_MAP_ROWS_PER_FRAME = Math.ceil(WET_MAP_SIZE / 8);
const wetTrailPoints = [], wetCellLastPositions = new Map();
const wetMaterials = () => [roadMaterial, groundMaterial, ...roadKit.materials];
function setWetEnv(texture) {
  for (const material of wetMaterials()) material.envMap = texture;
}
let skyEnvTimer = 0;
function refreshSkyEnvironment() {
  const next = wetPMREM.fromScene(wetEnvScene, 0, 1, 100);
  const old = wetEnvTarget;
  wetEnvTarget = next;
  scene.environment = next.texture;     // vehicles, buildings, everything with no envMap of its own
  setWetEnv(next.texture);              // keeps road/ground wet reflections in sync
  old?.dispose();
}
function primeWetEnv() {
  if (wetEnvTarget) return;
  refreshSkyEnvironment();
  for (const material of wetMaterials()) material.envMapIntensity = material === groundMaterial ? 0.25 : 0.65;
}
function updateWetGround(dt) {
  waterUniforms.uTime.value += dt;
  if (rainAmount > groundWetness) groundWetness = Math.min(rainAmount, groundWetness + dt * 0.3);
  else groundWetness = Math.max(rainAmount, groundWetness - dt * 0.012);
  const w = groundWetness;
  wetUniforms.uWet.value = w;
  const cells = localStorm.getCells();
  const seen = new Set();
  const activeWetCells = [];
  for (let i = 0; i < Math.min(cells.length, WET_CELL_MAX); i++) {
    const cell = cells[i];
    if (!(cell.radius > 0) || !(cell.intensity > 0.02)) continue;
    activeWetCells.push({ x: cell.x, z: cell.z, radius: cell.radius * 0.95, strength: cell.intensity });
    const key = cell.id ?? cell.tornadoRef ?? i;
    seen.add(key);
    const prev = wetCellLastPositions.get(key);
    if (!prev || Math.hypot(cell.x - prev.x, cell.z - prev.z) >= Math.max(70, cell.radius * 0.12)) {
      wetTrailPoints.push({ x: cell.x, z: cell.z, radius: Math.max(90, cell.radius * 0.38), strength: cell.intensity, age: 0 });
      wetCellLastPositions.set(key, { x: cell.x, z: cell.z });
    }
  }
  for (const key of wetCellLastPositions.keys()) if (!seen.has(key)) wetCellLastPositions.delete(key);
  for (let i = wetTrailPoints.length - 1; i >= 0; i--) {
    wetTrailPoints[i].age += dt;
    if (wetTrailPoints[i].age >= 300) wetTrailPoints.splice(i, 1);
  }
  while (wetTrailPoints.length > WET_TRAIL_MAX) wetTrailPoints.shift();
  // The wet map is rebuilt in slices (a few rows per frame). Doing all rows at once cost
  // ~30 ms, i.e. a dropped frame or two every refresh while storms were active.
  if (!wetMapJob) {
    wetMapTimer += dt;
    if (wetMapTimer < (IS_MOBILE ? 1.0 : 0.5)) return;
    wetMapTimer = 0;
    if (!activeWetCells.length && !wetTrailPoints.length) {
      if (wetMapPixels.some(v => v)) { wetMapPixels.fill(0); wetMapTexture.needsUpdate = true; }
      return;
    }
    wetMapJob = {
      row: 0,
      cells: activeWetCells.map(c => ({ x: c.x, z: c.z, inner: c.radius * 0.2, inv: 1 / (c.radius * 0.8), s: c.strength })),
      trails: wetTrailPoints.map(p => ({ x: p.x, z: p.z, inner: p.radius * 0.35, inv: 1 / (p.radius * 0.65), s: p.strength * (1 - p.age / 300) })),
    };
  }
  const job = wetMapJob;
  const minX = WORLD_BOUNDS.minX, minZ = WORLD_BOUNDS.minZ;
  const spanX = WORLD_BOUNDS.maxX - minX, spanZ = WORLD_BOUNDS.maxZ - minZ;
  const lastRow = Math.min(WET_MAP_SIZE, job.row + WET_MAP_ROWS_PER_FRAME);
  for (let y = job.row; y < lastRow; y++) for (let x = 0; x < WET_MAP_SIZE; x++) {
    const px = minX + (x / (WET_MAP_SIZE - 1)) * spanX;
    const pz = minZ + (y / (WET_MAP_SIZE - 1)) * spanZ;
    let wet = 0;
    for (let i = 0; i < job.cells.length; i++) {
      const c = job.cells[i], dx = px - c.x, dz = pz - c.z;
      let t = (Math.sqrt(dx * dx + dz * dz) - c.inner) * c.inv;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      wet = 1 - (1 - wet) * (1 - (1 - t * t * (3 - 2 * t)) * c.s);
    }
    for (let i = 0; i < job.trails.length; i++) {
      const c = job.trails[i], dx = px - c.x, dz = pz - c.z;
      let t = (Math.sqrt(dx * dx + dz * dz) - c.inner) * c.inv;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      wet = 1 - (1 - wet) * (1 - (1 - t * t * (3 - 2 * t)) * c.s);
    }
    wetMapPixels[y * WET_MAP_SIZE + x] = Math.round((wet < 0 ? 0 : wet > 1 ? 1 : wet) * 255);
  }
  job.row = lastRow;
  if (job.row >= WET_MAP_SIZE) { wetMapJob = null; wetMapTexture.needsUpdate = true; }
}
let supFog = 0;
let supCover = 0;
let hpRain = 0;
let hpTornadoFog = 0;
const HP_TORNADO_FOG_RADIUS = 1800;
const _supFogGrey = new THREE.Color(0x6d767d);
const NO_FOG_FAR = 1e6;

// Minimum screen fog level (independent of weather / storms).
// Makes the screen slightly whitish, similar to HP Tornado's fog effect.
// Editable at runtime:  window.baseFogLevel = 0.25   (0 = none, 1 = solid white)
window.baseFogLevel = 0.1;

function updateWeather(dt) {
  if(!networkSystem.isConnected()&&rainStormAmount>0.5)
    {thunderTimer-=dt;if(thunderTimer<=0)triggerThunder();}  
  updateTornadoAudio(dt);
  
  const vis = 1 - Math.max(rainStormAmount * 0.45, supFog * 0.65, supCover * 0.9);
  sunMesh.material.transparent = moonMesh.material.transparent = true;
  sunMesh.material.opacity = moonMesh.material.opacity = vis;
  sunGlare.material.opacity = vis * (0.3 + enhancedTwilight * 0.12) * (1 - nightFactor * 0.55);
  updateSunsetSky(dt);  
  const stormBlend=Math.max(rainAmount,rainStormAmount*0.7);
  scene.fog.color.lerpColors(daySkyColor,stormSkyColor,stormBlend);
  // Keep the foreground clear while adding a subtle atmospheric haze to the
  // distant landscape. Storm fog still takes over progressively at close range.
  scene.fog.near = THREE.MathUtils.lerp(190, 80, stormBlend);
  scene.fog.far  = THREE.MathUtils.lerp(1050, 360, stormBlend);
  let supTarget = 0, hpTarget = 0, hpFogTarget = 0, supCoverTarget = 0;
  const px = vehicle.position.x, pz = vehicle.position.z;
  for (const c of localStorm.getCells()) {
    const d = Math.hypot(px - c.x, pz - c.z);
    const R = c.radius;
    // full fog from the cell centre out to ~0.5R, fading to nothing by ~1.7R
    const k = 1 - THREE.MathUtils.smoothstep(d, R * 0.5, R * 1.7);
    supCoverTarget = Math.max(supCoverTarget, (1 - THREE.MathUtils.smoothstep(d, R * 1.6, R * 3.2)) * Math.min(1, c.intensity * 2));
    supTarget = Math.max(supTarget, k * c.intensity * (c.hasTornado ? 1 : 0.5));

    const t = c.tornadoId && tornadoes.find(t => t.serverId === c.tornadoId);
    if (t?.appearanceType === 'hp') {
      const tornadoDistance = Math.hypot(px - t.group.position.x, pz - t.group.position.z);
      const fogRadius = Math.min(HP_TORNADO_FOG_RADIUS, R * 0.9);
      const hpFogFalloff = 1 - THREE.MathUtils.smoothstep(tornadoDistance, fogRadius * 0.55, fogRadius);
      hpFogTarget = Math.max(hpFogTarget, hpFogFalloff * c.intensity);
      hpTarget = Math.max(hpTarget, (1 - THREE.MathUtils.smoothstep(d, R * 0.4, R * 1.4)) * c.intensity);
    }
  }
  supTarget = Math.min(0.65, supTarget * 0.65 * (1 + 0.25 * hpTarget));   // soften supercell fog, with HP cells slightly foggier
  hpRain += (hpTarget - hpRain) * (1 - Math.exp(-0.3 * dt));
  hpTornadoFog += (hpFogTarget - hpTornadoFog) * (1 - Math.exp(-(hpFogTarget > hpTornadoFog ? 0.7 : 0.35) * dt));
  supFog += (supTarget - supFog) * (1 - Math.exp(-(supTarget > supFog ? 0.25 : 0.15) * dt));
  supCover += (supCoverTarget - supCover) * (1 - Math.exp(-0.5 * dt));
  sunsetSkyUniforms.uSup.value = supFog;

  // darker grey so fog matches the dim storm lighting, and a longer, softer ramp
  _supFogGrey.setHex(0x454d53).multiplyScalar(THREE.MathUtils.lerp(1, 0.15, nightFactor));
  const sceneFogAmount = hpTornadoFog * 0.9;   // HP tornado fog only
  scene.fog.color.lerp(_supFogGrey, sceneFogAmount * 0.55);
  const hpFogNear = THREE.MathUtils.lerp(scene.fog.near, 30, sceneFogAmount);
  const hpFogFar  = THREE.MathUtils.lerp(scene.fog.far, 140, sceneFogAmount);
  const hpFogMix  = THREE.MathUtils.smoothstep(sceneFogAmount, 0, 0.4);
  scene.fog.near = hpFogNear;
  // blend in 1/far space so fog fades in smoothly from "none" to the HP look
  scene.fog.far = 1 / THREE.MathUtils.lerp(1 / NO_FOG_FAR, 1 / hpFogFar, hpFogMix);

  sun.intensity *= 1 - supFog * 0.4;        // gentler light dimming through supercell fog
  hemiTargetIntensity *= 1 - supFog * 0.15;

  tornadoFog.uFogColor.value.copy(scene.fog.color);
  tornadoFog.uFogAmt.value = sceneFogAmount;
  tornadoFog.uFogNear.value = THREE.MathUtils.lerp(350, 80, sceneFogAmount);
  tornadoFog.uFogFar.value  = THREE.MathUtils.lerp(1800, 500, sceneFogAmount);

  updateWetGround(dt);
  roofMaterial.roughness = THREE.MathUtils.lerp(1, 0.55, rainAmount);
  bodyMat.roughness = THREE.MathUtils.lerp(0.34, 0.16, rainAmount);
  lightningLight.intensity = Math.max(0, lightningLight.intensity - dt * 38);
  lightningFlash = Math.max(0, lightningFlash - dt * 4.5);
  rainStormUniforms.uFlash.value=lightningFlash; 
  sunsetSkyUniforms.uFlash.value=lightningFlash;
  hemiFlash = Math.max(0, hemiFlash - dt * 8);
  if (hemiFlash <= 0) {
    hemiLight.color.copy(hemiSkyColor);
    hemiLight.groundColor.copy(hemiGroundColor);
  }
  hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, hemiTargetIntensity, Math.min(1, dt * 8));
  const targetExposure = THREE.MathUtils.lerp(1.3, 1.15, THREE.MathUtils.clamp(Math.sin(((dayTimeHours - 6) / 24) * Math.PI * 2), 0, 1))
    * (1 - supFog * 0.12);
  adaptedExposure += (targetExposure - adaptedExposure) * (1 - Math.exp(-1.2 * dt));
  renderer.toneMappingExposure = adaptedExposure + lightningFlash * 2.5;
  sun.shadow.radius = THREE.MathUtils.lerp(3, 7, Math.max(supCover, rainStormAmount));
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
    velocity.addScaledVector(_gravity, dt);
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
  if (devEventSystem.isActive()) {
  devEventSystem.applyWeatherOverride();
}
}
const DOM2_VEHICLE_TIER = {
  name: 'DOM2', cost: 27500, speed: 50, acceleration: 30, coast: 0.65, brake: 50, weight: 10, resistance: 153, turn: 1.8,
  radarRange: 300, probeCapacity: 0, color: 0x521d28, maxHealth: 100,
  fuelCapacity: 9000, fuelConsumption: 1.25, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 0.9
};
const VEHICLE_TIERS = [
  { name: 'Sedan', cost: 0, speed: 70, acceleration: 30, coast: 0.8, brake: 40, weight: 3.5, resistance: 0, turn: 2.2, radarRange: 250, probeCapacity: 1, color: 0x996633, fuelCapacity: 3000, fuelConsumption: 1.0, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 1.0  },
  { name: 'Probe-Truck', cost: 7500, speed: 60, acceleration: 40, coast: 0.7, brake: 50, weight: 5, resistance: 15, turn: 2, radarRange: 250, probeCapacity: 5, color: 0x496b52, fuelCapacity: 5000, fuelConsumption: 1, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 1.0 },
  DOM2_VEHICLE_TIER,
  { name: 'TIV-1', cost: 25000, speed: 45, acceleration: 40, coast: 0.6, brake: 50, weight: 14, resistance: 129, turn: 1.7, radarRange: 400, probeCapacity: 0, color: 0x555555, fuelCapacity: 8000, fuelConsumption: 1.25, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 1.0  },
  { name: 'TIV-2', cost: 65000, speed: 50, acceleration: 40, coast: 0.6, brake: 75, weight: 15.4, resistance: 200, turn: 1.6, radarRange: 400, probeCapacity: 0, color: 0x222222, fuelCapacity: 10000, fuelConsumption: 1.25, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 1.0  },
  { name: 'DOM3', cost: 50000, devOnly: false, speed: 55, acceleration: 45, coast: 0.6, brake: 70, weight: 13, resistance: 185, turn: 1.8, radarRange: 600, probeCapacity: 0, color: 0x25272b, maxHealth: 100, fuelCapacity: 11000, fuelConsumption: 1.1, fuelPricePerUnit: 2, refuelSpeedMultiplier: 0.75 },
  { name: 'Dow-6', cost: 150000, speed: 45, acceleration: 15, coast: 0.6, brake: 50, weight: 12, resistance: 15, turn: 1.5, radarRange: 1600, probeCapacity: 0, color: 0x3377cc, fuelCapacity: 10000, fuelConsumption: 1.2, fuelPricePerUnit: 2, refuelSpeedMultiplier: 1.0  }
];

const VEHICLE_TIER_INDEX = { SEDAN: 0, PROBE_TRUCK: 1, DOM2: 2, AIV: 3, TIV: 4, DOM3: 5, DOW6: 6 };
const DOM3_TIER_INDEX = VEHICLE_TIER_INDEX.DOM3;
const DEV_TIER_INDEX = VEHICLE_TIERS.length;
const DIV_VEHICLE_TIER = { ...DEV_VEHICLE_TIER, name: 'DIV' };
VEHICLE_TIERS.push(DIV_VEHICLE_TIER);
const DOM1_VEHICLE_TIER = {
  name: 'DOM1', cost: 17500, speed: 40, acceleration: 25, coast: 0.62, brake: 48, weight: 8, resistance: 126, turn: 1.9,
  radarRange: 275, probeCapacity: 0, color: 0x741b24, maxHealth: 100,
  fuelCapacity: 7000, fuelConsumption: 1.15, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 0.9
};
const DOM1_TIER_INDEX = VEHICLE_TIERS.length;
VEHICLE_TIERS.push(DOM1_VEHICLE_TIER);
const RAX_VEHICLE_TIER = {
  name: 'RaXPol', cost: 100000, speed: 50, acceleration: 18, coast: 0.6, brake: 40, weight: 10, resistance: 10, turn: 1.6,
  radarRange: 1000, probeCapacity: 0, color: 0xf0f1f2, maxHealth: 100,
  fuelCapacity: 10000, fuelConsumption: 1.2, fuelPricePerUnit: 2, refuelSpeedMultiplier: 1.0
};
const RAX_TIER_INDEX = VEHICLE_TIERS.length;
VEHICLE_TIERS.push(RAX_VEHICLE_TIER);
const TA_VEHICLE_TIER = {
  name: 'TA', cost: 12500, speed: 80, acceleration: 60, coast: 0.7, brake: 50, weight: 6, resistance: 96, turn: 2.1,
  radarRange: 150, probeCapacity: 0, color: 0xb3141b, maxHealth: 100,
  fuelCapacity: 7000, fuelConsumption: 1.8, fuelPricePerUnit: 1.0, refuelSpeedMultiplier: 1.0
};
const TA_TIER_INDEX = VEHICLE_TIERS.length;   // 10
VEHICLE_TIERS.push(TA_VEHICLE_TIER);
const TITUS_VEHICLE_TIER = {
  name: 'TITUS', cost: 27500, speed: 50, acceleration: 30, coast: 0.6, brake: 40, weight: 12, resistance: 126, turn: 1.7,
  radarRange: 300, probeCapacity: 0, color: 0x4d593b, maxHealth: 100,
  fuelCapacity: 8000, fuelConsumption: 1.25, fuelPricePerUnit: 1.5, refuelSpeedMultiplier: 1.0
};
const TITUS_TIER_INDEX = VEHICLE_TIERS.length;
VEHICLE_TIERS.push(TITUS_VEHICLE_TIER);
const VEHICLE_TIER_ORDER_VERSION = 4;

const PROBE_HP_BY_TYPE = {dot1: 100,dot5: 125,twistX: 250,radar: 120};
const PROBE_TYPE_IDS = Object.keys(PROBE_HP_BY_TYPE);
let probeUnitSequence = 0;
function createProbeInventoryUnit(type, hp = PROBE_HP_BY_TYPE[type]) {
  const numericHp = Number(hp);
  return { id: `probe-${Date.now()}-${++probeUnitSequence}`, type, hp: Math.max(0, Math.min(PROBE_HP_BY_TYPE[type], Number.isFinite(numericHp) ? numericHp : PROBE_HP_BY_TYPE[type])) };
}
function normalizeProbeInventory(value) {
  if (Array.isArray(value)) {
    return value
      .filter(unit => unit && PROBE_TYPE_IDS.includes(unit.type) && Number(unit.hp) > 0)
      .map(unit => createProbeInventoryUnit(unit.type, unit.hp));
  }
  if (value && typeof value === 'object') {
    return PROBE_TYPE_IDS.flatMap(type =>
      Array.from({ length: Math.max(0, Math.min(50, Math.floor(Number(value[type]) || 0))) }, () => createProbeInventoryUnit(type))
    );
  }
  return [];
}

let unlockedTiers = [0];
let currentTierIndex = 0;
const vehicleStates = Object.fromEntries(VEHICLE_TIERS.map((tier, index) => [String(index), {
  fuel: tier.fuelCapacity || 0,
  health: tier.maxHealth || 100,
  probeInventory: []
}]));
let probeInventoryUiReady = false;

// Keep garage unlock state consistent even when older saves/API responses
// contain string tier IDs such as ["0", "2"].
function normalizeUnlockedTiers(value) {
  if (!Array.isArray(value)) return [0];
  const normalized = [...new Set(
    value
      .map(Number)
      .filter((index) => Number.isInteger(index) && index >= 0 && index < VEHICLE_TIERS.length)
  )];
  if (!normalized.includes(0)) normalized.unshift(0);
  return normalized;
}
function remapLegacyTierIndex(index, savedOrderVersion) {
  const numericIndex = Number(index);
  const version3To4 = [0, 1, 3, 4, 6, 7, 5];
  if (savedOrderVersion === VEHICLE_TIER_ORDER_VERSION) return numericIndex;
  if (savedOrderVersion === 3) return version3To4[numericIndex] ?? numericIndex;
  const legacyToVersion3 = savedOrderVersion === 2
    ? [0, 2, 3, 4, 5]
    : [0, 4, 2, 3, 5];
  const version3Index = legacyToVersion3[numericIndex] ?? numericIndex;
  return version3To4[version3Index] ?? version3Index;
}
function isTierUnlocked(index) {
  return normalizeUnlockedTiers(unlockedTiers).includes(Number(index));
}
const userId = new URLSearchParams(window.location.search).get('uid');
if (!userId) {
  window.location.replace('../index.html');
  throw new Error('Missing player uid');
}
let playerSaveLoaded = false;
let coins = 2000;
let redeemedCodes = [];
try { redeemedCodes = JSON.parse(localStorage.getItem('redeemedCodes') || '[]'); } catch (err) { redeemedCodes = []; }
const devSidebarTab=document.getElementById('devSidebarTab');
const devSidebar=document.getElementById('devSidebar');
const devEf6Button=document.getElementById('devEf6Button');
const devTornadoButtons = document.getElementById('devTornadoButtons');
let releasePlayerSaveApply;
const playerSetupReady = new Promise((resolve) => { releasePlayerSaveApply = resolve; });
const playerLoadPromise = loadPlayer(userId, sessionStorage.getItem('authToken')).then(
  async (save) => {
    await playerSetupReady;

    coins = save.money;

    const needsTierIndexMigration = save.extra?.vehicleTierOrderVersion !== VEHICLE_TIER_ORDER_VERSION;
    unlockedTiers = normalizeUnlockedTiers(
      needsTierIndexMigration && Array.isArray(save.unlockedTiers)
        ? save.unlockedTiers.map(index => remapLegacyTierIndex(index, save.extra?.vehicleTierOrderVersion))
        : save.unlockedTiers
    );

    const requestedTierIndex = needsTierIndexMigration
      ? remapLegacyTierIndex(save.currentTierIndex, save.extra?.vehicleTierOrderVersion)
      : Number(save.currentTierIndex);
    const savedTierIndex = Number.isInteger(requestedTierIndex) && requestedTierIndex >= 0 && requestedTierIndex < VEHICLE_TIERS.length
      ? requestedTierIndex
      : 0;

    redeemedCodes = Array.isArray(save.redeemedCodes)
        ? save.redeemedCodes
        : [];

    const sourceVehicleStates = save.vehicleStates && typeof save.vehicleStates === 'object' ? save.vehicleStates : {};
    const savedVehicleStates = {};
    for (const [oldIndex, state] of Object.entries(sourceVehicleStates)) {
      const index = needsTierIndexMigration
        ? remapLegacyTierIndex(oldIndex, save.extra?.vehicleTierOrderVersion)
        : Number(oldIndex);
      if (Number.isInteger(index) && index >= 0 && index < VEHICLE_TIERS.length) savedVehicleStates[String(index)] = state;
    }
    for (let i = 0; i < VEHICLE_TIERS.length; i++) {
      const savedState = savedVehicleStates[String(i)];
      if (!savedState) continue;
      vehicleStates[String(i)].fuel = Number.isFinite(Number(savedState.fuel))
        ? Math.max(0, Math.min(VEHICLE_TIERS[i].fuelCapacity || 0, Number(savedState.fuel)))
        : vehicleStates[String(i)].fuel;
      const tierMaxHealth = VEHICLE_TIERS[i].maxHealth || 100;
      vehicleStates[String(i)].health = Number.isFinite(Number(savedState.health))
        ? Math.max(0, Math.min(tierMaxHealth, Number(savedState.health)))
        : tierMaxHealth;
      vehicleStates[String(i)].probeInventory = normalizeProbeInventory(savedState.probeInventory);
    }
    if (!savedVehicleStates[String(savedTierIndex)]) {
      const legacyHealth = Number(save.vehicleHealth);
      const tierMaxHealth = VEHICLE_TIERS[savedTierIndex].maxHealth || 100;
      vehicleStates[String(savedTierIndex)].health = Number.isFinite(legacyHealth)
        ? Math.max(0, Math.min(tierMaxHealth, legacyHealth))
        : tierMaxHealth;
      vehicleStates[String(savedTierIndex)].probeInventory = normalizeProbeInventory(save.probeInventory || {});
    }
    vehicle.maxHealth = VEHICLE_TIERS[savedTierIndex].maxHealth || 100;
    vehicle.health = vehicleStates[String(savedTierIndex)]?.health ?? vehicle.maxHealth;

    devVehicleAccess = !!save.devVehicleAccess;
    setDevVehicleAccess(devVehicleAccess);
    mountDevControls?.();

    if (devVehicleAccess && !unlockedTiers.includes(DEV_TIER_INDEX)) unlockedTiers.push(DEV_TIER_INDEX);
    if (unlockedTiers.includes(savedTierIndex)) {
        applyVehicleTier(savedTierIndex);
    }

    renderProbeInventory();
    updateCoinsUI();
    if (needsTierIndexMigration) queueSave(userId, snapshotForSave);
    playerSaveLoaded = true;

  },
  (err) => {
    console.warn(
        'Could not load save:',
        err
    );

    window.location.replace(
        '../index.html'
    );
  }
);

const CHASER_DEPLOY_TIME = 5;
const DOW6_STABILIZER_LIFT = 0.13;
function getDOW6StabilizerLift(progress) {
  const extension = THREE.MathUtils.smoothstep(THREE.MathUtils.clamp(progress, 0, 1), 0, 1);
  const contactExtension = (2.0 - 1.43) / (2.0 - 1.3);
  return DOW6_STABILIZER_LIFT * THREE.MathUtils.clamp((extension - contactExtension) / (1 - contactExtension), 0, 1);
}
let chaserDeploymentState = 'retracted';
let chaserDeploymentProgress = 0;
let chaserStabilizers = null;
let passiveIncomeTimer = 0;
const vehicleGroup = new THREE.Group();
const bodyMat = new THREE.MeshStandardMaterial({color: VEHICLE_TIERS[0].color,metalness: 0.42,roughness: 0.32});
const trimMat = new THREE.MeshStandardMaterial({color: 0x171b20,metalness: 0.78,roughness: 0.24});
const darkMetalMat = new THREE.MeshStandardMaterial({color: 0x292d31,metalness: 0.82,roughness: 0.28});
const glassMat = new THREE.MeshStandardMaterial({color: 0x102b3e,metalness: 0.18,roughness: 0.12,transparent: true,opacity: 0.88});
const windshieldMat = new THREE.MeshStandardMaterial({color: 0x18384b,metalness: 0.12,roughness: 0.1,transparent: true,opacity: 0.8});
const lightMat = new THREE.MeshStandardMaterial({color: 0xffe7a3,emissive: 0xff8a18,emissiveIntensity: 2});
const redLightMat = new THREE.MeshStandardMaterial({color: 0xff1818,emissive: 0xff0000,emissiveIntensity: 2.2});
redLightMat.userData.vehicleTailLight = true;
redLightMat.userData.vehicleTailBaseIntensity = redLightMat.emissiveIntensity;
const tailReflectionCanvas = document.createElement('canvas');
tailReflectionCanvas.width = 32; tailReflectionCanvas.height = 128;
const tailReflectionCtx = tailReflectionCanvas.getContext('2d');
const tailReflectionGradient = tailReflectionCtx.createRadialGradient(16, 10, 2, 16, 10, 60);
tailReflectionGradient.addColorStop(0, 'rgba(255,35,24,0.6)');
tailReflectionGradient.addColorStop(0.35, 'rgba(255,20,16,0.24)');
tailReflectionGradient.addColorStop(1, 'rgba(255,0,0,0)');
tailReflectionCtx.fillStyle = tailReflectionGradient;
tailReflectionCtx.fillRect(0, 0, 32, 128);
const tailReflectionTexture = new THREE.CanvasTexture(tailReflectionCanvas);
const tailReflectionMaterial = new THREE.MeshBasicMaterial({
  map: tailReflectionTexture, color: 0xff3430, transparent: true, opacity: 0.42,
  blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
});
const tailReflections = [];
const amberLightMat = new THREE.MeshStandardMaterial({color: 0xffb52e,emissive: 0xff6a00,emissiveIntensity: 1.5});
const rotatingBeaconRotors = [];
const rotatingBeaconSources = [];
const ROTATING_BEACON_SPOT_COUNT = IS_MOBILE ? 1 : 4;
const rotatingBeaconSpots = [];
const rotatingBeaconDirection = new THREE.Vector3();
const rootIsScene = (o) => { while (o.parent) o = o.parent; return o.isScene === true; };
let beaconPruneTimer = 0;
function pruneBeacons(dt) {
  beaconPruneTimer += dt; if (beaconPruneTimer < 2) return; beaconPruneTimer = 0;
  for (let i = rotatingBeaconSources.length - 1; i >= 0; i--) if (!rootIsScene(rotatingBeaconSources[i].beacon)) rotatingBeaconSources.splice(i, 1);
  for (let i = rotatingBeaconRotors.length - 1; i >= 0; i--) if (!rootIsScene(rotatingBeaconRotors[i])) rotatingBeaconRotors.splice(i, 1);
}
for (let i = 0; i < ROTATING_BEACON_SPOT_COUNT; i++) {
  const spot = new THREE.SpotLight(0xffdca0, 0, 90, Math.PI / 13, 0.55, 1.6);
  const target = new THREE.Object3D();
  spot.castShadow = false;
  spot.target = target;
  scene.add(spot, target);
  rotatingBeaconSpots.push(spot);
}
// ===================== ROTATING BEACON (realistic) =====================
// Built from shared geometry/materials so every beacon on every vehicle costs almost nothing extra.
let _beaconKit = null;
function getBeaconKit() {
  if (_beaconKit) return _beaconKit;
  const std = (color, metalness, roughness, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });

  // amber lens: flags are read by the animate() traversal (lights on/off)
  const lens = new THREE.MeshStandardMaterial({
    color: 0xff9d00, emissive: 0xff6a00, emissiveIntensity: 2.6,
    transparent: true, opacity: 0.6, roughness: 0.16, metalness: 0.05,
    side: THREE.DoubleSide, depthWrite: false
  });
  lens.userData.vehicleLampLens = true;
  lens.userData.vehicleLampBaseIntensity = 2.6;

  // chrome-ish reflector + hot bulb (both go dark when lights are off)
  const reflector = new THREE.MeshBasicMaterial({ color: 0xffe3a1, side: THREE.DoubleSide });
  reflector.userData.vehicleLampReflector = true;
  const bulb = new THREE.MeshBasicMaterial({ color: 0xfff1c0 });
  bulb.userData.vehicleLampReflector = true;

  // light shaft: additive cone whose alpha fades from the lamp to the tip
  const c = document.createElement('canvas'); c.width = 8; c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128);   // top = apex (v=1)
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, '#9a9a9a'); gr.addColorStop(1, '#000000');
  g.fillStyle = gr; g.fillRect(0, 0, 8, 128);
  const beamTex = new THREE.CanvasTexture(c);
  const beam = new THREE.MeshBasicMaterial({
    color: 0xffa21f, alphaMap: beamTex, transparent: true, opacity: 0.22,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false
  });

  // ribbed Fresnel-style dome (lathe profile)
  const prof = [new THREE.Vector2(0.135, 0), new THREE.Vector2(0.145, 0.015)];
  for (let i = 0; i < 6; i++) {
    const y = 0.03 + i * 0.022;
    prof.push(new THREE.Vector2(0.146, y), new THREE.Vector2(0.131, y + 0.011));
  }
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * Math.PI / 2;
    prof.push(new THREE.Vector2(Math.max(0.001, 0.135 * Math.cos(a)), 0.17 + 0.07 * Math.sin(a)));
  }

  // cone with apex at origin, widening toward +z
  const beamGeo = new THREE.ConeGeometry(1, 1, 20, 1, true);
  beamGeo.translate(0, -0.5, 0);
  beamGeo.rotateX(-Math.PI / 2);

  _beaconKit = {
    lens, reflector, bulb, beam,
    base: std(0x17191a, 0.65, 0.4),
    steel: std(0x9aa1a6, 0.9, 0.3),
    rubber: std(0x08090a, 0, 0.95),
    lensGeo: new THREE.LatheGeometry(prof, 20),
    plateGeo: new RoundedBoxGeometry(0.34, 0.035, 0.34, 2, 0.012),
    gasketGeo: new THREE.CylinderGeometry(0.155, 0.16, 0.02, 16),
    collarGeo: new THREE.CylinderGeometry(0.15, 0.155, 0.04, 16),
    boltGeo: new THREE.CylinderGeometry(0.014, 0.014, 0.012, 6),
    postGeo: new THREE.CylinderGeometry(0.02, 0.02, 0.07, 6),
    motorGeo: new THREE.CylinderGeometry(0.04, 0.05, 0.05, 10),
    bulbGeo: new THREE.SphereGeometry(0.028, 10, 8),
    reflGeo: new THREE.CylinderGeometry(0.075, 0.075, 0.1, 14, 1, true, Math.PI / 2, Math.PI),
    beamGeo
  };
  return _beaconKit;
}

function addRotatingBeacon(parent, x, y, z, phase = 0) {
  const K = getBeaconKit();
  const beacon = new THREE.Group();
  beacon.position.set(x, y, z);
  const part = (geo, mat, px = 0, py = 0, pz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    m.castShadow = false; m.receiveShadow = false;
    beacon.add(m);
    return m;
  };

  // mounting hardware: bolted plate, rubber gasket, steel collar
  part(K.plateGeo, K.base, 0, 0.0175, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) part(K.boltGeo, K.steel, sx * 0.13, 0.04, sz * 0.13);
  part(K.gasketGeo, K.rubber, 0, 0.045, 0);
  part(K.collarGeo, K.steel, 0, 0.075, 0);

  // fixed motor + spindle inside the dome
  part(K.motorGeo, K.base, 0, 0.115, 0);
  part(K.postGeo, K.steel, 0, 0.16, 0);

  // ribbed lens dome
  part(K.lensGeo, K.lens, 0, 0.095, 0);

  // rotating assembly: two back-to-back reflectors around a central bulb
  const rotor = new THREE.Group();
  rotor.position.y = 0.21;
  const bulb = new THREE.Mesh(K.bulbGeo, K.bulb);
  rotor.add(bulb);
  const reflA = new THREE.Mesh(K.reflGeo, K.reflector);
  reflA.position.z = -0.012;
  const reflB = reflA.clone();
  reflB.rotation.y = Math.PI;
  reflB.position.z = 0.012;
  rotor.add(reflA, reflB);

  // visible light shafts (front and back), hidden when lights are off
  for (const dir of [1, -1]) {
    const shaft = new THREE.Mesh(K.beamGeo, K.beam);
    shaft.scale.set(0.1, 0.1, 1);            // slim, short headlight beam
    shaft.rotation.y = dir > 0 ? 0 : Math.PI;
    shaft.position.z = dir * 0.06;
    shaft.frustumCulled = false;
    shaft.renderOrder = 6;
    shaft.userData.vehicleBeam = true;
    rotor.add(shaft);
  }

  rotor.rotation.y = phase;
  beacon.add(rotor);
  parent.add(beacon);
  rotatingBeaconRotors.push(rotor);
  rotatingBeaconSources.push({ beacon, rotor });
  return beacon;
}
amberLightMat.userData.emergencyBeacon = true;
amberLightMat.userData.beaconBaseIntensity = amberLightMat.emissiveIntensity;
amberLightMat.userData.beaconColor = 'amber';
const wheelMat = new THREE.MeshStandardMaterial({color: 0x111315,roughness: 0.9,metalness: 0.15});
const rimMat = new THREE.MeshStandardMaterial({color: 0x7e858c,roughness: 0.3,metalness: 0.85});
const tireSidewallMat = new THREE.MeshStandardMaterial({color: 0x08090a,roughness: 1});
const vehicleStyleGroups = Array.from({ length: VEHICLE_TIERS.length }, () => new THREE.Group());
vehicleStyleGroups.forEach((group) => vehicleGroup.add(group));
const leftHeadlight = new THREE.SpotLight(0xffffff,300,200,Math.PI / 5,0.45,1.5);
const rightHeadlight = new THREE.SpotLight(0xffffff,300,200,Math.PI / 5,0.45,1.5);
const HEADLIGHT_INTENSITY = 300;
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
const leftTailLight = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 0.08), redLightMat);
const rightTailLight = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 0.08), redLightMat);
vehicleGroup.add(leftTailLight);
vehicleGroup.add(rightTailLight);
for (const x of [-0.75, 0.75]) {
  const reflection = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 3.2), tailReflectionMaterial);
  reflection.rotation.x = -Math.PI / 2;
  reflection.position.set(x, 0.105, 4.8);
  reflection.renderOrder = 3;
  reflection.visible = false;
  vehicleGroup.add(reflection);
  tailReflections.push(reflection);
}
const suspensionWheels=[];
const vehicleWheels=[];
const ROAD_SURFACE_Y=0.08;
const BYPASS_VEHICLE_LIFT=0.25;
const SUSPENSION_STRENGTH=0.04;
const SUSPENSION_SPEED=12;
const SUSPENSION_BOUNCE_SPEED=7;
function addVehiclePart(group, geometry, material, position, rotation = null) {
  const part = new THREE.Mesh(geometry, material);
  part.position.copy(position);
  if (rotation) part.rotation.set(rotation.x || 0, rotation.y || 0, rotation.z || 0);
  group.add(part);
  return part;
}
const wheelTreadMat = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 1 });
const wheelDetailCache = new Map();
function getWheelDetailGeometries(radius, width) {
  const key = radius.toFixed(3) + '_' + width.toFixed(3);
  let d = wheelDetailCache.get(key);
  if (d) return d;
  const treads = [], spokes = [];
  const N = 16;
  for (let i = 0; i < N; i++) {
    const g = new THREE.BoxGeometry(width * 1.03, radius * 0.06, radius * 0.15);
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(i / N * Math.PI * 2).multiply(new THREE.Matrix4().makeTranslation(0, radius, 0)));
    treads.push(g);
  }
  for (let k = 0; k < 5; k++) {
    const g = new THREE.BoxGeometry(width + 0.06, radius * 0.09, radius * 0.9);
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(k * Math.PI / 5));
    spokes.push(g);
  }
  d = { treads: mergeGeometries(treads), spokes: mergeGeometries(spokes) };
  treads.forEach(g => g.dispose()); spokes.forEach(g => g.dispose());
  wheelDetailCache.set(key, d);
  return d;
}
function addWheel(group, x, y, z, radius, width) {
  const steer = new THREE.Group();
  steer.position.set(x, y, z);
  const spin = new THREE.Group();
  steer.add(spin);
  const parts = [
    [new THREE.CylinderGeometry(radius, radius, width, 24, 2), tireSidewallMat],
    [new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.03, 20), rimMat],
    [new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width + 0.05, 16), darkMetalMat]
  ];
  for (const [geo, mat] of parts) {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.z = Math.PI / 2;
    spin.add(m);
  }
  const detail = getWheelDetailGeometries(radius, width);
  spin.add(new THREE.Mesh(detail.treads, wheelTreadMat));
  spin.add(new THREE.Mesh(detail.spokes, darkMetalMat));
  steer.userData.suspensionBaseY = y;
  steer.userData.suspensionRadius = radius;
  steer.userData.spin = spin;
  steer.userData.isFront = z < 0;                       // front of every vehicle is -z
  steer.userData.spinRadius = radius * group.scale.y;   // group is scaled 0.8 in the builders
  steer.userData.isVehicleWheel = true;
  group.add(steer);
  if (group === vehicleStyleGroups[VEHICLE_TIER_INDEX.TIV]) tivWheels.push(steer);
  if (!group.userData.remoteVehicle) suspensionWheels.push(steer);
}
let wheelSteerVisual = 0;
let vehicleSteerResponse = 0;
function updateWheelRotation(dt, turnInput, tier) {
  const maxSteer = THREE.MathUtils.lerp(
    0.55,
    0.22,
    THREE.MathUtils.clamp(Math.abs(vehicle.velocity) / tier.speed, 0, 1)
  );
  wheelSteerVisual +=
    (turnInput * maxSteer - wheelSteerVisual) * (1 - Math.exp(-16 * dt));
  vehicleSteerResponse +=
    (wheelSteerVisual - vehicleSteerResponse) * (1 - Math.exp(-6 * dt));
  for (const w of vehicleWheels) {
    const ud = w.userData;
    if (!ud.spin) continue;
    ud.spin.rotation.x = (ud.spin.rotation.x - vehicle.velocity * dt / ud.spinRadius) % (Math.PI * 2);
    if (ud.isFront) w.rotation.y = wheelSteerVisual;
  }
  return THREE.MathUtils.clamp(vehicleSteerResponse / maxSteer, -1, 1);
}
function updateRoadTireSuspension(dt){
  if(!suspensionWheels.length)return;
  const speed=Math.abs(Number(vehicle.velocity)||0);
  const movement=Math.min(speed/30,1);
  const surfaceY=getDrivingSurfaceY(vehicle.position.x,vehicle.position.z,vehicle.position.y);
  const airborne=vehicle.position.y>surfaceY+BYPASS_VEHICLE_LIFT+0.18;
  for(const wheel of suspensionWheels){
    if(!wheel.parent)continue;
    const baseY=wheel.userData.suspensionBaseY;
    const radius=wheel.userData.suspensionRadius;
    if(baseY===undefined||radius===undefined)continue;
    if(airborne){wheel.position.y=baseY;continue;}
    const restY=baseY;
    const bounce=Math.sin(vehicle.position.x*0.08+vehicle.position.z*0.08)*SUSPENSION_STRENGTH*movement;
    wheel.position.y=THREE.MathUtils.lerp(wheel.position.y,restY+bounce,1-Math.exp(-SUSPENSION_SPEED*dt));
  }
}
function addWindowPanel(group,width,height,depth,position,rotationY = 0) {
  const glass = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth),windshieldMat);
  glass.position.copy(position);
  glass.rotation.y = rotationY;
  group.add(glass);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, height + 0.12, depth + 0.04), trimMat);
  frame.position.copy(position);
  frame.rotation.y = rotationY;
  frame.scale.z = 0.25;
  group.add(frame);
  return glass;
}
function addLEDBar(group, width, position) {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.16),lightMat);
  bar.position.copy(position);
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
  const geo = new THREE.ExtrudeGeometry(shape, { depth, steps: 1, curveSegments: 12, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
  geo.rotateY(-Math.PI / 2);
  geo.translate(depth / 2, 0, 0);
  return toCreasedNormals(geo, 0.7);
}
function sedanStrut(batcher, a, b, radius, mat) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  batcher.add(new THREE.CylinderGeometry(radius, radius, len, 6), mat, new THREE.Matrix4().compose(mid, quat, _sedanS));
}
const sedanBatcher = createBatcher;
const chaserBatcher = createBatcher;
const chaserMatrix = sedanMatrix;
const chaserProfile = sedanProfile;
const chaserStrut = sedanStrut;
function chaserRoundedBox(w, h, d, r = 0.05, seg = 1) { return sedanRoundedBox(w, h, d, r, seg); }
function buildTwistexStyleCar(group) {
  group.scale.set(0.8, 0.8, 0.8);
  const WHEEL_R = 0.40;
  const WHEEL_W = 0.30;
  const WHEEL_Y = ROAD_SURFACE_Y + WHEEL_R;
  const WHEEL_X = 0.90;
  const AXLE_Z = 1.45;
  const HALF_W = 1.05;
  const BELT_Y = 1.10;
  const ROOF_Y = 1.63;
  const SIZE = 1.5;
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
  chassisGroup.position.y = (ROAD_SURFACE_Y + WHEEL_R * SIZE) - WHEEL_Y * SIZE;
  group.add(chassisGroup);
  const body = sedanBatcher(chassisGroup);
  const add = (geo, mat, x, y, z, rot = null) => body.add(geo, mat, sedanMatrix(x, y, z, rot));
  const box = (w, h, d, mat, x, y, z, rot = null) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rot);
  const rbox = (w, h, d, r, mat, x, y, z, rot = null, seg = 1) => add(sedanRoundedBox(w, h, d, r, seg), mat, x, y, z, rot);
  const cyl = (r1, r2, h, mat, x, y, z, rot = null, radial = 10) => add(new THREE.CylinderGeometry(r1, r2, h, radial), mat, x, y, z, rot);
  const ARCH_R = 0.47;
  const BODY_BOTTOM = 0.36;
  const archDy = BODY_BOTTOM - WHEEL_Y;
  const archDz = Math.sqrt(ARCH_R * ARCH_R - archDy * archDy);
  const archRight = Math.atan2(archDy, archDz);
  const archLeft = Math.PI - archRight;
  const lower = new THREE.Shape();
  lower.moveTo(-2.4, BODY_BOTTOM);
  lower.lineTo(-2.4, 0.70);
  lower.quadraticCurveTo(-2.4, 0.88, -2.3, 0.91);
  lower.lineTo(-2.05, 0.95);
  lower.lineTo(-0.98, BELT_Y);
  lower.lineTo(1.5, BELT_Y);
  lower.lineTo(1.75, 1.14);
  lower.lineTo(2.25, 1.13);
  lower.quadraticCurveTo(2.4, 1.12, 2.4, 0.98);
  lower.lineTo(2.4, BODY_BOTTOM);
  lower.lineTo(AXLE_Z + archDz, BODY_BOTTOM);
  lower.absarc(AXLE_Z, WHEEL_Y, ARCH_R, archRight, archLeft, false);
  lower.lineTo(-AXLE_Z + archDz, BODY_BOTTOM);
  lower.absarc(-AXLE_Z, WHEEL_Y, ARCH_R, archRight, archLeft, false);
  lower.closePath();
  add(sedanProfile(lower, HALF_W * 2, 0.05), paint, 0, 0, 0);
  for (const z of [-AXLE_Z, AXLE_Z]) box(1.44, 0.6, 0.94, darkMat, 0, 0.66, z);
  const glasshouse = new THREE.Shape();
  glasshouse.moveTo(-0.98, BELT_Y - 0.04);
  glasshouse.lineTo(-0.98, BELT_Y);
  glasshouse.lineTo(-0.28, ROOF_Y - 0.01);
  glasshouse.lineTo(0.78, ROOF_Y - 0.01);
  glasshouse.lineTo(1.55, 1.16);
  glasshouse.lineTo(1.55, BELT_Y - 0.04);
  glasshouse.closePath();
  add(sedanProfile(glasshouse, 1.92, 0.03), glassMat, 0, 0, 0);
  rbox(1.98, 0.07, 1.14, 0.03, paint, 0, ROOF_Y, 0.25, null, 2);
  const pillarX = 0.985;
  for (const s of [-1, 1]) {
    box(0.09, 0.872, 0.09, paint, s * pillarX, 1.36, -0.63, { x: 0.933 });
    box(0.09, 0.52, 0.10, paint, s * pillarX, 1.36, 0.04);
    box(0.09, 0.90, 0.12, paint, s * pillarX, 1.39, 1.165, { x: -1.03 });
  }
  for (const s of [-1, 1]) {
    rbox(0.06, 0.09, 2.0, 0.02, blackMat, s * (HALF_W + 0.005), 0.41, 0);
    for (const z of [-0.9, 0.04, 0.98]) box(0.012, 0.6, 0.014, blackMat, s * (HALF_W + 0.003), 0.8, z);
    for (const z of [-0.12, 0.84]) rbox(0.04, 0.045, 0.22, 0.015, chromeMat, s * (HALF_W + 0.012), 0.98, z);
    rbox(0.16, 0.15, 0.22, 0.04, blackMat, s * 1.12, 1.2, -0.83);
    rbox(0.5, 0.16, 0.06, 0.04, lightMat, s * 0.68, 0.80, -2.385);
    cyl(0.05, 0.05, 0.05, amberMat, s * 0.99, 0.80, -2.385, { x: Math.PI / 2 });
    rbox(0.56, 0.26, 0.05, 0.03, blackMat, s * 0.82, 0.80, 2.39);
    rbox(0.44, 0.19, 0.04, 0.025, redLightMat, s * 0.82, 0.80, 2.43);
  }
  rbox(0.95, 0.14, 0.05, 0.03, blackMat, 0, 0.50, -2.41);
  rbox(0.95, 0.12, 0.05, 0.03, blackMat, 0, 0.74, -2.405);
  box(0.95, 0.025, 0.055, chromeMat, 0, 0.74, -2.41);
  rbox(1.0, 0.10, 0.05, 0.03, blackMat, 0, 0.44, 2.39);
  cyl(0.045, 0.045, 0.30, chromeMat, -0.65 / SIZE, 0.55, 2.40, { x: Math.PI / 2 });
  rbox(1.8, 0.05, 1.7, 0.02, interiorMat, 0, 1.16, 0.35);
  rbox(1.7, 0.16, 0.36, 0.05, interiorMat, 0, 1.20, -0.54);
  for (const s of [-1, 1]) {
    rbox(0.52, 0.46, 0.13, 0.05, seatMat, s * 0.48, 1.37, 0.02, { x: 0.15 });
    rbox(0.52, 0.10, 0.50, 0.04, seatMat, s * 0.48, 1.20, -0.22);
  }
  rbox(1.7, 0.42, 0.12, 0.05, seatMat, 0, 1.34, 0.72);
  rbox(1.7, 0.10, 0.45, 0.04, seatMat, 0, 1.20, 0.48);
  const ROOF_TOP = ROOF_Y + 0.035;
  const RAIL_Y = ROOF_TOP + 0.05;
  const BAR_Y = RAIL_Y + 0.055;
  const MAST_X = -0.05;
  const MAST_Z = 0.62;
  for (const s of [-1, 1]) {
    box(0.05, 0.05, 1.0, blackMat, s * 0.62, RAIL_Y, 0.25);
    for (const z of [-0.2, 0.7]) box(0.08, 0.05, 0.08, blackMat, s * 0.62, ROOF_TOP + 0.025, z);
  }
  for (const z of [-0.12, MAST_Z]) box(1.5, 0.045, 0.05, blackMat, 0, BAR_Y, z);
  rbox(0.5, 0.22, 0.36, 0.03, sensorWhite, 0.30, BAR_Y + 0.135, 0.45);
  cyl(0.06, 0.06, 0.04, blackMat, 0.5, BAR_Y + 0.045, -0.12, null, 12);
  const mastBase = BAR_Y + 0.02;
  cyl(0.035, 0.035, 1.25, metalMat, MAST_X, mastBase + 0.625, MAST_Z);
  cyl(0.02, 0.02, 0.4, metalMat, MAST_X, mastBase + 1.45, MAST_Z);
  for (const s of [-1, 1]) {
    sedanStrut(body, new THREE.Vector3(MAST_X, mastBase + 0.95, MAST_Z), new THREE.Vector3(s * 0.62, BAR_Y, -0.12), 0.02, metalMat);
    sedanStrut(body, new THREE.Vector3(MAST_X, mastBase + 1.15, MAST_Z), new THREE.Vector3(s * 0.62, RAIL_Y, 0.74), 0.008, metalMat);
  }
  const boomY = mastBase + 1.15;
  cyl(0.022, 0.022, 1.0, metalMat, MAST_X - 0.05, boomY, MAST_Z, { z: Math.PI / 2 });
  cyl(0.05, 0.05, 0.1, blackMat, MAST_X - 0.55, boomY + 0.05, MAST_Z);
  box(0.26, 0.02, 0.03, chromeMat, MAST_X - 0.55, boomY + 0.11, MAST_Z);
  box(0.03, 0.02, 0.26, chromeMat, MAST_X - 0.55, boomY + 0.11, MAST_Z);
  cyl(0.045, 0.045, 0.18, sensorWhite, MAST_X + 0.45, boomY + 0.09, MAST_Z);
  const boom2Y = mastBase + 0.78;
  cyl(0.02, 0.02, 0.9, metalMat, MAST_X, boom2Y, MAST_Z - 0.3, { x: Math.PI / 2 });
  box(0.09, 0.09, 0.16, sensorWhite, MAST_X, boom2Y, MAST_Z - 0.78);
  const pipeY = mastBase + 0.5;
  cyl(0.04, 0.04, 0.42, sensorWhite, MAST_X + 0.21, pipeY, MAST_Z, { z: Math.PI / 2 });
  add(new THREE.SphereGeometry(0.055, 8, 6), sensorWhite, MAST_X + 0.42, pipeY, MAST_Z);
  cyl(0.04, 0.04, 0.24, sensorWhite, MAST_X + 0.42, pipeY - 0.14, MAST_Z);
  cyl(0.055, 0.07, 0.06, blackMat, -0.62, RAIL_Y + 0.05, 0.7);
  cyl(0.011, 0.011, 1.2, metalMat, -0.62, RAIL_Y + 0.68, 0.7);
  body.flush();
  for (const s of [-1, 1]) {
    addWheel(group, s * WHEEL_X * SIZE, ROAD_SURFACE_Y + WHEEL_R * SIZE, -AXLE_Z * SIZE, WHEEL_R * SIZE, WHEEL_W * SIZE);
    addWheel(group, s * WHEEL_X * SIZE, ROAD_SURFACE_Y + WHEEL_R * SIZE, AXLE_Z * SIZE, WHEEL_R * SIZE, WHEEL_W * SIZE);
  }
}
// Drop-in replacement for buildProbeTruck(group) in main.js.
// Uses only helpers/materials that already exist in main.js:
//   ROAD_SURFACE_Y, bodyMat, trimMat, darkMetalMat, windshieldMat, lightMat, redLightMat, amberLightMat,
//   chaserBatcher, chaserMatrix, chaserProfile, chaserStrut, chaserRoundedBox, chaserStripedBar, addWheel
// Truck front = -z (same convention as every other vehicle).

function buildProbeTruck(group, options = {}) {
  group.scale.set(1, 1, 1);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

  // ---------- key dimensions ----------
  const TIRE_R = 0.54, TIRE_W = 0.42;
  const WHEEL_Y = ROAD_SURFACE_Y + TIRE_R;
  const FRONT_AXLE_Z = -1.95, REAR_AXLE_Z = 1.85;
  const HW = 1.08;                       // half body width
  const BODY_BOTTOM = 0.82;
  const BELT_Y = 1.86;                   // bottom of side glass
  const ROOF_Y = 2.62;
  const BED_SIDE_Y = 1.72;
  const NOSE_Z = -2.95, CAB_REAR_Z = 0.85, TAIL_Z = 3.25;
  const ARCH_R = 0.72;
  const archDy = BODY_BOTTOM - WHEEL_Y;
  const archDz = Math.sqrt(ARCH_R * ARCH_R - archDy * archDy);
  const archRight = Math.atan2(archDy, archDz);
  const archLeft = Math.PI - archRight;

  // ---------- materials ----------
  const paint = options.remote
    ? new THREE.MeshStandardMaterial({
      color: VEHICLE_TIERS[VEHICLE_TIER_INDEX.PROBE_TRUCK].color,
      metalness: bodyMat.metalness,
      roughness: bodyMat.roughness
    })
    : bodyMat;
  const mk = (color, metalness, roughness) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
  const chromeMat = mk(0xd0d5d9, 0.95, 0.16);
  const alumMat = mk(0xb4babe, 0.75, 0.42);
  const blackMat = mk(0x0d0f11, 0.55, 0.42);
  const rubberMat = mk(0x060708, 0, 0.95);
  const interiorMat = mk(0x16191c, 0, 0.85);
  const seatMat = mk(0x353b40, 0, 0.9);
  const linerMat = mk(0x1a1c1e, 0, 0.95);
  const whiteMat = mk(0xe9ebec, 0.1, 0.45);
  const plateMat = mk(0xeeeeea, 0, 0.6);
  const hookMat = mk(0xb5121b, 0.4, 0.4);
  const podMat = mk(0xc49a28, 0.5, 0.38);
  const podCapMat = mk(0x242729, 0.65, 0.3);
  const strapMat = mk(0xd9541e, 0, 0.85);

  // ---------- batcher + shorthands ----------
  const chassis = new THREE.Group();
  group.add(chassis);
  const body = chaserBatcher(chassis, true);
  const add = (geo, m, x, y, z, rot = null) => body.add(geo, m, chaserMatrix(x, y, z, rot));
  const box = (w, h, d, m, x, y, z, rot = null) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, rot);
  const rbox = (w, h, d, r, m, x, y, z, rot = null) => add(chaserRoundedBox(w, h, d, r, 2), m, x, y, z, rot);
  const cyl = (rt, rb, h, m, x, y, z, rot = null, seg = 12) => add(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z, rot);
  const sph = (r, m, x, y, z) => add(new THREE.SphereGeometry(r, 10, 8), m, x, y, z);
  const ROT_X = { x: Math.PI / 2 }, ROT_Z = { z: Math.PI / 2 };

  // ================= underbody / drivetrain =================
  for (const s of [-1, 1]) box(0.2, 0.3, 5.9, darkMetalMat, s * 0.55, 0.98, 0.15);          // ladder frame
  for (const z of [-2.6, -1.0, 0.4, 1.2, 2.6, 3.0]) box(1.1, 0.12, 0.14, darkMetalMat, 0, 0.98, z);
  for (const z of [FRONT_AXLE_Z, REAR_AXLE_Z]) {
    cyl(0.09, 0.09, 2.1, darkMetalMat, 0, WHEEL_Y, z, ROT_Z, 10);                              // axle
    sph(0.26, darkMetalMat, 0, WHEEL_Y, z);                                                    // differential
    for (const s of [-1, 1]) {
      box(0.09, 0.05, 1.1, darkMetalMat, s * 0.62, WHEEL_Y + 0.2, z);                          // leaf pack
      cyl(0.045, 0.045, 0.55, alumMat, s * 0.74, WHEEL_Y + 0.32, z + 0.22, null, 8);           // damper
    }
  }
  cyl(0.06, 0.06, 3.0, darkMetalMat, 0, WHEEL_Y + 0.05, 0.0, ROT_X, 8);                       // drive shaft
  box(0.5, 0.32, 0.6, darkMetalMat, 0, 0.8, -0.1);                                             // transfer case
  box(1.1, 0.07, 0.9, darkMetalMat, 0, 0.78, -2.4);                                            // skid plate
  cyl(0.06, 0.06, 3.0, darkMetalMat, 0.72, 0.78, 1.0, ROT_X, 8);                              // exhaust
  cyl(0.12, 0.12, 0.5, alumMat, 0.72, 0.78, 2.75, ROT_X, 14);                                  // muffler
  cyl(0.075, 0.06, 0.15, chromeMat, 0.72, 0.78, 3.05, ROT_X, 10);                              // tail tip

  // ================= front clip + cab sills (extruded side profile, real wheel arch) =================
  const front = new THREE.Shape();
  front.moveTo(NOSE_Z, BODY_BOTTOM);
  front.lineTo(NOSE_Z, 1.42);
  front.quadraticCurveTo(NOSE_Z, 1.64, NOSE_Z + 0.2, 1.66);
  front.lineTo(-1.2, 1.76);
  front.lineTo(-1.04, 1.77);
  front.lineTo(-1.0, BELT_Y);
  front.lineTo(CAB_REAR_Z, BELT_Y);
  front.lineTo(CAB_REAR_Z, BODY_BOTTOM);
  front.lineTo(FRONT_AXLE_Z + archDz, BODY_BOTTOM);
  front.absarc(FRONT_AXLE_Z, WHEEL_Y, ARCH_R, archRight, archLeft, false);
  front.closePath();
  add(chaserProfile(front, HW * 2, 0.06), paint, 0, 0, 0);
  box(1.56, 0.56, 1.46, darkMetalMat, 0, 1.1, FRONT_AXLE_Z);                                    // fills the arch tunnel

  // ================= bed sides (thin extruded panels with rear arch) =================
  const bedSide = new THREE.Shape();
  bedSide.moveTo(CAB_REAR_Z, BODY_BOTTOM);
  bedSide.lineTo(CAB_REAR_Z, BED_SIDE_Y);
  bedSide.lineTo(TAIL_Z, BED_SIDE_Y);
  bedSide.lineTo(TAIL_Z, BODY_BOTTOM);
  bedSide.lineTo(REAR_AXLE_Z + archDz, BODY_BOTTOM);
  bedSide.absarc(REAR_AXLE_Z, WHEEL_Y, ARCH_R, archRight, archLeft, false);
  bedSide.closePath();
  const bedSideGeo = chaserProfile(bedSide, 0.16, 0.03);
  for (const s of [-1, 1]) {
    add(bedSideGeo, paint, s * (HW - 0.08), 0, 0);
    box(0.12, 0.05, TAIL_Z - CAB_REAR_Z, alumMat, s * (HW - 0.08), BED_SIDE_Y + 0.02, (CAB_REAR_Z + TAIL_Z) / 2);   // bed rail cap
    box(0.34, 0.5, 1.5, linerMat, s * 0.73, 1.3, REAR_AXLE_Z);                                                       // wheel wells
  }
  box(1.84, 0.1, 2.28, linerMat, 0, 1.12, 2.01);                                                // bed floor
  box(1.84, 0.06, 2.3, darkMetalMat, 0, 1.06, 2.0);                                             // bed underside
  rbox(1.84, 0.74, 0.1, 0.03, paint, 0, 1.34, TAIL_Z - 0.1);                                    // tailgate
  rbox(0.5, 0.06, 0.04, 0.02, chromeMat, 0, 1.6, TAIL_Z + 0.0);                                 // tailgate handle
  rbox(0.5, 0.25, 0.02, 0.01, plateMat, 0, 1.2, TAIL_Z + 0.015);                                // licence plate
  for (const s of [-1, 1]) {
    rbox(0.6, 0.34, 0.12, 0.04, blackMat, s * 0.825, 1.25, TAIL_Z - 0.03);                      // tail-lamp housings
    box(0.18, 0.1, 0.12, darkMetalMat, s * 0.88, 0.75, TAIL_Z + 0.3);
  }

  // ================= glasshouse / cab =================
  const GH_W = HW * 2 - 0.1;
  const glasshouse = new THREE.Shape();
  glasshouse.moveTo(-1.02, BELT_Y - 0.02);
  glasshouse.lineTo(-0.38, ROOF_Y - 0.02);
  glasshouse.lineTo(0.78, ROOF_Y - 0.02);
  glasshouse.lineTo(0.84, BELT_Y - 0.02);
  glasshouse.closePath();
  add(chaserProfile(glasshouse, GH_W, 0.03), windshieldMat, 0, 0, 0);
  rbox(GH_W + 0.06, 0.1, 1.3, 0.04, paint, 0, ROOF_Y + 0.02, 0.19);                              // roof
  rbox(GH_W, 0.06, 0.22, 0.02, blackMat, 0, ROOF_Y - 0.05, -0.5, { x: 0.35 });                   // sun visor strip
  for (const s of [-1, 1]) {
    box(0.1, 0.99, 0.12, paint, s * 1.03, 2.22, -0.70, { x: 0.70 });                             // A pillar
    box(0.1, 0.76, 0.14, paint, s * 1.03, 2.23, -0.05);                                          // B pillar
    box(0.1, 0.80, 0.18, paint, s * 1.03, 2.23, 0.81, { x: -0.08 });                             // C pillar
  }
  // interior seen through the glass
  rbox(1.9, 0.04, 1.8, 0.02, interiorMat, 0, 1.87, -0.1);
  rbox(1.9, 0.2, 0.28, 0.05, interiorMat, 0, 1.97, -0.68);                                       // dash
  rbox(0.28, 0.2, 0.9, 0.05, interiorMat, 0, 1.98, -0.25);                                       // console
  add(new THREE.TorusGeometry(0.2, 0.03, 5, 14), interiorMat, -0.48, 2.06, -0.55, { x: -0.9 });   // steering wheel
  for (const s of [-1, 1]) {
    rbox(0.6, 0.14, 0.6, 0.05, seatMat, s * 0.48, 1.98, -0.4);
    rbox(0.6, 0.7, 0.14, 0.08, seatMat, s * 0.48, 2.28, -0.12, { x: 0.15 });
    rbox(0.26, 0.2, 0.1, 0.04, seatMat, s * 0.48, 2.7 - 0.1, -0.05, { x: 0.15 });
  }
  rbox(1.9, 0.14, 0.55, 0.05, seatMat, 0, 1.98, 0.42);                                           // rear bench
  rbox(1.9, 0.62, 0.12, 0.06, seatMat, 0, 2.2, 0.72, { x: 0.1 });

  // ================= door details =================
  for (const s of [-1, 1]) {
    const sx = s * (HW + 0.008);
    for (const z of [-1.0, -0.05, 0.85]) box(0.012, 0.92, 0.012, blackMat, sx, 1.4, z);          // door cut lines
    box(0.012, 0.012, 0.95, blackMat, sx, 0.95, -0.52);
    box(0.012, 0.012, 0.9, blackMat, sx, 0.95, 0.4);
    for (const z of [-0.45, 0.45]) rbox(0.04, 0.05, 0.26, 0.015, chromeMat, s * (HW + 0.015), BELT_Y - 0.12, z);   // handles
    rbox(0.08, 0.14, 2.0, 0.03, blackMat, s * (HW + 0.005), 0.88, -0.08);                         // rocker cladding
    rbox(0.28, 0.07, 1.9, 0.03, blackMat, s * (HW + 0.12), 0.74, -0.08);                          // side step
    for (const z of [-0.8, 0.0, 0.7]) box(0.2, 0.1, 0.06, darkMetalMat, s * (HW + 0.06), 0.8, z);
    for (let i = 0; i < 3; i++) box(0.012, 0.035, 0.34, blackMat, sx, 1.38 + i * 0.07, -1.55);    // fender gills
    chaserStrut(body, V3(s * 1.03, 2.03, -0.95), V3(s * 1.25, 2.1, -1.0), 0.025, blackMat);       // mirror arm
    rbox(0.1, 0.42, 0.22, 0.04, blackMat, s * 1.28, 2.12, -1.0);
    box(0.02, 0.34, 0.18, chromeMat, s * 1.28, 2.12, -0.88);                                      // mirror glass (faces rear)
    // wheel-arch flares
    for (const z of [FRONT_AXLE_Z, REAR_AXLE_Z]) {
      const flare = new THREE.TorusGeometry(ARCH_R + 0.01, 0.06, 5, 18, archLeft - archRight);
      flare.rotateZ(archRight);
      flare.rotateY(-Math.PI / 2);
      add(flare, blackMat, s * (HW + 0.05), WHEEL_Y, z);
    }
    box(0.36, 0.4, 0.03, rubberMat, s * 0.98, 0.65, REAR_AXLE_Z + 0.72);                          // mud flaps
  }
  box(0.014, 0.24, 0.24, darkMetalMat, -(HW + 0.008), 1.45, 0.98);                                 // fuel door
  cyl(0.06, 0.06, 0.02, chromeMat, -(HW + 0.015), 1.45, 0.98, ROT_Z, 10);
  chaserStripedBar(chassis, 0.02, 0.2, 1.7, HW + 0.012, 1.14, -0.1, [0], 4, false, paint);        // reflective door stripes
  chaserStripedBar(chassis, 0.02, 0.2, 1.7, -(HW + 0.012), 1.14, -0.1, [1], 4, false, paint);

  // ================= hood, grille, lights, bumper =================
  rbox(0.8, 0.12, 0.9, 0.05, paint, 0, 1.76, -1.95, { x: -0.064 });                              // hood scoop
  box(0.6, 0.08, 0.03, blackMat, 0, 1.75, -2.41);
  rbox(1.9, 0.04, 0.2, 0.02, blackMat, 0, 1.79, -1.1);                                            // cowl / wiper tray
  rbox(1.4, 0.62, 0.12, 0.05, blackMat, 0, 1.38, -2.98);                                          // grille housing
  for (let i = 0; i < 5; i++) box(1.28, 0.045, 0.05, chromeMat, 0, 1.18 + i * 0.12, -3.05);       // grille slats
  box(0.24, 0.1, 0.03, chromeMat, 0, 1.38, -3.08);
  for (const s of [-1, 1]) {
    rbox(0.46, 0.3, 0.1, 0.04, blackMat, s * 0.86, 1.42, -2.99);                                   // headlamp housing
    rbox(0.38, 0.22, 0.04, 0.04, lightMat, s * 0.86, 1.42, -3.04);                                 // headlamp lens
    rbox(0.3, 0.08, 0.04, 0.02, amberLightMat, s * 0.86, 1.2, -3.03);                              // indicator
  }
  rbox(2.3, 0.34, 0.3, 0.07, blackMat, 0, 0.98, -3.12);                                            // steel bumper
  rbox(0.55, 0.2, 0.24, 0.04, darkMetalMat, 0, 0.98, -3.3);                                        // winch
  box(0.34, 0.05, 0.1, alumMat, 0, 0.97, -3.42);                                                   // fairlead
  for (const s of [-1, 1]) {
    box(0.08, 0.12, 0.2, hookMat, s * 0.9, 0.84, -3.3);                                            // tow hooks
    cyl(0.07, 0.07, 0.04, lightMat, s * 0.95, 0.98, -3.28, ROT_X, 14);                            // fog lamps
    // bull bar
    cyl(0.045, 0.045, 0.72, alumMat, s * 0.62, 1.5, -3.22, null, 10);
    sph(0.06, alumMat, s * 0.62, 1.86, -3.22);
    chaserStrut(body, V3(s * 0.62, 1.8, -3.22), V3(s * 0.62, 1.6, -2.97), 0.035, alumMat);
    cyl(0.12, 0.12, 0.1, blackMat, s * 0.3, 1.86, -3.3, ROT_X, 14);                                // driving lamps
    cyl(0.095, 0.095, 0.04, lightMat, s * 0.3, 1.86, -3.36, ROT_X, 14);
  }
  cyl(0.045, 0.045, 1.3, alumMat, 0, 1.86, -3.22, ROT_Z, 10);
  cyl(0.03, 0.03, 1.24, alumMat, 0, 1.5, -3.22, ROT_Z, 8);
  // snorkel
  chaserStrut(body, V3(1.12, 1.3, -1.08), V3(1.12, 2.55, -0.98), 0.055, blackMat);
  rbox(0.14, 0.2, 0.2, 0.05, blackMat, 1.12, 2.62, -0.95);

  // ================= rear bumper, hitch =================
  rbox(2.3, 0.32, 0.34, 0.06, blackMat, 0, 0.95, 3.33);
  chaserStripedBar(chassis, 1.8, 0.12, 0.02, 0, 0.95, 3.51, [4], 4, false, blackMat);
  box(0.2, 0.2, 0.4, darkMetalMat, 0, 0.78, 3.55);                                                 // hitch receiver

  // ================= roof: light bar, rails, weather station =================
  rbox(1.5, 0.12, 0.22, 0.03, blackMat, 0, ROOF_Y + 0.13, -0.2);
  addRotatingBeacon(chassis, -0.45, ROOF_Y + 0.2, -0.2);
  addRotatingBeacon(chassis, 0.45, ROOF_Y + 0.2, -0.2, Math.PI / 2);
  for (const s of [-1, 1]) {
    box(0.05, 0.05, 1.1, blackMat, s * 0.8, ROOF_Y + 0.13, 0.25);
    for (const z of [-0.2, 0.7]) box(0.08, 0.07, 0.08, blackMat, s * 0.8, ROOF_Y + 0.08, z);
  }
  box(1.7, 0.05, 0.05, blackMat, 0, ROOF_Y + 0.15, 0.65);
  rbox(0.5, 0.05, 0.04, 0.015, redLightMat, 0, ROOF_Y - 0.12, 0.83);                              // third brake lamp
  // anemometer mast
  const MX = 0.55, MZ = 0.6, MY = ROOF_Y + 1.1;
  cyl(0.025, 0.03, 1.05, alumMat, MX, ROOF_Y + 0.62, MZ, null, 8);
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    const ex = MX + Math.cos(a) * 0.22, ez = MZ + Math.sin(a) * 0.22;
    chaserStrut(body, V3(MX, MY, MZ), V3(ex, MY, ez), 0.012, alumMat);
    sph(0.055, alumMat, ex, MY, ez);
  }
  box(0.5, 0.02, 0.02, alumMat, MX, ROOF_Y + 0.85, MZ);                                            // wind vane
  box(0.015, 0.12, 0.14, alumMat, MX, ROOF_Y + 0.88, MZ + 0.22);
  for (let i = 0; i < 4; i++) cyl(0.09, 0.09, 0.018, whiteMat, MX, ROOF_Y + 0.3 + i * 0.05, MZ, null, 14);   // radiation shield
  cyl(0.1, 0.12, 0.05, blackMat, -0.5, ROOF_Y + 0.12, 0.55, null, 12);                              // GPS dome
  sph(0.11, whiteMat, -0.5, ROOF_Y + 0.15, 0.55);
  cyl(0.05, 0.07, 0.07, blackMat, -0.9, ROOF_Y + 0.1, 0.75, null, 8);                               // whip antenna
  cyl(0.012, 0.016, 1.6, blackMat, -0.9, ROOF_Y + 0.88, 0.75, null, 5);

  // ================= bed: probe rack with 5 pods =================
  const RACK_Z0 = 1.05, RACK_Z1 = 3.05, RACK_BASE = 1.58, RACK_TOP = 2.62, RX = 0.88;
  const rackMidZ = (RACK_Z0 + RACK_Z1) / 2;
  box(1.84, 0.06, 2.1, darkMetalMat, 0, RACK_BASE, rackMidZ);
  for (const z of [1.3, 2.05, 2.8]) box(0.12, 0.4, 0.12, darkMetalMat, 0, 1.38, z);                // base legs
  let rearBeaconIndex = 0;
  for (const s of [-1, 1]) {
    for (const z of [RACK_Z0, RACK_Z1]) box(0.08, RACK_TOP - RACK_BASE, 0.08, darkMetalMat, s * RX, (RACK_TOP + RACK_BASE) / 2, z);
    box(0.06, 0.06, RACK_Z1 - RACK_Z0 + 0.08, darkMetalMat, s * RX, RACK_TOP, rackMidZ);
    addRotatingBeacon(chassis, s * RX, RACK_TOP + 0.12, RACK_Z1, rearBeaconIndex++ * Math.PI / 2);
  }
  for (const z of [RACK_Z0, RACK_Z1]) box(RX * 2 + 0.08, 0.06, 0.06, darkMetalMat, 0, RACK_TOP, z);
  for (let i = 0; i < 5; i++) box(RX * 2, 0.035, 0.035, darkMetalMat, 0, 1.8 + i * 0.17, RACK_Z0); // headache rack bars
  rbox(1.3, 0.1, 0.12, 0.03, blackMat, 0, RACK_TOP + 0.09, RACK_Z1 + 0.03);                         // rear work-light bar
  for (let i = 0; i < 5; i++) rbox(0.2, 0.06, 0.03, 0.01, lightMat, -0.5 + i * 0.25, RACK_TOP + 0.09, RACK_Z1 + 0.1);
  const podAt = (y, z) => {
    cyl(0.25, 0.25, 1.5, podMat, 0, y, z, ROT_Z, 16);
    for (const s of [-1, 1]) {
      cyl(0.27, 0.27, 0.08, podCapMat, s * 0.79, y, z, ROT_Z, 16);
      cyl(0.262, 0.262, 0.07, podCapMat, s * 0.45, y, z, ROT_Z, 16);
    }
    cyl(0.07, 0.07, 0.04, podCapMat, 0, y + 0.25, z, null, 10);                                      // sensor port
  };
  for (const z of [1.45, 2.05, 2.65]) podAt(1.86, z);       // bottom row (3)
  for (const z of [1.75, 2.35]) podAt(2.29, z);             // top row (2) -> 5 probes total
  for (const x of [-0.5, 0.5]) box(0.07, 0.03, 1.5, strapMat, x, 2.56, 2.05);                       // hold-down straps

  body.flush();

  // ================= wheels =================
  for (const z of [FRONT_AXLE_Z, REAR_AXLE_Z]) for (const s of [-1, 1]) addWheel(group, s * 0.98, WHEEL_Y, z, TIRE_R, TIRE_W);
}
const chaserStripeMats = new Map();
function chaserStripeTexture(repeat, vertical = false) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f2f2ee';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#cf2027';
  if (vertical) ctx.fillRect(0, 0, 64, 32); else ctx.fillRect(0, 0, 32, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (vertical) tex.repeat.set(1, repeat); else tex.repeat.set(repeat, 1);
  tex.anisotropy = 4;
  return tex;
}
function chaserStripedBar(parent, w, h, d, x, y, z, stripeFaces, repeat, vertical, baseMat) {
  const key = repeat + (vertical ? 'v' : 'h');
  let stripeMat = chaserStripeMats.get(key);
  if (!stripeMat) {
    stripeMat = new THREE.MeshStandardMaterial({ map: chaserStripeTexture(repeat, vertical), roughness: 0.5, metalness: 0.1 });
    chaserStripeMats.set(key, stripeMat);
  }
  const mats = [0, 1, 2, 3, 4, 5].map(i => (stripeFaces.includes(i) ? stripeMat : baseMat));
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
function buildHeavyDutyChaser(group, options = {}) {
  group.scale.set(0.8, 0.8, 0.8);
  const TIRE_R = 0.72;
  const WHEEL_Y = ROAD_SURFACE_Y + TIRE_R;
  const FRONT_AXLE_Z = -2.4;
  const REAR_AXLES = [2.45, 3.85];
  const DECK_TOP = 1.77;
  const RADAR_Z = 3.05;
  const paint = new THREE.MeshStandardMaterial({
    color: VEHICLE_TIERS[VEHICLE_TIER_INDEX.DOW6].color,
    metalness: bodyMat.metalness,
    roughness: bodyMat.roughness
  });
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
  const rbox = (w, h, d, r, mat, x, y, z, rot = null, b = body, seg = 1) => add(chaserRoundedBox(w, h, d, r, seg), mat, x, y, z, rot, b);
  for (const s of [-1, 1]) box(0.22, 0.62, 7.9, darkMetalMat, s * 0.55, 1.3, 0.7);
  for (const z of [FRONT_AXLE_Z, ...REAR_AXLES]) {
    add(new THREE.CylinderGeometry(0.1, 0.1, 2.3, 10), darkMetalMat, 0, WHEEL_Y, z, { z: Math.PI / 2 });
    if (z > 0) add(new THREE.SphereGeometry(0.27, 10, 8), darkMetalMat, 0, WHEEL_Y, z);
  }
  for (const s of [-1, 1]) addWheel(group, s * 1.3, WHEEL_Y, FRONT_AXLE_Z, TIRE_R, 0.46);
  for (const z of REAR_AXLES) for (const s of [-1, 1]) { addWheel(group, s * 1.38, WHEEL_Y, z, TIRE_R, 0.36); addWheel(group, s * 0.98, WHEEL_Y, z, TIRE_R, 0.36); }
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
    const flare = new THREE.TorusGeometry(ARCH_R + 0.01, 0.035, 5, 18, archLeft - archRight);
    flare.rotateZ(archRight);
    flare.rotateY(-Math.PI / 2);
    add(flare, blackMat, s * 1.5, WHEEL_Y, FRONT_AXLE_Z);
    box(0.34, 0.012, 0.22, blackMat, s * 1.27, 2.13, -1.85);
  }
  rbox(1.5, 0.9, 0.14, 0.06, noseMat, 0, 1.75, -3.3);
  box(1.22, 0.7, 0.05, blackMat, 0, 1.75, -3.37);
  for (let i = 0; i < 7; i++) box(0.05, 0.66, 0.04, chromeMat, -0.54 + i * 0.18, 1.75, -3.395);
  for (const s of [-1, 1]) {
    rbox(0.62, 0.42, 0.14, 0.05, noseMat, s * 1.1, 1.55, -3.3);
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 14), lightMat, s * 0.98, 1.55, -3.385, { x: Math.PI / 2 });
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10), amberLightMat, s * 1.27, 1.55, -3.385, { x: Math.PI / 2 });
  }
  rbox(3.0, 0.38, 0.46, 0.07, blackMat, 0, 1.1, -3.5, null, body, 2);
  box(1.4, 0.05, 0.36, darkMetalMat, 0, 1.31, -3.5);
  rbox(2.84, 1.15, 2.7, 0.09, paint, 0, 1.825, -0.4, null, body, 2);
  rbox(2.9, 0.2, 2.4, 0.05, blackMat, 0, 1.32, -0.45);
  const greenhouse = new THREE.Shape();
  greenhouse.moveTo(-1.72, 2.38);
  greenhouse.lineTo(-1.36, 3.3);
  greenhouse.lineTo(0.93, 3.3);
  greenhouse.lineTo(0.93, 2.38);
  greenhouse.closePath();
  add(chaserProfile(greenhouse, 2.7, 0.03), windshieldMat, 0, 0, 0);
  rbox(2.84, 0.14, 2.5, 0.07, paint, 0, 3.36, -0.25, null, body, 2);
  rbox(2.76, 0.1, 0.4, 0.05, paint, 0, 3.27, -1.6, { x: -0.12 });
  addRotatingBeacon(chassisGroup, -0.62, 3.5, -0.35);
  addRotatingBeacon(chassisGroup, 0.62, 3.5, -0.35, Math.PI / 2);
  for (const s of [-1, 1]) {
    box(0.12, 0.98, 0.13, paint, s * 1.37, 2.85, -1.54, { x: 0.38 });
    box(0.12, 0.92, 0.16, paint, s * 1.37, 2.85, -0.35);
    box(0.12, 0.92, 0.2, paint, s * 1.37, 2.85, 0.85);
    for (const z of [-1.62, -0.35, 0.85]) box(0.02, 1.0, 0.02, blackMat, s * 1.425, 1.82, z);
    for (const z of [-0.55, 0.55]) box(0.05, 0.06, 0.26, chromeMat, s * 1.44, 2.18, z);
    chaserStrut(body, new THREE.Vector3(s * 1.42, 2.55, -1.62), new THREE.Vector3(s * 1.8, 2.6, -1.7), 0.03, blackMat);
    chaserStrut(body, new THREE.Vector3(s * 1.42, 3.02, -1.55), new THREE.Vector3(s * 1.8, 2.98, -1.7), 0.03, blackMat);
    rbox(0.1, 0.74, 0.42, 0.04, blackMat, s * 1.86, 2.8, -1.72);
    box(0.02, 0.6, 0.34, chromeMat, s * 1.86, 2.8, -1.5);
    box(0.48, 0.05, 0.5, blackMat, s * 1.62, 1.04, -1.2);
    box(0.48, 0.05, 0.5, blackMat, s * 1.62, 1.04, 0.62);
  }
  rbox(2.5, 0.86, 2.0, 0.05, interiorMat, 0, 2.82, -0.3);
  rbox(2.5, 0.3, 0.5, 0.05, interiorMat, 0, 2.55, -1.35);
  for (const s of [-1, 1]) rbox(0.75, 0.85, 0.5, 0.1, seatMat, s * 0.6, 2.75, -0.7);
  rbox(2.2, 0.8, 0.45, 0.1, seatMat, 0, 2.7, 0.5);
  add(new THREE.TorusGeometry(0.22, 0.03, 5, 14), interiorMat, -0.6, 2.7, -1.15, { x: -0.9 });
  rbox(2.84, 0.95, 0.07, 0.03, paint, 0, 2.86, 0.99);
  box(1.3, 0.5, 0.02, windshieldMat, 0, 2.95, 1.03);
  add(new THREE.CylinderGeometry(0.34, 0.34, 1.2, 14), alumMat, 1.25, 0.95, -0.3, { x: Math.PI / 2 });
  for (const z of [-0.75, -0.1]) add(new THREE.TorusGeometry(0.35, 0.02, 5, 14), darkMetalMat, 1.25, 0.95, z);
  rbox(0.52, 0.5, 1.2, 0.05, blackMat, -1.25, 1.0, -0.3);
  rbox(2.96, 0.14, 3.64, 0.04, blackMat, 0, 1.7, 2.8);
  for (const s of [-1, 1]) {
    chaserStripedBar(chassisGroup, 0.1, 0.18, 3.64, s * 1.53, 1.72, 2.8, [0, 1], Math.round(3.64 / 0.45), false, noseMat);
    rbox(0.5, 0.58, 0.6, 0.05, alumMat, s * 1.3, 1.32, 1.35);
    rbox(0.32, 0.5, 0.16, 0.04, blackMat, s * 1.38, 1.4, 4.7);
    box(0.24, 0.4, 0.03, redLightMat, s * 1.38, 1.4, 4.79);
    box(0.55, 0.75, 0.04, rubberMat, s * 1.2, 1.1, 4.6);
  }
  chaserStripedBar(chassisGroup, 3.16, 0.18, 0.1, 0, 1.72, 4.65, [4, 5], Math.round(3.16 / 0.45), false, noseMat);
  box(2.7, 0.22, 0.22, darkMetalMat, 0, 1.0, 4.72);
  rbox(2.3, 0.9, 1.0, 0.07, paint, 0, DECK_TOP + 0.45, 1.6, null, body, 2);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) box(0.03, 0.05, 0.5, blackMat, s * 1.16, 2.0 + i * 0.12, 1.6);
    box(0.08, 0.14, 0.04, chromeMat, s * 0.6, 2.2, 2.12);
  }
  add(new THREE.CylinderGeometry(0.09, 0.09, 0.1, 10), amberLightMat, 0.9, DECK_TOP + 0.95, 1.3);
  add(new THREE.CylinderGeometry(0.022, 0.022, 1.1, 6), trimMat, -0.85, 3.22, 1.35);
  add(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 8), blackMat, -0.85, 3.8, 1.35);
  box(0.3, 0.02, 0.03, chromeMat, -0.85, 3.87, 1.35);
  box(0.03, 0.02, 0.3, chromeMat, -0.85, 3.87, 1.35);
  box(0.02, 0.12, 0.2, blackMat, -0.85, 3.8, 1.5);
  for (const [x, z] of [[-0.95, -1.05], [1.0, 0.55]]) {
    add(new THREE.CylinderGeometry(0.07, 0.09, 0.12, 8), blackMat, x, 3.49, z);
    add(new THREE.CylinderGeometry(0.012, 0.014, 2.3, 5), trimMat, x, 4.7, z);
  }
  add(new THREE.CylinderGeometry(0.66, 0.72, 0.1, 20), darkMetalMat, 0, DECK_TOP + 0.05, RADAR_Z);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 6), chromeMat, Math.cos(a) * 0.56, DECK_TOP + 0.13, RADAR_Z + Math.sin(a) * 0.56);
  }
  const radarGroup = new THREE.Group();
  radarGroup.name = "radarDishGroup";
  radarGroup.position.set(0, DECK_TOP + 0.1, RADAR_Z);
  chassisGroup.add(radarGroup);
  const spin = chaserBatcher(radarGroup);
  const TRUNNION_Y = 1.8;
  const DISH_R = 1.4;
  const DISH_DEPTH = 0.5;
  const DISH_TILT = 0.87;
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
  add(new THREE.CylinderGeometry(0.12, 0.12, 1.4, 10), darkMetalMat, 0, -0.14, 0, { z: Math.PI / 2 }, dishBake);
  add(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 14), darkMetalMat, 0, 0.03, 0, null, dishBake);
  const ribSlope = Math.atan(DISH_DEPTH / DISH_R);
  const ribLen = (DISH_R - 0.22) / Math.cos(ribSlope);
  const ribMid = (0.2 + DISH_R - 0.02) / 2;
  for (let k = 0; k < 8; k++) {
    const m = new THREE.Matrix4().makeRotationY((k / 8) * Math.PI * 2).multiply(chaserMatrix(0, (DISH_DEPTH / DISH_R) * ribMid - 0.16, ribMid, { x: -ribSlope }));
    dishBake.add(new THREE.BoxGeometry(0.05, 0.07, ribLen), dishBlue, m);
  }
  const focus = (DISH_R * DISH_R) / (4 * DISH_DEPTH);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
    chaserStrut(dishBake, new THREE.Vector3(Math.cos(a) * DISH_R, DISH_DEPTH, Math.sin(a) * DISH_R), new THREE.Vector3(0, focus, 0), 0.022, darkMetalMat);
  }
  add(new THREE.ConeGeometry(0.12, 0.3, 10), blackMat, 0, focus + 0.03, 0, { x: Math.PI }, dishBake);
  add(new THREE.CylinderGeometry(0.09, 0.09, 0.26, 10), blackMat, 0, focus + 0.27, 0, null, dishBake);
  body.flush();
  spin.flush();
  dishBake.flush();
  group.userData.radarGroup = radarGroup;
  if (options.remote) createChaserStabilizers(group);
  return radarGroup;
}
function createChaserStabilizers(group, { raxEnds = false } = {}) {
  const stabilizerGroup = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0x101316, metalness: 0.6, roughness: 0.4 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x2b3034, metalness: 0.6, roughness: 0.45 });
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xffb52e, emissive: 0xff6a00, emissiveIntensity: 1.5 });
  const fixed = chaserBatcher(stabilizerGroup);
  const { front, rear } = RAX_DIMS.stabilizerMounts;
  const legPositions = raxEnds
    ? [[front[0], front[1], false], [rear[0], rear[1], true]]
    : [[-1.55, -3.5, false], [1.55, -3.5, false], [-1.8, 1.05, true], [1.8, 1.05, true]];
  for (const [x, z, rear] of legPositions) {
    fixed.add(chaserRoundedBox(0.4, 0.6, 0.4, 0.05), postMat, chaserMatrix(x, rear ? 1.72 : 1.1, z));
    if (rear && !raxEnds) fixed.add(new THREE.BoxGeometry(0.34, 0.22, 0.36), postMat, chaserMatrix(Math.sign(x) * 1.68, 1.72, z));
    if (raxEnds) {
      const centerMount = Math.abs(x) < 0.01;
      const beamWidth = centerMount ? 1.3 : Math.abs(x) - 0.5;
      const beamX = centerMount ? 0 : Math.sign(x) * (0.5 + beamWidth / 2);
      fixed.add(chaserRoundedBox(beamWidth, 0.14, 0.18, 0.02), postMat,
        chaserMatrix(beamX, rear ? 1.65 : 1.35, z));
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
  stabilizerGroup.userData.applyDeploymentProgress = (progress) => {
    const t = THREE.MathUtils.smoothstep(THREE.MathUtils.clamp(Number(progress) || 0, 0, 1), 0, 1);
    stabilizerGroup.visible = true;
    stabilizerGroup.children.forEach((child) => {
      if (child.userData.isChaserStabilizerLeg) child.position.y = THREE.MathUtils.lerp(2.0, 1.3, t);
    });
  };
  return stabilizerGroup;
}
const TIV_DEPLOY_TIME = 5;
const DEV_DEPLOY_TIME = 5;
const TIV_ARMOR_COVER_THRESHOLD = 0.55;
const AIV_DEPLOY_TIME = 3.5;

let impactShake = 0;
let deployBlocked = false;
let vehicleTornadoPhysics = null;
let vehicleTornadoPhysicsTier = -1;

let tivDeploymentState = 'retracted';
let tivDeploymentProgress = 0;
let tivDeploymentButton = null;
const chaserDeploymentButton = null;
let tivDeploymentArmor = null;
let devDeploymentState = 'retracted';
let devDeploymentProgress = 0;
let devDeploymentButton = null;
let devDeploymentArmor = null;
let devDeploymentBody = null;
let dom2DeploymentState = 'retracted', dom2DeploymentProgress = 0;
let dom2DeploymentButton = null, dom2DeploymentArmor = null, dom2DeploymentBody = null, dom2ArmorPosedProgress = -1;
let dom3DeploymentState = 'retracted', dom3DeploymentProgress = 0;
let dom3DeploymentButton = null, dom3DeploymentArmor = null, dom3DeploymentBody = null, dom3ArmorPosedProgress = -1;
let dom1DeploymentState = 'retracted', dom1DeploymentProgress = 0;
let dom1DeploymentArmor = null, dom1DeploymentBody = null, dom1ArmorPosedProgress = -1;
let taDeploymentState = 'retracted', taDeploymentProgress = 0, taDeploymentBody = null;
let titusDeploymentState = 'retracted', titusDeploymentProgress = 0, titusDeploymentArmor = null, titusArmorPosedProgress = -1;
let devArmorPosedProgress = -1;
const DEV_DEPLOY_LOWERING = 0.2;
const DEV_DEPLOY_LOWER_DISTANCE = 0.15;
const tivDeploymentAnchor = new THREE.Vector3();
const TIV_DEPLOY_LOWERING = 0.2;
const TIV_DEPLOY_LOWER_DISTANCE = 0.15;
let aivDeploymentState = 'retracted';
let aivDeploymentProgress = 0;
let aivDeploymentButton = null;
let aivDeploymentArms = null;
let aivDeploymentBody = null;
const aivDeploymentAnchor = new THREE.Vector3();
let aivArmorPosedProgress = -1;
let aivLowerPosedProgress = -1;
const tivWheels = [];
let vehicleBuildStep = 0;
async function buildLoadingVehicle(label, build) {
  vehicleBuildStep++;
  await yieldLoadingFrame(`Building vehicle ${vehicleBuildStep} of ${VEHICLE_TIERS.length}: ${label}...`);
  return build();
}
await buildLoadingVehicle('Sedan', () => buildTwistexStyleCar(vehicleStyleGroups[VEHICLE_TIER_INDEX.SEDAN]));
await buildLoadingVehicle('Probe-Truck', () => buildProbeTruck(vehicleStyleGroups[VEHICLE_TIER_INDEX.PROBE_TRUCK]));
await buildLoadingVehicle('DOM2', () => buildDominator2(vehicleStyleGroups[VEHICLE_TIER_INDEX.DOM2], addRotatingBeacon, { ground: ROAD_SURFACE_Y }));
dom2DeploymentArmor = vehicleStyleGroups[VEHICLE_TIER_INDEX.DOM2].userData.devDeploymentArmor;
dom2DeploymentBody = vehicleStyleGroups[VEHICLE_TIER_INDEX.DOM2].userData.devDeploymentBody;
const aivBody = await buildLoadingVehicle('AIV', () => buildMIV(vehicleStyleGroups[VEHICLE_TIER_INDEX.AIV]));
aivDeploymentBody = aivBody;
aivDeploymentBody.position.y = ROAD_SURFACE_Y;
aivDeploymentArms = aivBody.userData.aivDeploymentArms;
deployAIVArms(aivDeploymentArms,0);
const tivOpts = { ground: ROAD_SURFACE_Y, lamps: { head: lightMat, tail: redLightMat, amber: amberLightMat } };
const tivBody = await buildLoadingVehicle('TIV-2', () => buildTIV(vehicleStyleGroups[VEHICLE_TIER_INDEX.TIV], tivOpts));
await buildLoadingVehicle('Dow-6', () => buildDow6(vehicleStyleGroups[VEHICLE_TIER_INDEX.DOW6]));
await buildLoadingVehicle('DIV', () => buildDevInterceptor(vehicleStyleGroups[DEV_TIER_INDEX], addRotatingBeacon, { ground: ROAD_SURFACE_Y }));
devDeploymentArmor = vehicleStyleGroups[DEV_TIER_INDEX].userData.devDeploymentArmor;
devDeploymentBody = vehicleStyleGroups[DEV_TIER_INDEX].userData.devDeploymentBody;

await buildLoadingVehicle('DOM3', () => buildDominator3(vehicleStyleGroups[DOM3_TIER_INDEX], addRotatingBeacon, { ground: ROAD_SURFACE_Y }));
dom3DeploymentArmor = vehicleStyleGroups[DOM3_TIER_INDEX].userData.devDeploymentArmor;
dom3DeploymentBody  = vehicleStyleGroups[DOM3_TIER_INDEX].userData.devDeploymentBody;
await buildLoadingVehicle('DOM1', () => buildDominator1(vehicleStyleGroups[DOM1_TIER_INDEX], addRotatingBeacon, { ground: ROAD_SURFACE_Y }));
dom1DeploymentArmor = vehicleStyleGroups[DOM1_TIER_INDEX].userData.devDeploymentArmor;
dom1DeploymentBody = vehicleStyleGroups[DOM1_TIER_INDEX].userData.devDeploymentBody;
await buildLoadingVehicle('RaXPol', () => buildRax(vehicleStyleGroups[RAX_TIER_INDEX], {
  ground: ROAD_SURFACE_Y,
  paintColor: RAX_VEHICLE_TIER.color,
  addRotatingBeacon
}));
await buildLoadingVehicle('TA', () => buildTA(vehicleStyleGroups[TA_TIER_INDEX], { ground: ROAD_SURFACE_Y }));
taDeploymentBody = vehicleStyleGroups[TA_TIER_INDEX].userData.devDeploymentBody;
vehicleStyleGroups[TA_TIER_INDEX].traverse(o => { if (o.userData.isVehicleWheel) suspensionWheels.push(o); }); // road bounce
await buildLoadingVehicle('TITUS', () => buildTitus(vehicleStyleGroups[TITUS_TIER_INDEX], { ground: ROAD_SURFACE_Y }));
titusDeploymentArmor = vehicleStyleGroups[TITUS_TIER_INDEX].userData.titusDeploymentArmor;
vehicleStyleGroups.forEach(group => group.traverse(object => {
  if (object.userData.isVehicleWheel) vehicleWheels.push(object);
}));
tivDeploymentArmor = createTIVDeploymentArmor(vehicleStyleGroups[VEHICLE_TIER_INDEX.TIV], tivOpts);
vehicleStyleGroups.forEach(g => { g.position.y = 0; });
chaserStabilizers = createChaserStabilizers(vehicleStyleGroups[VEHICLE_TIER_INDEX.DOW6]);
const raxStabilizers = createChaserStabilizers(vehicleStyleGroups[RAX_TIER_INDEX], { raxEnds: true });
vehicleStyleGroups[RAX_TIER_INDEX].userData.applyDeploymentProgress = raxStabilizers.userData.applyDeploymentProgress;
const vehicleCollisionBounds = vehicleStyleGroups.map(group => measureVehicleFootprint(vehicleGroup, group));
const vehicleLightBeams = [], vehicleWarningRotators = [];
const vehicleLampLensMaterials = new Set(), vehicleLampReflectorMaterials = new Set(), emergencyBeaconMaterials = new Set(), vehicleTailLightMaterials = new Set();
vehicleStyleGroups.forEach(group => group.traverse(object => {
  if (object.userData.vehicleBeam) vehicleLightBeams.push(object);
  if (object.userData.rotatingWarningLight) vehicleWarningRotators.push(object);
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  for (const material of materials) {
    if (material?.userData?.vehicleLampLens) vehicleLampLensMaterials.add(material);
    if (material?.userData?.vehicleLampReflector) vehicleLampReflectorMaterials.add(material);
    if (material?.userData?.emergencyBeacon) emergencyBeaconMaterials.add(material);
    if (material?.userData?.vehicleTailLight) vehicleTailLightMaterials.add(material);
  }
}));
function createDeployButton(id, text, background, onClick) {
  const button = document.createElement('button');
  button.id = id;
  button.innerHTML = '<span class="deployment-lamp" aria-hidden="true"></span><span class="deployment-label"></span>';
  button.querySelector('.deployment-label').textContent = text;
  button.style.cssText = 'display:none;';
  button.addEventListener('click', onClick);
  const host = document.getElementById('quickActions');
  (host || document.body).appendChild(button);
  return button;
}
tivDeploymentButton = createDeployButton('tivDeploymentButton', 'DEPLOY', 'linear-gradient(135deg, #252a2e, #111417)', () => pressDeployButton());
function setDeploymentButtonState(button, label, state, disabled) {
  if (!button) return;
  const labelEl = button.querySelector('.deployment-label');
  if (labelEl) labelEl.textContent = label;
  button.dataset.state = state;
  button.disabled = disabled;
  button.setAttribute('aria-pressed', String(state === 'deployed'));
}
function isDeploymentBusyOrDeployed() {
  if (currentTierIndex === DOM1_TIER_INDEX) return dom1DeploymentState !== 'retracted';
  if (currentTierIndex === VEHICLE_TIER_INDEX.DOM2) return dom2DeploymentState !== 'retracted';
  if (currentTierIndex === DOM3_TIER_INDEX) return dom3DeploymentState !== 'retracted';
  if (currentTierIndex === DEV_TIER_INDEX) return devDeploymentState !== 'retracted';
  if (currentTierIndex === VEHICLE_TIER_INDEX.DOW6 || currentTierIndex === RAX_TIER_INDEX) return chaserDeploymentState !== 'retracted';
  if (currentTierIndex === VEHICLE_TIER_INDEX.TIV) return tivDeploymentState !== 'retracted';
  if (currentTierIndex === VEHICLE_TIER_INDEX.AIV) return aivDeploymentState !== 'retracted';
  if (currentTierIndex === TA_TIER_INDEX) return taDeploymentState !== 'retracted';
  if (currentTierIndex === TITUS_TIER_INDEX) return titusDeploymentState !== 'retracted';
  return false;
}
function updateEngineToggleButton() {
  if (!engineToggleButton) return;
  const isMoving = Math.abs(vehicle.velocity) > 0.5 || Math.hypot(vehicle.externalVelocity.x, vehicle.externalVelocity.z) > 0.5;
  const deploymentLocked = isDeploymentBusyOrDeployed();
  engineToggleButton.textContent = engineStarted ? 'ENGINE ON' : 'ENGINE OFF';
  engineToggleButton.classList.toggle('is-on', engineStarted);
  engineToggleButton.setAttribute('aria-pressed', String(engineStarted));
  engineToggleButton.disabled = isMoving || deploymentLocked;
  engineToggleButton.title = deploymentLocked
    ? 'Engine controls are locked while deployed or deploying'
    : isMoving
      ? 'Stop the vehicle before changing engine state'
      : engineStarted
        ? 'Turn the engine off'
        : 'Turn the engine on';
}
function toggleEngine() {
  updateEngineToggleButton();
  if (engineToggleButton?.disabled) return;
  engineStarted = !engineStarted;
  if (engineStarted) {
    ignitionSound.currentTime = 0;
    ignitionSound.play().catch(() => {});
  } else {
    ignitionSound.pause();
    ignitionSound.currentTime = 0;
    stopDrivingAudio();
  }
  updateEngineToggleButton();
  updateTIVDeploymentButton();
  updateAIVDeploymentButton();
  updateChaserDeploymentButton();
  updateDevDeploymentButton();
  updateDom2DeploymentButton();
  updateDom3DeploymentButton();
}
engineToggleButton?.addEventListener('click', toggleEngine);
function pressDeployButton() {
  if (currentTierIndex === DOM1_TIER_INDEX) toggleDom1Deployment();
  else if (currentTierIndex === DEV_TIER_INDEX) toggleDevDeployment();
  else if (currentTierIndex === VEHICLE_TIER_INDEX.DOW6 || currentTierIndex === RAX_TIER_INDEX) toggleChaserDeployment();
  else if (currentTierIndex === VEHICLE_TIER_INDEX.TIV) toggleTIVDeployment();
  else if (currentTierIndex === VEHICLE_TIER_INDEX.AIV) toggleAIVDeployment();
  else if (currentTierIndex === VEHICLE_TIER_INDEX.DOM2) toggleDom2Deployment();
  else if (currentTierIndex === DOM3_TIER_INDEX) toggleDom3Deployment();
  else if (currentTierIndex === TA_TIER_INDEX) toggleTADeployment();
  else if (currentTierIndex === TITUS_TIER_INDEX) toggleTitusDeployment();
}
function updateVehicleLightsButton() {
  if (!lightsToggleButton) return;
  lightsToggleButton.classList.toggle('is-on', vehicleLightsOn);
  lightsToggleButton.setAttribute('aria-pressed', String(vehicleLightsOn));
  lightsToggleButton.title = vehicleLightsOn ? 'Turn headlights and blinkers off (G)' : 'Turn headlights and blinkers on (G)';
}
lightsToggleButton?.addEventListener('click', () => {
  vehicleLightsOn = !vehicleLightsOn;
  leftHeadlight.intensity = rightHeadlight.intensity = vehicleLightsOn ? HEADLIGHT_INTENSITY : 0;
  updateVehicleLightsButton();
});
updateVehicleLightsButton();
// ===================== WINDSHIELD WIPER =====================
const WIPER_SWEEP_TIME = 0.85;   // seconds for one up or down stroke
const WIPER_MAX_ANGLE  = 95;     // degrees swept (0 = lying along the bottom edge)
const WIPER_INTERVAL   = 1.5;   // pause at rest between wipes in green mode

const wiperStyle = document.createElement('style');
wiperStyle.textContent = `
  #wiper{position:fixed;right:0;bottom:0;width:0;height:0;z-index:5;pointer-events:none;
         transform-origin:0 0;will-change:transform}
  #wiper .wArm{position:absolute;left:calc(var(--wl) * -1);top:-2px;width:var(--wl);height:4px;
         background:linear-gradient(90deg,#1b1e22,#3a4046 60%,#1b1e22);border-radius:2px;
         box-shadow:0 1px 3px rgba(0,0,0,.6)}
  #wiper .wBlade{position:absolute;left:calc(var(--wl) * -1);top:-10px;width:calc(var(--wl) * .68);height:6px;
         background:#0b0c0d;border-radius:3px;box-shadow:0 1px 3px rgba(0,0,0,.7)}
  #wiper .wPivot{position:absolute;left:-9px;top:-9px;width:18px;height:18px;border-radius:50%;
         background:radial-gradient(circle at 35% 35%,#6b737a,#15181b);box-shadow:0 1px 4px rgba(0,0,0,.7)}
  #wiperButton{position:relative;width:100%;padding:11px 16px 11px 38px;cursor:pointer;text-align:left;
         border-radius:4px;font:700 15px/1 'Barlow Condensed','Arial Narrow',sans-serif;letter-spacing:.03em;
         color:#e8e5d8;border:1px solid #060808;background:linear-gradient(180deg,#3a444a,#1e2529);
         box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 3px 8px rgba(0,0,0,.6)}
  #wiperButton:active{transform:translateY(1px)}
  #wiperButton .wLamp{position:absolute;left:13px;top:50%;width:11px;height:11px;transform:translateY(-50%);
         border-radius:50%;transition:background .15s,box-shadow .15s}
  #wiperButton[data-mode="off"] .wLamp{background:radial-gradient(circle at 40% 35%,#ffb5ad,#b52b22 55%,#4b1110);
         box-shadow:0 0 8px rgba(255,74,58,.7),0 0 0 2px #0a0c0d}
  #wiperButton[data-mode="single"] .wLamp{background:radial-gradient(circle at 40% 35%,#fff2bb,#d69b20 55%,#60400d);
         box-shadow:0 0 8px #e4ad35,0 0 0 2px #0a0c0d}
  #wiperButton[data-mode="auto"] .wLamp{background:radial-gradient(circle at 40% 35%,#c9ffd9,#4dff88 55%,#168a43);
         box-shadow:0 0 10px #4dff88,0 0 0 2px #0a0c0d}
`;
document.head.appendChild(wiperStyle);

const wiperEl = document.createElement('div');
wiperEl.id = 'wiper';
wiperEl.innerHTML = '<div class="wArm"></div><div class="wBlade"></div><div class="wPivot"></div>';
document.body.appendChild(wiperEl);
let wiperLen = 0;
function sizeWiper() {
  wiperLen = window.innerWidth;
  wiperEl.style.setProperty('--wl', wiperLen + 'px');
}
sizeWiper();
window.addEventListener('resize', sizeWiper);

const wiperButton = document.createElement('button');
wiperButton.id = 'wiperButton';
wiperButton.type = 'button';
wiperButton.innerHTML = '<span class="wLamp"></span><span class="wLabel"></span>';
wiperButton.title = 'Change wiper mode (Z)';

(function mountWiperButton() {
  const host = document.getElementById('quickActions');
  if (host) host.appendChild(wiperButton);
  else { wiperButton.style.cssText += ';position:fixed;left:12px;bottom:90px;z-index:60'; document.body.appendChild(wiperButton); }
})();

let wiperMode = 'off';        // off (red) | single (yellow) | auto (green)
let wiperPhase = 'rest';      // rest | up | down
let wiperT = 0, wiperPause = 0, wiperAngle = 0, wiperRunning = false, wiperLast = 0;
const LABELS = { off: 'WIPER: OFF', single: 'WIPER: ONCE', auto: 'WIPER: AUTO' };

function setWiperMode(mode) {
  wiperMode = mode;
  wiperButton.dataset.mode = mode;
  wiperButton.querySelector('.wLabel').textContent = LABELS[mode];
  if (mode === 'auto') wiperPause = WIPER_INTERVAL;   // start wiping immediately
  startWiperLoop();
}
wiperButton.addEventListener('click', () => {
  // red -> yellow -> green -> red   (yellow also returns to red by itself after one wipe)
  setWiperMode(wiperMode === 'off' ? 'single' : wiperMode === 'single' ? 'auto' : 'off');
});

const wiperEase = t => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(Math.max(t, 0), 1));
function wiperStep(now) {
  const dt = Math.min((now - wiperLast) / 1000, 0.05);
  wiperLast = now;
  const prevAngle = wiperAngle;
  if (wiperPhase === 'rest') {
    if (wiperMode === 'single') { wiperPhase = 'up'; wiperT = 0; }
    else if (wiperMode === 'auto') {
      wiperPause += dt;
      if (wiperPause >= WIPER_INTERVAL) { wiperPhase = 'up'; wiperT = 0; }
    }
  }
  if (wiperPhase === 'up') {
    wiperT += dt / WIPER_SWEEP_TIME;
    wiperAngle = wiperEase(wiperT) * WIPER_MAX_ANGLE;
    if (wiperT >= 1) { wiperPhase = 'down'; wiperT = 0; }
  } else if (wiperPhase === 'down') {
    wiperT += dt / WIPER_SWEEP_TIME;
    wiperAngle = (1 - wiperEase(wiperT)) * WIPER_MAX_ANGLE;
    if (wiperT >= 1) {
      wiperPhase = 'rest'; wiperAngle = 0; wiperPause = 0;
      if (wiperMode === 'single') setWiperMode('off');   // one wipe done -> back to red
    }
  }
  if (wiperAngle !== prevAngle) windowDrops.wipe(prevAngle * Math.PI / 180, wiperAngle * Math.PI / 180, wiperLen);
  wiperEl.style.transform = `rotate(${wiperAngle}deg)`;   // clockwise: left-lying -> pointing up
  if (wiperMode !== 'off' || wiperPhase !== 'rest') requestAnimationFrame(wiperStep);
  else wiperRunning = false;
}
function startWiperLoop() {
  if (wiperRunning) return;
  wiperRunning = true;
  wiperLast = performance.now();
  requestAnimationFrame(wiperStep);
}
setWiperMode('off');
function toggleTIVDeployment() {
  if (currentTierIndex !== VEHICLE_TIER_INDEX.TIV) return;
  if (tivDeploymentState === 'deploying' || tivDeploymentState === 'retracting') return;
  if (tivDeploymentState === 'retracted') {
    if (!engineStarted || !canStartDeploy()) return;
    vehicle.velocity = 0;
    stopDrivingAudio();
    tivDeploymentState = 'deploying';
  } else if (tivDeploymentState === 'deployed') {
    tivDeploymentState = 'retracting';
  }
}
let tivArmorPosedProgress=-1;
let tivLowerPosedProgress=-1;
function updateTIVDeployment(dt){
  if(currentTierIndex!==VEHICLE_TIER_INDEX.TIV){tivDeploymentState='retracted';tivDeploymentProgress=0;return;}
  if(tivDeploymentState==='deploying')tivDeploymentProgress=THREE.MathUtils.clamp(tivDeploymentProgress+dt/TIV_DEPLOY_TIME,0,1);
  else if(tivDeploymentState==='retracting')tivDeploymentProgress=THREE.MathUtils.clamp(tivDeploymentProgress-dt/TIV_DEPLOY_TIME,0,1);
  tivDeploymentArmor.visible=true;
  const lowerProgress = THREE.MathUtils.smoothstep(tivDeploymentProgress, 0, TIV_DEPLOY_LOWERING);
  const armorProgress = THREE.MathUtils.clamp((tivDeploymentProgress - TIV_DEPLOY_LOWERING) / (1 - TIV_DEPLOY_LOWERING), 0, 1);
  // Lower the chassis and armor together; axles and wheels stay at ride height.
  const loweredBodyY = ROAD_SURFACE_Y - TIV_DEPLOY_LOWER_DISTANCE * lowerProgress;
  tivBody.position.y = loweredBodyY;
  tivDeploymentArmor.position.y = loweredBodyY;
  if(armorProgress!==tivArmorPosedProgress || lowerProgress!==tivLowerPosedProgress){
    if(armorProgress!==tivArmorPosedProgress){
      deployTIVArmor(tivDeploymentArmor,armorProgress);
      tivArmorPosedProgress=armorProgress;
    }
    vehicleCollisionBounds[VEHICLE_TIER_INDEX.TIV]=measureVehicleFootprint(vehicleGroup,vehicleStyleGroups[VEHICLE_TIER_INDEX.TIV]);
    tivLowerPosedProgress=lowerProgress;
  }
  if(tivDeploymentState==='deploying'&&tivDeploymentProgress>=1){tivDeploymentState='deployed';tivDeploymentProgress=1;tivDeploymentAnchor.copy(vehicle.position);vehicle.velocity=0;}
  if(tivDeploymentState==='retracting'&&tivDeploymentProgress<=0){tivDeploymentState='retracted';tivDeploymentProgress=0;vehicle.velocity=0;}
  updateTIVDeploymentButton();
}
function updateTIVDeploymentButton() {
  if (!tivDeploymentButton) return;
  const vehicleNameByTier = {
    [DOM1_TIER_INDEX]: 'DOM1',
    [RAX_TIER_INDEX]: 'RaXPOL',
    [VEHICLE_TIER_INDEX.DOM2]: 'DOM2',
    [DOM3_TIER_INDEX]: 'DOM3',
    [VEHICLE_TIER_INDEX.AIV]: 'TIV-1',
    [VEHICLE_TIER_INDEX.TIV]: 'TIV-2',
    [DEV_TIER_INDEX]: 'DIV',
    [VEHICLE_TIER_INDEX.DOW6]: 'DOW-6',
    [TA_TIER_INDEX]: 'TA',
    [TITUS_TIER_INDEX]: 'TITUS',
  };
  const vehicleName = vehicleNameByTier[currentTierIndex];
  if (!vehicleName) { tivDeploymentButton.style.display = 'none'; return; }
  tivDeploymentButton.style.display = 'block';
  const state = getCurrentDeploymentState();
  const progress = getCurrentDeploymentProgress();
  const duration = currentTierIndex === VEHICLE_TIER_INDEX.AIV ? AIV_DEPLOY_TIME
    : currentTierIndex === VEHICLE_TIER_INDEX.DOW6 || currentTierIndex === RAX_TIER_INDEX ? CHASER_DEPLOY_TIME
    : currentTierIndex === VEHICLE_TIER_INDEX.TIV ? TIV_DEPLOY_TIME : DEV_DEPLOY_TIME;
  if (state === 'retracted') setDeploymentButtonState(tivDeploymentButton, !engineStarted ? 'START ENGINE' : deployBlocked ? 'STOP TO DEPLOY' : `${vehicleName} OFF`, 'retracted', !engineStarted || deployBlocked);
  else if (state === 'deploying') setDeploymentButtonState(tivDeploymentButton, `${vehicleName} ARMING ${Math.ceil(duration - progress * duration)}s`, 'transitioning', true);
  else if (state === 'deployed') setDeploymentButtonState(tivDeploymentButton, `${vehicleName} ON`, 'deployed', false);
  else if (state === 'retracting') setDeploymentButtonState(tivDeploymentButton, `${vehicleName} DISARMING ${Math.ceil(progress * duration)}s`, 'transitioning', true);
}
function toggleAIVDeployment(){
  if (currentTierIndex !== VEHICLE_TIER_INDEX.AIV) return;
  if (aivDeploymentState === 'deploying' || aivDeploymentState === 'retracting') return;
  if (aivDeploymentState === 'retracted') {
    if (!engineStarted || !canStartDeploy()) return;
    vehicle.velocity = 0;
    stopDrivingAudio();
    aivDeploymentState = 'deploying';
  } else if (aivDeploymentState === 'deployed') {
    aivDeploymentState = 'retracting';
  }
}
function updateAIVDeployment(dt){
  if(!aivDeploymentArms||!aivDeploymentBody)return;
  if(currentTierIndex!==VEHICLE_TIER_INDEX.AIV){
    aivDeploymentState='retracted';
    aivDeploymentProgress=0;
    aivDeploymentBody.position.y=ROAD_SURFACE_Y;
    if(aivArmorPosedProgress!==0||aivLowerPosedProgress!==0){
      deployAIVArms(aivDeploymentArms,0);
      vehicleCollisionBounds[VEHICLE_TIER_INDEX.AIV]=measureVehicleFootprint(vehicleGroup,vehicleStyleGroups[VEHICLE_TIER_INDEX.AIV]);
      aivArmorPosedProgress=0;
      aivLowerPosedProgress=0;
    }
    updateAIVDeploymentButton();
    return;
  }
  if(aivDeploymentState==='deploying')aivDeploymentProgress=THREE.MathUtils.clamp(aivDeploymentProgress+dt/AIV_DEPLOY_TIME,0,1);
  else if(aivDeploymentState==='retracting')aivDeploymentProgress=THREE.MathUtils.clamp(aivDeploymentProgress-dt/AIV_DEPLOY_TIME,0,1);
  const lowerProgress=THREE.MathUtils.smoothstep(aivDeploymentProgress,0,TIV_DEPLOY_LOWERING);
  const armProgress=THREE.MathUtils.clamp((aivDeploymentProgress-TIV_DEPLOY_LOWERING)/(1-TIV_DEPLOY_LOWERING),0,1);
  aivDeploymentBody.position.y=ROAD_SURFACE_Y-TIV_DEPLOY_LOWER_DISTANCE*lowerProgress;
  if(aivArmorPosedProgress!==armProgress||aivLowerPosedProgress!==lowerProgress){
    if(aivArmorPosedProgress!==armProgress){
      deployAIVArms(aivDeploymentArms,armProgress);
      aivArmorPosedProgress=armProgress;
    }
    vehicleCollisionBounds[VEHICLE_TIER_INDEX.AIV]=measureVehicleFootprint(vehicleGroup,vehicleStyleGroups[VEHICLE_TIER_INDEX.AIV]);
    aivLowerPosedProgress=lowerProgress;
  }
  if(aivDeploymentState==='deploying'&&aivDeploymentProgress>=1){
    aivDeploymentState='deployed';
    aivDeploymentProgress=1;
    aivDeploymentAnchor.copy(vehicle.position);
    vehicle.velocity=0;
    
  }
  if(aivDeploymentState==='retracting'&&aivDeploymentProgress<=0){
    aivDeploymentState='retracted';
    aivDeploymentProgress=0;
    vehicle.velocity=0;
    
  }
  updateAIVDeploymentButton();
}
function updateAIVDeploymentButton(){
  if(!aivDeploymentButton)return;
  if(currentTierIndex!==VEHICLE_TIER_INDEX.AIV){aivDeploymentButton.style.display='none';return;}
  aivDeploymentButton.style.display='block';
  if(aivDeploymentState==='retracted')setDeploymentButtonState(aivDeploymentButton,!engineStarted?'START ENGINE':deployBlocked?'STOP TO DEPLOY':'TIV-1 OFF','retracted',!engineStarted||deployBlocked);
  else if(aivDeploymentState==='deploying')setDeploymentButtonState(aivDeploymentButton,`TIV-1 ARMING ${Math.ceil(AIV_DEPLOY_TIME-aivDeploymentProgress*AIV_DEPLOY_TIME)}s`,'transitioning',true);
  else if(aivDeploymentState==='deployed')setDeploymentButtonState(aivDeploymentButton,'TIV-1 ON','deployed',false);
  else if(aivDeploymentState==='retracting')setDeploymentButtonState(aivDeploymentButton,`TIV-1 DISARMING ${Math.ceil(aivDeploymentProgress*AIV_DEPLOY_TIME)}s`,'transitioning',true);
}
function toggleChaserDeployment(){
  if (currentTierIndex !== VEHICLE_TIER_INDEX.DOW6 && currentTierIndex !== RAX_TIER_INDEX) return;
  if (chaserDeploymentState === 'deploying' || chaserDeploymentState === 'retracting') return;
  if (chaserDeploymentState === 'retracted') {
    if (!engineStarted || !canStartDeploy()) return;
    vehicle.velocity = 0;
    stopDrivingAudio();
    chaserDeploymentState = 'deploying';
  } else if (chaserDeploymentState === 'deployed') {
    chaserDeploymentState = 'retracting';
  }
}
function updateChaserDeployment(dt){
  const stabilizers = currentTierIndex === RAX_TIER_INDEX ? raxStabilizers : chaserStabilizers;
  if(!stabilizers)return;
  const startY=2.0;
  const endY=1.3;
  const setLegsY=y=>{stabilizers.children.forEach(child=>{if(child.userData.isChaserStabilizerLeg)child.position.y=y;});};
  if(currentTierIndex!==VEHICLE_TIER_INDEX.DOW6 && currentTierIndex!==RAX_TIER_INDEX){chaserDeploymentState='retracted';chaserDeploymentProgress=0;setLegsY(startY);return;}
  if(chaserDeploymentState==='deploying'){
    chaserDeploymentProgress=THREE.MathUtils.clamp(chaserDeploymentProgress+dt/CHASER_DEPLOY_TIME,0,1);
    stabilizers.visible=true;
    setLegsY(THREE.MathUtils.lerp(startY,endY,THREE.MathUtils.smoothstep(chaserDeploymentProgress,0,1)));
    updateChaserDeploymentButton();
    if(chaserDeploymentProgress>=1){chaserDeploymentState='deployed';setLegsY(endY);vehicle.velocity=0;}
    return;
  }
  if(chaserDeploymentState==='retracting'){
    chaserDeploymentProgress=THREE.MathUtils.clamp(chaserDeploymentProgress-dt/CHASER_DEPLOY_TIME,0,1);
    stabilizers.visible=true;
    setLegsY(THREE.MathUtils.lerp(startY,endY,THREE.MathUtils.smoothstep(chaserDeploymentProgress,0,1)));
    updateChaserDeploymentButton();
    if(chaserDeploymentProgress<=0){chaserDeploymentState='retracted';chaserDeploymentProgress=0;setLegsY(startY);updateChaserDeploymentButton();}
    return;
  }
  if(chaserDeploymentState==='deployed'){stabilizers.visible=true;setLegsY(endY);vehicle.velocity=0;updateChaserDeploymentButton();return;}
  if(chaserDeploymentState==='retracted'){stabilizers.visible=true;setLegsY(startY);updateChaserDeploymentButton();}
}
function updateChaserDeploymentButton(){
  if(!chaserDeploymentButton)return;
  if(currentTierIndex!==VEHICLE_TIER_INDEX.DOW6 && currentTierIndex!==RAX_TIER_INDEX){chaserDeploymentButton.style.display='none';return;}
  chaserDeploymentButton.style.display='block';
  if(chaserDeploymentState==='retracted')setDeploymentButtonState(chaserDeploymentButton,!engineStarted?'START ENGINE':deployBlocked?'STOP TO DEPLOY':'STABILIZERS: OFF','retracted',!engineStarted||deployBlocked);
  else if(chaserDeploymentState==='deploying')setDeploymentButtonState(chaserDeploymentButton,`STABILIZERS ARMING ${Math.ceil(CHASER_DEPLOY_TIME-chaserDeploymentProgress*CHASER_DEPLOY_TIME)}s`,'transitioning',true);
  else if(chaserDeploymentState==='deployed')setDeploymentButtonState(chaserDeploymentButton,'STABILIZERS: ON','deployed',false);
  else if(chaserDeploymentState==='retracting')setDeploymentButtonState(chaserDeploymentButton,`STABILIZERS DISARMING ${Math.ceil(chaserDeploymentProgress*CHASER_DEPLOY_TIME)}s`,'transitioning',true);
}
function toggleDevDeployment() {
  if (currentTierIndex !== DEV_TIER_INDEX) return;
  if (devDeploymentState === 'deploying' || devDeploymentState === 'retracting') return;
  if (devDeploymentState === 'retracted') {
    if (!engineStarted || !canStartDeploy()) return;
    vehicle.velocity = 0;
    stopDrivingAudio();
    devDeploymentState = 'deploying';
  } else if (devDeploymentState === 'deployed') {
    devDeploymentState = 'retracting';
  }
}
function updateDevDeployment(dt) {
  if (!devDeploymentArmor || !devDeploymentBody) return;
  if (currentTierIndex !== DEV_TIER_INDEX) {
    devDeploymentState = 'retracted';
    devDeploymentProgress = 0;
    devDeploymentArmor.visible = false;
    devDeploymentBody.position.y = ROAD_SURFACE_Y;
    if (devArmorPosedProgress !== 0) {
      deployDevArmor(devDeploymentArmor, 0);
      vehicleCollisionBounds[DEV_TIER_INDEX] = measureVehicleFootprint(vehicleGroup, vehicleStyleGroups[DEV_TIER_INDEX]);
      devArmorPosedProgress = 0;
    }
    updateDevDeploymentButton();
    return;
  }
  if (devDeploymentState === 'deploying') devDeploymentProgress = THREE.MathUtils.clamp(devDeploymentProgress + dt / DEV_DEPLOY_TIME, 0, 1);
  else if (devDeploymentState === 'retracting') devDeploymentProgress = THREE.MathUtils.clamp(devDeploymentProgress - dt / DEV_DEPLOY_TIME, 0, 1);
  devDeploymentArmor.visible = true;
  const lowerProgress = THREE.MathUtils.smoothstep(devDeploymentProgress, 0, DEV_DEPLOY_LOWERING);
  const armorProgress = THREE.MathUtils.clamp((devDeploymentProgress - DEV_DEPLOY_LOWERING) / (1 - DEV_DEPLOY_LOWERING), 0, 1);
  devDeploymentBody.position.y = ROAD_SURFACE_Y - DEV_DEPLOY_LOWER_DISTANCE * lowerProgress;
  // Keep the armor anchored to the vehicle group's local ground plane on ramps and bridges.
  devDeploymentArmor.position.y = ROAD_SURFACE_Y;
  if (armorProgress !== devArmorPosedProgress) {
    deployDevArmor(devDeploymentArmor, armorProgress);
    vehicleCollisionBounds[DEV_TIER_INDEX] = measureVehicleFootprint(vehicleGroup, vehicleStyleGroups[DEV_TIER_INDEX]);
    devArmorPosedProgress = armorProgress;
  }
  if (devDeploymentState === 'deploying' && devDeploymentProgress >= 1) {
    devDeploymentState = 'deployed';
    devDeploymentProgress = 1;
    vehicle.velocity = 0;
    vehicle.externalVelocity.set(0, 0, 0);
  } else if (devDeploymentState === 'retracting' && devDeploymentProgress <= 0) {
    devDeploymentState = 'retracted';
    devDeploymentProgress = 0;
    vehicle.velocity = 0;
    vehicle.externalVelocity.set(0, 0, 0);
  }
  updateDevDeploymentButton();
}
function updateDevDeploymentButton() {
  if (!devDeploymentButton) return;
  if (currentTierIndex !== DEV_TIER_INDEX) { devDeploymentButton.style.display = 'none'; return; }
  devDeploymentButton.style.display = 'block';
  if (devDeploymentState === 'retracted') setDeploymentButtonState(devDeploymentButton, !engineStarted ? 'START ENGINE' : deployBlocked ? 'STOP TO DEPLOY' : 'DIV OFF', 'retracted', !engineStarted || deployBlocked);
  else if (devDeploymentState === 'deploying') setDeploymentButtonState(devDeploymentButton, `DIV ARMING ${Math.ceil(DEV_DEPLOY_TIME - devDeploymentProgress * DEV_DEPLOY_TIME)}s`, 'transitioning', true);
  else if (devDeploymentState === 'deployed') setDeploymentButtonState(devDeploymentButton, 'DIV ON', 'deployed', false);
  else if (devDeploymentState === 'retracting') setDeploymentButtonState(devDeploymentButton, `DIV DISARMING ${Math.ceil(devDeploymentProgress * DEV_DEPLOY_TIME)}s`, 'transitioning', true);
}
function toggleTitusDeployment() {
  if (currentTierIndex !== TITUS_TIER_INDEX) return;
  if (titusDeploymentState === 'deploying' || titusDeploymentState === 'retracting') return;
  if (titusDeploymentState === 'retracted') {
    if (!engineStarted || !canStartDeploy()) return;
    vehicle.velocity = 0;
    stopDrivingAudio();
    titusDeploymentState = 'deploying';
  } else if (titusDeploymentState === 'deployed') {
    titusDeploymentState = 'retracting';
  }
}
function updateTitusDeployment(dt) {
  if (!titusDeploymentArmor) return;
  if (currentTierIndex !== TITUS_TIER_INDEX) {
    titusDeploymentState = 'retracted';
    titusDeploymentProgress = 0;
    if (titusArmorPosedProgress !== 0) {
      deployTitusArmor(titusDeploymentArmor, 0);
      vehicleCollisionBounds[TITUS_TIER_INDEX] = measureVehicleFootprint(vehicleGroup, vehicleStyleGroups[TITUS_TIER_INDEX]);
      titusArmorPosedProgress = 0;
    }
    return;
  }
  if (titusDeploymentState === 'deploying') {
    titusDeploymentProgress = THREE.MathUtils.clamp(titusDeploymentProgress + dt / DEV_DEPLOY_TIME, 0, 1);
  } else if (titusDeploymentState === 'retracting') {
    titusDeploymentProgress = THREE.MathUtils.clamp(titusDeploymentProgress - dt / DEV_DEPLOY_TIME, 0, 1);
  }
  if (titusArmorPosedProgress !== titusDeploymentProgress) {
    deployTitusArmor(titusDeploymentArmor, titusDeploymentProgress);
    vehicleCollisionBounds[TITUS_TIER_INDEX] = measureVehicleFootprint(vehicleGroup, vehicleStyleGroups[TITUS_TIER_INDEX]);
    titusArmorPosedProgress = titusDeploymentProgress;
  }
  if (titusDeploymentState === 'deploying' && titusDeploymentProgress >= 1) {
    titusDeploymentState = 'deployed';
    titusDeploymentProgress = 1;
    vehicle.velocity = 0;
    vehicle.externalVelocity.set(0, 0, 0);
  } else if (titusDeploymentState === 'retracting' && titusDeploymentProgress <= 0) {
    titusDeploymentState = 'retracted';
    titusDeploymentProgress = 0;
    vehicle.velocity = 0;
    vehicle.externalVelocity.set(0, 0, 0);
  }
  updateTIVDeploymentButton();
}
function stopDrivingAudio() {
  if (drivingSound) { drivingSound.pause(); drivingSound.currentTime = 0; }
}
vehicleGroup.position.copy(PLAYER_PARKING_SPAWN);
vehicleGroup.rotation.y = Math.PI;
vehicleGroup.rotation.order='YXZ';
const vehicleSpawnPoint = vehicleGroup.position.clone();
const vehicle = { position: vehicleGroup.position, heading: 0, velocity: 0, externalVelocity: new THREE.Vector3(), maxHealth: VEHICLE_TIERS[0].maxHealth || 100, health: 100 };
function getCurrentDeploymentState() {
  switch (currentTierIndex) {
    case DOM1_TIER_INDEX:         return dom1DeploymentState;
    case DEV_TIER_INDEX:          return devDeploymentState;
    case VEHICLE_TIER_INDEX.DOM2:return dom2DeploymentState;
    case DOM3_TIER_INDEX:         return dom3DeploymentState;
    case VEHICLE_TIER_INDEX.DOW6:
    case RAX_TIER_INDEX:          return chaserDeploymentState;
    case VEHICLE_TIER_INDEX.TIV:  return tivDeploymentState;
    case VEHICLE_TIER_INDEX.AIV:  return aivDeploymentState;
    case TA_TIER_INDEX: return taDeploymentState;
    case TITUS_TIER_INDEX: return titusDeploymentState;
    default:                      return 'retracted';
  }
}
function getCurrentDeploymentProgress() {
  switch (currentTierIndex) {
    case DOM1_TIER_INDEX:         return dom1DeploymentProgress;
    case DEV_TIER_INDEX:          return devDeploymentProgress;
    case VEHICLE_TIER_INDEX.DOM2:return dom2DeploymentProgress;
    case DOM3_TIER_INDEX:         return dom3DeploymentProgress;
    case VEHICLE_TIER_INDEX.DOW6:
    case RAX_TIER_INDEX:          return chaserDeploymentProgress;
    case VEHICLE_TIER_INDEX.TIV:  return tivDeploymentProgress;
    case VEHICLE_TIER_INDEX.AIV:  return aivDeploymentProgress;
    case TA_TIER_INDEX: return taDeploymentProgress;
    case TITUS_TIER_INDEX: return titusDeploymentProgress;
    default:                      return 0;
  }
}
const networkSystem = createNetworkSystem({
    userId,
    authToken: sessionStorage.getItem('authToken'),
    vehicle,
    getVehicleTier: () => currentTierIndex,
    getVehicleHealth: () => vehicle.health,
    getDeploymentState: getCurrentDeploymentState,
    getDeploymentProgress: getCurrentDeploymentProgress,
    getDevColorTime,
    getDevTagVisible: () => hasDevVehicleAccess(),
    onProbeCorrection: (dt) => { coins += dt; updateCoinsUI(); },
    onDeploymentIncome: (amount) => { coins += amount; updateCoinsUI(); },

});

function toggleDom3Deployment() {
  if (currentTierIndex !== DOM3_TIER_INDEX) return;
  if (dom3DeploymentState === 'deploying' || dom3DeploymentState === 'retracting') return;
  if (dom3DeploymentState === 'retracted') {
    if (!engineStarted || !canStartDeploy()) return;
    vehicle.velocity = 0; stopDrivingAudio(); dom3DeploymentState = 'deploying';
  } else if (dom3DeploymentState === 'deployed') dom3DeploymentState = 'retracting';
}
function toggleDom2Deployment() {
  if (currentTierIndex !== VEHICLE_TIER_INDEX.DOM2) return;
  if (dom2DeploymentState === 'deploying' || dom2DeploymentState === 'retracting') return;
  if (dom2DeploymentState === 'retracted') {
    if (!engineStarted || !canStartDeploy()) return;
    vehicle.velocity = 0; stopDrivingAudio(); dom2DeploymentState = 'deploying';
  } else if (dom2DeploymentState === 'deployed') dom2DeploymentState = 'retracting';
}
function toggleDom1Deployment() {
  if (currentTierIndex !== DOM1_TIER_INDEX) return;
  if (dom1DeploymentState === 'deploying' || dom1DeploymentState === 'retracting') return;
  if (dom1DeploymentState === 'retracted') {
    if (!engineStarted || !canStartDeploy()) return;
    vehicle.velocity = 0;
    stopDrivingAudio();
    dom1DeploymentState = 'deploying';
  } else if (dom1DeploymentState === 'deployed') {
    dom1DeploymentState = 'retracting';
  }
}
function updateDom1Deployment(dt) {
  if (!dom1DeploymentArmor || !dom1DeploymentBody || currentTierIndex !== DOM1_TIER_INDEX) return;
  if (dom1DeploymentState === 'deploying') dom1DeploymentProgress = THREE.MathUtils.clamp(dom1DeploymentProgress + dt / DEV_DEPLOY_TIME, 0, 1);
  else if (dom1DeploymentState === 'retracting') dom1DeploymentProgress = THREE.MathUtils.clamp(dom1DeploymentProgress - dt / DEV_DEPLOY_TIME, 0, 1);
  const lower = THREE.MathUtils.smoothstep(dom1DeploymentProgress, 0, DEV_DEPLOY_LOWERING);
  dom1DeploymentBody.position.y = ROAD_SURFACE_Y - DEV_DEPLOY_LOWER_DISTANCE * lower;
  dom1DeploymentArmor.position.y = ROAD_SURFACE_Y;
  dom1DeploymentArmor.visible = true;
  if (dom1DeploymentProgress !== dom1ArmorPosedProgress) {
    deployDom1Armor(dom1DeploymentArmor, dom1DeploymentProgress);
    vehicleCollisionBounds[DOM1_TIER_INDEX] = measureVehicleFootprint(vehicleGroup, vehicleStyleGroups[DOM1_TIER_INDEX]);
    dom1ArmorPosedProgress = dom1DeploymentProgress;
  }
  if (dom1DeploymentState === 'deploying' && dom1DeploymentProgress >= 1) {
    dom1DeploymentState = 'deployed';
    dom1DeploymentProgress = 1;
    vehicle.velocity = 0;
  } else if (dom1DeploymentState === 'retracting' && dom1DeploymentProgress <= 0) {
    dom1DeploymentState = 'retracted';
    dom1DeploymentProgress = 0;
    vehicle.velocity = 0;
    vehicle.externalVelocity.set(0, 0, 0);
  }
}
function updateDom2Deployment(dt) {
  if (!dom2DeploymentArmor || !dom2DeploymentBody) return;
  if (currentTierIndex !== VEHICLE_TIER_INDEX.DOM2) {
    dom2DeploymentState = 'retracted'; dom2DeploymentProgress = 0;
    dom2DeploymentBody.position.y = ROAD_SURFACE_Y;
    if (dom2ArmorPosedProgress !== 0) { deployDom2Armor(dom2DeploymentArmor, 0); dom2ArmorPosedProgress = 0; }
    updateDom2DeploymentButton(); return;
  }
  if (dom2DeploymentState === 'deploying') dom2DeploymentProgress = THREE.MathUtils.clamp(dom2DeploymentProgress + dt / DEV_DEPLOY_TIME, 0, 1);
  else if (dom2DeploymentState === 'retracting') dom2DeploymentProgress = THREE.MathUtils.clamp(dom2DeploymentProgress - dt / DEV_DEPLOY_TIME, 0, 1);
  const lower = THREE.MathUtils.smoothstep(dom2DeploymentProgress, 0, DEV_DEPLOY_LOWERING);
  const rigProgress = THREE.MathUtils.clamp((dom2DeploymentProgress - DEV_DEPLOY_LOWERING) / (1 - DEV_DEPLOY_LOWERING), 0, 1);
  dom2DeploymentBody.position.y = ROAD_SURFACE_Y - DEV_DEPLOY_LOWER_DISTANCE * lower;
  if (rigProgress !== dom2ArmorPosedProgress) {
    deployDom2Armor(dom2DeploymentArmor, rigProgress);
    vehicleCollisionBounds[VEHICLE_TIER_INDEX.DOM2] = measureVehicleFootprint(vehicleGroup, vehicleStyleGroups[VEHICLE_TIER_INDEX.DOM2]);
    dom2ArmorPosedProgress = rigProgress;
  }
  if (dom2DeploymentState === 'deploying' && dom2DeploymentProgress >= 1) { dom2DeploymentState = 'deployed'; dom2DeploymentProgress = 1; vehicle.velocity = 0; vehicle.externalVelocity.set(0,0,0); }
  else if (dom2DeploymentState === 'retracting' && dom2DeploymentProgress <= 0) { dom2DeploymentState = 'retracted'; dom2DeploymentProgress = 0; vehicle.velocity = 0; vehicle.externalVelocity.set(0,0,0); }
  updateDom2DeploymentButton();
}
function updateDom2DeploymentButton() {
  if (!dom2DeploymentButton) return;
  if (currentTierIndex !== VEHICLE_TIER_INDEX.DOM2) { dom2DeploymentButton.style.display = 'none'; return; }
  dom2DeploymentButton.style.display = 'block';
  if (dom2DeploymentState === 'retracted') setDeploymentButtonState(dom2DeploymentButton, !engineStarted ? 'START ENGINE' : deployBlocked ? 'STOP TO DEPLOY' : 'DOM2 OFF', 'retracted', !engineStarted || deployBlocked);
  else if (dom2DeploymentState === 'deploying') setDeploymentButtonState(dom2DeploymentButton, `DOM2 ARMING ${Math.ceil(DEV_DEPLOY_TIME - dom2DeploymentProgress * DEV_DEPLOY_TIME)}s`, 'transitioning', true);
  else if (dom2DeploymentState === 'deployed') setDeploymentButtonState(dom2DeploymentButton, 'DOM2 ON', 'deployed', false);
  else if (dom2DeploymentState === 'retracting') setDeploymentButtonState(dom2DeploymentButton, `DOM2 DISARMING ${Math.ceil(dom2DeploymentProgress * DEV_DEPLOY_TIME)}s`, 'transitioning', true);
}
function updateDom3Deployment(dt) {
  if (!dom3DeploymentArmor || !dom3DeploymentBody) return;
  if (currentTierIndex !== DOM3_TIER_INDEX) {
    dom3DeploymentState = 'retracted'; dom3DeploymentProgress = 0;
    dom3DeploymentBody.position.y = ROAD_SURFACE_Y;
    if (dom3ArmorPosedProgress !== 0) { deployDom3Armor(dom3DeploymentArmor, 0); dom3ArmorPosedProgress = 0; }
    updateDom3DeploymentButton(); return;
  }
  if (dom3DeploymentState === 'deploying') dom3DeploymentProgress = THREE.MathUtils.clamp(dom3DeploymentProgress + dt / DEV_DEPLOY_TIME, 0, 1);
  else if (dom3DeploymentState === 'retracting') dom3DeploymentProgress = THREE.MathUtils.clamp(dom3DeploymentProgress - dt / DEV_DEPLOY_TIME, 0, 1);
  const lower = THREE.MathUtils.smoothstep(dom3DeploymentProgress, 0, DEV_DEPLOY_LOWERING);
  const armorP = THREE.MathUtils.clamp((dom3DeploymentProgress - DEV_DEPLOY_LOWERING) / (1 - DEV_DEPLOY_LOWERING), 0, 1);
  dom3DeploymentBody.position.y = ROAD_SURFACE_Y - DEV_DEPLOY_LOWER_DISTANCE * lower;
  if (armorP !== dom3ArmorPosedProgress) { 
    deployDom3Armor(dom3DeploymentArmor, armorP); 
    vehicleCollisionBounds[VEHICLE_TIER_INDEX.DOM3] = measureVehicleFootprint(vehicleGroup, vehicleStyleGroups[VEHICLE_TIER_INDEX.DOM3]);
    dom3ArmorPosedProgress = armorP; }
  if (dom3DeploymentState === 'deploying' && dom3DeploymentProgress >= 1) { dom3DeploymentState = 'deployed'; dom3DeploymentProgress = 1; vehicle.velocity = 0; vehicle.externalVelocity.set(0,0,0); }
  else if (dom3DeploymentState === 'retracting' && dom3DeploymentProgress <= 0) { dom3DeploymentState = 'retracted'; dom3DeploymentProgress = 0; vehicle.velocity = 0; vehicle.externalVelocity.set(0,0,0); }
  updateDom3DeploymentButton();
}
function updateDom3DeploymentButton() {
  if (!dom3DeploymentButton) return;
  if (currentTierIndex !== DOM3_TIER_INDEX) { dom3DeploymentButton.style.display = 'none'; return; }
  dom3DeploymentButton.style.display = 'block';
  if (dom3DeploymentState === 'retracted') setDeploymentButtonState(dom3DeploymentButton, !engineStarted ? 'START ENGINE' : deployBlocked ? 'STOP TO DEPLOY' : 'DOM3 OFF', 'retracted', !engineStarted || deployBlocked);
  else if (dom3DeploymentState === 'deploying') setDeploymentButtonState(dom3DeploymentButton, `DOM3 ARMING ${Math.ceil(DEV_DEPLOY_TIME - dom3DeploymentProgress * DEV_DEPLOY_TIME)}s`, 'transitioning', true);
  else if (dom3DeploymentState === 'deployed') setDeploymentButtonState(dom3DeploymentButton, 'DOM3 ON', 'deployed', false);
  else if (dom3DeploymentState === 'retracting') setDeploymentButtonState(dom3DeploymentButton, `DOM3 DISARMING ${Math.ceil(dom3DeploymentProgress * DEV_DEPLOY_TIME)}s`, 'transitioning', true);
}
function toggleTADeployment() {
  if (currentTierIndex !== TA_TIER_INDEX) return;
  if (taDeploymentState === 'deploying' || taDeploymentState === 'retracting') return;
  if (taDeploymentState === 'retracted') {
    if (!engineStarted || !canStartDeploy()) return;
    vehicle.velocity = 0; stopDrivingAudio(); taDeploymentState = 'deploying';
  } else if (taDeploymentState === 'deployed') taDeploymentState = 'retracting';
}
function updateTADeployment(dt) {
  if (!taDeploymentBody) return;
  if (currentTierIndex !== TA_TIER_INDEX) {
    taDeploymentState = 'retracted'; taDeploymentProgress = 0;
    taDeploymentBody.position.y = ROAD_SURFACE_Y;
    return;
  }
  if (taDeploymentState === 'deploying') taDeploymentProgress = THREE.MathUtils.clamp(taDeploymentProgress + dt / DEV_DEPLOY_TIME, 0, 1);
  else if (taDeploymentState === 'retracting') taDeploymentProgress = THREE.MathUtils.clamp(taDeploymentProgress - dt / DEV_DEPLOY_TIME, 0, 1);
  taDeploymentBody.position.y = ROAD_SURFACE_Y - TA_DEPLOY_LOWER_DISTANCE * THREE.MathUtils.smoothstep(taDeploymentProgress, 0, 1);
  if (taDeploymentState === 'deploying' && taDeploymentProgress >= 1) {
    taDeploymentState = 'deployed'; taDeploymentProgress = 1;
    vehicle.velocity = 0; vehicle.externalVelocity.set(0, 0, 0);
  } else if (taDeploymentState === 'retracting' && taDeploymentProgress <= 0) {
    taDeploymentState = 'retracted'; taDeploymentProgress = 0;
    vehicle.velocity = 0; vehicle.externalVelocity.set(0, 0, 0);
  }
}
const remotePlayerRenderer = createRemotePlayerRenderer(scene, {
  [VEHICLE_TIER_INDEX.SEDAN]: buildTwistexStyleCar,
  [VEHICLE_TIER_INDEX.PROBE_TRUCK]: buildProbeTruck,
  [VEHICLE_TIER_INDEX.DOM2]: buildDominator2,
  [VEHICLE_TIER_INDEX.AIV]: buildMIV,
  [VEHICLE_TIER_INDEX.TIV]: buildTIV,
  [VEHICLE_TIER_INDEX.DOM3]: (group, opts) => buildDominator3(group, addRotatingBeacon, { ground: ROAD_SURFACE_Y, ...opts }),
  [VEHICLE_TIER_INDEX.DOW6]: buildDow6,
  [DEV_TIER_INDEX]: buildDevInterceptor,
  [DOM1_TIER_INDEX]: (group, opts) => buildDominator1(group, addRotatingBeacon, { ground: ROAD_SURFACE_Y, ...opts }),
  [RAX_TIER_INDEX]: (group, opts) => {
    buildRax(group, { ground: ROAD_SURFACE_Y, paintColor: RAX_VEHICLE_TIER.color, addRotatingBeacon, ...opts });
    const stabilizers = createChaserStabilizers(group, { raxEnds: true });
    group.userData.applyDeploymentProgress = stabilizers.userData.applyDeploymentProgress;
  },
  [TA_TIER_INDEX]: (group, opts) => {
    buildTA(group, { ground: ROAD_SURFACE_Y, ...opts });
    const body = group.userData.devDeploymentBody;
    group.userData.applyDeploymentProgress = (p) => {
      body.position.y = ROAD_SURFACE_Y - TA_DEPLOY_LOWER_DISTANCE * THREE.MathUtils.smoothstep(THREE.MathUtils.clamp(Number(p) || 0, 0, 1), 0, 1);
    };
  },
  [TITUS_TIER_INDEX]: (group, opts) => buildTitus(group, { ground: ROAD_SURFACE_Y, animate: true, ...opts }),
});
const remoteProbeRenderer = createRemoteProbeRenderer(scene);
const tornadoByServerId = new Map();
function syncServerTornadoes(dt) {
  if (!networkSystem.isConnected()) return;
  for (let i = tornadoes.length - 1; i >= 0; i--) {
  const tornado = tornadoes[i];

  if (!tornado.serverManaged) {
    disposeObject3D(tornado.group);
    scene.remove(tornado.group);
    tornadoes.splice(i, 1);
  }
}
  const seen = new Set();
  for (const [id, data] of networkSystem.remoteTornadoes) {
    seen.add(id);
    let tornado = tornadoByServerId.get(id);
    if (!tornado) {
    const tc = data.isDevEvent? devEventSystem.EF6_CLASS: (TORNADO_CLASSES.find(c => c.name === data.className) || TORNADO_CLASSES[0]);        
    tornado = createTornado(vehicle.position, tc, null, {
        id, x: data.x, z: data.z, dirX: data.dirX, dirZ: data.dirZ,
        spinDirection: data.spinDirection, speed: data.speed,
        appearanceType: data.appearanceType,
        subVortices: data.subVortices,
        isDevEvent: !!data.isDevEvent,
      });
      tornadoByServerId.set(id, tornado);
    }
    tornado.isDevEvent = !!data.isDevEvent;
    tornado.spinDirection = data.spinDirection;
    tornado.direction.set(data.dirX, data.dirZ);
    tornado.speed = data.speed;
    tornado.appearanceType = data.appearanceType || tornado.appearanceType;
    tornado.state = data.state;
    tornado.touchdownProgress = data.touchdownProgress;
    tornado.liftProgress = data.liftProgress;
    tornado.lifecycleStrength = THREE.MathUtils.clamp(data.touchdownProgress * (1 - data.liftProgress), 0, 1);
    if (Number.isFinite(data.evolutionLevel)) {
      applyTornadoEvolution(tornado, data.evolutionLevel, data.evolutionClassNum, data.evolutionTrend);
    }
    const smoothing = 1 - Math.exp(-6 * dt);
    tornado.group.position.x += (data.x - tornado.group.position.x) * smoothing;
    tornado.group.position.z += (data.z - tornado.group.position.z) * smoothing;
  }
  for (const [id, tornado] of tornadoByServerId) {
    if (!seen.has(id)) {
        tornado.state = 'removed';
        tornado.lifecycleStrength = 0;
        tornado.liftProgress = 1;
        disposeObject3D(tornado.group);
        scene.remove(tornado.group);
        const idx = tornadoes.indexOf(tornado);
        if (idx >= 0) tornadoes.splice(idx, 1);
        tornadoByServerId.delete(id);
    }
  }
}
networkSystem.connect();
const repairSystem = createRepairSystem({
  vehicle, vehicleGroup, vehicleTiers: VEHICLE_TIERS,
  shops: repairShops, interactionRadius: REPAIR_INTERACTION_RADIUS,
  getTierIndex: () => currentTierIndex,
  getCoins: () => coins,
  spendCoins: (a) => { if (coins < a) return false; coins -= a; updateCoinsUI(); return true; },
  respawnVehicle,
  onVehicleDestroyed: () => {}, onVehicleRecovered: () => {}
});
const localStorm = createLocalStorm({
  getServerCells: () => networkSystem.getStormCells(),   // added in Part 2
  getTornadoes: () => tornadoes
});
const ambientClouds = createAmbientClouds(scene);
const cloudScene = new THREE.Scene();   // supercell cloud meshes live here; cloudHalfRes renders them at half resolution
const cellCloudRig = createCellCloudRig({
  scene: cloudScene,
  getTornadoHeight: (cell) => {
    const tornado = cell.tornadoRef || (cell.tornadoId != null
      ? tornadoes.find((t) => String(t.serverId) === String(cell.tornadoId))
      : null);
    return tornado?.visualHeight ?? (106 * (tornado?.evolutionSize ?? cell.tornadoSize ?? 1));
  },
  getTornadoSize: (cell) => {
    const tornado = cell.tornadoRef || (cell.tornadoId != null
      ? tornadoes.find((t) => String(t.serverId) === String(cell.tornadoId))
      : null);
    if (Number.isFinite(cell.tornadoSize)) return cell.tornadoSize;
    return tornado?.evolutionSize ?? tornado?.class?.size ?? 1;
  }
});

const cloudHalfRes = createCloudLayer({ renderer, mainScene: scene, camera, cloudScene, scale: 0.5 });
window.__cloudHalfRes = cloudHalfRes;   // console: __cloudHalfRes.setScale(1) for full-resolution clouds

window.addEventListener('keydown', (e) => {
  if (e.code === 'Digit1') rainStormCloudSky.visible = !rainStormCloudSky.visible;   // full-sky dome
  if (e.code === 'Digit2') cellCloudRig.tune.hideTiers = !cellCloudRig.tune.hideTiers; // shelf layers
  if (e.code === 'Digit3') cellCloudRig.tune.hideTower = !cellCloudRig.tune.hideTower; // updraft tower
});

const cellMergeTracker = createCellMergeTracker();

const fuelSystem = createFuelSystem({
  vehicle, vehicleTiers: VEHICLE_TIERS,
  stations: gasStations, interactionRadius: GAS_INTERACTION_RADIUS,
  getTierIndex: () => currentTierIndex,
  getCoins: () => coins,
  spendCoins: (a) => { if (coins < a) return false; coins -= a; updateCoinsUI(); return true; },
  getNearestTornadoDistance: () => tornadoes.reduce((b, t) => Math.min(b, vehicle.position.distanceTo(t.group.position)), Infinity),
  isEngineStarted: () => engineStarted
});
function bumpVehicle(nx, nz) {
 const normalLength = Math.hypot(nx, nz);
 if (normalLength < 1e-4) return;
 nx /= normalLength;
 nz /= normalLength;

 const forwardX = Math.sin(vehicle.heading);
 const forwardZ = Math.cos(vehicle.heading);
 const driveNormalSpeed = vehicle.velocity * (forwardX * nx + forwardZ * nz);
 const externalNormalSpeed = vehicle.externalVelocity.x * nx + vehicle.externalVelocity.z * nz;
 const impactSpeed = Math.max(0, -(driveNormalSpeed + externalNormalSpeed));
 if (impactSpeed < 0.15) return;
 vehicleSlide *= 1 - Math.min(0.7, impactSpeed / 20);

 // Remove the velocity into the obstacle and return a small, damped rebound.
 if (externalNormalSpeed < 0) {
   vehicle.externalVelocity.x -= nx * externalNormalSpeed * 1.2;
   vehicle.externalVelocity.z -= nz * externalNormalSpeed * 1.2;
 }
 if (driveNormalSpeed < 0) {
   const speed = Math.max(Math.abs(vehicle.velocity), 1);
   const hitFraction = THREE.MathUtils.clamp(-driveNormalSpeed / speed, 0, 1);
   vehicle.velocity *= 1 - hitFraction * 0.72;
 }

 const now = performance.now();
 if (impactSpeed > 6) {
   if (currentTierIndex !== DEV_TIER_INDEX && now - (vehicle.lastCollisionDamageAt || 0) > 280) {
     vehicle.lastCollisionDamageAt = now;
     repairSystem.applyDamage((impactSpeed - 6) * 0.1, { source: 'crash' });
   }
   impactShake = Math.max(impactShake, Math.min(1, impactSpeed / 40));
 }
}
const vehicleSmokeParticles = [];
let vehicleSmokeEmitTimer = 0;
const SMOKE_SETTINGS = [
  { rate: 0.08, size: 0.55, life: 0.15, spread: 0.28, rise: 1.2, rearOffset: 2.55, yOffset: 0.55 },
  { rate: 0.065, size: 0.52, life: 0.18, spread: 0.32, rise: 1.3, rearOffset: 2.8, yOffset: 0.58 },
  { rate: 0.052, size: 0.56, life: 0.2, spread: 0.35, rise: 1.35, rearOffset: 3.2, yOffset: 0.62 },
  { rate: 0.05, size: 0.5, life: 0.2, spread: 0.35, rise: 1.35, rearOffset: 3.35, yOffset: 0.65 },
  { rate: 0.055, size: 0.9, life: 0.2, spread: 0.45, rise: 1.4, rearOffset: 3.5, yOffset: 0.7 },
  { rate: 0.04, size: 0.6, life: 0.3, spread: 0.4, rise: 1.5, rearOffset: 3.35, yOffset: 0.65 },
  { rate: 0.045, size: 0.7, life: 0.25, spread: 0.4, rise: 1.4, rearOffset: 5.0, yOffset: 0.7 },
  { rate: 0.05, size: 0.5, life: 0.2, spread: 0.4, rise: 1.4, rearOffset: 3.3, yOffset: 0.65 },
  { rate: 0.052, size: 0.56, life: 0.2, spread: 0.35, rise: 1.35, rearOffset: 3.0, yOffset: 0.65 }, // DOM1
  { rate: 0.05, size: 0.72, life: 0.24, spread: 0.4, rise: 1.4, rearOffset: 3.7, yOffset: 0.7 }, // RaXPol
  { rate: 0.06, size: 0.55, life: 0.2, spread: 0.35, rise: 1.35, rearOffset: 3.3, yOffset: 0.6 }, // TA
  { rate: 0.055, size: 0.62, life: 0.22, spread: 0.38, rise: 1.4, rearOffset: 4.2, yOffset: 0.72 }, // TITUS
];
function createSmokeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 3, 64, 64, 62);
  gradient.addColorStop(0, 'rgba(190,195,200,0.34)');
  gradient.addColorStop(0.35, 'rgba(175,182,190,0.24)');
  gradient.addColorStop(0.72, 'rgba(160,168,176,0.08)');
  gradient.addColorStop(1, 'rgba(150,160,170,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
const vehicleSmokeTexture = createSmokeTexture();
function createVehicleSmokeParticle(position, velocity, size, life) {
  const material = new THREE.SpriteMaterial({
    map: vehicleSmokeTexture,
    color: 0xd8dce0,
    transparent: true,
    opacity: 0.16,
    alphaTest: 0.005,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  const smoke = new THREE.Sprite(material);
  smoke.position.copy(position);
  smoke.scale.set(size, size, size);
  scene.add(smoke);
  vehicleSmokeParticles.push({ mesh: smoke, velocity: velocity.clone(), life, maxLife: life, baseSize: size, rotationSpeed: THREE.MathUtils.randFloat(-0.8, 0.8) });
}
function emitVehicleSmoke() {
  const settings = SMOKE_SETTINGS[currentTierIndex];
  if (!settings) return;
  const exhaustSide = currentTierIndex % 2 === 0 ? -1 : 1;
  const rearPosition = new THREE.Vector3(exhaustSide * 0.65, settings.yOffset, settings.rearOffset);
  vehicleGroup.localToWorld(rearPosition);
const forwardDirection=_tFwd.set(Math.sin(vehicle.heading),0,Math.cos(vehicle.heading));  const backwardDirection = forwardDirection.clone().multiplyScalar(-1);
  const speedFactor = THREE.MathUtils.clamp(Math.abs(vehicle.velocity) / 20, 0.35, 1.8);
  const velocity = backwardDirection.multiplyScalar(THREE.MathUtils.randFloat(0.4, 1.2) * speedFactor);
  velocity.x += THREE.MathUtils.randFloatSpread(settings.spread);
  velocity.z += THREE.MathUtils.randFloatSpread(settings.spread);
  velocity.y = THREE.MathUtils.randFloat(settings.rise * 0.6, settings.rise);
  const size = THREE.MathUtils.randFloat(settings.size * 0.7, settings.size * 1.2);
  const life = THREE.MathUtils.randFloat(settings.life * 0.75, settings.life * 1.25);
  createVehicleSmokeParticle(rearPosition,velocity,size,life);
}
let bodyPitch=0,bodyPitchV=0,bodyRoll=0,bodyRollV=0;
let vehicleSlide = 0;
let tireSlipIntensity = 0, tireSlipOnRoad = true;
const SLIDE_GRIP_G = 4.2;
function spring(x,v,target,k,c,dt){v+=((target-x)*k-v*c)*dt;return [x+v*dt,v];}
function updateVehicleSmoke(dt) {
  const speed = Math.abs(vehicle.velocity);
  if (speed > 0.5) {
    const settings = SMOKE_SETTINGS[currentTierIndex];
    vehicleSmokeEmitTimer += dt;
    const emissionInterval = settings.rate / THREE.MathUtils.clamp(speed / 12, 0.4, 2);
    if (vehicleSmokeEmitTimer >= emissionInterval) {
      vehicleSmokeEmitTimer = 0;
      const amount = currentTierIndex === VEHICLE_TIER_INDEX.DOW6 ? 2 : 1;
      for (let i = 0; i < amount; i++) emitVehicleSmoke();
    }
  } else vehicleSmokeEmitTimer = 0;
  for (let i = vehicleSmokeParticles.length - 1; i >= 0; i--) {
    const particle = vehicleSmokeParticles[i];
    particle.life -= dt;
    particle.mesh.position.addScaledVector(particle.velocity,dt);
    particle.velocity.y += 0.35 * dt;
    particle.velocity.x *= Math.pow(0.72, dt);
    particle.velocity.z *= Math.pow(0.72, dt);
    const lifeRatio = THREE.MathUtils.clamp(particle.life / particle.maxLife,0,1);
    const expansion = 1 + (1 - lifeRatio) * 1.8;
    particle.mesh.scale.set(particle.baseSize * expansion, particle.baseSize * expansion, particle.baseSize * expansion);
    particle.mesh.material.opacity = 0.38 * lifeRatio;
    if (particle.life <= 0) {
      scene.remove(particle.mesh);
      particle.mesh.material.dispose();
      vehicleSmokeParticles.splice(i, 1);
    }
  }
}
let wheelDustTimer = 0;
function updateWheelDust(dt) {
  const speed = Math.abs(vehicle.velocity);
  const x = vehicle.position.x, z = vehicle.position.z;
  const dry = groundWetness < 0.25;
  const off = !isPointOnRoad(x, z, 1.2) && !isPointOnRuralRoad(x, z, 1.2) && !isOnBypassDeck() && !isRiverOrLakeAt(x, z);
  const grounded = vehicle.position.y <= getDrivingSurfaceY(x, z, vehicle.position.y) + 0.6;
  if (!dry || !off || !grounded || speed < 8) { wheelDustTimer = 0; return; }
  wheelDustTimer += dt;
  const interval = 0.9 / THREE.MathUtils.clamp(speed / 15, 0.5, 3);
  if (wheelDustTimer < interval) return;
  wheelDustTimer = 0;
  for (const side of [-1, 1]) {
    const p = new THREE.Vector3(side * 0.9, 0.25, 2.2);
    vehicleGroup.localToWorld(p);
    const v = _tFwd.set(-Math.sin(vehicle.heading), 0, -Math.cos(vehicle.heading)).multiplyScalar(speed * 0.08);
    v.x += THREE.MathUtils.randFloatSpread(0.8);
    v.z += THREE.MathUtils.randFloatSpread(0.8);
    v.y = THREE.MathUtils.randFloat(0.6, 1.4);
    createVehicleSmokeParticle(p, v, THREE.MathUtils.randFloat(0.9, 1.6), THREE.MathUtils.randFloat(0.7, 1.2));
    const last = vehicleSmokeParticles[vehicleSmokeParticles.length - 1];
    last.mesh.material.color.setHex(0x9b8465);
    last.mesh.material.blending = THREE.NormalBlending;
  }
}
const _slipP = new THREE.Vector3(), _slipV = new THREE.Vector3();
let tireSmokeTimer = 0;
function updateTireSmoke(dt) {
  const k = tireSlipIntensity;
  if (k < 0.05 || vehicleSmokeParticles.length > 260) { tireSmokeTimer = 0; return; }
  tireSmokeTimer += dt;
  if (tireSmokeTimer < 0.06 / (0.4 + k)) return;
  tireSmokeTimer = 0;
  const rear = (SMOKE_SETTINGS[currentTierIndex]?.rearOffset ?? 2.55) * 0.84;
  const track = Math.min(1.5, rear * 0.36);
  const h = vehicle.heading, dirt = !tireSlipOnRoad && groundWetness < 0.3;
  for (const side of [-1, 1]) {
    _slipP.set(side * track, 0.18, rear);
    vehicleGroup.localToWorld(_slipP);
    _slipV.set(Math.cos(h) * vehicleSlide * 0.15 + THREE.MathUtils.randFloatSpread(0.8),
               THREE.MathUtils.randFloat(0.5, 1.3),
               -Math.sin(h) * vehicleSlide * 0.15 + THREE.MathUtils.randFloatSpread(0.8));
    createVehicleSmokeParticle(_slipP, _slipV, THREE.MathUtils.randFloat(1.0, 1.8) * (0.6 + k), THREE.MathUtils.randFloat(0.5, 0.9));
    if (dirt) {
      const p = vehicleSmokeParticles[vehicleSmokeParticles.length - 1];
      p.mesh.material.color.setHex(0xa38b6a);
      p.mesh.material.blending = THREE.NormalBlending;
    }
  }
}
function applyVehicleTier(index) {
  vehicleSlide = 0;
  const previousTierIndex = currentTierIndex;
  if (playerSaveLoaded && currentTierIndex !== index) {
    const outgoingState = vehicleStates[String(currentTierIndex)];
    if (outgoingState) {
      outgoingState.health = vehicle.health;
      outgoingState.fuel = fuelSystem.getTierFuel(currentTierIndex);
    }
  }
  currentTierIndex = index;
  if (index !== DOM1_TIER_INDEX) {
    dom1DeploymentState = 'retracted';
    dom1DeploymentProgress = 0;
    if (dom1DeploymentBody) dom1DeploymentBody.position.y = ROAD_SURFACE_Y;
    if (dom1DeploymentArmor) deployDom1Armor(dom1DeploymentArmor, 0);
    dom1ArmorPosedProgress = 0;
  }
  if (index !== VEHICLE_TIER_INDEX.DOM2) {
    dom2DeploymentState = 'retracted'; dom2DeploymentProgress = 0;
    if (dom2DeploymentArmor) deployDom2Armor(dom2DeploymentArmor, 0);
    if (dom2DeploymentBody) dom2DeploymentBody.position.y = ROAD_SURFACE_Y;
    dom2ArmorPosedProgress = 0;
  }
  if (index !== DOM3_TIER_INDEX) {
    dom3DeploymentState = 'retracted'; dom3DeploymentProgress = 0;
    if (dom3DeploymentArmor) deployDom3Armor(dom3DeploymentArmor, 0);
    if (dom3DeploymentBody) dom3DeploymentBody.position.y = ROAD_SURFACE_Y;
    dom3ArmorPosedProgress = 0;
  }
  if (index !== TA_TIER_INDEX) {
    taDeploymentState = 'retracted'; taDeploymentProgress = 0;
    if (taDeploymentBody) taDeploymentBody.position.y = ROAD_SURFACE_Y;
  }
  if (index !== TITUS_TIER_INDEX) {
    titusDeploymentState = 'retracted';
    titusDeploymentProgress = 0;
    if (titusDeploymentArmor) deployTitusArmor(titusDeploymentArmor, 0);
    titusArmorPosedProgress = 0;
    vehicleCollisionBounds[TITUS_TIER_INDEX] = measureVehicleFootprint(vehicleGroup, vehicleStyleGroups[TITUS_TIER_INDEX]);
  }
  vehicleStyleGroups.forEach(group => group.position.set(0, 0, 0));
  vehicleTornadoPhysics?.reset();
  vehicleTornadoPhysicsTier = -1;
  const tier = VEHICLE_TIERS[index];
  vehicle.maxHealth = tier.maxHealth || 100;
  const incomingState = vehicleStates[String(index)];
  if (incomingState) {
    vehicle.health = Math.min(vehicle.maxHealth, incomingState.health);
    fuelSystem.setTierFuel(index, incomingState.fuel);
  }
    if(index===DEV_TIER_INDEX){
    vehicleStyleGroups.forEach((group,i)=>{group.visible=i===DEV_TIER_INDEX;});
    devDeploymentState='retracted';
    devDeploymentProgress=0;
    devDeploymentBody.position.y=ROAD_SURFACE_Y;
    devDeploymentArmor.visible=true;
    deployDevArmor(devDeploymentArmor,0);
    devArmorPosedProgress=0;
    vehicleCollisionBounds[DEV_TIER_INDEX]=measureVehicleFootprint(vehicleGroup,vehicleStyleGroups[DEV_TIER_INDEX]);
    updateTIVDeploymentButton();
    updateAIVDeploymentButton();
    updateChaserDeploymentButton();
    updateDevDeploymentButton();
    updateDom2DeploymentButton();
    updateDom3DeploymentButton();
    chaserDeploymentState='retracted';
    chaserDeploymentProgress=0;
    if(chaserStabilizers)chaserStabilizers.visible=false;
    tivDeploymentState='retracted';
    tivDeploymentProgress=0;
    if(tivDeploymentArmor)tivDeploymentArmor.visible=false;
    aivDeploymentState='retracted';
    aivDeploymentProgress=0;
    if(aivDeploymentArms)deployAIVArms(aivDeploymentArms,0);
    if (probeInventoryUiReady) {
      renderProbeInventory();
      const shop = document.getElementById('probeShop');
      if (shop && !shop.classList.contains('hidden')) renderProbeShop();
    }
    return;
  }
  bodyMat.color.setHex(tier.color);
  vehicleStyleGroups.forEach((group, i) => {group.visible = i === index;});
  if (index === VEHICLE_TIER_INDEX.SEDAN || index === VEHICLE_TIER_INDEX.PROBE_TRUCK) {
    leftHeadlight.position.set(-0.68, 0.78, -2.42);
    rightHeadlight.position.set(0.68, 0.78, -2.42);
    leftTailLight.position.set(-0.82, 0.8, 2.4);
    rightTailLight.position.set(0.82, 0.8, 2.4);
  }
  if (index === VEHICLE_TIER_INDEX.AIV) {
    leftHeadlight.position.set(-0.85, 0.85, -3.3);
    rightHeadlight.position.set(0.85, 0.85, -3.3);
    leftTailLight.position.set(-1.2, 0.85, 3.28);
    rightTailLight.position.set(1.2, 0.85, 3.28);
  }
  if (index === VEHICLE_TIER_INDEX.DOM2) {
    leftHeadlight.position.set(-1.05, 0.82, -3.1);
    rightHeadlight.position.set(1.05, 0.82, -3.1);
    leftTailLight.position.set(-1.1, 0.82, 3.0);
    rightTailLight.position.set(1.1, 0.82, 3.0);
  }
  if (index === VEHICLE_TIER_INDEX.TIV) {
    leftHeadlight.position.set(-0.58, 0.95, -3.44);
    rightHeadlight.position.set(0.58, 0.95, -3.44);
    leftTailLight.position.set(-1.05, 1.15, 3.35);
    rightTailLight.position.set(1.05, 1.15, 3.35);
  }
  if (index === VEHICLE_TIER_INDEX.DOW6) {
    leftHeadlight.position.set(-0.86, 0.92, -3.0);
    rightHeadlight.position.set(0.86, 0.92, -3.0);
    leftTailLight.position.set(-0.92, 0.98, 2.9);
    rightTailLight.position.set(0.92, 0.98, 2.9);
  }
  if (index === RAX_TIER_INDEX) {
    leftHeadlight.position.set(-0.82, 0.82, -2.45);
    rightHeadlight.position.set(0.82, 0.82, -2.45);
    leftTailLight.position.set(-0.82, 0.82, 4.5);
    rightTailLight.position.set(0.82, 0.82, 4.5);
  }
  if (index === DOM1_TIER_INDEX) {
    leftHeadlight.position.set(-0.9, 1.0, -3.45);
    rightHeadlight.position.set(0.9, 1.0, -3.45);
    leftTailLight.position.set(-1.05, 0.9, 3.2);
    rightTailLight.position.set(1.05, 0.9, 3.2);
  }
  if (index === TA_TIER_INDEX) {
    leftHeadlight.position.set(-0.5, 0.85, -3.35);  rightHeadlight.position.set(0.5, 0.85, -3.35);
    leftTailLight.position.set(-0.85, 0.9, 3.1);    rightTailLight.position.set(0.85, 0.9, 3.1);
  }
  updateTIVDeploymentButton();
  updateChaserDeploymentButton();
  const switchedStabilizerVehicle = (previousTierIndex === VEHICLE_TIER_INDEX.DOW6 && index === RAX_TIER_INDEX)
    || (previousTierIndex === RAX_TIER_INDEX && index === VEHICLE_TIER_INDEX.DOW6);
  if ((index !== VEHICLE_TIER_INDEX.DOW6 && index !== RAX_TIER_INDEX) || switchedStabilizerVehicle) {
    chaserDeploymentState = 'retracted';
    chaserDeploymentProgress = 0;
    
    chaserStabilizers?.userData.applyDeploymentProgress(0);
    raxStabilizers?.userData.applyDeploymentProgress(0);
  }
  if (index !== VEHICLE_TIER_INDEX.TIV) {
    tivDeploymentState = 'retracted';
    tivDeploymentProgress = 0;
    if (tivDeploymentArmor) tivDeploymentArmor.visible = false;
  }
  if (index !== VEHICLE_TIER_INDEX.AIV) {
    aivDeploymentState = 'retracted';
    aivDeploymentProgress = 0;
    if (aivDeploymentArms) deployAIVArms(aivDeploymentArms, 0);
  }
  if (index !== VEHICLE_TIER_INDEX.DOM2) {
    dom2DeploymentState = 'retracted'; dom2DeploymentProgress = 0;
    if (dom2DeploymentArmor) deployDom2Armor(dom2DeploymentArmor, 0);
    if (dom2DeploymentBody) dom2DeploymentBody.position.y = ROAD_SURFACE_Y;
    dom2ArmorPosedProgress = 0;
  }
  updateAIVDeploymentButton();
  updateDom2DeploymentButton();
  if (index !== DEV_TIER_INDEX) {
    devDeploymentState='retracted';
    devDeploymentProgress=0;
    devDeploymentArmor.visible=false;
    devDeploymentBody.position.y=ROAD_SURFACE_Y;
    deployDevArmor(devDeploymentArmor,0);
    devArmorPosedProgress=0;
    vehicleCollisionBounds[DEV_TIER_INDEX]=measureVehicleFootprint(vehicleGroup,vehicleStyleGroups[DEV_TIER_INDEX]);
  }
  if (index!== DOM3_TIER_INDEX) {
    dom3DeploymentState='retracted';
    dom3DeploymentProgress=0;
    if (dom3DeploymentArmor) dom3DeploymentArmor.visible = false;
  }
  updateDevDeploymentButton();
  updateDom3DeploymentButton();
  if (probeInventoryUiReady) {
    renderProbeInventory();
    const shop = document.getElementById('probeShop');
    if (shop && !shop.classList.contains('hidden')) renderProbeShop();
  }
  if(hasDevVehicleAccess()){
    const existingDevTag=vehicleGroup.getObjectByName('devTag');
    if(!existingDevTag)addDevTag(vehicleGroup);
  }
  vehicleGroup.traverse(object => {
    if (!object.isMesh || !object.material) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const opaque = materials.some(material => material && !material.transparent && material.opacity === 1);
    object.castShadow = opaque;
    object.receiveShadow = opaque;
  });
}
scene.add(vehicleGroup);
applyVehicleTier(0);
const TORNADO_DANGER_RADIUS = 63.5;
const TORNADO_PROBE_RADIUS = 44.5;
const DANGER_RADIUS_BY_TIER = [1.1, 1, 0.95, 0.9, 0.85, 0.3, 1, 0.2, 0.95, 1, 0.95, 0.9];
const damageRadiusByTier    = [1, 0.96, 0.54, 0.66, 0.43, 0.47, 0.98, 0.4, 0.64, 0.98, 0.73, 0.64];
const nearbyRadiusByTier    = [1.5, 1.25, 1.15, 1.0, 1.0, 1.0, 1.5, 1.0, 1.25, 1.5, 1.25, 1.0];
const TORNADO_CHECK_INTERVAL = 120;
const TORNADO_EXTRA_SPAWN_CHANCE_1 = 0.50;
const TORNADO_EXTRA_SPAWN_CHANCE_2 = 0.1;
const TORNADO_MAX_PRIMARY = 3;
const TORNADO_DIRECTION_INTERVAL = 20;
const TORNADO_DIRECTION_CHANCE = 0.5;
const MAX_DIRECTION_CHANGE = THREE.MathUtils.degToRad(30);
const TORNADO_SPEED_MIN = 7.5;
const TORNADO_SPEED_MAX = 11.25;
const TORNADO_SPEED_INTERVAL = 30;
const TORNADO_DAMAGE_INTERVAL = 2;
const TORNADO_TRAIL_SAMPLE_INTERVAL = 1.2;
const TORNADO_TRAIL_MAX_AGE = 40;
const TORNADO_TRAIL_MAX_POINTS = 40;
const TORNADO_APPEARANCE_TYPES = ['cone', 'wedge', 'multiple-vortex', 'hp'];
const TORNADO_APPEARANCE_GAMEPLAY_MULTIPLIER = Object.freeze({cone: 1, wedge: 1.2, 'multiple-vortex': 1.1, hp: 1.15});
const TORNADO_PERIMETER_MARGIN = 100;
const TORNADO_BOUNDS = Object.freeze({
  minX: WORLD_BOUNDS.minX,
  maxX: WORLD_BOUNDS.maxX,
  minZ: WORLD_BOUNDS.minZ,
  maxZ: WORLD_BOUNDS.maxZ
});
const BOUNDARY_DECAY_DURATION = 36;
const TORNADO_OUTER_ZONE_WIDTH = 16;
const tornadoes = [];
let tornadoPopulationTimer = 0;

const TORNADO_CLASSES = [
  { name:'EF1', chance:15, size:1.0, windMS:38, reward:200, repel:1, repelByTier:[1,0.5,0,0,0,0,0.5,0,0,0.5,0.5,0], coreDecelerationByTier:[1,0.5,0.35,0.25,0.25,0.25,0.375,0.1,0.25,0.3,0.35,0.2] },
  { name:'EF2', chance:20, size:1.5, windMS:54, reward:800, repel:2, repelByTier:[12,8,3,3,2,2.5,7,0,5,8,5,2.4], coreDecelerationByTier:[2,1.5,1.25,1,0.75,0.875,1.25,0.25,0.9,1.1,1.15,0.8] },
  { name:'EF3', chance:35, size:2.5, windMS:67, reward:1500, repel:10, repelByTier:[35,25,14,14,8,11,25,0,11,18,20,11.2], coreDecelerationByTier:[6,4,3.5,3,2,2.5,3.5,0.5,2.5,3.2,4,2.4], coreRepel:180 },
  { name:'EF4', chance:25, size:4.0, windMS:83, reward:3000, repel:50, repelByTier:[100,80,55,55,35,45,80,0,40,65,50,44], coreDecelerationByTier:[12,8,7,6,4,5,7,0.75,5,7,7.5,4.8], coreRepel:300 },
  { name:'EF5', chance:5, size:6.0, windMS:100, reward:5000, repel:100, repelByTier:[220,200,170,170,150,160,120,0,120,180,200,136], coreDecelerationByTier:[18,14,12,10,8,9,12,1,8,12,12.5,8], coreRepel:600 },
];
const VEHICLE_STORM_RATING_MPH = {
  0: 85,   // Sedan        EF0
  1: 95,   // Probe Truck  EF0-EF1
  2: 195,  // DOM2         EF4
  3: 165,  // TIV-1        EF3
  4: 220,  // TIV-2        EF5 low-mid
  5: 210,  // DOM3         EF4-low EF5
  6: 90,   // Dow-6        EF0-low EF1
  7: 650,  // DIV          dev vehicle: lasts a full 360 s High-EF5 event
  8: 170,  // DOM1         EF3-low EF4
  9: 90,   // RaXPol       EF0-low EF1
  10: 150, // TA           EF3
  11: 170  // TITUS        170 lore (deployed) / ~140 real build (undeployed)
};
const STORM_CLASS_WIND_MS = { EF1: 38, EF2: 54, EF3: 67, EF4: 83, EF5: 100, EF6: 140 };
const STORM_TICK_AT_THRESHOLD = 5;
const STORM_NEARBY_RATIO = 0.35;
function stormTickDamage(windMS, thresholdMph) {
  const r = windMS / (thresholdMph * 0.44704);
  return Math.min(100, STORM_TICK_AT_THRESHOLD * Math.pow(r, r < 1 ? 4 : 3));
}
function getTornadoVehicleDamage(tornado, inDangerZone) {
  const wind = STORM_CLASS_WIND_MS[tornado.class.name];
  const rated = VEHICLE_STORM_RATING_MPH[currentTierIndex];
  if (!wind || !rated) return 0;
  const noDeploy = currentTierIndex < VEHICLE_TIER_INDEX.DOM2;
  const thresholdMph = noDeploy || isCurrentVehicleDeployed() ? rated : rated / 1.2;
  const core = stormTickDamage(wind, thresholdMph);
  return inDangerZone ? core : core * STORM_NEARBY_RATIO;
}
function applyTornadoEvolution(tornado, level, classNum, trend) {
  if (!Number.isFinite(level)) return;
  const peakClass = tornado.isDevEvent ? devEventSystem.EF6_CLASS : TORNADO_CLASSES[Math.max(0, Math.min(4, (classNum || 1) - 1))];
  const size = tornado.isDevEvent ? peakClass.size : sizeAtLevel(level);
  tornado.evolutionLevel = level;
  tornado.classNum = classNum || tornado.classNum || 1;
  tornado.evolutionSize = size;
  tornado.evolutionWindMS = tornado.isDevEvent ? peakClass.windMS : (windAtSize(size) || peakClass.windMS);
  tornado.evolutionTrend = trend || 0;
  if (!tornado.isDevEvent && peakClass) tornado.class = peakClass;
  if (tornado.isDevEvent) {
    const baseSize = tornado.baseScale.x / 3 || 1;
    const scale = size / baseSize;
    tornado.group.scale.copy(tornado.baseScale).multiplyScalar(scale);
  } else {
    // The funnel's ground tip is 20 m across and its mesh is 85 m tall.
    tornado.visualHeight = heightAtLevel(level);
    tornado.visualWidth = widthAtLevel(level);
    // Keep the cloud, debris, dust, and sub-vortices on the class scale. Apply
    // the comparison-chart dimensions to the funnel alone; scaling the whole
    // group made EF5 cloud/debris effects several kilometres across.
    tornado.group.scale.set(3 * size, size, 3 * size);
    const baseFunnelWidth = 20 * tornado.group.scale.x;
    const baseFunnelHeight = 125 * tornado.group.scale.y;
    tornado.funnel.scale.set(
      tornado.visualWidth / baseFunnelWidth,
      tornado.visualHeight / baseFunnelHeight,
      tornado.visualWidth / baseFunnelWidth
    );
    tornado.baseFunnelScale = tornado.funnel.scale.clone();
    tornado.funnel.position.y = tornado.visualHeight / (2 * size);
    if (tornado.cloudCluster) {
      tornado.cloudCluster.position.y = tornado.visualHeight / size;
      if (tornado.wallCloud) tornado.wallCloud.position.y = tornado.cloudCluster.position.y - 3;
    }
  }
  tornado.dangerRadius = TORNADO_DANGER_RADIUS * size;
  tornado.probeRadius = TORNADO_PROBE_RADIUS * size;
  tornado.outerRadius = TORNADO_DANGER_RADIUS * size + TORNADO_OUTER_ZONE_WIDTH * size;
  tornado.coreRadius = TORNADO_PROBE_RADIUS * size * 0.45;
  if (!tornado.isDevEvent) {
    const sx = tornado.group.scale.x;
    const ringScale = size / sx;
    if (tornado.dangerRing) tornado.dangerRing.scale.set(ringScale, 1 / 3, ringScale);
    if (tornado.probeZone) tornado.probeZone.scale.set(ringScale, 1 / 3, ringScale);
  }
}
const TIV_UNDEPLOYED_REPEL = { EF1: 0, EF2: 0, EF3: 0, EF4: 40, EF5: 60, EF6: 100 };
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
    if (object.geometry) object.geometry.dispose();
    if (object.material) {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => { if (material.map) material.map.dispose(); material.dispose(); });
    }
  });
}
function getTornadoSpawnAndDirection() {
  const sides = ['north', 'south', 'east', 'west'];
  const spawnSide = sides[Math.floor(Math.random() * sides.length)];
  const edge = {
    minX: TORNADO_BOUNDS.minX + TORNADO_PERIMETER_MARGIN,
    maxX: TORNADO_BOUNDS.maxX - TORNADO_PERIMETER_MARGIN,
    minZ: TORNADO_BOUNDS.minZ + TORNADO_PERIMETER_MARGIN,
    maxZ: TORNADO_BOUNDS.maxZ - TORNADO_PERIMETER_MARGIN
  };
  const spawnAlong = ['north', 'south'].includes(spawnSide)
    ? THREE.MathUtils.randFloat(edge.minX, edge.maxX)
    : THREE.MathUtils.randFloat(edge.minZ, edge.maxZ);
  const spawn = new THREE.Vector2(
    spawnSide === 'east' ? edge.maxX : spawnSide === 'west' ? edge.minX : spawnAlong,
    spawnSide === 'north' ? edge.maxZ : spawnSide === 'south' ? edge.minZ : spawnAlong
  );
  const targetCity = CITY_ROAD_REGIONS[Math.floor(Math.random() * CITY_ROAD_REGIONS.length)];
  const target = new THREE.Vector2(
    targetCity.centerX + THREE.MathUtils.randFloat(-180, 180),
    targetCity.centerZ + THREE.MathUtils.randFloat(-180, 180)
  );
  const direction = target.clone().sub(spawn).normalize();
  return { spawn, target, direction, spawnSide };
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
function buildWallCloudMaterial(seed) {
  const uniforms = {
    uTime: { value: 0 },
    uSeed: { value: seed },
    uColor: { value: new THREE.Color(0x848a92) },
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
function buildRainShroudMaterial(seed) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uSeed: { value: seed }, uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(0x8b949b) },
      uFogColor: tornadoFog.uFogColor, uFogAmt: tornadoFog.uFogAmt,
      uFogNear: tornadoFog.uFogNear, uFogFar: tornadoFog.uFogFar
    },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    vertexShader: `
      varying vec2 vUv; varying float vDist;
      void main(){
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDist = length(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime, uSeed, uOpacity, uFogAmt, uFogNear, uFogFar;
      uniform vec3 uColor, uFogColor;
      varying vec2 vUv; varying float vDist;
      ${TORNADO_NOISE_GLSL}
      void main(){
        // vertical rain streaks curtaining around the funnel, with gaps so the funnel peeks through
        float a = vUv.x * 6.2831;
        float n = twFbm(vec3(cos(a)*3.0, vUv.y*1.2 + uTime*0.9, sin(a)*3.0) + uSeed, 4) * 0.5 + 0.5;
        float streak = twFbm(vec3(vUv.x*40.0, vUv.y*0.6 + uTime*2.4, uSeed), 2) * 0.5 + 0.5;
        float body = smoothstep(0.30, 0.65, n) * (0.6 + 0.4*streak);
        float ends = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.85, 1.0, vUv.y));
        float alpha = uOpacity * body * ends;
        if (alpha < 0.01) discard;
        vec3 col = mix(uColor, uFogColor, uFogAmt * smoothstep(uFogNear, uFogFar, vDist) * 0.9);
        gl_FragColor = vec4(col, alpha);
      }`
  });
}
const TORNADO_DEBRIS_TYPES = [
  { geometry: new THREE.BoxGeometry(1, 0.6, 1), color: 0x4a4f55, massScale: 1.4, riseScale: 0.5 },
  { geometry: new THREE.BoxGeometry(1, 0.08, 0.35), color: 0x6b8f4d, massScale: 0.3, riseScale: 1.4 },
  { geometry: new THREE.IcosahedronGeometry(0.5, 0), color: 0x555b61, massScale: 2.2, riseScale: 0.25 },
  { geometry: new THREE.CylinderGeometry(0.06, 0.06, 1.2, 5), color: 0x626970, massScale: 0.7, riseScale: 0.8 }
];
function createTornadoDebrisSystem(tornadoClass, group) {
  const baseCount = 12 + tornadoClass.size * 6;
  const totalCount = IS_MOBILE ? Math.max(4, Math.round(baseCount * 0.35)) : Math.max(12, Math.round(baseCount));
  const perType = Math.max(IS_MOBILE ? 1 : 4, Math.round(totalCount / TORNADO_DEBRIS_TYPES.length));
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
        mesh, index: i,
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
function createTornadoSubVortices(tornadoClass, parentGroup, appearanceType = 'cone', state = null) {
  const count = appearanceType === 'multiple-vortex'
    ? Math.max(2, Math.min(5, state?.length || (tornadoClass.size > 1.75 ? 3 : 2)))
    : 0;
  const list = [];
  if (!parentGroup || count === 0) return list;
  const subFunnelGeometry = createFunnelGeometry({ top: 5.1, bottom: 1.4, height: 125, segments: 36 });
  for (let i = 0; i < count; i++) {
    const seed = Math.random() * 500;
    const funnelMaterial = buildFunnelMaterial({colorTop: 0x62707a, colorBottom: 0x4f5d63,turbulence: 0.55,twist: 4.2,seed,opacity: 0.65});
    const funnel = new THREE.Mesh(subFunnelGeometry, funnelMaterial);
    funnel.position.y = 62.5;
    funnel.castShadow = true;
    funnel.receiveShadow = false;
    parentGroup.add(funnel);
    const dustMaterial = new THREE.MeshBasicMaterial({ color: 0x9299a0, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    const dust = new THREE.Mesh(new THREE.RingGeometry(0.3, THREE.MathUtils.randFloat(0.9, 1.6), 28), dustMaterial);
    dust.rotation.x = -Math.PI / 2;
    parentGroup.add(dust);
    const saved = state?.[i];
    list.push({
      angle: saved?.angle ?? Math.random() * Math.PI * 2,
      radius: saved?.radius ? THREE.MathUtils.clamp(saved.radius, 18, 26) : THREE.MathUtils.randFloat(18, 26),
      orbitSpeed: saved?.orbitSpeed ?? THREE.MathUtils.randFloat(0.7, 1.35),
      spinSpeed: saved?.rotationSpeed ?? THREE.MathUtils.randFloat(3, 6),
      strength: saved?.size ?? THREE.MathUtils.randFloat(0.9, 1.35),
      phase: saved?.phase ?? Math.random() * Math.PI * 2,
      spinDirectionSelf: saved?.spinDirection ?? (Math.random() < 0.5 ? 1 : -1),
      funnel, dust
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
  const windScale = ((tornado.evolutionWindMS ?? tornado.class.windMS ?? tornado.class.size * 26) * (tornado.lifecycleStrength ?? 1)) / 26;
  const tangentialMag = dist < core ? (dist / core) * windScale * 26 : (core / dist) * windScale * 26;
  const radialMag = dist < core ? windScale * 3 * (dist / core) : -windScale * 5 * (core / dist);
  const updraft = windScale * 9 * Math.exp(-dist / (core * 2.2)) * Math.max(0, 1 - height / 55);
  const turb = twFbm3D(dx * 0.06, height * 0.06 + tornado.age * 0.5, dz * 0.06, 3) * windScale * 1.6;
  const radialX = dx / dist, radialZ = dz / dist;
  const tangX = -radialZ * tornado.spinDirection, tangZ = radialX * tornado.spinDirection;
  result.set(radialX * radialMag + tangX * tangentialMag + turb * radialX, updraft, radialZ * radialMag + tangZ * tangentialMag + turb * radialZ);
  return result;
}
function createTornado(nearPosition = vehicle.position, forcedClass = null, parent = null, overrides = null) {
  const tornadoClass = forcedClass || chooseTornadoClass();
  const appearanceType = overrides?.appearanceType
    ? (TORNADO_APPEARANCE_TYPES.includes(overrides.appearanceType) ? overrides.appearanceType : 'cone')
    : TORNADO_APPEARANCE_TYPES[Math.floor(Math.random() * TORNADO_APPEARANCE_TYPES.length)];
  if (!parent && audioUnlocked && !overrides?.isDevEvent) playTornadoSpawnAlert();
 
  const group = new THREE.Group();
  group.userData.noAO = true;
  const orbitAngle = Math.random() * Math.PI * 2;
  const orbitRadius = parent ? parent.dangerRadius * THREE.MathUtils.randFloat(0.55, 0.85) : 0;
  const path = !parent ? getTornadoSpawnAndDirection() : null;
  if (parent) group.position.set(parent.group.position.x + Math.cos(orbitAngle) * orbitRadius, 0, parent.group.position.z + Math.sin(orbitAngle) * orbitRadius);
  else group.position.set(path.spawn.x, 0, path.spawn.y);
  group.scale.set(3 * tornadoClass.size, tornadoClass.size, 3 * tornadoClass.size);
  scene.add(group);
 
  const seed = Math.random() * 500;
  const spinDirection = Math.random() < 0.5 ? 1 : -1;
 
  // ---- funnel: trumpet lathe + translucent striated shader (85 m tall, 10 -> 35 radius, so applyTornadoEvolution still fits) ----
  const outerFunnelMaterial = buildFunnelMaterial({ colorTop: 0x62707a, colorBottom: 0x4f5d63, turbulence: 0.42, twist: 3.2, seed, opacity: 1, opaque: true });
  const funnel = new THREE.Mesh(createFunnelGeometry({ bottom: overrides?.isDevEvent ? 26.25 : 10 }), outerFunnelMaterial);
  funnel.position.y = 42.5;
  funnel.castShadow = true;
  funnel.receiveShadow = false;
  funnel.renderOrder = 5;
  group.add(funnel);
 
  // ---- ground debris cloud: churning dome sitting on the ground (replaces the thin ring) ----
  const tornadoDust = createDebrisCloud(seed + 71, IS_MOBILE ? 20 : 48);
  group.add(tornadoDust);
  const inflow = createTornadoInflow({ segments: IS_MOBILE ? 32 : 64 });   // ground wind veil: the tornado pulling air in
  group.add(inflow.mesh);
 
  const hazeMaterial = new THREE.MeshBasicMaterial({ color: 0xcdd6e0, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
  const haze = new THREE.Mesh(new THREE.CircleGeometry(34.7, 32), hazeMaterial);
  haze.rotation.x = -Math.PI / 2;
  haze.position.y = 0.4;
  group.add(haze);
 
  const debrisSystem = createTornadoDebrisSystem(tornadoClass, group);
  const subVortices = createTornadoSubVortices(tornadoClass, group, appearanceType, overrides?.subVortices);
 
  if (appearanceType === 'wedge') {
    funnel.scale.set(1.7, 1, 1.7);
    tornadoDust.scale.set(1.45, 1, 1.45);
    haze.scale.set(1.5, 1.5, 1.5);
  }
  let hpShroud = null;
  if (appearanceType === 'hp') {
    funnel.scale.set(1.5, 1, 1.5);
    tornadoDust.scale.set(1.8, 1, 1.8);
    haze.scale.set(2, 2, 2);
    // Keep the HP rain/fog wrap aligned with the funnel's 125 m source
    // geometry. Its local center and height must match the funnel so the
    // effect does not stop below or extend above the visible tornado.
    hpShroud = new THREE.Mesh(new THREE.CylinderGeometry(72, 48, 125, 48, 12, true), buildRainShroudMaterial(seed + 5));
    hpShroud.position.y = funnel.position.y;
    hpShroud.renderOrder = 4;
    group.add(hpShroud);
  }
 
  // The parent cloud (shelf, wall cloud, inflow tail, scud) now belongs to the storm cell, see cellcloudrig.js.
  // These stay null; every consumer (applyTornadoEvolution, updateTornadoVisuals) already null-checks them.
  const cloudCluster = null, cloudShells = null, wallCloud = null;
 
  // Keep the gameplay radii on the tornado, but omit the old red danger and
  // green probe-zone ground rings from the rendered scene.
  const dangerRing = null, probeZone = null;
 
  group.traverse(object => {
    object.castShadow = false;            // translucent shader volumes shouldn't cast shadows
    object.receiveShadow = false;
    if (object.material && object.material.userData) {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(material => {
        if (material.opacity !== undefined) material.userData.baseOpacity = material.opacity;
        material.fog = false;
      });
    }
  });
 
  const formDuration = THREE.MathUtils.randFloat(10, 16) * (tornadoClass.size < 1 ? 0.6 : 1);
  const touchdownDuration = THREE.MathUtils.randFloat(12, 18);
  const matureDuration = THREE.MathUtils.randFloat(300, 420);
  const weakenDuration = THREE.MathUtils.randFloat(3, 6);
  const liftDuration = THREE.MathUtils.randFloat(4, 7);
  const dissipateDuration = THREE.MathUtils.randFloat(2, 4);
 
  const tornado = {
    class: tornadoClass, group, baseScale: group.scale.clone(), funnel,
    baseFunnelOpacity: outerFunnelMaterial.uniforms.uOpacity.value,
    tornadoDust, inflow, haze, debrisSystem, subVortices, hpShroud,
    appearanceType,
    isDevEvent: !!overrides?.isDevEvent,
    debris: { rotation: { y: 0 }, position: { y: 0 } },
    cloudCluster, cloudShells, wallCloud, dangerRing, probeZone,
    age: 0, state: 'forming', stateTimer: 0,
    formDuration, touchdownDuration, matureDuration, weakenDuration, liftDuration, dissipateDuration,
    touchdownProgress: 0, liftProgress: 0, lifecycleStrength: 0,
    directionTimer: 0, speedTimer: 0, damageTimer: 0, intercepted: false,
    speed: THREE.MathUtils.randFloat(TORNADO_SPEED_MIN, TORNADO_SPEED_MAX),
    dangerRadius: TORNADO_DANGER_RADIUS * tornadoClass.size,
    probeRadius: TORNADO_PROBE_RADIUS * tornadoClass.size,
    outerRadius: TORNADO_DANGER_RADIUS * tornadoClass.size + TORNADO_OUTER_ZONE_WIDTH * tornadoClass.size,
    coreRadius: TORNADO_PROBE_RADIUS * tornadoClass.size * 0.45,
    direction: path ? path.direction : new THREE.Vector2(Math.cos(Math.random() * Math.PI * 2), Math.sin(Math.random() * Math.PI * 2)),
    parent, orbitAngle, orbitRadius,
    orbitSpeed: THREE.MathUtils.randFloat(0.5, 1.2),
    spinDirection
  };
 
  tornado.evolve = tornadoClass.size > 1;
  tornado.peakLevel = Math.min(5, Math.max(1, Math.round(tornadoClass.size)));
  tornado.classNum = tornado.evolve ? 1 : tornado.peakLevel;
  tornado.evolutionLevel = tornado.evolve ? 1 : tornado.peakLevel;
  tornado.evolutionSize = tornadoClass.size;
  tornado.evolutionWindMS = tornadoClass.windMS;
  tornado.evolutionTrend = 0;
  if (tornado.evolve) Object.assign(tornado, rollEvolutionParams(tornado.peakLevel));
  applyTornadoEvolution(tornado, tornado.evolutionLevel, tornado.classNum, 0);
  if (!tornado.baseFunnelScale) tornado.baseFunnelScale = tornado.funnel.scale.clone();  // dev events never set this
 
  if (overrides) {
    tornado.serverId = overrides.id;
    tornado.serverManaged = true;
    tornado.direction = new THREE.Vector2(overrides.dirX, overrides.dirZ);
    tornado.spinDirection = overrides.spinDirection;
    tornado.speed = overrides.speed;
    group.position.set(overrides.x, 0, overrides.z);
  }
  tornadoes.push(tornado);
  return tornado;
}
function isVegetationPositionClear(position) {
  if (serviceLayout.isInLot(position.x, position.z, 6)) return false;
  if (isRiverOrLakeAt(position.x, position.z)) return false;
  if (SIGNAL_TOWERS.some(t => !t.destroyed && t.group.position.distanceTo(position) < 8)) return false;
  if (FARM_PLOTS.some(f => Math.hypot(f.center.x - position.x, f.center.y - position.z) < Math.hypot(f.width, f.depth) / 2 + 4)) return false;
  if (position.distanceTo(vehicle.position) < 8) return false;
  if (isPointOnRoad(position.x, position.z, 5)) return false;
  if (isNearVillage(position, 90) || position.distanceTo(INDUSTRIAL_CENTER) < 170) return false;
  if (position.distanceTo(LAB_POSITION) < 70) return false;
  if (isInPlayerParkingLot(position.x, position.z, 6) || Math.hypot(position.x - LAB_LOT_CENTER.x, position.z - LAB_LOT_CENTER.y) < 60) return false;
  if (structures.some((structure) => (structure.type === 'building' && !structure.destroyed && structure.object.position.distanceTo(position) < Math.max(10, (structure.object.userData.collisionHalfWidth || 5) + (structure.object.userData.collisionHalfDepth || 5))))) return false;
  return !tornadoes.some((tornado) => position.distanceTo(tornado.group.position) <= tornado.dangerRadius);
}
const savedSettings = (() => { try { return JSON.parse(localStorage.getItem('gameSettings') || '{}'); } catch { return {}; } })();
// Player-only options (this device, never networked): detail override, rain drops, vegetation, debris
let detailOverride = [0, 1, 2, 3].includes(savedSettings.detail) ? savedSettings.detail : 1;
let rainDropsEnabled = savedSettings.rainDrops !== false;
let vegetationEnabled = savedSettings.vegetation === true;         // grass, flowers, bushes (never trees)
let debrisEnabled = savedSettings.debris === true;                 // all destruction debris, rocks and flying debris (never poles / trees)
// Player-only performance options (this device, never networked)
let mirrorMode = ['off', 'low', 'auto'].includes(savedSettings.mirror) ? savedSettings.mirror : 'off';    // first-person rear-view mirror
let frameCap = [0, 30, 60, 72, 90].includes(savedSettings.frameCap) ? savedSettings.frameCap : 60;      // desktop fps cap, 0 = unlimited
let vehicleFx = ['off', 'low', 'high'].includes(savedSettings.vehicleFx) ? savedSettings.vehicleFx : 'off'; // tyre trails / spray / smoke / dust / grass tracks
let radarRate = [10, 15, 30].includes(savedSettings.radarRate) ? savedSettings.radarRate : 30;          // storm radar refresh (Hz) while the map is closed
let hudRate = [15, 30].includes(savedSettings.hudRate) ? savedSettings.hudRate : 30;                    // HUD + minimap refresh (Hz)
let msaaOverride = [0, 2, 4, 8].includes(savedSettings.msaa) ? savedSettings.msaa : 2;
let filmOverride = typeof savedSettings.film === 'boolean' ? savedSettings.film : false;
let windDustEnabled = savedSettings.windDust !== false;
let settingsOpen = false;
const GRAPHICS_QUALITY = {
  low:   { maxPixelRatio: 1.5, shadows: false, shadowMapSize: 768,  shadowType: THREE.PCFSoftShadowMap, detailLevel: 0, meshRatio: 0.25, distScale: 0.5, msaa: 0, bloom: false, film: false },
  mid:   { maxPixelRatio: 2,   shadows: false, shadowMapSize: 1024, shadowType: THREE.PCFShadowMap,     detailLevel: 1, meshRatio: 0.50, distScale: 0.8, msaa: 2, bloom: true,  film: false },
  high:  { maxPixelRatio: 3,   shadows: true,  shadowMapSize: 2048, shadowType: THREE.PCFSoftShadowMap, detailLevel: 2, meshRatio: 0.75, distScale: 1.0, msaa: 4, bloom: true,  film: true  },
  ultra: { maxPixelRatio: 4,   shadows: true,  shadowMapSize: 4096, shadowType: THREE.PCFSoftShadowMap, detailLevel: 3, meshRatio: 1.00, distScale: 1.3, msaa: 8, bloom: true,  film: true  }
};
let renderDistanceMultiplier = THREE.MathUtils.clamp(Number(savedSettings.renderDistance) || 0.5, 0.5, 2);
let graphicsQuality = GRAPHICS_QUALITY[savedSettings.graphicsQuality] ? savedSettings.graphicsQuality : 'mid';
const DETAIL_MESH_RATIO = [0.25, 0.5, 0.75, 1];
const effectiveDetail = () => detailOverride ?? (GRAPHICS_QUALITY[graphicsQuality] || GRAPHICS_QUALITY.high).detailLevel;
const currentMeshRatio = () => DETAIL_MESH_RATIO[effectiveDetail()];
const qualityPreset = () => GRAPHICS_QUALITY[graphicsQuality] ?? GRAPHICS_QUALITY.high;
const qualityDistScale = () => qualityPreset().distScale;
const TREE_CAP = IS_MOBILE ? 500 : 2000;
const vegetation = createVegetation({
  scene, renderer, terrain, terrainHeightAt,
  playBounds: PLAY_BOUNDS, ringTrees: IS_MOBILE ? 160 : 700, borderTrees: IS_MOBILE ? 120 : 420,
  isPositionClear: isVegetationPositionClear,
  getTornadoes: () => tornadoes,
  getCamera: () => camera,
  getVehicle: () => vehicle,
  getLights: () => ({ sun, hemi: hemiLight, ambient: ambientLight }),
  getRain: () => groundWetness,
  getDistanceScale: () => renderDistanceMultiplier * qualityDistScale(),
  isGrassEnabled: () => vegetationEnabled && !IS_MOBILE && (graphicsQuality === 'high' || graphicsQuality === 'ultra'),
  lawnZones: [
    ...CITY_ROAD_REGIONS.map(r => ({ x: r.centerX, z: r.centerZ, inner: 360, outer: 520 })),
    ...VILLAGE_CENTERS.map(c => ({ x: c.x, z: c.z, inner: 80, outer: 180 }))
  ],
  worldBounds: WORLD_BOUNDS, maxTrees: TREE_CAP, staticWorld
});
const trees = vegetation.trees;
const addTree = vegetation.addTree;
function addStreetTrees(limit = 150) {
  const rnd = createSeededRandom(WORLD_SEED + 909);
  const off = ROAD_LAYOUT.halfWidth + ROAD_CURB_WIDTH + ROAD_SIDEWALK_WIDTH + 1.4;
  const local = new THREE.Vector3();
  const nearLamp = (x, z) => streetLamps.some(l => {
    const dx = l.userData.wx - x, dz = l.userData.wz - z;
    return dx * dx + dz * dz < 20;
  });
  const inFrontOfHouse = (x, z) => structures.some(s => {
    if (s.type !== 'building' || s.destroyed) return false;
    const o = s.object, d = o.userData.dimensions;
    if (!d || Math.abs(o.position.x - x) > 40 || Math.abs(o.position.z - z) > 40) return false;
    o.worldToLocal(local.set(x, 0, z));
    return Math.abs(local.x) < d.width / 2 + 2.5 && local.z > -d.depth / 2 - 1;
  });
  let placed = 0;
  for (const region of CITY_ROAD_REGIONS) {
    for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
      const o = i * ROAD_LAYOUT.spacing;
      for (const horizontal of [true, false]) for (const side of [-1, 1]) {
        for (let t = -216 + rnd() * 6; t <= 216; t += 19 + rnd() * 7) {
          if (placed >= limit) return placed;
          const rel = ((t % ROAD_LAYOUT.spacing) + ROAD_LAYOUT.spacing) % ROAD_LAYOUT.spacing;
          if (Math.min(rel, ROAD_LAYOUT.spacing - rel) < 13) continue;
          if (rnd() < 0.35) continue;
          const x = region.centerX + (horizontal ? t : o + side * off);
          const z = region.centerZ + (horizontal ? o + side * off : t);
          if (serviceLayout.isInLot(x, z, 4) || isInPlayerParkingLot(x, z, 4) || nearLamp(x, z) || inFrontOfHouse(x, z)) continue;
          if (addTree(new THREE.Vector3(x, terrainHeightAt(x, z), z), { scale: 0.75 + rnd() * 0.35, round: rnd() < 0.8 })) placed++;
        }
      }
    }
  }
  return placed;
}
const WINDMILL_CAP = 24, WINDMILL_RESPAWN_INTERVAL = 120;
const windmills = [];
const windmillClusterSites = [];
let windmillRespawnTimer = 0;
let windmillRespawnPending = false;
const windmillTowerMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.55, metalness: 0.1 });
const windmillNacelleMat = new THREE.MeshStandardMaterial({ color: 0xd2d2cc, roughness: 0.5, metalness: 0.15 });
const windmillBladeMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.4 });
function buildWindmill(position) {
  const group = new THREE.Group();
  group.position.copy(position);
  group.rotation.y = Math.random() * Math.PI * 2;
  const H = THREE.MathUtils.randFloat(26, 34);
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.1, H, 10), windmillTowerMat);
  tower.position.y = H / 2; group.add(tower);
  const nacelle = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 3.4), windmillNacelleMat);
  nacelle.position.set(0, H, 1.3); group.add(nacelle);
  const hubGroup = new THREE.Group();
  hubGroup.position.set(0, H, 3.1); group.add(hubGroup);
  hubGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), windmillNacelleMat));
  const bl = THREE.MathUtils.randFloat(8, 11);
  for (let i = 0; i < 3; i++) {
    const g = new THREE.BoxGeometry(0.18, bl, 0.8);
    g.translate(0, bl / 2, 0);
    const blade = new THREE.Mesh(g, windmillBladeMat);
    blade.rotation.z = (i / 3) * Math.PI * 2;
    hubGroup.add(blade);
  }
  group.userData.damageParts = {
    tower: [tower], nacelle: [nacelle], blades: [...hubGroup.children].slice(1)
  };
  scene.add(group);
  return { group, hubGroup, spinSpeed: THREE.MathUtils.randFloat(1.2, 2.4), destroyed: false };
}
function isWindmillPositionClear(position) {
  if (position.x < WORLD_BOUNDS.minX + 90 || position.x > WORLD_BOUNDS.maxX - 90 ||
      position.z < WORLD_BOUNDS.minZ + 90 || position.z > WORLD_BOUNDS.maxZ - 90) return false;
  const lakeRadius = Math.hypot((position.x - LAKE.centerX) / LAKE.radiusX, (position.z - LAKE.centerZ) / LAKE.radiusZ);
  if (isRiverOrLakeAt(position.x, position.z) || terrainDistanceToRiver(position.x, position.z) < RIVER_BANK_OFFSET + 25 || lakeRadius < 1.2) return false;
  if (isPointOnRoad(position.x, position.z, 20) || isPointOnRuralRoad(position.x, position.z, 20) ||
      isPointOnDirtTrack(position.x, position.z, 20) || nearBypass(position.x, position.z, 20)) return false;
  if (FARM_PLOTS.some(f => Math.hypot(f.center.x - position.x, f.center.y - position.z) < Math.hypot(f.width, f.depth) / 2 + 20)) return false;
  if (isNearVillage(position, 220) || position.distanceTo(LAB_POSITION) < 180 || position.distanceTo(INDUSTRIAL_CENTER) < 240) return false;
  if (windmills.some(w => !w.destroyed && w.group.position.distanceTo(position) < 60)) return false;
  if (structures.some(s => s.type === 'building' && !s.destroyed && s.object.position.distanceTo(position) < 45)) return false;
  return true;
}
function generateWindmillClusterSites() {
  windmillClusterSites.length = 0;
  for (const anchor of WINDMILL_CLUSTER_ANCHORS) {
    const centerX = anchor.x + THREE.MathUtils.randFloatSpread(70);
    const centerZ = anchor.z + THREE.MathUtils.randFloatSpread(70);
    const count = Math.random() < 0.5 ? 5 : 6;
    const isLine = Math.random() < 0.5;
    const angle = anchor.vertical
      ? Math.PI / 2 + THREE.MathUtils.randFloatSpread(0.4)
      : Math.random() * Math.PI;
    const majorRadius = isLine ? (count - 1) * 37 : 168;
    const minorRadius = isLine ? 12 : 62;
    for (let i = 0; i < count; i++) {
      const t = isLine ? (i / (count - 1) - 0.5) * 2 : (i / count) * Math.PI * 2;
      const baseAlong = isLine ? t * majorRadius : Math.cos(t) * majorRadius;
      const baseAcross = isLine ? THREE.MathUtils.randFloatSpread(minorRadius) : Math.sin(t) * minorRadius;
      for (let attempt = 0; attempt < 12; attempt++) {
        const along = baseAlong + (attempt === 0 ? 0 : THREE.MathUtils.randFloatSpread(36));
        const across = baseAcross + (attempt === 0 ? 0 : THREE.MathUtils.randFloatSpread(36));
        const x = centerX + along * Math.cos(angle) - across * Math.sin(angle);
        const z = centerZ + along * Math.sin(angle) + across * Math.cos(angle);
        const site = new THREE.Vector3(x, terrainHeightAt(x, z), z);
        if (!isWindmillPositionClear(site) || windmillClusterSites.some(other => other.distanceTo(site) < 55)) continue;
        windmillClusterSites.push(site);
        break;
      }
    }
  }
}
function addWindmill() {
  const p = windmillClusterSites.find(site => !windmills.some(w => !w.destroyed && w.site === site));
  if (!p) return false;
  const w = buildWindmill(p);
  w.site = p;
  windmills.push(w);
  const rec = { object: w.group, type: 'windmill', destroyed: false, windmillRef: w };
  structures.push(rec);
  applyStructureDetail(rec, currentMeshRatio());
  return true;
}
function updateWindmills(dt) {
  for (const w of windmills) if (!w.destroyed && (w.damageStage || 0) < 1) w.hubGroup.rotation.z += dt * w.spinSpeed;
}
const _detailBox = new THREE.Box3(), _detailSize = new THREE.Vector3();
const TREE_RENDER_DISTANCE=200;
const BUILDING_LOD_DISTANCE=200;
const BUILDING_LOD_FAR_DISTANCE=300;
const STREETLIGHT_RENDER_DISTANCE=500;
const STREETLIGHT_LOD_NEAR=200;
const STREETLIGHT_LOD_MID=400;
const WINDMILL_LOD_NEAR=300;
const WINDMILL_LOD_MID=600;
const WINDMILL_LOD_FAR=900;
Math.random = createSeededRandom(WORLD_SEED + 2);
generateWindmillClusterSites();
while (windmills.length < WINDMILL_CAP && addWindmill()) {}
Math.random = _originalMathRandom;
Math.random = createSeededRandom(WORLD_SEED + 1);
addStreetTrees(IS_MOBILE ? 70 : 150);
vegetation.populate();
const groundCover = createGroundCover({
  scene, terrainHeightAt, worldBounds: WORLD_BOUNDS, seed: WORLD_SEED, isMobile: IS_MOBILE,
  getQuality: () => graphicsQuality,
  getVehicle: () => vehicle, getTornadoes: () => tornadoes,
  getDistanceScale: () => renderDistanceMultiplier * qualityDistScale(),
  lawnZones: [...CITY_ROAD_REGIONS.map(r => ({ x: r.centerX, z: r.centerZ, inner: 360 })), ...VILLAGE_CENTERS.map(c => ({ x: c.x, z: c.z, inner: 80 }))],
  isClear: (x, z, m) => !isPointOnRoad(x, z, m + 2) && !isPointOnRuralRoad(x, z, m + 2) && !nearBypass(x, z, m + 6) &&
    !isRiverOrLakeAt(x, z) && terrainDistanceToRiver(x, z) > RIVER_BANK_OFFSET - 15 &&
    !serviceLayout.isInLot(x, z, 6) && !isInPlayerParkingLot(x, z, m + 3) &&
    Math.hypot(x - LAB_POSITION.x, z - LAB_POSITION.z) > 70 &&
    Math.hypot(x - INDUSTRIAL_CENTER.x, z - INDUSTRIAL_CENTER.z) > 125,
  getObstacles: () => [
    ...structures.filter(s => (s.type === 'building' || s.type === 'laboratory' || s.type === 'tower') && !s.destroyed).map(s => {
      const u = s.object.userData, p = s.object.position;
      return { x: p.x + (u.collisionCenterOffsetX || 0), z: p.z + (u.collisionCenterOffsetZ || 0), r: Math.max(u.collisionHalfWidth || 4, u.collisionHalfDepth || 4) + 2 };
    }),
    ...FARM_PLOTS.map(f => ({ x: f.center.x, z: f.center.y, r: Math.hypot(f.width, f.depth) / 2 + 2 })),
    ...FARMSTEADS.map(f => ({ x: f.x, z: f.z, r: f.radius }))
  ],
  resolveCircle: (x, z, r) => resolveVehicleCircle(vehicle, x, z, r + 0.12, bumpVehicle),
  onStumble: (k, side) => {
    bodyPitchV += k * 2.2; bodyRollV += side * k * 3;
    impactShake = Math.max(impactShake, k * 0.35);
    if (k > 0.7 && currentTierIndex !== DEV_TIER_INDEX) repairSystem.applyDamage(k * 2, { source: 'rock' });
  },
  onCrush: (kind, x, y, z) => {
    if (vehicleSmokeParticles.length > 240) return;
    createVehicleSmokeParticle(new THREE.Vector3(x, y + 0.3, z),
      new THREE.Vector3(THREE.MathUtils.randFloatSpread(2), 1.2, THREE.MathUtils.randFloatSpread(2)), 0.6, 0.7);
    const p = vehicleSmokeParticles[vehicleSmokeParticles.length - 1];
    p.mesh.material.color.setHex(kind === 'flower' ? 0xe8a0c0 : 0x6a8f40);
    p.mesh.material.blending = THREE.NormalBlending;
  }
});
groundCover.populate();
Math.random = _originalMathRandom;

let probeCooldown = 0;
const PROBE_COOLDOWN_TIME = 10.0;
const PROBE_LIFETIME = 60;
const probeMarkers = [];
const MAX_RADAR_PROBES=3;
const PROBE_TYPES=[
  {id:'dot1',name:'Dot-1',cost:100,payout:600},
  {id:'dot5',name:'Dot-5',cost:200,payout:1200},
  {id:'twistX',name:'Twist-X',cost:750,payout:6000},
  {id:'radar',name:'Radar',cost:7500,payout:10000}
];
const PROBE_DAMAGE_BY_CLASS = {EF1: 2,EF2: 5,EF3: 7,EF4: 15,EF5: 20,EF6: 35};
const REPAIR_TIER_COST = 50;
function getRepairCost() {
  const missingHealth = vehicle.maxHealth - vehicle.health;
  if (missingHealth <= 0) return 0;
  const tier = Math.ceil(missingHealth / 10);
  return REPAIR_TIER_COST * (tier + 1);
}
let activeProbeType = 'dot1';
const probeInventoryList = document.getElementById('probeInventoryList');
const probeInventoryCapacity = document.getElementById('probeInventoryCapacity');
const probeInventoryRenderCache = new Map();
let lastRenderedProbeInventoryTier = null;
function inventoryForVehicle(tierIndex = currentTierIndex) {
  return vehicleStates[String(tierIndex)]?.probeInventory || [];
}
function getOwnedProbeCount(tierIndex = currentTierIndex) {
  return inventoryForVehicle(tierIndex).length + probeMarkers.filter(p => p.vehicleTierIndex === tierIndex).length;
}
function getOwnedRadarCount(tierIndex = currentTierIndex) {
  return inventoryForVehicle(tierIndex).filter(unit => unit.type === 'radar').length +
    probeMarkers.filter(p => p.vehicleTierIndex === tierIndex && p.probeType === 'radar').length;
}
function renderProbeInventory() {
  if (!probeInventoryList || !probeInventoryCapacity) return;
  const tier = VEHICLE_TIERS[currentTierIndex];
  const stock = inventoryForVehicle();
  const deployed = probeMarkers.filter(p => p.vehicleTierIndex === currentTierIndex);
  const owned = stock.length + deployed.length;
  probeInventoryCapacity.textContent = `${owned} / ${tier.probeCapacity} · ${tier.name}`;
  const rows = [
    ...stock.map(unit => ({ unit, deployed: false })),
    ...deployed.map(probe => ({ unit: { id: probe.inventoryId, type: probe.probeType, hp: probe.hp }, deployed: true }))
  ];
  const signature = rows.map(({ unit, deployed: isDeployed }) => `${unit.id}:${unit.type}:${Math.ceil(unit.hp)}:${isDeployed}`).join('|');
  let cached = probeInventoryRenderCache.get(currentTierIndex);
  if (!cached || cached.signature !== signature) {
    let html;
    if (!rows.length) {
      html = '<div class="probe-inventory-empty">No probes in this vehicle. Buy probes from the Probes menu.</div>';
    } else {
      html = rows.map(({ unit, deployed: isDeployed }) => {
        const type = PROBE_TYPES.find(probe => probe.id === unit.type);
        const health = isDeployed ? `${Math.ceil(unit.hp)} HP` : '— HP';
        const status = isDeployed ? 'ACTIVE' : 'INACTIVE';
        const actions = isDeployed
          ? '<div class="probe-inv-actions"><button type="button" class="probe-inv-deploy" disabled>DEPLOYED</button></div>'
          : `<div class="probe-inv-actions"><button type="button" class="probe-inv-deploy" data-probe-unit="${unit.id}">DEPLOY</button><button type="button" class="probe-inv-delete" data-delete-probe-unit="${unit.id}" aria-label="Delete ${type?.name || unit.type}">DELETE</button></div>`;
        return `<div class="probe-inventory-row${isDeployed ? ' is-deployed' : ''}"><span>${type?.name || unit.type}</span><span>${health}</span><span class="probe-inv-status">${status}</span>${actions}</div>`;
      }).join('');
    }
    cached = { signature, html };
    probeInventoryRenderCache.set(currentTierIndex, cached);
  }
  if (lastRenderedProbeInventoryTier !== currentTierIndex || probeInventoryList.dataset.signature !== signature) {
    probeInventoryList.innerHTML = cached.html;
    probeInventoryList.dataset.signature = signature;
    lastRenderedProbeInventoryTier = currentTierIndex;
  }
}
probeInventoryList?.addEventListener('click', event => {
  const deleteButton = event.target.closest('[data-delete-probe-unit]');
  if (deleteButton) {
    const inventory = inventoryForVehicle();
    const index = inventory.findIndex(unit => unit.id === deleteButton.dataset.deleteProbeUnit);
    if (index >= 0) {
      inventory.splice(index, 1);
      queueSave(userId, snapshotForSave);
      renderProbeInventory();
      if (!document.getElementById('probeShop').classList.contains('hidden')) renderProbeShop();
    }
    return;
  }
  const button = event.target.closest('[data-probe-unit]');
  if (!button) return;
  const unit = inventoryForVehicle().find(item => item.id === button.dataset.probeUnit);
  if (unit) tryDropProbe(unit.type, unit.id);
});
probeInventoryUiReady = true;
const probeResearch = createProbeResearch({
  tornadoes,
  probeMarkers,
  addCoins: (amount) => { coins += amount; updateCoinsUI(); },
  getVehiclePosition: () => vehicle.position,
  retrieveProbe: (p) => retrieveProbe(p),
  reportProbeReward: (p, reward) => {
    if (p.networkId) networkSystem.finishProbe(p.networkId, reward);
  }
});
function tryDropProbe(probeType = activeProbeType, inventoryId = null){
  if(probeCooldown>0)return;
  const inventory = inventoryForVehicle();
  const unitIndex = inventoryId
    ? inventory.findIndex(unit => unit.id === inventoryId)
    : inventory.findIndex(unit => unit.type === probeType);
  if (unitIndex < 0) return;
  const [unit] = inventory.splice(unitIndex, 1);
  activeProbeType = unit.type;
  const marker=buildProbe(unit.type);
  marker.position.copy(vehicle.position);
  marker.position.y=0;
  marker.rotation.y=Math.random()*Math.PI*2;
  probeCooldown=PROBE_COOLDOWN_TIME;
  scene.add(marker);
  const probeEntry={
    mesh:marker, tornado:null, probeType:unit.type, inventoryId:unit.id, vehicleTierIndex:currentTierIndex,
    hp:unit.hp, maxHp:PROBE_HP_BY_TYPE[unit.type],
    earnings:0, blink:Math.random()*Math.PI*2,
    lifetime:probeResearch.specs[unit.type]?probeResearch.specs[unit.type].life:PROBE_LIFETIME,
    payoutTimer:0,
  };
  probeEntry.networkId = `${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  networkSystem.deployProbe(probeEntry.networkId, unit.type, marker.position.x, marker.position.z);
  probeMarkers.push(probeEntry);
  probeResearch.attach(probeEntry);
  queueSave(userId,snapshotForSave);
  renderProbeInventory();
}
function removeDeployedProbe(p, reason){
  const idx=probeMarkers.indexOf(p);
  if(idx<0)return false;
  probeResearch.finish(p,reason);
  scene.remove(p.mesh);
  probeMarkers.splice(idx,1);
  networkSystem.removeProbe(p.networkId);
  if(reason!=='destroyed'&&p.hp>0){
    vehicleStates[String(p.vehicleTierIndex)]?.probeInventory.push({id:p.inventoryId,type:p.probeType,hp:p.hp});
  }
  queueSave(userId,snapshotForSave);
  renderProbeInventory();
  if(!document.getElementById('probeShop').classList.contains('hidden'))renderProbeShop();
  return true;
}
function retrieveProbe(p){return removeDeployedProbe(p,'retrieved');}
function tryRetrieveNearestProbe(){
  const p=probeResearch.nearestRetrievable();
  if(p)retrieveProbe(p);
}
function updateCoinsUI() {
  document.getElementById('coinCount').textContent = coins; 
  queueSave(userId, snapshotForSave);
}
const PROBE_FAMILIES = [
  { label: 'DOT', items: [
    { id: 'dot1', label: 'Dot-1' },
    { id: 'dot5', label: 'Dot-5' }
  ] },
  { label: 'TWIST-X', items: [{ id: 'twistX', label: 'Twist-X' }] },
  { label: 'RADAR', items: [{ id: 'radar', label: 'Radar', note: 'Remote sensing from long range. No core depth or pressure data. Limited to 3 owned.' }] }
];
const probeShop = createProbeShop({
  families: PROBE_FAMILIES,
  getStats: (id) => {
    const type = PROBE_TYPES.find((p) => p.id === id);
    const spec = probeResearch.specs[id] || { dataValue: 1, life: 60 };
    return { cost: type.cost, payout: type.payout, dataValue: spec.dataValue, life: spec.life, hp: PROBE_HP_BY_TYPE[id], remote: !!spec.remote };
  },
  getCoins: () => coins,
  getCapacity: () => VEHICLE_TIERS[currentTierIndex].probeCapacity,
  getOwned: () => getOwnedProbeCount(),
  getStock: (id) => inventoryForVehicle().filter((u) => u.type === id).length,
  getDeployed: (id) => probeMarkers.filter((p) => p.vehicleTierIndex === currentTierIndex && p.probeType === id).length,
  getVehicleName: () => VEHICLE_TIERS[currentTierIndex].name,
  getActive: () => activeProbeType,
  getBuyState: (id) => {
    const type = PROBE_TYPES.find((p) => p.id === id);
    if (getOwnedProbeCount() >= VEHICLE_TIERS[currentTierIndex].probeCapacity) return { ok: false, reason: 'Vehicle full' };
    if (id === 'radar' && getOwnedRadarCount() >= MAX_RADAR_PROBES) return { ok: false, reason: 'Max 3 radar owned' };
    if (coins < type.cost) return { ok: false, reason: `Need ©${type.cost - coins} more` };
    return { ok: true };
  },
  onSelect: (id) => { activeProbeType = id; probeResearch.preview(id); },
  onBuy: (id) => {
    const type = PROBE_TYPES.find((p) => p.id === id);
    coins -= type.cost;
    inventoryForVehicle().push(createProbeInventoryUnit(id));
    updateCoinsUI();
    renderProbeInventory();
  },
  buildPreview: (id) => buildProbe(id)
});
const renderProbeShop = () => probeShop.refresh();
function toggleProbeShop() { probeShop.toggle(); }

document.getElementById('garageButton').addEventListener('click', toggleGarage);
document.getElementById('probeShopButton').addEventListener('click', toggleProbeShop);
document.getElementById('garageClose').addEventListener('click', toggleGarage);


const menuToggle = document.getElementById('menuToggle');
const hudMenu = document.getElementById('hudMenu');
menuToggle.addEventListener('click', () => {
  const hidden = hudMenu.classList.toggle('hidden');
  menuToggle.setAttribute('aria-expanded',String(!hidden));
  menuToggle.setAttribute('aria-label',hidden ? 'Show menu' : 'Hide menu');
  menuToggle.textContent = hidden ? '☰' : '×';
});

const fullscreenButton = document.getElementById('fullscreenButton');
const settingsButton = document.getElementById('settingsButton');
const settingsPanel = document.getElementById('settingsPanel');
const graphicsQualitySelect = document.getElementById('graphicsQuality');
const shadowsToggle = document.getElementById('shadowsToggle');
const bloomToggle = document.getElementById('bloomToggle');
const masterVolume = document.getElementById('masterVolume');
const vehicleVolume = document.getElementById('vehicleVolume');
const tornadoVolume = document.getElementById('tornadoVolume');
const masterVolumeValue = document.getElementById('masterVolumeValue');
const vehicleVolumeValue = document.getElementById('vehicleVolumeValue');
const tornadoVolumeValue = document.getElementById('tornadoVolumeValue');
const cameraSensitivity = document.getElementById('cameraSensitivity');
const cameraSensitivityValue = document.getElementById('cameraSensitivityValue');
const renderDistance = document.getElementById('renderDistance');
const renderDistanceValue = document.getElementById('renderDistanceValue');
function isInside(obj, root, test = () => false) {
  for (let o = obj; o && o !== root; o = o.parent) if (test(o)) return true;
  return false;
}
function collectCosmeticMeshes(root, isGameplayObj) {
  if (!root) return [];
  if (root.userData._cosmeticMeshes) return root.userData._cosmeticMeshes;
  const list = [];
  root.traverse((obj) => {
    if (!obj.isMesh || obj.userData.isGameplayMesh || isGameplayObj?.(obj) || isInside(obj, root, isGameplayObj)) return;
    if (obj.geometry) {
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
      _detailBox.copy(obj.geometry.boundingBox);
      _detailSize.copy(_detailBox.max).sub(_detailBox.min);
      const vol = _detailSize.x * _detailSize.y * _detailSize.z;
      const verts = obj.geometry.attributes.position?.count ?? 0;
      list.push({ obj, vol, big: verts > 1500 });
    } else {
      list.push({ obj, vol: 0, big: false });
    }
  });
  const rest = list.filter(e => !e.big).sort((a, b) => b.vol - a.vol);
  const keepCount = Math.max(1, Math.ceil(rest.length * 0.25));
  const decorative = rest.slice(keepCount).map((entry) => entry.obj);
  root.userData._cosmeticMeshes = decorative;
  return decorative;
}
function applyCosmeticMeshBudget(root, ratio, isGameplayObj) {
  const decorative = collectCosmeticMeshes(root, isGameplayObj);
  const visibleLimit = Math.ceil(decorative.length * ratio);
  for (let i = 0; i < decorative.length; i++) {
    const obj = decorative[i];
    if (obj.isInstancedMesh) {
      if (obj.userData._fullCount === undefined) obj.userData._fullCount = obj.count;
      obj.count = Math.ceil(obj.userData._fullCount * ratio);
    } else {
      obj.visible = i < visibleLimit;
    }
  }
}
function applyStructureDetail(s, ratio) {
  const dmg = s.object.userData?.damageParts;
  const isDmg = o => dmg && (dmg.walls?.includes(o) || dmg.roof?.includes(o) || dmg.windows?.includes(o)
    || dmg.blades?.includes(o) || dmg.nacelle?.includes(o) || dmg.tower?.includes(o));
  applyCosmeticMeshBudget(s.object, ratio, isDmg);
}
function applySceneMeshDetail(ratio) {
  for (const vg of vehicleStyleGroups) {
    applyCosmeticMeshBudget(vg, ratio, (o) => o.userData.isVehicleWheel || o.userData.isDeployPart || o === vg.userData?.radarGroup);
  }
  for (const s of structures) {
    if (s.destroyed || !s.object || s.type === 'building') continue;
    applyStructureDetail(s, ratio);
  }
  updateBuildingLOD();
  updateFarmLOD();
}
let shadowOverride = typeof savedSettings.shadows === 'boolean' ? savedSettings.shadows : true;
// ---------- shader rebuild after a setting changes the shader layout ----------
// renderer.shadowMap.enabled/type are baked into every shader program, so changing them invalidates all of them.
// Before, every material was flagged and the programs rebuilt synchronously on the next rendered frame: a multi-second
// freeze right after closing the menu. Now they are rebuilt in the background while the settings page is still open
// (the game does not render then), and the page shows its "Applying settings" indicator until it is done.
// Settings that do not touch the shader layout (quality tiers with the same shadow type, MSAA, detail...) skip it.
let graphicsWarmed = false;                 // set once warmGraphics() has compiled everything the first time
let shaderStateKeyApplied = '';
let shaderRebuilding = false, shaderRebuildAgain = false;
let setSettingsBusy = () => {};             // wired to the settings page once it exists
const shaderStateKey = () => `${renderer.shadowMap.enabled}|${renderer.shadowMap.type}`;
function compileSceneForComposer() {
  // Programs are keyed on the render target, so compile against the composer's half-float target (what the game draws into).
  // The target only has to be bound for the synchronous part of compileAsync(); the rest is polling.
  const previousTarget = renderer.getRenderTarget();
  renderer.setRenderTarget(composer.renderTarget1);
  try { return renderer.compileAsync(scene, camera); }
  finally { renderer.setRenderTarget(previousTarget); }
}
async function rebuildShaderPrograms() {
  if (!graphicsWarmed) return;              // before the first warm-up nothing is compiled yet, so there is nothing to rebuild
  if (shaderRebuilding) { shaderRebuildAgain = true; return; }
  shaderRebuilding = true;
  setSettingsBusy(true);
  const layoutWas = poolLightsActive;
  try {
    do {
      shaderRebuildAgain = false;
      const key = shaderStateKey();
      if (key === shaderStateKeyApplied) continue;
      shaderStateKeyApplied = key;
      scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); });
      // both pool-light layouts, like warmGraphics(), so dusk / rain never compiles in the middle of play
      for (const layout of [layoutWas, !layoutWas]) {
        setPoolLightsActive(layout);
        await Promise.race([compileSceneForComposer(), new Promise(resolve => setTimeout(resolve, 10000))]);
      }
    } while (shaderRebuildAgain);
  } catch (error) {
    console.warn('Shader rebuild failed:', error);
  } finally {
    shaderRebuilding = false;
    setPoolLightsActive(layoutWas);
    updatePoolLightGate();
    setSettingsBusy(false);
  }
}
function setComposerSamples(n) {
  n = Math.min(n, renderer.capabilities.maxSamples);
  // HalfFloat MSAA needs a float-renderable colour buffer, otherwise the framebuffer is incomplete (black screen)
  const hdrOk = renderer.extensions.has('EXT_color_buffer_float') ||
                renderer.extensions.has('EXT_color_buffer_half_float');
  if (!hdrOk) n = 0;
  for (const t of [composer.renderTarget1, composer.renderTarget2]) {
    if (t.samples !== n) { t.samples = n; t.dispose(); }
  }
  fxaaPass.enabled = n === 0;
  updateFxaa();
}
function applyGraphicsQuality(quality) {
  const preset = qualityPreset();
  const pixelRatio = Math.min(basePixelRatio(), adaptivePR);
  renderer.setPixelRatio(pixelRatio);
  updateFxaa();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = shadowOverride === null ? preset.shadows : shadowOverride;
  renderer.shadowMap.type = preset.shadowType;
  renderer.shadowMap.needsUpdate = true;
  // ShadowMap.enabled/type are baked into shader programs: rebuild them in the background (no-op if unchanged).
  rebuildShaderPrograms();
  sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
  sun.shadow.map?.dispose();
  sun.shadow.map = null;
  sun.shadow.needsUpdate = true;
  setComposerSamples(msaaOverride ?? preset.msaa);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);
  if (typeof groundCover !== 'undefined') groundCover.setQuality(quality);
  filmPass.enabled = !IS_MOBILE && (filmOverride ?? preset.film);
  applySceneMeshDetail(currentMeshRatio());
  if (shadowsToggle) shadowsToggle.checked = renderer.shadowMap.enabled;
}
const startPreset = qualityPreset();
bloomPass.enabled = typeof savedSettings.bloom === 'boolean' ? savedSettings.bloom : startPreset.bloom;
graphicsQualitySelect.value = graphicsQuality;
applyGraphicsQuality(graphicsQuality);
shadowsToggle.checked = renderer.shadowMap.enabled;
bloomToggle.checked = bloomPass.enabled;
for (const [key, input, output] of [
  ['master', masterVolume, masterVolumeValue],
  ['vehicle', vehicleVolume, vehicleVolumeValue],
  ['tornado', tornadoVolume, tornadoVolumeValue]
]) {
  const stored = Number(savedSettings[`${key}Volume`]);
  audioLevels[key] = Number.isFinite(stored) ? THREE.MathUtils.clamp(stored, 0, 1) : DEFAULT_AUDIO_LEVELS[key];
  input.value = String(Math.round(audioLevels[key] * 100));
  output.textContent = `${input.value}%`;
}
{ const a = Number(savedSettings.ambientVolume); audioLevels.ambient = Number.isFinite(a) && savedSettings.ambientVolume !== undefined ? THREE.MathUtils.clamp(a, 0, 1) : DEFAULT_AUDIO_LEVELS.ambient; }
applyAudioLevels();
cameraSensitivity.value = String(THREE.MathUtils.clamp(Number(savedSettings.cameraSensitivity) || 0.25, 0.25, 3));
cameraSensitivityValue.textContent = `${Number(cameraSensitivity.value).toFixed(2).replace(/0$/, '')}×`;
renderDistance.value = String(renderDistanceMultiplier);
renderDistanceValue.textContent = `${renderDistanceMultiplier.toFixed(1)}×`;
const saveSettings = () => localStorage.setItem('gameSettings', JSON.stringify({ graphicsQuality, shadows:renderer.shadowMap.enabled, bloom:bloomPass.enabled, masterVolume:audioLevels.master, vehicleVolume:audioLevels.vehicle, tornadoVolume:audioLevels.tornado, ambientVolume:audioLevels.ambient, cameraSensitivity:Number(cameraSensitivity.value), renderDistance:renderDistanceMultiplier, detail:detailOverride, rainDrops:rainDropsEnabled, vegetation:vegetationEnabled, debris:debrisEnabled, mirror:mirrorMode, frameCap, vehicleFx, radarRate, hudRate, msaa:msaaOverride, film:filmOverride, windDust:windDustEnabled }));
settingsPanel.classList.add('hidden');                  // the old dropdown is replaced by the settings page
settingsButton.addEventListener('click', () => settingsPage.toggle());
shadowsToggle.addEventListener('change', () => {
  shadowOverride = shadowsToggle.checked;
  renderer.shadowMap.enabled = shadowsToggle.checked;
  renderer.shadowMap.needsUpdate = true;
  // ShadowMap.enabled/type are baked into shader programs: rebuild them in the background (no-op if unchanged).
  rebuildShaderPrograms();
  sun.shadow.needsUpdate = true;
  saveSettings();
});
bloomToggle.addEventListener('change', () => { bloomPass.enabled = bloomToggle.checked; saveSettings(); });
for (const [key, input, output] of [
  ['master', masterVolume, masterVolumeValue],
  ['vehicle', vehicleVolume, vehicleVolumeValue],
  ['tornado', tornadoVolume, tornadoVolumeValue]
]) {
  input.addEventListener('input', () => {
    audioLevels[key] = Number(input.value) / 100;
    output.textContent = `${input.value}%`;
    applyAudioLevels();
    saveSettings();
  });
}
graphicsQualitySelect.addEventListener('change', () => {
  graphicsQuality = GRAPHICS_QUALITY[graphicsQualitySelect.value] ? graphicsQualitySelect.value : 'high';
  shadowOverride = null;
  const p = qualityPreset();
  if (!IS_MOBILE) { bloomPass.enabled = p.bloom; }
  bloomToggle.checked = bloomPass.enabled;
  applyGraphicsQuality(graphicsQuality);
  saveSettings();
});
cameraSensitivity.addEventListener('input', () => { cameraSensitivityValue.textContent = `${Number(cameraSensitivity.value).toFixed(2).replace(/0$/, '')}×`; saveSettings(); });
renderDistance.addEventListener('input', () => {
  renderDistanceMultiplier = Number(renderDistance.value);
  renderDistanceValue.textContent = `${renderDistanceMultiplier.toFixed(1)}×`;
  saveSettings();
});
async function deleteAccountFlow() {
  if (!userId || !sessionStorage.getItem('authToken')) { alert('Log in to delete your account.'); return; }
  if (!confirm('Delete your account and saved game data permanently? This cannot be undone.')) return;
  try {
    await deletePlayer(userId);
    sessionStorage.removeItem('authToken');
    localStorage.removeItem('gameSettings');
    alert('Account deleted.');
    window.location.href = '/';
  } catch (error) { alert(`Could not delete account: ${error.message}`); }
}
document.getElementById('deleteAccountButton').addEventListener('click', deleteAccountFlow);

// Log out: flush the latest progress, drop this tab's session, go back to the login page
async function logoutFlow() {
  try { if (userId && sessionStorage.getItem('authToken')) await Promise.race([savePlayer(userId, snapshotForSave()), new Promise((r) => setTimeout(r, 1500))]); } catch (err) { console.warn('Save before logout failed:', err); }
  for (const k of ['authToken', 'userId', 'gameStarted']) sessionStorage.removeItem(k);
  window.location.href = 'index.html';
}

// Player-only world toggles (rendering only: nothing here is sent to the server or other players)
function applyWorldToggles() {
  groundCover.setToggles(vegetationEnabled, debrisEnabled);      // flowers / bushes / grass  |  pebbles / rocks / boulders
  vegetation.setBushesVisible(vegetationEnabled);
  vegetation.setGrassEnabled(vegetationEnabled && !IS_MOBILE && (graphicsQuality === 'high' || graphicsQuality === 'ultra'));
  farmDestruction.setEnabled(debrisEnabled);
  windowDrops.setEnabled(rainDropsEnabled);
}
applyWorldToggles();

const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
const settingsPage = createSettingsPage({
  getState: () => ({
    quality: graphicsQuality, detail: detailOverride ?? 'auto',
    bloom: bloomPass.enabled, shadows: renderer.shadowMap.enabled,
    rainDrops: rainDropsEnabled, vegetation: vegetationEnabled, debris: debrisEnabled,
    renderDistance: renderDistanceMultiplier, sensitivity: Number(cameraSensitivity.value),
    volumes: { ...audioLevels },
    mirror: mirrorMode, frameCap, vehicleFx, radarRate, hudRate, windDust: windDustEnabled, mobile: IS_MOBILE,
    msaa: msaaOverride ?? 'auto', film: filmOverride === null ? 'auto' : filmOverride ? 'on' : 'off'
  }),
  actions: {
    setQuality: (q) => { graphicsQualitySelect.value = q; fire(graphicsQualitySelect, 'change'); applyWorldToggles(); },
    setDetail: (d) => { detailOverride = d === 'auto' ? null : d; applySceneMeshDetail(currentMeshRatio()); saveSettings(); },
    setBloom: (on) => { bloomToggle.checked = on; fire(bloomToggle, 'change'); },
    setShadows: (on) => { shadowsToggle.checked = on; fire(shadowsToggle, 'change'); },
    setRainDrops: (on) => { rainDropsEnabled = on; windowDrops.setEnabled(on); saveSettings(); },
    setVegetation: (on) => { vegetationEnabled = on; applyWorldToggles(); saveSettings(); },
    setDebris: (on) => { debrisEnabled = on; applyWorldToggles(); saveSettings(); },
    setRenderDistance: (v) => { renderDistance.value = String(v); fire(renderDistance, 'input'); },
    setSensitivity: (v) => { cameraSensitivity.value = String(v); fire(cameraSensitivity, 'input'); },
    setVolume: (key, v) => {
      const input = { master: masterVolume, vehicle: vehicleVolume, tornado: tornadoVolume }[key];
      if (input) { input.value = String(Math.round(v * 100)); fire(input, 'input'); }
      else { audioLevels[key] = v; applyAudioLevels(); saveSettings(); }
    },
    setMirror: (m) => { mirrorMode = m; saveSettings(); },
    setFrameCap: (v) => { frameCap = Number(v); if (!IS_MOBILE) frameInterval = frameCap ? 1000 / frameCap : 0; saveSettings(); },
    setVehicleFx: (l) => { setVehicleFxLevel(l); saveSettings(); },
    setRadarRate: (v) => { radarRate = Number(v); saveSettings(); },
    setHudRate: (v) => { hudRate = Number(v); saveSettings(); },
    setWindDust: (on) => { windDustEnabled = on; saveSettings(); },
    setMsaa: (v) => { msaaOverride = v === 'auto' ? null : Number(v); setComposerSamples(msaaOverride ?? qualityPreset().msaa); saveSettings(); },
    setFilm: (v) => { filmOverride = v === 'auto' ? null : v === 'on'; filmPass.enabled = !IS_MOBILE && (filmOverride ?? qualityPreset().film); saveSettings(); },
    logout: logoutFlow,
    deleteAccount: deleteAccountFlow
  },
  onOpen: () => { settingsOpen = true; settingsButton.setAttribute('aria-expanded', 'true'); },
  onClose: () => { settingsOpen = false; settingsButton.setAttribute('aria-expanded', 'false'); }
});
setSettingsBusy = (on) => settingsPage.setBusy(on);

fullscreenButton.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) { await document.exitFullscreen(); screen.orientation?.unlock?.(); }
    else {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      if (IS_MOBILE) await Promise.resolve(screen.orientation?.lock?.('landscape')).catch(() => {});
    }
  } catch (error) { console.warn('Fullscreen is unavailable:', error); }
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
window.addEventListener('keydown', (e) => {
  if (!gameReady) return;
  keys[e.code] = true;
  if (e.code === 'KeyB') { e.preventDefault(); setBrakePedal(true); }
  if (e.code === 'KeyE') toggleEngine();
  if (e.code === 'KeyQ') pressDeployButton();
  if (e.repeat || e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  if (e.code === 'KeyZ') wiperButton.click();
  if (e.code === 'KeyG') lightsToggleButton?.click();
  if (e.code === 'KeyM') stormRadar.toggle();
  if (e.code === 'KeyV') toggleFirstPerson();
});
window.addEventListener('keyup', (e) => {
  if (!gameReady) return;
  keys[e.code] = false;
  if (e.code === 'KeyB') { e.preventDefault(); setBrakePedal(false); }
});
const joystick = document.getElementById('joystick');
const joystickKnob = document.getElementById('joystickKnob');
let joystickPointerId = null;
const joystickRadius = 45;

function updateJoystick(clientX, clientY) {
  const bounds = joystick.getBoundingClientRect();
  const offsetX = clientX - (bounds.left + bounds.width / 2);
  const offsetY = clientY - (bounds.top + bounds.height / 2);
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
joystick.addEventListener('pointermove', (event) => { if (event.pointerId === joystickPointerId) updateJoystick(event.clientX, event.clientY); });
joystick.addEventListener('pointerup', resetJoystick);
joystick.addEventListener('pointercancel', resetJoystick);

// ---- brake pedal ----
const brakePedalEl = document.getElementById('brakePedal');
let brakePedalHeld = false;
function setBrakePedal(on) {
  brakePedalHeld = on;
  brakePedalEl?.classList.toggle('is-pressed', on);
}
if (brakePedalEl) {
  brakePedalEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    brakePedalEl.setPointerCapture(e.pointerId);
    setBrakePedal(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    brakePedalEl.addEventListener(type, () => setBrakePedal(false));
  brakePedalEl.addEventListener('contextmenu', (e) => e.preventDefault());
}
window.addEventListener('blur', () => setBrakePedal(false));

const touchPts = new Map();
let pinchDist = 0;
const canvasEl = renderer.domElement;
const pinchSpan = () => { const [a, b] = touchPts.values(); return Math.hypot(a.x - b.x, a.y - b.y); };
canvasEl.addEventListener('pointerdown', (e) => {
  const isRightMouseButton = e.pointerType === 'mouse' && e.button === 2;
  const isTouch = e.pointerType === 'touch';
  if (!isRightMouseButton && !isTouch) return;
  if (isTouch) {
    touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchPts.size >= 2) {            // 2nd finger -> pinch zoom, stop orbit drag
      if (touchPts.size === 2) pinchDist = pinchSpan();
      cameraDragging = false;
      return;
    }
  }
  cameraDragging = true;
  cameraDragPointerId = e.pointerId;
  lastPointerX = e.clientX; lastPointerY = e.clientY;
  canvasEl.setPointerCapture(e.pointerId);
  canvasEl.style.cursor = 'grabbing';
});
const releasePointer = (e) => {
  touchPts.delete(e.pointerId);
  if (e.pointerId === cameraDragPointerId) { cameraDragging = false; cameraDragPointerId = null; canvasEl.style.cursor = 'grab'; }
  if (touchPts.size < 2) pinchDist = 0;
};
canvasEl.addEventListener('pointerup', releasePointer);
canvasEl.addEventListener('pointercancel', releasePointer);
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
canvasEl.addEventListener('pointermove', (e) => {
  const t = touchPts.get(e.pointerId);
  if (t) { t.x = e.clientX; t.y = e.clientY; }
  if (touchPts.size === 2 && pinchDist) {
    const span = pinchSpan();
    cameraDistance = THREE.MathUtils.clamp(cameraDistance - (span - pinchDist) * 0.06, MIN_CAMERA_DISTANCE, MAX_CAMERA_DISTANCE);
    pinchDist = span;
    return;
  }
  if (!cameraDragging || e.pointerId !== cameraDragPointerId) return;
  const sensitivity = Number(cameraSensitivity.value);
  cameraYaw -= (e.clientX - lastPointerX) * 0.006 * sensitivity;
  cameraPitch = THREE.MathUtils.clamp(cameraPitch + (e.clientY - lastPointerY) * 0.006 * sensitivity, -0.5, 1.15);
  lastPointerX = e.clientX; lastPointerY = e.clientY;
});
renderer.domElement.style.cursor = 'grab';
const GARAGE_FAMILIES = [
  { label: 'TIV', vehicles: [
    { tier: VEHICLE_TIER_INDEX.AIV, label: 'TIV-1', deploy: true },
    { tier: VEHICLE_TIER_INDEX.TIV, label: 'TIV-2', deploy: true },
    { tier: DEV_TIER_INDEX, label: 'DIV', deploy: true, dev: true }
  ] },
  { label: 'DOW', vehicles: [{ tier: VEHICLE_TIER_INDEX.DOW6, label: 'DOW-6', deploy: true }] },
  { label: 'RAX', vehicles: [{ tier: RAX_TIER_INDEX, label: 'RaXPol', deploy: true }] },
  { label: 'DOM', vehicles: [
    { tier: DOM1_TIER_INDEX, label: 'DOM1', deploy: true },
    { tier: VEHICLE_TIER_INDEX.DOM2, label: 'DOM2', deploy: true },
    { tier: DOM3_TIER_INDEX, label: 'DOM3', deploy: true }
  ] },
  { label: 'N-STORMS', vehicles: [
    { tier: VEHICLE_TIER_INDEX.SEDAN, label: 'Sedan' },
    { tier: VEHICLE_TIER_INDEX.PROBE_TRUCK, label: 'Probe Truck' },
    { tier: TITUS_TIER_INDEX, label: 'TITUS', deploy: true }
  ] },
  { label: 'TA', vehicles: [{ tier: TA_TIER_INDEX, label: 'TA' }] },
];
function buildGaragePreview(tier) {
  const group = new THREE.Group();
  group.userData.remoteVehicle = true;
  const ground = ROAD_SURFACE_Y;
  switch (tier) {
    case VEHICLE_TIER_INDEX.SEDAN: buildTwistexStyleCar(group); break;
    case VEHICLE_TIER_INDEX.PROBE_TRUCK: buildProbeTruck(group, { remote: true }); break;
    case VEHICLE_TIER_INDEX.DOM2: buildDominator2(group, addRotatingBeacon, { ground }); break;
    case VEHICLE_TIER_INDEX.AIV: buildMIV(group); break;
    case VEHICLE_TIER_INDEX.TIV: buildTIV(group, tivOpts); break;
    case DOM3_TIER_INDEX: buildDominator3(group, addRotatingBeacon, { ground }); break;
    case VEHICLE_TIER_INDEX.DOW6: buildDow6(group); break;
    case DEV_TIER_INDEX: buildDevInterceptor(group, addRotatingBeacon, { ground }); break;
    case DOM1_TIER_INDEX: buildDominator1(group, addRotatingBeacon, { ground }); break;
    case TA_TIER_INDEX: buildTA(group, { ground }); break;
    case RAX_TIER_INDEX: buildRax(group, { ground, paintColor: RAX_VEHICLE_TIER.color, addRotatingBeacon }); break;
    case TITUS_TIER_INDEX: buildTitus(group, { ground, animate: false }); break;
  }
  return group;
}
let garageOpen = false;
const garage = createGarage({
  tiers: VEHICLE_TIERS,
  families: GARAGE_FAMILIES,
  getCoins: () => coins,
  getCurrentTier: () => currentTierIndex,
  isUnlocked: isTierUnlocked,
  hasDevAccess: () => hasDevVehicleAccess(),
  buildPreview: buildGaragePreview,
  onEquip: (i) => {
    if (isTierUnlocked(i) && Number(currentTierIndex) !== i) {
      applyVehicleTier(i);
      queueSave(userId, snapshotForSave);
    }
  },
  onPurchase: (i) => {
    const tier = VEHICLE_TIERS[i];
    if (isTierUnlocked(i) || coins < tier.cost) return false;
    coins -= tier.cost;
    unlockedTiers.push(i);
    unlockedTiers = normalizeUnlockedTiers(unlockedTiers);
    applyVehicleTier(i);
    updateCoinsUI();
    queueSave(userId, snapshotForSave);
    return true;
  },
  onOpen: () => { garageOpen = true; },
  onClose: () => { garageOpen = false; }
});
const REDEEM_CODES = {
  'BETATESTCHASERS': { unlockAll: true, message: 'All vehicle tiers unlocked!' },
  'THANKSFORPLAYING': {
    coins: 7500,
    unlockTier: VEHICLE_TIER_INDEX.PROBE_TRUCK,
    message: '7,500 coins added and Probe Truck unlocked!'
  },
  'COINZ': { coins: 5000, message: '5,000 coins added!' }
};
function persistRedeemedCodes() { try { localStorage.setItem('redeemedCodes', JSON.stringify(redeemedCodes)); } catch (err) {} }

function redeemCode(rawCode) {
  const code = (rawCode || '').trim().toUpperCase();
  const feedbackEl = document.getElementById('codeRedeemFeedback');
  const setFeedback = (text, color) => { if (!feedbackEl) return; feedbackEl.textContent = text; feedbackEl.style.color = color; };
  if (code === 'DEVSTORM-EF6-9X4Q') {
    const sent = networkSystem.triggerDevEvent(code);

    if (sent) {
      setFeedback(
        'High EF5 event request sent to server.',
        '#4dff88'
      );
    } else {
      setFeedback(
        'Not connected to multiplayer server.',
        '#ff5c5c'
      );
    }

    return;
  }
  if (!code) { setFeedback('Enter a code first.', '#ffb52e'); return; }
  if (redeemedCodes.includes(code)) { setFeedback('That code has already been redeemed.', '#ffb52e'); return; }
  const reward = REDEEM_CODES[code];
  if (!reward) { setFeedback('Invalid code.', '#ff5c5c'); return; }
  if (typeof reward.coins === 'number') { coins += reward.coins; updateCoinsUI(); }
  if (reward.unlockAll) { unlockedTiers = VEHICLE_TIERS.map((_, i) => i).filter(i => i !== DEV_TIER_INDEX || hasDevVehicleAccess()); queueSave(userId, snapshotForSave); }
  if (typeof reward.unlockTier === 'number' && !unlockedTiers.includes(reward.unlockTier)) { unlockedTiers.push(reward.unlockTier); queueSave(userId, snapshotForSave); }
  redeemedCodes.push(code);
  persistRedeemedCodes();
  setFeedback(reward.message || 'Code redeemed!', '#4dff88');
  renderGarage();
  queueSave(userId, snapshotForSave);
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
  button.addEventListener('click', () => { redeemCode(input.value); input.value = ''; });
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { redeemCode(input.value); input.value = ''; } });
  wrap.appendChild(input);
  wrap.appendChild(button);
  const feedback = document.createElement('div');
  feedback.id = 'codeRedeemFeedback';
  feedback.style.cssText = 'font-size:12px;min-height:14px;margin:0 0 12px;padding:0 2px;';
  garage.redeemSlot.appendChild(wrap);
  garage.redeemSlot.appendChild(feedback);
}
createCodeRedeemUI();
const renderGarage = () => garage.refresh();
function toggleGarage() { garage.toggle(); }
const isInRedZone=()=>tornadoes.some(tornado=>vehicle.position.distanceTo(tornado.group.position)<=tornado.dangerRadius);
function tryRepairVehicle(){
  const cost=getRepairCost();
  if(cost<=0)return;
  if(isInRedZone())return;
  if(coins<cost)return;
  coins-=cost;
  vehicle.health=vehicle.maxHealth;
  updateCoinsUI();
}
const clock = new THREE.Clock();
function vortexFalloff(distance, coreRadius, outerRadius) {
  if (distance > outerRadius) return 0;
  if (distance <= coreRadius) return distance / Math.max(coreRadius, 0.001);
  return coreRadius / Math.max(distance, 0.001);
}
const isOnBypassDeck = () => vehicle.position.y > BYPASS.deckY - 3;
function resolveBuildingCollision(){
  for(const s of structures){
    if((s.type!=='building'&&s.type!=='laboratory'&&!s.collisionOnly)||s.destroyed||s.collapsing)continue;
    const b=s.object;
    if(b.userData.useStaticColliders)continue;
    resolveVehicleBox(
      vehicle,
      b.position.x + (b.userData.collisionCenterOffsetX || 0),
      b.position.z + (b.userData.collisionCenterOffsetZ || 0),
      b.userData.collisionHalfWidth,
      b.userData.collisionHalfDepth,
      b.rotation.y,
      bumpVehicle
    );
  }
}
function resolveTreeCollision() {
  vegetation.forEachNear(vehicle.position.x, vehicle.position.z, 8, t =>
    resolveVehicleCircle(vehicle, t.position.x, t.position.z, (t.userData.trunkRadius || 0.35) + 0.12, bumpVehicle));
}
function resolveStreetLampCollision(){for(const l of streetLamps){if(!l.userData.active||!l.visible)continue;const lp=l.getWorldPosition(scratchLampWorldPos);resolveVehicleCircle(vehicle,lp.x,lp.z,l.userData.collisionRadius+0.12,bumpVehicle);}}
function resolveBypassCurveWall(p){
  const c=nearestBypassCurve(p.x,p.z);
  if(!c)return false;
  const nx=(p.x-c.cx)/(c.d||1),nz=(p.z-c.cz)/(c.d||1);
  const limit=Math.max(0,c.hw-getVehicleSupport(vehicle,nx,nz));
  if(c.d>limit&&c.d>0.001){
    p.x=c.cx+nx*limit;
    p.z=c.cz+nz*limit;
    vehicle.velocity*=0.5;
    vehicle.externalVelocity.x=0;
    vehicle.externalVelocity.z=0;
  }
  return true;
}
function resolveRampRailCollision(p){
  const hw=BYPASS.width*0.5,depth=BYPASS.rampDepth;
  const slope=Math.hypot(depth,BYPASS.deckY-BYPASS.rampBottomY);
  const vStart=-depth+2,vEnd=-10*depth/slope; // rails stop ~10m below the deck opening
  for(const side of BYPASS_SIDES){
    const axis=bAxis(side);
    const supportX=axis==='x'?1:0,supportZ=axis==='x'?0:1;
    const reach=Math.max(getVehicleSupport(vehicle,supportX,supportZ),getVehicleSupport(vehicle,-supportX,-supportZ))+0.31;
    const {u,v}=bLocal(side,p.x,p.z);
    if(v<vStart||v>vEnd)continue;
    const rampY=THREE.MathUtils.lerp(BYPASS.rampBottomY,BYPASS_DECK_SURFACE_Y,(v+depth)/depth);
    if(Math.abs(p.y-rampY)>2.2)continue;
    for(const ru of BYPASS_RAMP_US[side]){
      const l=u-ru,d=Math.abs(l)-hw;
      if(Math.abs(d)>=reach)continue;
      const w=bWorld(side,ru+Math.sign(l||1)*(hw+(d>=0?reach:-reach)),v);
      p.x=w.x;p.z=w.z;
      vehicle.velocity*=0.5;
      vehicle.externalVelocity.x=0;
      vehicle.externalVelocity.z=0;
    }
  }
}
function resolveBypassCollision(){
  const p=vehicle.position;
  if(p.y<BYPASS.deckY-0.5){
    for(const c of BYPASS_COLLIDERS){
      if(p.y>c.topY+0.4)continue;
      resolveVehicleCircle(vehicle,c.x,c.z,c.radius+0.12,bumpVehicle);
    }
  }
  resolveRampRailCollision(p);
  if(p.y<BYPASS.deckY-1.8)return;
  if(resolveBypassCurveWall(p))return;
  for(const side of BYPASS_SIDES){
    const {u,v}=bLocal(side,p.x,p.z);
    const axis=bAxis(side);
    const vNX=axis==='x'?0:bSign(side),vNZ=axis==='x'?bSign(side):0;
    const lateralSupport=Math.max(getVehicleSupport(vehicle,vNX,vNZ),getVehicleSupport(vehicle,-vNX,-vNZ));
    const nearRamp=BYPASS_RAMP_US[side].some(ru=>Math.abs(u-ru)<=10);
    const onRampApproach=nearRamp&&v>=-BYPASS.rampDepth-lateralSupport&&v<=lateralSupport;
    // Both bypasses share the same along-road coordinate. Ignore the opposite
    // side unless the vehicle is actually near its deck or one of its ramps.
    if(!onRampApproach&&Math.abs(v)>BYPASS.width*0.5+lateralSupport)continue;
    const uNX=axis==='x'?1:0,uNZ=axis==='x'?0:1;
    const positiveUSupport=getVehicleSupport(vehicle,uNX,uNZ);
    const negativeUSupport=getVehicleSupport(vehicle,-uNX,-uNZ);
    if(u+positiveUSupport<BYPASS.uMin||u-negativeUSupport>BYPASS.uMax)continue;
    if(u+positiveUSupport>BYPASS.uMax){
      const w=bWorld(side,BYPASS.uMax-positiveUSupport,v);
      p.x=w.x;p.z=w.z;bumpVehicle(-uNX,-uNZ);
    }else if(u-negativeUSupport<BYPASS.uMin){
      const w=bWorld(side,BYPASS.uMin+negativeUSupport,v);
      p.x=w.x;p.z=w.z;bumpVehicle(uNX,uNZ);
    }
    const positiveOverrun=v+getVehicleSupport(vehicle,vNX,vNZ)-BYPASS.width*0.5;
    const negativeOverrun=-v+getVehicleSupport(vehicle,-vNX,-vNZ)-BYPASS.width*0.5;
    if(positiveOverrun>0&&!(nearRamp&&v<0)){
      p.x-=vNX*positiveOverrun;p.z-=vNZ*positiveOverrun;
      bumpVehicle(-vNX,-vNZ);
    }else if(negativeOverrun>0&&!(nearRamp&&v<0)){
      p.x+=vNX*negativeOverrun;p.z+=vNZ*negativeOverrun;
      bumpVehicle(vNX,vNZ);
    }
    return;
  }
}
const _tOff=new THREE.Vector3(),_tRad=new THREE.Vector3(),_tTan=new THREE.Vector3(),_tFwd=new THREE.Vector3(),_prevPos=new THREE.Vector3(),_gravity=new THREE.Vector3(0,-18.8,0);
const _debrisWind = new THREE.Vector3();
const _debrisTowardTornado = new THREE.Vector3();
const _nearest={tornado:null,distance:Infinity};
function getNearestTornado(){
  let best=null,bd=Infinity;
  for(let i=0;i<tornadoes.length;i++){const d=vehicle.position.distanceTo(tornadoes[i].group.position);if(d<bd){bd=d;best=tornadoes[i];}}
  if(!best)return null; _nearest.tornado=best;_nearest.distance=bd;return _nearest;
}
function tornadoHitting(x,z){
  for(let i=0;i<tornadoes.length;i++){const c=tornadoes[i],dx=x-c.group.position.x,dz=z-c.group.position.z;if(dx*dx+dz*dz<=c.dangerRadius*c.dangerRadius)return c;}
  return null;
}
function isCurrentVehicleDeployed() {
  if (currentTierIndex === RAX_TIER_INDEX) return chaserDeploymentState === 'deployed';
  if (currentTierIndex === DOM1_TIER_INDEX) return dom1DeploymentState === 'deployed';
  if (currentTierIndex === VEHICLE_TIER_INDEX.DOM2) return dom2DeploymentState === 'deployed';
  if (currentTierIndex === VEHICLE_TIER_INDEX.AIV) return aivDeploymentState === 'deployed';
  if (currentTierIndex === VEHICLE_TIER_INDEX.TIV) return tivDeploymentState === 'deployed';
  if (currentTierIndex === VEHICLE_TIER_INDEX.DOW6) return chaserDeploymentState === 'deployed';
  if (currentTierIndex === DEV_TIER_INDEX) return devDeploymentState === 'deployed';
  if (currentTierIndex === DOM3_TIER_INDEX) return dom3DeploymentState === 'deployed';
  if (currentTierIndex === TA_TIER_INDEX) return taDeploymentState === 'deployed';
  if (currentTierIndex === TITUS_TIER_INDEX) return titusDeploymentState === 'deployed';
  return false;
}
function updateDeployBlocked() {
  const gy = getDrivingSurfaceY(vehicle.position.x, vehicle.position.z, vehicle.position.y);
  const ext = vehicle.externalVelocity;
  deployBlocked =
    Math.abs(vehicle.velocity) > 1 ||
    Math.hypot(ext.x, ext.z) > 1 ||
    Math.abs(ext.y) > 1 ||
    vehicle.position.y > gy + 0.3 ||
    (vehicleTornadoPhysics?.isDisturbed() ?? false);
}
function canStartDeploy() { updateDeployBlocked(); return !deployBlocked; }
function cancelDeployment() {
  if (dom1DeploymentState === 'deploying') dom1DeploymentState = 'retracting';
  if (tivDeploymentState === 'deploying') tivDeploymentState = 'retracting';
  if (aivDeploymentState === 'deploying') aivDeploymentState = 'retracting';
  if (chaserDeploymentState === 'deploying') chaserDeploymentState = 'retracting';
  if (devDeploymentState === 'deploying') devDeploymentState = 'retracting';
  if (dom3DeploymentState === 'deploying') dom3DeploymentState = 'retracting';
  if (dom2DeploymentState === 'deploying') dom2DeploymentState = 'retracting';
  if (taDeploymentState === 'deploying') taDeploymentState = 'retracting';
  if (titusDeploymentState === 'deploying') titusDeploymentState = 'retracting';
}
function getEffectiveRepel(tornado) {
  const tier = VEHICLE_TIERS[currentTierIndex];
  const deploymentForceScale = isCurrentVehicleDeployed() ? 0.5 : 1;
  if (currentTierIndex === DEV_TIER_INDEX) {
    const base = ({ EF1: 0, EF2: 0, EF3: 0, EF4: 0, EF5: 0, EF6: 0 })[tornado.class.name] || 0;
    return base * deploymentForceScale;
  }
  if (currentTierIndex === DOM3_TIER_INDEX)
    return (({ EF4: 25, EF5: 55, EF6: 95 })[tornado.class.name] || 0) * deploymentForceScale;
  if (currentTierIndex === VEHICLE_TIER_INDEX.TIV && tivDeploymentState !== 'deployed') {
    return TIV_UNDEPLOYED_REPEL[tornado.class.name] || 0;
  }
  const base = tornado.class.repelByTier?.[currentTierIndex] ?? tornado.class.repel;
  const resistanceAdjusted = Math.max(0, base - tier.resistance);
  if (currentTierIndex === VEHICLE_TIER_INDEX.AIV && ['EF3', 'EF4', 'EF5', 'EF6'].includes(tornado.class.name)) {
    return Math.max(resistanceAdjusted, { EF3: 0, EF4: 45, EF5: 80, EF6: 130 }[tornado.class.name]) * deploymentForceScale;
  }
  if (currentTierIndex === VEHICLE_TIER_INDEX.TIV && ['EF4', 'EF5', 'EF6'].includes(tornado.class.name)) {
    const tivRepel = { EF4: 30, EF5: 45, EF6: 100 }[tornado.class.name];
    return Math.max(resistanceAdjusted, tivRepel) * (tivDeploymentState === 'deployed' ? 1 : deploymentForceScale);
  }
  return resistanceAdjusted * deploymentForceScale;
}
const SKID_MARK_CAPACITY = 640;
const skidMarkGeometry = new THREE.BoxGeometry(0.16, 0.012, 1);
const skidMarkMaterial = new THREE.MeshBasicMaterial({
  color: 0x171613, transparent: true, opacity: 0.28, depthWrite: false,
  polygonOffset: true, polygonOffsetFactor: -2
});
const skidMarks = new THREE.InstancedMesh(skidMarkGeometry, skidMarkMaterial, SKID_MARK_CAPACITY);
skidMarks.frustumCulled = false;
skidMarks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
const skidMarkMatrix = new THREE.Matrix4();
const skidMarkPosition = new THREE.Vector3();
const skidMarkRotation = new THREE.Quaternion();
const skidMarkEuler = new THREE.Euler();
const skidMarkScale = new THREE.Vector3();
for (let i = 0; i < SKID_MARK_CAPACITY; i++) {
  skidMarkMatrix.makeScale(0, 0, 0);
  skidMarks.setMatrixAt(i, skidMarkMatrix);
}
scene.add(skidMarks);
let skidMarkCursor = 0, skidMarkTimer = 0;
const TIRE_TRAIL_CAPACITY = 1200;
const tireTrailMaterial = new THREE.MeshBasicMaterial({
  color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.24,
  depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2
});
const tireTrailMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.012, 1), tireTrailMaterial, TIRE_TRAIL_CAPACITY);
tireTrailMesh.frustumCulled = false;
tireTrailMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
const tireTrailScale = new THREE.Vector3(0, 0, 0);
const tireTrailPosition = new THREE.Vector3();
const tireTrailRotation = new THREE.Quaternion();
const tireTrailEuler = new THREE.Euler();
const tireTrailMatrix = new THREE.Matrix4();
const tireTrailColor = new THREE.Color();
let tireTrailCursor = 0;
for (let i = 0; i < TIRE_TRAIL_CAPACITY; i++) {
  tireTrailMatrix.makeScale(0, 0, 0);
  tireTrailMesh.setMatrixAt(i, tireTrailMatrix);
}
scene.add(tireTrailMesh);
function updateTireTrails(dt) {
  const speed = Math.abs(vehicle.velocity);
  const bodyGroundY = getDrivingSurfaceY(vehicle.position.x, vehicle.position.z, vehicle.position.y);
  const grounded = vehicle.position.y <= bodyGroundY + 1.0;
  if (!grounded || speed < 1.2) {
    for (const wheel of vehicleWheels) wheel.userData.tireTrailLast = null;
    return;
  }
  tireTrailMaterial.opacity = 0.12 + groundWetness * 0.28;
  for (const wheel of vehicleWheels) {
    let node = wheel, visible = true;
    while (node && node !== vehicleGroup) {
      if (!node.visible) { visible = false; break; }
      node = node.parent;
    }
    if (!visible || node !== vehicleGroup) continue;
    wheel.getWorldPosition(tireWaterWheelPosition);
    const wx = tireWaterWheelPosition.x, wz = tireWaterWheelPosition.z;
    const onBridge = northRiverBridgeSurfaceAt(wx, wz) !== null ||
      (Math.abs(wz - RIVER_BRIDGE.z) < RIVER_BRIDGE.width / 2 + 2 && wx >= RIVER_BRIDGE.startX && wx <= RIVER_BRIDGE.endX);
    const onRoad = isPointOnRoad(wx, wz, 0.2) || isPointOnRuralRoad(wx, wz, 0.2) || isOnBypassDeck() || onBridge;
    if (onRoad) {
      wheel.userData.tireTrailLast = null;
      continue;
    }
    if (isRiverOrLakeAt(wx, wz) && !onBridge) {
      wheel.userData.tireTrailLast = null;
      continue;
    }
    const current = wheel.userData.tireTrailCurrent || (wheel.userData.tireTrailCurrent = new THREE.Vector3());
    current.copy(tireWaterWheelPosition);
    const previous = wheel.userData.tireTrailLast;
    if (!previous) {
      wheel.userData.tireTrailLast = current.clone();
      wheel.userData.tireTrailElapsed = 0;
      continue;
    }
    const distance = previous.distanceTo(current);
    if (distance > 4) {
      previous.copy(current);
      wheel.userData.tireTrailElapsed = 0;
      continue;
    }
    wheel.userData.tireTrailElapsed = (wheel.userData.tireTrailElapsed || 0) + dt;
    if (wheel.userData.tireTrailElapsed < 0.09 && distance < 0.38) continue;
    const elapsed = wheel.userData.tireTrailElapsed;
    wheel.userData.tireTrailElapsed = 0;
    const surfaceY = getDrivingSurfaceY(current.x, current.z, vehicle.position.y);
    tireTrailPosition.set((previous.x + current.x) / 2, surfaceY + 0.026, (previous.z + current.z) / 2);
    tireTrailEuler.set(0, vehicle.heading, 0);
    tireTrailRotation.setFromEuler(tireTrailEuler);
    const length = THREE.MathUtils.clamp(distance + Math.max(0.18, speed * elapsed * 0.65), 0.28, 2.2);
    const width = THREE.MathUtils.clamp((wheel.userData.spinRadius || 0.42) * 0.62, 0.22, 0.48);
    tireTrailScale.set(width, 1, length);
    tireTrailMatrix.compose(tireTrailPosition, tireTrailRotation, tireTrailScale);
    tireTrailMesh.setMatrixAt(tireTrailCursor, tireTrailMatrix);
    const wet = THREE.MathUtils.clamp(groundWetness, 0, 1);
    tireTrailMesh.setColorAt(tireTrailCursor, tireTrailColor.setRGB(0.23 - wet * 0.08, 0.21 - wet * 0.07, 0.18 - wet * 0.05));
    tireTrailCursor = (tireTrailCursor + 1) % TIRE_TRAIL_CAPACITY;
    previous.copy(current);
  }
  tireTrailMesh.instanceMatrix.needsUpdate = true;
  if (tireTrailMesh.instanceColor) tireTrailMesh.instanceColor.needsUpdate = true;
}
const _gw = new THREE.Vector3();
function stampGrassTracks() {
  const speed = Math.abs(vehicle.velocity) + Math.hypot(vehicle.externalVelocity.x, vehicle.externalVelocity.z);
  const gy = getDrivingSurfaceY(vehicle.position.x, vehicle.position.z, vehicle.position.y);
  if (vehicle.position.y > gy + 1.0 || speed < 0.4 || isOnBypassDeck()) {
    for (const w of vehicleWheels) w.userData.grassLast = null;
    return;
  }
  for (const wheel of vehicleWheels) {
    let node = wheel, visible = true;
    while (node && node !== vehicleGroup) { if (!node.visible) { visible = false; break; } node = node.parent; }
    if (!visible || node !== vehicleGroup) { wheel.userData.grassLast = null; continue; }
    wheel.getWorldPosition(_gw);
    const wx = _gw.x, wz = _gw.z;
    if (isPointOnRoad(wx, wz, 0.2) || isPointOnRuralRoad(wx, wz, 0.2) || isRiverOrLakeAt(wx, wz)) { wheel.userData.grassLast = null; continue; }
    const last = wheel.userData.grassLast;
    if (!last) { wheel.userData.grassLast = new THREE.Vector3(wx, 0, wz); continue; }
    if (Math.hypot(wx - last.x, wz - last.z) > 6) { last.set(wx, 0, wz); continue; }
    vegetation.addTrample(last.x, last.z, wx, wz, Math.max(0.3, (wheel.userData.spinRadius || 0.4) * 0.75), 0.9);
    last.set(wx, 0, wz);
  }
}
function updateSkidMarks(dt, steering, onRoad, groundY) {
  const speed = Math.abs(vehicle.velocity), slip = Math.abs(vehicleSlide);
  const braking = brakePedalHeld || keys['KeyS'] || keys['ArrowDown'] || keys['ShiftLeft'] || keys['ShiftRight'] || virtualInput.forward < -0.1;
  const paved = onRoad || isOnBypassDeck();
  const grounded = vehicle.position.y <= groundY + 0.8;
  const brakingTrail = paved && braking && speed > 3 && grounded;
  const slidingTrail = paved && slip > 2 && speed > 6 && grounded;
  if (!brakingTrail && !slidingTrail) { skidMarkTimer = 0; return; }
  skidMarkTimer += dt;
  if (skidMarkTimer < 0.06) return;
  const sampleTime = skidMarkTimer;
  skidMarkTimer = 0;
  const h = vehicle.heading, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
  const vx = fx * vehicle.velocity + rx * vehicleSlide, vz = fz * vehicle.velocity + rz * vehicleSlide;
  const travel = Math.hypot(vx, vz), travelAngle = Math.atan2(vx, vz);
  const rear = (SMOKE_SETTINGS[currentTierIndex]?.rearOffset ?? 2.55) * 0.84;
  const track = Math.min(1.5, rear * 0.36);
  const axles = slip > 5 ? [-rear, rear * 0.85] : [-rear];
  const segmentLength = THREE.MathUtils.clamp(travel * sampleTime + 0.28, 0.45, 2.2);
  for (const along of axles) for (const side of [-1, 1]) {
    const px = vehicle.position.x + fx * along + rx * side * track;
    const pz = vehicle.position.z + fz * along + rz * side * track;
    skidMarkPosition.set(px, Math.max(groundY, getDrivingSurfaceY(px, pz, groundY)) + 0.025, pz);
    skidMarkEuler.set(0, travelAngle, 0);
    skidMarkRotation.setFromEuler(skidMarkEuler);
    skidMarkScale.set(1, 1, segmentLength);
    skidMarkMatrix.compose(skidMarkPosition, skidMarkRotation, skidMarkScale);
    skidMarks.setMatrixAt(skidMarkCursor++ % SKID_MARK_CAPACITY, skidMarkMatrix);
  }
  skidMarks.instanceMatrix.needsUpdate = true;
}

// Soft world border: past the inner band the vehicle is nudged back and slowed, the HUD warns, and a hard
// clamp near the edge (behind the forest wall) means nothing can ever leave the world.
const BORDER_BAND = 260, BORDER_HARD = 70;
let borderWarnEl = null;
function applyWorldBorder(dt) {
  const p = vehicle.position;
  const l = PLAY_BOUNDS.minX + BORDER_BAND - p.x, r = p.x - (PLAY_BOUNDS.maxX - BORDER_BAND);
  const t = PLAY_BOUNDS.minZ + BORDER_BAND - p.z, b = p.z - (PLAY_BOUNDS.maxZ - BORDER_BAND);
  const k = Math.min(1, Math.max(0, l, r, t, b) / BORDER_BAND);
  if (k > 0) {
    p.x += (Math.max(0, l) - Math.max(0, r)) / BORDER_BAND * k * 22 * dt;
    p.z += (Math.max(0, t) - Math.max(0, b)) / BORDER_BAND * k * 22 * dt;
    vehicle.velocity *= Math.max(0, 1 - 1.4 * k * dt);
  }
  p.x = THREE.MathUtils.clamp(p.x, PLAY_BOUNDS.minX + BORDER_HARD, PLAY_BOUNDS.maxX - BORDER_HARD);
  p.z = THREE.MathUtils.clamp(p.z, PLAY_BOUNDS.minZ + BORDER_HARD, PLAY_BOUNDS.maxZ - BORDER_HARD);
  if (!borderWarnEl) {
    if (k <= 0) return;
    borderWarnEl = document.createElement('div');
    borderWarnEl.textContent = 'Leaving the operational area \u2014 turn back';
    Object.assign(borderWarnEl.style, { position: 'fixed', top: '14%', left: '50%', transform: 'translateX(-50%)', padding: '8px 18px', background: 'rgba(130,24,24,0.78)', color: '#fff', font: '600 15px system-ui, sans-serif', letterSpacing: '0.04em', borderRadius: '6px', pointerEvents: 'none', zIndex: '30', opacity: '0', transition: 'opacity 0.25s' });
    document.body.appendChild(borderWarnEl);
  }
  borderWarnEl.style.opacity = k > 0.04 ? String(Math.min(1, k * 2.2)) : '0';
}

function updateVehicle(dt) {
  if (repairSystem.isDestroyed()) { tireSlipIntensity = 0; vehicleSlide = 0; return; }

  vehicle.collisionBounds = vehicleCollisionBounds[currentTierIndex] || null;
  const previousPosition = _prevPos.copy(vehicle.position);
  const previousHeading = vehicle.heading;
  const previousVelocity = vehicle.velocity;
  const tier = VEHICLE_TIERS[currentTierIndex];
  const groundY = getDrivingSurfaceY(vehicle.position.x, vehicle.position.z, vehicle.position.y)
    + (currentTierIndex === VEHICLE_TIER_INDEX.DOW6 || currentTierIndex === RAX_TIER_INDEX ? getDOW6StabilizerLift(chaserDeploymentProgress) : 0);
  const onRoad = isPointOnRoad(vehicle.position.x, vehicle.position.z, 1.2)
    || isPointOnRuralRoad(vehicle.position.x, vehicle.position.z, 1.2);
  const onElevatedSurface = groundY > ROAD_SURFACE_Y + 0.5;
  const offRoadSpeedLimit = tier.speed * 0.75;
  const locked = (
    currentTierIndex === DOM1_TIER_INDEX && dom1DeploymentState !== 'retracted' ||
    currentTierIndex === RAX_TIER_INDEX && chaserDeploymentState !== 'retracted' ||
    currentTierIndex === VEHICLE_TIER_INDEX.DOM2 && dom2DeploymentState !== 'retracted' ||
    currentTierIndex === VEHICLE_TIER_INDEX.TIV && tivDeploymentState !== 'retracted' ||
    currentTierIndex === DEV_TIER_INDEX && devDeploymentState !== 'retracted' ||
    currentTierIndex === VEHICLE_TIER_INDEX.AIV && aivDeploymentState !== 'retracted' ||
    currentTierIndex === VEHICLE_TIER_INDEX.DOW6 && chaserDeploymentState !== 'retracted'||
    currentTierIndex === TA_TIER_INDEX && taDeploymentState !== 'retracted' ||
    currentTierIndex === TITUS_TIER_INDEX && titusDeploymentState !== 'retracted' ||
    currentTierIndex === DOM3_TIER_INDEX && dom3DeploymentState !== 'retracted'
  );
  // canDrive: false when vehicle is not retracted (deploying, deployed, or retracting), same as TIV2
const isDeployedOrTransitioning = currentTierIndex === DOM1_TIER_INDEX ? dom1DeploymentState !== 'retracted'
    : currentTierIndex === RAX_TIER_INDEX ? chaserDeploymentState !== 'retracted'
    : currentTierIndex === DOM3_TIER_INDEX ? dom3DeploymentState !== 'retracted'
    : currentTierIndex === VEHICLE_TIER_INDEX.DOM2 ? dom2DeploymentState !== 'retracted'
    : currentTierIndex === VEHICLE_TIER_INDEX.TIV ? tivDeploymentState !== 'retracted'
    : currentTierIndex === VEHICLE_TIER_INDEX.AIV ? aivDeploymentState !== 'retracted'
    : currentTierIndex === VEHICLE_TIER_INDEX.DOW6 ? chaserDeploymentState !== 'retracted'
    : currentTierIndex === DEV_TIER_INDEX ? devDeploymentState !== 'retracted'
    : currentTierIndex === TA_TIER_INDEX ? taDeploymentState !== 'retracted'
    : currentTierIndex === TITUS_TIER_INDEX ? titusDeploymentState !== 'retracted'
    : false;
const canDrive = vehicleTornadoPhysics?.canDrive() && !isDeployedOrTransitioning;
  const controlsLocked = locked || !canDrive;
  const traction = vehicleTornadoPhysics?.getTraction() ?? 1;
  const wetK = THREE.MathUtils.smoothstep(groundWetness, 0.05, 0.6);
  const gripScale = THREE.MathUtils.lerp(1, 0.6, wetK) * (onRoad || onElevatedSurface ? 1 : 0.85);
  const deployed = isCurrentVehicleDeployed();
  const forwardInput = virtualInput.forward;
  const accelerating = keys['KeyW'] || keys['ArrowUp'] || forwardInput > 0.1;
    const brakePedal = brakePedalHeld || keys['ShiftLeft'] || keys['ShiftRight'];
  const braking = keys['KeyS'] || keys['ArrowDown'] || forwardInput < -0.1 || brakePedal;
  const keyboardTurn = (keys['KeyA'] || keys['ArrowLeft']) ? 1 : (keys['KeyD'] || keys['ArrowRight']) ? -1 : 0;
  const turn = keyboardTurn || -virtualInput.turn;
  const nearestTornado = getNearestTornado();
  let accelerationScale = 1;
  if (nearestTornado) {
    const tornado = nearestTornado.tornado;
    const effectiveRepel = getEffectiveRepel(tornado);
    if (effectiveRepel > 0) {
      const falloff = vortexFalloff(nearestTornado.distance, tornado.coreRadius, tornado.outerRadius);
      accelerationScale = THREE.MathUtils.clamp(1 - falloff * (effectiveRepel / 100) * 0.9, 0.12, 1);
    }
  }

    if (!controlsLocked) {
    if (!engineStarted) vehicle.velocity = 0;
    else if (brakePedal) {
      // Brake only: bleed speed toward 0, never cross into reverse.
      const brakeRate = (tier.brake ?? tier.acceleration * 1.4) * gripScale;
      vehicle.velocity = Math.sign(vehicle.velocity) * Math.max(0, Math.abs(vehicle.velocity) - brakeRate * dt);
    }
    else if (accelerating) vehicle.velocity += tier.acceleration * accelerationScale * traction * gripScale * dt;
    else if (braking) {
      const brakeRate = (vehicle.velocity > 0.5 ? (tier.brake ?? tier.acceleration * 1.4) : tier.acceleration) * gripScale;
      vehicle.velocity -= brakeRate * dt;
    } else {
      const coastRate = (tier.coast ?? tier.deceleration / tier.weight) + Math.abs(vehicle.velocity) * 0.025;
      vehicle.velocity = Math.sign(vehicle.velocity) * Math.max(0, Math.abs(vehicle.velocity) - coastRate * dt);
    }
    if (engineStarted) {
      const r = vehicle.velocity / tier.speed;
      vehicle.velocity -= Math.sign(r) * r * r * tier.acceleration * 0.9 * dt;
    }
    vehicle.velocity = THREE.MathUtils.clamp(vehicle.velocity, -tier.speed * 0.5, tier.speed);
  } else {
    vehicle.velocity = 0;
  }

  if (!onRoad && !onElevatedSurface && vehicle.velocity > offRoadSpeedLimit) {
    const overspeed = vehicle.velocity - offRoadSpeedLimit;
    const driveAcceleration = accelerating && engineStarted && !controlsLocked
      ? tier.acceleration * accelerationScale * traction * gripScale : 0;
    // Off-road drag eases speed toward 75% and balances throttle at the target.
    vehicle.velocity = Math.max(
      offRoadSpeedLimit,
      vehicle.velocity - (overspeed * 2 + driveAcceleration) * dt
    );
  }

  if (!canDrive) vehicle.velocity = 0;
  const steering = updateWheelRotation(dt, controlsLocked ? 0 : turn, tier);
  const moving = Math.abs(vehicle.velocity) > 0.5;
  if (moving && !vehicleWasMoving && engineStarted) {
    setTimeout(() => {
      if (engineStarted && Math.abs(vehicle.velocity) > 0.5 && drivingSound.paused) {
        drivingSound.currentTime = 0;
        drivingSound.play().catch(() => {});
      }
    }, 200);
  }
  if (moving && !braking) setDrivingBaseVolume(0.4);
  if (braking && moving) setDrivingBaseVolume(0.15);
  drivingSound.playbackRate = THREE.MathUtils.clamp(0.75 + 0.9 * Math.abs(vehicle.velocity) / tier.speed, 0.5, 2.5);
  if (!moving && vehicleWasMoving) {
    drivingSound.pause();
    drivingSound.currentTime = 0;
    setDrivingBaseVolume(0.4);
  }
  vehicleWasMoving = moving;
  updateEngineToggleButton();

  const steerScale = THREE.MathUtils.clamp(1 - Math.abs(vehicle.velocity) / tier.speed * 0.6, 0.35, 1);
  // ---- tyre slip: past the grip limit the excess cornering force becomes a slide ----
  const wetSlip = THREE.MathUtils.smoothstep(groundWetness, 0.05, 0.6);
  const slipSurface = (onRoad || onElevatedSurface ? 1 : 0.78) * THREE.MathUtils.lerp(1, 0.55, wetSlip) * Math.max(0.25, traction);
  const yawDemand = (!controlsLocked && Math.abs(vehicle.velocity) > 0.05)
    ? steering * tier.turn * steerScale * Math.sign(vehicle.velocity) : 0;
  const latDemand = vehicle.velocity * yawDemand;
  const slipGrip = SLIDE_GRIP_G * 9.81 * slipSurface * ((brakePedal && Math.abs(vehicle.velocity) > 20) ? 0.65 : 1);
  const slipExcess = Math.max(0, Math.abs(latDemand) - slipGrip);
  const understeer = slipExcess > 0 ? THREE.MathUtils.lerp(1, slipGrip / Math.abs(latDemand), 0.5) : 1;

  if (!canDrive || locked || vehicle.position.y > groundY + 0.4 || Math.abs(vehicle.velocity) < 3) {
    vehicleSlide = moveToward(vehicleSlide, 0, 30 * dt);
  } else {
    if (slipExcess > 0) vehicleSlide -= Math.sign(latDemand) * slipExcess * dt;
    vehicleSlide = moveToward(vehicleSlide, 0, (3 + 0.12 * slipGrip) * dt);
    vehicleSlide *= Math.exp(-0.5 * dt);
    const maxSlide = Math.min(16, Math.abs(vehicle.velocity) * 0.3);
    vehicleSlide = THREE.MathUtils.clamp(vehicleSlide, -maxSlide, maxSlide);
    const scrub = Math.min(Math.abs(vehicle.velocity), Math.abs(vehicleSlide) * 0.6 * dt);
    vehicle.velocity -= Math.sign(vehicle.velocity) * scrub;
  }
  if (!controlsLocked && Math.abs(vehicle.velocity) > 0.05) {
    vehicle.heading += steering * tier.turn * steerScale * THREE.MathUtils.lerp(1, 0.82, wetK) * dt * Math.sign(vehicle.velocity) * understeer;
  }

  const deployProgress = currentTierIndex === DOM1_TIER_INDEX ? dom1DeploymentProgress
    : currentTierIndex === RAX_TIER_INDEX ? chaserDeploymentProgress
    : currentTierIndex === DEV_TIER_INDEX ? devDeploymentProgress
    : currentTierIndex === VEHICLE_TIER_INDEX.DOM2 ? dom2DeploymentProgress
    : currentTierIndex === VEHICLE_TIER_INDEX.DOW6 ? chaserDeploymentProgress
    : currentTierIndex === VEHICLE_TIER_INDEX.TIV ? tivDeploymentProgress
    : currentTierIndex === VEHICLE_TIER_INDEX.AIV ? aivDeploymentProgress 
    : currentTierIndex === TA_TIER_INDEX ? taDeploymentProgress
    : currentTierIndex === TITUS_TIER_INDEX ? titusDeploymentProgress
    : currentTierIndex === DOM3_TIER_INDEX ? dom3DeploymentProgress : 0;
  if (!vehicleTornadoPhysics) {
    vehicleTornadoPhysics = createTornadoVehiclePhysics({
      vehicle,
      getTornadoes: () => tornadoes,
      getTornadoRepel: tornado => getEffectiveRepel(tornado),
      applyDamage: (amount, details) => repairSystem.applyDamage(amount, details),
      shake: amount => { impactShake = Math.max(impactShake, amount); }
    });
  }
  if (vehicleTornadoPhysicsTier !== currentTierIndex) {
    vehicleTornadoPhysics.reset();
    vehicleTornadoPhysicsTier = currentTierIndex;
  }
  const physics = vehicleTornadoPhysics.step({
    dt, tier: currentTierIndex, groundY,
    mu: (onRoad ? 0.9 : 0.72) * (1 - 0.35 * THREE.MathUtils.smoothstep(groundWetness, 0.05, 0.6)),
    locked, parked: false, deployProgress, maxHealth: vehicle.maxHealth, deployed
  });

  // tornadoPhysics owns gravity, wind, traction, lift, tipping, and external velocity.
  vehicle.externalVelocity.y -= 9.81 * dt;
  if (!onRoad && !onElevatedSurface && vehicle.position.y <= groundY + 0.5) {
    const fx = Math.sin(vehicle.heading) * 3, fz = Math.cos(vehicle.heading) * 3;
    const yA = getDrivingSurfaceY(vehicle.position.x + fx, vehicle.position.z + fz, vehicle.position.y);
    const yB = getDrivingSurfaceY(vehicle.position.x - fx, vehicle.position.z - fz, vehicle.position.y);
    const slope = THREE.MathUtils.clamp(Math.atan2(yA - yB, 6), -0.22, 0.22);
    vehicle.velocity = THREE.MathUtils.clamp(vehicle.velocity - Math.sin(slope) * 9.81 * dt, -tier.speed * 0.5, tier.speed);
  }

  const accelNow = THREE.MathUtils.clamp(
    (vehicle.velocity - previousVelocity) / Math.max(dt, 1e-4) / (tier.acceleration * 1.4), -1, 1
  );
  const speedAbs = Math.abs(vehicle.velocity) / tier.speed;
  [bodyPitch, bodyPitchV] = spring(bodyPitch, bodyPitchV, accelNow * 0.03, 50, 9, dt);
  [bodyRoll, bodyRollV] = spring(bodyRoll, bodyRollV,
    (-steering * speedAbs * 0.05 + THREE.MathUtils.clamp(vehicleSlide, -14, 14) * 0.003) / Math.sqrt(tier.weight), 60, 9, dt);

  vehicle.position.x += Math.sin(vehicle.heading) * vehicle.velocity * dt;
  vehicle.position.z += Math.cos(vehicle.heading) * vehicle.velocity * dt;
  vehicle.position.x += Math.cos(vehicle.heading) * vehicleSlide * dt;
  vehicle.position.z -= Math.sin(vehicle.heading) * vehicleSlide * dt;
  vehicle.position.addScaledVector(vehicle.externalVelocity, dt);
  if (vehicle.position.y <= groundY) {
    const landingSpeed = Math.max(0, -vehicle.externalVelocity.y);
    const landedHard = previousPosition.y > groundY + 1 && landingSpeed > 12;
    vehicle.position.y = groundY;
    if (vehicle.externalVelocity.y < 0) vehicle.externalVelocity.y = 0;
    if (landedHard) {
      const damage = Math.min(vehicle.maxHealth * 0.5, vehicleTornadoPhysics.impactDamage(currentTierIndex, landingSpeed, deployed));
      repairSystem.applyDamage(damage, { source: 'impact' });
      vehicleTornadoPhysics.onLanding();
    }
  }

  if (!isOnBypassDeck()) {
    furniture.resolveCollision(vehicle, 0.12, bumpVehicle);
    resolveBuildingCollision();
    resolveColliders(SERVICE_COLLIDERS, vehicle, 0.12, bumpVehicle);
    staticWorld.resolve(vehicle, 0.12, bumpVehicle);
    resolveTreeCollision();
    resolveStreetLampCollision();
    resolveWaterTankCollision();
  }
  applyWorldBorder(dt);
  resolveBypassCollision();
  resolveRiverBarrierCollision();
  const correctedSurfaceY = getDrivingSurfaceY(vehicle.position.x, vehicle.position.z, vehicle.position.y)
    + (currentTierIndex === VEHICLE_TIER_INDEX.DOW6 || currentTierIndex === RAX_TIER_INDEX ? getDOW6StabilizerLift(chaserDeploymentProgress) : 0);
  if (vehicle.position.y < correctedSurfaceY) {
    vehicle.position.y = correctedSurfaceY;
    if (vehicle.externalVelocity.y < 0) vehicle.externalVelocity.y = 0;
  }

  for (const tornado of tornadoes) {
    const distance = Math.hypot(vehicle.position.x - tornado.group.position.x, vehicle.position.z - tornado.group.position.z);
    const dangerRadius = tornado.dangerRadius * damageRadiusByTier[currentTierIndex];
    const nearbyRadius = tornado.dangerRadius * nearbyRadiusByTier[currentTierIndex];
    const inDangerZone = distance <= dangerRadius;
    const inNearbyZone = distance > dangerRadius && distance <= nearbyRadius;
    if (inDangerZone && !tornado.intercepted) tornado.intercepted = true;
    if (inDangerZone || inNearbyZone) {
      tornado.damageTimer += dt;
      while (tornado.damageTimer >= TORNADO_DAMAGE_INTERVAL) {
        tornado.damageTimer -= TORNADO_DAMAGE_INTERVAL;
        const damage = getTornadoVehicleDamage(tornado, inDangerZone)
          * (TORNADO_APPEARANCE_GAMEPLAY_MULTIPLIER[tornado.appearanceType] || 1);
        repairSystem.applyDamage(damage, { source: inDangerZone ? 'core' : 'tornado' });
      }
    } else {
      tornado.damageTimer = 0;
    }
  }

  const slipGrounded = vehicle.position.y <= correctedSurfaceY + 0.5;
  const hardBrake = (brakePedal && vehicle.velocity > 25) ? 0.45 * THREE.MathUtils.clamp((vehicle.velocity - 25) / 30, 0, 1) : 0;
  tireSlipOnRoad = onRoad || isOnBypassDeck();
  tireSlipIntensity = slipGrounded ? Math.max(THREE.MathUtils.clamp((Math.abs(vehicleSlide) - 1.5) / 9, 0, 1), hardBrake) : 0;
  impactShake = Math.max(impactShake, tireSlipIntensity * 0.08);
  updateSkidMarks(dt, steering, onRoad, correctedSurfaceY);

  const deploymentTransitioning =
    currentTierIndex === DOM1_TIER_INDEX && dom1DeploymentState !== 'retracted' && dom1DeploymentState !== 'deployed' ||
    currentTierIndex === RAX_TIER_INDEX && chaserDeploymentState !== 'retracted' && chaserDeploymentState !== 'deployed' ||
    currentTierIndex === VEHICLE_TIER_INDEX.DOM2 && dom2DeploymentState !== 'retracted' && dom2DeploymentState !== 'deployed' ||
    currentTierIndex === VEHICLE_TIER_INDEX.TIV && tivDeploymentState !== 'retracted' && tivDeploymentState !== 'deployed' ||
    currentTierIndex === DEV_TIER_INDEX && devDeploymentState !== 'retracted' && devDeploymentState !== 'deployed' ||
    currentTierIndex === VEHICLE_TIER_INDEX.AIV && aivDeploymentState !== 'retracted' && aivDeploymentState !== 'deployed' ||
    currentTierIndex === VEHICLE_TIER_INDEX.DOW6 && chaserDeploymentState !== 'retracted' && chaserDeploymentState !== 'deployed' ||
    currentTierIndex === TA_TIER_INDEX && taDeploymentState !== 'retracted' && taDeploymentState !== 'deployed' ||
    currentTierIndex === DOM3_TIER_INDEX && dom3DeploymentState !== 'retracted' && dom3DeploymentState !== 'deployed';
    const disturbed = physics.free || !vehicleTornadoPhysics.canDrive();   // airborne or tipped only
    if (deploymentTransitioning && disturbed) {
      cancelDeployment();
    } else if (deploymentTransitioning) {
      vehicle.velocity = 0;               // brakes held; wind still acts through externalVelocity
      vehicle.heading = previousHeading;
    } else if (locked && !physics.free) {
      vehicle.heading = previousHeading;
    }

  const sh = physics.shake;
  vehicleStyleGroups[currentTierIndex].position.set(physics.offset.x + sh.x, physics.offset.y + sh.y, physics.offset.z + sh.z);
  vehicleGroup.rotation.set(physics.pitch + bodyPitch + sh.pitch, Math.PI + vehicle.heading, physics.roll + bodyRoll + sh.roll);
  updateDeployBlocked();
  if (vehicle.health <= 0 && !repairSystem.isDestroyed()) repairSystem.destroyVehicle();
}
function respawnVehicle() {
  vehicleSlide = 0;
  coins = Math.max(0, coins - 500);
  updateCoinsUI();
  vehicle.position.copy(vehicleSpawnPoint);
  vehicle.velocity = 0;
  vehicle.externalVelocity.set(0, 0, 0);
  vehicle.heading = 0;
  vehicleTornadoPhysics?.reset();
  vehicle.health = vehicle.maxHealth;
}
const _debrisMatrix = new THREE.Matrix4();
const _debrisQuat = new THREE.Quaternion();
const _debrisEuler = new THREE.Euler();
const _debrisPos = new THREE.Vector3();
const _debrisScale = new THREE.Vector3(1, 1, 1);
function updateTornadoDebrisSystem(tornado, dt) {
  const sys = tornado.debrisSystem;
  if (!sys) return;
  if (sys.shown !== debrisEnabled) { sys.shown = debrisEnabled; for (const m of sys.meshes) m.visible = debrisEnabled; }
  if (!debrisEnabled) return;
  const strength = tornado.lifecycleStrength;
  for (const d of sys.data) {
    d.height += (strength * 4 + d.riseScale * 3) * dt;
    if (d.height > d.maxHeight) d.height = 0.2;
    d.angle += dt * (2.2 / Math.max(0.3, d.massScale)) * tornado.spinDirection;
    const radius = d.radius * (0.7 + 0.3 * strength);
    _debrisPos.set(Math.cos(d.angle) * radius, d.height, Math.sin(d.angle) * radius);
    _debrisEuler.set(tornado.age * d.spinRateX, tornado.age * d.spinRateY, tornado.age * d.spinRateZ);
    _debrisQuat.setFromEuler(_debrisEuler);
    _debrisMatrix.compose(_debrisPos, _debrisQuat, _debrisScale);
    d.mesh.setMatrixAt(d.index, _debrisMatrix);
  }
  for (const m of sys.meshes) m.instanceMatrix.needsUpdate = true;
}

const _funSun = new THREE.Vector3();
function updateTornadoVisuals(tornado, dt) {
  if (tornado.hpShroud) {
    const u = tornado.hpShroud.material.uniforms;
    u.uTime.value = tornado.age;
    u.uOpacity.value = 0.8 * tornado.touchdownProgress * Math.pow(1 - tornado.liftProgress, 0.7);
    tornado.hpShroud.rotation.y += dt * 0.5 * tornado.spinDirection;
  }
  // Reveal the funnel downward from the cloud during touchdown. Previously
  // only lifting clipped the lower section, so every tornado appeared
  // ground-connected as soon as its mesh was created.
  const bottomFrac = Math.max(
    THREE.MathUtils.clamp(tornado.liftProgress, 0, 1),
    1 - THREE.MathUtils.clamp(tornado.touchdownProgress, 0, 1)
  );
  const outerU = tornado.funnel.material.uniforms;
  outerU.uTime.value = tornado.age;
  outerU.uBottomFrac.value = bottomFrac;
  outerU.uSpinDir.value = tornado.spinDirection;
  outerU.uDensity.value = tornado.lifecycleStrength;
  const cloudStrength = THREE.MathUtils.clamp(tornado.touchdownProgress, 0, 1) *
    Math.pow(THREE.MathUtils.clamp(1 - tornado.liftProgress, 0, 1), 0.7);
  outerU.uOpacity.value = tornado.baseFunnelOpacity * cloudStrength * (0.4 + tornado.lifecycleStrength * 0.6);
  _funSun.copy(sun.position).sub(sun.target.position).normalize();
  driveFunnel(tornado, dt, THREE.MathUtils.lerp(1, 0.12, nightFactor) + lightningFlash * 0.8, _funSun, sun.color);
  const dustStrength = THREE.MathUtils.smoothstep(tornado.touchdownProgress, 0.45, 1) * Math.pow(THREE.MathUtils.clamp(1 - tornado.liftProgress, 0, 1), 0.7);
  const rotationSpeed = 0.6 + tornado.lifecycleStrength * 1.9 + tornado.class.size * 0.15;
  tornado.funnel.rotation.y += dt * rotationSpeed * tornado.spinDirection;
  if (tornado.tornadoDust) tornado.tornadoDust.rotation.y += dt * rotationSpeed * 0.8 * tornado.spinDirection;
  const spawnScale = (tornado.state === 'forming' || tornado.state === 'touchdown') ? cloudStrength : 1;
  const bfs = tornado.baseFunnelScale ?? (tornado.baseFunnelScale = tornado.funnel.scale.clone());
  tornado.funnel.scale.set(bfs.x * spawnScale, bfs.y * spawnScale, bfs.z * spawnScale);
  if (tornado.hpShroud) {
    tornado.hpShroud.position.y = tornado.funnel.position.y;
    tornado.hpShroud.scale.y = tornado.funnel.scale.y;
  }
  if (tornado.cloudShells) {
    const spinScale = 0.3 + tornado.class.size * 0.15;
    const shellCount = tornado.cloudShells.length - 1;
    for (const shell of tornado.cloudShells) {
      shell.rotation.y += dt * shell.userData.rotationSpeed * spinScale * tornado.spinDirection;
      const order = shell.userData.revealIndex / Math.max(1, shellCount);
      const reveal = THREE.MathUtils.smoothstep(
        THREE.MathUtils.clamp((cloudStrength - order * 0.72) / 0.28, 0, 1),
        0,
        1
      );
      const scale = THREE.MathUtils.lerp(0.08, 1, reveal);
      shell.scale.copy(shell.userData.baseScale).multiplyScalar(scale);
      shell.userData.material.opacity = shell.userData.material.userData.baseOpacity * reveal;
    }
  }  
  if (tornado.wallCloud) {
    tornado.wallCloud.rotation.z += dt * 0.15 * tornado.spinDirection;
    tornado.wallCloud.material.uniforms.uOpacity.value = 0.7 * cloudStrength;
    tornado.wallCloud.scale.setScalar(THREE.MathUtils.lerp(0.2, 1, cloudStrength));
  }
  const wobbleX = Math.sin(tornado.age * 0.9) * 1.6 + Math.sin(tornado.age * 2.3 + tornado.orbitAngle) * 0.6;
  const wobbleZ = Math.cos(tornado.age * 0.75) * 1.6 + Math.cos(tornado.age * 2.1 + tornado.orbitAngle) * 0.6;
  tornado.funnel.position.x = wobbleX;
  tornado.funnel.position.z = wobbleZ;
  if (tornado.tornadoDust) {
    const dustUniforms = tornado.tornadoDust.material.uniforms;
    dustUniforms.uTime.value = tornado.age;
    dustUniforms.uSpinDir.value = tornado.spinDirection;
    dustUniforms.uOpacity.value = dustStrength * 0.85;
    const dustRadiusScale = THREE.MathUtils.lerp(0.35, 1, dustStrength) * (tornado.dustFootprint ?? 1);
    tornado.tornadoDust.scale.set(dustRadiusScale, 1, dustRadiusScale);
  }
  if (tornado.inflow) {
    tornado.inflow.update(
      tornado.age, tornado.spinDirection,
      dustStrength * (0.35 + 0.65 * tornado.lifecycleStrength),
      THREE.MathUtils.lerp(1, 0.12, nightFactor) + lightningFlash * 0.8,
      Math.hypot(camera.position.x - tornado.group.position.x, camera.position.z - tornado.group.position.z),
      34 * tornado.group.scale.x
    );
  }
  if (tornado.haze) {
    const isHP = tornado.appearanceType === 'hp';
    const distanceToPlayer = isHP
      ? Math.hypot(vehicle.position.x - tornado.group.position.x, vehicle.position.z - tornado.group.position.z)
      : Infinity;
    const hpCell = isHP ? localStorm.getCells().find(cell =>
      cell.tornadoRef === tornado || (cell.tornadoId != null && tornado.serverId != null && String(cell.tornadoId) === String(tornado.serverId))
    ) : null;
    const fogRadius = Math.min(HP_TORNADO_FOG_RADIUS, (hpCell?.radius ?? HP_TORNADO_FOG_RADIUS) * 0.9);
    const hpFogStrength = isHP
      ? 1 - THREE.MathUtils.smoothstep(distanceToPlayer, fogRadius * 0.2, fogRadius)
      : 0;
    const hazeOpacity = isHP ? 0.08 + hpFogStrength * 0.2 : 0.08;
    let hazeScale = THREE.MathUtils.lerp(0.5, 1, dustStrength) * (tornado.hazeFootprint ?? 1);
    if (isHP) {
      const geometryRadius = tornado.haze.geometry.parameters.radius;
      const worldRadius = geometryRadius * Math.abs(tornado.group.scale.x) * hazeScale;
      const expandedRadius = Math.min(fogRadius * 0.82, worldRadius * 7);
      const localScale = expandedRadius / Math.max(geometryRadius * Math.abs(tornado.group.scale.x), 0.001);
      hazeScale = THREE.MathUtils.lerp(hazeScale, localScale, hpFogStrength);
    }
    // Keep the HP fog in the camera overlay; the expanding ground haze reads
    // as a flat white/grey disk on the terrain.
    tornado.haze.material.opacity = isHP ? 0 : hazeOpacity * dustStrength;
    tornado.haze.scale.setScalar(hazeScale);
  }
}
function updateTornado(dt) {
  if (!devEventSystem.isSuppressingNormalSpawns() && !networkSystem.isConnected()) {
    tornadoPopulationTimer += dt;
    if (tornadoPopulationTimer >= TORNADO_CHECK_INTERVAL) {
      tornadoPopulationTimer = 0;
      const primaryCount = tornadoes.filter(t => !t.parent).length;
      if (primaryCount === 0) createTornado();
      else if (primaryCount === 1 && primaryCount < TORNADO_MAX_PRIMARY && Math.random() < TORNADO_EXTRA_SPAWN_CHANCE_1) createTornado();
      else if (primaryCount === 2 && primaryCount < TORNADO_MAX_PRIMARY && Math.random() < TORNADO_EXTRA_SPAWN_CHANCE_2) createTornado();
    }
  }
    for (let i = tornadoes.length - 1; i >= 0; i--) {
      const tornado = tornadoes[i];
      tornado.age += dt;
       if (!tornado.serverManaged) updateTornadoLifecycle(tornado, dt);
      updateTornadoVisuals(tornado, dt);
      updateTornadoDebrisSystem(tornado, dt);
      if (tornado.parent) {
        if (!tornadoes.includes(tornado.parent) || tornado.parent.state === 'removed') { disposeObject3D(tornado.group); scene.remove(tornado.group); tornadoes.splice(i, 1); continue; }
        tornado.orbitAngle += tornado.orbitSpeed * dt;
        tornado.group.position.x = tornado.parent.group.position.x + Math.cos(tornado.orbitAngle) * tornado.orbitRadius;
        tornado.group.position.z = tornado.parent.group.position.z + Math.sin(tornado.orbitAngle) * tornado.orbitRadius;
      } else if (
        !tornado.serverManaged &&
        !tornado.boundaryStopped &&
        !['weakening', 'lifting', 'dissipating'].includes(tornado.state)
      ) {
        tornado.directionTimer += dt;
        tornado.speedTimer += dt;
        tornado.group.position.x += tornado.direction.x * tornado.speed * dt;
        tornado.group.position.z += tornado.direction.y * tornado.speed * dt;
        if (tornado.directionTimer >= TORNADO_DIRECTION_INTERVAL) {
          tornado.directionTimer = 0;
          if (Math.random() < TORNADO_DIRECTION_CHANCE) tornado.direction.rotateAround(new THREE.Vector2(), (Math.random() * 2 - 1) * MAX_DIRECTION_CHANGE);
        }
      }
      if (!tornado.parent && !tornado.serverManaged) {
        let reachedBoundary = false;
        if (tornado.group.position.x < TORNADO_BOUNDS.minX || tornado.group.position.x > TORNADO_BOUNDS.maxX) {
          tornado.group.position.x = THREE.MathUtils.clamp(tornado.group.position.x, TORNADO_BOUNDS.minX, TORNADO_BOUNDS.maxX);
          reachedBoundary = true;
        }
        if (tornado.group.position.z < TORNADO_BOUNDS.minZ || tornado.group.position.z > TORNADO_BOUNDS.maxZ) {
          tornado.group.position.z = THREE.MathUtils.clamp(tornado.group.position.z, TORNADO_BOUNDS.minZ, TORNADO_BOUNDS.maxZ);
          reachedBoundary = true;
        }
        if (reachedBoundary && !tornado.boundaryStopped) {
          tornado.boundaryStopped = true;
          if (!['weakening', 'lifting', 'dissipating'].includes(tornado.state)) {
            if (tornado.evolve && tornado.evolutionLevel > 1) {
              tornado.boundaryDecayFrom = tornado.evolutionLevel;
              tornado.state = 'boundary_decay';
            } else {
              tornado.state = 'weakening';
            }
            tornado.stateTimer = 0;
          }
        }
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
      if (!tornado.serverManaged && tornado.speedTimer >= TORNADO_SPEED_INTERVAL) {
        tornado.speedTimer = 0;
        tornado.speed = THREE.MathUtils.randFloat(TORNADO_SPEED_MIN,TORNADO_SPEED_MAX);
      }
      const leanX = Math.sin(tornado.age * 0.55) * 1.4 + Math.sin(tornado.age * 1.7 + tornado.spinDirection) * 0.5;
      const leanZ = Math.cos(tornado.age * 0.48) * 1.4 + Math.cos(tornado.age * 1.5 + tornado.spinDirection) * 0.5;
      if (tornado.subVortices?.length) {
        const isMajorTornado = tornado.class.size >= 1.25;
        const lifecycleFactor = THREE.MathUtils.lerp(0.4, 1, tornado.lifecycleStrength);
        const bottomFrac = Math.max(
          THREE.MathUtils.clamp(tornado.liftProgress, 0, 1),
          1 - THREE.MathUtils.clamp(tornado.touchdownProgress, 0, 1)
        );
        for (let v = 0; v < tornado.subVortices.length; v++) {
          const vortex = tornado.subVortices[v];
          vortex.angle += dt * vortex.orbitSpeed * tornado.spinDirection;
          const orbitPulse = 1 + Math.sin(tornado.age * 0.8 + vortex.phase) * 0.16;
          const orbitRadius = vortex.radius * orbitPulse;
          const centerX = Math.cos(vortex.angle) * orbitRadius + leanX;
          const centerZ = Math.sin(vortex.angle) * orbitRadius + leanZ;
          const strength = vortex.strength * (0.82 + 0.18 * Math.sin(tornado.age * 1.1 + vortex.phase));
          vortex.funnel.position.set(centerX, tornado.funnel.position.y, centerZ);   // same centre height as the parent funnel
          vortex.funnel.rotation.y += dt * vortex.spinSpeed * vortex.spinDirectionSelf;
          const funnelScale = THREE.MathUtils.clamp(strength * lifecycleFactor, 0.15, 1.3);
          vortex.funnel.scale.set(funnelScale, tornado.funnel.scale.y, funnelScale); // same height (incl. forming / evolution) as the parent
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
    const p = tornado.parent;
    tornado.state = p.state;
    tornado.touchdownProgress = p.touchdownProgress;
    tornado.liftProgress = p.liftProgress;
    tornado.lifecycleStrength = p.lifecycleStrength;
    // Child tornados in a supercell family skip stepEvolution() above, so they
    // never run applyTornadoEvolution() and their funnel stays at its class
    // default size instead of the parent's evolved height. Inherit the parent's
    // level/size/height so the child funnel matches the parent tornado.
    if (!tornado.serverManaged && p.visualHeight != null) {
      tornado.evolutionLevel = p.evolutionLevel;
      tornado.classNum = p.classNum;
      tornado.evolutionSize = p.evolutionSize;
      tornado.evolutionWindMS = p.evolutionWindMS;
      tornado.class = p.class;
      tornado.visualHeight = p.visualHeight;
      tornado.visualWidth = p.visualWidth;
      applyTornadoEvolution(tornado, tornado.evolutionLevel, tornado.classNum, 0);
    }
    return;
  }
  tornado.stateTimer += dt;
  switch (tornado.state) {
    case 'forming': {
      const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.formDuration, 0, 1);
      tornado.touchdownProgress = THREE.MathUtils.smoothstep(t, 0, 1) * 0.25;
      if (tornado.stateTimer >= tornado.formDuration) { tornado.state = 'touchdown'; tornado.stateTimer = 0; }
      break;
    }
    case 'touchdown': {
      const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.touchdownDuration, 0, 1);
      tornado.touchdownProgress = 0.25 + THREE.MathUtils.smoothstep(t, 0, 1) * 0.75;
      if (tornado.stateTimer >= tornado.touchdownDuration) { tornado.state = 'mature'; tornado.stateTimer = 0; tornado.touchdownProgress = 1; }
      break;
    }
    case 'mature': {
      tornado.touchdownProgress = 1;
      if (tornado.stateTimer >= tornado.matureDuration) { tornado.state = 'weakening'; tornado.stateTimer = 0; }
      break;
    }
    case 'boundary_decay': {
      tornado.touchdownProgress = 1;
      if (tornado.stateTimer >= BOUNDARY_DECAY_DURATION) { tornado.state = 'weakening'; tornado.stateTimer = 0; }
      break;
    }
    case 'weakening': {
      const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.weakenDuration, 0, 1);
      tornado.touchdownProgress = 1 - 0.25 * THREE.MathUtils.smoothstep(t, 0, 1);
      if (tornado.stateTimer >= tornado.weakenDuration) { tornado.state = 'lifting'; tornado.stateTimer = 0; }
      break;
    }
    case 'lifting': {
      const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.liftDuration, 0, 1);
      tornado.liftProgress = THREE.MathUtils.smoothstep(t, 0, 1) * 0.7;
      if (tornado.stateTimer >= tornado.liftDuration) { tornado.state = 'dissipating'; tornado.stateTimer = 0; }
      break;
    }
    case 'dissipating': {
      const t = THREE.MathUtils.clamp(tornado.stateTimer / tornado.dissipateDuration, 0, 1);
      tornado.liftProgress = 0.7 + THREE.MathUtils.smoothstep(t, 0, 1) * 0.3;
      if (tornado.stateTimer >= tornado.dissipateDuration) tornado.state = 'removed';
      break;
    }
  }
  if (!tornado.serverManaged) {
    const evolution = stepEvolution(tornado);
    applyTornadoEvolution(tornado, evolution.level, evolution.classNum, evolution.trend);
  }
  tornado.lifecycleStrength = THREE.MathUtils.clamp(tornado.touchdownProgress * (1 - tornado.liftProgress), 0, 1);
}
let vehicleStateSaveTimer = 0;
function updateProbes(dt){
  if(probeCooldown>0)probeCooldown=Math.max(0,probeCooldown-dt);
  for(let i=probeMarkers.length-1;i>=0;i--){
    const p=probeMarkers[i];
    p.lifetime-=dt;
    if(p.lifetime<=0){removeDeployedProbe(p,'expired');continue;}
    probeResearch.sample(p,dt);
    if(p.probeType==='radar'){
      if(p.mesh.userData.radarGroup)p.mesh.userData.radarGroup.rotation.y+=dt*1.8;
      if(p.mesh.userData.statusLight){p.blink=(p.blink||0)+dt*4;p.mesh.userData.statusLight.material.emissiveIntensity=1.5+Math.sin(p.blink)*1.2;}
      if(p.mesh.userData.antennaTip)p.mesh.userData.antennaTip.material.emissiveIntensity=1.5+Math.sin(p.blink)*0.6;
      continue;
    }
    const tornado=probeResearch.activeTornado(p);
    if(!tornado){
      if(probeResearch.shouldEnd(p))removeDeployedProbe(p,'complete');
      continue;
    }
    const closestDistance=p.research.cur.dist;
    const depth=THREE.MathUtils.clamp(1-closestDistance/tornado.dangerRadius,0,1);
    const baseDamage=PROBE_DAMAGE_BY_CLASS[tornado.class.name]||5;
    p.hp-=(baseDamage+depth*baseDamage*2)*dt;
    if(p.hp<=0){removeDeployedProbe(p,'destroyed');continue;}
    if(p.mesh.userData.sensorRing)p.mesh.userData.sensorRing.rotation.z+=dt*1.5;
    if(p.mesh.userData.antennaTip){p.blink=(p.blink||0)+dt*5;p.mesh.userData.antennaTip.material.emissiveIntensity=1.5+Math.sin(p.blink)*0.8;}
    if(p.mesh.userData.fan)p.mesh.userData.fan.rotation.y+=dt*8;
    if(p.mesh.userData.scanner)p.mesh.userData.scanner.rotation.y+=dt*3;
  }
  probeResearch.updateUI(dt);
  renderProbeInventory();
  if(playerSaveLoaded){
    vehicleStateSaveTimer+=dt;
    if(vehicleStateSaveTimer>=8){
      vehicleStateSaveTimer=0;
      const state=vehicleStates[String(currentTierIndex)];
      if(state){state.health=vehicle.health;state.fuel=fuelSystem.getTierFuel(currentTierIndex);}
      queueSave(userId,snapshotForSave);
    }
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

// =====================================================================================
//  WINDSHIELD IMPACT CRACK  (hammer / bullet-on-glass look, appears suddenly < 25%)
// =====================================================================================
const CRACK_TRIGGER_PCT = 25;
const CRACK_VW = 1600, CRACK_VH = 900;      // virtual space the crack is generated in
const CRACK_ANIM_TIME = 0.16;               // seconds for the fracture front to race outward
const crackCanvas = document.createElement('canvas');
crackCanvas.setAttribute('aria-hidden', 'true');
crackCanvas.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:4;display:none;';
document.body.appendChild(crackCanvas);
const crackCtx = crackCanvas.getContext('2d');
const crackFlash = document.createElement('div');
crackFlash.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:4;background:#e9fbff;opacity:0;';
document.body.appendChild(crackFlash);
const crack = { active: false, animating: false, animT: 0, front: 0, ix: 0, iy: 0, segs: [], chips: [], maxDist: 1, init: false };

function sizeCrackCanvas() {
  const dpr = IS_MOBILE ? 2 : (window.devicePixelRatio || 1);
  crackCanvas.width = Math.floor(window.innerWidth * dpr);
  crackCanvas.height = Math.floor(window.innerHeight * dpr);
}
sizeCrackCanvas();
window.addEventListener('resize', () => {
  sizeCrackCanvas();
  if (crack.active) renderWindshieldCrack(crack.animating ? crack.front : Infinity);
});

function generateWindshieldCrack() {
  const R = Math.random;
  const ix = CRACK_VW * (0.36 + R() * 0.28), iy = CRACK_VH * (0.26 + R() * 0.22);
  const segs = [], chips = [], radials = [];
  const addPoly = (pts, w0, w1) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], t = i / Math.max(1, pts.length - 2);
      segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, w: w0 + (w1 - w0) * t, dist: Math.hypot(a.x - ix, a.y - iy) });
    }
  };
  const walk = (x, y, ang, len, step, jit, drift) => {
    const pts = [{ x, y }]; let d = 0;
    while (d < len) {
      const s = step * (0.6 + R() * 0.8);
      ang += (R() - 0.5) * jit + drift;
      x += Math.cos(ang) * s; y += Math.sin(ang) * s; d += s;
      pts.push({ x, y });
      if (x < -60 || x > CRACK_VW + 60 || y < -60 || y > CRACK_VH + 60) break;
    }
    return pts;
  };
  // 1) radial fractures from the impact point
  const N = 11 + Math.floor(R() * 5), base = R() * Math.PI * 2;
  for (let i = 0; i < N; i++) {
    const ang = base + (i / N) * Math.PI * 2 + (R() - 0.5) * 0.35;
    const len = R() < 0.55 ? 1300 + R() * 600 : 200 + R() * 600;
    const pts = walk(ix, iy, ang, len, 14 + R() * 10, 0.28, (R() - 0.5) * 0.015);
    radials.push(pts);
    addPoly(pts, 3.2, 0.8);
    if (pts.length > 7) {
      const nb = 1 + Math.floor(R() * 3);
      for (let b = 0; b < nb; b++) {
        const k = 3 + Math.floor(R() * (pts.length - 5)), p = pts[k];
        const ba = ang + (R() < 0.5 ? -1 : 1) * (0.35 + R() * 0.6);
        addPoly(walk(p.x, p.y, ba, 60 + R() * 220, 10 + R() * 8, 0.35, 0), 1.6, 0.5);
      }
    }
  }
  // 2) concentric "spider-web" rings joining neighbouring radials
  const pointAt = (pts, r) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const d0 = Math.hypot(pts[i].x - ix, pts[i].y - iy), d1 = Math.hypot(pts[i + 1].x - ix, pts[i + 1].y - iy);
      if (d0 <= r && d1 >= r) { const t = (r - d0) / Math.max(1e-3, d1 - d0); return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t }; }
    }
    return null;
  };
  for (const r0 of [30, 58, 92, 138, 196, 268, 355, 460, 590]) {
    const r = r0 * (0.92 + R() * 0.16), prob = r < 150 ? 0.95 : r < 300 ? 0.8 : 0.6;
    for (let i = 0; i < N; i++) {
      if (R() > prob) continue;
      const p1 = pointAt(radials[i], r), p2 = pointAt(radials[(i + 1) % N], r);
      if (!p1 || !p2) continue;
      const a1 = Math.atan2(p1.y - iy, p1.x - ix);
      let da = Math.atan2(p2.y - iy, p2.x - ix) - a1;
      while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      if (Math.abs(da) > 1.2) continue;
      const steps = Math.max(2, Math.ceil(Math.abs(da) * r / 14)), arc = [];
      for (let s = 0; s <= steps; s++) {
        const a = a1 + da * s / steps, rr = r * (1 + (s === 0 || s === steps ? 0 : (R() - 0.5) * 0.05));
        arc.push({ x: ix + Math.cos(a) * rr, y: iy + Math.sin(a) * rr });
      }
      addPoly(arc, 1.9 * (1 - r / 800) + 0.5, 0.6 * (1 - r / 800) + 0.4);
    }
  }
  // 3) crushed impact zone: dense short star cracks + glass chips + pit
  for (let i = 0; i < 26; i++) {
    const a = R() * Math.PI * 2, r0 = 3 + R() * 6, r1 = r0 + 8 + R() * 22, a2 = a + (R() - 0.5) * 0.25;
    addPoly([{ x: ix + Math.cos(a) * r0, y: iy + Math.sin(a) * r0 }, { x: ix + Math.cos(a2) * r1, y: iy + Math.sin(a2) * r1 }], 1.6, 0.6);
  }
  for (let i = 0; i < 22; i++) {
    const a = R() * Math.PI * 2, r = 6 + R() * 38;
    chips.push({ x: ix + Math.cos(a) * r, y: iy + Math.sin(a) * r, rot: R() * 6.283, s: 2 + R() * 5, dist: r });
  }
  chips.push({ pit: true, x: ix, y: iy, s: 6, dist: 0 });
  crack.ix = ix; crack.iy = iy; crack.segs = segs; crack.chips = chips;
  crack.maxDist = segs.reduce((m, s) => Math.max(m, s.dist), 1);
}

function renderWindshieldCrack(front) {
  const w = crackCanvas.width, h = crackCanvas.height, g = crackCtx;
  g.clearRect(0, 0, w, h);
  const sx = w / CRACK_VW, sy = h / CRACK_VH, sw = Math.sqrt(sx * sy);
  const X = v => v * sx, Y = v => v * sy;
  const hg = g.createRadialGradient(X(crack.ix), Y(crack.iy), 0, X(crack.ix), Y(crack.iy), 170 * sw);   // frosted impact halo
  hg.addColorStop(0, 'rgba(235,248,250,0.24)'); hg.addColorStop(0.35, 'rgba(235,248,250,0.07)'); hg.addColorStop(1, 'rgba(235,248,250,0)');
  g.fillStyle = hg; g.fillRect(0, 0, w, h);
  g.lineCap = g.lineJoin = 'round';
  const vis = crack.segs.filter(s => s.dist <= front);
  const pass = (style, wMul, wAdd, ox, oy) => {
    g.strokeStyle = style;
    for (const s of vis) {
      g.lineWidth = Math.max(0.5, (s.w * wMul + wAdd) * sw);
      g.beginPath(); g.moveTo(X(s.ax) + ox, Y(s.ay) + oy); g.lineTo(X(s.bx) + ox, Y(s.by) + oy); g.stroke();
    }
  };
  pass('rgba(230,245,248,0.05)', 1, 7, 0, 0);                  // delamination whitening
  pass('rgba(4,12,16,0.6)', 1, 1.6, 0, 0);                     // dark crack depth
  pass('rgba(214,238,236,0.85)', 0.55, 0, 0, 0);               // bright fracture core
  pass('rgba(255,255,255,0.35)', 0.25, 0, 0.8 * sw, 0.8 * sw); // edge highlight
  for (const c of crack.chips) {
    if (c.dist > front) continue;
    g.beginPath();
    if (c.pit) { g.arc(X(c.x), Y(c.y), c.s * sw, 0, Math.PI * 2); g.fillStyle = 'rgba(8,16,20,0.85)'; g.fill(); g.strokeStyle = 'rgba(240,252,250,0.9)'; g.lineWidth = 1.6 * sw; g.stroke(); continue; }
    for (let k = 0; k < 3; k++) {
      const a = c.rot + k * 2.1 + (k * 0.37), px = X(c.x + Math.cos(a) * c.s), py = Y(c.y + Math.sin(a) * c.s);
      if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath(); g.fillStyle = 'rgba(235,250,248,0.5)'; g.fill(); g.strokeStyle = 'rgba(10,20,25,0.6)'; g.lineWidth = 0.6 * sw; g.stroke();
  }
}

let glassAudioCtx = null;
function playGlassCrackSound() {
  if (!audioUnlocked) return;
  try {
    glassAudioCtx = glassAudioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = glassAudioCtx; if (ctx.state === 'suspended') ctx.resume();
    const len = Math.floor(ctx.sampleRate * 0.4), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) { const t = i / len; d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 9) * (i % 211 < 14 ? 1 : 0.4); }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2200;
    const gain = ctx.createGain(); gain.gain.value = 0.9 * audioLevel('vehicle');
    src.connect(hp); hp.connect(gain); gain.connect(ctx.destination); src.start();
  } catch (e) { /* audio is optional */ }
}

function triggerWindshieldCrack(silent) {
  generateWindshieldCrack();
  crack.active = true;
  crackCanvas.style.display = 'block';
  if (silent) { crack.animating = false; renderWindshieldCrack(Infinity); return; }
  crack.animating = true; crack.animT = 0; crack.front = 0;
  crackFlash.style.transition = 'none'; crackFlash.style.opacity = '0.55';
  void crackFlash.offsetWidth;
  crackFlash.style.transition = 'opacity 0.35s ease-out'; crackFlash.style.opacity = '0';
   impactShake = Math.max(impactShake, 0.7);
  playGlassCrackSound();
}
function clearWindshieldCrack() {
  crack.active = false; crack.animating = false;
  crackCtx.clearRect(0, 0, crackCanvas.width, crackCanvas.height);
  crackCanvas.style.display = 'none';
}
function updateWindshieldCrack(dt) {
  const pct = THREE.MathUtils.clamp(vehicle.health / vehicle.maxHealth, 0, 1) * 100;
  const broken = pct < CRACK_TRIGGER_PCT;
  if (broken && !crack.active) triggerWindshieldCrack(!crack.init);   // already-broken save loads without the flash
  else if (!broken && crack.active) clearWindshieldCrack();
  crack.init = true;
  if (!crack.animating) return;
  crack.animT += dt;
  const t = THREE.MathUtils.clamp(crack.animT / CRACK_ANIM_TIME, 0, 1);
  crack.front = t >= 1 ? Infinity : crack.maxDist * (1 - Math.pow(1 - t, 3));
  renderWindshieldCrack(crack.front);
  if (t >= 1) crack.animating = false;
}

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
    hudClassCountScratch[tornado.class.displayName === 'High EF5' ? 'EF5' : tornado.class.name]++;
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
}
function compassFromHeading(heading){
  const dirs=['N','NE','E','SE','S','SW','W','NW'];
  let deg=(heading*180/Math.PI)%360;
  if(deg<0)deg+=360;
  return dirs[Math.round(deg/45)%8];
}
const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');
const MINIMAP_RANGE = 150;
const MAP_LINES=[];
for(const s of RING_ROAD_SEGMENTS)
  MAP_LINES.push({ax:s.ax,az:s.az,bx:s.bx,bz:s.bz,w:s.halfWidth*2,kind:'ring'});
for(const side of BYPASS_SIDES){
  const a=bWorld(side,BYPASS.uMin,0),b=bWorld(side,BYPASS.uMax,0);
  MAP_LINES.push({ax:a.x,az:a.z,bx:b.x,bz:b.z,w:BYPASS.width,kind:'bypass'});
  for(const ru of BYPASS_RAMP_US[side]){
    const r0=bWorld(side,ru,0),r1=bWorld(side,ru,-BYPASS.rampDepth);
    MAP_LINES.push({ax:r0.x,az:r0.z,bx:r1.x,bz:r1.z,w:BYPASS.width,kind:'ramp'});
  }
}
if(BYPASS_SPECIAL_RAMP){
  const b=BYPASS_SPECIAL_RAMP.bottomWorld;
  MAP_LINES.push({ax:b.x,az:b.z,bx:b.x,bz:Math.sign(b.z)*PERIMETER_RADIUS,w:9,kind:'ring'});
}
if(typeof BYPASS_CURVE_SEGMENTS!=='undefined'){
  for(const s of BYPASS_CURVE_SEGMENTS)MAP_LINES.push({ax:s.ax,az:s.az,bx:s.bx,bz:s.bz,w:s.halfWidth*2,kind:'bypass'});
}
if(typeof BYPASS_CITY_CONNECTORS!=='undefined'){
  for(const points of BYPASS_CITY_CONNECTORS)for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1];
    MAP_LINES.push({ax:a.x,az:a.y,bx:b.x,bz:b.y,w:8,kind:'connector'});
  }
}
for(const route of VILLAGE_CONNECTOR_ROUTES)for(let i=0;i<route.length-1;i++){
  const a=route[i],b=route[i+1];
  MAP_LINES.push({ax:a.x,az:a.y,bx:b.x,bz:b.y,w:9,kind:'connector'});
}
for(const z of OFFROAD_ZONES)MAP_LINES.push({ax:z.a.x,az:z.a.y,bx:z.b.x,bz:z.b.y,w:z.halfWidth*2,kind:'connector',dirt:true});
for(const s of EXPRESSWAY_SEGMENTS)MAP_LINES.push({ax:s.a.x,az:s.a.y,bx:s.b.x,bz:s.b.y,w:s.halfWidth*2,kind:'connector'});
const roadGraphNodes = new Map();
function roadNode(x, z) {
  const key = `${Math.round(x * 10)},${Math.round(z * 10)}`;
  let node = roadGraphNodes.get(key);
  if (!node) roadGraphNodes.set(key, node = { x, z, edges: [] });
  return node;
}
function roadEdge(a, b) {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(length / 18));
  let previous = roadNode(a.x, a.z);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const next = roadNode(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    const distance = length / steps;
    previous.edges.push({ node: next, distance });
    next.edges.push({ node: previous, distance });
    previous = next;
  }
}
for (const region of CITY_ROAD_REGIONS) {
  const offsets = Array.from({ length: ROAD_LAYOUT.count * 2 + 1 }, (_, i) => (i - ROAD_LAYOUT.count) * ROAD_LAYOUT.spacing);
  for (const offset of offsets) {
    const half = cityRoadHalfLength(offset);
    const crossings = [...new Set([-half, ...offsets.filter(value => Math.abs(value) < half), half])].sort((a, b) => a - b);
    for (let i = 0; i < crossings.length - 1; i++) {
      roadEdge({ x: region.centerX + crossings[i], z: region.centerZ + offset }, { x: region.centerX + crossings[i + 1], z: region.centerZ + offset });
      roadEdge({ x: region.centerX + offset, z: region.centerZ + crossings[i] }, { x: region.centerX + offset, z: region.centerZ + crossings[i + 1] });
    }
  }
}
for (const line of MAP_LINES) roadEdge({ x: line.ax, z: line.az }, { x: line.bx, z: line.bz });
const roadNodes = [...roadGraphNodes.values()];
const roadBuckets = new Map();
for (const node of roadNodes) {
  const bx = Math.floor(node.x / 20), bz = Math.floor(node.z / 20), key = `${bx},${bz}`;
  let bucket = roadBuckets.get(key);
  if (!bucket) roadBuckets.set(key, bucket = []);
  bucket.push(node);
}
for (const node of roadNodes) {
  const bx = Math.floor(node.x / 20), bz = Math.floor(node.z / 20);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    for (const other of roadBuckets.get(`${bx + dx},${bz + dz}`) || []) {
      if (other === node || (node.x > other.x || node.x === other.x && node.z >= other.z)) continue;
      const distance = Math.hypot(node.x - other.x, node.z - other.z);
      if (distance > 12) continue;
      node.edges.push({ node: other, distance });
      other.edges.push({ node, distance });
    }
  }
}
let activeWaypoint = null;
function nearestRoadNode(position) {
  let nearest = null, bestDistance = Infinity;
  for (const node of roadNodes) {
    const distance = (node.x - position.x) ** 2 + (node.z - position.z) ** 2;
    if (distance < bestDistance) { bestDistance = distance; nearest = node; }
  }
  return nearest;
}
function setWaypoint(position) {
  const start = nearestRoadNode(vehicle.position), end = nearestRoadNode(position);
  if (!start || !end) return;
  const distances = new Map([[start, 0]]), previous = new Map(), open = new Set([start]);
  while (open.size) {
    let current = null, currentDistance = Infinity;
    for (const node of open) if (distances.get(node) < currentDistance) { current = node; currentDistance = distances.get(node); }
    if (current === end) break;
    open.delete(current);
    for (const edge of current.edges) {
      const candidate = currentDistance + edge.distance;
      if (candidate >= (distances.get(edge.node) ?? Infinity)) continue;
      distances.set(edge.node, candidate); previous.set(edge.node, current); open.add(edge.node);
    }
  }
  if (!distances.has(end)) return;
  const points = [end];
  while (points[0] !== start) {
    const prior = previous.get(points[0]);
    if (!prior) return;
    points.unshift(prior);
  }
  activeWaypoint = { x: position.x, z: position.z, points };
}
function clearWaypoint() { activeWaypoint = null; }
function drawWaypoint(ctx, worldToLocal, width) {
  if (!activeWaypoint) return;
  let closestIndex = 0, closestDistance = Infinity;
  for (let i = 0; i < activeWaypoint.points.length; i++) {
    const point = activeWaypoint.points[i];
    const d = (point.x - vehicle.position.x) ** 2 + (point.z - vehicle.position.z) ** 2;
    if (d < closestDistance) { closestDistance = d; closestIndex = i; }
  }
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  const start = worldToLocal(vehicle.position.x, vehicle.position.z);
  ctx.moveTo(start.x, start.y);
  for (let i = closestIndex; i < activeWaypoint.points.length; i++) {
    const p = worldToLocal(activeWaypoint.points[i].x, activeWaypoint.points[i].z);
    ctx.lineTo(p.x, p.y);
  }
  const end = worldToLocal(activeWaypoint.x, activeWaypoint.z);
  ctx.lineTo(end.x, end.y);
  ctx.strokeStyle = '#0b1823'; ctx.lineWidth = width + 3; ctx.stroke();
  ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = width; ctx.stroke();
  ctx.beginPath(); ctx.arc(end.x, end.y, width * 1.8, 0, Math.PI * 2);
  ctx.fillStyle = '#38bdf8'; ctx.fill(); ctx.strokeStyle = '#effaff'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
}
const stormRadar = createRadarMap({
  groundSize,
  worldBounds: WORLD_BOUNDS,
  cityRegions: CITY_ROAD_REGIONS,
  roadLayout: ROAD_LAYOUT,
  roadSidewalkWidth: ROAD_SIDEWALK_WIDTH,
  vehicle, tornadoes, structures, probeMarkers,
  remotePlayers: networkSystem.remotePlayers,
  farmPlots:FARM_PLOTS,
  waterTanks:WATER_TANKS,
  mapLines: MAP_LINES,
  waterFeatures: { riverCenterline: RIVER_CENTERLINE, riverHalfWidth: RIVER_HALF_WIDTH, lake: LAKE },
  windmills,
  trailMaxAge: TORNADO_TRAIL_MAX_AGE,
  minimapCanvas,
  minimapRange: MINIMAP_RANGE,
  onMapClick: setWaypoint,
  onClearWaypoint: clearWaypoint,
  getWaypoint: () => activeWaypoint,
  getRadarRange: () => VEHICLE_TIERS[currentTierIndex].radarRange,
  getServerCells: () => localStorm.getCells(),
  getVisualClouds: () => ambientClouds.getRadarClouds(),
  getStationName: () => VEHICLE_TIERS[currentTierIndex].name.toUpperCase()
});
stormRadar.setPOIs('repair', repairSystem.getShopPositions());
stormRadar.setPOIs('village', VILLAGE_CENTERS);
stormRadar.setPOIs('lab', [LAB_POSITION]);
stormRadar.setPOIs('industrial', [INDUSTRIAL_CENTER]);
stormRadar.setPOIs('gas', fuelSystem.getStationPositions());
function drawLandmarkMarkers(ctx, worldToLocal) {
  for(const center of VILLAGE_CENTERS){
    const villagePos = worldToLocal(center.x, center.z);
    ctx.beginPath();
    ctx.arc(villagePos.x, villagePos.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#c9a24d';
    ctx.fill();
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const labPos = worldToLocal(LAB_POSITION.x, LAB_POSITION.z);
  ctx.beginPath();
  ctx.moveTo(labPos.x, labPos.y - 5);
  ctx.lineTo(labPos.x + 5, labPos.y + 4);
  ctx.lineTo(labPos.x - 5, labPos.y + 4);
  ctx.closePath();
  ctx.fillStyle = '#ff5c5c';
  ctx.fill();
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
    return { x: centerX - (dx * headingCos - dz * headingSin) * scale, y: centerY - (dx * headingSin + dz * headingCos) * scale };
  };
  structures.forEach((structure) => {
    if (structure.type !== 'building' || structure.destroyed) return;
    const pos = structure.object.position;
    if (Math.hypot(pos.x - vehicle.position.x, pos.z - vehicle.position.z) > MINIMAP_RANGE + 20) return;
    const p = worldToLocal(pos.x, pos.z);
    const dims = structure.object.userData?.dimensions;
    const w = Math.max(3, Math.min(10, (dims?.width || 8) * scale));
    const h = Math.max(3, Math.min(10, (dims?.depth || 8) * scale));
    
    minimapCtx.save();
    minimapCtx.translate(p.x, p.y);
    // Convert the footprint's world yaw into the heading-up minimap's screen
    // axes. worldToLocal already rotates positions, so its angular offset is
    // heading minus the object's world yaw.
    minimapCtx.rotate(vehicle.heading - (structure.object.rotation?.y || 0));
    minimapCtx.fillStyle = '#77736b';
    minimapCtx.fillRect(-w / 2, -h / 2, w, h);
    minimapCtx.restore();

  });
  trees.forEach((tree) => {
    if (!IS_MOBILE) {
      if (!tree || tree.userData?.flight) return;
      if (Math.hypot(tree.position.x - vehicle.position.x, tree.position.z - vehicle.position.z) > MINIMAP_RANGE) return;
      const p = worldToLocal(tree.position.x, tree.position.z);
      minimapCtx.beginPath();
      minimapCtx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
      minimapCtx.fillStyle = '#3d8c55';
      minimapCtx.fill();
    }
  });
  const roadWidth = Math.max(3, ROAD_LAYOUT.halfWidth * 2 * scale);
  const sidewalkWidth = Math.max(1, ROAD_SIDEWALK_WIDTH * scale);
  const strokeRoad = (a, b) => {
    for (const [color, lineWidth] of [['#8f8b7e', roadWidth + sidewalkWidth * 2], ['#3c4145', roadWidth]]) {
      minimapCtx.beginPath();
      minimapCtx.moveTo(a.x, a.y);
      minimapCtx.lineTo(b.x, b.y);
      minimapCtx.strokeStyle = color;
      minimapCtx.lineWidth = lineWidth;
      minimapCtx.stroke();
    }
  };
  for (const region of CITY_ROAD_REGIONS) {
    for (let i = -ROAD_LAYOUT.count; i <= ROAD_LAYOUT.count; i++) {
      const offset = i * ROAD_LAYOUT.spacing;
      const half = cityRoadHalfLength(offset);
      strokeRoad(
        worldToLocal(region.centerX - half, region.centerZ + offset),
        worldToLocal(region.centerX + half, region.centerZ + offset)
      );
      strokeRoad(
        worldToLocal(region.centerX + offset, region.centerZ - half),
        worldToLocal(region.centerX + offset, region.centerZ + half)
      );
    }
  }
  minimapCtx.save();
  minimapCtx.beginPath();
  RIVER_CENTERLINE.forEach((point, index) => {
    const p = worldToLocal(point.x, point.z);
    if (index === 0) minimapCtx.moveTo(p.x, p.y);
    else minimapCtx.lineTo(p.x, p.y);
  });
  minimapCtx.strokeStyle = '#236c80';
  minimapCtx.lineWidth = Math.max(2, RIVER_HALF_WIDTH * 2 * scale);
  minimapCtx.lineCap = 'round';
  minimapCtx.lineJoin = 'round';
  minimapCtx.stroke();
  const lakeMap = worldToLocal(LAKE.centerX, LAKE.centerZ);
  minimapCtx.beginPath();
  minimapCtx.ellipse(lakeMap.x, lakeMap.y, LAKE.radiusX * scale, LAKE.radiusZ * scale, 0, 0, Math.PI * 2);
  minimapCtx.fillStyle = '#236c80';
  minimapCtx.fill();
  minimapCtx.restore();
    for (const l of MAP_LINES) {
    const R = MINIMAP_RANGE + l.w, vx = vehicle.position.x, vz = vehicle.position.z;
    if (vx < Math.min(l.ax, l.bx) - R || vx > Math.max(l.ax, l.bx) + R ||
        vz < Math.min(l.az, l.bz) - R || vz > Math.max(l.az, l.bz) + R) continue;
    const a = worldToLocal(l.ax, l.az), b = worldToLocal(l.bx, l.bz);
    minimapCtx.beginPath();
    minimapCtx.moveTo(a.x, a.y);
    minimapCtx.lineTo(b.x, b.y);
    if (l.dirt) {
      minimapCtx.lineCap = 'round';
      minimapCtx.lineWidth = Math.max(4, l.w * scale + 2);
      minimapCtx.strokeStyle = '#352b20';
      minimapCtx.stroke();
      minimapCtx.beginPath();
      minimapCtx.moveTo(a.x, a.y);
      minimapCtx.lineTo(b.x, b.y);
      minimapCtx.lineWidth = Math.max(2.5, l.w * scale);
      minimapCtx.strokeStyle = '#a47c4b';
      minimapCtx.stroke();
    } else {
      minimapCtx.strokeStyle = l.kind === 'bypass' ? '#b9b19a' : l.kind === 'ramp' ? '#948c76' : '#3c4145';
      minimapCtx.lineWidth = Math.max(2, l.w * scale);
      minimapCtx.stroke();
    }
  }
  for(const f of FARM_PLOTS){
    if(!f.center||Math.hypot(f.center.x-vehicle.position.x,f.center.y-vehicle.position.z)>MINIMAP_RANGE+70)continue;
    const p=worldToLocal(f.center.x,f.center.y),w=Math.max(4,f.width*scale),h=Math.max(4,f.depth*scale);
    minimapCtx.save();
    minimapCtx.translate(p.x,p.y);
    minimapCtx.rotate(vehicle.heading - (f.rotation || 0));
    minimapCtx.fillStyle='#766a38';
    minimapCtx.fillRect(-w/2,-h/2,w,h);
    minimapCtx.restore();
  }
  // Farm plots are drawn over the map lines, so keep dirt access tracks on top.
  minimapCtx.save();
  minimapCtx.lineCap = 'round';
  for (const l of MAP_LINES) {
    if (!l.dirt) continue;
    const R = MINIMAP_RANGE + l.w, vx = vehicle.position.x, vz = vehicle.position.z;
    if (vx < Math.min(l.ax, l.bx) - R || vx > Math.max(l.ax, l.bx) + R ||
        vz < Math.min(l.az, l.bz) - R || vz > Math.max(l.az, l.bz) + R) continue;
    const a = worldToLocal(l.ax, l.az), b = worldToLocal(l.bx, l.bz);
    minimapCtx.beginPath();
    minimapCtx.moveTo(a.x, a.y);
    minimapCtx.lineTo(b.x, b.y);
    minimapCtx.strokeStyle = '#352b20';
    minimapCtx.lineWidth = Math.max(4, l.w * scale + 2);
    minimapCtx.stroke();
    minimapCtx.strokeStyle = '#a47c4b';
    minimapCtx.lineWidth = Math.max(2.5, l.w * scale);
    minimapCtx.stroke();
  }
  minimapCtx.restore();
  for(const t of WATER_TANKS){
    if(!t.group)continue;
    const wp=t.group.position;
    if(Math.hypot(wp.x-vehicle.position.x,wp.z-vehicle.position.z)>MINIMAP_RANGE+20)continue;
    const p=worldToLocal(wp.x,wp.z);
    minimapCtx.beginPath();
    minimapCtx.arc(p.x,p.y,3,0,Math.PI*2);
    minimapCtx.fillStyle='#b9d6d6';
    minimapCtx.fill();
    minimapCtx.strokeStyle='#172b30';
    minimapCtx.lineWidth=1;
    minimapCtx.stroke();
  }
  for (const w of windmills) {
    if (w.destroyed) continue;
    const wp = w.group.position;
    if (Math.hypot(wp.x - vehicle.position.x, wp.z - vehicle.position.z) > MINIMAP_RANGE + 10) continue;
    const q = worldToLocal(wp.x, wp.z);
    minimapCtx.beginPath();
    minimapCtx.arc(q.x, q.y, 3, 0, Math.PI * 2);
    minimapCtx.fillStyle = '#e8f4ff';
    minimapCtx.fill();
    minimapCtx.strokeStyle = '#1a1a1a';
    minimapCtx.lineWidth = 1;
    minimapCtx.stroke();
  }
  for (const t of SIGNAL_TOWERS) {
    if (t.destroyed) continue;
    const tp = t.group.position;
    if (Math.hypot(tp.x - vehicle.position.x, tp.z - vehicle.position.z) > MINIMAP_RANGE + 10) continue;
    const q = worldToLocal(tp.x, tp.z);
    minimapCtx.fillStyle = '#ff5c5c';
    minimapCtx.fillRect(q.x - 2, q.y - 2, 4, 4);
  }
  const radarView = {centerX, centerY, scale, headingSin, headingCos, mapRadius: mapSize / 2};
  drawWaypoint(minimapCtx, worldToLocal, Math.max(2.5, scale * 4));
  stormRadar.drawMinimapWeather(minimapCtx, radarView);
  stormRadar.drawMinimapContacts(minimapCtx, radarView);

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
  fuelSystem.drawMinimapMarkers(minimapCtx, worldToLocal);
  repairSystem.drawMinimapMarkers(minimapCtx, worldToLocal);
  drawLandmarkMarkers(minimapCtx, worldToLocal);
  devEventSystem.renderMinimapError(minimapCtx, width, height);
  minimapCtx.restore();
}
minimapCanvas.addEventListener('click', () => stormRadar.toggle());
minimapCanvas.title = 'Toggle storm map (M)';
const cameraBasePosition = new THREE.Vector3();
const cameraShakeOffset = new THREE.Vector3();
const _cameraOffset = new THREE.Vector3();
const _cameraDesired = new THREE.Vector3();
const _cameraTornadoOffset = new THREE.Vector3();
let cameraDistance = 13;
const MIN_CAMERA_DISTANCE = 6;
const MAX_CAMERA_DISTANCE = 35;
const ZOOM_SPEED = 0.05;
const shadowLOD = createShadowCasterLOD({ scene });
window.__shadowLOD = shadowLOD;   // console: __shadowLOD.tune.near = 60 | .enabled = false | .stats()
let shadowRefreshTimer = 0;
let lodTimer = 0;
let shadowRefreshInterval = 1 / 45;
window.addEventListener('wheel', (event) => {
  cameraDistance += event.deltaY * ZOOM_SPEED;
  cameraDistance = THREE.MathUtils.clamp(cameraDistance,MIN_CAMERA_DISTANCE,MAX_CAMERA_DISTANCE);
});

// ---------- first-person (in-vehicle) camera + cockpit ----------
let firstPerson = false;
const FP_CFG_DEFAULT = { eye: [-0.45, 2.2, -0.5], left: -0.8, right: 1.7, roof: 0.55 };
const FP_CFG = {
  [VEHICLE_TIER_INDEX.SEDAN]:       { eye: [-0.5, 1.75, -0.1],  left: -0.7,  right: 1.6, roof: 0.4 },
  [VEHICLE_TIER_INDEX.PROBE_TRUCK]: { eye: [-0.48, 2.5, -0.45], left: -0.55, right: 1.5, roof: 0.5 },
  [VEHICLE_TIER_INDEX.AIV]:         { eye: [-0.55, 2.2, -0.55], left: -0.85, right: 2.0, roof: 0.5 },
  [VEHICLE_TIER_INDEX.TIV]:         { eye: [-0.55, 2.2, -0.55], left: -0.85, right: 2.0, roof: 0.5 },
  [VEHICLE_TIER_INDEX.DOW6]:        { eye: [-0.48, 2.55, -0.6], left: -0.8,  right: 1.9, roof: 0.5 },
  [RAX_TIER_INDEX]:                 { eye: [-0.48, 2.55, -0.6], left: -0.8,  right: 1.9, roof: 0.5 },
};
const fpCfg = () => FP_CFG[currentTierIndex] || FP_CFG_DEFAULT;
const _fpEye = new THREE.Vector3(), _fpLook = new THREE.Vector3();
const cockpitOpts = {
  minimapCanvas, isMobile: IS_MOBILE,
  dropsCanvas: windowDrops.canvas,
  dustCanvas: windDust.canvas,
  crackCanvas,
  getDustFogOpacity: windDust.getFogOpacity,
  isDustActive: windDust.isDustActive,
};
const cockpit = createCockpit(cockpitOpts);
const radarCockpit = createRadarCockpit({ ...cockpitOpts, radar: () => stormRadar });
const activeCockpit = () => (currentTierIndex === VEHICLE_TIER_INDEX.DOW6 || currentTierIndex === RAX_TIER_INDEX) ? radarCockpit : cockpit;
vehicleGroup.add(cockpit.group);
vehicleGroup.add(radarCockpit.group);

let povToggleButton = document.getElementById('povToggleButton');
if (!povToggleButton) {
  povToggleButton = document.createElement('button');
  povToggleButton.id = 'povToggleButton';
  povToggleButton.type = 'button';
  povToggleButton.className = 'ignition';
  povToggleButton.innerHTML = '<span class="deployment-label"></span>';
  (document.getElementById('quickActions') || document.body).appendChild(povToggleButton);
}
function updatePovButton() {
  povToggleButton.classList.toggle('is-on', firstPerson);
  povToggleButton.setAttribute('aria-pressed', String(firstPerson));
  povToggleButton.querySelector('.deployment-label').textContent = firstPerson ? 'POV: INSIDE' : 'POV: OUTSIDE';
}
function toggleFirstPerson() {
  firstPerson = !firstPerson;
  document.documentElement.classList.toggle('is-fp', firstPerson);
  camera.near = firstPerson ? 0.05 : 0.5;
  camera.updateProjectionMatrix();
  cameraYaw = 0; cameraPitch = 0.3;
  const ac = activeCockpit();
  cockpit.show(firstPerson && ac === cockpit, fpCfg());
  radarCockpit.show(firstPerson && ac === radarCockpit, fpCfg());
  windowDrops.setDomVisible(!firstPerson);
  windDust.setDomVisible(!firstPerson);
  wiperEl.style.display = firstPerson ? 'none' : '';
  crackCanvas.style.visibility = firstPerson ? 'hidden' : 'visible';
  if (!firstPerson) { vehicleStyleGroups[currentTierIndex].visible = true; renderer.domElement.style.cursor = 'grab'; }
  updatePovButton();
}
// ---------- cockpit switches: click / tap them in first person ----------
const cockpitRay = new THREE.Raycaster();
const _cockpitNdc = new THREE.Vector2();
function pickCockpitAction(clientX, clientY) {
  _cockpitNdc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  cockpitRay.setFromCamera(_cockpitNdc, camera);
  return activeCockpit().pick(cockpitRay);
}
function runCockpitAction(action) {
  switch (action) {
    case 'engine': toggleEngine(); break;
    case 'lights': lightsToggleButton?.click(); break;
    case 'deploy': pressDeployButton(); break;
    case 'wiper': wiperButton.click(); break;
    case 'map': stormRadar.toggle(); break;
    case 'pov': toggleFirstPerson(); break;
  }
}
let fpTap = null;
canvasEl.addEventListener('pointerdown', (e) => {
  if (firstPerson) fpTap = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), btn: e.button, type: e.pointerType };
});
canvasEl.addEventListener('pointerup', (e) => {
  if (!firstPerson || !fpTap || fpTap.id !== e.pointerId) return;
  const tap = fpTap; fpTap = null;
  if (tap.type === 'mouse' && tap.btn !== 0) return;                    // right-drag is camera look
  if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8 || performance.now() - tap.t > 500) return;  // a drag, not a tap
  const action = pickCockpitAction(e.clientX, e.clientY);
  if (action) runCockpitAction(action);
});
canvasEl.addEventListener('pointermove', (e) => {
  if (!firstPerson || e.pointerType !== 'mouse' || cameraDragging) return;
  canvasEl.style.cursor = pickCockpitAction(e.clientX, e.clientY) ? 'pointer' : 'grab';
});
povToggleButton.addEventListener('click', toggleFirstPerson);
updatePovButton();

function updateCamera(dt) {
  const cameraAngle = vehicle.heading + cameraYaw;
  const horizontalDistance = Math.cos(cameraPitch) * cameraDistance;
  _cameraOffset.set(-Math.sin(cameraAngle) * horizontalDistance, 4 + Math.sin(cameraPitch) * cameraDistance, -Math.cos(cameraAngle) * horizontalDistance);
  const desired = _cameraDesired.copy(vehicle.position).add(_cameraOffset);
  cameraBasePosition.lerp(desired, 1 - Math.exp(-8 * dt));
  const cameraGroundY = Math.max(
    terrainHeightAt(cameraBasePosition.x, cameraBasePosition.z),
    getDrivingSurfaceY(cameraBasePosition.x, cameraBasePosition.z, vehicle.position.y)
  );
  cameraBasePosition.y = Math.max(cameraBasePosition.y, cameraGroundY + 1.5);
  let shakeAmount = 0;
  tornadoes.forEach((tornado) => {
    const offset = _cameraTornadoOffset.copy(vehicle.position).sub(tornado.group.position);
    offset.y = 0;
    const distance = offset.length();
    const isViolentTornado = ['EF4','EF5','EF6'].includes(tornado.class.name);
    const tierDangerRadius = tornado.dangerRadius * DANGER_RADIUS_BY_TIER[currentTierIndex];
    const shakeRadius = isViolentTornado ? (tornado.probeRadius + tierDangerRadius) / 2 : tierDangerRadius;
    if (distance < shakeRadius) {
      const proximity = 1 - distance / shakeRadius;
      const coreProximity = THREE.MathUtils.clamp(1 - distance / Math.max(tornado.coreRadius, 0.001), 0, 1);
      const classShake = SCREEN_SHAKE_BY_CLASS[tornado.class.name] || 0;
      const coreBoost = isViolentTornado ? 1 + SCREEN_SHAKE_CORE_BOOST * coreProximity * coreProximity : 1;
      shakeAmount = Math.max(shakeAmount, proximity * classShake * coreBoost);
    }
  });
  impactShake = Math.max(0, impactShake - dt * 2.5);
  shakeAmount = Math.max(shakeAmount, impactShake);
  cameraShakeOffset.set(0, 0, 0);
  if (shakeAmount > 0) {
    const shake = SCREEN_SHAKE_STRENGTH * Math.min(shakeAmount, 1);
    cameraShakeOffset.set(THREE.MathUtils.randFloatSpread(shake), THREE.MathUtils.randFloatSpread(shake), THREE.MathUtils.randFloatSpread(shake));
  }
  const targetFov = 65 + THREE.MathUtils.clamp(Math.abs(vehicle.velocity) / VEHICLE_TIERS[currentTierIndex].speed, 0, 1) * 8 + impactShake * (firstPerson ? 0.6 : 3);
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-4 * dt));
    camera.updateProjectionMatrix();
  }
  if (firstPerson) {
  const cfg = fpCfg();
  const ac = activeCockpit();
  vehicleStyleGroups[currentTierIndex].visible = false;       // body is hollow, so show only the cockpit
  cockpit.show(ac === cockpit, cfg);
  radarCockpit.show(ac === radarCockpit, cfg);
  ac.update(dt, {
    steer: wheelSteerVisual / 0.55,
    speedFrac: Math.abs(vehicle.velocity) / VEHICLE_TIERS[currentTierIndex].speed,
    throttle: (keys['KeyW'] || keys['ArrowUp'] || virtualInput.forward > 0.1) && engineStarted ? 1 : 0,
    brake: (brakePedalHeld || keys['KeyS'] || keys['ArrowDown'] || keys['ShiftLeft']) ? 1 : 0,
    engine: engineStarted, lights: vehicleLightsOn,
    fuel: fuelSystem.getTierFuel(currentTierIndex) / (VEHICLE_TIERS[currentTierIndex].fuelCapacity || 1),
    health: vehicle.health / vehicle.maxHealth, night: nightFactor,
    engine: engineStarted, lights: vehicleLightsOn,
    wiper: wiperMode,
    wiperAngle,
    crackActive: crack.active,
    deploy: getCurrentDeploymentState(),
    deployAvailable: tivDeploymentButton.style.display !== 'none',
  });
  vehicleGroup.updateMatrixWorld(true);
  _fpEye.set(...cfg.eye).applyMatrix4(vehicleGroup.matrixWorld);
  camera.position.copy(_fpEye).addScaledVector(cameraShakeOffset, 0.08);
  cameraBasePosition.copy(camera.position);
  const yaw = vehicle.heading + cameraYaw;
  const lookPitch = THREE.MathUtils.clamp(0.3 - cameraPitch, -0.8, 0.8);
  _fpLook.set(Math.sin(yaw) * Math.cos(lookPitch), Math.sin(lookPitch), Math.cos(yaw) * Math.cos(lookPitch));
  camera.lookAt(camera.position.x + _fpLook.x * 10, camera.position.y + _fpLook.y * 10, camera.position.z + _fpLook.z * 10);
}
   else {
    camera.position.copy(cameraBasePosition);
    camera.position.add(cameraShakeOffset);
    const shakenGroundY = Math.max(
      terrainHeightAt(camera.position.x, camera.position.z),
      getDrivingSurfaceY(camera.position.x, camera.position.z, vehicle.position.y)
    );
    camera.position.y = Math.max(camera.position.y, shakenGroundY + 1.2);
    camera.lookAt(vehicle.position.x, vehicle.position.y + 1, vehicle.position.z);
  }
}
function updateWindmillLOD(){
  const cameraPosition=vehicleGroup.position;
  const scale=renderDistanceMultiplier;
  const near2=(WINDMILL_LOD_NEAR*scale)**2;
  const mid2=(WINDMILL_LOD_MID*scale)**2;
  const far2=(WINDMILL_LOD_FAR*scale)**2;
  for(const rec of structures){
    if(rec.type!=='windmill'||rec.destroyed)continue;
    const group=rec.object;
    const dx=group.position.x-cameraPosition.x,dz=group.position.z-cameraPosition.z;
    const d2=dx*dx+dz*dz;
    if(d2>far2){group.visible=false;continue;}
    group.visible=true;
    // windmill LOD: hide blades at mid distance, full detail near
    const showBlades=d2<=near2*near2;
    const hub=group.children[2]; // hubGroup
    if(hub){
      for(let i=1;i<hub.children.length;i++) hub.children[i].visible=showBlades; // blades only, skip hub sphere
    }
  }
}
function updateBuildingLOD(){
  const cameraPosition=vehicleGroup.position;
  const ratio=currentMeshRatio();
  for(const structure of structures){
    if(structure.type!=='building'||structure.destroyed)continue;
    const building=structure.object;
    const details=building.userData.lodDetails;
    const farDetails=building.userData.lodFarDetails;
    if(!details&&!farDetails)continue;
    const distanceSq=building.position.distanceToSquared(cameraPosition);
    const showDetails=distanceSq<=(BUILDING_LOD_DISTANCE*renderDistanceMultiplier)**2;
    const showFarDetails=distanceSq<=(BUILDING_LOD_FAR_DISTANCE*renderDistanceMultiplier)**2;
    if(details){
      const lim=Math.ceil(details.length*ratio);
      for(let i=0;i<details.length;i++)details[i].visible=showDetails&&i<lim;
    }
    if(farDetails){
      const lim=Math.ceil(farDetails.length*ratio);
      for(let i=0;i<farDetails.length;i++)farDetails[i].visible=showFarDetails&&i<lim;
    }
  }
}
function updateFarmLOD(){
  const cameraPosition=vehicleGroup.position;
  const scale=renderDistanceMultiplier;
  const ratio=currentMeshRatio();
  for(const plot of FARM_PLOTS){
    const group=plot.group;
    if(!group)continue;
    const dx=group.position.x-cameraPosition.x,dz=group.position.z-cameraPosition.z,distanceSq=dx*dx+dz*dz;
    const cullDistance=(group.userData.lodCullDistance||900)*scale;
    group.visible=distanceSq<=cullDistance*cullDistance;
    if(!group.visible)continue;
    const details=group.userData.lodDetails;
    if(!details?.length)continue;
    const detailDistance=(group.userData.lodDistance||220)*scale;
    const farDistance=(group.userData.lodFarDistance||420)*scale;
    const showDetails=distanceSq<=detailDistance*detailDistance;
    const showFarDetails=distanceSq<=farDistance*farDistance;
    const lim=Math.ceil(details.length*ratio);
    for(let i=0;i<details.length;i++){
      const object=details[i];
      let visible=(showDetails||(!object.isInstancedMesh&&showFarDetails))&&i<lim;
      object.visible=visible;
    }
  }
  for(const list of [FARMSTEADS,WATER_TANKS]){
    for(const feature of list){
      const group=feature.group;
      if(!group)continue;
      if(feature.destroyed)continue;
      const dx=group.position.x-cameraPosition.x,dz=group.position.z-cameraPosition.z;
      const cullDistance=(group.userData.lodCullDistance||800)*scale;
      group.visible=dx*dx+dz*dz<=cullDistance*cullDistance;
    }
  }
}

const speedoEls={needle:document.getElementById("speedoNeedle"),max:document.getElementById("speedMax")};
let speedoLastAngle=null;
function updateSpeedometerNeedle(speed){
  if(!speedoEls.needle)return;
  const max = Number(speedoEls.max?.textContent) || 25;
  const value = Math.max(0,Math.min(Number(speed)||0,max));
  const angle = -60 + (value / max) * 120;
  if(speedoLastAngle===angle)return;
  speedoLastAngle=angle;
  speedoEls.needle.style.transform = `translateX(-50%) rotate(${angle}deg)`;
}

const _radarCache = new Map();
function getRadarDishGroup() {
  let g = _radarCache.get(currentTierIndex);
  if (g === undefined) { g = vehicleStyleGroups[currentTierIndex]?.getObjectByName("radarDishGroup") || null; _radarCache.set(currentTierIndex, g); }
  return g;
}
function snapshotForSave(){
  const savedVehicleStates = {};
  for (let i = 0; i < VEHICLE_TIERS.length; i++) {
    const state = vehicleStates[String(i)];
    const inventory = state.probeInventory.map(unit => ({ ...unit }));
    for (const probe of probeMarkers) {
      if (probe.vehicleTierIndex === i && probe.hp > 0) {
        inventory.push({ id: probe.inventoryId, type: probe.probeType, hp: probe.hp });
      }
    }
    savedVehicleStates[String(i)] = {
      fuel: i === currentTierIndex ? fuelSystem.getTierFuel(i) : state.fuel,
      health: i === currentTierIndex ? vehicle.health : state.health,
      probeInventory: inventory
    };
  }
  const legacyInventory = Object.fromEntries(PROBE_TYPE_IDS.map(type => [
    type,
    inventoryForVehicle().filter(unit => unit.type === type).length + probeMarkers.filter(p => p.vehicleTierIndex === currentTierIndex && p.probeType === type).length
  ]));
  return{
    level:1,
    money:coins,
    unlockedTiers,
    currentTierIndex,
    vehicleHealth:vehicle.health,
    redeemedCodes,
    probeInventory:legacyInventory,
    vehicleStates:savedVehicleStates,
    extra:{ vehicleTierOrderVersion: VEHICLE_TIER_ORDER_VERSION }
  };
}

const devEventSystem = createDevEventSystem({
  scene,
  cloudLayer,
  setRain,
  getRemoteDevEvent: () =>networkSystem.getRemoteDevEvent(),
  audioBasePath: '../audio/',
});

function isDevHudEnabled() {
  if (hasDevVehicleAccess()) return true;
  try {
    return new URLSearchParams(location.search).has('dev') || localStorage.getItem('stormDev') === '1';
  } catch {
    return false;
  }
}
function mountDevControls() {
  if (!devSidebarTab || !devSidebar || !devEf6Button || !devTornadoButtons) return;
  const enabled = isDevHudEnabled();
  document.getElementById('stormHud')?.classList.toggle('no-dev', !enabled);
  devSidebarTab.style.display = enabled ? '' : 'none';
  devSidebar.style.display = enabled ? '' : 'none';
  if (!enabled || devTornadoButtons.childElementCount) return;

  devSidebarTab.addEventListener('click', () => {
    devSidebar.classList.toggle('open');
    devSidebarTab.textContent = devSidebar.classList.contains('open') ? '‹' : '›';
  });
  devEf6Button.addEventListener('click', () => {
    if (!networkSystem.triggerDevEvent('DEVSTORM-EF6-9X4Q')) {
      console.warn('High EF5 event: multiplayer server not connected.');
    }
  });
  TORNADO_CLASSES
    .filter(tornadoClass => tornadoClass.name !== 'EF6')
    .forEach(tornadoClass => {
      const button = document.createElement('button');
      button.className = 'devTornadoButton';
      button.textContent = `SPAWN ${tornadoClass.name}`;
      button.addEventListener('click', () => {
        if (!networkSystem.triggerDevTornado(tornadoClass.name)) {
          console.warn('DEV tornado: multiplayer server not connected.');
        }
      });
      devTornadoButtons.appendChild(button);
    });
}

mountDevControls();

function mountDevGiftPanel(){
  if(document.getElementById('devGiftPanel'))return;
  const sidebar=document.getElementById('devSidebar');
  if(!sidebar)return;

  const panel=document.createElement('div');
  panel.id='devGiftPanel';
  panel.innerHTML=`
    <div class="devColumnTitle" style="margin-top:16px;">DEV VEHICLE ACCESS</div>
    <input id="devGiftUserId" type="text" placeholder="Enter Player User ID" autocomplete="off">
    <button id="devGiftButton">GRANT ACCESS</button>
    <div id="devGiftStatus"></div>
  `;

  const input=panel.querySelector('#devGiftUserId');
  const button=panel.querySelector('#devGiftButton');
  const status=panel.querySelector('#devGiftStatus');

  Object.assign(panel.style,{
    marginTop:'14px',
    paddingTop:'14px',
    borderTop:'1px solid rgba(255,105,255,.2)'
  });

  Object.assign(input.style,{
    width:'100%',
    boxSizing:'border-box',
    padding:'9px',
    marginBottom:'7px',
    borderRadius:'6px',
    border:'1px solid rgba(255,105,255,.2)',
    background:'rgba(255,255,255,.05)',
    color:'#fff',
    outline:'none'
  });

  Object.assign(button.style,{
    width:'100%',
    padding:'9px',
    borderRadius:'6px',
    border:'1px solid rgba(255,105,255,.3)',
    cursor:'pointer',
    fontWeight:'900',
    background:'linear-gradient(90deg,#ff4fd8,#8c6cff)',
    color:'#fff'
  });

  Object.assign(status.style,{
    fontSize:'10px',
    marginTop:'7px',
    opacity:'.75',
    lineHeight:'1.4'
  });

  button.onclick=async()=>{
    const targetUserId=input.value.trim();

    if(!targetUserId){
      status.textContent='Enter a Player User ID.';
      return;
    }

    status.textContent='Granting vehicle access...';
    button.disabled=true;

    try{
      const result = await grantDevFriendToPlayer(targetUserId);
      if(result.alreadyUnlocked){
        status.textContent='⚠️ This player already has access.';
      }else{
        status.textContent='✅ Vehicle access granted.';
        input.value='';
      }
    }catch(error){
      console.error(error);
      status.textContent = error.status === 404 ? '❌ Player not found.' : `❌ ${error.message}`;    
    }finally{
      button.disabled=false;
    }
  };

  sidebar.appendChild(panel);
}
if (DEV_UID_ALLOWLIST.includes(userId)) mountDevGiftPanel();
// ---------- adaptive resolution + frame cap ----------
const PR_STEPS = IS_MOBILE ? [1, 1.25, 1.5, 2] : [0.6, 0.75, 1, 1.25, 1.5, 2];
let frameInterval = IS_MOBILE ? 1000 / 60 : (frameCap ? 1000 / frameCap : 0);   // ms between rendered frames (0 = vsync)
let lastFrameTime = 0;
const adaptive = { on: true, warm: 4, sum: 0, frames: 0, good: 0, needGood: 3, level: -1 };
function basePixelRatio() {
  const preset = qualityPreset();
  const dpr = window.devicePixelRatio || 1;
  const cap = IS_MOBILE
    ? ({ low: 1.25, mid: 2, high: 2.5, ultra: 3 }[graphicsQuality] ?? 2)
    : preset.maxPixelRatio;
  const detailScale = IS_MOBILE ? 1 : ({ 0: 0.7, 1: 0.85, 2: 1, 3: 1 }[effectiveDetail()] ?? 1);
  return Math.min(dpr, cap) * detailScale;
}
function setRenderScale(pr) {
  adaptivePR = pr;
  const p = Math.min(basePixelRatio(), pr);
  renderer.setPixelRatio(p);
  updateFxaa();
  composer.setPixelRatio(p);
  composer.setSize(window.innerWidth, window.innerHeight);
}
function adaptiveTick(rawDt) {
  if (!adaptive.on || rawDt > (IS_MOBILE ? 0.5 : 0.1)) return;   // ignore tab-switch gaps (and, on desktop, one-off hitches)
  if (!IS_MOBILE && (graphicsQuality === 'high' || graphicsQuality === 'ultra')) {
    // The player picked a high-quality preset: never trade resolution for speed there.
    if (adaptivePR !== Infinity) { adaptive.level = -1; adaptive.needGood = 3; setRenderScale(Infinity); }
    adaptive.sum = 0; adaptive.frames = 0;
    return;
  }
  if (adaptive.warm > 0) { adaptive.warm -= rawDt; return; }
  adaptive.sum += rawDt; adaptive.frames++;
  if (adaptive.sum < 2) return;                      // evaluate every 2 s
  const avg = adaptive.sum / adaptive.frames * 1000;
  adaptive.sum = 0; adaptive.frames = 0;
  if (!IS_MOBILE) shadowRefreshInterval = avg > 24 ? 1 / 20 : avg > 18.5 ? 1 / 30 : 1 / 45;   // shadow pass is a second scene render
  const base = basePixelRatio();
  const steps = PR_STEPS.filter(s => s < base - 1e-6);
  steps.push(base);
  if (adaptive.level < 0 || adaptive.level >= steps.length) adaptive.level = steps.length - 1;
  const budget = frameInterval > 25 ? 33.3 : 16.7;
  if (avg > budget * 1.25) {
    adaptive.good = 0;
    if (IS_MOBILE && frameInterval < 25) frameInterval = 1000 / 30;      // mobile 1st: cap at 30 fps
    else if (adaptive.level > 0) {                                        // lower res
      setRenderScale(steps[--adaptive.level]);
      if (!IS_MOBILE) adaptive.needGood = Math.min(adaptive.needGood * 2, 30);   // desktop: climb back slowly, no resize ping-pong
    }
  }
  else if (avg < budget * 1.1) {                   // headroom: climb back slowly
    if (++adaptive.good >= adaptive.needGood && adaptive.level < steps.length - 1) { adaptive.good = 0; setRenderScale(steps[++adaptive.level]); }
  } else adaptive.good = 0;
}
try {   // shows in the console which GPU the browser really picked (hybrid laptops often fall back to the integrated one)
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  console.info('[gpu]', gpu);
  if (!IS_MOBILE && /intel|uhd|iris|basic render|swiftshader|llvmpipe/i.test(gpu))
    console.warn('[gpu] The game is running on a weak or software GPU. Set the browser to "High performance" in Windows Settings > System > Display > Graphics.');
} catch {}
const _cloudCells = [];
let mirrorFrameMs = 16;
// ---------- vehicle effects level: tyre trails, spray, smoke, dust, grass tracks (visual only) ----------
let vehicleFxDt = 0, vehicleFxSkip = false;
function vehicleFxTick(dt) {
  if (vehicleFx === 'off') return;
  if (vehicleFx === 'low') {                       // half rate, with the skipped time carried over
    vehicleFxDt += dt;
    vehicleFxSkip = !vehicleFxSkip;
    if (vehicleFxSkip) return;
    dt = vehicleFxDt; vehicleFxDt = 0;
  }
  updateTireWaterSpray(dt);
  updateTireTrails(dt);
  updateVehicleSmoke(dt);
  updateTireSmoke(dt);
  updateWheelDust(dt);
  stampGrassTracks();
}
function setVehicleFxLevel(level) {
  vehicleFx = level;
  if (level !== 'off') return;
  for (const p of vehicleSmokeParticles) { scene.remove(p.mesh); p.mesh.material.dispose(); }
  vehicleSmokeParticles.length = 0;
  tireWaterDropMesh.visible = false;
}
const perf = createPerfMonitor({
  renderer,
  scene,
  getContextInfo: () => ({
    quality: graphicsQuality,
    adaptivePixelRatio: typeof adaptivePR === 'number' ? adaptivePR.toFixed(2) : adaptivePR,
    frameCapMs: frameInterval,
    bloom: bloomPass.enabled, shadows: renderer.shadowMap.enabled,
    firstPerson,
  }),
});
// ---------- pooled spot lights only exist in the shaders when they are needed ----------
// Every visible light is evaluated for every lit pixel even at intensity 0. The 8 street-lamp and 4 beacon spots
// do nothing in clear daylight, so they are taken out of the shaders then. Only two light layouts ever exist
// and warmGraphics() compiles both, so switching is a program lookup, not a compile.
let poolLightsActive = true;
function setPoolLightsActive(on) {
  if (on === poolLightsActive) return;
  poolLightsActive = on;
  for (const spot of streetLampLightPool) spot.visible = on;
  for (const spot of rotatingBeaconSpots) spot.visible = on;
}
function updatePoolLightGate() {
  if (shaderRebuilding) return;             // rebuildShaderPrograms() owns the light layout while it compiles both
  const dark = nightFactor > 0.02 || supFog > 0.35 || rainAmount > 0.45;
  const bright = nightFactor < 0.005 && supFog < 0.25 && rainAmount < 0.3;
  if (dark) setPoolLightsActive(true);
  else if (bright) setPoolLightsActive(false);
}
function animate() {
  const now = performance.now();
  requestAnimationFrame(animate);
  if (frameInterval) {
    const elapsed = now - lastFrameTime;
    if (elapsed < frameInterval - 1) return;
    // keep the pacing locked to the cap instead of drifting, so 60 fps really is 60 fps
    lastFrameTime = elapsed >= frameInterval ? now - (elapsed % frameInterval) : now;
  } else lastFrameTime = now;
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  adaptiveTick(rawDt);
  perf.begin(rawDt * 1000);
  updatePoolLightGate();

  // ---- tower beacons ----
  for (const beacon of towerBeacons) {
    const pulse = Math.max(0, Math.sin(clock.elapsedTime * Math.PI * 2 * 0.8 + beacon.userData.twinklePhase));
    beacon.material.emissiveIntensity = 0.15 + 3.5 * pulse ** 10;
  }

  // ---- vehicle rotating beacons + spotlights ----
  pruneBeacons(dt);
  for (const rotor of rotatingBeaconRotors) rotor.rotation.y += dt * 8;
  let activeBeaconIndex = 0;
  for (const source of rotatingBeaconSources) {
    let node = source.beacon, visible = true;
    while (node && node !== vehicleGroup) {
      if (!node.visible) { visible = false; break; }
      node = node.parent;
    }
    if (!visible || node !== vehicleGroup || !vehicleLightsOn) continue;
    const spot = rotatingBeaconSpots[activeBeaconIndex++];
    if (!spot) continue;
    source.rotor.updateWorldMatrix(true, false);
    source.rotor.getWorldPosition(spot.position);
    const beamDirection = source.rotor.getWorldDirection(rotatingBeaconDirection);
    spot.target.position.copy(spot.position).addScaledVector(beamDirection, 65);
    spot.target.position.y -= 18;
    spot.intensity = 105;
  }
  for (let i = activeBeaconIndex; i < rotatingBeaconSpots.length; i++) rotatingBeaconSpots[i].intensity = 0;

  // ---- vehicle lamp state ----
  const beaconPhase = (clock.elapsedTime * 1.4) % 1;
  const redBeaconPulse = vehicleLightsOn && beaconPhase < 0.22 ? 1 : 0;
  const amberBeaconPulse = vehicleLightsOn && beaconPhase >= 0.3 && beaconPhase < 0.52 ? 1 : 0;
  const brakeLightsOn = keys['KeyS'] || keys['KeyB'];
  const tailReflectionStrength = THREE.MathUtils.clamp((wetUniforms.uWet.value - 0.04) / 0.35, 0, 1);
  tailReflectionMaterial.opacity = 0.42 * tailReflectionStrength * (brakeLightsOn ? 1 : 0.38);
  for (const reflection of tailReflections) reflection.visible = tailReflectionStrength > 0.02 && (vehicleLightsOn || brakeLightsOn);
  for (const material of vehicleTailLightMaterials)
    material.emissiveIntensity = brakeLightsOn ? material.userData.vehicleTailBaseIntensity : 0;
  for (const object of vehicleLightBeams) object.visible = vehicleLightsOn;
  for (const object of vehicleWarningRotators) object.rotation.y += dt * 8;
  for (const material of vehicleLampLensMaterials)
    material.emissiveIntensity = vehicleLightsOn ? material.userData.vehicleLampBaseIntensity : 0;
  for (const material of vehicleLampReflectorMaterials)
    material.color.setHex(vehicleLightsOn ? 0xffe3a1 : 0x22170a);
  for (const material of emergencyBeaconMaterials) {
    const pulse = material.userData.beaconColor === 'red' ? redBeaconPulse : amberBeaconPulse;
    material.emissiveIntensity = material.userData.beaconBaseIntensity * pulse;
  }

  perf.mark('lights');
  // ---- passive deployment income: one timer for every deployable tier (incl. DIV) ----
  // The server decides whether this tier/range actually pays; the client just pings once per second.
  if (getCurrentDeploymentState() === 'deployed') {
    passiveIncomeTimer += dt;
    if (passiveIncomeTimer >= 1.0) {
      passiveIncomeTimer -= Math.floor(passiveIncomeTimer);
      networkSystem.requestDeploymentIncome();
    }
  } else passiveIncomeTimer = 0;

  // ---- radar dish spin while deployed ----
  const radar = getRadarDishGroup();
  if (radar && (currentTierIndex === VEHICLE_TIER_INDEX.DOW6 || currentTierIndex === RAX_TIER_INDEX) && chaserDeploymentState === 'deployed')
    radar.rotation.y += dt * 1.8;

  // ---- deployments ----
  updateTIVDeployment(dt);
  updateAIVDeployment(dt);
  updateChaserDeployment(dt);
  updateDevDeployment(dt);
  updateTitusDeployment(dt);
  updateDom2Deployment(dt);
  updateDom1Deployment(dt);
  updateDom3Deployment(dt);
  updateTADeployment(dt);
  updateTIVDeploymentButton();
  const deployAudioNow = getCurrentDeploymentState();
  if (deployAudioNow !== _prevDeployAudioState) {
    const dur = currentTierIndex === VEHICLE_TIER_INDEX.AIV ? AIV_DEPLOY_TIME : DEV_DEPLOY_TIME;
    if (deployAudioNow === 'deploying') playDeploySound(dur, false);
    else if (deployAudioNow === 'retracting') playDeploySound(dur, true);
    _prevDeployAudioState = deployAudioNow;
  }
  updateDom3Rigs(dt);
  updateDom2Rigs(dt);
  updateDom1Rigs(dt);
  updateTitus(dt);

  perf.mark('deployments');
  // ---- network / events / vehicle ----
  networkSystem.update(dt);
  devEventSystem.update(dt);
  stormRadar.setOverloaded(devEventSystem.getState() === 'active');
  updateDevInterceptorRainbow(dt);
  repairSystem.update(dt);
  groundCover.update(dt);
  updateVehicle(dt);
  updateWindshieldCrack(dt);
  fuelSystem.update(dt);
  updateRoadTireSuspension(dt);
  vehicleFxTick(dt);
  updateScreechAudio(dt);

  perf.mark('vehicle+fx');
  // ---- world ----
  updateTornado(dt);
  updateWindmills(dt);
  updateTA(dt);
  if (LAB_DISH_YAW) LAB_DISH_YAW.rotation.y += dt * 0.25;
  updateStructures(dt);
  farmDestruction.update(dt);
  houseDestruction.update(dt);
  lodTimer += dt;
  if (lodTimer >= (IS_MOBILE ? 0.35 : 0.1)) { lodTimer = 0; updateBuildingLOD(); updateFarmLOD(); updateWindmillLOD(); }
  furniture.update(dt);
  updateStreetLamps(dt);
  updateStreetLampGroundLighting(dt);
  updateLargeDebris(dt);

  perf.mark('world');
  // ---- weather / sky ----
  syncServerWeather();
  updateRain(dt);
  updateSplashes(dt);
  if (rainDropsEnabled) windowDrops.update(dt, getWindowRainIntensity());
  const ds = getTornadoDustState();
  if (windDustEnabled) windDust.update(dt, ds.intensity, ds.wind, hpTornadoFog); else windDust.update(dt, 0, ds.wind, 0);
  updateDayNightCycle(dt);
  updateStarTwinkle(clock.elapsedTime);
  updateWeather(dt);
  skyEnvTimer += dt;
  if (wetEnvTarget && skyEnvTimer > (IS_MOBILE ? 15 : 2)) { skyEnvTimer = 0; refreshSkyEnvironment(); }
  updateWindAudio(dt);
  vegetation.update(dt);
  updateProbes(dt);
  syncServerTornadoes(dt);

  perf.mark('weather+sky');
  // ---- clouds ----
  const activeStormCells = localStorm.getCells();
  const cellMergeGhosts = cellMergeTracker.update(dt, activeStormCells);
  _cloudCells.length = 0;
  for (let i = 0; i < activeStormCells.length; i++) _cloudCells.push(activeStormCells[i]);
  for (let i = 0; i < cellMergeGhosts.length; i++) _cloudCells.push(cellMergeGhosts[i]);
  cellCloudRig.update(
    dt,
    _cloudCells,
    THREE.MathUtils.lerp(1, 0.12, nightFactor) + lightningFlash * 0.8
  );
  ambientClouds.update(dt, activeStormCells);
  remotePlayerRenderer.update(networkSystem.remotePlayers);
  remoteProbeRenderer.update(networkSystem.remoteProbes);

  perf.mark('clouds+remote');
  // ---- UI ----
  uiUpdateAccumulator += dt;
  if (uiUpdateAccumulator >= (IS_MOBILE ? UI_UPDATE_INTERVAL : 1 / hudRate)) {
    uiUpdateAccumulator = 0;
    updateHUD();
    updateMinimap();
  }
  radarUpdateAccumulator += dt;
  const radarStep = (IS_MOBILE || stormRadar.isOpen() || (firstPerson && activeCockpit() === radarCockpit)) ? RADAR_UPDATE_INTERVAL : 1 / radarRate;
  if (radarUpdateAccumulator >= radarStep) {
    const radarDt = radarUpdateAccumulator;
    radarUpdateAccumulator %= radarStep;
    stormRadar.update(radarDt);
  }

  perf.mark('hud+radar');
  updateCamera(dt);
  perf.mark('camera');
  if (firstPerson) {
    // Spend the mirror's extra scene render only when there is headroom: every frame when fast,
    // every 2nd / 3rd frame when the game is already struggling.
    mirrorFrameMs += (Math.min(rawDt * 1000, 100) - mirrorFrameMs) * 0.1;
    const mirrorEvery = mirrorMode === 'off' ? 0 : mirrorMode === 'low' ? 3 : IS_MOBILE ? 3 : mirrorFrameMs < 14 ? 1 : mirrorFrameMs < 24 ? 2 : 3;   // 0 = mirror off
    groundCover.setMirrorPass?.(true);
    cloudHalfRes.withoutQuad(() => activeCockpit().renderMirror(renderer, scene, vehicleGroup, mirrorEvery));
    groundCover.setMirrorPass?.(false);
  }
  perf.mark('mirror');
  if (renderer.shadowMap.enabled) {
    shadowRefreshTimer += dt;
    if (shadowRefreshTimer >= shadowRefreshInterval) {
      shadowRefreshTimer %= shadowRefreshInterval;
      shadowLOD.update(vehicle.position.x, vehicle.position.z);
      renderer.shadowMap.needsUpdate = true;
    }
  }
  gradePass.uniforms.uNight.value = nightFactor;
  gradePass.uniforms.uStorm.value = Math.max(supFog, rainAmount * 0.6);
  gradePass.uniforms.uWarm.value = enhancedTwilight * (1 - nightFactor);
  // Apply the editable, weather-independent screen fog level.
  gradePass.uniforms.uFog.value = THREE.MathUtils.clamp(window.baseFogLevel ?? 0.12, 0, 1);
  perf.mark('post setup');
  if (!garageOpen && !settingsOpen) { perf.gpuBegin(); cloudHalfRes.render(); composer.render(); perf.gpuEnd(); }
  perf.mark('render submit');
  perf.end(rawDt * 1000);
  if (!gameReady) {
    gameReady = true;
    document.body.removeAttribute('aria-busy');
    gameLoadingScreen?.classList.add('is-hidden');
    if (gameLoadingFactTimer !== null) window.clearInterval(gameLoadingFactTimer);
    window.setTimeout(() => {
      if (!networkSystem.isConnected() && tornadoes.length === 0) createTornado();
    }, 2000);
  }
}
async function warmGraphics() {
  const audioWas = audioUnlocked;
  const rainWas = rainGroup.visible;
  const vehicleVisibility = [];
  const temporaryTornadoes = [];
  const extras = [];
  audioUnlocked = false;
  try {
    let appearanceIndex = 0;
    for (const appearanceType of TORNADO_APPEARANCE_TYPES) {
      appearanceIndex++;
      await yieldLoadingFrame(`Preparing storm visuals ${appearanceIndex} of ${TORNADO_APPEARANCE_TYPES.length}...`);
      temporaryTornadoes.push(createTornado(vehicle.position, TORNADO_CLASSES[2], null, {
        id: `warm-${appearanceType}`,
        x: vehicle.position.x,
        z: vehicle.position.z,
        dirX: 1,
        dirZ: 0,
        spinDirection: 1,
        speed: 0,
        appearanceType
      }));
    }

    const addExtra = object => { scene.add(object); extras.push(object); return object; };
    const smoke = addExtra(new THREE.Sprite(new THREE.SpriteMaterial({
      map: vehicleSmokeTexture, transparent: true, depthWrite: false
    })));
    smoke.position.copy(vehicle.position);
    const basic = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.1),
      new THREE.MeshBasicMaterial({ transparent: true, depthTest: false })
    );
    basic.position.copy(vehicle.position);
    addExtra(basic);
    const standard = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 1 })
    );
    standard.position.copy(vehicle.position);
    standard.castShadow = true;
    addExtra(standard);

    rainGroup.visible = true;
    // Force EVERYTHING visible for the warm-up, not just the vehicle. renderer.compileAsync() and the draw below
    // both skip invisible objects, so anything the game keeps hidden at load (far-LOD swaps, the first-person
    // cockpit, damage stages, other vehicle tiers) was never compiled or uploaded and caused a freeze the first
    // time it appeared. Lights are skipped on purpose: their visibility decides the shader light layout, and the
    // pool-light on/off layouts are handled explicitly below. Original visibility is restored in `finally`.
    scene.traverse(object => {
      if (object.isLight) return;
      vehicleVisibility.push([object, object.visible]);
      object.visible = true;
    });
    primeWetEnv();
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    // Shader programs are keyed on the render target they are built for. The game draws into the composer's
    // half-float target (linear output, no tone mapping), so compiling against the canvas builds variants that
    // are never used and leaves the real ones to compile in the middle of play.
    const compileForComposer = async () => {
      const previousTarget = renderer.getRenderTarget();
      renderer.setRenderTarget(composer.renderTarget1);
      try { await renderer.compileAsync(scene, camera); }
      finally { renderer.setRenderTarget(previousTarget); }
    };
    // Both light layouts (pool spots on / off) are compiled here so switching between them later is free.
    setPoolLightsActive(true);
    await compileForComposer();
    setPoolLightsActive(false);
    await compileForComposer();
    renderer.shadowMap.needsUpdate = true;
    // Draw every visible object once, ignoring the camera frustum, so geometry, textures and instance buffers
    // are uploaded to the GPU now rather than the first time something comes into view.
    const wasCulled = [];
    scene.traverse(object => {
      if (object.frustumCulled && (object.isMesh || object.isPoints || object.isLine || object.isSprite)) {
        object.frustumCulled = false;
        wasCulled.push(object);
      }
    });
    try { composer.render(); }
    finally { for (const object of wasCulled) object.frustumCulled = true; }
    updatePoolLightGate();
  } finally {
    audioUnlocked = audioWas;
    for (const [object, visible] of vehicleVisibility) object.visible = visible;
    rainGroup.visible = rainWas;
    for (const tornado of temporaryTornadoes) {
      tornado.group.traverse(object => {
        if (!object.material) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        keepAlive.push(...materials);
      });
      scene.remove(tornado.group);
    }
    for (const object of extras) {
      if (object.material) keepAlive.push(object.material);
      scene.remove(object);
    }
    if (temporaryTornadoes.length) {
      const temporarySet = new Set(temporaryTornadoes);
      for (let i = tornadoes.length - 1; i >= 0; i--) {
        if (temporarySet.has(tornadoes[i])) tornadoes.splice(i, 1);
      }
    }
  }
}
const UI_UPDATE_INTERVAL = IS_MOBILE ? 1 / 20 : 1 / 30;
let uiUpdateAccumulator = 0;
const RADAR_UPDATE_INTERVAL = IS_MOBILE ? 1 / 12 : 1 / 30;
let radarUpdateAccumulator = 0;
releasePlayerSaveApply();
try { await playerLoadPromise; }
catch (e) { console.error(e); gameLoadingMessage.textContent = 'Setup error. Check the console.'; }
if (playerSaveLoaded) {
  gameLoadingMessage.textContent = 'Preparing the graphics...';
  try {
    vegetation.update(0);
    await warmGraphics();
    graphicsWarmed = true;
    shaderStateKeyApplied = shaderStateKey();
    await yieldLoadingFrame('Preparing the garage...');
    await garage.prewarm();                    // second WebGL context + first preview, so the first GARAGE click does not stall
  } catch (error) {
    console.error('Could not prepare game graphics:', error);
    gameLoadingMessage.textContent = 'Graphics setup failed. Please refresh to try again.';
    throw error;
  }
  animate();
}
