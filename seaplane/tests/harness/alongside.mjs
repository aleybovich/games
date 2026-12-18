// For the work tests: a freight job's load is carried out by dock hands, who reach the aircraft only with a float
// laid against the dock, and the job is paid when the last piece is on the dock (js/features/career/cargo-wiring.js).
// layAlongside (page side, for game.evaluate) puts the aircraft there; unloadAll presses UNLOAD and waits for the
// pay slip.

/**
 * Page side: the aircraft at rest against a dock, the engine stopped, with `fuelKg` in the tank when given. where:
 * 'home', a cabin id ('cx,cz') or { pier: { x, z, facing } } (an outpost pier, as a supply run's job.skill.pier).
 * -> { x, z, headingDeg }.
 */
export async function layAlongside([where, fuelKg]) {
  const sim = window.SeaplaneSim;
  const cabinM = 3.6; // out from the end of a cabin dock, across it: the float against the dock's head
  const pierAt = [-3.3, -11]; // in an outpost pier's own axes (+z toward the shore): beside its seaward end
  let place = { x: sim.world.home.x, z: sim.world.home.z, headingDeg: sim.world.home.heading * 180 / Math.PI };
  if (where && where.pier) {
    const { x, z, facing } = where.pier;
    const [lx, lz] = pierAt;
    place = { x: x + lx * Math.cos(facing) + lz * Math.sin(facing), z: z - lx * Math.sin(facing) + lz * Math.cos(facing), headingDeg: (-(facing + Math.PI) * 180 / Math.PI + 720) % 360 };
  } else if (where !== 'home') {
    const [cx, cz] = where.split(',').map(Number);
    const record = await sim.world.cabinInChunk(cx, cz);
    // lying along the dock head's water face (across the way out to the water), the float a step from its edge
    place = {
      x: record.dockX + Math.cos(record.waterAngle) * cabinM,
      z: record.dockZ + Math.sin(record.waterAngle) * cabinM,
      headingDeg: (record.waterAngle * 180 / Math.PI + 180 + 360) % 360,
    };
  }
  sim.debug.reset(place);
  sim.debug.setControls({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0 });
  sim.service('aircraft').stopEngine();
  if (fuelKg !== undefined && fuelKg !== null) sim.service('aircraft').setFuel(fuelKg);
  return place;
}

/**
 * Presses UNLOAD and advances until the pay slip of the job is in (the dock hands may carry its load out first),
 * at most `maxS` seconds of the game. -> the slip, or null.
 */
export async function unloadAll(game, maxS = 180) {
  const jobId = await game.evaluate(() => {
    const career = window.SeaplaneSim.service('career');
    const job = career.job();
    window.SeaplaneSim.ui.pressAction();
    return job && job.id;
  });
  const slipOf = id => {
    const slip = window.SeaplaneSim.service('career').lastSlip();
    return slip && slip.jobId === id ? slip : null;
  };
  await game.advance(0.1);
  let slip = await game.evaluate(slipOf, jobId);
  for (let s = 0; s < maxS && !slip; s += 1) {
    await game.advance(1);
    slip = await game.evaluate(slipOf, jobId);
  }
  return slip;
}
