// What a scene of people at a dock does to the aircraft, in one place for the survivors, the passengers, the dock
// hands and the mechanic: the engine stopped while they are on or about its floats (engine.js), the line made fast
// while they go between a float and the deck (mooring.js), and a line thrown from the dock to draw it in when it lies
// a few metres off and the pilot cannot bring it in (draw-in-model.js), drawn as a rope (dock-line-view.js). Wiring.
import { createEngineHold, pilotCannotTaxi } from './engine.js';
import { createMooring } from './mooring.js';
import { LINE, lineForParty } from './draw-in-model.js';
import { createDockLineView } from './dock-line-view.js';

/**
 * createDockHold(sim, view, hint) -> { update(timeS), line(), release() }. view: { engineStopped(), moored(),
 * dockParty() (the people-model.js party, or null), waitsForFloat(), and if it has them lineReady() (the one who throws
 * the line stands at the edge) and lineHand(out) (writes the world place of the hand that holds it, or returns false)
 * } after its update for this frame. line(): the line from the dock now (draw-in-model.js LINE: 'none', 'coming',
 * 'drawing', 'tooFar'); release(): the scene ends, the engine runs again, the line is let go.
 */
export function createDockHold(sim, view, hint) {
  const engine = createEngineHold(sim, hint);
  const mooring = createMooring(sim);
  const rope = createDockLineView(sim);
  const hand = { x: 0, y: 0, z: 0 };
  let party = null;

  function update(timeS) {
    engine.set(view.engineStopped());
    party = view.dockParty();
    const ready = view.lineReady ? view.lineReady() : true;
    const drawTo = party ? lineForParty(party, view.waitsForFloat(), pilotCannotTaxi(sim), ready) : null;
    mooring.set(view.moored(), timeS, drawTo);
    const held = view.lineHand ? view.lineHand(hand) : false;
    rope.follow(party, mooring.drawn(), timeS, held ? hand : null);
  }

  function release() {
    engine.release();
    mooring.release();
    rope.dispose();
  }

  return { update, line: () => (party && party.line) || LINE.NONE, release };
}
