'use strict';
/* js/core/hud.js: Head-up display: instruments, warnings, coach pad, target marker. */
/* -------------------------------- HUD --------------------------------- */
const H={ias:$('h-ias'),gs:$('h-gs'),alt:$('h-alt'),vs:$('h-vs'),hdg:$('h-hdg'),brg:$('h-brg'),brgA:$('h-brgarrow'),dist:$('h-dist'),thr:$('h-thr'),rpm:$('h-rpm'),warn:$('warn'),mk:$('mk'),mkk:$('mk-k'),mks:$('mk-s'),hz:$('hz')};
let hudT=0;const HUD_EVERY_S=0.066; // the read-outs are redrawn at most this often (s of drawn frames)
function setNum(el,v,unit){el.firstChild.nodeValue=v;}
// Tachometer reading: idle is 890 rpm; below idle the engine is stopped or winding down and the needle falls to zero.
function rpmReadout(){
  const idle=0.12;
  const rpm=st.rpm>=idle?700+st.rpm*1600:st.rpm/idle*(700+idle*1600);
  return Math.round(rpm/10)*10;
}
// Line of sight to the target (js/core/target-sight.js): a hollow, dimmed marker and a mountain by the distance when
// terrain is in the way, with the altitude it shows from (not on the edge arrow).
let targetHint='';
function showTargetSight(hidden,edge){
  H.mk.classList.toggle('los-hidden',hidden);H.brg.classList.toggle('los-hidden',hidden);
  const hint=hidden&&!edge&&TARGET_SIGHT.clearFt!=null?'clear above '+TARGET_SIGHT.clearFt.toLocaleString('en-US')+' ft':'';
  if(hint!==targetHint){targetHint=hint;H.mks.textContent=hint;H.mks.hidden=!hint;}
}
function updateHUD(dt){
  hudT+=dt;if(hudT<HUD_EVERY_S)return;const hudDt=hudT;hudT=0;
  H.ias.firstChild.nodeValue=String(Math.round(st.ias*1.944));
  H.gs.textContent='GS '+Math.round(Math.hypot(st.vel.x,st.vel.z)*1.944);
  H.alt.firstChild.nodeValue=String(Math.max(0,Math.round((st.pos.y-2.2)*3.281/10)*10));
  const vsf=Math.round(st.vel.y*196.85/50)*50;H.vs.textContent='VS '+(vsf>0?'+':'')+vsf;
  H.hdg.textContent=String(Math.round(st.heading)).padStart(3,'0')+'°';
  H.thr.textContent=Math.round(st.throttle*100)+'%';H.rpm.textContent=String(rpmReadout());
  let w=null,red=false;
  if(!st.onWater&&st.stall&&st.airT>1)w='STALL';
  if(!st.onWater&&st.vel.y<-8&&st.pos.y-Math.max(0,terrainHeight(st.pos.x,st.pos.z))<120){w='PULL UP';red=true;}
  if(w){H.warn.hidden=false;H.warn.textContent=w;H.warn.className='warn'+(red?' red':'');}else H.warn.hidden=true;
  H.hz.hidden=camMode!==1;
  if(coachCmd&&mode==='fly'){$('coach').hidden=false;
    $('c-ins').style.transform=`translate(${coachCmd.roll*30}px,${coachCmd.pitch*30}px)`;
    $('c-you').style.transform=`translate(${userStick.roll*30}px,${userStick.pitch*30}px)`;
    $('c-you').hidden=!!coachCmd.flying;
    $('c-who').textContent=coachCmd.flying?'Instructor flying':'Match the yellow';
    $('thrghost').hidden=false;$('thrghost').style.bottom=`calc(6px + (100% - 12px) * ${clamp(coachCmd.throttle,0,1)})`;
  } else {$('coach').hidden=true;$('thrghost').hidden=true;}
  // target marker & bearing
  if(targetPos&&mode==='fly'){
    const dx=targetPos.x-st.pos.x,dz=targetPos.z-st.pos.z;const d=Math.hypot(dx,dz);
    const brg=(Math.atan2(dx,-dz)/D2R+360)%360;let rel=brg-st.heading;rel=((rel+540)%360)-180;
    H.brg.hidden=false;H.brgA.style.transform=`rotate(${rel}deg)`;H.dist.textContent=d>950?(d/1000).toFixed(1)+' km':Math.round(d)+' m';
    const p=_tmp.copy(targetPos);if(p.y===0)p.y=waveHeight(p.x,p.z,st.time)+3;p.project(camera);
    const W=innerWidth,Hh=innerHeight;let sx=(p.x*0.5+0.5)*W,sy=(-p.y*0.5+0.5)*Hh;const behind=p.z>1;
    const m=60;let edge=false;
    if(behind||sx<m||sx>W-m||sy<m||sy>Hh-m){edge=true;let vx=sx-W/2,vy=sy-Hh/2;if(behind){vx=-vx;vy=-vy;}if(Math.abs(vx)<1&&Math.abs(vy)<1)vy=1;
      const s=Math.min((W/2-m)/Math.abs(vx||1e-6),(Hh/2-m)/Math.abs(vy||1e-6));sx=W/2+vx*s;sy=Hh/2+vy*s;H.mk.style.setProperty('--a',(Math.atan2(vy,vx)/D2R+90)+'deg');}
    // on screen the marker is a pin: its stem ends on the target (translate -100%); at the edge an arrow, centred
    H.mk.hidden=false;H.mk.classList.toggle('edge',edge);H.mk.style.transform=`translate(${sx}px,${sy}px) translate(-50%,${edge?-50:-100}%)`;H.mkk.textContent=H.dist.textContent;
    showTargetSight(updateTargetSight(hudDt,targetPos),edge);
  } else {H.brg.hidden=true;H.mk.hidden=true;clearTargetSight();}
  if(MAP.on){if(MAP.pos&&MAP.vk!==innerWidth+'x'+innerHeight+(MAP.big?'L':''))placeNav();drawMap();}
}
