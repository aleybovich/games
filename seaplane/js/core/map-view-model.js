'use strict';
/* js/core/map-view-model.js: what the nav map looks at, pure logic (no DOM, no BABYLON, no sim; unit-tested in Node).
   The map camera: its radius (centre to the nearer edge, metres: the map may be wider than high or higher than
   wide), its centre and rotation. While it follows the aircraft the centre is the aircraft and the map is
   heading-up; a pan or a zoom about a point away from the centre lets go: the camera then stays where it was put,
   rotation frozen, until the pilot re-centres (the button on the map; nothing else brings it back, no timer), when
   it glides back to the aircraft. The camera can also track another place that moves (another aircraft, picked by
   its button in the map's title bar): centred on it, rotation frozen, until a pan, the button again or a re-centre.
   Also: the detail level of the terrain tiles and which of them a map of any
   shape shows, the range ring, bearing and distance, and the clipping used for the course line and edge arrows.
   Drawn by js/core/nav-map.js; the gestures (js/core/map-gesture-model.js) move it. */

// The constants, with units. A function so that Node tests see them too (top-level const is not global there).
function defaultMapViewConfig(){
  return {
    minRadiusM:75,        // closest zoom: 150 m across, docks and cabins at their real size
    maxRadiusM:6400,      // widest zoom: 12.8 km across
    defaultRadiusM:1600,  // the map as it first opens
    buttonZoomFactor:2,   // the - and + buttons and keys halve or double the radius
    recentreS:0.35,       // the glide back to the aircraft takes this long
    keepFollowingShare:0.1, // a zoom of a following map about a point this close to the centre (a share of the
                          // map's shorter side) zooms about the centre and keeps following
    // tracking another aircraft (trackMapCamera):
    trackMinRadiusM:400,  // the map zooms to no closer than this when it begins (an aircraft in the cruise crosses
                          // a closer map in a few seconds) ...
    trackMaxRadiusM:3200, // ... and to no wider (at the widest zoom the docks' names crowd the mark)
    trackGlideS:0.12,     // the glide to the place tracked: what is left of the way falls to 1/e in this time
    trackJumpM:40,        // the place moved by more than this and trackJumpMs a second since the last look: a jump
    trackJumpMs:150,      // (the aircraft came into the world or left it), which the camera glides over
    trackMaxStepS:0.25,   // a look after a longer pause counts as this long
    // terrain tiles, coarse to fine: side in metres and in pixels. A level is used while it is at most
    // maxUpscale times coarser than the screen; the coarsest one is always drawn under the others while they load.
    tileLevels:[{sizeM:1600,px:96},{sizeM:800,px:128},{sizeM:400,px:128},{sizeM:200,px:128},{sizeM:100,px:128}],
    maxUpscale:2.3,
    // the base: large, coarse tiles (66.7 m a pixel) that are in within half a second and are drawn under the map's
    // own tiles while those load, so that no part of a wide map is blank; never the map's own level
    baseTile:{sizeM:6400,px:96},
    tileBudgetShare:0.8,  // a level is used only while the tiles the map shows fill at most this share of its cache
    tileKeepShare:0.7,    // the coarsest level's cache grows until the tiles the map shows are at most this share of it
    maxLongSideM:32000,   // the widest zoom shows at most this along the map's longer side (a panel far from square)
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
    easeStartMs:-1,       // the glide back to the aircraft: start time, or -1
    easeX:0,easeZ:0,easeRot:0, // ... and where it started
    track:null,           // the id of what is tracked instead of the aircraft (follow is false then), or null
    trackX:0,trackZ:0,trackSeen:false, // where it was at the last look; false until it has had a place
    trackMs:0,            // the time of the last look
    offX:0,offZ:0,        // the camera's centre less the place tracked: glides to nothing
    zoomTo:0,             // the radius the camera glides to (m), or 0
  };
}

// Does the camera hold on to something (the aircraft, or the place tracked), so that a zoom about its middle keeps it?
function mapCameraHolds(cam){return cam.follow||cam.track!=null;}

// Lets go of the aircraft: the camera stays where it is now.
function detachMapCamera(cam){
  cam.follow=false;
  cam.easeStartMs=-1;
  cam.track=null;cam.zoomTo=0;
}

/* Tracks the place called `id` (its place is given to updateMapCamera on every redraw): the camera glides there from
   where it is, rotation frozen, and to a radius between trackMinRadiusM and trackMaxRadiusM when it is outside them.
   Returns the radius it will have. */
function trackMapCamera(cam,cfg,id,nowMs){
  const c=cfg||defaultMapViewConfig(),r=clampValue(cam.radiusM,c.trackMinRadiusM,c.trackMaxRadiusM);
  cam.follow=false;cam.easeStartMs=-1;
  cam.track=id;cam.trackSeen=false;cam.trackMs=nowMs;cam.offX=cam.offZ=0;
  cam.zoomTo=r===cam.radiusM?0:r;
  return r;
}

// Follows the aircraft again; with animate, gliding there from where the camera is now.
function recentreMapCamera(cam,nowMs,animate){
  if(cam.follow)return;
  cam.follow=true;cam.track=null;cam.zoomTo=0;
  if(!animate){cam.easeStartMs=-1;return;}
  cam.easeStartMs=nowMs;
  cam.easeX=cam.cx;cam.easeZ=cam.cz;cam.easeRot=cam.rot;
}

function easeShare(t){t=clampValue(t,0,1);return t*t*(3-2*t);}

// The radius glides to cam.zoomTo. Returns true while it is on its way.
function glideMapRadius(cam,keep){
  if(!(cam.zoomTo>0))return false;
  const r=cam.zoomTo*Math.pow(cam.radiusM/cam.zoomTo,keep);
  if(Math.abs(r/cam.zoomTo-1)<0.01){cam.radiusM=cam.zoomTo;cam.zoomTo=0;return false;}
  cam.radiusM=r;
  return true;
}

/* The camera on the place tracked, now at (x, z); not finite: it has no place now, and the camera waits where it is.
   The first place seen, and any jump of the place, is glided over: the camera's centre never jumps. Returns true
   while the camera is on its way. */
function updateTrackedMapCamera(cam,c,nowMs,x,z){
  const dt=clampValue((nowMs-cam.trackMs)/1000,0,c.trackMaxStepS),keep=Math.exp(-dt/c.trackGlideS);
  cam.trackMs=nowMs;
  const zooming=glideMapRadius(cam,keep);
  if(!Number.isFinite(x)||!Number.isFinite(z))return zooming;
  if(!cam.trackSeen){cam.trackSeen=true;cam.offX=cam.cx-x;cam.offZ=cam.cz-z;}
  else{
    const jx=x-cam.trackX,jz=z-cam.trackZ;
    if(Math.hypot(jx,jz)>c.trackJumpM+c.trackJumpMs*dt){cam.offX-=jx;cam.offZ-=jz;}
    cam.offX*=keep;cam.offZ*=keep;
    if(Math.hypot(cam.offX,cam.offZ)<cam.radiusM*0.002)cam.offX=cam.offZ=0;
  }
  cam.trackX=x;cam.trackZ=z;
  cam.cx=x+cam.offX;cam.cz=z+cam.offZ;
  return zooming||cam.offX!==0||cam.offZ!==0;
}

// Once per redraw: follows the aircraft (or glides back to it), or the place tracked, now at (trackX, trackZ). A
// camera that was let go stays where it is, for as long as the pilot leaves it there. Returns true while the camera
// is still moving by itself (the map should be redrawn soon).
function updateMapCamera(cam,cfg,planeX,planeZ,headingRad,nowMs,trackX,trackZ){
  const c=cfg||defaultMapViewConfig();
  if(cam.track!=null)return updateTrackedMapCamera(cam,c,nowMs,trackX,trackZ);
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
// sizePx (the map's shorter side): the world point under it stays under it. A map that follows the aircraft (or
// tracks a place) zooms about its centre and keeps following when the point is within keepFollowingShare of the side
// from the centre; about a point farther out it lets go. Returns true when the radius changed.
function zoomMapCamera(cam,cfg,factor,ax,ay,sizePx){
  const c=cfg||defaultMapViewConfig();
  if(!(factor>0)||!(sizePx>0))return false;
  const r=clampValue(cam.radiusM/factor,c.minRadiusM,c.maxRadiusM);
  if(r===cam.radiusM)return false;
  if(!mapCameraHolds(cam)||Math.hypot(ax,ay)>c.keepFollowingShare*sizePx){
    if(mapCameraHolds(cam))detachMapCamera(cam);
    const k=2*(cam.radiusM-r)/sizePx,cs=Math.cos(cam.rot),sn=Math.sin(cam.rot);
    cam.cx+=(ax*cs-ay*sn)*k;
    cam.cz+=(ax*sn+ay*cs)*k;
  }
  cam.radiusM=r;cam.zoomTo=0;
  return true;
}

// Sets the radius, keeping the centre (the - and + buttons, the keys).
function setMapCameraRadius(cam,cfg,radiusM){
  const c=cfg||defaultMapViewConfig();
  const r=clampValue(radiusM,c.minRadiusM,c.maxRadiusM);
  if(!Number.isFinite(r)||r===cam.radiusM)return false;
  cam.radiusM=r;cam.zoomTo=0;
  return true;
}

// Moves the map with the fingers by (dx, dy) in the units of sizePx (the map's shorter side); lets go of the aircraft
// (and of a place tracked).
function panMapCamera(cam,dx,dy,sizePx){
  if(!(sizePx>0)||(dx===0&&dy===0))return;
  if(mapCameraHolds(cam))detachMapCamera(cam);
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

// Is the square tile (tx, tz) of side sizeM on a map centred on (cx, cz), turned by rot, that shows halfWM to
// either side and halfHM up and down (m)? Judged by the tile's middle and half its diagonal: never false for a tile
// that shows, and true for a few just off a corner.
function mapTileShows(tx,tz,sizeM,cx,cz,cosR,sinR,halfWM,halfHM){
  const dx=(tx+0.5)*sizeM-cx,dz=(tz+0.5)*sizeM-cz,reach=sizeM*0.7072;
  return Math.abs(dx*cosR+dz*sinR)<=halfWM+reach&&Math.abs(dz*cosR-dx*sinR)<=halfHM+reach;
}

// At most how many tiles of side sizeM a map of widthM x heightM shows (mapTileShows), at any rotation: the map and a
// tile more on every side.
function mapTileCount(widthM,heightM,sizeM){return (widthM/sizeM+2)*(heightM/sizeM+2);}

// The tile level for a map of widthM x heightM: the one metresPerPx asks for (mapTileLevel), made coarser while the
// tiles it would show are more than budget[level] (the level's cache less a reserve), so that a large map never
// asks for more tiles than are kept. The coarsest level has no way out and is used whatever it takes.
function mapTileLevelFor(levels,metresPerPx,maxUpscale,widthM,heightM,budget){
  let level=mapTileLevel(levels,metresPerPx,maxUpscale);
  while(level>0&&mapTileCount(widthM,heightM,levels[level].sizeM)>budget[level])level--;
  return level;
}

// How many tiles of the coarsest level to keep for a map that shows `shown` of them (mapTileCount): baseCount, and
// more for a map that shows more, so that the quarter dropped when the cache is full is never one the map shows
// (the coarsest level is drawn whatever it takes: its cache must hold it).
function mapTileCacheFor(shown,baseCount,keepShare){return Math.max(baseCount,Math.ceil(shown/keepShare));}

// The widest radius (m) of a map widthPx by heightPx: cfg.maxRadiusM, and less for a panel so far from square that
// its longer side would show more than cfg.maxLongSideM (the tiles of such a strip would be more than are kept).
function mapMaxRadiusFor(cfg,widthPx,heightPx){
  const c=cfg||defaultMapViewConfig(),short=Math.min(widthPx,heightPx),long=Math.max(widthPx,heightPx);
  if(!(short>0))return c.maxRadiusM;
  return clampValue(c.maxLongSideM/2*short/long,c.minRadiusM,c.maxRadiusM);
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

// Clips the segment a-b to the box x0..x1, y0..y1. Fills out with [x0, y0, x1, y1] and returns true when part of
// it is inside. Liang-Barsky. clipMapSegment is the same for a square lo..hi (both axes).
const MAP_CLIP_T=[0,1]; // the clip's parameter range, reused (no allocation per redraw)
function clipMapEdge(p,q){
  if(p===0)return q>=0;
  const r=q/p;
  if(p<0){if(r>MAP_CLIP_T[1])return false;if(r>MAP_CLIP_T[0])MAP_CLIP_T[0]=r;}
  else{if(r<MAP_CLIP_T[0])return false;if(r<MAP_CLIP_T[1])MAP_CLIP_T[1]=r;}
  return true;
}
function clipMapSegment(ax,ay,bx,by,lo,hi,out){return clipMapSegmentBox(ax,ay,bx,by,lo,lo,hi,hi,out);}
function clipMapSegmentBox(ax,ay,bx,by,x0,y0,x1,y1,out){
  const dx=bx-ax,dy=by-ay;
  MAP_CLIP_T[0]=0;MAP_CLIP_T[1]=1;
  if(!clipMapEdge(-dx,ax-x0)||!clipMapEdge(dx,x1-ax)||!clipMapEdge(-dy,ay-y0)||!clipMapEdge(dy,y1-ay))return false;
  const t0=MAP_CLIP_T[0],t1=MAP_CLIP_T[1];
  out[0]=ax+dx*t0;out[1]=ay+dy*t0;out[2]=ax+dx*t1;out[3]=ay+dy*t1;
  return true;
}

// Where the ray from (cx, cy) toward (tx, ty) leaves the box x0..x1, y0..y1 (cx, cy inside it). Fills out [x, y].
// mapEdgePoint is the same for a square lo..hi (both axes).
function mapEdgePoint(cx,cy,tx,ty,lo,hi,out){return mapEdgePointBox(cx,cy,tx,ty,lo,lo,hi,hi,out);}
function mapEdgePointBox(cx,cy,tx,ty,x0,y0,x1,y1,out){
  const dx=tx-cx,dy=ty-cy;
  let t=Infinity;
  if(dx>0)t=Math.min(t,(x1-cx)/dx);else if(dx<0)t=Math.min(t,(x0-cx)/dx);
  if(dy>0)t=Math.min(t,(y1-cy)/dy);else if(dy<0)t=Math.min(t,(y0-cy)/dy);
  if(!Number.isFinite(t)){out[0]=cx;out[1]=cy;return out;}
  out[0]=cx+dx*t;out[1]=cy+dy*t;
  return out;
}
