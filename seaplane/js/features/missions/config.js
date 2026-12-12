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
  /** personal bests are saved under this sim.store key, as { v, best: { <mission id>: record } } */
  STORE_KEY: 'missions',
  STORE_VERSION: 1,
  /** "stopped" on the water: ground speed below this (m/s) */
  STOPPED_MS: 2,
  /** a landing without the flight log is graded by sink rate alone: full marks up to this (m/s, down) ... */
  FALLBACK_SINK_FREE_MS: 0.8,
  /** ... and no marks from this sink rate (m/s, down) */
  FALLBACK_SINK_ZERO_MS: 4.5,
  /** the objective progress bar is redrawn only when it moves by this much (0..1) */
  PROGRESS_STEP: 0.01,
});

/* ----------------------------- Scenic flight ----------------------------- */
export const SCENIC = Object.freeze({
  ID: 'scenic',
  /** sights are looked for in this ring around home (m) */
  SEARCH_MIN_M: 1400,
  SEARCH_MAX_M: 3800,
  /** a second, wider search when the first finds too few (m) */
  WIDE_SEARCH_MAX_M: 5600,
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
  /** the marker floats this far above a sight (m) */
  MARKER_ABOVE_M: 90,
  /** land and stop within this distance of the start buoy to finish (m) */
  HOME_RADIUS_M: 450,
  /** the start buoy, from home: to the right of the aircraft as it starts, and ahead of it (m) */
  HOME_BUOY_RIGHT_M: 30,
  HOME_BUOY_AHEAD_M: 20,
  /** golden hour, asked of the atmosphere service when there is one (hours, 0..24) */
  GOLDEN_HOUR_H: 19.25,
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

/* ------------------------------- Dead stick ------------------------------ */
export const DEADSTICK = Object.freeze({
  ID: 'deadstick',
  /** the flight starts this far from home (m), over ground at least this high (m) */
  START_MIN_M: 1800,
  START_MAX_M: 5200,
  START_GROUND_MIN_M: 15,
  /** cruise height above sea level (m): picked in this band, and above the ground by the margin */
  CRUISE_MIN_M: 520,
  CRUISE_MAX_M: 760,
  GROUND_MARGIN_M: 260,
  /** cruise airspeed (m/s, about 84 kt) and the power that holds it level (0..1; measured by tools/measure-idle-energy.mjs) */
  CRUISE_SPEED_MS: 43,
  CRUISE_THROTTLE: 0.49,
  /** the engine quits after a delay in this band (s) */
  DELAY_MIN_S: 3,
  DELAY_MAX_S: 9,
  /** the marked water lies this far from the start (m) */
  WATER_MIN_M: 1500,
  WATER_MAX_M: 3600,
  /** the marked water: a clear circle and a lane for the landing run (m) */
  SAFE_RADIUS_M: 220,
  SAFE_LANE_M: 700,
  SAFE_LANE_HALF_WIDTH_M: 50,
  SAFE_LANE_STEP_M: 50,
  SAFE_HEADINGS: 12,
  /** the first heading is this far off the direct course to the water (degrees) */
  OFF_COURSE_MIN_DEG: 50,
  OFF_COURSE_MAX_DEG: 150,
  PROBES: 220,
  /* The glide-range check is for a competent pilot rather than a perfect one: it plans with a
     glide ratio well below the aircraft's best (8.7:1 at 64 to 68 kt, flaps up, engine dead or idling;
     measured by tools/measure-idle-energy.mjs and checked by tests/e2e/missions-deadstick.test.js),
     so a headwind or a wide pattern still leaves height. */
  FAIR_GLIDE_RATIO: 6.3,
  BEST_GLIDE_KT: 68,
  /** height lost per radian of turn at 30 degrees of bank and best glide speed (m; about 35 m measured) */
  TURN_LOSS_M_PER_RAD: 31,
  /** height that must be left on arriving over the water, for the pattern and the flare (m) */
  ARRIVAL_RESERVE_M: 160,
  /** the glide path must clear the ground by this much (m) */
  TERRAIN_CLEARANCE_M: 70,
  GLIDE_STEP_M: 60,
  /** a set-up is also thrown out when it is too easy: more spare height than this on arrival (m) */
  ARRIVAL_SPARE_MAX_M: 420,
  /* scoring, out of 100: the landing (its 0..100 score scaled) and the water it was put down in */
  LANDING_POINTS: 60,
  WATER_POINTS: 40,
  /** open water all round the touchdown: full water points from this much room (m), none below the least (m) */
  ROOM_FULL_M: 120,
  ROOM_NONE_M: 25,
  ROOM_SPOKES: 12,
  ROOM_STEP_M: 10,
  /** the objective changes to the landing advice below this height above the water (m) */
  FINAL_HEIGHT_M: 150,
});

/* --------------------------- Search and rescue --------------------------- */
export const RESCUE = Object.freeze({
  ID: 'rescue',
  /** distance bands the tip can name, from home (km) */
  BANDS_KM: Object.freeze([Object.freeze([3, 5]), Object.freeze([4, 6])]),
  /** the party is never closer to home than this (m): out of sight from the start */
  MIN_HOME_DISTANCE_M: 2800,
  /** the tip names one of eight compass sectors; this is its full width (degrees) */
  SECTOR_WIDTH_DEG: 45,
  /** random probes spent looking for a place in the search area */
  PROBES: 500,
  /** how often the party is camped on a shore rather than adrift in a boat (0..1) */
  SHORE_CHANCE: 0.65,
  /* a shore camp: ground in this height band (m) with deep water close by */
  CAMP_MIN_HEIGHT_M: 1.2,
  CAMP_MAX_HEIGHT_M: 14,
  CAMP_WATER_MAX_M: 130,
  CAMP_PROBE_STEP_M: 15,
  CAMP_SPOKES: 12,
  /** the pickup point lies this far past the first deep water (m) */
  PICKUP_PAST_SHORE_M: 20,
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
  /** the boat drifts at this speed (m/s), at most this far (m): it stays well inside its clear water */
  BOAT_DRIFT_MS: 0.35,
  BOAT_DRIFT_MAX_M: 120,
  /** the target can be made out from this far (m) with a clear line of sight */
  SPOT_RANGE_SMOKE_M: 2300,
  SPOT_RANGE_BOAT_M: 1500,
  /** the line of sight is drawn to this height above the target (m): the top of the smoke, or the boat's flare */
  SMOKE_SIGHT_HEIGHT_M: 60,
  BOAT_SIGHT_HEIGHT_M: 12,
  LOS_STEP_M: 40,
  /** line of sight is checked this often (s) */
  SPOT_CHECK_S: 0.4,
  /** the pilot's eye is this far above plane.pos (m) */
  EYE_HEIGHT_M: 1.5,
  /** stop within this distance of the pickup point (m) */
  PICKUP_RADIUS_M: 60,
  /** the search is called off after this long (s); the objective warns from this much left (s) */
  TIME_LIMIT_S: 15 * 60,
  TIME_WARNING_S: 3 * 60,
  /** how often the tip is given from a named summit instead of home (0..1) */
  LANDMARK_CHANCE: 0.4,
  /** that summit: at least this high, this far from the target (m) */
  LANDMARK_MIN_HEIGHT_M: 160,
  LANDMARK_MAX_DISTANCE_M: 2600,
  LANDMARK_MIN_DISTANCE_M: 500,
  LANDMARK_PROBES: 40,
  /** a tip from a landmark names a band this wide (km) */
  LANDMARK_BAND_KM: 2,
  SUMMIT_STEP_M: 70,
  SUMMIT_STEPS: 30,
  /* scoring, out of 100: speed to the pier (full up to the par time, none at the slow time) and the landings */
  TIME_POINTS: 50,
  LANDING_POINTS: 50,
  PAR_TIME_S: 8 * 60,
  SLOW_TIME_S: 18 * 60,
  /* The marker (menu setting "Rescue search", PLAN rule: every difficulty is an option). 'marker', the default,
     shows the party itself from the start; 'area' shows a search circle with the party somewhere inside it. */
  SEARCH_SETTING_ID: 'rescueSearch',
  SEARCH_MARKER: 'marker',
  SEARCH_AREA: 'area',
  /** the search circle's radius (m); its centre lies at most this share of the radius from the party */
  AREA_RADIUS_M: 900,
  AREA_OFFSET_SHARE: 0.75,
  /** the circle gives way to the exact spot once the aircraft is this close to the party (m), or has them in sight */
  SNAP_RANGE_M: 1500,
  /** a drifting skiff's marker moves in steps of this (m), so the target is not set again every frame */
  MARKER_STEP_M: 3,
  /* the people (people-model.js): how many, and when they see the aircraft has come for them */
  PEOPLE_SHORE: 3,
  PEOPLE_BOAT: 2,
  /** from afar they signal with both arms; they greet the aircraft once it is this close (m), until it is beyond the second distance */
  GREET_NEAR_M: 320,
  GREET_FAR_M: 420,
  /** on a shore the aircraft stops within this distance of the people (m): they wade in and swim the rest */
  BOARD_RANGE_M: 50,
  /** the marker off a beach is at most this far from the people (m): where to stop for them */
  PICKUP_OFF_BEACH_M: 24,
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
     +x the right wing, the nose along -z. The floats' middle lines and decks, the cabin door and the cabin floor. */
  FLOAT_X_M: 1.35,
  FLOAT_DECK_Y_M: -1.61,
  FLOAT_FORE_Z_M: -3.0,
  FLOAT_AFT_Z_M: 3.2,
  DOOR_Z_M: 0.9,
  CABIN_X_M: 0.55,
  CABIN_FLOOR_UP_M: 1.15,
  /** a swimmer climbs onto the float this far aft of plane.pos, from this far outboard of the float's middle line (m) */
  CLIMB_Z_M: 2.1,
  CLIMB_FROM_M: 0.78,
  /** swimming up from ahead or astern, they first keep this far out from the aircraft's middle line (m) */
  SWIM_CLEAR_X_M: 3.2,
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
  /* The pier the party is brought to (pier-model.js): looked for along the shores round home, in these rings (m) */
  PIER_RINGS_M: Object.freeze([Object.freeze([500, 1400]), Object.freeze([1200, 2200]), Object.freeze([2000, 3200]), Object.freeze([3000, 4400])]),
  /** the dock stands this far out from the shore's high ground (m) */
  PIER_FROM_SHORE_M: 40,
  /** the berth, in the dock's own axes (m; +z toward the shore): alongside the pier, a float against it */
  PIER_BERTH_X_M: -3.3,
  PIER_BERTH_Z_M: -6,
  /** near the pier: at rest within this distance of the berth (m), as at the supply run's dock */
  PIER_BERTH_RADIUS_M: 32,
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
  /** without a shore near home the pier stands this far north of it (m) */
  PIER_FALLBACK_M: 400,
  /** the deck of a dock from sim.world.addDock is this high above the sea (m; ARCHITECTURE 4.7) */
  PIER_DECK_M: 1.1,
  /** the mission completes once they have all stood on the pier this long (s) */
  THANKS_S: 3,
  /** below this wind (kt) the tip calls the air calm */
  CALM_KT: 3,
});

/* ------------------------------- Short lake ------------------------------ */
export const SHORTLAKE = Object.freeze({
  ID: 'shortlake',
  /* Finding lakes: probes on a square grid over this ring around home (m). The terrain is
     fixed, so the survey runs once per session and is kept. */
  SEARCH_MIN_M: 1300,
  SEARCH_MAX_M: 6200,
  GRID_STEP_M: 200,
  /** probes that land within this of each other are the same lake (m); each lake is planned
      from at most this many of them (they recentre to slightly different middles) */
  LAKE_SPACING_M: 500,
  CENTRES_PER_LAKE: 3,
  /* a lake: land within reach in (nearly) every direction */
  COARSE_SPOKES: 8,
  COARSE_OPEN_MAX: 2,
  COARSE_STEP_M: 110,
  SPOKES: 16,
  PROBE_STEP_M: 25,
  PROBE_MAX_M: 950,
  /** a probe is moved to the middle of its longest stretch this many times */
  RECENTRE_PASSES: 2,
  /** at most this many of the spokes may run off into open water: the mouth of a cove */
  OPEN_SPOKES_MAX: 3,
  /** the longest straight stretch across the lake must be in this band (m) */
  LENGTH_MIN_M: 420,
  LENGTH_MAX_M: 1000,
  /** the shore is never closer than this to the middle (m) */
  HALF_WIDTH_MIN_M: 60,
  /** ground this far behind the shore, averaged round the lake, must be this high: rising ground (m) */
  RIM_BACK_M: 180,
  RIM_MIN_MEAN_M: 35,
  /** stay this far off the beach at both ends of a run (m) */
  SHORE_KEEP_OFF_M: 45,
  LANE_HALF_WIDTH_M: 18,
  LANE_STEP_M: 20,

  /* the load */
  /** the cargo is sized in steps of this (kg): the aircraft feature's unload step */
  CRATE_KG: 50,
  /** the most the hold takes (kg): the aircraft feature's maxCargoKg */
  CARGO_MAX_KG: 600,
  /** a lake that is not sure to let this much out is not used (kg) */
  CARGO_MIN_KG: 100,
  /** waiting at the buoy on top of what is sure to get out: the pilot's decision (kg) */
  CARGO_TEMPTATION_KG: 100,
  CARGO_LABEL: 'drill cores',
  /** time stopped at the buoy before the load is aboard (s) */
  LOADING_S: 2.5,
  /** stop within this distance of the pickup buoy (m) */
  PICKUP_RADIUS_M: 45,
  /** the buoy lies this far into the lake from the start of the planned run (m) */
  BUOY_INTO_LAKE_M: 20,
  /** "out": this far from the middle of the lake, and this high above the ground below (m) */
  EXIT_DISTANCE_M: 1300,
  EXIT_CLEARANCE_M: 25,

  /* Planning the departure. The run comes from the aircraft service's estimateRun() (flaps 30,
     full power); without the aircraft feature there is no cargo and the lake is planned with
     FALLBACK_RUN_M, that estimate for the default aircraft in still air. */
  FLAP_NOTCH: 2,
  FALLBACK_RUN_M: 241,
  FALLBACK_MASS_KG: 1900,
  /** climb gradient after lift-off (flaps 30, full power, 11 degrees nose-up): numerator / mass - offset.
      Measured in the flight physics by tools/measure-idle-energy.mjs (take-off from open water, 5 to 25 s
      after lift-off, about 64 kt): 0.161 at 1900 kg, 0.134 at 2100, 0.111 at 2300, 0.091 at 2500
      (8 degrees nose-up: 0.140, 0.117, 0.096, 0.078); the fit is within 0.001 of each */
  CLIMB_GRADIENT_NUMERATOR_KG: 554,
  CLIMB_GRADIENT_OFFSET: 0.131,
  /** airspeed in that climb (m/s, about 65 kt): a tailwind flattens the climb over the ground by airspeed / (airspeed + tailwind) */
  CLIMB_AIRSPEED_MS: 33,
  /** distance from lift-off to an established climb (m) */
  TRANSITION_M: 60,
  /** margins that make the plan the cautious one */
  RUN_MARGIN: 1.12,
  CLIMB_MARGIN: 0.85,
  /** a headwind is not counted on (it may drop); a tailwind is planned this much stronger (gusts, shifts) */
  TAILWIND_GUST_FACTOR: 1.3,
  /** the wind is read this high above the lake (m) */
  WIND_SAMPLE_HEIGHT_M: 20,
  /** the climb-out must clear the ground by this much (m), checked this far out and this wide */
  DEPARTURE_CLEARANCE_M: 18,
  DEPARTURE_CHECK_M: 2600,
  DEPARTURE_HALF_WIDTH_M: 45,
  DEPARTURE_STEP_M: 40,
  /** only the runs with the most water ahead are tried */
  RUNS_TRIED: 8,
  /** a climbing turn may start at this height (m); its radius (m); and how much it flattens the climb */
  TURN_MIN_HEIGHT_M: 20,
  TURN_RADIUS_M: 280,
  TURN_CLIMB_FACTOR: 0.75,
  /** exits are tried straight ahead and in steps to either side, up to the largest turn (degrees) */
  EXIT_TURN_STEP_DEG: 30,
  EXIT_TURN_MAX_DEG: 150,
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
  /* short lakes: looked for in this ring around a dock (m), planned for this aircraft mass (kg) in still air */
  LAKE_SEARCH_MIN_M: 1000,
  LAKE_SEARCH_MAX_M: 6000,
  LAKE_PLAN_MASS_KG: 1900,
});
