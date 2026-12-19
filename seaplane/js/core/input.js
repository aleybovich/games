'use strict';
/* js/core/input.js: Keyboard, tilt, touch stick and throttle input. */
/* ------------------------------- input -------------------------------- */
const keys={};
addEventListener('keydown',e=>{keys[e.code]=true;
  if((e.code==='KeyW'||e.code==='KeyS')&&!e.repeat)notePilotInput('throttle');
  if(e.code==='KeyF'&&!e.repeat)cycleFlaps();
  if(e.code==='KeyC'&&!e.repeat)cycleCam();
  if(e.code==='KeyM'&&!e.repeat)setMap(!MAP.on);
  if(e.code==='Minus')zoomMap(1);if(e.code==='Equal')zoomMap(-1);
  if((e.code==='Space')&&!e.repeat){e.preventDefault();pressAction();}
  if((e.code==='Escape'||e.code==='KeyP')&&!e.repeat){if(mode==='fly')openMenu(true);else if(mode==='menu'&&running)resume();}
  if(e.code.startsWith('Arrow'))e.preventDefault();});
addEventListener('keyup',e=>{keys[e.code]=false;});
const tilt={on:false,got:false,roll:0,pitch:0,zRoll:0,zPitch:null,raw:{r:0,p:0}};
function onOrient(e){if(e.beta==null||e.gamma==null)return;tilt.got=true;
  const b=e.beta*D2R,g=e.gamma*D2R;
  const ux=-Math.sin(g)*Math.cos(b),uy=Math.sin(b),uz=Math.cos(g)*Math.cos(b);
  const ang=((screen.orientation&&screen.orientation.angle)||window.orientation||0)*D2R;
  const sx=ux*Math.cos(ang)-uy*Math.sin(ang),sy=ux*Math.sin(ang)+uy*Math.cos(ang);
  const roll=Math.atan2(-sx,Math.hypot(sy,uz));const pitch=Math.atan2(uz,sy);
  tilt.raw.r=roll;tilt.raw.p=pitch;sampleTiltCentre(pitch);}
function calibrate(){tilt.zRoll=0;tilt.zPitch=tilt.raw.p;tiltCentre.active=false;}

/* Tilt centre: the angle the pilot holds the phone at counts as "nose neutral" (bank stays relative to true
   level, like a steering wheel). It is measured again whenever a flight starts or resumes, as the average over
   a short window that begins once the hand has settled, so the tap on the Start button does not set it. Until
   the window is over, tilt gives no pitch or roll input. */
const TILT_CENTRE={settleS:0.4,sampleS:0.6};
const tiltCentre={active:false,startMs:0,sumSin:0,sumCos:0,samples:0};
function recentreTilt(){
  if(!tilt.on)return;
  tilt.zPitch=null;
  tiltCentre.active=true;
  tiltCentre.startMs=performance.now();
  tiltCentre.sumSin=0;
  tiltCentre.sumCos=0;
  tiltCentre.samples=0;
}
function sampleTiltCentre(pitch){
  if(!tiltCentre.active)return;
  const ageS=(performance.now()-tiltCentre.startMs)/1000;
  if(ageS<TILT_CENTRE.settleS)return;
  tiltCentre.sumSin+=Math.sin(pitch);
  tiltCentre.sumCos+=Math.cos(pitch);
  tiltCentre.samples++;
  if(ageS>=TILT_CENTRE.settleS+TILT_CENTRE.sampleS)finishTiltCentre();
}
function finishTiltCentre(){
  tilt.zRoll=0;
  tilt.zPitch=Math.atan2(tiltCentre.sumSin,tiltCentre.sumCos); // mean angle, safe across the ±180° seam
  tiltCentre.active=false;
}
SIM.on('task:start',recentreTilt);
SIM.on('menu:close',recentreTilt);
async function enableTilt(){
  try{if(typeof DeviceOrientationEvent!=='undefined'&&typeof DeviceOrientationEvent.requestPermission==='function'){const r=await DeviceOrientationEvent.requestPermission();if(r!=='granted')return false;}}catch(e){return false;}
  addEventListener('deviceorientation',onOrient);
  await new Promise(r=>setTimeout(r,900));
  return tilt.got;
}
// touch stick
/* Which finger is the stick's, and when it shows and steers, is decided with the orbit camera's gesture (one finger on
   the zone is the stick, two fingers orbit: orbit-cam-model.js, "the stick's finger"; wired by orbit-cam.js). A finger
   that may still be half of an orbit shows nothing and steers nothing. stick: what readInput steers with (x right,
   y down = stick back, -1..1) and the pointer flying it (null: none). */
const stickEl=document.getElementById('stick'),knob=document.getElementById('stickknob'),zone=document.getElementById('stickzone');
const stick={id:null,x:0,y:0};
// Shows the stick as the gesture has it (s: stickFingerInput's output): where its finger went down, the knob where
// the finger is, within the throw.
function drawStick(s){
  if(!s.on){
    if(stick.id!==null)stickEl.hidden=true;
    stick.id=null;stick.x=stick.y=0;
    return;
  }
  if(stick.id!==s.id){
    const r=zone.getBoundingClientRect();
    stickEl.style.left=(s.x0-r.left)+'px';stickEl.style.top=(s.y0-r.top)+'px';stickEl.hidden=false;
  }
  stick.id=s.id;stick.x=s.x;stick.y=s.y;
  knob.style.transform=s.dx||s.dy?`translate(${s.dx}px,${s.dy}px)`:'';
}
// throttle
const thrEl=document.getElementById('thr'),thrKnob=document.getElementById('thrknob'),thrFill=document.getElementById('thrfill');
// Moves the power lever (0..1). While a mission holds it at idle (engineIdleHold) it stays at 0.
function setThrottle(v){st.throttle=engineIdleHold()?0:clamp(v,0,1);const pct=Math.round(st.throttle*100);
  thrKnob.style.bottom=`calc(6px + (100% - 12px) * ${st.throttle})`;thrFill.style.height=`calc((100% - 12px) * ${st.throttle})`;thrEl.setAttribute('aria-valuenow',pct);}

/* The power lever and an engine that stops and starts (ARCHITECTURE 4.5, sim.aircraft.engine.idleHold).
   - A mission that stops the engine on purpose (people climbing on or off the floats) sets idleHold to the words
     to show: the lever goes to idle and stays there until the hold ends, so the engine starts again at idle. The
     pilot pushing the lever up meanwhile gets those words as a toast, at most every ENGINE_LEVER.hintEveryS.
   - An engine the pilot switched off (engine.switchedOff: STOP, or Engine at start Off) holds the lever at idle the
     same way until START.
   - An engine that starts again while the aircraft sits on the water (fuel again, a hold released) starts at idle,
     whatever the lever was left at; one the pilot starts with the engine switch (idleStart) starts at idle anywhere. In the air the lever stays where it is. A reset, a placement or a rewind sets the
     lever itself (the engine may come back with it), so the next frame only takes note of the engine then. */
const ENGINE_LEVER={hintEveryS:4,switchedOffHint:'Engine off: press START (or I) before adding power'};
const engineLever={wasRunning:true,adopt:true,hintAtMs:-Infinity};
function engineIdleHold(){
  const engine=SIM.aircraft.engine;
  if(typeof engine.idleHold==='string'&&engine.idleHold)return engine.idleHold;
  return engine.switchedOff&&!engine.running?ENGINE_LEVER.switchedOffHint:null;
}
// Once per flying frame, before the physics: the lever follows the engine as described above.
function settleThrottleForEngine(){
  const running=!!SIM.aircraft.engine.running;
  const restarted=running&&!engineLever.wasRunning&&!engineLever.adopt;
  const pilotStart=!!SIM.aircraft.engine.idleStart; // the pilot's START: idle, in the air too
  engineLever.wasRunning=running;engineLever.adopt=false;SIM.aircraft.engine.idleStart=false;
  if(st.throttle>0&&(engineIdleHold()||pilotStart||(restarted&&st.onWater)))setThrottle(0);
}
// The lever was set together with the aircraft (reset, placement, rewind): the next frame takes the engine as it is.
function adoptEngineState(){engineLever.adopt=true;}
// The pilot moves the lever (touch, arrow keys, W/S): while it is held at idle, say why it does not move.
function pilotThrottle(v){
  const hold=engineIdleHold();
  if(hold&&v>st.throttle){
    const now=performance.now();
    if(now-engineLever.hintAtMs>ENGINE_LEVER.hintEveryS*1000){engineLever.hintAtMs=now;SIM.ui.toast(hold);}
  }
  setThrottle(v);
}
let thrId=null;
const thrSet=e=>{const r=thrEl.getBoundingClientRect();pilotThrottle(1-(e.clientY-r.top-6)/(r.height-12));};
thrEl.addEventListener('pointerdown',e=>{notePilotInput('throttle');thrId=e.pointerId;thrEl.setPointerCapture(e.pointerId);thrSet(e);});
thrEl.addEventListener('pointermove',e=>{if(e.pointerId===thrId)thrSet(e);});
thrEl.addEventListener('pointerup',e=>{if(e.pointerId===thrId)thrId=null;});
thrEl.addEventListener('keydown',e=>{if(e.code.startsWith('Arrow'))notePilotInput('throttle');if(e.code==='ArrowUp'||e.code==='ArrowRight'){pilotThrottle(st.throttle+0.05);e.preventDefault();}if(e.code==='ArrowDown'||e.code==='ArrowLeft'){pilotThrottle(st.throttle-0.05);e.preventDefault();}});

const userStick={pitch:0,roll:0};
// The pilot touching the controls while a task's autopilot flies: 'pilot:input' { control } tells the task, which may
// hand over (Landing school's Watch does). The stick, keys and tilt count once held past PILOT_TAKEOVER.input for
// holdS; the throttle and flaps on a touch. A listener that clears the autopilot gets this frame's input at once.
const PILOT_TAKEOVER={input:0.3,holdS:0.25};
let pilotHeldS=0;
function notePilotInput(control){if(autopilot&&mode==='fly')SIM.emit('pilot:input',{control});}
function watchPilotStick(dt){
  const moved=Math.abs(input.pitch)>PILOT_TAKEOVER.input||Math.abs(input.roll)>PILOT_TAKEOVER.input||input.yaw!==0;
  if(!moved||!autopilot){pilotHeldS=0;return;}
  const before=pilotHeldS;pilotHeldS+=dt;
  if(before<PILOT_TAKEOVER.holdS&&pilotHeldS>=PILOT_TAKEOVER.holdS)notePilotInput('stick');
}
// Scripted pilot for tests (sim.debug.setPilot): (dt, plane) -> command, applied after any task autopilot.
let debugPilot=null;
// A pilot command {pitch, roll, yaw, throttle, flaps} from a task autopilot or the debug pilot replaces the stick.
function applyPilotCommand(c){
  input.pitch=c.pitch;input.roll=c.roll;input.yaw=c.yaw||0;
  if(c.throttle!=null)setThrottle(c.throttle);
  if(c.flaps!=null&&c.flaps!==st.flaps){st.flaps=c.flaps;updateFlapsUI();}
}
function readInput(dt){
  let p=0,r=0,y=0;
  const k=c=>keys[c]?1:0;
  p+=k('ArrowDown')-k('ArrowUp');r+=k('ArrowRight')-k('ArrowLeft');y+=k('KeyD')-k('KeyA')+k('KeyE')-k('KeyQ');
  if(k('KeyW'))pilotThrottle(st.throttle+dt*0.9);if(k('KeyS'))pilotThrottle(st.throttle-dt*0.9);
  if(settings.control==='stick'||(!tilt.on&&isTouch)){p+=stick.y;r+=stick.x;}
  if(tilt.on&&tilt.zPitch!=null){
    const dz=(v,z)=>Math.abs(v)<z?0:v-Math.sign(v)*z;
    r+=clamp(dz(tilt.raw.r-tilt.zRoll,2.5*D2R)/(32*D2R),-1,1);
    p+=clamp(-dz(tilt.raw.p-tilt.zPitch,2.5*D2R)/(22*D2R),-1,1);
  }
  // gentle expo for fine control
  const ex=v=>{v=clamp(v,-1,1);return v*(0.45+0.55*v*v);};
  input.pitch=ex(p);input.roll=ex(r);input.yaw=clamp(y,-1,1);
  userStick.pitch=input.pitch;userStick.roll=input.roll;
  watchPilotStick(dt);
  if(autopilot)applyPilotCommand(autopilot(dt));
  if(debugPilot)applyPilotCommand(debugPilot(dt,planeView));
  settleThrottleForEngine();
  // the elevator trim (trim.js): Manual turns the wheel; Auto takes over a held pitch input
  input.pitch=trimPitchInput(input.pitch,dt,!!autopilot&&!debugPilot);
  const s=1-Math.exp(-dt*9);
  ctrl.pitch+=(input.pitch-ctrl.pitch)*s;ctrl.roll+=(input.roll-ctrl.roll)*s;ctrl.yaw+=(input.yaw-ctrl.yaw)*s;
}
