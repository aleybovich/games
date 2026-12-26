// Pictures of real frames, drawn by a real browser (browser.mjs says how and what it needs). The real-time loop is
// stopped before its first frame and every frame is asked for, so two runs of the same steps draw the same pictures.
//   node tests/harness/browser-shot.mjs <out folder> <steps.json> [--desktop] [--w 402] [--h 750] [--dpr 2]
//                                       [--quality auto|high|low] [--game <folder>]
// steps.json is a list of steps, run in order. places.steps.json is one: the title, the pad and three places with
// the HUD, twelve places without it, the same at night, dusk, noon and dawn, and effects. A step may have:
//   start: "missionId"   starts that mission, with the clocks and the random numbers at zero
//   eval: "js"           runs in the page (a promise is awaited)
//   dt, frames           then draws that many frames (default 3) of dt seconds each (default 1/60)
//   name: "x"            then saves <out folder>/x.png
//   dump: "js"           then prints the value of that expression as JSON
// Handy in an eval: ShahedHunter.game.sim (the state: .heli, .hour, .ents ...), ShahedHunter.game.input,
// ShahedHunter.gfx, `fly(lat, lon, heightM, headingDeg, speedMs, hour)`, which puts the helicopter somewhere,
// `hud(false)`, which hides the HUD and the touch controls, and `fireworks()`, which sets off three blasts, a gun
// burst and two flares in front of the helicopter. Before any `start` the frames are the title's.
// Exits with 1 when the page logged an error or a warning.
import fs from 'node:fs';
import path from 'node:path';
import { openGame, parseOptions, SHOT_TIMEOUT_MS } from './browser.mjs';

const DEFAULT_DT_S = 1 / 60, DEFAULT_FRAMES = 3;

/** Defines `fly`, `hud(on)` and `fireworks` in the page. */
async function installHelpers() {
  const SH = globalThis.ShahedHunter;
  const geo = await import('./js/model/geo.js');
  const fx = await import('./js/engine/fx.js');
  globalThis.fly = (lat, lon, heightM, headingDeg, speedMs, hour) => {
    const sim = SH.game.sim, at = geo.place(lat, lon), heli = sim.heli;
    heli.x = at.x; heli.z = at.z;
    heli.y = SH.game.map.heightAt(at.x, at.z) + heightM;
    heli.agl = heightM;
    heli.yaw = headingDeg * Math.PI / 180;
    heli.speed = speedMs;
    heli.landed = false;
    heli.pitch = -0.06;
    if (hour !== undefined) sim.hour = hour;
  };
  globalThis.hud = on => {
    for (const id of ['hud', 'touch', 'flightui', 'log', 'banner']) document.getElementById(id).style.display = on ? '' : 'none';
  };
  globalThis.fireworks = () => {
    const heli = SH.game.sim.heli, aheadX = Math.sin(heli.yaw), aheadZ = -Math.cos(heli.yaw);
    /** A point on the ground `ahead` metres in front of the helicopter and `right` metres to its right. */
    const ground = (ahead, right) => {
      const x = heli.x + aheadX * ahead - aheadZ * right, z = heli.z + aheadZ * ahead + aheadX * right;
      return { x, y: SH.game.map.heightAt(x, z), z };
    };
    fx.simEvent({ type: 'explode', ...ground(160, -30), size: 8, kind: 'ground' });
    fx.simEvent({ type: 'explode', ...ground(320, 60), size: 14, kind: 'big' });
    fx.simEvent({ type: 'explode', ...ground(90, 25), y: heli.y + 8, size: 6, kind: 'air' });
    const target = ground(500, 0);
    fx.simEvent({ type: 'gun', from: -1, x: heli.x, y: heli.y - 1, z: heli.z, tx: target.x, ty: target.y, tz: target.z, hit: true });
    for (const side of [-1, 1]) {
      fx.simEvent({ type: 'flare', x: heli.x, y: heli.y, z: heli.z, vx: aheadX * 60 + side * aheadZ * 30, vy: -5, vz: aheadZ * 60 - side * aheadX * 30 });
    }
  };
}

/** Runs in the page: one step's mission start, script and frames. */
async function playStep({ step, dt, frames }) {
  const SH = globalThis.ShahedHunter;
  if (step.start) {
    const bus = await import('./js/game/bus.js');
    const { env } = await import('./js/engine/env.js');
    bus.emit('cmd:start', step.start);
    // the clocks of the waves, the clouds and the film grain start again, and the random numbers, so a mission
    // draws the same picture whatever was drawn before it
    SH.game.time = 0;
    env.time = 0;
    env.cloudShift.set(0, 0);
    globalThis.reseedRandom();
  }
  if (step.eval) await (0, eval)(step.eval);
  // stand the trees and houses round the place at once, before and after the camera has caught up
  SH.settle();
  for (let i = 0; i < frames; i++) SH.frameOnce(dt);
  SH.settle();
  SH.frameOnce(dt);
}

async function runStep(page, step, outDir) {
  await page.evaluate(playStep, { step, dt: step.dt === undefined ? DEFAULT_DT_S : step.dt, frames: step.frames || DEFAULT_FRAMES });
  if (step.name) {
    await page.screenshot({ path: path.join(outDir, step.name + '.png'), timeout: SHOT_TIMEOUT_MS });
    console.log('shot', step.name);
  }
  if (step.dump) console.log(JSON.stringify(await page.evaluate(step.dump)));
}

async function main(args) {
  const [outDir, stepsFile] = args;
  if (!outDir || !stepsFile) throw new Error('usage: browser-shot.mjs <out folder> <steps.json> [options]');
  fs.mkdirSync(outDir, { recursive: true });
  const steps = JSON.parse(fs.readFileSync(stepsFile, 'utf8'));
  const game = await openGame({ ...parseOptions(args.slice(2)), frozen: true });
  try {
    await game.page.evaluate(installHelpers);
    // one frame of the title first: what the library builds on its first frame takes random numbers too (object
    // ids), and how many is the library's business; a mission's own start after that
    await game.page.evaluate(dt => globalThis.ShahedHunter.frameOnce(dt), DEFAULT_DT_S);
    for (const step of steps) await runStep(game.page, step, outDir);
  } finally {
    await game.close();
  }
  if (game.problems.length > 0) process.exitCode = 1;
}

await main(process.argv.slice(2));
