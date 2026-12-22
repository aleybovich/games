// sim.ui and sim.map: settings, menu sections, HUD slots, toast, action button, map layers.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGame, SIZES } from '../harness/game.mjs';

const ARTIFACTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'artifacts');
/** The longest kind of toast the game says (the short lake mission's, after loading). */
const LONG_TOAST = '250 kg of drill cores aboard. Too heavy to get out? UNLOAD leaves crates.';
/** The longest landing grade the toast shows (the flight log, js/features/flightlog/index.js). */
const LONG_GRADE_TOAST = 'Poor landing · F\u00a035\u00a0· Nose-down touchdown (-3°): the float bows can dig in.';

let game;
before(async () => {
  game = await launchGame({ size: 'phone', touch: true });
});
after(() => game && game.close());

/* ---------- settings ---------- */

test('the three original settings are registered through addSetting and keep their storage keys', async () => {
  const found = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const rows = [...document.querySelectorAll('#settings .setting')];
    return {
      ids: rows.map(row => row.dataset.setting),
      labels: rows.map(row => row.querySelector('.lab').textContent),
      graphics: sim.ui.getSetting('graphics'),
      sound: sim.ui.getSetting('sound'),
      stored: [localStorage.getItem('ff.q'), localStorage.getItem('ff.snd')],
    };
  });
  assert.deepEqual(found.ids.slice(0, 3), ['controls', 'graphics', 'sound']);
  assert.equal(found.graphics, 'low');
  assert.equal(found.sound, false);
  assert.deepEqual(found.stored, ['"low"', 'false']);
});

test('a setting added late shows up, calls onChange on a click and survives a reload', async () => {
  const register = () => {
    const sim = window.SeaplaneSim;
    window.testChanges = [];
    const handle = sim.ui.addSetting({
      id: 'test-wind',
      label: 'Wind',
      options: [{ value: 'off', label: 'Off' }, { value: 'easy', label: 'Easy' }, { value: 'hard', label: 'Challenging' }],
      default: 'off',
      onChange: value => window.testChanges.push(value),
    });
    window.testSetting = handle;
    return handle.get();
  };
  assert.equal(await game.evaluate(register), 'off');

  const clicked = await game.evaluate(() => {
    const row = document.querySelector('#settings [data-setting="test-wind"]');
    const buttons = [...row.querySelectorAll('.seg button')];
    buttons[2].click();
    buttons[2].click(); // a second click on the same value changes nothing
    return {
      labels: buttons.map(button => button.textContent),
      pressed: buttons.map(button => button.getAttribute('aria-pressed')),
      changes: window.testChanges,
      value: window.SeaplaneSim.ui.getSetting('test-wind'),
      stored: window.SeaplaneSim.store.get('set.test-wind'),
    };
  });
  assert.deepEqual(clicked.labels, ['Off', 'Easy', 'Challenging']);
  assert.deepEqual(clicked.pressed, ['false', 'false', 'true']);
  assert.deepEqual(clicked.changes, ['hard']);
  assert.equal(clicked.value, 'hard');
  assert.equal(clicked.stored, 'hard');

  await game.reload();
  assert.equal(await game.evaluate(register), 'hard', 'the saved value wins over the default');
  assert.deepEqual(await game.evaluate(() => window.testChanges), [], 'onChange does not fire at registration');
});

test('the built-in settings persist across a reload too', async () => {
  await game.evaluate(() => {
    const row = document.querySelector('#settings [data-setting="sound"]');
    row.querySelectorAll('.seg button')[0].click();
  });
  const before = await game.evaluate(() => window.SeaplaneSim.ui.getSetting('sound'));
  await game.reload();
  const afterReload = await game.evaluate(() => window.SeaplaneSim.ui.getSetting('sound'));
  assert.equal(afterReload, before);
  assert.notEqual(afterReload, false);
  await game.evaluate(() => {
    document.querySelector('#settings [data-setting="sound"]').querySelectorAll('.seg button')[1].click();
  });
  assert.equal(await game.evaluate(() => window.SeaplaneSim.ui.getSetting('sound')), false);
});

/* ---------- menu ---------- */

test('the menu has Work, Lessons, Settings and Help tabs and shows one pane at a time', async () => {
  const menu = await game.evaluate(() => {
    const tabs = [...document.querySelectorAll('#menu-tabs .tab')];
    const visible = () => [...document.querySelectorAll('#menu-panes .tabpane')].filter(p => !p.hidden).map(p => p.id);
    const first = visible();
    tabs[1].click();
    const second = visible();
    tabs[0].click();
    return {
      titles: tabs.map(tab => tab.textContent),
      first,
      second,
      missions: document.querySelectorAll('#missions .mission, #missions > *').length,
    };
  });
  assert.deepEqual(menu.titles.slice(0, 3), ['Work', 'Lessons', 'Settings']);
  assert.ok(menu.titles.includes('Help'));
  assert.equal(menu.first.length, 1, 'one pane: the work game');
  assert.deepEqual(menu.second, ['pane-lessons']);
  assert.equal(menu.missions, 3, 'the lessons are listed');
});

test('a menu section added after the first render gets a tab and is redrawn when shown', async () => {
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    let renders = 0;
    const section = sim.ui.addMenuSection({
      id: 'test-log',
      title: 'Logbook',
      render: container => {
        renders++;
        const line = document.createElement('p');
        line.className = 'test-line';
        line.textContent = 'render ' + renders;
        container.appendChild(line);
      },
    });
    const tab = document.querySelector('#menu-tabs [data-tab="test-log"]');
    const beforeSelect = renders;
    tab.click();
    const shown = !section.element.hidden;
    const text1 = section.element.textContent;
    section.refresh();
    const text2 = section.element.textContent;
    document.querySelector('#menu-tabs [data-tab="lessons"]').click();
    section.refresh(); // not showing: nothing to redraw
    const hiddenRenders = renders;
    section.setTitle('Log');
    const title = tab.textContent;
    section.select();
    const text3 = section.element.textContent;
    section.remove();
    return {
      beforeSelect, shown, text1, text2, hiddenRenders, title, text3,
      tabGone: !document.querySelector('#menu-tabs [data-tab="test-log"]'),
      back: [...document.querySelectorAll('#menu-panes .tabpane')].filter(p => !p.hidden).map(p => p.id),
    };
  });
  assert.equal(result.beforeSelect, 0, 'render waits until the tab is shown');
  assert.equal(result.shown, true);
  assert.equal(result.text1, 'render 1');
  assert.equal(result.text2, 'render 2');
  assert.equal(result.hiddenRenders, 2);
  assert.equal(result.title, 'Log');
  assert.equal(result.text3, 'render 3');
  assert.equal(result.tabGone, true);
  assert.deepEqual(result.back, ['pane-lessons'], 'removing the showing section falls back to Lessons');
});

test('the menu fits the screen at phone and desktop sizes with a feature tab and extra settings', async () => {
  await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    sim.ui.addMenuSection({
      id: 'test-jobs',
      title: 'Job board',
      render: container => {
        for (let i = 0; i < 12; i++) {
          const row = document.createElement('p');
          row.textContent = 'Job ' + i + ': mail to a cabin';
          container.appendChild(row);
        }
      },
    });
    sim.ui.addSetting({ id: 'test-time', label: 'Time of day', options: ['Morning', 'Noon', 'Dusk'] });
    sim.ui.addSetting({ id: 'test-weather', label: 'Weather', options: ['Clear', 'Haze', 'Overcast', 'Fog'] });
  });
  for (const size of ['phone', 'desktop']) {
    await game.setSize(size);
    for (const tab of ['lessons', 'settings', 'test-jobs']) {
      const box = await game.evaluate(id => {
        window.SeaplaneSim.ui.selectMenuTab(id);
        const rect = el => {
          const r = el.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        };
        return {
          panel: rect(document.querySelector('.menu-panel')),
          go: rect(document.getElementById('b-go')),
          tabs: rect(document.getElementById('menu-tabs')),
          view: { width: innerWidth, height: innerHeight },
        };
      }, tab);
      const label = `${size} / ${tab}`;
      assert.ok(box.panel.top >= 0 && box.panel.bottom <= box.view.height + 0.5, `${label}: panel inside the screen`);
      assert.ok(box.go.bottom <= box.view.height && box.go.top >= box.tabs.bottom, `${label}: start button visible`);
      assert.ok(box.tabs.left >= 0 && box.tabs.right <= box.view.width, `${label}: tabs inside the screen`);
      await game.screenshot(path.join(ARTIFACTS, `menu-${size}-${tab}.png`), { frames: 1 });
    }
  }
  await game.evaluate(() => window.SeaplaneSim.ui.selectMenuTab('lessons'));
  await game.setSize('phone');
});

/** Page-side: the Help tab as drawn (js/core/help-view.js), and whether anything in it runs off the side. */
function helpState() {
  window.SeaplaneSim.ui.selectMenuTab('help');
  const pane = document.getElementById('menu-panes').getBoundingClientRect();
  const sections = [...document.querySelectorAll('#help > details.hs')];
  const offside = [...document.querySelectorAll('#help summary, #help dt, #help dd, #help kbd, #help .hs-key')]
    .filter(el => el.getClientRects().length)
    .filter(el => { const r = el.getBoundingClientRect(); return r.left < pane.left - 0.5 || r.right > pane.right + 0.5; })
    .map(el => el.textContent.slice(0, 30));
  return {
    ids: sections.map(d => d.dataset.section),
    open: sections.filter(d => d.open).map(d => d.dataset.section),
    titles: sections.map(d => d.querySelector('summary').textContent),
    keyRows: document.querySelectorAll('#help .hs-keys .hs-key').length,
    emptyRows: [...document.querySelectorAll('#help .hs-row')].filter(row => !row.querySelector('dt').textContent.trim() || !row.querySelector('dd').textContent.trim()).length,
    labels: document.querySelectorAll('#help dd b.hs-ui').length,
    pageScroll: document.documentElement.scrollWidth - innerWidth,
    paneScroll: document.getElementById('menu-panes').scrollWidth - document.getElementById('menu-panes').clientWidth,
    offside,
  };
}

function setControls(label) {
  const row = document.querySelector('#settings [data-setting="controls"]');
  [...row.querySelectorAll('.seg button')].find(button => button.textContent === label).click();
}

test('the Help tab is sections that open and close, follows the Controls setting, and fits an upright phone', async () => {
  const stick = await game.evaluate(helpState);
  assert.deepEqual(stick.ids, ['start', 'controls', 'screen', 'aids', 'work', 'calls', 'trouble', 'rewind', 'tips']);
  assert.deepEqual(stick.open, ['start', 'controls'], 'the first two are open');
  assert.equal(stick.titles[1], 'Your controls: touch stick');
  assert.equal(stick.keyRows, 0, 'no keyboard table with the touch stick');
  assert.equal(stick.emptyRows, 0);
  assert.ok(stick.labels > 5, 'on-screen labels are marked');

  // the player closes one and opens another; a change of Controls redraws the words and keeps that
  await game.evaluate(() => {
    document.querySelector('#help details[data-section="start"]').open = false;
    document.querySelector('#help details[data-section="work"]').open = true;
  });
  await game.evaluate(setControls, 'Keyboard');
  const keys = await game.evaluate(helpState);
  assert.equal(keys.titles[1], 'Your controls: keyboard');
  assert.ok(keys.keyRows >= 12, 'the keyboard table: ' + keys.keyRows);
  assert.deepEqual(keys.open, ['controls', 'work'], 'what the player opened and closed stays so');

  // every section open on a phone held upright, at both text sizes: nothing runs off the side
  await game.setSize({ width: 390, height: 844 });
  for (const label of ['Keyboard', 'Touch stick', 'Phone tilt']) {
    await game.evaluate(setControls, label);
    await game.evaluate(() => document.querySelectorAll('#help details').forEach(d => { d.open = true; }));
    for (const size of ['small', 'medium']) {
      await game.evaluate(s => window.SeaplaneSim.ui.setTextSize(s), size);
      const fit = await game.evaluate(helpState);
      assert.ok(fit.pageScroll <= 0 && fit.paneScroll <= 0, `${label} / ${size}: no sideways scroll`);
      assert.deepEqual(fit.offside, [], `${label} / ${size}: everything inside the pane`);
    }
  }
  await game.screenshot(path.join(ARTIFACTS, 'menu-help-portrait.png'), { frames: 1 });
  await game.evaluate(s => window.SeaplaneSim.ui.setTextSize(s), 'small');
  await game.evaluate(setControls, 'Touch stick');
  await game.evaluate(() => window.SeaplaneSim.ui.selectMenuTab('lessons'));
  await game.setSize('phone');
});

/* ---------- HUD ---------- */

/** Page-side: fills every HUD slot with widgets of the size features are expected to add. */
function addSampleWidgets() {
  const sim = window.SeaplaneSim;
  const instrument = (label, value, sub) => {
    const el = document.createElement('div');
    el.className = 'inst sm';
    el.innerHTML = `<div class="lbl">${label}</div><div class="val">${value}</div><div class="sub">${sub}</div>`;
    return el;
  };
  const chip = (label, value) => {
    const el = document.createElement('div');
    el.className = 'chip';
    el.innerHTML = `<span class="lbl">${label}</span><span>${value}</span>`;
    return el;
  };
  window.testWidgets = [
    sim.ui.addHudWidget({ id: 'test-fuel', slot: 'left', element: instrument('FUEL', '180<small>kg</small>', '1 h 40') }),
    sim.ui.addHudWidget({ id: 'test-load', slot: 'left', element: instrument('LOAD', '160<small>kg</small>', 'T/O 420 m') }),
    sim.ui.addHudWidget({ id: 'test-wind', slot: 'top-center', element: chip('WIND', '270° 12 kt') }),
    sim.ui.addHudWidget({ id: 'test-clock', slot: 'top-center', element: chip('', '18:40') }),
    sim.ui.addHudWidget({ id: 'test-money', slot: 'bottom-left', element: chip('$', '1 250') }),
    sim.ui.addHudWidget({ id: 'test-job', slot: 'bottom-left', element: chip('JOB', '12:30') }),
    sim.ui.addHudWidget({ id: 'test-note', slot: 'bottom', element: chip('NOTE', 'Passengers boarding · 2 of 4') }),
  ];
  sim.ui.action('UNLOAD', () => {}, 'test');
}

/** Page-side: rectangles of the widgets and of everything they must stay clear of. */
function measureHud() {
  const rect = el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  };
  const shown = el => el && !el.hidden && el.getClientRects().length > 0;
  const fixed = {};
  const selectors = {
    throttle: '#thr', power: '.thr .rd', flaps: '#b-flaps', action: '#b-act', objective: '#obj', navMap: '#nav',
    buttons: '.tr', instruments: '.tl-row', stickZone: '#stickzone', coach: '#coach', stall: '#warn',
  };
  for (const [name, selector] of Object.entries(selectors)) {
    const el = document.querySelector(selector);
    if (shown(el)) fixed[name] = rect(el);
  }
  const widgets = {};
  document.querySelectorAll('[data-widget]').forEach(el => {
    if (!shown(el)) return; // a widget its feature hides takes no room
    widgets[el.dataset.widget] = { slot: el.parentElement.id, ...rect(el) };
  });
  return { fixed, widgets, view: { width: innerWidth, height: innerHeight } };
}

function overlaps(a, b) {
  return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
}

/** Controls a widget may share space with: the stick zone covers the whole right half on touch devices. */
const MAY_OVERLAP = { 'slot-top-center': ['stickZone'], 'slot-card': ['stickZone'], 'slot-bottom': ['stickZone'] };

/** The seven test widgets plus the engine switch, which the aircraft feature always shows (under the throttle). */
function assertWidgetsClear(layout, label, count = 8) {
  const names = Object.keys(layout.widgets);
  assert.equal(names.length, count, `${label}: all widgets are laid out`);
  for (const name of names) {
    const widget = layout.widgets[name];
    assert.ok(widget.width > 0 && widget.height > 0, `${label}: ${name} is visible`);
    assert.ok(
      widget.left >= 0 && widget.top >= 0 && widget.right <= layout.view.width && widget.bottom <= layout.view.height,
      `${label}: ${name} is inside the screen`,
    );
    for (const [fixedName, fixedRect] of Object.entries(layout.fixed)) {
      if ((MAY_OVERLAP[widget.slot] || []).includes(fixedName)) continue;
      assert.ok(!overlaps(widget, fixedRect), `${label}: ${name} overlaps ${fixedName}`);
    }
    for (const other of names) {
      if (other !== name) assert.ok(!overlaps(widget, layout.widgets[other]), `${label}: ${name} overlaps ${other}`);
    }
  }
}

test('addHudWidget rejects unknown slots and replaces a widget registered twice', async () => {
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    let error = null;
    try {
      sim.ui.addHudWidget({ id: 'x', slot: 'middle', element: document.createElement('div') });
    } catch (err) {
      error = err.message;
    }
    const first = sim.ui.addHudWidget({ id: 'dup', slot: 'left', element: document.createElement('div') });
    const second = sim.ui.addHudWidget({ id: 'dup', slot: 'top-center', element: document.createElement('div') });
    const count = document.querySelectorAll('[data-widget="dup"]').length;
    const firstGone = !first.element.isConnected;
    second.remove();
    return { error, slots: sim.ui.hudSlots, count, firstGone, left: document.querySelectorAll('[data-widget="dup"]').length };
  });
  assert.match(result.error, /unknown HUD slot "middle"/);
  assert.deepEqual(result.slots, ['left', 'top-center', 'bottom-left', 'throttle', 'card', 'bottom']);
  assert.equal(result.count, 1);
  assert.equal(result.firstGone, true);
  assert.equal(result.left, 0);
});

for (const size of ['phone', 'desktop']) {
  test(`HUD widgets in every slot stay clear of the controls at ${size} size (${SIZES[size].width}x${SIZES[size].height})`, async () => {
    await game.setSize(size);
    // the water bomber shows the objective panel, the target marker and the action button
    await game.startTask('fire', { seed: 7 });
    await game.evaluate(addSampleWidgets);
    await game.advance(1);
    const layout = await game.evaluate(measureHud);
    for (const needed of ['throttle', 'flaps', 'action', 'objective', 'navMap', 'stickZone', 'instruments']) {
      assert.ok(layout.fixed[needed], `${size}: ${needed} is on screen for the check`);
    }
    assertWidgetsClear(layout, size);
    await game.screenshot(path.join(ARTIFACTS, `hud-widgets-${size}.png`));

    // the instructor's stick display is the other thing that takes room (the large map fills the screen and a map the
    // pilot made larger covers what it lies on, by choice: tests/e2e/nav-map-panel.test.js)
    await game.startTask('school', { seed: 7 });
    await game.advance(1);
    const school = await game.evaluate(measureHud);
    // the eight, the lesson's caption (card slot) and its phase chip where there is room for it (not on a phone: css/school.css)
    assertWidgetsClear(school, `${size} (landing school)`, size === 'phone' ? 9 : 10);
    await game.screenshot(path.join(ARTIFACTS, `hud-widgets-${size}-school.png`));
    await game.evaluate(() => {
      window.testWidgets.forEach(widget => widget.remove());
      window.SeaplaneSim.ui.action(null, null, 'test');
    });
    await game.startTask('free'); // ending the lesson removes its chip
    assert.deepEqual(await game.evaluate(() => [...document.querySelectorAll('[data-widget]')].map(el => el.dataset.widget)), ['engine-switch']);
  });
}

test('empty slots take no room', async () => {
  const sizes = await game.evaluate(() => ['slot-left', 'slot-top-center', 'slot-bottom-left', 'slot-card', 'slot-bottom'].map(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return r.width * r.height;
  }));
  assert.deepEqual(sizes, [0, 0, 0, 0, 0]);
});

test('the toast shows its text and kind and can be hidden; nothing is put in the middle of the view', async () => {
  await game.setSize('phone');
  await game.startTask('free');
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const toast = document.getElementById('toast');
    sim.ui.toast('Cabin discovered');
    const plain = { text: toast.textContent, on: toast.classList.contains('on'), kind: toast.dataset.kind };
    sim.ui.toast('Low fuel: about 20 min left at cruise', 60, 'warn');
    const edge = getComputedStyle(toast).borderLeftColor;
    const warn = { text: toast.textContent, on: toast.classList.contains('on'), kind: toast.dataset.kind, className: toast.className };
    // the stall warning's class is not a toast's: a 'warn' toast keeps the toast's place and size
    const fontPx = parseFloat(getComputedStyle(toast).fontSize);
    sim.ui.toast(null);
    const hidden = !toast.classList.contains('on');
    return { plain, warn, edge, fontPx, hidden, banner: 'banner' in sim.ui, bannerEl: !!document.getElementById('banner') };
  });
  assert.deepEqual(result.plain, { text: 'Cabin discovered', on: true, kind: 'info' });
  assert.deepEqual(result.warn, { text: 'Low fuel: about 20 min left at cruise', on: true, kind: 'warn', className: 'toast msg-tap on' });
  assert.equal(result.edge, 'rgb(255, 178, 62)', 'an amber edge (--caution)');
  assert.ok(result.fontPx <= 14, `small text (${result.fontPx} px)`);
  assert.equal(result.hidden, true);
  assert.equal(result.banner, false, 'sim.ui.banner is gone');
  assert.equal(result.bannerEl, false, 'no #banner element');
});

test('the action button is shared: the latest owner is on the button and removing it reveals the one below', async () => {
  await game.startTask('free');
  const result = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const button = document.getElementById('b-act');
    const label = () => (button.hidden ? null : document.getElementById('b-act-l').textContent);
    const calls = [];
    const steps = [label()];
    sim.ui.action('REFUEL', () => calls.push('refuel'), 'aircraft');
    steps.push(label());
    sim.ui.action('UNLOAD', () => calls.push('unload'), 'career');
    steps.push(label());
    button.click();
    sim.ui.action('LOAD', () => calls.push('load'), 'career'); // same owner: replaces its own
    steps.push(label());
    sim.ui.pressAction();
    sim.ui.action(null, null, 'career');
    steps.push(label());
    sim.ui.pressAction();
    sim.ui.action(null, null, 'aircraft');
    steps.push(label());
    return { steps, calls, pressedNothing: sim.ui.pressAction() };
  });
  assert.deepEqual(result.steps, [null, 'REFUEL', 'UNLOAD', 'LOAD', 'REFUEL', null]);
  assert.deepEqual(result.calls, ['unload', 'load', 'refuel']);
  assert.equal(result.pressedNothing, false);
});

test("the running task's action stays on the button whatever features set after it", async () => {
  await game.startTask('free');
  const steps = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const button = document.getElementById('b-act');
    const label = () => (button.hidden ? null : document.getElementById('b-act-l').textContent);
    const calls = [];
    sim.ui.action('DROP', () => calls.push('drop'), 'task');
    sim.ui.action('UNLOAD', () => calls.push('unload'), 'aircraft');
    const seen = [label()];
    sim.ui.pressAction();
    sim.ui.action(null, null, 'task');
    seen.push(label());
    sim.ui.pressAction();
    sim.ui.action(null, null, 'aircraft');
    return { seen, calls };
  });
  assert.deepEqual(steps, { seen: ['DROP', 'UNLOAD'], calls: ['drop', 'unload'] });
});

test("a task's ctx.action still drives the button and is cleared when the task ends", async () => {
  await game.startTask('school', { seed: 3 });
  await game.advance(0.5);
  const during = await game.evaluate(() => {
    const button = document.getElementById('b-act');
    return button.hidden ? null : document.getElementById('b-act-l').textContent;
  });
  assert.equal(during, 'TAKE OVER', 'landing school offers to hand over the controls');
  await game.startTask('free');
  const afterwards = await game.evaluate(() => document.getElementById('b-act').hidden);
  assert.equal(afterwards, true);
});

/* ---------- the target marker keeps clear of the HUD ---------- */

/**
 * Page side: puts the navigation target straight ahead, at a distance and height whose marker lands on the objective
 * panel (over: true) or somewhere clear of every HUD box and of the screen's edge band (over: false), draws, and says
 * where the marker is, where its pin would stand on the target (wantX), and whether it faded out (class under-hud).
 */
async function markerAt(over) {
  const sim = window.SeaplaneSim;
  await sim.debug.renderFrames(2);
  const boxes = [...document.querySelectorAll('.tl .inst,#slot-left>*,#slot-top-center>*,#obj,.tr .btn,#nav,.thr-col,.thr .rd,.br .btn')]
    .map(el => el.getBoundingClientRect()).filter(r => r.width && r.height);
  const objective = document.getElementById('obj').getBoundingClientRect();
  const heading = sim.plane.heading * Math.PI / 180;
  const v = new THREE.Vector3();
  const EDGE_PX = 70; // the marker turns into an edge arrow within 60 px of the screen's edge (hud.js)
  const mk = document.getElementById('mk');
  const w = (mk.offsetWidth || 40) / 2 + 6, h = (mk.offsetHeight || 52) + 6; // the pin and its distance, a little more
  const pinBox = (sx, sy) => ({ left: sx - w, right: sx + w, top: sy - h, bottom: sy });
  const hits = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const onScreen = box => box.top > EDGE_PX && box.bottom < innerHeight - EDGE_PX;
  const wanted = box => {
    const middle = (box.top + box.bottom) / 2;
    if (over) return middle > objective.top && middle < objective.bottom;
    return onScreen(box) && !boxes.some(b => hits(box, b));
  };
  let chosen = null, wantX = null;
  for (const d of [3000, 1500, 800, 400, 200, 120]) {
    const x = sim.plane.pos.x + Math.sin(heading) * d;
    const z = sim.plane.pos.z - Math.cos(heading) * d;
    for (let y = 0; y <= 2000 && !chosen; y += 10) {
      v.set(x, y === 0 ? 3 : y, z).project(camera); // a target on the water (y 0) is drawn 3 m up
      const sx = (v.x * 0.5 + 0.5) * innerWidth;
      if (wanted(pinBox(sx, (-v.y * 0.5 + 0.5) * innerHeight))) {
        chosen = { x, y, z };
        wantX = sx;
      }
    }
    if (chosen) break;
  }
  sim.map.setTarget({ x: chosen.x, y: chosen.y, z: chosen.z, label: 'Test' }, 'test');
  await sim.debug.renderFrames(3);
  const r = mk.getBoundingClientRect();
  const marker = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  sim.map.clearTarget('test');
  return {
    chosen, wantX, objective: [objective.top, objective.bottom], marker, shown: !mk.hidden, edge: mk.classList.contains('edge'), under: mk.classList.contains('under-hud'),
    onObjective: hits(marker, objective), onAnyBox: boxes.some(b => hits(marker, b)),
  };
}

test('the target marker moves clear of the objective panel instead of fading, and stays on its target where it is clear', async () => {
  await game.startTask('rings', { seed: 2 });
  await game.advance(1);
  const over = await game.evaluate(markerAt, true);
  assert.ok(over.chosen != null, 'a height that puts the marker on the objective panel');
  assert.equal(over.shown, true);
  assert.equal(over.edge, false);
  assert.equal(over.onObjective, false, `it moves off the panel: ${JSON.stringify(over)}`);
  assert.equal(over.onAnyBox, false, JSON.stringify(over));
  assert.equal(over.under, false, 'it never fades');
  assert.ok(Math.abs((over.marker.left + over.marker.right) / 2 - over.wantX) < 1, 'it keeps its place across the screen');
  // 300 m up the water ahead is low in the view, clear of the HUD's boxes
  await game.evaluate(() => window.SeaplaneSim.debug.reset({ x: 0, z: 0, headingDeg: 0, y: 300, speed: 50 }));
  const clear = await game.evaluate(markerAt, false);
  assert.ok(clear.chosen != null, 'a height that puts the marker clear of the HUD');
  assert.equal(clear.onAnyBox, false, JSON.stringify(clear));
  assert.equal(clear.under, false, 'it shows');
  assert.ok(Math.abs((clear.marker.left + clear.marker.right) / 2 - clear.wantX) < 1, 'on its target');
  await game.startTask('free');
});

/* ---------- a phone held upright ---------- */

/** Page side: draws (the HUD is updated with the picture), then the HUD boxes that are shown, by name (css/base.css, the portrait block). */
async function measureUpright() {
  await window.SeaplaneSim.debug.renderFrames(3);
  const selectors = {
    instruments: '.tl-row', aircraft: '#slot-left', buttons: '.tr', chips: '#slot-top-center', objective: '#obj', navMap: '#nav',
    caption: '.school-cap.on', coach: '#coach', throttle: '#thr', power: '.thr .rd',
    bottomLeft: '#slot-bottom-left', engine: '#b-eng', action: '#b-act', flaps: '#b-flaps', toast: '#toast.on',
  };
  const boxes = {};
  for (const [name, selector] of Object.entries(selectors)) {
    const el = document.querySelector(selector);
    if (!el || el.closest('[hidden]') || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) boxes[name] = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }
  // every control scheme works upright, so nothing asks the pilot to turn the phone
  const asksToTurn = /turn (your|the) phone|phone sideways/i.test(document.body.innerText);
  return { boxes, view: { width: innerWidth, height: innerHeight }, asksToTurn };
}

function assertUprightClear({ boxes, view, asksToTurn }, needed, label) {
  assert.equal(asksToTurn, false, `${label}: no prompt to turn the phone sideways`);
  for (const name of needed) assert.ok(boxes[name], `${label}: ${name} is on screen for the check`);
  const names = Object.keys(boxes);
  for (const [i, name] of names.entries()) {
    const box = boxes[name];
    assert.ok(box.left >= 0 && box.top >= 0 && box.right <= view.width && box.bottom <= view.height, `${label}: ${name} is inside the screen`);
    for (const other of names.slice(i + 1)) {
      assert.ok(!overlaps(box, boxes[other]), `${label}: ${name} overlaps ${other} ${JSON.stringify([box, boxes[other]])}`);
    }
  }
}

test('a phone held upright: the HUD boxes keep clear of each other, and nothing asks to turn the phone', async () => {
  await game.setSize({ width: 390, height: 844 });
  for (const text of ['Small', 'Medium']) {
    await game.evaluate(label => {
      const row = document.querySelector('#settings [data-setting="textSize"]');
      [...row.querySelectorAll('.seg button')].find(button => button.textContent === label).click();
    }, text);
    // the water bomber: the objective panel, the nav map, the action button over the flaps
    await game.startTask('fire', { seed: 7 });
    await game.evaluate(() => window.SeaplaneSim.ui.action('UNLOAD', () => {}, 'test'));
    await game.advance(1);
    assertUprightClear(await game.evaluate(measureUpright),
      ['instruments', 'buttons', 'objective', 'navMap', 'throttle', 'power', 'action', 'flaps'], `fire, ${text}`);
    // a long toast: under MAP | CAM | MENU, beside the aircraft panel and above the nav map
    await game.evaluate(message => window.SeaplaneSim.ui.toast(message, 30), LONG_TOAST);
    assertUprightClear(await game.evaluate(measureUpright), ['toast', 'buttons', 'navMap'], `fire with a toast, ${text}`);
    await game.evaluate(() => document.getElementById('toast').classList.remove('on'));
    await game.screenshot(path.join(ARTIFACTS, `hud-upright-${text.toLowerCase()}.png`));
    await game.evaluate(() => window.SeaplaneSim.ui.action(null, null, 'test'));
    // the landing school: the instructor's stick display and the caption
    await game.startTask('school', { seed: 7 });
    await game.advance(3);
    const school = await game.evaluate(measureUpright);
    assertUprightClear(school, ['coach', 'caption', 'navMap', 'throttle', 'flaps'], `school, ${text}`);
    await game.screenshot(path.join(ARTIFACTS, `hud-upright-${text.toLowerCase()}-school.png`));
  }
  await game.evaluate(() => {
    const row = document.querySelector('#settings [data-setting="textSize"]');
    [...row.querySelectorAll('.seg button')].find(button => button.textContent === 'Small').click();
  });
  await game.startTask('free');
  await game.setSize('phone');
});

/* ---------- the toast keeps out of the way ---------- */

/**
 * Page side: shows `message` as a toast, draws, and returns its rectangle, the aircraft's on the screen (its
 * span, length and height projected through the camera) and those of the controls and the HUD's boxes.
 */
async function toastLayout(message) {
  const sim = window.SeaplaneSim;
  sim.ui.toast(message, 30);
  await sim.debug.renderFrames(2);
  const rect = el => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  const boxes = {};
  const selectors = {
    instruments: '.tl-row', leftSlot: '#slot-left', buttons: '.tr', chips: '#slot-top-center', objective: '#obj',
    navMap: '#nav', throttle: '#thr', power: '.thr .rd', engine: '#b-eng', flaps: '#b-flaps', action: '#b-act',
    bottomLeft: '#slot-bottom-left',
  };
  for (const [name, selector] of Object.entries(selectors)) {
    const el = document.querySelector(selector);
    if (!el || el.closest('[hidden]') || !el.getClientRects().length) continue;
    const r = rect(el);
    if (r.right > r.left && r.bottom > r.top) boxes[name] = r;
  }
  // the aircraft: its wings, floats and fin, as the chase camera shows them
  const p = sim.plane.pos;
  const h = sim.plane.heading * Math.PI / 180;
  const fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
  const v = new THREE.Vector3();
  const aircraft = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const along of [-6, 5]) for (const across of [-7.5, 7.5]) for (const up of [-2.5, 2.5]) {
    v.set(p.x + fx * along + rx * across, p.y + up, p.z + fz * along + rz * across).project(camera);
    const sx = (v.x * 0.5 + 0.5) * innerWidth, sy = (-v.y * 0.5 + 0.5) * innerHeight;
    aircraft.left = Math.min(aircraft.left, sx); aircraft.right = Math.max(aircraft.right, sx);
    aircraft.top = Math.min(aircraft.top, sy); aircraft.bottom = Math.max(aircraft.bottom, sy);
  }
  const toast = document.getElementById('toast');
  const solid = /^rgb\(/.test(getComputedStyle(toast).backgroundColor); // rgb(), not rgba(): no see-through
  return { toast: rect(toast), on: toast.classList.contains('on'), fontPx: parseFloat(getComputedStyle(toast).fontSize), solid, aircraft, boxes, view: { width: innerWidth, height: innerHeight } };
}

test('a toast is compact and keeps clear of the aircraft, the controls and the HUD, at desktop, sideways and upright', async () => {
  const sizes = [['desktop', { width: 1280, height: 720 }], ['sideways', { width: 844, height: 390 }], ['upright', { width: 390, height: 844 }]];
  for (const [name, size] of sizes) {
    await game.setSize(size);
    for (const task of ['free', 'rings']) {
      await game.startTask(task, { seed: 4 });
      await game.advance(1);
      for (const message of ['Engine off: press START (or I) to start it', LONG_TOAST, LONG_GRADE_TOAST]) {
        const layout = await game.evaluate(toastLayout, message);
        const label = `${name}, ${task}, "${message.slice(0, 20)}..."`;
        assert.equal(layout.on, true, `${label}: shown`);
        assert.ok(layout.fontPx <= 13, `${label}: small text (${layout.fontPx} px)`);
        assert.equal(layout.solid, true, `${label}: a solid ground, nothing shows through`);
        assert.ok(layout.toast.bottom - layout.toast.top <= 80, `${label}: a slim box ${JSON.stringify(layout.toast)}`);
        const { toast, view } = layout;
        assert.ok(toast.left >= 0 && toast.top >= 0 && toast.right <= view.width && toast.bottom <= view.height, `${label}: inside the screen`);
        assert.ok(!overlaps(toast, layout.aircraft), `${label}: clear of the aircraft ${JSON.stringify([toast, layout.aircraft])}`);
        for (const [box, r] of Object.entries(layout.boxes)) {
          assert.ok(!overlaps(toast, r), `${label}: clear of ${box} ${JSON.stringify([toast, r])}`);
        }
      }
      await game.screenshot(path.join(ARTIFACTS, `hud-toast-${name}-${task}.png`));
      await game.evaluate(() => document.getElementById('toast').classList.remove('on'));
    }
  }
  await game.startTask('free');
  await game.setSize('phone');
});

/* ---------- a tap closes a message ---------- */

/** Page side: the centre of the element `selector`, and whether a tap there lands on it (nothing is over it). */
function tapPoint(selector) {
  const el = document.querySelector(selector);
  const r = el.getBoundingClientRect();
  const x = r.left + r.width * 0.3, y = r.top + r.height / 2;
  const top = document.elementFromPoint(x, y);
  return { x, y, onIt: !!top && el.contains(top) };
}

/** Page side: counts every touch that reaches the window (the stick, the orbit camera and the map listen there or below). */
function countReached() {
  window.reachedWindow = 0;
  if (window.countReachedOn) return;
  window.countReachedOn = true;
  const count = () => { window.reachedWindow += 1; };
  window.addEventListener('pointerdown', count);
  window.addEventListener('touchstart', count, { passive: true });
}

async function tapOn(selector) {
  const point = await game.evaluate(tapPoint, selector);
  assert.equal(point.onIt, true, `${selector}: nothing is over it`);
  await game.page.touchscreen.tap(point.x, point.y);
  await game.page.waitForTimeout(50);
}

test('a tap anywhere on a message closes it, does not reach the controls under it, and a button on a card still works', async () => {
  for (const size of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
    await game.setSize(size);
    await game.startTask('free', { seed: 4 });
    await game.advance(1);
    await game.evaluate(countReached);
    // the toast
    await game.evaluate(() => window.SeaplaneSim.ui.toast('Waterfall found: Fossli Falls', 30, 'good'));
    await tapOn('#toast');
    assert.equal(await game.evaluate(() => document.getElementById('toast').classList.contains('on')), false, 'the toast closed');
    // the task card: closed until its words change
    await tapOn('#obj');
    await game.advance(1);
    assert.equal(await game.evaluate(() => document.getElementById('obj').hidden), true, 'the task card closed and stays closed');
    // a card with a button (the radio card is one): the button works and keeps the card; a tap beside it closes it
    await game.evaluate(() => {
      const sim = window.SeaplaneSim;
      const card = document.createElement('div');
      card.className = 'wk-slip';
      // the button well away from the words: a tap close to a button lands on it (the browser's touch adjustment)
      card.innerHTML = '<div class="wk-slip-t">A call</div><button type="button" class="wk-radio-btn" style="margin-top:48px">Take</button>';
      window.testCard = { pressed: 0, closed: 0 };
      card.querySelector('button').addEventListener('click', () => { window.testCard.pressed += 1; });
      const widget = sim.ui.addHudWidget({ id: 'test-card', slot: 'card', element: card });
      sim.ui.tapToClose(card, () => { window.testCard.closed += 1; widget.remove(); });
    });
    await tapOn('[data-widget="test-card"] button');
    assert.deepEqual(await game.evaluate(() => window.testCard), { pressed: 1, closed: 0 }, 'the button works; the card stays');
    await tapOn('[data-widget="test-card"] .wk-slip-t');
    assert.deepEqual(await game.evaluate(() => window.testCard), { pressed: 1, closed: 1 }, 'a tap beside the button closes the card');
    assert.equal(await game.evaluate(() => window.reachedWindow), 0, 'no tap on a message reached the flight controls or the map');
    // a new task card shows again
    await game.startTask('free', { seed: 4 });
    await game.advance(0.5);
    assert.equal(await game.evaluate(() => document.getElementById('obj').hidden), false, 'the next task card shows');
  }
  await game.setSize('phone');
  game.assertNoErrors();
});

/* ---------- nav map ---------- */

test('a map layer is drawn with a 2D context and a view that projects world positions', async () => {
  await game.startTask('free');
  const result = await game.evaluate(async () => {
    const sim = window.SeaplaneSim;
    resetPlane(0, 0, 0); /* global resetPlane */ // the nose north, so the heading-up map has north up
    const seen = [];
    const remove = sim.map.addLayer((g, view) => {
      const ahead = view.project(sim.plane.pos.x, sim.plane.pos.z - 500, [0, 0]);
      const east = view.project(sim.plane.pos.x + 500, sim.plane.pos.z, [0, 0]);
      const self = view.project(sim.plane.pos.x, sim.plane.pos.z, [0, 0]);
      const far = view.project(sim.plane.pos.x + 1e6, sim.plane.pos.z, [0, 0]);
      seen.push({
        isContext: g instanceof CanvasRenderingContext2D,
        size: view.size, width: view.width, height: view.height, unit: view.unit, scale: view.scale, radiusM: view.radiusM,
        centerX: view.centerX, centerZ: view.centerZ, headingRad: view.headingRad,
        ahead: [...ahead], east: [...east], self: [...self],
        selfInside: view.inside(self, 0), farInside: view.inside(far, 0),
      });
      g.fillStyle = '#ff00ff';
      g.fillRect(self[0] - 3 * view.unit, self[1] - 3 * view.unit, 6 * view.unit, 6 * view.unit);
    });
    sim.map.addLayer(() => {
      throw new Error('layer bug');
    });
    await sim.debug.renderFrames(5); // the HUD redraws the map every 0.066 s of frames: at least once in 5 frames
    const count = seen.length;
    remove();
    await sim.debug.renderFrames(5);
    return { view: seen[0], count, countAfterRemove: seen.length };
  });
  assert.ok(result.count >= 1, 'the layer was drawn');
  assert.equal(result.countAfterRemove, result.count, 'a removed layer is not drawn again');
  const view = result.view;
  assert.equal(view.isContext, true);
  // the map is as wide as its panel and as high as the pilot made it: the centre is the middle of both
  const midX = view.width / 2, midY = view.height / 2;
  assert.ok(view.width > 0 && view.height > 0 && view.size === Math.min(view.width, view.height), 'width, height, and size: the shorter of them');
  assert.ok(Math.abs(view.self[0] - midX) < 1e-6 && Math.abs(view.self[1] - midY) < 1e-6, 'the aircraft is at the centre');
  // heading-up map, aircraft pointing north: north is up, east is right
  assert.ok(Math.abs(view.ahead[0] - midX) < 1e-6 && view.ahead[1] < midY, 'ahead is up');
  assert.ok(view.east[0] > midX && Math.abs(view.east[1] - midY) < 1e-6, 'east is right');
  assert.ok(Math.abs((midY - view.ahead[1]) - 500 * view.scale) < 1e-6, 'scale is pixels per metre');
  assert.ok(Math.abs(view.radiusM * view.scale - view.size / 2) < 1e-6, 'radiusM is the distance to the nearer map edge');
  assert.equal(view.selfInside, true);
  assert.equal(view.farInside, false);
  const errors = game.clearErrors();
  assert.equal(errors.length, 1, 'a failing layer is reported once');
  assert.match(errors[0], /map layer/);
});

test('no unexpected errors were logged', () => game.assertNoErrors());
