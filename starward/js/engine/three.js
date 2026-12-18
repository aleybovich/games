// three.js r128 is loaded by index.html as classic scripts (the same CDN files as the other games in the hub,
// so one offline copy serves all). Modules take it from here.
export const THREE = globalThis.THREE;

export const TAU = Math.PI * 2;
export const UP = THREE ? new THREE.Vector3(0, 1, 0) : null;
export const Z_AXIS = THREE ? new THREE.Vector3(0, 0, 1) : null;

// scratch objects: valid only until the next call that uses them
export const v1 = THREE ? new THREE.Vector3() : null;
export const v2 = THREE ? new THREE.Vector3() : null;
export const v3 = THREE ? new THREE.Vector3() : null;
export const v4 = THREE ? new THREE.Vector3() : null;
export const q1 = THREE ? new THREE.Quaternion() : null;
export const q2 = THREE ? new THREE.Quaternion() : null;
const lookMatrix = THREE ? new THREE.Matrix4() : null;

/** A random unit vector. */
export function randUnit(out) {
  const u = Math.random() * 2 - 1;
  const a = Math.random() * TAU;
  const s = Math.sqrt(1 - u * u);
  return out.set(Math.cos(a) * s, u, Math.sin(a) * s);
}

/** The direction an object with orientation `q` is facing (-z). */
export function forwardOf(q, out) {
  return out.set(0, 0, -1).applyQuaternion(q);
}

/** The orientation that looks from `from` toward `to`. */
export function lookQuat(from, to, up, out) {
  lookMatrix.lookAt(from, to, up);
  return out.setFromRotationMatrix(lookMatrix);
}

const segDir = THREE ? new THREE.Vector3() : null;
const segPoint = THREE ? new THREE.Vector3() : null;
/** True when the segment a-b passes within `radius` of `centre`. */
export function segmentHitsSphere(a, b, centre, radius) {
  segDir.subVectors(b, a);
  const lengthSq = segDir.lengthSq();
  let t = lengthSq > 0 ? segPoint.subVectors(centre, a).dot(segDir) / lengthSq : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  segPoint.copy(a).addScaledVector(segDir, t);
  return segPoint.distanceToSquared(centre) < radius * radius;
}

/** Frees the GPU memory of everything under `root`. Shared geometries and materials are marked `userData.shared`. */
export function disposeTree(root) {
  root.traverse(node => {
    if (node.geometry && !node.geometry.userData.shared) node.geometry.dispose();
    const materials = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
    for (const material of materials) if (!material.userData.shared) material.dispose();
  });
}
