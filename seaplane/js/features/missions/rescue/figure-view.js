// One stranded person, modelled: a head with a face (eyes, brows, nose, mouth, ears) and hair or a hat, a chest in a
// fitted life jacket with straps, a buckle and reflective tape, hips, rounded arms with hands, legs, boots. No skin and
// bones: thirteen small smooth meshes hang from groups whose origins are the joints (body-model.js), each limb a
// rounded shape that ends in a ball at its joint, so a bend never opens a gap; a pose (pose-model.js) is written into
// the groups' rotations. Each mesh is one painted geometry (paint-view.js) and they all share one material. The figure
// faces +z and stands on y = 0; it is 1.76 m tall before its look's height. THREE only (global THREE).
import { BODY } from './body-model.js';
import { JACKET } from './look-model.js';
import { ball, block, cap, createPaint, paintMesh, tube } from './paint-view.js';

/** Every figure's group carries this name (tests and screenshots find the people by it). */
export const FIGURE_NAME = 'rescue-person';
const FACE = Object.freeze({ eye: 0x1b1a1c, white: 0xf3efe8, mouth: 0x8a3b36, sole: 0x1c1b1a, belt: 0x2a2623 });
const SIDES = Object.freeze({ limb: 9, body: 14, head: 14, small: 7 });
/** The shade of a ring low on a garment, in a fold or under an overhang (soft shading). */
const DIM = 0.84;
const DARK = 0.7;

function ring(y, rx, rz, hex, extra) {
  return Object.assign({ y, rx, rz, hex }, extra);
}

/** Rings that round a shape off: from the full oval at `y` out to its tip `lengthM` further (dir +1 up, -1 down). */
function roundEnd(y, rx, rz, lengthM, dir, hex, extra) {
  const rings = [];
  for (const share of [0.45, 0.78, 0.95]) {
    const wide = Math.sqrt(1 - share * share);
    rings.push(ring(y + dir * lengthM * share, rx * wide, rz * wide, hex, extra));
  }
  return dir > 0 ? rings : rings.reverse();
}

/** A limb hanging from its joint (y = 0) down to -lengthM: round at both ends, `rings` in between (top to bottom). */
function limbRings(rings) {
  const top = rings[0];
  const bottom = rings[rings.length - 1];
  const down = roundEnd(bottom.y, bottom.rx, bottom.rz, Math.min(bottom.rx, bottom.rz), -1, bottom.hex, { x: bottom.x, z: bottom.z });
  const up = roundEnd(top.y, top.rx, top.rz, Math.min(top.rx, top.rz), 1, top.hex, { x: top.x, z: top.z });
  return [...down, ...rings.slice().reverse(), ...up];
}

/* ---------- the trunk ---------- */

/** The hips and the seat of the trousers, with a belt. Origin: between the hip joints. */
function pelvisGeometry(look) {
  const paint = createPaint();
  paint.loft([
    ...roundEnd(-0.075, 0.118, 0.09, 0.06, -1, look.trousers, { shade: DARK }),
    ring(-0.075, 0.118, 0.09, look.trousers, { shade: DIM }),
    ring(-0.02, 0.158, 0.104, look.trousers, { z: -0.006 }),
    ring(0.05, 0.164, 0.108, look.trousers, { z: -0.008 }),
    ring(0.1, 0.154, 0.102, look.trousers),
    ring(0.112, 0.156, 0.104, FACE.belt),
    ring(0.142, 0.154, 0.102, FACE.belt),
    ring(0.15, 0.13, 0.085, look.shirt, { shade: DIM }),
  ], SIDES.body);
  return paint.build();
}

/** The shirt under the jacket, the shoulders and the neck. Origin: the waist. */
function shirt(paint, look) {
  paint.loft([
    ring(-0.03, 0.142, 0.096, look.shirt, { shade: DIM }),
    ring(0.06, 0.15, 0.1, look.shirt),
    ring(0.2, 0.168, 0.108, look.shirt),
    ring(0.29, 0.176, 0.104, look.shirt),
    ring(0.335, 0.166, 0.094, look.shirt),
    ring(0.366, 0.128, 0.084, look.shirt),
    ring(0.39, 0.072, 0.068, look.shirt),
    ring(0.4, 0.06, 0.062, look.skin, { shade: DIM }),
    ring(0.45, 0.054, 0.058, look.skin, { shade: DIM }),
  ], SIDES.body);
}

/** A band round the jacket: a strap or a strip of reflective tape. */
function band(paint, y, heightM, rx, rz, hex) {
  paint.loft([
    ring(y - heightM / 2, rx, rz, hex, { z: JACKET_FRONT_M }),
    ring(y + heightM / 2, rx, rz, hex, { z: JACKET_FRONT_M }),
  ], SIDES.body);
}

/** The jacket's padding sits this far forward of the spine (m): thicker on the chest than on the back. */
const JACKET_FRONT_M = 0.012;

/**
 * The life jacket: a padded vest fitted from the waist to the shoulders, open at the arms, with a collar, two strips
 * of reflective tape, a waist and a chest strap with buckles and a zip down the front.
 */
function lifeJacket(paint) {
  const front = { z: JACKET_FRONT_M };
  paint.loft([
    ring(0.005, 0.15, 0.108, JACKET.dark, front),
    ring(0.02, 0.172, 0.128, JACKET.color, { z: JACKET_FRONT_M, shade: DIM }),
    ring(0.1, 0.184, 0.142, JACKET.color, front),
    ring(0.21, 0.19, 0.146, JACKET.color, front),
    ring(0.27, 0.18, 0.14, JACKET.color, front),
    ring(0.315, 0.15, 0.126, JACKET.color, front),
    ring(0.36, 0.128, 0.104, JACKET.color, front),
    ring(0.385, 0.085, 0.08, JACKET.color, front),
    ring(0.392, 0.066, 0.066, JACKET.dark, front),
  ], SIDES.body);
  band(paint, 0.085, 0.03, 0.188, 0.146, JACKET.strip);
  band(paint, 0.235, 0.03, 0.191, 0.148, JACKET.strip);
  band(paint, 0.045, 0.022, 0.182, 0.139, JACKET.strap);
  band(paint, 0.17, 0.022, 0.193, 0.15, JACKET.strap);
  for (const y of [0.045, 0.17]) paint.add(block(0.05, 0.034, 0.016).translate(0.045, y, 0.162), JACKET.strap);
  paint.add(block(0.012, 0.3, 0.012).translate(0, 0.19, 0.157), JACKET.dark);
  jacketCollar(paint);
}

/** The collar: a padded roll behind and beside the neck, open at the throat. */
function jacketCollar(paint) {
  const collar = new THREE.TorusGeometry(0.085, 0.034, 6, 12, Math.PI * 1.35);
  collar.rotateX(Math.PI / 2).rotateY(-Math.PI * 0.825).scale(1, 1, 0.9).translate(0, 0.4, -0.012);
  paint.add(collar, JACKET.color);
}

/**
 * A day pack on the back, with a lid and a strap down the front of either shoulder (a passenger's: look.bag
 * 'backpack', in look.bagColor). Origin: the waist; the back is toward -z.
 */
function backpack(paint, look) {
  const hex = look.bagColor;
  paint.add(block(0.27, 0.34, 0.13).translate(0, 0.19, -0.17), hex);
  paint.add(block(0.25, 0.06, 0.145).translate(0, 0.37, -0.168), hex);
  paint.add(block(0.2, 0.12, 0.035).translate(0, 0.12, -0.25), hex);
  for (const side of [-1, 1]) {
    paint.add(block(0.04, 0.26, 0.018).translate(side * 0.085, 0.2, 0.108), FACE.belt);
    paint.add(block(0.04, 0.05, 0.2).translate(side * 0.085, 0.345, -0.01), FACE.belt);
  }
}

function torsoGeometry(look) {
  const paint = createPaint();
  shirt(paint, look);
  // anybody out on the water wears a life jacket; a passenger walking a dock (look.jacket false) does not
  if (look.jacket !== false) lifeJacket(paint);
  if (look.bag === 'backpack') backpack(paint, look);
  return paint.build();
}

/* ---------- the head ---------- */

const HEAD = Object.freeze({ midY: 0.135, halfWideM: 0.081, halfDeepM: 0.097 });

/** The skull and the jaw: an egg, narrower at the chin, the face a little flatter than the back. Origin: the neck's pivot. */
function skull(paint, look) {
  paint.loft([
    ring(0.01, 0.036, 0.04, look.skin, { z: 0.02, shade: DIM }),
    ring(0.03, 0.06, 0.066, look.skin, { z: 0.012 }),
    ring(0.066, 0.072, 0.083, look.skin, { z: 0.005 }),
    ring(0.108, 0.078, 0.093, look.skin),
    ring(0.15, HEAD.halfWideM, HEAD.halfDeepM, look.skin),
    ring(0.19, 0.078, 0.094, look.skin, { z: -0.002 }),
    ring(0.216, 0.058, 0.072, look.skin, { z: -0.006 }),
    ring(0.23, 0.03, 0.038, look.skin, { z: -0.008 }),
  ], SIDES.head);
}

/** How far forward the face is at a height and a distance from the middle (m): on the skull's oval. */
function faceZ(x, halfWideM, halfDeepM) {
  return halfDeepM * Math.sqrt(Math.max(0, 1 - (x / halfWideM) * (x / halfWideM)));
}

/** Eyes with whites under brows the colour of the hair, a nose, a mouth and ears. */
function face(paint, look) {
  for (const side of [-1, 1]) {
    const x = side * 0.031;
    const z = faceZ(x, HEAD.halfWideM, HEAD.halfDeepM);
    paint.add(ball(0.012, 8, 6).scale(1.2, 0.6, 0.45).translate(x, 0.143, z - 0.003), FACE.white);
    paint.add(ball(0.0095, 8, 6).scale(1, 0.9, 0.5).translate(x + side * 0.001, 0.1425, z + 0.001), FACE.eye);
    paint.add(block(0.032, 0.007, 0.01).rotateZ(side * -0.12).translate(x, 0.164, z + 0.001), look.hair);
    paint.add(ball(0.022, 7, 6).scale(0.42, 1, 0.75).translate(side * 0.081, 0.125, -0.004), look.skin);
  }
  paint.loft([
    ring(0.098, 0.012, 0.009, look.skin, { z: 0.097, shade: DIM }),
    ring(0.112, 0.013, 0.014, look.skin, { z: 0.098 }),
    ring(0.15, 0.007, 0.006, look.skin, { z: 0.092 }),
  ], SIDES.small);
  paint.add(block(0.034, 0.007, 0.008).translate(0, 0.066, 0.082), FACE.mouth);
}

/** A cap of hair (or of a hat) over the skull: down to `angle` from the crown, tipped back so the face stays clear. */
function crown(paint, grow, angle, tipBack, hex) {
  const shape = cap(1, 16, 8, angle).scale(HEAD.halfWideM + grow, 0.108 + grow, HEAD.halfDeepM + grow);
  paint.add(shape.rotateX(-tipBack).translate(0, HEAD.midY, -0.004), hex);
}

/** Hair hanging behind the head, from `topY` down to `bottomY` (m above the neck's pivot). */
function hairBack(paint, look, topY, bottomY, halfWideM) {
  paint.loft([
    ring(bottomY, halfWideM * 0.8, 0.03, look.hair, { z: -0.082, shade: DIM }),
    ring((topY + bottomY) / 2, halfWideM, 0.04, look.hair, { z: -0.074 }),
    ring(topY, halfWideM * 0.95, 0.045, look.hair, { z: -0.06 }),
  ], SIDES.limb);
}

const HAIR = Object.freeze({
  short(paint, look) {
    crown(paint, 0.017, 1.5, 0.5, look.hair);
  },
  long(paint, look) {
    crown(paint, 0.02, 1.56, 0.46, look.hair);
    hairBack(paint, look, 0.15, -0.07, 0.085);
  },
  bun(paint, look) {
    crown(paint, 0.017, 1.5, 0.5, look.hair);
    paint.add(ball(0.045, 9, 7).translate(0, 0.215, -0.092), look.hair);
  },
  ponytail(paint, look) {
    crown(paint, 0.017, 1.5, 0.5, look.hair);
    paint.loft([
      ring(-0.02, 0.014, 0.014, look.hair, { z: -0.135, shade: DIM }),
      ring(0.08, 0.03, 0.028, look.hair, { z: -0.13 }),
      ring(0.17, 0.026, 0.03, look.hair, { z: -0.105 }),
    ], SIDES.small);
  },
  curly(paint, look) {
    crown(paint, 0.034, 1.7, 0.5, look.hair);
  },
  beanie(paint, look) {
    crown(paint, 0.012, 1.9, 0.8, look.hair);
    crown(paint, 0.024, 1.3, 0.2, look.hat);
    paint.add(new THREE.TorusGeometry(0.098, 0.017, 6, 14).rotateX(Math.PI / 2 + 0.2).scale(1, 1, 1.18).translate(0, 0.17, -0.004), look.hat);
    paint.add(ball(0.03, 8, 6).translate(0, 0.262, -0.026), JACKET.strip);
  },
  cap(paint, look) {
    crown(paint, 0.012, 1.9, 0.8, look.hair);
    crown(paint, 0.022, 1.22, 0.1, look.hat);
    const peak = tube(0.088, 0.088, 0.01, 12).scale(1, 1, 1.25).rotateX(0.16).translate(0, 0.18, 0.105);
    paint.add(peak, look.hat);
  },
});

function headGeometry(look) {
  const paint = createPaint();
  skull(paint, look);
  face(paint, look);
  (HAIR[look.hairStyle] || HAIR.short)(paint, look);
  return paint.build();
}

/* ---------- arms ---------- */

/** The sleeve ends this far down the arm from the shoulder (m): short sleeves end above the elbow. */
function sleeveEnd(look) {
  return look.sleeves === 'short' ? 0.15 : Infinity;
}

function armColor(look, fromShoulderM) {
  return fromShoulderM <= sleeveEnd(look) ? look.shirt : look.skin;
}

function upperArmGeometry(look) {
  const paint = createPaint();
  const length = BODY.upperArmM;
  paint.loft(limbRings([
    ring(0, 0.052, 0.055, look.shirt),
    ring(-0.07, 0.052, 0.055, look.shirt),
    ring(-0.15, 0.049, 0.051, armColor(look, 0.15), { shade: look.sleeves === 'short' ? DIM : 1 }),
    ring(-0.16, 0.046, 0.048, armColor(look, 0.16)),
    ring(-length, 0.041, 0.043, armColor(look, length)),
  ]), SIDES.limb);
  return paint.build();
}

/** The forearm and the hand: a flat palm that faces the body, fingers together, a thumb in front. Origin: the elbow. */
function forearmGeometry(look) {
  const paint = createPaint();
  const wrist = -BODY.forearmM;
  const sleeve = armColor(look, BODY.upperArmM + 0.1);
  paint.loft(limbRings([
    ring(0, 0.041, 0.043, sleeve),
    ring(-0.07, 0.042, 0.044, sleeve),
    ring(wrist + 0.035, 0.031, 0.034, sleeve, { shade: sleeve === look.skin ? 1 : DIM }),
    ring(wrist + 0.025, 0.027, 0.03, look.skin),
    ring(wrist, 0.024, 0.029, look.skin),
  ]), SIDES.limb);
  paint.loft([
    ring(wrist - BODY.handM, 0.008, 0.016, look.skin),
    ring(wrist - BODY.handM + 0.02, 0.013, 0.031, look.skin),
    ring(wrist - 0.09, 0.016, 0.042, look.skin),
    ring(wrist - 0.04, 0.019, 0.042, look.skin),
    ring(wrist + 0.005, 0.021, 0.03, look.skin),
  ], SIDES.limb);
  const thumb = new THREE.Matrix4().makeRotationX(-0.5).setPosition(0, wrist - 0.035, 0.03);
  paint.loft([
    ring(-0.07, 0.007, 0.008, look.skin),
    ring(-0.04, 0.011, 0.012, look.skin),
    ring(0, 0.012, 0.014, look.skin),
  ], SIDES.small, thumb);
  return paint.build();
}

/* ---------- legs ---------- */

function legColor(look, belowHipM) {
  return look.legs === 'shorts' && belowHipM > 0.3 ? look.skin : look.trousers;
}

function thighGeometry(look) {
  const paint = createPaint();
  const length = BODY.thighM;
  const shortsHem = look.legs === 'shorts';
  paint.loft(limbRings([
    ring(0, 0.086, 0.094, look.trousers),
    ring(-0.1, 0.089, 0.097, look.trousers),
    ring(-0.29, 0.072, 0.08, look.trousers, { shade: shortsHem ? DIM : 1 }),
    ring(-0.3, shortsHem ? 0.062 : 0.069, shortsHem ? 0.068 : 0.075, legColor(look, 0.31)),
    ring(-length, 0.054, 0.058, legColor(look, length)),
  ]), SIDES.limb);
  return paint.build();
}

/** The shin with its calf, down into the boot's shaft. Origin: the knee. */
function shinGeometry(look) {
  const paint = createPaint();
  const leg = legColor(look, 1);
  const ankle = -BODY.shinM;
  paint.loft(limbRings([
    ring(0, 0.054, 0.058, leg),
    ring(-0.12, 0.056, 0.066, leg, { z: -0.01 }),
    ring(ankle + 0.17, 0.044, 0.05, leg, { z: -0.004, shade: DIM }),
    ring(ankle + 0.16, 0.047, 0.052, look.boots),
    ring(ankle, 0.043, 0.047, look.boots),
  ]), SIDES.limb);
  return paint.build();
}

/** The boot: a rounded heel, the instep rising to the ankle, a toe cap, a dark sole. Origin: the ankle; the toes at +z. */
function footGeometry(look) {
  const paint = createPaint();
  const lying = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  const sole = BODY.ankleM;
  // along the foot from the heel to the toes: half width, half height, and how far the middle is under the ankle
  const sections = [[-0.075, 0.028, 0.03, 0.05], [-0.04, 0.043, 0.048, 0.036], [0.03, 0.047, 0.045, 0.04], [0.1, 0.048, 0.03, 0.055], [0.155, 0.04, 0.022, 0.063], [0.178, 0.022, 0.014, 0.07]];
  paint.loft(sections.map(([along, halfWide, halfHigh, under]) => ring(along, halfWide, halfHigh, look.boots, { z: under })), SIDES.limb, lying);
  paint.add(block(0.088, 0.016, 0.235).translate(0, -sole + 0.008, 0.05), FACE.sole);
  return paint.build();
}

/* ---------- the figure ---------- */

function joint(parent, x, y, z) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

function part(parent, geometry, shadows, mirrored) {
  const mesh = paintMesh(geometry, shadows);
  if (mirrored) mesh.scale.x = -1;
  parent.add(mesh);
  return mesh;
}

/** An arm: -> { upper, lower } (the groups at the shoulder and the elbow). side: +1 left, -1 right. */
function arm(parent, side, shoulderX, geometries, shadows) {
  const upper = joint(parent, side * shoulderX, BODY.shoulderUpM, 0);
  part(upper, geometries.upperArm, shadows, side < 0);
  const lower = joint(upper, 0, -BODY.upperArmM, 0);
  part(lower, geometries.forearm, shadows, side < 0);
  return { upper, lower };
}

/** A leg: -> { upper, lower, foot } (the groups at the hip, the knee and the ankle). */
function leg(parent, side, hipX, geometries, shadows) {
  const upper = joint(parent, side * hipX, 0, 0);
  part(upper, geometries.thigh, shadows, side < 0);
  const lower = joint(upper, 0, -BODY.thighM, 0);
  part(lower, geometries.shin, shadows, side < 0);
  const foot = joint(lower, 0, -BODY.shinM, 0);
  part(foot, geometries.foot, shadows, side < 0);
  return { upper, lower, foot };
}

function figureGeometries(look) {
  return {
    pelvis: pelvisGeometry(look),
    torso: torsoGeometry(look),
    head: headGeometry(look),
    upperArm: upperArmGeometry(look),
    forearm: forearmGeometry(look),
    thigh: thighGeometry(look),
    shin: shinGeometry(look),
    foot: footGeometry(look),
  };
}

/**
 * createFigure(look, shadows) -> { object, height, pelvis, waist, head, armL, armR ({ upper, lower }), legL, legR
 * ({ upper, lower, foot }), geometries }
 * look: one of crowdLooks(); shadows: the meshes cast them (High graphics).
 */
export function createFigure(look, shadows) {
  const object = new THREE.Group();
  object.name = FIGURE_NAME;
  const geometries = figureGeometries(look);
  const pelvis = joint(object, 0, 0, 0);
  const waist = joint(pelvis, 0, BODY.waistUpM, 0);
  const head = joint(waist, 0, BODY.neckUpM, 0);
  part(pelvis, geometries.pelvis, shadows).scale.set(look.build, 1, look.build);
  part(waist, geometries.torso, shadows).scale.set(look.build, 1, look.build);
  part(head, geometries.head, shadows);
  const shoulderX = BODY.shoulderHalfM * look.build;
  const hipX = BODY.hipHalfM * look.build;
  return {
    object,
    height: look.height,
    pelvis,
    waist,
    head,
    armL: arm(waist, 1, shoulderX, geometries, shadows),
    armR: arm(waist, -1, shoulderX, geometries, shadows),
    legL: leg(pelvis, 1, hipX, geometries, shadows),
    legR: leg(pelvis, -1, hipX, geometries, shadows),
    geometries: Object.values(geometries),
  };
}

function poseArm(limb, side, fwd, out, elbow, elbowIn) {
  limb.upper.rotation.set(-fwd, 0, side * out);
  limb.lower.rotation.set(-elbow, 0, side * elbowIn);
}

function poseLeg(limb, side, hip, hipOut, knee, ankle) {
  limb.upper.rotation.set(-hip, 0, side * hipOut);
  limb.lower.rotation.x = knee;
  limb.foot.rotation.x = -ankle;
}

/** Writes a pose (pose-model.js) into the figure's joints. */
export function applyPose(figure, pose) {
  figure.pelvis.position.y = pose.pelvisY;
  figure.pelvis.rotation.set(pose.pitch, 0, pose.roll);
  figure.waist.rotation.set(pose.spine, pose.spineTwist, pose.spineSide);
  figure.head.rotation.set(-pose.neck, pose.headYaw, 0);
  poseArm(figure.armL, 1, pose.fwdL, pose.outL, pose.elbowL, pose.elbowInL);
  poseArm(figure.armR, -1, pose.fwdR, pose.outR, pose.elbowR, pose.elbowInR);
  poseLeg(figure.legL, 1, pose.hipL, pose.hipOutL, pose.kneeL, pose.ankleL);
  poseLeg(figure.legR, -1, pose.hipR, pose.hipOutR, pose.kneeR, pose.ankleR);
}

export function disposeFigure(figure) {
  for (const geometry of figure.geometries) geometry.dispose();
}
