// The root is relative to a standing bind pose. Angles are local Rz Ry Rx.
export const MOVES = {
  aimGun:     {loop:true,  seconds:3.6,  travel:0},
  fireGun:    {loop:true,  seconds:.75,  travel:0},
  watchSky:   {loop:true,  seconds:5.6,  travel:0},
  pilotDrone: {loop:true,  seconds:3.8,  travel:0},
  handLaunch: {loop:false, seconds:4.65, travel:0},
  cheer:      {loop:false, seconds:2.1,  travel:0}
};

export function pose(move,t,out={}) {
  const {sin,cos,atan2,hypot,acos,PI}=Math;
  const clamp=x=>Math.max(0,Math.min(1,x));
  t=clamp(t);
  if(MOVES[move].loop&&t===1)t=0;
  const a=t*2*PI;
  const ease=(lo,hi)=>{const x=clamp((t-lo)/(hi-lo));return x*x*(3-2*x)};
  const aim=move==='aimGun'||move==='fireGun', watch=move==='watchSky';
  const pilot=move==='pilotDrone', launch=move==='handLaunch';
  const cheer=move==='cheer', recoil=move==='fireGun'?Math.pow(.5-.5*cos(5*a),4):0;
  const scan=.69*sin(a), reach=ease(.07,.32)-ease(.43,.67);
  const signal=ease(.71,.93),raise=ease(.13,.39)-ease(.66,.97);
  const step=ease(.66,.93), dip=ease(0,.105)-ease(.565,.67);
  let h=.96,z=0,bend=0,nod=0,turn=0;
  if(aim){
    h=.928+.003*sin(a)-.004*recoil;
    bend=.212+.009*cos(a)-.029*recoil;
    nod=-.22+.02*sin(a)+.044*recoil;
    turn=.024*sin(a);
  }
  if(watch){h=.951+.003*cos(a);turn=scan;nod=-.424+.073*cos(2*a)}
  if(pilot){h=.528;bend=.181+.016*cos(a);nod=.091+.04*sin(a);turn=.122*sin(a)}
  if(launch){
    h-=.069*dip+.343*reach+.057*(ease(.64,.735)-ease(.85,.95));
    z=-.16*reach-.49*step;
    bend=.613*reach+.05*dip;
    nod=.284*reach-.371*signal;
    turn=.125*reach-.28*signal;
  }
  if(cheer){
    h-=.119*(ease(0,.13)-ease(.14,.35))+.048*(ease(.69,.81)-ease(.82,1));
    bend=.158*(ease(0,.14)-ease(.15,.33))-.098*raise;
    nod=-.246*raise;
  }
  const j=out.joints={};
  function put(n,x=0,y=0,r=0){j[n]=[x,y,r]}
  put('hips');put('spine',bend*.57);put('chest',bend*.43);
  put('neck',nod*.44,turn*.43);put('head',nod*.56,turn*.57);
  out.yaw=0;
  // A rolling toe during the kneel, a fixed goal during each planted phase.
  const feet=[];
  for(const s of [1,-1]){
    let lift=0,front=0,pitch=0;
    if(pilot)front=.484;
    if(launch){
      const back=ease(.68+(s===1?0:.128),.808+(s===1?0:.128));
      const shift=ease(.04,.254)-ease(.46,.66);
      front=-.49*back;
      lift=.103*sin(PI*back)**2;
      if(s<0){
        pitch=1.33*reach;
        front+=-.861*shift+.192*(1-cos(pitch))+.08*sin(pitch);
        lift+=.163*sin(PI*shift)**2;
      }
    }
    const y=.08*cos(pitch)+.192*sin(pitch)+lift;
    feet.push([front,y,pitch]);
    h=Math.min(h,y+Math.sqrt(Math.max(0,.88*.88-(front-z)**2)));
  }
  out.root=[0,h-.96,z];
  // Two-link solve measured from the hanging limb, in the plane of flexion.
  function solve(dy,dz,u,v,dir){
    const c=(dy*dy+dz*dz-u*u-v*v)/(2*u*v);
    const k=dir*acos(Math.max(-1,Math.min(1,c)));
    return [atan2(-dz,-dy)-atan2(v*sin(k),u+v*cos(k)),k];
  }
  const sy=h+.08+.21*cos(.57*bend)+.2*cos(bend);
  const sz=z+.21*sin(.57*bend)+.2*sin(bend);
  for(const s of [1,-1]){
    const L=s===1,id=L?'L':'R';
    const [front,y,pitch]=feet[L?0:1];
    const [hip,knee]=solve(y-h,front-z,.44,.44,1);
    put('hip'+id,hip);put('knee'+id,knee);put('ankle'+id,pitch-hip-knee);
    let arm=0,yaw=0,roll=0,elbow=0,wrist=0;
    function hand(X,Y,Z,blend=1){
      const x=X-.23*s,dy=Y-sy,dz=Z-sz;
      const v=cos(bend)*dy+sin(bend)*dz,w=cos(bend)*dz-sin(bend)*dy;
      yaw=atan2(x,w)*blend;
      const [shoulder,flex]=solve(v,hypot(x,w),.3,.34,-1);
      arm=shoulder*blend;elbow=flex*blend;
    }
    if(aim)hand(s*.2,1.25+.002*recoil,.45-.008*recoil);
    if(watch){
      if(L){
        hand(.102+.145*sin(scan),1.714-.018*cos(2*a),.169+.07*cos(scan));
        wrist=-.48;
      }else{arm=.075+.032*cos(a);elbow=-.147;roll=-.088}
    }
    if(pilot)hand(.119*s,.925+.005*s*sin(2*a),.467+.012*cos(a));
    if(launch){
      const touch=ease(.075,.286)-ease(.441,.648);
      hand(s*.078,.539+s*.033+.018*sin(10*a),.533+.027*s*cos(4*a),touch);
      if(L){arm-=.39*signal;roll+=2.76*signal;elbow-=.285*signal}
      else{arm+=.089*signal;elbow-=.197*signal}
    }
    if(cheer){
      const pump=sin(PI*ease(.26,.62));
      roll=s*(2.46*raise+.221*pump);
      arm=-.244*raise;
      elbow=-.44*raise-.216*sin(PI*raise);
      wrist=-.106*raise;
    }
    put('shoulder'+id,arm,yaw,roll);put('elbow'+id,elbow);put('wrist'+id,wrist);
  }
  return out;
}
