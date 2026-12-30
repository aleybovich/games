// Field team table and three empty launch pads
export const JOINTS = {};
export const POINTS = {
  pad1: {"joint": null, "at": [0.394, 0.228, 0.984]},
  pad2: {"joint": null, "at": [0.914, 0.228, 0.984]},
  pad3: {"joint": null, "at": [1.434, 0.228, 0.984]},
  pilot: {"joint": null, "at": [-0.81, 0, -0.683]},
  screen: {"joint": null, "at": [-0.81, 1.016, -0.127]}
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

  // Folding table. In the distance, two closed wedge trestles support the slab.
  const h=burnt?.309:.764;
  B(-.81,h-.04,.024,1.653,.08,.751,burnt?black:sand);
  for(const s of sides){
    const x=-.81+s*.626;
    const end=d=>[[x+d,0,-.294],[x+d,h-.069,.025],[x+d,0,-.219]];
    const a=end(.021),b=end(-.021);
    Q(deep,...a);Q(deep,...b.slice().reverse());
    for(let i=0;i<3;i++){let j=(i+1)%3;Q(deep,b[i],b[j],a[j],a[i])}
    for(const j of sides)C([x,.023,.024+j*.326],[x,h-.049,.024-j*.303],.019,metal);
    F(x,.028,.024,.082,.056,.764,deep);
  }
  if(!burnt){
    B(-.81,.979,-.055,.724,.445,.129,black);
    F(-.81,1.016,-.122,.628,.306,.014,0x3b6268,0,'glass');
    F(-.81,1.213,-.207,.797,.04,.381,olive);
    for(const s of sides)F(-.81+s*.364,1.008,-.204,.039,.41,.336,deep);
    F(-.809,.782,-.251,.479,.048,.158,deep);
    F(-1.421,.856,.042,.277,.216,.418,olive);
    mark(-1.421,.964,.04,.18);
    for(let i=0;i<3;i++)F(-1.521+.054*i,.874,-.171,.021,.021,.02,0xdceca0,0,'light');
  }else B(-.789,.368,-.054,.727,.122,.467,trim,.21);
  // Four open cases. The raised lids remain legible in the far silhouette.
  for(let i=0;i<4;i++){
    const x=-1.277+i*.832,z=-1.168+(i%2)*.116;
    B(x,.101,z,.762,.202,.486,i%2?olive:trim);
    F(x,.206,z,.692,.014,.427,black);
    for(const s of sides){
      F(x+s*.36,.217,z,.041,.059,.493,deep);
      F(x,.216,z+.223*s,.728,.051,.04,deep);
      F(x+s*.207,.137,z+.247,.082,.078,.021,metal);
    }
    const top=burnt?.25:.656;
    const lid=[[x-.381,.184,z-.234],[x+.381,.184,z-.234],[x+.381,top,z-.323],[x-.381,top,z-.323]];
    Q(deep,...lid);Q(olive,...lid.slice().reverse().map(([a,b,c])=>[a,b,c-.006]));
    if(detail){
      const a=lid[3],b=lid[2];
      add.face(trim,'fine',b,a,[a[0],a[1],a[2]-.006],[b[0],b[1],b[2]-.006]);
    }
    F(x,top,z-.323,.801,.037,.038,trim);
    for(const n of [0,1])C(lid[n],lid[3-n],.018,metal);
  }
  // Back edge of the launch frame. Drones are attached by the game.
  const H=burnt?.253:.562;
  B(.914,.1085,.984,1.598,.217,.532,deep);
  B(.914,H,.761,1.601,.083,.092,olive);
  for(const s of sides){
    const x=.914+s*.748;
    const plate=[[x-.033,.203,.76],[x+.033,.203,.76],[x+.033,H,.76],[x-.033,H,.76]];
    Q(metal,...plate);Q(metal,...plate.slice().reverse().map(([a,b,c])=>[a,b,c-.003]));
    F(x,(H+.205)/2,.76,.057,H-.139,.063,metal);
    C([x,.209,1.198],[x,H,.765],.023,trim);
  }
  for(const x of [.394,.914,1.434]){
    F(x,.215,.984,.424,.016,.414,sand);
    C([x,.213,.984],[x,.228,.984],.107,metal);
    F(x,H,.804,.177,.077,.055,deep);
  }
  // Telescoping field antenna.
  const y=burnt?.49:1.893;
  B(-1.224,y/2,.999,.041,y,.044,deep);
  for(let i=0;i<3;i++){
    const a=i*2*Math.PI/3;
    C([-1.224+.401*Math.cos(a),.021,.999+.401*Math.sin(a)],[-1.224,y*.479,.999],.022,metal);
  }
  F(-1.224,y,.999,.164,.224,.084,trim);
  if(!burnt)C([-1.224,y+.089,.999],[-1.224,y+.438,.999],.012,black);
}
