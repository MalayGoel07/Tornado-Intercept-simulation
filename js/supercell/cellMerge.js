// cellMerge.js
// When the server deletes the smaller of two colliding supercells it can do so while the two clouds are still
// far apart on screen. This tracker notices a cell that vanished while it was still strong, keeps it alive as a
// "ghost" (same id, so the cloud rig and radar keep drawing it), lets it glide into real contact with the larger
// cell, and only THEN fades it out slowly.
//
// Feed it the REAL cell list every frame; use `ghosts` (or the concatenation) wherever cells are rendered.

const DEFAULTS = {
  minIntensity: 0.3,   // a cell that already faded out on its own is not a collision
  maxSearch: 3500,     // m: how far away the larger cell may be and still count as the collision partner
  largerBy: 0.9,       // partner must have radius >= this * ghost radius
  contactScale: 0.55,  // contact when distance <= (rGhost + rTarget) * this
  minSpeed: 12,        // m/s approach speed limits
  maxSpeed: 60,
  approachTime: 15,    // aims to close the gap in about this many seconds (clamped by min/max speed)
  maxApproach: 45,     // s: give up approaching and start fading
  fadeSeconds: 20,     // s: slow disappearance after contact
  drift: 0.18          // 1/s: fading cell keeps sliding toward the larger cell's centre
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export function createCellMergeTracker(options = {}) {
  const T = { ...DEFAULTS, ...options };
  const known = new Map();   // id -> last snapshot of every real cell
  const ghosts = [];

  function pickTarget(from, cells) {
    let best = null, bestDistance = T.maxSearch;
    for (const c of cells) {
      if (c.id === from.id || c.cloudOnly || c.intensity < 0.15) continue;
      if (c.radius < from.radius * T.largerBy) continue;
      const d = Math.hypot(c.x - from.x, c.z - from.z);
      if (d < bestDistance) { bestDistance = d; best = c; }
    }
    return best;
  }

  function makeGhost(snap, target) {
    return {
      ...snap, ghost: true, merging: true,
      targetId: target.id, phase: 'approach', t: 0, age: 0,
      baseRadius: snap.radius, baseIntensity: snap.intensity, baseWall: snap.wall || 0,
      offX: (snap.ax ?? snap.x) - snap.x, offZ: (snap.az ?? snap.z) - snap.z
    };
  }

  function update(dt, cells) {
    const present = new Map();
    for (const c of cells) present.set(c.id, c);

    // 1) cells that were here last frame and are gone now
    for (const [id, snap] of known) {
      if (present.has(id)) continue;
      known.delete(id);
      if (snap.cloudOnly || snap.intensity < T.minIntensity) continue;
      if (ghosts.some(g => g.id === id)) continue;
      const target = pickTarget(snap, cells);
      if (target) ghosts.push(makeGhost(snap, target));
    }
    // a ghost id that the server brings back is a real cell again
    for (let i = ghosts.length - 1; i >= 0; i--) if (present.has(ghosts[i].id)) ghosts.splice(i, 1);
    for (const c of cells) known.set(c.id, { ...c });

    // 2) advance the ghosts
    for (let i = ghosts.length - 1; i >= 0; i--) {
      const g = ghosts[i];
      let target = present.get(g.targetId);
      if (!target) { target = pickTarget(g, cells); if (target) g.targetId = target.id; }

      if (g.phase === 'approach') {
        if (!target) { g.phase = 'merge'; g.t = 0; }
        else {
          g.age += dt;
          const dx = target.x - g.x, dz = target.z - g.z, dist = Math.hypot(dx, dz) || 1;
          const contact = (g.baseRadius + target.radius) * T.contactScale;
          if (dist <= contact || g.age > T.maxApproach) { g.phase = 'merge'; g.t = 0; }
          else {
            const speed = clamp(dist / T.approachTime, T.minSpeed, T.maxSpeed);
            const step = Math.min(speed * dt, dist - contact);
            g.x += dx / dist * step; g.z += dz / dist * step;
            const k = 1 - Math.exp(-dt * 1.5);                       // face the direction of travel
            g.dirX += (dx / dist - g.dirX) * k; g.dirZ += (dz / dist - g.dirZ) * k;
          }
        }
      }
      if (g.phase === 'merge') {
        g.t += dt;
        const f = smooth(g.t / T.fadeSeconds);
        if (target) {
          const k = 1 - Math.exp(-T.drift * dt);
          g.x += (target.x - g.x) * k; g.z += (target.z - g.z) * k;
        }
        g.intensity = g.baseIntensity * (1 - f);
        g.radius = g.baseRadius * (1 - 0.3 * f);
        g.wall = g.baseWall * (1 - f);
        if (f >= 1 || g.intensity < 0.02) { ghosts.splice(i, 1); continue; }
      }
      const s = g.radius / g.baseRadius;
      g.ax = g.x + g.offX * s; g.az = g.z + g.offZ * s;
    }
    return ghosts;
  }

  return { update, ghosts, tune: T };
}