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
  replaceVersion, resolveVersionConflicts, stampBuild, toUrls,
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
  for (const needed of ['index.html', 'manifest.webmanifest', 'css/base.css', 'js/boot.js', 'js/main.js', 'js/model/sim.js',
    'js/model/region.js', 'js/regions/south/index.js',
    'js/engine/terrain.js', 'data/height.png', 'js/game/loop.js', 'js/ui/hud.js', 'icons/icon-192.png']) {
    assert.ok(files.includes(needed), `${needed} is listed`);
  }
  for (const file of files) {
    assert.doesNotMatch(file, /^(tests|tools|docs|node_modules)\//, file);
    assert.doesNotMatch(file, /(^|\/)\./, `${file} is hidden`);
    assert.doesNotMatch(file, /^js\/regions\/test\//, `${file} is for the checks alone`);
    assert.doesNotMatch(file, /^data\/[^/]+\//, `${file} is a region's own, saved when it is first loaded`);
  }
  for (const excluded of ['sw.js', 'package.json', 'README.txt', 'cover.jpg', 'cover-640.jpg']) {
    assert.ok(!files.includes(excluded), `${excluded} is not listed`);
  }
  assert.deepEqual(files, [...files].sort(), 'sorted, so the output is stable');
});

test('every local file index.html loads is in the game service worker list', () => {
  const core = new Set(listIn(read('sw.js'), 'CORE'));
  const html = read('index.html');
  const local = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]).filter(url => !/^https?:/.test(url) && !url.startsWith('../') && !url.startsWith('#'));
  assert.ok(local.length > 6, 'found the script and style tags');
  for (const url of local) assert.ok(core.has('./' + url), `${url} is precached`);
  assert.ok(core.has('./') && core.has('./index.html'));
});

/** What a module imports: the specifiers of its import and export statements. */
function importsOf(source) {
  return [...source.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g)].map(match => match[1] || match[2]);
}

/** The quoted URLs of a service worker's LIBS list. */
function libsIn(source) {
  const body = source.match(/const LIBS = \[([\s\S]*?)\];/)[1];
  return [...body.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}

test('three.js: one version everywhere, and both service workers save every file of it the game loads', () => {
  // the import map of index.html says where 'three' and its add-ons come from
  const map = JSON.parse(read('index.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  const base = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/`;
  assert.deepEqual(map, { three: base + 'build/three.module.js', 'three/addons/': base + 'examples/jsm/' });
  // every file js/engine/three.js imports, and the files those import, as the browser resolves them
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
  for (const specifier of importsOf(read('js/engine/three.js'))) walk(resolve(specifier, 'js/engine/three.js'));
  assert.ok(urls.size >= 8 && urls.has(base + 'build/three.core.js'), [...urls].join(' '));
  // the game's own worker saves exactly these and no other three.js
  const own = libsIn(read('sw.js'));
  assert.deepEqual(own.filter(url => url.startsWith(base)).sort(), [...urls].sort(), 'sw.js: LIBS holds three.js\'s files, no more and no less');
  assert.doesNotMatch(own.join(' ').replaceAll('/three@' + THREE_VERSION + '/', ''), /three@|three\.js\//);
  // the hub saves them too, among the files of the other games
  const hub = new Set(libsIn(read(path.join('..', 'sw.js'))));
  for (const url of urls) assert.ok(hub.has(url), `the hub saves ${url}`);
});

test('no module but js/engine/three.js imports three.js itself', () => {
  for (const file of listGameFiles().filter(name => name.endsWith('.js') && name !== 'js/engine/three.js')) {
    for (const specifier of importsOf(read(file))) assert.doesNotMatch(specifier, /^three(\/|$)|^https?:/, `${file} imports ${specifier}`);
  }
});

test('the hub saves every game file plus the cover pictures', () => {
  const hub = new Set(listIn(fs.readFileSync(path.join(GAME_DIR, '..', 'sw.js'), 'utf8'), 'GAMES_FILES'));
  for (const url of listIn(read('sw.js'), 'CORE')) assert.ok(hub.has('./heli/' + url.slice(2)), `${url} is saved by the hub`);
  assert.ok(hub.has('./heli/cover.jpg') && hub.has('./heli/cover-640.jpg'));
  // other games keep their own files in the same list
  const own = [...hub].filter(url => url.startsWith('./heli/'));
  assert.equal(own.length, listHubFilesOfGame().length + 1);
  for (const url of own) assert.doesNotMatch(url, /^\.\/heli\/(js\/regions\/test|data\/[^/]+)\//, url);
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
  assert.equal(replaceVersion("const VERSION = 'starward-v3';\n", 'starward-abc'), "const VERSION = 'starward-abc';\n");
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

test('stampBuild() gives new content a new time and leaves the same content alone', () => {
  const first = stampBuild('', 'abc123', new Date('2026-01-02T03:04:05Z'));
  assert.match(first, /export const BUILD = \{ id: 'abc123', made: '2026-01-02T03:04Z' \};/);
  assert.equal(stampBuild(first, 'abc123', new Date('2027-01-01T00:00:00Z')), first);
  assert.match(stampBuild(first, 'def456', new Date('2027-01-01T00:00:00Z')), /id: 'def456', made: '2027-01-01T00:00Z'/);
});

test('both service workers are valid JavaScript with no merge-conflict markers', () => {
  for (const file of [path.join(GAME_DIR, 'sw.js'), path.join(GAME_DIR, '..', 'sw.js')]) {
    const source = fs.readFileSync(file, 'utf8');
    assert.equal(hasConflictMarkers(source), false, `${file} has conflict markers`);
    assert.doesNotThrow(() => new vm.Script(source, { filename: file }), `${file} does not parse`);
  }
});

/** Installs a service worker's source in a made-up browser. saved: { cache name: [urls] }; missing: urls the server has not got. */
async function install(source, scope, saved, missing, signIn = []) {
  const stores = new Map(), asked = [];
  const urlOf = request => new URL(typeof request === 'string' ? request : request.url, scope).href;
  class Request { constructor(url, options = {}) { this.url = new URL(url, scope).href; this.cache = options.cache; } }
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const kept = stores.get(name);
    const add = async request => {
      asked.push(request);
      if (missing.includes(urlOf(request))) throw new TypeError('no such file');
      kept.set(urlOf(request), 'new');
    };
    return {
      add, addAll: requests => Promise.all(requests.map(add)), put: async (request, what) => { kept.set(urlOf(request), what.body || what); },
      match: async request => kept.get(urlOf(request)), keys: async () => [...kept.keys()].map(url => new Request(url)),
    };
  };
  for (const [name, urls] of Object.entries(saved)) for (const url of urls) await (await open(name)).put(url, 'old');
  const caches = { open, keys: async () => [...stores.keys()], delete: async name => stores.delete(name), match: async () => undefined };
  const handlers = {}, self = {
    registration: { scope }, location: new URL('sw.js', scope), skipWaiting: async () => {}, clients: { claim: async () => {} },
    addEventListener: (type, handler) => { handlers[type] = handler; },
  };
  const fetch = async request => {
    asked.push(request);
    if (missing.includes(request.url)) throw new TypeError('no such file');
    return { ok: true, body: 'new', headers: new Headers({ 'content-type': signIn.includes(request.url) ? 'Text/HTML' : 'image/png' }) };
  };
  vm.runInNewContext(source, { self, caches, fetch, Request, URL, console });
  for (const type of ['install', 'activate']) await new Promise((done, failed) => handlers[type]({ waitUntil: work => work.then(done, failed) }));
  const own = [...stores.keys()].filter(name => name !== 'other-app');
  assert.equal(own.length, 1, 'its old versions are cleared');
  return { kept: stores.get(own[0]), asked };
}

test('after an update a region the player has used is saved again, by either worker', async () => {
  for (const [file, scope, folder, prefix] of [
    ['sw.js', 'https://x.test/games/heli/', '', 'shahedhunter-'],
    [path.join('..', 'sw.js'), 'https://x.test/games/', 'heli/', 'games-hub-'],
  ]) {
    const data = `${scope}${folder}data/`;
    const { kept, asked } = await install(read(file), scope, {
      [prefix + 'old']: [data + 'height.png', data + 'gone.png', data + 'hills/height.png', data + 'hills/lines.json', data + 'hills/aux.png', `${scope}${folder}js/old.js`],
      'other-app': [data + 'lakes/height.png'],
    }, [data + 'hills/lines.json'], [data + 'hills/aux.png']);
    assert.equal(kept.get(data + 'hills/height.png'), 'new', 'fetched anew, not copied');
    assert.equal(asked.find(request => request.url === data + 'hills/height.png').cache, 'reload');
    assert.equal(kept.get(data + 'hills/lines.json'), 'old', 'a file that cannot be had does not stop the update, and is kept as it was');
    assert.equal(kept.get(data + 'hills/aux.png'), 'old', 'the page of a network that asks to sign in is not a map');
    assert.ok(kept.has(data + 'height.png'), 'what is in the list is saved as always');
    for (const url of [data + 'gone.png', data + 'lakes/height.png', `${scope}${folder}js/old.js`]) assert.ok(!kept.has(url), url);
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

test('every module the game imports is in the game service worker list', () => {
  const core = new Set(listIn(read('sw.js'), 'CORE'));
  const scripts = [...core].filter(url => url.endsWith('.js'));
  assert.ok(scripts.length > 30);
  for (const url of scripts) {
    const source = read(url.slice(2));
    for (const match of source.matchAll(/^import\s[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      const target = './' + path.posix.join(path.posix.dirname(url.slice(2)), match[1]);
      assert.ok(core.has(target), `${url} imports ${match[1]}, which is not saved`);
    }
  }
});
