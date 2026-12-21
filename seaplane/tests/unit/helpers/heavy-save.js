// A realistic heavy save for the tests of moving the progress to another device (ARCHITECTURE 4.27): many hours of
// play, in the shape the game stores it. { 'career': ..., 'flightlog': ..., ... } by store key. Deterministic.
import { COMPANY_VERSION } from '../../../js/features/career/company-model.js';
import { UPGRADES, PAINTS } from '../../../js/features/career/hangar-config.js';
import { MAX_ENTRIES } from '../../../js/features/flightlog/config.js';
import { createLog, recordCustom, recordFlight, serializeLog } from '../../../js/features/flightlog/logbook-model.js';

const DAY_MS = 86400000;
/** 1 December 2026, 10:00 UTC: the first day of this save's play. */
export const HEAVY_START_MS = Date.UTC(2026, 11, 1, 10);

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ['Heron Arm', 'Skarvnes Light', 'Otter Cove', 'Grey Narrows', 'Salmon Reach', 'Kelp Sound', 'Raven Bight', 'Tern Skerry'];
const FEEDBACK = [
  'Smooth and level: a fine landing.', 'Firm: 380 ft/min. Round out a little earlier and hold the nose up.',
  'Fast: 71 kt. Close the throttle sooner and let the speed come off before the water.',
  'One wing low: 6 degrees of bank. Level the wings before the floats touch.',
];

function sites(count, next) {
  const out = {};
  for (let i = 0; i < count; i++) {
    out[(i % 15 - 7) + ',' + (-Math.floor(i / 15) - 1)] = { discovered: true, discoveredAt: HEAVY_START_MS + Math.floor(next() * 19 * DAY_MS) };
  }
  return out;
}

function dock(id, name, x, z) {
  return { id, name, x, z, headingDeg: 210 };
}

function work() {
  const home = dock('home', 'Home dock', 0, 0);
  const cabin = dock('3,-2', 'Heron Arm', 3420.5, -2210.25);
  return {
    v: 3, started: true, seed: 4242, money: 48350, fuelKg: 181.4, fuelDueKg: 38.6,
    job: {
      id: 'j-3,-2-41-1', kind: 'cargo', what: 'building timber', kg: 520, pay: 612, distanceKm: 7.4, origin: home, dest: cabin,
      grade: null, rewound: false, bonus: { factor: 1.15, reasons: ['gusty at the destination'] },
    },
    lastDock: home, where: { x: 812.4, y: 310.2, z: -1404.9, headingDeg: 48.2, airspeedMps: 52.1, throttle: 0.7, flaps: 0, airborne: true },
    crashPending: false,
    lastSlip: { lines: [{ label: 'Building timber to Heron Arm', usd: 540 }, { label: 'Landing tip (A)', usd: 108 }, { label: 'Fuel 31 kg', usd: -62 }], totalUsd: 586 },
    jobsDone: 96, earnedUsd: 61240, streak: 7,
    hangar: {
      v: 2, flown: 'a2', upgrades: UPGRADES.map(upgrade => upgrade.id), paint: 'night', paints: PAINTS.map(paint => paint.id),
      fleet: [
        { id: 'a1', type: 'beaver', registration: 'C-GFLT' }, { id: 'a2', type: 'seaeagle', registration: 'C-GFLA' },
        { id: 'a3', type: 'beaver', registration: 'C-GFLB' }, { id: 'a4', type: 'seaeagle', registration: 'C-GFLC' },
      ],
    },
    outlook: { round: 96, cards: {} },
    legs: 131, legOpen: true, quietLegs: 2, event: null, call: null, trouble: null,
    company: company(home, cabin),
  };
}

/**
 * Coast Air with two people flying, as the company of the game under test saves it: pilots hired on a route (PLAN
 * row 55, version 1), or captains who fly two aircraft of the fleet (PLAN row 60, from version 2). Either way the
 * game reads it as it is, with nothing converted.
 */
function company(home, cabin) {
  const cove = dock('5,-4', 'Otter Cove', 5210, -4380);
  if (COMPANY_VERSION === 1) {
    return { v: 1, clockS: 41200.5, earnedUsd: 22310, runs: 188, pilots: [pilot('p1', 'Erik', 'C-GFLD', home, cabin), pilot('p2', 'Ingrid', 'C-GFLE', home, cove)] };
  }
  return { v: COMPANY_VERSION, clockS: 41200.5, earnedUsd: 22310, jobs: 188, captains: [captain('c1', 'Erik', 'a3', cabin), captain('c2', 'Ingrid', 'a4', cove)], notice: null };
}

function pilot(id, name, registration, a, b) {
  return { id, name, registration, route: { a, b }, dir: 1, runStartS: 41100, runs: 94, earnedUsd: 11155 };
}

function captain(id, name, aircraftId, at) {
  return { id, name, aircraftId, dock: { id: at.id, name: at.name, x: at.x, z: at.z }, leg: null, waitUntilS: 41200.5, legs: 131, jobs: 94, grossUsd: 37180, shareUsd: 11155 };
}

/** A saved logbook of `entries` entries, after `earlier` flights whose entries it no longer keeps (their totals stay). */
function logbook(entries, next, earlier = 310) {
  const log = createLog();
  for (let i = 0; i < entries; i++) {
    const time = HEAVY_START_MS + Math.floor((i / entries) * 20 * DAY_MS);
    if (i % 5 === 4) {
      const name = NAMES[i % NAMES.length];
      recordCustom(log, { type: 'job', title: 'Delivered · ' + name, detail: '420 kg of supplies · $' + (300 + (i * 37) % 400) + ' · landing tip', time, data: { usd: 300 + (i * 37) % 400, dest: name } }, time);
      continue;
    }
    const score = 55 + Math.floor(next() * 45);
    const landing = {
      score, grade: score > 90 ? 'A' : score > 75 ? 'B' : 'C', feedback: FEEDBACK[i % FEEDBACK.length], sinkFpm: 120 + next() * 300,
      pitchDeg: 2 + next() * 6, bankDeg: next() * 5, speedKt: 52 + next() * 20, bounces: i % 4 === 0 ? 1 : 0, crosswindKt: next() * 9,
    };
    recordFlight(log, { durationS: 240 + next() * 900, distanceM: 4000 + next() * 22000, maxAltFt: 600 + next() * 2400, outcome: 'landed' }, landing, null, time);
  }
  // hours flown before the entries the logbook still keeps
  log.totals.flights += earlier;
  log.totals.flightSeconds += earlier * 640;
  log.totals.distanceM += earlier * 14000;
  log.totals.landings += Math.max(0, earlier - 10); // ten of them ended some other way
  return serializeLog(log);
}

function landmarks(count, next) {
  const found = {};
  for (let i = 0; i < count; i++) {
    found[(i % 12 - 6) + ',' + (Math.floor(i / 12) + 2)] = i % 3 === 0
      ? { at: HEAVY_START_MS + Math.floor(next() * 20 * DAY_MS), site: true }
      : { at: HEAVY_START_MS + Math.floor(next() * 20 * DAY_MS) };
  }
  return { v: 1, found };
}

/** The heavy save: 150 docks found, a full logbook, 120 landmarks, four aircraft, every upgrade, a job aboard, rules of play set. */
export function heavySave({ logEntries = MAX_ENTRIES } = {}) {
  const next = random(20261201);
  return {
    career: { v: 1, sites: sites(150, next), work: work() },
    flightlog: logbook(logEntries, next),
    landmarks: landmarks(120, next),
    atmosphere: { v: 1, hours: 15.37 },
    'best.rings': 71.42,
    'set.workLevel': 'normal', 'set.wind': 'real', 'set.waves': 'real', 'set.weather': 'cycle', 'set.time': 'cycle', 'set.fuel': 'real',
    'set.traffic': 'on', 'set.events': 'on',
  };
}

/** A light save: a journey just begun. */
export function lightSave() {
  return {
    career: {
      v: 1, sites: { '1,-1': { discovered: true, discoveredAt: HEAVY_START_MS } },
      work: { v: 3, started: true, seed: 7, money: 470, jobsDone: 1, earnedUsd: 170, streak: 1 },
    },
    flightlog: logbook(3, random(3), 0),
  };
}
