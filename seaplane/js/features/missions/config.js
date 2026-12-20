// Tunables of the missions feature (PLAN 1.5). Units are in the names or the comments.
// Angles written in degrees here are converted where they are used.

export const UNITS = Object.freeze({
  KT_PER_MS: 1.944,
  FT_PER_M: 3.281,
  FPM_PER_MS: 196.85,
  /** plane.pos.y is this far above the water when the floats touch it (m) */
  FLOAT_DEPTH_M: 2.2,
});

/** Shared by every mission. */
export const COMMON = Object.freeze({
  /** "stopped" on the water: ground speed below this (m/s) */
  STOPPED_MS: 2,
});

/* ----------------------------- Scenic flight ----------------------------- */
export const SCENIC = Object.freeze({
  /** sights are looked for in this ring around home (m) */
  SEARCH_MIN_M: 1400,
  SEARCH_MAX_M: 3800,
  SIGHT_COUNT: 4,
  /** of which at most this many are landmarks (a lighthouse, a waterfall, a glacier...), when some stand in reach */
  LANDMARK_SIGHTS: 2,
  /** landmarks are taken from this far out (m): they are worth a longer leg than a peak is */
  LANDMARK_MAX_M: 5600,
  SIGHT_COUNT_MIN: 3,
  /** two sights are never closer together than this (m) */
  SIGHT_SPACING_M: 900,
  /** random probes spent looking for each kind of sight */
  PROBES_PER_KIND: 300,

  /* a peak: a summit in this height band (m) */
  PEAK_MIN_M: 140,
  PEAK_MAX_M: 520,
  PEAK_CLIMB_STEP_M: 70,
  PEAK_CLIMB_STEPS: 30,
  /* a narrow fjord: water this wide at most (m), with walls and open water along it */
  FJORD_MAX_WIDTH_M: 600,
  FJORD_MIN_WIDTH_M: 110,
  FJORD_PROBE_STEP_M: 30,
  FJORD_WALL_BACK_M: 160,
  FJORD_WALL_MIN_M: 30,
  FJORD_ALONG_M: 300,
  /* an island: land with deep water this close in every direction (m) */
  ISLAND_MAX_RADIUS_M: 330,
  ISLAND_MIN_HEIGHT_M: 6,
  ISLAND_MAX_HEIGHT_M: 160,
  ISLAND_SPOKES: 12,
  ISLAND_PROBE_STEP_M: 30,
  /* a cliff: ground that rises this much (m) within CLIFF_BACK_M of the shore */
  CLIFF_SHORE_MAX_M: 160,
  CLIFF_BACK_M: 220,
  CLIFF_MIN_RISE_M: 150,
  CLIFF_SPOKES: 12,
  CLIFF_PROBE_STEP_M: 20,

  /** a sight is "seen" within this horizontal distance (m) ... */
  VIEW_RADIUS_M: 520,
  /** ... while no more than this far above it (m), i.e. fairly low */
  VIEW_MAX_ABOVE_M: 280,
});

/** Passenger comfort: what is tolerated, and how fast points are lost beyond it. */
export const COMFORT = Object.freeze({
  START: 100,
  /** scoring starts this long after lift-off, so the last float bounce does not count (s) */
  AIRBORNE_GRACE_S: 1.2,
  /** the passenger feels the load factor smoothed over this long (s): one gusty jolt is not a pull-up */
  G_SMOOTHING_S: 0.3,
  /** load factor: |g - 1| up to this is fine */
  G_TOLERANCE: 0.3,
  G_POINTS_PER_G_S: 14,
  /** bank up to this is fine (degrees) */
  BANK_LIMIT_DEG: 30,
  BANK_POINTS_PER_DEG_S: 0.14,
  /** climb and sink rates up to these are fine (m/s; 1500 and 1100 ft/min) */
  CLIMB_LIMIT_MS: 7.6,
  SINK_LIMIT_MS: 5.6,
  VERTICAL_POINTS_PER_MS_S: 1.2,
  /** sudden control inputs show up as fast rolling and pitching (degrees per second) */
  ROLL_RATE_LIMIT_DEG_S: 24,
  PITCH_RATE_LIMIT_DEG_S: 9,
  JOLT_POINTS_PER_DEG: 0.09,
  /** a stall warning frightens anyone (points per second) */
  STALL_POINTS_PER_S: 4,
  /** landing: a flight-log score of this or better costs nothing ... */
  LANDING_FREE_SCORE: 88,
  /** ... below it, each point of score costs this much comfort */
  LANDING_POINTS_PER_SCORE: 0.4,
  /** the indicator shows a hint while points are lost faster than this (points/s) */
  ALERT_POINTS_PER_S: 0.6,
  /** mood names by score, best first: [lowest score, name] */
  MOODS: Object.freeze([
    Object.freeze([90, 'Delighted']),
    Object.freeze([75, 'Content']),
    Object.freeze([55, 'Uneasy']),
    Object.freeze([30, 'Queasy']),
    Object.freeze([0, 'Wants out']),
  ]),
});


/* --------------------------- Search and rescue --------------------------- */
export const RESCUE = Object.freeze({
  /* a shore camp: ground in this height band (m) with deep water close by */
  CAMP_SPOKES: 12,
  /* landable water next to the target: a clear circle and a straight lane (m) */
  LANDING_SEARCH_M: 420,
  LANDING_CLEAR_RADIUS_M: 110,
  LANDING_LANE_M: 650,
  LANDING_LANE_HALF_WIDTH_M: 40,
  LANDING_LANE_STEP_M: 50,
  LANDING_HEADINGS: 12,
  /** the straight taxi from the landing water to the pickup: half its width and its sampling step (m) */
  TAXI_LANE_HALF_WIDTH_M: 12,
  TAXI_LANE_STEP_M: 20,
  /** a drifting boat needs this much open water around it (m) */
  BOAT_CLEAR_RADIUS_M: 260,
  /** stop within this distance of the pickup point (m) */
  PICKUP_RADIUS_M: 60,
  /** from afar they signal with both arms; they greet the aircraft once it is this close (m), until it is beyond the second distance */
  GREET_NEAR_M: 320,
  GREET_FAR_M: 420,
  /** they come out to the aircraft only while it is slower than this (m/s); each next person sets off this much later (s) */
  BOARD_PLANE_MAX_MS: 0.8,
  BOARD_STAGGER_S: 1.6,
  /** its engine is stopped while they board: should it drift this far from them (m), they wait for it to come back */
  BOARD_GIVE_UP_M: 85,
  /** the figures are drawn this much larger than life, so they read from a cockpit a taxi away */
  PEOPLE_SCALE: 1.05,
  /** the figures are drawn only within this distance of the aircraft (m): beyond it they are smaller than a pixel */
  PEOPLE_VISIBLE_M: 1600,
  /* The aircraft where people get on and off (js/core/aircraft-model.js), in its own axes: metres from plane.pos,
     +x the right wing, the nose along -z. The floats' middle lines and decks, the cabin door and the cabin floor.
     These (and the cleats, the float's width and the spreader bars below) are the standard airframe's, the Beaver's;
     for another type shared/craft-config.js puts the type's own in their place (a party's `cfg`). */
  FLOAT_X_M: 1.35,
  FLOAT_DECK_Y_M: -1.61,
  FLOAT_FORE_Z_M: -3.0,
  FLOAT_AFT_Z_M: 3.2,
  DOOR_Z_M: 0.9,
  CABIN_X_M: 0.55,
  CABIN_FLOOR_UP_M: 1.15,
  /** the engine a mechanic works at from the float, and the tank's filler in the fuselage side (m aft of plane.pos) */
  ENGINE_Z_M: -2.0,
  FILLER_Z_M: -0.35,
  /* The skiff comes over (skiff-model.js): rowed at this speed (m/s), harder (up to the second speed) after an
     aircraft that is drifting, turning this fast (radians/s); it rows for where the aircraft will be, looking at most
     this far ahead (s) ... */
  ROW_MS: 1.25,
  ROW_HARD_MS: 2.3,
  ROW_ACCEL_MS2: 0.45,
  ROW_TURN_RAD_S: 0.6,
  ROW_LEAD_MAX_S: 6,
  /** ... only while the aircraft is slower than this (m/s): faster, it is taxiing, and the oars rest */
  SKIFF_CHASE_MAX_MS: 4,
  /** the wind carries the skiff at this share of its speed (the aircraft, engine stopped, sails a good deal faster) */
  SKIFF_LEEWAY: 0.05,
  /** ... to lie with its middle this far out from the aircraft's middle line and this far aft of plane.pos (m) ... */
  SKIFF_DOCK_X_M: 2.78,
  SKIFF_DOCK_Z_M: 1.3,
  /** ... rounding the aircraft's ends this far out (m) */
  SKIFF_CLEAR_X_M: 5.4,
  /* The line (line-model.js). The skiff's bow, where its line is made fast (m forward of amidships, m above the
     water); the cleats on a float's deck (js/core/aircraft-model.js: m out from the aircraft's middle line, m aft of
     plane.pos for the fore and the aft one, m above the deck) */
  SKIFF_BOW_M: 2.25,
  SKIFF_BOW_UP_M: 0.72,
  LINE_CLEAT_X_M: 1.53,
  LINE_CLEAT_FORE_Z_M: -2.6,
  LINE_CLEAT_AFT_Z_M: 2.7,
  LINE_CLEAT_UP_M: 0.04,
  /** a line gets across from this far (m), from at least this far outboard of the float (m), to a float going by
      no faster than this (m/s, the skiff's speed against the aircraft's); it is in the air for this long (s) */
  LINE_REACH_M: 8,
  LINE_CLEAR_M: 1.3,
  LINE_MAX_SPEED_MS: 3,
  LINE_THROW_S: 0.9,
  /** the crew keeps this much slack in the line while hauling (m) */
  LINE_SLACK_M: 0.35,
  /** hauled in hand over hand at this speed against the aircraft (m/s); a taut line gets the skiff going this fast (m/s2) */
  HAUL_MS: 0.9,
  HAUL_PULL_MS2: 3,
  /** cast off with a shove away from the float (m/s); the empty skiff loses its way over about this long (s) */
  CAST_OFF_SHOVE_MS: 0.7,
  SKIFF_COAST_S: 2.5,
  /* The skiff is solid (skiff-contact-model.js, sim.world.addSolid). To the aircraft it is a hull this long and wide
     (m, a little inside the drawn one), between these heights above the water (m) ... */
  SKIFF_HULL_M: 4.5,
  SKIFF_HULL_BEAM_M: 1.5,
  SKIFF_HULL_Y0_M: -0.15,
  SKIFF_HULL_Y1_M: 0.75,
  /** ... a float is this wide where it touches (half, m), and so are the struts and spreader bars between the floats,
      from this far ahead of plane.pos to this far aft of it (m) */
  FLOAT_HALF_WIDTH_M: 0.4,
  /** how much wider (half, m) the floats of the aircraft flown are than those these numbers are for: 0 here; a
      bigger type's lie that much further from a deck with their side against it (shared/craft-config.js) */
  FLOAT_WIDER_M: 0,
  SPREADER_FORE_Z_M: -1.8,
  SPREADER_AFT_Z_M: 0.6,
  /** the floats are in the water for a skiff to meet while their decks are lower than this above it (m) */
  FLOAT_AFLOAT_DECK_M: 1.1,
  /** the aircraft feels this share of a dock's push from the skiff (about its weight against the aircraft's) ... */
  SKIFF_SOFT: 0.1,
  /** ... and a float that runs into it faster than this (m/s) is a crash (the docks' own limit, about 6 kt) */
  SKIFF_STRIKE_MS: 3.2,
  /** a shove rocks the skiff: radians of roll for each m/s it is shoved, at most this (radians), dying away over this long (s) */
  SKIFF_ROCK_RAD_PER_MS: 0.16,
  SKIFF_ROCK_MAX_RAD: 0.3,
  SKIFF_ROCK_S: 2.2,
  /** they step ashore when the deck's edge is at most this far from the middle of a float (m), the aircraft slower than this (m/s) */
  STEP_REACH_M: 1.2,
  STEP_PLANE_MAX_MS: 0.6,
  /** alongside: a float within a step of the deck with the aircraft slower than this (m/s); its engine is stopped then */
  BERTH_PLANE_MAX_MS: 2,
  /** come to rest out of reach (slower than this, m/s), the engine is started again for the pilot to bring it in */
  DRIFT_SETTLED_MS: 0.35,
  /** on the float with the deck out of reach from all along it for this long (s), they climb back into the cabin */
  ASHORE_GIVE_UP_S: 4,
  /** each next person climbs out this much after the one before (s) */
  ASHORE_STAGGER_S: 1.3,
  /** below this wind (kt) the tip calls the air calm */
  CALM_KT: 3,
});


/* ------------------ Passengers of a work job (passengers/, ARCHITECTURE 4.15) ------------------ */
export const PASSENGERS = Object.freeze({
  /* each next passenger comes into the picture this long after the one before (s) */
  ARRIVE_GAP_S: 1.4,
  /* a person fades in or out over this much of the way (m) */
  FADE_M: 1.8,
  /* they come down a cabin dock's walk from this far up it at most (m; 2 m short of its shore end on a shorter one) */
  CABIN_UP_M: 7,
  /* at home they come this far along the pier (m) before the gangway */
  PIER_WALK_M: 9,
  /* the share of them with a day pack on their back */
  PACK_SHARE: 0.5,
  /* In single file between the dock and the cabin door (passengers/file-model.js). The step between the deck and a
     float, and the climb in or out at the door, take this long (s; the moves of rescue/pose-model.js done briskly) */
  STEP_S: 1.5,
  CLIMB_S: 2.3,
  /* the next climbs in (or starts out) once the one before is this far through the climb (share of it) */
  DOOR_FREE_SHARE: 0.75,
  /* the next steps down onto the float where somebody climbs in once that one is this far up (share of the climb) */
  STEP_AFTER_SHARE: 0.35,
  /* nobody steps down onto a float closer than this to somebody standing on it, nor up onto a deck closer than this
     to somebody on it (m, between their middles) */
  FLOAT_CLEAR_M: 1.0,
  DECK_CLEAR_M: 0.9,
  /* somebody walking keeps their distance from those in front of them, within this angle of the way they face (deg) */
  AHEAD_CONE_DEG: 65,
});

/* ------------------ Complete: the rest of a dock scene at once ------------------ */
/** Playing a scene at a dock to its end in one go (shared/finish-model.js; the work game's Complete button). */
export const FINISH = Object.freeze({
  /* the model's own time step while it is played to the end (s): no longer than a slow frame's (the views' 0.25 s) */
  STEP_S: 0.1,
  /* no scene is played on for longer than this (s): the longest, ten pieces down an outpost pier, takes under 2 min */
  MAX_S: 300,
});

/* ------------------ Skill jobs (the 'missions' service) ------------------ */
/** What the missions offer the work mode's skill jobs through the 'missions' service (skills/, ARCHITECTURE 4.15). */
export const SKILLS = Object.freeze({
  /* scenic tour: sights near the route, looked for around its middle out to half its length plus a margin (m) */
  SIGHT_ROUTE_MARGIN_M: 700,
  SIGHT_SEARCH_MIN_RADIUS_M: 1200,
  SIGHT_COUNT: 3,
  SIGHT_COUNT_MIN: 2,
  SIGHT_PROBES_PER_KIND: 150,
  /** a sight this close to either end of the route would be seen from the dock: left out (m) */
  SIGHT_END_CLEAR_M: 700,
  /** without sights: plain viewpoints at these shares of the route, this far to its side (m) */
  VIEWPOINT_SHARES: Object.freeze([1 / 3, 2 / 3]),
  VIEWPOINT_SIDE_M: 350,
  /* rescue pick-up: open water around the middle of the route (m), then a wider search */
  PICKUP_SEARCH_M: 1500,
  PICKUP_WIDE_SEARCH_M: 3000,
  PICKUP_PROBES: 150,
});
