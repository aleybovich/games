// Why did it crash, and how to do it next time? From the facts of a crash (facts-model.js) picks the main cause and
// up to two contributing factors (findings-model.js) and puts the debrief together:
//   { known, cause, situation, heading, lines: [{ id, text, also, safe, tip }],
//     atImpact: [{ id, label, value, target, status }], timeline: [{ id, atS, when, text }],
//     recipe: { situation, title, intro, steps: [{ id, text, focus }] }, facts }
// heading: "Why: too fast and steep on final"; the first line belongs to the main cause. atImpact (targets-model.js),
// timeline (timeline-model.js) and recipe (recipe-model.js) are always there. A crash whose reason is not known
// gets no made-up cause: no lines, the facts at impact, the timeline and a general recipe.
// Pure: no DOM, no BABYLON, no sim.
import {
  DIVE_PITCH_DEG,
  DIVE_SINK_FPM,
  FLARE_HEIGHT_FT,
  GROUNDING_SPEED_KT,
  LOW_TURN_BANK_DEG,
  MAX_CONTRIBUTING,
  MIN_CONTRIBUTING_WEIGHT,
  SPEED_WORST_KT,
  SPIRAL_SINK_FPM,
  STALL_RECOVERY_FT,
  STEEP_BANK_DEG,
} from './config.js';
import { crashFacts, seriesUpTo } from './facts-model.js';
import {
  bankFinding,
  clearanceFinding,
  collisionFinding,
  descentFinding,
  diveFinding,
  divePowerFinding,
  engineFinding,
  fastFinding,
  flapsFinding,
  hasStalled,
  heavyFinding,
  impactFinding,
  lowTurnFinding,
  noseLowFinding,
  powerFinding,
  risingGroundFinding,
  shallowsFinding,
  sinkFinding,
  slowPowerFinding,
  stallFinding,
  steepApproachFinding,
  steepBankFinding,
  tailwindFinding,
} from './findings-model.js';
import { recipeFor } from './recipe-model.js';
import { situationOf } from './situation-model.js';
import { impactRows } from './targets-model.js';
import { keyMoments } from './timeline-model.js';

const WATER_KINDS = ['hard-landing', 'nose-down', 'nose-water', 'wingtip-water'];
const TERRAIN_KINDS = ['terrain', 'wingtip-terrain'];
const COLLISION_KINDS = ['boat', 'ferry', 'whale', 'dock', 'obstacle'];
/** Above any weight: a factor the heading names. */
const FEATURED_RANK = 100;
const COLLISION_NAMES = { boat: 'fishing boat', ferry: 'ferry', whale: 'whale', dock: 'dock', obstacle: 'rocks and buildings' };

/** What else is worth a look, by the kind of main cause. */
const LANDING_FACTORS = [sinkFinding, noseLowFinding, bankFinding, fastFinding, steepApproachFinding, flapsFinding,
  powerFinding, tailwindFinding, heavyFinding, engineFinding];
const STALL_FACTORS = [slowPowerFinding, steepBankFinding, heavyFinding, engineFinding, tailwindFinding];
const DIVE_FACTORS = [steepBankFinding, divePowerFinding, engineFinding, heavyFinding];
const TERRAIN_FACTORS = [clearanceFinding, descentFinding, risingGroundFinding, lowTurnFinding, engineFinding, heavyFinding];
const WATER_OPS_FACTORS = [engineFinding];

function cause(id, title, main, factors, featured) {
  return { id, title, main, factors, featured: featured || [] };
}

/* ---- in flight: stall, spiral, dive ---- */

function stallTitle(facts) {
  const height = facts.firstStallAglFt;
  if (height != null && height < FLARE_HEIGHT_FT && WATER_KINDS.indexOf(facts.kind) >= 0) return 'stalled onto the water';
  if (height != null && height < STALL_RECOVERY_FT) return 'stalled too low to recover';
  return 'stalled and lost control';
}

function isSpiral(facts) {
  return Math.abs(facts.maxBankDeg) > STEEP_BANK_DEG && facts.sinkFpm >= SPIRAL_SINK_FPM;
}

function isDive(facts) {
  return facts.sinkFpm >= DIVE_SINK_FPM || (facts.pitchDeg <= DIVE_PITCH_DEG && facts.speedKt >= SPEED_WORST_KT);
}

/** A stall, a spiral or a dive explains the crash before anything about the landing or the ground does. */
function inFlightCause(facts) {
  if (hasStalled(facts)) return cause('stall', stallTitle(facts), stallFinding(facts), STALL_FACTORS);
  if (isSpiral(facts)) {
    return cause('spiral', 'steep spiral dive', steepBankFinding(facts), DIVE_FACTORS);
  }
  if (WATER_KINDS.indexOf(facts.kind) >= 0 && isDive(facts)) {
    return cause('dive', 'steep dive into the water', diveFinding(facts), DIVE_FACTORS);
  }
  return null;
}

/* ---- on the water: the landing ---- */

function hardLandingTitle(facts) {
  const fast = !!fastFinding(facts);
  const steep = !!steepApproachFinding(facts);
  if (fast && steep) return { title: 'too fast and steep on final', featured: ['fast', 'steep'] };
  if (steep) return { title: 'too steep on final', featured: ['steep'] };
  if (noseLowFinding(facts)) return { title: 'no flare: it sank onto the water', featured: ['nose'] };
  if (fast) return { title: 'too fast onto the water', featured: ['fast'] };
  return { title: 'sank onto the water too hard', featured: [] };
}

function hardLandingCause(facts) {
  const { title, featured } = hardLandingTitle(facts);
  return cause('hard-landing', title, sinkFinding(facts), LANDING_FACTORS, featured);
}

function noseDownCause(facts) {
  const main = noseLowFinding(facts) || bankFinding(facts) || sinkFinding(facts);
  return cause('nose-down', 'nose-down touchdown: the floats dug in', main, LANDING_FACTORS);
}

function noseWaterCause(facts) {
  const main = noseLowFinding(facts) || sinkFinding(facts) || fastFinding(facts);
  return cause('nose-water', 'nose too low at the water', main, LANDING_FACTORS);
}

function wingtipWaterCause(facts) {
  if (Math.abs(facts.bankDeg) > LOW_TURN_BANK_DEG) {
    return cause('wingtip-water', 'steep turn too close to the water', lowTurnFinding(facts), LANDING_FACTORS);
  }
  return cause('wingtip-water', 'wing down at the water', bankFinding(facts), LANDING_FACTORS);
}

const WATER_CAUSES = {
  'hard-landing': hardLandingCause,
  'nose-down': noseDownCause,
  'nose-water': noseWaterCause,
  'wingtip-water': wingtipWaterCause,
};

/* ---- terrain ---- */

function terrainCause(facts) {
  if (facts.kind === 'wingtip-terrain' && Math.abs(facts.bankDeg) > LOW_TURN_BANK_DEG) {
    return cause('low-turn', 'steep turn too close to the slope', lowTurnFinding(facts), TERRAIN_FACTORS);
  }
  const rising = risingGroundFinding(facts);
  const descent = descentFinding(facts);
  if (rising && (!descent || rising.weight >= descent.weight)) {
    return cause('rising-ground', 'flew into rising ground', rising, TERRAIN_FACTORS);
  }
  if (descent) return cause('descent', 'descended into the hillside', descent, TERRAIN_FACTORS);
  const low = clearanceFinding(facts);
  return cause('terrain', low ? 'flew too low over the land' : 'flew into the ground', low, TERRAIN_FACTORS);
}

/* ---- on the water: shallows and collisions ---- */

/**
 * The floats struck the ground while flying (they run aground on a hillside too), or the aircraft flew into a
 * lighthouse, rocks or a building: that is flying into terrain.
 */
function floatsHitLandFlying(facts) {
  return (facts.kind === 'aground' || facts.kind === 'bottom' || facts.kind === 'obstacle') && !facts.onWater;
}

function shallowsCause(facts) {
  const title = facts.kind === 'bottom' ? 'water too shallow for the floats' : 'too fast near the shore';
  return cause(facts.kind, title, shallowsFinding(facts), WATER_OPS_FACTORS);
}

function collisionCause(facts) {
  const name = COLLISION_NAMES[facts.kind];
  const slowTitle = facts.kind === 'dock' || facts.kind === 'obstacle' ? 'a wing or the tail over the ' + name : 'in the ' + name + "'s path";
  const title = facts.groundSpeedKt > GROUNDING_SPEED_KT ? 'too fast near the ' + name : slowTitle;
  return cause('collision', title, collisionFinding(facts), WATER_OPS_FACTORS);
}

/* ---- choosing and wording ---- */

/** The main cause: { id, title, main, factors, featured }, or null when the reason is not known. */
export function mainCause(facts) {
  if (WATER_KINDS.indexOf(facts.kind) >= 0 || TERRAIN_KINDS.indexOf(facts.kind) >= 0 || floatsHitLandFlying(facts)) {
    const inFlight = inFlightCause(facts);
    if (inFlight) return inFlight;
  }
  if (WATER_CAUSES[facts.kind]) return WATER_CAUSES[facts.kind](facts);
  if (TERRAIN_KINDS.indexOf(facts.kind) >= 0 || floatsHitLandFlying(facts)) return terrainCause(facts);
  if (facts.kind === 'aground' || facts.kind === 'bottom') return shallowsCause(facts);
  if (COLLISION_KINDS.indexOf(facts.kind) >= 0) return collisionCause(facts);
  return null;
}

/** Up to MAX_CONTRIBUTING other findings: those the heading names first, then the weightiest. */
export function contributingFactors(facts, chosen) {
  const mainId = chosen.main ? chosen.main.id : null;
  const found = [];
  for (const measure of chosen.factors) {
    const item = measure(facts);
    if (item && item.id !== mainId && found.every(other => other.id !== item.id)) found.push(item);
  }
  // what the heading names comes first, in its order; then by weight
  const rank = item => {
    const named = chosen.featured.indexOf(item.id);
    return named >= 0 ? FEATURED_RANK - named : item.weight;
  };
  return found
    .filter(item => chosen.featured.indexOf(item.id) >= 0 || item.weight >= MIN_CONTRIBUTING_WEIGHT)
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, MAX_CONTRIBUTING);
}

/** The heading of a crash whose cause the record cannot tell. */
export const UNKNOWN_HEADING = 'Cause not known';

function asLine(item) {
  return { id: item.id, text: item.text, also: item.also || '', safe: item.safe, tip: item.tip };
}

/** The lines: the main cause first, then the contributing factors; the facts at impact when there is nothing else. */
function causeLines(facts, chosen) {
  if (!chosen) return [];
  const lines = [];
  if (chosen.main) lines.push(asLine(chosen.main));
  for (const item of contributingFactors(facts, chosen)) lines.push(asLine(item));
  if (!lines.length) lines.push(asLine(impactFinding(facts)));
  return lines;
}

/** The ids the recipe looks at for the step to stress: what the heading names first, then the lines. */
function focusOrder(chosen, lines) {
  const featured = chosen ? chosen.featured : [];
  return featured.concat(lines.map(line => line.id));
}

/** The debrief for the facts of a crash and the samples before it (oldest first, the impact last; may be empty). */
export function debriefFromFacts(facts, series) {
  const chosen = mainCause(facts);
  const cause = chosen ? chosen.id : null;
  const lines = causeLines(facts, chosen);
  const situation = situationOf(facts, cause);
  return {
    known: !!chosen,
    cause,
    situation,
    heading: chosen ? 'Why: ' + chosen.title : UNKNOWN_HEADING,
    lines,
    atImpact: impactRows(facts, situation),
    timeline: keyMoments(series || []),
    recipe: recipeFor(situation, facts, cause, focusOrder(chosen, lines)),
    facts,
  };
}

/**
 * Analyses a crash. reason: the crash reason; history: the samples before it, oldest first; impact: a sample taken at
 * the crash; context: { touchdown, engineReason, maxTakeoffMassKg, wind, trimMode, canRewind } (facts-model.js).
 */
export function analyseCrash(reason, history, impact, context) {
  return debriefFromFacts(crashFacts(reason, history, impact, context), seriesUpTo(history, impact));
}

/** A one-line summary for a log: "too fast and steep on final (sink 1,150 ft/min)". */
export function debriefSummary(debrief) {
  if (!debrief || !debrief.known) return '';
  const title = debrief.heading.replace(/^Why: /, '');
  return debrief.lines.length ? title + ' (' + debrief.lines[0].text.toLowerCase() + ')' : title;
}

