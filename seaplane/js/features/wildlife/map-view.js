// Boats and ferries on the nav map (sim.map.addLayer): a small dot for a fishing boat, a short
// bar along its course for a ferry, and a faint dashed line for a ferry's crossing, as on a
// chart. Whales and birds are not charted.

/** Sizes in CSS pixels (multiplied by view.unit) and colours. */
const MARK = {
  boatRadiusPx: 2,
  ferryHalfLengthPx: 4.5,
  ferryHalfWidthPx: 1.8,
  outlinePx: 1,
  routeDashPx: [3, 4],
  fill: 'rgba(236,232,220,0.95)',
  outline: 'rgba(20,24,28,0.85)',
  route: 'rgba(236,232,220,0.35)',
};

/**
 * A layer drawing the given lists. lists: { boat: [...], ferry: [...] } as the world model keeps
 * them (read on every redraw, never copied).
 */
export function createMapLayer(lists) {
  const from = [0, 0];
  const to = [0, 0];
  const at = [0, 0];
  const dash = [0, 0];
  const solid = [];

  function drawRoute(g, view, ferry) {
    const route = ferry.route;
    view.project(route.ax, route.az, from);
    view.project(route.bx, route.bz, to);
    g.moveTo(from[0], from[1]);
    g.lineTo(to[0], to[1]);
  }

  function drawRoutes(g, view) {
    const ferries = lists.ferry;
    if (!ferries.length) return;
    g.strokeStyle = MARK.route;
    g.lineWidth = MARK.outlinePx * view.unit;
    dash[0] = MARK.routeDashPx[0] * view.unit;
    dash[1] = MARK.routeDashPx[1] * view.unit;
    g.setLineDash(dash);
    g.beginPath();
    for (let i = 0; i < ferries.length; i++) drawRoute(g, view, ferries[i]);
    g.stroke();
    g.setLineDash(solid);
  }

  function drawFerry(g, view, ferry) {
    view.project(ferry.x, ferry.z, at);
    if (!view.inside(at, 0)) return;
    const halfLength = MARK.ferryHalfLengthPx * view.unit;
    const halfWidth = MARK.ferryHalfWidthPx * view.unit;
    g.save();
    g.translate(at[0], at[1]);
    g.rotate(ferry.heading - view.headingRad);
    g.beginPath();
    g.rect(-halfWidth, -halfLength, 2 * halfWidth, 2 * halfLength);
    g.fill();
    g.stroke();
    g.restore();
  }

  function drawBoat(g, view, boat) {
    view.project(boat.x, boat.z, at);
    if (!view.inside(at, 0)) return;
    g.beginPath();
    g.arc(at[0], at[1], MARK.boatRadiusPx * view.unit, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }

  return function drawVessels(g, view) {
    drawRoutes(g, view);
    g.fillStyle = MARK.fill;
    g.strokeStyle = MARK.outline;
    g.lineWidth = MARK.outlinePx * view.unit;
    for (let i = 0; i < lists.ferry.length; i++) drawFerry(g, view, lists.ferry[i]);
    for (let i = 0; i < lists.boat.length; i++) drawBoat(g, view, lists.boat[i]);
  };
}
