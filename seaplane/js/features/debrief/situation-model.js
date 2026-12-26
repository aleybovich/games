// What the pilot was doing when it went wrong, for the targets and the advice: landing, a stall, a dive,
// low over the ground, on the water, gliding with the engine out, or plain flying (the cause is not known).
// Pure: no DOM, no BABYLON, no sim.
import { FLARE_HEIGHT_FT, LOW_TURN_BANK_DEG } from './config.js';

export const SITUATIONS = ['landing', 'stall', 'dive', 'terrain', 'water', 'deadstick', 'flight'];

const BY_CAUSE = {
  'hard-landing': 'landing',
  'nose-down': 'landing',
  'nose-water': 'landing',
  dive: 'dive',
  spiral: 'dive',
  'rising-ground': 'terrain',
  descent: 'terrain',
  terrain: 'terrain',
  'low-turn': 'terrain',
  aground: 'water',
  bottom: 'water',
  collision: 'water',
};

/** A wing in the water: a banked landing, or a steep turn low over the water (that is low flying). */
function wingtipSituation(facts) {
  return Math.abs(facts.bankDeg) > LOW_TURN_BANK_DEG ? 'terrain' : 'landing';
}

/** A stall that began in the flare, a few feet over the water, is a landing gone wrong; any other is a stall. */
function stallSituation(facts) {
  const inFlare = facts.firstStallAglFt != null && facts.firstStallAglFt < FLARE_HEIGHT_FT;
  return inFlare && (facts.onWater || facts.touchdown) ? 'landing' : 'stall';
}

function unknownSituation(facts) {
  if (facts.onWater && facts.touchdown) return 'landing';
  if (facts.onWater) return 'water';
  return 'flight';
}

/**
 * The situation of a crash, from its facts and the id of its main cause (null when not known). With the engine off
 * anything but an accident on the water is a dead-stick glide and landing.
 */
export function situationOf(facts, causeId) {
  let situation;
  if (causeId === 'wingtip-water') situation = wingtipSituation(facts);
  else if (causeId === 'stall') situation = stallSituation(facts);
  else situation = BY_CAUSE[causeId] || unknownSituation(facts);
  if (!facts.engineOn && situation !== 'water') return 'deadstick';
  return situation;
}

/** Where the aircraft was at the impact, for its targets: 'touchdown' (landing on the water), 'water' or 'air'. */
export function phaseOf(facts, situation) {
  if (situation === 'water') return 'water';
  if (situation === 'landing') return 'touchdown';
  if (situation === 'deadstick' && (facts.onWater || facts.touchdown)) return 'touchdown';
  return 'air';
}
