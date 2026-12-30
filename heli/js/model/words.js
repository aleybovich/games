// The words that a region has its own of: names, and how many there are of something. What it does not say itself is
// said without either. Pure data.
import { current } from './region.js';

const { label, words } = current();
export const WORDS = {
  home: 'our side',                       // what Two defends
  cities: label,                          // the title
  span: label,                            // the map's heading
  lede: 'The drones come every night. One helicopter, a gun, four missiles and a map to defend.',
  // the briefing of the endless front
  goals: 'our towns and what keeps them going',
  behind: 'ammunition dumps, and radars watch',
  bases: 'The bases near the front',
  // the help
  dumps: 'the dumps',
  radars: 'Each radar warns',
  basesHelp: 'Land on any base to rearm, refuel and repair. Closer to the front are rearm points: ammunition, missiles and fuel, but no repairs.',
  quick: 'on a rearm point or in a field',
  batteries: 'missile batteries',
  jammers: 'Stations with a mast take',
  struck: 'one of the bases near it',
  sceneBases: ['FARP', 'Airfield'],
  frontLine: '',                          // whose front line it is, and of which day
  ...words,
};
