// Installs features one after another and keeps a failure in one from touching the rest.
// Pure: the caller supplies the loaders, so this is unit-tested without a browser.

function logFeatureError(name, err) {
  console.error(`[features] "${name}" failed and was skipped:`, err);
}

/**
 * features: [{ name, load }] where load() resolves to a module exporting install(sim).
 * All modules are fetched in parallel, then installed in list order (so services
 * appear in a predictable order). Returns { loaded: [names], failed: [names] }.
 */
export async function installFeatures(sim, features, reportError = logFeatureError) {
  const modules = await Promise.allSettled(features.map(feature => feature.load()));
  const loaded = [];
  const failed = [];
  for (let i = 0; i < features.length; i++) {
    const name = features[i].name;
    try {
      if (modules[i].status === 'rejected') throw modules[i].reason;
      await modules[i].value.install(sim);
      loaded.push(name);
    } catch (err) {
      failed.push(name);
      reportError(name, err);
    }
  }
  return { loaded, failed };
}
