// Packs the part of Babylon.js the game uses (tools/babylon/entry.mjs) into one classic script with the global
// `BABYLON`: js/vendor/babylon-<version>.js. The game loads that file from its own folder, so it flies offline and
// needs no CDN, and phones download about a quarter of the full library.
//
//   node seaplane/tools/build-babylon.mjs            # after changing the entry file or BABYLON_VERSION
//
// The two npm packages (Babylon.js, and esbuild, which packs it) are pinned here and kept in the git-ignored
// tests/.cache folder. What the pack leaves out: everything the entry file does not reach, and the WGSL shaders
// (they are for WebGPU; the game draws with WebGL 2).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/** The Babylon.js release the game is built on: also in index.html and in the precache list (gen-precache.mjs). */
export const BABYLON_VERSION = '9.40.0';
const ESBUILD_VERSION = '0.28.2';

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
const GAME_DIR = path.dirname(TOOLS_DIR);
const WORK_DIR = path.join(GAME_DIR, 'tests', '.cache', `babylon-${BABYLON_VERSION}`);
export const VENDOR_FILE = path.join(GAME_DIR, 'js', 'vendor', `babylon-${BABYLON_VERSION}.js`);

const NOTICE = `/*! Babylon.js ${BABYLON_VERSION} (https://www.babylonjs.com), the part Fjord Floatplane uses, packed by
seaplane/tools/build-babylon.mjs. Copyright the Babylon.js authors. Licensed under the Apache License, Version 2.0:
js/vendor/babylon-LICENSE.md. */`;

/** The folder of the unpacked @babylonjs/core package, downloaded on first use (tests take its engine without a GPU). */
export function ensureBabylonPackage() {
  const folder = path.join(WORK_DIR, 'node_modules', '@babylonjs', 'core');
  const marker = path.join(folder, 'package.json');
  if (fs.existsSync(marker) && JSON.parse(fs.readFileSync(marker, 'utf8')).version === BABYLON_VERSION) return folder;
  fs.mkdirSync(WORK_DIR, { recursive: true });
  fs.writeFileSync(path.join(WORK_DIR, 'package.json'), '{"private":true}\n');
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--save-exact',
    `@babylonjs/core@${BABYLON_VERSION}`, `esbuild@${ESBUILD_VERSION}`], { cwd: WORK_DIR, stdio: 'pipe' });
  return folder;
}

/** Leaves the WebGPU shaders out: each such module keeps its export, with an empty shader. */
const withoutWgsl = {
  name: 'without-wgsl',
  setup(build) {
    build.onLoad({ filter: /[\\/]ShadersWGSL[\\/].*\.js$/ }, args => {
      const names = [...fs.readFileSync(args.path, 'utf8').matchAll(/export const (\w+)/g)].map(m => m[1]);
      return { contents: names.map(n => `export const ${n} = { name: '${n}', shader: '' };`).join('\n'), loader: 'js' };
    });
  },
};

export async function buildBabylon() {
  ensureBabylonPackage();
  const esbuild = createRequire(path.join(WORK_DIR, 'package.json'))('esbuild');
  const result = await esbuild.build({
    entryPoints: [path.join(TOOLS_DIR, 'babylon', 'entry.mjs')],
    bundle: true, minify: true, format: 'iife', globalName: 'BABYLON', target: ['es2022', 'safari16'],
    nodePaths: [path.join(WORK_DIR, 'node_modules')], plugins: [withoutWgsl],
    legalComments: 'none', banner: { js: NOTICE }, write: false, logLevel: 'warning',
  });
  fs.mkdirSync(path.dirname(VENDOR_FILE), { recursive: true });
  for (const old of fs.readdirSync(path.dirname(VENDOR_FILE))) {
    if (/^babylon-.*\.js$/.test(old)) fs.rmSync(path.join(path.dirname(VENDOR_FILE), old));
  }
  fs.writeFileSync(VENDOR_FILE, result.outputFiles[0].contents);
  fs.copyFileSync(path.join(WORK_DIR, 'node_modules', '@babylonjs', 'core', 'license.md'),
    path.join(path.dirname(VENDOR_FILE), 'babylon-LICENSE.md'));
  return VENDOR_FILE;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = await buildBabylon();
  console.log(`${path.relative(process.cwd(), file)}: ${(fs.statSync(file).size / 1e6).toFixed(2)} MB`);
}
