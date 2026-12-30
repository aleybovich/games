// The reservoir behind a dam, where the ground's grid is too coarse to stop at the wall: a level sheet of the ground's own
// water (terrain.js) over the place where the ground comes down behind it. Where it lies: model/mapdata.js, HELD_WATER.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { heldWaterMaterial } from './terrain.js';
import { HELD_WATER } from '../model/mapdata.js';

const ROUND = 24, OUT = 4;            // cells of a sheet along its ring and across it

/** Once, after the ground. A region without held water has none of this. */
export function initHeldWater() {
  for (const { x, z, levelM, innerM, outerM, headingDeg, halfDeg } of HELD_WATER) {
    // (counted from a whole metre, as the ground's rings are: terrain.js, vWave)
    const x0 = Math.round(x), z0 = Math.round(z), points = [], index = [];
    for (let i = 0; i <= ROUND; i++) for (let k = 0; k <= OUT; k++) {
      const turn = (headingDeg + halfDeg * (2 * i / ROUND - 1)) * Math.PI / 180, m = innerM + (outerM - innerM) * k / OUT;
      points.push(x - x0 + Math.sin(turn) * m, 0, z - z0 - Math.cos(turn) * m);
      if (i < ROUND && k < OUT) {
        const a = i * (OUT + 1) + k, b = a + OUT + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.setIndex(index);
    const material = heldWaterMaterial();
    material.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x0, levelM, z0);
    mesh.renderOrder = -1;            // before the ground: it hides what lies under it
    gfx.scene.add(mesh);
  }
}
