// Which front is played, and which of them are on the device already.
import { FRONTS, FRONT_KEY } from '../regions/list.js';
import { game } from './state.js';
import { storage, lasting } from './storage.js';

const has = async file => !!(await caches.match(new URL(file, location.href).href));
/** Fetches a file to its end: the worker keeps a copy of what goes by (sw.js). */
async function load(file) {
  const answer = await fetch(file);
  // (a network that asks to sign in answers everything with a page of its own)
  if (!answer.ok || /html/i.test(answer.headers.get('content-type'))) throw new Error(`${file}: ${answer.status}`);
  await answer.arrayBuffer();
}

/**
 * Opens the page anew on another front. The war on this one is kept, and goes on when the player comes back.
 * Returns false, and stays, where that front is not on the device and cannot be fetched.
 */
export async function openFront(id) {
  try { for (const file of FRONTS.find(front => front.id === id).files) await load(file); } catch (error) { return false; }
  if (game.mode !== 'title' && game.map) return true;      // (the player did not wait and flies: the map is here for the next time)
  const fields = new URLSearchParams(location.hash.slice(1));
  fields.delete('region');
  try { if (!lasting) throw new Error('nothing is kept here'); storage.setItem(FRONT_KEY, id); } catch (error) { fields.set('region', id); }
  const hash = fields.toString();
  history.replaceState(null, '', hash ? '#' + hash : location.pathname + location.search);
  location.reload();
  return true;
}

/** Calls back with { id: 'here' | 'saving' | 'away' } for every front, now and whenever that changes. */
export async function keepFronts(tell) {
  const states = Object.fromEntries(FRONTS.map(front => [front.id, front.files.length ? 'away' : 'here']));
  const look = async front => { if ((await Promise.all(front.files.map(has))).every(Boolean)) states[front.id] = 'here'; };
  try { for (const front of FRONTS) await look(front); } catch (error) { /* no store of files: nothing is kept */ }
  tell(states);
  const away = FRONTS.filter(front => states[front.id] === 'away');
  // On the home screen the game is an app, and an app is all there without a network. In a browser's tab a front is
  // fetched when it is opened. The worker has to be there first.
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!installed || !away.length || !navigator.serviceWorker || navigator.connection?.saveData) return;
  if (!navigator.serviceWorker.controller) await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  for (const front of away) {
    states[front.id] = 'saving'; tell(states);
    try {
      for (const file of front.files) if (!await has(file)) await load(file);
      // the copies are written a little after the files have come
      for (let i = 0; i < 40 && states[front.id] !== 'here'; i++) { await new Promise(resolve => setTimeout(resolve, 250)); await look(front); }
    } catch (error) { /* the next start goes on where this one stopped */ }
    if (states[front.id] !== 'here') states[front.id] = 'away';
    tell(states);
  }
}
