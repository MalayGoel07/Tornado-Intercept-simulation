import math
import random
import uuid
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Tuple

WORLD_MIN_X, WORLD_MAX_X = -2200, 2200
WORLD_MIN_Z, WORLD_MAX_Z = -1100, 3300
WORLD_BORDER_SAFE_DISTANCE = 200.0
PERIMETER_MARGIN = WORLD_BORDER_SAFE_DISTANCE
CHECK_INTERVAL = 120
EMPTY_CHECK_INTERVAL = 10
MAX_PRIMARY = 3
EXTRA_SPAWN_CHANCE_1 = 0.50
EXTRA_SPAWN_CHANCE_2 = 0.10
DIRECTION_INTERVAL = 20
DIRECTION_CHANCE = 0.5
MAX_DIRECTION_CHANGE = math.radians(30)  # only used by the EF6 dev event
SPEED_INTERVAL = 30
MAX_TURN_RATE = math.radians(18.0)

# ---- route planning (cities are roughly +-350 around their centres) ----
CITY_HALF = 350
THROUGH_JITTER = 180            # how far from city centre the path may cross
END_OVERSHOOT = (60, 180)       # metres past the city edge before free roaming
CITY_CENTERS = ((0.0, 0.0), (0.0, 2200.0))
TORNADO_SPEED_MIN = 7.5
TORNADO_SPEED_MAX = 11.25
FADE_SPEED_FACTOR = 0.6         # tornadoes slow down while dying
MAX_WANDER = math.radians(25)
WANDER_STEP = math.radians(12)
WANDER_DECAY_TIME = 30.0        # seconds for the wander to relax back to 0
MATURE_DURATION_RANGE = (300.0, 420.0)
FADING_STATES = ("weakening", "lifting", "dissipating")
BOUNDARY_DECAY_DURATION = 36.0

# ---- storm cells (the parent storm of every tornado) ----
CELL_RADIUS = (380.0, 620.0)        # rain core radius in metres (clouds extend ~1.8x further)
CELL_TORNADO_CHANCE = 0.7           # 30% of cells are rain/lightning only
CELL_DEVELOP = (70.0, 110.0)        # seconds: sky darkens, rain begins
CELL_MATURE = (90.0, 150.0)         # seconds: rain, lightning, wall cloud forms in the 2nd half
CELL_DECAY = (80.0, 140.0)
# ---- supercell families (one cell, several tornadoes) ----
PRODUCER_CHANCE = 0.40
FAMILY_EXTRA = (1, 1)
MAX_PER_CELL = 2
MAX_TORNADOES_GLOBAL = 3
FAMILY_GAP = (10.0, 60.0)
# Minimum centre-to-centre spacing between tornadoes in a family.
DANGER_PER_SIZE = 63.5      # matches client TORNADO_DANGER_RADIUS
TORNADO_GAP = 150.0         # clear space between red zones (m); raise for more


def min_separation(size_a: float, size_b: float) -> float:
    return DANGER_PER_SIZE * (size_a + size_b) + TORNADO_GAP   # EF5+EF5 = 1012 m
FIRST_LIFE_SCALE = (0.7, 1)
LATER_LIFE_SCALE = (0.4, 0.7)
OUTBREAK_CHANCE = 0.18
OUTBREAK_CHECK = (600.0, 1500.0)
PLAYER_SAFE_SPAWN_RADIUS = 200.0    # do not touch a tornado down on top of a player

TORNADO_CLASSES = [
    {"name": "EF1", "chance": 22, "size": 1.0},
    {"name": "EF2", "chance": 26, "size": 1.5},
    {"name": "EF3", "chance": 35, "size": 2.5},
    {"name": "EF4", "chance": 15, "size": 4.0},
    {"name": "EF5", "chance": 2, "size": 6.0},
]
TORNADO_APPEARANCE_TYPES = ("cone", "wedge", "multiple-vortex", "hp")
EVOLUTION_SIZES = (1.0, 1.5, 2.5, 4.0, 6.0)
EVOLUTION_WINDS = (43.0, 54.0, 67.0, 83.0, 100.0)

DEV_EF6_CLASS = {"name": "EF6", "display_name": "High EF5", "chance": 0, "size": 7.2}
DEV_EVENT_COUNTDOWN = 25.0

DEV_EVENT_LIFECYCLE = {
    "formDuration": 20.0,
    "touchdownDuration": 16.0,
    "matureDuration": 840.0,
    "weakenDuration": 8.0,
    "liftDuration": 8.0,
    "dissipateDuration": 5.0,
}


def choose_tornado_class(potential: Optional[float] = None) -> dict:
    """potential in 0..1 skews the roll: 0.5 = original odds, 1.0 = strong storms, 0.0 = weak."""
    if potential is None:
        roll = random.random() * 100
    else:
        p = max(0.0, min(1.0, potential))
        roll = (random.random() ** (1.6 - 1.2 * p)) * 100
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


def rotate_toward(dx: float, dz: float, target_x: float, target_z: float,
                  max_angle: float) -> Tuple[float, float]:
    current = math.atan2(dz, dx)
    target = math.atan2(target_z, target_x)
    delta = (target - current + math.pi) % math.tau - math.pi
    return rotate(dx, dz, max(-max_angle, min(max_angle, delta)))


def random_edge_spawn() -> Tuple[float, float]:
    side = random.choice(("north", "south", "east", "west"))
    if side in ("north", "south"):
        x = random.uniform(WORLD_MIN_X + PERIMETER_MARGIN, WORLD_MAX_X - PERIMETER_MARGIN)
        z = WORLD_MAX_Z - PERIMETER_MARGIN if side == "north" else WORLD_MIN_Z + PERIMETER_MARGIN
        return x, z
    x = WORLD_MAX_X - PERIMETER_MARGIN if side == "east" else WORLD_MIN_X + PERIMETER_MARGIN
    z = random.uniform(WORLD_MIN_Z + PERIMETER_MARGIN, WORLD_MAX_Z - PERIMETER_MARGIN)
    return x, z


def edge_side_for_position(x: float, z: float) -> str:
    distances = {
        "north": abs(WORLD_MAX_Z - z),
        "south": abs(z - WORLD_MIN_Z),
        "east": abs(WORLD_MAX_X - x),
        "west": abs(x - WORLD_MIN_X),
    }
    return min(distances, key=distances.get)


def plan_route(sx: float, sz: float, spawn_side: Optional[str] = None) -> Tuple[float, float, float, float]:
    """Route from an entry edge to a different safe world edge."""
    entry_side = spawn_side or edge_side_for_position(sx, sz)
    exit_side = random.choice([side for side in ("north", "south", "east", "west")
                               if side != entry_side])
    if exit_side in ("north", "south"):
        ex = random.uniform(WORLD_MIN_X + PERIMETER_MARGIN, WORLD_MAX_X - PERIMETER_MARGIN)
        ez = WORLD_MAX_Z - PERIMETER_MARGIN if exit_side == "north" else WORLD_MIN_Z + PERIMETER_MARGIN
    else:
        ez = random.uniform(WORLD_MIN_Z + PERIMETER_MARGIN, WORLD_MAX_Z - PERIMETER_MARGIN)
        ex = WORLD_MAX_X - PERIMETER_MARGIN if exit_side == "east" else WORLD_MIN_X + PERIMETER_MARGIN

    dx, dz = ex - sx, ez - sz
    length = math.hypot(dx, dz) or 1.0
    return dx / length, dz / length, ex, ez


def anchor_offset(dir_x: float, dir_z: float, radius: float) -> Tuple[float, float]:
    """Vector from the cell centre to where its tornado sits: rear-right of the motion direction,
    like a real supercell's rear-flank."""
    right_x, right_z = dir_z, -dir_x
    return (-dir_x * 0.30 * radius + right_x * 0.18 * radius,
            -dir_z * 0.30 * radius + right_z * 0.18 * radius)


# =====================================================================================
# Storm cell
# =====================================================================================
@dataclass
class StormCell:
    id: str
    x: float
    z: float
    dir_x: float
    dir_z: float
    speed: float
    radius: float
    peak: float
    potential: float
    will_tornado: bool
    end_x: float
    end_z: float
    develop_time: float
    mature_time: float
    decay_time: float
    phase: str = "developing"       # developing -> mature -> tornadic -> decaying
    timer: float = 0.0
    intensity: float = 0.0          # 0..1, drives clouds / rain / lightning
    wall_cloud: float = 0.0         # 0..1, visible warning before touchdown
    tornado_id: Optional[str] = None
    off_x: float = 0.0              # cell centre minus tornado position while the tornado lives
    off_z: float = 0.0
    lightning_timer: float = 5.0
    budget: int = 1
    tornado_ids: List[str] = field(default_factory=list)
    family_rolled: bool = False
    force_producer: bool = False
    first_class_idx: int = 0
    family_timer: float = 0.0

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "x": self.x,
            "z": self.z,
            "dirX": self.dir_x,
            "dirZ": self.dir_z,
            "speed": self.speed,
            "radius": self.radius,
            "intensity": self.intensity,
            "wallCloud": self.wall_cloud,
            "phase": self.phase,
            "tornadoId": self.tornado_id,
            "tornadoIds": list(self.tornado_ids),
        }


def make_cell(warm: bool = False) -> StormCell:
    """warm=True: the cell is already mature, but still enters from the world border."""
    sx, sz = random_edge_spawn()
    ux, uz, ex, ez = plan_route(sx, sz)
    potential = random.uniform(0.05, 1.0)
    cell = StormCell(
        id=str(uuid.uuid4()),
        x=sx, z=sz,
        dir_x=ux, dir_z=uz,
        speed=random.uniform(TORNADO_SPEED_MIN, TORNADO_SPEED_MAX),
        radius=random.uniform(*CELL_RADIUS),
        peak=0.6 + 0.4 * potential,
        potential=potential,
        will_tornado=True if warm else random.random() < CELL_TORNADO_CHANCE,
        end_x=ex, end_z=ez,
        develop_time=random.uniform(*CELL_DEVELOP),
        mature_time=random.uniform(*CELL_MATURE),
        decay_time=random.uniform(*CELL_DECAY),
    )
    if warm:
        cell.phase = "mature"
        cell.intensity = cell.peak
        cell.timer = cell.mature_time * random.uniform(0.15, 0.30)
    return cell


def step_cell(cell: StormCell, tornado: Optional["TornadoState"], dt: float) -> bool:
    """Advance one cell. Returns True when the cell is finished and should be removed."""
    cell.timer += dt

    if cell.phase == "developing":
        t = min(1.0, cell.timer / cell.develop_time)
        cell.intensity = cell.peak * smoothstep(t)
        if t >= 1.0:
            cell.phase, cell.timer = "mature", 0.0

    elif cell.phase == "mature":
        cell.intensity = cell.peak
        t = min(1.0, cell.timer / cell.mature_time)
        cell.wall_cloud = smoothstep((t - 0.45) / 0.55) if cell.will_tornado else 0.0
        if t >= 1.0:
            cell.timer = 0.0
            cell.phase = "tornadic" if cell.will_tornado else "decaying"

    elif cell.phase == "tornadic":
        cell.intensity = cell.peak
        cell.wall_cloud = 1.0
        # tornado_id None = waiting for the room to touch a tornado down
        if cell.budget <= 0 and not cell.tornado_ids:
            cell.tornado_id = None
            cell.phase, cell.timer = "decaying", 0.0

    elif cell.phase == "decaying":
        t = min(1.0, cell.timer / cell.decay_time)
        cell.intensity = cell.peak * (1.0 - smoothstep(t))
        cell.wall_cloud = max(0.0, cell.wall_cloud - dt / 20.0)
        if t >= 1.0:
            return True

    # motion: a living tornado carries its parent storm, otherwise the cell drifts on its route
    if tornado is not None:
        cell.x = tornado.x + cell.off_x
        cell.z = tornado.z + cell.off_z
        cell.dir_x, cell.dir_z, cell.speed = tornado.dir_x, tornado.dir_z, tornado.speed
    else:
        cell.x += cell.dir_x * cell.speed * dt
        cell.z += cell.dir_z * cell.speed * dt

    margin = cell.radius * 1.2
    outside_world = (
        cell.x < WORLD_MIN_X - margin or cell.x > WORLD_MAX_X + margin or
        cell.z < WORLD_MIN_Z - margin or cell.z > WORLD_MAX_Z + margin
    )
    if outside_world:
        # A cell leaving the map cannot keep producing tornadoes at the edge.
        # Let its current tornado finish fading, then fade the parent cell.
        cell.budget = 0
        cell.x = max(WORLD_MIN_X, min(WORLD_MAX_X, cell.x))
        cell.z = max(WORLD_MIN_Z, min(WORLD_MAX_Z, cell.z))
        if not cell.tornado_ids and cell.phase != "decaying":
            cell.phase = "decaying"
            cell.timer = 0.0
    return False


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
    boundary_decay_from: float = 1.0
    evolve: bool = False
    peak_level: int = 1
    growth_frac: float = 0.35
    plateau_frac: float = 0.2
    evolution_level: float = 1.0
    evolution_class_num: int = 1
    evolution_trend: int = 0
    cell_id: Optional[str] = None
    appearance_type: str = "cone"
    sub_vortices: List[dict] = field(default_factory=list)
    rain_wrap: float = 0.0

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "className": self.class_name,
            "displayName": "High EF5" if self.is_dev_event else self.class_name,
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
            "evolutionLevel": self.evolution_level,
            "evolutionClassNum": self.evolution_class_num,
            "evolutionTrend": self.evolution_trend,
            "appearanceType": self.appearance_type,
            "subVortices": self.sub_vortices,
            "rainWrap": self.rain_wrap,
        }


def build_tornado(tornado_class: dict, x: float, z: float,
                  route: Optional[Tuple[float, float, float, float]] = None,
                  life_scale: float = 1.0,
                  appearance_type: Optional[str] = None) -> TornadoState:
    """route = (dir_x, dir_z, end_x, end_z). When given (tornado born from a storm cell) it inherits
    the cell's heading instead of planning a new random one."""
    size = tornado_class["size"]
    form_scale = 0.6 if size < 1 else 1.0
    dir_x, dir_z, end_x, end_z = route or plan_route(x, z)

    weaken = random.uniform(12, 18)
    lift = random.uniform(12, 18)
    dissipate = random.uniform(8, 12)

    peak_level = min(5, max(1, round(size)))
    evolve = size > 1
    appearance = appearance_type if appearance_type in TORNADO_APPEARANCE_TYPES else random.choices(TORNADO_APPEARANCE_TYPES, weights=(40, 13, 27, 20))[0]
    sub_vortices = []
    if appearance == "multiple-vortex":
        for _ in range(random.randint(2, 5)):
            sub_vortices.append({
                "angle": random.random() * math.tau,
                "radius": random.uniform(18.0, 26.0),
                "orbitSpeed": random.uniform(0.7, 1.35),
                "size": random.uniform(0.45, 0.8),
                "rotationSpeed": random.uniform(3.0, 6.0),
                "phase": random.random() * math.tau,
                "spinDirection": random.choice((-1, 1)),
            })
    return TornadoState(
        id=str(uuid.uuid4()),
        class_name=tornado_class["name"],
        size=size,
        x=float(x),
        z=float(z),
        dir_x=dir_x,
        dir_z=dir_z,
        speed=random.uniform(TORNADO_SPEED_MIN, TORNADO_SPEED_MAX),
        spin_direction=random.choice([-1, 1]),
        form_duration=random.uniform(10, 16) * form_scale,
        touchdown_duration=random.uniform(12, 18),
        mature_duration=random.uniform(*MATURE_DURATION_RANGE) * life_scale,
        weaken_duration=weaken,
        lift_duration=lift,
        dissipate_duration=dissipate,
        target_x=end_x,
        target_z=end_z,
        evolve=evolve,
        peak_level=peak_level,
        evolution_level=1.0 if evolve else peak_level,
        evolution_class_num=1 if evolve else peak_level,
        appearance_type=appearance,
        sub_vortices=sub_vortices,
    )


def choose_family_class(max_idx: int) -> Tuple[dict, int]:
    cap = max(0, max_idx - 1)
    eligible = TORNADO_CLASSES[:cap + 1]
    roll = random.random() * sum(t["chance"] for t in eligible)
    for idx, tornado_class in enumerate(eligible):
        roll -= tornado_class["chance"]
        if roll < 0:
            return tornado_class, idx
    return eligible[-1], cap


def _step_evolution(tornado: TornadoState) -> None:
    if not tornado.evolve or tornado.peak_level <= 1:
        tornado.evolution_level = tornado.peak_level
        tornado.evolution_class_num = tornado.peak_level
        tornado.evolution_trend = 0
        return
    if tornado.state == "boundary_decay":
        progress = smoothstep(tornado.state_timer / BOUNDARY_DECAY_DURATION)
        level = tornado.boundary_decay_from + (1.0 - tornado.boundary_decay_from) * progress
        trend = -1
    elif tornado.state in ("forming", "touchdown"):
        level = 1.0
        trend = 1
    elif tornado.state != "mature":
        level = 1.0
        trend = -1
    else:
        fraction = tornado.state_timer / max(tornado.mature_duration, 1.0)
        if fraction < tornado.growth_frac:
            k = smoothstep(fraction / tornado.growth_frac)
            trend = 1
        elif fraction < tornado.growth_frac + tornado.plateau_frac:
            k = 1.0
            trend = 0
        else:
            k = 1.0 - smoothstep(
                (fraction - tornado.growth_frac - tornado.plateau_frac)
                / max(1.0 - tornado.growth_frac - tornado.plateau_frac, 1e-3)
            )
            trend = -1
        level = 1.0 + (tornado.peak_level - 1.0) * k
    tornado.evolution_level = level
    while tornado.evolution_class_num < 5 and level >= tornado.evolution_class_num + 0.5:
        tornado.evolution_class_num += 1
    while tornado.evolution_class_num > 1 and level < tornado.evolution_class_num - 0.6:
        tornado.evolution_class_num -= 1
    tornado.evolution_trend = trend


def _step_appearance_state(tornado: TornadoState, dt: float) -> None:
    for vortex in tornado.sub_vortices:
        vortex["angle"] = (vortex["angle"] + dt * vortex["orbitSpeed"] *
                           tornado.spin_direction) % math.tau


def make_tornado(forced_class: Optional[dict] = None) -> TornadoState:
    x, z = random_edge_spawn()
    return build_tornado(forced_class or choose_tornado_class(), x, z)


class TornadoRoom:
    def __init__(self) -> None:
        self.tornadoes: Dict[str, TornadoState] = {}
        self.cells: Dict[str, StormCell] = {}
        self.population_timer = 0.0
        self.outbreak_timer = random.uniform(*OUTBREAK_CHECK)
        self.active_players = 0
        self.dev_event_state = "idle"
        self.dev_countdown = 0.0
        self._dev_spawn_x = 0.0
        self._dev_spawn_z = 0.0
        self._lightning: List[dict] = []
        # socket_server can set this to a callable returning [(x, z), ...] of player positions
        self.get_positions: Callable[[], List[Tuple[float, float]]] = lambda: []

    # ------------------------------------------------------------------ dev events
    def start_dev_event(self, x: float, z: float) -> bool:
        if self.dev_event_state != "idle":
            return False
        self.dev_event_state = "countdown"
        self.dev_countdown = DEV_EVENT_COUNTDOWN
        self.tornadoes.clear()
        self.cells.clear()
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

    # ------------------------------------------------------------------ players
    def set_active_players(self, count: int) -> None:
        count = max(0, int(count))
        was_active = self.active_players > 0
        is_active = count > 0
        self.active_players = count

        if was_active and not is_active:
            self.reset()
        elif not was_active and is_active:
            # first player in: spawn a (warm) cell on the next tick instead of waiting a minute
            self.population_timer = EMPTY_CHECK_INTERVAL

    def has_players(self) -> bool:
        return self.active_players > 0

    # ------------------------------------------------------------------ tornado lifecycle
    def _step_lifecycle(self, tornado: TornadoState, dt: float) -> bool:
        tornado.state_timer += dt

        if tornado.state == "forming":
            progress = smoothstep(tornado.state_timer / tornado.form_duration)
            tornado.touchdown_progress = progress * 0.25
            if tornado.state_timer >= tornado.form_duration:
                tornado.state = "touchdown"
                tornado.state_timer = 0.0

        elif tornado.state == "touchdown":
            progress = smoothstep(tornado.state_timer / tornado.touchdown_duration)
            tornado.touchdown_progress = 0.25 + progress * 0.75
            if tornado.state_timer >= tornado.touchdown_duration:
                tornado.state = "mature"
                tornado.state_timer = 0.0
                tornado.touchdown_progress = 1.0

        elif tornado.state == "mature":
            tornado.touchdown_progress = 1.0
            if tornado.state_timer >= tornado.mature_duration:
                tornado.state = "weakening"
                tornado.state_timer = 0.0

        elif tornado.state == "boundary_decay":
            tornado.touchdown_progress = 1.0
            if tornado.state_timer >= BOUNDARY_DECAY_DURATION:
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
                _step_evolution(tornado)
                return True

        _step_evolution(tornado)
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
            desired_x, desired_z = rotate(dx / dist, dz / dist, tornado.wander)
            tornado.dir_x, tornado.dir_z = rotate_toward(
                tornado.dir_x, tornado.dir_z, desired_x, desired_z,
                MAX_TURN_RATE * dt,
            )

    # ------------------------------------------------------------------ storm cells
    def _merge_colliding_cells(self) -> None:
        cell_ids = list(self.cells)
        for index, first_id in enumerate(cell_ids):
            first = self.cells.get(first_id)
            if first is None or first.phase == "decaying":
                continue
            for second_id in cell_ids[index + 1:]:
                second = self.cells.get(second_id)
                if second is None or second.phase == "decaying":
                    continue
                distance = math.hypot(first.x - second.x, first.z - second.z)
                if distance > first.radius + second.radius:
                    continue

                if second.radius > first.radius:
                    first, second = second, first
                first.tornado_ids.extend(
                    tornado_id for tornado_id in second.tornado_ids
                    if tornado_id not in first.tornado_ids
                )
                first.budget = max(first.budget, second.budget)
                first.family_rolled = first.family_rolled or second.family_rolled
                first.force_producer = first.force_producer or second.force_producer
                first.first_class_idx = max(first.first_class_idx, second.first_class_idx)
                first.family_timer = min(first.family_timer, second.family_timer)
                if second.phase == "tornadic":
                    first.phase = "tornadic"
                    first.timer = 0.0
                if first.tornado_id is None:
                    first.tornado_id = second.tornado_id
                for tornado_id in first.tornado_ids:
                    tornado = self.tornadoes.get(tornado_id)
                    if tornado is not None:
                        tornado.cell_id = first.id
                del self.cells[second.id]

    def _too_close_to_player(self, x: float, z: float) -> bool:
        try:
            for px, pz in self.get_positions():
                if math.hypot(px - x, pz - z) < PLAYER_SAFE_SPAWN_RADIUS:
                    return True
        except Exception:
            pass
        return False

    def _spawn_cell(self, warm: bool = False, force_producer: bool = False) -> Optional[StormCell]:
        if len(self.cells) >= MAX_PRIMARY:
            return None
        cell = make_cell(warm=warm)
        cell.force_producer = force_producer
        self.cells[cell.id] = cell
        return cell

    def _find_spawn_point(self, cell: StormCell, new_size: float,
                          live: List[TornadoState]) -> Optional[Tuple[float, float]]:
        if not live:
            ox, oz = anchor_offset(cell.dir_x, cell.dir_z, cell.radius)
            for _ in range(10):
                x = max(WORLD_MIN_X + 50, min(WORLD_MAX_X - 50, cell.x + ox))
                z = max(WORLD_MIN_Z + 50, min(WORLD_MAX_Z - 50, cell.z + oz))
                if not self._too_close_to_player(x, z):
                    return x, z
                ox += random.uniform(-0.3, 0.3) * cell.radius
                oz += random.uniform(-0.3, 0.3) * cell.radius
            return None

        for _ in range(16):
            base = random.choice(live)
            angle = random.random() * math.tau
            dist = min_separation(base.size, new_size) * random.uniform(1.0, 1.25)
            x = base.x + math.cos(angle) * dist
            z = base.z + math.sin(angle) * dist
            if not (WORLD_MIN_X + 50 < x < WORLD_MAX_X - 50 and WORLD_MIN_Z + 50 < z < WORLD_MAX_Z - 50):
                continue
            if self._too_close_to_player(x, z):
                continue
            if any(math.hypot(x - t.x, z - t.z) < min_separation(t.size, new_size) for t in live):
                continue
            return x, z
        return None

    def _enforce_gap(self, dt: float) -> None:
        ts = [t for t in self.tornadoes.values() if not t.is_dev_event]
        for i in range(len(ts)):
            for j in range(i + 1, len(ts)):
                a, b = ts[i], ts[j]
                need = min_separation(a.size, b.size)
                dx, dz = b.x - a.x, b.z - a.z
                d = math.hypot(dx, dz)
                if d >= need:
                    continue
                if d < 1e-3:
                    dx, dz, d = 1.0, 0.0, 1.0
                move = min(need - d, 15.0 * dt) / 2      # gentle push, max 15 m/s total
                nx, nz = dx / d, dz / d
                a.x -= nx * move; a.z -= nz * move
                b.x += nx * move; b.z += nz * move

    def _spawn_tornado_from_cell(self, cell: StormCell,
                                 live: List[TornadoState]) -> Optional[TornadoState]:
        if len(self.tornadoes) >= MAX_TORNADOES_GLOBAL:
            return None

        first = not cell.family_rolled
        if first:
            tornado_class = choose_tornado_class(cell.potential)
            idx = TORNADO_CLASSES.index(tornado_class)
        else:
            tornado_class, idx = choose_family_class(cell.first_class_idx)

        point = self._find_spawn_point(cell, tornado_class["size"], live)
        if point is None:
            return None
        x, z = point

        if first:
            cls_num = idx + 1
            producer = cell.force_producer or random.random() < PRODUCER_CHANCE
            lo, hi = FAMILY_EXTRA
            cell.budget = 1 + (random.randint(lo, hi) if producer else 0)
            cell.first_class_idx = idx
            cell.family_rolled = True
            life = random.uniform(*FIRST_LIFE_SCALE) if producer else 1.0
        else:
            life = random.uniform(*LATER_LIFE_SCALE)

        tornado = build_tornado(
            tornado_class, x, z,
            route=(cell.dir_x, cell.dir_z, cell.end_x, cell.end_z),
            life_scale=life,
        )
        if live:
            tornado.speed = live[0].speed
        self.tornadoes[tornado.id] = tornado
        if tornado_class["size"] >= 4:
            cell.radius = max(cell.radius, 450.0 + 150.0 * tornado_class["size"])
        cell.tornado_ids.append(tornado.id)
        tornado.cell_id = cell.id
        tornado.target_x = cell.end_x
        tornado.target_z = cell.end_z
        cell.budget -= 1
        cell.family_timer = random.uniform(*FAMILY_GAP)
        if cell.tornado_id is None:
            cell.tornado_id = tornado.id
            cell.off_x, cell.off_z = cell.x - x, cell.z - z
        return tornado

    def _maybe_spawn_family(self, cell: StormCell,
                            live: List[TornadoState]) -> Optional[TornadoState]:
        if cell.budget <= 0:
            return None
        if live:
            if cell.family_timer > 0 or len(live) >= MAX_PER_CELL:
                return None
            if len(self.tornadoes) >= MAX_TORNADOES_GLOBAL:
                return None
        elif cell.family_rolled and cell.family_timer > 0:
            return None
        return self._spawn_tornado_from_cell(cell, live)

    def _attach_instant_cell(self, tornado: TornadoState, radius: float,
                             peak: float = 1.0, producer: bool = False) -> None:
        """Dev tornadoes (manual spawn / EF6 event) get a full-strength parent storm immediately."""
        ox, oz = anchor_offset(tornado.dir_x, tornado.dir_z, radius)
        class_idx = next(
            (i for i, tornado_class in enumerate(TORNADO_CLASSES)
             if tornado_class["name"] == tornado.class_name),
            None,
        )
        family_budget = 0
        if producer and class_idx is not None:
            lo, hi = FAMILY_EXTRA
            family_budget = random.randint(lo, hi)
        cell = StormCell(
            id=str(uuid.uuid4()),
            x=tornado.x - ox, z=tornado.z - oz,
            dir_x=tornado.dir_x, dir_z=tornado.dir_z, speed=tornado.speed,
            radius=radius, peak=peak, potential=1.0, will_tornado=True,
            end_x=tornado.x, end_z=tornado.z,
            develop_time=1.0, mature_time=1.0,
            decay_time=random.uniform(*CELL_DECAY),
            phase="tornadic", intensity=peak, wall_cloud=1.0,
            tornado_id=tornado.id, off_x=-ox, off_z=-oz,
            budget=family_budget, tornado_ids=[tornado.id], family_rolled=True,
            first_class_idx=class_idx or 0,
        )
        tornado.cell_id = cell.id
        tornado.target_x = cell.end_x
        tornado.target_z = cell.end_z
        self.cells[cell.id] = cell

    def _emit_lightning(self, cell: StormCell, dt: float) -> None:
        if cell.intensity < 0.45:
            return
        cell.lightning_timer -= dt
        if cell.lightning_timer > 0.0:
            return
        cell.lightning_timer = random.uniform(5.0, 18.0) / (0.4 + cell.intensity)
        r = cell.radius * 0.85 * math.sqrt(random.random())
        a = random.random() * math.tau
        self._lightning.append({
            "x": cell.x + math.cos(a) * r,
            "z": cell.z + math.sin(a) * r,
            "size": random.uniform(5.0, 9.0),
        })

    def _step_cells(self, dt: float) -> Optional[TornadoState]:
        spawned = None
        self._merge_colliding_cells()
        for cell_id in list(self.cells.keys()):
            cell = self.cells[cell_id]
            live = [self.tornadoes[i] for i in cell.tornado_ids if i in self.tornadoes]
            cell.tornado_ids = [t.id for t in live]
            if not live:
                cell.tornado_id = None
            elif cell.tornado_id not in cell.tornado_ids:
                lead = live[0]
                cell.tornado_id = lead.id
                cell.off_x, cell.off_z = cell.x - lead.x, cell.z - lead.z
            lead = self.tornadoes.get(cell.tornado_id) if cell.tornado_id else None
            for tornado in live:
                tornado.cell_id = cell.id
                tornado.rain_wrap = 0.0
                tornado.target_x = cell.end_x
                tornado.target_z = cell.end_z
                tornado.dir_x, tornado.dir_z = rotate_toward(
                    tornado.dir_x, tornado.dir_z, cell.dir_x, cell.dir_z,
                    MAX_TURN_RATE * dt,
                )

            if step_cell(cell, lead, dt):
                del self.cells[cell_id]
                continue
            if cell.phase == "tornadic" and self.dev_event_state == "idle":
                cell.family_timer -= dt
                t = self._maybe_spawn_family(cell, live)
                spawned = spawned or t
            self._emit_lightning(cell, dt)
        return spawned

    def drain_lightning(self) -> List[dict]:
        strikes, self._lightning = self._lightning, []
        return strikes

    def cells_snapshot(self) -> List[dict]:
        return [c.to_public_dict() for c in self.cells.values()]

    # ------------------------------------------------------------------ main tick
    def tick(self, dt: float) -> Optional[TornadoState]:
        spawned = None

        if self.dev_event_state == "countdown":
            self.dev_countdown -= dt
            if self.dev_countdown <= 0:
                self.spawn_dev_ef6(self._dev_spawn_x, self._dev_spawn_z)
                self.dev_event_state = "active"

        elif self.dev_event_state == "active":
            if not any(t.is_dev_event for t in self.tornadoes.values()):
                self.dev_event_state = "idle"

        if not self.has_players():
            self.population_timer = 0.0
            return None

        if self.dev_event_state == "idle":
            self.population_timer += dt
            interval = EMPTY_CHECK_INTERVAL if not self.cells else CHECK_INTERVAL

            if self.population_timer >= interval:
                self.population_timer = 0.0
                count = len(self.cells)

                if count == 0:
                    self._spawn_cell(warm=True)
                elif count == 1 and random.random() < EXTRA_SPAWN_CHANCE_1:
                    self._spawn_cell()
                elif count == 2 and random.random() < EXTRA_SPAWN_CHANCE_2:
                    self._spawn_cell()

            self.outbreak_timer -= dt
            if self.outbreak_timer <= 0:
                self.outbreak_timer = random.uniform(*OUTBREAK_CHECK)
                if random.random() < OUTBREAK_CHANCE:
                    while len(self.cells) < MAX_PRIMARY:
                        self._spawn_cell(force_producer=True)

        for tornado_id in list(self.tornadoes.keys()):
            tornado = self.tornadoes[tornado_id]
            tornado.age += dt
            _step_appearance_state(tornado, dt)

            has_route = tornado.target_x is not None
            if has_route:
                tornado.remaining_distance = math.hypot(
                    tornado.target_x - tornado.x, tornado.target_z - tornado.z
                )

            if (
                has_route
                and tornado.remaining_distance <= max(tornado.speed * dt, 1.0)
            ):
                tornado.x = tornado.target_x
                tornado.z = tornado.target_z
                tornado.target_x = None
                tornado.target_z = None
                has_route = False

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

            if not tornado.boundary_stopped and tornado.state not in FADING_STATES:
                tornado.x += tornado.dir_x * speed * dt
                tornado.z += tornado.dir_z * speed * dt

            if tornado.speed_timer >= SPEED_INTERVAL:
                tornado.speed_timer = 0.0
                tornado.speed = random.uniform(TORNADO_SPEED_MIN, TORNADO_SPEED_MAX)

            reached_boundary = False
            if tornado.x < WORLD_MIN_X or tornado.x > WORLD_MAX_X:
                tornado.x = max(WORLD_MIN_X, min(WORLD_MAX_X, tornado.x))
                reached_boundary = True
            if tornado.z < WORLD_MIN_Z or tornado.z > WORLD_MAX_Z:
                tornado.z = max(WORLD_MIN_Z, min(WORLD_MAX_Z, tornado.z))
                reached_boundary = True
            if reached_boundary and not tornado.boundary_stopped:
                tornado.boundary_stopped = True
                tornado.target_x = None
                tornado.target_z = None
                if tornado.state not in FADING_STATES:
                    if tornado.evolve and tornado.evolution_level > 1.0:
                        tornado.boundary_decay_from = tornado.evolution_level
                        tornado.state = "boundary_decay"
                    else:
                        tornado.state = "weakening"
                    tornado.state_timer = 0.0

        # cells run after tornadoes so a cell follows its tornado's freshly updated position
        self._enforce_gap(dt)
        return spawned or self._step_cells(dt)

    # ------------------------------------------------------------------ dev spawns
    def spawn_dev_ef6(self, x: float, z: float) -> Optional[TornadoState]:
        self.tornadoes.clear()
        self.cells.clear()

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
        self._attach_instant_cell(ef6, radius=1100.0)
        return ef6

    def spawn_manual_dev_tornado(self, class_name: str, x: float, z: float) -> bool:
        if self.dev_event_state != "idle" or len(self.tornadoes) >= MAX_TORNADOES_GLOBAL:
            return False

        tornado_class = next((c for c in TORNADO_CLASSES if c["name"] == class_name), None)
        if tornado_class is None:
            return False

        tornado = build_tornado(tornado_class, float(x), float(z))
        self.tornadoes[tornado.id] = tornado
        self._attach_instant_cell(
            tornado,
            radius=450.0 + 150.0 * tornado_class["size"],
            producer=random.random() < PRODUCER_CHANCE,
        )
        return True

    def snapshot(self) -> dict:
        return {tid: t.to_public_dict() for tid, t in self.tornadoes.items()}

    def reset(self) -> None:
        self.tornadoes.clear()
        self.cells.clear()
        self._lightning.clear()
        self.population_timer = 0.0
        self.outbreak_timer = random.uniform(*OUTBREAK_CHECK)
        self.dev_event_state = "idle"
        self.dev_countdown = 0.0
        self._dev_spawn_x = 0.0
        self._dev_spawn_z = 0.0


tornado_room = TornadoRoom()
