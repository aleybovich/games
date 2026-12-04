// Pointer input: hover, pick up, drag on a camera-facing plane, let go. Mouse and touch alike.
// The camera never orbits, so dragging never fights a camera control.
import * as THREE from 'three';

const HOLD_PLANE_Z = 0.9;   // matches the model's lift height

export function createInput(canvas, stage, game, molecules) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -HOLD_PLANE_Z);
  const hit = new THREE.Vector3();
  const ui = { hoverId: 0, preview: null, pointerType: 'mouse', screen: { x: 0, y: 0 } };
  let activePointer = null;

  function toNdc(e) {
    const r = canvas.getBoundingClientRect();
    ui.screen.x = e.clientX - r.left; ui.screen.y = e.clientY - r.top;
    ndc.set((ui.screen.x / r.width) * 2 - 1, -(ui.screen.y / r.height) * 2 + 1);
    stage.pointer.x = ndc.x; stage.pointer.y = ndc.y;
    raycaster.setFromCamera(ndc, stage.camera);
  }

  function pick() {
    const hits = raycaster.intersectObjects(molecules.hitTargets, false);
    for (const h of hits) {
      const m = game.byId(h.object.userData.id);
      if (game.isPickable(m)) return m.id;
    }
    return 0;
  }

  function dragTo() {
    if (raycaster.ray.intersectPlane(plane, hit)) game.moveHeld(hit.x, hit.y);
  }

  canvas.addEventListener('pointerdown', e => {
    if (activePointer !== null) return;
    ui.pointerType = e.pointerType;
    toNdc(e);
    const id = pick();
    if (id && game.hold(id)) {
      activePointer = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      ui.hoverId = id;
      dragTo();
      canvas.classList.add('dragging');
      e.preventDefault();
    }
  });

  canvas.addEventListener('pointermove', e => {
    ui.pointerType = e.pointerType;
    toNdc(e);
    if (activePointer === e.pointerId) {
      if (game.state.heldId) dragTo();
      return;
    }
    if (activePointer === null) {
      ui.hoverId = pick();
      canvas.classList.toggle('can-grab', !!ui.hoverId);
    }
  });

  const end = e => {
    if (activePointer !== e.pointerId) return;
    activePointer = null;
    if (game.state.heldId) game.release();
    canvas.classList.remove('dragging');
    if (e.pointerType !== 'mouse') ui.hoverId = 0;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  function update() {
    // the preview follows the held molecule, even after it snapped in (then it clears)
    ui.preview = game.state.heldId ? game.preview(game.state.heldId) : null;
    if (activePointer !== null && !game.state.heldId) canvas.classList.remove('dragging');
  }

  return { ui, update };
}
