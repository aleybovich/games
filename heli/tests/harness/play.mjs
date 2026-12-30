// Runs the whole game without a browser: boots js/boot.js over the stand-in page, lets the scripted pilot fly a
// mission through the game's own loop, and saves pictures along the way.
//   xvfb-run -a node tests/harness/play.mjs outdir [missionId] [--phone] [--minutes 4] [--shots 0,20,60]
import { mkdirSync } from 'node:fs';
import { openGame } from './page.mjs';

const args = process.argv.slice(2);
const dir = args[0] || '/tmp/play';
const mission = args[1] && !args[1].startsWith('--') ? args[1] : 'first-watch';
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
const phone = args.includes('--phone');
mkdirSync(dir, { recursive: true });
const page = await openGame(phone ? { width: 844, height: 390, touch: true } : { width: 1366, height: 768 });
const { createPilot, pilotStep } = await import('./pilot.mjs');
const { game, frameOnce, save } = page;
const { emit } = await import('../../js/game/bus.js');
const FRAME = 1 / 30;

const say = text => console.log(((performance.now() - booted) / 1000).toFixed(1) + ' s  ' + text);
const booted = performance.now();
const drawFrames = count => { for (let i = 0; i < count; i++) frameOnce(FRAME); };

// drawing in software takes most of a second a frame, so only the last few frames before a picture are drawn
const LEAD_S = 0.4;
page.settle();
drawFrames(3);
await save(`${dir}/title-${mission}.png`);
say('title drawn');
emit('cmd:start', mission);
const pilot = createPilot({ lowM: Number(option('low', 0)) });
for (const shot of option('shots', '2,30,60,90,120').split(',').map(Number)) {
  while (game.mode === 'flight' && game.sim.t < shot - LEAD_S) {
    pilotStep(pilot, game.sim, game.map, game.input);
    page.stepGame(FRAME);
  }
  page.settle();
  while (game.mode === 'flight' && game.sim.t < shot) {
    pilotStep(pilot, game.sim, game.map, game.input);
    frameOnce(FRAME);
  }
  await save(`${dir}/${mission}-${shot}${phone ? '-phone' : ''}.png`);
  const heli = game.sim.heli;
  say(`t ${game.sim.t.toFixed(0)} s: speed ${(heli.speed * 3.6).toFixed(0)} km/h, agl ${heli.agl.toFixed(0)} m, hp ${heli.hp.toFixed(0)}, kills ${JSON.stringify(game.sim.kills)}, mode ${game.mode}`);
}
say('GL error ' + page.screen.gl.getError());
process.exit(0);
