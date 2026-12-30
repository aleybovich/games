export const JOINTS = {};
export const POINTS = {};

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

  if(!variant){
    B(0,1,0,11.4,2,4.43,t);
    shell(g,[1.17,12,5],[2.39,10.94,4.13],[2.68,6.61,3.84]);
    for(let a=-8;a<=8;a+=2){
      for(const i of sides){
        F(a*.59,.6,i*2.22,.56,1.13,.052,a%3?p:d);
        C(a*.66,1.19,i*2.504,a*.6,2.4,i*2.07,.027,d);
      }
      if(Math.abs(a)<6)for(let b=-3;b<=3;b++)F(a*.55,2.69,b*.49,.47,.03,.34,[p,d,0x77744d][Math.abs(3*a+b+a*b)%3],a+b);
    }
  }else if(variant===1){
    for(let a=0;a<3;a++)for(let b=0;b<4-a;b++){
      const z=(b-(3-a)/2)*.86,y=.32+a*.64;
      B(0,y,z,5.72-.02*a,.64,.82,b%2?p:g);
      for(const x of [-2.42,-1.47,1.47,2.42])F(x,y+.013,z,.11,.653,.85,d);
      for(const i of sides)F(i*(2.86-.01*a),y,z,.05,.19,.47,t);
    }
  }else if(variant===2){
    shell(0x78734d,[0,10,11.8],[3.35,5.87,8,0,.44],[3.64,4.16,6.18]);
    B(0,1.47,4.83,4.77,2.94,2.34,m);
    for(const i of sides){
      B(i*.82,1.22,6.04,1.61,2.44,.13,d);
      for(let a=0;a<3;a++)F(i*.82,.35+a*.86,6.12,1.53,.1,.07,g);
      F(i*.22,1.13,6.19,.07,.41,.13,k);
    }
    B(0,2.91,5.38,5.1,.26,1.84,0x989582);
    C(-1.3,3,-1,-1.3,4.06,-1,.2,d);
    F(-1.3,4.07,-1,.62,.09,.62,p);
  }else{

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
