// The few things of the made-up region, enough of each kind for every rule of the endless front. Pure data.
import { latLon } from './land.js';

export const TOWNS = [
  { name: 'Westburg', size: 3, held: 'ua', at: latLon(-20000, -4000) },
  { name: 'Millbrook', size: 2, held: 'ua', at: latLon(-7500, 6500) },
  { name: 'Eastfield', size: 1, held: 'ru', at: latLon(9000, -6500) },
];
export const LANDMARKS = [];
export const ASSETS = [
  { id: 'west-port', name: 'Westburg port', kind: 'port', hp: 5, at: latLon(-15200, -3600) },
  { id: 'west-bridge', name: 'Westburg bridge', kind: 'bridge', hp: 4, at: latLon(-14000, 0) },
  { id: 'west-power', name: 'Westburg power plant', kind: 'power', hp: 4, at: latLon(-23500, -5500) },
];
export const BASES = [
  { id: 'west-field', name: 'Westburg airfield', kind: 'airbase', headingDeg: 90, at: latLon(-25000, 3000) },
  { id: 'farp-mill', name: 'FARP Millbrook', kind: 'farp', headingDeg: 100, at: latLon(-10500, 4200) },
  { id: 'point-gate', name: 'Rearm point Gate', kind: 'farp', headingDeg: 80, at: latLon(-6500, -5000) },
];
export const ENEMY_SITES = [];
const STORE = ['depot', 40, 430], IGLA = ['manpads', -560, -420], ZU = ['zu23', 320, -330];
export const LAUNCH_SITES = [
  { id: 'north-ridge', name: 'North ridge', km: 16, at: latLon(16500, -8000), units: [['launcher', -150, 0], ['launcher', 150, 40], STORE, IGLA, ZU], built: [['shed', -90, 190, 20], ['command', 70, 150, 75]] },
  { id: 'south-ridge', name: 'South ridge', km: 20, at: latLon(20500, 7000), units: [['launcher', -150, 0], ['launcher', 150, 40], STORE, IGLA, ZU, ['tor', -240, 300]], built: [['shed', 60, 180, 10], ['command', 150, 210, 300]] },
];
export const RADARS = [
  { id: 'ridge-radar', name: 'Ridge radar', km: 12, at: latLon(12000, 3000), covers: ['ridge-dump', 'north-ridge', 'south-ridge'], units: [['radar', 0, 0], ['manpads', -480, -420], ['zu23', 300, 260]] },
];
export const DUMPS = [
  { id: 'ridge-dump', name: 'Ridge dump', km: 24, at: latLon(24000, 700), feeds: ['north-ridge', 'south-ridge'], units: [['depot', 0, 0], ['depot', 170, 90], ['manpads', -520, -430], ['zu23', 330, -300]], built: [] },
];
export const BATTERIES = [
  { id: 'gate-guns', name: 'Gate battery', km: 5, at: latLon(5000, 4000), shells: 'farp-mill', units: [['artillery', -140, 0], ['artillery', 0, -30], ['artillery', 140, 10], ['manpads', -460, -330]] },
];
export const ENTRIES = { east: latLon(31000, -3000), southEast: latLon(31000, 13000) };
