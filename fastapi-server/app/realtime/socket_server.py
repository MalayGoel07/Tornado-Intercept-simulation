import asyncio

import socketio

from .game_state import room
from .tornado_state import tornado_room

sio = socketio.AsyncServer(async_mode="asgi", cors_allowed_origins="*")

PLAYER_BROADCAST_HZ = 15
PLAYER_BROADCAST_INTERVAL = 1 / PLAYER_BROADCAST_HZ

TORNADO_TICK_HZ = 10
TORNADO_TICK_INTERVAL = 1 / TORNADO_TICK_HZ


def _extract_user_id(auth, environ):
    if isinstance(auth, dict) and auth.get("userId"):
        return str(auth["userId"])
    query = environ.get("QUERY_STRING", "")
    for part in query.split("&"):
        if part.startswith("uid="):
            return part.split("=", 1)[1]
    return None


@sio.event
async def connect(sid, environ, auth):
    user_id = _extract_user_id(auth, environ)
    if not user_id:
        return False  # reject the connection - no anonymous ghosts

    room.add_player(sid, user_id)
    await sio.emit("player-joined", {"userId": user_id}, skip_sid=sid)
    # send the new connection everything currently in the world immediately,
    # rather than making them wait up to one tick for the next broadcast
    await sio.emit("tornadoes", tornado_room.snapshot(), to=sid)
    return True


@sio.event
async def disconnect(sid):
    player = room.remove_player(sid)
    if player:
        await sio.emit("player-left", {"userId": player.user_id})


@sio.event
async def state(sid, payload):
    room.apply_update(sid, payload or {})


async def player_broadcast_loop():
    while True:
        await asyncio.sleep(PLAYER_BROADCAST_INTERVAL)
        if room.players:
            await sio.emit("players", room.snapshot())


async def tornado_loop():
    while True:
        await asyncio.sleep(TORNADO_TICK_INTERVAL)
        tornado_room.tick(TORNADO_TICK_INTERVAL)
        await sio.emit("tornadoes", tornado_room.snapshot())


# Kept for backwards compatibility with the name used in main.py's Phase 1 lifespan.
broadcast_loop = player_broadcast_loop