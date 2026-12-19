// What a party of people does about the aircraft. Survivors signal with both arms while it is far off and wave once
// it has come for them (nobody jumps about). When it has stopped for them they come aboard the way people would:
// from the skiff they sit down, row over, get a line onto the float, haul the skiff alongside, step across one by
// one and climb in, the last casting the skiff off; from a dock they wait until a float lies against the deck,
// step down onto it one after the other and climb in at the cabin door. At a dock they climb down out of the door
// onto the float, step up onto the deck where the aircraft lies, walk the deck and stand there, waving. Each
// person's way is a journey (journey-model.js); this file writes those journeys and keeps the party's time. Pure.
import { RESCUE } from '../config.js';
import {
  DOING, PACE, act, again, createFrame, createMember, gone, hold, journeyDone, path, rideFrame, run, setFrame, setJourney, skip,
  stepMember, toLocal,
} from './journey-model.js';
import { createMotion, forgetMotion, trackMotion } from './craft-motion-model.js';
import { skiffSeat, skiffStand } from './party-model.js';
import { deckHeight } from './deck-model.js';
import { deckWalk, isOffPlatform, landingPlan, pierLocal, standOnPier, stepOntoDeck, waitOnPier } from './pier-model.js';
import { MOVES } from './pose-model.js';
import { TOUCH, bumpSkiff } from './skiff-contact-model.js';
import { SKIFF_MODE, alongFloat, castOff, createSkiff, isMadeFast, stepSkiff } from './skiff-model.js';
import { playToEnd } from '../shared/finish-model.js';

/** How the boarding stands, for the words the pilot is given. */
export const BOARDING = Object.freeze({
  /** nobody is coming aboard */
  NONE: 'none',
  /** they are on their way: rowing over, or waiting on a deck for a float to lie against it */
  COMING: 'coming',
  /** the aircraft is going too fast for the skiff to come up to it */
  TOO_FAST: 'tooFast',
  /** the skiff's line is on the float: it is being hauled in */
  LINE: 'line',
  /** they are climbing aboard */
  CLIMBING: 'climbing',
});

export const PHASE = Object.freeze({
  WAIT: 'wait',
  BOARD: 'board',
  ABOARD: 'aboard',
  ASHORE: 'ashore',
  THANKS: 'thanks',
  /** somebody who is not a passenger is at work on the floats (mechanic-model.js writes their journeys) */
  WORK: 'work',
});

/** The skiff's floor boards are this high above the water it floats on (m; skiff-view.js). */
export const SKIFF_FLOOR_M = 0.17;
/** Somebody in the skiff stands this far toward the float before stepping across (m from its middle line). */
const SKIFF_STEP_FROM_M = 0.45;
/** On the pier they wave for this long once they stand (s), then just stand there; a wave again every so often. */
const WAVE_FOR_S = 7;
const WAVE_AGAIN_S = 9;
const QUARTER_TURN = Math.PI / 2;
const FAR_AWAY_M = 1e9;
const NOBODY = -1;

/**
 * createParty({ count, rand, scale, calm }) -> the party: its phase, its people (journey-model.js members), which float
 * they use (side: +1 the one at the aircraft's +x) and who is on it (floatUser: one at a time), the things they
 * ride on (craft: the aircraft's float decks; boat: the skiff's floor; dock: the pier's deck), how the aircraft is
 * moving (craftMotion) and whether it is slow enough to row after (craftSlow), the skiff (or null), whether a float
 * touched it in the last step (touch: skiff-contact-model.js TOUCH) and the pier (or null); alongside: at the pier, a float lies against the deck and they are getting out. scale: how
 * much larger than life the figures are drawn. calm: people who are not in trouble (passengers): they stand about while
 * they wait, nobody hails or waves at the aircraft.
 */
export function createParty(options) {
  const members = [];
  for (let i = 0; i < options.count; i++) {
    const member = createMember(i, options.rand);
    member.scale = options.scale || 1;
    members.push(member);
  }
  const party = {
    phase: PHASE.WAIT,
    members,
    greeting: false,
    side: 1,
    floatUser: NOBODY,
    craft: createFrame(),
    craftThere: false,
    craftStill: false,
    craftSlow: false,
    craftAfloat: false,
    craftSpeed: 0,
    craftMotion: createMotion(),
    touch: TOUCH.NONE,
    planeAwayM: FAR_AWAY_M,
    boat: createFrame(),
    dock: createFrame(),
    skiff: null,
    pier: null,
    landing: { ok: false, gapM: Infinity, side: 1, floatZ: 0, x: 0, z: 0 },
    alongside: false,
    calm: Boolean(options.calm),
    cfg: options.cfg || RESCUE,
  };
  for (const member of members) setJourney(member, [waiting(party)]);
  return party;
}

/** Where the aircraft is, for people to look at: writes out and returns true, or false with no aircraft about. */
export function lookAtCraft(party, out) {
  if (!party.craftThere) return false;
  out.x = party.craft.x;
  out.z = party.craft.z;
  return true;
}

/** Waiting to be found: both arms up from afar, a wave once the aircraft is close, turned toward it (calm: just standing). */
function waiting(party) {
  return hold({
    doing: member => (member.seated ? DOING.SIT : party.calm ? DOING.IDLE : party.greeting ? DOING.WAVE : DOING.HAIL),
    face: (member, env, out) => lookAtCraft(party, out),
  });
}

/** The party on a deck (deck-model.js): they wait by the water's edge, where a float comes alongside. */
export function placeOnDeck(party, pier, waveAt) {
  party.pier = pier;
  setFrame(party.dock, pier.x, deckHeight(pier, waveAt), pier.z, pier.facing, 0);
  party.members.forEach((member, index) => {
    const stand = waitOnPier(index, pier);
    rideFrame(member, party.dock, stand.x, stand.z, Math.PI, 0);
  });
}

/** The party already in the cabin (a journey taken up again with them aboard). */
export function placeAboard(party) {
  party.phase = PHASE.ABOARD;
  for (const member of party.members) {
    member.aboard = true;
    member.visible = false;
    setJourney(member, []);
  }
}

/** The party in a skiff at (x, z), its bow along `yaw`: they stand in it one behind the other. */
export function placeInSkiff(party, x, z, yaw) {
  party.skiff = createSkiff(x, z, yaw);
  setFrame(party.boat, x, SKIFF_FLOOR_M, z, yaw, 0);
  const count = party.members.length;
  party.members.forEach((member, index) => rideFrame(member, party.boat, 0, skiffStand(index, count), 0, 0));
}

/** The drift takes the skiff to (x, z) while its crew waits, and on from there by as far as it has been shoved. */
export function driftSkiff(party, x, z) {
  if (!isAdrift(party)) return;
  party.skiff.x = x + party.skiff.pushX;
  party.skiff.z = z + party.skiff.pushZ;
}

/** Is the skiff where the mission's drift has it (true), or where its crew, the line or the wind took it? */
export function isAdrift(party) {
  return Boolean(party.skiff) && party.skiff.mode === SKIFF_MODE.ADRIFT;
}

/* ---------- the party's time ---------- */

/** The aircraft as the party sees it: where its float decks are, and whether it lies still enough to board. */
function watchCraft(party, env, dt) {
  const plane = env.plane;
  party.craftThere = Boolean(plane);
  if (!plane) {
    party.craftStill = false;
    party.craftSlow = false;
    party.craftAfloat = false;
    party.planeAwayM = FAR_AWAY_M;
    forgetMotion(party.craftMotion);
    return;
  }
  const cfg = party.cfg;
  setFrame(party.craft, plane.x, plane.y + cfg.FLOAT_DECK_Y_M, plane.z, plane.yaw, -Math.tan(plane.pitch || 0));
  trackMotion(party.craftMotion, party.craft, dt);
  party.craftSpeed = plane.speed;
  party.craftStill = plane.onWater && plane.speed < cfg.BOARD_PLANE_MAX_MS;
  party.craftSlow = plane.onWater && plane.speed < cfg.SKIFF_CHASE_MAX_MS;
  party.craftAfloat = party.craft.y - env.waveAt(plane.x, plane.z) < cfg.FLOAT_AFLOAT_DECK_M;
  party.planeAwayM = FAR_AWAY_M;
  for (const member of party.members) {
    if (!member.aboard) party.planeAwayM = Math.min(party.planeAwayM, Math.hypot(plane.x - member.x, plane.z - member.z));
  }
}

/** Near and far differ, so the greeting does not flicker at the edge. */
function greet(party) {
  const cfg = party.cfg;
  if (!party.greeting && party.planeAwayM <= cfg.GREET_NEAR_M) party.greeting = true;
  if (party.greeting && party.planeAwayM > cfg.GREET_FAR_M) party.greeting = false;
}

/** The skiff's step: rowed, hauled, held or left (skiff-model.js), and shoved by a float that touches it. */
function floatSkiff(party, env, dt) {
  const skiff = party.skiff;
  if (!skiff) return;
  stepSkiff(skiff, party.craft, party.craftMotion, party.side, party.craftSlow, dt, party.cfg, env.wind);
  party.touch = party.craftThere ? bumpSkiff(skiff, party.craft, party.craftMotion, party.craftAfloat, party.cfg) : TOUCH.NONE;
  setFrame(party.boat, skiff.x, env.waveAt(skiff.x, skiff.z) + SKIFF_FLOOR_M, skiff.z, skiff.yaw, 0);
}

function everyone(party, test) {
  for (const member of party.members) if (!test(member)) return false;
  return true;
}

/**
 * One step of the party's time. env: { waveAt(x, z), timeS, plane, wind } with plane null (nobody
 * about) or { x, y, z, yaw (its rotation.y), pitch, speed, onWater }; wind: the air at the party, { x, z } m/s (it
 * carries a skiff; left out: calm).
 */
export function stepParty(party, env, dt) {
  watchCraft(party, env, dt);
  if (party.phase === PHASE.WAIT) greet(party);
  floatSkiff(party, env, dt);
  const pier = party.pier;
  if (pier) setFrame(party.dock, pier.x, deckHeight(pier, env.waveAt), pier.z, pier.facing, 0);
  for (const member of party.members) stepMember(member, env, dt);
  if (party.phase === PHASE.BOARD && everyone(party, journeyDone)) finishBoarding(party);
  else if (party.phase === PHASE.BOARD && hasDriftedOff(party)) stopBoarding(party);
  if (party.phase === PHASE.ASHORE || (pier && (party.phase === PHASE.BOARD || party.phase === PHASE.WORK))) comeAlongside(party);
  if (party.phase === PHASE.ASHORE && everyone(party, member => member.arrived)) party.phase = PHASE.THANKS;
}

/** The aircraft has drifted out of reach with nobody on its float (its engine is stopped while they board). */
function hasDriftedOff(party) {
  const skiffBusy = party.skiff && isMadeFast(party.skiff);
  return party.floatUser === NOBODY && !skiffBusy && !someoneOnCraft(party) && party.planeAwayM > party.cfg.BOARD_GIVE_UP_M;
}

/** Is somebody on the aircraft and not yet in: on a float, or climbing in at the door? */
function someoneOnCraft(party) {
  for (const member of party.members) if (!member.aboard && member.frame === party.craft) return true;
  return false;
}

/**
 * They give up for now and wait where they are (on the deck, in the skiff) for the aircraft to come back.
 * party.waitAgain(member), when the party has one, gives a person's way of waiting instead (null: they go on as they
 * are, as passengers still coming down from the shore do).
 */
function stopBoarding(party) {
  party.phase = PHASE.WAIT;
  if (party.skiff) party.skiff.mode = SKIFF_MODE.READY;
  for (const member of party.members) {
    if (member.aboard) continue;
    const journey = party.waitAgain ? party.waitAgain(member) : [waiting(party)];
    if (journey) setJourney(member, journey);
  }
}

/**
 * At a dock: alongside once a float lies within a step of the deck with the aircraft slow; no longer once it has
 * come to rest out of reach with nobody on the float (the pilot has to bring it in again).
 */
export function comeAlongside(party) {
  const cfg = party.cfg;
  const inReach = party.craftThere && landingNow(party, party.pier).ok;
  if (!party.alongside) party.alongside = inReach && party.craftSpeed < cfg.BERTH_PLANE_MAX_MS;
  else if (!inReach && party.floatUser === NOBODY && party.craftSpeed < cfg.DRIFT_SETTLED_MS) party.alongside = false;
}

/**
 * Should the aircraft's engine be stopped? While a skiff comes over and its crew climbs in (nobody rows up to a
 * turning propeller), and at a dock while a float lies against the deck and people step between the two.
 */
export function wantsEngineStopped(party) {
  if (party.phase === PHASE.BOARD) return !party.pier || party.alongside;
  return party.phase === PHASE.ASHORE && party.alongside;
}

/**
 * Should the aircraft be moored to the dock (shared/mooring.js)? Whenever the engine is stopped for people stepping
 * between a deck and a float: it stays against the deck however the wind blows. Not for a skiff in open water.
 */
export function wantsMooring(party) {
  return Boolean(party.pier) && wantsEngineStopped(party);
}

/**
 * Do they wait at a deck for a float to lie against it (shared/draw-in-model.js: a line is thrown to an aircraft lying
 * a few metres off that the pilot cannot bring in)? From a deck while they board; getting out at one, once one of them
 * stands on it (nobody on the deck, nobody throws a line).
 */
export function waitsForFloat(party) {
  if (!party.pier) return false;
  if (party.phase === PHASE.BOARD) return !party.skiff;
  return party.phase === PHASE.ASHORE && lineThrower(party) !== null;
}

/**
 * Who throws a line from the deck: the first of them standing on it (down and waiting there: not still coming down to
 * it, `ready` false), or null.
 */
export function lineThrower(party) {
  for (const member of party.members) {
    if (!member.aboard && member.visible !== false && member.frame === party.dock && member.ready !== false) return member;
  }
  return null;
}

export function isBoarding(party) {
  return party.phase === PHASE.BOARD;
}

function finishBoarding(party) {
  party.phase = PHASE.ABOARD;
  party.floatUser = NOBODY;
  if (party.skiff) castOff(party.skiff, party.craft, party.side, party.cfg);
}

/** How the boarding stands (BOARDING), for the words the pilot is given. */
export function boardingStage(party) {
  if (party.phase !== PHASE.BOARD) return BOARDING.NONE;
  const skiff = party.skiff;
  if (!skiff) return BOARDING.COMING;
  if (skiff.mode === SKIFF_MODE.LINE) return BOARDING.LINE;
  if (skiff.mode === SKIFF_MODE.ALONGSIDE || skiff.mode === SKIFF_MODE.LEFT) return BOARDING.CLIMBING;
  return party.craftSlow ? BOARDING.COMING : BOARDING.TOO_FAST;
}

export function isAboard(party) {
  return party.phase === PHASE.ABOARD;
}

export function isAshore(party) {
  return party.phase === PHASE.THANKS;
}

/* ---------- the float: one at a time ---------- */

/** Takes the float for a person if nobody else is on it: -> true when it is theirs. */
export function takeFloat(party, member) {
  if (party.floatUser === NOBODY) party.floatUser = member.index;
  return party.floatUser === member.index;
}

export function leaveFloat(party, member) {
  if (party.floatUser === member.index) party.floatUser = NOBODY;
}

/** Facing the aircraft's middle from a float, in the aircraft's own axes. */
export function facingInboard(side) {
  return -side * QUARTER_TURN;
}

/**
 * Along the float to under the cabin door, up into it, and out of sight. The float is free for the next person once
 * this one is at the door (freeAtDoor: the next gets onto it further aft, out of the way) or only once they are in.
 */
function upIntoCabin(party, freeAtDoor) {
  const cfg = party.cfg;
  const side = party.side;
  return [
    path({ frame: party.craft, narrow: true, speedMs: PACE.narrowMs, points: (member, env, corners) => corners.push(side * cfg.FLOAT_X_M, cfg.DOOR_Z_M) }),
    run(member => freeAtDoor && leaveFloat(party, member)),
    act({
      move: MOVES.climbIn,
      frame: party.craft,
      to(member, env, out) {
        out.x = side * cfg.CABIN_X_M;
        out.z = cfg.DOOR_Z_M;
        out.up = cfg.CABIN_FLOOR_UP_M;
        out.yaw = facingInboard(side);
      },
    }),
    run(member => {
      member.aboard = true;
      leaveFloat(party, member);
    }),
    gone(),
  ];
}

const LOCAL = { x: 0, z: 0 };

/** The float nearer to a point of the world: +1 (at the aircraft's +x) or -1. */
function nearerFloat(party, x, z) {
  return toLocal(party.craft, x, z, LOCAL).x >= 0 ? 1 : -1;
}

/* ---------- coming aboard from the skiff ---------- */

function boardFromSkiff(party, member) {
  const cfg = party.cfg;
  const seat = skiffSeat(member.index);
  const rower = member.index === 0;
  const rowing = () => (rower && party.skiff.mode === SKIFF_MODE.ROWING && party.skiff.rowing ? DOING.ROW : DOING.SIT);
  const towardFloat = () => (party.skiff.astern ? -party.side : party.side) * QUARTER_TURN;
  const sitDown = act({
    move: MOVES.sitDown,
    frame: party.boat,
    to(m, env, out) {
      out.x = 0;
      out.z = seat.along;
      out.yaw = seat.faceAft ? Math.PI : 0;
    },
  });
  return [
    ...(member.seated ? [] : [sitDown]),
    run(m => {
      m.seated = true;
      if (everyone(party, other => other.seated)) party.skiff.mode = SKIFF_MODE.ROWING;
    }),
    // the line holds the skiff to the float however the aircraft turns and drifts: alongside, they can step across
    hold({ doing: rowing, until: m => party.skiff.mode === SKIFF_MODE.ALONGSIDE && takeFloat(party, m) }),
    act({
      move: MOVES.standUp,
      frame: party.boat,
      to(m, env, out) {
        out.x = Math.sin(towardFloat()) * SKIFF_STEP_FROM_M;
        out.z = seat.along;
        out.yaw = towardFloat();
      },
    }),
    act({
      move: MOVES.stepAcross,
      frame: party.craft,
      to(m, env, out) {
        out.x = party.side * cfg.FLOAT_X_M;
        out.z = alongFloat(party.skiff, seat.along, cfg);
        out.yaw = facingInboard(party.side);
      },
    }),
    // the last one out of the skiff lets its line go
    run(() => everyone(party, other => other.frame !== party.boat) && castOff(party.skiff, party.craft, party.side, cfg)),
    ...upIntoCabin(party, false),
  ];
}

/**
 * The aircraft has stopped for them: everybody not yet in it sets off for it, by the float on their side of it.
 * Needs the aircraft in the last stepParty's env. Should it drift out of reach (BOARD_GIVE_UP_M) they wait again.
 * journeyOf(party, member): the way aboard from a deck (default: boardFromDeck); a skiff's crew always rows over.
 */
export function startBoarding(party, journeyOf = boardFromDeck) {
  const first = party.members[0];
  party.side = party.skiff ? nearerFloat(party, first.x, first.z) : landingNow(party, party.pier).side;
  party.phase = PHASE.BOARD;
  party.alongside = false;
  party.floatUser = NOBODY;
  if (party.skiff) party.skiff.mode = SKIFF_MODE.READY;
  for (const member of party.members) {
    if (!member.aboard) setJourney(member, party.skiff ? boardFromSkiff(party, member) : journeyOf(party, member));
  }
}

/* ---------- between a float and a deck ---------- */

const CRAFT = { x: 0, z: 0, yaw: 0 };

/** Where they could step ashore right now (pier-model.js landingPlan), for the aircraft as last seen. */
export function landingNow(party, pier) {
  CRAFT.x = party.craft.x;
  CRAFT.z = party.craft.z;
  CRAFT.yaw = party.craft.yaw;
  return landingPlan(pier, CRAFT, party.landing, party.cfg);
}

/**
 * Can somebody get out onto the float now? Alongside, the aircraft slow, a float within a step of the deck. While
 * nobody is on a float they get out on the side that lies against the deck now (alongside, across the pier's end,
 * against the platform: whichever float the aircraft has come to rest with against it).
 */
export function canGetOut(party) {
  if (!party.alongside || party.craftSpeed >= party.cfg.STEP_PLANE_MAX_MS) return false;
  const landing = landingNow(party, party.pier);
  if (landing.ok && party.floatUser === NOBODY) party.side = landing.side;
  return landing.ok && landing.side === party.side;
}

const STEP = { ok: false, gapM: Infinity, x: 0, z: 0 };

/** Where somebody standing on the float would land on the deck now (pier-model.js stepOntoDeck). */
export function stepFrom(party, member) {
  return stepOntoDeck(party.pier, member.x, member.z, STEP, party.cfg);
}

/** Standing on the float where the deck was nearest: is the deck (still) within a step of here? */
export function canStepAshore(party, member) {
  return party.craftSpeed < party.cfg.STEP_PLANE_MAX_MS && stepFrom(party, member).ok;
}

/** The aircraft has moved under them: the deck is within a step somewhere else along the float now. */
export function mustMoveAlong(party, member) {
  return !stepFrom(party, member).ok;
}

/**
 * On the float with the deck out of reach from anywhere along it, for a while now (the aircraft has drifted off):
 * they climb back in rather than wait out there, and the pilot is asked to bring it alongside again.
 */
export function strandedOnFloat(party, member) {
  if (member.stageS < party.cfg.ASHORE_GIVE_UP_S || stepFrom(party, member).ok) return false;
  const landing = landingNow(party, party.pier);
  return !(landing.ok && landing.side === party.side);
}

/** Where they wait in the cabin to get out, on the side they will get out by. */
export function inCabin(party, member) {
  const cfg = party.cfg;
  rideFrame(member, party.craft, party.side * cfg.CABIN_X_M, cfg.DOOR_Z_M, facingInboard(party.side), cfg.CABIN_FLOOR_UP_M);
}

/** On the deck: a wave at the aircraft that brought them, then standing about, a wave again now and then. */
function standingAshore(member) {
  const sinceS = member.stageS + member.index * 2;
  return sinceS % (WAVE_FOR_S + WAVE_AGAIN_S) < WAVE_FOR_S ? DOING.WAVE : DOING.IDLE;
}

/**
 * How far the person who went ashore before this one is, while both walk the deck (m). Somebody who stands in their
 * place is not waited for: on a small deck (the home pontoon) that place is a step from where the next one gets out.
 */
function walkerAhead(party, member) {
  const before = party.members[member.index - 1];
  if (!before || before.frame !== party.dock || before.arrived) return Infinity;
  return Math.hypot(before.x - member.x, before.z - member.z);
}

/**
 * Where person `index` of `count` goes to stand, having stepped onto the deck at `from` (the dock's own axes): the
 * first out walks furthest, so nobody has to pass somebody already standing. Up the pier that is the place nearest
 * the shed; coming off the platform, the one furthest down the pier; on the home pontoon, the one furthest from the
 * berth.
 */
function placeAshore(party, index, count, from) {
  const furthestFirst = party.pier.standsLeadAway || isOffPlatform(party.pier, from);
  return standOnPier(furthestFirst ? count - 1 - index : index, party.pier);
}

/* ---------- coming aboard from a deck ---------- */

/** Somebody at the deck's edge is this far from where they would step down now (m): further, they walk there first. */
const OFF_LANDING_M = 0.5;

export function offLanding(party, member) {
  return Math.hypot(member.localX - party.landing.x, member.localZ - party.landing.z) > OFF_LANDING_M;
}

/**
 * From a deck: they wave until a float lies against it, walk to where it is nearest, step down onto the float and
 * climb in, one at a time. Should the aircraft drift off before the step, they wait on the deck for it again.
 */
function boardFromDeck(party, member) {
  const cfg = party.cfg;
  return [
    hold({
      doing: DOING.WAVE,
      until: m => m.stageS >= m.index * cfg.BOARD_STAGGER_S && canGetOut(party) && takeFloat(party, m),
      face: (m, env, out) => lookAtCraft(party, out),
    }),
    path({ frame: party.dock, points: (m, env, corners) => corners.push(party.landing.x, party.landing.z) }),
    hold({
      until(m) {
        m.stranded = !party.alongside;
        if (m.stranded) leaveFloat(party, m);
        return m.stranded || canGetOut(party);
      },
    }),
    again(m => m.stranded, 3),
    again(m => offLanding(party, m), 3),
    act({
      move: MOVES.stepAcross,
      frame: party.craft,
      to(m, env, out) {
        out.x = party.side * cfg.FLOAT_X_M;
        out.z = party.landing.floatZ;
        out.yaw = facingInboard(party.side);
      },
    }),
    ...upIntoCabin(party, false),
  ];
}

/* ---------- coming ashore at a dock ---------- */

/**
 * Out of the cabin and onto the deck: each in turn waits until a float lies against it, climbs down out of the door,
 * walks the float to where the deck is nearest and steps up onto it (back into the cabin should the aircraft drift
 * off). The stages end with the person standing on the deck, off the float.
 */
export function stepOffFloat(party) {
  const cfg = party.cfg;
  const spot = { x: 0, z: 0 };
  return [
    hold({ until: m => m.stageS >= m.index * cfg.ASHORE_STAGGER_S && canGetOut(party) && takeFloat(party, m) }),
    run(m => {
      inCabin(party, m);
      m.visible = true;
      m.stranded = false;
    }),
    act({
      move: MOVES.climbIn,
      backward: true,
      frame: party.craft,
      to(m, env, out) {
        out.x = party.side * cfg.FLOAT_X_M;
        out.z = cfg.DOOR_Z_M;
        out.yaw = facingInboard(party.side);
      },
    }),
    path({ frame: party.craft, narrow: true, speedMs: PACE.narrowMs, points: (m, env, corners) => corners.push(party.side * cfg.FLOAT_X_M, party.landing.floatZ) }),
    hold({
      until(m) {
        m.stranded = strandedOnFloat(party, m);
        return m.stranded || canStepAshore(party, m) || (canGetOut(party) && mustMoveAlong(party, m));
      },
    }),
    again(m => !m.stranded && mustMoveAlong(party, m), 2),
    // out of reach: back along the float, up into the cabin and off the float, then wait to get out again
    skip(m => !m.stranded, 4),
    path({ frame: party.craft, narrow: true, speedMs: PACE.narrowMs, points: (m, env, corners) => corners.push(party.side * cfg.FLOAT_X_M, cfg.DOOR_Z_M) }),
    act({
      move: MOVES.climbIn,
      frame: party.craft,
      to(m, env, out) {
        out.x = party.side * cfg.CABIN_X_M;
        out.z = cfg.DOOR_Z_M;
        out.up = cfg.CABIN_FLOOR_UP_M;
        out.yaw = facingInboard(party.side);
      },
    }),
    run(m => {
      m.visible = false;
      m.stranded = false;
      leaveFloat(party, m);
    }),
    again(() => true, 10),
    act({
      move: MOVES.stepAcross,
      frame: party.dock,
      to(m, env, out) {
        const landing = stepFrom(party, m);
        out.x = landing.x;
        out.z = landing.z;
        out.yaw = Math.atan2(out.x - pierLocal(party.pier, m.x, m.z, spot).x, out.z - spot.z);
      },
    }),
    run(m => leaveFloat(party, m)),
  ];
}

function goAshore(party, member) {
  const count = party.members.length;
  const spot = { x: 0, z: 0 };
  return [
    ...stepOffFloat(party),
    path({ frame: party.dock, ahead: m => walkerAhead(party, m), points: (m, env, corners) => deckWalk(pierLocal(party.pier, m.x, m.z, spot), placeAshore(party, m.index, count, spot), corners, party.pier) }),
    run(m => {
      m.arrived = true;
    }),
    hold({ doing: standingAshore, face: (m, env, out) => lookAtCraft(party, out) }),
  ];
}

/**
 * At a dock: they climb out where the aircraft lies, one after the other. pier: a deck (deck-model.js). They
 * wait in the cabin until the aircraft is alongside: slow, a float within a step of the deck (landingNow().ok).
 * journeyOf(party, member): their way out and on (default: onto the deck, to a place there, waving at the aircraft).
 */
export function startAshore(party, pier, waveAt, journeyOf = goAshore) {
  party.pier = pier;
  party.phase = PHASE.ASHORE;
  party.alongside = false;
  party.floatUser = NOBODY;
  setFrame(party.dock, pier.x, deckHeight(pier, waveAt), pier.z, pier.facing, 0);
  party.side = landingNow(party, pier).side;
  for (const member of party.members) {
    member.visible = false;
    member.speed = 0;
    inCabin(party, member);
    setJourney(member, journeyOf(party, member));
  }
}

/* ---------- between a deck and the float against it: how far they are, and the rest at once ---------- */

/** The ways people go between a deck and a float that lies against it. */
export const TRANSFER = Object.freeze({ NONE: null, IN: 'in', OUT: 'out' });

/**
 * Are they going between a deck and the float that lies against it now (TRANSFER)? Coming aboard from a deck (not
 * from a skiff: that is rowed), or getting out onto one. NONE with no float against the deck: they wait for it.
 */
export function deckTransfer(party) {
  if (!party.pier || !party.alongside) return TRANSFER.NONE;
  if (party.phase === PHASE.BOARD) return party.skiff ? TRANSFER.NONE : TRANSFER.IN;
  return party.phase === PHASE.ASHORE ? TRANSFER.OUT : TRANSFER.NONE;
}

/** How many of them are in the cabin (while they board). */
export function countAboard(party) {
  let count = 0;
  for (const member of party.members) if (member.aboard) count++;
  return count;
}

/** How many of them are out of the aircraft and up on the deck, or gone on from it (while they get out). */
export function countAshore(party) {
  let count = 0;
  for (const member of party.members) if (member.arrived || member.frame !== party.craft) count++;
  return count;
}

/**
 * Complete: the rest of their way between the deck and the float at once (shared/finish-model.js), the aircraft lying
 * where it lies: boarding, until the last is in; getting out, until the last stands on the deck. -> true when they
 * are (false: nothing was under way, or the float no longer lies against the deck and they wait for it).
 */
export function finishTransfer(party, env) {
  if (!deckTransfer(party)) return false;
  playToEnd(dt => stepParty(party, env, dt), () => !deckTransfer(party));
  return isAboard(party) || isAshore(party);
}
