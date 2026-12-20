// What the mechanic brings and what he opens: his fuel can, his spanner, and the cowling panel on the side of the
// aircraft's nose that he swings up to get at the engine (drawn only while it is open: shut, the aircraft's own
// cowling is all there is to see). The panel has the cowling's own paint. THREE only (global THREE).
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
 * this wide and high about this height. The panel is the side of it between these z, from `lowRad` (below the
 * horizontal) up to its hinge at `highRad`: the height a man on the float has his hands at.
 */
export const COWL = Object.freeze({
  halfWidthM: 0.655, halfHeightM: 0.65, centreY: -0.2, foreZ: -2.25, aftZ: -1.4, lowRad: -0.8, highRad: 0.7,
  /** swung up about its hinge by this much (radians): it stands out over his head like a gull's wing */
  openRad: 1.75,
  /** the cowling's paint as the model is built (the `nose` part of a paint scheme, sim.aircraft.look()), and its finish */
  color: 0x1a283a, roughness: 0.42, metalness: 0.04,
  inside: 0x08090b, crankcase: 0x3a3e44, barrel: 0xb3b8be, fin: 0x5d6268, rod: 0x15171a, exhaust: 0x9a5a33,
});

/**
 * Where the aircraft's model has its origin (m from plane.pos) and the lowest point of its floats in model space
 * (js/core/aircraft-model.js MO, js/core/aircraft-look.js keelY): a bigger type is the model scaled about that origin
 * and lifted so that its keels stay where they were, and the panel goes with it.
 */
const MODEL = Object.freeze({ originY: -0.15, originZ: 0.95, keelY: -2.33 });

/** The engine in the opening: the heads of a radial's cylinders at these angles round the nose (radians). */
const CYLINDERS_RAD = Object.freeze([-0.4, 0.02, 0.44]);
const ENGINE_Z = -1.86;
const ARC_STEPS = 7;

function ovalPoint(angle, grow, z) {
  return [Math.cos(angle) * (COWL.halfWidthM + grow), COWL.centreY + Math.sin(angle) * (COWL.halfHeightM + grow), z];
}

function arcCorners(step, grow, hinge) {
  const a0 = COWL.lowRad + (COWL.highRad - COWL.lowRad) * step / ARC_STEPS;
  const a1 = COWL.lowRad + (COWL.highRad - COWL.lowRad) * (step + 1) / ARC_STEPS;
  return [ovalPoint(a0, grow, COWL.aftZ), ovalPoint(a0, grow, COWL.foreZ), ovalPoint(a1, grow, COWL.foreZ), ovalPoint(a1, grow, COWL.aftZ)]
    .map(([x, y, z]) => [x - hinge[0], y - hinge[1], z]);
}

/** A strip of the cowling's oval between the panel's edges, `grow` metres outside it; seen from outside, or from inside. */
function arcStrip(paint, grow, hex, hinge, fromInside) {
  for (let step = 0; step < ARC_STEPS; step++) {
    const corners = arcCorners(step, grow, hinge);
    if (fromInside) corners.reverse();
    paint.quad(...corners, hex);
  }
}

/** A part of the engine that stands out from the middle along `angle`: a tube from `fromM` to `toM` of the middle line. */
function radial(paint, angle, fromM, toM, radiusM, z, hex) {
  const midM = (fromM + toM) / 2;
  paint.add(
    tube(radiusM, radiusM, toM - fromM, 8).rotateZ(angle - Math.PI / 2).translate(Math.cos(angle) * midM, COWL.centreY + Math.sin(angle) * midM, z),
    hex,
  );
}

/** One cylinder head in the opening: the top of the barrel, a cooling fin round it, the rocker box and a push rod tube. */
function cylinder(paint, angle) {
  const skinM = COWL.halfWidthM;
  radial(paint, angle, skinM - 0.05, skinM + 0.045, 0.1, ENGINE_Z, COWL.barrel);
  radial(paint, angle, skinM + 0.012, skinM + 0.026, 0.128, ENGINE_Z, COWL.fin);
  radial(paint, angle, skinM + 0.045, skinM + 0.07, 0.06, ENGINE_Z, COWL.crankcase);
  radial(paint, angle + 0.2, skinM - 0.05, skinM + 0.03, 0.016, ENGINE_Z - 0.17, COWL.rod);
}

/**
 * What is seen in the opening. The aircraft's own cowling is still there under it, so the opening is the dark of
 * the engine bay laid just outside the skin, and the engine stands a few centimetres proud of it: three cylinder
 * heads of the radial and the exhaust collector below them.
 */
function engineBay(paint) {
  arcStrip(paint, 0.006, COWL.inside, [0, 0, 0], false);
  for (const angle of CYLINDERS_RAD) cylinder(paint, angle);
  const low = COWL.lowRad + 0.1;
  paint.add(
    tube(0.035, 0.035, 0.62, 6).rotateX(Math.PI / 2).translate(Math.cos(low) * (COWL.halfWidthM + 0.03), COWL.centreY + Math.sin(low) * (COWL.halfHeightM + 0.03), ENGINE_Z + 0.02),
    COWL.exhaust,
  );
}

/** The panel wears the cowling's paint on both faces, with the gloss of the aircraft's paint (one material for every panel). */
let cowlMaterial = null;

function cowlPaint() {
  if (!cowlMaterial) cowlMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: COWL.roughness, metalness: COWL.metalness });
  return cowlMaterial;
}

/** Puts `group` (drawn for the standard aircraft) where a look ({ span, length }) has the nose. */
function fitToLook(group, look) {
  const span = look.span || 1;
  const length = look.length || 1;
  group.scale.set(span, span, length);
  group.position.set(0, MODEL.originY * (1 - span) + MODEL.keelY * (1 - span), MODEL.originZ * (1 - length));
}

/** The model this panel is cut for: the Beaver's nose. Another model's engines (the Sea Eagle's two, under its
 *  wing above the float) have no such panel: the mechanic works on the engine with nothing opened. */
const COWL_MODEL = 'beaver';

function noPanel() {
  const object = new THREE.Group();
  object.visible = false;
  return { object, set() {}, dispose() {} };
}

/**
 * createCowlPanel(look) -> { object, set(side, open), dispose() }. look: how the aircraft is drawn now
 * (sim.aircraft.look(): { span, length, paint }); the panel has the cowling's colour and the model's size.
 * object: to be placed at plane.pos with the aircraft's attitude. set(side, open): the panel on the float's side
 * (+1: the aircraft's +x), open 0..1.
 */
export function createCowlPanel(look) {
  if (look.model && look.model !== COWL_MODEL) return noPanel();
  const color = look.paint && look.paint.nose != null ? look.paint.nose : COWL.color;
  const hinge = ovalPoint(COWL.highRad, 0.012, 0);
  const bayPaint = createPaint();
  engineBay(bayPaint);
  const panelPaint = createPaint();
  arcStrip(panelPaint, 0.012, color, hinge, false);
  arcStrip(panelPaint, 0.004, color, hinge, true);
  const bayGeometry = bayPaint.build();
  const panelGeometry = panelPaint.build();
  const bay = paintMesh(bayGeometry, false);
  const panel = new THREE.Mesh(panelGeometry, cowlPaint());
  panel.receiveShadow = true;
  const swing = new THREE.Group();
  swing.position.set(hinge[0], hinge[1], 0);
  swing.add(panel);
  const mirror = new THREE.Group();
  mirror.add(bay, swing);
  fitToLook(mirror, look);
  const size = mirror.scale.x;
  const object = new THREE.Group();
  object.add(mirror);
  object.visible = false;

  function set(side, open) {
    object.visible = open > 0.01;
    mirror.scale.x = side * size;
    swing.rotation.z = COWL.openRad * open;
  }

  function dispose() {
    bayGeometry.dispose();
    panelGeometry.dispose();
  }

  return { object, set, dispose };
}
