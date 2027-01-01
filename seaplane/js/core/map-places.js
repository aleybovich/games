'use strict';
/* js/core/map-places.js: the places on the nav map the pilot can tap (DOM and canvas). The places come from the
   features (sim.map.addPlaces, js/api/map-places.js: the work game's docks), which also draw them (their map layers
   and the core's own cabins). Here: a tap near one picks it (of a place and an aircraft the nearer one; a tap on it
   again, or on nothing, lets it go), a green ring round it, and its lines under the map: its name, how far and which
   way, and a button with what the feature offers ("Navigate here"). While they show, the chase's lines
   (js/core/map-chase.js) are away: the panel has one set of lines at a time. */
const MAP_PLACE_HIT_PX=22; // a tap this near a place (CSS px) picks it: a target 44 px across for a finger, as an aircraft's
const PLACE={row:$('nav-pl'),name:$('nav-pl-n'),where:$('nav-pl-w'),note:$('nav-pl-s'),act:$('nav-pl-a'),q:[0,0]};

/* ---- on the map ---- */
// The ring round the place picked, in the green of its button and of the mark that will lead there.
function drawMapPickedPlace(g,u){
  const p=SIM.map.pickedPlace();if(!p)return;
  const q=mapView.project(p.x,p.z,PLACE.q);if(!mapView.inside(q,0))return;
  g.beginPath();g.arc(q[0],q[1],10*u,0,6.2832);
  g.strokeStyle='rgba(8,14,18,0.85)';g.lineWidth=5*u;g.stroke();
  g.strokeStyle=MAP_TARGET_COLORS.picked.solid;g.lineWidth=2.4*u;g.stroke();
}
// The place on the map nearest (clientX, clientY), within reach: { id, px (how far, CSS px) }, or null.
function mapPlaceAt(clientX,clientY){
  const r=MAP.cv.getBoundingClientRect(),x=clientX-r.left,y=clientY-r.top;
  if(x<0||x>r.width||y<0||y>r.height)return null;
  const u=mapView.unit;let best=null,bestPx=MAP_PLACE_HIT_PX;
  for(const p of SIM.map.readPlaces()){
    const q=mapView.project(p.x,p.z,PLACE.q);if(!mapView.inside(q,0))continue;
    const px=Math.hypot(q[0]/u-x,q[1]/u-y);
    if(px<=bestPx){bestPx=px;best=p;}
  }
  return best?{id:best.id,px:bestPx}:null;
}
/* A tap on the map itself: the nearer of an aircraft's mark and a place, within their reach. A place picked already is
   let go; so is the one picked when the tap is on nothing. */
function tapNavMap(clientX,clientY){
  const hit=mapPlaceAt(clientX,clientY);
  if(!hit||mapAircraftTapPx(clientX,clientY)<=hit.px){
    SIM.map.pickPlace(null);
    tapMapAircraft(clientX,clientY);
    return;
  }
  const now=SIM.map.pickedPlace();
  SIM.map.pickPlace(now&&now.id===hit.id?null:hit.id);
}

/* ---- its lines under the map ---- */
function setPlaceText(el,text){if(el.textContent!==text)el.textContent=text;if(el.hidden===!!text)el.hidden=!text;}
// With the HUD, while a place is picked: how far it is now, and what can be done there now.
function updatePlaceRow(){
  const offer=SIM.map.placeOffer(),p=SIM.map.pickedPlace();
  if(!p||!offer)return;
  setPlaceText(PLACE.name,p.name||'');
  setPlaceText(PLACE.where,chaseWhereText(Math.hypot(p.x-st.pos.x,p.z-st.pos.z),mapBearingDeg(st.pos.x,st.pos.z,p.x,p.z)));
  setPlaceText(PLACE.note,offer.note||'');
  setPlaceText(PLACE.act,offer.label||'');
}
// The panel is taller by its lines: fitted to the screen again whenever they come, go or change their height.
function fitPlaceRow(){if(MAP.on){placeNav();requestMapDraw();}}
SIM.on('map:place',e=>{
  if(e.id!=null)updatePlaceRow(); // first: the panel is fitted to the lines as they will show
  const on=SIM.map.pickedPlace()!=null;
  PLACE.row.hidden=!on;NAV_PANEL.classList.toggle('pl',on);
  fitPlaceRow();
});
if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if(!PLACE.row.hidden)fitPlaceRow();}).observe(PLACE.row);
PLACE.act.addEventListener('click',()=>{
  const offer=SIM.map.placeOffer(),p=SIM.map.pickedPlace();
  if(!p||!offer||!offer.run)return;
  offer.run(p);
  SIM.map.pickPlace(null);
  if(offer.closesMap&&MAP.big)toggleBigMap(); // the pilot looks out again: the mark is in the view
});
$('nav-pl-x').addEventListener('click',()=>SIM.map.pickPlace(null));
