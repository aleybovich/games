export const JOINTS = {
  "sock": {
    "parent": null,
    "at": [
      0.0,
      6.0,
      0.0
    ]
  }
};
export const POINTS = {
  "hoseOut": {
    "joint": null,
    "at": [
      2.0,
      0.72,
      4.31
    ]
  },
  "handle": {
    "joint": null,
    "at": [
      0.0,
      1.0,
      -1.24
    ]
  },
  "lamp": {
    "joint": null,
    "at": [
      0.0,
      4.81,
      0.215
    ]
  }
};

export function build(add, { variant = 0, detail = true } = {}) {
  add.joint(null);
  const sides=[-1,1], wreck=false;
  const [g,p,d,k,m,t]=wreck?[0x393635,0x524b43,0x242425,0x1b1b1c,0x71665a,0x834932]:
    [0x70764a,0xb9a275,0x333f2e,0x272929,0x828471,0x796c50];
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

  const blue=0x2778b9,gold=0xffce42,white=0xeee4bc;
  const flag=(x,y,z)=>{
    F(x,y+.06,z,.39,.12,.028,blue);
    F(x,y-.06,z,.39,.12,.028,gold);
  };
  switch(variant){
  case 0:
    B(0,.021,0,24,.042,24,m);
    for(const i of sides){
      B(2.58*i,.049,0,1.19,.012,9,white);
      for(const j of sides){
        B(i*11.34,.059,j*11.34,.52,.034,.52,d);
        F(i*11.34,.077,j*11.34,.39,.006,.39,0xffce67,0,'light');
        F(i*9.53,.048,j*10.42,2.9,.01,.22,white);
        F(i*10.87,.048,j*9,.22,.01,2.6,white);
      }
    }
    B(0,.049,0,3.97,.012,1.23,white);
    for(let a=-11;a<=11;a++){
      F(a,.042,0,.018,.003,23.98,d);
      if(a%3===0)F(0,.043,a,23.99,.003,.028,d);
    }
    break;
  case 1:
    shell(g,[0,6,10],[2.03,5.8,9.88],[3.36,.32,9.88]);
    B(0,1.08,4.98,1.91,2.16,.18,p);
    F(0,1,5.08,.09,2,.04,d);
    flag(.59,1.72,5.08);
    for(const i of sides)for(let a=-2;a<=2;a++){
      C(i*3.82,.025,a*2.28,i*2.9,2.04,a*2.28,.025,t);
      C(i*2.9,2.04,a*2.28,0,3.45,a*2.28,.035,p);
      F(i*2.97,1.31,a*2.28,.08,.54,1.06,d);
    }
    break;
  case 2:
    for(const i of sides){
      shell(t,[0,1.3,6.5,i*3.72],[.68,.52,5.7,i*3.72]);
      shell(t,[0,6.9,1.15,0,i*2.83],[.68,6.45,.55,0,i*2.83]);
    }
    shell(g,[0,5.3,3.46],[.48,6,4.06],[1.17,4.77,3.21]);
    B(2,.67,3.66,.83,1.34,.92,p);
    C(.6,.58,3.62,1.62,.58,3.62,.49,k,'body');
    for(const x of [.62,1.49])C(x,.58,3.62,x+.06,.58,3.62,.56,g);
    F(2,1,4.13,.55,.38,.04,d);
    C(2,.72,4.09,2,.72,4.31,.088,m);
    C(2,.73,3.56,2,.57,1.71,.062,k);
    flag(2,.35,4.13);
    break;
  case 3:
    B(0,.51,0,3.77,1.02,2.36,g);
    for(let a=0;a<3;a++){
      C(-1.77,1.26,a*.5-.89,1.73,1.26,a*.5-.89,.24,p,'body');
      C(1.721,1.26,a*.5-.89,1.75,1.26,a*.5-.89,.19,d);
      for(const i of sides)C(i*1.37,1.26,a*.5-.89,i*1.37+.1,1.26,a*.5-.89,.25,d);
    }
    B(0,1.12,.74,3.32,.22,.62,t);
    for(let a=-13;a<=13;a++){
      C(a*.107,1.28,.54,a*.107,1.28,.9,.044,0xc09b51);
      C(a*.107,1.28,.89,a*.107,1.28,.99,.03,0x835337);
    }
    for(let a=-1;a<=1;a++)F(0,.49,a*1.14,3.82,.115,.11,p);
    flag(1.4,.76,1.19);
    break;
  case 4:
    B(0,.36,-.21,.91,.13,2.11,g);
    for(const i of sides){
      C(.45*i,.27,0,.59*i,.27,0,.27,k,'body');
      C(.58*i,.27,0,.61*i,.27,0,.13,p);
      C(.37*i,.36,-.79,.37*i,.99,-1.24,.032,g);
    }
    B(0,1,-1.24,.84,.064,.064,d);
    B(0,.68,-1.24,.063,.65,.068,g);
    F(0,.36,-1.04,.05,.064,.44,g);
    for(let n=0;n<6;n++){
      const big=n===0||n===5,x=(n-2.5)*.143,r=big?.06:.04,y=.425+r*.5,l=big?1.05:.8,c=big?white:m;
      if(detail){
        C(x,y,-l,x,y,l-.12,r,c);
        C(x,y,l-.12,x,y,l,r*.72,d);
        C(x,y,l-.28,x,y,l-.22,r+.003,gold);
        F(x,y,-l+.1,.139,.013,.18,g);
        F(x,y+r,-l+.1,.014,.091,.16,d);
      }
      {
        const end=z=>[[x-r*.74,y-r*.5,z],[x+r*.74,y-r*.5,z],[x,y+r*.88,z]];
        const a=end(-l+.002),b=end(l-.121);
        Q(c,...b);Q(c,...a.reverse());a.reverse();
        for(let i=0;i<3;i++){let j=(i+1)%3;Q(c,a[i],a[j],b[j],b[i])}
      }
    }
    break;
  case 5:
    B(0,.59,-1.63,5.94,1.18,.61,t);
    B(-2.65,.59,.34,.6,1.18,3.33,t);
    for(let n=0;n<5;n++){
      for(let a=0;a<10;a++)F(-2.7+a*.6+(n%2)*.09,.126+n*.244,-1.63,.596,.241,.74,(a+n)%3?p:g,.03*Math.sin(n+a));
      for(let a=0;a<6;a++)F(-2.65,.126+n*.244,-1.03+a*.55,.71,.241,.54,a%3?p:g);
    }
    break;
  case 6:
    B(0,.55,0,1.89,1.1,1.25,g);
    C(0,1,0,0,4.84,0,.078,m,'body');
    B(0,4.81,0,1.47,.41,.32,d);
    for(const i of sides)F(.36*i,4.81,.18,.61,.32,.07,0xffefa9,0,'light');
    for(let a=0;a<9;a++)F(-.42,.22+a*.078,.63,.78,.046,.041,k);
    flag(.58,.73,.64);
    break;
  case 7:
    C(0,0,0,0,6,0,.069,m,'body');
    add.joint('sock');
    B(0,6.21,.22,.07,.49,.51,d);
    for(let a=0;a<5;a++){
      const ring=(n,i)=>[Math.cos(i*Math.PI/3)*(.42-.049*n),6-.14*n+Math.sin(i*Math.PI/3)*(.42-.049*n),.43+n*.49];
      for(let i=0;i<6;i++)Q(a%2?white:0xd85d32,ring(a,i),ring(a,i+1),ring(a+1,i+1),ring(a+1,i));
    }
    
    break;
  case 8:
    B(0,1.37,0,4.83,2.74,3.69,p);
    B(0,2.78,0,5.16,.18,3.98,g);
    B(-1.41,1.07,1.87,1.16,2.14,.13,d);
    C(1.89,2.83,-1,1.89,5.94,-1,.047,m,'body');
    for(let a=0;a<3;a++)F(-.17+a*.95,1.69,1.86,.86,1,.08,0x3e5863,0,'glass');
    flag(-1.4,1.6,1.94);
    break;
  case 9:
    shell(t,[0,7,7],[2.17,4.86,5.9]);
    B(0,1,3.37,2.16,2,.39,d);
    shell(g,[2.15,5.97,7.58],[2.79,4.39,5.88]);
    for(let a=-9;a<=9;a++)C(a*.29,2.13,-3.71,a*.29,2.13,3.89,.145,0x927150);
    for(const i of sides)C(i*1.16,0,3.54,i*1.16,2.14,3.54,.14,t);
    break;
  case 10:{

    const R=variant===10?4:6;
    function rim(i,r,h){
      const a=i*Math.PI/6,s=R*r*(1+.073*Math.cos(5*a));
      return [s*Math.cos(a),h,s*Math.sin(a)];
    }
    for(let i=0;i<12;i++){
      const row=n=>[rim(n,.41,.024),rim(n,.64,R*(.064+.022*Math.cos(n*Math.PI/2))),rim(n,1,0)];
      const a=row(i),b=row(i+1);
      Q(k,[0,.024,0],b[0],a[0]);
      for(let j=0;j<2;j++){
        Q(j?0x504339:0x302c2b,a[j],b[j],b[j+1]);
        Q(j?0x574a40:0x393330,a[j],b[j+1],a[j+1]);
      }
      const [x,,z]=rim(i,.29,0);
      F(x,.085,z,.17,.13,i%3?.44:.84,i%2?0x6d4838:k,i*2.1);
    }
  }
  }

}
