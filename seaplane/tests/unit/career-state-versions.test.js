// The versions of the work game's state behind "Rewind 30 s" (js/features/career/state-versions-model.js,
// ARCHITECTURE 4.18 *A rewind takes the whole world back*): the comparison, the copies, a version made only when the
// state changed, the numbers that move all the time kept apart, and a state made a version again.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  copyState, createVersions, readPaths, restoreInto, sameState, skipTree, writePaths,
} from '../../js/features/career/state-versions-model.js';
import { createWork } from '../../js/features/career/work-model.js';
import { assignCaptain } from '../../js/features/career/company-model.js';
import { HOME } from './helpers/captain-world.js';

function journey() {
  const work = createWork();
  Object.assign(work, { started: true, seed: 7, money: 1200, where: { x: 1, z: 2 } });
  work.hangar.fleet.push({ id: 'a2', type: 'beaver', registration: 'C-GFLA' });
  assignCaptain(work.company, 'a2', HOME, 7, 0);
  work.job = { id: 'home/3/1', dest: { id: '1,-1', x: 5, z: 6 }, skill: { kind: 'scenic', score: 88, sights: [{ x: 1, z: 2, seen: false }] } };
  work.event = { kind: 'rough', atS: 60, flownS: 12, fired: false, dockId: undefined };
  return work;
}

test('two states are the same field by field; a field more, less or other is not', () => {
  assert.equal(sameState(journey(), journey()), true);
  assert.equal(sameState({ a: NaN }, { a: NaN }), true, 'NaN is itself');
  assert.equal(sameState({ a: undefined }, { a: undefined }), true);
  assert.equal(sameState({ a: undefined }, {}), false, 'an undefined field is a field');
  assert.equal(sameState({}, { a: 1 }), false);
  assert.equal(sameState([1, 2], [1, 2, 3]), false);
  assert.equal(sameState([1, 2], { 0: 1, 1: 2 }), false, 'a list is not an object');
  assert.equal(sameState({ a: null }, { a: {} }), false);
  assert.equal(sameState({ a: 0 }, { a: false }), false);
  for (const change of [
    w => { w.money += 1; },
    w => { w.job.skill.sights[0].seen = true; },
    w => { w.company.captains[0].dock = null; },
    w => { w.company.claims.ids.push('home/3/2'); },
    w => { w.hangar.fleet.pop(); },
    w => { w.job = null; },
    w => { delete w.event.dockId; },
  ]) {
    const changed = journey();
    change(changed);
    assert.equal(sameState(journey(), changed), false, String(change));
    assert.equal(sameState(changed, journey()), false, String(change) + ', the other way round');
  }
});

test('the fields left out do not count, but must be there', () => {
  const skip = skipTree([['company', 'clockS'], ['event', 'flownS'], ['where'], ['job', 'skill', 'score']]);
  assert.deepEqual(skip, { company: { clockS: true }, event: { flownS: true }, where: true, job: { skill: { score: true } } });
  const later = journey();
  later.company.clockS += 31.5;
  later.event.flownS += 31.5;
  later.where = { x: 900, z: -40 };
  later.job.skill.score = 61;
  assert.equal(sameState(journey(), later), false);
  assert.equal(sameState(journey(), later, skip), true);
  later.company.earnedUsd += 54;
  assert.equal(sameState(journey(), later, skip), false, 'a field beside one left out still counts');
  const none = journey();
  none.event = null;
  assert.equal(sameState(journey(), none, skip), false, 'the event itself gone');
  delete later.where;
  assert.equal(sameState(journey(), later, skip), false, 'a field left out that is missing');
});

test('a copy is deep, and keeps a field that is undefined', () => {
  const work = journey();
  const copy = copyState(work);
  assert.deepEqual(copy, work);
  assert.equal('dockId' in copy.event, true);
  copy.company.captains[0].name = 'Other';
  copy.job.skill.sights.push({});
  assert.notEqual(work.company.captains[0].name, 'Other');
  assert.equal(work.job.skill.sights.length, 1);
});

test('a version is made only when the state changed, and is frozen', () => {
  const skip = skipTree([['company', 'clockS']]);
  const versions = createVersions(skip);
  const work = journey();
  const first = versions.take(work);
  assert.deepEqual(first, work);
  assert.equal(Object.isFrozen(first) && Object.isFrozen(first.company.captains[0]) && Object.isFrozen(first.hangar.fleet), true);
  for (let i = 0; i < 100; i++) {
    work.company.clockS += 0.5;
    assert.equal(versions.take(work), first, 'the same version while only the clock runs');
  }
  assert.equal(versions.made(), 1);
  work.money += 54;
  const second = versions.take(work);
  assert.notEqual(second, first);
  assert.equal(second.money, first.money + 54);
  assert.equal(first.money, 1200, 'the earlier version is as it was');
  assert.equal(versions.take(work), second);
  assert.equal(versions.made(), 2);
  versions.forget();
  assert.notEqual(versions.take(work), second);
});

test('the numbers that move all the time are read and written by their paths', () => {
  const paths = [['company', 'clockS'], ['event', 'flownS'], ['call', 'leftS'], ['job', 'skill', 'score']];
  const work = journey();
  work.company.clockS = 412.25;
  const values = readPaths(work, paths, new Array(paths.length).fill(0));
  assert.deepEqual(values, [412.25, 12, NaN, 88], 'no call now: nothing to keep');
  const other = journey();
  other.event = null; // no event in the state written to: its timer is not made up
  other.call = { state: 'offer', leftS: 3 };
  writePaths(other, paths, values);
  assert.deepEqual([other.company.clockS, other.event, other.call.leftS, other.job.skill.score], [412.25, null, 3, 88]);
});

test('a state made a version again is that state, in the same object, and the next take is that version', () => {
  const skip = skipTree([['company', 'clockS']]);
  const versions = createVersions(skip);
  const work = journey();
  const before = versions.take(work);
  const kept = copyState(work);
  // a delivery, a captain gone, a field more
  work.money += 300;
  work.job = null;
  work.company.captains.length = 0;
  work.extra = { made: 'later' };
  const after = versions.take(work);
  assert.notEqual(after, before);
  const same = restoreInto(work, before);
  versions.adopt(before);
  assert.equal(same, work, 'the object the game holds stays');
  assert.deepEqual(work, kept);
  assert.equal('extra' in work, false);
  assert.equal(Object.isFrozen(work.company), false, 'a copy: the game changes it again');
  work.company.captains[0].jobs += 1;
  assert.equal(before.company.captains[0].jobs, 0, 'and the version stays as it was');
  work.company.captains[0].jobs -= 1;
  assert.equal(versions.take(work), before, 'no new version for the state gone back to');
  assert.equal(versions.made(), 2);
});

test('comparing makes no copy: the heap grows by far less than a copy a capture', { skip: typeof globalThis.gc !== 'function' && 'run with --expose-gc to measure' }, () => {
  const work = journey();
  const versions = createVersions(skipTree([['company', 'clockS']]));
  const capture = times => {
    for (let i = 0; i < times; i++) {
      work.company.clockS += 0.5;
      versions.take(work);
    }
  };
  capture(20000); // the engine has compiled the walk
  globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  capture(20000);
  const grown = process.memoryUsage().heapUsed - before;
  assert.equal(versions.made(), 1);
  // the walk makes no object and no array. What the heap still grows by is the engine's: it boxes a number that is
  // not a small integer when the walk reads it (12 to 16 bytes, gone at the next collection; in the browser with
  // three captains at work about 550 bytes a capture: tools/measure-rewind.mjs), and under the test runner the heap
  // grows by some 90 bytes a capture whatever the state. A copy of this small journey is over 3,000 bytes
  assert.ok(grown < 20000 * 300, 'heap grown by ' + grown + ' bytes over 20,000 captures');
});

test('an object the game has frozen is a value: the version holds it, the comparison ends at it, a restore gives it back', async () => {
  const { isValue } = await import('../../js/features/career/state-versions-model.js');
  let reads = 0;
  const kept = Object.freeze({ get windKt() { reads++; return 3.5; }, weather: 'rain' });
  const state = { round: 2, cards: { a: kept, b: { windKt: 1.5, weather: 'clear' } } };
  assert.deepEqual([isValue(kept), isValue(state.cards.b), isValue(7), isValue(null)], [true, false, true, true]);
  const versions = createVersions(undefined);
  const first = versions.take(state);
  assert.equal(first.cards.a, kept, 'taken as it is');
  assert.notEqual(first.cards.b, state.cards.b, 'what can change is copied');
  const readsThen = reads;
  for (let i = 0; i < 50; i++) assert.equal(versions.take(state), first);
  assert.equal(reads, readsThen, 'comparing reads nothing of a value');
  // another value in its place is a change, though it holds the same
  state.cards.a = Object.freeze({ windKt: 3.5, weather: 'rain' });
  assert.equal(versions.take(state), first, 'the same content: the same version');
  state.cards.a = Object.freeze({ windKt: 4, weather: 'rain' });
  const second = versions.take(state);
  assert.notEqual(second, first);
  // a restore gives the value back as it is, and the rest as a copy the game can change
  versions.restore(state, first);
  assert.equal(state.cards.a, kept);
  assert.equal(Object.isFrozen(state.cards.b), false);
  state.cards.b.windKt = 9;
  assert.equal(first.cards.b.windKt, 1.5);
  assert.notEqual(versions.take(state), first);
});

test('an object frozen only at the top is no value: what is in it can change, so it is copied and compared', async () => {
  const { isValue } = await import('../../js/features/career/state-versions-model.js');
  const shallow = Object.freeze({ id: 'a', inner: { n: 1 } });
  assert.equal(isValue(shallow), false);
  const state = { held: shallow };
  const versions = createVersions(undefined);
  const first = versions.take(state);
  assert.notEqual(first.held, shallow);
  shallow.inner.n = 2;
  const second = versions.take(state);
  assert.notEqual(second, first, 'the change in it is seen');
  assert.equal(first.held.inner.n, 1, 'and the version kept what it was');
  versions.restore(state, first);
  assert.equal(state.held.inner.n, 1);
  assert.notEqual(state.held, first.held, 'a copy, not the version\'s own frozen object');
});
