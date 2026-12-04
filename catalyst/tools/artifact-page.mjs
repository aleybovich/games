#!/usr/bin/env node
// Writes a claude.ai Artifact version of index.html (content only: the host adds the document
// skeleton) and prints the `files` map for publishing: node tools/artifact-page.mjs <outFile>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2];
let html = fs.readFileSync(path.join(GAME, 'index.html'), 'utf8');
html = html.replace(/<!doctype html>\s*/i, '').replace(/<\/?(html|body)[^>]*>\s*/gi, '').replace(/<\/?head>\s*/gi, '')
  .replace(/<meta charset[^>]*>\s*/i, '').replace(/<meta name="viewport"[^>]*>\s*/i, '')
  .replace('<title>', '<meta name="claude:viewport-fit-sides" content="cover">\n<title>')
  .replace('<title>Catalyst: Cellular Balance</title>', '<title>Catalyst Cellular Balance</title>')
  .replace('href="../" title="All games"', 'href="#" title="Catalyst"');
fs.writeFileSync(out, html);
const files = {};
const walk = dir => {
  for (const e of fs.readdirSync(path.join(GAME, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) walk(rel); else files[rel] = path.join(GAME, rel);
  }
};
walk('css'); walk('js');
console.log(JSON.stringify(files));
