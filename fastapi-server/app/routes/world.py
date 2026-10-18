import time

from fastapi import APIRouter

router = APIRouter(prefix="/api/world", tags=["world"])

# Fixed for the lifetime of this server process, so every client that loads
# while this process is running generates an identical building/tree layout
# from the same seed. Restarting the server produces a new town - that's
# intentional (think of it as "a new game world"), not a bug.
_WORLD_SEED = int(time.time())


@router.get("/seed")
def get_world_seed():
    return {"seed": _WORLD_SEED, "serverTimeMs": int(time.time() * 1000)}
