// Follows the landings during one mission run. With the flight log a landing is reported when
// it has been graded (landing:graded); without it, at the touchdown. Either way the mission gets
// the same shape (landing-model.js) once per landing.
import { UNITS } from '../config.js';
import { landingFromGrade, landingFromTouchdown } from './landing-model.js';

/**
 * createLandingWatch(sim, onLanding) -> { last(), dispose() }
 * onLanding(landing) is called once per landing; last() is the latest one, or null.
 */
export function createLandingWatch(sim, onLanding) {
  const graded = Boolean(sim.service('flightlog'));
  let latest = null;

  function report(landing) {
    latest = landing;
    if (onLanding) onLanding(landing);
  }

  function onGraded(payload) {
    report(landingFromGrade(payload, UNITS.FPM_PER_MS));
  }

  function onTouchdown(touch) {
    report(landingFromTouchdown(touch));
  }

  const stop = graded ? sim.on('landing:graded', onGraded) : sim.on('touchdown', onTouchdown);

  return {
    last: () => latest,
    dispose: stop,
  };
}
