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

/**
 * What a pay slip came to, in words: "paid $338"; "the fuel took all the pay" at $0; and when the fuel cost more than
 * the job paid, "fuel $15 over the pay" (never "paid -$15").
 */
export function paidText(totalUsd) {
  const whole = Math.round(Number(totalUsd) || 0);
  if (whole > 0) return 'paid ' + money(whole);
  if (whole === 0) return 'the fuel took all the pay';
  return 'fuel ' + money(-whole) + ' over the pay';
}

/** "6.1 km" (one decimal). */
export function km(metres) {
  return (Math.max(0, metres) / METRES_PER_KM).toFixed(1) + ' km';
}
