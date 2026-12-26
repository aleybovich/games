// The line from the skiff's bow to the float's cleat: a rope drawn as one thin four-sided tube (Babylon's own, laid
// anew along its path) through the points line-model.js gives (it hangs with its slack, and flies across on an arc when
// it is thrown), in the world's own space.
import { createPaintMaterial } from './paint-view.js';

/** The rope is drawn this thick (m across): thicker than a real painter, so it reads from the cockpit camera. */
const ROPE_M = 0.06;
const ROPE_COLOR = 0xfff3c4;
const SIDES = 4;

/**
 * createLine(points, ropeColor) -> { object, set(line), hide(), dispose() }. set(line): draws the rope through `points`
 * places of the world, line[0 .. points*3) as x, y, z; hide(): there is no line. ropeColor: 0xRRGGBB (default the
 * skiff's pale painter).
 */
export function createLine(points, ropeColor = ROPE_COLOR) {
  const path = Array.from({ length: points }, (_, i) => new BABYLON.Vector3(0, i, 0));
  const rope = { path, radius: ROPE_M / 2, tessellation: SIDES, updatable: true };
  const object = BABYLON.CreateTube('rescue-line', rope, scene);
  object.material = createPaintMaterial({ color: lin(ropeColor), twoSided: true });
  object.onDisposeObservable.addOnce(() => object.material.dispose());
  object.receiveShadows = true;
  object.isPickable = false;
  object.setEnabled(false);
  rope.instance = object;

  function set(line) {
    for (let i = 0; i < points; i++) path[i].set(line[i * 3], line[i * 3 + 1], line[i * 3 + 2]);
    BABYLON.CreateTube(null, rope);
    object.setEnabled(true);
  }

  return { object, set, hide: () => object.setEnabled(false), dispose: () => removeNode(object) };
}
