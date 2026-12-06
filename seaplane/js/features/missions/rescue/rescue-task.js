// Search and rescue (PLAN 1.5): a vague tip in words, a stranded party with a signal fire on a
// shore (or a skiff adrift with a flare) somewhere in the area it names, no marker until they are
// in sight. Find them, land nearby, taxi up and stop. Scored on time and the landing.
import { COMMON, RESCUE } from '../config.js';
import { distance2d } from '../shared/geometry.js';
import { formatLanding, formatTime } from '../shared/format.js';
import { createLandingWatch } from '../shared/landing-watch.js';
import { uniquePlaceName } from '../shared/names.js';
import { createObjective } from '../shared/objective.js';
import { recordResult } from '../shared/records.js';
import { createPartyView, createSearchMap } from './party-view.js';
import { boatPosition, canSpot, planRescue, rescueScore } from './search-model.js';
import { describeTip, shortTip } from './tip-model.js';

const TITLE = 'Search and rescue';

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

export function createRescueTask(sim) {
  let run = null;
  const windOut = { x: 0, y: 0, z: 0 };
  const partyAir = { x: 0, y: 0, z: 0 };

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
    run = {
      target,
      tip,
      landmark,
      position,
      pickup: target.kind === 'boat' ? position : target.pickup,
      drift: ctx.rand() * Math.PI * 2,
      windRead: false,
      tookOff: false,
      spotted: false,
      spottedAt: null,
      nextCheckS: 0,
      lastLanding: null,
      objective: createObjective(ctx),
      party: createPartyView(sim, target),
      map: null,
      landings: createLandingWatch(sim, onLanding),
      eye: { x: 0, y: 0, z: 0 },
      signal: { x: 0, y: 0, z: 0 },
    };
    run.map = createSearchMap(sim, { home: world.home, landmark, pickup: run.pickup, position });
    sim.emit('mission:planned', JSON.parse(JSON.stringify({ id: RESCUE.ID, target, area: plan.area, landmark, tip: describeTip(tip) })));
  }

  function moveParty(ctx) {
    if (run.target.kind === 'boat') boatPosition(run.target, run.drift, ctx.time, run.position);
    const wind = windAtParty();
    run.party.update(ctx.time, run.position, wind.x, wind.z);
  }

  /**
   * The air at the party, for its smoke and flare. Through the wind service's sampleAt: sim.env.wind is the
   * sampler for the aircraft alone, and calling it at another place resets its terrain tracker every frame.
   */
  function windAtParty() {
    const wind = sim.service('wind');
    if (!wind || !wind.sampleAt) {
      windOut.x = 0;
      windOut.y = 0;
      windOut.z = 0;
      return windOut;
    }
    partyAir.x = run.position.x;
    partyAir.y = run.target.y;
    partyAir.z = run.position.z;
    return wind.sampleAt(partyAir, windOut);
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
    run.spottedAt = ctx.time;
    run.map.reveal();
    ctx.toast(boat ? 'Flare in sight! There they are.' : 'Smoke in sight! There they are.');
  }

  function timeLeftWords(ctx) {
    const left = RESCUE.TIME_LIMIT_S - ctx.time;
    return left <= RESCUE.TIME_WARNING_S ? ' ' + formatTime(left) + ' left.' : '';
  }

  function showObjective(ctx) {
    const plane = ctx.plane;
    // a take-off the core announced, not a float clear of the water for a moment: a task can start in a swell's trough
    if (plane.flying) run.tookOff = true;
    if (!run.spotted && !run.tookOff) {
      run.objective.show(TITLE + ' · the tip', describeTip(run.tip) + ' Take off and search.', null);
      return;
    }
    if (!run.spotted) {
      const what = run.target.kind === 'boat' ? 'a skiff and its flare' : 'smoke';
      run.objective.show(TITLE + ' · search', 'Look for ' + what + ': ' + shortTip(run.tip) + '.' + timeLeftWords(ctx), null);
      run.objective.target(null);
      return;
    }
    const near = distance2d(plane.pos, run.pickup) < RESCUE.PICKUP_RADIUS_M * 4;
    const text = !plane.onWater
      ? 'In sight! Land on the water near them.'
      : near ? 'Taxi slowly up to them and stop.' : 'Taxi to them and stop alongside.';
    run.objective.show(TITLE + ' · pick up', text + timeLeftWords(ctx), null);
    run.objective.target({ x: run.pickup.x, y: 0, z: run.pickup.z }, 'Rescue');
  }

  function isPickedUp(plane) {
    if (!run.spotted || !plane.onWater || plane.groundSpeed >= COMMON.STOPPED_MS) return false;
    return distance2d(plane.pos, run.pickup) <= RESCUE.PICKUP_RADIUS_M;
  }

  function finish(ctx) {
    const landingScore = run.lastLanding ? run.lastLanding.score : 0;
    const result = rescueScore(ctx.time, landingScore);
    const record = recordResult(sim, RESCUE.ID, result.score, true);
    const who = run.target.kind === 'boat' ? 'The skiff crew is' : 'The hikers are';
    const text = who + ' aboard and warming up.' + (record.isNew ? ' A new personal best.' : '');
    ctx.complete(text, [
      ['Score', result.score + ' / 100'],
      ['Time', formatTime(ctx.time)],
      ['Landing', formatLanding(run.lastLanding)],
      ['Spotted after', formatTime(run.spottedAt)],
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
    lookOut(ctx);
    if (isPickedUp(ctx.plane)) {
      finish(ctx);
      return;
    }
    if (ctx.time >= RESCUE.TIME_LIMIT_S) {
      const where = run.spotted ? 'You found them, but the boat got there first.' : 'Nobody found them from the air; a boat crew takes over.';
      ctx.fail(where + ' Read the tip, fly the sector and look for the smoke.', [['Time', formatTime(ctx.time)]], 'Search called off');
      return;
    }
    showObjective(ctx);
  }

  function end() {
    if (!run) return;
    run.landings.dispose();
    run.map.dispose();
    run.party.dispose();
    run = null;
  }

  return {
    id: RESCUE.ID,
    title: TITLE,
    tag: 'Medium',
    brief: 'Smoke reported somewhere out there. Find the stranded party from a vague tip, land and pick them up.',
    start,
    update,
    end,
  };
}
