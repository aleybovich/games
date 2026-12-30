// Double-cab pickup • twin mount
export const WHEEL_RADIUS_M = 0.398;
export const JOINTS = {
  turret: {"parent": null, "at": [0, 0.94, -1.34]},
  gun: {"parent": "turret", "at": [0, 2.32, -1.34]},
  light: {"parent": "gun", "at": [0.52, 2.39, -1.22]},
  wheelFL: {"parent": null, "at": [0.858, 0.398, 1.819]},
  wheelFR: {"parent": null, "at": [-0.858, 0.398, 1.819]},
  wheel2L: {"parent": null, "at": [0.858, 0.398, -1.737]},
  wheel2R: {"parent": null, "at": [-0.858, 0.398, -1.737]}
};
export const POINTS = {
  gunL: {"joint": "gun", "at": [0.115, 2.32, 0.61]},
  gunR: {"joint": "gun", "at": [-0.115, 2.32, 0.61]},
  lamp: {"joint": "light", "at": [0.52, 2.39, -1.017]},
  gunner: {"joint": "turret", "at": [0, 0.94, -2.31]},
  grip: {"joint": "gun", "at": [0, 2.19, -1.86]},
  smoke: {"joint": null, "at": [0, 1.32, 2.06]}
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

  // Sills, load floor and separate bed rails.
  B(0,.555,0,1.48,.36,5.32,deep);
  B(0,.835,-1.624,1.86,.21,2.27,dust);
  for(const s of sides){
    B(.919*s,1.065,-1.66,.133,.49,2.19,s<0?olive:sand);
    F(.919*s,1.322,-1.66,.152,.034,2.2,deep);
    F(.995*s,.87,-1.77,.056,.14,1.01,dust);
    F(.92*s,1.13,-2.759,.105,.27,.031,burnt?black:0xb13321,0,'light');
    F(.87*s,.446,.01,.31,.082,2.04,dust);
    F(.98*s,.85,1.818,.08,.13,1.03,dust);
  }
  B(0,1.085,-2.706,1.73,.421,.107,trim);
  F(0,1.194,-2.773,.32,.065,.045,black);
  F(0,.632,-2.702,1.94,.16,.187,dust);
  B(0,.945,.489,1.91,.642,2.12,olive);
  hull(sand,[.75,1.947,1.239,2.109],[1.198,1.93,1.213,2.109],[1.317,1.81,1.05,2.042]);
  if(detail){
    add.face(olive,'fine',[-.161,1.32,1.522],[.155,1.32,2.528],[.895,1.32,2.528],[.895,1.32,1.522]);
    for(let i=-4;i<=4;i++)F(.172*i,.943,-1.599,.045,.014,1.952,trim);
    for(const s of sides){
      F(s*.786,1.035,-1.756,.175,.226,.97,deep);
      F(s*.79,1.154,-1.756,.193,.038,.992,dust);
      for(const z of [1.819,-1.737]){
        const x=1.003*s;
        F(x,.852,z,.083,.082,.733,dust);
        for(const d of sides){
          C([x,.853,z+d*.334],[x,.666,z+d*.502],.049,dust);
          F(s*.945,.613,z+d*.49,.136,.24,.078,dust);
        }
      }
      F(.665*s,1.229,2.684,.434,.042,.105,deep);
      F(s*.952,.93,-2.46,.092,.224,.425,trim);
      F(s*.958,1.092,-1.018,.087,.293,.518,olive);
      F(s*.925,.478,.019,.067,.061,1.852,metal);
    }
  }
  hull(burnt?black:0x394949,[1.245,1.896,2.135,.493],[burnt?1.421:1.82,1.63,1.61,.346]);
  if(!burnt){
    B(0,1.839,.346,1.708,.084,1.7,sand);
    mark(0,1.881,.604,.495);
    if(detail){
      add.face(0x58727b,'glass',[-.852,1.3,1.526],[.852,1.3,1.526],[.745,1.787,1.179],[-.745,1.787,1.179]);
      for(const s of sides){
        C([s*.918,1.231,1.539],[s*.789,1.82,1.129],.044,olive);
        C([s*.924,1.24,-.524],[s*.806,1.82,-.424],.058,sand);
        C([s*.944,1.249,.334],[s*.812,1.831,.334],.049,olive);
        F(s*.697,1.928,.321,.043,.082,1.57,black);
        F(s*.986,1.335,1.218,.198,.144,.124,deep);
        for(const z of [-.344,.266,.943])F(0,1.937,z,1.41,.045,.044,metal);
      }
      C([-.63,1.96,-.398],[.63,1.96,-.398],.079,deep);
      for(const x of [-.42,.42])C([x-.04,1.96,-.398],[x+.04,1.96,-.398],.084,dust);
    }
  }else{
    B(.109,1.456,.129,1.649,.089,1.34,trim,.13);
    C([-.8,1.43,.92],[.824,1.513,.58],.046,metal);
  }
  for(const s of sides){
    for(const z of [-.044,.966]){
      F(.959*s,.984,z,.038,.526,.983,z>0?sand:trim);
      F(.989*s,1.167,z-.287,.041,.042,.184,black);
    }
    F(.964*s,.687,.492,.04,.093,2.109,dust);
    F(.696*s,1.107,2.713,.392,.168,.045,burnt?black:0xffe3ad,0,'light');
    F(.669*s,.68,2.765,.176,.069,.04,burnt?deep:0xffcc78,0,'light');
  }
  B(0,.665,2.671,2.04,.24,.18,dust);
  F(0,1.029,2.716,.987,.358,.054,black);
  for(let i=-3;i<=3;i++)F(0,1.033+.048*i,2.751,.957,.018,.031,metal);

  add.joint('turret');
  C([0,.925,-1.34],[0,burnt?1.756:2.31,-1.34],.095,deep,'body');
  C([0,.934,-1.34],[0,.997,-1.34],.278,trim);
  if(burnt){
    B(.147,1.731,-1.388,.49,.241,.89,black,.45);
    C([.177,1.73,-1.15],[.68,1.565,.096],.038,trim,'body');
    return;
  }
  B(0,2.195,-1.34,.53,.189,.22,trim);
  C([0,1.032,-1.34],[0,1.572,-1.34],.134,trim);
  for(const s of sides)C([0,1.886,-1.34],[.229*s,2.314,-1.34],.046,metal);
  for(const s of sides)C([0,1.168,-1.34],[.353*s,.955,-1.34],.029,metal);
  add.joint('gun');
  B(0,2.323,-1.39,.409,.187,.631,deep);
  B(0,2.244,-1.104,.739,.094,.149,trim);
  C([-.267,2.32,-1.34],[.267,2.32,-1.34],.111,metal);
  F(0,2.434,-1.359,.091,.059,.41,black);
  for(const s of sides){
    F(s*.339,2.441,-1.122,.074,.307,.031,trim);
    F(s*.411,2.25,-1.409,.039,.062,.389,deep);
    for(let i=0;i<6;i++)F(s*.276,2.429,-1.542+.049*i,.18,.037,.026,dust);
  }
  for(const s of sides){
    const x=.115*s;
    C([x,2.32,-1.152],[x,2.32,.61],.036,black,'body');
    C([x,2.32,-1.07],[x,2.32,-.46],.061,metal);
    C([x,2.32,.488],[x,2.32,.609],.052,metal);
    for(let i=0;i<5;i++)C([x,2.32,-1.036+i*.11],[x,2.32,-1.003+i*.11],.064,black);
    B(.302*s,2.261,-1.419,.217,.264,.426,s>0?sand:olive);
    F(.302*s,2.395,-1.419,.232,.038,.449,deep);
    C([x,2.309,-1.666],[.2*s,2.256,-1.86],.022,metal);
    C([.2*s,2.102,-1.86],[.2*s,2.281,-1.86],.026,black);
    B(s*.291,2.404,-1.083,.224,.484,.064,olive);
  }
  B(.435,2.269,-1.234,.216,.074,.087,metal);
  C([.344,2.219,-1.219],[.52,2.276,-1.219],.039,metal);
  add.joint('light');
  C([.52,2.39,-1.366],[.52,2.39,-1.032],.158,deep,'body');
  C([.52,2.39,-1.041],[.52,2.39,-1.017],.136,0xffedbb,'light');
}
