'use strict';
/* js/core/tasks/first-solo.js: Built-in task: first solo (tutorial circuit). */
registerTask({id:'first',title:'First solo',tag:'Tutorial',brief:'Take off, climb to 500 ft, turn back and land beside the start buoy.',
  start(ctx){this.s=0;const b=homeToWorld(START,30,-20);ctx.world.addBuoy(b.x,b.z,'yellow',1.4);this.home=new THREE.Vector3(b.x,0,b.z);}, // 30 m right of the start, 20 m ahead
  update(ctx){const p=ctx.plane;const steps=[
    ['Throttle up','Drag the power lever to the top (or hold W).',()=>p.throttle>0.9],
    ['Set flaps','Tap Flaps once for 15° (or press F).',()=>p.flaps>=1],
    ['Take off','Let her accelerate onto the step. Ease back at about 55 kt.',()=>p.airTime>3],
    ['Climb','Climb to 500 ft. Flaps up once you pass 300 ft.',()=>p.altFt>500],
    ['Head out','Fly at least 1.5 km from the start buoy.',()=>distH(p.pos,this.home)>1500],
    ['Turn back','Turn toward the yellow marker and start down. Throttle back to about 40%.',()=>distH(p.pos,this.home)<1300],
    ['Land','Flaps 30, 60 kt, nose slightly up. Touch down gently near the buoy.',()=>p.onWater&&p.waterTime>2],
    ['Stop','Throttle to idle and come to a stop.',()=>p.onWater&&p.groundSpeed<2&&distH(p.pos,this.home)<900]];
    while(this.s<steps.length&&steps[this.s][2]()){this.s++;ctx.toast('✓ '+(steps[this.s-1][0]));}
    if(this.s>=steps.length){ctx.complete('That is a full circuit on floats. You are signed off to fly solo.',[['Time',fmtTime(ctx.time)],['Touchdown',ctx.plane.lastTouch?fpm(ctx.plane.lastTouch.vs)+' fpm':'—']]);return;}
    ctx.objective('First solo · '+(this.s+1)+'/'+steps.length,steps[this.s][0]+': '+steps[this.s][1],this.s/steps.length);
    ctx.target(this.s>=5?this.home:null,'Start buoy');}});
