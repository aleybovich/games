// Work: a rescue run (js/features/career/rescue-model.js): where survivors are brought to, a dock with people
// stranded on it, how many there are, what a run asks for next, its words, its weight and how it is saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESCUE_BOAT_MAX, RESCUE_DROP_MAX_M, RESCUE_MAX_M, RESCUE_MAX_PEOPLE, RESCUE_MIN_M, RESCUE_VILLAGE_REACH, SURVIVOR_KG,
} from '../../js/features/career/config.js';
import { seededRandom } from '../../js/features/career/rand-model.js';
import {
  activeRun, deckInReach, dropFor, peopleText, planRun, runGoods, runLoadKg, runLogText, runStop, runText, validRun,
} from '../../js/features/career/rescue-model.js';
import { createWork } from '../../js/features/career/work-model.js';

const deck = shape => ({ shape, dockX: 0, dockZ: 0, waterAngle: 0, deckY: 1.1, dockLengthM: 5 });
const dock = (id, name, x, z, more = {}) => Object.assign({ id, name, x, z, kind: 'cabin', deck: deck('cabin') }, more);
const HOME = dock('home', 'Home dock', 0, 0, { kind: 'home', deck: deck('home') });
const NEAR = dock('1,0', 'Alder Cove', 2000, 0);
const VILLAGE = dock('3,0', 'Heron Harbour', 3000, 0, { kind: 'village' });
const FAR = dock('8,0', 'Far Cabin', 8000, 0);
const BOAT = dock('2,1', 'A moored boat', 1500, 100, { kind: 'boat', deck: null });
const DOCKS = [FAR, VILLAGE, BOAT, NEAR, HOME];
const ADRIFT = { kind: 'boat', x: 2100, z: 300 };

test('survivors are brought to the nearest dock with a deck, or to a village not much further', () => {
  assert.equal(dropFor(DOCKS, { x: 2400, z: 0 }, null).id, '3,0', 'the village 600 m off, though Alder Cove is 400 m off');
  assert.equal(dropFor(DOCKS, ADRIFT, null).id, '1,0', 'the village is three times as far: the nearest dock');
  assert.equal(dropFor([NEAR, FAR, HOME], ADRIFT, null).id, '1,0', 'no village: the nearest');
  const drop = dropFor([NEAR, HOME], ADRIFT, null);
  assert.deepEqual(drop, { id: '1,0', name: 'Alder Cove', x: 2000, z: 0, deck: NEAR.deck }, 'what a job keeps of it');
  assert.equal(dropFor([BOAT], ADRIFT, null), null, 'a moored boat has no deck to stand on');
  assert.equal(dropFor([NEAR, HOME], { x: 2000, z: 5 }, '1,0').id, 'home', 'never the dock they are on');
  assert.equal(dropFor([FAR], { x: 8000 + RESCUE_DROP_MAX_M + 10, z: 0 }, null), null, 'none in reach');
  assert.equal(dropFor([], ADRIFT, null), null);
});

test('a village only as far as it is in reach', () => {
  const point = { x: 0, z: 0 };
  const cabin = dock('a', 'A', 1000, 0);
  const inReach = dock('v', 'V', 0, 1000 * RESCUE_VILLAGE_REACH - 10, { kind: 'village' });
  const tooFar = dock('w', 'W', 0, 1000 * RESCUE_VILLAGE_REACH + 10, { kind: 'village' });
  assert.equal(dropFor([cabin, inReach], point, null).id, 'v');
  assert.equal(dropFor([cabin, tooFar], point, null).id, 'a');
});

test('people stranded on a dock: a cabin dock in reach, not home, not a village, not one already in use', () => {
  const from = { x: 0, z: 0 };
  const rand = seededRandom(4);
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const at = deckInReach(DOCKS.concat([dock('4,0', 'Seal Bight', 0, 4000)]), from, [], rand);
    seen.add(at.id);
    assert.equal(at.kind, 'deck');
    assert.ok(at.deck && at.deck.shape === 'cabin');
    const away = Math.hypot(at.x, at.z);
    assert.ok(away >= RESCUE_MIN_M && away <= RESCUE_MAX_M, `${at.name} at ${away} m`);
  }
  assert.deepEqual([...seen].sort(), ['1,0', '4,0'], 'either of the two cabin docks in reach, by the draw');
  assert.equal(deckInReach(DOCKS, from, ['1,0'], rand), null, 'the only one is taken');
  assert.equal(deckInReach([HOME, VILLAGE, BOAT, FAR], from, [], rand), null);
  assert.equal(deckInReach(DOCKS, from, [], () => 0.999999).id, '1,0', 'a draw at the very top still picks one');
});

test('a run: one or two people in a skiff, up to three on a dock; none without a dock to bring them to', () => {
  const counts = { boat: new Set(), deck: new Set() };
  const stranded = { kind: 'deck', id: '1,0', name: 'Alder Cove', x: 2000, z: 0, deck: NEAR.deck };
  for (let seed = 1; seed <= 80; seed++) {
    const adrift = planRun(ADRIFT, DOCKS, seededRandom(seed));
    counts.boat.add(adrift.count);
    assert.deepEqual([adrift.aboard, adrift.done, adrift.at], [false, false, ADRIFT]);
    const onDeck = planRun(stranded, DOCKS, seededRandom(seed));
    counts.deck.add(onDeck.count);
    assert.notEqual(onDeck.drop.id, '1,0', 'not put ashore where they were');
  }
  assert.deepEqual([...counts.boat].sort(), [1, 2].slice(0, RESCUE_BOAT_MAX));
  assert.deepEqual([...counts.deck].sort(), [1, 2, 3].slice(0, RESCUE_MAX_PEOPLE));
  assert.equal(planRun(ADRIFT, [BOAT], seededRandom(1)), null);
  assert.equal(planRun(ADRIFT, DOCKS, () => 0.999999).count, RESCUE_BOAT_MAX, 'a draw at the very top');
});

test('what a run asks for next: the survivors, then the dock', () => {
  const run = planRun(ADRIFT, [NEAR, HOME], () => 0.6);
  assert.deepEqual(runStop(run), { x: 2100, z: 300, label: 'Survivors', step: 'pickup' });
  run.aboard = true;
  assert.deepEqual(runStop(run), { x: 2000, z: 0, label: 'Alder Cove', step: 'dest' });
  const onDeck = planRun({ kind: 'deck', id: '1,0', name: 'Alder Cove', x: 2000, z: 0, deck: NEAR.deck }, [NEAR, HOME], () => 0);
  assert.equal(runStop(onDeck).label, 'Alder Cove', 'a dock is called by its name');
});

test('the words: people, survivors, where they are, the logbook line', () => {
  assert.equal(peopleText(1), '1 person');
  assert.equal(peopleText(3), '3 people');
  const two = planRun(ADRIFT, [NEAR, HOME], () => 0.6);
  assert.equal(two.count, 2);
  assert.equal(runGoods(two), '2 survivors');
  assert.equal(runText(two), '2 people adrift');
  assert.equal(runLogText(two), '2 survivors, skiff to Alder Cove');
  const one = planRun({ kind: 'deck', id: '1,0', name: 'Alder Cove', x: 2000, z: 0, deck: NEAR.deck }, [NEAR, HOME], () => 0);
  assert.equal(runGoods(one), 'a survivor');
  assert.equal(runText(one), '1 person stranded at Alder Cove');
  assert.equal(runLogText(one), '1 survivor, Alder Cove to Home dock');
});

test('survivors weigh only while they are aboard', () => {
  const run = planRun(ADRIFT, [NEAR, HOME], () => 0.6);
  assert.equal(runLoadKg(run), 0);
  run.aboard = true;
  assert.equal(runLoadKg(run), 2 * SURVIVOR_KG);
  run.done = true;
  assert.equal(runLoadKg(run), 0, 'ashore');
  assert.equal(runLoadKg(null), 0);
});

test('the run under way: a call taken in flight (unpaid) before the rescue job in the slot (paid)', () => {
  const run = planRun(ADRIFT, [NEAR, HOME], () => 0.6);
  const other = planRun(ADRIFT, [NEAR, HOME], () => 0);
  const work = createWork();
  assert.equal(activeRun(work), null);
  work.job = { skill: { kind: 'rescue', run } };
  assert.deepEqual(activeRun(work), { run, paid: true });
  work.call = { state: 'offer', run: other };
  assert.deepEqual(activeRun(work), { run, paid: true }, 'an offer is not a run yet');
  work.call.state = 'taken';
  assert.deepEqual(activeRun(work), { run: other, paid: false });
  work.job = { skill: { kind: 'scenic', points: [] } };
  work.call = null;
  assert.equal(activeRun(work), null, 'another kind of job');
});

test('a saved run is checked: its people, where they are, where they go', () => {
  const run = planRun(ADRIFT, [NEAR, HOME], () => 0.6);
  assert.equal(validRun(JSON.parse(JSON.stringify(run))), true);
  const broken = change => {
    const copy = JSON.parse(JSON.stringify(run));
    change(copy);
    return validRun(copy);
  };
  assert.equal(broken(copy => { copy.count = 0; }), false);
  assert.equal(broken(copy => { copy.count = RESCUE_MAX_PEOPLE + 1; }), false);
  assert.equal(broken(copy => { copy.at.kind = 'raft'; }), false);
  assert.equal(broken(copy => { copy.at = { kind: 'deck', x: 1, z: 2 }; }), false, 'a deck without its shape');
  assert.equal(broken(copy => { delete copy.at.x; }), false);
  assert.equal(broken(copy => { delete copy.drop.deck; }), false);
  assert.equal(broken(copy => { copy.drop.name = 7; }), false);
  for (const bad of [null, 'run', 4, {}]) assert.equal(validRun(bad), false);
});
