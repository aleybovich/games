// What the lesson puts on screen (DOM): the caption, one short line in the HUD's `card` slot (under the top-centre
// chips; on an upright phone at the left) that fades in, and a chip in the top-center HUD slot with the phase and its
// numbers. Styles: css/school.css. A tap on the caption hides it until the next line; the chip takes no touches.

const CHIP_ID = 'school-phase';
const CAPTION_ID = 'school-caption';

/** The caption line. update(message, serial): message { text, kind } or null; redraws only on a change. */
export function createCaption(sim) {
  const box = document.createElement('div');
  box.className = 'school-cap';
  box.setAttribute('role', 'status');
  box.setAttribute('aria-live', 'polite');
  box.hidden = true;
  const widget = sim.ui.addHudWidget({ id: CAPTION_ID, slot: 'card', element: box });
  let shownSerial = -1;
  let visible = false;
  let closed = false; // the pilot tapped this line away

  function showText(message) {
    box.textContent = message.text;
    box.classList.toggle('fix', message.kind === 'fix');
    box.classList.remove('on');
    box.hidden = false;
    void box.offsetWidth; // restart the fade-in for a new line
    box.classList.add('on');
  }

  const untap = sim.ui.tapToClose(box, function () {
    closed = true;
    box.hidden = true;
    box.classList.remove('on');
  });

  return {
    element: box,
    update(message, serial) {
      if (!message) {
        if (visible) {
          box.classList.remove('on');
          box.hidden = true;
        }
        visible = false;
        return;
      }
      if (serial === shownSerial && (visible || closed)) return;
      shownSerial = serial;
      visible = true;
      closed = false;
      showText(message);
    },
    remove() {
      untap();
      widget.remove();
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
