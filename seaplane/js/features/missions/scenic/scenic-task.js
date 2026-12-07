// Scenic flight (PLAN 1.5): a passenger wants to see three or four sights found in the terrain,
// flown past fairly low, then to land near the start. Scored on smoothness, not speed.
// Wires the pure models (sights-model, comfort-model) to the task runner and the views.
import { COMFORT, COMMON, SCENIC, UNITS } from '../config.js';
import { distance2d } from '../shared/geometry.js';
import { formatLanding, formatTime } from '../shared/format.js';
import { createLandingWatch } from '../shared/landing-watch.js';
import { createObjective } from '../shared/objective.js';
import { recordResult } from '../shared/records.js';
import { createComfortGauge } from './comfort-view.js';
import {
  comfortBreakdown, comfortHint, comfortLevel, comfortMood, comfortScore, createComfort, landComfort, restComfort, samplePlane,
  stepComfort,
} from './comfort-model.js';
import { chooseTour, describeSight, isSightSeen, markerPoint } from './sights-model.js';
import { createTourView } from './tour-view.js';

const TITLE = 'Scenic flight';
const BREAKDOWN_SHOWN = 3;
const WIDGET_ID = 'mission-comfort';

/** The start buoy: to the right of the aircraft as it starts at home, and ahead of it (heading 0 = north, -z). */
function homeBuoy(world) {
  const home = world.home, sin = Math.sin(home.heading || 0), cos = Math.cos(home.heading || 0);
  const right = SCENIC.HOME_BUOY_RIGHT_M, ahead = SCENIC.HOME_BUOY_AHEAD_M;
  return { x: home.x + sin * ahead + cos * right, z: home.z - cos * ahead + sin * right };
}

function viewCeilingFt(sight) {
  return Math.round((Math.max(0, sight.y) + SCENIC.VIEW_MAX_ABOVE_M) * UNITS.FT_PER_M / 100) * 100;
}

/** Golden hour while the passenger is aboard, when the atmosphere feature is there. */
function setGoldenHour(sim, on) {
  const atmosphere = sim.service('atmosphere');
  if (!atmosphere) return;
  if (on && atmosphere.override) atmosphere.override({ time: SCENIC.GOLDEN_HOUR_H });
  if (!on && atmosphere.clearOverride) atmosphere.clearOverride();
}

/** Where the HUD's target marker points for a sight: the floating marker over it. */
function markerTarget(sight) {
  return markerPoint(sight, SCENIC);
}

/** The landmarks around home as sights, when the landmarks feature is there: a tour shows up to two of them. */
function landmarkSights(sim, home) {
  const landmarks = sim.service('landmarks');
  return landmarks ? landmarks.sights(home.x, home.z, SCENIC.LANDMARK_MAX_M) : [];
}

export function createScenicTask(sim) {
  let run = null; // everything about the flight in progress; null between flights

  function onLanding(landing) {
    if (!run || landing.crashed) return;
    const cost = landComfort(run.comfort, landing.score);
    run.landed = true;
    run.lastLanding = landing;
    if (cost >= 1) sim.ui.toast('Bump! The passenger winces (-' + Math.round(cost) + ')');
  }

  function start(ctx) {
    const world = ctx.world;
    const tour = chooseTour(world.heightAt, world.home, ctx.rand, SCENIC, landmarkSights(sim, world.home));
    const home = homeBuoy(world);
    world.addBuoy(home.x, home.z, 'yellow', 1.4);
    const gauge = createComfortGauge();
    run = {
      tour,
      home,
      seen: tour.map(() => false),
      seenCount: 0,
      nextIndex: 0,
      targets: tour.map(markerTarget),
      comfort: createComfort(COMFORT),
      sample: { g: 1, bank: 0, vs: 0, rollRate: 0, pitchRate: 0, stall: false },
      landed: false,
      lastLanding: null,
      takeoffTime: null,
      objective: createObjective(ctx),
      view: createTourView(sim, tour),
      gauge,
      widget: sim.ui.addHudWidget({ id: WIDGET_ID, slot: 'left', element: gauge.element }),
      landings: createLandingWatch(sim, onLanding),
    };
    setGoldenHour(sim, true);
    sim.emit('mission:planned', { id: SCENIC.ID, home, sights: tour.map(sight => Object.assign({}, sight)) });
  }

  function firstUnseen() {
    return run.seen.indexOf(false);
  }

  function lookAround(ctx) {
    const plane = ctx.plane;
    if (plane.onWater) return;
    for (let index = 0; index < run.tour.length; index++) {
      const sight = run.tour[index];
      if (run.seen[index] || !isSightSeen(sight, plane.pos, SCENIC)) continue;
      run.seen[index] = true;
      run.seenCount++;
      ctx.toast('✓ ' + sight.name + ': the passenger loved it');
    }
    run.nextIndex = firstUnseen();
  }

  function feelFlight(ctx, dt) {
    const plane = ctx.plane;
    if (!plane.onWater) run.landed = false;
    const airborne = !plane.onWater && plane.airTime > COMFORT.AIRBORNE_GRACE_S;
    if (airborne) stepComfort(run.comfort, samplePlane(plane, run.sample), dt);
    else restComfort(run.comfort);
    if (run.takeoffTime === null && airborne) run.takeoffTime = ctx.time;
  }

  function showGauge() {
    const score = comfortScore(run.comfort);
    run.gauge.show(score, comfortMood(score), comfortLevel(score), comfortHint(run.comfort));
  }

  function stepTitle() {
    return TITLE + ' · ' + run.seenCount + '/' + run.tour.length;
  }

  function showObjective(ctx) {
    const plane = ctx.plane;
    const total = run.tour.length;
    const progress = run.seenCount / (total + 1);
    if (run.nextIndex >= 0) {
      const sight = run.tour[run.nextIndex];
      const how = 'Fly past within ' + SCENIC.VIEW_RADIUS_M + ' m, below ' + viewCeilingFt(sight) + ' ft. Turn gently.';
      const text = plane.onWater && run.takeoffTime === null
        ? 'Take off gently: your passenger wants to see ' + total + ' sights. First: ' + describeSight(sight) + '.'
        : 'Show them ' + describeSight(sight) + '. ' + how;
      run.objective.show(stepTitle(), text, progress);
      run.objective.target(run.targets[run.nextIndex], sight.name);
      return;
    }
    const text = plane.onWater ? 'Taxi to the yellow buoy and stop.' : 'Bring them home: land gently near the yellow buoy and stop.';
    run.objective.show(TITLE + ' · home', text, total / (total + 1));
    run.objective.target(run.home, 'Home buoy');
  }

  function isHomeAndStopped(plane) {
    if (run.nextIndex >= 0 || !run.landed) return false;
    if (!plane.onWater || plane.groundSpeed >= COMMON.STOPPED_MS) return false;
    return distance2d(plane.pos, run.home) <= SCENIC.HOME_RADIUS_M;
  }

  function resultStats(ctx, score, record) {
    const flightS = ctx.time - (run.takeoffTime || 0);
    const stats = [['Comfort', Math.round(score) + ' / 100'], ['Passenger', comfortMood(score)]];
    for (const [label, points] of comfortBreakdown(run.comfort).slice(0, BREAKDOWN_SHOWN)) stats.push([label, '−' + points]);
    stats.push(['Landing', formatLanding(run.lastLanding)]);
    stats.push(['Flight time', formatTime(flightS)]);
    stats.push(['Best', Math.round(record.best) + ' / 100']);
    return stats;
  }

  function verdict(score, isNew) {
    const praise = score >= COMFORT.MOODS[0][0] ? 'Not a drop of coffee spilled. ' : 'Your passenger is back on the water. ';
    return praise + (isNew ? 'A new personal best for the smoothest tour.' : 'The smoother the ride, the higher the score.');
  }

  function finish(ctx) {
    const score = Math.round(comfortScore(run.comfort));
    const record = recordResult(sim, SCENIC.ID, score, true);
    ctx.complete(verdict(score, record.isNew), resultStats(ctx, score, record));
  }

  function update(ctx, dt) {
    if (!run) return;
    feelFlight(ctx, dt);
    lookAround(ctx);
    run.view.update(run.seen, run.nextIndex, ctx.time);
    showGauge();
    if (comfortScore(run.comfort) <= 0) {
      ctx.fail('Your passenger has had enough and wants to go home by boat. Gentle turns, gentle climbs, gentle hands.', [], 'Passenger airsick');
      return;
    }
    if (isHomeAndStopped(ctx.plane)) {
      finish(ctx);
      return;
    }
    showObjective(ctx);
  }

  function end() {
    if (!run) return;
    run.landings.dispose();
    run.view.dispose();
    run.widget.remove();
    setGoldenHour(sim, false);
    run = null;
  }

  return {
    id: SCENIC.ID,
    title: TITLE,
    tag: 'Easy',
    brief: 'Show a passenger the sights, low and gently, and land them home. Smoothness scores, not speed.',
    start,
    update,
    end,
  };
}
