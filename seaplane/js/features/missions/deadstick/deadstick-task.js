// Dead stick (PLAN 1.5): cruising over mixed terrain, the engine quits. Glide to water and land
// without power. The set-up is checked by a pure glide-range model (glide-model.js): landable
// water is always within reach of a competent pilot. Scored on the landing and the water chosen.
// The engine is restarted whenever the task ends: completed, failed or abandoned.
import { COMMON, DEADSTICK, UNITS } from '../config.js';
import { compassWord } from '../shared/compass.js';
import { failEngine, restoreEngine } from '../shared/engine.js';
import { distance2d, headingBetween } from '../shared/geometry.js';
import { formatDistance, formatLanding } from '../shared/format.js';
import { createLandingWatch } from '../shared/landing-watch.js';
import { createObjective } from '../shared/objective.js';
import { recordResult } from '../shared/records.js';
import { createSafeWaterLayer } from './deadstick-view.js';
import { deadStickScore, fallbackSetup, planDeadStick, waterRoomM } from './glide-model.js';

const TITLE = 'Dead stick';
const ENGINE_REASON = 'failure';
const GOOD_SCORE = 80;

export function createDeadStickTask(sim) {
  let run = null;

  function onLanding(landing) {
    if (!run || landing.crashed || run.landing) return;
    run.landing = landing;
    run.phase = 'rollout';
  }

  function start(ctx) {
    const world = ctx.world;
    const setup = planDeadStick(world.heightAt, world.home, ctx.rand) || fallbackSetup(world.home);
    const s = setup.start;
    ctx.placeAirborne({ x: s.x, y: s.y, z: s.z }, s.heading, DEADSTICK.CRUISE_SPEED_MS);
    ctx.setThrottle(DEADSTICK.CRUISE_THROTTLE);
    world.addBuoy(setup.safe.x, setup.safe.z, 'yellow', 1.4);
    run = {
      setup,
      phase: 'cruise',
      engineFailed: false,
      failure: null,
      landing: null,
      objective: createObjective(ctx),
      layer: createSafeWaterLayer(sim, setup.safe),
      landings: createLandingWatch(sim, onLanding),
    };
    sim.emit('mission:planned', JSON.parse(JSON.stringify({ id: DEADSTICK.ID, ...setup })));
  }

  function quitEngine(ctx) {
    failEngine(sim, ENGINE_REASON);
    run.engineFailed = true;
    run.phase = 'glide';
    run.failure = { x: ctx.plane.pos.x, z: ctx.plane.pos.z, time: ctx.time };
    run.layer.show(true);
    run.objective.target({ x: run.setup.safe.x, y: 0, z: run.setup.safe.z }, 'Safe water');
  }

  function heightAboveWaterM(plane) {
    return plane.pos.y - UNITS.FLOAT_DEPTH_M;
  }

  function safeWaterWords(plane) {
    const safe = run.setup.safe;
    const bearing = headingBetween(plane.pos, safe);
    return formatDistance(distance2d(plane.pos, safe)) + ' ' + compassWord(bearing);
  }

  function showObjective(ctx) {
    const plane = ctx.plane;
    if (run.phase === 'cruise') {
      run.objective.show(TITLE + ' · cruise', 'Ferry flight at cruise power. Keep an eye out for open water as you go.', null);
      return;
    }
    if (run.phase === 'rollout') {
      run.objective.show(TITLE + ' · down', 'On the water. Let her run out and come to a stop.', null);
      return;
    }
    const low = heightAboveWaterM(plane) < DEADSTICK.FINAL_HEIGHT_M;
    const text = low
      ? 'Line up on open water. Flaps 30 late, hold 60 kt, flare gently over the water.'
      : 'Engine out! Glide at ' + DEADSTICK.BEST_GLIDE_KT + ' kt, flaps up. Safe water ' + safeWaterWords(plane) + ', or pick your own.';
    run.objective.show(TITLE + ' · engine out', text, null);
  }

  function resultStats(result, room, record) {
    const glidedM = run.failure ? distance2d(run.failure, run.landing) : 0;
    return [
      ['Score', result.score + ' / 100'],
      ['Landing', formatLanding(run.landing)],
      ['Water', room >= DEADSTICK.ROOM_FULL_M ? 'Open' : Math.round(room) + ' m of room'],
      ['Glided', formatDistance(glidedM)],
      ['Best', record.best + ' / 100'],
    ];
  }

  function verdict(result, isNew) {
    const main = result.score >= GOOD_SCORE
      ? 'Down safe on open water without a sound from the engine.'
      : 'Everyone walks away. The landing and the water you chose decide the score.';
    return main + (isNew ? ' A new personal best.' : '');
  }

  function finish(ctx) {
    const world = ctx.world;
    const room = waterRoomM(world.heightAt, run.landing.x, run.landing.z);
    const result = deadStickScore(run.landing.score, room);
    const record = recordResult(sim, DEADSTICK.ID, result.score, true);
    ctx.complete(verdict(result, record.isNew), resultStats(result, room, record));
  }

  function update(ctx) {
    if (!run) return;
    const plane = ctx.plane;
    if (run.phase === 'cruise' && ctx.time >= run.setup.delayS) quitEngine(ctx);
    if (run.phase === 'rollout' && plane.onWater && plane.groundSpeed < COMMON.STOPPED_MS) {
      finish(ctx);
      return;
    }
    showObjective(ctx);
  }

  function end() {
    if (!run) return;
    if (run.engineFailed) restoreEngine(sim);
    run.landings.dispose();
    run.layer.dispose();
    run = null;
  }

  return {
    id: DEADSTICK.ID,
    title: TITLE,
    tag: 'Hard',
    brief: 'The engine quits in cruise over the hills. Glide to open water and land without power.',
    start,
    update,
    end,
  };
}
