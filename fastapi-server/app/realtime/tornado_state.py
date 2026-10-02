import math
import random
import uuid
from dataclasses import dataclass
from typing import Dict, Optional, Tuple

WORLD_HALF_SIZE = 1100
PERIMETER_MARGIN = 100
CHECK_INTERVAL = 60
EMPTY_CHECK_INTERVAL = 10
MAX_PRIMARY = 3
EXTRA_SPAWN_CHANCE_1 = 0.50
EXTRA_SPAWN_CHANCE_2 = 0.10
DIRECTION_INTERVAL = 20
DIRECTION_CHANCE = 0.5
MAX_DIRECTION_CHANGE = math.radians(30)  # only used by the EF6 dev event
SPEED_INTERVAL = 30

# ---- route planning (city is roughly +-350 around the origin) ----
CITY_HALF = 350
THROUGH_JITTER = 180            # how far from city centre the path may cross
END_OVERSHOOT = (60, 180)       # metres past the city edge before free roaming
SPEED_RANGE = (8.0, 16.0)
SPEED_LIMITS = (5.0, 22.0)
SPEED_STEP = 3.0
MOVEMENT_SPEED_SCALE = 0.6
FADE_SPEED_FACTOR = 0.6         # tornadoes slow down while dying
MAX_WANDER = math.radians(25)
WANDER_STEP = math.radians(12)
WANDER_DECAY_TIME = 30.0        # seconds for the wander to relax back to 0
MATURE_DURATION_RANGE = (240.0, 360.0)
FADING_STATES = ("weakening", "lifting", "dissipating")

TORNADO_CLASSES = [
    {"name": "EF1", "chance": 15, "size": 1.0},
    {"name": "EF2", "chance": 25, "size": 1.5},
    {"name": "EF3", "chance": 35, "size": 2.5},
    {"name": "EF4", "chance": 20, "size": 4.0},
    {"name": "EF5", "chance": 5, "size": 6.0},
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


def rotate(dx: float, dz: float, angle: float) -> Tuple[float, float]:
    c, s = math.cos(angle), math.sin(angle)
    return dx * c - dz * s, dx * s + dz * c


def edge_point(side: str, along: float, perimeter: float) -> Tuple[float, float]:
    if side == "north":
        return along, -perimeter
    if side == "south":
        return along, perimeter
    if side == "east":
        return perimeter, along
    return -perimeter, along


def random_edge_spawn() -> Tuple[float, float]:
    perimeter = WORLD_HALF_SIZE - PERIMETER_MARGIN
    side = random.choice(["north", "south", "east", "west"])
    return edge_point(side, random.uniform(-perimeter, perimeter), perimeter)


def plan_route(sx: float, sz: float) -> Tuple[float, float, float, float]:
    """Straight line from the spawn point through the city, ending just past
    the far side. Returns (dir_x, dir_z, end_x, end_z)."""
    tx = random.uniform(-THROUGH_JITTER, THROUGH_JITTER)
    tz = random.uniform(-THROUGH_JITTER, THROUGH_JITTER)
    dx, dz = tx - sx, tz - sz
    length = math.hypot(dx, dz) or 1.0
    ux, uz = dx / length, dz / length

    overshoot = CITY_HALF + random.uniform(*END_OVERSHOOT)
    limit = WORLD_HALF_SIZE - PERIMETER_MARGIN
    ex = max(-limit, min(limit, tx + ux * overshoot))
    ez = max(-limit, min(limit, tz + uz * overshoot))
    return ux, uz, ex, ez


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
    # route-following (None target = old free-roaming behaviour, used by EF6)
    target_x: Optional[float] = None
    target_z: Optional[float] = None
    remaining_distance: float = 1e9
    wander: float = 0.0
    boundary_stopped: bool = False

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


def build_tornado(tornado_class: dict, x: float, z: float) -> TornadoState:
    size = tornado_class["size"]
    form_scale = 0.6 if size < 1 else 1.0
    dir_x, dir_z, end_x, end_z = plan_route(x, z)

    weaken = random.uniform(12, 18)
    lift = random.uniform(12, 18)
    dissipate = random.uniform(8, 12)

    return TornadoState(
        id=str(uuid.uuid4()),
        class_name=tornado_class["name"],
        size=size,
        x=float(x),
        z=float(z),
        dir_x=dir_x,
        dir_z=dir_z,
        speed=random.uniform(*SPEED_RANGE),
        spin_direction=random.choice([-1, 1]),
        form_duration=random.uniform(4, 7) * form_scale,
        touchdown_duration=random.uniform(2, 4),
        mature_duration=random.uniform(*MATURE_DURATION_RANGE),
        weaken_duration=weaken,
        lift_duration=lift,
        dissipate_duration=dissipate,
        target_x=end_x,
        target_z=end_z,
    )


def make_tornado(forced_class: Optional[dict] = None) -> TornadoState:
    x, z = random_edge_spawn()
    return build_tornado(forced_class or choose_tornado_class(), x, z)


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
        return random_edge_spawn()

    def dev_event_snapshot(self) -> dict:
        ef6 = next((t for t in self.tornadoes.values() if t.is_dev_event), None)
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
            # first player in: spawn on the next tick instead of waiting a minute
            self.population_timer = EMPTY_CHECK_INTERVAL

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

    def _steer_to_target(self, tornado: TornadoState, dt: float) -> None:
        dx = tornado.target_x - tornado.x
        dz = tornado.target_z - tornado.z
        dist = math.hypot(dx, dz)
        tornado.remaining_distance = dist

        tornado.wander *= math.exp(-dt / WANDER_DECAY_TIME)
        tornado.direction_timer += dt
        if tornado.direction_timer >= DIRECTION_INTERVAL:
            tornado.direction_timer = 0.0
            if random.random() < DIRECTION_CHANCE:
                tornado.wander += random.uniform(-WANDER_STEP, WANDER_STEP)
                tornado.wander = max(-MAX_WANDER, min(MAX_WANDER, tornado.wander))

        if dist > 1.0:
            tornado.dir_x, tornado.dir_z = rotate(dx / dist, dz / dist, tornado.wander)

    def tick(self, dt: float) -> Optional[TornadoState]:
        spawned=None

        if self.dev_event_state=="countdown":
            self.dev_countdown-=dt
            if self.dev_countdown<=0:
                self.spawn_dev_ef6(self._dev_spawn_x,self._dev_spawn_z)
                self.dev_event_state="active"

        elif self.dev_event_state=="active":
            if not any(t.is_dev_event for t in self.tornadoes.values()):
                self.dev_event_state="idle"

        if not self.has_players():
            self.population_timer=0.0
            return None

        if self.dev_event_state=="idle":
            self.population_timer+=dt
            interval=EMPTY_CHECK_INTERVAL if not self.tornadoes else CHECK_INTERVAL

            if self.population_timer>=interval:
                self.population_timer=0.0
                count=len(self.tornadoes)

                if count==0:
                    spawned=self._spawn()
                elif count==1 and count<MAX_PRIMARY and random.random()<EXTRA_SPAWN_CHANCE_1:
                    spawned=self._spawn()
                elif count==2 and count<MAX_PRIMARY and random.random()<EXTRA_SPAWN_CHANCE_2:
                    spawned=self._spawn()

        for tornado_id in list(self.tornadoes.keys()):
            tornado = self.tornadoes[tornado_id]
            tornado.age += dt

            has_route = tornado.target_x is not None
            if has_route:
                tornado.remaining_distance = math.hypot(
                    tornado.target_x - tornado.x, tornado.target_z - tornado.z
                )

            if (
                has_route
                and tornado.remaining_distance <= max(tornado.speed * MOVEMENT_SPEED_SCALE * dt, 1.0)
            ):
                tornado.x = tornado.target_x
                tornado.z = tornado.target_z
                tornado.target_x = None
                tornado.target_z = None
                has_route = False
                tornado.boundary_stopped = True
                if tornado.state not in FADING_STATES:
                    tornado.state = "weakening"
                    tornado.state_timer = 0.0

            if self._step_lifecycle(tornado, dt):
                del self.tornadoes[tornado_id]
                continue

            tornado.speed_timer += dt

            if has_route:
                self._steer_to_target(tornado, dt)
                speed = tornado.speed * (FADE_SPEED_FACTOR if tornado.state in FADING_STATES else 1.0)
            else:
                # EF6 dev event keeps the original free-roaming behaviour
                tornado.direction_timer += dt
                if tornado.direction_timer >= DIRECTION_INTERVAL:
                    tornado.direction_timer = 0.0
                    if random.random() < DIRECTION_CHANCE:
                        angle = random.uniform(-MAX_DIRECTION_CHANGE, MAX_DIRECTION_CHANGE)
                        tornado.dir_x, tornado.dir_z = rotate(tornado.dir_x, tornado.dir_z, angle)
                speed = tornado.speed

            if not tornado.boundary_stopped:
                speed *= MOVEMENT_SPEED_SCALE
                tornado.x += tornado.dir_x * speed * dt
                tornado.z += tornado.dir_z * speed * dt

            if tornado.speed_timer >= SPEED_INTERVAL:
                tornado.speed_timer = 0.0
                if has_route:
                    tornado.speed = max(
                        SPEED_LIMITS[0],
                        min(SPEED_LIMITS[1], tornado.speed + random.uniform(-SPEED_STEP, SPEED_STEP)),
                    )
                else:
                    tornado.speed = max(5.0, min(22.0, tornado.speed + random.uniform(-3, 3)))

            reached_boundary = False
            if abs(tornado.x) > WORLD_HALF_SIZE:
                tornado.x = math.copysign(WORLD_HALF_SIZE, tornado.x)
                reached_boundary = True
            if abs(tornado.z) > WORLD_HALF_SIZE:
                tornado.z = math.copysign(WORLD_HALF_SIZE, tornado.z)
                reached_boundary = True
            if reached_boundary and not tornado.boundary_stopped:
                tornado.boundary_stopped = True
                tornado.target_x = None
                tornado.target_z = None
                if tornado.state not in FADING_STATES:
                    tornado.state = "weakening"
                    tornado.state_timer = 0.0
        return spawned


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

        tornado_class = next((c for c in TORNADO_CLASSES if c["name"] == class_name), None)
        if tornado_class is None:
            return False

        tornado = build_tornado(tornado_class, float(x), float(z))
        self.tornadoes[tornado.id] = tornado
        return True

    def _spawn(self) -> Optional[TornadoState]:
        if len(self.tornadoes) >= MAX_PRIMARY:
            return None

        tornado = make_tornado()
        self.tornadoes[tornado.id] = tornado
        return tornado

    def snapshot(self) -> dict:
        return {tid: t.to_public_dict() for tid, t in self.tornadoes.items()}

    def reset(self) -> None:
        self.tornadoes.clear()
        self.population_timer = 0.0
        self.dev_event_state = "idle"
        self.dev_countdown = 0.0
        self._dev_spawn_x = 0.0
        self._dev_spawn_z = 0.0


tornado_room = TornadoRoom()