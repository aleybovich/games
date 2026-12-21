// Coast Air, the work game's own company (PLAN row 55, ARCHITECTURE 4.18.4): pilots hired for a price, each flying a
// route between two docks the player has found, back and forth, paid for each run on arrival. Pure.
//
// Time is played time: the company's clock (`clockS`) only goes forward, by the simulation time the work game flies
// (the wiring adds it step by step; nothing while the game is closed, paused, in a menu or on the crash screen; Turbo
// runs it as fast as the world). A rewind does not take it back, nor the money paid: the company is not part of the
// flight that a rewind restores. Saved inside the journey as `work.company`:
// { v, clockS, earnedUsd, runs, pilots: [pilot] }
//   pilot: { id, name, registration, route: { a, b (docks { id, name, x, z }: the berths), wayKm ([a to b, b to a]:
//            the cruise of the ferry flown each way, the traffic's ferryRoute; missing in older saves: berth to berth) },
//            dir (0: a to b, 1: b to a), runStartS (the clock when the run under way began), runs, earnedUsd }
import {
  HIRE_USD, HOLD_MAX_S, MPS_PER_KT, PAY, PILOT_NAMES, REGISTRATION_LAST_LETTERS, ROUTE_MAX_M, ROUTE_MIN_M, RUN,
} from './company-config.js';

export const COMPANY_VERSION = 1;
const METRES_PER_KM = 1000;
const SECONDS_PER_HOUR = 3600;
/** A step never settles more runs than this for one pilot (a guard: one step is a fraction of a second). */
const MAX_RUNS_PER_STEP = 1000;
const FALLBACK_REGISTRATION = 'C-GFLT';

/** A company with nobody hired yet. */
export function createCompany() {
  return { v: COMPANY_VERSION, clockS: 0, earnedUsd: 0, runs: 0, pilots: [] };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

/** A dock as a route keeps it: { id, name, x, z }, or null. */
export function routeDock(dock) {
  if (!isPlainObject(dock) || typeof dock.id !== 'string' || !Number.isFinite(dock.x) || !Number.isFinite(dock.z)) return null;
  return { id: dock.id, name: String(dock.name || ''), x: dock.x, z: dock.z };
}

/** Berth to berth, in km. */
export function routeKm(route) {
  return Math.hypot(route.b.x - route.a.x, route.b.z - route.a.z) / METRES_PER_KM;
}

function validWayKm(wayKm) {
  return Array.isArray(wayKm) && wayKm.length === 2 && wayKm.every(km => Number.isFinite(km) && km > 0) ? [wayKm[0], wayKm[1]] : null;
}

/**
 * A route { a, b } of two different docks ROUTE_MIN_M to ROUTE_MAX_M apart, as kept (with its wayKm when it has
 * them); null when it is not one.
 */
export function validRoute(route) {
  if (!isPlainObject(route)) return null;
  const a = routeDock(route.a);
  const b = routeDock(route.b);
  if (!a || !b || a.id === b.id) return null;
  const metres = Math.hypot(b.x - a.x, b.z - a.z);
  if (metres < ROUTE_MIN_M || metres > ROUTE_MAX_M) return null;
  const wayKm = validWayKm(route.wayKm);
  return wayKm ? { a, b, wayKm } : { a, b };
}

/** The cruise of a run from the route's a to b (dir 0) or back (dir 1), in km: the way flown, else berth to berth. */
export function runKm(route, dir) {
  return route.wayKm ? route.wayKm[dir === 1 ? 1 : 0] : routeKm(route);
}

function restorePilot(saved, clockS) {
  if (!isPlainObject(saved) || typeof saved.id !== 'string' || typeof saved.name !== 'string') return null;
  const route = validRoute(saved.route);
  if (!route) return null;
  return {
    id: saved.id,
    name: saved.name,
    registration: typeof saved.registration === 'string' ? saved.registration : '',
    route,
    dir: saved.dir === 1 ? 1 : 0,
    runStartS: Math.min(clockS, finiteOr(saved.runStartS, clockS)),
    runs: Math.max(0, Math.floor(finiteOr(saved.runs, 0))),
    earnedUsd: Math.max(0, finiteOr(saved.earnedUsd, 0)),
  };
}

/** The company from what the store gave back (missing, damaged or older): a bad pilot is dropped, the rest kept. */
export function restoreCompany(saved) {
  const company = createCompany();
  if (!isPlainObject(saved)) return company;
  company.clockS = Math.max(0, finiteOr(saved.clockS, 0));
  company.earnedUsd = Math.max(0, finiteOr(saved.earnedUsd, 0));
  company.runs = Math.max(0, Math.floor(finiteOr(saved.runs, 0)));
  const pilots = Array.isArray(saved.pilots) ? saved.pilots : [];
  for (const entry of pilots) {
    const pilot = restorePilot(entry, company.clockS);
    if (pilot && company.pilots.length < HIRE_USD.length && !company.pilots.some(p => p.id === pilot.id)) company.pilots.push(pilot);
  }
  return company;
}

/* ---- runs: their time and their pay ---- */

/** The played time of a run over `km`: { dockS, departS, cruiseS, arriveS, totalS }. */
export function runTimes(km) {
  const cruiseS = Math.max(0, km) * METRES_PER_KM / (RUN.CRUISE_KT * MPS_PER_KT);
  return {
    dockS: RUN.DOCK_S, departS: RUN.DEPART_S, cruiseS, arriveS: RUN.ARRIVE_S,
    totalS: RUN.DOCK_S + RUN.DEPART_S + cruiseS + RUN.ARRIVE_S,
  };
}

/** What a run over `km` pays, at the Work level's pay factor: whole dollars. */
export function runPayUsd(km, payFactor) {
  return Math.round((PAY.BASE_USD + PAY.PER_KM_USD * Math.max(0, km)) * (payFactor > 0 ? payFactor : 1));
}

/** What a pilot on a route of `km` earns per hour of played time. */
export function ratePerHourUsd(km, payFactor) {
  return runPayUsd(km, payFactor) / runTimes(km).totalS * SECONDS_PER_HOUR;
}

/** A route's runs there and back: { payUsd (each; berth to berth), totalS (each, on average), perHourUsd }. */
export function routeEarnings(route, payFactor) {
  const payUsd = runPayUsd(routeKm(route), payFactor);
  const totalS = (runTimes(runKm(route, 0)).totalS + runTimes(runKm(route, 1)).totalS) / 2;
  return { payUsd, totalS, perHourUsd: payUsd / totalS * SECONDS_PER_HOUR };
}

/* ---- hiring ---- */

/** The price of the next pilot, or null when every one is hired. */
export function hirePriceUsd(company) {
  return company.pilots.length < HIRE_USD.length ? HIRE_USD[company.pilots.length] : null;
}

/**
 * What stands in the way of hiring a pilot for `route`, or null: 'full' (every pilot hired) | 'away' (not at a dock) |
 * 'route' (not a route: two docks found, far enough apart and not too far) | 'money'. facts: { moneyUsd, atDock }.
 */
export function hireBlock(company, route, facts) {
  const price = hirePriceUsd(company);
  if (price == null) return 'full';
  if (!facts.atDock) return 'away';
  if (!validRoute(route)) return 'route';
  return facts.moneyUsd >= price ? null : 'money';
}

function mixSeed(seed, n) {
  let h = Math.imul((seed >>> 0) ^ 0x7f4a7c15, 0x9e3779b1) ^ Math.imul(n + 0x165667b1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

/** The name of the next pilot: a pick by the journey's seed, moved on past the names taken. */
export function nextPilotName(company, seed) {
  const taken = new Set(company.pilots.map(p => p.name));
  const start = mixSeed(seed, company.pilots.length) % PILOT_NAMES.length;
  for (let i = 0; i < PILOT_NAMES.length; i++) {
    const name = PILOT_NAMES[(start + i) % PILOT_NAMES.length];
    if (!taken.has(name)) return name;
  }
  return PILOT_NAMES[start];
}

/** A registration of the player's family: theirs with the last letter changed (C-GFLT: C-GFLA, C-GFLB, ...), none taken. */
export function companyRegistration(playerRegistration, taken) {
  const own = typeof playerRegistration === 'string' && playerRegistration.length > 1 ? playerRegistration : FALLBACK_REGISTRATION;
  const prefix = own.slice(0, -1);
  const used = new Set(taken || []);
  for (const letter of REGISTRATION_LAST_LETTERS) {
    const text = prefix + letter;
    if (text !== own && !used.has(text)) return text;
  }
  return prefix + REGISTRATION_LAST_LETTERS[0];
}

/** The registrations the pilots' aircraft carry. */
export function pilotRegistrations(company) {
  return company.pilots.map(p => p.registration);
}

/**
 * Hires the next pilot on `route` (the caller has checked hireBlock and taken the price): they start their first run
 * at the route's first dock now. options: { seed (the journey's), playerRegistration, taken (registrations in use
 * elsewhere: the hangar's fleet) }. -> the pilot.
 */
export function hirePilot(company, route, options) {
  const pilot = {
    id: 'p' + (company.pilots.length + 1),
    name: nextPilotName(company, options.seed),
    registration: companyRegistration(options.playerRegistration, pilotRegistrations(company).concat(options.taken || [])),
    route: validRoute(route),
    dir: 0,
    runStartS: company.clockS,
    runs: 0,
    earnedUsd: 0,
  };
  company.pilots.push(pilot);
  return pilot;
}

/**
 * A new route for pilot `pilotId`: their next run starts at its first dock now (the run under way is given up, unpaid).
 * -> null when done, else why not: 'unknown' | 'route' | 'same'.
 */
export function changeRoute(company, pilotId, route) {
  const pilot = company.pilots.find(p => p.id === pilotId);
  if (!pilot) return 'unknown';
  const next = validRoute(route);
  if (!next) return 'route';
  if (next.a.id === pilot.route.a.id && next.b.id === pilot.route.b.id) return 'same';
  pilot.route = next;
  pilot.dir = 0;
  pilot.runStartS = company.clockS;
  return null;
}

/* ---- where a pilot is ---- */

/** The run under way: from and to. */
export function legOf(pilot) {
  return pilot.dir === 1 ? { from: pilot.route.b, to: pilot.route.a } : { from: pilot.route.a, to: pilot.route.b };
}

function bearingDeg(dx, dz) {
  return (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
}

/** The point `fraction` (0..1) of the way along `path` ([{ x, z }], two points at least), and the heading there. */
export function alongPath(path, fraction) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  let left = Math.max(0, Math.min(1, fraction)) * total;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (left > length && i < path.length - 1) {
      left -= length;
      continue;
    }
    const share = length > 0 ? Math.min(1, left / length) : 1;
    return { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share, headingDeg: bearingDeg(b.x - a.x, b.z - a.z) };
  }
  return { x: path[0].x, z: path[0].z, headingDeg: 0 };
}

/**
 * Where a pilot's run stands at clock `clockS`: { phase: 'dock' (moored off `from`, loading) | 'depart' (taxiing out,
 * taking off) | 'cruise' | 'arrive' (landing at `to`) | 'due' (the time is up; waiting for the aircraft seen),
 * from, to, runS, leftS (to the end of the run), phaseLeftS, fraction (of the cruise flown), x, z (where the run
 * puts the aircraft: the dock, or in the cruise along `path` (the way flown, [{ x, z }]) when given, else the straight
 * line), headingDeg (along the way, or from `from` to `to`), times }.
 */
export function pilotNow(pilot, clockS, path) {
  const { from, to } = legOf(pilot);
  const times = runTimes(runKm(pilot.route, pilot.dir));
  const runS = Math.max(0, clockS - pilot.runStartS);
  const cruiseFrom = times.dockS + times.departS;
  const arriveFrom = cruiseFrom + times.cruiseS;
  let phase = 'due';
  let phaseEndS = Infinity;
  if (runS < times.dockS) [phase, phaseEndS] = ['dock', times.dockS];
  else if (runS < cruiseFrom) [phase, phaseEndS] = ['depart', cruiseFrom];
  else if (runS < arriveFrom) [phase, phaseEndS] = ['cruise', arriveFrom];
  else if (runS < times.totalS) [phase, phaseEndS] = ['arrive', times.totalS];
  const fraction = phase === 'cruise' ? (runS - cruiseFrom) / Math.max(1e-9, times.cruiseS) : phase === 'arrive' || phase === 'due' ? 1 : 0;
  const onWay = phase === 'cruise' && Array.isArray(path) && path.length > 1 ? alongPath(path, fraction) : null;
  return {
    phase, from, to, runS, fraction, times,
    leftS: Math.max(0, times.totalS - runS),
    phaseLeftS: Math.max(0, phaseEndS - runS),
    x: onWay ? onWay.x : from.x + (to.x - from.x) * fraction,
    z: onWay ? onWay.z : from.z + (to.z - from.z) * fraction,
    headingDeg: onWay ? onWay.headingDeg : bearingDeg(to.x - from.x, to.z - from.z),
  };
}

/* ---- the clock goes on ---- */

/** Pays pilot `pilot` for the run under way and starts the next, back the other way, at `nextStartS`. */
function deliverRun(company, pilot, payFactor, nextStartS, out) {
  const { from, to } = legOf(pilot);
  const usd = runPayUsd(routeKm(pilot.route), payFactor);
  pilot.runs += 1;
  pilot.earnedUsd += usd;
  company.runs += 1;
  company.earnedUsd += usd;
  pilot.dir = 1 - pilot.dir;
  pilot.runStartS = nextStartS;
  out.push({ pilotId: pilot.id, name: pilot.name, registration: pilot.registration, from, to, usd, runs: pilot.runs });
}

/**
 * The runs of one pilot that end now. sight: what the world shows of this run's aircraft (company-visual-model.js):
 * null (nothing), 'flying' (on its way to this run's dock: the pay waits for it, at most HOLD_MAX_S past the run's
 * time) or 'arrived' (moored off this run's dock: paid now, even before the run's time).
 */
function settlePilot(company, pilot, payFactor, sight, out) {
  let seen = sight;
  for (let i = 0; i < MAX_RUNS_PER_STEP; i++) {
    const totalS = runTimes(runKm(pilot.route, pilot.dir)).totalS;
    const runS = company.clockS - pilot.runStartS;
    if (seen === 'arrived') {
      deliverRun(company, pilot, payFactor, company.clockS, out);
    } else if (runS < totalS || (seen === 'flying' && runS < totalS + HOLD_MAX_S)) {
      return;
    } else {
      // on time (nothing seen) the next run starts when this one was due, so no played time is lost between runs
      deliverRun(company, pilot, payFactor, seen ? company.clockS : pilot.runStartS + totalS, out);
    }
    seen = null;
  }
}

/**
 * Played time goes on by dtS seconds: every run that ends is paid (at the Work level's payFactor) and the pilot turns
 * round. sightOf(pilot): what the world shows of the pilot's run (settlePilot), or omitted. -> the deliveries, in
 * order: [{ pilotId, name, registration, from, to, usd, runs }].
 */
export function advanceCompany(company, dtS, payFactor, sightOf) {
  const out = [];
  if (!(dtS > 0)) return out;
  company.clockS += dtS;
  for (const pilot of company.pilots) settlePilot(company, pilot, payFactor, sightOf ? sightOf(pilot) : null, out);
  return out;
}
