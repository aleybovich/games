// Work mode (career) tunables, W1: cabin names and discovery. Units are in the names:
// _M metres, _MPS metres per second, _S seconds, _PX CSS pixels (times the map's view.unit).

/* ------------------------------- saving ------------------------------- */

/** Store key (sim.store adds the ff. prefix) and the version of the saved object. */
export const STORE_KEY = 'career';
export const SAVE_VERSION = 1;

/* ------------------------------ discovery ----------------------------- */

/**
 * Tasks in which taxiing up to a berth discovers the cabin: free flight (it gives exploring a point)
 * and the work mode's own task (W2). Missions are left alone: no banner over their objectives, and
 * a cabin is only found by someone who went there to look.
 */
export const DISCOVERY_TASK_IDS = ['free', 'career'];

/**
 * "At the berth": afloat within this of the berth point (the aircraft's centre; the berth has 9 m
 * of clear water all round and the dock ends 6 m short of it, so a pilot who taxied up to the dock
 * head is well inside), not crashed, and slower over the ground than a slow taxi.
 */
export const BERTH_RADIUS_M = 25;
export const BERTH_MAX_SPEED_MPS = 2.6; // about 5 kt
/** Held that long, so sliding past the dock at walking pace does not count, but stopping does. */
export const BERTH_DWELL_S = 1.5;

/** How long the "found" banner stays (it closes earlier on a tap). */
export const DISCOVERY_BANNER_S = 4.5;

/** Logbook entry type of a cabin found (flightlog `record`). */
export const LOG_ENTRY_TYPE = 'cabin';

/* -------------------------------- names ------------------------------- */

/**
 * A cabin's name is a root and a suffix, both from its chunk coordinates only (the cabin id), so a
 * name needs no saving and every player's coast has the same names. Both come from one lattice
 * number, n = (cx * NAME_STEP_X + cz * NAME_STEP_Z) mod (ROOTS.length * NAME_CYCLE):
 * - the root is ROOTS[n mod 80]. With these steps two chunks at most 9 chunks apart (straight
 *   line, in chunk units) never share a root, so no two cabins within 8 km have the same root;
 * - the suffix is the root's own pick from its list (a hash of the root) moved on by
 *   floor(n / 80), 0..3, so a root that comes round again 9 to 18 chunks away has another suffix:
 *   the very same name only recurs more than 18 chunks (17 km) away.
 * tests/unit/career-names.test.js checks both radii. A plain hash would now and then give
 * neighbours the same name; the lattice never does.
 *
 * CHANGING THESE LISTS OR NUMBERS RENAMES EVERY CABIN: treat them like a save format.
 */
export const NAME_STEP_X = 1;
export const NAME_STEP_Z = 89;
/** How many suffixes one root takes in turn; both suffix lists must be at least this long. */
export const NAME_CYCLE = 4;
/** Two chunks at most this far apart (straight line, in chunk units) differ in root... */
export const UNIQUE_ROOT_RADIUS_CHUNKS = 9;
/** ...and in name. */
export const UNIQUE_NAME_RADIUS_CHUNKS = 18;

/** Words of the coast; they take a water suffix ("Heron Arm"). */
export const NATURE_ROOTS = [
  'Heron', 'Alder', 'Kestrel', 'Seal', 'Juniper', 'Tern', 'Granite', 'Rowan',
  'Otter', 'Lichen', 'Osprey', 'Birch', 'Driftwood', 'Eider', 'Willow', 'Raven',
  'Cormorant', 'Fern', 'Loon', 'Spruce', 'Marten', 'Puffin', 'Cedar', 'Grouse',
  'Linnet', 'Moss', 'Lynx', 'Whimbrel', 'Gannet', 'Hazel', 'Plover', 'Aspen',
  'Curlew', 'Bracken', 'Merlin', 'Larch', 'Shag', 'Sorrel', 'Ptarmigan', 'Hemlock',
  'Guillemot', 'Crowberry', 'Wren', 'Basalt', 'Sedge', 'Cloudberry', 'Skua', 'Pine',
];
/** Old farm and family names of the coast; they take a homestead suffix ("Lindvik Cabin"). */
export const HOMESTEAD_ROOTS = [
  'Lindvik', 'Solheim', 'Brekka', 'Havbu', 'Storeng', 'Fjellby', 'Granlia', 'Bjorkli',
  'Vassbotn', 'Myrvoll', 'Strandli', 'Furuly', 'Kvitnes', 'Lauvik', 'Selvik', 'Ramsnes',
  'Tindvik', 'Hellebu', 'Ospeli', 'Ringvoll', 'Bergtun', 'Nausta', 'Svartnes', 'Holmvik',
  'Djupdal', 'Lyngbu', 'Sjoli', 'Eikrem', 'Fossli', 'Kjelvik', 'Rognes', 'Skarvik',
];
/** Every root, in lattice order: the two kinds spread evenly, so neighbouring chunks mix them. */
export const ROOTS = spreadEvenly(NATURE_ROOTS, HOMESTEAD_ROOTS);

export const WATER_SUFFIXES = ['Arm', 'Cove', 'Bay', 'Bight', 'Inlet', 'Narrows', 'Point', 'Reach', 'Sound', 'Haven'];
export const HOMESTEAD_SUFFIXES = ['Cabin', 'Landing', 'Dock', 'Camp'];

/** Mixed into the hash that picks each root's first suffix. */
export const SUFFIX_SEED = 0x5f3759df;

/* ------------------------------- nav map ------------------------------ */

/** Discovered cabins: a ring round the core's cabin square and the name beside it. Undiscovered: a "?". */
export const MAP_MARK = {
  ringRadiusPx: 5,
  ringWidthPx: 1.5,
  labelGapPx: 7,
  labelFontPx: 11,
  unknownFontPx: 10,
  outlinePx: 3,
  /** Labels stay this far inside the map's edge (canvas pixels times unit). */
  edgeMarginPx: 4,
  ring: 'rgba(255,196,92,0.95)',
  label: '#fff1d6',
  unknown: 'rgba(244,232,206,0.8)',
  outline: 'rgba(8,14,18,0.78)',
  font: '"Barlow Condensed","Arial Narrow",sans-serif',
};

/** Both lists in one, the shorter one's entries spaced evenly through the longer one's. */
function spreadEvenly(longer, shorter) {
  const out = [];
  const total = longer.length + shorter.length;
  let taken = 0;
  for (let i = 0; i < total; i++) {
    const due = Math.floor(((i + 1) * shorter.length) / total);
    if (due > taken) out.push(shorter[taken++]);
    else out.push(longer[i - taken]);
  }
  return out;
}
