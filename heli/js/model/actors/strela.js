export const JOINTS = {
  "turret": {
    "parent": null,
    "at": [
      0.0,
      1.62,
      -0.66
    ]
  },
  "launcher": {
    "parent": "turret",
    "at": [
      0.0,
      2.68,
      -0.66
    ]
  }
};
export const POINTS = {
  "missile": {
    "joint": "launcher",
    "at": [
      0.64,
      2.91,
      0.58
    ]
  },
  "smoke": {
    "joint": null,
    "at": [
      0.7,
      1.63,
      1.62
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

  const L=6.45;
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

  shell(g,[1.06,2.82,L],[1.62,2.48,5.49,0,-.36]);
  for(const i of sides){
    B(i*1.29,1.16,-.16,.26,.24,5.94,p);
    F(i*.69,1.57,2.51,.65,.14,.17,k,0,'glass');
  }
  add.joint('turret');
  shell(d,[1.6,1.87,1.96,0,-.66],[2.23,1.28,1.46,0,-.66]);
  B(0,2.48,-.66,.74,.65,.89,g);
  add.joint('launcher');
  B(0,2.68,-.66,2.27,.23,.55,d);
  for(const i of sides){
    if(wreck&&i>0)continue;
    for(let n=0;n<2;n++){
      const x=i*(.64+.44*n);
      B(x,2.91,-.66,.41,.46,2.39,n?p:g);
      F(x,2.91,.55,.38,.42,.06,k);
      for(const z of [-1.68,-.33,.32])F(x,2.91,z,.43,.48,.08,d);
    }
  }
  C(0,2.59,-.26,0,2.59,.04,.33,m);

}
