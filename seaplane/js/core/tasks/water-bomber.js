'use strict';
/* js/core/tasks/water-bomber.js: Built-in task: water bomber (scoop and drop on a spot fire).
   The drop is flown by js/core/water-drop-model.js: where the load is at any moment, where it lands and how much
   of the fire it wets all come from that one model, so the water is drawn exactly where it is scored. Only water
   that lands on the fire counts; every drop tells the pilot where it went ("short by 120 m"). */
const WATER_DROP_CFG=defaultWaterDropConfig();
const WATER_DROP_LOOK={
  aimEveryS:0.2,     // how often the release cue is worked out again
  trailPerFrame:14,  // particles added to the falling load each frame
  splashCount:260,   // particles of the splash, spread over the wet patch
  farM:600,          // farther from the fire than this: just "fly to the smoke"
};
registerTask({id:'fire',title:'Water bomber',tag:'Hard',brief:'Scoop water from the lake on the step, then drop it on a spot fire.',
  start(ctx){const r=ctx.rand;let L=null;for(let k=0;k<5&&!L;k++)L=ctx.world.findLand(START.x,START.z,1800+k*500,3800+k*700,25,240,r);
    if(!L)L=new THREE.Vector3(1800,terrainHeight(1800,-2000),-2000);
    this.fire=ctx.world.addFire(L.x,L.z);this.tank=0;this.drops=0;this.phase='scoop';this.t0=null;
    this.drop=null;this.lastDrop=null;this.aim=null;this.aimAt=-1;},
  update(ctx,dt){const p=ctx.plane;if(this.t0==null&&p.airTime>0.5)this.t0=ctx.time;
    if(this.drop&&this.followDrop(ctx))return; // the fire is out: the task has ended
    if(this.phase==='scoop')this.scoop(ctx,dt);else this.flyToDrop(ctx);
    ctx.target(this.fire.group.position,'Fire');},
  // Skimming the water on the step fills the tank.
  scoop(ctx,dt){const p=ctx.plane;
    if(p.onWater&&p.groundSpeed>21){this.tank=Math.min(1,this.tank+dt/7);
      if(Math.random()<0.7)spray.emit(p.pos.x,0.2,p.pos.z,(Math.random()-0.5)*3,2+Math.random()*2,(Math.random()-0.5)*3,0.6,2.5,0.8,0.95,0.97,1,0.5,9.8,1);}
    if(this.tank>=1){this.phase='fly';ctx.toast('Tank full — 600 L aboard');}
    const last=this.lastDrop?' Last drop: '+dropMissText(this.lastDrop.verdict.miss,WATER_DROP_CFG)+'.':'';
    ctx.objective('Water bomber · scoop','Skim the water on the step above 41 kt to fill the tank. Don’t stop.'+last,this.tank);
    ctx.action(null);},
  // Tank full: the cue says when a release now would land on the fire, and the button releases.
  flyToDrop(ctx){
    ctx.objective('Water bomber · drop',this.cue(ctx),null);
    ctx.action('DROP',()=>this.release(ctx));},
  // The load as it would leave the aircraft this instant, in the air the aircraft flies in.
  releaseNow(ctx){const p=ctx.plane,air=p.wind;
    return dropRelease(p.pos,p.vel,air?air.x:0,air?air.z:0,WATER_DROP_CFG);},
  groundAt(x,z){return Math.max(0,terrainHeight(x,z));},
  // What a release now would do (worked out a few times a second): { verdict, throwM }.
  aimNow(ctx){
    if(this.aim&&ctx.time>=this.aimAt&&ctx.time-this.aimAt<WATER_DROP_LOOK.aimEveryS)return this.aim;
    const impact=dropImpact(this.releaseNow(ctx),this.groundAt,WATER_DROP_CFG);
    this.aimAt=ctx.time;
    this.aim={verdict:judgeDrop(impact,this.fire,this.fire.strength,WATER_DROP_CFG),throwM:impact.throwM};
    return this.aim;},
  cue(ctx){const p=ctx.plane;
    if(distH(p.pos,this.fire)>WATER_DROP_LOOK.farM)return 'Fly to the smoke.';
    if(p.onWater)return 'Take off and fly low over the fire.';
    const aim=this.aimNow(ctx);
    if(aim.verdict.out)return 'Release now!';
    return 'Fly low over the fire and release about '+Math.round(aim.throwM/10)*10+' m before it: the water carries that far.';},
  release(ctx){
    const release=this.releaseNow(ctx),p=ctx.plane;
    // plane: the aircraft as it released, for the drop replay's ghost of the pass (drop-replay-view.js)
    this.drop={release,impact:dropImpact(release,this.groundAt,WATER_DROP_CFG),t0:ctx.time,plane:{pos:p.pos.toArray(),vel:p.vel.toArray(),q:p.q.toArray()}};
    this.phase='scoop';this.tank=0;this.drops++;this.aim=null;
    ctx.action(null);},
  // The load in the air. Returns true when it landed and put the fire out (the task is over).
  followDrop(ctx){const d=this.drop,t=ctx.time-d.t0;
    if(t<0){this.takeBackDrop();return false;} // rewound to before the release: the water is back in the tank
    if(t<d.impact.t){this.drawFalling(d,t);return false;}
    this.drop=null;
    return this.land(ctx,d);},
  takeBackDrop(){this.drop=null;this.tank=1;this.phase='fly';this.drops--;},
  // The falling load: a cloud around the model's point, widening toward the wet patch it will make.
  drawFalling(d,t){
    const c=dropAt(d.release,t,WATER_DROP_CFG,this.at),grow=0.08+0.6*t/Math.max(d.impact.t,0.1);
    for(let i=0;i<WATER_DROP_LOOK.trailPerFrame;i++){
      const o=this.inPatch(d.impact,grow);
      spray.emit(c.x+o.x,c.y+(Math.random()-0.5)*6*grow*4,c.z+o.z,c.vx,c.vy,c.vz,2+grow*6,5+grow*10,0.7,0.93,0.96,1,0.5,WATER_DROP_CFG.gravityMs2,WATER_DROP_CFG.dragPerS);}},
  at:{x:0,y:0,z:0,vx:0,vy:0,vz:0},
  // A random point of the wet patch (scaled by `scale`), as an offset { x, z } from its middle.
  inPatch(impact,scale){
    const r=Math.sqrt(Math.random())*scale,a=Math.random()*Math.PI*2;
    const along=Math.cos(a)*r*WATER_DROP_CFG.footHalfLengthM,cross=Math.sin(a)*r*WATER_DROP_CFG.footHalfWidthM;
    this.offset.x=along*impact.trackX-cross*impact.trackZ;this.offset.z=along*impact.trackZ+cross*impact.trackX;
    return this.offset;},
  offset:{x:0,z:0},
  // The splash: over the whole wet patch, at the point the drop is scored at.
  drawSplash(impact){
    for(let i=0;i<WATER_DROP_LOOK.splashCount;i++){
      const o=this.inPatch(impact,1),x=impact.x+o.x,z=impact.z+o.z;
      spray.emit(x,this.groundAt(x,z)+0.5,z,(Math.random()-0.5)*5,2+Math.random()*7,(Math.random()-0.5)*5,3,11,1.6+Math.random()*1.4,0.93,0.96,1,0.6,9.8,0.5);}
    return {x:impact.x,y:impact.y,z:impact.z};},
  // The load reaches the ground: splash, verdict, feedback. Returns true when the fire is out (the task is over).
  // With Drop replay On the flight pauses first for the replay of this drop (drop-replay-view.js); its feedback
  // (the toast, or the result screen when the fire is out) comes when the replay ends.
  land(ctx,d){const f=this.fire,before=f.strength;
    const verdict=judgeDrop(d.impact,f,before,WATER_DROP_CFG);
    this.lastDrop={release:d.release,impact:d.impact,verdict,splash:this.drawSplash(d.impact)};
    f.strength=verdict.strength;
    SIM.ui.flash(verdict.hit?'ok':'miss');
    const feedback=()=>this.dropFeedback(ctx,verdict);
    const onEnd=()=>{if(activeTask===this)feedback();}; // a new task started meanwhile: nothing to say
    if(startDropReplay({release:d.release,impact:d.impact,verdict,fire:f,strengthBefore:before,plane:d.plane,onEnd}))return false;
    feedback();
    return verdict.out;},
  dropFeedback(ctx,verdict){
    if(!verdict.out){ctx.toast(verdict.text);return;}
    ctx.complete(this.drops===1?'Direct hit. The spot fire is out.':'The spot fire is out.',
      [['Miss distance',Math.round(verdict.miss.distM)+' m'],['Drops',String(this.drops)],['Time',fmtTime(ctx.time-(this.t0||0))]]);},
  end(ctx){this.drop=null;ctx.action(null);}});
