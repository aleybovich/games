// Golden flights: scripted, fully deterministic flights whose trajectory was
// recorded from the original single-file game (before the split into js/core and
// before the wind / mass / engine seams were added). tests/e2e/golden.test.js
// replays them through `sim.debug` and compares against tests/fixtures/golden.json,
// which proves that default behaviour (no wind, default aircraft) is unchanged.
//
// A scenario's pilot is source text for a factory `() => (dt, plane) => command`,
// evaluated inside the page. `plane` is `SeaplaneSim.plane`; `command` is
// `{ pitch, roll, yaw, throttle, flaps }` exactly as a task autopilot returns it.

export const FRAME_DT = 1 / 60; // one simulated frame
export const STEPS_PER_FRAME = 2; // physics runs at 120 Hz
export const SAMPLE_EVERY_FRAMES = 60; // one sample per simulated second

export const SCENARIOS = [
  {
    name: 'takeoff-and-climb',
    seconds: 60,
    start: { x: 0, z: 0, headingDeg: 0 }, // level starts on heading 0 only: the raw replay sets attitude read-outs to zero
    pilot: `() => {
      const D2R = Math.PI / 180;
      let t = 0;
      let rotated = false;
      return (dt, plane) => {
        t += dt;
        const cmd = { pitch: 0, roll: 0, yaw: 0, throttle: 1, flaps: t < 40 ? 1 : 0 };
        if (plane.kt > 55) rotated = true;
        if (rotated) cmd.pitch = Math.max(-0.5, Math.min(0.5, (8 * D2R - plane.pitch) * 3));
        if (t > 30 && t < 42) cmd.roll = 0.35;
        return cmd;
      };
    }`,
  },
  {
    name: 'approach-and-landing',
    seconds: 45,
    start: { airborne: true, x: 0, y: 40, z: 900, headingDeg: 0, speed: 36 },
    pilot: `() => {
      const D2R = Math.PI / 180;
      return (dt, plane) => {
        const height = plane.pos.y - 2.2;
        const cmd = { pitch: 0, roll: 0, yaw: 0, throttle: 0.22, flaps: 2 };
        if (plane.onWater) {
          cmd.throttle = 0;
          cmd.pitch = 0.1;
          return cmd;
        }
        const attitude = height < 6 ? 5 * D2R : 1 * D2R;
        if (height < 6) cmd.throttle = 0;
        cmd.pitch = Math.max(-0.5, Math.min(0.5, (attitude - plane.pitch) * 3));
        return cmd;
      };
    }`,
  },
];

/**
 * Page-side: replays a scenario against the raw core globals (`st`, `readInput`,
 * `physicsStep`, `autopilot` ...). This is how the fixture was recorded from the
 * original game; it still works because the split core keeps those globals.
 * Must be passed to `page.evaluate` together with the scenario and timing constants.
 */
export function replayOnRawGlobals([scenario, frameDt, stepsPerFrame, sampleEvery]) {
  /* global st, ctrl, input, resetPlane, placeAirborne, readInput, physicsStep, planeView, autopilot:writable, events:writable, THREE */
  const D2R = Math.PI / 180;
  const start = scenario.start;
  resetPlane(start.x, start.z, start.headingDeg * D2R);
  if (start.airborne) {
    placeAirborne(new THREE.Vector3(start.x, start.y, start.z), start.headingDeg * D2R, start.speed);
  }
  // The original reset functions leave the derived read-outs (speeds, attitude angles) stale until the
  // first physics step; define them, so a replay does not depend on whatever flew before it.
  st.ias = start.airborne ? start.speed : 0;
  st.vs = 0;
  st.pitch = 0;
  st.bank = 0;
  st.heading = start.headingDeg;
  st.alpha = 0;
  st.beta = 0;
  st.stall = false;
  st.time = 0;
  st.ay = 0;
  ctrl.pitch = ctrl.roll = ctrl.yaw = 0;
  input.pitch = input.roll = input.yaw = 0;
  const pilot = (0, eval)(`(${scenario.pilot})`)();
  autopilot = dt => pilot(dt, planeView);
  const samples = [];
  const frames = Math.round(scenario.seconds / frameDt);
  const stepDt = frameDt / stepsPerFrame;
  for (let f = 1; f <= frames; f++) {
    readInput(frameDt);
    for (let s = 0; s < stepsPerFrame; s++) physicsStep(stepDt);
    if (f % sampleEvery === 0) {
      samples.push({
        time: st.time,
        pos: st.pos.toArray(),
        vel: st.vel.toArray(),
        q: st.q.toArray(),
        w: st.w.toArray(),
        rpm: st.rpm,
        flapPos: st.flapPos,
        onWater: st.onWater,
        crashed: st.crashed,
        touchdowns: st.lastTouch ? st.lastTouch.time : null,
      });
    }
  }
  autopilot = null;
  events = [];
  return samples;
}
