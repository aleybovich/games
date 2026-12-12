// The people and the scenery of the work game's jobs and events (PLAN 1.5): survivors adrift in a skiff or waiting
// on a dock, the mechanic who comes on foot or in a motor launch, the sights of a scenic tour and how smooth a flight
// feels to a passenger. Nothing here is a task: all of it is offered to other features through the 'missions'
// service (skills/skills-service.js). rescue/ has the people, the skiff and the decks; mechanic/ the mechanic and
// his launch; scenic/ the sights and the comfort; shared/ what they share.
import { createPaintStandIn } from './rescue/paint-view.js';
import { createMissionsService } from './skills/skills-service.js';

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  sim.world.warmUp(createPaintStandIn()); // the people and the boats: their shaders compile while the game loads
  sim.provide('missions', createMissionsService(sim));
}
