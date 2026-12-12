// What the lesson puts on screen (DOM): the caption, one short line under the top-centre chips that fades in and out,
// and a chip in the top-center HUD slot with the phase and its numbers. Styles: css/school.css.
// Neither takes touches, and neither comes near the throttle, the stick zone, the flaps or the action button.

const CHIP_ID = 'school-phase';

/** The caption line. update(message, serial): message { text, kind } or null; redraws only on a change. */
export function createCaption(doc) {
  const box = doc.createElement('div');
  box.className = 'school-cap';
  box.setAttribute('role', 'status');
  box.setAttribute('aria-live', 'polite');
  doc.body.append(box);
  let shownSerial = -1;
  let visible = false;

  function showText(message) {
    box.textContent = message.text;
    box.classList.toggle('fix', message.kind === 'fix');
    box.classList.remove('on');
    void box.offsetWidth; // restart the fade-in for a new line
    box.classList.add('on');
  }

  return {
    element: box,
    update(message, serial) {
      if (!message) {
        if (visible) box.classList.remove('on');
        visible = false;
        return;
      }
      if (serial === shownSerial && visible) return;
      shownSerial = serial;
      visible = true;
      showText(message);
    },
    remove() {
      box.remove();
    },
  };
}

/** The phase chip in the top-center slot: "DOWNWIND 800 ft · 80 kt". set(label, text) writes only changes. */
export function createPhaseChip(sim, doc) {
  const element = doc.createElement('div');
  element.className = 'chip school-chip';
  const label = doc.createElement('span');
  label.className = 'lbl';
  const text = doc.createElement('span');
  element.append(label, text);
  const widget = sim.ui.addHudWidget({ id: CHIP_ID, slot: 'top-center', element });
  return {
    element,
    set(labelText, valueText) {
      if (label.textContent !== labelText) label.textContent = labelText;
      if (text.textContent !== valueText) text.textContent = valueText;
    },
    remove() {
      widget.remove();
    },
  };
}
