// The Logbook tab of the menu: totals at the top, recent entries below. DOM only.
import { formatDuration } from './logbook-model.js';

const EMPTY_TEXT = 'Nothing logged yet. Take off, land somewhere, and the flight shows up here with a grade for the landing.';
const NO_VALUE = '–';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function gradeWithScore(grade, score) {
  return grade == null ? NO_VALUE : grade + ' (' + score + ')';
}

function totalBox(label, value) {
  const box = element('div');
  box.append(element('small', '', label), document.createTextNode(value));
  return box;
}

/** A total another feature added (flightlog.addTotal): the same box, marked with its id. */
function extraBox(total) {
  const box = totalBox(total.label, total.value);
  box.classList.add('lb-extra');
  box.dataset.total = total.id;
  return box;
}

function renderTotals(summary, extra) {
  const row = element('div', 'stats lb-totals');
  row.append(
    totalBox('Aloft', formatDuration(summary.flightSeconds)),
    totalBox('Flights', String(summary.flights)),
    totalBox('Landings', String(summary.landings)),
    totalBox('Average', gradeWithScore(summary.averageGrade, summary.averageScore)),
    totalBox('Best', gradeWithScore(summary.bestGrade, summary.bestScore)),
    totalBox('Crashes', String(summary.crashes)),
    totalBox('Missions', String(summary.missionsCompleted)),
  );
  for (const total of extra) row.append(extraBox(total));
  return row;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

/** '3 Dec 14:05' in the player's own time zone; '' for an entry without a time. */
function formatWhen(time) {
  if (!(time > 0)) return '';
  const date = new Date(time);
  const day = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return day + ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
}

/** The letter grade an entry carries, if any (flights keep it under data.landing). */
function gradeOf(entry) {
  const data = entry.data || {};
  const graded = data.landing || data;
  return typeof graded.grade === 'string' ? graded.grade : null;
}

function renderEntry(entry) {
  const row = element('div', 'lb-entry lb-type-' + entry.type);
  const grade = gradeOf(entry);
  if (grade) row.classList.add('lb-grade-' + grade);
  const head = element('div', 'lb-head');
  head.append(element('span', 'lb-title', entry.title || entry.type), element('span', 'lb-when', formatWhen(entry.time)));
  row.append(head);
  if (entry.detail) row.append(element('div', 'lb-detail', entry.detail));
  return row;
}

function renderEntries(entries) {
  const list = element('div', 'lb-list');
  for (const entry of entries) list.append(renderEntry(entry));
  return list;
}

/**
 * Fills the (emptied) menu pane. summary: summarizeTotals(); entries: newest first, each
 * { type, title, detail, time, data }; hiddenCount: older entries that are kept but not listed;
 * extra: other features' totals [{ id, label, value }] (may be left out).
 */
export function renderLogbook(container, summary, entries, hiddenCount, extra) {
  container.classList.add('logbook');
  container.append(renderTotals(summary, extra || []));
  if (!entries.length) {
    container.append(element('p', 'help', EMPTY_TEXT));
    return;
  }
  container.append(renderEntries(entries));
  if (hiddenCount > 0) container.append(element('p', 'help', hiddenCount + ' older entries are kept but not shown.'));
}
