// Does a place planned for the traffic (spawn-model.js: an arrival's water, a departure's water and climb-out) fit the
// aircraft type picked to fly it (docs/ARCHITECTURE.md 4.26, "Per type")? The plan is made with the Beaver's numbers
// before the look is picked (so that the traffic's random series is what it was before types); a type that wants more
// water flies it only where there is as much. Pure.
import { namedLook } from './livery-model.js';
import { climbOutClear, waterRunM } from './spawn-model.js';
import { DEFAULT_TYPE, typeConfig, typeId } from './type-config.js';

/** Does `plan` (a pass, an arrival or a departure) fit the type with config `cfg`? */
export function planFitsType(plan, heightAt, cfg) {
  const r = plan.runway;
  if (plan.kind === 'arrive') return waterRunM(heightAt, r.x, r.z, r.headingDeg, cfg.PLACES) >= cfg.APPROACH.RUN_MIN_M;
  if (plan.kind === 'depart') {
    return waterRunM(heightAt, r.x, r.z, r.headingDeg, cfg.PLACES) >= cfg.DEPARTURE.RUN_MIN_M && climbOutClear(heightAt, r.x, r.z, r.headingDeg, cfg);
  }
  return true;
}

/**
 * The look to fly `plan` with: the one picked (livery-model.js's { type, livery, look }), or, where the plan does not
 * fit its type, the Beaver in the same livery (the type the plan was made for). Takes nothing from a random series.
 */
export function lookThatFits(look, plan, heightAt) {
  const type = typeId(look.look.model);
  if (type === DEFAULT_TYPE || planFitsType(plan, heightAt, typeConfig(type))) return look;
  return namedLook({ type: DEFAULT_TYPE, livery: look.livery });
}
