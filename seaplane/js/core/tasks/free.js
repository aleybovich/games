'use strict';
/* js/core/tasks/free.js: Built-in task: free flight. */
registerTask({id:'free',title:'Free flight',tag:'Open',brief:'No clock, no cargo. Explore the islands and practise water landings.',
  start(ctx){
    // the first free flight of a visit goes on where the last one was left (session.js)
    if(resumeFreeFlight(ctx)){ctx.objective('Free flight','Back where you left off. Fly anywhere.');this._said=true;return;}
    ctx.objective('Free flight','Full power, flaps 15, ease back at 55 kt.');},
  update(ctx){if(ctx.plane.airTime>5&&!this._said){this._said=true;ctx.objective('Free flight','Find a sheltered stretch of water and land on it.');}},
  end(){this._said=false;}});
