// The circuit (traffic pattern) around a touchdown point: its legs, the frame they are measured in,
// the track to fly to join a leg, and the height to be at anywhere on the way down. Pure: no DOM, no BABYLON.
//
// World axes: +x east, -z north; headings in degrees clockwise from north (docs/ARCHITECTURE.md 3).
// The circuit frame: `along` the landing direction from the touchdown point (negative before it), `cross`
// toward the circuit side (the downwind leg is at cross = WIDTH_M). A left-hand circuit turns left all the way.

const D2R = Math.PI / 180;

/** The five legs, in the order they are flown, each a line in the circuit frame: origin and direction. */
const LEG_SHAPES = Object.freeze({
  upwind: { along: 0, cross: 0, dirAlong: 1, dirCross: 0 },
  crosswind: { along: 'upwind', cross: 0, dirAlong: 0, dirCross: 1 },
  downwind: { along: 'upwind', cross: 'width', dirAlong: -1, dirCross: 0 },
  base: { along: '-final', cross: 'width', dirAlong: 0, dirCross: -1 },
  final: { along: '-final', cross: 0, dirAlong: 1, dirCross: 0 },
});

export const LEG_IDS = Object.freeze(Object.keys(LEG_SHAPES));

/** Bearing (degrees, 0..360) of a direction (dx, dz) in world axes. */
export function bearingDeg(dx, dz) {
  return (Math.atan2(dx, -dz) / D2R + 360) % 360;
}

/** Signed difference a - b of two bearings, in -180..180 (positive: a is to the right of b). */
export function angleDiffDeg(a, b) {
  return ((a - b + 540) % 360) - 180;
}

function frameValue(spec, circuit) {
  if (spec === 'upwind') return circuit.upwindM;
  if (spec === 'width') return circuit.widthM;
  if (spec === '-final') return -circuit.finalM;
  return spec;
}

function buildLeg(id, circuit) {
  const shape = LEG_SHAPES[id];
  const origin = toWorld(circuit, frameValue(shape.along, circuit), frameValue(shape.cross, circuit), {});
  const dx = shape.dirAlong * circuit.dirX + shape.dirCross * circuit.sideX;
  const dz = shape.dirAlong * circuit.dirZ + shape.dirCross * circuit.sideZ;
  return { id, ox: origin.x, oz: origin.z, dx, dz, bearingDeg: bearingDeg(dx, dz) };
}

/**
 * The circuit around a touchdown point { x, z }, landing on `headingDeg`, the downwind leg on `side`
 * ('left' or 'right' of the landing direction). `shape` holds HEIGHT_M, WIDTH_M, FINAL_M, UPWIND_M,
 * TAKEOFF_BACK_M and GLIDE_DEG (config.js CIRCUIT).
 */
export function createCircuit({ x, z, headingDeg, side = 'left' }, shape) {
  const h = headingDeg * D2R;
  const sign = side === 'right' ? 1 : -1;
  const glideTan = Math.tan(shape.GLIDE_DEG * D2R);
  const circuit = {
    tdX: x,
    tdZ: z,
    headingDeg: ((headingDeg % 360) + 360) % 360,
    side: side === 'right' ? 'right' : 'left',
    dirX: Math.sin(h),
    dirZ: -Math.cos(h),
    sideX: sign * Math.cos(h),
    sideZ: sign * Math.sin(h),
    heightM: shape.HEIGHT_M,
    widthM: shape.WIDTH_M,
    finalM: shape.FINAL_M,
    upwindM: shape.UPWIND_M,
    takeoffBackM: shape.TAKEOFF_BACK_M,
    glideTan,
    // the descent from abeam to the final turn, as a gradient over the ground
    descentTan: (shape.HEIGHT_M - shape.FINAL_M * glideTan) / (shape.WIDTH_M + shape.FINAL_M),
    legs: null,
  };
  circuit.legs = {};
  for (const id of LEG_IDS) circuit.legs[id] = buildLeg(id, circuit);
  return circuit;
}

/** World position -> circuit frame: out.along, out.cross (m). */
export function toLocal(circuit, x, z, out) {
  const rx = x - circuit.tdX;
  const rz = z - circuit.tdZ;
  out.along = rx * circuit.dirX + rz * circuit.dirZ;
  out.cross = rx * circuit.sideX + rz * circuit.sideZ;
  return out;
}

/** Circuit frame -> world position: out.x, out.z. */
export function toWorld(circuit, along, cross, out) {
  out.x = circuit.tdX + along * circuit.dirX + cross * circuit.sideX;
  out.z = circuit.tdZ + along * circuit.dirZ + cross * circuit.sideZ;
  return out;
}

/** Where the take-off run starts: on the landing lane, TAKEOFF_BACK_M before the touchdown point. */
export function takeoffStart(circuit, out = {}) {
  return toWorld(circuit, -circuit.takeoffBackM, 0, out);
}

/** The corners of the circuit in flying order (world x, z): take-off start, the four turns, the touchdown point. */
export function circuitCorners(circuit) {
  const f = circuit.finalM;
  const w = circuit.widthM;
  const u = circuit.upwindM;
  return [[-circuit.takeoffBackM, 0], [u, 0], [u, w], [-f, w], [-f, 0], [0, 0]]
    .map(([along, cross]) => toWorld(circuit, along, cross, {}));
}

/** Signed distance (m) of (x, z) from a leg's line: positive when right of it, seen along the leg. */
export function offLineM(leg, x, z) {
  return -(x - leg.ox) * leg.dz + (z - leg.oz) * leg.dx;
}

/** The ground track to fly (degrees) to join a leg's line and follow it: the leg's bearing, turned toward the
 *  line by gainDegPerM per metre off it, at most maxDeg. */
export function joinTrackDeg(leg, x, z, gainDegPerM, maxDeg) {
  const off = offLineM(leg, x, z);
  const turn = Math.max(-maxDeg, Math.min(maxDeg, off * gainDegPerM));
  return (leg.bearingDeg - turn + 360) % 360;
}

/**
 * How far is left to fly (m) to the touchdown point from (along, cross) on a leg of the way down: the rest of
 * the leg plus the legs after it. The corner a turn cuts counts on both legs, so the distance runs on smoothly
 * when a turn starts early.
 */
export function remainingM(circuit, legId, along, cross) {
  const f = circuit.finalM;
  const w = circuit.widthM;
  if (legId === 'downwind') return f + w + Math.max(0, along + f);
  if (legId === 'base') return f + Math.max(0, Math.min(w, cross)) + Math.max(0, along + f);
  if (legId === 'final') return Math.max(0, -along) + Math.max(0, Math.min(w, cross));
  return Infinity;
}

/**
 * The height to be at (m above the water) on a leg at (along, cross): circuit height until abeam the
 * touchdown point, then an even descent to the final turn and the glide path down final.
 */
export function pathHeightM(circuit, legId, along, cross) {
  const remaining = remainingM(circuit, legId, along, cross);
  if (remaining <= circuit.finalM) return remaining * circuit.glideTan;
  return Math.min(circuit.heightM, circuit.finalM * circuit.glideTan + (remaining - circuit.finalM) * circuit.descentTan);
}

/** Radius of a turn (m) at groundSpeedMs with bankDeg of bank: how early a 90° turn onto the next leg starts. */
export function turnRadiusM(groundSpeedMs, bankDeg, gravity = 9.81) {
  return (groundSpeedMs * groundSpeedMs) / (gravity * Math.tan(bankDeg * D2R));
}

/** A bearing rounded for saying out loud: to 10°, written 3 digits ("090°"). */
export function spokenHeading(deg) {
  const rounded = ((Math.round(deg / 10) * 10) % 360 + 360) % 360;
  return String(rounded === 0 ? 360 : rounded).padStart(3, '0') + '°';
}
