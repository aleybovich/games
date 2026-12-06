// The people of the party in the world: a figure each (figure-view.js), put where the party's phase has them
// (people-model.js, party-model.js, pier-model.js): waving where they wait, jumping when the aircraft is near,
// running and swimming out to it, gone, up the pier's ladder and along its deck, waving their thanks.
// update() allocates nothing. THREE only (global THREE).
import { RESCUE } from '../config.js';
import { applyPose, createFigure, disposeFigure } from './figure-view.js';
import { crowdLooks } from './look-model.js';
import { boardingRise, boardingStep, feetHeight, isSwimming } from './party-model.js';
import {
  PHASE, createCrowd, createPose, isVisible, memberProgress, poseKind, startAshore, startBoarding, stepCrowd, writePose,
} from './people-model.js';
import { ashorePoint, ashoreSeconds, pierPoint, standOnPier } from './pier-model.js';

/** The float they climb onto is this far under plane.pos (m); a figure grows to full size over this much progress. */
const FLOAT_BELOW_PLANE_M = 1.7;
const APPEAR_SHARE = 0.06;
const MAX_STEP_S = 0.25;
const FAR_AWAY_M = 1e9;

function distanceTo(plane, x, z) {
  return plane ? Math.hypot(plane.x - x, plane.z - z) : FAR_AWAY_M;
}

function yawToward(fromX, fromZ, toX, toZ) {
  return Math.atan2(toX - fromX, toZ - fromZ);
}

/**
 * createCrowdView(sim, { count, rand, facing }) -> { object, count, stand(i, x, y, z), hand(i), update(timeS,
 * planePos), board(planePos), land(pier), phase(), dispose() }
 * facing: the heading (radians) they look along while no aircraft is about. stand() says where figure i waits
 * (world metres; a skiff moves, so it may be called every frame). planePos: { x, y, z } or null.
 */
export function createCrowdView(sim, options) {
  const world = sim.world;
  const count = options.count;
  const shadows = sim.ui.getSetting('graphics') === 'high';
  const figures = crowdLooks(count, options.rand).map(look => createFigure(look, shadows));
  const crowd = createCrowd(count, options.rand);
  const object = new THREE.Group();
  const stands = figures.map(() => ({ x: 0, y: 0, z: 0 }));
  const starts = figures.map(() => ({ x: 0, y: 0, z: 0 }));
  const pose = createPose();
  const spot = { x: 0, y: 0, z: 0, scale: 1, climbing: false };
  const door = { x: 0, y: 0, z: 0 };
  const restYaw = Math.PI - options.facing;
  let pier = null;
  let lastTimeS = null;
  for (const figure of figures) object.add(figure.object);

  function stand(index, x, y, z) {
    const at = stands[index];
    at.x = x;
    at.y = y;
    at.z = z;
  }

  /** Puts figure `index` at a world position, turned by yaw, at a size 0..1, in a pose. */
  function put(index, x, y, z, yaw, scale, kind, timeS) {
    const figure = figures[index];
    figure.object.visible = scale > 0;
    if (!figure.object.visible) return;
    figure.object.position.set(x - object.position.x, y, z - object.position.z);
    figure.object.rotation.y = yaw;
    figure.object.scale.setScalar(scale * figure.height * RESCUE.PEOPLE_SCALE);
    applyPose(figure, writePose(kind, timeS, crowd.members[index], pose));
  }

  function waiting(index, timeS, plane) {
    const at = stands[index];
    const yaw = plane ? yawToward(at.x, at.z, plane.x, plane.z) : restYaw;
    put(index, at.x, at.y, at.z, yaw, 1, poseKind(crowd.phase, false, false), timeS);
  }

  function boarding(index, timeS, plane) {
    const progress = memberProgress(crowd, index);
    const from = starts[index];
    door.x = plane.x;
    door.y = plane.y - FLOAT_BELOW_PLANE_M;
    door.z = plane.z;
    boardingStep(from, door, progress, spot);
    const ground = world.heightAt(spot.x, spot.z);
    const water = world.waveAt(spot.x, spot.z);
    boardingRise(from, door, progress, feetHeight(ground, water), spot);
    const kind = progress > 0 ? poseKind(crowd.phase, isSwimming(ground, water), false) : poseKind(PHASE.CHEER, false, false);
    put(index, spot.x, spot.y, spot.z, yawToward(from.x, from.z, door.x, door.z), spot.scale, kind, timeS);
  }

  function comingAshore(index, timeS) {
    const progress = memberProgress(crowd, index);
    ashorePoint(index, count, progress, spot);
    const kind = poseKind(crowd.phase, false, spot.climbing);
    const y = spot.y;
    pierPoint(pier, spot.x, spot.z, spot);
    put(index, spot.x, y, spot.z, pier.facing, Math.min(1, progress / APPEAR_SHARE), kind, timeS);
  }

  function thanking(index, timeS, plane) {
    const place = standOnPier(index, count);
    pierPoint(pier, place.x, place.z, spot);
    const yaw = plane ? yawToward(spot.x, spot.z, plane.x, plane.z) : pier.facing + Math.PI;
    put(index, spot.x, RESCUE.PIER_DECK_M, spot.z, yaw, 1, poseKind(crowd.phase, false, false), timeS);
  }

  function place(index, timeS, plane) {
    if (crowd.phase === PHASE.BOARD && plane) boarding(index, timeS, plane);
    else if (crowd.phase === PHASE.ASHORE) comingAshore(index, timeS);
    else if (crowd.phase === PHASE.THANKS) thanking(index, timeS, plane);
    else waiting(index, timeS, plane);
  }

  function update(timeS, plane) {
    const dt = lastTimeS === null ? 0 : Math.min(MAX_STEP_S, Math.max(0, timeS - lastTimeS));
    lastTimeS = timeS;
    const awayM = distanceTo(plane, object.position.x, object.position.z);
    stepCrowd(crowd, dt, awayM);
    object.visible = isVisible(crowd) && (!plane || awayM < RESCUE.PEOPLE_VISIBLE_M);
    if (!object.visible) return;
    for (let i = 0; i < count; i++) place(i, timeS, plane);
  }

  /** They set off for the aircraft from where they stand. */
  function board(plane) {
    for (let i = 0; i < count; i++) Object.assign(starts[i], stands[i]);
    startBoarding(crowd, distanceTo(plane, stands[0].x, stands[0].z));
  }

  /** They climb out at a pier (pier-model.js pierOffShore). */
  function land(at) {
    pier = at;
    object.position.set(at.x, 0, at.z);
    startAshore(crowd, ashoreSeconds(count));
  }

  function dispose() {
    for (const figure of figures) disposeFigure(figure);
    if (object.parent) object.parent.remove(object);
  }

  return {
    object,
    count,
    stand,
    hand: index => figures[index].armR.lower,
    update,
    board,
    land,
    phase: () => crowd.phase,
    dispose,
  };
}
