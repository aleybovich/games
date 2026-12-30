// Choose the map before any model projects a place.
import { chooseOnce } from './model/region.js';
import { FRONT_KEY } from './regions/list.js';
import { storage } from './game/storage.js';

const regions = new Map([
  ['south', async () => (await import('./regions/south/index.js')).south],
  ['kharkiv', async () => (await import('./regions/kharkiv/index.js')).kharkiv],
  ['donbas', async () => (await import('./regions/donbas/index.js')).donbas],
  ['test', async () => (await import('./regions/test/index.js')).test],
]);

try {
  const fields = new URLSearchParams(location.hash?.slice(1));
  const requested = fields.get('region') || storage.getItem(FRONT_KEY);
  // (the test region is made up, for the checks alone: #test=1&region=test)
  const id = regions.has(requested) && (requested !== 'test' || fields.get('test') === '1') ? requested : 'south';
  const data = await regions.get(id)();
  if (data.id !== id) throw new Error('Wrong region: ' + data.id);
  chooseOnce(data);
  await import('./main.js');
} catch (error) {
  globalThis.cannotRun?.();
  throw error;
}
