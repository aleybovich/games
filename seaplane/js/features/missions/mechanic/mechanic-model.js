// The mechanic who mends a fuel leak. At a dock he walks down the deck with a fuel can, steps onto the float that
// lies against it, goes forward to the engine, opens the cowling, works, closes it, pours his can into the tank,
// and steps back onto the deck. On open water he comes in a motor launch (launch-model.js), makes fast to a float,
// steps across, does the same work, steps back, sits down at the wheel and leaves. He is a party of one
// (people-model.js: the float, the deck, the line) on journeys written here (journey-model.js). Pure.
import { RESCUE } from '../config.js';
import { deckHeight } from '../rescue/deck-model.js';
import { DOING, PACE, act, again, hold, path, rideFrame, run, setFrame, setJourney, toWorld } from '../rescue/journey-model.js';
import {
  PHASE, SKIFF_FLOOR_M, canGetOut, canStepAshore, createParty, facingInboard, landingNow, leaveFloat, lookAtCraft, offLanding, stepFrom,
  stepParty, takeFloat,
} from '../rescue/people-model.js';
import { pierLocal } from '../rescue/pier-model.js';
import { MOVES } from '../rescue/pose-model.js';
import { SKIFF_MODE, alongFloat, castOff } from '../rescue/skiff-model.js';
import { LINE } from '../shared/draw-in-model.js';
import { LAUNCH_STATE, departLaunch, stepLaunch } from './launch-model.js';
import { playToEnd } from '../shared/finish-model.js';

export const MECHANIC = Object.freeze({
  /* where he works at the engine and where he pours (m along the float) are the aircraft's own: the party's
     cfg.ENGINE_Z_M (the Beaver's cowling is at -2.4 to -1.6) and cfg.FILLER_Z_M (config.js, shared/craft-config.js) */
  /** opening the cowling, the work in the engine, closing it, and emptying the can (s) */
  OPEN_S: 1.4,
  WORK_S: 9,
  CLOSE_S: 1.2,
  POUR_S: 6,
  /** in the launch he sits on the helm seat behind the console, this far from amidships (m; the bow is +) */
  SEAT_M: -0.96,
  /** standing in the launch he steps from this far toward the float (m from its middle line) */
  STEP_FROM_M: 0.45,
  /** on the float with the deck out of reach for this long (s), the engine is given back for the pilot to bring it in */
  WAIT_S: 4,
});

/** What the mechanic is about, for the words the pilot is given. */
export const JOB = Object.freeze({
  /** the launch is on its way */
  COMING: 'coming',
  /** at a dock: he waits on the deck for a float to lie against it */
  WAITING: 'waiting',
  /** making fast, stepping onto the float, walking to the engine */
  BOARDING: 'boarding',
  WORKING: 'working',
  REFUEL: 'refuel',
  /** on his way off the float; at a dock with the deck out of reach: `stuck` */
  LEAVING: 'leaving',
  STUCK: 'stuck',
  /** off the float (and cast off): the aircraft is the pilot's again */
  DONE: 'done',
});

/** Where his fuel can is: in his hand, or put down on the float (at canZ, m aft of plane.pos) while he works. */
export const CAN = Object.freeze({ HAND: 'hand', FLOAT: 'float', POURING: 'pouring' });

/**
 * createMechanic({ rand }) -> the mechanic: party (people-model.js, one member), launch (launch-model.js) or
 * null, job (JOB), cowl (0 shut .. 1 open: where the cowling panel should be), can (CAN) and canZ, tool (a spanner
 * in his hand), repaired (the engine work is done), fuelled (the can is in the tank) and atEdge (at a dock, he stands
 * at the deck's edge where the float comes: he throws a line from there).
 */
export function createMechanic(options) {
  const party = createParty({ count: 1, rand: options.rand, cfg: options.cfg || RESCUE });
  party.phase = PHASE.WORK;
  return { party, launch: null, job: JOB.WAITING, cowl: 0, can: CAN.HAND, canZ: 0, tool: false, repaired: false, fuelled: false, atEdge: false };
}

function onFloat(party, zM) {
  return path({ frame: party.craft, narrow: true, speedMs: PACE.narrowMs, points: (member, env, corners) => corners.push(party.side * party.cfg.FLOAT_X_M, zM(member)) });
}

/** The point of the aircraft he faces while he works: its middle line abeam of where he stands. */
function faceInboard(party) {
  return (member, env, out) => {
    toWorld(party.craft, 0, member.localZ, out);
    return true;
  };
}

/** On the float: forward to the engine, the cowling open, the work, the cowling shut, aft to the filler, the can emptied. */
function workOnFloat(mech, cfg) {
  const party = mech.party;
  const inboard = faceInboard(party);
  return [
    run(() => {
      mech.job = JOB.BOARDING;
    }),
    onFloat(party, () => party.cfg.ENGINE_Z_M),
    run(member => {
      mech.can = CAN.FLOAT;
      mech.canZ = member.localZ + 0.55;
      mech.cowl = 1;
      mech.job = JOB.WORKING;
    }),
    hold({ doing: DOING.WORK, face: inboard, until: member => member.stageS >= cfg.OPEN_S }),
    run(() => {
      mech.tool = true;
    }),
    hold({ doing: DOING.WORK, face: inboard, until: member => member.stageS >= cfg.WORK_S }),
    run(() => {
      mech.tool = false;
      mech.cowl = 0;
    }),
    hold({ doing: DOING.WORK, face: inboard, until: member => member.stageS >= cfg.CLOSE_S }),
    run(() => {
      mech.repaired = true;
      mech.can = CAN.HAND;
      mech.job = JOB.REFUEL;
    }),
    onFloat(party, () => party.cfg.FILLER_Z_M),
    run(() => {
      mech.can = CAN.POURING;
    }),
    hold({ doing: DOING.POUR, face: inboard, until: member => member.stageS >= cfg.POUR_S }),
    run(() => {
      mech.can = CAN.HAND;
      mech.fuelled = true;
      mech.job = JOB.LEAVING;
    }),
  ];
}

/* ---------- from a dock ---------- */

const SPOT = { x: 0, z: 0 };

/**
 * Is a line from the dock wanted, or drawing the aircraft in (shared/draw-in-model.js)? He goes down to the edge with
 * it, throws it once he stands there (atEdge: the line's `ready`) and waits there for the float.
 */
function hauling(party) {
  return party.line === LINE.COMING || party.line === LINE.DRAWING;
}

/**
 * From the deck onto the float that lies against it, the work, and back onto the deck to where he came from. While a
 * line draws the aircraft in he walks to the edge and waits there for the float (the passengers' rule: alongside, a
 * float within a step, people-model.js canGetOut); should it drift off before he steps across he waits where he is.
 */
function dockJourney(mech, cfg) {
  const party = mech.party;
  const rescue = party.cfg;
  const start = party.pier.start;
  return [
    hold({ face: (member, env, out) => lookAtCraft(party, out), until: member => (canGetOut(party) || hauling(party)) && takeFloat(party, member) }),
    path({ frame: party.dock, points: (member, env, corners) => corners.push(party.landing.x, party.landing.z) }),
    run(() => {
      mech.atEdge = true;
    }),
    hold({
      face: (member, env, out) => lookAtCraft(party, out),
      until(member) {
        member.stranded = !party.alongside && !hauling(party);
        if (member.stranded) leaveFloat(party, member);
        return member.stranded || canGetOut(party);
      },
    }),
    again(member => member.stranded, 4),
    again(member => offLanding(party, member), 4),
    run(() => {
      mech.atEdge = false;
    }),
    act({
      move: MOVES.stepAcross,
      frame: party.craft,
      to(member, env, out) {
        out.x = party.side * rescue.FLOAT_X_M;
        out.z = party.landing.floatZ;
        out.yaw = facingInboard(party.side);
      },
    }),
    ...workOnFloat(mech, cfg),
    onFloat(party, () => landingNow(party, party.pier).floatZ),
    hold({
      until(member) {
        mech.job = member.stageS > cfg.WAIT_S ? JOB.STUCK : JOB.LEAVING;
        return canStepAshore(party, member) || !stepFrom(party, member).ok && landingNow(party, party.pier).ok;
      },
    }),
    again(member => !canStepAshore(party, member), 2),
    act({
      move: MOVES.stepAcross,
      frame: party.dock,
      to(member, env, out) {
        const landing = stepFrom(party, member);
        out.x = landing.x;
        out.z = landing.z;
        out.yaw = Math.atan2(out.x - pierLocal(party.pier, member.x, member.z, SPOT).x, out.z - SPOT.z);
      },
    }),
    run(member => {
      leaveFloat(party, member);
      mech.job = JOB.DONE;
    }),
    path({ frame: party.dock, points: (member, env, corners) => corners.push(start.x, start.z) }),
    hold({ face: (member, env, out) => lookAtCraft(party, out) }),
  ];
}

/** The mechanic on a deck (deck-model.js), where somebody from the shore sets off, his can in his hand. */
export function placeAtDock(mech, pier, waveAt, cfg = MECHANIC) {
  const party = mech.party;
  party.pier = pier;
  setFrame(party.dock, pier.x, deckHeight(pier, waveAt), pier.z, pier.facing, 0);
  rideFrame(party.members[0], party.dock, pier.start.x, pier.start.z, Math.PI, 0);
  mech.job = JOB.WAITING;
  setJourney(party.members[0], dockJourney(mech, cfg));
}

/* ---------- from the launch ---------- */

/** Out of the launch onto the float it lies against, the work, back into it, the line let go, away. */
function launchJourney(mech, cfg) {
  const party = mech.party;
  const rescue = party.cfg;
  const skiff = mech.launch.skiff;
  const towardFloat = () => (skiff.astern ? -party.side : party.side) * Math.PI / 2;
  const abeam = () => alongFloat(skiff, cfg.SEAT_M, rescue);
  return [
    hold({ doing: DOING.SIT, until: member => skiff.mode === SKIFF_MODE.ALONGSIDE && takeFloat(party, member) }),
    act({
      move: MOVES.standUp,
      frame: party.boat,
      to(member, env, out) {
        out.x = Math.sin(towardFloat()) * cfg.STEP_FROM_M;
        out.z = cfg.SEAT_M;
        out.yaw = towardFloat();
      },
    }),
    act({
      move: MOVES.stepAcross,
      frame: party.craft,
      to(member, env, out) {
        out.x = party.side * rescue.FLOAT_X_M;
        out.z = abeam();
        out.yaw = facingInboard(party.side);
      },
    }),
    ...workOnFloat(mech, cfg),
    onFloat(party, abeam),
    act({
      move: MOVES.stepAcross,
      frame: party.boat,
      to(member, env, out) {
        out.x = Math.sin(towardFloat()) * cfg.STEP_FROM_M;
        out.z = cfg.SEAT_M;
        out.up = 0;
        out.yaw = towardFloat() + Math.PI;
      },
    }),
    act({
      move: MOVES.sitDown,
      frame: party.boat,
      to(member, env, out) {
        out.x = 0;
        out.z = cfg.SEAT_M;
        out.yaw = 0;
      },
    }),
    run(member => {
      leaveFloat(party, member);
      castOff(skiff, party.craft, party.side, rescue);
      departLaunch(mech.launch);
      mech.job = JOB.DONE;
    }),
    hold({ doing: DOING.SIT }),
  ];
}

/** The mechanic at the wheel of a launch (launch-model.js createLaunch) that is on its way. side: the float it makes for. */
export function placeInLaunch(mech, launch, side, cfg = MECHANIC) {
  const party = mech.party;
  const skiff = launch.skiff;
  mech.launch = launch;
  party.skiff = skiff;
  party.side = side;
  setFrame(party.boat, skiff.x, SKIFF_FLOOR_M, skiff.z, skiff.yaw, 0);
  const member = party.members[0];
  rideFrame(member, party.boat, 0, cfg.SEAT_M, 0, 0);
  member.seated = true;
  mech.job = JOB.COMING;
  setJourney(member, launchJourney(mech, cfg));
}

/* ---------- his time ---------- */

/** One step: the launch's own way, then the party's (the float, the line, the deck, his journey). env: as stepParty's. */
export function stepMechanic(mech, env, dt) {
  const party = mech.party;
  if (mech.launch && party.craftThere) stepLaunch(mech.launch, party.craft, party.craftMotion, party.side, dt, undefined, party.cfg);
  stepParty(party, env, dt);
}

/** Has the launch gone out of sight (true at once for a mechanic who came on foot and is done)? */
export function mechanicGone(mech) {
  if (mech.job !== JOB.DONE) return false;
  return !mech.launch || mech.launch.state === LAUNCH_STATE.GONE;
}

/**
 * Should the aircraft's engine be stopped? From the moment a launch is called until it has cast off; at a dock
 * while a float lies against the deck and he is on it or about to be (not while he is stuck out there, the deck
 * out of reach: the pilot needs the engine to bring him in).
 */
export function mechanicWantsEngineStopped(mech) {
  if (mech.job === JOB.DONE || mech.job === JOB.STUCK) return false;
  return Boolean(mech.launch) || mech.party.alongside || mech.party.floatUser === 0;
}

/** Is he at a dock and not yet done (on the deck for a float, on the float, stuck out there)? */
function atDock(mech) {
  return Boolean(mech.party.pier) && !mech.launch && mech.job !== JOB.DONE;
}

/**
 * Should the aircraft be moored to the dock (shared/mooring.js)? As for the passengers (people-model.js
 * wantsMooring): while a float lies against the deck for him or he is on it, until he is back on the deck. Stuck out
 * there with the deck out of reach it is held where it lies (a line from the dock draws it in when the pilot cannot).
 */
export function mechanicWantsMooring(mech) {
  return atDock(mech) && (mech.party.alongside || mech.party.floatUser === 0);
}

/** Does he wait at the deck for a float, or on the float for the deck (shared/draw-in-model.js)? Until he is done. */
export function mechanicWaitsForFloat(mech) {
  return atDock(mech);
}

/** May his line be thrown (shared/draw-in-model.js `ready`)? Waiting on the deck, once he stands at its edge. */
export function mechanicLineReady(mech) {
  return mech.job !== JOB.WAITING || mech.atEdge;
}

/** Does he hold the line in his hand now: on the deck at its edge, until he steps across (then it is made fast there)? */
export function mechanicHoldsLine(mech) {
  return mech.job === JOB.WAITING && mech.atEdge;
}

/* ---------- the rest at once ---------- */

/** On the float, from his step across until he is off it again. */
const ON_FLOAT = Object.freeze([JOB.BOARDING, JOB.WORKING, JOB.REFUEL, JOB.LEAVING]);

/**
 * Is his visit under way where the pilot only has to wait: on the float (from a dock or his launch), or at a dock
 * on his way to a float that lies against the deck? Not while his launch is still coming, while he waits for a float
 * or is stuck out on one: those are the pilot's to mend.
 */
export function mechanicAtWork(mech) {
  if (ON_FLOAT.includes(mech.job)) return true;
  return mech.job === JOB.WAITING && !mech.launch && mech.party.alongside;
}

/**
 * Complete: the rest of his visit at once (shared/finish-model.js), the aircraft lying where it lies: the leak
 * mended, the can in the tank, and he off the float (back on the deck, or in his launch and cast off). -> true when
 * he is (false: he was not at work, or cannot step off: the deck is out of reach).
 */
export function finishMechanic(mech, env) {
  if (!mechanicAtWork(mech)) return false;
  playToEnd(dt => stepMechanic(mech, env, dt), () => !mechanicAtWork(mech));
  return mech.job === JOB.DONE;
}
