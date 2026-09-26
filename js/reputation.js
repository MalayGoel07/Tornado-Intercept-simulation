export const REPUTATION_LEVELS=[{id:'rookie',name:'Rookie',threshold:0},{id:'observer',name:'Storm Observer',threshold:250},{id:'chaser',name:'Storm Chaser',threshold:750},{id:'advanced',name:'Advanced Chaser',threshold:1800},{id:'extreme',name:'Extreme Chaser',threshold:4000},{id:'elite',name:'Elite Interceptor',threshold:8000}];
export const REPUTATION_VALUES={interception:25,probeDeployment:10,qualityDataBase:15,qualityDataMax:90,dangerousSurvival:{EF4:150,EF5:250,EF6:400},efClass:{EF1:10,EF2:20,EF3:45,EF4:80,EF5:150,EF6:300},tornadoCore:120,missionComplete:100,contractComplete:150,researchRecovery:75,losses:{abandonedContract:-50,destroyedEquipment:-100,failedCriticalResearch:-200}};
export const REPUTATION_UNLOCKS=[{id:'vehicle.dow6',level:'observer',label:'Dow-6 vehicle'},{id:'probe.dot5',level:'observer',label:'Dot-5 probe'},{id:'vehicle.aiv',level:'advanced',label:'AIV vehicle'},{id:'probe.twistX',level:'advanced',label:'Twist-X probe'},{id:'research.advanced',level:'advanced',label:'Advanced research equipment'},{id:'vehicle.tiv',level:'extreme',label:'TIV vehicle'},{id:'probe.radar',level:'extreme',label:'Advanced radar probe'},{id:'contracts.extreme',level:'extreme',label:'Extreme contracts'},{id:'missions.special',level:'elite',label:'Special storm missions'},{id:'cosmetics.elite',level:'elite',label:'Elite interceptor cosmetics'}];
const PREFIX='stormChaserReputation:v2:';
const clone=value=>JSON.parse(JSON.stringify(value));

function defaultState(){
    return{version:2,xp:0,lifetime:{interceptions:0,probes:0,qualityData:0,dangerousSurvivals:0,tornadoCores:0}};
}
function injectStyles(){
    if(document.getElementById('stormReputationStyles'))return;
    const style=document.createElement('style');
    style.id='stormReputationStyles';
    style.textContent=
    `#stormReputationBox{
      width:190px;
      margin:0;
      padding:8px 10px;
      border:1px solid rgba(127,208,255,.28);
      border-radius:10px;
      background:rgba(8,14,24,.85);
      backdrop-filter:blur(8px);
      box-shadow:0 6px 20px rgba(0,0,0,.25);
      color:#eef7ff;
      font-family:Inter,system-ui,sans-serif;
    }
    
    #stormReputationBox .repKicker{font-size:11px;letter-spacing:2px;font-weight:900;color:#79c9ff}
    #stormReputationBox .repLevel{font-size:24px;font-weight:950;margin:4px 0 2px}
    #stormReputationBox .repXp{font-size:12px;opacity:.72;margin-bottom:9px}
    #stormReputationBox .repTrack{height:9px;border-radius:99px;background:rgba(255,255,255,.1);
    overflow:hidden}
    #stormReputationBox .repFill{height:100%;width:0;border-radius:99px;
    background:linear-gradient(90deg,#54b9ff,#9c7cff,#ff67c7);transition:width .35s ease}
    #stormReputationBox .repNext{font-size:11px;opacity:.65;margin-top:7px}`;
    document.head.appendChild(style);}
export function createReputationSystem(options={}){
    const userId=String(options.userId||'local');
    const storageKey=`${PREFIX}${userId}`;
    const state=defaultState();
    let saveTimer=null;
function persist(){
    try{
        localStorage.setItem(storageKey,JSON.stringify(state));}
    catch(error){
        console.warn('Reputation localStorage save failed:',error)
        ;}
    options.onChange?.(clone(state));}
function schedulePersist(){
    clearTimeout(saveTimer);saveTimer=setTimeout(persist,80);
}
function load(saved=null){
    let local=null;
    try{local=JSON.parse(localStorage.getItem(storageKey)||'null');}
    catch{}const remote=saved&&typeof saved==='object'?saved:{};
    const localState=local&&typeof local==='object'?local:{};
    state.version=2;
    state.xp=Math.max(0,Number(remote.xp??remote.reputation?.xp)||0,Number(localState.xp??localState.reputation?.xp)||0);
    state.lifetime={...state.lifetime,...(remote.lifetime||{}),...(localState.lifetime||{})};
    for(const key of Object.keys(state.lifetime))state.lifetime[key]=Math.max(Number(remote.lifetime?.[key])||0,Number(localState.lifetime?.[key])||0);
    state.xp=Math.max(0,Number(state.xp)||0);persist();updateUI();return snapshot();
}

function getLevel(){
    let current=REPUTATION_LEVELS[0];
    for(const level of REPUTATION_LEVELS)if(state.xp>=level.threshold)current=level;
    return current;
}
function getNextLevel(){
    const i=REPUTATION_LEVELS.findIndex(level=>level.id===getLevel().id);
    return REPUTATION_LEVELS[i+1]||null;
}
function getProgress(){
    const current=getLevel();
    const next=getNextLevel();
    if(!next)return{percent:100,current,next:null,currentIntoLevel:0,levelSpan:0};
    const span=next.threshold-current.threshold;
    const into=state.xp-current.threshold;
    return{percent:Math.max(0,Math.min(100,(into/span)*100)),current,next,currentIntoLevel:into,levelSpan:span};
}
function notify(title,subtitle,icon='⭐'){
    options.notify?.(title,subtitle,icon);
}
function addXP(amount,reason='progression'){
    const value=Math.round(Number(amount)||0);
    if(!value)return{amount:0,xp:state.xp,level:getLevel()};
    const before=getLevel().id;
    state.xp=Math.max(0,state.xp+value);
    const after=getLevel().id;
    schedulePersist();
    updateUI();
    if(before!==after){
        const level=getLevel();
        notify('REPUTATION RANK UP',`${level.name} · ${state.xp.toLocaleString()} XP`,'⭐');
        options.onLevelUp?.(level,snapshot());
    }
    options.onAward?.({amount:value,reason,xp:state.xp});
    return{amount:value,xp:state.xp,level:getLevel()};
    }
function record(type,data={}){
    switch(type){
        case'encounter-complete':state.lifetime.interceptions+=1;
        addXP(REPUTATION_VALUES.interception,'tornado interception');
        addXP(REPUTATION_VALUES.efClass[data.className]||0,`${data.className||'tornado'} class`);
        if((data.className==='EF4'||data.className==='EF5'||data.className==='EF6')&&!data.destroyed){
            state.lifetime.dangerousSurvivals+=1;
            addXP(REPUTATION_VALUES.dangerousSurvival[data.className]||0,'dangerous survival');
        }
        break;
        case'probe-deploy':state.lifetime.probes+=1;addXP(REPUTATION_VALUES.probeDeployment,'probe deployment');break;
        case'quality-data':
        {state.lifetime.qualityData+=1;const q=Math.max(0,Math.min(1,Number(data.quality)||0));
        addXP(REPUTATION_VALUES.qualityDataBase+q*REPUTATION_VALUES.qualityDataMax,'quality data');
        break;}
        case'tornado-core':state.lifetime.tornadoCores+=1;(REPUTATION_VALUES.tornadoCore,'tornado core');break;
        case'mission-complete':addXP(REPUTATION_VALUES.missionComplete,'mission complete');break;
        case'contract-complete':addXP(REPUTATION_VALUES.contractComplete,'contract complete');break;
        case'research-recovery':addXP(REPUTATION_VALUES.researchRecovery,'research recovery');break;
        case'abandoned-contract':addXP(REPUTATION_VALUES.losses.abandonedContract,'abandoned contract');break;
        case'destroyed-equipment':addXP(REPUTATION_VALUES.losses.destroyedEquipment,'destroyed equipment');break;
        case'failed-critical-research':addXP(REPUTATION_VALUES.losses.failedCriticalResearch,'failed critical research');break;
        case'dangerous-survival':state.lifetime.dangerousSurvivals+=1;addXP(REPUTATION_VALUES.dangerousSurvival[data.className]||0,'dangerous survival');break;
        default:break;}
        schedulePersist();
        updateUI();
    }

function isUnlocked(unlockId){
    const unlock=REPUTATION_UNLOCKS.find(item=>item.id===unlockId);
    if(!unlock)return false;
    const current=REPUTATION_LEVELS.findIndex(level=>level.id===getLevel().id);
    const required=REPUTATION_LEVELS.findIndex(level=>level.id===unlock.level);
    return current>=required;
}
function render(container=null){
    injectStyles();
    const host=container||document.getElementById('stormReputationBox')||document.createElement('section');
    if(!host.id)host.id='stormReputationBox';
    const p=getProgress();host.innerHTML=`<div class="repKicker">STORM CHASER REPUTATION</div><div class="repLevel">${p.current.name}</div><div class="repXp">${state.xp.toLocaleString()} XP${p.next?` · ${p.next.threshold.toLocaleString()} XP to ${p.next.name}`:' · MAX RANK'}</div><div class="repTrack"><div class="repFill" style="width:${p.percent}%"></div></div><div class="repNext">${p.next?`${Math.round(p.percent)}% through this rank`:'Elite Interceptor reached'}</div>`;
    if(!container&&!host.parentNode){
      const topBarRight=document.getElementById('topBarRight');
      if(topBarRight)topBarRight.appendChild(host);
      else document.body.appendChild(host);
    }
}
function updateUI(){
    const host=document.getElementById('stormReputationBox');
    if(host)render(host);}
function snapshot(){return clone(state);}
function getXP(){return state.xp;}
return{load,persist,snapshot,getXP,getLevel,getNextLevel,getProgress,addXP,record,isUnlocked,render,updateUI};}