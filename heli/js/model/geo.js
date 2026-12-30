// The map box and its grid: where latitude and longitude land in the game's metres. Pure.
// World axes: +x east, +y up, +z south (so north is -z), origin at the box centre.
import { current } from './region.js';

export const { box: BOX, gridW: GRID_W, gridH: GRID_H, worldWM: WORLD_W_M, worldHM: WORLD_H_M } = current();
export const CELL_X_M = WORLD_W_M / GRID_W;
export const CELL_Z_M = WORLD_H_M / GRID_H;
export const HALF_W_M = WORLD_W_M / 2;
export const HALF_H_M = WORLD_H_M / 2;

const LON_MID = (BOX.lon0 + BOX.lon1) / 2;
const LAT_MID = (BOX.lat0 + BOX.lat1) / 2;

export function lonToX(lon) {
  return (lon - LON_MID) / (BOX.lon1 - BOX.lon0) * WORLD_W_M;
}
export function latToZ(lat) {
  return -(lat - LAT_MID) / (BOX.lat1 - BOX.lat0) * WORLD_H_M;
}
export function xToLon(x) {
  return LON_MID + x / WORLD_W_M * (BOX.lon1 - BOX.lon0);
}
export function zToLat(z) {
  return LAT_MID - z / WORLD_H_M * (BOX.lat1 - BOX.lat0);
}
/** A place given as [lat, lon] to world { x, z }. */
export function place(lat, lon) {
  return { x: lonToX(lon), z: latToZ(lat) };
}
/** Compass heading in degrees (0 north, 90 east) of the direction (dx, dz). */
export function headingDeg(dx, dz) {
  const deg = Math.atan2(dx, -dz) * 180 / Math.PI;
  return (deg + 360) % 360;
}
export function inBox(x, z, marginM = 0) {
  return Math.abs(x) <= HALF_W_M - marginM && Math.abs(z) <= HALF_H_M - marginM;
}
