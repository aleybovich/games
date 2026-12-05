// The work mode's screens wired to the sim: the Work tab (Board | Plan, job, Start button), the HUD chip
// and the pay slip. Wiring only: menu-model.js says what to show, board-view.js and hud-view.js draw it,
// plan-wiring.js runs the plan screen.
import { SLIP_SHOW_S, WORK_TAB_ID, WORK_TAB_TITLE, WORK_TASK_ID } from './config.js';
import { renderWorkPane } from './board-view.js';
import { createMoneyChip, createSlipCard } from './hud-view.js';
import { paneModel, startLabel } from './menu-model.js';
import { createPlanScreen } from './plan-wiring.js';

const CHIP_SLOT = 'bottom-left';
const CHIP_ID = 'career-money';

/** journey, docks, fuel: journey-wiring.js, dock-wiring.js, fuel-wiring.js. Returns { setChip, hideSlip, refresh, openBoard, plan }. */
export function createWorkUi(sim, journey, docks, fuel) {
  const work = journey.work;
  const plane = sim.plane;
  const chip = createMoneyChip();
  const slip = createSlipCard();
  const plan = createPlanScreen(sim, journey, docks, fuel, planDone);
  let chipWidget = null;
  let slipLeftS = 0;
  /** The Work tab shows the board or the plan screen. */
  let view = 'board';

  /* ---- the Work tab ---- */

  function facts() {
    const working = journey.working();
    const dock = working ? docks.current() : null;
    const x = working ? plane.pos.x : (work.where ? work.where.x : docks.home.x);
    const z = working ? plane.pos.z : (work.where ? work.where.z : docks.home.z);
    return {
      started: work.started,
      working,
      x,
      z,
      dock,
      job: work.job,
      board: dock ? journey.boardOf(dock) : null,
      moneyUsd: work.money,
      clockH: work.clockH,
      jobsDone: work.jobsDone,
      where: work.where,
      nearestDock: docks.nearest(x, z),
      lastSlip: work.slips[0] || null,
      view,
      pump: dock ? fuel.pump(dock) : null,
      fuelReal: fuel.fuelReal(),
      windText: windText(),
    };
  }

  function windText() {
    const wind = sim.service('wind');
    const forecast = wind && wind.forecast();
    return forecast && forecast.text ? 'Wind ' + forecast.text : null;
  }

  function showView(id) {
    view = id;
    if (id === 'board') plan.reset();
    section.refresh();
  }

  /** A card's Plan button: that job on the plan screen. */
  function choose(jobId) {
    plan.choose(jobId);
    showView('plan');
  }

  /** After Go: back to the flight (the objective shows the way), or the board again when the job had gone. */
  function planDone(text, ok) {
    view = 'board';
    if (!ok) {
      section.refresh();
      if (text) sim.ui.toast(text);
      return;
    }
    sim.ui.closeMenu();
    if (text) sim.ui.toast(text);
  }

  function drop() {
    const job = journey.drop();
    if (job) sim.ui.toast('Job handed back');
    section.refresh();
  }

  function render(container) {
    const now = facts();
    renderWorkPane(container, paneModel(now), { accept: choose, drop, view: showView, renderPlan: pane => plan.render(pane) });
    // the destinations of a dock come from the terrain worker: draw the board again once they are in
    if (now.working && now.dock && !now.board) docks.destinations(now.dock).then(() => section.refresh());
  }

  const section = sim.ui.addMenuSection({
    id: WORK_TAB_ID,
    title: WORK_TAB_TITLE,
    render,
    start: {
      label: () => startLabel(work.started, journey.working()),
      run: () => sim.startTask(WORK_TASK_ID),
    },
  });

  /** BOARD: saved (a board visit) and the menu opens on the Work tab, the flight paused behind it. */
  function openBoard() {
    view = 'board';
    plan.reset();
    journey.saveHere();
    sim.ui.openMenu(WORK_TAB_ID);
  }

  /* ---- HUD ---- */

  /** The chip with text, or none (null). */
  function setChip(text) {
    if (text == null) {
      if (chipWidget) chipWidget.remove();
      chipWidget = null;
      return;
    }
    chip.set(text);
    if (!chipWidget) chipWidget = sim.ui.addHudWidget({ id: CHIP_ID, slot: CHIP_SLOT, element: chip.element });
  }

  /** job:done: the pay slip for a few seconds. */
  function showSlip(done) {
    sim.ui.banner(null); // a "cabin found" banner would sit on top of it
    slip.show(done.slip, done.money);
    slipLeftS = SLIP_SHOW_S;
  }

  function hideSlip() {
    slip.hide();
    slipLeftS = 0;
  }

  /** The slip goes after SLIP_SHOW_S of flight (sim time, so tests and pauses see it as the pilot does). */
  function onFrame(dt) {
    if (!slip.shown() || sim.mode() !== 'fly') return;
    slipLeftS -= dt;
    if (slipLeftS <= 0) hideSlip();
  }

  sim.on('job:done', showSlip);
  sim.on('frame', onFrame);
  sim.on('menu:open', hideSlip);
  sim.on('result:show', hideSlip);

  return { setChip, hideSlip, refresh: () => section.refresh(), openBoard, plan };
}
