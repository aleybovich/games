// The day in the endless world: what was stopped and what got through, what was hit on both sides, told in a few words
// when the next one begins, and what comes back when. Pure.
//
//   front.day   the one that is running: { n (its number; 0: not begun), stopped (drones, by anybody: weapons.js), leaks
//               (state.leaks when it began), ours: [ids of our places and bases that were hit], theirs: { kind: how many
//               of them were destroyed: front-units.js rile }, hp: { id: of our places, a second ago }, shut (the base closed then) }
//   front.word  the one before: { n, stopped, through, ours, theirs }, or null
import { WORLD } from './config.js';
import { ASSETS, BASES, BATTERIES, DUMPS, LAUNCH_SITES, RADARS } from './places.js';
import { radio } from './spawn.js';
import { batteryFacts, count, dumpFacts, playTime, radarFacts, siteFacts } from './front-words.js';

export const newDay = () => ({ n: 0, stopped: 0, leaks: 0, ours: [], theirs: {}, hp: {}, shut: '' });
export const dayOf = front => Math.floor((WORLD.FIRST_HOUR + front.hours) / 24) + 1;
const shutBase = front => (front.shut ? front.shut.base : '');
function begin(state) {
  const { front } = state;
  front.day = { ...newDay(), n: dayOf(front), leaks: state.leaks, shut: shutBase(front) };
  for (const asset of state.assets) front.day.hp[asset.id] = asset.hp;
}
const through = state => Math.max(0, state.leaks - state.front.day.leaks);
/** Once a second: who has been hit since; and at midnight the word on the day that is over. */
export function tickDay(state, quietly = false) {
  const { front } = state;
  if (!front.day.n) begin(state);
  const { day } = front, hit = id => { if (!day.ours.includes(id)) day.ours.push(id); };
  for (const asset of state.assets) {
    if (asset.hp < day.hp[asset.id]) hit(asset.id);
    day.hp[asset.id] = asset.hp;
  }
  if (shutBase(front) && shutBase(front) !== day.shut) hit(shutBase(front));
  day.shut = shutBase(front);
  if (day.n === dayOf(front)) return;
  front.word = { n: day.n, stopped: day.stopped, through: through(state), ours: day.ours, theirs: day.theirs };
  begin(state);
  if (!quietly) radio(state, spoken(front, front.word));
}

// ---- in words -----------------------------------------------------------------------------------------------------

const NAMES = [['launcher', 'launcher'], ['radar', 'radar'], ['tor', 'Tor'], ['pantsir', 'Pantsir'], ['artillery', 'howitzer'], ['depot', 'store', 'stores'], ['truck', 'lorry', 'lorries'], ['tank', 'tank'], ['ifv', 'BMP'], ['gunpit', 'field gun'], ['mortar', 'mortar'], ['nest', 'machine-gun post']];
const listed = list => (list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0] || '');
const nameOf = id => [...ASSETS, ...BASES].find(one => one.id === id).name;
/** What they lost, the big things by name and the rest as guards; '' for nothing. */
export function theirLosses(theirs) {
  let rest = 0;
  for (const kind of Object.keys(theirs)) if (!NAMES.some(([known]) => known === kind)) rest += theirs[kind];
  const list = NAMES.filter(([kind]) => theirs[kind]).map(([kind, one, many]) => count(theirs[kind], one, many));
  if (rest) list.push(count(rest, 'guard'));
  return listed(list);
}
function ourHits(ours, most) {
  const names = ours.slice(0, most).map(nameOf);
  return listed(ours.length > most ? [...names, `${ours.length - most} more`] : names);
}
const drones = ({ stopped, through: passed }) => (stopped || passed ? `${stopped} stopped, ${passed} got through` : 'none came');
function spoken(front, word) {
  const lost = theirLosses(word.theirs), hit = ourHits(word.ours, 2), next = comingBack(front)[0];
  return `Control: day ${word.n} is over. Drones: ${drones(word)}. ${hit ? 'They hit ' + hit : 'Nothing of ours was hit'}. ${lost ? 'They lost ' + lost : 'They lost nothing on the ground'}.`
    + (next ? ` Next to come back: ${next.name}, in ${playTime(next.hours)} at the earliest.` : '');
}
/** What of theirs that is out comes back first, when nobody stops it: [{ name, hours }]. */
export function comingBack(front) {
  const list = [], add = (name, hours) => { if (Number.isFinite(hours)) list.push({ name, hours }); };
  LAUNCH_SITES.forEach((place, i) => { const facts = siteFacts(front, i); if (!facts.launchers) add('launch site ' + place.name, facts.back); });
  RADARS.forEach((place, i) => { const facts = radarFacts(front, i); if (!facts.up) add(place.name, facts.back); });
  DUMPS.forEach((place, i) => { const facts = dumpFacts(front, i); if (facts.out) add(place.name, facts.back); });
  BATTERIES.forEach((place, b) => { const facts = batteryFacts(front, b); if (!facts.guns) add(place.name, facts.back); });
  return list.sort((a, b) => a.hours - b.hours);
}
/** Rows for the pause menu and Continue: today, the day before, and what comes back when: [[name, value, bad]]. */
export function dayLines(state) {
  const { front } = state, { day, word } = front, rows = [];
  if (day.n) rows.push(['Drones today', drones({ stopped: day.stopped, through: through(state) }), false]);
  if (word) {
    rows.push([`Drones on day ${word.n}`, drones(word), false]);
    rows.push([`Hit on day ${word.n}`, ourHits(word.ours, 4) || 'nothing of ours', word.ours.length > 0]);
    rows.push([`They lost on day ${word.n}`, theirLosses(word.theirs) || 'nothing on the ground', false]);
  }
  for (const { name, hours } of comingBack(front).slice(0, 3)) rows.push([`${name[0].toUpperCase()}${name.slice(1)} back`, `in ${playTime(hours)} at the earliest`, false]);
  return rows;
}
