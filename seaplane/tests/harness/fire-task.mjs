/**
 * tests/harness/fire-task.mjs: a hidden test task with a spot fire and a tank, for the tests of the water drop
 * (the drop model, its splash, its feedback, the drop replay) that need a fire without a whole Water bomber job.
 *
 * The game has no such task: the Water bomber is a job of the work game (js/features/career/skill-view.js), and
 * tests/e2e/career-skills.test.js covers the job. This task drives the same core code the job does
 * (sim.world.addFireDrop, js/core/fire-drop.js) and nothing else.
 *
 * installFireTask runs in the page before the game loads (tests/harness/game.mjs adds it to every page) and only
 * defines window.__registerFireTask(); nothing is registered until a test calls it (Game.startTask('fire') does).
 * The registered task has the id 'fire' and gives the fire and the tank as task.fire, task.tank, task.phase,
 * task.drops, task.drop and task.lastDrop.
 */
export function installFireTask() {
  window.__registerFireTask = () => {
    const sim = window.SeaplaneSim;
    if (sim.tasks.some(t => t.id === 'fire')) return;
    const task = {
      id: 'fire',
      title: 'Test fire',
      hidden: true,
      fd: null,
      start(ctx) {
        const home = sim.plane.pos;
        let land = null;
        for (let k = 0; k < 5 && !land; k++) land = ctx.world.findLand(home.x, home.z, 1800 + k * 500, 3800 + k * 700, 25, 240, ctx.rand);
        if (!land) land = { x: 1800, z: -2000 };
        this.t0 = null;
        this.fd = sim.world.addFireDrop({ x: land.x, z: land.z, onDrop: drop => this.onDrop(ctx, drop) });
      },
      update(ctx, dt) {
        const fd = this.fd;
        if (this.t0 == null && ctx.plane.airTime > 0.5) this.t0 = ctx.time;
        fd.update(dt);
        if (fd.phase === 'fly') {
          ctx.objective('Water bomber · drop', fd.cue(), null);
          ctx.action('DROP', () => fd.release());
        } else {
          ctx.objective('Water bomber · scoop', 'Skim the water on the step above 41 kt to fill the tank.', fd.tank);
          ctx.action(null);
        }
        ctx.target(fd.fire.group.position, 'Fire');
      },
      onDrop(ctx, drop) {
        if (!drop.out) {
          ctx.toast(drop.verdict.text);
          return;
        }
        ctx.complete(drop.drops === 1 ? 'Direct hit. The spot fire is out.' : 'The spot fire is out.', [
          ['Miss distance', Math.round(drop.verdict.miss.distM) + ' m'],
          ['Drops', String(drop.drops)],
        ]);
      },
      end(ctx) {
        if (this.fd) this.fd.dispose();
        ctx.action(null);
      },
    };
    for (const key of ['fire', 'tank', 'phase', 'drops', 'drop', 'lastDrop']) {
      Object.defineProperty(task, key, {
        get() {
          return this.fd ? this.fd[key] : null;
        },
        set(value) {
          this.fd[key] = value;
        },
      });
    }
    sim.registerTask(task);
  };
}
