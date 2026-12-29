// The tips of the first flights, on the message line. How to fly and shoot comes at once. The one about rockets fits
// what is marked: a drone and something on the ground want them used differently. In the endless world, where both are
// about, it waits until something is marked and near, and is taken back when the mark goes over to the other kind.
import { IS_TOUCH } from '../engine/gfx.js';
import { on, emit } from './bus.js';
import { game } from './state.js';
import { rocketTip } from '../model/tips.js';

const FIRST_FLIGHT = IS_TOUCH
  ? ['Hold ▲ to lift off. Then put a thumb anywhere on the view: push up to go faster, sideways to turn.',
    'The gun aims itself at the marked target. No red bracket? Tap Tgt first. Then close in and hold Gun.']
  : ['Hold R to lift off. W speeds up, S slows down, A and D turn. Or drag anywhere on the view with the mouse.',
    'The gun aims itself at the marked target. No red bracket? Press T first. Then close in and hold Space.'];
const NEAR_M = { air: 3000, ground: 5000 }, LOOK_S = 0.5;
const wait = { air: false, ground: false, up: '', kind: '', t: 0 };
const say = kind => rocketTip(kind, game.settings.aim, IS_TOUCH);

export function initTips() {
  on('firstflight', () => {
    FIRST_FLIGHT.forEach(text => emit('msg', text));
    const inWorld = Boolean(game.sim && game.sim.front);
    Object.assign(wait, { air: inWorld, ground: inWorld, up: '', kind: '' });
    if (!inWorld) emit('msg', say('air'));
  });
}
/** Every frame; looks twice a second. */
export function updateTips(dt) {
  if (!wait.air && !wait.ground && !wait.up) return;
  const { sim } = game;
  if (game.mode !== 'flight' || !sim || !sim.front) { wait.air = wait.ground = false; wait.up = ''; return; }
  if (game.paused || (wait.t -= dt) > 0) return;
  wait.t = LOOK_S;
  const { heli } = sim, ent = heli.targetId && !heli.landed ? sim.ents.find(one => one.id === heli.targetId && one.alive) : null;
  if (!ent) return;
  const kind = ent.cls === 'air' ? 'air' : 'ground';
  if (wait.up && wait.kind !== kind) { emit('unmsg', wait.up); wait.up = ''; }
  if (!wait[kind] || Math.hypot(ent.x - heli.x, ent.z - heli.z) > NEAR_M[kind]) return;
  wait[kind] = false;
  wait.kind = kind;
  wait.up = say(kind);
  emit('msg', wait.up);
}
