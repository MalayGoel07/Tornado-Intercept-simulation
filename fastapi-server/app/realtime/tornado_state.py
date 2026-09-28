
import math
import random
import uuid
from dataclasses import dataclass
from typing import Dict, Optional

WORLD_HALF_SIZE = 1100
PERIMETER_MARGIN = 100
CHECK_INTERVAL = 90
MAX_PRIMARY = 3
EXTRA_SPAWN_CHANCE_1 = 0.30
EXTRA_SPAWN_CHANCE_2 = 0.10
DIRECTION_INTERVAL = 20
DIRECTION_CHANCE = 0.5
MAX_DIRECTION_CHANGE = math.radians(30)
SPEED_INTERVAL = 30

TORNADO_CLASSES = [
    {"name": "EF1", "chance": 15, "size": 0.5},
    {"name": "EF2", "chance": 25, "size": 1.0},
    {"name": "EF3", "chance": 35, "size": 1.75},
    {"name": "EF4", "chance": 20, "size": 3.0},
    {"name": "EF5", "chance": 5, "size": 5.0},
]

DEV_EF6_CLASS = {"name": "EF6", "chance": 0, "size": 9.5}
DEV_EVENT_COUNTDOWN = 25.0

DEV_EVENT_LIFECYCLE = {
    "formDuration": 6.0,
    "touchdownDuration": 4.0,
    "matureDuration": 420.0,
    "weakenDuration": 8.0,
    "liftDuration": 8.0,
    "dissipateDuration": 5.0,
}

def choose_tornado_class() -> dict:
    roll = random.random() * 100
    total = 0.0
    for tornado_class in TORNADO_CLASSES:
        total += tornado_class["chance"]
        if roll < total:
            return tornado_class
    return TORNADO_CLASSES[0]

def smoothstep(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)

def spawn_point_and_direction():
    perimeter = WORLD_HALF_SIZE - PERIMETER_MARGIN
    sides = ["north", "south", "east", "west"]
    spawn_side = random.choice(sides)
    target_side = random.choice([side for side in sides if side != spawn_side])

    def edge_point(side, along):
        if side == "north":
            return along, -perimeter
        if side == "south":
            return along, perimeter
        if side == "east":
            return perimeter, along
        return -perimeter, along

    sx, sz = edge_point(spawn_side, random.uniform(-perimeter, perimeter))
    tx, tz = edge_point(target_side, random.uniform(-perimeter, perimeter))
    dx = tx - sx
    dz = tz - sz
    length = math.hypot(dx, dz) or 1.0
    return sx, sz, dx / length, dz / length

@dataclass
class TornadoState:
    id: str
    class_name: str
    size: float
    x: float
    z: float
    dir_x: float
    dir_z: float
    speed: float
    spin_direction: int
    form_duration: float
    touchdown_duration: float
    mature_duration: float
    weaken_duration: float
    lift_duration: float
    dissipate_duration: float
    age: float = 0.0
    state: str = "forming"
    state_timer: float = 0.0
    touchdown_progress: float = 0.0
    lift_progress: float = 0.0
    direction_timer: float = 0.0
    speed_timer: float = 0.0
    is_dev_event: bool = False
    core_hold_time: float = 0.0

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "className": self.class_name,
            "size": self.size,
            "x": self.x,
            "z": self.z,
            "dirX": self.dir_x,
            "dirZ": self.dir_z,
            "speed": self.speed,
            "spinDirection": self.spin_direction,
            "age": self.age,
            "state": self.state,
            "touchdownProgress": self.touchdown_progress,
            "liftProgress": self.lift_progress,
            "isDevEvent": self.is_dev_event,
        }

def make_tornado(forced_class: Optional[dict] = None) -> TornadoState:
    tornado_class = forced_class or choose_tornado_class()
    x, z, dir_x, dir_z = spawn_point_and_direction()
    size = tornado_class["size"]
    form_scale = 0.6 if size < 1 else 1.0

    return TornadoState(
        id=str(uuid.uuid4()),
        class_name=tornado_class["name"],
        size=size,
        x=x,
        z=z,
        dir_x=dir_x,
        dir_z=dir_z,
        speed=random.uniform(1, 2),
        spin_direction=random.choice([-1, 1]),
        form_duration=random.uniform(4, 7) * form_scale,
        touchdown_duration=random.uniform(2, 4),
        mature_duration=random.uniform(240, 360),
        weaken_duration=random.uniform(3, 6),
        lift_duration=random.uniform(4, 7),
        dissipate_duration=random.uniform(2, 4),
    )

class TornadoRoom:
    def __init__(self) -> None:
        self.tornadoes: Dict[str, TornadoState] = {}
        self.population_timer = 0.0
        self.active_players = 0
        self.dev_event_state = "idle"
        self.dev_countdown = 0.0
        self._dev_spawn_x = 0.0
        self._dev_spawn_z = 0.0

    def start_dev_event(self, x: float, z: float) -> bool:
        if self.dev_event_state != "idle":
            return False
        self.dev_event_state = "countdown"
        self.dev_countdown = DEV_EVENT_COUNTDOWN
        self.tornadoes.clear()
        self._dev_spawn_x = float(x)
        self._dev_spawn_z = float(z)
        return True

    def random_spawn_position(self):
        perimeter = WORLD_HALF_SIZE - PERIMETER_MARGIN
        side = random.choice(["north", "south", "east", "west"])
        along = random.uniform(-perimeter, perimeter)

        if side == "north":
            return along, -perimeter
        if side == "south":
            return along, perimeter
        if side == "east":
            return perimeter, along
        return -perimeter, along

    def dev_event_snapshot(self) -> dict:
        ef6 = next((tornado for tornado in self.tornadoes.values() if tornado.is_dev_event), None)
        return {
            "state": self.dev_event_state,
            "countdown": max(0.0, self.dev_countdown),
            "tornadoId": ef6.id if ef6 else None,
        }

    def set_active_players(self, count: int) -> None:
        count = max(0, int(count))
        was_active = self.active_players > 0
        is_active = count > 0
        self.active_players = count

        if was_active and not is_active:
            self.reset()
        elif not was_active and is_active:
            self.population_timer = 0.0

    def has_players(self) -> bool:
        return self.active_players > 0

    def _step_lifecycle(self, tornado: TornadoState, dt: float) -> bool:
        tornado.state_timer += dt

        if tornado.state == "forming":
            progress = smoothstep(tornado.state_timer / tornado.form_duration)
            tornado.touchdown_progress = progress * 0.55
            if tornado.state_timer >= tornado.form_duration:
                tornado.state = "touchdown"
                tornado.state_timer = 0.0

        elif tornado.state == "touchdown":
            progress = smoothstep(tornado.state_timer / tornado.touchdown_duration)
            tornado.touchdown_progress = 0.55 + progress * 0.45
            if tornado.state_timer >= tornado.touchdown_duration:
                tornado.state = "mature"
                tornado.state_timer = 0.0
                tornado.touchdown_progress = 1.0

        elif tornado.state == "mature":
            tornado.touchdown_progress = 1.0
            if tornado.state_timer >= tornado.mature_duration:
                tornado.state = "weakening"
                tornado.state_timer = 0.0

        elif tornado.state == "weakening":
            progress = smoothstep(tornado.state_timer / tornado.weaken_duration)
            tornado.touchdown_progress = 1.0 - 0.25 * progress
            if tornado.state_timer >= tornado.weaken_duration:
                tornado.state = "lifting"
                tornado.state_timer = 0.0

        elif tornado.state == "lifting":
            progress = smoothstep(tornado.state_timer / tornado.lift_duration)
            tornado.lift_progress = progress * 0.7
            if tornado.state_timer >= tornado.lift_duration:
                tornado.state = "dissipating"
                tornado.state_timer = 0.0

        elif tornado.state == "dissipating":
            progress = smoothstep(tornado.state_timer / tornado.dissipate_duration)
            tornado.lift_progress = 0.7 + progress * 0.3
            if tornado.state_timer >= tornado.dissipate_duration:
                return True

        return False

    def tick(self, dt: float) -> None:
        if self.dev_event_state == "countdown":
            self.dev_countdown -= dt
            if self.dev_countdown <= 0:
                self.spawn_dev_ef6(self._dev_spawn_x, self._dev_spawn_z)
                self.dev_event_state = "active"

        elif self.dev_event_state == "active":
            has_dev = any(tornado.is_dev_event for tornado in self.tornadoes.values())
            if not has_dev:
                self.dev_event_state = "idle"

        if not self.has_players():
            self.population_timer = 0.0
            return

        if self.dev_event_state == "idle":
            self.population_timer += dt
            if self.population_timer >= CHECK_INTERVAL:
                self.population_timer = 0.0
                count = len(self.tornadoes)

                if count == 0:
                    self._spawn()
                elif count == 1 and count < MAX_PRIMARY and random.random() < EXTRA_SPAWN_CHANCE_1:
                    self._spawn()
                elif count == 2 and count < MAX_PRIMARY and random.random() < EXTRA_SPAWN_CHANCE_2:
                    self._spawn()

        for tornado_id in list(self.tornadoes.keys()):
            tornado = self.tornadoes[tornado_id]
            tornado.age += dt

            if self._step_lifecycle(tornado, dt):
                del self.tornadoes[tornado_id]
                continue

            tornado.direction_timer += dt
            tornado.speed_timer += dt
            tornado.x += tornado.dir_x * tornado.speed * dt
            tornado.z += tornado.dir_z * tornado.speed * dt

            if tornado.direction_timer >= DIRECTION_INTERVAL:
                tornado.direction_timer = 0.0
                if random.random() < DIRECTION_CHANCE:
                    angle = random.uniform(-MAX_DIRECTION_CHANGE, MAX_DIRECTION_CHANGE)
                    cos_a = math.cos(angle)
                    sin_a = math.sin(angle)
                    dx = tornado.dir_x
                    dz = tornado.dir_z
                    tornado.dir_x = dx * cos_a - dz * sin_a
                    tornado.dir_z = dx * sin_a + dz * cos_a

            if tornado.speed_timer >= SPEED_INTERVAL:
                tornado.speed_timer = 0.0
                tornado.speed = max(3.0, min(5.0, tornado.speed + random.uniform(-3, 3)))

            if abs(tornado.x) > WORLD_HALF_SIZE or abs(tornado.z) > WORLD_HALF_SIZE:
                del self.tornadoes[tornado_id]

    def spawn_dev_ef6(self, x: float, z: float) -> Optional[TornadoState]:
        self.tornadoes.clear()

        ef6 = TornadoState(
            id=str(uuid.uuid4()),
            class_name=DEV_EF6_CLASS["name"],
            size=DEV_EF6_CLASS["size"],
            x=x,
            z=z,
            dir_x=0.0,
            dir_z=1.0,
            speed=1.2,
            spin_direction=random.choice([-1, 1]),
            form_duration=DEV_EVENT_LIFECYCLE["formDuration"],
            touchdown_duration=DEV_EVENT_LIFECYCLE["touchdownDuration"],
            mature_duration=DEV_EVENT_LIFECYCLE["matureDuration"],
            weaken_duration=DEV_EVENT_LIFECYCLE["weakenDuration"],
            lift_duration=DEV_EVENT_LIFECYCLE["liftDuration"],
            dissipate_duration=DEV_EVENT_LIFECYCLE["dissipateDuration"],
            is_dev_event=True,
        )

        self.tornadoes[ef6.id] = ef6
        return ef6

    def spawn_manual_dev_tornado(self, class_name: str, x: float, z: float) -> bool:
        if self.dev_event_state != "idle":
            return False

        tornado_class = next((cls for cls in TORNADO_CLASSES if cls["name"] == class_name), None)
        if tornado_class is None:
            return False

        size = tornado_class["size"]
        form_scale = 0.6 if size < 1 else 1.0

        tornado = TornadoState(
            id=str(uuid.uuid4()),
            class_name=tornado_class["name"],
            size=size,
            x=float(x),
            z=float(z),
            dir_x=0.0,
            dir_z=1.0,
            speed=random.uniform(1, 2),
            spin_direction=random.choice([-1, 1]),
            form_duration=random.uniform(4, 7) * form_scale,
            touchdown_duration=random.uniform(2, 4),
            mature_duration=random.uniform(240, 360),
            weaken_duration=random.uniform(3, 6),
            lift_duration=random.uniform(4, 7),
            dissipate_duration=random.uniform(2, 4),
            is_dev_event=False,
        )

        self.tornadoes[tornado.id] = tornado
        return True

    def _spawn(self) -> Optional[TornadoState]:
        if len(self.tornadoes) >= MAX_PRIMARY:
            return None

        tornado = make_tornado()
        self.tornadoes[tornado.id] = tornado
        return tornado

    def snapshot(self) -> dict:
        return {tornado_id: tornado.to_public_dict() for tornado_id, tornado in self.tornadoes.items()}

    def reset(self) -> None:
        self.tornadoes.clear()
        self.population_timer = 0.0
        self.dev_event_state = "idle"
        self.dev_countdown = 0.0
        self._dev_spawn_x = 0.0
        self._dev_spawn_z = 0.0

tornado_room = TornadoRoom()