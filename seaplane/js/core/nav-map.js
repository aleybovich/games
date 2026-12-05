'use strict';
/* js/core/nav-map.js: Moving nav map. */
/* ------------------------------ nav map ------------------------------- */
// Heading-up moving map. Tiles come from the terrain worker and are cached; task objects register markers as they are created.
const MAP={T:1600,R:96,tiles:new Map(),pending:new Map(),marks:[],zooms:[800,1600,3200,6400],z:clamp(lsGet('ff.mapz',1)|0,0,3),on:lsGet('ff.map',true)!==false,big:false,busy:false,cv:$('nav-c')};
MAP.g=MAP.cv.getContext('2d');
function onMapTile(d){const k=d.tx+','+d.tz;MAP.pending.delete(k);
  const c=document.createElement('canvas');c.width=c.height=MAP.R;c.getContext('2d').putImageData(new ImageData(d.px,MAP.R,MAP.R),0,0);MAP.tiles.set(k,{c,tx:d.tx,tz:d.tz});
  if(MAP.tiles.size>280){const cx=st.pos.x/MAP.T,cz=st.pos.z/MAP.T;[...MAP.tiles.entries()].sort((a,b)=>Math.hypot(b[1].tx-cx,b[1].tz-cz)-Math.hypot(a[1].tx-cx,a[1].tz-cz)).slice(0,60).forEach(e=>MAP.tiles.delete(e[0]));}}
function mapTileReq(tx,tz){const k=tx+','+tz;if(MAP.tiles.has(k)||MAP.pending.has(k))return;
  if(worker){if(MAP.pending.size>=4)return;MAP.pending.set(k,1);worker.postMessage({map:1,tx,tz,T:MAP.T,R:MAP.R});}
  else if(!MAP.busy){MAP.busy=true;MAP.pending.clear();onMapTile({tx,tz,px:buildMapTile(tx,tz,MAP.T,MAP.R)});}}
function setMap(on){MAP.on=!!on;lsSet('ff.map',MAP.on);$('nav').hidden=!MAP.on;$('b-map').setAttribute('aria-pressed',String(MAP.on));$('hud').classList.toggle('map-on',MAP.on);if(MAP.on){placeNav();drawMap();}}
function zoomMap(d){const z=clamp(MAP.z+d,0,MAP.zooms.length-1);if(z===MAP.z)return;MAP.z=z;lsSet('ff.mapz',z);drawMap();}
$('b-map').addEventListener('click',()=>setMap(!MAP.on));
$('nav-out').addEventListener('click',()=>zoomMap(1));$('nav-in').addEventListener('click',()=>zoomMap(-1));
$('nav-big').addEventListener('click',()=>{MAP.big=!MAP.big;$('nav').classList.toggle('lg',MAP.big);placeNav();drawMap();});
$('nav-x').addEventListener('click',()=>{setMap(false);showToast(isTouch?'Map hidden. Tap MAP to bring it back':'Map hidden. Press M to bring it back');});
// The panel can be dragged by its title bar. Its place is stored as a fraction of the free space, so it survives rotation and resizing.
MAP.pos=lsGet('ff.mappos',null);
function placeNav(){const el=$('nav');if(!MAP.pos||typeof MAP.pos.fx!=='number'){el.style.left=el.style.top=el.style.right='';return;}
  const r=el.getBoundingClientRect();if(!r.width)return;const m=6,fw=Math.max(0,innerWidth-r.width-2*m),fh=Math.max(0,innerHeight-r.height-2*m);
  el.style.right='auto';el.style.left=(m+clamp(MAP.pos.fx,0,1)*fw)+'px';el.style.top=(m+clamp(MAP.pos.fy,0,1)*fh)+'px';MAP.vk=innerWidth+'x'+innerHeight+(MAP.big?'L':'');}
{const el=$('nav'),bar=$('nav-h');let d=null,lastTap=0;
  bar.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;const r=el.getBoundingClientRect();d={id:e.pointerId,ox:e.clientX-r.left,oy:e.clientY-r.top,moved:false,x0:e.clientX,y0:e.clientY};bar.setPointerCapture(e.pointerId);e.preventDefault();});
  bar.addEventListener('pointermove',e=>{if(!d||e.pointerId!==d.id)return;if(!d.moved&&Math.hypot(e.clientX-d.x0,e.clientY-d.y0)<4)return;d.moved=true;el.classList.add('drag');
    const r=el.getBoundingClientRect(),m=6,fw=Math.max(1,innerWidth-r.width-2*m),fh=Math.max(1,innerHeight-r.height-2*m);
    MAP.pos={fx:clamp((e.clientX-d.ox-m)/fw,0,1),fy:clamp((e.clientY-d.oy-m)/fh,0,1)};placeNav();});
  const end=e=>{if(!d||e.pointerId!==d.id)return;const moved=d.moved;d=null;el.classList.remove('drag');
    if(moved){lsSet('ff.mappos',MAP.pos);return;}
    const t=performance.now();if(t-lastTap<350){MAP.pos=null;lsSet('ff.mappos',null);placeNav();showToast('Map back in its corner');lastTap=0;}else lastTap=t;};
  bar.addEventListener('pointerup',end);bar.addEventListener('pointercancel',end);}
const MAP_COL={red:'#e8482c',yellow:'#f5c02e',white:'#f2f2ee'};
// What feature layers (sim.map.addLayer) get besides the 2D context; refreshed on every redraw.
const mapView={
  size:0,       // canvas width and height in canvas pixels (the map is square)
  unit:1,       // canvas pixels per CSS pixel: multiply line widths and marker sizes by this
  scale:1,      // canvas pixels per metre
  radiusM:0,    // world distance from the centre to the edge of the map
  centerX:0,centerZ:0, // world position at the centre (the aircraft)
  headingRad:0, // aircraft heading; the map is drawn heading-up
  cosH:1,sinH:0,
  // world x,z -> [px,py] in canvas pixels; pass an array to reuse it
  project(wx,wz,out){
    const q=out||[0,0],dx=wx-this.centerX,dz=wz-this.centerZ;
    q[0]=this.size/2+this.scale*(dx*this.cosH+dz*this.sinH);q[1]=this.size/2+this.scale*(-dx*this.sinH+dz*this.cosH);
    return q;
  },
  // is the projected point on the map, at least margin canvas pixels from its edge?
  inside(q,margin){const m=margin||0;return q[0]>m&&q[0]<this.size-m&&q[1]>m&&q[1]<this.size-m;},
  // font size in canvas pixels for map text that is px CSS pixels at Small (follows the Text size setting)
  fontPx(px){return SIM.ui.textPx(px)*this.unit;}
};
// Shoreline cabins of the loaded chunks: a small square on the cabin and a tick along its dock.
const MAP_CABIN_HALF_PX=2.5; // half the side of the square, in CSS pixels
function drawMapCabins(g,project,inside,unit){
  const half=MAP_CABIN_HALF_PX*unit;
  g.fillStyle='rgba(244,232,206,0.95)';
  g.strokeStyle='rgba(20,24,28,0.85)';
  g.lineWidth=unit;
  for(const rec of chunks.values()){
    const cabin=rec.cabin;
    if(!cabin)continue;
    const q=project(cabin.x,cabin.z);
    if(!inside(q,0))continue;
    const dockEnd=project(cabin.dockX,cabin.dockZ);
    g.beginPath();
    g.moveTo(q[0],q[1]);
    g.lineTo(dockEnd[0],dockEnd[1]);
    g.stroke();
    g.beginPath();
    g.rect(q[0]-half,q[1]-half,2*half,2*half);
    g.fill();
    g.stroke();
  }
}
function drawMap(){
  const cv=MAP.cv,g=MAP.g,cs=cv.clientWidth;if(!cs)return;
  const dpr=Math.min(window.devicePixelRatio||1,2),W=Math.round(cs*dpr);if(cv.width!==W)cv.width=cv.height=W;
  const R=MAP.zooms[MAP.z],k=W/(2*R),T=MAP.T,px=st.pos.x,pz=st.pos.z,hd=st.heading*D2R,ch=Math.cos(hd),sh=Math.sin(hd),u=dpr;
  MAP.busy=false;
  g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,W,W);g.fillStyle='rgba(20,52,74,0.5)';g.fillRect(0,0,W,W);
  // terrain tiles, rotated so the aircraft's heading is up
  g.save();g.translate(W/2,W/2);g.rotate(-hd);g.scale(k,k);g.translate(-px,-pz);g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
  const ext=R*1.45,x0=Math.floor((px-ext)/T),x1=Math.floor((px+ext)/T),z0=Math.floor((pz-ext)/T),z1=Math.floor((pz+ext)/T),need=[];
  for(let tz=z0;tz<=z1;tz++)for(let tx=x0;tx<=x1;tx++){const t=MAP.tiles.get(tx+','+tz);if(t)g.drawImage(t.c,tx*T,tz*T,T*1.012,T*1.012);else need.push([tx,tz,Math.hypot((tx+0.5)*T-px,(tz+0.5)*T-pz)]);}
  g.restore();
  need.sort((a,b)=>a[2]-b[2]);for(let i=0;i<need.length&&i<4;i++)mapTileReq(need[i][0],need[i][1]);
  const P=(wx,wz)=>{const dx=wx-px,dz=wz-pz;return [W/2+k*(dx*ch+dz*sh),W/2+k*(-dx*sh+dz*ch)];};
  const inside=(q,m)=>q[0]>m&&q[0]<W-m&&q[1]>m&&q[1]<W-m;
  // range ring at half the map radius
  g.strokeStyle='rgba(238,244,246,0.30)';g.lineWidth=u;g.setLineDash([3*u,4*u]);g.beginPath();g.arc(W/2,W/2,W/4,0,6.2832);g.stroke();g.setLineDash([]);
  const rl=R/2>=1000?(R/2000)+' km':(R/2)+' m';g.font=`600 ${SIM.ui.textPx(10)*u}px "Barlow Condensed","Arial Narrow",sans-serif`;g.textAlign='left';g.textBaseline='middle';
  g.fillStyle='rgba(238,244,246,0.62)';g.fillText(rl,W/2+W/4*0.72+3*u,W/2+W/4*0.72+5*u);
  drawMapCabins(g,P,inside,u);
  // home water
  {const q=P(START.x,START.z);if(inside(q,0)){g.strokeStyle='rgba(111,224,255,0.95)';g.lineWidth=1.5*u;g.beginPath();g.arc(q[0],q[1],4.5*u,0,6.2832);g.stroke();g.beginPath();g.moveTo(q[0],q[1]-2.5*u);g.lineTo(q[0],q[1]+2.5*u);g.moveTo(q[0]-2.5*u,q[1]);g.lineTo(q[0]+2.5*u,q[1]);g.stroke();}}
  // task objects
  for(const m of MAP.marks){if(!m.o.parent||!m.o.visible)continue;const q=P(m.x,m.z);if(!inside(q,0))continue;g.lineWidth=u;g.strokeStyle='rgba(12,16,20,0.85)';
    if(m.k==='buoy'){g.fillStyle=MAP_COL[m.c]||MAP_COL.red;g.beginPath();g.arc(q[0],q[1],2.6*u,0,6.2832);g.fill();g.stroke();}
    else if(m.k==='dock'){g.fillStyle='#c9925a';g.beginPath();g.rect(q[0]-3.5*u,q[1]-3.5*u,7*u,7*u);g.fill();g.strokeStyle='#fff';g.stroke();}
    else if(m.k==='ring'){g.strokeStyle='#ff8a2a';g.lineWidth=1.6*u;g.beginPath();g.arc(q[0],q[1],3.4*u,0,6.2832);g.stroke();}
    else if(m.k==='gate'){g.fillStyle='#6fe0ff';g.beginPath();g.rect(q[0]-2.5*u,q[1]-2.5*u,5*u,5*u);g.fill();g.stroke();}
    else if(m.k==='fire'){if(m.f&&m.f.strength<0.02)continue;const s=(4.5+Math.sin(U.uTime.value*6)*0.8)*u;g.fillStyle='#ff6a1e';g.beginPath();g.moveTo(q[0],q[1]-s*1.2);g.lineTo(q[0]+s,q[1]+s*0.8);g.lineTo(q[0]-s,q[1]+s*0.8);g.closePath();g.fill();g.strokeStyle='#ffe08a';g.stroke();}}
  // feature layers
  mapView.size=W;mapView.unit=u;mapView.scale=k;mapView.radiusM=R;mapView.centerX=px;mapView.centerZ=pz;mapView.headingRad=hd;mapView.cosH=ch;mapView.sinH=sh;
  SIM.map.drawLayers(g,mapView);
  // navigation target: course line, diamond, or an arrow on the rim when it is off the map
  if(targetPos){const q=P(targetPos.x,targetPos.z),mg=9*u;
    if(inside(q,mg)){g.strokeStyle='rgba(255,95,210,0.75)';g.lineWidth=1.5*u;g.setLineDash([4*u,3*u]);g.beginPath();g.moveTo(W/2,W/2);g.lineTo(q[0],q[1]);g.stroke();g.setLineDash([]);
      g.save();g.translate(q[0],q[1]);g.rotate(Math.PI/4);g.fillStyle='rgba(255,95,210,0.3)';g.strokeStyle='#ff5fd2';g.lineWidth=1.8*u;g.beginPath();g.rect(-3.6*u,-3.6*u,7.2*u,7.2*u);g.fill();g.stroke();g.restore();}
    else{let vx=q[0]-W/2,vy=q[1]-W/2;const s=(W/2-mg)/Math.max(Math.abs(vx),Math.abs(vy),1e-6);vx*=s;vy*=s;
      g.strokeStyle='rgba(255,95,210,0.75)';g.lineWidth=1.5*u;g.setLineDash([4*u,3*u]);g.beginPath();g.moveTo(W/2,W/2);g.lineTo(W/2+vx,W/2+vy);g.stroke();g.setLineDash([]);
      g.save();g.translate(W/2+vx,W/2+vy);g.rotate(Math.atan2(vy,vx)+Math.PI/2);g.fillStyle='#ff5fd2';g.beginPath();g.moveTo(0,-6*u);g.lineTo(5*u,5*u);g.lineTo(-5*u,5*u);g.closePath();g.fill();g.restore();}}
  // compass rose on the rim
  g.textAlign='center';g.textBaseline='middle';const rr=W/2-9*u;
  [['N',0],['E',90],['S',180],['W',270]].forEach(([t,a])=>{const an=a*D2R-hd,x=W/2+Math.sin(an)*rr,y=W/2-Math.cos(an)*rr;const n=t==='N';
    g.font=`700 ${SIM.ui.textPx(n?12:10)*u}px "Barlow Condensed","Arial Narrow",sans-serif`;g.lineWidth=3*u;g.strokeStyle='rgba(8,14,18,0.7)';g.strokeText(t,x,y);g.fillStyle=n?'#ffb23e':'rgba(238,244,246,0.8)';g.fillText(t,x,y);});
  // own aircraft
  g.save();g.translate(W/2,W/2);g.scale(u,u);g.fillStyle='#fff';g.strokeStyle='rgba(8,14,18,0.9)';g.lineWidth=1.4;g.lineJoin='round';
  g.beginPath();g.moveTo(0,-9);g.lineTo(1.7,-3.4);g.lineTo(9,-1.2);g.lineTo(9,1.2);g.lineTo(1.7,1.4);g.lineTo(1.2,6);g.lineTo(4,7.4);g.lineTo(4,8.8);g.lineTo(0,8.2);g.lineTo(-4,8.8);g.lineTo(-4,7.4);g.lineTo(-1.2,6);g.lineTo(-1.7,1.4);g.lineTo(-9,1.2);g.lineTo(-9,-1.2);g.lineTo(-1.7,-3.4);g.closePath();g.stroke();g.fill();g.restore();
}
setMap(MAP.on);
