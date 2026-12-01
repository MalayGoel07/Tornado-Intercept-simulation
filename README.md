# Tornado Interceptor

Tornado Interceptor is a browser-based storm-chasing game. Drive through a generated world, track evolving tornadoes, deploy probes, and upgrade or repair your vehicle. The frontend is built with Three.js and Vite; a FastAPI and Socket.IO backend provides player accounts, saved progress, and a shared real-time game world.

## Features

- Drivable vehicles with keyboard and touch controls, an exterior camera, and an optional first-person view
- A generated town and countryside with roads, buildings, farms, industrial areas, service locations, and destructible objects
- Moving tornadoes that evolve in strength, with cone, wedge, multiple-vortex, and high-precipitation appearances
- Radar, storm tracking, deployable probes, and coin-based rewards
- Vehicle progression, a garage, probe shop, fuel stations, and repair shops
- A shared multiplayer world with real-time player, tornado, probe, and weather updates
- An in-game field manual at `tutorial.html`

## Technology

- **Frontend:** JavaScript ES modules, Three.js, Socket.IO client, and Vite
- **Backend:** Python, FastAPI, and python-socketio
- **Player storage:** MongoDB

## Project layout

```text
.
├── index.html                    # Login and landing page
├── start.html                    # Game interface
├── tutorial.html                 # In-game field manual
├── package.json                  # Frontend scripts and dependencies
├── package-lock.json
├── vite.config.js                # Vite multi-page build configuration
├── vehicle_tier_list_by_index.md # Vehicle tier/index reference
├── css/
│   ├── start.css
│   ├── style.css
│   └── tutorial.css
├── js/
│   ├── main.js                   # Game initialization, world, and gameplay
│   ├── start.js                  # Login and landing-page behavior
│   ├── tutorial.js               # Field-manual interactions and previews
│   ├── api.js                    # Player API and save helpers
│   ├── network.js                # Socket.IO client and multiplayer state
│   ├── hud.js
│   ├── radarMap.js
│   ├── radarCockpit.js
│   ├── cockpit.js
│   ├── garage.js
│   ├── probeShop.js
│   ├── probeResearch.js
│   ├── probe.js
│   ├── remotePlayers.js
│   ├── remoteProbes.js
│   ├── repairShop.js
│   ├── Fuel.js
│   ├── settingsPage.js
│   ├── DevEvent.js
│   ├── buildings.js
│   ├── roads.js
│   ├── bypass.js
│   ├── farm.js
│   ├── industrial.js
│   ├── housekit.js
│   ├── houseDestruction.js
│   ├── farmDestruction.js
│   ├── vegetation.js
│   ├── groundcover.js
│   ├── terrain_slight.js
│   ├── streetFurniture.js
│   ├── staticColliders.js
│   ├── vehicleCollision.js
│   ├── parkedSedan.js
│   ├── debrisFlecks.js
│   ├── debrisShapes.js
│   ├── windDust.js
│   ├── windowDrops.js
│   ├── perfMonitor.js
│   ├── supercell/                # Storm cells, tornado visuals, and evolution
│   └── vehicles/                 # Vehicle models and deployment animations
├── public/
│   └── audio/                    # Game sound effects and ambience
└── fastapi-server/
    ├── requirements.txt
    ├── Procfile
    ├── .env.example
    ├── tests/
    └── app/
        ├── main.py               # FastAPI app and background loops
        ├── database.py           # MongoDB connection and indexes
        ├── models.py             # Player data models
        ├── routes/               # Player and world HTTP endpoints
        └── realtime/             # Socket.IO, game state, storms, probes, weather
```

The `js/supercell/` directory contains `ambientClouds.js`, `cellMerge.js`, `cellcloudrig.js`, `cloudNoise.js`, `stormLocal.js`, `tornadoEvolution.js`, `tornadoFunnel.js`, and `tornadoPhysics.js`. The `js/vehicles/` directory contains the vehicle implementations, including TIV-2, DOM1/2/3, DIV, Dow-6, RaXPol, TA, TITUS, and MIV3.

## Run the frontend

Install the JavaScript dependencies and start Vite from the repository root:

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). Serve the app over HTTP; opening `index.html` directly with a `file://` URL will not work with its ES modules.

To create and preview a production build:

```bash
npm run build
npm run preview
```

The Vite build includes the landing page, game page, and tutorial page. Three.js and Socket.IO client are frontend dependencies; the HTML pages also declare browser import maps for these modules.

## Run the backend locally

The backend needs Python and a MongoDB database. From the repository root:

```bash
cd fastapi-server
python -m venv .venv
```

Activate the virtual environment, then install the backend dependencies:

```bash
# macOS / Linux
source .venv/bin/activate

# Windows PowerShell
# .venv\Scripts\Activate.ps1

pip install -r requirements.txt
```

Create a local `.env` from the supplied template and set the MongoDB connection values:

```bash
cp .env.example .env
```

Set `MONGO_USERNAME`, `MONGO_PASSWORD`, and `MONGO_CLUSTER` in `.env`. `MONGO_DB_NAME` is optional and defaults to `tornado_game`. `ALLOWED_ORIGINS` can be set to a comma-separated list of frontend origins; the server also permits localhost origins for development.

Start the API and Socket.IO server:

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

When the frontend runs on `localhost` or `127.0.0.1`, `js/api.js` points it at `http://127.0.0.1:8000`. Other hostnames use the hosted API URL configured in that file. The backend imports its database settings at startup, so the required MongoDB environment variables must be present before starting it.

## Controls

| Action | Control |
| --- | --- |
| Accelerate / reverse or brake | `W` / `S` or Up / Down arrows |
| Steer | `A` / `D` or Left / Right arrows |
| Brake pedal | Hold `B` |
| Deploy a probe | `Q` or the on-screen probe button |
| Toggle the engine | `E` or the engine button |
| Refuel at a gas station | `F` |
| Repair near a repair shop | `R` |
| Toggle radar map | `M` |
| Toggle first-person view | `V` |
| Toggle lights / windshield wipers | `G` / `Z` |
| Look around | Right-click and drag; touch and drag on touchscreens |
| Open the garage / probe shop | Use the corresponding HUD buttons |

On touchscreens, use the on-screen joystick and buttons. Fullscreen is available from the HUD where the browser supports it.

## Backend API and multiplayer

The API is served by FastAPI, with Socket.IO mounted at `/socket.io`. Player routes are under `/api/player`; the world seed route is under `/api/world`.

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/player/claim` | Create an account and initial player save |
| `POST` | `/api/player/login` | Log in and receive a bearer session token |
| `GET` | `/api/player/{user_id}` | Load the authenticated player's save |
| `PUT` | `/api/player/{user_id}` | Save player progression |
| `DELETE` | `/api/player/{user_id}` | Delete the authenticated player's account |
| `PATCH` | `/api/player/{user_id}/dev-access` | Update the authenticated player's developer-vehicle access |
| `PATCH` | `/api/player/{user_id}/dev-friend` | Grant developer-vehicle access to a player (restricted by server configuration) |
| `GET` | `/api/world/seed` | Get the current server process's world-generation seed |
| `GET` | `/health` | Check API health |

Player sessions are held in server memory rather than persisted as JWTs, so restarting the backend invalidates existing sessions and players need to log in again. The shared realtime world currently allows up to six connected players.

The login and claim responses return a bearer token. Protected player routes require that token in the `Authorization: Bearer <token>` header and only allow access to the matching player ID.

## Tests

Install pytest in the backend virtual environment (it is not a runtime dependency), then run the realtime-state tests from the repository root:

```bash
python -m pip install pytest
python -m pytest fastapi-server/tests
```

## License

There is no license file in this repository. Contact the project owner before reusing or distributing the code.
