import asyncio
import os
import sys
from contextlib import asynccontextmanager

from dotenv import load_dotenv

load_dotenv()

import socketio
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import ensure_indexes
from .realtime.socket_server import broadcast_loop, sio
from .routes.player import router as player_router

# Fix for Windows asyncio loop selection when running Socket.IO with Uvicorn
if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

_broadcast_task: asyncio.Task | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _broadcast_task

    # Offload synchronous/blocking DB index setup to a separate thread pool
    # so it does not block the asyncio event loop during startup.
    await asyncio.to_thread(ensure_indexes)

    _broadcast_task = asyncio.create_task(broadcast_loop())
    yield
    if _broadcast_task:
        _broadcast_task.cancel()


app = FastAPI(title="Tornado Game API", lifespan=lifespan)

ALLOWED_ORIGINS = os.environ.get("ALLOWED_ORIGINS", "*").split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["*"],
)

app.include_router(player_router)


@app.get("/health")
def health():
    return {"status": "ok"}


socket_app = socketio.ASGIApp(sio, other_asgi_app=app, socketio_path="socket.io")