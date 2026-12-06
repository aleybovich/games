// The skiff the party is adrift in: an open boat with a pointed bow, lofted from a few stations (keel, chine and
// gunwale on each), painted white over a red bottom, with two thwarts, an outboard and a pair of oars. One painted
// geometry (paint-view.js), one draw call. Its origin is on the waterline amidships, the bow toward +z.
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

function oars(paint) {
  for (const side of [-1, 1]) {
    paint.add(tube(0.022, 0.022, 2.4, 5).rotateX(Math.PI / 2).translate(side * 0.5, 0.47, 0.25), COLORS.wood);
    paint.add(block(0.14, 0.02, 0.5).translate(side * 0.5, 0.47, 1.55), COLORS.topside);
  }
}

/** createSkiff(shadows) -> { object, geometry } (dispose the geometry when done). */
export function createSkiff(shadows) {
  const paint = createPaint();
  hull(paint);
  thwart(paint, 0.3);
  thwart(paint, 0.62);
  outboard(paint);
  oars(paint);
  const geometry = paint.build();
  const mesh = paintMesh(geometry, shadows);
  mesh.position.y = -SKIFF.draftM;
  const object = new THREE.Group();
  object.add(mesh);
  return { object, geometry };
}
