// Work mode: a dock's board, the jobs on it and the random series behind them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEW_PLACE_BONUS_USD, PASSENGER_KG, SPECIAL_PAY_FACTOR, SUPPLY_MIN_KG } from '../../js/features/career/config.js';
import { boardAt, findJob, jobId } from '../../js/features/career/board-model.js';
import { cargoText, distanceKm, jobTitle } from '../../js/features/career/job-model.js';
import { quotePay } from '../../js/features/career/pay-model.js';
import { hashString, mixSeed, randomInt, seededRandom } from '../../js/features/career/rand-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0 };
const DESTINATIONS = [
  { id: '1,-1', name: 'Heron Arm', x: 1300, z: -600 },
  { id: '-3,-1', name: 'Lindvik Cabin', x: -2200, z: -500 },
  { id: '2,0', name: 'Alder Cove', x: 2600, z: 900 },
  { id: '0,-5', name: 'Seal Bight', x: 300, z: -4800 },
];
const BEAVER = { cargoKg: 400, seats: 4 };

function board(round, extra = {}) {
  return Object.assign({ seed: 12345, site: HOME, destinations: DESTINATIONS, round, count: 3, capacity: BEAVER, payFactor: 1 }, extra);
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

test('the same seed, dock and round always give the same board; another round or seed another', () => {
  assert.deepEqual(boardAt(board(4)), boardAt(board(4)));
  assert.notDeepEqual(boardAt(board(4)), boardAt(board(5)), 'a delivery brings a new board');
  assert.notDeepEqual(boardAt(board(4)), boardAt(board(4, { seed: 999 })));
  assert.notDeepEqual(boardAt(board(4)), boardAt(board(4, { site: DESTINATIONS[0], destinations: [HOME].concat(DESTINATIONS) })));
});

test('a board has as many jobs as asked for, each to a different place while there are enough', () => {
  for (let round = 0; round < 50; round++) {
    const three = boardAt(board(round));
    assert.equal(three.length, 3);
    assert.equal(new Set(three.map(job => job.dest.id)).size, 3, 'three jobs, three places');
    const five = boardAt(board(round, { count: 5 }));
    assert.equal(five.length, 5);
    assert.equal(new Set(five.map(job => job.dest.id)).size, 4, 'five jobs share the four places there are');
    assert.deepEqual(five.slice(0, 3), three, 'more jobs are added to a board, the others stay');
  }
});

test('every job is a well-formed supply run or passenger flight within what the aircraft carries', () => {
  const kinds = new Set();
  let specials = 0;
  for (let round = 0; round < 300; round++) {
    for (const job of boardAt(board(round))) {
      kinds.add(job.kind);
      assert.equal(job.id, jobId('home', round, Number(job.id.split('/')[2])));
      assert.equal(job.origin.id, 'home');
      assert.ok(DESTINATIONS.some(dest => dest.id === job.dest.id));
      assert.equal(job.distanceKm, distanceKm(HOME, job.dest));
      if (job.kind === 'passengers') {
        assert.ok(job.seats >= 1 && job.seats <= BEAVER.seats);
        assert.equal(job.kg, job.seats * PASSENGER_KG);
        assert.equal(job.label, 'Passengers');
      } else {
        assert.ok(job.kg >= SUPPLY_MIN_KG && job.kg <= BEAVER.cargoKg && job.kg % 10 === 0, String(job.kg));
        assert.equal(job.seats, 0);
        assert.equal(job.label, 'Supplies');
      }
      const quote = quotePay(job.kind, job.distanceKm, job.kg, job.seats);
      assert.equal(job.pay, job.special ? Math.round(quote * SPECIAL_PAY_FACTOR) : quote);
      assert.equal(job.newPlace, false);
      if (job.special) specials += 1;
      if (job.special) assert.notEqual(job.id.split('/')[2], '0', 'the first job on a board is never a special');
    }
  }
  assert.deepEqual([...kinds].sort(), ['passengers', 'supply']);
  assert.ok(specials > 20 && specials < 200, `specials are rare but there: ${specials} of 900`);
});

test('a bigger aircraft is offered bigger loads; the Work level scales the pay', () => {
  const seaEagle = { cargoKg: 800, seats: 8 };
  let heaviest = 0;
  let mostSeats = 0;
  for (let round = 0; round < 200; round++) {
    for (const job of boardAt(board(round, { capacity: seaEagle }))) {
      heaviest = Math.max(heaviest, job.kind === 'supply' ? job.kg : 0);
      mostSeats = Math.max(mostSeats, job.seats);
    }
  }
  assert.ok(heaviest > BEAVER.cargoKg && heaviest <= seaEagle.cargoKg, String(heaviest));
  assert.ok(mostSeats > BEAVER.seats && mostSeats <= seaEagle.seats, String(mostSeats));
  const normal = boardAt(board(7));
  const easy = boardAt(board(7, { payFactor: 1.3 }));
  for (let i = 0; i < normal.length; i++) {
    const quote = quotePay(normal[i].kind, normal[i].distanceKm, normal[i].kg, normal[i].seats) * (normal[i].special ? SPECIAL_PAY_FACTOR : 1);
    assert.equal(easy[i].pay, Math.round(quote * 1.3));
  }
});

test('a job to a place not found yet says so and pays the bonus on top', () => {
  const known = boardAt(board(3));
  const fresh = boardAt(board(3, { isNew: id => id === '0,-5' }));
  for (let i = 0; i < known.length; i++) {
    const isNew = known[i].dest.id === '0,-5';
    assert.equal(fresh[i].newPlace, isNew);
    assert.equal(fresh[i].pay, known[i].pay + (isNew ? NEW_PLACE_BONUS_USD : 0));
  }
});

test('findJob finds a job by its id; a dock with nowhere to send work has an empty board', () => {
  const jobs = boardAt(board(9));
  assert.deepEqual(findJob(board(9), jobs[1].id), jobs[1]);
  assert.equal(findJob(board(9), 'home/8/1'), null, "last round's job is gone");
  assert.deepEqual(boardAt(board(5, { destinations: [] })), []);
  assert.deepEqual(boardAt(board(5, { destinations: [HOME] })), [], 'the dock itself is never a destination');
});

test('words for a job: title and cargo', () => {
  const supply = { kind: 'supply', dest: { name: 'Heron Arm' }, kg: 220, seats: 0, goods: 'Groceries' };
  const people = { kind: 'passengers', dest: { name: 'Alder Cove' }, kg: 170, seats: 2, goods: '2 anglers' };
  assert.equal(jobTitle(supply), 'Supplies · Heron Arm');
  assert.equal(jobTitle(people), 'Passengers · Alder Cove');
  assert.equal(cargoText(supply), 'Groceries, 220 kg');
  assert.equal(cargoText(people), '2 anglers');
  assert.equal(distanceKm({ x: 0, z: 0 }, { x: 3000, z: 4000 }), 5);
  assert.equal(distanceKm({ x: 0, z: 0 }, { x: 1234, z: 0 }), 1.2);
});
