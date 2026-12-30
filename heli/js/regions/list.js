// The fronts there are to choose from. Data only: a front's own files are loaded when it is opened (js/boot.js).
// megabytes: what its map weighs beside the game itself; files: that map, for keeping it before it is first opened.
const MAP = ['height.png', 'cover1.png', 'cover2.png', 'aux.png', 'lines.json', 'towns.bin'];
export const FRONTS = [
  { id: 'south', label: 'The south', megabytes: 0, files: [] },
  { id: 'kharkiv', label: 'Kharkiv', megabytes: 11, files: MAP.map(name => 'data/kharkiv/' + name) },
  { id: 'donbas', label: 'Donbas', megabytes: 11, files: MAP.map(name => 'data/donbas/' + name) },
];
/** Where the choice is kept. */
export const FRONT_KEY = 'shahedhunter.front';
