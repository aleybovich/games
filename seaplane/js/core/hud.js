'use strict';
/* js/core/hud.js: Head-up display: instruments, warnings, coach pad, target marker. */
/* -------------------------------- HUD --------------------------------- */
const H={ias:$('h-ias'),gs:$('h-gs'),alt:$('h-alt'),vs:$('h-vs'),thr:$('h-thr'),rpm:$('h-rpm'),warn:$('warn'),mk:$('mk'),mkk:$('mk-k'),mks:$('mk-s')};
let hudT=0;const HUD_EVERY_S=0.066; // the read-outs are redrawn at most this often (s of drawn frames)
function setNum(el,v,unit){el.firstChild.nodeValue=v;}
// Tachometer reading: idle is 890 rpm; below idle the engine is stopped or winding down and the needle falls to zero.
function rpmReadout(){
  const idle=0.12;
  const rpm=st.rpm>=idle?700+st.rpm*1600:st.rpm/idle*(700+idle*1600);
  // a rough engine (sim.aircraft.engine.roughness, read-out only) hunts by up to about 60 rpm
  const rough=SIM.aircraft.engine.roughness||0,t=st.time;
  const hunt=rough&&st.rpm>=idle?rough*(38*Math.sin(t*6.1)+24*Math.sin(t*14.3+1)):0;
  return Math.round((rpm+hunt)/10)*10;
}
// Line of sight to the target (js/core/target-sight.js): a hollow, dimmed marker and a mountain by the distance when
// terrain is in the way, with the altitude it shows from (not on the edge arrow).
let targetHint='';
function showTargetSight(hidden,edge){
  H.mk.classList.toggle('los-hidden',hidden);
  const hint=hidden&&!edge&&TARGET_SIGHT.clearFt!=null?'clear above '+TARGET_SIGHT.clearFt.toLocaleString('en-US')+' ft':'';
  if(hint!==targetHint){targetHint=hint;H.mks.textContent=hint;H.mks.hidden=!hint;}
}
// A place the pilot picked on the map (kind 'picked') has the same marker in green (css/base.css --picked).
SIM.on('map:target',t=>{H.mk.classList.toggle('picked',!!t&&t.kind==='picked');});
/* The HUD markers of places in the world, the target marker and the second mark, are placed by
   js/core/marker-place-model.js: a pin on the target, or an arrow at the screen's edge pointing the way to it, never
   faded and never on the HUD's boxes (the instruments, the objective panel, the nav map, a button, the Reset view
   button under MAP while it shows, another panel, the throttle by its column and its read-outs: the throttle's own
   box is mostly open view). The boxes' places and the markers' sizes are read a few times a second
   (MARKER_BOXES.everyS), not on every update. */
const MARKER_PLACE=defaultMarkerPlaceConfig();
const MARKER_BOXES={everyS:0.25,sinceS:Infinity,n:0,box:new Float32Array(4*32),w:40,h:40,
  selector:'.tl .inst,#slot-left>*,#slot-top-center>*,#obj,.tr .btn,#nav,.toast.on,#slot-card>*,#coach,.thr-col,.thr .rd,.br .btn,#slot-bottom-left>*,#slot-bottom>*'};
function readMarkerBlockers(){
  const y=MARKER_BOXES,max=y.box.length/4;y.n=0;
  for(const el of document.querySelectorAll(y.selector)){
    if(y.n>=max)break;
    const r=el.getBoundingClientRect();if(!r.width||!r.height)continue; // hidden
    const i=4*y.n++;y.box[i]=r.left;y.box[i+1]=r.top;y.box[i+2]=r.right;y.box[i+3]=r.bottom;
  }
  if(H.mk.offsetWidth){y.w=H.mk.offsetWidth;y.h=H.mk.offsetHeight;}
  if(MARK2.el.offsetWidth){MARK2.w=MARK2.el.offsetWidth;MARK2.h=MARK2.el.offsetHeight;}
  if(CHASE.el.offsetWidth){CHASE.w=CHASE.el.offsetWidth;CHASE.h=CHASE.el.offsetHeight;}
}
function keepBoxesRead(dt){
  const y=MARKER_BOXES;y.sinceS+=dt;if(y.sinceS>=y.everyS){y.sinceS=0;readMarkerBlockers();}
}
/* The world point p's offset from the screen's middle (markerScreenOffset), from the camera's own matrices, so that a
   point behind the camera is not mirrored. */
const MARKER_EYE=new Vec3();
function markerOffset(p,out){
  const e=camera.toEye(p,MARKER_EYE),m=camera.getProjectionMatrix().m;
  return markerScreenOffset(m[0]*e.x+m[8]*e.z,m[5]*e.y+m[9]*e.z,-e.z,innerWidth,innerHeight,out);
}
// Puts a marker element where placeMarker says (at.edge: an arrow, centred, turned toward the target; else a pin whose
// stem ends at at.x, at.y).
function showMarkerAt(el,at){
  el.hidden=false;el.classList.toggle('edge',at.edge);
  if(at.edge)el.style.setProperty('--a',at.angleDeg+'deg');
  el.style.transform=`translate(${at.x}px,${at.y}px) translate(-50%,${at.edge?-50:-100}%)`;
}
const distanceText=d=>d>950?(d/1000).toFixed(1)+' km':Math.round(d)+' m';
/* The second mark (sim.map.setMark): a pin in its own colour beside the target marker, or an arrow at the screen's
   edge. It is often the only sign of people who need help. It keeps clear of the target marker too. */
const TARGET_MARK={off:{dx:0,dy:0,ahead:true},at:{x:0,y:0,edge:false,angleDeg:0,clear:true}};
const MARK2={el:$('mk2'),k:$('mk2-k'),pos:null,v:new Vec3(),kind:'',w:120,h:40,
  box:new Float32Array(MARKER_BOXES.box.length+4),n:0,off:{dx:0,dy:0,ahead:true},at:{x:0,y:0,edge:false,angleDeg:0,clear:true}};
const TARGET_BOX={on:false,l:0,t:0,r:0,b:0}; // the target marker where it shows, for the second mark
SIM.on('map:mark',m=>{MARK2.pos=m;});
function noteTargetBox(at){
  const y=MARKER_BOXES,b=TARGET_BOX;b.on=true;
  b.l=at.x-y.w/2;b.r=at.x+y.w/2;b.t=at.edge?at.y-y.h/2:at.y-y.h;b.b=at.edge?at.y+y.h/2:at.y;
}
// The boxes the second mark keeps clear of: the HUD's boxes and the target marker while it shows.
function fillMark2Boxes(){
  const y=MARKER_BOXES,m=MARK2;m.box.set(y.box.subarray(0,4*y.n));m.n=y.n;
  const b=TARGET_BOX;if(targetPos&&b.on){const i=4*m.n++;m.box[i]=b.l;m.box[i+1]=b.t;m.box[i+2]=b.r;m.box[i+3]=b.b;}
}
function updateMark2(){
  const m=MARK2.pos,el=MARK2.el;
  if(!m||mode!=='fly'){el.hidden=true;return;}
  if(!targetPos)keepBoxesRead(HUD_EVERY_S); // no target marker to keep the boxes read
  const d=Math.hypot(m.x-st.pos.x,m.z-st.pos.z);
  const p=MARK2.v.set(m.x,m.y,m.z);if(p.y===0)p.y=waveHeight(p.x,p.z,st.time)+3;
  fillMark2Boxes();
  const at=placeMarker(markerOffset(p,MARK2.off),innerWidth,innerHeight,MARK2.w,MARK2.h,MARK2.box,MARK2.n,MARKER_PLACE,MARK2.at);
  showMarkerAt(el,at);
  if(m.kind!==MARK2.kind){MARK2.kind=m.kind;el.classList.toggle('help',m.kind==='help');}
  const k=(m.label?m.label+' · ':'')+distanceText(d);if(MARK2.k.textContent!==k)MARK2.k.textContent=k;
}
/* A phone held upright: the objective and the nav map stand under the left slot (css/base.css, --pt-y). The slot is
   one row high as a rule; when it holds more, they all go down by the difference (--pt-more). */
const PORTRAIT_PHONE=matchMedia('(orientation:portrait) and (pointer:coarse)');
const SLOT_CLEAR_PX=6;
let portraitMorePx=0;
function fitUnderLeftSlot(){
  let more=0;
  if(PORTRAIT_PHONE.matches){
    const top=parseFloat(getComputedStyle(document.querySelector('.tc')).top)-portraitMorePx;
    more=Math.max(0,Math.round($('slot-left').getBoundingClientRect().bottom+SLOT_CLEAR_PX-top));
  }
  if(more===portraitMorePx)return;
  portraitMorePx=more;
  document.documentElement.style.setProperty('--pt-more',more+'px');
}
if(window.ResizeObserver)new ResizeObserver(fitUnderLeftSlot).observe($('slot-left'));
window.addEventListener('resize',fitUnderLeftSlot);

function updateHUD(dt){
  hudT+=dt;if(hudT<HUD_EVERY_S)return;const hudDt=hudT;hudT=0;
  H.ias.firstChild.nodeValue=String(Math.round(st.ias*1.944));
  H.gs.textContent='GS '+Math.round(Math.hypot(st.vel.x,st.vel.z)*1.944);
  H.alt.firstChild.nodeValue=String(Math.max(0,Math.round((st.pos.y-2.2)*3.281/10)*10));
  const vsf=Math.round(st.vel.y*196.85/50)*50;H.vs.textContent='VS '+(vsf>0?'+':'')+vsf;
  H.thr.textContent=Math.round(st.throttle*100)+'%';H.rpm.textContent=String(rpmReadout());
  let w=null,red=false;
  if(!st.onWater&&st.stall&&st.airT>1)w='STALL';
  if(!st.onWater&&st.vel.y<-8&&st.pos.y-Math.max(0,terrainHeight(st.pos.x,st.pos.z))<120){w='PULL UP';red=true;}
  if(w){H.warn.hidden=false;H.warn.textContent=w;H.warn.className='warn'+(red?' red':'');}else H.warn.hidden=true;
  if(coachCmd&&mode==='fly'){$('coach').hidden=false;
    $('c-ins').style.transform=`translate(${coachCmd.roll*30}px,${coachCmd.pitch*30}px)`;
    $('c-you').style.transform=`translate(${userStick.roll*30}px,${userStick.pitch*30}px)`;
    $('c-you').hidden=!!coachCmd.flying;
    $('c-who').textContent=coachCmd.flying?'Instructor flying':'Match the yellow';
    $('thrghost').hidden=false;$('thrghost').style.bottom=`calc(6px + (100% - 12px) * ${clamp(coachCmd.throttle,0,1)})`;
  } else {$('coach').hidden=true;$('thrghost').hidden=true;}
  // target marker: a pin on the target with its distance, an arrow at the screen's edge when it is out of view
  if(targetPos&&mode==='fly'){
    const d=Math.hypot(targetPos.x-st.pos.x,targetPos.z-st.pos.z);
    const p=_tmp.copy(targetPos);if(p.y===0)p.y=waveHeight(p.x,p.z,st.time)+3;
    keepBoxesRead(hudDt);
    const y=MARKER_BOXES,at=placeMarker(markerOffset(p,TARGET_MARK.off),innerWidth,innerHeight,y.w,y.h,y.box,y.n,MARKER_PLACE,TARGET_MARK.at);
    showMarkerAt(H.mk,at);const k=distanceText(d);if(H.mkk.textContent!==k)H.mkk.textContent=k;
    noteTargetBox(at);
    showTargetSight(updateTargetSight(hudDt,targetPos),at.edge);
  } else {H.mk.hidden=true;clearTargetSight();}
  updateMark2();
  updateChase(); // the aircraft chased: its marker and its lines under the map (js/core/map-chase.js)
  updatePlaceRow(); // the place picked on the map: its lines under the map (js/core/map-places.js)
  if(MAP.on){if(MAP.vk!==navViewKey())placeNav();drawMap();}
}
