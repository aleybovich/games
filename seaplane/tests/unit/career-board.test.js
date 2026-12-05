// Work mode W2: boards on the game clock, the jobs on them and the random series behind them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_LANES, BOARD_SLOT_H, BOARD_STEADY_LANES, BOARD_TAKEN_SHOWN_H, PASSENGER_KG, PASSENGER_MAX_SEATS,
  PASSENGER_MIN_SEATS, SUPPLY_MAX_KG, SUPPLY_MIN_KG,
} from '../../js/features/career/config.js';
import { boardAt, findOpenJob, jobId, laneOffsetH, postingAt, slotAt } from '../../js/features/career/board-model.js';
import { cargoText, distanceKm, jobTitle, loadText } from '../../js/features/career/job-model.js';
import { quotePay } from '../../js/features/career/pay-model.js';
import { hashString, mixSeed, randomInt, seededRandom } from '../../js/features/career/rand-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0 };
const DESTINATIONS = [
  { id: '1,-1', name: 'Heron Arm', x: 1300, z: -600 },
  { id: '-3,-1', name: 'Lindvik Cabin', x: -2200, z: -500 },
  { id: '2,0', name: 'Alder Cove', x: 2600, z: 900 },
  { id: '0,-5', name: 'Seal Bight', x: 300, z: -4800 },
];

function board(clockH, extra = {}) {
  return Object.assign({ seed: 12345, site: HOME, destinations: DESTINATIONS, clockH, taken: {} }, extra);
}

test('random: the hash of a string and the seeded series are repeatable and in range', () => {
  assert.equal(hashString('home'), hashString('home'));
  assert.notEqual(hashString('1,-1'), hashString('-1,1'));
  assert.notEqual(mixSeed(1, 2, 3), mixSeed(3, 2, 1));
  const a = seededRandom(77);
  const b = seededRandom(77);
  for (let i = 0; i < 200; i++) {
    const value = a();
    assert.equal(value, b());
    assert.ok(value >= 0 && value < 1);
  }
  const rand = seededRandom(5);
  for (let i = 0; i < 200; i++) {
    const n = randomInt(rand, 2, 4);
    assert.ok(n >= 2 && n <= 4 && Number.isInteger(n));
  }
});

test('lanes are staggered so jobs come and go one at a time', () => {
  for (let lane = 1; lane < BOARD_LANES; lane++) assert.ok(laneOffsetH(lane) > laneOffsetH(lane - 1));
  assert.ok(laneOffsetH(BOARD_LANES - 1) < BOARD_SLOT_H);
  assert.equal(slotAt(0, 0), 0);
  assert.equal(slotAt(0, BOARD_SLOT_H - 0.001), 0);
  assert.equal(slotAt(0, BOARD_SLOT_H), 1);
  assert.equal(jobId('home', 2, 7), 'home/2/7');
});

test('the same seed, dock and clock always give the same board; another seed another', () => {
  const first = boardAt(board(3.3));
  const again = boardAt(board(3.3));
  assert.deepEqual(again, first);
  const other = boardAt(board(3.3, { seed: 999 }));
  assert.notDeepEqual(other.open.map(job => job.id + job.kg + job.dest.id), first.open.map(job => job.id + job.kg + job.dest.id));
});

test('a board holds 3 to 6 jobs at every moment over two game days', () => {
  const counts = new Set();
  for (let clockH = 0; clockH < 48; clockH += 0.1) {
    const open = boardAt(board(clockH)).open;
    assert.ok(open.length >= BOARD_STEADY_LANES && open.length <= BOARD_LANES, `${open.length} jobs at ${clockH} h`);
    counts.add(open.length);
  }
  assert.ok(counts.size >= 3, 'the number of jobs varies: ' + [...counts]);
});

test('every job is a well-formed supply run or passenger job to another dock, paid by the formula', () => {
  const kinds = { supply: 0, passengers: 0 };
  for (let clockH = 0; clockH < 200; clockH += 1.7) {
    for (const job of boardAt(board(clockH)).open) {
      kinds[job.kind]++;
      assert.notEqual(job.dest.id, HOME.id);
      assert.ok(DESTINATIONS.some(dest => dest.id === job.dest.id));
      assert.equal(job.origin.id, 'home');
      assert.equal(job.distanceKm, distanceKm(HOME, job.dest));
      assert.ok(job.postedH <= clockH && clockH < job.closesH);
      assert.ok(Math.abs(job.hoursLeft - (job.closesH - clockH)) < 1e-9);
      assert.ok(job.hoursLeft <= BOARD_SLOT_H);
      if (job.kind === 'supply') {
        assert.ok(job.kg >= SUPPLY_MIN_KG && job.kg <= SUPPLY_MAX_KG && job.kg % 10 === 0, String(job.kg));
        assert.equal(job.seats, 0);
        assert.equal(job.fixed, false);
        assert.equal(job.label, 'Supplies');
      } else {
        assert.ok(job.seats >= PASSENGER_MIN_SEATS && job.seats <= PASSENGER_MAX_SEATS);
        assert.equal(job.kg, job.seats * PASSENGER_KG);
        assert.equal(job.fixed, true);
        assert.equal(job.label, 'Passengers');
      }
      assert.equal(job.pay, quotePay(job.kind, job.distanceKm, job.kg, job.seats).totalUsd);
    }
  }
  const share = kinds.passengers / (kinds.passengers + kinds.supply);
  assert.ok(share > 0.25 && share < 0.55, 'passenger share ' + share);
});

test('a job leaves the board when its time runs out, is shown as taken a moment, and a new one is posted', () => {
  const start = boardAt(board(1));
  const steady = start.open.find(job => job.id.startsWith('home/0/'));
  assert.ok(steady, 'lane 0 always holds a job');
  const closed = boardAt(board(steady.closesH + 0.01));
  assert.equal(closed.open.some(job => job.id === steady.id), false, 'gone from the open jobs');
  assert.ok(closed.gone.some(job => job.id === steady.id), 'listed as taken by another operator');
  const next = closed.open.find(job => job.id.startsWith('home/0/'));
  assert.ok(next && next.id !== steady.id, 'the lane posted the next job');
  const later = boardAt(board(steady.closesH + BOARD_TAKEN_SHOWN_H + 0.01));
  assert.equal(later.gone.some(job => job.id === steady.id), false, 'after a while it is forgotten');
});

test('a job the player took is never on the board again; findOpenJob finds the others', () => {
  const open = boardAt(board(2)).open;
  const taken = { [open[0].id]: open[0].closesH };
  const after = boardAt(board(2, { taken }));
  assert.equal(after.open.some(job => job.id === open[0].id), false);
  assert.equal(after.open.length, open.length - 1);
  const closed = boardAt(board(open[0].closesH + 0.1, { taken }));
  assert.equal(closed.gone.some(job => job.id === open[0].id), false, 'not "taken by another operator" either');
  assert.equal(findOpenJob(board(2), open[1].id).id, open[1].id);
  assert.equal(findOpenJob(board(2, { taken }), open[0].id), null);
});

test('a dock with nowhere to send work has an empty board; the dock itself is never a destination', () => {
  assert.deepEqual(boardAt(board(5, { destinations: [] })), { open: [], gone: [] });
  assert.deepEqual(boardAt(board(5, { destinations: [HOME] })), { open: [], gone: [] });
  assert.equal(postingAt({ seed: 1, site: HOME, destinations: [HOME] }, 0, 0), null);
});

test('words for a job: title, load and cargo', () => {
  const supply = { kind: 'supply', dest: { name: 'Heron Arm' }, kg: 220, seats: 0, goods: 'Groceries' };
  const people = { kind: 'passengers', dest: { name: 'Alder Cove' }, kg: 170, seats: 2, goods: '2 anglers' };
  const one = { kind: 'passengers', dest: { name: 'Alder Cove' }, kg: 85, seats: 1, goods: 'a carpenter' };
  assert.equal(jobTitle(supply), 'Supplies · Heron Arm');
  assert.equal(jobTitle(people), 'Passengers · Alder Cove');
  assert.equal(loadText(supply), '220 kg');
  assert.equal(loadText(people), '2 seats');
  assert.equal(loadText(one), '1 seat');
  assert.equal(cargoText(supply), 'Groceries, 220 kg');
  assert.equal(cargoText(people), '2 anglers, 170 kg');
  assert.equal(distanceKm({ x: 0, z: 0 }, { x: 3000, z: 4000 }), 5);
  assert.equal(distanceKm({ x: 0, z: 0 }, { x: 1234, z: 0 }), 1.2);
});
