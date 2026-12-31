// Every number of the simulation in one place, with its unit in the name. Pure data.
// Real-world figures are from the research in docs/PLAN.md; where the game departs from them a comment says so.
import { current } from './region.js';

/** The player's helicopter: Mi-24V. */
export const HELI = {
  MAX_SPEED_MS: 89,              // 320 km/h
  CRUISE_SPEED_MS: 75,           // 270 km/h
  BACK_SPEED_MS: 14,
  ACCEL_MS2: 5.5,                // full stick forward
  BRAKE_MS2: 6.5,                // full stick back
  DRAG_HOLD: true,               // stick let go: the speed is held (the helicopter trims itself)
  MAX_YAW_RATE_HOVER_RAD: 0.85,  // 49 deg/s in the hover
  MAX_BANK_RAD: 0.96,            // 55 deg: what limits the turn at speed, and the most the eye sees
  // Game: the turn at full bank is as tight as if gravity were 2.1 times what it is (3 g across, not 1.4). A real
  // Mi-24 takes 10 s for a half-turn at 160 km/h and 20 s at top speed, too long when drones pass behind a phone's
  // thumb; this is 5 s and 10 s, and slowing down still tightens it. The bank shown is worked out with the same
  // figure (model/flight.js), so full stick is full bank and half the turn looks like half the turn.
  TURN_G_MS2: 21,
  YAW_RESPONSE_PER_S: 5,         // how fast the turn follows the stick: two thirds of it in 0.2 s
  MAX_CLIMB_MS: 12.5,
  MAX_SINK_MS: 14,
  CLIMB_RESPONSE_PER_S: 1.8,
  CEILING_M: 4500,
  PITCH_PER_ACCEL_RAD: 0.035,    // nose down per m/s^2 of acceleration: what the eye reads as "pushing on"
  PITCH_PER_SPEED_RAD: 0.0016,   // and a little more with speed
  ROTOR_SPOOL_S: 9,
  SAFE_FLOOR_M: 6,               // height over the ground the assist will not sink below unless told to land
  LAND_MAX_SINK_MS: 3.5,         // touching down harder than this damages the gear; much harder is a crash
  CRASH_SINK_MS: 8,
  LAND_MAX_SPEED_MS: 9,
  GEAR_HEIGHT_M: 2.1,            // the helicopter's origin above the ground when it stands on its wheels
  HP: 100,
  FUEL_L: 1840,
  BURN_L_PER_S_CRUISE: 0.215,    // about 775 L an hour
  BURN_L_PER_S_HOVER: 0.25,
  FUEL_TIME_SCALE: 3,            // game: fuel burns three times as fast as in life, so a sortie lasts about 45 minutes
  LOW_FUEL_L: 300,
  ROTOR_RADIUS_M: 8.65,
};

/** What the helicopter carries. Counts are real loads for the Mi-24V; one full load is what a base puts back. */
export const LOAD = { GUN_ROUNDS: 1470, AAM: 4, ATGM: 4, ROCKETS: 40, FLARES: 192 };

export const GUN = {                 // Yak-B 12.7 mm four-barrel, in the chin turret
  ROUNDS_PER_S: 70,                  // about 4,200 a minute
  MUZZLE_MS: 810,
  RANGE_M: 1600,
  TRAVERSE_RAD: 1.05,                // 60 deg either side of the nose
  ELEV_UP_RAD: 0.35, ELEV_DOWN_RAD: 1.05,
  DISPERSION_RAD: 0.006,
  DAMAGE: 4,
  TRACER_EVERY: 4,
  BURST_HEAT_PER_S: 0.22, COOL_PER_S: 0.12,   // overheats after about 4.5 s of continuous fire
};
export const AAM = {                 // R-60M heat seeker
  SPEED_MS: 700, ACCEL_MS2: 420, LIFE_S: 12,
  MIN_RANGE_M: 300,
  LOCK_CONE_RAD: 0.35,               // 20 deg off the nose
  LOCK_TIME_S: 1.2,
  TURN_G: 30,
  PROX_FUZE_M: 9, DAMAGE: 80,
  // how far the seeker sees each kind of heat (m): a piston Geran is a faint target, a jet a bright one
  LOCK_RANGE_M: { battery: 500, piston: 2600, jet: 7000, heli: 6000, missile: 4500 },
  COOLDOWN_S: 1.0,
};
export const ATGM = {                // 9M114 Shturm, radio command: the target must stay in front until it hits
  SPEED_MS: 345, LIFE_S: 16,
  MIN_RANGE_M: 400, MAX_RANGE_M: 5000,
  TRACK_CONE_RAD: 0.44,              // 25 deg off the nose
  LOCK_TIME_S: 0.8,
  DAMAGE: 220, BLAST_M: 6,
  COOLDOWN_S: 1.5,
};
export const ROCKET = {              // S-8 80 mm, unguided, from two B-8V20 pods
  SPEED_MS: 520, LIFE_S: 7, SALVO: 2, COOLDOWN_S: 0.28,
  DISPERSION_RAD: 0.008, DAMAGE: 60, BLAST_M: 14, GRAVITY_MS2: 9.81,
};
export const FLARE = {
  SALVO: 4, COOLDOWN_S: 0.9, BURN_S: 4.5,
  COVER_S: 2.6,                      // a salvo protects for this long
};

/**
 * Enemy aircraft. speedMs is the cruise; altM the usual height over the ground; hp is how much 12.7 mm it takes;
 * heat names the R-60 seeker row; warheadKg sizes the blast (and the damage where it lands).
 */
export const AIR = {
  geran2: { name: 'Geran-2', speedMs: 50, diveMs: 72, altM: [120, 1400], hp: 24, heat: 'piston', warheadKg: 50, spanM: 2.5, lengthM: 3.5, score: 100 },
  geran2armed: { name: 'Geran-2 (R-60)', speedMs: 50, diveMs: 72, altM: [300, 1400], hp: 24, heat: 'piston', warheadKg: 50, spanM: 2.5, lengthM: 3.5, score: 180, rearMissile: true },
  gerbera: { name: 'Gerbera', speedMs: 44, diveMs: 50, altM: [150, 1800], hp: 8, heat: 'piston', warheadKg: 0, spanM: 2.5, lengthM: 2.0, score: 40, decoy: true },
  geran3: { name: 'Geran-4', speedMs: 125, diveMs: 150, altM: [1800, 3800], hp: 28, heat: 'jet', warheadKg: 50, spanM: 2.5, lengthM: 3.5, score: 260 },
  orlan: { name: 'Orlan-10', speedMs: 30, diveMs: 30, altM: [1400, 2400], hp: 10, heat: 'piston', warheadKg: 0, spanM: 3.1, lengthM: 2.0, score: 200, spotter: true },
  // (the small ones of the front, on a glass fibre: fpv.js)
  fpv: { name: 'FPV drone', speedMs: 33, diveMs: 33, altM: [60, 60], hp: 2, heat: 'battery', warheadKg: 0, spanM: 0.5, lengthM: 0.75, score: 100, fpv: true },
  lancet: { name: 'Lancet', speedMs: 30, diveMs: 83, altM: [200, 600], hp: 6, heat: 'piston', warheadKg: 4, spanM: 1.0, lengthM: 1.65, score: 150 },
  kh101: { name: 'Kh-101', speedMs: 195, diveMs: 220, altM: [40, 80], hp: 30, heat: 'jet', warheadKg: 400, spanM: 3.0, lengthM: 7.45, score: 600 },
  ka52: { name: 'Ka-52', speedMs: 70, diveMs: 80, altM: [40, 250], hp: 110, heat: 'heli', warheadKg: 0, spanM: 14.5, lengthM: 14, score: 800, gunship: true },
};
export const DRONE = {
  BLAST_M_PER_KG_ROOT: 9,            // a kill closer than this times the root of the warhead's kg hurts the hunter
  BLAST_DAMAGE: 45,
  DIVE_START_M: 1800,                // a strike drone noses over this far from its target
  EVADE_RANGE_M: 500,                // a drone with a rear camera starts weaving when the hunter is this close behind
  REAR_MISSILE_CONE_RAD: 0.5, REAR_MISSILE_RANGE_M: 1500, REAR_MISSILE_AIM_S: 5,
  SPOTTER_ORBIT_M: 1500, SPOTTER_CALL_S: 240,   // an Orlan left alone this long over a base brings a missile strike
};

/** Enemy ground and sea units. rangeM/minAltM/maxAltM describe what an air-defence unit can engage. */
export const GROUND = {
  tor: { name: 'Tor-M2', hp: 160, sam: 'radar', rangeM: 12000, radarM: 22000, minAglM: 28, missiles: 8, reloadS: 9, score: 900 },
  pantsir: { name: 'Pantsir-S1', hp: 140, sam: 'radar', rangeM: 15000, radarM: 28000, minAglM: 22, missiles: 12, reloadS: 7, gunRangeM: 3200, score: 900 },
  strela: { name: 'Strela-10', hp: 110, sam: 'ir', rangeM: 5000, minAglM: 20, missiles: 4, reloadS: 12, score: 500 },
  manpads: { name: 'Igla team', hp: 10, sam: 'ir', rangeM: 5200, minAglM: 12, missiles: 2, reloadS: 25, score: 250 },
  zu23: { name: 'ZU-23-2', hp: 60, gunRangeM: 2200, score: 250 },
  truck: { name: 'Supply truck', hp: 30, speedMs: 14, score: 80 },
  btr: { name: 'BTR-82', hp: 90, speedMs: 13, gunRangeM: 1500, score: 200 },
  tank: { name: 'T-72', hp: 240, speedMs: 10, score: 350 },
  // (the ground war's, front-field.js: gunShare: of what a flak gun's burst does. near: known only to who is close, it makes no ring on the map)
  ifv: { name: 'BMP-2', hp: 110, gunRangeM: 1500, gunShare: 0.6, near: true, score: 220 },
  gunpit: { name: 'Howitzer', hp: 80, score: 300 },
  mortar: { name: 'Mortar', hp: 45, score: 150 },
  nest: { name: 'Machine-gun post', hp: 70, gunRangeM: 900, gunShare: 0.3, near: true, score: 120 },
  boat: { name: 'Assault boat', hp: 22, speedMs: 13, sea: true, score: 120 },
  artillery: { name: 'Howitzer', hp: 80, score: 300 },
  radar: { name: 'Radar', hp: 70, score: 500 },
  launcher: { name: 'Drone launcher', hp: 60, score: 600 },
  depot: { name: 'Ammunition dump', hp: 120, score: 700, bigBlast: true },
};
export const SAM = {
  radar: { SPEED_MS: 820, LIFE_S: 24, TURN_G: 22, PROX_FUZE_M: 14, DAMAGE: 70, TRACK_S: 4.5 },   // flares do nothing
  ir: { SPEED_MS: 560, LIFE_S: 13, TURN_G: 16, PROX_FUZE_M: 8, DAMAGE: 45, TRACK_S: 2.5, FLARE_DECOY: 0.78 },
  r60: { SPEED_MS: 700, LIFE_S: 9, TURN_G: 24, PROX_FUZE_M: 9, DAMAGE: 55, FLARE_DECOY: 0.85 },
  AA_GUN_DAMAGE_PER_S: 9,            // inside an anti-aircraft gun's range and in its sight
  RADAR_MAST_M: 12,
};

/** Bases: how fast a standing helicopter is put back in order. Life: 15 to 25 minutes; the game: half a minute. */
export const BASE = {
  PAD_RADIUS_M: 60,
  REARM_S: 26,
  REPAIR_HP_PER_S: 6,
  FUEL_L_PER_S: 95,
  STRIKE_CLOSED_S: 180,
};

export const RADAR = {
  GROUND_CONTROL_RANGE_M: 90000,     // friendly radar sees this far from any open base
  LOW_BLIND_AGL_M: 60,               // lower than this and further than HORIZON_M from a base, a contact drops off the picture
  HORIZON_M: 35000,
  SWEEP_S: 4,                        // contacts refresh on the map this often
};

export const REWIND = { SECONDS: 30, SNAPSHOT_EVERY_S: 0.25 };
export const STEP_S = 1 / 60;

// ---------------------------------------------------------------------------------------------------------------
// Added with the simulation (model/sim.js and its parts). Game-feel numbers, not research: tune them here.
// ---------------------------------------------------------------------------------------------------------------

/** How the stick becomes motion (model/flight.js), beyond the helicopter's own figures in HELI. */
export const FLIGHT = {
  SPEED_TAPER_MS: 14,            // the push fades over the last this-much speed below the top speed
  BACK_ACCEL_MS2: 3,             // backing up is gentle
  ROLL_RESPONSE_PER_S: 6,        // how fast the bank the eye sees follows the turn
  PITCH_RESPONSE_PER_S: 2.5,
  PITCH_PER_CLIMB_RAD: 0.006,    // nose up per m/s of climb
  CEILING_FADE_M: 600,           // the climb rate falls to nothing over the last this-much below the ceiling
  LOOK_AHEAD_S: [1, 2.2, 3.6],   // the ground assist looks this many seconds along the track
  ASSIST_CLIMB_MS: 16,           // what the assist may climb at to clear rising ground
  ASSIST_ANTICIPATE: 0.6,        // share of that climb it counts on when it looks ahead
  FLOOR_STIFF_PER_S: 1.2,        // sink allowed per metre of room above the floor
  FLOOR_HARD_SHARE: 0.5,         // the helicopter is lifted back above this share of SAFE_FLOOR_M (unless landing) ...
  PULLUP_ROOM_M: 3, PULLUP_SPEED_MS: 25,  // the pull-up warning: this far below the floor, at this speed
  FLOOR_LIFT_MS: 40, FLOOR_LAST_M: 0.5,   // ... at this rate, and is never nearer the ground than this
  SETTLE_AGL_M: 40,              // landing: below this the sink is eased ...
  TOUCH_SINK_MS: 1.6,            // ... down to this at the wheels
  TAKEOFF_LIFT: 0.1, TAKEOFF_ROTOR: 0.9,
  DAMAGED_HP: 40,                // below this the engines lose power ...
  DAMAGED_SHARE: 0.55,           // ... down to this share of speed and climb at 0
  HARD_LANDING_DAMAGE: 12, HARD_SINK_DAMAGE_PER_MS: 6, HARD_SPEED_DAMAGE_PER_MS: 2,
  CRASH_SPEED_FACTOR: 2.2,       // touching down faster than LAND_MAX_SPEED_MS times this is a crash
  FALL_SINK_MS: 32, FALL_ACCEL_MS2: 11, FALL_SPIN_RAD_S: 2.6, FALL_MAX_S: 7,   // shot down: the last seconds
  AUTOROT_SINK_MS: 9,            // engines out: the rotor windmills and the helicopter sinks at this
  AUTOROT_GLIDE_MS: 22, AUTOROT_SLOW_MS2: 1.5,
  AUTOROT_FLARE_AGL_M: 20, AUTOROT_FLARE_SINK_MS: 2.6, AUTOROT_FLARE_SLOW_MS2: 3.5,
  FAST_BURN_SHARE: 0.35,         // extra fuel burn at top speed over the cruise burn
  EDGE_WARN_M: 3000,             // the radio warns this far from the edge of the map
  EDGE_TURN_M: 900,              // and here the helicopter is turned back toward the middle
  EDGE_STOP_M: 60,
  STILL_BEFORE_SERVICE_S: 1.5,
  NO_FUEL_END_S: 3,              // standing with dry tanks behind the enemy's front this long ends the sortie (elsewhere a truck comes: TANKER)
};

/** The fuel truck that comes to a helicopter standing dry in a field (model/tanker.js). */
export const TANKER = {
  CALL_AFTER_S: 1.5,             // standing dry this long calls it (the ground round about is worked out meanwhile)
  RUN_M: 240, GONE_M: 255,       // it comes from this far, and is gone when it is this far off again
  SPEED_MS: 11.5, BRAKE_MS2: 1.9, PULL_MS2: 1.4,
  BEND_R_M: 18,                  // its turning circle, of the middle of the rear axles
  TANK_SHARE: 0.4,               // what it gives: this share of a full tank ...
  REACH_SHARE: 1.35, SPARE_L: 120,   // ... or what the nearest open base takes, so much more and this on top
  FLOW_S: 22, FLOW_MOST_S: 32,   // and it runs this long (a bigger load runs faster, up to the longer time)
  LEAST_L: 90,                   // "enough" is heard once this much is in: less would not lift for long
  CLEAR_M: 4.6,                  // the helicopter lifts when the driver is this far from its middle line
  AGAIN_M: 500,                  // a second landing this far from a truck still at work gets a new one
};

/** 'land': the automatic approach to the nearest open pad. */
export const AUTOPILOT = {
  CANCEL_STICK: 0.2,             // any push of the stick bigger than this takes the helicopter back
  CANCEL_S: 0.15,                // and lasting longer: the first of two fingers that come to look round is no push
  THERE_M: 2000, CONTACT_M: 2500,                // here it gives the controls back: at the point, near the drone
  LEVEL_M: 7000,                 // from here on it goes to the drone's height
  CRUISE_AGL_M: 180, HIGH_AGL_M: 700, LOWEST_M: 70, OVER_M: 40,
  LOOK_S: 0.5, LOOK_AHEAD_M: 1100, LOOK_R_M: 90, LOOK_STEP_S: 4,
  TURN_MS: 45, CLIMB_MS: 25, CLIMB_FIRST_M: 30,
  LOST_S: 25,                    // a drone the radar has lost is flown for this long yet
};
export const AUTOLAND = {
  RANGE_M: 2500,
  OFFER_OFF_RAD: 1.05, KEEP_OFF_RAD: 1.75,      // the button is offered with the base no farther off the nose than this, and stays until so far
  OVER_M: 300, OVER_MS: 15,      // or slowly over the base itself
  CANCEL_STICK: 0.25,            // any input bigger than this takes the helicopter back
  SPEED_MS: 55, SLOW_MS2: 1.8, MIN_SPEED_MS: 2.5,   // it brakes at this so as to arrive slow
  GLIDE: 0.1,                    // height over the ground per metre still to go
  HOVER_AGL_M: 10, MAX_AGL_M: 120,
  NEAR_M: 25,                    // inside this it stops, turns to the pad's heading and sets down
  CENTRED_M: 5, SLIDE_MS: 4,                   // sideways creep onto the pad's centre
  SINK_LIFT: -0.7,
};

/** Picking a target for the player (model/weapons.js). */
export const TARGET = {
  RANGE_M: 9000,
  ANGLE_WEIGHT_M: 6000,          // a radian off the nose counts like this many metres further away
  THREAT_BONUS_M: 1500,          // something that can shoot at us counts this much nearer
  STRIKE_BONUS_M: 600,           // so does something carrying a warhead
  STICKY_M: 900,                 // the present target is kept unless another beats it by this much
  HIDDEN_M: 30000,               // one behind the ground or a wall counts this much further away (more than range and angle together
                                 // can come to: it cannot be locked or shot, so whatever can be seen goes before it)
  HIDDEN_KEEP_S: 3,              // (the present target, once it has been out of sight this long: a house passing between is not a reason to let go)
  SIGHT_EVERY_S: 0.1,            // how often the marked target is looked for
  RETHINK_S: 0.25,
  MANUAL_S: 12,                  // after the player picks a target the automatic choice keeps out this long
};

/** More of the gun, the missiles and the rockets than the tables above carry. */
export const GUNNERY = {
  BURSTS_PER_S: 10,
  TURRET_RATE_RAD_S: 2.2,
  JAM_CLEAR: 0.6,                // a jammed gun fires again once its heat is below this
  GROUND_SIZE_M: 6, BOAT_SIZE_M: 8,
  EVADE_HIT_SHARE: 0.6,          // a weaving drone is this much harder to hit
  FREE_CONE_RAD: 0.035,          // firing along the nose: what lies this close to the line can be hit
  FREE_DEPRESS_RAD: 0.03,        // the gun's rest line sits a little under the nose
  MUZZLE_FORWARD_M: 5, MUZZLE_DOWN_M: 1.6,
  // share of 12.7 mm damage that gets through armour
  ARMOUR: { tank: 0.06, btr: 0.45, tor: 0.6, pantsir: 0.6, strela: 0.6, depot: 0.5, ka52: 0.7 },
};
export const MISSILE = {
  AAM_LOCK_ELEV_RAD: 0.7,        // the R-60's seeker is slaved to the sight: it locks this far above or below the nose
  LOCK_FALL_S: 0.5,              // a broken lock drains in this long
  LAUNCH_DROP_M: 1.8,
  LAUNCH_SPEED_MS: 40,           // what the motor adds at once
  LEAD_MAX_S: 4,
  ATGM_TURN_G: 12, ATGM_ACCEL_MS2: 260, ATGM_HIT_M: 3,
  MIN_STEER_SPEED_MS: 120,       // a slow missile turns as if it flew at least this fast (keeps the first moments sane)
  AAM_POP_M: 6, MISS_POP_M: 5,   // the size of a missile's own burst, for the effect
  ATGM_LOW_HELI_AGL_M: 60, ATGM_LOW_HELI_SPEED_MS: 15,   // a helicopter hovering this low is a Shturm target
  LOST_LIFE_S: 2.5,              // a missile that lost its guidance flies on this long, then destroys itself
  SAM_ACCEL_MS2: 380, SAM_LAUNCH_SPEED_MS: 120,
  DECOY_LIFE_S: 1.6,
  // (rockets that come in flat fall long and short: with the help they are kept so near the marked target, metres)
  ROCKET_ASSIST_SPREAD_M: 11, ROCKET_ASSIST_ON_M: 12,
  ROCKET_ASSIST_CONE_RAD: 0.14, ROCKET_ASSIST_MIN_M: 300, ROCKET_ASSIST_MAX_M: 2600, ROCKET_ASSIST_ELEV_RAD: 0.22,
  // Rockets at an aircraft. Game: the S-8 has no such fuze. A rocket passing this close to an aircraft's wingtip
  // goes off, and its fragments do this much: the end of a Geran-2; a jet drone or a cruise missile takes both
  // rockets of a pair, a Ka-52 five.
  ROCKET_AIR_FUZE_M: 6, ROCKET_AIR_DAMAGE: 25,
  // Game: the pods do not swing either, and without it no salvo ever met a drone. With full aim help a salvo is
  // led onto the marked aircraft while the shot is on (model/weapons.js: airShot), which is made to mean that a
  // pair will probably do its work (6 times in 10 or better, measured):
  //  - the meeting point inside ROCKET_ASSIST_CONE_RAD of the nose, within ROCKET_AIR_ELEV_RAD of level, in plain
  //    sight, and no further than ROCKET_AIR_MAX_M: beyond that the rockets' scatter is wider than the fuze;
  //  - the target crossing the line of sight no faster than ROCKET_AIR_CROSS_MS: a Geran within 30 degrees of dead
  //    astern or head-on, not one flying past;
  //  - the target cannot have swerved far by the time they arrive. A drone weaves at about ROCKET_AIR_SWERVE_RAD_S
  //    (DRONE_FLIGHT.WEAVE_RAD x 2 pi x WEAVE_PER_S), so in t seconds it may be speed x that x t^2 / 2 off the
  //    lead: no more than ROCKET_AIR_SWERVE_M, or ROCKET_AIR_SWERVE_BOTH_M for a target that takes both rockets
  //    of the pair. That is about 500 m for a Geran-4 and 700 m for a Ka-52; a Geran-2 is held by the scatter;
  //  - the helicopter will be further from the burst than ROCKET_AIR_MIN_M and than the target's warhead reaches
  //    plus ROCKET_AIR_BLAST_MARGIN_M. An undamaged Kh-101 (two rockets, 360 m of warhead) is never on.
  ROCKET_AIR_MIN_M: 200, ROCKET_AIR_BLAST_MARGIN_M: 20, ROCKET_AIR_MAX_M: 1250,
  ROCKET_AIR_ELEV_RAD: 0.26, ROCKET_AIR_CROSS_MS: 25,
  ROCKET_AIR_SWERVE_RAD_S: 0.1, ROCKET_AIR_SWERVE_M: 13, ROCKET_AIR_SWERVE_BOTH_M: 5,
  PIPPER_STEP_S: 0.1,
};
export const FLARES = {
  DECOY_RANGE_M: 2500,           // a heat seeker this close when the flares go rolls against them
  THROW_MS: 22, SINK_MS2: 5, DRAG_PER_S: 0.8,
};
export const WRECK = {
  KEEP_S: 6,                     // a shot-down aircraft lies burning this long, then is cleared away
  SINK_S: 8,                     // a boat goes under in this long
  DRAG_PER_S: 0.35, GRAVITY_MS2: 9.81, MAX_FALL_MS: 70, TUMBLE_RAD_S: 3.2,
  CRASH_BLAST_M: 10,
  DEPOT_BLAST_M: 90, DEPOT_DAMAGE: 150,
};
/** Strike drones beyond DRONE: the reach of a warhead set off by the kill, and how they fly. */
export const DRONE_FLIGHT = {
  // A warhead set off by the kill hurts out to BLAST_M_PER_KG_ROOT * sqrt(kg) * BLAST_REACH: 127 m for a Geran.
  // (A quarter of the root rule, 16 m, is the blast alone; the fragments and the burning airframe reach much
  // further, and a danger nobody ever meets is no rule at all.)
  BLAST_REACH: 2,
  TURN_RAD_S: 0.32, EVADE_TURN_RAD_S: 0.6,
  WEAVE_RAD: 0.07, WEAVE_PER_S: 0.23, EVADE_WEAVE_RAD: 0.55, EVADE_WEAVE_PER_S: 0.9,
  EVADE_DROP_M: 160, EVADE_MIN_ALT_M: 40, EVADE_REAR_RAD: 1.05,   // "behind" is within 60 deg of the tail
  CLIMB_MS: 8, TERRAIN_FOLLOW_PER_S: 0.6, ALT_GAIN_PER_S: 0.5, LEAST_AGL_M: 15,
  WAYPOINT_REACH_M: 450,
  DIVE_TURN_RAD_S: 0.7, DIVE_ACCEL_MS2: 6, IMPACT_NEAR_M: 14, ASSET_HIT_M: 220,
  LANCET_HUNT_M: 2200, LANCET_ORBIT_M: 700, LANCET_LOITER_S: 25, LANCET_SEES_M: 2600,
  LANCET_PREY_SPEED_MS: 12, LANCET_PREY_AGL_M: 40, LANCET_BLAST_M: 16, LANCET_DAMAGE: 40,
  STRIKE_WARN_S: 20, STRIKE_BLAST_M: 140, STRIKE_AGL_M: 40, STRIKE_DAMAGE: 70, STRIKE_SIZE_M: 70,
};
/** The Ka-52: how it hunts. Its Igla-V shots fly as SAM.ir. */
export const KA52 = {
  DETECT_M: 9000, FORGET_M: 13000, LOOK_EVERY_S: 0.5,
  MISSILE_RANGE_M: 5000, MISSILE_CONE_RAD: 0.3, MISSILE_RELOAD_S: 14, MISSILES: 4,
  GUN_RANGE_M: 1400, GUN_CONE_RAD: 0.3,
  FLARE_DECOY: 0.4, FLARE_RANGE_M: 1800,
  MAX_INTO_UA_M: 4000,           // it never goes further than this over Ukrainian-held ground
  TURN_RAD_S: 0.34, PATROL_SHARE: 0.7,
  MIN_AGL_M: 40, MAX_AGL_M: 250, CLIMB_MS: 9,
  BREAK_M: 350, EXTEND_S: 13, COOL_OFF_S: 20,
};
/** Air defence beyond SAM and GROUND. */
export const DEFENCE = {
  EASY_TRACK_FACTOR: 1.6, EASY_RANGE_FACTOR: 0.8, EASY_GUN_FACTOR: 0.6, EASY_MISSILE_FACTOR: 0.6,
  RADAR_LOW_SHARE: 0.8,          // a radar missile in flight loses the helicopter below this share of the unit's floor
  TRACK_FALL_PER_S: 1.5,         // a broken track drains this fast
  GUN_BURST_S: 0.3, GUN_HIT_DAMAGE: 3,
  GUN_FAR_SHARE: 0.25,           // an anti-aircraft gun at the end of its range does this share of its damage
  GUN_CROSS_MS: 40,              // crossing its sight at this speed halves it again
  UNIT_HEIGHT_M: 1.5,            // where our missiles aim on a unit
  UNIT_TOP_M: 5,                 // the top of a vehicle: what the crew's sight has to see over the ground between
  IR_SEEKER_UP_M: 2,
};
/** What ground control says and when. */
/** The second helicopter (model/wingman.js). Its gun is the player's; SKILL is how much of the player's hit chance it gets. */
export const WING = {
  ROUNDS: 900, LOW_ROUNDS: 40, REARM_S: 40, SKILL: 0.25, BURST_S: 1.4, PAUSE_S: 1.8, GAP_S: 0.1,
  FIRE_M: 900, TRAIL_M: 480, CLOSE_IN_M: 1500, REACH_M: 45000,
  FASTEST_PREY_MS: 60, HIGHEST_PREY_M: 2500,      // the jets, and what flies very high, it leaves to the player's missiles
  PLAYERS_M: 6000, PLAYERS_COST_M: 15000, SAME_GROUP_COST_M: 6000, YIELD_M: 2500,
  STAY_M: 4000,                  // told to stay with the player, it takes only what comes this near to the player
  POST_SHARE: 0.7,               // sent to a place, it stops this share of the drones that come for it
  PREY_OVER_M: 4000,             // told to shoot one drone down, it follows it over their side no further than this
  POST_M: 26000,                 // sent to a place alone, it meets what comes for it this far out
  LEAD: 2,                       // it stops hunting this many kills ahead of the player
  LOOK_S: 1.5, FLOOR_EVERY_S: 0.5, FLOOR_M: 95, CLEAR_M: 40, OVER_M: 25,
  TURN_RAD_S: 0.42, SLOWEST_MS: 12, HOLD_M: 420, HOLD_MS: 32, ASIDE_M: 130, BEHIND_M: 40, PLAYER_UP_M: 15,
  PAD_M: 14, PAD_CLEAR_M: 900, CLEAR_UP_M: 80,
  // told to come along in the endless world (model/wing-ground.js)
  ALONG_M: 6500,                 // it attacks what stands this near to the player
  KEEP_LOOK_M: 45000, KEEP_M: 900,       // it keeps this far outside the reach of radar missiles
  RUN_MS: 45, RUN_BREAK_M: 420, RUN_AWAY_S: 8, GROUND_FIRE_M: 1000,
  GUN_HITS: 0.08, GUN_COSTS: 7, MISSILE_HITS: 0.02, MISSILE_COSTS: 28,   // a second in the reach of a gun or a heat seeker: how likely it is hit, and what of its hull (100) that costs
  HURT_HP: 45, MEND_S: 1.3,      // it goes home with less than this, and stands there so much longer for each point
};
/** Who may talk when (model/chatter.js): the quiet a line needs before it, and how long it waits for that. */
export const TALK = { HELLO_S: 9, GAP_S: 5, STALE_S: 9, IDLE_S: 32, SIGHT_SHARE: 0.9, AT_POST_M: 4000, BESIDE_M: 600 };
/** With the sky empty and the player up, the next wave is this near (model/missions.js). */
export const HURRY = { NEXT_S: 18 };
export const CONTROL = {
  VECTOR_EVERY_S: 40,
  EYES_AIR_M: 4500,              // the crew sees aircraft this far (with a clear line)
  EYES_GROUND_M: 7000,
  ENTS_PER_STEP: 6,              // how many contacts the picture re-checks each step
  LOW_M: 500, VERY_LOW_M: 100, MEDIUM_M: 2000,
};
/** Placing units: how far from the asked point a spawn may be moved to stand on the right kind of ground. */
/** How far a wave may stray from its script (model/missions.js): a wave never starts nearer than the script says. */
export const VARY = {
  SIDE_M: 3500, FARTHER: 1.2,          // to either side at the start, and this many times as far out at most
  LOWER: 0.75, HIGHER: 1.5,            // its height, times this
  LOOSE: 0.3,                          // how loosely a drone keeps its place, in spacings
  SOONER: 0.85, LATER: 1.2,            // the gaps between waves, times this (one draw for a sortie)
};
export const SPAWN = { SETTLE_STEP_M: 125, SETTLE_MAX_M: 2500, FORMATION_M: 260, COLUMN_M: 70 };


/**
 * Solid things (model/world.js says what stands where; model/obstacles.js what touching it does). A wall, a mast, a
 * span or a tree's stem ends the flight; leaves are forgiving when brushed slowly.
 */
export const SOLID = {
  CROWN_CRASH_MS: 18,            // into a tree's crown faster than this (65 km/h) is a crash; slower is a rotor strike
  STRIKE_DAMAGE: 5,              // a rotor strike costs this much hull at the first touch,
  STRIKE_REPEAT_S: 3,            // and again (and is called again) for every so long the blades stay in the leaves;
  STRIKE_DAMAGE_PER_S: 10,       // sitting in them costs this much a second more,
  STRIKE_SIT_MS: 4,              // which is: slower than this
  STRIKE_PUSH_MS: 2.5,           // the leaves throw the helicopter up at this rate unless the lift is held down
  STRIKE_DRAG_PER_S: 0.5,        // the leaves take this share of the speed a second
  STRIKE_AGAIN_S: 1.5,           // a strike is a new one (the first-touch cost, the call) after this long clear of leaves
  WOOD_DEEP_M: 5,                // the fuselage this far down inside a crown has more leaves over it than a rotor cuts: a crash
  ROOF_SINK_MS: 2.5,             // settling onto a flat roof no faster than this, and no faster over it than
  ROOF_SPEED_MS: 6,              // this, is a rough bump; anything more is a crash
  ROOF_DAMAGE: 12,               // what the bump costs
  ROOF_BOUNCE_MS: 3,             // and how fast the helicopter is thrown back up;
  ROOF_HOVER_M: 1,               // after it the helicopter is held this far over that roof
  ROOF_CLEAR_M: 8,               // until it has flown off it or climbed this much higher
  ROOF_LEAST_M: 3,               // a top narrower than twice this is not a roof (a chimney, an aerial)
  ROOF_BAND_M: 1.0,              // the wheels are "on" a roof within this of its top
  WARN_S: 3,                     // an obstacle on the way is called no later than this long before it is met,
  WARN_MOST_S: 6,                // and as much earlier, up to this, as the pilot needs to get over it:
  WARN_REACT_S: 1.3,             // this long to hear the call and pull, then the climb to its top
  WARN_SPARE_M: 1.5,             // with this much to spare round the helicopter
  WARN_SLOW_MS: 20,              // below this speed the pilot is among things on purpose: nothing to spare, and the
  WARN_SLOW_S: 2,                // look is this long
  WARN_MIN_MS: 10,               // (no call below this speed: hovering among things is the pilot's business,
  WARN_SINK_MS: 0.3,             // but sinking faster than this it is told when there is no room to go down:
  WARN_SINK_M: 3,                // a wall or a tree inside the rotor's reach that the blades would be in this much further down)
  WARN_CHORD_RAD: 0.3,           // in a turn the way is looked along as chords of the arc, each no more of a turn than this
  FLOOR_LOOK_S: 3.6,             // the ground assist takes the tops of the trees this far ahead for ground,
  OVER_TREES_M: 3,               // and keeps the wheels this far over them,
  TREE_CLIMB_MS: 6,              // counting on no more climb than this to get there (it has far more: a tree is a cliff)
  TREE_BEHIND_M: 3,              // a tree is called when the assist is this far short of the climb it takes
  WARN_EVERY_S: 0.1,             // how often the path is looked along
  WARN_AGAIN_S: 5,               // the call for a thing that stays ahead is not repeated sooner than this
  WARN_NEW_S: 1,                 // and a new thing is not called sooner than this after the last call
  WARN_WORDS_S: 20,              // nor the same thing named in words sooner than this (the tone sounds each time)
  TREE_SCREEN_M: 300,            // trees that stand between a radar and the helicopter, within this of the helicopter, are
                                 // clutter to the radar: its floor is counted from their tops (obstacles.js: treeScreen)
  HEAVY_HIT_HP: 1,               // what a drone on its mark costs a landmark: one heavy hit
  HEAVY_HIT_KG: 50,              // and the warhead that is: the helicopter's own fire on a landmark counts by weight,
  OWN_KG: { s8: 3.6, shturm: 5.3, r60: 3, round: 0.05 },   // a rocket's, a missile's, one 12.7 mm round's
  OWN_FIRE_M: { s8: 6, shturm: 7, r60: 5, round: 3 },      // and lights a fire this wide where it lands
  CHECK_FIRE_AGAIN_S: 20,        // "Check fire!" is said again after this long without a hit on it
  CRASH_HP_SHARE: 0.5,           // a helicopter flying into a landmark costs it this share of all it can take (rounded up),
  CRASH_BLAST_M: 42,             // in an explosion this large,
  CRASH_FIRE_M: 16,              // and leaves a fire this wide where it went in
  HIT_FIRE_M: 12,                // a drone on its mark leaves one this wide
  FIRE_JOIN_M: 20,               // a hit this close to a fire that still burns feeds it,
  FIRE_MOST_M: 18,               // up to this width
  FIRES_KEPT: 16,                // fires remembered (the oldest goes out when there are more)
  RUINS_KEPT: 120,               // burnt-out lots remembered (with more, the one farthest from the helicopter stands again)
  FELLED_KEPT: 240,              // and felled trees
  SIGHT_M: 3000,                 // a wall hides what is behind it within this of the helicopter (see obstacles.js)
  GROUND_SWELL_M: 60,            // (how much the ground may rise along such a line: above that and the tallest mast, nothing is asked)
  AGAINST_M: 4,                  // a unit this close to a wall is not hidden by that wall
  RUIN_LEAST_M: 4,               // a warhead burns out the buildings within this of it, and a metre more for the
  RUIN_MOST_M: 15,               // square root of each kilogram it carries, up to this
  SHOT_RUIN_M: 5,                // (a rocket or a missile: what it burns out round where it lands)
  WRECK_RUIN_M: 6,               // (an aircraft shot down)
  SPAWN_CLEAR_M: 10,             // a unit is not stood nearer a wall than this
  DRONE_LOOK_S: 6,               // an enemy aircraft keeps above the roofs on its way this far ahead,
  DRONE_FAR_S: 30,               // and above what stands taller than roofs (a mast, a tall chimney) this far ahead,
  DRONE_OVER_M: 15,              // by this much,
  DRONE_LOOK_M: 45,              // looking this far to either side of its way
  DRONE_SWING: 0.2,              // (and for the tall things this much further for each metre ahead: it weaves),
  DRONE_LOOK_EVERY_S: 0.25,      // this often
  DIVE_ANYWAY_M: 150,            // a strike drone whose line to its mark is not clear of walls dives all the same this close
  AUTOLAND_OVER_M: 12,           // the auto-land keeps this far over whatever stands under its approach
  AUTOLAND_LOOK_M: 60,           // looking this far round and ahead
};

/**
 * The endless world (model/front.js). "Hours" are the world's own: its clock runs CLOCK times as fast as play, so a
 * day goes by in three hours of play and one hour in seven and a half minutes.
 */
/**
 * Our own air defence in the endless world (model/guard.js). Every post works from what it has: MAG in the weapon (rounds,
 * missiles, drones on the pads), STORE more beside it, LOAD_N of them put in every LOAD_S seconds while it has nothing to shoot
 * at or nothing left to shoot, and a lorry with a new STORE after SUPPLY_H hours once half of it is gone. Ranges, magazines and
 * rates are about those of the real ones: two heavy machine guns on a pick-up; a Gepard (2 x 35 mm, 640 rounds); a launcher
 * with eight missiles that reach 40 km; drones that ram, flown one at a time by one pilot. HIT: how often a burst, a missile
 * or one pass of a drone tells (a burst: right in front of the gun), an estimate.
 */
export const GUARD = {
  LOOK_S: 0.5, AIM_S: 1.6, EYE_M: 4.5, AXLE_M: 2.4, FAST_MS: 100,
  SEEN_M: 9000, ROUND_MS: 900, OFF_M: 26,      // tracers are sent out for somebody this near; how far off a burst goes, for each kilometre
  SMALL: { fpv: 0.25, lancet: 0.35, orlan: 0.6 },          // small ones are harder to hit with a gun
  WORD_S: 75, WORD_M: 30000,
  jammer: { REACH_M: 15000, MAG: 1, STORE: 0, SHOT: 1, LOAD_N: 1, LOAD_S: 1, SUPPLY_H: 1 },          // (jam.js: it needs no ammunition)
  truck: { REACH_M: 1800, MAG: 200, STORE: 800, SHOT: 24, BURST_S: 1.3, REST_S: 1.6, EVERY_S: 0.14, HIT: 0.07, LOAD_N: 200, LOAD_S: 30, SUPPLY_H: 3 },
  gepard: { REACH_M: 3500, MAG: 640, STORE: 640, SHOT: 20, BURST_S: 1.1, REST_S: 1.4, EVERY_S: 0.1, HIT: 0.3, LOAD_N: 20, LOAD_S: 22, SUPPLY_H: 4 },
  // (a slow drone gets a missile only from INNER_M on: farther out it is for the guns and the interceptors)
  battery: { REACH_M: 40000, INNER_M: 15000, LEAST_M: 1000, MAG: 8, STORE: 8, SHOT: 1, REST_S: 4, HIT: 0.85, LOAD_N: 1, LOAD_S: 100, SUPPLY_H: 12, OFF_MS: 30, UP_S: 0.9, ACCEL_MS2: 300, TOP_MS: 850, TURN: 5, FUZE_M: 14, LIFE_S: 70, TRIES: 1 },
  team: { REACH_M: 18000, MAG: 3, STORE: 9, SHOT: 1, REST_S: 5, HIT: 0.4, LOAD_N: 1, LOAD_S: 60, SUPPLY_H: 4, OFF_MS: 2, UP_S: 1.6, ACCEL_MS2: 12, TOP_MS: 86, TURN: 2.5, FUZE_M: 3, LIFE_S: 400, TRIES: 2, ARM_S: 4,
    AHEAD_COS: 0.94, AHEAD_M: 5000, FAST_HIT: 0.15 },      // a jet only while it comes nearly straight at them from farther than this, with one pass at it
  // the F-16 (fighter.js). COMES: how often one is up when jets are seen. READY_H: hours until the next
  f16: { COMES: 0.7, READY_H: 3, MAG: 4, ALT_M: 3800, FLIES_MS: 270, TURN_RAD_S: 0.1, BANK_RAD: 1.1, REACH_M: 30000, LEAST_M: 3000, CONE_RAD: 0.8, REST_S: 5, FAR_M: 4000,
    HIT: 0.6, UP_S: 0.8, ACCEL_MS2: 160, TOP_MS: 1000, TURN: 3, FUZE_M: 14, LIFE_S: 60, TRIES: 1 },
  TUBES_RAD: -Math.PI / 2, CLEAR_M: 25, SINK_MS: 7, DOWN_S: 300, ROUND_AGAIN_S: 5,
};
/**
 * Jamming (model/jam.js). REACH_M: published figures for stations of this kind lie between 10 and 20 km. share: how many lose
 * their way on one flight from the edge of a station's reach to the station; an estimate. (Ukraine has said that up to nearly half of
 * all in a night were lost to jamming, most of them decoys, and that the Gerans' newer aerials have made that harder.) What
 * is not in the list cannot be jammed. DRIFT: how far beside its mark it comes down, as a share of what it still had to fly.
 */
export const JAM = {
  REACH_M: 15000, EVERY_S: 1, MAST_M: 5.5,
  KINDS: { gerbera: { by: 'satellites', share: 0.6 }, geran2: { by: 'satellites', share: 0.25 }, geran2armed: { by: 'satellites', share: 0.25 }, orlan: { by: 'link', share: 0.55 }, lancet: { by: 'link', share: 0.3 } },
  DRIFT: [0.05, 0.15], DRIFT_LEAST_M: 300, DRIFT_MOST_M: 5000,
};
/** The enemy's hunt for our air defence (model/guard-hunt.js). Hours are the clock's. LANCET, MISSILE: of those that get there, how many destroy the post, and how many damage it. Estimates. */
/**
 * The small drones of the front (fpv.js): after what stands within REACH_M of the ground they hold. TIMES by the setting for
 * threats: seconds on the ground until the warning (loading and fuel take less). COMES_S later it leaves, FROM_M away.
 */
export const FPV = {
  REACH_M: 9000, LOOK_M: 500, TIMES: { off: null, easy: { WARN_S: 75 }, real: { WARN_S: 45 } }, COMES_S: 6, FROM_M: 800,
  ALT_M: 45, UP_M: 40, SPOT_M: 300, SLOW_MS: 12, DIVE_M: 110, TURN_RAD_S: 1.6, CLIMB_MS: 9, NEAR_M: 3, BLAST_M: 9, DAMAGE: 45, LIFE_S: 90,
};
export const HUNT = {
  FIRST_H: 8, EVERY_H: [6, 14], WORTH: { battery: 4, gepard: 2, jammer: 2, team: 0.6, truck: 0.4 },
  LANCET_M: 40000,                 // so far from a launch site a Lancet reaches
  SPOTTER_ALT_M: [1400, 2400], FIND_S: 240, FINDS: 0.6, LANCET_ALT_M: [250, 600], LANCET_GAP_S: 40, TWO: 0.35, WARN_S: 100, OFF_M: 25, BLAST_M: 30, FIRE_M: 4,
  LANCET: [0.2, 0.45], MISSILE: [0.3, 0.35], MEND_H: 10, NEW_H: 48, UNSEEN_M: 4000, HOME_M: 3000,
};
export const WORLD = {
  CLOCK: 8, FIRST_HOUR: 8, FIRST_BASE: current().firstBase,
  TICK_S: 1,                     // the ledger is looked through this often
  // the launch sites
  WAKE_M: 25000, SLEEP_M: 29000, // a site nearer than this has its units in the field; farther off it is numbers again
  UNSEEN_M: 9500,                // what is replaced or repaired appears only this far from the helicopter
  LAUNCHER_H: 6, STORE_H: 8, GUARD_H: 8, RADAR_GUARD_H: 12,       // hours until what was destroyed is replaced
  RELOAD_H: 1,                   // a guard left alone this long has its missiles again
  DRONES: 4,                     // the most a site holds for each launcher
  // the radars
  RADAR_H: 24,                   // hours until one is replaced
  BLIND_SHARE: 0.38,             // with its radar gone a Tor or a Pantsir reaches this share as far ...
  BLIND_TRACK: 1.7, READY_TRACK: 0.8,    // ... and needs so much longer before it fires; with it, a little less than by itself
  // the dumps and the lorries
  DUMP_H: 24,
  CONVOY_MS: 18, CONVOY_GAP_M: 55, LANE_M: 2.4, SWERVE_M: 6,
  LOAD: 2,                       // drones on one lorry
  LORRIES: 4, LEAST: 2, BTR_SHARE: 0.4,    // the most lorries in one convoy, the least that drive with drones alone, and how often a BTR drives in front
  SEND_H: 1,                     // hours between two convoys to the same site
  AGAIN_H: 4,                    // what was lost on the road is sent again after this long
  TELL_M: 16000,                 // a convoy this near the helicopter is worth a word
  CONVOYS: 14,                   // on the roads at one time
  WATCHED_M: 42000,              // a convoy this near a forward base of ours is known to Control
  // the raids
  // (what the setting "Drones at the front" makes of the numbers after it: the size of a raid, the time between them, how many may be in the air)
  // (and beyond: how many of the raids come from outside the map while every site stands; jets: how many of those are jets)
  PACE: { few: { size: 0.75, gap: 1.7, air: 0.5, beyond: 0.18, jets: 0.25 }, normal: { size: 1, gap: 1, air: 1, beyond: 0.3, jets: 0.6 }, many: { size: 1.7, gap: 0.55, air: 2.4, beyond: 0.32, jets: 0.65 } },
  FIRST_RAID_S: 30,
  GAP_S: 560, GAP_LESS_S: 35,    // between raids: so long with every site out, and so much less for each that stands
  GAP_VARY: 0.25, QUIET_S: 90,   // with the sky empty and the player up on our side, the next one is this near
  QUIET_MORE_S: 35,              // and so much later for each site that is out: every one of them is felt
  RESPITE_S: 300,                // and none at all for so long after a site was put out of action
  SIZE: 1.1, SIZE_MORE: 0.17, SIZE_VARY: 1.4, RAMP_S: 1200,       // drones in one: so many, more for each site standing; small at first
  AIR_LEAST: 2, AIR_MORE: 0.45,   // with so many in the air, and so many more for each site standing, no raid starts
  LAUNCH_EVERY_S: 9, LAUNCH_UP_M: 12, LAUNCH_MS: 26,
  RACK_FAR_M: 2500,              // drones are moved from rack to rack only while the helicopter is farther off than this
  RACK_SLOW_MS: 6, RACK_ACCEL_MS2: 20, RACK_CLEAR_M: 16,   // off the rack: how fast at first, how much faster every second, straight on until this high over the ground
  LEAST_KM: 25, MOST_KM: 110, ASIDE_M: 9000, ALT_M: [90, 420],
  HIGH_SHARE: 0.33, HIGH_ALT_M: [1900, 2400],    // so many raids come up here instead, over the reach of the gun trucks
  NIGHT_H: [20, 6], NIGHT: { gap: 0.55, air: 1.35 }, DAY: { gap: 1.6, air: 0.8 },      // most come at night: the time between raids and how many may be in the air, times this
  BEYOND_KM: 48, BEYOND_CLEAR_M: 16000,
  ARMED_AFTER_H: 3, JETS_AFTER_H: 4,
  // the line (model/front-border.js): so many seconds of flight before it a word, not oftener than this, the long one so many times; where one waits for a drone behind it
  BORDER_S: 28, BORDER_AGAIN_S: 120, BORDER_LONG: 4, WAIT_BEHIND_M: 2500, LEAVE_M: 2500,
  // our side
  PLACE_HP: 3,
  GUNS_M: 3200, GUNS_SHARE: 0.45,        // the guns round a base of ours stop this share of what comes for it (round a place: guard.js)
  REPAIR_H: 1, REPAIR_NO_BRIDGE_H: 3,    // one hit is mended in this long, with the bridge and without
  STORE_FIRST: 8, STORE_MOST: 16, SUPPLY_H: 2,   // R-60: every so many hours each two ports standing bring one
  SPARES: 3, SPARE_H: 4,
  VECTOR_EVERY_S: 120,
  RUINS_H: 10,                   // burnt-out houses are built up again after this long
  SKY_H: [3, 6], BLEND_H: 0.6,   // the weather holds this long, and takes this long to turn
  // they hit back (model/front-strikes.js). Anger: what each loss of theirs adds, and in how many hours two thirds of it are forgotten
  ANGER: { launcher: 1, depot: 1, radar: 2, tor: 2, pantsir: 2, artillery: 0.7, strela: 0.5, truck: 0.25, btr: 0.25, manpads: 0.25, zu23: 0.25 },
  ANGER_H: 8, ANGER_FULL: 4,
  STRIKE_S: 2100, STRIKE_SLOW: 0.15,     // seconds until they go for a forward base while they are angry; the clock of it runs this slowly when they are not
  STRIKE_GUNS: 0.6,              // share of those that are howitzers, while a battery stands; the rest are drones
  STRIKE_DRONES: 4,
  SHELL_WARN_S: 75, SHELLS: 9, SHELL_EVERY_S: 3, SHELL_SPREAD_M: 110, SHELL_BLAST_M: 45, SHELL_DAMAGE: 24, SHELL_AGL_M: 35, SHELL_SEEN_M: 25000,
  LIFT_OFF_M: 4200,              // a drone this near the base the player stands on is a reason to lift off now
  SHUT_H: 2.7, SHUT_NO_BRIDGE: 1.5,      // a base that was hit is closed for so long, and so many times longer without the bridge
  BATTERY_H: 24,
  // the pair of Ka-52s (model/front-patrol.js)
  PATROL_LEAST: 1,               // none comes to somebody who has done less than this lately
  PATROL_S: 600, PATROL_AGAIN_S: 1500,   // seconds until the next pair while they are angry (longer when they are less so); after a pair was shot down
  PATROL_OVER_S: 60,             // and the helicopter has been behind the front this long
  PATROL_FROM_M: 17000, PATROL_ROUND_M: 4000, PATROL_TOLD_M: 13000, PATROL_GONE_M: 11000, PATROL_STAY_S: 480,
  // what Control suggests (model/front-advice.js)
  ADVICE_FIRST_S: 25, ADVICE_REST_S: 45, ADVICE_QUIET_S: 12, ADVICE_AGAIN_S: 240,       // the first; the next after one is done; it speaks after so long of quiet, and so seldom
  ADVICE_CLEAR_M: 25000,         // quiet is: no drone that is seen nearer than this
  ADVICE_KM: 0.35,               // a kilometre farther away counts as so much more trouble
  // the autopilot
  FRONT_AHEAD_M: 3000,           // it hands over with the front this near ahead
  SAVE_EVERY_S: 20,
};
