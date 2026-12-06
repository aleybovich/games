// Skill jobs (PLAN 1.2, row WF) wired to the sim: what a board may offer at a dock, the plans the missions
// feature makes for them (through its 'missions' service: never an import), and a skill job's progress in
// flight (the sightseers' comfort and the sights shown, the pickup, the stop at a short lake's buoy). Wiring only:
// the jobs and their rules are skill-model.js, what shows in the world and on the map skill-view.js.
import { BERTHLESS_STOP_M, SKILL_PLAN_SALT } from './config.js';
import { hashString, mixSeed, seededRandom } from './rand-model.js';
import { pickLake, pickUp, routeMiddle, seeSights, stageOf, stoppedNear } from './skill-model.js';
import { createSkillView } from './skill-view.js';

/** A passenger complains only about a landing that cost at least this much comfort (points). */
const WINCE_POINTS = 1;
const ALL_KINDS = ['scenic', 'rescue', 'shortlake'];

/**
 * getWork(): the journey (work-model.js; its `job` is read live). Returns { boardSkills(dock), update(dt, timeS)
 * -> true when the load aboard should change (the person was picked up), onLanding(landing), stoppedAtSpot(job),
 * comfort() -> { score, mood, hint } of a scenic job's sightseers or null, hide() }.
 */
export function createSkills(sim, getWork) {
  const plane = sim.plane;
  const missions = () => sim.service('missions');
  /** Plans by job id (the same card always gets the same plan); short lakes by dock id. */
  const plans = new Map();
  const lakes = new Map();
  const view = createSkillView(sim, missions);
  const shown = { jobId: null, stage: -1, coming: false };
  let smooth = null;
  let smoothJobId = null;

  /* ---- boards ---- */

  function lakesNear(dock) {
    if (!lakes.has(dock.id)) lakes.set(dock.id, missions().shortLakes({ x: dock.x, z: dock.z }));
    return lakes.get(dock.id);
  }

  /** The kinds a board at `dock` may offer: none without the missions feature, short lakes only where there are some. */
  function kindsAt(dock) {
    if (!missions()) return [];
    return ALL_KINDS.filter(kind => kind !== 'shortlake' || lakesNear(dock).length > 0);
  }

  function makePlan(kind, job, dock, usedIds) {
    const service = missions();
    const rand = seededRandom(mixSeed(hashString(job.id), SKILL_PLAN_SALT));
    if (kind === 'scenic') return { sights: service.planSights(job.origin, job.dest, rand) };
    if (kind === 'rescue') {
      const pickup = service.planPickup(routeMiddle(job), rand);
      return pickup ? { pickup } : null;
    }
    const lake = pickLake(lakesNear(dock), job.origin, usedIds, rand);
    return lake ? { lake } : null;
  }

  /** The board model's `skills` input for `dock` (board-model.js). */
  function boardSkills(dock) {
    const plan = (kind, job, usedIds) => {
      if (!plans.has(job.id)) plans.set(job.id, makePlan(kind, job, dock, usedIds));
      return plans.get(job.id);
    };
    return { kinds: kindsAt(dock), plan };
  }

  /* ---- in flight ---- */

  /** The sightseers of the scenic job in the slot, followed from the comfort saved with it. */
  function passengersOf(job) {
    const service = missions();
    if (!service) return null;
    if (smoothJobId !== job.id) {
      smooth = service.smoothness(job.skill.score);
      smoothJobId = job.id;
    }
    return smooth;
  }

  /** Has the aircraft flown past this sight (the scenic flight's rule)? Without the missions feature: at once. */
  function seenNow(point) {
    const service = missions();
    return !service || service.sightSeen(point, plane.pos);
  }

  function followScenic(job, dt) {
    const passengers = passengersOf(job);
    if (passengers) {
      passengers.feel(plane, dt);
      job.skill.score = passengers.score();
    }
    const seen = seeSights(job, seenNow);
    if (seen) sim.ui.toast('✓ ' + seen.name + ': the sightseers loved it');
    return false;
  }

  function followRescue(job) {
    if (job.skill.aboard || shown.jobId !== job.id) return false;
    const service = missions();
    const there = service ? service.atPickup(plane, job.skill.pickup) : stoppedNear(plane, job.skill.pickup, BERTHLESS_STOP_M);
    if (there) view.boardParty();
    if (there && !shown.coming) {
      shown.coming = true;
      if (!view.partyAboard()) sim.ui.toast('They have seen you: hold still while they row over');
    }
    if (!shown.coming || !view.partyAboard()) return false;
    pickUp(job);
    sim.ui.toast('Aboard: ' + job.goods + '. Now to ' + job.dest.name);
    return true;
  }

  /** The world and the map follow the job and its stage. */
  function showJob(job, timeS) {
    const jobId = job && job.skill ? job.id : null;
    const stage = stageOf(job);
    if (jobId !== shown.jobId || stage !== shown.stage) {
      shown.jobId = jobId;
      shown.stage = stage;
      shown.coming = false;
      view.show(jobId ? job : null);
    }
    view.update(timeS);
  }

  /** One frame of the work task's flight. -> true when the person of a rescue came aboard (the load changes). */
  function update(dt, timeS) {
    const job = getWork().job;
    let loadChanged = false;
    if (job && job.skill && !plane.crashed) {
      if (job.skill.kind === 'scenic') followScenic(job, dt);
      if (job.skill.kind === 'rescue') loadChanged = followRescue(job);
    }
    showJob(job, timeS);
    return loadChanged;
  }

  /** A landing with a scenic job aboard: the sightseers feel it. */
  function onLanding(landing) {
    const job = getWork().job;
    if (!job || !job.skill || job.skill.kind !== 'scenic' || !Number.isFinite(landing.score)) return;
    const passengers = passengersOf(job);
    if (!passengers) return;
    const cost = passengers.land(landing.score);
    job.skill.score = passengers.score();
    if (cost >= WINCE_POINTS) sim.ui.toast('Bump! The sightseers wince (-' + Math.round(cost) + ')');
  }

  /** Is the aircraft stopped at the buoy of the job's berthless destination? */
  function stoppedAtSpot(job) {
    if (!job || !job.dest.berthless) return false;
    const service = missions();
    return service ? service.atLakeStop(plane, job.dest) : stoppedNear(plane, job.dest, BERTHLESS_STOP_M);
  }

  /** How the sightseers of a scenic job feel: { score, mood, hint }, or null. */
  function comfort() {
    const job = getWork().job;
    if (!job || !job.skill || job.skill.kind !== 'scenic' || smoothJobId !== job.id || !smooth) return null;
    return smooth.report();
  }

  /** The task ends: nothing of the job stays in the world (it shows again on the next update). */
  function hide() {
    view.hide();
    shown.jobId = null;
    shown.stage = -1;
    shown.coming = false;
  }

  return { boardSkills, update, onLanding, stoppedAtSpot, comfort, hide };
}
