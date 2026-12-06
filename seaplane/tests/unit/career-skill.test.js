// Work mode: skill jobs (PLAN 1.2, row WF): which cards become one, the jobs made from the missions' plans, their
// progress, where they can be unloaded, what they pay and tip, what the card, the toast and the objective say, and
// how they are saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DESTINATION_MIN_M, PASSENGER_KG, SHORT_LAKE_MAX_KG, SKILL_CHANCE, SKILL_PAY_FACTOR, SKILL_TIP_MAX, SUPPLY_MIN_KG,
} from '../../js/features/career/config.js';
import { boardAt } from '../../js/features/career/board-model.js';
import { jobTitle } from '../../js/features/career/job-model.js';
import { acceptedText, cardOf } from '../../js/features/career/menu-model.js';
import { objectiveFor } from '../../js/features/career/objective-model.js';
import { deliverySlip, jobPay, quotePay, skillTipShare } from '../../js/features/career/pay-model.js';
import { seededRandom } from '../../js/features/career/rand-model.js';
import {
  cargoDueKg, isAtJobEnd, isReady, nextStop, pickLake, pickSkill, pickUp, routeKm, routeMiddle, seeSights, skillJob, skillNote,
  skillScore, stageOf, stoppedNear, validSkill,
} from '../../js/features/career/skill-model.js';
import { acceptJob, createWork, noteLanding, restoreWork } from '../../js/features/career/work-model.js';

const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0 };
const HERON = { id: '1,-6', name: 'Heron Arm', x: 0, z: -6000 };
const DESTINATIONS = [
  HERON,
  { id: '-3,-1', name: 'Lindvik Cabin', x: -2200, z: -500 },
  { id: '2,0', name: 'Alder Cove', x: 2600, z: 900 },
  { id: '0,-5', name: 'Seal Bight', x: 300, z: -4800 },
];
const BEAVER = { cargoKg: 400, seats: 4 };
const SIGHTS = [
  { kind: 'peak', name: 'Osprey Peak', x: 800, y: 320, z: -2000 },
  { kind: 'island', name: 'Loon Holm', x: -400, y: 40, z: -4000 },
];
const LAKES = [
  { id: 'lake:500,-2500', name: 'Raven Tarn', x: 520, z: -2480 },
  { id: 'lake:-3000,200', name: 'Heron Pond', x: -2980, z: 210 },
  { id: 'lake:100,-300', name: 'Too Close Pond', x: 100, z: -300 },
];
const PLANS = {
  scenic: { sights: SIGHTS },
  rescue: { pickup: { x: 1200, z: -3000 } },
  shortlake: { lake: LAKES[0] },
};

/** A card as job-model.js draws it: home to Heron Arm. */
function card(extra = {}) {
  return Object.assign({
    id: 'home/0/1', kind: 'supply', origin: HOME, dest: HERON, distanceKm: 6, kg: 200, seats: 0, goods: 'Groceries',
    label: 'Supplies', special: false, newPlace: false, pay: 0,
  }, extra);
}

function make(kind, payFactor = 1, base = card()) {
  return skillJob(base, kind, PLANS[kind], seededRandom(7), BEAVER, payFactor);
}

/** Facts of the core's plane for the stop rules. */
function plane(x, z, over = {}) {
  return Object.assign({ onWater: true, groundSpeed: 0.4, pos: { x, z } }, over);
}

/* ---------- which cards ---------- */

test('about one card in four becomes a skill job, of a kind that can be planned at the dock', () => {
  const rand = seededRandom(3);
  let skills = 0;
  const kinds = {};
  const draws = 4000;
  for (let i = 0; i < draws; i++) {
    const kind = pickSkill(rand, ['scenic', 'rescue', 'shortlake']);
    if (!kind) continue;
    skills++;
    kinds[kind] = (kinds[kind] || 0) + 1;
  }
  assert.ok(Math.abs(skills / draws - SKILL_CHANCE) < 0.03, `${skills} of ${draws}`);
  assert.deepEqual(Object.keys(kinds).sort(), ['rescue', 'scenic', 'shortlake']);
  assert.equal(pickSkill(seededRandom(1), []), null, 'nothing can be planned: no skill jobs');
  assert.equal(pickSkill(seededRandom(1), null), null);
});

/** A board input with every card asked to be a skill job when its draw says so. */
function board(round, skills, extra = {}) {
  return Object.assign({ seed: 99, site: HOME, destinations: DESTINATIONS, round, count: 5, capacity: BEAVER, payFactor: 1, skills }, extra);
}

function plannerOf(calls) {
  return {
    kinds: ['scenic', 'rescue', 'shortlake'],
    plan(kind, job, used) {
      calls.push([kind, job.id, used.slice()]);
      if (kind === 'shortlake') {
        const lake = pickLake(LAKES, job.origin, used, seededRandom(1));
        return lake ? { lake } : null;
      }
      return PLANS[kind];
    },
  };
}

test('boards: skill cards on their own draw, never first, never special; the other cards as without skills', () => {
  let skillCards = 0;
  for (let round = 0; round < 60; round++) {
    const calls = [];
    const plain = boardAt(board(round, null));
    const withSkills = boardAt(board(round, plannerOf(calls)));
    assert.equal(withSkills.length, plain.length);
    assert.equal(withSkills[0].skill, undefined, 'never the first card');
    withSkills.forEach((job, place) => {
      if (!job.skill) {
        assert.deepEqual(job, plain[place], 'a card that is no skill job is the same card');
        return;
      }
      skillCards++;
      assert.equal(plain[place].special, false, 'never a special');
      assert.equal(job.id, plain[place].id);
      assert.equal(job.origin.id, 'home');
    });
    const lakes = withSkills.filter(job => job.skill && job.skill.kind === 'shortlake').map(job => job.dest.id);
    assert.equal(new Set(lakes).size, lakes.length, 'two short lakes on a board are two lakes');
    assert.deepEqual(boardAt(board(round, plannerOf([]))), withSkills, 'the same board again');
  }
  assert.ok(skillCards > 30 && skillCards < 100, `${skillCards} skill cards in 240 eligible`);
  const none = boardAt(board(3, { kinds: ['scenic'], plan: () => null }));
  assert.ok(none.every(job => !job.skill), 'a card whose plan cannot be made stays a plain card');
});

/* ---------- the jobs ---------- */

test('a scenic tour: sightseers, the sights in order, paid by the whole route at the skill rate', () => {
  const job = make('scenic');
  assert.equal(job.kind, 'passengers');
  assert.ok(job.seats >= 1 && job.seats <= BEAVER.seats);
  assert.equal(job.kg, job.seats * PASSENGER_KG);
  assert.match(job.goods, /^(a sightseer|\d sightseers)$/);
  assert.equal(job.skill.kind, 'scenic');
  assert.equal(job.skill.score, 100);
  assert.deepEqual(job.skill.points.map(point => [point.name, point.seen]), [['Osprey Peak', false], ['Loon Holm', false]]);
  assert.equal(job.distanceKm, routeKm(HOME, SIGHTS, HERON));
  assert.ok(job.distanceKm > 6, 'longer than straight there');
  assert.equal(job.pay, Math.round(quotePay('passengers', job.distanceKm, job.kg, job.seats) * SKILL_PAY_FACTOR));
  assert.equal(make('scenic', 1.3).pay, Math.round(quotePay('passengers', job.distanceKm, job.kg, job.seats) * SKILL_PAY_FACTOR * 1.3));
  assert.equal(jobTitle(job), 'Scenic tour · Heron Arm');
  assert.equal(skillNote(job), '2 sights');
});

test('a rescue: one person adrift on the way, aboard only once picked up', () => {
  const job = make('rescue');
  assert.equal(job.kind, 'passengers');
  assert.equal(job.seats, 1);
  assert.equal(job.kg, PASSENGER_KG);
  assert.match(job.goods, /^(a kayaker|an angler|a canoeist|a swimmer)$/);
  assert.deepEqual(job.skill, { kind: 'rescue', pickup: { x: 1200, z: -3000 }, aboard: false, score: null });
  assert.equal(job.distanceKm, routeKm(HOME, [PLANS.rescue.pickup], HERON));
  assert.equal(cargoDueKg(job), 0, 'nobody aboard before the pickup');
  assert.deepEqual(routeMiddle(card()), { x: 0, z: -3000 });
  assert.equal(jobTitle(job), 'Rescue · Heron Arm');
});

test('a short-lake delivery: a supply load to a lake with no dock', () => {
  const job = make('shortlake', 1, card({ kind: 'passengers', seats: 3, kg: 255, newPlace: true }));
  assert.equal(job.kind, 'supply');
  assert.equal(job.seats, 0);
  assert.ok(job.kg >= SUPPLY_MIN_KG && job.kg <= SHORT_LAKE_MAX_KG);
  assert.deepEqual(job.dest, { id: 'lake:500,-2500', name: 'Raven Tarn', x: 520, z: -2480, berthless: true });
  assert.equal(job.newPlace, false, 'a lake is never a new place');
  assert.equal(job.distanceKm, 2.5);
  assert.equal(skillNote(job), 'no dock');
  assert.equal(make('shortlake', 1, card()).kg <= Math.min(BEAVER.cargoKg, SHORT_LAKE_MAX_KG), true);
  const small = skillJob(card(), 'shortlake', PLANS.shortlake, seededRandom(1), { cargoKg: 100, seats: 2 }, 1);
  assert.ok(small.kg <= 100, 'never more than the aircraft carries');
});

test('a lake for a card: in reach, not on the board already', () => {
  const rand = seededRandom(5);
  for (let i = 0; i < 20; i++) {
    const lake = pickLake(LAKES, HOME, [], rand);
    assert.notEqual(lake.id, 'lake:100,-300', `closer than ${DESTINATION_MIN_M} m`);
  }
  assert.equal(pickLake(LAKES, HOME, ['lake:500,-2500', 'lake:-3000,200'], rand), null);
  assert.equal(pickLake([], HOME, [], rand), null);
});

/* ---------- progress ---------- */

test('scenic progress: the next sight is the stop, then the destination; unloading waits for every sight', () => {
  const job = make('scenic');
  assert.deepEqual(nextStop(job), { x: 800, y: 320, z: -2000, label: 'Osprey Peak', step: 'sight', index: 0, of: 2 });
  assert.equal(stageOf(job), 0);
  assert.equal(isAtJobEnd(job, HERON.id, false), false, 'at the berth, but the sights first');
  assert.equal(seeSights(job, () => false), null);
  const seen = seeSights(job, point => point.name === 'Osprey Peak');
  assert.equal(seen.name, 'Osprey Peak');
  assert.equal(stageOf(job), 1);
  assert.equal(nextStop(job).label, 'Loon Holm');
  assert.equal(seeSights(job, () => true).name, 'Loon Holm');
  assert.equal(isReady(job), true);
  assert.deepEqual(nextStop(job), { x: 0, y: 0, z: -6000, label: 'Heron Arm', step: 'dest', index: 0, of: 1 });
  assert.equal(isAtJobEnd(job, HERON.id, false), true);
  assert.equal(isAtJobEnd(job, 'home', false), false);
  assert.equal(seeSights(make('rescue'), () => true), null, 'only a scenic tour has sights');
});

test('rescue progress: the pickup first; picked up, the landing before it is the score', () => {
  const job = make('rescue');
  assert.equal(nextStop(job).step, 'pickup');
  assert.equal(isAtJobEnd(job, HERON.id, false), false);
  job.landingScore = 77;
  pickUp(job);
  assert.equal(job.skill.aboard, true);
  assert.equal(job.skill.score, 77);
  assert.equal(stageOf(job), 1);
  assert.equal(cargoDueKg(job), PASSENGER_KG);
  job.landingScore = 99; // the landing at the dock
  assert.equal(skillScore(job), 77, 'the rescue is scored at the pickup');
  assert.equal(isAtJobEnd(job, HERON.id, false), true);
  const dry = make('rescue');
  pickUp(dry);
  assert.equal(skillScore(dry), null, 'taxied all the way: no landing to score');
});

test('a berthless destination is reached by stopping at its buoy, not at a berth', () => {
  const job = make('shortlake');
  assert.equal(nextStop(job).step, 'dest');
  assert.equal(isAtJobEnd(job, job.dest.id, false), false);
  assert.equal(isAtJobEnd(job, null, true), true);
  assert.equal(isAtJobEnd(null, null, true), false);
  assert.equal(skillScore(job), null);
  job.landingScore = 88;
  assert.equal(skillScore(job), 88, 'the landing on the lake');
  assert.equal(stoppedNear(plane(530, -2480), job.dest, 45), true);
  assert.equal(stoppedNear(plane(530, -2480, { groundSpeed: 4 }), job.dest, 45), false);
  assert.equal(stoppedNear(plane(530, -2480, { onWater: false }), job.dest, 45), false);
  assert.equal(stoppedNear(plane(620, -2480), job.dest, 45), false);
});

test('a plain job is always ready and unloads at its berth', () => {
  const job = card({ pay: 100 });
  assert.equal(isReady(job), true);
  assert.equal(isAtJobEnd(job, HERON.id, false), true);
  assert.equal(cargoDueKg(job), 200);
  assert.equal(stageOf(job), 0);
  assert.equal(skillScore(job), null);
  assert.equal(nextStop(job).label, 'Heron Arm');
});

/* ---------- pay ---------- */

test('the skill tip: nothing up to a score of 50, the most at 100, none after a rewind', () => {
  assert.equal(skillTipShare(null), 0);
  assert.equal(skillTipShare(50), 0);
  assert.equal(skillTipShare(30), 0);
  assert.equal(skillTipShare(75), SKILL_TIP_MAX / 2);
  assert.equal(skillTipShare(100), SKILL_TIP_MAX);
  assert.equal(skillTipShare(100, true), 0);
});

test('the slip of a skill job: its pay line, the skill tip in place of the landing tip, the streak and fuel as ever', () => {
  const job = make('scenic');
  const facts = { title: jobTitle(job), grade: 'A', rewound: false, streak: 2, fuelKg: 10, skillScore: 90 };
  const slip = deliverySlip(job, facts);
  assert.deepEqual(slip.lines.map(line => line.id), ['pay', 'skill', 'streak', 'fuel']);
  assert.equal(slip.lines[0].label, 'Scenic tour');
  assert.equal(slip.lines[1].label, 'Smooth flying (90)');
  assert.equal(slip.lines[1].usd, Math.round(job.pay * SKILL_TIP_MAX * 0.8));
  assert.equal(slip.title, 'Scenic tour · Heron Arm');
  const labels = kind => deliverySlip(make(kind), Object.assign({}, facts, { skillScore: 60 })).lines.slice(0, 2).map(line => line.label);
  assert.deepEqual(labels('rescue'), ['Rescue flight', 'Rescue landing (60)']);
  assert.deepEqual(labels('shortlake'), ['Short-lake delivery', 'Short-lake landing (60)']);
  assert.deepEqual(deliverySlip(job, Object.assign({}, facts, { rewound: true })).lines.map(line => line.id), ['pay', 'streak', 'fuel']);
  assert.deepEqual(deliverySlip(job, Object.assign({}, facts, { skillScore: null })).lines.map(line => line.id), ['pay', 'streak', 'fuel']);
  assert.equal(jobPay(Object.assign({}, card(), { skill: { kind: 'shortlake' } }), 1), Math.round(quotePay('supply', 6, 200, 0) * SKILL_PAY_FACTOR));
});

/* ---------- words ---------- */

test('the card: its skill and tag, what it asks for, the route; the toast when taken', () => {
  const scenic = cardOf(make('scenic'), true);
  assert.deepEqual(scenic.skill, { kind: 'scenic', label: 'Scenic tour' });
  assert.match(scenic.detail, /^\d+\.\d km N · 2 sights · (a sightseer|\d sightseers)$/);
  assert.deepEqual(scenic.tags, []);
  assert.match(cardOf(make('rescue'), true).detail, /^\d+\.\d km N · pick-up at sea · (a kayaker|an angler|a canoeist|a swimmer)$/);
  const lake = cardOf(make('shortlake'), true);
  assert.equal(lake.title, 'Raven Tarn');
  assert.equal(lake.skill.label, 'Short lake');
  assert.match(lake.detail, /^2\.5 km N · no dock · .+, \d+ kg$/);
  assert.equal('skill' in cardOf(card({ pay: 100 }), true), false, 'a plain card has no skill');
  assert.match(acceptedText(make('rescue')), /^Rescue: .+ adrift on the way to Heron Arm$/);
  assert.match(acceptedText(make('scenic')), /^Aboard: .+\. Show them the sights, low and gently$/);
  assert.match(acceptedText(make('shortlake')), /^Loaded: .+ for Raven Tarn \(no dock: stop at the buoy\)$/);
  assert.equal(acceptedText(card({ goods: 'Groceries' })), 'Loaded: Groceries for Heron Arm');
});

test('the objective of a skill job: the next stop, what to do there, the comfort', () => {
  const scenic = make('scenic');
  const comfort = { score: 96, mood: 'Delighted', hint: '' };
  const facts = over => Object.assign({ x: 0, z: 0, job: scenic, dock: null, nearestDock: null, atEnd: false, comfort }, over);
  assert.deepEqual(objectiveFor(facts()), { title: 'Scenic tour · Heron Arm', text: '2.2 km N · Osprey Peak (1\u00a0of\u00a02): fly past low · comfort 96' });
  assert.equal(objectiveFor(facts({ comfort: { score: 80, hint: 'Shallower turns' } })).text, '2.2 km N · Osprey Peak (1\u00a0of\u00a02): fly past low · Shallower turns!');
  seeSights(scenic, () => true);
  assert.match(objectiveFor(facts()).text, /^6\.0 km N · \d sightseers? aboard · comfort 96$|^6\.0 km N · a sightseer aboard · comfort 96$/);
  assert.equal(objectiveFor(facts({ z: -5000 })).text, '1.0 km N · land and taxi up to the berth · comfort 96');
  assert.equal(objectiveFor(facts({ atEnd: true })).text, 'At the berth: press UNLOAD.');

  const rescue = make('rescue');
  assert.match(objectiveFor(facts({ job: rescue, comfort: null })).text, /^3\.2 km N · .+ adrift: pick them up$/);
  assert.equal(objectiveFor(facts({ job: rescue, comfort: null, x: 1200, z: -2500 })).text, '0.5 km N · land near the skiff, taxi up and stop');

  const lake = make('shortlake');
  assert.match(objectiveFor(facts({ job: lake, comfort: null, x: -3000, z: 1000 })).text, /^\d\.\d km [NESW]{1,2} · .+, \d+ kg · no dock: stop at the buoy$/);
  assert.equal(objectiveFor(facts({ job: lake, comfort: null, x: 520, z: -2000 })).text, '0.5 km N · land on the lake, stop at the yellow buoy');
  assert.deepEqual(objectiveFor(facts({ job: lake, atEnd: true })), { title: 'Short lake · Raven Tarn', text: 'At the buoy: press UNLOAD.' });
});

/* ---------- saving ---------- */

test('a skill job is saved with its progress and its landing score; a damaged skill part drops the job', () => {
  const work = Object.assign(createWork(), { started: true });
  const job = make('scenic');
  acceptJob(work, job);
  seeSights(work.job, point => point.name === 'Osprey Peak');
  work.job.skill.score = 91.5;
  noteLanding(work, 'B', 84);
  noteLanding(work, 'C'); // a landing the flight log did not score keeps the last score
  assert.equal(work.job.grade, 'C');
  assert.equal(work.job.landingScore, 84);
  const back = restoreWork(JSON.parse(JSON.stringify(work)));
  assert.deepEqual(back.job, work.job);
  assert.equal(back.job.skill.points[0].seen, true);

  const lakeWork = Object.assign(createWork(), { started: true });
  acceptJob(lakeWork, make('shortlake'));
  assert.deepEqual(restoreWork(JSON.parse(JSON.stringify(lakeWork))).job, lakeWork.job, 'a berthless destination survives');

  const broken = JSON.parse(JSON.stringify(work));
  broken.job.skill.points = 'nonsense';
  assert.equal(restoreWork(broken).job, null);
  const noBuoy = JSON.parse(JSON.stringify(lakeWork));
  delete noBuoy.job.dest.berthless;
  assert.equal(restoreWork(noBuoy).job, null);
  assert.equal(validSkill({ kind: 'rescue', pickup: { x: 1, z: 2 } }), true);
  assert.equal(validSkill({ kind: 'rescue' }), false);
  assert.equal(validSkill({ kind: 'dance' }), false);
  assert.equal(validSkill(null), false);
});
