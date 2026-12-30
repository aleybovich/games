// Crew-cab pickup • field jammer
export const WHEEL_RADIUS_M = 0.398;
export const JOINTS = {
  head: {"parent": null, "at": [0, 4.76, -1.68]},
  wheelFL: {"parent": null, "at": [0.858, 0.398, 1.819]},
  wheelFR: {"parent": null, "at": [-0.858, 0.398, 1.819]},
  wheel2L: {"parent": null, "at": [0.858, 0.398, -1.737]},
  wheel2R: {"parent": null, "at": [-0.858, 0.398, -1.737]}
};
export const POINTS = {
  smoke: {"joint": null, "at": [0, 1.317, 2.06]},

  lamp: {"joint": "head", "at": [0, 5.57, -1.68]},
  table: {"joint": null, "at": [0, 0, -3.97]},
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
  const Q=(c,...v)=>add.face(c,detail&&c===0x394949?'glass':'body',...v);
  function mark(x,y,z,w){
    if(detail&&!burnt)for(const s of sides)
      F(x,y+.003,z+s*w*.155,w,.01,w*.299,s>0?0x267ac0:0xffcd38);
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

  for(const [name,{at:[x,Y0,z]}] of Object.entries(JOINTS)){
    if(!name.startsWith('wheel'))continue;
    add.joint(name);
    const s=Math.sign(x),y=burnt?.27:Y0,r=burnt?.27:WHEEL_RADIUS_M,q=x+s*r*.37;
    C([x-r*.37,y,z],[x+r*.37,y,z],r,burnt?deep:black,'body');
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

  // Crew compartment, bonnet and service body.
  B(0,.555,0,1.534,.36,5.32,deep);
  B(0,.856,-1.73,1.924,.268,2.04,dust);
  B(0,1.396,-1.731,1.82,.862,1.956,olive);
  F(0,1.843,-1.731,1.88,.064,2.01,sand);
  B(0,.945,.395,1.91,.642,2.31,olive);
  hull(sand,[.75,1.947,1.239,2.109],[1.198,1.93,1.213,2.109],[1.317,1.81,1.05,2.042]);
  B(0,.665,2.671,2.04,.24,.18,dust);
  F(0,1.029,2.716,.987,.358,.054,black);
  for(let i=-3;i<=3;i++)F(0,1.033+.048*i,2.751,.957,.018,.031,metal);
  if(!burnt){
    hull(0x394949,[1.245,1.896,2.31,.395],[1.82,1.63,1.81,.245]);
    B(0,1.839,.245,1.708,.084,1.903,sand);
    mark(0,1.881,.53,.495);
  }else{
    B(0,1.31,.27,1.62,.115,1.835,black);
    B(.084,1.389,.156,1.642,.079,1.69,trim,.09);
  }
  for(const s of sides){
    const x=s*.965;
    if(!burnt){
      for(const [a,b] of [[1.537,1.14],[.287,.287],[-.741,-.649]])
        C([s*.934,1.247,a],[s*.805,1.822,b],.048,b<0?sand:olive);
      F(1.008*s,1.326,1.211,.242,.156,.122,deep);
      F(.697*s,1.906,.241,.046,.069,1.668,black);
    }
    for(const z of [-.206,.884]){
      F(x,.99,z,.042,.521,1.062,z>0?sand:trim);
      F(s*.995,1.164,z-.344,.048,.044,.187,black);
    }
    F(.851*s,.461,.112,.324,.078,2.076,dust);
    for(const z of [1.819,-1.737]){
      F(.986*s,.855,z,.116,.106,.786,dust);
      for(const d of sides)C([.998*s,.854,z+d*.35],[.998*s,.685,z+d*.501],.048,dust);
    }
    F(.696*s,1.107,2.713,.392,.168,.045,burnt?black:0xffe3ad,0,'light');
    F(.814*s,.865,-2.763,.182,.129,.042,burnt?black:0xb13321,0,'light');
    F(.916*s,1.392,-2.17,.048,.709,.923,sand);
    F(.945*s,1.441,-2.491,.042,.154,.052,black);
    F(.917*s,1.419,-1.207,.053,.576,.683,deep);
    for(let i=-2;i<=2;i++)F(.955*s,1.42+i*.096,-1.207,.048,.045,.615,metal);
    F(.445*s,1.395,-2.716,.857,.741,.042,trim);
    F(.114*s,1.385,-2.748,.052,.192,.044,black);
    for(const z of [-2.489,2.437]){
      B(.997*s,.659,z,.578,.151,.168,trim);
      B(1.216*s,.478,z,.118,.956,.121,metal);
      F(1.216*s,.624,z,.179,.57,.184,deep);
      F(1.216*s,.038,z,.352,.076,.338,dust);
    }
  }

  // Mast socket and two telescoping sections.
  const m=-1.68;
  C([0,1.79,m],[0,1.952,m],.324,deep);
  B(0,burnt?1.998:2.51,m,.206,burnt?.398:1.43,.206,trim);
  if(burnt){
    C([-1.97,.112,1.61],[-1.97,.416,-1.31],.112,metal,'body');
    B(-1.97,.421,-1.343,.818,.143,.132,deep);
    B(-1.97,.42,-1.346,.15,.82,.146,trim);
    for(const s of sides){
      B(-1.97+s*.409,.42,-1.34,.095,.35,.63,olive);
      B(-1.97,.421875+s*.375,-1.34,.364,.09375,.636,black);
    }
    return;
  }
  B(0,4.06,m,.119,1.755,.119,metal);
  for(const [y,r] of [[2.116,.168],[3.165,.155],[4.022,.101],[4.71,.127]])
    C([0,y-.05,m],[0,y+.05,m],r,deep);
  for(const s of sides){
    C([s*.589,1.848,m],[0,2.426,m],.034,trim);
    const wire=[[s*.31,1.86,-2.22],[s*.125,2.168,m-.109],[s*.092,3.16,m-.114],[s*.066,4.01,m-.075],[0,4.78,m-.071]];
    wire.slice(1).forEach((p,i)=>C(wire[i],p,.019,black));
  }
  add.joint('head');
  B(0,4.978,m,.91,.143,.163,deep);
  B(0,4.972,m,.152,.168,.908,trim);
  for(const s of sides){
    B(.451*s,5.072,m,.094,.684,.362,sand);
    B(0,5.072,m+.451*s,.362,.684,.094,sand);
    F(.499*s,5.072,m,.023,.619,.308,0xcac5a2);
    F(0,5.072,m+.499*s,.308,.619,.023,0xcac5a2);
    for(const y of [4.832,5.309]){
      F(s*.393,y,m,.041,.058,.322,metal);
      F(0,y,m+s*.393,.322,.058,.041,metal);
    }
  }
  C([0,4.756,m],[0,5.505,m],.102,olive);
  C([0,5.49,m],[0,5.57,m],.063,0xb13321,'light');
  for(const [x,z,h] of [[.293,0,.87],[-.286,0,.689],[0,.281,.776]]){
    B(x,5+h/2,m+z,.023,h,.023,black);
    C([x,5.032,m+z],[x,5.24,m+z],.038,metal);
  }
  C([0,4.89,m+.283],[0,4.746,m+.283],.095,dust);
  C([0,4.758,m+.283],[0,4.695,m+.283],.079,0x394949,'glass');
  C([0,4.704,m+.283],[0,4.668,m+.283],.061,black);
  C([0,4.679,m+.283],[0,4.657,m+.283],.039,0x58727b,'glass');
  add.joint(null);
  if(!detail)return;

  // Folding desk, power pack and reel.
  F(0,.744,-3.214,1.22,.056,.625,dust);
  for(const s of sides){
    for(const d of sides)F(s*.48+d*.023,.014,-3.214+d*.295,.069,.028,.081,black);
    for(const d of sides)C([s*.48+d*.023,.0135,-3.214+d*.295],[s*.48+d*.023,.735,-3.214-d*.251],.021,metal);
    F(1.94+s*.328,.288,-1.551,.047,.576,.506,deep);
    C([1.94+s*.139,.225,-2.271],[1.94+s*.174,.225,-2.271],.225,dust);
  }
  F(0,.783,-3.235,.432,.032,.283,black);
  F(0,.801,-3.209,.386,.012,.161,metal);
  F(0,.926,-3.102,.428,.276,.031,black);
  F(0,.928,-3.12,.389,.231,.014,0x58727b,0,'glass');
  F(1.94,.251,-1.551,.649,.426,.446,trim);
  F(1.94,.507,-1.551,.676,.114,.477,sand);
  C([1.884,.56,-1.551],[1.884,.597,-1.551],.073,black);
  for(let i=-2;i<=2;i++)F(1.94+i*.092,.255,-1.78,.046,.298,.036,black);
  C([1.79,.225,-2.271],[2.09,.225,-2.271],.176,black);
  C([1.735,.225,-2.271],[2.145,.225,-2.271],.062,metal);
  const lead=[[1.94,.236,-1.77],[1.94,.116,-2.165],[1.94,.018,-2.61],[1.52,.018,-2.964],[.716,.018,-2.945],[.713,1.159,-2.728]];
  lead.slice(1).forEach((p,i)=>C(lead[i],p,.017,black));
  C([.718,1.154,-2.744],[.181,.787,-3.179],.011,black);
}
