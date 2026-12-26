// Numbers and angles as the debrief writes them, in the game's units (kt, ft, ft/min, degrees).
// Pure: no DOM, no BABYLON, no sim.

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

/** A share of full power to the nearest 5%: 0.23 -> "25%". */
export function formatPercentNear(share) {
  return Math.round(share * 20) * 5 + '%';
}

/** A compass direction the wind comes from, to the nearest 10°: 238 -> "240°", 2 -> "360°" (as pilots say it). */
export function formatFromDeg(fromDeg) {
  const tens = Math.round((((fromDeg % 360) + 360) % 360) / 10) * 10;
  const degrees = tens === 0 ? 360 : tens;
  return (degrees < 100 ? '0' : '') + degrees + '°';
}

/** The wind as the pilot is told it: "from 240° at 12 kt", or "calm" below 1 kt. */
export function formatWind(wind) {
  if (!wind || !(wind.speedKt >= 1)) return 'calm';
  return 'from ' + formatFromDeg(wind.fromDeg) + ' at ' + Math.round(wind.speedKt) + ' kt';
}

/** Seconds before the impact as the timeline shows them, with a real minus sign: 12 -> "−12 s", 1.5 -> "−1.5 s", 0 -> "now". */
export function formatBefore(seconds) {
  const magnitude = Math.abs(seconds);
  const shown = magnitude < 3 ? Math.round(magnitude * 10) / 10 : Math.round(magnitude);
  return shown === 0 ? 'now' : '−' + shown + ' s';
}

/** A vertical speed in words: "sink 1,800 ft/min", "climbing 500 ft/min", or "level" within levelFpm. */
export function formatVertical(vsFpm, levelFpm) {
  if (vsFpm <= -levelFpm) return 'sink ' + formatFpm(-vsFpm) + ' ft/min';
  if (vsFpm >= levelFpm) return 'climbing ' + formatFpm(vsFpm) + ' ft/min';
  return 'level';
}

/** A nose attitude in short: "5° up", "3° down", "level". */
export function formatNose(pitchDeg) {
  const degrees = Math.round(pitchDeg);
  if (degrees > 0) return degrees + '° up';
  if (degrees < 0) return -degrees + '° down';
  return 'level';
}

/** A bank in short: "13° right", "8° left", "level". */
export function formatBankShort(bankDeg) {
  const bank = formatBank(bankDeg);
  return bank === 'wings level' ? 'level' : bank;
}
