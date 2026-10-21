// stormLocal.js - how stormy is it *where the player is*?
//
// Replaces the old global "it is raining everywhere" flag. Weather becomes a field around storm cells:
// sky darkening, cloud cover, rain, fog and ambience all follow the player's distance to the nearest cell.
//
// Sources, in order:
//   1. server storm cells (networkSystem.getStormCells())  -> real parent storms
//   2. fallback (offline / no cells yet): a synthetic storm around every tornado

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const MAX_EXTRAPOLATE_S = 5;   // never dead-reckon a cell longer than this if the socket stalls

export function createLocalStorm({ getServerCells, getTornadoes }) {
  const cells = [];   // working list, reused every frame: {id, x, z, radius, intensity, wall}
  const out = { cloud: 0, rain: 0, core: 0, wall: 0, dist: Infinity };

  function extrapolate(c, now) {
    const dt = c.t ? Math.min(MAX_EXTRAPOLATE_S, (now - c.t) / 1000) : 0;
    return { x: c.x + c.dirX * c.speed * dt, z: c.z + c.dirZ * c.speed * dt };
  }

  function gather() {
    cells.length = 0;
    const server = getServerCells();
    if (server.length) {
      const now = performance.now();
      for (const c of server) {
        const p = extrapolate(c, now);
        const tornado = c.tornadoId
          ? getTornadoes().find((t) => String(t.serverId) === String(c.tornadoId))
          : null;
        // Keep the supercell deck and radar footprint centered on the server's
        // storm cell. The tornado can wander well away from that center; only
        // the wall cloud should follow the tornado itself.
        const centerX = p.x;
        const centerZ = p.z;
        const wallX = tornado?.group.position.x ?? centerX;
        const wallZ = tornado?.group.position.z ?? centerZ;
        cells.push({
          id: c.id,
          x: centerX,
          z: centerZ,
          radius: c.radius,
          intensity: c.intensity,
          wall: c.wallCloud || 0,
          dirX: c.dirX,
          dirZ: c.dirZ,
          hasTornado: !!c.tornadoId,
          tornadoId: c.tornadoId,
          tornadoIds: c.tornadoIds || (c.tornadoId ? [c.tornadoId] : []),
          tornadoSize: tornado?.evolutionSize ?? tornado?.class?.size,
          spinDirection: tornado?.spinDirection ?? 1,
          ax: wallX,
          az: wallZ
        });
      }
      return;
    }
    for (const t of getTornadoes()) {
      if (t.parent || t.state === 'removed') continue;
      cells.push({
        id: t.serverId || t,
        x: t.group.position.x, z: t.group.position.z,
        radius: 450 + 220 * (t.evolutionSize ?? t.class.size),
        intensity: clamp(0.5 + 0.5 * (t.lifecycleStrength || 0), 0, 1),
        wall: 1,
        dirX: t.direction ? t.direction.x : 1,
        dirZ: t.direction ? t.direction.y : 0,
        hasTornado: true,
        tornadoId: t.serverId,
        tornadoIds: t.serverId ? [t.serverId] : [],
        tornadoRef: t,
        tornadoSize: t.evolutionSize ?? t.class.size,
        spinDirection: t.spinDirection ?? 1,
        ax: t.group.position.x,
        az: t.group.position.z
      });
    }
  }

  // pos = {x, z}; returns smoothed storm state at that point
  function update(pos, dt) {
    gather();
    let cloud = 0, rain = 0, core = 0, wall = 0, dist = Infinity;
    for (const c of cells) {
      const d = Math.hypot(pos.x - c.x, pos.z - c.z);
      const R = c.radius, I = c.intensity;
      // union of overlapping cells: 1 - (1-a)(1-b)
      cloud = 1 - (1 - cloud) * (1 - (1 - smooth(R * 0.55, R * 1.8, d)) * I);   // clouds reach far past the rain
      rain  = 1 - (1 - rain)  * (1 - (1 - smooth(R * 0.20, R * 0.95, d)) * I);
      core  = 1 - (1 - core)  * (1 - (1 - smooth(0, R * 0.40, d)) * I);
      wall  = Math.max(wall, c.wall * (1 - smooth(R * 0.3, R * 1.3, d)));
      if (d < dist) dist = d;
    }
    rain = smooth(0.08, 0.75, rain);   // drizzle at the edge, downpour near the core
    const k = 1 - Math.exp(-dt * 1.5); // smooths snapshot jumps and fast driving
    out.cloud += (cloud - out.cloud) * k;
    out.rain  += (rain  - out.rain)  * k;
    out.core  += (core  - out.core)  * k;
    out.wall  += (wall  - out.wall)  * k;
    out.dist = dist;
    return out;
  }

  // Same cells, extrapolated, in the shape radarMap.js expects. Server cells only (no synthetic ones).
  function serverCellsForRadar() {
    const now = performance.now();
    return getServerCells().map(c => {
      const p = extrapolate(c, now);
      return { id: c.id, x: p.x, z: p.z, dirX: c.dirX, dirZ: c.dirZ, radius: c.radius, intensity: c.intensity };
    });
  }

  return { update, sample: () => out, getCells: () => cells, serverCellsForRadar };
}
