// Passengers of a work job: people with somewhere to go, not people in trouble. Picked up at a dock they come down
// from the shore one after the other (fading in where they come into the picture), stand about on the dock, and once
// a float lies against it they come aboard in single file (file-model.js), those still coming down joining the end
// of it. Put down at a dock they climb out of the door one after the other, step up onto the deck and walk off up the
// dock toward the shore, fading out where they leave the picture. What they share with the survivors (the party,
// getting out, the engine stopped while people step between the deck and a float, giving up when the aircraft drifts
// off) is people-model.js; the ways on the dock are route-model.js. Pure.
import { PASSENGERS } from '../config.js';
import { DOING, createFrame, gone, hold, path, rideFrame, run, setFrame, setJourney } from '../rescue/journey-model.js';
import {
  PHASE, TRANSFER, comeAlongside, countAboard, countAshore, createParty, deckTransfer, isAboard, isAshore, isBoarding, landingNow,
  lineThrower, lookAtCraft, placeAboard, startAshore, stepParty, wantsEngineStopped as stepping,
} from '../rescue/people-model.js';
import { playToEnd } from '../shared/finish-model.js';
import { deckHeight } from '../rescue/deck-model.js';
import { pierLocal } from '../rescue/pier-model.js';
import { comeAboard, comeOut, refreshFloat, resetFile } from './file-model.js';
import { fadeShare, shoreFrames, waitSpot, wayAshore, wayDown } from './route-model.js';

/** Each next passenger comes into the picture this long after the one before (s). */
export const ARRIVE_GAP_S = PASSENGERS.ARRIVE_GAP_S;
/** The figures are drawn a little larger than life, as the survivors are (rescue config PEOPLE_SCALE). */
const NOBODY_AHEAD = Infinity;

/**
 * createPassengers({ count, rand, scale }) -> a party (people-model.js) of calm people with, for each person, how much
 * of them shows (opacity, 0..1: they fade in and out at the edge of the picture) and their place in the queue
 * (order), and the frames of the way to the shore (ramp, shore: the home dock's gangway and pier).
 */
export function createPassengers(options) {
  const party = createParty({ count: options.count, rand: options.rand, scale: options.scale, calm: true, cfg: options.cfg });
  party.ramp = createFrame();
  party.shore = createFrame();
  party.wantBoard = false;
  party.queued = false;
  party.outStranded = false;
  party.waitAgain = member => waitAgain(party, member);
  party.deckY = 0;
  for (const member of party.members) {
    member.opacity = 1;
    member.order = member.index;
    member.ready = false;
    member.leaving = false;
    resetFile(member);
  }
  return party;
}

/* ---------- the frames people walk ---------- */

/** The frame a leg of a way is walked on. */
function frameOf(party, id) {
  if (id === 'ramp') return party.ramp;
  if (id === 'pier') return party.shore;
  return party.dock;
}

/** A frame of the way to the shore where the deck has it: its origin and direction from the deck's, its height. */
function placeShoreFrame(party, spec) {
  const deck = party.pier;
  const cos = Math.cos(deck.facing);
  const sin = Math.sin(deck.facing);
  const x = deck.x + spec.x * cos + spec.z * sin;
  const z = deck.z - spec.x * sin + spec.z * cos;
  const y = spec.y === null ? party.deckY : spec.y;
  const slope = spec.runM > 0 ? (spec.topY - y) / spec.runM : 0;
  setFrame(frameOf(party, spec.id), x, y, z, deck.facing + spec.turn, slope);
}

/** The deck and the way to the shore where they are now (a floating pontoon rides the waves). */
function placeFrames(party, waveAt) {
  const deck = party.pier;
  if (!deck) return;
  party.deckY = deckHeight(deck, waveAt);
  setFrame(party.dock, deck.x, party.deckY, deck.z, deck.facing, 0);
  for (const spec of shoreFrames(deck)) placeShoreFrame(party, spec);
}

/* ---------- walking the way to and from the shore ---------- */

/** How far the person before this one is while both are on the way (m), else nobody. */
function walkerAhead(party, member, onTheWay) {
  const before = party.members[member.index - 1];
  if (!before || !before.visible || !onTheWay(before)) return NOBODY_AHEAD;
  return Math.hypot(before.x - member.x, before.z - member.z);
}

/** A leg that fades the walker in over its first FADE_M, or out over its last (route-model.js fadeShare). */
function fading(stage, fadingIn, end) {
  const from = { x: 0, z: 0 };
  return {
    enter(member, env) {
      stage.enter(member, env);
      from.x = member.localX;
      from.z = member.localZ;
    },
    step(member, env, dt) {
      const done = stage.step(member, env, dt);
      const doneM = Math.hypot(member.localX - from.x, member.localZ - from.z);
      const leftM = Math.hypot(member.localX - end.x, member.localZ - end.z);
      member.opacity = fadeShare(fadingIn, leftM, doneM);
      return done;
    },
  };
}

/**
 * The legs of a way as journey stages: a path on each leg's frame (cornersOf(member, leg index) gives the corners),
 * the fading one faded. ahead: walkerAhead's test of who is on the same way.
 */
function walkLegs(party, legs, fadingIn, cornersOf, onTheWay) {
  return legs.map((leg, index) => {
    const stage = path({
      frame: frameOf(party, leg.frame),
      ahead: member => walkerAhead(party, member, onTheWay),
      points: (member, env, corners) => {
        for (const value of cornersOf(member, index)) corners.push(value);
      },
    });
    if (!leg.fade) return stage;
    const end = fadingIn ? { x: 0, z: 0 } : { x: leg.corners[leg.corners.length - 2], z: leg.corners[leg.corners.length - 1] };
    return fading(stage, fadingIn, end);
  });
}

const LOCAL = { x: 0, z: 0 };

/** Where somebody on the deck is, in its axes. */
function onDeck(party, member) {
  return pierLocal(party.pier, member.x, member.z, LOCAL);
}

/**
 * On a dock with the aircraft not yet there for them: they come down from the shore one after the other, fading
 * in where they come into the picture, each to a place of their own (route-model.js waitSpot), and stand there.
 * deck: deck-model.js. A deck with no way to the shore has them standing in their places from the start.
 */
export function arriveOnDeck(party, deck, waveAt) {
  party.pier = deck;
  party.phase = PHASE.WAIT;
  placeFrames(party, waveAt);
  for (const member of party.members) {
    const spot = waitSpot(deck, member.index);
    const way = wayDown(deck, spot);
    if (!way) {
      rideFrame(member, party.dock, spot.x, spot.z, Math.PI, 0);
      member.ready = true;
      setJourney(member, waitToBoard(party));
      continue;
    }
    rideFrame(member, frameOf(party, way.start.frame), way.start.x, way.start.z, Math.PI, 0);
    member.visible = false;
    member.opacity = 0;
    const comingDown = other => other.visible && !other.ready;
    setJourney(member, [
      hold({ until: m => m.stageS >= m.index * ARRIVE_GAP_S }),
      run(m => {
        m.visible = true;
      }),
      ...walkLegs(party, way.legs, true, (m, index) => way.legs[index].corners, comingDown),
      run(m => {
        m.ready = true;
        m.opacity = 1;
      }),
      ...waitToBoard(party),
    ]);
  }
}

/** The party already in the cabin, to be put down at a dock. */
export function seatPassengers(party) {
  placeAboard(party);
}

/* ---------- coming aboard ---------- */

/**
 * The file: those down on the dock nearest the place where they step down first, so nobody walks past somebody still
 * standing; those still coming down after them, in the order they come. Made once: after an interruption (the
 * aircraft drifted off) the same order holds.
 */
function queueUp(party) {
  if (party.queued) return;
  party.queued = true;
  const landing = landingNow(party, party.pier);
  const away = member => {
    const at = onDeck(party, member);
    return Math.hypot(at.x - landing.x, at.z - landing.z);
  };
  const down = party.members.filter(member => !member.aboard && member.ready).sort((a, b) => away(a) - away(b));
  const coming = party.members.filter(member => !member.aboard && !member.ready);
  down.concat(coming).forEach((member, order) => {
    member.order = order;
  });
}

/** The aircraft has stopped for them: they come aboard, those still coming down from the shore after the others. */
export function askAboard(party) {
  party.wantBoard = true;
}

function someoneReady(party) {
  for (const member of party.members) if (!member.aboard && member.ready) return true;
  return false;
}

/** A stage that gives the person their way aboard (journey-model.js: the new journey begins with the next step). */
function joinFile(party) {
  return {
    step(member) {
      setJourney(member, comeAboard(party));
      return false;
    },
  };
}

/** Down on the dock: they stand about until the boarding begins, then take their place in the file. */
function waitToBoard(party) {
  return [
    hold({ doing: DOING.IDLE, face: (member, env, out) => lookAtCraft(party, out), until: () => party.phase === PHASE.BOARD }),
    joinFile(party),
  ];
}

/** After a drift-off: those down wait where they stand; those still coming down come on down. */
function waitAgain(party, member) {
  return member.ready ? waitToBoard(party) : null;
}

function startComing(party) {
  const alongside = party.alongside;
  party.wantBoard = false;
  queueUp(party);
  party.side = landingNow(party, party.pier).side;
  party.phase = PHASE.BOARD;
  party.floatUser = -1;
  for (const member of party.members) {
    if (member.aboard || !member.ready) continue;
    resetFile(member);
    setJourney(member, comeAboard(party));
  }
  party.alongside = alongside; // already lying against the deck: the engine stays stopped
}

/* ---------- getting out ---------- */

/**
 * One passenger's way off: out of the door onto the float in their turn once a float lies against the deck
 * (file-model.js comeOut), onto the deck, and off up the dock toward the shore, fading out where it leaves the picture.
 */
function goAshore(party) {
  const deck = party.pier;
  const legs = wayAshore(deck, { x: 0, z: 0 });
  const onTheWay = other => other.leaving;
  const cornersOf = (member, index) => {
    const at = onDeck(party, member);
    return wayAshore(deck, at)[index].corners;
  };
  return [
    ...comeOut(party),
    run(m => {
      m.arrived = true;
      m.leaving = true;
    }),
    ...walkLegs(party, legs, false, cornersOf, onTheWay),
    run(m => {
      m.opacity = 0;
      m.leaving = false;
    }),
    gone(),
  ];
}

/** At a dock (deck-model.js): they get out where the aircraft lies, once a float lies against the deck, and go. */
export function putAshore(party, deck, waveAt) {
  party.pier = deck;
  placeFrames(party, waveAt);
  party.outStranded = false;
  for (const member of party.members) {
    member.order = member.index;
    resetFile(member);
  }
  startAshore(party, deck, waveAt, goAshore);
  for (const member of party.members) {
    member.opacity = 1;
    member.aboard = false; // in the cabin still, but on their way out: the file counts them
  }
}

/* ---------- the party's time ---------- */

/** One step of the passengers' time (env as people-model.js stepParty's). */
export function stepPassengers(party, env, dt) {
  placeFrames(party, env.waveAt);
  if (party.phase === PHASE.BOARD || party.phase === PHASE.ASHORE) refreshFloat(party);
  stepParty(party, env, dt);
  if (!party.wantBoard || party.phase !== PHASE.WAIT) return;
  comeAlongside(party);
  if (someoneReady(party)) startComing(party);
}

/**
 * Should the aircraft's engine be stopped? From the moment it lies against the deck for them (while they still come
 * down to it, so that it stays there), and while people step between the deck and a float (people-model.js).
 */
export function wantsEngineStopped(party) {
  if (party.phase === PHASE.WAIT) return party.wantBoard && party.alongside;
  return stepping(party);
}

/** Should the aircraft be moored to the dock (shared/mooring.js)? While its engine is stopped for them. */
export function wantsMooring(party) {
  return Boolean(party.pier) && wantsEngineStopped(party);
}

/**
 * Do they wait at the deck for a float (shared/draw-in-model.js)? Asked aboard (the pilot has stopped for them) and
 * while they board; getting out, once one of them stands on the deck (people-model.js lineThrower).
 */
export function waitsForFloat(party) {
  if (!party.pier) return false;
  if (party.phase === PHASE.WAIT) return Boolean(party.wantBoard);
  if (party.phase === PHASE.BOARD) return true;
  return party.phase === PHASE.ASHORE && lineThrower(party) !== null;
}

/** Have they all gone out of the picture after getting out? */
export function allGone(party) {
  if (party.phase !== PHASE.THANKS) return false;
  for (const member of party.members) if (member.visible || member.leaving) return false;
  return true;
}

/* ---------- on and off, for the pilot: how far they are, and the rest at once ---------- */

/**
 * Are they coming aboard or getting out at the dock a float lies against now (people-model.js TRANSFER)? Coming
 * aboard from the moment the aircraft lies there for them, those still on their way down from the shore too.
 */
export function passengerTransfer(party) {
  if (party.phase !== PHASE.WAIT) return deckTransfer(party);
  return party.pier && party.wantBoard && party.alongside ? TRANSFER.IN : TRANSFER.NONE;
}

/** How many have made it: in the cabin while they board, up on the deck (or gone on from it) while they get out. */
export function passengersMoved(party) {
  return party.phase === PHASE.ASHORE || party.phase === PHASE.THANKS ? countAshore(party) : countAboard(party);
}

/** Getting out and not yet all gone: on the float, on the deck, or walking off up the dock. */
function leavingStill(party) {
  return (party.phase === PHASE.ASHORE && party.alongside) || (party.phase === PHASE.THANKS && !allGone(party));
}

/**
 * Complete: the rest at once (shared/finish-model.js), the aircraft lying where it lies. Coming aboard: until the
 * last is in. Getting out: until the last has stepped up, walked off up the dock and gone out of the picture. -> true
 * when that is so (false: nothing was under way, or the float no longer lies against the deck and they wait for it).
 */
export function finishPassengers(party, env) {
  const kind = passengerTransfer(party);
  if (!kind) return false;
  const underWay = kind === TRANSFER.IN ? () => passengerTransfer(party) === TRANSFER.IN : () => leavingStill(party);
  playToEnd(dt => stepPassengers(party, env, dt), () => !underWay());
  return kind === TRANSFER.IN ? isAboard(party) : allGone(party);
}

export { isAboard, isAshore, isBoarding };
