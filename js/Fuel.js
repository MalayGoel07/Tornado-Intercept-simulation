import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const FUEL_WARNING_FRACTION=0.25;
const FUEL_CRITICAL_FRACTION=0.10;
const INTERACTION_RADIUS=16;
const REFUEL_RATE_UNITS_PER_SEC=40;
const DEFAULT_FUEL_STATS_BY_TIER_NAME={
  Sedan:{fuelCapacity:100,fuelConsumption:1.0,fuelPricePerUnit:1.5,refuelSpeedMultiplier:1.0},
  'Dow-6':{fuelCapacity:140,fuelConsumption:1.3,fuelPricePerUnit:1.8,refuelSpeedMultiplier:0.9},
  AIV:{fuelCapacity:180,fuelConsumption:1.6,fuelPricePerUnit:2.1,refuelSpeedMultiplier:0.8},
  TIV:{fuelCapacity:240,fuelConsumption:2.1,fuelPricePerUnit:2.6,refuelSpeedMultiplier:0.65}
};

function getFuelStats(tier){
  const fallback=DEFAULT_FUEL_STATS_BY_TIER_NAME[tier.name]||DEFAULT_FUEL_STATS_BY_TIER_NAME.Sedan;
  return{
    fuelCapacity:tier.fuelCapacity??fallback.fuelCapacity,
    fuelConsumption:tier.fuelConsumption??fallback.fuelConsumption,
    fuelPricePerUnit:tier.fuelPricePerUnit??fallback.fuelPricePerUnit,
    refuelSpeedMultiplier:tier.refuelSpeedMultiplier??fallback.refuelSpeedMultiplier,
    fuelEfficiency:tier.fuelEfficiency??1.0,
    emergencyReserveFraction:tier.emergencyReserveFraction??0
  };
}

export function createFuelSystem({scene,vehicle,vehicleGroup,groundSize,roadLayout,vehicleTiers,structures=[],cityRegions=[{centerX:0,centerZ:0}],getTierIndex,getCoins,spendCoins,isPointOnRoad=()=>false,getNearestTornadoDistance=()=>Infinity,isEngineStarted=()=>true}){
  const fuelStateByTier=vehicleTiers.map(tier=>{const stats=getFuelStats(tier);return{fuel:stats.fuelCapacity,usingEmergencyReserve:false};});
  function currentTier(){return vehicleTiers[getTierIndex()];}
  function currentStats(){return getFuelStats(currentTier());}
  function currentState(){return fuelStateByTier[getTierIndex()];}

  const style=document.createElement('style');
  style.textContent=`
    #fuelHUD{position:fixed;right:20px;bottom:220px;z-index:0;font-family:inherit;color:#fff;user-select:none}
    #fuelHUD .fuelLabel{font-size:11px;font-weight:800;letter-spacing:1px;opacity:.85;margin-bottom:3px}
    #fuelHUD .fuelBarOuter{width:180px;height:16px;border-radius:8px;background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.25);overflow:hidden;position:relative}
    #fuelHUD .fuelBarFill{height:100%;width:100%;background:linear-gradient(90deg,#3ddc5a,#2fa845);transition:width .2s ease,background .3s ease}
    #fuelHUD .fuelBarText{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.8)}
    #fuelWarningToast{position:fixed;top:90px;left:50%;transform:translateX(-50%);z-index:9999;padding:8px 20px;border-radius:8px;font-weight:800;letter-spacing:1px;font-size:13px;display:none;box-shadow:0 4px 14px rgba(0,0,0,.5)}
    #fuelWarningToast.warning{display:block;background:rgba(153,120,0,.9);color:#fff5cf;border:1px solid #ffcf3d}
    #fuelWarningToast.critical{display:block;background:rgba(140,20,20,.92);color:#ffe0e0;border:1px solid #ff5c5c;animation:fuelPulse 1s infinite}
    @keyframes fuelPulse{0%,100%{opacity:1}50%{opacity:.55}}
    #gasPrompt{position:fixed;bottom:190px;left:50%;transform:translateX(-50%);z-index:9998;padding:8px 16px;border-radius:8px;background:rgba(20,30,20,.85);border:1px solid rgba(255,255,255,.25);color:#cfe8cf;font-weight:700;font-size:13px;display:none}
    #gasStationPanel{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:10000;width:280px;background:#14181b;border:2px solid rgba(255,255,255,.18);border-radius:12px;padding:18px;color:#fff;font-family:inherit;display:none;box-shadow:0 10px 40px rgba(0,0,0,.6)}
    #gasStationPanel h2{margin:0 0 4px;font-size:16px;letter-spacing:1px}
    #gasStationPanel .gasSub{font-size:11px;opacity:.6;margin-bottom:14px}
    #gasStationPanel .gasFuelRow{display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px}
    #gasStationPanel .gasBarOuter{width:100%;height:14px;border-radius:7px;background:rgba(0,0,0,.5);overflow:hidden;margin-bottom:14px}
    #gasStationPanel .gasBarFill{height:100%;background:linear-gradient(90deg,#3ddc5a,#2fa845);transition:width .15s linear}
    #gasStationPanel .gasCost{font-size:12px;opacity:.75;margin-bottom:10px}
    #gasStationPanel button{width:100%;padding:10px;border:none;border-radius:8px;background:linear-gradient(135deg,#2a7a4d,#175031);color:#fff;font-weight:800;letter-spacing:.5px;cursor:pointer;font-size:13px}
    #gasStationPanel button:disabled{opacity:.4;cursor:not-allowed}
    #gasStationPanel .gasClose{margin-top:8px;background:rgba(255,255,255,.08)!important}
    #gasStationPanel .gasComplete{color:#7dffa0;font-weight:800;font-size:12px;margin-top:8px;display:none;text-align:center}
  `;
  document.head.appendChild(style);

  const fuelHUD=document.createElement('div');
  fuelHUD.id='fuelHUD';
  fuelHUD.innerHTML=`<div class="fuelLabel">FUEL</div><div class="fuelBarOuter"><div class="fuelBarFill" id="fuelBarFill"></div><div class="fuelBarText" id="fuelBarText">100%</div></div>`;
  document.body.appendChild(fuelHUD);
  const fuelBarFillEl=fuelHUD.querySelector('#fuelBarFill');
  const fuelBarTextEl=fuelHUD.querySelector('#fuelBarText');

  const fuelWarningToast=document.createElement('div');
  fuelWarningToast.id='fuelWarningToast';
  document.body.appendChild(fuelWarningToast);

  const gasPrompt=document.createElement('div');
  gasPrompt.id='gasPrompt';
  gasPrompt.textContent='Press F to refuel';
  document.body.appendChild(gasPrompt);

  const gasPanel=document.createElement('div');
  gasPanel.id='gasStationPanel';
  gasPanel.innerHTML=`<h2>⛽ GAS STATION</h2><div class="gasSub" id="gasStationName">Station</div><div class="gasFuelRow"><span>Fuel</span><span id="gasFuelText">0 / 0</span></div><div class="gasBarOuter"><div class="gasBarFill" id="gasBarFill"></div></div><div class="gasCost" id="gasCostText">Cost: 0 coins</div><button id="gasRefuelButton" type="button">REFUEL</button><div class="gasComplete" id="gasCompleteText">REFUEL COMPLETE</div><button class="gasClose" id="gasCloseButton" type="button">CLOSE</button>`;
  document.body.appendChild(gasPanel);

  const gasFuelTextEl=gasPanel.querySelector('#gasFuelText');
  const gasBarFillEl=gasPanel.querySelector('#gasBarFill');
  const gasCostTextEl=gasPanel.querySelector('#gasCostText');
  const gasRefuelButton=gasPanel.querySelector('#gasRefuelButton');
  const gasCompleteText=gasPanel.querySelector('#gasCompleteText');
  const gasStationNameEl=gasPanel.querySelector('#gasStationName');
  const gasCloseButton=gasPanel.querySelector('#gasCloseButton');

  let panelOpen=false;
  let refueling=false;
  let costAccumulator=0;

  function openPanel(){panelOpen=true;gasPanel.style.display='block';gasCompleteText.style.display='none';}
  function closePanel(){panelOpen=false;refueling=false;costAccumulator=0;gasPanel.style.display='none';}
  gasCloseButton.addEventListener('click',closePanel);

  function tryFillTick(dt){
    const stats=currentStats();
    const state=currentState();
    if(state.fuel>=stats.fuelCapacity){refueling=false;return;}
    const unitCost=stats.fuelPricePerUnit;
    const rate=REFUEL_RATE_UNITS_PER_SEC*stats.refuelSpeedMultiplier;
    const wanted=Math.min(rate*dt,stats.fuelCapacity-state.fuel);
    if(wanted<=0)return;
    costAccumulator+=wanted*unitCost;
    const wholeCost=Math.floor(costAccumulator);
    if(wholeCost<=0){
      state.fuel=Math.min(stats.fuelCapacity,state.fuel+wanted);
    }else if(getCoins()<wholeCost){
      costAccumulator=0;
      refueling=false;
      return;
    }else if(spendCoins(wholeCost)){
      costAccumulator-=wholeCost;
      state.fuel=Math.min(stats.fuelCapacity,state.fuel+wanted);
    }
    if(state.fuel>=stats.fuelCapacity-.001){
      refueling=false;
      costAccumulator=0;
      gasCompleteText.style.display='block';
    }
  }

  gasRefuelButton.addEventListener('mousedown',()=>{refueling=true;costAccumulator=0;gasCompleteText.style.display='none';});
  gasRefuelButton.addEventListener('mouseup',()=>{refueling=false;});
  gasRefuelButton.addEventListener('mouseleave',()=>{refueling=false;});
  gasRefuelButton.addEventListener('touchstart',e=>{e.preventDefault();refueling=true;costAccumulator=0;gasCompleteText.style.display='none';});
  gasRefuelButton.addEventListener('touchend',()=>{refueling=false;});
  gasRefuelButton.addEventListener('click',()=>{
    const stats=currentStats();
    const state=currentState();
    const missing=stats.fuelCapacity-state.fuel;
    if(missing<=.001)return;
    const cost=Math.ceil(missing*stats.fuelPricePerUnit);
    if(getCoins()>=cost&&spendCoins(cost)){
      state.fuel=stats.fuelCapacity;
      gasCompleteText.style.display='block';
    }
  });

  window.addEventListener('keydown',e=>{
    if(e.code!=='KeyF')return;
    if(nearestStation&&!panelOpen)openPanel();
  });

  function updateFuelHUD(){
    const stats=currentStats();
    const state=currentState();
    const fraction=THREE.MathUtils.clamp(state.fuel/Math.max(stats.fuelCapacity,.001),0,1);
    const pct=Math.round(fraction*100);
    fuelBarFillEl.style.width=`${pct}%`;
    fuelBarTextEl.textContent=`${pct}%`;
    if(fraction<=FUEL_CRITICAL_FRACTION)fuelBarFillEl.style.background='linear-gradient(90deg,#ff5c3d,#c72a1a)';
    else if(fraction<=FUEL_WARNING_FRACTION)fuelBarFillEl.style.background='linear-gradient(90deg,#ffcf3d,#c78a1a)';
    else fuelBarFillEl.style.background='linear-gradient(90deg,#3ddc5a,#2fa845)';
    if(fraction<=FUEL_CRITICAL_FRACTION){
      fuelWarningToast.className='critical';
      fuelWarningToast.textContent='CRITICAL FUEL — FIND A GAS STATION';
    }else if(fraction<=FUEL_WARNING_FRACTION){
      fuelWarningToast.className='warning';
      fuelWarningToast.textContent='LOW FUEL';
    }else{
      fuelWarningToast.className='';
      fuelWarningToast.textContent='';
    }
  }

  function updateGasPanel(){
    if(!panelOpen)return;
    const stats=currentStats();
    const state=currentState();
    gasStationNameEl.textContent=nearestStation?nearestStation.name:'Station';
    gasFuelTextEl.textContent=`${Math.round(state.fuel)} / ${stats.fuelCapacity}`;
    gasBarFillEl.style.width=`${(state.fuel/stats.fuelCapacity)*100}%`;
    const missing=stats.fuelCapacity-state.fuel;
    const fullCost=Math.ceil(missing*stats.fuelPricePerUnit);
    gasCostTextEl.textContent=missing<=.001?'Tank is full':`Cost to fill: ${fullCost} coins`;
    gasRefuelButton.disabled=missing<=.001;
    if(!nearestStation)closePanel();
  }

  const stations=[];

  function createBatcher(target){
    const buckets=new Map();
    return{
      add(geometry,material,matrix){
        const g=geometry.index?geometry.toNonIndexed():geometry.clone();
        if(matrix)g.applyMatrix4(matrix);
        for(const name of Object.keys(g.attributes))if(name!=='position'&&name!=='normal'&&name!=='uv')g.deleteAttribute(name);
        if(!buckets.has(material))buckets.set(material,[]);
        buckets.get(material).push(g);
      },
      flush(){
        for(const [material,list] of buckets){
          const merged=mergeGeometries(list,false);
          list.forEach(g=>g.dispose());
          if(!merged)continue;
          const mesh=new THREE.Mesh(merged,material);
          mesh.castShadow=false;
          mesh.receiveShadow=false;
          target.add(mesh);
        }
        buckets.clear();
      }
    };
  }

  const _fm=new THREE.Matrix4();
  const _fq=new THREE.Quaternion();
  const _fe=new THREE.Euler();
  const _fs=new THREE.Vector3(1,1,1);

  function fmat(x,y,z,rx=0,ry=0,rz=0){
    _fe.set(rx,ry,rz);
    _fq.setFromEuler(_fe);
    return _fm.compose(new THREE.Vector3(x,y,z),_fq,_fs);
  }

  function fstrut(batch,mat,a,b,radius){
    const dir=new THREE.Vector3().subVectors(b,a);
    const len=dir.length();
    if(len<.001)return;
    const quat=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.clone().normalize());
    const mid=new THREE.Vector3().addVectors(a,b).multiplyScalar(.5);
    batch.add(new THREE.CylinderGeometry(radius,radius,len,6),mat,new THREE.Matrix4().compose(mid,quat,_fs));
  }

  function fhose(batch,mat,a,b,sag=.12,radius=.022){
    const mid=a.clone().add(b).multiplyScalar(.5);
    mid.y-=sag;
    const curve=new THREE.CatmullRomCurve3([a.clone(),mid,b.clone()]);
    batch.add(new THREE.TubeGeometry(curve,12,radius,6,false),mat);
  }

  function makeCanvas(w,h){
    const c=document.createElement('canvas');
    c.width=w;c.height=h;
    return[c,c.getContext('2d')];
  }

  function padTexture(){
    const[canvas,ctx]=makeCanvas(512,512);
    ctx.fillStyle='#8f8d86';ctx.fillRect(0,0,512,512);
    for(let i=0;i<4500;i++){ctx.globalAlpha=Math.random()*.15;ctx.fillStyle=Math.random()<.5?'#77756e':'#a4a29a';ctx.fillRect(Math.random()*512,Math.random()*512,1,1);}
    ctx.globalAlpha=1;
    ctx.strokeStyle='rgba(50,48,44,.55)';ctx.lineWidth=3;
    for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(512/4*i,0);ctx.lineTo(512/4*i,512);ctx.stroke();}
    for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(0,512/4*i);ctx.lineTo(512,512/4*i);ctx.stroke();}
    ctx.strokeStyle='rgba(40,38,34,.35)';ctx.lineWidth=1;
    for(let c=0;c<5;c++){let cx=Math.random()*512,cy=Math.random()*512;ctx.beginPath();ctx.moveTo(cx,cy);for(let s=0;s<6;s++){cx+=THREE.MathUtils.randFloatSpread(28);cy+=THREE.MathUtils.randFloatSpread(28);ctx.lineTo(cx,cy);}ctx.stroke();}
    for(let i=0;i<7;i++){const gx=60+Math.random()*392,gz=60+Math.random()*392,r=14+Math.random()*26,grad=ctx.createRadialGradient(gx,gz,0,gx,gz,r);grad.addColorStop(0,'rgba(20,20,18,.45)');grad.addColorStop(1,'rgba(20,20,18,0)');ctx.fillStyle=grad;ctx.beginPath();ctx.arc(gx,gz,r,0,Math.PI*2);ctx.fill();}
    ctx.strokeStyle='rgba(18,18,16,.28)';
    for(let i=0;i<3;i++){ctx.lineWidth=3+Math.random()*2;const startX=80+Math.random()*350;ctx.beginPath();ctx.moveTo(startX,480);ctx.quadraticCurveTo(startX+THREE.MathUtils.randFloatSpread(60),300,startX+THREE.MathUtils.randFloatSpread(40),140);ctx.stroke();}
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;
    return tex;
  }

  function fasciaTexture(){
    const[canvas,ctx]=makeCanvas(512,128);
    ctx.fillStyle='#e6e2d8';ctx.fillRect(0,0,512,128);
    ctx.fillStyle='#c8291f';ctx.fillRect(0,0,512,42);
    ctx.fillStyle='#153a6b';ctx.fillRect(0,84,512,44);
    ctx.globalAlpha=.06;
    for(let i=0;i<160;i++){ctx.fillStyle=Math.random()<.5?'#000':'#fff';ctx.fillRect(Math.random()*512,42,Math.random()*40+4,1);}
    ctx.globalAlpha=1;
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;
    tex.wrapS=THREE.RepeatWrapping;tex.repeat.set(2,1);
    return tex;
  }

  function ceilingTexture(){
    const[canvas,ctx]=makeCanvas(256,256);
    ctx.fillStyle='#f4f2ec';ctx.fillRect(0,0,256,256);
    ctx.strokeStyle='rgba(120,118,110,.4)';ctx.lineWidth=2;
    for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(256/4*i,0);ctx.lineTo(256/4*i,256);ctx.stroke();}
    for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(0,256/4*i);ctx.lineTo(256,256/4*i);ctx.stroke();}
    ctx.fillStyle='#fff7cf';
    for(const[x,y]of[[64,64],[192,64],[64,192],[192,192]])ctx.fillRect(x-26,y-10,52,20);
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;
    return tex;
  }

  function priceSignTexture(){
    const[canvas,ctx]=makeCanvas(256,320);
    ctx.fillStyle='#0a0a0a';ctx.fillRect(0,0,256,320);
    ctx.fillStyle='#c8291f';ctx.fillRect(8,8,240,70);
    ctx.fillStyle='#fff';ctx.font='bold 46px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('GAS',128,46);
    ctx.fillStyle='#111';ctx.fillRect(8,90,240,220);
    ctx.fillStyle='#ff2f2f';ctx.font='bold 34px monospace';ctx.textAlign='left';ctx.fillText('REG',20,140);ctx.fillText('3.79',130,140);
    ctx.fillStyle='#ffb52e';ctx.fillText('PLUS',20,200);ctx.fillText('4.09',130,200);
    ctx.fillStyle='#4dff88';ctx.fillText('DIESEL',20,260);ctx.fillText('4.35',20,300);
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;
    return tex;
  }

  function pumpScreenTexture(){
    const[canvas,ctx]=makeCanvas(128,96);
    ctx.fillStyle='#04241a';ctx.fillRect(0,0,128,96);
    ctx.fillStyle='#35ff9c';ctx.font='bold 20px monospace';ctx.textAlign='center';
    ctx.fillText('PRESS',64,30);ctx.fillText('START',64,55);
    ctx.fillStyle='#1fae6a';ctx.fillRect(10,70,108,14);
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;
    return tex;
  }

  const pumpNumberTextureCache=new Map();

  function pumpNumberTexture(n){
    if(pumpNumberTextureCache.has(n))return pumpNumberTextureCache.get(n);
    const[canvas,ctx]=makeCanvas(64,64);
    ctx.fillStyle='#0d2a1c';ctx.fillRect(0,0,64,64);
    ctx.strokeStyle='#35ff9c';ctx.lineWidth=3;ctx.strokeRect(3,3,58,58);
    ctx.fillStyle='#7dffc0';ctx.font='bold 40px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(n),32,34);
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;
    pumpNumberTextureCache.set(n,tex);
    return tex;
  }

  function pumpGradeTexture(){
    const[canvas,ctx]=makeCanvas(64,128);
    ctx.fillStyle='#e9e7df';ctx.fillRect(0,0,64,128);
    const rows=[['#ff2f2f','REG'],['#ffb52e','PLS'],['#2fa845','DSL']];
    rows.forEach(([color,label],i)=>{const y=8+i*40;ctx.fillStyle=color;ctx.fillRect(6,y,22,26);ctx.fillStyle='#1a1a1a';ctx.font='bold 11px sans-serif';ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(label,32,y+13);});
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;
    return tex;
  }

  function kioskBrickTexture(){
    const[canvas,ctx]=makeCanvas(256,256);
    ctx.fillStyle='#d8d0bd';ctx.fillRect(0,0,256,256);
    ctx.strokeStyle='rgba(120,110,95,.35)';ctx.lineWidth=2;
    for(let row=0;row<8;row++){const y=row*32,offset=row%2===0?0:32;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(256,y);ctx.stroke();for(let x=-32+offset;x<256;x+=64){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,y+32);ctx.stroke();}}
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.set(1.5,1);
    return tex;
  }

  function foundationBrickTexture(){
    const[canvas,ctx]=makeCanvas(128,64);
    ctx.fillStyle='#8a7e72';ctx.fillRect(0,0,128,64);
    ctx.strokeStyle='rgba(60,52,44,.45)';ctx.lineWidth=2;
    for(let row=0;row<4;row++){const y=row*16,offset=row%2===0?0:16;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(128,y);ctx.stroke();for(let x=-16+offset;x<128;x+=32){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,y+16);ctx.stroke();}}
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.set(3,1);
    return tex;
  }

  const padMat=new THREE.MeshStandardMaterial({map:padTexture(),roughness:.95});
  const curbMat=new THREE.MeshStandardMaterial({color:0xd8d4c6,roughness:.85});
  const trussMat=new THREE.MeshStandardMaterial({color:0x3a3f43,metalness:.6,roughness:.4});
  const columnMat=new THREE.MeshPhysicalMaterial({color:0xe7e4da,roughness:.5,metalness:.08,clearcoat:.35,clearcoatRoughness:.35});
  const columnBaseMat=new THREE.MeshStandardMaterial({color:0x9a968a,roughness:.9});
  const fasciaMat=new THREE.MeshPhysicalMaterial({map:fasciaTexture(),roughness:.45,clearcoat:.4,clearcoatRoughness:.3});
  const ceilingMat=new THREE.MeshStandardMaterial({map:ceilingTexture(),emissiveMap:ceilingTexture(),emissive:0xffffff,emissiveIntensity:.55,roughness:.6});
  const canopyEdgeGlowMat=new THREE.MeshStandardMaterial({color:0xfff4c9,emissive:0xffd97a,emissiveIntensity:1.6,roughness:.4});
  const bollardMat=new THREE.MeshStandardMaterial({color:0xf2c21a,roughness:.5});
  const bollardCapMat=new THREE.MeshStandardMaterial({color:0x111111,roughness:.6});
  const bollardChainMat=new THREE.MeshStandardMaterial({color:0x2a2d30,metalness:.6,roughness:.4});
  const pumpBodyMat=new THREE.MeshPhysicalMaterial({color:0xf0efe8,roughness:.38,metalness:.06,clearcoat:.5,clearcoatRoughness:.25});
  const pumpTrimMat=new THREE.MeshStandardMaterial({color:0x153a6b,roughness:.4,metalness:.15});
  const pumpRedMat=new THREE.MeshStandardMaterial({color:0xc8291f,roughness:.4});
  const pumpScreenMat=new THREE.MeshStandardMaterial({map:pumpScreenTexture(),emissiveMap:pumpScreenTexture(),emissive:0xffffff,emissiveIntensity:.9,roughness:.3});
  const pumpGradeMat=new THREE.MeshStandardMaterial({map:pumpGradeTexture(),roughness:.55});
  const nozzleMat=new THREE.MeshStandardMaterial({color:0x2a2d30,metalness:.7,roughness:.35});
  const nozzleGripMat=new THREE.MeshStandardMaterial({color:0x1a1c1e,roughness:.75});
  const hoseMat=new THREE.MeshStandardMaterial({color:0x161616,roughness:.85});
  const kioskWallMat=new THREE.MeshStandardMaterial({map:kioskBrickTexture(),roughness:.85});
  const kioskFoundationMat=new THREE.MeshStandardMaterial({map:foundationBrickTexture(),roughness:.9});
  const kioskGlassMat=new THREE.MeshPhysicalMaterial({color:0x9dc8e8,roughness:.1,metalness:.08,transparent:true,opacity:.5,clearcoat:.6,clearcoatRoughness:.1,reflectivity:.6});
  const kioskDoorMat=new THREE.MeshStandardMaterial({color:0x2c3236,roughness:.5,metalness:.2});
  const kioskTrimMat=new THREE.MeshStandardMaterial({color:0xf4f2ec,roughness:.6});
  const kioskRoofMat=new THREE.MeshStandardMaterial({color:0x33383c,roughness:.7});
  const acUnitMat=new THREE.MeshStandardMaterial({color:0xbdc0c2,roughness:.6,metalness:.3});
  const openSignMat=new THREE.MeshStandardMaterial({color:0xff3d3d,emissive:0xff1a1a,emissiveIntensity:1.4});
  const trashCanMat=new THREE.MeshStandardMaterial({color:0x2c5c3a,roughness:.6,metalness:.2});
  const signPoleMat=new THREE.MeshStandardMaterial({color:0x2a2d30,metalness:.55,roughness:.45});
  const priceSignMat=new THREE.MeshStandardMaterial({map:priceSignTexture(),emissiveMap:priceSignTexture(),emissive:0xffffff,emissiveIntensity:.65,side:THREE.DoubleSide});
  const cameraMat=new THREE.MeshStandardMaterial({color:0x1c1e20,metalness:.5,roughness:.4});
  const cameraLensMat=new THREE.MeshStandardMaterial({color:0x0a0a0a,metalness:.7,roughness:.15});
  const iceMachineMat=new THREE.MeshStandardMaterial({color:0x1c5fa8,roughness:.5,metalness:.1});
  const iceMachineTrimMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.5});
  const airPumpMat=new THREE.MeshStandardMaterial({color:0xd8d4c6,roughness:.6});
  const hoseReelMat=new THREE.MeshStandardMaterial({color:0xff6a1a,roughness:.6});
  const lightFixtureMat=new THREE.MeshStandardMaterial({color:0xf7f2d8,emissive:0xfff2b0,emissiveIntensity:2.2,roughness:.4});
  const lightHousingMat=new THREE.MeshStandardMaterial({color:0x2a2d30,metalness:.6,roughness:.35});
  const gutterMat=new THREE.MeshStandardMaterial({color:0x54595d,metalness:.5,roughness:.4});
  const dishMat=new THREE.MeshStandardMaterial({color:0xbfc3c4,metalness:.55,roughness:.35,side:THREE.DoubleSide});

  function arrowTexture(){
    const[canvas,ctx]=makeCanvas(128,256);
    ctx.clearRect(0,0,128,256);
    ctx.fillStyle='rgba(238,232,214,.85)';
    ctx.beginPath();
    ctx.moveTo(64,20);ctx.lineTo(104,90);ctx.lineTo(80,90);ctx.lineTo(80,236);ctx.lineTo(48,236);ctx.lineTo(48,90);ctx.lineTo(24,90);ctx.closePath();ctx.fill();
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;
    return tex;
  }

  const arrowMat=new THREE.MeshStandardMaterial({map:arrowTexture(),transparent:true,roughness:.9});
  const STATION_SCALE=1.6;
  const STATION_LOCAL_HALF_X=8.4;
  const STATION_LOCAL_HALF_Z=9.2;
  const STATION_LOCAL_CENTER_X=1.2;
  const STATION_LOCAL_CENTER_Z=-1.0;

  function buildGasStation(position,rotationY){
    const group=new THREE.Group();
    group.position.copy(position);
    group.rotation.y=rotationY;
    const batch=createBatcher(group);
    const add=(geo,mat,x,y,z,rx,ry,rz)=>batch.add(geo,mat,fmat(x,y,z,rx,ry,rz));
    const PAD_W=11,PAD_D=8;
    const pad=new THREE.Mesh(new THREE.BoxGeometry(PAD_W,.14,PAD_D),padMat);
    pad.position.set(1.2,.07,0);
    group.add(pad);

    for(const[cx,cz,cw,cd]of[[1.2,-PAD_D/2-.15,PAD_W,.3],[1.2,PAD_D/2+.15,PAD_W,.3],[1.2-PAD_W/2-.15,0,.3,PAD_D],[1.2+PAD_W/2+.15,0,.3,PAD_D]])add(new THREE.BoxGeometry(cw,.22,cd),curbMat,cx,.11,cz);
    const CANOPY_Y=4.6;

    const colPositions=[[-3.2,-2.6],[-3.2,2.6],[4.6,-2.6],[4.6,2.6]];
    for(const[x,z]of colPositions){
      add(new THREE.CylinderGeometry(.45,.55,.25,12),columnBaseMat,x,.16,z);
      add(toCreasedNormals(new THREE.CylinderGeometry(.22,.22,CANOPY_Y-.3,14),.6),columnMat,x,(CANOPY_Y-.3)/2+.28,z);
      add(new RoundedBoxGeometry(.5,.35,.5,1,.04),columnMat,x,CANOPY_Y-.05,z);
      add(new THREE.BoxGeometry(.62,.06,.36),trussMat,x,CANOPY_Y+.14,z);
    }
    for(const[x,z]of colPositions){
      const braceEndX=x>.7?x-1.1:x+1.1;
      fstrut(batch,trussMat,new THREE.Vector3(x,CANOPY_Y-.55,z),new THREE.Vector3(braceEndX,CANOPY_Y+.55,z*.55),.05);
    }
    const roofDeck=new THREE.Mesh(new RoundedBoxGeometry(9.2,.3,6.6,1,.05),fasciaMat);
    roofDeck.position.set(.7,CANOPY_Y+.55,0);
    group.add(roofDeck);
    const roofTop=new THREE.Mesh(new RoundedBoxGeometry(9.5,.08,6.9,1,.03),columnMat);
    roofTop.position.set(.7,CANOPY_Y+.75,0);
    group.add(roofTop);
    const ceiling=new THREE.Mesh(new THREE.PlaneGeometry(8.9,6.3),ceilingMat);
    ceiling.rotation.x=Math.PI/2;
    ceiling.position.set(.7,CANOPY_Y+.39,0);
    group.add(ceiling);
    for(const[ex,ez,ew,ed]of[[.7,-3.02,9,.05],[.7,3.02,9,.05],[-3.78,0,.05,6.2],[5.18,0,.05,6.2]])add(new THREE.BoxGeometry(ew,.03,ed),canopyEdgeGlowMat,ex,CANOPY_Y+.39,ez);
    for(let i=-3;i<=4;i++)add(new THREE.BoxGeometry(.08,.45,6.2),trussMat,i*1.05,CANOPY_Y+.25,0);
    add(new THREE.BoxGeometry(9,.08,.08),trussMat,.7,CANOPY_Y+.1,-3);
    add(new THREE.BoxGeometry(9,.08,.08),trussMat,.7,CANOPY_Y+.1,3);
    add(new THREE.CylinderGeometry(.035,.035,8.8,8),trussMat,.7,CANOPY_Y+.02,-2.4,0,0,Math.PI/2);
    let pumpNumber=1;
    for(const ix of[-1.2,3.6]){
      const islandGeo=new RoundedBoxGeometry(1.5,.28,3.4,2,.06);
      add(islandGeo,curbMat,ix,.14,0);
      for(const iz of[-.85,.85]){
        const thisPumpNumber=pumpNumber++;
        const pumpNumberMat=new THREE.MeshStandardMaterial({map:pumpNumberTexture(thisPumpNumber),emissiveMap:pumpNumberTexture(thisPumpNumber),emissive:0xffffff,emissiveIntensity:.5,roughness:.4});
        add(toCreasedNormals(new RoundedBoxGeometry(.7,1.35,.55,2,.06),.7),pumpBodyMat,ix,.28+.675,iz);
        add(new THREE.BoxGeometry(.72,.22,.02),pumpTrimMat,ix,.28+1.15,iz+.285);
        add(new THREE.BoxGeometry(.72,.22,.02),pumpTrimMat,ix,.28+1.15,iz-.285);
        add(new THREE.BoxGeometry(.72,.06,.57),pumpRedMat,ix,.28+1.36,iz);
        add(new THREE.PlaneGeometry(.26,.26),pumpNumberMat,ix,.28+1.22,iz+.29,0,0,0);
        add(new THREE.PlaneGeometry(.42,.32),pumpScreenMat,ix,.28+.95,iz+.28,0,0,0);
        add(new THREE.PlaneGeometry(.22,.44),pumpGradeMat,ix+(iz>0?.36:-.36),.28+.8,iz,0,Math.PI/2*(iz>0?1:-1),0);
        const holsterX=ix+.4,holsterY=.28+.55,holsterZ=iz+.24;
        add(new THREE.CylinderGeometry(.055,.055,.24,8),nozzleMat,holsterX,holsterY,holsterZ,0,0,Math.PI/2);
        const hoseTop=new THREE.Vector3(ix+.3,.28+.95,iz+.24);
        const nozzleRest=new THREE.Vector3(ix+.62,.28+.16,iz+.6);
        fhose(batch,hoseMat,hoseTop,nozzleRest,.22,.022);
        add(new THREE.CylinderGeometry(.045,.05,.22,8),nozzleGripMat,nozzleRest.x,nozzleRest.y,nozzleRest.z,Math.PI/2.3,0,0);
        add(new THREE.BoxGeometry(.05,.1,.02),nozzleGripMat,nozzleRest.x-.03,nozzleRest.y-.06,nozzleRest.z+.05);
        add(new THREE.ConeGeometry(.04,.2,10),nozzleMat,nozzleRest.x+.16,nozzleRest.y-.05,nozzleRest.z+.16,Math.PI*.92,0,0);
      }
      const bollardOffsets=[[-.85,-1.75],[.85,-1.75],[-.85,1.75],[.85,1.75]];
      for(const[bx,bz]of bollardOffsets){
        add(new THREE.CylinderGeometry(.09,.1,.75,10),bollardMat,ix+bx,.38,bz);
        add(new THREE.CylinderGeometry(.1,.1,.06,10),bollardCapMat,ix+bx,.76,bz);
      }
      fstrut(batch,bollardChainMat,new THREE.Vector3(ix+bollardOffsets[0][0],.62,bollardOffsets[0][1]),new THREE.Vector3(ix+bollardOffsets[1][0],.62,bollardOffsets[1][1]),.014);
      fstrut(batch,bollardChainMat,new THREE.Vector3(ix+bollardOffsets[2][0],.62,bollardOffsets[2][1]),new THREE.Vector3(ix+bollardOffsets[3][0],.62,bollardOffsets[3][1]),.014);
    }
    const KX=4.5,KZ=-6.2;
    add(new THREE.BoxGeometry(4.6,3.1,3.8),kioskWallMat,KX,1.55,KZ);
    add(new THREE.BoxGeometry(4.68,.4,3.88),kioskFoundationMat,KX,.2,KZ);
    add(new THREE.BoxGeometry(4.7,.15,3.9),kioskTrimMat,KX,.43,KZ);
    add(new THREE.BoxGeometry(3.4,1.5,.08),kioskGlassMat,KX,1.55,KZ+1.8);
    add(new THREE.BoxGeometry(3.6,.12,.1),kioskTrimMat,KX,2.35,KZ+1.9);
    add(new THREE.BoxGeometry(.06,1.5,.1),kioskTrimMat,KX-1.1,1.55,KZ+1.9);
    add(new THREE.BoxGeometry(.06,1.5,.1),kioskTrimMat,KX+.5,1.55,KZ+1.9);
    add(new THREE.BoxGeometry(3.6,.06,.1),kioskTrimMat,KX,1.55,KZ+1.9);
    add(new THREE.BoxGeometry(.95,2,.08),kioskDoorMat,KX+1.7,1,KZ+1.91);
    add(new THREE.BoxGeometry(.25,.35,.1),kioskGlassMat,KX+1.7,1.35,KZ+1.93);
    add(new THREE.BoxGeometry(5.2,.3,4.3),kioskRoofMat,KX,3.25,KZ);
    add(new THREE.BoxGeometry(5.3,.12,4.4),kioskTrimMat,KX,3.45,KZ);
    add(new THREE.CylinderGeometry(.05,.05,4.5,8),gutterMat,KX,3.05,KZ+2.18,0,0,Math.PI/2);
    add(new THREE.CylinderGeometry(.035,.035,3.1,6),gutterMat,KX-2.55,1.55,KZ+2.18);
    add(new RoundedBoxGeometry(1.1,.55,.8,2,.05),acUnitMat,KX-1.4,3.68,KZ-1.2);
    add(new THREE.CylinderGeometry(.09,.11,.5,10),gutterMat,KX+1.6,3.65,KZ-.8);
    add(new THREE.CylinderGeometry(.13,.11,.05,10),gutterMat,KX+1.6,3.9,KZ-.8);
    add(new THREE.BoxGeometry(.7,.25,.03),openSignMat,KX-1.1,1.9,KZ+1.93);
    add(new THREE.BoxGeometry(1.6,.08,.9),pumpRedMat,KX+1.7,2.35,KZ+2.3);
    add(new THREE.CylinderGeometry(.28,.24,.85,10),trashCanMat,KX+2.6,.42,KZ+1.6);
    add(new THREE.CylinderGeometry(.3,.3,.04,10),trashCanMat,KX+2.6,.86,KZ+1.6);
    for(const[lx,lz]of[[-1.6,-1.6],[3,-1.6],[-1.6,1.6],[3,1.6]]){
      add(new RoundedBoxGeometry(.9,.06,.45,1,.02),lightHousingMat,lx,CANOPY_Y+.32,lz);
      add(new THREE.BoxGeometry(.7,.02,.3),lightFixtureMat,lx,CANOPY_Y+.29,lz);
    }
    add(new THREE.BoxGeometry(.22,.18,.34),cameraMat,-3.2,CANOPY_Y-.55,-2.6+.32,0,Math.PI*.15,0);
    add(new THREE.CylinderGeometry(.07,.07,.1,10),cameraLensMat,-3.2,CANOPY_Y-.55,-2.6+.5,Math.PI/2,0,0);
    const AIR_X=1.2,AIR_Z=-2.6;
    add(new THREE.CylinderGeometry(.45,.5,.16,10),curbMat,AIR_X,.08,AIR_Z);
    add(new THREE.CylinderGeometry(.11,.13,1.35,10),airPumpMat,AIR_X,.75,AIR_Z);
    add(new RoundedBoxGeometry(.5,.6,.4,2,.04),airPumpMat,AIR_X,1.5,AIR_Z);
    add(new THREE.CylinderGeometry(.16,.16,.12,12),hoseReelMat,AIR_X,1.55,AIR_Z+.24);
    fhose(batch,hoseMat,new THREE.Vector3(AIR_X+.16,1.4,AIR_Z+.3),new THREE.Vector3(AIR_X+.95,.95,AIR_Z+.55),.28,.02);
    add(new RoundedBoxGeometry(.9,1.7,.75,2,.05),iceMachineMat,KX-2.6,.85,KZ+1.7);
    add(new THREE.BoxGeometry(.7,.5,.06),iceMachineTrimMat,KX-2.6,1.35,KZ+2.08);
    for(const[ax,az,rot]of[[-2.8,-2.6,0],[-2.8,2.6,Math.PI]])add(new THREE.PlaneGeometry(.55,1.1),arrowMat,ax,.16,az,-Math.PI/2,rot,0);
    const SIGN_X=-5.4,SIGN_Z=0;
    add(new THREE.CylinderGeometry(.35,.4,.2,12),curbMat,SIGN_X,.1,SIGN_Z);
    add(new THREE.CylinderGeometry(.16,.16,5.6,10),signPoleMat,SIGN_X,2.9,SIGN_Z);
    const priceBoard=new THREE.Mesh(new RoundedBoxGeometry(1.9,2.5,.15,1,.04),priceSignMat);
    priceBoard.position.set(SIGN_X,5.6,SIGN_Z);
    group.add(priceBoard);
    const priceBoardFrame=new THREE.Mesh(new THREE.BoxGeometry(2,2.6,.06),signPoleMat);
    priceBoardFrame.position.set(SIGN_X,5.6,SIGN_Z-.11);
    group.add(priceBoardFrame);
    add(new THREE.CylinderGeometry(.09,.09,.12,10),pumpRedMat,SIGN_X,6.98,SIGN_Z);
    add(new THREE.SphereGeometry(.07,8,6),canopyEdgeGlowMat,SIGN_X,7.08,SIGN_Z);
    const dishProfile=[];
    for(let i=0;i<=10;i++){const r=.34*i/10;dishProfile.push(new THREE.Vector2(r,.12*(r/.34)**2));}
    const dish=new THREE.Mesh(new THREE.LatheGeometry(dishProfile,20),dishMat);
    dish.rotation.x=-1;
    dish.position.set(KX+1.6,3.62,KZ-1.9);
    group.add(dish);
    add(new THREE.CylinderGeometry(.03,.03,.3,6),gutterMat,KX+1.6,3.48,KZ-1.9,1,0,0);
    batch.flush();
    group.scale.setScalar(STATION_SCALE);
    group.traverse(o=>{o.castShadow=false;o.receiveShadow=false;});
    scene.add(group);
    const cos=Math.cos(rotationY),sin=Math.sin(rotationY);
    function worldCollider(localX,localZ,halfW,halfD,radius){
      const sx=localX*STATION_SCALE,sz=localZ*STATION_SCALE;
      const worldX=position.x+sx*cos+sz*sin;
      const worldZ=position.z-sx*sin+sz*cos;
      if(radius!==undefined)return{type:'circle',x:worldX,z:worldZ,radius:radius*STATION_SCALE};
      return{type:'box',x:worldX,z:worldZ,halfWidth:halfW*STATION_SCALE,halfDepth:halfD*STATION_SCALE,rotationY};
    }
    const colliders=[
      worldCollider(KX,KZ,2.3,1.9),
      worldCollider(-1.2,0,.75,1.7),
      worldCollider(3.6,0,.75,1.7),
      worldCollider(SIGN_X,SIGN_Z,undefined,undefined,.42),
      worldCollider(AIR_X,AIR_Z,undefined,undefined,.5)
    ];
    return{group,colliders};
}

  function getStationWorldHalfExtents(rotationY){
    const c=Math.abs(Math.cos(rotationY)),s=Math.abs(Math.sin(rotationY));
    return{x:(STATION_LOCAL_HALF_X*c+STATION_LOCAL_HALF_Z*s)*STATION_SCALE,z:(STATION_LOCAL_HALF_X*s+STATION_LOCAL_HALF_Z*c)*STATION_SCALE};
  }

  function getStationWorldCenter(position,rotationY){
    const cos=Math.cos(rotationY),sin=Math.sin(rotationY);
    const sx=STATION_LOCAL_CENTER_X*STATION_SCALE,sz=STATION_LOCAL_CENTER_Z*STATION_SCALE;
    return{x:position.x+sx*cos+sz*sin,z:position.z-sx*sin+sz*cos};
  }

  function stationFootprintAt(position,rotationY){
    const center=getStationWorldCenter(position,rotationY);
    const extents=getStationWorldHalfExtents(rotationY);
    return{x:center.x,z:center.z,halfWidth:extents.x,halfDepth:extents.z,radius:Math.hypot(extents.x,extents.z)};
  }

  function overlapsExistingBuilding(position,rotationY){
    const footprint=stationFootprintAt(position,rotationY);
    return structures.some(structure=>{
      if(structure.type!=='building'||structure.destroyed)return false;
      const b=structure.object;
      const buildingRadius=Math.max(b.userData.collisionHalfWidth||8,b.userData.collisionHalfDepth||8);
      return Math.hypot(footprint.x-b.position.x,footprint.z-b.position.z)<footprint.radius+buildingRadius+3;
    });
  }

  function overlapsPlacedStation(position,rotationY){
    const footprint=stationFootprintAt(position,rotationY);
    return stations.some(s=>{
      const other=stationFootprintAt(s.position,s.mesh.rotation.y);
      return Math.hypot(footprint.x-other.x,footprint.z-other.z)<footprint.radius+other.radius+4;
    });
  }

  function stationOverlapsRoad(position,rotationY,roadHalfWidth){
    const footprint=stationFootprintAt(position,rotationY);
    const roadCount=roadLayout.count||3;
    const spacing=roadLayout.spacing||75;
    const lineCoords=Array.from({length:roadCount},(_,i)=>(i-(roadCount-1)/2)*spacing);
    const ROAD_BUFFER=4;

    for(const region of cityRegions){
      for(const roadX of lineCoords)if(Math.abs(footprint.x-(region.centerX+roadX))<roadHalfWidth+footprint.halfWidth+ROAD_BUFFER)return true;
      for(const roadZ of lineCoords)if(Math.abs(footprint.z-(region.centerZ+roadZ))<roadHalfWidth+footprint.halfDepth+ROAD_BUFFER)return true;
    }
    return false;
  }

  function placeStations(){
    const count=roadLayout.count;
    const spacing=roadLayout.spacing;
    const roadHalfWidth=roadLayout.halfWidth;

    const placements=[
      {ix:0,iz:0,along:spacing*.32,horizontal:true,side:1},
      {ix:-count,iz:1,along:spacing*.28,horizontal:true,side:-1},
      {ix:-1,iz:count,along:spacing*.30,horizontal:true,side:1}
    ].filter(p=>Math.abs(p.ix)<=count&&Math.abs(p.iz)<=count);

    for(const region of cityRegions)placements.forEach(p=>{
      let x,z,rotationY;

      if(p.horizontal){
        rotationY=p.side>0?Math.PI:0;
        const footprint=getStationWorldHalfExtents(rotationY);
        x=region.centerX+p.ix*spacing+p.along;
        z=region.centerZ+p.iz*spacing+p.side*(roadHalfWidth+footprint.z+5);
      }else{
        rotationY=p.side>0?-Math.PI/2:Math.PI/2;
        const footprint=getStationWorldHalfExtents(rotationY);
        x=region.centerX+p.ix*spacing+p.side*(roadHalfWidth+footprint.x+5);
        z=region.centerZ+p.iz*spacing+p.along;
      }

      const position=new THREE.Vector3(x,0,z);
      let valid=false;
      const MAX_ATTEMPTS=16;
      const NUDGE_DISTANCE=14;

      for(let attempt=0;attempt<MAX_ATTEMPTS;attempt++){
        const blocked=stationOverlapsRoad(position,rotationY,roadHalfWidth)||overlapsExistingBuilding(position,rotationY)||overlapsPlacedStation(position,rotationY)||isPointOnRoad(position.x,position.z,4);
        if(!blocked){valid=true;break;}

        const direction=attempt%2===0?1:-1;
        const distance=Math.ceil((attempt+1)/2)*NUDGE_DISTANCE*direction;

        if(p.horizontal)position.x=x+distance;
        else position.z=z+distance;
      }

      if(!valid)return;

      const{group:mesh,colliders}=buildGasStation(position,rotationY);
      stations.push({mesh,position,name:`Gas Station ${stations.length+1}`,colliders});
    });
  }
  placeStations()
  function resolveVehicleCollision(){
    const p=vehicle.position;
    const margin=1.3;

    for(const station of stations){
      for(const collider of station.colliders){
        if(collider.type==='circle'){
          const dx=p.x-collider.x,dz=p.z-collider.z;
          const dist=Math.hypot(dx,dz);
          const minDist=collider.radius+margin;
          if(dist>=minDist||dist<.0001)continue;
          const nx=dx/dist,nz=dz/dist;
          p.x=collider.x+nx*minDist;
          p.z=collider.z+nz*minDist;
        }else{
          const cos=Math.cos(collider.rotationY);
          const sin=Math.sin(collider.rotationY);
          const dx=p.x-collider.x,dz=p.z-collider.z;
          const localX=dx*cos-dz*sin;
          const localZ=dx*sin+dz*cos;
          const ox=collider.halfWidth+margin-Math.abs(localX);
          const oz=collider.halfDepth+margin-Math.abs(localZ);

          if(ox<=0||oz<=0)continue;

          let pushX=0,pushZ=0;

          if(ox<oz){
            const localPushX=Math.sign(localX||1)*ox;
            pushX=localPushX*cos;
            pushZ=-localPushX*sin;
          }else{
            const localPushZ=Math.sign(localZ||1)*oz;
            pushX=localPushZ*sin;
            pushZ=localPushZ*cos;
          }

          p.x+=pushX;
          p.z+=pushZ;
        }

        vehicle.velocity=0;
        vehicle.externalVelocity.x=0;
        vehicle.externalVelocity.z=0;
      }
    }
  }

  let nearestStation=null;
  let lastVelocity=0;

  function consumeFuel(dt){
    if(!isEngineStarted()){
      lastVelocity=vehicle.velocity;
      return;
    }
    const stats=currentStats();
    const state=currentState();
    const tier=currentTier();

    if(state.fuel<=0){state.fuel=0;return;}

    const speedFraction=THREE.MathUtils.clamp(Math.abs(vehicle.velocity)/Math.max(tier.speed,1),0,1);
    const accel=Math.abs(vehicle.velocity-lastVelocity)/Math.max(dt,.0001);
    lastVelocity=vehicle.velocity;
    const accelFactor=THREE.MathUtils.clamp(accel/(tier.acceleration*3||10),0,1);
    const nearestStormDistance=getNearestTornadoDistance();
    const stormFactor=nearestStormDistance<60?THREE.MathUtils.lerp(1.35,1,THREE.MathUtils.clamp(nearestStormDistance/60,0,1)):1;
    const baseIdleBurn=.03;
    const movingBurn=(.25+speedFraction*.9+accelFactor*.4)*(tier.weight||1);
    const consumption=(baseIdleBurn+movingBurn)*stats.fuelConsumption*stats.fuelEfficiency*stormFactor*dt;
    const reserve=stats.fuelCapacity*stats.emergencyReserveFraction;

    state.fuel=Math.max(-reserve,state.fuel-consumption);
    if(state.fuel<0)state.fuel=Math.max(0,state.fuel);
  }

  function updateStationProximity(){
    nearestStation=null;
    let bestDist=INTERACTION_RADIUS;

    for(const station of stations){
      const d=vehicle.position.distanceTo(station.position);
      if(d<=bestDist){bestDist=d;nearestStation=station;}
    }

    gasPrompt.style.display=nearestStation&&!panelOpen?'block':'none';
    if(!nearestStation&&panelOpen)closePanel();
  }

  function enforceOutOfFuel(){
    const state=currentState();
    if(state.fuel<=0){
      vehicle.velocity=0;
      vehicle.externalVelocity.x*=.9;
      vehicle.externalVelocity.z*=.9;
    }
  }

  function getStationPositions(){
    return stations.map(s=>{
      const footprint=stationFootprintAt(s.position,s.mesh.rotation.y);
      return{x:s.position.x,z:s.position.z,name:s.name,radius:footprint.radius};
    });
  }

  function drawMinimapMarkers(ctx,worldToLocal){
    for(const station of stations){
      const p=worldToLocal(station.position.x,station.position.z);
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x,p.y,4,0,Math.PI*2);
      ctx.fillStyle='#2fa845';
      ctx.fill();
      ctx.strokeStyle='#eaffea';
      ctx.lineWidth=1;
      ctx.stroke();
      ctx.fillStyle='#eaffea';
      ctx.font='bold 6px sans-serif';
      ctx.textAlign='center';
      ctx.fillText('G',p.x,p.y+2);
      ctx.restore();
    }
  }

  function setTierFuelCapacity(tierIndex,capacity){
    vehicleTiers[tierIndex].fuelCapacity=capacity;
    fuelStateByTier[tierIndex].fuel=Math.min(fuelStateByTier[tierIndex].fuel,capacity);
  }

  function setTierFuelEfficiency(tierIndex,efficiencyMultiplier){vehicleTiers[tierIndex].fuelEfficiency=efficiencyMultiplier;}
  function setTierEmergencyReserve(tierIndex,reserveFraction){vehicleTiers[tierIndex].emergencyReserveFraction=reserveFraction;}
  function setTierRefuelSpeed(tierIndex,speedMultiplier){vehicleTiers[tierIndex].refuelSpeedMultiplier=speedMultiplier;}

  function update(dt){
    consumeFuel(dt);
    updateStationProximity();
    resolveVehicleCollision();
    enforceOutOfFuel();
    if(refueling)tryFillTick(dt);
    updateFuelHUD();
    updateGasPanel();
  }

  return{
    update,
    getStationPositions,
    drawMinimapMarkers,
    resolveVehicleCollision,
    getFuelFraction:()=>currentState().fuel/Math.max(currentStats().fuelCapacity,.001),
    isOutOfFuel:()=>currentState().fuel<=0,
    setTierFuelCapacity,
    setTierFuelEfficiency,
    setTierEmergencyReserve,
    setTierRefuelSpeed
  };
}