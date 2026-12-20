'use strict';
/* js/core/aircraft-model-seaeagle.js: the Sea Eagle, a twin-turboprop high-wing utility floatplane (19.8 m span,
   16.4 m long): a boxy cabin with a row of windows, two engines under the wing, a very tall fin with the
   stabiliser part-way up it, big floats. Built with the helpers of aircraft-model.js (loftUV, superRing, resample,
   naca, wedge, canvasPair, texFrom) and its kit (the materials that carry no paint, the float's loft, the pilot),
   so both models share shader programs and their look.

   The same contract as the Beaver's model (what the game drives by name): props and discs (two here), blades,
   sFL sFR sAL sAR (flaps, ailerons), elevP, rudP, strobes, beacon, interior, registration. It is built in its own
   factory colours (SEA_EAGLE.paint: steel blue over white, a two-tone split along the fuselage), in the four parts
   of a paint scheme, so every scheme fits it: body the white (the lower fuselage, the wing, the tailplane), accent
   the steel blue (the fuselage above the split, the fin and rudder, the tips, the nacelles' tops), trim the light
   line in the blue just above the split, nose the radome, the panel ahead of the windscreen and the intakes.
   aircraft-look.js finds the parts by those colours (model.userData.basePaint). Model axes as the Beaver's:
   nose -z, up +y, right wing +x, metres; its own origin is SEA_EAGLE.liftM above the Beaver's, so that its deeper
   floats have their keel where the Beaver's is (js/api/airframes.js has the same shape as numbers for the physics,
   in the Beaver's model axes: y there is y here plus liftM).
   Built when first wanted (aircraftModel('seaeagle'), aircraft-look.js), not while the game loads. */
const SEA_EAGLE={
  keelY:-2.92,          // the floats' keel in this model's own space
  liftM:0.59,           // keelY + liftM = the Beaver's keel (-2.33)
  floatTrackM:1.98,
  float:window.SeaplaneApi.SEA_EAGLE_FLOAT, // the Beaver's float, scaled { sx, sy, sz, zOff }
  wing:{half:9.9,chord:2.05,le:-1.45,y:1.33,dihedralDeg:2,tipR:0.42,cut:0.76,surfFrom:0.94,surfTo:9.40,flapTo:5.2,tipFrom:8.7},
  engineX:2.95,propZ:-3.67,propR:1.28,
  fin:{hingeZ:9.80,trailZ:10.60,rootY:0.95,topY:4.32,rudderTopY:4.22},
  stab:{y:2.05,hingeZ:9.32,trailZ:9.80,elevHalf:3.22},
  textureW:2048,textureH:1024,wingTextureW:2048,wingTextureH:512,
  window:{from:-2.02,pitch:0.72,wide:0.47,count:7,y0:0.62,y1:1.06},
  door:{z0:2.10,z1:3.20,y0:-0.30,y1:1.14}, // the cabin door, both sides: over the float, where people and freight go in
  regZ:6.0,regY0:-0.06,regY1:0.36,          // the registration on the rear fuselage
  // the factory colours (0xRRGGBB), as the hangar shows them (js/features/career/hangar-config.js PLANES.seaeagle)
  paint:{body:0xdcdeda,accent:0x2b4866,trim:0xd3dde4,nose:0x1a283a},
  // the two-tone split along the fuselage: its height (m) along the cabin, swept down to noseY at the radome and up
  // to aftY toward the tail cone (above the registration); the light line lies trimRow rows above it, in the blue
  split:{y:0.30,noseY:0.02,noseZ:[-5.05,-3.30],aftY:0.60,aftZ:[2.70,7.50],trimRow:2},
  tipFromStab:3.27,      // the tailplane's tips outboard of this wear the accent (just outboard of the elevator)
};

// An aerofoil loft: stations { x (span), y, le, c (chord), th (thickness share), cut (share of the chord kept), off };
// colours by (span, chord share, upper side); vertical: a fin (span along y, thickness along x).
function seaEagleFoil(sts,colorFn,vertical,uvOf){
  const LN=16,WM=LN*2+1,pos=[],col=[],uv=[],idx=[];
  sts.forEach((q,j)=>{naca(LN,q.cut==null?1:q.cut).forEach(([u,v],k)=>{
    const th=v*q.c*q.th,z=q.le+u*q.c;
    if(vertical)pos.push((q.off||0)+th,q.x,z);else pos.push(q.x,q.y+th,z);
    const c=colorFn(q.x,u,k<=LN);col.push(c.r,c.g,c.b);
    uv.push(uvOf?uvOf(q.x):j/(sts.length-1),k/(WM-1));
  });});
  for(let j=0;j<sts.length-1;j++){
    for(let k=0;k<WM-1;k++){const a=j*WM+k,b=a+1,c=(j+1)*WM+k,d=c+1;idx.push(a,c,b,b,c,d);}
    const a=j*WM+WM-1,b=j*WM,c=(j+1)*WM+WM-1,d=(j+1)*WM;idx.push(a,c,b,b,c,d); // the trailing edge
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  return g;
}
// A surface of revolution about the z axis: prof [[z, r]...], colours by z and the angle round (0 to the right, pi/2
// on top); cx, cy its centre line.
function seaEagleLathe(prof,seg,colorFn,cx,cy,sy){
  const pos=[],col=[],idx=[];const rings=resample(prof,4);
  rings.forEach(([z,r])=>{for(let k=0;k<seg;k++){
    const a=k/seg*Math.PI*2;pos.push(cx+Math.cos(a)*r,cy+Math.sin(a)*r*(sy||1),z);
    const c=colorFn?colorFn(z,a):{r:1,g:1,b:1};col.push(c.r,c.g,c.b);
  }});
  for(let j=0;j<rings.length-1;j++)for(let k=0;k<seg;k++){const a=j*seg+k,b=j*seg+(k+1)%seg,c=a+seg,d=b+seg;idx.push(a,b,c,b,d,c);}
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
  g.setIndex(idx);g.computeVertexNormals();
  return g;
}
// A streamlined strut from a to b, its long section along the airflow (z): w long, t thick.
function seaEagleStrut(a,b,w,t,mat){
  const d=new THREE.Vector3().subVectors(b,a),L=d.length(),y=d.clone().normalize();
  let z=new THREE.Vector3(0,0,1);z.addScaledVector(y,-z.dot(y));if(z.lengthSq()<1e-4)z=new THREE.Vector3(1,0,0);z.normalize();
  const x=new THREE.Vector3().crossVectors(y,z);
  const geo=new THREE.CylinderGeometry(0.5,0.5,L,10);geo.scale(t,1,w);
  const m=new THREE.Mesh(geo,mat);
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));m.position.copy(a).addScaledVector(d,0.5);
  return m;
}

/* ---- the fuselage: a loft with its windows cut by the `win` attribute (the Beaver's shader hook), paint by rows ---- */
// The stations [z, half width, top, bottom, squareness] and the rings between them: close together along the cabin,
// so that the windows' edges and the paint lines come out crisp, wider apart on the nose and the tail cone.
const SEA_EAGLE_STATIONS=[[-5.70,0.10,-0.02,-0.34,2.0],[-5.35,0.30,0.22,-0.56,2.2],[-4.65,0.54,0.50,-0.74,2.6],[-3.95,0.72,0.78,-0.82,3.0],
  [-3.25,0.83,1.22,-0.84,3.6],[-2.55,0.86,1.32,-0.84,4.0],[2.70,0.86,1.32,-0.84,4.0],[4.30,0.76,1.28,-0.60,3.4],
  [6.10,0.56,1.21,-0.20,2.9],[7.90,0.36,1.13,0.16,2.6],[9.40,0.20,1.06,0.46,2.3],[10.30,0.09,1.00,0.64,2.2]];
function seaEagleRingStations(){
  const base=resample(SEA_EAGLE_STATIONS,6),out=[];
  const gapAt=z=>(z>-4.15&&z<3.35)?0.11:0.30;
  for(let i=0;i<base.length;i++){
    out.push(base[i]);
    if(i===base.length-1)break;
    const n=Math.ceil((base[i+1][0]-base[i][0])/gapAt((base[i][0]+base[i+1][0])/2));
    for(let k=1;k<n;k++)out.push(base[i].map((v,j)=>lerp(v,base[i+1][j],k/n)));
  }
  return out;
}
// The rings with their points evenly spaced along the outline (a boxy section keeps vertices on its flat sides), the
// left half the mirror of the right. Row r of every ring (0 keel .. M/2 roof line) is then one line along the
// fuselage: paint is given by rows, so its edges run cleanly along the mesh. -> { rings, zs, fAt, row, M, H }.
function seaEagleFuselageFrame(){
  const M=80,N=360,H=M/2,rs=seaEagleRingStations();
  const cumOf=pl=>{const cum=[0];for(let i=1;i<pl.length;i++)cum.push(cum[i-1]+Math.hypot(pl[i][0]-pl[i-1][0],pl[i][1]-pl[i-1][1]));return cum;};
  const halfOf=s=>{const pts=superRing(s[1],s[2],s[3],s[4],N).slice(0,N/2+1).map(q=>q.slice());pts[0][0]=0;pts[N/2][0]=0;return pts;};
  const ringOf=s=>{
    const pl=halfOf(s),cum=cumOf(pl),tot=cum[pl.length-1]||1e-9,right=[];let j=0;
    for(let k=0;k<H;k++){
      const target=k/H*tot;while(j<pl.length-2&&cum[j+1]<target)j++;
      const t=clamp((target-cum[j])/Math.max(1e-9,cum[j+1]-cum[j]),0,1);
      right.push([lerp(pl[j][0],pl[j+1][0],t),lerp(pl[j][1],pl[j+1][1],t)]);
    }
    right.push(pl[pl.length-1].slice());
    const out=right.slice(0,H+1);for(let k=H+1;k<M;k++)out.push([-right[M-k][0],right[M-k][1]]);
    return out;
  };
  const secAt=z=>{for(let i=0;i<rs.length-1;i++){if(z<=rs[i+1][0]){const t=clamp((z-rs[i][0])/Math.max(1e-6,rs[i+1][0]-rs[i][0]),0,1);return rs[i].map((v,k)=>lerp(v,rs[i+1][k],t));}}return rs[rs.length-1];};
  // how far round the outline (0 keel .. 0.5 roof line) the point at height y on the side at z lies
  const fAt=(z,y)=>{const pl=halfOf(secAt(z)),cum=cumOf(pl);let i=0;while(i<pl.length-1&&pl[i][1]<y)i++;return cum[i]/(cum[pl.length-1]||1e-9)*0.5;};
  return {rings:rs.map(ringOf),zs:rs.map(s=>s[0]),z0:rs[0][0],z1:rs[rs.length-1][0],fAt,row:(z,y)=>Math.round(fAt(z,y)*M),M,H};
}
// Positive inside a window: the windscreen, the cockpit's side windows, the row along the cabin.
function seaEagleWindow(x,y,z){
  const box=(v,a,b)=>Math.min(v-a,b-v),ax=Math.abs(x),W=SEA_EAGLE.window;
  let w=Math.min(box(z,-4.02,-3.16),y-0.82,ax-0.05);
  w=Math.max(w,Math.min(box(z,-3.02,-2.34),box(y,W.y0,1.12),ax-0.6));
  for(let i=0;i<W.count;i++){const a=W.from+i*W.pitch;w=Math.max(w,Math.min(box(z,a,a+W.wide),box(y,W.y0,W.y1),ax-0.6));}
  return w;
}
// The height of the two-tone split on the side at z (SEA_EAGLE.split).
function seaEagleSplitY(z){
  const P=SEA_EAGLE.split,ease=(a,b)=>{const t=clamp((z-a)/(b-a),0,1);return t*t*(3-2*t);};
  return lerp(P.noseY,P.y,ease(P.noseZ[0],P.noseZ[1]))+(P.aftY-P.y)*ease(P.aftZ[0],P.aftZ[1]);
}
function seaEagleFuselageGeometry(F,C){
  const P=SEA_EAGLE.split,splitRows=new Map();
  // the first row of the blue on the ring at z: the row at the split's height, so the edge runs along the mesh
  const splitRow=z=>{if(!splitRows.has(z))splitRows.set(z,F.row(z,seaEagleSplitY(z)));return splitRows.get(z);};
  const colorOf=(z,r)=>{
    if(z<-5.05)return C.nose;                // the radome
    if(z<-3.95&&r>=F.H-Math.round(F.H/6))return C.nose;      // the anti-glare panel ahead of the windscreen
    const s=splitRow(z);
    if(r===s+P.trimRow&&z>-4.4)return C.trim;
    return r>=s?C.accent:C.body;
  };
  let nv=0; // loftUV asks vertex by vertex, ring by ring (M+1 a ring), then the two cap centres
  return loftUV(F.rings,F.zs,(x,y,z)=>{
    const j=Math.floor(nv/(F.M+1)),k=nv%(F.M+1);nv++;
    const c=colorOf(z,j<F.rings.length?(k<=F.H?k:F.M-k):0);return [c.r,c.g,c.b];
  },seaEagleWindow,true);
}
// Panel lines, rivets, the doors and a little grime on the fuselage's colour and bump canvases. -> the pen's helpers.
function drawSeaEagleFuselage(ft,F){
  const FW=ft.w,FH=ft.h,rnd=mulberry32(7);
  const U=z=>(z-F.z0)/(F.z1-F.z0)*FW,Vr=f=>(1-f)*FH,Vl=f=>f*FH;
  const line=(x0,y0,x1,y1,w,dk,bump)=>{ft.ca.strokeStyle=`rgba(40,44,48,${dk})`;ft.ca.lineWidth=w;ft.ca.beginPath();ft.ca.moveTo(x0,y0);ft.ca.lineTo(x1,y1);ft.ca.stroke();
    ft.cb.strokeStyle=`rgb(${bump},${bump},${bump})`;ft.cb.lineWidth=w+1;ft.cb.beginPath();ft.cb.moveTo(x0,y0);ft.cb.lineTo(x1,y1);ft.cb.stroke();};
  const rivets=(x0,y0,x1,y1,sp)=>{const n=Math.floor(Math.hypot(x1-x0,y1-y0)/sp);for(let i=0;i<=n;i++){const t=i/Math.max(1,n);
    ft.cb.fillStyle='rgb(176,176,176)';ft.cb.beginPath();ft.cb.arc(lerp(x0,x1,t),lerp(y0,y1,t),1.5,0,7);ft.cb.fill();}};
  for(let i=0;i<700;i++){const x=rnd()*FW,y=rnd()*FH,r=4+rnd()*40;const g=ft.ca.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,`rgba(90,85,75,${0.02+rnd()*0.03})`);g.addColorStop(1,'rgba(90,85,75,0)');ft.ca.fillStyle=g;ft.ca.fillRect(x-r,y-r,2*r,2*r);}
  const ring=z=>{const x=U(z);line(x,0,x,FH,2,0.5,70);rivets(x+5,0,x+5,FH,7);};
  const seam=(f,zFrom)=>{[Vr(f),Vl(f)].forEach(y=>{line(U(zFrom),y,FW,y,2,0.4,80);rivets(U(zFrom),y+5,FW,y+5,9);});};
  const door=(za,zb,ya,yb)=>{for(const V of [Vr,Vl]){
    const q=[[za,ya],[zb,ya],[zb,yb],[za,yb]].map(([z,y])=>[U(z),V(F.fAt(z,y))]);
    for(let i=0;i<4;i++){const a=q[i],b=q[(i+1)%4];line(a[0],a[1],b[0],b[1],3,0.75,50);}
    const hx=U(zb-0.10),hy=V(F.fAt(zb-0.10,(ya+yb)/2-0.25));
    ft.ca.fillStyle='rgba(30,30,30,0.9)';ft.ca.fillRect(hx-12,hy-4,24,8);ft.cb.fillStyle='rgb(200,200,200)';ft.cb.fillRect(hx-12,hy-4,24,8);}};
  const S=SEA_EAGLE,D=S.door;
  // the joints keep clear of the registration on the rear fuselage (S.regZ)
  [-5.05,-3.98,-3.1,-2.25,-0.8,0.65,2.0,3.3,4.75,7.35,8.8].forEach(ring);
  [F.fAt(0,-0.62),F.fAt(S.regZ,S.regY1+0.26),0.40,0.46].forEach(f=>seam(f,-3.98));
  door(-3.06,-2.30,-0.15,1.16);door(D.z0,D.z1,D.y0,D.y1);
  return {U,Vr,Vl};
}
// Where the registration goes on a side of the rear fuselage (aircraft-registration.js spot).
function seaEagleFuselageRegSpot(F,pen,side,ft){
  const S=SEA_EAGLE,V=side?pen.Vl:pen.Vr;
  const top=V(F.fAt(S.regZ,S.regY1)),bot=V(F.fAt(S.regZ,S.regY0)),hpx=Math.abs(bot-top);
  // the canvas is far wider a metre along the fuselage than around it: letters of their own proportions on the model
  const stretch=((S.regY1-S.regY0)/hpx)/((F.z1-F.z0)/ft.w)*0.9;
  return {x:pen.U(S.regZ),y:(top+bot)/2,hpx,turn:side===0?'mirrorX':'mirrorY',stretch,fontScale:1.05,lift:0.06};
}
// The fuselage's three meshes (paint, glass, the cabin's inside) on one geometry, and its registration surface.
function buildSeaEagleFuselage(model,kit,C){
  const S=SEA_EAGLE,REG=AIRCRAFT_REGISTRATION,F=seaEagleFuselageFrame(),geo=seaEagleFuselageGeometry(F,C);
  const ft=canvasPair(S.textureW,S.textureH),pen=drawSeaEagleFuselage(ft,F);
  const spots=[seaEagleFuselageRegSpot(F,pen,0,ft),seaEagleFuselageRegSpot(F,pen,1,ft)];
  const patches={map:spots.map(s=>keepRegistrationPatch(ft.ca,s)),bump:spots.map(s=>keepRegistrationPatch(ft.cb,s))};
  for(const s of spots){drawRegistration(ft.ca,s,REG.player,REG.ink);drawRegistration(ft.cb,s,REG.player,REG.bumpInk);}
  const map=texFrom(ft.a,true),bump=texFrom(ft.b,false);
  const paint=new THREE.MeshPhysicalMaterial({vertexColors:true,map,bumpMap:bump,bumpScale:0.012,roughness:0.42,metalness:0.04,envMapIntensity:0.9,...kit.coat});
  const hook=kit.winHook(false);paint.onBeforeCompile=hook;paint.customProgramCacheKey=()=>'fus-paint';
  const fus=new THREE.Mesh(geo,paint);model.add(fus);
  const fusG=new THREE.Mesh(geo,kit.glass);fusG.renderOrder=2;model.add(fusG);
  const interior=new THREE.Mesh(geo,kit.interiorMat);interior.receiveShadow=true;model.add(interior);
  return {fus,fusG,interior,surface:{material:paint,hook,map,bump,spots,patches}};
}

/* ---- the wing: one loft tip to tip, cut at the hinge line where the flaps and ailerons hang ---- */
function seaEagleWingY(ax){return SEA_EAGLE.wing.y+ax*Math.tan(SEA_EAGLE.wing.dihedralDeg*D2R);}
function seaEagleWingSection(x){
  const W=SEA_EAGLE.wing,ax=Math.abs(x);let c=W.chord,th=1,le=W.le;
  const round=W.half-W.tipR;
  if(ax>round){const u=(ax-round)/W.tipR,c2=c*(Math.sqrt(Math.max(0.0001,1-u*u))*0.97+0.03);le+=(c-c2)*0.45;c=c2;th=lerp(1,0.3,u*u);}
  return {x,y:seaEagleWingY(ax),le,c,th,cut:(ax>W.surfFrom&&ax<W.surfTo)?W.cut:1};
}
function seaEagleWingGeometry(C){
  const W=SEA_EAGLE.wing,round=W.half-W.tipR;
  let axs=[0,W.surfFrom-0.04,W.surfFrom+0.004,W.tipFrom-0.004,W.tipFrom+0.004,W.surfTo-0.004,W.surfTo+0.04,round];
  for(let i=1;i<=6;i++)axs.push(round+W.tipR*Math.sin(i/6*Math.PI/2));
  axs=axs.sort((a,b)=>a-b);
  const sts=axs.slice(1).reverse().map(a=>seaEagleWingSection(-a)).concat(axs.map(seaEagleWingSection));
  return seaEagleFoil(sts,x=>Math.abs(x)>W.tipFrom?C.accent:C.body,false,x=>(x+W.half)/(2*W.half));
}
// Ribs, spar lines, the walkways beside the cabin roof and the fuel caps; the registration on top of the right wing
// and under the left one. -> { map, bump, spots, patches }.
function drawSeaEagleWing(){
  const S=SEA_EAGLE,W=S.wing,REG=AIRCRAFT_REGISTRATION,wt=canvasPair(S.wingTextureW,S.wingTextureH),TW=wt.w,TH=wt.h;
  const wv=(xc,up)=>{const b=Math.acos(clamp(1-2*xc/W.cut,-1,1))/Math.PI;return up?0.5-b*0.5:0.5+b*0.5;};
  const Y=v=>(1-v)*TH,X=x=>(x+W.half)/(2*W.half)*TW;
  for(let i=0;i<500;i++){const x=Math.random()*TW,y=Math.random()*TH,r=4+Math.random()*26;const g=wt.ca.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,`rgba(90,85,75,${0.02+Math.random()*0.03})`);g.addColorStop(1,'rgba(90,85,75,0)');wt.ca.fillStyle=g;wt.ca.fillRect(x-r,y-r,2*r,2*r);}
  for(let x=-W.half+0.5;x<W.half;x+=0.42){if(Math.abs(x)<0.9)continue;
    wt.ca.fillStyle='rgba(60,62,66,0.16)';wt.ca.fillRect(X(x)-1,0,2,TH);
    wt.cb.fillStyle='rgb(165,165,165)';for(let y=0;y<TH;y+=5){wt.cb.beginPath();wt.cb.arc(X(x),y,1.2,0,7);wt.cb.fill();}}
  [0.12,0.30,0.60].forEach(xc=>[true,false].forEach(up=>{const y=Y(wv(xc,up));
    wt.ca.fillStyle='rgba(50,52,56,0.28)';wt.ca.fillRect(0,y,TW,1.5);wt.cb.fillStyle='rgb(85,85,85)';wt.cb.fillRect(0,y-1,TW,2);}));
  const band=up=>[Y(wv(0.17,up)),Y(wv(0.56,up))];
  const spot=(x,up)=>{const [y0,y1]=band(up);return {x:X(x),y:(y0+y1)/2,hpx:Math.abs(y1-y0),turn:up?null:'half',stretch:1.2,fontScale:1.05,lift:0.04};};
  const spots=[spot(6.3,true),spot(-6.3,false)];
  const patches={map:spots.map(s=>keepRegistrationPatch(wt.ca,s))};
  for(const s of spots)drawRegistration(wt.ca,s,REG.player,REG.ink);
  // black anti-slip walkways beside the cabin roof and over the engines, fuel caps outboard of them
  [-1.2,1.2].forEach(x=>{const y0=Y(wv(0.08,true)),y1=Y(wv(0.70,true));wt.ca.fillStyle='rgba(22,24,26,0.92)';wt.ca.fillRect(X(x)-14,Math.min(y0,y1),28,Math.abs(y1-y0));});
  [-4.1,4.1].forEach(x=>{const px=X(x),py=Y(wv(0.3,true));wt.ca.fillStyle='rgb(40,40,42)';wt.ca.beginPath();wt.ca.ellipse(px,py,6,16,0,0,7);wt.ca.fill();
    wt.ca.strokeStyle='rgb(170,170,170)';wt.ca.lineWidth=3;wt.ca.stroke();wt.cb.fillStyle='rgb(160,160,160)';wt.cb.beginPath();wt.cb.ellipse(px,py,7,18,0,0,7);wt.cb.fill();});
  return {map:texFrom(wt.a,true),bump:texFrom(wt.b,false),spots,patches};
}
// One flap or aileron: a wedge hinged on the wing's cut, in a pivot that lies along the wing's dihedral; the inner
// group is the one the game deflects (as the Beaver's `deflect`).
function seaEagleWingSurface(model,x0,x1,mat){
  const W=SEA_EAGLE.wing,mid=(x0+x1)/2,chord=W.chord*(1-W.cut);
  const pivot=new THREE.Group();pivot.position.set(mid,seaEagleWingY(Math.abs(mid))+0.022,W.le+W.chord*W.cut);
  pivot.rotation.z=Math.sign(mid)*W.dihedralDeg*D2R;
  const inner=new THREE.Group();pivot.add(inner);
  inner.add(new THREE.Mesh(wedge(Math.abs(x1-x0)-0.03,chord,0.058),mat));
  model.add(pivot);
  return inner;
}
function buildSeaEagleWing(model,kit,C,painted){
  const W=SEA_EAGLE.wing,tex=drawSeaEagleWing();
  const mat=new THREE.MeshPhysicalMaterial({vertexColors:true,map:tex.map,bumpMap:tex.bump,bumpScale:0.01,roughness:0.42,metalness:0.04,side:THREE.DoubleSide,envMapIntensity:0.9,...kit.coat});
  model.add(new THREE.Mesh(seaEagleWingGeometry(C),mat));
  const sFL=seaEagleWingSurface(model,-W.flapTo,-W.surfFrom,painted.body),sFR=seaEagleWingSurface(model,W.surfFrom,W.flapTo,painted.body);
  const sAL=seaEagleWingSurface(model,-W.surfTo,-W.flapTo-0.04,painted.body),sAR=seaEagleWingSurface(model,W.flapTo+0.04,W.surfTo,painted.body);
  // the ailerons' outer ends wear the tips' colour
  const tipWide=W.surfTo-W.tipFrom,chord=W.chord*(1-W.cut);
  [sAL,sAR].forEach((s,i)=>{const t=new THREE.Mesh(wedge(tipWide,chord,0.058*1.02),painted.accent);t.position.x=(i?1:-1)*((W.surfTo-W.flapTo-0.04)/2-tipWide/2);s.add(t);});
  return {sFL,sFR,sAL,sAR,surface:{material:mat,hook:null,map:tex.map,bump:null,spots:tex.spots,patches:tex.patches}};
}

/* ---- engines and propellers ---- */
function seaEagleBladesGeometry(count){
  const R=SEA_EAGLE.propR,chord=0.21,NS=14,NP=10,tip=lin(0xe8e8e8),black=new THREE.Color(0.018,0.018,0.018);
  const one=()=>{const pos=[],col=[],idx=[];
    for(let s=0;s<=NS;s++){const t=s/NS,r=0.14+t*(R-0.14);
      const ch=chord*(t<0.15?lerp(0.45,1,t/0.15):lerp(1,0.5,(t-0.15)/0.85))*(t>0.93?Math.sqrt(Math.max(0.02,1-(t-0.93)/0.07)):1);
      const th=lerp(0.040,0.010,t),tw=lerp(0.80,0.20,t),c=t>0.9?tip:black;
      for(let k=0;k<NP;k++){const a=k/NP*Math.PI*2,lx=Math.cos(a)*ch*0.5,lz=Math.sin(a)*th*(Math.cos(a)>0?0.7:1.0);
        pos.push(lx*Math.cos(tw)-lz*Math.sin(tw),r,lx*Math.sin(tw)+lz*Math.cos(tw));col.push(c.r,c.g,c.b);}}
    for(let s=0;s<NS;s++)for(let k=0;k<NP;k++){const a=s*NP+k,b=s*NP+(k+1)%NP,c=a+NP,d=b+NP;idx.push(a,c,b,b,c,d);}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(idx);g.computeVertexNormals();return g;};
  if(!THREE.BufferGeometryUtils)return one();
  const parts=[];for(let b=0;b<count;b++)parts.push(one().rotateZ(b*Math.PI*2/count));
  return THREE.BufferGeometryUtils.mergeBufferGeometries(parts);
}
// The blur of a turning propeller: streaks and a pale ring where the blades' light tips go round.
function seaEagleDiscTexture(){
  const S=256,c=document.createElement('canvas');c.width=c.height=S;const x=c.getContext('2d');
  for(let i=0;i<900;i++){const a=Math.random()*Math.PI*2,r0=20+Math.random()*90,r1=r0+8+Math.random()*30;x.strokeStyle=`rgba(25,25,25,${0.02+Math.random()*0.05})`;x.lineWidth=1+Math.random()*2;
    x.beginPath();x.arc(128,128,(r0+r1)/2,a,a+0.3+Math.random()*0.8);x.stroke();}
  x.strokeStyle='rgba(232,232,232,0.4)';x.lineWidth=7;x.beginPath();x.arc(128,128,118,0,7);x.stroke();
  const g=x.createRadialGradient(128,128,10,128,128,128);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(0.2,'rgba(30,30,30,0.10)');g.addColorStop(0.95,'rgba(30,30,30,0.16)');g.addColorStop(1,'rgba(30,30,30,0)');
  x.fillStyle=g;x.fillRect(0,0,S,S);const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;return t;
}
// One engine under the wing on side sd (-1 left, +1 right): the nacelle, its exhaust stubs and intake, the strut
// to the wing behind it, and its propeller (hub, blades, blur disc). -> { prop, blades, disc }.
function buildSeaEagleEngine(model,kit,C,painted,sd,shared){
  const S=SEA_EAGLE,x=sd*S.engineX,y=seaEagleWingY(S.engineX)-0.13,zp=S.propZ+0.05;
  // the nacelle: the intake lip in the nose colour, then the accent over the top half (as the fuselage above its
  // split) and the body colour under it
  model.add(new THREE.Mesh(seaEagleLathe([[zp,0.165],[zp+0.04,0.25],[zp+0.5,0.36],[zp+1.3,0.41],[zp+2.5,0.39],[zp+3.1,0.27],[zp+3.5,0.05]],22,
    (z,a)=>z<zp+0.34?C.nose:Math.sin(a)>-0.05?C.accent:C.body,x,y,1),painted.vertex));
  [-1,1].forEach(s2=>model.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x+s2*0.30,y-0.02,zp+0.62),new THREE.Vector3(x+s2*0.44,y-0.04,zp+0.74),new THREE.Vector3(x+s2*0.50,y-0.06,zp+1.0)]),10,0.07,10,false),shared.hot)));
  model.add(new THREE.Mesh(seaEagleLathe([[zp+0.25,0.10],[zp+0.3,0.15],[zp+0.75,0.15],[zp+1.0,0.03]],12,()=>C.nose,x,y-0.40,0.7),painted.vertex));
  model.add(seaEagleStrut(new THREE.Vector3(sd*0.84,-0.66,-0.55),new THREE.Vector3(sd*3.55,seaEagleWingY(3.55)-0.05,-0.55),0.28,0.075,kit.alu));
  const prop=new THREE.Group();prop.position.set(x,y,S.propZ);prop.rotation.z=sd>0?0.5:1.1;model.add(prop);
  const blades=new THREE.Mesh(shared.blades,kit.bladeMat);blades.castShadow=true;prop.add(blades);
  prop.add(new THREE.Mesh(seaEagleLathe([[-0.50,0],[-0.46,0.05],[-0.34,0.11],[-0.16,0.15],[0.06,0.165]],24,null,0,0,1),shared.chrome));
  const disc=new THREE.Mesh(shared.discGeo,shared.discMat);disc.position.z=-0.03;disc.renderOrder=4;prop.add(disc);
  return {prop,blades,disc};
}
function buildSeaEagleEngines(model,kit,C,painted){
  const shared={blades:seaEagleBladesGeometry(3),discGeo:new THREE.CircleGeometry(SEA_EAGLE.propR+0.05,64),
    discMat:new THREE.MeshBasicMaterial({map:seaEagleDiscTexture(),transparent:true,depthWrite:false,side:THREE.DoubleSide,opacity:0}),
    chrome:new THREE.MeshStandardMaterial({color:0xdadfe3,roughness:0.12,metalness:1.0}),
    hot:new THREE.MeshStandardMaterial({color:0x17181a,roughness:0.6,metalness:0.3,envMapIntensity:0.4})};
  return [buildSeaEagleEngine(model,kit,C,painted,-1,shared),buildSeaEagleEngine(model,kit,C,painted,1,shared)];
}

/* ---- the tail: a tall fin with its rudder, the stabiliser part-way up it with its elevator ---- */
function seaEagleFinStations(){
  const T=SEA_EAGLE.fin,pts=[[T.rootY,7.55,0.7],[2.2,8.05,0.7],[3.6,8.62,0.68],[4.18,8.86,0.6],[T.topY,9.02,0.3]];
  return pts.map(([y,le,th])=>({x:y,le,c:T.trailZ-le,th,cut:(T.hingeZ-le)/(T.trailZ-le)}));
}
// The fin, its fillet and the rudder wear the accent all over.
function buildSeaEagleFin(model,C,painted){
  const T=SEA_EAGLE.fin;
  model.add(new THREE.Mesh(seaEagleFoil(seaEagleFinStations(),()=>C.accent,true),painted.vertex));
  // the dorsal fillet blending the fin into the fuselage's spine
  const fillet=[[0.90,5.2,8.3,0.5],[1.30,6.6,8.5,0.5],[1.62,7.7,8.7,0.4],[1.66,8.0,8.7,0.1]].map(([y,le,te,th])=>({x:y,le,c:te-le,th,cut:1}));
  model.add(new THREE.Mesh(seaEagleFoil(fillet,()=>C.accent,true),painted.vertex));
  const rudP=new THREE.Group();rudP.position.set(0,T.rootY,T.hingeZ);model.add(rudP);
  rudP.add(new THREE.Mesh(wedgeV(T.rudderTopY-T.rootY,T.trailZ-T.hingeZ,0.05),painted.accent));
  return rudP;
}
function buildSeaEagleStabiliser(model,C,painted){
  const B=SEA_EAGLE.stab;
  // half the span from the root out: [ax, leading edge, trailing edge, thickness]; the elevator hangs inboard of elevHalf
  // (the stations either side of tipFromStab keep the tips' edge crisp)
  const half=[[0,8.02,B.trailZ,0.75],[B.elevHalf+0.03,8.26,B.trailZ,0.75],[B.elevHalf+0.07,8.27,B.trailZ-0.02,0.7],[3.45,8.42,B.trailZ-0.06,0.45],[3.54,8.72,B.trailZ-0.21,0.15]];
  const st=q=>({x:q[0],y:B.y,le:q[1],c:q[2]-q[1],th:q[3],cut:Math.abs(q[0])<=B.elevHalf+0.03?(B.hingeZ-q[1])/(q[2]-q[1]):1});
  const sts=half.slice(1).reverse().map(q=>st([-q[0],q[1],q[2],q[3]])).concat(half.map(st));
  model.add(new THREE.Mesh(seaEagleFoil(sts,x=>Math.abs(x)>SEA_EAGLE.tipFromStab?C.accent:C.body,false),painted.vertex));
  const elevP=new THREE.Group();elevP.position.set(0,B.y,B.hingeZ);model.add(elevP);
  const side=wedge(B.elevHalf-0.10,B.trailZ-B.hingeZ,0.034),mid=(B.elevHalf+0.10)/2;
  const geo=THREE.BufferGeometryUtils?THREE.BufferGeometryUtils.mergeBufferGeometries([side.clone().translate(-mid,0,0),side.clone().translate(mid,0,0)]):side.clone().translate(mid,0,0);
  elevP.add(new THREE.Mesh(geo,painted.body));
  return elevP;
}

/* ---- the floats (the Beaver's loft, scaled) on their struts ---- */
function buildSeaEagleFloats(model,kit){
  const S=SEA_EAGLE,f=S.float,track=S.floatTrackM,deck=S.keelY+0.69*f.sy,zf=-1.75*f.sz+f.zOff,zr=0.55*f.sz+f.zOff,V3=(x,y,z)=>new THREE.Vector3(x,y,z);
  const geo=loftUV(kit.floatStations.map(s=>kit.floatRing(s).map(([x,y])=>[x*f.sx,(y-AIRFRAME_MODEL_KEEL_Y)*f.sy])),kit.floatStations.map(s=>s[0]*f.sz),null,null,true);
  const box=(w,h,d,mat,x,y,z)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);model.add(m);};
  [-1,1].forEach(sd=>{
    const x=sd*track,at=q=>V3(sd*q[0],q[1],q[2]);
    const float=new THREE.Mesh(geo,kit.floatMat);float.position.set(x,S.keelY,f.zOff);model.add(float);
    model.add(seaEagleStrut(V3(x,deck,zf),at([0.60,-0.74,-2.9]),0.20,0.07,kit.alu));
    model.add(seaEagleStrut(V3(x,deck,zr),at([0.62,-0.76,0.75]),0.20,0.07,kit.alu));
    model.add(seaEagleStrut(V3(x,deck,zf),at([0.62,-0.76,0.75]),0.15,0.055,kit.alu));
    model.add(seaEagleStrut(V3(x,deck,(zf+zr)/2),at([0.84,-0.60,-0.55]),0.18,0.06,kit.alu));
    // cleats, the bow bumper, the water rudder, the step under the door
    for(const z of [-2.6,2.7])box(0.06,0.05,0.22,kit.dark,x+sd*0.18*f.sx,deck-0.02,z*f.sz+f.zOff);
    const bump=new THREE.Mesh(new THREE.SphereGeometry(0.07*f.sx,10,8),kit.rubber);bump.scale.set(0.8,0.8,1.4);bump.position.set(x,S.keelY+0.64*f.sy,-3.68*f.sz+f.zOff);model.add(bump);
    box(0.025,0.36*f.sy,0.26,kit.dark,x,S.keelY+0.38*f.sy,4.02*f.sz+f.zOff);
    const doorZ=(S.door.z0+S.door.z1)/2;
    box(0.5,0.03,0.30,kit.dark,sd*1.05,S.door.y0-0.62,doorZ);
    model.add(seaEagleStrut(V3(sd*0.84,S.door.y0-0.62,doorZ-0.12),V3(sd*0.80,-0.70,doorZ-0.12),0.04,0.03,kit.alu));
    model.add(seaEagleStrut(V3(sd*1.28,S.door.y0-0.62,doorZ+0.12),V3(sd*0.80,-0.72,doorZ+0.12),0.04,0.03,kit.alu));
  });
  model.add(seaEagleStrut(V3(-track,deck-0.02,zf),V3(track,deck-0.02,zf),0.12,0.06,kit.alu));
  model.add(seaEagleStrut(V3(-track,deck-0.02,zr),V3(track,deck-0.02,zr),0.12,0.06,kit.alu));
}

/* ---- the cockpit as the chase camera sees it: two pilots, the panel, the yokes ---- */
function buildSeaEagleCockpit(model,kit){
  kit.personAt(model,-0.40,0.16,-2.90,kit.shirt,false);kit.personAt(model,0.40,0.16,-2.90,kit.shirt2,true);
  const dash=new THREE.Mesh(new THREE.BoxGeometry(1.36,0.28,0.22),new THREE.MeshStandardMaterial({color:0x15191d,roughness:0.85}));dash.position.set(0,0.58,-3.78);model.add(dash);
  for(let i=0;i<10;i++){const x=-0.52+(i%5)*0.13+(i%5>2?0.52-0.13:0),y=0.64-(i>=5?0.11:0),z=-3.665;
    const g=new THREE.Mesh(new THREE.CircleGeometry(0.048,16),kit.gMat);g.position.set(x,y,z);model.add(g);
    const r=new THREE.Mesh(new THREE.RingGeometry(0.048,0.056,16),kit.rimMat);r.position.set(x,y,z+0.001);model.add(r);
    const nd=new THREE.Mesh(new THREE.PlaneGeometry(0.004,0.04),kit.needleMat);nd.position.set(x,y+0.012,z+0.002);nd.rotation.z=(i*1.3)%3-1.5;model.add(nd);}
  for(const x of [-0.40,0.40]){const yoke=new THREE.Mesh(new THREE.TorusGeometry(0.11,0.012,8,20,Math.PI),kit.post);yoke.position.set(x,0.46,-3.50);yoke.rotation.z=Math.PI;model.add(yoke);}
  const post=new THREE.Mesh(new THREE.BoxGeometry(0.04,0.62,0.04),kit.post);post.position.set(0,0.98,-3.60);post.rotation.x=0.86;model.add(post);
}

/* ---- antenna and lights ---- */
function buildSeaEagleLights(model,kit){
  const S=SEA_EAGLE,W=S.wing,tipY=seaEagleWingY(W.half),V3=(x,y,z)=>new THREE.Vector3(x,y,z);
  model.add(rod(V3(0,1.32,1.0),V3(0,1.70,1.25),0.012,kit.dark));
  for(const x of [-4.7,4.7]){const lens=new THREE.Mesh(new THREE.CircleGeometry(0.07,16),kit.lensMat);lens.position.set(x,seaEagleWingY(4.7)+0.025,W.le-0.006);lens.rotation.y=Math.PI;model.add(lens);}
  const L=(p,c,size,glow)=>kit.mkLightOn(model,p,c,size,glow);
  const navL=L(V3(-W.half-0.02,tipY,-0.62),new THREE.Color(6,0.25,0.2),0.04,0.42);
  const navR=L(V3(W.half+0.02,tipY,-0.62),new THREE.Color(0.2,5,0.7),0.04,0.42);
  const navT=L(V3(0,0.84,10.34),new THREE.Color(5,5,5),0.035,0.34);
  const strL=L(V3(-W.half-0.02,tipY,-0.40),new THREE.Color(12,12,12),0.035,0.01);
  const strR=L(V3(W.half+0.02,tipY,-0.40),new THREE.Color(12,12,12),0.035,0.01);
  const beacon=L(V3(0,S.fin.topY+0.05,9.45),new THREE.Color(8,0.3,0.2),0.045,0.01);
  return {strobes:[strL,strR],beacon,all:[navL,navR,navT,strL,strR,beacon]};
}

// The Sea Eagle's model, as buildPlane's but without a root of its own: { id, model, props, blades, discs, sFL, sFR,
// sAL, sAR, elevP, rudP, interior, strobes, beacon, registration }. kit: the Beaver's (plane.kit).
function buildSeaEagle(kit){
  const S=SEA_EAGLE,model=new THREE.Group();model.position.set(MO.x,MO.y+S.liftM,MO.z);
  model.userData.keelY=S.keelY;model.userData.baseY=MO.y+S.liftM;
  model.userData.basePaint=Object.assign({},S.paint); // what each part of a paint scheme replaces (aircraft-look.js)
  const C={body:lin(S.paint.body),accent:lin(S.paint.accent),trim:lin(S.paint.trim),nose:lin(S.paint.nose)};
  const plain=color=>new THREE.MeshPhysicalMaterial({color,roughness:0.42,metalness:0.04,envMapIntensity:0.9,...kit.coat});
  const painted={body:plain(C.body),accent:plain(C.accent),
    vertex:new THREE.MeshPhysicalMaterial({vertexColors:true,roughness:0.42,metalness:0.04,side:THREE.DoubleSide,envMapIntensity:0.9,...kit.coat})};
  const fuselage=buildSeaEagleFuselage(model,kit,C);
  const wing=buildSeaEagleWing(model,kit,C,painted);
  const engines=buildSeaEagleEngines(model,kit,C,painted);
  const rudP=buildSeaEagleFin(model,C,painted),elevP=buildSeaEagleStabiliser(model,C,painted);
  buildSeaEagleFloats(model,kit);
  buildSeaEagleCockpit(model,kit);
  const lights=buildSeaEagleLights(model,kit);
  model.traverse(o=>{if(o.isMesh&&o!==fuselage.fusG&&!o.material.isMeshBasicMaterial){o.castShadow=true;o.receiveShadow=true;}});
  // the parts fixed to the airframe as one mesh per material; what moves, blinks or is found by reference stays apart
  const keep=[...engines.map(e=>e.prop),wing.sFL.parent,wing.sFR.parent,wing.sAL.parent,wing.sAR.parent,elevP,rudP,
    fuselage.fus,fuselage.fusG,fuselage.interior,...lights.all.flatMap(l=>[l.m,l.sp])];
  mergeStaticMeshes(model,keep);
  return {id:'seaeagle',model,prop:engines[0].prop,props:engines.map(e=>e.prop),blades:engines.map(e=>e.blades),
    disc:engines[0].disc,discs:engines.map(e=>e.disc),sFL:wing.sFL,sFR:wing.sFR,sAL:wing.sAL,sAR:wing.sAR,elevP,rudP,
    interior:fuselage.interior,strobes:lights.strobes,beacon:lights.beacon,
    registration:{fuselage:fuselage.surface,wing:wing.surface}};
}
