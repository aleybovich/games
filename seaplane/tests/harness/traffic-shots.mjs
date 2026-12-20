// Pictures of air traffic (docs/ARCHITECTURE.md 4.26) for looking at, and a top-down trace of an avoidance encounter.
//
//   node tests/harness/traffic-shots.mjs                        High graphics, desktop and a phone in landscape
//   node tests/harness/traffic-shots.mjs --sizes phone --quality fast
//   node tests/harness/traffic-shots.mjs --scenes cruise,landing,avoid,night,trace
//
// Files go to <out>/<scene>-<size>.png (default out: tests/artifacts/traffic); the trace to <out>/avoid-trace.png.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame } from './game.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function parseArgs(argv) {
  const args = { out: 'tests/artifacts/traffic', quality: 'high', sizes: 'desktop,phone', scenes: 'cruise,landing,avoid,night,trace' };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args)) throw new Error(`unknown option ${argv[i]}`);
    args[key] = argv[i + 1];
  }
  return args;
}

/* ---------------- page side ---------------- */

/** The player flies level at heightM toward headingDeg (or toward the aircraft `follow` when given). */
function flyPlayer([heightM, headingDeg, throttle]) {
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  sim.debug.setPilot((dt, plane) => {
    const want = window.__trafficFollow ? window.__trafficFollow() : headingDeg;
    const err = ((((want - plane.heading) % 360) + 540) % 360) - 180;
    const bank = Math.max(-25, Math.min(25, err * 1.5)) * D2R;
    const roll = Math.max(-0.5, Math.min(0.5, (bank - plane.bank) * 1.5));
    const vsWant = Math.max(-3, Math.min(3, (heightM - (plane.pos.y - 2.2)) * 0.1));
    const pitch = Math.max(-0.4, Math.min(0.4, (vsWant - plane.vs) * 0.12 + 0.05));
    return { pitch, roll, yaw: 0, throttle, flaps: 0 };
  });
}

/** Holds the camera at (x, y, z) looking at (tx, ty, tz); null hands it back to the game. */
function holdCamera(at) {
  /* global camera */
  if (!at) {
    window.__camHold = false;
    return;
  }
  window.__camHold = true;
  camera.up.set(0, 1, 0);
  camera.position.set(at[0], at[1], at[2]);
  camera.lookAt(at[3], at[4], at[5]);
}

/** A camera beside aircraft `id`: `back` metres behind it, `right` to its right, `up` above. */
function cameraBeside([id, back, right, up]) {
  const sim = window.SeaplaneSim;
  const a = sim.service('traffic').list().find(x => x.id === id);
  if (!a) return null;
  const h = a.headingDeg * Math.PI / 180;
  const fx = Math.sin(h), fz = -Math.cos(h);
  const x = a.x - fx * back - fz * right, z = a.z - fz * back + fx * right;
  return [x, a.y + up, z, a.x + fx * 4, a.y, a.z + fz * 4];
}

function setScene([hours]) {
  const sim = window.SeaplaneSim;
  document.getElementById('hud').style.visibility = 'hidden';
  const atmosphere = sim.service('atmosphere');
  if (atmosphere) {
    /* global ENV_MAP */
    ENV_MAP.minIntervalS = 0;
    atmosphere.setTime(hours);
    atmosphere.setWeather('clear', { seconds: 0 });
  }
}

/** A pass beside the player: the player put in the air 160 m behind and 60 m left of the start of a real pass plan. */
function cruiseScene() {
  const sim = window.SeaplaneSim;
  const svc = sim.service('traffic');
  let plan = null;
  for (let i = 0; i < 6 && (!plan || plan.kind !== 'pass'); i++) plan = svc.plan('pass');
  const h = plan.place.headingDeg * Math.PI / 180;
  const fx = Math.sin(h), fz = -Math.cos(h);
  sim.debug.reset({ x: plan.place.x - fx * 160 + fz * 60, z: plan.place.z - fz * 160 - fx * 60, headingDeg: plan.place.headingDeg, y: plan.place.y, speed: 48 });
  const id = svc.spawn(plan, { type: 'beaver', livery: 'tundra' });
  window.__trafficFollow = () => {
    const a = svc.list().find(x => x.id === id);
    const p = sim.plane.pos;
    return a ? (Math.atan2(a.x - p.x, -(a.z - p.z)) * 180 / Math.PI + 360) % 360 : plan.place.headingDeg;
  };
  return { id, heightM: plan.cruiseHeightM, plan };
}

/** An arrival at a cabin, the player waiting on the water beside the touchdown point. */
function landingScene() {
  const sim = window.SeaplaneSim;
  const svc = sim.service('traffic');
  let plan = null;
  for (let i = 0; i < 12 && (!plan || plan.kind !== 'arrive'); i++) plan = svc.plan('arrive');
  if (!plan || plan.kind !== 'arrive') return null;
  const r = plan.runway;
  const h = r.headingDeg * Math.PI / 180;
  const fx = Math.sin(h), fz = -Math.cos(h);
  // 250 m on past the touchdown point, 110 m to the left: watching it come in
  sim.debug.reset({ x: r.x + fx * 250 + fz * 110, z: r.z + fz * 250 - fx * 110, headingDeg: (r.headingDeg + 200) % 360 });
  const id = svc.spawn(plan, { type: 'seaeagle', livery: 'harbour' });
  return { id, runway: r };
}

/** Head-on: the player level at 320 m heading north over the water, the other aircraft coming the other way. */
function avoidScene([x, z]) {
  const sim = window.SeaplaneSim;
  const svc = sim.service('traffic');
  const heightM = 320;
  sim.debug.reset({ x, z, headingDeg: 0, y: heightM + 2.2, speed: 47 });
  const id = svc.spawn({
    kind: 'pass',
    place: { x: x + 25, y: heightM + 2.2, z: z - 3200, headingDeg: 180, speedMs: 48, onWater: false },
    route: [{ x: x + 25, z: z + 3000 }, { x: x + 25, z: z + 8000 }],
    cruiseHeightM: heightM,
  }, { type: 'beaver', livery: 'forestry' });
  return { id, heightM };
}

/** Advances until fn(aircraft) is true (or maxS); returns the trace [{ t, a, p }] sampled every everyS. */
function advanceUntil([id, test, maxS, everyS]) {
  const sim = window.SeaplaneSim;
  const svc = sim.service('traffic');
  const until = new Function('a', 'p', `return ${test};`);
  const trace = [];
  for (let t = 0; t < maxS; t += everyS) {
    sim.debug.advance(everyS);
    const a = svc.list().find(x => x.id === id);
    const p = sim.plane.pos;
    if (!a) break;
    trace.push({ t, a: { x: a.x, y: a.y, z: a.z, phase: a.phase, avoiding: a.avoiding, encounter: a.encounter, crashed: a.crashed, d: a.distanceM }, p: { x: p.x, y: p.y, z: p.z } });
    if (until(a, sim.plane)) break;
  }
  return trace;
}

/* ---------------- the trace ---------------- */

function traceSvg(trace, title) {
  const xs = trace.flatMap(s => [s.a.x, s.p.x]);
  const zs = trace.flatMap(s => [s.a.z, s.p.z]);
  const pad = 200;
  const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minZ = Math.min(...zs) - pad, maxZ = Math.max(...zs) + pad;
  const span = Math.max(maxX - minX, maxZ - minZ);
  const W = 760, S = (W - 40) / span;
  const px = x => 20 + (x - minX) * S, pz = z => 50 + (z - minZ) * S;
  const line = (pts, color) => `<polyline fill="none" stroke="${color}" stroke-width="2.5" points="${pts.map(q => `${px(q.x).toFixed(1)},${pz(q.z).toFixed(1)}`).join(' ')}"/>`;
  let closest = trace[0];
  for (const s of trace) if (s.a.d < closest.a.d) closest = s;
  const ticks = trace.filter((s, i) => i % 20 === 0).map(s =>
    `<line x1="${px(s.a.x)}" y1="${pz(s.a.z)}" x2="${px(s.p.x)}" y2="${pz(s.p.z)}" stroke="#bbb" stroke-dasharray="3 3"/>` +
    `<text x="${px(s.p.x) + 6}" y="${pz(s.p.z) + 4}" font-size="11" fill="#555">${s.t.toFixed(0)} s</text>`).join('');
  const avoidStart = trace.find(s => s.a.avoiding);
  const H = 50 + span * S + 60;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="background:#fff;font-family:sans-serif">
  <text x="20" y="28" font-size="16" font-weight="600">${title}</text>
  ${ticks}
  ${line(trace.map(s => s.p), '#1f6feb')}
  ${line(trace.map(s => s.a), '#d1242f')}
  ${avoidStart ? `<circle cx="${px(avoidStart.a.x)}" cy="${pz(avoidStart.a.z)}" r="6" fill="none" stroke="#d1242f" stroke-width="2"/><text x="${px(avoidStart.a.x) + 9}" y="${pz(avoidStart.a.z) - 6}" font-size="12" fill="#d1242f">turns away (${avoidStart.a.encounter}) at ${avoidStart.a.d.toFixed(0)} m</text>` : ''}
  <line x1="${px(closest.a.x)}" y1="${pz(closest.a.z)}" x2="${px(closest.p.x)}" y2="${pz(closest.p.z)}" stroke="#000" stroke-width="1.5"/>
  <text x="${px(closest.p.x) + 8}" y="${pz(closest.p.z) + 16}" font-size="12">closest ${closest.a.d.toFixed(0)} m (height ${(closest.a.y - closest.p.y).toFixed(0)} m apart)</text>
  <text x="20" y="${H - 30}" font-size="12" fill="#1f6feb">blue: the player, north up, flying north at 320 m</text>
  <text x="20" y="${H - 12}" font-size="12" fill="#d1242f">red: the traffic aircraft, coming south head-on (25 m to the side)</text>
</svg>`;
}

/* ---------------- main ---------------- */

async function shoot(game, dir, scene, size) {
  const file = path.join(dir, `${scene}-${size}.png`);
  await game.screenshot(file, { frames: 4 });
  console.log(file);
}

async function scenes(game, args, size, dir) {
  const wanted = args.scenes.split(',');
  const home = await game.evaluate(() => ({ x: window.SeaplaneSim.world.home.x, z: window.SeaplaneSim.world.home.z }));
  if (wanted.includes('cruise')) {
    await game.evaluate(setScene, [14]);
    const s = await game.evaluate(cruiseScene);
    await game.evaluate(flyPlayer, [s.heightM, s.plan.place.headingDeg, 0.62]);
    await game.advance(12);
    await game.evaluate(holdCamera, await game.evaluate(cameraBeside, [s.id, 16, 22, 4]));
    await shoot(game, dir, 'cruise-close', size);
    await game.evaluate(holdCamera, null);
    await shoot(game, dir, 'cruise-chase', size);
    await game.evaluate(() => { window.__trafficFollow = null; window.SeaplaneSim.debug.setPilot(null); window.SeaplaneSim.service('traffic').clear(); });
  }
  if (wanted.includes('landing')) {
    await game.evaluate(setScene, [15]);
    const s = await game.evaluate(landingScene);
    if (!s) console.log('landing: no arrival found');
    else {
      await game.evaluate(advanceUntil, [s.id, 'a.heightM < 4 || a.onWater', 240, 0.25]);
      await game.evaluate(holdCamera, await game.evaluate(cameraBeside, [s.id, -30, -38, 3]));
      await shoot(game, dir, 'landing-flare', size);
      await game.evaluate(advanceUntil, [s.id, 'a.onWater && a.speedKt < 40', 60, 0.25]);
      await game.evaluate(holdCamera, await game.evaluate(cameraBeside, [s.id, -45, -30, 4]));
      await shoot(game, dir, 'landing-water', size);
      await game.evaluate(holdCamera, null);
      await game.evaluate(() => window.SeaplaneSim.service('traffic').clear());
    }
  }
  if (wanted.includes('avoid') || wanted.includes('trace')) {
    await game.evaluate(setScene, [11]);
    const water = await game.evaluate(([hx, hz]) => {
      // open water: the lowest ground round home within 2 km and a stretch north of it
      const H = window.SeaplaneSim.world.heightAt;
      let best = null;
      for (let dx = -3000; dx <= 3000; dx += 500) for (let dz = -3000; dz <= 3000; dz += 500) {
        let high = 0;
        for (let k = -3500; k <= 3500; k += 250) high = Math.max(high, H(hx + dx, hz + dz + k));
        if (!best || high < best.high) best = { x: hx + dx, z: hz + dz, high };
      }
      return best;
    }, [home.x, home.z]);
    const s = await game.evaluate(avoidScene, [water.x, water.z + 1500]);
    await game.evaluate(flyPlayer, [s.heightM, 0, 0.62]);
    const before = await game.evaluate(advanceUntil, [s.id, 'a.avoiding && a.distanceM < 520', 60, 0.25]);
    if (wanted.includes('avoid')) await shoot(game, dir, 'avoid-chase', size);
    const after = await game.evaluate(advanceUntil, [s.id, 'false', 40, 0.25]);
    const trace = before.concat(after.map(q => ({ ...q, t: q.t + before.length * 0.25 })));
    if (wanted.includes('trace') && size === args.sizes.split(',')[0]) {
      const page = await game.context.newPage();
      await page.setViewportSize({ width: 760, height: 900 });
      await page.setContent(traceSvg(trace, 'Avoidance, head-on: both keep right'));
      const file = path.join(dir, 'avoid-trace.png');
      await page.locator('svg').screenshot({ path: file });
      await page.close();
      console.log(file);
    }
    const closest = trace.reduce((m, q) => (q.a.d < m.a.d ? q : m), trace[0]);
    console.log(`avoid: closest ${closest.a.d.toFixed(0)} m at ${closest.t.toFixed(1)} s, avoiding from ${trace.find(q => q.a.avoiding)?.a.d.toFixed(0)} m`);
    await game.evaluate(() => { window.SeaplaneSim.debug.setPilot(null); window.SeaplaneSim.service('traffic').clear(); });
  }
  if (wanted.includes('night')) {
    await game.evaluate(setScene, [23.2]);
    const s = await game.evaluate(cruiseScene);
    await game.evaluate(flyPlayer, [s.heightM, s.plan.place.headingDeg, 0.3]);
    // the player falls back to see it as the far model with its lights
    await game.advance(25);
    await shoot(game, dir, 'night-chase', size);
    await game.evaluate(holdCamera, await game.evaluate(cameraBeside, [s.id, 30, -26, 6]));
    await shoot(game, dir, 'night-close', size);
    await game.evaluate(holdCamera, null);
    await game.evaluate(() => { window.__trafficFollow = null; window.SeaplaneSim.debug.setPilot(null); window.SeaplaneSim.service('traffic').clear(); });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = path.resolve(SEAPLANE_DIR, args.out);
  for (const size of args.sizes.split(',')) {
    const game = await launchGame({ size, touch: size === 'phone', storage: { 'ff.q': JSON.stringify(args.quality) } });
    try {
      await game.startTask('free', { seed: 3 });
      await scenes(game, args, size, dir);
      if (game.errors.length) console.log('PAGE ERRORS:\n' + game.errors.join('\n'));
    } finally {
      await game.close();
    }
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
