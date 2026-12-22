// Telling the player that a Coast Air captain's aircraft is lost (PLAN row 66, ARCHITECTURE 4.18.4, *A wreck is a
// loss*): a card in the HUD's card slot for the first loss not told yet, while the work game flies (never on a menu,
// the pause or the crash screen: a loss that came then, or just before the game was closed, is told when play goes
// on). It stays until the player taps it; the next one follows. Seeing the Company view, whose lines say the same,
// counts as told. Wiring only: what a loss is and what it says is company-loss-model.js, the card company-loss-view.js.
import { LOSS } from './company-config.js';
import { dismissLoss, lostText, tellAll, untoldLoss } from './company-loss-model.js';
import { createLossCard } from './company-loss-view.js';

/**
 * journey: journey-wiring.js (its work holds the company); counting(): the work game flies and the aircraft is not a
 * wreck. -> { seen() (the Company view shows the lines), dismiss(n) -> true when that line was there }.
 */
export function createLossNotes(sim, journey, counting) {
  const company = () => journey.work.company;
  const card = createLossCard({ title: LOSS.CARD_TITLE, hint: LOSS.CARD_HINT });
  let widget = null;
  /** The loss the card is about, while it is up. */
  let shown = null;

  function hide() {
    if (widget) widget.remove();
    widget = null;
    shown = null;
  }

  function show(loss) {
    shown = loss;
    card.set(lostText(loss));
    if (!widget) widget = sim.ui.addHudWidget({ id: LOSS.CARD_ID, slot: LOSS.CARD_SLOT, element: card.element });
  }

  /** The player tapped the card: that loss is told, and saved as told. */
  function close() {
    if (!shown) return;
    shown.told = true;
    hide();
    journey.saveHere();
  }

  /** Each frame: the card for the first loss not told yet, only while the work game flies. */
  function onFrame() {
    const loss = counting() ? untoldLoss(company()) : null;
    if (!loss) hide();
    else if (loss !== shown) show(loss);
  }

  /** The Company view is open: its lines tell every loss. */
  function seen() {
    if (tellAll(company())) journey.saveHere();
  }

  function dismiss(n) {
    if (!dismissLoss(company(), n)) return false;
    journey.saveHere();
    return true;
  }

  sim.ui.tapToClose(card.element, close);
  sim.on('frame', onFrame);
  // a rewind to before a loss: that loss did not happen, its card goes at once (and one of that moment shows)
  sim.on('rewind', onFrame);

  return { seen, dismiss };
}
