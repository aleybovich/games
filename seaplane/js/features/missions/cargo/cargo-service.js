// showCargo of the 'missions' service (ARCHITECTURE 4.15): a job's freight at a dock, loaded into the aircraft or
// taken out of it by four dock hands in a chain (crew-model.js), with the aircraft's engine stopped and the aircraft
// held to the dock (shared/mooring.js) while they work at its float. Wiring only.
import { createEngineHold } from '../shared/engine.js';
import { createMooring } from '../shared/mooring.js';
import { deckOf } from '../rescue/deck-model.js';
import { placeRandom } from '../skills/skills-model.js';
import { createCargoView } from './cargo-view.js';

/** What the pilot is told when pushing the power lever while the dock hands are at the float. */
const CARGO_HOLD_HINT = 'Engine stopped while the dock hands work: power stays at idle';

/**
 * createShowCargo(sim) -> showCargo({ dock, count, kinds, mode }) -> { update(timeS), start(), moved(), toGo(),
 * done(), clear(), stuck(), alongside(), landing(), dispose() }. dock: as for showSurvivors' land() (a cabin dock,
 * home or an outpost pier); count: pieces; kinds: the kinds of piece in turn ('crate', 'carton', 'sack', 'keg',
 * 'bottle', 'case', 'cooler', 'bundle'); mode: 'load' (stacked on the dock) or 'unload' (in the cabin).
 */
export function createShowCargo(sim) {
  return function showCargo(spec) {
    const deck = deckOf(spec.dock);
    const view = createCargoView(sim, { deck, count: spec.count, kinds: spec.kinds, mode: spec.mode, rand: placeRandom(deck.x, deck.z) });
    const engine = createEngineHold(sim, CARGO_HOLD_HINT);
    const line = createMooring(sim);
    return {
      update(timeS) {
        view.update(timeS);
        engine.set(view.engineStopped());
        line.set(view.moored(), timeS);
      },
      start: view.start,
      moved: view.moved,
      toGo: view.toGo,
      done: view.done,
      clear: view.clear,
      stuck: view.stuck,
      alongside: view.alongside,
      landing: view.landing,
      dispose() {
        engine.release();
        line.release();
        view.dispose();
      },
    };
  };
}
