'use strict';
/* js/core/tasks/free.js: Built-in task: free flight. */
registerTask({id:'free',title:'Free flight',tag:'Open',brief:'No clock, no cargo. Explore the islands and practise water landings.',
  start(ctx){ctx.objective('Free flight','Full power, flaps 15, ease back at 55 kt.');},
  update(ctx){if(ctx.plane.airTime>5&&!this._said){this._said=true;ctx.objective('Free flight','Find a sheltered stretch of water and land on it.');}},
  end(){this._said=false;}});
