// Windsocks in the world: puts them in the scene and keeps them turned into and filled by
// the wind where they stand. Wiring only: the look is windsock-view.js, the stance
// windsock-model.js, the lie of the cloth windsock-cloth-model.js. Installed by index.js.
import { WINDSOCK } from './config.js';
import { compassOfYaw, easeAngle, flutterRad, speedKtOf, yawDownwind } from './windsock-model.js';
import { createWindsockView } from './windsock-view.js';

const BOB_TILT_RAD = 0.05; // how far a floating sock rocks on the swell
const BOB_PITCH_PER_S = 1.3; // rad/s, the rates the core's buoys rock at
const BOB_ROLL_PER_S = 1.1;

/**
 * installWindsocks(sim, sampleWindAt) -> { add, setShown, list }
 *   sampleWindAt(pos, out)   air velocity in m/s at a point, as the 'wind' service's sampleAt
 *   add({ x, z, y })         a windsock at (x, z): on a pontoon riding the waves when y is left
 *                            out, on a post standing on the ground at height y otherwise.
 *                            -> { object, position, remove() }
 *   setShown(bool)           shows or hides all of them (hidden while the wind is off)
 *   list()                   the windsocks there are: [{ x, y, z, floating, shown, towardDeg, speedKt }]
 *                            (towardDeg: the compass direction the sock points to, speedKt: the wind it shows)
 */
export function installWindsocks(sim, sampleWindAt) {
  const socks = [];
  const air = { x: 0, y: 0, z: 0 };
  let shown = true;

  function lookUpWind(sock) {
    sampleWindAt(sock.mouth, air);
    sock.targetKt = speedKtOf(air.x, air.z);
    if (sock.targetKt > 0) sock.targetYaw = yawDownwind(air.x, air.z); // a limp sock keeps pointing where it last did
  }

  function rideTheWaves(sock) {
    const timeS = sim.plane.time;
    sock.view.object.position.y = sim.world.waveAt(sock.position.x, sock.position.z);
    sock.view.object.rotation.x = Math.sin(timeS * BOB_PITCH_PER_S + sock.position.x) * BOB_TILT_RAD;
    sock.view.object.rotation.z = Math.cos(timeS * BOB_ROLL_PER_S + sock.position.z) * BOB_TILT_RAD;
  }

  function updateSock(sock, dt) {
    sock.lookInS -= dt;
    if (sock.lookInS <= 0) {
      sock.lookInS = WINDSOCK.sampleEveryS;
      lookUpWind(sock);
    }
    const share = 1 - Math.exp(-dt / WINDSOCK.swingS);
    sock.yawRad = easeAngle(sock.yawRad, sock.targetYaw, share);
    sock.speedKt += (sock.targetKt - sock.speedKt) * share;
    sock.view.pose(sock.yawRad + flutterRad(sock.speedKt, sim.plane.time), sock.speedKt, sim.plane.time);
    if (sock.floating) rideTheWaves(sock);
  }

  function update(dt) {
    if (!shown) return;
    for (let i = 0; i < socks.length; i++) updateSock(socks[i], dt);
  }

  function remove(sock) {
    const index = socks.indexOf(sock);
    if (index < 0) return;
    socks.splice(index, 1);
    sim.world.scene.remove(sock.view.object);
  }

  function add(spec) {
    const floating = spec.y == null;
    const view = createWindsockView({ floating });
    const position = { x: spec.x, y: floating ? 0 : spec.y, z: spec.z };
    const mouth = { x: position.x, y: position.y + view.mouthHeightM, z: position.z }; // where the wind is looked up
    const sock = { view, floating, position, mouth, yawRad: 0, targetYaw: 0, speedKt: 0, targetKt: 0, lookInS: 0 };
    view.object.position.set(position.x, position.y, position.z);
    view.object.visible = shown;
    sim.world.add(view.object);
    socks.push(sock);
    return { object: view.object, position, remove: () => remove(sock) };
  }

  function setShown(value) {
    shown = !!value;
    for (const sock of socks) sock.view.object.visible = shown;
  }

  function describe(sock) {
    return {
      x: sock.position.x,
      y: sock.position.y,
      z: sock.position.z,
      floating: sock.floating,
      shown,
      towardDeg: compassOfYaw(sock.yawRad),
      speedKt: sock.speedKt,
    };
  }

  function list() {
    return socks.map(describe);
  }

  sim.world.warmUp(createWindsockView({ floating: true }).object); // compiles the sock's shaders while the game loads
  // on 'frame', not 'render': the socks then move with the simulation (also when it is fast-forwarded)
  sim.on('frame', update);
  return { add, setShown, list };
}
