'use strict';
/* js/core/physics.js: Flight and float physics: state, reset, crash, the fixed-step integrator. */
/* ------------------------------ physics ------------------------------- */
const PHY={mass:1900,S:23.2,CL0:0.28,CLa:4.9,aStall:15*D2R,CD0:0.036,K:0.048,Tmax:8400,I:new THREE.Vector3(6800,10500,7600),rho:1.225};
const toBody=(x,y,z)=>new THREE.Vector3(x,y,z).add(MO);
const FLOAT_PTS=[];[-1.35,1.35].forEach(x=>{FLOAT_PTS.push(toBody(x,-2.15,-2.75),toBody(x,-2.30,-0.75),toBody(x,-2.12,1.45));});
const HARD_PTS=[{p:toBody(-7.25,1.15,-0.6),n:'wingtip'},{p:toBody(7.25,1.15,-0.6),n:'wingtip'},{p:toBody(0,-0.66,-0.5),n:'fuselage'},
  {p:toBody(0,0.45,5.85),n:'tail'},{p:toBody(0,-1.36,-3.42),n:'propeller'},{p:toBody(0,-0.2,-3.35),n:'nose'},{p:toBody(0,2.15,5.4),n:'fin'}];
const st={pos:new THREE.Vector3(),vel:new THREE.Vector3(),q:new THREE.Quaternion(),w:new THREE.Vector3(),
  throttle:0,rpm:0.12,flaps:0,flapPos:0,crashed:false,onWater:true,wet:0,airT:0,waterT:0,stall:false,alpha:0,beta:0,
  lastTouch:null,touchVS:0,airTLast:0,ay:0,time:0,ias:0,vs:0,agl:0,bank:0,pitch:0,heading:0,crashReason:'',maxG:1,g:1};
const input={pitch:0,roll:0,yaw:0};
const ctrl={pitch:0,roll:0,yaw:0}; // smoothed
const _v=new THREE.Vector3(),_f=new THREE.Vector3(),_u=new THREE.Vector3(),_r=new THREE.Vector3(),_vb=new THREE.Vector3(),_qi=new THREE.Quaternion(),
  F=new THREE.Vector3(),T=new THREE.Vector3(),_pw=new THREE.Vector3(),_rw=new THREE.Vector3(),_ww=new THREE.Vector3(),_vp=new THREE.Vector3(),_tmp=new THREE.Vector3(),_dq=new THREE.Quaternion(),_ax=new THREE.Vector3();
let events=[];

function resetPlane(x,z,heading){
  st.pos.set(x,2.3,z);st.vel.set(0,0,0);st.w.set(0,0,0);st.q.setFromAxisAngle(new THREE.Vector3(0,1,0),-heading);
  st.throttle=0;st.rpm=0.12;st.flaps=0;st.flapPos=0;st.crashed=false;st.onWater=true;st.airT=0;st.waterT=5;st.airTLast=0;st.lastTouch=null;st.crashReason='';st.maxG=1;
  spray.clear();foam.clear();setThrottle(0);updateFlapsUI();
}
function crash(reason){if(st.crashed)return;st.crashed=true;st.crashReason=reason;events.push({type:'crash',reason});
  for(let i=0;i<160;i++)spray.emit(st.pos.x+(Math.random()-0.5)*6,Math.max(st.pos.y,0.2),st.pos.z+(Math.random()-0.5)*6,(Math.random()-0.5)*14,4+Math.random()*12,(Math.random()-0.5)*14,1.2,4,1.6+Math.random(),0.92,0.95,0.97,0.8,9.8,0.6);
  sfx.splash(1);}

function physicsStep(dt){
  st.time+=dt;
  if(st.crashed){st.vel.multiplyScalar(Math.exp(-2*dt));st.w.multiplyScalar(Math.exp(-3*dt));st.pos.addScaledVector(st.vel,dt);
    const wh=waveHeight(st.pos.x,st.pos.z,st.time);st.pos.y=lerp(st.pos.y,Math.max(wh-0.6,terrainHeight(st.pos.x,st.pos.z)+0.5),1-Math.exp(-1.5*dt));return;}
  const q=st.q;_qi.copy(q).invert();
  _f.set(0,0,-1).applyQuaternion(q);_u.set(0,1,0).applyQuaternion(q);_r.set(1,0,0).applyQuaternion(q);
  _vb.copy(st.vel).applyQuaternion(_qi);
  const V=st.vel.length(),uF=-_vb.z;
  const alpha=V>2?Math.atan2(-_vb.y,Math.max(uF,0.5)):0;
  const beta=V>2?Math.atan2(_vb.x,Math.max(Math.abs(uF),1)):0;
  st.alpha=alpha;st.beta=beta;
  const qd=0.5*PHY.rho*V*V;
  st.flapPos+=clamp(st.flaps-st.flapPos,-dt*0.6,dt*0.6);
  const fp=st.flapPos;
  const flapCL=fp<=1?fp*0.38:0.38+(fp-1)*0.27;
  const a=alpha+2*D2R;const aS=PHY.aStall-fp*1.2*D2R;
  const CLlin=PHY.CL0+flapCL+PHY.CLa*a;const CLmax=PHY.CL0+flapCL+PHY.CLa*aS;
  let CL=CLlin;const stalled=a>aS;
  if(stalled)CL=Math.max(CLmax-(a-aS)*3.4,0.85*Math.sin(2*a));
  else if(a<-12*D2R)CL=Math.min(-0.6,0.85*Math.sin(2*a));
  st.stall=a>aS-2.5*D2R;
  const CD=PHY.CD0+PHY.K*CL*CL+fp*0.022+(stalled?0.9*Math.sin(a)**2:0);
  F.set(0,-PHY.mass*9.81,0);T.set(0,0,0);
  if(V>0.5){
    _v.copy(st.vel).divideScalar(V);
    _tmp.crossVectors(_r,_v).normalize();
    F.addScaledVector(_tmp,qd*PHY.S*CL);
    F.addScaledVector(_v,-qd*PHY.S*CD);
    F.addScaledVector(_r,-qd*PHY.S*0.85*beta);
  }
  // engine
  const rpmT=0.12+0.88*st.throttle;st.rpm+=(rpmT-st.rpm)*(1-Math.exp(-dt/(rpmT>st.rpm?0.9:0.6)));
  const r01=(st.rpm-0.12)/0.88;
  const thrust=PHY.Tmax*(0.025+0.975*r01)*Math.max(0.12,1-Math.max(uF,0)/96);
  F.addScaledVector(_f,thrust);

  // water contact (floats)
  let wetPts=0;const t=st.time;
  _ww.copy(st.w).applyQuaternion(q);
  let maxDepth=0;
  for(let i=0;i<FLOAT_PTS.length;i++){
    _rw.copy(FLOAT_PTS[i]).applyQuaternion(q);_pw.copy(_rw).add(st.pos);
    const h=waveHeight(_pw.x,_pw.z,t);const depth=h-_pw.y;
    const ground=terrainHeight(_pw.x,_pw.z);
    _vp.crossVectors(_ww,_rw).add(st.vel);
    if(ground>_pw.y-0.02){ // touching ground / beach
      const sp=_vp.length();
      if(sp>4.5){crash(ground>h?'Ran aground at speed':'Floats struck the bottom');return;}
      const pen=ground-_pw.y+0.02;_tmp.set(0,pen*60000-_vp.y*6000,0);
      _tmp.x=-_vp.x*1800;_tmp.z=-_vp.z*1800;
      F.add(_tmp);_tmp.crossVectors(_rw,_tmp);T.add(_tmp);
    }
    if(depth>0){
      wetPts++;if(depth>maxDepth)maxDepth=depth;
      const d=Math.min(depth,0.75);const sub=d/0.3;
      const vf=_vp.dot(_f),vl=_vp.dot(_r);
      let fy=14000*d-3000*_vp.y;
      if(vf>0)fy+=sub*0.85*vf*vf*Math.min(1,0.4+vf/25);
      const df=-Math.sign(vf)*sub*(14*Math.abs(vf)+6.5*vf*vf*Math.exp(-Math.abs(vf)/10))*(1+1.6*(1-r01));
      const dl=-sub*(900*vl+350*vl*Math.abs(vl));
      _tmp.set(0,fy,0).addScaledVector(_f,df).addScaledVector(_r,dl);
      F.add(_tmp);
      const tq=_v.crossVectors(_rw,_tmp);T.add(tq);
      // spray & wake
      if(Math.random()<0.5&&Math.abs(vf)>3){
        const sp=Math.abs(vf);const sideX=_r.x*(i<3?-1:1),sideZ=_r.z*(i<3?-1:1);
        const k=Math.random();
        if(sp>6&&(i%3)<2)spray.emit(_pw.x,h+0.05,_pw.z,sideX*sp*0.22+st.vel.x*0.35,1.5+sp*0.18*k,sideZ*sp*0.22+st.vel.z*0.35,0.5,2.2,0.7+k*0.6,0.95,0.97,1.0,0.55*Math.min(1,sp/18),9.8,1.2);
        if((i%3)===2)foam.emit(_pw.x+(Math.random()-0.5),h+0.08,_pw.z+(Math.random()-0.5),sideX*0.6,0,sideZ*0.6,1.4,4.5+sp*0.15,6+Math.random()*4,0.92,0.95,0.97,0.30,0,0.5);
      }
    }
  }
  // airframe strike detection
  for(const hp of HARD_PTS){_rw.copy(hp.p).applyQuaternion(q);_pw.copy(_rw).add(st.pos);
    const g=terrainHeight(_pw.x,_pw.z);if(g>_pw.y){crash(hp.n==='wingtip'?'Wingtip hit the terrain':'Collided with terrain');return;}
    const h=waveHeight(_pw.x,_pw.z,t);if(h>_pw.y+0.05&&V>6){crash(hp.n==='wingtip'?'Wingtip caught the water':hp.n==='propeller'?'Propeller struck the water':'Nosed into the water');return;}}

  const wasAir=!st.onWater;
  st.onWater=wetPts>0;
  if(st.onWater){st.waterT+=dt;st.airT=0;}else{st.airT+=dt;st.waterT=0;}
  if(st.onWater&&wasAir&&st.airTLast>1.5){
    st.touchVS=st.vel.y;st.lastTouch={x:st.pos.x,z:st.pos.z,vs:st.vel.y,ias:V,time:st.time,pitch:st.pitch,bank:st.bank};
    events.push({type:'touchdown',...st.lastTouch});
    sfx.splash(Math.min(1,-st.vel.y/3+0.3));
    if(st.vel.y<-4.2){crash('Hard landing — '+Math.round(-st.vel.y*196.85)+' ft/min');return;}
    if(st.pitch<-5*D2R&&V>18){crash('Floats dug in — nose-down touchdown');return;}
    for(let k=0;k<40;k++){const a=Math.random()*6.28;spray.emit(st.pos.x+Math.cos(a)*2,0.2,st.pos.z+Math.sin(a)*2,Math.cos(a)*3+st.vel.x*0.3,2+Math.random()*3,Math.sin(a)*3+st.vel.z*0.3,0.8,3,1.2,0.95,0.97,1,0.5,9.8,0.8);}
  }
  if(!st.onWater&&st.airT>0.02)st.airTLast=st.airT;
  if(st.onWater&&st.waterT>2)st.airTLast=0;

  // angular dynamics (body frame)
  const eff=Math.min(qd/1200,1.8);
  const wash=r01*0.38;const effT=eff+wash;
  const effD=Math.min(Math.sqrt(qd)/35,1.6)+0.06;
  const onW=st.onWater?1:0;
  const pc=ctrl.pitch,rc=ctrl.roll;let yc=ctrl.yaw;
  if(!st.onWater)yc+=rc*0.22;
  const w=st.w;
  const bankR=-Math.asin(clamp(_r.y,-1,1));
  let dpx;
  const trimA=0.03-fp*0.035;
  if(st.onWater){dpx=pc*3.75*effT-7.0*(alpha-trimA)*eff-3.4*w.x*effD;}
  else{
    // in the air the stick commands pitch rate (holds attitude when centred), with turn compensation and a real stall break
    const bk=clamp(bankR,-1.2,1.2);
    const qT=pc*0.42+9.81/Math.max(V,20)*Math.sin(bk)*Math.tan(bk);
    const aOver=a-(aS-0.5*D2R),aUnder=-12*D2R-a;
    dpx=(qT-w.x)*5.5*Math.min(effT,1.2)-1.2*(alpha-trimA)*eff-(aOver>0?14*aOver*eff:0)+(aUnder>0?10*aUnder*eff:0)-0.6*w.x*effD;
  }
  // roll: stick/tilt commands a bank angle (assisted), physics does the rest
  const bankT=st.onWater?0:rc*60*D2R;
  let dpz=-(bankT-bankR)*4.0*Math.min(eff,1.2)-4.6*w.z*effD+0.8*beta*eff;

  let dpy=-yc*1.5*effT-3.6*beta*eff-2.6*w.y*effD;
  if(st.onWater){const steer=clamp(ctrl.yaw+ctrl.roll*0.9,-1,1);const gsp=Math.hypot(st.vel.x,st.vel.z);dpy+=-steer*0.95*Math.min(1,0.25+gsp/6)*(gsp<20?1:0.4);}
  // torques from water / ground
  _tmp.copy(T).applyQuaternion(_qi);
  dpx+=_tmp.x/PHY.I.x;dpy+=_tmp.y/PHY.I.y;dpz+=_tmp.z/PHY.I.z;
  w.x+=dpx*dt;w.y+=dpy*dt;w.z+=dpz*dt;
  const wl=w.length();if(wl>1e-6){_ax.copy(w).divideScalar(wl);_dq.setFromAxisAngle(_ax,wl*dt);q.multiply(_dq).normalize();}
  // linear
  const acc=_tmp.copy(F).divideScalar(PHY.mass);
  st.g=(acc.dot(_u)+9.81*_u.y)/9.81;st.ay+=(acc.y-st.ay)*Math.min(1,dt*20);
  st.vel.addScaledVector(acc,dt);
  st.pos.addScaledVector(st.vel,dt);
  if(st.pos.y>9000){st.pos.y=9000;st.vel.y=Math.min(0,st.vel.y);}
  // derived
  st.ias=V;st.vs=st.vel.y;st.bank=bankR;st.pitch=Math.asin(clamp(_f.y,-1,1));
  st.heading=(Math.atan2(_f.x,-_f.z)/D2R+360)%360;
}
