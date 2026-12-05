// Short lake (PLAN 1.5): fly to a small lake ringed by rising ground, land, stop at the pickup
// buoy and take a heavy load of drill cores aboard, then get out over the ridge. The lake and
// the load are chosen so the job is tight but always solvable: the load the cautious plan is
// sure gets out (flaps 30, the whole length, the best way out), plus a little more. The pilot's
// tools are the aircraft feature's take-off read-out and its UNLOAD button. Scored on the share
// of the load that made it out.
import { COMMON, SHORTLAKE, UNITS } from '../config.js';
import { compassWord } from '../shared/compass.js';
import { formatDistance, formatTime } from '../shared/format.js';
import { distance2d, headingBetween } from '../shared/geometry.js';
import { uniquePlaceName } from '../shared/names.js';
import { createObjective } from '../shared/objective.js';
import { recordResult } from '../shared/records.js';
import { createAir } from './departure-model.js';
import { buoyPoint, choosePond, isOut, loadSharePercent, loadToOfferKg, planLakes, surveyLakes, windVelocity } from './lake-model.js';
import { createLakeView } from './lake-view.js';

const TITLE = 'Short lake';
const NEAR_BUOY_FACTOR = 4;

/* The terrain never changes, so the lakes around home are surveyed once and kept. */
let survey = null;

function lakesAround(heightAt, home) {
  const fresh = survey && survey.heightAt === heightAt && survey.home.x === home.x && survey.home.z === home.z;
  if (!fresh) survey = { heightAt, home: { x: home.x, z: home.z }, groups: surveyLakes(heightAt, home) };
  return survey.groups;
}

/** The wind to plan the departure in: this flight's, from the wind service while the wind is on. */
function plannedWind(sim) {
  const wind = sim.service('wind');
  if (!wind || !wind.level || wind.level() === 'off') return null;
  return wind.report();
}

/** The air the departures are planned in: the aircraft service's own run estimate, or the default aircraft's. */
function planningAir(sim, aircraft) {
  const runForMass = aircraft
    ? (massKg, headwindMs) => aircraft.estimateRun({ massKg, flapNotch: SHORTLAKE.FLAP_NOTCH, headwindMs })
    : () => SHORTLAKE.FALLBACK_RUN_M;
  return createAir(runForMass, windVelocity(plannedWind(sim), UNITS.KT_PER_MS));
}

/** A job for terrain that offers no lake: the load waits just off home, which is open water. */
function fallbackPond(home) {
  const start = { x: home.x, z: home.z };
  return {
    x: home.x,
    z: home.z,
    open: SHORTLAKE.SPOKES,
    run: { start, heading: home.heading, exitHeading: home.heading, waterM: Infinity },
    sureKg: SHORTLAKE.CARGO_MIN_KG,
    offeredKg: SHORTLAKE.CARGO_MIN_KG,
    decision: false,
  };
}

/** The cargo of this job now aboard (kg). */
function cargoAboardKg(aircraft) {
  if (!aircraft) return 0;
  return aircraft
    .payload()
    .items.filter(item => item.label === SHORTLAKE.CARGO_LABEL)
    .reduce((total, item) => total + item.kg, 0);
}

export function createShortLakeTask(sim) {
  let run = null;

  /** Plans the job on the first update: the wind feature rolls this flight's wind just after start(). */
  function plan(ctx) {
    const world = ctx.world;
    const aircraft = sim.service('aircraft');
    const payload = aircraft ? aircraft.payload() : null;
    const baseMassKg = payload ? payload.massKg : SHORTLAKE.FALLBACK_MASS_KG;
    const groups = lakesAround(world.heightAt, world.home);
    const ponds = planLakes(world.heightAt, groups, baseMassKg, planningAir(sim, aircraft));
    const pond = choosePond(ponds, ctx.rand) || fallbackPond(world.home);
    const limitKg = payload ? Math.min(payload.maxCargoKg, payload.maxTakeoffMassKg - baseMassKg) : 0;
    const offeredKg = aircraft ? loadToOfferKg(pond.offeredKg, limitKg) : 0;
    const name = uniquePlaceName(pond.open === 0 ? 'lake' : 'cove', ctx.rand, []);
    const buoy = buoyPoint(pond);
    const job = { pond, buoy, name, offeredKg, exitWord: compassWord(pond.run.exitHeading) };
    run.job = job;
    run.view = createLakeView(sim, job);
    sim.emit('mission:planned', JSON.parse(JSON.stringify({ id: SHORTLAKE.ID, pond, buoy, name, offeredKg, baseMassKg })));
  }

  function onUnloaded(event) {
    if (!run || !event.byPilot) return;
    run.leftKg += event.kg;
  }

  function start(ctx) {
    run = {
      job: null,
      view: null,
      state: 'inbound',
      stoppedS: 0,
      loadedKg: 0,
      leftKg: 0,
      objective: createObjective(ctx),
      stopUnloaded: sim.on('aircraft:unloaded', onUnloaded),
    };
  }

  function whereWords(ctx) {
    const home = ctx.world.home;
    const pond = run.job.pond;
    return formatDistance(distance2d(home, pond)) + ' ' + compassWord(headingBetween(home, pond)) + ' of home';
  }

  function isAtBuoy(plane) {
    if (!plane.onWater || plane.groundSpeed >= COMMON.STOPPED_MS) return false;
    return distance2d(plane.pos, run.job.buoy) <= SHORTLAKE.PICKUP_RADIUS_M;
  }

  function loadUp(ctx) {
    const aircraft = sim.service('aircraft');
    if (aircraft && run.job.offeredKg > 0) aircraft.load({ kg: run.job.offeredKg, label: SHORTLAKE.CARGO_LABEL });
    run.loadedKg = cargoAboardKg(aircraft);
    run.state = 'loaded';
    const what = run.loadedKg > 0 ? run.loadedKg + ' kg of ' + SHORTLAKE.CARGO_LABEL + ' aboard.' : 'All aboard.';
    ctx.toast(what + ' Check the take-off read-out before you go.');
  }

  function watchLoading(ctx, dt) {
    if (!isAtBuoy(ctx.plane)) {
      run.stoppedS = 0;
      return;
    }
    run.stoppedS += dt;
    if (run.stoppedS >= SHORTLAKE.LOADING_S) loadUp(ctx);
  }

  function inboundText(ctx) {
    const plane = ctx.plane;
    const near = distance2d(plane.pos, run.job.buoy) < SHORTLAKE.PICKUP_RADIUS_M * NEAR_BUOY_FACTOR;
    const load = run.job.offeredKg > 0 ? run.job.offeredKg + ' kg of ' + SHORTLAKE.CARGO_LABEL : 'a survey crew';
    if (near && plane.onWater) return 'Stop at the yellow buoy: ' + load + ' to load.';
    return run.job.name + ', ' + whereWords(ctx) + ': land there and stop at the yellow buoy. ' + load + ' waiting.';
  }

  function loadedText(ctx) {
    const aboardKg = cargoAboardKg(sim.service('aircraft'));
    const load = aboardKg > 0 ? aboardKg + ' kg aboard. ' : '';
    if (!ctx.plane.onWater) return load + 'Climb out of the basin, lowest ground to the ' + run.job.exitWord + '.';
    return load + 'Flaps 30, use the whole lake; the lowest way out is ' + run.job.exitWord + '. Read-out short? UNLOAD leaves crates.';
  }

  function showObjective(ctx) {
    if (run.state === 'inbound') {
      const loading = run.stoppedS > 0 ? Math.min(1, run.stoppedS / SHORTLAKE.LOADING_S) : null;
      run.objective.show(TITLE + (loading ? ' · loading' : ' · fly in'), inboundText(ctx), loading);
      run.objective.target({ x: run.job.buoy.x, y: 0, z: run.job.buoy.z }, run.job.name);
      return;
    }
    const outShare = Math.min(1, distance2d(ctx.plane.pos, run.job.pond) / SHORTLAKE.EXIT_DISTANCE_M);
    run.objective.show(TITLE + ' · get out', loadedText(ctx), ctx.plane.onWater ? null : outShare);
    run.objective.target(null);
  }

  function hasGotOut(ctx) {
    const plane = ctx.plane;
    if (run.state !== 'loaded' || plane.onWater) return false;
    return isOut(run.job.pond, plane.pos, ctx.world.heightAt(plane.pos.x, plane.pos.z));
  }

  function finish(ctx) {
    const outKg = cargoAboardKg(sim.service('aircraft'));
    const offeredKg = run.job.offeredKg;
    if (offeredKg > 0 && outKg <= 0) {
      ctx.fail('You got out, but every crate stayed at ' + run.job.name + '. Lighten the load only as much as the read-out asks.', [['Left behind', run.leftKg + ' kg']], 'Load left behind');
      return;
    }
    const share = offeredKg > 0 ? loadSharePercent(outKg, offeredKg) : 100;
    const record = recordResult(sim, SHORTLAKE.ID, share, true);
    const text = (share === 100 ? 'The whole load is out of ' : 'Out of ') + run.job.name + '.' + (record.isNew ? ' A new personal best.' : '');
    ctx.complete(text, [
      ['Load out', share + '%'],
      ['Carried', outKg + ' of ' + offeredKg + ' kg'],
      ['Left at the lake', run.leftKg + ' kg'],
      ['Time', formatTime(ctx.time)],
      ['Best', record.best + '%'],
    ]);
  }

  function update(ctx, dt) {
    if (!run) return;
    if (!run.job) plan(ctx);
    if (run.state === 'inbound') watchLoading(ctx, dt);
    if (hasGotOut(ctx)) {
      finish(ctx);
      return;
    }
    showObjective(ctx);
    run.view.update(run.state, ctx.time);
  }

  function end() {
    if (!run) return;
    run.stopUnloaded();
    if (run.view) run.view.dispose();
    const aircraft = sim.service('aircraft');
    if (aircraft) aircraft.unload({ label: SHORTLAKE.CARGO_LABEL });
    run = null;
  }

  return {
    id: SHORTLAKE.ID,
    title: TITLE,
    tag: 'Hard',
    brief: 'Land on a small lake in the hills, take a heavy load aboard and get it out over the ridge.',
    start,
    update,
    end,
  };
}
