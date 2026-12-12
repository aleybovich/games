// The outboard motor on the transom of the mechanic's launch, as painted shapes (paint-view.js): the clamp bracket,
// the powerhead under its cowl (a pan, a pale band, a top that tapers), the narrower leg down into the water, the
// anti-cavitation plate over the propeller, the gearcase with its skeg, and a three-bladed propeller. About 400
// triangles in the hull's one geometry. THREE only (global THREE).
import { block, tube } from '../rescue/paint-view.js';

const COLORS = Object.freeze({ cowl: 0x1c1f23, pan: 0x34393f, band: 0xd8dadb, leg: 0x24282d, bracket: 0x15171a, propeller: 0x9aa0a5 });
const SIDES = 8;
/** The leg's middle line is this far behind the transom (m); the cowl's this far. */
const LEG_AFT_M = 0.2;
const COWL_AFT_M = 0.25;
/** The anti-cavitation plate lies level with the keel aft (m under the waterline); the propeller shaft under it. */
const PLATE_Y = -0.2;
const SHAFT_Y = -0.35;
const BLADES = 3;

/** The powerhead: rings from the pan up (m over the waterline; half width, half length, how far the ring leans forward). */
const COWL_RINGS = Object.freeze([
  [0.6, 0.095, 0.15, 0, 'pan'], [0.66, 0.15, 0.25, 0, 'pan'], [0.7, 0.158, 0.268, 0, 'pan'],
  [0.7, 0.158, 0.268, 0, 'band'], [0.74, 0.158, 0.268, 0, 'band'],
  [0.74, 0.158, 0.268, 0, 'cowl'], [0.94, 0.15, 0.255, 0.01, 'cowl'], [1.03, 0.125, 0.205, 0.035, 'cowl'], [1.075, 0.07, 0.115, 0.06, 'cowl'],
]);
/** The leg: thin at the plate, thicker where it meets the pan. */
const LEG_RINGS = Object.freeze([[PLATE_Y, 0.032, 0.085], [0.2, 0.04, 0.095], [0.5, 0.05, 0.105], [0.61, 0.075, 0.13]]);

function powerhead(paint, z) {
  paint.loft(COWL_RINGS.map(([y, rx, rz, lean, part]) => ({ y, rx, rz, z: z - COWL_AFT_M + lean, hex: COLORS[part] })), SIDES);
  paint.loft(LEG_RINGS.map(([y, rx, rz]) => ({ y, rx, rz, z: z - LEG_AFT_M, hex: COLORS.leg })), SIDES);
}

/** The clamp bracket on the transom and the swivel the leg turns in. */
function bracket(paint, z) {
  paint.add(block(0.24, 0.3, 0.09).translate(0, 0.42, z - 0.045), COLORS.bracket);
  paint.add(block(0.24, 0.05, 0.17).translate(0, 0.56, z - 0.005), COLORS.bracket);
  paint.add(tube(0.035, 0.035, 0.34, 6).translate(0, 0.4, z - 0.11), COLORS.bracket);
}

/** Under the water: the plate, the strut, the gearcase with its pointed nose, and the skeg. */
function lowerUnit(paint, z) {
  const at = z - LEG_AFT_M - 0.03;
  paint.add(block(0.2, 0.014, 0.36).translate(0, PLATE_Y, at - 0.07), COLORS.leg);
  paint.add(block(0.03, SHAFT_Y - PLATE_Y, 0.15).translate(0, (PLATE_Y + SHAFT_Y) / 2, at + 0.01), COLORS.leg);
  paint.add(tube(0.05, 0.05, 0.2, SIDES).rotateX(Math.PI / 2).translate(0, SHAFT_Y, at), COLORS.leg);
  paint.add(tube(0.012, 0.05, 0.12, SIDES).rotateX(Math.PI / 2).translate(0, SHAFT_Y, at + 0.16), COLORS.leg);
  paint.add(tube(0.095, 0.03, 0.13, 4).rotateY(Math.PI / 4).scale(0.13, 1, 1).translate(0, SHAFT_Y - 0.1, at - 0.01), COLORS.leg);
}

/** The propeller behind the gearcase: a hub and three twisted blades. */
function propeller(paint, z) {
  const at = z - LEG_AFT_M - 0.175;
  paint.add(tube(0.036, 0.02, 0.09, 6).rotateX(Math.PI / 2).translate(0, SHAFT_Y, at), COLORS.propeller);
  for (let blade = 0; blade < BLADES; blade++) {
    paint.add(
      block(0.07, 0.11, 0.008).translate(0, 0.08, 0).rotateY(0.6).rotateZ((blade / BLADES) * Math.PI * 2).translate(0, SHAFT_Y, at),
      COLORS.propeller,
    );
  }
}

/** Adds the outboard to `paint`, hung on a transom at `transomZ` (m; the boat's bow is toward +z, the waterline y = 0). */
export function addOutboard(paint, transomZ) {
  bracket(paint, transomZ);
  powerhead(paint, transomZ);
  lowerUnit(paint, transomZ);
  propeller(paint, transomZ);
}
