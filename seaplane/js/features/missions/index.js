// Extra missions (PLAN 1.5): scenic flight, search and rescue, dead stick, short lake.
// Wiring only: every mission lives in its own folder (<mission>-task.js wires its pure
// *-model.js files and its *-view.js files to the task runner); shared/ has what they share.
import { createDeadStickTask } from './deadstick/deadstick-task.js';
import { createRescueTask } from './rescue/rescue-task.js';
import { createScenicTask } from './scenic/scenic-task.js';
import { createShortLakeTask } from './shortlake/shortlake-task.js';

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  sim.registerTask(createScenicTask(sim));
  sim.registerTask(createRescueTask(sim));
  sim.registerTask(createDeadStickTask(sim));
  sim.registerTask(createShortLakeTask(sim));
}
