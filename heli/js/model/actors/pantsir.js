export const WHEEL_RADIUS_M = 0.56;
export const JOINTS = {
  "turret": {
    "parent": null,
    "at": [
      0.0,
      1.43,
      -2.0
    ]
  },
  "arms": {
    "parent": "turret",
    "at": [
      0.0,
      2.91,
      -2.0
    ]
  },
  "searchRadar": {
    "parent": "turret",
    "at": [
      0.0,
      3.93,
      -3.14
    ]
  },
  "wheelFL": {
    "parent": null,
    "at": [
      1.04,
      0.56,
      4.35
    ]
  },
  "wheelFR": {
    "parent": null,
    "at": [
      -1.04,
      0.56,
      4.35
    ]
  },
  "wheel2L": {
    "parent": null,
    "at": [
      1.04,
      0.56,
      2.52
    ]
  },
  "wheel2R": {
    "parent": null,
    "at": [
      -1.04,
      0.56,
      2.52
    ]
  },
  "wheel3L": {
    "parent": null,
    "at": [
      1.04,
      0.56,
      -2.95
    ]
  },
  "wheel3R": {
    "parent": null,
    "at": [
      -1.04,
      0.56,
      -2.95
    ]
  },
  "wheel4L": {
    "parent": null,
    "at": [
      1.04,
      0.56,
      -4.43
    ]
  },
  "wheel4R": {
    "parent": null,
    "at": [
      -1.04,
      0.56,
      -4.43
    ]
  }
};
export const POINTS = {
  "missileL": {
    "joint": "arms",
    "at": [
      1.49,
      2.91,
      -0.19
    ]
  },
  "missileR": {
    "joint": "arms",
    "at": [
      -1.49,
      2.91,
      -0.19
    ]
  },
  "gunL": {
    "joint": "arms",
    "at": [
      1.16,
      2.98,
      1.13
    ]
  },
  "gunR": {
    "joint": "arms",
    "at": [
      -1.16,
      2.98,
      1.13
    ]
  },
  "smoke": {
    "joint": null,
    "at": [
      0.0,
      2.8,
      2.6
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

  const nose=5.8, cab=nose-1;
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

  B(0,2.09,2.56,2.46,1.39,2.18,p);
  for(let a=0;a<9;a++)for(const i of sides)F(i*1.24,1.7+a*.102,2.6,.04,.056,1.54,d);
  add.joint('turret');
  B(0,2.36,-2,2.02,1.93,3.38,g);
  B(0,3.62,-3.14,.6,.65,.57,d);
  F(0,2.66,-.25,1.42,1.11,.32,m);
  add.joint('searchRadar');
  if(!wreck){
    B(0,4.51,-3.14,3.16,1.25,.31,p);
    for(const i of sides)F(0,4.51,-3.14+i*.16,2.97,1.09,.04,d);
    for(let a=-6;a<=6;a++)F(.23*a,4.51,-2.95,.026,1.07,.035,m);
  }
  add.joint('arms');
  for(const i of sides){
    B(i*1.17,2.88,-2,.58,.68,1.64,d);
    B(i*1.16,2.98,-.11,.12,.14,2.39,k);
    if(wreck&&i<0)continue;
    B(i*1.625,2.91,-2,.39,.65,3.45,p);
    if(detail)for(let a=0;a<2;a++)for(let b=-1;b<=1;b++){
      const x=i*(1.49+.27*a),y=2.91+.27*b;
      C(x,y,-3.77,x,y,-.23,.131,(a+b)%2?p:g);
      C(x,y,-.24,x,y,-.19,.12,k);
      for(const z of [-3.32,-1.05])C(x,y,z,x,y,z+.09,.135,d);
    }
    for(const z of [-3.23,-.94])F(i*1.625,2.91,z,.56,.85,.07,d);
    C(i*1.16,2.8,-1.5,i*1.16,2.8,1.08,.056,k);
    F(i*1.16,2.98,1.04,.16,.18,.17,d);
  }

}
