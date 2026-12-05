'use strict';
/* js/core/adaptive-resolution.js: The frame budget ladder in the game (the rules: js/core/frame-budget-model.js) and
   the Resolution setting.
   Slow frames are the only sign of a throttling GPU a browser gives, so the time between drawn frames
   (requestAnimationFrame) is measured, smoothed, and while it stays long the game climbs down the ladder: first it
   fades out details that cost a lot and are missed little (the order is in the model's config), then, on Adaptive
   only, it lowers the pixel ratio (the scene, the post-processing chain and the reflection all follow), never below
   a floor that still looks crisp on a phone. On a 3x screen a ratio of 0.75 (as this once allowed) is a quarter of
   the screen's pixels in each direction and looks blurred. When frames are quick again it climbs back up in the
   reverse order. At full speed nothing changes: level 0 is exactly the picture of the graphics setting.
   Only real-time frames count (not the test harness's, nor long pauses).

   Resolution setting: Sharp never lowers the resolution (it still sheds details when frames are slow); Adaptive
   sheds details and then lowers the resolution down to the floor. Sharp is the default on High: High is chosen for
   the picture, and on a phone a lowered ratio is what makes it look soft. Adaptive is the default on Fast, which is
   chosen for a steady frame rate. */
const FRAME_BUDGET=defaultFrameBudgetConfig();
const FRAME_BUDGET_STORE_KEY='ff.res';
const FRAME_BUDGET_DEFAULT_MODE=HQ?'sharp':'adaptive';
const ENV_MAP_SHED_INTERVAL_SCALE=4; // the envMapRate rung: bakes at most a quarter as often
const FAR_SHADOWS_SHED_EVERY=3;      // the farShadows rung: far cascades redrawn every third frame
const BLOOM_STRENGTH=bloom?bloom.strength:0;

const frameBudget={
  mode:lsGet(FRAME_BUDGET_STORE_KEY,FRAME_BUDGET_DEFAULT_MODE)==='adaptive'?'adaptive':'sharp',
  state:createFrameBudgetState(FRAME_BUDGET),
  details:availableDetails(FRAME_BUDGET,{post:POST,cascades:!!csm}).map(d=>({id:d.id,label:d.label,amount:1,target:1})),
  ladder:null,
  settled:true, // every detail is at its target and applied
};
const DETAIL=Object.fromEntries(frameBudget.details.map(d=>[d.id,d]));
const FRAME_BUDGET_SHAPE={mode:frameBudget.mode,quality:HQ?'high':'low',pixelRatio:PIXEL_RATIO,has:{post:POST,cascades:!!csm}};
frameBudget.ladder=frameBudgetLadder(FRAME_BUDGET,FRAME_BUDGET_SHAPE);

// Kept for the read-outs and tests: the lowest ratio Adaptive may draw at, and the ratio of a level.
function adaptiveMinRatio(){return resolutionFloor(FRAME_BUDGET,FRAME_BUDGET_SHAPE.quality,PIXEL_RATIO);}
function pixelRatioOfLevel(level){return pixelRatioAt(FRAME_BUDGET,frameBudget.ladder,FRAME_BUDGET_SHAPE,level);}

// Puts the ladder at `level`: details above it fade back in, details at or below it fade out, the ratio follows.
function setFrameBudgetLevel(level){
  const ladder=frameBudget.ladder;
  level=Math.max(0,Math.min(level,ladder.top));
  const state=frameBudget.state;
  state.level=level;state.slowS=state.quickS=state.sinceChangeS=0;
  const shed=detailsShedAt(ladder,level);
  frameBudget.details.forEach((d,i)=>{d.target=i<shed?0:1;});
  frameBudget.settled=false;
  // the sky map's rate needs no fade: it changes how often the map is baked, not how it looks
  const env=DETAIL.envMapRate;
  if(env&&env.amount!==env.target){
    ENV_MAP.minIntervalS*=env.target===0?ENV_MAP_SHED_INTERVAL_SCALE:1/ENV_MAP_SHED_INTERVAL_SCALE;
    env.amount=env.target;
  }
  const ratio=pixelRatioOfLevel(level);
  if(ratio!==renderPixelRatio){renderPixelRatio=ratio;resize();}
}
// Older name, used by tests: a level on the ladder.
function setResolutionLevel(level){setFrameBudgetLevel(level);}

function setResolutionMode(mode){
  frameBudget.mode=FRAME_BUDGET_SHAPE.mode=mode==='adaptive'?'adaptive':'sharp';
  frameBudget.ladder=frameBudgetLadder(FRAME_BUDGET,FRAME_BUDGET_SHAPE);
  frameBudget.state.quickForS=FRAME_BUDGET.quickForS;frameBudget.state.sinceUpS=Infinity;
  setFrameBudgetLevel(Math.min(frameBudget.state.level,frameBudget.ladder.top));
}
SIM.ui.addSetting({id:'resolution',label:'Resolution',storeKey:'res',default:FRAME_BUDGET_DEFAULT_MODE,
  options:[{value:'sharp',label:'Sharp'},{value:'adaptive',label:'Adaptive'}],
  onChange:setResolutionMode});

// Called once per real-time frame with the time since the previous one (ms).
function adaptResolution(deltaMs){
  const state=frameBudget.state,before=state.level;
  frameBudgetStep(state,FRAME_BUDGET,deltaMs,frameBudget.ladder.top);
  if(state.level!==before)setFrameBudgetLevel(state.level);
}

/* Once per drawn frame: moves every detail toward its target and applies it; nothing at all once they have
   settled. Allocates nothing. At level 0 every amount is 1 and every value is the setting's own. */
function applyFrameBudget(dt){
  if(frameBudget.settled)return;
  let settled=true;
  for(let i=0;i<frameBudget.details.length;i++){
    const d=frameBudget.details[i];
    if(d.amount!==d.target)d.amount=fadeToward(d.amount,d.target,dt,FRAME_BUDGET);
    if(d.amount!==d.target)settled=false;
  }
  frameBudget.settled=settled;
  const far=DETAIL.farShadows;
  if(far)CSM_LAZY.farEvery=far.target===0?FAR_SHADOWS_SHED_EVERY:1; // no fade: nothing to see
  const refl=DETAIL.reflection;
  if(refl)waterUniforms.uReflOn.value=refl.amount;
  const foamD=DETAIL.wakeFoam;
  if(foamD){foam.mat.uniforms.uFade.value=foamD.amount;foam.points.visible=foamD.amount>0;}
  const bl=DETAIL.bloom;
  if(bl&&bloom){bloom.strength=BLOOM_STRENGTH*bl.amount;bloom.enabled=bl.amount>0;}
}
// Whether the reflection pass is worth drawing (it is not once the water no longer shows it).
function reflectionShown(){
  return !DETAIL.reflection||DETAIL.reflection.amount>0;
}

// For the ?perf overlay: "rung 2/7 · -sky map rate -reflection".
function frameBudgetText(){
  const ladder=frameBudget.ladder,shed=detailsShedAt(ladder,frameBudget.state.level);
  let text='rung '+frameBudget.state.level+'/'+ladder.top+' '+frameBudget.mode;
  for(let i=0;i<shed;i++)text+=' -'+frameBudget.details[i].label;
  return text;
}
