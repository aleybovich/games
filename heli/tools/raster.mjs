// Faces to a picture by hand, without a graphics card: which face each pixel of a view shows, and whether from its front. For looking at models
// (draw-actors.mjs) and for the test that none shows its back. Pure.

const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
export function normalOf([p, q, r]) { const u = q.map((v, k) => v - p[k]), v = r.map((w, k) => w - p[k]); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; }
/** The middle of the faces' box and half its longest side: [middle, reach]. */
export function frame(faces) {
  const ends = [0, 1, 2].map(k => faces.reduce(([low, high], face) => face.points.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [low, high]), [Infinity, -Infinity]));
  return [ends.map(([a, b]) => (a + b) / 2), Math.max(...ends.map(([a, b]) => b - a)) / 2, ends];
}
/**
 * A square picture from straight afar: angle about y (radians, 0 from the front +z, a quarter turn from the left side +x), up above the ground.
 * Returns { face, front }: for each pixel the index of the face + 1 (0: nothing), and 1 where its front is seen, 0 where its back.
 */
export function view(faces, { size, angle, up, middle, scale }) {
  const right = [Math.cos(angle), 0, -Math.sin(angle)], toward = [Math.sin(angle) * Math.cos(up), Math.sin(up), Math.cos(angle) * Math.cos(up)];
  const over = [toward[1] * right[2] - toward[2] * right[1], toward[2] * right[0] - toward[0] * right[2], toward[0] * right[1] - toward[1] * right[0]];
  const depth = new Float32Array(size * size).fill(-1e9), face = new Uint16Array(size * size), front = new Uint8Array(size * size);
  faces.forEach(({ points }, index) => {
    const on = points.map(p => { const v = p.map((w, k) => w - middle[k]); return [size / 2 + dot(v, right) * scale, size / 2 - dot(v, over) * scale, dot(v, toward)]; });
    for (let i = 2; i < on.length; i++) {
      const [A, B, C] = [on[0], on[i - 1], on[i]], area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]), seen = area < 0;
      if (Math.abs(area) < 1e-6) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(A[1], B[1], C[1]))); y <= Math.min(size - 1, Math.max(A[1], B[1], C[1])); y++) for (let x = Math.max(0, Math.ceil(Math.min(A[0], B[0], C[0]))); x <= Math.min(size - 1, Math.max(A[0], B[0], C[0])); x++) {
        const s = ((x - A[0]) * (C[1] - A[1]) - (y - A[1]) * (C[0] - A[0])) / area, t = ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0])) / area;
        if (s < 0 || t < 0 || s + t > 1) continue;
        // (of two faces back to back the one that shows its front; the engine never draws the other)
        const d = A[2] + (B[2] - A[2]) * s + (C[2] - A[2]) * t + (seen ? 1e-3 : 0), at = y * size + x;
        if (d > depth[at]) { depth[at] = d; face[at] = index + 1; front[at] = seen ? 1 : 0; }
      }
    }
  });
  return { face, front };
}
