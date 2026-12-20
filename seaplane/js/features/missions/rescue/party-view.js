// Survivors in the world: a skiff adrift with the people standing in it, one holding a hand flare, or people
// waiting on a dock; or people already in the cabin, to be put ashore. What they do is people-model.js (they wave,
// come aboard, come ashore at a dock); this file gives that model the world it needs (the waves, the aircraft, the
// deck), and puts the skiff, the smoke and the figures (crowd-view.js) where it says. THREE only (global THREE).
import { RESCUE } from '../config.js';
import { craftConfigOf } from '../shared/craft-config.js';
import { createCrowdView } from './crowd-view.js';
import { bowPoint, cleatPoint, lineGap, linePoints, lineReach, lineSag } from './line-model.js';
import { createLine } from './line-view.js';
import { throwerHand } from '../shared/dock-line-view.js';
import {
  PHASE, TRANSFER, boardingStage, countAboard, countAshore, createParty, deckTransfer, driftSkiff, finishTransfer, isAboard, isAdrift,
  isAshore, isBoarding, landingNow, placeAboard, placeInSkiff, lineThrower, placeOnDeck, startAshore, startBoarding, stepParty,
  waitsForFloat, wantsEngineStopped, wantsMooring,
} from './people-model.js';
import { ROW_DRIVE, rowCycle } from './pose-model.js';
import { skiffSolids } from './skiff-contact-model.js';
import { SKIFF_MODE } from './skiff-model.js';
import { createSkiff } from './skiff-view.js';
import { createGlow, createSmokeColumn, flicker } from './smoke-view.js';


const FLARE_SCALE = 0.55;
/** The hand flare's glow (m across) and where it sits below the elbow of the arm that holds it (m). */
const FLARE_GLOW_M = 1.5;
const FLARE_HAND_M = -0.36;
/** The skiff rolls and pitches a little on the swell (radians, per second). */
const ROCK = Object.freeze({ roll: 0.035, pitch: 0.02, rollRate: 1.3, pitchRate: 0.9 });
/** The oars go out into their oarlocks and come back in over this long (s); resting, they are held here in the stroke. */
const OARS_OUT_S = 1.1;
const OARS_REST_CYCLE = 0.72;
/** The line is drawn through this many points. */
const LINE_POINTS = 12;
const MAX_STEP_S = 0.25;
const DEG_TO_RAD = Math.PI / 180;

/** People on a deck, or already in the cabin: nothing but the figures to draw. */
function createPlainParty() {
  return { smoke: null, follow() {}, dispose() {} };
}

/**
 * The line from the skiff's bow to the float's cleat (line-model.js), drawn while the skiff is made fast:
 * { object, follow(party), dispose() }.
 */
function createBoatLine(sim) {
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

/** The skiff adrift: the people stand in it, the first holds the flare. */
function createBoatParty(sim, target, party, root, crowd, yaw) {
  const smoke = createSmokeColumn({ scale: FLARE_SCALE, glow: false });
  const skiff = createSkiff(sim.ui.getSetting('graphics') === 'high');
  const flare = createGlow(FLARE_GLOW_M);
  flare.position.y = FLARE_HAND_M;
  crowd.hand(0).add(flare);
  root.add(smoke.object, skiff.object);
  placeInSkiff(party, target.x, target.z, yaw);
  const line = createBoatLine(sim);
  sim.world.track(line.object);
  // solid to the aircraft (a float cannot pass through it), but light: skiff-contact-model.js moves it out of the way
  const solid = sim.world.addSolid(skiff.object, skiffSolids(), { what: "the survivors' boat", soft: RESCUE.SKIFF_SOFT });
  let oarsOut = 0;

  /** The skiff is drawn where the party's skiff is, riding the waves; the flare burns while they wait. */
  function follow(timeS, dt, position) {
    driftSkiff(party, position.x, position.z);
    const at = party.skiff;
    root.position.set(at.x, sim.world.waveAt(at.x, at.z), at.z);
    skiff.object.rotation.set(Math.sin(timeS * ROCK.pitchRate) * ROCK.pitch, at.yaw, Math.sin(timeS * ROCK.rollRate) * ROCK.roll + at.rock);
    const rowing = at.mode === SKIFF_MODE.ROWING;
    oarsOut = Math.max(0, Math.min(1, oarsOut + (rowing ? dt : -dt) / OARS_OUT_S));
    skiff.setOars(oarsOut, rowing && at.rowing ? rowCycle(timeS) : OARS_REST_CYCLE, ROW_DRIVE);
    line.follow(party);
    // made fast, the line has the skiff: it lies where the aircraft holds it, and the two do not push each other
    solid.enable(!at.line);
    solid.setVelocity(at.vx, at.vz);
    const burning = party.phase === PHASE.WAIT;
    flare.visible = burning;
    smoke.object.visible = burning;
    if (burning) flare.material.opacity = flicker(timeS);
  }

  function dispose() {
    solid.remove();
    line.dispose();
    if (line.object.parent) line.object.parent.remove(line.object);
    skiff.dispose();
  }

  return { smoke, follow, dispose };
}

function createScene(sim, target, party, root, crowd, rand) {
  if (target && target.kind === 'boat') return createBoatParty(sim, target, party, root, crowd, rand() * Math.PI * 2);
  if (target) placeOnDeck(party, target.deck, (x, z) => sim.world.waveAt(x, z));
  else placeAboard(party);
  return createPlainParty();
}

/**
 * createPartyView(sim, target, { count, rand }) -> { update(timeS, position, windX, windZ), where(), board(),
 * boarding(), stage(), adrift(), aboard(), land(pier), landing(), alongside(), ashore(), transfer(), moved(), complete(),
 * engineStopped(), moored(), dockParty(),
 * waitsForFloat(), lineReady(), lineHand(out), dispose() } (dockParty .. lineHand: a line from the dock, thrown by the
 * first of them standing on it, shared/dock-hold.js)
 * target: { kind: 'boat', x, z } (a skiff adrift there), { kind: 'deck', deck } (people on a deck of deck-model.js)
 * or null (they are in the cabin already); position: where a boat has drifted to (while its crew
 * waits). where(): the middle of the people still to be picked up, { x, z } (null: none). board(): the aircraft has
 * stopped for them, they come out to it; boarding() while they do (they give up and wait again should it drift out
 * of reach); stage(): how the boarding stands (people-model.js BOARDING); adrift(): a skiff is still where the
 * drift has it (false once its crew rows it); aboard() once the last is in. land(deck): they get out at a deck
 * (deck-model.js) as soon as a float lies within a step of it; landing(): how a float lies to the deck they wait on
 * or get out at ({ ok, gapM }: pier-model.js landingPlan; null: no deck); ashore() once they all stand on it.
 * transfer(): 'in' | 'out' while they go between a deck and the float against it, else null (people-model.js
 * deckTransfer); moved(): how many are in, or up on the deck; complete(): the rest of that at once -> true when it is
 * over. engineStopped(): the aircraft's engine should be stopped now (people are on or
 * about its floats); whoever wires the party to a mission sees to that.
 */
export function createPartyView(sim, target, options) {
  const world = sim.world;
  const party = createParty({ count: options.count, rand: options.rand, scale: RESCUE.PEOPLE_SCALE, cfg: craftConfigOf(sim) });
  const crowd = createCrowdView(sim, party, options.rand);
  const root = new THREE.Group();
  const scene = createScene(sim, target, party, root, crowd, options.rand);
  const craft = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, onWater: false };
  const air = { x: 0, z: 0 };
  const env = { waveAt: (x, z) => world.waveAt(x, z), timeS: 0, plane: craft, wind: air };
  const spot = { x: 0, z: 0 };
  let lastTimeS = null;
  world.track(root);
  world.track(crowd.object);

  /** The aircraft as the people see it. */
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

  function update(timeS, position, windX, windZ) {
    const dt = lastTimeS === null ? 0 : Math.min(MAX_STEP_S, Math.max(0, timeS - lastTimeS));
    lastTimeS = timeS;
    env.timeS = timeS;
    air.x = windX || 0;
    air.z = windZ || 0;
    watchPlane();
    stepParty(party, env, dt);
    scene.follow(timeS, dt, position);
    if (scene.smoke) scene.smoke.update(timeS, windX, windZ);
    crowd.object.visible = party.planeAwayM < RESCUE.PEOPLE_VISIBLE_M || party.phase !== PHASE.WAIT;
    if (crowd.object.visible) crowd.update();
  }

  /** Where the people still to be picked up are: the middle of them. */
  function where() {
    let waiting = 0;
    spot.x = 0;
    spot.z = 0;
    for (const member of party.members) {
      if (member.aboard) continue;
      waiting++;
      spot.x += member.x;
      spot.z += member.z;
    }
    if (!waiting) return null;
    spot.x /= waiting;
    spot.z /= waiting;
    return spot;
  }

  function board() {
    watchPlane();
    stepParty(party, env, 0);
    startBoarding(party);
  }

  function land(deck) {
    watchPlane();
    stepParty(party, env, 0);
    startAshore(party, deck, env.waveAt);
  }

  /** The rest of their way between the deck and the float at once (people-model.js finishTransfer); drawn at once too. */
  function complete() {
    watchPlane();
    const over = finishTransfer(party, env);
    if (crowd.object.visible) crowd.update();
    return over;
  }

  /** Takes the party out of the scene (the task's end would too: it is tracked). */
  function dispose() {
    if (root.parent) root.parent.remove(root);
    scene.dispose();
    crowd.dispose();
  }

  return {
    update,
    where,
    board,
    boarding: () => isBoarding(party),
    stage: () => boardingStage(party),
    adrift: () => isAdrift(party),
    aboard: () => isAboard(party),
    engineStopped: () => wantsEngineStopped(party),
    moored: () => wantsMooring(party),
    dockParty: () => party,
    waitsForFloat: () => waitsForFloat(party),
    lineReady: () => lineThrower(party) !== null,
    lineHand: out => throwerHand(crowd, lineThrower(party), out),
    land,
    landing: () => (party.pier ? landingNow(party, party.pier) : null),
    alongside: () => party.alongside,
    ashore: () => isAshore(party),
    transfer: () => deckTransfer(party),
    moved: () => (deckTransfer(party) === TRANSFER.OUT ? countAshore(party) : countAboard(party)),
    complete,
    dispose,
  };
}
