// The plan screen wired to the sim: the job chosen on the board (or the one in the slot), the fuel slider,
// and Go, which takes the job, loads it and buys the fuel. Wiring only: plan-model.js says what to show,
// plan-view.js draws it, fuel-wiring.js sells the fuel.
import { planModel } from './plan-model.js';
import { createPlanView } from './plan-view.js';

const FUEL_REAL = 'real';

/** journey, docks, fuel: journey-wiring.js, dock-wiring.js, fuel-wiring.js. onDone(text) after Go. */
export function createPlanScreen(sim, journey, docks, fuel, onDone) {
  const work = journey.work;
  const chosen = { jobId: null, fuelStopIndex: null };
  const view = createPlanView((x, z) => sim.world.heightAt(x, z), { fuel: setFuel, go });

  /** The chosen job if it is still on this dock's board. */
  function chosenJob(dock) {
    if (work.job || !chosen.jobId) return null;
    const board = journey.boardOf(dock);
    return (board && board.open.find(job => job.id === chosen.jobId)) || null;
  }

  /** The plan-model facts now, or null (not working at a dock, no aircraft systems). */
  function facts() {
    const dock = journey.working() ? docks.current() : null;
    const aircraft = sim.service('aircraft');
    if (!dock || !aircraft) return null;
    const payload = aircraft.payload();
    const wind = sim.service('wind');
    const job = work.job || chosenJob(dock);
    return {
      fuelReal: aircraft.level() === FUEL_REAL,
      dock,
      pump: fuel.pump(dock),
      aboardKg: sim.aircraft.fuelKg,
      capacityKg: aircraft.fuel().capacityKg,
      fuelStopIndex: chosen.fuelStopIndex,
      moneyUsd: work.money,
      massKg: payload.massKg,
      mtowKg: payload.maxTakeoffMassKg,
      crewKg: payload.crewKg,
      cargo: payload.items,
      job,
      jobAboard: !!work.job,
      forecast: wind ? wind.forecast() : null,
    };
  }

  /** The plan now (plan-model.js), or null away from a dock. */
  function model() {
    const now = facts();
    return now && planModel(now, sim.service('aircraft').estimateRun);
  }

  function setFuel(index) {
    chosen.fuelStopIndex = index;
    const now = model();
    if (now) view.update(now);
  }

  /** Back to nothing chosen and the suggested fuel. */
  function reset() {
    chosen.jobId = null;
    chosen.fuelStopIndex = null;
  }

  /** A job from the board to plan (null: none, fuel only). */
  function choose(jobId) {
    chosen.jobId = jobId || null;
    chosen.fuelStopIndex = null;
  }

  function goText(job, bought) {
    const parts = [];
    if (job) parts.push('Loaded: ' + job.goods + ' for ' + job.dest.name);
    if (bought) parts.push('fuel ' + Math.round(bought.kg) + ' kg');
    return parts.join(' · ');
  }

  /** Go: takes the chosen job (it loads), buys the planned fuel, and goes back to the flight. */
  function go() {
    const plan = model();
    if (!plan) return;
    let job = null;
    if (!work.job && chosen.jobId) {
      job = journey.accept(chosen.jobId);
      if (!job) {
        reset();
        onDone('That job has gone', false);
        return;
      }
    }
    const bought = plan.fuel.buyKg > 0 ? fuel.buy(plan.fuel.buyKg) : null;
    reset();
    onDone(goText(job, bought), true);
  }

  /** Puts the plan screen into `container` (the Work tab's pane); false when there is no plan here. */
  function render(container) {
    const now = model();
    if (!now) return false;
    container.append(view.element);
    view.update(now);
    return true;
  }

  return { render, choose, reset, model, go, chosenJobId: () => chosen.jobId };
}
