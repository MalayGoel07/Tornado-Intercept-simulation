import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/*
 * TIV-2 (Tornado Intercept Vehicle 2), rebuilt from reference photos.
 * Axes: front = -Z, right = +X, up = +Y (same as every other vehicle in main.js).
 *
 * Public API (same names/signatures main.js already uses):
 *   buildTIV(group [, opts])                  adds 'tivBody', fixed axles + 6 wheels to `group`, returns the body group
 *   createTIVDeploymentArmor(group [, opts])  skirts, aprons, spikes (call after buildTIV)
 *   deployTIVArmor(armorGroup, t)             pose at progress t (0 = stowed ... 1 = deployed)
 *
 * opts is optional on both: { ground: number, lamps: { head, tail, amber } }
 * (ES modules do not share top-level consts, so ROAD_SURFACE_Y / lightMat from main.js
 *  have to be passed in if you want this file to use them.)
 */

const TIV2_FLIP = false;
const TIV2_DEFAULT_GROUND = -0.03;
const TIV2_TIRE_RADIUS = 0.56;
const TIV2_TIRE_WIDTH = 0.38;
const TIV2_WHEEL_X = 1.07;
const TIV2_AXLES_Z = [-2.45, 1.5, 2.55];
const TIV2_REAL_LIGHTS = false;          // true = 4 extra SpotLights per TIV (forces shader recompiles when remote TIVs appear)
const TIV2_AUTO_UPDATE = true;
const TIV2_ARMOR_DURATION = 3.4;
const TIV2_SKIRT_H = 0.9;
const TIV2_SKIRT_T = 0.07;
const TIV2_SKIRT_CANT = 0.3;              // deployed skirts splay out at the bottom
const TIV2_SKIRT_OUT = 0.05;
const TIV2_HINGE_Y = TIV2_SKIRT_H * Math.cos(TIV2_SKIRT_CANT) + 0.02;   // deployed top edge: bottom edge lands on the ground even with the cant
const TIV2_FRONT_H = 1.0;
const TIV2_FRONT_TRAVEL = 0.32;
const TIV2_FRONT_OFFSET_Y = 0.1;
const TIV2_FRONT_GAP = 0.13;
const TIV2_FRONT_LEAN = 0.32;             // how far the BOTTOM of the front shield slides forward of its top (m)
const TIV2_FLAP_STOW_Y = TIV2_FRONT_H - 0.04 + TIV2_FRONT_TRAVEL + TIV2_FRONT_OFFSET_Y;
const TIV2_SPIKE_DEPTH = 0.35;           // how far the spike tips sink below ground level when deployed (m)
const TIV2_ARCH_FLOOR = 0.9;             // underside height inside the wheel arches
const TIV2_ARCHES = [[-3.05, -1.9, 0.25], [0.95, 3.15, 0.25]]; // [z start, z end, ramp length]

const _tiv2E = new THREE.Euler();
const _tiv2Q = new THREE.Quaternion();
const _tiv2P = new THREE.Vector3();
const _tiv2S = new THREE.Vector3(1, 1, 1);
const _tiv2Up = new THREE.Vector3(0, 1, 0);
const _tiv2D = new THREE.Vector3();
const _tiv2Q2 = new THREE.Quaternion();
let _tiv2Grain = null;
let _tiv2HullTex = null;
let _tiv2Mats = null;
let _tiv2Shared = null;
let _tiv2Hull = null;
let _tiv2Lamps = null;
let _tiv2Decals = null;
let _tiv2WheelMats = null;
const _tiv2WheelGeo = new Map();
let tiv2ActiveArmor = null;

// ========================================
// SMALL HELPERS
// ========================================

function tiv2Clamp(x, a = 0, b = 1) {
    return Math.min(b, Math.max(a, x));
}

function tiv2Ease(x) {
    const t = tiv2Clamp(x);
    return t * t * t * (t * (t * 6 - 15) + 10);
}

function tiv2Lerp(a, b, t) {
    return a + (b - a) * t;
}

function tiv2Opts(opts) {
    const o = opts && typeof opts === 'object' && ('ground' in opts || 'lamps' in opts) ? opts : {};
    return {
        ground: typeof o.ground === 'number' ? o.ground : TIV2_DEFAULT_GROUND,
        lamps: o.lamps || null
    };
}

function tiv2SharedGeo() {
    if (!_tiv2Shared) {
        _tiv2Shared = {
            unitCyl: new THREE.CylinderGeometry(1, 1, 1, 12),
            eye: new THREE.SphereGeometry(1, 10, 8)
        };
    }
    return _tiv2Shared;
}

function tivMatrix(x, y, z, rot = null) {
    _tiv2E.set((rot && rot.x) || 0, (rot && rot.y) || 0, (rot && rot.z) || 0);
    _tiv2Q.setFromEuler(_tiv2E);
    return new THREE.Matrix4().compose(_tiv2P.set(x, y, z), _tiv2Q, _tiv2S);
}

function tivRoundedBox(w, h, d, r = 0.05, seg = 1) {
    const radius = Math.max(0.002, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
    return new RoundedBoxGeometry(w, h, d, seg, radius);
}

function tivGrainTexture() {
    if (_tiv2Grain || typeof document === 'undefined') return _tiv2Grain;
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
    _tiv2Grain = tex;
    return tex;
}

function tivHullTexture() {
    if (_tiv2HullTex || typeof document === 'undefined') return _tiv2HullTex;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#5d6c78'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.08})`; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(20,26,32,${0.05 + Math.random() * 0.12})`; g.fillRect(Math.random() * 256, Math.random() * 153, 1 + Math.random() * 2, 40 + Math.random() * 150); }
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(110,70,40,${0.06 + Math.random() * 0.1})`; g.beginPath(); g.ellipse(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 14, 2 + Math.random() * 8, 0, 0, Math.PI * 2); g.fill(); }
    for (let i = 0; i < 30; i++) { g.fillStyle = 'rgba(200,210,220,0.3)'; g.fillRect(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 30, 1); }
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
    g.strokeRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    _tiv2HullTex = t;
    return t;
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
                mesh.receiveShadow = false;
                if (material === _tiv2Lamps?.tail || material.userData?.vehicleTailLight) {
                    mesh.userData.isGameplayMesh = true;
                }
                target.add(mesh);
            }
            buckets.clear();
        }
    };
}

function tivStrut(batcher, a, b, radius, mat, seg = 8) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(_tiv2Up, dir.normalize());
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    batcher.add(new THREE.CylinderGeometry(radius, radius, len, seg), mat,
        new THREE.Matrix4().compose(mid, quat, _tiv2S));
}

function tivBar(batcher, a, b, size, mat) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    batcher.add(new THREE.BoxGeometry(len + size, size, size), mat,
        new THREE.Matrix4().compose(mid, quat, _tiv2S));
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
// closed hexahedron from two matching quads, each [topStart, topEnd, bottomEnd, bottomStart]
function tiv2Hexa(a, b) {
    const all = [...a, ...b];
    const c = all.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / all.length);
    const verts = [];
    const quad = (p, q, r, s) => {
        const n = new THREE.Vector3().crossVectors(q.clone().sub(p), s.clone().sub(p));
        const m = p.clone().add(q).add(r).add(s).multiplyScalar(0.25).sub(c);
        if (n.dot(m) < 0) [q, s] = [s, q];                       // keep every face wound outward
        verts.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z, p.x, p.y, p.z, r.x, r.y, r.z, s.x, s.y, s.z);
    };
    quad(a[0], a[1], a[2], a[3]);
    quad(b[0], b[1], b[2], b[3]);
    quad(a[0], a[1], b[1], b[0]);
    quad(a[3], a[2], b[2], b[3]);
    quad(a[0], a[3], b[3], b[0]);
    quad(a[1], a[2], b[2], b[1]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    return g;
}

// ========================================
// MATERIALS
// ========================================

function tiv2Materials() {
    if (_tiv2Mats) return _tiv2Mats;
    const grain = tivGrainTexture();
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
    const coat = (color, metalness, roughness, clearcoat, tile, map) => {
    const params = { color, metalness, roughness, clearcoat, clearcoatRoughness: 0.35 };
    if (map) params.map = map;
    return surface(new THREE.MeshPhysicalMaterial(params), tile);
};

    // red / white banded rod (the striped hydraulic rods in the photos)
    let stripeMat = null;
    if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = 8;
        c.height = 64;
        const g = c.getContext('2d');
        for (let i = 0; i < 8; i++) {
            g.fillStyle = i % 2 ? '#e8e6de' : '#c4202a';
            g.fillRect(0, i * 8, 8, 8);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        stripeMat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.25, roughness: 0.45 });
    }

    const hullTex = tivHullTexture();
    _tiv2Mats = {
        paint: coat(0x8f99a2, 0.35, 0.5, 0.25, 1.6, hullTex),
        plate: coat(0x15181b, 0.4, 0.42, 0.35, 1.6),
        armor: std(0x1b1e21, 0.5, 0.45, 1.6),
        armorLight: std(0x2a2e32, 0.6, 0.4, 1.6),
        plateTrim: std(0x30363a, 0.9, 0.26),
        steel: std(0x7a8085, 0.85, 0.32),
        darkSteel: std(0x2c2f32, 0.8, 0.4, 1.6),
        chrome: std(0xb9bfc4, 0.95, 0.14),
        mesh: std(0x08090a, 0.7, 0.6),
        rubber: std(0x0b0b0c, 0.1, 0.9),
        red: coat(0xb01820, 0.3, 0.4, 0.5),
        hazRed: std(0xc4202a, 0.2, 0.45),
        hazWhite: std(0xe2e2dc, 0.2, 0.5),
        white: std(0xd8d8d4, 0.2, 0.5),
        dome: std(0x1d2024, 0.55, 0.32, 1.2),
        interior: new THREE.MeshStandardMaterial({ color: 0x06080a, metalness: 0.2, roughness: 0.8, side: THREE.DoubleSide }),
        glass: new THREE.MeshPhysicalMaterial({
            color: 0x1c2a33, metalness: 0.3, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03,
            transparent: false, opacity: 0.68, side: THREE.DoubleSide
        }),
        glassBlue: new THREE.MeshPhysicalMaterial({
            color: 0x16283f, metalness: 0.3, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03,
            transparent: true, opacity: 0.72, side: THREE.DoubleSide
        }),
        hydBarrel: new THREE.MeshStandardMaterial({ color: 0xa8141c, metalness: 0.45, roughness: 0.35 }),
        hydRod: new THREE.MeshStandardMaterial({ color: 0xc4cacf, metalness: 0.95, roughness: 0.12 }),
        hydStripe: stripeMat,
    };
    return _tiv2Mats;
}

function tiv2LampMaterials(custom) {
    if (!_tiv2Lamps) {
        const emissive = (color, emissive, intensity) =>
            new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: intensity, roughness: 0.3 });
        _tiv2Lamps = {
            head: emissive(0xfff2d0, 0xffe0a0, 0.9),
            tail: emissive(0xff2a2a, 0xff1010, 0.9),
            amber: emissive(0xff9a1f, 0xff6a00, 0.8),
            redBeacon: new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff0000, emissiveIntensity: 4, metalness: 0.3, roughness: 0.2 }),
            amberBeacon: new THREE.MeshStandardMaterial({ color: 0x665500, emissive: 0xffcc00, emissiveIntensity: 3, metalness: 0.3, roughness: 0.2 })
        };
        for (const material of [_tiv2Lamps.redBeacon, _tiv2Lamps.amberBeacon]) {
            material.userData.emergencyBeacon = true;
            material.userData.beaconBaseIntensity = material.emissiveIntensity;
        }
        _tiv2Lamps.redBeacon.userData.beaconColor = 'red';
        _tiv2Lamps.amberBeacon.userData.beaconColor = 'amber';
    }
    return custom ? Object.assign({}, _tiv2Lamps, custom) : _tiv2Lamps;
}

// plain "TIV 2" plate and "TIV" wordmark for the rear panel (canvas only exists in a browser)
function tiv2DecalMaterials() {
    if (_tiv2Decals) return _tiv2Decals;
    const make = (w, h, paint) => {
        if (typeof document === 'undefined') return null;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        paint(c.getContext('2d'), w, h);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        return t;
    };
    const plateTex = make(256, 128, (g, w, h) => {
        g.fillStyle = '#ecebe4';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#5a1f78';
        g.lineWidth = 6;
        g.strokeRect(5, 5, w - 10, h - 10);
        g.fillStyle = '#2a2a2e';
        g.font = 'bold 66px Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('TIV 2', w / 2, h / 2 + 4);
    });
    const wordTex = make(512, 128, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        g.fillStyle = '#d6d1c0';
        g.font = 'bold 104px Georgia, serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('TIV', w / 2, h / 2 - 6);
        g.fillStyle = '#6b2b8f';
        g.fillRect(w * 0.12, h - 18, w * 0.76, 8);
    });
    _tiv2Decals = {
        plate: new THREE.MeshStandardMaterial({ map: plateTex, color: plateTex ? 0xffffff : 0xeeeeea, roughness: 0.55 }),
        word: new THREE.MeshStandardMaterial({ map: wordTex, color: wordTex ? 0xffffff : 0x8a8575, roughness: 0.6, transparent: !!wordTex })
    };
    return _tiv2Decals;
}

function tiv2WheelMaterials() {
    if (!_tiv2WheelMats) {
        _tiv2WheelMats = {
            tire: new THREE.MeshStandardMaterial({ color: 0x0c0d0e, metalness: 0.1, roughness: 0.95 }),
            tread: new THREE.MeshStandardMaterial({ color: 0x1a1c1e, metalness: 0.1, roughness: 1 }),
            rim: new THREE.MeshStandardMaterial({ color: 0x6d7276, metalness: 0.9, roughness: 0.3 }),
            hub: new THREE.MeshStandardMaterial({ color: 0xb5babe, metalness: 0.95, roughness: 0.2 })
        };
    }
    return _tiv2WheelMats;
}

// ========================================
// HULL: lofted stations with tumblehome and wheel arches
// ========================================

//   z      yb    wb    wl    yl    wu    ws    ys    wt    yt
//   (bottom y / half-widths: bottom, lower side, belt, shoulder, roof / heights: lower side top, shoulder, roof)
const TIV2_BASE_TABLE = [
    // z, yb, wb, wl, yl, wu, ws, ys, wt, yt
    [-4.60, 0.19, 0.95, 1.05, 0.92, 1.02, 0.98, 1.04, 0.78, TIV2_FLAP_STOW_Y],
    [-4.15, 0.29, 1.45, 1.55, 1.17, 1.53, 1.50, 1.29, 1.15, 1.37],
    [-2.40, 0.40, 1.55, 1.62, 1.42, 1.60, 1.56, 1.68, 1.30, 1.84],
    [-2.28, 0.40, 1.55, 1.62, 1.44, 1.60, 1.56, 1.70, 1.28, 1.88],
    [-1.85, 0.42, 1.42, 1.50, 1.28, 1.48, 1.20, 2.12, 1.00, 2.50],
    [-0.20, 0.42, 1.42, 1.50, 1.28, 1.48, 1.16, 2.14, 0.96, 2.52],
    [1.10, 0.42, 1.42, 1.50, 1.28, 1.46, 1.14, 2.14, 0.94, 2.52],
    [2.50, 0.42, 1.42, 1.48, 1.28, 1.44, 1.12, 2.10, 0.92, 2.48],
    [3.40, 0.44, 1.34, 1.42, 1.18, 1.36, 1.14, 1.85, 0.96, 2.05],
    [4.00, 0.45, 1.20, 1.28, 1.05, 1.24, 1.06, 1.55, 0.88, 1.62],
    [4.30, 0.46, 1.14, 1.20, 0.98, 1.16, 1.00, 1.42, 0.84, 1.50]
];
const TIV2_KEYS = ['yb', 'wb', 'wl', 'yl', 'wu', 'ws', 'ys', 'wt', 'yt'];

function tiv2BuildStations() {
    const rnd = (v) => Math.round(v * 1000) / 1000;
    const zs = new Set(TIV2_BASE_TABLE.map(r => rnd(r[0])));
    for (const [a, b, r] of TIV2_ARCHES) [a - r, a, b, b + r].forEach(z => zs.add(rnd(z)));
    const base = (z, k) => {
        const t = TIV2_BASE_TABLE;
        if (z <= t[0][0]) return t[0][k];
        for (let i = 0; i < t.length - 1; i++) {
            if (z <= t[i + 1][0]) {
                const f = (z - t[i][0]) / (t[i + 1][0] - t[i][0]);
                return t[i][k] + (t[i + 1][k] - t[i][k]) * f;
            }
        }
        return t[t.length - 1][k];
    };
    const lift = (z) => {
        let k = 0;
        for (const [a, b, r] of TIV2_ARCHES) {
            if (z >= a && z <= b) k = 1;
            else if (z > a - r && z < a) k = Math.max(k, (z - (a - r)) / r);
            else if (z > b && z < b + r) k = Math.max(k, 1 - (z - b) / r);
        }
        return k;
    };
    return [...zs].sort((p, q) => p - q).map(z => {
        const s = { z };
        TIV2_KEYS.forEach((key, i) => { s[key] = base(z, i + 1); });
        s.yb = s.yb + (TIV2_ARCH_FLOOR - s.yb) * lift(z);
        return s;
    });
}

function tiv2HullModel() {
    if (_tiv2Hull) return _tiv2Hull;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const lerpV = (a, b, t) => a.clone().lerp(b, t);
    const table = tiv2BuildStations();

    const at = (zIn, key) => {
        const z = tiv2Clamp(zIn, table[0].z, table[table.length - 1].z);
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

    // ring point order (right side bottom->top, then left side top->bottom):
    // 0 bottom edge, 1 lower chamfer top, 2 lower side top, 3 belt, 4 shoulder, 5 roof corner | mirrored 6..11
    // edges: 0 chamfer, 1 lower side, 2 belt step, 3 sloped upper side, 4 roof chamfer, 5 roof
    const ringOf = (s) => {
        const yc = s.yb + Math.min(0.2, (s.yl - s.yb) * 0.5);
        const right = [
            [s.wb, s.yb],
            [s.wl, yc],
            [s.wl, s.yl],
            [s.wu, s.yl + 0.04],
            [s.ws, s.ys],
            [s.wt, s.yt]
        ];
        const left = right.map(([x, y]) => [-x, y]).reverse();
        return [...right, ...left].map(([x, y]) => V(x, y, s.z));
    };

    const stationAt = (z) => {
        const s = { z };
        for (const k of TIV2_KEYS) s[k] = at(z, k);
        return s;
    };

    const R = (edge, z, u, s = 1) => {
        const ring = ringOf(stationAt(z));
        const p = lerpV(ring[edge], ring[edge + 1], u);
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
                    if (front) tri(c, q, p); else tri(c, p, q);
                }
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        return toCreasedNormals(g, 0.5);
    };

    _tiv2Hull = { table, KEYS: TIV2_KEYS, at, stationAt, ringOf, R, loft, V, lerpV };
    return _tiv2Hull;
}

// ========================================
// MODELING TOOLS (bound to a batcher)
// ========================================

function tiv2Tools(body, M) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const lerpV = (a, b, t) => a.clone().lerp(b, t);
    const boltGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.02, 6);

    const put = (geo, mat, p = [0, 0, 0], r = null) =>
        body.add(geo, mat, tivMatrix(p[0], p[1], p[2], r ? { x: r[0], y: r[1], z: r[2] } : null));
    const box = (w, h, d, mat, p, r) => put(new THREE.BoxGeometry(w, h, d), mat, p, r);
    const rbox = (w, h, d, mat, p, r, radius = 0.02) => put(tivRoundedBox(w, h, d, radius), mat, p, r);
    const cyl = (rt, rb, h, seg, mat, p, r) => put(new THREE.CylinderGeometry(rt, rb, h, seg), mat, p, r);
    const plane = (w, h, mat, p, r) => put(new THREE.PlaneGeometry(w, h), mat, p, r);
    const rod = (a, b, radius, mat, seg = 8) => tivStrut(body, a, b, radius, mat, seg);
    const bar = (a, b, size, mat) => tivBar(body, a, b, size, mat);
    const bolt = (p, dir, mat) => {
        const q = new THREE.Quaternion().setFromUnitVectors(_tiv2Up, dir.clone().normalize());
        body.add(boltGeo, mat || M.steel, new THREE.Matrix4().compose(V(p[0], p[1], p[2]), q, _tiv2S));
    };
    const slab = (a, b, c, d, thick, mat, hint) =>
        body.add(tivSlabGeometry(a, b, c, d, thick, hint), mat, new THREE.Matrix4());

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
        for (const t of options.uprights || []) bar(lift(lerpV(a, b, t), 0.02), lift(lerpV(d, c, t), 0.02), size * 0.8, frameMat);
        for (const t of options.rails || []) bar(lift(lerpV(a, d, t), 0.02), lift(lerpV(b, c, t), 0.02), size * 0.8, frameMat);
        if (options.grate) {
            for (let g = 1; g <= options.grate; g++) {
                const t = g / (options.grate + 1);
                bar(lift(lerpV(a, d, t), 0.05), lift(lerpV(b, c, t), 0.05), 0.02, M.mesh);
            }
        }
    };

    return { put, box, rbox, cyl, plane, rod, bar, bolt, slab, framedPanel };
}

function tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s = 1) {
    P.slab(hull.R(edge, z0, u0, s), hull.R(edge, z1, u0, s), hull.R(edge, z1, u1, s), hull.R(edge, z0, u1, s), thick, mat, hint);
}

function tiv2AddSpot(parent, color, intensity, distance, angle, pos, targetPos) {
    const spot = new THREE.SpotLight(color, intensity, distance, angle, 0.35, 1.5);
    spot.position.set(pos[0], pos[1], pos[2]);
    spot.target.position.set(targetPos[0], targetPos[1], targetPos[2]);
    parent.add(spot);
    parent.add(spot.target);
    return spot;
}

// ========================================
// WHEELS (visible through the new arches)
// ========================================

function tiv2WheelGeometry(side) {
    if (_tiv2WheelGeo.has(side)) return _tiv2WheelGeo.get(side);
    const r = TIV2_TIRE_RADIUS;
    const w = TIV2_TIRE_WIDTH;
    const PI = Math.PI;

    const tire = new THREE.CylinderGeometry(r, r, w, 28, 1);
    tire.rotateZ(PI / 2);

    const treadList = [];
    const N = 22;
    for (let i = 0; i < N; i++) {
        const g = new THREE.BoxGeometry(w * 1.02, r * 0.07, r * 0.2);
        g.translate(0, r, 0);
        g.rotateX((i / N) * PI * 2);
        treadList.push(g);
    }
    const treads = mergeGeometries(treadList);
    treadList.forEach(g => g.dispose());

    const rim = new THREE.CylinderGeometry(r * 0.6, r * 0.6, w + 0.03, 20);
    rim.rotateZ(PI / 2);

    const hubList = [];
    const hub = new THREE.CylinderGeometry(r * 0.22, r * 0.26, 0.06, 16);
    hub.rotateZ(PI / 2);
    hub.translate(side * (w / 2 + 0.03), 0, 0);
    hubList.push(hub);
    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * PI * 2;
        const nut = new THREE.CylinderGeometry(0.022, 0.022, 0.04, 6);
        nut.rotateZ(PI / 2);
        nut.translate(side * (w / 2 + 0.02), Math.cos(a) * r * 0.38, Math.sin(a) * r * 0.38);
        hubList.push(nut);
    }
    const hubs = mergeGeometries(hubList);
    hubList.forEach(g => g.dispose());

    const out = { tire, treads, rim, hub: hubs };
    _tiv2WheelGeo.set(side, out);
    return out;
}

function tiv2AddWheel(target, x, y, z) {
    const geo = tiv2WheelGeometry(x > 0 ? 1 : -1);
    const W = tiv2WheelMaterials();
    const wheelGroup = new THREE.Group();
    const spin = new THREE.Group();
    for (const [g, m] of [[geo.tire, W.tire], [geo.treads, W.tread], [geo.rim, W.rim], [geo.hub, W.hub]]) {
        const mesh = new THREE.Mesh(g, m);
        mesh.castShadow = true;
        spin.add(mesh);
    }
    wheelGroup.add(spin);
    wheelGroup.position.set(x, y, z);
    wheelGroup.userData.spin = spin;
    wheelGroup.userData.isFront = z < 0;
    wheelGroup.userData.spinRadius = TIV2_TIRE_RADIUS;
    wheelGroup.userData.isVehicleWheel = true;
    target.add(wheelGroup);
}

// ========================================
// BODY
// ========================================

function buildTIV(group, opts) {
    const o = tiv2Opts(opts);
    const M = tiv2Materials();
    const L = tiv2LampMaterials(o.lamps);
    const D = tiv2DecalMaterials();
    const hull = tiv2HullModel();

    const bodyGroup = new THREE.Group();
    bodyGroup.name = 'tivBody';
    bodyGroup.position.y = o.ground;
    group.add(bodyGroup);

    const axleGroup = new THREE.Group();
    axleGroup.name = 'tivAxles';
    axleGroup.position.y = o.ground;
    axleGroup.rotation.y = TIV2_FLIP ? Math.PI : 0;
    axleGroup.userData.isDeployPart = true;
    group.add(axleGroup);
    const axleBatcher = tivBatcher(axleGroup);
    const axles = Object.assign({ group: axleGroup, batcher: axleBatcher }, tiv2Tools(axleBatcher, M));

    const parts = {};
    for (const name of ['hull', 'nose', 'cab', 'sides', 'rear', 'roof', 'turret', 'underbody']) {
        const g = new THREE.Group();
        g.name = 'tiv_' + name;
        bodyGroup.add(g);
        const batcher = tivBatcher(g);
        parts[name] = Object.assign({ group: g, batcher }, tiv2Tools(batcher, M));
    }

    const ctx = { PI: Math.PI, V: hull.V, hull, M, L, D, parts, bodyGroup, axles };

    parts.hull.put(hull.loft([3, 4, 5, 6, 7], false), M.paint);
    parts.hull.put(hull.loft([0, 1, 2, 8, 9, 10, 11], false), M.armor);
    parts.hull.put(hull.loft([], true), M.armor);

    buildTIV2Nose(ctx);
    buildTIV2Cab(ctx);
    buildTIV2Sides(ctx);
    buildTIV2Rear(ctx);
    buildTIV2Roof(ctx);
    buildTIV2Turret(ctx);
    buildTIV2Underbody(ctx);
    buildTIV2Extras(ctx);
    for (const p of Object.values(parts)) p.batcher.flush();
    axleBatcher.flush();
    for (const axlePart of axleGroup.children) axlePart.userData.isDeployPart = true;

    const wheelY = o.ground + TIV2_TIRE_RADIUS;
    for (const x of [-TIV2_WHEEL_X, TIV2_WHEEL_X]) {
        for (const z of TIV2_AXLES_Z) tiv2AddWheel(group, x, wheelY, TIV2_FLIP ? -z : z);
    }

    bodyGroup.rotation.y = TIV2_FLIP ? Math.PI : 0;
    return bodyGroup;
}

// ---- nose: hood, power bulge, vents, intake strip, chin + tow loops ----
function buildTIV2Nose(ctx) {
    const { V, hull, M, parts } = ctx;
    const P = parts.nose;
    const { box, rbox, cyl, put, bolt } = P;
    const R = hull.R;
    const yTop = z => hull.at(z, 'yt');
    const pitch = Math.atan2(yTop(-3.2) - yTop(-4.3), 1.1);               // hood rises toward the windshield
    const onHood = (x, z, lift) => [x, yTop(z) + lift, z];
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);

    // hood plate (now stops before the windshield) + fasteners
    patch(5, -4.42, -3.2, 0.1, 0.9, 0.03, M.plate, V(0, 1, 0));
    for (const z of [-4.3, -3.9, -3.5, -3.3]) {
        for (const u of [0.12, 0.88]) {
            const p = R(5, z, u);
            bolt([p.x, p.y + 0.035, p.z], V(0, 1, 0));
        }
    }

    // raised power bulge down the hood centre
    {
        const za = -4.2, zb = -3.3, du = 0.15;
        const base = [R(5, za, 0.5 - du), R(5, za, 0.5 + du), R(5, zb, 0.5 + du), R(5, zb, 0.5 - du)]
            .map(p => p.add(V(0, 0.03, 0)));
        const c = base.reduce((a, p) => a.add(p), V(0, 0, 0)).multiplyScalar(0.25);
        const top = base.map(p => V(c.x + (p.x - c.x) * 0.7, p.y + 0.09, c.z + (p.z - c.z) * 0.8));
        put(tiv2Hexa(base, top), M.paint);
    }

    // louvered vent banks either side of the bulge
    for (const s of [-1, 1]) {
        const zc = -3.74, x = s * 0.82;
        rbox(0.5, 0.025, 0.74, M.darkSteel, onHood(x, zc, 0.04), [-pitch, 0, 0], 0.01);
        for (let i = 0; i < 6; i++) {
            box(0.42, 0.018, 0.05, M.steel, onHood(x, zc - 0.28 + i * 0.112, 0.075), [-pitch + 0.45, 0, 0]);
        }
    }

    // hood latches + windshield cowl strip
    for (const s of [-1, 1]) {
        const [lx, ly, lz] = onHood(s * 0.42, -4.34, 0.05);
        rbox(0.12, 0.04, 0.14, M.steel, [lx, ly, lz], [-pitch, 0, 0], 0.012);
        cyl(0.018, 0.018, 0.16, 8, M.darkSteel, [lx, ly + 0.03, lz], [0, 0, Math.PI / 2]);
    }
    rbox(2.0, 0.07, 0.1, M.darkSteel, onHood(0, -3.14, 0.055), [-pitch, 0, 0], 0.025);

    // engine intake strip on the hull face, visible above the shield once it is lowered
    const fz = -4.6;
    rbox(1.42, 0.3, 0.05, M.darkSteel, [0, 1.21, fz - 0.02], [0, 0, 0], 0.02);
    box(1.3, 0.22, 0.02, M.mesh, [0, 1.21, fz - 0.05]);
    for (let i = 0; i < 6; i++) box(1.28, 0.02, 0.035, M.steel, [0, 1.11 + i * 0.04, fz - 0.065], [0.4, 0, 0]);

    // chin rail, splitter and red tow loops (visible under the stowed shield)
    rbox(1.9, 0.07, 0.1, M.darkSteel, [0, 0.25, -4.58], [0, 0, 0], 0.02);
    rbox(1.95, 0.14, 0.2, M.darkSteel, [0, 0.09, -4.72], [0, 0, 0], 0.02);
    for (const s of [-1, 1]) {
        box(0.1, 0.12, 0.2, M.darkSteel, [s * 0.55, 0.2, -4.64]);
        put(new THREE.TorusGeometry(0.07, 0.018, 6, 14), M.red, [s * 0.55, 0.2, -4.76]);
    }
}

// ---- cab: raked windshield, sloped side windows, doors, mirrors -----------
function buildTIV2Cab(ctx) {
    const { V, hull, M, parts } = ctx;
    const P = parts.cab;
    const { rbox, cyl, rod, bar, bolt, framedPanel } = P;
    const R = hull.R;
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);

    // big raked windshield split by a centre post and two rails (photo 2)
    framedPanel(R(5, -3.0, 0.06), R(5, -3.0, 0.94), R(5, -1.92, 0.94), R(5, -1.92, 0.06),
        V(0, 1, -0.5), M.plateTrim, { size: 0.09, uprights: [0.5], rails: [0.34, 0.67], glass: M.glassBlue });
    patch(5, -1.98, -1.72, 0.03, 0.97, 0.06, M.plate, V(0, 1, 0));   // roof visor

    for (const s of [-1, 1]) {
        patch(3, -3.02, -1.86, 0.03, 0.97, 0.04, M.plate, V(s, 0, 0), s);
        patch(4, -3.0, -1.86, 0.05, 0.95, 0.03, M.armorLight, V(s, 0.5, 0), s);

        // two side windows per door, set into the sloped wall
        for (const [z0, z1] of [[-1.7, -0.7], [-0.4, 0.62]]) {
            framedPanel(R(3, z0, 0.3, s), R(3, z1, 0.3, s), R(3, z1, 0.84, s), R(3, z0, 0.84, s),
                V(s, 0, 0), M.plateTrim, { size: 0.06, uprights: [0.5], grate: 2 });
        }

        for (const z of [-1.84, -0.53, 0.77]) {
            const a = R(3, z, 0, s);
            const b = R(3, z, 1, s);
            bar(V(a.x + s * 0.02, a.y, a.z), V(b.x + s * 0.02, b.y, b.z), 0.04, M.darkSteel);
        }
        for (const z of [-1.82, -0.5]) {
            for (const u of [0.12, 0.88]) {
                const p = R(3, z, u, s);
                cyl(0.03, 0.03, 0.13, 8, M.steel, [p.x + s * 0.035, p.y, p.z]);
            }
        }
        for (const z of [-0.68, 0.62]) {
            const p = R(3, z, 0.17, s);
            rbox(0.05, 0.05, 0.22, M.steel, [p.x + s * 0.04, p.y, p.z], [0, 0, 0], 0.012);
        }
        for (const z of [-1.6, -1.3, -1.0, -0.7, -0.3, 0.0, 0.3, 0.6]) {
            const p = R(3, z, 0.06, s);
            bolt([p.x + s * 0.03, p.y, p.z], V(s, 0, 0));
        }

        // long-arm mirror
        const m0 = R(3, -1.84, 0.62, s);
        rod(V(m0.x, m0.y, m0.z), V(m0.x + s * 0.42, m0.y + 0.1, m0.z - 0.12), 0.02, M.steel, 6);
        rbox(0.1, 0.34, 0.2, M.darkSteel, [m0.x + s * 0.46, m0.y + 0.1, m0.z - 0.14], [0, s * 0.2, 0], 0.03);
        rod(V(m0.x, m0.y - 0.34, m0.z), V(m0.x + s * 0.4, m0.y - 0.05, m0.z - 0.12), 0.015, M.steel, 6);
    }
}

// ---- sides: sill beam, wheel-arch trim, side plates --------------------------
function buildTIV2Sides(ctx) {
    const { V, hull, M, parts } = ctx;
    const P = parts.sides;
    const { rbox, bar, bolt, box } = P;
    const R = hull.R;
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);

    for (const s of [-1, 1]) {
        bar(V(s * 1.535, 1.295, -3.05), V(s * 1.535, 1.295, 2.5), 0.05, M.plateTrim);          // belt ledge

        // structural sill that carries the skirt hinges (visible even with the skirts up)
        bar(V(s * 1.49, 0.5, -3.3), V(s * 1.49, 0.5, 3.45), 0.12, M.darkSteel);
        for (const z of [-3.1, -1.8, -0.9, 0.4, 0.82, 3.2, 3.5]) {
            rbox(0.1, 0.56, 0.1, M.darkSteel, [s * 1.45, 0.82, z], [0, 0, 0], 0.02);
        }

        // angular wheel-arch lips
        for (const [a, b] of [[-3.05, -1.9], [0.95, 3.15]]) {
            const y = TIV2_ARCH_FLOOR + 0.02;
            bar(V(s * 1.42, y, a), V(s * 1.42, y, b), 0.06, M.plateTrim);
        }

        patch(3, 0.9, 2.45, 0.08, 0.92, 0.035, M.plate, V(s, 0, 0), s);
        patch(4, 0.0, 2.45, 0.06, 0.94, 0.03, M.armorLight, V(s, 0.5, 0), s);
        for (let i = 0; i < 4; i++) {
            const p = R(3, 1.2 + i * 0.3, 0.6, s);
            box(0.03, 0.22, 0.14, M.mesh, [p.x + s * 0.04, p.y, p.z]);
        }
        for (const z of [1.0, 1.35, 1.7, 2.05, 2.4]) {
            for (const u of [0.15, 0.85]) {
                const p = R(3, z, u, s);
                bolt([p.x + s * 0.038, p.y, p.z], V(s, 0, 0));
            }
        }
        // vertical reinforcement bars at the cab/cargo joints
        for (const z of [0.83, 2.5]) {
            const a = R(3, z, 0, s);
            const b = R(3, z, 1, s);
            rbox(0.06, b.y - a.y, 0.08, M.plateTrim, [a.x + s * 0.03, (a.y + b.y) / 2, z], [0, 0, 0], 0.015);
        }
        // grab handle behind the rear door
        const g0 = R(3, 0.9, 0.15, s);
        const g1 = R(3, 0.9, 0.7, s);
        bar(V(g0.x + s * 0.09, g0.y, g0.z), V(g1.x + s * 0.09, g1.y, g1.z), 0.03, M.steel);
    }
}

// ---- rear: big sloped window, door seams, lamps, plate, bumper --------------------
function buildTIV2Rear(ctx) {
    const { PI, V, hull, M, L, D, parts } = ctx;
    const P = parts.rear;
    const { box, rbox, cyl, bar, bolt, plane, framedPanel } = P;
    const R = hull.R;
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);

    // large sloped rear window (photo 1)
    framedPanel(R(5, 3.2, 0.1), R(5, 3.2, 0.9), R(5, 3.95, 0.9), R(5, 3.95, 0.1),
        V(0, 1, 0.8), M.plateTrim, { size: 0.08, uprights: [0.5], rails: [0.5], glass: M.glassBlue });
    patch(5, 2.6, 3.12, 0.08, 0.92, 0.035, M.plate, V(0, 1, 0.4));

    rbox(2.36, 0.22, 0.16, M.darkSteel, [0, 0.57, 4.38], [0, 0, 0], 0.04);
    for (let x = -1.0; x <= 1.01; x += 0.25) bolt([x, 0.64, 4.462], V(0, 0, 1));

    // door seams, hinges, handle
    bar(V(0, 0.7, 4.318), V(0, 1.4, 4.318), 0.04, M.darkSteel);
    bar(V(-1.1, 0.9, 4.318), V(1.1, 0.9, 4.318), 0.05, M.plateTrim);
    for (const s of [-1, 1]) {
        bar(V(s * 1.08, 0.7, 4.318), V(s * 1.08, 1.4, 4.318), 0.05, M.plateTrim);
        for (const y of [0.78, 1.32]) cyl(0.03, 0.03, 0.14, 8, M.steel, [s * 1.1, y, 4.335]);
        rbox(0.05, 0.3, 0.05, M.steel, [s * 0.12, 1.08, 4.34], [0, 0, 0], 0.012);

        // tall red tail-lamp bars at the corners, small amber/white lamps below
        rbox(0.1, 0.5, 0.07, L.tail, [s * 0.96, 0.95, 4.335], [0, 0, 0], 0.02);
        rbox(0.12, 0.1, 0.06, L.amber, [s * 0.8, 0.72, 4.33], [0, 0, 0], 0.02);
        box(0.12, 0.08, 0.05, M.hazWhite, [s * 0.3, 0.77, 4.33]);

        // mud flaps behind the tandem
        box(0.55, 0.05, 0.08, M.darkSteel, [s * 1.05, 0.44, 3.27]);
        rbox(0.5, 0.4, 0.035, M.rubber, [s * 1.05, 0.24, 3.29], [0, 0, 0], 0.01);
    }
    plane(0.5, 0.25, D.plate, [0, 1.12, 4.322]);
    plane(0.95, 0.24, D.word, [0, 0.8, 4.322]);

    patch(5, 3.18, 3.98, 0.0, 0.1, 0.03, M.plate, V(0, 1, 0.4));
    for (const z of [2.7, 3.05]) {
        for (const u of [0.14, 0.5, 0.86]) {
            const p = hull.R(5, z, u);
            bolt([p.x, p.y + 0.04, p.z], V(0, 1, 0.3));
        }
    }
    for (const s of [-1, 1]) patch(3, 2.55, 3.95, 0.06, 0.94, 0.03, M.plate, V(s, 0, 0.2), s);
}

// ---- roof gear -------------------------------------------------------------
function buildTIV2Roof(ctx) {
    const { PI, V, hull, M, L, parts, bodyGroup } = ctx;
    const P = parts.roof;
    const { rbox, cyl, rod, bar } = P;
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);
    const ry = (z) => hull.at(z, 'yt');

    patch(5, -1.7, -0.4, 0.06, 0.94, 0.03, M.plate, V(0, 1, 0));
    patch(5, 1.4, 2.4, 0.06, 0.94, 0.03, M.plate, V(0, 1, 0));

    // front light bar + beacons
    rbox(1.5, 0.1, 0.14, M.darkSteel, [0, ry(-1.72) + 0.06, -1.72], [0, 0, 0], 0.03);
    [-0.6, -0.3, 0, 0.3, 0.6].forEach((x, i) => rbox(0.26, 0.06, 0.09, i % 2 ? L.amber : L.tail, [x, ry(-1.72) + 0.11, -1.72], [0, 0, 0], 0.015));
    for (const s of [-1, 1]) {
        cyl(0.13, 0.15, 0.16, 12, M.darkSteel, [s * 0.72, ry(-1.55) + 0.08, -1.55]);
        cyl(0.095, 0.095, 0.04, 16, L.redBeacon, [s * 0.72, ry(-1.55) + 0.18, -1.55]);
        // rear corner lamps (photo 1)
        cyl(0.075, 0.09, 0.07, 10, M.darkSteel, [s * 0.62, ry(3.0) + 0.04, 3.0]);
        cyl(0.06, 0.06, 0.04, 12, L.redBeacon, [s * 0.62, ry(3.0) + 0.1, 3.0]);
        cyl(0.1, 0.12, 0.14, 12, M.darkSteel, [s * 0.7, ry(2.1) + 0.07, 2.1]);
        cyl(0.075, 0.075, 0.04, 16, L.amberBeacon, [s * 0.7, ry(2.1) + 0.16, 2.1]);
        // tactical rails
        bar(V(s * 0.8, ry(0) + 0.1, -1.3), V(s * 0.8, ry(0) + 0.1, 2.2), 0.05, M.plateTrim);
        for (const z of [-1.3, -0.2, 0.9, 1.6, 2.2]) cyl(0.025, 0.025, 0.1, 8, M.steel, [s * 0.8, ry(z) + 0.05, z]);
    }

    // thick main mast with a camera on top (photos 1 and 2), anemometer boom, whips
    {
        const x = -0.6;
        const z = -0.8;
        const y0 = ry(z);
        cyl(0.1, 0.12, 0.1, 12, M.darkSteel, [x, y0 + 0.05, z]);
        cyl(0.04, 0.05, 2.4, 10, M.rubber, [x, y0 + 1.25, z]);
        P.box(0.14, 0.12, 0.2, M.darkSteel, [x, y0 + 2.5, z]);
        cyl(0.045, 0.045, 0.1, 10, M.chrome, [x, y0 + 2.58, z - 0.04], [PI / 2, 0, 0]);
        rod(V(x, y0 + 1.7, z), V(x + 0.5, y0 + 1.7, z), 0.016, M.steel, 6);
        P.put(new THREE.SphereGeometry(0.05, 8, 6), M.darkSteel, [x + 0.5, y0 + 1.7, z]);
        P.put(new THREE.SphereGeometry(0.05, 8, 6), M.darkSteel, [x + 0.5, y0 + 1.7, z + 0.0]);
    }
    for (const [x, z, h] of [[0.5, 1.9, 1.8], [-0.2, 2.3, 1.3], [0.3, 2.45, 1.0]]) {
        cyl(0.05, 0.06, 0.1, 10, M.darkSteel, [x, ry(z) + 0.05, z]);
        rod(V(x, ry(z) + 0.1, z), V(x, ry(z) + 0.1 + h, z), 0.014, M.steel, 6);
    }
    // chunky black cylinder antenna (photo 1, right side)
    cyl(0.07, 0.08, 0.95, 10, M.rubber, [0.78, ry(1.5) + 0.48, 1.5]);
    cyl(0.085, 0.085, 0.06, 10, M.white, [0.78, ry(1.5) + 0.98, 1.5]);
    rbox(0.5, 0.05, 0.4, M.armorLight, [-0.3, ry(-1.05) + 0.04, -1.05], [0, 0, 0], 0.012);

    if (TIV2_REAL_LIGHTS) {
        for (const s of [-1, 1]) {
            tiv2AddSpot(bodyGroup, 0xff0000, 10, 7, PI / 10, [s * 0.72, ry(-1.55) + 0.2, -1.55], [s * 0.72, ry(-1.55) + 0.05, -8]);
            tiv2AddSpot(bodyGroup, 0xffcc00, 7, 5, PI / 9, [s * 0.7, 0.86, -4.42], [s * 0.7, 0.7, -9]);
        }
    }
}

// ---- dome turret -------------------------------------------------------------
function buildTIV2Turret(ctx) {
    const { PI, V, hull, M, parts } = ctx;
    const P = parts.turret;
    const { cyl, rbox, framedPanel } = P;
    const lerpV = hull.lerpV;
    const tz = 0.45;
    const canopyY0 = 2.62;
    const canopyY1 = 3.12;
    const canopyRb = 0.8;
    const canopyRt = 0.6;

    cyl(0.9, 0.9, 0.08, 8, M.steel, [0, 2.58, tz], [0, PI / 8, 0]);
    cyl(canopyRt, canopyRb, canopyY1 - canopyY0, 8, M.darkSteel, [0, (canopyY0 + canopyY1) / 2, tz], [0, PI / 8, 0]);
    cyl(0.4, 0.6, 0.16, 8, M.dome, [0, 3.2, tz], [0, PI / 8, 0]);
    rbox(0.7, 0.06, 0.1, M.red, [0, 3.31, tz - 0.12], [0.2, 0, 0], 0.02);

    const vert = (ang, r, y) => V(Math.sin(ang) * r, y, tz + Math.cos(ang) * r);
    for (let m = 1; m < 8; m++) {
        const c = m * PI / 4;
        const b0 = vert(c - PI / 8, canopyRb, canopyY0);
        const b1 = vert(c + PI / 8, canopyRb, canopyY0);
        const t1 = vert(c + PI / 8, canopyRt, canopyY1);
        const t0 = vert(c - PI / 8, canopyRt, canopyY1);
        const pick = (u, v) => lerpV(lerpV(b0, b1, u), lerpV(t0, t1, u), v);
        framedPanel(pick(0.14, 0.14), pick(0.86, 0.14), pick(0.86, 0.88), pick(0.14, 0.88),
            V(Math.sin(c) * 0.93, 0.36, Math.cos(c) * 0.93), M.armor,
            { size: 0.04, glass: M.glassBlue, uprights: (m >= 3 && m <= 5) ? [0.5] : [] });
    }
}

// ---- undercarriage (visible now that the wheel arches are open) -----------
function buildTIV2Underbody(ctx) {
    const { PI, M, parts, axles } = ctx;
    const { cyl, rbox } = parts.underbody;
    cyl(0.06, 0.06, 5.0, 10, M.darkSteel, [0, 0.3, 0.05], [PI / 2, 0, 0]);
    for (const z of TIV2_AXLES_Z) {
        axles.cyl(0.07, 0.07, 2.1, 10, M.darkSteel, [0, TIV2_TIRE_RADIUS, z], [0, 0, PI / 2]);        // axle tube
        axles.cyl(0.19, 0.19, 0.34, 14, M.darkSteel, [0, TIV2_TIRE_RADIUS, z], [0, 0, PI / 2]);       // differential
        for (const s of [-1, 1]) axles.box(0.16, 0.05, 1.0, M.steel, [s * 0.7, 0.8, z]);        // leaf pack
    }
    rbox(1.6, 0.05, 1.4, M.armorLight, [0, 0.4, -3.4], [0, 0, 0], 0.01);
}

// ========================================
// ARMOR SYSTEM (skirts, aprons, ground spikes)
// ========================================

function tiv2MakeHydraulic(parent, M, opts = {}) {
    const geo = tiv2SharedGeo();
    const barrelR = opts.barrelR || 0.045;
    const rodR = opts.rodR || 0.028;
    const barrelLen = opts.barrelLen || 0.36;
    const overlap = opts.overlap || 0.08;
    const eyeR = opts.eyeR || 0.05;

    const barrel = new THREE.Mesh(geo.unitCyl, M.hydBarrel);
    const rodMesh = new THREE.Mesh(geo.unitCyl, M.hydStripe || M.hydRod);
    const eyeA = new THREE.Mesh(geo.eye, M.darkSteel);
    const eyeB = new THREE.Mesh(geo.eye, M.darkSteel);
    for (const m of [barrel, rodMesh, eyeA, eyeB]) {
        m.castShadow = false;
        parent.add(m);
    }
    eyeA.scale.setScalar(eyeR);
    eyeB.scale.setScalar(eyeR);

    return {
        update(a, b) {
            _tiv2D.subVectors(b, a);
            const len = _tiv2D.length();
            if (len < 1e-4) return;
            _tiv2D.multiplyScalar(1 / len);
            _tiv2Q2.setFromUnitVectors(_tiv2Up, _tiv2D);

            const bl = Math.min(barrelLen, len * 0.7);
            barrel.position.copy(a).addScaledVector(_tiv2D, bl / 2);
            barrel.quaternion.copy(_tiv2Q2);
            barrel.scale.set(barrelR, bl, barrelR);

            const rl = Math.max(0.02, len - bl + overlap);
            rodMesh.position.copy(b).addScaledVector(_tiv2D, -rl / 2);
            rodMesh.quaternion.copy(_tiv2Q2);
            rodMesh.scale.set(rodR, rl, rodR);

            eyeA.position.copy(a);
            eyeB.position.copy(b);
        }
    };
}

// Side skirt outlines in (z, y), y measured down from the top edge.
const TIV2_FLAPS = [
    // wing: wraps the front wheel and runs forward to meet the prow; lower front corner cut back
    { key: 'Wing', start: 0.0, brace: true,
        pts: [[-4.1, 0], [-1.85, 0], [-1.85, -TIV2_SKIRT_H], [-3.3, -TIV2_SKIRT_H], [-4.1, -0.35]] },
    // door: hugs the cab, rear bottom corner chamfered, lands a beat later
    { key: 'Door', start: 0.07,
        pts: [[-1.75, 0], [0.7, 0], [0.7, -TIV2_SKIRT_H + 0.3], [0.4, -TIV2_SKIRT_H], [-1.75, -TIV2_SKIRT_H]] }
];

function tiv2FlapShape(pts) {
    const sh = new THREE.Shape();
    pts.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
    sh.closePath();
    return sh;
}

function tiv2FlapDetails(tools, c, f, fx, M) {
    const { rbox, box, bolt, bar } = tools;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const H = c.H;
    const len = c.bz1 - c.bz0;
    const zm = (c.bz0 + c.bz1) / 2;

    // inset dark armor plate with its own bolt lines
    rbox(0.012, H - 0.3, len - 0.2, M.plate, [fx + f * 0.006, -H / 2 - 0.02, zm], [0, 0, 0], 0.01);
    for (let z = c.bz0 + 0.18; z <= c.bz1 - 0.15; z += 0.3) {
        bolt([fx + f * 0.016, -(H - 0.24), z], V(f, 0, 0));
        bolt([fx + f * 0.016, -0.2, z], V(f, 0, 0));
    }
    // rim bolts along the top edge
    for (let z = c.z0 + 0.16; z <= c.z1 - 0.15; z += 0.26) bolt([fx + f * 0.006, -0.08, z], V(f, 0, 0));

    // vertical rib seams
    const n = Math.max(1, Math.round(len / 0.6));
    for (let i = 1; i < n; i++) {
        rbox(0.03, H - 0.3, 0.05, M.plateTrim, [fx + f * 0.004, -H / 2 - 0.02, c.bz0 + len * i / n], [0, 0, 0], 0.01);
    }

    // diagonal brace (wing only, the door carries the decal)
    if (c.brace) bar(V(fx + f * 0.02, -0.2, c.bz0 + 0.14), V(fx + f * 0.02, -(H - 0.2), c.bz1 - 0.14), 0.035, M.darkSteel);

    // hazard stripes along the bottom edge
    const span = len - 0.12;
    const nn = Math.max(1, Math.round(span / 0.12));
    const w = span / nn;
    for (let i = 0; i < nn; i++) {
        box(0.012, 0.06, w, i % 2 ? M.hazWhite : M.hazRed, [fx + f * 0.004, -H + 0.07, c.bz0 + 0.06 + w * (i + 0.5)]);
    }
}

// x of the skirt centre: just outside the widest hull point under the flap
function tiv2FlapX(hull, z0, z1) {
    let w = 0;
    for (let i = 0; i <= 8; i++) w = Math.max(w, hull.at(z0 + (z1 - z0) * i / 8, 'wl'));
    return w + 0.06;
}

// Side skirt: slides down (0 = raised, 1 = on the ground) and splays out a little.
function tiv2BuildFlap(s, cfg, M, hull, parent) {
    const T = TIV2_SKIRT_T;
    const bt = 0.012;
    const H = TIV2_SKIRT_H;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const zs = cfg.pts.map(p => p[0]);
    const bottom = cfg.pts.filter(p => p[1] <= -H + 1e-6).map(p => p[0]);
    const c = { H, z0: Math.min(...zs), z1: Math.max(...zs), bz0: Math.min(...bottom), bz1: Math.max(...bottom), brace: !!cfg.brace };
    const X = tiv2FlapX(hull, c.z0, c.z1);          // each panel follows the hull width under it

    const pivot = new THREE.Group();
    pivot.name = 'tivFlap_' + (s < 0 ? 'L' : 'R') + '_' + cfg.key;
    pivot.position.set(s * X, TIV2_FLAP_STOW_Y, 0);
    parent.add(pivot);

    const fb = tivBatcher(pivot);
    const tools = tiv2Tools(fb, M);
    const geo = new THREE.ExtrudeGeometry(tiv2FlapShape(cfg.pts), {
        depth: T, bevelEnabled: true, bevelThickness: bt, bevelSize: bt, bevelSegments: 1, curveSegments: 4
    });
    geo.rotateY(-Math.PI / 2);
    geo.translate(T / 2, 0, 0);
    fb.add(geo, M.paint, new THREE.Matrix4());
    for (const f of [-1, 1]) tiv2FlapDetails(tools, c, f, f * (T / 2 + bt), M);

    // hinge knuckles along the top edge, skid rail along the bottom edge
    const span = c.z1 - c.z0;
    const nk = Math.max(2, Math.round(span / 0.6));
    for (let i = 0; i < nk; i++) {
        tools.cyl(0.042, 0.042, span / nk - 0.08, 10, M.darkSteel,
            [0, 0.004, c.z0 + span * (i + 0.5) / nk], [Math.PI / 2, 0, 0]);
    }
    tools.bar(V(0, -H + 0.025, c.bz0), V(0, -H + 0.025, c.bz1), 0.06, M.darkSteel);
    fb.flush();
    if (cfg.key === 'Door') tiv2AddSkirtDecal(pivot, s);

    return {
        pivot,
        apply(k) {
            pivot.position.x = s * (X + TIV2_SKIRT_OUT * k);
            pivot.position.y = TIV2_FLAP_STOW_Y + (TIV2_HINGE_Y - TIV2_FLAP_STOW_Y) * k;
            pivot.rotation.z = s * TIV2_SKIRT_CANT * k;
        }
    };
}

// offsets an open plan-view polyline sideways by d (mitred); outward normal = (-dz, dx)
function tiv2OffsetPath(path, d) {
    const n = path.length, seg = [];
    for (let i = 0; i < n - 1; i++) {
        const dx = path[i + 1].x - path[i].x, dz = path[i + 1].z - path[i].z, l = Math.hypot(dx, dz) || 1;
        seg.push({ x: -dz / l, z: dx / l });
    }
    return path.map((p, i) => {
        const a = seg[Math.max(0, i - 1)], b = seg[Math.min(n - 2, i)];
        let nx = a.x + b.x, nz = a.z + b.z;
        const nl = Math.hypot(nx, nz) || 1;
        nx /= nl; nz /= nl;
        const m = Math.max(0.5, nx * a.x + nz * a.z);
        return { x: p.x + nx * d / m, z: p.z + nz * d / m };
    });
}

// Front shield: faceted prow (rear stubs, two chamfered corners, flat face), leaning back at the top.
function tiv2BuildFrontFlap(M, L, hull, parent) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const I = new THREE.Matrix4();
    const T = 0.07, H = TIV2_FRONT_H, G = TIV2_FRONT_GAP;
    const lean = TIV2_FRONT_LEAN / H;                 // forward slide per metre of drop
    const tilt = Math.atan(lean);
    const wl = z => hull.at(z, 'wl');
    // plan outline of the nose, right side rear -> front; short rear stubs tuck in behind the wing skirts
    const half = [[wl(-4.15), -3.98], [wl(-4.15), -4.15], [wl(-4.6), -4.6]];
    const base = [
        ...half.map(([x, z]) => ({ x, z })),
        ...half.slice().reverse().map(([x, z]) => ({ x: -x, z }))
    ];
    const inner = tiv2OffsetPath(base, G);
    const outer = tiv2OffsetPath(base, G + T);
    const drop = (p, y) => V(p.x, y, p.z + lean * y);

    const pivot = new THREE.Group();
    pivot.name = 'tivFrontFlap';
    pivot.position.y = TIV2_FLAP_STOW_Y;
    parent.add(pivot);

    const fb = tivBatcher(pivot);
    const t = tiv2Tools(fb, M);

    // shell: one solid slab per plan segment, every lower corner slid forward by the lean
    for (let i = 0; i < base.length - 1; i++) {
        const quad = path => [drop(path[i], 0), drop(path[i + 1], 0), drop(path[i + 1], -H), drop(path[i], -H)];
        fb.add(tiv2Hexa(quad(inner), quad(outer)), M.paint, I);
    }

    for (let i = 0; i < outer.length - 1; i++) {
        const a = outer[i], b = outer[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
        const ux = dx / len, uz = dz / len;
        const ang = Math.atan2(dx, dz);
        const rot = [0, ang, -tilt];
        const on = (d, y, off) => [a.x + ux * d - uz * off, y, a.z + uz * d + ux * off + lean * y];
        const nrm = V(-uz * Math.cos(tilt), Math.sin(tilt), ux * Math.cos(tilt));

        t.bar(V(a.x, 0.01, a.z), V(b.x, 0.01, b.z), 0.07, M.darkSteel);              // top rail
        const n = Math.max(1, Math.round((len - 0.1) / 0.12)), w = (len - 0.1) / n;
        for (let j = 0; j < n; j++) {                                                // hazard stripes
            t.box(0.012, 0.06, w, j % 2 ? M.hazWhite : M.hazRed, on(0.05 + w * (j + 0.5), -H + 0.07, 0.006), rot);
        }
        for (let d = 0.12; d < len - 0.08; d += 0.26) t.bolt(on(d, -0.1, 0.004), nrm); // top bolts
        if (i !== 2 && len > 0.45) {                                                 // ribs (front face gets its own)
            t.rbox(0.03, H - 0.3, 0.05, M.plateTrim, on(len / 2, -H / 2 - 0.03, 0.015), rot, 0.01);
        }
        if (i === 1 || i === 3) {                                                    // corner indicator lamps
            t.rbox(0.05, 0.16, Math.min(0.3, len * 0.6), L.amber, on(len / 2, -0.5, 0.02), rot, 0.012);
        }
    }

    tiv2FlapFaceDetails(t, { z: outer[2].z, hw: outer[2].x, H, lean, tilt }, M, L);
    fb.flush();

    return {
        pivot,
        apply(k) {
            pivot.position.y = H - 0.04 + TIV2_FRONT_TRAVEL * (1 - k) + TIV2_FRONT_OFFSET_Y;
        }
    };
}

// ---- front face of the shield: tall louvered grille, round lamps, armor band ----
function tiv2FlapFaceDetails(t, face, M, L) {
    const { rbox, box, cyl } = t;
    const { hw, H, lean, tilt } = face;
    const sa = Math.sin(tilt), ca = Math.cos(tilt);
    const rot = [tilt, 0, 0];
    // point on the leaning face: y is local (0 = top edge, negative = down), d = distance out along the face normal
    const at = (x, y, d = 0) => [x, y + sa * d, face.z + lean * y - ca * d];

    // dark armor band below the grille
    rbox(2 * hw - 0.04, 0.3, 0.02, M.plate, at(0, -0.76, 0.008), rot, 0.008);

    // tall grille: frame, dark intake, vertical louvers, two cross rails
    const gy = -0.33;
    rbox(0.74, 0.54, 0.03, M.darkSteel, at(0, gy, 0.015), rot, 0.015);
    box(0.62, 0.42, 0.02, M.mesh, at(0, gy, 0.035), rot);
    for (let i = -4; i <= 4; i++) box(0.022, 0.4, 0.035, M.steel, at(i * 0.07, gy, 0.055), rot);
    for (const dy of [-0.1, 0.1]) rbox(0.64, 0.03, 0.045, M.plateTrim, at(0, gy + dy, 0.06), rot, 0.008);

    for (const sd of [-1, 1]) {
        rbox(0.028, 0.5, 0.03, M.plateTrim, at(sd * 0.47, -0.33, 0.012), rot, 0.008);    // panel seams
        const x = sd * 0.68, y = -0.74;
        const axis = [tilt - Math.PI / 2, 0, 0];                                         // cylinder axis -> face normal
        cyl(0.125, 0.125, 0.05, 16, M.darkSteel, at(x, y, 0.02), axis);                  // bezel
        cyl(0.095, 0.095, 0.06, 16, L.head, at(x, y, 0.035), axis);                      // lens
        rbox(0.27, 0.022, 0.03, M.plateTrim, at(x, y, 0.075), rot, 0.006);               // guard cross
        rbox(0.022, 0.27, 0.03, M.plateTrim, at(x, y, 0.075), rot, 0.006);
        rbox(0.13, 0.1, 0.04, L.amber, at(sd * 0.95, y, 0.022), rot, 0.015);             // indicator
    }
}

function tiv2BuildApron(name, front, M, fixedTools, hydGroup, parent) {
    const width = front ? 1.9 : 2.2;
    const h = front ? 0.4 : 0.46;
    const T = 0.06;
    const hz = front ? -4.44 : 4.44;
    const hy = front ? 0.36 : 0.42;
    const stowBeta = front ? -Math.PI / 2 : Math.PI / 2;
    const out = front ? -1 : 1;
    const HORN_R = 0.2;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);

    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(0, hy, hz);
    parent.add(pivot);

    const fb = tivBatcher(pivot);
    const t = tiv2Tools(fb, M);

    // chamfered plate
    const sh = new THREE.Shape();
    const hw = width / 2;
    sh.moveTo(-hw, 0);
    sh.lineTo(hw, 0);
    sh.lineTo(hw, -h * 0.55);
    sh.lineTo(hw - 0.2, -h);
    sh.lineTo(-hw + 0.2, -h);
    sh.lineTo(-hw, -h * 0.55);
    sh.closePath();
    const plate = new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 });
    plate.translate(0, 0, -T / 2);
    fb.add(plate, M.plate, new THREE.Matrix4());

    t.cyl(0.04, 0.04, width, 12, M.darkSteel, [0, 0, 0], [0, 0, Math.PI / 2]);
    const fz = out * (T / 2 + 0.016);
    const span = width - 0.5;
    const n = Math.round(span / 0.12);
    const w = span / n;
    for (let i = 0; i < n; i++) t.box(w, 0.06, 0.012, i % 2 ? M.hazWhite : M.hazRed, [-span / 2 + w * (i + 0.5), -h + 0.06, fz]);
    for (const x of [-0.5, 0, 0.5]) t.rbox(0.05, h - 0.14, 0.03, M.plateTrim, [x, -h / 2 - 0.02, fz + out * 0.012], [0, 0, 0], 0.01);
    for (let x = -hw + 0.2; x <= hw - 0.19; x += 0.17) t.bolt([x, -0.07, fz + out * 0.004], V(0, 0, out));
    const hornsAt = [-1, 1].map(s => s * (hw + 0.04));
    for (const x of hornsAt) {
        t.rbox(0.05, HORN_R + 0.02, 0.05, M.darkSteel, [x, -HORN_R / 2, 0], [0, 0, 0], 0.012);
        t.rbox(0.05, 0.05, 0.05, M.darkSteel, [x * 0.97, 0, 0]);
    }
    fb.flush();

    fixedTools.cyl(0.03, 0.03, width + 0.24, 10, M.steel, [0, hy, hz], [0, 0, Math.PI / 2]);
    const anchors = hornsAt.map(x => new THREE.Vector3(x, front ? 0.3 : 0.34, front ? -3.55 : 3.6));
    for (const a of anchors) fixedTools.rbox(0.1, 0.16, 0.1, M.darkSteel, [a.x, a.y + 0.04, a.z], [0, 0, 0], 0.02);
    const hyds = anchors.map(() => tiv2MakeHydraulic(hydGroup, M, { barrelLen: 0.34, barrelR: 0.04, rodR: 0.025 }));
    const tip = new THREE.Vector3();

    return {
        pivot,
        apply(k) {
            const beta = tiv2Lerp(stowBeta, 0, k);
            pivot.rotation.x = beta;
            hornsAt.forEach((x, i) => {
                tip.set(x, hy - HORN_R * Math.cos(beta), hz - HORN_R * Math.sin(beta));
                hyds[i].update(anchors[i], tip);
            });
        }
    };
}

// Front pair: outrigger spikes that stow rearward along the hood, swing down, then drive the ram.
// Rear pair: V-angled, mounted on the rear panel (unchanged behaviour).
const TIV2_SPIKES = [
    { x: -1.9, y: 1.55, z: -3.45, dir: [-0.26, -1, -0.12], stow: [0.05, 0.12, 1], barrel: 0.9, start: 0.30, end: 0.84, mount: 'arm' },
    { x:  1.9, y: 1.55, z: -3.45, dir: [ 0.26, -1, -0.12], stow: [-0.05, 0.12, 1], barrel: 0.9, start: 0.33, end: 0.87, mount: 'arm' },
    { x: -0.42, y: 1.3, z: 4.56, dir: [-0.5, -0.86, 0.06], barrel: 0.78, start: 0.62, end: 0.95, mount: 'rear' },
    { x: 0.42, y: 1.3, z: 4.56, dir: [0.5, -0.86, 0.06], barrel: 0.78, start: 0.66, end: 1.0, mount: 'rear' }
];

function tiv2BuildSpike(parent, fixedTools, M, cfg) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const dir = V(cfg.dir[0], cfg.dir[1], cfg.dir[2]).normalize();
    const D = cfg.y / -dir.y;                       // mount point -> ground along the ram axis
    const depth = TIV2_SPIKE_DEPTH / -dir.y;        // extra travel so the tip sinks below ground
    const tipLen = 0.34;
    const ext0 = 0.1;
    const barrelLen = Math.max(cfg.barrel, (D + depth) / 2 + 0.02);   // barrel must swallow the rod when stowed
    const ext1 = D + depth - barrelLen - tipLen;

    const down = V(0, -1, 0);
    const qDeploy = new THREE.Quaternion().setFromUnitVectors(down, dir);
    const qStow = cfg.stow
        ? new THREE.Quaternion().setFromUnitVectors(down, V(cfg.stow[0], cfg.stow[1], cfg.stow[2]).normalize())
        : qDeploy;

    const spike = new THREE.Group();
    spike.name = 'anchorSpike';
    spike.position.set(cfg.x, cfg.y, cfg.z);
    spike.quaternion.copy(qStow);
    parent.add(spike);

    const sb = tivBatcher(spike);
    const st = tiv2Tools(sb, M);
    st.cyl(0.1, 0.1, barrelLen, 14, M.hydBarrel, [0, -barrelLen / 2, 0]);
    st.cyl(0.125, 0.125, 0.05, 14, M.darkSteel, [0, -0.02, 0]);
    st.cyl(0.125, 0.125, 0.05, 14, M.darkSteel, [0, -barrelLen + 0.02, 0]);
    st.cyl(0.11, 0.11, 0.03, 14, M.darkSteel, [0, -barrelLen * 0.5, 0]);
    st.cyl(0.103, 0.103, 0.07, 14, M.hazWhite, [0, -barrelLen * 0.75, 0]);              // white band
    st.cyl(0.07, 0.07, 0.3, 10, M.steel, [0, -0.05, 0], [0, 0, Math.PI / 2]);           // trunnion boss
    sb.flush();

    const ram = new THREE.Group();
    ram.name = 'ramShaft';
    spike.add(ram);
    const rb = tivBatcher(ram);
    const rt = tiv2Tools(rb, M);
    const yTop = -barrelLen + 0.25;
    const yBot = -barrelLen - ext1;
    rt.cyl(0.058, 0.058, yTop - yBot, 12, M.hydStripe || M.hydRod, [0, (yTop + yBot) / 2, 0]);
    rt.cyl(0.16, 0.16, 0.04, 14, M.darkSteel, [0, yBot + 0.02, 0]);                     // ground flange
    rt.cyl(0.1, 0.1, 0.05, 12, M.darkSteel, [0, yBot + 0.07, 0]);
    rt.put(new THREE.ConeGeometry(0.085, tipLen, 10), M.chrome, [0, yBot - tipLen / 2, 0], [Math.PI, 0, 0]);
    rb.flush();

    if (cfg.mount === 'arm') {
        const s = Math.sign(cfg.x), ax = Math.abs(cfg.x);
        fixedTools.rbox(0.24, 0.24, 0.3, M.darkSteel, [s * 1.26, cfg.y, cfg.z], [0, 0, 0], 0.04);                       // hull block
        fixedTools.bar(V(s * 1.3, cfg.y + 0.02, cfg.z), V(s * (ax - 0.2), cfg.y + 0.02, cfg.z), 0.14, M.darkSteel);     // outrigger beam
        fixedTools.rod(V(s * 1.5, 1.38, cfg.z), V(s * (ax - 0.12), cfg.y - 0.06, cfg.z), 0.035, M.darkSteel, 8);        // underside brace
        for (const side of [-1, 1]) {                                                                                     // clevis cheeks
            fixedTools.rbox(0.05, 0.34, 0.36, M.darkSteel, [s * ax + side * 0.17, cfg.y, cfg.z], [0, 0, 0], 0.012);
        }
        fixedTools.cyl(0.045, 0.045, 0.46, 10, M.steel, [s * ax, cfg.y, cfg.z], [0, 0, Math.PI / 2]);                    // swing pin
    } else {
        fixedTools.rbox(0.16, 0.16, 0.34, M.darkSteel, [cfg.x, cfg.y, 4.43], [0, 0, 0], 0.03);
    }

    spike.userData.ramShaft = ram;
    return {
        spike,
        apply(k) {
            const swing = cfg.stow ? tiv2Ease(k / 0.45) : 1;
            const drive = cfg.stow ? tiv2Ease((k - 0.4) / 0.6) : k;
            spike.quaternion.copy(qStow).slerp(qDeploy, swing);
            ram.position.y = (ext1 - ext0) * (1 - drive);
        }
    };
}

function tiv2NamedGroup(name, parent) {
    const g = new THREE.Group();
    g.name = name;
    parent.add(g);
    return g;
}

function createTIVDeploymentArmor(group, opts) {
    const o = tiv2Opts(opts);
    const M = tiv2Materials();
    const L = tiv2LampMaterials(o.lamps);
    const hull = tiv2HullModel();

    const armorGroup = new THREE.Group();
    armorGroup.name = 'tivArmorSystem';
    armorGroup.userData.isDeployPart = true;   // main.js's mesh-detail budget skips deploy parts, so small armor pieces never get hidden
    armorGroup.position.y = o.ground;
    armorGroup.rotation.y = TIV2_FLIP ? Math.PI : 0;

    const fixedGroup = tiv2NamedGroup('armorFixedHardware', armorGroup);
    const system = tiv2NamedGroup('armorDeploymentSystem', armorGroup);
    const hydGroup = tiv2NamedGroup('armorHydraulics', armorGroup);
    const leftArmor = tiv2NamedGroup('leftArmor', system);
    const rightArmor = tiv2NamedGroup('rightArmor', system);
    const frontArmor = tiv2NamedGroup('frontArmor', system);
    const rearArmor = tiv2NamedGroup('rearArmor', system);
    const anchorSystem = tiv2NamedGroup('anchorSystem', system);

    const fixedBatcher = tivBatcher(fixedGroup);
    const fixedTools = tiv2Tools(fixedBatcher, M);

    const armorParts = [];
    const sideSkirts = [];
    const anchorSpikes = [];
    const add = (name, start, end, apply) => armorParts.push({ name, start, end, apply });

    // side skirts (front wheel + door) slide down; no rear wheel skirt
    for (const s of [-1, 1]) {
        const side = s < 0 ? leftArmor : rightArmor;
        for (const cfg of TIV2_FLAPS) {
            const flap = tiv2BuildFlap(s, cfg, M, hull, side);
            add(flap.pivot.name, cfg.start, cfg.start + 0.45, flap.apply);
            sideSkirts.push(flap.pivot);
        }
    }

    // C-shaped front flap drops with the side skirts; rear apron folds as before
    const frontFlap = tiv2BuildFrontFlap(M, L, hull, frontArmor);
    const rearApron = tiv2BuildApron('tivRearApron', false, M, fixedTools, hydGroup, rearArmor);
    add('frontFlap', 0.0, 0.45, frontFlap.apply);
    add('rearApron', 0.28, 0.64, rearApron.apply);

    // ground spikes
    for (const c of TIV2_SPIKES) {
        const sp = tiv2BuildSpike(anchorSystem, fixedTools, M, c);
        add('anchorSpike', c.start, c.end, sp.apply);
        anchorSpikes.push(sp.spike);
    }
    fixedBatcher.flush();

    const ud = armorGroup.userData;
    ud.armorParts = armorParts;
    ud.sideSkirts = sideSkirts;
    ud.frontFlap = frontFlap.pivot;
    ud.anchorSpikes = anchorSpikes;
    ud.armorAnim = { progress: 0, target: 0 };
    ud.armorState = 'retracted';
    ud.autoUpdate = TIV2_AUTO_UPDATE;

    tiv2PoseArmor(armorGroup, 0);

    // optional self-driver so deploy/retract animates even if the main loop never calls update
    if (typeof performance !== 'undefined') {
        const tri = new THREE.BufferGeometry();
        tri.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
        const driver = new THREE.Mesh(tri, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
        driver.name = 'armorDriver';
        driver.frustumCulled = false;
        let last = performance.now();
        driver.onBeforeRender = () => {
            const now = performance.now();
            const dt = Math.min(0.1, (now - last) / 1000);
            last = now;
            if (ud.autoUpdate) tiv2StepArmor(armorGroup, dt);
        };
        armorGroup.add(driver);
    }

    armorGroup.visible = true;
    group.add(armorGroup);
    group.userData.tivDeploymentArmor = armorGroup;
    tiv2ActiveArmor = armorGroup;
    return armorGroup;
}

// ========================================
// ARMOR ANIMATION
// ========================================

function tiv2PoseArmor(armorGroup, t) {
    const k = tiv2Clamp(t);
    for (const p of armorGroup.userData.armorParts || []) {
        p.apply(tiv2Ease((k - p.start) / (p.end - p.start)));
    }
}

function tiv2RefreshState(ud) {
    const a = ud.armorAnim;
    if (a.progress <= 0 && a.target <= 0) ud.armorState = 'retracted';
    else if (a.progress >= 1 && a.target >= 1) ud.armorState = 'deployed';
    else ud.armorState = a.target > a.progress ? 'deploying' : 'retracting';
}

function tiv2StepArmor(armorGroup, delta) {
    const ud = armorGroup.userData;
    const a = ud.armorAnim;
    if (!a || a.progress === a.target) return;
    const dir = a.target > a.progress ? 1 : -1;
    let next = a.progress + dir * delta / TIV2_ARMOR_DURATION;
    if ((dir > 0 && next >= a.target) || (dir < 0 && next <= a.target)) next = a.target;
    a.progress = next;
    tiv2PoseArmor(armorGroup, next);
    tiv2RefreshState(ud);
}

// pose the armor at progress t (0 = stowed, 1 = deployed); this is what main.js calls every frame
function deployTIVArmor(armorGroup, t) {
    if (!armorGroup || !armorGroup.userData || !armorGroup.userData.armorParts) return;
    const k = tiv2Clamp(t);
    const ud = armorGroup.userData;
    ud.armorAnim.progress = k;
    ud.armorAnim.target = k;
    tiv2PoseArmor(armorGroup, k);
    tiv2RefreshState(ud);
}

function updateTIV2ArmorDeployment(delta, armorGroup = tiv2ActiveArmor) {
    if (!armorGroup || !armorGroup.userData.armorAnim) return;
    armorGroup.userData.autoUpdate = false;
    tiv2StepArmor(armorGroup, delta);
}

function deployTIV2Armor(armorGroup = tiv2ActiveArmor) {
    if (!armorGroup || !armorGroup.userData.armorAnim) return;
    armorGroup.userData.armorAnim.target = 1;
    tiv2RefreshState(armorGroup.userData);
}

function retractTIV2Armor(armorGroup = tiv2ActiveArmor) {
    if (!armorGroup || !armorGroup.userData.armorAnim) return;
    armorGroup.userData.armorAnim.target = 0;
    tiv2RefreshState(armorGroup.userData);
}

function toggleTIV2Armor(armorGroup = tiv2ActiveArmor) {
    if (!armorGroup || !armorGroup.userData.armorAnim) return;
    const a = armorGroup.userData.armorAnim;
    if (a.target > 0.5) retractTIV2Armor(armorGroup); else deployTIV2Armor(armorGroup);
}

function getTIV2ArmorState(armorGroup = tiv2ActiveArmor) {
    return armorGroup && armorGroup.userData ? armorGroup.userData.armorState : 'retracted';
}

// optional keyboard hook; call once yourself if you want a key (default G)
function bindTIV2ArmorKey(code = 'KeyG') {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', (e) => {
        if (e.code !== code || e.repeat) return;
        const el = document.activeElement;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
        toggleTIV2Armor();
    });
}

// console convenience names, installed only when nothing with that name exists yet
if (typeof globalThis !== 'undefined') {
    if (typeof globalThis.deployArmor === 'undefined') globalThis.deployArmor = deployTIV2Armor;
    if (typeof globalThis.retractArmor === 'undefined') globalThis.retractArmor = retractTIV2Armor;
    if (typeof globalThis.toggleArmor === 'undefined') globalThis.toggleArmor = toggleTIV2Armor;
    if (typeof globalThis.updateArmorDeployment === 'undefined') globalThis.updateArmorDeployment = updateTIV2ArmorDeployment;
}

export {
    buildTIV,
    createTIVDeploymentArmor,
    deployTIVArmor,
    tiv2Materials,
    tiv2LampMaterials,
    tiv2HullModel,
    tivBatcher,
    tiv2Tools,
    tiv2Patch
};
// ===== TIV-2 upgrade block: paste anywhere in the TIV file =====

let _tiv2Extra = null;

function tiv2ExtraMaterials() {
    if (_tiv2Extra) return _tiv2Extra;
    let stormTex = null;
    if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 128;
        const g = c.getContext('2d');
        g.clearRect(0, 0, 512, 128);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#e9e6dc';
        g.font = 'bold 80px Arial Black, Arial, sans-serif';
        g.fillText('STORM CHASERS', 256, 52);
        g.fillStyle = '#c4202a';
        g.font = 'bold 30px Arial, sans-serif';
        g.fillText('LIVE  TIV 2', 256, 108);
        stormTex = new THREE.CanvasTexture(c);
        stormTex.colorSpace = THREE.SRGBColorSpace;
        stormTex.anisotropy = 4;
    }
    _tiv2Extra = {
        patchA: new THREE.MeshStandardMaterial({ color: 0x8f99a2, metalness: 0.3, roughness: 0.7 }),
        patchB: new THREE.MeshStandardMaterial({ color: 0x8f99a2, metalness: 0.3, roughness: 0.75 }),
        storm: stormTex ? new THREE.MeshStandardMaterial({
            map: stormTex, transparent: true, roughness: 0.6, depthWrite: false,
            polygonOffset: true, polygonOffsetFactor: -2
        }) : null
    };
    return _tiv2Extra;
}

function tiv2AddSkirtDecal(pivot, s) {
    const X = tiv2ExtraMaterials();
    if (!X.storm) return;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375), X.storm);
    m.position.set(s * 0.074, -0.3, -0.5);
    m.rotation.y = s * Math.PI / 2;   // reads front-to-back correctly on both sides
    pivot.add(m);
}

function buildTIV2Extras(ctx) {
    const { PI, V, hull, M, parts } = ctx;
    const X = tiv2ExtraMaterials();
    const R = hull.R;

    for (const s of [-1, 1]) {
        // white / grey patch panels under the door windows (photo 3)
        tiv2Patch(parts.sides, hull, 3, -1.8, -0.58, 0.03, 0.27, 0.03, X.patchA, V(s, 0, 0), s);
        tiv2Patch(parts.sides, hull, 3, -0.48, 0.72, 0.03, 0.27, 0.03, X.patchB, V(s, 0, 0), s);

        // red diagonal ram on the front door edge (photos 2 and 3)
        const top = R(3, -1.9, 0.98, s);
        const bot = R(3, -1.62, 0.05, s);
        const a = V(top.x + s * 0.1, top.y, top.z);
        const b = V(bot.x + s * 0.1, bot.y, bot.z);
        parts.cab.rod(a, b, 0.028, M.hydBarrel, 8);
        parts.cab.cyl(0.04, 0.04, 0.06, 8, M.darkSteel, [a.x, a.y, a.z]);
        parts.cab.cyl(0.04, 0.04, 0.06, 8, M.darkSteel, [b.x, b.y, b.z]);

        // louvered vent panel on the nose side (photo 3)
        const zc = -3.45;
        const mid = R(3, zc, 0.5, s);
        parts.cab.rbox(0.04, 0.3, 0.62, M.darkSteel, [mid.x + s * 0.02, mid.y, zc], [0, 0, 0], 0.01);
        for (let i = 0; i < 5; i++) {
            const p = R(3, zc, 0.22 + i * 0.14, s);
            parts.cab.box(0.03, 0.025, 0.52, M.mesh, [p.x + s * 0.045, p.y, zc]);
        }
    }

    // roof cage around the dome with a camera on top (photo 3)
    const P = parts.turret;
    const tz = 0.45;
    const lo = [];
    const hi = [];
    for (let i = 0; i < 8; i++) {
        const ang = i * PI / 4;
        const sn = Math.sin(ang);
        const cs = Math.cos(ang);
        lo.push(V(sn * 0.92, 2.64, tz + cs * 0.92));
        hi.push(V(sn * 0.66, 3.18, tz + cs * 0.66));
    }
    for (let i = 0; i < 8; i++) {
        P.rod(lo[i], hi[i], 0.02, M.darkSteel, 6);
        P.rod(hi[i], hi[(i + 1) % 8], 0.018, M.darkSteel, 6);
    }
    P.box(0.14, 0.1, 0.18, M.darkSteel, [0, 3.36, tz + 0.1]);
    P.cyl(0.04, 0.04, 0.08, 10, M.chrome, [0, 3.36, tz + 0.02], [PI / 2, 0, 0]);
}