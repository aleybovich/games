// Where our own air defence stands in the Kharkiv region: gun trucks and teams with interceptor drones on the ways the
// drones come in, a Gepard at each place they come for, two missile batteries, and stations that jam. Pure data.
//
// THIS IS A GAME, NOT A MAP OF THE WAR. Every post is made up. A program looked for level, dry, open ground clear of houses and
// roads near the places the game defends and on the ways between them and the border. No report, map or list of real
// positions, of either side, was looked for or used.
//
// tools/check-places-kharkiv.mjs checks them on the baked map: run it after moving anything.

/** kind: 'truck' 'gepard' 'battery' 'team' 'jammer'. x, z: metres on the region's map; headingDeg: the way its front faces. */
export const GUARDS = [
  { id: 'truck-kharkiv-north', kind: 'truck', name: 'North road gunners', x: -32857, z: 9561, headingDeg: 10 },
  { id: 'truck-derhachi', kind: 'truck', name: 'Derhachi gunners', x: -47292, z: 3452, headingDeg: 0 },
  { id: 'truck-rohan', kind: 'truck', name: 'Rohan gunners', x: -14309, z: 27485, headingDeg: 30 },
  { id: 'truck-saltiv', kind: 'truck', name: 'Saltiv gunners', x: 1376, z: 13846, headingDeg: 20 },
  { id: 'truck-valky', kind: 'truck', name: 'Valky gunners', x: -72196, z: 29520, headingDeg: 20 },
  { id: 'truck-bohodukhiv', kind: 'truck', name: 'Bohodukhiv gunners', x: -80051, z: -2379, headingDeg: 10 },
  { id: 'truck-chuhuiv', kind: 'truck', name: 'Chuhuiv gunners', x: 3215, z: 33944, headingDeg: 30 },
  { id: 'truck-shevchenkove', kind: 'truck', name: 'Shevchenkove gunners', x: 35135, z: 50886, headingDeg: 60 },
  { id: 'gepard-fifth-plant', kind: 'gepard', name: 'Fifth plant Gepard', x: -45590, z: 21977, headingDeg: 10 },
  { id: 'gepard-third-plant', kind: 'gepard', name: 'Third plant Gepard', x: -28655, z: 26606, headingDeg: 30 },
  { id: 'gepard-osnova', kind: 'gepard', name: 'Osnova Gepard', x: -31746, z: 29203, headingDeg: 20 },
  { id: 'gepard-tractor', kind: 'gepard', name: 'Tractor works Gepard', x: -19013, z: 25768, headingDeg: 40 },
  { id: 'gepard-zmiiv', kind: 'gepard', name: 'Zmiiv plant Gepard', x: -14209, z: 63970, headingDeg: 20 },
  { id: 'gepard-eskhar', kind: 'gepard', name: 'Eskhar Gepard', x: -5504, z: 41587, headingDeg: 30 },
  { id: 'gepard-bohodukhiv', kind: 'gepard', name: 'Bohodukhiv Gepard', x: -87644, z: 2979, headingDeg: 10 },
  { id: 'battery-kharkiv', kind: 'battery', name: 'Kharkiv missile battery', x: -36598, z: 33255, headingDeg: 20 },
  { id: 'battery-chuhuiv', kind: 'battery', name: 'Chuhuiv missile battery', x: -50, z: 46083, headingDeg: 40 },
  { id: 'jammer-kharkiv', kind: 'jammer', name: 'Kharkiv jammer', x: -23315, z: 14446, headingDeg: 20 },
  { id: 'jammer-fifth-plant', kind: 'jammer', name: 'Fifth plant jammer', x: -47442, z: 21115, headingDeg: 10 },
  { id: 'jammer-zmiiv', kind: 'jammer', name: 'Zmiiv plant jammer', x: -14259, z: 61696, headingDeg: 20 },
  { id: 'team-lyptsi', kind: 'team', name: 'Lyptsi drone team', x: -22415, z: 5102, headingDeg: 10 },
  { id: 'team-pechenihy', kind: 'team', name: 'Pechenihy drone team', x: 15759, z: 31197, headingDeg: 20 },
  { id: 'team-zolochiv', kind: 'team', name: 'Zolochiv drone team', x: -58462, z: 856, headingDeg: 0 },
  { id: 'team-burluk', kind: 'team', name: 'Burluk drone team', x: 35598, z: 25412, headingDeg: 50 },
  { id: 'team-balakliia', kind: 'team', name: 'Balakliia road drone team', x: 17774, z: 61646, headingDeg: 50 },
];
