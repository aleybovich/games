// Work mode: weather and wind bonuses on the cards (PLAN 1.2, row WG): the conditions, the reasons, the cap, the
// board, the card, the slip and saving.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPECIAL_PAY_FACTOR, WEATHER_BONUS_MAX, WEATHER_CRUISE_KM_PER_MIN, WEATHER_FLIGHT_OVERHEAD_MIN, WEATHER_KEPT_CARDS,
} from '../../js/features/career/config.js';
import { boardAt } from '../../js/features/career/board-model.js';
import { cardOf, paneModel } from '../../js/features/career/menu-model.js';
import {
  bonusReasons, bonusShare, cardConditions, cleanConditions, createOutlook, flightMinutes, keptConditions, keptKey,
  quietConditions,
  restoreOutlook,
  weatherBonus, withBonus,
} from '../../js/features/career/outlook-model.js';
import { deliverySlip, offeredPay, sumLines } from '../../js/features/career/pay-model.js';
import { acceptJob, createWork, restoreWork } from '../../js/features/career/work-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0 };
const DESTINATIONS = [
  { id: '1,-1', name: 'Heron Arm', x: 1300, z: -600, headingDeg: 90 },
  { id: '-3,-1', name: 'Lindvik Cabin', x: -2200, z: -500, headingDeg: 200 },
  { id: '2,0', name: 'Alder Cove', x: 2600, z: 900, headingDeg: 10 },
  { id: '0,-5', name: 'Seal Bight', x: 300, z: -4800, headingDeg: 300 },
];
const BEAVER = { cargoKg: 400, seats: 4 };
const NBSP = ' ';

function conditions(extra) {
  return Object.assign(quietConditions(), extra);
}

/** A strong, gusty day at an exposed destination. */
const GUSTY = { windKt: 19, gustKt: 25, placeKt: 19, crossKt: 4 };

function board(round, extra = {}) {
  return Object.assign({ seed: 4242, site: HOME, destinations: DESTINATIONS, round, count: 3, capacity: BEAVER, payFactor: 1 }, extra);
}

test('the defaults earn nothing: still air, clear, a clock standing at midday', () => {
  assert.equal(weatherBonus(quietConditions(), 5), null);
  assert.deepEqual(bonusReasons(quietConditions(), 5), []);
  assert.equal(weatherBonus(null, 5), null, 'no conditions at all: quiet');
  assert.equal(weatherBonus(conditions({ weather: 'overcast' }), 5), null, 'overcast alone is no reason');
  assert.equal(weatherBonus(conditions({ phase: 'golden' }), 5), null, 'golden hour, the clock standing, is no reason');
});

test('Wind Easy (light, at most 8 kt with 18 % gusts) never earns a wind bonus', () => {
  for (let kt = 0; kt <= 8; kt += 0.5) {
    const gust = kt * 1.18;
    for (const cross of [0, gust / 2, gust]) {
      assert.equal(weatherBonus(conditions({ windKt: kt, gustKt: gust, placeKt: gust, crossKt: cross }), 6), null, kt + ' kt');
    }
  }
});

test('wind at the destination: gusty, strong or a crosswind at the dock; only the biggest counts', () => {
  const gusty = weatherBonus(conditions(GUSTY), 4);
  assert.deepEqual(gusty.reasons, ['gusty']);
  assert.equal(gusty.share, 0.15);
  assert.equal(gusty.text, 'gusty at the destination: +15' + NBSP + '%');
  assert.equal(gusty.label, 'Gusty at the destination +15' + NBSP + '%');

  const steady = weatherBonus(conditions({ windKt: 16, gustKt: 17, placeKt: 16 }), 4);
  assert.deepEqual(steady.reasons, ['strong'], 'strong but steady');
  assert.equal(steady.share, 0.1);

  const across = weatherBonus(conditions({ windKt: 12, gustKt: 13, placeKt: 12, crossKt: 11 }), 4);
  assert.deepEqual(across.reasons, ['crosswind']);
  assert.equal(across.text, 'crosswind at the dock: +10' + NBSP + '%');

  const all = weatherBonus(conditions(Object.assign({}, GUSTY, { crossKt: 15 })), 4);
  assert.deepEqual(all.reasons, ['gusty'], 'one wind reason: the biggest');
});

test('a destination in the lee of the land is sheltered: no wind bonus there', () => {
  assert.equal(weatherBonus(conditions(Object.assign({}, GUSTY, { placeKt: 5, crossKt: 3 })), 4), null);
  const exposed = conditions({ windKt: 22, gustKt: 26, placeKt: 22 });
  assert.deepEqual(weatherBonus(exposed, 4).reasons, ['gusty']);
  const partly = weatherBonus(Object.assign({}, exposed, { placeKt: 16.5 }), 4);
  assert.deepEqual(partly.reasons, ['strong'], 'three quarters of it: still strong, the gusts no longer count');
});

test('the sight: fog and haze', () => {
  assert.equal(weatherBonus(conditions({ weather: 'fog' }), 3).text, 'fog: +20' + NBSP + '%');
  assert.equal(weatherBonus(conditions({ weather: 'haze' }), 3).share, 0.1);
  assert.equal(weatherBonus(conditions({ weather: 'tornado' }), 3), null, 'an unknown weather reads as clear');
});

test('the light at arrival: night now, dark before arrival, twilight', () => {
  const minutes = flightMinutes(6);
  assert.equal(minutes, WEATHER_FLIGHT_OVERHEAD_MIN + 6 / WEATHER_CRUISE_KM_PER_MIN);
  assert.deepEqual(weatherBonus(conditions({ minutesToDark: 0, phase: 'night' }), 6).reasons, ['night']);
  assert.equal(weatherBonus(conditions({ minutesToDark: 0, phase: 'night' }), 6).text, 'night flight: +20' + NBSP + '%');
  const late = weatherBonus(conditions({ minutesToDark: minutes - 0.5, phase: 'golden' }), 6);
  assert.equal(late.text, 'back after dark: +20' + NBSP + '%');
  assert.equal(weatherBonus(conditions({ minutesToDark: minutes + 0.5, phase: 'golden' }), 6), null, 'home before dark');
  assert.deepEqual(weatherBonus(conditions({ phase: 'dusk' }), 6).reasons, ['dusk'], 'Dusk with the clock standing');
  assert.deepEqual(weatherBonus(conditions({ phase: 'dawn' }), 6).reasons, ['dusk']);
  const longer = weatherBonus(conditions({ minutesToDark: 6 }), 12);
  assert.deepEqual(longer.reasons, ['dark'], 'the same clock: a longer job lands after dark');
  assert.equal(weatherBonus(conditions({ minutesToDark: 6 }), 2), null, '...a short one before');
});

test('weather on the turn adds a little', () => {
  assert.equal(weatherBonus(conditions({ changing: true }), 4).text, 'weather turning: +10' + NBSP + '%');
});

test('reasons add up to the cap; the card names at most the two biggest', () => {
  const two = weatherBonus(conditions({ weather: 'haze', changing: true }), 4);
  assert.equal(two.share, 0.2);
  assert.equal(two.text, 'haze, weather turning: +20' + NBSP + '%');
  const many = weatherBonus(conditions(Object.assign({}, GUSTY, { weather: 'fog', minutesToDark: 0, phase: 'night', changing: true })), 4);
  assert.deepEqual(many.reasons, ['fog', 'night', 'gusty', 'changing'], 'biggest first; equal shares keep wind, sight, light, change');
  assert.equal(many.share, WEATHER_BONUS_MAX);
  assert.equal(many.text, 'fog, night: +30' + NBSP + '%');
  assert.equal(bonusShare(['haze', 'dusk', 'changing']), 0.3);
  assert.equal(bonusShare(['fog', 'dark']), WEATHER_BONUS_MAX, '0.2 + 0.2 capped');
});

test('conditions are cleaned: bad fields are quiet, Infinity survives JSON as null', () => {
  const clean = cleanConditions({ windKt: -3, gustKt: 'x', placeKt: NaN, crossKt: 50, weather: 7, changing: 'yes', minutesToDark: null, phase: 'noon' });
  assert.deepEqual(clean, quietConditions());
  const saved = JSON.parse(JSON.stringify(cleanConditions({ windKt: 10, gustKt: 8, placeKt: 6, crossKt: 9, minutesToDark: Infinity })));
  const back = cleanConditions(saved);
  assert.equal(back.minutesToDark, Infinity);
  assert.equal(back.gustKt, 10, 'gusts never below the mean');
  assert.equal(back.crossKt, 6, 'never more across the dock than at it');
});

test('a bonus in dollars: a share of the pay, rounded; nothing on nothing', () => {
  const job = { id: 'a', pay: 287 };
  const bonus = weatherBonus(conditions({ weather: 'fog' }), 4);
  const withIt = withBonus(job, bonus);
  assert.equal(withIt.bonus.usd, 57);
  assert.equal(offeredPay(withIt), 344);
  assert.equal(job.bonus, undefined, 'the job given is left alone');
  assert.equal(withBonus(job, null), job);
  assert.equal(withBonus({ id: 'b', pay: 0 }, bonus).bonus, undefined);
  assert.equal(offeredPay(job), 287);
});

test('a board without an outlook is exactly the board it was; with quiet conditions too', () => {
  for (let round = 0; round < 30; round++) {
    const plain = boardAt(board(round));
    assert.deepEqual(boardAt(board(round, { outlook: () => quietConditions() })), plain);
    assert.deepEqual(boardAt(board(round, { outlook: () => null })), plain);
    for (const job of plain) assert.equal(job.bonus, undefined);
  }
});

test('the board: every card gets the bonus its own conditions earn; the place carries the dock heading', () => {
  const asked = [];
  const outlook = (card, place) => {
    asked.push({ id: card.id, place });
    return place.id === '0,-5' ? conditions({ weather: 'fog' }) : quietConditions();
  };
  for (let round = 0; round < 20; round++) {
    asked.length = 0;
    const jobs = boardAt(board(round, { outlook, count: 4 }));
    assert.deepEqual(asked.map(entry => entry.id), jobs.map(job => job.id), 'asked once per card, in board order');
    for (const entry of asked) assert.ok(Number.isFinite(entry.place.headingDeg), 'a dock comes with its heading');
    for (const job of jobs) {
      if (job.dest.id === '0,-5') {
        assert.equal(job.bonus.usd, Math.round(job.pay * 0.2));
        assert.deepEqual(job.bonus.reasons, ['fog']);
      } else {
        assert.equal(job.bonus, undefined);
      }
    }
  }
});

test('bonuses work with "Special" cards and special jobs: a share of their own pay', () => {
  const fog = () => conditions({ weather: 'fog' });
  const skills = {
    kinds: ['scenic'],
    plan: (kind, job) => ({ sights: [{ kind: 'peak', name: 'A', x: (job.origin.x + job.dest.x) / 2 + 200, y: 100, z: (job.origin.z + job.dest.z) / 2 }] }),
  };
  let specials = 0;
  let skilled = 0;
  for (let round = 0; round < 80; round++) {
    for (const job of boardAt(board(round, { outlook: fog, skills, count: 5 }))) {
      assert.equal(job.bonus.usd, Math.round(job.pay * 0.2), job.id);
      if (job.special) specials++;
      if (job.skill) skilled++;
    }
  }
  assert.ok(specials > 0 && skilled > 0, 'both kinds were drawn');
  const plain = boardAt(board(3, { outlook: fog }))[0];
  const special = Object.assign({}, plain, { special: true, pay: plain.pay * SPECIAL_PAY_FACTOR });
  assert.equal(withBonus(special, plain.bonus).bonus.usd, Math.round(plain.pay * SPECIAL_PAY_FACTOR * 0.2));
});

test('the card shows the pay with the bonus and the one reason; the job in the slot too', () => {
  const job = withBonus({
    id: 'home/0/1', kind: 'supply', origin: HOME, dest: DESTINATIONS[3], distanceKm: 4.8, kg: 220, seats: 0, goods: 'Groceries',
    label: 'Supplies', special: false, newPlace: false, pay: 291,
  }, weatherBonus(conditions(GUSTY), 4.8));
  const card = cardOf(job, true);
  assert.equal(card.pay, '$335');
  assert.equal(card.bonus, 'gusty at the destination: +15' + NBSP + '%');
  assert.equal(cardOf(Object.assign({}, job, { bonus: undefined }), true).bonus, undefined);
  const pane = paneModel({ started: true, working: true, dock: null, job, board: null, moneyUsd: 0, x: 0, z: 0 });
  assert.equal(pane.job.pay, '$335');
  assert.equal(pane.job.bonus, card.bonus);
});

test('the slip: the bonus is a line of its own after the pay; tip and streak stay shares of the pay', () => {
  const job = withBonus({ id: 'j', kind: 'supply', pay: 300 }, weatherBonus(conditions({ weather: 'fog', phase: 'dusk' }), 3));
  const slip = deliverySlip(job, { title: 'Supplies · Seal Bight', grade: 'A', rewound: false, streak: 2, fuelKg: 10 });
  assert.deepEqual(slip.lines.map(line => line.id), ['pay', 'weather', 'landing', 'streak', 'fuel']);
  assert.deepEqual(slip.lines[1], { id: 'weather', label: 'Fog, twilight +30' + NBSP + '%', usd: 90 });
  assert.equal(slip.lines[2].usd, 60, 'the landing tip: 20 % of $300');
  assert.equal(slip.lines[3].usd, 30, 'the streak: 10 % of $300');
  assert.equal(slip.totalUsd, sumLines(slip.lines));
  const rewound = deliverySlip(job, { title: 't', grade: 'A', rewound: true, streak: 0, fuelKg: 0 });
  assert.deepEqual(rewound.lines.map(line => line.id), ['pay', 'weather'], 'a rewind costs the tip, not the weather');
});

test('conditions kept per card: the first look stays for the round, a new round looks again', () => {
  const outlook = createOutlook();
  let looks = 0;
  const look = extra => () => {
    looks++;
    return conditions(extra);
  };
  const first = cardConditions(outlook, 3, 'home/3/0', look({ weather: 'fog' }), WEATHER_KEPT_CARDS);
  assert.equal(first.added, true);
  const again = cardConditions(outlook, 3, 'home/3/0', look({ weather: 'clear' }), WEATHER_KEPT_CARDS);
  assert.equal(again.added, false);
  assert.equal(again.conditions.weather, 'fog', 'the weather changed since; the card did not');
  assert.equal(looks, 1);
  assert.equal(keptConditions(outlook, 3, 'home/3/0').weather, 'fog', 'read without looking');
  assert.equal(keptConditions(outlook, 3, 'home/3/1'), null);
  assert.equal(keptConditions(outlook, 4, 'home/3/0'), null, 'another round');
  const next = cardConditions(outlook, 4, 'home/3/0', look({ weather: 'clear' }), WEATHER_KEPT_CARDS);
  assert.equal(next.conditions.weather, 'clear');
  assert.deepEqual(Object.keys(outlook.cards), ['home/3/0'], 'the last round is forgotten');
  for (let i = 0; i < 5; i++) cardConditions(outlook, 4, 'x/' + i, look({}), 3);
  assert.deepEqual(Object.keys(outlook.cards), ['x/2', 'x/3', 'x/4'], 'at most `keep`, the oldest go first');
});

test('a posted card that is dealt another destination is looked at anew: the conditions are kept by card and place', () => {
  const outlook = createOutlook();
  const card = { id: 'home/3/0', dest: { id: '1,-1' } };
  const moved = { id: 'home/3/0', dest: { id: '2,0' } };
  assert.notEqual(keptKey(card), keptKey(moved));
  assert.equal(keptKey(card), keptKey({ id: 'home/3/0', dest: { id: '1,-1', name: 'Heron Arm' } }));
  cardConditions(outlook, 0, keptKey(card), () => ({ ...quietConditions(), windKt: 14, placeKt: 14, crossKt: 14 }), WEATHER_KEPT_CARDS);
  assert.equal(keptConditions(outlook, 0, keptKey(card)).crossKt, 14);
  assert.equal(keptConditions(outlook, 0, keptKey(moved)), null, 'the wind at the other dock was not looked at yet');
});

test('saved: the kept conditions and a taken job keep their bonus through a reload; damaged parts are dropped', () => {
  const work = createWork();
  assert.deepEqual(work.outlook, { round: 0, cards: {} });
  cardConditions(work.outlook, 0, 'home/0/1', () => conditions({ weather: 'fog', minutesToDark: Infinity }), WEATHER_KEPT_CARDS);
  const job = withBonus({
    id: 'home/0/1', kind: 'supply', origin: HOME, dest: DESTINATIONS[0], distanceKm: 1.4, kg: 200, seats: 0, goods: 'Timber',
    label: 'Supplies', special: false, newPlace: false, pay: 136,
  }, weatherBonus(conditions({ weather: 'fog' }), 1.4));
  acceptJob(work, job);
  const back = restoreWork(JSON.parse(JSON.stringify(work)));
  assert.deepEqual(back.outlook, work.outlook);
  assert.deepEqual(back.job.bonus, job.bonus);
  assert.deepEqual(restoreOutlook({ round: 2, cards: { a: { weather: 'fog' }, b: 'x' } }).cards.b, quietConditions());
  assert.deepEqual(restoreOutlook('junk'), createOutlook());
  const damaged = restoreWork(Object.assign(JSON.parse(JSON.stringify(work)), { job: Object.assign({}, job, { bonus: { usd: 'lots' } }) }));
  assert.ok(damaged.job, 'the job is kept');
  assert.equal(damaged.job.bonus, undefined, 'without its damaged bonus');
});
