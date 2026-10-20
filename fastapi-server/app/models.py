from typing import Any

from pydantic import BaseModel, Field


class ProbeInventory(BaseModel):
    dot1: int = 0
    dot5: int = 0
    twistX: int = 0
    radar: int = 0


class ProbeUnit(BaseModel):
    id: str
    type: str
    hp: float


class VehicleState(BaseModel):
    fuel: float = 0
    health: float = 100
    probeInventory: list[ProbeUnit] = Field(default_factory=list)


class PlayerData(BaseModel):
    level: int = 1
    money: int = 2000
    unlockedTiers: list[int] = Field(
        default_factory=lambda: [0]
    )
    currentTierIndex: int = 0
    vehicleHealth: float = 100
    redeemedCodes: list[str] = Field(
        default_factory=list
    )
    probeInventory: ProbeInventory = Field(
        default_factory=ProbeInventory
    )
    vehicleStates: dict[str, VehicleState] = Field(default_factory=dict)
    extra: dict[str, Any] = Field(
        default_factory=dict
    )
    devVehicleAccess: bool = False


class PlayerDocument(PlayerData):
    userId: str


class AuthRequest(BaseModel):
    username: str
    password: str


class DevAccessUpdate(BaseModel):
    enabled: bool
