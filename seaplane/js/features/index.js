// Loads every feature. Runs after the core (this is a module script, the core is classic
// scripts), so features find the complete API on `sim`.
// To add a feature: create js/features/<name>/index.js exporting install(sim) and add the
// name below. Features must not import each other; they meet through sim.provide / sim.service
// and events (docs/ARCHITECTURE.md).
import { sim } from '../api/sim.js';
import { installFeatures } from './loader.js';

const FEATURE_NAMES = ['wind', 'atmosphere', 'aircraft', 'flightlog', 'landmarks', 'career', 'missions', 'wildlife', 'traffic', 'debrief', 'school', 'devicemove'];

const features = FEATURE_NAMES.map(name => ({
  name,
  load: () => import(`./${name}/index.js`),
}));

installFeatures(sim, features).then(result => {
  sim.features.loaded = result.loaded;
  sim.features.failed = result.failed;
  sim.features.ready = true;
  sim.emit('features:ready', result);
});
