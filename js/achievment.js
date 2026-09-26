const ACHIEVEMENT_DEFINITIONS=[
{id:'first-contact',name:'First Contact',description:'Complete your first tornado interception.',secret:false,condition:(event,ctx)=>event.type==='interception'&&ctx.lifetimeInterceptions>=1,reward:{reputation:100}},
{id:'storm-chaser',name:'Storm Chaser',description:'Reach 25 lifetime tornado interceptions.',secret:false,condition:(event,ctx)=>event.type==='interception'&&ctx.lifetimeInterceptions>=25,reward:{reputation:500}},
{id:'into-the-core',name:'Into the Core',description:'Deploy a probe that reaches the core of an EF5 tornado.',secret:false,condition:event=>event.type==='probe-core'&&event.className==='EF5',reward:{reputation:750}},
{id:'extreme-interceptor',name:'Extreme Interceptor',description:'Survive an EF4 encounter without vehicle destruction.',secret:false,condition:event=>event.type==='encounter-complete'&&event.className==='EF4'&&event.destroyed!==true,reward:{reputation:1000}},
{id:'no-turning-back',name:'No Turning Back',description:'Finish an encounter with more than 0% but less than 10% vehicle health.',secret:false,condition:event=>event.type==='encounter-complete'&&event.healthPercent>0&&event.healthPercent<10,reward:{reputation:650}},
{id:'devs-friends',name:"DEV'S FRIENDS",description:'A hidden developer recognition reward.',secret:true,condition:event=>event.type==='dev-grant',reward:{reputation:0,vehicle:'rainbow-neon-led-tornado-interceptor',nameplate:"DEV'S FRIENDS"}}
];
const PREFIX='stormChaserAchievements:v2:';
const clone=value=>JSON.parse(JSON.stringify(value));

function defaultState(){return{version:2,achievements:{},stats:{lifetimeInterceptions:0,probeDeployments:0,qualityData:0,tornadoCores:0,dangerousSurvivals:0,missionsCompleted:0,contractsCompleted:0,researchRecoveries:0,failedCriticalResearch:0,destroyedEquipment:0},secret:{devsFriendsRedeemed:false}};}
function injectStyles(){
  if(document.getElementById('stormAchievementStyles'))return;

  const style=document.createElement('style');
  style.id='stormAchievementStyles';

  style.textContent=`
    #stormAchievementButton{
      width:38px;
      height:38px;
      flex:none;
      padding:0;
      display:grid;
      place-items:center;
      border:1px solid rgba(255,215,80,.45);
      border-radius:9px;
      background:rgba(10,15,25,.8);
      color:#fff;
      font:700 18px/1 'Segoe UI',sans-serif;
      cursor:pointer;
      pointer-events:auto;
      backdrop-filter:blur(8px);
      box-shadow:0 6px 18px rgba(0,0,0,.25);
    }

    #stormAchievementButton:hover{
      background:rgba(45,40,25,.95);
    }

    #stormAchievementPanel{
      position:fixed;
      right:20px;
      top:70px;
      width:min(520px,calc(100vw - 40px));
      max-height:calc(100vh - 100px);
      overflow:auto;
      z-index:8999;
      padding:20px;
      border:1px solid rgba(255,255,255,.14);
      border-radius:18px;
      background:rgba(8,13,21,.97);
      color:#eef7ff;
      box-shadow:0 20px 60px rgba(0,0,0,.5);
      font-family:Inter,system-ui,sans-serif;
    }

    #stormAchievementPanel.hidden{
      display:none;
    }

    #stormAchievementPanel .achHeader{
      font-size:20px;
      font-weight:950;
      margin-bottom:14px;
    }

    #stormAchievementPanel .achItem{
      padding:13px;
      margin-bottom:10px;
      border:1px solid rgba(255,255,255,.1);
      border-radius:12px;
      background:rgba(255,255,255,.035);
    }

    #stormAchievementPanel .achItem.unlocked{
      border-color:rgba(255,215,80,.35);
    }

    #stormAchievementPanel .achName{
      font-weight:900;
      font-size:15px;
    }

    #stormAchievementPanel .achDesc{
      font-size:12px;
      opacity:.7;
      margin-top:4px;
      line-height:1.45;
    }

    #stormAchievementPanel .achMeta{
      font-size:11px;
      opacity:.55;
      margin-top:7px;
    }

    #stormAchievementNotification{
      position:fixed;
      right:22px;
      top:22px;
      z-index:10000;
      width:min(370px,calc(100vw - 44px));
      padding:15px 17px;
      border:1px solid rgba(255,215,80,.45);
      border-radius:14px;
      background:linear-gradient(135deg,rgba(18,22,31,.98),rgba(30,25,15,.98));
      color:#fff;
      box-shadow:0 15px 45px rgba(0,0,0,.5);
      transform:translateX(calc(100% + 30px));
      transition:transform .4s ease;
      font-family:Inter,system-ui,sans-serif;
    }

    #stormAchievementNotification.show{
      transform:translateX(0);
    }

    #stormAchievementNotification .achNotifTitle{
      font-size:11px;
      letter-spacing:1.5px;
      color:#ffd85c;
      font-weight:950;
    }

    #stormAchievementNotification .achNotifName{
      font-size:19px;
      font-weight:950;
      margin-top:3px;
    }

    #stormAchievementNotification .achNotifReward{
      font-size:11px;
      opacity:.65;
      margin-top:5px;
    }
  `;

  document.head.appendChild(style);
}
export function createAchievementSystem(options={}){const userId=String(options.userId||'local');const storageKey=`${PREFIX}${userId}`;const state=defaultState();let notifyTimer=null;
function persist(){try{localStorage.setItem(storageKey,JSON.stringify(state));}catch(error){console.warn('Achievement localStorage save failed:',error);}options.onChange?.(clone(state));}
function load(saved=null){let local=null;try{local=JSON.parse(localStorage.getItem(storageKey)||'null');}catch{}const remote=saved&&typeof saved==='object'?saved:{};const localState=local&&typeof local==='object'?local:{};state.version=2;state.achievements={...(remote.achievements||{}),...(localState.achievements||{})};state.stats={...state.stats,...(remote.stats||{}),...(localState.stats||{})};state.secret={...state.secret,...(remote.secret||{}),...(localState.secret||{})};persist();if(state.achievements?.['devs-friends']?.unlocked)options.onSecretVehicleUnlock?.('rainbow-neon-led-tornado-interceptor');renderPanel();return snapshot();}
function snapshot(){return clone(state);}
function isUnlocked(id){return!!state.achievements[id];}
function notify(title,name,reward=0,icon='🏆'){injectStyles();let el=document.getElementById('stormAchievementNotification');if(!el){el=document.createElement('div');el.id='stormAchievementNotification';document.body.appendChild(el);}el.innerHTML=`<div class="achNotifTitle">${icon} ${title}</div><div class="achNotifName">${name}</div><div class="achNotifReward">${reward>0?`+${reward.toLocaleString()} Reputation XP`:'Achievement unlocked'}</div>`;el.classList.remove('show');requestAnimationFrame(()=>el.classList.add('show'));clearTimeout(notifyTimer);notifyTimer=setTimeout(()=>el.classList.remove('show'),5000);}
function unlock(definition,event){if(isUnlocked(definition.id))return false;const unlockedAt=new Date().toISOString();state.achievements[definition.id]={unlocked:true,unlockedAt,unlockedSession:sessionStorage.getItem('stormChaserSessionId')||null,secret:definition.secret,reward:clone(definition.reward),eventType:event.type};if(definition.id==='devs-friends')state.secret.devsFriendsRedeemed=true;const reputationReward=Number(definition.reward?.reputation)||0;if(reputationReward>0)options.reputation?.addXP(reputationReward,`achievement: ${definition.name}`);if(definition.reward?.vehicle)options.onSecretVehicleUnlock?.(definition.reward.vehicle,definition);notify('ACHIEVEMENT UNLOCKED',definition.secret?"DEV'S FRIENDS":definition.name,reputationReward);options.onAchievementUnlock?.(definition,event,clone(state.achievements[definition.id]));persist();renderPanel();return true;}
function check(event){for(const definition of ACHIEVEMENT_DEFINITIONS){if(isUnlocked(definition.id))continue;try{if(definition.condition(event,state.stats))unlock(definition,event);}catch(error){console.warn(`Achievement condition failed: ${definition.id}`,error);}}}
function record(type,data={}){const event={type,...data};if(type==='interception')state.stats.lifetimeInterceptions+=1;if(type==='probe-deploy')state.stats.probeDeployments+=1;if(type==='quality-data')state.stats.qualityData+=1;if(type==='tornado-core'||type==='probe-core')state.stats.tornadoCores+=1;if(type==='dangerous-survival')state.stats.dangerousSurvivals+=1;if(type==='mission-complete')state.stats.missionsCompleted+=1;if(type==='contract-complete')state.stats.contractsCompleted+=1;if(type==='research-recovery')state.stats.researchRecoveries+=1;if(type==='failed-critical-research')state.stats.failedCriticalResearch+=1;if(type==='destroyed-equipment')state.stats.destroyedEquipment+=1;if(type==='encounter-complete'&&data.healthPercent>0&&data.healthPercent<10)event.healthPercent=data.healthPercent;check(event);persist();renderPanel();}
function renderPanel(){const panel=document.getElementById('stormAchievementPanel');if(!panel)return;const items=ACHIEVEMENT_DEFINITIONS.map(definition=>{const entry=state.achievements[definition.id];const unlocked=!!entry;const name=definition.secret&&!unlocked?'???':definition.name;const description=definition.secret&&!unlocked?'A hidden achievement.':definition.description;const date=entry?.unlockedAt?new Date(entry.unlockedAt).toLocaleString():'';const reward=Number(definition.reward?.reputation)||0;return`<div class="achItem ${unlocked?'unlocked':''}"><div class="achName">${unlocked?'🏆':'🔒'} ${name}</div><div class="achDesc">${description}</div>${reward>0?`<div class="achMeta">🎁 ${reward.toLocaleString()} Reputation XP</div>`:''}${unlocked?`<div class="achMeta">📅 ${date}${entry.unlockedSession?` · Session ${entry.unlockedSession}`:''}</div>`:'<div class="achMeta">LOCKED</div>'}</div>`;}).join('');panel.innerHTML=`<div class="achHeader">🏆 ACHIEVEMENTS</div>${items}`;}
function mountUI(){
  injectStyles();

  let button=document.getElementById('stormAchievementButton');

  if(!button){
    button=document.createElement('button');
    button.id='stormAchievementButton';
    button.textContent='🏆';

    const actionBar=document.getElementById('actionBar');

    if(actionBar){
      actionBar.appendChild(button);
    }else{
      document.body.appendChild(button);
    }
  }

  let panel=document.getElementById('stormAchievementPanel');

  if(!panel){
    panel=document.createElement('section');
    panel.id='stormAchievementPanel';
    panel.className='hidden';
    document.body.appendChild(panel);
  }

  button.onclick=()=>{
    panel.classList.toggle('hidden');
    if(!panel.classList.contains('hidden'))renderPanel();
  };

  renderPanel();
}
function update(){renderPanel();}
return{load,snapshot,isUnlocked,record,check,unlock,mountUI,renderPanel,notify,update};}