// On the tactical map: the one thing Control suggests, marked and with its line of why along the bottom; and Two, who can
// be tapped and told what to do. map-ui.js calls it and lends it its tools (`kit`); the rules are the model's
// (model/front-advice.js, model/wingman.js).
import { WING } from '../model/config.js';
import { adviceNow } from '../model/front-advice.js';
import { convoyAt } from '../model/front-supply.js';
import { worldToScreen } from '../model/map-model.js';

const TAU = Math.PI * 2, P = { x: 0, y: 0 }, spot = { x: 0, z: 0 };
const kept = { front: null, t: -1, advice: null };
/** What is suggested, worked out twice a second; a convoy where it is now. */
export function suggested(state) {
  if (!state || !state.front) return null;
  if (kept.front !== state.front || Math.abs(state.t - kept.t) > 0.5) {
    Object.assign(kept, { front: state.front, t: state.t, advice: adviceNow(state) });
    const convoy = kept.advice && kept.advice.type === 'convoy' ? state.front.convoys.find(one => one.id === kept.advice.id) : null;
    if (convoy) { convoyAt(convoy, spot); kept.advice.x = spot.x; kept.advice.z = spot.z; }
  }
  return kept.advice;
}
/** Two rings round it, the outer one breathing, and the words. */
export function paintAdvice(ctx, v, state, time, { C, onScreen, addLabel }) {
  const advice = suggested(state);
  if (!advice) return;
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
  head.textContent = 'Control suggests';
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
  put('doing', wing.mode === 'pad' ? 'Rearms on the pad' : wing.mode === 'home' ? 'Flies to a base to rearm' : wing.order === 'guard' ? 'Guards ' + wing.post.name : wing.order === 'stay' ? 'Comes along with you' : 'Defends the coast');
  put('hull', share(wing.hp, 100));
  put('rounds', share(wing.gun, WING.ROUNDS));
  return wing.order === 'stay' ? 'It takes the guards, then the launchers, where you attack. It keeps out of the reach of the big radar missiles, and flies home when it is hurt or empty.'
    : wing.order === 'guard' ? 'It stops slow drones that come for that place.' : 'It goes for slow drones over our side by itself. Told to come along, it attacks with you.';
}
const PLACES = new Set(['site', 'radar', 'dump', 'guns', 'convoy', 'two']);
/** What Two can be told with this picked, in the endless world: [[words, order, goal]]. goal: what of it Two can guard, or ''. */
export function ordersFor(state, type, goal) {
  const { wing } = state, list = [], along = ['Two: come along', 'stay', ''], coast = ['Two: defend the coast', 'hunt', ''];
  if (goal) list.push(wing.post && wing.post.goal === goal ? coast : ['Send Two', 'guard', goal]);
  else if (PLACES.has(type)) {
    if (wing.order !== 'stay') list.push(along);
    if (wing.order !== 'hunt') list.push(coast);
  }
  return list;
}
