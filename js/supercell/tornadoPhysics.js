// tornadoPhysics.js
// Physically based vehicle <-> tornado interaction.
//
//  * Wind field   : Rankine-style vortex (solid-body core, r^-0.75 outside), surface inflow, outflow aloft,
//                   updraft column, translation of the storm, plus smooth random gusts.
//  * Forces       : quadratic aerodynamic drag on the relative wind (nose / side / vertical), roof+underbody lift.
//  * Ground       : Coulomb friction with lift-reduced normal force; vehicle slides, then tips, then lifts off.
//  * Rotation     : tipping about the lee-side wheels (roll + pitch), free tumbling in the air, yaw coupled to
//                   the local rotation of the air (so vehicles spin while orbiting the funnel).
//  * Spikes/pads  : TIV / AIV / DIV spikes bite and tear out RANDOMLY (stochastic per-spike state machine).
//  * Damage       : random debris strikes (energy based) + impact energy on landing / tumbling.
//
// Axes (same as main.js):  forward f = (sin h, cos h),  left l = (cos h, -sin h),  +pitch = nose up,
// +roll = tips toward the left.  Units: SI (m, s, kg, N).

const G = 9.81;
const RHO = 1.2;
const TIP_MAX = 1.45;          // rad, vehicle resting on its side
const AMAX = 12 * G;           // numeric safety clamp on any single aerodynamic acceleration

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rnd = Math.random;
const randn = () => { let u = 0; while (u === 0) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * rnd()); };
const expRand = (mean) => -Math.log(1 - rnd()) * mean;
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// ---------------------------------------------------------------------------------------------
//  Vehicle data. Index = VEHICLE_TIERS index (0 Sedan, 1 Probe Truck, 2 DOM2,
//  3 TIV-1, 4 TIV-2, 5 DOM3, 6 Dow-6, 7 DIV, 8 DOM1, 9 RaXPol, 10 TA, 11 TITUS).
//  mass kg | L,W,H m | cgH/cpH = centre-of-gravity / centre-of-pressure height m
//  Af/As/Ap = frontal / side / plan area m^2 | Cd* drag coeffs | Cl lift coeff (roof + underbody)
//  armor  : thr = joules a debris hit needs before it hurts, perHP = joules per hit-point above thr
//  impact : e0 = J/kg absorbed for free, perHP = J/kg per hit-point (landing / tumbling)
//  anchor : hold = horizontal hold (x weight, all spikes set), pull = uplift hold (x weight),
//           contact = deploy progress where spikes touch ground, spread = soil randomness,
//           slipFrac = fraction of hold still resisting while a spike is ploughing,
//           failScale = how readily spikes tear out, baseMul = effective track width multiplier
// ---------------------------------------------------------------------------------------------
export const VEHICLE_PHYSICS = [
  // 0 Sedan
  { name: 'Sedan', mass: 3000, L: 4.8, W: 1.9, H: 1.5, cgH: 0.55, cpH: 0.80, Af: 2.2, As: 6.4, Ap: 8.4,
    CdF: 0.40, CdS: 1.25, CdV: 2.10, Cl: 0.50, armor: { thr: 400, perHP: 2500 }, impact: { e0: 10, perHP: 1.3 }, anchor: null },
  // 1 Probe Truck
  { name: 'Probe Truck', mass: 4500, L: 6.2, W: 2.2, H: 2.7, cgH: 1.05, cpH: 1.35, Af: 4.9, As: 15, Ap: 13,
    CdF: 0.60, CdS: 1.30, CdV: 2.40, Cl: 0.38, armor: { thr: 1200, perHP: 4500 }, impact: { e0: 14, perHP: 2.0 }, anchor: null },
  // 2 DOM2 (weaker than TIV-1)
  { name: 'DOM2', mass: 11000, L: 6.4, W: 2.7, H: 2.4, cgH: 0.85, cpH: 1.15, Af: 5.2, As: 14.0, Ap: 16.0,
    CdF: 0.55, CdS: 1.25, CdV: 3.2, Cl: 0.30, armor: { thr: 4000, perHP: 7000 }, impact: { e0: 16, perHP: 2.8 },
    anchor: { type: 'spikes', n: 2, hold: 2.25, pull: 0.1, contact: 0.55, spread: 0.30, slipFrac: 0.40, failScale: 0.75, baseMul: 1.15 },
    liftMul: 1.0, dragMul: 1.0 },
  // 3 TIV-1 (formerly AIV)
  { name: 'AIV', mass: 12000, L: 6.7, W: 2.6, H: 2.3, cgH: 1.0, cpH: 1.15, Af: 5.6, As: 14.5, Ap: 17,
    CdF: 0.60, CdS: 1.30, CdV: 3.70, Cl: 0.25, armor: { thr: 6000, perHP: 9000 }, impact: { e0: 20, perHP: 3.5 },
    anchor: { type: 'spikes', n: 4, hold: 2.5, pull: 0.2, contact: 0.55, spread: 0.32, slipFrac: 0.38, failScale: 0.5, baseMul: 1.2 } },
  // 4 TIV-2 (formerly TIV)
  { name: 'TIV', mass: 15000, L: 6.4, W: 2.7, H: 2.2, cgH: 0.80, cpH: 0.92, Af: 5.0, As: 13.5, Ap: 15.5,
    CdF: 0.50, CdS: 1.10, CdV: 2.60, Cl: 0.05, armor: { thr: 9000, perHP: 12000 }, impact: { e0: 22, perHP: 4 },
    anchor: { type: 'spikes', n: 4, hold: 4.0, pull: 0.35, contact: 0.55, spread: 0.24, slipFrac: 0.40, failScale: 0.35, baseMul: 1.3 },
    liftMul: 0.7, dragMul: 0.85 },
  // 5 DOM3
  { name: 'DOM3', mass: 13000, L: 6.5, W: 2.8, H: 2.5, cgH: 0.95, cpH: 1.20, Af: 5.7, As: 15.2, Ap: 17.0,
    CdF: 0.54, CdS: 1.20, CdV: 2.80, Cl: 0.08, armor: { thr: 7000, perHP: 10000 }, impact: { e0: 20, perHP: 3.6 },
    anchor: { type: 'spikes', n: 2, hold: 3.25, pull: 0.3, contact: 0.55, spread: 0.25, slipFrac: 0.45, failScale: 0.50, baseMul: 1.20 },
    liftMul: 0.85, dragMul: 0.95 },
  // 6 Dow-6
  { name: 'Dow-6', mass: 8000, L: 8.9, W: 2.9, H: 3.4, cgH: 1.5, cpH: 1.9, Af: 8, As: 24, Ap: 24,
    CdF: 0.70, CdS: 1.30, CdV: 6.40, Cl: 0.30, armor: { thr: 3000, perHP: 7000 }, impact: { e0: 18, perHP: 2.5 },
    anchor: { type: 'pads', n: 4, hold: 0.60, pull: 0.0, contact: 0.78, spread: 0.08, slipFrac: 0.85, failScale: 0.8, baseMul: 1.6 } },
  // 7 DIV
  { name: 'DIV', mass: 20000, L: 6.4, W: 2.5, H: 2.2, cgH: 0.95, cpH: 1.10, Af: 5.0, As: 13.5, Ap: 15.5,
    CdF: 0.55, CdS: 1.30, CdV: 1.80, Cl: 0.08, armor: { thr: 25000, perHP: 40000 }, impact: { e0: 40, perHP: 14 },
    anchor: { type: 'spikes', n: 4, hold: 6.0, pull: 0.6, contact: 0.55, spread: 0.25, slipFrac: 0.30, failScale: 0.15, baseMul: 1.5 } },
  // 8 DOM1 (lighter and less storm resistant than DOM2; two weaker deployed spikes)
  { name: 'DOM1', mass: 10000, L: 6.2, W: 2.9, H: 3.4, cgH: 1.15, cpH: 1.65, Af: 6.0, As: 16, Ap: 18,
    CdF: 0.68, CdS: 1.35, CdV: 3.5, Cl: 0.34, armor: { thr: 2500, perHP: 5000 }, impact: { e0: 15, perHP: 2.4 },
    anchor: { type: 'spikes', n: 2, hold: 1.5, pull: 0.1, contact: 0.58, spread: 0.35, slipFrac: 0.48, failScale: 1.0, baseMul: 1.05 } },
  // 9 RaXPol: Dow-6 performance with lighter storm protection and deployable pads.
  { name: 'RaXPol', mass: 7000, L: 8.0, W: 2.7, H: 4.0, cgH: 1.5, cpH: 2.1, Af: 6.0, As: 22, Ap: 22,
    CdF: 0.70, CdS: 1.35, CdV: 6.6, Cl: 0.36, armor: { thr: 2200, perHP: 5500 }, impact: { e0: 15, perHP: 2.2 },
    anchor: { type: 'pads', n: 4, hold: 0.45, pull: 0.0, contact: 0.78, spread: 0.12, slipFrac: 0.90, failScale: 1.0, baseMul: 1.4 } },
  // 10 TA (similar to DOM1, without spikes)
  { name: 'TA', mass: 10000, L: 6.2, W: 2.9, H: 3.4, cgH: 1.15, cpH: 1.65, Af: 6.0, As: 16, Ap: 18,
    CdF: 0.68, CdS: 1.35, CdV: 3.5, Cl: 0.34, armor: { thr: 2500, perHP: 5000 }, impact: { e0: 15, perHP: 2.4 }, anchor: null },
  // 11 TITUS: four deployable spikes with slightly less hold than TIV-1.
  { name: 'TITUS', mass: 11000, L: 9.5, W: 3.8, H: 4.3, cgH: 1.55, cpH: 2.05, Af: 7.0, As: 29, Ap: 34,
    CdF: 0.65, CdS: 1.30, CdV: 5.2, Cl: 0.30, armor: { thr: 6000, perHP: 8000 }, impact: { e0: 18, perHP: 3.0 },
    anchor: { type: 'spikes', n: 4, hold: 2.5, pull: 0.2, contact: 0.88, spread: 0.32, slipFrac: 0.38, failScale: 0.65, baseMul: 1.2 } },
];
for (const p of VEHICLE_PHYSICS) {
  p.halfTrack = p.W * 0.42;
  p.halfBase = p.L * 0.35;
  p.Ir = p.mass * (p.W * p.W + p.H * p.H) / 12 * 1.15;
  p.Ip = p.mass * (p.L * p.L + p.H * p.H) / 12 * 1.15;
  p.Iy = p.mass * (p.L * p.L + p.W * p.W) / 12 * 1.15;
}

const WIND_FALLBACK = { EF0: 30, EF1: 38, EF2: 54, EF3: 67, EF4: 83, EF5: 100, EF6: 140 };

// ---------------------------------------------------------------------------------------------
//  Wind field of one tornado, added into `acc`.  `dom` remembers the strongest contributor.
// ---------------------------------------------------------------------------------------------
function addVortexWind(t, px, py, pz, acc, dom) {
  const dx = px - t.group.position.x, dz = pz - t.group.position.z;
  const r = Math.max(Math.hypot(dx, dz), 0.01);
  const R = Math.max(t.coreRadius || 10, 8);                       // radius of maximum wind
  const reach = (t.outerRadius || R * 4) * 2.5;
  if (r >= reach) return;
  const Vmax = (t.evolutionWindMS ?? t.class?.windMS ?? WIND_FALLBACK[t.class?.name] ?? 60) * (t.lifecycleStrength ?? 1);
  if (!(Vmax > 0.5)) return;
  const fade = 1 - sstep(r, reach * 0.5, reach);
  const rho = r / R;
  const H = Math.max(40, t.visualHeight ?? 85 * (t.group.scale?.y ?? 1));
  const z = Math.max(0, py - (t.group.position.y || 0));
  const zr = z / H;
  const hv = (1 - 0.45 * sstep(zr, 0.4, 1.2)) * (1 - sstep(zr, 1.2, 2.2));
  const surf = 0.82 + 0.18 * sstep(z, 0, 12);          // boundary-layer drag near the ground
  const vt = (rho < 1 ? rho : Math.pow(rho, -0.75)) * Vmax * hv * fade * 0.92 * surf;
  const rx = dx / r, rz = dz / r, sd = t.spinDirection || 1;
  // Stronger near-ground inflow restores the inward pull that was present in
  // main.js's previous force model; aerodynamic drag converts it into vehicle force.
  const inflow = 0.68 * (1 - sstep(zr, 0.05, 0.35)) * Math.min(1, rho * 1.5);
  const outflow = 0.30 * sstep(zr, 0.55, 0.9) * Math.min(1, rho);                   // aloft
  const vr = vt * (outflow - inflow);
  const Hv = clamp(H * 0.6, 40, 200);                                               // height the updraft reaches
  const zv = z / Hv;
  const pw = Math.exp(-Math.pow(rho / 1.15, 2.2));
  const zw = (0.8 + 0.2 * sstep(zv, 0, 0.12)) * (1 - sstep(zv, 0.6, 1.1));
  const w = 0.7 * Vmax * pw * zw * fade;                                            // updraft
  const tw = Math.exp(-(rho / 3) * (rho / 3)) * fade;                               // storm motion
  const tx = t.direction ? t.direction.x * (t.speed || 0) * tw : 0;
  const tz = t.direction ? t.direction.y * (t.speed || 0) * tw : 0;
  acc.x += rx * vr - rz * sd * vt + tx;
  acc.z += rz * vr + rx * sd * vt + tz;
  acc.y += w;
  if (vt > dom.vt) {
    dom.t = t; dom.vt = vt; dom.rho = rho; dom.rx = rx; dom.rz = rz;
    // angular velocity of the air itself: Vmax/R in the core, falling off outside
    dom.omega = sd * clamp((Vmax / R) * (rho < 1 ? 1 : Math.pow(rho, -1.75)) * hv * fade, 0, 2.5);
  }
}

// ---------------------------------------------------------------------------------------------
//  Spike / pad anchors: every spike is its own random state machine.
//    0 = free (retracted / torn out)   1 = set (holding)   2 = slipping (ploughing a furrow)
// ---------------------------------------------------------------------------------------------
function stepAnchor(S, P, c) {
  const o = S.anchorOut; o.Rs = 0; o.Rk = 0; o.pull = 0; o.active = false;
  const spec = P.anchor;
  if (!spec) return o;
  if (!S.spikes || S.spikesTier !== c.tier) {
    S.spikes = Array.from({ length: spec.n }, () => ({ st: 0, k: 1, t: 0 }));
    S.spikesTier = c.tier;
  }
  if (!c.grounded || c.grip < 0.05 || S.ripT > 0 || S.settleT > 0) { for (const s of S.spikes) s.st = 0; return o; }
  const Snom = spec.hold * c.mass * G / spec.n * c.grip;
  const Unom = spec.pull * c.mass * G / spec.n * c.grip;
  const baseS = 0.30 * c.mu * c.N * c.grip, baseK = 0.25 * c.mu * c.N * c.grip;   // skirts / tyres on the ground
  let sumSet = 0;
  for (const s of S.spikes) if (s.st === 1) sumSet += s.k * Snom;
  const u = c.Fh / Math.max(sumSet + baseS, 1);                                     // load / capacity
  const fs = spec.failScale ?? 1, dt = c.dt;
  for (const s of S.spikes) {
    if (s.st === 0) {                                  // bites faster when the vehicle is not racing along
      if (rnd() < 1 - Math.exp(-(c.speed < 5 ? 3 : 0.6) * dt)) { s.st = 1; s.k = clamp(Math.exp(spec.spread * randn()) * S.rebiteMul, 0.35, 1.7); }
    } else if (s.st === 1) {                           // random tear-out: soil crumble below capacity, certain above
      const over = Math.max(0, u - 0.55);
      const rate = fs * (0.02 + 2.4 * over * over) + (u > 1 ? 7 : 0);
      if (rnd() < 1 - Math.exp(-rate * dt)) { s.st = 2; s.t = expRand(0.5) + 0.15; }
    } else {                                           // ploughing; may re-bite once slowed down
      s.t -= dt;
      if (s.t <= 0 && c.speed < 8 && u < 1.6 && rnd() < 1 - Math.exp(-2.5 * dt)) {
        s.st = 1; s.k = 0.8 * clamp(Math.exp(spec.spread * randn()), 0.45, 1.5);   // disturbed soil = weaker
      }
    }
  }
  for (const s of S.spikes) {
    if (s.st === 1) { o.Rs += s.k * Snom; o.Rk += 0.8 * s.k * Snom; o.pull += Unom * Math.min(1.3, s.k); }
    else if (s.st === 2) { o.Rs += spec.slipFrac * Snom; o.Rk += spec.slipFrac * Snom * 0.9; }
  }
  o.Rs += baseS; o.Rk += baseK; o.active = true;
  if (o.Rs > baseS + 1) S.rebiteMul = Math.min(1, S.rebiteMul + 0.12 * dt);
  return o;
}

// ---------------------------------------------------------------------------------------------
//  Coulomb friction helpers (static threshold + kinetic deceleration)
// ---------------------------------------------------------------------------------------------
function coulomb2D(e, ax, az, aS, aK, dt) {
  const aMag = Math.hypot(ax, az), sp = Math.hypot(e.x, e.z);
  if (sp < 0.25 && aMag <= aS) { e.x = 0; e.z = 0; return; }
  e.x += ax * dt; e.z += az * dt;
  const sp2 = Math.hypot(e.x, e.z), dec = aK * dt;
  if (sp2 <= dec) { e.x = 0; e.z = 0; return; }
  const k = (sp2 - dec) / sp2; e.x *= k; e.z *= k;
}
function coulomb1D(v, a, aS, aK, dt) {
  if (Math.abs(v) < 0.25 && Math.abs(a) <= aS) return 0;
  v += a * dt;
  const dec = aK * dt;
  return Math.abs(v) <= dec ? 0 : v - Math.sign(v) * dec;
}

// Tipping about the downwind wheel edge.  F = horizontal force toward +theta, b = half track/wheelbase.
function tipStep(theta, omega, F, hcp, hcg, b, Weff, Ip, dt, tauExtra) {
  const s = theta > 0.002 ? 1 : theta < -0.002 ? -1 : (F >= 0 ? 1 : -1);
  let th = theta * s, om = omega * s;
  const tau = F * s * hcp * Math.cos(th) + Weff * (hcg * Math.sin(th) - b * Math.cos(th)) + tauExtra * s * Math.cos(th);
  if (th < 0.002 && tau <= 0) return { theta: 0, omega: 0, hit: 0 };               // sits flat on its wheels
  om += (tau / Ip - 1.2 * om) * dt;
  th += om * dt;
  let hit = 0;
  if (th < 0) { th = 0; om = 0; }
  else if (th > TIP_MAX) { hit = Math.abs(om); th = TIP_MAX; om = om > 0 ? -0.25 * om : om; }
  return { theta: th * s, omega: om * s, hit };
}

// Visual only: rotate the body about the wheel edge (on the ground) or the centre of gravity (in the air).
function pivotOffset(P, roll, pitch, free, o) {
  const Px = free ? 0 : -P.halfTrack * Math.sign(roll), Py = free ? P.cgH : 0;
  const Qy = free ? P.cgH : 0, Qz = free ? 0 : P.halfBase * Math.sign(pitch);
  o.x = Px * Math.cos(roll) + Py * Math.sin(roll) - Px;
  o.y = (-Px * Math.sin(roll) + Py * Math.cos(roll) - Py) + (Qy * Math.cos(pitch) + Qz * Math.sin(pitch) - Qy);
  o.z = -Qy * Math.sin(pitch) + Qz * Math.cos(pitch) - Qz;
}

export function impactDamage(tier, speed, deployed) {
  const P = VEHICLE_PHYSICS[tier] || VEHICLE_PHYSICS[0];
  const e = 0.5 * speed * speed;                                                  // J per kg
  return Math.max(0, e - P.impact.e0) / (P.impact.perHP * (deployed ? 1.25 : 1));
}

function proximityShake(t, d) {
  const danger = t.dangerRadius || 63.5;
  const core = Math.max(t.coreRadius || 10, 8);
  const reach = (t.outerRadius || danger * 1.25) * 1.8;
  if (d >= reach) return 0;
  const approach = 1 - sstep(d, danger, reach);   // faint rumble before the red ring
  const red = 1 - sstep(d, core, danger);         // builds through the red zone
  const inner = 1 - sstep(d, 0, core);            // peaks at the core
  const strength = clamp(t.lifecycleStrength ?? 1, 0, 1);
  const size = clamp(0.5 + (t.evolutionSize ?? t.class?.size ?? 1) * 0.1, 0.5, 1);
  return clamp(0.08 * approach + 0.42 * red + 0.5 * inner * inner, 0, 1) * strength * size;
}

// ---------------------------------------------------------------------------------------------
export function createTornadoVehiclePhysics({ vehicle, getTornadoes, getTornadoRepel = () => 0, applyDamage, shake }) {
  const ext = vehicle.externalVelocity;
  const wind = { x: 0, y: 0, z: 0 };
  const dom = { t: null, vt: 0, rho: 99, omega: 0, rx: 1, rz: 0 };
  const out = { roll: 0, pitch: 0, offset: { x: 0, y: 0, z: 0 }, shake: { roll: 0, pitch: 0, x: 0, y: 0, z: 0 }, windSpeed: 0, free: false, anchored: false };
  const fresh = () => ({
  roll: 0, rollV: 0, pitch: 0, pitchV: 0, yawV: 0,
  gx: 0, gy: 0, gz: 0, gr: 0, gp: 0, gyaw: 0,
  airTime: 0, wasFree: false, tilted: false, rightTimer: 0, coreDwell: 0, ripT: 0, settleT: 0,
  shakeK: 0, shakePh: 0,            // <-- add these
  spikes: null, spikesTier: -1, anchorOut: { Rs: 0, Rk: 0, pull: 0, active: false },
  traction: 1, windSpeed: 0, rebiteMul: 1
});
  let S = fresh();

  function step(c) {
    const dt = c.dt, P = VEHICLE_PHYSICS[c.tier] || VEHICLE_PHYSICS[0], m = P.mass;
    const pos = vehicle.position;
    const h = vehicle.heading, fx = Math.sin(h), fz = Math.cos(h), lx = fz, lz = -fx;
    S.ripT = Math.max(0, S.ripT - dt);

    // ---- contact state --------------------------------------------------------------------
    const touching = pos.y <= c.groundY + 0.45 && ext.y <= 1.0;
    S.airTime = touching ? 0 : S.airTime + dt;
    const free = S.airTime > 0.12;                                   // wheels off the ground
    const tilted = Math.abs(S.roll) > 0.6 || Math.abs(S.pitch) > 0.6;
    const landed = S.wasFree && !free;
    S.settleT = Math.max(0, S.settleT - dt);
    if (landed) { S.settleT = 0.6; S.rebiteMul = 0.7; }
    if (S.ripT > 0) S.rebiteMul = 0.7;
    S.wasFree = free; S.tilted = tilted;
    if ((free || tilted) && vehicle.velocity !== 0) {                 // wheels no longer drive: keep momentum
      ext.x += fx * vehicle.velocity; ext.z += fz * vehicle.velocity; vehicle.velocity = 0;
    }

    // ---- wind at the vehicle --------------------------------------------------------------
    wind.x = wind.y = wind.z = 0; dom.t = null; dom.vt = 0; dom.rho = 99;
    let vortexAccelX = 0, vortexAccelZ = 0;
    let shakeTarget = 0;
    for (const t of getTornadoes()) {
      addVortexWind(t, pos.x, pos.y, pos.z, wind, dom);
      shakeTarget = Math.max(shakeTarget, proximityShake(t, Math.hypot(pos.x - t.group.position.x, pos.z - t.group.position.z)));
      // Retain the game's tier-aware suction and orbiting pull. The old values
      // were applied outside the physics module and stacked without a bound.
      const dx = pos.x - t.group.position.x, dz = pos.z - t.group.position.z;
      const distance = Math.hypot(dx, dz);
      const coreRadius = Math.max(t.coreRadius || 10, 8);
      const outerRadius = Math.max(t.outerRadius || coreRadius * 4, coreRadius);
      if (distance < 0.01 || distance > outerRadius) continue;
      const repel = Math.max(0, getTornadoRepel(t));
      if (repel <= 0) continue;
      const nx = dx / distance, nz = dz / distance;
      const falloff = distance <= coreRadius ? distance / coreRadius : coreRadius / distance;
      const outerFalloff = clamp(1 - distance / outerRadius, 0, 1);
      const strength = repel / 100;
      const classSuction = ({ EF3: 1.8, EF4: 2.5, EF5: 3.5, EF6: 6 })[t.class?.name] || 1;
      const inward = strength * (falloff * 2 + outerFalloff * 1.2) * classSuction * 10;
      const tangent = strength * falloff * 2.8 * 10 * (t.spinDirection || 1);
      vortexAccelX += -nx * inward - nz * tangent;
      vortexAccelZ += -nz * inward + nx * tangent;
    }
    S.shakeK += (shakeTarget - S.shakeK) * (1 - Math.exp(-3 * dt));
    const vortexAccel = Math.hypot(vortexAccelX, vortexAccelZ);
    if (vortexAccel > 18) {
      const scale = 18 / vortexAccel;
      vortexAccelX *= scale;
      vortexAccelZ *= scale;
    }
    const W0 = Math.hypot(wind.x, wind.y, wind.z);
    const tau = clamp(40 / Math.max(W0, 12), 0.35, 2.5);
    const kG = Math.exp(-dt / tau), sG = Math.sqrt(1 - kG * kG);
    S.gx = S.gx * kG + randn() * sG; S.gy = S.gy * kG + randn() * sG; S.gz = S.gz * kG + randn() * sG;
    S.gr = S.gr * kG + randn() * sG; S.gp = S.gp * kG + randn() * sG; S.gyaw = S.gyaw * kG + randn() * sG;
    if (W0 > 1) {
      const nearCore = 1 + 0.9 * (1 - sstep(dom.rho, 1, 4));
      const amp = (0.12 + 0.10 * clamp(Math.hypot(wind.x, wind.z) / 70, 0, 1)) * W0 * nearCore;
      wind.x += S.gx * amp; wind.z += S.gz * amp; wind.y += S.gy * amp * 0.6;
    }
    S.windSpeed = Math.hypot(wind.x, wind.z);

    // ---- aerodynamic forces on the relative wind ------------------------------------------
    const vx = ext.x + fx * vehicle.velocity, vz = ext.z + fz * vehicle.velocity;
    const rwx = wind.x - vx, rwy = wind.y - ext.y, rwz = wind.z - vz;
    const vf = rwx * fx + rwz * fz;                                  // + = air moving toward the nose (tailwind)
    const vl = rwx * lx + rwz * lz;                                  // + = air moving to the left
    const sr = Math.abs(Math.sin(S.roll)), sp = Math.abs(Math.sin(S.pitch));
    const Af = P.Af * (1 - sp) + P.Ap * sp;
    const As = P.As * (1 - sr) + P.Ap * sr;
    const Ap = P.Ap * (1 - 0.5 * (sr + sp)) + 0.5 * (P.As * sr + P.Af * sp);
    let Ff = 0, Fl = 0, Fv = 0, liftN = 0;
    const aero = free || W0 > 2;                                     // normal driving is left untouched
    if (aero) {
      Ff = clamp(0.5 * RHO * P.CdF * Af * Math.abs(vf) * vf, -m * AMAX, m * AMAX);
      Fl = clamp(0.5 * RHO * P.CdS * As * Math.abs(vl) * vl, -m * AMAX, m * AMAX);
      liftN = 0.5 * RHO * P.Cl * Ap * (vf * vf + vl * vl) * (free ? 0.6 : 1);
      // The sampled updraft is an air velocity, so vertical drag alone is too weak
      // to lift heavy vehicles consistently. Give the updraft a modest direct lift
      // contribution while keeping the aerodynamic roof lift and safety clamp.
      Fv = clamp(
        0.5 * RHO * P.CdV * Ap * Math.abs(rwy) * rwy + liftN + m * Math.max(0, wind.y) * 0.13,
        -m * AMAX, m * AMAX
      );
    }
    Ff = clamp(Ff + m * (vortexAccelX * fx + vortexAccelZ * fz), -m * AMAX, m * AMAX);
    Fl = clamp(Fl + m * (vortexAccelX * lx + vortexAccelZ * lz), -m * AMAX, m * AMAX);
    const deployedWindScale = (c.deployed && !free) ? 0.75 : 1;
    Ff *= deployedWindScale;
    Fl *= deployedWindScale;
    Fv *= deployedWindScale;
    const Vrel = Math.sqrt(vf * vf + vl * vl + rwy * rwy);
    const N = Math.max(0, m * G - Fv);                               // normal force left after lift

    // ---- anchors (spikes / pads) ----------------------------------------------------------
    const grip = P.anchor ? sstep(c.deployProgress, P.anchor.contact - 0.05, P.anchor.contact + 0.12) : 0;
    const A = stepAnchor(S, P, {
      tier: c.tier, mass: m, grip, grounded: !free && !tilted, mu: c.mu, N,
      Fh: Math.hypot(Ff, Fl), speed: Math.hypot(ext.x, ext.z), dt
    });

    // ---- vertical: lift-off happens only when lift beats weight + anchor pull-out ----------
    if (free) ext.y += Fv / m * dt;                                  // gravity is applied in main.js
    else if (Fv - A.pull > m * G) { ext.y += (Fv - A.pull) / m * dt; S.ripT = 1.0; }   // spikes rip out

    // ---- horizontal ------------------------------------------------------------------------
    const aF = Ff / m, aL = Fl / m;
    const accX = aF * fx + aL * lx, accZ = aF * fz + aL * lz;
    const gAvail = Math.max(0, G - Fv / m);
    let anchored = false;
    if (free) {
      ext.x += accX * dt; ext.z += accZ * dt;
    } else if (tilted) {                                             // lying on its side: body scrapes along
      coulomb2D(ext, accX, accZ, 0.55 * gAvail, 0.45 * gAvail, dt);
    } else if (c.locked || c.parked) {                               // brakes locked / deployed
      if (A.active) { coulomb2D(ext, accX, accZ, A.Rs / m, A.Rk / m, dt); anchored = true; }
      else coulomb2D(ext, accX, accZ, c.mu * gAvail, 0.9 * c.mu * gAvail, dt);
    } else {                                                         // rolling wheels
      vehicle.velocity += aF * dt;                                   // wind along the nose acts on the wheels
      const ef = ext.x * fx + ext.z * fz, el = ext.x * lx + ext.z * lz;
      const tr = landed ? 1 : 1 - Math.exp(-6 * dt);                 // bounce / landing speed -> into the wheels
      vehicle.velocity += ef * tr;
      const el2 = coulomb1D(el, aL, c.mu * gAvail, 0.85 * c.mu * gAvail, dt);   // tyres hold the sideways push
      const ef2 = ef * (1 - tr);
      ext.x = fx * ef2 + lx * el2; ext.z = fz * ef2 + lz * el2;
    }
    const sp3 = Math.hypot(ext.x, ext.y, ext.z);
    if (sp3 > 95) { const k = 95 / sp3; ext.x *= k; ext.y *= k; ext.z *= k; }

    // ---- stuck-in-the-core safety net (centrifuging of heavy debris) ----------------------
    if (dom.t && dom.rho < 0.9 && dom.vt > 5) S.coreDwell += dt; else S.coreDwell = Math.max(0, S.coreDwell - 2 * dt);
    if (S.coreDwell > 4 && !(anchored)) {
      const push = Math.min(16, (S.coreDwell - 4) * 1.5);
      ext.x += dom.rx * push * dt; ext.z += dom.rz * push * dt;
    }

    // ---- yaw: spin with the air while carried, driver control on the ground ---------------
    const inertiaK = clamp(Math.pow(3500 / P.Iy, 0.4), 0.3, 1.2);
    if (free) {
      const target = (dom.t ? dom.omega : 0) + S.gyaw * 0.6 * clamp(Vrel / 50, 0, 2);
      S.yawV += (target - S.yawV) * (1 - Math.exp(-clamp(0.25 + Vrel / 60, 0.25, 2) * inertiaK * dt));
    } else if (!anchored && Math.hypot(ext.x, ext.z) > 3 && Vrel > 15) {
      const target = (dom.t ? dom.omega * 0.5 : 0) + S.gyaw * 0.3 * clamp(Vrel / 50, 0, 1.5);
      S.yawV += (target - S.yawV) * (1 - Math.exp(-0.5 * inertiaK * dt));
    } else S.yawV *= Math.exp(-8 * dt);
    vehicle.heading += S.yawV * dt;

    // ---- roll / pitch ---------------------------------------------------------------------
    const lever = Math.max(0, P.cpH - P.cgH);
    const noseUp = (vf < 0 ? 1 : -1) * liftN * 0.12 * P.L;           // lift acts ahead of the CG in a headwind
    if (free) {
      const zeta = 0.7 + 0.012 * Vrel;
      const nA = 0.9 * Math.pow(Vrel / 60, 2) * Math.pow(3500 / P.Ir, 0.35);
      S.rollV = clamp(S.rollV + (Fl * lever / P.Ir + nA * S.gr - zeta * S.rollV) * dt, -9, 9);
      S.pitchV = clamp(S.pitchV + ((-Ff * lever + noseUp) / P.Ip + nA * 0.7 * S.gp - zeta * S.pitchV) * dt, -9, 9);
      S.roll = wrapPi(S.roll + S.rollV * dt);
      S.pitch = wrapPi(S.pitch + S.pitchV * dt);
    } else {
      const Weff = Math.max(0, m * G - Fv + A.pull);                 // anchors hold the windward side down
      const k = anchored ? (P.anchor.baseMul || 1) : 1;
      const bR = P.halfTrack * k, bP = P.halfBase * k;
      const gustTorque = m * G * P.cpH * 0.06 * clamp(S.windSpeed / 50, 0, 1.5);
      const rr = tipStep(S.roll, S.rollV, Fl, P.cpH, P.cgH, bR, Weff, P.Ir + m * (P.cgH * P.cgH + bR * bR), dt, gustTorque * S.gr);
      const pr = tipStep(S.pitch, S.pitchV, -Ff, P.cpH, P.cgH, bP, Weff, P.Ip + m * (P.cgH * P.cgH + bP * bP), dt, noseUp + gustTorque * S.gp);
      S.roll = rr.theta; S.rollV = rr.omega; S.pitch = pr.theta; S.pitchV = pr.omega;
      const hit = Math.max(rr.hit, pr.hit);
      if (hit > 1.0) {                                               // body slams into the ground
        const dmg = Math.min(c.maxHealth * 0.2, impactDamage(c.tier, hit * P.cpH, c.deployed));
        if (dmg > 0.05) applyDamage(dmg, { source: 'tumble' });
        shake(clamp(hit / 5, 0.1, 0.7));
      }
      // calm air: the vehicle is recovered upright after a couple of seconds (game convenience)
      // Grounded vehicles need a recovery path even while storm winds remain high.
      if (Math.abs(S.roll) > 0.5 || Math.abs(S.pitch) > 0.5) S.rightTimer += dt;
      else S.rightTimer = 0;
      if (S.rightTimer > 2.5) {
        const kk = 1 - Math.exp(-2.4 * dt);
        S.roll -= S.roll * kk; S.pitch -= S.pitch * kk; S.rollV = 0; S.pitchV = 0;
      }
    }

    // ---- random debris strikes (energy based) ---------------------------------------------
    if (S.windSpeed > 25 && c.maxHealth > 0) {
      const dens = clamp(1.15 - 0.35 * (dom.t ? dom.rho : 3), 0.25, 1.15);        // denser debris near the core
      const rate = 0.30 * Math.pow((S.windSpeed - 25) / 60, 1.6) * dens;           // strikes per second
      if (rnd() < 1 - Math.exp(-rate * dt)) {
        let mass = Math.exp(Math.log(0.3) + Math.pow(rnd(), 1.8) * Math.log(40 / 0.3));   // 0.3 - 40 kg, mostly small
        if (S.windSpeed > 60 && rnd() < 0.03) mass = 150 + rnd() * 450;                    // rare roof / car sized piece
        const v = Vrel * (0.6 + 0.4 * rnd()) + 0.15 * S.windSpeed;
        const E = 0.5 * mass * v * v;
        const thr = P.armor.thr * (c.deployed ? 1.8 : 1), per = P.armor.perHP * (c.deployed ? 1.6 : 1);
        const hp = Math.min(c.maxHealth * 0.3, Math.max(0, E - thr) / per);
        if (hp > 0.02) { applyDamage(hp, { source: 'debris' }); shake(clamp(E / 200000, 0.05, 0.8)); }
      }
    }

    // ---- outputs ----------------------------------------------------------------------------
    S.traction = free || tilted ? 0 : clamp(1 - Fv / (m * G), 0, 1);
    pivotOffset(P, S.roll, S.pitch, free, out.offset);
    const shk = out.shake;
    if (S.shakeK < 0.01) { shk.roll = shk.pitch = shk.x = shk.y = shk.z = 0; }
    else {
      const a = S.shakeK * clamp(Math.sqrt(3500 / m), 0.35, 1.2) * (c.deployed ? 0.6 : 1) * (free ? 0.25 : 1);
      S.shakePh += dt * (5 + S.shakeK * 24);
      const ph = S.shakePh;
      const n = (f, o) => (Math.sin(ph * f + o) + 0.6 * Math.sin(ph * f * 2.37 + o * 1.7) + 0.35 * Math.sin(ph * f * 4.11 + o * 2.9)) / 1.95;
      shk.roll = n(1.0, 0) * 0.03 * a;
      shk.pitch = n(1.3, 2) * 0.02 * a;
      shk.x = n(1.7, 4) * 0.04 * a;
      shk.z = n(1.9, 5) * 0.04 * a;
      shk.y = (0.5 + 0.5 * n(2.1, 1)) * 0.05 * a;   // only lifts, never sinks into the ground
    }
    out.roll = S.roll; out.pitch = S.pitch; out.windSpeed = S.windSpeed; out.free = free; out.anchored = anchored;
    return out;
  }

  return {
    step,
    reset() { S = fresh(); out.roll = out.pitch = 0; out.offset.x = out.offset.y = out.offset.z = 0; Object.assign(out.shake, { roll: 0, pitch: 0, x: 0, y: 0, z: 0 }); },
    canDrive: () => !(S.airTime > 0.12) && !S.tilted,
    getTraction: () => S.traction,
    isWindy: () => S.windSpeed > 8,
    isDisturbed: () => S.airTime > 0.05 || S.tilted || Math.hypot(ext.x, ext.z) > 1.5 || Math.abs(ext.y) > 1,
    impactDamage,
    onLanding() {
      S.rollV *= 0.3; S.pitchV *= 0.3;
      if (Math.abs(S.roll) > TIP_MAX) S.roll = Math.sign(S.roll) * TIP_MAX;
      if (Math.abs(S.pitch) > TIP_MAX) S.pitch = Math.sign(S.pitch) * TIP_MAX;
    },
    getDebug: () => ({
      free: S.airTime > 0.12, roll: S.roll, pitch: S.pitch, yawV: S.yawV, windSpeed: S.windSpeed,
      coreDwell: S.coreDwell, spikes: S.spikes ? S.spikes.map(s => ['free', 'SET', 'slip'][s.st]).join(' ') : '-'
    })
  };
}
