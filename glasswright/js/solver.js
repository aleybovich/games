// Exact-cover search: do these pieces fill this frame? Used to grade levels and to give hints.
import { cellKey, centre, keyOf } from './tri.js';

/**
 * @param {Array<{u:number,v:number,t:number}>} frame  cells of the frame
 * @param {Array<{poses: Array<Array>, group?: string}>} pieces  each piece's allowed poses (normalised cell lists);
 *   pieces with the same `group` are interchangeable and are only tried once per spot
 */
export function makeSolver(frame, pieces) {
  // row by row, left to right: the first empty cell is then always on the edge of what is filled
  const order = frame.map(cell => ({ cell, at: centre(cell) }))
    .sort((a, b) => a.cell.v - b.cell.v || a.at[0] - b.at[0])
    .map(entry => entry.cell);
  const count = order.length;
  const indexOf = new Map(order.map((cell, i) => [keyOf(cell), i]));

  // covering[p][c]: every way piece p can lie in the frame so that it covers cell c
  const covering = pieces.map(piece => {
    const lists = Array.from({ length: count }, () => []);
    piece.poses.forEach((pose, poseIndex) => {
      const anchor = pose[0];
      for (const target of order) {
        if (target.t !== anchor.t) continue;
        const du = target.u - anchor.u;
        const dv = target.v - anchor.v;
        const covered = [];
        for (const cell of pose) {
          const index = indexOf.get(cellKey(cell.u + du, cell.v + dv, cell.t));
          if (index === undefined) break;
          covered.push(index);
        }
        if (covered.length !== pose.length) continue;
        const spot = { pose: poseIndex, du, dv, covered };
        for (const index of covered) lists[index].push(spot);
      }
    });
    return lists;
  });

  // earlier[p]: pieces before p that are interchangeable with it
  const earlier = pieces.map((piece, p) => {
    const same = [];
    if (piece.group === undefined) return same;
    for (let q = 0; q < p; q++) if (pieces[q].group === piece.group) same.push(q);
    return same;
  });

  /**
   * @param {{placed?: Array<null | {pose:number, du:number, dv:number}>}} state  where pieces already lie
   * @param {{limit?: number, budget?: number}} options  stop after `limit` answers or `budget` steps
   * @returns {{count: number, answer: null | Array<{pose:number, du:number, dv:number}>, finished: boolean}}
   *   `answer` holds a spot for every piece (the first answer found); `finished` is false when the budget ran out
   */
  function solve(state = {}, { limit = 1, budget = 200000 } = {}) {
    const filled = new Uint8Array(count);
    const used = pieces.map(() => false);
    const spots = pieces.map(() => null);
    const placed = state.placed || [];
    for (let p = 0; p < pieces.length; p++) {
      const at = placed[p];
      if (!at) continue;
      used[p] = true;
      spots[p] = { pose: at.pose, du: at.du, dv: at.dv };
      for (const cell of pieces[p].poses[at.pose]) {
        const index = indexOf.get(cellKey(cell.u + at.du, cell.v + at.dv, cell.t));
        if (index === undefined || filled[index]) return { count: 0, answer: null, finished: true };
        filled[index] = 1;
      }
    }
    let found = 0;
    let answer = null;
    let steps = 0;
    let finished = true;

    const search = from => {
      let cell = from;
      while (cell < count && filled[cell]) cell++;
      if (cell === count) {
        if (used.every(Boolean)) {
          found++;
          if (!answer) answer = spots.map(spot => ({ pose: spot.pose, du: spot.du, dv: spot.dv }));
        }
        return;
      }
      for (let p = 0; p < pieces.length; p++) {
        if (used[p] || earlier[p].some(q => !used[q])) continue;
        for (const spot of covering[p][cell]) {
          let free = true;
          for (const index of spot.covered) if (filled[index]) { free = false; break; }
          if (!free) continue;
          if (++steps > budget) { finished = false; return; }
          for (const index of spot.covered) filled[index] = 1;
          used[p] = true;
          spots[p] = spot;
          search(cell + 1);
          for (const index of spot.covered) filled[index] = 0;
          used[p] = false;
          spots[p] = null;
          if (found >= limit || !finished) return;
        }
      }
    };
    search(0);
    return { count: found, answer, finished };
  }

  return { solve, cells: order };
}
