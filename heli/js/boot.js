// Choose the map before any model projects a place.
import { chooseOnce } from './model/region.js';

const regions = new Map([
  ['south', async () => (await import('./regions/south/index.js')).south],
]);

try {
  const fields = new URLSearchParams(location.hash?.slice(1));
  const requested = fields.get('region');
  const id = regions.has(requested) ? requested : 'south';
  const data = await regions.get(id)();
  if (data.id !== id) throw new Error('Wrong region: ' + data.id);
  chooseOnce(data);
  await import('./main.js');
} catch (error) {
  globalThis.cannotRun?.();
  throw error;
}
