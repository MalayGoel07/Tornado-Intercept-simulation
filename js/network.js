import {io} from 'socket.io-client';
import {API_BASE_URL} from './api.js';

const SOCKET_URL=API_BASE_URL;
const SEND_HZ=15,SEND_INTERVAL=1/SEND_HZ,INTERP_SMOOTHING=10;

function parseTier(val){const t=parseInt(val,10);return isNaN(t)?0:t;}

export function createNetworkSystem({userId,authToken,vehicle,getVehicleTier,getVehicleHealth,getDeploymentState,getDeploymentProgress,getDevColorTime,getDevTagVisible,onProbeCorrection,onDeploymentIncome}){
  const remotePlayers=new Map(),remoteTornadoes=new Map(),remoteProbes=new Map(),remoteStormCells=new Map(),pendingProbeClaims=new Map();
  let remoteDevEvent={state:'idle',countdown:0,tornadoId:null},remoteWeather=null,socket=null,sendAccumulator=0,connected=false;
  const thunderQueue=[];

  function connect(){
    socket=io(SOCKET_URL,{auth:{token:authToken,userId},transports:['websocket']});
    socket.on('connect',()=>{connected=true});
    socket.on('disconnect',()=>{connected=false;remoteStormCells.clear()});
    socket.on('connect_error',err=>console.warn('Multiplayer connect failed:',err.message));
    socket.on('storm_cells',list=>{
      const t=performance.now();
      remoteStormCells.clear();
      if(!Array.isArray(list))return;
      for(const cell of list){
        if(cell&&cell.id!=null)remoteStormCells.set(cell.id,{...cell,t});
      }
    });

    socket.on('players',snapshot=>{
      const seenIds=new Set();
      for(const id in snapshot){
        const p=snapshot[id];
        if(id===userId)continue;
        seenIds.add(id);
        const safeTier=parseTier(p.vehicleTier??p.currentTierIndex);
        let entry=remotePlayers.get(id);
        if(!entry){
          entry={
            display:{x:p.x,y:p.y,z:p.z,heading:p.heading,velocity:Number(p.velocity)||0},
            target:{x:p.x,y:p.y,z:p.z,heading:p.heading,velocity:Number(p.velocity)||0},
            vehicleTier:safeTier,vehicleHealth:p.vehicleHealth,
            deploymentState:p.deploymentState,deploymentProgress:Number(p.deploymentProgress)||0,devColorTime:p.devColorTime??0,devTagVisible:!!p.devTagVisible
          };
          remotePlayers.set(id,entry);
        }
        entry.target.x=p.x;entry.target.y=p.y;entry.target.z=p.z;entry.target.heading=p.heading;
        entry.target.velocity=Number(p.velocity)||0;
        entry.vehicleTier=safeTier;entry.vehicleHealth=p.vehicleHealth;
        entry.deploymentState=p.deploymentState;
        entry.deploymentProgress=Number(p.deploymentProgress)||0;
        entry.devColorTime=p.devColorTime??0;
        entry.devTagVisible=!!p.devTagVisible;
      }
      for(const knownId of remotePlayers.keys())if(!seenIds.has(knownId))remotePlayers.delete(knownId);
    });

    socket.on('player-left',({userId:leftId})=>remotePlayers.delete(leftId));

    socket.on('tornadoes',snapshot=>{
      const seenIds=new Set();
      for(const id in snapshot){seenIds.add(id);remoteTornadoes.set(id,snapshot[id]);}
      for(const knownId of remoteTornadoes.keys())if(!seenIds.has(knownId))remoteTornadoes.delete(knownId);
    });

    socket.on('dev_event',event=>{
      remoteDevEvent={state:event?.state??'idle',countdown:Number(event?.countdown)||0,tornadoId:event?.tornadoId??null};
    });

    socket.on('dev_event_result',result=>{
      if(!result?.ok)console.warn('DEV event:',result?.message);
    });

    socket.on('probes',snapshot=>{
      const seenIds=new Set();
      for(const id in snapshot){
        const p=snapshot[id];
        if(p.owner===userId)continue;
        seenIds.add(id);remoteProbes.set(id,p);
      }
      for(const knownId of remoteProbes.keys())if(!seenIds.has(knownId))remoteProbes.delete(knownId);
    });

    socket.on('probe_credited',({id,awarded})=>{
      const claimed=pendingProbeClaims.get(id)??0;
      pendingProbeClaims.delete(id);
      const delta=awarded-claimed;
      if(delta!==0)onProbeCorrection?.(delta);
    });

    socket.on('deployment_income_credited',({amount})=>{
      if(Number.isSafeInteger(amount)&&amount>0)onDeploymentIncome?.(amount);
      else console.warn('Invalid deployment income received:',amount);
    });

    socket.on('weather',w=>{remoteWeather={...w,version:(remoteWeather?.version??0)+1};});
    socket.on('thunder',s=>{thunderQueue.push(s);if(thunderQueue.length>8)thunderQueue.shift();});
  }

  function triggerDevEvent(code){
    if(!connected||!socket)return false;
    socket.emit('dev_event_trigger',{code});
    return true;
  }

  function triggerDevTornado(tornadoClass){
    if(!connected||!socket)return false;
    socket.emit('dev_tornado_spawn',{tornadoClass});
    return true;
  }

  function update(dt){
    if(connected&&socket){
      sendAccumulator+=dt;
      if(sendAccumulator>=SEND_INTERVAL){
        sendAccumulator=0;
        socket.emit('state',{
          x:vehicle.position.x,y:vehicle.position.y,z:vehicle.position.z,
          heading:vehicle.heading,velocity:vehicle.velocity,
          vehicleTier:parseTier(typeof getVehicleTier==='function'?getVehicleTier():0),
          vehicleHealth:typeof getVehicleHealth==='function'?getVehicleHealth():100,
          deploymentState:typeof getDeploymentState==='function'?getDeploymentState():null,
          deploymentProgress:typeof getDeploymentProgress==='function'?getDeploymentProgress():0,
          devColorTime:typeof getDevColorTime==='function'?getDevColorTime():0,
          devTagVisible:typeof getDevTagVisible==='function'?getDevTagVisible():false
        });
      }
    }

    const smoothing=1-Math.exp(-INTERP_SMOOTHING*dt);
    for(const entry of remotePlayers.values()){
      entry.display.x+=(entry.target.x-entry.display.x)*smoothing;
      entry.display.y+=(entry.target.y-entry.display.y)*smoothing;
      entry.display.z+=(entry.target.z-entry.display.z)*smoothing;
      entry.display.velocity+=(entry.target.velocity-entry.display.velocity)*smoothing;
      let dh=entry.target.heading-entry.display.heading;
      while(dh>Math.PI)dh-=Math.PI*2;
      while(dh<-Math.PI)dh+=Math.PI*2;
      entry.display.heading+=dh*smoothing;
    }
  }

  function deployProbe(id,probeType,x,z){
    if(!connected||!socket)return;
    socket.emit('probe_deploy',{id,probeType,x,z});
  }

  function removeProbe(id){
    if(!connected||!socket||!id)return;
    socket.emit('probe_remove',{id});
  }

  function finishProbe(id,claimedReward){
    if(!id||!connected||!socket)return;
    const safeClaim=Number.isFinite(claimedReward)?claimedReward:0;
    pendingProbeClaims.set(id,safeClaim);
    socket.emit('probe_finish',{id,claimedReward:safeClaim});
  }

  function requestDeploymentIncome(){
    if(!connected||!socket)return;
    socket.emit('deployment_income_tick');
  }

  function isConnected(){return connected;}
  function disconnect(){if(socket)socket.disconnect();}
  function getRemoteWeather(){return remoteWeather;}
  function getStormCells(){return [...remoteStormCells.values()];}
  function drainThunder(){return thunderQueue.splice(0);}

  return {
    connect,disconnect,update,isConnected,remotePlayers,remoteTornadoes,remoteProbes,
    getRemoteDevEvent:()=>remoteDevEvent,getRemoteWeather,getStormCells,drainThunder,
    triggerDevEvent,triggerDevTornado,deployProbe,removeProbe,finishProbe,
    requestDeploymentIncome
  };
}
