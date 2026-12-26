// The frame rate read-out: a few small lines on the flight screen for a device nobody else can see, switched on in
// Settings. It says how fast frames come, how the governor of the picture judges them, and what every lever of the
// picture is at now, so a player can read the numbers out. Written twice a second, and nothing at all while off.
import { game } from '../game/state.js';
import { GOVERNOR, budgetMs, capped } from '../model/governor.js';
import { levelWords } from '../model/quality-levels.js';
import { el } from './dom.js';

const EVERY_S = 0.5;
const VERDICT_WORDS = ['measuring', 'holds', 'in between', 'too slow', 'far too slow'];
const SCENERY = { low: 'light', high: 'full' };

let box = null, wait = 0, shown = false;

const one = value => value.toFixed(1);
const whole = value => String(Math.round(value));
/** A percentile: frames are counted up to a length, and longer ones only as "longer". */
const upTo = value => (value >= GOVERNOR.HIST_MS - 1 ? `${GOVERNOR.HIST_MS - 1}+` : whole(value));

function lines() {
  const picture = game.picture, { ladder, governor, preference } = picture;
  const stats = governor.stats;
  const state = governor.frozen ? 'held by hand' : VERDICT_WORDS[governor.verdict];
  const screen = governor.capMs > 0 ? `${capped(governor) ? 'capped ' : ''}${one(governor.capMs)} ms` : 'not timed';
  return [
    `${whole(stats.fps)} fps · ${one(stats.meanMs)} ms · work ${one(stats.workMs)} ms`,
    `50% ${upTo(stats.p50)} · 95% ${upTo(stats.p95)} · 99% ${upTo(stats.p99)} · max ${whole(stats.worstMs)} ms`,
    `long ${whole(stats.longShare * 100)}% · hitches ${stats.hitches} · ${state}`,
    `level ${governor.level + 1}/${ladder.length} ${preference} · changes ${governor.changes} · blanks ${governor.probes}`,
    levelWords(ladder[governor.level]),
    `budget ${one(budgetMs(governor))} ms · screen ${screen}`,
    `${Math.round(innerWidth)}×${Math.round(innerHeight)} @${window.devicePixelRatio || 1} · ${SCENERY[picture.build]} scenery${picture.heavy ? ` (full: ${picture.heavy})` : ''}`,
    `${game.settings.buildings === 'plain' ? 'plain' : `detailed, ${game.settings.detail === 'near' ? 'near' : 'far'},`} buildings`,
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
