// Weather and wind bonuses (PLAN 1.2, row WG) wired to the sim: the conditions a card is drawn in, looked up through
// the 'wind' and 'atmosphere' services (never an import) and kept with the journey, so a reload or a rewind shows
// the same bonus. Wiring only: what earns a bonus is outlook-model.js.
import { WEATHER_KEPT_CARDS, WEATHER_SURFACE_Y_M } from './config.js';
import { cardConditions, cleanConditions, keptConditions, keptKey, quietConditions } from './outlook-model.js';

const KT_PER_MPS = 1.944;
const DEG_TO_RAD = Math.PI / 180;
const WIND_OFF = 'off';
/**
 * The round the kept conditions are filed under. Cards are posted on played time (posting-model.js) and each card's
 * id is its own, so the conditions are kept by card (and where it goes: outlook-model.js keptKey) for as long as the
 * card is among the last WEATHER_KEPT_CARDS seen, whatever the player delivers: one round for good (an older save's
 * round, or its cards kept by id alone, start afresh once).
 */
const KEPT_ROUND = 0;

/**
 * work: the journey (work-model.js; its outlook is read live), save(): writes the journey, working():
 * the work task runs. Returns { forBoard() -> the board model's `outlook` input, flush() -> saves what forBoard kept
 * since the last flush, look(place) -> the conditions now }.
 */
export function createOutlook(sim, work, save, working) {
  let unsaved = false;
  const probe = { x: 0, y: WEATHER_SURFACE_Y_M, z: 0 };
  const air = { x: 0, y: 0, z: 0 };

  /** The wind over open water and at the place's berth (a dock's crosswind across its heading). */
  function windAt(place, out) {
    const wind = sim.service('wind');
    if (!wind || wind.level() === WIND_OFF) return out;
    const report = wind.report();
    out.windKt = report.speedKt;
    out.gustKt = report.gustKt;
    probe.x = place.x;
    probe.z = place.z;
    wind.sampleAt(probe, air);
    out.placeKt = Math.hypot(air.x, air.z) * KT_PER_MPS;
    if (Number.isFinite(place.headingDeg)) {
      const heading = place.headingDeg * DEG_TO_RAD;
      out.crossKt = Math.abs(air.x * Math.cos(heading) + air.z * Math.sin(heading)) * KT_PER_MPS;
    }
    return out;
  }

  /** The weather and the light. */
  function skyNow(out) {
    const atmosphere = sim.service('atmosphere');
    if (!atmosphere) return out;
    out.weather = atmosphere.weather();
    out.changing = atmosphere.weatherChanging();
    out.minutesToDark = atmosphere.minutesToDark();
    out.phase = atmosphere.phase();
    return out;
  }

  /** The conditions for a card going to `place` ({ x, z, headingDeg? }) right now. */
  function look(place) {
    return cleanConditions(skyNow(windAt(place, quietConditions())));
  }

  /**
   * The board model's `outlook`: a card's conditions are looked at the first time it is drawn while working, and
   * kept (and saved) while it is posted (the last WEATHER_KEPT_CARDS cards seen). Away from the work task (a board asked for through the service)
   * the kept ones are used and nothing new is kept.
   */
  function forBoard() {
    return (card, place) => {
      const key = keptKey(card);
      if (!working()) return keptConditions(work.outlook, KEPT_ROUND, key) || look(place);
      const kept = cardConditions(work.outlook, KEPT_ROUND, key, () => look(place), WEATHER_KEPT_CARDS);
      if (kept.added) unsaved = true;
      return kept.conditions;
    };
  }

  /** After a board is drawn: the conditions kept for new cards are saved (once for the whole board). */
  function flush() {
    if (!unsaved) return;
    unsaved = false;
    save();
  }

  return { forBoard, flush, look };
}
