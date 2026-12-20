'use strict';
/* js/core/aircraft-model.js: The aircraft model (the Beaver; the Sea Eagle is aircraft-model-seaeagle.js, built
   with the helpers and the shared materials of this one) and its blob shadow. */
/* ---------------------------- the aircraft ---------------------------- */
// Model axes: nose toward -Z, up +Y, right wing +X. Metres. DHC-2-class bush plane on floats.
const MO=new THREE.Vector3(...window.SeaplaneApi.AIRFRAME_MODEL_ORIGIN); // (0, -0.15, 0.95): the model's origin in body axes (js/api/airframes.js)
const AIRFRAME_MODEL_KEEL_Y=window.SeaplaneApi.AIRFRAME_KEEL_Y; // -2.33: the floats' keel, every type's (js/api/airframes.js)
function catmull(p0,p1,p2,p3,t){const t2=t*t,t3=t2*t;return 0.5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t2+(-p0+3*p1-3*p2+p3)*t3);}
function resample(st,per,linear){const out=[];
  for(let i=0;i<st.length-1;i++){for(let s=0;s<per;s++){const t=s/per;const row=[];
    for(let k=0;k<st[i].length;k++){row.push(linear?lerp(st[i][k],st[i+1][k],t):catmull((st[i-1]||st[i])[k],st[i][k],st[i+1][k],(st[i+2]||st[i+1])[k],t));}out.push(row);}}
  out.push(st[st.length-1].slice());return out;}
// loft with UVs (u along length, v around), duplicated seam column, smoothed seam normals
function loftUV(rings,zs,colorFn,winFn,cap){
  const M=rings[0].length,R=rings.length,M1=M+1;const pos=[],col=[],win=[],uv=[],idx=[];const z0=zs[0],z1=zs[R-1];
  for(let j=0;j<R;j++)for(let k=0;k<=M;k++){const [x,y]=rings[j][k%M];const z=zs[j];pos.push(x,y,z);
    const c=colorFn?colorFn(x,y,z):[1,1,1];col.push(c[0],c[1],c[2]);win.push(winFn?winFn(x,y,z):-1);uv.push((z-z0)/(z1-z0),k/M);}
  for(let j=0;j<R-1;j++)for(let k=0;k<M;k++){const a=j*M1+k,b=a+1,c=a+M1,d=c+1;idx.push(a,b,c,b,d,c);}
  if(cap){const addC=(j,front)=>{let cx=0,cy=0;for(let k=0;k<M;k++){cx+=rings[j][k][0];cy+=rings[j][k][1];}cx/=M;cy/=M;const ci=pos.length/3;pos.push(cx,cy,zs[j]);
      const c=colorFn?colorFn(cx,cy,zs[j]):[1,1,1];col.push(c[0],c[1],c[2]);win.push(-1);uv.push((zs[j]-z0)/(z1-z0),0.5);
      for(let k=0;k<M;k++){const a=j*M1+k,b=a+1;if(front)idx.push(ci,b,a);else idx.push(ci,a,b);}};addC(0,true);addC(R-1,false);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
  g.setAttribute('win',new THREE.Float32BufferAttribute(win,1));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  const n=g.attributes.normal;for(let j=0;j<R;j++){const a=j*M1,b=j*M1+M;const v=new THREE.Vector3(n.getX(a)+n.getX(b),n.getY(a)+n.getY(b),n.getZ(a)+n.getZ(b)).normalize();n.setXYZ(a,v.x,v.y,v.z);n.setXYZ(b,v.x,v.y,v.z);}
  return g;}
function superRing(w,top,bot,n,M){const yc=(top+bot)/2,ry=(top-bot)/2;const r=[];
  for(let k=0;k<M;k++){const th=-Math.PI/2+2*Math.PI*k/M;const c=Math.cos(th),s=Math.sin(th);
    r.push([w*Math.sign(c)*Math.pow(Math.abs(c),2/n),yc+ry*Math.sign(s)*Math.pow(Math.abs(s),2/n)]);}return r;}
function rod(a,b,r,mat,flat){const d=new THREE.Vector3().subVectors(b,a);const L=d.length();
  const g=new THREE.CylinderGeometry(r,r,L,12);if(flat)g.scale(2.6,1,0.55);
  const m=new THREE.Mesh(g,mat);m.position.copy(a).addScaledVector(d,0.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());m.castShadow=true;m.receiveShadow=true;return m;}
function wedge(span,chord,halfT){const g=new THREE.BoxGeometry(span,halfT*2,chord,8,1,1);const p=g.attributes.position;
  for(let i=0;i<p.count;i++){if(p.getZ(i)>0)p.setY(i,p.getY(i)*0.12);}g.translate(0,0,chord/2);g.computeVertexNormals();return g;}
function wedgeV(height,chord,halfT){const g=new THREE.BoxGeometry(halfT*2,height,chord,1,4,1);const p=g.attributes.position;
  for(let i=0;i<p.count;i++){if(p.getZ(i)>0)p.setX(i,p.getX(i)*0.12);}g.translate(0,height/2,chord/2);g.computeVertexNormals();return g;}
function naca(nPts,cut){const m=0.02,p=0.4,t=0.12;const up=[],lo=[];
  for(let i=0;i<=nPts;i++){const b=i/nPts*Math.PI;const x=(1-Math.cos(b))/2*cut;
    const yt=5*t*(0.2969*Math.sqrt(x)-0.1260*x-0.3516*x*x+0.2843*x*x*x-0.1015*x*x*x*x);
    const yc=x<p?m/(p*p)*(2*p*x-x*x):m/((1-p)*(1-p))*((1-2*p)+2*p*x-x*x);
    up.push([x,yc+yt]);lo.push([x,yc-yt]);}
  return up.reverse().concat(lo.slice(1));}
function canvasPair(w,h){const a=document.createElement('canvas');a.width=w;a.height=h;const b=document.createElement('canvas');b.width=w;b.height=h;
  const ca=a.getContext('2d'),cb=b.getContext('2d');ca.fillStyle='#fff';ca.fillRect(0,0,w,h);cb.fillStyle='rgb(128,128,128)';cb.fillRect(0,0,w,h);return {a,b,ca,cb,w,h};}
function texFrom(c,srgb){const t=new THREE.CanvasTexture(c);t.encoding=srgb?THREE.sRGBEncoding:THREE.LinearEncoding;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());return t;}

function buildPlane(){
  const root=new THREE.Group();const model=new THREE.Group();model.position.copy(MO);root.add(model);
  const C={white:lin(0xdcdeda),red:lin(0x9e1b1d),gold:lin(0xd29a32),navy:lin(0x1a283a),belly:lin(0xb2b6b8)};
  const arr=c=>[c.r,c.g,c.b];
  const rnd=mulberry32(42);

  // ---------- fuselage ----------
  const st=[[-3.30,0.50,0.42,-0.52,2.0],[-3.10,0.60,0.52,-0.62,2.0],[-2.60,0.64,0.58,-0.68,2.1],[-2.15,0.65,0.62,-0.70,2.4],
    [-1.70,0.65,0.92,-0.70,2.7],[-1.25,0.65,1.06,-0.70,2.9],[0.40,0.63,1.08,-0.68,2.9],[1.50,0.56,1.00,-0.56,2.7],
    [2.70,0.43,0.88,-0.30,2.5],[3.90,0.29,0.76,0.02,2.4],[5.00,0.18,0.66,0.26,2.3],[5.95,0.08,0.58,0.42,2.2]];
  const rs=resample(st,12);const M=72;const rings=rs.map(s=>superRing(s[1],s[2],s[3],s[4],M));const zs=rs.map(s=>s[0]);
  const secAt=z=>{for(let i=0;i<rs.length-1;i++){if(z<=rs[i+1][0]){const t=(z-rs[i][0])/(rs[i+1][0]-rs[i][0]);return rs[i].map((v,k)=>lerp(v,rs[i+1][k],t));}}return rs[rs.length-1];};
  const thetaAt=(z,y)=>{const s=secAt(z);const yc=(s[2]+s[3])/2,ry=(s[2]-s[3])/2;const q=clamp((y-yc)/ry,-1,1);return Math.asin(Math.sign(q)*Math.pow(Math.abs(q),s[4]/2));};
  const fusColor=(x,y,z)=>{
    if(z<-2.12)return arr(C.navy);
    const t=clamp((z+2.15)/8.1,0,1);const yc=lerp(0.12,0.52,t),hw=lerp(0.12,0.045,t);
    if(Math.abs(y-yc)<hw)return arr(C.red);
    if(y<yc-hw&&y>yc-hw-0.04)return arr(C.gold);
    if(y<-0.45&&z<2.4)return arr(C.belly);
    return arr(C.white);};
  const box=(v,a,b)=>Math.min(v-a,b-v);
  const fusWin=(x,y,z)=>{const ax=Math.abs(x);
    const ws=Math.min(box(z,-2.08,-1.32),y-0.66,ax-0.045);
    const d1=Math.min(box(z,-1.20,-0.44),box(y,0.50,0.92),ax-0.40);
    const d2=Math.min(box(z,-0.30,0.42),box(y,0.50,0.92),ax-0.40);
    const d3=Math.min(box(z,0.54,1.22),box(y,0.57,0.87),ax-0.36);
    return Math.max(ws,d1,d2,d3);};
  const fusGeo=loftUV(rings,zs,fusColor,fusWin,true);
  // detail + bump textures: panel lines, rivets, doors, registration, exhaust soot, grime
  const FW=2048,FH=1024;const ft=canvasPair(FW,FH);
  const U_=z=>(z+3.30)/9.25*FW,Vr=th=>(1-(th/D2R+90)/360)*FH,Vl=th=>(1-((180-th/D2R)+90)/360)*FH;
  const line=(x0,y0,x1,y1,w,dark,bump)=>{ft.ca.strokeStyle=`rgba(40,44,48,${dark})`;ft.ca.lineWidth=w;ft.ca.beginPath();ft.ca.moveTo(x0,y0);ft.ca.lineTo(x1,y1);ft.ca.stroke();
    ft.cb.strokeStyle=`rgb(${bump},${bump},${bump})`;ft.cb.lineWidth=w+1;ft.cb.beginPath();ft.cb.moveTo(x0,y0);ft.cb.lineTo(x1,y1);ft.cb.stroke();};
  const rivets=(x0,y0,x1,y1,sp)=>{const L=Math.hypot(x1-x0,y1-y0);const n=Math.floor(L/sp);for(let i=0;i<=n;i++){const t=i/Math.max(1,n);const x=lerp(x0,x1,t),y=lerp(y0,y1,t);
    ft.cb.fillStyle='rgb(176,176,176)';ft.cb.beginPath();ft.cb.arc(x,y,1.5,0,7);ft.cb.fill();ft.ca.fillStyle='rgba(60,64,68,0.25)';ft.ca.beginPath();ft.ca.arc(x+0.6,y+0.6,1.1,0,7);ft.ca.fill();}};
  // grime
  for(let i=0;i<900;i++){const x=rnd()*FW,y=rnd()*FH,r=4+rnd()*40;const g=ft.ca.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,`rgba(90,85,75,${0.02+rnd()*0.035})`);g.addColorStop(1,'rgba(90,85,75,0)');ft.ca.fillStyle=g;ft.ca.fillRect(x-r,y-r,2*r,2*r);}
  // circumferential panel joints
  [-2.15,-1.27,0.47,1.52,2.72,3.92,5.02].forEach(z=>{const x=U_(z);line(x,0,x,FH,2,0.55,70);rivets(x+5,0,x+5,FH,7);});
  // longitudinal seams
  [-62,-25,25,62].forEach(a=>{[Vr(a*D2R),Vl(a*D2R)].forEach(y=>{line(U_(-2.15),y,FW,y,2,0.45,80);rivets(U_(-2.15),y+5,FW,y+5,9);});});
  // cowl: fastener rows and cowl flap lines
  for(let k=0;k<10;k++){const y=k/10*FH;line(U_(-2.5),y,U_(-2.15),y,1.5,0.4,80);}
  rivets(U_(-3.05),0,U_(-3.05),FH,9);rivets(U_(-2.55),0,U_(-2.55),FH,9);
  // doors (both sides) with hinge lines and handles
  const door=(z0,z1,y0,y1)=>{for(const side of [0,1]){const V=side?Vl:Vr;
    const p=[[z0,y0],[z1,y0],[z1,y1],[z0,y1]].map(([z,y])=>[U_(z),V(thetaAt(z,y))]);
    for(let i=0;i<4;i++){const a=p[i],b=p[(i+1)%4];line(a[0],a[1],b[0],b[1],3,0.7,55);}
    const hx=U_(z1-0.08),hy=V(thetaAt(z1-0.08,0.42));ft.ca.fillStyle='rgba(30,30,30,0.9)';ft.ca.fillRect(hx-14,hy-4,28,8);ft.cb.fillStyle='rgb(200,200,200)';ft.cb.fillRect(hx-14,hy-4,28,8);}};
  door(-1.26,-0.40,-0.02,0.96);door(-0.34,0.46,-0.02,0.96);door(0.50,1.28,0.08,0.92);
  // exhaust soot along the right lower side
  {const x0=U_(-2.0),x1=U_(1.4),y=Vr(-22*D2R);const g=ft.ca.createLinearGradient(x0,0,x1,0);g.addColorStop(0,'rgba(35,30,25,0.55)');g.addColorStop(1,'rgba(35,30,25,0)');
    ft.ca.fillStyle=g;ft.ca.beginPath();ft.ca.moveTo(x0,y-18);ft.ca.lineTo(x1,y-60);ft.ca.lineTo(x1,y+50);ft.ca.lineTo(x0,y+22);ft.ca.fill();}
  // belly oil streaks
  for(let i=0;i<14;i++){const y=rnd()<0.5?rnd()*30:FH-rnd()*30;const x0=U_(-2.1),x1=U_(-2.1+2+rnd()*4);const g=ft.ca.createLinearGradient(x0,0,x1,0);g.addColorStop(0,'rgba(60,50,35,0.35)');g.addColorStop(1,'rgba(60,50,35,0)');ft.ca.fillStyle=g;ft.ca.fillRect(x0,y-2,x1-x0,4);}
  // registration (aircraft-registration.js): right side reads tail->nose (mirrored in texture), left side flipped
  // vertically; what lies under it is kept first, for the copies' own
  const REG=AIRCRAFT_REGISTRATION;
  const regSpot=(side)=>{const zC=2.65,y0=0.50,y1=0.76;const V=side?Vl:Vr;const top=V(thetaAt(zC,y1)),bot=V(thetaAt(zC,y0));
    return {x:U_(zC),y:(top+bot)/2,hpx:Math.abs(bot-top),turn:side===0?'mirrorX':'mirrorY',stretch:0.66,fontScale:1.12,lift:0.06};};
  const fusRegSpots=[regSpot(0),regSpot(1)];
  const fusRegPatches={map:fusRegSpots.map(s=>keepRegistrationPatch(ft.ca,s)),bump:fusRegSpots.map(s=>keepRegistrationPatch(ft.cb,s))};
  for(const s of fusRegSpots){drawRegistration(ft.ca,s,REG.player,REG.ink);drawRegistration(ft.cb,s,REG.player,REG.bumpInk);}
  const fusMap=texFrom(ft.a,true),fusBump=texFrom(ft.b,false);
  const coat={clearcoat:0.85,clearcoatRoughness:0.07};
  const paint=new THREE.MeshPhysicalMaterial({vertexColors:true,map:fusMap,bumpMap:fusBump,bumpScale:0.012,roughness:0.42,metalness:0.04,envMapIntensity:0.9,...coat});
  const winHook=(inside,extra)=>sh=>{
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute float win; varying float vWin;').replace('#include <begin_vertex>','#include <begin_vertex>\nvWin=win;');
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying float vWin;').replace('void main() {','void main() {\n'+(inside?'if(vWin<=0.0) discard;':'if(vWin>0.0) discard;'));
    if(!inside)sh.fragmentShader=sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=mix(1.0,0.12,smoothstep(-0.028,-0.012,vWin));');
    if(extra)extra(sh);};
  const paintHook=winHook(false);paint.onBeforeCompile=paintHook;paint.customProgramCacheKey=()=>'fus-paint';
  const fus=new THREE.Mesh(fusGeo,paint);fus.castShadow=fus.receiveShadow=true;model.add(fus);
  // see-through glass: diffuse fades with alpha, reflections stay full strength
  const glass=new THREE.MeshStandardMaterial({color:lin(0x2a3a40),roughness:0.04,metalness:0,transparent:true,opacity:0.30,premultipliedAlpha:true,envMapIntensity:1.8,depthWrite:false});
  glass.onBeforeCompile=winHook(true,sh=>{sh.fragmentShader=sh.fragmentShader
    .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;',
      'vec3 outgoingLight = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse)*diffuseColor.a + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;')
    .replace('#include <premultiplied_alpha_fragment>','');});
  glass.customProgramCacheKey=()=>'fus-glass';
  const fusG=new THREE.Mesh(fusGeo,glass);fusG.renderOrder=2;model.add(fusG);
  const interiorMat=new THREE.MeshStandardMaterial({color:lin(0x5d5850),roughness:0.92,side:THREE.BackSide});
  interiorMat.onBeforeCompile=winHook(false);interiorMat.customProgramCacheKey=()=>'fus-int';
  const interior=new THREE.Mesh(fusGeo,interiorMat);interior.receiveShadow=true;model.add(interior);

  const alu=new THREE.MeshStandardMaterial({color:0xc9ced3,roughness:0.30,metalness:0.88,envMapIntensity:1.0});
  const dark=new THREE.MeshStandardMaterial({color:0x1b1f24,roughness:0.55,metalness:0.4});
  const rubber=new THREE.MeshStandardMaterial({color:0x0e0f10,roughness:0.9});

  // ---------- engine ----------
  const lip=new THREE.Mesh(new THREE.TorusGeometry(0.47,0.055,12,48),new THREE.MeshPhysicalMaterial({color:C.navy,roughness:0.4,metalness:0.1,...coat}));lip.position.z=-3.31;model.add(lip);
  const face=new THREE.Mesh(new THREE.CircleGeometry(0.47,40),new THREE.MeshStandardMaterial({color:0x0b0c0d,roughness:0.8}));face.position.z=-3.02;face.rotation.y=Math.PI;model.add(face);
  const finMat=new THREE.MeshStandardMaterial({color:0x8a8f95,roughness:0.45,metalness:0.8});
  for(let i=0;i<9;i++){const a=i/9*Math.PI*2;const cy=new THREE.Group();cy.position.set(Math.cos(a)*0.25,Math.sin(a)*0.25-0.03,-3.13);cy.rotation.z=a-Math.PI/2;cy.scale.setScalar(0.85);
    const barrel=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.08,0.30,12),finMat);cy.add(barrel);
    for(let f=0;f<5;f++){const fin=new THREE.Mesh(new THREE.CylinderGeometry(0.095,0.095,0.012,12),finMat);fin.position.y=-0.1+f*0.05;cy.add(fin);}
    model.add(cy);}
  const exCurve=new THREE.CatmullRomCurve3([new THREE.Vector3(0.36,-0.30,-2.85),new THREE.Vector3(0.52,-0.44,-2.55),new THREE.Vector3(0.60,-0.56,-2.10),new THREE.Vector3(0.62,-0.60,-1.85)]);
  model.add(new THREE.Mesh(new THREE.TubeGeometry(exCurve,16,0.05,10,false),new THREE.MeshStandardMaterial({color:0x3a2f28,roughness:0.7,metalness:0.6})));

  // ---------- propeller ----------
  const prop=new THREE.Group();prop.position.set(0,-0.03,-3.42);model.add(prop);
  const spin=new THREE.Mesh(new THREE.LatheGeometry([[0.0,-0.52],[0.06,-0.50],[0.12,-0.44],[0.17,-0.33],[0.2,-0.18],[0.21,0.0],[0.21,0.05]].map(p=>new THREE.Vector2(p[0],p[1])),36),
    new THREE.MeshStandardMaterial({color:0xdadfe3,roughness:0.12,metalness:1.0}));
  spin.rotation.x=Math.PI/2;prop.add(spin);
  const bladeMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.6,metalness:0.25});
  const bladeGeo=(()=>{const pos=[],col=[],idx=[];const NS=16,NP=12;
    for(let s=0;s<=NS;s++){const t=s/NS;const r=0.16+t*1.17;const ch=(t<0.15?lerp(0.10,0.22,t/0.15):lerp(0.22,0.10,(t-0.15)/0.85))*(t>0.93?Math.sqrt(Math.max(0.02,1-(t-0.93)/0.07)):1);
      const th=lerp(0.040,0.010,t);const tw=lerp(0.80,0.20,t);const c=t>0.9?C.gold:new THREE.Color(0.018,0.018,0.018);
      for(let k=0;k<NP;k++){const a=k/NP*Math.PI*2;const lx=Math.cos(a)*ch*0.5,lz=Math.sin(a)*th*(Math.cos(a)>0?0.7:1.0);
        pos.push(lx*Math.cos(tw)-lz*Math.sin(tw),r,lx*Math.sin(tw)+lz*Math.cos(tw));col.push(c.r,c.g,c.b);}}
    for(let s=0;s<NS;s++)for(let k=0;k<NP;k++){const a=s*NP+k,b=s*NP+(k+1)%NP,c=a+NP,d=b+NP;idx.push(a,c,b,b,c,d);}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(idx);g.computeVertexNormals();return g;})();
  const blades=[];for(let b=0;b<3;b++){const m=new THREE.Mesh(bladeGeo,bladeMat);m.rotation.z=b*Math.PI*2/3;m.castShadow=true;prop.add(m);blades.push(m);}
  const discTex=(()=>{const S=256,c=document.createElement('canvas');c.width=c.height=S;const x=c.getContext('2d');
    for(let i=0;i<900;i++){const a=Math.random()*Math.PI*2,r0=20+Math.random()*90,r1=r0+8+Math.random()*30;x.strokeStyle=`rgba(25,25,25,${0.02+Math.random()*0.05})`;x.lineWidth=1+Math.random()*2;
      x.beginPath();x.arc(128,128,(r0+r1)/2,a,a+0.3+Math.random()*0.8);x.stroke();}
    x.strokeStyle='rgba(214,160,54,0.45)';x.lineWidth=7;x.beginPath();x.arc(128,128,118,0,7);x.stroke();
    const g=x.createRadialGradient(128,128,10,128,128,128);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(0.2,'rgba(30,30,30,0.10)');g.addColorStop(0.95,'rgba(30,30,30,0.16)');g.addColorStop(1,'rgba(30,30,30,0)');
    x.fillStyle=g;x.fillRect(0,0,S,S);const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;return t;})();
  const disc=new THREE.Mesh(new THREE.CircleGeometry(1.33,64),new THREE.MeshBasicMaterial({map:discTex,transparent:true,depthWrite:false,side:THREE.DoubleSide,opacity:0}));
  disc.position.z=-0.03;disc.renderOrder=4;prop.add(disc);

  // ---------- wing ----------
  const LE=-1.45,CH=1.62,WY=1.08;const dih=Math.tan(1.6*D2R);
  const xs=[-7.32,-7.27,-7.18,-7.05,-6.92,-6.86,-3.96,-3.92,-0.70,-0.66,0.66,0.70,3.92,3.96,6.86,6.92,7.05,7.18,7.27,7.32];
  const loopN=26;const WM=loopN*2+1;
  const sections=xs.map(x=>{const ax=Math.abs(x);let c=CH,th=1;
    if(ax>6.92){const u=(ax-6.92)/0.40;c=CH*Math.sqrt(Math.max(0.0001,1-u*u))*0.98+0.02;th=lerp(1,0.25,u*u);}
    const cut=(ax>6.88||ax<0.68)?1.0:0.78;return {x,c,th,cut,le:LE+(CH-c)*0.45,y:WY+ax*dih};});
  const wpos=[],wcol=[],wuv=[],widx=[];
  sections.forEach(s=>{const loop=naca(loopN,s.cut);loop.forEach(([u,v],k)=>{wpos.push(s.x,s.y+v*s.c*s.th,s.le+u*s.c);
    const c=Math.abs(s.x)>6.35?C.red:C.white;wcol.push(c.r,c.g,c.b);wuv.push((s.x+7.32)/14.64,k/(WM-1));});});
  for(let j=0;j<sections.length-1;j++)for(let k=0;k<WM-1;k++){const a=j*WM+k,b=a+1,c=(j+1)*WM+k,d=c+1;widx.push(a,c,b,b,c,d);}
  // close trailing edge seam
  for(let j=0;j<sections.length-1;j++){const a=j*WM+WM-1,b=j*WM,c=(j+1)*WM+WM-1,d=(j+1)*WM;widx.push(a,c,b,b,c,d);}
  const wg=new THREE.BufferGeometry();wg.setAttribute('position',new THREE.Float32BufferAttribute(wpos,3));wg.setAttribute('color',new THREE.Float32BufferAttribute(wcol,3));
  wg.setAttribute('uv',new THREE.Float32BufferAttribute(wuv,2));wg.setIndex(widx);wg.computeVertexNormals();
  const wt=canvasPair(2048,512);
  const wv=(xc,upper)=>{const b=Math.acos(clamp(1-2*xc/0.78,-1,1))/Math.PI;return (upper?0.5-b*0.5:0.5+b*0.5);};
  const WX=x=>(x+7.32)/14.64*2048,WYp=v=>(1-v)*512;
  for(let i=0;i<500;i++){const x=Math.random()*2048,y=Math.random()*512,r=4+Math.random()*26;const g=wt.ca.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,`rgba(90,85,75,${0.02+Math.random()*0.03})`);g.addColorStop(1,'rgba(90,85,75,0)');wt.ca.fillStyle=g;wt.ca.fillRect(x-r,y-r,2*r,2*r);}
  for(let x=-6.6;x<=6.6;x+=0.36){if(Math.abs(x)<0.7)continue;const px=WX(x);
    wt.cb.fillStyle='rgb(170,170,170)';for(let y=0;y<512;y+=5){wt.cb.beginPath();wt.cb.arc(px,y,1.2,0,7);wt.cb.fill();}
    wt.ca.fillStyle='rgba(60,62,66,0.18)';wt.ca.fillRect(px-1,0,2,512);}
  [0.12,0.25,0.62].forEach(xc=>[true,false].forEach(up=>{const y=WYp(wv(xc,up));wt.cb.strokeStyle='rgb(85,85,85)';wt.cb.lineWidth=2;wt.cb.beginPath();wt.cb.moveTo(0,y);wt.cb.lineTo(2048,y);wt.cb.stroke();
    wt.ca.strokeStyle='rgba(50,52,56,0.35)';wt.ca.lineWidth=1.5;wt.ca.beginPath();wt.ca.moveTo(0,y);wt.ca.lineTo(2048,y);wt.ca.stroke();}));
  // registration: on top of the right wing and under the left one, letter tops toward the leading edge
  // (the walkways and fuel caps drawn after it lie clear of the patches kept under it)
  const band=(up)=>[WYp(wv(0.16,up)),WYp(wv(0.66,up))];
  const wingRegSpot=(xc,up)=>{const [y0,y1]=band(up);return {x:WX(xc),y:(y0+y1)/2,hpx:Math.abs(y1-y0),turn:up?null:'half',stretch:1.5,fontScale:1.05,lift:0.04};};
  const wingRegSpots=[wingRegSpot(3.75,true),wingRegSpot(-3.75,false)];
  const wingRegPatches={map:wingRegSpots.map(s=>keepRegistrationPatch(wt.ca,s))};
  for(const s of wingRegSpots)drawRegistration(wt.ca,s,REG.player,REG.ink);
  // black anti-slip walkways beside the cabin roof
  [-0.98,0.98].forEach(x=>{const y0=WYp(wv(0.08,true)),y1=WYp(wv(0.74,true));wt.ca.fillStyle='rgba(22,24,26,0.92)';wt.ca.fillRect(WX(x)-22,Math.min(y0,y1),44,Math.abs(y1-y0));});
  // fuel caps and walkway near the root
  [-1.25,1.25].forEach(x=>{const px=WX(x),py=WYp(wv(0.3,true));wt.ca.fillStyle='rgb(40,40,42)';wt.ca.beginPath();wt.ca.ellipse(px,py,7,18,0,0,7);wt.ca.fill();
    wt.ca.strokeStyle='rgb(170,170,170)';wt.ca.lineWidth=3;wt.ca.stroke();wt.cb.fillStyle='rgb(160,160,160)';wt.cb.beginPath();wt.cb.ellipse(px,py,8,20,0,0,7);wt.cb.fill();});
  const wingMap=texFrom(wt.a,true);
  const wingMat=new THREE.MeshPhysicalMaterial({vertexColors:true,map:wingMap,bumpMap:texFrom(wt.b,false),bumpScale:0.01,roughness:0.42,metalness:0.04,side:THREE.DoubleSide,envMapIntensity:0.9,...coat});
  const wing=new THREE.Mesh(wg,wingMat);wing.castShadow=wing.receiveShadow=true;model.add(wing);
  const surfMat=new THREE.MeshPhysicalMaterial({color:C.white,roughness:0.42,metalness:0.04,envMapIntensity:0.9,...coat});
  const tipMat=new THREE.MeshPhysicalMaterial({color:C.red,roughness:0.42,metalness:0.04,envMapIntensity:0.9,...coat});
  const hingeZ=LE+CH*0.78,surfC=CH*0.22,surfT=0.045;
  const mkSurf=(x0,x1,col)=>{const piv=new THREE.Group();const mid=(x0+x1)/2;piv.position.set(mid,WY+Math.abs(mid)*dih+0.019,hingeZ);
    const m=new THREE.Mesh(wedge(Math.abs(x1-x0)-0.03,surfC,surfT),col);m.castShadow=true;m.receiveShadow=true;piv.add(m);piv.rotation.z=-Math.sign(mid)*1.6*D2R;model.add(piv);return piv;};
  const deflect=(piv)=>{const inner=new THREE.Group();while(piv.children.length)inner.add(piv.children[0]);piv.add(inner);return inner;};
  const sFL=deflect(mkSurf(-3.92,-0.70,surfMat)),sFR=deflect(mkSurf(0.70,3.92,surfMat)),sAL=deflect(mkSurf(-6.88,-3.96,surfMat)),sAR=deflect(mkSurf(3.96,6.88,surfMat));
  // red tips on the ailerons' outer ends
  [sAL,sAR].forEach((s,i)=>{const t=new THREE.Mesh(wedge(0.5,surfC,surfT*1.02),tipMat);t.position.x=(i?1:-1)*1.21;s.add(t);});

  // struts
  [-1,1].forEach(sd=>{
    model.add(rod(new THREE.Vector3(sd*0.60,-0.35,-1.05),new THREE.Vector3(sd*2.9,WY-0.02+2.9*dih,-1.05),0.035,alu,true));
    model.add(rod(new THREE.Vector3(sd*0.60,-0.35,-0.85),new THREE.Vector3(sd*2.9,WY-0.02+2.9*dih,-0.25),0.03,alu,true));
    model.add(rod(new THREE.Vector3(sd*1.9,0.40,-1.0),new THREE.Vector3(sd*1.9,0.40,-0.62),0.012,alu));
  });
  // pitot tube under the left wing, landing light in the leading edge
  model.add(rod(new THREE.Vector3(-4.6,WY+4.6*dih-0.10,-1.75),new THREE.Vector3(-4.6,WY+4.6*dih-0.10,-1.25),0.012,alu));
  const lens=new THREE.Mesh(new THREE.CircleGeometry(0.06,16),new THREE.MeshStandardMaterial({color:0xf0f4f8,emissive:0x8899aa,emissiveIntensity:0.6,roughness:0.05,metalness:0.2}));
  lens.position.set(-2.4,WY+2.4*dih+0.02,LE-0.005);lens.rotation.y=Math.PI;model.add(lens);

  // ---------- tail ----------
  // lofted aerofoil surface; stations run along the span (x), chord along z, thickness along y
  const foil=(sts,colorFn,vertical)=>{const LN=18,WMf=LN*2+1;const pos=[],col=[],idx=[];
    sts.forEach(q=>{naca(LN,q.cut).forEach(([u,v])=>{const sp=q.x,th=v*q.c*q.th,z=q.le+u*q.c;if(vertical)pos.push(th,sp,z);else pos.push(sp,q.y+th,z);const c=colorFn(sp);col.push(c.r,c.g,c.b);});});
    for(let j=0;j<sts.length-1;j++){for(let k=0;k<WMf-1;k++){const a=j*WMf+k,b=a+1,c=(j+1)*WMf+k,d=c+1;idx.push(a,c,b,b,c,d);}
      const a=j*WMf+WMf-1,b=j*WMf,c=(j+1)*WMf+WMf-1,d=(j+1)*WMf;idx.push(a,c,b,b,c,d);}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(idx);g.computeVertexNormals();return g;};
  const tailMat=new THREE.MeshPhysicalMaterial({vertexColors:true,roughness:0.42,metalness:0.04,side:THREE.DoubleSide,envMapIntensity:0.9,...coat});
  // horizontal stabiliser: swept leading edge, rounded tips, elevator hinged on its trailing face
  const HZ=5.555,ETE=6.04,SY=0.645;
  const hLE=ax=>ax<=0.6?4.90:lerp(4.90,5.22,(ax-0.6)/1.95);
  const hHalf=[[2.655,0.06],[2.64,0.34],[2.61,0.62],[2.55,0.78],[1.6,0.78],[0.6,0.78],[0,0.78]];
  const hAll=hHalf.map(([ax,th])=>[-ax,th]).concat(hHalf.slice(0,-1).reverse()).map(([x,th])=>{const le=hLE(Math.min(Math.abs(x),2.55)),c=ETE-le;return {x,y:SY,le,c,th,cut:(HZ-le)/c};});
  const hstab=new THREE.Mesh(foil(hAll,()=>C.white,false),tailMat);hstab.castShadow=hstab.receiveShadow=true;model.add(hstab);
  const elevP=new THREE.Group();elevP.position.set(0,SY,5.56);model.add(elevP);
  const elev=new THREE.Mesh(wedge(5.2,0.48,0.036),surfMat);elev.castShadow=true;elevP.add(elev);
  // fin: red with a gold and white band, swept leading edge, rounded cap, rudder hinged behind
  const BANDS=[[0.755,0.80,C.gold],[0.80,0.96,C.white]];
  const finCol=y=>{for(const [a,b,c] of BANDS)if(y>=a&&y<b)return c;return C.red;};
  const RTE=6.09,FHZ=5.625;
  const fPts=[[0.40,4.05,0.72],[0.86,4.62,0.72],[1.55,4.98,0.72],[2.08,5.25,0.72],[2.16,5.31,0.58],[2.20,5.37,0.34],[2.222,5.44,0.06]];
  const fAt=y=>{for(let i=0;i<fPts.length-1;i++)if(y<=fPts[i+1][0]){const t=(y-fPts[i][0])/(fPts[i+1][0]-fPts[i][0]);return [lerp(fPts[i][1],fPts[i+1][1],t),lerp(fPts[i][2],fPts[i+1][2],t)];}return fPts[fPts.length-1].slice(1);};
  // extra stations either side of each colour boundary keep the band edges crisp
  const fYs=fPts.map(q=>q[0]).concat([0.753,0.757,0.798,0.802,0.958,0.962]).sort((a,b)=>a-b);
  const fSt=fYs.map(y=>{const [le,th]=fAt(y);return {x:y,le,c:RTE-le,th,cut:(FHZ-le)/(RTE-le)};});
  const fin=new THREE.Mesh(foil(fSt,finCol,true),tailMat);fin.castShadow=fin.receiveShadow=true;model.add(fin);
  // dorsal fillet blending the fin into the fuselage spine
  {const fl=[[0.40,3.00,0.5],[0.75,3.70,0.5],[1.02,4.60,0.5],[1.05,4.68,0.05]].map(([y,le,th])=>({x:y,le,c:5.0-le,th,cut:1}));
    const m=new THREE.Mesh(foil(fl,()=>C.red,true),tailMat);m.castShadow=true;model.add(m);}
  const rudP=new THREE.Group();rudP.position.set(0,0.55,5.63);model.add(rudP);
  [[0.55,0.755,C.red],[0.755,0.80,C.gold],[0.80,0.96,C.white],[0.96,2.21,C.red]].forEach(([y0,y1,c])=>{
    const m=new THREE.Mesh(wedgeV(y1-y0,0.46,0.040),c===C.red?tipMat:c===C.white?surfMat:new THREE.MeshPhysicalMaterial({color:c,roughness:0.42,metalness:0.04,envMapIntensity:0.9,...coat}));
    m.position.y=y0-0.55;m.castShadow=true;rudP.add(m);});

  // ---------- floats ----------
  const fst=[[-3.70,0.04,-1.65,-1.69,-1.71],[-3.35,0.22,-1.62,-1.77,-1.90],[-2.80,0.34,-1.63,-1.90,-2.13],[-1.90,0.40,-1.65,-1.97,-2.28],
    [0.20,0.41,-1.66,-1.99,-2.33],[0.24,0.39,-1.66,-1.97,-2.21],[1.60,0.34,-1.68,-1.93,-2.09],[3.00,0.22,-1.72,-1.87,-1.93],[3.90,0.05,-1.77,-1.80,-1.82]];
  const fr=resample(fst,6,true);
  const fRing=(s)=>{const [,hw,dk,ch,kl]=s;return [[0,dk+0.05],[-0.3*hw,dk+0.045],[-0.62*hw,dk+0.03],[-0.9*hw,dk],[-hw,dk-0.06],[-hw,(dk+ch)/2],[-hw,ch],[-0.7*hw,ch-(ch-kl)*0.25],[-0.38*hw,kl+(ch-kl)*0.45],[0,kl],
    [0.38*hw,kl+(ch-kl)*0.45],[0.7*hw,ch-(ch-kl)*0.25],[hw,ch],[hw,(dk+ch)/2],[hw,dk-0.06],[0.9*hw,dk],[0.62*hw,dk+0.03],[0.3*hw,dk+0.045]];};
  const fgeo=loftUV(fr.map(fRing),fr.map(s=>s[0]),null,null,true);
  const flt=canvasPair(1024,256);
  for(let i=0;i<700;i++){const x=Math.random()*1024,y=Math.random()*256,r=3+Math.random()*18;const g=flt.ca.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,`rgba(80,85,80,${0.03+Math.random()*0.05})`);g.addColorStop(1,'rgba(80,85,80,0)');flt.ca.fillStyle=g;flt.ca.fillRect(x-r,y-r,2*r,2*r);}
  {const g=flt.ca.createLinearGradient(0,256*0.30,0,256*0.70);g.addColorStop(0,'rgba(70,72,60,0)');g.addColorStop(0.25,'rgba(70,72,60,0.22)');g.addColorStop(0.75,'rgba(70,72,60,0.22)');g.addColorStop(1,'rgba(70,72,60,0)');flt.ca.fillStyle=g;flt.ca.fillRect(0,0,1024,256);}
  for(let z=-3.4;z<=3.8;z+=0.55){const px=(z+3.7)/7.6*1024;flt.ca.fillStyle='rgba(50,52,55,0.35)';flt.ca.fillRect(px,0,2,256);flt.cb.fillStyle='rgb(80,80,80)';flt.cb.fillRect(px-1,0,3,256);
    flt.cb.fillStyle='rgb(175,175,175)';for(let y=0;y<256;y+=6){flt.cb.beginPath();flt.cb.arc(px+5,y,1.3,0,7);flt.cb.fill();}}
  [4,6,9,12,14].forEach(k=>{const y=(1-k/18)*256;flt.cb.fillStyle='rgb(175,175,175)';for(let x=0;x<1024;x+=6){flt.cb.beginPath();flt.cb.arc(x,y,1.3,0,7);flt.cb.fill();}});
  flt.ca.fillStyle='rgb(20,20,20)';flt.ca.fillRect(0,0,22,256);
  const floatMat=new THREE.MeshStandardMaterial({color:0xd3d8dc,map:texFrom(flt.a,true),bumpMap:texFrom(flt.b,false),bumpScale:0.012,roughness:0.34,metalness:0.82,envMapIntensity:1.0});
  [-1.35,1.35].forEach(x=>{const f=new THREE.Mesh(fgeo,floatMat);f.position.x=x;f.castShadow=f.receiveShadow=true;model.add(f);
    const wr=new THREE.Mesh(new THREE.BoxGeometry(0.02,0.32,0.22),dark);wr.position.set(x,-1.97,4.02);model.add(wr);
    model.add(rod(new THREE.Vector3(x,-1.63,-1.75),new THREE.Vector3(Math.sign(x)*0.45,-0.55,-1.85),0.04,alu,true));
    model.add(rod(new THREE.Vector3(x,-1.65,0.55),new THREE.Vector3(Math.sign(x)*0.45,-0.50,0.35),0.04,alu,true));
    model.add(rod(new THREE.Vector3(x,-1.63,-1.75),new THREE.Vector3(Math.sign(x)*0.45,-0.52,0.35),0.03,alu,true));
    // cleats, bow bumper, step plate
    for(const z of [-2.6,2.7]){const cl=new THREE.Mesh(new THREE.BoxGeometry(0.06,0.05,0.22),dark);cl.position.set(x+Math.sign(x)*0.18,-1.60,z);model.add(cl);}
    const bump=new THREE.Mesh(new THREE.SphereGeometry(0.07,12,8),rubber);bump.scale.set(0.8,0.8,1.4);bump.position.set(x,-1.69,-3.68);model.add(bump);
    const stp=new THREE.Mesh(new THREE.BoxGeometry(0.32,0.03,0.22),dark);stp.position.set(x+Math.sign(x)*0.05,-1.26,-0.55);model.add(stp);
  });
  model.add(rod(new THREE.Vector3(-1.35,-1.60,-1.7),new THREE.Vector3(1.35,-1.60,-1.7),0.035,alu));
  model.add(rod(new THREE.Vector3(-1.35,-1.62,0.5),new THREE.Vector3(1.35,-1.62,0.5),0.035,alu));

  // ---------- cabin: seats, pilot, passenger, panel ----------
  const seatMat=new THREE.MeshStandardMaterial({color:lin(0x3b2f26),roughness:0.8});
  const skin=new THREE.MeshStandardMaterial({color:lin(0xc68e6c),roughness:0.6});
  const shirt=new THREE.MeshStandardMaterial({color:lin(0x6b2420),roughness:0.85});
  const shirt2=new THREE.MeshStandardMaterial({color:lin(0x2f4a5e),roughness:0.85});
  const blackM=new THREE.MeshStandardMaterial({color:0x121314,roughness:0.6});
  const personAt=(parent,x,y,z,mat,cap)=>{const g=new THREE.Group();g.position.set(x,y,z);
    const seatB=new THREE.Mesh(new THREE.BoxGeometry(0.42,0.62,0.10),seatMat);seatB.position.set(0,0.42,0.20);seatB.rotation.x=-0.15;g.add(seatB);
    const seat=new THREE.Mesh(new THREE.BoxGeometry(0.42,0.10,0.42),seatMat);seat.position.set(0,0.07,0.0);g.add(seat);
    const torso=new THREE.Mesh(new THREE.CylinderGeometry(0.15,0.18,0.50,12),mat);torso.position.set(0,0.40,0.10);torso.scale.z=0.75;g.add(torso);
    const head=new THREE.Mesh(new THREE.SphereGeometry(0.105,16,12),skin);head.position.set(0,0.80,0.04);g.add(head);
    const set=new THREE.Mesh(new THREE.TorusGeometry(0.115,0.014,8,20,Math.PI),blackM);set.position.set(0,0.82,0.04);set.rotation.z=0;g.add(set);
    for(const s of [-1,1]){const cup=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.045,0.04,12),blackM);cup.rotation.z=Math.PI/2;cup.position.set(s*0.11,0.80,0.04);g.add(cup);}
    if(cap){const c=new THREE.Mesh(new THREE.SphereGeometry(0.11,14,8,0,Math.PI*2,0,Math.PI/2),shirt2);c.position.set(0,0.83,0.04);g.add(c);
      const b=new THREE.Mesh(new THREE.BoxGeometry(0.16,0.012,0.10),shirt2);b.position.set(0,0.835,-0.07);g.add(b);}
    for(const s of [-1,1]){const arm=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.04,0.34,8),mat);arm.position.set(s*0.17,0.42,-0.08);arm.rotation.x=1.0;g.add(arm);}
    parent.add(g);return g;};
  const person=(x,mat,cap)=>personAt(model,x,0,-0.95,mat,cap);
  const pilot=person(-0.28,shirt,false),pax=person(0.28,shirt2,true);
  const dash=new THREE.Mesh(new THREE.BoxGeometry(1.15,0.26,0.22),new THREE.MeshStandardMaterial({color:0x15191d,roughness:0.85}));dash.position.set(0,0.40,-1.88);model.add(dash);
  const gMat=new THREE.MeshStandardMaterial({color:0x0a0c0e,roughness:0.4,emissive:0x0a0c0e});
  const rimMat=new THREE.MeshStandardMaterial({color:0xb9c0c6,metalness:0.8,roughness:0.3});
  const needleMat=new THREE.MeshBasicMaterial({color:0xffffff}); // one for all six, so that they merge (static-merge.js)
  for(let i=0;i<6;i++){const x=-0.42+(i%3)*0.13,y=0.47-(i>=3?0.11:0);
    const g=new THREE.Mesh(new THREE.CircleGeometry(0.048,20),gMat);g.position.set(x,y,-1.765);model.add(g);
    const r=new THREE.Mesh(new THREE.RingGeometry(0.048,0.056,20),rimMat);r.position.set(x,y,-1.764);model.add(r);
    const nd=new THREE.Mesh(new THREE.PlaneGeometry(0.004,0.04),needleMat);nd.position.set(x,y+0.012,-1.763);nd.rotation.z=(i*1.3)%3-1.5;model.add(nd);}
  const post=new THREE.MeshStandardMaterial({color:0x2a2f33,roughness:0.7});
  [[0,0.86,-1.72,0.035,0.42,0.03,0.68],[-0.5,0.78,-1.30,0.04,0.55,0.04,0],[0.5,0.78,-1.30,0.04,0.55,0.04,0]].forEach(([x,y,z,w,h,d,rx])=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),post);m.position.set(x,y,z);m.rotation.x=rx;model.add(m);});
  const yoke=new THREE.Mesh(new THREE.TorusGeometry(0.11,0.012,8,20,Math.PI),post);yoke.position.set(-0.3,0.30,-1.62);yoke.rotation.z=Math.PI;model.add(yoke);

  // ---------- antennas, lights ----------
  model.add(rod(new THREE.Vector3(0,1.07,0.1),new THREE.Vector3(0,1.42,0.35),0.008,dark));
  const wire=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,1.08,0.9),new THREE.Vector3(0,2.12,5.30)]),new THREE.LineBasicMaterial({color:0x222222}));model.add(wire);
  const glowTex=(()=>{const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');const g=x.createRadialGradient(32,32,0,32,32,32);
    g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(0.2,'rgba(255,255,255,0.55)');g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;x.fillRect(0,0,64,64);return new THREE.CanvasTexture(c);})();
  const mkLightOn=(parent,p,c,size,glow)=>{const m=new THREE.Mesh(new THREE.SphereGeometry(size,10,8),new THREE.MeshBasicMaterial({color:c}));m.position.copy(p);parent.add(m);
    const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color:c,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:true}));sp.scale.setScalar(glow);sp.position.copy(p);parent.add(sp);return {m,sp,base:c.clone()};};
  const mkLight=(p,c,size,glow)=>mkLightOn(model,p,c,size,glow);
  const navL=mkLight(new THREE.Vector3(-7.33,WY+7.3*dih,-0.75),new THREE.Color(6,0.25,0.2),0.035,0.38);
  const navR=mkLight(new THREE.Vector3(7.33,WY+7.3*dih,-0.75),new THREE.Color(0.2,5,0.7),0.035,0.38);
  const navT=mkLight(new THREE.Vector3(0,0.58,6.0),new THREE.Color(5,5,5),0.03,0.3);
  const strL=mkLight(new THREE.Vector3(-7.33,WY+7.3*dih,-0.55),new THREE.Color(12,12,12),0.03,0.01);
  const strR=mkLight(new THREE.Vector3(7.33,WY+7.3*dih,-0.55),new THREE.Color(12,12,12),0.03,0.01);
  const beacon=mkLight(new THREE.Vector3(0,2.26,5.38),new THREE.Color(8,0.3,0.2),0.04,0.01);

  root.traverse(o=>{if(o.isMesh&&o!==fusG&&!o.material.isMeshBasicMaterial){o.castShadow=true;o.receiveShadow=true;}});
  // the parts fixed to the airframe as one mesh per material (about 150 meshes to 40); what moves, blinks or is
  // painted on its own stays apart
  const lights=[navL,navR,navT,strL,strR,beacon].flatMap(l=>[l.m,l.sp]);
  mergeStaticMeshes(model,[prop,sFL.parent,sFR.parent,sAL.parent,sAR.parent,elevP,rudP,fus,fusG,interior,lens,...lights]);
  // what a copy needs to wear a registration of its own (aircraft-copies.js)
  const registration={
    fuselage:{material:paint,hook:paintHook,map:fusMap,bump:fusBump,spots:fusRegSpots,patches:fusRegPatches},
    wing:{material:wingMat,hook:null,map:wingMap,bump:null,spots:wingRegSpots,patches:wingRegPatches},
  };
  // what another type's model is built with (aircraft-model-seaeagle.js): the materials that carry no paint, the
  // float's loft, the textures and the small builders, so the two models share programs, textures and their look
  const kit={coat,winHook,glass,interiorMat,alu,dark,rubber,finMat,bladeMat,discTex,floatMat,floatStations:fr,floatRing:fRing,
    seatMat,skin,shirt,shirt2,blackM,gMat,rimMat,needleMat,post,personAt,mkLightOn,lensMat:lens.material};
  // keelY: the lowest point of the floats in the model's own space; baseY: where the model's origin sits at scale 1
  model.userData.keelY=AIRFRAME_MODEL_KEEL_Y;model.userData.baseY=MO.y;
  return {id:'beaver',root,model,prop,props:[prop],blades,disc,discs:[disc],sFL,sFR,sAL,sAR,elevP,rudP,interior,strobes:[strL,strR],beacon,registration,kit};
}
const plane=buildPlane();scene.add(plane.root);prepObj(plane.root);

// soft shadow of the aircraft on the water surface
const blob=(()=>{const c=document.createElement('canvas');c.width=256;c.height=192;const x=c.getContext('2d');x.filter='blur(6px)';x.fillStyle='rgba(0,0,0,0.9)';
  x.fillRect(10,66,236,22);x.beginPath();x.ellipse(128,96,16,70,0,0,7);x.fill();x.fillRect(86,150,84,10);x.fillRect(92,40,10,110);x.fillRect(154,40,10,110);
  const t=new THREE.CanvasTexture(c);const m=new THREE.Mesh(new THREE.PlaneGeometry(15.5,11.6).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({map:t,transparent:true,depthWrite:false,opacity:0.5,color:0x000000,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));
  m.layers.set(1);m.renderOrder=2;scene.add(m);return m;})();
