// Coast Air, the work game's own company (PLAN row 55, ARCHITECTURE 4.18.4): hired pilots who fly a route between two
// docks the player has found and earn for the company on played time. Units are in the names: _USD dollars, _S seconds
// of played time (simulation time while the work game flies: never while the game is closed, paused or in a menu;
// Turbo runs it faster like everything else), _M metres, _KT knots, _PX CSS pixels (times the map's view.unit).

/** The company's name, as the notes, the Company view and the goal line say it. */
export const COMPANY_NAME = 'Coast Air';

/**
 * What a pilot costs to hire, with the company aircraft (a Beaver) that comes with them: the first, the second, the
 * third. There are no more pilots than prices. Nothing else costs anything: no wages, no upkeep, no crashes.
 */
export const HIRE_USD = Object.freeze([12000, 18000, 25000]);

/**
 * A run: one flight of a pilot from one dock of the route to the other, paid on arrival. Its played time:
 * DOCK_S moored off the first dock (loading), DEPART_S taxiing out, taking off and climbing out, the distance berth to
 * berth at CRUISE_KT, ARRIVE_S lining up, landing and taxiing to the mooring off the other dock. These are what the
 * company aircraft shown in the world take to do the same (calibrated by tests/e2e/career-company.test.js).
 */
export const RUN = Object.freeze({
  DOCK_S: 90,
  DEPART_S: 110,
  ARRIVE_S: 180,
  CRUISE_KT: 95,
});
export const MPS_PER_KT = 0.5144;

/**
 * The pay of a run: BASE_USD plus PER_KM_USD per km berth to berth, times the Work level's pay factor (Easy 1.3, as the
 * player's pay). BASE_USD / (DOCK_S + DEPART_S + ARRIVE_S) is about PER_KM_USD / (the seconds a km takes at CRUISE_KT),
 * so a pilot earns about the same per hour on every route (some $3,100 on Normal): a route is chosen for where the
 * player wants to see the aircraft, not for the money. The balance pass (tests/unit/career-balance.test.js) holds one
 * pilot at 20 to 35 % of what the player earns per hour of play in the Sea Eagle with every upgrade, and three pilots
 * together under the player alone.
 */
export const PAY = Object.freeze({
  BASE_USD: 320,
  PER_KM_USD: 18,
});

/** A route is two different docks the player has found (home included), this far apart berth to berth. */
export const ROUTE_MIN_M = 1000;
export const ROUTE_MAX_M = 25000;

/**
 * A run whose aircraft is in the world (shown near the player) is paid when that aircraft moors at the far dock, sooner
 * or later than its played time says, but at most HOLD_MAX_S later: what the player sees and what is paid agree. The
 * flight itself can take longer than the run's time (a long taxi out to its take-off, a circuit or an orbit before the
 * final, waiting for the player to clear the lane): measured over every ferry near home, 99 % moor within this.
 */
export const HOLD_MAX_S = 380;

/** The pilots' first names, as hired: the first not taken after a pick by the journey's seed. */
export const PILOT_NAMES = Object.freeze([
  'Erik', 'Ingrid', 'Sigrid', 'Lars', 'Astrid', 'Nils', 'Kari', 'Olav', 'Maren', 'Tor', 'Liv', 'Henrik',
  'Solveig', 'Anders', 'Ragnhild', 'Jonas', 'Hanne', 'Magnus', 'Tove', 'Arne', 'Eli', 'Knut', 'Signe', 'Per',
]);

/**
 * Registrations: the player's own with its last letter changed, in this order, skipping any taken (C-GFLT flies with
 * C-GFLA, C-GFLB, C-GFLC): the company's aircraft are one family.
 */
export const REGISTRATION_LAST_LETTERS = 'ABCDEGHJKMNPRSUVWXYZ';

/** The company note when a run is delivered (a toast): this long, in the colour of good news. */
export const NOTE_S = 4;
export const NOTE_KIND = 'good';

/**
 * The company's aircraft in the world (through the traffic service, as Coast Air's own: in the player's paint and
 * registration family, flying the core's physics). Only while Air traffic is not Off. Shown when the player is within
 * SHOW_M of where the run puts it, and not nearer than POP_MIN_M in the air (it never appears out of nothing close by);
 * moored off a dock only when the player is MOORED_CLEAR_M from that mooring or more. Taken away beyond HIDE_M. Looked at
 * every CHECK_EVERY_S of played time. The type is the Beaver. An arrival is shown only with at least ARRIVE_SHOW_LEFT of
 * the arrival's time left. A route is only offered where the traffic's pilot can fly the ferry in full both ways
 * (moor, taxi, take off, cruise, land, moor: the traffic's ferryRoute), so every aircraft shown arrives.
 */
export const VISUAL = Object.freeze({
  SHOW_M: 4500,
  HIDE_M: 6500,
  POP_MIN_M: 1400,
  MOORED_CLEAR_M: 40,
  CHECK_EVERY_S: 1,
  ARRIVE_SHOW_LEFT: 0.7,
  MODEL: 'beaver',
});

/** On the nav map: the route as a dashed line, the aircraft as a silhouette with the pilot's name, in the company colour. */
export const COMPANY_MAP = Object.freeze({
  color: 'rgba(120,232,214,0.95)',
  route: 'rgba(120,232,214,0.45)',
  outline: 'rgba(8,14,18,0.8)',
  label: '#d9fff8',
  routeWidthPx: 1.5,
  dashPx: Object.freeze([5, 5]),
  spanPx: 13,
  lengthPx: 12,
  outlinePx: 1.4,
  labelGapPx: 9,
  labelFontPx: 11,
  font: '"Barlow Condensed","Arial Narrow",sans-serif',
});

/** The logbook's total of what the company has earned. */
export const COMPANY_TOTAL = Object.freeze({ id: 'company-earned', label: COMPANY_NAME });
