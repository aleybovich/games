// Time of day and weather (PLAN 1.4): the clock and the sun's path, clear / haze / overcast / fog,
// the three settings, the HUD clock and the 'atmosphere' service. Writes sim.env.sky and
// sim.env.fog, and only when something changed: with the default settings (Midday, Clear) the
// look is the core's own and nothing is written after start-up.
// Wiring only: the logic is in the *-model.js files, the DOM in hud-view.js.
import {
  CHANGING, CLOCK, DAY_LENGTH_OPTIONS, DEFAULT_DAY_LENGTH_MIN, DEFAULT_TIME, DEFAULT_WEATHER, FOG_VEIL_COLOR,
  LIGHT_LEVEL_MIN, MOON, OVERCAST_LOOK, PHASE, SKY_KEYS, STORE_KEY, STORE_VERSION, SUN, TIME_CYCLE, TIME_HOURS,
  TIME_OPTIONS, TRANSITION_S, VISIBILITY, WEATHER, WEATHER_CHANGING, WEATHER_NEWS, WEATHER_OPTIONS,
} from './config.js';
import { advanceHours, formatClock, minutesToDark, phaseOf, rateForDayLength, wrapHours } from './clock-model.js';
import { createSunPath } from './sun-model.js';
import { createLook, createSky, createSkyKeys, lookOfEnv, writeLook } from './sky-model.js';
import {
  applyWeather, createWeatherBlend, createWeatherRoller, resolveWeathers, seededRandom, visibilityM,
} from './weather-model.js';
import { createClockChip } from './hud-view.js';

const ROLL_SEED_SALT = 0x534b5921; // keeps the weather's random series apart from the task's own and the wind's

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  // The day the core starts with is the Midday / Clear look. Read here, not copied into config,
  // because its haze density depends on the graphics quality.
  const dayLook = lookOfEnv(sim.env);
  const path = createSunPath(dayLook.sunDir, SUN);
  const sky = createSky({
    path,
    keys: createSkyKeys(dayLook, path.sunHeight(SUN.noonH), SKY_KEYS),
    dayLook,
    moonBelowSunHeight: MOON.takesOverBelowSunHeight,
  });
  const weathers = resolveWeathers(WEATHER, dayLook);
  const blend = createWeatherBlend(weathers[DEFAULT_WEATHER]);
  const roller = createWeatherRoller(CHANGING);
  const shades = {
    overcast: OVERCAST_LOOK,
    veilColor: FOG_VEIL_COLOR,
    noonHorizonColor: dayLook.horizonColor,
    lightLevelMin: LIGHT_LEVEL_MIN,
    dayFogDensity: dayLook.fogDensity,
  };
  const phaseLimits = { dark: CLOCK.darkBelowSunHeight, horizon: PHASE.horizonBelow, lowSun: PHASE.lowSunBelow };
  const darkFromH = path.hourOfSunHeight(CLOCK.darkBelowSunHeight, true);
  const darkUntilH = path.hourOfSunHeight(CLOCK.darkBelowSunHeight, false);
  const look = createLook(); // what was last written to sim.env
  const chip = createClockChip(document);
  const state = {
    base: { hours: SUN.noonH, rate: 0, weather: DEFAULT_WEATHER }, // what the settings and set...() ask for
    over: null, // { hours, rate, weather, timeFixed } while a mission overrides
    shownWeather: DEFAULT_WEATHER, // the kind the blend is at or heading for
    phase: 'day',
    stale: true, // sim.env needs writing
    saveInS: CLOCK.saveEveryS,
    chipWidget: null,
  };

  /* ---- what is in force ---- */

  function clock() {
    return state.over || state.base;
  }

  function weather() {
    return (state.over && state.over.weather) || state.base.weather;
  }

  function sunHeight() {
    return path.sunHeight(clock().hours);
  }

  function phase() {
    return phaseOf(sunHeight(), clock().hours >= path.noonH, phaseLimits);
  }

  /* ---- sim.env ---- */

  function work() {
    sky.at(clock().hours, look);
    applyWeather(look, blend.current, shades);
    state.stale = false;
  }

  function show() {
    work();
    writeLook(look, sim.env);
  }

  // The default settings are the core's own day: at start-up there is then nothing to write,
  // and sim.env stays exactly as the core made it.
  function showAtStart() {
    const coreDay = state.base.hours === path.noonH && state.base.weather === DEFAULT_WEATHER;
    if (coreDay) work();
    else show();
  }

  function showIfStale() {
    if (state.stale) show();
  }

  /* ---- events ---- */

  function emitTime(reason) {
    showIfStale();
    state.phase = phase();
    sim.emit('time:changed', { hours: clock().hours, phase: state.phase, daylight: look.daylight, reason });
  }

  // the clock was put somewhere (a jump, not the passing of time)
  function timeWasSet(reason) {
    state.stale = true;
    placeChip();
    emitTime(reason);
    showClock();
  }

  // Blends to the weather in force if that is not where the blend is going already.
  function headForWeather(reason, seconds) {
    const kind = weather();
    if (kind === state.shownWeather) return;
    const previous = state.shownWeather;
    state.shownWeather = kind;
    blend.start(weathers[kind], seconds);
    show(); // at once, so a caller that asks right away (or a frozen test) gets the new sky
    sim.emit('weather:changed', { weather: kind, previous, reason, seconds });
  }

  /* ---- the clock ---- */

  function runClock(dt) {
    const running = clock();
    if (!(running.rate > 0)) return;
    const factor = sunHeight() < MOON.takesOverBelowSunHeight ? CLOCK.nightRateFactor : 1;
    running.hours = advanceHours(running.hours, dt, running.rate, factor);
    state.stale = true;
    state.saveInS -= dt;
    if (state.saveInS <= 0) save();
  }

  // only a cycle has a time worth keeping: the fixed choices are the setting itself
  function save() {
    state.saveInS = CLOCK.saveEveryS;
    if (timeSetting.get() === TIME_CYCLE) sim.store.set(STORE_KEY, { v: STORE_VERSION, hours: state.base.hours });
  }

  function savedHours() {
    const saved = sim.store.get(STORE_KEY, null);
    const usable = saved && saved.v === STORE_VERSION && Number.isFinite(saved.hours);
    return usable ? wrapHours(saved.hours) : CLOCK.cycleStartH;
  }

  /* ---- the HUD clock: there only while the clock runs ---- */

  function placeChip() {
    const wanted = clock().rate > 0;
    if (wanted === !!state.chipWidget) return;
    if (!wanted) state.chipWidget.remove();
    state.chipWidget = wanted ? sim.ui.addHudWidget({ id: 'clock', slot: 'top-center', element: chip.element }) : null;
  }

  function showClock() {
    if (state.chipWidget) chip.setText(formatClock(clock().hours, CLOCK.chipStepMin));
  }

  /* ---- settings ---- */

  // A fixed choice puts the clock there and stops it; Cycle lets it run on from where it stands.
  function applyTimeSetting() {
    const choice = timeSetting.get();
    const cycling = choice === TIME_CYCLE;
    if (!cycling) state.base.hours = TIME_HOURS[choice];
    state.base.rate = cycling ? rateForDayLength(daySetting.get()) : 0;
    daySetting.element.style.display = cycling ? '' : 'none'; // a day length means nothing without a cycle
  }

  function onTimeSetting() {
    applyTimeSetting();
    save();
    timeWasSet('setting');
  }

  function onDayLengthSetting() {
    applyTimeSetting();
    placeChip();
    showClock();
  }

  function rollWeather(rand) {
    state.base.weather = roller.start(rand);
  }

  function onWeatherSetting(choice) {
    if (choice === WEATHER_CHANGING) rollWeather(Math.random);
    else state.base.weather = choice;
    headForWeather('setting', TRANSITION_S.setting);
  }

  // Weather: Changing. Counts flying time and lets the next weather drift in.
  function driftWeather(dt) {
    if (weatherSetting.get() !== WEATHER_CHANGING) return;
    const next = roller.tick(dt);
    if (!next) return;
    state.base.weather = next;
    if (!state.over || !state.over.weather) sim.ui.toast(WEATHER_NEWS[next]);
    headForWeather('changing', TRANSITION_S.changing);
  }

  /* ---- the service ---- */

  function setTime(hours) {
    if (!Number.isFinite(hours)) return false;
    state.base.hours = wrapHours(hours);
    timeWasSet('set');
    return true;
  }

  function setRate(gameHoursPerRealHour) {
    if (!Number.isFinite(gameHoursPerRealHour)) return false;
    state.base.rate = Math.max(0, gameHoursPerRealHour);
    placeChip();
    showClock();
    return true;
  }

  function setWeather(kind, options) {
    if (!weathers[kind]) return false;
    const seconds = options && Number.isFinite(options.seconds) ? options.seconds : TRANSITION_S.service;
    state.base.weather = kind;
    headForWeather('set', seconds);
    return true;
  }

  function override(spec) {
    const wanted = spec || {};
    const timeFixed = Number.isFinite(wanted.time);
    const rateGiven = Number.isFinite(wanted.rate);
    state.over = {
      hours: timeFixed ? wrapHours(wanted.time) : clock().hours,
      // a look that was asked for stays put unless the mission wants its clock to run
      rate: rateGiven ? Math.max(0, wanted.rate) : timeFixed ? 0 : clock().rate,
      weather: weathers[wanted.weather] ? wanted.weather : null,
      timeFixed,
    };
    headForWeather('override', 0); // a mission starts in its weather; the start of a flight is a cut anyway
    timeWasSet('override');
    return true;
  }

  function clearOverride() {
    if (!state.over) return;
    if (!state.over.timeFixed) state.base.hours = state.over.hours; // the day went on meanwhile
    state.over = null;
    headForWeather('override', TRANSITION_S.service);
    timeWasSet('override');
  }

  function daylight() {
    showIfStale();
    return look.daylight;
  }

  function visibility() {
    showIfStale();
    return visibilityM(look.fogDensity, look.fogHeightFalloff, sim.plane.pos.y, VISIBILITY);
  }

  /* ---- events of the core ---- */

  function onFrame(dt) {
    if (dt > 0) {
      if (sim.mode() === 'fly') {
        runClock(dt); // the day stands still behind the menu, as the flight does
        driftWeather(dt);
      }
      if (blend.step(dt)) state.stale = true; // a choice made in the menu blends in behind it
    }
    if (!state.stale) return;
    show();
    if (phase() !== state.phase) emitTime('phase');
    showClock();
  }

  function onTaskStart(event) {
    if (event.continued || weatherSetting.get() !== WEATHER_CHANGING) return;
    rollWeather(Number.isFinite(event.seed) ? seededRandom(event.seed ^ ROLL_SEED_SALT) : Math.random);
    headForWeather('changing', 0);
  }

  function onTaskEnd() {
    clearOverride(); // an override belongs to the mission that set it
    save();
  }

  const timeSetting = sim.ui.addSetting({
    id: 'time',
    label: 'Time of day',
    options: TIME_OPTIONS,
    default: DEFAULT_TIME,
    onChange: onTimeSetting,
  });
  const daySetting = sim.ui.addSetting({
    id: 'daylength',
    label: 'Day length',
    options: DAY_LENGTH_OPTIONS,
    default: DEFAULT_DAY_LENGTH_MIN,
    onChange: onDayLengthSetting,
  });
  const weatherSetting = sim.ui.addSetting({
    id: 'weather',
    label: 'Weather',
    options: WEATHER_OPTIONS,
    default: DEFAULT_WEATHER,
    onChange: onWeatherSetting,
  });

  if (timeSetting.get() === TIME_CYCLE) state.base.hours = savedHours();
  applyTimeSetting();
  if (weatherSetting.get() !== WEATHER_CHANGING) state.base.weather = weatherSetting.get(); // Changing is rolled per flight
  state.shownWeather = state.base.weather;
  blend.start(weathers[state.base.weather], 0);
  showAtStart();
  state.phase = phase();
  placeChip();
  showClock();

  sim.on('frame', onFrame);
  sim.on('task:start', onTaskStart);
  sim.on('task:end', onTaskEnd);
  sim.on('menu:open', save);
  sim.addRewindState({
    create: () => ({ hours: 0 }),
    capture: slot => {
      slot.hours = clock().hours;
    },
    restore: slot => {
      clock().hours = slot.hours;
      state.stale = true;
    },
  });

  sim.provide('atmosphere', {
    /** Hours on the game clock, 0 (inclusive) .. 24. */
    time: () => clock().hours,
    /** Puts the clock at an hour (wrapped into 0..24). Behind an override until that is cleared. */
    setTime,
    /** Game hours per real hour of flying; 0 stops the clock. 24 is a day per hour. */
    rate: () => clock().rate,
    setRate,
    /** 'clear' | 'haze' | 'overcast' | 'fog': the weather in force, or the one coming in. */
    weather,
    /** Blends to a weather over options.seconds (default 20; 0 at once). False for an unknown kind. */
    setWeather,
    /** true while one weather is still blending into the next. */
    weatherChanging: () => blend.active(),
    /** 0 night .. 1 full day: what sim.env.sky.daylight says. */
    daylight,
    /** 'night' | 'dawn' | 'morning' | 'day' | 'golden' | 'dusk' */
    phase,
    /** Real minutes of flying until dark; 0 in the dark; Infinity while the clock stands by day. */
    minutesToDark: () => minutesToDark(clock().hours, clock().rate, darkFromH, darkUntilH),
    /** Metres one can see level at the aircraft's height. */
    visibility,
    /** { time, weather, rate }, each optional: fixes them until clearOverride() or the end of the task. */
    override,
    clearOverride,
    /** true while an override is in force. */
    overridden: () => !!state.over,
  });
}
