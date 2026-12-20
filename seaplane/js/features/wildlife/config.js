// Living world tunables. Units are in the names: _M metres, _S seconds, _MPS metres per second,
// _RAD radians, _RADPS radians per second. Chances are probabilities from 0 to 1.

/* ------------------------------- setting ------------------------------ */

/**
 * Menu setting (PLAN rule 11): Off removes every boat, ferry, whale and bird at once and nothing
 * can be hit; On (the default) is scenery whose only difficulty is not to hit it.
 */
export const SETTING = {
  id: 'wildlife',
  label: 'Traffic & wildlife',
  on: 'on',
  off: 'off',
  default: 'on',
  options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }],
};

/* ------------------------------ spawning ------------------------------ */

/** Mixed into every cell seed. Chosen so the home bay has a boat and gulls in sight. */
export const WORLD_SEED = 5;
/** Edge of a spawn cell. The traffic of a cell depends only on its grid position and the seed. */
export const CELL_SIZE_M = 2000;
/** Cells are planned when any part of them may come within this of the aircraft. */
export const PLAN_RADIUS_M = 4600;
/** One planning stage (a boat, the ferry, the whales, the birds of one cell) runs per interval. */
export const POPULATE_INTERVAL_S = 0.05;
/** Planned cells kept in memory; the oldest are dropped beyond this. */
export const PLAN_CACHE_MAX_CELLS = 300;
/** Nothing that can be hit is placed or routed within this of the home position (every task starts there). */
export const HOME_CLEAR_RADIUS_M = 1000;
/**
 * Nor in the take-off lane ahead of home: circles of radiusM every stepM out to lengthM along the
 * home heading, so a beginner who holds the aircraft low after lift-off meets nothing.
 */
export const TAKEOFF_LANE = { lengthM: 3200, radiusM: 400, stepM: 400 };
/** After the aircraft is put somewhere (task start, reset), boats and whales this close are taken away. */
export const RESET_CLEAR_RADIUS_M = 320;

/** Distance from the aircraft at which a planned thing appears, and the larger one at which it goes. */
export const SPAWN_RADIUS_M = { boat: 4200, ferry: 4600, pod: 3200, flock: 1500 };
export const DESPAWN_RADIUS_M = { boat: 5200, ferry: 5800, pod: 4000, flock: 2000 };

/** Hard caps on what exists at once, by graphics quality (the Graphics setting: High or Fast). */
export const CAPS = {
  high: { boat: 8, ferry: 2, pod: 3, flock: 6, gullsPerFlock: 7, wakeSamples: 28 },
  fast: { boat: 5, ferry: 1, pod: 2, flock: 3, gullsPerFlock: 4, wakeSamples: 16 },
};

/* ---------------------------- spawn densities -------------------------- */

/** Chance that a cell tries to place its first and its second fishing boat. */
export const BOAT_CHANCES = [0.62, 0.25];
/** Share of fishing boats that sit drifting over a fishing spot instead of following a route. */
export const BOAT_DRIFT_CHANCE = 0.3;
/** Chance that a fishing boat has gulls around it. */
export const BOAT_GULLS_CHANCE = 0.45;
export const FERRY_CHANCE = 0.16;
export const POD_CHANCE = 0.24;
/** Share of whale groups that are orca pods; the rest are single humpbacks. */
export const ORCA_CHANCE = 0.45;
/** Chance of the first and the second gull flock of a cell. */
export const GULL_FLOCK_CHANCES = [0.85, 0.5];
export const EAGLE_CHANCE = 0.4;

/* ------------------------------ placement ------------------------------ */

/** Water shallower than this at the edge of a clearance circle counts as shore. */
export const SHORE_DEPTH_M = 1.5;
/** Clearance circles wider than this are also sampled at half their radius. */
export const INNER_RING_FROM_M = 80;
/** Random points tried per cell when looking for a place. */
export const PLACE_TRIES = 6;

export const BOAT_MIN_DEPTH_M = 4;
export const BOAT_DRIFT_MIN_DEPTH_M = 8;
export const BOAT_CLEAR_M = 45;
/** Length of one leg of a fishing boat's route and the largest number of legs. */
export const BOAT_ROUTE_LEG_M = 180;
export const BOAT_ROUTE_MAX_LEGS = 4;
/** Course changes tried, in order, when the next leg is blocked (the route bends along the shore). */
export const BOAT_ROUTE_TURNS_RAD = [0, 0.55, -0.55, 1.2, -1.2];

export const FERRY_MIN_DEPTH_M = 10;
export const FERRY_ANCHOR_CLEAR_M = 160;
/** A ferry route is found by marching from open water toward both shores in steps of this. */
export const FERRY_MARCH_STEP_M = 100;
export const FERRY_MARCH_MAX_M = 2600;
export const FERRY_ROUTE_MIN_M = 1200;
/** The terminals stay this far off the shallows. */
export const FERRY_TERMINAL_BACKOFF_M = 120;
/** Water must be deep this far to either side of the route, checked every FERRY_SIDE_STEP_M. */
export const FERRY_SIDE_CLEAR_M = 60;
export const FERRY_SIDE_STEP_M = 150;
export const FERRY_BEARING_TRIES = 3;

export const WHALE_MIN_DEPTH_M = 30;
export const WHALE_CLEAR_M = 260;
/** The circle a whale group swims is sampled at this many places and must be this deep all round. */
export const WHALE_TRACK_SAMPLES = 12;
export const WHALE_TRACK_MIN_DEPTH_M = 15;

/** A gull flock's home is found by walking a ray until it crosses the shoreline. */
export const SHORE_RAY_STEP_M = 80;
export const SHORE_RAY_STEPS = 10;
export const GULL_PLACE_TRIES = 3;
/** Eagles soar over ground at least this high. */
export const EAGLE_MIN_GROUND_M = 110;
export const EAGLE_PLACE_TRIES = 8;
/** Birds stay this far above the highest ground around their home. */
export const BIRD_GROUND_CLEARANCE_M = 14;

/* -------------------------------- vessels ------------------------------ */

export const BOAT = {
  halfLengthM: 4.9,
  halfBeamM: 1.6,
  /** Height of the wheelhouse roof above the water. */
  topM: 3.3,
  cruiseMinMps: 2.6,
  cruiseMaxMps: 4.2,
  turnRateRadps: 0.35,
  accelMps2: 0.5,
  brakeMps2: 1.2,
  /** A waypoint counts as reached within this distance. */
  arriveM: 15,
  /** Speed kept in the tightest turn, as a share of the cruise speed. */
  turnSpeedShare: 0.6,
  /** A drifting boat slowly swings by this much either way. */
  driftSwingRad: 0.5,
  driftSwingPeriodS: 70,
  /** Hull colours and deck layouts to choose from (see boat-view.js). */
  variants: 12,
};

/**
 * The solid parts of a fishing boat, which the view draws and the collision test uses. Along the
 * hull, z is measured from the middle toward the stern (the bow is at -BOAT.halfLengthM).
 * Variant n has hull colour n % hullColors and layout floor(n / hullColors) % layouts.length.
 */
export const BOAT_SHAPE = {
  hullColors: 6,
  /** Height of the gunwale above the water. */
  gunwaleM: 1.5,
  house: { halfWidthM: 1.0, lengthM: 2.2 },
  mast: { halfWidthM: 0.1, topM: 6.2 },
  /** 0: wheelhouse amidships (a coastal cutter); 1: wheelhouse aft (a small sjark). */
  layouts: [
    { houseFrontZ: -1.8, mastZ: -3.0 },
    { houseFrontZ: 0.9, mastZ: -2.2 },
  ],
};

export const FERRY = {
  halfLengthM: 22,
  halfBeamM: 5.6,
  topM: 11,
  cruiseMps: 6.2,
  accelMps2: 0.25,
  brakeMps2: 0.3,
  /** Time alongside at each end of the crossing. */
  dwellS: 30,
  /** Speed never falls below this while under way, so the terminal is always reached. */
  creepMps: 0.6,
};

/** A vessel stops for an aircraft on or just above the water in a box ahead of its bow. */
export const GIVE_WAY = {
  /** Height of the aircraft's floats above the water below which a vessel gives way. */
  maxFloatHeightM: 8,
  /** Margin kept to either side of the hull. */
  sideMarginM: 14,
  /** Distance kept ahead of the bow, on top of the stopping distance. */
  aheadMarginM: 35,
};

/** Vessels farther than this from the aircraft are stepped every FAR_STEP_EVERY frames. */
export const FAR_STEP_DISTANCE_M = 1200;
export const FAR_STEP_EVERY = 4;

/* --------------------------------- wakes ------------------------------- */

export const WAKE = {
  boat: { spacingM: 5, maxAgeS: 34, sternHalfWidthM: 1.5, spreadMps: 0.7 },
  ferry: { spacingM: 14, maxAgeS: 62, sternHalfWidthM: 5, spreadMps: 0.8 },
  /** Below this speed a vessel leaves no wake. */
  minSpeedMps: 0.8,
};

/* --------------------------------- whales ------------------------------ */

/**
 * A rolling whale's body travels along a vertical arc of arcRadiusM, turning through rollArcRad
 * either side of the top, so it comes up head first, shows its back and goes down tail last; at
 * the top of the arc its back is emergeM out of the water. bodyRadiusM: the body's half
 * thickness (the back is this far above the body's axis).
 */
export const HUMPBACK = {
  lengthM: 13,
  bodyRadiusM: 1.35,
  arcRadiusM: 20,
  rollArcRad: 0.72,
  emergeM: 0.95,
  rollS: 5.2,
  rollsMin: 3,
  rollsMax: 4,
  diveMinS: 28,
  diveMaxS: 55,
  speedMps: 1.6,
  flukeChance: 0.7,
  podMin: 1,
  podMax: 1,
  blowHeightM: 4.5,
};

export const ORCA = {
  lengthM: 7,
  bodyRadiusM: 0.8,
  arcRadiusM: 10,
  rollArcRad: 0.75,
  emergeM: 0.7,
  rollS: 3.4,
  rollsMin: 3,
  rollsMax: 4,
  diveMinS: 18,
  diveMaxS: 34,
  speedMps: 2.6,
  flukeChance: 0,
  podMin: 3,
  podMax: 4,
  blowHeightM: 2.4,
};

/** A whale group circles its anchor at a radius between these. */
export const POD_RADIUS_MIN_M = 70;
export const POD_RADIUS_MAX_M = 150;
/** Members of a pod swim this far apart sideways and surface within this many seconds of each other. */
export const POD_SPACING_M = 9;
export const POD_STAGGER_S = 2.2;
/** A blow hangs in the air this long. */
export const BLOW_S = 2.6;
/** A whale can be hit while its back is at least this far out of the water. */
export const WHALE_SOLID_M = 0.2;
/** The part of a surfaced whale that can be hit: this share of its length either side of the middle of its body. */
export const WHALE_HIT_HALF_LENGTH_SHARE = 0.32;
/** A whale that has dived stays down while an aircraft is on (or just above) the water this close, as a whale keeps clear of a boat. */
export const WHALE_AVOID_RADIUS_M = 110;
/** While diving, the body is drawn (and taken to be) this far below the surface. */
export const WHALE_DIVE_DEPTH_M = 20;

/* --------------------------------- birds ------------------------------- */

export const GULL = {
  speedMps: 9.5,
  speedSpreadMps: 1.5,
  turnRateRadps: 1.5,
  /** Radius of the circle a flock wheels on, and how far its centre wanders from home. */
  ringMinM: 14,
  ringMaxM: 42,
  wanderM: 30,
  wanderPeriodS: 48,
  /** Height of the flock above the water, or above the ground clearance when over land. */
  heightMinM: 9,
  heightMaxM: 34,
  /** Each bird rides this far above or below the flock height. */
  heightSpreadM: 7,
  separationM: 5,
  wingSpanM: 1.9,
  flapHz: 2.6,
  countMin: 3,
};

export const EAGLE = {
  speedMps: 11.5,
  speedSpreadMps: 0,
  turnRateRadps: 0.5,
  ringMinM: 55,
  ringMaxM: 110,
  wanderM: 80,
  wanderPeriodS: 120,
  heightMinM: 60,
  heightMaxM: 170,
  heightSpreadM: 0,
  separationM: 0,
  wingSpanM: 2.9,
  flapHz: 1.1,
};

/** Gulls around a boat keep to a small, low circle. */
export const BOAT_GULLS = { count: 3, ringM: 16, heightM: 9 };
/** Strongest climb or descent of a bird, as a share of its speed. */
export const BIRD_MAX_CLIMB_SHARE = 0.25;
/** Flocks farther than this from the aircraft are neither moved nor drawn (a gull is smaller than a pixel there). */
export const BIRD_ACTIVE_RADIUS_M = 900;

/* ------------------------------- collisions ---------------------------- */

/**
 * The standard airframe (the Beaver) as points that can touch things: along both floats, the nose
 * and propeller, the cabin, the tail and fin, and along the wing every 1.2 m out to the tips.
 * Metres from the aircraft's reference point (sim.plane.pos) in its own axes: x right, y up, z
 * toward the tail. A point touches what comes within probeRadiusM of it. Another type's points
 * are worked out from its airframe (probe-set-model.js), in the same form.
 */
export const AIRCRAFT = {
  /** The floats hang this far below the reference point. */
  floatDepthM: 2.3,
  probeRadiusM: 0.65,
  /** No probe, with its radius, reaches farther than this from the reference point across the water. */
  reachM: 7.9,
  /** Half width of the aircraft for vessels giving way (the wingtips). */
  halfSpanM: 7.25,
  probes: [
    [-1.35, -1.9, -2.75], [1.35, -1.9, -2.75],
    [-1.35, -2.45, 0.2], [1.35, -2.45, 0.2],
    [-1.35, -2.0, 4.8], [1.35, -2.0, 4.8],
    [0, -0.4, -2.6], [0, 0.6, 0.5], [0, 0.3, 6.8], [0, 2.0, 6.35],
    [-1.2, 1.0, 0.35], [1.2, 1.0, 0.35], [-2.4, 1.0, 0.35], [2.4, 1.0, 0.35],
    [-3.6, 1.0, 0.35], [3.6, 1.0, 0.35], [-4.8, 1.0, 0.35], [4.8, 1.0, 0.35],
    [-6.0, 1.0, 0.35], [6.0, 1.0, 0.35], [-7.25, 1.0, 0.35], [7.25, 1.0, 0.35],
  ],
};

export const CRASH_REASONS = {
  boat: 'Collided with a fishing boat',
  ferry: 'Collided with a ferry',
  whale: 'Collided with a whale',
};

/* ---------------------------------- view -------------------------------- */

/** Vessels nearer than this ride the swell (height, pitch and roll); farther ones sit level. */
export const BOB_RADIUS_M = 700;
/** Wakes nearer than this follow the swell vertex by vertex; farther ones lie just above the crests. */
export const WAKE_WAVE_RADIUS_M = 450;
/** Wakes farther than this are not drawn. */
export const WAKE_DRAW_RADIUS_M = 3200;
/** Height of a wake above the water. */
export const WAKE_LIFT_M = 0.12;
/** Look of a wake. */
export const WAKE_LOOK = {
  /** Foam colour (sRGB) and the opacity of fresh foam on the arms. */
  colorHex: 0xf4f7f6,
  opacity: 0.7,
  /** Width of each bright arm along the edges, as a share of the half width. */
  armWidthShare: 0.1,
  /** The propeller wash down the middle is as wide as the stern, but at most this share of the space between the arms. */
  washMaxShare: 0.6,
  /** Brightness of the wash once it has settled, as a share of the arms. */
  centreShare: 0.3,
  /** The propeller wash right behind the stern settles over this many seconds. */
  washS: 6,
  /** The stern shows full foam from this multiple of WAKE.minSpeedMps. */
  fullAtSpeedShare: 2.5,
};
/** Highest crest of the default swell; far wakes are lifted by this times the swell scale. */
export const SWELL_CREST_M = 0.62;
/** Whales farther than this are not drawn. */
export const WHALE_DRAW_RADIUS_M = 2800;

/** Navigation lights: colours (linear), glow size, and how bright they are in full daylight (1 at night). */
/**
 * Draw order of see-through things. The sea is drawn at renderOrder 1 after everything solid,
 * so anything see-through over it must come later, or the sea paints over it.
 */
export const RENDER_ORDER = { wake: 2, glow: 3 };

export const NAV_LIGHTS = { redHex: 0xff2a1a, greenHex: 0x2aff5a, whiteHex: 0xfff4e0, sizeM: 2.4, dayOpacity: 0.35 };

/* ---------------------------------- sound ------------------------------- */

export const HORN = {
  /** A ferry sounds its horn when it gives way to the aircraft, at most this often. */
  minIntervalS: 14,
  /** Not heard beyond this distance. */
  rangeM: 1800,
  lengthS: 1.8,
  lowHz: 138,
  highHz: 174,
  gain: 0.16,
};

/** Gulls near the aircraft now and then cry: a few short falling calls. */
export const GULL_CRY = {
  rangeM: 160,
  /** Chance per second that a flock in range calls. */
  chancePerS: 0.12,
  startHz: 2300,
  endHz: 1350,
  noteS: 0.2,
  gapS: 0.07,
  notesMin: 2,
  notesMax: 4,
  gain: 0.05,
};
