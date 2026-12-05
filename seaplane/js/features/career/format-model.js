// Words and numbers for the work mode's cards, HUD and slips. Pure.

const METRES_PER_KM = 1000;

/** "$1,240"; "-$50" below zero. Whole dollars. */
export function money(usd) {
  const whole = Math.round(Number(usd) || 0);
  const digits = String(Math.abs(whole)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (whole < 0 ? '-$' : '$') + digits;
}

/** "+$255" / "-$40": a line of a pay slip. */
export function signedMoney(usd) {
  const whole = Math.round(Number(usd) || 0);
  return (whole < 0 ? '-' : '+') + money(Math.abs(whole));
}

/** "6.1 km" (one decimal). */
export function km(metres) {
  return (Math.max(0, metres) / METRES_PER_KM).toFixed(1) + ' km';
}
