// IRIS-T SLM • eight-cell road launcher
export const WHEEL_RADIUS_M = 0.599;
export const JOINTS = {
  canisters: {"parent": null, "at": [0, 1.57, -4.798]},
  wheelFL: {"parent": null, "at": [1.049, 0.599, 3.916]},
  wheelFR: {"parent": null, "at": [-1.049, 0.599, 3.916]},
  wheel2L: {"parent": null, "at": [1.049, 0.599, 2.053]},
  wheel2R: {"parent": null, "at": [-1.049, 0.599, 2.053]},
  wheel3L: {"parent": null, "at": [1.049, 0.599, -2.45]},
  wheel3R: {"parent": null, "at": [-1.049, 0.599, -2.45]},
  wheel4L: {"parent": null, "at": [1.049, 0.599, -4.064]},
  wheel4R: {"parent": null, "at": [-1.049, 0.599, -4.064]}
};
export const POINTS = {
  tube1: {"joint": "canisters", "at": [0.897, 1.929, 1.5455]},
  tube2: {"joint": "canisters", "at": [0.299, 1.929, 1.5455]},
  tube3: {"joint": "canisters", "at": [-0.299, 1.929, 1.5455]},
  tube4: {"joint": "canisters", "at": [-0.897, 1.929, 1.5455]},
  tube5: {"joint": "canisters", "at": [0.897, 2.541, 1.5455]},
  tube6: {"joint": "canisters", "at": [0.299, 2.541, 1.5455]},
  tube7: {"joint": "canisters", "at": [-0.299, 2.541, 1.5455]},
  tube8: {"joint": "canisters", "at": [-0.897, 2.541, 1.5455]},
  smoke: {"joint": null, "at": [0, 2.8, 2.524]}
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

  for(const [name,{at:[x,y,z]}] of Object.entries(JOINTS)){
    if(!name.startsWith('wheel'))continue;
    add.joint(name);
    const s=Math.sign(x),r=WHEEL_RADIUS_M,q=x+s*r*.37;
    C([x-r*.37,y,z],[x+r*.37,y,z],r,black,'body');
    if(!detail)continue;
    C([q-s*.01,y,z],[q+s*.019,y,z],r*.65,dust);
    C([q+s*.015,y,z],[q+s*.033,y,z],r*.49,deep);
    C([q+s*.03,y,z],[q+s*.069,y,z],r*.25,metal);
    for(let n=0;n<6;n++){
      const a=n*Math.PI/3,Y=y+r*.36*Math.cos(a),Z=z+r*.36*Math.sin(a);
      C([q+s*.031,Y,Z],[q+s*.045,Y,Z],r*.054,sand);
    }
  }
  add.joint(null);

  // 8×8 chassis, slab-front cab and dust skirts.
  B(0,.817,0,1.758,.546,9.968,deep);
  B(0,1.311,-1.165,2.483,.386,7.733,dust);
  B(0,1.706,3.86,2.506,1.071,2.353,olive);
  hull(burnt?black:0x394946,[2.207,2.466,2.244,3.86],[burnt?2.364:3.175,2.308,1.963,3.749]);
  B(0,burnt?2.399:3.208,3.744,2.426,.109,2.105,sand,burnt?.086:0);
  if(!burnt){
    mark(0,3.2625,4.039,.648);
    if(detail){
      for(const s of sides){
        const x=.56*s;
        add.face(0x537079,'glass',[x-.504,2.336,4.959],[x+.504,2.336,4.959],[x+.504,3.057,4.772],[x-.504,3.057,4.772]);
        C([s*1.156,2.214,4.963],[s*1.106,3.191,4.711],.071,olive);
        C([s*1.216,2.25,2.782],[s*1.133,3.197,2.789],.076,sand);
        F(s*1.191,2.661,3.964,.119,.738,1.297,0x4e6570,0,'glass');
        C([s*1.123,2.932,4.626],[s*1.487,2.875,4.546],.032,deep);
        F(s*1.488,2.693,4.547,.129,.448,.185,black);
      }
      C([0,2.21,4.97],[0,3.19,4.731],.044,olive);
    }
  }
  F(0,1.797,5.047,1.622,.739,.077,black);
  for(let i=-3;i<=3;i++)F(0,1.812+.098*i,5.093,1.596,.048,.04,trim);
  B(0,1.052,4.965,2.578,.361,.301,dust);
  for(const s of sides){
    F(s*1.026,1.41,5.047,.338,.205,.084,burnt?black:0xffedc2,0,'light');
    F(s*1.261,1.898,3.799,.048,.638,1.734,sand);
    F(s*1.305,2.042,3.192,.067,.063,.291,deep);
    F(s*1.156,1.266,2.991,.361,.127,3.511,dust);
    F(s*1.159,1.28,-3.225,.355,.189,3.267,deep);
    F(s*1.079,.942,.054,.501,.917,1.911,trim);
    for(const z of [-.673,.712])F(s*1.082,.933,z,.529,.928,.103,metal);
    for(const z of [-4.698,1.609]){
      F(1.356*s,1.197,z,.491,.338,.347,olive);
      C([1.524*s,.073,z],[1.524*s,1.359,z],.098,metal);
      F(1.524*s,.067,z,.408,.134,.407,deep);
    }
    F(s*1.041,1.3,-5.041,.252,.13,.041,burnt?black:0xb43521,0,'light');
  }

  B(0,2.139,2.136,2.411,1.316,.969,trim);
  for(const s of sides){
    F(s*1.209,2.113,2.137,.048,1.03,.779,sand);
    for(let n=0;n<8;n++)F(s*1.239,1.818+n*.092,2.132,.041,.048,.657,deep);
  }
  B(0,1.526,-4.766,2.444,.239,.46,deep);
  C([-1.268,1.57,-4.798],[1.268,1.57,-4.798],.146,metal);
  add.joint('canisters');
  B(0,1.585,-1.663,2.37,.137,6.251,deep);
  B(0,2.235,-1.839,2.278,.055,5.658,deep);
  for(let j=0;j<2;j++)for(let i=0;i<4;i++){
    if(burnt&&j===1&&i!==2)continue;
    const x=.897-i*.598,y=1.929+j*.612;
    const c=(i+j)%3===0?sand:olive;
    const len=burnt&&i%2?5.061:6.255;
    const z=-4.766+len/2;
    B(x,y,z,.569,.58,len,c,burnt&&j?.124:0);
    if(burnt&&j)continue;
    F(x,y,-4.757,.523,.514,.082,trim);
    const tip=-4.766+len;
    F(x,y,tip,.522,.524,.068,deep);
    F(x,y,tip+.032,.459,.462,.036,metal);
    F(x,y,tip+.049,.379,.385,.015,black);
    for(const a of [-4.441,-2.484,-.164,tip-.188])
      F(x,y,a,.589,.603,.107,trim);
    if(!burnt&&j)F(x,y+.291,-2.918,.273,.024,1.615,deep);
  }
  if(!burnt){
    for(const s of sides){
      for(let j=0;j<2;j++)F(1.187*s,1.935+.609*j,-.936,.041,.377,1.365,s>0?sand:trim);
      F(s*1.204,2.19,-4.692,.069,1.258,.157,deep);
    }

  }
}
