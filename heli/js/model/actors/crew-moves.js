export const MOVES={
  pushTrolley:{loop:true,seconds:1.2,travel:1.1},
  loadRocket:{loop:false,seconds:4.2,travel:0},
  loadBelt:{loop:true,seconds:1.65,travel:0},
  marshalIn:{loop:true,seconds:2.3,travel:0},
  allDone:{loop:false,seconds:2.6,travel:0},
  duckRun:{loop:true,seconds:.68,travel:2.65},
  takeCover:{loop:false,seconds:1.18,travel:0}
};

export function pose(move,t,out={}){
  const {seconds,travel,loop}=MOVES[move];
  const pi=Math.PI, sin=Math.sin,cos=Math.cos;
  const sat=x=>Math.max(0,Math.min(1,x));
  t=loop?t%1:sat(t);
  const a=t*2*pi;
  const ease=(l,h)=>{const u=sat((t-l)/(h-l));return u*u*(3-2*u)};
  const j=out.joints={};
  const set=(name,x=0,y=0,z=0)=>j[name]=[x,y,z];
  let h=.96,z=0,bend=0,look=0;
  const run=move==='duckRun',push=move==='pushTrolley',belt=move==='loadBelt';
  const reach=ease(0,.3)-ease(.36,.68),slide=ease(.68,.87);
  const down=ease(0,.42),flat=ease(.36,.89);
  if(push){h=.882-.016*cos(2*a);bend=.18;look=-.26}
  if(run){h=.812-.051*sin(2*a);bend=.96;look=-.79}
  if(belt){h=.548+.003*sin(a);bend=.26+.04*cos(a);look=-.13}
  if(move==='loadRocket'){h-=.41*reach+.051*slide;bend=.78*reach+.23*slide;look=.17*reach-.29*slide;z=-.115*reach}
  if(move==='allDone'){z=-.48*ease(.04,.56);h-=.066*ease(0,.14)*(1-ease(.45,.61))}
  if(move==='takeCover'){h-=.32*down+.48*ease(.48,.89);bend=.78*down+.79*flat;look=-.63*flat;z=.105*down*(1-ease(.26,.75))+.875*ease(.26,.75)+.192*(1-cos(1.35*flat))+.08*sin(1.35*flat)}
  out.root=[0,h-.96,z];out.yaw=0;
  const pitch=move==='takeCover'?bend:0;set('hips',pitch);set('spine',bend*.59-pitch);set('chest',bend*.41);set('neck',look*.55);set('head',look*.45,move==='allDone'?.12*ease(.4,.74):0);
  // Solve two links in the sagittal plane. The elbow bends opposite to the knee.
  function solve(dy,dz,u,v,sign){
    const angle=sign*Math.acos(Math.max(-1,Math.min(1,(dy*dy+dz*dz-u*u-v*v)/(2*u*v))));
    return [Math.atan2(-dz,-dy)-Math.atan2(v*sin(angle),u+v*cos(angle)),angle];
  }
  for(const side of ['L','R']){
    const left=side==='L',s=left?1:-1;
    let fy=.08,fz=0,foot=0;
    if(travel){
      const phase=(t+(left?0:.5))%1,stance=run?.37:.54;
      const u=sat((phase-stance)/(1-stance));
      fz=travel*seconds*(stance/2-phase+u*u*(3-2*u));
      fy+=(run?.29:.116)*sin(pi*u)**2;
      foot=(run?.8:.29)*sin(pi*u)**2;
    }
    if(belt){fz=left?.419:-.478;if(!left){foot=1.33;fy=.08*cos(foot)+.192*sin(foot)}}
    if(move==='allDone'){
      const step=left?ease(.05,.31):ease(.31,.57);
      fz=-.48*step;fy+=.091*sin(pi*step);
    }
    if(move==='takeCover'){foot=1.35*flat;fy=.08*cos(foot)+.192*sin(foot);fz=.192+.08*sin(foot)-.192*cos(foot)}
    const [hip,knee]=solve(fy-h,fz-z,.44,.44,1);
    set('hip'+side,hip-pitch);set('knee'+side,knee);set('ankle'+side,foot-hip-knee);
    let shoulder=0,elbow=0,roll=0,wrist=0;
    function hand(y,front){
      const sy=h+.08+.21*cos(.59*bend)+.2*cos(bend);
      const sz=z+.21*sin(.59*bend)+.2*sin(bend);
      [shoulder,elbow]=solve(y-sy,front-sz,.3,.34,-1);
      shoulder-=bend;
    }
    if(push)hand(1,.53);
    if(run){shoulder=.45+.98*s*cos(a+.26)-bend;elbow=-1.46+.19*s*cos(a);roll=s*.13}
    if(belt)hand(1.04+.045*s*sin(a),.54+.085*s*cos(a));
    if(move==='marshalIn'){roll=s*(2.03+.51*cos(a));shoulder=-.2;elbow=-.46-.21*cos(a)}
    if(move==='allDone'&&left){
      const ok=ease(.44,.75);
      shoulder=-.83*ok;elbow=-1.22*ok;wrist=.49*ok;roll=.20*ok;
    }
    if(move==='loadRocket'){
      const lift=ease(.36,.68),hold=ease(0,.3),release=ease(.88,1);
      hand(.81-.32*hold+.94*lift,.53*hold-.22*lift+.38*slide+s*.085*hold);
      shoulder*=1-release;elbow*=1-release;
    }
    if(move==='takeCover'){
      shoulder=-1.9*down-1.08*flat;elbow=-.49*down+.24*flat;
      roll=s*.32*down;
    }
    set('shoulder'+side,shoulder,move==='allDone'&&left?.29*ease(.44,.75):0,roll);set('elbow'+side,elbow);set('wrist'+side,wrist);
  }
  return out;
}
