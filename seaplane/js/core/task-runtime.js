'use strict';
/* js/core/task-runtime.js: Task runtime: the ctx object handed to tasks, starting, ending and finishing a task. */
/* ------------------------- task runtime / UI glue ---------------------- */
const ctx={
  get plane(){return planeView;},get time(){return taskTime;},rand:Math.random,
  world:{heightAt:terrainHeight,waveAt:(x,z)=>waveHeight(x,z,st.time),findWater:(x,z,a,b,c,r)=>findWater(x,z,a,b,c,r||ctx.rand),findShoreWater:(x,z,a,b,r)=>findShoreWater(x,z,a,b,r||ctx.rand),findLand:(x,z,a,b,c,d,r)=>findLand(x,z,a,b,c,d,r||ctx.rand),addBuoy,addDock,addRing,addFire,addGate,track},
  autopilot(fn){autopilot=fn||null;},
  coach(c){coachCmd=c||null;if(!c)$('coach').hidden=true;},
  placeAirborne(pos,hdg,speed){placeAirborne(pos,hdg,speed);},
  objective(t,s,prog){$('obj').hidden=false;$('obj-t').textContent=t;$('obj-s').textContent=s;if(prog==null){$('obj-barw').hidden=true;}else{$('obj-barw').hidden=false;$('obj-bar').style.width=(clamp(prog,0,1)*100)+'%';}},
  target(v){targetPos=v?v.clone?v.clone():new THREE.Vector3(v.x,v.y||0,v.z):null;},
  action(label,fn){const b=$('b-act');if(!label){b.hidden=true;actionFn=null;return;}b.hidden=false;$('b-act-l').textContent=label;actionFn=fn;},
  toast(m){showToast(m);},
  complete(text,stats){finishTask(true,text,stats);},
  fail(text){finishTask(false,text,[]);}
};
const planeView={
  get pos(){return st.pos;},get vel(){return st.vel;},get onWater(){return st.onWater;},get airTime(){return st.airT;},get waterTime(){return st.waterT;},
  get ias(){return st.ias;},get kt(){return st.ias*1.944;},get altFt(){return Math.max(0,(st.pos.y-2.2)*3.281);},get groundSpeed(){return Math.hypot(st.vel.x,st.vel.z);},
  get throttle(){return st.throttle;},get flaps(){return st.flaps;},get heading(){return st.heading;},get lastTouch(){return st.lastTouch;},get crashed(){return st.crashed;},get bank(){return st.bank;},get pitch(){return st.pitch;}
};
let toastT=null;function showToast(m){const t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),2600);}
function pressAction(){if(actionFn&&mode==='fly')actionFn();}
$('b-act').addEventListener('click',pressAction);
function startTask(id){
  endTask();clearTaskObjects();
  const def=TASKS.find(t=>t.id===id)||TASKS[0];selectedTask=def.id;lsSet('ff.task',def.id);
  resetPlane(START.x,START.z,START.heading);
  ctx.rand=mulberry32((Math.random()*1e9)|0);
  activeTask=def;taskTime=0;targetPos=null;ctx.action(null);$('obj').hidden=true;
  try{def.start&&def.start(ctx);}catch(e){console.error(e);}
}
function endTask(){if(activeTask&&activeTask.end){try{activeTask.end(ctx);}catch(e){console.error(e);}}activeTask=null;ctx.action(null);autopilot=null;coachCmd=null;$('coach').hidden=true;}
function finishTask(ok,text,stats){
  if(!activeTask)return;const def=activeTask;endTask();
  mode='result';
  $('r-title').className='brand '+(ok?'ok':'bad');
  $('r-title').innerHTML='';const a=document.createTextNode(ok?'Mission ':'');const s=document.createElement('span');s.textContent=ok?'complete':'Crashed';$('r-title').append(a,s);
  $('r-text').textContent=text;
  const box=$('r-stats');box.innerHTML='';(stats||[]).forEach(([k,v])=>{const d=document.createElement('div');const sm=document.createElement('small');sm.textContent=k;d.append(sm,document.createTextNode(v));box.append(d);});
  $('r-cont').hidden=!ok;$('result').hidden=false;$('hud').hidden=true;
  $('r-retry').onclick=()=>{$('result').hidden=true;startTask(def.id);mode='fly';$('hud').hidden=false;};
}
$('r-cont').onclick=()=>{$('result').hidden=true;mode='fly';$('hud').hidden=false;startFree(true);};
$('r-menu').onclick=()=>{$('result').hidden=true;openMenu(false);};
function startFree(keepPos){activeTask=TASKS.find(t=>t.id==='free');ctx.objective('Free flight','Fly anywhere. Menu → missions when you are ready.');targetPos=null;}
