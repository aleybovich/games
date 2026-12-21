// Coast Air, the work game's own company (PLAN rows 55 and 60, ARCHITECTURE 4.18.4), wired to the sim: the played-time
// clock, the captains acting on it (the shared boards, the found docks, the traffic's ferry routes), their jobs paid
// into the journey's money with a note, assigning and taking back aircraft, the Company view's state, the captains'
// aircraft in the world (through the traffic service, never an import) and their marks on the nav map. Wiring only:
// the rules are company-model.js and captain-model.js, when an aircraft shows company-visual-model.js, what the view
// shows company-menu-model.js, the drawing company-view.js and company-map-view.js.
import { CAPTAIN, CONVERTED_NOTE_S, HOLD_MAX_S, NOTE_KIND, NOTE_S, VISUAL } from './company-config.js';
import { captainNow } from './captain-model.js';
import {
  advanceCompany, assignBlock, assignCaptain, captainAircraftIds, captainOfAircraft, placeAtHome, takeBack,
} from './company-model.js';
import { assignedText, companyModel, deliveredText, takenBackText } from './company-menu-model.js';
import { nextFlightFor, placeAllowed, shouldHide, sightOf, wantedStart } from './company-visual-model.js';
import { createCompanyLayer } from './company-map-view.js';
import { renderCompany } from './company-view.js';
import { dockOfCabin } from './dock-wiring.js';
import { isOver } from './posting-model.js';
import { aircraftById, aircraftFor, flyBlock, freeAircraft, wornColorsOf } from './hangar-model.js';

const TRAFFIC = 'traffic';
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
/** A captain's leg is planned in the background (its whole ferry) while its aircraft could be shown within this (m). */
const PLAN_AHEAD_M = VISUAL.HIDE_M;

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
 * takeBack(captainId), fly(id), knownDocks(), describe(), render(pane, refresh), shown(), free() }.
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
  /** Captain id -> the leg whose aircraft went (a rewind, a wreck): none again in that leg. */
  const lost = new Map();
  /** Captain id -> 'leg/phase' no flight could be planned for (no water to take off or land on). */
  const failed = new Map();
  /** Captain id -> the clock until which a moored aircraft is not tried again. */
  const waitUntil = new Map();
  /** The company's aircraft as the traffic describes them, by traffic id, from the last look. */
  let seen = new Map();
  const player = { x: 0, z: 0 };
  const mapEntries = [];
  /** The Company view: the old save's note, kept for the view for the rest of the session once told. */
  const ui = { notice: null };
  /** The way flown from one dock to another, once the traffic knows it ('from\nto': [{ x, z }], or null: none). */
  const paths = new Map();
  /** The whole ferry of a captain's leg, asked of the traffic in the background ('captain/leg/from/to': { captainId,
   *  run, plan }: plan undefined while it is worked out, null when none can be flown). */
  const plans = new Map();
  /** The docks the player has found (home first) and their records, made again when a cabin is found. */
  let known = null;

  const traffic = () => sim.service(TRAFFIC);
  const counting = () => journey.working() && sim.mode() === 'fly' && !plane.crashed;
  /** Aircraft are shown while the traffic flies (the setting not Off, the work game). */
  const showing = () => {
    const service = traffic();
    return !!service && service.active();
  };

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

  /** What the traffic plans a flight with: 'home', or the cabin's record; null for a dock not found. */
  function recordOf(id) {
    return knownNow().records.get(id) || null;
  }

  /* ---- what captains decide by (captain-model.js decide's facts) ---- */

  /**
   * The ferry's km from dock id a to b: the traffic's (its table, or worked out in its worker: undefined until known;
   * null where no ferry flies); with no traffic feature, berth to berth.
   */
  function routeKm(fromId, toId) {
    const from = recordOf(fromId);
    const to = recordOf(toId);
    if (!from || !to) return null;
    const service = traffic();
    if (service) return service.ferryRouteKm(from, to);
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
  };

  /* ---- the ways a company aircraft flies (the traffic's, never worked out on the page's thread) ---- */

  function wayKey(aId, bId) {
    return aId + '\n' + bId;
  }

  /** The way the captain's leg under way flies (its points, for where the leg puts the aircraft), or null (none known). */
  function pathOf(captain) {
    const leg = captain.leg;
    if (!leg) return null;
    const key = wayKey(leg.from.id, leg.to.id);
    if (paths.has(key)) return paths.get(key);
    const service = traffic();
    const from = service && recordOf(leg.from.id);
    const to = service && recordOf(leg.to.id);
    const path = from && to ? service.ferryPath(from, to) : undefined;
    if (path !== undefined) paths.set(key, path);
    return path || null;
  }

  function nowOf(captain) {
    return captainNow(captain, typeOf(captain), company().clockS, pathOf(captain));
  }

  /**
   * The whole ferry of a captain's leg (from the mooring at dock fromId to dock toId), asked of the traffic once, in
   * the background: the plan, null (none can be flown), or undefined (being worked out: asked now if it was not).
   */
  function wholeFerry(service, captain, run, fromId, toId) {
    const key = [captain.id, run, fromId, toId].join('/');
    const asked = plans.get(key);
    if (asked) return asked.plan;
    const from = recordOf(fromId);
    const to = recordOf(toId);
    if (!from || !to) return null;
    const ask = { captainId: captain.id, run, plan: undefined };
    plans.set(key, ask);
    const spec = { from, to, start: { kind: 'moored', waitS: 0 }, seed: captainSeed(work.seed, captain, run) };
    service.planFerrySoon(spec).then(plan => {
      ask.plan = plan || null;
    }, () => {
      if (plans.get(key) === ask) plans.delete(key);
    });
    return undefined;
  }

  /** The flight of a leg from where `start` puts it, cut from its whole ferry: a plan, null (none), undefined (soon). */
  function flightOf(service, captain, run, fromId, toId, start) {
    const whole = wholeFerry(service, captain, run, fromId, toId);
    return whole ? service.ferryFrom(whole, start) : whole;
  }

  const FLYING_PHASES = new Set(['dock', 'depart', 'cruise', 'arrive']);

  /** Asks for the ferry of the captain's leg under way when its aircraft could soon be shown; forgets legs gone by. */
  function planAhead(service, captain, now) {
    for (const [key, asked] of plans) if (asked.captainId === captain.id && asked.run < captain.legs) plans.delete(key);
    if (FLYING_PHASES.has(now.phase) && Math.hypot(now.x - player.x, now.z - player.z) <= PLAN_AHEAD_M) {
      wholeFerry(service, captain, captain.legs, now.from.id, now.to.id);
    }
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
   * The look of the company's aircraft: the Beaver (VISUAL.MODEL, whatever the captain's type: company-config.js) in
   * the paint the player's aircraft wears, as that paint is laid out on a Beaver (hangar-model.js wornColorsOf).
   */
  function companyLook() {
    return { model: VISUAL.MODEL, paint: wornColorsOf(work.hangar.paint, VISUAL.MODEL) };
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
    const spec = { from, to, start: next.start, seed: captainSeed(work.seed, captain, next.run) };
    service.planFerrySoon(spec).then(plan => {
      ask.plan = plan || null;
    }, () => {
      ask.plan = null;
    });
    return undefined;
  }

  /**
   * The dock a parked aircraft's ferry is planned toward (only its mooring off `dockId` is used: it never leaves on
   * it): the dock the leg came from while unloading, else the nearest dock found that a ferry flies to; null: none,
   * undefined: a route is still being worked out.
   */
  function parkToward(captain, dockId) {
    if (captain.leg && captain.leg.from.id !== dockId) return captain.leg.from.id;
    const here = knownNow().docks.find(dock => dock.id === dockId);
    if (!here) return null;
    let best = null;
    let pending = false;
    for (const dock of knownNow().docks) {
      if (dock.id === dockId) continue;
      const km = routeKm(dockId, dock.id);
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
    return flightOf(service, captain, captain.legs, dockId, toward, { kind: 'moored', waitS: VISUAL.PARK_WAIT_S });
  }

  /**
   * An aircraft for the captain's leg, where the leg puts it, if one should show and its flight can be flown: the
   * flight is cut from the leg's whole ferry, worked out in the background (the aircraft shows at a later look once
   * it is known). A captain at a dock with no flight under way is shown moored off it (parkedFlight).
   */
  function show(service, captain, now) {
    const c = company();
    if (lost.get(captain.id) === captain.legs || (waitUntil.get(captain.id) || 0) > c.clockS) return;
    const start = wantedStart(now, player, VISUAL, CAPTAIN);
    if (!start) return;
    const key = captain.legs + '/' + now.phase;
    if (failed.get(captain.id) === key) return;
    const parked = start.kind === 'parked';
    const plan = parked ? parkedFlight(service, captain, start.dockId)
      : flightOf(service, captain, captain.legs, now.from.id, now.to.id, start);
    if (plan === undefined) return;
    if (!plan) {
      failed.set(captain.id, key);
      return;
    }
    if (!placeAllowed(plan.place, player, VISUAL)) {
      waitUntil.set(captain.id, c.clockS + RETRY_PLACE_S);
      return;
    }
    const id = service.spawn(plan, {
      look: companyLook(), registration: registrationOf(captain), keep: true, tag: TAG_PREFIX + captain.id,
      seed: captainSeed(work.seed, captain, captain.legs),
    });
    visuals.set(captain.id, parked
      ? { id, run: captain.legs, fromId: start.dockId, toId: start.dockId, parked: true }
      : { id, run: captain.legs, fromId: now.from.id, toId: now.to.id });
  }

  /**
   * The aircraft in the world flies on: gone, too far (back to being only the leg), or given its next flight. One
   * taken away by a reset or a rewind (the traffic clears the aircraft round the player) is shown again where its leg
   * now puts it (show); only a wreck is not, for the rest of its leg.
   */
  function follow(service, captain, visual, now) {
    const aircraft = seen.get(visual.id);
    if (!aircraft) {
      visuals.delete(captain.id);
      if (visual.crashed) lost.set(captain.id, visual.run);
      else show(service, captain, now);
      return;
    }
    if (aircraft.crashed) visual.crashed = true;
    if (shouldHide(aircraft, VISUAL)) {
      service.remove(visual.id);
      visuals.delete(captain.id);
      return;
    }
    const next = nextFlightFor(visual, aircraft, captain, now);
    if (!next || (visual.retryAtS || 0) > company().clockS) return;
    const plan = next.start.kind === 'air'
      ? wayBack(service, captain, visual, next)
      : flightOf(service, captain, next.run, next.fromId, next.toId, next.start);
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
    lost.set(captain.id, next.run);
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
    visuals.delete(captainId);
    lost.delete(captainId);
    failed.delete(captainId);
    waitUntil.delete(captainId);
    for (const [key, asked] of plans) if (asked.captainId === captainId) plans.delete(key);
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
    for (const captain of company().captains) {
      const now = nowOf(captain);
      planAhead(service, captain, now);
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
    lost.clear();
    failed.clear();
    waitUntil.clear();
    seen = new Map();
    lookS = VISUAL.CHECK_EVERY_S; // look at once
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
    if (!mapEntries[i]) mapEntries[i] = { name: '', x: 0, z: 0, headingDeg: 0, target: null };
    return mapEntries[i];
  }

  /** Where each captain's aircraft is for the map, and the dock its leg goes to. */
  function mapList() {
    const captains = journey.working() ? company().captains : [];
    captains.forEach((captain, i) => {
      const entry = mapEntry(i);
      const visual = visuals.get(captain.id);
      const aircraft = visual ? seen.get(visual.id) : null;
      const now = nowOf(captain);
      entry.name = captain.name;
      entry.x = aircraft ? aircraft.x : now.x;
      entry.z = aircraft ? aircraft.z : now.z;
      entry.headingDeg = aircraft ? aircraft.headingDeg : now.headingDeg;
      entry.target = captain.leg && now.phase !== 'unload' ? captain.leg.to : null;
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
    renderCompany(pane, companyModel(c, facts), {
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

  /** The company for the service: a copy, each captain with where it stands, its aircraft and whether it shows. */
  function describe() {
    const c = company();
    const out = copy(c);
    out.name = 'Coast Air';
    out.captains.forEach((item, i) => {
      const captain = c.captains[i];
      const now = nowOf(captain);
      const aircraft = aircraftById(work.hangar, captain.aircraftId);
      item.type = aircraft ? aircraft.type : null;
      item.registration = aircraft ? aircraft.registration : null;
      item.now = {
        phase: now.phase, kind: now.kind, from: now.from ? now.from.id : null, to: now.to ? now.to.id : null, leftS: now.leftS,
        fraction: now.fraction, x: now.x, z: now.z,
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
  sim.on('task:start', clearWorld);
  sim.on('task:end', clearWorld);
  sim.on('cabin:discovered', () => {
    known = null;
  });
  discovery.whenLoaded().then(() => {
    known = null;
  });
  sim.map.addLayer(createCompanyLayer(mapList));

  return {
    assign, takeBack: release, fly, free, knownDocks, describe, render, shown: () => new Set(visuals.keys()),
  };
}
