export const JOINTS = {
  "turret": {
    "parent": null,
    "at": [
      0.0,
      1.8,
      0.0
    ]
  },
  "searchRadar": {
    "parent": "turret",
    "at": [
      0.0,
      3.66,
      -0.94
    ]
  },
  "trackRadar": {
    "parent": "turret",
    "at": [
      0.0,
      2.69,
      1.69
    ]
  }
};
export const POINTS = {
  "missile": {
    "joint": "turret",
    "at": [
      0.91,
      3.31,
      0.0
    ]
  },
  "smoke": {
    "joint": null,
    "at": [
      0.66,
      1.83,
      -3.0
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

  const L=7.6;
  for(const i of sides){
    const x=i*(L>7?1.32:1.12);
    shell(k,[0,.52,L-2,x],[.64,.52,L-.6,x],[1,.52,L-.8,x]);
    for(let a=0;a<7;a++){
      const z=(a-3)*(L-1.65)/7;
      C(x,.47,z,x+i*.29,.47,z,.39,t);
      C(x+i*.28,.47,z,x+i*.33,.47,z,.22,d);
      C(x+i*.32,.47,z,x+i*.35,.47,z,.085,m);
    }
    for(let a=0;a<24;a++)F(x,.99,(a-11.5)*(L-1)/24,.55,.06,.085,d);
  }
  shell(t,[.39,L>7?2.2:1.82,L-1.6],[1.08,L>7?2.9:2.55,L]);
  for(const i of sides){
    F(i*.96,1.17,L/2-.18,.23,.13,.16,wreck?k:0xffe4af,0,'light');
    F(i*.56,1.41,L/2-.82,.63,.09,.54,d);
  }

  shell(g,[1.04,3.3,L],[1.45,3.13,6.83,0,-.26],[1.78,2.84,5.86,0,-.59]);
  for(let a=0;a<10;a++)F(.66,1.8,-3.29+a*.076,1.15,.06,.045,d);
  for(const i of sides){
    B(i*1.52,1.26,-.48,.34,.36,5.94,p);
    for(let a=-2;a<=2;a++)F(i*1.695,1.25,a*1.12-.48,.04,.27,1.04,g);
    F(i*.79,1.795,2.05,.58,.06,.45,p);
  }
  add.joint('turret');
  shell(d,[1.76,2.36,2.65],[2.05,2.96,3.25]);
  shell(g,[2.03,3.02,3.36],[3.14,2.61,3.03,0,-.1]);
  for(const i of sides){
    B(i*.91,3.18,0,.68,.13,2.26,p);
    for(let a=0;a<4;a++){
      F(i*.91,3.26,-.81+.54*a,.6,.05,.48,d);
      F(i*.91,3.295,-.81+.54*a,.46,.03,.38,wreck?t:g);
    }
    F(i*1.45,2.45,-.55,.22,.55,1.54,p);
  }
  B(0,3.39,-.94,.57,.64,.59,d);
  add.joint('searchRadar');
  if(!wreck){
    shell(p,[3.66,2.79,.47,0,-.94],[4.62,2.47,.31,0,-.94]);
    F(0,4.14,-.68,2.39,.85,.09,d);
    for(let i=-8;i<=8;i++)F(i*.14,4.14,-.626,.022,.81,.02,m);
    C(0,4,-1.1,0,4,-1.48,.16,g);
  }else B(.45,3.72,-.92,2.05,.24,.7,t,.32);
  add.joint('trackRadar');
  B(0,2.69,1.69,1.81,1.22,.58,d);
  shell(wreck?k:m,[2.14,1.42,.21,0,2],[2.32,1.72,.21,0,2],[3.05,1.72,.21,0,2],[3.24,1.42,.21,0,2]);
  for(let i=-4;i<=4;i++)F(0,2.69+i*.105,2.11,1.41,.018,.022,p);

}
