// The engine switch on the HUD: a slanted button under the power lever that reads STOP while the engine runs and
// START while it is off, plus the I key. DOM only; what a press does is decided by engine-switch-model.js.

/** createEngineSwitch(doc, key, onPress) -> { element, show(face) }; face: { label, ready }. */
export function createEngineSwitch(doc, key, onPress) {
  const button = doc.createElement('button');
  button.className = 'btn eng';
  button.id = 'b-eng';
  button.title = 'Engine: start or stop (I)';
  const caption = doc.createElement('span');
  caption.textContent = 'Engine';
  const label = doc.createElement('b');
  label.id = 'h-eng';
  button.append(caption, label);
  button.addEventListener('click', onPress);
  doc.addEventListener('keydown', e => {
    if (e.code !== key || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    onPress();
  });

  const shown = { label: null, ready: null };
  function show(face) {
    if (face.label !== shown.label) {
      shown.label = face.label;
      label.textContent = face.label;
      button.classList.toggle('off', face.label === 'START');
      button.setAttribute('aria-label', face.label === 'START' ? 'Start the engine' : 'Stop the engine');
    }
    if (face.ready !== shown.ready) {
      shown.ready = face.ready;
      button.classList.toggle('blocked', !face.ready);
    }
  }

  return { element: button, show };
}
