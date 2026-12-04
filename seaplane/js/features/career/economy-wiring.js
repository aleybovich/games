// The Work economy setting (PLAN 1.2, Difficulty options; rule 11) in the Settings tab. Wiring only:
// the levels and what they change are economy-model.js and config.js.
import {
  ECONOMY_DEFAULT,
  ECONOMY_LEVELS,
  ECONOMY_SETTING_ID,
  ECONOMY_SETTING_LABEL,
} from './config.js';
import { economyLevel, economyOf } from './economy-model.js';

/** -> { level(), label(), payFactor() }. onChange(level) runs when the pilot switches it. */
export function createEconomy(sim, onChange) {
  const options = Object.keys(ECONOMY_LEVELS).map(value => ({ value, label: ECONOMY_LEVELS[value].label }));
  const setting = sim.ui.addSetting({
    id: ECONOMY_SETTING_ID,
    label: ECONOMY_SETTING_LABEL,
    options,
    default: ECONOMY_DEFAULT,
    onChange: value => onChange && onChange(economyLevel(value)),
  });
  const level = () => economyLevel(setting.get());
  return {
    level,
    label: () => economyOf(level()).label,
    payFactor: () => economyOf(level()).payFactor,
  };
}
