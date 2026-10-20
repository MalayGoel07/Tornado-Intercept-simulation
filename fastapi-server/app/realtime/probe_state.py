from dataclasses import dataclass, field
from typing import Dict, List, Optional

# Physical probes need close storm exposure; Radar probes use their longer scan range.
PROBE_RADIUS_BASE = 44.5
RADAR_PROBE_RANGE = 1200.0

# Mirrors the .reward field on TORNADO_CLASSES in main.js.
TORNADO_CLASS_REWARD = {
    "EF1": 100,
    "EF2": 400,
    "EF3": 800,
    "EF4": 2000,
    "EF5": 4000,
    "EF6": 25000,
}

CLASS_RANK = {
    "EF1": 1,
    "EF2": 2,
    "EF3": 3,
    "EF4": 4,
    "EF5": 5,
    "EF6": 6,
}

RADAR_REWARDS = {
    "EF1": 5000,
    "EF2": 10000,
    "EF3": 15000,
    "EF4": 20000,
    "EF5": 25000,
    "EF6": 50000,
}

# Mirrors PROBE_SPECS[...].dataValue in probeResearch.js.
PROBE_DATA_VALUE = {"dot1": 0.90, "dot5": 1.00, "twistX": 1.10, "radar": 2.0}

# Mirrors the reward multiplier and MAX_TOTAL_MULT in probeResearch.js (the client's own cap on reward
# per tornado). Seconds of exposure needed for ~100% quality credit is a
# deliberately simple stand-in for the client's much richer quality formula -
# this only needs to be a reasonable CEILING, not an exact match.
PROBE_REWARD_MULTIPLIER = 2
MAX_TOTAL_MULT = 1.25
QUALITY_TARGET_SECONDS = 25


@dataclass
class ProbeInfo:
    id: str
    owner: str
    probe_type: str
    x: float
    z: float
    exposure_seconds: float = 0.0
    max_class_seen: Optional[str] = None

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "owner": self.owner,
            "probeType": self.probe_type,
            "x": self.x,
            "z": self.z,
        }


class ProbeRoom:
    def __init__(self) -> None:
        self.probes: Dict[str, ProbeInfo] = {}

    def add(self, probe_id: str, owner: str, probe_type: str, x: float, z: float) -> None:
        self.probes[probe_id] = ProbeInfo(id=probe_id, owner=owner, probe_type=probe_type, x=x, z=z)

    def remove(self, probe_id: str) -> None:
        self.probes.pop(probe_id, None)

    def remove_all_for_owner(self, owner: str) -> List[str]:
        to_remove = [pid for pid, p in self.probes.items() if p.owner == owner]
        for pid in to_remove:
            del self.probes[pid]
        return to_remove

    def update_exposure(self, dt: float, tornadoes: Dict[str, "TornadoState"]) -> None:
        """Called every tornado tick. Independently tracks, for each
        deployed probe, how long it's spent near which tornado class -
        using the server's own authoritative tornado positions, not
        anything the client reports about itself."""
        for p in self.probes.values():
            nearest = None
            nearest_dist = float("inf")
            for t in tornadoes.values():
                d = ((p.x - t.x) ** 2 + (p.z - t.z) ** 2) ** 0.5
                if d < nearest_dist:
                    nearest_dist = d
                    nearest = t
            if nearest is None:
                continue
            exposure_radius = (
                RADAR_PROBE_RANGE
                if p.probe_type == "radar"
                else PROBE_RADIUS_BASE * nearest.size
            )
            if nearest_dist <= exposure_radius:
                p.exposure_seconds += dt
                rank = CLASS_RANK.get(nearest.class_name, 0)
                if p.max_class_seen is None or rank > CLASS_RANK.get(p.max_class_seen, 0):
                    p.max_class_seen = nearest.class_name

    def compute_reward_cap(self, probe: ProbeInfo) -> float:
        if not probe.max_class_seen:
            return 0.0

        if probe.probe_type == "radar":
            radar_target = RADAR_REWARDS.get(probe.max_class_seen, 0)
            rank = CLASS_RANK.get(probe.max_class_seen, 0)
            quality = min(1.0, probe.exposure_seconds / 90.0) * (
                0.4 + 0.6 * min(1.0, rank / 5.0)
            )
            return radar_target * PROBE_REWARD_MULTIPLIER * quality

        quality = min(1.0, probe.exposure_seconds / QUALITY_TARGET_SECONDS)
        tornado_reward = TORNADO_CLASS_REWARD.get(probe.max_class_seen, 0)
        data_value = PROBE_DATA_VALUE.get(probe.probe_type, 0.9)
        return data_value * tornado_reward * MAX_TOTAL_MULT * PROBE_REWARD_MULTIPLIER * quality

    def snapshot(self) -> dict:
        return {pid: p.to_public_dict() for pid, p in self.probes.items()}


probe_room = ProbeRoom()
