// The work mode's economy on the real coast (PLAN 1.2, piece 10): finds the real cabins around home with the game's
// own placement rule, plays many journeys through tests/unit/helpers/work-economy.js (the game's boards, pay, slips
// and hangar; a pilot with fixed odds) and prints how many deliveries the first upgrade and the Sea Eagle take on
// Normal and Easy, for three ways of choosing a card (any; typical: the best pay every other time; always the best
// pay), straight to the Sea Eagle after the radio or every upgrade first, with and without weather. Run it after changing the numbers
// in js/features/career/config.js or hangar-config.js; tests/unit/career-balance.test.js checks the same targets on
// a made-up coast with the real cabin density.
//   node tools/measure-economy.mjs            (a few seconds: the cabin search is most of it)
import { loadTerrain } from '../tests/unit/helpers/load-terrain.js';
import { mixedConditions, playMany } from '../tests/unit/helpers/work-economy.js';
import { LEVEL_BANDS } from '../js/features/wind/config.js';

const CHUNK_M = 1000;
const RADIUS_CHUNKS = 22;
const RUNS = 60;

function realDocks() {
  const { terrainHeight, createCabinSiteSearch } = loadTerrain();
  const search = createCabinSiteSearch(terrainHeight);
  const docks = [];
  for (let cz = -RADIUS_CHUNKS; cz <= RADIUS_CHUNKS; cz++) {
    for (let cx = -RADIUS_CHUNKS; cx <= RADIUS_CHUNKS; cx++) {
      const site = search.findSite(cx, cz, CHUNK_M);
      if (site) docks.push({ id: cx + ',' + cz, name: cx + ',' + cz, x: site.berthX, z: site.berthZ, headingDeg: (site.approachHeadingDeg + 180) % 360 });
    }
  }
  return docks;
}

function percent(share) {
  return (share * 100).toFixed(0) + ' %';
}

const docks = realDocks();
const within7 = docks.filter(dock => Math.hypot(dock.x, dock.z) <= 7000).length;
console.log(`${docks.length} cabins within ${RADIUS_CHUNKS} km of home, ${within7} within 7 km\n`);
console.log('level   card taken      radio  Sea Eagle (h)     all upgrades, then Sea Eagle   $/job   skill  special  weather  fuel  repairs');
for (const level of ['normal', 'easy']) {
  for (const choose of ['any', 'typical', 'bestPay']) {
    const direct = playMany({ docks, level, plan: 'radioThenSeaEagle', choose }, RUNS);
    const goal = playMany({ docks, level, plan: 'goalLine', choose }, RUNS);
    const s = direct.shares;
    console.log([
      level.padEnd(7), choose.padEnd(14), String(direct.boughtAt.radio).padStart(5),
      (String(direct.boughtAt.seaeagle) + ' (' + direct.hoursToSeaEagle.toFixed(1) + ')').padStart(11),
      String(goal.boughtAt.seaeagle).padStart(26), direct.perJobUsd.toFixed(0).padStart(7),
      percent(s.skillJobs).padStart(6), percent(s.specials).padStart(8), percent(s.weather).padStart(8), percent(s.fuel).padStart(5),
      percent(s.repairs).padStart(8),
    ].join(' '));
  }
}
const mixed = playMany({ docks, level: 'normal', plan: 'radioThenSeaEagle', choose: 'typical', conditions: mixedConditions(LEVEL_BANDS.real) }, RUNS);
console.log(`\nWind Real, Weather Changing, a day cycle (typical, Normal): Sea Eagle after ${mixed.boughtAt.seaeagle} jobs; `
  + `${percent(mixed.bonusCardShare)} of the cards have a bonus, on average +${percent(mixed.meanBonusShare)}; `
  + `bonuses are ${percent(mixed.shares.weather)} of the income`);
