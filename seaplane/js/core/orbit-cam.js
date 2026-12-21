'use strict';
/* js/core/orbit-cam.js: looking around the aircraft (DOM). The pilot drags on the 3D view and the camera swings around
   the aircraft; let go, it stays where it was put (a side view to fly with, if the pilot wants one). Only the Reset
   view button (#b-view-reset, shown while the view is turned) brings it back behind, eased. The maths and the
   gesture are pure (js/core/orbit-cam-model.js); js/core/camera.js applies ORBIT_CAM to the camera each drawn frame.
   What starts a drag (ARCHITECTURE 4.25):
   - the touch stick on screen: two fingers on the view (the stick zone included); a finger already flying the stick
     stays the stick's, and one the stick took a moment ago with no move yet is taken back for the orbit;
   - no stick on screen (tilt steering): one finger on the view;
   - a mouse: a left-button drag on the view.
   It turns the chase and wide cameras (there is no cabin view any more). What keeps the turn (ARCHITECTURE 4.25):
   the CAM button (it changes the distance only) and a reset of the flight (a task start, a retry, a placement). What
   does not: a new load of the page, which starts behind the aircraft (the turn is not saved with the session).
   Only the bare view (#gl, the canvas under the HUD) and the stick zone start one: the map, the throttle, the buttons
   and the other HUD controls keep their own touches. None of this changes the physics or the controls. */
const ORBIT_CAM_CFG=defaultOrbitCamConfig();
const ORBIT_CAM=createOrbitCam();
const ORBIT_GESTURE=createOrbitGesture(ORBIT_CAM_CFG);
// The canvas, the Reset view button, and whether the button shows (kept so the DOM is touched only on a change).
const ORBIT_VIEW={el:document.getElementById('gl'),resetBtn:document.getElementById('b-view-reset'),offered:false};

// Fingers it takes to drag: two while the touch stick is on screen (one finger there is the stick), else one.
function orbitPointersNeeded(e){return e.pointerType==='mouse'||zone.hidden?1:2;}

function applyOrbitGesture(o){
  // two fingers turn the view: the stick lets go of its finger and stays off until they have lifted
  if(o.type==='start'&&ORBIT_GESTURE.need===2){stick.off=true;if(stick.id!==null)releaseStick();}
  if(ORBIT_GESTURE.count===0)stick.off=false;
  if(o.type==='start')orbitCamGrab(ORBIT_CAM);
  if(o.type==='start'||o.type==='move'){if(o.dx||o.dy)orbitCamDrag(ORBIT_CAM,ORBIT_CAM_CFG,o.dx,o.dy);}
  else if(o.type==='release')orbitCamRelease(ORBIT_CAM);
  syncOrbitResetButton();
}

function onOrbitPointerDown(e){
  if(mode!=='fly')return;
  if(e.pointerType==='mouse'){
    if(e.button!==0)return;
    try{ORBIT_VIEW.el.setPointerCapture(e.pointerId);}catch(err){/* the pointer is already gone */}
  }
  const isStick=stick.id===e.pointerId; // the stick zone's own handler (input.js) ran first
  applyOrbitGesture(orbitGestureDown(ORBIT_GESTURE,e.pointerId,e.clientX,e.clientY,performance.now(),orbitPointersNeeded(e),isStick));
}
function onOrbitPointerMove(e){
  if(!orbitGesturePointerOf(ORBIT_GESTURE,e.pointerId))return;
  // a mouse moving with no button held: its up was missed (let go outside the window)
  if(e.pointerType==='mouse'&&e.buttons===0){applyOrbitGesture(orbitGestureUp(ORBIT_GESTURE,e.pointerId));return;}
  applyOrbitGesture(orbitGestureMove(ORBIT_GESTURE,e.pointerId,e.clientX,e.clientY));
}
function onOrbitPointerUp(e){applyOrbitGesture(orbitGestureUp(ORBIT_GESTURE,e.pointerId));}
// every finger is off the screen: nothing is down any more, even if iOS never sent a pointerup
function onOrbitTouchEnd(e){if(e.touches.length===0)applyOrbitGesture(orbitGestureReset(ORBIT_GESTURE));}

ORBIT_VIEW.el.addEventListener('pointerdown',onOrbitPointerDown);
zone.addEventListener('pointerdown',onOrbitPointerDown); // registered after the stick's own (input.js loads first)
addEventListener('pointermove',onOrbitPointerMove);
addEventListener('pointerup',onOrbitPointerUp);
addEventListener('pointercancel',onOrbitPointerUp);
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

/* ---- the Reset view button: the only thing that brings the view back behind the aircraft ---- */
// Shows the button while the view is turned (from the first move of a drag) and hides it once it is pressed.
function syncOrbitResetButton(){
  const on=orbitCamResetOffered(ORBIT_CAM);
  if(on===ORBIT_VIEW.offered)return;
  ORBIT_VIEW.offered=on;
  ORBIT_VIEW.resetBtn.hidden=!on;
}
// The button is its own element over the view: its touch reaches neither the view nor the stick zone, so it starts
// no orbit and moves no stick.
function resetOrbitView(){
  orbitCamEaseBack(ORBIT_CAM);
  syncOrbitResetButton();
}
ORBIT_VIEW.resetBtn.addEventListener('click',resetOrbitView);
/* A finger that taps the button while another is on the screen (the thumb flying the stick) gets no click from the
   browser: a tap is one finger's. Its touchend, on the button and with a finger still down, stands in for the click.
   The only finger on the screen is left to its click. */
// A finger that went down on the button lifted on it (one that slid off is not a tap).
function orbitResetTouchLifted(e){
  const btn=ORBIT_VIEW.resetBtn,r=btn.getBoundingClientRect();
  for(const t of e.changedTouches){
    if(btn.contains(t.target)&&orbitPointInBox(t.clientX,t.clientY,r.left,r.top,r.right,r.bottom))return true;
  }
  return false;
}
function onOrbitResetTouchEnd(e){
  if(e.touches.length===0||!orbitResetTouchLifted(e))return;
  if(e.cancelable)e.preventDefault(); // no late click on what moves into the button's place
  resetOrbitView();
}
ORBIT_VIEW.resetBtn.addEventListener('touchend',onOrbitResetTouchEnd,{passive:false});

// Once per drawn frame (camera.js), dt real seconds: the ease back after Reset view. Returns true while the view is
// turned. Nothing else moves the view: not the CAM button, not a reset of the flight.
function stepOrbitCam(dt){
  const turned=orbitCamStep(ORBIT_CAM,ORBIT_CAM_CFG,dt);
  syncOrbitResetButton();
  return turned;
}
