// Sea state for the Waves setting: how high the swell is, how rippled and how white the
// water, for each level, and how the sea follows the wind in Real. Pure: no DOM, no THREE, no sim.
// The values are those of sim.env.sea (swellScale, chop, whitecaps, windDirX, windDirZ).
import { CALM_BELOW_KT, LEVEL_EASY, LEVEL_OFF, LEVEL_REAL, SEA } from './config.js';
import { pickBand } from './conditions-model.js';

const DEG_PER_RAD = 180 / Math.PI;

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Value at x of a table of [x, value] points joined by straight lines; flat beyond its ends. */
export function interpolateTable(table, x) {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, value1] = table[i];
    if (x > x1) continue;
    const [x0, value0] = table[i - 1];
    return value0 + ((value1 - value0) * (x - x0)) / (x1 - x0);
  }
  return table[table.length - 1][1];
}

/**
 * The sea of the day for Waves: Real when there is no wind to raise it, given as the wind
 * speed in knots that would: from flat calm to a moderate swell. rand() in 0..1.
 */
export function rollSeaWindKt(rand) {
  const band = pickBand(SEA.rollBands, rand());
  return band.minKt + (band.maxKt - band.minKt) * rand();
}

function writeSea(values, out) {
  out.swellScale = values.swellScale;
  out.chop = values.chop;
  out.whitecaps = values.whitecaps;
  return out;
}

function writeSeaRaisedBy(windKt, out) {
  out.swellScale = interpolateTable(SEA.swellScaleByKt, windKt);
  out.chop = interpolateTable(SEA.chopByKt, windKt);
  out.whitecaps = smoothstep(SEA.whitecapsFromKt, SEA.whitecapsFullKt, windKt);
  return out;
}

/**
 * The sea a waves level asks for: writes swellScale, chop and whitecaps into out.
 *   'easy'  the original sea, whatever the wind
 *   'real'  the sea raised by a wind of windKt knots (the mean wind, or the rolled sea of the day)
 */
export function seaTarget(wavesLevel, windKt, out) {
  if (wavesLevel === LEVEL_REAL) return writeSeaRaisedBy(windKt, out);
  return writeSea(SEA.original, out);
}

/**
 * Moves the sea in `sea` toward `target` as if dt seconds had passed: a smooth approach that
 * takes about SEA.settleS, so the water never jumps under the floats.
 */
export function easeSea(sea, target, dt) {
  const share = 1 - Math.exp(-dt / SEA.settleS);
  sea.swellScale += (target.swellScale - sea.swellScale) * share;
  sea.chop += (target.chop - sea.chop) * share;
  sea.whitecaps += (target.whitecaps - sea.whitecaps) * share;
  return sea;
}

/**
 * The direction the surface shows: writes the unit vector the wind blows toward into
 * out.windDirX / windDirZ (world axes: +x east, -z north), or (0, 0) when it is calm and
 * there are no streaks to see. fromDeg is where the wind comes from.
 */
export function writeWindDirection(fromDeg, speedKt, out) {
  const blowing = speedKt >= CALM_BELOW_KT;
  const fromRad = fromDeg / DEG_PER_RAD;
  out.windDirX = blowing ? -Math.sin(fromRad) : 0;
  out.windDirZ = blowing ? Math.cos(fromRad) : 0;
  return out;
}

/** Does this combination of settings ask for anything but the original sea? (Then the feature drives sim.env.sea.) */
export function seaIsDriven(windLevel, wavesLevel) {
  return windLevel !== LEVEL_OFF || wavesLevel !== LEVEL_EASY;
}

/** 'smooth sea', 'light swell', 'rough sea' ...: a swell scale in words. */
export function seaName(swellScale) {
  for (const [below, name] of SEA.names) {
    if (swellScale < below) return name;
  }
  return SEA.names[SEA.names.length - 1][1];
}
