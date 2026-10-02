import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TIV2_FLIP = false;
const TIV2_DEFAULT_GROUND = -0.03;
const TIV2_TIRE_RADIUS = 0.56;
const TIV2_TIRE_WIDTH = 0.36;
const TIV2_WHEEL_X = 1.05;
const TIV2_AXLES_Z = [-2.45, 1.5, 2.55];
const TIV2_REAL_LIGHTS = true;
const TIV2_AUTO_UPDATE = true;
const TIV2_ARMOR_DURATION = 3.4;
const TIV2_HINGE_X = 1.545;
const TIV2_HINGE_Y = 0.58;
const TIV2_SKIRT_H = 0.62;
const TIV2_SKIRT_T = 0.07;

const _tiv2E = new THREE.Euler();
const _tiv2Q = new THREE.Quaternion();
const _tiv2P = new THREE.Vector3();
const _tiv2S = new THREE.Vector3(1, 1, 1);
const _tiv2Up = new THREE.Vector3(0, 1, 0);
const _tiv2D = new THREE.Vector3();
const _tiv2Q2 = new THREE.Quaternion();
let _tiv2Grain = null;
let _tiv2Mats = null;
let _tiv2Shared = null;
let tiv2ActiveArmor = null;

// ========================================
// GEOMETRY HELPERS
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

// ========================================
// TIV-2 MATERIALS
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
    const coat = (color, metalness, roughness, clearcoat, tile) =>
        surface(new THREE.MeshPhysicalMaterial({ color, metalness, roughness, clearcoat, clearcoatRoughness: 0.35 }), tile);

    _tiv2Mats = {
        paint: coat(0x0f1113, 0.35, 0.5, 0.25, 1.6),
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
        hydRod: new THREE.MeshStandardMaterial({ color: 0xc4cacf, metalness: 0.95, roughness: 0.12 })
    };
    return _tiv2Mats;
}

function tiv2LampMaterials() {
    const emissive = (color, emissive, intensity) =>
        new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: intensity, roughness: 0.3 });
    return {
        head: typeof lightMat !== 'undefined' ? lightMat : emissive(0xfff2d0, 0xffe0a0, 0.9),
        tail: typeof redLightMat !== 'undefined' ? redLightMat : emissive(0xff2a2a, 0xff1010, 0.9),
        amber: typeof amberLightMat !== 'undefined' ? amberLightMat : emissive(0xff9a1f, 0xff6a00, 0.8),
        redBeacon: new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff0000, emissiveIntensity: 4, metalness: 0.3, roughness: 0.2 }),
        amberBeacon: new THREE.MeshStandardMaterial({ color: 0x665500, emissive: 0xffcc00, emissiveIntensity: 3, metalness: 0.3, roughness: 0.2 })
    };
}

// ========================================
// TIV-2 HULL MODEL (LOFTED STATIONS)
// ========================================

function tiv2HullModel() {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const lerpV = (a, b, t) => a.clone().lerp(b, t);

    // z, yb, wb, wl, yl, wu, ys, wt, yt
    const table = [
        [-4.30, 0.36, 0.80, 0.84, 1.02, 0.84, 1.10, 0.80, 1.20],
        [-3.65, 0.42, 1.38, 1.48, 1.14, 1.46, 1.42, 1.36, 1.47],
        [-3.05, 0.42, 1.42, 1.50, 1.22, 1.48, 1.60, 1.34, 1.72],
        [-1.85, 0.42, 1.42, 1.50, 1.28, 1.48, 2.14, 1.16, 2.52],
        [-0.20, 0.42, 1.42, 1.50, 1.28, 1.48, 2.16, 1.14, 2.54],
        [1.10, 0.42, 1.42, 1.50, 1.28, 1.48, 2.16, 1.14, 2.54],
        [2.50, 0.42, 1.42, 1.50, 1.28, 1.46, 2.10, 1.10, 2.48],
        [3.40, 0.44, 1.34, 1.42, 1.18, 1.36, 1.85, 0.96, 2.05],
        [4.00, 0.45, 1.20, 1.28, 1.05, 1.24, 1.55, 0.86, 1.62],
        [4.30, 0.46, 1.14, 1.20, 0.98, 1.16, 1.42, 0.82, 1.50]
    ].map(([z, yb, wb, wl, yl, wu, ys, wt, yt]) => ({ z, yb, wb, wl, yl, wu, ys, wt, yt }));

    const KEYS = ['yb', 'wb', 'wl', 'yl', 'wu', 'ys', 'wt', 'yt'];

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

    const ringOf = (s) => {
        const right = [
            [s.wb, s.yb],
            [s.wl, s.yb + 0.2],
            [s.wl, s.yl],
            [s.wu, s.yl + 0.04],
            [s.wu, s.ys],
            [s.wt, s.yt]
        ];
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

    return { table, KEYS, at, stationAt, ringOf, R, loft, V, lerpV };
}

// ========================================
// TIV-2 MODELING TOOLS (BOUND TO A BATCHER)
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

    return { put, box, rbox, cyl, rod, bar, bolt, slab, framedPanel };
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
// TIV-2 BODY
// ========================================

function buildTIV(group) {
    const ground = typeof ROAD_SURFACE_Y !== 'undefined' ? ROAD_SURFACE_Y : TIV2_DEFAULT_GROUND;
    const M = tiv2Materials();
    const L = tiv2LampMaterials();
    const hull = tiv2HullModel();

    const bodyGroup = new THREE.Group();
    bodyGroup.name = 'tivBody';
    bodyGroup.position.y = ground;
    group.add(bodyGroup);

    const parts = {};
    for (const name of ['hull', 'cabin', 'frontArmor', 'sideArmor', 'rearArmor', 'roof', 'turret', 'underbody']) {
        const g = new THREE.Group();
        g.name = 'tiv_' + name;
        bodyGroup.add(g);
        const batcher = tivBatcher(g);
        parts[name] = Object.assign({ group: g, batcher }, tiv2Tools(batcher, M));
    }

    const ctx = { PI: Math.PI, V: hull.V, hull, M, L, parts, bodyGroup };

    parts.hull.put(hull.loft([3, 4, 5, 6, 7], false), M.paint);
    parts.hull.put(hull.loft([0, 1, 2, 8, 9, 10, 11], false), M.armor);
    parts.hull.put(hull.loft([], true), M.armor);

    buildTIV2RearNose(ctx);
    buildTIV2Cab(ctx);
    buildTIV2SideArmor(ctx);
    buildTIV2Rear(ctx);
    buildTIV2Roof(ctx);
    buildTIV2Turret(ctx);
    buildTIV2Underbody(ctx);

    for (const p of Object.values(parts)) p.batcher.flush();

    // ========================================
    // WHEELS (2 front + 4 rear, tucked under the hull)
    // ========================================
    const addWheel = (target, x, y, z, r, width) => {
    const wheelGroup = new THREE.Group();
    const spinGroup = new THREE.Group();

    const tireMat = new THREE.MeshStandardMaterial({
        color: 0x101214,
        metalness: 0.75,
        roughness: 0.55
    });

    const hubMat = new THREE.MeshStandardMaterial({
        color: 0x777b7e,
        metalness: 0.9,
        roughness: 0.25
    });

    const tire = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, width, 24),
        tireMat
    );

    tire.rotation.z = Math.PI / 2;

    const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(
            r * 0.42,
            r * 0.42,
            width + 0.02,
            16
        ),
        hubMat
    );

    hub.rotation.z = Math.PI / 2;

    spinGroup.add(tire, hub);
    wheelGroup.add(spinGroup);
    wheelGroup.position.set(x, y, z);
    wheelGroup.userData.spin = spinGroup;
    wheelGroup.userData.isFront = z < 0;
    wheelGroup.userData.spinRadius = r;
    wheelGroup.userData.isVehicleWheel = true;

    target.add(wheelGroup);
};
    const wheelY = ground + TIV2_TIRE_RADIUS;
    for (const x of [-TIV2_WHEEL_X, TIV2_WHEEL_X]) {
        for (const z of TIV2_AXLES_Z) {
            addWheel(group, x, wheelY, TIV2_FLIP ? -z : z, TIV2_TIRE_RADIUS, TIV2_TIRE_WIDTH);
        }
    }

    bodyGroup.rotation.y = TIV2_FLIP ? Math.PI : 0;
    return bodyGroup;
}

// ---- front nose: bumper, grille, lamps, hood plates -------------------
function buildTIV2RearNose(ctx) {
    const { PI, V, hull, M, L, parts } = ctx;
    const P = parts.frontArmor;
    const { box, rbox, cyl, put, bolt } = P;
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);

    // heavy bumper with angled wings following the prow facets
    rbox(1.86, 0.24, 0.16, M.darkSteel, [0, 0.48, -4.38], [0, 0, 0], 0.04);
    for (const s of [-1, 1]) {
        rbox(0.9, 0.24, 0.12, M.darkSteel, [s * 1.217, 0.48, -4.031], [0, -s * 0.795, 0], 0.04);
        put(new THREE.TorusGeometry(0.07, 0.018, 6, 14), M.steel, [s * 0.58, 0.44, -4.5]);
    }
    for (let x = -0.8; x <= 0.81; x += 0.2) bolt([x, 0.56, -4.462], V(0, 0, -1));
    box(0.44, 0.2, 0.02, M.white, [0, 0.47, -4.47]);

    // large armored grille
    rbox(1.2, 0.6, 0.05, M.plateTrim, [0, 0.83, -4.325], [0, 0, 0], 0.02);
    box(1.0, 0.46, 0.02, M.mesh, [0, 0.83, -4.355]);
    for (let i = 0; i < 9; i++) box(0.04, 0.46, 0.04, M.darkSteel, [-0.48 + i * 0.12, 0.83, -4.37]);
    for (const y of [0.7, 0.96]) box(1.06, 0.04, 0.05, M.darkSteel, [0, y, -4.375]);

    // headlights and amber tactical lamps
    for (const s of [-1, 1]) {
        cyl(0.115, 0.115, 0.1, 16, M.steel, [s * 0.7, 0.86, -4.34], [PI / 2, 0, 0]);
        cyl(0.09, 0.09, 0.04, 16, L.head, [s * 0.7, 0.86, -4.4], [PI / 2, 0, 0]);
        rbox(0.1, 0.1, 0.05, L.amber, [s * 1.116, 0.86, -4.08], [0, -s * 0.795, 0], 0.015);
        rbox(0.1, 0.1, 0.05, L.amber, [s * 1.29, 0.86, -3.9], [0, -s * 0.795, 0], 0.015);
    }

    // bolted hood plates, vents and facet armor
    patch(5, -4.24, -3.72, 0.05, 0.95, 0.035, M.plate, V(0, 1, 0));
    patch(5, -3.62, -3.12, 0.06, 0.94, 0.035, M.plate, V(0, 1, 0));
    for (const z of [-4.18, -3.78, -3.56, -3.18]) {
        for (const u of [0.1, 0.3, 0.5, 0.7, 0.9]) {
            const p = hull.R(5, z, u);
            bolt([p.x, p.y + 0.038, p.z], V(0, 1, 0));
        }
    }
    for (const s of [-1, 1]) {
        const p = hull.R(5, -3.36, s > 0 ? 0.25 : 0.75);
        rbox(0.4, 0.03, 0.3, M.mesh, [p.x, p.y + 0.05, p.z], [-0.33, 0, 0], 0.01);
        for (let i = -1; i <= 1; i++) box(0.36, 0.02, 0.03, M.darkSteel, [p.x, p.y + 0.075, p.z + i * 0.09], [-0.33, 0, 0]);
        patch(1, -4.2, -3.72, 0.1, 0.9, 0.035, M.plate, V(s, 0, -0.6), s);
        patch(3, -4.2, -3.72, 0.1, 0.9, 0.03, M.armorLight, V(s, 0, -0.6), s);
    }
}

// ---- cabin: windshield, side windows, doors, mirrors ------------------
function buildTIV2Cab(ctx) {
    const { PI, V, hull, M, parts } = ctx;
    const P = parts.cabin;
    const { box, rbox, cyl, rod, bar, bolt, framedPanel } = P;
    const R = hull.R;
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);

    // raked, recessed windshield split in two with bars
    framedPanel(R(5, -3.0, 0.06), R(5, -3.0, 0.94), R(5, -1.92, 0.94), R(5, -1.92, 0.06),
        V(0, 1, -0.5), M.plateTrim, { size: 0.09, uprights: [0.5], rails: [0.34, 0.67], glass: M.glassBlue });
    patch(5, -1.98, -1.72, 0.03, 0.97, 0.06, M.plate, V(0, 1, 0));

    for (const s of [-1, 1]) {
        // A-pillar armor and door structure
        patch(3, -3.02, -1.86, 0.03, 0.97, 0.04, M.plate, V(s, 0, 0), s);
        patch(4, -3.0, -1.86, 0.05, 0.95, 0.03, M.armorLight, V(s, 0.5, 0), s);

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

// ---- side armor plates, ledge trim, cargo vents ------------------------
function buildTIV2SideArmor(ctx) {
    const { V, hull, M, parts } = ctx;
    const P = parts.sideArmor;
    const { rbox, bar, bolt, box } = P;
    const R = hull.R;
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);

    for (const s of [-1, 1]) {
        bar(V(s * 1.535, 1.295, -3.05), V(s * 1.535, 1.295, 2.5), 0.05, M.plateTrim);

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

// ---- rear: doors, bumper, lights, plates, mud flaps --------------------
function buildTIV2Rear(ctx) {
    const { PI, V, hull, M, L, parts } = ctx;
    const P = parts.rearArmor;
    const { box, rbox, cyl, bar, bolt } = P;
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);

    rbox(2.36, 0.22, 0.16, M.darkSteel, [0, 0.57, 4.38], [0, 0, 0], 0.04);
    for (let x = -1.0; x <= 1.01; x += 0.25) bolt([x, 0.64, 4.462], V(0, 0, 1));

    // rear doors, hinges, handles and reinforcement
    bar(V(0, 0.7, 4.318), V(0, 1.4, 4.318), 0.04, M.darkSteel);
    bar(V(-1.1, 0.9, 4.318), V(1.1, 0.9, 4.318), 0.05, M.plateTrim);
    for (const s of [-1, 1]) {
        bar(V(s * 1.08, 0.7, 4.318), V(s * 1.08, 1.4, 4.318), 0.05, M.plateTrim);
        for (const y of [0.78, 1.32]) cyl(0.03, 0.03, 0.14, 8, M.steel, [s * 1.1, y, 4.335]);
        rbox(0.05, 0.3, 0.05, M.steel, [s * 0.12, 1.08, 4.34], [0, 0, 0], 0.012);
        // lights
        rbox(0.34, 0.14, 0.08, L.tail, [s * 0.86, 1.34, 4.335], [0, 0, 0], 0.02);
        rbox(0.14, 0.12, 0.06, L.amber, [s * 1.0, 1.1, 4.33], [0, 0, 0], 0.02);
        box(0.12, 0.08, 0.05, M.hazWhite, [s * 0.3, 0.77, 4.33]);
        // mud flaps behind the tandem axle
        box(0.55, 0.05, 0.08, M.darkSteel, [s * 1.05, 0.44, 3.27]);
        rbox(0.5, 0.4, 0.035, M.rubber, [s * 1.05, 0.24, 3.29], [0, 0, 0], 0.01);
    }
    box(0.44, 0.22, 0.03, M.white, [0, 1.02, 4.335]);

    // sloped deck plates
    patch(5, 2.6, 3.35, 0.08, 0.92, 0.035, M.plate, V(0, 1, 0.4));
    patch(5, 3.45, 3.95, 0.1, 0.9, 0.035, M.plate, V(0, 1, 0.6));
    for (const z of [2.7, 3.25, 3.55, 3.9]) {
        for (const u of [0.14, 0.5, 0.86]) {
            const p = hull.R(5, z, u);
            bolt([p.x, p.y + 0.04, p.z], V(0, 1, 0.3));
        }
    }
    for (const s of [-1, 1]) patch(3, 2.55, 3.95, 0.06, 0.94, 0.03, M.plate, V(s, 0, 0.2), s);
}

// ---- roof gear ----------------------------------------------------------
function buildTIV2Roof(ctx) {
    const { PI, V, hull, M, L, parts, bodyGroup } = ctx;
    const P = parts.roof;
    const { box, rbox, cyl, rod, bar } = P;
    const patch = (edge, z0, z1, u0, u1, thick, mat, hint, s = 1) =>
        tiv2Patch(P, hull, edge, z0, z1, u0, u1, thick, mat, hint, s);
    const yr = 2.54;

    patch(5, -1.7, -0.4, 0.06, 0.94, 0.03, M.plate, V(0, 1, 0));
    patch(5, 1.4, 2.4, 0.06, 0.94, 0.03, M.plate, V(0, 1, 0));

    // front light bar + beacons
    rbox(2.0, 0.1, 0.14, M.darkSteel, [0, yr + 0.06, -1.72], [0, 0, 0], 0.03);
    [-0.8, -0.4, 0, 0.4, 0.8].forEach((x, i) => rbox(0.28, 0.06, 0.09, i % 2 ? L.amber : L.tail, [x, yr + 0.11, -1.72], [0, 0, 0], 0.015));
    for (const s of [-1, 1]) {
        cyl(0.13, 0.15, 0.16, 12, M.darkSteel, [s * 1.0, yr + 0.08, -1.55]);
        cyl(0.095, 0.095, 0.04, 16, L.redBeacon, [s * 1.0, yr + 0.18, -1.55]);
        cyl(0.1, 0.12, 0.14, 12, M.darkSteel, [s * 1.0, yr + 0.07, 2.1]);
        cyl(0.075, 0.075, 0.04, 16, L.amberBeacon, [s * 1.0, yr + 0.16, 2.1]);
        // tactical rails
        bar(V(s * 0.92, yr + 0.1, -1.3), V(s * 0.92, yr + 0.1, 2.2), 0.05, M.plateTrim);
        for (const z of [-1.3, -0.2, 0.9, 1.6, 2.2]) cyl(0.025, 0.025, 0.1, 8, M.steel, [s * 0.92, yr + 0.05, z]);
    }

    // masts, anemometer, exhaust stack
    for (const [x, z, h] of [[0.9, 1.9, 1.5], [-0.9, 1.9, 1.1]]) {
        cyl(0.05, 0.06, 0.1, 10, M.darkSteel, [x, yr + 0.05, z]);
        rod(V(x, yr + 0.1, z), V(x, yr + 0.1 + h, z), 0.016, M.steel, 6);
        tiv2Ball(P, M.steel, x, yr + 0.1 + h, z, 0.03);
    }
    {
        const x = -0.55;
        const z = 2.15;
        cyl(0.05, 0.06, 0.1, 10, M.darkSteel, [x, yr + 0.05, z]);
        rod(V(x, yr + 0.1, z), V(x, yr + 1.25, z), 0.02, M.steel, 6);
        rod(V(x - 0.3, yr + 1.25, z), V(x + 0.3, yr + 1.25, z), 0.014, M.steel, 6);
        tiv2Ball(P, M.darkSteel, x - 0.3, yr + 1.25, z, 0.05);
        tiv2Ball(P, M.darkSteel, x + 0.3, yr + 1.25, z, 0.05);
        tiv2Ball(P, M.red, x, yr + 1.3, z, 0.035);
    }
    cyl(0.06, 0.07, 0.6, 10, M.darkSteel, [1.02, yr + 0.3, 1.55]);
    cyl(0.085, 0.085, 0.05, 10, M.steel, [1.02, yr + 0.62, 1.55]);
    rbox(0.5, 0.05, 0.4, M.armorLight, [-0.35, yr + 0.04, -1.05], [0, 0, 0], 0.012);

    // tactical warning lights (real light sources, optional)
    if (TIV2_REAL_LIGHTS) {
        for (const s of [-1, 1]) {
            tiv2AddSpot(bodyGroup, 0xff0000, 10, 7, PI / 10, [s * 1.0, yr + 0.2, -1.55], [s * 1.0, yr + 0.05, -8]);
            tiv2AddSpot(bodyGroup, 0xffcc00, 7, 5, PI / 9, [s * 0.7, 0.86, -4.42], [s * 0.7, 0.7, -9]);
        }
    }
}

function tiv2Ball(P, mat, x, y, z, r) {
    P.put(new THREE.SphereGeometry(r, 8, 6), mat, [x, y, z]);
}

// ---- dome turret --------------------------------------------------------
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

// ---- undercarriage hints -------------------------------------------------
function buildTIV2Underbody(ctx) {
    const { PI, V, M, parts } = ctx;
    const { cyl, rbox, box } = parts.underbody;
    cyl(0.06, 0.06, 5.0, 10, M.darkSteel, [0, 0.3, 0.05], [PI / 2, 0, 0]);
    for (const z of TIV2_AXLES_Z) {
        cyl(0.19, 0.19, 0.34, 14, M.darkSteel, [0, 0.29, z], [0, 0, PI / 2]);
        for (const s of [-1, 1]) box(0.16, 0.05, 1.0, M.steel, [s * 0.7, 0.36, z]);
    }
    rbox(1.6, 0.05, 1.4, M.armorLight, [0, 0.4, -3.4], [0, 0, 0], 0.01);
}

// ========================================
// ARMOR SYSTEM
// ========================================

function tiv2MakeHydraulic(parent, M, opts = {}) {
    const geo = tiv2SharedGeo();
    const barrelR = opts.barrelR || 0.045;
    const rodR = opts.rodR || 0.028;
    const barrelLen = opts.barrelLen || 0.36;
    const overlap = opts.overlap || 0.08;
    const eyeR = opts.eyeR || 0.05;

    const barrel = new THREE.Mesh(geo.unitCyl, M.hydBarrel);
    const rodMesh = new THREE.Mesh(geo.unitCyl, M.hydRod);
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

function tiv2FlapShape(kind, c) {
    const sh = new THREE.Shape();
    if (kind === 'rect') {
        const r = 0.05;
        sh.moveTo(c.z0, 0);
        sh.lineTo(c.z1, 0);
        sh.lineTo(c.z1, -c.h + r);
        sh.quadraticCurveTo(c.z1, -c.h, c.z1 - r, -c.h);
        sh.lineTo(c.z0 + r, -c.h);
        sh.quadraticCurveTo(c.z0, -c.h, c.z0, -c.h + r);
        sh.lineTo(c.z0, 0);
    } else if (kind === 'arch') {
        sh.moveTo(c.zc - c.R, 0);
        sh.absarc(c.zc, 0, c.R, Math.PI, Math.PI * 2, false);
        sh.lineTo(c.zc - c.R, 0);
    } else {
        sh.moveTo(c.za - c.R, 0);
        sh.absarc(c.za, 0, c.R, Math.PI, Math.PI * 1.5, false);
        sh.lineTo(c.zb, -c.R);
        sh.absarc(c.zb, 0, c.R, Math.PI * 1.5, Math.PI * 2, false);
        sh.lineTo(c.za - c.R, 0);
    }
    return sh;
}

function tiv2FlapDetails(T, kind, c, f, fx, M) {
    const { rbox, box, cyl, bolt } = T;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const PI = Math.PI;
    const hazard = (za, zb, v) => {
        const n = Math.max(1, Math.round((zb - za) / 0.12));
        const w = (zb - za) / n;
        for (let i = 0; i < n; i++) box(0.012, 0.06, w, i % 2 ? M.hazWhite : M.hazRed, [fx, v, za + w * (i + 0.5)]);
    };
    const disc = (z, v) => cyl(0.16, 0.16, 0.02, 18, M.darkSteel, [fx, v, z], [0, 0, PI / 2]);
    const arcBolts = (zc, R, a0, a1) => {
        for (let a = a0; a <= a1 + 1e-6; a += 0.3) bolt([fx, (R - 0.08) * Math.sin(a), zc + (R - 0.08) * Math.cos(a)], V(f, 0, 0));
    };
    const spokes = (zc) => {
        for (const a of [PI * 1.25, PI * 1.5, PI * 1.75]) {
            rbox(0.03, 0.05, 0.36, M.plateTrim, [fx, 0.3 * Math.sin(a), zc + 0.3 * Math.cos(a)], [-a, 0, 0], 0.01);
        }
    };

    if (kind === 'rect') {
        for (let z = c.z0 + 0.16; z <= c.z1 - 0.15; z += 0.25) {
            bolt([fx, -0.1, z], V(f, 0, 0));
            bolt([fx, -(c.h - 0.16), z], V(f, 0, 0));
        }
        for (let z = c.z0 + 0.6; z < c.z1 - 0.3; z += 0.6) rbox(0.03, c.h - 0.3, 0.05, M.plateTrim, [fx, -c.h / 2 - 0.03, z], [0, 0, 0], 0.01);
        hazard(c.z0 + 0.06, c.z1 - 0.06, -c.h + 0.06);
    } else if (kind === 'arch') {
        arcBolts(c.zc, c.R, PI + 0.3, PI * 2 - 0.3);
        disc(c.zc, -0.26);
        spokes(c.zc);
        hazard(c.zc - 0.22, c.zc + 0.22, -c.R + 0.06);
    } else {
        arcBolts(c.za, c.R, PI + 0.3, PI * 1.5);
        arcBolts(c.zb, c.R, PI * 1.5, PI * 2 - 0.3);
        for (let z = c.za + 0.2; z < c.zb; z += 0.25) bolt([fx, -(c.R - 0.08), z], V(f, 0, 0));
        disc(c.za, -0.26);
        disc(c.zb, -0.26);
        spokes(c.za);
        spokes(c.zb);
        hazard(c.za + 0.15, c.zb - 0.15, -c.R + 0.06);
    }
}

function tiv2BuildFlap(s, cfg, M, hull, fixedTools, hydGroup, parent) {
    const T = TIV2_SKIRT_T;
    const bt = 0.012;
    const H = TIV2_SKIRT_H;
    const c = Object.assign({ h: H }, cfg);
    const extent = cfg.kind === 'rect' ? [cfg.z0, cfg.z1]
        : cfg.kind === 'arch' ? [cfg.zc - cfg.R, cfg.zc + cfg.R]
            : [cfg.za - cfg.R, cfg.zb + cfg.R];

    const pivot = new THREE.Group();
    pivot.name = 'tivFlap_' + (s < 0 ? 'L' : 'R') + '_' + cfg.key;
    pivot.position.set(s * TIV2_HINGE_X, TIV2_HINGE_Y, 0);
    parent.add(pivot);

    const fb = tivBatcher(pivot);
    const tools = tiv2Tools(fb, M);

    const geo = new THREE.ExtrudeGeometry(tiv2FlapShape(cfg.kind, c), {
        depth: T, bevelEnabled: true, bevelThickness: bt, bevelSize: bt, bevelSegments: 1, curveSegments: 20
    });
    geo.rotateY(-Math.PI / 2);
    geo.translate(T / 2, 0, 0);
    fb.add(geo, M.plate, new THREE.Matrix4());

    for (const f of [-1, 1]) tiv2FlapDetails(tools, cfg.kind, c, f, f * (T / 2 + bt + 0.004), M);

    // hinge barrel, control horn, knuckle
    const mid = (extent[0] + extent[1]) / 2;
    tools.cyl(0.05, 0.05, extent[1] - extent[0], 12, M.darkSteel, [0, 0, mid], [Math.PI / 2, 0, 0]);
    const HORN_R = 0.22;
    tools.rbox(0.05, HORN_R + 0.02, 0.05, M.darkSteel, [0, -HORN_R / 2, cfg.hornZ], [0, 0, 0], 0.012);
    tools.cyl(0.06, 0.06, 0.07, 10, M.darkSteel, [0, 0, cfg.hornZ], [Math.PI / 2, 0, 0]);
    fb.flush();

    // fixed anchor bracket on the hull
    const anchor = new THREE.Vector3(s * 1.62, 1.3, cfg.hornZ);
    const hx = hull.at(cfg.hornZ, 'wl');
    const bw = 1.63 - hx + 0.03;
    fixedTools.rbox(bw, 0.12, 0.08, M.darkSteel, [s * (hx - 0.02 + bw / 2), 1.3, cfg.hornZ], [0, 0, 0], 0.02);

    const hyd = tiv2MakeHydraulic(hydGroup, M, { barrelLen: 0.36 });
    const tip = new THREE.Vector3();

    return {
        pivot,
        apply(k) {
            const alpha = Math.PI * (1 - k);
            const phi = s * alpha;
            pivot.rotation.z = phi;
            tip.set(s * TIV2_HINGE_X + HORN_R * Math.sin(phi), TIV2_HINGE_Y - HORN_R * Math.cos(phi), cfg.hornZ);
            hyd.update(anchor, tip);
        }
    };
}

function tiv2BuildApron(name, front, M, fixedTools, hydGroup, parent) {
    const width = 1.5;
    const h = front ? 0.38 : 0.44;
    const T = 0.06;
    const hz = front ? -4.44 : 4.44;
    const hy = front ? 0.33 : 0.4;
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
    t.rbox(width, h, T, M.plate, [0, -h / 2, 0], [0, 0, 0], 0.02);
    t.cyl(0.04, 0.04, width, 12, M.darkSteel, [0, 0, 0], [0, 0, Math.PI / 2]);
    const fz = out * (T / 2 + 0.006);
    const n = Math.round((width - 0.1) / 0.12);
    const w = (width - 0.1) / n;
    for (let i = 0; i < n; i++) t.box(w, 0.06, 0.012, i % 2 ? M.hazWhite : M.hazRed, [-(width - 0.1) / 2 + w * (i + 0.5), -h + 0.06, fz]);
    for (const x of [-0.5, 0, 0.5]) t.rbox(0.05, h - 0.14, 0.03, M.plateTrim, [x, -h / 2 - 0.02, fz + out * 0.012], [0, 0, 0], 0.01);
    for (let x = -0.68; x <= 0.69; x += 0.17) t.bolt([x, -0.07, fz + out * 0.004], V(0, 0, out));
    const hornsAt = [-1, 1].map(s => s * (width / 2 + 0.04));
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

function tiv2BuildSpike(parent, M, x, z, y0, tilt, s) {
    const PI = Math.PI;
    const V = (a, b, c) => new THREE.Vector3(a, b, c);
    const spike = new THREE.Group();
    spike.name = 'anchorSpike';
    spike.position.set(x, y0, z);
    spike.rotation.z = s * tilt;
    parent.add(spike);

    const sb = tivBatcher(spike);
    const st = tiv2Tools(sb, M);
    st.cyl(0.1, 0.125, 0.65, 14, M.hydBarrel, [0, 0.105, 0]);
    st.cyl(0.17, 0.17, 0.04, 16, M.darkSteel, [0, -0.02, 0]);
    st.cyl(0.14, 0.14, 0.04, 14, M.darkSteel, [0, -0.2, 0]);
    for (let i = 0; i < 6; i++) {
        const a = i * PI / 3;
        st.bolt([Math.cos(a) * 0.14, -0.045, Math.sin(a) * 0.14], V(0, -1, 0));
    }
    sb.flush();

    const ram = new THREE.Group();
    ram.name = 'ramShaft';
    ram.userData.stowY = 0;
    ram.userData.deployY = -0.5;
    spike.add(ram);
    const rb = tivBatcher(ram);
    const rt = tiv2Tools(rb, M);
    rt.cyl(0.062, 0.062, 0.55, 12, M.hydRod, [0, 0.085, 0]);
    rt.cyl(0.09, 0.09, 0.03, 12, M.darkSteel, [0, -0.19, 0]);
    rt.put(new THREE.ConeGeometry(0.085, 0.16, 10), M.chrome, [0, -0.27, 0], [PI, 0, 0]);
    for (let i = 0; i < 3; i++) {
        const a = i * PI * 2 / 3;
        rt.put(new THREE.ConeGeometry(0.03, 0.12, 6), M.chrome, [Math.cos(a) * 0.075, -0.22, Math.sin(a) * 0.075], [PI, 0, 0]);
    }
    rb.flush();

    spike.userData.ramShaft = ram;
    return {
        spike,
        apply(k) {
            ram.position.y = tiv2Lerp(ram.userData.stowY, ram.userData.deployY, k);
        }
    };
}

function tiv2NamedGroup(name, parent) {
    const g = new THREE.Group();
    g.name = name;
    parent.add(g);
    return g;
}

function createTIVDeploymentArmor(group) {
    const ground = typeof ROAD_SURFACE_Y !== 'undefined' ? ROAD_SURFACE_Y : TIV2_DEFAULT_GROUND;
    const M = tiv2Materials();
    const hull = tiv2HullModel();

    const armorGroup = new THREE.Group();
    armorGroup.name = 'tivArmorSystem';
    armorGroup.position.y = ground;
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

    // side armor: front wheel cover, mid door skirt, tandem wheel cover (hinged, 180 degree swing)
    const flapCfgs = [
        { key: 'FrontWheel', kind: 'arch', zc: -2.45, R: 0.6, hornZ: -1.76, start: 0.0 },
        { key: 'Mid', kind: 'rect', z0: -1.62, z1: 0.74, hornZ: 0.8, start: 0.05 },
        { key: 'RearWheel', kind: 'tandem', za: 1.5, zb: 2.55, R: 0.6, hornZ: 3.21, start: 0.1 }
    ];
    for (const s of [-1, 1]) {
        const side = s < 0 ? leftArmor : rightArmor;
        fixedTools.cyl(0.03, 0.03, 6.5, 10, M.steel, [s * TIV2_HINGE_X, TIV2_HINGE_Y, 0.05], [Math.PI / 2, 0, 0]);
        for (const cfg of flapCfgs) {
            const flap = tiv2BuildFlap(s, cfg, M, hull, fixedTools, hydGroup, side);
            const st = cfg.start + (s > 0 ? 0.03 : 0);
            add(flap.pivot.name, st, st + 0.36, flap.apply);
            sideSkirts.push(flap.pivot);
        }
    }

    // front and rear aprons (fold under the bumpers)
    const frontApron = tiv2BuildApron('tivFrontApron', true, M, fixedTools, hydGroup, frontArmor);
    const rearApron = tiv2BuildApron('tivRearApron', false, M, fixedTools, hydGroup, rearArmor);
    add('frontApron', 0.22, 0.58, frontApron.apply);
    add('rearApron', 0.28, 0.64, rearApron.apply);

    // ground anchor spikes
    const spikeCfgs = [
        { x: -1.28, z: -3.62, tilt: 0.12, s: -1, start: 0.52, end: 0.86 },
        { x: 1.28, z: -3.62, tilt: 0.12, s: 1, start: 0.55, end: 0.89 },
        { x: -1.1, z: 3.72, tilt: 0.24, s: -1, start: 0.62, end: 0.95 },
        { x: 1.1, z: 3.72, tilt: 0.24, s: 1, start: 0.66, end: 1.0 }
    ];
    for (const c of spikeCfgs) {
        const sp = tiv2BuildSpike(anchorSystem, M, c.x, c.z, hull.at(c.z, 'yb'), c.tilt, c.s);
        add('anchorSpike', c.start, c.end, sp.apply);
        anchorSpikes.push(sp.spike);
    }
    fixedBatcher.flush();

    // rear tail lights and warning strip stay on the body; only mechanics live here
    const ud = armorGroup.userData;
    ud.armorParts = armorParts;
    ud.sideSkirts = sideSkirts;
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

// pose the armor at progress t (0 = stowed, 1 = deployed); kept for existing callers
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

// optional keyboard hook; call once yourself if you want a key (default G) and it does not clash with existing keys
function bindTIV2ArmorKey(code = 'KeyG') {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', (e) => {
        if (e.code !== code || e.repeat) return;
        const el = document.activeElement;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
        toggleTIV2Armor();
    });
}

// requested convenience names, installed only when nothing with that name exists yet
if (typeof globalThis !== 'undefined') {
    if (typeof deployArmor === 'undefined') globalThis.deployArmor = deployTIV2Armor;
    if (typeof retractArmor === 'undefined') globalThis.retractArmor = retractTIV2Armor;
    if (typeof toggleArmor === 'undefined') globalThis.toggleArmor = toggleTIV2Armor;
    if (typeof updateArmorDeployment === 'undefined') globalThis.updateArmorDeployment = updateTIV2ArmorDeployment;
}
export {
    buildTIV,
    createTIVDeploymentArmor,
    deployTIVArmor
};