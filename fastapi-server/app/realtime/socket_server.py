import asyncio
import math
import random
import time
import re

import socketio
from ..database import players_collection
from ..routes.player import get_session_user
from .game_state import room
from .tornado_state import tornado_room
from .probe_state import probe_room
from ..realtime import weather

sio = socketio.AsyncServer(async_mode="asgi", cors_allowed_origins="*")

MAX_PLAYERS = 6
PLAYER_BROADCAST_HZ = 15
PLAYER_BROADCAST_INTERVAL = 1 / PLAYER_BROADCAST_HZ
TORNADO_TICK_HZ = 10
TORNADO_TICK_INTERVAL = 1 / TORNADO_TICK_HZ
DOW_DEPLOYMENT_INCOME_PER_SECOND = 50
TIV_DEPLOYMENT_INCOME_PER_SECOND = 75
DIV_DEPLOYMENT_INCOME_PER_SECOND = 100
DOM3_DEPLOYMENT_INCOME_PER_SECOND = 60
DOM2_DEPLOYMENT_INCOME_PER_SECOND = 50
DOM1_DEPLOYMENT_INCOME_PER_SECOND = 40
TA_DEPLOYMENT_INCOME_PER_SECOND = 30
TIV1_DEPLOYMENT_INCOME_PER_SECOND = 37 
RAX_DEPLOYMENT_INCOME_PER_SECOND = 40
TITUS_DEPLOYMENT_INCOME_PER_SECOND = 30
INCOME_RANGE_PER_SIZE = 100

async def _credit_player_coins(user_id: str, amount: int) -> None:
    if amount <= 0:
        return
    loop = asyncio.get_event_loop()
    await loop.run_in_executor(None, lambda: players_collection.update_one({"userId": user_id}, {"$inc": {"money": amount}}))

@sio.event
async def connect(sid, environ, auth):
    if not isinstance(auth, dict):
        return False
    token = auth.get("token")
    if not token:
        return False
    try:
        user_id = get_session_user(str(token))
    except Exception:
        return False
    if len(room.players) >= MAX_PLAYERS:
        raise socketio.exceptions.ConnectionRefusedError(f"Server full (max {MAX_PLAYERS} players)")
    room.add_player(sid, user_id)
    tornado_room.set_active_players(len(room.players))
    await sio.emit("weather", weather.payload(), to=sid)
    await sio.emit("player-joined", {"userId": user_id}, skip_sid=sid)
    await sio.emit("tornadoes", tornado_room.snapshot(), to=sid)
    await sio.emit("storm_cells", tornado_room.cells_snapshot(), to=sid)
    await sio.emit("probes", probe_room.snapshot(), to=sid)
    await sio.emit("dev_event", tornado_room.dev_event_snapshot(), to=sid)
    return True

@sio.event
async def disconnect(sid):
    player = room.remove_player(sid)
    tornado_room.set_active_players(len(room.players))
    if player:
        await sio.emit("player-left", {"userId": player.user_id})
        removed_probe_ids = probe_room.remove_all_for_owner(player.user_id)
        if removed_probe_ids:
            await sio.emit("probes", probe_room.snapshot())

@sio.event
async def state(sid, payload):
    data = payload or {}
    if "vehicleTier" in data:
        try:
            data["vehicleTier"] = int(data["vehicleTier"])
        except (ValueError, TypeError):
            data["vehicleTier"] = 0
    room.apply_update(sid, data)

@sio.event
async def deployment_income_tick(sid):
    player = room.players.get(sid)
    if not player:
        return

    now = time.monotonic()
    elapsed = max(0.0, min(now - player.last_deployment_income_at, 1.0))
    player.last_deployment_income_at = now

    reward_rate = 0
    tornadoes = list(tornado_room.tornadoes.values())
    if ( player.vehicle_tier == 6 and player.deployment_state == "deployed" and tornadoes):
        reward_rate = DOW_DEPLOYMENT_INCOME_PER_SECOND
    elif player.vehicle_tier == 9 and player.deployment_state == "deployed" and tornadoes:
        reward_rate = RAX_DEPLOYMENT_INCOME_PER_SECOND
    elif player.vehicle_tier in (2, 3, 4, 5, 7, 8, 10, 11) and player.deployment_state == "deployed":
        in_range = any( math.hypot(player.x - tornado.x, player.z - tornado.z) <= INCOME_RANGE_PER_SIZE * tornado.size for tornado in tornadoes)
        if in_range:
            reward_rate = {
                2: DOM2_DEPLOYMENT_INCOME_PER_SECOND,
                3: TIV1_DEPLOYMENT_INCOME_PER_SECOND,
                4: TIV_DEPLOYMENT_INCOME_PER_SECOND,
                5: DOM3_DEPLOYMENT_INCOME_PER_SECOND,
                7: DIV_DEPLOYMENT_INCOME_PER_SECOND,
                8: DOM1_DEPLOYMENT_INCOME_PER_SECOND,
                10:TA_DEPLOYMENT_INCOME_PER_SECOND,
                11: TITUS_DEPLOYMENT_INCOME_PER_SECOND,
            }[player.vehicle_tier]

    if reward_rate == 0:
        # Do NOT reset elapsed time - income progress should persist
        # as long as vehicle remains deployed. Only credit when conditions met.
        return

    player.deployment_income_elapsed += elapsed
    seconds_passed = int(player.deployment_income_elapsed)
    if seconds_passed == 0:
        return

    player.deployment_income_elapsed -= seconds_passed
    amount = seconds_passed * reward_rate
    await _credit_player_coins(player.user_id, amount)
    await sio.emit(
        "deployment_income_credited",
        {"amount": amount},
        to=sid,
    )

@sio.event
async def dev_event_trigger(sid, payload):
    player = room.players.get(sid)
    if not player:
        return
    data = payload or {}
    code = str(data.get("code", "")).strip().upper()
    if code != "DEVSTORM-EF6-9X4Q":
        await sio.emit("dev_event_result", {"ok": False, "message": "Invalid DEV event code."}, to=sid)
        return
    if tornado_room.dev_event_state != "idle":
        await sio.emit("dev_event_result", {"ok": False, "message": "Dev event already in progress."}, to=sid)
        return
    started = tornado_room.start_dev_event(player.x, player.z)
    if not started:
        return
    await sio.emit("dev_event", tornado_room.dev_event_snapshot())
    await sio.emit("dev_event_result", {"ok": True, "message": "High EF5 event armed."}, to=sid)

@sio.event
async def dev_tornado_spawn(sid, payload):
    player = room.players.get(sid)
    if not player or not payload:
        return
    tornado_class = str(payload.get("tornadoClass", "")).strip().upper()
    allowed = {"EF1", "EF2", "EF3", "EF4", "EF5"}
    if tornado_class not in allowed:
        await sio.emit("dev_tornado_spawn_result", {"ok": False, "message": "Invalid DEV tornado class."}, to=sid)
        return
    started = tornado_room.spawn_manual_dev_tornado(tornado_class, *tornado_room.random_spawn_position())
    if not started:
        await sio.emit("dev_tornado_spawn_result", {"ok": False, "message": "Unable to spawn DEV tornado."}, to=sid)
        return
    await sio.emit("tornadoes", tornado_room.snapshot())
    await sio.emit("dev_tornado_spawn_result", {"ok": True, "className": tornado_class}, to=sid)

@sio.event
async def probe_deploy(sid, payload):
    player = room.players.get(sid)
    if not player or not isinstance(payload, dict):
        return
    probe_id = str(payload.get("id", ""))
    if not probe_id or len(probe_id) > 100 or not re.fullmatch(r"[A-Za-z0-9_-]+", probe_id):
        return
    probe_type = str(payload.get("probeType", "dot1"))
    if probe_type not in {"dot1", "dot5", "twistX", "radar"}:
        return
    try:
        x = float(payload.get("x"))
        z = float(payload.get("z"))
    except (TypeError, ValueError):
        return
    if not math.isfinite(x) or not math.isfinite(z):
        return
    if not (-2200 <= x <= 2200 and -1100 <= z <= 3300):
        return
    existing = probe_room.probes.get(probe_id)
    if existing and existing.owner != player.user_id:
        return
    probe_room.add(probe_id, player.user_id, probe_type, x, z)
    await sio.emit("probes", probe_room.snapshot())

@sio.event
async def probe_remove(sid, payload):
    player = room.players.get(sid)
    if not player or not isinstance(payload, dict):
        return
    probe_id = str(payload.get("id", ""))
    if not probe_id:
        return
    probe = probe_room.probes.get(probe_id)
    if not probe or probe.owner != player.user_id:
        return
    probe_room.remove(probe_id)
    await sio.emit("probes", probe_room.snapshot())

@sio.event
async def probe_finish(sid, payload):
    player = room.players.get(sid)
    if not player or not isinstance(payload, dict):
        return
    probe_id = str(payload.get("id", ""))
    try:
        claimed_reward = float(payload.get("claimedReward", 0) or 0)
    except (TypeError, ValueError):
        claimed_reward = 0.0
    if not math.isfinite(claimed_reward):
        claimed_reward = 0.0
    info = probe_room.probes.get(probe_id)
    if not info or info.owner != player.user_id:
        return
    awarded = 0
    reward_cap = probe_room.compute_reward_cap(info)
    awarded = int(max(0, min(claimed_reward, reward_cap)))
    if awarded > 0:
        await _credit_player_coins(player.user_id, awarded)
    probe_room.remove(probe_id)
    await sio.emit("probes", probe_room.snapshot())
    await sio.emit("probe_credited", {"id": probe_id, "awarded": awarded}, to=sid)

async def player_broadcast_loop():
    while True:
        await asyncio.sleep(PLAYER_BROADCAST_INTERVAL)
        if room.players:
            await sio.emit("players", room.snapshot())

async def tornado_loop():
    last = time.monotonic()
    cells_broadcast_elapsed = 1.0
    while True:
        await asyncio.sleep(TORNADO_TICK_INTERVAL)
        now = time.monotonic()
        dt = min(now - last, 0.5)
        last = now
        cells_broadcast_elapsed += dt
        spawned=tornado_room.tick(dt)
        if spawned and not weather.state["raining"] and random.random()<0.5:
            weather.start_rain()
            await sio.emit("weather",weather.payload())
        probe_room.update_exposure(dt, tornado_room.tornadoes)
        if room.players:
            await sio.emit("tornadoes", tornado_room.snapshot())
            await sio.emit("dev_event", tornado_room.dev_event_snapshot())
            if cells_broadcast_elapsed >= 1.0:
                await sio.emit("storm_cells", tornado_room.cells_snapshot())
                cells_broadcast_elapsed = 0.0

def get_positions():
    return [(player.x, player.z) for player in room.players.values()]

broadcast_loop = player_broadcast_loop
