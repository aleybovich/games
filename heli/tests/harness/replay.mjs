// Plays the owner's "show me what hit me" story through the real page: take off, be shot down, see the debrief, watch
// the replay, scrub it, take over before the hit, fly on. Checks every step and saves pictures.
//   xvfb-run -a node tests/harness/replay.mjs outdir [--phone]
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { openGame } from './page.mjs';

const dir = process.argv[2] || '/tmp/replay';
const phone = process.argv.includes('--phone');
mkdirSync(dir, { recursive: true });
const page = await openGame(phone ? { width: 844, height: 390, touch: true, settings: { threats: 'real' } } : { width: 1366, height: 768, settings: { threats: 'real' } });
const { createPilot, pilotStep } = await import('./pilot.mjs');
const { game, frameOnce, stepGame, settle, save, $, key } = page;
const { emit } = await import('../../js/game/bus.js');
const { updateFlow } = await import('../../js/game/flow.js');
const FRAME = 1 / 30;
const shown = id => !$(id).hidden;

// the menus, as a player would press them
assert.ok(shown('#title'));
$('#tFly').fire('click');
assert.ok(shown('#missions'));
$('#msList').children[5].fire('click');
assert.equal(game.missionId, 'kinburn');
assert.ok(shown('#briefing'));
$('#brGo').fire('click');
assert.equal(game.mode, 'flight');

// fly high over the spit until something hits: the Tor and the Igla teams see to it
const pilot = createPilot({});
function fly(seconds, high) {
  for (let t = 0; t < seconds && game.mode === 'flight'; t += FRAME) {
    pilotStep(pilot, game.sim, game.map, game.input);
    if (high && game.sim.heli.agl < 260) game.input.lift = 1;
    game.input.cmd.length = 0;                 // no flares, no missiles: this pilot is here to be hit
    stepGame(FRAME);
    updateFlow(FRAME);
  }
}
fly(900, true);
assert.equal(game.mode, 'debrief', 'shot down, and the debrief came up; mode ' + game.mode);
assert.ok(shown('#debrief'));
const lostAt = game.history.times[game.history.times.length - 1];
console.log('lost after', game.sim.t.toFixed(0), 's to', game.sim.heli.cause, '| career sorties', game.career.sorties);
console.log($('#debrief').textContent.replace(/\s+/g, ' ').slice(0, 300));

$('#dbRewind').fire('click');
assert.equal(game.mode, 'replay');
assert.ok(shown('#replaybar'));
const { from, to } = game.replay;
assert.ok(to - from > 28, 'the replay covers thirty seconds: ' + (to - from).toFixed(1));
settle();
// find the last seconds before the hit and draw them
for (const [name, before] of [['approach', 9], ['closing', 5.2], ['hit', 4.2]]) {
  emit('cmd:replay-seek', to - before);
  game.replay.playing = true;
  for (let i = 0; i < 8; i++) frameOnce(FRAME);
  await save(`${dir}/replay-${name}${phone ? '-phone' : ''}.png`);
}
key('Escape');
assert.equal(game.mode, 'debrief', 'Esc goes back to the debrief');
key('Backspace');
assert.equal(game.mode, 'replay');
emit('cmd:replay-seek', to - 20);
$('#rpTake').fire('click');
assert.equal(game.mode, 'flight');
assert.equal(game.sim.heli.alive, true, 'alive again');
assert.ok(game.sim.t < lostAt - 18, 'earlier than the loss');
assert.equal(game.career.sorties, 0, 'the lost sortie was taken out of the book');
assert.equal(game.sim.mission.result, '');
for (let i = 0; i < 4; i++) frameOnce(FRAME);
fly(6, false);
assert.equal(game.sim.heli.alive, true);
console.log('took over at', game.sim.t.toFixed(0), 's and flew on; GL error', page.screen.gl.getError());
process.exit(0);
