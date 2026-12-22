// The game's screens wired to the sim: the Work tab, which is the menu's main section (the board, the hangar or Coast Air,
// the job, the menu's Start button), the HUD chip and the pay slip. Wiring only: menu-model.js says what to show, board-view.js,
// hangar-view.js and hud-view.js draw it; the Company view is company-wiring.js's.
import { SLIP_SHOW_S, WORK_TAB_ID, WORK_TAB_TITLE, WORK_TASK_ID } from './config.js';
import { renderBoard, renderWorkPane } from './board-view.js';
import { renderHangar } from './hangar-view.js';
import { money } from './format-model.js';
import { createMoneyChip, createSlipCard } from './hud-view.js';
import { acceptedText, boughtText, hangarModel, paneModel, startLabel } from './menu-model.js';

const CHIP_SLOT = 'bottom-left';
const CHIP_ID = 'career-money';
const SLIP_SLOT = 'card'; // under the task card (css/base.css)
const SLIP_ID = 'career-slip';
const NOTE_OWNER = 'career';

/**
 * journey, docks: journey-wiring.js, dock-wiring.js; actions: { tow() } filled in by index.js once the
 * task exists; company: company-wiring.js (its render(pane, refresh), fly(id)). Returns { setChip, hideSlip, refresh, openBoard }.
 */
export function createWorkUi(sim, journey, docks, actions, company) {
  const work = journey.work;
  const plane = sim.plane;
  const chip = createMoneyChip();
  const slip = createSlipCard();
  let chipWidget = null;
  let slipWidget = null;
  let slipLeftS = 0;
  /** The Work tab shows the board, the hangar or the company. */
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
      nextPostInS: dock ? journey.nextPostInS(dock) : null,
      moneyUsd: work.money,
      jobsDone: work.jobsDone,
      streak: work.streak,
      where: work.where,
      nearestDock: docks.nearest(x, z),
      lastDock: work.lastDock,
      lastSlip: work.lastSlip,
      hangar: work.hangar,
    };
  }

  /** Take: the job is loaded and the flight goes on (the objective shows the way). */
  function accept(jobId) {
    const job = journey.accept(jobId);
    if (!job) {
      section.refresh();
      return;
    }
    sim.ui.closeMenu();
    sim.ui.toast(acceptedText(job));
  }

  function drop() {
    if (journey.drop()) sim.ui.toast('Job handed back');
    section.refresh();
  }

  /** The tow: the toast says what it charged (all the money there was, when that was less than the price). */
  function tow() {
    const done = actions.tow();
    if (!done) return;
    sim.ui.closeMenu();
    sim.ui.toast('Towed to ' + (work.lastDock ? work.lastDock.name : 'the dock') + ' · ' + money(-done.paidUsd));
  }

  function showView(id) {
    view = id;
    section.refresh();
  }

  /** Buy or Fly in the hangar: the aircraft is refitted at once; the list shows the new state. done: the note, or a function of the id giving it. */
  function hangarAction(act, done) {
    return id => {
      if (!act(id)) sim.ui.toast(typeof done === 'function' ? done(id) : done);
      section.refresh();
    };
  }

  function render(container) {
    const now = facts();
    const model = paneModel(now);
    const pane = renderWorkPane(container, model, view, showView);
    if (view === 'hangar' && work.started) {
      const actions = {
        buy: hangarAction(journey.buy, id => boughtText(work.hangar, id)),
        fly: hangarAction(company.fly, 'Ready to fly'),
        use: hangarAction(journey.paint, 'Painted'),
      };
      renderHangar(pane, hangarModel(work.hangar, Object.assign({ company: work.company }, journey.hangarFacts())), actions);
      return;
    }
    if (view === 'company' && work.started) {
      company.render(pane, () => section.refresh());
      return;
    }
    renderBoard(pane, model, { accept, drop, tow });
    // the destinations of a dock come from the terrain worker: draw the board again once they are in
    if (now.working && now.dock && !now.board) docks.destinations(now.dock).then(() => section.refresh());
  }

  const section = sim.ui.addMenuSection({
    id: WORK_TAB_ID,
    title: WORK_TAB_TITLE,
    main: true,
    render,
    start: {
      label: () => startLabel(work.started, journey.working()),
      run: () => sim.startTask(WORK_TASK_ID),
    },
  });

  /** BOARD: saved (a board visit) and the menu opens on the Work tab's board, the flight paused behind it. */
  function openBoard() {
    view = 'board';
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
    slip.show(done.slip, done.money);
    if (!slipWidget) slipWidget = sim.ui.addHudWidget({ id: SLIP_ID, slot: SLIP_SLOT, element: slip.element });
    slipLeftS = SLIP_SHOW_S;
  }

  function hideSlip() {
    slip.hide();
    if (slipWidget) slipWidget.remove();
    slipWidget = null;
    slipLeftS = 0;
  }

  /** The slip goes after SLIP_SHOW_S of flight (sim time, so tests and pauses see it as the pilot does). */
  function onFrame(dt) {
    if (!slip.shown() || sim.mode() !== 'fly') return;
    slipLeftS -= dt;
    if (slipLeftS <= 0) hideSlip();
  }

  /** On the crash screen: what each way out does and costs, in one line. A rewind takes the whole world back. */
  function crashNote() {
    const where = work.lastDock ? work.lastDock.name : 'the last dock';
    const lost = work.job ? ' and the job is lost' : '';
    return 'Work: Rewind puts everything back as it was, or be towed to ' + where + ': repairs '
      + money(journey.repairUsd()) + lost + '.';
  }

  function onResult(result) {
    hideSlip();
    if (result.crashed && journey.working()) sim.ui.resultNote(NOTE_OWNER, crashNote());
  }

  sim.ui.tapToClose(slip.element, hideSlip);
  sim.on('job:done', showSlip);
  sim.on('frame', onFrame);
  sim.on('menu:open', hideSlip);
  sim.on('rewind', hideSlip); // the delivery it tells of may be one not made yet
  sim.on('result:show', onResult);

  return { setChip, hideSlip, refresh: () => section.refresh(), openBoard };
}
