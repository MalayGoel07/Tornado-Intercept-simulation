# Tornado Interceptor

A browser-based tornado interception game built with Three.js, a static front-end, and a FastAPI realtime backend. The project blends a stylized weather simulation, vehicle progression, probe deployment, and online player save/login flow into a single playable experience.

This repo is a "vibe-coded" storm-chasing prototype with a live game world, persistent player data, world generation, and multiplayer-ready networking hooks.

## Highlights

- Driveable interceptor / chase vehicle with acceleration, turning, braking, and damage states
- Procedural storm fields with multiple tornado intensity classes (EF1–EF5) and appearance types
- Coin-based progression and garage upgrades
- Probe system with different probe types and radar support
- World map with roads, buildings, rural areas, bridge routes, and a large playable area
- Login / account creation flow backed by FastAPI + MongoDB
- Real-time backend for world seed, player state, and socket-based game data

## Project structure

```text
.
├── README.md
├── index.html                 # landing screen / login screen
├── start.html                 # main gameplay shell
├── tutorial.html              # tutorial/instructions page
├── css/
│   ├── start.css
│   ├── style.css
│   └── tutorial.css
├── js/
│   ├── api.js                 # backend API helpers
│   ├── main.js                # core game logic and world simulation
│   ├── start.js               # animated title screen and login flow
│   ├── buildings.js
│   ├── DevEvent.js
│   ├── Fuel.js
│   ├── hud.js
│   ├── industrial.js
│   ├── network.js
│   ├── probeResearch.js
│   ├── radarMap.js
│   ├── remotePlayers.js
│   ├── remoteProbes.js
│   ├── repairShop.js
│   ├── reputation.js
│   ├── roads.js
│   ├── streetFurniture.js
│   ├── tutorial.js
│   └── vehicles/
│       ├── MIV3.js
│       └── TIV2.js
├── audio/
│   ├── car_driving.wav
│   ├── car_ignition.wav
│   ├── close-t2.wav
│   ├── dev_event_alarm.wav
│   ├── dev_event_radio.wav
│   ├── rain.wav
│   ├── t1.wav
│   ├── tornado.mp3
│   ├── tornadoMobile.mp3
│   └── tornadoReport.mp3
├── fastapi-server/
│   ├── .env.example
│   ├── requirements.txt
│   ├── Procfile
│   └── app/
│       ├── __init__.py
│       ├── database.py
│       ├── main.py
│       ├── models.py
│       ├── realtime/
│       │   ├── __init__.py
│       │   ├── game_state.py
│       │   ├── probe_state.py
│       │   ├── socket_server.py
│       │   ├── tornado_state.py
│       │   └── weather.py
│       └── routes/
│           ├── __init__.py
│           ├── player.py
│           └── world.py
└── .gitignore
```

## How to run locally

### 1) Front-end game

The browser app expects to be served over HTTP, not opened directly from disk. ES modules in the project will fail if opened as `file://`.

Recommended option: VS Code Live Server

1. Open the repo in VS Code
2. Install the Live Server extension
3. Right-click `index.html` and choose "Open with Live Server"

Alternative:

```bash
cd /path/to/Tornado-Intercept-simulation
python -m http.server 8000
```

Then open:

```text
http://localhost:8000/
```

### 2) API / backend server

The game checks its API base URL in `js/api.js`.

For local development, the default is:

```js
http://127.0.0.1:8000
```

Start the FastAPI backend:

```bash
cd fastapi-server
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
```

Populate `.env` with your MongoDB Atlas settings:

```env
MONGO_USERNAME=your_db_username
MONGO_PASSWORD=your_db_password
MONGO_CLUSTER=your-cluster-name.xxxxx.mongodb.net
MONGO_DB_NAME=tornado_game
ALLOWED_ORIGINS=http://localhost:8000
```

Then run:

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

If you want the frontend to talk to the local backend, keep using the default local API base URL from `js/api.js`.

## Game controls

### Keyboard / mouse

- `W / A / S / D` or arrow keys: drive vehicle
- `Space`: drop a probe
- `B`: open the garage and buy upgrades
- `Mouse drag`: rotate camera / look around
- `Right-click drag`: camera movement in the game viewport
- `F` / fullscreen button: toggle fullscreen mode (where supported)

### Mobile / touch

- On-screen joystick: drive and steer
- Probe button: deploy a probe
- HUD actions: garage, shop, and toggle menu controls

## Gameplay overview

The player is a storm chaser operating in a large map with:

- a city/town area
- farm/rural patches
- industrial zones
- roads and bridges
- several tornado spawns moving across the world
- coin rewards from successful storm monitoring and probe placement

Tornado intensity is represented by EF class:

- EF1: low-risk, smaller storm
- EF2: standard storm encounter
- EF3: larger and more dangerous
- EF4: severe storm conditions
- EF5: extreme storm threat

The game rewards players for safe storm monitoring and successful probe placement while penalizing poor positioning and sustained exposure to the storm core.

### Tornado appearance types

Tornado appearance is independent from EF intensity. An EF1–EF5 tornado can use any of these visual types:

- **Cone**: the standard funnel appearance, narrow at the ground and wider toward the cloud base.
- **Wedge**: a broad funnel with a larger ground circulation and stronger gameplay damage multiplier.
- **Multiple-Vortex**: a parent tornado with 2–5 persistent subvortices orbiting around it. Subvortices are visual components and are not separate tornado entities.
- **Rain-Wrapped**: a tornado surrounded by rain and mist. Funnel visibility follows the parent storm cell's intensity.

For regular tornadoes, the current appearance selection is uniform:

| Appearance type | Spawn chance |
|---|---:|
| Cone | 25% |
| Wedge | 25% |
| Multiple-Vortex | 25% |
| Rain-Wrapped | 25% |

These are appearance chances, not EF-rating chances. The EF rating is selected separately using the EF1–EF5 class probabilities. Developer EF6 events use the developer-event path and default to the standard cone appearance unless explicitly configured otherwise.

## Backend details

The server includes:

- FastAPI app with CORS enabled
- MongoDB-backed player storage
- JWT-like session handling for login auth flow
- world seed endpoint for map generation consistency
- socket server and realtime loops for weather and player state updates

Relevant API endpoints include:

- `POST /api/player/claim`
- `POST /api/player/login`
- `GET /api/player/{user_id}`
- `PUT /api/player/{user_id}`
- `GET /api/world/seed`

## Notes

- The project uses a static HTML/JS front-end and is intended to be served through a browser environment.
- The sampled world and simulation are intentionally stylized and do not aim to be a realistic weather model.
- The repo is a prototype / game prototype, with several systems still evolving.

## License

No explicit license file is included in the repository. If you plan to reuse or distribute this project, confirm the desired licensing terms before publishing or forking it.

## Development status

This project is a functional prototype with a strong game-loop and simulation focus. It is suitable for experimentation, local play, and iterative feature work.

---

Original README summary: the project started as a "pure code, no-build-step Three.js prototype" and has since grown into a more complete browser game with a backend login and data layer.
