// Gepard • tracked twin cannon vehicle
export const JOINTS = {
  turret: {"parent": null, "at": [0, 1.7, -0.23]},
  guns: {"parent": "turret", "at": [0, 2.595, 0.038]},
  searchRadar: {"parent": "turret", "at": [0, 3.368, -1.858]},
  trackRadar: {"parent": "turret", "at": [0, 2.534, 1.422]}
};
export const POINTS = {
  gunL: {"joint": "guns", "at": [1.423, 2.595, 4.57]},
  gunR: {"joint": "guns", "at": [-1.423, 2.595, 4.57]},
  smoke: {"joint": null, "at": [-0.66, 1.739, -2.95]}
};

export function build(add, { variant = 0, detail = true } = {}) {
  add.joint(null);
  const burnt=variant===1, sides=[-1,1];
  const [olive,sand,deep,dust,metal,black,trim]=burnt
    ? [0x373734,0x60534b,0x262627,0x463832,0x716a62,0x191919,0x59382d]
    : [0x899155,0xc5ad77,0x56623e,0x998463,0x686d62,0x282b2a,0x727d4b];
  const B=(x,y,z,w,h,l,c,a=0)=>add.box(x,y,z,w,h,l,c,'body',a);
  const F=(x,y,z,w,h,l,c,a=0,tag='fine')=>{if(detail)add.box(x,y,z,w,h,l,c,tag,a)};
  const C=(a,b,r,c,tag='fine')=>{if(detail||tag==='body')add.cyl(...a,...b,r,c,tag)};
  const Q=(c,...v)=>add.face(c,'body',...v);
  function mark(x,y,z,w){
    if(detail&&!burnt)for(const s of sides)
      F(x,y+.003,z+s*w*.151,w,.008,w*.299,s>0?0x267ac0:0xffcd38);
  }

  // Closed hull with rectangular sections [height,width,length,z,x].
  function hull(c,...rows){
    let lower;
    for(const [y,w,l,z=0,x=0] of rows){
      const ring=[[-1,-1],[-1,1],[1,1],[1,-1]].map(([i,j])=>[x+i*w/2,y,z+j*l/2]);
      if(lower)ring.forEach((p,i)=>{const j=(i+1)%4;Q(c,lower[i],lower[j],ring[j],p)});
      else Q(c,...ring.slice().reverse());
      lower=ring;
    }
    Q(c,...lower);
  }

  for(const s of sides){
    const x=s*1.392;
    hull(black,[0,.577,5.86,0,x],[.713,.577,7.31,0,x],[1.13,.577,7.12,0,x]);
    B(x,1.245,0,.666,.294,7.357,dust);
    if(detail){
      for(let i=-3;i<=3;i++){
        const z=i*.848;
        C([x,.456,z],[s*1.71,.456,z],.394,dust);
        C([s*1.7,.456,z],[s*1.74,.456,z],.296,trim);
        C([s*1.735,.456,z],[s*1.765,.456,z],.124,metal);
        F(s*1.728,1.132,z,.075,.471,.814,i%3?sand:olive);
      }
      for(let i=0;i<26;i++)F(s*1.674,.072,-2.79+.223*i,.065,.117,.151,metal);
      for(const end of [-1,1])C([x,.774,end*3.281],[s*1.726,.774,end*3.281],.302,deep);
    }
  }
  hull(dust,[.342,2.334,6.579,-.09],[1.126,2.922,7.652],[1.558,3.24,6.58,-.367]);
  hull(olive,[1.452,3.08,6.839,-.329],[1.715,2.867,5.94,-.58]);
  for(const s of sides){
    F(s*.74,1.719,-2.893,1.204,.04,1.102,s>0?sand:deep);
    for(let i=0;i<11;i++)F(s*.74,1.747,-3.358+i*.091,1.106,.024,.049,metal);
    F(s*1.299,1.52,3.054,.236,.154,.18,deep);
    C([s*1.299,1.534,3.098],[s*1.299,1.534,3.167],.067,burnt?black:0xffe1ac,'light');
    F(s*1.177,1.724,1.99,.442,.09,.826,sand);
  }
  C([0,1.688,1.89],[0,1.803,1.89],.392,trim);
  add.joint('turret');
  hull(deep,[1.692,2.637,3.245,-.22],[1.93,2.871,3.481,-.22]);
  hull(olive,[1.921,2.167,3.062,-.256],[2.726,2.312,2.971,-.286],[3.169,1.936,2.332,-.35]);
  for(const s of sides){
    B(s*.823,2.394,-1.679,.716,.888,.742,sand);
    F(s*.827,2.832,-1.686,.763,.069,.769,trim);
    C([s*.527,3.132,-.478],[s*.527,3.263,-.478],.365,sand);
    for(let i=0;i<5;i++)F(s*1.14,2.378,-1.27+.132*i,.069,.308,.061,deep);
    if(!burnt)C([s*.91,2.728,-1.969],[s*1.085,3.638,-2.17],.019,deep);
  }
  for(const s of sides){
    
    F(s*1.168,2.673,.087,.049,.101,1.58,sand);
    for(let a=0;a<3;a++)C([s*.952,2.714,.61+a*.117],[s*1.205,2.917,.62+a*.117],.047,deep);
  }
  F(0,3.17,.412,1.679,.047,.479,trim);
  mark(0,3.1935,.412,.571);
  B(0,3.034,-1.858,.411,.783,.479,deep);
  F(0,2.47,1.269,.624,.644,.582,trim);
  add.joint('guns');
  for(const s of sides){
    const x=s*1.423;
    B(x,2.595,-.026,.576,.63,2.29,sand);
    B(x,2.623,-1.177,.65,.724,.854,trim);
    F(x,2.918,.012,.482,.051,2.133,olive);
    for(let i=0;i<6;i++)F(x+s*.288,2.621,-.52+.181*i,.032,.34,.087,deep);
    if(burnt){
      C([x,2.595,.962],[x+.279*s,2.31,s===1?2.693:1.375],.091,black,'body');
      if(s>0)C([x+.269,2.315,2.676],[x+.462,1.869,4.18],.061,trim,'body');
      continue;
    }
    C([x,2.595,1.09],[x,2.595,4.57],.066,black,'body');
    C([x,2.595,1.106],[x,2.595,1.942],.122,deep);
    C([x,2.595,4.121],[x,2.595,4.568],.101,metal);
    C([x,2.595,4.559],[x,2.595,4.575],.054,black);
    for(const z of [1.297,1.786,3.276,4.127])C([x,2.595,z],[x,2.595,z+.117],z<2?.133:.109,trim);
  }
  add.joint('searchRadar');
  if(!burnt){
    // Wide, swept search reflector with a horizontal feed.
    hull(sand,[3.338,2.557,.339,-1.754],[3.868,3.154,.384,-1.858],[4.276,2.556,.294,-1.946]);
    if(detail){
      {
        const y=3.861,z=-1.656;
        add.face(trim,'fine',[-1.193,3.47,-1.574],[1.193,3.47,-1.574],[1.456,y,z],[-1.456,y,z]);
        add.face(deep,'fine',[-1.456,y,z],[1.456,y,z],[1.194,4.181,-1.76],[-1.194,4.181,-1.76]);
        for(const s of sides)C([s*.88,3.457,-1.755],[s*.43,3.059,-1.661],.065,deep);
      }
    }
    for(let i=-8;i<=8;i++){
      const x=i*.146;
      C([x,3.462,-1.579],[x,3.861,-1.659],.017,sand);
      C([x,3.861,-1.659],[x,4.181,-1.761],.017,sand);
    }
    for(const s of sides)C([s*1.008,3.786,-2.009],[0,3.782,-2.541],.034,deep);
    C([-.338,3.782,-2.541],[.338,3.782,-2.541],.079,metal);
  }else B(.211,3.224,-1.924,1.75,.245,.652,trim,.34);
  add.joint('trackRadar');
  C([0,2.534,1.073],[0,2.534,1.673],.322,deep,'body');
  if(!burnt){
    C([0,2.534,1.588],[0,2.534,1.992],.638,sand,'body');
    C([0,2.534,1.975],[0,2.534,2.042],.584,metal);
    C([0,2.534,2.039],[0,2.534,2.145],.249,trim);
    for(let i=-3;i<=3;i++)F(0,2.534+i*.128,2.046,.835,.027,.026,deep);
  }
}
