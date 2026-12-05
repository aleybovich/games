// The hangar's numbers (PLAN 1.2): the aircraft types and the upgrades money buys. The effects quoted
// to the pilot are measured in the flight physics with tools/measure-fit.mjs: run it after a change here.
// _USD dollars, _KG kilograms.

/**
 * Aircraft types. cargoKg and seats are what a board offers the type (the heaviest supply load, the
 * most passengers). fit is what differs from the standard airframe (aircraft.fit, ARCHITECTURE 4.13):
 * nothing for the Beaver, which is the aircraft every other mode flies.
 * The Otter carries twice the load and cruises faster, but is heavy: fully loaded it needs about a
 * third more water than a loaded Beaver (measured: 640 m against 480 m, flaps 15, still air), so the
 * short bays want a lighter job, more flap or a headwind. It keeps the Beaver's tank.
 */
export const PLANES = {
  beaver: {
    id: 'beaver',
    name: 'Beaver',
    priceUsd: 0,
    cargoKg: 400,
    seats: 4,
    effect: '400 kg or 4 seats. Gets out of the shortest bays.',
    fit: {},
  },
  otter: {
    id: 'otter',
    name: 'Otter',
    priceUsd: 15000,
    cargoKg: 800,
    seats: 8,
    effect: '800 kg or 8 seats, 13 kt faster. Needs a third more water.',
    fit: { emptyMassKg: 2000, maxTakeoffMassKg: 3150, maxCargoKg: 1000, powerScale: 1.36, liftScale: 1.1, dragScale: 0.85 },
  },
};
/** The aircraft a journey starts with. */
export const START_PLANE = 'beaver';

/**
 * Upgrades, in the order the hangar lists them. They stay fitted when the pilot changes aircraft.
 * boardJobs: more jobs on every board; cargoKg: more load (and as much more take-off weight);
 * power, lift, drag: factors on the airframe's scales.
 */
export const UPGRADES = [
  { id: 'radio', name: 'Dispatch radio', priceUsd: 1200, effect: 'Two more jobs on every board.', boardJobs: 2 },
  { id: 'pod', name: 'Cargo pod', priceUsd: 1500, effect: 'Carries 150 kg more: bigger loads, bigger pay.', cargoKg: 150 },
  { id: 'fairings', name: 'Speed fairings', priceUsd: 2000, effect: 'Less drag: cruises about 5 kt faster.', drag: 0.85 },
  { id: 'prop', name: 'Three-blade propeller', priceUsd: 2500, effect: 'More pull: take-off run 15% shorter, 5 kt faster.', power: 1.12 },
  { id: 'stol', name: 'STOL kit', priceUsd: 3500, effect: 'Lifts off 5 kt slower: shorter take-offs, gentler landings.', lift: 1.15 },
];
