// A small simulation of the work mode's economy (PLAN 1.2, piece 10: the balance pass). Pure: it plays journeys
// with the game's own models (boards, pay, slips, hangar, weather bonuses) over a list of docks, with a pilot whose
// landings, skill scores, crashes and tows follow fixed odds, and counts the deliveries until the first upgrade and
// the Sea Eagle. Used by tests/unit/career-balance.test.js (a made-up coast with the real cabin density) and by
// tools/measure-economy.mjs (the real coast around home).
import {
  DESTINATION_MIN_M, DESTINATION_RADIUS_M, LEVELS, LONG_HAUL_RADIUS_M, REPAIR_USD, START_MONEY_USD, TOW_USD,
  WEATHER_CRUISE_KM_PER_MIN, WEATHER_FLIGHT_OVERHEAD_MIN,
} from '../../../js/features/career/config.js';
import { PLANES, UPGRADES } from '../../../js/features/career/hangar-config.js';
import { boardAt } from '../../../js/features/career/board-model.js';
import { buy, capacityOf, createHangar, flownType } from '../../../js/features/career/hangar-model.js';
import { quietConditions } from '../../../js/features/career/outlook-model.js';
import { deliverySlip, offeredPay } from '../../../js/features/career/pay-model.js';
import { hashString, mixSeed, seededRandom } from '../../../js/features/career/rand-model.js';
import { claimJob, createClaims, pruneClaims, releaseJob, unclaimed } from '../../../js/features/career/board-claims-model.js';
import { isOver, isPosted, nextBoardPostS, slotRounds } from '../../../js/features/career/posting-model.js';
import { captainNow, legTimes } from '../../../js/features/career/captain-model.js';
import { HOLD_MAX_S } from '../../../js/features/career/company-config.js';
import { advanceCompany, assignCaptain, createCompany } from '../../../js/features/career/company-model.js';

/**
 * The pilot (Normal and Easy alike): a landing graded A, B or C at these odds; a skill job scored between these;
 * a crash on this share of jobs, of which this share is rewound (the tip lost, the streak too) and the rest given up
 * (repair, job lost); a tow on this share of jobs.
 */
export const PILOT = {
  gradeOdds: [['A', 0.3], ['B', 0.4], ['C', 0.3]],
  skillScore: [55, 95],
  crashShare: 0.08,
  rewoundShare: 0.5,
  towShare: 0.02,
};
/** Fuel & weight Real: about what a Beaver burns at cruise power (kg per minute of flight), $2 a kg on the slip. */
export const BURN_KG_PER_MIN = 1.2;
/** Faster aircraft: knots over the Beaver's cruise (hangar-config.js effects). */
const SPEED_UP_KT = { seaEagle: 13, fairings: 5, prop: 5 };
const KM_PER_MIN_PER_KT = WEATHER_CRUISE_KM_PER_MIN / 95;

/** A made-up coast: about `perKm2` cabins per km² (the real coast has 0.089) within `radiusM` of home, 1 km apart or more. */
export function syntheticDocks(seed, perKm2 = 0.089, radiusM = 30000) {
  const rand = seededRandom(seed);
  const wanted = Math.round(perKm2 * Math.PI * (radiusM / 1000) ** 2);
  const docks = [];
  for (let tries = 0; docks.length < wanted && tries < wanted * 20; tries++) {
    const r = radiusM * Math.sqrt(rand());
    const a = rand() * Math.PI * 2;
    const x = Math.round(r * Math.cos(a));
    const z = Math.round(r * Math.sin(a));
    if (Math.hypot(x, z) < DESTINATION_MIN_M) continue;
    if (docks.some(dock => Math.hypot(dock.x - x, dock.z - z) < 1000)) continue;
    docks.push({ id: docks.length + ',c', name: 'Cabin ' + docks.length, x, z, headingDeg: Math.floor(rand() * 360) });
  }
  return docks;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** The docks a board at `dock` sends work to: the near ones, found or not, and the found ones up to 25 km. */
function destinationsOf(dock, all, found) {
  const near = [];
  const far = [];
  for (const other of all) {
    if (other.id === dock.id) continue;
    const away = distance(dock, other);
    if (away >= DESTINATION_MIN_M && away <= DESTINATION_RADIUS_M) near.push(other);
    else if (away > DESTINATION_RADIUS_M && away <= LONG_HAUL_RADIUS_M && found.has(other.id)) far.push(other);
  }
  return near.concat(far);
}

/** Special jobs as skill-wiring.js would plan them: sights off the route, an outpost pier and a fire a few km away. */
function skillStub(dock, rand) {
  const off = (job, metres) => ({ x: (job.origin.x + job.dest.x) / 2 + metres, z: (job.origin.z + job.dest.z) / 2 - metres });
  const away = () => {
    const a = rand() * Math.PI * 2;
    const r = 2000 + rand() * 4000;
    return { x: dock.x + r * Math.cos(a), z: dock.z + r * Math.sin(a) };
  };
  return {
    kinds: ['scenic', 'supplyrun', 'bomber'],
    plan(kind, job) {
      if (kind === 'scenic') return { sights: [Object.assign({ kind: 'peak', name: 'A', y: 0 }, off(job, 700)), Object.assign({ kind: 'falls', name: 'B', y: 0 }, off(job, -500))] };
      const at = away();
      if (kind === 'supplyrun') return { pier: { id: 'pier/' + job.id, name: 'Outpost', x: at.x, z: at.z, facing: 0, berth: at } };
      return { fire: { id: 'fire/' + job.id, name: 'Fire', x: at.x, z: at.z } };
    },
  };
}

function pickGrade(rand, pilot) {
  let left = rand();
  for (const [grade, odds] of pilot.gradeOdds) {
    left -= odds;
    if (left < 0) return grade;
  }
  return 'C';
}

/** Cruise in km per minute of the hangar's aircraft with its upgrades. */
function cruiseKmPerMin(hangar) {
  let kt = 95 + (flownType(hangar) === 'seaeagle' ? SPEED_UP_KT.seaEagle : 0);
  for (const id of hangar.upgrades) kt += SPEED_UP_KT[id] || 0;
  return kt * KM_PER_MIN_PER_KT;
}

const PRICES = Object.fromEntries(UPGRADES.map(item => [item.id, item.priceUsd]).concat([['seaeagle', PLANES.seaeagle.priceUsd]]));
/** What a pilot buys, in order: the radio and then straight to the Sea Eagle, or everything the goal line names. */
export const PLANS = {
  radioThenSeaEagle: ['radio', 'seaeagle'],
  goalLine: UPGRADES.map(item => item.id).sort((a, b) => PRICES[a] - PRICES[b]).concat(['seaeagle']),
};

function bestPay(cards) {
  return cards.reduce((best, card) => (offeredPay(card) > offeredPay(best) ? card : best));
}

function anyCard(cards, rand) {
  return cards[Math.floor(rand() * cards.length)];
}

/**
 * Which card the pilot takes: the best pay, the best pay per minute of flight, any one, or (typical) the best pay
 * every other time and any one otherwise: a pilot who likes the money but also where a job goes.
 */
const CHOOSERS = {
  bestPay,
  bestRate: (cards, minutesOf) => cards.reduce((best, card) => (offeredPay(card) / minutesOf(card) > offeredPay(best) / minutesOf(best) ? card : best)),
  any: (cards, minutesOf, rand) => anyCard(cards, rand),
  typical: (cards, minutesOf, rand) => (rand() < 0.5 ? bestPay(cards) : anyCard(cards, rand)),
};

/**
 * One journey. options: { docks, seed, level: 'easy' | 'normal', plan: PLANS key, choose: CHOOSERS key, conditions:
 * (rand) -> the conditions of a board (default: quiet), fuel: true (Fuel & weight Real), pilot (default PILOT), maxJobs }.
 * -> { boughtAt: deliveries when each item was bought ({ radio: 4, seaeagle: 33, ... }), minutes, earned (by line), money,
 * lowestUsd (the least money held after the start), ... }.
 */
export function playJourney(options) {
  const rand = seededRandom(options.seed);
  const pilot = options.pilot || PILOT;
  const level = LEVELS[options.level];
  const plan = PLANS[options.plan || 'radioThenSeaEagle'].slice();
  const choose = CHOOSERS[options.choose || 'bestPay'];
  const lookOf = options.conditions || (() => quietConditions());
  const home = { id: 'home', name: 'Home dock', x: 0, z: 0, headingDeg: 0 };
  const all = [home].concat(options.docks);
  const found = new Set(['home']);
  const hangar = createHangar();
  const out = {
    boughtAt: {}, minutes: 0, money: START_MONEY_USD, lowestUsd: START_MONEY_USD, repairs: 0, tows: 0, delivered: 0, attempts: 0,
    earned: { pay: 0, weather: 0, tip: 0, skillTip: 0, streak: 0, fuel: 0, repair: 0, tow: 0 },
    skillPay: 0, specialPay: 0, cards: 0, bonusCards: 0, bonusShareSum: 0,
  };
  let dock = home;
  let streak = 0;
  const maxJobs = options.maxJobs || 400;
  // after everything in the plan is bought, this many deliveries more, counted apart (out.after)
  let extraJobs = options.extraJobs || 0;
  out.after = { jobs: 0, minutes: 0, incomeUsd: 0 };
  out.waitMinutes = 0;
  // the boards as the game posts them: each slot on played time (posting-model.js), the cards the pilot took gone
  // until their slot posts again; posting false: a new round of boards at each delivery (the game before PLAN 60)
  const posting = options.posting !== false;
  const taken = createClaims();
  let clockS = 0;
  while ((plan.length || extraJobs > 0) && out.delivered < maxJobs) {
    const counting = !plan.length;
    const capacity = capacityOf(hangar);
    const boardLook = lookOf(rand);
    const input = {
      seed: options.seed, site: dock, destinations: destinationsOf(dock, all, found),
      count: capacity.boardJobs, capacity, payFactor: level.payFactor, isNew: id => !found.has(id),
      skills: skillStub(dock, rand), outlook: () => boardLook,
    };
    if (posting) input.rounds = slotRounds(options.seed, dock.id, capacity.boardJobs, clockS);
    else input.round = out.delivered;
    let cards = boardAt(input);
    if (posting) {
      pruneClaims(taken, id => isPosted(options.seed, id, clockS));
      cards = unclaimed(cards, taken);
      if (!cards.length) {
        // everything here taken: the pilot waits for the next card (in play they would fly on: much the same time)
        const nextS = nextBoardPostS(options.seed, dock.id, capacity.boardJobs, clockS);
        const waitMin = (nextS - clockS) / 60;
        clockS = nextS;
        out.minutes += waitMin;
        out.waitMinutes += waitMin;
        if (counting) out.after.minutes += waitMin;
        continue;
      }
    }
    if (!cards.length) throw new Error('no work at ' + dock.id);
    out.cards += cards.length;
    for (const card of cards) {
      if (card.bonus) {
        out.bonusCards++;
        out.bonusShareSum += card.bonus.share;
      }
    }
    const minutesOf = card => WEATHER_FLIGHT_OVERHEAD_MIN + card.distanceKm / cruiseKmPerMin(hangar);
    const job = choose(cards, minutesOf, rand);
    const minutes = minutesOf(job);
    if (posting) {
      claimJob(taken, job.id);
      clockS += (minutes + DOCK_MIN_PER_JOB) * 60;
    }
    out.minutes += minutes;
    if (counting) out.after.minutes += minutes;
    out.attempts++;
    const fuelKg = options.fuel === false ? 0 : minutes * BURN_KG_PER_MIN;
    if (rand() < pilot.towShare) {
      const towUsd = Math.min(out.money, TOW_USD);
      out.money -= towUsd;
      out.earned.tow -= towUsd;
      out.tows++;
      if (counting) out.after.incomeUsd -= towUsd;
    }
    let rewound = false;
    if (rand() < pilot.crashShare) {
      streak = 0;
      if (rand() >= pilot.rewoundShare) {
        const repairUsd = Math.min(out.money, Math.round(REPAIR_USD * level.repairFactor));
        out.money -= repairUsd;
        out.earned.repair -= repairUsd;
        out.repairs++;
        if (counting) out.after.incomeUsd -= repairUsd;
        out.lowestUsd = Math.min(out.lowestUsd, out.money);
        releaseJob(taken, job.id); // the job is lost: back on its board while its slot still posts it
        continue; // back at the same dock
      }
      rewound = true;
    }
    const skillScore = job.skill ? pilot.skillScore[0] + rand() * (pilot.skillScore[1] - pilot.skillScore[0]) : null;
    const slip = deliverySlip(job, {
      title: '', grade: pickGrade(rand, pilot), rewound, streak, fuelKg, skillScore, moneyUsd: out.money,
    });
    for (const line of slip.lines) {
      const key = { pay: 'pay', weather: 'weather', landing: 'tip', skill: 'skillTip', streak: 'streak', fuel: 'fuel' }[line.id];
      out.earned[key] += line.usd;
    }
    if (job.skill) out.skillPay += slip.totalUsd;
    if (job.special) out.specialPay += slip.totalUsd;
    out.money += slip.totalUsd;
    out.lowestUsd = Math.min(out.lowestUsd, out.money);
    out.delivered++;
    if (counting) {
      out.after.jobs++;
      out.after.incomeUsd += slip.totalUsd;
      extraJobs--;
    }
    streak++;
    if (!job.dest.berthless) {
      dock = all.find(other => other.id === job.dest.id);
      found.add(dock.id);
    }
    while (plan.length && out.money >= PRICES[plan[0]]) {
      out.money -= PRICES[plan[0]];
      buy(hangar, plan[0]);
      out.boughtAt[plan[0]] = out.delivered;
      plan.shift();
    }
  }
  out.found = [...found];
  out.capacity = capacityOf(hangar);
  return out;
}

/** The median of a list of numbers. */
export function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Many journeys: options as playJourney (docks, level, plan, choose, conditions) and runs. -> medians of the
 * deliveries at each purchase, flight hours to the Sea Eagle, and the shares of the money from each line.
 */
export function playMany(options, runs = 60) {
  const results = [];
  for (let i = 0; i < runs; i++) results.push(playJourney(Object.assign({}, options, { seed: 1000 + i * 7919 })));
  const at = id => median(results.map(result => result.boughtAt[id] == null ? Infinity : result.boughtAt[id]));
  const sum = key => results.reduce((total, result) => total + result.earned[key], 0);
  const income = sum('pay') + sum('weather') + sum('tip') + sum('skillTip') + sum('streak');
  const plan = PLANS[options.plan || 'radioThenSeaEagle'];
  const cards = results.reduce((total, result) => total + result.cards, 0);
  const bonusCards = results.reduce((total, result) => total + result.bonusCards, 0);
  return {
    boughtAt: Object.fromEntries(plan.map(id => [id, at(id)])),
    hoursToSeaEagle: median(results.map(result => result.minutes)) / 60,
    perJobUsd: income / results.reduce((total, result) => total + result.delivered, 0),
    shares: {
      weather: sum('weather') / income,
      tips: (sum('tip') + sum('skillTip')) / income,
      streak: sum('streak') / income,
      skillJobs: results.reduce((total, result) => total + result.skillPay, 0) / income,
      specials: results.reduce((total, result) => total + result.specialPay, 0) / income,
      fuel: -sum('fuel') / income,
      repairs: -(sum('repair') + sum('tow')) / income,
    },
    bonusCardShare: bonusCards / cards,
    meanBonusShare: bonusCards ? results.reduce((total, result) => total + result.bonusShareSum, 0) / bonusCards : 0,
    lowestUsd: Math.min(...results.map(result => result.lowestUsd)),
    allBought: results.every(result => plan.every(id => result.boughtAt[id] != null)),
  };
}

/**
 * Play time a job takes beyond its flight (WEATHER_FLIGHT_OVERHEAD_MIN and the cruise): at the dock, reading the
 * board, loading, mooring and the slip. The rate per hour of play counts it; the flight minutes alone do not.
 */
export const DOCK_MIN_PER_JOB = 1;

/**
 * What a pilot earns per hour of play once the plan is bought (the Sea Eagle and, with plan goalLine, every upgrade):
 * `extraJobs` deliveries more on each of `runs` journeys (options as playJourney), income less repairs and tows over
 * flight minutes plus DOCK_MIN_PER_JOB a job. -> dollars an hour.
 */
export function playedRatePerHour(options, runs = 60) {
  let incomeUsd = 0;
  let minutes = 0;
  for (let i = 0; i < runs; i++) {
    const result = playJourney(Object.assign({ extraJobs: 40 }, options, { seed: 1000 + i * 7919 }));
    incomeUsd += result.after.incomeUsd;
    minutes += result.after.minutes + result.after.jobs * DOCK_MIN_PER_JOB;
  }
  return incomeUsd / minutes * 60;
}

/* ---- weather for the simulation: Wind Real, Weather Changing, a day cycle ---- */

/** A board's conditions on a mixed day: Wind Real's bands, Weather Changing's odds, about a sixth of the time dark. */
export function mixedConditions(windBands) {
  const weathers = [['clear', 0.42], ['haze', 0.26], ['overcast', 0.2], ['fog', 0.12]];
  return rand => {
    let left = rand();
    let band = windBands[windBands.length - 1];
    for (const entry of windBands) {
      left -= entry.weight;
      if (left < 0) {
        band = entry;
        break;
      }
    }
    const windKt = band.minKt + rand() * (band.maxKt - band.minKt);
    const gustKt = windKt * (1 + band.gustFractionMin + rand() * (band.gustFractionMax - band.gustFractionMin));
    const exposure = 0.3 + rand() * 0.7;
    const placeKt = windKt * exposure;
    let pick = rand();
    let weather = 'clear';
    for (const [kind, odds] of weathers) {
      pick -= odds;
      if (pick < 0) {
        weather = kind;
        break;
      }
    }
    const clock = rand();
    const night = clock < 0.15;
    const twilight = !night && clock < 0.22;
    return {
      windKt, gustKt, placeKt, crossKt: placeKt * Math.abs(Math.sin(rand() * Math.PI)), weather, changing: rand() < 0.1,
      minutesToDark: night ? 0 : twilight ? 2 + rand() * 6 : 30 + rand() * 120, phase: night ? 'night' : twilight ? 'dusk' : 'day',
    };
  };
}

/* ---- Coast Air's captains beside the player (PLAN row 60) ---- */

/**
 * A ferry's km (the route table's: the cruise) from the berth-to-berth km on the real coast, the least-squares line
 * through all 15,857 routes of ferry-routes.json: km = 1.054 x + 1.87 (short routes go round more: 2.25 km apart, 5.8 km).
 */
export const FERRY_KM = Object.freeze({ PER_KM: 1.054, PLUS_KM: 1.87 });
/** Captains are stepped this often (s of played time). */
const CAPTAIN_STEP_S = 5;
/**
 * A captain's leg is a whole flight (PLAN row 64): how long the real ones take, measured by flying every 20th pair of
 * ferry-routes.json with a ferry both ways in the worker's own way (node tools/measure-leg-flights.mjs --every 20: 764
 * flights, 762 moored, 2 went round, none crashed or ran out of time). From the mooring to moored at the far dock a
 * flight takes BASE_S + PER_KM_S x the ferry's km (the least-squares line; the median flight 795 s); of that the
 * medians: OUT_S to the lift-off (RUN_S of it the take-off run), FINAL_S from the start of the final to the touchdown,
 * IN_S from the touchdown to moored. NO_FLIGHT of the routes do not fly (the flight goes round): no captain takes them.
 */
export const LEG_FLIGHT_FIT = Object.freeze({ BASE_S: 400.2, PER_KM_S: 20.83, OUT_S: 82, RUN_S: 21, FINAL_S: 61, IN_S: 179, NO_FLIGHT: 2 / 764 });

/** The whole flight of a leg over a ferry of `km` by the measured fit, or null for the share of routes that do not fly. */
export function fittedFlight(km, fromId, toId, fit = LEG_FLIGHT_FIT) {
  const pick = seededRandom(mixSeed(hashString(fromId), hashString(toId), 64))();
  if (pick < fit.NO_FLIGHT) return null;
  const s = fit.BASE_S + fit.PER_KM_S * km;
  const waterS = s - fit.IN_S;
  return { s, rollS: fit.OUT_S - fit.RUN_S, airS: fit.OUT_S, finalS: waterS - fit.FINAL_S, waterS };
}

/**
 * Captains in Beavers flying beside a player for `hours` of play on the made-up coast, with the game's own models: the
 * boards (board-model.js) the player would see, drawn with the player's aircraft (the Sea Eagle with every upgrade, as
 * their journey ends), less the cards taken (board-claims-model.js); the captains' choice and legs (captain-model.js,
 * company-model.js); the docks the player found on their journey (playJourney); the boards posted on the company's
 * clock (posting-model.js). The cards the player takes are not taken off (one card in many). options: { docks, seed,
 * level, captains (how many), hours, foundLimit (only the first so many docks found, home included; default all),
 * stepS (the played time handed over at a time; default 5), routeDelayS (a ferry's km is not known until so long
 * after it was first asked for, as when the traffic's worker works it out; default 0: known at once), flightDelayS
 * (the same for a leg's whole flight), timer (true: the legs by the timer of PLAN row 60, 240 s beside the cruise, not
 * by the whole flights' measured times: fittedFlight) }.
 * -> { shareUsdPerHour (the player's 25 %), grossUsdPerHour, jobs, ferries, idleShare (of the captains' time at a
 * dock with nothing to take), found (docks found), legs (every leg begun: [captain id, kind, startS, from, to, job id
 * or the job flown empty for]) }.
 */
export function playCaptains(options) {
  const level = LEVELS[options.level];
  const journey = playJourney({ docks: options.docks, seed: options.seed, level: options.level, plan: 'goalLine', choose: 'typical', extraJobs: 40 });
  const home = { id: 'home', name: 'Home dock', x: 0, z: 0, headingDeg: 0 };
  const all = [home].concat(options.docks);
  // the docks found, in the order found (home first); foundLimit: only so many, as early in a journey
  const found = new Set(journey.found.slice(0, options.foundLimit || Infinity));
  const known = all.filter(dock => found.has(dock.id));
  const company = createCompany();
  for (let i = 0; i < options.captains; i++) assignCaptain(company, 'a' + (i + 2), home, options.seed, i);
  const count = journey.capacity.boardJobs;
  const boardOf = (dock, atS) => {
    const rounds = slotRounds(options.seed, dock.id, count, atS == null ? company.clockS : atS);
    const cards = boardAt({
      seed: options.seed, site: dock, destinations: destinationsOf(dock, all, found), rounds,
      count, capacity: journey.capacity, payFactor: level.payFactor, isNew: id => !found.has(id),
      skills: skillStub(dock, seededRandom(mixSeed(options.seed, hashString(dock.id), rounds[0]))), outlook: null,
    });
    return unclaimed(cards, company.claims);
  };
  const stepS = options.stepS || CAPTAIN_STEP_S;
  // a route asked for the first time is known routeDelayS of played time later (0: at once)
  const askedAtS = new Map();
  const knownAfter = (key, delayS) => {
    if (!askedAtS.has(key)) askedAtS.set(key, company.clockS);
    return company.clockS - askedAtS.get(key) >= (delayS || 0);
  };
  const routeKnown = key => knownAfter(key, options.routeDelayS);
  const routeKm = (a, b) => {
    const p = all.find(dock => dock.id === a);
    const q = all.find(dock => dock.id === b);
    return Math.round((distance(p, q) / 1000 * FERRY_KM.PER_KM + FERRY_KM.PLUS_KM) * 100) / 100;
  };
  const world = {
    over: (jobId, clockS) => isOver(options.seed, jobId, clockS),
    holdMaxS: HOLD_MAX_S,
    typeOf: () => 'beaver',
    docks: known,
    board: boardOf,
    found: id => found.has(id),
    routeKm: (a, b) => (routeKnown(a + '>' + b) ? routeKm(a, b) : undefined),
  };
  // every leg a whole flight with the measured times, known flightDelayS after it is first asked for
  if (!options.timer) {
    world.flightOf = (a, b) => (knownAfter('flight ' + a + '>' + b, options.flightDelayS) ? fittedFlight(routeKm(a, b), a, b) : undefined);
  }
  let idleS = 0;
  let ferries = 0;
  const legs = [];
  // where the captains' time goes, by the legs begun: at the docks and taking off and landing, the cruise with a load,
  // flown empty
  const time = { overheadS: 0, cruiseS: 0, emptyS: 0 };
  const totalS = options.hours * 3600;
  for (let t = 0; t < totalS; t += stepS) {
    for (const event of advanceCompany(company, stepS, world)) {
      if (event.kind === 'ferry') ferries++;
      if (event.kind !== 'took' && event.kind !== 'ferry') continue;
      const leg = event.leg;
      legs.push([event.captainId, leg.kind, leg.startS, leg.from.id, leg.to.id, leg.job ? leg.job.id : leg.forJob]);
      const times = legTimes(event.leg, 'beaver');
      if (event.kind === 'ferry') time.emptyS += times.totalS;
      else {
        time.cruiseS += times.cruiseS;
        time.overheadS += times.totalS - times.cruiseS;
      }
    }
    for (const captain of company.captains) if (captainNow(captain, 'beaver', company.clockS).phase === 'idle') idleS += stepS;
  }
  const grossUsd = company.captains.reduce((sum, captain) => sum + captain.grossUsd, 0);
  return {
    shareUsdPerHour: company.earnedUsd / options.hours,
    grossUsdPerHour: grossUsd / options.hours,
    jobs: company.jobs,
    ferries,
    idleShare: idleS / (totalS * options.captains),
    found: found.size,
    legs,
    overheadShare: time.overheadS / (totalS * options.captains),
    cruiseShare: time.cruiseS / (totalS * options.captains),
    emptyShare: time.emptyS / (totalS * options.captains),
  };
}

