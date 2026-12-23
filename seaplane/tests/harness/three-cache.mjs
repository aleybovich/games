// Provides local copies of the libraries the game loads from a CDN, for tests: three.js, and the two QR
// libraries of the export and import (ARCHITECTURE 4.27).
// Tests cannot rely on the network, so the harness serves the same files from unpacked npm tarballs kept in a
// git-ignored cache directory. A tarball is fetched once with `npm pack`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The version the game loads: the one in the import map of index.html and in LIBS of both service workers. */
export const THREE_VERSION = '0.188.0';
const TESTS_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE_DIR = path.join(TESTS_DIR, '.cache');
/** The QR libraries: the npm package, its version, and the file of it that the CDN serves (minified there). */
const QR_MAKER = { name: 'qrcode-generator', version: '2.0.4', file: path.join('dist', 'qrcode.js') };
const QR_READER = { name: 'jsqr', version: '1.4.0', file: path.join('dist', 'jsQR.js') };

/** Returns the path of the unpacked `three` package, downloading it on first use. */
export function ensureThree() {
  return ensurePackage('three', THREE_VERSION, path.join('build', 'three.module.js'));
}

/** The files of the two QR libraries, downloading them on first use: { maker, reader } (paths). */
export function ensureQrLibraries() {
  const file = lib => path.join(ensurePackage(lib.name, lib.version, lib.file), lib.file);
  return { maker: file(QR_MAKER), reader: file(QR_READER) };
}

/** The path of the unpacked npm package `name`@`version` (which holds `markerFile`), downloading it on first use. */
function ensurePackage(name, version, markerFile) {
  const finalDir = path.join(CACHE_DIR, `${name}-${version}`);
  if (!fs.existsSync(path.join(finalDir, 'package', markerFile))) download(name, version, finalDir, markerFile);
  return path.join(finalDir, 'package');
}

function download(name, version, finalDir, markerFile) {
  // unpack into a private directory first, then rename: safe when several test processes start at once
  const workDir = `${finalDir}.tmp-${process.pid}`;
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });
  execFileSync('npm', ['pack', `${name}@${version}`, '--silent'], { cwd: workDir, stdio: 'pipe' });
  execFileSync('tar', ['-xzf', `${name}-${version}.tgz`], { cwd: workDir, stdio: 'pipe' });
  try {
    fs.renameSync(workDir, finalDir);
  } catch (err) {
    // another process won the race; its copy is as good as ours
    fs.rmSync(workDir, { recursive: true, force: true });
    if (!fs.existsSync(path.join(finalDir, 'package', markerFile))) throw err;
  }
}
