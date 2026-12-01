import time
import math
from dataclasses import dataclass, field
from typing import Dict, Optional

# Keep these bounds aligned with WORLD_BOUNDS in js/main.js.
WORLD_MIN_X, WORLD_MAX_X = -2200, 2200
WORLD_MIN_Z, WORLD_MAX_Z = -1100, 3300

# How much faster than a vehicle's rated top speed we'll tolerate before we
# discard a position update. Generous on purpose: this is not meant to catch
# a clever cheater, just to stop a corrupted/replayed packet from teleporting
# a player around the world for everyone else.
MAX_SPEED_TOLERANCE = 1.6
TORNADO_SPEED_ALLOWANCE = 120   # tornado launches/flings exceed vehicle top speed
MAX_REJECTS_BEFORE_SNAP = 4


def _finite_number(value, default: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if math.isfinite(number) else default
# Mirrors VEHICLE_TIERS[i].speed in main.js. Keep these two in sync manually
# for now — if you add a vehicle tier, add it here too.
VEHICLE_MAX_SPEEDS = {
    0: 70,   # Sedan
    1: 60,   # Probe Truck
    2: 50,   # DOM2
    3: 45,   # TIV-1
    4: 50,   # TIV-2
    5: 55,   # DOM3
    6: 45,   # Dow-6
    7: 100,   # DIV developer vehicle
    8: 40,   # DOM1
    9: 50,   # RaXPol (same top speed as Dow-6)
    10: 80,  # TA
    11: 50,  # TITUS
}

@dataclass
class PlayerState:
    user_id: str
    sid: str
    x: float = 0.0
    y: float = 0.0
    z: float = 20.0
    heading: float = 0.0
    velocity: float = 0.0
    vehicle_tier: int = 0
    vehicle_health: float = 100.0
    deployment_state: str = "retracted"
    deployment_progress: float = 0.0
    deployment_income_elapsed: float = 0.0
    last_deployment_income_at: float = field(default_factory=time.monotonic)
    dev_color_time: float = 0.0
    dev_tag_visible: bool = False
    last_update: float = field(default_factory=time.time)
    last_move_time: float = field(default_factory=time.time)
    reject_count: int = 0

    def to_public_dict(self) -> dict:
        return {
            "x": self.x,
            "y": self.y,
            "z": self.z,
            "heading": self.heading,
            "velocity": self.velocity,
            "vehicleTier": self.vehicle_tier,
            "vehicleHealth": self.vehicle_health,
            "deploymentState": self.deployment_state,
            "deploymentProgress": self.deployment_progress,
            "devColorTime": self.dev_color_time,
            "devTagVisible": self.dev_tag_visible,
        }


class GameRoom:
    """One shared storm world. A single instance serves everyone for now.

    If you ever need separate concurrent worlds/lobbies, key a dict of these
    by room id instead of using the single module-level `room` below — the
    class itself doesn't assume there's only one.
    """

    def __init__(self) -> None:
        self.players: Dict[str, PlayerState] = {}  # keyed by socket sid

    def add_player(self, sid: str, user_id: str) -> PlayerState:
        player = PlayerState(user_id=user_id, sid=sid)
        self.players[sid] = player
        return player

    def remove_player(self, sid: str) -> Optional[PlayerState]:
        return self.players.pop(sid, None)

    def apply_update(self, sid: str, payload: dict) -> bool:
        player = self.players.get(sid)
        if not player or not isinstance(payload, dict):
            return False

        now = time.time()
        # measure from the last ACCEPTED position, not the last packet
        dt = max(1e-3, now - player.last_move_time)

        x = _finite_number(payload.get("x", player.x), player.x)
        y = _finite_number(payload.get("y", player.y), player.y)
        z = _finite_number(payload.get("z", player.z), player.z)

        try:
            tier = int(payload.get("vehicleTier", player.vehicle_tier))
        except (TypeError, ValueError):
            tier = player.vehicle_tier
        if tier not in VEHICLE_MAX_SPEEDS:
            tier = player.vehicle_tier if player.vehicle_tier in VEHICLE_MAX_SPEEDS else 0
        max_speed = VEHICLE_MAX_SPEEDS.get(tier, 40) * MAX_SPEED_TOLERANCE + TORNADO_SPEED_ALLOWANCE
        dist = ((x - player.x) ** 2 + (z - player.z) ** 2) ** 0.5
        implied_speed = dist / dt

        if implied_speed > max_speed and player.reject_count < MAX_REJECTS_BEFORE_SNAP:
            # suspicious jump: keep old position for now
            player.reject_count += 1
            x, z = player.x, player.z
        else:
            # accepted (or resync after repeated rejections)
            player.reject_count = 0
            player.last_move_time = now

        x = max(WORLD_MIN_X, min(WORLD_MAX_X, x))
        z = max(WORLD_MIN_Z, min(WORLD_MAX_Z, z))

        player.x, player.y, player.z = x, y, z
        player.heading = _finite_number(payload.get("heading", player.heading), player.heading)
        player.velocity = _finite_number(payload.get("velocity", player.velocity), player.velocity)
        deployment_state = str(payload.get("deploymentState", player.deployment_state))
        if deployment_state not in {"retracted", "deploying", "deployed", "retracting"}:
            deployment_state = player.deployment_state
        if tier != player.vehicle_tier:
            # Only reset elapsed when vehicle tier actually changes,
            # not just because deployment state changed
            player.deployment_income_elapsed = 0.0
            player.last_deployment_income_at = time.monotonic()

        player.vehicle_tier = tier
        player.vehicle_health = max(0.0, min(100.0, _finite_number(payload.get("vehicleHealth", player.vehicle_health), player.vehicle_health)))
        player.deployment_state = deployment_state
        player.deployment_progress = max(0.0, min(1.0, _finite_number(payload.get("deploymentProgress", player.deployment_progress), player.deployment_progress)))
        player.dev_color_time = max(0.0, _finite_number(payload.get("devColorTime", player.dev_color_time), player.dev_color_time))
        player.dev_tag_visible = bool(payload.get("devTagVisible", player.dev_tag_visible))
        player.last_update = now
        return True

    def snapshot(self) -> dict:
        return {
    p.user_id: {
        **p.to_public_dict(),
        "userId": p.user_id,
    }
    for p in self.players.values()
}


room = GameRoom()
