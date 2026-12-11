// The Waves setting (Easy / Real): drives sim.env.sea from the level, the wind and the
// sea of the day. Wiring only: the rules are in sea-model.js. Installed by index.js.
import { DEFAULT_WAVES_LEVEL, LEVEL_OFF, SEA, WAVES_OPTIONS } from './config.js';
import { easeSea, rollSeaWindKt, seaIsDriven, seaTarget, writeWindDirection } from './sea-model.js';

/**
 * installSea(sim, wind) -> { level, startFlight, settle }
 *   wind: { level(), report() } as the 'wind' service has them
 *   level()            'easy' | 'real'
 *   startFlight(rand)  rolls the sea of the day and puts the sea in its starting state
 *   settle()           puts the sea where the settings and the wind want it, at once
 *                      (for the start of a flight and for changes made in the menu)
 * While the wind is Off and Waves is Easy (the defaults) nothing is written to sim.env.sea.
 */
export function installSea(sim, wind) {
  const target = { swellScale: 1, chop: 1, whitecaps: 0, windDirX: 0, windDirZ: 0 };
  const state = {
    seaOfTheDayKt: 0, // Real without wind: the wind that would raise today's sea
    driven: false, // is the feature writing sim.env.sea at the moment
  };

  const setting = sim.ui.addSetting({
    id: 'waves',
    label: 'Waves',
    options: WAVES_OPTIONS,
    default: DEFAULT_WAVES_LEVEL,
    onChange: settle,
  });

  function level() {
    return setting.get();
  }

  function aim() {
    const report = wind.report();
    const raisedByKt = wind.level() === LEVEL_OFF ? state.seaOfTheDayKt : report.speedKt;
    seaTarget(level(), raisedByKt, target);
    writeWindDirection(report.fromDeg, report.speedKt, target);
  }

  function showWindDirection() {
    sim.env.sea.windDirX = target.windDirX;
    sim.env.sea.windDirZ = target.windDirZ;
  }

  function settle() {
    const driven = seaIsDriven(wind.level(), level());
    if (driven) {
      aim();
      Object.assign(sim.env.sea, target);
    } else if (state.driven) {
      Object.assign(sim.env.sea, SEA.original); // hand the sea back as the core made it
    }
    state.driven = driven;
  }

  function follow(dt) {
    if (!state.driven || sim.mode() !== 'fly') return;
    aim();
    easeSea(sim.env.sea, target, dt);
    showWindDirection();
  }

  function startFlight(rand) {
    state.seaOfTheDayKt = rollSeaWindKt(rand);
    settle();
  }

  settle();
  sim.on('frame', follow);
  return { level, startFlight, settle };
}
