// Totals other features add to the logbook (the work mode's jobs flown, money earned, cabins found).
// The feature that owns a figure keeps it and says what it is now; the logbook only shows it, so nothing
// is counted twice and nothing of another feature is saved here. Pure: no DOM, no sim.

function textOrNull(value) {
  return value == null || value === '' ? null : String(value);
}

/**
 * -> { add(spec), list() }
 *   add({ id, label, value })  value(): the figure as text now, or null to leave the box out (nothing to
 *                              show yet). Adding an id again replaces it. -> { remove() }, or null for a bad spec
 *   list()                     -> [{ id, label, value }] in the order added, without the ones that have
 *                              nothing to show or whose value() threw
 */
export function createExtraTotals() {
  const specs = [];

  function removeSpec(spec) {
    const index = specs.indexOf(spec);
    if (index >= 0) specs.splice(index, 1);
  }

  function add(spec) {
    if (!spec || typeof spec.id !== 'string' || !spec.id || typeof spec.value !== 'function') return null;
    removeSpec(specs.find(other => other.id === spec.id));
    const kept = { id: spec.id, label: String(spec.label || spec.id), value: spec.value };
    specs.push(kept);
    return { remove: () => removeSpec(kept) };
  }

  /** What one total reads now; a provider that throws must not take the logbook down with it. */
  function read(spec) {
    try {
      return textOrNull(spec.value());
    } catch (err) {
      return null;
    }
  }

  function list() {
    const out = [];
    for (const spec of specs) {
      const value = read(spec);
      if (value !== null) out.push({ id: spec.id, label: spec.label, value });
    }
    return out;
  }

  return { add, list };
}
