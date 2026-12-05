// Work mode (PLAN 1.2). W1: cabins with names and discovery; W2: the work loop (the `career` task,
// money, the game clock, boards at every dock, one job at a time, the pay slip, save and resume); W3:
// fuel priced by place, upkeep, the plan screen, the range ring, fuel by boat, the Work economy setting.
// Provides the 'career' service and emits 'cabin:discovered', 'job:accepted', 'job:done', 'job:lost'
// and 'career:money' (docs/ARCHITECTURE.md 4.18 to 4.20). Wiring only: discovery-wiring.js,
// dock-wiring.js, economy-wiring.js, journey-wiring.js, costs-wiring.js, fuel-wiring.js,
// work-ui-wiring.js (with plan-wiring.js) and work-task.js wire the models and views.
import { STORE_KEY, WORK_TASK_ID } from './config.js';
import { hourOfDay, dayNumber } from './clock-model.js';
import { clockText } from './format-model.js';
import { restoreSites, serializeSites } from './sites-model.js';
import { createDiscovery } from './discovery-wiring.js';
import { createDocks } from './dock-wiring.js';
import { createCosts } from './costs-wiring.js';
import { createEconomy } from './economy-wiring.js';
import { createFuel } from './fuel-wiring.js';
import { createJourney } from './journey-wiring.js';
import { createWorkUi } from './work-ui-wiring.js';
import { createWorkTask } from './work-task.js';

function copy(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

/** The W1 answers: cabins found, names, the berth the aircraft sits at. */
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

/** The W2 answers and actions of the work loop. */
function workService(journey, docks) {
  const work = journey.work;

  function clock() {
    const hour = hourOfDay(work.clockH);
    return { hours: work.clockH, hourOfDay: hour, day: dayNumber(work.clockH), text: clockText(hour) };
  }

  /** Promise of { dock, open, gone } for a dock id ('home' or a cabin id; default: the dock the aircraft is at), or null. */
  function board(dockId) {
    const asked = dockId ? docks.dockById(dockId) : Promise.resolve(journey.working() ? docks.current() : null);
    return asked.then(dock => {
      if (!dock) return null;
      return docks.destinations(dock).then(() => Object.assign({ dock: copy(dock) }, journey.boardOf(dock)));
    });
  }

  return {
    started: () => work.started,
    working: journey.working,
    money: () => work.money,
    earn: journey.earn,
    spend: journey.spend,
    clock,
    job: () => copy(work.job),
    dock: () => (journey.working() ? copy(docks.current()) : null),
    board,
    accept: journey.accept,
    unload: journey.deliver,
    dropJob: journey.drop,
    slips: () => copy(work.slips),
    taskId: WORK_TASK_ID,
  };
}

/** The W3 answers and actions: economy, fuel, costs and the plan. */
function costService(economy, fuel, costs, ui) {
  return {
    economy: economy.level,
    pump: () => copy(fuel.pump()),
    buyFuel: kg => copy(fuel.buy(kg)),
    range: () => fuel.rangeNow(),
    callBoat: () => copy(fuel.callBoat()),
    boatOffered: fuel.boatOffered,
    costs: costs.ledger,
    plan: jobId => {
      if (jobId !== undefined) ui.plan.choose(jobId);
      return copy(ui.plan.model());
    },
  };
}

/** Called once by js/features/index.js with the public API (docs/ARCHITECTURE.md). */
export function install(sim) {
  const state = restoreSites(sim.store.get(STORE_KEY, null));
  const save = () => sim.store.set(STORE_KEY, serializeSites(state));
  const discovery = createDiscovery(sim, state, save);
  const docks = createDocks(sim, discovery);
  let ui = null;
  const economy = createEconomy(sim, () => ui && ui.refresh());
  const journey = createJourney(sim, state, save, docks, economy);
  const costs = createCosts(sim, journey, economy);
  const fuel = createFuel(sim, journey, docks, economy);
  ui = createWorkUi(sim, journey, docks, fuel);
  sim.registerTask(createWorkTask(sim, journey, docks, ui, fuel));
  sim.provide('career', Object.assign(discoveryService(discovery), workService(journey, docks), costService(economy, fuel, costs, ui)));
}
