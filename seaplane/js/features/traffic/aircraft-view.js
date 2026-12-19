// A traffic aircraft as drawn. Within RANGE.detailM of the player it is the full model, a copy of the player's own
// (sim.world.aircraftCopy: the same meshes and materials, its own paint and proportions, propeller, control
// surfaces, flaps and lights, and its own registration); farther out the light model of far-view.js with its lights
// (lights-view.js). Copies are pooled: a copy is made once and repainted (and re-lettered) for the next aircraft that
// comes close.

import { RANGE } from './config.js';
import { createFarModels } from './far-view.js';
import { addLights, createLightMaterials } from './lights-view.js';

const THREE = globalThis.THREE;
const POOL_MAX = 2;

/** options: { world: sim.world }. */
export function createAircraftViews(options) {
  const world = options.world;
  const far = createFarModels();
  const lightMaterials = createLightMaterials();
  const pool = [];
  let made = 0;

  function takeCopy(look, registration) {
    let copy = pool.pop();
    if (!copy) {
      if (made >= POOL_MAX) return null;
      copy = world.aircraftCopy(look, registration);
      made++;
    }
    copy.setLook(look);
    copy.setRegistration(registration);
    return copy;
  }

  function giveBack(copy) {
    if (copy.root.parent) copy.root.parent.remove(copy.root);
    pool.push(copy);
  }

  /** Makes the view of aircraft a ({ id, look, registration: { text, ink } }): a.view. */
  function add(a) {
    const root = new THREE.Group();
    root.name = 'traffic:aircraft';
    root.userData.entityId = a.id;
    const farMesh = far.make(a.look);
    root.add(farMesh);
    const lights = addLights(root, lightMaterials, a.look);
    world.add(root);
    a.view = { root, farMesh, lights, copy: null, near: false, lightClockS: a.lightPhaseS };
  }

  function remove(a) {
    const v = a.view;
    if (!v) return;
    if (v.copy) giveBack(v.copy);
    if (v.root.parent) v.root.parent.remove(v.root);
    a.view = null;
  }

  function setNear(a, near) {
    const v = a.view;
    if (near === v.near) return;
    if (near) {
      v.copy = takeCopy(a.look, a.registration);
      if (!v.copy) return;
      v.root.add(v.copy.root);
      v.near = true;
    } else {
      giveBack(v.copy);
      v.copy = null;
      v.near = false;
    }
    v.farMesh.visible = !v.near;
    v.lights.setShown(!v.near);
  }

  /**
   * Places and animates aircraft a: state (its flight state), controls (its smoothed stick), distanceM from the
   * player, dark 0 day .. 1 night, dt seconds since the last frame.
   */
  function update(a, state, controls, distanceM, dark, dt) {
    const v = a.view;
    v.root.position.copy(state.pos);
    v.root.quaternion.copy(state.q);
    const edge = RANGE.detailM + (v.near ? RANGE.detailHysteresisM : 0);
    setNear(a, distanceM < edge);
    v.lightClockS += dt;
    v.root.visible = distanceM < RANGE.drawM;
    if (v.near) v.copy.animate(state, controls, v.lightClockS, dt);
    else v.lights.update(v.lightClockS, distanceM, dark);
  }

  /** Stand-ins drawn once while loading, so no shader is compiled when the first aircraft comes into view. */
  function warmUpObjects() {
    const mesh = far.make({ span: 1, length: 1, paint: { body: 0xffffff, accent: 0, trim: 0, nose: 0 } });
    const sprites = Object.values(lightMaterials).map(m => new THREE.Sprite(m));
    return [mesh, ...sprites];
  }

  /** How many full copies exist (tests). */
  function copies() {
    return made;
  }

  return { add, remove, update, warmUpObjects, copies };
}
