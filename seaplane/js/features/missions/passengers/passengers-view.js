// Passengers in the world: the people of passengers-model.js drawn as figures (rescue/crowd-view.js) in their own
// clothes (looks-model.js), given the waves and the aircraft each step. THREE only (global THREE).
import { RESCUE } from '../config.js';
import { craftConfigOf } from '../shared/craft-config.js';
import { createCrowdView } from '../rescue/crowd-view.js';
import { landingNow, lineThrower } from '../rescue/people-model.js';
import { throwerHand } from '../shared/dock-line-view.js';
import { passengerLooks } from './looks-model.js';
import {
  allGone, arriveOnDeck, askAboard, createPassengers, finishPassengers, isAboard, isAshore, isBoarding, passengerTransfer,
  passengersMoved, putAshore, seatPassengers, stepPassengers, waitsForFloat, wantsEngineStopped, wantsMooring,
} from './passengers-model.js';

const MAX_STEP_S = 0.25;
const DEG_TO_RAD = Math.PI / 180;

/**
 * createPassengersView(sim, deck, { count, rand }) -> { update(timeS), board(), boarding(), aboard(), land(deck),
 * landing(), alongside(), ashore(), gone(), transfer(), moved(), complete(), engineStopped(), moored(), dockParty(),
 * waitsForFloat(), lineReady(), lineHand(out), dispose() }. deck: the deck (rescue/deck-model.js) they come down to and wait on (the first of them
 * down on it throws a line from the dock, shared/dock-hold.js), or null: they are in the cabin already. board(): the aircraft has stopped for them (they come aboard
 * once all are down on the dock and a float lies against it); aboard() once the last is in; land(deck): they get out
 * there once a float lies against it; alongside(): a float lies against the deck now (they keep going while it lies
 * there, though it rides a little off the fenders); ashore() once all stand on it; gone() once all have walked out of the picture.
 * transfer(): 'in' | 'out' while they come aboard or get out at the float against the deck, else null; moved(): how
 * many are in (boarding) or up on the deck (getting out); complete(): the rest of that at once
 * (passengers-model.js finishPassengers) -> true when it is over.
 */
export function createPassengersView(sim, deck, options) {
  const world = sim.world;
  const party = createPassengers({ count: options.count, rand: options.rand, scale: RESCUE.PEOPLE_SCALE, cfg: craftConfigOf(sim) });
  const crowd = createCrowdView(sim, party, options.rand, passengerLooks(options.count, options.rand));
  const craft = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, onWater: false };
  const waveAt = (x, z) => world.waveAt(x, z);
  const env = { waveAt, timeS: 0, plane: craft, wind: null };
  let lastTimeS = null;
  if (deck) arriveOnDeck(party, deck, waveAt);
  else seatPassengers(party);
  world.track(crowd.object);

  /** The aircraft as the people see it. */
  function watchPlane() {
    const plane = sim.plane;
    craft.x = plane.pos.x;
    craft.y = plane.pos.y;
    craft.z = plane.pos.z;
    craft.yaw = -plane.heading * DEG_TO_RAD;
    craft.pitch = plane.pitch;
    craft.speed = plane.groundSpeed;
    craft.onWater = plane.onWater;
  }

  function update(timeS) {
    const dt = lastTimeS === null ? 0 : Math.min(MAX_STEP_S, Math.max(0, timeS - lastTimeS));
    lastTimeS = timeS;
    env.timeS = timeS;
    watchPlane();
    stepPassengers(party, env, dt);
    crowd.update();
  }

  function land(onto) {
    watchPlane();
    stepPassengers(party, env, 0);
    putAshore(party, onto, waveAt);
  }

  /** The rest of the boarding or the getting out at once, with the aircraft where it lies; drawn at once too. */
  function complete() {
    watchPlane();
    const over = finishPassengers(party, env);
    crowd.update();
    return over;
  }

  function dispose() {
    crowd.dispose();
  }

  return {
    update,
    board: () => askAboard(party),
    boarding: () => isBoarding(party) || party.wantBoard,
    aboard: () => isAboard(party),
    land,
    landing: () => (party.pier ? landingNow(party, party.pier) : null),
    alongside: () => party.alongside,
    ashore: () => isAshore(party),
    gone: () => allGone(party),
    transfer: () => passengerTransfer(party),
    moved: () => passengersMoved(party),
    complete,
    engineStopped: () => wantsEngineStopped(party),
    moored: () => wantsMooring(party),
    dockParty: () => party,
    waitsForFloat: () => waitsForFloat(party),
    lineReady: () => lineThrower(party) !== null,
    lineHand: out => throwerHand(crowd, lineThrower(party), out),
    dispose,
  };
}
