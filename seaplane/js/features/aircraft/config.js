// Tunables of the aircraft-systems feature (payload, fuel, engine, take-off performance).
// Units are in the names. The aircraft is a DHC-2-class single on floats (about 450 hp).

/* ---- the "Fuel & weight" setting (PLAN rule 11) ---- */
export const SETTING_ID = 'fuel';
export const SETTING_LABEL = 'Fuel & weight';
/** Off: no fuel burn, the default fuel aboard, no fuel or weight instruments (the original game). */
export const LEVEL_OFF = 'off';
/** Real: fuel burns with power and weighs, runs out, and the instruments show fuel and load. */
export const LEVEL_REAL = 'real';
export const DEFAULT_LEVEL = LEVEL_OFF;
export const LEVEL_OPTIONS = [
  { value: LEVEL_OFF, label: 'Off' },
  { value: LEVEL_REAL, label: 'Real' },
];

/* ---- weight ---- */
/** Certified maximum take-off mass. Above it the pilot is warned; loading is not blocked. */
export const MAX_TAKEOFF_MASS_KG = 2310;
/** What the cabin and the floats will physically take as cargo, whatever the tanks hold. */
export const MAX_CARGO_KG = 600;
/** Label used for cargo nobody named. */
export const DEFAULT_CARGO_LABEL = 'Cargo';
/** Two loads count as the same weight below this (guards against rounding noise). */
export const MASS_EPSILON_KG = 0.01;

/* ---- fuel ---- */
/** Fuel flow with the engine idling. */
export const FUEL_FLOW_IDLE_KG_PER_H = 24;
/** Fuel flow at full power. Flow rises linearly with power in between. */
export const FUEL_FLOW_FULL_KG_PER_H = 96;
/** Power setting (0..1) used when quoting an endurance "in cruise". */
export const CRUISE_POWER = 0.8;
/** Engine speed at idle as a fraction of full speed (sim.plane.rpm; ARCHITECTURE 4.6). */
export const IDLE_RPM_FRACTION = 0.12;
/** Below this the fuel gauge turns amber and the pilot is told once (about 30 minutes of cruise). */
export const LOW_FUEL_KG = 40;
/** Below this the fuel gauge turns red (about 10 minutes of cruise). */
export const CRITICAL_FUEL_KG = 15;
/** The endurance read-out moves in steps of this many minutes (fewer HUD updates). */
export const ENDURANCE_STEP_MIN = 5;
/** Below this many minutes the endurance read-out counts single minutes. */
export const ENDURANCE_FINE_BELOW_MIN = 30;

/* ---- engine ---- */
export const ENGINE_REASON_FUEL = 'fuel';
export const ENGINE_REASON_DEFAULT = 'failure';
/** stopped on purpose by a mission (people on the floats): shown as stopped, not as a failure */
export const ENGINE_REASON_SHUTDOWN = 'shutdown';

/* ---- take-off estimate ----
   Fitted to 36 runs measured in the flight physics by tools/calibrate-takeoff.mjs (1700 to 2700 kg,
   every flap notch, 3 m/s tailwind to 8 m/s headwind; full throttle, rotate at 55 kt, hold 8 degrees
   nose-up; the tailwind exponent is not fitted but the square law): mean error 5.1%, worst 13%. Refitted for
   the piece 14 flight model (floatplane drag, windmilling propeller). Run the tool again after a change to the physics. */
/** Mass the reference figures below are quoted at. */
export const TAKEOFF_REF_MASS_KG = 1900;
/** Still-air take-off run at the reference mass and full power, by flap notch (0, 15, 30 degrees). */
export const TAKEOFF_REF_RUN_M = [486, 305, 241];
/** Airspeed at which the floats leave the water at the reference mass, by flap notch. */
export const LIFTOFF_AIRSPEED_MS = [40.8, 35.4, 31.6];
/** The run grows with (mass / reference mass) to this power, before the thrust margin below. */
export const TAKEOFF_MASS_EXPONENT = 1.35;
/** All-up mass that full power can only just keep accelerating: thrust equals water plus air drag. */
export const THRUST_LIMIT_MASS_KG = 3500;
/**
 * Power above the rated one (a fit with powerScale over 1: a better propeller, a bigger engine) raises
 * that mass by only this share of the extra: fitted to runs measured with tools/measure-fit.mjs
 * (12 % and 20 % more power, 2220 to 2860 kg; within 6 %). At or below rated power nothing changes.
 */
export const TAKEOFF_EXTRA_POWER_SHARE = 0.75;
/** How strongly the wind changes the run: run ~ (1 - headwind / lift-off speed) ^ exponent. */
export const TAKEOFF_HEADWIND_EXPONENT = 1.6;
export const TAKEOFF_TAILWIND_EXPONENT = 2.0;
/** A tailwind or headwind never changes the estimate by more than these factors. */
export const TAKEOFF_WIND_FACTOR_MIN = 0.1;
export const TAKEOFF_WIND_FACTOR_MAX = 4;
/** The gusty wind at the aircraft is smoothed over this long before it is used. */
export const WIND_SMOOTHING_S = 3;

/* ---- water ahead ---- */
/** Water shallower than this stops the floats. */
export const MIN_WATER_DEPTH_M = 0.6;
/** Distance between two soundings along the heading. */
export const WATER_SCAN_STEP_M = 10;
/** The scan gives up here and reports "at least this much". */
export const WATER_SCAN_MAX_M = 2500;
/** The scan is repeated when the aircraft has moved or turned this much. */
export const WATER_RESCAN_MOVE_M = 5;
export const WATER_RESCAN_TURN_DEG = 2;
/** Water ahead divided by the estimated run: at least this is comfortable (room to climb over the shore). */
export const TAKEOFF_MARGIN_OK = 1.5;
/** ... and at least this is possible, but only just. */
export const TAKEOFF_MARGIN_MARGINAL = 1.1;

/* ---- when the take-off read-out shows ---- */
/** On the water and slower than this over the ground (about 15 kt). */
export const TAKEOFF_READOUT_MAX_SPEED_MS = 8;

/* ---- leaving cargo behind on the water ---- */
/** The pilot may unload only when moving slower than this ... */
export const UNLOAD_MAX_SPEED_MS = 1.5;
/** ... with the power lever below this ... */
export const UNLOAD_MAX_THROTTLE = 0.1;
/** ... after the floats have been on the water this long. */
export const UNLOAD_MIN_WATER_TIME_S = 2;
/** One press leaves this much behind (or what is left, if less). */
export const UNLOAD_STEP_KG = 50;
/** The second, confirming press must come within this time. */
export const UNLOAD_CONFIRM_WINDOW_S = 4;

/* ---- HUD ---- */
/** Owner name of this feature's action on the shared action button. */
export const ACTION_OWNER = 'aircraft';
/** Seconds the engine-out and low-fuel banners stay up. */
export const ENGINE_BANNER_S = 5;
export const FUEL_BANNER_S = 4;
/** stopped by the pilot with the engine switch (or a flight that starts cold): shown as off; the pilot starts it */
export const ENGINE_REASON_PILOT = 'pilot';

/* ---- the engine switch and the "Engine at start" setting (PLAN rule 11) ---- */
export const START_SETTING_ID = 'engineStart';
export const START_SETTING_LABEL = 'Engine at start';
/** Off: every flight that starts on the water starts with the engine off; the pilot presses START. */
export const START_OFF = 'off';
/** Running: the engine is already running at idle (the original game). */
export const START_RUNNING = 'running';
export const DEFAULT_START = START_OFF;
export const START_OPTIONS = [
  { value: START_OFF, label: 'Off' },
  { value: START_RUNNING, label: 'Running' },
];
/** The keyboard key for the engine switch (I: ignition). */
export const ENGINE_SWITCH_KEY = 'KeyI';
/** Said when a flight starts with the engine off. */
export const ENGINE_COLD_HINT = 'Engine off: press START (or I) to start it';
/** Said when START is pressed but the engine cannot be started by the pilot (failure, no fuel, people aboard). */
export const ENGINE_CANNOT_START = {
  fuel: 'No fuel: the engine will not start',
  shutdown: 'Engine stopped while people board: wait',
  failure: 'The engine has failed: it will not start',
};
