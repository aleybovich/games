'use strict';
/* js/core/tasks/test-flight.js: a plain flight from home with no job and no events, for the tests and for debugging.
   Hidden: the menu never lists it and the session never comes back to it; only sim.startTask('free') starts it
   (tests/harness/game.mjs, the browser console). It keeps the id of the free flight the game once had, so the golden
   trajectories and the tests that need "just an aircraft at home" stay as they were. */
registerTask({id:'free',title:'Test flight',hidden:true,
  start(ctx){ctx.objective('Test flight','A plain flight from home, for tests.');}});
