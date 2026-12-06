// The skiff the party is adrift in: an open boat with a pointed bow, lofted from a few stations (keel, chine and
// gunwale on each), painted white over a red bottom, with two thwarts and an outboard: one painted
// geometry (paint-view.js), one draw call; and a pair of oars that are shipped or rowed (a small mesh each). Its
// origin is on the waterline amidships, the bow toward +z.
// THREE only (global THREE).
import { block, createPaint, paintMesh, tube } from './paint-view.js';

export const SKIFF = Object.freeze({
  lengthM: 4.8,
  beamM: 1.7,
  /** the keel is this far under the water (m), and the floor boards this far above the keel: clear of the swell */
  draftM: 0.13,
  floorM: 0.3,
});

const STATIONS = 9;
const WALL_M = 0.06;
const COLORS = Object.freeze({ topside: 0xf2efe6, bottom: 0xa6392c, inside: 0xb8c4bf, wood: 0x8c5c36, motor: 0x23262b, cowl: 0xd9d6cc });

/** One station of the hull, `along` 0 (the transom) to 1 (the stem): half beam, keel and sheer heights (m). */
function station(along) {
  const fore = Math.max(0, (along - 0.42) / 0.58);
  const half = along < 0.42 ? 0.74 + 0.11 * (along / 0.42) : 0.85 * (1 - Math.pow(fore, 2.3)) + 0.03;
  return {
    z: (along - 0.5) * SKIFF.lengthM,
    half,
    keel: 0.16 * along * along * along,
    sheer: 0.62 + 0.24 * along * along,
  };
}

/** The outer and inner corners of one side of a station; side: +1 or -1. */
function ribs(s, side) {
  const floor = s.keel + SKIFF.floorM;
  return {
    keel: [0, s.keel, s.z],
    chine: [side * s.half * 0.74, s.keel + 0.15, s.z],
    rail: [side * s.half, s.sheer, s.z],
    railIn: [side * Math.max(0, s.half - WALL_M), s.sheer, s.z],
    floorEdge: [side * Math.max(0, s.half * 0.74 - WALL_M), floor, s.z],
    floorMid: [0, floor, s.z],
  };
}

/** A quad that faces outward on either side of the boat: the corner order is turned round to starboard. */
function skin(paint, side, a, b, c, d, hex) {
  if (side > 0) paint.quad(d, c, b, a, hex);
  else paint.quad(a, b, c, d, hex);
}

function plank(paint, aft, fore, side) {
  const a = ribs(aft, side);
  const f = ribs(fore, side);
  skin(paint, side, a.keel, f.keel, f.chine, a.chine, COLORS.bottom);
  skin(paint, side, a.chine, f.chine, f.rail, a.rail, COLORS.topside);
  skin(paint, side, a.rail, f.rail, f.railIn, a.railIn, COLORS.wood);
  skin(paint, side, a.railIn, f.railIn, f.floorEdge, a.floorEdge, COLORS.inside);
  skin(paint, side, a.floorEdge, f.floorEdge, f.floorMid, a.floorMid, COLORS.inside);
}

function transom(paint, side) {
  const r = ribs(station(0), side);
  skin(paint, side, r.keel, r.chine, r.rail, [0, r.rail[1], r.rail[2]], COLORS.topside);
  const inner = ribs(station(0.02), side);
  skin(paint, side, [0, inner.railIn[1], inner.railIn[2]], inner.railIn, inner.floorEdge, inner.floorMid, COLORS.inside);
}

function hull(paint) {
  for (const side of [1, -1]) {
    for (let i = 0; i < STATIONS - 1; i++) plank(paint, station(i / (STATIONS - 1)), station((i + 1) / (STATIONS - 1)), side);
    transom(paint, side);
  }
}

function thwart(paint, along) {
  const s = station(along);
  paint.add(block((s.half - WALL_M) * 2, 0.045, 0.3).translate(0, s.keel + 0.44, s.z), COLORS.wood);
}

function outboard(paint) {
  const z = -SKIFF.lengthM / 2;
  paint.add(block(0.26, 0.3, 0.34).translate(0, 0.86, z - 0.12), COLORS.motor);
  paint.add(block(0.22, 0.1, 0.3).translate(0, 1.05, z - 0.12), COLORS.cowl);
  paint.add(tube(0.045, 0.045, 0.9, 6).translate(0, 0.3, z - 0.14), COLORS.motor);
  paint.add(tube(0.02, 0.02, 0.55, 5).rotateX(Math.PI / 2 - 0.25).translate(0, 0.86, z + 0.3), COLORS.motor);
}

/* ---------- the oars ---------- */

/**
 * An oar: its origin at the oarlock, the blade toward +x. Rowed, it sweeps about the oarlock on the gunwale; shipped,
 * it lies on the thwarts along the boat. Places in the hull's own metres (the keel amidships is 0).
 */
const OAR = Object.freeze({
  inboardM: 0.72,
  outboardM: 1.3,
  bladeM: 0.5,
  lock: Object.freeze({ x: 0.8, y: 0.7, z: 0.1 }),
  stowed: Object.freeze({ x: 0.5, y: 0.5, z: -0.25 }),
  /** the sweep (radians; + is the blade toward the bow) at the catch and at the finish of the stroke */
  catchRad: 0.55,
  finishRad: -0.45,
  /** the blade in the water and carried clear of it (radians below the horizontal) */
  dipRad: 0.36,
  carryRad: 0.1,
  /** the blade goes in and comes out over this much of the stroke */
  turnShare: 0.07,
});

function oarGeometry() {
  const paint = createPaint();
  const length = OAR.inboardM + OAR.outboardM;
  paint.add(tube(0.022, 0.022, length, 6).rotateZ(Math.PI / 2).translate(length / 2 - OAR.inboardM, 0, 0), COLORS.wood);
  paint.add(block(OAR.bladeM, 0.15, 0.022).translate(OAR.outboardM + OAR.bladeM / 2, 0, 0), COLORS.topside);
  return paint.build();
}

function smooth(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** The sweep of the oars at `cycle` 0..1 of the stroke (in the water until `drive`), radians. */
function sweepAt(cycle, drive) {
  if (cycle < drive) return OAR.catchRad + (OAR.finishRad - OAR.catchRad) * smooth(cycle / drive);
  return OAR.finishRad + (OAR.catchRad - OAR.finishRad) * smooth((cycle - drive) / (1 - drive));
}

/** How far the blade is down at `cycle`, radians below the horizontal. */
function dipAt(cycle, drive) {
  const inWater = cycle < drive ? smooth(cycle / OAR.turnShare) : 1 - smooth((cycle - drive) / OAR.turnShare);
  return OAR.carryRad + (OAR.dipRad - OAR.carryRad) * inWater;
}

/** Puts one oar: `out` 0 (shipped) to 1 (in its oarlock), at `cycle` of the stroke. side: +1 or -1. */
function placeOar(oar, side, out, cycle, drive) {
  const sweep = Math.PI / 2 + (sweepAt(cycle, drive) - Math.PI / 2) * out;
  oar.position.set(
    side * (OAR.stowed.x + (OAR.lock.x - OAR.stowed.x) * out),
    OAR.stowed.y + (OAR.lock.y - OAR.stowed.y) * out,
    OAR.stowed.z + (OAR.lock.z - OAR.stowed.z) * out,
  );
  oar.rotation.y = side > 0 ? -sweep : Math.PI + sweep;
  oar.rotation.z = -dipAt(cycle, drive) * out;
}

/**
 * createSkiff(shadows) -> { object, setOars(out, cycle, drive), dispose() }. setOars: `out` 0 (shipped: lying on
 * the thwarts) to 1 (in the oarlocks), at `cycle` 0..1 of the stroke, the blades in the water until `drive`.
 */
export function createSkiff(shadows) {
  const paint = createPaint();
  hull(paint);
  thwart(paint, 0.3);
  thwart(paint, 0.62);
  outboard(paint);
  const geometry = paint.build();
  const oarShape = oarGeometry();
  const hullGroup = new THREE.Group();
  hullGroup.position.y = -SKIFF.draftM;
  hullGroup.add(paintMesh(geometry, shadows));
  const oars = [1, -1].map(side => {
    const oar = paintMesh(oarShape, shadows);
    hullGroup.add(oar);
    return { oar, side };
  });
  const object = new THREE.Group();
  object.add(hullGroup);

  function setOars(out, cycle, drive) {
    for (const { oar, side } of oars) placeOar(oar, side, out, cycle, drive);
  }

  function dispose() {
    geometry.dispose();
    oarShape.dispose();
  }

  setOars(0, 0, 0.5);
  return { object, setOars, dispose };
}
