'use strict';
/* Tidewater ice in landmark-local metres. Shared with the terrain worker, which has the exact ground
   triangles for this detail level. Keep the loose ice and its solids on the same random stream at both LODs. */

// The tongue's centre line as points every rowM, from the snout (in the water) up: [{ x, z, w, s }] in the
// landmark's space, s the distance from the snout. The record's path is rounded off first (corner cutting).
function glacierCentreLine(landmark,rowM){
  let points=landmark.path.map(p=>({x:p.x-landmark.x,z:p.z-landmark.z,w:p.w}));
  for(let pass=0;pass<2;pass++){
    const cut=[points[0]];
    for(let i=0;i+1<points.length;i++){
      const a=points[i],b=points[i+1];
      cut.push({x:a.x*0.75+b.x*0.25,z:a.z*0.75+b.z*0.25,w:a.w*0.75+b.w*0.25});
      cut.push({x:a.x*0.25+b.x*0.75,z:a.z*0.25+b.z*0.75,w:a.w*0.25+b.w*0.75});
    }
    cut.push(points[points.length-1]);
    points=cut;
  }
  return resampleLine(points,rowM);
}
// Points every stepM along a line of { x, z, w } points, each with s, its distance from the first.
function resampleLine(points,stepM){
  const line=[];
  let before=0,next=0; // the length of the line before segment i, and the distance of the next point wanted
  for(let i=0;i+1<points.length;i++){
    const a=points[i],b=points[i+1],length=Math.hypot(b.x-a.x,b.z-a.z);
    for(;next<=before+length&&length>0;next+=stepM){
      const t=(next-before)/length;
      line.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,w:a.w+(b.w-a.w)*t,s:next});
    }
    before+=length;
  }
  return line;
}
// A broad tangent follows the valley rather than each 35 m turn of the survey. Limit the inside
// radius before interpolating sections, and stop at the first wall or drop on either side.
function glacierSections(landmark,ground){
  const line=glacierCentreLine(landmark,5),last=line.length-1;
  const ox=landmark.x-landmark.cx*1000,oz=landmark.z-landmark.cz*1000;
  const floor=line.map(p=>Math.max(0,ground(p.x,p.z)));
  let level=26;
  const sections=line.map((p,i)=>{
    const a=line[Math.max(0,i-12)],b=line[Math.min(last,i+12)];
    const d=Math.hypot(b.x-a.x,b.z-a.z),tx=(b.x-a.x)/d,tz=(b.z-a.z)/d;
    let sum=0;
    for(let j=-4;j<=4;j++)sum+=floor[clamp(i+j,0,last)];
    const snow=smooth(0.56,1,i/last);
    level=Math.max(level,sum/9+21-13*snow);
    const c={x:p.x,z:p.z,tx,tz,level,left:0,right:0,slope:0};
    for(const side of [-1,1]){
      const cap=Math.min(128,84+0.42*p.w+snow*18);
      let reach=cap;
      for(let r=8;r<cap;r+=4){
        const x=p.x-tz*r*side,z=p.z+tx*r*side,g=ground(x,z);
        // Leave room inside the owning chunk for the apron and for the front to lean.
        if(Math.max(Math.abs(ox+x-500),Math.abs(oz+z-500))>472){reach=r;break;}
        if(g>level+1||(p.s>60&&g<floor[i]-8)){
          reach=Math.min(cap,r+(g>level?5:0));break;
        }
      }
      c[side<0?'left':'right']=reach;
    }
    return c;
  });
  for(let i=0;i<=last;i++){
    const c=sections[i],a=sections[Math.max(0,i-2)],b=sections[Math.min(last,i+2)];
    c.slope=(b.level-a.level)/20;
    if(!i)continue;
    const prev=sections[i-1];
    for(const key of ['left','right']){
      const turn=(key==='right'?1:-1)*(prev.tx*c.tz-prev.tz*c.tx);
      if(turn>0){
        const dx=c.x-prev.x,dz=c.z-prev.z;
        const limit=0.84*Math.min(dx*c.tx+dz*c.tz,dx*prev.tx+dz*prev.tz)/turn;
        c[key]=Math.min(c[key],limit);
        prev[key]=Math.min(prev[key],limit);
      }
    }
  }
  for(const key of ['left','right']){
    for(let i=1;i<=last;i++)sections[i][key]=Math.min(sections[i][key],sections[i-1][key]+4);
    for(let i=last-1;i>=0;i--)sections[i][key]=Math.min(sections[i][key],sections[i+1][key]+4);
  }
  return sections;
}

// A buried base, an irregular shoulder and a tilted crown. Also used at stone scale on the moraines.
// Rings in increasing angle around +x towards +z, wound from the bottom up.
function iceFragment(mesh,rnd,x,y,z,r,h,sides,stone,tabular){
  const yaw=rnd()*6.283,dx=Math.cos(yaw),dz=Math.sin(yaw),aspect=0.69+rnd()*0.28;
  const lean=tabular?0.09:0.13+rnd()*0.27;
  const shade=0.55+rnd()*0.53;
  const base=mesh.positions.length/3;
  const rings=stone?2:4;
  for(let j=0;j<sides;j++){
    const angle=6.283*(j+rnd()*0.36)/sides;
    const a=Math.cos(angle),b=Math.sin(angle)*aspect,rad=r*(0.75+rnd()*0.3);
    for(let k=0;k<rings;k++){
      const top=k===rings-1;
      const t=stone?(top?0.42+rnd()*0.4:-1.1):
        k===0?-0.5:k===1?0.06:k===2?0.21+rnd()*0.19:(tabular?0.74:0.58)+0.16*a+0.17*rnd();
      const scale=top?(tabular?0.88:0.24+0.48*rnd()):k===1?0.8:1;
      const u=rad*a*scale+r*lean*t,v=rad*b*scale;
      const color=stone?[0.12*shade,0.104*shade,0.087*shade]:top?[0.81,0.85,0.85]:
        k<2?[0.028,0.22,0.34]:[0.33+0.27*rnd(),0.68,0.75];
      surfaceVertex(mesh,x+u*dx-v*dz,y+h*t,z+u*dz+v*dx,color);
    }
  }
  const cap=surfaceVertex(mesh,x+r*lean*dx,y+h*(tabular?0.88:1),z+r*lean*dz,stone?[0.19*shade,0.17*shade,0.15*shade]:[0.91,0.94,0.95]);
  for(let j=0;j<sides;j++){
    const a=base+j*rings,b=base+(j+1)%sides*rings;
    for(let k=0;k<rings-1;k++)mesh.indices.push(a+k,a+k+1,b+k,b+k,a+k+1,b+k+1);
    mesh.indices.push(a+rings-1,cap,b+rings-1);
  }
}

function layoutIcebergs(landmark,detail=true,surface=createSurface(false),ground=()=>-1,front=null){
  const seed=landmarkSeed(landmark),solids=[];
  for(const [i,berg] of landmark.bergs.entries()){
    const rnd=mulberry32(seed+i*717),x=berg.x-landmark.x,z=berg.z-landmark.z,r=berg.r;
    const flat=rnd()<0.35,h=r*(flat?0.29+0.2*rnd():0.68+0.86*rnd());
    iceFragment(surface,rnd,x,0,z,r,h,detail?15:8,false,flat);
    // Secondary peaks and half-submerged ledges share the recorded footprint.
    if(detail){
      for(let j=0;j<3;j++){
        const angle=rnd()*Math.PI*2;
        iceFragment(surface,rnd,x+Math.cos(angle)*r*0.56,0,z+Math.sin(angle)*r*0.56,
          r*(0.28+0.18*rnd()),h*(0.3+0.53*rnd()),7,false,j!==0);
      }
    }
    solids.push({kind:'post',x,z,y0:-1.5,y1:h,r:r*0.9});
  }
  if(front){
    const {rim,tx,tz}=front,rnd=mulberry32(seed+1134);
    for(let i=0;i<(detail?425:60);i++){
      const p=rim[Math.floor(rnd()*rim.length)];
      const out=1+rnd()**3.8*90,cross=(rnd()-0.5)*12;
      const x=p.x-tx*out-tz*cross,z=p.z-tz*out+tx*cross;
      const r=0.22+2.32*rnd()**3;
      if(ground(x,z)>-0.2)continue;
      iceFragment(surface,rnd,x,0,z,r,0.13+r*(0.19+rnd()*0.53),detail?4:3,false,rnd()>0.32);
    }
  }
  return {surface,solids};
}

// The dry flanks lose height and their wave notch. Work after laying out the whole tongue so
// the random fracture and debris sequence on the rest of the ice stays exactly the same.
function glacierBanks(surface,rows,rim,ground){
  const p=surface.positions,c=surface.colors;
  for(let i=0;i<rows.length&&rows[i].s<55;i++){
    const fade=1-smooth(0,55,rows[i].s);
    for(let j=0;j<rim.length;j++){
      const k=(i*rim.length+j)*3,edge=Math.abs(2*j/(rim.length-1)-1);
      const g=ground(p[k],p[k+2]);
      const bank=Math.max(smooth(0.58,0.94,edge),smooth(-6,0,g)*smooth(0.18,0.54,edge));
      const weight=bank*fade;
      const cap=Math.max(0,g)+Math.max(-2,14-14*smooth(0.44,0.89,edge)-Math.max(0,g)*0.49);
      p[k+1]=lerp(p[k+1],Math.min(p[k+1],cap),weight);
      const dirt=weight*(1-smooth(0,6,p[k+1]-g));
      for(let m=0;m<3;m++)c[k+m]=lerp(c[k+m],0.12-0.015*m,dirt);
      if(!i){
        rim[j].bank=g>=0?1:bank;
        rim[j].edge=edge;
        rim[j].y=p[k+1];
      }
    }
  }
}

// A low scree toe slopes into the beach, backed into the ice and disappearing below the waves.
function glacierToe(surface,rim,tx,tz,ground,rnd,stones,detail){
  const start=surface.positions.length/3,distances=[-6,0,4,9,16],heights=[-2,3.6,2.6,0.6,-2];
  for(let i=0;i<distances.length;i++){
    for(const p of rim){
      const out=distances[i]+(rnd()-0.5)*3;
      const x=p.x-out*tx,z=p.z-out*tz,g=ground(x,z);
      const lift=heights[i]*p.bank*(0.53+rnd()*0.82)
        -3*(1-p.bank)-7*smooth(0.84,1,p.edge);
      const y=Math.min(g+lift,g*1.75);
      const v=(0.078+i*0.024)*(0.58+rnd()*0.87);
      surfaceVertex(surface,x,y,z,[v,v*0.87,v*0.72]);
      if(detail&&y>g&&rnd()<0.67)stones.push({x,y,z,r:0.56+rnd()*1.96,onLand:true});
    }
    const row=start+i*rim.length;
    if(i)surfaceStrip(surface,row-rim.length,row,rim.length);
  }
}

// A spine for each longitudinal fracture or shoulder. The same broken line bounds both the
// tongue and the calving face. The notches continue down through the tide zone.
function glacierFront(surface,rim,tx,tz,rnd,detail){
  const levels=detail?[1,0.956,0.888,0.81,0.73,0.64,0.54,0.46,0.38,0.28,0.19,0.135,0.082,0.042,0,-0.14]:[1,0.8,0.48,0.14,0,-0.15];
  const div=detail?3:1,count=(rim.length-1)*div+1;
  const ribs=[];
  for(let j=0;j<count;j++){
    const k=Math.min(rim.length-2,Math.floor(j/div)),p=rim[k],q=rim[k+1],t=j/div-k;
    const seam=rnd()**6;
    ribs.push({x:lerp(p.x,q.x,t),y:lerp(p.y,q.y,t),z:lerp(p.z,q.z,t),
      bank:lerp(p.bank,q.bank,t),lean:lerp(p.lean,q.lean,t),tilt:lerp(p.tilt,q.tilt,t),
      crack:lerp(p.crack,q.crack,t)+seam*0.6,scar:lerp(p.scar,q.scar,t),
      flute:(rnd()-0.5)*1.6+seam*2,phase:rnd()*6});
  }
  let prev=surface.positions.length/3;
  for(const p of rim)surfaceVertex(surface,p.x,p.y,p.z,[0.81,0.82,0.81]);
  for(let i=1;i<levels.length;i++){
    const f=levels[i],row=surface.positions.length/3;
    for(let j=0;j<count;j++){
      const p=ribs[j],notch=Math.min(1,p.crack*(0.6+0.4*rnd()));
      const cut=(1-smooth(0.01,0.125,f))*(1+1.9*rnd());
      const shift=p.lean*(1-f)+(rnd()-0.5)*1.81+1.3*Math.sin(j*0.25+f*11)*Math.sin(f*3.14)+cut+notch*2+p.flute*(0.78+0.36*Math.sin(9*f+p.phase));
      const side=(1-f)*p.tilt+0.53*(rnd()-0.5);
      const y=f<0?Math.min(-3,p.y-3):p.y*(f+Math.min(0.06,f*0.6)*(rnd()-0.5));
      const shadow=(0.58+0.57*rnd())*(1-0.96*notch)*(0.14+0.86*smooth(0,0.16,f));
      const scar=clamp(p.scar*0.77+notch+0.37*(rnd()-0.5),0,1);
      const color=[(0.96-0.9*scar)*shadow,(0.9-0.49*scar)*shadow,(0.83-0.24*scar)*shadow];
      const run=lerp(shift,-5*(1-f),p.bank),drift=side*(1-p.bank);
      const dirt=p.bank*(1-smooth(0.1,0.85,f));
      for(let m=0;m<3;m++)color[m]=lerp(color[m],0.13-0.016*m,dirt);
      surfaceVertex(surface,p.x+tx*run-tz*drift,y,p.z+tz*run+tx*drift,color);
    }
    if(i===1){
      // Join the finer cliff directly to the edges of the coarser tongue, with no T junctions.
      for(let k=0;k<rim.length-1;k++){
        const a=prev+k,b=row+k*div;
        for(let j=0;j<div;j++)surface.indices.push(j<div/2?a:a+1,b+j,b+j+1);
        surface.indices.push(a,b+Math.ceil(div/2),a+1);
      }
    }else surfaceStrip(surface,prev,row,count);
    prev=row;
  }
}

// The last two splat channels are unused on ordinary chunks. Deposit snow and loose sediment
// directly on the ground triangles, including the coarse grids where separate sheets would float.
function glacierCover(landmark,sections,chunk,noise){
  const {n,pos,spl}=chunk,step=1000/n;
  const ox=landmark.x-landmark.cx*1000,oz=landmark.z-landmark.cz*1000;
  const head=sections[sections.length-1];
  const radius=Math.max(110,head.left+head.right+25);
  // Coarse cells can span the whole transition from valley floor to wall.
  const ceiling=head.level+(n<32?step*0.62:0);
  // Leave the outermost row untouched so even a head near a chunk boundary fades into its neighbour.
  function deposit(cx,cz,reach,paint){
    const x0=Math.max(1,Math.ceil((ox+cx-reach)/step)),x1=Math.min(n-1,(ox+cx+reach)/step);
    const z0=Math.max(1,Math.ceil((oz+cz-reach)/step)),z1=Math.min(n-1,(oz+cz+reach)/step);
    for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
      const k=j*(n+1)+i;
      paint(k,i*step-ox-cx,j*step-oz-cz);
    }
  }
  deposit(head.x,head.z,radius*1.8,(k,x,z)=>{
    const up=x*head.tx+z*head.tz,across=z*head.tx-x*head.tz;
    const height=pos[k*3+1];
    const lobe=noise(x*0.016,z*0.016);
    const r=Math.hypot(across+16*lobe,(up-8)*(up<0?1.06:0.87))/radius;
    const hollow=1-smooth(0.46,1.31,r);
    const drift=clamp(hollow+0.27*lobe+0.1*noise(x*0.064,z*0.064),0,1);
    const cover=drift*(1-smooth(1,1.45,r))*smooth(head.level-85,head.level-32,height)
      *(1-smooth(ceiling+51,ceiling+138,height));
    spl[k*4+2]=Math.min(225,Math.round(255*cover));
    spl[k*4+3]=Math.round(226*clamp(1-smooth(0.72,1.48,r)+0.16*lobe,0,1)*(1-smooth(1,1.48,r)));
  });
  // Follow the ice around the final bend into the basin. Reserve the upper end of the
  // snow channel for continuous cover along this route, even on steep headwalls.
  for(let i=0;i<=20;i+=4){
    const c=sections[sections.length-1-i],reach=65+0.3*step;
    deposit(c.x,c.z,reach,(k,x,z)=>{
      const r=(x*x+z*z)/(reach*reach);
      if(r>1)return;
      const depth=(1-smooth(0.12,1,r))*(1-smooth(10,24,i));
      spl[k*4+2]=Math.max(spl[k*4+2],Math.round(255*depth));
    });
  }
  // Overlap deposits from both sides. Vary reach in long waves and in local fans.
  for(let i=0;i<sections.length;i+=3){
    const c=sections[i];
    for(const side of [-1,1]){
      const d=side*c[side<0?'left':'right']*0.8;
      const reach=21+13*noise(i*0.073,side)+Math.max(0,step*0.58-8);
      deposit(c.x-c.tz*d,c.z+c.tx*d,reach,(k,x,z)=>{
        const amount=1-smooth(0.06,1,(x*x+z*z)/(reach*reach));
        spl[k*4+3]=Math.max(spl[k*4+3],Math.round(220*amount));
      });
    }
  }
}

// Follow the visible contact, which can lie well inside the buried end of a cross-section.
// Continue the apron past the rim where the snout abuts dry land.
function glacierTill(surface,sections,ground,rnd,detail,stones){
  for(const side of [-1,1]){
    let prev=-1,span=7;
    for(let i=-3;i<sections.length;i++){
      const c=sections[Math.max(0,i)],r=c[side<0?'left':'right'];
      const cx=c.x+c.tx*Math.min(0,i)*5,cz=c.z+c.tz*Math.min(0,i)*5;
      let contact=r;
      for(let d=r*0.48;d<r;d+=3){
        const g=ground(cx-c.tz*d*side,cz+c.tx*d*side);
        if(g>c.level-4){contact=d;break;}
      }
      const fade=smooth(-3,0,i)*(1-smooth(0.71,0.97,i/sections.length));
      span=span*0.53+0.47*(1+12*rnd()+9*Math.sin(i*0.25+side));
      const inner=Math.max(0,contact-13),outer=contact+span*fade+7*rnd();
      const row=surface.positions.length/3;
      for(let j=0;j<=7;j++){
        const d=side*lerp(inner,outer,j/7);
        const x=cx-c.tz*d,z=cz+c.tx*d,g=ground(x,z);
        const lift=j===7||j===0?-1:(0.26+1.54*rnd())*fade-smooth(2,7,j)*(1.8+1.5*rnd());
        const y=Math.min(g+lift-2*(1-fade),g*1.6);
        const v=(0.075+j*0.021)*(0.61+rnd()*0.86);
        surfaceVertex(surface,x,y,z,[v,v*0.87,v*0.69]);
        if(detail&&g>1&&j>2&&rnd()<0.24*fade){
          const scatter=j>4?rnd()**2*13:0;
          const sx=x-c.tz*side*scatter,sz=z+c.tx*side*scatter;
          const sy=ground(sx,sz);
          if(sy>1)stones.push({x:sx,y:scatter?sy:Math.max(y,g),z:sz,r:0.5+2.5*rnd()**2,onLand:true});
        }
      }
      if(prev>=0)surfaceStrip(surface,side>0?row:prev,side>0?prev:row,8);
      prev=row;
    }
  }
}

// Pick the diagonal leaving the most room on the inside of each bend.
function glacierStrip(surface,row,cols){
  const p=surface.positions;
  const up=(a,b,c)=>(p[b*3+2]-p[a*3+2])*(p[c*3]-p[a*3])-(p[b*3]-p[a*3])*(p[c*3+2]-p[a*3+2]);
  for(let a=row;a<row+cols;a++){
    const b=a-cols-1,c=a+1,d=b+1;
    if(Math.min(up(a,b,c),up(c,b,d))<Math.min(up(a,b,d),up(a,d,c))){
      surface.indices.push(a,b,d,a,d,c);
    }else surface.indices.push(a,b,c,c,b,d);
  }
}

function glacierSurface(landmark,ground,detail=true,chunk){
  const surface=createSurface(false),seed=landmarkSeed(landmark);
  const rnd=mulberry32(seed),noise=makeNoise(seed+188);
  const sections=glacierSections(landmark,ground),last=sections.length-1,length=last*5;
  if(chunk)glacierCover(landmark,sections,chunk,noise);
  const cols=detail?72:36,first=sections[0],rim=[],stones=[];
  // Blocks of unequal span, separated by a narrow cleft. A long wave cuts bays into the snout.
  const profile=[];
  for(let j=0;j<=cols;){
    const span=2+Math.floor(rnd()**1.7*9),lean=(rnd()-0.5)*5,tilt=(rnd()-0.5)*4;
    const rise=(rnd()-0.52)*13,scar=rnd()**4,out=(rnd()-0.5)*11;
    for(let k=0;k<span&&j<=cols;k++,j++){
      const crack=k===0&&j>0?0.45+0.55*rnd():0;
      profile.push({crack,lean,tilt,scar,rise:rise-5*crack,out:out+crack*7});
    }
  }
  // Each potential transverse fracture has two shoulders and a narrow bottom. Undisturbed snow fills it.
  const rows=[{s:0,cut:0}];
  for(let s=0;s<length;){
    const step=(detail?8+5*smooth(0.65,0.9,s/length):15)*(0.73+0.71*rnd()),mid=s+step*0.5;
    if(s+step>=length)break;
    const width=detail?0.62+0.94*rnd():1.75;
    const strength=0.35+0.65*rnd();
    rows.push({s:mid-width,cut:0},{s:mid,cut:strength},{s:mid+width,cut:0});
    s+=step;
  }
  rows.push({s:length,cut:0});
  for(let i=0;i<rows.length;i++){
    const {s,cut}=rows[i],t=s/length,snow=smooth(0.55,0.88,t);
    const wave=smooth(0,55,s)*(1-smooth(0.84,1,t)),front=1-smooth(0,50,s);
    const row=surface.positions.length/3;
    const driftWidth=5.5+4.5*noise(2,s*0.046),supply=(1-snow)*smooth(-0.83,0.05,noise(6,s*0.026));
    const flow=0.16+0.07*Math.sin(s*0.025)+0.04*noise(s*0.06,0);
    for(let j=0;j<=cols;j++){
      const p=profile[j],u=2*j/cols-1,edge=Math.abs(u);
      const offset=(p.out+10*noise(u*2,1)+5*edge**3)*front;
      const bow=wave*(16*u*u+5*noise(u*2.8,s*0.012)+2*noise(u*7,s*0.02));
      const pos=clamp((s+offset+bow)/5,0,last);
      const ix=Math.min(last-1,Math.floor(pos)),a=sections[ix],b=sections[ix+1],f=pos-ix;
      const tx=lerp(a.tx,b.tx,f),tz=lerp(a.tz,b.tz,f);
      const key=u<0?'left':'right',reach=lerp(a[key],b[key],f);
      const across=reach*(u+0.009*(1-edge)*noise(j*0.23,s*0.1));
      const beyond=Math.min(0,s+offset+bow);
      const x=lerp(a.x,b.x,f)-tz*across+tx*beyond,z=lerp(a.z,b.z,f)+tx*across+tz*beyond;
      const g=ground(x,z),level=lerp(a.level,b.level,f);
      const rough=noise(across*0.071,s*0.083),fine=rnd()-0.5;
      const broken=clamp(0.18+a.slope*1.25+front+0.46*edge**4,0,1)*(1-0.93*snow);
      const open=clamp(0.68+0.9*noise(u*2.7,s*0.17)+0.24*edge,0,1);
      const crack=Math.max(cut*open,p.crack*clamp(front+0.09+0.68*noise(u*8,s*0.045),0,1))*broken;
      const medial=across-reach*flow;
      const drift=(1-smooth(0.2,driftWidth,Math.abs(medial+rough*1.4)))*supply;
      const bank=smooth(lerp(0.59,0.72,front)+0.083*rough,1,edge);
      let y=level+3*(1-edge*edge)+(rough*3+fine*2.8)*broken+front*p.rise-9*crack+drift*1.2;
      const melt=Math.max(bank,smooth(0.86+0.11*rough,1,t));
      y=lerp(Math.min(y,Math.max(0,g)+lerp(39,24,smooth(45,120,s))),g-2,melt);
      // The last metres of old ice sink under the snow, even where the floor falls away.
      if(t>0.8){
        const thin=smooth(0.8+0.04*rough,0.97,t);
        y=Math.min(y,g+12-14*thin+rough*1.8);
      }
      if(j===0||j===cols||i===rows.length-1)y=g-3;
      const silt=smooth(0.43,0.91,noise(u*19,s*0.046))*edge*0.44*(1-snow);
      const dirt=clamp(silt+(drift*(0.84+fine*0.64)+Math.max(bank,1-smooth(0,5,y-g))*(1-snow))*1.2,0,1);
      const ogive=Math.sin(0.184*s+rough*0.5+u*u*0.68)*0.071;
      const light=lerp(0.61+ogive+fine*0.15+rough*0.06,0.83,snow)-0.17*smooth(0.78,0.96,t);
      const deep=clamp(crack*2.28,0,1),v=light*(1-0.96*deep);
      const color=[lerp(v*1.12*(1-deep),0.062,dirt),lerp(v+0.005,0.055,dirt),lerp(v*0.935+0.09*deep,0.047,dirt)];
      surfaceVertex(surface,x,y,z,color);
      if(!i)rim.push({...p,x,y,z});
      if(detail&&dirt>0.32&&y>1&&y>=g&&rnd()<dirt*0.19)stones.push({x,y,z,r:0.35+rnd()**2*1.55});
    }
    if(i)glacierStrip(surface,row,cols);
  }
  glacierBanks(surface,rows,rim,ground);
  const faceStart=surface.positions.length/3;
  glacierFront(surface,rim,first.tx,first.tz,rnd,detail);
  glacierTill(surface,sections,ground,mulberry32(seed+441),detail,stones);
  glacierToe(surface,rim,first.tx,first.tz,ground,mulberry32(seed+701),stones,detail);
  // Broken ice wedged into recesses at the foot, partly submerged or buried in the foreshore.
  for(const p of rim){
    const x=p.x-first.tx*rnd()*3,z=p.z-first.tz*rnd()*3;
    const g=ground(x,z),r=1.2+3*rnd();
    if(p.y>Math.max(0,g)+4&&rnd()<0.72){
      iceFragment(surface,rnd,x,Math.max(0,g),z,r,r*(0.28+0.93*rnd()),detail?7:4,g>1,rnd()<0.64);
    }
  }
  for(const stone of stones){
    const base=surface.positions.length;
    iceFragment(surface,rnd,stone.x,stone.y,stone.z,stone.r,stone.r*0.8,4,true,false);
    // Bury the downhill corners too, even on the steep outer edges of the till.
    if(stone.onLand){
      const p=surface.positions;
      for(let k=base;k<base+24;k+=6)p[k+1]=Math.min(p[k+1],ground(p[k],p[k+2])-0.5);
    }
  }
  surface.front={rim,faceStart,tx:first.tx,tz:first.tz};
  return surface;
}

// Pack for Babylon here so the render thread only has to attach the buffers. Model triangles
// are counter-clockwise, Babylon's are clockwise. Keep the original orientation for normals.
function buildGlacier(landmark,ground,detail,chunk){
  const surface=glacierSurface(landmark,ground,detail,chunk);
  const {solids}=layoutIcebergs(landmark,detail,surface,ground,surface.front);
  const p=new Float32Array(surface.positions),n=new Float32Array(p.length),count=p.length/3;
  const colors=new Float32Array(count*4);
  const indices=new (count>65535?Uint32Array:Uint16Array)(surface.indices);
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
    for(let j=i;j<i+3;j++){
      const k=indices[j]*3;
      n[k]+=nx;n[k+1]+=ny;n[k+2]+=nz;
    }
    indices[i+1]=c/3;indices[i+2]=b/3;
  }
  for(let i=0,j=0;i<p.length;i+=3,j+=4){
    const len=Math.sqrt(n[i]*n[i]+n[i+1]*n[i+1]+n[i+2]*n[i+2])||1;
    n[i]/=len;n[i+1]/=len;n[i+2]/=len;
    colors[j]=surface.colors[i];colors[j+1]=surface.colors[i+1];colors[j+2]=surface.colors[i+2];colors[j+3]=1;
  }
  return {mesh:{positions:p,normals:n,indices,colors},solids};
}

const GLACIER_SRC=[landmarkSeed,createSurface,surfaceVertex,surfaceStrip,glacierCentreLine,resampleLine,
  glacierSections,iceFragment,layoutIcebergs,glacierBanks,glacierToe,glacierFront,glacierCover,glacierTill,glacierStrip,glacierSurface,buildGlacier].join('\n');
