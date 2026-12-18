// Two dock hands who load a job's freight into the aircraft or take it out, piece by piece, the way it is done at a
// floatplane dock. The load stands stacked on a pallet on the deck (stack-model.js). Loading: the deck hand lifts
// the top piece off the stack, carries it to the edge where a float lies against the deck and hands it down to the
// float hand, who has stepped down onto the float; he takes it along the float to the cabin door and puts it in.
// Unloading is the same backward: out of the door, along the float, up to the deck hand, carried to the pallet and
// set down on the stack. They work only while a float lies within a step of the deck (pier-model.js), as the
// survivors board (people-model.js), and one at a time on the float. A float hand left out there with the deck out
// of reach waits for the pilot to bring the aircraft back (the mechanic's rule, mechanic-model.js). Each piece is
// always somewhere: on its place in the stack, in somebody's hands, between two pairs of hands, going through the
// door, or in the cabin (pieceAt says where in the world). Pure: nothing is allocated once a crew is made.
import { RESCUE } from '../config.js';
import { deckHeight } from '../rescue/deck-model.js';
import { DOING, PACE, act, hold, path, rideFrame, run, setFrame, setJourney, toLocal, toWorld } from '../rescue/journey-model.js';
import {
  PHASE, canGetOut, canStepAshore, createParty, facingInboard, landingNow, leaveFloat, lookAtCraft, offLanding, stepFrom, stepParty,
  takeFloat,
} from '../rescue/people-model.js';
import { deckWalk, pierLocal } from '../rescue/pier-model.js';
import { MOVES, mixPose, copyPose } from '../rescue/pose-model.js';
import { handsOf, liftDepthFor, liftReach, reachShareFor, writeArms, writeCarry, writeLift, REACH } from './carry-pose-model.js';
import { PALLET, liftSpot, palletClutter, palletSize, palletSpot, palletToDeck, restSpot, stackSlots } from './stack-model.js';

export const CREW = Object.freeze({
  /** a lift off the stack, and setting a piece down on it (s) */
  LIFT_S: 1.5,
  /** handing a piece from one pair of hands to the other (s) */
  PASS_S: 0.9,
  /** putting a piece in at the cabin door, or taking one out (s) */
  DOOR_S: 1.3,
  /** the arms come up to a piece, or go back down, over this long (s) */
  ARMS_S: 0.35,
  /** the two hands are at most this far apart for a piece to go from one to the other (m, their middles) */
  PASS_REACH_M: 2.1,
  /** the float hand stands this far toward the deck from the float's middle line while a piece is handed across (m) */
  FLOAT_LEAN_M: 0.18,
  /** the deck hand hands a piece down standing this far in from the deck's edge (m; where people step up is 0.4) */
  EDGE_IN_M: 0.28,
  /** on the float with the deck out of reach for this long (s), the engine is given back for the pilot to bring it in */
  WAIT_S: 4,
  /** inside the cabin a piece is put down this far in from the float's middle line (m, toward the aircraft's middle) */
  CABIN_IN_M: 1.0,
  /** the figures are drawn this much larger than life (as the survivors are) */
  SCALE: RESCUE.PEOPLE_SCALE,
});

/** Load or unload. */
export const MODE = Object.freeze({ LOAD: 'load', UNLOAD: 'unload' });

/** Where a piece is. */
export const PIECE = Object.freeze({
  /** on its place in the stack on the pallet */
  STACK: 'stack',
  /** coming off its place into the hands of `holder` (a lift), or going from them onto it (set down) */
  LIFT: 'lift',
  SET: 'set',
  /** in the hands of `holder` */
  HELD: 'held',
  /** going from the hands of `from` to those of `holder` */
  PASS: 'pass',
  /** going in at the cabin door from the hands of `holder` (load), or coming out of it into them (unload) */
  DOOR: 'door',
  /** in the cabin, out of sight */
  ABOARD: 'aboard',
});

/** What a hand is about, for the pose written over their walking and standing. */
const TASK = Object.freeze({ NONE: 0, LIFT: 1, SET: 2, GIVE: 3, TAKE: 4, DOOR: 5 });

/** The deck hand is member 0, the float hand member 1. */
const DECK_HAND = 0;
const FLOAT_HAND = 1;
const NOBODY = -1;

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function smooth(t) {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function approach(value, goal, step) {
  return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step);
}

/**
 * createCrew({ count, kinds, mode, deck, rand, waveAt }) -> the crew: party (people-model.js, two members, phase
 * WORK), mode, the pallet (spot on the deck, the pieces' places: stack-model.js), pieces [{ slot, state, holder,
 * from, t }], started (the pilot has asked for the work: load at once, unload on UNLOAD), moved (pieces in the cabin
 * when loading, on the stack when unloading), stuck (the float hand waits out there for the deck), done.
 * kinds: the kinds of piece in turn (stack-model.js PIECES). deck: a deck of deck-model.js.
 */
export function createCrew(options) {
  const party = createParty({ count: 2, rand: options.rand, scale: CREW.SCALE, cfg: options.cfg || RESCUE });
  party.phase = PHASE.WORK;
  const slots = stackSlots(options.count, options.kinds);
  const loading = options.mode === MODE.LOAD;
  const crew = {
    party,
    mode: options.mode,
    spot: palletSpot(options.deck),
    size: palletSize(options.count, options.kinds),
    slots,
    pieces: slots.map((slot, index) => ({ index, slot, state: loading ? PIECE.STACK : PIECE.ABOARD, holder: NOBODY, from: NOBODY, t: 0 })),
    started: false,
    moved: 0,
    stuck: false,
    done: false,
  };
  for (const member of party.members) {
    member.task = TASK.NONE;
    member.holding = NOBODY;
    member.ready = false;
    member.carryShare = 0;
    member.reachShare = 0;
    member.liftHeightM = 0;
    member.misplaced = false;
  }
  placeCrew(crew, options.deck, options.waveAt);
  return crew;
}

/** The crew on its deck: the deck hand by the pallet, the float hand by the water; each on their journey. */
function placeCrew(crew, deck, waveAt) {
  const party = crew.party;
  // the deck with the pallet on it: the hands' walks between the head and a cabin dock's walk go round it
  party.pier = Object.assign({}, deck, { clutter: (deck.clutter || []).concat(palletClutter(crew.spot, crew.size)) });
  setFrame(party.dock, deck.x, deckHeight(deck, waveAt), deck.z, deck.facing, 0);
  const [deckHand, floatHand] = party.members;
  const rest = restSpot(deck, DECK_HAND);
  rideFrame(deckHand, party.dock, rest.x, rest.z, Math.PI, 0);
  const wait = restSpot(deck, FLOAT_HAND);
  rideFrame(floatHand, party.dock, wait.x, wait.z, Math.PI, 0);
  const loading = crew.mode === MODE.LOAD;
  setJourney(deckHand, loading ? deckHandLoading(crew) : deckHandUnloading(crew));
  setJourney(floatHand, loading ? floatHandLoading(crew) : floatHandUnloading(crew));
}

/** The pilot asks for the work: loading goes on whenever a float lies against the deck; unloading begins. */
export function startCrew(crew) {
  crew.started = true;
}

/* ---------- counting ---------- */

/** Pieces still to go: on the stack or being lifted (load), in the cabin (unload). */
function piecesLeft(crew, state) {
  let left = 0;
  for (const piece of crew.pieces) if (piece.state === state) left++;
  return left;
}

/** Pieces not yet where the work takes them (in the cabin when loading, on the stack when unloading). */
export function piecesToGo(crew) {
  return crew.pieces.length - crew.moved;
}

/* ---------- places ---------- */

const SPOT = { x: 0, z: 0, yaw: 0 };
const LOCAL = { x: 0, z: 0 };

function landing(crew) {
  return landingNow(crew.party, crew.party.pier);
}

/** The deck hand's place at the edge, in the deck's axes: where people step up, a little nearer the edge. */
function edgeSpot(crew, out) {
  const party = crew.party;
  const plan = landing(crew);
  // from the landing (0.4 in from the edge) toward the float's spot by the difference
  toWorld(party.craft, party.side * party.cfg.FLOAT_X_M, plan.floatZ, SPOT);
  pierLocal(party.pier, SPOT.x, SPOT.z, LOCAL);
  const dx = LOCAL.x - plan.x;
  const dz = LOCAL.z - plan.z;
  const away = Math.hypot(dx, dz) || 1;
  const nearer = Math.min(0.4 - CREW.EDGE_IN_M, away);
  out.x = plan.x + (dx / away) * nearer;
  out.z = plan.z + (dz / away) * nearer;
  return out;
}

/** Where on the float the float hand stands to take a piece from the deck (or hand one up): opposite the deck hand. */
function floatSpotZ(crew) {
  return landing(crew).floatZ;
}

/** The float hand's place on the float, in the aircraft's axes: a little toward the deck from the middle line. */
function floatSpotX(crew, toDeck) {
  const party = crew.party;
  return party.side * (party.cfg.FLOAT_X_M + (toDeck ? CREW.FLOAT_LEAN_M : 0));
}

/** The slot's lift spot: where to stand (deck axes) and how deep to go for it. */
function liftAt(crew, slot, out) {
  const heightM = PALLET.heightM + slot.y + slot.heightM / 2;
  const depth = liftDepthFor(heightM, CREW.SCALE);
  liftSpot(crew.spot, slot, liftReach(depth, CREW.SCALE), out);
  return out;
}

function deckPath(crew, target) {
  const party = crew.party;
  const goal = { x: 0, z: 0 };
  const from = { x: 0, z: 0 };
  return path({
    frame: party.dock,
    points(member, env, corners) {
      target(member, goal);
      deckWalk(pierLocal(party.pier, member.x, member.z, from), goal, corners, party.pier);
    },
  });
}

function floatPath(crew, zM, toDeck) {
  const party = crew.party;
  return path({
    frame: party.craft,
    narrow: true,
    speedMs: PACE.narrowMs,
    points: (member, env, corners) => corners.push(floatSpotX(crew, toDeck), zM(member)),
  });
}

/** A hold that turns toward a point (world) given by face(member, out) -> true. */
function standFacing(face, until, doing) {
  return hold({ doing: doing || DOING.IDLE, face, until });
}

function faceCraft(crew) {
  return (member, env, out) => lookAtCraft(crew.party, out);
}

function faceMember(crew, index) {
  return (member, env, out) => {
    const other = crew.party.members[index];
    out.x = other.x;
    out.z = other.z;
    return true;
  };
}

function faceInboard(crew) {
  return (member, env, out) => {
    toWorld(crew.party.craft, 0, member.localZ, out);
    return true;
  };
}

function faceSlot(crew, slotOf) {
  return (member, env, out) => {
    const slot = crew.slots[slotOf(member)];
    palletToDeck(crew.spot, slot.x, slot.z, LOCAL);
    toWorld(crew.party.dock, LOCAL.x, LOCAL.z, out);
    return true;
  };
}

/* ---------- the pieces change hands ---------- */

/** Starts a timed piece of work: member.task for the pose, the piece's state with it. */
function begin(member, task, piece, state) {
  member.task = task;
  if (piece) {
    piece.state = state;
    piece.holder = member.index;
    piece.t = 0;
  }
}

/** The topmost piece on the stack (load), or NOBODY. */
function topOfStack(crew) {
  for (let i = crew.pieces.length - 1; i >= 0; i--) if (crew.pieces[i].state === PIECE.STACK) return i;
  return NOBODY;
}

/** The next piece to come out of the cabin (unload, the bottom of the stack first), or NOBODY. */
function nextAboard(crew) {
  for (const piece of crew.pieces) if (piece.state === PIECE.ABOARD) return piece.index;
  return NOBODY;
}

/** Can a piece go from `giver` to `taker` now: both in their places, near enough, the float against the deck? */
function canPass(crew, giver, taker) {
  if (!taker.ready || taker.holding !== NOBODY || giver.holding === NOBODY) return false;
  if (!crew.party.alongside) return false;
  return Math.hypot(giver.x - taker.x, giver.z - taker.z) <= CREW.PASS_REACH_M;
}

/** Hands the piece of `giver` to `taker`: it goes between their hands over PASS_S. */
function startPass(crew, giver, taker) {
  const piece = crew.pieces[giver.holding];
  piece.state = PIECE.PASS;
  piece.from = giver.index;
  piece.holder = taker.index;
  piece.t = 0;
  giver.task = TASK.GIVE;
  taker.task = TASK.TAKE;
  taker.ready = false;
  giver.holding = NOBODY;
  taker.holding = piece.index;
}

/* ---------- journeys with named places ---------- */

/**
 * A journey written with marks: mark(name) names the next stage; goTo(name, test) goes on at that stage where
 * test(member) is true (else with the next one), forward or back. -> { stages, mark, goTo, add(...stages) }.
 */
function journey() {
  const stages = [];
  const marks = {};
  return {
    stages,
    add(...more) {
      stages.push(...more);
    },
    mark(name) {
      marks[name] = stages.length;
    },
    goTo(name, test) {
      stages.push(run(member => {
        if (test(member)) member.stage = marks[name] - 1; // the journey steps on by one when this stage ends
      }));
    },
  };
}

function floatHandOnFloat(crew) {
  return crew.party.members[FLOAT_HAND].frame === crew.party.craft;
}

/* ---------- loading ---------- */

/** The deck hand: lifts the top piece off the stack, carries it to the edge, hands it down; again until none is left. */
function deckHandLoading(crew) {
  const party = crew.party;
  const reach = { x: 0, z: 0, yaw: 0 };
  const edge = { x: 0, z: 0 };
  let claim = NOBODY;
  const slotOf = () => crew.pieces[claim].slot;
  const j = journey();
  j.mark('wait');
  // by the stack until there is work: the float against the deck and a piece on the stack
  j.add(
    standFacing(faceCraft(crew), member => member.stageS > 0.3 && (topOfStack(crew) === NOBODY || (crew.started && party.alongside))),
    run(() => {
      claim = topOfStack(crew);
    }),
  );
  j.goTo('end', () => claim === NOBODY);
  j.add(
    deckPath(crew, (member, out) => {
      liftAt(crew, slotOf(), reach);
      out.x = reach.x;
      out.z = reach.z;
    }),
    standFacing(faceSlot(crew, () => claim), member => member.stageS >= 0.25),
    run(member => {
      member.liftHeightM = PALLET.heightM + slotOf().y + slotOf().heightM / 2;
      member.holding = claim;
      begin(member, TASK.LIFT, crew.pieces[claim], PIECE.LIFT);
    }),
    standFacing(faceSlot(crew, () => claim), member => member.stageS >= CREW.LIFT_S),
    run(member => {
      member.task = TASK.NONE;
      crew.pieces[claim].state = PIECE.HELD;
    }),
    // the float hand gets down onto the float first: the edge is his way down
    standFacing(faceCraft(crew), () => floatHandOnFloat(crew)),
  );
  j.mark('edge');
  j.add(
    deckPath(crew, (member, out) => edgeSpot(crew, out)),
    standFacing(faceMember(crew, FLOAT_HAND), member => {
      member.misplaced = offEdge(crew, member, edge);
      return member.misplaced || canPass(crew, member, party.members[FLOAT_HAND]);
    }),
  );
  j.goTo('edge', member => member.misplaced);
  j.add(
    run(member => startPass(crew, member, party.members[FLOAT_HAND])),
    standFacing(faceMember(crew, FLOAT_HAND), member => member.task === TASK.NONE),
  );
  j.goTo('wait', () => true);
  j.mark('end');
  j.add(
    deckPath(crew, (member, out) => Object.assign(out, restSpot(party.pier, DECK_HAND))),
    standFacing(faceCraft(crew)),
  );
  return j.stages;
}

/** Is the deck hand no longer at the edge opposite the float spot (the aircraft has moved)? */
function offEdge(crew, member, edge) {
  if (!crew.party.alongside) return false;
  edgeSpot(crew, edge);
  pierLocal(crew.party.pier, member.x, member.z, LOCAL);
  return Math.hypot(LOCAL.x - edge.x, LOCAL.z - edge.z) > 0.6;
}

/**
 * The float hand: steps down onto the float that lies against the deck, takes each piece from the deck hand, puts it
 * in at the cabin door, and steps back up when the last is in.
 */
function floatHandLoading(crew) {
  const party = crew.party;
  const cfg = party.cfg;
  const j = journey();
  j.add(...stepDown(crew, () => crew.started && (topOfStack(crew) !== NOBODY || party.members[DECK_HAND].holding !== NOBODY)));
  j.mark('ready');
  // opposite the deck hand, until a piece comes (or nothing more will)
  j.add(
    floatPath(crew, () => floatSpotZ(crew), true),
    run(member => {
      member.ready = true;
    }),
    standFacing(faceMember(crew, DECK_HAND), member => {
      member.misplaced = member.holding === NOBODY && Math.abs(member.localZ - floatSpotZ(crew)) > 0.4 && landing(crew).ok;
      markStuck(crew, member);
      return member.holding !== NOBODY || member.misplaced || nothingMoreToLoad(crew);
    }),
    run(member => {
      member.ready = false;
      crew.stuck = false;
    }),
  );
  j.goTo('ready', member => member.misplaced);
  j.goTo('off', member => member.holding === NOBODY);
  j.add(
    standFacing(faceMember(crew, DECK_HAND), member => member.task === TASK.NONE),
    floatPath(crew, () => cfg.DOOR_Z_M, false),
    standFacing(faceInboard(crew), member => member.stageS >= 0.2),
    run(member => begin(member, TASK.DOOR, crew.pieces[member.holding], PIECE.DOOR)),
    standFacing(faceInboard(crew), member => member.stageS >= CREW.DOOR_S),
    run(member => {
      const piece = crew.pieces[member.holding];
      piece.state = PIECE.ABOARD;
      piece.holder = NOBODY;
      member.holding = NOBODY;
      member.task = TASK.NONE;
      crew.moved++;
      crew.done = crew.moved === crew.pieces.length;
    }),
  );
  j.goTo('ready', () => !nothingMoreToLoad(crew));
  j.mark('off');
  j.add(...stepUp(crew));
  return j.stages;
}

/** Every piece is in the cabin or in the float hand's hands: nothing more will come down to the float. */
function nothingMoreToLoad(crew) {
  return topOfStack(crew) === NOBODY && crew.party.members[DECK_HAND].holding === NOBODY;
}

/** The float hand at the float's spot opposite the deck with the deck out of reach for a while: the pilot is asked to come back. */
function markStuck(crew, member) {
  if (member.stageS < CREW.WAIT_S || landing(crew).ok) return;
  crew.stuck = true;
}

/**
 * Down onto the float when there is work (`wanted`) and a float lies against the deck: to where it is nearest, the
 * long step down (people-model.js boardFromDeck, one at a time on the float).
 */
function stepDown(crew, wanted) {
  const party = crew.party;
  const j = journey();
  j.mark('wait');
  j.add(standFacing(faceCraft(crew), member => wanted() && canGetOut(party) && takeFloat(party, member)));
  j.mark('walk');
  j.add(
    path({ frame: party.dock, points: (member, env, corners) => corners.push(party.landing.x, party.landing.z) }),
    hold({
      until(member) {
        member.stranded = !party.alongside;
        if (member.stranded) leaveFloat(party, member);
        return member.stranded || canGetOut(party);
      },
    }),
  );
  j.goTo('wait', member => member.stranded);
  j.goTo('walk', member => offLanding(party, member));
  j.add(act({
    move: MOVES.stepAcross,
    frame: party.craft,
    to(member, env, out) {
      out.x = party.side * party.cfg.FLOAT_X_M;
      out.z = party.landing.floatZ;
      out.yaw = facingInboard(-party.side);
    },
  }));
  return j.stages;
}

/** Back up onto the deck where it is within a step, and over to their place by the stack (mechanic-model.js). */
function stepUp(crew) {
  const party = crew.party;
  const spot = { x: 0, z: 0 };
  const j = journey();
  j.mark('along');
  j.add(
    floatPath(crew, () => landing(crew).floatZ, false),
    hold({
      until(member) {
        markStuck(crew, member);
        return canStepAshore(party, member) || (!stepFrom(party, member).ok && landing(crew).ok);
      },
    }),
  );
  j.goTo('along', member => !canStepAshore(party, member));
  j.add(
    act({
      move: MOVES.stepAcross,
      frame: party.dock,
      to(member, env, out) {
        const onto = stepFrom(party, member);
        out.x = onto.x;
        out.z = onto.z;
        out.yaw = Math.atan2(out.x - pierLocal(party.pier, member.x, member.z, spot).x, out.z - spot.z);
      },
    }),
    run(member => {
      leaveFloat(party, member);
      crew.stuck = false;
    }),
    deckPath(crew, (member, out) => Object.assign(out, restSpot(party.pier, FLOAT_HAND))),
    standFacing(faceCraft(crew)),
  );
  return j.stages;
}

/* ---------- unloading ---------- */

/** The float hand: down onto the float, each piece out of the cabin door, along the float, up to the deck hand. */
function floatHandUnloading(crew) {
  const party = crew.party;
  const cfg = party.cfg;
  const j = journey();
  j.add(...stepDown(crew, () => crew.started && nextAboard(crew) !== NOBODY));
  j.mark('door');
  j.goTo('off', () => nextAboard(crew) === NOBODY);
  j.add(
    floatPath(crew, () => cfg.DOOR_Z_M, false),
    standFacing(faceInboard(crew), member => member.stageS >= 0.2),
    run(member => {
      const index = nextAboard(crew);
      member.holding = index;
      begin(member, TASK.DOOR, crew.pieces[index], PIECE.DOOR);
    }),
    standFacing(faceInboard(crew), member => member.stageS >= CREW.DOOR_S),
    run(member => {
      member.task = TASK.NONE;
      crew.pieces[member.holding].state = PIECE.HELD;
    }),
  );
  j.mark('up');
  // along the float to opposite the deck hand, and up to him
  j.add(
    floatPath(crew, () => floatSpotZ(crew), true),
    standFacing(faceMember(crew, DECK_HAND), member => {
      member.misplaced = Math.abs(member.localZ - floatSpotZ(crew)) > 0.4 && landing(crew).ok;
      markStuck(crew, member);
      return member.misplaced || canPass(crew, member, party.members[DECK_HAND]);
    }),
    run(() => {
      crew.stuck = false;
    }),
  );
  j.goTo('up', member => member.misplaced);
  j.add(
    run(member => startPass(crew, member, party.members[DECK_HAND])),
    standFacing(faceMember(crew, DECK_HAND), member => member.task === TASK.NONE),
  );
  j.goTo('door', () => true);
  j.mark('off');
  j.add(...stepUp(crew));
  return j.stages;
}

/** The deck hand: at the edge to take each piece up from the float, carries it to the pallet and sets it down. */
function deckHandUnloading(crew) {
  const party = crew.party;
  const reach = { x: 0, z: 0, yaw: 0 };
  const edge = { x: 0, z: 0 };
  let slot = NOBODY;
  const allOut = () => nothingMoreToTake(crew);
  const j = journey();
  j.mark('wait');
  // until the work begins with a float against the deck, and the float hand is down on it
  j.add(standFacing(faceCraft(crew), member => member.stageS > 0.3 && (crew.moved === crew.pieces.length || (crew.started && floatHandOnFloat(crew)))));
  j.goTo('end', allOut);
  j.mark('edge');
  j.add(
    deckPath(crew, (member, out) => edgeSpot(crew, out)),
    run(member => {
      member.ready = true;
    }),
    standFacing(faceMember(crew, FLOAT_HAND), member => {
      member.misplaced = offEdge(crew, member, edge);
      return member.holding !== NOBODY || member.misplaced || (!party.alongside && allOut());
    }),
    run(member => {
      member.ready = false;
    }),
  );
  j.goTo('edge', member => member.misplaced);
  j.goTo('wait', member => member.holding === NOBODY);
  j.add(
    standFacing(faceMember(crew, FLOAT_HAND), member => member.task === TASK.NONE),
    run(member => {
      slot = member.holding;
    }),
    deckPath(crew, (member, out) => {
      liftAt(crew, crew.pieces[slot].slot, reach);
      out.x = reach.x;
      out.z = reach.z;
    }),
    standFacing(faceSlot(crew, () => slot), member => member.stageS >= 0.25),
    run(member => {
      const piece = crew.pieces[slot];
      member.liftHeightM = PALLET.heightM + piece.slot.y + piece.slot.heightM / 2;
      begin(member, TASK.SET, piece, PIECE.SET);
    }),
    standFacing(faceSlot(crew, () => slot), member => member.stageS >= CREW.LIFT_S),
    run(member => {
      const piece = crew.pieces[slot];
      piece.state = PIECE.STACK;
      piece.holder = NOBODY;
      member.holding = NOBODY;
      member.task = TASK.NONE;
      crew.moved++;
      crew.done = crew.moved === crew.pieces.length;
    }),
  );
  j.goTo('wait', () => true);
  j.mark('end');
  j.add(
    deckPath(crew, (member, out) => Object.assign(out, restSpot(party.pier, DECK_HAND))),
    standFacing(faceCraft(crew)),
  );
  return j.stages;
}

/** Every piece is on the stack or with the deck hand: nothing more will come up from the float. */
function nothingMoreToTake(crew) {
  for (const piece of crew.pieces) if (piece.state !== PIECE.STACK && piece.holder !== DECK_HAND) return false;
  return true;
}

/* ---------- the crew's time ---------- */

/**
 * One step: the party's (the aircraft watched, the deck's height, both journeys, alongside or not), then the pieces
 * between hands and the poses that carry them. env: as people-model.js stepParty's.
 */
export function stepCrew(crew, env, dt) {
  stepParty(crew.party, env, dt);
  for (const member of crew.party.members) {
    timePiece(crew, member, dt);
    dress(member, dt);
  }
}

/** How far a piece in a timed move has got (0..1), from the member's stage clock. */
function timePiece(crew, member, dt) {
  for (const piece of crew.pieces) {
    if (piece.holder !== member.index) continue;
    if (piece.state === PIECE.PASS) {
      piece.t = Math.min(1, piece.t + dt / CREW.PASS_S);
      if (piece.t >= 1) finishPass(crew, piece);
    } else if (piece.state === PIECE.LIFT || piece.state === PIECE.SET) {
      piece.t = clamp01(member.stageS / CREW.LIFT_S);
    } else if (piece.state === PIECE.DOOR) {
      piece.t = clamp01(member.stageS / CREW.DOOR_S);
    }
  }
}

function finishPass(crew, piece) {
  piece.state = PIECE.HELD;
  crew.party.members[piece.from].task = TASK.NONE;
  crew.party.members[piece.holder].task = TASK.NONE;
  piece.from = NOBODY;
}

/* ---------- the poses ---------- */

const LIFTED = {};

/** How deep a lift is at `t` 0..1 of it: down, a moment at the bottom, up again. */
function liftCurve(t) {
  return t < 0.5 ? smooth(t / 0.4) : smooth((1 - t) / 0.4);
}

/** The arms come up to a piece and go down after it smoothly; a lift or a set-down bends the body to the stack. */
function dress(member, dt) {
  const pose = member.pose;
  const step = dt / CREW.ARMS_S;
  const reaching = member.task === TASK.GIVE || member.task === TASK.TAKE || member.task === TASK.DOOR;
  member.carryShare = approach(member.carryShare, member.holding !== NOBODY || reaching || member.task === TASK.LIFT ? 1 : 0, step);
  member.reachShare = approach(member.reachShare, reaching ? reachGoal(member) : 0, step);
  writeCarry(pose, member.carryShare);
  writeArms(pose, REACH, member.reachShare);
  if (member.task !== TASK.LIFT && member.task !== TASK.SET) return;
  const depth = liftDepthFor(member.liftHeightM, CREW.SCALE) * liftCurve(member.stageS / CREW.LIFT_S);
  const up = reachShareFor(member.liftHeightM, CREW.SCALE) * liftCurve(member.stageS / CREW.LIFT_S);
  copyPose(pose, LIFTED);
  writeLift(LIFTED, depth);
  writeArms(LIFTED, REACH, up);
  mixPose(pose, LIFTED, smooth(Math.min(member.stageS, CREW.LIFT_S - member.stageS) / 0.2), pose);
}

/** How far the arms go out: all the way into a door or across to a float, half way to take a piece. */
function reachGoal(member) {
  return member.task === TASK.TAKE ? 0.7 : 1;
}

/* ---------- where the pieces are ---------- */

const HANDS = { x: 0, y: 0, z: 0, apartM: 0 };
const A = { x: 0, y: 0, z: 0, yaw: 0 };
const B = { x: 0, y: 0, z: 0, yaw: 0 };
const AT = { x: 0, z: 0 };

/** The middle of a member's hands in the world: writes out { x, y, z, yaw } (yaw: the way the member faces). */
export function handsAt(member, out) {
  handsOf(member.pose, HANDS);
  const s = member.scale;
  const cos = Math.cos(member.yaw);
  const sin = Math.sin(member.yaw);
  out.x = member.x + s * (HANDS.x * cos + HANDS.z * sin);
  out.z = member.z + s * (-HANDS.x * sin + HANDS.z * cos);
  out.y = member.baseY + s * HANDS.y;
  out.yaw = member.yaw;
  return out;
}

/** A piece on its place in the stack, in the world: writes out { x, y (its middle), z, yaw }. */
export function slotAt(crew, slot, out) {
  palletToDeck(crew.spot, slot.x, slot.z, AT);
  toWorld(crew.party.dock, AT.x, AT.z, out);
  out.y = crew.party.dock.y + PALLET.heightM + slot.y + slot.heightM / 2;
  out.yaw = crew.party.dock.yaw + crew.spot.yaw;
  return out;
}

/** Inside the cabin door, where a piece is put in or taken from: writes out { x, y, z, yaw }. */
export function doorAt(crew, slot, out) {
  const party = crew.party;
  const cfg = party.cfg;
  const inZ = cfg.DOOR_Z_M;
  toWorld(party.craft, party.side * (cfg.FLOAT_X_M - CREW.CABIN_IN_M), inZ, out);
  out.y = party.craft.y + party.craft.slope * inZ + cfg.CABIN_FLOOR_UP_M + slot.heightM / 2;
  out.yaw = party.craft.yaw + facingInboard(party.side);
  return out;
}

function lerpPlace(a, b, share, out) {
  out.x = a.x + (b.x - a.x) * share;
  out.y = a.y + (b.y - a.y) * share;
  out.z = a.z + (b.z - a.z) * share;
  out.yaw = a.yaw + angleDiff(a.yaw, b.yaw) * share;
  return out;
}

function angleDiff(from, to) {
  let turn = (to - from) % (Math.PI * 2);
  if (turn > Math.PI) turn -= Math.PI * 2;
  if (turn < -Math.PI) turn += Math.PI * 2;
  return turn;
}

/**
 * Where piece `index` is in the world: writes out { x, y (its middle), z, yaw (the way its depth runs) } and returns
 * true, or false while it is in the cabin, out of sight. In hands it is where the hands are; coming off the stack
 * it goes from its place into the hands while the lift is at its lowest; at the door it goes from the hands in
 * through it (or the other way).
 */
export function pieceAt(crew, index, out) {
  const piece = crew.pieces[index];
  const members = crew.party.members;
  switch (piece.state) {
    case PIECE.ABOARD:
      return false;
    case PIECE.STACK:
      slotAt(crew, piece.slot, out);
      return true;
    case PIECE.HELD:
      handsAt(members[piece.holder], out);
      return true;
    case PIECE.PASS:
      handsAt(members[piece.from], A);
      handsAt(members[piece.holder], B);
      lerpPlace(A, B, smooth(piece.t), out);
      return true;
    case PIECE.LIFT:
      slotAt(crew, piece.slot, A);
      handsAt(members[piece.holder], B);
      lerpPlace(A, B, smooth((piece.t - 0.38) / 0.22), out);
      return true;
    case PIECE.SET:
      handsAt(members[piece.holder], A);
      slotAt(crew, piece.slot, B);
      lerpPlace(A, B, smooth((piece.t - 0.38) / 0.22), out);
      return true;
    default:
      return doorPlace(crew, piece, out);
  }
}

/** A piece at the door: loading, from the hands in (hidden at the end); unloading, out into the hands. */
function doorPlace(crew, piece, out) {
  const member = crew.party.members[piece.holder];
  handsAt(member, A);
  doorAt(crew, piece.slot, B);
  const loading = crew.mode === MODE.LOAD;
  const share = loading ? smooth((piece.t - 0.25) / 0.6) : 1 - smooth((piece.t - 0.1) / 0.55);
  lerpPlace(A, B, share, out);
  return !(loading && share >= 1);
}

/* ---------- for the pilot ---------- */

/**
 * Should the aircraft's engine be stopped? While the work goes on with a float against the deck, and while the float
 * hand is on the float (not while he waits out there with the deck out of reach: the pilot needs it to come back).
 */
export function crewWantsEngineStopped(crew) {
  if (!crew.started || crew.stuck) return false;
  const party = crew.party;
  const onFloat = party.floatUser !== NOBODY || party.members[FLOAT_HAND].frame === party.craft;
  return onFloat || (party.alongside && !crew.done);
}

/** Is the float hand off the float and the work done (the aircraft is the pilot's again)? */
export function crewClear(crew) {
  const party = crew.party;
  return crew.done && party.floatUser === NOBODY && party.members[FLOAT_HAND].frame !== party.craft;
}

/** The world point of a deck spot (deck axes): writes out { x, z } (for the view and the tests). */
export function deckPoint(crew, x, z, out) {
  return toWorld(crew.party.dock, x, z, out);
}

/** A world point in the deck's axes (for the tests). */
export function deckLocal(crew, x, z, out) {
  return toLocal(crew.party.dock, x, z, out);
}
