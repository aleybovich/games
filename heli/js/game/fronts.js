// Which front is played, and which of them are on the device already.
import { FRONTS, FRONT_KEY } from '../regions/list.js';
import { current } from '../model/region.js';
import { storage, lasting } from './storage.js';

/**
 * Opens the page anew on another front. The war on this one is kept, and goes on when the player comes back.
 * Returns false, and stays, where that front is not on the device and cannot be fetched.
 */
export async function openFront(id) {
  try {
    for (const file of FRONTS.find(front => front.id === id).files) if (!(await fetch(file)).ok) return false;
  } catch (error) { return false; }
  const fields = new URLSearchParams(location.hash.slice(1));
  if (lasting) { storage.setItem(FRONT_KEY, id); fields.delete('region'); } else fields.set('region', id);
  const hash = fields.toString();
  history.replaceState(null, '', hash ? '#' + hash : location.pathname + location.search);
  location.reload();
  return true;
}

const has = async file => !!(await caches.match(new URL(file, location.href).href));
/** Calls back with { id: 'here' | 'saving' | 'away' } for every front, now and whenever that changes. */
export async function keepFronts(tell) {
  const states = Object.fromEntries(FRONTS.map(front => [front.id, front.files.length && front.id !== current().id ? 'away' : 'here']));
  let away = FRONTS.filter(front => states[front.id] === 'away');
  try {
    for (const front of away) if ((await Promise.all(front.files.map(has))).every(Boolean)) states[front.id] = 'here';
  } catch (error) { /* no store of files: nothing is kept */ }
  tell(states);
  away = away.filter(front => states[front.id] === 'away');
  // On the home screen the game is an app, and an app is all there without a network. In a browser's tab a front is
  // fetched when it is opened. What the page fetches the worker keeps (sw.js), so it has to be there first.
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!installed || !away.length || !navigator.serviceWorker || navigator.connection?.saveData) return;
  if (!navigator.serviceWorker.controller) await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  for (const front of away) {
    states[front.id] = 'saving'; tell(states);
    try {
      for (const file of front.files) if (!await has(file)) {
        const answer = await fetch(file);
        if (!answer.ok) throw new Error(String(answer.status));
        await answer.arrayBuffer();
      }
      states[front.id] = 'here';
    } catch (error) { states[front.id] = 'away'; }        // (the next start goes on where this one stopped)
    tell(states);
  }
}
