// Writes the objective panel only when what it shows has changed (PLAN rule 8: no per-frame
// DOM writes that change nothing), and points the target marker only when the target moves.
import { COMMON } from '../config.js';

function sameTarget(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function roundProgress(progress) {
  if (progress == null) return null;
  return Math.round(progress / COMMON.PROGRESS_STEP) * COMMON.PROGRESS_STEP;
}

/** createObjective(ctx) -> { show(title, text, progress), target(point | null, label) } */
export function createObjective(ctx) {
  const shown = { title: null, text: null, progress: undefined, target: undefined, label: '' };

  function show(title, text, progress) {
    const rounded = roundProgress(progress);
    if (title === shown.title && text === shown.text && rounded === shown.progress) return;
    shown.title = title;
    shown.text = text;
    shown.progress = rounded;
    ctx.objective(title, text, rounded);
  }

  /** point: { x, y, z } (y 0: on the water) or null; label: what the nav map calls it (optional). */
  function target(point, label) {
    const name = label || '';
    if (sameTarget(point, shown.target) && name === shown.label) return;
    shown.target = point ? { x: point.x, y: point.y || 0, z: point.z } : null;
    shown.label = name;
    ctx.target(shown.target, name);
  }

  return { show, target };
}
