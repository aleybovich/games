// The work mode's totals in the logbook: jobs flown, money earned, cabins found. Wiring only: the figures
// are the journey's and the discoveries' own (goal-model.js workTotals says what to show); the flight log
// reads them through its addTotal whenever the Logbook tab is drawn, so nothing is counted twice.
import { workTotals } from './goal-model.js';

const FLIGHTLOG = 'flightlog';

/** work: the journey (work-model.js); cabinCount(): how many cabins are found. */
export function installWorkTotals(sim, work, cabinCount) {
  const facts = () => ({
    started: work.started, jobsDone: work.jobsDone, earnedUsd: work.earnedUsd, cabins: cabinCount(),
    captains: work.company.captains.length, companyUsd: work.company.earnedUsd,
  });

  /** One logbook box per total; each reads its own line of workTotals() when asked. */
  function register(flightlog) {
    if (!flightlog || typeof flightlog.addTotal !== 'function') return;
    workTotals(facts()).forEach((total, index) => {
      flightlog.addTotal({ id: total.id, label: total.label, value: () => workTotals(facts())[index].value });
    });
  }

  // the flight log may be installed after this feature, or not at all (PLAN rule 4)
  register(sim.service(FLIGHTLOG));
  sim.on('service:added', added => {
    if (added.name === FLIGHTLOG) register(sim.service(FLIGHTLOG));
  });
}
