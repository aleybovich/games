#!/usr/bin/env node
// The flight numbers of a traffic type, measured (docs/ARCHITECTURE.md 4.26, "Per type"): the core's own flight model
// with the type's body (js/features/traffic/type-config.js: airframe, mass, fit) flown by the traffic's pilot and
// autopilot with the type's config, in still air over open water (the terrain is replaced by a deep sea for the
// measurement, far from the player, where nothing is streamed in). What the planner's limits for a type were set by.
//
//   node tests/harness/type-numbers.mjs [--type seaeagle] [--mass 2465] [--over '{"SPEEDS":{"CRUISE_KT":108}}']
//
// Prints one JSON object: takeoff (the run to the lift-off, to 8 m, 15 m and 60 m; the straight climb; the cruise),
// turns (level at the cruise, climbing at full power, coming down power back: radius, speed, vertical speed), descent,
// landing (touchdown, sink, the run to taxi speed) and taxi (speed, power, the width of a half turn).
import { launchGame } from './game.mjs';

function parseArgs(argv) {
  const o = { type: 'seaeagle', massKg: null, over: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--type') o.type = argv[++i];
    else if (argv[i] === '--mass') o.massKg = Number(argv[++i]);
    else if (argv[i] === '--over') o.over = JSON.parse(argv[++i]);
  }
  return o;
}

/** In the page: every measurement for one type, mass and config. */
function measureInPage(spec) {
  return (async () => {
    const sim = window.SeaplaneSim;
    const base = '/seaplane/js/features/traffic/';
    const T = await import(base + 'type-config.js');
    const { createTrafficPilot, stepTrafficPilot } = await import(base + 'pilot-model.js');
    const { createFlight, readFlight } = await import(base + 'flight-model.js');
    const { createAutopilot, primeAutopilot, stepAutopilot } = await import(base + 'autopilot-model.js');
    const { createTargets } = await import(base + 'plan-model.js');
    const cfg = T.configWith(T.typeConfig(spec.type), spec.over);
    const kind = T.typeBody(spec.type);
    const massKg = spec.massKg || kind.massKg;
    const X0 = 60000;
    const Z0 = 60000;
    const DT = 1 / 120;
    const sea = () => -40;
    const realTerrain = window.terrainHeight;
    window.terrainHeight = sea;
    const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
    const glide = Math.tan(cfg.APPROACH.GLIDE_DEG * Math.PI / 180);

    function newBody() {
      const body = sim.world.createAircraftBody(Object.assign({ massKg, airframe: kind.airframe }, kind.fit));
      const state = { crashed: null };
      body.onCrash(reason => {
        state.crashed = reason;
      });
      return { body, state, f: createFlight(), time: 1000 };
    }

    function stepBody(b, controls, engine) {
      b.body.command(controls, DT);
      b.body.setTrim(controls.trim);
      b.body.setEngine(engine);
      b.body.setClock(b.time);
      b.body.step(DT);
      b.time += DT;
    }

    /** Flies a plan with the traffic's pilot for at most limitS; each(f, tp, s) after every step, true ends it. */
    function flyPlan(b, plan, limitS, each) {
      const tp = createTrafficPilot(plan);
      for (let s = 0; s < limitS && !b.state.crashed; s += DT) {
        readFlight(b.body.state, b.f);
        const c = stepTrafficPilot(tp, b.f, null, sea, DT, cfg);
        stepBody(b, c, tp.targets.engine);
        readFlight(b.body.state, b.f);
        if (each(b.f, tp, s + DT)) break;
      }
      return tp;
    }

    /** Flies targets set by aim(t, f) with the autopilot for seconds; each(f, s) after every step. */
    function flyTargets(b, ap, aim, seconds, each) {
      const t = createTargets();
      const out = { pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0, trim: 0 };
      for (let s = 0; s < seconds && !b.state.crashed; s += DT) {
        readFlight(b.body.state, b.f);
        t.speedBy = null;
        t.vsDownMaxMs = 0;
        aim(t, b.f);
        stepAutopilot(ap, b.f, t, DT, cfg.AUTOPILOT, out);
        stepBody(b, out, true);
        readFlight(b.body.state, b.f);
        if (each) each(b.f, s + DT);
      }
    }

    function takeoff() {
      const b = newBody();
      b.body.placeOnWater({ x: X0, z: Z0 }, 0, b.time);
      b.body.setEngine(false);
      const cruiseM = 700;
      const plan = {
        kind: 'depart', place: { x: X0, y: 0, z: Z0, headingDeg: 0, speedMs: 0, onWater: true }, taxi: [{ x: X0, z: Z0 - 60 }],
        runway: { x: X0, z: Z0 - 60, headingDeg: 0 }, waitS: 0, route: [{ x: X0, z: Z0 - 90000 }], cruiseHeightM: cruiseM,
      };
      const r = {};
      let start = null;
      let low = null;
      let high = null;
      let levelS = null;
      const along = f => start.z - f.z;
      flyPlan(b, plan, 900, (f, tp, s) => {
        const phase = tp.pilot.phase;
        if (!start && phase === 'takeoff') start = { z: f.z, s };
        if (!start) return false;
        if (r.liftoffM == null && !f.onWater) Object.assign(r, { liftoffM: round(along(f), 0), liftoffKt: round(f.kt), liftoffS: round(s - start.s) });
        if (r.at8M == null && f.heightM > 8 && !f.onWater) Object.assign(r, { at8M: round(along(f), 0), at8Kt: round(f.kt) });
        if (r.at15M == null && f.heightM > 15 && !f.onWater) r.at15M = round(along(f), 0);
        if (r.at60M == null && f.heightM > 60) Object.assign(r, { at60M: round(along(f), 0), at60Kt: round(f.kt) });
        if (!low && f.heightM > 150) low = { z: f.z, s, h: f.heightM, ktSum: 0, n: 0 };
        if (low && !high) {
          low.ktSum += f.kt;
          low.n++;
          if (f.heightM > 550) high = { z: f.z, s, h: f.heightM };
        }
        if (high && r.climbMs == null) {
          const dS = high.s - low.s;
          const dM = low.z - high.z;
          Object.assign(r, { climbMs: round((high.h - low.h) / dS, 2), climbKt: round(low.ktSum / low.n), climbGradient: round((high.h - low.h) / dM, 3) });
        }
        if (levelS == null && phase === 'cruise') levelS = s;
        if (levelS != null && s - levelS > 120) {
          Object.assign(r, { cruiseKt: round(f.kt), cruiseThrottle: round(f.throttle, 2), cruisePitchDeg: round(f.pitchDeg), cruiseHeightM: round(f.heightM, 0) });
          return true;
        }
        return false;
      });
      if (b.state.crashed) r.crashed = b.state.crashed;
      return r;
    }

    /** A steady turn (or none, bankDeg 0) measured over the last 40 s of 80: aim sets the vertical and the speed. */
    function steady(bankDeg, startKt, startM, aim) {
      const b = newBody();
      b.body.placeAirborne({ x: X0, y: startM + cfg.UNITS.FLOAT_DEPTH_M, z: Z0 }, 0, startKt / cfg.UNITS.KT_PER_MS, b.time);
      b.body.command({ throttle: cfg.AUTOPILOT.POWER_CRUISE, flaps: 0 }, 0);
      readFlight(b.body.state, b.f);
      const ap = primeAutopilot(createAutopilot(), b.f);
      let turned = 0;
      let last = null;
      let from = null;
      let sum = { gs: 0, kt: 0, vs: 0, bank: 0, thr: 0, n: 0 };
      flyTargets(b, ap, (t, f) => {
        t.lateral = 'air';
        t.engine = true;
        t.headingDeg = bankDeg ? (f.headingDeg + 120) % 360 : 0;
        t.bankMaxDeg = bankDeg || 5;
        aim(t, f);
      }, 80, (f, s) => {
        if (s < 40) return;
        if (!from) from = { h: f.heightM, s };
        if (last != null) turned += ((f.headingDeg - last + 540) % 360) - 180;
        last = f.headingDeg;
        sum.gs += f.gsMs;
        sum.kt += f.kt;
        sum.vs += f.vsMs;
        sum.bank += f.bankDeg;
        sum.thr += f.throttle;
        sum.n++;
      });
      const n = sum.n || 1;
      const rate = Math.abs(turned) * Math.PI / 180 / 40;
      const out = {
        bankDeg: round(Math.abs(sum.bank / n)), kt: round(sum.kt / n), ms: round(sum.gs / n), vsMs: round(sum.vs / n, 2),
        gradient: round(sum.vs / sum.gs, 3), throttle: round(sum.thr / n, 2), radiusM: rate > 1e-4 ? round(sum.gs / n / rate, 0) : null,
      };
      if (b.state.crashed) out.crashed = b.state.crashed;
      return out;
    }

    const S = cfg.SPEEDS;
    const level = t => {
      t.vertical = 'path';
      t.heightM = 800;
      t.vsRefMs = 0;
      t.flaps = 0;
      t.speedBy = 'power';
      t.speedKt = S.CRUISE_KT;
      t.powerBase = cfg.AUTOPILOT.POWER_CRUISE;
    };
    const climbing = t => {
      t.vertical = 'climb';
      t.speedKt = S.CLIMB_CLEAN_KT;
      t.flaps = 0;
      t.speedBy = null;
      t.power = 1;
    };
    const down = (t, f) => {
      level(t);
      t.heightM = f.heightM - 200;
    };
    /** Up on the path at the cruise speed, as the pilot holds a terrain floor a little over it (AUTOPILOT.PATH_VS_MAX_MS). */
    const pathUp = (t, f) => {
      level(t);
      t.heightM = f.heightM + 200;
    };
    const turnDown = (t, f) => {
      level(t);
      t.heightM = f.heightM - 200;
      t.vsDownMaxMs = cfg.PILOT.TURN_DOWN_MS;
      t.speedKt = cfg.PILOT.TURN_DOWN_KT;
      t.powerBase = cfg.PILOT.TURN_DOWN_POWER;
    };

    /** The speed (kt) at which the wing stalls, held level power off with the flaps at a notch; null: it never did. */
    function stall(flaps) {
      const b = newBody();
      b.body.placeAirborne({ x: X0, y: 600 + cfg.UNITS.FLOAT_DEPTH_M, z: Z0 }, 0, 90 / cfg.UNITS.KT_PER_MS, b.time);
      b.body.command({ throttle: 0.1, flaps }, 0);
      const ap = primeAutopilot(createAutopilot(), readFlight(b.body.state, b.f));
      let kt = null;
      flyTargets(b, ap, t => {
        t.lateral = 'air';
        t.headingDeg = 0;
        t.bankMaxDeg = 5;
        t.vertical = 'path';
        t.heightM = 600;
        t.vsRefMs = 0;
        t.flaps = flaps;
        t.power = 0.05;
      }, 120, f => {
        if (kt == null && f.stall) kt = round(f.kt);
      });
      return kt;
    }

    function landing(finalM, joinKt) {
      const b = newBody();
      const heightM = finalM * glide;
      b.body.placeAirborne({ x: X0, y: heightM + cfg.UNITS.FLOAT_DEPTH_M, z: Z0 + finalM }, 0, joinKt / cfg.UNITS.KT_PER_MS, b.time);
      b.body.command({ throttle: cfg.AUTOPILOT.POWER_INBOUND, flaps: joinKt > S.INBOUND_KT + 5 ? 0 : 1 }, 0);
      const plan = {
        kind: 'arrive', runway: { x: X0, z: Z0, headingDeg: 0 }, taxi: [{ x: X0, z: Z0 - 3000 }], berthHeadingDeg: 0, cruiseHeightM: heightM,
        place: { x: X0, y: heightM, z: Z0 + finalM, headingDeg: 0, onWater: false },
      };
      const r = { finalM, joinKt };
      let before = null;
      let overPath = 0;
      const tp = flyPlan(b, plan, 600, (f, pilot) => {
        const along = Z0 - f.z;
        if (!f.onWater && along < -300) overPath = Math.max(overPath, f.heightM - -along * glide);
        if (r.touchM == null && f.onWater) {
          Object.assign(r, { touchM: round(along, 0), touchKt: round(before.kt), touchVsMs: round(before.vs, 2), touchPitchDeg: round(before.pitch) });
        }
        if (!f.onWater) before = { kt: f.kt, vs: f.vsMs, pitch: f.pitchDeg };
        if (r.thresholdKt == null && along > -150) r.thresholdKt = round(f.kt);
        if (r.touchM != null && pilot.pilot.phase === 'taxi') {
          r.rolloutEndM = round(along, 0);
          return true;
        }
        return pilot.pilot.wentAround;
      });
      r.highOverPathM = round(overPath, 0);
      if (r.touchM != null && r.rolloutEndM != null) r.runM = r.rolloutEndM - r.touchM;
      if (tp.pilot.wentAround) r.wentAround = true;
      if (b.state.crashed) r.crashed = b.state.crashed;
      return r;
    }

    function taxi() {
      const b = newBody();
      b.body.placeOnWater({ x: X0, z: Z0 }, 0, b.time);
      const ap = primeAutopilot(createAutopilot(), readFlight(b.body.state, b.f));
      const water = headingDeg => t => {
        t.lateral = 'water';
        t.headingDeg = headingDeg;
        t.bankMaxDeg = 0;
        t.flaps = 0;
        t.vertical = 'taxi';
        t.engine = true;
        t.speedBy = 'taxi';
        t.taxiMs = S.TAXI_MS;
      };
      flyTargets(b, ap, water(0), 40);
      const r = { ms: round(b.f.gsMs, 2), throttle: round(b.f.throttle, 2) };
      const x0 = b.f.x;
      let wide = 0;
      let turnS = null;
      flyTargets(b, ap, water(180), 90, (f, s) => {
        wide = Math.max(wide, Math.abs(f.x - x0));
        if (turnS == null && Math.abs(((f.headingDeg - 180 + 540) % 360) - 180) < 8) turnS = s;
      });
      Object.assign(r, { halfTurnWidthM: round(wide, 0), halfTurnS: round(turnS == null ? -1 : turnS) });
      if (b.state.crashed) r.crashed = b.state.crashed;
      return r;
    }

    try {
      const banks = [25, 30, cfg.PILOT.FERRY_BANK_MAX_DEG, cfg.AVOID.BANK_DEG];
      return {
        type: spec.type, massKg, fit: kind.fit,
        stallKt: { clean: stall(0), flaps15: stall(1), flaps30: stall(2) },
        takeoff: takeoff(),
        level: banks.map(bank => steady(bank, S.CRUISE_KT, 800, level)),
        climb: [0, 30, cfg.PILOT.FERRY_BANK_MAX_DEG].map(bank => steady(bank, S.CLIMB_CLEAN_KT, 300, climbing)),
        pathClimb: [0, cfg.PILOT.FERRY_BANK_MAX_DEG].map(bank => steady(bank, S.CRUISE_KT, 300, pathUp)),
        descent: steady(0, S.CRUISE_KT, 2500, down),
        turnDown: [30, cfg.PILOT.FERRY_BANK_MAX_DEG].map(bank => steady(bank, cfg.PILOT.TURN_DOWN_KT, 2500, turnDown)),
        landing: [landing(3000, S.INBOUND_KT), landing(1500, S.INBOUND_KT), landing(1500, S.CRUISE_KT), landing(3000, S.CRUISE_KT)],
        taxi: taxi(),
      };
    } finally {
      window.terrainHeight = realTerrain;
    }
  })();
}

/** The result, one line a measurement. */
function compact(result) {
  const line = v => JSON.stringify(v).replace(/"/g, '').replace(/,/g, ', ');
  const out = [];
  for (const [key, value] of Object.entries(result)) {
    if (Array.isArray(value)) value.forEach(item => out.push(key + ' ' + line(item)));
    else out.push(key + ' ' + line(value));
  }
  return out.join('\n');
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const game = await launchGame();
  try {
    await game.startTask('free', { seed: 7 });
    const result = await game.evaluate(measureInPage, o);
    console.log(compact(result));
  } finally {
    await game.close();
  }
}

main();
