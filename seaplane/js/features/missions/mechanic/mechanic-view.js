// The mechanic in the world: the man (crowd-view.js), his fuel can and spanner, the cowling panel he opens
// (kit-view.js) and, on open water, the motor launch he comes in with its line to the float (launch-view.js,
// line-view.js). What he does is mechanic-model.js; this file gives that model the world it needs (the waves, the
// aircraft, the deck) and draws what it says. THREE only (global THREE).
import { RESCUE } from '../config.js';
import { craftConfigOf } from '../shared/craft-config.js';
import { createCrowdView } from '../rescue/crowd-view.js';
import { toWorld } from '../rescue/journey-model.js';
import { bowPoint, cleatPoint, lineGap, linePoints, lineReach, lineSag } from '../rescue/line-model.js';
import { createLine } from '../rescue/line-view.js';
import { MECHANIC_LOOK } from '../rescue/look-model.js';
import { landingNow } from '../rescue/people-model.js';
import { throwerHand } from '../shared/dock-line-view.js';
import { skiffSolids } from '../rescue/skiff-contact-model.js';
import { createCan, createCowlPanel, createSpanner } from './kit-view.js';
import { LAUNCH, LAUNCH_STATE, createLaunch, launchStart, planing } from './launch-model.js';
import { createLaunchView } from './launch-view.js';
import {
  CAN, JOB, MECHANIC, createMechanic, finishMechanic, mechanicAtWork, mechanicGone, mechanicHoldsLine, mechanicLineReady,
  mechanicWaitsForFloat, mechanicWantsEngineStopped, mechanicWantsMooring, placeAtDock, placeInLaunch, stepMechanic,
} from './mechanic-model.js';

const LINE_POINTS = 12;
const MAX_STEP_S = 0.25;
const DEG_TO_RAD = Math.PI / 180;
/** The can hangs from the hand this far below the elbow (m); poured, it is held up and tipped (radians). */
const HAND_M = -0.36;
const POUR_TIP_RAD = 1.9;
/** The launch has a marker while it is further off than this (m). */
const MARKER_FROM_M = 150;

/** The line from the launch's bow to the float's cleat, drawn while it is made fast. */
function createLaunchLine(sim) {
  const rope = createLine(LINE_POINTS);
  const points = new Float32Array(LINE_POINTS * 3);
  const bow = { x: 0, y: 0, z: 0 };
  const cleat = { x: 0, y: 0, z: 0 };

  function follow(party) {
    const skiff = party.skiff;
    const line = skiff.line;
    if (!line) {
      rope.hide();
      return;
    }
    const cfg = party.cfg;
    const water = sim.world.waveAt(skiff.x, skiff.z);
    bowPoint(skiff, bow, cfg);
    bow.y = water + cfg.SKIFF_BOW_UP_M;
    cleatPoint(party.craft, party.side, line.astern, cleat, cfg);
    cleat.y = party.craft.y + party.craft.slope * (line.astern ? cfg.LINE_CLEAT_AFT_Z_M : cfg.LINE_CLEAT_FORE_Z_M) + cfg.LINE_CLEAT_UP_M;
    const sag = lineSag(line, lineGap(skiff, party.craft, party.side, line.astern, cfg));
    rope.set(linePoints(bow, cleat, sag, lineReach(line, cfg), water, LINE_POINTS, points));
  }

  return { object: rope.object, follow, dispose: rope.dispose };
}

/** The launch in the scene: drawn where the model has it, solid to the aircraft, on its line when made fast. */
function createLaunchScene(sim, mech, shadows) {
  const view = createLaunchView(shadows, { foam: sim.world.boatFoam, spray: sim.world.boatSpray, height: sim.world.waveAt });
  const line = createLaunchLine(sim);
  sim.world.track(view.object);
  sim.world.track(line.object);
  const solid = sim.world.addSolid(view.object, skiffSolids(), { what: "the mechanic's boat", soft: RESCUE.SKIFF_SOFT });

  function follow(timeS) {
    const launch = mech.launch;
    const skiff = launch.skiff;
    const lift = planing(launch);
    view.object.visible = launch.state !== LAUNCH_STATE.GONE;
    view.set(skiff, sim.world.waveAt(skiff.x, skiff.z), lift, skiff.speed, timeS);
    line.follow(mech.party);
    solid.enable(!skiff.line && view.object.visible);
    solid.setVelocity(launch.vx, launch.vz);
    sim.ui.motorSound(view.object.visible ? Math.max(0, 1 - launch.awayM / LAUNCH.START_M) * (0.25 + 0.75 * lift) : 0, 0.6 + 0.4 * lift);
  }

  function dispose() {
    sim.ui.motorSound(0, 0);
    solid.remove();
    line.dispose();
    if (line.object.parent) line.object.parent.remove(line.object);
    if (view.object.parent) view.object.parent.remove(view.object);
    view.dispose();
  }

  return { follow, dispose };
}

/**
 * createMechanicView(sim, spec, rand) -> { update(timeS), job(), cameFrom(), marker(), landing(), alongside(),
 * repaired(), fuelled(), done(), atWork(), complete(), gone(), engineStopped(), moored(), dockParty(), waitsForFloat(),
 * lineReady(), lineHand(out), dispose() }
 * spec: { deck } (a deck of deck-model.js: he comes down it) or {} (open water: he comes in the launch). job():
 * what he is about (mechanic-model.js JOB); cameFrom(): the bearing the launch came from (radians, 0 north, clockwise;
 * null at a dock); marker(): the launch while it is far off, { x, z } (else null); landing(): at a dock, how a float
 * lies to the deck ({ ok, gapM }); repaired(), fuelled(): his work on the engine, then his can in the tank, is done;
 * done(): he is off the float; atWork(): his visit is under way and the pilot only has to wait (mechanic-model.js
 * mechanicAtWork); complete(): the rest of it at once -> true when he is off the float; gone(): and out of sight. engineStopped(): the engine should be stopped now;
 * moored(): the aircraft held to the dock (shared/mooring.js); alongside(): a float lies against the deck (held there:
 * it may ride a little off it); dockParty(), waitsForFloat(), lineReady(), lineHand(): for a line from the dock that
 * he throws once he stands at the edge and holds while it draws the aircraft in (shared/dock-hold.js).
 */
export function createMechanicView(sim, spec, rand) {
  const world = sim.world;
  const shadows = sim.ui.getSetting('graphics') === 'high';
  const mech = createMechanic({ rand, cfg: craftConfigOf(sim) });
  const party = mech.party;
  const crowd = createCrowdView(sim, party, rand, [MECHANIC_LOOK]);
  const can = createCan(shadows);
  const spanner = createSpanner();
  const cowl = createCowlPanel(sim.aircraft.look());
  const loose = new THREE.Group(); // the can while it stands on the float
  const craft = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, onWater: false };
  const air = { x: 0, z: 0 };
  const env = { waveAt: (x, z) => world.waveAt(x, z), timeS: 0, plane: craft, wind: air };
  const spot = { x: 0, z: 0 };
  const mark = { x: 0, z: 0 };
  let launchScene = null;
  let cameFrom = null;
  let lastTimeS = null;
  let cowlOpen = 0;
  spanner.object.position.y = HAND_M;
  world.track(crowd.object);
  world.track(cowl.object);
  world.track(loose);

  function watchPlane() {
    const plane = sim.plane;
    craft.x = plane.pos.x;
    craft.y = plane.pos.y;
    craft.z = plane.pos.z;
    craft.yaw = -plane.heading * DEG_TO_RAD;
    craft.pitch = plane.pitch;
    craft.speed = plane.groundSpeed;
    craft.onWater = plane.onWater;
  }

  function start() {
    watchPlane();
    if (spec.deck) {
      placeAtDock(mech, spec.deck, env.waveAt);
      return;
    }
    const from = launchStart((x, z) => world.heightAt(x, z), craft, rand() * Math.PI * 2);
    cameFrom = Math.atan2(Math.sin(from.bearing), -Math.cos(from.bearing));
    const launch = createLaunch(from.x, from.z, craft);
    // it makes for the float on the side it comes from
    const dx = from.x - craft.x;
    const dz = from.z - craft.z;
    const side = dx * Math.cos(craft.yaw) - dz * Math.sin(craft.yaw) >= 0 ? 1 : -1;
    placeInLaunch(mech, launch, side);
    launchScene = createLaunchScene(sim, mech, shadows);
  }

  /** The can: in his hand, tipped over the filler, or standing on the float where he put it down. */
  function showCan() {
    const hand = crowd.hand(0);
    if (mech.can === CAN.FLOAT) {
      toWorld(party.craft, party.side * (party.cfg.FLOAT_X_M + 0.12), mech.canZ, spot);
      loose.add(can.object);
      can.object.position.set(0, 0.42, 0);
      can.object.rotation.set(0, 0, 0);
      loose.position.set(spot.x, party.craft.y + party.craft.slope * mech.canZ, spot.z);
      loose.rotation.y = party.craft.yaw;
      return;
    }
    hand.add(can.object);
    const pouring = mech.can === CAN.POURING;
    can.object.position.set(0, pouring ? HAND_M + 0.12 : HAND_M, pouring ? 0.1 : 0);
    can.object.rotation.set(pouring ? POUR_TIP_RAD : 0, 0, 0);
  }

  function showKit(dt) {
    showCan();
    const hand = crowd.hand(0);
    if (mech.tool && spanner.object.parent !== hand) hand.add(spanner.object);
    if (!mech.tool && spanner.object.parent) spanner.object.parent.remove(spanner.object);
    cowlOpen += Math.max(-dt / MECHANIC.CLOSE_S, Math.min(dt / MECHANIC.OPEN_S, mech.cowl - cowlOpen));
    cowl.object.position.set(craft.x, craft.y, craft.z);
    cowl.object.rotation.set(craft.pitch, craft.yaw, 0, 'YXZ');
    cowl.set(party.side, cowlOpen);
  }

  function update(timeS) {
    const dt = lastTimeS === null ? 0 : Math.min(MAX_STEP_S, Math.max(0, timeS - lastTimeS));
    lastTimeS = timeS;
    env.timeS = timeS;
    watchPlane();
    stepMechanic(mech, env, dt);
    draw(timeS, dt);
  }

  function draw(timeS, dt) {
    if (launchScene) launchScene.follow(timeS);
    crowd.update();
    showKit(dt);
  }

  /**
   * The rest of his visit at once (mechanic-model.js finishMechanic), with the aircraft where it lies; drawn at once
   * too, the cowling shut.
   */
  function complete() {
    watchPlane();
    const over = finishMechanic(mech, env);
    draw(env.timeS, MECHANIC.CLOSE_S);
    return over;
  }

  /** Where his free hand is while he holds the line on the deck (shared/dock-hold.js): writes out, or false. */
  function lineHand(out) {
    const member = party.members[0];
    return throwerHand(crowd, mechanicHoldsLine(mech) && member.visible ? member : null, out);
  }

  function marker() {
    const launch = mech.launch;
    if (!launch || launch.state !== LAUNCH_STATE.RUN || launch.awayM < MARKER_FROM_M) return null;
    mark.x = launch.skiff.x;
    mark.z = launch.skiff.z;
    return mark;
  }

  function dispose() {
    if (launchScene) launchScene.dispose();
    for (const object of [crowd.object, cowl.object, loose]) if (object.parent) object.parent.remove(object);
    crowd.dispose();
    can.dispose();
    spanner.dispose();
    cowl.dispose();
  }

  start();
  return {
    update,
    job: () => mech.job,
    cameFrom: () => cameFrom,
    marker,
    landing: () => (party.pier ? landingNow(party, party.pier) : null),
    alongside: () => party.alongside,
    repaired: () => mech.repaired,
    fuelled: () => mech.fuelled,
    done: () => mech.job === JOB.DONE,
    atWork: () => mechanicAtWork(mech),
    complete,
    gone: () => mechanicGone(mech),
    engineStopped: () => mechanicWantsEngineStopped(mech),
    moored: () => mechanicWantsMooring(mech),
    dockParty: () => party,
    waitsForFloat: () => mechanicWaitsForFloat(mech),
    lineReady: () => mechanicLineReady(mech),
    lineHand,
    dispose,
  };
}
