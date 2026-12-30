// One map per page. The first model to use it fixes the choice.
import { south } from '../regions/south/index.js';

export let region = south;
let sealed = false;

export function chooseOnce(data) {
  if (sealed) throw new Error('Region already chosen');
  region = data;
  sealed = true;
}

export function current() {
  sealed = true;
  return region;
}
