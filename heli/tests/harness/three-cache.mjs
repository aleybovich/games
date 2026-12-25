// A local copy of the three.js package the game loads from the CDN, for the tests and the picture scripts: the
// unit test of the offline lists reads which files the library imports, the browser scripts serve them to the
// page, and the scripts that run the engine in Node import them, so none depends on the CDN or can pick another
// version. The package is fetched once with `npm pack` into tests/.cache/ (git-ignored).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The version the game loads: the one in the import map of index.html and in LIBS of both service workers. */
export const THREE_VERSION = '0.188.0';
const TESTS_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE_DIR = path.join(TESTS_DIR, '.cache');
const MARKER_FILE = path.join('build', 'three.module.js');

/** The folder of the unpacked `three` package (it holds build/ and examples/jsm/), downloading it on first use. */
export function ensureThree() {
  const finalDir = path.join(CACHE_DIR, `three-${THREE_VERSION}`);
  if (!fs.existsSync(path.join(finalDir, 'package', MARKER_FILE))) download(finalDir);
  return path.join(finalDir, 'package');
}

/**
 * For scripts that run the game's modules in Node: the game imports 'three' and 'three/addons/...', names the
 * page's import map points at the CDN. From this call on Node finds the same names in the local copy.
 * Call it before the first import of anything under js/engine/ or js/ui/.
 */
export function useThreeInNode() {
  const packageDir = ensureThree();
  const core = pathToFileURL(path.join(packageDir, 'build', 'three.module.js')).href;
  const addons = pathToFileURL(path.join(packageDir, 'examples', 'jsm')).href + '/';
  const hook = `export async function resolve(specifier, context, next) {
    if (specifier === 'three') return { url: ${JSON.stringify(core)}, shortCircuit: true };
    if (specifier.startsWith('three/addons/')) return { url: ${JSON.stringify(addons)} + specifier.slice('three/addons/'.length), shortCircuit: true };
    return next(specifier, context);
  }`;
  register('data:text/javascript,' + encodeURIComponent(hook));
}

function download(finalDir) {
  // unpack into a private folder first, then rename: safe when several test processes start at once
  const workDir = `${finalDir}.tmp-${process.pid}`;
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });
  execFileSync('npm', ['pack', `three@${THREE_VERSION}`, '--silent'], { cwd: workDir, stdio: 'pipe' });
  execFileSync('tar', ['-xzf', `three-${THREE_VERSION}.tgz`], { cwd: workDir, stdio: 'pipe' });
  try {
    fs.renameSync(workDir, finalDir);
  } catch (error) {
    // another process won the race; its copy is as good as ours
    fs.rmSync(workDir, { recursive: true, force: true });
    if (!fs.existsSync(path.join(finalDir, 'package', MARKER_FILE))) throw error;
  }
}
