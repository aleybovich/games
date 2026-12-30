// Where our own air defence stands in the endless world: gun trucks and teams with interceptor drones on the ways the
// drones come in, a Gepard at each place they come for, two missile batteries, and stations that jam (jam.js). Game design, not published fact. On
// level open ground, off the roads and clear of every house (tests/unit/guard.test.js looks). What they do is
// guard.js's. Pure.

/** kind: 'truck' 'gepard' 'battery' 'team' 'jammer'. x, z: metres on the map; headingDeg: the way its front faces. */
export const GUARDS = [
  { id: 'truck-kherson', kind: 'truck', name: 'Kherson gunners', x: 48164, z: -4449, headingDeg: 170 },
  { id: 'truck-bilozerka', kind: 'truck', name: 'Bilozerka gunners', x: 38000, z: 4000, headingDeg: 150 },
  { id: 'truck-stanislav', kind: 'truck', name: 'Stanislav gunners', x: 17000, z: 4000, headingDeg: 120 },
  { id: 'truck-kizomys', kind: 'truck', name: 'Kizomys gunners', x: 26000, z: 11000, headingDeg: 140 },
  { id: 'truck-mykolaiv', kind: 'truck', name: 'Mykolaiv gunners', x: 8000, z: -30000, headingDeg: 130 },
  { id: 'truck-posad', kind: 'truck', name: 'Posad-Pokrovske gunners', x: 26758, z: -19454, headingDeg: 135 },
  { id: 'truck-snihurivka', kind: 'truck', name: 'Snihurivka gunners', x: 68806, z: -46133, headingDeg: 150 },
  { id: 'truck-koblevo', kind: 'truck', name: 'Koblevo gunners', x: -52751, z: -3891, headingDeg: 120 },
  { id: 'truck-chornomorsk', kind: 'truck', name: 'Chornomorsk gunners', x: -97888, z: 35311, headingDeg: 90 },
  { id: 'truck-beryslav', kind: 'truck', name: 'Beryslav gunners', x: 103209, z: -26124, headingDeg: 190 },
  { id: 'gepard-mykolaiv', kind: 'gepard', name: 'Mykolaiv Gepard', x: 6116, z: -34145, headingDeg: 140 },
  { id: 'gepard-buh', kind: 'gepard', name: 'Southern Buh Gepard', x: 1134, z: -34911, headingDeg: 170 },
  { id: 'gepard-kherson', kind: 'gepard', name: 'Kherson Gepard', x: 48164, z: -4009, headingDeg: 160 },
  { id: 'gepard-plant', kind: 'gepard', name: 'Power plant Gepard', x: 46129, z: -3440, headingDeg: 150 },
  { id: 'gepard-ochakiv', kind: 'gepard', name: 'Ochakiv Gepard', x: -30126, z: 1951, headingDeg: 130 },
  { id: 'gepard-pivdennyi', kind: 'gepard', name: 'Pivdennyi Gepard', x: -69901, z: 1415, headingDeg: 120 },
  { id: 'gepard-odesa', kind: 'gepard', name: 'Odesa Gepard', x: -96029, z: 10973, headingDeg: 110 },
  { id: 'gepard-chornomorsk', kind: 'gepard', name: 'Chornomorsk Gepard', x: -101103, z: 31779, headingDeg: 100 },
  { id: 'battery-mykolaiv', kind: 'battery', name: 'Mykolaiv missile battery', x: 12997, z: -30570, headingDeg: 150 },
  { id: 'battery-odesa', kind: 'battery', name: 'Odesa missile battery', x: -90298, z: 7789, headingDeg: 120 },
  { id: 'jammer-kherson', kind: 'jammer', name: 'Kherson jammer', x: 44342, z: -5558, headingDeg: 150 },
  { id: 'jammer-mykolaiv', kind: 'jammer', name: 'Mykolaiv jammer', x: 6281, z: -31000, headingDeg: 140 },
  { id: 'jammer-odesa', kind: 'jammer', name: 'Odesa jammer', x: -95379, z: 12250, headingDeg: 110 },
  { id: 'jammer-ochakiv', kind: 'jammer', name: 'Ochakiv jammer', x: -30499, z: -1200, headingDeg: 140 },
  { id: 'team-kherson', kind: 'team', name: 'Kherson drone team', x: 35932, z: -10561, headingDeg: 150 },
  { id: 'team-plant', kind: 'team', name: 'Power plant drone team', x: 46336, z: -4107, headingDeg: 150 },
  { id: 'team-dnipro', kind: 'team', name: 'Dnipro mouth drone team', x: 22935, z: -1667, headingDeg: 140 },
  { id: 'team-ochakiv', kind: 'team', name: 'Ochakiv drone team', x: -14000, z: -350, headingDeg: 150 },
  { id: 'team-inhul', kind: 'team', name: 'Inhulets drone team', x: 42048, z: -30570, headingDeg: 140 },
  { id: 'team-tuzly', kind: 'team', name: 'Tuzly drone team', x: -61699, z: -10178, headingDeg: 130 },
];
