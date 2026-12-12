// The hull of the mechanic's motor launch: an open aluminium workboat with a raised bow and a foredeck, a V
// bottom, a steering console with a windscreen amidships, a helm seat behind it and a big outboard on the transom.
// One painted geometry (paint-view.js) and a pane of glass. Its origin is on the waterline amidships, the bow
// toward +z; its floor is where the rescue's skiff has it, so the man aboard stands and sits at the same heights.
// THREE only (global THREE).
import { block, createPaint, paintMesh, tube } from '../rescue/paint-view.js';

export const LAUNCH_HULL = Object.freeze({
  /** the transom and the stem, m from amidships; the greatest half beam */
  sternZ: -2.5,
  stemZ: 2.95,
  halfBeamM: 0.92,
  /** the keel is this far under the water aft (m); the floor this far above the water */
  draftM: 0.22,
  floorM: 0.17,
  /** the foredeck covers the bow ahead of this (m from amidships) */
  deckFromZ: 1.35,
  /** the console and the helm seat (m from amidships): he sits at the seat (mechanic-model.js SEAT_M) */
  consoleZ: -0.22,
  seatZ: -0.96,
});

const STATIONS = 10;
const WALL_M = 0.05;
const COLORS = Object.freeze({
  topside: 0xb7c0c6, bottom: 0x25323c, band: 0xe8702a, inside: 0x8f9aa0, deck: 0xa4aeb4, console: 0xe9ebe8, dark: 0x1b1e22, seat: 0x2a4a63,
  motor: 0x17191c, motorBand: 0xd8dadb, rail: 0xcfd5d8,
});
const GLASS = Object.freeze({ color: 0xa8d4e6, opacity: 0.38 });

/** One station of the hull, `along` 0 (the transom) to 1 (the stem): where it is, its half beam, keel, chine and sheer (m). */
function station(along) {
  const fore = Math.max(0, (along - 0.45) / 0.55);
  const half = LAUNCH_HULL.halfBeamM * (along < 0.45 ? 0.9 + 0.1 * (along / 0.45) : 1 - Math.pow(fore, 2.4)) + 0.02;
  const rise = Math.pow(fore, 2.2);
  return {
    z: LAUNCH_HULL.sternZ + (LAUNCH_HULL.stemZ - LAUNCH_HULL.sternZ) * along,
    half,
    keel: -LAUNCH_HULL.draftM + 0.5 * rise,
    chine: -0.02 + 0.42 * rise,
    sheer: 0.52 + 0.42 * along * along,
  };
}

function ribs(s, side) {
  const floor = Math.max(LAUNCH_HULL.floorM, s.chine + 0.08);
  return {
    keel: [0, s.keel, s.z],
    chine: [side * s.half * 0.82, s.chine, s.z],
    band: [side * s.half * 0.985, s.sheer - 0.13, s.z],
    rail: [side * s.half, s.sheer, s.z],
    railIn: [side * Math.max(0, s.half - WALL_M), s.sheer, s.z],
    floorEdge: [side * Math.max(0, s.half * 0.82 - WALL_M), floor, s.z],
    floorMid: [0, floor, s.z],
    deckMid: [0, s.sheer + 0.03, s.z],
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
  skin(paint, side, a.chine, f.chine, f.band, a.band, COLORS.topside);
  skin(paint, side, a.band, f.band, f.rail, a.rail, COLORS.band);
  if (aft.z >= LAUNCH_HULL.deckFromZ) {
    skin(paint, side, a.rail, f.rail, f.deckMid, a.deckMid, COLORS.deck);
    return;
  }
  skin(paint, side, a.rail, f.rail, f.railIn, a.railIn, COLORS.rail);
  skin(paint, side, a.railIn, f.railIn, f.floorEdge, a.floorEdge, COLORS.inside);
  skin(paint, side, a.floorEdge, f.floorEdge, f.floorMid, a.floorMid, COLORS.inside);
}

function transom(paint, side) {
  const r = ribs(station(0), side);
  skin(paint, side, r.keel, r.chine, r.rail, [0, r.rail[1], r.rail[2]], COLORS.topside);
  const inner = ribs(station(0.015), side);
  skin(paint, side, [0, inner.railIn[1], inner.railIn[2]], inner.railIn, inner.floorEdge, inner.floorMid, COLORS.inside);
}

/** The bulkhead under the after edge of the foredeck, seen from the cockpit. */
function bulkhead(paint, side) {
  const along = (LAUNCH_HULL.deckFromZ - LAUNCH_HULL.sternZ) / (LAUNCH_HULL.stemZ - LAUNCH_HULL.sternZ);
  const r = ribs(station(Math.ceil(along * (STATIONS - 1)) / (STATIONS - 1)), side);
  skin(paint, side, r.floorMid, r.floorEdge, r.rail, r.deckMid, COLORS.deck);
}

function hull(paint) {
  for (const side of [1, -1]) {
    for (let i = 0; i < STATIONS - 1; i++) plank(paint, station(i / (STATIONS - 1)), station((i + 1) / (STATIONS - 1)), side);
    transom(paint, side);
    bulkhead(paint, side);
  }
}

/** The steering console (its wheel on the after face, a dark dash, the frame of the windscreen) and the helm seat. */
function helm(paint) {
  const floor = LAUNCH_HULL.floorM;
  const z = LAUNCH_HULL.consoleZ;
  paint.add(block(0.62, 0.82, 0.4).translate(0, floor + 0.41, z), COLORS.console);
  paint.add(block(0.56, 0.05, 0.34).translate(0, floor + 0.845, z), COLORS.dark);
  paint.add(tube(0.17, 0.17, 0.03, 10).rotateX(Math.PI / 2 - 0.35).translate(0, floor + 0.74, z - 0.27), COLORS.dark);
  paint.add(tube(0.02, 0.02, 0.12, 5).rotateX(Math.PI / 2 - 0.35).translate(0, floor + 0.73, z - 0.22), COLORS.dark);
  for (const side of [1, -1]) paint.add(tube(0.015, 0.015, 0.4, 5).rotateX(-0.3).translate(side * 0.3, floor + 1.05, z + 0.1), COLORS.rail);
  paint.add(tube(0.015, 0.015, 0.6, 5).rotateZ(Math.PI / 2).translate(0, floor + 1.24, z + 0.04), COLORS.rail);
  paint.add(block(0.5, 0.3, 0.4).translate(0, floor + 0.15, LAUNCH_HULL.seatZ), COLORS.console);
  paint.add(block(0.52, 0.06, 0.42).translate(0, floor + 0.3, LAUNCH_HULL.seatZ), COLORS.seat);
}

/** The outboard on the transom: the powerhead under its cowl, the leg down into the water, the bracket. */
function outboard(paint) {
  const z = LAUNCH_HULL.sternZ;
  paint.add(block(0.3, 0.36, 0.46).translate(0, 0.84, z - 0.2), COLORS.motor);
  paint.add(block(0.305, 0.05, 0.465).translate(0, 0.78, z - 0.2), COLORS.motorBand);
  paint.add(block(0.24, 0.08, 0.38).translate(0, 1.05, z - 0.2), COLORS.motor);
  paint.add(block(0.1, 0.86, 0.17).translate(0, 0.24, z - 0.22), COLORS.motor);
  paint.add(block(0.3, 0.03, 0.4).translate(0, -0.06, z - 0.3), COLORS.motor);
  paint.add(block(0.24, 0.3, 0.12).translate(0, 0.52, z - 0.04), COLORS.dark);
}

/** A low rail round the foredeck and a cleat on it. */
function foredeck(paint) {
  const from = station(0.82);
  for (const side of [1, -1]) {
    paint.add(tube(0.014, 0.014, 0.2, 5).translate(side * (from.half - 0.08), from.sheer + 0.12, from.z), COLORS.rail);
    paint.add(tube(0.014, 0.014, 1.05, 5).rotateX(Math.PI / 2).rotateY(-side * 0.42).translate(side * (from.half - 0.3), from.sheer + 0.24, from.z + 0.5), COLORS.rail);
  }
  paint.add(block(0.06, 0.05, 0.2).translate(0, station(0.9).sheer + 0.06, station(0.9).z), COLORS.dark);
}

function windscreen() {
  const floor = LAUNCH_HULL.floorM;
  const z = LAUNCH_HULL.consoleZ;
  const geometry = new THREE.BufferGeometry();
  const low = [floor + 0.87, z + 0.16];
  const high = [floor + 1.24, z + 0.04];
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.3, low[0], low[1], 0.3, low[0], low[1], 0.3, high[0], high[1],
    -0.3, low[0], low[1], 0.3, high[0], high[1], -0.3, high[0], high[1],
  ], 3));
  const material = new THREE.MeshBasicMaterial({ color: GLASS.color, transparent: true, opacity: GLASS.opacity, side: THREE.DoubleSide, depthWrite: false });
  return { mesh: new THREE.Mesh(geometry, material), dispose: () => { geometry.dispose(); material.dispose(); } };
}

/** createLaunchHull(shadows) -> { object, dispose() } */
export function createLaunchHull(shadows) {
  const paint = createPaint();
  hull(paint);
  helm(paint);
  outboard(paint);
  foredeck(paint);
  const geometry = paint.build();
  const glass = windscreen();
  const object = new THREE.Group();
  object.add(paintMesh(geometry, shadows), glass.mesh);

  function dispose() {
    geometry.dispose();
    glass.dispose();
  }

  return { object, dispose };
}
