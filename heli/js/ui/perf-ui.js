// The frame rate read-out: a few small lines on the flight screen for a device nobody else can see, switched on in
// Settings. It says how fast frames come, how the governor of the picture judges them, and what every lever of the
// picture is at now, so a player can read the numbers out. Written twice a second, and nothing at all while off.
import { game } from '../game/state.js';
import { budgetMs, capped, VERDICT } from '../model/governor.js';
import { levelWords } from '../model/quality-levels.js';
import { el } from './dom.js';

const EVERY_S = 0.5;
const VERDICT_WORDS = ['measuring', 'holds', 'in between', 'too slow', 'far too slow'];

let box = null, wait = 0, shown = false;

const one = value => value.toFixed(1);
const whole = value => String(Math.round(value));

function lines() {
  const { ladder, governor, preference } = game.picture;
  const stats = governor.stats;
  const state = governor.frozen ? 'held by hand' : VERDICT_WORDS[governor.verdict];
  const screen = governor.capMs > 0 ? `${capped(governor) ? 'capped ' : ''}${one(governor.capMs)} ms` : 'not timed';
  return [
    `${whole(stats.fps)} fps · ${one(stats.meanMs)} ms · work ${one(stats.workMs)} ms`,
    `5 s: half ${whole(stats.p50)} · 95% ${whole(stats.p95)} · 99% ${whole(stats.p99)} · worst ${whole(stats.worstMs)} ms`,
    `late ${whole(stats.lateShare * 100)}% · hitches ${stats.hitches} · ${state}`,
    `level ${governor.level + 1}/${ladder.length} ${preference} · changes ${governor.changes} · blanks ${governor.probes}`,
    levelWords(ladder[governor.level]),
    `budget ${one(budgetMs(governor))} ms · screen ${screen} · ${Math.round(innerWidth)}×${Math.round(innerHeight)} @${window.devicePixelRatio || 1}`,
  ].join('\n');
}

/** Every frame. */
export function updatePerf(dt) {
  const wanted = !!(game.settings && game.settings.perf && game.picture);
  if (wanted !== shown) {
    shown = wanted;
    if (!box) box = document.body.appendChild(el('pre', '', '', { id: 'perf', 'aria-hidden': 'true' }));
    box.hidden = !shown;
    wait = 0;
  }
  if (!shown) return;
  wait -= dt;
  if (wait > 0) return;
  wait = EVERY_S;
  box.textContent = lines();
}
