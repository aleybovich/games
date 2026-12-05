// The work mode's money moves wired to the sim: each one saves and emits `career:money`. Wiring only:
// the rules are work-model.js (earn, spend, charge).
import { charge, earn, spend } from './work-model.js';

/** work: the journey's state; saveNow(): saves it. -> { announce(change, reason), earn, spend, charge }. */
export function createMoney(sim, work, saveNow) {
  function announce(change, reason) {
    sim.emit('career:money', { money: work.money, change, reason });
  }

  /** Runs move(work, usd, ...), and when it went through saves and tells. */
  function moved(ok, change, reason) {
    if (!ok) return false;
    saveNow();
    announce(change, reason);
    return true;
  }

  return {
    announce,
    /** usd > 0 added. */
    earn: (usd, reason) => moved(earn(work, usd), usd, reason || 'earn'),
    /** usd taken when there is enough, never into the red. */
    spend: (usd, reason) => moved(spend(work, usd), -usd, reason || 'spend'),
    /** A cost paid even into the red, or only down to floorUsd when given (W6 builds the overdraft on this). */
    charge: (usd, reason, floorUsd) => moved(charge(work, usd, floorUsd), -usd, reason || 'charge'),
  };
}
