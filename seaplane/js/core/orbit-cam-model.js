'use strict';
/* js/core/orbit-cam-model.js: looking around the aircraft, pure logic (no DOM, no THREE, no sim; unit-tested in Node).
   The pilot drags on the 3D view (two fingers with the touch stick, one finger with tilt, the mouse on a desktop):
   - outside (Chase, Wide): the camera swings around the aircraft, all the way round sideways (yaw), and up or down
     (pitch, a change of its elevation above the aircraft, kept between level and 80°: never under, never over the top);
   - in the cabin: the pilot's head turns left, right, up and down, within a head's reach.
   The drag moves the scene with the fingers ("grab the world"). Let go, the view stays where it was put for holdS,
   then glides back behind the aircraft (straight ahead in the cabin) in returnS, eased; a new drag stops the glide
   where it is. Times are real seconds (drawn frames): the orbit is the pilot's eye, not the simulation.
   Also: the gesture tracker that turns pointers into those drags, and the geometry the chase camera applies.
   Wired by js/core/orbit-cam.js (input), applied by js/core/camera.js. Nothing here touches the physics or the controls. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultOrbitCamConfig(){
  return {
    yawPerPx:0.01,          // rad per CSS px dragged sideways: across a phone held upright (390 px) is about 220°
    pitchPerPx:0.006,       // rad per CSS px dragged up or down
    baseElevationRad:0.26,  // outside: the chase and wide cameras' own elevation above the aircraft (about 15°)
    minElevationRad:-0.03,  // ... the orbit takes it down to about level (the water and terrain floor holds it above them)
    maxElevationRad:1.40,   // ... and up to 80°: looking down on the aircraft, never over the top
    headYawMaxRad:2.4,      // cabin: the head turns up to 137° left or right
    headPitchMinRad:-0.9,   // ... looks down up to 52°
    headPitchMaxRad:1.0,    // ... and up up to 57°
    holdS:3,                // let go: the view stays this long (real s) ...
    returnS:0.6,            // ... then glides back in this long, eased (smoothstep)
    aimShareRad:0.6,        // outside: turned this far (yaw or elevation), the camera aims at the aircraft itself rather
                            // than ahead of it, and no longer leans with its bank
    slopPx:6,               // a pointer that moved less than this (CSS px) is not a drag yet
    claimMs:250,            // a second finger this soon after one the stick took (still within the slop) makes both an orbit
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
    yaw:0,pitch:0,   // rad: outside, the turn around the aircraft and the elevation change; in the cabin, the head
    held:false,      // a drag is on (fingers or mouse down): no glide
    idleS:0,         // real seconds since it was let go
    fromYaw:0,fromPitch:0, // where it was let go: the glide starts there
  };
}

function orbitCamActive(s){return s.yaw!==0||s.pitch!==0;}

// Keeps yaw and pitch within what the view allows. Outside, yaw is free (all the way round).
function clampOrbitCam(s,cfg,cabin){
  if(cabin){
    s.yaw=orbitClamp(s.yaw,-cfg.headYawMaxRad,cfg.headYawMaxRad);
    s.pitch=orbitClamp(s.pitch,cfg.headPitchMinRad,cfg.headPitchMaxRad);
    return;
  }
  s.pitch=orbitClamp(s.pitch,cfg.minElevationRad-cfg.baseElevationRad,cfg.maxElevationRad-cfg.baseElevationRad);
}

// A drag starts: the view stays where it is now (a glide back stops there).
function orbitCamGrab(s){s.held=true;}

// The fingers moved by (dxPx, dyPx) CSS px. Dragging right turns the scene right: outside, the camera goes round the
// other way (yaw falls); in the cabin, the head turns left (yaw rises). Dragging down raises the camera outside and
// tips the head up in the cabin.
function orbitCamDrag(s,cfg,dxPx,dyPx,cabin){
  s.held=true;
  s.yaw+=(cabin?1:-1)*dxPx*cfg.yawPerPx;
  s.pitch+=dyPx*cfg.pitchPerPx;
  clampOrbitCam(s,cfg,cabin);
}

// The drag is over: the view stays put for holdS, then glides back. Outside, the yaw is wrapped first, so the glide
// takes the short way round.
function orbitCamRelease(s,cabin){
  s.held=false;
  s.idleS=0;
  if(!cabin)s.yaw=orbitWrap(s.yaw);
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

/* ---------------- geometry (outside views) ---------------- */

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
   mouse, or a finger when the stick is not on screen) or 2 (fingers while the stick is). A finger the stick took
   (isStick) may become half of a two-finger orbit only while fresh: down less than claimMs ago and still within the
   slop; out.claim then names it, and the caller hands it back from the stick. Otherwise a finger on the stick stays
   the stick's and is never counted. Every call returns the same output object: out.type is 'none' | 'start' (a drag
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

// A finger the stick took may still be claimed for an orbit: just down and not moved.
function orbitStickFresh(g,p,nowMs){
  return nowMs-p.downMs<=g.cfg.claimMs&&orbitPointerMoved(p)<=g.cfg.slopPx;
}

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
  if(first.stick&&!orbitStickFresh(g,first,nowMs)){
    // the stick's finger is flying the aircraft: it stays the stick's, and this one waits for a partner
    startOrbitPointer(first,id,x,y,nowMs,isStick);
    return orbitGestureOut(g,'none');
  }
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
  if(p.stick){dropOrbitPointer(g,p);return orbitGestureOut(g,'none');} // a real stick input: not an orbit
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
