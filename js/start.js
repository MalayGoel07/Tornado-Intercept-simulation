import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js";
import {
    loginPlayer,
    claimUsername
} from "./api.js";

const startScreen = document.getElementById("startScreen");
const startButton = document.getElementById("startGameButton");
const canvasContainer = document.getElementById("startCanvas");

const callsignGroup = document.getElementById("callsignGroup");
const callsignInput = document.getElementById("callsignInput");
const passwordInput = document.getElementById("passwordInput");
const callsignError = document.getElementById("callsignError");

const tutorialButton = document.getElementById("tutorialButton");

callsignGroup?.classList.remove("hidden");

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

const moonLight = new THREE.DirectionalLight(
    0xb7c8dc,
    2.5
);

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

const TORNADO_NOISE_GLSL = `
float twHash3(vec3 p){
p=fract(p*vec3(0.1031,0.1030,0.0973));
p+=dot(p,p.yxz+33.33);
return fract((p.x+p.y)*p.z);
}
float twValueNoise(vec3 p){
vec3 i=floor(p);
vec3 f=fract(p);
vec3 u=f*f*(3.0-2.0*f);
float a=twHash3(i+vec3(0,0,0));
float b=twHash3(i+vec3(1,0,0));
float c=twHash3(i+vec3(0,1,0));
float d=twHash3(i+vec3(1,1,0));
float e=twHash3(i+vec3(0,0,1));
float f1=twHash3(i+vec3(1,0,1));
float g=twHash3(i+vec3(0,1,1));
float h=twHash3(i+vec3(1,1,1));
float x1=mix(a,b,u.x);
float x2=mix(c,d,u.x);
float x3=mix(e,f1,u.x);
float x4=mix(g,h,u.x);
float y1=mix(x1,x2,u.y);
float y2=mix(x3,x4,u.y);
return mix(y1,y2,u.z)*2.0-1.0;
}
float twFbm(vec3 p,int octaves){
float amp=0.5;
float freq=1.0;
float sum=0.0;
float norm=0.0;
for(int i=0;i<6;i++){
if(i>=octaves) break;
sum+=twValueNoise(p*freq)*amp;
norm+=amp;
amp*=0.5;
freq*=2.07;
}
return sum/max(norm,0.0001);
}
`;

function buildStartFunnelMaterial() {
    const uniforms = {
        uTime: { value: 0 },
        uColorTop: { value: new THREE.Color(0x9fb0c2) },
        uColorBottom: { value: new THREE.Color(0xc9d4de) },
        uSunDir: {
            value: new THREE.Vector3(0.4, 0.85, 0.3)
        },
        uSunColor: {
            value: new THREE.Color(0xfff1d8)
        },
        uTurbulence: { value: 0.42 },
        uTwist: { value: 3.2 },
        uSeed: { value: Math.random() * 500 },
        uOpacity: { value: 0.82 },
        uDensity: { value: 1 },
        uSpinDir: { value: 1 }
    };

    return new THREE.ShaderMaterial({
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

        vHeight=uv.y;

        float angle=atan(position.z,position.x);
        float radius=length(position.xz);

        float twistAngle=
            angle+
            uTwist*uSpinDir*(1.0-vHeight)+
            uTime*0.6*uSpinDir;

        vec3 samplePos=
            vec3(
                cos(twistAngle)*2.0,
                position.y*0.12+uTime*0.35,
                sin(twistAngle)*2.0
            )+
            uSeed;

        float largeN=twFbm(samplePos*0.5,3);
        float medN=twFbm(
            samplePos*1.6+
            vec3(4.1,0.0,1.7),
            3
        );

        float smallN=twFbm(
            samplePos*4.2+
            vec3(9.3,2.2,0.0),
            2
        );

        float turb=
            largeN*0.55+
            medN*0.32+
            smallN*0.18;

        vNoise=turb*0.5+0.5;

        float newRadius=
            max(
                radius*(1.0+turb*uTurbulence),
                0.05
            );

        vec3 displaced=
            vec3(
                cos(angle)*newRadius,
                position.y+largeN*1.1,
                sin(angle)*newRadius
            );

        vec4 worldPos=
            modelMatrix*
            vec4(displaced,1.0);

        vNormalW=
            normalize(
                mat3(modelMatrix)*normal
            );

        vViewDir=
            normalize(
                cameraPosition-worldPos.xyz
            );

        gl_Position=
            projectionMatrix*
            viewMatrix*
            worldPos;

        }`,

        fragmentShader: `
        uniform vec3 uColorTop;
        uniform vec3 uColorBottom;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uOpacity;
        uniform float uDensity;

        varying float vHeight;
        varying float vNoise;
        varying vec3 vNormalW;
        varying vec3 vViewDir;

        void main(){

        float edgeBreak=
            mix(1.0,vNoise,0.6);

        float diffuse=
            max(
                dot(
                    vNormalW,
                    normalize(uSunDir)
                ),
                0.0
            )*0.55+0.45;

        float fresnel=
            pow(
                1.0-
                max(
                    dot(
                        vNormalW,
                        vViewDir
                    ),
                    0.0
                ),
                2.0
            );

        vec3 base=
            mix(
                uColorBottom,
                uColorTop,
                vHeight
            );

        vec3 lit=
            base*
            diffuse*
            uSunColor+
            fresnel*
            0.25;

        float alpha=
            uOpacity*
            uDensity*
            edgeBreak*
            (0.5+0.5*fresnel);

        if(alpha<0.01) discard;

        gl_FragColor=
            vec4(
                lit,
                alpha
            );

        }`
    });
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

const funnelMaterial = buildStartFunnelMaterial();

const funnelGeometry = new THREE.CylinderGeometry(
    25,
    8,
    82,
    56,
    48,
    true
);

const funnel = new THREE.Mesh(
    funnelGeometry,
    funnelMaterial
);

funnel.position.y = 41;

tornado.add(funnel);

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
    const radius = THREE.MathUtils.randFloat(14, 22);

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

    piece.userData.angle =
        Math.random() * Math.PI * 2;

    piece.userData.radius =
        THREE.MathUtils.randFloat(3, 12);

    piece.userData.height =
        THREE.MathUtils.randFloat(2, 28);

    piece.userData.speed =
        THREE.MathUtils.randFloat(0.8, 2);

    tornado.add(piece);

    debris.push(piece);
}

const dustCount = 500;

const dustPositions =
    new Float32Array(dustCount * 3);

for (let i = 0; i < dustCount; i++) {

    const angle =
        Math.random() * Math.PI * 2;

    const radius =
        THREE.MathUtils.randFloat(1, 8);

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
    new THREE.BufferAttribute(
        dustPositions,
        3
    )
);

const particleDustMaterial =
    new THREE.PointsMaterial({
        color: 0xb09d7e,
        size: 0.18,
        transparent: true,
        opacity: 0.7
    });

const dust =
    new THREE.Points(
        dustGeometry,
        particleDustMaterial
    );

tornado.add(dust);

const car = new THREE.Group();

car.position.set(0, 0.8, 13);

scene.add(car);

const carBodyMaterial =
    new THREE.MeshStandardMaterial({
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

const carRoofMaterial =
    new THREE.MeshStandardMaterial({
        color: 0x30363c,
        metalness: 0.6,
        roughness: 0.3
    });

const carRoof = new THREE.Mesh(
    new THREE.BoxGeometry(3.7, 1.1, 4.2),
    carRoofMaterial
);

carRoof.position.set(
    0,
    2,
    -0.2
);

carRoof.castShadow = true;

car.add(carRoof);

const windowMaterial =
    new THREE.MeshStandardMaterial({
        color: 0x0a1118,
        metalness: 0.2,
        roughness: 0.15
    });

const rearWindow = new THREE.Mesh(
    new THREE.BoxGeometry(
        3.3,
        0.75,
        0.12
    ),
    windowMaterial
);

rearWindow.position.set(
    0,
    2.05,
    1.95
);

car.add(rearWindow);

const frontWindow = new THREE.Mesh(
    new THREE.BoxGeometry(
        3.3,
        0.75,
        0.12
    ),
    windowMaterial
);

frontWindow.position.set(
    0,
    2.05,
    -2.35
);

car.add(frontWindow);

const hood = new THREE.Mesh(
    new THREE.BoxGeometry(
        4.5,
        0.35,
        2
    ),
    carBodyMaterial
);

hood.position.set(
    0,
    1.65,
    -3.1
);

car.add(hood);

const headlightMaterial =
    new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 5
    });

const headlightGeometry =
    new THREE.BoxGeometry(
        0.65,
        0.25,
        0.15
    );

const headlight1 =
    new THREE.Mesh(
        headlightGeometry,
        headlightMaterial
    );

headlight1.position.set(
    -1.5,
    1.45,
    -4.02
);

const headlight2 =
    new THREE.Mesh(
        headlightGeometry,
        headlightMaterial
    );

headlight2.position.set(
    1.5,
    1.45,
    -4.02
);

car.add(
    headlight1,
    headlight2
);

const headlight1Beam =
    new THREE.SpotLight(
        0xffffff,
        20,
        35,
        Math.PI / 7,
        0.5,
        1
    );

headlight1Beam.position.set(
    -1.5,
    1.5,
    -3.8
);

headlight1Beam.target.position.set(
    -1.5,
    0,
    -30
);

car.add(
    headlight1Beam,
    headlight1Beam.target
);

const headlight2Beam =
    new THREE.SpotLight(
        0xffffff,
        20,
        35,
        Math.PI / 7,
        0.5,
    1
);

headlight2Beam.position.set(
    1.5,
    1.5,
    -3.8
);

headlight2Beam.target.position.set(
    1.5,
    0,
    -30
);

car.add(
    headlight2Beam,
    headlight2Beam.target
);

const tailLightMaterial =
    new THREE.MeshStandardMaterial({
        color: 0xff0000,
        emissive: 0xff0000,
        emissiveIntensity: 4
    });

const tailLightGeometry =
    new THREE.BoxGeometry(
        0.75,
        0.28,
        0.15
    );

const tailLight1 =
    new THREE.Mesh(
        tailLightGeometry,
        tailLightMaterial
    );

tailLight1.position.set(
    -1.5,
    1.45,
    4.02
);

const tailLight2 =
    new THREE.Mesh(
        tailLightGeometry,
        tailLightMaterial
    );

tailLight2.position.set(
    1.5,
    1.45,
    4.02
);

car.add(
    tailLight1,
    tailLight2
);

const tailLightGlow =
    new THREE.PointLight(
        0xff0000,
        2,
        6
    );

tailLightGlow.position.set(
    0,
    1.5,
    4
);

car.add(tailLightGlow);

const wheelMaterial =
    new THREE.MeshStandardMaterial({
        color: 0x08090a,
        roughness: 0.9
    });

const wheelGeometry =
    new THREE.CylinderGeometry(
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

    const wheel =
        new THREE.Mesh(
            wheelGeometry,
            wheelMaterial
        );

    wheel.rotation.z =
        Math.PI / 2;

    wheel.position.set(...position);

    wheel.castShadow = true;

    car.add(wheel);

    wheels.push(wheel);
});

const lightning =
    new THREE.PointLight(
        0xaedcff,
        0,
        100
    );

lightning.position.set(
    0,
    25,
    -40
);

scene.add(lightning);

let lightningTimer = 0;
let lightningStrength = 0;
let nextThunder =
    THREE.MathUtils.randFloat(3, 7);

let elapsed = 0;
let started = false;

function animate() {

    requestAnimationFrame(animate);

    try {

        const dt =
            Math.min(
                clock.getDelta(),
                0.05
            );

        elapsed += dt;

        roadLines.forEach(line => {

            line.position.z += 35 * dt;

            if (line.position.z > 25) {
                line.position.z -= 280;
            }

        });

        car.position.y =
            0.8 +
            Math.sin(elapsed * 5) *
            0.035;

        car.rotation.z =
            Math.sin(elapsed * 2.5) *
            0.008;

        wheels.forEach(wheel => {
            wheel.rotation.x -= 12 * dt;
        });

        if (funnelMaterial.uniforms?.uTime) {
            funnelMaterial.uniforms.uTime.value += dt;
        }

        funnel.rotation.y += 0.03 * dt;
        cloudGroup.rotation.y -= 0.8 * dt;
        dust.rotation.y += 0.9 * dt;

        debris.forEach(piece => {

            piece.userData.angle +=
                piece.userData.speed * dt;

            const angle =
                piece.userData.angle;

            const radius =
                piece.userData.radius;

            piece.position.x =
                Math.cos(angle) * radius;

            piece.position.z =
                Math.sin(angle) * radius;

            piece.position.y =
                piece.userData.height;

            piece.rotation.x += 2 * dt;
            piece.rotation.y += 3 * dt;

        });

        nextThunder -= dt;

        if (nextThunder <= 0) {

            lightningStrength =
                THREE.MathUtils.randFloat(
                    4,
                    8
                );

            lightningTimer = 0.15;

            nextThunder =
                THREE.MathUtils.randFloat(
                    3,
                    7
                );
        }

        if (lightningTimer > 0) {

            lightningTimer -= dt;

            lightning.intensity =
                lightningStrength *
                Math.max(
                    lightningTimer / 0.15,
                    0
                );

        } else {

            lightning.intensity = 0;
        }

        const cameraShake =
            lightning.intensity *
            0.015;

        camera.position.x =
            Math.sin(elapsed * 2.5) *
            0.12 +
            (Math.random() - 0.5) *
            cameraShake;

        camera.position.y =
            5 +
            Math.sin(elapsed * 1.5) *
            0.08 +
            (Math.random() - 0.5) *
            cameraShake;

        camera.lookAt(
            0,
            8,
            -20
        );

        renderer.render(
            scene,
            camera
        );

    } catch (error) {

        console.error(
            "START SCREEN ANIMATION ERROR:",
            error
        );
    }
}

const clock = new THREE.Clock();

animate();

startButton.addEventListener(
    "click",
    async () => {

        if (started) return;

        const username =
            (callsignInput?.value || "").trim();

        const password =
            passwordInput?.value || "";

        if (
            !/^[A-Za-z0-9_-]{3,16}$/.test(
                username
            )
        ) {

            if (callsignError) {
                callsignError.textContent =
                    "Callsign must be 3-16 characters: letters, numbers, - or _ only";
            }

            callsignInput?.focus();

            return;
        }

        if (password.length < 6) {

            if (callsignError) {
                callsignError.textContent =
                    "Password must be at least 6 characters";
            }

            passwordInput?.focus();

            return;
        }

        startButton.disabled = true;

        if (callsignError) {
            callsignError.textContent =
                "CONNECTING...";
        }

        try {

            let response;

            try {

                response =
                    await loginPlayer(
                        username,
                        password
                    );

            } catch (loginError) {

                if (loginError.status !== 401) {
                    throw loginError;
                }

                if (callsignError) {
                    callsignError.textContent =
                        "ACCOUNT NOT FOUND. CREATING ACCOUNT...";
                }

                response =
                    await claimUsername(
                        username,
                        password
                    );
            }

            const player = response.player;
            const token = response.token;

            started = true;

            sessionStorage.setItem(
                "gameStarted",
                "true"
            );

            sessionStorage.setItem(
                "authToken",
                token
            );

            sessionStorage.setItem(
                "userId",
                player.userId
            );

            startScreen.style.transition =
                "opacity 1s ease, transform 1s ease";

            startScreen.style.opacity = "0";
            startScreen.style.transform =
                "scale(1.08)";

            setTimeout(() => {

                window.location.href =
                    `../start.html?uid=${encodeURIComponent(
                        player.userId
                    )}`;

            }, 2000);

        } catch (err) {

            startButton.disabled = false;

            if (callsignError) {
                callsignError.textContent =
                    err.message ||
                    "Could not login or create account.";
            }
        }
    }
);

tutorialButton?.addEventListener(
    "click",
    () => {
        window.location.href =
            "../tutorial.html";
    }
);

window.addEventListener(
    "resize",
    () => {

        camera.aspect =
            window.innerWidth /
            window.innerHeight;

        camera.updateProjectionMatrix();

        renderer.setSize(
            window.innerWidth,
            window.innerHeight
        );
    }
);