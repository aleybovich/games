'use strict';
/* js/core/task-runtime.js: Task runtime: the ctx object handed to tasks, starting, ending and finishing a task. */
/* ------------------------- task runtime / UI glue ---------------------- */
const ctx={
  get plane(){return planeView;},get time(){return taskTime;},rand:Math.random,
  world:{heightAt:terrainHeight,waveAt:(x,z)=>waveHeight(x,z,st.time),findWater:(x,z,a,b,c,r)=>findWater(x,z,a,b,c,r||ctx.rand),findShoreWater:(x,z,a,b,r)=>findShoreWater(x,z,a,b,r||ctx.rand),findLand:(x,z,a,b,c,d,r)=>findLand(x,z,a,b,c,d,r||ctx.rand),addBuoy,addDock,addRing,addFire,addFireDrop:createFireDrop,addGate,track},
  autopilot(fn){autopilot=fn||null;},
  coach(c){coachCmd=c||null;if(!c)$('coach').hidden=true;},
  placeAirborne(pos,hdg,speed){placeAirborne(pos,hdg,speed);},
  // at rest on the water at pos ({ x, z }), nose along hdg (radians), e.g. at a cabin's berth
  placeOnWater(pos,hdg){placeOnWater(pos,hdg);},
  // moves the power lever (0..1), e.g. to cruise power after placeAirborne; the pilot can move it again at once
  setThrottle(v){setThrottle(v);},
  // the flap notch (0, 1, 2) and the elevator trim (-1..1) of a flight put back where it was left; the pilot can change them at once
  setFlaps(n){st.flaps=clamp(Math.round(n)||0,0,2);st.flapPos=st.flaps;updateFlapsUI();},
  setTrim(v){trimState.position=clampTrimPosition(v);},
  objective(t,s,prog){showObjective(t,s,prog);},
  // where to fly: a point { x, y, z, kind? } (y 0: on the water; kind 'picked': the green mark) and an optional label, or null; the map and HUD show it (sim.map.setTarget)
  target(v,label){setTaskTarget(v,label);},
  action(label,fn){SIM.ui.action(label,fn,'task');},
  toast(m){showToast(m);},
  complete(text,stats){finishTask(true,text,stats);},
  // headline replaces the result title "Crashed" for failures that are not crashes
  fail(text,stats,headline){finishTask(false,text,stats||[],headline);}
};
// The task's navigation target is the 'task' target of sim.map (js/api/map-target.js); targetPos follows whatever
// target is shown (the task's or a feature's) for the HUD's bearing and 3D marker.
const TASK_TARGET={x:0,y:0,z:0,label:'',kind:''},SHOWN_TARGET=new Vec3();
function setTaskTarget(v,label){
  if(!v){SIM.map.clearTarget('task');return;}
  TASK_TARGET.x=v.x;TASK_TARGET.y=v.y||0;TASK_TARGET.z=v.z;TASK_TARGET.label=label||'';TASK_TARGET.kind=v.kind||'';
  SIM.map.setTarget(TASK_TARGET,'task');
}
SIM.on('map:target',t=>{targetPos=t?SHOWN_TARGET.set(t.x,t.y,t.z):null;});
const planeView={
  get pos(){return st.pos;},get vel(){return st.vel;},get onWater(){return st.onWater;},get airTime(){return st.airT;},get waterTime(){return st.waterT;},
  get ias(){return st.ias;},get kt(){return st.ias*1.944;},get altFt(){return Math.max(0,(st.pos.y-2.2)*3.281);},get groundSpeed(){return Math.hypot(st.vel.x,st.vel.z);},
  get throttle(){return st.throttle;},get flaps(){return st.flaps;},get heading(){return st.heading;},get lastTouch(){return st.lastTouch;},get crashed(){return st.crashed;},get bank(){return st.bank;},get pitch(){return st.pitch;},
  // added with the public API (units in docs/ARCHITECTURE.md)
  get q(){return st.q;},get angVel(){return st.w;},get vs(){return st.vel.y;},get g(){return st.g;},get alpha(){return st.alpha;},get beta(){return st.beta;},
  get stall(){return st.stall;},get rpm(){return st.rpm;},get flapPos(){return st.flapPos;},get time(){return st.time;},get wind(){return st.wind;},
  get massKg(){return st.mass;},get flying(){return st.flying;},get crashReason(){return st.crashReason;},
  get trim(){return trimState.position;} // elevator trim, -1 full nose-down .. 0 take-off .. +1 full nose-up
};
function showToast(m){SIM.ui.toast(m);}
// The task card (#obj, top centre; on an upright phone at the left): its words are written only when they change. A tap
// anywhere on it hides it until they change again (sim.ui.tapToClose).
const OBJ_SHOWN={t:null,s:null,closed:false};
function showObjective(t,s,prog){
  if(t!==OBJ_SHOWN.t||s!==OBJ_SHOWN.s){
    OBJ_SHOWN.t=t;OBJ_SHOWN.s=s;OBJ_SHOWN.closed=false;
    $('obj-t').textContent=t;$('obj-s').textContent=s;
  }
  $('obj').hidden=OBJ_SHOWN.closed;
  if(prog==null){$('obj-barw').hidden=true;}else{$('obj-barw').hidden=false;$('obj-bar').style.width=(clamp(prog,0,1)*100)+'%';}
}
function hideObjective(){OBJ_SHOWN.t=OBJ_SHOWN.s=null;OBJ_SHOWN.closed=false;$('obj').hidden=true;}
SIM.ui.tapToClose($('obj'),()=>{OBJ_SHOWN.closed=true;$('obj').hidden=true;});
function pressAction(){if(mode==='fly')SIM.ui.pressAction();}
$('b-act').addEventListener('click',pressAction);
// seed for the next task's ctx.rand; tests fix it through sim.debug.setTaskSeed, normally it is random
let taskSeed=null;
function startTask(id){
  endTask();clearTaskObjects();
  const def=TASKS.find(t=>t.id===id)||TASKS[0];
  if(!def.hidden){selectedTask=def.id;lsSet('ff.task',def.id);} // the lesson picked in the Lessons list; hidden tasks (the work game, the test flight) are not in it
  resetPlane(START.x,START.z,START.heading);
  // the seed of this start: ctx.rand runs on it, and features get it with task:start to derive their own repeatable series
  const seed=taskSeed!=null?taskSeed:(Math.random()*1e9)|0;
  ctx.rand=mulberry32(seed);
  activeTask=def;taskTime=0;SIM.map.clearTarget('task');ctx.action(null);hideObjective();
  try{def.start&&def.start(ctx);}catch(e){console.error(e);}
  SIM.emit('task:start',{id:def.id,task:def,seed});
  carryWithAirMass(); // this flight's wind was chosen on task:start: an aircraft placed in the air flies on in it
}
// While the crash screen is up the crashed task is still the active one, so "Rewind 30 s" can put the pilot back
// into it: { text, stats } of the crash, or null. The task fails only when it is ended from there (Fly again, Missions).
let crashResult=null;
function endTask(){
  const ended=activeTask;
  if(ended&&crashResult)SIM.emit('task:fail',{id:ended.id,task:ended,text:crashResult.text,stats:crashResult.stats});
  crashResult=null;
  if(activeTask&&activeTask.end){try{activeTask.end(ctx);}catch(e){console.error(e);}}activeTask=null;ctx.action(null);autopilot=null;coachCmd=null;$('coach').hidden=true;
  if(ended)SIM.emit('task:end',{id:ended.id,task:ended});
}
function finishTask(ok,text,stats,headline){
  if(!activeTask)return;const def=activeTask;
  SIM.emit(ok?'task:complete':'task:fail',{id:def.id,task:def,text,stats:stats||[]});
  endTask();
  showResult(ok,text,stats,def,headline);
}
// The crash screen: like a failed task's, but the task stays active behind it (see crashResult).
function crashTask(text,stats){
  if(!activeTask)return;
  crashResult={text,stats:stats||[]};
  showResult(false,text,stats,activeTask);
}
// Back from the crash screen into the flight (after a rewind): the crash no longer counts as the task's failure.
function withdrawCrashResult(){
  crashResult=null;
  $('result').hidden=true;$('hud').hidden=false;mode='fly';
}
function showResult(ok,text,stats,def,headline){
  mode='result';
  $('r-title').className='brand '+(ok?'ok':'bad');
  $('r-title').innerHTML='';const a=document.createTextNode(ok?'Lesson ':'');const s=document.createElement('span');s.textContent=ok?'complete':(headline||'Crashed');$('r-title').append(a,s);
  $('r-text').textContent=text;
  const box=$('r-stats');box.innerHTML='';(stats||[]).forEach(([k,v])=>{const d=document.createElement('div');const sm=document.createElement('small');sm.textContent=k;d.append(sm,document.createTextNode(v));box.append(d);});
  $('result').hidden=false;$('hud').hidden=true;
  $('r-retry').onclick=()=>{$('result').hidden=true;startTask(def.id);mode='fly';$('hud').hidden=false;};
  // after a crash, "Rewind 30 s" is the main way on and "Fly again" steps back
  const rewindOffered=!!crashResult&&canRewind();
  $('r-rewind').hidden=!rewindOffered;$('r-retry').className=rewindOffered?'btn':'go';
  // features add their notes (sim.ui.resultNote) now; the notes of the last result screen were cleared first
  SIM.emit('result:show',{id:def.id,ok:!!ok,crashed:!!crashResult,title:$('r-title').textContent,text});
}
$('r-menu').onclick=()=>{$('result').hidden=true;endTask();openMenu(false);};
