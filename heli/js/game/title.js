// What flies behind the title and the briefing: our helicopter on patrol up the estuary at sundown. It is only a
// pose for the views and the camera, not a simulation.
import { place } from '../model/geo.js';
import { newHeli } from '../model/state.js';
import { game } from './state.js';

const HOUR = 19.55;
const SPEED_MS = 45, HEIGHT_M = 75;
const FROM = place(46.655, 31.935), TO = place(46.815, 31.925);     // up the Bug estuary, the city ahead
const pose = { heli: newHeli(), ents: [], shots: [], flares: [], hour: HOUR };
let along = 0;

export function titlePose(dt) {
  const heli = pose.heli;
  const dx = TO.x - FROM.x, dz = TO.z - FROM.z;
  const length = Math.hypot(dx, dz);
  along = (along + dt * SPEED_MS) % length;
  const t = along / length;
  heli.x = FROM.x + dx * t;
  heli.z = FROM.z + dz * t;
  heli.y = Math.max(0, game.map.heightAt(heli.x, heli.z)) + HEIGHT_M + Math.sin(game.time * 0.3) * 2;
  heli.agl = HEIGHT_M;
  heli.yaw = Math.atan2(dx, -dz) + Math.sin(game.time * 0.17) * 0.04;
  heli.roll = Math.sin(game.time * 0.23) * 0.05;
  heli.pitch = -0.07 + Math.sin(game.time * 0.31) * 0.012;
  heli.speed = SPEED_MS;
  heli.rotor = 1;
  heli.landed = false;
  return pose;
}
