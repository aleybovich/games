// Jobs posted on played time (PLAN row 60, ARCHITECTURE 4.18, *Boards*): each slot of a dock's board posts a new card
// every BOARD_SLOT_S of the company's clock, out of step with the others (posting-model.js), and each card is drawn
// alone from its slot's round, to a destination of its slot's own (board-model.js `rounds`, slotDest).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_SLOT_S } from '../../js/features/career/config.js';
import { boardAt, slotDest } from '../../js/features/career/board-model.js';
import {
  isPosted, nextBoardPostS, nextPostS, readJobId, slotPhase, slotRound, slotRounds,
} from '../../js/features/career/posting-model.js';

const SEED = 7;
const SITE = { id: '3,-1', name: 'Fossli Landing', x: 0, z: 0 };
const DESTINATIONS = [
  { id: 'home', name: 'Home dock', x: 2000, z: 0 },
  { id: '4,-1', name: 'A', x: 0, z: 3000 },
  { id: '2,-2', name: 'B', x: -2500, z: 1000 },
  { id: '5,0', name: 'C', x: 4000, z: -2000 },
  { id: '1,1', name: 'D', x: 1000, z: 5000 },
];

function board(over) {
  return Object.assign({
    seed: SEED, site: SITE, destinations: DESTINATIONS, count: 3, capacity: { cargoKg: 400, seats: 4 }, payFactor: 1,
    isNew: () => false,
  }, over);
}

test('a slot posts a new card every BOARD_SLOT_S of played time, the slots of a dock out of step; at 0 all are round 0', () => {
  assert.deepEqual(slotRounds(SEED, SITE.id, 5, 0), [0, 0, 0, 0, 0], 'a new journey: the boards of before');
  const phases = [0, 1, 2].map(place => slotPhase(SEED, SITE.id, place));
  for (const phase of phases) assert.ok(phase >= 0 && phase < 1);
  assert.equal(new Set(phases).size, 3, 'out of step');
  for (let place = 0; place < 3; place++) {
    const next = nextPostS(SEED, SITE.id, place, 0);
    assert.ok(next > 0 && next <= BOARD_SLOT_S, String(next));
    assert.equal(slotRound(SEED, SITE.id, place, next - 0.01), 0);
    assert.equal(slotRound(SEED, SITE.id, place, next), 1, 'the next card');
    assert.equal(slotRound(SEED, SITE.id, place, next + BOARD_SLOT_S), 2, 'and every BOARD_SLOT_S after');
    assert.equal(nextPostS(SEED, SITE.id, place, next), next + BOARD_SLOT_S);
  }
  const nexts = [0, 1, 2].map(place => nextPostS(SEED, SITE.id, place, 40));
  assert.equal(nextBoardPostS(SEED, SITE.id, 3, 40), Math.min(...nexts), 'the board\'s next card: its first slot to post');
  assert.notEqual(slotPhase(SEED, SITE.id, 0), slotPhase(SEED + 1, SITE.id, 0), 'each journey its own schedule');
  assert.deepEqual(slotRounds(SEED, SITE.id, 3, 1234.5), slotRounds(SEED, SITE.id, 3, 1234.5), 'the same time, the same');
});

test('a card\'s id says its slot and round: it is posted until its slot posts the next card', () => {
  assert.deepEqual(readJobId('3,-1/12/0'), { siteId: '3,-1', round: 12, place: 0 });
  assert.deepEqual(readJobId('home/0/4'), { siteId: 'home', round: 0, place: 4 });
  assert.equal(readJobId('home/call/4'), null, 'a distress call');
  assert.equal(readJobId(7), null);
  const next = nextPostS(SEED, SITE.id, 1, 0);
  assert.equal(isPosted(SEED, SITE.id + '/0/1', next - 1), true);
  assert.equal(isPosted(SEED, SITE.id + '/0/1', next), false);
  assert.equal(isPosted(SEED, SITE.id + '/1/1', next), true);
  assert.equal(isPosted(SEED, 'home/call/4', 0), false);
});

test('with a round per slot each card is drawn alone; every slot in round 0 is the board of round 0', () => {
  assert.deepEqual(boardAt(board({ rounds: [0, 0, 0] })), boardAt(board({ round: 0 })), 'a new journey: the first boards of before');
  const same = boardAt(board({ rounds: [4, 4, 4] }));
  const mixed = boardAt(board({ rounds: [4, 9, 4] }));
  assert.deepEqual(mixed.map(card => card.id), [SITE.id + '/4/0', SITE.id + '/9/1', SITE.id + '/4/2']);
  assert.deepEqual(mixed[0], same[0]);
  assert.deepEqual(mixed[2], same[2], 'a slot that did not post again keeps its card');
  const later = boardAt(board({ rounds: [5, 9, 4] }));
  assert.deepEqual(later[1], mixed[1], 'another slot\'s new card never changes this one');
  assert.deepEqual(later[2], mixed[2]);
  assert.notDeepEqual(later[0], mixed[0], 'the slot that posted has a new card');
  assert.deepEqual(boardAt(board({ rounds: [5, 9, 4] })), later, 'the same rounds, the same board');
});

test('the destinations are dealt out to the slots: cards posted together go to different places, whatever their rounds', () => {
  const order = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.deepEqual([0, 1, 2].map(place => slotDest(order, 3, place, 0)), ['a', 'b', 'c'], 'round 0: the start of the order');
  assert.deepEqual([0, 1, 2, 3].map(round => slotDest(order, 3, 0, round)), ['a', 'd', 'g', 'a'], 'slot 0 goes through its own');
  assert.deepEqual([0, 1, 2].map(round => slotDest(order, 3, 1, round)), ['b', 'e', 'b']);
  assert.deepEqual([0, 1, 2].map(round => slotDest(order, 3, 2, round)), ['c', 'f', 'c']);
  // every destination is some slot's, and no two slots share one: with 3 slots and with 5
  for (const count of [3, 5]) {
    for (let n = count; n <= 12; n++) {
      const places = order.concat(['h', 'i', 'j', 'k', 'l']).slice(0, n);
      const owner = new Map();
      for (let place = 0; place < count; place++) {
        for (let round = 0; round < 2 * n; round++) {
          const dest = slotDest(places, count, place, round);
          assert.ok(!owner.has(dest) || owner.get(dest) === place, `${dest} with ${n} places and ${count} slots`);
          owner.set(dest, place);
        }
      }
      assert.equal(owner.size, n, 'every place gets work');
    }
  }
  // fewer destinations than slots: the slots left over repeat one (as a board of one round does)
  assert.deepEqual([0, 1, 2].map(place => slotDest(['a', 'b'], 3, place, 7)), ['a', 'b', 'a']);
  assert.deepEqual([0, 1, 2].map(place => slotDest(['a'], 3, place, 2)), ['a', 'a', 'a']);
});

test('on the clock a board never shows two cards to one place, and in time every place', () => {
  const seen = new Set();
  for (let clockS = 0; clockS < 40 * BOARD_SLOT_S; clockS += 20) {
    for (const count of [3, 5]) {
      const cards = boardAt(board({ count, rounds: slotRounds(SEED, SITE.id, count, clockS) }));
      assert.equal(new Set(cards.map(card => card.dest.id)).size, count, 'at ' + clockS + ' s with ' + count + ' slots');
      if (count === 3) cards.forEach(card => seen.add(card.dest.id));
    }
  }
  assert.equal(seen.size, DESTINATIONS.length, 'three slots still post work to all five places');
});
