// Search and rescue (PLAN 1.5): a tip in words and a marker, a stranded party with a signal fire on a shore (or a
// skiff adrift with a flare), and a pier to bring them to. Fly to the marker, land nearby, taxi up and stop: they
// wade and swim out (or row over, make a line fast to a float and haul their skiff alongside) and climb aboard. Then fly them to the pier and lay a float against it: they step
// out and walk up the pier. Scored on the time to the berth and the two landings.
// Wiring only: the rules are the *-model.js files beside this one, the pictures the *-view.js files.
import { COMMON, RESCUE } from '../config.js';
import { airAt } from '../shared/air-at.js';
import { createEngineHold } from '../shared/engine.js';
import { distance2d } from '../shared/geometry.js';
import { isStoppedNear } from '../shared/stop-model.js';
import { formatLanding, formatTime } from '../shared/format.js';
import { createLandingWatch } from '../shared/landing-watch.js';
import { uniquePlaceName } from '../shared/names.js';
import { createObjective } from '../shared/objective.js';
import { recordResult } from '../shared/records.js';
import { createSearchMarker, updateSearchMarker } from './marker-model.js';
import { STEP, writeObjective } from './objective-model.js';
import { BOARDING } from './people-model.js';
import { pickupOffBeach } from './party-model.js';
import { createPartyView } from './party-view.js';
import { fallbackPier, isBerthed, pierOffShore } from './pier-model.js';
import { createSearchMap } from './search-map-view.js';
import { boatPosition, canSpot, landingsScore, planRescue, rescueScore } from './search-model.js';
import { describeTip } from './tip-model.js';

const NEAR_PICKUP_RADII = 4;
const NEAR_PIER_M = 1500;
const PIER_LABEL = 'Pier';

/**
 * The wind for the tip, from the wind service when the wind is on; null keeps it out. Read on the
 * first update: the wind feature rolls this flight's conditions just after the task's start().
 */
function windReport(sim) {
  const wind = sim.service('wind');
  if (!wind || !wind.level || wind.level() === 'off') return null;
  return wind.report();
}

/** A plan for terrain that offers nothing: the party adrift just off home, which is open water. */
function fallbackPlan(home) {
  const target = { kind: 'boat', x: home.x, z: home.z - RESCUE.BANDS_KM[0][0] * 1000, y: 0, seaward: 0 };
  target.pickup = { x: target.x, z: target.z };
  target.landing = { x: target.x, z: target.z, heading: 0 };
  return { target, area: { sector: 0, bandKm: RESCUE.BANDS_KM[0], reference: home }, landmark: null };
}

/** The pier off the nearest shore round home that the world offers (sim.world.findShoreWater), ring by ring. */
function planPier(ctx) {
  const home = ctx.world.home;
  for (const [minM, maxM] of RESCUE.PIER_RINGS_M) {
    const water = ctx.world.findShoreWater(home.x, home.z, minM, maxM, ctx.rand);
    if (water) return pierOffShore({ x: water.pos.x, z: water.pos.z, shoreAng: water.shoreAng, shoreDist: water.shoreDist });
  }
  return fallbackPier(home);
}

export function createRescueTask(sim) {
  let run = null;
  const windOut = { x: 0, y: 0, z: 0 };
  const partyAir = { x: 0, y: 0, z: 0 };
  const words = { title: '', text: '' };
  const state = {
    step: STEP.SEARCH, tip: null, exact: true, found: false, tookOff: false, onWater: true,
    nearPickup: false, stoppedShort: false, boarding: BOARDING.NONE, nearPier: false, flownSincePickup: false, gapM: null, ashore: false, timeS: 0,
  };

  function onLanding(landing) {
    if (!run || landing.crashed) return;
    run.lastLanding = landing;
  }

  function start(ctx) {
    const world = ctx.world;
    const plan = planRescue(world.heightAt, world.home, ctx.rand) || fallbackPlan(world.home);
    const target = plan.target;
    const landmark = plan.landmark ? Object.assign({ name: uniquePlaceName('peak', ctx.rand, []) }, plan.landmark) : null;
    const tip = { kind: target.kind, sector: plan.area.sector, bandKm: plan.area.bandKm, referenceName: landmark && landmark.name, wind: null };
    const position = { x: target.x, z: target.z };
    const party = createPartyView(sim, target, { rand: ctx.rand });
    // people on a beach are met close in: they have to swim the rest
    if (target.kind === 'shore') target.pickup = pickupOffBeach(world.heightAt, party.where(), target.pickup);
    const pickup = target.kind === 'boat' ? position : target.pickup;
    const pier = planPier(ctx);
    world.addDock(pier.x, pier.z, pier.facing);
    const marker = createSearchMarker(pickup, sim.ui.getSetting(RESCUE.SEARCH_SETTING_ID), ctx.rand);
    run = {
      step: STEP.SEARCH,
      target,
      tip,
      landmark,
      position,
      pickup,
      pier,
      marker,
      areaMode: !marker.exact,
      pierTarget: { x: pier.berth.x, y: 0, z: pier.berth.z },
      drift: ctx.rand() * Math.PI * 2,
      windRead: false,
      tookOff: false,
      flownSincePickup: false,
      spotted: false,
      lineFast: false,
      nextCheckS: 0,
      lastLanding: null,
      pickupLanding: null,
      berthedAtS: null,
      steppedOut: false,
      ashoreAtS: null,
      objective: createObjective(ctx),
      party,
      engine: createEngineHold(sim),
      map: null,
      landings: createLandingWatch(sim, onLanding),
      eye: { x: 0, y: 0, z: 0 },
      signal: { x: 0, y: 0, z: 0 },
    };
    run.map = createSearchMap(sim, { home: world.home, landmark, pier: pier.berth, pickup, position, marker, isAboard: () => run.step !== STEP.SEARCH });
    const planned = { id: RESCUE.ID, target, area: plan.area, landmark, pier, marker: { exact: marker.exact, centre: marker.centre, radiusM: marker.radiusM }, tip: describeTip(tip) };
    sim.emit('mission:planned', JSON.parse(JSON.stringify(planned)));
  }

  function moveParty(ctx) {
    if (run.target.kind === 'boat') boatPosition(run.target, run.drift, ctx.time, run.position);
    const wind = windAtParty();
    run.party.update(ctx.time, run.position, wind.x, wind.z);
    followSkiff();
  }

  /** A skiff its crew has rowed off (or the wind has taken) is where the people in it are, not where the drift had it. */
  function followSkiff() {
    if (run.target.kind !== 'boat' || run.party.adrift()) return;
    const people = run.party.where();
    if (!people) return;
    run.position.x = people.x;
    run.position.z = people.z;
  }

  /** The air at the party, for its smoke and flare (shared/air-at.js). */
  function windAtParty() {
    partyAir.x = run.position.x;
    partyAir.y = run.target.y;
    partyAir.z = run.position.z;
    return airAt(sim, partyAir, windOut);
  }

  function lookOut(ctx) {
    if (run.spotted || ctx.time < run.nextCheckS) return;
    run.nextCheckS = ctx.time + RESCUE.SPOT_CHECK_S;
    const plane = ctx.plane;
    run.eye.x = plane.pos.x;
    run.eye.y = plane.pos.y + RESCUE.EYE_HEIGHT_M;
    run.eye.z = plane.pos.z;
    const boat = run.target.kind === 'boat';
    run.signal.x = run.position.x;
    run.signal.y = run.target.y + (boat ? RESCUE.BOAT_SIGHT_HEIGHT_M : RESCUE.SMOKE_SIGHT_HEIGHT_M);
    run.signal.z = run.position.z;
    const range = boat ? RESCUE.SPOT_RANGE_BOAT_M : RESCUE.SPOT_RANGE_SMOKE_M;
    if (!canSpot(ctx.world.heightAt, run.eye, run.signal, range)) return;
    run.spotted = true;
    ctx.toast(boat ? 'Flare in sight! There they are, waving.' : 'Smoke in sight! There they are, waving.');
  }

  /** The navigation target: the marker (the party, or the search circle until close or in sight), then the pier. */
  function showTarget(ctx) {
    if (run.step === STEP.DELIVER || run.step === STEP.ASHORE) {
      run.objective.target(run.pierTarget, PIER_LABEL);
      return;
    }
    const snapped = updateSearchMarker(run.marker, run.pickup, ctx.plane.pos, run.spotted);
    if (snapped && !run.spotted) ctx.toast('Close now: the marker is on them.');
    run.objective.target(run.marker.point, run.marker.label);
  }

  function showObjective(ctx) {
    const plane = ctx.plane;
    // a take-off the core announced, not a float clear of the water for a moment: a task can start in a swell's trough
    if (plane.flying) run.tookOff = true;
    if (plane.flying && run.step === STEP.DELIVER) run.flownSincePickup = true;
    state.step = run.step;
    state.tip = run.tip;
    state.exact = run.marker.exact;
    // found: in sight, or (searching an area) close enough for the marker to have gone onto them
    state.found = run.spotted || (run.areaMode && run.marker.exact);
    state.tookOff = run.tookOff;
    state.onWater = plane.onWater;
    state.nearPickup = distance2d(plane.pos, run.pickup) < RESCUE.PICKUP_RADIUS_M * NEAR_PICKUP_RADII;
    state.stoppedShort = state.nearPickup && plane.onWater && plane.groundSpeed < COMMON.STOPPED_MS && !isInReach(plane);
    state.boarding = run.party.stage();
    state.gapM = gapToPier();
    state.ashore = run.ashoreAtS !== null;
    state.nearPier = distance2d(plane.pos, run.pier.berth) < (plane.onWater ? RESCUE.PIER_BERTH_RADIUS_M * NEAR_PICKUP_RADII : NEAR_PIER_M);
    state.flownSincePickup = run.flownSincePickup;
    state.timeS = ctx.time;
    writeObjective(state, words);
    run.objective.show(words.title, words.text, null);
    showTarget(ctx);
  }

  /** Stopped where the people can get to the aircraft: within a swim, or a short row, of them. */
  function isInReach(plane) {
    const people = run.party.where();
    return Boolean(people) && isStoppedNear(plane, people, RESCUE.BOARD_RANGE_M);
  }

  /** At the pier with nobody able to step out yet: how far the nearest float is from its deck (m); else null. */
  function gapToPier() {
    if (run.step !== STEP.ASHORE) return null;
    const landing = run.party.landing();
    return landing && !landing.ok && !run.party.engineStopped() ? landing.gapM : null;
  }

  function callOff(ctx) {
    const where = run.spotted ? 'You found them, but the boat got there first.' : 'Nobody reached them from the air; a boat crew takes over.';
    ctx.fail(where + ' Follow the marker, land beside them and stop.', [['Time', formatTime(ctx.time)]], 'Search called off');
  }

  /** Looking for them and landing beside them: stopped alongside, they set off for the aircraft. */
  function search(ctx) {
    lookOut(ctx);
    if (isInReach(ctx.plane)) {
      run.spotted = true;
      run.step = STEP.BOARDING;
      run.party.board();
      ctx.toast(run.target.kind === 'boat' ? 'They are rowing over to you.' : 'They are swimming out to you.');
      return true;
    }
    if (ctx.time < RESCUE.TIME_LIMIT_S) return true;
    callOff(ctx);
    return false;
  }

  function boarding(ctx) {
    if (!run.party.boarding() && !run.party.aboard()) {
      // the aircraft drifted off with its engine stopped: they wait for it to come back
      run.step = STEP.SEARCH;
      ctx.toast('You have drifted away from them: taxi back and stop.');
      return true;
    }
    tellOfLine(ctx);
    if (!run.party.aboard()) return true;
    run.step = STEP.DELIVER;
    run.pickupLanding = run.lastLanding;
    run.lastLanding = null;
    ctx.toast('All aboard! Now fly them to the pier.');
    return true;
  }

  /** The skiff's line is on the float: said once each time it is made fast. */
  function tellOfLine(ctx) {
    const fast = run.party.stage() === BOARDING.LINE;
    if (fast && !run.lineFast) ctx.toast('Line made fast to the float: they haul the skiff in.');
    run.lineFast = fast || (run.lineFast && run.party.stage() === BOARDING.CLIMBING);
  }

  function deliver(ctx) {
    if (!isBerthed(ctx.plane, run.pier)) return true;
    run.step = STEP.ASHORE;
    run.berthedAtS = ctx.time;
    run.party.land(run.pier);
    return true;
  }

  function ashore(ctx) {
    if (!run.steppedOut && run.party.engineStopped()) {
      run.steppedOut = true;
      ctx.toast('Alongside. Out they step!');
    }
    if (!run.party.ashore()) return true;
    if (run.ashoreAtS === null) run.ashoreAtS = ctx.time;
    if (ctx.time - run.ashoreAtS < RESCUE.THANKS_S) return true;
    finish(ctx);
    return false;
  }

  const STEPS = { [STEP.SEARCH]: search, [STEP.BOARDING]: boarding, [STEP.DELIVER]: deliver, [STEP.ASHORE]: ashore };

  function finish(ctx) {
    const result = rescueScore(run.berthedAtS, landingsScore(run.pickupLanding, run.lastLanding));
    const record = recordResult(sim, RESCUE.ID, result.score, true);
    const who = run.target.kind === 'boat' ? 'The skiff crew is' : 'The hikers are';
    const text = who + ' safe on the pier.' + (record.isNew ? ' A new personal best.' : '');
    ctx.complete(text, [
      ['Score', result.score + ' / 100'],
      ['Time', formatTime(run.berthedAtS)],
      ['Pick-up landing', formatLanding(run.pickupLanding)],
      ['Pier landing', formatLanding(run.lastLanding)],
      ['Best', record.best + ' / 100'],
    ]);
  }

  function update(ctx) {
    if (!run) return;
    if (!run.windRead) {
      run.tip.wind = windReport(sim);
      run.windRead = true;
    }
    moveParty(ctx);
    run.engine.set(run.party.engineStopped());
    if (STEPS[run.step](ctx)) showObjective(ctx);
  }

  function end() {
    if (!run) return;
    run.engine.release();
    run.landings.dispose();
    run.map.dispose();
    run.party.dispose();
    run = null;
  }

  return {
    id: RESCUE.ID,
    title: 'Search and rescue',
    tag: 'Medium',
    brief: 'A stranded party is waving for help. Follow the marker, land and pick them up, then bring them to the pier.',
    start,
    update,
    end,
  };
}
