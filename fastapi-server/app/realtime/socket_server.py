import asyncio

import socketio

from .game_state import room

# async_mode="asgi" lets this run in-process alongside your existing FastAPI
# app — see main.py for how the two get combined into one ASGI app.
sio = socketio.AsyncServer(async_mode="asgi", cors_allowed_origins="*")

BROADCAST_HZ = 15
BROADCAST_INTERVAL = 1 / BROADCAST_HZ


def _extract_user_id(auth, environ) -> str | None:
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
        return False  # reject the connection — no anonymous ghosts

    room.add_player(sid, user_id)
    await sio.emit("player-joined", {"userId": user_id}, skip_sid=sid)
    return True


@sio.event
async def disconnect(sid):
    player = room.remove_player(sid)
    if player:
        await sio.emit("player-left", {"userId": player.user_id})


@sio.event
async def state(sid, payload):
    room.apply_update(sid, payload or {})


async def broadcast_loop():
    """Runs for the lifetime of the server. Started from main.py's lifespan
    so it starts/stops with the app instead of leaking a stray task."""
    while True:
        await asyncio.sleep(BROADCAST_INTERVAL)
        if room.players:
            await sio.emit("players", room.snapshot())
