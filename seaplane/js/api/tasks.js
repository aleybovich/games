'use strict';
/* Tasks and flight state on the public API: sim.registerTask, sim.tasks, sim.startTask,
   sim.plane, sim.mode(), sim.activeTaskId(), and rewinding the flight: sim.rewind, sim.canRewind,
   sim.addRewindState. Loaded after the core files it reads. */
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

  /** Pauses the flight and opens the menu, as the Menu button does, on tab `tabId` when given. Only while flying. */
  function openMenuFromApi(tabId) {
    if (mode !== 'fly') return false;
    openMenu(true);
    if (tabId) SIM.ui.selectMenuTab(tabId);
    return true;
  }

  /** Back to the paused flight, as the Resume button does. Only from the pause menu. */
  function closeMenuFromApi() {
    if (mode !== 'menu' || !running) return false;
    resume();
    return true;
  }

  SIM.ui.openMenu = openMenuFromApi;
  SIM.ui.closeMenu = closeMenuFromApi;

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
    /** Rewind (PLAN 1.6): seconds back from the crash, or from now; -> { fromTime, toTime, seconds, crashed } or null */
    rewind: rewindFlight,
    /** true while a rewind is possible: a task with recorded flight, flying, on the crash screen or paused */
    canRewind: canRewind,
    /** { create() -> slot, capture(slot), restore(slot) }: a feature's state that goes back with a rewind -> remove() */
    addRewindState: addRewindState,
  });
  // which aircraft the pilot chased at each moment goes back with the flight (js/api/map-aircraft.js `rewound`)
  addRewindState(SIM.map.chaseRewindState);
})();
