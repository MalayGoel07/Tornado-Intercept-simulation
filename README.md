# Tornado Interceptor

**Tornado Interceptor** is a browser-based Three.js storm-chasing game. Drive an interceptor through a procedurally generated world, track supercells on the radar, deploy probes, collect readings, upgrade vehicles, and survive tornadoes and severe weather.

The front end is a static ES-module application with no build step. A FastAPI/MongoDB service provides player accounts, save data, world seeding, and a Socket.IO realtime game world.

## Features

- Driveable vehicles with acceleration, steering, braking, damage, fuel, lights, and engine controls
- Vehicle progression through the Sedan, Probe-Truck, TIV-1, TIV-2, Dow-6, DOM3, and developer vehicles
- Garage upgrades, probe shop, repair shops, fuel stations, radar, minimap, and full-screen mode
- Procedural cities, villages, farms, industrial areas, roads, bridges, rivers, a lake, and rural routes
- Dynamic day/night lighting, stars, rain, clouds, lightning, thunder, wind dust, debris, and storm audio
- EF1-EF5 tornadoes with forming, touchdown, mature, weakening, lifting, and dissipating phases
- Tornado evolution, supercell storm cells, tornado families, multiple-vortex appearances, and developer events
- Probe types including Dot-1, Dot-5, Twist-X, and Radar, with exposure-based readings and rewards
- Optional multiplayer synchronization for players, tornadoes, probes, weather, and storm cells

## Repository layout

```text
.
├── index.html                 # login / landing page
├── start.html                 # game HUD and gameplay page
├── tutorial.html              # in-game field manual
├── css/                       # page and HUD styles
├── js/
│   ├── main.js                # Three.js scene, world, vehicles, storms, HUD, and game loop
│   ├── api.js                 # player API and autosave helpers
│   ├── network.js             # Socket.IO multiplayer client
│   ├── supercell/             # storm-cell, tornado, cloud, and physics systems
│   ├── vehicles/              # vehicle models and deployment systems
│   └── ...                    # probes, radar, buildings, roads, fuel, repair, and UI systems
├── audio/                     # vehicle, rain, tornado, thunder, and alert audio
└── fastapi-server/
    ├── requirements.txt
    ├── .env.example
    └── app/
        ├── main.py            # FastAPI app, CORS, lifespan tasks, and Socket.IO mount
        ├── database.py        # MongoDB connection and indexes
        ├── models.py          # player, vehicle, probe, and auth models
        ├── routes/player.py   # account, save, delete, and developer-access routes
        ├── routes/world.py    # process-lifetime world seed route
        └── realtime/
            ├── socket_server.py
            ├── game_state.py
            ├── probe_state.py
            ├── tornado_state.py
            └── weather.py
```

## Run locally

### Front end

Serve the repository over HTTP; do not open the HTML files directly with `file://`, because the game uses ES modules and an import map.

```bash
python -m http.server 8080
```

Open <http://localhost:8080/>.

### FastAPI backend

The local front end uses `http://127.0.0.1:8000` as its API base URL, so serve the frontend on port `8080` and the backend on port `8000`.

```bash
cd fastapi-server
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Configure `.env` with MongoDB Atlas credentials:

```env
MONGO_USERNAME=your_db_username
MONGO_PASSWORD=your_db_password
MONGO_CLUSTER=your-cluster-name.xxxxx.mongodb.net
MONGO_DB_NAME=tornado_game
ALLOWED_ORIGINS=http://localhost:8080
```

`DEV_USER_IDS` may also be set as a comma-separated allowlist for the developer-friend endpoint. The backend creates a unique `userId` index in MongoDB.

The deployed frontend API is currently selected automatically by `js/api.js` as `https://vortex-horizon.onrender.com` for non-local hosts.

## Controls

| Action | Keyboard / mouse | Touch |
|---|---|---|
| Drive and steer | `W`/`S` or arrow keys; `A`/`D` or left/right | On-screen joystick |
| Brake | Hold `Space` | Brake pedal when shown |
| Toggle engine | `E` or the HUD button | HUD button |
| Deploy or retract vehicle armor | `Q` | Deployment HUD button |
| Drop a probe | Probe button | **DROP PROBE** |
| Camera | Drag in the viewport | Drag in the viewport |
| Full screen | Full-screen HUD button | Full-screen HUD button |
| Open garage / probe shop | HUD action buttons | HUD action buttons |

Interact with gas stations and repair shops when their prompts appear. Fuel is consumed while driving, and tornadoes, lightning, severe weather, collisions, and debris can damage the current vehicle.

## Storm and world simulation

The playable world spans approximately `x=-2200..2200` and `z=-1100..3300`. The client runs a ten-minute day/night cycle and renders the terrain, roads, buildings, vegetation, water, weather, storm cells, and tornadoes.

The backend maintains up to three primary storm cells and five tornadoes globally. Cells develop, mature, produce tornadoes or rain-only storms, move across the map, emit lightning, and decay. Tornado classes use these server-side selection weights:

| Class | Weight | Size |
|---|---:|---:|
| EF1 | 15 | 1.0 |
| EF2 | 20 | 1.5 |
| EF3 | 35 | 2.5 |
| EF4 | 25 | 4.0 |
| EF5 | 5 | 6.0 |

Regular tornado appearances are weighted as cone (40%), wedge (13%), multiple-vortex (27%), or HP (20%). Multiple-vortex tornadoes contain two to five orbiting subvortices. The developer EF6 event is a separate high-EF5 event with a 25-second countdown and a dedicated lifecycle.

## Backend API and realtime protocol

### HTTP endpoints

- `GET /health` - service health check
- `POST /api/player/claim` - create a callsign and player save
- `POST /api/player/login` - authenticate an existing callsign
- `GET /api/player/{user_id}` - load the authenticated player
- `PUT /api/player/{user_id}` - save player progression
- `DELETE /api/player/{user_id}` - delete the authenticated player
- `PATCH /api/player/{user_id}/dev-access` - update the player's developer vehicle access
- `PATCH /api/player/{user_id}/dev-friend` - grant developer access when the caller is in `DEV_USER_IDS`
- `GET /api/world/seed` - return the process-lifetime world seed and server time

Callsigns must contain 3-16 letters, numbers, hyphens, or underscores. Passwords must contain at least six characters. Authentication returns a bearer token held in the server process; restarting the backend invalidates active sessions.

### Socket.IO

The realtime server accepts up to six authenticated players. It broadcasts player state at 15 Hz and advances tornado/weather state at 10 Hz. Client/server events cover player movement, tornadoes, storm cells, weather, thunder, probe deployment/removal/finishing, probe reward correction, deployment income, and developer tornado events.

Player saves are autosaved from the client after changes. Money awarded by probe completion and deployment income is credited atomically on the server so stale autosave snapshots do not overwrite those rewards.

## Development notes

- Three.js `0.180.0` and its addons are loaded from the CDN import map in the HTML entry pages.
- The frontend and backend must be served from origins allowed by `ALLOWED_ORIGINS`.
- The world seed is stable for the lifetime of one backend process; restarting the backend intentionally creates a new generated layout seed.
- This is a stylized simulation/game prototype, not a meteorological model.

## License

No license file is currently included. Confirm the intended licensing terms before redistributing or publishing derivatives.
