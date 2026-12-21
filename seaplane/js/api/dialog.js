'use strict';
/* A dialog over everything (sim.ui.openDialog): a panel in the middle of the window with a title, a body the caller
   fills and a row of buttons. While it is open nothing under it takes a touch, a click or a key; Escape closes it.
   One at a time: opening another closes the one before. Works on the DOM only (css/dialog.css). */
(function () {
  const FOCUSABLE = 'button:not([disabled]):not([hidden]), [href], select, [tabindex]:not([tabindex="-1"])';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /** One button of the dialog's row. action: { label, onClick, kind ('warn' for one that destroys), focus }. */
  function actionButton(action) {
    const button = element('button', action.kind === 'warn' ? 'btn dlg-warn' : 'btn', action.label);
    button.type = 'button';
    if (action.id) button.dataset.action = action.id;
    button.addEventListener('click', action.onClick);
    return button;
  }

  /** host: the element the dialog is put into (document.body). */
  function createDialogUi(host) {
    let current = null; // { overlay, onClose }

    function visible(node) {
      return node.offsetParent !== null || node === document.activeElement;
    }

    /** Tab and Shift+Tab stay inside the dialog. */
    function keepFocusInside(event, panel) {
      const stops = Array.prototype.filter.call(panel.querySelectorAll(FOCUSABLE), visible);
      if (!stops.length) return;
      const first = stops[0];
      const last = stops[stops.length - 1];
      const outside = !panel.contains(document.activeElement);
      if (event.shiftKey && (outside || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (outside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    }

    // While a dialog is open no key reaches the game (its listeners are on the window, after this one in the
    // capture phase): Escape closes, Tab stays inside, the buttons take Enter and Space themselves.
    function onKeyDown(event) {
      if (!current) return;
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'Tab') {
        keepFocusInside(event, current.panel);
      }
    }

    function stop(event) {
      event.stopPropagation();
    }

    function close() {
      if (!current) return;
      const closing = current;
      current = null;
      closing.overlay.remove();
      if (closing.returnFocus && document.contains(closing.returnFocus)) closing.returnFocus.focus();
      if (closing.onClose) closing.onClose();
    }

    function setActions(row, actions) {
      row.textContent = '';
      let focus = null;
      (actions || []).forEach(function (action) {
        const button = actionButton(action);
        row.appendChild(button);
        if (action.focus) focus = button;
      });
      row.hidden = !row.children.length;
      if (focus) focus.focus();
    }

    /**
     * spec: { id, title, content (an element, the body), actions: [{ id, label, onClick, kind, focus }], onClose,
     * wide (a panel as wide as the window lets it, for a large picture) }.
     * onClose() runs once, however the dialog closes (Escape, handle.close(), another dialog opened).
     * Returns { element (the panel), body, setTitle(text), setContent(element), setActions(actions), close(), isOpen() }.
     */
    function open(spec) {
      close();
      const overlay = element('div', 'dlg-ov');
      const panel = element('div', 'dlg');
      const title = element('h2', 'dlg-title', spec.title || '');
      const body = element('div', 'dlg-body');
      const row = element('div', 'dlg-actions');
      if (spec.id) overlay.dataset.dialog = spec.id;
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      panel.setAttribute('aria-label', spec.title || '');
      panel.tabIndex = -1;
      if (spec.wide) panel.classList.add('dlg-wide');
      if (spec.content) body.appendChild(spec.content);
      panel.append(title, body, row);
      overlay.appendChild(panel);
      // a touch or a click on the dialog reaches nothing under it (the stick, the camera, the map, the menu)
      ['pointerdown', 'touchstart', 'mousedown', 'click', 'wheel'].forEach(function (type) {
        overlay.addEventListener(type, stop);
      });
      const mine = { overlay: overlay, panel: panel, onClose: spec.onClose, returnFocus: document.activeElement };
      current = mine;
      host.appendChild(overlay);
      panel.focus();
      setActions(row, spec.actions);
      return {
        element: panel,
        body: body,
        setTitle: function (text) {
          title.textContent = text;
          panel.setAttribute('aria-label', text);
        },
        setContent: function (content) {
          body.textContent = '';
          body.appendChild(content);
          body.scrollTop = 0;
        },
        setActions: function (actions) {
          setActions(row, actions);
        },
        close: function () {
          if (current === mine) close();
        },
        isOpen: function () {
          return current === mine;
        },
      };
    }

    window.addEventListener('keydown', onKeyDown, true);
    return { open: open };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createDialogUi = createDialogUi;
})();
