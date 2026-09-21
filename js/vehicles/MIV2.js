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
    const V = (x,y,z) => new THREE.Vector3(x,y,z);
    const lerp = (a,b,t) => a.clone().lerp(b,t);

    const surface = (m,tile) => {
        if (grain && tile) {
            m.bumpMap = grain;
            m.bumpScale = 0.55;
            m.userData.tile = tile;
        }
        return m;
    };

    const std = (color,metalness,roughness,tile) => surface(new THREE.MeshStandardMaterial({color,metalness,roughness}),tile);
    const coat = (color,metalness,roughness,clearcoat,tile) => surface(new THREE.MeshPhysicalMaterial({color,metalness,roughness,clearcoat,clearcoatRoughness:0.32}),tile);

    const headLampMat = typeof lightMat !== 'undefined' ? lightMat : new THREE.MeshStandardMaterial({color:0xfff2d0,emissive:0xffe0a0,emissiveIntensity:0.9,roughness:0.3});
    const tailLampMat = typeof redLightMat !== 'undefined' ? redLightMat : new THREE.MeshStandardMaterial({color:0xff2a2a,emissive:0xff1010,emissiveIntensity:0.9,roughness:0.3});
    const amberMat = typeof amberLightMat !== 'undefined' ? amberLightMat : new THREE.MeshStandardMaterial({color:0xff9a1f,emissive:0xff6a00,emissiveIntensity:0.8,roughness:0.35});

    const M = {
        paint: coat(0xf2f2f2,0.25,0.42,0.3,1.6),
        plate: coat(0xffffff,0.35,0.35,0.4,1.6),
        armor: std(0xdfe3e6,0.5,0.42,1.6),
        steel: std(0x7a8085,0.85,0.32),
        darkSteel: std(0x3d4247,0.8,0.4,1.6),
        ring: std(0x9a9fa5,0.85,0.3),
        mesh: std(0x08090a,0.7,0.6),
        amber: std(0x080808,0.7,0.4),
        red: coat(0xcf1d25,0.3,0.4,0.5),
        white: std(0xf2f2ee,0.2,0.5),
        tan: std(0xb08b58,0.4,0.55),
        interior: new THREE.MeshStandardMaterial({color:0x06080a,metalness:0.2,roughness:0.8,side:THREE.DoubleSide}),
        glass: new THREE.MeshPhysicalMaterial({color:0x2b4553,metalness:0.3,roughness:0.05,clearcoat:1,clearcoatRoughness:0.03,transparent:true,opacity:0.7,side:THREE.DoubleSide}),
        glassBlue: new THREE.MeshPhysicalMaterial({color:0x1f3d63,metalness:0.3,roughness:0.05,clearcoat:1,clearcoatRoughness:0.03,transparent:true,opacity:0.72,side:THREE.DoubleSide})
    };

    const put = (geo,mat,p=[0,0,0],r=null) => body.add(geo,mat,MIVMATRIX(p[0],p[1],p[2],r ? {x:r[0],y:r[1],z:r[2]} : null));
    const box = (w,h,d,mat,p,r) => put(new THREE.BoxGeometry(w,h,d),mat,p,r);
    const rbox = (w,h,d,mat,p,r,radius=0.02) => put(MIVROUNDEDBOX(w,h,d,radius),mat,p,r);
    const cyl = (rt,rb,h,seg,mat,p,r) => put(new THREE.CylinderGeometry(rt,rb,h,seg),mat,p,r);
    const rod = (a,b,radius,mat,seg=8) => mivStrut(body,a,b,radius,mat,seg);
    const bar = (a,b,size,mat) => mivBar(body,a,b,size,mat);

    const boltGeo = new THREE.CylinderGeometry(0.02,0.02,0.02,6);
    const bolt = (p,dir) => {
        const q = new THREE.Quaternion().setFromUnitVectors(V(0,1,0),dir.clone().normalize());
        body.add(boltGeo,M.steel,new THREE.Matrix4().compose(V(p[0],p[1],p[2]),q,_tivS));
    };

    const slab = (a,b,c,d,thick,mat,hint) => body.add(mivSlabGeometry(a,b,c,d,thick,hint),mat,new THREE.Matrix4());

    const framedPanel = (a,b,c,d,hint,frameMat,options={}) => {
        const n = new THREE.Vector3().crossVectors(b.clone().sub(a),d.clone().sub(a)).normalize();
        if(n.dot(hint)<0)n.negate();
        const lift = (p,k) => p.clone().addScaledVector(n,k);
        const size = options.size || 0.055;
        const glass = options.glass || M.glass;

        body.add(mivQuadGeometry(lift(a,0.006),lift(b,0.006),lift(c,0.006),lift(d,0.006)),M.interior,new THREE.Matrix4());
        body.add(mivQuadGeometry(lift(a,0.016),lift(b,0.016),lift(c,0.016),lift(d,0.016)),glass,new THREE.Matrix4());

        const ring = [a,b,c,d];
        for(let i=0;i<4;i++)bar(lift(ring[i],0.022),lift(ring[(i+1)%4],0.022),size,frameMat);
        for(const t of options.uprights || [])bar(lift(lerp(a,b,t),0.022),lift(lerp(d,c,t),0.022),size*0.8,frameMat);
        for(const t of options.rails || [])bar(lift(lerp(a,d,t),0.022),lift(lerp(b,c,t),0.022),size*0.8,frameMat);
    };

    const table = [
        [-4.30,0.50,0.98,1.15,0.72,1.08,0.82,0.96,0.92],
        [-3.90,0.44,1.22,1.40,0.98,1.30,1.10,1.12,1.20],
        [-3.50,0.42,1.32,1.50,1.15,1.40,1.32,1.25,1.48],
        [-2.70,0.42,1.32,1.50,1.20,1.40,1.40,1.27,1.56],
        [-2.15,0.42,1.32,1.50,1.20,1.40,1.48,1.27,1.63],
        [-0.95,0.42,1.32,1.50,1.20,1.40,1.48,1.10,2.20],
        [0.55,0.42,1.32,1.50,1.20,1.40,1.48,1.10,2.20],
        [0.552,0.42,1.32,1.50,1.20,1.40,2.08,1.18,2.20],
        [2.30,0.42,1.32,1.50,1.20,1.40,2.08,1.18,2.20],
        [3.45,0.42,1.32,1.48,1.18,1.38,2.02,1.18,2.15],
        [3.85,0.44,1.22,1.40,1.15,1.30,1.98,1.06,2.10],
        [4.30,0.50,0.92,1.02,1.00,0.92,1.90,0.80,2.02]
    ].map(([z,yb,wb,wl,yl,wu,ys,wt,yt]) => ({z,yb,wb,wl,yl,wu,ys,wt,yt}));

    const KEYS = ['yb','wb','wl','yl','wu','ys','wt','yt'];

    const at = (z,key) => {
        for(let i=0;i<table.length-1;i++){
            const a=table[i],b=table[i+1];
            if(z>=a.z&&z<=b.z){
                const t=(z-a.z)/(b.z-a.z);
                return a[key]+(b[key]-a[key])*t;
            }
        }
        return table[table.length-1][key];
    };

    const stationAt = z => {
        const s={z};
        for(const k of KEYS)s[k]=at(z,k);
        return s;
    };

    const ringOf = s => {
        const right=[[s.wb,s.yb],[s.wl,s.yb+0.20],[s.wl,s.yl],[s.wu,s.yl+0.03],[s.wu,s.ys],[s.wt,s.yt]];
        const left=right.map(([x,y])=>[-x,y]).reverse();
        return [...right,...left].map(([x,y])=>V(x,y,s.z));
    };

    const R = (edge,z,u,scale=1) => {
        const ring=ringOf(stationAt(z));
        const p=lerp(ring[edge],ring[edge+1],u);
        p.x*=scale;
        return p;
    };

    const loft = (edgeList,caps) => {
        const rings=table.map(ringOf);
        const n=rings[0].length;
        const verts=[];
        const tri=(a,b,c)=>verts.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);

        for(let i=0;i<rings.length-1;i++){
            const a=rings[i],b=rings[i+1];
            for(const j of edgeList){
                const k=(j+1)%n;
                tri(a[j],a[k],b[k]);
                tri(a[j],b[k],b[j]);
            }
        }

        if(caps){
            for(const [ring,front] of [[rings[0],true],[rings[rings.length-1],false]]){
                const c=ring.reduce((acc,p)=>acc.add(p),V(0,0,0)).multiplyScalar(1/ring.length);
                for(let k=0;k<n;k++){
                    const p=ring[k],q=ring[(k+1)%n];
                    if(front)tri(c,q,p);else tri(c,p,q);
                }
            }
        }

        const g=new THREE.BufferGeometry();
        g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
        return toCreasedNormals(g,0.55);
    };

    put(loft([3,4,5,6,7],false),M.paint);
    put(loft([0,1,2,8,9,10,11],false),M.armor);
    put(loft([],true),M.armor);

    const onRake = (t,x,offset=0) => V(x,0.95+offset,-4.30+0.80*t).toArray();

    box(1.62,0.03,0.60,M.mesh,onRake(0.45,0,0.02));
    for(let i=0;i<19;i++)box(0.03,0.035,0.56,M.darkSteel,onRake(0.45,-0.774+i*0.086,0.042));
    box(1.72,0.045,0.055,M.steel,onRake(0.78,0,0.032));
    box(1.72,0.045,0.055,M.steel,onRake(0.12,0,0.032));

    rbox(2.40,0.075,0.30,M.armor,[0,1.57,-2.13],[0,0,0],0.025);
    rbox(2.20,0.045,0.20,M.darkSteel,[0,1.625,-2.13],[0,0,0],0.015);

    for(let i=-4;i<=4;i++)box(0.035,0.018,0.14,M.steel,[i*0.18,1.665,-2.13]);

    for(const s of [-1,1]){
        box(0.44,0.04,0.27,M.armor,onRake(0.88,s*0.98,0.026));
        box(0.32,0.03,0.17,headLampMat,onRake(0.88,s*0.98,0.046));
        for(let i=0;i<4;i++)box(0.012,0.014,0.19,M.steel,onRake(0.88,s*(0.98-0.13+i*0.087),0.07));
        cyl(0.05,0.05,0.05,12,amberMat,[s*1.04,0.86,-4.16],[PI/2,0,0.3*s]);
    }

    rbox(2.16,0.22,0.14,M.armor,[0,0.64,-4.37],[0,0,0],0.03);
    rbox(1.50,0.07,0.10,M.steel,[0,0.56,-4.42],[0,0,0],0.02);
    box(0.90,0.09,0.04,M.mesh,[0,0.72,-4.45]);

    for(const s of [-1,1]){
        cyl(0.075,0.075,0.03,14,M.steel,[s*0.86,0.66,-4.45],[PI/2,0,0]);
        cyl(0.055,0.055,0.05,14,headLampMat,[s*0.86,0.66,-4.46],[PI/2,0,0]);
        rbox(0.10,0.14,0.14,M.red,[s*0.32,0.55,-4.46],[0,0,0],0.02);
    }

    const wfA=V(-1.18,1.78,-2.12),wfB=V(1.18,1.78,-2.12),wfC=V(1.08,2.48,-1.03),wfD=V(-1.08,2.48,-1.03);
framedPanel(wfA,wfB,wfC,wfD,V(0,0,-1),M.steel,{size:0.07,glass:M.glassBlue,uprights:[0.5]});
rod(V(-1.18,1.78,-2.12),V(-1.08,2.48,-1.03),0.045,M.armor,6);
rod(V(1.18,1.78,-2.12),V(1.08,2.48,-1.03),0.045,M.armor,6);
rod(V(-1.08,2.48,-1.03),V(1.08,2.48,-1.03),0.045,M.armor,6);
rod(V(-1.18,1.78,-2.12),V(1.18,1.78,-2.12),0.045,M.armor,6);
rbox(2.12,0.07,0.16,M.armor,[0,2.62,-0.98],[0,0,0],0.02);

    const sidePane=(z0,z1,u0,u1,s,opts)=>framedPanel(R(4,z0,u0,s),R(4,z1,u0,s),R(4,z1,u1,s),R(4,z0,u1,s),V(s*0.94,0.34,0),M.amber,opts);

    for(const s of [-1,1]){
        sidePane(-1.78,-1.12,0.16,0.82,s,{size:0.05});
        sidePane(-1.04,-0.38,0.10,0.90,s,{size:0.05,uprights:[0.5]});
        sidePane(-0.28,0.42,0.10,0.90,s,{size:0.05,uprights:[0.5]});
        sidePane(0.85,1.65,0.14,0.86,s,{size:0.05,uprights:[0.5]});
        sidePane(1.76,2.28,0.14,0.86,s,{size:0.045});

        const fsx=s*1.54;
        box(0.035,0.045,0.34,M.red,[fsx,1.55,-2.75],[s*0.65,0,0]);
        box(0.035,0.045,0.34,M.white,[fsx,1.55,-2.75],[-s*0.65,0,0]);
        box(0.035,0.045,0.34,M.red,[fsx,1.55,-3.02],[-s*0.65,0,0]);
        box(0.035,0.045,0.34,M.white,[fsx,1.55,-3.02],[s*0.65,0,0]);
        
        box(0.06,0.05,1.90,M.darkSteel,[s*1.52,0.68,-1.03]);
        box(0.014,0.80,0.02,M.mesh,[s*1.446,1.28,0.58]);
        rbox(0.05,0.62,1.70,M.plate,[s*1.465,1.48,1.78],[0,0,0],0.015);

        for(let i=0;i<6;i++)bolt([s*1.49,1.23,1.05+i*0.28],V(s,0,0));
        cyl(0.05,0.05,0.05,12,amberMat,[s*1.04,0.86,-0.90],[PI/2,0,0]);
    }

    const railBig=(s,y,z0,z1)=>{
        rod(V(s*1.54,y,z0),V(s*1.54,y,z1),0.035,M.darkSteel,8);
        rod(V(s*1.54,y,z0),V(s*1.40,y-0.10,z0),0.035,M.darkSteel,8);
        rod(V(s*1.54,y,z1),V(s*1.40,y+0.10,z1),0.035,M.darkSteel,8);
    };

    const railSmall=(s,y,z0,z1)=>{
        rod(V(s*1.57,y,z0),V(s*1.57,y,z1),0.025,M.steel,8);
        rod(V(s*1.57,y,z0),V(s*1.47,y-0.06,z0),0.025,M.steel,8);
        rod(V(s*1.57,y,z1),V(s*1.47,y+0.06,z1),0.025,M.steel,8);
    };

    for(const s of [-1,1]){
        railBig(s,1.00,-1.78,-0.55);
        railBig(s,1.00,0.70,1.85);
        railSmall(s,1.05,2.00,2.78);

        box(0.018,0.035,0.16,i%2?M.white:M.red,[s*1.535,1.42,0.90+i*0.20]);
    }
    var i;
    for(const s of [-1,1]){
        for(let i=0;i<5;i++){
            box(0.018,0.035,0.16,i%2?M.white:M.red,[s*1.535,1.42,0.90+i*0.20]);
        }
    }

    const rc={z0:1.95,z1:3.48,y0:2.02,y1:2.63,w0:1.16,w1:0.98};

    rbox(2.28,0.16,1.48,M.armor,[0,rc.y0,2.70],[0,0,0],0.025);
    rbox(1.92,0.12,1.30,M.plate,[0,rc.y1,2.72],[0,0,0],0.025);

    const rearSide=s=>{
        const x0=s*rc.w0,x1=s*rc.w1;
        const a=V(x0,rc.y0,rc.z0),b=V(x0,rc.y0,rc.z1),c=V(x1,rc.y1,rc.z1-0.12),d=V(x1,rc.y1,rc.z0);
        slab(a,b,c,d,0.045,M.armor,V(s,0,0));

        const wa=V(s*1.165,2.20,2.18),wb=V(s*1.165,2.20,2.88),wc=V(s*1.00,2.50,3.16),wd=V(s*1.00,2.50,2.18);
        framedPanel(wa,wb,wc,wd,V(s,0.25,0),M.amber,{size:0.045,glass:M.glassBlue,uprights:[0.5]});
    };

    rearSide(-1);
    rearSide(1);

    const rfA=V(-1.16,2.18,2.00),rfB=V(1.16,2.18,2.00),rfC=V(0.98,2.50,2.32),rfD=V(-0.98,2.50,2.32);
    framedPanel(rfA,rfB,rfC,rfD,V(0,0.6,-0.6),M.amber,{size:0.05,glass:M.glassBlue});
    box(2.05,0.08,0.12,M.armor,[0,2.56,2.30]);

    for(const s of [-1,1]){
        rod(V(s*1.00,2.58,2.08),V(s*0.88,2.70,2.12),0.025,M.darkSteel,6);
        rod(V(s*1.00,2.58,3.35),V(s*0.88,2.70,3.30),0.025,M.darkSteel,6);
    }

    rbox(0.82,0.06,0.68,M.darkSteel,[0,2.71,2.72],[0,0,0],0.02);
    rbox(0.64,0.04,0.50,M.armor,[0,2.755,2.72],[0,0,0],0.015);

    const tz=0.15;
    const canopyY0=2.28;
    const canopyY1=2.78;
    const canopyRb=0.78;
    const canopyRt=0.58;

    cyl(0.88,0.88,0.05,8,M.steel,[0,canopyY0,tz],[0,PI/8,0]);
    cyl(canopyRt,canopyRb,canopyY1-canopyY0,8,M.darkSteel,[0,(canopyY0+canopyY1)/2,tz],[0,PI/8,0]);
    cyl(0.58,0.58,0.07,8,M.plate,[0,2.82,tz],[0,PI/8,0]);

    const vert=(ang,r,y)=>V(Math.sin(ang)*r,y,tz+Math.cos(ang)*r);

    for(let m=1;m<8;m++){
        const c=m*PI/4;
        const b0=vert(c-PI/8,canopyRb,canopyY0);
        const b1=vert(c+PI/8,canopyRb,canopyY0);
        const t1=vert(c+PI/8,canopyRt,canopyY1);
        const t0=vert(c-PI/8,canopyRt,canopyY1);
        const pick=(u,v)=>lerp(lerp(b0,b1,u),lerp(t0,t1,u),v);
        framedPanel(pick(0.14,0.12),pick(0.86,0.12),pick(0.86,0.86),pick(0.14,0.86),V(Math.sin(c)*0.9,0.3,Math.cos(c)*0.9),M.armor,{size:0.04,glass:M.glassBlue,uprights:m>=3&&m<=5?[0.5]:[]});
    }

    rbox(0.48,0.07,0.40,M.plate,[0,2.87,tz],[0,0,0],0.015);

    const armBase=V(0.45,2.90,tz+0.12);
    const elbow=V(0.48,3.05,tz-0.18);
    const wrist=V(0.34,3.05,tz-0.62);

    rbox(0.22,0.10,0.24,M.armor,[armBase.x,armBase.y,armBase.z],[0,0,0],0.02);
    rod(armBase,elbow,0.035,M.darkSteel,10);
    rod(elbow,wrist,0.03,M.darkSteel,10);
    cyl(0.05,0.05,0.08,12,M.steel,[elbow.x,elbow.y,elbow.z],[0,0,PI/2]);

    for(const s of [-1,1]){
        rbox(0.30,0.48,0.06,tailLampMat,[s*0.62,1.12,4.325],[0,0,0],0.02);
        rbox(0.36,0.54,0.03,M.armor,[s*0.62,1.12,4.31],[0,0,0],0.02);
        rbox(0.12,0.12,0.05,M.white,[s*0.62,1.56,4.325],[0,0,0],0.02);
        bolt([s*0.80,1.68,4.31],V(0,0,1));
        bolt([s*0.80,0.84,4.31],V(0,0,1));
    }

    rbox(1.40,0.46,0.04,M.plate,[0,1.94,4.32],[0,0,0],0.015);
    box(0.02,1.50,0.02,M.mesh,[0,1.48,4.315]);
    rbox(1.90,0.20,0.14,M.armor,[0,0.68,4.37],[0,0,0],0.03);

    for(const s of [-1,1]){
        for(const y of [0.78,1.02])rbox(0.035,0.05,2.90,M.darkSteel,[s*1.515,y,1.90],[0,0,0],0.01);
        for(let i=0;i<5;i++)box(0.018,0.035,0.16,i%2?M.white:M.red,[s*1.535,1.42,0.90+i*0.20]);

        rbox(0.16,0.20,0.70,M.armor,[s*1.54,1.36,2.38],[0,0,0],0.02);
        rbox(0.08,0.12,0.42,M.red,[s*1.635,1.36,2.38],[0,0,0],0.015);
    }

    const mx=-0.62;
    const mz=2.72;
    const roof=2.27;

    rbox(0.72,0.05,0.72,M.plate,[mx,roof+0.02,mz],[0,0,0],0.015);
    cyl(0.13,0.15,0.06,16,M.darkSteel,[mx,roof+0.07,mz]);
    rod(V(mx,roof+0.10,mz),V(mx,3.85,mz),0.03,M.darkSteel,10);
    rbox(0.06,0.16,0.06,M.white,[mx+0.06,3.55,mz],[0,0,0],0.01);

    const beamY=3.68;
    rod(V(mx,4.02,mz),V(mx-0.32,beamY,mz),0.024,M.darkSteel);
    rod(V(mx,4.02,mz),V(mx+0.32,beamY,mz),0.024,M.darkSteel);
    box(1.45,0.045,0.045,M.darkSteel,[mx,beamY,mz]);

    rbox(0.30,0.05,0.95,M.armor,[mx,2.34,mz],[0,0,0],0.015);
    rbox(0.20,0.04,0.72,M.darkSteel,[mx,2.39,mz],[0,0,0],0.01);

    const addSymbol=(s,z,y=1.64)=>{
        box(0.018,0.12,0.035,M.red,[s*1.57,y,z],[0,0,0]);
        box(0.018,0.035,0.16,M.red,[s*1.57,y,z],[0,0,0.65*s]);
        box(0.018,0.035,0.16,M.white,[s*1.572,y,z],[0,0,-0.65*s]);
    };

    for(const s of [-1,1]){
        addSymbol(s,-0.42);
        addSymbol(s,0.05);
        addSymbol(s,0.52);
        addSymbol(s,2.72,1.55);
    }

    const addWheel=(target,x,y,z,r,width)=>{
        const wheelGroup=new THREE.Group();
        const tireMat=new THREE.MeshStandardMaterial({color:0x101214,metalness:0.75,roughness:0.55});
        const hubMat=new THREE.MeshStandardMaterial({color:0x777b7e,metalness:0.9,roughness:0.25});
        const tire=new THREE.Mesh(new THREE.CylinderGeometry(r,r,width,24),tireMat);
        tire.rotation.z=Math.PI/2;
        const hub=new THREE.Mesh(new THREE.CylinderGeometry(r*0.42,r*0.42,width+0.02,16),hubMat);
        hub.rotation.z=Math.PI/2;
        wheelGroup.add(tire,hub);
        wheelGroup.position.set(x,y,z);
        target.add(wheelGroup);
    };

    for(const x of [-1.1,1.1])addWheel(group,x,WHEEL_Y,-2.75,TIRE_R,0.38);
    for(const x of [-1.1,1.1]){
        addWheel(group,x,WHEEL_Y,1.80,TIRE_R,0.38);
        addWheel(group,x,WHEEL_Y,2.95,TIRE_R,0.38);
    }

    body.flush();
    return bodyGroup;
}