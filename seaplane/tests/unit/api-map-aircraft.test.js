// The other aircraft the nav map knows of and the chase (js/api/map-aircraft.js): the features' lists read into
// records, picking one, following it, and how a chase ends (dropped, cleared, wrecked, moored and gone, out of range,
// a far captain taken off the map); a chase goes on when a captain's aircraft comes into the world or leaves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/map-aircraft.js');

function setUp() {
  const events = [];
  const store = api.createMapAircraft(e => events.push(e));
  return { store, events };
}

const beaver = over => Object.assign({
  id: 'traffic-1', type: 'Beaver', registration: 'LN-ABC', x: 100, y: 300, z: -200, headingDeg: 75, speedKt: 95, onWater: false, crashed: false,
}, over);

test('the lists of every feature are read into records; an entry with no place is left out', () => {
  const { store } = setUp();
  const traffic = [beaver(), beaver({ id: 'traffic-2', registration: 'C-FKDL', x: NaN })];
  const company = [{ id: 'captain:c1', name: 'Aino', type: 'Sea Eagle', registration: 'C-GABC', x: 5, z: 6, live: false, color: 'teal' },
    { id: 'captain:c2', name: 'Bo', x: 1, z: 2, shown: false }];
  store.add(() => traffic);
  store.add(() => company);
  const list = store.read();
  assert.deepEqual(list.map(a => a.id), ['traffic-1', 'captain:c1']);
  assert.deepEqual({ ...list[0] }, {
    id: 'traffic-1', name: '', type: 'Beaver', registration: 'LN-ABC', color: '', x: 100, y: 300, z: -200, headingDeg: 75, speedKt: 95,
    onWater: false, crashed: false, live: true, shortcut: false, tag: '',
  });
  assert.deepEqual([list[1].name, list[1].live, list[1].y, list[1].speedKt, list[1].color], ['Aino', false, 0, 0, 'teal']);
});

test('the entries with a button in the map\'s title bar: listed with a place or without one, with their tag', () => {
  const { store } = setUp();
  const company = [
    { id: 'captain:c1', name: 'Aino', tag: 'Ai', model: 'seaeagle', type: 'Sea Eagle', registration: 'C-GABC', x: 5, z: 6, live: false, color: 'teal', shortcut: true },
    { id: 'captain:c2', name: 'Bo', x: 1, z: 2, shown: false, shortcut: true },
  ];
  store.add(() => [beaver()]);
  store.add(() => company);
  const buttons = store.shortcuts();
  assert.deepEqual(buttons.map(b => ({ ...b })), [
    { id: 'captain:c1', name: 'Aino', tag: 'Ai', model: 'seaeagle', type: 'Sea Eagle', registration: 'C-GABC', color: 'teal', placed: true, x: 5, z: 6 },
    { id: 'captain:c2', name: 'Bo', tag: 'B', model: '', type: '', registration: '', color: '', placed: false, x: 0, z: 0 },
  ], 'the traffic has no button; a captain with no place now keeps its button; the tag is the name\'s first letter when none is given');
  company[0].x = 700;
  assert.equal(store.shortcuts(), buttons, 'the array is reused');
  assert.equal(buttons[0].x, 700);
  const records = store.read();
  assert.deepEqual(records.map(a => [a.id, a.shortcut, a.tag]), [['traffic-1', false, ''], ['captain:c1', true, 'Ai']], 'the records carry the tag for the rim mark');
  company.length = 0;
  assert.deepEqual(store.shortcuts(), []);
});

test('a list taken away is read no more; a list that throws counts as empty', () => {
  const { store } = setUp();
  const remove = store.add(() => [beaver()]);
  store.add(() => {
    throw new Error('broken');
  });
  assert.equal(store.read().length, 1);
  remove();
  assert.equal(store.read().length, 0);
  assert.throws(() => store.add(null), TypeError);
});

test('the records are reused: a second read makes no new ones', () => {
  const { store } = setUp();
  store.add(() => [beaver()]);
  const first = store.read();
  assert.equal(store.read(), first);
  assert.equal(store.read()[0], first[0]);
});

test('picking an aircraft chases it and tells; following gives it as it is now', () => {
  const { store, events } = setUp();
  const a = beaver();
  store.add(() => [a]);
  assert.equal(store.chased(), null);
  assert.equal(store.chase('traffic-1'), true);
  assert.equal(store.chasedId(), 'traffic-1');
  assert.deepEqual(events.map(e => [e.id, e.reason, e.aircraft.registration]), [['traffic-1', 'picked', 'LN-ABC']]);
  a.x = 500;
  a.speedKt = 80;
  const now = store.follow();
  assert.deepEqual([now.x, now.speedKt], [500, 80]);
  assert.equal(store.chased().x, 500);
  assert.equal(store.chase('traffic-1'), true, 'picked again: still chased');
  assert.equal(events.length, 1, 'and told once');
});

test('an aircraft that is not there, or a wreck, cannot be picked', () => {
  const { store, events } = setUp();
  store.add(() => [beaver({ crashed: true })]);
  assert.equal(store.chase('nobody'), false);
  assert.equal(store.chase('traffic-1'), false);
  assert.equal(store.chasedId(), null);
  assert.equal(events.length, 0);
});

test('the pilot drops the chase; picking another one drops the first', () => {
  const { store, events } = setUp();
  store.add(() => [beaver(), beaver({ id: 'traffic-2', registration: 'C-FKDL' })]);
  store.chase('traffic-1');
  store.chase('traffic-2');
  assert.deepEqual(events.map(e => [e.id, e.reason]), [['traffic-1', 'picked'], [null, 'dropped'], ['traffic-2', 'picked']]);
  store.chase(null);
  assert.equal(store.chasedId(), null);
  assert.deepEqual(events[3].reason, 'dropped');
  assert.equal(events[3].aircraft.registration, 'C-FKDL');
  store.drop();
  assert.equal(events.length, 4, 'nothing to drop: nothing told');
});

test('the chase ends by itself: out of range in the air, moored and gone on the water, wrecked', () => {
  for (const [last, reason] of [[{ onWater: false }, 'left'], [{ onWater: true, y: 0 }, 'moored']]) {
    const { store, events } = setUp();
    const list = [beaver(last)];
    store.add(() => list);
    store.chase('traffic-1');
    assert.ok(store.follow());
    list.length = 0;
    assert.equal(store.follow(), null);
    assert.deepEqual([events[1].id, events[1].reason, events[1].aircraft.registration], [null, reason, 'LN-ABC']);
    assert.equal(store.follow(), null);
    assert.equal(events.length, 2, 'told once');
  }
  const { store, events } = setUp();
  const a = beaver();
  store.add(() => [a]);
  store.chase('traffic-1');
  a.crashed = true;
  assert.equal(store.follow(), null);
  assert.equal(events[1].reason, 'wrecked');
  assert.equal(store.chasedId(), null);
});

test('a captain is chased near and far: the chase goes on when its aircraft comes into the world and leaves it', () => {
  const { store, events } = setUp();
  const captain = { id: 'captain:c1', name: 'Aino', type: 'Beaver', registration: 'C-GABC', x: 9000, y: 400, z: 0, speedKt: 95, live: false };
  const list = [captain];
  store.add(() => list);
  assert.equal(store.chase('captain:c1'), true);
  assert.equal(store.follow().live, false);
  Object.assign(captain, { live: true, x: 4400, y: 395 });
  assert.deepEqual([store.follow().live, store.follow().x], [true, 4400]);
  Object.assign(captain, { live: false, x: 6600 });
  assert.equal(store.follow().x, 6600);
  assert.equal(events.length, 1, 'no end, no second start');
  // between two flights its entry has no place for a moment: the chase waits, and goes on when it has one again
  captain.shown = false;
  assert.equal(store.follow(), null);
  assert.equal(store.chasedId(), 'captain:c1');
  assert.equal(events.length, 1);
  Object.assign(captain, { shown: true, x: 7000 });
  assert.equal(store.follow().x, 7000);
  list.length = 0; // the captain's aircraft was taken back
  assert.equal(store.follow(), null);
  assert.equal(events[1].reason, 'gone');
});

test('the end of the flight clears the chase without a note\'s reason', () => {
  const { store, events } = setUp();
  store.add(() => [beaver()]);
  store.chase('traffic-1');
  store.clear();
  assert.deepEqual([events[1].id, events[1].reason], [null, 'cleared']);
  assert.equal(store.chased(), null);
});

test('a feature tells that an aircraft is lost: a chase of it ends with that reason, no other chase does', () => {
  const { store, events } = setUp();
  const list = [beaver(), { id: 'captain:c1', name: 'Aino', x: 1, z: 2 }];
  store.add(() => list);
  store.chase('captain:c1');
  assert.equal(store.lost('traffic-1', 'wrecked'), false, 'not the one chased');
  assert.equal(store.chasedId(), 'captain:c1');
  list.pop(); // the company takes the captain off its list the moment the aircraft is a wreck
  assert.equal(store.lost('captain:c1', 'wrecked'), true);
  assert.deepEqual([events[1].id, events[1].reason, events[1].aircraft.name], [null, 'wrecked', 'Aino']);
  assert.equal(store.follow(), null);
  assert.equal(events.length, 2, 'told once');
  store.chase('traffic-1');
  assert.equal(store.lost('traffic-1', 'no such reason'), true);
  assert.equal(events[events.length - 1].reason, 'gone');
});

/** The moment now, as a rewind keeps it (the state the core registers). */
function moment(store) {
  const slot = store.rewindState.create();
  store.rewindState.capture(slot);
  return slot;
}

/** A rewind to `slot`'s moment: what the core does (the restore of the state kept, then `rewound` on the event). */
function rewindTo(store, slot) {
  store.rewindState.restore(slot);
  return store.rewound();
}

test('with no rewind there is nothing to settle', () => {
  const { store } = setUp();
  store.add(() => [beaver()]);
  store.chase('traffic-1');
  assert.equal(store.rewound(), null);
  assert.equal(store.chasedId(), 'traffic-1');
});

test('after a rewind a chase that a wreck ended since is on again when its aircraft is back, with no note', () => {
  const { store, events } = setUp();
  const list = [beaver()];
  store.add(() => list);
  const before = moment(store); // the pilot picks it after this moment: the pick is the pilot's and stays
  store.chase('traffic-1');
  const chasing = moment(store);
  list[0].crashed = true;
  assert.equal(store.follow(), null);
  assert.deepEqual(events.slice(-1).map(e => [e.id, e.reason]), [[null, 'wrecked']]);
  // the rewind: the aircraft flies again
  list[0].crashed = false;
  assert.equal(rewindTo(store, chasing), 'restored');
  assert.equal(store.chasedId(), 'traffic-1');
  assert.deepEqual(events.slice(-1).map(e => [e.id, e.reason]), [['traffic-1', 'picked']]);
  assert.equal(store.follow().id, 'traffic-1', 'and it is followed again');
  assert.equal(store.rewound(), null, 'settled once');
  // wrecked again, and back to before the pilot picked it: the same
  list[0].crashed = true;
  store.follow();
  list[0].crashed = false;
  assert.equal(rewindTo(store, before), 'restored');
  assert.equal(store.chasedId(), 'traffic-1');
});

test('a chase that ended before the moment gone back to stays ended', () => {
  const { store } = setUp();
  const list = [beaver()];
  store.add(() => list);
  store.chase('traffic-1');
  list[0].crashed = true;
  store.follow();
  const later = moment(store); // the wreck is older than this moment
  list[0].crashed = false;
  assert.equal(rewindTo(store, later), null);
  assert.equal(store.chasedId(), null);
});

test('after a rewind: a feature\'s loss is taken back too; a wreck that is still a wreck, or an aircraft not back, is not chased', () => {
  const { store } = setUp();
  let list = [{ id: 'captain:c1', name: 'Aino', x: 1, z: 2 }];
  store.add(() => list);
  store.chase('captain:c1');
  const chasing = moment(store);
  list = [];
  assert.equal(store.lost('captain:c1', 'wrecked'), true);
  assert.equal(rewindTo(store, chasing), null, 'the captain is not there after the rewind: no chase');
  list = [{ id: 'captain:c1', name: 'Aino', x: 1, z: 2, crashed: true }];
  assert.equal(rewindTo(store, chasing), null, 'still a wreck at that moment');
  list = [{ id: 'captain:c1', name: 'Aino', x: 1, z: 2, shown: false }];
  assert.equal(rewindTo(store, chasing), 'restored', 'there again, with no place for now: the chase waits for it');
  assert.equal(store.chasedId(), 'captain:c1');
});

test('after a rewind the pilot\'s own choice stays: a chase dropped stays dropped, one picked since goes on', () => {
  const { store, events } = setUp();
  const list = [beaver(), beaver({ id: 'traffic-2' })];
  store.add(() => list);
  store.chase('traffic-1');
  const chasing = moment(store);
  store.drop();
  assert.equal(rewindTo(store, chasing), null);
  assert.equal(store.chasedId(), null, 'dropped by the pilot: not picked again');
  const none = moment(store);
  store.chase('traffic-2');
  const told = events.length;
  assert.equal(rewindTo(store, none), null, 'picked after that moment, and the aircraft is in that world');
  assert.equal(store.chasedId(), 'traffic-2');
  assert.equal(events.length, told, 'nothing told');
});

test('after a rewind a chase of an aircraft that came later ends with no note', () => {
  const { store, events } = setUp();
  const list = [];
  store.add(() => list);
  const before = moment(store);
  list.push(beaver());
  store.chase('traffic-1');
  list.length = 0; // the world gone back to has no such aircraft
  assert.equal(rewindTo(store, before), 'ended');
  assert.equal(store.chasedId(), null);
  assert.deepEqual(events.slice(-1).map(e => [e.id, e.reason]), [[null, 'cleared']], 'the reason that has no note');
});
