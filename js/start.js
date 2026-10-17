import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildTIV, createTIVDeploymentArmor, deployTIVArmor, tiv2LampMaterials } from './vehicles/TIV2.js';
import { loginPlayer, claimUsername } from './api.js';

const $ = id => document.getElementById(id), PI = Math.PI, rf = THREE.MathUtils.randFloat;
const rng = s => () => (s = s * 16807 % 2147483647) / 2147483647;
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _1 = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
const M = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _1);

// ---------------------------------------------------------------- scene / renderer
const host = $('startCanvas'), scene = new THREE.Scene(), BG = new THREE.Color(0x101923), BGF = new THREE.Color(0x4a5f7a);
scene.background = BG.clone(); scene.fog = new THREE.FogExp2(0x101923, 0.012);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; host.appendChild(renderer.domElement);
const hemi = new THREE.HemisphereLight(0x8ca6bd, 0x080b10, 1.1); scene.add(hemi);
const moon = new THREE.DirectionalLight(0xb7c8dc, 2.2); moon.position.set(-20, 35, 15); moon.target.position.set(0, 0, -20);
Object.assign(moon.shadow.camera, { left: -40, right: 40, top: 70, bottom: -70, near: 1, far: 120 }); moon.shadow.mapSize.set(2048, 2048); moon.shadow.normalBias = .02; moon.castShadow = true;
scene.add(moon, moon.target); moon.shadow.camera.updateProjectionMatrix();

// ---------------------------------------------------------------- helpers: textures, materials, batcher
const ctex = (w, h, draw, rep = true, rx = 1, ry = 1) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); } return t;
};
const speckle = (g, w, h, n, a) => { for (let i = 0; i < n; i++) { const v = Math.random() * 255 | 0; g.fillStyle = `rgba(${v},${v},${v},${Math.random() * a})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); } };
const mt = (c, m = .3, r = .7) => new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: r });
const glow = new THREE.MeshBasicMaterial({ color: 0xffd89a });
const K = { pole: mt(0x6d757b, .8, .4), dark: mt(0x1b1f23, .5, .5), steel: mt(0x7d858b, .8, .4), galv: mt(0xb2b9be, .85, .32), wood: mt(0x5b4630, 0, .9), ceramic: mt(0x7a4a2e, .2, .4),
  bark: mt(0x3a2a1c, 0, 1), tree: mt(0x1d3a2a, 0, .9), barn: mt(0x7a2a22, .1, .8), roof: mt(0x4f565c, .3, .6), silver: mt(0xc9ced1, .9, .28), hay: mt(0xb59a4a, 0, 1), glow };
const signMat = (a, b, bg, fg) => new THREE.MeshStandardMaterial({ roughness: .5, emissive: 0x222222, map: ctex(512, 256, (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(12, 12, w - 24, h - 24);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 54px Arial Narrow,Arial'; g.fillText(a, w / 2, b ? h * .38 : h / 2);
  g.font = '36px Arial Narrow,Arial'; g.fillText(b, w / 2, h * .70); }, false) });
const SIGNS = [['TORNADO WARNING', 'TAKE SHELTER NOW', '#a8231f', '#fff'], ['MERIDIAN 12 MI', 'STORM CHASER ROUTE', '#1d5a3a', '#fff'], ['SPEED LIMIT 55', '', '#e9ebea', '#111']].map(s => signMat(...s));

const batch = parent => {   // merge by material -> few draw calls (same idea as industrial.js createBatcher)
  const m = new Map(), k = {}, push = (g, mat) => { (m.get(mat) || m.set(mat, []).get(mat)).push(g.index ? g.toNonIndexed() : g); return k; };
  k.add = (g, mat, x = 0, y = 0, z = 0, rx, ry, rz) => push(g.applyMatrix4(M(x, y, z, rx, ry, rz)), mat);
  k.box = (w, h, d, mat, ...p) => k.add(new THREE.BoxGeometry(w, h, d), mat, ...p);
  k.cyl = (rt, rb, h, mat, x, y, z, s = 10, ...r) => k.add(new THREE.CylinderGeometry(rt, rb, h, s), mat, x, y, z, ...r);
  k.bar = (a, b, r, mat, s = 5) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length(), g = new THREE.CylinderGeometry(r, r, l, s);
    return push(g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), _1)), mat);
  };
  k.flush = () => { m.forEach((a, mat) => { const me = new THREE.Mesh(mergeGeometries(a), mat); me.castShadow = me.receiveShadow = true; parent.add(me); }); m.clear(); return k; };
  return k;
};

// ---------------------------------------------------------------- road, ground, scrolling roadside segments
const TILE = 14, ROAD_SPEED = 35;
const roadTex = ctex(256, 256, (g, w, h) => {
  g.fillStyle = '#2a2e33'; g.fillRect(0, 0, w, h); speckle(g, w, h, 2500, .1);
  g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(w * .22, 0, 30, h); g.fillRect(w * .7, 0, 30, h);
  g.fillStyle = '#d5d8da'; g.fillRect(10, 0, 5, h); g.fillRect(w - 15, 0, 5, h);
  g.fillStyle = '#e6c84a'; g.fillRect(w / 2 - 3, 0, 6, h * .4);
}, true, 1, 300 / TILE);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 500), new THREE.MeshStandardMaterial({ roughness: 1, map: ctex(128, 128, (g, w, h) => { g.fillStyle = '#1b2a1c'; g.fillRect(0, 0, w, h); speckle(g, w, h, 1800, .12); }, true, 60, 50) }));
ground.rotation.x = -PI / 2; ground.position.z = -100; ground.receiveShadow = true; scene.add(ground);
const road = new THREE.Mesh(new THREE.PlaneGeometry(14, 300), new THREE.MeshStandardMaterial({ map: roadTex, roughness: .55, metalness: .1 }));
road.rotation.x = -PI / 2; road.position.set(0, .02, -100); road.receiveShadow = true; scene.add(road);
for (const s of [-1, 1]) { const sh = new THREE.Mesh(new THREE.PlaneGeometry(3, 300), mt(0x3a3a35, 0, 1)); sh.rotation.x = -PI / 2; sh.position.set(s * 8.5, .015, -100); sh.receiveShadow = true; scene.add(sh); }

const poolM = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .55, fog: false,
  map: ctex(64, 64, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(255,200,120,.9)'); r.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); }, false) });
const poolG = new THREE.PlaneGeometry(11, 11), L = 96, NSEG = 3, segs = [];
const tri = new THREE.Shape(); tri.moveTo(0, 0); tri.lineTo(10, 0); tri.lineTo(5, 2.6); tri.closePath();

function segment(i) {   // L-metre slice of roadside: lamps, guard rail, power line, signs, trees, farm
  const g = new THREE.Group(), b = batch(g), r = rng(97 + i * 31), P = (a, c) => a + (c - a) * r();
  for (const z of [-32, 0, 32]) {
    b.cyl(.09, .16, 9, K.pole, 11, 4.5, z, 8).bar([11, 9, z], [8.2, 9.4, z], .05, K.pole).box(1, .18, .5, K.dark, 7.8, 9.4, z).box(.9, .04, .4, glow, 7.8, 9.28, z);
    const p = new THREE.Mesh(poolG, poolM); p.rotation.x = -PI / 2; p.position.set(5.5, .06, z); g.add(p);
  }
  for (let z = -48; z < 48; z += 4) b.box(.1, .9, .1, K.steel, -8.6, .45, z);
  b.box(.08, .32, L, K.galv, -8.5, .75, 0).box(.08, .08, L, K.galv, -8.5, .97, 0);
  for (const z of [-48, 0]) {
    b.cyl(.12, .18, 11, K.wood, -15, 5.5, z, 8).box(4, .16, .16, K.wood, -15, 10.4, z);
    for (const dx of [-1.7, 0, 1.7]) {
      b.cyl(.05, .05, .35, K.ceramic, -15 + dx, 10.7, z, 6);
      const pt = t => [-15 + dx, 10.9 - 6.4 * t * (1 - t), z + 48 * t];
      for (let k = 0; k < 8; k++) b.bar(pt(k / 8), pt((k + 1) / 8), .015, K.dark, 3);
    }
  }
  const farm = i % 2 === 0;
  for (let k = 0; k < 12; k++) {
    const x = (r() < .5 ? -1 : 1) * P(20, 70), z = P(-48, 48), s = P(.8, 1.5);
    if (farm && Math.abs(x + 34) < 14 && Math.abs(z + 10) < 16) continue;
    b.cyl(.2 * s, .3 * s, 2 * s, K.bark, x, s, z, 6).add(new THREE.ConeGeometry(2.2 * s, 5 * s, 7), K.tree, x, 4 * s, z).add(new THREE.ConeGeometry(1.6 * s, 4 * s, 7), K.tree, x, 6.2 * s, z);
  }
  for (let z = -48; z < 48; z += 6) b.box(.1, 1.2, .1, K.wood, -20, .6, z);
  b.box(.05, .05, L, K.wood, -20, 1.0, 0).box(.05, .05, L, K.wood, -20, .55, 0);
  if (farm) {
    const fx = -34, fz = -10;
    b.box(10, 5, 13, K.barn, fx, 2.5, fz).box(6.2, .3, 14, K.roof, fx - 2.7, 6.0, fz, 0, 0, .5).box(6.2, .3, 14, K.roof, fx + 2.7, 6.0, fz, 0, 0, -.5);
    for (const s of [-1, 1]) b.add(new THREE.ExtrudeGeometry(tri, { depth: .2, bevelEnabled: false }), K.barn, fx - 5, 5, fz + s * 6.4);
    b.box(3, 3.4, .1, K.dark, fx, 1.7, fz + 6.55).box(.8, .8, .1, glow, fx + 3.4, 3.5, fz + 6.56).box(.12, 3.4, .12, K.galv, fx - 1.5, 1.7, fz + 6.6).box(.12, 3.4, .12, K.galv, fx + 1.5, 1.7, fz + 6.6);
    for (const d of [-1, 1]) b.cyl(1.8, 1.8, 12, K.silver, fx + 9, 6, fz + d * 4, 16).add(new THREE.SphereGeometry(1.8, 12, 6, 0, PI * 2, 0, PI / 2), K.silver, fx + 9, 12, fz + d * 4);
    for (let k = 0; k < 4; k++) b.cyl(.8, .8, 1.2, K.hay, fx - 8 + k * 2, .8, fz + 9, 10, 0, 0, PI / 2);
  }
  b.box(.12, 5, .12, K.steel, 10.4, 2.5, -16).box(.12, 5, .12, K.steel, 12.6, 2.5, -16).flush();
  const s = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), SIGNS[i % 3]); s.position.set(11.5, 4.4, -15.9); g.add(s);
  g.position.z = 48 - i * L; scene.add(g); segs.push(g);
}
for (let i = 0; i < NSEG; i++) segment(i);

// ---------------------------------------------------------------- rain + lightning bolt
const RN = 2500, rp = new Float32Array(RN * 6);
for (let i = 0; i < RN; i++) { const x = rf(-40, 40), y = rf(0, 40), z = rf(-120, 20); rp.set([x, y, z, x + .1, y + 1.2, z - .3], i * 6); }
const rainGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(rp, 3));
scene.add(new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x9fb7cc, transparent: true, opacity: .35 })));
const bolt = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3)), new THREE.LineBasicMaterial({ color: 0xcfe6ff, fog: false }));
bolt.frustumCulled = false; bolt.visible = false; scene.add(bolt);
const lightning = new THREE.PointLight(0xaedcff, 0, 250); scene.add(lightning);
let flash = 0, dbl = false, nextStrike = rf(2, 4);
const strike = () => {
  let x = rf(-20, 50); const p = bolt.geometry.attributes.position;
  for (let k = 0; k < 16; k++) { p.setXYZ(k, x, 60 - k * 4, -85 + rf(-3, 3)); x += rf(-4, 4); }
  p.needsUpdate = true; flash = 1; dbl = Math.random() < .5; lightning.position.set(x, 30, -60);
};

// ---------------------------------------------------------------- tornado (funnel shader, cloud shells, debris, dust)
const NOISE = `float twHash3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float twValueNoise(vec3 p){vec3 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
float a=twHash3(i),b=twHash3(i+vec3(1,0,0)),c=twHash3(i+vec3(0,1,0)),d=twHash3(i+vec3(1,1,0)),e=twHash3(i+vec3(0,0,1)),f1=twHash3(i+vec3(1,0,1)),g=twHash3(i+vec3(0,1,1)),h=twHash3(i+vec3(1,1,1));
return mix(mix(mix(a,b,u.x),mix(c,d,u.x),u.y),mix(mix(e,f1,u.x),mix(g,h,u.x),u.y),u.z)*2.-1.;}
float twFbm(vec3 p,int o){float a=.5,fr=1.,s=0.,n=0.;for(int i=0;i<6;i++){if(i>=o)break;s+=twValueNoise(p*fr)*a;n+=a;a*=.5;fr*=2.07;}return s/max(n,.0001);}`;
const funnelMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  uniforms: { uTime: { value: 0 }, uColorTop: { value: new THREE.Color(0x778492) }, uColorBottom: { value: new THREE.Color(0x969fa7) }, uSunDir: { value: new THREE.Vector3(.4, .85, .3) }, uSunColor: { value: new THREE.Color(0xfff1d8) },
    uTurbulence: { value: .42 }, uTwist: { value: 3.2 }, uSeed: { value: Math.random() * 500 }, uOpacity: { value: .82 }, uDensity: { value: 1 }, uSpinDir: { value: 1 } },
  vertexShader: `uniform float uTime,uTurbulence,uTwist,uSeed,uSpinDir;varying float vHeight,vNoise;varying vec3 vNormalW,vViewDir;${NOISE}
void main(){vHeight=uv.y;float an=atan(position.z,position.x),rad=length(position.xz),ta=an+uTwist*uSpinDir*(1.-vHeight)+uTime*.6*uSpinDir;
vec3 sp=vec3(cos(ta)*2.,position.y*.12+uTime*.35,sin(ta)*2.)+uSeed;
float l=twFbm(sp*.5,3),m=twFbm(sp*1.6+vec3(4.1,0.,1.7),3),s=twFbm(sp*4.2+vec3(9.3,2.2,0.),2),t=l*.55+m*.32+s*.18;vNoise=t*.5+.5;
float nr=max(rad*(1.+t*uTurbulence),.05);vec4 wp=modelMatrix*vec4(cos(an)*nr,position.y+l*1.1,sin(an)*nr,1.);
vNormalW=normalize(mat3(modelMatrix)*normal);vViewDir=normalize(cameraPosition-wp.xyz);gl_Position=projectionMatrix*viewMatrix*wp;}`,
  fragmentShader: `uniform vec3 uColorTop,uColorBottom,uSunDir,uSunColor;uniform float uOpacity,uDensity;varying float vHeight,vNoise;varying vec3 vNormalW,vViewDir;
void main(){float eb=mix(1.,vNoise,.6),df=max(dot(vNormalW,normalize(uSunDir)),0.)*.55+.45,fr=pow(1.-max(dot(vNormalW,vViewDir),0.),2.);
vec3 lit=mix(uColorBottom,uColorTop,vHeight)*df*uSunColor+fr*.25;float al=uOpacity*uDensity*eb*(.5+.5*fr);if(al<.01)discard;gl_FragColor=vec4(lit,al);}`
});
const tornado = new THREE.Group(); tornado.position.set(16, 0, -72); scene.add(tornado);
const tGlow = new THREE.PointLight(0x9db5c7, 4, 45); tGlow.position.y = 16; tornado.add(tGlow);
const funnel = new THREE.Mesh(new THREE.CylinderGeometry(50, 10, 82, 56, 48, true), funnelMat); funnel.position.y = 41; tornado.add(funnel);
const cloudG = new THREE.Group(), shells = [], _o = new THREE.Object3D(); tornado.add(cloudG);
[0x8a9096, 0x969ba1, 0xa2a6aa, 0xadb0b3, 0xb6b7b9].forEach((c, s) => {
  const n = 50 + s * 18, im = new THREE.InstancedMesh(new THREE.SphereGeometry(5, 16, 10), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: .35, roughness: 1, transparent: true, opacity: .85 - s * .15, depthWrite: false }), n);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * PI * 2, rad = rf(62 * (.22 + s * .19), 62 * (.42 + s * .22)), sc = rf(1.2, 2.6) * (1 + s * .16);
    _o.position.set(Math.cos(a) * rad, rf(-8, 10) - s * 1.3, Math.sin(a) * rad); _o.scale.set(sc, sc * rf(.55, .85), sc * rf(.85, 1.15)); _o.rotation.set(rf(-.2, .2), Math.random() * PI * 2, rf(-.2, .2)); _o.updateMatrix(); im.setMatrixAt(i, _o.matrix);
  }
  im.position.y = 38; im.userData.sp = .9 - s * .15; cloudG.add(im); shells.push(im);
});
const NDB = 45, debris = new THREE.InstancedMesh(new THREE.BoxGeometry(.3, .3, .5), new THREE.MeshStandardMaterial({ color: 0x81735f, roughness: .85, emissive: 0x17130e, emissiveIntensity: .4 }), NDB);
const dbd = Array.from({ length: NDB }, () => ({ a: Math.random() * PI * 2, r: rf(3, 12), h: rf(2, 28), s: rf(.8, 2), k: rf(.5, 1.6) })); tornado.add(debris);
const dp = new Float32Array(1500); for (let i = 0; i < 500; i++) { const a = Math.random() * PI * 2, r = rf(1, 8); dp.set([Math.cos(a) * r, rf(0, 10), Math.sin(a) * r], i * 3); }
const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dp, 3)), new THREE.PointsMaterial({ color: 0xb09d7e, size: .18, transparent: true, opacity: .7 })); tornado.add(dust);

// ---------------------------------------------------------------- storm-chaser TIV (js/vehicles/TIV2.JS)
const car = new THREE.Group();
buildTIV(car);
const tivArmor = createTIVDeploymentArmor(car);
deployTIVArmor(tivArmor, 0); // keep the armor stowed on the title-screen TIV
const wheels = car.children.filter(c => c.userData.isVehicleWheel).map(c => c.userData.spin), lamps = tiv2LampMaterials();
for (const s of [-.7, .7]) { const l = new THREE.SpotLight(0xfff1d0, 80, 70, PI / 7, .5, 1.2); l.position.set(s, .9, -4.3); l.target.position.set(s * 1.4, 0, -36); car.add(l, l.target); }
const tl = new THREE.PointLight(0xff2a1a, 3, 9); tl.position.set(0, 1, 5); car.add(tl);
car.position.set(3.5, 0, 7); scene.add(car);

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock(), tm = ['tmWind', 'tmEF', 'tmDist'].map($), mouse = { x: 0, y: 0 };
let el = 0, tmT = 0;
addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth - .5; mouse.y = e.clientY / innerHeight - .5; });
(function loop() {
  requestAnimationFrame(loop); if (document.hidden) { clock.getDelta(); return; }
  const dt = Math.min(clock.getDelta(), .05); el += dt;
  roadTex.offset.y += ROAD_SPEED * dt / TILE;
  segs.forEach(s => { s.position.z += ROAD_SPEED * dt; if (s.position.z > L + 48) s.position.z -= NSEG * L; });
  car.position.y = Math.sin(el * 5) * .03; car.rotation.z = Math.sin(el * 2.5) * .008; car.rotation.y = Math.sin(el * .6) * .01;
  wheels.forEach(w => w.rotation.x -= 20 * dt);
  const on = Math.floor(el * 4) % 2; lamps.redBeacon.emissiveIntensity = on ? 4 : .3; lamps.amberBeacon.emissiveIntensity = on ? .3 : 3;
  funnelMat.uniforms.uTime.value += dt; funnel.rotation.y += .03 * dt; cloudG.rotation.y -= .12 * dt; shells.forEach(s => s.rotation.y -= s.userData.sp * .35 * dt); dust.rotation.y += .9 * dt;
  dbd.forEach((d, i) => { d.a += d.s * dt; _o.position.set(Math.cos(d.a) * d.r, d.h, Math.sin(d.a) * d.r); _o.rotation.set(el * 2 * d.k, el * 3 * d.k, 0); _o.scale.setScalar(d.k); _o.updateMatrix(); debris.setMatrixAt(i, _o.matrix); }); debris.instanceMatrix.needsUpdate = true;
  for (let i = 0; i < RN; i++) { const j = i * 6; rp[j] -= 6 * dt; rp[j + 3] -= 6 * dt; rp[j + 1] -= 55 * dt; rp[j + 4] -= 55 * dt; if (rp[j + 1] < 0) { rp[j + 1] += 40; rp[j + 4] += 40; } if (rp[j] < -40) { rp[j] += 80; rp[j + 3] += 80; } }
  rainGeo.attributes.position.needsUpdate = true;
  if ((nextStrike -= dt) <= 0) { strike(); nextStrike = rf(3, 7); }
  flash = Math.max(0, flash - dt * 4); if (flash < .3 && dbl) { dbl = false; flash = .9; }
  bolt.visible = flash > .25; lightning.intensity = flash * 2500; hemi.intensity = 1.1 + flash * 2.5;
  scene.background.copy(BG).lerp(BGF, flash * .8); scene.fog.color.copy(scene.background);
  const shake = flash * .03;
  camera.position.set(-2.5 + mouse.x * 1.2 + Math.sin(el * 2.5) * .1 + (Math.random() - .5) * shake, 5 - mouse.y * .6 + Math.sin(el * 1.5) * .06 + (Math.random() - .5) * shake, 24);
  camera.lookAt(-1 + mouse.x * 2, 7, -40);
  if ((tmT += dt) > .25) { tmT = 0; const w = 215 + Math.sin(el * .7) * 28 + Math.random() * 6; tm[0].textContent = w | 0; tm[1].textContent = 'EF-' + (w > 260 ? 4 : w > 210 ? 3 : 2); tm[2].textContent = (1.4 + Math.sin(el * .2) * .2).toFixed(2); }
  renderer.render(scene, camera);
})();
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

// ---------------------------------------------------------------- login / account (same flow as before)
const screen = $('startScreen'), btn = $('startGameButton'), user = $('callsignInput'), pass = $('passwordInput'), err = $('callsignError'), tp = $('togglePass');
let started = false;
$('callsignGroup')?.classList.remove('hidden');
try { user.value = localStorage.getItem('callsign') || ''; } catch { }
const msg = (t, c = '') => { err.textContent = t; err.className = 'callsignError ' + c; };
tp.onclick = () => { const h = pass.type === 'password'; pass.type = h ? 'text' : 'password'; tp.textContent = h ? 'Hide' : 'Show'; };
[user, pass].forEach(i => i.addEventListener('keydown', e => e.key === 'Enter' && btn.click()));
btn.addEventListener('click', async () => {
  if (started) return;
  const username = user.value.trim(), password = pass.value;
  if (!/^[A-Za-z0-9_-]{3,16}$/.test(username)) { msg('Callsign must be 3-16 characters: letters, numbers, - or _ only'); return user.focus(); }
  if (password.length < 6) { msg('Password must be at least 6 characters'); return pass.focus(); }
  btn.disabled = true; msg('Connecting...', 'busy');
  try {
    let res;
    try { res = await loginPlayer(username, password); }
    catch (e) { if (e.status !== 401) throw e; msg('Account not found. Creating account...', 'busy'); res = await claimUsername(username, password); }
    started = true; msg('Welcome, ' + username + '. Launching...', 'ok');
    try { localStorage.setItem('callsign', username); } catch { }
    sessionStorage.setItem('gameStarted', 'true'); sessionStorage.setItem('authToken', res.token); sessionStorage.setItem('userId', res.player.userId);
    screen.style.opacity = '0'; screen.style.transform = 'scale(1.08)';
    setTimeout(() => location.href = `../start.html?uid=${encodeURIComponent(res.player.userId)}`, 2000);
  } catch (e) { btn.disabled = false; msg(e.message || 'Could not login or create account.'); }
});
$('tutorialButton')?.addEventListener('click', () => location.href = '../tutorial.html');
