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

  if(!wreck){
    for(const i of sides){
      B(i*5.89,1.72,0,.22,3.44,20,g);
      for(let a=-4;a<=4;a++)F(i*5.75,1.69,a*2.4,.22,3.38,.2,t);
    }
    B(0,1.71,-9.88,11.6,3.42,.24,d);
    shell(p,[3.39,12.41,20.34],[4.79,1.46,20.34]);
    for(let a=-5;a<=5;a++)for(const i of sides){
      C(i*6.19,3.42,a*1.85,i*.72,4.8,a*1.85,.038,g);
      for(let b=1;b<=4;b++){
        const x=.74+b*1.06;
        F(i*x,4.81-.256*(x-.73),a*1.84,.44,.14,1.26,(b+a*i)%3?g:t,.2*i);
      }
    }
    for(const i of sides)F(i*4.5,.41,-6,1.65,.82,4.6,t);
  }else{
    for(const i of sides){
      B(i*5.86,.47,0,.28,.94,19.9,d);
      shell(i>0?g:t,[0,5.83,17,i*2.92,i],[1.13,2.11,13,i*4.72,i]);
      for(let a=-4;a<=4;a++)C(i*5.8,1.28,a*2,i*.34,.13,a*2+i,.095,k);
    }
  }

}
