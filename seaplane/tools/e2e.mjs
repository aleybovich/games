#!/usr/bin/env node
// Runs the e2e tests (tests/e2e/*.test.js) through `node --test`, the slowest files first.
//
//   node tools/e2e.mjs                       every file (npm run test:e2e)
//   node tools/e2e.mjs trim turbo            the files whose name contains one of the words
//   node tools/e2e.mjs tests/e2e/ui.test.js  a file by its path
//   node tools/e2e.mjs --changed [--base <ref>]
//                                            the files related to what changed since the merge base with the base
//                                            (default origin/main, else main), committed or not: tools/e2e-related.mjs
//   node tools/e2e.mjs --quick [words]       the files named by the words, or without words the related ones
//                                            (npm run test:e2e:quick [-- words])
//   options: -j N  files at a time (default E2E_CONCURRENCY, else 3)    --list  print the files, run nothing
//            anything after `--` goes to node --test (e.g. -- --test-name-pattern=crash)
//
// The slowest files start first (the seconds of the last runs, kept in tests/.cache/e2e-durations.json, else the
// figures below), so that no long file starts late and runs on alone at the end.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { relatedE2eFiles } from './e2e-related.mjs';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const E2E_DIR = path.join(GAME_DIR, 'tests', 'e2e');
const DURATIONS_FILE = path.join(GAME_DIR, 'tests', '.cache', 'e2e-durations.json');
const DEFAULT_CONCURRENCY = 3;

// Seconds per file (summed test times) from a full run on 4 cores with software GL; only the order matters. The
// rendering suite's tests count under render-env-suite.mjs and are shared out among render-env-fast and -high.
const KNOWN_SECONDS = {
  'render-env-suite.mjs': 527, 'career-skills.test.js': 250, 'session.test.js': 198, 'docks.test.js': 159,
  'render-env-high.test.js': 150, 'school.test.js': 148, 'career-look.test.js': 142, 'smooth.test.js': 139,
  'frame-budget.test.js': 134, 'career-work.test.js': 132, 'nav-map.test.js': 131, 'career-cabins.test.js': 121,
  'trim.test.js': 118, 'career-goal.test.js': 113, 'ui.test.js': 111, 'text-size.test.js': 108, 'turbo.test.js': 102,
  'career-weather.test.js': 99, 'atmosphere.test.js': 97, 'missions-shortlake.test.js': 94,
  'ring-feedback.test.js': 92, 'debrief.test.js': 92, 'career-hangar.test.js': 92, 'career-windsock.test.js': 82,
  'wind-water.test.js': 78, 'missions-rescue.test.js': 68, 'cabins.test.js': 67, 'aircraft.test.js': 65,
  'flightlog.test.js': 62, 'offline.test.js': 42, 'waves.test.js': 37, 'world.test.js': 36, 'wind.test.js': 33,
  'wildlife.test.js': 28, 'seams.test.js': 27, 'missions-deadstick.test.js': 19, 'rewind.test.js': 18,
  'missions-scenic.test.js': 17, 'tilt.test.js': 14, 'golden.test.js': 13, 'boot.test.js': 13,
  'windsock.test.js': 11, 'wind-handling.test.js': 11, 'tasks.test.js': 11, 'flight.test.js': 10,
  'air-mass.test.js': 8, 'render-env-fast.test.js': 8,
};

function parseArgs(argv) {
  const options = { words: [], changed: false, quick: false, base: null, list: false, jobs: null, passThrough: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      options.passThrough = argv.slice(i + 1);
      break;
    }
    if (arg === '--changed') options.changed = true;
    else if (arg === '--quick') options.quick = true;
    else if (arg === '--base') options.base = argv[++i];
    else if (arg === '--list') options.list = true;
    else if (arg === '-j' || arg === '--jobs') options.jobs = Number(argv[++i]);
    else if (/^-j\d+$/.test(arg)) options.jobs = Number(arg.slice(2));
    else options.words.push(arg);
  }
  return options;
}

function allFiles() {
  return fs.readdirSync(E2E_DIR).filter(name => name.endsWith('.test.js')).sort();
}

function pickByWords(files, words) {
  const picked = new Set();
  for (const word of words) {
    const name = path.basename(word);
    const matches = files.filter(file => file === name || file.includes(name.replace(/\.test\.js$/, '')));
    if (!matches.length) throw new Error(`no e2e file matches "${word}"`);
    matches.forEach(file => picked.add(file));
  }
  return files.filter(file => picked.has(file));
}

function recordedSeconds() {
  try {
    return { ...KNOWN_SECONDS, ...JSON.parse(fs.readFileSync(DURATIONS_FILE, 'utf8')) };
  } catch {
    return KNOWN_SECONDS;
  }
}

/** Seconds per e2e file. Tests a harness module defines (render-env-suite.mjs) are recorded under its name and
 *  shared out among the files that import it. */
function secondsPerFile(files) {
  const recorded = recordedSeconds();
  const sources = new Map(allFiles().map(file => [file, fs.readFileSync(path.join(E2E_DIR, file), 'utf8')]));
  const seconds = {};
  for (const file of files) {
    let total = recorded[file] ?? 60; // a new file: somewhere in the middle
    for (const [name, s] of Object.entries(recorded)) {
      if (!name.endsWith('.mjs') || !sources.get(file).includes(`/harness/${name}'`)) continue;
      const users = [...sources.values()].filter(text => text.includes(`/harness/${name}'`)).length;
      total += s / users;
    }
    seconds[file] = total;
  }
  return seconds;
}

function longestFirst(files) {
  const seconds = secondsPerFile(files);
  return [...files].sort((a, b) => seconds[b] - seconds[a] || a.localeCompare(b));
}

const options = parseArgs(process.argv.slice(2));
if (options.quick && !options.words.length) options.changed = true; // --quick: the files named, else the related ones
let files = options.words.length || options.changed ? [] : allFiles();
if (options.words.length) files.push(...pickByWords(allFiles(), options.words));
if (options.changed) {
  const related = relatedE2eFiles({ base: options.base });
  console.log(`changed since ${related.base}: ${related.changed.length} file(s)`);
  for (const note of related.notes) console.log(`  ${note}`);
  files.push(...related.files);
}
files = longestFirst([...new Set(files)]);

if (options.list || !files.length) {
  console.log(files.length ? files.join('\n') : 'no e2e files to run');
  process.exit(0);
}

const jobs = options.jobs || Number(process.env.E2E_CONCURRENCY) || DEFAULT_CONCURRENCY;
const args = [
  '--test', `--test-concurrency=${jobs}`,
  '--test-reporter=spec', '--test-reporter-destination=stdout',
  `--test-reporter=${path.join(GAME_DIR, 'tools', 'e2e-durations-reporter.mjs')}`, '--test-reporter-destination=stdout',
  ...options.passThrough,
  ...files.map(file => path.join('tests', 'e2e', file)),
];
console.log(`${files.length} e2e file(s), ${jobs} at a time`);
const child = spawn(process.execPath, args, {
  cwd: GAME_DIR,
  stdio: 'inherit',
  env: { ...process.env, E2E_DURATIONS_FILE: DURATIONS_FILE },
});
child.on('exit', (code, signal) => process.exit(signal ? 1 : code));
