import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
const PI=Math.PI;
const _tivQ=new THREE.Quaternion();
const _tivE=new THREE.Euler();
const _tivP=new THREE.Vector3();
const _tivS=new THREE.Vector3(1,1,1);
let _tivGrain=null;
function V(x=0,y=0,z=0){return new THREE.Vector3(x,y,z)}
function lerp(a,b,t){return a.clone().lerp(b,t)}
function MIVMATRIX(x,y,z,r=null){const m=new THREE.Matrix4();m.compose(V(x,y,z),r?new THREE.Quaternion().setFromEuler(new THREE.Euler(r.x,r.y,r.z)):new THREE.Quaternion(),_tivS);return m}
function MIVROUNDEDBOX(w,h,d,r){return new RoundedBoxGeometry(w,h,d,3,r)}
function mivStrut(target,a,b,r,mat,seg=8){const mid=a.clone().add(b).multiplyScalar(0.5);const len=a.distanceTo(b);const q=new THREE.Quaternion().setFromUnitVectors(V(0,1,0),b.clone().sub(a).normalize());const mesh=new THREE.Mesh(new THREE.CylinderGeometry(r,r,len,seg),mat);mesh.position.copy(mid);mesh.quaternion.copy(q);target.add(mesh);return mesh}
function mivBar(target,a,b,size,mat){const mid=a.clone().add(b).multiplyScalar(0.5);const len=a.distanceTo(b);const q=new THREE.Quaternion().setFromUnitVectors(V(0,1,0),b.clone().sub(a).normalize());const mesh=new THREE.Mesh(new THREE.BoxGeometry(size,len,size),mat);mesh.position.copy(mid);mesh.quaternion.copy(q);target.add(mesh);return mesh}
function mivQuadGeometry(a,b,c,d){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z,a.x,a.y,a.z,c.x,c.y,c.z,d.x,d.y,d.z],3));g.computeVertexNormals();return g}
function mivSlabGeometry(a,b,c,d,thick,hint){const n=new THREE.Vector3().crossVectors(b.clone().sub(a),d.clone().sub(a)).normalize();if(n.dot(hint)<0)n.negate();const o=n.clone().multiplyScalar(thick/2);return mivBoxFromQuads([a.clone().add(o),b.clone().add(o),c.clone().add(o),d.clone().add(o)],[a.clone().sub(o),b.clone().sub(o),c.clone().sub(o),d.clone().sub(o)])}
function mivBoxFromQuads(f,b){const p=[...f,...b],idx=[[0,1,2,3],[7,6,5,4],[0,4,5,1],[1,5,6,2],[2,6,7,3],[3,7,4,0]],v=[];for(const q of idx){v.push(p[q[0]].x,p[q[0]].y,p[q[0]].z,p[q[1]].x,p[q[1]].y,p[q[1]].z,p[q[2]].x,p[q[2]].y,p[q[2]].z,p[q[0]].x,p[q[0]].y,p[q[0]].z,p[q[2]].x,p[q[2]].y,p[q[2]].z,p[q[3]].x,p[q[3]].y,p[q[3]].z)}const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));return toCreasedNormals(g,0.55)}
function mivProfile(shape,depth,bevel=0){return new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:bevel>0,bevelSize:bevel,bevelThickness:bevel,bevelSegments:1})}
let _mivGrain=null;
let _mivRustTex=null;
function mivGrain(){
  if(_mivGrain)return _mivGrain;
  const c=document.createElement('canvas');c.width=c.height=128;
  const g=c.getContext('2d');g.fillStyle='#808080';g.fillRect(0,0,128,128);
  let seed=4242;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
  for(let i=0;i<2600;i++){const v=92+Math.floor(rnd()*76);g.fillStyle=`rgb(${v},${v},${v})`;g.fillRect(rnd()*128,rnd()*128,1+rnd()*2,1)}
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=4;
  return _mivGrain=t;
}
function mivRustTexture(){
  if(_mivRustTex||typeof document==='undefined')return _mivRustTex;
  const c=document.createElement('canvas');c.width=c.height=256;
  const g=c.getContext('2d');
  g.fillStyle='#8b4513';g.fillRect(0,0,256,256);
  for(let i=0;i<2200;i++){g.fillStyle=`rgba(${Math.random()<0.5?'139,69,19':'60,30,10'},${Math.random()*0.12})`;g.fillRect(Math.random()*256,Math.random()*256,1+Math.random()*3,1+Math.random()*3);}
  for(let i=0;i<20;i++){g.fillStyle=`rgba(20,15,10,${0.04+Math.random()*0.1})`;g.fillRect(Math.random()*256,Math.random()*256*0.6,1+Math.random()*2,35+Math.random()*140);}
  for(let i=0;i<16;i++){g.fillStyle=`rgba(160,80,30,${0.05+Math.random()*0.1})`;g.beginPath();g.ellipse(Math.random()*256,Math.random()*256,4+Math.random()*16,3+Math.random()*10,0,0,Math.PI*2);g.fill();}
  for(let i=0;i<28;i++){g.fillStyle='rgba(220,160,100,0.25)';g.fillRect(Math.random()*256,Math.random()*256,7+Math.random()*28,1);}
  g.strokeStyle='rgba(0,0,0,0.3)';g.lineWidth=2;g.strokeRect(0,0,256,256);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;t.wrapS=t.wrapT=THREE.RepeatWrapping;
  return _mivRustTex=t;
}
function mivPlateMaterial(){
  const c=document.createElement('canvas');c.width=256;c.height=96;
  const g=c.getContext('2d');
  g.fillStyle='#ecebe4';g.fillRect(0,0,256,96);
  g.strokeStyle='#1d3f7a';g.lineWidth=6;g.strokeRect(4,4,248,88);
  g.fillStyle='#22242a';g.font='bold 58px Arial';g.textAlign='center';g.textBaseline='middle';g.fillText('MIV',128,52);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({map:t,roughness:0.55});
}
function mivProjectUV(g,scale){
  const p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv;
  for(let i=0;i<p.count;i++){
    const ax=Math.abs(n.getX(i)),ay=Math.abs(n.getY(i)),az=Math.abs(n.getZ(i));
    let u,v;
    if(ax>=ay&&ax>=az){u=p.getZ(i);v=p.getY(i)}else if(ay>=az){u=p.getX(i);v=p.getZ(i)}else{u=p.getX(i);v=p.getY(i)}
    uv.setXY(i,u*scale,v*scale);
  }
}
// merge every static mesh directly under `root` by material (hundreds of draw calls -> ~20)
function mivBake(root){
  const buckets=new Map();
  for(const child of [...root.children]){
    if(!child.isMesh||child.userData.keep||Array.isArray(child.material))continue;
    child.updateMatrix();
    const g=child.geometry.index?child.geometry.toNonIndexed():child.geometry.clone();
    for(const n of Object.keys(g.attributes))if(n!=='position'&&n!=='normal'&&n!=='uv')g.deleteAttribute(n);
    if(!g.attributes.normal)g.computeVertexNormals();
    if(!g.attributes.uv)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
    g.clearGroups();
    g.applyMatrix4(child.matrix);
    if(child.material.bumpMap)mivProjectUV(g,1.6);
    if(!buckets.has(child.material))buckets.set(child.material,[]);
    buckets.get(child.material).push(g);
    root.remove(child);
  }
  for(const [mat,list] of buckets){
    const merged=mergeGeometries(list,false);
    list.forEach(g=>g.dispose());
    if(!merged)continue;
    const mesh=new THREE.Mesh(merged,mat);
    mesh.castShadow=!mat.transparent;
    root.add(mesh);
  }
}
const _mivWheelGeo=new Map();
function mivWheelGeo(r,w){
  const key=r+'_'+w;
  if(_mivWheelGeo.has(key))return _mivWheelGeo.get(key);
  const tire=new THREE.CylinderGeometry(r,r,w,28);tire.rotateZ(PI/2);
  const tl=[];
  for(let i=0;i<24;i++){const g=new THREE.BoxGeometry(w*1.02,r*0.07,r*0.2);g.translate(0,r,0);g.rotateX(i/24*PI*2);tl.push(g)}
  const treads=mergeGeometries(tl);tl.forEach(g=>g.dispose());
  const rim=new THREE.CylinderGeometry(r*0.6,r*0.6,w+0.02,20);rim.rotateZ(PI/2);
  const ll=[];
  for(const sd of [-1,1])for(let i=0;i<8;i++){
    const a=i/8*PI*2,g=new THREE.CylinderGeometry(0.022,0.022,0.04,6);
    g.rotateZ(PI/2);g.translate(sd*(w/2+0.01),Math.cos(a)*r*0.34,Math.sin(a)*r*0.34);ll.push(g);
  }
  const lugs=mergeGeometries(ll);ll.forEach(g=>g.dispose());
  const out={tire,treads,rim,lugs};
  _mivWheelGeo.set(key,out);
  return out;
}
function buildMIV(group){
    const bodyGroup=new THREE.Group();
    group.add(bodyGroup);
    const body=new THREE.Group();
    bodyGroup.add(body);
    const coat=(color,metalness=0.3,roughness=0.4,clearcoat=0,clearcoatRoughness=0.5)=>new THREE.MeshPhysicalMaterial({color,metalness,roughness,clearcoat,clearcoatRoughness});
    const std=(color,metalness=0.5,roughness=0.4,clearcoat=0)=>new THREE.MeshStandardMaterial({color,metalness,roughness});
    const lightMat=new THREE.MeshStandardMaterial({color:0xfff2d0,emissive:0xffe0a0,emissiveIntensity:0.9,roughness:0.3});
    const redLightMat=new THREE.MeshStandardMaterial({color:0xff2a2a,emissive:0xff1010,emissiveIntensity:0.9,roughness:0.3});
    const amberLightMat=new THREE.MeshStandardMaterial({color:0xff9a1f,emissive:0xff6a00,emissiveIntensity:0.8,roughness:0.35});
    amberLightMat.userData.emergencyBeacon=true;
    amberLightMat.userData.beaconBaseIntensity=amberLightMat.emissiveIntensity;
    amberLightMat.userData.beaconColor='amber';
    const M={
        paint:coat(0xf2f2f2,0.25,0.42,0.3,1.6),
        plate:coat(0xffffff,0.35,0.35,0.4,1.6),
        armor:std(0xdfe3e6,0.5,0.42,1.6),
        steel:std(0x7a8085,0.85,0.32),
        darkSteel:std(0x3d4247,0.8,0.4,1.6),
        ring:std(0x9a9fa5,0.85,0.3),
        mesh:std(0x08090a,0.7,0.6),
        amber:std(0x080808,0.7,0.4),
        red:coat(0xcf1d25,0.3,0.4,0.5),
        white:std(0xf2f2ee,0.2,0.5),
        tan:std(0xb08b58,0.4,0.55),
        interior:new THREE.MeshStandardMaterial({color:0x06080a,metalness:0.2,roughness:0.8,side:THREE.DoubleSide}),
        glass:new THREE.MeshPhysicalMaterial({color:0x2b4553,metalness:0.3,roughness:0.05,clearcoat:1,clearcoatRoughness:0.03,transparent:true,opacity:0.7,side:THREE.DoubleSide}),
        glassBlue:new THREE.MeshPhysicalMaterial({color:0x1f3d63,metalness:0.3,roughness:0.05,clearcoat:1,clearcoatRoughness:0.03,transparent:true,opacity:0.72,side:THREE.DoubleSide}),
        hydBarrel:std(0xa8141c,0.45,0.35),
        hydRod:std(0xc4cacf,0.95,0.12),
    };
    M.skirt=std(0x2a2e32,0.6,0.5);
    M.yellow=std(0xd9b21f,0.3,0.5);
    M.plateTag=mivPlateMaterial();
    const grain=mivGrain();
    for(const k of ['paint','plate','armor','darkSteel','skirt']){M[k].bumpMap=grain;M[k].bumpScale=0.45}
    const put=(geo,mat,p=[0,0,0],r=null)=>{const mesh=new THREE.Mesh(geo,mat);mesh.position.set(p[0],p[1],p[2]);if(r)mesh.rotation.set(r[0],r[1],r[2]);body.add(mesh);return mesh};
    const box=(w,h,d,mat,p,r)=>put(new THREE.BoxGeometry(w,h,d),mat,p,r);
    const rbox=(w,h,d,mat,p,r,radius=0.02)=>put(MIVROUNDEDBOX(w,h,d,radius),mat,p,r);
    const cyl=(rt,rb,h,seg,mat,p,r)=>put(new THREE.CylinderGeometry(rt,rb,h,seg),mat,p,r);
    const rod=(a,b,radius,mat,seg=8)=>mivStrut(body,a,b,radius,mat,seg);
    const bar=(a,b,size,mat)=>mivBar(body,a,b,size,mat);
    const boltGeo=new THREE.CylinderGeometry(0.02,0.02,0.02,6);
    const bolt=(p,dir)=>{const q=new THREE.Quaternion().setFromUnitVectors(V(0,1,0),dir.clone().normalize());const mesh=new THREE.Mesh(boltGeo,M.steel);mesh.position.set(p[0],p[1],p[2]);mesh.quaternion.copy(q);body.add(mesh);return mesh};
    const slab=(a,b,c,d,thick,mat,hint)=>{const mesh=new THREE.Mesh(mivSlabGeometry(a,b,c,d,thick,hint),mat);body.add(mesh);return mesh};
    const framedPanel=(a,b,c,d,hint,frameMat,options={})=>{
        const n=new THREE.Vector3().crossVectors(b.clone().sub(a),d.clone().sub(a)).normalize();
        if(n.dot(hint)<0)n.negate();
        const lift=(p,k)=>p.clone().addScaledVector(n,k);
        const size=options.size||0.06;
        const glass=options.glass||M.glass;
        const interiorMesh=new THREE.Mesh(mivQuadGeometry(lift(a,0.006),lift(b,0.006),lift(c,0.006),lift(d,0.006)),M.interior);
        body.add(interiorMesh);
        const glassMesh=new THREE.Mesh(mivQuadGeometry(lift(a,0.016),lift(b,0.016),lift(c,0.016),lift(d,0.016)),glass);
        body.add(glassMesh);
        const ring=[a,b,c,d];
        for(let i=0;i<4;i++)bar(lift(ring[i],0.022),lift(ring[(i+1)%4],0.022),size,frameMat);
        for(const t of options.uprights||[])bar(lift(lerp(a,b,t),0.022),lift(lerp(d,c,t),0.022),size*0.8,frameMat);
        for(const t of options.rails||[])bar(lift(lerp(a,d,t),0.022),lift(lerp(b,c,t),0.022),size*0.8,frameMat);
        if(options.cage){bar(lift(a,-0.07),lift(c,-0.07),0.035,M.amber);if(options.cage>1)bar(lift(b,-0.07),lift(d,-0.07),0.035,M.amber)}
    };
    const WHEEL_Y=0.58;
    const TIRE_R=0.58;
    const table=[
        [-4.30,0.50,0.98,1.15,0.72,1.08,1.05,0.96,1.20],
        [-3.90,0.44,1.22,1.40,0.98,1.30,1.30,1.12,1.42],
        [-3.50,0.42,1.32,1.50,1.15,1.40,1.50,1.25,1.68],
        [-2.70,0.42,1.32,1.50,1.20,1.40,1.55,1.27,1.70],
        [-2.15,0.42,1.32,1.50,1.20,1.40,1.48,1.27,1.63],
        [-0.95,0.42,1.32,1.50,1.20,1.40,1.48,1.10,2.20],
        [0.55,0.42,1.32,1.50,1.20,1.40,1.48,1.10,2.20],
        [0.552,0.42,1.32,1.50,1.20,1.40,2.08,1.18,2.20],
        [2.30,0.42,1.32,1.50,1.20,1.40,2.08,1.18,2.20],
        [3.45,0.42,1.32,1.48,1.18,1.38,2.02,1.18,2.15],
        [3.85,0.44,1.22,1.40,1.15,1.30,1.98,1.06,2.10],
        [4.30,0.50,0.92,1.02,1.00,0.92,1.90,0.80,2.02]
    ].map(([z,yb,wb,wl,yl,wu,ys,wt,yt])=>({z,yb,wb,wl,yl,wu,ys,wt,yt}));
    const KEYS=['yb','wb','wl','yl','wu','ys','wt','yt'];
    const at=(z,key)=>{for(let i=0;i<table.length-1;i++){const a=table[i],b=table[i+1];if(z>=a.z&&z<=b.z){const t=(z-a.z)/(b.z-a.z);return a[key]+(b[key]-a[key])*t}}return table[table.length-1][key]};
    const stationAt=z=>{const s={z};for(const k of KEYS)s[k]=at(z,k);return s};
    const ringOf=s=>{const right=[[s.wb,s.yb],[s.wl,s.yb+0.20],[s.wl,s.yl],[s.wu,s.yl+0.03],[s.wu,s.ys],[s.wt,s.yt]];const left=right.map(([x,y])=>[-x,y]).reverse();return [...right,...left].map(([x,y])=>V(x,y,s.z))};
    const R=(edge,z,u,scale=1)=>{const ring=ringOf(stationAt(z));const p=lerp(ring[edge],ring[edge+1],u);p.x*=scale;return p};
    const loft=(edgeList,caps)=>{const rings=table.map(ringOf);const n=rings[0].length;const verts=[];const tri=(a,b,c)=>verts.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);for(let i=0;i<rings.length-1;i++){const a=rings[i],b=rings[i+1];for(const j of edgeList){const k=(j+1)%n;tri(a[j],a[k],b[k]);tri(a[j],b[k],b[j])}}if(caps)for(const [ring,front] of [[rings[0],true],[rings[rings.length-1],false]]){const c=ring.reduce((acc,p)=>acc.add(p),V(0,0,0)).multiplyScalar(1/ring.length);for(let k=0;k<n;k++){const p=ring[k],q=ring[(k+1)%n];if(front)tri(c,q,p);else tri(c,p,q)}}const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));return toCreasedNormals(g,0.55)};
    put(loft([3,4,5,6,7],false),M.paint);
    put(loft([0,1,2,8,9,10,11],false),M.armor);
    put(loft([],true),M.armor);
    const patch=(edge,z0,z1,u0,u1,thick,mat,hint,s=1)=>slab(R(edge,z0,u0,s),R(edge,z1,u0,s),R(edge,z1,u1,s),R(edge,z0,u1,s),thick,mat,hint);
    const onRake=(t,x,offset)=>V(x,0.95+offset,-4.30+0.80*t).toArray();
    box(1.62,0.03,0.6,M.mesh,onRake(0.45,0,0.02));
    for(let i=0;i<19;i++)box(0.03,0.035,0.56,M.darkSteel,onRake(0.45,-0.774+i*0.086,0.042));
    box(1.72,0.045,0.055,M.steel,onRake(0.78,0,0.032));
    box(1.72,0.045,0.055,M.steel,onRake(0.12,0,0.032));
    box(1.3,0.03,0.07,M.mesh,onRake(0.05,0,0.024));
    for(const s of [-1,1]){
        box(0.055,0.045,0.7,M.steel,onRake(0.45,s*0.86,0.032));
        box(0.44,0.04,0.27,M.armor,onRake(0.88,s*0.98,0.026));
        box(0.32,0.03,0.17,lightMat,onRake(0.88,s*0.98,0.046));
        for(let i=0;i<4;i++)box(0.012,0.014,0.19,M.steel,onRake(0.88,s*(0.98-0.13+i*0.087),0.07));
        for(let i=0;i<3;i++)box(0.34,0.014,0.012,M.steel,onRake(0.83+i*0.05,s*0.98,0.07),[0,0,0]);
        patch(1,-4.22,-3.92,0.06,0.94,0.03,M.plate,V(s,0,-0.4),s);
        patch(1,-3.9,-3.52,0.06,0.94,0.03,M.plate,V(s,0,-0.2),s);
        cyl(0.05,0.05,0.05,12,amberLightMat,[s*1.04,0.86,-4.16],[PI/2,0,0.3*s]);
    }
    rbox(2.16,0.22,0.14,M.armor,[0,0.64,-4.37],[0,0,0],0.03);
    rbox(1.5,0.07,0.1,M.steel,[0,0.56,-4.42],[0,0,0],0.02);
    box(0.9,0.09,0.04,M.mesh,[0,0.72,-4.45]);
    for(const s of [-1,1]){
        cyl(0.075,0.075,0.03,14,M.steel,[s*0.86,0.66,-4.45],[PI/2,0,0]);
        cyl(0.055,0.055,0.05,14,lightMat,[s*0.86,0.66,-4.46],[PI/2,0,0]);
        cyl(0.04,0.04,0.04,10,lightMat,[s*0.5,0.66,-4.45],[PI/2,0,0]);
        rbox(0.1,0.14,0.14,M.red,[s*0.32,0.55,-4.46],[0,0,0],0.02);
        bolt([s*1.02,0.64,-4.445],V(0,0,-1));
    }
    for(let i=0;i<15;i++){const z=-3.35+i*0.07;const slope=Math.atan2(at(z+0.05,'yt')-at(z-0.05,'yt'),0.1);box(2.34,0.02,0.04,M.armor,[0,at(z,'yt')+0.004,z],[-slope,0,0])}
    
    const wsPoint=(t,side)=>{const z=-2.22+1.22*t;return V(side*(at(z,'wt')-0.04),1.62+0.62*t,z)};
    framedPanel(wsPoint(0.1,-1),wsPoint(0.1,1),wsPoint(0.95,1),wsPoint(0.95,-1),V(0,0.81,-0.587),M.amber,{size:0.065,uprights:[0.5]});
    for(const s of [-1,1])rod(V(s*0.1,1.79,-2.02),V(s*0.85,1.98,-1.74),0.012,M.armor,5);

    const railBase=[[-0.16,0],[0.16,0],[0.16,0.04],[0.05,0.07],[0.03,0.18],[0.11,0.2],[0.11,0.27],[-0.11,0.27],[-0.11,0.2],[-0.03,0.18],[-0.05,0.07],[-0.16,0.04]];
    const railGeoAt=k=>{const shape=new THREE.Shape();railBase.forEach(([x,y],i)=>i===0?shape.moveTo(x*k,y*k):shape.lineTo(x*k,y*k));shape.closePath();return new THREE.ExtrudeGeometry(shape,{depth:0.02,bevelEnabled:false})};
    const railBig=railGeoAt(0.85);
    const railSmall=railGeoAt(0.5);
    const sidePane=(z0,z1,u0,u1,s,opts)=>framedPanel(R(4,z0,u0,s),R(4,z1,u0,s),R(4,z1,u1,s),R(4,z0,u1,s),V(s*0.94,0.34,0),M.amber,opts);
    for(const s of [-1,1]){
        const out=V(s,0,0);
        sidePane(-1.78,-1.12,0.16,0.82,s,{size:0.055});
        sidePane(-1.04,-0.36,0.1,0.9,s,{uprights:[0.5],cage:2});
        sidePane(-0.28,0.46,0.1,0.9,s,{uprights:[0.5],cage:1});
        sidePane(0.9,1.72,0.14,0.86,s,{uprights:[0.5]});
        sidePane(1.82,2.64,0.14,0.86,s,{uprights:[0.5]});
        sidePane(2.74,3.3,0.14,0.86,s,{});
        for(const z of [-1.9,-0.16]){box(0.014,0.58,0.02,M.mesh,[s*1.506,0.93,z]);box(0.014,0.32,0.02,M.mesh,[s*1.446,1.4,z])}
        box(0.014,0.02,1.74,M.mesh,[s*1.446,1.26,-1.03]);
        box(0.06,0.05,1.9,M.darkSteel,[s*1.53,0.68,-1.03]);
        rbox(0.05,0.04,0.22,M.steel,[s*1.465,1.42,-0.4],[0,0,0],0.01);
        rbox(0.05,0.04,0.22,M.steel,[s*1.465,1.42,-1.5],[0,0,0],0.01);
        // I-beam plate grid (photo: 6 black / 3 black / 4 red / 3 mixed)
        const grid=[[1.05,[0,1,2,3,4,5],()=>M.darkSteel],[0.91,[0,1,2],()=>M.darkSteel],
                    [0.77,[0,1,2,3],()=>M.red],[0.63,[0,1,2],c=>c===0?M.red:M.darkSteel]];
        for(const [y0,cols,matOf] of grid)for(const c of cols)put(railSmall,matOf(c),[s*1.502,y0,-3.28+c*0.19],[0,s*PI/2,0]);

        // dark sill band between the wheel arches
        patch(1,-2.0,3.5,0,0.4,0.05,M.skirt,V(s,0,0),s);

        // red/white hazard dashes under the cab windows
        for(let i=0;i<10;i++){const z0=-1.0+i*0.14;patch(4,z0,z0+0.14,0.0,0.07,0.03,i%2?M.white:M.red,V(s,0.5,0),s)}

        // door handles, rear-door lower seams, louvre vent
        for(const z of [-0.3,3.1])rbox(0.03,0.18,0.05,M.darkSteel,[s*1.514,1.0,z],[0,0,0],0.01);
        for(const z of [2.78,3.4])box(0.014,0.58,0.02,M.mesh,[s*1.506,0.91,z]);
        box(0.02,0.14,0.34,M.mesh,[s*1.51,0.72,3.09]);
        for(let i=0;i<4;i++)box(0.03,0.012,0.32,M.darkSteel,[s*1.512,0.67+i*0.035,3.09]);
        box(0.03,0.55,0.1,M.plate,[s*1.512,0.92,-3.05]);
        rod(V(s*1.44,1.62,-1.75),V(s*1.8,1.72,-1.75),0.018,M.steel);
        rbox(0.07,0.26,0.17,M.armor,[s*1.82,1.72,-1.75],[0,0,0],0.02);
        box(0.02,0.2,0.13,M.steel,[s*1.785,1.72,-1.75]);
        rod(V(s*1.44,1.32,-3.4),V(s*1.54,1.42,-3.55),0.02,M.steel);
        cyl(0.05,0.05,0.02,12,M.steel,[s*1.56,1.44,-3.56],[0,0,PI/2]);
        box(0.014,0.9,0.02,M.mesh,[s*1.446,1.68,0.58]);
        box(0.02,0.1,2.5,M.mesh,[s*1.446,2.14,2.05]);
        for(let i=0;i<13;i++)box(0.02,0.07,0.19,i%2?M.white:M.red,[s*1.452,2,0.85+i*0.19+0.095]);
        rbox(0.05,0.62,1.9,M.plate,[s*1.465,1.6,1.8],[0,0,0],0.015);
        for(let i=0;i<7;i++){bolt([s*1.49,1.32,0.92+i*0.3],out);bolt([s*1.49,1.88,0.92+i*0.3],out)}
        box(0.014,0.9,0.02,M.mesh,[s*1.446,1.65,2.78]);
        box(0.014,0.9,0.02,M.mesh,[s*1.446,1.65,3.4]);
        box(0.014,0.02,0.62,M.mesh,[s*1.446,1.22,3.09]);
        rbox(0.05,0.04,0.16,M.steel,[s*1.465,1.6,3.28],[0,0,0],0.01);
        box(0.03,0.85,0.09,M.plate,[s*1.462,1.64,3.5]);
        for(const y of [0.78,1.02])rbox(0.035,0.05,3.1,M.darkSteel,[s*1.515,y,1.9],[0,0,0],0.01);
    }
    
        const deploymentArms=[];
    const part=(parent,geo,mat,px,py,pz,rot=null)=>{const m=new THREE.Mesh(geo,mat);m.position.set(px,py,pz);if(rot)m.rotation.set(rot[0],rot[1],rot[2]);parent.add(m);return m};
    const makeHyd=()=>{
        const cg=new THREE.CylinderGeometry(1,1,1,12),sg=new THREE.SphereGeometry(1,10,8);
        const barrel=new THREE.Mesh(cg,M.hydBarrel),rodM=new THREE.Mesh(cg,M.hydRod);
        const eyeA=new THREE.Mesh(sg,M.darkSteel),eyeB=new THREE.Mesh(sg,M.darkSteel);
        eyeA.scale.setScalar(0.05);eyeB.scale.setScalar(0.05);
        for(const m of [barrel,rodM,eyeA,eyeB])m.userData.keep=true;
        body.add(barrel,rodM,eyeA,eyeB);
        const d=new THREE.Vector3(),q=new THREE.Quaternion(),up=new THREE.Vector3(0,1,0);
        return{update(a,b){
            d.subVectors(b,a);const len=d.length();if(len<1e-4)return;d.multiplyScalar(1/len);
            q.setFromUnitVectors(up,d);
            const bl=Math.min(0.34,len*0.7);
            barrel.position.copy(a).addScaledVector(d,bl/2);barrel.quaternion.copy(q);barrel.scale.set(0.045,bl,0.045);
            const rl=Math.max(0.02,len-bl+0.08);
            rodM.position.copy(b).addScaledVector(d,-rl/2);rodM.quaternion.copy(q);rodM.scale.set(0.028,rl,0.028);
            eyeA.position.copy(a);eyeB.position.copy(b);
        }};
    };
    const MAX_SWING=0.34,MAX_LEAN=0.2,FOOT_H=0.24;
    const cornerPole=(x,z,top,legIndex)=>{
        const s=Math.sign(x),front=z<0;
        const pivotY=top+0.14;
        const wu=at(z,'wu'),wl=at(z,'wl'),ys=at(z,'ys');
        // ---- static part: head, pivot ball, wall struts ----
        rbox(0.14,0.28,0.46,M.red,[x,top+0.14,z],[0,0,0],0.02);
        for(const dz of [-0.16,0,0.16])box(0.14,0.1,0.09,M.red,[x,top+0.33,z+dz]);
        put(new THREE.SphereGeometry(0.12,14,10),M.darkSteel,[x,pivotY,z]);
        rbox(0.12,0.3,0.5,M.armor,[s*(wu+0.03),ys-0.1,z],[0,0,0],0.02);
        for(const dz of [-0.15,0.15])rod(V(s*wu,ys-0.1,z+dz),V(x-s*0.05,top+0.08,z+dz*0.5),0.03,M.steel,8);
        // ---- swinging arm ----
        const arm=new THREE.Group();
        arm.position.set(x,pivotY,z);
        body.add(arm);
        const Ls=pivotY-0.7;
        let yy=0,i=0;
        while(yy<Ls-0.001){const h=Math.min(0.2,Ls-yy);part(arm,new THREE.BoxGeometry(0.1,h,0.1),i%2===0?M.red:M.white,0,-(yy+h/2),0);yy+=h;i++}
        part(arm,new THREE.BoxGeometry(0.15,0.1,0.15),M.steel,0,-0.08,0);
        part(arm,new THREE.BoxGeometry(0.16,0.12,0.16),M.darkSteel,0,-Ls+0.06,0);
        // hydraulic attach lug (offset toward vehicle centre so it doesn't sit inside the sleeve)
        const dz=front?0.1:-0.1,a=Ls*0.55;
        part(arm,MIVROUNDEDBOX(0.12,0.1,0.2,0.02),M.steel,0,-a,dz);
        // geometry of the planted pose: solve how far the ram must extend so the foot touches the road
        const rotFull=new THREE.Euler(front?MAX_LEAN:-MAX_LEAN,0,s*MAX_SWING);
        const vertical=-new THREE.Vector3(0,-1,0).applyEuler(rotFull).y;
        const Lb=(pivotY-FOOT_H)/vertical;
        const e=Math.max(0.15,Lb-Ls-0.1);
        // ---- telescoping ram + ground foot ----
        const ram=new THREE.Group();
        ram.position.y=-Ls;
        arm.add(ram);
        part(ram,new THREE.CylinderGeometry(0.045,0.045,e+0.4,12),M.hydRod,0,(e+0.2)/2,0);
        const foot=new THREE.Group();
        foot.position.y=-0.1;
        ram.add(foot);
        part(foot,new THREE.SphereGeometry(0.085,12,10),M.steel,0,0,0);
        part(foot,new THREE.CylinderGeometry(0.05,0.07,0.07,10),M.darkSteel,0,-0.06,0);
        part(foot,new THREE.CylinderGeometry(0.24,0.26,0.05,20),M.darkSteel,0,-0.17,0);
        part(foot,new THREE.ConeGeometry(0.07,0.12,10),M.steel,0,-0.245,0,[PI,0,0]);
        for(let k=0;k<4;k++){const ang=k*PI/2+PI/4;part(foot,new THREE.ConeGeometry(0.035,0.1,8),M.steel,Math.cos(ang)*0.16,-0.245,Math.sin(ang)*0.16,[PI,0,0])}
        // ---- hydraulic from hull to arm ----
        const anchor=V(s*(wl+0.04),0.8,z+dz);
        rbox(0.1,0.14,0.14,M.darkSteel,[anchor.x,anchor.y,anchor.z],[0,0,0],0.02);
        const hyd=makeHyd(),tmp=new THREE.Vector3();
        const start=legIndex*0.04;
        arm.userData.apply=p=>{
            const t=THREE.MathUtils.clamp((p-start)/0.84,0,1);
            const swing=THREE.MathUtils.smoothstep(THREE.MathUtils.clamp(t/0.5,0,1),0,1);
            const ext=THREE.MathUtils.smoothstep(THREE.MathUtils.clamp((t-0.42)/0.58,0,1),0,1);
            arm.rotation.set(rotFull.x*swing,0,rotFull.z*swing);
            ram.position.y=-Ls-e*ext;
            foot.quaternion.copy(arm.quaternion).invert();   // pad stays level on the ground
            tmp.set(0,-a,dz).applyEuler(arm.rotation).add(arm.position);
            hyd.update(anchor,tmp);
        };
        arm.userData.apply(0);
        deploymentArms.push(arm);
    };
    let legIndex=0;
    for(const s of [-1,1]){cornerPole(s*1.62,-3.72,1.65,legIndex++);cornerPole(s*1.62,3.45,2.2,legIndex++)}

    for(const s of [-1,1]){
        rbox(0.3,0.5,0.06,redLightMat,[s*0.62,1.15,4.325],[0,0,0],0.02);
        rbox(0.36,0.56,0.03,M.armor,[s*0.62,1.15,4.31],[0,0,0],0.02);
        rbox(0.12,0.12,0.05,M.white,[s*0.62,1.6,4.325],[0,0,0],0.02);
        bolt([s*0.8,1.72,4.31],V(0,0,1));
        bolt([s*0.8,0.85,4.31],V(0,0,1));
        patch(1,3.87,4.28,0.1,0.9,0.03,M.plate,V(s,0,0.8),s);
    }
    rbox(1.4,0.5,0.04,M.plate,[0,2,4.32],[0,0,0],0.015);
    box(0.02,1.6,0.02,M.mesh,[0,1.5,4.315]);
    rbox(1.9,0.2,0.14,M.armor,[0,0.68,4.37],[0,0,0],0.03);
    // yellow marker plates + licence plate (front), hazard stripes (rear bumper)
    for(const s of [-1,1])rbox(0.12,0.12,0.05,M.yellow,[s*1.02,0.64,-4.455],[0,0,0],0.015);
    {const plate=new THREE.Mesh(new THREE.PlaneGeometry(0.3,0.11),M.plateTag);plate.position.set(0,0.62,-4.476);plate.rotation.y=PI;body.add(plate)}
    for(let i=0,x=-0.9;x<=0.91;x+=0.12,i++)box(0.12,0.08,0.03,i%2?M.white:M.red,[x,0.68,4.445]);
    // flat skylight on the rear roof
    box(0.8,0.02,0.5,M.glass,[-0.2,2.205,1.4]);
    box(0.14,0.14,0.3,M.steel,[0,0.6,4.5]);
    cyl(0.04,0.04,0.06,10,M.steel,[0,0.7,4.5]);
    const tz=0.3;
    cyl(0.94,1.06,0.77,48,M.ring,[0,1.7,tz]);
    cyl(1.08,1.08,0.05,48,M.darkSteel,[0,1.7,tz]);
    cyl(0.98,0.94,0.05,48,M.steel,[0,1.7,tz]);
    for(let i=0;i<28;i++){const a=i/28*PI*2;bolt([Math.sin(a)*1.005,2.07,tz+Math.cos(a)*1.005],V(Math.sin(a),0,Math.cos(a)))}
    const canopyY0=2.18;
    const canopyY1=2.8;
    const canopyRb=0.86;
    const canopyRt=0.64;
    cyl(0.94,0.94,0.06,8,M.steel,[0,2.18,tz],[0,PI/8,0]);
    cyl(canopyRt,canopyRb,canopyY1-canopyY0,8,M.darkSteel,[0,(canopyY0+canopyY1)/2,tz],[0,PI/8,0]);
    cyl(0.42,0.66,0.18,8,M.plate,[0,2.83,tz],[0,PI/8,0]);
    cyl(0.16,0.16,0.05,16,M.steel,[0.06,2.93,tz+0.1]);
    const browShape=new THREE.Shape();
    browShape.moveTo(-0.5,0);
    browShape.lineTo(-0.98,-0.02);
    browShape.lineTo(-0.98,0.05);
    browShape.lineTo(-0.5,0.17);
    browShape.lineTo(-0.2,0.17);
    browShape.lineTo(-0.2,0);
    browShape.closePath();
    put(mivProfile(browShape,1.1,0.02),M.plate,[0.6,2.88,tz],[0,-Math.PI/2,0]);
    const vert=(ang,r,y)=>V(Math.sin(ang)*r,y,tz+Math.cos(ang)*r);
    for(let m=1;m<8;m++){const c=m*PI/4,b0=vert(c-PI/8,canopyRb,canopyY0),b1=vert(c+PI/8,canopyRb,canopyY0),t1=vert(c+PI/8,canopyRt,canopyY1),t0=vert(c-PI/8,canopyRt,canopyY1);const pick=(u,v)=>lerp(lerp(b0,b1,u),lerp(t0,t1,u),v);framedPanel(pick(0.14,0.14),pick(0.86,0.14),pick(0.86,0.88),pick(0.14,0.88),V(Math.sin(c)*0.93,0.36,Math.cos(c)*0.93),M.armor,{size:0.045,glass:M.glassBlue,uprights:m>=3&&m<=5?[0.5]:[]})}
    const armBase=V(0.5,2.93,tz+0.15);
    const elbow=V(0.52,3.08,tz-0.25);
    const wrist=V(0.35,3.08,tz-0.85);
    rbox(0.24,0.12,0.26,M.armor,[armBase.x,armBase.y,armBase.z],[0,0,0],0.02);
    rod(armBase,elbow,0.04,M.darkSteel,10);
    rod(elbow,wrist,0.035,M.darkSteel,10);
    cyl(0.06,0.06,0.1,12,M.steel,[elbow.x,elbow.y,elbow.z],[0,0,PI/2]);
    rod(V(0.62,3.28,tz+0.05),V(0.55,3.58,tz-0.2),0.026,M.steel,8);
    rod(V(0.62,3.28,tz+0.05),V(0.58,3.58,tz-0.1),0.04,M.armor,8);
    rbox(0.2,0.16,0.34,M.armor,[wrist.x,wrist.y-0.05,wrist.z-0.12],[0,0,0],0.03);
    cyl(0.06,0.06,0.1,14,M.steel,[wrist.x,wrist.y-0.05,wrist.z-0.34],[PI/2,0,0]);
    cyl(0.04,0.04,0.11,14,M.mesh,[wrist.x,wrist.y-0.05,wrist.z-0.34],[PI/2,0,0]);
    rbox(0.55,0.1,0.4,M.darkSteel,[0.7,2.2,1.75],[0,0,0],0.02);
    for(let i=0;i<5;i++)box(0.5,0.02,0.02,M.armor,[0.7,2.25,1.6+i*0.075]);
    rbox(0.7,0.05,0.7,M.armor,[0.6,2.2,2.75],[0,0,0],0.02);
    for(const dx of [-0.28,0.28])for(const dz of [-0.28,0.28])bolt([0.6+dx,2.23,2.75+dz],V(0,1,0));
    cyl(0.05,0.06,0.1,10,M.armor,[0.85,2.25,3.2]);
    rod(V(0.85,2.2,3.2),V(0.82,3,3.12),0.008,M.armor,5);
    const mx=-0.62;
    const mz=2.85;
    const roof=2.1;
    rbox(0.8,0.05,0.8,M.plate,[mx,roof+0.02,mz],[0,0,0],0.015);
    cyl(0.14,0.16,0.06,16,M.darkSteel,[mx,roof+0.07,mz]);
    rod(V(mx,roof+0.1,mz),V(mx,3.48,mz),0.034,M.darkSteel,10);
    rod(V(mx,roof+0.1,mz),V(mx,roof+0.65,mz),0.055,M.armor,10);
    rbox(0.06,0.16,0.06,M.white,[mx+0.06,3.8,mz],[0,0,0],0.01);
    const beamY=3.3;
    rod(V(mx,3.7,mz),V(mx-0.36,beamY,mz),0.026,M.darkSteel);
    rod(V(mx,3.7,mz),V(mx+0.36,beamY,mz),0.026,M.darkSteel);
    box(1.6,0.045,0.045,M.darkSteel,[mx,beamY,mz]);
    for(const dx of [-0.32,0.32])box(0.035,0.13,0.035,M.darkSteel,[mx+dx,beamY+0.09,mz]);
    const wx=mx-0.78;
    const wy=beamY+0.36;
    rod(V(wx,beamY,mz),V(wx,wy-0.02,mz),0.03,M.darkSteel);
    rod(V(wx,wy,mz+0.26),V(wx,wy,mz-0.1),0.022,M.white,10);
    put(new THREE.ConeGeometry(0.03,0.08,10),M.armor,[wx,wy,mz-0.14],[-PI/2,0,0]);
    box(0.34,0.022,0.04,M.armor,[wx,wy,mz-0.19],[0,0,PI/5]);
    box(0.34,0.022,0.04,M.armor,[wx,wy,mz-0.19],[0,0,PI/5+PI/2]);
    box(0.012,0.15,0.18,M.white,[wx,wy+0.06,mz+0.3]);
    const sx=mx+0.78;
    rod(V(sx,beamY,mz),V(sx,beamY+0.16,mz),0.03,M.darkSteel);
    cyl(0.075,0.075,0.17,16,M.white,[sx,beamY+0.26,mz]);
    cyl(0.08,0.08,0.035,16,M.armor,[sx,beamY+0.24,mz]);
    cyl(0.05,0.075,0.03,16,M.white,[sx,beamY+0.365,mz]);
    const wMat={
      tire:new THREE.MeshStandardMaterial({color:0x0c0d0e,metalness:0.1,roughness:0.95}),
      tread:new THREE.MeshStandardMaterial({color:0x1a1c1e,metalness:0.1,roughness:1}),
      rim:new THREE.MeshStandardMaterial({color:0x6d7276,metalness:0.9,roughness:0.3}),
      lug:new THREE.MeshStandardMaterial({color:0xb5babe,metalness:0.95,roughness:0.2})
    };
    const addWheel=(target,x,y,z,r,width)=>{
      const geo=mivWheelGeo(r,width);
      const wheelGroup=new THREE.Group(),spinGroup=new THREE.Group();
      for(const [g,m] of [[geo.tire,wMat.tire],[geo.treads,wMat.tread],[geo.rim,wMat.rim],[geo.lugs,wMat.lug]]){
        const mesh=new THREE.Mesh(g,m);mesh.castShadow=true;spinGroup.add(mesh);
      }
      wheelGroup.add(spinGroup);
      wheelGroup.position.set(x,y,z);
      wheelGroup.userData.spin=spinGroup;
      wheelGroup.userData.isFront=z<0;
      wheelGroup.userData.spinRadius=r;
      wheelGroup.userData.isVehicleWheel=true;
      target.add(wheelGroup);
    };
    for(const x of [-1.1,1.1])addWheel(group,x,WHEEL_Y,-2.75,TIRE_R,0.38);
    for(const x of [-1.1,1.1]){addWheel(group,x,WHEEL_Y,1.8,TIRE_R,0.38);addWheel(group,x,WHEEL_Y,2.95,TIRE_R,0.38)}
    mivBake(body);
    bodyGroup.userData.aivDeploymentArms=deploymentArms;
    return bodyGroup;
}
function deployAIVArms(arms,progress){
    const p=THREE.MathUtils.clamp(progress,0,1);
    for(const arm of arms)arm.userData.apply(p);
}
export {buildMIV,deployAIVArms};
