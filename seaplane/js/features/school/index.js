// Landing school (docs/ARCHITECTURE.md 4.19): two lessons on one circuit, Watch and Guided, registered as tasks.
// Wiring only: the phase machine, autopilot, coaching and messages are pure models; school-task.js joins them.
import { SETTINGS } from './config.js';
import { createSchool } from './school-task.js';

/** Called once by js/features/index.js with the public API. */
export function install(sim) {
  const coaching = sim.ui.addSetting({
    id: SETTINGS.COACHING_ID,
    label: 'School tips',
    default: SETTINGS.COACHING_DEFAULT,
    options: [{ value: 'full', label: 'Many' }, { value: 'light', label: 'Few' }],
  });
  const school = createSchool(sim, () => coaching.get());
  sim.registerTask(school.watchTask);
  sim.registerTask(school.guidedTask);
  sim.addRewindState(school.rewindState);
  sim.provide('school', { status: school.status });
}
