// Passengers of a work job: people with somewhere to go, not people in trouble. Picked up at a dock they come down
// from the shore one after the other (fading in where they come into the picture), stand about on the dock, and once
// a float lies against it each walks to the edge, steps down onto the float, walks it to the cabin door and climbs
// in; the next comes to the edge while the one before climbs. Put down at a dock they climb out of the door onto the
// float, step up onto the deck and walk off up the dock toward the shore, fading out where they leave the picture.
// What they share with the survivors (the party, the float one at a time, getting out, the engine stopped while
// people step between the deck and a float, giving up when the aircraft drifts off) is people-model.js; the ways on
// the dock are route-model.js. Pure.
import { PASSENGERS } from '../config.js';
import { DOING, PACE, act, again, createFrame, gone, hold, path, rideFrame, run, setFrame, setJourney } from '../rescue/journey-model.js';
import {
  PHASE, canGetOut, comeAlongside, createParty, facingInboard, isAboard, isAshore, isBoarding, landingNow, leaveFloat, lookAtCraft, offLanding,
  placeAboard, startAshore, startBoarding, stepOffFloat, stepParty, takeFloat, wantsEngineStopped as stepping,
} from '../rescue/people-model.js';
import { deckHeight } from '../rescue/deck-model.js';
import { pierLocal } from '../rescue/pier-model.js';
import { MOVES } from '../rescue/pose-model.js';
import { clearWalk, fadeShare, shoreFrames, waitSpot, wayAshore, wayDown } from './route-model.js';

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
  party.deckY = 0;
  for (const member of party.members) {
    member.opacity = 1;
    member.order = member.index;
    member.ready = false;
    member.onCraft = false;
    member.leaving = false;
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

/** Standing on the dock waiting for the aircraft: at ease, turned toward it. */
function standingBy(party) {
  return hold({ doing: DOING.IDLE, face: (member, env, out) => lookAtCraft(party, out) });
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
      setJourney(member, [standingBy(party)]);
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
      standingBy(party),
    ]);
  }
}

/** The party already in the cabin, to be put down at a dock. */
export function seatPassengers(party) {
  placeAboard(party);
}

/* ---------- coming aboard ---------- */

/** Is everybody before this person in the queue on the aircraft (on its float or in it) already? */
function isNext(party, member) {
  for (const other of party.members) {
    if (other !== member && other.order < member.order && !other.onCraft && !other.aboard) return false;
  }
  return true;
}

/** Is nobody else on the aircraft's float or at its door now (the next steps down only onto a clear float)? */
function floatClear(party, member) {
  for (const other of party.members) {
    if (other !== member && other.onCraft && !other.aboard) return false;
  }
  return true;
}

const FROM = { x: 0, z: 0 };

/**
 * One passenger's way aboard: standing by until it is their turn and a float lies against the deck, to the edge
 * where it is nearest (round what stands on the deck), down onto the float once nobody else is on it, along it to
 * the door and up into the cabin. Should the aircraft drift off before the step they wait on the deck for it.
 */
function comeAboard(party) {
  const cfg = party.cfg;
  return [
    hold({
      doing: DOING.IDLE,
      face: (m, env, out) => lookAtCraft(party, out),
      until: m => isNext(party, m) && canGetOut(party) && takeFloat(party, m),
    }),
    path({
      frame: party.dock,
      points: (m, env, corners) => {
        const at = onDeck(party, m);
        FROM.x = at.x;
        FROM.z = at.z;
        return clearWalk(FROM, party.landing, party.pier.clutter, corners);
      },
    }),
    hold({
      until(m) {
        // out of reach, the float is nobody's: the aircraft counts as drifted off once it has come to rest
        const reach = canGetOut(party);
        if (!reach) leaveFloat(party, m);
        m.stranded = !party.alongside;
        return m.stranded || (reach && takeFloat(party, m) && floatClear(party, m));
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
    run(m => {
      m.onCraft = true;
    }),
    path({ frame: party.craft, narrow: true, speedMs: PACE.narrowMs, points: (m, env, corners) => corners.push(party.side * cfg.FLOAT_X_M, cfg.DOOR_Z_M) }),
    // at the door: the deck's edge is free for the next while this one climbs in
    run(m => leaveFloat(party, m)),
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
      m.aboard = true;
    }),
    gone(),
  ];
}

/** The queue: nearest the place where they step down first, so nobody walks past somebody still standing. */
function queueUp(party) {
  const landing = landingNow(party, party.pier);
  const waiting = party.members.filter(member => !member.aboard);
  const away = member => {
    const at = onDeck(party, member);
    return Math.hypot(at.x - landing.x, at.z - landing.z);
  };
  waiting.sort((a, b) => away(a) - away(b));
  waiting.forEach((member, order) => {
    member.order = order;
  });
}

/** The aircraft has stopped for them: they come aboard as soon as all of them are down on the dock. */
export function askAboard(party) {
  party.wantBoard = true;
}

function everyoneReady(party) {
  for (const member of party.members) if (!member.aboard && !member.ready) return false;
  return true;
}

function startComing(party) {
  const alongside = party.alongside;
  party.wantBoard = false;
  queueUp(party);
  startBoarding(party, comeAboard);
  party.alongside = alongside; // already lying against the deck: the engine stays stopped
}

/* ---------- getting out ---------- */

/**
 * One passenger's way off: out of the door onto the float once a float lies against the deck (people-model.js
 * stepOffFloat), onto the deck, and off up the dock toward the shore, fading out where it leaves the picture.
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
    ...stepOffFloat(party),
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
  startAshore(party, deck, waveAt, goAshore);
  for (const member of party.members) member.opacity = 1;
}

/* ---------- the party's time ---------- */

/** One step of the passengers' time (env as people-model.js stepParty's). */
export function stepPassengers(party, env, dt) {
  placeFrames(party, env.waveAt);
  stepParty(party, env, dt);
  if (!party.wantBoard || party.phase !== PHASE.WAIT) return;
  comeAlongside(party);
  if (everyoneReady(party)) startComing(party);
}

/**
 * Should the aircraft's engine be stopped? From the moment it lies against the deck for them (while they still come
 * down to it, so that it stays there), and while people step between the deck and a float (people-model.js).
 */
export function wantsEngineStopped(party) {
  if (party.phase === PHASE.WAIT) return party.wantBoard && party.alongside;
  return stepping(party);
}

/** Have they all gone out of the picture after getting out? */
export function allGone(party) {
  if (party.phase !== PHASE.THANKS) return false;
  for (const member of party.members) if (member.visible || member.leaving) return false;
  return true;
}

export { isAboard, isAshore, isBoarding };
