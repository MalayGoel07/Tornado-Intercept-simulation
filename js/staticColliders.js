import { resolveVehicleBox, resolveVehicleCircle } from './vehicleCollision.js';

// One registry for every solid prop that is not a "structure" entry (fences, parked cars, light poles,
// fallen debris, fallen poles, ...). Colliders live in a spatial hash, so a frame only tests what is
// near the vehicle, and any collider (or a whole owner's set) can be removed at any time.
//
//   add({ x, z, hw, hd, rot, height, tag, owner })   -> box   (hw/hd = half extents, rot = rotation.y)
//   add({ x, z, r,        height, tag, owner })      -> circle
//   remove(c) / removeOwner(owner)
//   resolve(vehicle, margin, onCollision)            -> pushes the vehicle out, returns true on a hit
//
// `height` is measured above the terrain at (x, z); a vehicle flying above it passes over.

const CELL = 32;
const keyOf = (ix, iz) => (ix + 2048) * 4096 + (iz + 2048);

export function createStaticColliders({ groundAt = () => 0, reach = 10 } = {}) {
  const grid = new Map();
  const owners = new Map();
  let stamp = 0;
  let nextId = 1;
  let count = 0;

  function cellsFor(c) {
    let ex, ez;
    if (c.type === 'circle') { ex = ez = c.r; }
    else {
      const cs = Math.abs(Math.cos(c.rot)), sn = Math.abs(Math.sin(c.rot));
      ex = cs * c.hw + sn * c.hd;
      ez = sn * c.hw + cs * c.hd;
    }
    const i0 = Math.floor((c.x - ex) / CELL), i1 = Math.floor((c.x + ex) / CELL);
    const j0 = Math.floor((c.z - ez) / CELL), j1 = Math.floor((c.z + ez) / CELL);
    const keys = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) keys.push(keyOf(i, j));
    return keys;
  }

  function add(def) {
    const c = {
      id: nextId++, active: true, stamp: 0,
      type: def.hw === undefined && def.r !== undefined ? 'circle' : 'box',
      x: def.x, z: def.z, hw: def.hw, hd: def.hd, r: def.r,
      rot: def.rot || 0, tag: def.tag || '', owner: def.owner || null
    };
    c.h = def.height ?? 3;
    c.top = null;                       // resolved lazily: terrain may still be changing when props are registered
    c.keys = cellsFor(c);
    for (const k of c.keys) {
      let a = grid.get(k);
      if (!a) grid.set(k, a = []);
      a.push(c);
    }
    if (c.owner) {
      let list = owners.get(c.owner);
      if (!list) owners.set(c.owner, list = []);
      list.push(c);
    }
    count++;
    return c;
  }

  function remove(c) {
    if (!c || !c.active) return;
    c.active = false;
    for (const k of c.keys) {
      const a = grid.get(k);
      if (!a) continue;
      const i = a.indexOf(c);
      if (i >= 0) { a[i] = a[a.length - 1]; a.pop(); }
      if (!a.length) grid.delete(k);
    }
    count--;
  }

  function removeOwner(owner) {
    const list = owners.get(owner);
    if (!list) return;
    for (const c of list) remove(c);
    owners.delete(owner);
  }

  function resolve(vehicle, margin = 0.12, onCollision = null) {
    const px = vehicle.position.x, pz = vehicle.position.z, py = vehicle.position.y;
    const i0 = Math.floor((px - reach) / CELL), i1 = Math.floor((px + reach) / CELL);
    const j0 = Math.floor((pz - reach) / CELL), j1 = Math.floor((pz + reach) / CELL);
    stamp++;
    let hit = false;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = grid.get(keyOf(i, j));
      if (!a) continue;
      for (let n = 0; n < a.length; n++) {
        const c = a[n];
        if (c.stamp === stamp) continue;
        c.stamp = stamp;
        if (c.top === null) c.top = groundAt(c.x, c.z) + c.h;
        if (py > c.top + 0.5) continue;
        hit = (c.type === 'circle'
          ? resolveVehicleCircle(vehicle, c.x, c.z, c.r + margin, onCollision)
          : resolveVehicleBox(vehicle, c.x, c.z, c.hw + margin, c.hd + margin, c.rot, onCollision)) || hit;
      }
    }
    return hit;
  }

  return { add, remove, removeOwner, resolve, get size() { return count; } };
}
