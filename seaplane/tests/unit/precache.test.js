// The offline file lists: the generator's building blocks, and that both service workers are current.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  formatList, hashFiles, hasConflictMarkers, listGameFiles, listHubFilesOfGame, localFilesNamedIn, replaceRegion,
  replaceVersion, resolveVersionConflicts, toUrls,
} from '../../tools/gen-precache.mjs';
import { ensureThree, THREE_VERSION } from '../harness/three-cache.mjs';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOL = path.join(GAME_DIR, 'tools', 'gen-precache.mjs');
const read = file => fs.readFileSync(path.join(GAME_DIR, file), 'utf8');

/** The array literal of string constants named `name` in a service worker source. */
function listIn(source, name) {
  const body = source.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`))[1];
  return [...body.matchAll(/'([^']+)'/g)].map(match => match[1]);
}

test('both service workers are up to date (run "node tools/gen-precache.mjs" if this fails)', () => {
  const run = spawnSync(process.execPath, [TOOL, '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test('the game list holds what the game loads and nothing from tests, tools or docs', () => {
  const files = listGameFiles();
  for (const needed of ['index.html', 'manifest.webmanifest', 'css/base.css', 'js/core/main.js', 'js/api/sim.js',
    'js/features/index.js', 'js/features/wind/index.js', 'icons/icon-192.png']) {
    assert.ok(files.includes(needed), `${needed} is listed`);
  }
  for (const file of files) {
    assert.doesNotMatch(file, /^(tests|tools|docs|node_modules)\//, file);
    assert.doesNotMatch(file, /(^|\/)\./, `${file} is hidden`);
  }
  for (const excluded of ['sw.js', 'package.json', 'README.txt', 'cover.jpg', 'cover-640.jpg']) {
    assert.ok(!files.includes(excluded), `${excluded} is not listed`);
  }
  assert.deepEqual(files, [...files].sort(), 'sorted, so the output is stable');
});

test('every local file index.html loads is in the game service worker list', () => {
  const core = new Set(listIn(read('sw.js'), 'CORE'));
  const html = read('index.html');
  const local = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]).filter(url => !/^https?:/.test(url));
  assert.ok(local.length > 40, 'found the script and style tags');
  for (const url of local) assert.ok(core.has('./' + url), `${url} is precached`);
  assert.ok(core.has('./') && core.has('./index.html'));
});

/** What a module imports: the specifiers of its import and export statements. */
function importsOf(source) {
  return [...source.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g)].map(m => m[1] || m[2]);
}

test('three.js: one version everywhere, and both service workers save every file of it the page loads', () => {
  // the import map of index.html says where 'three' and its add-ons come from
  const map = JSON.parse(read('index.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  const base = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/`;
  assert.deepEqual(map, { three: base + 'build/three.module.js', 'three/addons/': base + 'examples/jsm/' });
  // every file js/core/three-global.js imports, and the files those import, as the browser resolves them
  const packageDir = ensureThree(), urls = new Set();
  const resolve = (specifier, from) => {
    if (specifier === 'three') return map.three;
    if (specifier.startsWith('three/addons/')) return map['three/addons/'] + specifier.slice('three/addons/'.length);
    assert.match(specifier, /^\.\.?\//, `${specifier} in ${from}`);
    return new URL(specifier, from).href;
  };
  const walk = url => {
    if (urls.has(url)) return;
    urls.add(url);
    assert.ok(url.startsWith(base), url);
    for (const specifier of importsOf(fs.readFileSync(path.join(packageDir, url.slice(base.length)), 'utf8'))) walk(resolve(specifier, url));
  };
  for (const specifier of importsOf(read('js/core/three-global.js'))) walk(resolve(specifier, 'three-global.js'));
  assert.ok(urls.size >= 10 && urls.has(base + 'build/three.core.js'), [...urls].join(' '));
  for (const file of ['sw.js', path.join('..', 'sw.js')]) {
    const body = read(file).match(/const LIBS = \[([\s\S]*?)\];/)[1];
    const saved = [...body.matchAll(/"([^"]+)"/g)].map(match => match[1]).filter(url => url.includes('/three@' + THREE_VERSION + '/'));
    assert.deepEqual(saved.sort(), [...urls].sort(), `${file}: LIBS holds three.js's files, no more and no less`);
  }
  // the game's own worker saves no other three.js
  assert.doesNotMatch(read('sw.js').match(/const LIBS = \[([\s\S]*?)\];/)[1].replaceAll('/three@' + THREE_VERSION + '/', ''), /three@|three\.js\//);
});

test('the hub saves every game file plus the cover pictures', () => {
  const hub = new Set(listIn(fs.readFileSync(path.join(GAME_DIR, '..', 'sw.js'), 'utf8'), 'GAMES_FILES'));
  for (const url of listIn(read('sw.js'), 'CORE')) assert.ok(hub.has('./seaplane/' + url.slice(2)), `${url} is saved by the hub`);
  assert.ok(hub.has('./seaplane/cover.jpg') && hub.has('./seaplane/cover-640.jpg'));
  // other games keep their own files in the same list
  const own = [...hub].filter(url => url.startsWith('./seaplane/'));
  assert.equal(own.length, listHubFilesOfGame().length + 1);
});

test('toUrls() lists the folder first, then each file', () => {
  assert.deepEqual(toUrls(['a.js', 'b/c.css']), ['./', './a.js', './b/c.css']);
  assert.deepEqual(toUrls(['a.js'], './game/'), ['./game/', './game/a.js']);
});

test('formatList() quotes, separates and wraps', () => {
  assert.equal(formatList(['./', './a.js']), "  './', './a.js',");
  const long = Array.from({ length: 30 }, (unused, i) => `./file-number-${i}.js`);
  const lines = formatList(long).split('\n');
  assert.ok(lines.length > 1);
  for (const line of lines) assert.ok(line.length <= 118 && line.startsWith("  '") && line.endsWith(','));
});

test('replaceRegion() swaps what is between the markers and nothing else, also when it was empty', () => {
  const source = 'before\n  /* demo:begin (generated) */\n  old\n  /* demo:end */\nafter\n';
  const once = replaceRegion(source, 'demo', '  new 1\n  new 2');
  assert.equal(once, 'before\n  /* demo:begin (generated) */\n  new 1\n  new 2\n  /* demo:end */\nafter\n');
  assert.equal(replaceRegion(once, 'demo', '  new 1\n  new 2'), once, 'a second run changes nothing');
  const empty = 'x\n/* demo:begin */\n/* demo:end */\ny\n';
  assert.equal(replaceRegion(empty, 'demo', 'filled'), 'x\n/* demo:begin */\nfilled\n/* demo:end */\ny\n');
  assert.throws(() => replaceRegion('no markers here', 'demo', ''), /markers "demo:begin"/);
});

test('replaceVersion() rewrites only the quoted value', () => {
  assert.equal(replaceVersion("const VERSION = 'fjord-v3';\n", 'fjord-abc'), "const VERSION = 'fjord-abc';\n");
  assert.equal(replaceVersion("const VERSION = PREFIX + 'v2';\n", 'abc'), "const VERSION = PREFIX + 'abc';\n");
  assert.throws(() => replaceVersion('const OTHER = 1;', 'x'), /VERSION line not found/);
});

test('localFilesNamedIn() finds the local files of a worker source; folders mean their index.html', () => {
  const source = "const A = ['./', './index.html', './game/', './game/js/a.js'];\nconst LIB = 'https://cdn.example/x.js';";
  assert.deepEqual(localFilesNamedIn(source).sort(), ['game/index.html', 'game/js/a.js', 'index.html']);
});

test('hashFiles() depends on names and contents, not on the order given', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'precache-test-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'two');
    const first = hashFiles(dir, ['a.txt', 'b.txt']);
    assert.match(first, /^[0-9a-f]{12}$/);
    assert.equal(hashFiles(dir, ['b.txt', 'a.txt']), first);
    fs.writeFileSync(path.join(dir, 'b.txt'), 'two!');
    assert.notEqual(hashFiles(dir, ['a.txt', 'b.txt']), first);
    assert.notEqual(hashFiles(dir, ['a.txt']), first);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('both service workers are valid JavaScript with no merge-conflict markers', () => {
  for (const file of [path.join(GAME_DIR, 'sw.js'), path.join(GAME_DIR, '..', 'sw.js')]) {
    const source = fs.readFileSync(file, 'utf8');
    assert.equal(hasConflictMarkers(source), false, `${file} has conflict markers`);
    assert.doesNotThrow(() => new vm.Script(source, { filename: file }), `${file} does not parse`);
  }
});

test('a conflict that is only about the generated VERSION line is settled; any other one is kept', () => {
  const versionOnly = "a\n<<<<<<< HEAD\nconst VERSION = 'x1';\n=======\nconst VERSION = 'x2';\n>>>>>>> other\nb\n";
  assert.equal(resolveVersionConflicts(versionOnly), "a\nconst VERSION = 'x1';\nb\n");
  const real = "<<<<<<< HEAD\nconst HUB = [1];\n=======\nconst HUB = [2];\n>>>>>>> other\n";
  assert.equal(resolveVersionConflicts(real), real);
  assert.equal(hasConflictMarkers(real), true);
  assert.equal(hasConflictMarkers("const VERSION = 'x';\n"), false);
});
