// Coast Air, the work game's own company (PLAN row 55, ARCHITECTURE 4.18.4), wired to the sim: the played-time clock,
// the runs paid into the journey's money with a note, hiring and routes, the Company view's state, the company's
// aircraft in the world (through the traffic service, never an import) and its marks on the nav map. Wiring only: the
// rules are company-model.js, when an aircraft shows company-visual-model.js, what the view shows
// company-menu-model.js, the drawing company-view.js and company-map-view.js.
import { COMPANY_NAME, NOTE_KIND, NOTE_S, RUN, VISUAL } from './company-config.js';
import { advanceCompany, changeRoute, hireBlock, hirePilot, hirePriceUsd, pilotNow, validRoute } from './company-model.js';
import { companyModel } from './company-menu-model.js';
import { nextFlightFor, placeAllowed, shouldHide, sightOf, wantedStart } from './company-visual-model.js';
import { createCompanyLayer } from './company-map-view.js';
import { renderCompany } from './company-view.js';
import { dockOfCabin } from './dock-wiring.js';
import { signedMoney } from './format-model.js';
import { fleetRegistrations, wornColorsOf } from './hangar-model.js';

const TRAFFIC = 'traffic';
const TAG_PREFIX = 'company:';
const HOME_ID = 'home';
/** A moored aircraft that could not be put down (the player too close to the mooring) is tried again after this (s). */
const RETRY_PLACE_S = 5;
/** One gone round with no way back to the final from where it is tries again from farther on this often (s), at most
 *  RETRY_AIR_MAX times, before it flies on as it is. */
const RETRY_AIR_S = 15;
const RETRY_AIR_MAX = 6;
/** The routes come from the table shipped with the game, or are worked out in the background (the traffic's worker);
 *  the open Company view is drawn again with what became known at most this often (ms). */
const ROUTE_REDRAW_MS = 400;
/** A way back from where a gone-round aircraft is, worked out in the background while it flies on, is taken only when
 *  it came within this much played time of being asked (s); a later one is asked again from where it is then. */
const AIR_PLAN_FRESH_S = 4;
/** A pilot's run is planned in the background (its whole ferry) while its aircraft could be shown within this (m). */
const PLAN_AHEAD_M = VISUAL.HIDE_M;

function copy(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

/** A number of its own for each pilot's aircraft (its mass, its lights), so the traffic's series takes none. */
function pilotSeed(seed, pilot, run) {
  let h = Math.imul((seed >>> 0) ^ 0x2545f491, 0x9e3779b1) ^ Math.imul(pilot.id.length * 131 + pilot.id.charCodeAt(1) + run * 7919, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) || 1;
}

/**
 * journey: journey-wiring.js (its work holds the company), docks: dock-wiring.js, discovery: discovery-wiring.js,
 * level(): the Work level ({ payFactor }). Returns { hire(route), setRoute(pilotId, route), knownDocks(), shown(),
 * describe(), render(pane, refresh) }.
 */
export function createCompany(sim, journey, docks, discovery, level) {
  const work = journey.work;
  const plane = sim.plane;
  const company = () => work.company;
  /** Played time not yet handed to the company (the physics steps of this frame). */
  let pendingS = 0;
  let lookS = 0;
  /** The company's aircraft in the world, by pilot id (company-visual-model.js's visual). */
  const visuals = new Map();
  /** Pilot id -> the run whose aircraft went (a rewind, a wreck): none again in that run. */
  const lost = new Map();
  /** Pilot id -> 'run/phase' no flight could be planned for (no water to take off or land on). */
  const failed = new Map();
  /** Pilot id -> the clock until which a moored aircraft is not tried again. */
  const waitUntil = new Map();
  /** The company's aircraft as the traffic describes them, by traffic id, from the last look. */
  let seen = new Map();
  const player = { x: 0, z: 0 };
  const mapEntries = [];
  /** The Company view: the pilot whose route is being changed, the picker's choices, and how to draw it again. */
  const ui = { editing: null, drafts: {}, refresh: null, menuOpen: false };
  /** The way flown from one dock to another, once the traffic knows it ('from\nto': [{ x, z }], or null: none). */
  const paths = new Map();
  /** The whole ferry of a pilot's run, asked of the traffic in the background ('pilot/run/from/to': { pilotId, run,
   *  plan }: plan undefined while it is worked out, null when none can be flown). */
  const plans = new Map();
  const redraw = { timer: null, drawnAt: 0 };

  const traffic = () => sim.service(TRAFFIC);
  const counting = () => journey.working() && sim.mode() === 'fly' && !plane.crashed;
  const atDock = () => journey.working() && !!docks.current();
  /** Aircraft are shown while the traffic flies (the setting not Off, the work game). */
  const showing = () => {
    const service = traffic();
    return !!service && service.active();
  };

  /* ---- docks ---- */

  /** The docks the pilot knows: home and the cabins found, as { id, name, x, z } (the berths). */
  function knownDocks() {
    const list = [{ id: docks.home.id, name: docks.home.name, x: docks.home.x, z: docks.home.z }];
    for (const cabin of discovery.cabins()) {
      const dock = dockOfCabin(cabin);
      list.push({ id: dock.id, name: dock.name, x: dock.x, z: dock.z });
    }
    return list;
  }

  /** A route of dock ids ({ a, b }) as docks the pilot knows, or null. */
  function resolveRoute(route) {
    if (!route) return null;
    const known = knownDocks();
    const a = known.find(dock => dock.id === route.a);
    const b = known.find(dock => dock.id === route.b);
    return a && b ? validRoute({ a, b }) : null;
  }

  /** What the traffic plans a flight with: 'home', or the cabin's record. */
  function recordOf(id) {
    if (id === HOME_ID) return HOME_ID;
    return discovery.cabins().find(cabin => cabin.id === id) || null;
  }

  /* ---- the ways a company aircraft can fly (the traffic's, never worked out on the page's thread) ---- */

  function wayKey(aId, bId) {
    return aId + '\n' + bId;
  }

  /**
   * Can a company aircraft fly the route between dock ids aId and bId in full, both ways (company-menu-model.js
   * facts.flight): { wayKm: [there, back] }, null (no), undefined (still being worked out in the background; the view
   * is drawn again when it is known). With no traffic (no ferries to fly) every route can: { wayKm: null }.
   */
  function flight(aId, bId) {
    const service = traffic();
    if (!service) return { wayKm: null };
    const from = recordOf(aId);
    const to = recordOf(bId);
    if (!from || !to) return null;
    const there = service.ferryRouteKm(from, to);
    const back = service.ferryRouteKm(to, from);
    if (there === null || back === null) return null;
    if (there === undefined || back === undefined) return undefined;
    return { wayKm: [there, back] };
  }

  /** The way the pilot's run under way flies (its points, for where the run puts the aircraft), or null (none known). */
  function pathOf(pilot) {
    const fromId = pilot.dir === 1 ? pilot.route.b.id : pilot.route.a.id;
    const toId = pilot.dir === 1 ? pilot.route.a.id : pilot.route.b.id;
    const key = wayKey(fromId, toId);
    if (paths.has(key)) return paths.get(key);
    const service = traffic();
    const from = service && recordOf(fromId);
    const to = service && recordOf(toId);
    const path = from && to ? service.ferryPath(from, to) : undefined;
    if (path !== undefined) paths.set(key, path);
    return path || null;
  }

  /** Draws the open Company view again (routes became known), at most every ROUTE_REDRAW_MS. */
  function routeKnown() {
    if (!ui.menuOpen || !ui.refresh || redraw.timer != null) return;
    const wait = redraw.drawnAt + ROUTE_REDRAW_MS - Date.now();
    redraw.timer = setTimeout(() => {
      redraw.timer = null;
      redraw.drawnAt = Date.now();
      if (ui.menuOpen && ui.refresh) ui.refresh();
    }, Math.max(0, wait));
  }

  /**
   * The whole ferry of a pilot's run (from the mooring at dock fromId to dock toId), asked of the traffic once, in the
   * background: the plan, null (none can be flown), or undefined (being worked out: asked now if it was not).
   */
  function wholeFerry(service, pilot, run, fromId, toId) {
    const key = [pilot.id, run, fromId, toId].join('/');
    const known = plans.get(key);
    if (known) return known.plan;
    const from = recordOf(fromId);
    const to = recordOf(toId);
    if (!from || !to) return null;
    const asked = { pilotId: pilot.id, run, plan: undefined };
    plans.set(key, asked);
    const spec = { from, to, start: { kind: 'moored', waitS: 0 }, seed: pilotSeed(work.seed, pilot, run) };
    service.planFerrySoon(spec).then(plan => {
      asked.plan = plan || null;
    }, () => {
      if (plans.get(key) === asked) plans.delete(key);
    });
    return undefined;
  }

  /** The flight of a run from where `start` puts it, cut from its whole ferry: a plan, null (none), undefined (soon). */
  function flightOf(service, pilot, run, fromId, toId, start) {
    const whole = wholeFerry(service, pilot, run, fromId, toId);
    return whole ? service.ferryFrom(whole, start) : whole;
  }

  /** Asks for the ferry of the pilot's run under way when its aircraft could soon be shown; forgets runs gone by. */
  function planAhead(service, pilot, now) {
    for (const [key, asked] of plans) if (asked.pilotId === pilot.id && asked.run < pilot.runs) plans.delete(key);
    if (now.phase !== 'due' && Math.hypot(now.x - player.x, now.z - player.z) <= PLAN_AHEAD_M) {
      wholeFerry(service, pilot, pilot.runs, now.from.id, now.to.id);
    }
  }

  /* ---- hiring and routes ---- */

  /**
   * A route of dock ids ({ a, b }) as docks the pilot knows, with the way flown each way (wayKm), when a company
   * aircraft can fly it in full both ways; null when not; undefined while that is still being worked out.
   */
  function flownRoute(route) {
    const known = resolveRoute(route);
    const both = known && flight(known.a.id, known.b.id);
    if (both === undefined) return undefined;
    if (!both) return null;
    return both.wayKm ? validRoute(Object.assign(known, { wayKm: both.wayKm })) : known;
  }

  /**
   * Hires the next pilot on `route` ({ a, b }: dock ids) at a dock. -> null, or why not (company-model.js hireBlock;
   * 'checking': whether it can be flown is still being worked out in the background).
   */
  function hire(route) {
    const known = flownRoute(route);
    if (known === undefined) return 'checking';
    const block = hireBlock(company(), known, { moneyUsd: work.money, atDock: atDock() });
    if (block) return block;
    if (!journey.spend(hirePriceUsd(company()), 'company')) return 'money';
    // the aircraft comes with the pilot: a registration of the family that no aircraft of the hangar's fleet carries
    const taken = fleetRegistrations(work.hangar);
    const pilot = hirePilot(company(), known, { seed: work.seed, playerRegistration: sim.aircraft.registration(), taken });
    journey.saveHere();
    const service = traffic();
    if (service && showing()) {
      readPlayer();
      planAhead(service, pilot, pilotNow(pilot, company().clockS, pathOf(pilot)));
    }
    sim.emit('company:hired', { pilot: copy(pilot) });
    return null;
  }

  /** Takes pilot `pilotId`'s aircraft out of the world (a new route: it starts again elsewhere). */
  function forget(pilotId) {
    const visual = visuals.get(pilotId);
    const service = traffic();
    if (visual && service) service.remove(visual.id);
    visuals.delete(pilotId);
    lost.delete(pilotId);
    failed.delete(pilotId);
    waitUntil.delete(pilotId);
    for (const [key, asked] of plans) if (asked.pilotId === pilotId) plans.delete(key);
  }

  /** A new route for a pilot, at a dock: their next run starts at its first dock. -> null, or why not. */
  function setRoute(pilotId, route) {
    if (!atDock()) return 'away';
    const known = flownRoute(route);
    if (known === undefined) return 'checking';
    const block = changeRoute(company(), pilotId, known);
    if (block) return block;
    forget(pilotId);
    journey.saveHere();
    return null;
  }

  /* ---- the company's aircraft in the world ---- */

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
   * The look of the company's aircraft: the Beaver in the paint the player's aircraft wears, as that paint is laid out
   * on a Beaver (hangar-model.js wornColorsOf; the factory paint is the Beaver's red and white), every part of it.
   */
  function companyLook() {
    return { model: VISUAL.MODEL, paint: wornColorsOf(work.hangar.paint, VISUAL.MODEL) };
  }

  /**
   * A way back to the final from where a gone-round aircraft is (next: nextFlightFor's), asked in the background while
   * it flies on as a pass: the plan, null (none from here), or undefined (being worked out, or asked again because
   * the answer came too late: the aircraft has flown on; each such counts as a try, RETRY_AIR_MAX in all).
   */
  function wayBack(service, pilot, visual, next) {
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
    const spec = { from, to, start: next.start, seed: pilotSeed(work.seed, pilot, next.run) };
    service.planFerrySoon(spec).then(plan => {
      ask.plan = plan || null;
    }, () => {
      ask.plan = null;
    });
    return undefined;
  }

  /**
   * An aircraft for the pilot's run, where the run puts it, if one should show and its flight can be flown: the
   * flight is cut from the run's whole ferry, worked out in the background (the aircraft shows at a later look once
   * it is known).
   */
  function show(service, pilot, now) {
    const c = company();
    if (lost.get(pilot.id) === pilot.runs || (waitUntil.get(pilot.id) || 0) > c.clockS) return;
    const start = wantedStart(now, player, VISUAL, RUN);
    if (!start) return;
    const key = pilot.runs + '/' + now.phase;
    if (failed.get(pilot.id) === key) return;
    const plan = flightOf(service, pilot, pilot.runs, now.from.id, now.to.id, start);
    if (plan === undefined) return;
    if (!plan) {
      failed.set(pilot.id, key);
      return;
    }
    if (!placeAllowed(plan.place, player, VISUAL)) {
      waitUntil.set(pilot.id, c.clockS + RETRY_PLACE_S);
      return;
    }
    const id = service.spawn(plan, {
      look: companyLook(), registration: pilot.registration, keep: true, tag: TAG_PREFIX + pilot.id,
      seed: pilotSeed(work.seed, pilot, pilot.runs),
    });
    visuals.set(pilot.id, { id, run: pilot.runs, fromId: now.from.id, toId: now.to.id });
  }

  /**
   * The aircraft in the world flies on: gone, too far (back to being only the run), or given its next flight. One
   * taken away by a reset or a rewind (the traffic clears the aircraft round the player) is shown again where its run
   * now puts it (show); only a wreck is not, for the rest of its run.
   */
  function follow(service, pilot, visual, now) {
    const aircraft = seen.get(visual.id);
    if (!aircraft) {
      visuals.delete(pilot.id);
      if (visual.crashed) lost.set(pilot.id, visual.run);
      else show(service, pilot, now);
      return;
    }
    if (aircraft.crashed) visual.crashed = true;
    if (shouldHide(aircraft, VISUAL)) {
      service.remove(visual.id);
      visuals.delete(pilot.id);
      return;
    }
    // the run after this one is from where this one ends, back: worked out while this one flies
    if (visual.run === pilot.runs) wholeFerry(service, pilot, visual.run + 1, visual.toId, visual.fromId);
    const next = nextFlightFor(visual, aircraft, pilot, now);
    if (!next || (visual.retryAtS || 0) > company().clockS) return;
    const plan = next.start.kind === 'air'
      ? wayBack(service, pilot, visual, next)
      : flightOf(service, pilot, next.run, next.fromId, next.toId, next.start);
    if (plan === undefined) return;
    if (plan && service.replan(visual.id, plan)) {
      Object.assign(visual, { run: next.run, fromId: next.fromId, toId: next.toId, retryAtS: 0, retries: 0, wayBack: null });
      // what the run sees of it until the next look: its new flight, not the mooring it came to
      Object.assign(aircraft, { kind: plan.kind, phase: plan.kind === 'ferry' && plan.place.onWater ? 'moored' : 'cruise' });
      return;
    }
    // in the air (gone round, no landing fits from here): again from farther on, a few times
    if (next.start.kind === 'air' && (visual.retries || 0) < RETRY_AIR_MAX) {
      visual.retries = (visual.retries || 0) + 1;
      visual.retryAtS = company().clockS + RETRY_AIR_S;
      return;
    }
    // no flight from here: the run goes on by the clock and nothing shows this run again; moored (no take-off fits)
    // the aircraft goes, in the air it flies on as it is until it is far enough to go
    lost.set(pilot.id, next.run);
    if (next.start.kind === 'moored') {
      service.remove(visual.id);
      visuals.delete(pilot.id);
      seen.delete(visual.id);
    } else {
      visual.run = -1;
    }
  }

  /** Every CHECK_EVERY_S of played time: the aircraft that should show, go or fly on. */
  function look() {
    const service = traffic();
    if (!service) return;
    if (!showing()) {
      for (const pilotId of [...visuals.keys()]) forget(pilotId);
      seen = new Map();
      return;
    }
    readPlayer();
    seen = readAircraft(service);
    const c = company();
    for (const pilot of c.pilots) {
      const now = pilotNow(pilot, c.clockS, pathOf(pilot));
      planAhead(service, pilot, now);
      const visual = visuals.get(pilot.id);
      if (visual) follow(service, pilot, visual, now);
      else show(service, pilot, now);
    }
  }

  /** What the world shows of a pilot's run, for the pay (company-model.js advanceCompany). */
  function sightFor(pilot) {
    const visual = visuals.get(pilot.id);
    return visual ? sightOf(visual, seen.get(visual.id), pilot) : null;
  }

  /* ---- the clock and the pay ---- */

  function delivered(run) {
    journey.earn(run.usd, 'company');
    sim.ui.toast(COMPANY_NAME + ': ' + run.name + ' delivered to ' + run.to.name + ' ' + signedMoney(run.usd), NOTE_S, NOTE_KIND);
    sim.emit('company:delivered', copy(run));
  }

  /** Each frame: the played time of its physics steps goes to the company, which pays the runs that end. */
  function onFrame() {
    if (!(pendingS > 0)) return;
    const dt = pendingS;
    pendingS = 0;
    const c = company();
    if (!c.pilots.length) return;
    lookS += dt;
    if (lookS >= VISUAL.CHECK_EVERY_S) {
      lookS = 0;
      look();
    }
    for (const run of advanceCompany(c, dt, level().payFactor, sightFor)) delivered(run);
  }

  function clearWorld() {
    visuals.clear();
    lost.clear();
    failed.clear();
    waitUntil.clear();
    seen = new Map();
    lookS = VISUAL.CHECK_EVERY_S; // look at once
  }

  /* ---- the map ---- */

  function mapEntry(i) {
    if (!mapEntries[i]) mapEntries[i] = { name: '', x: 0, z: 0, headingDeg: 0, route: null };
    return mapEntries[i];
  }

  /** Where each pilot's aircraft is for the map: the one in the world, else where the run puts it. */
  function mapList() {
    const c = company();
    const pilots = journey.working() ? c.pilots : [];
    pilots.forEach((pilot, i) => {
      const entry = mapEntry(i);
      const visual = visuals.get(pilot.id);
      const aircraft = visual ? seen.get(visual.id) : null;
      const now = aircraft ? null : pilotNow(pilot, c.clockS, pathOf(pilot));
      entry.name = pilot.name;
      entry.x = aircraft ? aircraft.x : now.x;
      entry.z = aircraft ? aircraft.z : now.z;
      entry.headingDeg = aircraft ? aircraft.headingDeg : now.headingDeg;
      entry.route = pilot.route;
    });
    mapEntries.length = pilots.length;
    return mapEntries;
  }

  /* ---- the Company view ---- */

  function viewFacts() {
    const known = knownDocks();
    const here = journey.working() ? docks.current() : null;
    return {
      moneyUsd: work.money,
      atDock: atDock(),
      here: here ? known.find(dock => dock.id === here.id) || null : null,
      docks: known,
      payFactor: level().payFactor,
      clockS: company().clockS,
      shown: new Set(visuals.keys()),
      editing: ui.editing,
      drafts: ui.drafts,
      flight,
    };
  }

  /** Fills the Work tab's pane with the Company view; refresh() draws the tab again. */
  function render(pane, refresh) {
    ui.refresh = refresh;
    ui.menuOpen = true;
    const facts = viewFacts();
    const model = companyModel(company(), facts);
    const hireDraft = () => ui.drafts.hire || { a: model.hire.picker.fromId, b: model.hire.picker.toId };
    const actions = {
      pickHire: (field, id) => {
        ui.drafts.hire = Object.assign({}, hireDraft(), { [field]: id });
        refresh();
      },
      hire: () => {
        const block = hire(hireDraft());
        if (!block) {
          const pilot = company().pilots[company().pilots.length - 1];
          ui.drafts.hire = null;
          sim.ui.toast(pilot.name + ' joins ' + COMPANY_NAME + ' in ' + pilot.registration, NOTE_S, NOTE_KIND);
        }
        refresh();
      },
      edit: pilotId => {
        ui.editing = pilotId;
        refresh();
      },
      pickRoute: (pilotId, field, id) => {
        const row = model.pilots.find(item => item.id === pilotId);
        const draft = ui.drafts[pilotId] || { a: row.picker.fromId, b: row.picker.toId };
        ui.drafts[pilotId] = Object.assign({}, draft, { [field]: id });
        refresh();
      },
      saveRoute: pilotId => {
        const row = model.pilots.find(item => item.id === pilotId);
        if (!setRoute(pilotId, { a: row.picker.fromId, b: row.picker.toId })) {
          ui.editing = null;
          delete ui.drafts[pilotId];
        }
        refresh();
      },
      cancel: () => {
        if (ui.editing) delete ui.drafts[ui.editing];
        ui.editing = null;
        refresh();
      },
    };
    renderCompany(pane, model, actions);
  }

  /** The company for the service: a copy, each pilot with where their run stands and whether their aircraft shows. */
  function describe() {
    const c = company();
    const out = copy(c);
    out.name = COMPANY_NAME;
    out.nextPriceUsd = hirePriceUsd(c);
    out.pilots.forEach((pilot, i) => {
      const now = pilotNow(c.pilots[i], c.clockS, pathOf(c.pilots[i]));
      pilot.now = { phase: now.phase, from: now.from.id, to: now.to.id, leftS: now.leftS, x: now.x, z: now.z };
      pilot.aircraft = visuals.has(pilot.id) ? visuals.get(pilot.id).id : null;
    });
    return out;
  }

  sim.on('physics', dt => {
    if (counting()) pendingS += dt;
  });
  sim.on('frame', onFrame);
  sim.on('task:start', clearWorld);
  sim.on('task:end', clearWorld);
  sim.on('menu:open', () => {
    ui.editing = null;
    ui.menuOpen = true;
  });
  sim.on('menu:close', () => {
    ui.menuOpen = false;
    ui.refresh = null;
  });
  sim.on('traffic:route', routeKnown);
  sim.map.addLayer(createCompanyLayer(mapList));

  return { hire, setRoute, knownDocks, describe, render, shown: () => new Set(visuals.keys()) };
}
