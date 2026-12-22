// One Coast Air captain (PLAN row 60, ARCHITECTURE 4.18.4): an agent like the player, flying an aircraft the player
// owns. Pure. Its state machine, on the company's played-time clock:
//
//   at a dock (idle) --choose--> a job leg:   loading -> depart -> cruise -> arrive -> (delivered, paid) -> unloading
//                    \                        -> at the job's dock (idle)
//                     `--------> a ferry leg (flown empty to a dock with work): depart -> cruise -> arrive -> at that
//                                dock (idle); or, with nothing anywhere, wait and look again
//
// The choice is a pure function of the board at the dock (the shared board: board-model.js less what was taken,
// board-claims-model.js), the docks the player has found, the ferry routes known (the traffic's table and worker), the
// aircraft's type and the whole flights known (PLAN row 64: every leg is a real flight, flown ahead of time by the
// traffic's pilot on the flight model in the traffic's worker, `facts.flightOf`; a job whose flight does not end
// moored at its dock is not taken). A leg keeps its flight's length and marks (`flight`), so its times are the
// flight's own: loading (a job), the flight from the mooring to moored at the far dock, unloading. The clock drives
// the leg (stepCaptain); what the world shows of its aircraft (`sight`) may end a leg early (moored at its dock:
// 'arrived') or hold it ('flying' there, up to holdMaxS): near the player the traffic's live pilot flies the same
// plan and reacts to the player, and the leg follows what is seen.
//
// Saved inside the company as:
// { id ('c1'), name, aircraftId (the fleet's 'a2'), dock ({ id, name, x, z }: where it is, or where its leg began; null
//   until put at home), leg (null, or { kind: 'job' | 'ferry', n, from, to, km (the cruise), startS, deliveredS (null
//   until delivered), job (a job leg's card: { id, kind, goods, seats, kg, pay, distanceKm, scenic }), forJob (a ferry
//   leg: the id of the job it flies to take, reserved from the other captains' ferries, or null), flight ({ s, rollS,
//   airS, finalS, waterS }: the whole flight's length and the times of its take-off run, lift-off, final and
//   touchdown, in s from the mooring), tourS (a scenic tour's round of its sights, added to the cruise) }), waitUntilS
//   (idle: the clock it chooses its next leg for, and that leg begins at), retryS (idle: not before this does it ask
//   again for a board or a route that was not known; 0 after a load), legs (legs begun), jobs (delivered), grossUsd (what
//   its jobs paid), shareUsd (the player's share of it) }
import { CAPTAIN, MPS_PER_KT, ROUTE_MAX_M, ROUTE_MIN_M } from './company-config.js';
import { PLANES } from './hangar-config.js';

const METRES_PER_KM = 1000;
/** One step never settles more than this many changes for one captain (a guard: one step is a fraction of a second). */
const MAX_CHANGES_PER_STEP = 1000;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function distanceM(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * A dock as a captain keeps it: { id, name, x, z }, or null. The records a captain and its leg keep (a dock, the
 * flight's marks, the job's card) are written once, and frozen to say so: a rewind's versions take a frozen record
 * as a value and compare it with one look (state-versions-model.js).
 */
export function captainDock(dock) {
  if (!isPlainObject(dock) || typeof dock.id !== 'string' || !Number.isFinite(dock.x) || !Number.isFinite(dock.z)) return null;
  return Object.freeze({ id: dock.id, name: String(dock.name || ''), x: dock.x, z: dock.z });
}

/** A new captain for aircraft `aircraftId`, at `dock` (the home dock; null: put there by the wiring), looking at once. */
export function createCaptain(id, name, aircraftId, dock, clockS) {
  return {
    id, name, aircraftId, dock: captainDock(dock), leg: null, waitUntilS: clockS, retryS: 0, legs: 0, jobs: 0, grossUsd: 0,
    shareUsd: 0,
  };
}

/* ---- what a captain may take ---- */

/** Is this card transport (passengers, freight, a scenic tour: dock to dock with a load), not a fire, a rescue or an outpost? */
export function isTransport(job) {
  if (!job || !(job.kg > 0) || !job.dest || job.dest.berthless) return false;
  if (job.kind !== 'passengers' && job.kind !== 'supply') return false;
  return !job.skill || job.skill.kind === 'scenic';
}

/** Does the card's load fit an aircraft of this type as built (no upgrades): its seats and its kg? */
export function fitsType(job, type) {
  const plane = PLANES[type];
  return !!plane && (job.seats || 0) <= plane.seats && job.kg <= plane.cargoKg;
}

/**
 * The cruise of a leg from dock aId to bId for an aircraft of `type`: the ferry's km that way when that type can fly it
 * both ways, null when it cannot (or the docks are too near or too far), undefined while a way is not known yet.
 * facts.routeKm(from, to, type): the traffic's ferryRouteKm for the type (km, null, undefined).
 */
export function legKm(facts, a, b, type) {
  const metres = distanceM(a, b);
  if (a.id === b.id || metres < ROUTE_MIN_M || metres > ROUTE_MAX_M) return null;
  const there = facts.routeKm(a.id, b.id, type);
  const back = facts.routeKm(b.id, a.id, type);
  if (there === null || back === null) return null;
  if (there === undefined || back === undefined) return undefined;
  return there;
}

/** A scenic tour flies by its sights: its cruise is longer than the ferry's by its round the sights. */
function cruiseKmOf(job, ferryKm) {
  if (!job.skill || job.skill.kind !== 'scenic') return ferryKm;
  const straightKm = distanceM(job.origin, job.dest) / METRES_PER_KM;
  return ferryKm + Math.max(0, job.distanceKm - straightKm);
}

/* ---- the flight of a leg ---- */

function cruiseSeconds(km, type) {
  const kt = CAPTAIN.CRUISE_KT[type] || CAPTAIN.CRUISE_KT.beaver;
  return Math.max(0, km) * METRES_PER_KM / (kt * MPS_PER_KT);
}

/**
 * The flight of a leg whose whole flight is not to be had (no traffic feature; an old save's leg under way), by the
 * timer of PLAN row 60: DEPART_S to the lift-off, the cruise (km at the type's CRUISE_KT), ARRIVE_S from the final to
 * moored. -> { s, rollS, airS, finalS, waterS }.
 */
export function timerFlight(km, type) {
  const cruiseS = cruiseSeconds(km, type);
  const s = CAPTAIN.DEPART_S + cruiseS + CAPTAIN.ARRIVE_S;
  return Object.freeze({
    s, rollS: CAPTAIN.DEPART_S * CAPTAIN.TIMER_ROLL, airS: CAPTAIN.DEPART_S, finalS: CAPTAIN.DEPART_S + cruiseS,
    waterS: s - CAPTAIN.ARRIVE_S * CAPTAIN.TIMER_TAXI_IN,
  });
}

/**
 * What a leg keeps of a whole flight (the traffic's ferryFlight, or a save): its length and its marks in order, or null
 * when they are not such numbers.
 */
export function legFlight(flight) {
  if (!isPlainObject(flight)) return null;
  const { s, rollS, airS, finalS, waterS } = flight;
  const inOrder = [rollS, airS, finalS, waterS, s].every(Number.isFinite) && rollS >= 0 && rollS <= airS && airS <= finalS
    && finalS <= waterS && waterS <= s;
  return inOrder ? Object.freeze({ s, rollS, airS, finalS, waterS }) : null;
}

/**
 * The whole flight of a leg from dock `from` to dock `to` (km: its ferry) for an aircraft of `type`: its length and
 * marks, null (the flight does not end moored at `to`: not a leg a captain flies), or undefined (being flown in the
 * background: asked again soon). facts.flightOf(fromId, toId, type): the traffic's ferryFlight; with none, the timer.
 */
function flightFor(facts, from, to, km, type) {
  if (!facts.flightOf) return timerFlight(km, type);
  const flight = facts.flightOf(from.id, to.id, type);
  return flight ? legFlight(flight) : flight;
}

/** The cards a captain of this type could take at dock `here`: transport, fitting, to another dock the player found. */
function candidates(cards, here, type, facts) {
  return cards.filter(job => isTransport(job) && fitsType(job, type) && job.dest.id !== here.id && facts.found(job.dest.id));
}

/**
 * The job a captain takes from `cards` (the board at `here` as it is now): the one that pays most among those it can
 * do; of equal pay the shorter ferry, then the lower job id; one whose whole flight does not fly is passed over.
 * -> { job, km (the leg's cruise), tourKm (a scenic tour's round, of that), flight }, null (none), or undefined (a
 * card it could take waits for its route or its flight to be known: look again soon, so the choice never depends on
 * how fast the background is). facts: { found(dockId), routeKm(fromId, toId, type), flightOf(fromId, toId, type) }: the
 * route and the flight of the captain's own aircraft type. ahead: looking at another dock's board for a ferry there:
 * the flights from that dock are not asked for (flight null).
 */
export function chooseJob(cards, here, type, facts, ahead) {
  const options = [];
  for (const job of candidates(cards, here, type, facts)) {
    const km = legKm(facts, here, job.dest, type);
    if (km === undefined) return undefined;
    if (km !== null) options.push({ job, km: cruiseKmOf(job, km), ferryKm: km });
  }
  options.sort((p, q) => q.job.pay - p.job.pay || p.ferryKm - q.ferryKm || (p.job.id < q.job.id ? -1 : p.job.id > q.job.id ? 1 : 0));
  for (const option of options) {
    const flight = ahead ? null : flightFor(facts, here, option.job.dest, option.ferryKm, type);
    if (flight === undefined) return undefined;
    if (ahead || flight) return { job: option.job, km: option.km, tourKm: option.km - option.ferryKm, flight };
  }
  return null;
}

/**
 * Where a captain with nothing to take at `here` flies empty: the nearest dock the player found (by the ferry's km,
 * then the dock id), among the FERRY_SCAN nearest it can fly to and back, whose board holds a job it could take that
 * no other captain is already flying empty to take, and that its whole flight reaches. -> { to, km, forJob (that
 * job's id), flight }, null (none anywhere: wait), or undefined (a board, a route or the flight not known yet: look
 * again soon). facts: { docks (the docks found, home included), board(dock, atS) -> cards or null, found, routeKm,
 * flightOf, reserved(jobId) (optional) }; atS: the clock it looks at.
 */
export function chooseFerry(here, type, facts, atS) {
  const reach = [];
  for (const dock of facts.docks) {
    if (dock.id === here.id) continue;
    const km = legKm(facts, here, dock, type);
    if (km === undefined) return undefined;
    if (km !== null) reach.push({ dock, km });
  }
  reach.sort((p, q) => p.km - q.km || (p.dock.id < q.dock.id ? -1 : 1));
  for (const { dock, km } of reach.slice(0, CAPTAIN.FERRY_SCAN)) {
    const cards = facts.board(dock, atS);
    if (!cards) return undefined;
    const free = facts.reserved ? cards.filter(job => !facts.reserved(job.id)) : cards;
    const there = chooseJob(free, dock, type, facts, true);
    if (there === undefined) return undefined;
    if (!there) continue;
    const flight = flightFor(facts, here, dock, km, type);
    if (flight === undefined) return undefined;
    if (flight) return { to: captainDock(dock), km, forJob: there.job.id, flight };
  }
  return null;
}

/**
 * What a captain at a dock does at clock `atS` (the boards as they are posted then): { kind: 'job', job, km, tourKm,
 * flight } | { kind: 'ferry', to, km, forJob, flight } | { kind: 'wait', retry } (retry: something was not known yet,
 * look again after RETRY_S; else nothing anywhere, after WAIT_S).
 */
export function decide(captain, type, facts, atS) {
  const here = captain.dock;
  const cards = facts.board(here, atS);
  if (!cards) return { kind: 'wait', retry: true };
  const job = chooseJob(cards, here, type, facts);
  if (job === undefined) return { kind: 'wait', retry: true };
  if (job) return { kind: 'job', job: job.job, km: job.km, tourKm: job.tourKm, flight: job.flight };
  const ferry = chooseFerry(here, type, facts, atS);
  if (ferry === undefined) return { kind: 'wait', retry: true };
  if (!ferry) return { kind: 'wait', retry: false };
  return { kind: 'ferry', to: ferry.to, km: ferry.km, forJob: ferry.forJob, flight: ferry.flight };
}

/* ---- a leg ---- */

/** What a leg keeps of the job's card: enough for the words, the pay and the board it came from. */
function legJob(job) {
  return Object.freeze({
    id: job.id, kind: job.kind, goods: job.goods, seats: job.seats || 0, kg: job.kg, pay: job.pay, distanceKm: job.distanceKm,
    scenic: !!(job.skill && job.skill.kind === 'scenic'),
  });
}

/** The flight a leg flies: its own (kept when it began), else the timer's for its km. */
function flightOfLeg(leg, type) {
  return leg.flight || timerFlight(leg.km, type);
}

/**
 * The played time of a leg: { loadS, departS (from the mooring to the lift-off), cruiseS (to the start of the final,
 * a scenic tour's round added: tourS), arriveS (the final, the landing, the taxi to the mooring), unloadS, flightS (to
 * the delivery: the loading and the whole flight), totalS, tourS, flight (its { s, rollS, airS, finalS, waterS }) }.
 * type: the aircraft's, for a leg with no flight of its own (the timer).
 */
export function legTimes(leg, type) {
  const flight = flightOfLeg(leg, type);
  const tourS = Math.max(0, leg.tourS || 0);
  const loaded = leg.kind === 'job';
  const loadS = loaded ? CAPTAIN.LOAD_S : 0;
  const unloadS = loaded ? CAPTAIN.UNLOAD_S : 0;
  const departS = flight.airS;
  const cruiseS = flight.finalS - flight.airS + tourS;
  const arriveS = flight.s - flight.finalS;
  const flightS = loadS + departS + cruiseS + arriveS;
  return { loadS, departS, cruiseS, arriveS, unloadS, flightS, totalS: flightS + unloadS, tourS, flight };
}

/**
 * Begins a leg from where the captain is (a decision: { kind, job?, to?, km, tourKm?, flight? }) at clock `startS`.
 * type: the aircraft's (the timer of a leg with no flight, and the time a scenic tour's round takes).
 */
export function startLeg(captain, decision, startS, type) {
  captain.legs += 1;
  const job = decision.kind === 'job' ? decision.job : null;
  const tourKm = Math.max(0, decision.tourKm || 0);
  captain.leg = {
    kind: decision.kind,
    n: captain.legs,
    from: captainDock(captain.dock),
    to: captainDock(job ? job.dest : decision.to),
    km: decision.km,
    startS,
    deliveredS: null,
    job: job ? legJob(job) : null,
    forJob: !job && typeof decision.forJob === 'string' ? decision.forJob : null,
    flight: legFlight(decision.flight) || timerFlight(decision.km - tourKm, type),
    tourS: cruiseSeconds(tourKm, type),
  };
  return captain.leg;
}

function bearingDeg(dx, dz) {
  return (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
}

/**
 * The phase of a leg not yet delivered, `runS` into it: [phase, step (what the aircraft does within it), the end of
 * the step (s into the leg)].
 */
function flightPhase(runS, times) {
  const F = times.flight;
  const at = mark => times.loadS + mark;
  if (runS < times.loadS) return ['dock', 'load', times.loadS];
  if (runS < at(F.rollS)) return ['depart', 'taxi-out', at(F.rollS)];
  if (runS < at(F.airS)) return ['depart', 'takeoff', at(F.airS)];
  if (runS < at(F.finalS) + times.tourS) return ['cruise', 'cruise', at(F.finalS) + times.tourS];
  if (runS < at(F.waterS) + times.tourS) return ['arrive', 'final', at(F.waterS) + times.tourS];
  if (runS < times.flightS) return ['arrive', 'taxi-in', times.flightS];
  return ['due', 'due', Infinity];
}

/**
 * The time of the whole flight (s from its mooring) a leg is at, `runS` into the leg: 0 while loading, the flight's
 * length once it is over; a scenic tour's round is spent in the cruise (the flight's cruise is gone through that much
 * more slowly).
 */
export function trackTimeS(runS, times) {
  const F = times.flight;
  const r = Math.max(0, runS - times.loadS);
  if (r <= F.airS) return r;
  const cruiseS = F.finalS - F.airS;
  if (r < F.airS + cruiseS + times.tourS) return F.airS + (r - F.airS) * cruiseS / Math.max(1e-9, cruiseS + times.tourS);
  return Math.min(F.s, r - times.tourS);
}

/** Where an idle captain is: at its dock. */
function idleNow(captain, clockS) {
  const dock = captain.dock;
  return {
    phase: 'idle', step: 'idle', kind: null, job: null, from: dock, to: dock, n: captain.legs, runS: 0, fraction: 0, leftS: 0,
    phaseLeftS: Math.max(0, captain.waitUntilS - clockS), x: dock ? dock.x : 0, z: dock ? dock.z : 0, headingDeg: 0, times: null,
    trackS: null, at: null, placed: true,
  };
}

/** Where a leg puts the aircraft with no track at hand: at its docks; in the air a straight line's guess (not placed). */
function guessedPlace(leg, phase, fraction) {
  const { from, to } = leg;
  const share = phase === 'dock' || phase === 'depart' ? 0 : phase === 'cruise' ? fraction : 1;
  return {
    x: from.x + (to.x - from.x) * share, z: from.z + (to.z - from.z) * share, headingDeg: bearingDeg(to.x - from.x, to.z - from.z),
    placed: phase !== 'cruise',
  };
}

/**
 * Where a captain stands at clock `clockS`: { phase: 'idle' (at its dock, looking for work) | 'dock' (moored off
 * `from`, loading) | 'depart' (from the mooring to the lift-off) | 'cruise' (to the start of the final) | 'arrive'
 * (the final, the landing, the taxi to the mooring) | 'due' (the time is up; waiting for the aircraft seen) | 'unload'
 * (delivered, the load going ashore), step (within the phase: 'load' | 'taxi-out' | 'takeoff' | 'cruise' | 'final' |
 * 'taxi-in' | 'due' | 'unload' | 'idle'), kind ('job' | 'ferry' | null), job, from, to, n (the leg's number), runS,
 * leftS (to the delivery), phaseLeftS (of the step), fraction (of the cruise flown), trackS (the time of its whole
 * flight it is at), at (where that flight's track puts it then: trackAt(trackS), the traffic's ferryFlightAt; null
 * with no track), x, z, headingDeg (the track's; with none its docks, and placed false in the cruise: a guess along the
 * straight line), times }.
 */
export function captainNow(captain, type, clockS, trackAt) {
  const leg = captain.leg;
  if (!leg) return idleNow(captain, clockS);
  const times = legTimes(leg, type);
  const runS = Math.max(0, clockS - leg.startS);
  const delivered = leg.deliveredS != null;
  const [phase, step, stepEndS] = delivered ? ['unload', 'unload', leg.deliveredS - leg.startS + times.unloadS] : flightPhase(runS, times);
  const cruiseFrom = times.loadS + times.departS;
  const fraction = phase === 'cruise' ? (runS - cruiseFrom) / Math.max(1e-9, times.cruiseS)
    : phase === 'arrive' || phase === 'due' || phase === 'unload' ? 1 : 0;
  const trackS = delivered ? times.flight.s : trackTimeS(runS, times);
  const at = trackAt ? trackAt(trackS) : null;
  const place = at ? { x: at.x, z: at.z, headingDeg: at.headingDeg, placed: true } : guessedPlace(leg, phase, fraction);
  return {
    phase, step, kind: leg.kind, job: leg.job, from: leg.from, to: leg.to, n: leg.n, runS, fraction, times, trackS, at,
    leftS: delivered ? 0 : Math.max(0, times.flightS - runS),
    phaseLeftS: Math.max(0, stepEndS - runS),
    x: place.x, z: place.z, headingDeg: place.headingDeg, placed: place.placed,
  };
}

/* ---- the clock goes on ---- */

/** The player's share of `payUsd`: whole dollars. */
export function shareOf(payUsd) {
  return Math.round(Math.max(0, payUsd) * CAPTAIN.SHARE);
}

/** The job leg under way is delivered at `atS`: the captain is paid, the player's share noted; unloading begins. */
function deliver(captain, atS, out) {
  const leg = captain.leg;
  const shareUsd = shareOf(leg.job.pay);
  leg.deliveredS = atS;
  captain.jobs += 1;
  captain.grossUsd += leg.job.pay;
  captain.shareUsd += shareUsd;
  out.push({
    kind: 'delivered', captainId: captain.id, name: captain.name, aircraftId: captain.aircraftId, job: Object.assign({}, leg.job),
    from: leg.from, to: leg.to, payUsd: leg.job.pay, shareUsd, atS,
  });
}

/** The leg is over at `atS`: the captain is at its dock and looks for work at once. */
function finishLeg(captain, atS) {
  captain.dock = captain.leg.to;
  captain.leg = null;
  captain.waitUntilS = atS;
}

/**
 * When the leg under way, not delivered yet, ends, as seen at clock `clockS`: a time at or before it, or Infinity (the
 * leg goes on). sight: what the world shows of this leg's aircraft (null: the leg ends when its time is up, and is
 * counted from then, so no played time is lost; 'flying' to this leg's dock: the end waits for it, at most holdMaxS
 * past the leg's time; 'arrived': moored there, the leg ends now, even early).
 */
function flightEndS(leg, type, clockS, sight, holdMaxS) {
  const dueS = leg.startS + legTimes(leg, type).flightS;
  if (sight === 'arrived') return clockS;
  if (clockS < dueS || (sight === 'flying' && clockS < dueS + holdMaxS)) return Infinity;
  return sight ? clockS : dueS;
}

/**
 * The clock at which a captain's next change is due, as seen at clock `clockS`: the leg under way ends (flightEndS),
 * its unloading is over, or it chooses its next leg (waitUntilS: also while it waits to ask again for something not
 * known yet). Infinity when nothing is due by `clockS`. The company settles its captains' changes in the order of
 * these times.
 */
export function changeDueS(captain, type, clockS, sight, holdMaxS) {
  const leg = captain.leg;
  if (!captain.dock) return Infinity;
  let dueS = captain.waitUntilS;
  if (leg && leg.deliveredS == null) dueS = flightEndS(leg, type, clockS, sight, holdMaxS);
  else if (leg) dueS = leg.deliveredS + legTimes(leg, type).unloadS;
  return dueS <= clockS ? dueS : Infinity;
}

/** Something a captain decides by is not known yet: it asks again after RETRY_S, and still decides for the same time. */
function askAgain(captain, clockS) {
  captain.retryS = clockS + CAPTAIN.RETRY_S;
  return false;
}

/**
 * At a dock with nothing under way: chooses at the time it was due to (`waitUntilS`: no played time is lost) and begins
 * a leg then, or waits. A board or a route not known yet (worked out in the background) is asked for again after
 * RETRY_S, but the choice is still made for the time it was due and the leg begins then: how fast the background is
 * changes neither what a captain takes nor when.
 */
function settleIdle(captain, clockS, world, out) {
  if (clockS < captain.waitUntilS || clockS < (captain.retryS || 0)) return false;
  const atS = captain.waitUntilS;
  const decision = decide(captain, world.type, world, atS);
  if (decision.kind === 'wait' && decision.retry) return askAgain(captain, clockS);
  captain.retryS = 0;
  if (decision.kind === 'wait') {
    captain.waitUntilS = atS + CAPTAIN.WAIT_S; // nothing to do anywhere: a while after it looked
    return true;
  }
  // a card on the board that cannot be taken (never so with a board that leaves the taken cards out): look anew, later
  if (decision.kind === 'job' && !world.claim(decision.job.id)) {
    captain.waitUntilS = clockS + CAPTAIN.RETRY_S;
    return true;
  }
  const leg = startLeg(captain, decision, atS, world.type);
  out.push({ kind: decision.kind === 'job' ? 'took' : 'ferry', captainId: captain.id, leg: JSON.parse(JSON.stringify(leg)) });
  return true;
}

/** Does `sight` (what the world shows of a captain's aircraft) say when this leg ends? Only of a leg still flown. */
function sightCounts(captain) {
  return !!captain.leg && captain.leg.deliveredS == null;
}

/**
 * The one change of a captain that is due at clock `clockS` (changeDueS), if any: the leg under way ends (a job is
 * delivered and paid, a ferry is over), the unloading is over, or the next leg is chosen and begun. -> true when
 * something changed; false when nothing is due, or its choice waits for something not known yet (it asks again
 * later). world, sight, out: stepCaptain. `sight` must be of the leg under way (never of the leg before).
 */
export function settleCaptain(captain, clockS, world, sight, out) {
  const seen = sightCounts(captain) ? sight : null;
  const atS = changeDueS(captain, world.type, clockS, seen, world.holdMaxS);
  if (atS === Infinity) return false;
  const leg = captain.leg;
  if (!leg) return settleIdle(captain, clockS, world, out);
  if (leg.kind === 'job' && leg.deliveredS == null) deliver(captain, atS, out);
  else finishLeg(captain, atS);
  return true;
}

/**
 * Settles one captain at clock `clockS` (the company's, already moved on): legs that end, jobs delivered, new legs
 * chosen. world: { type (of its aircraft), holdMaxS, claim(jobId) -> taken (false: gone), and decide's facts: docks,
 * board(dock, atS), found(id), routeKm(from, to), reserved(jobId) }. sight: what the world shows of the aircraft of
 * the leg under way as the step begins (flightEndS); it says nothing of a leg begun in this step. Appends what
 * happened to `out`: { kind: 'delivered', captainId, name, aircraftId, job, from, to, payUsd, shareUsd, atS } |
 * { kind: 'took' | 'ferry', captainId, leg }.
 */
export function stepCaptain(captain, clockS, world, sight, out) {
  let seen = sightCounts(captain) ? sight : null;
  for (let i = 0; i < MAX_CHANGES_PER_STEP; i++) {
    if (!settleCaptain(captain, clockS, world, seen, out)) return out;
    seen = null;
  }
  return out;
}

/**
 * The captain stops at once (the aircraft taken back): the job under way, if not delivered, is given up; the player
 * keeps their share of the part of it already flown (the cruise flown, all of it once it is landing). -> { job (the
 * leg's card, or null), shareUsd }.
 */
export function stopCaptain(captain, type, clockS) {
  const leg = captain.leg;
  if (!leg || leg.kind !== 'job' || leg.deliveredS != null) return { job: null, shareUsd: 0 };
  const now = captainNow(captain, type, clockS);
  return { job: leg.job, shareUsd: Math.round(leg.job.pay * CAPTAIN.SHARE * now.fraction) };
}

/* ---- a save ---- */

function restoreLegJob(saved) {
  if (!isPlainObject(saved) || typeof saved.id !== 'string' || !Number.isFinite(saved.pay) || !(saved.kg > 0)) return null;
  return Object.freeze({
    id: saved.id, kind: saved.kind === 'passengers' ? 'passengers' : 'supply', goods: String(saved.goods || ''),
    seats: Math.max(0, Math.floor(finiteOr(saved.seats, 0))), kg: saved.kg, pay: Math.max(0, saved.pay),
    distanceKm: Math.max(0, finiteOr(saved.distanceKm, 0)), scenic: saved.scenic === true,
  });
}

function restoreLeg(saved, clockS, type) {
  if (!isPlainObject(saved) || (saved.kind !== 'job' && saved.kind !== 'ferry')) return null;
  const from = captainDock(saved.from);
  const to = captainDock(saved.to);
  const job = saved.kind === 'job' ? restoreLegJob(saved.job) : null;
  if (!from || !to || from.id === to.id || !(saved.km >= 0) || (saved.kind === 'job' && !job)) return null;
  const startS = Math.min(clockS, finiteOr(saved.startS, clockS));
  const deliveredS = job && Number.isFinite(saved.deliveredS) ? Math.min(clockS, Math.max(startS, saved.deliveredS)) : null;
  const forJob = saved.kind === 'ferry' && typeof saved.forJob === 'string' ? saved.forJob : null;
  // a leg saved before whole flights (PLAN row 60) goes on by the timer it began with, and ends when it would have
  const flight = legFlight(saved.flight) || timerFlight(saved.km, type);
  const tourS = Math.max(0, finiteOr(saved.tourS, 0));
  return {
    kind: saved.kind, n: Math.max(1, Math.floor(finiteOr(saved.n, 1))), from, to, km: saved.km, startS, deliveredS, job, forJob,
    flight, tourS,
  };
}

/**
 * A captain from a save, or null when it cannot be one (its leg dropped when damaged: it is at the leg's first dock).
 * type: its aircraft's (the timer of a leg saved with no flight).
 */
export function restoreCaptain(saved, clockS, type) {
  if (!isPlainObject(saved) || typeof saved.id !== 'string' || !/^c[1-9][0-9]*$/.test(saved.id)) return null;
  if (typeof saved.name !== 'string' || typeof saved.aircraftId !== 'string') return null;
  const leg = restoreLeg(saved.leg, clockS, type);
  const dock = captainDock(saved.dock) || (leg ? leg.from : null);
  const legs = Math.max(leg ? leg.n : 0, Math.floor(finiteOr(saved.legs, 0)));
  return {
    id: saved.id, name: saved.name, aircraftId: saved.aircraftId, dock, leg,
    waitUntilS: Math.min(clockS + CAPTAIN.WAIT_S, finiteOr(saved.waitUntilS, clockS)), retryS: 0,
    legs, jobs: Math.max(0, Math.floor(finiteOr(saved.jobs, 0))),
    grossUsd: Math.max(0, finiteOr(saved.grossUsd, 0)), shareUsd: Math.max(0, finiteOr(saved.shareUsd, 0)),
  };
}
