'use strict';
/* js/core/fire-drop.js: a spot fire and the water to put it out (sim.world.addFireDrop): scoop on the step, release
   over the fire. The work game's Water bomber job drives it (js/features/career/skill-view.js).
   The drop is flown by js/core/water-drop-model.js: where the load is at any moment, where it lands and how much
   of the fire it wets all come from that one model, so the water is drawn exactly where it is scored. Only water
   that lands on the fire counts; every drop tells the pilot where it went ("short by 120 m"). */
const WATER_DROP_CFG=defaultWaterDropConfig();
const WATER_DROP_LOOK={
  aimEveryS:0.2,     // how often the release cue is worked out again
  farM:600,          // farther from the fire than this: just "fly to the smoke"
  scoopMinMs:21,     // on the step at this ground speed or more (41 kt) the tank fills ...
  scoopS:7,          // ... in this long
};
/* createFireDrop({ x, z, strength, onDrop }) -> the fire and its tank:
   { fire: { x, y, z, strength }, tank (0..1), phase: 'scoop' | 'fly', drops, lastDrop, update(dt), cue(), release(),
     lastMissText(), dispose() }. strength: what is left of the fire (default 1, all of it). update(dt) runs every
   frame of the flight: skimming fills the tank, a released load falls and lands. onDrop({ verdict, drops, out })
   tells where each drop went, after its replay when Drop replay is On. The fire is a task object (it goes with the
   task). dispose() removes it and stops feedback from any drop still in the air. */
function createFireDrop(spec){
  const fd={fire:addFire(spec.x,spec.z),tank:0,drops:0,phase:'scoop',drop:null,lastDrop:null,aim:null,aimAt:-1,live:true,
    update(dt){if(fd.drop)followFireDrop(fd);if(fd.phase==='scoop')scoopFireWater(fd,dt);},
    cue(){return fireDropCue(fd);},
    release(){releaseFireDrop(fd);},
    lastMissText(){return fd.lastDrop?dropMissText(fd.lastDrop.verdict.miss,WATER_DROP_CFG):'';},
    dispose(){fd.live=false;fd.drop=null;disposeForestFire(fd.fire);}};
  fd.onDrop=spec.onDrop||null;
  if(spec.strength>=0&&spec.strength<1)fd.fire.strength=spec.strength;
  return fd;
}
// Skimming the water on the step fills the tank.
function scoopFireWater(fd,dt){const p=planeView;
  if(p.onWater&&p.groundSpeed>WATER_DROP_LOOK.scoopMinMs){fd.tank=Math.min(1,fd.tank+dt/WATER_DROP_LOOK.scoopS);
    if(Math.random()<0.7)spray.emit(p.pos.x,0.2,p.pos.z,(Math.random()-0.5)*3,2+Math.random()*2,(Math.random()-0.5)*3,0.6,2.5,0.8,0.95,0.97,1,0.5,9.8,1);}
  if(fd.tank>=1){fd.phase='fly';showToast('Tank full — 600 L aboard');}
}
// The load as it would leave the aircraft this instant, in the air the aircraft flies in.
function fireDropReleaseNow(){const p=planeView,air=p.wind;
  return dropRelease(p.pos,p.vel,air?air.x:0,air?air.z:0,WATER_DROP_CFG);}
function fireDropGroundAt(x,z){return Math.max(0,terrainHeight(x,z));}
// What a release now would do (worked out a few times a second): { verdict, throwM }.
function fireDropAimNow(fd){
  if(fd.aim&&taskTime>=fd.aimAt&&taskTime-fd.aimAt<WATER_DROP_LOOK.aimEveryS)return fd.aim;
  const impact=dropImpact(fireDropReleaseNow(),fireDropGroundAt,WATER_DROP_CFG);
  fd.aimAt=taskTime;
  fd.aim={verdict:judgeDrop(impact,fd.fire,fd.fire.strength,WATER_DROP_CFG),throwM:impact.throwM};
  return fd.aim;
}
// With a full tank: the words that say when a release now would land on the fire.
function fireDropCue(fd){const p=planeView;
  if(distH(p.pos,fd.fire)>WATER_DROP_LOOK.farM)return 'Fly to the smoke.';
  if(p.onWater)return 'Take off and fly low over the fire.';
  const aim=fireDropAimNow(fd);
  if(aim.verdict.out)return 'Release now!';
  return 'Fly low over the fire and release about '+Math.round(aim.throwM/10)*10+' m before it: the water carries that far.';
}
function releaseFireDrop(fd){
  if(fd.phase!=='fly'||fd.drop)return;
  const release=fireDropReleaseNow(),p=planeView;
  // plane: the aircraft as it released, for the drop replay's ghost of the pass (drop-replay-view.js)
  fd.drop={release,impact:dropImpact(release,fireDropGroundAt,WATER_DROP_CFG),t0:taskTime,plane:{pos:p.pos.toArray(),vel:p.vel.toArray(),q:p.q.toArray()}};
  fd.phase='scoop';fd.tank=0;fd.drops++;fd.aim=null;
}
// The load in the air, until it lands.
function followFireDrop(fd){const d=fd.drop,t=taskTime-d.t0;
  if(t<0){fd.drop=null;fd.tank=1;fd.phase='fly';fd.drops--;return;} // rewound to before the release: the water is back in the tank
  if(t<d.impact.t){drawFallingFireDrop(d,t);return;}
  fd.drop=null;
  landFireDrop(fd,d);
}
// The falling load, as it looks (water-cloud-view.js): a slug that breaks up into a cloud of rain and mist, every
// part of it on the drop model's own path and coming down on the wet patch that is scored.
function drawFallingFireDrop(d,t){
  if(!d.cloud){d.cloud=createWaterCloud(d.release,d.impact);d.cloudS=-WATER_CLOUD_CFG.flowS;}
  drawWaterCloud(d.cloud,d.cloudS,t,fireDropGroundAt);d.cloudS=t;
}
// The splash: the load drawn down to the moment it is scored, and the rest of it left to go on falling over the wet
// patch (water-cloud-view.js); returns the point the drop is scored at.
function drawFireDropSplash(d){
  if(!d.cloud){d.cloud=createWaterCloud(d.release,d.impact);d.cloudS=-WATER_CLOUD_CFG.flowS;}
  drawWaterCloud(d.cloud,d.cloudS,d.impact.t,fireDropGroundAt);
  letWaterCloudFall(d.cloud,d.impact.t,fireDropGroundAt);
  return {x:d.impact.x,y:d.impact.y,z:d.impact.z};
}
// The load reaches the ground: splash, verdict, feedback. With Drop replay On the flight pauses first for the replay
// of this drop (drop-replay-view.js); its feedback (onDrop) comes when the replay ends.
function landFireDrop(fd,d){const f=fd.fire,before=f.strength;
  const verdict=judgeDrop(d.impact,f,before,WATER_DROP_CFG);
  fd.lastDrop={release:d.release,impact:d.impact,verdict,splash:drawFireDropSplash(d)};
  f.strength=verdict.strength;
  SIM.ui.flash(verdict.hit?'ok':'miss');
  const feedback=()=>{if(fd.live&&fd.onDrop)fd.onDrop({verdict,drops:fd.drops,out:verdict.out});}; // the job ended meanwhile: nothing to say
  const replay=startDropReplay({release:d.release,impact:d.impact,verdict,fire:f,strengthBefore:before,plane:d.plane,onEnd:feedback});
  // what the water put out stays burnt for the rest of the flight (the replay shows it once its flames have died)
  burnScarFromDrop(f,d.impact,verdict,st.time,replay);
  if(!replay)feedback();
}
