// A QR code drawn on a canvas: black on white with its quiet zone, every module a whole number of device pixels
// (ARCHITECTURE 4.27).
import { FRAME } from './config.js';
import { codeRaster } from './layout-model.js';

const WHITE = '#ffffff';
const BLACK = '#000000';

/** The code of `text`: { modules (a side), isDark(row, column) }. makeQr is the qrcode-generator library. */
export function makeCode(makeQr, text) {
  const qr = makeQr(0, FRAME.QR_LEVEL);
  qr.addData(text, 'Alphanumeric');
  qr.make();
  return { modules: qr.getModuleCount(), isDark: (row, column) => qr.isDark(row, column) };
}

/** Draws the code in a square of `sidePx` CSS pixels (a little less: whole device pixels a module). */
export function drawCode(canvas, code, sidePx, pixelRatio) {
  const raster = codeRaster(code.modules, sidePx, pixelRatio);
  if (canvas.width !== raster.canvasPx) {
    canvas.width = raster.canvasPx;
    canvas.height = raster.canvasPx;
    canvas.style.width = raster.cssPx + 'px';
    canvas.style.height = raster.cssPx + 'px';
  }
  canvas.dataset.modules = String(code.modules);
  const g = canvas.getContext('2d');
  g.fillStyle = WHITE;
  g.fillRect(0, 0, raster.canvasPx, raster.canvasPx);
  g.fillStyle = BLACK;
  const edge = FRAME.QUIET_MODULES * raster.modulePx;
  for (let row = 0; row < code.modules; row++) {
    for (let column = 0; column < code.modules; column++) {
      if (code.isDark(row, column)) g.fillRect(edge + column * raster.modulePx, edge + row * raster.modulePx, raster.modulePx, raster.modulePx);
    }
  }
}
