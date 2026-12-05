'use strict';
/* js/core/tasks/supply-run.js: Built-in task: supply run (land and taxi to a dock). */
registerTask({id:'cargo',title:'Supply run',tag:'Medium',brief:'Carry supplies to a remote dock, land in the inlet and taxi alongside.',
  start(ctx){const r=ctx.rand;let s=null;for(let k=0;k<4&&!s;k++)s=ctx.world.findShoreWater(START.x,START.z,2200+k*600,4200+k*800,r);
    if(!s){s={pos:new THREE.Vector3(0,0,-2500),shoreAng:0,shoreDist:120};}
    this.name=placeName(r);
    const along=s.shoreAng;const dockPos=s.pos.clone().add(new THREE.Vector3(Math.cos(along),0,Math.sin(along)).multiplyScalar(Math.max(0,s.shoreDist-40)));
    this.dock=dockPos;const face=Math.atan2(Math.cos(along),Math.sin(along));
    ctx.world.addDock(dockPos.x,dockPos.z,face);
    this.berth=dockPos.clone().add(new THREE.Vector3(-Math.cos(along),0,-Math.sin(along)).multiplyScalar(14));
    ctx.world.addBuoy(this.berth.x+(Math.random()-0.5)*4,this.berth.z+(Math.random()-0.5)*4,'yellow',0.9);
    this.t0=null;},
  update(ctx){const p=ctx.plane;if(this.t0==null&&p.airTime>0.5)this.t0=ctx.time;
    const d=distH(p.pos,this.berth);
    if(p.onWater&&d<32&&p.groundSpeed<2.0){ctx.complete('Supplies are on the dock at '+this.name+'.',[['Flight time',fmtTime(ctx.time-(this.t0||0))],['Touchdown',p.lastTouch?fpm(p.lastTouch.vs)+' fpm':'—']]);return;}
    let msg;if(p.onWater&&p.airTime===0&&this.t0==null)msg='Take off and head for the magenta marker.';
    else if(!p.onWater)msg=d>1500?'Fly to '+this.name+'.':'Line up over open water and land in the inlet.';
    else msg=d<120?'Taxi slowly alongside the dock and stop.':'Taxi to the dock.';
    ctx.objective('Supply run · '+this.name,msg,null);ctx.target(this.berth,this.name+' dock');}});
