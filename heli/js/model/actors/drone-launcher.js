export const WHEEL_RADIUS_M = 0.56;
export const JOINTS = {
  "rack": {
    "parent": null,
    "at": [
      0.0,
      1.43,
      -3.65
    ]
  },
  "wheelFL": {
    "parent": null,
    "at": [
      1.04,
      0.56,
      2.94
    ]
  },
  "wheelFR": {
    "parent": null,
    "at": [
      -1.04,
      0.56,
      2.94
    ]
  },
  "wheel2L": {
    "parent": null,
    "at": [
      1.04,
      0.56,
      -1.65
    ]
  },
  "wheel2R": {
    "parent": null,
    "at": [
      -1.04,
      0.56,
      -1.65
    ]
  },
  "wheel3L": {
    "parent": null,
    "at": [
      1.04,
      0.56,
      -3.12
    ]
  },
  "wheel3R": {
    "parent": null,
    "at": [
      -1.04,
      0.56,
      -3.12
    ]
  }
};
export const POINTS = {
  "rail1": {
    "joint": "rack",
    "at": [
      0.0,
      1.8,
      -1.82
    ]
  },
  "rail2": {
    "joint": "rack",
    "at": [
      0.0,
      2.39,
      -1.82
    ]
  },
  "rail3": {
    "joint": "rack",
    "at": [
      0.0,
      2.98,
      -1.82
    ]
  },
  "rail4": {
    "joint": "rack",
    "at": [
      0.0,
      3.57,
      -1.82
    ]
  },
  "rail5": {
    "joint": "rack",
    "at": [
      0.0,
      4.16,
      -1.82
    ]
  }
};

export function build(add, { variant = 0, detail = true } = {}) {
  add.joint(null);
  const sides=[-1,1], wreck=variant===1;
  const [g,p,d,k,m,t]=wreck?[0x393635,0x524b43,0x242425,0x1b1b1c,0x71665a,0x834932]:
    [0x49563b,0x64704c,0x333f2e,0x272929,0x828471,0x796c50];
  const B=(x,y,z,w,h,l,c=g,a=0)=>add.box(x,y,z,w,h,l,c,'body',a);
  const F=(x,y,z,w,h,l,c=p,a=0,tag='fine')=>detail&&add.box(x,y,z,w,h,l,c,tag,a);
  const C=(x,y,z,X,Y,Z,r,c=k,tag='fine')=>{if(detail||tag==='body')add.cyl(x,y,z,X,Y,Z,r,c,tag)};
  const Q=(c,...v)=>add.face(c,'body',...v);
  // Horizontal sections, bottom to top. Each row gives height, width, depth and optional centre.
  function shell(c,...rows){
    let last;
    for(const [y,w,l,x=0,z=0] of rows){
      const ring=[[-1,-1],[-1,1],[1,1],[1,-1]].map(([i,j])=>[x+i*w/2,y,z+j*l/2]);
      if(!last) Q(c,...ring.slice().reverse());
      else ring.forEach((v,i)=>{const j=(i+1)%4;Q(c,last[i],last[j],ring[j],v)});
      last=ring;
    }
    Q(c,...last);
  }

  const nose=4, cab=nose-1;
  B(0,.85,0,1.71,.49,nose*2-.26,d);
  B(0,1.27,-1.02,2.48,.32,nose*2-2.1,t);
  B(0,1.52,cab,2.45,.94,1.94,g);
  shell(wreck?k:d,[1.96,2.42,1.91,0,cab],[wreck?2.25:2.91,2.29,1.64,0,cab-.12]);
  if(!wreck){
    B(0,2.94,cab-.12,2.43,.13,1.82,p);
    for(const i of sides){
      if(detail){
        const x=i*.57;
        add.face(0x49606a,'glass',[x-.52,2.09,cab+.928],[x+.52,2.09,cab+.928],
          [x+.52,2.82,cab+.732],[x-.52,2.82,cab+.732]);
      }
      F(i*1.19,2.46,cab-.08,.13,.7,1.22,0x455961,0,'glass');
      F(i*1.23,1.65,cab,.05,.61,1.25,p);
      C(i*1.1,2.69,cab+.48,i*1.45,2.62,cab+.58,.032,d);
      F(i*1.45,2.5,cab+.58,.13,.32,.12,k);
    }
  }
  F(0,.96,nose-.08,2.52,.22,.21,t);
  for(let n=0;n<6;n++)F(0,1.29+n*.105,nose-.02,1.31,.063,.12,k);
  for(const i of sides)F(.96*i,1.32,nose-.03,.32,.21,.13,wreck?k:0xffedc9,0,'light');
  for(const [name,{at:[x,y,z]}] of Object.entries(JOINTS)){
    if(!name.startsWith('wheel'))continue;
    const i=Math.sign(x);
    add.joint(name);
    C(x-.21,y,z,x+.21,y,z,WHEEL_RADIUS_M,k,'body');
    C(x+i*.2,y,z,x+i*.24,y,z,.34,t);
    C(x+i*.23,y,z,x+i*.27,y,z,.235,g);
    for(let n=0;n<8;n++)C(x+i*.26,y+.16*Math.cos(n*Math.PI/4),z+.16*Math.sin(n*Math.PI/4),x+i*.29,y+.16*Math.cos(n*Math.PI/4),z+.16*Math.sin(n*Math.PI/4),.033,m);
  }
  add.joint(null);

  add.joint('rack');
  for(const i of sides)for(const z of [-3.47,-.17]){
    B(1.36*i,wreck?1.99:2.87,z,.13,wreck?1.19:2.91,.15,d);
    if(!wreck)C(i*1.38,1.5,z,i*1.38,4.17,-3.64-z,.046,p);
  }
  for(let a=0;a<(wreck?2:5);a++){
    const y=1.49+a*.59;
    B(0,y,-1.82,2.71,.1,3.83,a%2?p:g,wreck?a*.18:0);
    for(const i of sides)F(i*.24,y+.085,-1.82,.07,.08,3.78,m);
    F(0,y,-.106,2.81,.145,.11,d);
  }

}
