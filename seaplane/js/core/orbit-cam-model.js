'use strict';
/* js/core/orbit-cam-model.js: looking around the aircraft, pure logic (no DOM, no THREE, no sim; unit-tested in Node).
   The pilot drags on the 3D view (two fingers with the touch stick, one finger with tilt, the mouse on a desktop):
   the chase or wide camera swings around the aircraft, all the way round sideways (yaw), and up or down (pitch, a
   change of its elevation above the aircraft, kept between level and 80°: never under, never over the top).
   The drag moves the scene with the fingers ("grab the world"). Let go, the view stays where it was put for holdS,
   then glides back behind the aircraft in returnS, eased; a new drag stops the glide
   where it is. Times are real seconds (drawn frames): the orbit is the pilot's eye, not the simulation.
   Also: the gesture tracker that turns pointers into those drags (and decides which finger is the touch stick's),
   and the geometry the chase camera applies.
   Wired by js/core/orbit-cam.js (input), applied by js/core/camera.js. Nothing here touches the physics; the touch
   stick (input.js) reads its input from here. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultOrbitCamConfig(){
  return {
    yawPerPx:0.01,          // rad per CSS px dragged sideways: across a phone held upright (390 px) is about 220°
    pitchPerPx:0.006,       // rad per CSS px dragged up or down
    baseElevationRad:0.26,  // the chase and wide cameras' own elevation above the aircraft (about 15°)
    minElevationRad:-0.03,  // ... the orbit takes it down to about level (the water and terrain floor holds it above them)
    maxElevationRad:1.40,   // ... and up to 80°: looking down on the aircraft, never over the top
    holdS:3,                // let go: the view stays this long (real s) ...
    returnS:0.6,            // ... then glides back in this long, eased (smoothstep)
    aimShareRad:0.6,        // turned this far (yaw or elevation), the camera aims at the aircraft itself rather
                            // than ahead of it, and no longer leans with its bank
    slopPx:6,               // a pointer that moved less than this (CSS px) is not a drag yet
    // The touch stick's finger (see "the stick's finger" below): it shows and steers only once it is the stick's
    // for sure, and until then a second finger makes both an orbit.
    claimMs:300,            // ... a finger down this long with no second finger is the stick's (two-finger
                            //     gestures land 20 to 200 ms apart)
    stickIntentPx:22,       // ... so is one that moved further than this from where it went down (40 % of the throw:
                            //     a deliberate stick input, past the 5 to 20 px a finger jitters as it lands)
    stickRadiusPx:55,       // the stick's throw: a finger this far from where it went down is full deflection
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

/* ---------------- the orbit: angles, clamps, the glide back ---------------- */

function createOrbitCam(){
  return {
    yaw:0,pitch:0,   // rad: the turn around the aircraft and the change of the camera's elevation
    held:false,      // a drag is on (fingers or mouse down): no glide
    idleS:0,         // real seconds since it was let go
    fromYaw:0,fromPitch:0, // where it was let go: the glide starts there
  };
}

function orbitCamActive(s){return s.yaw!==0||s.pitch!==0;}

// Keeps the elevation between about level and 80°. Yaw is free (all the way round).
function clampOrbitCam(s,cfg){
  s.pitch=orbitClamp(s.pitch,cfg.minElevationRad-cfg.baseElevationRad,cfg.maxElevationRad-cfg.baseElevationRad);
}

// A drag starts: the view stays where it is now (a glide back stops there).
function orbitCamGrab(s){s.held=true;}

// The fingers moved by (dxPx, dyPx) CSS px. Dragging right turns the scene right: the camera goes round the other way
// (yaw falls). Dragging down raises the camera.
function orbitCamDrag(s,cfg,dxPx,dyPx){
  s.held=true;
  s.yaw-=dxPx*cfg.yawPerPx;
  s.pitch+=dyPx*cfg.pitchPerPx;
  clampOrbitCam(s,cfg);
}

// The drag is over: the view stays put for holdS, then glides back. The yaw is wrapped first, so the glide takes the
// short way round.
function orbitCamRelease(s){
  s.held=false;
  s.idleS=0;
  s.yaw=orbitWrap(s.yaw);
  s.fromYaw=s.yaw;
  s.fromPitch=s.pitch;
}

// Back behind the aircraft at once (another view, a reset). A drag still on stays on, from there.
function orbitCamReset(s){
  s.yaw=s.pitch=0;
  s.fromYaw=s.fromPitch=0;
  s.idleS=0;
}

// Once per drawn frame, dt real seconds: the hold, then the glide back. Returns true while the view is turned.
function orbitCamStep(s,cfg,dt){
  if(!orbitCamActive(s))return false;
  if(s.held)return true;
  s.idleS+=dt;
  const t=(s.idleS-cfg.holdS)/cfg.returnS;
  if(t<=0)return true;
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

/* ---------------- the stick's finger ---------------- */
/* A finger on the stick zone is the touch stick's, but not at once: two fingers meant to orbit land 20 to 200 ms
   apart, jittering 5 to 20 px as they land, and either may land on the zone. So a finger the stick takes is first
   *pending*: the stick is not shown and gives no input, and a second finger landing now makes both an orbit (the
   stick lets go of it; not one frame of its input has reached the controls). It becomes *live*, the stick shown where
   it went down and steering from there with all of its move so far, once it moves further than stickIntentPx (a
   deliberate stick input: the first input comes when the finger crosses it, 55 to 75 ms into a brisk move) or once it
   has been down claimMs with no second finger. A live finger is the stick's until it lifts: no orbit takes it. A
   mouse on the zone (nothing can join it) and a finger landing beside a one-finger look are live at once. */

function createStickFinger(){return {id:-1,x0:0,y0:0,x:0,y:0,downMs:0,far:0,live:false};}

function takeStickFinger(s,id,x,y,nowMs,live){
  s.id=id;s.x=s.x0=x;s.y=s.y0=y;s.downMs=nowMs;s.far=0;s.live=!!live;
}
function freeStickFinger(s){s.id=-1;s.live=false;}
function moveStickFinger(s,x,y){
  s.x=x;s.y=y;
  s.far=Math.max(s.far,Math.hypot(x-s.x0,y-s.y0)); // the furthest it went: a jitter there and back still counts
}

/** The stick has a finger that may still become half of an orbit. */
function stickFingerPending(s){return s.id>=0&&!s.live;}

/** A pending finger that has moved past stickIntentPx, or has been down claimMs, goes live. True when it just did. */
function settleStickFinger(s,cfg,nowMs){
  if(!stickFingerPending(s))return false;
  if(s.far<=cfg.stickIntentPx&&nowMs-s.downMs<cfg.claimMs)return false;
  s.live=true;
  return true;
}

/** What the stick shows and steers with, in out { on, id, x0, y0 (where it went down), dx, dy (the knob, CSS px,
    within the throw), x, y (-1..1: right, and down = stick back) }: all zero unless live. */
function stickFingerInput(s,cfg,out){
  out.on=s.live;out.id=s.live?s.id:-1;out.x0=s.x0;out.y0=s.y0;
  if(!s.live){out.dx=out.dy=out.x=out.y=0;return out;}
  const R=cfg.stickRadiusPx;
  let dx=s.x-s.x0,dy=s.y-s.y0;
  const l=Math.hypot(dx,dy);
  if(l>R){dx*=R/l;dy*=R/l;}
  out.dx=dx;out.dy=dy;out.x=dx/R;out.y=dy/R;
  return out;
}

/* ---------------- the gesture: pointers into drags ---------------- */
/* Pointers that went down on the 3D view and on the stick zone (inZone) come here. need: how many it takes to drag,
   1 (a mouse, or a finger when the stick is not on screen) or 2 (fingers while the stick is). Every call returns the
   same output object: out.type is 'none' | 'start' (a drag begins: grab the view, then turn it by dx, dy) | 'move'
   (turn by dx, dy: the move of the fingers' midpoint, CSS px) | 'release' (the drag is over); out.claim is a finger
   the stick had pending and an orbit took, or -1. The stick's own state is g.stick (orbitGestureStick reads it).
   With the stick on screen:
   - a finger on the zone with nothing else down is the stick's, pending (above); a second finger anywhere while it
     is pending makes both an orbit;
   - a finger on the view waits for a partner; a second one anywhere makes both an orbit (the stick does not take it);
   - beside a live stick one finger is enough: it drags the view once past the slop (steer and look around), and a
     second finger joins it (their midpoint drags);
   - a third finger is ignored, by the stick too;
   - when one of two fingers lifts the drag ends; the finger left behind waits for a new partner and is never the
     stick's (it was not, or the orbit took it), until it lifts. */

function createOrbitPointer(){return {active:false,id:-1,x:0,y:0,x0:0,y0:0};}

function createOrbitGesture(cfg){
  return {
    cfg:cfg||defaultOrbitCamConfig(),
    mode:'idle',     // idle | wait (pointers down, no drag yet) | orbit
    need:2,          // pointers it takes to drag, set by the first one down
    count:0,
    a:createOrbitPointer(),b:createOrbitPointer(),
    midX:0,midY:0,   // the dragging pointers' midpoint at the last event
    stick:createStickFinger(),
    out:{type:'none',dx:0,dy:0,claim:-1},
    stickOut:{on:false,id:-1,x0:0,y0:0,dx:0,dy:0,x:0,y:0},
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

/** The gesture or the stick follows this pointer. */
function orbitGestureTracks(g,id){return g.stick.id===id||!!orbitGesturePointerOf(g,id);}

/** The stick as it is now (stickFingerInput's output, reused). */
function orbitGestureStick(g){return stickFingerInput(g.stick,g.cfg,g.stickOut);}

function startOrbitPointer(p,id,x,y){
  p.active=true;p.id=id;p.x=p.x0=x;p.y=p.y0=y;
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

// The stick's pending finger went live (moved past the intent, or down long enough): it is no longer the gesture's.
function settleOrbitStick(g,nowMs){
  if(!settleStickFinger(g.stick,g.cfg,nowMs))return false;
  const p=orbitGesturePointerOf(g,g.stick.id);
  if(p)dropOrbitPointer(g,p);
  return true;
}

/** Real time passing (nowMs): a pending stick finger down claimMs goes live. True when the stick changed. */
function orbitGestureTick(g,nowMs){return settleOrbitStick(g,nowMs);}

// Does the stick take a finger that went down on its zone? Only while free, and only when no finger on the view
// waits for a partner (a one-finger look beside the stick waits for none). Live at once when nothing can claim it.
function takeZoneFinger(g,id,x,y,nowMs,need){
  if(g.stick.id>=0||(g.count>0&&g.need!==1))return false;
  takeStickFinger(g.stick,id,x,y,nowMs,need===1||g.count>0);
  return true;
}

/** A pointer went down on the view, or on the stick zone (inZone). need: 1 or 2 (see above). */
function orbitGestureDown(g,id,x,y,nowMs,need,inZone){
  // a pointer already tracked goes down again: its up was missed, so what was tracked is over and this starts afresh
  const ended=orbitGestureTracks(g,id)&&orbitGestureReset(g).type==='release';
  settleOrbitStick(g,nowMs);
  if(g.count>=2)return orbitGestureOut(g,ended?'release':'none'); // a third finger: nobody's
  if(inZone&&takeZoneFinger(g,id,x,y,nowMs,need)&&g.stick.live)return orbitGestureOut(g,ended?'release':'none');
  if(g.count===0){
    startOrbitPointer(g.a,id,x,y);
    g.b.active=false;
    g.count=1;g.mode='wait';
    g.need=need===1||g.stick.live?1:2; // beside a live stick one finger looks around
    return orbitGestureOut(g,ended?'release':'none');
  }
  const first=g.a.active?g.a:g.b,second=g.a.active?g.b:g.a;
  startOrbitPointer(second,id,x,y);
  g.count=2;
  const wasOrbit=g.mode==='orbit';
  g.mode='orbit';
  rebaseOrbitMid(g);
  const o=orbitGestureOut(g,wasOrbit?'none':'start');
  if(g.stick.id===first.id){o.claim=first.id;freeStickFinger(g.stick);} // pending: the orbit's now, no input given
  return o;
}

/** A pointer moved to (x, y) at nowMs. */
function orbitGestureMove(g,id,x,y,nowMs){
  if(g.stick.id===id){
    moveStickFinger(g.stick,x,y);
    settleOrbitStick(g,nowMs);
    if(g.stick.live)return orbitGestureOut(g,'none');
  }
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
  if(g.mode!=='wait'||g.need!==1||g.count!==1||orbitPointerMoved(p)<=g.cfg.slopPx)return orbitGestureOut(g,'none');
  g.mode='orbit';
  rebaseOrbitMid(g);
  const o=orbitGestureOut(g,'start');
  o.dx=x-p.x0;o.dy=y-p.y0;
  return o;
}

/** A pointer went up or was cancelled. */
function orbitGestureUp(g,id){
  if(g.stick.id===id)freeStickFinger(g.stick);
  const p=orbitGesturePointerOf(g,id);
  if(!p)return orbitGestureOut(g,'none');
  const wasOrbit=g.mode==='orbit';
  dropOrbitPointer(g,p);
  if(g.count>0){
    // the finger left behind waits, measured from where it is now
    g.mode='wait';
    const q=g.a.active?g.a:g.b;
    q.x0=q.x;q.y0=q.y;
  }
  return orbitGestureOut(g,wasOrbit?'release':'none');
}

/** Every pointer is gone (all fingers off the screen, though an up never came): ends what was tracked, the stick too. */
function orbitGestureReset(g){
  const wasOrbit=g.mode==='orbit';
  g.a.active=g.b.active=false;
  g.count=0;g.mode='idle';
  freeStickFinger(g.stick);
  return orbitGestureOut(g,wasOrbit?'release':'none');
}
