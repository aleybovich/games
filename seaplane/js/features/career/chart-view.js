// The plan screen's mini chart (PLAN 1.2, Plan screen): land and water around the dock and the
// destination, the route, the range ring with the reserve band inside it, and the wind. North up.
// Canvas only; what to draw comes from plan-model.js (model.chart), the terrain from heightAt(x, z).
import { PLAN_CHART } from './config.js';

const FULL_CIRCLE = Math.PI * 2;
const METRES_PER_KM = 1000;
const DEG_TO_RAD = Math.PI / 180;
/** A ring bigger than this many chart widths is not drawn (the range text says it). */
const RING_MAX_SHARE = 1.5;
const ARROW_PX = 18;
const MARK_PX = 4;

/** heightAt(x, z) -> terrain height (negative: sea bed). Returns { element, draw(chart) }. */
export function createMiniChart(heightAt) {
  const element = document.createElement('canvas');
  element.className = 'wk-chart';
  const land = document.createElement('canvas');
  let landKey = '';
  let frame = null;

  /** Centre and scale: the dock and the destination with a margin, never closer in than minRadiusM. */
  function frameFor(chart) {
    const dest = chart.dest;
    const cx = dest ? (chart.dock.x + dest.x) / 2 : chart.dock.x;
    const cz = dest ? (chart.dock.z + dest.z) / 2 : chart.dock.z;
    const halfSpan = dest ? Math.hypot(dest.x - chart.dock.x, dest.z - chart.dock.z) / 2 : 0;
    const radiusM = Math.max(PLAN_CHART.minRadiusM, halfSpan / (1 - PLAN_CHART.marginShare));
    return { cx, cz, radiusM, key: [chart.dock.id, dest ? dest.id : '', Math.round(radiusM)].join('|') };
  }

  function toPx(x, z, size) {
    const k = size / (2 * frame.radiusM);
    return [size / 2 + (x - frame.cx) * k, size / 2 + (z - frame.cz) * k];
  }

  /** Land and water on a coarse grid, drawn once per dock, destination and scale. */
  function paintLand(size) {
    if (landKey === frame.key + '|' + size) return;
    landKey = frame.key + '|' + size;
    land.width = size;
    land.height = size;
    const g = land.getContext('2d');
    const n = PLAN_CHART.samples;
    const cell = size / n;
    g.fillStyle = PLAN_CHART.water;
    g.fillRect(0, 0, size, size);
    g.fillStyle = PLAN_CHART.land;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x = frame.cx + ((i + 0.5) / n * 2 - 1) * frame.radiusM;
        const z = frame.cz + ((j + 0.5) / n * 2 - 1) * frame.radiusM;
        if (heightAt(x, z) > 0) g.fillRect(Math.floor(i * cell), Math.floor(j * cell), Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  function ring(g, centre, radiusPx, color, width) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.arc(centre[0], centre[1], radiusPx, 0, FULL_CIRCLE);
    g.stroke();
  }

  /** The reserve as a band between the dry-tank range and the range to the reserve. */
  function drawRange(g, chart, centre, size, unit) {
    const k = size / (2 * frame.radiusM);
    const rangePx = chart.rangeKm * METRES_PER_KM * k;
    const dryPx = chart.dryRangeKm * METRES_PER_KM * k;
    if (!Number.isFinite(rangePx) || dryPx > size * RING_MAX_SHARE) return;
    if (dryPx > rangePx) ring(g, centre, (dryPx + rangePx) / 2, PLAN_CHART.reserve, Math.max(unit, dryPx - rangePx));
    ring(g, centre, Math.max(unit, rangePx), PLAN_CHART.ring, 1.5 * unit);
  }

  function drawRoute(g, chart, from, unit) {
    if (!chart.dest) return;
    const to = toPx(chart.dest.x, chart.dest.z, element.width);
    g.strokeStyle = PLAN_CHART.route;
    g.lineWidth = 2 * unit;
    g.beginPath();
    g.moveTo(from[0], from[1]);
    g.lineTo(to[0], to[1]);
    g.stroke();
    ring(g, to, MARK_PX * unit, PLAN_CHART.dest, 2 * unit);
  }

  function drawDock(g, at, unit) {
    g.fillStyle = PLAN_CHART.dock;
    g.fillRect(at[0] - MARK_PX * unit, at[1] - MARK_PX * unit, 2 * MARK_PX * unit, 2 * MARK_PX * unit);
  }

  function label(g, text, x, y, align, unit) {
    g.font = '600 ' + 12 * unit + 'px ' + PLAN_CHART.font;
    g.textAlign = align;
    g.textBaseline = 'top';
    g.lineWidth = 3 * unit;
    g.strokeStyle = PLAN_CHART.outline;
    g.strokeText(text, x, y);
    g.fillStyle = PLAN_CHART.text;
    g.fillText(text, x, y);
  }

  /** An arrow in the top-right corner pointing where the air goes, and the forecast under it. */
  function drawWind(g, chart, size, unit) {
    const f = chart.forecast;
    const cx = size - (ARROW_PX / 2 + 8) * unit;
    const cy = (ARROW_PX / 2 + 6) * unit;
    if (f && !f.calm && Number.isFinite(f.fromDeg)) {
      const to = (f.fromDeg + 180) * DEG_TO_RAD;
      const dx = Math.sin(to) * ARROW_PX / 2 * unit;
      const dy = -Math.cos(to) * ARROW_PX / 2 * unit;
      g.strokeStyle = PLAN_CHART.wind;
      g.lineWidth = 2 * unit;
      g.beginPath();
      g.moveTo(cx - dx, cy - dy);
      g.lineTo(cx + dx, cy + dy);
      g.lineTo(cx + dx * 0.4 - dy * 0.45, cy + dy * 0.4 + dx * 0.45);
      g.moveTo(cx + dx, cy + dy);
      g.lineTo(cx + dx * 0.4 + dy * 0.45, cy + dy * 0.4 - dx * 0.45);
      g.stroke();
    }
    label(g, chart.windText, size - 4 * unit, cy + (ARROW_PX / 2 + 2) * unit, 'right', unit);
  }

  /** Draws the chart of plan-model.js `chart` ({ dock, dest, rangeKm, dryRangeKm, forecast, windText, scaleText }). */
  function draw(chart) {
    const unit = window.devicePixelRatio || 1;
    const size = Math.round(PLAN_CHART.sizePx * unit);
    if (element.width !== size) {
      element.width = size;
      element.height = size;
    }
    frame = frameFor(chart);
    paintLand(size);
    const g = element.getContext('2d');
    g.drawImage(land, 0, 0);
    const dock = toPx(chart.dock.x, chart.dock.z, size);
    drawRange(g, chart, dock, size, unit);
    drawRoute(g, chart, dock, unit);
    drawDock(g, dock, unit);
    drawWind(g, chart, size, unit);
    label(g, (2 * frame.radiusM / METRES_PER_KM).toFixed(1) + ' km across', 4 * unit, size - 16 * unit, 'left', unit);
  }

  return { element, draw };
}
