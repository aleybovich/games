// The dock hands who load a job's freight into the aircraft or take it out, piece by piece, the way it is done at a
// floatplane dock: in a chain. The load stands stacked on a pallet on the deck (stack-model.js). Loading: the stack
// hand lifts the top piece off the stack and turns with it to the middle hand, who hands it on to the edge hand
// (carrying it a few steps between where the way across the deck is long, chain-model.js); the edge hand, at the edge
// where a float lies against the deck, hands it down to the float hand, who has stepped down onto the float, and he
// puts it in at the cabin door (along the float first, when the deck lies against it away from the door). Every hand
// holds one piece at most and takes the next as soon as his hands are free, so four pieces may be on their way at once.
// Unloading is the same backward: out of the door, up to the edge hand, on to the middle hand, and the stack hand sets
// each down on the stack, the bottom layer first. Pieces keep their order all the way. They work only while a float
// lies within a step of the deck (pier-model.js), as the survivors board (people-model.js); a float hand left out
// there with the deck out of reach waits for the pilot to bring the aircraft back (the mechanic's rule). Each piece is
// always somewhere: on its place in the stack, in somebody's hands, between two pairs of hands, going through the door,
// or in the cabin (pieceAt says where in the world). Pure: nothing is allocated once a crew is made.
import { RESCUE } from '../config.js';
import { deckHeight } from '../rescue/deck-model.js';
import { DOING, PACE, act, hold, path, rideFrame, run, setFrame, setJourney, toLocal, toWorld } from '../rescue/journey-model.js';
import {
  PHASE, canGetOut, canStepAshore, createParty, facingInboard, landingNow, leaveFloat, lookAtCraft, offLanding, stepFrom, stepParty,
  takeFloat,
} from '../rescue/people-model.js';
import { deckWalk, landingPlan, onBoards, pierLocal } from '../rescue/pier-model.js';
import { MOVES, mixPose, copyPose } from '../rescue/pose-model.js';
import { handsOf, liftDepthFor, liftReach, reachShareFor, writeArms, writeCarry, writeLift, REACH } from './carry-pose-model.js';
import { chainAlong, createChain, wayPoint } from './chain-model.js';
import { PALLET, liftSpot, palletClutter, palletSize, palletSpot, palletToDeck, restSpot, stackSlots } from './stack-model.js';
import { playToEnd } from '../shared/finish-model.js';

export const CREW = Object.freeze({
  /** a lift off the stack, and setting a piece down on it (s) */
  LIFT_S: 0.9,
  /** handing a piece from one pair of hands to the other (s) */
  PASS_S: 0.6,
  /** putting a piece in at the cabin door, or taking one out (s) */
  DOOR_S: 0.8,
  /** the arms come up to a piece, or go back down, over this long (s) */
  ARMS_S: 0.3,
  /** a hand at work turns on the spot this fast (radians/s) */
  TURN_RAD_S: 4.5,
  /** two hands are at most this far apart for a piece to go from one to the other (m, their middles) */
  PASS_REACH_M: 2.1,
  /** the float hand stands this far toward the deck from the float's middle line while a piece is handed across (m) */
  FLOAT_LEAN_M: 0.18,
  /** the edge hand hands a piece down standing this far in from the deck's edge (m; where people step up is 0.4) */
  EDGE_IN_M: 0.28,
  /**
   * a piece is handed across between the deck's edge and the float's middle line anywhere this near (m): the chain
   * meets the float there nearest the cabin door, not only where the float lies nearest the deck (an aircraft lying a
   * few degrees off the dock would have the float hand carry every piece metres along the float)
   */
  HAND_ACROSS_M: 1.1,
  /** a hand this far off his place goes back to it (m) */
  OFF_PLACE_M: 0.6,
  /** the float hand steps up onto the deck only with the edge hand at least this far from where he lands (m) */
  EDGE_CLEAR_M: 0.9,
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

/** The hands: at the stack, on the float, in the middle, at the edge (their member index). */
export const HAND = Object.freeze({ STACK: 0, FLOAT: 1, MIDDLE: 2, EDGE: 3 });
const HANDS_COUNT = 4;
/** The way a piece goes from hand to hand, loading (unloading: the other way round). */
const LOAD_CHAIN = Object.freeze([HAND.STACK, HAND.MIDDLE, HAND.EDGE, HAND.FLOAT]);
const UNLOAD_CHAIN = Object.freeze([HAND.FLOAT, HAND.EDGE, HAND.MIDDLE, HAND.STACK]);
const NOBODY = -1;
/** A piece not yet come to the chain, and one gone through it. */
const BEFORE_CHAIN = -1;
const AFTER_CHAIN = 99;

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
 * createCrew({ count, kinds, mode, deck, rand, waveAt }) -> the crew: party (people-model.js, four hands, phase
 * WORK), mode, chain (the hands in the order a piece goes through them), the pallet (spot on the deck, the pieces'
 * places: stack-model.js), pieces [{ slot, state, holder, from, t }], started (the pilot has asked for the work: load
 * at once, unload on UNLOAD), moved (pieces in the cabin when loading, on the stack when unloading), stuck (the float
 * hand waits out there for the deck), done. kinds: the kinds of piece in turn (stack-model.js PIECES). deck: a deck of
 * deck-model.js.
 */
export function createCrew(options) {
  const party = createParty({ count: HANDS_COUNT, rand: options.rand, scale: CREW.SCALE, cfg: options.cfg || RESCUE });
  party.phase = PHASE.WORK;
  const slots = stackSlots(options.count, options.kinds);
  const loading = options.mode === MODE.LOAD;
  const crew = {
    party,
    mode: options.mode,
    chain: loading ? LOAD_CHAIN : UNLOAD_CHAIN,
    spot: palletSpot(options.deck),
    size: palletSize(options.count, options.kinds),
    slots,
    pieces: slots.map((slot, index) => ({ index, slot, state: loading ? PIECE.STACK : PIECE.ABOARD, holder: NOBODY, from: NOBODY, t: 0 })),
    way: [],
    stations: createChain(),
    handOver: { ok: false, gapM: Infinity, side: 1, floatZ: 0, x: 0, z: 0 },
    standers: [],
    standerSpots: [0, 1, 2, 3].map(() => [0, 0]),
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
    member.heldUpS = 0;
    member.replanned = false;
    member.arrived = false;
  }
  placeCrew(crew, options.deck, options.waveAt);
  return crew;
}

/** The crew on its deck, each hand in his idle place, on his journey. */
function placeCrew(crew, deck, waveAt) {
  const party = crew.party;
  // the deck with the pallet on it: the hands' walks between the head and a cabin dock's walk go round it
  party.pier = Object.assign({}, deck, { clutter: (deck.clutter || []).concat(palletClutter(crew.spot, crew.size)) });
  setFrame(party.dock, deck.x, deckHeight(deck, waveAt), deck.z, deck.facing, 0);
  party.members.forEach((member, index) => {
    const rest = restSpot(deck, index);
    rideFrame(member, party.dock, rest.x, rest.z, Math.PI, 0);
  });
  const loading = crew.mode === MODE.LOAD;
  setJourney(party.members[HAND.STACK], loading ? stackHandLoading(crew) : stackHandUnloading(crew));
  setJourney(party.members[HAND.FLOAT], loading ? floatHandLoading(crew) : floatHandUnloading(crew));
  setJourney(party.members[HAND.MIDDLE], chainHand(crew, HAND.MIDDLE));
  setJourney(party.members[HAND.EDGE], chainHand(crew, HAND.EDGE));
}

/** The pilot asks for the work: loading goes on whenever a float lies against the deck; unloading begins. */
export function startCrew(crew) {
  crew.started = true;
}

/* ---------- counting ---------- */

/** Pieces not yet where the work takes them (in the cabin when loading, on the stack when unloading). */
export function piecesToGo(crew) {
  return crew.pieces.length - crew.moved;
}

/** Where a piece is along the chain: before it, at a hand (his place in the chain), or through it. */
function pieceAlong(crew, piece) {
  const loading = crew.mode === MODE.LOAD;
  if (piece.state === PIECE.STACK) return loading ? BEFORE_CHAIN : AFTER_CHAIN;
  if (piece.state === PIECE.ABOARD) return loading ? AFTER_CHAIN : BEFORE_CHAIN;
  return crew.chain.indexOf(piece.holder);
}

/** Will no more pieces come to this hand: none before him in the chain? */
function nothingMoreFor(crew, hand) {
  const at = crew.chain.indexOf(hand);
  for (const piece of crew.pieces) if (pieceAlong(crew, piece) < at) return false;
  return true;
}

/** The hand after this one in the chain (who he gives to), and the one before (who he takes from). */
function nextHand(crew, hand) {
  return crew.chain[crew.chain.indexOf(hand) + 1];
}

function handBefore(crew, hand) {
  return crew.chain[crew.chain.indexOf(hand) - 1];
}

/* ---------- places ---------- */

const SPOT = { x: 0, z: 0, yaw: 0 };
const LOCAL = { x: 0, z: 0 };
const MIDDLE_LIFT = { x: 0, z: 0, yaw: 0 };
const FROM = { x: 0, z: 0 };

function landing(crew) {
  return landingNow(crew.party, crew.party.pier);
}

const CHAIN_CRAFT = { x: 0, z: 0, yaw: 0 };

/**
 * Where the chain meets the float (pier-model.js landingPlan): the spot nearest the cabin door across which a piece
 * can be handed (HAND_ACROSS_M), else where the float lies nearest the deck. Stepping down and up goes by landing().
 */
function handOver(crew) {
  const party = crew.party;
  landingNow(party, party.pier);
  CHAIN_CRAFT.x = party.craft.x;
  CHAIN_CRAFT.z = party.craft.z;
  CHAIN_CRAFT.yaw = party.craft.yaw;
  return landingPlan(party.pier, CHAIN_CRAFT, crew.handOver, party.cfg, CREW.HAND_ACROSS_M);
}

/** The edge hand's place at the edge, in the deck's axes: where people step up, a little nearer the edge. */
function edgeSpot(crew, out) {
  const party = crew.party;
  const plan = handOver(crew);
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

/**
 * The chain's places for the aircraft as it lies now (chain-model.js): the way from in front of the middle of the
 * pallet to the edge spot, round what stands on the deck, and where the middle hand takes and gives along it.
 */
function stations(crew) {
  const party = crew.party;
  const middle = crew.slots[Math.floor((crew.slots.length - 1) / 2)];
  liftSpot(crew.spot, { x: 0, z: 0, heightM: middle.heightM }, liftReach(0.5, CREW.SCALE), MIDDLE_LIFT);
  edgeSpot(crew, FROM);
  crew.way.length = 0;
  crew.way.push(MIDDLE_LIFT.x, MIDDLE_LIFT.z);
  deckWalk(MIDDLE_LIFT, FROM, crew.way, party.pier);
  return chainAlong(crew.way, crew.stations);
}

/**
 * Where a hand of the chain stands to take a piece (taking: true) or to give it on, in the deck's axes. The edge hand
 * at the edge; the middle hand where the chain has him: loading he takes at its pallet end, unloading at its edge end.
 */
function placeOf(crew, hand, taking, out) {
  if (hand === HAND.EDGE) return edgeSpot(crew, out);
  const chain = stations(crew);
  const atPallet = taking === (crew.mode === MODE.LOAD);
  const at = atPallet ? chain.take : chain.give;
  out.x = at.x;
  out.z = at.z;
  return out;
}

/**
 * Where the stack hand hands a piece on to the middle hand, or takes one from him (deck axes): in front of the pallet,
 * or a few steps along the way where it is long; where he stands (after a lift) when that is within a step of it.
 */
function stackPlace(crew, member, out) {
  const chain = stations(crew);
  pierLocal(crew.party.pier, member.x, member.z, LOCAL);
  const near = chain.stackM < 0.05 && Math.hypot(LOCAL.x - chain.stack.x, LOCAL.z - chain.stack.z) < CREW.OFF_PLACE_M * 1.5;
  out.x = near ? LOCAL.x : chain.stack.x;
  out.z = near ? LOCAL.z : chain.stack.z;
  return out;
}

/** Where on the float the float hand stands to take a piece from the deck (or hand one up): opposite the edge hand. */
function floatSpotZ(crew) {
  return handOver(crew).floatZ;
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

/** Slower than this (m/s), a hand counts as standing: walks go round him. */
const STANDING_MS = 0.12;
/** Slower than this (m/s), a hand is in the way of a walk planned round whoever stands (or all but) on the deck. */
const SLOW_MS = 0.4;
/** A walker's corner round somebody stands at least this far in from the deck's edge (m). */
const ROUND_IN_M = 0.2;
const AHEAD_CONE = Math.cos(65 * Math.PI / 180);
/** Closer than this (m), a hand on the side a walker heads to counts as in front of him (two converging). */
const AHEAD_SIDE_M = 1.1;

/** The hands standing on the deck but `member` ([x, z] in the deck's axes). */
function standersFor(crew, member) {
  const list = crew.standers;
  list.length = 0;
  for (const other of crew.party.members) {
    if (other === member || other.frame !== crew.party.dock || other.speed > SLOW_MS) continue;
    const spot = crew.standerSpots[other.index];
    pierLocal(crew.party.pier, other.x, other.z, LOCAL);
    spot[0] = LOCAL.x;
    spot[1] = LOCAL.z;
    list.push(spot);
  }
  return list;
}

/** A walk passes a hand standing in it this far off his middle (m). */
const ROUND_M = 0.78;
/** A hand standing closer than this to the line of a walk (m) is in its way. */
const IN_WAY_M = 0.65;

/**
 * Pushes the corners of a straight walk from `a` to `b` (deck axes) onto `corners`, with a corner round every hand
 * standing in its way: on the side away from him where that is on the boards, else on the other side, else none (the
 * walker then waits for him: handAhead). Returns corners.
 */
function roundStanders(pier, a, b, standers, corners) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  const first = corners.length;
  if (length > 1e-6) {
    for (const [x, z] of standers) {
      const along = ((x - a.x) * dx + (z - a.z) * dz) / (length * length);
      if (along <= 0.05 || along >= 0.95) continue;
      const side = ((x - a.x) * dz - (z - a.z) * dx) / length;
      if (Math.abs(side) >= IN_WAY_M) continue;
      // the side away from him first; the corner's offset is across the walk (its normal is (dz, -dx) / length)
      for (const away of side >= 0 ? [-1, 1] : [1, -1]) {
        const cx = x + away * (dz / length) * ROUND_M;
        const cz = z - away * (dx / length) * ROUND_M;
        if (!onBoards(pier, cx, cz, ROUND_IN_M)) continue;
        insertCorner(corners, first, along, cx, cz, a, dx, dz, length);
        break;
      }
    }
  }
  corners.push(b.x, b.z);
  return corners;
}

/** Puts a corner into corners (after `first`) in the order the corners come along the walk from `a`. */
function insertCorner(corners, first, along, x, z, a, dx, dz, length) {
  let at = corners.length;
  while (at > first && ((corners[at - 2] - a.x) * dx + (corners[at - 1] - a.z) * dz) / (length * length) > along) at -= 2;
  corners.splice(at, 0, x, z);
}

/** The corners of a walk (`way`, after `from`) with corners round the hands standing in it (roundStanders). */
function walkRound(crew, member, from, way, corners) {
  const standers = standersFor(crew, member);
  FROM_AT.x = from.x;
  FROM_AT.z = from.z;
  for (let i = 0; i + 1 < way.length; i += 2) {
    TO_AT.x = way[i];
    TO_AT.z = way[i + 1];
    roundStanders(crew.party.pier, FROM_AT, TO_AT, standers, corners);
    FROM_AT.x = TO_AT.x;
    FROM_AT.z = TO_AT.z;
  }
  return corners;
}

const FROM_AT = { x: 0, z: 0 };
const TO_AT = { x: 0, z: 0 };

/** Who gives way to whom walking on the deck: the hand going farther along the way goes first (lower first). */
const RANK = Object.freeze([3, 0, 2, 1]);

/** A walker held up this long (s) by a hand standing in his way walks on (round him or not): nobody waits for ever. */
const HELD_UP_S = 1.5;
/** Held up this long (s), a walker takes his way afresh round whoever stands in it. */
const REPLAN_S = 0.25;
/** A walker stops this close to a hand standing in his way (m). */
const STANDER_STOP_M = 0.6;

/**
 * How far the nearest hand in front of a walker on the deck is, as path's ahead counts it (m): a walking hand who
 * goes before him (RANK), or anybody else right in his way (standing, or giving way to him: counted so that he
 * stops STANDER_STOP_M short, for HELD_UP_S at most). Infinity: nobody.
 */
function handAhead(crew, member, dt) {
  let nearest = Infinity;
  let blocked = false;
  for (const other of crew.party.members) {
    if (other === member || other.frame !== member.frame) continue;
    const dx = other.x - member.x;
    const dz = other.z - member.z;
    const d = Math.hypot(dx, dz, other.baseY - member.baseY);
    const facing = (dx * Math.sin(member.yaw) + dz * Math.cos(member.yaw)) / (Math.hypot(dx, dz) || 1);
    if (other.speed > STANDING_MS && RANK[other.index] < RANK[member.index]) {
      if (facing >= AHEAD_CONE || (d < AHEAD_SIDE_M && facing > 0)) nearest = Math.min(nearest, d);
    } else if (facing >= AHEAD_CONE) {
      const gap = d + PACE.gapStopM - STANDER_STOP_M;
      if (gap < PACE.gapM) blocked = true;
      if (member.heldUpS < HELD_UP_S) nearest = Math.min(nearest, gap);
    }
  }
  // held up: the time counts while he stands, and on while he walks past (until nobody stands in his way)
  if (!blocked) {
    member.heldUpS = 0;
    member.replanned = false;
  } else if (member.speed < 0.05 || member.heldUpS >= HELD_UP_S) member.heldUpS += dt;
  return nearest;
}

/** Held up a moment by a hand standing in his way, a walker takes his way afresh, round him (once each time). */
function replanRound(member) {
  if (member.replanned || member.heldUpS < REPLAN_S) return false;
  member.replanned = true;
  return true;
}

function deckPath(crew, target) {
  const party = crew.party;
  const goal = { x: 0, z: 0 };
  const from = { x: 0, z: 0 };
  const way = [];
  return path({
    frame: party.dock,
    points(member, env, corners) {
      target(member, goal);
      way.length = 0;
      deckWalk(pierLocal(party.pier, member.x, member.z, from), goal, way, party.pier);
      walkRound(crew, member, from, way, corners);
    },
    ahead: (member, env, dt) => handAhead(crew, member, dt),
    replan: replanRound,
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

/** A hold that turns (briskly, at work) toward a point (world) given by face(member, out) -> true. */
function standFacing(face, until, doing) {
  return hold({ doing: doing || DOING.IDLE, face, until, turnRadS: CREW.TURN_RAD_S });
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

/** Is a hand on the deck more than OFF_PLACE_M from where he should stand (deck axes)? */
function offPlace(crew, member, place) {
  pierLocal(crew.party.pier, member.x, member.z, LOCAL);
  return Math.hypot(LOCAL.x - place.x, LOCAL.z - place.z) > CREW.OFF_PLACE_M;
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

/**
 * Can a piece go from `giver` to `taker` now: the taker ready with empty hands, near enough, and between the deck and
 * the float only with the float against the deck?
 */
function canPass(crew, giver, taker) {
  if (!taker.ready || taker.holding !== NOBODY || giver.holding === NOBODY || giver.task !== TASK.NONE) return false;
  const acrossTheGap = giver.index === HAND.FLOAT || taker.index === HAND.FLOAT;
  if (acrossTheGap && !crew.party.alongside) return false;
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

/** Gives the piece in hand on to the next hand of the chain as soon as he is ready, and waits until it is his. */
function giveOn(crew) {
  return [
    standFacing(
      (member, env, out) => faceMember(crew, nextHand(crew, member.index))(member, env, out),
      member => canPass(crew, member, crew.party.members[nextHand(crew, member.index)]),
    ),
    run(member => startPass(crew, member, crew.party.members[nextHand(crew, member.index)])),
    standFacing((member, env, out) => faceMember(crew, nextHand(crew, member.index))(member, env, out), member => member.task === TASK.NONE),
  ];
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
  return crew.party.members[HAND.FLOAT].frame === crew.party.craft;
}

/** The work goes on: asked for, the float against the deck, and the float hand down on it (the edge is his way down). */
function working(crew) {
  return crew.started && crew.party.alongside && floatHandOnFloat(crew);
}

/**
 * The hands come to their places in turn, the farthest along the way first, so nobody has to get past anybody who
 * already stands in it: the float hand down onto the float, then the edge hand to the edge, then the middle hand, then
 * the stack hand to the stack. Has `hand` come to his place (once), or will no piece come to him?
 */
function inPlace(crew, hand) {
  return crew.party.members[hand].arrived || nothingMoreFor(crew, hand);
}

/** Following a hand who walks to his place ahead keeps this far behind him to start with (m). */
const FOLLOW_M = 1.6;

/** May `member` set off for his place: the hand who goes before him is in it, or well on his way there? */
function mayFollow(crew, member, hand) {
  if (inPlace(crew, hand)) return true;
  const other = crew.party.members[hand];
  return other.speed > STANDING_MS && Math.hypot(other.x - member.x, other.z - member.z) > FOLLOW_M;
}

/**
 * Once the last piece is where it goes, to the idle place and stand there, turned to the aircraft (a hand done before
 * waits where he is: the way back may be narrow, and the others are still at work in it).
 */
function toRest(crew) {
  const party = crew.party;
  return [
    standFacing(faceCraft(crew), () => piecesToGo(crew) === 0),
    deckPath(crew, (member, out) => restPlace(crew, member, out)),
    standFacing(faceCraft(crew), () => !floatHandOnFloat(crew)),
    deckPath(crew, (member, out) => Object.assign(out, restSpot(party.pier, member.index))),
    standFacing(faceCraft(crew)),
  ];
}

/**
 * Where a hand goes when the work is done (deck axes): his idle place, or while the float hand is still to come up
 * and that place is where he would step, a step in from the edge along the chain's way (out of his way).
 */
function restPlace(crew, member, out) {
  Object.assign(out, restSpot(crew.party.pier, member.index));
  if (member.index === HAND.FLOAT || !floatHandOnFloat(crew)) return out;
  const plan = landing(crew);
  const clearM = CREW.EDGE_CLEAR_M + 0.3;
  if (Math.hypot(out.x - plan.x, out.z - plan.z) >= clearM) return out;
  const chain = stations(crew);
  return wayPoint(crew.way, Math.max(0, chain.lengthM - clearM - (member.index === HAND.EDGE ? 0 : 1)), out);
}

/* ---------- the hands of the chain on the deck ---------- */

/**
 * The middle hand and the edge hand: once the work goes on, to his place to take a piece; takes it from the hand
 * before him; to his place to give it (the same place but for the middle hand on a long way) and on to the next hand;
 * again until no more will come, then to his idle place.
 */
function chainHand(crew, hand) {
  const party = crew.party;
  const place = { x: 0, z: 0 };
  const j = journey();
  j.mark('wait');
  // the edge hand once the float hand is down on the float (working), the middle hand once the edge hand is at the edge
  const comes = member => working(crew) && (hand === HAND.EDGE || mayFollow(crew, member, HAND.EDGE));
  j.add(standFacing(faceCraft(crew), member => member.stageS > 0.3 && (nothingMoreFor(crew, hand) || comes(member))));
  j.goTo('end', () => nothingMoreFor(crew, hand));
  j.mark('take');
  j.add(
    deckPath(crew, (member, out) => placeOf(crew, hand, true, out)),
    run(member => {
      member.ready = true;
      member.arrived = true;
    }),
    standFacing(faceMember(crew, handBefore(crew, hand)), member => {
      member.misplaced = member.holding === NOBODY && party.alongside && offPlace(crew, member, placeOf(crew, hand, true, place));
      return member.holding !== NOBODY || member.misplaced || nothingMoreFor(crew, hand);
    }),
    run(member => {
      member.ready = false;
    }),
  );
  j.goTo('take', member => member.misplaced);
  j.goTo('end', member => member.holding === NOBODY);
  j.add(
    standFacing(faceMember(crew, handBefore(crew, hand)), member => member.task === TASK.NONE),
  );
  j.mark('give');
  j.add(deckPath(crew, (member, out) => placeOf(crew, hand, false, out)));
  j.add(...giveOn(crew));
  j.goTo('take', () => true);
  j.mark('end');
  j.add(...toRest(crew));
  return j.stages;
}

/* ---------- loading ---------- */

/** The stack hand: lifts the top piece off the stack and gives it to the middle hand; again until none is left. */
function stackHandLoading(crew) {
  const party = crew.party;
  const reach = { x: 0, z: 0, yaw: 0 };
  let claim = NOBODY;
  const slotOf = () => crew.pieces[claim].slot;
  const j = journey();
  j.mark('wait');
  // by the stack until there is work: the float against the deck and a piece on the stack
  j.add(
    standFacing(faceCraft(crew), member => (member.arrived || member.stageS > 0.2) && (topOfStack(crew) === NOBODY || (crew.started && party.alongside && mayFollow(crew, member, HAND.MIDDLE)))),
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
    standFacing(faceSlot(crew, () => claim), member => member.stageS >= 0.15),
    run(member => {
      member.arrived = true;
      member.liftHeightM = PALLET.heightM + slotOf().y + slotOf().heightM / 2;
      member.holding = claim;
      begin(member, TASK.LIFT, crew.pieces[claim], PIECE.LIFT);
    }),
    standFacing(faceSlot(crew, () => claim), member => member.stageS >= CREW.LIFT_S),
    run(member => {
      member.task = TASK.NONE;
      crew.pieces[claim].state = PIECE.HELD;
    }),
    // a few steps toward the middle hand where the way is long (chain-model.js), and on to him
    deckPath(crew, (member, out) => stackPlace(crew, member, out)),
    ...giveOn(crew),
  );
  j.goTo('wait', () => true);
  j.mark('end');
  j.add(...toRest(crew));
  return j.stages;
}

/**
 * The float hand: steps down onto the float that lies against the deck, takes each piece from the edge hand, puts it
 * in at the cabin door, and steps back up when the last is in.
 */
function floatHandLoading(crew) {
  const party = crew.party;
  const cfg = party.cfg;
  const j = journey();
  j.add(...stepDown(crew, () => crew.started && !nothingMoreFor(crew, HAND.FLOAT)));
  j.mark('ready');
  // opposite the edge hand, until a piece comes (or nothing more will)
  j.add(
    floatPath(crew, () => floatSpotZ(crew), true),
    run(member => {
      member.ready = true;
    }),
    standFacing(faceMember(crew, HAND.EDGE), member => {
      member.misplaced = member.holding === NOBODY && Math.abs(member.localZ - floatSpotZ(crew)) > 0.4 && landing(crew).ok;
      markStuck(crew, member);
      return member.holding !== NOBODY || member.misplaced || nothingMoreFor(crew, HAND.FLOAT);
    }),
    run(member => {
      member.ready = false;
      crew.stuck = false;
    }),
  );
  j.goTo('ready', member => member.misplaced);
  j.goTo('off', member => member.holding === NOBODY);
  j.add(
    standFacing(faceMember(crew, HAND.EDGE), member => member.task === TASK.NONE),
    floatPath(crew, () => cfg.DOOR_Z_M, false),
    standFacing(faceInboard(crew), member => member.stageS >= 0.1),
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
  j.goTo('ready', () => !nothingMoreFor(crew, HAND.FLOAT));
  j.mark('off');
  j.add(...stepUp(crew));
  return j.stages;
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
    deckPath(crew, (member, out) => {
      out.x = party.landing.x;
      out.z = party.landing.z;
    }),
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
    seconds: 1.5,
    frame: party.craft,
    to(member, env, out) {
      out.x = party.side * party.cfg.FLOAT_X_M;
      out.z = party.landing.floatZ;
      out.yaw = facingInboard(-party.side);
    },
  }));
  return j.stages;
}

/** Nobody of the deck stands where the float hand would land stepping up (the edge hand has gone from the edge)? */
function deckClearFor(crew, member) {
  const onto = stepFrom(crew.party, member);
  toWorld(crew.party.dock, onto.x, onto.z, SPOT);
  for (const other of crew.party.members) {
    if (other === member || other.frame !== crew.party.dock) continue;
    if (Math.hypot(other.x - SPOT.x, other.z - SPOT.z) < CREW.EDGE_CLEAR_M) return false;
  }
  return true;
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
        return (canStepAshore(party, member) && deckClearFor(crew, member)) || (!stepFrom(party, member).ok && landing(crew).ok);
      },
    }),
  );
  j.goTo('along', member => !canStepAshore(party, member));
  j.add(
    act({
      move: MOVES.stepAcross,
      seconds: 1.5,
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
    ...toRest(crew),
  );
  return j.stages;
}

/* ---------- unloading ---------- */

/** The float hand: down onto the float, each piece out of the cabin door, to opposite the edge hand, up to him. */
function floatHandUnloading(crew) {
  const party = crew.party;
  const cfg = party.cfg;
  const j = journey();
  j.add(...stepDown(crew, () => crew.started && nextAboard(crew) !== NOBODY));
  j.mark('door');
  j.goTo('off', () => nextAboard(crew) === NOBODY);
  j.add(
    floatPath(crew, () => cfg.DOOR_Z_M, false),
    standFacing(faceInboard(crew), member => member.stageS >= 0.1),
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
  // along the float to opposite the edge hand, and up to him
  j.add(
    floatPath(crew, () => floatSpotZ(crew), true),
    standFacing(faceMember(crew, HAND.EDGE), member => {
      member.misplaced = Math.abs(member.localZ - floatSpotZ(crew)) > 0.4 && landing(crew).ok;
      markStuck(crew, member);
      return member.misplaced || canPass(crew, member, party.members[HAND.EDGE]);
    }),
    run(() => {
      crew.stuck = false;
    }),
  );
  j.goTo('up', member => member.misplaced);
  j.add(
    run(member => startPass(crew, member, party.members[HAND.EDGE])),
    standFacing(faceMember(crew, HAND.EDGE), member => member.task === TASK.NONE),
  );
  j.goTo('door', () => true);
  j.mark('off');
  j.add(...stepUp(crew));
  return j.stages;
}

/** The stack hand: takes each piece from the middle hand in front of the pallet, and sets it down on the stack. */
function stackHandUnloading(crew) {
  const reach = { x: 0, z: 0, yaw: 0 };
  let slot = NOBODY;
  const j = journey();
  j.mark('wait');
  j.add(standFacing(faceCraft(crew), member => member.stageS > 0.2 && (nothingMoreFor(crew, HAND.STACK) || (working(crew) && mayFollow(crew, member, HAND.MIDDLE)))));
  j.goTo('end', () => nothingMoreFor(crew, HAND.STACK));
  j.mark('take');
  j.add(
    deckPath(crew, (member, out) => stackPlace(crew, member, out)),
    run(member => {
      member.ready = true;
    }),
    standFacing(faceMember(crew, HAND.MIDDLE), member => member.holding !== NOBODY || nothingMoreFor(crew, HAND.STACK)),
    run(member => {
      member.ready = false;
    }),
  );
  j.goTo('end', member => member.holding === NOBODY);
  j.add(
    standFacing(faceMember(crew, HAND.MIDDLE), member => member.task === TASK.NONE),
    run(member => {
      slot = member.holding;
    }),
    deckPath(crew, (member, out) => {
      liftAt(crew, crew.pieces[slot].slot, reach);
      out.x = reach.x;
      out.z = reach.z;
    }),
    standFacing(faceSlot(crew, () => slot), member => member.stageS >= 0.15),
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
  j.goTo('take', () => !nothingMoreFor(crew, HAND.STACK));
  j.mark('end');
  j.add(...toRest(crew));
  return j.stages;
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
  const onFloat = party.floatUser !== NOBODY || party.members[HAND.FLOAT].frame === party.craft;
  return onFloat || (party.alongside && !crew.done);
}

/**
 * Should the aircraft be held to the dock (shared/mooring.js)? While the engine is stopped for the hands and a float
 * lies against the deck: it stays there whatever the wind (let go, it would not be held away from the deck).
 */
export function crewWantsMooring(crew) {
  return crew.party.alongside && crewWantsEngineStopped(crew);
}

/**
 * Do the hands wait at the deck for a float (shared/draw-in-model.js)? From the start of the work until it is done and
 * the float hand is off the float.
 */
export function crewWaitsForFloat(crew) {
  return crew.started && !crewClear(crew);
}

/** Is the float hand off the float and the work done (the aircraft is the pilot's again)? */
export function crewClear(crew) {
  const party = crew.party;
  return crew.done && party.floatUser === NOBODY && party.members[HAND.FLOAT].frame !== party.craft;
}

/** The world point of a deck spot (deck axes): writes out { x, z } (for the view and the tests). */
export function deckPoint(crew, x, z, out) {
  return toWorld(crew.party.dock, x, z, out);
}

/** A world point in the deck's axes (for the tests). */
export function deckLocal(crew, x, z, out) {
  return toLocal(crew.party.dock, x, z, out);
}

/* ---------- the rest at once ---------- */

/** Is the load going on or coming off now: asked for, not all moved yet, a float against the deck? */
export function crewAtWork(crew) {
  return crew.started && !crew.done && crew.party.alongside;
}

/** At work, or done and the float hand still to step back up onto the deck (not while he is stuck out there). */
function crewBusy(crew) {
  return crewAtWork(crew) || (crew.done && !crew.stuck && !crewClear(crew));
}

/**
 * Complete: the rest of the work at once (shared/finish-model.js), the aircraft lying where it lies: every piece
 * through the chain to where it goes (the cabin, or its place on the stack) and the float hand back up on the deck.
 * -> true when the last piece is there (false: no work was under way, or the float no longer lies against the deck
 * and the rest waits for it).
 */
export function finishCrew(crew, env) {
  if (!crewAtWork(crew)) return false;
  playToEnd(dt => stepCrew(crew, env, dt), () => !crewBusy(crew));
  return crew.done;
}
