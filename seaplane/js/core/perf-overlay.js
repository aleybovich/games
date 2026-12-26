'use strict';
/* js/core/perf-overlay.js: A small performance read-out for finding hitches on a real device. Off by default.
   Open the game with ?perf to switch it on (remembered on this device), ?perf=0 to switch it off. It sits in the
   HUD's left slot while flying: frames per second, the worst frame of the last 3 s, a graph of the last 3 s of
   frame times (a line at 60 fps; tall bars are hitches), terrain chunks joined in the last second and still waiting,
   compiled shader programs (this number should not grow in flight), the pixel ratio drawn now / the setting's
   and the frame budget's rung (the details it has shed: adaptive-resolution.js). */
const PERF_OVERLAY={
  storeKey:'ff.perf',
  historyFrames:240,     // ring of frame times, a little over 3 s at 60 fps
  windowS:3,             // the graph and the worst frame cover this much time
  graphW:180,graphH:40,  // CSS pixels
  graphTopMs:50,         // frame time at the top of the graph
  targetMs:1000/60,      // the 60 fps line
  slowMs:1000/45,        // bars above this are drawn as hitches
  textEveryS:0.5,        // the numbers change at most this often (no DOM writes per frame)
  graphEveryFrames:6,    // the graph is redrawn every this many frames
};

function perfOverlayWanted(){
  const flag=new URLSearchParams(location.search).get('perf');
  if(flag!==null)lsSet(PERF_OVERLAY.storeKey,flag!=='0'&&flag!=='off');
  return lsGet(PERF_OVERLAY.storeKey,false)===true;
}

const perfOverlay=perfOverlayWanted()?createPerfOverlay():null;

function createPerfOverlay(){
  const N=PERF_OVERLAY.historyFrames;
  const o={times:new Float32Array(N),stamps:new Float64Array(N),head:0,count:0,frames:0,sinceTextS:0,joinedBefore:0,joinedPerS:0,clockS:0};
  o.box=document.createElement('div');o.box.className='inst sm perf-overlay';
  o.text=document.createElement('div');o.text.className='sub';
  o.canvas=document.createElement('canvas');
  const dpr=Math.min(2,window.devicePixelRatio||1);
  o.canvas.width=PERF_OVERLAY.graphW*dpr;o.canvas.height=PERF_OVERLAY.graphH*dpr;
  o.canvas.style.width=PERF_OVERLAY.graphW+'px';o.canvas.style.height=PERF_OVERLAY.graphH+'px';
  o.g=o.canvas.getContext('2d');o.g.scale(dpr,dpr);
  o.box.appendChild(o.text);o.box.appendChild(o.canvas);
  SIM.ui.addHudWidget({id:'perf',slot:'left',element:o.box});
  return o;
}

// Called once per real-time frame with the time since the previous frame (ms).
function notePerfFrame(deltaMs){
  const o=perfOverlay;
  if(!o||!(deltaMs>0))return;
  o.clockS+=deltaMs/1000;
  o.times[o.head]=deltaMs;o.stamps[o.head]=o.clockS;
  o.head=(o.head+1)%PERF_OVERLAY.historyFrames;o.count=Math.min(o.count+1,PERF_OVERLAY.historyFrames);
  o.frames++;
  o.sinceTextS+=deltaMs/1000;
  const textDue=o.sinceTextS>=PERF_OVERLAY.textEveryS;
  if(textDue||o.frames%PERF_OVERLAY.graphEveryFrames===0)drawPerfGraph(o); // slow frames still move the graph
  if(textDue)writePerfText(o);
}

// Calls fn(frameMs, ageS) for the frames of the last windowS seconds, newest first.
function eachRecentFrame(o,fn){
  const N=PERF_OVERLAY.historyFrames;
  for(let k=1;k<=o.count;k++){
    const i=(o.head-k+N)%N,age=o.clockS-o.stamps[i];
    if(age>PERF_OVERLAY.windowS)return;
    fn(o.times[i],age);
  }
}

function drawPerfGraph(o){
  const P=PERF_OVERLAY,g=o.g,W=P.graphW,H=P.graphH;
  g.clearRect(0,0,W,H);
  const y=ms=>H-Math.min(ms,P.graphTopMs)/P.graphTopMs*H;
  eachRecentFrame(o,(ms,age)=>{
    const x=W-age/P.windowS*W;
    g.fillStyle=ms>P.slowMs?'#ff6a4d':'rgba(111,224,255,0.85)';
    g.fillRect(x,y(ms),1.5,H-y(ms));
  });
  g.fillStyle='rgba(255,255,255,0.5)';
  g.fillRect(0,y(P.targetMs),W,1);
}

function writePerfText(o){
  let frames=0,worst=0;
  eachRecentFrame(o,(ms,age)=>{if(age<=1)frames++;if(ms>worst)worst=ms;});
  const joined=CHUNK_ARRIVALS.joined;
  o.joinedPerS=Math.round((joined-o.joinedBefore)/o.sinceTextS);o.joinedBefore=joined;
  o.sinceTextS=0;
  const text=frames+' fps · worst '+Math.round(worst)+' ms\n'
    +'chunks '+o.joinedPerS+'/s, '+chunkArrivalsWaiting()+' waiting · prog '+Object.keys(engine._compiledEffects).length+'\n'
    +'px '+renderPixelRatio.toFixed(2)+' / '+PIXEL_RATIO.toFixed(2)+' · '+frameBudgetText();
  if(o.text.textContent!==text)o.text.textContent=text;
}
