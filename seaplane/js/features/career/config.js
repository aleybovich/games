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
 * Calibrated in W3 (ARCHITECTURE 4.20) so that an early job grosses a few hundred at Standard: a supply run
 * of 190 kg over 5 km pays 100 + 25 * 5 * 1.9 = $338; two passengers over 5 km, 70 + 22 * 5 * 2 = $290.
 */
export const PAY_SUPPLY_BASE_USD = 100;
export const PAY_SUPPLY_PER_KM_PER_100KG_USD = 25;
export const PAY_PASSENGER_BASE_USD = 70;
export const PAY_PASSENGER_PER_KM_PER_SEAT_USD = 22;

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

/* ------------------------- fuel, costs, plan (W3) ------------------------ */
// The worked numbers and the reasoning: docs/ARCHITECTURE.md 4.20. _USD_PER_KG: dollars per kg of fuel.

/**
 * Work economy (PLAN 1.2, Difficulty options; rule 11), a menu setting. Relaxed, the default, pays
 * payFactor more and charges costsFactor of every cost (fuel at a pump, upkeep, fuel by boat); Standard
 * is the economy as calibrated. Owner-operator comes later.
 */
export const ECONOMY_SETTING_ID = 'workEconomy';
export const ECONOMY_SETTING_LABEL = 'Work economy';
export const ECONOMY_RELAXED = 'relaxed';
export const ECONOMY_STANDARD = 'standard';
export const ECONOMY_DEFAULT = ECONOMY_RELAXED;
export const ECONOMY_LEVELS = {
  [ECONOMY_RELAXED]: { label: 'Relaxed', payFactor: 1.3, costsFactor: 0.7 },
  [ECONOMY_STANDARD]: { label: 'Standard', payFactor: 1, costsFactor: 1 },
};

/**
 * Fuel priced by place (PLAN 1.2, Costs; Standard prices): home (the town) is cheapest. A cabin sells
 * fuel when a hash of its id falls below FUEL_CABIN_SELL_SHARE, at FUEL_CABIN_BASE_USD_PER_KG plus
 * FUEL_REMOTE_USD_PER_KG_PER_KM for every km its berth lies beyond FUEL_NEAR_KM from home, plus or minus up
 * to FUEL_JITTER_USD_PER_KG from the same hash, at most FUEL_MAX_USD_PER_KG, in steps of FUEL_PRICE_STEP_USD.
 */
export const FUEL_HOME_USD_PER_KG = 3.0;
export const FUEL_CABIN_BASE_USD_PER_KG = 3.6;
export const FUEL_REMOTE_USD_PER_KG_PER_KM = 0.25;
export const FUEL_NEAR_KM = 2;
export const FUEL_JITTER_USD_PER_KG = 0.2;
export const FUEL_MAX_USD_PER_KG = 6.0;
export const FUEL_PRICE_STEP_USD = 0.1;
export const FUEL_CABIN_SELL_SHARE = 0.6;
/** Mixed into the hash that decides a cabin's pump. */
export const FUEL_SEED = 0x2545f491;

/**
 * Fuel planning, from the aircraft as flown (measured with the harness, ARCHITECTURE 4.20): cruise at 80 %
 * power is 54.7 m/s and 81.6 kg/h, 0.415 kg per km; taxi out, take-off, climb, approach, landing and taxi in
 * add about 3 kg a leg; a route as flown is about 1.2 times the direct distance.
 */
export const PLAN_CRUISE_KG_PER_H = 81.6;
export const PLAN_KG_PER_KM = 0.42;
export const PLAN_LEG_FIXED_KG = 3;
export const PLAN_ROUTE_FACTOR = 1.2;
/** The reserve: 30 minutes of cruise (41 kg), kept in the tank, never planned to be burned. */
export const PLAN_RESERVE_MIN = 30;
/** In the air the range still keeps fuel for the approach and landing (the ring on the nav map). */
export const PLAN_LANDING_KG = 1;
/** The fuel slider moves in steps of this. */
export const PLAN_FUEL_STEP_KG = 5;

/**
 * The take-off check (PLAN 1.2, Plan screen): aircraft.estimateRun at the planned mass, flaps
 * PLAN_FLAP_NOTCH (15 degrees) and the headwind along the site's water from the low end of the forecast,
 * against the site's straight water (a cabin record's runwayM; home's is measured once along its heading).
 * Water at least PLAN_MARGIN_OK times the run is fine, at least PLAN_MARGIN_MARGINAL times marginal, less
 * short. Advice only: nothing is blocked.
 */
export const PLAN_FLAP_NOTCH = 1;
export const PLAN_FLAP_DEG = 15;
export const PLAN_MARGIN_OK = 1.5;
export const PLAN_MARGIN_MARGINAL = 1.1;
/** A cabin has at least this much straight water (the placement rule); used when a saved job does not say. */
export const WATER_MIN_M = 700;
/** Straight water is measured at most this far each way, in steps of WATER_STEP_M, sea bed at least WATER_DEPTH_M down. */
export const WATER_MAX_M = 4000;
export const WATER_STEP_M = 10;
export const WATER_DEPTH_M = 1.5;
export const KT_TO_MPS = 0.514444;

/**
 * Upkeep (PLAN 1.2, Costs; Standard): per km flown and per take-off, charged on the next pay slip.
 * A typical 5 km job (about 6 km flown, one take-off) costs 50 + 8 * 6 = $98.
 */
export const UPKEEP_USD_PER_KM = 8;
export const UPKEEP_USD_PER_TAKEOFF = 50;

/**
 * Out of fuel and stopped on the water: a boat brings EMERGENCY_FUEL_KG at EMERGENCY_FUEL_USD_PER_KG plus
 * EMERGENCY_CALLOUT_USD (Standard). No crash, no game over: it is charged even into the red.
 */
export const EMERGENCY_FUEL_KG = 40;
export const EMERGENCY_FUEL_USD_PER_KG = 12;
export const EMERGENCY_CALLOUT_USD = 150;
/** "Stopped": slower than this over the ground. */
export const EMERGENCY_MAX_SPEED_MPS = 1.5;
/** "Empty": less than this in the tank. */
export const EMPTY_FUEL_KG = 0.5;

/**
 * Money below zero (PLAN 1.2, Failure and risk), the least before W6: fuel at a pump may be bought down to
 * -OVERDRAFT_LIMIT_USD; upkeep and fuel by boat are charged whatever the balance. No fees yet.
 */
export const OVERDRAFT_LIMIT_USD = 1500;

/** The range ring on the nav map (work, Fuel & weight Real): the fuel down to the reserve, from the aircraft. */
export const RANGE_RING = {
  widthPx: 1.5,
  dashPx: 6,
  fontPx: 11,
  color: 'rgba(99,224,138,0.9)',
  low: 'rgba(255,178,62,0.95)',
  outline: 'rgba(8,14,18,0.78)',
  font: '"Barlow Condensed","Arial Narrow",sans-serif',
};
/** Below this range (km) the ring turns amber. */
export const RANGE_LOW_KM = 5;

/** The plan screen's mini chart: canvas size (CSS px), land samples across it, and its colours. */
export const PLAN_CHART = {
  sizePx: 168,
  samples: 56,
  marginShare: 0.28,
  minRadiusM: 1500,
  water: '#12303b',
  land: '#3b4a3a',
  route: '#ff5fd2',
  dock: '#6fe0ff',
  dest: '#ff5fd2',
  ring: 'rgba(99,224,138,0.9)',
  reserve: 'rgba(99,224,138,0.35)',
  wind: '#eef4f6',
  text: '#eef4f6',
  outline: 'rgba(8,14,18,0.8)',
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
