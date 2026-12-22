// Coast Air, the work game's own company (PLAN rows 55 and 60, ARCHITECTURE 4.18.4), wired to the sim: the played-time
// clock, the captains acting on it (the shared boards, the found docks, the traffic's ferry routes and the whole
// flights of their legs, flown ahead of time in the traffic's worker: PLAN row 64), their jobs paid into the journey's
// money with a note, assigning and taking back aircraft, the Company view's state, the captains' aircraft in the
// world (through the traffic service, never an import) and their marks on the nav map, and an aircraft wrecked in the
// world lost for good (PLAN row 66). Wiring only:
// the rules are company-model.js and captain-model.js, when an aircraft shows company-visual-model.js, what a wreck
// costs company-loss-model.js (told by company-loss-wiring.js), what the view shows company-menu-model.js, the drawing
// company-view.js and company-map-view.js.
import { CAPTAIN, CONVERTED_NOTE_S, HOLD_MAX_S, NOTE_KIND, NOTE_S, VISUAL } from './company-config.js';
import { captainNow, decide } from './captain-model.js';
import {
  advanceCompany, assignBlock, assignCaptain, captainAircraftIds, captainOfAircraft, placeAtHome, takeBack,
} from './company-model.js';
import { loseAircraft, lostLine, lostText, wreckFacts } from './company-loss-model.js';
import { createLossNotes } from './company-loss-wiring.js';
import { assignedText, companyModel, deliveredText, takenBackText } from './company-menu-model.js';
import { nextFlightFor, placeAllowed, placeFree, shouldHide, sightOf, wantedStart, windStart } from './company-visual-model.js';
import { captainTag, fillMapAircraft, mapAircraftId } from './company-chase-model.js';
import { createCompanyLayer } from './company-map-view.js';
import { renderCompany } from './company-view.js';
import { dockOfCabin } from './dock-wiring.js';
import { isOver } from './posting-model.js';
import { aircraftById, aircraftFor, flyBlock, freeAircraft, modelOf, wornColorsOf } from './hangar-model.js';

const TRAFFIC = 'traffic';
/** The traffic's event when one of its aircraft is wrecked: { id, byPlayer, kind, phase, x, z, ... } (ARCHITECTURE 4.26). */
const TRAFFIC_CRASH = 'traffic:crash';
const TAG_PREFIX = 'company:';
const HOME_ID = 'home';
const METRES_PER_KM = 1000;
/** A moored aircraft that could not be put down (the player too close to the mooring) is tried again after this (s). */
const RETRY_PLACE_S = 5;
/** One gone round with no way back to the final from where it is tries again from farther on this often (s), at most
 *  RETRY_AIR_MAX times, before it flies on as it is. */
const RETRY_AIR_S = 15;
const RETRY_AIR_MAX = 6;
/** A way back from where a gone-round aircraft is, worked out in the background while it flies on, is taken only when
 *  it came within this much played time of being asked (s); a later one is asked again from where it is then. */
const AIR_PLAN_FRESH_S = 4;
/** A leg's whole flight as the traffic knows it is the leg's own when its length is within this of the leg's (s): not
 *  so for a leg saved before whole flights (it goes on by its timer), or worked out by another browser's arithmetic. */
const TRACK_FITS_S = 1;
/** The flights a captain will choose among at the dock it flies to are asked for this long before it gets there (s). */
const WARM_AHEAD_S = 240;

function copy(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

/** A number of its own for each captain's aircraft on each leg (its mass, its lights), so the traffic's series takes none. */
function captainSeed(seed, captain, leg) {
  let h = Math.imul((seed >>> 0) ^ 0x2545f491, 0x9e3779b1) ^ Math.imul(captain.id.length * 131 + captain.id.charCodeAt(1) + leg * 7919, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) || 1;
}

/**
 * journey: journey-wiring.js (its work holds the company and the hangar; postedJobs(dock) is the shared board),
 * docks: dock-wiring.js, discovery: discovery-wiring.js, level(): the Work level. Returns { assign(aircraftId),
 * takeBack(captainId), fly(id), knownDocks(), describe(), render(pane, refresh), shown(), free(), dismissLoss(n) }.
 */
export function createCompany(sim, journey, docks, discovery) {
  const work = journey.work;
  const plane = sim.plane;
  const company = () => work.company;
  /** Played time not yet handed to the company (the physics steps of this frame). */
  let pendingS = 0;
  let lookS = 0;
  /** The company's aircraft in the world, by captain id (company-visual-model.js's visual). */
  const visuals = new Map();
  /** Captain id -> the leg no flight could be given to its aircraft in the world for: none again in that leg. */
  const unshown = new Map();
  /** Captain id -> 'leg/phase' no flight could be planned for (no water to take off or land on). */
  const failed = new Map();
  /** Captain id -> the clock until which a moored aircraft is not tried again. */
  const waitUntil = new Map();
  /** The company's aircraft as the traffic describes them, by traffic id, from the last look. */
  let seen = new Map();
  /** Where aircraft were put in this look (not yet among `seen`): a second one is not put into the first. */
  const placed = [];
  const player = { x: 0, z: 0 };
  const mapEntries = [];
  /** The Company view: the old save's note, kept for the view for the rest of the session once told. */
  const ui = { notice: null };
  /** A ferry from a dock a captain lies moored off with nothing to do, asked of the traffic in the background for its
   *  mooring spot ('captain/leg/from/to': { captainId, run, plan }: plan undefined while it is worked out, null when
   *  none can be flown). */
  const plans = new Map();
  /** Captain id -> the leg whose next choice has been looked at ahead (its flights asked for). */
  const warmed = new Map();
  const trackSpot = {};
  const mapSpot = {};
  const windSpot = {};
  /** The docks the player has found (home first) and their records, made again when a cabin is found. */
  let known = null;

  const traffic = () => sim.service(TRAFFIC);
  const counting = () => journey.working() && sim.mode() === 'fly' && !plane.crashed;
  /** Aircraft are shown while the traffic flies (the setting not Off, the work game). */
  const showing = () => {
    const service = traffic();
    return !!service && service.active();
  };
  /** The lost aircraft told to the player (the HUD's card, the Company view's lines). */
  const losses = createLossNotes(sim, journey, counting);

  /* ---- docks ---- */

  /** The docks found: { docks: [home, then each cabin found as a dock], records: Map id -> 'home' | cabin record }. */
  function knownNow() {
    if (known) return known;
    const list = [docks.home];
    const records = new Map([[HOME_ID, HOME_ID]]);
    for (const cabin of discovery.cabins()) {
      list.push(dockOfCabin(cabin));
      records.set(cabin.id, cabin);
    }
    known = { docks: list, records };
    return known;
  }

  /** The docks a captain knows: home and the cabins found, as { id, name, x, z } (the berths). */
  function knownDocks() {
    return knownNow().docks.map(dock => ({ id: dock.id, name: dock.name, x: dock.x, z: dock.z }));
  }

  /** The found dock `id` as { id, name, x, z, ... }, or null. */
  function dockOf(id) {
    return knownNow().docks.find(dock => dock.id === id) || null;
  }

  /** What the traffic plans a flight with: 'home', or the cabin's record; null for a dock not found. */
  function recordOf(id) {
    return knownNow().records.get(id) || null;
  }

  /* ---- what captains decide by (captain-model.js decide's facts) ---- */

  /**
   * The ferry's km from dock id a to b for an aircraft of `type`: the traffic's for that type (its table, or worked
   * out in its worker: undefined until known; null where that type flies no ferry); with no traffic feature, berth to
   * berth.
   */
  function routeKm(fromId, toId, type) {
    const from = recordOf(fromId);
    const to = recordOf(toId);
    if (!from || !to) return null;
    const service = traffic();
    if (service) return service.ferryRouteKm(from, to, type);
    const a = knownNow().docks.find(dock => dock.id === fromId);
    const b = knownNow().docks.find(dock => dock.id === toId);
    return Math.hypot(a.x - b.x, a.z - b.z) / METRES_PER_KM;
  }

  /**
   * The shared board at a dock as a captain finds it at clock `atS` (journey-wiring.js postedJobs), or null while not
   * known yet.
   */
  function boardAt(dock, atS) {
    const full = knownNow().docks.find(other => other.id === dock.id);
    return full ? journey.postedJobs(full, atS) : [];
  }

  function typeOf(captain) {
    const aircraft = aircraftById(work.hangar, captain.aircraftId);
    return aircraft ? aircraft.type : 'beaver';
  }

  /**
   * The whole flight of a ferry from dock id a to b by an aircraft of `type`, flown ahead of time in the traffic's
   * worker (its ferryFlight): the flight, null (it does not fly), or undefined (being worked out).
   */
  function flightOf(fromId, toId, type) {
    const from = recordOf(fromId);
    const to = recordOf(toId);
    return from && to ? traffic().ferryFlight(from, to, type) : null;
  }

  const world = {
    over: (jobId, clockS) => isOver(work.seed, jobId, clockS),
    holdMaxS: HOLD_MAX_S,
    typeOf,
    sightOf: sightFor,
    get docks() {
      return knownNow().docks;
    },
    board: boardAt,
    found: id => id === HOME_ID || discovery.isDiscovered(id),
    routeKm,
    /** With no traffic feature there are no whole flights: a leg goes by the timer (captain-model.js timerFlight). */
    get flightOf() {
      return traffic() ? flightOf : undefined;
    },
  };

  /* ---- the flights a company aircraft flies (the traffic's, never worked out on the page's thread) ---- */

  /**
   * The whole flight of the captain's leg under way with its track, when the traffic knows it and it is the leg's own
   * (TRACK_FITS_S); else null (being worked out again after a load, or a leg that goes by its timer).
   */
  function legFlightOf(captain) {
    const leg = captain.leg;
    if (!leg || !traffic()) return null;
    const flight = flightOf(leg.from.id, leg.to.id, typeOf(captain));
    return flight && Math.abs(flight.s - leg.flight.s) <= TRACK_FITS_S ? flight : null;
  }

  /** Where the captain is now: on its flight's own track when that is at hand (captain-model.js captainNow). */
  function nowOf(captain) {
    const flight = legFlightOf(captain);
    const trackAt = flight ? tS => traffic().ferryFlightAt(flight, tS, trackSpot) : null;
    const now = captainNow(captain, typeOf(captain), company().clockS, trackAt);
    if (now.at) now.at = Object.assign({}, now.at);
    return now;
  }

  /**
   * A ferry from the mooring at dock fromId toward dock toId, planned for the type of the captain's aircraft, asked of
   * the traffic once, in the background: the plan, null (none can be flown), or undefined (being worked out: asked now
   * if it was not).
   */
  function wholeFerry(service, captain, run, fromId, toId) {
    const type = typeOf(captain);
    const key = [captain.id, run, fromId, toId, type].join('/');
    const asked = plans.get(key);
    if (asked) return asked.plan;
    const from = recordOf(fromId);
    const to = recordOf(toId);
    if (!from || !to) return null;
    const ask = { captainId: captain.id, run, plan: undefined };
    plans.set(key, ask);
    const spec = { from, to, type, start: { kind: 'moored', waitS: 0 }, seed: captainSeed(work.seed, captain, run) };
    service.planFerrySoon(spec).then(plan => {
      ask.plan = plan || null;
    }, () => {
      if (plans.get(key) === ask) plans.delete(key);
    });
    return undefined;
  }

  /** Is there a wind at either dock of the leg now (more than VISUAL.CALM_MS)? */
  function inWind(leg) {
    return [leg.from, leg.to].some(dock => {
      sim.env.wind(dock.x, 0, dock.z, plane.time, windSpot);
      return Math.hypot(windSpot.x || 0, windSpot.z || 0) > VISUAL.CALM_MS;
    });
  }

  /**
   * The plan of an aircraft put into (or, already there, sent on) the captain's leg under way where `start` puts it
   * (company-visual-model.js: moored off the first dock, or where the whole flight is now), cut from the leg's whole
   * flight: a plan, or null (no flight at hand, or a moment an aircraft cannot be put at: the take-off run, the
   * landing). In a wind (inWind) the leg's own flight, flown in a calm, is not flown again: the aircraft flies a
   * ferry planned into the wind as it is now, asked of the traffic's worker (undefined while it is worked out), from
   * where the leg is (windStart); the leg then ends when that aircraft has moored.
   */
  function legPlan(service, captain, start) {
    const flight = legFlightOf(captain);
    if (!flight) return null;
    if (!inWind(captain.leg)) {
      return start.kind === 'moored' ? service.ferryFlightMoored(flight, start.waitS) : service.ferryFlightFrom(flight, start.tS);
    }
    const whole = wholeFerry(service, captain, captain.legs, captain.leg.from.id, captain.leg.to.id);
    if (!whole) return whole;
    const from = windStart(start, flight, VISUAL);
    return from ? service.ferryFrom(whole, from) : null;
  }

  /** Forgets the parked ferries of legs gone by. */
  function forgetOld(captain) {
    for (const [key, asked] of plans) if (asked.captainId === captain.id && asked.run < captain.legs) plans.delete(key);
  }

  /**
   * Looks ahead for a captain soon at its leg's dock: what it would choose there at the time it gets there is worked
   * out now, so the flights it will choose among are asked of the worker before the choice is due (the choice itself
   * is made at its own time, from the same facts: this changes nothing but how soon they are known).
   */
  function warmNext(captain, now) {
    const leg = captain.leg;
    if (!leg || !traffic() || warmed.get(captain.id) === leg.n || now.leftS > WARM_AHEAD_S) return;
    const doneS = leg.startS + now.times.totalS;
    const there = { dock: leg.to };
    const facts = Object.assign({}, world, { reserved: () => false });
    if (!decide(there, typeOf(captain), facts, doneS).retry) warmed.set(captain.id, leg.n);
  }

  /* ---- the captains' aircraft in the world ---- */

  function readPlayer() {
    player.x = plane.pos.x;
    player.z = plane.pos.z;
  }

  /** The company's aircraft as the traffic describes them now, by id. */
  function readAircraft(service) {
    const out = new Map();
    for (const a of service.list()) if (a.keep && typeof a.tag === 'string' && a.tag.startsWith(TAG_PREFIX)) out.set(a.id, a);
    return out;
  }

  /**
   * The look of a captain's aircraft: the model of its type (the traffic flies it with that type's body, numbers and
   * sound) in the paint the player's aircraft wears, as that paint is laid out on that type (hangar-model.js
   * wornColorsOf).
   */
  function companyLook(captain) {
    const type = typeOf(captain);
    return { model: modelOf(type), paint: wornColorsOf(work.hangar.paint, type) };
  }

  function registrationOf(captain) {
    const aircraft = aircraftById(work.hangar, captain.aircraftId);
    return aircraft ? aircraft.registration : '';
  }

  /**
   * A way back to the final from where a gone-round aircraft is (next: nextFlightFor's), asked in the background while
   * it flies on as a pass: the plan, null (none from here), or undefined (being worked out, or asked again because
   * the answer came too late: the aircraft has flown on; each such counts as a try, RETRY_AIR_MAX in all).
   */
  function wayBack(service, captain, visual, next) {
    const asked = visual.wayBack;
    if (asked && asked.plan === undefined) return undefined;
    const clockS = company().clockS;
    if (asked && clockS - asked.atS <= AIR_PLAN_FRESH_S) {
      visual.wayBack = null;
      return asked.plan;
    }
    if (asked) {
      visual.retries = (visual.retries || 0) + 1;
      if (visual.retries > RETRY_AIR_MAX) return null;
    }
    const from = recordOf(next.fromId);
    const to = recordOf(next.toId);
    if (!from || !to) return null;
    const ask = { atS: clockS, plan: undefined };
    visual.wayBack = ask;
    const spec = { from, to, type: typeOf(captain), start: next.start, seed: captainSeed(work.seed, captain, next.run) };
    service.planFerrySoon(spec).then(plan => {
      ask.plan = plan || null;
    }, () => {
      ask.plan = null;
    });
    return undefined;
  }

  /**
   * The dock a parked aircraft's ferry is planned toward (only its mooring off `dockId` is used: it never leaves on
   * it): the dock the leg came from while unloading, else the nearest dock found that a ferry of its type flies to;
   * null: none, undefined: a route is still being worked out.
   */
  function parkToward(captain, dockId) {
    if (captain.leg && captain.leg.from.id !== dockId) return captain.leg.from.id;
    const here = knownNow().docks.find(dock => dock.id === dockId);
    if (!here) return null;
    const type = typeOf(captain);
    let best = null;
    let pending = false;
    for (const dock of knownNow().docks) {
      if (dock.id === dockId) continue;
      const km = routeKm(dockId, dock.id, type);
      if (km === undefined) pending = true;
      if (typeof km === 'number' && (!best || km < best.km)) best = { id: dock.id, km };
    }
    if (best) return best.id;
    return pending ? undefined : null;
  }

  /** The flight of an aircraft moored off dock `dockId` with nothing to do yet: a ferry from there that waits for good. */
  function parkedFlight(service, captain, dockId) {
    const toward = parkToward(captain, dockId);
    if (!toward) return toward;
    const whole = wholeFerry(service, captain, captain.legs, dockId, toward);
    return whole ? service.ferryFrom(whole, { kind: 'moored', waitS: VISUAL.PARK_WAIT_S }) : whole;
  }

  /**
   * An aircraft for the captain's leg, where the leg's whole flight is now, if one should show: its plan is cut from
   * that flight (legPlan), so it starts where the map shows the captain and flies on as the flight went. At a moment
   * no aircraft can be put (the take-off run, the landing) it shows at a later look. A captain at a dock with no
   * flight under way is shown moored off it (parkedFlight).
   */
  function show(service, captain, now) {
    const c = company();
    if (unshown.get(captain.id) === captain.legs || (waitUntil.get(captain.id) || 0) > c.clockS) return;
    const start = wantedStart(now, player, VISUAL);
    if (!start) return;
    const key = captain.legs + '/' + now.phase;
    if (failed.get(captain.id) === key) return;
    const parked = start.kind === 'parked';
    const plan = parked ? parkedFlight(service, captain, start.dockId) : legPlan(service, captain, start);
    if (plan === undefined || (!plan && !parked)) return;
    if (!plan) {
      failed.set(captain.id, key);
      return;
    }
    if (!placeAllowed(plan.place, player, VISUAL) || !placeFree(plan.place, [...seen.values(), ...placed], VISUAL)) {
      waitUntil.set(captain.id, c.clockS + (plan.place.onWater ? RETRY_PLACE_S : VISUAL.CHECK_EVERY_S));
      return;
    }
    const flight = parked ? null : legFlightOf(captain);
    const id = service.spawn(plan, {
      look: companyLook(captain), registration: registrationOf(captain), keep: true, tag: TAG_PREFIX + captain.id,
      seed: captainSeed(work.seed, captain, captain.legs), massKg: flight ? flight.massKg : 0,
    });
    placed.push(plan.place);
    visuals.set(captain.id, parked
      ? { id, run: captain.legs, fromId: start.dockId, toId: start.dockId, parked: true }
      : { id, run: captain.legs, fromId: now.from.id, toId: now.to.id });
  }

  /**
   * The aircraft in the world flies on: gone, too far (back to being only the leg), or given its next flight. One
   * taken away by a reset (the traffic clears the aircraft round the player) is shown again where its leg now puts it
   * (show). A wreck never comes here: its captain went with it (onWreck).
   */
  function follow(service, captain, visual, now) {
    const aircraft = seen.get(visual.id);
    if (!aircraft) {
      visuals.delete(captain.id);
      show(service, captain, now);
      return;
    }
    if (shouldHide(aircraft, VISUAL, visual.run === captain.legs && !!wantedStart(now, player, VISUAL))) {
      service.remove(visual.id);
      visuals.delete(captain.id);
      return;
    }
    const next = nextFlightFor(visual, aircraft, captain, now);
    if (!next || (visual.retryAtS || 0) > company().clockS) return;
    // moored off the dock the next leg begins at: sent on once that leg's whole flight is at hand
    if (next.start.kind === 'moored' && !legFlightOf(captain)) return;
    const plan = next.start.kind === 'air' ? wayBack(service, captain, visual, next) : legPlan(service, captain, next.start);
    if (plan === undefined) return;
    if (plan && service.replan(visual.id, plan)) {
      Object.assign(visual, {
        run: next.run, fromId: next.fromId, toId: next.toId, retryAtS: 0, retries: 0, wayBack: null, parked: false,
      });
      // what the leg sees of it until the next look: its new flight, not the mooring it came to
      Object.assign(aircraft, { kind: plan.kind, phase: plan.kind === 'ferry' && plan.place.onWater ? 'moored' : 'cruise' });
      return;
    }
    // in the air (gone round, no landing fits from here): again from farther on, a few times
    if (next.start.kind === 'air' && (visual.retries || 0) < RETRY_AIR_MAX) {
      visual.retries = (visual.retries || 0) + 1;
      visual.retryAtS = company().clockS + RETRY_AIR_S;
      return;
    }
    // no flight from here: the leg goes on by the clock and nothing shows this leg again; moored (no take-off fits)
    // the aircraft goes, in the air it flies on as it is until it is far enough to go
    unshown.set(captain.id, next.run);
    if (next.start.kind === 'moored') {
      service.remove(visual.id);
      visuals.delete(captain.id);
      seen.delete(visual.id);
    } else {
      visual.run = -1;
    }
  }

  /** Takes captain `captainId`'s aircraft out of the world (the aircraft was taken back). */
  function forget(captainId) {
    const visual = visuals.get(captainId);
    const service = traffic();
    if (visual && service) service.remove(visual.id);
    letGo(captainId);
  }

  /** Forgets what was kept of captain `captainId` in the world; its aircraft there, if any, is left to the traffic. */
  function letGo(captainId) {
    visuals.delete(captainId);
    unshown.delete(captainId);
    failed.delete(captainId);
    waitUntil.delete(captainId);
    warmed.delete(captainId);
    for (const [key, asked] of plans) if (asked.captainId === captainId) plans.delete(key);
  }

  /** The captain whose aircraft in the world is the traffic's aircraft `id`, or null. */
  function captainOfVisual(id) {
    return company().captains.find(captain => visuals.has(captain.id) && visuals.get(captain.id).id === id) || null;
  }

  /**
   * The traffic tells of a wreck: when it is a captain's aircraft in the world, that aircraft is lost (company-loss-
   * model.js loseAircraft), at once and saved at once: the aircraft leaves the fleet, the captain goes, the leg under
   * way is not paid. So only an aircraft in the world can be lost. A rewind to before the wreck brings it back with
   * everything else (the journey is rewind state: journey-wiring.js; a collision wrecks the player too, and the
   * rewind from that crash screen brings back both aircraft). The wreck is left to the traffic, which keeps it a
   * while as any wreck; the losses' card tells the player when play goes on.
   */
  function onWreck(event) {
    const captain = captainOfVisual(event.id);
    if (!captain) return;
    const visual = visuals.get(captain.id);
    const here = captain.dock || docks.home;
    const facts = wreckFacts(event, dockOf(visual.fromId) || here, dockOf(visual.toId) || here);
    const out = loseAircraft(company(), work.hangar, captain.id, facts);
    if (!out) return;
    sim.map.aircraftLost(mapAircraftId(captain.id), 'wrecked'); // a chase of it ends as one of a wreck
    letGo(captain.id);
    journey.saveHere();
    sim.emit('company:lost', {
      captain: copy(out.captain), aircraft: copy(out.aircraft), job: copy(out.job), loss: copy(out.loss), text: lostText(out.loss),
    });
  }

  /** Every CHECK_EVERY_S of played time: the aircraft that should show, go or fly on. */
  function look() {
    const service = traffic();
    if (!service) return;
    if (!showing()) {
      for (const captainId of [...visuals.keys()]) forget(captainId);
      seen = new Map();
      return;
    }
    readPlayer();
    seen = readAircraft(service);
    placed.length = 0;
    for (const captain of company().captains) {
      const now = nowOf(captain);
      forgetOld(captain);
      const visual = visuals.get(captain.id);
      if (visual) follow(service, captain, visual, now);
      else show(service, captain, now);
    }
  }

  /** What the world shows of a captain's leg, for when it ends (captain-model.js stepCaptain). */
  function sightFor(captain) {
    const visual = visuals.get(captain.id);
    return visual ? sightOf(visual, seen.get(visual.id), captain) : null;
  }

  /* ---- the clock and the pay ---- */

  function delivered(event) {
    journey.earn(event.shareUsd, 'company');
    sim.ui.toast(deliveredText(event), NOTE_S, NOTE_KIND);
    sim.emit('company:delivered', copy(event));
  }

  /** The note about an old save's pilots, once, when the work game first flies after the load. */
  function tellNotice() {
    const c = company();
    if (!c.notice) return;
    ui.notice = c.notice;
    c.notice = null;
    sim.ui.toast(ui.notice, CONVERTED_NOTE_S, NOTE_KIND);
    journey.saveHere();
  }

  /**
   * Each frame: the played time of its physics steps goes to the company's clock (the boards post on it, captains or
   * none) and its captains act on it.
   */
  function onFrame() {
    if (counting()) tellNotice();
    if (!(pendingS > 0)) return;
    const dt = pendingS;
    pendingS = 0;
    const c = company();
    if (!c.captains.length) {
      advanceCompany(c, dt, world);
      return;
    }
    lookS += dt;
    if (lookS >= VISUAL.CHECK_EVERY_S) {
      lookS = 0;
      for (const captain of c.captains) warmNext(captain, nowOf(captain));
      look();
    }
    let changed = false;
    for (const event of advanceCompany(c, dt, world)) {
      changed = true;
      if (event.kind === 'delivered') delivered(event);
    }
    if (changed) journey.saveHere();
  }

  function clearWorld() {
    visuals.clear();
    unshown.clear();
    failed.clear();
    waitUntil.clear();
    seen = new Map();
    lookS = VISUAL.CHECK_EVERY_S; // look at once
  }

  /* ---- a rewind: the company goes back with the journey; here, which aircraft in the world is whose ---- */

  function createVisualSlot() {
    return { used: false, captainId: '', id: '', run: 0, fromId: '', toId: '', parked: false, retryAtS: 0, retries: 0, wayBack: null };
  }

  function keepVisual(captainId, visual, slot) {
    slot.used = true;
    slot.captainId = captainId;
    slot.id = visual.id;
    slot.run = visual.run;
    slot.fromId = visual.fromId;
    slot.toId = visual.toId;
    slot.parked = visual.parked === true;
    slot.retryAtS = visual.retryAtS || 0;
    slot.retries = visual.retries || 0;
    slot.wayBack = visual.wayBack || null; // a way worked out once, never changed
  }

  function visualOf(slot) {
    return { id: slot.id, run: slot.run, fromId: slot.fromId, toId: slot.toId, parked: slot.parked, retryAtS: slot.retryAtS,
      retries: slot.retries, wayBack: slot.wayBack };
  }

  /**
   * The journey's own rewind state (journey-wiring.js) takes the company back: the clock, the captains, their legs,
   * the claims, the money, the losses. The traffic's takes each aircraft in the world back to where it was (4.26).
   * This keeps what joins the two: which traffic aircraft is which captain's and on which leg, for each snapshot.
   */
  const rewindState = {
    create: () => Array.from({ length: CAPTAIN.MAX }, createVisualSlot),
    capture(slots) {
      const captains = company().captains;
      let n = 0;
      for (let i = 0; i < captains.length && n < slots.length; i++) {
        const visual = visuals.get(captains[i].id);
        if (visual) keepVisual(captains[i].id, visual, slots[n++]);
      }
      for (; n < slots.length; n++) slots[n].used = false;
    },
    restore(slots) {
      clearWorld();
      warmed.clear();
      pendingS = 0;
      known = null; // a cabin found since is not found any more
      for (const slot of slots) if (slot.used) visuals.set(slot.captainId, visualOf(slot));
    },
  };

  /**
   * After a rewind, when every state is back (the `rewind` event): the company and the traffic must agree. An
   * aircraft the traffic no longer has is forgotten (it is shown again from its leg's flight at the next look), and a
   * company aircraft in the world that is no captain's now is taken out.
   */
  function agreeWithTraffic() {
    const service = traffic();
    const there = service ? readAircraft(service) : new Map();
    const mine = new Set();
    for (const [captainId, visual] of [...visuals]) {
      const captain = company().captains.find(item => item.id === captainId);
      if (captain && there.has(visual.id)) mine.add(visual.id);
      else visuals.delete(captainId);
    }
    for (const [id, aircraft] of there) if (!mine.has(id) && !aircraft.crashed) service.remove(id); // a wreck lies its time
  }

  /* ---- assigning and taking back ---- */

  /** Gives aircraft `aircraftId` (owned, not flown, no captain) to a new captain at the home dock. -> null, or why not. */
  function assign(aircraftId) {
    const c = company();
    const block = assignBlock(c, work.hangar, aircraftId);
    if (block) return block;
    const captain = assignCaptain(c, aircraftId, docks.home, work.seed, c.captains.length);
    journey.saveHere();
    sim.ui.toast(assignedText(captain, aircraftById(work.hangar, aircraftId), docks.home), NOTE_S, NOTE_KIND);
    sim.emit('company:assigned', { captain: copy(captain) });
    return null;
  }

  /**
   * The player takes a captain's aircraft back: the captain stops at once, a job under way goes back on its board and
   * the player keeps their share of the part flown. -> null, or 'unknown'.
   */
  function release(captainId) {
    const c = company();
    const captain = c.captains.find(item => item.id === captainId);
    if (!captain) return 'unknown';
    const aircraft = aircraftById(work.hangar, captain.aircraftId);
    const out = takeBack(c, captainId, typeOf(captain));
    forget(captainId);
    if (out.shareUsd > 0) journey.earn(out.shareUsd, 'company');
    journey.saveHere();
    sim.ui.toast(takenBackText(captain.name, aircraft, out.shareUsd), NOTE_S, NOTE_KIND);
    sim.emit('company:released', { captain: copy(captain), job: copy(out.job), shareUsd: out.shareUsd });
    return null;
  }

  /** Fly an aircraft the player owns (the hangar's Fly): one a captain has is taken back first. -> null, or why not. */
  function fly(id) {
    const block = flyBlock(work.hangar, id, journey.hangarFacts());
    if (block) return block;
    const captain = captainOfAircraft(company(), aircraftFor(work.hangar, id).id);
    if (captain) release(captain.id);
    return journey.fly(id);
  }

  /** The aircraft a new captain may be given: owned, not flown, with no captain. */
  function free() {
    return freeAircraft(work.hangar, captainAircraftIds(company()));
  }

  /* ---- the map ---- */

  function mapEntry(i) {
    if (!mapEntries[i]) mapEntries[i] = { name: '', model: '', x: 0, z: 0, headingDeg: 0, target: null, way: null, shown: true };
    return mapEntries[i];
  }

  /**
   * Where each captain's aircraft is for the map (and its model, for the silhouette): where its aircraft in the world
   * is now (the traffic's place: live), else where its whole flight's track puts it now (never a guess: with no track
   * at hand in the air it is not drawn), the dock its leg goes to and the way its flight takes. The same entries are
   * the map's list of aircraft (sim.map.addAircraft): the pilot can pick a captain's aircraft there and chase it.
   */
  function mapList() {
    const captains = journey.working() ? company().captains : [];
    const service = traffic();
    const names = captains.map(captain => captain.name);
    captains.forEach((captain, i) => {
      const entry = mapEntry(i);
      const visual = visuals.get(captain.id);
      const place = visual && service && service.place ? service.place(visual.id, mapSpot) : null;
      const now = nowOf(captain);
      const flying = !!captain.leg && now.phase !== 'unload';
      const flight = flying ? legFlightOf(captain) : null;
      fillMapAircraft(entry, captain, aircraftById(work.hangar, captain.aircraftId), place, now, captainTag(captain.name, names));
      entry.model = modelOf(typeOf(captain));
      entry.target = flying ? captain.leg.to : null;
      entry.way = flight ? traffic().ferryFlightPath(flight) : null;
    });
    mapEntries.length = captains.length;
    return mapEntries;
  }

  /* ---- the Company view ---- */

  /**
   * Fills the Work tab's pane with the Company view; refresh() draws the tab again. The view is only seen with the menu
   * up, when the clock stands still (no played time), so it is drawn when opened and after each action.
   */
  function render(pane, refresh) {
    const c = company();
    const facts = {
      clockS: c.clockS,
      free: free(),
      aircraftOf: id => aircraftById(work.hangar, id),
      shown: new Set(visuals.keys()),
      notice: ui.notice || c.notice,
    };
    losses.seen();
    renderCompany(pane, companyModel(c, facts), {
      dismiss: n => {
        losses.dismiss(n);
        refresh();
      },
      assign: aircraftId => {
        assign(aircraftId);
        refresh();
      },
      takeBack: captainId => {
        release(captainId);
        refresh();
      },
    });
  }

  /**
   * The company for the service: a copy, each captain with where it stands, its aircraft and whether it shows, each
   * loss with what the HUD's card (`text`) and the Company view's line (`line`) say of it.
   */
  function describe() {
    const c = company();
    const out = copy(c);
    out.name = 'Coast Air';
    out.losses.forEach(loss => Object.assign(loss, { text: lostText(loss), line: lostLine(loss) }));
    out.captains.forEach((item, i) => {
      const captain = c.captains[i];
      const now = nowOf(captain);
      const aircraft = aircraftById(work.hangar, captain.aircraftId);
      item.type = aircraft ? aircraft.type : null;
      item.registration = aircraft ? aircraft.registration : null;
      item.now = {
        phase: now.phase, step: now.step, kind: now.kind, from: now.from ? now.from.id : null, to: now.to ? now.to.id : null,
        leftS: now.leftS, fraction: now.fraction, x: now.x, z: now.z, headingDeg: now.headingDeg, placed: now.placed,
        trackS: now.trackS, heightM: now.at ? now.at.y : null, code: now.at ? now.at.code : null,
      };
      item.aircraft = visuals.has(captain.id) ? visuals.get(captain.id).id : null;
    });
    return out;
  }

  placeAtHome(company(), docks.home);
  sim.on('physics', dt => {
    if (counting()) pendingS += dt;
  });
  sim.on('frame', onFrame);
  sim.on(TRAFFIC_CRASH, onWreck);
  sim.on('task:start', clearWorld);
  sim.on('task:end', clearWorld);
  sim.on('rewind', agreeWithTraffic);
  sim.addRewindState(rewindState);
  sim.on('cabin:discovered', () => {
    known = null;
  });
  discovery.whenLoaded().then(() => {
    known = null;
  });
  sim.map.addLayer(createCompanyLayer(mapList, sim.map.aircraftOutline));
  sim.map.addAircraft(mapList);

  return {
    assign, takeBack: release, fly, free, knownDocks, describe, render, shown: () => new Set(visuals.keys()),
    dismissLoss: losses.dismiss,
  };
}
