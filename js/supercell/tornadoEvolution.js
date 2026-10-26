// tornadoEvolution.js - a tornado is born weak, grows to its PEAK class, holds, then shrinks.
//
// Same maths as tornado_state.py (keep the two in sync). The server runs it in multiplayer;
// main.js runs it for offline tornadoes.
//
//   level  : continuous EF level, 1.0 .. peakLevel   (EF1 = 1, EF5 = 5)
//   class  : round(level) with hysteresis -> drives every class-keyed table (damage, repel, shake, radar...)
//   size   : continuous, interpolated between the class sizes -> drives radii, scale, wind
//
// Mature phase timeline (f = stateTimer / matureDuration):
//   0 .. G          grow  : level 1 -> peak   (smoothstep)
//   G .. G+P        peak  : holds, with a gentle pulse
//   G+P .. 1        decay : level peak -> 1   (smoothstep)  -> then the existing weakening/lifting/dissipating phases

export const LEVEL_SIZE = [1.0, 1.5, 2.5, 4.0, 6.0];
export const LEVEL_WIND = [38, 54, 67, 83, 100];   // m/s, same as TORNADO_CLASSES windMS
// EF0–EF5 visual dimensions; ratios use a 1.5 m sedan height.
const DIMENSION_LEVELS = [0, 1, 2, 3, 4, 5];
const LEVEL_HEIGHT_M = [75, 150, 225, 300, 375, 450];
const LEVEL_WIDTH_M = [15, 30, 75, 150, 300, 500];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

function interp(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  for (let i = 0; i < xs.length - 1; i++) {
    if (x <= xs[i + 1]) return ys[i] + (ys[i + 1] - ys[i]) * ((x - xs[i]) / (xs[i + 1] - xs[i]));
  }
  return ys[ys.length - 1];
}

export const sizeAtLevel = (level) => interp([1, 2, 3, 4, 5], LEVEL_SIZE, level);
export const heightAtLevel = (level) => interp(DIMENSION_LEVELS, LEVEL_HEIGHT_M, level);
export const widthAtLevel = (level) => interp(DIMENSION_LEVELS, LEVEL_WIDTH_M, level);
// null above EF5 size (dev EF6) so the caller falls back to the class's own windMS
export const windAtSize = (size) => (size > LEVEL_SIZE[LEVEL_SIZE.length - 1] ? null : interp(LEVEL_SIZE, LEVEL_WIND, size));

export function rollEvolutionParams(peakLevel) {
  return {
    growthFrac: 0.25 + Math.random() * 0.10 + 0.03 * (peakLevel - 1),   // bigger storms take longer to organise
    plateauFrac: 0.15 + Math.random() * 0.10
  };
}

// t needs: evolve, peakLevel, state, stateTimer, matureDuration, growthFrac, plateauFrac, age
export function levelTarget(t) {
  if (!t.evolve || t.peakLevel <= 1) return t.peakLevel;
  if (t.state === 'forming' || t.state === 'touchdown') return 1;
  if (t.state === 'boundary_decay') {
    const progress = smooth(t.stateTimer / (t.boundaryDecayDuration || 36));
    return (t.boundaryDecayFrom || t.peakLevel) + (1 - (t.boundaryDecayFrom || t.peakLevel)) * progress;
  }
  if (t.state !== 'mature') return 1;           // weakening / lifting / dissipating
  const f = t.stateTimer / Math.max(t.matureDuration, 1);
  const g = t.growthFrac, p = t.plateauFrac;
  let k;
  if (f < g) k = smooth(f / g);
  else if (f < g + p) {
    const u = (f - g) / p;                      // 0..1 across the plateau; pulse fades to 0 at both ends
    k = 1 - 0.05 * Math.sin(Math.PI * u) * (0.5 + 0.5 * Math.sin(t.age * 0.35));
  } else k = 1 - smooth((f - g - p) / Math.max(1 - g - p, 1e-3));
  return 1 + (t.peakLevel - 1) * k;
}

export function trendOf(t) {
  if (!t.evolve || t.peakLevel <= 1) return 0;
  if (t.state === 'forming' || t.state === 'touchdown') return 1;
  if (t.state === 'boundary_decay') return -1;
  if (t.state !== 'mature') return -1;
  const f = t.stateTimer / Math.max(t.matureDuration, 1);
  return f < t.growthFrac ? 1 : f < t.growthFrac + t.plateauFrac ? 0 : -1;
}

// Offline stepping. Returns the new level / classNum (1..5) / size / trend; classNum has hysteresis.
export function stepEvolution(t) {
  const level = levelTarget(t);
  let n = t.classNum || 1;
  while (n < 5 && level >= n + 0.5) n++;
  while (n > 1 && level < n - 0.6) n--;
  return { level, classNum: n, size: sizeAtLevel(level), trend: trendOf(t) };
}

