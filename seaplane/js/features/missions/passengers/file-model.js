// Passengers in single file between a dock and the cabin door. Aboard: they walk to the edge where the float lies one
// after the other, a step or so apart; each steps down onto the float as soon as the one before has gone on along it
// (or is climbing up into the door right there), walks it behind whoever is in front and climbs in as soon as the one
// before is through the door. Out: each climbs out as soon as the one before is out of the way of the door, walks the
// float behind them, steps up onto the deck once nobody stands where they would land, and walks off. Nobody passes
// anybody on a float, nobody waits for the one before to be all the way in (or ashore), and the order holds: who went
// first goes first again after an interruption. people-model.js has the party, the engine hold and the drift-off
// rule; this file writes the stages of each person's way (journey-model.js). Pure.
import { PASSENGERS } from '../config.js';
import { DOING, PACE, act, again, gone, hold, path, run, skip, toWorld } from '../rescue/journey-model.js';
import {
  canGetOut, canStepAshore, facingInboard, inCabin, lookAtCraft, mustMoveAlong, offLanding, stepFrom, strandedOnFloat,
} from '../rescue/people-model.js';
import { pierLocal } from '../rescue/pier-model.js';
import { MOVES } from '../rescue/pose-model.js';
import { walkOnDeck } from './route-model.js';

const NOBODY = -1;
const CONE = Math.cos(PASSENGERS.AHEAD_CONE_DEG * Math.PI / 180);

/* ---------- who is where ---------- */

/** A person in the picture and not yet in the cabin. */
function shows(member) {
  return member.visible && !member.aboard && member.opacity > 0.5;
}

/** Between two people's feet (m), the height between them counted: somebody up in the door is out of the way. */
export function apartM(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z, a.baseY - b.baseY);
}

/** Closer than this (m), anybody on the side a walker is heading to counts as in front of them (two converging). */
const SIDE_M = 1.1;

/** Is `other` in front of `member`: within the cone of the way they face, or close by on that side? */
function inFront(member, other) {
  const dx = other.x - member.x;
  const dz = other.z - member.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return true;
  const facing = (dx * Math.sin(member.yaw) + dz * Math.cos(member.yaw)) / d;
  return facing >= CONE || (d < SIDE_M && facing > 0);
}

const goesBefore = (member, other) => other.order < member.order;
const anybody = () => true;

/**
 * How far the nearest person in front of `member` is (m, apartM), of those `counts(member, other)` lets count: a walker
 * slows behind them and waits a step back (journey-model.js path's ahead). Infinity: nobody.
 */
export function fileAhead(party, member, counts) {
  let nearest = Infinity;
  for (const other of party.members) {
    if (other === member || !shows(other) || !counts(member, other) || !inFront(member, other)) continue;
    nearest = Math.min(nearest, apartM(member, other));
  }
  return nearest;
}

/** How far through their climb at the door somebody is (0..1; 0 when not climbing). */
export function climbShare(member) {
  return member.climbing ? Math.min(1, member.stageS / PASSENGERS.CLIMB_S) : 0;
}

/**
 * The float is somebody's while anyone is on the aircraft and not yet in (people-model.js keeps the aircraft
 * alongside and its engine stopped while it is): who, or NOBODY. Nobody left out there, the way back is over.
 */
export function refreshFloat(party) {
  let user = NOBODY;
  for (const member of party.members) {
    if (member.onCraft && !member.aboard && member.visible) {
      user = member.index;
      break;
    }
  }
  party.floatUser = user;
  if (user === NOBODY) party.outStranded = false;
}

function claimFloat(party, member) {
  if (party.floatUser === NOBODY) party.floatUser = member.index;
}

const SPOT = { x: 0, z: 0 };

/** Is the door free: whoever climbs there (in or out) is far enough through? */
export function doorFree(party, member) {
  for (const other of party.members) {
    if (other !== member && other.climbing && climbShare(other) < PASSENGERS.DOOR_FREE_SHARE) return false;
  }
  return true;
}

/* ---------- aboard ---------- */

/** Is everybody before this person in the file on the aircraft or in it? */
function myTurnAboard(party, member) {
  for (const other of party.members) {
    if (other !== member && other.order < member.order && !other.onCraft && !other.aboard) return false;
  }
  return true;
}

/**
 * Is the float clear where they would step down: nobody on it within FLOAT_CLEAR_M of the spot, but for somebody
 * already on their way up into the door there?
 */
export function floatSpotClear(party, member) {
  toWorld(party.craft, party.side * party.cfg.FLOAT_X_M, party.landing.floatZ, SPOT);
  for (const other of party.members) {
    if (other === member || !other.onCraft || other.aboard) continue;
    if (other.climbing && climbShare(other) >= PASSENGERS.STEP_AFTER_SHARE) continue;
    if (Math.hypot(other.x - SPOT.x, other.z - SPOT.z) < PASSENGERS.FLOAT_CLEAR_M) return false;
  }
  return true;
}

/** Up into the cabin at the door: the climb, then out of sight. */
function climbIn(party) {
  const cfg = party.cfg;
  return [
    run(m => {
      m.climbing = true;
    }),
    act({
      move: MOVES.climbIn,
      seconds: PASSENGERS.CLIMB_S,
      frame: party.craft,
      to(m, env, out) {
        out.x = party.side * cfg.CABIN_X_M;
        out.z = cfg.DOOR_Z_M;
        out.up = cfg.CABIN_FLOOR_UP_M;
        out.yaw = facingInboard(party.side);
      },
    }),
    run(m => {
      m.climbing = false;
    }),
  ];
}

/**
 * One passenger's way aboard, in the file: once a float lies against the deck, to the edge where it is nearest
 * behind whoever goes before them (round what stands on the deck); down onto the float as soon as it is their turn
 * and nobody stands on it there; along it behind whoever is in front, and up into the door as soon as it is free.
 * Should the aircraft drift off before the step they wait on the deck for it.
 */
export function comeAboard(party) {
  const cfg = party.cfg;
  const from = { x: 0, z: 0 };
  return [
    hold({ doing: DOING.IDLE, face: (m, env, out) => lookAtCraft(party, out), until: () => canGetOut(party) }),
    path({
      frame: party.dock,
      ahead: m => fileAhead(party, m, goesBefore),
      points: (m, env, corners) => {
        pierLocal(party.pier, m.x, m.z, from);
        return walkOnDeck(party.pier, from, party.landing, corners);
      },
    }),
    hold({
      face: (m, env, out) => lookAtCraft(party, out),
      until(m) {
        m.stranded = !party.alongside;
        return m.stranded || (canGetOut(party) && myTurnAboard(party, m) && floatSpotClear(party, m));
      },
    }),
    again(m => m.stranded, 3),
    again(m => offLanding(party, m), 3),
    run(m => {
      m.onCraft = true;
      claimFloat(party, m);
    }),
    act({
      move: MOVES.stepAcross,
      seconds: PASSENGERS.STEP_S,
      frame: party.craft,
      to(m, env, out) {
        out.x = party.side * cfg.FLOAT_X_M;
        out.z = party.landing.floatZ;
        out.yaw = facingInboard(party.side);
      },
    }),
    path({
      frame: party.craft,
      narrow: true,
      speedMs: PACE.narrowMs,
      ahead: m => fileAhead(party, m, anybody),
      points: (m, env, corners) => corners.push(party.side * cfg.FLOAT_X_M, cfg.DOOR_Z_M),
    }),
    hold({ until: m => doorFree(party, m) }),
    ...climbIn(party),
    run(m => {
      m.aboard = true;
    }),
    gone(),
  ];
}

/* ---------- out ---------- */

/** The one who gets out just before this one, or null. */
function before(party, member) {
  for (const other of party.members) if (other.order === member.order - 1) return other;
  return null;
}

/**
 * May this person begin to climb out now? A float against the deck, nobody on their way back in, and the one before
 * them out of the door and out of its way: stepping up onto the deck, walked on along the float, ashore.
 */
export function mayComeOut(party, member) {
  if (party.outStranded || !canGetOut(party)) return false;
  const first = before(party, member);
  if (!first || first.arrived) return true;
  if (!first.outOfDoor) return false;
  if (first.stepping || !first.onCraft) return true;
  toWorld(party.craft, party.side * party.cfg.FLOAT_X_M, party.cfg.DOOR_Z_M, SPOT);
  return Math.hypot(first.x - SPOT.x, first.z - SPOT.z) >= PASSENGERS.FLOAT_CLEAR_M;
}

/** Is the deck clear where somebody on the float would step up onto it: nobody stepping up, nobody on it near? */
export function deckSpotClear(party, member) {
  const onto = stepFrom(party, member);
  toWorld(party.dock, onto.x, onto.z, SPOT);
  for (const other of party.members) {
    if (other === member || !other.visible || other.aboard || (other.onCraft && !other.stepping)) continue;
    if (other.stepping) return false;
    if (Math.hypot(other.x - SPOT.x, other.z - SPOT.z) < PASSENGERS.DECK_CLEAR_M) return false;
  }
  return true;
}

/** Back along the float to the door and up into the cabin, out of sight, to wait there to get out again. */
function backIn(party) {
  const cfg = party.cfg;
  return [
    path({
      frame: party.craft,
      narrow: true,
      speedMs: PACE.narrowMs,
      ahead: m => fileAhead(party, m, anybody),
      points: (m, env, corners) => corners.push(party.side * cfg.FLOAT_X_M, cfg.DOOR_Z_M),
    }),
    hold({ until: m => doorFree(party, m) }),
    run(m => {
      m.backIn = true;
    }),
    ...climbIn(party),
    run(m => {
      m.visible = false;
      m.stranded = false;
      m.backIn = false;
      m.onCraft = false;
      m.outOfDoor = false;
    }),
  ];
}

/**
 * One passenger's way out of the cabin onto the deck, in the file: out of the door as soon as it is their turn (the
 * one before out of the way), along the float behind whoever is in front to where the deck is nearest, and up onto it
 * once nobody stands where they would land. Should the aircraft drift off with them out on the float, everybody out
 * there goes back in, nearest the door first, and they come out again in the same order. The stages end with the
 * person standing on the deck.
 */
export function comeOut(party) {
  const cfg = party.cfg;
  const back = backIn(party);
  const spot = { x: 0, z: 0 };
  return [
    hold({ until: m => mayComeOut(party, m) }),
    run(m => {
      inCabin(party, m);
      m.visible = true;
      m.stranded = false;
      m.onCraft = true;
      m.outOfDoor = false;
      m.climbing = true;
      claimFloat(party, m);
    }),
    act({
      move: MOVES.climbIn,
      backward: true,
      seconds: PASSENGERS.CLIMB_S,
      frame: party.craft,
      to(m, env, out) {
        out.x = party.side * cfg.FLOAT_X_M;
        out.z = cfg.DOOR_Z_M;
        out.yaw = facingInboard(party.side);
      },
    }),
    run(m => {
      m.climbing = false;
      m.outOfDoor = true;
    }),
    path({
      frame: party.craft,
      narrow: true,
      speedMs: PACE.narrowMs,
      ahead: m => fileAhead(party, m, goesBefore),
      abort: () => party.outStranded,
      points: (m, env, corners) => corners.push(party.side * cfg.FLOAT_X_M, party.landing.floatZ),
    }),
    hold({
      until(m) {
        m.stranded = party.outStranded || strandedOnFloat(party, m);
        if (m.stranded) party.outStranded = true;
        return m.stranded || (canStepAshore(party, m) && deckSpotClear(party, m)) || (canGetOut(party) && mustMoveAlong(party, m));
      },
    }),
    again(m => !m.stranded && mustMoveAlong(party, m), 2),
    skip(m => !m.stranded, back.length + 1),
    ...back,
    again(() => true, back.length + 8),
    run(m => {
      m.stepping = true;
    }),
    act({
      move: MOVES.stepAcross,
      seconds: PASSENGERS.STEP_S,
      frame: party.dock,
      to(m, env, out) {
        const onto = stepFrom(party, m);
        out.x = onto.x;
        out.z = onto.z;
        out.yaw = Math.atan2(out.x - pierLocal(party.pier, m.x, m.z, spot).x, out.z - spot.z);
      },
    }),
    run(m => {
      m.stepping = false;
      m.onCraft = false;
    }),
  ];
}

/** Ready for a way in or out: nobody on the aircraft, nobody climbing. */
export function resetFile(member) {
  member.onCraft = false;
  member.climbing = false;
  member.outOfDoor = false;
  member.stepping = false;
  member.backIn = false;
}
