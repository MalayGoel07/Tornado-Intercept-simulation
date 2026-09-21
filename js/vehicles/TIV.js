import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _tivQ=new THREE.Quaternion();
const _tivE=new THREE.Euler();
const _tivP=new THREE.Vector3();
const _tivS=new THREE.Vector3(1,1,1);
let _tivGrain=null;
let tivDeploymentArmor=null;

function tivMatrix(x,y,z,rot=null){
    _tivE.set((rot&&rot.x)||0,(rot&&rot.y)||0,(rot&&rot.z)||0);
    _tivQ.setFromEuler(_tivE);
    return new THREE.Matrix4().compose(_tivP.set(x,y,z),_tivQ,_tivS);
}

function tivRoundedBox(w,h,d,r=.05,seg=1){
    const radius=Math.max(.002,Math.min(r,w/2-.002,h/2-.002,d/2-.002));
    return new RoundedBoxGeometry(w,h,d,seg,radius);
}

function tivGrainTexture(){
    if(_tivGrain||typeof document==='undefined')return _tivGrain;
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=128;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#808080';
    ctx.fillRect(0,0,128,128);
    let seed=1337;
    const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
    for(let i=0;i<2600;i++){
        const v=92+Math.floor(rnd()*76);
        ctx.fillStyle='rgb('+v+','+v+','+v+')';
        ctx.fillRect(rnd()*128,rnd()*128,1+rnd()*2,1);
    }
    const tex=new THREE.CanvasTexture(canvas);
    tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
    tex.anisotropy=4;
    _tivGrain=tex;
    return tex;
}

function tivProjectUV(g,scale){
    const p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv;
    for(let i=0;i<p.count;i++){
        const ax=Math.abs(n.getX(i)),ay=Math.abs(n.getY(i)),az=Math.abs(n.getZ(i));
        let u,v;
        if(ax>=ay&&ax>=az){u=p.getZ(i);v=p.getY(i);}
        else if(ay>=az){u=p.getX(i);v=p.getZ(i);}
        else{u=p.getX(i);v=p.getY(i);}
        uv.setXY(i,u*scale,v*scale);
    }
}

function tivBatcher(target){
    const buckets=new Map();
    return{
        add(geometry,material,matrix){
            const g=geometry.index?geometry.toNonIndexed():geometry.clone();
            for(const name of Object.keys(g.attributes))if(name!=='position'&&name!=='normal'&&name!=='uv')g.deleteAttribute(name);
            if(!g.attributes.normal)g.computeVertexNormals();
            if(!g.attributes.uv)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
            g.clearGroups();
            g.applyMatrix4(matrix);
            if(material.userData.tile)tivProjectUV(g,material.userData.tile);
            if(!buckets.has(material))buckets.set(material,[]);
            buckets.get(material).push(g);
        },
        flush(){
            for(const[material,list]of buckets){
                const merged=mergeGeometries(list,false);
                list.forEach(g=>g.dispose());
                if(!merged)continue;
                const mesh=new THREE.Mesh(merged,material);
                mesh.castShadow=!material.transparent;
                mesh.receiveShadow=true;
                target.add(mesh);
            }
            buckets.clear();
        }
    };
}

function tivStrut(batcher,a,b,radius,mat,seg=8){
    const dir=new THREE.Vector3().subVectors(b,a);
    const len=dir.length();
    const quat=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());
    const mid=new THREE.Vector3().addVectors(a,b).multiplyScalar(.5);
    batcher.add(new THREE.CylinderGeometry(radius,radius,len,seg),mat,new THREE.Matrix4().compose(mid,quat,_tivS));
}

function tivBar(batcher,a,b,size,mat){
    const dir=new THREE.Vector3().subVectors(b,a);
    const len=dir.length();
    const quat=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1,0,0),dir.normalize());
    const mid=new THREE.Vector3().addVectors(a,b).multiplyScalar(.5);
    batcher.add(new THREE.BoxGeometry(len+size,size,size),mat,new THREE.Matrix4().compose(mid,quat,_tivS));
}

function tivSlabGeometry(a,b,c,d,thick,hint){
    let pts=[a,b,c,d];
    const n=new THREE.Vector3().crossVectors(b.clone().sub(a),d.clone().sub(a)).normalize();
    if(n.dot(hint)<0){pts=[a,d,c,b];n.negate();}
    const low=pts.map(p=>p.clone().addScaledVector(n,-.004));
    const high=pts.map(p=>p.clone().addScaledVector(n,thick));
    const verts=[];
    const tri=(p,q,r)=>verts.push(p.x,p.y,p.z,q.x,q.y,q.z,r.x,r.y,r.z);
    tri(high[0],high[1],high[2]);
    tri(high[0],high[2],high[3]);
    for(let i=0;i<4;i++){
        const j=(i+1)%4;
        tri(low[i],low[j],high[j]);
        tri(low[i],high[j],high[i]);
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    g.computeVertexNormals();
    return g;
}

function tivQuadGeometry(a,b,c,d){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute([
        a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z,
        a.x,a.y,a.z,c.x,c.y,c.z,d.x,d.y,d.z
    ],3));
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
        [4.30, 0.50, 0.70, 0.75, 0.70, 0.68, 0.72, 0.48, 0.82]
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
 
    buildTIV2RearNose(ctx);
    buildTIV2Cab(ctx);
    buildTIV2SideArmor(ctx);
    buildTIV2Turret(ctx);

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
 
    for (const x of [-1.05, 1.05]) {
        addWheel(group, x, WHEEL_Y, -2.45, TIRE_R, 0.36);
        addWheel(group, x, WHEEL_Y, 1.5, TIRE_R, 0.36);
        addWheel(group, x, WHEEL_Y, 2.55, TIRE_R, 0.36);
    }
 
    body.flush();
    bodyGroup.rotation.y = Math.PI
    tivDeploymentArmor=createTIVDeploymentArmor(group,tailLampMat);
    return bodyGroup;
}
function buildTIV2RearNose(ctx) {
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
            rbox(0.14, 0.3, 0.85, M.darkSteel, [s * 1.4, 0.62, z], [0, 0, 0], 0.04);
        }
        rbox(0.05, 0.5, 1.1, M.steel, [s * 1.45, 0.5, 1.85], [0, 0, 0], 0.02);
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

function createTIVDeploymentArmor(group,redLightMat){
    const armorGroup=new THREE.Group();

    const deploymentArmorMat=new THREE.MeshStandardMaterial({color:0x15191c,metalness:0.9,roughness:0.3});
    const armorTrimMat=new THREE.MeshStandardMaterial({color:0x30363a,metalness:0.92,roughness:0.24});
    const rearHolderMat=new THREE.MeshStandardMaterial({color:0x24282b,metalness:0.9,roughness:0.27});
    const rearHolderSteelMat=new THREE.MeshStandardMaterial({color:0x737a7f,metalness:0.94,roughness:0.18});

    const rounded=(x,y,z,r=0.07)=>new RoundedBoxGeometry(x,y,z,5,r);

    const bolt=(x,y,z,axis='z')=>{
        const m=new THREE.Mesh(new THREE.CylinderGeometry(0.02,0.02,0.02,6),armorTrimMat);
        m.position.set(x,y,z);
        if(axis==='z')m.rotation.x=Math.PI/2;
        if(axis==='x')m.rotation.z=Math.PI/2;
        armorGroup.add(m);
    };

    // SIDE SKIRTS
    const sideSkirts=[];
    for(const x of [-1,1]){
        const skirt=new THREE.Group();
        skirt.name='sideSkirt_'+(x<0?'L':'R');

        const panel=new THREE.Mesh(rounded(0.08,0.62,4,0.04),deploymentArmorMat);
        panel.position.set(0,-0.31,0);
        panel.castShadow=true;
        panel.receiveShadow=true;
        skirt.add(panel);

        const panelTrim=new THREE.Mesh(rounded(0.1,0.08,4.06,0.02),armorTrimMat);
        panelTrim.position.set(0,-0.6,0);
        skirt.add(panelTrim);

        for(const z of [-1.55,-0.5,0.5,1.55]){
            const seam=new THREE.Mesh(rounded(0.1,0.62,0.03,0.01),armorTrimMat);
            seam.position.set(0,-0.31,z);
            skirt.add(seam);
        }

        skirt.position.set(x*1.58,0.62,-1);
        skirt.userData.stowY=0.62;
        skirt.userData.deployY=0.08;
        armorGroup.add(skirt);
        sideSkirts.push(skirt);
    }

    // STATIC REAR ARMOR HOLDERS
    const rearArmorHolders=new THREE.Group();
    rearArmorHolders.name='staticRearArmorHolders';

    for(const x of [-1.08,1.08]){
        const column=new THREE.Mesh(rounded(0.20,1.55,0.24,0.035),rearHolderMat);
        column.position.set(x,0.25,4.42);
        column.castShadow=true;
        column.receiveShadow=true;
        rearArmorHolders.add(column);

        const upperBracket=new THREE.Mesh(rounded(0.34,0.22,0.38,0.04),rearHolderMat);
        upperBracket.position.set(x,0.86,4.42);
        upperBracket.castShadow=true;
        rearArmorHolders.add(upperBracket);

        const lowerBracket=new THREE.Mesh(rounded(0.34,0.20,0.38,0.04),rearHolderMat);
        lowerBracket.position.set(x,-0.38,4.42);
        lowerBracket.castShadow=true;
        rearArmorHolders.add(lowerBracket);

        const guideRod=new THREE.Mesh(
            new THREE.CylinderGeometry(0.055,0.055,1.05,10),
            rearHolderSteelMat
        );
        guideRod.position.set(x,0.25,4.24);
        guideRod.castShadow=true;
        rearArmorHolders.add(guideRod);

        const cap=new THREE.Mesh(
            new THREE.CylinderGeometry(0.085,0.085,0.10,10),
            rearHolderMat
        );
        cap.position.set(x,0.80,4.24);
        cap.castShadow=true;
        rearArmorHolders.add(cap);
    }

    rearArmorHolders.position.y=1;

    // STATIC HOLDER BELONGS TO VEHICLE ROOT
    group.add(rearArmorHolders);

    // REAR DEPLOYMENT ARMOR
    const rearDeploymentArmor=new THREE.Group();
    rearDeploymentArmor.name='rearDeploymentArmor';

    const rearSections=[
        [-1.18,4.05],[-0.82,4.28],[-0.42,4.45],[0,4.50],
        [0.42,4.45],[0.82,4.28],[1.18,4.05]
    ];

    const rearCurve=new THREE.CatmullRomCurve3(
        rearSections.map(([x,z])=>new THREE.Vector3(x,0,z)),
        false,'catmullrom',0.5
    );

    const makeCurvedPanel=(t0,t1,topY,bottomY,thickness,material)=>{
        const samples=7;
        const vertices=[];
        const indices=[];

        for(let i=0;i<=samples;i++){
            const t=THREE.MathUtils.lerp(t0,t1,i/samples);
            const p=rearCurve.getPointAt(t);
            const tangent=rearCurve.getTangentAt(t).normalize();
            const normal=new THREE.Vector3(-tangent.z,0,tangent.x).normalize();
            const half=thickness/2;
            const front=p.clone().addScaledVector(normal,half);
            const back=p.clone().addScaledVector(normal,-half);

            vertices.push(
                front.x,topY,front.z,
                front.x,bottomY,front.z,
                back.x,topY,back.z,
                back.x,bottomY,back.z
            );
        }

        for(let i=0;i<samples;i++){
            const a=i*4;
            const b=(i+1)*4;

            indices.push(a,b,a+1,b,b+1,a+1);
            indices.push(a+2,a+3,b+2,b+2,a+3,b+3);
            indices.push(a,a+2,b,b,a+2,b+2);
            indices.push(a+1,b+1,a+3,b+1,b+3,a+3);

            if(i===0)indices.push(a,a+1,a+2,a+1,a+3,a+2);
            if(i===samples-1)indices.push(b,b+2,b+1,b+1,b+2,b+3);
        }

        const geometry=new THREE.BufferGeometry();
        geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();

        const mesh=new THREE.Mesh(geometry,material);
        mesh.castShadow=true;
        mesh.receiveShadow=true;
        return mesh;
    };

    // REAR ARMOR SECTIONS
    const rearArmorSections=[];

    for(let i=0;i<6;i++){
        const t0=i/6;
        const t1=(i+1)/6;
        const plate=makeCurvedPanel(t0,t1,0.30,-0.40,0.16,deploymentArmorMat);
        plate.name=`rearArmorSection_${i}`;
        rearArmorSections.push(plate);
        rearDeploymentArmor.add(plate);
    }

    // REAR CURVED TRIM
    const rearTrimSections=[];

    for(let i=0;i<6;i++){
        const t0=i/6;
        const t1=(i+1)/6;
        const trim=makeCurvedPanel(t0,t1,-0.345,-0.455,0.10,armorTrimMat);
        trim.name=`rearArmorTrim_${i}`;
        rearTrimSections.push(trim);
        rearDeploymentArmor.add(trim);
    }

    // TAIL LIGHT
    const tailLight=new THREE.Mesh(
        rounded(1.75,0.14,0.08,0.025),
        redLightMat
    );
    tailLight.position.set(0,0,4.39);
    rearDeploymentArmor.add(tailLight);

    // REAR VERTICAL TRIMS
    for(const x of [-0.9,0.9]){
        const verticalTrim=new THREE.Mesh(
            rounded(0.18,1.0,0.22,0.04),
            armorTrimMat
        );
        verticalTrim.position.set(x,0.18,4.02);
        verticalTrim.rotation.y=x<0?-0.35:0.35;
        verticalTrim.castShadow=true;
        verticalTrim.receiveShadow=true;
        rearDeploymentArmor.add(verticalTrim);
    }

    armorGroup.add(rearDeploymentArmor);
    rearDeploymentArmor.position.z+=0.1;

    armorGroup.userData.sideSkirts=sideSkirts;
    armorGroup.userData.rearArmorSections=rearArmorSections;
    armorGroup.userData.rearTrimSections=rearTrimSections;
    armorGroup.userData.rearCurve=rearCurve;
    armorGroup.userData.rearArmorHolders=rearArmorHolders;

    group.add(armorGroup);

    armorGroup.position.y=-0.15;
    armorGroup.visible=true;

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