// Four-rotor interceptor • local centreline y = 0.22
export const JOINTS = {
  prop1: {"parent": null, "at": [0.104, 0.324, -0.13]},
  prop2: {"parent": null, "at": [-0.104, 0.324, -0.13]},
  prop3: {"parent": null, "at": [-0.104, 0.116, -0.13]},
  prop4: {"parent": null, "at": [0.104, 0.116, -0.13]}
};
export const POINTS = {
  tail: {"joint": null, "at": [0, 0.22, -0.225]},
  nose: {"joint": null, "at": [0, 0.22, 0.225]}
};

export function build(add, { variant = 0, detail = true } = {}) {
  add.joint(null);
  const olive=0x8a945a, sand=0xcfb57e, metal=0x515847, black=0x252c2c;
  const face=(c,...p)=>add.face(c,'body',...p);
  const tube=(x,y,z,Z,r,c,tag='fine')=>{if(detail)add.cyl(x,y,z,x,y,Z,r,c,tag)};
  const count=detail?12:5;
  let prev;
  // Longitudinal stations of the faceted ogive.
  for(const [z,r,c] of (detail?
    [[-.225,.019,metal],[-.206,.029,metal],[-.152,.042,sand],[-.084,.046,olive],[.081,.046,olive],[.148,.039,sand],[.187,.029,sand],[.213,.015,metal],[.224,.009,black]]:
    [[-.225,.022,metal],[-.109,.046,sand],[.11,.046,olive],[.225,.009,sand]])){
    const ring=Array.from({length:count},(_,i)=>{
      const a=(i+.5)*2*Math.PI/count;
      return [r*Math.cos(a),.22+r*Math.sin(a),z];
    });
    if(!prev)face(metal,...ring.slice().reverse());
    else ring.forEach((p,i)=>{const j=(i+1)%count;face(c,prev[i],prev[j],ring[j],p)});
    prev=ring;
  }
  face(black,...prev);
  tube(0,.22,.206,.219,.013,black);
  tube(0,.22,.221,.225,.007,0x478899,'glass');
  tube(0,.22,-.221,-.213,.026,metal);
  if(detail){
    for(const s of [-1,1]){
      add.box(0,.2646,.032+s*.008,.022,.002,.0159,s>0?0x187fc9:0xffcd38,'fine');
      add.box(s*.044,.22,-.018,.004,.014,.108,metal,'fine');
    }
  }
  for(const [name,{at:[x,y,z]}] of Object.entries(JOINTS)){
    add.joint(null);
    const u=x/Math.abs(x),v=Math.sign(y-.22);
    const point=(r,w,Z)=>[u*r-v*w,.22+v*r+u*w,Z];
    const side=w=>[point(.019,w,-.127),point(.104,w,-.131),point(.019,w,.033)];
    const a=side(-.005),b=side(.005);
    face(sand,...a);face(olive,...b.slice().reverse());
    for(let i=0;i<3;i++){const j=(i+1)%3;face(metal,a[j],a[i],b[i],b[j])}
    tube(x,y,-.128,-.084,.018,metal);
    tube(x,y,-.09,-.079,.015,sand);

    add.joint(name);
    const phi=(u*v>0?.71:-.44),co=Math.cos(phi),si=Math.sin(phi);
    const tip=(r,w)=>[x+co*(u*r-v*w)-si*(v*r+u*w),y+si*(u*r-v*w)+co*(v*r+u*w),z];
    const blade=[tip(-.056,-.006),tip(.056,-.006),tip(.056,.006),tip(-.056,.006)];
    const fore=blade.map(([a,b])=>[a,b,z+.0016]);
    const aft=blade.map(([a,b])=>[a,b,z-.0016]);
    face(black,...fore);face(black,...aft.slice().reverse());
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      face(black,aft[i],aft[j],fore[j],fore[i]);
    }
    if(detail){
      tube(x,y,-.1465,-.123,.011,olive);
      for(const s of [-1,1]){
        const band=[tip(.038*s,-.0059),tip(.044*s,-.0059),tip(.044*s,.0059),tip(.038*s,.0059)];
        if(s<0)band.reverse();
        for(const d of [-1,1]){
          const pts=band.map(([a,b])=>[a,b,z+d*.00174]);
          add.face(0xd9b451,'fine',...(d<0?pts.reverse():pts));
        }
      }
    }
  }
  add.joint(null);
}
