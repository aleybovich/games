// A node:test reporter used by tools/e2e.mjs: adds up the time of each test file's top-level tests (hooks included)
// and writes { "<file>.test.js": seconds } as JSON, so the next run can start the longest files first.
// Files this run did not include keep their old figure.
import fs from 'node:fs';
import path from 'node:path';

export default async function* durationsReporter(source) {
  const seconds = {};
  for await (const event of source) {
    if ((event.type === 'test:pass' || event.type === 'test:fail') && event.data.nesting === 0 && event.data.file) {
      const name = path.basename(event.data.file);
      seconds[name] = (seconds[name] || 0) + event.data.details.duration_ms / 1000;
    }
  }
  const file = process.env.E2E_DURATIONS_FILE;
  if (!file) return;
  let old = {};
  try {
    old = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // first run
  }
  const merged = { ...old };
  for (const [name, s] of Object.entries(seconds)) merged[name] = Math.round(s * 10) / 10;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(merged, null, 2)}\n`);
}
