'use strict';
/* Tasks and flight state on the public API: sim.registerTask, sim.tasks, sim.startTask,
   sim.plane, sim.mode(), sim.activeTaskId(). Loaded after the core files it reads. */
(function () {
  /**
   * Starts a task exactly as the Start button does: sound on, steering set up, menu closed,
   * aircraft reset at home, task.start run. Returns a promise; the task has started by the time
   * the call returns unless tilt steering still has to ask for the motion sensors.
   */
  function startTaskFromApi(id) {
    if (!TASKS.some(task => task.id === id)) throw new RangeError('sim.startTask: no task "' + id + '"');
    return go(id);
  }

  Object.assign(SIM, {
    registerTask: registerTask,
    tasks: TASKS,
    startTask: startTaskFromApi,
    plane: planeView,
    /** 'loading' | 'menu' | 'fly' | 'result' */
    mode: function () {
      return mode;
    },
    /** id of the running task, or null */
    activeTaskId: function () {
      return activeTask ? activeTask.id : null;
    },
  });
})();
