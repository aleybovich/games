// Controls: keyboard, touch (steer with the left thumb, gas and brake under the right) and gamepads.
// DN.createInput(dom) -> { state: {throttle, brake, steer, horn}, update(dt), on(name, fn) }
// Events: 'camera', 'menu', 'horn', 'map'.
(function (root) {
  'use strict';
  const DN = root.DN = root.DN || {};
  DN.createInput = function (dom) {
    const state = { throttle: 0, brake: 0, steer: 0, horn: false };
    const keys = new Set(), handlers = {};
    const emit = (n, a) => (handlers[n] || []).forEach(f => f(a));
    const on = (n, f) => (handlers[n] = handlers[n] || []).push(f);
    const touch = { steer: 0, gas: false, brake: false, horn: false };

    addEventListener('keydown', e => {
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.repeat) { if (/Arrow|Space/.test(e.code)) e.preventDefault(); return; }
      keys.add(e.code);
      if (e.code === 'KeyC') emit('camera');
      if (e.code === 'Escape' || e.code === 'KeyP') emit('menu');
      if (e.code === 'KeyH') emit('horn', true);
      if (e.code === 'KeyR') emit('reset');
      if (/Arrow|Space/.test(e.code)) e.preventDefault();
    });
    addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'KeyH') emit('horn', false); });
    addEventListener('blur', () => keys.clear());

    // touch: a steering pad (drag sideways from where the thumb lands) and pedals
    const pad = dom.pad, knob = dom.knob;
    let padId = null, padX = 0;
    pad.addEventListener('pointerdown', e => { padId = e.pointerId; padX = e.clientX; pad.setPointerCapture(e.pointerId); knob.style.left = e.clientX - pad.getBoundingClientRect().left + 'px'; pad.classList.add('on'); e.preventDefault(); });
    pad.addEventListener('pointermove', e => { if (e.pointerId !== padId) return; touch.steer = Math.max(-1, Math.min(1, (e.clientX - padX) / 70));
      knob.style.transform = `translate(calc(-50% + ${touch.steer * 46}px), -50%)`; });
    const padUp = e => { if (e.pointerId !== padId) return; padId = null; touch.steer = 0; knob.style.transform = 'translate(-50%, -50%)'; pad.classList.remove('on'); };
    pad.addEventListener('pointerup', padUp); pad.addEventListener('pointercancel', padUp);
    const hold = (el, key, onDown, onUp) => {
      el.addEventListener('pointerdown', e => { touch[key] = true; el.classList.add('on'); el.setPointerCapture(e.pointerId); onDown && onDown(); e.preventDefault(); });
      const up = () => { touch[key] = false; el.classList.remove('on'); onUp && onUp(); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    };
    hold(dom.gas, 'gas'); hold(dom.brake, 'brake'); hold(dom.horn, 'horn', () => emit('horn', true), () => emit('horn', false));

    let kSteer = 0, kGas = 0;
    function update(dt) {
      const has = (...c) => c.some(k => keys.has(k));
      const left = has('ArrowLeft', 'KeyA'), right = has('ArrowRight', 'KeyD');
      const gas = has('ArrowUp', 'KeyW'), brake = has('ArrowDown', 'KeyS', 'Space');
      const want = (right ? 1 : 0) - (left ? 1 : 0);
      kSteer += (want - kSteer) * (1 - Math.exp(-(want === 0 ? 10 : 5) * dt));
      kGas += ((gas ? 1 : 0) - kGas) * (1 - Math.exp(-(gas ? 5 : 12) * dt));
      let steer = kSteer, throttle = kGas, br = brake ? 1 : 0;
      if (padId !== null) steer = touch.steer;
      if (touch.gas) throttle = Math.max(throttle, 1);
      if (touch.brake) br = 1;
      for (const gp of (navigator.getGamepads ? navigator.getGamepads() : [])) {
        if (!gp) continue; const ax = gp.axes[0] || 0;
        if (Math.abs(ax) > 0.12) steer = ax;
        const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
        throttle = Math.max(throttle, rt, gp.buttons[0] && gp.buttons[0].pressed ? 1 : 0); br = Math.max(br, lt, gp.buttons[1] && gp.buttons[1].pressed ? 1 : 0);
        if (gp.buttons[2] && gp.buttons[2].pressed !== state._gpHorn) { state._gpHorn = gp.buttons[2].pressed; emit('horn', state._gpHorn); }
      }
      state.steer = steer; state.throttle = throttle; state.brake = br;
    }
    return { state, update, on };
  };
})(typeof window !== 'undefined' ? window : globalThis);
