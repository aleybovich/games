// The 'missions' service (ARCHITECTURE 4.15): the people and the terrain questions of the work game's jobs and
// events, offered to other features without an import. Its client is the work game (career): a scenic tour scored
// on smooth flying, survivors picked up from a skiff or a dock and put ashore at another, the mechanic who mends a
// fuel leak. Wiring only: the rules are skills-model.js, smoothness-model.js, rescue/ and mechanic/.
import { airAt } from '../shared/air-at.js';
import { createDockHold } from '../shared/dock-hold.js';
import { isSightSeen } from '../scenic/sights-model.js';
import { deckOf } from '../rescue/deck-model.js';
import { createPartyView } from '../rescue/party-view.js';
import { createPassengersView } from '../passengers/passengers-view.js';
import { createMechanicView } from '../mechanic/mechanic-view.js';
import { createShowCargo } from '../cargo/cargo-service.js';
import { feelPlane, createSmoothness, smoothLanding, smoothReport, smoothScore } from './smoothness-model.js';
import { isAtPickupSpot, placeRandom, planPickupNear, planSightsAlong, sightArea } from './skills-model.js';

/** What the pilot is told when pushing the power lever while the mechanic is at work. */
const MECHANIC_HOLD_HINT = 'Engine stopped while the mechanic works: power stays at idle';

export function createMissionsService(sim) {
  const heightAt = (x, z) => sim.world.heightAt(x, z);

  /** The landmarks a tour from -> to may show (the landmarks feature's, when it is there). */
  function landmarksNear(from, to) {
    const landmarks = sim.service('landmarks');
    const area = sightArea(from, to);
    return landmarks ? landmarks.sights(area.x, area.z, area.radiusM) : [];
  }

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

  /** Where survivors wait, for the party view: a skiff adrift, a deck, or nowhere (they are aboard). */
  function partyTarget(at) {
    if (!at) return null;
    if (at.kind === 'deck') return { kind: 'deck', deck: deckOf(at.deck) };
    return { kind: 'boat', x: at.x, y: 0, z: at.z, seaward: 0 };
  }

  /**
   * Survivors: showSurvivors({ count, seed: { x, z }, at }) -> { update(timeS), where(), board(), boarding(),
   * stage(), aboard(), landing(), alongside(), land(dock), ashore(), line(), transfer(), moved(), complete(), dispose() }. at: { kind: 'boat', x, z } (adrift in a skiff,
   * waving, with a hand flare), { kind: 'deck', deck } (waiting on a dock; deck: { shape: 'cabin', dockX, dockZ,
   * waterAngle, deckY, dockLengthM }) or null (already in the cabin). board(): the aircraft has stopped for them:
   * from the skiff they row over, come alongside a float and climb in; from a deck they step down onto a float that
   * lies against it and climb in. boarding() while they do (false again should the aircraft drift out of reach:
   * board() once more when it is back); stage(): how it stands ('coming', 'tooFast', 'line', 'climbing'); aboard():
   * they are in. land(dock): they get out at a dock ({ shape: 'cabin', ... } or { shape: 'home', x, z, heading }) as
   * soon as a float lies within a step of its deck; landing(): how a float lies to the deck they wait on or get out
   * at ({ ok, gapM }, or null); ashore(): they all stand on it; line(): a line from the dock ('none', 'drawing' the
   * aircraft in, 'tooFar' for one: shared/draw-in-model.js). transfer(): 'in' | 'out' while they go between a deck and
   * the float that lies against it (not from a skiff), else null; moved(): how many are in the cabin (in) or up on the
   * deck (out); complete(): the rest of that at once, as if it had been waited for (shared/finish-model.js) -> true
   * when they are in, or on the deck. The aircraft's engine is stopped while people are on or about its floats
   * (shared/dock-hold.js).
   */
  function showSurvivors(spec) {
    const where = spec.at && spec.at.kind === 'boat' ? { x: spec.at.x, z: spec.at.z } : { x: spec.seed.x, z: spec.seed.z };
    const view = createPartyView(sim, partyTarget(spec.at), { count: spec.count, rand: placeRandom(spec.seed.x, spec.seed.z) });
    const point = { x: where.x, y: 0, z: where.z };
    const air = { x: 0, y: 0, z: 0 };
    const hold = createDockHold(sim, view);
    return {
      update(timeS) {
        airAt(sim, point, air);
        view.update(timeS, where, air.x, air.z);
        hold.update(timeS);
      },
      where: view.where,
      board: view.board,
      boarding: view.boarding,
      stage: view.stage,
      aboard: view.aboard,
      landing: view.landing,
      alongside: view.alongside,
      land: dock => view.land(deckOf(dock)),
      ashore: view.ashore,
      line: hold.line,
      transfer: view.transfer,
      moved: view.moved,
      complete: view.complete,
      dispose() {
        hold.release();
        view.dispose();
      },
    };
  }

  /**
   * Passengers of a work job: showPassengers({ count, seed: { x, z }, at }) -> { update(timeS), board(), boarding(),
   * aboard(), land(dock), landing(), alongside(), ashore(), gone(), line(), transfer(), moved(), complete(), dispose() }.
   * at: the dock they are picked up at
   * (as land() takes one: { shape: 'cabin', ... } or { shape: 'home', x, z, heading }; they come down from the shore
   * and wait on it), or null (they are in the cabin). board(): the aircraft has stopped for them: once a float lies
   * against the dock they step down onto it in single file and climb in, each as soon as the door is free; boarding()
   * while they do (false again should the aircraft drift out of reach: board() once more); aboard(): they are in.
   * land(dock): they get out there as soon as a float lies against its deck; landing(): how a float lies to the deck
   * ({ ok, gapM }, or null); alongside(): a float lies against the deck now; ashore(): all of them stand on it;
   * gone(): all have walked off out of the picture; line(): a line from the dock, as showSurvivors'. transfer(), moved():
   * as showSurvivors'; complete(): the rest of the boarding at once, or of the getting out (then they have walked
   * off and are gone) -> true when it is over. The engine is
   * stopped, and the aircraft held to the dock by a line (shared/mooring.js), while people step between the deck and a
   * float.
   */
  function showPassengers(spec) {
    const view = createPassengersView(sim, spec.at ? deckOf(spec.at) : null, { count: spec.count, rand: placeRandom(spec.seed.x, spec.seed.z) });
    const hold = createDockHold(sim, view);
    return {
      update(timeS) {
        view.update(timeS);
        hold.update(timeS);
      },
      board: view.board,
      boarding: view.boarding,
      aboard: view.aboard,
      land: dock => view.land(deckOf(dock)),
      landing: view.landing,
      alongside: view.alongside,
      ashore: view.ashore,
      gone: view.gone,
      line: hold.line,
      transfer: view.transfer,
      moved: view.moved,
      complete: view.complete,
      dispose() {
        hold.release();
        view.dispose();
      },
    };
  }

  /**
   * The mechanic who mends a fuel leak: showMechanic({ dock }) -> { update(timeS), job(), cameFrom(), marker(),
   * landing(), alongside(), line(), repaired(), fuelled(), done(), atWork(), complete(), gone(), dispose() }. dock: the
   * dock he comes down (as for
   * showSurvivors' land(); also { shape: 'pier', x, z, facing } for an outpost pier), or left out: he comes over
   * open water in a motor launch. job(): 'coming', 'waiting' (on the deck, for a float to lie against it),
   * 'boarding', 'working', 'refuel', 'leaving', 'stuck' (on the float, the deck out of reach), 'done'. cameFrom():
   * the bearing the launch came from (radians, 0 north, clockwise). marker(): the launch while it is far off
   * ({ x, z }), else null. repaired(), fuelled(): the engine work, then the fuel, is done. done(): he is off the
   * float; atWork(): his visit is under way and the pilot only has to wait (he is on the float, or on his way to one
   * that lies against the deck); complete(): the rest of it at once -> true when he is off the float; gone(): and out
   * of sight. alongside(): at a dock, a float lies against the deck (held there); line(): a
   * line from the dock, as showSurvivors'. The aircraft's engine is stopped while he is on or about its floats, and
   * at a dock it is held there by a line (shared/mooring.js) as for the passengers.
   */
  function showMechanic(spec) {
    const seed = sim.plane.pos;
    const view = createMechanicView(sim, spec.dock ? { deck: deckOf(spec.dock) } : {}, placeRandom(seed.x, seed.z));
    const hold = createDockHold(sim, view, MECHANIC_HOLD_HINT);
    return {
      update(timeS) {
        view.update(timeS);
        hold.update(timeS);
      },
      job: view.job,
      cameFrom: view.cameFrom,
      marker: view.marker,
      landing: view.landing,
      alongside: view.alongside,
      line: hold.line,
      repaired: view.repaired,
      fuelled: view.fuelled,
      done: view.done,
      atWork: view.atWork,
      complete: view.complete,
      gone: view.gone,
      dispose() {
        hold.release();
        view.dispose();
      },
    };
  }

  return {
    smoothness,
    planSights: (from, to, rand) => planSightsAlong(heightAt, from, to, rand, undefined, landmarksNear(from, to)),
    sightSeen: (sight, position) => isSightSeen(sight, position),
    planPickup: (near, rand) => planPickupNear(heightAt, near, rand),
    atPickup: (plane, spot) => isAtPickupSpot(plane, spot),
    showSurvivors,
    showPassengers,
    showMechanic,
    showCargo: createShowCargo(sim),
  };
}
