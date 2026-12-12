// What the mechanic brings and what he opens: his fuel can, his spanner, and the cowling panel on the side of the
// aircraft's nose that he swings up to get at the engine (drawn only while it is open: shut, the aircraft's own
// cowling is all there is to see). THREE only (global THREE).
import { block, createPaint, paintMesh, tube } from '../rescue/paint-view.js';

const CAN_COLORS = Object.freeze({ body: 0xc8362a, cap: 0x1d1f22, band: 0xe8c12a });
const TOOL_COLOR = 0xb9bec4;

/** A 20-litre jerrycan, its origin at the handle on top. */
export function createCan(shadows) {
  const paint = createPaint();
  paint.add(block(0.17, 0.4, 0.3).translate(0, -0.26, 0), CAN_COLORS.body);
  paint.add(block(0.175, 0.05, 0.305).translate(0, -0.2, 0), CAN_COLORS.band);
  paint.add(block(0.05, 0.05, 0.2).translate(0, -0.035, 0), CAN_COLORS.body);
  paint.add(tube(0.03, 0.03, 0.09, 6).translate(0, -0.03, 0.14), CAN_COLORS.cap);
  const geometry = paint.build();
  const mesh = paintMesh(geometry, shadows);
  return { object: mesh, dispose: () => geometry.dispose() };
}

/** A spanner, its origin where it is held, lying along -y (down the forearm). */
export function createSpanner() {
  const paint = createPaint();
  paint.add(block(0.03, 0.24, 0.012).translate(0, -0.12, 0), TOOL_COLOR);
  paint.add(block(0.06, 0.05, 0.014).translate(0, -0.25, 0), TOOL_COLOR);
  const geometry = paint.build();
  const mesh = paintMesh(geometry, false);
  return { object: mesh, dispose: () => geometry.dispose() };
}

/**
 * The nose of the aircraft in its own axes (m from plane.pos; js/core/aircraft-model.js): the cowling is an oval
 * this wide and high about this height, the panel runs between these z, from `lowRad` above the horizontal up to
 * its hinge at `highRad`.
 */
export const COWL = Object.freeze({
  halfWidthM: 0.655, halfHeightM: 0.65, centreY: -0.2, foreZ: -2.2, aftZ: -1.45, lowRad: -0.15, highRad: 1.05,
  /** swung open about its hinge by this much (radians) */
  openRad: 1.9,
  color: 0x1a283a, inside: 0x0c0d0f, engine: 0x8a8f95,
});

const ARC_STEPS = 6;

function ovalPoint(angle, grow, z) {
  return [Math.cos(angle) * (COWL.halfWidthM + grow), COWL.centreY + Math.sin(angle) * (COWL.halfHeightM + grow), z];
}

/** A strip of the cowling's oval between the panel's edges, `grow` metres outside it, seen from outside. */
function arcStrip(paint, grow, hex, hinge) {
  for (let step = 0; step < ARC_STEPS; step++) {
    const a0 = COWL.lowRad + (COWL.highRad - COWL.lowRad) * step / ARC_STEPS;
    const a1 = COWL.lowRad + (COWL.highRad - COWL.lowRad) * (step + 1) / ARC_STEPS;
    const corners = [ovalPoint(a0, grow, COWL.aftZ), ovalPoint(a0, grow, COWL.foreZ), ovalPoint(a1, grow, COWL.foreZ), ovalPoint(a1, grow, COWL.aftZ)];
    paint.quad(...corners.map(([x, y, z]) => [x - hinge[0], y - hinge[1], z]), hex);
  }
}

/**
 * createCowlPanel() -> { object, set(side, open), dispose() }. object: to be placed at plane.pos with the
 * aircraft's attitude. set(side, open): the panel on the float's side (+1: the aircraft's +x), open 0..1.
 */
export function createCowlPanel() {
  const hinge = ovalPoint(COWL.highRad, 0.012, 0);
  const holePaint = createPaint();
  arcStrip(holePaint, 0.006, COWL.inside, [0, 0, 0]);
  // a glimpse of the engine: two cylinder barrels in the opening
  for (const z of [COWL.foreZ + 0.25, COWL.foreZ + 0.5]) {
    holePaint.add(tube(0.07, 0.08, 0.26, 8).rotateZ(-0.9).translate(COWL.halfWidthM - 0.1, COWL.centreY + 0.28, z), COWL.engine);
  }
  const panelPaint = createPaint();
  arcStrip(panelPaint, 0.012, COWL.color, hinge);
  const holeGeometry = holePaint.build();
  const panelGeometry = panelPaint.build();
  const hole = paintMesh(holeGeometry, false);
  const panel = paintMesh(panelGeometry, false);
  const swing = new THREE.Group();
  swing.position.set(hinge[0], hinge[1], 0);
  swing.add(panel);
  const mirror = new THREE.Group();
  mirror.add(hole, swing);
  const object = new THREE.Group();
  object.add(mirror);
  object.visible = false;

  function set(side, open) {
    object.visible = open > 0.01;
    mirror.scale.x = side;
    swing.rotation.z = COWL.openRad * open;
  }

  function dispose() {
    holeGeometry.dispose();
    panelGeometry.dispose();
  }

  return { object, set, dispose };
}
