// Flying into the port by hand: the guidance beam forgives a sloppy line, and the cue on the HUD never lies.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
before(async () => { game = await launchGame({ size: 'desktop' }); await game.newCareer(); await game.launch(); await game.advance(3); });
after(async () => { if (game) await game.close(); });

/** Starts 700 m in front of the port, `off` metres from its axis, heading `yaw` degrees off straight in, at `speed`. */
const approach = (off, yaw, speed) => game.eval(([off, yaw, speed]) => {
  const { game } = Starward; const p = game.player, st = game.world.station;
  game.mode = 'flight'; document.getElementById('station').hidden = true;
  game.S.hull = 100; game.S.shield = 100; game.spawnTimer = 1e9; game.autopilot = false; game.cruise = false;
  for (const ship of game.npcs.slice()) Starward.npc.removeShip(ship);
  const across = new THREE.Vector3().crossVectors(st.axis, new THREE.Vector3(0, 1, 0)).normalize();
  p.obj.position.copy(st.pos).addScaledVector(st.axis, 700).addScaledVector(across, off);
  p.obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(p.obj.position, p.obj.position.clone().addScaledVector(st.axis, -700), new THREE.Vector3(0, 1, 0)));
  p.obj.rotateY(yaw * Math.PI / 180);
  p.speed = speed; p.throttle = speed / 300; p.grace = 0; p.rot.set(0, 0, 0);
  for (let i = 0; i < 30 * 14 && game.mode === 'flight'; i++) Starward.step(1 / 30);
  return { mode: game.mode, hull: game.S.hull };
}, [off, yaw, speed]);

for (const [off, yaw, speed, what] of [
  [0, 0, 120, 'straight down the middle'],
  [66, 0, 120, 'just outside the lip, where the cue used to say clear'],
  [100, 0, 150, 'a hundred metres off line'],
  [0, 0, 290, 'much too fast, straight in'],
  [60, 4, 250, 'fast, off line and a little crooked'],
]) {
  test(`docks by hand: ${what}`, async () => {
    const result = await approach(off, yaw, speed);
    assert.equal(result.mode, 'docked');
    assert.equal(result.hull, 100, 'without a scratch');
  });
}

test('flying into the habitat ring is still a collision', async () => {
  const result = await approach(390, 0, 150);
  assert.equal(result.mode, 'flight');
  const messages = await game.eval(() => document.getElementById('log').textContent);
  assert.match(messages, /Collision with the habitat ring/);
  game.assertNoErrors();
});
