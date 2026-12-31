// On the tactical map: the one thing Control suggests, marked and with its line of why along the bottom; and Two, who can
// be tapped and told what to do. map-ui.js calls it and lends it its tools (`kit`); the rules are the model's
// (model/front-advice.js, model/wingman.js).
import { WORDS } from '../model/words.js';
import { AIR, WING } from '../model/config.js';
import { GUARDS } from '../model/guard-posts.js';
import { canTake } from '../model/wingman.js';
import { adviceNow } from '../model/front-advice.js';
import { convoyAt } from '../model/front-supply.js';
import { worldToScreen } from '../model/map-model.js';

const TAU = Math.PI * 2, P = { x: 0, y: 0 }, spot = { x: 0, z: 0 };
const kept = { front: null, t: -1, advice: null };
/** Whether it is a spotter, and on the radar. */
export const spots = ent => ent.cls === 'air' && ent.alive && ent.seen && Boolean(AIR[ent.kind].spotter);
/** It still looks for one of our posts: shot down now, nothing follows (model/guard-hunt.js). */
const stillLooks = (state, ent) => Boolean(state.front) && state.front.guard.hunt.spotter === ent.id && state.front.guard.hunt.at === 'search';
export function spotterNote(state, ent) {
  if (ent.ai.mode === 'home') return 'It is flying home.';
  if (ent.ai.lost) return 'It is jammed and has lost its way.';
  const post = GUARDS.find(one => 'guard:' + one.id === ent.goalAsset), base = state.bases.find(one => 'base:' + one.id === ent.goalAsset);
  if (post && stillLooks(state, ent)) return `It looks for the ${post.name} from high up. Shoot it down before it has found it, and nothing follows.`;
  if (post) return `It has found the ${post.name}. What it called is already on the way.`;
  return `It watches ${base ? base.name : 'one of our places'} from high up. Left alone there, it calls a missile strike.`;
}
/** The nearest one to the player that still looks for a post, or null. */
function spotterNow(state) {
  let best = null, least = Infinity;
  for (const ent of state.ents) {
    if (!spots(ent) || !stillLooks(state, ent)) continue;
    const away = Math.hypot(ent.x - state.heli.x, ent.z - state.heli.z);
    if (away < least) { least = away; best = ent; }
  }
  return best && { type: 'air', id: best.id, name: AIR[best.kind].name, x: best.x, z: best.z, why: spotterNote(state, best), head: 'Spotter drone' };
}
/** What is suggested, worked out twice a second: a spotter first; a convoy where it is now. */
export function suggested(state) {
  if (!state || !state.front) return null;
  if (kept.front !== state.front || Math.abs(state.t - kept.t) > 0.5) {
    Object.assign(kept, { front: state.front, t: state.t, advice: spotterNow(state) || adviceNow(state) });
    const convoy = kept.advice && kept.advice.type === 'convoy' ? state.front.convoys.find(one => one.id === kept.advice.id) : null;
    if (convoy) { convoyAt(convoy, spot); kept.advice.x = spot.x; kept.advice.z = spot.z; }
  }
  return kept.advice;
}
/** Two rings round it, the outer one breathing, and the words. */
export function paintAdvice(ctx, v, state, time, { C, onScreen, addLabel }) {
  const advice = suggested(state);
  if (!advice || advice.type === 'air') return;                // (a spotter has its own mark)
  worldToScreen(v, advice.x, advice.z, P);
  if (!onScreen(v, P, 30)) return;
  ctx.strokeStyle = C.hud;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(P.x, P.y, 15, 0, TAU);
  ctx.stroke();
  ctx.lineWidth = 1.2;
  ctx.globalAlpha = 0.5 + 0.4 * Math.sin(time * 3);
  ctx.beginPath();
  ctx.arc(P.x, P.y, 19.5, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 1;
  addLabel('Control suggests', advice.x, advice.z, 19, 10.5, 20, C.hud, 700);
}
/** The bar along the bottom: there while something is suggested and nothing is picked. */
export function showAdvice(node, state, picked) {
  const advice = picked ? null : suggested(state), text = advice ? advice.name + '|' + advice.why : '';
  node.hidden = !advice;
  if (!advice || node.dataset.text === text) return;
  node.dataset.text = text;
  const [head, name, why] = ['span', 'b', 'i'].map(tag => document.createElement(tag));
  head.textContent = advice.head || 'Control suggests';
  name.textContent = advice.name;
  why.textContent = advice.why;
  node.replaceChildren(head, name, why);
}

// ---- Two ----------------------------------------------------------------------------------------------------------

export const TWO_ROWS = [['doing', 'Does'], ['hull', 'Hull'], ['rounds', 'Rounds'], ['dist', 'Distance']];
const share = (part, whole) => `${Math.max(1, Math.round(part / whole * 100))} %`;
/** Fills the panel's rows for Two; returns the note under them. */
export function describeTwo(state, put) {
  const { wing } = state;
  put('eyebrow', 'Your wingman');
  const prey = wing.prey ? state.ents.find(ent => ent.id === wing.prey) : null;
  put('doing', wing.mode === 'pad' ? 'Rearms on the pad' : wing.mode === 'home' ? 'Flies to a base to rearm' : prey ? 'Goes for the ' + AIR[prey.kind].name : wing.order === 'guard' ? 'Guards ' + wing.post.name : wing.order === 'stay' ? 'Comes along with you' : 'Defends ' + WORDS.home);
  put('hull', share(wing.hp, 100));
  put('rounds', share(wing.gun, WING.ROUNDS));
  return wing.order === 'stay' ? 'It takes the guards, then the launchers, where you attack. It keeps out of the reach of the big radar missiles, and flies home when it is hurt or empty.'
    : wing.order === 'guard' ? 'It stops slow drones that come for that place.' : 'It goes for slow drones over our side by itself. Told to come along, it attacks with you.';
}
const PLACES = new Set(['site', 'radar', 'dump', 'guns', 'convoy', 'attack', 'two']);
/** What Two can be told with this picked, in the endless world: [[words, order, goal]]. goal: what of it Two can guard, or ''. id: the contact's. */
export function ordersFor(state, type, goal, id = 0) {
  const { wing } = state, list = [], along = ['Two: come along', 'stay', ''], coast = ['Two: defend ' + WORDS.home, 'hunt', ''];
  if (type === 'air') {
    if (wing.prey === id) list.push(['Call Two off it', 'take', 0]);
    else if (canTake(state.ents.find(ent => ent.id === id))) list.push(['Send Two after it', 'take', id]);
  } else if (goal) list.push(wing.post && wing.post.goal === goal ? coast : ['Send Two', 'guard', goal]);
  else if (PLACES.has(type)) {
    if (wing.order !== 'stay') list.push(along);
    if (wing.order !== 'hunt') list.push(coast);
  }
  return list;
}
