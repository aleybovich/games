// Where our own air defence stands in the Donbas region: gun trucks and teams with interceptor drones on the ways the
// drones come in, a Gepard at the places they come for most, two missile batteries, and stations that jam. Pure data.
//
// THIS IS A GAME, NOT A MAP OF THE WAR. Every post is made up. A program looked for level, dry, open ground clear of houses and
// roads near the places the game defends and on the ways between them and the line. No report, map or list of real
// positions, of either side, was looked for or used.
//
// tools/check-places-donbas.mjs checks them on the baked map: run it after moving anything.

/** kind: 'truck' 'gepard' 'battery' 'team' 'jammer'. x, z: metres on the region's map; headingDeg: the way its front faces. */
export const GUARDS = [
  { id: 'truck-zaporizhzhia', kind: 'truck', name: 'Zaporizhzhia gunners', x: -89344, z: 55582, headingDeg: 150 },
  { id: 'truck-dnipro', kind: 'truck', name: 'Dnipro gunners', x: -94787, z: -6670, headingDeg: 130 },
  { id: 'truck-synelnykove', kind: 'truck', name: 'Synelnykove gunners', x: -68368, z: 2223, headingDeg: 130 },
  { id: 'truck-pavlohrad', kind: 'truck', name: 'Pavlohrad gunners', x: -37026, z: -20010, headingDeg: 130 },
  { id: 'truck-lozova', kind: 'truck', name: 'Lozova gunners', x: -7405, z: -57556, headingDeg: 140 },
  { id: 'truck-novomykolaivka', kind: 'truck', name: 'Novomykolaivka gunners', x: -54875, z: 34810, headingDeg: 140 },
  { id: 'truck-petropavlivka', kind: 'truck', name: 'Petropavlivka gunners', x: -2222, z: -13340, headingDeg: 130 },
  { id: 'truck-kramatorsk', kind: 'truck', name: 'Kramatorsk gunners', x: 66128, z: -45603, headingDeg: 140 },
  { id: 'gepard-dam', kind: 'gepard', name: 'Dam Gepard', x: -109379, z: 44594, headingDeg: 150 },
  { id: 'gepard-zaporizhstal', kind: 'gepard', name: 'Steelworks Gepard', x: -102423, z: 47134, headingDeg: 140 },
  { id: 'gepard-prydniprovska', kind: 'gepard', name: 'Prydniprovska Gepard', x: -104261, z: -13718, headingDeg: 130 },
  { id: 'gepard-dnipro-yard', kind: 'gepard', name: 'Dnipro yard Gepard', x: -104617, z: -22830, headingDeg: 130 },
  { id: 'gepard-synelnykove', kind: 'gepard', name: 'Synelnykove Gepard', x: -75278, z: -879, headingDeg: 130 },
  { id: 'gepard-kramatorsk', kind: 'gepard', name: 'Kramatorsk Gepard', x: 72424, z: -51382, headingDeg: 130 },
  { id: 'gepard-sloviansk', kind: 'gepard', name: 'Sloviansk Gepard', x: 88465, z: -63788, headingDeg: 110 },
  { id: 'battery-dnipro', kind: 'battery', name: 'Dnipro missile battery', x: -90997, z: -11609, headingDeg: 140 },
  { id: 'battery-kramatorsk', kind: 'battery', name: 'Kramatorsk missile battery', x: 57761, z: -51136, headingDeg: 130 },
  { id: 'jammer-dnipro', kind: 'jammer', name: 'Dnipro jammer', x: -99884, z: -15071, headingDeg: 130 },
  { id: 'jammer-zaporizhzhia', kind: 'jammer', name: 'Zaporizhzhia jammer', x: -97008, z: 44716, headingDeg: 150 },
  { id: 'jammer-kramatorsk', kind: 'jammer', name: 'Kramatorsk jammer', x: 75543, z: -54471, headingDeg: 130 },
  { id: 'team-omelnyk', kind: 'team', name: 'Omelnyk drone team', x: -48134, z: 64476, headingDeg: 160 },
  { id: 'team-pokrovske', kind: 'team', name: 'Pokrovske drone team', x: -26646, z: 35393, headingDeg: 140 },
  { id: 'team-mezhova', kind: 'team', name: 'Mezhova drone team', x: 18513, z: 0, headingDeg: 120 },
  { id: 'team-dobropillia', kind: 'team', name: 'Dobropillia drone team', x: 29621, z: -27791, headingDeg: 130 },
  { id: 'team-barvinkove', kind: 'team', name: 'Barvinkove drone team', x: 40729, z: -62252, headingDeg: 130 },
];
