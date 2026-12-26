// The governor of the picture: it reads the time every frame took while the game is flying and decides when the
// picture should get lighter or may get heavier, one level at a time (the levels are model/quality-levels.js; what
// a level does to the renderer is game/quality.js). Pure: numbers in, numbers out, nothing made per frame.
//
// The rule, in the order it is applied:
//   - Frames are judged a second at a time. The budget is 1/60 s, or the screen's own frame time where that is
//     longer. What is judged is how many frames came in the time that passed (their average length), which no
//     unevenness in the clock can change: a frame stamped 3 ms late makes the next one 3 ms short. A second HOLDS
//     when the average is within 5% of the budget (three frames dropped of sixty); it FAILS when it is 15% over;
//     between the two it is neither. On a screen faster than 60 Hz an average can hide
//     stutter, so the LONG frames are counted too, those of nearly two budgets or more: over 5% of them and the
//     second does not hold, over 15% and it fails.
//   - Two failing seconds running (one, when the average is 60% over) and the level goes down one, and the level
//     left is barred for 30 s, then 60, 120... up to 10 minutes each time it fails again.
//   - Ten seconds running that do not fail and still average over 1.05 budgets (57 frames a second: never quite
//     smooth) and the level goes down one as well, barred the same way: but not under the base level, which only
//     failing frames can take it below, and not on a capped screen.
//   - Stutter the picture does not cause (the game's own sums, another program, a hot chip) is not cured by a
//     lighter picture. So when two steps down running have brought no more frames a second (3% at least), and the
//     frames are not simply all late, the two levels are given back and the level is held for the rest of the
//     flight, unless the frames then get clearly worse than they were two levels down. A level stepped down to is
//     only remembered once it has shown itself the better for it.
//   - Eight holding seconds running and the next level up is tried, if it is not barred. The three seconds after
//     that are its trial: one of them not holding and it goes back down, barred as above. A level that has failed
//     twice in a flight is not tried again in that flight.
//   - After any change the next second is not counted. Nor are the first second and a half of a flight, the
//     frames after the page was away, or one hitch in a second (a tile loading, the garbage collector): the first
//     frame of over three budgets is set aside, and every further one counts in full.
//   - A screen that gives its frames at 30 a second (an iPhone saving power, a throttled frame) looks exactly like a
//     picture that is too heavy, and no lighter level would help. So before the first step down, when nearly every
//     frame is late, the governor asks for five frames with nothing drawn and times them: if they come no faster,
//     the limit is not the picture, that frame time becomes the budget and the level stays; while it is so, the
//     level does not go up either, because a capped screen says nothing about room to spare. A cap that comes on
//     a screen that had been holding 60 (a phone gone hot, power saving switched on) takes the level down two at
//     once, to lighten the load (never under the base level), and there it stays until the cap has gone.

export const GOVERNOR = {
  TARGET_MS: 1000 / 60,
  WINDOW_MS: 1000,                // frames are judged this much flying at a time
  MIN_FRAMES: 8,                  // and never fewer than this many
  HOLD_MEAN: 1.05, FAIL_MEAN: 1.15,         // the average frame, in budgets
  NEAR_REFRESH: 0.2,              // a refresh this share of itself short of the budget still counts as reaching it
  LONG: 1.9,                      // a frame is long from this many budgets (two refreshes at 60 Hz: 33 ms, and no
                                  // clock is so uneven as to make a 17 ms frame look like one)
  HOLD_LONG: 0.05, FAIL_LONG: 0.15,         // the share of long frames
  SLOW: 1.25,                     // a frame over this many budgets was not on time (only to tell a capped screen: LOCKED)
  BAD_MEAN: 1.6,                  // one second like this is enough to go down
  FAIL_WINDOWS: 2,
  FUTILE_STEPS: 2,                // steps down running that must have brought more frames a second,
  FUTILE_GAIN: 0.03,              // this share more at least (two neighbouring levels can be as little as 5% apart): else they are given back
  PIN_SLACK: 1.15,                // and the level held, while the average frame stays within this of what it was two levels down
  GREY_WINDOWS: 10,               // seconds running that average over HOLD_MEAN without failing, and the level goes down too
  UP_WINDOWS: 8,                  // holding seconds before the next level is tried
  UP_WINDOWS_ROOMY: 4,            // when a fast screen shows there is room (the average under ROOMY of the budget)
  ROOMY: 0.7,
  TRIAL_WINDOWS: 3,
  SETTLE_MS: 1000,                // not counted after a change of level
  START_GRACE_MS: 1500,           // not counted at the start of a flight (shaders, the first tiles)
  RESUME_GRACE_MS: 500,           // nor after a pause
  GAP_MS: 500,                    // a frame this long is the page having been away, not a slow frame (unless they keep coming)
  GAP_RUN: 3,                     // the third such frame in a row is slowness after all
  GAP_GRACE_MS: 1000,
  AWAY_MS: 2000,                  // away this long, and what the seconds before it showed is forgotten
  HITCH: 3,                       // a frame over this many budgets is a hitch: the first in a second is set aside
  RETRY_MS: 30000, RETRY_MAX_MS: 600000,
  FLIGHT_FAILS: 2,                // a level that failed this often in a flight is left alone for the rest of it
  BUSY_WAIT_MS: 3000,             // a step down waits this long at most for the pilot's hands to be free, once for a run of steps
  LOCKED: 0.9,                    // "nearly every frame slow": the share that calls for the frames with nothing drawn
  PROBE_BLANKS: 5,                // frames not drawn; the last four are timed
  PROBE_EVERY_MS: 20000,
  PROBE_SETTLE_MS: 500,
  PROBE_NEAR: 0.125,              // a reading this near 1/60 s is a 60 Hz screen read through an uneven clock
  CAPPED: 1.2,                    // the screen is "capped" when its frame time is over this many 1/60 s
  CAP_RECHECK_MS: 180000,         // a capped screen is timed again this often, in case the cap has gone
  CAP_RELIEF: 2,                  // levels given up at once when a cap comes on a screen that had held 60
  QUICK: 0.8,                     // frames under this share of the screen's believed frame time show a faster screen
  QUICK_SHARE: 0.4, QUICK_WINDOWS: 2,
  STATS_WINDOWS: 5,               // the read-out's percentiles are over this many seconds
  HIST_MS: 128,                   // they are counted in whole milliseconds up to this
};

/** What a judged second was. */
export const VERDICT = { NONE: 0, HOLD: 1, GREY: 2, FAIL: 3, BAD: 4 };

/**
 * A governor at `level` (0 the lightest) of `levels`, free to move between `min` and `max`; `base` is the level
 * under which only failing frames take it.
 * Everything it will ever need is made here; governorFrame makes nothing.
 */
export function createGovernor({ levels, level = 0, min = 0, max = levels - 1, base = 0 }) {
  const g = {
    levels, level, min, max,
    base,                         // the level every device is known to draw: what is given up for a cap stops here
    settled: level,               // the level to come back to next time: the last one stepped down to and the better for it, or proven by a trial
    frozen: false,                // a level forced by hand: it still measures, it never moves
    blank: false,                 // true: the frame about to be drawn must not be (the frames with nothing drawn)
    capMs: 0,                     // what a frame takes with nothing drawn: the screen's refresh or its cap (0: not known, 60 Hz assumed)
    clockMs: 0,                   // flying time counted so far
    // the second being judged
    n: 0, sumMs: 0, long: 0, slow: 0, quick: 0, quickSumMs: 0,
    allN: 0, allMs: 0,            // every frame of it, the hitch set aside too (the read-out's frames a second)
    forgiven: false,              // its one hitch has been set aside
    // what the seconds before it were
    failRun: 0, holdRun: 0, roomyRun: 0, greyRun: 0, quickRun: 0, gapRun: 0, downWaitMs: 0,
    downRun: 0,                   // steps down with no holding second between them,
    downMs1: 0, downMs2: 0,       // and the average frame that decided the last of them and the one before it
    pinMs: 0,                     // over 0: the picture is not what makes the frames late, and the level is held (the average two levels down)
    pinned: false,                // that has been found once in this flight (it is not looked for twice)
    idleMs: 0,                    // frames are not counted while this runs down
    usualMs: 0,                   // the average frame of the last judged second
    trialLeft: 0,
    // the frames with nothing drawn
    probeStep: 0, probeAtMs: 0, sure: false, verify: false, capCheckAtMs: 0,
    heldFast: false,              // a second has held at 60 since the screen was last found capped
    probe: new Float64Array(GOVERNOR.PROBE_BLANKS - 1),
    // which levels failed, and until when each is barred
    fails: new Uint8Array(levels), barredUntilMs: new Float64Array(levels),
    flightFails: new Uint8Array(levels),          // and how often each failed in this flight
    // for the read-out
    verdict: VERDICT.NONE, changes: 0, probes: 0,
    stats: { fps: 0, meanMs: 0, longShare: 0, p50: 0, p95: 0, p99: 0, worstMs: 0, hitches: 0, workMs: 0 },
    hist: new Uint16Array(GOVERNOR.HIST_MS), histN: 0, histWindows: 0, histWorstMs: 0, histHitches: 0,
  };
  g.level = clampLevel(g, level);
  g.settled = g.level;
  startFlight(g);
  return g;
}

const clampLevel = (g, level) => Math.max(g.min, Math.min(g.max, level));

/** The frame time aimed for: 1/60 s, or the screen's own where that is longer. */
export function budgetMs(g) {
  return Math.max(GOVERNOR.TARGET_MS, g.capMs);
}
/**
 * The frame time that still counts as on time: the budget, or on a faster screen the first of its refreshes at or
 * after the budget (22 ms on a 90 Hz screen, whose frames are 11 or 22 ms long and never 17). A reading of the
 * screen is a few per cent out (a clock in whole milliseconds reads 60 Hz as 16 and 120 Hz as 8), so a refresh
 * counts as reaching the budget from a fifth of a refresh short of it: 16 is one refresh, never two.
 */
function onTimeMs(g) {
  const budget = budgetMs(g);
  if (g.capMs <= 0) return budget;
  return Math.max(budget, Math.ceil(budget / g.capMs - GOVERNOR.NEAR_REFRESH) * g.capMs);
}
/** True while the screen itself gives fewer frames than the target: nothing can be learned about room to spare. */
export function capped(g) {
  return g.capMs > GOVERNOR.TARGET_MS * GOVERNOR.CAPPED;
}

function clearWindow(g) {
  g.n = 0; g.sumMs = 0; g.long = 0; g.slow = 0; g.quick = 0; g.quickSumMs = 0;
  g.allN = 0; g.allMs = 0; g.forgiven = false;
}
function forgetRuns(g) {
  g.failRun = 0; g.holdRun = 0; g.roomyRun = 0; g.greyRun = 0; g.quickRun = 0; g.downWaitMs = 0;
}
function idle(g, ms) {
  clearWindow(g);
  g.idleMs = Math.max(g.idleMs, ms);
}
function dropProbe(g) {
  g.probeStep = 0;
  g.blank = false;
}

/**
 * A flight begins: the first frames compile shaders and fill tiles, and say nothing. What the last flight read of
 * the screen is not carried into this one unchecked: a cap is timed again in the first second, and any other
 * reading is dropped (60 Hz until the frames show otherwise, which takes a faster screen two seconds).
 */
export function startFlight(g) {
  g.flightFails.fill(0);
  g.downRun = 0; g.pinMs = 0; g.pinned = false;
  g.sure = false;
  g.verify = capped(g);
  if (!g.verify) { g.capMs = 0; g.probeAtMs = g.clockMs; }
  dropProbe(g);
  forgetRuns(g);
  idle(g, GOVERNOR.START_GRACE_MS);
}
/** Flying again after a pause or the map. */
export function resumeFlight(g) {
  dropProbe(g);
  idle(g, GOVERNOR.RESUME_GRACE_MS);
}
/**
 * The page was away for `awayMs` (another app, a hidden tab, a stall): the frames just after it say nothing, and
 * after a long absence what was true of the screen and of the picture may not be any more.
 */
function comeBack(g, awayMs) {
  dropProbe(g);
  idle(g, GOVERNOR.GAP_GRACE_MS);
  if (awayMs < GOVERNOR.AWAY_MS) return;
  forgetRuns(g);
  g.downRun = 0;
  g.sure = false;
  g.verify = capped(g);
}

/** The player's preference changed the range. Returns the change of level it forced (new minus old). */
export function setBounds(g, min, max) {
  const before = g.level;
  g.min = Math.max(0, Math.min(g.levels - 1, min));
  g.max = Math.max(g.min, Math.min(g.levels - 1, max));
  g.level = clampLevel(g, g.level);
  g.settled = clampLevel(g, g.settled);
  if (g.level !== before) changed(g);
  return g.level - before;
}
/**
 * Holds one level whatever the frames say or the range is (a test, a look at one level); `level` < 0 lets the
 * governor go again, from inside its range. Returns the change of level.
 */
export function forceLevel(g, level) {
  g.frozen = level >= 0;
  const before = g.level;
  g.level = g.frozen ? Math.max(0, Math.min(g.levels - 1, level)) : clampLevel(g, g.level);
  if (g.level !== before) changed(g);
  return g.level - before;
}

/** A level known to have failed before (last time's ceiling): not tried until `ms` of flying have passed. */
export function barLevel(g, level, ms) {
  if (level < 0 || level >= g.levels) return;
  g.fails[level] = Math.max(g.fails[level], 1);
  g.barredUntilMs[level] = Math.max(g.barredUntilMs[level], g.clockMs + ms);
}

function changed(g) {
  g.changes++;
  g.trialLeft = 0;
  g.downRun = 0;
  forgetRuns(g);
  dropProbe(g);
  idle(g, GOVERNOR.SETTLE_MS);
}
function retryMs(fails) {
  return Math.min(GOVERNOR.RETRY_MAX_MS, GOVERNOR.RETRY_MS * 2 ** Math.max(0, fails - 1));
}
/** One level down; `meanMs` is the average frame of the second that decided it. */
function stepDown(g, meanMs) {
  const left = g.level, run = g.downRun;
  if (g.fails[left] < 255) g.fails[left]++;
  if (g.flightFails[left] < 255) g.flightFails[left]++;
  g.barredUntilMs[left] = g.clockMs + retryMs(g.fails[left]);
  g.level = left - 1;
  changed(g);
  g.downRun = run + 1;
  g.downMs2 = g.downMs1;
  g.downMs1 = meanMs;
  return -1;
}
/**
 * The last steps down changed nothing: the levels are given back (they did not fail: the frames are late whatever
 * is drawn) and the level is held. Returns the change of level.
 */
function giveBack(g, meanMs) {
  const before = g.level, to = Math.min(g.max, before + GOVERNOR.FUTILE_STEPS);
  for (let level = before + 1; level <= to; level++) {
    if (g.fails[level] > 0) g.fails[level]--;
    if (g.flightFails[level] > 0) g.flightFails[level]--;
    g.barredUntilMs[level] = 0;
  }
  g.level = to;
  changed(g);
  g.pinMs = meanMs;
  g.pinned = true;
  return to - before;
}
function stepUp(g) {
  g.level++;
  changed(g);
  g.trialLeft = GOVERNOR.TRIAL_WINDOWS;
  return 1;
}

// ---- the frames with nothing drawn

function startProbe(g) {
  g.probeStep = 1;
  g.probeAtMs = g.clockMs + GOVERNOR.PROBE_EVERY_MS;
  g.blank = true;
  g.probes++;
}
/**
 * The middle of the timed frames (the mean of the second and third of the four): one late frame does not decide,
 * and a clock that stamps one frame early stamps the next one long. A reading within an eighth of 1/60 s is 60 Hz.
 */
function probeResult(g) {
  const p = g.probe;
  for (let i = 1; i < p.length; i++) {
    const v = p[i];
    let j = i - 1;
    for (; j >= 0 && p[j] > v; j--) p[j + 1] = p[j];
    p[j + 1] = v;
  }
  const ms = (p[1] + p[2]) / 2;
  return Math.abs(ms - GOVERNOR.TARGET_MS) <= GOVERNOR.TARGET_MS * GOVERNOR.PROBE_NEAR ? GOVERNOR.TARGET_MS : ms;
}
/**
 * One frame of the probe: the first interval still carries the last drawn frame; the next four are timed.
 * Returns the change of level (only when a cap has just come on: see below).
 */
function probeFrame(g, dtMs) {
  const step = g.probeStep++;
  if (step >= 2) g.probe[step - 2] = dtMs;
  if (step < GOVERNOR.PROBE_BLANKS) return 0;
  // faster with nothing drawn: the picture is the limit, and this is what the screen can do. No faster: this is all
  // the screen gives (or the game's own sums take), and budgetMs makes it the budget
  const wasCapped = capped(g);
  const read = probeResult(g), fast = GOVERNOR.TARGET_MS * (1 - GOVERNOR.PROBE_NEAR);
  // a screen already known to be faster than 60 Hz was read from seconds of frames: four more only confirm it
  if (!(g.capMs > 0 && g.capMs < fast && read < fast)) g.capMs = read;
  g.sure = true;
  g.capCheckAtMs = g.clockMs + GOVERNOR.CAP_RECHECK_MS;
  dropProbe(g);
  forgetRuns(g);
  idle(g, GOVERNOR.PROBE_SETTLE_MS);
  if (!capped(g)) return 0;
  // a cap on a screen that had been holding 60: the device is hot or saving power. A lighter picture is what helps
  // it; the levels given up are not marked as failed, and are climbed again once the cap has gone
  // (never under the base level: that picture the device drew before the cap, and under it ground and clouds go)
  const floor = Math.max(g.min, g.base);
  const relieve = !wasCapped && g.heldFast && !g.frozen && g.level > floor;
  g.heldFast = false;
  if (!relieve) return 0;
  const before = g.level;
  g.level = Math.max(floor, before - GOVERNOR.CAP_RELIEF);
  changed(g);
  return g.level - before;
}

// ---- judging a second

function judge(g) {
  const budget = budgetMs(g), onTime = onTimeMs(g);
  const mean = g.sumMs / g.n, longShare = g.long / g.n;
  if (mean > onTime * GOVERNOR.BAD_MEAN) return VERDICT.BAD;
  if (longShare > GOVERNOR.FAIL_LONG || mean > onTime * GOVERNOR.FAIL_MEAN) return VERDICT.FAIL;
  if (longShare <= GOVERNOR.HOLD_LONG && mean <= budget * GOVERNOR.HOLD_MEAN) return VERDICT.HOLD;
  return VERDICT.GREY;
}

function percentile(hist, total, share) {
  let left = total * share;
  for (let ms = 0; ms < hist.length; ms++) {
    left -= hist[ms];
    if (left <= 0) return ms + 0.5;
  }
  return hist.length;
}
function keepStats(g) {
  const stats = g.stats;
  // of everything that passed, the hitch set aside too: what the eye got
  stats.meanMs = g.allMs / g.allN;
  stats.fps = 1000 / stats.meanMs;
  stats.longShare = (g.long + g.allN - g.n) / g.allN;
  if (++g.histWindows < GOVERNOR.STATS_WINDOWS) return;
  stats.p50 = percentile(g.hist, g.histN, 0.5);
  stats.p95 = percentile(g.hist, g.histN, 0.95);
  stats.p99 = percentile(g.hist, g.histN, 0.99);
  stats.worstMs = g.histWorstMs;
  stats.hitches = g.histHitches;
  g.hist.fill(0);
  g.histN = 0; g.histWindows = 0; g.histWorstMs = 0; g.histHitches = 0;
}

/**
 * Frames clearly shorter than the screen was believed to give, and their average too, two seconds running: the
 * screen is faster than that.
 * Returns true when the belief changed (the second just counted was counted against the old one).
 */
function learnScreen(g) {
  // (the average too: an uneven clock makes some frames of any screen look short, and the next ones long)
  const quick = g.quick >= g.n * GOVERNOR.QUICK_SHARE && g.sumMs / g.n < (g.capMs || GOVERNOR.TARGET_MS) * GOVERNOR.QUICK;
  if (!quick) { g.quickRun = 0; return false; }
  if (++g.quickRun < GOVERNOR.QUICK_WINDOWS) return false;
  g.capMs = g.quickSumMs / g.quick;
  g.quickRun = 0;
  return true;
}

/** A second is over: what it was, and what follows from it. Returns the change of level. */
function closeWindow(g, busy) {
  const slowShare = g.slow / g.n, mean = g.sumMs / g.n;
  g.usualMs = mean;
  keepStats(g);
  if (learnScreen(g)) {
    g.verdict = VERDICT.NONE;
    forgetRuns(g);
    clearWindow(g);
    return 0;
  }
  const verdict = judge(g);
  g.verdict = verdict;
  clearWindow(g);
  if (g.frozen) return 0;
  const failing = verdict === VERDICT.FAIL || verdict === VERDICT.BAD;
  // a level stepped down to that does not fail is the better for it: it is what to come back to
  if (!failing && g.downRun > 0 && g.trialLeft === 0 && g.level < g.settled) g.settled = g.level;
  if (verdict === VERDICT.HOLD) {
    g.downRun = 0;
    g.holdRun++;
    g.roomyRun = mean <= budgetMs(g) * GOVERNOR.ROOMY ? g.roomyRun + 1 : 0;
    g.failRun = 0;
    g.downWaitMs = 0;
    g.sure = false;
    if (!capped(g)) g.heldFast = true;
  } else {
    g.holdRun = 0;
    g.roomyRun = 0;
    g.failRun = failing ? g.failRun + 1 : 0;
  }
  // a capped screen is timed again now and then, and after the page was away
  if (capped(g) && (g.verify || g.clockMs >= g.capCheckAtMs)) {
    g.verify = false;
    startProbe(g);
    return 0;
  }
  g.verify = false;
  if (g.trialLeft > 0) {
    if (verdict === VERDICT.HOLD) {
      if (--g.trialLeft === 0) g.settled = g.level;
      return 0;
    }
    return stepDown(g, mean);
  }
  // never quite smooth is judged by the average alone: a share of long frames can be an uneven clock's doing
  g.greyRun = !capped(g) && mean > budgetMs(g) * GOVERNOR.HOLD_MEAN ? g.greyRun + 1 : 0;
  const tired = g.greyRun >= GOVERNOR.GREY_WINDOWS && g.level > g.base;
  const down = verdict === VERDICT.BAD || g.failRun >= GOVERNOR.FAIL_WINDOWS || tired;
  if (down) {
    // held because the picture is not the cause: let go only if the frames are now clearly worse than two levels down
    if (g.pinMs > 0) {
      if (mean <= g.pinMs * GOVERNOR.PIN_SLACK) return 0;
      g.pinMs = 0;
    }
    // two steps down and no more frames a second for them (where every frame is late nothing can be told: a
    // picture half as heavy again as the screen allows comes at 30 a second too, and so does one twice as heavy)
    const told = g.downRun >= GOVERNOR.FUTILE_STEPS && slowShare < GOVERNOR.LOCKED;
    if (told && !g.pinned && mean * (1 + GOVERNOR.FUTILE_GAIN) >= g.downMs2) return giveBack(g, mean);
    // not futile, or the bottom: this level is what is known of the device (after one step alone it is not yet known)
    if (g.level < g.settled && (g.downRun !== 1 || g.level <= g.min)) g.settled = g.level;
    // nothing lighter to go to: timing the screen would stop the picture for five frames and change nothing
    if (g.level <= g.min) return 0;
    // is it the picture at all? Nearly every frame slow is also what a capped screen looks like
    if (slowShare >= GOVERNOR.LOCKED && !g.sure && g.clockMs >= g.probeAtMs) {
      startProbe(g);
      return 0;
    }
    if (busy && g.downWaitMs < GOVERNOR.BUSY_WAIT_MS) {
      g.downWaitMs += GOVERNOR.WINDOW_MS;
      return 0;
    }
    const change = stepDown(g, mean);
    // in a fight that goes on the wait is served once, not again before every step (a holding second ends it)
    if (busy) g.downWaitMs = GOVERNOR.BUSY_WAIT_MS;
    return change;
  }
  const roomy = g.roomyRun >= GOVERNOR.UP_WINDOWS_ROOMY;
  const up = (g.holdRun >= GOVERNOR.UP_WINDOWS || roomy) && g.level < g.max && !capped(g)
    && g.clockMs >= g.barredUntilMs[g.level + 1] && g.flightFails[g.level + 1] < GOVERNOR.FLIGHT_FAILS;
  if (up && !busy) return stepUp(g);
  return 0;
}

/**
 * One frame while flying: `dtMs` since the frame before it (as the browser gives it, not clamped), `busy` while a
 * change of picture would be felt (the pilot is shooting, locking on, landing). Returns the change of level it
 * decided (-1, 0 or +1; -2 once when a cap comes on, +2 when two steps down are given back); `g.level` has it already. After the call `g.blank` says whether the frame about to be drawn
 * should be left out.
 */
export function governorFrame(g, dtMs, busy) {
  if (!(dtMs > 0)) return 0;
  if (dtMs >= Math.max(GOVERNOR.GAP_MS, g.usualMs * GOVERNOR.HITCH)) {
    // once or twice it is the page having been away; again and again it is a picture drawn at a frame a second
    if (++g.gapRun < GOVERNOR.GAP_RUN) { comeBack(g, dtMs); return 0; }
    g.idleMs = 0;
  } else {
    g.gapRun = 0;
  }
  if (g.probeStep > 0) return probeFrame(g, dtMs);
  if (g.idleMs > 0) { g.idleMs -= dtMs; return 0; }
  const budget = budgetMs(g), onTime = onTimeMs(g);
  // the read-out counts every frame
  g.hist[dtMs < GOVERNOR.HIST_MS ? dtMs | 0 : GOVERNOR.HIST_MS - 1]++;
  g.histN++;
  if (dtMs > g.histWorstMs) g.histWorstMs = dtMs;
  g.clockMs += dtMs;
  g.allN++;
  g.allMs += dtMs;
  if (dtMs > budget * GOVERNOR.HITCH) {
    g.histHitches++;
    // one in a second is a tile or the garbage collector; the second, and every one after it, is the picture
    if (!g.forgiven) { g.forgiven = true; return 0; }
  }
  g.n++;
  g.sumMs += dtMs;
  if (dtMs >= onTime * GOVERNOR.LONG) g.long++;
  if (dtMs > onTime * GOVERNOR.SLOW) g.slow++;
  if (dtMs < (g.capMs || GOVERNOR.TARGET_MS) * GOVERNOR.QUICK) { g.quick++; g.quickSumMs += dtMs; }
  if (g.sumMs < GOVERNOR.WINDOW_MS || g.n < GOVERNOR.MIN_FRAMES) return 0;
  return closeWindow(g, busy);
}
