import asyncio
import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv

load_dotenv()  # reads a local .env file when running locally; on Render you'll
# set these as real environment variables in the dashboard instead.

import socketio
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import ensure_indexes
from .routes.player import router as player_router
from .realtime.socket_server import sio, player_broadcast_loop, tornado_loop

_background_tasks: list[asyncio.Task] = []


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_indexes()  # sync call, runs once at startup - fine to await-free here
    _background_tasks.append(asyncio.create_task(player_broadcast_loop()))
    _background_tasks.append(asyncio.create_task(tornado_loop()))
    yield
    for task in _background_tasks:
        task.cancel()


app = FastAPI(title="Tornado Game API", lifespan=lifespan)

# Lock this down to your actual game's origin(s) once deployed - using "*"
# is fine for local testing but lets any website call your API.
ALLOWED_ORIGINS = os.environ.get("ALLOWED_ORIGINS", "*").split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],  # POST added for /claim
    allow_headers=["*"],
)

app.include_router(player_router)


@app.get("/health")
def health():
    return {"status": "ok"}


# The Socket.IO server wraps the FastAPI app rather than living beside it -
# this is the ASGI app you point uvicorn/gunicorn/your Procfile at instead
# of `app` directly. Your REST routes above are untouched under this wrapper.
socket_app = socketio.ASGIApp(sio, other_asgi_app=app, socketio_path="socket.io")