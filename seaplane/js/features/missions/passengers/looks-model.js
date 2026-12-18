// What passengers look like: the survivors' people (rescue/look-model.js: skin, hair, clothes and build, no two of a
// party alike) without the life jacket, about half of them with a day pack in one of a few colours. Pure.
import { PASSENGERS } from '../config.js';
import { crowdLooks } from '../rescue/look-model.js';

/** The share of passengers with a day pack on their back, and its colours. */
export const PACK_SHARE = PASSENGERS.PACK_SHARE;
const PACKS = Object.freeze([0x3f5f3a, 0x2f4f7a, 0x8a3a2e, 0x5a4a3a, 0xc9822a, 0x3a3d44]);

/** passengerLooks(count, rand) -> crowdLooks() with jacket: false, bag: 'backpack' | null and bagColor. */
export function passengerLooks(count, rand) {
  return crowdLooks(count, rand).map(look => {
    const packed = rand() < PACK_SHARE;
    const bagColor = PACKS[Math.min(PACKS.length - 1, Math.floor(rand() * PACKS.length))];
    return Object.assign(look, { jacket: false, bag: packed ? 'backpack' : null, bagColor });
  });
}
