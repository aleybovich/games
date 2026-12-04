// Numbers and angles as the debrief writes them, in the game's units (kt, ft, ft/min, degrees).
// Pure: no DOM, no THREE, no sim.

/** 1150 -> "1,150" (rounded; the sign is kept). */
export function groupThousands(value) {
  const rounded = Math.round(value);
  const digits = String(Math.abs(rounded));
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return (rounded < 0 ? '-' : '') + out;
}

/** A vertical speed in ft/min, to the nearest 10 above 100: 1147 -> "1,150". */
export function formatFpm(value) {
  const magnitude = Math.abs(value) >= 100 ? Math.round(value / 10) * 10 : Math.round(value);
  return groupThousands(magnitude);
}

/** A height in feet, to the nearest 10 above 100: 656 -> "660". */
export function formatFeet(value) {
  return formatFpm(value);
}

/** Whole knots, kilograms or percent: "72". */
export function formatWhole(value) {
  return groupThousands(value);
}

/** A nose attitude: "5° nose-up", "3° nose-down", "level". */
export function formatPitch(pitchDeg) {
  const degrees = Math.round(pitchDeg);
  if (degrees > 0) return degrees + '° nose-up';
  if (degrees < 0) return -degrees + '° nose-down';
  return 'level';
}

/** A bank: "12° right", "8° left", "wings level". */
export function formatBank(bankDeg) {
  const degrees = Math.round(Math.abs(bankDeg));
  if (degrees === 0) return 'wings level';
  return degrees + '° ' + (bankDeg < 0 ? 'left' : 'right');
}

/** A flap notch as the cockpit labels it: "flaps up", "flaps 15", "flaps 30". */
export function formatFlaps(notch) {
  return ['flaps up', 'flaps 15', 'flaps 30'][Math.max(0, Math.min(2, Math.round(notch) || 0))];
}

/** A share of full power: 0.8 -> "80%". */
export function formatPercent(share) {
  return Math.round(share * 100) + '%';
}

/** Seconds with one decimal below 10: "1.5 s", "12 s". */
export function formatSeconds(seconds) {
  return (seconds < 10 ? Math.round(seconds * 10) / 10 : Math.round(seconds)) + ' s';
}
