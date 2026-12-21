// Moving the progress to another device (PLAN 61, docs/ARCHITECTURE.md 4.27): Settings, Saved data, "Export to another
// device…" shows the progress as a QR code that changes (a fountain code: any frames, in any order, with losses);
// "Import from another device…" reads it with the camera, asks with the two saves side by side, and only then
// replaces the progress of this device, keeping a backup for "Undo the last import". Nothing leaves the two devices.
// Wiring only: export-wiring.js, import-wiring.js. The figures of a save come from the features that own the saved
// records, through their services' saveSummary(raw).
import { WORDS } from './config.js';
import { createExport } from './export-wiring.js';
import { createImport, createUndo } from './import-wiring.js';

/** Called once by js/features/index.js with the public API. */
export function install(sim) {
  /** A saved record at a glance, from the feature that owns it; null when that feature is not there. */
  function summarize(service, raw) {
    const owner = sim.service(service);
    return owner && owner.saveSummary ? owner.saveSummary(raw) : null;
  }

  const exporter = createExport(sim, summarize);
  const importer = createImport(sim, summarize);
  sim.ui.addSavedDataButton({ id: 'devicemove-export', label: WORDS.exportButton, onClick: exporter.open });
  sim.ui.addSavedDataButton({ id: 'devicemove-import', label: WORDS.importButton, onClick: importer.open });
  createUndo(sim);
}
