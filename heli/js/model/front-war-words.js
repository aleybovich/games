// What Control says of the ground war: one sentence for the news that a pilot on this front can do something with. Pure.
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
