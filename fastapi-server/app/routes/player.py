import os
import re
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Header
from pymongo.errors import DuplicateKeyError
from pwdlib import PasswordHash

from ..database import players_collection
from ..models import (
    AuthRequest,
    DevAccessUpdate,
    PlayerData,
    PlayerDocument,
)

router = APIRouter(prefix="/api/player", tags=["player"])

USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_-]{3,16}$")

password_hash = PasswordHash.recommended()

sessions = {}


def create_session(user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    sessions[token] = user_id
    return token


def get_session_user(token: str | None) -> str:
    if not token:
        raise HTTPException(
            status_code=401,
            detail="Authentication required",
        )

    user_id = sessions.get(token)

    if not user_id:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired session",
        )

    return user_id


@router.post("/claim", response_model=dict, status_code=201)
def claim_username(data: AuthRequest):
    username = data.username.strip()

    if not USERNAME_PATTERN.match(username):
        raise HTTPException(
            status_code=400,
            detail="Callsign must be 3-16 characters: letters, numbers, - or _ only",
        )

    if len(data.password) < 6:
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 6 characters",
        )

    password_hash_value = password_hash.hash(
        data.password
    )

    player = PlayerDocument(
        userId=username,
        **PlayerData().model_dump(),
    )

    mongo_doc = player.model_dump()
    mongo_doc["passwordHash"] = password_hash_value

    try:
        players_collection.insert_one(
            mongo_doc
        )
    except DuplicateKeyError:
        raise HTTPException(
            status_code=409,
            detail="That callsign is already taken",
        )

    token = create_session(username)

    return {
        "token": token,
        "player": player,
    }


@router.post("/login", response_model=dict)
def login(data: AuthRequest):
    username = data.username.strip()

    doc = players_collection.find_one(
        {"userId": username},
        {"_id": 0},
    )

    if doc is None:
        raise HTTPException(
            status_code=401,
            detail="Invalid callsign or password",
        )

    stored_hash = doc.get("passwordHash")

    if not stored_hash:
        raise HTTPException(
            status_code=401,
            detail="This account needs to be recreated",
        )

    try:
        valid = password_hash.verify(
            data.password,
            stored_hash,
        )
    except Exception:
        valid = False

    if not valid:
        raise HTTPException(
            status_code=401,
            detail="Invalid callsign or password",
        )

    token = create_session(username)

    player_data = {
        key: value
        for key, value in doc.items()
        if key != "passwordHash"
    }

    player = PlayerDocument.model_validate(
        player_data
    )

    return {
        "token": token,
        "player": player,
    }


@router.get("/{user_id}", response_model=PlayerDocument)
def load_player(
    user_id: str,
    authorization: str | None = Header(default=None),
):
    token = None

    if authorization and authorization.startswith(
        "Bearer "
    ):
        token = authorization[7:]

    authenticated_user = get_session_user(token)

    if authenticated_user != user_id:
        raise HTTPException(
            status_code=403,
            detail="Access denied",
        )

    doc = players_collection.find_one(
        {"userId": user_id},
        {"_id": 0, "passwordHash": 0},
    )

    if doc is None:
        raise HTTPException(
            status_code=404,
            detail="No save found for this callsign",
        )

    return doc


@router.put("/{user_id}", response_model=PlayerDocument)
def save_player(
    user_id: str,
    data: PlayerData,
    authorization: str | None = Header(default=None),
):
    token = None

    if authorization and authorization.startswith(
        "Bearer "
    ):
        token = authorization[7:]

    authenticated_user = get_session_user(token)

    if authenticated_user != user_id:
        raise HTTPException(
            status_code=403,
            detail="Access denied",
        )

    existing = players_collection.find_one(
        {"userId": user_id},
        {"_id": 0},
    )

    if existing is None:
        raise HTTPException(
            status_code=404,
            detail="No save found for this callsign",
        )

    update_data = data.model_dump()

    # money is server-authoritative for multiplayer probe rewards (see
    # realtime/socket_server.py's probe_finish handler, which credits it via
    # a direct $inc) - autosave must not let the client overwrite it with
    # whatever its local, tamperable running total says. Every other field
    # here still saves exactly as the client reports it, same as before.
    update_data["money"] = existing.get("money", update_data["money"])

    players_collection.update_one(
        {"userId": user_id},
        {"$set": update_data},
    )

    updated = PlayerDocument(
        userId=user_id,
        **update_data,
    )

    return updated


@router.delete("/{user_id}")
def delete_player(
    user_id: str,
    authorization: str | None = Header(default=None),
):
    token = None

    if authorization and authorization.startswith(
        "Bearer "
    ):
        token = authorization[7:]

    authenticated_user = get_session_user(token)

    if authenticated_user != user_id:
        raise HTTPException(
            status_code=403,
            detail="Access denied",
        )

    result = players_collection.delete_one(
        {"userId": user_id}
    )

    if result.deleted_count == 0:
        raise HTTPException(
            status_code=404,
            detail="Player not found",
        )

    return {"deleted": True}


@router.patch("/{user_id}/dev-access")
def set_dev_vehicle_access(
    user_id: str,
    data: DevAccessUpdate,
    authorization: str | None = Header(default=None),
):
    token = None

    if authorization and authorization.startswith(
        "Bearer "
    ):
        token = authorization[7:]

    authenticated_user = get_session_user(token)

    if authenticated_user != user_id:
        raise HTTPException(
            status_code=403,
            detail="Access denied",
        )

    result = players_collection.update_one(
        {"userId": user_id},
        {"$set": {"devVehicleAccess": data.enabled}},
    )

    if result.matched_count == 0:
        raise HTTPException(
            status_code=404,
            detail="Player not found",
        )

    return players_collection.find_one(
        {"userId": user_id},
        {"_id": 0, "passwordHash": 0},
    )


@router.patch("/{user_id}/dev-friend")
def grant_dev_friend(
    user_id: str,
    dev_user_id: str,
    authorization: str | None = Header(default=None),
):
    token = None

    if authorization and authorization.startswith(
        "Bearer "
    ):
        token = authorization[7:]

    authenticated_user = get_session_user(token)

    if authenticated_user != user_id:
        raise HTTPException(
            status_code=403,
            detail="Access denied",
        )

    allowed_dev_users = {
        x.strip()
        for x in os.environ.get(
            "DEV_USER_IDS",
            ""
        ).split(",")
        if x.strip()
    }

    if dev_user_id not in allowed_dev_users:
        raise HTTPException(
            status_code=403,
            detail="DEV access denied",
        )

    doc = players_collection.find_one(
        {"userId": user_id},
        {"_id": 0},
    )

    if doc is None:
        raise HTTPException(
            status_code=404,
            detail="Player not found",
        )

    extra = doc.get("extra") or {}
    achievements = extra.get("achievements") or {}
    achievement_data = (
        achievements.get("achievements") or {}
    )

    if achievement_data.get(
        "devs-friends",
        {}
    ).get("unlocked"):
        return {
            "granted": False,
            "alreadyUnlocked": True,
            "player": {
                key: value
                for key, value in doc.items()
                if key != "passwordHash"
            },
        }

    achievement_data["devs-friends"] = {
        "unlocked": True,
        "unlockedAt": datetime.now(
            timezone.utc
        ).isoformat(),
        "unlockedSession": "DEV-GRANT",
        "secret": True,
        "reward": {
            "reputation": 0,
            "vehicle": "rainbow-neon-led-tornado-interceptor",
            "nameplate": "DEV'S FRIENDS",
        },
        "event": {
            "type": "dev-grant"
        },
    }

    achievements["achievements"] = achievement_data
    extra["achievements"] = achievements

    players_collection.update_one(
        {"userId": user_id},
        {
            "$set": {
                "extra": extra,
                "devVehicleAccess": True,
            }
        },
    )

    updated = players_collection.find_one(
        {"userId": user_id},
        {"_id": 0, "passwordHash": 0},
    )

    return {
        "granted": True,
        "alreadyUnlocked": False,
        "player": updated,
    }