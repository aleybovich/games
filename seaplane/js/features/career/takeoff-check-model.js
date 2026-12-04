// The plan screen's take-off check (PLAN 1.2, Plan screen): the run the aircraft service estimates at the
// planned mass, flaps 15 and the forecast headwind along the site's water, against that water. Pure: the
// estimate is passed in (aircraft.estimateRun). Advice only, never a block.
import {
  KT_TO_MPS,
  PLAN_FLAP_DEG,
  PLAN_FLAP_NOTCH,
  PLAN_MARGIN_MARGINAL,
  PLAN_MARGIN_OK,
  WATER_MIN_M,
} from './config.js';

const DEG_TO_RAD = Math.PI / 180;
/** Full power for the plan, whatever the engine does now (a dry tank on the water reads 0). */
const PLAN_POWER = 1;

/**
 * The headwind (m/s) for a take-off along water that runs both ways on `waterHeadingDeg`, into the wind:
 * the low end of the forecast (`{ calm, fromDeg, minKt }` of the wind service) times the cosine of the
 * angle between the wind and the water. 0 when calm, unknown, or square across.
 */
export function plannedHeadwindMs(forecast, waterHeadingDeg) {
  if (!forecast || forecast.calm || !Number.isFinite(forecast.minKt) || !Number.isFinite(forecast.fromDeg)) return 0;
  if (!Number.isFinite(waterHeadingDeg)) return 0;
  const along = Math.abs(Math.cos((forecast.fromDeg - waterHeadingDeg) * DEG_TO_RAD));
  return Math.max(0, forecast.minKt) * KT_TO_MPS * along;
}

/** 'ok' | 'marginal' | 'short': water against the run (an unknown or endless run is short). */
export function takeoffVerdict(runM, waterM) {
  if (!Number.isFinite(runM) || !(runM > 0)) return 'short';
  if (waterM >= runM * PLAN_MARGIN_OK) return 'ok';
  if (waterM >= runM * PLAN_MARGIN_MARGINAL) return 'marginal';
  return 'short';
}

/**
 * The check at one site. site: { massKg, waterM, waterHeadingDeg } (waterM missing: the least any cabin has),
 * forecast: the wind service's, estimateRun(facts) -> metres. -> { runM, waterM, headwindMs, flapDeg, verdict }.
 */
export function takeoffCheck(site, forecast, estimateRun) {
  const waterM = Number.isFinite(site.waterM) ? site.waterM : WATER_MIN_M;
  const headwindMs = plannedHeadwindMs(forecast, site.waterHeadingDeg);
  const runM = estimateRun({ massKg: site.massKg, flapNotch: PLAN_FLAP_NOTCH, headwindMs, powerScale: PLAN_POWER });
  return { runM, waterM, headwindMs, flapDeg: PLAN_FLAP_DEG, verdict: takeoffVerdict(runM, waterM) };
}
