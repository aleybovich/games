'use strict';
/* js/core/burn-scar-model.js: what a fire put out by the water bomber leaves behind, pure logic (no DOM, no BABYLON;
   unit-tested in Node). Drawn by js/core/burn-scar-view.js (ARCHITECTURE 4.23, "The burn scar").
   A scar is the fire's middle and the parts of it the water put out: all of it (the fire is out) or the points of it
   that were wetted (a partial hit; several drops add up). Under the parts put out the trees are burnt to bare
   trunks; around them they are scorched brown, less so farther out. */

function defaultBurnScarConfig(){
  return {
    burntRadiusM:19,      // the trees burnt to trunks: within this of the fire's middle (a little wider than the fire) ...
    scorchedRadiusM:27,   // ... and scorched brown out to this
    cellReachM:6,         // a partial hit: the trees within this of a point put out are burnt ...
    scorchReachM:14,      // ... and those out to this scorched
  };
}

/* An empty scar for the fire at (x, z): { x, z, all, cells } (cells: [x, z, x, z, ...] the points put out). */
function newBurnScar(x,z){return {x,z,all:false,cells:[]};}

/* Adds the drop's part to the scar: all of the fire (`all`), or the points [{ x, z }] it wetted. */
function addToBurnScar(scar,all,points){
  if(all){scar.all=true;return scar;}
  for(const p of points)scar.cells.push(p.x,p.z);
  return scar;
}

/* Whether the scar has anything put out. */
function burnScarEmpty(scar){return !scar||(!scar.all&&scar.cells.length===0);}

/* How the scar leaves a tree at (x, z), into out { burnt, scorch }: burnt (a bare charred trunk), or scorched by
   `scorch` (0 green .. 1 brown). */
function burnScarTree(scar,x,z,cfg,out){
  out.burnt=false;out.scorch=0;
  if(burnScarEmpty(scar))return out;
  const d=Math.hypot(x-scar.x,z-scar.z);
  if(d>=cfg.scorchedRadiusM)return out;
  if(scar.all){
    if(d<cfg.burntRadiusM)out.burnt=true;
    else out.scorch=1-(d-cfg.burntRadiusM)/(cfg.scorchedRadiusM-cfg.burntRadiusM);
    return out;
  }
  let near=Infinity;
  const c=scar.cells;
  for(let i=0;i<c.length;i+=2)near=Math.min(near,Math.hypot(x-c[i],z-c[i+1]));
  if(d<cfg.burntRadiusM&&near<=cfg.cellReachM)out.burnt=true;
  else if(near<cfg.scorchReachM)out.scorch=Math.min(1,(cfg.scorchReachM-near)/(cfg.scorchReachM-cfg.cellReachM));
  return out;
}
