'use strict';
/* js/core/map-chase.js: the other aircraft on the nav map and the chase (DOM and canvas). The aircraft come from the
   features (sim.map.addAircraft, js/api/map-aircraft.js), which also draw them (their map layers). Here: a tick on the
   map's rim for one that is off the map (a disc with its tag for one that has a tag: a captain's), a tap on a mark picks that aircraft as the one chased (a
   tap on it again, or the x in its line, drops it), a ring round it on the map, its two lines under the map, and its
   marker in the 3D view, placed as the target marker is (js/core/marker-place-model.js) in a colour of its own.
   What a tap picks and the words: js/core/map-chase-model.js (pure). */
const MAP_CHASE_CFG=defaultMapChaseConfig();
const MAP_CHASE_COLOR='#3d8bff';       // the chase: the ring and the rim arrow on the map (css/base.css --chase)
const MAP_AIRCRAFT_TICK='#ff7bdc';     // the rim tick of an aircraft whose feature names no colour
const MAP_SPOT_STRIDE=4;               // a mark: x, y (CSS px on the map's canvas), on the rim (0 | 1), the angle to it
const MAP_SPOT_MAX=64;
const CHASE={
  ids:[],n:0,spots:new Float32Array(MAP_SPOT_STRIDE*MAP_SPOT_MAX),spot:[0,0,0,0],q:[0,0], // the marks of the last redraw
  row:$('nav-ch'),name:$('nav-ch-n'),where:$('nav-ch-w'),flight:$('nav-ch-f'),
  el:$('mk3'),k:$('mk3-k'),v:new Vec3(),w:70,h:40,shown:false,
  box:new Float32Array(MARKER_BOXES.box.length+8),nBox:0,off:{dx:0,dy:0,ahead:true},at:{x:0,y:0,edge:false,angleDeg:0,clear:true},
};
const CHASE_NOTE_S=3.2;
const CHASE_NO_PLACE='no position now';

/* ---- on the map ---- */
// A tick on the rim toward an aircraft off the map: a small arrow head in its colour.
function drawMapAircraftTick(g,x,y,angle,u,color){
  g.lineWidth=u;drawMapEdgeArrow(g,x,y,angle,3.6*u,color||MAP_AIRCRAFT_TICK);
}
function drawMapChaseArrow(g,x,y,angle,size,u){
  g.save();g.translate(x,y);g.rotate(angle+Math.PI/2);g.lineJoin='round';
  g.beginPath();g.moveTo(0,-size*1.2);g.lineTo(size,size);g.lineTo(-size,size);g.closePath();
  g.strokeStyle='rgba(255,255,255,0.95)';g.lineWidth=2.4*u;g.stroke();g.fillStyle=MAP_CHASE_COLOR;g.fill();g.restore();
}
/* The rim mark of an aircraft with a tag (a captain's, off the map): a dark disc with its tag, ringed in its colour,
   with a pointer toward the aircraft: large enough to see and to put a finger on. Chased: ringed in the chase's blue
   with a white edge. */
function drawMapAircraftBadge(g,x,y,angle,u,color,tag,chased){
  const r=MAP_CHASE_CFG.badgeRadiusPx*u,c=chased?MAP_CHASE_COLOR:color||MAP_AIRCRAFT_TICK;
  g.save();g.translate(x,y);g.lineJoin='round';
  g.save();g.rotate(angle);
  g.beginPath();g.moveTo(r+5.5*u,0);g.lineTo(r-1.5*u,-5*u);g.lineTo(r-1.5*u,5*u);g.closePath();
  g.strokeStyle=chased?'rgba(255,255,255,0.95)':'rgba(4,12,14,0.92)';g.lineWidth=2.4*u;g.stroke();g.fillStyle=c;g.fill();
  g.restore();
  g.beginPath();g.arc(0,0,r,0,6.2832);
  g.strokeStyle=chased?'rgba(255,255,255,0.95)':'rgba(4,12,14,0.92)';g.lineWidth=4.6*u;g.stroke();
  g.fillStyle='rgba(4,12,14,0.92)';g.fill();
  g.strokeStyle=c;g.lineWidth=2*u;g.stroke();
  const f=mapFonts(u);g.font=tag.length>1?f.label:f.info;g.textAlign='center';g.textBaseline='middle';
  g.fillStyle=chased?'#ffffff':c;g.fillText(tag,0,0.5*u);
  g.restore();
}
// The aircraft chased: a ring round its mark, or a larger arrow on the rim when it is off the map.
function drawMapChaseMark(g,x,y,onRim,angle,u){
  if(onRim){drawMapChaseArrow(g,x,y,angle,5.5*u,u);return;}
  g.beginPath();g.arc(x,y,11.5*u,0,6.2832);
  g.strokeStyle='rgba(255,255,255,0.95)';g.lineWidth=4.4*u;g.stroke(); // a white rim: the blue stands off the water
  g.strokeStyle=MAP_CHASE_COLOR;g.lineWidth=2.4*u;g.stroke();
}
/* Once per redraw, over the features' layers: where every aircraft's mark is (kept for the taps), the rim ticks and
   the chase's ring. Every aircraft off the map has a tick, also one known only by its track (a captain far away: the
   map is at most 12.8 km across), so that each can be picked at any distance and zoom. */
function drawMapChase(g,u){
  const list=SIM.map.readAircraft(),chased=SIM.map.chasedId(),W=mapView.width,H=mapView.height,C=MAP_CHASE_CFG,rim=C.rimPx*u;
  const corner=MAP.cornerPx?MAP.cornerPx+C.badgeCornerPx:0; // (the re-centre button, when it shows)
  let n=0;
  for(let i=0;i<list.length&&n<MAP_SPOT_MAX;i++){
    const a=list[i],q=mapView.project(a.x,a.z,CHASE.q),k=MAP_SPOT_STRIDE*n;
    const s=mapAircraftSpot(q[0],q[1],mapView.planeX,mapView.planeY,W,H,rim,CHASE.spot),badge=!!(s[2]&&a.tag);
    CHASE.spots[k]=s[0]/u;CHASE.spots[k+1]=s[1]/u;CHASE.spots[k+2]=s[2];CHASE.spots[k+3]=s[3];
    if(badge)mapRimBadgePlace(CHASE.spots,n,MAP_SPOT_STRIDE,C.badgeInPx,C.badgeGapPx,corner);
    drawMapAircraftMark(g,CHASE.spots[k]*u,CHASE.spots[k+1]*u,s[2],s[3],u,a,a.id===chased,badge);
    CHASE.ids[n++]=a.crashed?null:a.id;
  }
  CHASE.n=n;
}
// What the map adds to one aircraft: on the rim its disc or its tick, and the chase's ring or arrow on the one chased.
function drawMapAircraftMark(g,x,y,onRim,angle,u,a,isChased,badge){
  if(badge)drawMapAircraftBadge(g,x,y,angle,u,a.color,a.tag,isChased);
  else if(isChased)drawMapChaseMark(g,x,y,onRim,angle,u);
  else if(onRim)drawMapAircraftTick(g,x,y,angle,u,a.color);
}
// How far (CSS px) the nearest aircraft's mark is from (clientX, clientY), or Infinity with none within reach.
function mapAircraftTapPx(clientX,clientY){
  const r=MAP.cv.getBoundingClientRect(),x=clientX-r.left,y=clientY-r.top;
  const i=mapAircraftHit(CHASE.spots,CHASE.n,MAP_SPOT_STRIDE,x,y,MAP_CHASE_CFG.hitRadiusPx);
  if(i<0||CHASE.ids[i]==null)return Infinity;
  return Math.hypot(CHASE.spots[i*MAP_SPOT_STRIDE]-x,CHASE.spots[i*MAP_SPOT_STRIDE+1]-y);
}
/* A tap on the map at (clientX, clientY): the aircraft whose mark is nearest within reach is chased; a tap on the one
   chased drops it. -> true when the tap picked or dropped one. */
function tapMapAircraft(clientX,clientY){
  const r=MAP.cv.getBoundingClientRect();
  if(clientX<r.left||clientX>r.right||clientY<r.top||clientY>r.bottom)return false;
  const i=mapAircraftHit(CHASE.spots,CHASE.n,MAP_SPOT_STRIDE,clientX-r.left,clientY-r.top,MAP_CHASE_CFG.hitRadiusPx);
  if(i<0||CHASE.ids[i]==null)return false;
  if(CHASE.ids[i]===SIM.map.chasedId())SIM.map.chase(null);
  else SIM.map.chase(CHASE.ids[i]);
  requestMapDraw();
  return true;
}

/* ---- its lines under the map ---- */
function setChaseText(el,text){if(el.textContent!==text)el.textContent=text;}
function showChaseRow(on){
  if(CHASE.row.hidden===!on)return;
  CHASE.row.hidden=!on;
  $('nav').classList.toggle('ch',on);
}
// The panel is taller or shorter by its lines: it stays on the screen, whatever its size, and on a phone held sideways
// the map gives them their height (navRowCut in nav-map.js).
function fitChaseRow(){if(MAP.on){placeNav();requestMapDraw();}}
// The lines wrap by the panel's width and change with the aircraft's name and flight: fitted again when their height does.
if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if(!CHASE.row.hidden)fitChaseRow();}).observe(CHASE.row);
function updateChaseRow(a){
  const dx=a.x-st.pos.x,dy=a.y-st.pos.y,dz=a.z-st.pos.z;
  setChaseText(CHASE.name,chaseNameText(a));
  setChaseText(CHASE.where,chaseWhereText(Math.hypot(dx,dy,dz),mapBearingDeg(st.pos.x,st.pos.z,a.x,a.z)));
  setChaseText(CHASE.flight,chaseFlightText(a,MAP_CHASE_CFG));
}

/* ---- its marker in the 3D view ---- */
// The boxes the chase's marker keeps clear of: the HUD's, the target marker and the second mark where they show.
function addChaseBox(l,t,r,b){const c=CHASE,i=4*c.nBox++;c.box[i]=l;c.box[i+1]=t;c.box[i+2]=r;c.box[i+3]=b;}
function fillChaseBoxes(){
  const y=MARKER_BOXES,c=CHASE;c.box.set(y.box.subarray(0,4*y.n));c.nBox=y.n;
  const b=TARGET_BOX;if(targetPos&&b.on)addChaseBox(b.l,b.t,b.r,b.b);
  if(MARK2.pos&&!MARK2.el.hidden){
    const at=MARK2.at,w=MARK2.w,h=MARK2.h;
    addChaseBox(at.x-w/2,at.edge?at.y-h/2:at.y-h,at.x+w/2,at.edge?at.y+h/2:at.y);
  }
}
function hideChaseMarker(){if(CHASE.shown){CHASE.shown=false;CHASE.el.hidden=true;}}
function showChaseMarker(a){
  const c=CHASE,d=Math.hypot(a.x-st.pos.x,a.y-st.pos.y,a.z-st.pos.z);
  const p=c.v.set(a.x,a.y,a.z);if(a.onWater||p.y===0)p.y=waveHeight(p.x,p.z,st.time)+3;
  if(!targetPos&&!MARK2.pos)keepBoxesRead(HUD_EVERY_S); // no other marker keeps the boxes read
  fillChaseBoxes();
  showMarkerAt(c.el,placeMarker(markerOffset(p,c.off),innerWidth,innerHeight,c.w,c.h,c.box,c.nBox,MARKER_PLACE,c.at));
  c.shown=true;
  setChaseText(c.k,distanceText(d));
}
// With the HUD, after the target marker and the second mark: the chase's marker and its lines follow the aircraft.
function updateChase(){
  if(SIM.map.chasedId()==null||mode!=='fly'){hideChaseMarker();return;}
  const a=SIM.map.followAircraft(); // ends the chase when the aircraft is gone or a wreck (map:chase)
  if(!a){ // gone; or it has no place for a moment (a captain between two flights): its lines say so, the chase waits
    hideChaseMarker();
    if(SIM.map.chasedId()!=null){setChaseText(CHASE.where,CHASE_NO_PLACE);setChaseText(CHASE.flight,'');}
    return;
  }
  showChaseMarker(a);
  updateChaseRow(a);
}
SIM.on('map:chase',e=>{
  if(e.id!=null)updateChaseRow(e.aircraft); // first: the panel is fitted to the lines as they will show
  showChaseRow(e.id!=null);
  fitChaseRow();
  if(e.id==null){
    hideChaseMarker();
    const note=chaseEndNote(e.aircraft,e.reason);if(note)SIM.ui.toast(note,CHASE_NOTE_S,'info');
  }
});
$('nav-ch-x').addEventListener('click',()=>SIM.map.chase(null));
