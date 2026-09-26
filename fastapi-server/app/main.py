import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv

load_dotenv()  # reads a local .env file when running locally; on Render you'll
# set these as real environment variables in the dashboard instead.

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import ensure_indexes
from .routes.player import router as player_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_indexes()  # sync call, runs once at startup — fine to await-free here
    yield


app = FastAPI(title="Tornado Game API", lifespan=lifespan)

# Lock this down to your actual game's origin(s) once deployed — using "*"
# is fine for local testing but lets any website call your API.
ALLOWED_ORIGINS = os.environ.get("ALLOWED_ORIGINS", "*").split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "PUT","PATCH", "DELETE"],  # POST added for /claim
    allow_headers=["*"],
)

app.include_router(player_router)


@app.get("/health")
def health():
    return {"status": "ok"}
