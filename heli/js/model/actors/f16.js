// F-16AM • air patrol
export const JOINTS = {};
export const POINTS = {
  tail: {joint:null,at:[0,-.85,-7.5]},
  missile1: {joint:null,at:[4.9,-.66,.24]},
  missile2: {joint:null,at:[3.56,-1.15,1.12]},
  missile3: {joint:null,at:[-3.56,-1.15,1.12]},
  missile4: {joint:null,at:[-4.9,-.66,.24]}
};

export function build(add, { variant = 0, detail = true } = {}) {
  add.joint(null);
  const upper=0x929fa9, lower=0xc5cdd0, grey=0x78848e, metal=0x515961, dark=0x252c2c;
  const glass=0x394949, warm=0xe58a48, white=0xdce0da, sides=[-1,1];
  const face=(c,...p)=>add.face(c,c===warm?'light':c===glass||c===0x58727b?'glass':'body',...p);
  const B=(x,y,z,w,h,l,c,tag='fine')=>add.box(x,y,z,w,h,l,c,tag,0);
  function join(a,b,colour){
    a.forEach((p,i)=>{const j=(i+1)%a.length;face(colour(i),p,a[j],b[j],b[i])});
  }
  // Elliptical stations, aft to forward. Split the paint at the shoulder.
  function hull(x,y,n,c,rows,aft=c,fore=c){
    let last;
    for(const [z,w,h=w,dy=0,paint=c] of rows){
      const ring=Array.from({length:n},(_,i)=>{
        const a=i*2*Math.PI/n;
        return [x+w*Math.cos(a),y+dy+h*Math.sin(a),z];
      });
      if(last)join(last,ring,i=>paint===upper&&i>=n/2?lower:paint);
      else face(aft,...ring.slice().reverse());
      last=ring;
    }
    face(fore,...last);
  }
  // Swept plates in plan or elevation.
  function plate(c,t,points,vertical=false){
    const ring=points.map(([a,b,d])=>vertical?[b,a,d]:[a,b,d]);
    const k=vertical?0:1;
    const area=ring.reduce((sum,p,i)=>{
      const q=ring[(i+1)%ring.length];
      return sum+p[1-k]*q[2]-q[1-k]*p[2];
    },0);
    if(vertical?area<0:area>0)ring.reverse();
    const shift=d=>ring.map(p=>p.map((v,i)=>i===k?v+d:v));
    const a=shift(-t/2),b=shift(t/2);
    face(c===upper&&!vertical?lower:c,...a.slice().reverse());
    join(a,b,()=>c);face(c,...b);
  }
  const y=-.85;
  hull(0,y,detail?16:6,upper,detail?[
    [-6.84,.62,.62],[-5.94,.84,.77],[-4.1,.97,.86,.04],[-1.8,1.06,.92,.08],
    [.4,.94,.88,.12],[2.45,.72,.71,.16],[4.55,.58,.59,.1],[5.46,.53,.53,.04],
    [6.45,.36,.37,-.04,grey],[7.18,.135,.14,-.11,grey],[7.5,.025,.025,-.14,grey]]:
    [[-6.84,.65],[-3,1,.94,.07],[.8,.95,.89,.1],[4.7,.61,.62,.1],[5.6,.52],[7.5,.03,.03,-.14,grey]]);
  hull(0,-.19,detail?12:4,glass,detail?[
    [1.44,.31,.19],[2.43,.49,.51,.03,upper],[3.44,.52,.67,.08],[4.09,.48,.64,.06,0x58727b],
    [4.62,.36,.43,.01],[5.04,.18,.14,-.1]]:[[1.5,.3,.21],[3.56,.54,.74],[4.3,.46,.6],[5,.17,.12,-.1]]);
  hull(0,-1.54,detail?12:4,lower,[[-3.4,.6,.26,.24],[1.1,.82,.54],[2.87,.71,.43,-.06]],lower,detail?lower:dark);
  hull(0,y,detail?16:6,metal,[[detail? -7.44:-7.5,.51],[-6.75,.66]],detail?dark:warm);
  plate(upper,.16,[[-.25,0,-6.45],[detail?2.4:2.45,0,-6.94],[detail?2.4:2.45,0,-6.04],[-.25,0,-3.24]],true);
  if(detail){
    hull(0,-1.6,12,dark,[[2.82,.63,.35],[2.9,.63,.35]]);
    B(0,-1.29,2.91,1.03,.08,.095,lower);
    hull(0,y,16,warm,[[-7.5,.335],[-7.4,.335]]);
    hull(0,y,16,dark,[[-7.47,.55],[-7.31,.58,.58,0,metal],[-6.9,.69,.69,0,grey],[-6.69,.68]]);
    plate(grey,.4,[[-.38,0,-6.69],[.21,0,-6.55],[.24,0,-3.98],[-.32,0,-1.75]],true);
    B(0,2.38,-6.48,.21,.14,1.02,grey);
    hull(0,-.13,12,metal,[[4.03,.492,.674],[4.11,.492,.674]]);
  }
  for(const s of sides){
    const wing=(t,...p)=>plate(upper,t,p.map(([x,z,h=-.66])=>[s*x,h,z]));
    wing(.16,[.64,-3.31],[4.94,-2.66],[4.94,-1.4],[.64,2.1]);
    wing(.22,[.43,-1],[1.73,.24],[.46,4.22]);
    wing(.125,[.56,-6.75,-.93],[2.86,-7.16,-.93],[2.86,-6.23,-.93],[.56,-3.72,-.93]);
    plate(grey,.105,[[-1.29,s*.52,-5.08],[-2.45,s*.83,-5.56],[-1.29,s*.52,-3.47]],true);
    if(!detail){
      plate(grey,.2,[[-.66,s*2.08,-2],[-1.48,s*2.08,-.93],[-.66,s*2.08,.15]],true);
      plate(grey,.13,[[-.66,s*3.56,-1.86],[-1.19,s*3.56,-1.29],[-.66,s*3.56,-.82]],true);
    }else{
      B(s*2.08,-.99,-.99,.2,.58,1.83,grey,'body');
      B(s*3.56,-.89,-1.34,.13,.41,1.04,grey,'body');
    }
    hull(s*2.08,-1.57,detail?12:4,lower,detail?
      [[-3.76,.06],[-3.16,.29],[-2.26,.39],[.48,.39],[1.09,.32],[1.55,.16],[1.72,.035]]:
      [[-3.76,.08],[-2.1,.41],[.65,.41],[1.72,.035]]);
    if(!detail)continue;
    B(s*4.77,-.66,-2,.18,.205,1.72,grey);
    B(s*3.56,-1.055,-1.29,.17,.104,1.58,metal);
    for(const d of sides){
      const c=d>0?0x187fc9:0xffcd38;
      B(s*.082,1.85+d*.116,-6.08,.054,.208,.59,c);
      B(s*3.04,-.66,-1.85+d*.152,.66,.21,.28,c);
    }
    wing(.087,[.68,-5.87],[1.21,-5.63],[1.4,-3.1],[.68,-2.43]);
    B(s*1.04,-.63,-4.9,.19,.22,.78,grey);
  }
  for(const {at:[x,h,z]} of Object.values(POINTS).slice(1)){
    hull(x,h,detail?8:4,white,detail?
      [[z-3.37,.085],[z-.55,.1],[z-.23,.074],[z-.09,.054, .054,0,grey],[z,.021,.021,0,dark]]:
      [[z-3.37,.1],[z-.45,.1],[z,.022]],metal);
    if(!detail)continue;
    for(const d of sides){
      plate(grey,.045,[[h+d*.044,x,z-3.32],[h+d*.28,x,z-3.36],[h+d*.28,x,z-3.19],[h+d*.044,x,z-2.77]],true);
      const r=Math.abs(x)>4.5?.1:.27;
      if(r>.1)plate(grey,.045,[[x+d*.044,h,z-3.3],[x+d*r,h,z-3.35],[x+d*.044,h,z-2.8]]);
      plate(metal,.043,[[h+d*.044,x,z-.84],[h+d*.16,x,z-.86],[h+d*.044,x,z-.52]],true);
    }
    if(Math.abs(x)<4)add.cyl(x,h,z-.51,x,h,z-.43,.125,0xd9b451,'fine');
  }
}
