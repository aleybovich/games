// The aircraft as the points that can touch a boat, a ferry or a whale, for the airframe the player flies.
// Pure. The standard airframe (the Beaver) keeps its own hand-placed list, config AIRCRAFT, to the bit; any other
// type's points are worked out from its airframe record (sim.aircraft.shape(), js/api/airframes.js): along both
// floats, the fuselage probes, the hard points (propellers, nose, tail, fin), the strike points (the tailplane's
// tips) and the wing every stepM out to its tips. Model points are moved into the body axes the collision test
// uses (from sim.plane.pos) by the airframe's modelOrigin.
import { AIRCRAFT } from './config.js';

/** The airframe config AIRCRAFT describes. */
export const STANDARD_AIRFRAME = 'beaver';
/** Points along a float no further apart than this (m). */
export const FLOAT_PROBE_STEP_M = 2.6;
/** A point this close to one already in the set adds nothing (m): the same point named twice (a fin top, a hub). */
const SAME_POINT_M = 0.1;

const made = new Map();

/** The height of a float's middle (between deck and keel) at z, from its stations [z, half width, deck, keel]. */
export function floatMiddleY(floatShape, z) {
  let k = 0;
  while (k < floatShape.length - 2 && floatShape[k + 1][0] < z) k++;
  const a = floatShape[k];
  const b = floatShape[k + 1];
  const f = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0])));
  return (a[2] + (b[2] - a[2]) * f + a[3] + (b[3] - a[3]) * f) / 2;
}

/** Model points [x, y, z] along both floats, from bow tip to stern tip. */
function floatPoints(shape) {
  const bowZ = shape.floatTipPts[0][1];
  const sternZ = shape.floatTipPts[1][1];
  const count = Math.ceil((sternZ - bowZ) / FLOAT_PROBE_STEP_M) + 1;
  const out = [];
  for (let i = 0; i < count; i++) {
    const z = bowZ + ((sternZ - bowZ) * i) / (count - 1);
    const y = floatMiddleY(shape.floatShape, z);
    out.push([-shape.floatTrackM, y, z], [shape.floatTrackM, y, z]);
  }
  return out;
}

/** Model points along the wing's chord line (its root height and dihedral as drawn), then the tips. */
function wingPoints(shape) {
  const w = shape.wing;
  const dihedral = Math.tan(w.dihedralDeg * (Math.PI / 180));
  const out = [];
  for (let x = w.fromX; x <= w.toX; x += w.stepM) out.push([x, w.rootY + Math.abs(x) * dihedral, w.midChordZ]);
  for (const p of shape.hardPts) if (p[3] === 'wingtip') out.push([p[0], p[1], p[2]]);
  return out;
}

/** Every model point of the airframe that can strike something: floats, fuselage, hard points, strike points, wing. */
function modelPoints(shape) {
  const out = floatPoints(shape);
  for (const p of shape.bodyProbes) out.push([p[0], p[1], p[2]]);
  for (const p of shape.hardPts) if (p[3] !== 'wingtip') out.push([p[0], p[1], p[2]]);
  for (const p of shape.strikePts) out.push([p[0], p[1], p[2]]);
  return out.concat(wingPoints(shape));
}

function isNear(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < SAME_POINT_M;
}

/** The points in body axes, each once. */
function bodyPoints(shape) {
  const origin = shape.modelOrigin;
  const out = [];
  for (const p of modelPoints(shape)) {
    const point = [p[0] + origin[0], p[1] + origin[1], p[2] + origin[2]];
    if (!out.some(q => isNear(q, point))) out.push(point);
  }
  return out;
}

/** A probe set like config AIRCRAFT for an airframe record: { id, floatDepthM, probeRadiusM, reachM, halfSpanM, probes }. */
export function probeSetFrom(shape) {
  const probes = bodyPoints(shape);
  let reach = 0;
  let halfSpan = 0;
  for (const p of probes) {
    reach = Math.max(reach, Math.hypot(p[0], p[2]));
    halfSpan = Math.max(halfSpan, Math.abs(p[0]));
  }
  return Object.freeze({
    id: shape.id,
    // every type's floats have their keel at the same height (js/api/airframes.js)
    floatDepthM: AIRCRAFT.floatDepthM,
    probeRadiusM: AIRCRAFT.probeRadiusM,
    reachM: reach + AIRCRAFT.probeRadiusM,
    halfSpanM: halfSpan,
    probes: Object.freeze(probes.map(p => Object.freeze(p))),
  });
}

/**
 * The probe set of the airframe flown. shape: sim.aircraft.shape() ({ id, floatTrackM, ... }), or nothing (a core
 * without airframes, a test's stand-in): the standard one. The same object every time for the same airframe; for the
 * standard airframe it is config AIRCRAFT itself.
 */
export function probeSetFor(shape) {
  if (!shape || !shape.id || shape.id === STANDARD_AIRFRAME || !shape.modelOrigin) return AIRCRAFT;
  if (!made.has(shape.id)) made.set(shape.id, probeSetFrom(shape));
  return made.get(shape.id);
}
