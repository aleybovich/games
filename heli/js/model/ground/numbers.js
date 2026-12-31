// Every number of the ground war, with units. Times are hours of the war's own clock, which runs WORLD.CLOCK (8) times as
// fast as play. What stands for what in here was chosen so that the game plays well; none of it is a claim about a real army.

/** The two sides, as numbers in the state and as words outside. */
export const US = 0, THEM = 1, SIDES = ['us', 'them'];
/** What a side has in a lane: its row of numbers. Squads, armoured vehicles, guns, drone teams' drones, then 0..1: supplies, how well dug in, how tired. */
export const MEN = 0, ARMOUR = 1, GUNS = 2, DRONES = 3, SUPPLIES = 4, DUG = 5, TIRED = 6;

export const WAR = {
  VERSION: 1,
  TICK_H: 0.25,                 // the rules are worked out this often: so an hour is the same in one step or in sixty
  SLOW_TICKS: 8,                // what goes slowly (rest, digging, what the reserves send) only every so many ticks, each lane at its own
  // what a quiet lane has, and gets back to
  NORM: [[13, 3, 4, 14], [15, 4, 6, 14]],
  FILL_H: 60,                   // hours to fill two thirds of a gap from the reserves
  DIG_H: 110, REST_H: 40,        // to dig in; to rest
  // the reserves all fronts share: at the start, coming in every day for each lane that can move, the most there can be for each such lane
  POOL: [[1.6, 0.55], [2.2, 0.9]], POOL_DAY: [[0.62, 0.2], [0.86, 0.3]], POOL_MOST: [[5, 1.8], [6.5, 2.6]],
  GUNS_DAY: 0.5, DRONES_DAY: 7, // guns and drones a lane gets back in a day, at the most
  // supplies: a lane uses USE an hour when quiet; gathering, attacking and being attacked cost more
  USE: 0.009, USE_GATHER: 0.006, USE_ATTACK: 0.045, USE_DEFEND: 0.022, COME: 0.024,
  FAR_KM: 11,                   // a side that has gone so far from its first line gets half as much
  LEAST_TO_ATTACK: 0.5, SPENT: 0.12, DRY_H: 30, DRY_BACK: 0.05,    // under the first it plans no attack; under the second an attack ends, men are lost, and after so many hours ground (steps an hour)
  DRY_LOSS: 0.006,              // the share of the men an hour
  // attacks
  GATHER_H: [6, 11], ATTACK_H: [6, 13], RAID_H: [2, 4], REST_LANE_H: [40, 90],
  EVERY_H: [[15, 32], [6, 11]], // between two plans of a side in a region
  HOT: [2, 3],                  // the most attacks a side has under way in a region
  SEND: [[12, 5.5], [12, 6]],      // squads and vehicles sent to a lane for an attack
  AID: [5, 2],                  // and to one that is about to be attacked
  LUCK: [0.72, 1.42], LUCK_MOST: [0.1, 3],    // what an attack begins with; the least and the most the player can make of it
  CALLED_OFF: 0.5,              // an attack that still gathers is called off when the player has destroyed more than this share of its vehicles
  SEEN: 8,                      // the most vehicles of an attack that are there to be seen, counted and shot at
  ANSWER_H: [2, 8], ANSWER: 0.45,    // after an attack of theirs that failed, ours looks for a place so soon, and so often (always after one the player broke up)
  PACE: 0.68, STALL: 0.68,      // steps an hour over open ground for each whole of odds above STALL
  FASTEST: 0.6,
  LOSS_ATTACK: 0.026, LOSS_DEFEND: 0.02, LOSS_MOST: 0.07,          // shares of the men an hour at even odds
  BROKEN: 0.52,                 // an attack that has less than this left of what it began with is over
  WON: 0.75,                    // steps: from here on an attack has won ground
  BREAK_ODDS: 1.9, BREAK_STEPS: 5,
  // ground, as how many times longer a step takes than an open one
  HOLD: { WOOD: 3.2, HEIGHT: 1.4, BUILT: 7, RIVER: 6, ROAD: 0.15, VILLAGE: [0, 0, 2.2, 10, 30] },
  WORTH: 0.42,                   // and how much of it helps whoever defends
  RAW: 0.3,                     // the share of that a place is worth to a side that has only just taken it
  // wide water
  WIDE: 0.35, WIDE_STEPS: 1.4, GAP_STEPS: 3, CROSS: 0.05, CROSS_STEPS: 9, HEAD_STEPS: 2.5, HEAD_SUPPLY: 0.3,
  FLANK_FREE: 3, FLANK_MOST: 9, FLANK_BACK: 0.03,        // steps ahead of its neighbours: free, no farther, and given up an hour beyond that
  // the side that has lost ground: for each kilometre the whole front of a region has moved
  BEHIND: 0.1, BEHIND_MOST: 0.6,
  WANT_BACK: 1.2,               // and how much more, for each step they stand beyond it
  OVER_THE_LINE: 0.16,          // how much less our side wants ground, for each step beyond the first day's line
  // the player
  FOCUS_H: 72, FOCUS: 5, TAKEN: 12, BACKED: 1.06,    // where an attack was broken up from the air ours look for so long, so many times more; at a village they lost; what each vehicle burnt before an attack of ours adds to its luck
  LORRY: 0.18, LORRY_KM: 45, DUMP_H: 24, SITE_H: 12, RADAR_H: 24, CLOSED_H: 3, SHOT: { MEN: 1.1, ARMOUR: 0.6, LUCK: 0.9 }, NEAR_KM: 12,
  // places of either side: kilometres from the line at which one is threatened, lost, and can come back; the hours it then takes
  SITE: { point: [5, 2, 3.5, 12], farp: [5, 2, 3.5, 24], airbase: [8, 3, 5, 48], dump: [5, 2, 3.5, 24], launch: [5, 2, 3.5, 24], radar: [5, 2, 3.5, 24], guns: [2, 0.8, 1.6, 24], power: [5, 0.5, 1, 48], works: [5, 0.5, 1, 48], port: [5, 0.5, 1, 48], bridge: [5, 0.5, 1, 48] },
  // how a front ends (end.js), in points of 100: a day, for each kilometre the front has moved and for the whole of a side's places out of work; for an attack
  // that won ground, and one of theirs the player broke; and how much of a day's counts where the player is not
  END: { GROUND: 6, PLACES: 22, WON: 0.8, BROKEN: 2.2, AWAY: 0.2, TOLD: [50, 80], TOLD_AGAIN: 15 },
  SHOW: 0.04,                   // the line is drawn anew when a lane has moved this many steps (20 m)
  NEWS: 50, MOVES: 40, HITS: 60, BURNT_H: 14,
};
