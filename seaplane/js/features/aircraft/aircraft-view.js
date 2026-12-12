// The aircraft panel in the HUD: fuel, load and a third box with the engine-out (or engine off)
// warning. Which boxes show is decided by panelContent() (readout-model.js). DOM only.
// Every show*() remembers what it drew and touches the DOM only when a value changed.
import { engineReasonText, formatEndurance } from './readout-model.js';

const STATUS_HIDDEN = 'hidden';
const STATUS_ENGINE = 'engine';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** An instrument box: label, value with a small unit, sub line. Returns its parts. */
function createBox(className, label) {
  const box = element('div', 'inst sm ' + className);
  const lbl = element('div', 'lbl', label);
  const val = element('div', 'val');
  const number = document.createTextNode('');
  const unit = element('small');
  const sub = element('div', 'sub');
  val.append(number, unit);
  box.append(lbl, val, sub);
  return { box, lbl, number, unit, sub };
}

export function createAircraftPanel() {
  const root = element('div', 'ac-panel');
  const fuel = createBox('ac-fuel', 'Fuel');
  const load = createBox('ac-load', 'Load');
  const status = createBox('ac-status', 'Engine');
  fuel.unit.textContent = 'kg';
  load.unit.textContent = 'kg';
  fuel.box.hidden = true;
  load.box.hidden = true;
  status.box.hidden = true;
  root.hidden = true;
  root.append(fuel.box, load.box, status.box);

  const shown = {
    fuelKg: NaN, enduranceMin: NaN, fuelLevel: '',
    loadKg: NaN, grossKg: NaN, overweight: null,
    status: STATUS_HIDDEN, reason: '',
    fuelBox: false, loadBox: false,
  };

  function showPanel() {
    root.hidden = !shown.fuelBox && !shown.loadBox && shown.status === STATUS_HIDDEN;
  }

  /** Shows or hides the fuel and load boxes. */
  function showBoxes(fuelBox, loadBox) {
    if (fuelBox === shown.fuelBox && loadBox === shown.loadBox) return;
    shown.fuelBox = fuelBox;
    shown.loadBox = loadBox;
    fuel.box.hidden = !fuelBox;
    load.box.hidden = !loadBox;
    showPanel();
  }

  function showFuel(fuelKg, enduranceMin, level) {
    if (fuelKg !== shown.fuelKg) {
      shown.fuelKg = fuelKg;
      fuel.number.nodeValue = String(fuelKg);
    }
    if (enduranceMin !== shown.enduranceMin) {
      shown.enduranceMin = enduranceMin;
      fuel.sub.textContent = formatEndurance(enduranceMin);
    }
    if (level !== shown.fuelLevel) {
      shown.fuelLevel = level;
      fuel.box.className = 'inst sm ac-fuel ac-' + level;
      fuel.lbl.textContent = level === 'leak' ? 'Fuel leak' : 'Fuel';
    }
  }

  function showLoad(loadKg, grossKg, overweight) {
    if (loadKg !== shown.loadKg) {
      shown.loadKg = loadKg;
      load.number.nodeValue = String(loadKg);
    }
    if (grossKg !== shown.grossKg) {
      shown.grossKg = grossKg;
      load.sub.textContent = 'gross ' + grossKg;
    }
    if (overweight !== shown.overweight) {
      shown.overweight = overweight;
      load.box.className = 'inst sm ac-load' + (overweight ? ' ac-over' : '');
      load.lbl.textContent = overweight ? 'Heavy' : 'Load';
    }
  }

  function setStatus(kind) {
    if (kind === shown.status) return;
    shown.status = kind;
    status.box.hidden = kind === STATUS_HIDDEN;
    showPanel();
    shown.reason = ''; // drawn afresh when it shows again
  }

  function showEngineOut(reason) {
    setStatus(STATUS_ENGINE);
    if (reason !== shown.reason) {
      shown.reason = reason;
      // stopped on purpose (the pilot's switch, a mission with people on the floats) reads calmly; anything else is a failure
      const planned = reason === 'shutdown' || reason === 'pilot';
      status.number.nodeValue = planned ? 'OFF' : 'OUT';
      status.box.className = 'inst sm ac-status ' + (planned ? 'ac-engine-off' : 'ac-engine-out');
      status.sub.textContent = engineReasonText(reason);
    }
  }

  /** The engine runs, but rough: a small amber box that says what clears it. */
  function showEngineRough() {
    setStatus(STATUS_ENGINE);
    if (shown.reason === 'rough') return;
    shown.reason = 'rough';
    status.number.nodeValue = 'ROUGH';
    status.box.className = 'inst sm ac-status ac-engine-rough';
    status.sub.textContent = 'idle on water';
  }

  function hideStatus() {
    setStatus(STATUS_HIDDEN);
  }

  return { element: root, showBoxes, showFuel, showLoad, showEngineOut, showEngineRough, hideStatus };
}
