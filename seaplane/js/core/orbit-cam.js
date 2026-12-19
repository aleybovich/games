'use strict';
/* js/core/orbit-cam.js: looking around the aircraft (DOM). The pilot drags on the 3D view and the camera swings around
   the aircraft; let go, it stays a moment and glides back behind. The maths and the
   gesture are pure (js/core/orbit-cam-model.js); js/core/camera.js applies ORBIT_CAM to the camera each drawn frame.
   What starts a drag (ARCHITECTURE 4.25):
   - the touch stick on screen: two fingers on the view (the stick zone included). One finger on the zone is the
     stick, but it shows and steers only once it is the stick's for sure (down 300 ms with no second finger);
     until then a second finger makes both an orbit, before any of its input reaches the controls.
     Beside a stick that flies, one finger on the view drags it (steer and look around);
   - no stick on screen (tilt steering): one finger on the view;
   - a mouse: a left-button drag on the view.
   It turns the chase and wide cameras (there is no cabin view any more).
   Only the bare view (#gl, the canvas under the HUD) and the stick zone start one: the map, the throttle, the buttons
   and the other HUD controls keep their own touches. None of this changes the physics. */
const ORBIT_CAM_CFG=defaultOrbitCamConfig();
const ORBIT_CAM=createOrbitCam();
const ORBIT_GESTURE=createOrbitGesture(ORBIT_CAM_CFG);
const ORBIT_VIEW={el:document.getElementById('gl'),camMode:0}; // the canvas, and the view the orbit was made in

// Fingers it takes to drag: two while the touch stick is on screen (one finger there is the stick), else one.
function orbitPointersNeeded(e){return e.pointerType==='mouse'||zone.hidden?1:2;}

function applyOrbitGesture(o){
  syncOrbitView();
  if(o.type==='start')orbitCamGrab(ORBIT_CAM);
  if(o.type==='start'||o.type==='move'){if(o.dx||o.dy)orbitCamDrag(ORBIT_CAM,ORBIT_CAM_CFG,o.dx,o.dy);}
  else if(o.type==='release')orbitCamRelease(ORBIT_CAM);
  drawStick(orbitGestureStick(ORBIT_GESTURE)); // input.js: shown, moved or let go as the gesture decided
}

// A finger the stick holds pending goes live after claimMs with no second finger: show it then, whether or not it
// moves. Checked by a timer and on every drawn frame (stepOrbitCam), so a late or dropped timer never leaves it hidden.
function settleStickNow(){
  if(orbitGestureTick(ORBIT_GESTURE,performance.now()))drawStick(orbitGestureStick(ORBIT_GESTURE));
}
function settleStickLater(){
  if(!stickFingerPending(ORBIT_GESTURE.stick))return;
  setTimeout(settleStickNow,ORBIT_CAM_CFG.claimMs+1);
}

// Fingers the gesture follows (the stick's included). More than are on the screen means one's up was never sent
// (iOS can drop a pointerup): that finger would block the stick and wait for a partner for ever.
function orbitTrackedCount(g){
  const stickApart=g.stick.id>=0&&!orbitGesturePointerOf(g,g.stick.id)?1:0;
  return g.count+stickApart;
}
const ORBIT_LAST_DOWN={id:-1,x:0,y:0,ms:-1e9,need:2,inZone:false};
// A finger lands (touchstart, before or after its pointerdown): if the gesture follows more fingers than are on the
// screen, drop what it follows and start again from this finger's own pointerdown, if that came first.
function onOrbitTouchStart(e){
  if(orbitTrackedCount(ORBIT_GESTURE)<=e.touches.length)return;
  const d=ORBIT_LAST_DOWN;
  const replay=performance.now()-d.ms<100&&orbitGestureTracks(ORBIT_GESTURE,d.id);
  applyOrbitGesture(orbitGestureReset(ORBIT_GESTURE));
  if(!replay)return;
  applyOrbitGesture(orbitGestureDown(ORBIT_GESTURE,d.id,d.x,d.y,d.ms,d.need,d.inZone));
  settleStickLater();
}

function onOrbitPointerDown(e){
  if(mode!=='fly')return;
  const inZone=e.currentTarget===zone;
  const mouse=e.pointerType==='mouse';
  if(mouse&&!inZone&&e.button!==0)return;
  try{if(inZone||mouse)e.currentTarget.setPointerCapture(e.pointerId);}catch(err){/* the pointer is already gone */}
  const d=ORBIT_LAST_DOWN;
  d.id=e.pointerId;d.x=e.clientX;d.y=e.clientY;d.ms=performance.now();d.need=orbitPointersNeeded(e);d.inZone=inZone;
  applyOrbitGesture(orbitGestureDown(ORBIT_GESTURE,d.id,d.x,d.y,d.ms,d.need,inZone));
  settleStickLater();
}
function onOrbitPointerMove(e){
  if(!orbitGestureTracks(ORBIT_GESTURE,e.pointerId))return;
  // a mouse moving with no button held: its up was missed (let go outside the window)
  if(e.pointerType==='mouse'&&e.buttons===0){applyOrbitGesture(orbitGestureUp(ORBIT_GESTURE,e.pointerId));return;}
  applyOrbitGesture(orbitGestureMove(ORBIT_GESTURE,e.pointerId,e.clientX,e.clientY,performance.now()));
}
function onOrbitPointerUp(e){
  if(orbitGestureTracks(ORBIT_GESTURE,e.pointerId))applyOrbitGesture(orbitGestureUp(ORBIT_GESTURE,e.pointerId));
}
// every finger is off the screen: nothing is down any more, even if iOS never sent a pointerup (the stick neither)
function onOrbitTouchEnd(e){if(e.touches.length===0)applyOrbitGesture(orbitGestureReset(ORBIT_GESTURE));}

ORBIT_VIEW.el.addEventListener('pointerdown',onOrbitPointerDown);
zone.addEventListener('pointerdown',onOrbitPointerDown); // the touch stick's fingers too
addEventListener('pointermove',onOrbitPointerMove);
addEventListener('pointerup',onOrbitPointerUp);
addEventListener('pointercancel',onOrbitPointerUp);
addEventListener('touchstart',onOrbitTouchStart,{passive:true});
addEventListener('touchend',onOrbitTouchEnd);
addEventListener('touchcancel',onOrbitTouchEnd);

// iOS Safari: no page scroll, pinch-zoom or double-tap zoom from touches on the view or the stick zone (pointer
// events still flow). Nothing there needs a click.
const cancelTouch=e=>{if(e.cancelable)e.preventDefault();}; // Chrome makes them uncancelable under touch-action: none
for(const el of [ORBIT_VIEW.el,zone]){
  el.style.touchAction='none';
  el.addEventListener('touchstart',cancelTouch,{passive:false});
  el.addEventListener('touchmove',cancelTouch,{passive:false});
  for(const type of ['gesturestart','gesturechange','gestureend'])el.addEventListener(type,e=>e.preventDefault());
}

// Another view (the CAM button: chase or wide, or a saved session) starts from behind the aircraft.
function syncOrbitView(){if(ORBIT_VIEW.camMode!==camMode){ORBIT_VIEW.camMode=camMode;orbitCamReset(ORBIT_CAM);}}
// Once per drawn frame (camera.js), dt real seconds: the hold and the glide back. Returns true while the view is turned.
function stepOrbitCam(dt){
  syncOrbitView();
  settleStickNow();
  return orbitCamStep(ORBIT_CAM,ORBIT_CAM_CFG,dt);
}
SIM.on('reset',()=>orbitCamReset(ORBIT_CAM)); // the aircraft was put somewhere: the camera starts behind it
