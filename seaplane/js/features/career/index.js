// The game (PLAN 1.2): cabins with names and discovery, and the work loop: pick a job at a dock's board, fly it,
// UNLOAD, get paid; money buys upgrades and aircraft in the hangar. On the way things happen: a distress call, a
// rough engine, a fuel leak. Aircraft the player owns and does not fly can be given to captains of Coast Air, who take
// jobs off the same boards while the player plays and earn them a share. Provides the 'career' service and emits
// 'cabin:discovered', 'job:accepted', 'job:done', 'job:lost', 'career:money', 'career:bought', 'career:call',
// 'rescue:done', 'company:assigned', 'company:released', 'company:delivered' and 'company:lost'
// (docs/ARCHITECTURE.md 4.18). Wiring only: discovery-wiring.js, dock-wiring.js, skill-wiring.js, rescue-wiring.js,
// course-wiring.js, events-wiring.js, mechanic-wiring.js, cargo-wiring.js, transfer-note-wiring.js, journey-wiring.js, company-wiring.js,
// work-ui-wiring.js and work-task.js wire the models and views. The people
// (sightseers, survivors, the mechanic, the dock hands) are the missions feature's, through its 'missions' service.
import { LEVEL_DEFAULT, LEVELS, LEVEL_SETTING_ID, LEVEL_SETTING_LABEL, STORE_KEY, WORK_TASK_ID } from './config.js';
import { nextGoal } from './goal-model.js';
import { capacityOf, flownAircraft, flownType } from './hangar-model.js';
import { discoveredCount, restoreSites, serializeSites } from './sites-model.js';
import { createDiscovery } from './discovery-wiring.js';
import { installDockSocks } from './dock-sock-wiring.js';
import { createCargo } from './cargo-wiring.js';
import { installCourse } from './course-wiring.js';
import { createCompany } from './company-wiring.js';
import { createDocks } from './dock-wiring.js';
import { createEvents } from './events-wiring.js';
import { createJourney } from './journey-wiring.js';
import { createMechanic } from './mechanic-wiring.js';
import { createPassengers } from './passengers-wiring.js';
import { createRescue } from './rescue-wiring.js';
import { createSkills } from './skill-wiring.js';
import { createTransferNotes } from './transfer-note-wiring.js';
import { createWorkUi } from './work-ui-wiring.js';
import { createWorkTask } from './work-task.js';
import { installWorkTotals } from './totals-wiring.js';
import { saveSummary } from './save-summary-model.js';

function copy(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

/** Cabins found, names, the berth the aircraft sits at. */
function discoveryService(discovery) {
  return {
    cabins: discovery.cabins,
    nearestCabin: discovery.nearestCabin,
    isDiscovered: discovery.isDiscovered,
    cabinName: discovery.cabinName,
    berthed: discovery.berthed,
    whenLoaded: discovery.whenLoaded,
  };
}

/** The answers and actions of the work loop. */
function workService(journey, docks, levelId, company) {
  const work = journey.work;

  /** Promise of { dock, jobs } for a dock id ('home' or a cabin id; default: the dock the aircraft is at), or null. */
  function board(dockId) {
    const asked = dockId ? docks.dockById(dockId) : Promise.resolve(journey.working() ? docks.current() : null);
    return asked.then(dock => {
      if (!dock) return null;
      return docks.destinations(dock).then(() => ({ dock: copy(dock), jobs: copy(journey.boardOf(dock)) }));
    });
  }

  return {
    started: () => work.started,
    working: journey.working,
    level: levelId,
    money: () => work.money,
    earn: journey.earn,
    spend: journey.spend,
    job: () => copy(work.job),
    course: () => copy(work.course),
    dock: () => (journey.working() ? copy(docks.current()) : null),
    board,
    accept: journey.accept,
    unload: journey.deliver,
    dropJob: journey.drop,
    hangar: () => Object.assign(copy(work.hangar), {
      plane: flownType(work.hangar), registration: flownAircraft(work.hangar).registration, capacity: capacityOf(work.hangar),
    }),
    freeAircraft: () => copy(company.free()),
    buy: journey.buy,
    fly: company.fly,
    paint: journey.paint,
    goal: () => nextGoal(work.hangar, work.money),
    company: company.describe,
    assign: company.assign,
    takeBack: company.takeBack,
    dismissLoss: company.dismissLoss,
    companyDocks: company.knownDocks,
    lastSlip: () => copy(work.lastSlip),
    call: () => copy(work.call),
    event: () => copy(work.event),
    jobsDone: () => work.jobsDone,
    streak: () => work.streak,
    taskId: WORK_TASK_ID,
    saveSummary,
  };
}

/** The one option of the work mode, in the Settings tab: Work Easy / Normal. -> { id(), level() }. */
function createLevel(sim, onChange) {
  const options = Object.keys(LEVELS).map(value => ({ value, label: LEVELS[value].label }));
  const setting = sim.ui.addSetting({ id: LEVEL_SETTING_ID, label: LEVEL_SETTING_LABEL, options, default: LEVEL_DEFAULT, onChange });
  const id = () => (LEVELS[setting.get()] ? setting.get() : LEVEL_DEFAULT);
  return { id, level: () => LEVELS[id()] };
}

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  const state = restoreSites(sim.store.get(STORE_KEY, null));
  const save = () => sim.store.set(STORE_KEY, serializeSites(state));
  const discovery = createDiscovery(sim, state, save);
  const docks = createDocks(sim, discovery);
  let ui = null;
  const level = createLevel(sim, () => ui && ui.refresh());
  const skills = createSkills(sim, () => state.work);
  const journey = createJourney(sim, state, save, docks, discovery, level.level, skills);
  const actions = { tow: () => false };
  const company = createCompany(sim, journey, docks, discovery);
  ui = createWorkUi(sim, journey, docks, actions, company);
  const rescue = createRescue(sim, journey);
  const events = createEvents(sim, journey, docks, rescue, ui);
  const mechanic = createMechanic(sim, journey, docks, skills);
  const passengers = createPassengers(sim, journey, docks);
  const cargo = createCargo(sim, journey, docks);
  const notes = createTransferNotes(sim, [passengers, rescue, cargo, mechanic], journey.working);
  const task = createWorkTask(sim, { journey, docks, ui, skills, rescue, events, mechanic, passengers, cargo, notes });
  actions.tow = task.tow;
  sim.registerTask(task.def);
  installCourse(sim, journey, docks, discovery);
  installDockSocks(sim);
  installWorkTotals(sim, journey.work, () => discoveredCount(state));
  sim.provide('career', Object.assign(discoveryService(discovery), workService(journey, docks, level.id, company)));
}
