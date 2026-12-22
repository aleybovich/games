// Coast Air on the nav map, the pure part (ARCHITECTURE 4.18.4): where the captains' name plates go, so that every
// name can be read. A plate stands beside its aircraft's mark; the plate of a captain moored at a dock stands a row
// lower, under the dock's own name, so that it reads as "at this dock"; plates that would cover each other (two
// captains at one dock, two aircraft close together) are stacked, one under the other, never printed over each other.
// Drawn by company-map-view.js.

function overlaps(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

function setBox(box, x0, y0, width, height) {
  box.x0 = x0;
  box.y0 = y0;
  box.x1 = x0 + width;
  box.y1 = y0 + height;
  return box;
}

function coversAny(box, boxes, count) {
  for (let i = 0; i < count; i++) if (overlaps(box, boxes[i])) return true;
  return false;
}

/** A box { x0, y0, x1, y1 } (canvas px) for placePlates to fill. */
export function createPlateBox() {
  return { x0: 0, y0: 0, x1: 0, y1: 0 };
}

/**
 * Fills boxes[i] with the place of the name plate of marks[i], for i < count, in that order (the first keeps its
 * place, a later one gives way). marks[i]: { x, y (the mark on the map), width, height (of its plate), moored (at a
 * dock: the plate goes a row lower) }, all in the same pixels as map: { width, height }. rule: { gap (from the mark
 * to the plate), rowGap (between two plates, one under the other), edge (kept free at the map's edge) }.
 * A plate goes right of its mark, or left of it where the right would leave the map; then down by whole rows while
 * it covers a plate placed before it (up, where down would leave the map).
 */
export function placePlates(marks, count, map, rule, boxes) {
  for (let i = 0; i < count; i++) {
    const mark = marks[i];
    const box = boxes[i];
    const row = mark.height + rule.gapRow;
    const right = mark.x + rule.gap + mark.width <= map.width - rule.edge;
    const x0 = right ? mark.x + rule.gap : mark.x - rule.gap - mark.width;
    const start = mark.y - mark.height / 2 + (mark.moored ? row : 0);
    setBox(box, x0, start, mark.width, mark.height);
    for (let n = 1; n <= count && coversAny(box, boxes, i); n++) setBox(box, x0, start + n * row, mark.width, mark.height);
    if (box.y1 <= map.height - rule.edge) continue;
    setBox(box, x0, start - row, mark.width, mark.height);
    for (let n = 2; n <= count + 1 && coversAny(box, boxes, i); n++) setBox(box, x0, start - n * row, mark.width, mark.height);
  }
  return boxes;
}
