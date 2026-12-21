// Work mode (career) tunables: cabin names and discovery, then the work loop (boards, jobs, pay,
// fuel, repairs, saving). The hangar's upgrades and planes are hangar-config.js. Units are in the names:
// _M metres, _MPS metres per second, _S seconds, _KG kilograms, _USD dollars, _PX CSS pixels (times the
// map's view.unit).

/* ------------------------------- saving ------------------------------- */

/** Store key (sim.store adds the ff. prefix) and the version of the saved object. */
export const STORE_KEY = 'career';
export const SAVE_VERSION = 1;

/* ------------------------------ discovery ----------------------------- */

/**
 * Tasks in which taxiing up to a berth discovers the cabin: the work game, and the hidden test flight (the tests'
 * plain start from home). Lessons are left alone: no message during a lesson.
 */
export const DISCOVERY_TASK_IDS = ['career', 'free'];

/**
 * "At the berth": afloat within this of the berth point (the aircraft's centre; the berth has 9 m
 * of clear water all round and the dock ends 6 m short of it, so a pilot who taxied up to the dock
 * head is well inside), not crashed, and slower over the ground than a slow taxi.
 */
export const BERTH_RADIUS_M = 25;
export const BERTH_MAX_SPEED_MPS = 2.6; // about 5 kt
/** Held that long, so sliding past the dock at walking pace does not count, but stopping does. */
export const BERTH_DWELL_S = 1.5;

/**
 * An aircraft put at a dock (after a tow or a repair) is put this far ahead of the berth point, nose out. The berth
 * is 4.3 m off the fender posts of a cabin's dock and the float sterns reach 4.85 m behind the aircraft's middle:
 * at the berth point itself, tail to the dock, they would be in the dock, which pushes them out.
 */
export const PARK_AHEAD_M = 0.8;

/** How long the "found" toast stays (s). */
export const DISCOVERY_TOAST_S = 4.5;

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

/**
 * The places that are more than a cabin (the record's `kind`, js/core/cabin-sites.js) are named after what they
 * are: the chunk's root with these words before and after it ("Heron Harbour", "Lindvik Lighthouse", "MV Osprey").
 * A plain cabin keeps the name the lattice gives it.
 */
export const KIND_NAMES = {
  village: { before: '', after: ' Harbour' },
  lighthouse: { before: '', after: ' Lighthouse' },
  logging: { before: '', after: ' Timber Camp' },
  research: { before: '', after: ' Station' },
  boat: { before: 'MV ', after: '' },
};
/** What a place is called when it is found ("Village found"); a plain cabin is a "Cabin". */
export const KIND_WORDS = {
  village: 'Fishing village',
  lighthouse: 'Lighthouse station',
  logging: 'Logging camp',
  research: 'Research station',
  boat: 'Fishing boat',
};

/** Mixed into the hash that picks each root's first suffix. */
export const SUFFIX_SEED = 0x5f3759df;

/* ---------------------------- dock windsocks --------------------------- */
/**
 * A windsock on the dock of every cabin near the aircraft (in every mode: it is the wind feature's
 * windsock, hidden while the wind is off). Only chunks at least minChunkSegs detailed get one: those are
 * the chunk the aircraft is in and its neighbours (two rings at High), where a sock can be made out and
 * the dock is drawn. Never more than `max` at once. On the dock head: sideM along the head from its
 * centre (away from the lamp), backM toward the shore. `scale` is the size against the wind feature's
 * own windsock, which marks the start from afar.
 */
export const DOCK_SOCK = {
  minChunkSegs: 64,
  max: 6,
  sideM: 2.6,
  backM: 0.8,
  scale: 0.6,
};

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

/* -------------------------------- work -------------------------------- */

/** The task id of the work mode (the menu tab "Work"; PLAN 1.2: the code name stays `career`). */
export const WORK_TASK_ID = 'career';
/** The menu section (tab) of the work mode. */
export const WORK_TAB_ID = 'career';
export const WORK_TAB_TITLE = 'Work';
/** Version of the work part of the save (`work` inside the career object). 2: the simple work mode. 3: one game (events, calls). */
export const WORK_VERSION = 3;

/**
 * Money at the first start: a cushion for a first repair. Money never goes below zero: a repair, a tow or the fuel
 * on a slip charges what there is, down to $0, and the aircraft is fixed or towed anyway. With the balance pass
 * (PLAN 1.2: tools/measure-economy.mjs) the dispatch radio ($1,200) takes about three to four jobs.
 */
export const START_MONEY_USD = 300;
/** Work flies the pilot alone (the default crew of 160 kg is pilot and one); passengers come aboard as fixed loads. */
export const CREW_KG = 80;
/** One passenger with hand luggage. */
export const PASSENGER_KG = 85;

/**
 * The one difficulty option of the work mode, a menu setting (PLAN 1.2). Easy, the default, pays
 * payFactor more and halves a repair; Normal is the economy as the numbers below state it.
 */
export const LEVEL_SETTING_ID = 'workLevel';
export const LEVEL_SETTING_LABEL = 'Work';
export const LEVEL_EASY = 'easy';
export const LEVEL_NORMAL = 'normal';
export const LEVEL_DEFAULT = LEVEL_EASY;
export const LEVELS = {
  [LEVEL_EASY]: { label: 'Easy', payFactor: 1.3, repairFactor: 0.5 },
  [LEVEL_NORMAL]: { label: 'Normal', payFactor: 1, repairFactor: 1 },
};

/** Home: the dock every task starts from (sim.world.home), a site with a board like any cabin. */
export const HOME_SITE_ID = 'home';
export const HOME_SITE_NAME = 'Home dock';

/**
 * Boards. Every dock offers BOARD_JOBS jobs (the dispatch radio adds more, hangar-config.js). Each place on a
 * board is a slot that posts a new card every BOARD_SLOT_S of played time (the company's clock, which goes on
 * whoever delivers), the slots of a dock out of step with each other (posting-model.js). A card is drawn from
 * (career seed, site id, the slot's round, place on the board): the same board comes back after a reload or a
 * rewind, and the same played time gives the same boards.
 */
export const BOARD_JOBS = 3;
/** How long a card stays posted in its slot, in seconds of played time, before the slot posts a new one. */
export const BOARD_SLOT_S = 300;
/** Share of passenger jobs; the rest are supply runs. */
export const BOARD_PASSENGER_SHARE = 0.4;
/** A job is a special (pays SPECIAL_PAY_FACTOR times) with this chance; never the first on a board. */
export const SPECIAL_CHANCE = 0.15;
export const SPECIAL_PAY_FACTOR = 1.5;
/** What a special supply run or passenger flight carries. */
export const SPECIAL_GOODS = ['Medicine', 'A wedding cake', 'Film equipment', 'A generator part'];
export const SPECIAL_PASSENGERS = [
  ['a doctor', 'a medical team'], ['a bride', 'a wedding party'], ['a film maker', 'a film crew'], ['a surveyor', 'surveyors'],
];

/**
 * Where a board's jobs go: the cabins around the dock (found or not) and home, between DESTINATION_MIN_M
 * and DESTINATION_RADIUS_M (berth to berth); and, as long hauls, the cabins the pilot has found up to
 * LONG_HAUL_RADIUS_M away, so every cabin found opens new, better-paid routes. 7 km asks the core for
 * 15 x 15 chunks (about a second in the terrain worker), once per dock and session; the found cabins
 * cost no search at all.
 */
export const DESTINATION_RADIUS_M = 7000;
export const DESTINATION_MIN_M = 1000;
export const LONG_HAUL_RADIUS_M = 25000;

/** Supply runs: from SUPPLY_MIN_KG up to what the aircraft carries, in steps, and what is carried. */
export const SUPPLY_MIN_KG = 60;
export const SUPPLY_STEP_KG = 10;
export const SUPPLY_GOODS = ['Groceries', 'Propane', 'Timber', 'Hardware', 'Paint and tools', 'Feed and seed'];
/**
 * What a lighthouse station needs (it stands alone on its cape): food for the keepers, and materials to keep the
 * tower and the houses standing against the weather.
 */
export const LIGHTHOUSE_NEEDS = {
  food: ['Groceries', 'Provisions', 'Fresh water', 'Coffee and flour', 'Tinned food'],
  building: ['Cement', 'Timber', 'Roofing felt', 'Window glass', 'Paint and tools', 'Lamp parts'],
};
/** What goes to a place that is more than a cabin, by its kind, instead of SUPPLY_GOODS. */
export const KIND_GOODS = {
  village: ['Mail and parcels', 'Ice and bait', 'Groceries', 'Fishing gear', 'Engine parts', 'School books'],
  lighthouse: LIGHTHOUSE_NEEDS.food.concat(LIGHTHOUSE_NEEDS.building),
  logging: ['Chainsaw parts', 'Diesel', 'Groceries', 'Wire rope', 'Hardware'],
  research: ['Instruments', 'Sample cases', 'Batteries', 'Groceries', 'Radio parts'],
  boat: ['Ice and bait', 'Net floats', 'Engine parts', 'Groceries'],
};
/** And who flies there, instead of PASSENGER_KINDS. */
export const KIND_PASSENGERS = {
  village: [['a fisherman', 'fishermen'], ['a teacher', 'teachers'], ['a villager', 'villagers'], ['a weekender', 'weekenders']],
  lighthouse: [['a lighthouse keeper', 'lighthouse keepers'], ['an inspector', 'inspectors'], ['a mason', 'masons']],
  logging: [['a logger', 'loggers'], ['a forester', 'foresters']],
  research: [['a scientist', 'scientists'], ['a student', 'students']],
  boat: [['a deckhand', 'deckhands'], ['a skipper', 'skippers']],
};
/** Passenger jobs: who flies (one, many); from one up to the aircraft's seats. */
export const PASSENGER_KINDS = [
  ['an angler', 'anglers'], ['a hiker', 'hikers'], ['a weekender', 'weekenders'], ['a carpenter', 'carpenters'],
];
/** Cargo labels on the aircraft (aircraft.load / unload by label). */
export const SUPPLY_CARGO_LABEL = 'Supplies';
export const PASSENGER_CARGO_LABEL = 'Passengers';

/**
 * Pay at Normal: base + rate * direct km * load (kg / 100 for supplies, seats for passengers), SPECIAL_PAY_FACTOR
 * times that for a special, plus NEW_PLACE_BONUS_USD for a cabin not found yet. The card shows this one number.
 * A supply run of 230 kg over 4.5 km pays 50 + 15 * 4.5 * 2.3 = $205 ($267 at Easy).
 * Balanced in piece 10 (PLAN 1.2, "Balance"): the radio in about 4 jobs, the second aircraft (the Sea Eagle; the Otter until PLAN 52) in about 30 on Normal.
 */
export const PAY_SUPPLY_BASE_USD = 50;
export const PAY_SUPPLY_PER_KM_PER_100KG_USD = 15;
export const PAY_PASSENGER_BASE_USD = 50;
export const PAY_PASSENGER_PER_KM_PER_SEAT_USD = 14;
export const NEW_PLACE_BONUS_USD = 50;

/**
 * Bonuses on the pay slip, as shares of the job's pay. A smooth landing (the flight log's grade of the
 * last landing before UNLOAD) tips; a streak of deliveries without a crash adds STREAK_STEP per delivery
 * before this one, up to STREAK_MAX. A crash ends the streak, and a job flown with a rewind gets no tip:
 * a rewind costs nothing else.
 */
export const LANDING_TIP = { A: 0.2, B: 0.1 };
export const STREAK_STEP = 0.05;
export const STREAK_MAX = 0.25;

/**
 * Fuel is automatic (Fuel & weight Real; at Off nothing burns and nothing is charged): the tank is
 * filled at every berth and the fuel put in is one line on the next pay slip, at one price everywhere.
 */
export const FUEL_USD_PER_KG = 2;

/**
 * A crash the pilot does not rewind: the aircraft is towed to the last dock and repaired for REPAIR_USD
 * (Normal), never more than the money in hand, and the job is lost. A tow from the Work tab (stuck on a
 * beach, out of fuel) costs TOW_USD, or all the money there is when that is less, and keeps the job. Money never
 * goes below zero: no debt, no game over, nothing refused for want of money but purchases.
 */
export const REPAIR_USD = 300;
export const TOW_USD = 50;

/**
 * Special jobs (PLAN 1.2): about one card in four (never the first on a board, never a "Special") is a scenic tour
 * (sightseers over two or three sights on the way, tipped for smooth flying), a supply run (an urgent load to an
 * outpost pier with no cabin: stop at its berth) or a water bomber job (a fire on land: scoop, drop, paid by radio
 * when it is out, tipped for few drops). A rescue is a card only when a distress call reaches a dock
 * (events-model.js). Scenic tours and supply runs pay SKILL_PAY_FACTOR times the plain rate, by the length of the
 * whole route; the tip of a special job takes the place of the landing tip: SKILL_TIP_MAX of the pay for a score of
 * 100, nothing at SKILL_TIP_FROM_SCORE or below, none after a rewind. In the code a special job is a job with a
 * `skill` part (skill-model.js).
 */
export const SKILL_CHANCE = 0.25;
export const SKILL_PAY_FACTOR = 1.25;
export const SKILL_TIP_MAX = 0.3;
export const SKILL_TIP_FROM_SCORE = 50;
/** The tag on the card and the start of the objective's title. */
export const SKILL_LABELS = { scenic: 'Scenic tour', supplyrun: 'Supply run', bomber: 'Water bomber', rescue: 'Rescue' };
/** The pay line on the slip. */
export const SKILL_PAY_LABELS = { scenic: 'Scenic tour', supplyrun: 'Supply run', bomber: 'Fire out', rescue: 'Rescue flight' };
/** The tip line on the slip, before the score (a rescue has no tip). */
export const SKILL_TIP_LABELS = { scenic: 'Smooth flying', supplyrun: 'Smooth landing', bomber: 'Few drops' };
/** Scenic tours carry sightseers (one, many). */
export const SIGHTSEER_KIND = ['a sightseer', 'sightseers'];
/** Mixed into the seed of the draw that makes a card a special job, and of its plan. */
export const SKILL_SALT = 0x5c11;
export const SKILL_PLAN_SALT = 0x91a7;

/**
 * A supply run: an urgent load for an outpost pier. The pier is looked for off a shore in this ring round the
 * board's dock (m); it stands this far out from the shore's high ground and the aircraft stops within OUTPOST_STOP_M
 * of its berth (the old Supply run task's numbers). The berth, which the target marks, lies OUTPOST_BERTH_M out from
 * the pier's middle: its deck ends 13 m out, so an aircraft stopped right on the marker lies a wing's length clear.
 */
export const OUTPOST_MIN_M = 2200;
export const OUTPOST_MAX_M = 6000;
export const OUTPOST_FROM_SHORE_M = 40;
export const OUTPOST_BERTH_M = 24;
export const OUTPOST_STOP_M = 32;
export const OUTPOST_GOODS = ['Medicine', 'A generator part', 'Radio batteries', 'Survey gear', 'Pump spares', 'Winter stores'];
export const OUTPOST_NAMES = ['Outpost', 'Survey camp', 'Fish camp', 'Ranger pier', 'Logging pier', 'Weather post'];

/**
 * A water bomber job: a fire on land in this ring round the board's dock (m), on ground between these heights (m,
 * the old Water bomber task's). No load. Paid by radio when the fire is out: BOMBER_BASE_USD and BOMBER_PER_KM_USD
 * for each km from the dock to the fire (a scoop-and-drop run takes about as long as two deliveries of that
 * length). The tip is for few drops: the score is 100 with one drop, 75 with two, 50 (no tip) from three on, which
 * with SKILL_TIP_MAX gives +30 % and +15 %. The fire's strength is 1 when the job is drawn and is saved with it.
 */
export const BOMBER_MIN_M = 2000;
export const BOMBER_MAX_M = 6000;
export const BOMBER_GROUND_MIN_M = 25;
export const BOMBER_GROUND_MAX_M = 240;
export const BOMBER_BASE_USD = 150;
export const BOMBER_PER_KM_USD = 25;
export const BOMBER_DROP_SCORES = [100, 75];
export const BOMBER_LATE_SCORE = 50;

/**
 * A rescue (a distress call that reaches a dock is a paid job; one heard in flight is voluntary and unpaid): 1 to
 * 3 survivors (at most RESCUE_BOAT_MAX in a skiff, which has two thwarts), each SURVIVOR_KG aboard. Paid like
 * passengers over the whole route (dock, survivors, drop-off) times RESCUE_PAY_FACTOR, plus RESCUE_CALL_OUT_USD.
 */
export const RESCUE_MAX_PEOPLE = 3;
export const RESCUE_BOAT_MAX = 2;
export const SURVIVOR_KG = 85;
export const SURVIVOR_CARGO_LABEL = 'Survivors';
export const RESCUE_PAY_FACTOR = 1.5;
export const RESCUE_CALL_OUT_USD = 60;
/** Survivors are looked for between these distances from the aircraft or the dock (m); the drop-off dock within RESCUE_DROP_MAX_M of them. */
export const RESCUE_MIN_M = 1200;
export const RESCUE_MAX_M = 6000;
export const RESCUE_DROP_MAX_M = 9000;
/** A skiff adrift is looked for up to this far away (m); the share of calls that come from people on a dock. */
export const RESCUE_BOAT_FAR_M = 4000;
export const RESCUE_DECK_SHARE = 0.5;
/** A village within this many times the distance of the nearest dock is the drop-off (people are brought to people). */
export const RESCUE_VILLAGE_REACH = 1.6;
/** Stopped within this of a dock's berth (m), the people on its deck come down to the aircraft. */
export const RESCUE_DECK_STOP_M = 40;
/** The people of a finished rescue stay on the dock until the aircraft is this far away (m). */
export const RESCUE_LEAVE_M = 400;
/**
 * The passengers of a job (passengers-wiring.js) are on the dock it was taken at while the aircraft is within
 * PASSENGERS_SHOW_M of it; put somewhere farther than PASSENGERS_NEAR_DOCK_M from it (a reload, a tow), they came
 * along. Those put down stay until the aircraft is PASSENGERS_LEAVE_M away (m).
 */
export const PASSENGERS_SHOW_M = 1500;
export const PASSENGERS_NEAR_DOCK_M = 120;
export const PASSENGERS_LEAVE_M = 300;
/** The logbook entry type of a call answered, the colour of its mark on the map, and how long its thanks stay (s). */
export const RESCUE_LOG_TYPE = 'rescue';
export const RESCUE_MARK_COLOR = '#ff5347';
/** Nearer than this (m) the HUD's mark of a call is not shown: the survivors are plain to see. */
export const RESCUE_MARK_NEAR_M = 60;
/** The colour of the mechanic's launch on the map. */
export const MECHANIC_MARK_COLOR = '#8fd8ff';
export const THANKS_TOAST_S = 6;

/**
 * Events (events-model.js): things that happen on a work flight. One seeded roll per flight leg (the journey's seed
 * and the leg's number). EVENT_RATES: the chance that a leg has an event, by the Events setting. A leg takes three
 * to five minutes, and two quiet legs follow every event, so Rare (18 %) is an event about every eight legs, some
 * 30 minutes of flying: "not too often, not on every ride"; Normal (36 %) about every five legs. EVENT_SHARES: what
 * the event is (a leak share is no event at Fuel & weight Off: nothing is burnt then). The first legs of a new
 * journey are quiet. An in-flight event comes after between EVENT_DELAY_MIN_S and EVENT_DELAY_MAX_S in the air.
 */
export const EVENTS_SETTING_ID = 'events';
export const EVENTS_SETTING_LABEL = 'Events';
export const EVENTS_OFF = 'off';
export const EVENTS_RARE = 'rare';
export const EVENTS_NORMAL = 'normal';
export const EVENTS_DEFAULT = EVENTS_RARE;
export const EVENT_RATES = { [EVENTS_OFF]: 0, [EVENTS_RARE]: 0.18, [EVENTS_NORMAL]: 0.36 };
export const EVENT_SHARES = [['call', 0.3], ['dockCall', 0.2], ['rough', 0.3], ['leak', 0.2]];
export const EVENT_QUIET_LEGS = 2;
export const EVENT_QUIET_START_LEGS = 2;
export const EVENT_DELAY_MIN_S = 40;
export const EVENT_DELAY_MAX_S = 110;
/** A leg begins once the aircraft has been in the air this long (s) after a berth. */
export const LEG_AIRBORNE_S = 3;
/** A distress call heard in flight can be taken for this long (s of flight); the keys that take and pass it. */
export const CALL_OFFER_S = 40;
export const CALL_TAKE_KEY = 'KeyY';
export const CALL_PASS_KEY = 'KeyN';
/** Mixed into the seed of a leg's roll and of a call's plan. */
export const EVENT_SALT = 0x7e11;

/**
 * A fuel leak is mended by a mechanic: at any dock for REPAIR_LEAK_USD (he walks down the dock), on open water for
 * CALL_MECHANIC_USD (he comes out in his launch: the call-out is the difference); the fuel he puts in is charged at
 * FUEL_USD_PER_KG on top. As a tow or a repair, it charges what money there is, down to $0.
 */
export const REPAIR_LEAK_USD = 60;
export const CALL_MECHANIC_USD = 140;
/** "Stopped" for calling the mechanic out: on the water, slower than this (m/s). */
export const MECHANIC_STOPPED_MPS = 2;

/**
 * Weather and wind bonuses (PLAN 1.2, row WG). When a board is drawn the conditions are looked at once for every
 * card (wind at the destination's berth, the weather, the light at arrival) and kept with the journey, so a reload
 * or a rewind shows the same bonus. A card with a bonus shows one short reason and the pay with it; the slip has it
 * as a line of its own. Each reason adds a share of the pay; the shares add up to at most WEATHER_BONUS_MAX. Only
 * one wind reason counts (the biggest) and one light reason. Clear weather by day in a calm, light wind (anything
 * Wind Easy gives) earns nothing, so the default game pays exactly as before.
 */
export const WEATHER_BONUS_MAX = 0.3;
export const WEATHER_BONUS_SHARE = {
  gusty: 0.15, // gusts of WEATHER_GUSTY_KT or more at the destination, WEATHER_GUST_SPREAD_KT above the mean
  strong: 0.1, // a mean wind of WEATHER_STRONG_KT or more at the destination
  crosswind: 0.1, // WEATHER_CROSSWIND_KT or more across the destination's dock
  fog: 0.2,
  haze: 0.1,
  night: 0.2, // dark already
  dark: 0.2, // dark before the estimated arrival
  dusk: 0.1, // twilight now (dusk or dawn), light enough at arrival
  changing: 0.1, // one weather blending into the next as the board is drawn
};
/** The reason on the card and the slip: alone (long) and beside another (short). */
export const WEATHER_BONUS_TEXT = {
  gusty: ['gusty at the destination', 'gusty'],
  strong: ['strong wind at the destination', 'strong wind'],
  crosswind: ['crosswind at the dock', 'crosswind'],
  fog: ['fog', 'fog'],
  haze: ['haze', 'haze'],
  night: ['night flight', 'night'],
  dark: ['back after dark', 'after dark'],
  dusk: ['twilight', 'twilight'],
  changing: ['weather turning', 'weather turning'],
};
export const WEATHER_GUSTY_KT = 18;
export const WEATHER_GUST_SPREAD_KT = 4;
export const WEATHER_STRONG_KT = 14;
export const WEATHER_CROSSWIND_KT = 10;
/** The wind at a berth is looked up this high over the water (m): what a floatplane taxiing up to it meets. */
export const WEATHER_SURFACE_Y_M = 3;
/** A job's flight time for the light at arrival: OVERHEAD (taxi, take-off, climb, landing) plus the route at cruise. */
export const WEATHER_FLIGHT_OVERHEAD_MIN = 3;
export const WEATHER_CRUISE_KM_PER_MIN = 2.9; // about 95 kt
/** Conditions kept for at most this many cards (the boards of the round being flown). */
export const WEATHER_KEPT_CARDS = 40;

/** Saved at every board visit, acceptance, delivery and pause, and every this many seconds of work flight. */
export const SAVE_EVERY_S = 10;
/** Resuming in the air: at least this airspeed (66 kt, clean stall 56 kt) and this height above the surface. */
export const RESUME_MIN_AIRSPEED_MPS = 34;
export const RESUME_MIN_CLEARANCE_M = 20;

/** The pay slip card stays this long. */
export const SLIP_SHOW_S = 6;
/** Closer than this to the destination the objective says how to finish ("land and taxi to the berth"). */
export const OBJECTIVE_NEAR_M = 1500;
/**
 * Closer than this the stop is where the aircraft lies (at its dock, the people or the load being moved): the
 * objective says what to do without how far and which way (it would read "0.0 km SE": under 50 m).
 */
export const OBJECTIVE_HERE_M = 50;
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
