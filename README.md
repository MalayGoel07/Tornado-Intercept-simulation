# Tornado Interceptor — Prototype

A pure code, no-build-step Three.js prototype. Everything lives in `main.js` — no Godot editor, no bundler.

## How to run it in VS Code

ES modules need to be served over `http://`, not opened directly as a file — browsers block module imports from `file://`.

1. Open this folder in VS Code.
2. Install the **Live Server** extension (by Ritwick Dey) from the Extensions tab.
3. Right-click `index.html` → **Open with Live Server**.
4. Your browser opens the game automatically. Edit any file, save, and it hot-reloads.

## Controls

- **W/A/S/D or Arrow keys** — drive
- **SPACE** — drop a probe (scores big inside the green ring near the tornado, a little in the red danger ring, nothing outside it)
- **B** — open the garage to spend coins on a faster vehicle with better radar range
- **AIV DEPLOY / RETRACT** — lower or raise the AIV's four ground spikes; EF4 winds can shift it slightly and EF5 winds can drag it much farther
- **Mobile joystick** — drive and turn
- **DROP PROBE** — drop the selected probe on touch devices
- **Menu button** — collapse or show the HUD sidebar
- **Fullscreen button** — enter or exit fullscreen; rotate mobile devices to landscape for the best view

## What's already working

- Drivable vehicle with hold-to-accelerate, weight-based deceleration, turning, and custom hill-climbing slope response
- Expanded world with northwest lab, three outlying villages, an industrial park, low hills, and a protected river-to-lake route with a raised road bridge
- Rural farmland spread across the east and west, with windmills arranged in widely separated groups of five or six
- Up to 3 tornadoes, each with an 8-12 minute mature lifetime; they spawn near any edge of the expanded world and move toward either city at a randomized 6-9 m/s
- Tornado classes with weighted chances: EF1 35% (0.5x size, 200 coins), EF2 30% (1x, 400 coins), EF3 20% (1.5x, 600 coins), EF4 10% (2x, 800 coins), and EF5 5% (2.5x, 1000 coins)
- 1000 coins earned by dropping probes in the storm's scoring zones
- Probe drop mechanic with a cooldown
- 3-tier garage system (Beater Truck → Chase Rig → Armored Interceptor) with real stat differences: speed, turn rate, radar range, probe capacity
- Follow camera, HUD with coin count, storm distance, and a radar bar

## Natural next steps

- Swap the kinematic driving for a real physics vehicle (cannon-es or Rapier) once you want proper collisions/suspension
- Tune tornado damage, vehicle health, and respawn balancing
- Use `probeCapacity` from the vehicle tier — right now it's stored but not consumed per-probe
- Swap boxes/cones for real models (glTF) once the loop feels good
- Save coins/unlocked vehicles to `localStorage` so progress persists between sessions
"# Tornado-Intercept-simulation" 
