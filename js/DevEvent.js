import * as THREE from 'three';
import { setDevVehicleAccess as updateDevVehicleAccess } from './api.js';
import { addDevTag, applyDevInterceptorRainbow, buildDevInterceptor, deployDevArmor, getDevColorTime, updateDevInterceptorRainbow } from './vehicles/Div.js';
export { addDevTag, applyDevInterceptorRainbow, buildDevInterceptor, deployDevArmor, getDevColorTime, updateDevInterceptorRainbow };

export const DEV_UID_ALLOWLIST = ['MG-DEV-07'];
let currentUid = new URLSearchParams(window.location.search).get('uid') || '';
let currentDevVehicleAccess = false;

export function getLocalUid() { return currentUid; }
export function setDevVehicleAccess(enabled) { currentDevVehicleAccess = !!enabled; }
export async function grantDevVehicleToUid(uid) { if (!uid) return; const result = await updateDevVehicleAccess(uid, true); if (uid === currentUid) currentDevVehicleAccess = true; return result; }
export async function revokeDevVehicleFromUid(uid) { if (!uid) return; const result = await updateDevVehicleAccess(uid, false); if (uid === currentUid) currentDevVehicleAccess = false; return result; }
export function hasDevVehicleAccess(uid = getLocalUid()) { return DEV_UID_ALLOWLIST.includes(uid) || (uid === currentUid && currentDevVehicleAccess); }

export const DEV_VEHICLE_TIER = {
  name: 'Developer Interceptor',
  devOnly: true,
  cost: 0,
  speed: 100,
  acceleration: 50,
  coast: 10,        // explicit, because weight below no longer feeds the coast fallback
  maxHealth: 200,
  weight: 20,       // twice the TIV's mass, with matching plated armor
  resistance: 400,  // twice the TIV's tornado resistance
  turn: 2.5,
  radarRange: 2500,
  probeCapacity: 5,
  color: 0xff2ea6,
  fuelCapacity: 20000,
  fuelConsumption: 1,
  fuelPricePerUnit: 1,
  refuelSpeedMultiplier: 1,
};

export function buildEF6Class(devTierIndex = 7) {
  const damageByTier = [100, 90, 55, 40, 20, 30, 60, 8, 28, 48, 70, 32];
  const nearbyDamageByTier = [50, 30, 22, 15, 8, 12, 25, 3, 14, 24, 25, 12];
  const coreDecelerationByTier = [45, 32, 26, 20, 10, 15, 26, 4, 8, 22, 28, 16];
  const repelByTier = [420, 340, 290, 240, 170, 205, 200, 680, 110, 160, 320, 192];
  damageByTier[devTierIndex] = 8;
  nearbyDamageByTier[devTierIndex] = 3;
  coreDecelerationByTier[devTierIndex] = 4;
  repelByTier[devTierIndex] = 680;
  return { name: 'EF6', displayName: 'High EF5', isDevEvent: true, chance: 0, size: 7.2, reward: 25000, repel: 260, repelByTier, damageByTier, nearbyDamageByTier, coreDecelerationByTier, coreRepel: 1400 };
}
const DEFAULT_TRIGGER_CODE = 'DEVSTORM-EF6-9X4Q';

const COUNTDOWN_SECONDS = 25;

const EVENT_LIFECYCLE = {
  formDuration: 6,
  touchdownDuration: 4,
  matureDuration: 360,
  weakenDuration: 8,
  liftDuration: 8,
  dissipateDuration: 5,
};


export function createDevEventSystem(deps) {

  const {
    scene,
    cloudLayer,
    setRain,

    audioBasePath = '../audio/',
    triggerCode = DEFAULT_TRIGGER_CODE,

    // Server-authoritative DEV event state.
    getRemoteDevEvent,
  } = deps;


  let state = 'idle';
  let countdownRemaining = 0;

  let ef6 = null;

  let sirenTicker = 0;
  let glitchFlickerTimer = 0;


  const audio = {
    alarm: safeAudio(
      audioBasePath + 'dev_event_alarm.wav',
      {
        loop: true,
        volume: 0.55,
      }
    ),

    radio: safeAudio(
      audioBasePath + 'dev_event_radio.wav',
      {
        volume: 0.7,
      }
    ),

    music: safeAudio(
      audioBasePath + 'dev_event_music.mp3',
      {
        loop: true,
        volume: 0.05,
      }
    ),
  };


  function safeAudio(src, opts = {}) {

    try {

      const a = new Audio(src);

      if (opts.loop) {
        a.loop = true;
      }

      a.volume = opts.volume ?? 1;

      return a;

    } catch (err) {

      return {
        play: () => Promise.resolve(),
        pause() {},
        currentTime: 0,
      };

    }
  }


  function playSafe(a) {

    try {
      a.play().catch(() => {});
    } catch (err) {}
  }


  function stopSafe(a) {

    try {
      a.pause();
      a.currentTime = 0;
    } catch (err) {}

  }


  // ------------------------------------------------------------
  // BANNER
  // ------------------------------------------------------------

  const banner = document.createElement('div');

  banner.id = 'devEventBanner';

  banner.style.cssText = `
    position:fixed;
    top:0;
    left:0;
    right:0;
    z-index:20000;
    text-align:center;
    padding:18px 10px;
    font-family:'Courier New',monospace;
    font-weight:900;
    letter-spacing:2px;
    color:#ff2e3a;
    background:rgba(10,0,2,0.82);
    text-shadow:0 0 12px rgba(255,40,40,0.9);
    border-bottom:3px solid #ff2e3a;
    display:none;
    pointer-events:none;
  `;

  document.body.appendChild(banner);


  // ------------------------------------------------------------
  // RADAR GLITCH
  // ------------------------------------------------------------

  const glitchOverlay = document.createElement('div');

  glitchOverlay.id = 'devEventRadarGlitch';

  glitchOverlay.style.cssText = `
    position:fixed;
    inset:0;
    z-index:19000;
    pointer-events:none;
    display:none;
    background:
      repeating-linear-gradient(
        0deg,
        rgba(255,0,30,0.05) 0px,
        rgba(255,0,30,0.05) 2px,
        transparent 2px,
        transparent 4px
      ),
      radial-gradient(
        ellipse at center,
        rgba(120,0,10,0.12),
        rgba(0,0,0,0.35) 80%
      );
    mix-blend-mode:screen;
  `;

  document.body.appendChild(glitchOverlay);


  function setBanner(text, sub = '') {

    banner.innerHTML = `
      <div style="font-size:26px;">
        ${text}
      </div>

      ${
        sub
          ? `
            <div
              style="
                font-size:14px;
                margin-top:6px;
                color:#ffb3b3;
                letter-spacing:1px;
              "
            >
              ${sub}
            </div>
          `
          : ''
      }
    `;
  }


  function showBanner() {
    banner.style.display = 'block';
  }


  function hideBanner() {
    banner.style.display = 'none';
  }


  // ------------------------------------------------------------
  // SERVER STATE
  // ------------------------------------------------------------

  function getServerDevEvent() {

    if (typeof getRemoteDevEvent !== 'function') {
      return {
        state: 'idle',
        countdown: 0,
        tornadoId: null,
      };
    }

    const event = getRemoteDevEvent();

    if (!event) {
      return {
        state: 'idle',
        countdown: 0,
        tornadoId: null,
      };
    }

    return {
      state: event.state ?? 'idle',
      countdown: Number(event.countdown) || 0,
      tornadoId: event.tornadoId ?? null,
    };
  }


  // ------------------------------------------------------------
  // LEGACY CODE HANDLER
  // ------------------------------------------------------------
  //
  // IMPORTANT:
  // This no longer starts the event locally.
  //
  // The actual trigger is now:
  //
  // redeemCode()
  //      ↓
  // networkSystem.triggerDevEvent(code)
  //      ↓
  // server
  //
  // Keeping this function prevents old callers from accidentally
  // creating a client-only EF6.
  // ------------------------------------------------------------

  function tryHandleCode(rawCode) {

    const code = (
      rawCode || ''
    )
      .trim()
      .toUpperCase();

    if (!code) {
      return {
        handled: false,
      };
    }

    if (code !== triggerCode) {
      return {
        handled: false,
      };
    }

    return {
      handled: true,
      ok: false,
      message:
        'DEV event must be triggered through the multiplayer server.',
    };
  }


  // ------------------------------------------------------------
  // SERVER STATE → PRESENTATION
  // ------------------------------------------------------------

  function syncPresentationFromServer() {

    const serverEvent =
      getServerDevEvent();

    const nextState =
      serverEvent.state;

    const previousState =
      state;


    countdownRemaining =
      Math.max(
        0,
        serverEvent.countdown
      );


    // ----------------------------------------------------------
    // IDLE
    // ----------------------------------------------------------

    if (nextState === 'idle') {

      if (
        previousState !== 'idle'
      ) {
        resolveEvent();
      }

      return;
    }


    // ----------------------------------------------------------
    // COUNTDOWN
    // ----------------------------------------------------------

    if (
      nextState === 'countdown'
    ) {

      if (
        previousState !== 'countdown'
      ) {

        state = 'countdown';

        sirenTicker = 0;

        setBanner(
          '⚠ EXTREME WEATHER EVENT INBOUND ⚠',
          `LARGE TORNADO DETECTED — T-MINUS ${Math.max(
            0,
            Math.ceil(countdownRemaining)
          )}s`
        );

        showBanner();

        playSafe(audio.alarm);
      }

      return;
    }


    // ----------------------------------------------------------
    // ACTIVE
    // ----------------------------------------------------------

    if (
      nextState === 'active'
    ) {

      if (
        previousState !== 'active'
      ) {

        state = 'active';

        stopSafe(audio.alarm);

        setBanner(
          '⚠ HIGH EF5 TORNADO ACTIVE ⚠',
          'EXTREME DANGER — SEEK ARMORED SHELTER'
        );

        showBanner();

        playSafe(audio.radio);
        playSafe(audio.music);

        glitchOverlay.style.display =
          'block';

        setRain(true);
      }

      return;
    }


    // Unknown server state.
    state = 'idle';
  }


  // ------------------------------------------------------------
  // UPDATE
  // ------------------------------------------------------------

  function update(dt) {

    syncPresentationFromServer();


    // ----------------------------------------------------------
    // COUNTDOWN PRESENTATION
    // ----------------------------------------------------------

    if (
      state === 'countdown'
    ) {

      sirenTicker += dt;

      const secs =
        Math.max(
          0,
          Math.ceil(
            countdownRemaining
          )
        );


      setBanner(
        '⚠ EXTREME WEATHER EVENT INBOUND ⚠',
        `DANGEROUS TORNADO DETECTED — T-MINUS ${secs}s`
      );


      if (
        sirenTicker > 0.4
      ) {

        sirenTicker = 0;

        banner.style.opacity =
          banner.style.opacity === '0.4'
            ? '1'
            : '0.4';
      }

      return;
    }


    // ----------------------------------------------------------
    // ACTIVE PRESENTATION
    // ----------------------------------------------------------

    if (
      state === 'active'
    ) {

      glitchFlickerTimer += dt;

      const flicker =
        0.35
        + 0.25
        * Math.abs(
          Math.sin(
            glitchFlickerTimer * 3
          )
        );

      glitchOverlay.style.opacity =
        String(flicker);

      return;
    }
  }


  // ------------------------------------------------------------
  // WEATHER OVERRIDE
  // ------------------------------------------------------------

  const _fogTarget = new THREE.Color(0x05070d);
let _cloudMats = null;
function applyWeatherOverride() {
  if (state !== 'active' && state !== 'countdown') return;
  if (cloudLayer) {
    if (!_cloudMats) {
      _cloudMats = new Set();
      cloudLayer.traverse(o => { if (o.material && o.material.opacity !== undefined) _cloudMats.add(o.material); });
    }
    for (const m of _cloudMats) {
      m.userData.__devBaseOpacity = m.userData.__devBaseOpacity ?? m.opacity;
      m.opacity = Math.min(1, m.userData.__devBaseOpacity * 1.9);
    }
  }
  if (scene.fog) {
    scene.fog.color.lerp(_fogTarget, 0.6);
    scene.fog.near = Math.min(scene.fog.near, 32);
    scene.fog.far = Math.min(scene.fog.far, 150);
  }
}


  function clearWeatherOverride() {

    if (!cloudLayer) {
      return;
    }


    for (
      const cloud
      of cloudLayer.children
    ) {

      cloud.traverse(
        (obj) => {

          if (
            obj.material
            &&
            obj.material.userData
            &&
            obj.material.userData.__devBaseOpacity !== undefined
          ) {

            obj.material.opacity =
              obj.material.userData.__devBaseOpacity;
          }

        }
      );
    }
  }


  // ------------------------------------------------------------
  // MINIMAP ERROR
  // ------------------------------------------------------------

  function renderMinimapError(
    ctx,
    width,
    height
  ) {

    if (
      state !== 'active'
    ) {
      return;
    }


    ctx.save();

    ctx.fillStyle =
      'rgba(20,0,0,0.55)';

    ctx.fillRect(
      0,
      0,
      width,
      height
    );


    for (
      let y = 0;
      y < height;
      y += 3
    ) {

      ctx.fillStyle =
        Math.random() < 0.5
          ? 'rgba(255,60,60,0.12)'
          : 'rgba(255,255,255,0.04)';

      ctx.fillRect(
        0,
        y,
        width,
        1
      );
    }

    ctx.fillStyle = '#ff3b3b';
    ctx.font ='bold 11px monospace';
    ctx.textAlign ='center';
    ctx.fillText(
      'SIGNAL LOST',
      width / 2,
      height / 2 - 6
    );
    ctx.font ='9px monospace';
    ctx.fillText(
      'RADAR OVERLOAD',
      width / 2,
      height / 2 + 8
    );

    ctx.restore();
  }


  // ------------------------------------------------------------
  // EVENT RESOLUTION
  // ------------------------------------------------------------

  function resolveEvent() {
    state = 'idle';
    countdownRemaining = 0;
    ef6 = null;
    hideBanner();
    banner.style.opacity = '1';
    glitchOverlay.style.display ='none';
    glitchOverlay.style.opacity ='1';
    stopSafe(audio.alarm);
    stopSafe(audio.radio);
    stopSafe(audio.music);
    setRain(false);
    clearWeatherOverride();
  }


  function isActive() {
    return ( state === 'active'||state === 'countdown');
  }

  function isSuppressingNormalSpawns() {
    return state !== 'idle';
  }
  function getState() {
    return state;
  }
  function getEF6Tornado() {
    return ef6;
  }
  function getCountdownRemaining() {
    return countdownRemaining;
  }
  function spawnManualTornado(tornadoClass) {
    return null;
  }


  function triggerEF6() {
    return {
      ok: false,
      message:
        'High EF5 events are server-authoritative.',
    };
  }


  return {
    tryHandleCode,
    triggerEF6,
    update,
    spawnManualTornado,
    isActive,
    isSuppressingNormalSpawns,
    applyWeatherOverride,
    clearWeatherOverride,
    renderMinimapError,
    getState,
    getEF6Tornado,
    getCountdownRemaining,
    EF6_CLASS: buildEF6Class(7),
  };
}
