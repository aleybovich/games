// One stranded person, modelled: head with hair or a hat, a torso in a bright orange life jacket, two-part arms and
// legs, boots. No skin and bones: nine small meshes hang from groups whose origins are the joints (hips, shoulders,
// elbows, knees), and a pose (people-model.js) is written into the groups' rotations. Each mesh is one painted
// geometry (paint-view.js) and they all share one material. The figure faces +z and stands on y = 0; it is about
// 1.8 m tall before its look's height. THREE only (global THREE).
import { JACKET } from './look-model.js';
import { ball, block, cap, createPaint, paintMesh, tube } from './paint-view.js';

/** The joints, in metres from the hips (shoulders) or from the joint above. */
const HIP_HEIGHT_M = 0.92;
const SHOULDER = Object.freeze({ x: 0.222, y: 0.49 });
const HIP_X_M = 0.096;
const UPPER_ARM_M = 0.28;
const THIGH_M = 0.42;
const HEAD_Y_M = 0.76;
const HEAD_R_M = 0.134;
/** Every figure's group carries this name (tests and screenshots find the people by it). */
export const FIGURE_NAME = 'rescue-person';
const FACE = Object.freeze({ eye: 0x1c1a1a, mouth: 0x5a1f1c });

function torsoLower(paint, look) {
  paint.add(tube(0.16, 0.15, 0.22, 8).scale(1, 1, 0.74).translate(0, 0.02, 0), look.trousers);
  paint.add(tube(0.176, 0.146, 0.44, 8).scale(1, 1, 0.68).translate(0, 0.32, 0), look.shirt);
  paint.add(ball(0.2, 8, 5).scale(1, 0.36, 0.64).translate(0, 0.515, 0), look.shirt);
}

/** The life jacket: a padded vest, two reflective strips, a belt, a zip down the front and a collar. */
function lifeJacket(paint) {
  const depth = 0.78;
  paint.add(tube(0.208, 0.19, 0.37, 10).scale(1, 1, depth).translate(0, 0.335, 0), JACKET.color);
  for (const y of [0.275, 0.435]) paint.add(tube(0.213, 0.211, 0.034, 10).scale(1, 1, depth).translate(0, y, 0), JACKET.strip);
  paint.add(tube(0.211, 0.209, 0.028, 10).scale(1, 1, depth).translate(0, 0.2, 0), JACKET.strap);
  paint.add(block(0.024, 0.34, 0.03).translate(0, 0.345, 0.156), JACKET.dark);
  paint.add(tube(0.1, 0.132, 0.085, 8).scale(1, 1, 0.9).translate(0, 0.55, -0.01), JACKET.color);
}

function face(paint, look) {
  const z = HEAD_R_M * 0.93;
  paint.add(tube(0.048, 0.054, 0.1, 6).translate(0, 0.585, 0), look.skin);
  paint.add(ball(HEAD_R_M, 10, 8).scale(1, 1.1, 1.03).translate(0, HEAD_Y_M, 0), look.skin);
  for (const side of [-1, 1]) paint.add(block(0.027, 0.034, 0.02).translate(side * 0.052, HEAD_Y_M + 0.018, z), FACE.eye);
  paint.add(block(0.03, 0.035, 0.03).translate(0, HEAD_Y_M - 0.012, z + 0.012), look.skin);
  paint.add(block(0.052, 0.026, 0.02).translate(0, HEAD_Y_M - 0.058, z - 0.006), FACE.mouth);
}

/** A cap of hair (or of a hat) over the head: down to `angle` from the crown, tipped back so the face stays clear. */
function crown(paint, radiusM, angle, tipBack, hex) {
  paint.add(cap(radiusM, 10, 5, angle).scale(1, 1.1, 1.05).rotateX(-tipBack).translate(0, HEAD_Y_M, 0), hex);
}

const HAIR = Object.freeze({
  short(paint, look) {
    crown(paint, HEAD_R_M + 0.012, 1.5, 0.5, look.hair);
  },
  long(paint, look) {
    crown(paint, HEAD_R_M + 0.014, 1.55, 0.45, look.hair);
    paint.add(tube(0.13, 0.11, 0.25, 8).scale(1, 1, 0.55).translate(0, HEAD_Y_M - 0.12, -0.08), look.hair);
  },
  bun(paint, look) {
    crown(paint, HEAD_R_M + 0.012, 1.5, 0.5, look.hair);
    paint.add(ball(0.058, 7, 5).translate(0, HEAD_Y_M + 0.12, -0.095), look.hair);
  },
  beanie(paint, look) {
    crown(paint, HEAD_R_M + 0.008, 1.9, 0.75, look.hair);
    crown(paint, HEAD_R_M + 0.02, 1.32, 0.22, look.hat);
    paint.add(ball(0.04, 6, 4).translate(0, HEAD_Y_M + 0.175, -0.03), JACKET.strip);
  },
  cap(paint, look) {
    crown(paint, HEAD_R_M + 0.008, 1.9, 0.75, look.hair);
    crown(paint, HEAD_R_M + 0.018, 1.2, 0.12, look.hat);
    paint.add(block(0.17, 0.014, 0.13).translate(0, HEAD_Y_M + 0.07, 0.165), look.hat);
  },
});

function torsoGeometry(look) {
  const paint = createPaint();
  torsoLower(paint, look);
  lifeJacket(paint);
  face(paint, look);
  (HAIR[look.hairStyle] || HAIR.short)(paint, look);
  return paint.build();
}

function upperArmGeometry(look) {
  const paint = createPaint();
  paint.add(ball(0.064, 7, 5), look.shirt);
  paint.add(tube(0.058, 0.048, UPPER_ARM_M, 7).translate(0, -UPPER_ARM_M / 2, 0), look.shirt);
  return paint.build();
}

function forearmGeometry(look) {
  const paint = createPaint();
  paint.add(ball(0.049, 6, 4), look.shirt);
  paint.add(tube(0.046, 0.038, 0.25, 7).translate(0, -0.125, 0), look.skin);
  paint.add(ball(0.05, 7, 5).scale(0.8, 1.25, 1).translate(0, -0.285, 0), look.skin);
  return paint.build();
}

function thighGeometry(look) {
  const paint = createPaint();
  paint.add(tube(0.096, 0.075, THIGH_M, 8).translate(0, -THIGH_M / 2, 0), look.trousers);
  return paint.build();
}

function shinGeometry(look) {
  const paint = createPaint();
  paint.add(ball(0.075, 7, 5), look.trousers);
  paint.add(tube(0.072, 0.058, 0.34, 8).translate(0, -0.17, 0), look.trousers);
  paint.add(tube(0.066, 0.07, 0.16, 8).translate(0, -0.37, 0), look.boots);
  paint.add(block(0.125, 0.1, 0.27).translate(0, -0.45, 0.05), look.boots);
  return paint.build();
}

function joint(parent, x, y, z) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

/** A limb of two parts: -> { upper, lower } (the groups at its two joints). */
function limb(parent, at, lowerY, upperGeometry, lowerGeometry, shadows) {
  const upper = joint(parent, at.x, at.y, 0);
  upper.add(paintMesh(upperGeometry, shadows));
  const lower = joint(upper, 0, lowerY, 0);
  lower.add(paintMesh(lowerGeometry, shadows));
  return { upper, lower };
}

/**
 * createFigure(look, shadows) -> { object, height, body, armL, armR, legL, legR (each { upper, lower }), geometries }
 * look: one of crowdLooks(); shadows: the meshes cast them (High graphics).
 */
export function createFigure(look, shadows) {
  const object = new THREE.Group();
  object.name = FIGURE_NAME;
  const body = joint(object, 0, HIP_HEIGHT_M, 0);
  const geometries = [torsoGeometry(look), upperArmGeometry(look), forearmGeometry(look), thighGeometry(look), shinGeometry(look)];
  const [torso, upperArm, forearm, thigh, shin] = geometries;
  const torsoMesh = paintMesh(torso, shadows);
  torsoMesh.scale.set(look.build, 1, look.build);
  body.add(torsoMesh);
  const shoulderX = SHOULDER.x * look.build;
  const hipX = HIP_X_M * look.build;
  const figure = {
    object,
    height: look.height,
    body,
    armL: limb(body, { x: shoulderX, y: SHOULDER.y }, -UPPER_ARM_M, upperArm, forearm, shadows),
    armR: limb(body, { x: -shoulderX, y: SHOULDER.y }, -UPPER_ARM_M, upperArm, forearm, shadows),
    legL: limb(body, { x: hipX, y: 0 }, -THIGH_M, thigh, shin, shadows),
    legR: limb(body, { x: -hipX, y: 0 }, -THIGH_M, thigh, shin, shadows),
    geometries,
  };
  object.scale.setScalar(look.height);
  return figure;
}

function poseArm(arm, side, raise, fwd, elbow, elbowFwd) {
  arm.upper.rotation.set(-fwd, 0, side * raise);
  arm.lower.rotation.set(-elbowFwd, 0, side * elbow);
}

function poseLeg(leg, swing, knee) {
  leg.upper.rotation.x = -swing;
  leg.lower.rotation.x = knee;
}

/** Writes a pose (people-model.js createPose) into the figure's joints. */
export function applyPose(figure, pose) {
  figure.body.position.y = HIP_HEIGHT_M + pose.hop - pose.drop;
  figure.body.rotation.set(pose.lean, 0, pose.sway);
  poseArm(figure.armL, 1, pose.raiseL, pose.fwdL, pose.elbowL, pose.elbowFwdL);
  poseArm(figure.armR, -1, pose.raiseR, pose.fwdR, pose.elbowR, pose.elbowFwdR);
  poseLeg(figure.legL, pose.legL, pose.kneeL);
  poseLeg(figure.legR, pose.legR, pose.kneeR);
}

export function disposeFigure(figure) {
  for (const geometry of figure.geometries) geometry.dispose();
}
