// A floating marker over something the pilot should fly to or past: a glowing pin with a thin
// beam down to the ground, easy to pick out from a few kilometres. THREE only (global THREE).
// Markers go into the scene with sim.world.track(), so they vanish when the task ends.

const PIN_RADIUS_M = 16;
const PIN_HEIGHT_M = 36;
const PIN_SEGMENTS = 4;
const BEAM_RADIUS_M = 2.5;
const BEAM_SEGMENTS = 6;
const BEAM_OPACITY = 0.35;
const BOB_AMPLITUDE_M = 6;
const BOB_RATE_PER_S = 1.6;
const SPIN_RATE_PER_S = 0.9;
const LATER_SCALE = 0.7;

/** Marker colours by state (sRGB hex). */
export const MARKER_COLORS = Object.freeze({
  next: 0xffb23e,
  later: 0xe8eef2,
  done: 0x63e08a,
});

function linearColor(hex) {
  return new THREE.Color(hex).convertSRGBToLinear();
}

function pinMaterial(hex) {
  const color = linearColor(hex);
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8, roughness: 0.5 });
}

function beamMaterial(hex) {
  return new THREE.MeshBasicMaterial({ color: linearColor(hex), transparent: true, opacity: BEAM_OPACITY, depthWrite: false });
}

/**
 * createMarker(point, groundY) -> { object, setState('next' | 'later' | 'done' | 'hidden'), animate(timeS) }
 * point: { x, y, z } where the pin's tip floats; groundY: where the beam ends.
 */
export function createMarker(point, groundY) {
  const group = new THREE.Group();
  const materials = {};
  for (const state of Object.keys(MARKER_COLORS)) {
    materials[state] = { pin: pinMaterial(MARKER_COLORS[state]), beam: beamMaterial(MARKER_COLORS[state]) };
  }
  const pin = new THREE.Mesh(new THREE.ConeGeometry(PIN_RADIUS_M, PIN_HEIGHT_M, PIN_SEGMENTS), materials.later.pin);
  pin.rotation.x = Math.PI;
  pin.position.y = PIN_HEIGHT_M / 2;
  const beamHeight = Math.max(1, point.y - groundY);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(BEAM_RADIUS_M, BEAM_RADIUS_M, beamHeight, BEAM_SEGMENTS, 1, true), materials.later.beam);
  beam.position.y = -beamHeight / 2;
  group.add(pin, beam);
  group.position.set(point.x, point.y, point.z);
  let state = 'later';

  function setState(next) {
    if (next === state) return;
    state = next;
    group.visible = next !== 'hidden';
    if (!group.visible) return;
    pin.material = materials[next].pin;
    beam.material = materials[next].beam;
    pin.scale.setScalar(next === 'next' ? 1 : LATER_SCALE);
  }

  function animate(timeS) {
    if (state !== 'next') return;
    pin.position.y = PIN_HEIGHT_M / 2 + Math.sin(timeS * BOB_RATE_PER_S) * BOB_AMPLITUDE_M;
    pin.rotation.y = timeS * SPIN_RATE_PER_S;
  }

  return { object: group, setState, animate };
}
