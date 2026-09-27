import os
import re
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pymongo.errors import DuplicateKeyError

from ..database import players_collection
from ..models import DevAccessUpdate, PlayerData, PlayerDocument

router = APIRouter(prefix="/api/player", tags=["player"])
USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_-]{3,16}$")


@router.post("/claim/{username}", response_model=PlayerDocument, status_code=201)
def claim_username(username: str):
    username = username.strip()
    if not USERNAME_PATTERN.match(username):
        raise HTTPException(
            status_code=400,
            detail="Callsign must be 3-16 characters: letters, numbers, - or _ only",
        )
    doc = PlayerDocument(userId=username, **PlayerData().model_dump())
    try:
        players_collection.insert_one(doc.model_dump())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="That callsign is already taken")
    return doc


@router.get("/{user_id}", response_model=PlayerDocument)
def load_player(user_id: str):
    doc = players_collection.find_one({"userId": user_id}, {"_id": 0})
    if doc is None:
        raise HTTPException(status_code=404, detail="No save found for this callsign")
    return doc


@router.put("/{user_id}", response_model=PlayerDocument)
def save_player(user_id: str, data: PlayerData):
    updated = PlayerDocument(userId=user_id, **data.model_dump())
    result = players_collection.replace_one({"userId": user_id}, updated.model_dump())
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="No save found for this callsign")
    return updated


@router.delete("/{user_id}")
def delete_player(user_id: str):
    result = players_collection.delete_one({"userId": user_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Player not found")
    return {"deleted": True}


@router.patch("/{user_id}/dev-access")
def set_dev_vehicle_access(user_id: str, data: DevAccessUpdate):
    result = players_collection.update_one(
        {"userId": user_id},
        {"$set": {"devVehicleAccess": data.enabled}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Player not found")
    return players_collection.find_one({"userId": user_id}, {"_id": 0})


@router.patch("/{user_id}/dev-friend")
def grant_dev_friend(user_id: str, dev_user_id: str):
    allowed_dev_users = {
        x.strip() for x in os.environ.get("DEV_USER_IDS", "").split(",") if x.strip()
    }

    if dev_user_id not in allowed_dev_users:
        raise HTTPException(status_code=403, detail="DEV access denied")

    doc = players_collection.find_one({"userId": user_id}, {"_id": 0})
    if doc is None:
        raise HTTPException(status_code=404, detail="Player not found")

    extra = doc.get("extra") or {}
    achievements = extra.get("achievements") or {}
    achievement_data = achievements.get("achievements") or {}

    if achievement_data.get("devs-friends", {}).get("unlocked"):
        return {"granted": False, "alreadyUnlocked": True, "player": doc}

    achievement_data["devs-friends"] = {
        "unlocked": True,
        "unlockedAt": datetime.now(timezone.utc).isoformat(),
        "unlockedSession": "DEV-GRANT",
        "secret": True,
        "reward": {
            "reputation": 0,
            "vehicle": "rainbow-neon-led-tornado-interceptor",
            "nameplate": "DEV'S FRIENDS",
        },
        "event": {"type": "dev-grant"},
    }

    achievements["achievements"] = achievement_data
    extra["achievements"] = achievements

    players_collection.update_one(
        {"userId": user_id},
        {"$set": {"extra": extra, "devVehicleAccess": True}},
    )

    updated = players_collection.find_one({"userId": user_id}, {"_id": 0})
    return {"granted": True, "alreadyUnlocked": False, "player": updated}