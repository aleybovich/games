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
/* The target marker yields to the HUD's boxes: where it would sit on the instruments, the objective panel, the nav map,
   a button or another panel, it fades out (class under-hud); those show the target in their own way. The boxes'
   places and the marker's size are read a few times a second (MARKER_YIELD.everyS), not on every update. */
const MARKER_YIELD={everyS:0.25,sinceS:Infinity,n:0,box:new Float32Array(4*32),w:40,h:40,under:false,
  selector:'.tl .inst,#slot-left>*,#slot-top-center>*,#obj,.tr .btn,#nav,.toast.on,#slot-card>*,#coach,.thr,.br .btn,#slot-bottom-left>*,#slot-bottom>*'};
function readMarkerBlockers(){
  const y=MARKER_YIELD,max=y.box.length/4;y.n=0;
  for(const el of document.querySelectorAll(y.selector)){
    if(y.n>=max)break;
    const r=el.getBoundingClientRect();if(!r.width||!r.height)continue; // hidden
    const i=4*y.n++;y.box[i]=r.left;y.box[i+1]=r.top;y.box[i+2]=r.right;y.box[i+3]=r.bottom;
  }
  if(H.mk.offsetWidth){y.w=H.mk.offsetWidth;y.h=H.mk.offsetHeight;}
  if(MARK2.el.offsetWidth){MARK2.w=MARK2.el.offsetWidth;MARK2.h=MARK2.el.offsetHeight;}
}
// Does the box l..r, t..b overlap one of the n boxes in box (left, top, right, bottom each)?
function overBoxes(box,n,l,t,r,b){
  for(let i=0;i<4*n;i+=4)if(l<box[i+2]&&r>box[i]&&t<box[i+3]&&b>box[i+1])return true;
  return false;
}
// Would the marker cover a HUD box? (sx, sy): the foot of its pin, or the middle of the edge arrow.
function markerOverHud(sx,sy,edge){
  const y=MARKER_YIELD;
  return overBoxes(y.box,y.n,sx-y.w/2,edge?sy-y.h/2:sy-y.h,sx+y.w/2,edge?sy+y.h/2:sy);
}
function yieldMarker(sx,sy,edge,dt){
  const y=MARKER_YIELD;
  y.sinceS+=dt;if(y.sinceS>=y.everyS){y.sinceS=0;readMarkerBlockers();}
  const under=markerOverHud(sx,sy,edge);
  if(under!==y.under){y.under=under;H.mk.classList.toggle('under-hud',under);}
}
/* The second mark (sim.map.setMark): a pin in its own colour beside the target marker, or an arrow at the screen's
   edge. It is often the only sign of people who need help, so it does not fade under the HUD's boxes as the target
   marker does (on a phone held upright the nav map stands on the horizon ahead, where it would vanish): where it would
   cover a box, or the target marker, it moves up or down just clear of it, keeping its place across the screen (the
   direction); it fades (under-hud) only where no height is free. An edge arrow stays whole on the screen. */
const MARK2={el:$('mk2'),k:$('mk2-k'),pos:null,v:new THREE.Vector3(),under:false,kind:'',w:120,h:40,
  box:new Float32Array(MARKER_YIELD.box.length+4),n:0,gapPx:4,screenPx:8};
const TARGET_BOX={on:false,l:0,t:0,r:0,b:0}; // the target marker where it shows (not under a box), for the second mark
SIM.on('map:mark',m=>{MARK2.pos=m;});
function noteTargetBox(sx,sy,edge){
  const y=MARKER_YIELD,b=TARGET_BOX;b.on=!y.under;
  b.l=sx-y.w/2;b.r=sx+y.w/2;b.t=edge?sy-y.h/2:sy-y.h;b.b=edge?sy+y.h/2:sy;
}
// The boxes the second mark keeps clear of: the HUD's boxes and the target marker while it shows.
function fillMark2Boxes(){
  const y=MARKER_YIELD,m=MARK2;m.box.set(y.box.subarray(0,4*y.n));m.n=y.n;
  const b=TARGET_BOX;if(targetPos&&b.on){const i=4*m.n++;m.box[i]=b.l;m.box[i+1]=b.t;m.box[i+2]=b.r;m.box[i+3]=b.b;}
}
/* The height for the second mark at sx: sy itself when it covers no box, else the nearest height just above or below a
   box in its way that covers none and stays on the screen; NaN when there is none. up, down: how far its box reaches
   above and below sy. */
function mark2Height(sx,sy,up,down){
  const m=MARK2,l=sx-m.w/2,r=sx+m.w/2,lo=m.screenPx+up,hi=innerHeight-m.screenPx-down;
  if(!overBoxes(m.box,m.n,l,sy-up,r,sy+down))return sy;
  let best=NaN;
  for(let i=0;i<4*m.n;i+=4){
    if(!(l<m.box[i+2]&&r>m.box[i]))continue;
    for(let k=0;k<2;k++){
      const y=k?m.box[i+1]-m.gapPx-down:m.box[i+3]+m.gapPx+up;
      if(y<lo||y>hi||Math.abs(y-sy)>=Math.abs(best-sy))continue;
      if(!overBoxes(m.box,m.n,l,y-up,r,y+down))best=y;
    }
  }
  return best;
}
function updateMark2(){
  const m=MARK2.pos,el=MARK2.el;
  if(!m||mode!=='fly'){el.hidden=true;return;}
  const d=Math.hypot(m.x-st.pos.x,m.z-st.pos.z);
  const p=MARK2.v.set(m.x,m.y,m.z);if(p.y===0)p.y=waveHeight(p.x,p.z,st.time)+3;p.project(camera);
  const W=innerWidth,Hh=innerHeight,edgeM=60;let sx=(p.x*0.5+0.5)*W,sy=(-p.y*0.5+0.5)*Hh,edge=false;const behind=p.z>1;
  if(behind||sx<edgeM||sx>W-edgeM||sy<edgeM||sy>Hh-edgeM){edge=true;let vx=sx-W/2,vy=sy-Hh/2;if(behind){vx=-vx;vy=-vy;}if(Math.abs(vx)<1&&Math.abs(vy)<1)vy=1;
    const s=Math.min((W/2-edgeM)/Math.abs(vx||1e-6),(Hh/2-edgeM)/Math.abs(vy||1e-6));sx=W/2+vx*s;sy=Hh/2+vy*s;el.style.setProperty('--a',(Math.atan2(vy,vx)/D2R+90)+'deg');
    sx=clamp(sx,MARK2.w/2+MARK2.screenPx,W-MARK2.w/2-MARK2.screenPx);} // the arrow's label stays on the screen
  if(!targetPos){const y=MARKER_YIELD;y.sinceS+=HUD_EVERY_S;if(y.sinceS>=y.everyS){y.sinceS=0;readMarkerBlockers();}} // no target marker to keep the boxes read
  fillMark2Boxes();
  const clearY=mark2Height(sx,sy,edge?MARK2.h/2:MARK2.h,edge?MARK2.h/2:0),under=Number.isNaN(clearY);if(!under)sy=clearY;
  el.hidden=false;el.classList.toggle('edge',edge);
  if(m.kind!==MARK2.kind){MARK2.kind=m.kind;el.classList.toggle('help',m.kind==='help');}
  el.style.transform=`translate(${sx}px,${sy}px) translate(-50%,${edge?-50:-100}%)`;
  const k=(m.label?m.label+' · ':'')+(d>950?(d/1000).toFixed(1)+' km':Math.round(d)+' m');if(MARK2.k.textContent!==k)MARK2.k.textContent=k;
  if(under!==MARK2.under){MARK2.under=under;el.classList.toggle('under-hud',under);}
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
    const p=_tmp.copy(targetPos);if(p.y===0)p.y=waveHeight(p.x,p.z,st.time)+3;p.project(camera);
    const W=innerWidth,Hh=innerHeight;let sx=(p.x*0.5+0.5)*W,sy=(-p.y*0.5+0.5)*Hh;const behind=p.z>1;
    const m=60;let edge=false;
    if(behind||sx<m||sx>W-m||sy<m||sy>Hh-m){edge=true;let vx=sx-W/2,vy=sy-Hh/2;if(behind){vx=-vx;vy=-vy;}if(Math.abs(vx)<1&&Math.abs(vy)<1)vy=1;
      const s=Math.min((W/2-m)/Math.abs(vx||1e-6),(Hh/2-m)/Math.abs(vy||1e-6));sx=W/2+vx*s;sy=Hh/2+vy*s;H.mk.style.setProperty('--a',(Math.atan2(vy,vx)/D2R+90)+'deg');}
    // on screen the marker is a pin: its stem ends on the target (translate -100%); at the edge an arrow, centred
    H.mk.hidden=false;H.mk.classList.toggle('edge',edge);H.mk.style.transform=`translate(${sx}px,${sy}px) translate(-50%,${edge?-50:-100}%)`;const k=d>950?(d/1000).toFixed(1)+' km':Math.round(d)+' m';if(H.mkk.textContent!==k)H.mkk.textContent=k;
    yieldMarker(sx,sy,edge,hudDt);noteTargetBox(sx,sy,edge);
    showTargetSight(updateTargetSight(hudDt,targetPos),edge);
  } else {H.mk.hidden=true;clearTargetSight();}
  updateMark2();
  if(MAP.on){if(MAP.pos&&MAP.vk!==innerWidth+'x'+innerHeight+(MAP.big?'L':''))placeNav();drawMap();}
}
