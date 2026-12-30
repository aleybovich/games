// The made-up region for the checks: 64 by 32 kilometres of flat land with a river, held in the west by us and in the
// east by them. tools/make-test-region.mjs paints its pictures from what stands here. World metres, +x east, +z south.
export const LAND = {
  box: { lon0: 20, lon1: 20.8676, lat0: 48.3561, lat1: 48.6439 },
  gridW: 512, gridH: 256, worldWM: 64000, worldHM: 32000,
  river: { x: -14000, halfWidthM: 260, levelM: 2 },
  lowM: 8, highM: 15, terraceX: -4000,               // the west lies lower than the east, with a gentle slope between
  frontX: 0,                                         // east of it they hold the ground
  woods: [[-26000, 9000, 3000, 2000], [6000, 9000, 2500, 1800], [23000, -10000, 3000, 2500]],         // middle x, z and half sides
  built: [[-20000, -4000, 2200, 1700], [-7500, 6500, 700, 600], [9000, -6500, 600, 500]],
  // the road from the west edge over the bridge to their dump and their sites, and a railway
  roads: [[[-31900, 0], [-18000, 0], [-14000, 0], [-10000, 0], [0, 0], [12000, 0], [22000, 0]], [[16000, 0], [16000, -7000]], [[20000, 0], [20000, 6000]]],
  rails: [[[-31900, -2500], [-20000, -2500], [-20000, -12000]]],
};
const { box, worldWM, worldHM } = LAND;
const five = degrees => Math.round(degrees * 1e5) / 1e5;
/** World metres as [lat, lon], the way a region's places are written. */
export const latLon = (x, z) => [five((box.lat0 + box.lat1) / 2 - z / worldHM * (box.lat1 - box.lat0)), five((box.lon0 + box.lon1) / 2 + x / worldWM * (box.lon1 - box.lon0))];
