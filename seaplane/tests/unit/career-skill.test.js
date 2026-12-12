// Work: special jobs (PLAN 1.2): which cards become one, the jobs made from the plans (a scenic tour, a supply run
// to an outpost pier, a water bomber job, a paid rescue), their progress, where they end, what they pay and tip, what
// the card, the toast and the objective say, and how they are saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOMBER_DROP_SCORES, BOMBER_LATE_SCORE, OUTPOST_GOODS, PASSENGER_KG, RESCUE_CALL_OUT_USD, RESCUE_PAY_FACTOR, SKILL_CHANCE,
  SKILL_PAY_FACTOR, SKILL_TIP_MAX, SUPPLY_MIN_KG,
} from '../../js/features/career/config.js';
import { boardAt } from '../../js/features/career/board-model.js';
import { jobTitle } from '../../js/features/career/job-model.js';
import { acceptedText, cardOf } from '../../js/features/career/menu-model.js';
import { objectiveFor } from '../../js/features/career/objective-model.js';
import { deliverySlip, jobPay, quoteBomber, quotePay, skillTipShare } from '../../js/features/career/pay-model.js';
import { seededRandom } from '../../js/features/career/rand-model.js';
import {
  BOARD_SKILL_KINDS, isAtJobEnd, isDoneByItself, isReady, nextStop, noteDrop, pickSkill, rescueJob, routeKm, seeSights, skillJob,
  skillNote, skillScore, stageOf, stoppedNear, validSkill,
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
const PIER = { id: 'pier:home/0/1', name: 'Outpost pier', x: 2980, z: -4010, facing: 0.6, berth: { x: 3000, z: -4000 } };
const FIRE = { id: 'fire:home/0/1', name: 'Fire', x: -2400, z: -3200 };
const PLANS = { scenic: { sights: SIGHTS }, supplyrun: { pier: PIER }, bomber: { fire: FIRE } };
const DECK = { shape: 'cabin', dockX: 0, dockZ: -6010, waterAngle: 0, deckY: 1.1, dockLengthM: 6 };

/** A rescue run (rescue-model.js): two people adrift, brought to Heron Arm. */
function run(over = {}) {
  return Object.assign({ count: 2, at: { kind: 'boat', x: 1200, z: -3000 }, aboard: false, drop: Object.assign({ deck: DECK }, HERON), done: false }, over);
}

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

test('about one card in four becomes a special job, of a kind that can be planned at the dock', () => {
  const rand = seededRandom(3);
  let skills = 0;
  const kinds = {};
  const draws = 4000;
  for (let i = 0; i < draws; i++) {
    const kind = pickSkill(rand, BOARD_SKILL_KINDS);
    if (!kind) continue;
    skills++;
    kinds[kind] = (kinds[kind] || 0) + 1;
  }
  assert.ok(Math.abs(skills / draws - SKILL_CHANCE) < 0.03, `${skills} of ${draws}`);
  assert.deepEqual(Object.keys(kinds).sort(), ['bomber', 'scenic', 'supplyrun']);
  assert.ok(BOARD_SKILL_KINDS.indexOf('rescue') < 0, 'a rescue is a card only when a distress call reaches the dock');
  assert.equal(pickSkill(seededRandom(1), []), null, 'nothing can be planned: no special jobs');
  assert.equal(pickSkill(seededRandom(1), null), null);
});

/** A board input with every card asked to be a special job when its draw says so. */
function board(round, skills, extra = {}) {
  return Object.assign({ seed: 99, site: HOME, destinations: DESTINATIONS, round, count: 5, capacity: BEAVER, payFactor: 1, skills }, extra);
}

function plannerOf(calls) {
  return {
    kinds: BOARD_SKILL_KINDS,
    plan(kind, job, used) {
      calls.push([kind, job.id, used.slice()]);
      return PLANS[kind];
    },
  };
}

test('boards: special cards on their own draw, never first, never a "Special"; the other cards as without them', () => {
  let skillCards = 0;
  for (let round = 0; round < 60; round++) {
    const plain = boardAt(board(round, null));
    const withSkills = boardAt(board(round, plannerOf([])));
    assert.equal(withSkills.length, plain.length);
    assert.equal(withSkills[0].skill, undefined, 'never the first card');
    withSkills.forEach((job, place) => {
      if (!job.skill) {
        assert.deepEqual(job, plain[place], 'a card that is no special job is the same card');
        return;
      }
      skillCards++;
      assert.equal(plain[place].special, false, 'never a "Special"');
      assert.equal(job.id, plain[place].id);
      assert.equal(job.origin.id, 'home');
    });
    assert.deepEqual(boardAt(board(round, plannerOf([]))), withSkills, 'the same board again');
  }
  assert.ok(skillCards > 30 && skillCards < 100, `${skillCards} special cards in 240 eligible`);
  const none = boardAt(board(3, { kinds: ['scenic'], plan: () => null }));
  assert.ok(none.every(job => !job.skill), 'a card whose plan cannot be made stays a plain card');
});

/* ---------- the jobs ---------- */

test('a scenic tour: sightseers, the sights in order, paid by the whole route at the special rate', () => {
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

test('a supply run: an urgent load to an outpost pier with no board', () => {
  const job = make('supplyrun', 1, card({ kind: 'passengers', seats: 3, kg: 255, newPlace: true }));
  assert.equal(job.kind, 'supply');
  assert.equal(job.seats, 0);
  assert.ok(job.kg >= SUPPLY_MIN_KG && job.kg <= BEAVER.cargoKg);
  assert.ok(OUTPOST_GOODS.indexOf(job.goods) >= 0, job.goods);
  assert.deepEqual(job.dest, { id: PIER.id, name: 'Outpost pier', x: 3000, z: -4000, berthless: true }, 'the destination is the berth of the pier');
  assert.deepEqual(job.skill, { kind: 'supplyrun', pier: { x: 2980, z: -4010, facing: 0.6 } });
  assert.equal(job.newPlace, false, 'a pier is never a new place');
  assert.equal(job.distanceKm, 5);
  assert.equal(job.pay, Math.round(quotePay('supply', 5, job.kg, 0) * SKILL_PAY_FACTOR));
  assert.equal(skillNote(job), 'outpost pier');
  assert.equal(jobTitle(job), 'Supply run · Outpost pier');
  const small = skillJob(card(), 'supplyrun', PLANS.supplyrun, seededRandom(1), { cargoKg: 100, seats: 2 }, 1);
  assert.ok(small.kg <= 100, 'never more than the aircraft carries');
});

test('a water bomber job: no load, a fire on land, paid by the distance to it', () => {
  const job = make('bomber', 1, card({ special: true, bonus: { usd: 40, share: 0.2 } }));
  assert.equal(job.kg, 0);
  assert.equal(job.seats, 0);
  assert.equal(job.goods, 'Water');
  assert.deepEqual(job.dest, { id: FIRE.id, name: 'Fire', x: -2400, z: -3200, berthless: true });
  assert.deepEqual(job.skill, { kind: 'bomber', fire: { x: -2400, z: -3200, strength: 1 }, drops: 0, out: false });
  assert.equal(job.distanceKm, 4);
  assert.equal(job.pay, quoteBomber(4));
  assert.equal(make('bomber', 1.3).pay, Math.round(quoteBomber(4) * 1.3));
  assert.equal(job.special, false);
  assert.equal('bonus' in job, false, 'no weather bonus on a special job');
  assert.equal(skillNote(job), 'scoop and drop');
  assert.equal(jobTitle(job), 'Water bomber · Fire');
});

test('a paid rescue: survivors from where they are to the dock they are brought to, by the whole route, plus the call-out', () => {
  const job = rescueJob('home/call/4', Object.assign({ kind: 'village' }, HOME), run(), 1);
  assert.equal(job.kind, 'passengers');
  assert.equal(job.seats, 2);
  assert.equal(job.kg, 0, 'nobody is aboard at the dock');
  assert.equal(job.goods, '2 survivors');
  assert.deepEqual(job.origin, HOME);
  assert.deepEqual(job.dest, HERON);
  assert.equal(job.distanceKm, routeKm(HOME, [{ x: 1200, z: -3000 }], HERON));
  assert.equal(job.pay, Math.round(quotePay('passengers', job.distanceKm, 0, 2) * RESCUE_PAY_FACTOR) + RESCUE_CALL_OUT_USD);
  assert.equal(rescueJob('c', HOME, run(), 1.3).pay, Math.round(quotePay('passengers', job.distanceKm, 0, 2) * RESCUE_PAY_FACTOR * 1.3) + Math.round(RESCUE_CALL_OUT_USD * 1.3));
  assert.equal(jobTitle(job), 'Rescue · Heron Arm');
  assert.equal(skillNote(job), '2 survivors');
  assert.equal(rescueJob('c', HOME, run({ count: 1 }), 1).goods, 'a survivor');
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
  assert.equal(isDoneByItself(job), false);
  assert.equal(seeSights(make('supplyrun'), () => true), null, 'only a scenic tour has sights');
  job.skill.score = 83;
  job.landingScore = 40;
  assert.equal(skillScore(job), 83, 'scored on the comfort, not the landing');
});

test('rescue progress: the survivors first, then the dock; it ends by itself when they stand on it, with no score', () => {
  const job = rescueJob('c', HOME, run(), 1);
  assert.deepEqual(nextStop(job), { x: 1200, y: 0, z: -3000, label: 'Survivors', step: 'pickup', index: 0, of: 1 });
  assert.equal(isReady(job), false);
  assert.equal(stageOf(job), 0);
  job.skill.run.aboard = true;
  assert.equal(stageOf(job), 1);
  assert.equal(isReady(job), true);
  assert.deepEqual(nextStop(job), { x: 0, y: 0, z: -6000, label: 'Heron Arm', step: 'dest', index: 0, of: 1 });
  assert.equal(isAtJobEnd(job, HERON.id, false), false, 'never unloaded by the pilot');
  assert.equal(isDoneByItself(job), false);
  job.skill.run.done = true;
  assert.equal(isDoneByItself(job), true);
  job.landingScore = 95;
  assert.equal(skillScore(job), null, 'a rescue is not scored');
  const onDeck = rescueJob('c', HOME, run({ at: { kind: 'deck', id: '2,0', name: 'Alder Cove', x: 2600, z: 900, deck: DECK } }), 1);
  assert.equal(nextStop(onDeck).label, 'Alder Cove');
});

test('bomber progress: the fire is the stop; every drop counts; out, the job is done by itself and scored by the drops', () => {
  const job = make('bomber');
  assert.deepEqual(nextStop(job), { x: -2400, y: 0, z: -3200, label: 'Fire', step: 'fire', index: 0, of: 1 });
  assert.equal(isAtJobEnd(job, null, true), false, 'never unloaded');
  assert.equal(isDoneByItself(job), false);
  noteDrop(job, 0.45, false);
  assert.deepEqual([job.skill.drops, job.skill.fire.strength, job.skill.out], [1, 0.45, false]);
  assert.equal(stageOf(job), 1);
  noteDrop(job, 0, true);
  assert.deepEqual([job.skill.drops, job.skill.fire.strength, job.skill.out], [2, 0, true]);
  assert.equal(stageOf(job), 3);
  assert.equal(isDoneByItself(job), true);
  assert.equal(skillScore(job), BOMBER_DROP_SCORES[1]);
  const quick = noteDrop(make('bomber'), 0, true);
  assert.equal(skillScore(quick), BOMBER_DROP_SCORES[0], 'one drop: the full score');
  const slow = make('bomber');
  for (let i = 0; i < 4; i++) noteDrop(slow, 0.5, i === 3);
  assert.equal(skillScore(slow), BOMBER_LATE_SCORE);
});

test('an outpost pier is reached by stopping at its berth, and scored on the landing there', () => {
  const job = make('supplyrun');
  assert.equal(nextStop(job).step, 'dest');
  assert.equal(isAtJobEnd(job, job.dest.id, false), false);
  assert.equal(isAtJobEnd(job, null, true), true);
  assert.equal(isAtJobEnd(null, null, true), false);
  assert.equal(skillScore(job), null);
  job.landingScore = 88;
  assert.equal(skillScore(job), 88, 'the landing at the pier');
  assert.equal(stoppedNear(plane(3010, -4000), job.dest, 45), true);
  assert.equal(stoppedNear(plane(3010, -4000, { groundSpeed: 4 }), job.dest, 45), false);
  assert.equal(stoppedNear(plane(3010, -4000, { onWater: false }), job.dest, 45), false);
  assert.equal(stoppedNear(plane(3100, -4000), job.dest, 45), false);
});

test('a plain job is always ready and unloads at its berth', () => {
  const job = card({ pay: 100 });
  assert.equal(isReady(job), true);
  assert.equal(isAtJobEnd(job, HERON.id, false), true);
  assert.equal(stageOf(job), 0);
  assert.equal(skillScore(job), null);
  assert.equal(isDoneByItself(job), false);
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

test('the slip of a special job: its pay line, its own tip in place of the landing tip, the streak and fuel as ever', () => {
  const job = make('scenic');
  const facts = { title: jobTitle(job), grade: 'A', rewound: false, streak: 2, fuelKg: 10, skillScore: 90 };
  const slip = deliverySlip(job, facts);
  assert.deepEqual(slip.lines.map(line => line.id), ['pay', 'skill', 'streak', 'fuel']);
  assert.equal(slip.lines[0].label, 'Scenic tour');
  assert.equal(slip.lines[1].label, 'Smooth flying (90)');
  assert.equal(slip.lines[1].usd, Math.round(job.pay * SKILL_TIP_MAX * 0.8));
  assert.equal(slip.title, 'Scenic tour · Heron Arm');
  const labels = made => deliverySlip(made, Object.assign({}, facts, { skillScore: 60 })).lines.slice(0, 2).map(line => line.label);
  assert.deepEqual(labels(make('supplyrun')), ['Supply run', 'Smooth landing (60)']);
  assert.deepEqual(labels(make('bomber')), ['Fire out', 'Few drops (60)']);
  const rescue = deliverySlip(rescueJob('c', HOME, run(), 1), Object.assign({}, facts, { skillScore: null }));
  assert.deepEqual(rescue.lines.map(line => [line.id, line.label]), [['pay', 'Rescue flight'], ['streak', '3 in a row'], ['fuel', 'Fuel, 10 kg']], 'a rescue is paid, not tipped');
  assert.deepEqual(deliverySlip(job, Object.assign({}, facts, { rewound: true })).lines.map(line => line.id), ['pay', 'streak', 'fuel']);
  assert.deepEqual(deliverySlip(job, Object.assign({}, facts, { skillScore: null })).lines.map(line => line.id), ['pay', 'streak', 'fuel']);
  assert.equal(jobPay(Object.assign({}, card(), { skill: { kind: 'supplyrun' } }), 1), Math.round(quotePay('supply', 6, 200, 0) * SKILL_PAY_FACTOR));
});

/* ---------- words ---------- */

test('the card: its kind, what it asks for, the route; the toast when taken', () => {
  const scenic = cardOf(make('scenic'), true);
  assert.deepEqual(scenic.skill, { kind: 'scenic', label: 'Scenic tour' });
  assert.match(scenic.detail, /^\d+\.\d km N · 2 sights · (a sightseer|\d sightseers)$/);
  assert.deepEqual(scenic.tags, []);
  const pier = cardOf(make('supplyrun'), true);
  assert.equal(pier.title, 'Outpost pier');
  assert.equal(pier.skill.label, 'Supply run');
  assert.match(pier.detail, /^5\.0 km NE · outpost pier · .+, \d+ kg$/);
  const fire = cardOf(make('bomber'), true);
  assert.deepEqual(fire.skill, { kind: 'bomber', label: 'Water bomber' });
  assert.equal(fire.detail, '4.0 km NW · scoop and drop');
  const rescue = cardOf(rescueJob('c', HOME, run(), 1), true);
  assert.deepEqual(rescue.skill, { kind: 'rescue', label: 'Rescue' });
  assert.match(rescue.detail, /^\d+\.\d km N · 2 people adrift$/);
  assert.equal('skill' in cardOf(card({ pay: 100 }), true), false, 'a plain card has none');
  assert.equal(acceptedText(rescueJob('c', HOME, run(), 1)), 'Rescue: 2 people adrift. Bring them to Heron Arm');
  assert.match(acceptedText(make('scenic')), /^Aboard: .+\. Show them the sights, low and gently$/);
  assert.match(acceptedText(make('supplyrun')), /^Loaded: .+ for the outpost pier \(a pier, no board\)$/);
  assert.equal(acceptedText(make('bomber')), 'Fire! Scoop water on the step, then drop it on the smoke');
  assert.equal(acceptedText(card({ goods: 'Groceries' })), 'Loaded: Groceries for Heron Arm');
});

test('the objective of a special job: the next stop, what to do there, the comfort', () => {
  const scenic = make('scenic');
  const comfort = { score: 96, mood: 'Delighted', hint: '' };
  const facts = over => Object.assign({ x: 0, z: 0, job: scenic, dock: null, nearestDock: null, atEnd: false, comfort }, over);
  const words = over => objectiveFor(facts(Object.assign({ comfort: null }, over))).text;
  assert.deepEqual(objectiveFor(facts()), { title: 'Scenic tour · Heron Arm', text: '2.2 km N · Osprey Peak (1\u00a0of\u00a02): fly past low · comfort 96', progress: null });
  assert.equal(objectiveFor(facts({ comfort: { score: 80, hint: 'Shallower turns' } })).text, '2.2 km N · Osprey Peak (1\u00a0of\u00a02): fly past low · Shallower turns!');
  seeSights(scenic, () => true);
  assert.match(objectiveFor(facts()).text, /^6\.0 km N · (\d sightseers|a sightseer) aboard · comfort 96$/);
  assert.equal(objectiveFor(facts({ z: -5000 })).text, '1.0 km N · land and taxi up to the berth · comfort 96');
  assert.equal(objectiveFor(facts({ atEnd: true })).text, 'At the berth: press UNLOAD.');

  const rescue = rescueJob('c', HOME, run(), 1);
  assert.equal(words({ job: rescue }), '3.2 km N · 2 people adrift: pick them up');
  assert.equal(words({ job: rescue, x: 1200, z: -2500 }), '0.5 km N · land near the skiff, taxi up and stop');
  assert.equal(words({ job: rescue, x: 1200, z: -2500, people: 'They are rowing over: hold still' }), '0.5 km N · They are rowing over: hold still');
  rescue.skill.run.aboard = true;
  assert.equal(words({ job: rescue }), '6.0 km N · 2 survivors aboard');
  assert.equal(words({ job: rescue, z: -5500 }), '0.5 km N · land and lay a float against the dock');
  const stranded = rescueJob('c', HOME, run({ at: { kind: 'deck', id: '2,0', name: 'Alder Cove', x: 0, z: 3000, deck: DECK } }), 1);
  assert.equal(words({ job: stranded }), '3.0 km S · 2 people stranded at Alder Cove: pick them up');
  assert.equal(words({ job: stranded, z: 2500 }), '0.5 km S · land, taxi up and lay a float against the dock');

  const pier = make('supplyrun');
  assert.match(words({ job: pier }), /^5\.0 km NE · .+, \d+ kg · outpost pier, no board$/);
  assert.equal(words({ job: pier, x: 3000, z: -3500 }), '0.5 km N · land, taxi up to the pier and stop');
  assert.deepEqual(objectiveFor(facts({ job: pier, atEnd: true })), { title: 'Supply run · Outpost pier', text: 'At the pier: press UNLOAD.', progress: null });

  const fire = make('bomber');
  assert.equal(words({ job: fire }), '4.0 km NW · scoop water, then drop it on the fire');
  const scooping = objectiveFor(facts({ job: fire, comfort: null, bomber: { scooping: true, tank: 0.4, cue: '', last: 'short' } }));
  assert.equal(scooping.text, '4.0 km NW · skim the water on the step above 41 kt to fill the tank. Last drop: short.');
  assert.equal(scooping.progress, 0.4, 'the tank as a bar while it fills');
  const loaded = objectiveFor(facts({ job: fire, comfort: null, bomber: { scooping: false, tank: 1, cue: 'Drop now', last: '' } }));
  assert.deepEqual([loaded.text, loaded.progress], ['4.0 km NW · Drop now', null]);
  assert.deepEqual(objectiveFor(facts({ job: fire, notice: 'Fuel leak: land and call the mechanic' })), { title: 'Water bomber · Fire', text: 'Fuel leak: land and call the mechanic', progress: null }, 'a notice comes before all else');
});

/* ---------- saving ---------- */

test('a special job is saved with its progress and its landing score; a damaged skill part drops the job', () => {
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

  for (const made of [make('supplyrun'), noteDrop(make('bomber'), 0.4, false), rescueJob('c', HOME, run({ aboard: true }), 1)]) {
    const other = Object.assign(createWork(), { started: true });
    acceptJob(other, made);
    assert.deepEqual(restoreWork(JSON.parse(JSON.stringify(other))).job, other.job, made.skill.kind + ' survives');
  }

  const broken = JSON.parse(JSON.stringify(work));
  broken.job.skill.points = 'nonsense';
  assert.equal(restoreWork(broken).job, null);
  const pierWork = Object.assign(createWork(), { started: true });
  acceptJob(pierWork, make('supplyrun'));
  const noPier = JSON.parse(JSON.stringify(pierWork));
  delete noPier.job.dest.berthless;
  assert.equal(restoreWork(noPier).job, null);
  assert.equal(validSkill({ kind: 'rescue', run: run() }), true);
  assert.equal(validSkill({ kind: 'rescue' }), false);
  assert.equal(validSkill({ kind: 'rescue', pickup: { x: 1, z: 2 } }), false, 'a rescue of an older version');
  assert.equal(validSkill({ kind: 'shortlake', lake: { x: 1, z: 2 } }, { berthless: true }), false, 'a kind that is gone');
  assert.equal(validSkill({ kind: 'bomber', fire: { x: 1, z: 2, strength: 1 }, drops: 0 }), true);
  assert.equal(validSkill(null), false);
});
