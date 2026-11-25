import * as THREE from 'three';
import { buildTIV, createTIVDeploymentArmor, deployTIVArmor } from './vehicles/TIV2.js';

const tutorialTornadoNoise = `
float twHash3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float twValueNoise(vec3 p){vec3 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
float a=twHash3(i),b=twHash3(i+vec3(1,0,0)),c=twHash3(i+vec3(0,1,0)),d=twHash3(i+vec3(1,1,0)),e=twHash3(i+vec3(0,0,1)),f1=twHash3(i+vec3(1,0,1)),g=twHash3(i+vec3(0,1,1)),h=twHash3(i+vec3(1,1,1));
return mix(mix(mix(a,b,u.x),mix(c,d,u.x),u.y),mix(mix(e,f1,u.x),mix(g,h,u.x),u.y),u.z)*2.-1.;}
float twFbm(vec3 p,int o){float a=.5,fr=1.,s=0.,n=0.;for(int i=0;i<6;i++){if(i>=o)break;s+=twValueNoise(p*fr)*a;n+=a;a*=.5;fr*=2.07;}return s/max(n,.0001);}`;

function createTutorialFunnelMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    uniforms: {
      uTime: { value: 0 }, uColorTop: { value: new THREE.Color(0x707477) },
      uColorBottom: { value: new THREE.Color(0x64686b) }, uSunDir: { value: new THREE.Vector3(0.4, 0.85, 0.3) },
      uSunColor: { value: new THREE.Color(0xe4e9ee) }, uTurbulence: { value: 0.42 },
      uTwist: { value: 3.2 }, uSeed: { value: 31.7 }, uOpacity: { value: 0.9 },
      uDensity: { value: 1 }, uSpinDir: { value: 1 }
    },
    vertexShader: `uniform float uTime,uTurbulence,uTwist,uSeed,uSpinDir;varying float vHeight,vNoise;varying vec3 vNormalW,vViewDir;${tutorialTornadoNoise}
void main(){vHeight=uv.y;float an=atan(position.z,position.x),rad=length(position.xz),ta=an+uTwist*uSpinDir*(1.-vHeight)+uTime*.6*uSpinDir;
vec3 sp=vec3(cos(ta)*2.,position.y*.12+uTime*.35,sin(ta)*2.)+uSeed;
float l=twFbm(sp*.5,3),m=twFbm(sp*1.6+vec3(4.1,0.,1.7),3),s=twFbm(sp*4.2+vec3(9.3,2.2,0.),2),t=l*.55+m*.32+s*.18;vNoise=t*.5+.5;
float nr=max(rad*(1.+t*uTurbulence),.05);vec4 wp=modelMatrix*vec4(cos(an)*nr,position.y+l*1.1,sin(an)*nr,1.);
vNormalW=normalize(mat3(modelMatrix)*normal);vViewDir=normalize(cameraPosition-wp.xyz);gl_Position=projectionMatrix*viewMatrix*wp;}`,
    fragmentShader: `uniform vec3 uColorTop,uColorBottom,uSunDir,uSunColor;uniform float uOpacity,uDensity;varying float vHeight,vNoise;varying vec3 vNormalW,vViewDir;
void main(){float eb=mix(1.,vNoise,.6),df=max(dot(vNormalW,normalize(uSunDir)),0.)*.55+.45,fr=pow(1.-max(dot(vNormalW,vViewDir),0.),2.);
vec3 lit=mix(uColorBottom,uColorTop,vHeight)*df*uSunColor+fr*.25;float al=uOpacity*uDensity*eb*(.5+.5*fr);if(al<.01)discard;gl_FragColor=vec4(lit,al);}`
  });
}

function setupTIVPreviews() {
  const slots = [...document.querySelectorAll('.tiv-scene')];
  if (!slots.length || !window.WebGLRenderingContext) return;
  const clock = new THREE.Clock();
  const previews = slots.map(slot => {
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch (error) {
      console.warn('TIV preview could not create a WebGL renderer:', error);
      return null;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    slot.append(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xc6d8e8, 0x30343a, 2.1));
    const key = new THREE.DirectionalLight(0xffd9a6, 3.2);
    key.position.set(-5, 9, 6);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x8ab5d2, 1.4);
    fill.position.set(5, 3, -6);
    scene.add(fill);

    const vehicle = new THREE.Group();
    buildTIV(vehicle);
    const armor = createTIVDeploymentArmor(vehicle);
    deployTIVArmor(armor, 0);
    scene.add(vehicle);
    const wheels = vehicle.children.filter(child => child.userData.isVehicleWheel).map(wheel => wheel.userData.spin).filter(Boolean);

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
    camera.position.set(8.7, 4.8, 9.2);
    camera.lookAt(0, 0.8, 0);
    return { slot, renderer, scene, camera, vehicle, wheels };
  }).filter(Boolean);
  if (!previews.length) return;

  const resize = preview => {
    const width = Math.max(1, preview.slot.clientWidth);
    const height = Math.max(1, preview.slot.clientHeight);
    preview.renderer.setSize(width, height, false);
    preview.camera.aspect = width / height;
    preview.camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(entries => {
    for (const entry of entries) {
      const preview = previews.find(item => item.slot === entry.target);
      if (preview) resize(preview);
    }
  });
  previews.forEach(preview => { resize(preview); observer.observe(preview.slot); });

  const animate = () => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;
    for (const preview of previews) {
      preview.vehicle.position.y = Math.sin(elapsed * 3.6) * 0.035;
      preview.vehicle.rotation.y = Math.sin(elapsed * 0.5) * 0.12;
      preview.wheels.forEach(wheel => { wheel.rotation.x -= dt * 5.5; });
      preview.renderer.render(preview.scene, preview.camera);
    }
    requestAnimationFrame(animate);
  };
  requestAnimationFrame(animate);
}

function setupTornadoPreviews() {
  const slots = [...document.querySelectorAll('[data-tutorial-preview]')];
  if (!slots.length || !window.WebGLRenderingContext) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  } catch (error) {
    console.warn('Tornado preview could not create a WebGL renderer:', error);
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'tornado-preview-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  document.body.append(renderer.domElement);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.autoClear = false;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xc5d5e2, 0x252a30, 1.8));
  const keyLight = new THREE.DirectionalLight(0xffe2bd, 2.1);
  keyLight.position.set(-8, 14, 10);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x91a8bb, 1.1);
  fillLight.position.set(8, 5, -8);
  scene.add(fillLight);

  // Match the gameplay tornado's shader, 85 m funnel and five rotating cloud shells.
  const storm = new THREE.Group();
  storm.scale.set(0.33, 0.22, 0.33);
  scene.add(storm);
  const tornadoMaterial = createTutorialFunnelMaterial();
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(50, 10, 85, 56, 48, true), tornadoMaterial);
  funnel.position.y = 42.5;
  storm.add(funnel);

  const dust = new THREE.Mesh(
    new THREE.CylinderGeometry(22.2, 4, 2.2, 48, 4, true),
    new THREE.MeshBasicMaterial({ color: 0x99958c, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false })
  );
  dust.position.y = 1.1;
  storm.add(dust);

  const cloudCluster = new THREE.Group();
  cloudCluster.position.y = 67;
  cloudCluster.scale.set(0.42, 1, 0.42);
  storm.add(cloudCluster);
  const cloudGeometry = new THREE.SphereGeometry(5, 16, 10);
  const cloudColors = [0x959da4, 0xa2a9af, 0xafb5ba, 0xbcc1c5, 0xc8cdd0];
  const cloudOpacity = [0.88, 0.76, 0.64, 0.5, 0.38];
  const cloudShells = [];
  const puffTransform = new THREE.Object3D();
  for (let shellIndex = 0; shellIndex < cloudColors.length; shellIndex++) {
    const shell = new THREE.Group();
    const count = 24 + shellIndex * 7;
    const material = new THREE.MeshStandardMaterial({
      color: cloudColors[shellIndex], emissive: cloudColors[shellIndex], emissiveIntensity: 0.18,
      roughness: 1, transparent: true, opacity: cloudOpacity[shellIndex], depthWrite: false
    });
    const puffs = new THREE.InstancedMesh(cloudGeometry, material, count);
    const minRadius = 82.7 * (0.22 + shellIndex * 0.19);
    const maxRadius = 82.7 * (0.42 + shellIndex * 0.22);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = THREE.MathUtils.randFloat(minRadius, maxRadius);
      const size = THREE.MathUtils.randFloat(1.2, 2.6) * (1 + shellIndex * 0.16);
      puffTransform.position.set(Math.cos(angle) * radius, THREE.MathUtils.randFloat(-8, 10) - shellIndex * 1.3, Math.sin(angle) * radius);
      puffTransform.scale.set(size, size * THREE.MathUtils.randFloat(0.55, 0.85), size * THREE.MathUtils.randFloat(0.85, 1.15));
      puffTransform.rotation.set(THREE.MathUtils.randFloatSpread(0.4), Math.random() * Math.PI * 2, THREE.MathUtils.randFloatSpread(0.4));
      puffTransform.updateMatrix();
      puffs.setMatrixAt(i, puffTransform.matrix);
    }
    puffs.instanceMatrix.needsUpdate = true;
    shell.add(puffs);
    shell.position.y = 38;
    shell.userData.spin = 0.9 - shellIndex * 0.15;
    cloudCluster.add(shell);
    cloudShells.push(shell);
  }
  const cap = new THREE.Group();
  const capMaterial = new THREE.MeshStandardMaterial({
    color: cloudColors[0], emissive: cloudColors[0], emissiveIntensity: 0.18,
    roughness: 1, transparent: true, opacity: 0.88, depthWrite: false
  });
  const capPuffs = new THREE.InstancedMesh(cloudGeometry, capMaterial, 22);
  for (let i = 0; i < 22; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = THREE.MathUtils.randFloat(2, 11);
    const size = THREE.MathUtils.randFloat(1.3, 2.2);
    puffTransform.position.set(Math.cos(angle) * radius, THREE.MathUtils.randFloat(2, 9), Math.sin(angle) * radius);
    puffTransform.scale.set(size, size * 0.8, size);
    puffTransform.rotation.y = Math.random() * Math.PI * 2;
    puffTransform.updateMatrix();
    capPuffs.setMatrixAt(i, puffTransform.matrix);
  }
  capPuffs.instanceMatrix.needsUpdate = true;
  cap.add(capPuffs);
  cap.position.y = 44;
  cloudCluster.add(cap);

  // Soft white cloud puffs drift steadily with one prevailing wind direction.
  const cloudPreview = new THREE.Group();
  scene.add(cloudPreview);
  const cumulusGeometry = new THREE.SphereGeometry(1, 18, 12);
  const cumulusMaterials = [0xe9edf0, 0xdde3e7, 0xcbd4db].map(color => new THREE.MeshStandardMaterial({
    color, roughness: 1, transparent: true, opacity: 0.74, depthWrite: false
  }));
  for (let layer = 0; layer < cumulusMaterials.length; layer++) {
    const count = [9, 7, 5][layer];
    const puffs = new THREE.InstancedMesh(cumulusGeometry, cumulusMaterials[layer], count);
    for (let i = 0; i < count; i++) {
      const angle = i / count * Math.PI * 2 + layer * 0.35;
      const radius = layer === 0 ? THREE.MathUtils.randFloat(2, 5) : THREE.MathUtils.randFloat(1.2, 4.2);
      const size = THREE.MathUtils.randFloat(layer === 0 ? 1.0 : 0.8, layer === 0 ? 1.8 : 1.4);
      puffTransform.position.set(Math.cos(angle) * radius, layer * 0.75 + THREE.MathUtils.randFloatSpread(0.6), Math.sin(angle) * radius * 0.58);
      puffTransform.scale.set(size * 1.25, size * 0.7, size);
      puffTransform.rotation.set(0, Math.random() * Math.PI * 2, 0);
      puffTransform.updateMatrix();
      puffs.setMatrixAt(i, puffTransform.matrix);
    }
    puffs.instanceMatrix.needsUpdate = true;
    cloudPreview.add(puffs);
  }
  cloudPreview.position.y = 2.7;

  // Small roadside service building with gable roof, windows and an illuminated sign.
  const buildingPreview = new THREE.Group();
  scene.add(buildingPreview);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x7b8588, roughness: 0.88 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x343d43, roughness: 0.82 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xb5b8b5, metalness: 0.35, roughness: 0.5 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x50819a, emissive: 0x1a3844, emissiveIntensity: 0.6, metalness: 0.25, roughness: 0.22 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x332d27, roughness: 0.7 });
  const signMat = new THREE.MeshStandardMaterial({ color: 0xffb347, emissive: 0xe0861c, emissiveIntensity: 1.4, roughness: 0.45 });
  const addBox = (parent, size, material, position, rotation = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };
  addBox(buildingPreview, [7.8, 0.45, 6.2], trimMat, [0, 0.22, 0]);
  addBox(buildingPreview, [7, 3.7, 5.4], wallMat, [0, 2.25, 0]);
  addBox(buildingPreview, [7.7, 0.25, 6.1], roofMat, [0, 4.28, 0]);
  addBox(buildingPreview, [1.2, 2.25, 0.12], doorMat, [-2.2, 1.42, -2.77]);
  addBox(buildingPreview, [1.55, 1.4, 0.14], glassMat, [0.3, 2.38, -2.78]);
  addBox(buildingPreview, [1.55, 1.4, 0.14], glassMat, [2.35, 2.38, -2.78]);
  addBox(buildingPreview, [4.5, 0.22, 0.45], trimMat, [1.25, 3.48, -2.95]);
  addBox(buildingPreview, [3.4, 0.5, 0.15], signMat, [1.2, 4.05, -2.81]);
  for (const x of [-3.35, 3.35]) addBox(buildingPreview, [0.16, 3.2, 0.18], trimMat, [x, 2.2, -2.82]);

  // Dot-1 field probe: steel canister, yellow frame, sensor arms and rotating scanner.
  const probePreview = new THREE.Group();
  scene.add(probePreview);
  const probeDark = new THREE.MeshStandardMaterial({ color: 0x22272a, metalness: 0.65, roughness: 0.34 });
  const probeYellow = new THREE.MeshStandardMaterial({ color: 0xe4a900, metalness: 0.42, roughness: 0.38 });
  const probeTank = new THREE.MeshStandardMaterial({ color: 0x9da3a5, metalness: 0.48, roughness: 0.42 });
  const probeSensor = new THREE.MeshStandardMaterial({ color: 0x85e8f2, emissive: 0x28cfe0, emissiveIntensity: 1.8, metalness: 0.35, roughness: 0.24 });
  const addCylinder = (parent, top, bottom, height, material, y, segments = 16) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, segments), material);
    mesh.position.y = y;
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  addCylinder(probePreview, 0.62, 0.72, 0.2, probeDark, 0.1, 12);
  addCylinder(probePreview, 0.43, 0.5, 0.95, probeTank, 0.65, 14);
  addCylinder(probePreview, 0.45, 0.45, 0.12, probeTank, 1.16, 14);
  for (const x of [-0.58, 0.58]) for (const z of [-0.48, 0.48]) {
    addBox(probePreview, [0.1, 1.15, 0.1], probeYellow, [x, 0.62, z]);
    addBox(probePreview, [0.28, 0.08, 0.28], probeDark, [x, 0.06, z]);
  }
  for (const z of [-0.48, 0.48]) addBox(probePreview, [1.25, 0.1, 0.1], probeYellow, [0, 1.12, z]);
  for (const x of [-0.58, 0.58]) addBox(probePreview, [0.1, 0.1, 0.96], probeYellow, [x, 1.12, 0]);
  addCylinder(probePreview, 0.055, 0.07, 1.65, probeDark, 2.05, 10);
  const probeScanner = new THREE.Group();
  probeScanner.position.y = 2.82;
  addBox(probeScanner, [1.55, 0.09, 0.09], probeDark, [0, 0, 0]);
  const scannerBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), probeSensor);
  probeScanner.add(scannerBeacon);
  for (const x of [-0.65, 0.65]) {
    addBox(probeScanner, [0.28, 0.06, 0.06], probeDark, [x * 0.8, 0, 0]);
    const sensor = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), probeSensor);
    sensor.position.x = x;
    probeScanner.add(sensor);
  }
  probePreview.add(probeScanner);
  addCylinder(probePreview, 0.035, 0.035, 0.65, probeDark, 3.42, 8);
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshStandardMaterial({ color: 0xff4c42, emissive: 0xaa110b, emissiveIntensity: 1.2 }));
  antennaTip.position.y = 3.78;
  probePreview.add(antennaTip);

  const camera = new THREE.OrthographicCamera(-19, 19, 20, -20, 0.1, 120);
  camera.position.set(24, 20, -32);
  const clock = new THREE.Clock();
  const render = () => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;
    tornadoMaterial.uniforms.uTime.value += dt;
    storm.rotation.y += dt * 0.12;
    dust.rotation.y += dt * 0.7;
    cloudCluster.rotation.y += dt * 0.035;
    cloudShells.forEach(shell => { shell.rotation.y += dt * shell.userData.spin * 0.22; });
    cloudPreview.position.x -= dt * 0.32;
    if (cloudPreview.position.x < -1.2) cloudPreview.position.x = 1.2;
    cloudPreview.rotation.y = Math.sin(elapsed * 0.18) * 0.12;
    buildingPreview.rotation.y = Math.sin(elapsed * 0.32) * 0.12;
    probeScanner.rotation.y += dt * 0.8;
    antennaTip.material.emissiveIntensity = 0.7 + Math.sin(elapsed * 5) * 0.5;

    renderer.setScissorTest(false);
    renderer.clear(true, true, true);
    const h = innerHeight;
    for (const slot of slots) {
      const kind = slot.dataset.tutorialPreview;
      storm.visible = kind === 'tornado';
      cloudPreview.visible = kind === 'cloud';
      buildingPreview.visible = kind === 'building';
      probePreview.visible = kind === 'probe';
      const rect = slot.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2 || rect.bottom < 0 || rect.top > h || rect.right < 0 || rect.left > innerWidth) continue;
      const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
      const top = Math.max(0, rect.top), bottom = Math.min(h, rect.bottom);
      const width = right - left, height = bottom - top;
      const aspect = width / Math.max(1, height);
      const frameWidth = ({ tornado: 38, cloud: 20, building: 10, probe: 6.5 })[kind] || 20;
      const frameHeight = frameWidth / Math.max(0.35, aspect);
      camera.left = -frameWidth / 2; camera.right = frameWidth / 2;
      camera.top = frameHeight / 2; camera.bottom = -frameHeight / 2;
      camera.updateProjectionMatrix();
      const focusY = ({ tornado: 11, cloud: 3.4, building: 2.8, probe: 1.9 })[kind] || 0;
      camera.position.set(24, focusY + 9, -32);
      camera.lookAt(0, focusY, 0);
      renderer.setViewport(left, h - bottom, width, height);
      renderer.setScissor(left, h - bottom, width, height);
      renderer.setScissorTest(true);
      renderer.render(scene, camera);
    }
    renderer.setScissorTest(false);
    requestAnimationFrame(render);
  };
  requestAnimationFrame(render);
  window.addEventListener('resize', () => renderer.setSize(innerWidth, innerHeight, false));
}

document.addEventListener('DOMContentLoaded', () => {
  setupTIVPreviews();
  setupTornadoPreviews();
  const chapters = [...document.querySelectorAll('[data-chapter]')];
  const nav = document.getElementById('manualNav');
  const progressFill = document.getElementById('readingProgressFill');
  const count = document.getElementById('readingCount');
  const status = document.getElementById('readingStatus');
  const read = new Set();
  const navButtons = new Map();

  chapters.forEach((chapter, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${String(index + 1).padStart(2, '0')} ${chapter.dataset.chapter}`;
    button.setAttribute('aria-label', `Jump to ${chapter.dataset.chapter} chapter`);
    button.addEventListener('click', () => chapter.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    nav.append(button);
    navButtons.set(chapter, button);
  });

  const updateReadout = () => {
    count.textContent = `${read.size} / ${chapters.length} READ`;
    progressFill.style.width = `${chapters.length ? read.size / chapters.length * 100 : 0}%`;
  };
  const markRead = chapter => {
    read.add(chapter);
    navButtons.get(chapter)?.classList.add('read');
    updateReadout();
  };

  if ('IntersectionObserver' in window) {
    const sectionObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const chapter = entry.target;
        navButtons.forEach(button => button.classList.toggle('active', button === navButtons.get(chapter)));
        status.textContent = `READING · ${chapter.dataset.chapter.toUpperCase()}`;
        markRead(chapter);
      });
    }, { threshold: 0.18, rootMargin: '-12% 0px -58% 0px' });
    chapters.forEach(chapter => sectionObserver.observe(chapter));

    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12 });
    document.querySelectorAll('.card,.equipment,.equipment-card,.probe-guide,.tornado-guide,.evolution-guide,.repair-guide,.fuel-guide,.quick-start')
      .forEach(card => revealObserver.observe(card));
  } else {
    chapters.forEach(markRead);
    document.querySelectorAll('.card,.equipment,.equipment-card,.probe-guide,.tornado-guide,.evolution-guide,.repair-guide,.fuel-guide,.quick-start')
      .forEach(card => card.classList.add('visible'));
  }

  const supportedKeys = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
    'Space', 'KeyF', 'KeyR'
  ]);
  window.addEventListener('keydown', event => {
    if (!supportedKeys.has(event.code)) return;
    const keyName = event.code === 'Space' ? 'SPACE' : event.code.replace('Key', '').replace('Arrow', '');
    document.querySelectorAll('kbd').forEach(key => {
      key.classList.toggle('pressed', key.textContent.trim().toUpperCase() === keyName.toUpperCase());
    });
  });
  window.addEventListener('keyup', () => document.querySelectorAll('kbd').forEach(key => key.classList.remove('pressed')));

  const evolutionCopy = {
    forming: ['Forming · usually near EF1 strength', 'The funnel begins high in the cloud base. The inner circulation appears first, then the cloud cluster slowly expands outward.'],
    growing: ['Growing · current EF class rises', 'The storm organizes from the core outward. Wind, size, damage and radar confidence increase as the current class climbs.'],
    peak: ['Peak · strongest current class', 'The tornado holds near its peak class for a while. Keep distance, use the correct vehicle and deploy probes before the core reaches you.'],
    decaying: ['Decaying · current EF class falls', 'The outer cloud shells fade first and the inner circulation weakens last. A falling EF class does not mean the storm is immediately safe.']
  };
  document.querySelectorAll('.evolution-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const copy = evolutionCopy[tab.dataset.phase];
      const panel = document.querySelector('[data-phase-panel]');
      if (!copy || !panel) return;
      document.querySelectorAll('.evolution-tab').forEach(button => {
        const selected = button === tab;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-selected', String(selected));
      });
      panel.querySelector('strong').textContent = copy[0];
      panel.querySelector('p').textContent = copy[1];
    });
  });

  window.addEventListener('scroll', () => {
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const scrollProgress = maxScroll > 0 ? window.scrollY / maxScroll : 0;
    progressFill.style.background = `linear-gradient(90deg, #ffd18a, #ffb347 ${Math.max(15, scrollProgress * 100)}%, #ff655b)`;
  }, { passive: true });
  updateReadout();
});
