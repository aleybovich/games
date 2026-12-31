// What the ground war's tests share: the regions it knows, a line looked over, a player who helps.
import { FRONT_IDS, lanesOf } from '../../js/model/ground/fronts.js';
import { hotLanes, newsOf, stepWar } from '../../js/model/ground/index.js';

export { FRONT_IDS, lanesOf };
export const sideOf = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const meet = (a, b, c, d) => sideOf(a, b, c) * sideOf(a, b, d) < 0 && sideOf(c, d, a) * sideOf(c, d, b) < 0;
/** The first two pieces of a line that cross each other, or null. */
export function crossingOf(line) {
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), z0 = Math.min(az, bz), z1 = Math.max(az, bz);
    for (let j = i + 2; j + 1 < line.length; j++) {
      const c = line[j], d = line[j + 1];
      if (Math.min(c[0], d[0]) > x1 || Math.max(c[0], d[0]) < x0 || Math.min(c[1], d[1]) > z1 || Math.max(c[1], d[1]) < z0) continue;
      if (meet(line[i], line[i + 1], c, d)) return [i, j];
    }
  }
  return null;
}
/** How far a point is from the edge of a region's map. */
export const fromEdge = (id, [x, z]) => { const { worldWM, worldHM } = lanesOf(id); return Math.min(worldWM / 2 - Math.abs(x), worldHM / 2 - Math.abs(z)); };
export const frontOf = (war, id) => war.fronts.find(one => one.id === id);
/** Goes on hour by hour; help(hour): what the player does in it. Returns the news of that region. */
export function goOn(war, id, hours, help = () => null) {
  const out = [];
  for (let h = 0; h < hours; h++) { stepWar(war, 1, id, help(h)); out.push(...newsOf(war).filter(one => one.regionId === id)); }
  return out;
}
/** A player who for eight hours of every day breaks up the enemy's attack that is nearest to being one. */
export const goodPlayer = (war, id) => hour => {
  if (hour % 24 < 10 || hour % 24 >= 18) return null;
  const hot = hotLanes(war, id).filter(one => one.side === 'them' && !one.crossing), target = hot.find(one => one.phase === 'attacking') || hot[0];
  if (!target) return null;
  const { x, z } = target;
  return { lorries: [{ x, z, n: 0.9 }], attacks: [{ x, z, n: 1.1 }], vehicles: [{ x, z, n: 0.5 }] };
};
export const villagesLost = news => news.reduce((sum, one) => sum + (one.type === 'villageLost' ? 1 : one.type === 'villageTaken' ? -1 : 0), 0);
