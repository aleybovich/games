// The track of a ferry flown whole (leg-flight-model.js; docs/ARCHITECTURE.md 4.26, *Whole flights*): where the
// aircraft is at a time of the flight, and the flight of an aircraft put into the world there (the plan from that
// moment on, for the traffic's live pilot). Pure.
import { TRACK_CODE, TRACK_STRIDE, LEG_FLIGHT } from './leg-flight-config.js';

const N = TRACK_STRIDE;

/** The last point of the track at or before tS: its offset in the flat array. */
function pointBefore(track, tS) {
  let lo = 0;
  let hi = track.length / N - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (track[mid * N] <= tS) lo = mid;
    else hi = mid - 1;
  }
  return lo * N;
}

function turnTo(fromDeg, toDeg, share) {
  const turn = ((toDeg - fromDeg + 540) % 360) - 180;
  return (fromDeg + turn * share + 360) % 360;
}

/**
 * Where the flight is tS seconds after it began at the mooring: { tS, x, z, y (the body's, m), headingDeg, speedMs
 * (over the ground), climbMs, code (TRACK_CODE: what the pilot does), index (the route or taxi point flown to) },
 * between two points of the track by a straight line; before the first point it lies there, after the last it lies
 * moored. Written to `out` when given. null for no track.
 */
export function trackAt(track, tS, out) {
  if (!track || track.length < N) return null;
  const o = out || {};
  const a = pointBefore(track, tS);
  const b = Math.min(a + N, track.length - N);
  const spanS = track[b] - track[a];
  const share = spanS > 0 ? Math.max(0, Math.min(1, (tS - track[a]) / spanS)) : 0;
  o.tS = tS;
  o.x = track[a + 1] + (track[b + 1] - track[a + 1]) * share;
  o.z = track[a + 2] + (track[b + 2] - track[a + 2]) * share;
  o.y = track[a + 3] + (track[b + 3] - track[a + 3]) * share;
  o.headingDeg = turnTo(track[a + 4], track[b + 4], share);
  o.speedMs = spanS > 0 ? Math.hypot(track[b + 1] - track[a + 1], track[b + 2] - track[a + 2]) / spanS : 0;
  o.climbMs = spanS > 0 ? (track[b + 3] - track[a + 3]) / spanS : 0;
  o.code = track[a + 5];
  o.index = track[a + 6];
  return o;
}

/** How long the track is (s): the time of its last point. */
export function trackEndS(track) {
  return track && track.length >= N ? track[track.length - N] : 0;
}

/** The track's points as [{ x, z }], for a map. */
export function trackPath(track) {
  const path = [];
  for (let i = 0; track && i < track.length; i += N) path.push({ x: track[i + 1], z: track[i + 2] });
  return path;
}

function waterPlace(at) {
  return { x: at.x, y: 0, z: at.z, headingDeg: at.headingDeg, speedMs: 0, onWater: true };
}

function airPlace(at, cfg) {
  return { x: at.x, y: at.y, z: at.z, headingDeg: at.headingDeg, speedMs: Math.max(at.speedMs, cfg.SPEEDS.PLACE_INBOUND_MS), onWater: false };
}

/**
 * The flight of an aircraft put into the world where the whole flight is at `at` (trackAt): the plan from that moment
 * on, or null where an aircraft cannot be put (in the take-off run, low in the first climb, low on the final, in the
 * flare and the landing run: a body is put at rest on the water or level in the air). plan: the whole ferry the
 * flight flew (from the mooring); cfg: the traffic's config.js; heightM(at): the height over the water. The pilot
 * begins where the flight's pilot was (plan-model.js createPilot: `begin`, `beginWp`, `beginTaxi`):
 * - moored before the engine starts: moored, the wait already `at.tS` gone by;
 * - taxiing out or lining up: on the water there, taxiing to the same point;
 * - climbing or in the cruise: in the air there, to the same route point;
 * - on the final: the arrival, in the air there;
 * - taxiing in, or moored at the end: the arrival, on the water there.
 */
export function flightFrom(plan, at, cfg, leg = LEG_FLIGHT) {
  const C = TRACK_CODE;
  const heightM = at.y - cfg.UNITS.FLOAT_DEPTH_M;
  switch (at.code) {
    case C.MOORED:
      return Object.assign({}, plan, { waitS: -at.tS });
    case C.TAXI_OUT:
      return Object.assign({}, plan, { place: waterPlace(at), waitS: 0, begin: 'taxi', beginTaxi: at.index });
    case C.LINEUP:
      return Object.assign({}, plan, { place: waterPlace(at), waitS: 0, begin: 'lineup' });
    case C.CLIMB:
    case C.CRUISE:
      if (at.code === C.CLIMB && heightM < leg.PLACE_CLIMB_MIN_M) return null;
      return Object.assign({}, plan, {
        place: airPlace(at, cfg), waitS: 0, begin: at.code === C.CLIMB ? 'climb' : 'cruise', beginWp: at.index,
      });
    case C.FINAL:
      if (heightM < leg.PLACE_FINAL_MIN_M) return null;
      return Object.assign({}, plan.arrival, { place: airPlace(at, cfg) });
    case C.TAXI_IN:
      return Object.assign({}, plan.arrival, { place: waterPlace(at), begin: 'taxi', beginTaxi: at.index });
    case C.ARRIVED:
      return Object.assign({}, plan.arrival, { place: waterPlace(at), begin: 'moored' });
    default:
      return null;
  }
}
