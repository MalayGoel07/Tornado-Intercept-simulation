// hud.js - storm-chaser cab instrument HUD (v2: weathered-steel truck dash).
// Self-contained: injects its own CSS + markup, builds its own procedural textures, removes the
// old HUD elements that share these ids, and drives the lit/warning states.
// Add as the FIRST import in main.js:   import './hud.js';
// Needs native CSS nesting (Chrome 112+, Safari 16.5+, Firefox 117+).
//
// Realism approach is borrowed from industrial.js: every surface is a canvas-generated texture
// (seeded, so it looks the same every load) layered under the same palette the yard uses:
// galvanised #b2b9be, safety yellow #e0b62d, hydrant red #a8231f, dark steel #23282c, panel blue #274f7a.
//   paint  : brushed, scuffed dark steel          (like corrTex)
//   grime  : rust + soot streaks running down     (like the rust streaks in corrTex)
//   tread  : diamond-plate for the dash lip
//   glass  : scratches, dust, smudges on lenses   (like labTex glass materials)
// Stencil lettering + inset-border sign plates follow signTex().

const FONT_URL = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Barlow:wght@400;500;600&family=Saira+Stencil+One&display=swap';
const mobileMQ = window.matchMedia?.('(pointer: coarse)');
const detectMobile = () => Boolean(
  mobileMQ?.matches ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) <= 1024)
);
let MOBILE = detectMobile();
document.documentElement.classList.toggle('is-mobile', MOBILE);
const CSS = String.raw`
#stormHud {
  --steel-800: #1d2327; --galv: #b2b9be; --paper: #e8e5d8; --yellow: #e0b62d; --red: #a8231f;
  --alarm: #ff4a3a; --amber: #ffb52e; --phos: #4dff88; --lcd-bg: #0b0e0c;
  --bar-w: 210px; --g: 210px; --map: 240px;
  --safe-t: env(safe-area-inset-top, 0px); --safe-b: env(safe-area-inset-bottom, 0px);
  --safe-l: env(safe-area-inset-left, 0px); --safe-r: env(safe-area-inset-right, 0px);
  --stencil: 'Saira Stencil One', 'Barlow Condensed', 'Arial Narrow', sans-serif;
  --hazard: repeating-linear-gradient(-45deg, #15130c 0 5px, #e0b62d 5px 10px);
  --bolt: radial-gradient(circle at 36% 32%, #eef1f2 0 10%, #9aa3a9 28%, #4a5258 58%, #0a0c0d 76%, transparent 80%);
  /* --tex-paint / --tex-grime / --tex-tread / --tex-glass are set from JS */

  .hidden { display: none !important; }
  &.no-dev #devSidebar, &.no-dev #devSidebarTab { display: none !important; }
  & :focus-visible { outline: 2px solid var(--yellow); outline-offset: 2px; }

  #hudLayer {
    position: fixed; inset: 0; z-index: 10; pointer-events: none;
    font-family: 'Barlow', 'Segoe UI', Arial, sans-serif; color: var(--paper);
    user-select: none; -webkit-user-select: none;
  }
  & button, & #joystick, & .dev-tab, & #devSidebar { pointer-events: auto; }

  /* ---------- painted steel panel: bolts + brushed paint + grime ---------- */
  .plate {
    position: relative; padding: 10px 14px; border-radius: 4px; border: 1px solid #050707;
    background:
      var(--bolt) left 5px top 5px / 8px 8px no-repeat,
      var(--bolt) right 5px top 5px / 8px 8px no-repeat,
      var(--bolt) left 5px bottom 5px / 8px 8px no-repeat,
      var(--bolt) right 5px bottom 5px / 8px 8px no-repeat,
      var(--tex-paint, none) 0 0 / 256px 256px,
      linear-gradient(180deg, #38434a 0%, #232c31 50%, #181e21 100%);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.16), inset 0 0 0 1px rgba(255,255,255,.04), inset 0 -3px 6px rgba(0,0,0,.55), 0 10px 20px rgba(0,0,0,.55), 0 1px 2px rgba(0,0,0,.85);
  }
  .plate::after {
    content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
    background: var(--tex-grime, none) 0 0 / 256px 256px; opacity: .75;
  }
  .legend {
    font: 600 12px/1.1 'Barlow Condensed', 'Arial Narrow', sans-serif; letter-spacing: .05em; color: #c3c8c4;
    text-shadow: 0 1px 0 rgba(0,0,0,.85), 0 -1px 0 rgba(255,255,255,.06); white-space: nowrap;
  }
  /* LCD / VFD window: recessed, scan-lined, with a glass sheen */
  .lcd {
    position: relative; display: inline-flex; align-items: baseline; gap: 2px; min-width: 34px; justify-content: flex-end;
    padding: 2px 8px 1px; border-radius: 3px; border: 1px solid #000;
    background: linear-gradient(180deg, rgba(255,255,255,.08), transparent 42%), var(--lcd-bg);
    color: var(--amber); font: 600 21px/1.15 'Barlow Condensed', 'Arial Narrow', sans-serif;
    font-variant-numeric: tabular-nums; text-shadow: 0 0 7px rgba(255,181,46,.6);
    box-shadow: inset 0 2px 6px #000, inset 0 0 0 1px rgba(0,0,0,.8), 0 1px 0 rgba(255,255,255,.14), 0 0 0 2px #1a2024;
  }
  .lcd::after {
    content: ''; position: absolute; inset: 0; border-radius: 2px; pointer-events: none;
    background: repeating-linear-gradient(0deg, rgba(0,0,0,.2) 0 1px, transparent 1px 3px), linear-gradient(160deg, rgba(255,255,255,.12), transparent 38%);
  }
  .lcd small { font-size: 12px; opacity: .75; margin-left: 2px; }

  /* ---------- top left ---------- */
  .hud-tl { position: absolute; top: calc(12px + var(--safe-t)); left: calc(12px + var(--safe-l)); display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
  .rocker {
    width: 38px; height: 38px; border-radius: 4px; cursor: pointer; font: 700 20px/1 'Barlow Condensed', sans-serif; color: var(--paper);
    border: 1px solid #060808; background: var(--tex-paint, none) 0 0 / 256px 256px, linear-gradient(180deg, #424d54, #1d2327);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.22), inset 0 -2px 3px rgba(0,0,0,.5), 0 3px 8px rgba(0,0,0,.6);
  }
  .rocker:active { transform: translateY(1px); box-shadow: inset 0 2px 5px rgba(0,0,0,.7); }
  .id-plate { display: flex; flex-direction: column; gap: 7px; min-width: 176px; padding-top: 14px; }
  .stamp {
    position: absolute; top: -1px; left: 12px; transform: translateY(-50%); padding: 3px 10px 3px; z-index: 2;
    font: 400 12px/1.1 var(--stencil); letter-spacing: .08em; color: #17140a; background: var(--yellow);
    outline: 1px solid #17140a; outline-offset: -3px; border: 1px solid #5a4710; border-radius: 2px;
    box-shadow: 0 2px 4px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.4);
  }
  .clock-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .rail { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; }
  #hudMenu {
    position: static !important;
    top: auto !important; left: auto !important; right: auto !important;
    width: auto !important;
    margin: 0 !important;
    transform: translateY(-10px) !important;
  }
  .rail-btn {
    position: relative; display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 10px; cursor: pointer; text-align: left;
    color: var(--paper); font: 600 14px/1 'Barlow Condensed', sans-serif; letter-spacing: .03em;
    border: 1px solid #070909; border-radius: 3px; background: linear-gradient(180deg, #3d484f, #232b30);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.18), inset 0 -2px 3px rgba(0,0,0,.4), 0 2px 3px rgba(0,0,0,.6);
  }
  .rail-btn:hover { background: linear-gradient(180deg, #48555d, #2a343a); color: #fff3cf; }
  .rail-btn:active { transform: translateY(1px); box-shadow: inset 0 2px 4px rgba(0,0,0,.7); }
  .rail-btn .actionGlyph { display: grid; place-items: center; width: 22px; height: 22px; color: var(--galv); }
  .rail-btn:hover .actionGlyph { color: var(--amber); }
  .rail-btn svg { display: block; }
  #settingsPanel { display:flex; flex-direction:column; gap:10px; min-width:210px; max-height:calc(100dvh - 180px); overflow-y:auto; padding:12px; pointer-events:auto; }
  #settingsPanel.hidden { display:none; }
  #settingsPanel label { display:flex; align-items:center; justify-content:space-between; gap:12px; font:500 13px 'Barlow Condensed',sans-serif; }
  #settingsPanel input[type="range"] { width:100%; height:16px; background:transparent; accent-color:#ffb52e; -webkit-appearance:none; appearance:none; }
  #settingsPanel input[type="range"]::-webkit-slider-runnable-track { height:5px; border-radius:3px; background:linear-gradient(180deg,#050607,#11161a); box-shadow:inset 0 1px 2px #000, 0 1px 0 rgba(255,255,255,.1); }
  #settingsPanel input[type="range"]::-moz-range-track { height:5px; border-radius:3px; background:linear-gradient(180deg,#050607,#11161a); box-shadow:inset 0 1px 2px #000, 0 1px 0 rgba(255,255,255,.1); }
  #settingsPanel input[type="range"]::-webkit-slider-thumb { -webkit-appearance:none; width:12px; height:18px; margin-top:-7px; border-radius:2px; border:1px solid #060808; background:linear-gradient(90deg,#8b949a,#e6eaec 45%,#6c757b); box-shadow:0 2px 3px rgba(0,0,0,.7); }
  #settingsPanel input[type="range"]::-moz-range-thumb { width:10px; height:16px; border-radius:2px; border:1px solid #060808; background:linear-gradient(90deg,#8b949a,#e6eaec 45%,#6c757b); box-shadow:0 2px 3px rgba(0,0,0,.7); }
  #settingsPanel select { width:100%; padding:6px 8px; color:var(--paper); background:#151d21; border:1px solid #566168; border-radius:3px; font:500 13px 'Barlow Condensed',sans-serif; }
  #settingsPanel .setting-row { display:flex; flex-direction:column; gap:5px; }
  #deleteAccountButton {
    padding:7px 9px; border:1px solid #2a0b09; border-radius:3px; color:#fff; cursor:pointer; font:600 13px 'Barlow Condensed',sans-serif;
    background: repeating-linear-gradient(-45deg, rgba(0,0,0,.28) 0 6px, transparent 6px 12px), linear-gradient(180deg, #7a2a24, #4d1c18);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.2);
  }

  /* ---------- annunciator: backlit lenses ---------- */
  .hud-tc { position: absolute; top: calc(12px + var(--safe-t)); left: 50%; transform: translateX(-50%) scale(.8); transform-origin: top center; display: flex; gap: 6px; padding: 9px 12px; }
  .tile {
    --c: #888; position: relative; width: 52px; height: 46px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    border-radius: 3px; border: 2px solid #0a0d0e; outline: 1px solid rgba(255,255,255,.1);
    background: linear-gradient(180deg, color-mix(in srgb, var(--c) 10%, #07090a), color-mix(in srgb, var(--c) 16%, #101416));
    box-shadow: inset 0 3px 7px #000, 0 1px 0 rgba(255,255,255,.12);
    color: color-mix(in srgb, var(--c) 40%, #3a4146); transition: background .2s, color .2s, box-shadow .2s;
  }
  .tile::after {
    content: ''; position: absolute; inset: 0; border-radius: 1px; pointer-events: none; opacity: .35; transition: opacity .2s;
    background: radial-gradient(circle, rgba(255,255,255,.35) 0 .7px, transparent 1.2px) 0 0 / 4px 4px, linear-gradient(155deg, rgba(255,255,255,.25), transparent 42%);
  }
  .tile-name { font: 600 12px/1 'Barlow Condensed', sans-serif; letter-spacing: .04em; }
  .tile b { font: 700 19px/1 'Barlow Condensed', sans-serif; font-variant-numeric: tabular-nums; }
  .tile.lit {
    color: #120d06; background: linear-gradient(180deg, color-mix(in srgb, var(--c) 78%, #fff), var(--c) 60%, color-mix(in srgb, var(--c) 80%, #000));
    box-shadow: inset 0 0 0 1px rgba(0,0,0,.35), inset 0 0 12px rgba(255,255,255,.25), 0 0 16px var(--c), 0 0 3px var(--c);
  }
  .tile.lit::after { opacity: .8; }
  .tile.lit.warn { animation: stormHudLamp 1s steps(2, jump-none) infinite; }
  .tile-total { width: 62px; margin-right: 6px; --c: #8a9298; }
  .tile-total.lit { --c: var(--amber); }

  /* ---------- radar scope: machined bezel, CRT glass, sweep ---------- */
  .hud-tr { position: absolute; top: calc(12px + var(--safe-t)); right: calc(12px + var(--safe-r)); transform: scale(.8); transform-origin: top right; display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .map-bezel {
    position: relative; width: calc(var(--map) + 30px); height: calc(var(--map) + 30px); padding: 15px; border-radius: 50%; cursor: pointer; pointer-events: auto;
    background:
      radial-gradient(circle at 50% 50%, transparent 0 calc(50% - 7px), rgba(0,0,0,.7) calc(50% - 6px) calc(50% - 4px), transparent calc(50% - 3px)),
      conic-gradient(from 30deg, #8b949a, #e6eaec, #6c757b, #cfd4d7, #5d666c, #dfe3e5, #8b949a);
    box-shadow: 0 10px 22px rgba(0,0,0,.65), inset 0 0 0 2px rgba(0,0,0,.55), inset 0 3px 3px rgba(255,255,255,.3);
  }
  .bezel-scale { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .map-well { position: relative; width: 100%; height: 100%; border-radius: 50%; overflow: hidden; box-shadow: inset 0 0 0 3px #0a0c0d, inset 0 6px 14px rgba(0,0,0,.8); background: #0f1a16; }
  .map-well canvas { display: block; width: 100%; height: 100%; }
  .map-well::before {
    content: ''; position: absolute; inset: 0; border-radius: 50%; z-index: 1; pointer-events: none; mix-blend-mode: screen;
    background: conic-gradient(from 0deg, rgba(77,255,136,0) 0deg, rgba(77,255,136,0) 292deg, rgba(77,255,136,.14) 350deg, rgba(130,255,175,.32) 360deg);
    animation: stormHudSweep 4.5s linear infinite;
  }
  .map-well::after {
    content: ''; position: absolute; inset: 0; border-radius: 50%; z-index: 2; pointer-events: none;
    background:
      linear-gradient(155deg, rgba(255,255,255,.15) 0%, transparent 34%),
      repeating-linear-gradient(0deg, rgba(0,0,0,.16) 0 1px, transparent 1px 3px),
      repeating-radial-gradient(circle closest-side at 50% 50%, transparent 0 calc(33.33% - 1px), rgba(77,255,136,.22) calc(33.33% - 1px) 33.33%),
      linear-gradient(90deg, transparent calc(50% - .5px), rgba(77,255,136,.14) calc(50% - .5px) calc(50% + .5px), transparent calc(50% + .5px)),
      linear-gradient(0deg, transparent calc(50% - .5px), rgba(77,255,136,.14) calc(50% - .5px) calc(50% + .5px), transparent calc(50% + .5px)),
      radial-gradient(circle, transparent 60%, rgba(0,0,0,.55) 100%),
      var(--tex-glass, none) 0 0 / 256px 256px;
  }
  .map-lubber {
    position: absolute; top: 2px; left: 50%; width: 0; height: 0; transform: translateX(-50%); z-index: 2;
    border-left: 7px solid transparent; border-right: 7px solid transparent; border-top: 12px solid var(--yellow); filter: drop-shadow(0 1px 1px rgba(0,0,0,.8));
  }
  .map-readout { display: flex; gap: 14px; padding: 8px 14px; }
  .ro { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }

  /* ---------- instrument cluster ---------- */
  .hud-bc { position: absolute; bottom: calc(14px + var(--safe-b)); left: 50%; transform: translateX(-50%) scale(.7); transform-origin: bottom center; display: flex; align-items: flex-end; gap: 18px; padding: 14px 20px; }
  .tread-lip {
    position: absolute; left: 6px; right: 6px; bottom: -9px; height: 9px; pointer-events: none; border: 1px solid #060808; border-top: 0; border-radius: 0 0 4px 4px;
    background: var(--tex-tread, none) 0 0 / 32px 32px; background-color: #3d464c;
    box-shadow: inset 0 1px 0 rgba(255,255,255,.28), 0 4px 6px rgba(0,0,0,.6);
  }
  .dash-side { display: flex; flex-direction: column; gap: 12px; width: var(--bar-w); padding-bottom: 6px; }
  .meter { display: flex; flex-direction: column; gap: 5px; }
  .meter-head { display: flex; align-items: center; justify-content: space-between; min-height: 26px; }
  .track { position: relative; height: 16px; border-radius: 3px; overflow: hidden; background: #050707; border: 1px solid #000; box-shadow: inset 0 2px 4px #000, 0 1px 0 rgba(255,255,255,.14); }
  .meter:has(.track)::after { content: ''; height: 5px; margin-top: 1px; opacity: .55; background: repeating-linear-gradient(90deg, var(--galv) 0 1px, transparent 1px 10%) , linear-gradient(90deg, var(--galv) 0 1px, transparent 1px) right / 1px 100% no-repeat; }
  .fill {
    height: 100%; width: 100%;
    background: linear-gradient(90deg, #d4261c 0%, #d4261c 22%, #f0a21c 34%, #f0cf2a 48%, #66c23e 64%, #66c23e 100%) left / var(--bar-w) 100% no-repeat;
    box-shadow: 0 0 10px rgba(240,200,40,.35); transition: width .18s linear;
  }
  .fill-radar { background: linear-gradient(90deg, #3f8f55 0%, #66c23e 30%, #f0cf2a 55%, #f0a21c 75%, #d4261c 100%) left / var(--bar-w) 100% no-repeat; }
  .track::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: repeating-linear-gradient(90deg, transparent 0 8px, rgba(5,7,8,.92) 8px 10px), linear-gradient(180deg, rgba(255,255,255,.16), transparent 45%); }
  .meter[data-level="warn"] .lcd { color: #ffd23a; }
  .meter[data-level="crit"] .lcd { color: var(--alarm); text-shadow: 0 0 8px rgba(255,74,58,.7); animation: stormHudLamp .8s steps(2, jump-none) infinite; }
  .meter[data-level="hot"] .track { box-shadow: inset 0 2px 4px #000, 0 0 0 1px var(--alarm), 0 0 12px rgba(255,74,58,.55); }
  .meter[data-level="low"] .lcd { color: #ffd23a; }
  .meter[data-level="empty"] .lcd { color: var(--alarm); text-shadow: 0 0 8px rgba(255,74,58,.7); animation: stormHudLamp .8s steps(2, jump-none) infinite; }
  #fuelMeter .fill { background: linear-gradient(180deg, #ffe08a, #e0b62d 55%, #9a7414); }
  #fuelMeter[data-level="low"] .track { box-shadow: inset 0 2px 4px #000, 0 0 0 1px #ffd23a, 0 0 12px rgba(255,210,58,.45); }
  #fuelMeter[data-level="empty"] .track { box-shadow: inset 0 2px 4px #000, 0 0 0 1px var(--alarm), 0 0 12px rgba(255,74,58,.55); }
  .odometer {
    display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 12px; border-radius: 3px; border: 1px solid #000;
    background: linear-gradient(180deg, rgba(255,255,255,.08), transparent 45%), var(--lcd-bg);
    box-shadow: inset 0 2px 6px #000, 0 1px 0 rgba(255,255,255,.14), 0 0 0 2px #1a2024; color: var(--amber);
    font: 600 22px/1 'Barlow Condensed', sans-serif; font-variant-numeric: tabular-nums; text-shadow: 0 0 7px rgba(255,181,46,.6);
  }
  .coin-mark { font-size: 15px; opacity: .7; }

  /* ---------- speedometer: printed dial, chrome ring, scratched glass ---------- */
  .gauge {
    position: relative; flex: none; width: var(--g); height: var(--g); margin-top: -34px; border-radius: 50%;
    background: radial-gradient(circle at 50% 36%, #1f262b 0, #11161a 55%, #07090a 100%);
    box-shadow: 0 10px 22px rgba(0,0,0,.65), inset 0 0 0 2px #050606, inset 0 0 30px rgba(0,0,0,.85);
  }
  .gauge::before {
    content: ''; position: absolute; inset: -9px; border-radius: 50%; z-index: 6; pointer-events: none;
    background: conic-gradient(from 30deg, #8b949a, #e6eaec, #6c757b, #cfd4d7, #5d666c, #dfe3e5, #8b949a);
    -webkit-mask: radial-gradient(closest-side, transparent calc(100% - 9px), #000 calc(100% - 8px));
            mask: radial-gradient(closest-side, transparent calc(100% - 9px), #000 calc(100% - 8px));
    filter: drop-shadow(0 4px 6px rgba(0,0,0,.6));
  }
  .gauge-face { position: absolute; inset: 0; pointer-events: none; }
  .gauge-face svg { display: block; width: 100%; height: 100%; }
  .gauge-min, .gauge-max, .gauge-unit { display: none; }   /* #speedMax stays in the DOM for main.js; the dial reads it */
  .needle {
    position: absolute; left: 50%; bottom: 50%; width: 3px; height: 39%; transform-origin: 50% 100%; transform: translateX(-50%) rotate(-60deg);
    background: linear-gradient(90deg, #ff9a50, #d2430f 60%, #8f2c08); border-radius: 2px 2px 0 0; filter: drop-shadow(2px 3px 2px rgba(0,0,0,.6));
    transition: transform .11s linear; z-index: 3;
  }
  .needle::after { content: ''; position: absolute; top: 100%; left: 0; width: 100%; height: 14px; background: #a8350c; border-radius: 0 0 2px 2px; }
  .hub { position: absolute; left: 50%; top: 50%; width: 22px; height: 22px; transform: translate(-50%, -50%); border-radius: 50%; z-index: 4; background: radial-gradient(circle at 35% 30%, #e8ecee, #6c757b 55%, #1c2125); box-shadow: 0 2px 4px rgba(0,0,0,.7); }
  .hub::after { content: ''; position: absolute; left: 4px; right: 4px; top: calc(50% - 1px); height: 2px; background: #1a1f22; transform: rotate(35deg); border-radius: 1px; }
  .gauge-read { position: absolute; left: 50%; bottom: 17%; transform: translateX(-50%); z-index: 2; min-width: 56px; font-size: 24px; }
  .glass {
    position: absolute; inset: 0; border-radius: 50%; pointer-events: none; z-index: 5;
    background:
      var(--tex-glass, none) 0 0 / 256px 256px,
      linear-gradient(160deg, rgba(255,255,255,.2) 0%, rgba(255,255,255,.04) 32%, transparent 33%),
      radial-gradient(circle at 50% 50%, transparent 66%, rgba(0,0,0,.4) 100%);
  }
  .hud-bc > .ignition { flex: none; align-self: center; margin: 0; min-width: 96px; }

  /* ---------- probe inventory ---------- */
  .probe-inventory { position: absolute; left: calc(42px + var(--safe-l)); bottom: calc(168px + var(--safe-b)); width: min(370px, calc(100vw - 54px)); padding: 11px 13px; pointer-events: auto; transition: transform .2s ease, opacity .2s ease; }
  .probe-inventory.is-collapsed { transform: translateX(calc(-100% - 48px)); opacity:0; pointer-events:none; }
  #probeInventoryTab { position:fixed; left:var(--safe-l); bottom:calc(178px + var(--safe-b)); z-index:32; width:34px; min-height:76px; padding:8px 5px; cursor:pointer; pointer-events:auto; border:1px solid rgba(178,185,190,.35); border-left:0; border-radius:0 4px 4px 0; color:var(--yellow); background:linear-gradient(180deg,#273137,#111719); box-shadow:0 3px 10px rgba(0,0,0,.55); font:700 12px/1 'Barlow Condensed',sans-serif; writing-mode:vertical-rl; transform:rotate(180deg); }
  #probeInventoryTab:hover { color:var(--paper); background:linear-gradient(180deg,#35434a,#172024); }
  .probe-inventory-head { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:6px; }
  .probe-inventory-title { color:var(--yellow); font:400 14px/1 var(--stencil); letter-spacing:.06em; }
  .probe-inventory-columns { display:grid; grid-template-columns:minmax(75px,1fr) 50px 64px 104px; gap:5px; padding:0 5px 4px; color:var(--galv); font:600 10px/1 'Barlow Condensed',sans-serif; letter-spacing:.06em; }
  #probeInventoryCapacity { color:var(--galv); font:500 12px/1 'Barlow Condensed',sans-serif; }
  #probeInventoryList { display:flex; flex-direction:column; gap:4px; max-height:230px; overflow-y:auto; }
  .probe-inventory-row { display:grid; grid-template-columns:minmax(75px,1fr) 50px 64px 104px; align-items:center; gap:5px; min-height:30px; padding:4px 5px; border:1px solid rgba(178,185,190,.2); border-radius:3px; background:rgba(5,8,9,.55); font:500 11px/1.1 'Barlow Condensed',sans-serif; }
  .probe-inventory-row > span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .probe-inventory-row .probe-inv-status { color:var(--galv); }
  .probe-inventory-row.is-deployed .probe-inv-status { color:var(--phos); }
  .probe-inv-deploy { min-height:24px; padding:3px 5px; cursor:pointer; border:1px solid #6d5b20; border-radius:3px; color:#fff1b2; background:linear-gradient(180deg,#3f3413,#2a220c); font:700 11px/1 'Barlow Condensed',sans-serif; box-shadow:inset 0 1px 0 rgba(255,255,255,.14); }
  .probe-inv-actions { display:flex; gap:4px; }
  .probe-inv-actions .probe-inv-deploy { flex:1; }
  .probe-inv-delete { min-height:24px; padding:3px 5px; cursor:pointer; border:1px solid #743c35; border-radius:3px; color:#ffd5ce; background:linear-gradient(180deg,#44221e,#2c1512); font:700 11px/1 'Barlow Condensed',sans-serif; }
  .probe-inv-deploy:disabled { opacity:.55; cursor:default; }
  .probe-inventory-empty { padding:7px 4px; color:var(--galv); font:500 12px/1.2 'Barlow Condensed',sans-serif; }

  /* ---------- toggle switches (lights / engine): lamp + hazard guard ---------- */
  .ignition {
    position: relative; padding: 11px 22px 11px 38px; cursor: pointer; border-radius: 4px; overflow: hidden;
    font: 700 15px/1 'Barlow Condensed', sans-serif; letter-spacing: .04em; color: var(--paper);
    border: 1px solid #060808; background: var(--tex-paint, none) 0 0 / 256px 256px, linear-gradient(180deg, #424d54, #1e2529);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.2), inset 0 -2px 3px rgba(0,0,0,.45), 0 3px 8px rgba(0,0,0,.6); transition: transform .08s, box-shadow .08s;
  }
  .ignition::after { content: ''; position: absolute; right: 0; top: 0; bottom: 0; width: 6px; background: var(--hazard); box-shadow: -1px 0 0 #060808; }
  .ignition:active:not(:disabled) { transform: translateY(2px); box-shadow: inset 0 2px 4px rgba(0,0,0,.45), 0 1px 3px rgba(0,0,0,.55); }
  .ignition::before { content: ''; position: absolute; left: 13px; top: 50%; width: 11px; height: 11px; transform: translateY(-50%); border-radius: 50%; background: radial-gradient(circle at 40% 35%, #6b4a46, #2c1512); box-shadow: inset 0 1px 2px rgba(0,0,0,.8), 0 0 0 2px #0a0c0d, 0 0 0 3px rgba(255,255,255,.12); }
  .ignition.is-on::before { background: radial-gradient(circle at 40% 35%, #c9ffd9, var(--phos) 55%, #168a43); box-shadow: 0 0 10px var(--phos), 0 0 0 2px #0a0c0d, 0 0 0 3px rgba(255,255,255,.12); }
  .ignition:disabled { opacity: .55; cursor: not-allowed; }


    /* ---------- brake pedal (bottom-right) ---------- */
  #brakePedal {
    position: absolute; right: calc(26px + var(--safe-r)); bottom: calc(26px + var(--safe-b));
    width: 86px; height: 124px; padding: 8px 8px 6px; display: flex; flex-direction: column; align-items: center; gap: 6px;
    cursor: pointer; touch-action: none; -webkit-tap-highlight-color: transparent;
    border: 1px solid #060808; border-radius: 8px; color: var(--paper);
    background: var(--tex-paint, none) 0 0 / 256px 256px, linear-gradient(180deg, #38434a, #161c1f);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.18), inset 0 -3px 6px rgba(0,0,0,.55), 0 8px 18px rgba(0,0,0,.6);
    transition: transform .06s, box-shadow .06s;
  }
  #brakePedal .pedal-pad {
    flex: 1; width: 100%; border-radius: 5px; border: 1px solid #000;
    background:
      repeating-linear-gradient(0deg, #0c0f10 0 3px, #2c3438 3px 7px),
      #1a2024;
    box-shadow: inset 0 2px 5px rgba(0,0,0,.8), 0 1px 0 rgba(255,255,255,.15);
    transition: background .06s;
  }
  #brakePedal .pedal-label { font: 700 13px/1 'Barlow Condensed', sans-serif; letter-spacing: .08em; }
  #brakePedal.is-pressed {
    transform: translateY(3px) scale(.97);
    box-shadow: inset 0 3px 8px rgba(0,0,0,.7), 0 0 14px rgba(255,74,58,.55);
  }
  #brakePedal.is-pressed .pedal-pad {
    background: repeating-linear-gradient(0deg, #3a0f0c 0 3px, #8a2a22 3px 7px);
  }

  /* ---------- joystick ---------- */
  #joystick {
    position: absolute; left: calc(26px + var(--safe-l)); bottom: calc(26px + var(--safe-b)); width: 130px; height: 130px; border-radius: 50%; touch-action: none; cursor: pointer;
    background: radial-gradient(circle, transparent 0 56%, rgba(0,0,0,.55) 57% 60%, transparent 61%), conic-gradient(from 30deg, #6e777d, #c4cace, #51595f, #b3b9bd, #4a5258, #bfc5c9, #6e777d);
    box-shadow: 0 8px 18px rgba(0,0,0,.6), inset 0 0 0 2px rgba(0,0,0,.6);
  }
  #joystick { display: none; }
  #joystick::before { content: ''; position: absolute; inset: 12px; border-radius: 50%; background: radial-gradient(circle at 50% 40%, #1c2226, #090b0c); box-shadow: inset 0 4px 10px #000; }
  #joystickKnob { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; transform: translate(-50%, -50%); border-radius: 50%; background: radial-gradient(circle at 35% 28%, #5b666d, #232a2e 62%, #0f1214); box-shadow: 0 5px 8px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.28); }

  /* ---------- modals: wall-mounted sign panels with a hazard header ---------- */
  .modal { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; background: radial-gradient(circle at 50% 40%, rgba(5,8,10,.55), rgba(2,4,5,.82)); backdrop-filter: blur(3px); pointer-events: auto; }
  .modal-plate { width: min(760px, calc(100vw - 28px)); max-height: calc(100vh - 40px); overflow: auto; padding: 22px 24px 22px; }
  .modal-head { position: relative; display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; padding-bottom: 16px; }
  .modal-head::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 7px; background: var(--hazard); border: 1px solid #060808; box-shadow: 0 1px 0 rgba(255,255,255,.1); }
  .modal-head h2 { margin: 0; font: 400 24px/1 var(--stencil); letter-spacing: .06em; color: var(--paper); text-shadow: 0 1px 0 rgba(0,0,0,.85); }
  .modal-sub { margin: 0 0 12px; font: 500 15px/1.2 'Barlow Condensed', sans-serif; color: var(--amber); }
  .close-btn { padding: 7px 16px; cursor: pointer; border-radius: 3px; font: 600 15px/1 'Barlow Condensed', sans-serif; color: var(--paper); border: 1px solid #060808; background: linear-gradient(180deg, #424d54, #1e2529); box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 2px 4px rgba(0,0,0,.5); }
  #garageList, #probeShopList { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
  .vehicleCard, .probeCard {
    position: relative; padding: 16px 16px 12px; border-radius: 4px; cursor: pointer; border: 1px solid #070909;
    background:
      var(--bolt) left 5px top 5px / 7px 7px no-repeat,
      var(--bolt) right 5px top 5px / 7px 7px no-repeat,
      var(--tex-paint, none) 0 0 / 256px 256px,
      linear-gradient(180deg, #2e383e, #1a2124);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 3px 6px rgba(0,0,0,.5); transition: transform .08s;
  }
  .vehicleCard:hover, .probeCard:hover { transform: translateY(-1px); }
  .vehicleCard h3, .probeCard h3 { margin: 0 0 8px; font: 700 20px/1 'Barlow Condensed', sans-serif; color: var(--paper); }
  .vehicleCard p, .probeCard p { margin: 3px 0; font: 400 13px/1.3 'Barlow', sans-serif; color: var(--galv); }
  .vehicleCard.equipped, .probeCard.active { border-color: var(--yellow); box-shadow: inset 0 0 0 1px var(--yellow), 0 3px 6px rgba(0,0,0,.5); }
  .vehicleCard.equipped::after { content: 'In service'; position: absolute; top: 10px; right: 20px; padding: 2px 7px; border-radius: 2px; background: var(--yellow); outline: 1px solid #17140a; outline-offset: -2px; color: #17140a; font: 400 11px/1.2 var(--stencil); letter-spacing: .04em; }
  .vehicleCard.locked { filter: grayscale(.7) brightness(.78); }
  .probeCard button { margin-top: 8px; width: 100%; padding: 7px 0; cursor: pointer; border-radius: 3px; font: 700 14px/1 'Barlow Condensed', sans-serif; color: #17140a; border: 1px solid #5a4710; background: linear-gradient(180deg, #ecc83e, #c99e1a); box-shadow: inset 0 1px 0 rgba(255,255,255,.45); }
  .probeCard button:disabled { opacity: .45; cursor: not-allowed; }
  #codeRedeemBox { background: rgba(0,0,0,.25) !important; border-color: rgba(255,255,255,.1) !important; }

  /* ---------- dev rail (hidden unless ?dev or localStorage.stormDev = '1') ---------- */
  .dev-tab { position: fixed; left: 0; top: 50%; transform: translateY(-50%); z-index: 30; padding: 16px 6px; cursor: pointer; background: linear-gradient(180deg, #424d54, #1e2529); color: var(--paper); border: 1px solid #060808; border-left: 0; border-radius: 0 4px 4px 0; font: 700 18px/1 'Barlow Condensed', sans-serif; }
  #devSidebar { position: fixed; left: 0; top: 50%; transform: translate(-110%, -50%); width: 190px; z-index: 29; transition: transform .2s; }
  #devSidebar.open { transform: translate(28px, -50%); }
  .devColumnTitle { margin-bottom: 8px; font: 400 14px/1 var(--stencil); letter-spacing: .05em; color: var(--yellow); }
  .devTornadoButton { display: block; width: 100%; margin: 0 0 5px; padding: 7px 8px; cursor: pointer; border-radius: 3px; font: 600 14px/1 'Barlow Condensed', sans-serif; color: var(--paper); border: 1px solid #060808; background: linear-gradient(180deg, #3d484f, #232b30); }

  @media (max-width: 900px) {
    & { --g: 150px; --bar-w: 120px; --map: 150px; }
    .hud-bc { gap: 10px; padding: 10px 12px; }
    .gauge { margin-top: -22px; }
    .gauge-read { font-size: 19px; min-width: 44px; }
    .tile { width: 40px; height: 40px; } .tile-total { width: 46px; }
    .tile b { font-size: 16px; }
    .hud-tc { padding: 6px 8px; gap: 4px; }
    #joystick { width: 112px; height: 112px; }
    .probe-inventory { bottom: calc(148px + var(--safe-b)); width: min(390px, calc(100vw - 48px)); left: calc(39px + var(--safe-l)); }
    #probeInventoryTab { bottom:calc(158px + var(--safe-b)); width:30px; min-height:68px; }
    #probeInventoryList { max-height:180px; }
    .probe-inventory-row { grid-template-columns:minmax(55px,1fr) 38px 49px 94px; gap:3px; padding:3px; font-size:10px; }
    .probe-inventory-columns { grid-template-columns:minmax(55px,1fr) 38px 49px 94px; gap:3px; padding-inline:3px; font-size:9px; }
    .map-readout, .dash-side-r { display: none; }
    .legend { font-size: 11px; }
  }
  @media (max-width: 640px) {
    .hud-tc { transform: translateX(-50%) scale(.58); padding: 6px 8px; gap: 4px; }
    .hud-tr { transform: scale(.64); }
    .hud-bc { left: 50%; right: auto; transform: translateX(-50%) scale(.6); transform-origin: bottom center; bottom: calc(126px + var(--safe-b)); }
    .dash-side { display: none; }
    .hud-bc > .ignition { min-width: 0; padding: 10px 14px 10px 28px; font-size: 12px; }
    .hud-bc > .ignition::before { left: 10px; width: 8px; height: 8px; }
    .id-plate { min-width: 0; }
    #joystick { left: calc(12px + var(--safe-l)); bottom: calc(14px + var(--safe-b)); width: 104px; height: 104px; }
    #joystickKnob { width: 44px; height: 44px; }
    #brakePedal { right: calc(12px + var(--safe-r)); bottom: calc(14px + var(--safe-b)); width: 70px; height: 102px; }
    .probe-inventory { bottom: calc(130px + var(--safe-b)); width: min(310px, calc(100vw - 44px)); left: calc(34px + var(--safe-l)); }
    #probeInventoryTab { bottom: calc(138px + var(--safe-b)); width: 28px; min-height: 62px; }
    .modal-plate { width: calc(100vw - 16px); max-height: calc(100dvh - 20px); padding: 14px; }
    #garageList, #probeShopList { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
    .vehicleCard, .probeCard { padding: 12px 10px 10px; }
    .vehicleCard h3, .probeCard h3 { font-size: 16px; }
    #settingsPanel { min-width: 185px; max-height: calc(100dvh - 140px); }
  }
  @media (max-height: 520px) {
    .hud-tc { transform: translateX(-50%) scale(.58); }
    .hud-tr { transform: scale(.6); }
    .hud-bc { transform: translateX(-50%) scale(.54); bottom: calc(8px + var(--safe-b)); }
    #joystick { left: calc(12px + var(--safe-l)); bottom: calc(10px + var(--safe-b)); width: 92px; height: 92px; }
    #joystickKnob { width: 38px; height: 38px; }
    #brakePedal { right: calc(12px + var(--safe-r)); bottom: calc(10px + var(--safe-b)); width: 62px; height: 88px; }
    .probe-inventory { bottom: calc(112px + var(--safe-b)); }
    #probeInventoryTab { bottom: calc(118px + var(--safe-b)); }
    #settingsPanel { max-height: calc(100dvh - 110px); }
  }
  @media (prefers-reduced-motion: reduce) {
    .tile.lit.warn, .meter[data-level="crit"] .lcd, .meter[data-level="empty"] .lcd, .map-well::before { animation: none; }
    .needle, .fill { transition: none; }
  }
}

@keyframes stormHudLamp { 50% { filter: brightness(.55); } }
@keyframes stormHudSweep { to { transform: rotate(360deg); } }
html.is-mobile #stormHud #joystick { display: block; }

/* deployment controls are created from main.js; same status-lamp language as the toggle switches.
   Fallbacks on the vars: these buttons may live outside #stormHud where --paper is not defined. */
#chaserDeployButton, #tivDeploymentButton, #aivDeploymentButton, #devDeploymentButton, #dom3DeploymentButton {
  position: relative !important; width: 100% !important; min-height: 42px !important; padding: 11px 22px 11px 38px !important;
  cursor: pointer; text-align: left !important; border: 1px solid #060808 !important; border-radius: 4px !important; overflow: hidden;
  font: 700 15px/1 'Barlow Condensed', 'Arial Narrow', sans-serif !important; letter-spacing: .04em;
  color: var(--paper, #e8e5d8) !important;
  background: var(--tex-paint, none) 0 0 / 256px 256px, linear-gradient(180deg, #424d54, #1e2529) !important;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.2), inset 0 -2px 3px rgba(0,0,0,.45), 0 3px 8px rgba(0,0,0,.6) !important;
}
#chaserDeployButton::after, #tivDeploymentButton::after, #aivDeploymentButton::after, #devDeploymentButton::after, #dom3DeploymentButton::after {
  content: ''; position: absolute; right: 0; top: 0; bottom: 0; width: 6px;
  background: repeating-linear-gradient(-45deg, #15130c 0 5px, #e0b62d 5px 10px); box-shadow: -1px 0 0 #060808;
}
#chaserDeployButton:active, #tivDeploymentButton:active, #aivDeploymentButton:active, #devDeploymentButton:active, #dom3DeploymentButton:active { transform: translateY(1px); }
#chaserDeployButton .deployment-lamp, #tivDeploymentButton .deployment-lamp, #aivDeploymentButton .deployment-lamp, #devDeploymentButton .deployment-lamp, #dom3DeploymentButton .deployment-lamp {
  position: absolute; left: 13px; top: 50%; width: 11px; height: 11px; transform: translateY(-50%);
  border-radius: 50%; transition: background .15s, box-shadow .15s;
}
#chaserDeployButton:not([data-state="deployed"]):not([data-state="transitioning"]) .deployment-lamp,
#tivDeploymentButton:not([data-state="deployed"]):not([data-state="transitioning"]) .deployment-lamp,
#aivDeploymentButton:not([data-state="deployed"]):not([data-state="transitioning"]) .deployment-lamp,
#devDeploymentButton:not([data-state="deployed"]):not([data-state="transitioning"]) .deployment-lamp {
  background: radial-gradient(circle at 40% 35%, #ffb5ad, #b52b22 55%, #4b1110);
  box-shadow: 0 0 8px rgba(255,74,58,.7), 0 0 0 2px #0a0c0d;
}
#chaserDeployButton[data-state="deployed"] .deployment-lamp,
#tivDeploymentButton[data-state="deployed"] .deployment-lamp,
#aivDeploymentButton[data-state="deployed"] .deployment-lamp,
#devDeploymentButton[data-state="deployed"] .deployment-lamp {
  background: radial-gradient(circle at 40% 35%, #c9ffd9, #4dff88 55%, #168a43);
  box-shadow: 0 0 10px #4dff88, 0 0 0 2px #0a0c0d;
}
#chaserDeployButton[data-state="transitioning"] .deployment-lamp,
#tivDeploymentButton[data-state="transitioning"] .deployment-lamp,
#aivDeploymentButton[data-state="transitioning"] .deployment-lamp,
#devDeploymentButton[data-state="transitioning"] .deployment-lamp {
  background: radial-gradient(circle at 40% 35%, #fff2bb, #d69b20 55%, #60400d);
  box-shadow: 0 0 8px #e4ad35, 0 0 0 2px #0a0c0d;
}
#chaserDeployButton:disabled, #tivDeploymentButton:disabled, #aivDeploymentButton:disabled, #devDeploymentButton:disabled { filter: grayscale(.65) brightness(.7); cursor: not-allowed !important; }
`;

const EXTRA_CSS = String.raw`
/* joystick shows on any touch device, even if the JS class is wrong */
@media (pointer: coarse) { #stormHud #joystick { display:block !important; } }

/* ---------- quick-action stack (engine / lights / deploy / wiper) ---------- */
#stormHud #quickActions { position:absolute; display:flex; flex-direction:column; gap:6px; width:150px;
  right:calc(26px + var(--safe-r)); bottom:calc(160px + var(--safe-b)); pointer-events:none; }
#stormHud #quickActions > button { pointer-events:auto; width:100% !important; min-height:40px !important; margin:0 !important;
  padding:10px 14px 10px 36px !important; text-align:left;
  font:700 14px/1.1 'Barlow Condensed','Arial Narrow',sans-serif !important; touch-action:manipulation; }
/* desktop: quick actions live inside the dashboard, between ENGINE and the funds/fuel panel */
#stormHud .hud-bc > #quickActions { position:static; width:150px; right:auto; bottom:auto; align-self:center; }
/* ---------- mobile status strip ---------- */
#stormHud #mobileStatus { display:none; position:absolute; z-index:1; top:calc(12px + var(--safe-t)); left:calc(60px + var(--safe-l));
  width:156px; padding:7px 9px; flex-direction:column; gap:5px; pointer-events:none; }
@media (max-width:900px) { #stormHud #mobileStatus { display:flex; } }
html.is-mobile #stormHud #mobileStatus { display:flex; }
#stormHud .ms-row { display:flex; align-items:center; gap:6px; }
#stormHud .ms-row .legend { width:30px; font-size:10px; }
#stormHud .ms-track { width:64px; flex:none; height:8px; overflow:hidden; border-radius:2px; background:#050707; border:1px solid #000; }
#stormHud .ms-track i { display:block; height:100%; width:100%;
  background:linear-gradient(90deg,#d4261c 0,#d4261c 22%,#f0a21c 34%,#f0cf2a 48%,#66c23e 64%,#66c23e 100%) left / 64px 100% no-repeat; }
#stormHud #msFuel { background:linear-gradient(180deg,#ffe08a,#e0b62d 55%,#9a7414); }
#stormHud .ms-row b { width:28px; text-align:right; font:600 12px 'Barlow Condensed',sans-serif; color:var(--amber); }
#stormHud .ms-row b.ms-coins { width:auto; text-align:left; }

/* ---------- mobile layout ---------- */
html.is-mobile #stormHud .dash-side, html.is-mobile #stormHud .dash-side-r { display:none; }
html.is-mobile #stormHud .hud-bc { transform:translateX(-50%) scale(.75); bottom:calc(6px + var(--safe-b)); padding:10px 14px; }
html.is-mobile #stormHud #joystick { display:block; }

html.is-mobile #stormHud #quickActions { display:grid; grid-template-columns:1fr 1fr; gap:6px; width:240px;
  right:calc(110px + var(--safe-r)); bottom:calc(10px + var(--safe-b)); }
html.is-mobile #stormHud #quickActions > button { min-height:38px !important; padding:8px 8px 8px 28px !important; font-size:12px !important; }
html.is-mobile #stormHud #quickActions > button .deployment-label { white-space:normal; line-height:1.05; }
html.is-mobile #stormHud #quickActions > button .deployment-lamp,
html.is-mobile #stormHud #quickActions > button .wLamp { left:10px; }

html.is-mobile #stormHud .rocker { width:44px; height:44px; }
html.is-mobile #stormHud .rail-btn { min-height:42px; }
html.is-mobile #stormHud .close-btn { min-height:40px; }
html.is-mobile #stormHud .probe-inv-deploy, html.is-mobile #stormHud .probe-inv-delete { min-height:34px; }
html.is-mobile #stormHud #settingsPanel input[type="range"] { height:28px; }
html.is-mobile #stormHud #hudMenu { max-height:calc(100dvh - 72px - var(--safe-t) - var(--safe-b)); overflow-y:auto; overscroll-behavior:contain; }
html.is-mobile #stormHud #settingsPanel { max-height:none; overflow:visible; }

@media (max-height:520px) {
  html.is-mobile #stormHud #brakePedal { width:62px; height:88px; right:calc(12px + var(--safe-r)); }
  html.is-mobile #stormHud #joystick { width:96px; height:96px; left:calc(14px + var(--safe-l)); bottom:calc(10px + var(--safe-b)); }
}
@media (orientation:portrait) {
  html.is-mobile #stormHud #mobileStatus { top:calc(58px + var(--safe-t)); left:calc(12px + var(--safe-l)); }
  html.is-mobile #stormHud .hud-bc { left:calc(48px + var(--safe-l)); transform:scale(.55); transform-origin:bottom left; bottom:calc(132px + var(--safe-b)); }
  html.is-mobile #stormHud #quickActions { grid-template-columns:1fr; width:140px; right:calc(12px + var(--safe-r)); bottom:calc(140px + var(--safe-b)); }
}

/* ---------- mobile GPU/compositor savings ---------- */
html.is-mobile #stormHud .map-well::before { mix-blend-mode:normal; opacity:.55; }
html.is-mobile #stormHud .tile.lit.warn,
html.is-mobile #stormHud .meter[data-level="crit"] .lcd,
html.is-mobile #stormHud .meter[data-level="empty"] .lcd { animation:none; }
html.is-mobile #stormHud .gauge::before, html.is-mobile #stormHud .needle { filter:none; }
html.is-mobile #stormHud .modal { backdrop-filter:none; background:rgba(2,4,5,.9); }
html.is-mobile #stormHud .plate::after { display:none; }
html.is-mobile #stormHud #hudLayer { contain:layout style; }

/* ---------- first-person: dashboard, map and quick actions live in the cockpit ---------- */
html.is-fp #stormHud .hud-bc,
html.is-fp #stormHud .hud-tr,
html.is-fp #stormHud #quickActions,
html.is-fp #stormHud #mobileStatus { display: none !important; }
`;

const ICON = (paths) => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  garage: ICON('<path d="M3 17v-3.5L5.2 8h13.6L21 13.5V17"/><path d="M3 17h18"/><circle cx="7.5" cy="14.5" r="1"/><circle cx="16.5" cy="14.5" r="1"/>'),
  probe: ICON('<path d="M12 21v-9"/><circle cx="12" cy="9.5" r="1.8"/><path d="M7.6 5.2a6.2 6.2 0 0 0 0 8.6M16.4 5.2a6.2 6.2 0 0 1 0 8.6"/>'),
  screen: ICON('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
};

const HTML = String.raw`
<div id="hudLayer">
  <div id="mobileStatus" class="plate" aria-hidden="true">
    <div class="ms-row"><span class="legend">HULL</span><div class="ms-track"><i id="msHull"></i></div><b id="msHullVal">100</b></div>
    <div class="ms-row"><span class="legend">FUEL</span><div class="ms-track"><i id="msFuel"></i></div><b id="msFuelVal">100</b></div>
    <div class="ms-row"><span class="legend">©</span><b id="msCoins" class="ms-coins">0</b></div>
  </div>

  <div class="hud-tl">
    <button id="menuToggle" class="rocker" aria-expanded="true" aria-label="Hide menu">×</button>
    <nav id="hudMenu" class="plate rail" aria-label="Game menu">
      <div class="plate id-plate">
        <span class="stamp">CHASE UNIT</span>
        <div class="clock-row"><span class="legend">World time</span><span class="lcd" id="clockValue">10:00AM</span></div>
      </div>
      <button id="garageButton" class="rail-btn"><span class="actionGlyph">${ICONS.garage}</span><span class="rail-cap">Garage</span></button>
      <button id="probeShopButton" class="rail-btn"><span class="actionGlyph">${ICONS.probe}</span><span class="rail-cap">Probes</span></button>
      <button id="fullscreenButton" class="rail-btn" aria-label="Enter fullscreen"><span class="actionGlyph">${ICONS.screen}</span><span class="rail-cap">Screen</span></button>
      <button id="settingsButton" class="rail-btn" aria-label="Open settings" aria-expanded="false"><span class="actionGlyph" aria-hidden="true"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z"/></svg></span><span class="rail-cap">Settings</span></button>
      <section id="settingsPanel" class="plate hidden" aria-label="Settings">
        <div class="setting-row"><label for="graphicsQuality"><span>Graphics quality</span></label><select id="graphicsQuality" aria-label="Graphics quality"><option value="low">Low</option><option value="mid">Mid</option><option value="high">High</option><option value="ultra">Ultra</option></select></div>
<div class="setting-row"><label for="detailLevel"><span>Detail level</span></label><select id="detailLevel" aria-label="Detail level"><option value="0">Low</option><option value="1">Medium</option><option value="2">High</option><option value="3">Ultra</option></select></div>
        <label><span>Shadows</span><input id="shadowsToggle" type="checkbox" checked></label>
        <label><span>SSAO</span><input id="ssaoToggle" type="checkbox"></label>
        <label><span>Bloom</span><input id="bloomToggle" type="checkbox" checked></label>
        <div class="setting-row"><label for="masterVolume"><span>Master volume</span><span id="masterVolumeValue">20%</span></label><input id="masterVolume" type="range" min="0" max="100" step="1" value="20"></div>
        <div class="setting-row"><label for="vehicleVolume"><span>Vehicle volume</span><span id="vehicleVolumeValue">25%</span></label><input id="vehicleVolume" type="range" min="0" max="100" step="1" value="25"></div>
        <div class="setting-row"><label for="tornadoVolume"><span>Tornado volume</span><span id="tornadoVolumeValue">35%</span></label><input id="tornadoVolume" type="range" min="0" max="100" step="1" value="35"></div>
        <div class="setting-row"><label for="cameraSensitivity"><span>Camera sensitivity</span><span id="cameraSensitivityValue">1.0×</span></label><input id="cameraSensitivity" type="range" min="0.25" max="3" step="0.05" value="1"></div>
        <div class="setting-row"><label for="renderDistance"><span>Render distance</span><span id="renderDistanceValue">1.0×</span></label><input id="renderDistance" type="range" min="0.5" max="2" step="0.1" value="1" aria-label="Render distance"></div>
        <button id="deleteAccountButton" type="button">Delete account</button>
      </section>
    </nav>
  </div>

  <section class="hud-tc plate" aria-label="Active tornadoes">
    <div class="tile tile-total"><span class="tile-name">Active</span><b id="tornadoTotal">0</b></div>
    <div class="tile" style="--c:#9ccc4a"><span class="tile-name">EF1</span><b id="ef1Count">0</b></div>
    <div class="tile" style="--c:#f2d338"><span class="tile-name">EF2</span><b id="ef2Count">0</b></div>
    <div class="tile" style="--c:#f08a24"><span class="tile-name">EF3</span><b id="ef3Count">0</b></div>
    <div class="tile" style="--c:#e0382c"><span class="tile-name">EF4</span><b id="ef4Count">0</b></div>
    <div class="tile" style="--c:#d63ad0"><span class="tile-name">EF5</span><b id="ef5Count">0</b></div>
  </section>

  <section class="hud-tr">
    <div class="map-bezel">
      <i class="map-lubber"></i>
      <div class="map-well"><canvas id="minimap" width="240" height="240"></canvas></div>
    </div>
    <div class="plate map-readout">
      <div class="ro"><span class="legend">Heading</span><span class="lcd" id="headingValue">N</span></div>
      <div class="ro"><span class="legend">Nearest storm</span><span class="lcd"><span id="stormDist">--</span><small>m</small></span></div>
    </div>
  </section>

  <section class="hud-bc plate" aria-label="Vehicle instruments">
    <div class="dash-side">
      <div class="meter" id="healthMeter">
        <div class="meter-head"><span class="legend">Hull integrity</span><span class="lcd"><span id="healthValue">100</span><small>%</small></span></div>
        <div class="track"><div class="fill" id="healthFill"></div></div>
      </div>
      <div class="meter" id="radarMeter">
        <div class="meter-head"><span class="legend">Storm proximity</span></div>
        <div class="track"><div class="fill fill-radar" id="radarFill"></div></div>
      </div>
    </div>

    <button id="lightsToggleButton" class="ignition is-on" aria-pressed="true" title="Toggle headlights and blinkers">LIGHTS</button>

    <div class="gauge" role="img" aria-label="Speedometer">
      <div class="gauge-face" aria-hidden="true"></div>
      <span class="gauge-min">0</span>
      <span class="gauge-max" id="speedMax">100</span>
      <span class="gauge-unit">m/s</span>
      <div class="needle" id="speedoNeedle"></div>
      <div class="hub"></div>
      <div class="gauge-read lcd"><span id="speedValue">0</span></div>
      <div class="glass"></div>
    </div>

    <button id="engineToggleButton" class="ignition" aria-pressed="false">ENGINE OFF</button>

    <div class="dash-side dash-side-r">
      <div class="meter">
        <div class="meter-head"><span class="legend">Funds</span></div>
        <div class="odometer"><span class="coin-mark">©</span><span id="coinCount">2000</span></div>
      </div>
      <div class="meter" id="fuelMeter">
        <div class="meter-head"><span class="legend">Fuel</span><span class="lcd"><span id="fuelValue">100</span><small>%</small></span></div>
        <div class="track"><div class="fill" id="fuelFill"></div></div>
      </div>
    </div>
    <i class="tread-lip" aria-hidden="true"></i>
  </section>
  <div id="quickActions"></div>
  <div id="joystick" aria-label="Drive joystick"><div id="joystickKnob"></div></div>
  <button id="brakePedal" type="button" aria-label="Brake pedal (hold)" title="Hold to brake">
    <span class="pedal-pad"></span>
    <span class="pedal-label">BRAKE</span>
  </button>
  <button id="probeInventoryTab" type="button" aria-controls="probeInventoryPanel" aria-expanded="true" aria-label="Hide probe inventory" title="Toggle probe inventory">PROBES</button>
  <aside id="probeInventoryPanel" class="plate probe-inventory" aria-label="Probe inventory">
    <header class="probe-inventory-head"><span class="probe-inventory-title">PROBE INVENTORY</span><span id="probeInventoryCapacity">0 / 0</span></header>
    <div class="probe-inventory-columns"><span>PROBE</span><span>HP</span><span>STATE</span><span>ACTION</span></div>
    <div id="probeInventoryList"><div class="probe-inventory-empty">No probes in this vehicle.</div></div>
  </aside>

  <div id="devSidebarTab" class="dev-tab">›</div>
  <aside id="devSidebar" class="plate">
    <div class="devColumnTitle">Storm control</div>
    <button id="devEf6Button" class="devTornadoButton">Trigger High EF5 event</button>
    <div id="devTornadoButtons"></div>
  </aside>
</div>




`;

// ====================================================================================
//  Procedural textures (same idea as industrial.js ctex/corrTex: draw to a canvas, reuse as a map)
//  Seeded with 7741, the yard's seed, so the weathering is identical on every load.
// ====================================================================================
function seeded(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasURL(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (!g) return 'none';
  draw(g, w, h);
  return `url(${c.toDataURL('image/png')})`;
}

function makeTextures(root) {
  const rnd = seeded(7741);

  // brushed, scuffed dark steel paint (transparent so it layers over the base gradient)
  const paint = canvasURL(256, 256, (g, w, h) => {
    for (let i = 0; i < 1100; i++) {
      g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${rnd() * 0.07})` : `rgba(0,0,0,${rnd() * 0.12})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
    }
    for (let x = 0; x < w; x += 2) {   // brushed grain, vertical like the corrugation on the yard walls
      g.fillStyle = `rgba(255,255,255,${0.012 + rnd() * 0.03})`; g.fillRect(x, 0, 1, h);
      if (rnd() < 0.35) { g.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.05})`; g.fillRect(x + 1, 0, 1, h); }
    }
    g.lineWidth = 1;
    for (let i = 0; i < 28; i++) {   // paint scuffs where the metal shows through
      const x = rnd() * w, y = rnd() * h, l = 5 + rnd() * 18;
      g.strokeStyle = `rgba(196,202,205,${0.08 + rnd() * 0.14})`;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (rnd() - 0.5) * 6); g.stroke();
    }
  });

  // rust + soot streaks that run down from the top, like the streaks in corrTex
  const grime = canvasURL(256, 256, (g, w, h) => {
    for (let i = 0; i < 46; i++) {
      const rust = rnd() < 0.5;
      g.fillStyle = `rgba(${rust ? '88,52,28' : '8,8,8'},${rnd() * (rust ? 0.16 : 0.13)})`;
      g.fillRect(rnd() * w, rnd() * h * 0.35, 1 + rnd() * 2.6, 30 + rnd() * 150);
    }
    for (let i = 0; i < 9; i++) {   // water stains
      const x = rnd() * w, y = rnd() * h, r = 18 + rnd() * 40;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(60,42,28,0.07)'); grad.addColorStop(1, 'rgba(60,42,28,0)');
      g.fillStyle = grad; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });

  // diamond plate for the dash lip
  const tread = canvasURL(64, 64, (g, w, h) => {
    g.fillStyle = '#3d464c'; g.fillRect(0, 0, w, h);
    const bar = (x, y, a) => {
      g.save(); g.translate(x, y); g.rotate(a);
      for (const [dx, dy, col] of [[-0.8, -0.8, 'rgba(255,255,255,0.3)'], [1.0, 1.0, 'rgba(0,0,0,0.6)'], [0, 0, '#5b656b']]) {
        g.fillStyle = col; g.beginPath(); g.ellipse(dx, dy, 13, 3.6, 0, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    };
    for (const [cx, cy, a] of [[16, 16, 0.785], [48, 16, -0.785], [16, 48, -0.785], [48, 48, 0.785]]) bar(cx, cy, a);
  });

  // lens glass: scratches, dust, a fingerprint smudge
  const glass = canvasURL(256, 256, (g, w, h) => {
    g.lineWidth = 0.6;
    for (let i = 0; i < 34; i++) {
      const x = rnd() * w, y = rnd() * h, l = 8 + rnd() * 50, a = rnd() * Math.PI;
      g.strokeStyle = `rgba(255,255,255,${0.04 + rnd() * 0.1})`;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.09})`; g.fillRect(rnd() * w, rnd() * h, 1, 1); }
    for (let i = 0; i < 3; i++) {
      const x = rnd() * w, y = rnd() * h, r = 20 + rnd() * 26;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.05)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });

  root.style.setProperty('--tex-paint', paint);
  root.style.setProperty('--tex-grime', grime);
  root.style.setProperty('--tex-tread', tread);
  root.style.setProperty('--tex-glass', glass);
  // the deployment buttons can sit outside #stormHud, so publish the paint on :root too
  document.documentElement.style.setProperty('--tex-paint', paint);
}

// ====================================================================================
//  Printed instrument faces (SVG), regenerated if main.js changes #speedMax
// ====================================================================================
function gaugeFaceSvg(maxRaw) {
  const max = Number.isFinite(maxRaw) && maxRaw >= 10 ? maxRaw : 50;
  const START = -60, SWEEP = 120.7;                       // must match the needle's range in main.js
  const major = max <= 60 ? 10 : max <= 120 ? 20 : 50, minor = major / 5;
  const f = (n) => n.toFixed(2);
  const pt = (v, r) => {
    const a = (START + SWEEP * v / max) * Math.PI / 180;
    return [100 + r * Math.sin(a), 100 - r * Math.cos(a)];
  };
  const redFrom = max * 0.82;
  let s = '';
  const [ax, ay] = pt(redFrom, 91), [bx, by] = pt(max, 91);
  s += `<path d="M${f(ax)} ${f(ay)} A91 91 0 0 1 ${f(bx)} ${f(by)}" fill="none" stroke="#c4271c" stroke-width="4"/>`;
  const [cx0, cy0] = pt(0, 86), [cx1, cy1] = pt(max, 86);
  s += `<path d="M${f(cx0)} ${f(cy0)} A86 86 0 0 1 ${f(cx1)} ${f(cy1)}" fill="none" stroke="#b2b9be" stroke-opacity=".55" stroke-width=".8"/>`;
  const steps = Math.round(max / minor);
  for (let i = 0; i <= steps; i++) {
    const v = i * minor, isMajor = i % 5 === 0, red = v >= redFrom;
    const [x0, y0] = pt(v, isMajor ? 71 : 77), [x1, y1] = pt(v, 85);
    s += `<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}" stroke="${red ? '#ff6a5a' : '#e8e5d8'}" stroke-width="${isMajor ? 2.2 : 1}" stroke-linecap="butt"/>`;
    if (isMajor) {
      const [tx, ty] = pt(v, 59);
      s += `<text x="${f(tx)}" y="${f(ty)}" fill="${red ? '#ff6a5a' : '#e8e5d8'}" font-size="14" font-weight="600" font-family="Barlow Condensed,Arial Narrow,sans-serif" text-anchor="middle" dominant-baseline="central">${Math.round(v * 10) / 10}</text>`;
    }
  }
  s += `<text x="100" y="121" fill="#b2b9be" font-size="9" font-weight="500" letter-spacing=".8" font-family="Barlow Condensed,Arial Narrow,sans-serif" text-anchor="middle">m/s</text>`;
  return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;
}

// engraved degree scale on the radar bezel
function bezelSvg() {
  let t = '';
  for (let i = 0; i < 72; i++) {
    const a = i * 5 * Math.PI / 180, big = i % 6 === 0, r0 = big ? 45.9 : 47.6, r1 = 49.2;
    t += `<line x1="${(50 + r0 * Math.sin(a)).toFixed(2)}" y1="${(50 - r0 * Math.cos(a)).toFixed(2)}" x2="${(50 + r1 * Math.sin(a)).toFixed(2)}" y2="${(50 - r1 * Math.cos(a)).toFixed(2)}" stroke="#14181a" stroke-width="${big ? 0.45 : 0.25}"/>`;
  }
  return `<svg class="bezel-scale" viewBox="0 0 100 100" aria-hidden="true">${t}</svg>`;
}

// ====================================================================================
//  Mount
// ====================================================================================
// Remove an old element, then any wrapper it leaves empty.
function removeOld(el) {
  let node = el;
  while (node && node !== document.body) {
    const parent = node.parentElement;
    node.remove();
    if (!parent || parent === document.body || parent.children.length) break;
    node = parent;
  }
}

function mountHud() {
  if (document.getElementById('stormHud')) return;
  const supportsCssNesting = typeof globalThis.CSS?.supports === 'function'
    ? globalThis.CSS.supports('selector(&)')
    : false;
  if (!supportsCssNesting) console.warn('hud.js needs native CSS nesting (Chrome 112+, Safari 16.5+, Firefox 117+).');

  // 1. drop every old element that owns an id we are about to re-create
  for (const m of HTML.matchAll(/\sid="([^"]+)"/g)) {
    const old = document.getElementById(m[1]);
    if (old) removeOld(old);
  }

  // 2. font + styles
  for (const [rel, href, cross] of [['preconnect', 'https://fonts.googleapis.com'], ['preconnect', 'https://fonts.gstatic.com', true], ['stylesheet', FONT_URL]]) {
    const link = document.createElement('link');
    link.rel = rel; link.href = href;
    if (cross) link.crossOrigin = '';
    document.head.appendChild(link);
  }
  const style = document.createElement('style');
  style.id = 'stormHudStyle';
  style.textContent = CSS + EXTRA_CSS;
  document.head.appendChild(style);

  // 3. markup + generated textures
  const root = document.createElement('div');
  root.id = 'stormHud';
  root.innerHTML = HTML;
  document.body.prepend(root);
  makeTextures(root);
  root.querySelector('.map-bezel')?.insertAdjacentHTML('afterbegin', bezelSvg());

  enhance(root);
}

// Visual state only: lit tiles, warning colours, printed dial, dialogs. Driven by elements main.js already updates.
function enhance(root) {
  const $ = (id) => document.getElementById(id);
  const watch = (el, cb, opts) => { if (!el) return; cb(); new MutationObserver(cb).observe(el, opts); };
  const styleOpts = { attributes: true, attributeFilter: ['style'] };
  const textOpts = { childList: true, characterData: true, subtree: true };

  const probeInventoryPanel = $('probeInventoryPanel');
  const probeInventoryTab = $('probeInventoryTab');
  probeInventoryTab?.addEventListener('click', () => {
    const collapsed = probeInventoryPanel?.classList.toggle('is-collapsed') || false;
    probeInventoryTab.setAttribute('aria-expanded', String(!collapsed));
    probeInventoryTab.setAttribute('aria-label', `${collapsed ? 'Show' : 'Hide'} probe inventory`);
  });

  // EF tiles
  for (const name of ['tornadoTotal', 'ef1Count', 'ef2Count', 'ef3Count', 'ef4Count', 'ef5Count']) {
    const el = $(name), tile = el?.closest('.tile');
    if (!el || !tile) continue;
    watch(el, () => {
      const n = parseInt(el.textContent, 10) || 0;
      tile.classList.toggle('lit', n > 0);
      tile.classList.toggle('warn', n > 0 && (name === 'ef4Count' || name === 'ef5Count'));
    }, textOpts);
  }

  // meters
  const meter = (fillId, meterId, levelFn) => {
    const fill = $(fillId), m = $(meterId);
    if (!fill || !m) return;
    watch(fill, () => {
      const pct = parseFloat(fill.style.width);
      if (!Number.isNaN(pct)) m.dataset.level = levelFn(pct);
    }, styleOpts);
  };
  meter('healthFill', 'healthMeter', (p) => (p < 25 ? 'crit' : p < 50 ? 'warn' : 'ok'));
  meter('fuelFill', 'fuelMeter', (p) => (p <= 0 ? 'empty' : p < 20 ? 'low' : 'ok'));
  meter('radarFill', 'radarMeter', (p) => (p > 70 ? 'hot' : 'ok'));

  // printed dial follows #speedMax; screen-reader value follows #speedValue
  const face = root.querySelector('.gauge-face'), gauge = root.querySelector('.gauge');
  watch($('speedMax'), () => { if (face) face.innerHTML = gaugeFaceSvg(parseFloat($('speedMax').textContent)); }, textOpts);
  watch($('speedValue'), () => gauge?.setAttribute('aria-label', `Speedometer, ${$('speedValue').textContent} metres per second`), textOpts);

  // dialogs: roles + Escape to close
  for (const [id, title] of [['garage', 'Vehicle bay'], ['probeShop', 'Probe stores']]) {
    const m = $(id);
    m?.setAttribute('role', 'dialog');
    m?.setAttribute('aria-modal', 'true');
    m?.setAttribute('aria-label', title);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelector('#garage:not(.hidden) .close-btn, #probeShop:not(.hidden) .close-btn')?.click();
  });

  // confirm before deleting the account; capture phase runs before main.js's own handler
  root.addEventListener('click', (e) => {
    if (!e.target.closest('#deleteAccountButton')) return;
    if (!confirm('Delete your account permanently? This cannot be undone.')) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  }, true);

  // dev tools only with ?dev or localStorage.stormDev = '1'
  let dev = false;
  try { dev = new URLSearchParams(location.search).has('dev') || localStorage.getItem('stormDev') === '1'; } catch { /* storage blocked */ }
  root.classList.toggle('no-dev', !dev);
    // ---- mobile status strip ----
  watch($('healthFill'), () => { $('msHull').style.width = $('healthFill').style.width || '100%'; }, styleOpts);
  watch($('healthValue'), () => { $('msHullVal').textContent = $('healthValue').textContent; }, textOpts);
  watch($('fuelFill'), () => { $('msFuel').style.width = $('fuelFill').style.width || '100%'; }, styleOpts);
  watch($('fuelValue'), () => { $('msFuelVal').textContent = $('fuelValue').textContent; }, textOpts);
  watch($('coinCount'), () => { $('msCoins').textContent = $('coinCount').textContent; }, textOpts);

  const fsBtn = $('fullscreenButton');
  if (fsBtn && !(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)) fsBtn.style.display = 'none';

  // ---- live mobile layout ----
  const qa = $('quickActions'), lights = $('lightsToggleButton'), engine = $('engineToggleButton');
  const cluster = root.querySelector('.hud-bc'), gaugeEl = root.querySelector('.gauge');
  const hudLayer = $('hudLayer'), dashR = root.querySelector('.dash-side-r');
const applyMobile = () => {
  document.documentElement.classList.toggle('is-mobile', MOBILE);
  if (!qa || !cluster || !gaugeEl || !lights || !engine) return;
  if (MOBILE) {
    hudLayer.appendChild(qa);                       // floating stack again
    qa.prepend(lights); qa.prepend(engine);         // order: engine, lights, deploy, wiper, POV
  } else {
    cluster.insertBefore(lights, gaugeEl);
    gaugeEl.after(engine);
    cluster.insertBefore(qa, dashR);                // deploy / wiper / POV go in the dashboard
  }
};
  const recheck = () => { const m = detectMobile(); if (m !== MOBILE) { MOBILE = m; applyMobile(); } };
  window.addEventListener('resize', recheck);
  window.addEventListener('orientationchange', recheck);
  mobileMQ?.addEventListener?.('change', recheck);
  applyMobile();

  if (MOBILE) {
    $('hudMenu')?.classList.add('hidden');
    const mt = $('menuToggle');
    if (mt) { mt.textContent = '☰'; mt.setAttribute('aria-expanded', 'false'); mt.setAttribute('aria-label', 'Show menu'); }
    probeInventoryPanel?.classList.add('is-collapsed');
    probeInventoryTab?.setAttribute('aria-expanded', 'false');
    probeInventoryTab?.setAttribute('aria-label', 'Show probe inventory');
  }
}

// ====================================================================================
//  Legacy sweeps: hide leftovers of the old HUD. Bounded so they never tax the game loop
//  or hide UI added later (mark anything you want kept with data-hud-keep).
// ====================================================================================
// Selectors are guesses; run the finder snippet in the console, then put the real ones in.
const LEGACY_HIDE = [
  '#touchControls', '#probeButton', '#topBar', '#actionBar', '#bottomLeft', '#bottomRight',
  '[id*="speedo" i]', '[class*="speedo" i]',
  '[id*="nearest" i]', '[class*="nearest" i]',
];

function sweepLegacy() {
  for (const sel of LEGACY_HIDE) {
    for (const el of document.querySelectorAll(sel)) {
      if (el.closest('#stormHud') || el.contains(document.getElementById('stormHud'))) continue;
      if (el.hasAttribute('data-hud-keep')) continue;
      if (el.tagName === 'CANVAS' || el.tagName === 'BODY' || el.tagName === 'HTML') continue;
      el.style.setProperty('display', 'none', 'important');
    }
  }
}

// Old labels whose wrapper survived because it still holds the label text. Matched by visible text.
const LEGACY_TEXT = [/nearest\s*(storm|tornado)/i, /^\s*(storm|tornado)\s*dist/i];

function sweepLegacyText() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const hits = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue || !LEGACY_TEXT.some((re) => re.test(n.nodeValue))) continue;
    const el = n.parentElement;
    if (!el || el.closest('#stormHud') || el.closest('[data-hud-keep]') || ['SCRIPT', 'STYLE'].includes(el.tagName)) continue;
    hits.push(el);
  }
  for (let el of hits) {
    // climb while the parent holds nothing but this label (so we hide the whole tag, not just the text)
    while (el.parentElement && el.parentElement !== document.body &&
           !el.parentElement.querySelector('canvas, #stormHud') &&
           el.parentElement.textContent.trim().length <= el.textContent.trim().length + 12) {
      el = el.parentElement;
    }
    el.style.setProperty('display', 'none', 'important');
  }
}

// Old vehicle-name pill + clock button that sat behind the menu toggle, found by position:
// any old fixed/absolute widget wholly inside the top-left corner box. Forces layout, so it runs once.
const CORNER = { maxLeft: 220, maxTop: 80, maxW: 260, maxH: 80 };

function sweepCorner() {
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('#stormHud') || el.id === 'gameLoadingScreen' || el.closest('#gameLoadingScreen') || el.closest('[data-hud-keep]')) continue;
    if (el.tagName === 'CANVAS' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'LINK') continue;
    if (el.querySelector('canvas') || el.contains(document.getElementById('stormHud'))) continue;
    const pos = getComputedStyle(el).position;
    if (pos !== 'fixed' && pos !== 'absolute') continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.left < CORNER.maxLeft && r.top < CORNER.maxTop && r.width < CORNER.maxW && r.height < CORNER.maxH) {
      el.style.setProperty('display', 'none', 'important');
    }
  }
}

function sweepAll(withCorner = true) {
  sweepLegacy(); sweepLegacyText();
  if (withCorner) sweepCorner();
}

const inHud = (node) => (node.nodeType === 1 ? node : node.parentElement)?.closest('#stormHud');
let sweepTimer = 0, sweepCount = 0;
const MAX_SWEEPS = 5;
const sweepObserver = new MutationObserver((muts) => {
  if (muts.every((m) => inHud(m.target))) return;   // ignore our own HUD updating
  if (sweepTimer) return;
  sweepTimer = setTimeout(() => {
    sweepTimer = 0;
    sweepAll(sweepCount === 0);                      // layout-forcing corner sweep only on the first pass
    if (++sweepCount >= MAX_SWEEPS) sweepObserver.disconnect();
  }, 400);
});

mountHud();
sweepAll();
sweepObserver.observe(document.body, { childList: true, subtree: true });
setTimeout(() => sweepObserver.disconnect(), 8000);   // hard stop
