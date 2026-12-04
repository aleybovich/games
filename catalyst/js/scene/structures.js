// Ball-and-stick layouts of every molecule kind, and the outline of each pocket shape.
// Pure data (no three.js), in molecule-local units; +z faces the camera.
// Stylised, not exact chemistry: the silhouette has to read at a glance.

export const ELEMENTS = {
  C: { color: 0x474e5a, r: 0.2 },
  O: { color: 0xff4747, r: 0.19 },
  H: { color: 0xeef2f6, r: 0.12 },
  P: { color: 0xff9a2a, r: 0.23 },
  N: { color: 0x4a74ff, r: 0.19 },
};

function ring(n, radius, elements, z = 0, turn = Math.PI / 2) {
  return elements.slice(0, n).map((el, i) => {
    const a = turn + (i / n) * Math.PI * 2;
    return [el, Math.cos(a) * radius, Math.sin(a) * radius, z];
  });
}

function ringBonds(start, n) {
  return Array.from({ length: n }, (_, i) => [start + i, start + ((i + 1) % n)]);
}

/** Adds a side atom sticking out radially from atom `i` (by `len`), bonded to it. */
function sprout(s, i, el, len = 0.34, dz = 0) {
  const [, x, y, z] = s.atoms[i];
  const d = Math.hypot(x, y) || 1;
  s.atoms.push([el, x + x / d * len, y + y / d * len, z + dz]);
  s.bonds.push([i, s.atoms.length - 1]);
  return s.atoms.length - 1;
}

function glucose() {
  const s = { atoms: ring(6, 0.46, ['O', 'C', 'C', 'C', 'C', 'C']), bonds: ringBonds(0, 6) };
  for (const i of [2, 3, 4]) sprout(s, i, 'O', 0.36, (i % 2 ? 0.12 : -0.12));
  const c6 = sprout(s, 5, 'C', 0.4, 0.1);
  sprout(s, c6, 'O', 0.32, 0);
  return s;
}

function ribose() {
  const s = { atoms: ring(5, 0.4, ['O', 'C', 'C', 'C', 'C']), bonds: ringBonds(0, 5) };
  for (const i of [2, 3]) sprout(s, i, 'O', 0.34, i % 2 ? 0.12 : -0.12);
  const c5 = sprout(s, 4, 'C', 0.4, 0.1);
  sprout(s, c5, 'O', 0.32);
  return s;
}

function peroxide() {
  return { atoms: [['O', -0.2, 0, 0], ['O', 0.2, 0, 0], ['H', -0.42, 0.22, 0.1], ['H', 0.42, -0.22, -0.1]], bonds: [[0, 1], [0, 2], [1, 3]] };
}

/** Three-armed: a centre carbon with three groups (pyruvate and lactate share it). */
function threeArm(tipEl) {
  const s = { atoms: [['C', 0, 0, 0]], bonds: [] };
  const arms = [[0, 0.42, 'C'], [-0.37, -0.22, 'C'], [0.37, -0.22, tipEl]];
  for (const [x, y, el] of arms) { s.atoms.push([el, x, y, 0]); s.bonds.push([0, s.atoms.length - 1]); }
  // the carboxyl end gets two oxygens, the methyl end stays bare
  sprout(s, 1, 'O', 0.32, 0.12); s.atoms[s.atoms.length - 1][1] -= 0.18;
  sprout(s, 1, 'O', 0.32, -0.12); s.atoms[s.atoms.length - 1][1] += 0.18;
  return s;
}

function atp() {
  // a small fused ring (adenine-ish) and a tail of three phosphates
  const s = { atoms: ring(5, 0.24, ['N', 'C', 'N', 'C', 'C'], 0, 0).map(a => [a[0], a[1] - 0.5, a[2] + 0.1, a[3]]), bonds: ringBonds(0, 5) };
  const base = s.atoms.length;
  for (let k = 0; k < 3; k++) s.atoms.push(['P', 0.05 + k * 0.34, -0.12 - k * 0.05, 0]);
  s.bonds.push([3, base], [base, base + 1], [base + 1, base + 2]);
  for (let k = 0; k < 3; k++) {
    s.atoms.push(['O', 0.05 + k * 0.34, 0.14 - k * 0.05, 0.1]);
    s.bonds.push([base + k, s.atoms.length - 1]);
  }
  return s;
}

function g6p() {
  const s = glucose();
  const o6 = s.atoms.length - 1;
  const p = sprout(s, o6, 'P', 0.36);
  sprout(s, p, 'O', 0.3, 0.15); sprout(s, p, 'O', 0.3, -0.15);
  return s;
}

const water = () => ({ atoms: [['O', 0, 0, 0], ['H', -0.24, -0.17, 0], ['H', 0.24, -0.17, 0]], bonds: [[0, 1], [0, 2]] });
const oxygen = () => ({ atoms: [['O', -0.17, 0, 0], ['O', 0.17, 0, 0]], bonds: [[0, 1]] });
const co2 = () => ({ atoms: [['O', -0.36, 0, 0], ['C', 0, 0, 0], ['O', 0.36, 0, 0]], bonds: [[0, 1], [1, 2]] });
const acetyl = () => ({ atoms: [['C', -0.2, 0, 0], ['C', 0.2, 0, 0], ['O', 0.4, 0.28, 0], ['H', -0.42, 0.2, 0.1]], bonds: [[0, 1], [1, 2], [0, 3]] });

export const STRUCTURES = {
  glucose: glucose(), ribose: ribose(), peroxide: peroxide(),
  pyruvate: threeArm('C'), lactate: threeArm('C'), atp: atp(),
  g6p: g6p(), water: water(), oxygen: oxygen(), co2: co2(), acetyl: acetyl(),
};

/** The outline of a pocket shape, as a closed (or open) polyline in the xy-plane. */
export function pocketOutline(shape) {
  const poly = (n, r, turn = Math.PI / 2) => Array.from({ length: n }, (_, i) => {
    const a = turn + (i / n) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  switch (shape) {
    case 'hex': return { points: poly(6, 0.62), closed: true };
    case 'pent': return { points: poly(5, 0.58), closed: true };
    case 'tri': return { points: poly(3, 0.62), closed: true };
    case 'pair': return { points: [[-0.55, 0.22], [0.55, 0.22], [0.55, -0.22], [-0.55, -0.22]], closed: true };
    default: return { points: poly(12, 0.4), closed: true };
  }
}
