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
/** An engine that stops by itself, and low fuel: toasts (never a message in the middle of the view), and their seconds. */
export const ENGINE_OUT_TOAST = {
  [ENGINE_REASON_FUEL]: 'Engine out: no fuel. Glide to open water and land',
  [ENGINE_REASON_DEFAULT]: 'Engine out: glide to open water and land',
};
export const ENGINE_OUT_TOAST_S = 5;
export const FUEL_TOAST_S = 4;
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

/* ---- trouble: a rough engine, a fuel leak (trouble-model.js) ---- */
export const TROUBLE = Object.freeze({
  /** a rough engine gives this share of its power (about a third is lost: a fouled plug or two on a nine-cylinder radial) */
  ROUGH_POWER: 0.67,
  /** it clears after this long on the water at idle or stopped (s): the plugs burn clean, the carburettor ice melts */
  ROUGH_CLEAR_S: 30,
  /** "at idle": the engine turning no faster than this (sim.plane.rpm, 0.12 is idle) */
  ROUGH_IDLE_RPM: 0.2,
  /** flown on, it stops after between these (s of running above idle): 4 to 7 minutes */
  ROUGH_STOP_MIN_S: 240,
  ROUGH_STOP_MAX_S: 420,
  /** a leak multiplies the fuel flow by between these (a weeping line to a split one) */
  LEAK_MIN_FACTOR: 2,
  LEAK_MAX_FACTOR: 4,
});
export const TROUBLE_ROUGH = 'rough';
export const TROUBLE_LEAK = 'leak';
/** Said when START is pressed on the water with a leak that has not been mended. */
export const LEAK_CANNOT_START = 'Fuel leak: the engine stays off until a mechanic has mended it';
/** Said when START is pressed while a rough engine that stopped has not rested long enough. */
export const ROUGH_CANNOT_START = 'The engine will not start yet: give it half a minute';
/** The small messages of a trouble (toasts), and how long they stay (s). */
export const TROUBLE_TOAST = {
  [TROUBLE_ROUGH]: 'Engine rough: a third of the power is gone. Land and let it idle half a minute',
  [TROUBLE_LEAK]: 'Fuel leak: the tank is draining. Land at a dock, or stop on open water',
};
export const ROUGH_CLEARED_TOAST = 'The engine runs clean again';
export const ROUGH_RESTED_TOAST = 'The engine has rested: press START';
export const TROUBLE_TOAST_S = 5;
