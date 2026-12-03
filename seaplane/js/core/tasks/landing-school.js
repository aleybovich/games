'use strict';
/* js/core/tasks/landing-school.js: Built-in task: landing school (instructor autopilot and live coaching). */
/* ---------------- Landing school: instructor autopilot + live coaching ---------------- */
const GS_ANG=4.5*D2R, V_APP=63;
function findApproach(r){
  for(let t=0;t<80;t++){
    const c=findWater(START.x,START.z,600,4500,90,r);if(!c)continue;
    const a0=r()*Math.PI*2;
    for(let k=0;k<24;k++){
      const ang=a0+k*Math.PI/12;const dir=new THREE.Vector3(Math.sin(ang),0,-Math.cos(ang));const side=new THREE.Vector3(Math.cos(ang),0,Math.sin(ang));
      let ok=true;
      for(let s=-700;s<=550&&ok;s+=50){for(const o of [-35,0,35]){if(terrainHeight(c.x+dir.x*s+side.x*o,c.z+dir.z*s+side.z*o)>-2.5){ok=false;break;}}}
      for(let s=-3300;s<-700&&ok;s+=100){const hT=-s*Math.tan(GS_ANG);for(const o of [-150,0,150]){if(terrainHeight(c.x+dir.x*s+side.x*o,c.z+dir.z*s+side.z*o)>hT-70){ok=false;break;}}}
      if(ok)return {td:c.clone(),dir,side,hdg:ang};
    }
  }
  return null;
}
function addGate(pos,dir,w,h){const g=new THREE.Group();
  const m=new THREE.MeshStandardMaterial({color:lin(0x6fe0ff),emissive:lin(0x2fb8e0),emissiveIntensity:0.9,transparent:true,opacity:0.75,roughness:0.4});
  const t=0.7;[[0,h/2,w,t],[0,-h/2,w,t],[w/2,0,t,h],[-w/2,0,t,h]].forEach(([x,y,ww,hh])=>{const b=new THREE.Mesh(new THREE.BoxGeometry(ww,hh,t),m);b.position.set(x,y,0);g.add(b);});
  g.position.copy(pos);g.lookAt(_tmp.copy(pos).add(dir));MAP.marks.push({k:'gate',x:pos.x,z:pos.z,o:g});return track(g);}
function placeAirborne(pos,hdg,speed){
  st.pos.copy(pos);st.q.setFromAxisAngle(new THREE.Vector3(0,1,0),-hdg);st.vel.set(Math.sin(hdg),0,-Math.cos(hdg)).multiplyScalar(speed);
  st.w.set(0,0,0);st.ias=speed;st.onWater=false;st.airT=10;st.airTLast=10;st.waterT=0;st.crashed=false;st.lastTouch=null;st.rpm=0.35;st.flaps=0;st.flapPos=0;updateFlapsUI();
  spray.clear();foam.clear();camInit=false;updateChunks(st.pos,40);}
function approachGeo(L){const rx=st.pos.x-L.td.x,rz=st.pos.z-L.td.z;const along=rx*L.dir.x+rz*L.dir.z;
  return {d:-along,xt:rx*L.side.x+rz*L.side.z,h:Math.max(0,st.pos.y-2.2),hT:Math.max(0,-along*Math.tan(GS_ANG))};}
const wrapA=a=>{while(a>Math.PI)a-=2*Math.PI;while(a<-Math.PI)a+=2*Math.PI;return a;};
// The instructor: works out exactly what a good pilot would do this instant, and why.
function instructor(L,s,dt){
  const g=approachGeo(L),kt=st.ias*1.944,gsp=Math.hypot(st.vel.x,st.vel.z);
  const o={pitch:0,roll:0,yaw:0,throttle:st.throttle,flaps:st.flaps,stage:'',doTxt:'',why:''};
  const hdgNow=st.heading*D2R;
  if(!st.onWater){
    const want=L.hdg-clamp(g.xt*0.012,-0.5,0.5);const herr=wrapA(want-hdgNow);
    o.roll=clamp(herr*2.4,-25*D2R,25*D2R)/(60*D2R);
  } else o.roll=clamp(wrapA(L.hdg-hdgNow)*1.5,-0.5,0.5);
  if(s.hHold==null)s.hHold=g.h;
  if(!s.captured&&g.h>=g.hT-4&&g.d<4000)s.captured=true;
  let vt=null,thr=null;
  const spdHold=Vt=>{s.i=clamp((s.i||0)+(Vt-kt)*0.006*dt,-0.3,0.3);return clamp(0.3+(Vt-kt)*0.05+s.i,0.05,0.95);};
  if(st.onWater){
    o.stage=gsp<3.5?'stopped':'rollout';thr=0;o.pitch=clamp((2*D2R-st.pitch)*3,-0.3,0.3);
    o.doTxt=gsp<3.5?'Stopped. Nicely done.':'Power at idle, stick a touch back. Let the water slow you down.';
    o.why='Keeping the nose up stops the float bows digging in.';
  } else if(g.h<6&&g.d<900&&g.d>-500){
    o.stage='flare';thr=0;vt=-0.4-0.07*g.h;
    o.doTxt='Flare: power to idle and ease the nose up a few degrees.';o.why='This flattens the descent so the floats kiss the water instead of slapping it.';
  } else if(st.flaps<1&&kt>82){
    o.stage='slow';thr=0.12;vt=clamp((s.hHold-g.h)*0.15,-2,2);
    o.doTxt='Power back to about 12%. Hold your height with small nudges.';o.why='We need to slow below 82 kt before the flaps can come out.';
  } else if(st.flaps<1){
    o.stage='flaps15';o.flaps=1;thr=0.1;vt=clamp((s.hHold-g.h)*0.15,-2,2);
    o.doTxt='Flaps 15.';o.why='Flaps curve the wing: more lift at low speed, plus drag that helps you slow down.';
  } else if(st.flaps<2&&kt>74){
    o.stage='slow2';thr=0.08;vt=clamp((s.hHold-g.h)*0.15,-2,2);
    o.doTxt='Power almost to idle. Hold height and let her slow to 74 kt.';o.why='Slower means a shorter, gentler touchdown.';
  } else if(st.flaps<2){
    o.stage='flaps30';o.flaps=2;thr=spdHold(V_APP);vt=s.captured?null:clamp((s.hHold-g.h)*0.15,-2,2);
    o.doTxt='Flaps 30 (full).';o.why='Full flaps let you fly slower and give a nose-down view of the water ahead.';
  } else if(!s.captured){
    o.stage='hold';thr=spdHold(V_APP);vt=clamp((s.hHold-g.h)*0.15,-2,2);
    o.doTxt='Hold this height. Wait for the cyan gates to line up with you.';o.why='We join the glide path from below, then start down.';
  } else {
    o.stage=g.d<450?'short':'glide';thr=spdHold(V_APP);
    o.doTxt=g.d<450?'Short final: small corrections only, wings level, 63 kt.':'Nose sets your descent, power sets your speed. Fly through the gates at 63 kt.';
    o.why=g.d<450?'Aim to touch down between the first buoys.':'A 4.5° slope means sinking about 500 ft/min.';
  }
  if(!st.onWater){
    if(vt==null)vt=-gsp*Math.tan(GS_ANG)+clamp((g.hT-g.h)*0.1,-2,2);
    o.pitch=clamp((vt-st.vel.y)*0.14-st.w.x*0.5,-0.55,0.55);
    if(o.stage==='flare'&&st.pitch>9*D2R)o.pitch=Math.min(o.pitch,0);
  }
  if(thr!=null)o.throttle=thr;
  o.g=g;o.kt=kt;return o;
}
// what to tell a student, given what they are actually doing vs. the instructor's plan
function coachCue(o){
  const g=o.g,kt=o.kt;
  if(st.onWater)return o.doTxt;
  if(o.stage==='flare')return o.doTxt;
  if(Math.abs(g.xt)>45)return (g.xt>0?'Bank gently LEFT':'Bank gently RIGHT')+' to line up with the buoys.';
  if(o.flaps!==st.flaps)return o.flaps>st.flaps?'Tap Flaps now ('+['0°','15°','30°'][o.flaps]+'). '+o.why:'Flaps up a notch.';
  if(Math.abs(o.throttle-st.throttle)>0.15)return (o.throttle>st.throttle?'More power':'Less power')+': move the lever to the magenta mark ('+Math.round(o.throttle*100)+'%).';
  const tgt=st.flaps===2?V_APP:74;
  if(kt>tgt+10)return 'Too fast ('+Math.round(kt)+' kt). Less power, nose up slightly.';
  if(kt<tgt-7)return 'Too slow ('+Math.round(kt)+' kt)! Add power, lower the nose a little.';
  if(o.stage==='glide'||o.stage==='short'){
    if(g.h>g.hT+20)return 'High: lower the nose a little to come down onto the gates.';
    if(g.h<g.hT-20)return 'Low: raise the nose a touch and add a bit of power.';
  }
  return o.doTxt;
}
registerTask({id:'school',title:'Landing school',tag:'Study',brief:'An instructor flies a full approach and landing while you watch the controls, then coaches you through your own.',
  start(ctx){
    let L=findApproach(ctx.rand);if(!L)L={td:new THREE.Vector3(0,0,-900),dir:new THREE.Vector3(0,0,-1),side:new THREE.Vector3(1,0,0),hdg:0};
    this.L=L;
    for(let i=0;i<6;i++){const a=-60+i*60;[-1,1].forEach(sd=>{const q=L.td.clone().addScaledVector(L.dir,a).addScaledVector(L.side,sd*28);ctx.world.addBuoy(q.x,q.z,i===0?'yellow':'red',1.3);});}
    [1700,1300,950,650,400,220].forEach(d=>{const p=L.td.clone().addScaledVector(L.dir,-d);p.y=d*Math.tan(GS_ANG)+2.2;ctx.world.addGate(p,L.dir,46,22);});
    this.reset(ctx);this.demo=true;this.help=false;this.s={};this.stageSeen='';
    ctx.autopilot(dt=>{const o=instructor(this.L,this.s,dt);this.o=o;return o;});
    ctx.action('TRY IT',()=>this.startPractice(ctx));
  },
  reset(ctx){const L=this.L;const p=L.td.clone().addScaledVector(L.dir,-3000);p.y=180;ctx.placeAirborne(p,L.hdg,46);setThrottle(0.4);this.s={};this.touched=false;},
  startPractice(ctx){this.demo=false;this.help=false;this.reset(ctx);ctx.autopilot(null);ctx.toast('You have control');
    ctx.action('HELP',()=>this.toggleHelp(ctx));},
  toggleHelp(ctx){this.help=!this.help;
    if(this.help){ctx.autopilot(dt=>{const o=instructor(this.L,this.s,dt);this.o=o;return o;});ctx.action('MINE',()=>this.toggleHelp(ctx));ctx.toast('Instructor has control');}
    else{ctx.autopilot(null);ctx.action('HELP',()=>this.toggleHelp(ctx));ctx.toast('You have control');}},
  update(ctx,dt){
    const L=this.L;
    const o=(this.demo||this.help)?this.o:instructor(L,this.s,dt);
    if(!o)return;this.o=o;
    const g=o.g;
    ctx.coach({pitch:o.pitch,roll:o.roll,throttle:o.throttle,flying:this.demo||this.help});
    ctx.target(g.d>250?L.td.clone().addScaledVector(L.dir,-Math.max(0,g.d-600)).setY(Math.max(0,g.d-600)*Math.tan(GS_ANG)+2.2):L.td);
    const info=' ('+Math.round(o.kt)+' kt, aim '+(st.flaps===2?V_APP:st.flaps===1?74:'under 82')+')';
    if(this.demo){
      if(o.stage!==this.stageSeen){this.stageSeen=o.stage;if(o.stage==='flaps15'||o.stage==='flaps30')showToast(o.stage==='flaps15'?'Flaps 15°':'Flaps 30°');}
      ctx.objective('Landing school · watch the instructor',o.doTxt+' '+o.why+(st.onWater?'':info),null);
      if(o.stage==='stopped'&&!this.doneT)this.doneT=ctx.time;
      if(this.doneT&&ctx.time-this.doneT>3){this.doneT=null;this.startPractice(ctx);}
      return;
    }
    // practice
    const lt=st.lastTouch;
    if(lt&&!this.touched){this.touched=true;const rel=new THREE.Vector3(lt.x-L.td.x,0,lt.z-L.td.z);this.tAlong=rel.dot(L.dir);this.tOff=rel.dot(L.side);this.tVS=lt.vs;}
    if(this.touched&&st.onWater&&Math.hypot(st.vel.x,st.vel.z)<3.5){
      const inLane=this.tAlong>-120&&this.tAlong<360&&Math.abs(this.tOff)<30;
      ctx.complete(inLane?'Landed in the lane. You flew that approach yourself.':'Safe landing, just outside the buoy lane. Try again and aim for the yellow buoys.',
        [['Sink rate',fpm(this.tVS)+' fpm'],['Off centre',Math.abs(this.tOff).toFixed(0)+' m'],['Rating',this.tVS>-1.5?'Smooth':this.tVS>-2.8?'Firm':'Hard']]);return;}
    if(!st.onWater&&g.d<-700){ctx.toast('Overshot the lane. Resetting the approach.');this.reset(ctx);return;}
    ctx.objective('Landing school · '+(this.help?'instructor flying':'you have control'),(this.help?o.doTxt:'Instructor: '+coachCue(o))+(st.onWater?'':info),null);
  },
  end(ctx){ctx.autopilot(null);ctx.coach(null);}
});
