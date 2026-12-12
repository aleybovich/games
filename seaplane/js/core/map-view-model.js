'use strict';
/* js/core/map-view-model.js: what the nav map looks at, pure logic (no DOM, no THREE, no sim; unit-tested in Node).
   The map camera: its radius (centre to edge, metres), its centre and rotation. While it follows the aircraft
   the centre is the aircraft and the map is heading-up; a pan or a zoom about a point away from the centre
   lets go: the camera then stays where it was put, rotation frozen, until the pilot re-centres or leaves the
   map alone for followResumeS, when it glides back to the aircraft. Also: the detail level of the terrain
   tiles, the range ring, bearing and distance, and the clipping used for the course line and edge arrows.
   Drawn by js/core/nav-map.js; the gestures (js/core/map-gesture-model.js) move it. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultMapViewConfig(){
  return {
    minRadiusM:75,        // closest zoom: 150 m across, docks and cabins at their real size
    maxRadiusM:6400,      // widest zoom: 12.8 km across
    defaultRadiusM:1600,  // the map as it first opens
    buttonZoomFactor:2,   // the - and + buttons and keys halve or double the radius
    followResumeS:12,     // after a pan or an off-centre zoom, the map follows the aircraft again after this long untouched
    recentreS:0.35,       // the glide back to the aircraft takes this long
    keepFollowingShare:0.1, // a zoom of a following map about a point this close to the centre (a share of the
                          // map's side) zooms about the centre and keeps following
    // terrain tiles, coarse to fine: side in metres and in pixels. A level is used while it is at most
    // maxUpscale times coarser than the screen; the coarsest one is always drawn under the others while they load.
    tileLevels:[{sizeM:1600,px:96},{sizeM:800,px:128},{sizeM:400,px:128},{sizeM:200,px:128},{sizeM:100,px:128}],
    maxUpscale:2.3,
    ringSteps:[1,2,2.5,5], // range ring radii: these times a power of ten metres
    ringShare:0.5,         // ... the one nearest to this share of the radius
  };
}

function clampValue(v,lo,hi){return v<lo?lo:v>hi?hi:v;}

// Angle wrapped to -PI..PI.
function wrapAngleRad(a){
  const t=Math.PI*2;
  a=(a+Math.PI)%t;
  if(a<0)a+=t;
  return a-Math.PI;
}

function createMapCamera(cfg,radiusM){
  const c=cfg||defaultMapViewConfig();
  return {
    radiusM:clampValue(Number.isFinite(radiusM)?radiusM:c.defaultRadiusM,c.minRadiusM,c.maxRadiusM),
    follow:true,          // centred on the aircraft, heading-up
    cx:0,cz:0,rot:0,      // centre (world m) and rotation (rad: the heading that points up)
    touchedMs:-Infinity,  // when the pilot last moved the map (pan or zoom), performance.now() ms
    easeStartMs:-1,       // the glide back to the aircraft: start time, or -1
    easeX:0,easeZ:0,easeRot:0, // ... and where it started
  };
}

// Lets go of the aircraft: the camera stays where it is now.
function detachMapCamera(cam){
  cam.follow=false;
  cam.easeStartMs=-1;
}

// Follows the aircraft again; with animate, gliding there from where the camera is now.
function recentreMapCamera(cam,nowMs,animate){
  if(cam.follow)return;
  cam.follow=true;
  if(!animate){cam.easeStartMs=-1;return;}
  cam.easeStartMs=nowMs;
  cam.easeX=cam.cx;cam.easeZ=cam.cz;cam.easeRot=cam.rot;
}

// The pilot touched the map (any gesture): the time until it follows again starts over.
function touchMapCamera(cam,nowMs){cam.touchedMs=nowMs;}

function easeShare(t){t=clampValue(t,0,1);return t*t*(3-2*t);}

// Once per redraw: follows the aircraft (or glides back to it), or re-centres after followResumeS untouched.
// Returns true while the camera is still moving by itself (the map should be redrawn soon).
function updateMapCamera(cam,cfg,planeX,planeZ,headingRad,nowMs){
  const c=cfg||defaultMapViewConfig();
  if(!cam.follow&&nowMs-cam.touchedMs>=c.followResumeS*1000)recentreMapCamera(cam,nowMs,true);
  if(!cam.follow)return false;
  if(cam.easeStartMs<0){cam.cx=planeX;cam.cz=planeZ;cam.rot=headingRad;return false;}
  const t=(nowMs-cam.easeStartMs)/(c.recentreS*1000);
  if(t>=1){cam.easeStartMs=-1;cam.cx=planeX;cam.cz=planeZ;cam.rot=headingRad;return false;}
  const s=easeShare(t);
  cam.cx=cam.easeX+(planeX-cam.easeX)*s;
  cam.cz=cam.easeZ+(planeZ-cam.easeZ)*s;
  cam.rot=cam.easeRot+wrapAngleRad(headingRad-cam.easeRot)*s;
  return true;
}

// Zooms by factor (>1 closer) about a point given as its offset (ax, ay) from the map centre, in the units of
// sizePx (the map's side): the world point under it stays under it. A map that follows the aircraft zooms about
// its centre and keeps following when the point is within keepFollowingShare of the side from the centre; about a
// point farther out it lets go of the aircraft. Returns true when the radius changed.
function zoomMapCamera(cam,cfg,factor,ax,ay,sizePx){
  const c=cfg||defaultMapViewConfig();
  if(!(factor>0)||!(sizePx>0))return false;
  const r=clampValue(cam.radiusM/factor,c.minRadiusM,c.maxRadiusM);
  if(r===cam.radiusM)return false;
  if(!cam.follow||Math.hypot(ax,ay)>c.keepFollowingShare*sizePx){
    if(cam.follow)detachMapCamera(cam);
    const k=2*(cam.radiusM-r)/sizePx,cs=Math.cos(cam.rot),sn=Math.sin(cam.rot);
    cam.cx+=(ax*cs-ay*sn)*k;
    cam.cz+=(ax*sn+ay*cs)*k;
  }
  cam.radiusM=r;
  return true;
}

// Sets the radius, keeping the centre (the - and + buttons, the keys).
function setMapCameraRadius(cam,cfg,radiusM){
  const c=cfg||defaultMapViewConfig();
  const r=clampValue(radiusM,c.minRadiusM,c.maxRadiusM);
  if(!Number.isFinite(r)||r===cam.radiusM)return false;
  cam.radiusM=r;
  return true;
}

// Moves the map with the fingers by (dx, dy) in the units of sizePx; lets go of the aircraft.
function panMapCamera(cam,dx,dy,sizePx){
  if(!(sizePx>0)||(dx===0&&dy===0))return;
  if(cam.follow)detachMapCamera(cam);
  const k=2*cam.radiusM/sizePx,cs=Math.cos(cam.rot),sn=Math.sin(cam.rot);
  cam.cx-=(dx*cs-dy*sn)*k;
  cam.cz-=(dx*sn+dy*cs)*k;
}

// Index of the tile level to draw at metresPerPx (map metres per canvas pixel): the coarsest one no more than
// maxUpscale times coarser than the screen, else the finest.
function mapTileLevel(levels,metresPerPx,maxUpscale){
  for(let i=0;i<levels.length;i++){
    if(levels[i].sizeM/levels[i].px<=metresPerPx*maxUpscale)return i;
  }
  return levels.length-1;
}

// Radius of the range ring (m): a round number near ringShare of the map radius.
function mapRingM(radiusM,cfg){
  const c=cfg||defaultMapViewConfig();
  const want=radiusM*c.ringShare;
  const decade=Math.pow(10,Math.floor(Math.log10(want)));
  let best=decade,bestErr=Infinity;
  for(let p=0;p<2;p++)for(const step of c.ringSteps){
    const v=step*decade*(p?10:1),err=Math.abs(Math.log(v/want));
    if(err<bestErr){best=v;bestErr=err;}
  }
  return best;
}

function formatMapMetres(m){return m>=1000?(m/1000)+' km':m+' m';}

// Bearing from one point to another, degrees 0..360 clockwise from north (-z).
function mapBearingDeg(fromX,fromZ,toX,toZ){
  const b=Math.atan2(toX-fromX,-(toZ-fromZ))*180/Math.PI;
  return b<0?b+360:b;
}

// The distance as shown (m): to 10 m below 950 m, to 100 m beyond. Changes far less often than the distance.
function mapDistanceStep(m){return m<950?Math.round(m/10)*10:Math.round(m/100)*100;}
function formatMapDistance(stepM){return stepM<950?stepM+' m':(stepM/1000).toFixed(stepM<9950?1:0)+' km';}
function formatMapBearing(deg){return String(Math.round(deg)%360).padStart(3,'0')+'°';}

// Clips the segment a-b to the square lo..hi (both axes). Fills out with [x0, y0, x1, y1] and returns true
// when part of it is inside. Liang-Barsky.
const MAP_CLIP_T=[0,1]; // the clip's parameter range, reused (no allocation per redraw)
function clipMapEdge(p,q){
  if(p===0)return q>=0;
  const r=q/p;
  if(p<0){if(r>MAP_CLIP_T[1])return false;if(r>MAP_CLIP_T[0])MAP_CLIP_T[0]=r;}
  else{if(r<MAP_CLIP_T[0])return false;if(r<MAP_CLIP_T[1])MAP_CLIP_T[1]=r;}
  return true;
}
function clipMapSegment(ax,ay,bx,by,lo,hi,out){
  const dx=bx-ax,dy=by-ay;
  MAP_CLIP_T[0]=0;MAP_CLIP_T[1]=1;
  if(!clipMapEdge(-dx,ax-lo)||!clipMapEdge(dx,hi-ax)||!clipMapEdge(-dy,ay-lo)||!clipMapEdge(dy,hi-ay))return false;
  const t0=MAP_CLIP_T[0],t1=MAP_CLIP_T[1];
  out[0]=ax+dx*t0;out[1]=ay+dy*t0;out[2]=ax+dx*t1;out[3]=ay+dy*t1;
  return true;
}

// Where the ray from (cx, cy) toward (tx, ty) leaves the square lo..hi (cx, cy inside it). Fills out [x, y].
function mapEdgePoint(cx,cy,tx,ty,lo,hi,out){
  const dx=tx-cx,dy=ty-cy;
  let t=Infinity;
  if(dx>0)t=Math.min(t,(hi-cx)/dx);else if(dx<0)t=Math.min(t,(lo-cx)/dx);
  if(dy>0)t=Math.min(t,(hi-cy)/dy);else if(dy<0)t=Math.min(t,(lo-cy)/dy);
  if(!Number.isFinite(t)){out[0]=cx;out[1]=cy;return out;}
  out[0]=cx+dx*t;out[1]=cy+dy*t;
  return out;
}
