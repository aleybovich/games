// Loads classic (non-module) browser scripts from js/api into the test process, the way
// a <script> tag would: top-level code runs against a global `window`.
// Only for the pure API files, which touch nothing but `window.SeaplaneApi`.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Runs the given files (paths relative to seaplane/) and returns `window.SeaplaneApi`. */
export function loadClassicScripts(...files) {
  if (!globalThis.window) globalThis.window = globalThis;
  for (const file of files) {
    const full = path.join(SEAPLANE_DIR, file);
    vm.runInThisContext(fs.readFileSync(full, 'utf8'), { filename: full });
  }
  return globalThis.window.SeaplaneApi;
}
