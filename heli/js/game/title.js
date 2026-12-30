// The helicopter behind the title and briefing flies a track or circles the first base.
import { current } from '../model/region.js';
import { BASES } from '../model/places.js';
import { place } from '../model/geo.js';
import { newHeli } from '../model/state.js';
import { game } from './state.js';

const { title, firstBase } = current();
const track = title?.from?.length && title.to?.length;
const from = track ? place(...title.from) : BASES.find(base => base.id === firstBase);
const to = track ? place(...title.to) : null;
const { hour, speedMs, heightM } = track ? title : { hour: 19.55, speedMs: 20, heightM: 75 };
const RADIUS_M = 600;
const pose = { heli: newHeli(), ents: [], shots: [], flares: [], hour };
let along = 0;

export function titlePose(dt) {
  const heli = pose.heli;
  if (to) {
    const dx = to.x - from.x, dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    along = (along + dt * speedMs) % length;
    const t = along / length;
    heli.x = from.x + dx * t;
    heli.z = from.z + dz * t;
    heli.yaw = Math.atan2(dx, -dz) + Math.sin(game.time * 0.17) * 0.04;
  } else {
    along = (along + dt * speedMs / RADIUS_M) % (2 * Math.PI);
    heli.x = from.x - RADIUS_M * Math.cos(along);
    heli.z = from.z - RADIUS_M * Math.sin(along);
    heli.yaw = along;
  }
  heli.y = Math.max(0, game.map.heightAt(heli.x, heli.z)) + heightM + Math.sin(game.time * 0.3) * 2;
  heli.agl = heightM;
  heli.roll = Math.sin(game.time * 0.23) * 0.05;
  heli.pitch = -0.07 + Math.sin(game.time * 0.31) * 0.012;
  heli.speed = speedMs;
  heli.rotor = 1;
  heli.landed = false;
  return pose;
}
