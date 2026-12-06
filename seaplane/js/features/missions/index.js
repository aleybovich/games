// Extra missions (PLAN 1.5): scenic flight, search and rescue, dead stick, short lake; and the 'missions'
// service, which offers their scoring and terrain questions to the work mode's skill jobs (PLAN 1.2 row WF).
// Wiring only: every mission lives in its own folder (<mission>-task.js wires its pure
// *-model.js files and its *-view.js files to the task runner); shared/ has what they share; skills/ the service.
import { createDeadStickTask } from './deadstick/deadstick-task.js';
import { createRescueTask } from './rescue/rescue-task.js';
import { createScenicTask } from './scenic/scenic-task.js';
import { createShortLakeTask } from './shortlake/shortlake-task.js';
import { createMissionsService } from './skills/skills-service.js';

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  sim.registerTask(createScenicTask(sim));
  sim.registerTask(createRescueTask(sim));
  sim.registerTask(createDeadStickTask(sim));
  sim.registerTask(createShortLakeTask(sim));
  sim.provide('missions', createMissionsService(sim));
}
