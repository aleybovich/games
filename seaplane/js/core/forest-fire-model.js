'use strict';
/* js/core/forest-fire-model.js: fixed fuel sites, and the share still burning at each site. World-fixed
   roots let a second pass come from a different direction without rotating the dry part of the fire. */
function forestFireSites(fire,cfg,heightAt,rand){
  const sites=[],p={};
  for(let i=0;i<COVERAGE_SAMPLES;i+=2){
    fireSamplePoint(i,cfg,p);
    const x=fire.x+p.along,z=fire.z+p.cross;
    sites.push({x,z,y:heightAt(x,z),seed:rand(),threshold:0.8*rand(),wet:false,spent:false});
  }
  return sites;
}

// A drop still playing uses its own wet/dry timeline. Earlier drops stay cold even during a later replay.
function forestFireFootprints(sites,entries,current,cfg){
  for(const site of sites){
    site.spent=false;site.wet=false;
    for(const entry of entries){
      const d=entry.impact,dx=site.x-d.x,dz=site.z-d.z;
      const u=(dx*d.trackX+dz*d.trackZ)/cfg.footHalfLengthM;
      const v=(dz*d.trackX-dx*d.trackZ)/cfg.footHalfWidthM;
      const wet=u*u+v*v<=1;
      if(d===current)site.wet=wet;
      else if(entry.all||wet)site.spent=true;
    }
  }
}

// Thin the front as it weakens. Fade each root through its threshold so a quench never pops.
function forestFireHeat(site,wet,dry){
  const s=site.wet?wet:dry;
  return site.spent?0:s*Math.min(1,Math.max(0,(s-site.threshold)*6));
}

// Accumulate fractions, including on Turbo and slow-motion replay frames.
function forestFireCount(acc,key,rate,dt){
  const total=acc[key]+dt*rate,n=Math.floor(total);
  acc[key]=total-n;
  return n;
}
