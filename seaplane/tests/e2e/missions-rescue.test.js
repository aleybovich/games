// Search and rescue in the browser: a tip in words and a marker on the party from the start (or, with the menu
// setting Rescue search on Area, on a search circle that snaps onto them close by), people who wave, wade and swim
// out (or row over) to the aircraft once it has stopped for them and climb aboard, get out at the pier where the
// aircraft lies and walk up it, the whole flow to the end (land, taxi, stop; fly to the pier, lay a float against
// it), a firm landing scoring lower, and the search called off after the time limit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { RESCUE } from '../../js/features/missions/config.js';

const ID = 'rescue';
/** Seeds (other than 6) whose rescue is flown to the end: piers on different shores round home, facing every way. */
const PIER_SEEDS = (process.env.RSEEDS || '1,11,13,14').split(',').map(Number);
let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

async function startRescue(seed) {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    window.__plan = null;
    window.__stopPlan && window.__stopPlan();
    window.__stopPlan = sim.on('mission:planned', plan => {
      window.__plan = plan;
    });
  });
  await game.startTask(ID, { seed });
  return game.evaluate(() => window.__plan);
}

const hud = () => game.evaluate(async () => {
  const sim = window.SeaplaneSim;
  await sim.debug.renderFrames(4); // the HUD's target read-out is drawn with the frame, 15 times a second at most
  const target = sim.map.target();
  return {
    title: document.getElementById('obj-t').textContent,
    text: document.getElementById('obj-s').textContent,
    target: !document.getElementById('h-brg').hidden,
    marker: target ? { x: target.x, z: target.z, label: target.label, owner: target.owner } : null,
  };
});

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Page side: where the people to be seen are: [{ x, y, z }] (the figures carry the name 'rescue-person'). */
function peopleShown() {
  /* global scene */
  const shown = [];
  scene.traverse(object => {
    if (object.name !== 'rescue-person') return;
    for (let o = object; o; o = o.parent) if (!o.visible) return;
    const at = object.getWorldPosition(new THREE.Vector3());
    shown.push({ x: at.x, y: at.y, z: at.z, meshes: countMeshes(object) });
  });
  function countMeshes(object) {
    let count = 0;
    object.traverse(o => {
      if (o.isMesh) count++;
    });
    return count;
  }
  return shown;
}

/** Page side: chooses a value of the Rescue search setting in the menu. */
function clickSearch(value) {
  const row = document.querySelector('#settings [data-setting="rescueSearch"]');
  const labels = [...row.querySelectorAll('.seg button')].map(button => button.textContent.trim());
  row.querySelectorAll('.seg button')[{ marker: 0, area: 1 }[value]].click();
  return { label: row.textContent, labels, value: window.SeaplaneSim.ui.getSetting('rescueSearch') };
}

/**
 * Page side: puts the aircraft `distanceM` from the party out over its water (the way the
 * pickup lies from the camp), `heightM` up, looking at it, for a second.
 */
function lookFrom([target, distanceM, heightM]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const out = target.seaward;
  const x = target.x + Math.sin(out) * distanceM;
  const z = target.z - Math.cos(out) * distanceM;
  sim.debug.reset({ x, z, headingDeg: out / D2R + 180, y: heightM, speed: 40 });
  sim.debug.advance(1);
}

/**
 * Page side: lands along `landing` { x, z, heading } ('gentle' flares, 'firm' does not), then taxis to `goal`
 * { x, z } and stops within stopM of it. Returns { mode, stopped } (stopped: at rest within radiusM of the goal).
 */
function landAndTaxi([landing, goal, style, stopM, radiusM]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  sim.debug.reset({ x: landing.x, z: landing.z, headingDeg: landing.heading / D2R, y: 30, speed: 34 });
  sim.debug.setPilot((dt, plane) => {
    if (!plane.onWater) {
      const height = plane.pos.y - 2.2;
      const attitude = style === 'firm' ? -1 * D2R : (height < 6 ? 5 : 0) * D2R;
      return { pitch: clamp((attitude - plane.pitch) * 3, 0.5), roll: clamp(-plane.bank, 0.4), yaw: 0, throttle: 0, flaps: 2 };
    }
    const dx = goal.x - plane.pos.x;
    const dz = goal.z - plane.pos.z;
    const away = Math.hypot(dx, dz);
    const off = ((Math.atan2(dx, -dz) / D2R - plane.heading + 540) % 360) - 180;
    const slow = plane.groundSpeed < 6;
    const turning = Math.abs(off) > 40;
    const cruise = away > 120 ? 0.25 : 0.12;
    const throttle = !slow || away < stopM ? 0 : turning ? 0.06 : cruise;
    return { pitch: 0, roll: 0, yaw: slow ? clamp(off * 0.04, 0.6) : 0, throttle, flaps: 0 };
  });
  const atRest = () => {
    const plane = sim.plane;
    return plane.onWater && plane.groundSpeed < 1.5 && Math.hypot(goal.x - plane.pos.x, goal.z - plane.pos.z) < radiusM;
  };
  for (let t = 0; t < 240 && sim.mode() === 'fly' && !atRest(); t += 0.5) sim.debug.advance(0.5);
  const stopped = atRest();
  sim.debug.setPilot(null);
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  return { mode: sim.mode(), stopped };
}

/** The pickup: lands on the party's landing water and stops at the marker, a short swim (or row) from them. */
function landAtParty(target, style) {
  return game.evaluate(landAndTaxi, [target.landing, target.pickup, style, 18, RESCUE.BOARD_RANGE_M - 12]);
}

/**
 * Page side: the last of the way in to the berth, at a walking pace, along the line the mission advertises: through
 * its berth point at its heading (berth: { x, z, headingDeg }). Steers back onto the line when off it and lets the
 * aircraft run on at idle past the point; stops when the mission stops the engine (a float lies against the deck).
 * Brings it in again should the people find the deck out of reach and the engine be given back.
 */
function alongsideBerth([berth, maxS]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
  const h = berth.headingDeg * D2R;
  const dir = { x: Math.sin(h), z: -Math.cos(h) };
  const right = { x: Math.cos(h), z: Math.sin(h) };
  let stoppedFor = 0;
  sim.debug.setPilot((dt, plane) => {
    const dx = plane.pos.x - berth.x, dz = plane.pos.z - berth.z;
    const along = dx * dir.x + dz * dir.z;
    const cross = dx * right.x + dz * right.z;
    const wanted = berth.headingDeg + clamp(-cross * 10, along < -15 ? 40 : 15);
    const off = ((wanted - plane.heading + 540) % 360) - 180;
    const pace = along < -30 ? 2.5 : along < 0 ? 1.2 : 0;
    return { pitch: 0, roll: 0, yaw: clamp(off * 0.06, 0.8), throttle: plane.groundSpeed < pace ? 0.12 : 0, flaps: 0 };
  });
  for (let t = 0; t < maxS && sim.mode() === 'fly'; t += 0.25) {
    sim.debug.advance(0.25);
    stoppedFor = sim.aircraft.engine.running ? 0 : stoppedFor + 0.25;
    if (stoppedFor >= 1) break;
  }
  sim.debug.setPilot(null);
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  return { mode: sim.mode(), stopped: !sim.aircraft.engine.running };
}

/**
 * The pier: lands on the open water 520 m out along the berth line the mission advertises (its berth point and
 * heading: along the pier, toward the shore), taxis to 60 m short of the berth, then comes alongside at a walking
 * pace until a float lies against the deck: the engine is stopped for the people to get out.
 */
async function landAtPier(pier, style) {
  const berth = pier.berth;
  const h = berth.headingDeg * Math.PI / 180;
  const dir = { x: Math.sin(h), z: -Math.cos(h) };
  const landing = { x: berth.x - dir.x * 520, z: berth.z - dir.z * 520, heading: h };
  const short = { x: berth.x - dir.x * 60, z: berth.z - dir.z * 60 };
  const taxi = await game.evaluate(landAndTaxi, [landing, short, style, 8, 30]);
  if (taxi.mode !== 'fly' || !taxi.stopped) return taxi;
  return game.evaluate(alongsideBerth, [berth, 150]);
}

/** Advances until the page-side check passes (or `seconds` have gone by); returns whether it passed. */
async function advanceUntil(check, seconds, arg) {
  for (let t = 0; t < seconds; t += 0.5) {
    if (await game.evaluate(check, arg)) return true;
    await game.advance(0.5);
  }
  return game.evaluate(check, arg);
}

const targetIs = label => (window.SeaplaneSim.map.target() || {}).label === label;

function resultScreen() {
  return game.evaluate(() => ({
    hidden: document.getElementById('result').hidden,
    title: document.getElementById('r-title').textContent,
    text: document.getElementById('r-text').textContent,
    stats: [...document.querySelectorAll('#r-stats > div')].map(div => div.textContent),
  }));
}

const scoreOf = result => Number(/Score(\d+)/.exec(result.stats.find(s => s.startsWith('Score')))[1]);

test('search and rescue starts at several seeds with a tip in words and a marker on the party', async () => {
  for (const seed of [1, 2, 3, 4]) {
    const plan = await startRescue(seed);
    await game.advance(0.1);
    assert.match(plan.tip, /(Smoke|skiff).* (of home|of \w+ \w+), .*km/, plan.tip);
    assert.equal(plan.marker.exact, true, 'the default: the marker is on the party');
    const start = await hud();
    assert.match(start.text, /reported.*follow the marker/);
    assert.equal(start.target, true, 'the heading box shows the target from the start');
    assert.equal(start.marker.label, 'Rescue');
    assert.equal(start.marker.owner, 'task');
    assert.ok(distance(start.marker, plan.target.pickup) <= RESCUE.MARKER_STEP_M, 'the marker is on the pickup');
    await game.advance(20);
    const later = await hud();
    assert.equal(later.target, true, 'and it stays');
    assert.ok(distance(later.marker, plan.target.pickup) <= RESCUE.BOAT_DRIFT_MAX_M + RESCUE.MARKER_STEP_M, 'on them (a skiff drifts)');
    assert.equal((await game.snapshot()).mode, 'fly');
  }
  game.assertNoErrors();
});

test('Rescue search is a menu setting, Marker by default; Area shows a search circle that snaps onto the party', async () => {
  const row = await game.evaluate(() => {
    const el = document.querySelector('#settings [data-setting="rescueSearch"]');
    return { text: el.textContent, value: window.SeaplaneSim.ui.getSetting('rescueSearch') };
  });
  assert.match(row.text, /Rescue search.*Marker.*Area/);
  assert.equal(row.value, 'marker', 'the easy, clear version is the default');
  assert.equal((await game.evaluate(clickSearch, 'area')).value, 'area');
  try {
    for (const seed of [5, 6]) {
      const plan = await startRescue(seed);
      await game.advance(0.1);
      assert.equal(plan.marker.exact, false);
      const pickup = plan.target.pickup;
      const offM = distance(plan.marker.centre, pickup);
      assert.ok(offM <= plan.marker.radiusM * RESCUE.AREA_OFFSET_SHARE + 1, 'the party is inside the circle: ' + offM);
      const start = await hud();
      assert.equal(start.target, true, 'there is always somewhere to fly to');
      assert.equal(start.marker.label, 'Search area');
      assert.ok(distance(start.marker, plan.marker.centre) < 1, 'the middle of the circle');
      assert.match(start.text, /reported.*search area/);
      // still far away, too far to make them out: the circle stays
      await game.evaluate(lookFrom, [plan.target, RESCUE.SNAP_RANGE_M + 2200, 400]);
      assert.equal((await hud()).marker.label, 'Search area');
      // close: the marker goes onto them
      await game.evaluate(lookFrom, [plan.target, RESCUE.SNAP_RANGE_M - 300, 300]);
      const close = await hud();
      assert.equal(close.marker.label, 'Rescue');
      assert.ok(distance(close.marker, pickup) <= RESCUE.BOAT_DRIFT_MAX_M + RESCUE.MARKER_STEP_M);
      assert.match(close.title, /pick up/);
    }
  } finally {
    await game.evaluate(clickSearch, 'marker');
  }
  game.assertNoErrors();
});

test('the tip gives this flight\'s wind, rolled after the mission starts', async () => {
  const clickWind = value => {
    const row = document.querySelector('#settings [data-setting="wind"]');
    const index = { off: 0, easy: 1, real: 2 }[value];
    row.querySelectorAll('.seg button')[index].click();
  };
  await game.evaluate(clickWind, 'real');
  try {
    for (const seed of [11, 12, 13]) {
      await startRescue(seed);
      await game.advance(0.1);
      const flight = await game.evaluate(() => {
        const report = window.SeaplaneSim.service('wind').report();
        return { report, text: document.getElementById('obj-s').textContent };
      });
      const words = flight.report.calm || flight.report.speedKt < 3 ? /calm/ : new RegExp('at ' + Math.round(flight.report.speedKt) + ' kt');
      assert.match(flight.text, words, JSON.stringify(flight));
    }
  } finally {
    await game.evaluate(clickWind, 'off');
  }
  game.assertNoErrors();
});

test('the party\'s smoke reads the wind through the wind service, not the aircraft\'s sampler', async () => {
  const clickWind = value => {
    const row = document.querySelector('#settings [data-setting="wind"]');
    row.querySelectorAll('.seg button')[{ off: 0, real: 2 }[value]].click();
  };
  await game.evaluate(clickWind, 'real');
  try {
    await startRescue(11);
    await game.advance(0.1);
    // sim.env.wind is the aircraft's sampler (it tracks the terrain along the flight): only physics may call it
    const calls = await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      const sampler = sim.env.wind;
      let count = 0;
      sim.env.wind = (x, y, z, t, out) => {
        count++;
        return sampler(x, y, z, t, out);
      };
      sim.debug.advance(1);
      sim.env.wind = sampler;
      return { count, steps: Math.round(1 / sim.debug.stepSeconds) };
    });
    assert.equal(calls.count, calls.steps, JSON.stringify(calls));
  } finally {
    await game.evaluate(clickWind, 'off');
  }
  game.assertNoErrors();
});

test('the party is in sight only close by with a clear line of sight; the marker is there either way', async () => {
  const plan = await startRescue(5);
  await game.evaluate(lookFrom, [plan.target, 3500, 400]);
  const far = await hud();
  assert.equal(far.target, true);
  assert.match(far.title, /fly out/, 'too far to see them');
  assert.match(far.text, /Follow the marker/);
  await game.evaluate(lookFrom, [plan.target, 900, 300]);
  const seen = await hud();
  assert.equal(seen.target, true);
  assert.match(seen.title, /pick up/, 'in sight');
  game.assertNoErrors();
});

test('the people wave where the party is, feet on the ground, and are not drawn from far away', async () => {
  for (const [seed, kind, count] of [[6, 'shore', RESCUE.PEOPLE_SHORE], [2, 'boat', RESCUE.PEOPLE_BOAT]]) {
    const plan = await startRescue(seed);
    assert.equal(plan.target.kind, kind);
    await game.advance(0.5);
    assert.equal((await game.evaluate(peopleShown)).length, 0, 'kilometres away: not drawn');
    await game.evaluate(lookFrom, [plan.target, 900, 200]);
    const waving = await game.evaluate(peopleShown);
    assert.equal(waving.length, count, kind + ': ' + count + ' people');
    for (const person of waving) {
      assert.ok(distance(person, plan.target.pickup) < RESCUE.CAMP_WATER_MAX_M + RESCUE.PICKUP_PAST_SHORE_M + RESCUE.BOAT_DRIFT_MAX_M, 'by the pickup');
      if (kind === 'shore') assert.ok(distance(person, plan.target.pickup) <= RESCUE.BOARD_RANGE_M - 15, 'a short swim from the marker');
      assert.ok(person.y > -0.6 && person.y < 2, 'on the beach or in the skiff: ' + person.y);
      assert.equal(person.meshes, 13, 'pelvis, chest, head, two two-part arms, two legs of thigh, shin and foot');
    }
    // how far the hips of one of them move up and down over two seconds: a jump would show, a wave does not
    const hipSpan = () => game.evaluate(() => {
      /* global scene */
      const sim = window.SeaplaneSim;
      let figure = null;
      scene.traverse(object => {
        if (object.name === 'rescue-person' && !figure) figure = object;
      });
      let low = Infinity;
      let high = -Infinity;
      for (let i = 0; i < 120; i++) {
        sim.debug.advance(1 / 60);
        const y = figure.children[0].position.y;
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
      return high - low;
    });
    const waveSpan = await hipSpan();
    assert.ok(waveSpan < 0.1, 'waving: feet on the ground, ' + waveSpan);
    await game.evaluate(([target]) => {
      // on water known to be clear, 150 m off: the taxi line from the landing water, or (the landing water is
      // where a skiff floats) 150 m along its landing lane
      const sim = window.SeaplaneSim;
      const dx = target.landing.x - target.pickup.x;
      const dz = target.landing.z - target.pickup.z;
      const length = Math.hypot(dx, dz);
      const at = length >= 150
        ? { x: target.pickup.x + dx / length * 150, z: target.pickup.z + dz / length * 150 }
        : { x: target.landing.x + Math.sin(target.landing.heading) * 150, z: target.landing.z - Math.cos(target.landing.heading) * 150 };
      sim.debug.reset({ x: at.x, z: at.z, headingDeg: 0 });
      sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
      sim.debug.advance(0.5);
    }, [plan.target]);
    const nearSpan = await hipSpan();
    assert.ok(nearSpan < 0.1, 'the aircraft on the water close by: they wave, nobody jumps about: ' + nearSpan);
    assert.equal((await game.evaluate(peopleShown)).length, count);
    assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.running), true, 'too far off to board: the engine runs');
  }
  game.assertNoErrors();
});

/**
 * Page side: follows the people for up to `seconds`, until the pier is the target ('pier') or the flight is over:
 * the furthest anybody moved over the ground in half a second, where each was first and last seen (and where the
 * aircraft was when they first were), and whether the engine ran meanwhile.
 */
function followPeople([seconds, until]) {
  /* global scene */
  const sim = window.SeaplaneSim;
  const figures = [];
  scene.traverse(object => {
    if (object.name === 'rescue-person') figures.push(object);
  });
  const shown = figure => {
    for (let o = figure; o; o = o.parent) if (!o.visible) return false;
    return true;
  };
  const place = figure => {
    const at = figure.getWorldPosition(new THREE.Vector3());
    return { x: at.x, y: at.y, z: at.z };
  };
  const done = () => (until === 'pier' ? (sim.map.target() || {}).label === 'Pier' : sim.mode() !== 'fly');
  const plane = () => ({ x: sim.plane.pos.x, y: sim.plane.pos.y, z: sim.plane.pos.z });
  const last = figures.map(() => null);
  const first = figures.map(() => null);
  const planeThen = figures.map(() => null);
  const lines = [];
  scene.traverse(object => {
    if (object.name === 'rescue-line') lines.push(object);
  });
  let furthest = 0;
  let took = 0;
  let lineS = 0;
  let engineRan = false;
  for (; took < seconds && !done(); took += 0.5) {
    sim.debug.advance(0.5);
    engineRan = engineRan || (!done() && sim.aircraft.engine.running);
    if (lines.some(line => line.visible)) lineS += 0.5;
    figures.forEach((figure, i) => {
      if (!shown(figure)) return;
      const now = place(figure);
      if (!first[i]) {
        first[i] = now;
        planeThen[i] = plane();
      }
      if (last[i]) furthest = Math.max(furthest, Math.hypot(now.x - last[i].x, now.z - last[i].z));
      last[i] = now;
    });
  }
  return { done: done(), took, furthest, first, planeThen, last, plane: plane(), engineRan, lineS };
}

/** Nobody moves further in half a second than somebody swimming, rowed or stepping does (m); the aircraft drifts a little. */
const HALF_SECOND_M = 1.1;

test('the rescue pier is a wooden dock by a shore near home, at the core docks\' deck height', async () => {
  const plan = await startRescue(6);
  const world = await game.evaluate(([pier]) => {
    /* global MAP, cabinSites, terrainHeight */
    const dock = MAP.marks.find(mark => mark.k === 'dock');
    let meshes = 0;
    dock.o.traverse(o => {
      if (o.isMesh) meshes++;
    });
    return {
      dock: { x: dock.x, z: dock.z, facing: dock.o.rotation.y, meshes },
      deckM: cabinSites.rule.dockDeckM,
      berthDepth: terrainHeight(pier.berth.x, pier.berth.z),
      home: window.SeaplaneSim.world.home,
    };
  }, [plan.pier]);
  assert.deepEqual([world.dock.x, world.dock.z, world.dock.facing], [plan.pier.x, plan.pier.z, plan.pier.facing], 'sim.world.addDock put it up');
  assert.ok(world.dock.meshes >= 2, 'the dock model');
  assert.equal(world.deckM, RESCUE.PIER_DECK_M, 'the people stand on the deck');
  assert.ok(world.berthDepth < -2, 'the berth is afloat: ' + world.berthDepth);
  const fromHome = distance(plan.pier, world.home);
  assert.ok(fromHome > 300 && fromHome < 4600, 'near home: ' + fromHome);
  assert.ok(distance(plan.pier.berth, plan.pier) < 20);
  game.assertNoErrors();
});

/**
 * The whole rescue at one seed, flown `style` ('gentle' or 'firm'): from the marker to the party, the pickup, the
 * flight to the pier, alongside it at its advertised berth, and the people up the pier to the shed. Checks every
 * step on the way; returns the score.
 */
async function rescueToPier(seed, style) {
  const plan = await startRescue(seed);
  await game.evaluate(lookFrom, [plan.target, 900, 300]);
  // the pickup: land beside them and stop; the engine is stopped, they swim out and climb aboard
  const pickup = await landAtParty(plan.target, style);
  assert.deepEqual(pickup, { mode: 'fly', stopped: true }, 'stopped beside them');
  await game.advance(0.6);
  const boarding = await hud();
  assert.match(boarding.text, /Hold still: they swim out and are coming aboard/);
  assert.equal((await game.evaluate(peopleShown)).length, RESCUE.PEOPLE_SHORE, 'on their way to the aircraft');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.running), false, 'the engine is stopped while they board');
  // the pilot pushes the power lever meanwhile: it stays at idle, and the pilot is told why
  await game.evaluate(() => window.SeaplaneSim.debug.setControls(null));
  await game.page.keyboard.down('KeyW');
  await game.advance(0.5);
  await game.page.keyboard.up('KeyW');
  assert.equal((await game.snapshot()).throttle, 0, 'the lever stays at idle');
  assert.match(await game.evaluate(() => document.getElementById('toast').textContent), /Engine stopped while people board/);
  const swim = await game.evaluate(followPeople, [150, 'pier']);
  assert.equal(swim.done, true, 'all aboard: the pier is the next target');
  assert.ok(swim.took > 15, 'it takes as long as a swim does: ' + swim.took + ' s');
  assert.ok(swim.furthest <= HALF_SECOND_M, 'nobody flies: at most ' + swim.furthest.toFixed(2) + ' m in half a second');
  assert.equal(swim.engineRan, false, 'the engine stayed stopped until the last was in');
  for (const at of swim.last) assert.ok(distance(at, swim.plane) < 2.5, 'last seen at the aircraft\'s door: ' + distance(at, swim.plane).toFixed(1) + ' m');
  assert.equal((await game.evaluate(peopleShown)).length, 0, 'nobody left on the beach');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.running), true, 'the engine runs again');
  assert.equal((await game.snapshot()).throttle, 0, 'at idle');
  const aboard = await hud();
  assert.ok(distance(aboard.marker, plan.pier.berth) < 0.01, 'the target is the berth');
  assert.match(aboard.title, /to the pier/);
  assert.match(aboard.text, /Take off for the pier/);
  assert.equal((await game.snapshot()).mode, 'fly');
  // stopping somewhere else does not end it
  await game.advance(3);
  assert.equal((await game.snapshot()).mode, 'fly');
  // the pier: land in front of it and lay a float against it; they get out where the aircraft lies
  const berth = await landAtPier(plan.pier, style);
  assert.deepEqual(berth, { mode: 'fly', stopped: true }, 'alongside, the engine stopped');
  assert.match((await hud()).text, /Hold still: they step out onto the pier/);
  const out = await game.evaluate(followPeople, [150, 'end']);
  assert.equal(out.done, true, 'the mission is over');
  assert.ok(out.furthest <= HALF_SECOND_M, 'nobody flies: at most ' + out.furthest.toFixed(2) + ' m in half a second');
  out.first.forEach((at, i) => {
    assert.ok(at, 'everybody got out');
    assert.ok(distance(at, out.planeThen[i]) < 2.5, 'out of the aircraft\'s door: ' + distance(at, out.planeThen[i]).toFixed(1) + ' m from it');
    // seen first at the door or on the way down from it (sampled every half second): above the float's deck
    assert.ok(at.y > out.planeThen[i].y + RESCUE.FLOAT_DECK_Y_M + 0.3, 'from the cabin: ' + at.y + ', the aircraft at ' + out.planeThen[i].y);
  });
  for (const person of out.last) {
    assert.ok(Math.abs(person.y - RESCUE.PIER_DECK_M) < 0.05, 'standing on the deck: ' + person.y);
    assert.ok(distance(person, plan.pier) < 11.5, 'by the shed at the shore end of the pier');
    assert.ok(distance(person, out.plane) > 6, 'they walked up the pier from the aircraft');
  }
  assert.equal((await game.snapshot()).mode, 'result');
  const result = await resultScreen();
  assert.match(result.title, /complete/, result.text);
  assert.match(result.text, /safe on the pier/);
  for (const stat of ['Time', 'Pick-up landing', 'Pier landing']) assert.ok(result.stats.some(s => s.startsWith(stat)), stat);
  assert.ok(!result.stats.find(s => s.startsWith('Pier landing')).endsWith('—'), 'the landing at the pier counts');
  assert.equal((await game.evaluate(peopleShown)).length, 0, 'the task is over: its people are gone');
  assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.running), true, 'the engine runs again');
  return scoreOf(result);
}

test('search and rescue from the marker to the pier; a firm landing scores lower than a gentle one', async () => {
  const scores = {};
  for (const style of ['gentle', 'firm']) scores[style] = await rescueToPier(6, style);
  assert.ok(scores.gentle - scores.firm >= 5, JSON.stringify(scores));
  game.assertNoErrors();
});

test('the pier, wherever the mission puts it: at other seeds too the people get out alongside and walk up to the shed', async () => {
  for (const seed of PIER_SEEDS) {
    const score = await rescueToPier(seed, 'gentle');
    assert.ok(score > 0, `seed ${seed}: scored ${score}`);
  }
  game.assertNoErrors();
});

test('stopped too far off, the pilot is asked closer; a skiff is rowed over and its crew climbs aboard', async () => {
  const plan = await startRescue(2);
  assert.equal(plan.target.kind, 'boat');
  await game.evaluate(lookFrom, [plan.target, 900, 200]);
  const park = ([target, offM]) => {
    const sim = window.SeaplaneSim;
    const marker = sim.map.target();
    sim.debug.reset({ x: marker.x + offM, z: marker.z, headingDeg: 0 });
    sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
    sim.debug.advance(1);
  };
  await game.evaluate(park, [plan.target, RESCUE.BOARD_RANGE_M + 40]);
  const far = await hud();
  assert.match(far.text, /Closer: taxi right up to the skiff and stop/);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.aircraft.engine.running), true);
  await game.evaluate(park, [plan.target, 22]);
  assert.match((await hud()).text, /Engine stopped: they row over with a line for your float/);
  const row = await game.evaluate(followPeople, [150, 'pier']);
  assert.equal(row.done, true, 'all aboard');
  assert.ok(row.lineS > 0, 'a line was made fast to the float for ' + row.lineS + ' s');
  assert.ok(row.furthest <= HALF_SECOND_M + 0.3, 'rowed over: at most ' + row.furthest.toFixed(2) + ' m in half a second');
  for (const at of row.last) assert.ok(distance(at, row.plane) < 2.5, 'last seen at the aircraft\'s door');
  // the skiff is left alongside, empty
  const skiff = await game.evaluate(() => {
    /* global scene */
    const sim = window.SeaplaneSim;
    let nearest = Infinity;
    scene.traverse(object => {
      if (!object.isMesh || !object.geometry || !object.geometry.boundingSphere) return;
      const radius = object.geometry.boundingSphere.radius;
      if (radius < 2 || radius > 3.2) return;
      const at = object.getWorldPosition(new THREE.Vector3());
      nearest = Math.min(nearest, Math.hypot(at.x - sim.plane.pos.x, at.z - sim.plane.pos.z));
    });
    return nearest;
  });
  assert.ok(skiff < 8, 'the empty skiff, cast off, lies by the float: ' + skiff);
  game.assertNoErrors();
});

/**
 * Page side: a skiff rescue (seed 2) with a steady wind from the east, the aircraft at rest `offM` east of the
 * marker, nose into the wind: follows it until everybody is aboard. -> { aboardS, lineS, driftMs }.
 */
function boardInWind([kt, offM]) {
  /* global scene */
  const sim = window.SeaplaneSim;
  sim.service('wind').override({ speedKt: Math.max(kt, 0.01), fromDeg: 90, gustKt: kt * 1.3 });
  sim.debug.advance(0.5);
  const marker = sim.map.target();
  sim.debug.reset({ x: marker.x + offM, z: marker.z, headingDeg: 90 });
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  const lines = [];
  scene.traverse(object => {
    if (object.name === 'rescue-line') lines.push(object);
  });
  let lineS = 0, driftMs = 0, aboardS = null;
  let was = { x: sim.plane.pos.x, z: sim.plane.pos.z };
  for (let t = 0.5; t <= 300 && aboardS === null; t += 0.5) {
    sim.debug.advance(0.5);
    if (lines.some(line => line.visible)) lineS += 0.5;
    driftMs = Math.max(driftMs, Math.hypot(sim.plane.pos.x - was.x, sim.plane.pos.z - was.z) / 0.5);
    was = { x: sim.plane.pos.x, z: sim.plane.pos.z };
    if ((sim.map.target() || {}).label === 'Pier') aboardS = t;
  }
  return { aboardS, lineS, driftMs, mode: sim.mode() };
}

test('in wind the aircraft weathervanes and drifts, engine stopped: the skiff makes a line fast and its crew still comes aboard', async () => {
  await game.evaluate(() => document.querySelectorAll('#settings [data-setting="wind"] .seg button')[2].click());
  try {
    // 10 kt: the float drifts faster than a skiff can be eased in; 22 kt gusting 29: the strongest wind there is,
    // the aircraft sailing off downwind of the skiff at 2 to 3 m/s
    for (const [kt, offM, mostS] of [[10, 22, 80], [22, 22, 80], [22, -40, 240]]) {
      await startRescue(2);
      const run = await game.evaluate(boardInWind, [kt, offM]);
      const where = `${kt} kt, stopped ${offM} m ${offM > 0 ? 'upwind' : 'downwind'} of the skiff`;
      assert.ok(run.aboardS !== null && run.aboardS <= mostS, `${where}: all aboard after ${run.aboardS} s (${run.mode})`);
      assert.ok(run.lineS >= 5, `${where}: on a line for ${run.lineS} s`);
      if (kt >= 20) assert.ok(run.driftMs > 1.5, `${where}: the aircraft sailed at ${run.driftMs.toFixed(1)} m/s`);
    }
  } finally {
    await game.evaluate(() => {
      window.SeaplaneSim.service('wind').clearOverride();
      document.querySelectorAll('#settings [data-setting="wind"] .seg button')[0].click();
    });
  }
  game.assertNoErrors();
});

/**
 * Page side: taxis straight at the waiting skiff (seed 2), holding `speedMs` over the water (full power for a
 * take-off run when it is more than 5). -> { touched, nearest (m, the skiff's crew to a float's middle line while
 * abeam of the float), slowed (m/s lost at the touch), crashed, reason, moved (m, how far the skiff went from where the aircraft reached it) }.
 */
function taxiIntoSkiff([speedMs]) {
  /* global scene */
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  sim.debug.advance(0.5);
  const marker = sim.map.target();
  const fast = speedMs > 5;
  sim.debug.reset({ x: marker.x - (fast ? 220 : 130), z: marker.z + 0.9, headingDeg: 90 });
  sim.debug.setPilot((dt, plane) => {
    const goal = sim.map.target() || marker;
    const off = ((Math.atan2(goal.x - plane.pos.x, -(goal.z + 0.9 - plane.pos.z)) / D2R - plane.heading + 540) % 360) - 180;
    const throttle = fast ? 1 : Math.max(0, Math.min(0.5, 0.15 + (speedMs - plane.groundSpeed) * 0.25));
    return { pitch: fast ? 0.3 : 0, roll: 0, yaw: Math.max(-0.5, Math.min(0.5, off * 0.05)), throttle, flaps: 0 };
  });
  const figures = [];
  scene.traverse(object => {
    if (object.name === 'rescue-person') figures.push(object);
  });
  const crew = () => figures[0].getWorldPosition(new THREE.Vector3());
  sim.debug.advance(0.5); // the people are drawn only close by: look once they are in their place
  const first = crew();
  let nearest = Infinity, before = 0, least = Infinity, touched = false;
  for (let t = 0; t < 120 && sim.mode() === 'fly' && !sim.plane.crashed; t += 0.1) {
    sim.debug.advance(0.1);
    const plane = sim.plane;
    const at = crew();
    const yaw = -plane.heading * D2R;
    const dx = at.x - plane.pos.x, dz = at.z - plane.pos.z;
    const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw), lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    if (lz > -3.3 && lz < 3.5) nearest = Math.min(nearest, Math.abs(Math.abs(lx) - 1.35));
    // the skiff drifts by itself while it waits: the touch is the aircraft reaching it
    if (!touched && Math.hypot(lx, lz) < 5.5) {
      touched = true;
      first.copy(at);
    }
    const moved = touched ? Math.hypot(at.x - first.x, at.z - first.z) : 0;
    if (touched) least = Math.min(least, plane.groundSpeed);
    if (touched && (moved > 6 || lz > 6)) break;
    if (!touched) before = plane.groundSpeed;
  }
  sim.debug.setPilot(null);
  const last = crew();
  return {
    touched, nearest, slowed: before - least, crashed: Boolean(sim.plane.crashed), reason: sim.plane.crashReason || '',
    moved: Math.hypot(last.x - first.x, last.z - first.z),
  };
}

test('the skiff is solid: a float at a taxi shoves it aside and is checked a little; a take-off run through it is a crash', async () => {
  await startRescue(2);
  const bump = await game.evaluate(taxiIntoSkiff, [2.6]);
  assert.equal(bump.crashed, false, 'a taxi is a bump: ' + bump.reason);
  assert.equal(bump.touched, true, 'the skiff was shoved');
  assert.ok(bump.moved > 1, 'shoved ' + bump.moved.toFixed(1) + ' m out of the way');
  assert.ok(bump.nearest > 0.5, 'no float went through the skiff: its crew stayed ' + bump.nearest.toFixed(2) + ' m from a float\'s middle line');
  assert.ok(bump.slowed > 0.02 && bump.slowed < 2.6, 'the aircraft is checked, not stopped dead: ' + bump.slowed.toFixed(2) + ' m/s');
  await startRescue(2);
  const run = await game.evaluate(taxiIntoSkiff, [30]);
  assert.equal(run.crashed, true, 'a take-off run through the skiff is a crash');
  assert.match(run.reason, /Struck the survivors' boat/);
  game.clearErrors();
});

test('the search is called off after the time limit', async () => {
  await startRescue(7);
  const run = await game.advance(15 * 60 + 2);
  assert.equal(run.mode, 'result');
  const result = await resultScreen();
  assert.match(result.title, /called off/);
  game.assertNoErrors();
});
