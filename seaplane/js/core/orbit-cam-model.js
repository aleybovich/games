'use strict';
/* js/core/orbit-cam-model.js: looking around the aircraft, pure logic (no DOM, no BABYLON, no sim; unit-tested in Node).
   The pilot drags on the 3D view (two fingers with the touch stick, one finger with tilt, the mouse on a desktop):
   the chase or wide camera swings around the aircraft, all the way round sideways (yaw), and up or down (pitch, a
   change of its elevation above the aircraft, kept between level and 80°: never under, never over the top).
   The drag moves the scene with the fingers ("grab the world"). Let go, the view stays where it was put, for as long
   as the pilot flies: no timer brings it back. Only the Reset view button does (orbitCamEaseBack): the view eases
   back behind the aircraft in resetS, the short way round; a new drag stops that ease where it is. Times are real
   seconds (drawn frames): the orbit is the pilot's eye, not the simulation.
   Also: the gesture tracker that turns pointers into those drags, and the geometry the chase camera applies.
   Wired by js/core/orbit-cam.js (input), applied by js/core/camera.js. Nothing here touches the physics or the controls. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultOrbitCamConfig(){
  return {
    yawPerPx:0.01,          // rad per CSS px dragged sideways: across a phone held upright (390 px) is about 220°
    pitchPerPx:0.006,       // rad per CSS px dragged up or down
    baseElevationRad:0.26,  // the chase and wide cameras' own elevation above the aircraft (about 15°)
    minElevationRad:-0.03,  // ... the orbit takes it down to about level (the water and terrain floor holds it above them)
    maxElevationRad:1.40,   // ... and up to 80°: looking down on the aircraft, never over the top
    resetS:0.5,             // the Reset view button: the view eases back in this long (real s, smoothstep)
    aimShareRad:0.6,        // turned this far (yaw or elevation), the camera aims at the aircraft itself rather
                            // than ahead of it, and no longer leans with its bank
    slopPx:6,               // a pointer that moved less than this (CSS px) is not a drag yet
  };
}

function orbitClamp(v,lo,hi){return v<lo?lo:v>hi?hi:v;}

// Angle wrapped to -PI..PI (one already there is returned as it is).
function orbitWrap(a){
  if(a>=-Math.PI&&a<=Math.PI)return a;
  const t=Math.PI*2;
  a=(a+Math.PI)%t;
  if(a<0)a+=t;
  return a-Math.PI;
}

function orbitEase(t){t=orbitClamp(t,0,1);return t*t*(3-2*t);}

// The point (x, y) is on the box (left, top, right, bottom; its edges count).
function orbitPointInBox(x,y,left,top,right,bottom){return x>=left&&x<=right&&y>=top&&y<=bottom;}

/* ---------------- the orbit: angles, clamps, the ease back ---------------- */

function createOrbitCam(){
  return {
    yaw:0,pitch:0,   // rad: the turn around the aircraft and the change of the camera's elevation
    held:false,      // a drag is on (fingers or mouse down)
    easing:false,    // Reset view was pressed: the view is on its way back behind the aircraft
    easeS:0,         // real seconds into that ease
    fromYaw:0,fromPitch:0, // where the ease started
  };
}

// The view is off the default (behind the aircraft).
function orbitCamActive(s){return s.yaw!==0||s.pitch!==0;}

// The Reset view button shows: the view is off the default and not already on its way back.
function orbitCamResetOffered(s){return orbitCamActive(s)&&!s.easing;}

// Keeps the elevation between about level and 80°. Yaw is free (all the way round).
function clampOrbitCam(s,cfg){
  s.pitch=orbitClamp(s.pitch,cfg.minElevationRad-cfg.baseElevationRad,cfg.maxElevationRad-cfg.baseElevationRad);
}

// A drag starts: the view stays where it is now (an ease back stops there).
function orbitCamGrab(s){s.held=true;s.easing=false;}

// The fingers moved by (dxPx, dyPx) CSS px. Dragging right turns the scene right: the camera goes round the other way
// (yaw falls). Dragging down raises the camera.
function orbitCamDrag(s,cfg,dxPx,dyPx){
  s.held=true;
  s.easing=false;
  s.yaw-=dxPx*cfg.yawPerPx;
  s.pitch+=dyPx*cfg.pitchPerPx;
  clampOrbitCam(s,cfg);
}

// The drag is over: the view stays where it was put (the same view, its yaw wrapped to -PI..PI).
function orbitCamRelease(s){
  s.held=false;
  s.yaw=orbitWrap(s.yaw);
}

// The Reset view button: the view starts to ease back behind the aircraft from where it is. The yaw is wrapped first,
// so it takes the short way round. Nothing to do when the view is already there or already on its way.
function orbitCamEaseBack(s){
  if(!orbitCamActive(s)||s.easing)return;
  s.yaw=orbitWrap(s.yaw);
  s.fromYaw=s.yaw;
  s.fromPitch=s.pitch;
  s.easeS=0;
  s.easing=true;
}

// Back behind the aircraft at once: the end of the ease back. A drag still on stays on, from there.
function orbitCamReset(s){
  s.yaw=s.pitch=0;
  s.fromYaw=s.fromPitch=0;
  s.easeS=0;
  s.easing=false;
}

// Once per drawn frame, dt real seconds: the ease back, when Reset view started one; with none the view stays where
// it is, however long. Returns true while the view is turned.
function orbitCamStep(s,cfg,dt){
  if(!orbitCamActive(s)){s.easing=false;return false;}
  if(!s.easing)return true;
  s.easeS+=dt;
  const t=s.easeS/cfg.resetS;
  if(t>=1){orbitCamReset(s);return false;}
  const k=1-orbitEase(t);
  s.yaw=s.fromYaw*k;
  s.pitch=s.fromPitch*k;
  return true;
}

/* ---------------- geometry ---------------- */

/** The camera's offset from the aircraft (ox, oy, oz world metres, y up) turned by the orbit: yaw about the vertical,
    pitch added to its elevation, its length kept. The elevation stays within minElevationRad..maxElevationRad, except
    that an offset already outside them is never pushed further out (so pitch 0 changes nothing). Fills out [x, y, z]. */
function orbitOffset(ox,oy,oz,yaw,pitch,cfg,out){
  const h=Math.hypot(ox,oz),len=Math.hypot(h,oy);
  if(len<1e-9){out[0]=ox;out[1]=oy;out[2]=oz;return out;}
  const el0=Math.atan2(oy,h);
  let el=el0+pitch;
  if(pitch<0)el=Math.max(el,Math.min(el0,cfg.minElevationRad));
  else if(pitch>0)el=Math.min(el,Math.max(el0,cfg.maxElevationRad));
  const az=(h>1e-9?Math.atan2(ox,oz):0)+yaw,ch=len*Math.cos(el);
  out[0]=ch*Math.sin(az);
  out[1]=len*Math.sin(el);
  out[2]=ch*Math.cos(az);
  return out;
}

/** How far the view is turned away from behind the aircraft, 0..1 (eased): the camera aims that share of the way from
    its chase aim point (ahead of the aircraft) to the aircraft, and leans with the bank by the rest. */
function orbitCamAmount(yaw,pitch,cfg){
  return orbitEase(Math.max(Math.abs(orbitWrap(yaw)),Math.abs(pitch))/cfg.aimShareRad);
}

/* ---------------- the gesture: pointers into drags ---------------- */
/* Pointers that went down on the 3D view (and on the stick zone) come here. need: how many it takes to drag, 1 (a
   mouse, or a finger when the stick is not on screen) or 2 (fingers while the stick is). Any two fingers make an
   orbit, a finger the stick took (isStick) too, however long it has flown it: out.claim then names it, and the
   caller takes it from the stick, which stays off until the orbit's fingers have lifted (owner: "when we start
   rotating the screen, simply disable stick until rotation stopped"). Every call returns the same output object: out.type is 'none' | 'start' (a drag
   begins: grab the view, then turn it by dx, dy) | 'move' (turn by dx, dy: the move of the fingers' midpoint, CSS
   px) | 'release' (the drag is over); out.claim is the stick's pointer to take from it, or -1. A third finger is
   ignored. When one of two fingers lifts the drag ends; the finger left behind waits (with need 1 it drags again
   once it moves past the slop, with need 2 a new second finger starts a new drag). */

function createOrbitPointer(){return {active:false,id:-1,x:0,y:0,x0:0,y0:0,downMs:0,stick:false};}

function createOrbitGesture(cfg){
  return {
    cfg:cfg||defaultOrbitCamConfig(),
    mode:'idle',     // idle | wait (pointers down, no drag yet) | orbit
    need:2,          // pointers it takes to drag, set by the first one down
    count:0,
    a:createOrbitPointer(),b:createOrbitPointer(),
    midX:0,midY:0,   // the dragging pointers' midpoint at the last event
    out:{type:'none',dx:0,dy:0,claim:-1},
  };
}

function orbitGestureOut(g,type){
  const o=g.out;
  o.type=type;o.dx=0;o.dy=0;o.claim=-1;
  return o;
}

function orbitGesturePointerOf(g,id){
  if(g.a.active&&g.a.id===id)return g.a;
  if(g.b.active&&g.b.id===id)return g.b;
  return null;
}

function startOrbitPointer(p,id,x,y,nowMs,isStick){
  p.active=true;p.id=id;p.x=p.x0=x;p.y=p.y0=y;p.downMs=nowMs;p.stick=!!isStick;
}

function orbitPointerMoved(p){return Math.hypot(p.x-p.x0,p.y-p.y0);}


// The midpoint of the pointers down (one or two) becomes the place the next move is measured from.
function rebaseOrbitMid(g){
  const a=g.a,b=g.b;
  if(a.active&&b.active){g.midX=(a.x+b.x)/2;g.midY=(a.y+b.y)/2;}
  else{const p=a.active?a:b;g.midX=p.x;g.midY=p.y;}
}

function dropOrbitPointer(g,p){
  p.active=false;
  g.count--;
  if(g.count<=0){g.count=0;g.mode='idle';}
}

/** A pointer went down on the view. need: 1 or 2 (see above); isStick: the stick took this pointer. */
function orbitGestureDown(g,id,x,y,nowMs,need,isStick){
  // a pointer already tracked goes down again: its up was missed, so what was tracked is over and this starts afresh
  const ended=!!orbitGesturePointerOf(g,id)&&orbitGestureReset(g).type==='release';
  if(g.count===0){
    startOrbitPointer(g.a,id,x,y,nowMs,isStick);
    g.b.active=false;
    g.count=1;g.need=need===1?1:2;g.mode='wait';
    return orbitGestureOut(g,ended?'release':'none');
  }
  if(g.count>=2)return orbitGestureOut(g,'none');
  const first=g.a.active?g.a:g.b,second=g.a.active?g.b:g.a;
  startOrbitPointer(second,id,x,y,nowMs,isStick);
  g.count=2;
  const wasOrbit=g.mode==='orbit';
  g.mode='orbit';
  rebaseOrbitMid(g);
  const o=orbitGestureOut(g,wasOrbit?'none':'start');
  o.claim=first.stick?first.id:second.stick?second.id:-1;
  first.stick=second.stick=false;
  return o;
}

/** A tracked pointer moved to (x, y). */
function orbitGestureMove(g,id,x,y){
  const p=orbitGesturePointerOf(g,id);
  if(!p)return orbitGestureOut(g,'none');
  p.x=x;p.y=y;
  if(g.mode==='orbit'){
    const mx=g.midX,my=g.midY;
    rebaseOrbitMid(g);
    const o=orbitGestureOut(g,'move');
    o.dx=g.midX-mx;o.dy=g.midY-my;
    return o;
  }
  if(g.mode!=='wait'||orbitPointerMoved(p)<=g.cfg.slopPx)return orbitGestureOut(g,'none');
  if(g.need!==1||g.count!==1)return orbitGestureOut(g,'none');
  g.mode='orbit';
  rebaseOrbitMid(g);
  const o=orbitGestureOut(g,'start');
  o.dx=x-p.x0;o.dy=y-p.y0;
  return o;
}

/** A tracked pointer went up or was cancelled. */
function orbitGestureUp(g,id){
  const p=orbitGesturePointerOf(g,id);
  if(!p)return orbitGestureOut(g,'none');
  const wasOrbit=g.mode==='orbit';
  dropOrbitPointer(g,p);
  if(g.count>0){
    // the finger left behind waits, measured from where it is now
    g.mode='wait';
    const q=g.a.active?g.a:g.b;
    q.x0=q.x;q.y0=q.y;q.stick=false;
  }
  return orbitGestureOut(g,wasOrbit?'release':'none');
}

/** Every pointer is gone (all fingers off the screen, though an up never came): ends what was tracked. */
function orbitGestureReset(g){
  const wasOrbit=g.mode==='orbit';
  g.a.active=g.b.active=false;
  g.count=0;g.mode='idle';
  return orbitGestureOut(g,wasOrbit?'release':'none');
}
