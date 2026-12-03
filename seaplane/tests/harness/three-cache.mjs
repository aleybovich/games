// Provides a local copy of three.js r128 for tests.
// The game loads three.js from a CDN; tests cannot rely on the network, so the
// harness serves the same files from an unpacked npm tarball kept in a
// git-ignored cache directory. The tarball is fetched once with `npm pack`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const THREE_VERSION = '0.128.0';
const TESTS_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE_DIR = path.join(TESTS_DIR, '.cache');
const FINAL_DIR = path.join(CACHE_DIR, `three-${THREE_VERSION}`);
const MARKER_FILE = path.join('package', 'build', 'three.min.js');

/** Returns the path of the unpacked `three` package, downloading it on first use. */
export function ensureThree() {
  if (!fs.existsSync(path.join(FINAL_DIR, MARKER_FILE))) {
    downloadThree();
  }
  return path.join(FINAL_DIR, 'package');
}

function downloadThree() {
  // unpack into a private directory first, then rename: safe when several test processes start at once
  const workDir = `${FINAL_DIR}.tmp-${process.pid}`;
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });
  execFileSync('npm', ['pack', `three@${THREE_VERSION}`, '--silent'], { cwd: workDir, stdio: 'pipe' });
  execFileSync('tar', ['-xzf', `three-${THREE_VERSION}.tgz`], { cwd: workDir, stdio: 'pipe' });
  try {
    fs.renameSync(workDir, FINAL_DIR);
  } catch (err) {
    // another process won the race; its copy is as good as ours
    fs.rmSync(workDir, { recursive: true, force: true });
    if (!fs.existsSync(path.join(FINAL_DIR, MARKER_FILE))) throw err;
  }
}
