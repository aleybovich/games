// The 'missions' service (ARCHITECTURE 4.15): the missions' scoring and terrain questions, offered to other
// features without an import. Its client is the work mode's skill jobs (PLAN 1.2 row WF): a scenic tour scored
// on smooth flying, a rescue pick-up on open water, a delivery to a short lake. Wiring only: the rules are
// skills-model.js and smoothness-model.js; the party adrift is the rescue's party-view.js.
import { airAt } from '../shared/air-at.js';
import { isSightSeen } from '../scenic/sights-model.js';
import { createPartyView } from '../rescue/party-view.js';
import { feelPlane, createSmoothness, smoothLanding, smoothReport, smoothScore } from './smoothness-model.js';
import { findShortLakes, isAtLakeStop, isAtPickupSpot, placeRandom, planPickupNear, planSightsAlong } from './skills-model.js';

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createMissionsService(sim) {
  /** The short lakes around a place, by "x,z": the terrain never changes, so each survey runs once per session. */
  const lakes = new Map();
  const heightAt = (x, z) => sim.world.heightAt(x, z);

  /** A passenger who feels the flying: { feel(plane, dt), land(landingScore) -> points, score(), report() }. */
  function smoothness(startScore) {
    const smooth = createSmoothness(startScore);
    return {
      feel: (plane, dt) => {
        feelPlane(smooth, plane, dt);
      },
      land: landingScore => smoothLanding(smooth, landingScore),
      score: () => smoothScore(smooth),
      report: () => smoothReport(smooth),
    };
  }

  function shortLakes(centre) {
    const key = Math.round(centre.x) + ',' + Math.round(centre.z);
    if (!lakes.has(key)) lakes.set(key, findShortLakes(heightAt, centre));
    return copy(lakes.get(key));
  }

  /**
   * Somebody adrift in a skiff at spot { x, z }, waving, with a hand flare: { update(timeS), board(), aboard(),
   * dispose() }. board(): they come out to the aircraft; aboard(): the last one is in (the skiff stays).
   */
  function showParty(spot) {
    const where = { x: spot.x, z: spot.z };
    const view = createPartyView(sim, { kind: 'boat', x: where.x, y: 0, z: where.z, seaward: 0 }, { count: 1, rand: placeRandom(where.x, where.z) });
    const point = { x: where.x, y: 0, z: where.z };
    const air = { x: 0, y: 0, z: 0 };
    return {
      update(timeS) {
        airAt(sim, point, air);
        view.update(timeS, where, air.x, air.z, sim.plane.pos);
      },
      board: () => view.board(sim.plane.pos),
      aboard: view.aboard,
      dispose: view.dispose,
    };
  }

  return {
    smoothness,
    planSights: (from, to, rand) => planSightsAlong(heightAt, from, to, rand),
    sightSeen: (sight, position) => isSightSeen(sight, position),
    planPickup: (near, rand) => planPickupNear(heightAt, near, rand),
    atPickup: (plane, spot) => isAtPickupSpot(plane, spot),
    showParty,
    shortLakes,
    atLakeStop: (plane, spot) => isAtLakeStop(plane, spot),
  };
}
