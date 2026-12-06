// Words around the lesson: the phase chip's label and numbers, and the result at the end. Pure.

const LABELS = Object.freeze({
  prepare: 'Take-off', takeoff: 'Take-off', rotate: 'Take-off', climb: 'Climb', crosswind: 'Crosswind', downwind: 'Downwind',
  abeam: 'Downwind', base: 'Base', final: 'Final', flare: 'Flare', rollout: 'Landed', stopped: 'Landed', goaround: 'Go-around',
});

const feet = (cfg, metres) => Math.round((metres * cfg.UNITS.FT_PER_M) / 50) * 50;

/** The chip's label for a phase. */
export function phaseLabel(phase) {
  return LABELS[phase] || '';
}

/** The chip's numbers for a phase: what to aim for, in a few characters. */
export function phaseSummary(phase, circuit, cfg) {
  const s = cfg.SPEEDS;
  const height = feet(cfg, circuit.heightM) + ' ft';
  switch (phase) {
    case 'prepare': return 'flaps 15';
    case 'takeoff': return 'full power · ' + s.ROTATE_KT + ' kt';
    case 'rotate': return 'rotate ' + s.ROTATE_KT + ' kt';
    case 'climb':
    case 'goaround': return s.CLIMB_KT + ' kt to ' + height;
    case 'crosswind':
    case 'downwind': return height + ' · ' + s.DOWNWIND_KT + ' kt';
    case 'abeam': return s.DESCENT_KT + ' kt · flaps 15';
    case 'base': return s.APPROACH_KT + ' kt · flaps 30';
    case 'final': return s.APPROACH_KT + ' kt · 500 ft/min';
    case 'flare': return 'idle · nose up';
    default: return 'idle';
  }
}

/** Who flew the landing, for the result. took: the phase the pilot took the controls in, or null. */
function flownBy(lessonAtTouchdown, tookPhase) {
  if (lessonAtTouchdown === 'watch') return 'the instructor';
  if (!tookPhase || tookPhase === 'prepare') return 'you, all of it';
  return 'you, from ' + phaseLabel(tookPhase).toLowerCase();
}

/**
 * The result screen: { text, stats } from the landing (the flight log's grade { grade, score, feedback,
 * sinkFpm, speedKt } or, without the flight log, { sinkFpm, speedKt } of the touchdown), the touchdown's
 * distance off the centreline (m), who flew it ('watch' or 'guided' at touchdown) and when the pilot took over.
 */
export function lessonResult({ landing, offLineM, lessonAtTouchdown, tookPhase }) {
  const watched = lessonAtTouchdown === 'watch';
  const stats = [];
  if (landing && landing.grade) stats.push(['Landing', landing.grade + ' · ' + landing.score]);
  if (landing) {
    stats.push(['Sink', Math.round(landing.sinkFpm) + ' ft/min']);
    stats.push(['Speed', Math.round(landing.speedKt) + ' kt']);
  }
  stats.push(['Off centreline', Math.round(Math.abs(offLineM)) + ' m']);
  stats.push(['Flown by', flownBy(lessonAtTouchdown, tookPhase)]);
  const feedback = landing && landing.feedback ? landing.feedback + ' ' : '';
  const text = watched
    ? 'That was a full circuit. ' + feedback + 'Next, fly it yourself (Landing school: fly it), or take over at any point.'
    : feedback + 'Fly it again to make it smoother, or go around whenever it does not look right.';
  return { text, stats };
}
