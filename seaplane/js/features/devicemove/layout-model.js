// How large the code of the export and the camera picture of the import are drawn in a window (ARCHITECTURE 4.27).
// Pure.
import { CODE, FRAME, VIEWFINDER } from './config.js';

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

/** Is the window wider than tall? The code then stands beside the words, else above them (css/devicemove.css agrees). */
export function isWide(width, height) {
  return width > height;
}

/** The side of the export's code in CSS pixels, for a window of width x height CSS pixels. */
export function codeSidePx(width, height) {
  const room = isWide(width, height)
    ? Math.min(height - CODE.ROW_CHROME_PX, width - CODE.TEXT_WIDTH_PX - CODE.ROW_SIDE_CHROME_PX)
    : Math.min(width - CODE.COLUMN_CHROME_PX, height - CODE.COLUMN_TEXT_PX);
  return Math.floor(clamp(room, CODE.MIN_SIDE_PX, CODE.MAX_SIDE_PX));
}

/** The side of the import's camera picture in CSS pixels. */
export function viewfinderSidePx(width, height) {
  const room = Math.min(width - CODE.COLUMN_CHROME_PX, height - VIEWFINDER.CHROME_PX);
  return Math.floor(clamp(room, VIEWFINDER.MIN_SIDE_PX, VIEWFINDER.MAX_SIDE_PX));
}

/**
 * How a code of `modules` modules a side is drawn in a square of `sidePx` CSS pixels at `pixelRatio` device pixels a
 * CSS pixel: every module a whole number of device pixels (a code scaled by a fraction blurs), with the quiet zone
 * around it. -> { modulePx (device pixels a module), canvasPx (device pixels a side), cssPx (CSS pixels a side) }.
 */
export function codeRaster(modules, sidePx, pixelRatio) {
  const ratio = pixelRatio > 0 ? pixelRatio : 1;
  const across = modules + 2 * FRAME.QUIET_MODULES;
  const modulePx = Math.max(1, Math.floor((sidePx * ratio) / across));
  return { modulePx, canvasPx: across * modulePx, cssPx: (across * modulePx) / ratio };
}

/** The choice of FRAME.SIZES with this id, or the default one. */
export function sizeChoice(id) {
  return FRAME.SIZES.find(size => size.id === id) || FRAME.SIZES.find(size => size.id === FRAME.SIZE_DEFAULT);
}

/** A speed of FRAME.SPEEDS, or the default one. */
export function speedChoice(fps) {
  return FRAME.SPEEDS.indexOf(fps) >= 0 ? fps : FRAME.SPEED_DEFAULT;
}
