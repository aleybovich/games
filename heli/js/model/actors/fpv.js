// Fibre-guided quad • propellers turn about local Y
export const JOINTS = {
  prop1: {parent:null,at:[.124,.09,.124]},
  prop2: {parent:null,at:[-.124,.09,.124]},
  prop3: {parent:null,at:[-.124,.09,-.124]},
  prop4: {parent:null,at:[.124,.09,-.124]}
};
export const POINTS = {
  spool: {joint:null,at:[0,-.057,-.375]}
};

export function build(add, { variant = 0, detail = true } = {}) {
  add.joint(null);
  const black=0x252c2c, carbon=0x363b3b, metal=0x515847, olive=0x899155, deep=0x56623e;
  const ivory=0xe5e4d9, sand=0xcfb57e, sides=[-1,1];
  const B=(x,y,z,w,h,l,c,a=0,tag='body')=>add.box(x,y,z,w,h,l,c,tag,a);
  const C=(a,b,r,c,tag='fine')=>add.cyl(...a,...b,r,c,tag);
  const face=(c,...p)=>add.face(c,'body',...p);
  function shell(y,rows){
    const n=detail?10:4;
    let last;
    for(const [z,r,c] of rows){
      const ring=Array.from({length:n},(_,i)=>{
        const a=i*2*Math.PI/n;
        return [r*Math.cos(a),y+r*Math.sin(a),z];
      });
      if(!last)face(c,...ring.slice().reverse());
      else ring.forEach((p,i)=>{const j=(i+1)%n;face(c,last[i],last[j],ring[j],p)});
      last=ring;
    }
    face(rows[rows.length-1][2],...last);
  }

  // Stacked diagonal spars, pack and forward camera.
  for(const s of sides)B(0,s*.003,0,.021,.01,.355,carbon,s*Math.PI/4);
  B(0,.005,0,.067,.037,.19,black);
  B(0,.048,-.006,.061,.056,.133,metal);
  B(0,.025,.103,.044,.044,.039,carbon);
  shell(-.057,detail?
    [[-.375,.006,black],[-.365,.009,metal],[-.284,.047,ivory],[-.274,.051,ivory],[-.131,.051,ivory],[-.117,.043,ivory]]:
    [[-.375,.007,ivory],[-.28,.052,ivory],[-.103,.052,ivory]]);
  shell(-.057,detail?
    [[-.119,.028,metal],[-.048,.031,deep],[.066,.034,deep],[.118,.052,olive],[.174,.052,olive],
     [.193,.048,deep],[.337,.013,olive],[.35,.011,sand],[.375,.008,metal]]:
    [[-.109,.045,deep],[.167,.053,olive],[.375,.008,olive]]);
  if(detail){
    B(0,-.016,-.081,.052,.035,.153,metal);
    for(const s of sides){
      B(0,.044,s*.038,.069,.072,.015,black);
      B(0,.005,s*.074,.076,.046,.018,carbon);
      C([0,-.057,.035+s*.057],[0,-.057,.05+s*.057],s>0?.05:.038,black);
      C([0,-.057,-.209+s*.069],[0,-.057,-.198+s*.069],.055,metal);
      C([s*.025,-.005,-.058],[s*.034,-.034,-.16],.006,carbon);
      B(s*.024,.02,.099,.009,.048,.046,metal);
    }
    C([0,.027,.117],[0,.031,.137],.017,black);
    C([0,.03,.132],[0,.032,.142],.011,0x478899,'glass');
    B(0,.06,-.076,.043,.018,.019,sand);
    C([.019,.037,-.067],[.019,.013,-.105],.0045,0xb15337);
  }
  for(const [name,{at:[x,y,z]}] of Object.entries(JOINTS)){
    add.joint(null);
    const phi=(x<0?Math.PI:0)+(x*z>0?.09:-.12);
    if(detail){
      C([x,-.012,z],[x,.065,z],.019,black,'body');
      C([x,.052,z],[x,.059,z],.023,0xac764a);
      C([x,.062,z],[x,.074,z],.021,metal);
      C([x,.03,z],[x,.091,z],.007,black);
    }else B(x,.039,z,.032,.102,.032,metal);
    add.joint(name);
    if(!detail){B(x,y,z,.242,.006,.018,black,phi);continue}
    C([x,.083,z],[x,.099,z],.011,metal);
    for(let i=0;i<3;i++){
      const a=phi+i*2*Math.PI/3,co=Math.cos(a),si=Math.sin(a);
      const blade=(r,w,h)=>[x+r*co-w*si,y+h,z+r*si+w*co];
      const rim=h=>[[.007,-.005],[.062,-.012],[.119,.001],[.121,.011],[.072,.014],[.007,.005]].map(([r,w])=>blade(r,w,h));
      const lo=rim(-.002),hi=rim(.002);
      face(black,...lo);face(carbon,...hi.slice().reverse());
      lo.forEach((p,k)=>{const j=(k+1)%lo.length;face(black,p,hi[k],hi[j],lo[j])});
    }
  }
  add.joint(null);
}
