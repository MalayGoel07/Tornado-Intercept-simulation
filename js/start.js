import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js";

const startScreen = document.getElementById("startScreen");
const startButton = document.getElementById("startGameButton");
const canvasContainer = document.getElementById("startCanvas");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101923);
scene.fog = new THREE.FogExp2(0x101923, 0.018);

const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    300
);
camera.position.set(0, 5, 24);
camera.lookAt(0, 8, -20);

const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
canvasContainer.appendChild(renderer.domElement);

const ambientLight = new THREE.HemisphereLight(
    0x8ca6bd,
    0x080b10,
    1.2
);
scene.add(ambientLight);

const moonLight = new THREE.DirectionalLight(0xb7c8dc, 2.5);
moonLight.position.set(-20, 35, 15);
moonLight.castShadow = true;
scene.add(moonLight);

const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(220, 260),
    new THREE.MeshStandardMaterial({
        color: 0x11151a,
        roughness: 1
    })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.05;
ground.position.z = -60;
ground.receiveShadow = true;
scene.add(ground);

const road = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 260),
    new THREE.MeshStandardMaterial({
        color: 0x16191d,
        roughness: 0.9
    })
);
road.rotation.x = -Math.PI / 2;
road.position.y = 0;
road.position.z = -60;
road.receiveShadow = true;
scene.add(road);

const roadLines = [];
const roadLineMaterial = new THREE.MeshBasicMaterial({
    color: 0xb9bec4
});

for (let i = 0; i < 35; i++) {
    const line = new THREE.Mesh(
        new THREE.PlaneGeometry(0.25, 4),
        roadLineMaterial
    );
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.02, 15 - i * 8);
    scene.add(line);
    roadLines.push(line);
}

const tornado = new THREE.Group();
tornado.position.set(0, 0, -45);
scene.add(tornado);
const tornadoGlow = new THREE.PointLight(
    0x9db5c7,
    4,
    45
);
tornadoGlow.position.set(0, 16, 0);
tornado.add(tornadoGlow);
const funnelMaterial = new THREE.MeshStandardMaterial({
    color: 0x687783,
    roughness: 0.9,
    metalness: 0,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    emissive: 0x18222b,
    emissiveIntensity: 0.7
});

const funnelGeometry = new THREE.CylinderGeometry(
    13,
    3,
    42,
    64,
    20,
    true
);

const funnel = new THREE.Mesh(
    funnelGeometry,
    funnelMaterial
);
funnel.position.y = 20;
tornado.add(funnel);

const innerMaterial = new THREE.MeshStandardMaterial({
    color: 0x35414b,
    roughness: 1,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    emissive: 0x111820,
    emissiveIntensity: 0.5
});
const innerGeometry = new THREE.CylinderGeometry(
    7,
    1.5,
    30,
    48,
    12,
    true
);

const innerFunnel = new THREE.Mesh(
    innerGeometry,
    innerMaterial
);
innerFunnel.position.y = 20;
tornado.add(innerFunnel);

const cloudGroup = new THREE.Group();
tornado.add(cloudGroup);

const cloudMaterial = new THREE.MeshStandardMaterial({
    color: 0x56636d,
    roughness: 1,
    transparent: true,
    opacity: 0.8,
    emissive: 0x1b242c,
    emissiveIntensity: 0.6
});

for (let i = 0; i < 28; i++) {
    const puff = new THREE.Mesh(
        new THREE.SphereGeometry(
            THREE.MathUtils.randFloat(3.5, 7),
            16,
            16
        ),
        cloudMaterial
    );

    const angle = Math.random() * Math.PI * 2;
    const radius = THREE.MathUtils.randFloat(8, 18);

    puff.position.set(
        Math.cos(angle) * radius,
        THREE.MathUtils.randFloat(34, 43),
        Math.sin(angle) * radius
    );

    puff.scale.set(
        THREE.MathUtils.randFloat(1, 1.5),
        THREE.MathUtils.randFloat(0.45, 0.8),
        THREE.MathUtils.randFloat(1, 1.5)
    );

    cloudGroup.add(puff);
}

const debris = [];
const debrisMaterial = new THREE.MeshStandardMaterial({
    color: 0x81735f,
    roughness: 0.85,
    emissive: 0x17130e,
    emissiveIntensity: 0.4
});

for (let i = 0; i < 45; i++) {
    const piece = new THREE.Mesh(
        new THREE.BoxGeometry(
            THREE.MathUtils.randFloat(0.15, 0.5),
            THREE.MathUtils.randFloat(0.15, 0.5),
            THREE.MathUtils.randFloat(0.15, 0.7)
        ),
        debrisMaterial
    );

    piece.userData.angle = Math.random() * Math.PI * 2;
    piece.userData.radius = THREE.MathUtils.randFloat(3, 12);
    piece.userData.height = THREE.MathUtils.randFloat(2, 28);
    piece.userData.speed = THREE.MathUtils.randFloat(0.8, 2);

    tornado.add(piece);
    debris.push(piece);
}

const dustCount = 500;
const dustPositions = new Float32Array(dustCount * 3);

for (let i = 0; i < dustCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = THREE.MathUtils.randFloat(1, 8);

    dustPositions[i * 3] =
        Math.cos(angle) * radius;

    dustPositions[i * 3 + 1] =
        THREE.MathUtils.randFloat(0, 10);

    dustPositions[i * 3 + 2] =
        Math.sin(angle) * radius;
}

const dustGeometry = new THREE.BufferGeometry();
dustGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(dustPositions, 3)
);

const dustMaterial = new THREE.PointsMaterial({
    color: 0xb09d7e,
    size: 0.18,
    transparent: true,
    opacity: 0.7
});

const dust = new THREE.Points(
    dustGeometry,
    dustMaterial
);
tornado.add(dust);

const car = new THREE.Group();
car.position.set(0, 0.8, 13);
scene.add(car);

const carBodyMaterial = new THREE.MeshStandardMaterial({
    color: 0x25292e,
    metalness: 0.65,
    roughness: 0.35
});

const carBody = new THREE.Mesh(
    new THREE.BoxGeometry(4.8, 1.15, 8),
    carBodyMaterial
);
carBody.position.y = 1;
carBody.castShadow = true;
car.add(carBody);

const carRoofMaterial = new THREE.MeshStandardMaterial({
    color: 0x30363c,
    metalness: 0.6,
    roughness: 0.3
});

const carRoof = new THREE.Mesh(
    new THREE.BoxGeometry(3.7, 1.1, 4.2),
    carRoofMaterial
);
carRoof.position.set(0, 2, -0.2);
carRoof.castShadow = true;
car.add(carRoof);

const windowMaterial = new THREE.MeshStandardMaterial({
    color: 0x0a1118,
    metalness: 0.2,
    roughness: 0.15
});

const rearWindow = new THREE.Mesh(
    new THREE.BoxGeometry(3.3, 0.75, 0.12),
    windowMaterial
);
rearWindow.position.set(0, 2.05, 1.95);
car.add(rearWindow);

const frontWindow = new THREE.Mesh(
    new THREE.BoxGeometry(3.3, 0.75, 0.12),
    windowMaterial
);
frontWindow.position.set(0, 2.05, -2.35);
car.add(frontWindow);

const hood = new THREE.Mesh(
    new THREE.BoxGeometry(4.5, 0.35, 2),
    carBodyMaterial
);
hood.position.set(0, 1.65, -3.1);
car.add(hood);

const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 5
});

const headlightGeometry = new THREE.BoxGeometry(
    0.65,
    0.25,
    0.15
);

const headlight1 = new THREE.Mesh(
    headlightGeometry,
    headlightMaterial
);
headlight1.position.set(-1.5, 1.45, -4.02);

const headlight2 = new THREE.Mesh(
    headlightGeometry,
    headlightMaterial
);
headlight2.position.set(1.5, 1.45, -4.02);

car.add(headlight1, headlight2);

const headlight1Beam = new THREE.SpotLight(
    0xffffff,
    20,
    35,
    Math.PI / 7,
    0.5,
    1
);
headlight1Beam.position.set(-1.5, 1.5, -3.8);
headlight1Beam.target.position.set(-1.5, 0, -30);
car.add(headlight1Beam);
car.add(headlight1Beam.target);

const headlight2Beam = new THREE.SpotLight(
    0xffffff,
    20,
    35,
    Math.PI / 7,
    0.5,
    1
);
headlight2Beam.position.set(1.5, 1.5, -3.8);
headlight2Beam.target.position.set(1.5, 0, -30);
car.add(headlight2Beam);
car.add(headlight2Beam.target);

const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xff0000,
    emissive: 0xff0000,
    emissiveIntensity: 4
});

const tailLightGeometry = new THREE.BoxGeometry(
    0.75,
    0.28,
    0.15
);

const tailLight1 = new THREE.Mesh(
    tailLightGeometry,
    tailLightMaterial
);
tailLight1.position.set(-1.5, 1.45, 4.02);

const tailLight2 = new THREE.Mesh(
    tailLightGeometry,
    tailLightMaterial
);
tailLight2.position.set(1.5, 1.45, 4.02);

car.add(tailLight1, tailLight2);

const tailLightGlow = new THREE.PointLight(
    0xff0000,
    2,
    6
);
tailLightGlow.position.set(0, 1.5, 4);
car.add(tailLightGlow);

const wheelMaterial = new THREE.MeshStandardMaterial({
    color: 0x08090a,
    roughness: 0.9
});

const wheelGeometry = new THREE.CylinderGeometry(
    0.75,
    0.75,
    0.5,
    24
);

const wheels = [];

[
    [-2.35, 0.7, -2.5],
    [2.35, 0.7, -2.5],
    [-2.35, 0.7, 2.5],
    [2.35, 0.7, 2.5]
].forEach(position => {
    const wheel = new THREE.Mesh(
        wheelGeometry,
        wheelMaterial
    );

    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(...position);
    wheel.castShadow = true;

    car.add(wheel);
    wheels.push(wheel);
});

const lightning = new THREE.PointLight(
    0xaedcff,
    0,
    100
);
lightning.position.set(0, 25, -40);
scene.add(lightning);

let lightningTimer = 0;
let lightningStrength = 0;
let nextThunder = THREE.MathUtils.randFloat(3, 7);

function createLightning() {
    lightningStrength = THREE.MathUtils.randFloat(4, 8);
    lightningTimer = 0.15;
    playThunder();
}

let elapsed = 0;
let started = false;

function animate() {
    requestAnimationFrame(animate);

    try {
        const dt = Math.min(clock.getDelta(), 0.05);

        elapsed += dt;

        // ROAD
        roadLines.forEach(line => {
            line.position.z += 35 * dt;

            if (line.position.z > 25) {
                line.position.z -= 280;
            }
        });

        // CAR
        car.position.y =
            0.8 + Math.sin(elapsed * 5) * 0.035;

        car.rotation.z =
            Math.sin(elapsed * 2.5) * 0.008;

        wheels.forEach(wheel => {
            wheel.rotation.x -= 12 * dt;
        });

        // TORNADO
        funnel.rotation.y += 0.08 * dt;
        innerFunnel.rotation.y -= 0.15 * dt;
        cloudGroup.rotation.y += 0.05 * dt;
        dust.rotation.y += 0.9 * dt;

        // DEBRIS
        debris.forEach(piece => {
            piece.userData.angle += piece.userData.speed * dt;

            const angle = piece.userData.angle;
            const radius = piece.userData.radius;

            piece.position.x = Math.cos(angle) * radius;
            piece.position.z = Math.sin(angle) * radius;
            piece.position.y = piece.userData.height;

            piece.rotation.x += 2 * dt;
            piece.rotation.y += 3 * dt;
        });

        // LIGHTNING
        nextThunder -= dt;

        if (nextThunder <= 0) {
            lightningStrength =
                THREE.MathUtils.randFloat(4, 8);

            lightningTimer = 0.15;

            // IMPORTANT:
            // No audio on the start screen.
            // Audio can be started after user interaction.
            
            nextThunder =
                THREE.MathUtils.randFloat(3, 7);
        }

        if (lightningTimer > 0) {
            lightningTimer -= dt;

            lightning.intensity =
                lightningStrength *
                Math.max(lightningTimer / 0.15, 0);
        } else {
            lightning.intensity = 0;
        }

        // CAMERA
        const cameraShake =
            lightning.intensity * 0.015;

        camera.position.x =
            Math.sin(elapsed * 2.5) * 0.12 +
            (Math.random() - 0.5) * cameraShake;

        camera.position.y =
            5 +
            Math.sin(elapsed * 1.5) * 0.08 +
            (Math.random() - 0.5) * cameraShake;

        camera.lookAt(0, 8, -20);

        renderer.render(scene, camera);

    } catch (error) {
        console.error("START SCREEN ANIMATION ERROR:", error);
    }
}

const clock = new THREE.Clock();

animate();

startButton.addEventListener("click", () => {
    if (started) return;
    started = true;
    sessionStorage.setItem("gameStarted", "true");
    startScreen.style.transition ="opacity 1s ease, transform 1s ease";
    startScreen.style.opacity = "0";
    startScreen.style.transform = "scale(1.08)";
    setTimeout(() => {window.location.href = "../html/start.html";}, 2000);
});
const tutorialButton = document.getElementById("tutorialButton");

tutorialButton.addEventListener("click", () => {
    window.location.href = "../html/tutorial.html";
});

window.addEventListener("resize", () => {
    camera.aspect =
        window.innerWidth /
        window.innerHeight;

    camera.updateProjectionMatrix();

    renderer.setSize(
        window.innerWidth,
        window.innerHeight
    );
});