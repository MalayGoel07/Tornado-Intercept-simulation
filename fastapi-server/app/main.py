import asyncio
import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv

load_dotenv()

import socketio
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import ensure_indexes
from .routes.player import router as player_router
from .routes.world import router as world_router
from .realtime.socket_server import (
    sio,
    player_broadcast_loop,
    tornado_loop,
)

_background_tasks: list[asyncio.Task] = []


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_indexes()

    _background_tasks.append(
        asyncio.create_task(player_broadcast_loop())
    )

    _background_tasks.append(
        asyncio.create_task(tornado_loop())
    )

    yield

    for task in _background_tasks:
        task.cancel()


app = FastAPI(
    title="Tornado Game API",
    lifespan=lifespan,
)


ALLOWED_ORIGINS = os.environ.get(
    "ALLOWED_ORIGINS",
    "*",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=[
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
    ],
    allow_headers=["*"],
)


app.include_router(player_router)
app.include_router(world_router)


@app.get("/health")
def health():
    return {"status": "ok"}


# Mount Socket.IO into FastAPI.
socket_app = socketio.ASGIApp(
    sio,
    socketio_path="socket.io",
)

app.mount(
    "/socket.io",
    socket_app,
)