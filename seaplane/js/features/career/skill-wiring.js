// Special jobs (PLAN 1.2) wired to the sim: what a board may offer at a dock, the plans made for them (sights by
// the missions feature through its 'missions' service, never an import; the outpost pier and the fire by the core's
// terrain search), and a special job's progress in flight (the sightseers' comfort and the sights shown, the stop at
// an outpost pier, the scooping and dropping on a fire). A rescue's survivors are rescue-wiring.js. Wiring only:
// the jobs and their rules are skill-model.js, what shows in the world and on the map skill-view.js.
import {
  BOMBER_GROUND_MAX_M, BOMBER_GROUND_MIN_M, BOMBER_MAX_M, BOMBER_MIN_M, OUTPOST_BERTH_M, OUTPOST_FROM_SHORE_M, OUTPOST_MAX_M, OUTPOST_MIN_M,
  OUTPOST_NAMES, OUTPOST_STOP_M, SKILL_PLAN_SALT, WORK_TASK_ID,
} from './config.js';
import { hashString, mixSeed, pick, seededRandom } from './rand-model.js';
import { BOARD_SKILL_KINDS, noteDrop, seeSights, stageOf, stoppedNear } from './skill-model.js';
import { waitingAtOrigin } from './passengers-model.js';
import { createSkillView } from './skill-view.js';

/** A passenger complains only about a landing that cost at least this much comfort (points). */
const WINCE_POINTS = 1;
const FIRE_NAME = 'Spot fire';
const DROP_LABEL = 'DROP';
/** Plans kept for the cards read (hours of boards: a card is posted for minutes). */
const PLANS_KEPT = 600;

/**
 * getWork(): the journey (work-model.js; its `job` is read live). Returns { boardSkills(dock), update(dt) -> true
 * when the job moved on by itself (a drop landed: save, and see whether it is done), onLanding(landing),
 * stoppedAtSpot(job), pierDeck(job), comfort(), bomber(), action(), hide() }.
 */
export function createSkills(sim, getWork) {
  const plane = sim.plane;
  const missions = () => sim.service('missions');
  /**
   * Plans by card (its id, kind and destination: the same card always gets the same plan; a card whose destination
   * changed, a place found or a slot more on the board, is planned anew). The oldest go once PLANS_KEPT are kept:
   * boards post new cards as played time goes on (posting-model.js), and the cards read are the newest.
   */
  const plans = new Map();
  const view = createSkillView(sim, onDrop);
  const shown = { jobId: null, stage: -1 };
  let smooth = null;
  let smoothJobId = null;
  let moved = false;

  /* ---- boards ---- */

  /** The kinds a board may offer: a scenic tour needs the missions feature (its sights and its passengers). */
  function kindsHere() {
    return BOARD_SKILL_KINDS.filter(kind => kind !== 'scenic' || missions());
  }

  function planScenic(job, rand) {
    const sights = missions().planSights(job.origin, job.dest, rand);
    return sights && sights.length ? { sights } : null;
  }

  /** An outpost pier on a shore in reach: its deck runs out from the land, the berth lies off its seaward end. */
  function planPier(job, dock, rand) {
    const spot = sim.world.findShoreWater(dock.x, dock.z, OUTPOST_MIN_M, OUTPOST_MAX_M, rand);
    if (!spot) return null;
    const toShoreX = Math.cos(spot.shoreAng);
    const toShoreZ = Math.sin(spot.shoreAng);
    const out = Math.max(0, spot.shoreDist - OUTPOST_FROM_SHORE_M);
    const x = spot.pos.x + toShoreX * out;
    const z = spot.pos.z + toShoreZ * out;
    return {
      pier: {
        id: 'outpost/' + job.id,
        name: pick(rand, OUTPOST_NAMES),
        x,
        z,
        facing: Math.atan2(toShoreX, toShoreZ),
        berth: { x: x - toShoreX * OUTPOST_BERTH_M, z: z - toShoreZ * OUTPOST_BERTH_M },
      },
    };
  }

  function planFire(job, dock, rand) {
    const spot = sim.world.findLand(dock.x, dock.z, BOMBER_MIN_M, BOMBER_MAX_M, BOMBER_GROUND_MIN_M, BOMBER_GROUND_MAX_M, rand);
    return spot ? { fire: { id: 'fire/' + job.id, name: FIRE_NAME, x: spot.x, z: spot.z } } : null;
  }

  function makePlan(kind, job, dock) {
    const rand = seededRandom(mixSeed(hashString(job.id), SKILL_PLAN_SALT));
    if (kind === 'scenic') return planScenic(job, rand);
    return kind === 'supplyrun' ? planPier(job, dock, rand) : planFire(job, dock, rand);
  }

  /** The board model's `skills` input for `dock` (board-model.js). */
  function boardSkills(dock) {
    const plan = (kind, job) => {
      const key = job.id + '\n' + kind + '\n' + job.dest.id;
      if (!plans.has(key)) {
        if (plans.size >= PLANS_KEPT) plans.delete(plans.keys().next().value);
        plans.set(key, makePlan(kind, job, dock));
      }
      return plans.get(key);
    };
    return { kinds: kindsHere(), plan };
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

  /** Has the aircraft flown past this sight? Without the missions feature: at once. */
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
  }

  /** A load of water landed (after its replay, when Drop replay is On). */
  function onDrop(drop) {
    const job = getWork().job;
    if (!job || !job.skill || job.skill.kind !== 'bomber') return;
    noteDrop(job, drop.verdict.strength, drop.out);
    if (!drop.out) sim.ui.toast(drop.verdict.text);
    moved = true;
  }

  /** The world and the map follow the job and its stage. */
  function showJob(job) {
    const jobId = job && job.skill ? job.id : null;
    const stage = stageOf(job);
    if (jobId === shown.jobId && stage === shown.stage) return;
    shown.jobId = jobId;
    shown.stage = stage;
    view.show(jobId ? job : null);
  }

  /** One frame of the work task's flight. -> true when a drop landed on (or by) the fire of the job. */
  function update(dt) {
    const job = getWork().job;
    // the sightseers feel the flying and see the sights once they are aboard
    if (job && job.skill && job.skill.kind === 'scenic' && !plane.crashed && !waitingAtOrigin(job)) followScenic(job, dt);
    showJob(job);
    view.update(dt);
    const was = moved;
    moved = false;
    return was;
  }

  /** A landing with a scenic job aboard: the sightseers feel it. */
  function onLanding(landing) {
    const job = getWork().job;
    if (!job || !job.skill || job.skill.kind !== 'scenic' || waitingAtOrigin(job) || !Number.isFinite(landing.score)) return;
    const passengers = passengersOf(job);
    if (!passengers) return;
    const cost = passengers.land(landing.score);
    job.skill.score = passengers.score();
    if (cost >= WINCE_POINTS) sim.ui.toast('Bump! The sightseers wince (-' + Math.round(cost) + ')');
  }

  /** Is the aircraft stopped at the berth of the job's outpost pier? */
  function stoppedAtSpot(job) {
    return !!job && !!job.skill && job.skill.kind === 'supplyrun' && stoppedNear(plane, job.dest, OUTPOST_STOP_M);
  }

  /** The deck of the outpost pier the aircraft is stopped at (for the missions service), or null. */
  function pierDeck(job) {
    if (!stoppedAtSpot(job)) return null;
    const pier = job.skill.pier;
    return { shape: 'pier', x: pier.x, z: pier.z, facing: pier.facing };
  }

  /** How the sightseers of a scenic job feel: { score, mood, hint }, or null. */
  function comfort() {
    const job = getWork().job;
    if (!job || !job.skill || job.skill.kind !== 'scenic' || smoothJobId !== job.id || !smooth) return null;
    return smooth.report();
  }

  /** The tank and the cue of a bomber job: { scooping, tank (0..1), cue, last }, or null. */
  function bomber() {
    const fire = view.fire();
    if (!fire) return null;
    return { scooping: fire.phase === 'scoop', tank: fire.tank, cue: fire.phase === 'fly' ? fire.cue() : '', last: fire.lastMissText() };
  }

  const dropAction = {
    label: DROP_LABEL,
    run: () => {
      const fire = view.fire();
      if (fire) fire.release();
    },
  };

  /** The button a special job asks for now: DROP with a full tank; else null. */
  function action() {
    const fire = view.fire();
    return fire && fire.phase === 'fly' ? dropAction : null;
  }

  /* ---- a rewind ---- */

  /** The slot a rewind went back to, from its restore until the `rewind` event (the journey is back by then). */
  let wentBackTo = null;

  /** The water in the tank of a bomber job goes back with a rewind (sim.addRewindState); the fire's strength is the job's. */
  const rewindState = {
    create: () => ({ jobId: null, tank: 0, phase: 'scoop', drops: 0 }),
    capture(slot) {
      const fire = view.fire();
      slot.jobId = fire ? view.fireJobId() : null;
      if (!fire) return;
      slot.tank = fire.tank;
      slot.phase = fire.phase;
      slot.drops = fire.drops;
    },
    restore(slot) {
      wentBackTo = slot;
    },
  };

  /**
   * After a rewind the job in the slot is the one of that moment (journey-wiring.js): the world shows it at its stage
   * of then, its fire and tank as they were, and the sightseers' comfort goes on from the score of then.
   */
  function onRewind() {
    const kept = wentBackTo;
    wentBackTo = null;
    if (sim.activeTaskId() !== WORK_TASK_ID) return;
    smoothJobId = null;
    smooth = null;
    moved = false;
    const job = getWork().job;
    shown.jobId = job && job.skill ? job.id : null;
    shown.stage = stageOf(job);
    view.rewound(shown.jobId ? job : null, kept);
  }

  /** The task ends: nothing of the job stays in the world (it shows again on the next update). */
  function hide() {
    view.hide();
    shown.jobId = null;
    shown.stage = -1;
  }

  sim.on('rewind', onRewind);
  sim.addRewindState(rewindState);

  return { boardSkills, update, onLanding, stoppedAtSpot, pierDeck, comfort, bomber, action, hide };
}
