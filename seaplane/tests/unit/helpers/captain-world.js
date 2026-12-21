// A small made-up coast for Coast Air's captains in unit tests (tests/unit/career-captain.test.js, career-company.test.js):
// five docks, a board per dock given by the test, the ferry's km 1.2 times berth to berth (none back from Heron Arm to
// home), and every dock found but "LOST".
import { HOLD_MAX_S } from '../../../js/features/career/company-config.js';

export const HOME = { id: 'home', name: 'Home dock', x: 0, z: 0 };
export const FOSSLI = { id: '6,-2', name: 'Fossli Landing', x: 0, z: -6000 };
export const HERON = { id: '2,3', name: 'Heron Arm', x: 3000, z: 0 };
export const SEAL = { id: '-4,2', name: 'Seal Harbour', x: -4000, z: 3000 };
export const LOST = { id: '9,9', name: 'Not found', x: 2000, z: 2000 };
/** The ferry's km between docks found: 1.2 times berth to berth, except Heron Arm, which cannot be flown back to home. */
export function routeKmOf(fromId, toId) {
  const docks = [HOME, FOSSLI, HERON, SEAL, LOST];
  const a = docks.find(d => d.id === fromId);
  const b = docks.find(d => d.id === toId);
  if (fromId === HERON.id && toId === HOME.id) return null;
  return Math.round(Math.hypot(a.x - b.x, a.z - b.z) * 1.2 / 10) / 100;
}

/** A card of a board (job-model.js's shape). */
export function card(place, origin, dest, over) {
  const distanceKm = Math.round(Math.hypot(dest.x - origin.x, dest.z - origin.z) / 100) / 10;
  return Object.assign({
    id: origin.id + '/0/' + place, kind: 'passengers', origin, dest, distanceKm, kg: 255, seats: 3, goods: '3 anglers',
    label: 'Passengers', special: false, newPlace: false, pay: 300,
  }, over);
}

/** The facts a captain decides by: boards by dock id, home, Fossli and Seal found (not "LOST"), routeKmOf. */
export function factsWith(boards, over) {
  return Object.assign({
    docks: [HOME, FOSSLI, HERON, SEAL],
    board: dock => (dock.id in boards ? boards[dock.id] : []),
    found: id => id !== LOST.id,
    routeKm: routeKmOf,
    type: 'beaver',
    holdMaxS: HOLD_MAX_S,
    claim: () => true,
  }, over);
}

