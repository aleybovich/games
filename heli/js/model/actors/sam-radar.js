// Air surveillance unit • inclined planar array
export const WHEEL_RADIUS_M = 0.599;
export const JOINTS = {
  mast: {"parent": null, "at": [0, 2.793, -2.755]},
  aerial: {"parent": "mast", "at": [0, 5.796, -2.755]},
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
  smoke: {"joint": null, "at": [0, 3.622, 2.436]}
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

  B(0,2.547,.92,2.464,2.148,3.326,olive);
  B(0,2.129,-2.839,2.316,1.297,3.978,trim);
  for(const s of sides){
    F(1.237*s,2.546,.327,.064,1.906,1.684,sand);
    F(1.241*s,2.614,1.833,.074,1.488,.917,deep);
    for(let i=-5;i<=5;i++)F(1.293*s,2.613+i*.113,1.833,.065,.058,.811,metal);
    F(s*1.163,2.047,-2.177,.04,.926,1.68,sand);
    for(const z of [-4.181,-1.442])C([s*.953,2.743,z],[s*.556,3.103,-2.76],.091,deep);
  }
  mark(0,3.621,.882,.68);
  C([0,2.738,-2.755],[0,3.177,-2.755],.752,deep);
  add.joint('mast');
  hull(sand,[2.74,1.051,1.05,-2.755],[burnt?3.395:5.628,.538,.555,-2.755]);
  if(burnt){
    B(.131,3.484,-2.94,2.344,.341,2.72,metal,.152);
    F(.11,3.666,-2.889,1.961,.084,2.52,black,.152);
    return;
  }
  for(const y of [3.247,4.123,5.061])F(0,y,-2.755,1.055-(y-3)*.151,.127,1.062-(y-3)*.151,deep);
  C([0,5.474,-2.755],[0,5.912,-2.755],.679,trim,'body');
  add.joint('aerial');
  // The planar panel leans aft with a clipped corner at each end.
  const corners=[[-2.366,0],[2.366,0],[2.653,.291],[2.653,2.613],[2.35,2.91],[-2.35,2.91],[-2.653,2.613],[-2.653,.291]];
  const point=(x,h,d)=>[x,5.817+h,-2.631-h*.176+d];
  const plate=d=>corners.map(([x,h])=>point(x,h,d));
  const front=plate(.216),back=plate(-.216);
  Q(deep,...front);Q(olive,...back.slice().reverse());
  for(let i=0;i<8;i++){
    const j=(i+1)%8;
    Q(sand,back[i],back[j],front[j],front[i]);
    C(front[i],front[j],.051,sand);
  }
  if(detail){
    for(let i=0;i<8;i++)for(let j=0;j<5;j++){
      const x=-2.39+i*.599,y=.157+j*.524;
      add.face((i+2*j)%4?0x54615e:0x616c62,'fine',point(x,y,.221),point(x+.577,y,.221),point(x+.577,y+.5,.221),point(x,y+.5,.221));
    }
    for(let i=-3;i<=3;i++)C(point(i*.72,.09,-.216),point(i*.72,2.82,-.216),.063,trim);
    for(const s of sides)C(point(0,.08,-.204),point(s*2.437,2.598,-.201),.086,sand);
    F(0,6.19,-3.078,1.084,.717,.663,trim);
  }
}
