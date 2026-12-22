// Coast Air, the work game's own company (PLAN rows 55 and 60, ARCHITECTURE 4.18.4): captains who fly the player's
// spare aircraft, take jobs off the same boards as the player and earn a share for the player on played time. Units are in the names: _USD dollars, _S seconds
// of played time (simulation time while the work game flies: never while the game is closed, paused or in a menu;
// Turbo runs it faster like everything else), _M metres, _KT knots, _PX CSS pixels (times the map's view.unit).

/** The company's name, as the notes, the Company view and the goal line say it. */
export const COMPANY_NAME = 'Coast Air';

/**
 * The captains (PLAN row 60, ARCHITECTURE 4.18.4). The player gives an aircraft they own and do not fly to a captain,
 * for nothing; at most MAX captains fly at once. A captain is an agent like the player: it starts at the home dock,
 * reads the board of the dock it is at (the same jobs the player sees there: one shared board) and takes the job that
 * pays most among those it can do: transport only (passengers, freight, a scenic tour), to a dock the player has found,
 * with a ferry the company aircraft can fly both ways (the traffic's route table and worker), and a load its aircraft's
 * TYPE carries (no upgrades). It is paid the card's pay (the Work level's, no weather bonus, no tips); the player keeps
 * SHARE of it, paid into the money when the job is delivered.
 * A leg's played time (PLAN row 64): LOAD_S moored off the first dock while the load comes aboard (none on a ferry
 * flown empty), then the leg's whole flight, as long as the traffic's pilot takes to fly it from the mooring to moored
 * off the far dock on the flight model (worked out ahead of time in the traffic's worker: ARCHITECTURE 4.26, *Whole
 * flights*), then UNLOAD_S while the load goes ashore (a job only). A scenic tour's round of its sights is flown at the
 * type's CRUISE_KT and added to the cruise. Where no whole flight is to be had (no traffic feature, or a leg saved
 * before whole flights), the timer of PLAN row 60 stands in: DEPART_S to the lift-off (its take-off run from
 * TIMER_ROLL of that), the cruise at CRUISE_KT, ARRIVE_S from the final to moored (the last TIMER_TAXI_IN of it on the
 * water). With nothing to take, it
 * flies empty to the nearest dock found (the ferry's km, then the dock id) whose board holds a job it can take, looking
 * at FERRY_SCAN docks at most; with none, it waits WAIT_S and looks again. A board or a route not known yet (being
 * worked out in the background) is looked at again after RETRY_S, so what a captain chooses never depends on how fast
 * the background is. OLD_HIRE_USD is what a pilot cost before captains (PLAN row 55), for old saves (refunded).
 */
export const CAPTAIN = Object.freeze({
  MAX: 3,
  SHARE: 0.25,
  LOAD_S: 30,
  DEPART_S: 90,
  ARRIVE_S: 90,
  TIMER_ROLL: 2 / 3,
  TIMER_TAXI_IN: 1 / 3,
  UNLOAD_S: 30,
  WAIT_S: 120,
  RETRY_S: 3,
  FERRY_SCAN: 12,
  CRUISE_KT: Object.freeze({ beaver: 95, seaeagle: 108 }),
  OLD_HIRE_USD: Object.freeze([12000, 18000, 25000]),
});
export const MPS_PER_KT = 0.5144;

/** A leg joins two different docks this far apart berth to berth (the route table's range). */
export const ROUTE_MIN_M = 1000;
export const ROUTE_MAX_M = 25000;

/**
 * A leg whose aircraft is in the world (shown near the player) is delivered when that aircraft moors at the far dock,
 * sooner or later than its played time says, but at most HOLD_MAX_S later: what the player sees and what is paid agree.
 * The flight itself can take longer than the leg's time (a long taxi out to its take-off, a circuit or an orbit before the
 * final, waiting for the player to clear the lane): measured over every ferry near home, 99 % moor within this.
 */
export const HOLD_MAX_S = 380;

/** The captains' first names, as assigned: the first not taken after a pick by the journey's seed. */
export const PILOT_NAMES = Object.freeze([
  'Erik', 'Ingrid', 'Sigrid', 'Lars', 'Astrid', 'Nils', 'Kari', 'Olav', 'Maren', 'Tor', 'Liv', 'Henrik',
  'Solveig', 'Anders', 'Ragnhild', 'Jonas', 'Hanne', 'Magnus', 'Tove', 'Arne', 'Eli', 'Knut', 'Signe', 'Per',
]);

/**
 * Registrations: the player's own with its last letter changed, in this order, skipping any taken (C-GFLT flies with
 * C-GFLA, C-GFLB, C-GFLC): the company's aircraft are one family.
 */
export const REGISTRATION_LAST_LETTERS = 'ABCDEGHJKMNPRSUVWXYZ';

/** The company note when a job is delivered (a toast): this long, in the colour of good news; an old save's note longer. */
export const NOTE_S = 4;
export const CONVERTED_NOTE_S = 9;
export const NOTE_KIND = 'good';

/**
 * The company's aircraft in the world (through the traffic service, as Coast Air's own: in the player's paint, with
 * the registration of the captain's aircraft, flying the core's physics). Only while Air traffic is not Off. Shown when
 * the player is within SHOW_M of where the leg puts it, and not nearer than POP_MIN_M in the air (it never appears out
 * of nothing close by); moored off a dock only when the player is MOORED_CLEAR_M from that mooring or more, and no
 * other company aircraft lies on the water within MOORED_APART_M of it (they all moor at the same spot). Taken away
 * beyond HIDE_M. Looked at every CHECK_EVERY_S of played time. A leg's whole flight was flown in a calm: with a wind
 * of more than CALM_MS (m/s) at either of the leg's docks its aircraft in the world flies a ferry planned into the
 * wind as it is now instead, and an arrival is then shown only with at least ARRIVE_SHOW_LEFT of the arrival's time
 * left. A captain only flies where the traffic's pilot can fly the ferry in full both ways (moor,
 * taxi, take off, cruise, land, moor: the traffic's ferryRoute for the type of its aircraft), so every aircraft shown
 * is meant to arrive; one that is wrecked on the way all the same (a strong crosswind, a collision) is lost: LOSS
 * below. Each is drawn and flown as its type: a captain's Sea Eagle is a Sea Eagle, with that type's body, numbers,
 * sound and mooring (traffic/type-config.js). A captain at a dock with no flight under way (waiting for work, or unloading) is
 * shown moored there, engine off, at the ferry's mooring spot off the dock (never the player's berth), for PARK_WAIT_S
 * at most (in effect for good: it is given its next leg's flight as soon as that leg begins).
 */
export const VISUAL = Object.freeze({
  SHOW_M: 4500,
  HIDE_M: 6500,
  POP_MIN_M: 1400,
  MOORED_CLEAR_M: 40,
  MOORED_APART_M: 40,
  CHECK_EVERY_S: 1,
  CALM_MS: 0.5,
  ARRIVE_SHOW_LEFT: 0.7,
  PARK_WAIT_S: 1e6,
});

/**
 * A captain's aircraft wrecked in the world is lost (PLAN row 66): the aircraft leaves the fleet, the captain goes, the
 * leg under way is not paid. The player is told by a card in the HUD's card slot (CARD_SLOT, under the task card; at
 * the edge on a phone held upright) that stays until it is tapped, and each loss stays as a line in the Company view
 * until it is dismissed there: the last KEPT are saved with the company. An aircraft bought meanwhile never takes the
 * registration of one still listed.
 */
export const LOSS = Object.freeze({
  KEPT: 5,
  CARD_ID: 'company-loss',
  CARD_SLOT: 'card',
  CARD_TITLE: COMPANY_NAME + ' · aircraft lost',
  CARD_HINT: 'Tap to close',
});

/** On the nav map: the way to the leg's dock as a dashed line, the aircraft as a silhouette with the captain's name, in the company colour. */
export const COMPANY_MAP = Object.freeze({
  /** the company's sea green: not the player's white, the traffic's pink, the chase's blue or the HUD's cyan */
  color: '#3fe3bd',
  route: 'rgba(63,227,189,0.6)',
  outline: 'rgba(4,12,14,0.92)',
  label: '#e6fff8',
  routeWidthPx: 1.6,
  dashPx: Object.freeze([5, 5]),
  /** the mark: a Beaver's span and length (CSS px; the traffic's is 15, the player's own 18) */
  spanPx: 18,
  lengthPx: 17,
  /** the dark edge under the colour, the colour's own line round the shape in the air, and on the water */
  edgePx: 4.6,
  bodyPx: 1.1,
  waterLinePx: 1.8,
  waterFill: 'rgba(4,12,14,0.8)',
  /** an aircraft nearer than this to the map's edge is not drawn: the map shows its mark on the rim (as the traffic's) */
  rimPx: 10,
  /** the name plate: dark, with the colour as a bar at its left and a thin edge; from the mark to it; between two */
  plate: 'rgba(4,14,16,0.88)',
  plateEdge: 'rgba(63,227,189,0.75)',
  plateBarPx: 2.5,
  platePadPx: 3.5,
  plateHeightEm: 1.4,
  plateRowGapPx: 2,
  plateEdgePx: 2,
  labelGapPx: 13,
  labelFontPx: 11,
  font: '"Barlow Condensed","Arial Narrow",sans-serif',
});

/** The logbook's total of what the company has earned. */
export const COMPANY_TOTAL = Object.freeze({ id: 'company-earned', label: COMPANY_NAME });
