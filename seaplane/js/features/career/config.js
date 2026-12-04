// Work mode (career) tunables, W1: cabin names and discovery; W2: the work loop (clock, boards,
// jobs, pay, saving). Units are in the names: _M metres, _MPS metres per second, _S seconds,
// _H game hours, _KG kilograms, _USD dollars, _PX CSS pixels (times the map's view.unit).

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

/* ------------------------------ work (W2) ----------------------------- */

/** The task id of the work mode (the menu tab "Work"; PLAN 1.2: the code name stays `career`). */
export const WORK_TASK_ID = 'career';
/** The menu section (tab) of the work mode. */
export const WORK_TAB_ID = 'career';
export const WORK_TAB_TITLE = 'Work';
/** Version of the work part of the save (`work` inside the career object). */
export const WORK_VERSION = 1;

/** Money at the first start: enough for a tank of fuel and some slack once fuel is sold (W3). */
export const START_MONEY_USD = 1000;
/** Work flies the pilot alone (the default crew of 160 kg is pilot and one); passengers come aboard as fixed loads. */
export const CREW_KG = 80;
/** One passenger with hand luggage. */
export const PASSENGER_KG = 85;

/**
 * The game clock (PLAN 1.2 rule 4): hour of day, running only while the work task flies (not in the
 * menu), CLOCK_RATE game seconds per simulated second. The first start is at CLOCK_START_HOUR.
 * Nothing is paid or charged by time; the clock only moves the boards (and, later, the sun).
 */
export const CLOCK_RATE = 4;
export const CLOCK_START_HOUR = 8;

/** Home: the dock every task starts from (sim.world.home), a site with a board like any cabin. */
export const HOME_SITE_ID = 'home';
export const HOME_SITE_NAME = 'Home dock';

/**
 * Boards (PLAN 1.2 rule 10). A board has BOARD_LANES places. Lane i posts one job per slot of
 * BOARD_SLOT_H game hours; the lanes' slots are staggered by BOARD_SLOT_H / BOARD_LANES, so jobs
 * come and go one at a time. The first BOARD_STEADY_LANES lanes always hold a job (it stays the
 * whole slot and the next one is posted as it goes), so a board shows at least that many; each of
 * the others posts with BOARD_EXTRA_CHANCE, up to BOARD_EXTRA_DELAY_H into its slot, and stays at
 * least BOARD_EXTRA_MIN_OPEN_H, never past the slot's end. So 3 to 6 jobs, each "open" up to 4 h.
 * Every job is drawn from (career seed, site id, lane, slot): a reload or a rewind never rerolls it.
 */
export const BOARD_LANES = 6;
export const BOARD_STEADY_LANES = 3;
export const BOARD_SLOT_H = 4;
export const BOARD_EXTRA_CHANCE = 0.6;
export const BOARD_EXTRA_DELAY_H = 1.5;
export const BOARD_EXTRA_MIN_OPEN_H = 1;
/** Share of passenger jobs; the rest are supply runs. */
export const BOARD_PASSENGER_SHARE = 0.4;
/** Jobs that left the board this recently are still listed, greyed, as "taken by another operator". */
export const BOARD_TAKEN_SHOWN_H = 0.5;
export const BOARD_TAKEN_SHOWN_MAX = 2;

/**
 * Where a board's jobs go: the cabins (found or not) and home, between these distances of the dock
 * (berth to berth). 7 km asks the core for 15 x 15 chunks (about a second in the terrain worker), once
 * per dock and session. With about one cabin per 11 km2 of coast that is 5 to 15 destinations.
 */
export const DESTINATION_RADIUS_M = 7000;
export const DESTINATION_MIN_M = 1000;

/** Supply runs: kg in steps, and what is carried. */
export const SUPPLY_MIN_KG = 60;
export const SUPPLY_MAX_KG = 320;
export const SUPPLY_STEP_KG = 10;
export const SUPPLY_GOODS = ['Groceries', 'Propane', 'Timber', 'Hardware', 'Paint and tools', 'Feed and seed'];
/** Passenger jobs: seats, and who flies (one, many). */
export const PASSENGER_MIN_SEATS = 1;
export const PASSENGER_MAX_SEATS = 4;
export const PASSENGER_KINDS = [
  ['an angler', 'anglers'], ['a hiker', 'hikers'], ['a weekender', 'weekenders'], ['a carpenter', 'carpenters'],
];
/** Cargo labels on the aircraft (aircraft.load / unload by label). */
export const SUPPLY_CARGO_LABEL = 'Supplies';
export const PASSENGER_CARGO_LABEL = 'Passengers';

/**
 * Pay (PLAN 1.2, Economy; W2 has neither multipliers nor bonuses):
 * typeBase + rate * direct km * load factor (kg / 100 for supplies, seats for passengers).
 * A supply run of 220 kg over 8 km pays 60 + 9 * 8 * 2.2 = $218; two passengers over 8 km, 40 + 10 * 8 * 2 = $200.
 */
export const PAY_SUPPLY_BASE_USD = 60;
export const PAY_SUPPLY_PER_KM_PER_100KG_USD = 9;
export const PAY_PASSENGER_BASE_USD = 40;
export const PAY_PASSENGER_PER_KM_PER_SEAT_USD = 10;

/** Saved at every board visit, acceptance, delivery and pause, and every this many seconds of work flight. */
export const SAVE_EVERY_S = 10;
/** Resuming in the air: at least this airspeed (66 kt, clean stall 56 kt) and this height above the surface. */
export const RESUME_MIN_AIRSPEED_MPS = 34;
export const RESUME_MIN_CLEARANCE_M = 20;

/** The pay slip card stays this long; the last SLIPS_KEPT slips are kept in the save. */
export const SLIP_SHOW_S = 5;
export const SLIPS_KEPT = 10;
/** Closer than this to the destination the objective says how to finish ("land and taxi to the berth"). */
export const OBJECTIVE_NEAR_M = 1500;
/** Logbook entry type of a job delivered or lost (flightlog `record`). */
export const JOB_LOG_TYPE = 'job';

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
