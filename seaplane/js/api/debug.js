'use strict';
/* sim.debug: deterministic control of the simulation for tests.
   advance() runs the same flying frames as the real loop (input, fixed physics steps,
   task update, events) but with an exact step count and no rendering.
   Loaded after the core files it reads. */
(function () {
  const STEPS_PER_FRAME = 2; // a debug frame is 1/60 s: two 120 Hz physics steps
  const FRAMES_PER_SECOND = 1 / (STEPS_PER_FRAME * FIXED);
  const SETTLE_FRAMES_MAX = 60;
  const SETTLE_TIMEOUT_MS = 60000;

  /**
   * Fast-forwards the flight by `seconds` of simulated time. Only flying frames advance:
   * it stops early when the task ends (result screen) and does nothing in the menu.
   * Returns { frames, mode }.
   */
  function advance(seconds) {
    const frames = Math.round(seconds * FRAMES_PER_SECOND);
    let done = 0;
    endRewindHold(); // scripted flying goes on at once after a rewind
    while (done < frames && mode === 'fly') {
      skipCinematic(); // and a replay (sim.cinematic) is skipped: scripted flying goes on
      if (mode !== 'fly') break; // the replay's end finished the task
      flyFrameFixed(STEPS_PER_FRAME);
      done++;
    }
    return { frames: done, mode: mode };
  }

  /**
   * Runs one real frame of the main loop without drawing: what the browser's animation frame does with a frame
   * of `dtS` seconds (default 1/60), Turbo's extra simulation frames included. options.budgetMs: Turbo's CPU
   * budget for this frame in ms (default: none, so Turbo runs its full rate and the result is repeatable).
   * Returns { frames: the simulation frames run, mode }.
   */
  function frame(dtS, options) {
    const o = options || {};
    endRewindHold();
    let frames = 0;
    const stop = SIM.on('frame', function () {
      frames++;
    });
    turbo.budgetMs = o.budgetMs == null ? Infinity : o.budgetMs;
    try {
      updateSim(dtS || STEPS_PER_FRAME * FIXED);
    } finally {
      turbo.budgetMs = null;
      stop();
    }
    return { frames: frames, mode: mode };
  }

  function zeroControls() {
    ctrl.pitch = ctrl.roll = ctrl.yaw = 0;
    input.pitch = input.roll = input.yaw = 0;
  }

  /**
   * Puts the aircraft in a fully defined state and restarts the simulation clock, so that what
   * follows is repeatable. On the water at rest by default; pass y (metres) and speed (m/s)
   * to start airborne. { x, z, headingDeg, y, speed }
   */
  function reset(options) {
    const o = options || {};
    const x = o.x || 0;
    const z = o.z || 0;
    const heading = (o.headingDeg || 0) * D2R;
    resetPlane(x, z, heading);
    if (o.y != null) placeAirborne(new THREE.Vector3(x, o.y, z), heading, o.speed || 0);
    st.time = 0;
    st.ay = 0;
    acc = 0;
    events = [];
    zeroControls();
  }

  /** fn(dt, plane) -> { pitch, roll, yaw, throttle, flaps } flies the aircraft; null hands it back. */
  function setPilot(fn) {
    debugPilot = fn || null;
  }

  /** Holds a fixed command { pitch, roll, yaw, throttle, flaps } until changed; null releases it. */
  function setControls(command) {
    setPilot(command ? function () {
      return command;
    } : null);
  }

  function setFlaps(notch) {
    st.flaps = clamp(Math.round(notch), 0, 2);
    updateFlapsUI();
  }

  /** Fixes the seed of ctx.rand for the tasks started from now on; null makes it random again. */
  function setTaskSeed(seed) {
    taskSeed = seed == null ? null : seed;
  }

  function lastTouchCopy() {
    return st.lastTouch ? Object.assign({}, st.lastTouch) : null;
  }

  /** A plain-data copy of the flight state (safe to return from page.evaluate). Units as in docs/ARCHITECTURE.md. */
  function snapshot() {
    return {
      mode: mode,
      task: activeTask ? activeTask.id : null,
      taskTime: taskTime,
      time: st.time,
      pos: st.pos.toArray(),
      vel: st.vel.toArray(),
      q: st.q.toArray(),
      angVel: st.w.toArray(),
      wind: st.wind.toArray(),
      ias: st.ias,
      kt: st.ias * 1.944,
      gs: st.gs,
      vs: st.vel.y,
      altFt: planeView.altFt,
      heading: st.heading,
      pitch: st.pitch,
      bank: st.bank,
      throttle: st.throttle,
      rpm: st.rpm,
      flaps: st.flaps,
      flapPos: st.flapPos,
      massKg: st.mass,
      onWater: st.onWater,
      flying: st.flying,
      airTime: st.airT,
      waterTime: st.waterT,
      stall: st.stall,
      g: st.g,
      crashed: st.crashed,
      crashReason: st.crashReason,
      lastTouch: lastTouchCopy(),
      liftoff: st.liftoff ? Object.assign({}, st.liftoff) : null,
      rewindHoldS: Math.max(0, rewindHold.leftS),
      cinematic: CINE.active,
      trim: trimState.position,
      trimAbsorbed: trimState.absorbed,
    };
  }

  /** Sets the elevator trim position, -1 (full nose-down) .. 0 (take-off) .. 1 (full nose-up). */
  function setTrim(position) {
    trimState.position = clampTrimPosition(Number(position) || 0);
    trimState.absorbed = 0;
  }

  /** true: real frames advance the simulation (normal play). false: only advance() does. */
  function setRealtime(on) {
    loopControl.realtime = !!on;
  }

  /** false: nothing is drawn (and terrain does not stream) until switched back on. */
  function setRendering(on) {
    loopControl.rendering = !!on;
  }

  // Nothing on its way and every chunk around the aircraft at the detail it will keep there: until the frame loop has
  // asked for the chunks of a new place (every few frames), nothing may be pending although the terrain is not there.
  function terrainSettled() {
    return pending.size === 0 && syncQueue.length === 0 && chunkArrivalsWaiting() === 0 && chunksOutOfDate(st.pos) === 0;
  }

  /**
   * Lets the terrain around the aircraft stream in without drawing, as the boot does behind the loading screen:
   * asks for the chunks of this place, joins what the worker sent (with the boot's time budget) and uploads the
   * height map. In software GL a drawn frame takes about a second, and the frame loop asks for chunks only every
   * few frames and joins a few milliseconds' worth per frame. Gives up after SETTLE_TIMEOUT_MS.
   */
  function settleTerrain() {
    const t0 = performance.now();
    return new Promise(function (resolve) {
      function step() {
        integrateArrivedChunks(CHUNK_ARRIVALS.bootBudgetMs);
        updateChunks(st.pos);
        if (!terrainSettled() && performance.now() - t0 < SETTLE_TIMEOUT_MS) {
          setTimeout(step, 10);
          return;
        }
        if (HM.dirty) {
          HM.tex.needsUpdate = true;
          HM.dirty = false;
          HM.t = 0;
        }
        resolve();
      }
      step();
    });
  }

  /**
   * Draws at least `count` frames, waiting for terrain around the aircraft to load (first without drawing), then
   * restores the previous rendering switch. The HUD's read-outs are redrawn with the first frame (it redraws them
   * every HUD_EVERY_S of drawn frames, and the first frame after a pause can be shorter). Returns a promise of the
   * number of frames drawn.
   */
  function renderFrames(count) {
    const wanted = Math.max(1, count || 1);
    return settleTerrain().then(function () {
      hudT = Math.max(hudT, HUD_EVERY_S);
      return drawFrames(wanted);
    });
  }

  function drawFrames(wanted) {
    const before = loopControl.rendering;
    loopControl.rendering = true;
    return new Promise(function (resolve) {
      let drawn = 0;
      const stop = SIM.on('render', function () {
        drawn++;
        const settled = terrainSettled() || drawn >= wanted + SETTLE_FRAMES_MAX;
        if (drawn < wanted || !settled) return;
        stop();
        loopControl.rendering = before;
        resolve(drawn);
      });
    });
  }

  SIM.debug = {
    advance: advance,
    frame: frame,
    reset: reset,
    snapshot: snapshot,
    setPilot: setPilot,
    setControls: setControls,
    setThrottle: setThrottle,
    setFlaps: setFlaps,
    setTrim: setTrim,
    setTaskSeed: setTaskSeed,
    setRealtime: setRealtime,
    setRendering: setRendering,
    renderFrames: renderFrames,
    loadTerrain: settleTerrain,
    stepsPerFrame: STEPS_PER_FRAME,
    stepSeconds: FIXED,
  };
})();
