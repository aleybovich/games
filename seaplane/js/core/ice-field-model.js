'use strict';
/* js/core/ice-field-model.js: a glacier as a layer of ice on the terrain, pure logic (no DOM, no THREE, no sim;
   unit-tested in Node). The whole file is one function that needs nothing but its arguments, because the chunk
   worker (js/core/chunks.js) gets a copy of its source: the worker adds the ice to a chunk's heights, so the ice
   is the terrain's own surface there (lit, fogged and shadowed like it, no seam where it meets the rock), and
   js/core/glacier-model.js builds the fine ice of the snout from the same numbers.

   The method is that of Argudo, Galin et al., "Simulation, modeling and authoring of glaciers" (2020), cut down to
   one valley glacier: the ice is a thickness over the bedrock; its surface follows the valley floor down the flow
   line, thick in the middle of the tongue and thinning to nothing at its upper end; across the flow it is convex
   (highest on the flow line, falling to the valley walls), so it fills the valley from wall to wall and ends
   where its surface meets the rock. Where the surface steepens (an icefall) and toward the snout the ice is
   broken (crevasses and seracs); high up it lies under old snow (firn).

   landmark: the glacier's record (js/core/landmark-sites.js): path [{ x, z, w }] from 30 m off the shore up the
   valley, world metres. bedAt(x, z): the bedrock (the terrain function). chunkSizeM: the ice stays inside the
   record's chunk (it thins to nothing toward the chunk's edge), so one chunk owns all of it. */
function createIceField(landmark,bedAt,chunkSizeM){
  const RULE={
    stepM:10,              // between the points of the flow line
    thickM:44,             // ice over the valley floor in the middle of the lower tongue
    thickTopM:8,           // toward its upper end
    frontM:30,             // the calving cliff over the water
    snoutRunM:90,          // over this length up from the front the ice thickens from the cliff to its body
    headRunM:120,          // over this length the upper end thins to nothing
    levelSmoothM:80,       // the ice's surface follows the valley floor smoothed over this length
    sagPerM2:0.0017,       // convex across: the surface falls away from the flow line by this times the distance squared
    marginSlope:0.9,       // and never stands steeper than this over its outer edge
    reachMaxM:150,         // the ice spreads at most this far to either side...
    reachPerW:2.1,         // ...or this many of the record's half widths of the valley floor
    edgeFadeM:50,          // within this of the chunk's edge the ice thins to nothing
    blendM2:70,            // (see sample: how sharply a point takes the flow line's nearest values)
    capM:170,              // the snout: from the front this far up the fine model (js/core/glacier-model.js) is the ice
    capJoinSteps:3,        // the chunk's own ice starts this many of its grid steps before the fine model ends
    firnFrom:0.58,         // from this share of its length up the ice lies under old snow...
    firnOver:0.25,         // ...fully over this much more
    brokenSnoutM:210,      // the ice is most broken over this length up from the front...
    brokenSlope:[0.16,0.5],// ...and where its surface steepens from this to this (rise per metre)
    brokenLeast:0.22,
    debrisThinM:[1.5,8],   // ice thinner than this at the margins lies under rubble: fully .. not at all
  };
  const clamp01=v=>v<0?0:v>1?1:v;
  const smooth01=(a,b,v)=>{const t=clamp01((v-a)/(b-a));return t*t*(3-2*t);};

  /* ---- the flow line ---- */
  // The record's path rounded off (corner cutting) and resampled every stepM: [{ x, z, w, s }], s from the snout.
  function flowLine(){
    let points=landmark.path.map(p=>({x:p.x,z:p.z,w:p.w}));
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
    const line=[];
    let before=0,next=0;
    for(let i=0;i+1<points.length;i++){
      const a=points[i],b=points[i+1],length=Math.hypot(b.x-a.x,b.z-a.z);
      for(;next<=before+length&&length>0;next+=RULE.stepM){
        const t=(next-before)/length;
        line.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,w:a.w+(b.w-a.w)*t,s:next});
      }
      before+=length;
    }
    return line;
  }
  // How thick the ice is on the flow line at s: a cliff's height at the snout, its full body behind it, thinning
  // toward the top and to nothing over the last stretch.
  function thicknessAt(s,length){
    const t=clamp01(s/Math.max(1,length));
    const body=RULE.thickTopM+(RULE.thickM-RULE.thickTopM)*Math.pow(1-t,0.6);
    const snout=RULE.frontM+(body-RULE.frontM)*smooth01(0,RULE.snoutRunM,s);
    return snout*Math.min(1,0.04+(length-s)/RULE.headRunM);
  }
  function movingAverage(values,half){
    return values.map((_,i)=>{
      let sum=0,count=0;
      for(let j=Math.max(0,i-half);j<=Math.min(values.length-1,i+half);j++){sum+=values[j];count++;}
      return sum/count;
    });
  }
  const line=flowLine(),count=line.length,length=line[count-1].s;
  // per point of the flow line: the level of the ice's surface, how far it may reach, how broken it is, the firn on it
  (function measure(){
    const half=Math.max(1,Math.round(RULE.levelSmoothM/RULE.stepM/2));
    const floor=movingAverage(line.map(p=>Math.max(bedAt(p.x,p.z),0)),half);
    let level=0;
    for(let i=0;i<count;i++){
      const p=line[i],q=line[Math.min(count-1,i+1)],o=line[Math.max(0,i-1)],tl=Math.hypot(q.x-o.x,q.z-o.z)||1;
      level=Math.max(level,floor[i]+thicknessAt(p.s,length));
      p.level=level;
      p.tx=(q.x-o.x)/tl;p.tz=(q.z-o.z)/tl;
      p.reach=Math.min(RULE.reachMaxM,p.w*RULE.reachPerW+10);
      p.firn=smooth01(RULE.firnFrom,RULE.firnFrom+RULE.firnOver,p.s/length);
    }
    for(let i=0;i<count;i++){
      const p=line[i],slope=(line[Math.min(count-1,i+2)].level-line[Math.max(0,i-2)].level)/Math.max(1,line[Math.min(count-1,i+2)].s-line[Math.max(0,i-2)].s);
      const steep=clamp01((slope-RULE.brokenSlope[0])/(RULE.brokenSlope[1]-RULE.brokenSlope[0]));
      p.slope=slope;
      p.broken=Math.max(RULE.brokenLeast,steep,1-p.s/RULE.brokenSnoutM)*(1-0.8*p.firn);
    }
  })();
  // the box the ice lies in
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
  for(const p of line){
    minX=Math.min(minX,p.x-p.reach);maxX=Math.max(maxX,p.x+p.reach);
    minZ=Math.min(minZ,p.z-p.reach);maxZ=Math.max(maxZ,p.z+p.reach);
  }
  const chunkX=landmark.cx*chunkSizeM,chunkZ=landmark.cz*chunkSizeM;

  /* ---- the ice at a point ---- */
  // How far x, z is from the flow line between points i and i + 1 (m).
  function segmentDistance(x,z,i){
    const a=line[i],b=line[i+1],abX=b.x-a.x,abZ=b.z-a.z,t=clamp01(((x-a.x)*abX+(z-a.z)*abZ)/(abX*abX+abZ*abZ));
    return Math.hypot(x-a.x-abX*t,z-a.z-abZ*t);
  }
  /**
   * The ice at world x, z over bedrock `bed`: its thickness (m; 0: none), and into `out`: top (the surface's
   * height), s (how far up the flow line, m), a (how far off it, m, signed), thick, firn, broken (0..1), debris
   * (0..1: rubble on thin ice at the margins), slope (of the flow line's surface there).
   * Every point takes the surface level, the reach and the rest from the points of the flow line nearest it, the
   * nearer the more (weights 1 / (d^2 + blendM2)^4), so nothing jumps on the inside of a bend.
   */
  function sample(x,z,bed,out){
    if(x<minX||x>maxX||z<minZ||z>maxZ)return 0;
    const first=line[0];
    if((x-first.x)*first.tx+(z-first.z)*first.tz<0)return 0; // seaward of the front
    let nearest=0,nearest2=Infinity,sum=0,level=0,s=0,reach=0,firn=0,broken=0,slope=0;
    for(let i=0;i<count;i++){
      const p=line[i],dx=x-p.x,dz=z-p.z,d2=dx*dx+dz*dz;
      if(d2<nearest2){nearest2=d2;nearest=i;}
      let w=1/(d2+RULE.blendM2);w*=w;w*=w;
      sum+=w;level+=w*p.level;s+=w*p.s;reach+=w*p.reach;firn+=w*p.firn;broken+=w*p.broken;slope+=w*p.slope;
    }
    level/=sum;s/=sum;reach/=sum;
    let d=Math.sqrt(nearest2);
    if(nearest>0)d=Math.min(d,segmentDistance(x,z,nearest-1));
    if(nearest<count-1)d=Math.min(d,segmentDistance(x,z,nearest));
    if(d>=reach)return 0;
    const top=Math.min(level-RULE.sagPerM2*d*d,bed+(reach-d)*RULE.marginSlope);
    const edge=Math.min(x-chunkX,chunkX+chunkSizeM-x,z-chunkZ,chunkZ+chunkSizeM-z);
    const thick=(top-bed)*smooth01(4,RULE.edgeFadeM,edge);
    if(!(thick>0))return 0;
    const p=line[nearest];
    out.thick=thick;out.top=bed+thick;out.s=s;
    out.a=((x-p.x)*p.tz-(z-p.z)*p.tx)<0?d:-d;
    out.firn=firn/sum;out.broken=broken/sum;out.slope=slope/sum;
    out.debris=1-smooth01(RULE.debrisThinM[0],RULE.debrisThinM[1],thick);
    return thick;
  }
  /**
   * The same for a vertex of a chunk's own mesh whose grid step is stepM. fine: the chunk is drawn with the fine
   * model of the snout over it, so its own ice starts where that model ends (a ramp under the model's upper edge);
   * otherwise the chunk's ice ends at the front with a ramp one grid step long (out.front, 0..1: on that ramp).
   */
  function sampleForChunk(x,z,bed,stepM,fine,out){
    const thick=sample(x,z,bed,out);
    if(!(thick>0))return 0;
    const from=fine?chunkIceFrom(stepM):0,ramp=smooth01(from,from+stepM*(fine?1.5:1),out.s);
    out.front=fine?0:1-ramp;
    out.thick=thick*ramp;out.top=bed+out.thick;
    return out.thick;
  }
  // Where the ice of a chunk drawn with the fine model starts (m up the flow line), for a chunk grid step.
  function chunkIceFrom(stepM){
    return Math.max(RULE.capM*0.35,RULE.capM-RULE.capJoinSteps*stepM);
  }
  /**
   * The flow line's cross-section at s (m from the snout, within the flow line): { x, z (on the line), tx, tz (up
   * the glacier, unit), ax, az (across, unit: to the right looking up it), s }.
   */
  function sectionAt(s){
    const f=Math.min(count-1.001,Math.max(0,s/RULE.stepM)),i=Math.floor(f),t=f-i,a=line[i],b=line[i+1];
    let tx=a.tx+(b.tx-a.tx)*t,tz=a.tz+(b.tz-a.tz)*t;const tl=Math.hypot(tx,tz)||1;
    tx/=tl;tz/=tl;
    return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,tx,tz,ax:-tz,az:tx,s};
  }
  // How far the ice reaches from the flow line at a cross-section, to one side (-1, 1): out to where it is thinner
  // than leastM.
  function halfWidthAt(section,side,leastM){
    const out={};
    let d=0;
    for(;d<RULE.reachMaxM;d+=5){
      const x=section.x+section.ax*side*(d+5),z=section.z+section.az*side*(d+5);
      if(!(sample(x,z,bedAt(x,z),out)>leastM))break;
    }
    for(let step=2.5;step>0.4;step/=2){
      const x=section.x+section.ax*side*(d+step),z=section.z+section.az*side*(d+step);
      if(sample(x,z,bedAt(x,z),out)>leastM)d+=step;
    }
    return d;
  }
  return {rule:RULE,line,length,sample,sampleForChunk,chunkIceFrom,sectionAt,halfWidthAt};
}
