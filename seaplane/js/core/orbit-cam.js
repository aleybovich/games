'use strict';
/* js/core/orbit-cam.js: looking around the aircraft (DOM). The pilot drags on the 3D view and the camera swings around
   the aircraft; let go, it stays a moment and glides back behind. The maths and the
   gesture are pure (js/core/orbit-cam-model.js); js/core/camera.js applies ORBIT_CAM to the camera each drawn frame.
   What starts a drag (ARCHITECTURE 4.25):
   - the touch stick on screen: two fingers on the view (the stick zone included); a finger already flying the stick
     stays the stick's, and one the stick took a moment ago with no move yet is taken back for the orbit;
   - no stick on screen (tilt steering): one finger on the view;
   - a mouse: a left-button drag on the view.
   It turns the chase and wide cameras (there is no cabin view any more).
   Only the bare view (#gl, the canvas under the HUD) and the stick zone start one: the map, the throttle, the buttons
   and the other HUD controls keep their own touches. None of this changes the physics or the controls. */
const ORBIT_CAM_CFG=defaultOrbitCamConfig();
const ORBIT_CAM=createOrbitCam();
const ORBIT_GESTURE=createOrbitGesture(ORBIT_CAM_CFG);
const ORBIT_VIEW={el:document.getElementById('gl'),camMode:0}; // the canvas, and the view the orbit was made in

// Fingers it takes to drag: two while the touch stick is on screen (one finger there is the stick), else one.
function orbitPointersNeeded(e){return e.pointerType==='mouse'||zone.hidden?1:2;}

function applyOrbitGesture(o){
  syncOrbitView();
  // two fingers turn the view: the stick lets go of its finger and stays off until they have lifted
  if(o.type==='start'&&ORBIT_GESTURE.need===2){stick.off=true;if(stick.id!==null)releaseStick();}
  if(ORBIT_GESTURE.count===0)stick.off=false;
  if(o.type==='start')orbitCamGrab(ORBIT_CAM);
  if(o.type==='start'||o.type==='move'){if(o.dx||o.dy)orbitCamDrag(ORBIT_CAM,ORBIT_CAM_CFG,o.dx,o.dy);}
  else if(o.type==='release')orbitCamRelease(ORBIT_CAM);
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

// Another view (the CAM button: chase or wide, or a saved session) starts from behind the aircraft.
function syncOrbitView(){if(ORBIT_VIEW.camMode!==camMode){ORBIT_VIEW.camMode=camMode;orbitCamReset(ORBIT_CAM);}}
// Once per drawn frame (camera.js), dt real seconds: the hold and the glide back. Returns true while the view is turned.
function stepOrbitCam(dt){
  syncOrbitView();
  return orbitCamStep(ORBIT_CAM,ORBIT_CAM_CFG,dt);
}
SIM.on('reset',()=>orbitCamReset(ORBIT_CAM)); // the aircraft was put somewhere: the camera starts behind it
