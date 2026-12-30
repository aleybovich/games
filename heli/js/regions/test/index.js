// A small made-up front for the checks: that the game can hold more than one region. Players never see it (js/boot.js).
import * as places from './places.js';
import { LAND } from './land.js';

const { box, gridW, gridH, worldWM, worldHM } = LAND;
export const test = {
  id: 'test',
  label: 'Test range',
  firstBase: 'farp-mill',
  places,
  guards: [
    { id: 'truck-gate', kind: 'truck', name: 'Gate gunners', x: -5000, z: -1500, headingDeg: 90 },
    { id: 'gepard-bridge', kind: 'gepard', name: 'Bridge Gepard', x: -12800, z: -900, headingDeg: 90 },
    { id: 'jammer-west', kind: 'jammer', name: 'Westburg jammer', x: -16500, z: 2500, headingDeg: 90 },
    { id: 'team-mill', kind: 'team', name: 'Millbrook drone team', x: -9000, z: -7000, headingDeg: 90 },
  ],
  supplyRoads: {
    'north-ridge': [[23800, 500], [22000, 20], [16020, 20], [16020, -7000], [16400, -7750]],
    'south-ridge': [[23800, 500], [22000, 20], [20020, 20], [20020, 6000], [20400, 6750]],
  },
  box, gridW, gridH, worldWM, worldHM,
  pictures: { height: 'data/test/height.png', cover1: 'data/test/cover1.png', cover2: 'data/test/cover2.png', aux: 'data/test/aux.png' },
  lines: 'data/test/lines.json',
  towns: null,
};
