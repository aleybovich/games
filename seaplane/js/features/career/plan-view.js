// The plan screen (PLAN 1.2, Plan screen): the mini chart beside the load sheet (fuel slider with trip,
// reserve and cost; the load; the mass bar against MTOW; the take-off checks; warnings; Go). Built once and
// updated in place, so the slider keeps working while it is dragged. DOM only; what to show comes from
// plan-model.js.
import { createMiniChart } from './chart-view.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function row(label) {
  const node = el('div', 'wk-prow');
  node.append(el('span', 'wk-plbl', label));
  return node;
}

function fuelRow(onFuel) {
  const node = row('Fuel');
  const slider = el('input', 'wk-fuel-slider');
  slider.type = 'range';
  slider.min = '0';
  slider.step = '1';
  slider.setAttribute('aria-label', 'Fuel to have aboard');
  slider.addEventListener('input', () => onFuel(Number(slider.value)));
  const value = el('b', 'wk-pval wk-fuel-kg');
  node.append(slider, value);
  return { node, slider, value };
}

function massRow() {
  const node = row('Mass');
  const bar = el('div', 'wk-mass-bar');
  const fill = el('i');
  const mark = el('s');
  bar.append(fill, mark);
  const value = el('b', 'wk-pval wk-mass');
  node.append(bar, value);
  return { node, fill, mark, value };
}

/** A take-off check: "Take-off" labels the first row, the flaps the second; where and the figures, the verdict. */
function checkRow(first) {
  const node = el('div', 'wk-pcheck');
  const label = el('span', 'wk-plbl', first ? 'Take-off' : '');
  const text = el('span', 'wk-ptext');
  const verdict = el('em', 'wk-verdict');
  node.append(label, text, verdict);
  return { node, label, text, verdict, first };
}

/**
 * heightAt(x, z): the terrain for the chart; actions: { fuel(stopIndex), go() }.
 * -> { element, update(model) } (model: plan-model.js planModel()).
 */
export function createPlanView(heightAt, actions) {
  const chart = createMiniChart(heightAt);
  const element = el('div', 'wk-plan');
  const side = el('div', 'wk-plan-side');
  const range = el('div', 'wk-plan-range');
  side.append(chart.element, range);
  const sheet = el('div', 'wk-plan-sheet');
  const head = el('div', 'wk-plan-head');
  const title = el('b', 'wk-plan-title');
  const detail = el('span', 'wk-psub');
  head.append(title, detail);
  const fuel = fuelRow(actions.fuel);
  const fuelText = el('div', 'wk-psub wk-fuel-text');
  const load = row('Load');
  const loadText = el('span', 'wk-ptext wk-load');
  load.append(loadText);
  const mass = massRow();
  const checks = [checkRow(true), checkRow(false)];
  const warnings = el('ul', 'wk-pwarn');
  const go = el('button', 'go wk-go', 'Go');
  go.type = 'button';
  go.addEventListener('click', () => actions.go());
  side.append(go); // under the chart, so warnings never push it out of a phone's pane
  // the pump's price is on the line under the tab's heading (menu-model.js dockInfo)
  sheet.append(head, fuel.node, fuelText, load, mass.node, checks[0].node, checks[1].node, warnings);
  element.append(side, sheet);

  function updateFuel(model) {
    const f = model.fuel;
    fuel.slider.max = String(f.stops.length - 1);
    fuel.slider.value = String(f.index);
    fuel.slider.disabled = f.stops.length < 2;
    fuel.slider.hidden = !f.real;
    fuel.value.textContent = Math.round(f.plannedKg) + ' kg';
    fuelText.textContent = f.text;
  }

  function updateMass(model) {
    const m = model.mass;
    mass.fill.style.width = (m.share * 100).toFixed(1) + '%';
    mass.mark.style.left = (m.mtowShare * 100).toFixed(1) + '%';
    mass.node.classList.toggle('wk-over', m.over);
    mass.value.textContent = m.text;
  }

  function updateChecks(model) {
    checks.forEach((check, i) => {
      const data = model.checks[i];
      check.node.hidden = !data;
      if (!data) return;
      if (!check.first) check.label.textContent = 'flaps ' + data.flapDeg;
      check.text.textContent = data.text;
      check.verdict.textContent = data.verdictText;
      check.verdict.className = 'wk-verdict wk-' + data.verdict;
    });
  }

  function updateWarnings(model) {
    warnings.textContent = '';
    for (const text of model.warnings) warnings.append(el('li', null, text));
  }

  function update(model) {
    title.textContent = model.title;
    detail.textContent = model.detail;
    range.textContent = model.rangeText;
    loadText.textContent = model.load;
    go.textContent = model.go.label;
    updateFuel(model);
    updateMass(model);
    updateChecks(model);
    updateWarnings(model);
    chart.draw(model.chart);
  }

  return { element, update };
}
