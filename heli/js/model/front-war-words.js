// What Control says of the ground war: one sentence for the news that a pilot on this front can do something with; and how the fronts
// stand, for the screens. Pure.
import { FRONTS } from '../regions/list.js';
import { WORLD } from './config.js';

/** A front's name within a sentence: "the south". */
export const frontName = id => (FRONTS.find(front => front.id === id)?.label || 'the front').replace(/^The /, 'the ');
const capital = text => text.replace(/^./, letter => letter.toUpperCase());
export const warDay = at => Math.floor((WORLD.FIRST_HOUR + at) / 24) + 1;
/** How a front stands, in two or three words. one: of statusOf (ground/end.js). */
export function standWords({ balance, over }) {
  if (over) return over.side === 'us' ? 'won' : 'fallen';
  const much = Math.abs(balance), ours = balance > 0;
  return much < 15 ? 'even' : much < 50 ? (ours ? 'we are ahead' : 'they are ahead') : much < 80 ? (ours ? 'they are wearing out' : 'we are wearing out') : ours ? 'they are close to breaking' : 'we are close to breaking';
}
/** One line for the title: the war, a front that is over where the player is (here), or the one that needs somebody most. */
export function warLine(status, here = '') {
  if (status.over) return `The war is ${status.over.side === 'us' ? 'won' : 'lost'}. It ended on day ${warDay(status.over.at)}.`;
  const gone = status.fronts.find(front => front.id === here && front.over);
  if (gone) return `${capital(frontName(here))} ${gone.over.side === 'us' ? 'is won' : 'has fallen'}: go on to another front`;
  const worst = status.fronts.filter(front => !front.over).sort((a, b) => a.balance - b.balance)[0];
  return worst.balance <= -50 ? `${capital(frontName(worst.id))} is ${worst.balance <= -80 ? 'about to fall' : 'giving way'}: it needs you` : 'Two fronts of three decide the war';
}
/** What moves the balance of a front, for the pause menu and the end: [[name, value, bad]]. */
export function balanceLines({ balance, over, lostKm, ours, theirs }) {
  const rows = [];
  if (!over) rows.push(['This front', capital(standWords({ balance, over })) + (Math.round(balance) ? `, ${Math.abs(Math.round(balance))} of 100` : ''), balance <= -50]);
  rows.push(['The line', Math.abs(lostKm) < 0.1 ? 'Where it began' : `${Math.abs(lostKm).toFixed(1)} km ${lostKm > 0 ? 'lost' : 'won'}, on the whole`, lostKm > 0.5]);
  rows.push(['Out of work', `ours ${ours[0]} of ${ours[1]}, theirs ${theirs[0]} of ${theirs[1]}`, false]);
  return rows;
}
const whereOf = place => (!place || !place.name ? 'on the front' : place.km < 1.5 ? `at ${place.name}` : `near ${place.name}`);
const WORDS = {
  gathering: { them: at => `Their armour is gathering ${at}. Hit it before it moves.`, us: null },
  attack: { them: at => `They are attacking ${at}. Our infantry needs help there.`, us: at => `Our side is attacking ${at}.` },
  stopped: { them: (at, news) => (news.byPlayer ? `The attack ${at} is broken. Good work, that was you.` : `Our infantry has stopped the attack ${at}.`), us: at => `Our attack ${at} did not get through.` },
  gained: { them: (at, news) => `They have gained ground ${at}, about ${news.km} kilometres.`, us: (at, news) => `Our side has moved the line forward ${at}, about ${news.km} kilometres.` },
  breakthrough: { them: at => `They have broken through ${at}. Stop their vehicles!`, us: at => `Our side has broken through ${at}.` },
  raid: { them: null, us: null },
  bridgehead: { them: at => `They have crossed the river ${at} and hold a strip of our bank.`, us: at => `Our side has crossed the river ${at} and holds a strip of their bank.` },
  bridgeheadLost: { them: at => `Their men ${at} are back over the river.`, us: at => `Our men ${at} had to come back over the river.` },
  fellBack: { them: at => `They are pulling back ${at}: they have run out of supplies.`, us: at => `Our infantry is pulling back ${at}: it has run out of supplies.` },
};
/** A whole sentence for the radio, or '' when it is nothing for this pilot. here: the region the player is in; places: the bases and the enemy's sites, by id and name. */
export function wordsOf(news, here, places) {
  const { type, side, place } = news, name = place && place.name;
  // (from the other fronts only what will be remembered: a town that has changed hands)
  if (type === 'villageLost' || type === 'villageTaken') {
    const what = type === 'villageLost' ? `${name} is lost` : news.first ? `our side has taken ${name}` : `${name} is ours again`;
    if (news.regionId !== here) return place && place.size >= 3 ? `Control: news from another front: ${what}.` : '';
    return name ? `Control: ${what}.` : '';
  }
  if (type === 'wornOut') {
    const where = news.regionId === here ? 'on this front' : 'in ' + frontName(news.regionId), nearly = news.by >= 80;
    if (side === 'them') return `Control: they are ${nearly ? 'close to breaking' : 'wearing out'} ${where}. Keep at it.`;
    return `Control: our side is ${nearly ? 'close to breaking' : 'wearing out'} ${where}. ${nearly ? 'If nobody helps, that front falls.' : 'It needs you.'}`;
  }
  if (type === 'frontOver') return `Control: ${side === 'us' ? `${frontName(news.regionId)} is won. They are leaving the field there` : `${frontName(news.regionId)} has fallen`}.`;
  if (type === 'warOver') return side === 'us' ? 'Control: that was the second front. The war is won.' : 'Control: that was the second front. The war is lost.';
  if (news.regionId !== here) return '';
  if (type === 'siteOverrun') {
    const site = places.find(one => one.id === news.site);
    return site ? `Control: our side has gone past ${site.name}. What they had there is gone.` : '';
  }
  if (type.startsWith('base')) {
    const base = places.find(one => one.id === news.site);
    if (!base) return '';
    return 'Control: ' + (type === 'baseThreatened' ? `they are ${Math.max(1, Math.round(news.km))} kilometres from ${base.name}. If the line moves on, we lose it.`
      : type === 'baseLost' ? `${base.name} is lost. Do not land there.` : `they have been driven back from ${base.name}. The crews will open it again.`);
  }
  const words = WORDS[type] && WORDS[type][side];
  return words ? 'Control: ' + words(whereOf(place), news).replace(/^./, letter => letter.toLowerCase()) : '';
}
