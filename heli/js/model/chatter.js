// The talk on the radio beside Control's calls: Two (the second helicopter), the player's own gunner, and Control when
// nothing happens. Lines written here, picked by what is really going on; none claims anything that is not so. Pure.
//
// It never talks over a call that matters: a line waits until the radio has been quiet a moment, and one that has
// waited too long is not said at all. Its random numbers are its own (state.talk.seed).
import { WORDS } from './words.js';
import { AIR, CONTROL, HELI, TALK } from './config.js';
import { nextRandom } from './rng.js';

const LINES = {
  hello: ['Two: holding over the base. Lift when you are ready, I will follow you.', 'Two: airborne and waiting. On your lead.', 'Two: I have you in sight on the pad. Ready when you are.'],
  joining: ['Two: beside you.', 'Two: with you.', 'Two: I am on your wing.'],
  guard: ['Two: all quiet over {name}.', 'Two: still over {name}. I will see them coming.', 'Two: staying with {name}.'],
  going: ['Two: understood, on my way to {name}. {min}.', 'Two: heading for {name}. {min}.'],
  after: ['Two: understood, going for the {kind}. {km} km.', 'Two: that {kind} is mine. {km} km to go.'],
  calledoff: ['Two: understood, I leave it.', 'Two: breaking off.'],
  lostit: ['Two: the {kind} got away behind the front. I am not following it there.'],
  hunt: ['Two: understood, going hunting.', 'Two: I will find my own. Good luck.'],
  stay: ['Two: understood, staying close to you.', 'Two: I am on your wing and I stay there.'],
  along: ['Two: understood, I come with you. Find them, I start with the guards.', 'Two: on your wing. I take what shoots at you, wherever you attack.'],
  coast: [`Two: understood, back to ${WORDS.home}. I stop what I can.`, `Two: I will look after ${WORDS.home}. Good luck over there.`],
  ground: ['Two: I will take the {kind}.', 'Two: going for the {kind}.', 'Two: the {kind} is mine. You take the others.'],
  groundkill: ['Two: got it. No more {kind}.', 'Two: hit, the {kind} is burning.', 'Two: that {kind} is finished. Next.'],
  wounded: ['Two: I am hit, too much of it. Going home to be patched up.', 'Two: she is full of holes. I have to land, I will be back.'],
  outside: ['Two: there are radar missiles in there. I wait outside, call when they are gone.', 'Two: I stay out of reach of those big missiles. Keep low.'],
  lift: ['Two: understood. I go as soon as you are up.', 'Two: will do, the moment you lift off.'],
  huntshare: ['Two: I am ahead of you already. You take the next one, then I hunt again.'],
  guardshare: ['Two: going back to {name}, but I have done most of my part there.'],
  later: ['Two: understood. I am rearming first.', 'Two: will do, as soon as I am rearmed.'],
  postshare: ['Two: I have done what I can at {name}. The rest is yours.'],
  returning: ['Two: coming back to you.', 'Two: turning back. I will form up on you.'],
  share: ['Two: the next ones are yours. I will cover you.', 'Two: I have had my share. Your turn, I am coming back to you.'],
  allyours: ['Two: that one is yours.', 'Two: all yours. Breaking away.', 'Two: you are on it. I will stay clear.'],
  taking: ['Two: I will take the {kind} at {km} km. You take the others.', 'Two: going for a {kind}, {km} km out.', 'Two: I have a {kind}. Leave that one to me.', 'Two: breaking off for a {kind}.'],
  yours: ['Two: that {kind} is yours. Taking another.', 'Two: you are on it. I will find my own.', 'Two: all yours. Breaking away.'],
  winkill: ['Two: got it. {kind} going down.', 'Two: that is a kill. Burning nicely.', 'Two: {kind} is finished. Number {n} for me.', 'Two: hit, it is falling. Next.'],
  windecoy: ['Two: that was only a decoy. Down anyway.', 'Two: a decoy. They want our rounds. Down.'],
  empty: ['Two: I am out of rounds. Going to rearm, back in a few minutes.', 'Two: gun is empty. You have the sky, I am off to the pad.'],
  back: ['Two: rearmed and climbing. Where do you want me?', 'Two: full again. Coming to you.'],
  pad: ['Two: the pad is yours, I am clear.', 'Two: moving off, come on in.'],
  sight: ['Gunner: contact, {kind}, {side}.', 'Gunner: I see one, {side}, a {kind}.', 'Gunner: visual. {kind}, {side}.'],
  kill: ['Gunner: hit! It is going down.', 'Gunner: that one is finished.', 'Gunner: good kill.', 'Gunner: down. Where is the next one?', 'Gunner: scratch one.'],
  streak: ['Gunner: {n} now. The ground crew will need more paint.', 'Gunner: that makes {n}. Not a bad night.', 'Gunner: number {n}. Keep going.'],
  decoy: ['Gunner: only a decoy, that one.', 'Gunner: a Gerbera. Foam and tape, no warhead.'],
  jet: ['Gunner: we got a jet! Did not think we would.', 'Gunner: a jet down. That was some shot.'],
  leak: ['Two: one got past us.', 'Gunner: that one got through. Shake it off, next one.', 'Gunner: we missed one.'],
  truck: ['Gunner: a truck. I have never been so glad to see a lorry.', 'Gunner: here comes our fuel. Two sugars in mine.', 'Two: I see your truck. I will keep the sky off you.'],
  pumping: ['Gunner: hear that? Best sound of the night.', 'Gunner: tell the driver to leave the sign on, we are flammable too.', 'Gunner: smells like going home.'],
  filled: ['Gunner: fuel in the tanks. Let us never do that again.', 'Two: welcome back up. Watch that needle this time.', 'Gunner: wave to the driver, we owe a crate of something.'],
  hurt: ['Gunner: we are hit! Still flying.', 'Gunner: that hurt. Watch the hull.', 'Two: you are trailing smoke. Careful.'],
  clear: ['Control: sky is clear for now. More are expected, so stay up if you can.', 'Control: nothing on the screen. Rearm if you need to, the next ones will not be long.', 'Two: quiet. I never like it quiet.'],
  idle: ['Gunner: waiting is the worst part.', 'Two: engines steady, all good here.', 'Gunner: my mother thinks I work in an office.', 'Two: when this is over I am sleeping for a week.', 'Gunner: listen for it. They sound like a moped.', 'Control: people down there are in the shelters. Keep it off their roofs.', 'Two: tea when we land. You are buying.', 'Gunner: eyes open. They like to come in low.', `Control: we are listening to all of ${WORDS.home} tonight.`, 'Two: somebody down there just switched off the last light.'],
  idleday: ['Gunner: waiting is the worst part.', 'Two: engines steady, all good here.', 'Gunner: my mother thinks I work in an office.', 'Gunner: eyes open. They like to come in low.', 'Two: tea when we land. You are buying.', `Control: we are listening to all of ${WORDS.home} today.`],
};
export function newTalk(seed) {
  return { seed: (seed * 17 + 5) | 0, quietT: 0, idleT: 0, waiting: null, last: { idleWait: 0 }, told: [], sight: [], hp: 100, leaks: 0, clear: true, hello: false };
}
const ON_GROUND = { zu23: 'anti-aircraft gun', manpads: 'Igla team', strela: 'Strela', launcher: 'launcher', depot: 'ammunition', radar: 'radar', truck: 'lorry', btr: 'BTR', artillery: 'howitzer', tank: 'tank', ifv: 'BMP', gunpit: 'howitzer', mortar: 'mortar', nest: 'machine gun' };
const short = kind => ON_GROUND[kind] || (kind === 'geran2armed' ? 'Geran' : AIR[kind] ? AIR[kind].name : kind);
/** Any line of the kind but the one said last. */
function pick(talk, name) {
  const list = LINES[name];
  let at = Math.floor(nextRandom(talk) * list.length);
  if (list.length > 1 && at === talk.last[name]) at = (at + 1) % list.length;
  talk.last[name] = at;
  return list[at];
}
/** Small talk is told once a sortie: an index not told yet, or -1. */
function untold(talk, name) {
  const left = LINES[name].map((line, at) => at).filter(at => !talk.told.includes(at));
  if (!left.length) return -1;
  const at = left[Math.floor(nextRandom(talk) * left.length)];
  talk.told.push(at);
  return at;
}
/** One line waits at a time: a more pressing one takes its place. */
function want(state, name, press, facts = {}) {
  const talk = state.talk;
  if (talk.waiting && talk.waiting.press > press) return;
  let text = pick(talk, name);
  if (!state.wing && text.startsWith('Two:')) text = LINES[name].find(line => !line.startsWith('Two:')) || '';
  if (!text) return;
  for (const key of Object.keys(facts)) text = text.replace('{' + key + '}', facts[key]);
  talk.waiting = { text, press, t: 0 };
}
function clockSide(state, ent) {
  const heli = state.heli;
  const off = Math.atan2(ent.x - heli.x, -(ent.z - heli.z)) - heli.yaw;
  const hour = ((Math.round(off / (Math.PI / 6)) % 12) + 12) % 12 || 12;
  return hour + " o'clock";
}
const kmTo = (from, ent) => Math.max(1, Math.round(Math.hypot(ent.x - from.x, ent.z - from.z) / 1000));

function wingNews(state) {
  const wing = state.wing, news = wing && wing.news;
  if (!news) return;
  wing.news = null;
  const ent = state.ents.find(one => one.id === news.id);
  const post = wing.post;
  if (news.what === 'after' || news.what === 'lostit') {
    want(state, news.what, 8, { kind: short(news.kind), km: ent ? kmTo(wing, ent) : 1 });
    return;
  }
  if (news.order || (post && ['joining', 'back'].includes(news.what) && Math.hypot(post.x - wing.x, post.z - wing.z) > TALK.AT_POST_M)) {
    const minutes = post ? Math.round(Math.hypot(post.x - wing.x, post.z - wing.z) / HELI.MAX_SPEED_MS / 60) : 0;
    const min = minutes < 1 ? 'I am nearly there' : minutes === 1 ? 'One minute' : minutes + ' minutes';
    want(state, news.order && news.what !== 'guard' ? news.what : 'going', 8, { name: post ? post.name : '', min });
    return;
  }
  if (wing.post && news.what === 'share') {
    want(state, 'postshare', 4, { name: wing.post.name });
    return;
  }
  if (wing.post && ['joining', 'back'].includes(news.what)) {
    want(state, 'guard', 3, { name: wing.post.name });
    return;
  }
  if (news.what === 'kill') want(state, news.kind === 'gerbera' ? 'windecoy' : 'winkill', 5, { kind: short(news.kind), n: wing.kills });
  else if (news.what === 'taking') want(state, 'taking', 4, { kind: short(news.kind), km: ent ? kmTo(wing, ent) : 1 });
  else if (news.what === 'ground' || news.what === 'groundkill') want(state, news.what, 4, { kind: short(news.kind) });
  else if (news.what === 'yours') want(state, 'yours', 4, { kind: short(news.kind) });
  else if (news.what === 'joining') {
    want(state, Math.hypot(wing.x - state.heli.x, wing.y - state.heli.y, wing.z - state.heli.z) < TALK.BESIDE_M ? 'joining' : 'returning', 2);
  } else want(state, news.what, news.what === 'back' || news.what === 'pad' || news.what === 'empty' || news.what === 'wounded' ? 6 : 4);
}
/** A stop in a field for fuel (tanker.js): Control has said the truck is coming; the crew has its own remarks. */
function tankerNews(state, what) {
  if (what === 'here') want(state, 'truck', 4);
  else if (what === 'flow') want(state, 'pumping', 3);
  else if (what === 'gone') want(state, 'filled', 3);
}
function ownNews(state, from) {
  const talk = state.talk, heli = state.heli;
  for (let i = from; i < state.events.length; i++) {
    const event = state.events[i];
    if (event.type === 'radio') { talk.quietT = 0; talk.idleT = 0; }
    if (event.type === 'tanker') tankerNews(state, event.what);
    if (event.type !== 'kill' || event.by === 'wing' || !AIR[event.kind]) continue;
    let own = 0;
    for (const kind of Object.keys(state.kills)) if (AIR[kind]) own += state.kills[kind];
    if (AIR[event.kind].heat === 'jet') want(state, 'jet', 6);
    else if (event.kind === 'gerbera') want(state, 'decoy', 4);
    else want(state, own >= 3 && own % 3 === 0 ? 'streak' : 'kill', 5, { n: own });
  }
  if (state.leaks > talk.leaks) want(state, 'leak', 3);
  talk.leaks = state.leaks;
  if (heli.hp < talk.hp - 12 && heli.alive) want(state, 'hurt', 7);
  talk.hp = heli.hp;
}
/** Once a second: who has come into sight, and whether the sky has just emptied. */
function lookRound(state) {
  const talk = state.talk, heli = state.heli;
  let raiders = 0, near = false;
  for (const ent of state.ents) {
    if (!ent.alive || ent.cls !== 'air' || ent.side !== 'ru' || AIR[ent.kind].fpv) continue;
    raiders += 1;
    if (!ent.seen || heli.landed) continue;
    const range = Math.hypot(ent.x - heli.x, ent.y - heli.y, ent.z - heli.z);
    if (range > CONTROL.EYES_AIR_M * TALK.SIGHT_SHARE) continue;
    near = true;
    if (talk.sight.includes(ent.group)) continue;
    talk.sight.push(ent.group);                    // one call a group
    want(state, 'sight', 5, { kind: short(ent.kind), side: clockSide(state, ent) });
  }
  if (raiders) talk.clear = false;
  else if (!talk.clear) { talk.clear = true; if (state.wing && state.mission.phase === 'fly') want(state, 'clear', 4); }
  return near;
}
/** Runs last in a step; `from`: where this step's events begin in state.events. */
export function stepChatter(state, from, dt) {
  const talk = state.talk;
  if (!talk) return;
  wingNews(state);
  ownNews(state, from);
  if (!state.heli.alive || (state.mission && state.mission.result)) { talk.waiting = null; return; }
  const second = Math.floor(state.t) !== Math.floor(state.t - dt);
  const near = second && lookRound(state);
  if (state.wing && !talk.hello && state.t > TALK.HELLO_S) {
    talk.hello = true;
    if (state.wing.post) want(state, 'guard', 4, { name: state.wing.post.name });
    else if (state.wing.mode === 'hold') want(state, 'hello', 4);
  }
  talk.quietT += dt;
  talk.idleT += near ? 0 : dt;
  if (near) talk.idleT = Math.min(talk.idleT, TALK.IDLE_S / 2);
  if (talk.idleT > TALK.IDLE_S * (1 + talk.last.idleWait) && !state.heli.landed && !talk.waiting && state.wing) {
    const name = state.hour > 7 && state.hour < 18 ? 'idleday' : 'idle', at = untold(talk, name);
    if (at >= 0) talk.waiting = { text: LINES[name][at], press: 1, t: 0 };
    talk.idleT = 0;
  }
  const next = talk.waiting;
  if (!next) return;
  next.t += dt;
  if (talk.quietT >= TALK.GAP_S) {
    // (small: nothing is lost when it is not heard; the game leaves those out while time runs fast)
    state.events.push({ type: 'radio', from: 'chatter', small: next.press <= 2, text: next.text });
    talk.waiting = null;
    talk.quietT = 0;
    talk.idleT = 0;
    talk.last.idleWait = nextRandom(talk);
  } else if (next.t > TALK.STALE_S) talk.waiting = null;
}
