// Air traffic in the running game (docs/ARCHITECTURE.md 4.26): the setting, no traffic in lessons, the first aircraft
// of a flight, a pass, an arrival down to the berth, a departure, keeping clear head-on, a collision that cannot be
// avoided, the nav-map layer. The harness switches traffic off; this file turns it on or spawns aircraft itself.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
before(async () => {
  // a value the setting does not know: it falls back to its default, as on a first visit
  game = await launchGame({ storage: { 'ff.set.traffic': '"unset"' } });
});
after(() => game && game.close());

/** Page side: the setting's buttons, as a player sees them, and the value. */
function settingRow() {
  const buttons = [...document.querySelectorAll('#settings [data-setting="traffic"] .seg button')];
  return { labels: buttons.map(b => b.textContent), value: window.SeaplaneSim.ui.getSetting('traffic') };
}

/** Page side: picks a value by clicking its button in the Settings tab. */
function chooseSetting(label) {
  const buttons = [...document.querySelectorAll('#settings [data-setting="traffic"] .seg button')];
  buttons.find(button => button.textContent === label).click();
  return window.SeaplaneSim.ui.getSetting('traffic');
}

/** Page side: a plan of the kind wanted (planning may fall back to a pass; it is tried a few times). */
function planOf(kind) {
  const svc = window.SeaplaneSim.service('traffic');
  for (let i = 0; i < 16; i++) {
    const plan = svc.plan(kind);
    if (plan && plan.kind === kind) return plan;
  }
  return null;
}

/** Page side: advances in steps of everyS until the aircraft `id` meets `until` or maxS; samples it each step. */
function follow([id, until, maxS, everyS]) {
  const sim = window.SeaplaneSim;
  const svc = sim.service('traffic');
  const done = new Function('a', 'plane', `return ${until};`);
  const samples = [];
  for (let t = 0; t < maxS; t += everyS) {
    sim.debug.advance(everyS);
    const a = svc.list().find(x => x.id === id);
    if (!a) break;
    samples.push(Object.assign({ t: t + everyS }, a));
    if (done(a, sim.plane)) break;
  }
  return samples;
}

test('the setting is in the menu: Off, Rare and Normal, Rare by default', async () => {
  const row = await game.evaluate(settingRow);
  assert.deepEqual(row.labels, ['Off', 'Rare', 'Normal']);
  assert.equal(row.value, 'rare');
});

test('in the test flight traffic is due within minutes; in Landing school never', async () => {
  await game.startTask('free', { seed: 5 });
  const free = await game.evaluate(() => ({ active: window.SeaplaneSim.service('traffic').active(), due: window.SeaplaneSim.service('traffic').dueInS() }));
  assert.equal(free.active, true);
  assert.ok(free.due >= 60 && free.due <= 180, `first due in ${free.due} s`);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0 }));
  await game.advance(181);
  const first = await game.evaluate(() => window.SeaplaneSim.service('traffic').list());
  assert.equal(first.length, 1, 'the first aircraft has turned up');
  assert.ok(first[0].distanceM > 1500, `out of sight at first: ${first[0].distanceM} m`);
  await game.evaluate(() => window.SeaplaneSim.debug.setControls(null));

  await game.startTask('school', { seed: 5 });
  const school = await game.evaluate(() => ({
    active: window.SeaplaneSim.service('traffic').active(),
    dueSoon: Number.isFinite(window.SeaplaneSim.service('traffic').dueInS()),
    list: window.SeaplaneSim.service('traffic').list().length,
  }));
  assert.deepEqual(school, { active: false, dueSoon: false, list: 0 });
  game.assertNoErrors();
});

test('Off: nothing is due and what flies is gone', async () => {
  await game.startTask('free', { seed: 6 });
  await game.evaluate(() => window.SeaplaneSim.service('traffic').spawn(window.SeaplaneSim.service('traffic').plan('pass')));
  const off = await game.evaluate(chooseSetting, 'Off');
  assert.equal(off, 'off');
  const seen = await game.evaluate(() => ({
    active: window.SeaplaneSim.service('traffic').active(),
    list: window.SeaplaneSim.service('traffic').list().length,
    drawn: window.sceneTools.named('traffic:aircraft').length,
  }));
  assert.deepEqual(seen, { active: false, list: 0, drawn: 0 });
});

test('a pass cruises along its route at its height and speed, on the flight model, and is drawn', async () => {
  await game.startTask('free', { seed: 7 });
  const plan = await game.evaluate(planOf, 'pass');
  assert.ok(plan, 'a pass is planned');
  const id = await game.evaluate(p => window.SeaplaneSim.service('traffic').spawn(p), plan);
  const samples = await game.evaluate(follow, [id, 'false', 60, 2]);
  assert.equal(samples.length, 30);
  // the type picked for it flies its own cruise (the Beaver 95 kt, the Sea Eagle 108 kt: type-config.js)
  const cruiseKt = await game.evaluate(model => window.SeaplaneSim.service('traffic').typeNumbers(model).cruiseKt, samples[0].model);
  assert.ok([95, 108].includes(cruiseKt), `${samples[0].model} cruises at ${cruiseKt} kt`);
  const settled = samples.slice(10);
  for (const s of settled) {
    assert.equal(s.crashed, false);
    assert.equal(s.onWater, false);
    assert.ok(s.speedKt > cruiseKt - 15 && s.speedKt < cruiseKt + 15, `speed ${s.speedKt} kt at ${s.t} s (cruise ${cruiseKt})`);
    assert.ok(s.heightM > plan.cruiseHeightM - 40, `height ${s.heightM} m at ${s.t} s (cruise ${plan.cruiseHeightM})`);
  }
  const moved = Math.hypot(samples[29].x - plan.place.x, samples[29].z - plan.place.z);
  const cruiseM = cruiseKt / 1.94384 * 60;
  assert.ok(moved > cruiseM * 0.82 && moved < cruiseM * 1.09, `about the cruise for a minute (${Math.round(cruiseM)} m): ${moved} m`);
  const drawn = await game.evaluate(() => window.sceneTools.named('traffic:aircraft').length);
  assert.equal(drawn, 1);
  game.assertNoErrors();
});

/** Page side: a hash of the pixels of every texture on the player's aircraft model that was drawn on a canvas, by texture. */
function playerTextureHashes() {
  /* global plane */
  const { under, isMesh } = window.sceneTools;
  const textures = new Set(under(plane.root).filter(isMesh).flatMap(mesh => [mesh.material.albedoTexture, mesh.material.bumpTexture]));
  const hashes = [];
  for (const texture of textures) {
    if (!texture || !texture.getContext) continue;
    const { width, height } = texture.getSize();
    const d = texture.getContext().getImageData(0, 0, width, height).data;
    let h = 2166136261;
    for (let i = 0; i < d.length; i += 3) h = Math.imul(h ^ d[i], 16777619);
    hashes.push(h >>> 0);
  }
  return hashes;
}

test('every aircraft wears a registration of its own, never the player\'s; the player\'s textures stay as they were', async () => {
  await game.startTask('free', { seed: 7 });
  await game.evaluate(chooseSetting, 'Off');
  const before = await game.evaluate(playerTextureHashes);
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(1));
  const texturesBefore = await game.evaluate(() => window.sceneTools.textures());
  const seen = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const p = sim.plane.pos;
    sim.debug.reset({ x: p.x, z: p.z, headingDeg: 0, y: 400, speed: 48 });
    const svc = sim.service('traffic');
    for (const [i, livery] of [[1, 'spruce'], [2, 'harbour']]) {
      svc.spawn({
        kind: 'pass', place: { x: p.x + 40 * i, y: 400, z: p.z, headingDeg: 0, speedMs: 48, onWater: false },
        route: [{ x: p.x + 40 * i, z: p.z - 3000 }, { x: p.x + 40 * i, z: p.z - 8000 }], cruiseHeightM: 398,
      }, { type: 'beaver', livery });
    }
    sim.debug.advance(0.1);
    // the copies drawn: their own fuselage and wing materials and textures, not the player's
    const { under, isMesh, named } = window.sceneTools;
    const player = [plane.registration.fuselage, plane.registration.wing].map(part => part.mesh.material);
    const playerMaps = new Set(player.map(m => m.albedoTexture));
    const lettered = named('traffic:aircraft').flatMap(under).filter(isMesh).map(mesh => mesh.material)
      .filter(m => player.some(own => own.name === m.name) && !player.includes(m));
    return {
      list: svc.list().map(a => ({ registration: a.registration, near: a.near })),
      player: sim.aircraft.registration(),
      lettered: lettered.length,
      materials: new Set(lettered).size,
      onPlayerMaps: lettered.every(m => playerMaps.has(m.albedoTexture)),
      bytes: aircraftCopyLetteringBytes(), /* global aircraftCopyLetteringBytes */
    };
  });
  assert.equal(seen.player, 'C-GFLT');
  assert.equal(seen.list.length, 2);
  for (const a of seen.list) {
    assert.match(a.registration, /^(LN-[A-Z]{3}|C-[FG][A-Z]{3})$/);
    assert.notEqual(a.registration, seen.player);
    assert.equal(a.near, true, 'drawn as the full model');
  }
  assert.notEqual(seen.list[0].registration, seen.list[1].registration);
  assert.equal(seen.materials, 4, 'each copy its own fuselage and wing material');
  assert.equal(seen.onPlayerMaps, true, 'on the player\'s own textures: no full-size texture is made again');
  await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(1)); // their shaders compile and draw
  const textures = await game.evaluate(() => window.sceneTools.textures());
  assert.ok(textures - texturesBefore <= 3, `one clean atlas for all and one small letters texture each: +${textures - texturesBefore}`);
  const extraMb = (seen.bytes.shared + 2 * seen.bytes.eachCopy) / 1048576;
  assert.ok(extraMb < 8, `the lettering of two copies costs ${extraMb.toFixed(1)} MB on the GPU`);
  await game.evaluate(() => window.SeaplaneSim.service('traffic').clear());
  assert.deepEqual(await game.evaluate(playerTextureHashes), before, 'the player\'s textures are untouched');
  game.assertNoErrors();
});

test('an arrival flies the glide path, lands on the water, taxis to the berth and moors', async () => {
  await game.startTask('free', { seed: 8 });
  await game.evaluate(() => window.SeaplaneSim.service('traffic').clear());
  const plan = await game.evaluate(planOf, 'arrive');
  assert.ok(plan, 'an arrival is planned');
  const id = await game.evaluate(p => window.SeaplaneSim.service('traffic').spawn(p), plan);
  const samples = await game.evaluate(follow, [id, "a.phase === 'moored'", 400, 1]);
  const phases = [...new Set(samples.map(s => s.phase))];
  assert.deepEqual(phases, ['final', 'flare', 'rollout', 'taxi', 'moored']);
  const last = samples[samples.length - 1];
  assert.equal(last.crashed, false);
  assert.equal(last.onWater, true);
  const berth = plan.taxi[plan.taxi.length - 1];
  assert.ok(Math.hypot(last.x - berth.x, last.z - berth.z) < 15, 'at the berth');
  const touchdown = samples.find(s => s.onWater);
  const along = (touchdown.x - plan.runway.x) * Math.sin(plan.runway.headingDeg * Math.PI / 180)
    - (touchdown.z - plan.runway.z) * Math.cos(plan.runway.headingDeg * Math.PI / 180);
  assert.ok(along > -150 && along < 450, `down near the touchdown point: ${along} m along`);
  game.assertNoErrors();
});

test('a departure waits at the berth, taxis out, takes off along the water and climbs away', async () => {
  await game.startTask('free', { seed: 9 });
  const plan = await game.evaluate(planOf, 'depart');
  assert.ok(plan, 'a departure is planned');
  const id = await game.evaluate(p => window.SeaplaneSim.service('traffic').spawn(p), plan);
  const samples = await game.evaluate(follow, [id, "a.phase === 'cruise'", 400, 1]);
  const phases = [...new Set(samples.map(s => s.phase))];
  assert.deepEqual(phases.slice(0, 5), ['moored', 'taxi', 'lineup', 'takeoff', 'climb']);
  assert.equal(samples[samples.length - 1].crashed, false);
  assert.ok(samples[samples.length - 1].heightM > 100, 'climbed away');
  game.assertNoErrors();
});

/** Page side: the player level at 320 m going north over open water, the other aircraft head-on, 25 m aside. */
function headOn([gapM, sideM]) {
  const sim = window.SeaplaneSim;
  const H = sim.world.heightAt;
  const home = sim.world.home;
  let best = null;
  for (let dx = -3000; dx <= 3000; dx += 500) {
    for (let dz = -3000; dz <= 3000; dz += 500) {
      let high = 0;
      for (let k = -3500; k <= 3500; k += 250) high = Math.max(high, H(home.x + dx, home.z + dz + k));
      if (!best || high < best.high) best = { x: home.x + dx, z: home.z + dz, high };
    }
  }
  const x = best.x, z = best.z + 1500, heightM = 320;
  sim.debug.reset({ x, z, headingDeg: 0, y: heightM + 2.2, speed: 47 });
  sim.debug.setPilot((dt, plane) => {
    const bank = Math.max(-25, Math.min(25, -((plane.heading + 540) % 360 - 180) * 1.5)) * Math.PI / 180;
    const vsWant = Math.max(-3, Math.min(3, (heightM - (plane.pos.y - 2.2)) * 0.1));
    return { pitch: Math.max(-0.4, Math.min(0.4, (vsWant - plane.vs) * 0.12 + 0.05)), roll: Math.max(-0.5, Math.min(0.5, (bank - plane.bank) * 1.5)), yaw: 0, throttle: 0.62, flaps: 0 };
  });
  return sim.service('traffic').spawn({
    kind: 'pass',
    place: { x: x + sideM, y: heightM + 2.2, z: z - gapM, headingDeg: 180, speedMs: 48, onWater: false },
    route: [{ x: x + sideM, z: z + 3000 }, { x: x + sideM, z: z + 8000 }],
    cruiseHeightM: heightM,
  }, { type: 'beaver', livery: 'mail' });
}

test('head-on with the player: it turns right, away, and they pass well clear', async () => {
  await game.startTask('free', { seed: 10 });
  await game.evaluate(chooseSetting, 'Off'); // only the one placed here
  const id = await game.evaluate(headOn, [2600, 25]);
  const samples = await game.evaluate(follow, [id, 'false', 60, 0.25]);
  await game.evaluate(() => window.SeaplaneSim.debug.setPilot(null));
  const turned = samples.find(s => s.avoiding);
  assert.ok(turned, 'it saw the player');
  assert.equal(turned.encounter, 'head-on');
  assert.ok(turned.distanceM > 900 && turned.distanceM < 2100, `turned away at ${turned.distanceM} m`);
  // flying south, a turn to the right is toward the west: the heading goes past 210°
  const widest = Math.max(...samples.map(s => s.headingDeg));
  assert.ok(widest > 210 && widest < 330, `heading reached ${widest}°`);
  const closest = Math.min(...samples.map(s => s.distanceM));
  assert.ok(closest > 250, `closest ${closest} m`);
  assert.equal(await game.evaluate(() => window.SeaplaneSim.plane.crashed), false);
  assert.ok(samples.every(s => !s.crashed));
  game.assertNoErrors();
});

test('too close to keep clear: the two collide and the flight ends in a crash', async () => {
  await game.startTask('free', { seed: 11 });
  await game.evaluate(headOn, [70, 0]);
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    let reason = null;
    const stop = sim.on('crash', event => { reason = event.reason; });
    for (let i = 0; i < 20 && !reason; i++) sim.debug.advance(0.1);
    stop();
    sim.debug.setPilot(null);
    return { reason, other: sim.service('traffic').list().map(a => a.crashed) };
  });
  assert.equal(result.reason, 'Collided with another aircraft');
  assert.deepEqual(result.other, [true]);
  game.assertNoErrors();
});

test('traffic within range is drawn on the nav map without errors', async () => {
  await game.startTask('free', { seed: 12 });
  const drawn = await game.evaluate(async () => {
    /* global MAP, setMap, drawMap */
    const sim = window.SeaplaneSim;
    const p = sim.plane.pos;
    sim.service('traffic').spawn({
      kind: 'pass', place: { x: p.x + 800, y: 402.2, z: p.z - 800, headingDeg: 270, speedMs: 48, onWater: false },
      route: [{ x: p.x - 4000, z: p.z - 800 }], cruiseHeightM: 400,
    });
    sim.debug.advance(1);
    setMap(true);
    await sim.debug.renderFrames(2);
    drawMap();
    const on = MAP.on;
    setMap(false);
    return on;
  });
  assert.equal(drawn, true);
  game.assertNoErrors();
});
