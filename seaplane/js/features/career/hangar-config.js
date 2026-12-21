// The hangar's numbers (PLAN 1.2, PLAN 59): the aircraft types, the fleet, and the upgrades money buys. The effects quoted
// to the pilot were measured in the flight physics (take-off run and cruise of every item).
// _USD dollars, _KG kilograms.

/**
 * Aircraft types. priceUsd is what one more of the type costs (the fleet holds any number of each, FLEET): the
 * journey's first Beaver is its start and costs nothing. cargoKg and seats are what a board offers the type (the heaviest supply load, the
 * most passengers). fit is what differs from the standard airframe (aircraft.fit, ARCHITECTURE 4.13):
 * nothing for the Beaver, which is the aircraft every other mode flies.
 * The Sea Eagle, a twin turboprop, carries twice the load and cruises faster, but is heavy: fully loaded it
 * needs about a third more water than a loaded Beaver (measured: 640 m against 480 m, flaps 15, still air), so
 * the short bays want a lighter job, more flap or a headwind. It keeps the Beaver's tank. Its fit names its
 * airframe (js/api/airframes.js: wider floats, a 19.8 m wing, the door further aft), which the physics and the
 * people at a dock go by.
 * look is how the type is drawn (sim.aircraft.setLook, ARCHITECTURE 4.5): the Sea Eagle has a model of its own.
 * factory is the paint the type is built in, what it wears with the original paint (PAINTS `classic`): its name and
 * its colours as the model is built with them (js/core/aircraft-model.js for the Beaver, SEA_EAGLE.paint in
 * js/core/aircraft-model-seaeagle.js), for the hangar's chip; swatch the two parts the chip shows, the upper one first,
 * as they lie on the aircraft (the Beaver: white with the red stripe below; the Sea Eagle: blue over white).
 * Until PLAN 52 the second aircraft was the Otter (the Beaver's model, stretched), with these same numbers:
 * RENAMED_PLANES turns a saved Otter into the Sea Eagle.
 */
export const PLANES = {
  beaver: {
    id: 'beaver',
    name: 'Beaver',
    priceUsd: 4000,
    cargoKg: 400,
    seats: 4,
    effect: '400 kg or 4 seats. Gets out of the shortest bays.',
    fit: {},
    factory: { name: 'Red & white', colors: { body: 0xdcdeda, accent: 0x9e1b1d, trim: 0xd29a32, nose: 0x1a283a } },
    swatch: ['body', 'accent'],
  },
  seaeagle: {
    id: 'seaeagle',
    name: 'Sea Eagle',
    priceUsd: 10000,
    cargoKg: 800,
    seats: 8,
    effect: 'Twin turboprop: 800 kg or 8 seats, 13 kt faster. Longer runs.',
    fit: { emptyMassKg: 2000, maxTakeoffMassKg: 3150, maxCargoKg: 1000, powerScale: 1.36, liftScale: 1.1, dragScale: 0.85, airframe: 'seaeagle' },
    look: { model: 'seaeagle' },
    factory: { name: 'Steel blue & white', colors: { body: 0xdcdeda, accent: 0x2b4866, trim: 0xd3dde4, nose: 0x1a283a } },
    swatch: ['accent', 'body'],
  },
};
/** Aircraft ids of older saves and what they are now: the Otter became the Sea Eagle (PLAN 52). */
export const RENAMED_PLANES = { otter: 'seaeagle' };
/** The aircraft a journey starts with. */
export const START_PLANE = 'beaver';

/**
 * The fleet (PLAN 59): each aircraft owned is an item of its own, { id, type, registration }, and the pilot flies one of
 * them. At most MAX_AIRCRAFT, of any types; none is sold. FIRST_REGISTRATION is the journey's first aircraft's (the one
 * painted on the player's model, sim.aircraft.registration()); every later one is of its family with the last letter
 * changed (company-model.js companyRegistration: C-GFLA, C-GFLB, C-GFLC, C-GFLD), never one the fleet or a Coast Air
 * pilot's aircraft has already. The hangar's save carries VERSION; a save without it lists types (`planes`) and is
 * turned into the fleet once, as it is read (hangar-model.js restoreHangar).
 */
export const FLEET = Object.freeze({ MAX_AIRCRAFT: 5, FIRST_REGISTRATION: 'C-GFLT', VERSION: 2 });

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

/**
 * Paint schemes, in the order the hangar shows them: for looks only, bought once, worn by whichever
 * aircraft is flown. colors: what replaces the type's factory paint, as 0xRRGGBB; null is the paint the model is
 * built with (`classic`: each type in its own factory colours, PLANES factory). On the Beaver body is the white,
 * accent the red stripe, fin and tips, trim the gold line, nose the cowl; on the Sea Eagle body is the white below
 * the two-tone split, the wing and the tailplane, accent the colour above the split, the fin, the tips and the
 * nacelles' tops, trim the line in it just above the split, nose the radome and the intakes. byPlane: the colours
 * on a type where the scheme is laid out differently from `colors` (paintColorsOf in hangar-model.js): Bush yellow
 * is yellow all over the Sea Eagle with a black line, Midnight dark all over with an orange line, as the top
 * colour would otherwise be their black or their orange.
 */
export const PAINT_PRICE_USD = 300;
export const PAINTS = [
  { id: 'classic', name: 'Factory colours', priceUsd: 0, colors: null },
  { id: 'ocean', name: 'Ocean blue', priceUsd: PAINT_PRICE_USD, colors: { accent: 0x1d5a8c, trim: 0x9fd3e6, nose: 0x14304a } },
  { id: 'forest', name: 'Forest green', priceUsd: PAINT_PRICE_USD, colors: { body: 0xe4dcc2, accent: 0x24573b, trim: 0xc9a24a, nose: 0x1c3024 } },
  {
    id: 'sun', name: 'Bush yellow', priceUsd: PAINT_PRICE_USD, colors: { body: 0xe2b02a, accent: 0x1b1c1f, trim: 0xf2f0ea, nose: 0x1b1c1f },
    byPlane: { seaeagle: { body: 0xe2b02a, accent: 0xe2b02a, trim: 0x1b1c1f, nose: 0x1b1c1f } },
  },
  {
    id: 'night', name: 'Midnight', priceUsd: PAINT_PRICE_USD, colors: { body: 0x2a3540, accent: 0xe0742a, trim: 0xd8dde0, nose: 0x14181d },
    byPlane: { seaeagle: { body: 0x2a3540, accent: 0x2a3540, trim: 0xe0742a, nose: 0x14181d } },
  },
];
/** The paint a journey starts with (each type's factory colours). */
export const START_PAINT = 'classic';
