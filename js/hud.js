// hud.js - storm-chaser cab instrument HUD.
// Self-contained: injects its own CSS + markup, removes the old HUD elements that share
// these ids, and drives the lit/warning states. Add as the FIRST import in main.js:
//     import './hud.js';
// Needs native CSS nesting (Chrome 112+, Safari 16.5+, Firefox 117+).

const FONT_URL = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Barlow:wght@400;500;600&display=swap';

const CSS = String.raw`
#stormHud {
  --steel-800: #1d2327; --galv: #b2b9be; --paper: #e8e5d8; --yellow: #e0b62d;
  --alarm: #ff4a3a; --amber: #ffb52e; --phos: #4dff88; --lcd-bg: #0b0e0c;
  --bar-w: 210px; --g: 210px; --map: 240px;
  --safe-t: env(safe-area-inset-top, 0px); --safe-b: env(safe-area-inset-bottom, 0px);
  --safe-l: env(safe-area-inset-left, 0px); --safe-r: env(safe-area-inset-right, 0px);

  .hidden { display: none !important; }

  #hudLayer {
    position: fixed; inset: 0; z-index: 10; pointer-events: none;
    font-family: 'Barlow', 'Segoe UI', Arial, sans-serif; color: var(--paper);
    user-select: none; -webkit-user-select: none;
  }
  & button, & #joystick, & .dev-tab, & #devSidebar { pointer-events: auto; }

  /* riveted brushed-steel panel */
  .plate {
    --rivet: radial-gradient(circle, #d6dadc 0 1.1px, #66707a 1.7px, #0f1214 2.7px, transparent 3.2px);
    position: relative; padding: 10px 14px; border-radius: 5px; border: 1px solid #060808;
    background:
      var(--rivet) left 5px top 5px / 7px 7px no-repeat,
      var(--rivet) right 5px top 5px / 7px 7px no-repeat,
      var(--rivet) left 5px bottom 5px / 7px 7px no-repeat,
      var(--rivet) right 5px bottom 5px / 7px 7px no-repeat,
      repeating-linear-gradient(90deg, rgba(255,255,255,.028) 0 1px, transparent 1px 3px),
      linear-gradient(180deg, #2f383d 0%, #1f272b 55%, #181e21 100%);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.14), inset 0 -2px 5px rgba(0,0,0,.55), 0 8px 18px rgba(0,0,0,.55), 0 1px 2px rgba(0,0,0,.8);
  }
  .legend {
    font: 500 12px/1.1 'Barlow Condensed', 'Arial Narrow', sans-serif; letter-spacing: .03em; color: var(--galv);
    text-shadow: 0 1px 0 rgba(255,255,255,.07), 0 -1px 0 rgba(0,0,0,.7); white-space: nowrap;
  }
  .lcd {
    display: inline-flex; align-items: baseline; gap: 2px; min-width: 34px; justify-content: flex-end;
    padding: 2px 8px 1px; border-radius: 3px;
    background: linear-gradient(180deg, rgba(255,255,255,.07), transparent 40%), var(--lcd-bg);
    color: var(--amber); font: 600 21px/1.15 'Barlow Condensed', 'Arial Narrow', sans-serif;
    font-variant-numeric: tabular-nums; text-shadow: 0 0 7px rgba(255,181,46,.55);
    box-shadow: inset 0 2px 5px #000, inset 0 0 0 1px rgba(0,0,0,.8), 0 1px 0 rgba(255,255,255,.12);
  }
  .lcd small { font-size: 12px; opacity: .75; margin-left: 2px; }

  /* top left */
  .hud-tl { position: absolute; top: calc(12px + var(--safe-t)); left: calc(12px + var(--safe-l)); display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
  .rocker {
    width: 38px; height: 38px; border-radius: 5px; cursor: pointer; font: 700 20px/1 'Barlow Condensed', sans-serif; color: var(--paper);
    border: 1px solid #060808; background: linear-gradient(180deg, #3a444a, #1d2327); box-shadow: inset 0 1px 0 rgba(255,255,255,.2), 0 3px 8px rgba(0,0,0,.6);
  }
  .rocker:active { transform: translateY(1px); box-shadow: inset 0 2px 5px rgba(0,0,0,.7); }
  .id-plate { display: flex; flex-direction: column; gap: 7px; min-width: 176px; padding-top: 10px; }
  .stamp {
    position: absolute; top: -1px; left: 12px; transform: translateY(-50%); padding: 2px 10px 3px;
    font: 700 14px/1.1 'Barlow Condensed', sans-serif; letter-spacing: .04em; color: #17140a; background: var(--yellow);
    border: 1px solid #5a4710; border-radius: 2px; box-shadow: 0 2px 4px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.4);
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
    display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 10px; cursor: pointer; text-align: left;
    color: var(--paper); font: 500 14px/1 'Barlow Condensed', sans-serif; letter-spacing: .02em;
    border: 1px solid #070909; border-radius: 3px; background: linear-gradient(180deg, #384248, #232b30);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.16), 0 2px 3px rgba(0,0,0,.6);
  }
  #settingsPanel { display:flex; flex-direction:column; gap:10px; min-width:210px; padding:12px; pointer-events:auto; }
  #settingsPanel.hidden { display:none; }
  #settingsPanel label { display:flex; align-items:center; justify-content:space-between; gap:12px; font:500 13px 'Barlow Condensed',sans-serif; }
  #settingsPanel input[type="range"] { width:100%; accent-color:#ffb52e; }
  #settingsPanel select { width:100%; padding:6px 8px; color:var(--paper); background:#151d21; border:1px solid #566168; border-radius:3px; font:500 13px 'Barlow Condensed',sans-serif; }
  #settingsPanel .setting-row { display:flex; flex-direction:column; gap:5px; }
  #deleteAccountButton { padding:7px 9px; border:1px solid #70251f; border-radius:3px; background:#53231f; color:#fff; font:600 13px 'Barlow Condensed',sans-serif; cursor:pointer; }
  .rail-btn:hover { background: linear-gradient(180deg, #424d54, #2a343a); }
  .rail-btn:active { transform: translateY(1px); box-shadow: inset 0 2px 4px rgba(0,0,0,.7); }
  .rail-btn .actionGlyph { display: grid; place-items: center; width: 22px; height: 22px; font-size: 15px; }

  /* annunciator */
  .hud-tc { position: absolute; top: calc(12px + var(--safe-t)); left: 50%; transform: translateX(-50%) scale(.8); transform-origin: top center; display: flex; gap: 6px; padding: 9px 12px; }
  .tile {
    --c: #888; position: relative; width: 52px; height: 46px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    border-radius: 3px; border: 1px solid #040505; background: linear-gradient(180deg, #0d1012, #171c1f);
    box-shadow: inset 0 2px 6px #000, 0 1px 0 rgba(255,255,255,.1); color: #4d5459; transition: background .2s, color .2s, box-shadow .2s;
  }
  .tile-name { font: 500 12px/1 'Barlow Condensed', sans-serif; letter-spacing: .03em; }
  .tile b { font: 700 19px/1 'Barlow Condensed', sans-serif; font-variant-numeric: tabular-nums; }
  .tile.lit {
    color: #120d06; background: linear-gradient(180deg, rgba(255,255,255,.28), transparent 45%), var(--c);
    box-shadow: inset 0 0 0 1px rgba(0,0,0,.35), 0 0 14px var(--c), 0 1px 0 rgba(255,255,255,.1);
  }
  .tile.lit.warn { animation: stormHudLamp 1s steps(2, jump-none) infinite; }
  .tile-total { width: 62px; margin-right: 6px; color: var(--galv); }
  .tile-total.lit { --c: var(--amber); }

  /* radar scope */
  .hud-tr { position: absolute; top: calc(12px + var(--safe-t)); right: calc(12px + var(--safe-r)); transform: scale(.8); transform-origin: top right; display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .map-bezel {
    position: relative; width: calc(var(--map) + 30px); height: calc(var(--map) + 30px); padding: 15px; border-radius: 50%; cursor: pointer; pointer-events: auto;
    background:
      radial-gradient(circle at 50% 50%, transparent 0 calc(50% - 7px), rgba(0,0,0,.65) calc(50% - 6px) calc(50% - 4px), transparent calc(50% - 3px)),
      conic-gradient(from 30deg, #8b949a, #e6eaec, #6c757b, #cfd4d7, #5d666c, #dfe3e5, #8b949a);
    box-shadow: 0 10px 22px rgba(0,0,0,.65), inset 0 0 0 2px rgba(0,0,0,.55), inset 0 3px 3px rgba(255,255,255,.3);
  }
  .map-well { position: relative; width: 100%; height: 100%; border-radius: 50%; overflow: hidden; box-shadow: inset 0 0 0 3px #0a0c0d, inset 0 6px 14px rgba(0,0,0,.8); background: #0f1a16; }
  .map-well canvas { display: block; width: 100%; height: 100%; }
  .map-well::after { content: ''; position: absolute; inset: 0; border-radius: 50%; pointer-events: none; background: linear-gradient(155deg, rgba(255,255,255,.16) 0%, transparent 35%); }
  .map-lubber {
    position: absolute; top: 2px; left: 50%; width: 0; height: 0; transform: translateX(-50%); z-index: 2;
    border-left: 7px solid transparent; border-right: 7px solid transparent; border-top: 12px solid var(--yellow); filter: drop-shadow(0 1px 1px rgba(0,0,0,.8));
  }
  .map-readout { display: flex; gap: 14px; padding: 8px 14px; }
  .ro { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }

  /* instrument cluster */
  .hud-bc { position: absolute; bottom: calc(10px + var(--safe-b)); left: 50%; transform: translateX(-50%) scale(.7); transform-origin: bottom center; display: flex; align-items: flex-end; gap: 18px; padding: 14px 20px; }
  .dash-side { display: flex; flex-direction: column; gap: 12px; width: var(--bar-w); padding-bottom: 6px; }
  .meter { display: flex; flex-direction: column; gap: 5px; }
  .meter-head { display: flex; align-items: center; justify-content: space-between; min-height: 26px; }
  .track { position: relative; height: 16px; border-radius: 3px; overflow: hidden; background: #070909; box-shadow: inset 0 2px 4px #000, 0 1px 0 rgba(255,255,255,.12); }
  .fill {
    height: 100%; width: 100%;
    background: linear-gradient(90deg, #d4261c 0%, #d4261c 22%, #f0a21c 34%, #f0cf2a 48%, #66c23e 64%, #66c23e 100%) left / var(--bar-w) 100% no-repeat;
    box-shadow: 0 0 10px rgba(240,200,40,.35); transition: width .18s linear;
  }
  .fill-radar { background: linear-gradient(90deg, #3f8f55 0%, #66c23e 30%, #f0cf2a 55%, #f0a21c 75%, #d4261c 100%) left / var(--bar-w) 100% no-repeat; }
  .track::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: repeating-linear-gradient(90deg, transparent 0 8px, rgba(5,7,8,.92) 8px 10px); }
  .meter[data-level="warn"] .lcd { color: #ffd23a; }
  .meter[data-level="crit"] .lcd { color: var(--alarm); text-shadow: 0 0 8px rgba(255,74,58,.7); animation: stormHudLamp .8s steps(2, jump-none) infinite; }
  .meter[data-level="hot"] .track { box-shadow: inset 0 2px 4px #000, 0 0 0 1px var(--alarm), 0 0 12px rgba(255,74,58,.55); }
  .meter[data-level="low"] .lcd { color: #ffd23a; }
  .meter[data-level="empty"] .lcd { color: var(--alarm); text-shadow: 0 0 8px rgba(255,74,58,.7); animation: stormHudLamp .8s steps(2, jump-none) infinite; }
  #fuelMeter .fill { background: linear-gradient(180deg, #ffe08a, #e0b62d 55%, #9a7414); }
  #fuelMeter[data-level="low"] .track { box-shadow: inset 0 2px 4px #000, 0 0 0 1px #ffd23a, 0 0 12px rgba(255,210,58,.45); }
  #fuelMeter[data-level="empty"] .track { box-shadow: inset 0 2px 4px #000, 0 0 0 1px var(--alarm), 0 0 12px rgba(255,74,58,.55); }
  .odometer {
    display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 12px; border-radius: 3px;
    background: linear-gradient(180deg, rgba(255,255,255,.07), transparent 45%), var(--lcd-bg);
    box-shadow: inset 0 2px 5px #000, 0 1px 0 rgba(255,255,255,.12); color: var(--amber);
    font: 600 22px/1 'Barlow Condensed', sans-serif; font-variant-numeric: tabular-nums; text-shadow: 0 0 7px rgba(255,181,46,.55);
  }
  .coin-mark { font-size: 15px; opacity: .7; }

  /* speedometer */
  .gauge {
    position: relative; flex: none; width: var(--g); height: var(--g); margin-top: -34px; border-radius: 50%;
    background: radial-gradient(circle at 50% 50%, #151a1d 0 62%, #0b0e10 100%);
    box-shadow: 0 0 0 5px #8b949a, 0 0 0 7px #2a3237, 0 0 0 8px #050606, 0 10px 22px rgba(0,0,0,.65), inset 0 0 30px rgba(0,0,0,.8);
  }
  .gauge-ticks, .gauge-band { position: absolute; border-radius: 50%; -webkit-mask-composite: source-in; mask-composite: intersect; }
  .gauge-ticks {
    inset: 12px;
    background: repeating-conic-gradient(from -60deg, var(--paper) 0 1.4deg, transparent 1.4deg 10deg), repeating-conic-gradient(from -60deg, #8b9399 0 .6deg, transparent .6deg 2.5deg);
    -webkit-mask-image: conic-gradient(from -60deg, #000 0 120.7deg, transparent 120.7deg), radial-gradient(closest-side, transparent 80%, #000 81% 98%, transparent 99%);
            mask-image: conic-gradient(from -60deg, #000 0 120.7deg, transparent 120.7deg), radial-gradient(closest-side, transparent 80%, #000 81% 98%, transparent 99%);
  }
  .gauge-band {
    inset: 30px; background: conic-gradient(from 40deg, #c4271c 0 20deg, transparent 20deg);
    -webkit-mask-image: conic-gradient(from -60deg, #000 0 120.7deg, transparent 120.7deg), radial-gradient(closest-side, transparent 86%, #000 87% 100%, transparent 101%);
            mask-image: conic-gradient(from -60deg, #000 0 120.7deg, transparent 120.7deg), radial-gradient(closest-side, transparent 86%, #000 87% 100%, transparent 101%);
  }
  .gauge-min, .gauge-max { position: absolute; top: 29%; font: 600 15px/1 'Barlow Condensed', sans-serif; color: var(--paper); font-variant-numeric: tabular-nums; }
  .gauge-min { left: 16%; }
  .gauge-max { right: 13%; }
  .gauge-unit { position: absolute; top: 30%; left: 50%; transform: translateX(-50%); font: 500 13px/1 'Barlow Condensed', sans-serif; color: var(--galv); }
  .needle {
    position: absolute; left: 50%; bottom: 50%; width: 3px; height: 39%; transform-origin: 50% 100%; transform: translateX(-50%) rotate(-60deg);
    background: linear-gradient(180deg, #ff7a30, #d2430f); border-radius: 2px 2px 0 0; box-shadow: 1px 0 2px rgba(0,0,0,.65); transition: transform .11s linear; z-index: 3;
  }
  .needle::after { content: ''; position: absolute; top: 100%; left: 0; width: 100%; height: 14px; background: #d2430f; border-radius: 0 0 2px 2px; }
  .hub { position: absolute; left: 50%; top: 50%; width: 22px; height: 22px; transform: translate(-50%, -50%); border-radius: 50%; z-index: 4; background: radial-gradient(circle at 35% 30%, #e8ecee, #6c757b 55%, #1c2125); box-shadow: 0 2px 4px rgba(0,0,0,.7); }
  .gauge-read { position: absolute; left: 50%; bottom: 17%; transform: translateX(-50%); z-index: 2; min-width: 56px; font-size: 24px; }
  .glass { position: absolute; inset: 0; border-radius: 50%; pointer-events: none; z-index: 5; background: linear-gradient(160deg, rgba(255,255,255,.16) 0%, rgba(255,255,255,.03) 32%, transparent 33%), radial-gradient(circle at 50% 50%, transparent 68%, rgba(0,0,0,.35) 100%); }
  .hud-bc > .ignition { flex: none; align-self: center; margin: 0; min-width: 96px; }

  /* probe + ignition */
  .hud-br { position: absolute; right: calc(14px + var(--safe-r)); bottom: calc(14px + var(--safe-b)); display: grid; grid-template-columns: auto auto; gap: 10px 14px; align-items: end; justify-items: end; }
  .probe-plate { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; padding: 8px 12px; }
  .status-window {
    min-width: 150px; padding: 3px 10px; border-radius: 3px; background: var(--lcd-bg); color: var(--amber);
    font: 600 15px/1.2 'Barlow Condensed', sans-serif; text-shadow: 0 0 6px rgba(255,181,46,.5); box-shadow: inset 0 2px 5px #000, 0 1px 0 rgba(255,255,255,.12);
  }
  .guard-btn {
    width: 92px; height: 92px; border-radius: 50%; cursor: pointer; grid-column: 2; grid-row: 2; display: grid; place-items: center; text-align: center; border: 0;
    font: 700 15px/1.05 'Barlow Condensed', sans-serif; color: #fff4ee; text-shadow: 0 1px 1px rgba(0,0,0,.7);
    background: radial-gradient(circle at 38% 30%, #ff6a58 0 12%, #c8281d 45%, #861510 100%);
    box-shadow: 0 0 0 5px #1b1f22, 0 0 0 11px var(--yellow), 0 0 0 13px #4a3a0c, 0 10px 18px rgba(0,0,0,.7), inset 0 -6px 10px rgba(0,0,0,.35);
    transition: transform .06s, box-shadow .06s;
  }
  .guard-btn:active { transform: translateY(3px) scale(.985); box-shadow: 0 0 0 5px #1b1f22, 0 0 0 11px var(--yellow), 0 0 0 13px #4a3a0c, 0 4px 8px rgba(0,0,0,.7), inset 0 -2px 6px rgba(0,0,0,.45); }
  .ignition {
    grid-column: 1; grid-row: 2; align-self: end; margin-bottom: 8px; position: relative; padding: 11px 16px 11px 38px; cursor: pointer; border-radius: 4px;
    font: 700 15px/1 'Barlow Condensed', sans-serif; letter-spacing: .03em; color: var(--paper);
    border: 1px solid #060808; background: linear-gradient(180deg, #3a444a, #1e2529); box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 3px 8px rgba(0,0,0,.6); transition: transform .08s, box-shadow .08s;
  }
  .ignition:active:not(:disabled) { transform: translateY(2px); box-shadow: inset 0 2px 4px rgba(0,0,0,.45), 0 1px 3px rgba(0,0,0,.55); }
  .ignition::before { content: ''; position: absolute; left: 13px; top: 50%; width: 11px; height: 11px; transform: translateY(-50%); border-radius: 50%; background: radial-gradient(circle at 40% 35%, #6b4a46, #2c1512); box-shadow: inset 0 1px 2px rgba(0,0,0,.8), 0 0 0 2px #0a0c0d; }
  .ignition.is-on::before { background: radial-gradient(circle at 40% 35%, #c9ffd9, var(--phos) 55%, #168a43); box-shadow: 0 0 10px var(--phos), 0 0 0 2px #0a0c0d; }
  .ignition:disabled { opacity: .55; cursor: not-allowed; }

  /* joystick */
  #joystick {
    position: absolute; left: calc(26px + var(--safe-l)); bottom: calc(26px + var(--safe-b)); width: 130px; height: 130px; border-radius: 50%; touch-action: none; cursor: pointer;
    background: radial-gradient(circle, transparent 0 56%, rgba(0,0,0,.55) 57% 60%, transparent 61%), conic-gradient(from 30deg, #6e777d, #c4cace, #51595f, #b3b9bd, #4a5258, #bfc5c9, #6e777d);
    box-shadow: 0 8px 18px rgba(0,0,0,.6), inset 0 0 0 2px rgba(0,0,0,.6);
  }
  #joystick::before { content: ''; position: absolute; inset: 12px; border-radius: 50%; background: radial-gradient(circle at 50% 40%, #1c2226, #090b0c); box-shadow: inset 0 4px 10px #000; }
  #joystickKnob { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; transform: translate(-50%, -50%); border-radius: 50%; background: radial-gradient(circle at 35% 28%, #5b666d, #232a2e 62%, #0f1214); box-shadow: 0 5px 8px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.28); }

  /* modals */
  .modal { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; background: rgba(5,8,10,.62); backdrop-filter: blur(3px); pointer-events: auto; }
  .modal-plate { width: min(760px, calc(100vw - 28px)); max-height: calc(100vh - 40px); overflow: auto; padding: 18px 20px 20px; }
  .modal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 2px solid var(--yellow); }
  .modal-head h2 { margin: 0; font: 700 26px/1 'Barlow Condensed', sans-serif; letter-spacing: .02em; color: var(--paper); }
  .modal-sub { margin: 0 0 12px; font: 500 15px/1.2 'Barlow Condensed', sans-serif; color: var(--amber); }
  .close-btn { padding: 7px 16px; cursor: pointer; border-radius: 3px; font: 600 15px/1 'Barlow Condensed', sans-serif; color: var(--paper); border: 1px solid #060808; background: linear-gradient(180deg, #3a444a, #1e2529); box-shadow: inset 0 1px 0 rgba(255,255,255,.16); }
  #garageList, #probeShopList { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
  .vehicleCard, .probeCard { position: relative; padding: 12px 14px; border-radius: 4px; cursor: pointer; border: 1px solid #070909; background: linear-gradient(180deg, #2a3338, #1a2124); box-shadow: inset 0 1px 0 rgba(255,255,255,.1), 0 3px 6px rgba(0,0,0,.5); transition: transform .08s; }
  .vehicleCard:hover, .probeCard:hover { transform: translateY(-1px); }
  .vehicleCard h3, .probeCard h3 { margin: 0 0 8px; font: 700 20px/1 'Barlow Condensed', sans-serif; color: var(--paper); }
  .vehicleCard p, .probeCard p { margin: 3px 0; font: 400 13px/1.3 'Barlow', sans-serif; color: var(--galv); }
  .vehicleCard.equipped, .probeCard.active { border-color: var(--yellow); box-shadow: inset 0 0 0 1px var(--yellow), 0 3px 6px rgba(0,0,0,.5); }
  .vehicleCard.equipped::after { content: 'In service'; position: absolute; top: 10px; right: 10px; padding: 2px 7px; border-radius: 2px; background: var(--yellow); color: #17140a; font: 700 12px/1.1 'Barlow Condensed', sans-serif; }
  .vehicleCard.locked { filter: grayscale(.7) brightness(.78); }
  .probeCard button { margin-top: 8px; width: 100%; padding: 7px 0; cursor: pointer; border-radius: 3px; font: 700 14px/1 'Barlow Condensed', sans-serif; color: #17140a; border: 1px solid #5a4710; background: linear-gradient(180deg, #ecc83e, #c99e1a); }
  .probeCard button:disabled { opacity: .45; cursor: not-allowed; }
  #codeRedeemBox { background: rgba(0,0,0,.25) !important; border-color: rgba(255,255,255,.1) !important; }

  /* dev rail */
  .dev-tab { position: fixed; left: 0; top: 50%; transform: translateY(-50%); z-index: 30; padding: 16px 6px; cursor: pointer; background: linear-gradient(180deg, #3a444a, #1e2529); color: var(--paper); border: 1px solid #060808; border-left: 0; border-radius: 0 4px 4px 0; font: 700 18px/1 'Barlow Condensed', sans-serif; }
  #devSidebar { position: fixed; left: 0; top: 50%; transform: translate(-110%, -50%); width: 190px; z-index: 29; transition: transform .2s; }
  #devSidebar.open { transform: translate(28px, -50%); }
  .devColumnTitle { margin-bottom: 8px; font: 700 15px/1 'Barlow Condensed', sans-serif; color: var(--yellow); }
  .devTornadoButton { display: block; width: 100%; margin: 0 0 5px; padding: 7px 8px; cursor: pointer; border-radius: 3px; font: 600 14px/1 'Barlow Condensed', sans-serif; color: var(--paper); border: 1px solid #060808; background: linear-gradient(180deg, #384248, #232b30); }

  @media (max-width: 900px) {
    & { --g: 150px; --bar-w: 120px; --map: 150px; }
    .hud-bc { gap: 10px; padding: 10px 12px; }
    .gauge { margin-top: -22px; }
    .gauge-read { font-size: 19px; min-width: 44px; }
    .gauge-min, .gauge-max { font-size: 12px; }
    .gauge-unit { display: none; }
    .tile { width: 40px; height: 40px; } .tile-total { width: 46px; }
    .tile b { font-size: 16px; }
    .hud-tc { padding: 6px 8px; gap: 4px; }
    #joystick { width: 112px; height: 112px; }
    .guard-btn { width: 70px; height: 70px; font-size: 12px; }
    .map-readout, .dash-side-r { display: none; }
    .legend { font-size: 11px; }
  }
  @media (max-width: 640px) {
    .hud-bc { left: auto; right: calc(10px + var(--safe-r)); transform: none; bottom: calc(150px + var(--safe-b)); }
    .dash-side { display: none; }
    .hud-bc > .ignition { min-width: 0; padding: 10px 8px 10px 28px; font-size: 12px; }
    .hud-bc > .ignition::before { left: 10px; width: 8px; height: 8px; }
    .id-plate { min-width: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .tile.lit.warn, .meter[data-level="crit"] .lcd { animation: none; }
    .needle, .fill { transition: none; }
  }
}

@keyframes stormHudLamp { 50% { filter: brightness(.55); } }

/* deployment controls are created from main.js and use the same status-lamp language as the wiper control */
#chaserDeployButton, #tivDeploymentButton, #aivDeploymentButton {
  position: relative !important; width: 100% !important; min-height: 42px !important; padding: 11px 16px 11px 38px !important;
  cursor: pointer; text-align: left !important; border: 1px solid #060808 !important; border-radius: 4px !important;
  font: 700 15px/1 'Barlow Condensed', 'Arial Narrow', sans-serif !important; letter-spacing: .03em;
  text-align: left !important; color: var(--paper) !important;
  background: linear-gradient(180deg, #3a444a, #1e2529) !important;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 3px 8px rgba(0,0,0,.6) !important;
}
#chaserDeployButton:active, #tivDeploymentButton:active, #aivDeploymentButton:active { transform: translateY(1px); }
#chaserDeployButton .deployment-lamp, #tivDeploymentButton .deployment-lamp, #aivDeploymentButton .deployment-lamp {
  position: absolute; left: 13px; top: 50%; width: 11px; height: 11px; transform: translateY(-50%);
  border-radius: 50%; transition: background .15s, box-shadow .15s;
}
#chaserDeployButton:not([data-state="deployed"]):not([data-state="transitioning"]) .deployment-lamp,
#tivDeploymentButton:not([data-state="deployed"]):not([data-state="transitioning"]) .deployment-lamp,
#aivDeploymentButton:not([data-state="deployed"]):not([data-state="transitioning"]) .deployment-lamp {
  background: radial-gradient(circle at 40% 35%, #ffb5ad, #b52b22 55%, #4b1110);
  box-shadow: 0 0 8px rgba(255,74,58,.7), 0 0 0 2px #0a0c0d;
}
#chaserDeployButton[data-state="deployed"] .deployment-lamp,
#tivDeploymentButton[data-state="deployed"] .deployment-lamp,
#aivDeploymentButton[data-state="deployed"] .deployment-lamp {
  background: radial-gradient(circle at 40% 35%, #c9ffd9, #4dff88 55%, #168a43);
  box-shadow: 0 0 10px #4dff88, 0 0 0 2px #0a0c0d;
}
#chaserDeployButton[data-state="transitioning"] .deployment-lamp,
#tivDeploymentButton[data-state="transitioning"] .deployment-lamp,
#aivDeploymentButton[data-state="transitioning"] .deployment-lamp {
  background: radial-gradient(circle at 40% 35%, #fff2bb, #d69b20 55%, #60400d);
  box-shadow: 0 0 8px #e4ad35, 0 0 0 2px #0a0c0d;
}
#chaserDeployButton:disabled, #tivDeploymentButton:disabled, #aivDeploymentButton:disabled { filter: grayscale(.65) brightness(.7); cursor: not-allowed !important; }
`;

const HTML = String.raw`
<div id="hudLayer">

  <div class="hud-tl">
    <button id="menuToggle" class="rocker" aria-expanded="true" aria-label="Hide menu">×</button>
    <nav id="hudMenu" class="plate rail" aria-label="Game menu">
      <div class="plate id-plate">
        <div class="clock-row"><span class="legend">World time</span><span class="lcd" id="clockValue">10:00AM</span></div>
      </div>
      <button id="garageButton" class="rail-btn"><span class="actionGlyph">🚗</span><span class="rail-cap">Garage</span></button>
      <button id="probeShopButton" class="rail-btn"><span class="actionGlyph">📡</span><span class="rail-cap">Probes</span></button>
      <button id="fullscreenButton" class="rail-btn" aria-label="Enter fullscreen"><span class="actionGlyph">⛶</span><span class="rail-cap">Screen</span></button>
      <button id="settingsButton" class="rail-btn" aria-label="Open settings" aria-expanded="false"><span class="actionGlyph" aria-hidden="true"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z"/></svg></span><span class="rail-cap">Settings</span></button>
      <section id="settingsPanel" class="plate hidden" aria-label="Settings">
        <div class="setting-row"><label for="graphicsQuality"><span>Graphics quality</span></label><select id="graphicsQuality" aria-label="Graphics quality"><option value="low">Low</option><option value="mid">Mid</option><option value="high">High</option></select></div>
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
      <div class="gauge-ticks"></div>
      <div class="gauge-band"></div>
      <span class="gauge-min">0</span>
      <span class="gauge-max" id="speedMax">50</span>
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
  </section>

  <section class="hud-br">
    <div class="plate probe-plate"><span class="legend">Probe</span><span class="status-window" id="probeStatus">Probe ready</span></div>
    <button id="probeButton" class="guard-btn" aria-label="Deploy probe"><span>Drop<br>probe</span></button>
  </section>

  <div id="devSidebarTab" class="dev-tab">›</div>
  <aside id="devSidebar" class="plate">
    <div class="devColumnTitle">Storm control</div>
    <button id="devEf6Button" class="devTornadoButton">Trigger EF6 event</button>
    <div id="devTornadoButtons"></div>
  </aside>
</div>

<div id="garage" class="modal hidden">
  <div class="plate modal-plate">
    <header class="modal-head"><h2>Vehicle bay</h2><button id="garageClose" class="close-btn">Close</button></header>
    <div id="garageList"></div>
  </div>
</div>

<div id="probeShop" class="modal hidden">
  <div class="plate modal-plate">
    <header class="modal-head"><h2>Probe stores</h2><button id="probeShopClose" class="close-btn">Close</button></header>
    <p id="probeShopCapacity" class="modal-sub"></p>
    <div id="probeShopList"></div>
  </div>
</div>
`;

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

  // 1. drop every old element that owns an id we are about to re-create
  for (const m of HTML.matchAll(/\sid="([^"]+)"/g)) {
    const old = document.getElementById(m[1]);
    if (old) removeOld(old);
  }

  // 2. font + styles
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FONT_URL;
  document.head.appendChild(link);
  const style = document.createElement('style');
  style.id = 'stormHudStyle';
  style.textContent = CSS;
  document.head.appendChild(style);

  // 3. markup
  const root = document.createElement('div');
  root.id = 'stormHud';
  root.innerHTML = HTML;
  document.body.prepend(root);

  enhance();
}

// Visual state only: lit tiles and warning colours, driven by elements main.js already updates.
function enhance() {
  const $ = (id) => document.getElementById(id);
  const watch = (el, cb, opts) => { if (!el) return; cb(); new MutationObserver(cb).observe(el, opts); };

  for (const name of ['tornadoTotal', 'ef1Count', 'ef2Count', 'ef3Count', 'ef4Count', 'ef5Count']) {
    const el = $(name), tile = el?.closest('.tile');
    watch(el, () => {
      const n = parseInt(el.textContent, 10) || 0;
      tile.classList.toggle('lit', n > 0);
      tile.classList.toggle('warn', n > 0 && (name === 'ef4Count' || name === 'ef5Count'));
    }, { childList: true, characterData: true, subtree: true });
  }

  const hf = $('healthFill'), hm = $('healthMeter');
  watch(hf, () => {
    const pct = parseFloat(hf.style.width);
    if (!Number.isNaN(pct)) hm.dataset.level = pct < 25 ? 'crit' : pct < 50 ? 'warn' : 'ok';
  }, { attributes: true, attributeFilter: ['style'] });

  const rf = $('radarFill'), rm = $('radarMeter');
  watch(rf, () => { rm.dataset.level = (parseFloat(rf.style.width) || 0) > 70 ? 'hot' : 'ok'; },
    { attributes: true, attributeFilter: ['style'] });
}

// Anything left over from the old HUD that I don't know the id of: list a CSS selector for it here.
// Also catches elements other modules add after load.
// Selectors are guesses; run the finder snippet in the console, then put the real ones in.
const LEGACY_HIDE = [
  '[id*="speedo" i]', '[class*="speedo" i]',
  '[id*="nearest" i]', '[class*="nearest" i]',
];

function sweepLegacy() {
  for (const sel of LEGACY_HIDE) {
    for (const el of document.querySelectorAll(sel)) {
      if (el.closest('#stormHud') || el.contains(document.getElementById('stormHud'))) continue;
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
    if (!el || el.closest('#stormHud') || ['SCRIPT', 'STYLE'].includes(el.tagName)) continue;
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
// any old fixed/absolute widget wholly inside the top-left corner box.
const CORNER = { maxLeft: 220, maxTop: 80, maxW: 260, maxH: 80 };

function sweepCorner() {
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('#stormHud') || el.id === 'gameLoadingScreen' || el.closest('#gameLoadingScreen')) continue;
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

function sweepAll() { sweepLegacy(); sweepLegacyText(); sweepCorner(); }

const inHud = (node) => (node.nodeType === 1 ? node : node.parentElement)?.closest('#stormHud');
let sweepTimer = 0;
function scheduleSweep(muts) {
  if (muts && muts.every((m) => inHud(m.target))) return;   // ignore our own HUD updating
  if (sweepTimer) return;
  sweepTimer = setTimeout(() => { sweepTimer = 0; sweepAll(); }, 400);
}

mountHud();
sweepAll();
new MutationObserver(scheduleSweep).observe(document.body, { childList: true, subtree: true, characterData: true });
