// Extra missions (PLAN 1.5): scenic flight, search and rescue, dead stick, short lake; and the 'missions'
// service, which offers their scoring and terrain questions to the work mode's skill jobs (PLAN 1.2 row WF).
// Wiring only: every mission lives in its own folder (<mission>-task.js wires its pure
// *-model.js files and its *-view.js files to the task runner); shared/ has what they share; skills/ the service.
import { createDeadStickTask } from './deadstick/deadstick-task.js';
import { createPaintStandIn } from './rescue/paint-view.js';
import { createRescueTask } from './rescue/rescue-task.js';
import { createScenicTask } from './scenic/scenic-task.js';
import { createShortLakeTask } from './shortlake/shortlake-task.js';
import { createMissionsService } from './skills/skills-service.js';
import { RESCUE } from './config.js';

/** The rescue's one difficulty (PLAN: every difficulty is a menu option): the marker on the party, or a search circle. */
const RESCUE_SEARCH = Object.freeze({
  id: RESCUE.SEARCH_SETTING_ID,
  label: 'Rescue search',
  options: [{ value: RESCUE.SEARCH_MARKER, label: 'Marker' }, { value: RESCUE.SEARCH_AREA, label: 'Area' }],
  default: RESCUE.SEARCH_MARKER,
});

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  sim.ui.addSetting(RESCUE_SEARCH);
  sim.world.warmUp(createPaintStandIn()); // the rescue's people and skiff: their shaders compile while the game loads
  sim.registerTask(createScenicTask(sim));
  sim.registerTask(createRescueTask(sim));
  sim.registerTask(createDeadStickTask(sim));
  sim.registerTask(createShortLakeTask(sim));
  sim.provide('missions', createMissionsService(sim));
}
