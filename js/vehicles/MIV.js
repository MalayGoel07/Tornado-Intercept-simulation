import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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

    const onRake = (t, x, offset) =>V(x,0.95 + offset,-4.30 + 0.80 * t).toArray();
    box(1.62, 0.03, 0.6, M.mesh, onRake(0.45, 0, 0.02));
    for (let i = 0; i < 19; i++) {
        box(0.03, 0.035, 0.56, M.darkSteel, onRake(0.45, -0.774 + i * 0.086, 0.042));
    }
    box(1.72, 0.045, 0.055, M.steel, onRake(0.78, 0, 0.032));
    box(1.72, 0.045, 0.055, M.steel, onRake(0.12, 0, 0.032));
    box(1.3, 0.03, 0.07, M.mesh, onRake(0.05, 0, 0.024));
    for (const s of [-1, 1]) {
        box(0.055, 0.045, 0.7, M.steel, onRake(0.45, s * 0.86, 0.032));
        box(0.44, 0.04, 0.27, M.armor, onRake(0.88, s * 0.98, 0.026));
        box(0.32, 0.03, 0.17, headLampMat, onRake(0.88, s * 0.98, 0.046));
        for (let i = 0; i < 4; i++) {
            box(0.012, 0.014, 0.19, M.steel, onRake(0.88, s * (0.98 - 0.13 + i * 0.087), 0.07), [0, 0, 0]);
        }
        for (let i = 0; i < 3; i++) {
            box(0.34, 0.014, 0.012, M.steel, onRake(0.83 + i * 0.05, s * 0.98, 0.07), [0, 0, 0]);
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

    const addWheel = (target,x,y,z,r,width) => {
    const wheelGroup = new THREE.Group();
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
        new THREE.CylinderGeometry(r,r,width,24),
        tireMat
    );
    tire.rotation.z=Math.PI/2;

    const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(r*0.42,r*0.42,width+0.02,16),
        hubMat
    );
    hub.rotation.z=Math.PI/2;

    wheelGroup.add(tire,hub);
    wheelGroup.position.set(x,y,z);
    target.add(wheelGroup);
};

    for (const x of [-1.1, 1.1]) {
        addWheel(group, x, WHEEL_Y, -2.75, TIRE_R, 0.38);
        addWheel(group, x, WHEEL_Y, 1.8, TIRE_R, 0.38);
        addWheel(group, x, WHEEL_Y, 2.95, TIRE_R, 0.38);
    }

    body.flush();
    return bodyGroup;
}