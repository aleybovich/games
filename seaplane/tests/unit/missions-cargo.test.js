// A load carried by two dock hands (js/features/missions/cargo/): the carry pose holds a piece at the hands, the
// pallet stands clear on each kind of deck, and the work goes on only with a float against the dock: every piece
// goes in (or comes out onto the stack) at a walking pace, feet on the boards, the engine held stopped while a
// hand works at the float, and handed back when the aircraft goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HIP_HEIGHT_M } from '../../js/features/missions/rescue/body-model.js';
import { POSE_KEYS } from '../../js/features/missions/rescue/pose-model.js';
import { cabinDeck, homeDeck, outpostDeck } from '../../js/features/missions/rescue/deck-model.js';
import { DOING } from '../../js/features/missions/rescue/journey-model.js';
import { GRIP_M, handsOf, liftDepthFor, liftReach, writeCarry, writeLift, writeReach } from '../../js/features/missions/cargo/carry-pose-model.js';
import {
  PALLET, PIECES, PIECES_MAX, PIECES_MIN, kindOf, palletSize, palletSpot, palletToDeck, pieceCount, restSpot, stackSlots,
} from '../../js/features/missions/cargo/stack-model.js';
import {
  CREW, MODE, PIECE, createCrew, crewClear, crewWantsEngineStopped, crewWantsMooring, deckLocal, handsAt, pieceAt, piecesToGo,
  startCrew, stepCrew,
} from '../../js/features/missions/cargo/crew-model.js';
import { seededRand } from './helpers/fake-terrain.js';

const DT = 1 / 60;
const FLAT = () => 0;

function standing() {
  const pose = {};
  for (const key of POSE_KEYS) pose[key] = 0;
  pose.pelvisY = HIP_HEIGHT_M;
  return pose;
}

/* ---------- the carry pose ---------- */

test('carrying: the hands in front at the waist, a piece\'s width apart', () => {
  const pose = standing();
  writeCarry(pose, 1);
  const hands = handsOf(pose, {});
  assert.ok(hands.y > 0.9 && hands.y < 1.2, 'at the waist: ' + hands.y);
  assert.ok(hands.z > 0.25 && hands.z < 0.5, 'in front: ' + hands.z);
  assert.ok(Math.abs(hands.x) < 0.02, 'in the middle');
  assert.ok(hands.apartM > 0.24 && hands.apartM < 0.4, 'a piece between them: ' + hands.apartM);
  for (const kind of Object.keys(PIECES)) assert.ok(PIECES[kind].widthM <= hands.apartM + 0.04, kind + ' fits between the palms');
  assert.ok(GRIP_M > 0.25 && GRIP_M < 0.4);
});

test('reaching: the hands go up and out, to the door sill or the hands of the other', () => {
  const carry = handsOf(standingCarry(), {});
  const pose = standing();
  writeReach(pose, 1);
  const reach = handsOf(pose, {});
  assert.ok(reach.z > carry.z + 0.15, 'further out');
  assert.ok(reach.y > carry.y, 'higher');
});

function standingCarry() {
  const pose = standing();
  writeCarry(pose, 1);
  return pose;
}

test('lifting: crouched far enough that the hands reach a piece on the pallet, and none lower than the pallet', () => {
  const scale = CREW.SCALE;
  for (const heightM of [PALLET.heightM + 0.15, 0.45, 0.7, 0.95]) {
    const depth = liftDepthFor(heightM, scale);
    assert.ok(depth >= 0 && depth <= 1, 'depth ' + depth);
    const pose = standingCarry();
    writeLift(pose, depth);
    const hands = handsOf(pose, {});
    if (depth > 0 && depth < 1) assert.ok(Math.abs(hands.y * scale - heightM) < 0.03, `hands at ${hands.y * scale} for ${heightM}`);
    assert.ok(liftReach(depth, scale) > 0.2, 'in front of the feet');
  }
  assert.ok(liftDepthFor(1.2, scale) < 1e-4, 'a high piece is taken standing');
});

/* ---------- the stack ---------- */

test('a load comes in 3 to 10 pieces of its kinds, in turn', () => {
  assert.equal(pieceCount(60, 50), PIECES_MIN);
  assert.equal(pieceCount(300, 50), 6);
  assert.equal(pieceCount(2000, 50), PIECES_MAX);
  assert.equal(pieceCount(0, 50), 0);
  assert.deepEqual([0, 1, 2].map(i => kindOf(['sack', 'carton'], i)), ['sack', 'carton', 'sack']);
  assert.equal(kindOf(['anvil'], 0), 'crate');
});

test('the stack: one row, layer on layer, no piece over another\'s middle in the air and none above the top', () => {
  for (const kinds of [['crate'], ['bundle'], ['bottle'], ['sack', 'carton'], ['keg']]) {
    for (let count = PIECES_MIN; count <= PIECES_MAX; count++) {
      const slots = stackSlots(count, kinds);
      assert.equal(slots.length, count);
      const size = palletSize(count, kinds);
      for (const slot of slots) {
        assert.ok(Math.abs(slot.x) + slot.widthM / 2 <= size.widthM / 2 + 1e-6, 'on the pallet across');
        assert.ok(slot.y + slot.heightM <= PALLET.stackTopM + 0.6, 'not too high: ' + (slot.y + slot.heightM));
        if (slot.y > 0) assert.ok(slots.some(below => below !== slot && Math.abs(below.x - slot.x) < 0.01 && below.y < slot.y), 'stands on another');
      }
    }
  }
});

const DECKS = {
  cabin: cabinDeck({ dockX: -400, dockZ: 250, waterAngle: 0.6, deckY: 1.1, dockLengthM: 6 }),
  home: homeDeck({ x: 60, z: -90, heading: 0.8 }),
  pier: outpostDeck({ x: 1075, z: 500, facing: Math.PI / 2 }),
};

function onRects(deck, x, z, marginM) {
  return deck.rects.some(r => x >= r.x0 + marginM && x <= r.x1 - marginM && z >= r.z0 + marginM && z <= r.z1 - marginM);
}

test('the pallet and the hands\' idle places are on the boards, clear of the clutter and the places people wait', () => {
  for (const name of ['cabin', 'home']) {
    const deck = DECKS[name];
    const spot = palletSpot(deck);
    const size = palletSize(PIECES_MAX, ['bundle']);
    const corner = {};
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      palletToDeck(spot, sx * size.widthM / 2, sz * size.depthM / 2, corner);
      assert.ok(onRects(deck, corner.x, corner.z, 0.02), `${name}: a pallet corner on the deck (${corner.x.toFixed(2)}, ${corner.z.toFixed(2)})`);
      for (const [cx, cz, r] of deck.clutter) assert.ok(Math.hypot(corner.x - cx, corner.z - cz) > r, name + ': clear of the clutter');
    }
    for (const wait of deck.waits) assert.ok(Math.hypot(wait.x - spot.x, wait.z - spot.z) > 1, name + ': clear of the places people wait');
    for (const index of [0, 1, 2, 3]) {
      const rest = restSpot(deck, index);
      assert.ok(onRects(deck, rest.x, rest.z, 0.2), `${name}: hand ${index} idles on the deck`);
      for (const other of [0, 1, 2, 3].filter(i => i > index)) {
        const there = restSpot(deck, other);
        assert.ok(Math.hypot(rest.x - there.x, rest.z - there.z) > 0.9, `${name}: hands ${index} and ${other} idle apart`);
      }
    }
  }
});

/* ---------- the work ---------- */

/** The aircraft lying against a deck: at (lx, lz) of the deck's axes, turned `off` from facing the shore. */
function lying(deck, lx, lz, off) {
  const c = Math.cos(deck.facing);
  const s = Math.sin(deck.facing);
  return { x: deck.x + lx * c + lz * s, y: 2.2, z: deck.z - lx * s + lz * c, yaw: deck.facing + Math.PI + off, pitch: 0.03, speed: 0, onWater: true };
}

/** Where each deck's float lies against it. */
const ALONGSIDE = { cabin: [0, -4.0, Math.PI / 2], home: [0, 0, Math.PI], pier: [-3.3, -11, 0] };
/** The home pontoon with the aircraft's nose 4.5 degrees out from it (as it lay in the game on a breezy day). */
const ASKEW = [0, 0, Math.PI + 0.08];

function crewAt(name, mode, count = 5, lie = ALONGSIDE[name]) {
  const deck = DECKS[name];
  const crew = createCrew({ count, kinds: ['crate', 'carton'], mode, deck, rand: seededRand(7), waveAt: FLAT });
  const env = { waveAt: FLAT, timeS: 0, plane: lying(deck, ...lie), wind: null };
  return { crew, env, deck };
}

/** Steps the crew `seconds`, or until done(); each() after every step. -> the seconds it took. */
function work(crew, env, seconds, done, each) {
  let t = 0;
  for (; t < seconds && !(done && done()); t += DT) {
    env.timeS += DT;
    stepCrew(crew, env, DT);
    if (each) each();
  }
  return t;
}

for (const mode of [MODE.LOAD, MODE.UNLOAD]) {
  test(`${mode}: every piece goes, at a working pace, at the cabin dock, the home pontoon and an outpost pier`, () => {
    for (const name of ['cabin', 'home', 'pier']) {
      const { crew, env } = crewAt(name, mode);
      startCrew(crew);
      const took = work(crew, env, 200, () => crew.done);
      assert.equal(crew.done, true, `${name}: done in ${took.toFixed(0)} s`);
      assert.equal(piecesToGo(crew), 0);
      const where = mode === MODE.LOAD ? PIECE.ABOARD : PIECE.STACK;
      assert.ok(crew.pieces.every(piece => piece.state === where), name + ': all ' + where);
      assert.ok(took > 5 * 4 && took < 5 * 20, `${name}: ${took.toFixed(1)} s for 5 pieces`);
      work(crew, env, 15, () => crewClear(crew));
      assert.equal(crewClear(crew), true, name + ': the float hand back on the dock');
      assert.equal(crewWantsEngineStopped(crew), false, name + ': the engine is the pilot\'s again');
    }
  });
}

/** The order the pieces arrive in (their index), as each gets where the work takes it. */
function watchArrivals(crew, arrived) {
  const where = crew.mode === MODE.LOAD ? PIECE.ABOARD : PIECE.STACK;
  crew.pieces.forEach((piece, index) => {
    if (piece.state === where && !arrived.includes(index)) arrived.push(index);
  });
}

for (const mode of [MODE.LOAD, MODE.UNLOAD]) {
  test(`${mode}: four hands in a chain, eight pieces flowing at about 3 to 4 s apiece, in their order, a pass apart`, () => {
    // askew: the float lies nearest the pontoon well aft of the door, but the chain still meets it at the door
    for (const [name, most, lie] of [['cabin', 3.6], ['home', 4.4], ['home', 4.6, ASKEW]]) {
      const { crew, env } = crewAt(name, mode, 8, lie);
      assert.equal(crew.party.members.length, 4, 'four hands');
      startCrew(crew);
      const arrived = [];
      const firstLast = [];
      let closest = Infinity;
      work(crew, env, 200, () => crew.done, () => {
        const before = arrived.length;
        watchArrivals(crew, arrived);
        if (arrived.length > before) firstLast[arrived.length === 1 ? 0 : 1] = env.timeS;
        const ms = crew.party.members;
        for (let i = 0; i < ms.length; i++) {
          for (let j = i + 1; j < ms.length; j++) closest = Math.min(closest, Math.hypot(ms[i].x - ms[j].x, ms[i].z - ms[j].z, ms[i].baseY - ms[j].baseY));
        }
      });
      assert.equal(crew.done, true, name);
      // loading the top of the stack goes first; unloading the bottom layer is set down first (the cabin's first out)
      const order = mode === MODE.LOAD ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
      assert.deepEqual(arrived, order, `${name}: the pieces keep their order`);
      const each = (firstLast[1] - firstLast[0]) / 7;
      assert.ok(each > 2 && each < most, `${name}: ${each.toFixed(2)} s a piece`);
      assert.ok(closest > 0.55, `${name}: the hands ${closest.toFixed(2)} m apart at the closest`);
    }
  });
}

test('the aircraft is held to the dock while the hands work at its float, and let go when they are done', () => {
  const { crew, env } = crewAt('cabin', MODE.LOAD);
  assert.equal(crewWantsMooring(crew), false, 'not before the work is asked for');
  startCrew(crew);
  let held = false;
  work(crew, env, 200, () => crew.done, () => {
    if (crew.party.members[1].frame === crew.party.craft) {
      assert.equal(crewWantsMooring(crew), true, 'a hand on the float: held');
      held = true;
    }
  });
  assert.ok(held);
  work(crew, env, 15, () => crewClear(crew));
  assert.equal(crewWantsMooring(crew), false, 'done: let go');
});

test('nothing is unloaded before UNLOAD; a load waits for a float against the dock', () => {
  const unload = crewAt('cabin', MODE.UNLOAD);
  work(unload.crew, unload.env, 20);
  assert.equal(unload.crew.moved, 0);
  assert.equal(crewWantsEngineStopped(unload.crew), false);

  const load = crewAt('cabin', MODE.LOAD);
  load.env.plane = lying(load.deck, 0, -30, Math.PI / 2); // off at the berth, far from the boards
  startCrew(load.crew);
  work(load.crew, load.env, 30);
  assert.equal(load.crew.moved, 0, 'nothing goes in with the float 30 m off');
  assert.equal(crewWantsEngineStopped(load.crew), false);
  load.env.plane = lying(load.deck, ...ALONGSIDE.cabin);
  work(load.crew, load.env, 200, () => load.crew.done);
  assert.equal(load.crew.done, true, 'laid against the dock, it all goes in');
});

test('the dock hands walk at a person\'s pace with their feet on the boards (but for a step down); a piece is where the hands are', () => {
  const { crew, env, deck } = crewAt('cabin', MODE.LOAD);
  startCrew(crew);
  const last = crew.party.members.map(m => ({ x: m.x, z: m.z }));
  const local = {};
  const hands = {};
  const place = {};
  let fastest = 0;
  work(crew, env, 200, () => crew.done, () => {
    crew.party.members.forEach((member, i) => {
      fastest = Math.max(fastest, Math.hypot(member.x - last[i].x, member.z - last[i].z) / DT);
      last[i].x = member.x;
      last[i].z = member.z;
      if (member.frame !== crew.party.dock || member.doing === DOING.MOVE) return; // a step across the gap is in the air
      deckLocal(crew, member.x, member.z, local);
      assert.ok(onRects(deck, local.x, local.z, -0.05), `hand ${i} on the boards (${local.x.toFixed(2)}, ${local.z.toFixed(2)})`);
    });
    crew.pieces.forEach((piece, index) => {
      if (piece.state !== PIECE.HELD) return;
      pieceAt(crew, index, place);
      handsAt(crew.party.members[piece.holder], hands);
      assert.ok(Math.hypot(place.x - hands.x, place.y - hands.y, place.z - hands.z) < 1e-6, 'held at the hands');
    });
  });
  assert.equal(crew.done, true);
  assert.ok(fastest < 2.2, 'never faster than a long stride: ' + fastest.toFixed(2) + ' m/s');
});

test('the engine is held while a hand works at the float; drifted off, it is given back to bring the float back', () => {
  const { crew, env, deck } = crewAt('cabin', MODE.LOAD);
  startCrew(crew);
  let held = false;
  const floatHand = crew.party.members[1];
  work(crew, env, 120, () => floatHand.frame === crew.party.craft && floatHand.doing !== DOING.MOVE, () => {
    held = held || crewWantsEngineStopped(crew);
  });
  assert.equal(floatHand.frame, crew.party.craft, 'the float hand is down on the float');
  assert.equal(held, true, 'held while they work alongside');
  const movedBefore = crew.moved;
  env.plane = lying(deck, 0, -12, Math.PI / 2); // the aircraft drifts off with a hand on the float
  work(crew, env, CREW.WAIT_S + 8);
  assert.equal(crew.stuck, true, 'the hand on the float waits for the deck');
  assert.equal(crewWantsEngineStopped(crew), false, 'the pilot may motor back');
  env.plane = lying(deck, ...ALONGSIDE.cabin);
  work(crew, env, 200, () => crew.done);
  assert.equal(crew.done, true, 'back against the dock, the work goes on');
  assert.ok(crew.moved >= movedBefore);
});
