// The flight screen's layout: on every screen we care about, nothing sits on top of anything else, everything is
// inside the safe area, and the helicopter's own place in the view (where the chase camera puts it: low, under a
// wide sky) and the middle of the view stay empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flightLayout, layoutBoxes, boxesOverlap, arrowPlace } from '../../js/model/hud-layout.js';
import { chaseHeliShare, chaseHorizonShare, chaseLookDown, restFovDeg, CHASE } from '../../js/model/framing.js';

const SCREENS = [
  { name: 'phone on its side (844x390)', W: 844, H: 390, touch: true },
  { name: 'phone on its side with a notch and a home bar', W: 844, H: 390, touch: true, safe: { left: 47, right: 47, bottom: 21 } },
  { name: 'small phone on its side (667x375)', W: 667, H: 375, touch: true },
  { name: 'big phone on its side (932x430) with insets', W: 932, H: 430, touch: true, safe: { left: 47, right: 47, bottom: 21 } },
  { name: 'small Android on its side (640x360)', W: 640, H: 360, touch: true },
  { name: 'small phone on its side with a notch (667x375)', W: 667, H: 375, touch: true, safe: { left: 44, right: 44, bottom: 21 } },
  { name: 'small Android on its side with insets (640x360)', W: 640, H: 360, touch: true, safe: { left: 47, right: 47 } },
  { name: 'phone upright (390x844)', W: 390, H: 844, touch: true },
  { name: 'phone upright, installed (notch and home bar)', W: 390, H: 844, touch: true, safe: { top: 47, bottom: 34 } },
  { name: 'phone upright inside an app frame (393x740)', W: 393, H: 740, touch: true },
  { name: 'phone upright in a browser (402x750)', W: 402, H: 750, touch: true },
  { name: 'big phone upright, installed (402x874, notch and home bar)', W: 402, H: 874, touch: true, safe: { top: 59, bottom: 34 } },
  { name: 'small Android upright (360x640)', W: 360, H: 640, touch: true },
  { name: 'the smallest phone upright (320x568)', W: 320, H: 568, touch: true },
  { name: 'phone upright in a browser with its bars showing (375x553)', W: 375, H: 553, touch: true },
  { name: 'tablet on its side (1024x768)', W: 1024, H: 768, touch: true },
  { name: 'tablet upright (768x1024)', W: 768, H: 1024, touch: true },
  { name: 'big tablet on its side (1180x820)', W: 1180, H: 820, touch: true },
  { name: 'laptop (1366x768)', W: 1366, H: 768 },
  { name: 'desktop (1920x1080)', W: 1920, H: 1080 },
  { name: 'small window (1100x620)', W: 1100, H: 620 },
  { name: 'narrow window (800x600)', W: 800, H: 600 },
  { name: 'tall window (600x900)', W: 600, H: 900 },
];
const CENTRE_CLEAR = 40;
const SCOPE_SIZES = { desktop: [150, 220], side: [104, 150], upright: [96, 130] };
const DEG = Math.PI / 180;
/** How far below level the chase camera looks on a level flight, in degrees (less than nothing: it looks up). */
function lookDownDeg(W, H, heliShare) {
  return chaseLookDown(Math.atan2(CHASE.UP_M, CHASE.BACK_M), restFovDeg(W, H), heliShare) / DEG;
}
/** How many degrees of sky it shows over the horizon. */
const skyDeg = (W, H, heliShare) => restFovDeg(W, H) / 2 - lookDownDeg(W, H, heliShare);
/** Where on the screen (px from the top) it shows something `deg` degrees over the horizon, straight ahead. */
function seenAtPx(W, H, heliShare, deg) {
  return H * (0.5 - Math.tan((deg + lookDownDeg(W, H, heliShare)) * DEG) / (2 * Math.tan(restFovDeg(W, H) * DEG / 2)));
}
const THUMBS = ['liftUp', 'liftDown', 'gun', 'msl', 'rkt', 'flr', 'tgt'];
const describe = box => `${box.name} [${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.w)}x${Math.round(box.h)}]`;
const named = (boxes, name) => boxes.find(box => box.name === name);

for (const screen of SCREENS) {
  for (const leftHand of screen.touch ? [false, true] : [false]) {
    test(`${screen.name}${leftHand ? ', left-handed' : ''}: everything is on the screen and nothing overlaps`, () => {
      const layout = flightLayout({ ...screen, leftHand });
      const safe = { top: 0, right: 0, bottom: 0, left: 0, ...screen.safe };
      const boxes = layoutBoxes(layout);
      for (const box of boxes) {
        const inside = box.x >= safe.left - 0.5 && box.y >= safe.top - 0.5
          && box.x + box.w <= screen.W - safe.right + 0.5 && box.y + box.h <= screen.H - safe.bottom + 0.5;
        assert.ok(inside, `${describe(box)} is inside the safe area of ${screen.W}x${screen.H}`);
        assert.ok(box.w > 0 && box.h > 0, `${describe(box)} has a size`);
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          assert.ok(!boxesOverlap(boxes[i], boxes[j]), `${describe(boxes[i])} overlaps ${describe(boxes[j])}`);
        }
      }
      // the helicopter's place in the view is clear of every instrument and every button, and is on the screen
      const heli = layout.heli;
      for (const box of boxes) assert.ok(!boxesOverlap({ name: 'heli', ...heli }, box), `${describe(box)} is on the helicopter`);
      assert.ok(heli.x >= 0 && heli.x + heli.w <= screen.W && heli.y >= safe.top && heli.y + heli.h <= screen.H - safe.bottom, 'the helicopter is on the screen');
      const share = layout.heliShare, originY = screen.H * share;
      assert.ok(heli.y < originY && heli.y + heli.h > originY && Math.abs(heli.x + heli.w / 2 - screen.W / 2) < 1, 'its place is round the point the camera holds it at');
      assert.ok(heli.w >= 90 && heli.h >= 90, `its place is ${Math.round(heli.w)}x${Math.round(heli.h)}: no speck`);
      // it is low on the screen, under the sky: as low as the rule says, or (upright) standing right on the buttons
      // the thumbs have along the bottom, which is higher on a short phone
      const lowest = chaseHeliShare(screen.W, screen.H);
      const horizon = screen.H * chaseHorizonShare(screen.W, screen.H, share);
      if (layout.shape === 'upright') {
        const under = Math.min(layout.ctx.y, layout.ammo ? layout.ammo.y : Infinity);
        assert.ok(share === lowest || Math.abs(under - (heli.y + heli.h) - 4) < 0.01, `upright, it flies just over the buttons: its place ends at ${Math.round(heli.y + heli.h)}, they begin at ${Math.round(under)}`);
        assert.ok(share <= lowest && share >= (screen.H >= 700 ? 0.6 : 0.54), `upright, it flies at ${(share * 100).toFixed(1)}% of the height`);
        // a phone of the usual height has the horizon about the middle of the screen and the sky over it, and what
        // flies 20 degrees up is in view, under the scope
        if (screen.H >= 700 && screen.W < 500) {
          assert.ok(horizon >= screen.H * 0.5 && horizon < heli.y, `the horizon is at ${(horizon / screen.H * 100).toFixed(1)}% of the height`);
          assert.ok(skyDeg(screen.W, screen.H, share) >= 40, `${skyDeg(screen.W, screen.H, share).toFixed(1)} degrees of sky`);
          const up20 = seenAtPx(screen.W, screen.H, share, 20);
          assert.ok(Math.abs(seenAtPx(screen.W, screen.H, share, 0) - horizon) < 0.01);
          assert.ok(up20 > layout.mapTag.y + layout.mapTag.h && up20 < horizon - 100, `20 degrees up is at ${Math.round(up20)} px`);
        }
      } else {
        assert.equal(share, lowest);
        assert.ok(horizon >= screen.H * 0.5 && horizon < heli.y, 'on a wide screen the horizon is at the middle, over the helicopter');
        assert.ok(skyDeg(screen.W, screen.H, share) >= 30);
      }
      assert.ok(horizon < heli.y + 1, 'the helicopter is under the horizon');
      // the middle of the view, where the nose points, is clear of all of it too (but for the helicopter's own note)
      const cx = screen.W / 2, cy = screen.H / 2;
      for (const box of boxes) {
        if (box.name === 'note') continue;
        if (box.round) {
          const gap = Math.hypot(box.x + box.w / 2 - cx, box.y + box.h / 2 - cy) - box.w / 2;
          assert.ok(gap >= CENTRE_CLEAR, `${describe(box)} is ${Math.round(gap)} px from the middle`);
        } else {
          const near = cx > box.x - CENTRE_CLEAR && cx < box.x + box.w + CENTRE_CLEAR && cy > box.y - CENTRE_CLEAR && cy < box.y + box.h + CENTRE_CLEAR;
          assert.ok(!near, `${describe(box)} is clear of the middle`);
        }
      }
      // every instrument is there, and big enough to read
      for (const name of ['heading', 'warn', 'log', 'status', 'bView', 'bMenu', 'speed', 'alt', 'note', 'scope', 'range', 'mapTag', 'wing', 'ctx']) {
        assert.ok(named(boxes, name), `${name} has a place`);
      }
      for (const gone of ['bMap', 'weapons', 'target', 'objective']) assert.equal(layout[gone], undefined, `there is no ${gone} any more`);
      const upright = layout.shape === 'upright';
      const [scopeMin, scopeMax] = SCOPE_SIZES[layout.shape];
      assert.ok(layout.scope.w >= scopeMin && layout.scope.w <= scopeMax && layout.scope.w === layout.scope.h, `the scope is ${layout.scope.w} px`);
      // the two small buttons under the scope: its range, and the map
      for (const name of ['range', 'mapTag']) {
        assert.ok(layout[name].w >= 44 && layout[name].h >= 22 && layout[name].y >= layout.scope.y + layout.scope.h, `${name} is under the scope and big enough to read`);
        // it is pressed on a taller patch than it is painted: thumb-high, reaching up through the gap into the scope's
        // lower edge (a press that lands high is not the map) and down below the button, on nothing else's place
        const tag = layout[name], hit = { name: name + 'Hit', ...layout[name + 'Hit'] };
        assert.ok(hit.h >= 44 && hit.w >= tag.w && hit.x <= tag.x && hit.x + hit.w >= tag.x + tag.w, `${describe(hit)} is thumb-sized and covers ${name}`);
        assert.ok(hit.y < layout.scope.y + layout.scope.h && hit.y + hit.h >= tag.y + tag.h + 10, `${describe(hit)} takes the gap over ${name} and the room under it`);
        assert.ok(hit.y + hit.h <= screen.H - safe.bottom && hit.x >= safe.left, `${describe(hit)} is on the screen`);
        for (const box of boxes) {
          if (['scope', 'range', 'mapTag'].includes(box.name)) continue;
          assert.ok(!boxesOverlap(hit, box), `${describe(hit)} overlaps ${describe(box)}`);
        }
        assert.ok(!boxesOverlap(hit, { name: 'heli', ...heli }), `${describe(hit)} is on the helicopter`);
      }
      assert.ok(!boxesOverlap({ name: 'rangeHit', ...layout.rangeHit }, { name: 'mapTagHit', ...layout.mapTagHit }), 'the two patches do not share a pixel');
      assert.ok(layout.heading.w >= (upright ? (screen.W < 360 ? 76 : 100) : 180), `the heading tape is ${layout.heading.w} px wide`);
      assert.ok(Math.abs(layout.heading.x + layout.heading.w / 2 - cx) < 1, 'and centred');
      if (upright) {
        // one slim band along the top; the scope under the buttons, up in the sky; the words beside it
        assert.ok(layout.status.h <= 50 && layout.heading.h <= 34 && layout.heading.y === layout.status.y, 'status, tape and buttons share one slim band');
        assert.ok(layout.scope.x > cx && layout.scope.y >= layout.bMenu.y + layout.bMenu.h, 'the scope is top right, under the buttons');
        // (a phone in a browser with its bars showing is too short for that: there it all ends above the helicopter)
        const tall = screen.H >= 600;
        assert.ok(!tall || layout.mapTag.y + layout.mapTag.h < horizon, `the scope and its buttons end at ${Math.round(layout.mapTag.y + layout.mapTag.h)}, above the horizon at ${Math.round(horizon)}`);
        assert.ok(layout.log.x + layout.log.w <= layout.scope.x && layout.warn.y >= layout.log.y + layout.log.h, 'the line of words is beside the scope, the warnings under it');
        assert.ok(tall ? layout.warn.y + layout.warn.h < horizon : layout.warn.y + layout.warn.h < heli.y, 'and all of it is in the sky');
      } else {
        assert.ok(Math.abs(layout.warn.x + layout.warn.w / 2 - cx) < 1 && layout.warn.y >= layout.heading.y + layout.heading.h, 'the warnings are under the tape');
        assert.ok(layout.log.y >= layout.warn.y + layout.warn.h, 'and the line of words under them');
      }
      // room for the longest radio call: three rows, or more rows where the line is narrow
      const logRows = Math.floor(layout.log.h / 16);
      assert.ok(layout.log.w >= 190 && logRows >= 3 && logRows <= 5 && layout.log.w * logRows >= 750, `the line of words gets ${Math.round(layout.log.w)}x${Math.round(layout.log.h)}`);
      assert.ok(layout.bannerTop >= layout.log.y + layout.log.h, 'the banner comes under it');
      assert.ok(layout.status.w >= 96, `status is ${Math.round(layout.status.w)} px wide`);
      assert.ok(layout.speed.x + layout.speed.w <= cx - 60 && layout.alt.x >= cx + 60, 'speed left and height right of the middle');
      assert.ok(layout.speed.x + layout.speed.w <= heli.x && layout.alt.x >= heli.x + heli.w, 'and of the helicopter');
      // beside it, not up in the sky where the hunting is (a small phone on its side has them on the horizon:
      // there the thumbs have the room beside the helicopter)
      assert.equal(layout.speed.y, layout.alt.y);
      assert.ok(layout.speed.y < heli.y + heli.h && layout.speed.y + layout.speed.h > heli.y, 'level with the helicopter');
      const cramped = layout.shape === 'side' && screen.H < 380;
      assert.ok(layout.speed.y >= horizon - (cramped ? 30 : 1), `the numbers begin at ${layout.speed.y}, the horizon is at ${Math.round(horizon)}`);
      assert.ok(layout.ringR >= 50 && layout.ringR >= Math.hypot(heli.w, heli.h) / 2, 'the arrows to things out of view have a circle to run on, round the helicopter');
      // and a floor to stand on: an arrow (13 px from its middle to its point) comes no lower than the buttons under
      // the helicopter, nor off the screen
      assert.ok(layout.ringFloor >= heli.y + heli.h / 2 && layout.ringFloor + 13 <= screen.H - safe.bottom, `the arrows' floor is at ${Math.round(layout.ringFloor)}`);
      if (upright) {
        for (const name of ['ctx', 'ammo', ...THUMBS]) assert.ok(!layout[name] || layout.ringFloor + 13 <= layout[name].y, `the arrows' floor is over ${name}`);
      }
      // what the helicopter says on the ground: under it where there is room, else (upright, where the buttons are
      // under it) in the sky over it, clear of the horizon, where the nose mark is
      if (upright) assert.ok(layout.note.y + layout.note.h <= horizon - 12 && layout.note.y > layout.warn.y + layout.warn.h, `the note is over the horizon, at ${Math.round(layout.note.y)}`);
      else assert.ok(layout.note.y >= heli.y + heli.h, 'the note is under the helicopter');
      assert.ok(Math.abs(layout.note.x + layout.note.w / 2 - cx) < 1 && layout.note.w >= 130, 'and centred on it');
      // the weapon counts: on the buttons under a thumb, else one bare line
      if (screen.touch) assert.equal(layout.ammo, null, 'the weapon buttons carry the counts');
      else assert.ok(layout.ammo.w >= 200, 'a keyboard has a line of weapon counts');
      // (beside a notch on a small phone on its side it gives up some width to the speed and the height)
      const notched = layout.shape === 'side' && (safe.left > 0 || safe.right > 0) && screen.W < 700;
      assert.ok(layout.ctx.w >= (notched ? 104 : 140) && layout.ctx.h >= 36, `the context button is ${Math.round(layout.ctx.w)} px wide: big enough to press`);
      // thumbs
      if (!screen.touch) {
        for (const name of [...THUMBS, 'rest']) assert.equal(layout[name], null, `${name} is not on a desktop`);
        return;
      }
      for (const name of THUMBS) assert.ok(layout[name].w >= 44 && layout[name].h >= 44, `${name} is thumb-sized`);
      assert.ok(layout.liftUp.h >= 52 && layout.liftDown.h >= 52 && layout.liftUp.w >= 60, 'the lift buttons are tall');
      assert.ok(layout.liftUp.y + layout.liftUp.h <= layout.liftDown.y && layout.liftUp.x === layout.liftDown.x, 'up over down');
      for (const name of ['msl', 'rkt', 'flr', 'tgt']) assert.ok(layout.gun.w > layout[name].w, `GUN is bigger than ${name}`);
      // one thumb for lift, the other for weapons, both near the bottom corners
      const liftSide = layout.liftUp.x + layout.liftUp.w / 2 < cx ? 'left' : 'right';
      const gunSide = layout.gun.x + layout.gun.w / 2 < cx ? 'left' : 'right';
      assert.equal(liftSide, leftHand ? 'right' : 'left');
      assert.equal(gunSide, leftHand ? 'left' : 'right');
      const floor = screen.H - safe.bottom;
      assert.ok(floor - (layout.gun.y + layout.gun.h) <= 20 && floor - (layout.liftDown.y + layout.liftDown.h) <= 20, 'both stand on the bottom edge');
      // the weapon buttons are on an arc within reach of GUN
      const gx = layout.gun.x + layout.gun.w / 2, gy = layout.gun.y + layout.gun.h / 2;
      for (const name of ['msl', 'rkt', 'flr', 'tgt']) {
        const reach = Math.hypot(layout[name].x + layout[name].w / 2 - gx, layout[name].y + layout[name].h / 2 - gy);
        assert.ok(reach < 110 * layout.scale, `${name} is ${Math.round(reach)} px from GUN`);
      }
      // the resting thumb has its patch beside the lift pair
      // (the narrowest phone has no room for one between the lift pair and the weapons)
      if (screen.W >= 360) assert.ok(layout.rest.w >= 72, `the resting thumb gets ${Math.round(layout.rest.w)} px`);
      else assert.ok(layout.rest === null || layout.rest.w >= 72, 'no patch rather than one too small for a thumb');
    });
  }
}

test('left-handed is the mirror image of right-handed for everything a thumb presses', () => {
  const right = flightLayout({ W: 844, H: 390, touch: true });
  const left = flightLayout({ W: 844, H: 390, touch: true, leftHand: true });
  for (const name of [...THUMBS, 'rest', 'ctx']) {
    assert.ok(Math.abs(left[name].x - (844 - right[name].x - right[name].w)) < 1e-9, `${name} is mirrored`);
    assert.equal(left[name].y, right[name].y);
  }
  for (const name of ['bView', 'bMenu', 'heading', 'status', 'scope', 'range', 'mapTag', 'log', 'speed', 'alt', 'heli']) assert.deepEqual(left[name], right[name], `${name} stays put`);
  // upright too: the thumbs change sides, the top of the screen does not
  const up = flightLayout({ W: 390, H: 844, touch: true }), upLeft = flightLayout({ W: 390, H: 844, touch: true, leftHand: true });
  assert.ok(upLeft.gun.x < 195 && upLeft.liftUp.x > 195 && upLeft.ctx.x > 195, 'upright, weapons left and lift right');
  for (const name of ['bView', 'bMenu', 'heading', 'status', 'scope', 'range', 'mapTag', 'log', 'warn']) assert.deepEqual(upLeft[name], up[name], `${name} stays put`);
  assert.equal(flightLayout({ W: 1366, H: 768, leftHand: true }).leftHand, false, 'a desktop has no hands to swap');
});

test('the three shapes', () => {
  assert.equal(flightLayout({ W: 1366, H: 768 }).shape, 'desktop');
  assert.equal(flightLayout({ W: 844, H: 390, touch: true }).shape, 'side');
  assert.equal(flightLayout({ W: 390, H: 844, touch: true }).shape, 'upright');
  // on its side the scope is top-left with the lift pair under it; upright it is top-right, far above the thumbs
  const side = flightLayout({ W: 844, H: 390, touch: true });
  assert.ok(side.scope.y < 20 && side.scope.x < 30 && side.liftUp.y > side.scope.y + side.scope.h);
  const upright = flightLayout({ W: 390, H: 844, touch: true });
  assert.ok(upright.scope.y < 100 && upright.scope.x > 195 && upright.scope.y + upright.scope.h < upright.heli.y);
  // a desktop keeps the scope bottom-left and has the weapon counts bottom-right
  const desk = flightLayout({ W: 1366, H: 768 });
  assert.ok(desk.scope.x < 30 && desk.scope.y + desk.scope.h > 700 && desk.ammo.x > 1000);
});

test('the chase camera is aimed so that the helicopter stands where the layout keeps its place', () => {
  // low on every screen: lower than the middle by far, and the horizon at the middle or under it
  assert.ok(chaseHeliShare(402, 750) >= 0.64 && chaseHeliShare(750, 402) >= 0.66 && chaseHeliShare(1280, 720) >= 0.66);
  for (const [W, H, touch] of [[402, 750, true], [360, 640, true], [320, 568, true], [750, 402, true], [1280, 720, false]]) {
    const layout = flightLayout({ W, H, touch });
    const share = layout.heliShare, horizon = chaseHorizonShare(W, H, share);
    assert.ok(share >= 0.55 && share <= chaseHeliShare(W, H), `${W}x${H}: the helicopter is at ${share.toFixed(3)}`);
    assert.ok(horizon > 0.44 && horizon < share - 0.1, `${W}x${H}: the horizon is at ${horizon.toFixed(3)}, the helicopter at ${share.toFixed(3)}`);
    // the aim puts a point at the helicopter's angle back at that share of the height
    const fov = restFovDeg(W, H), drop = Math.atan2(CHASE.UP_M, CHASE.BACK_M);
    const down = chaseLookDown(drop, fov, share);
    const seenAt = 0.5 - Math.tan(down - drop) / (2 * Math.tan(fov * Math.PI / 360));
    assert.ok(Math.abs(seenAt - share) < 1e-9);
    // and the horizon where the layout reckons it
    assert.ok(Math.abs(0.5 - Math.tan(down) / (2 * Math.tan(fov * Math.PI / 360)) - horizon) < 1e-9);
  }
  // the owner's phone: twice the sky it had with the helicopter at 45% of the height (21.6 degrees then)
  const phone = flightLayout({ W: 402, H: 750, touch: true });
  assert.ok(skyDeg(402, 750, phone.heliShare) > 42, `${skyDeg(402, 750, phone.heliShare).toFixed(1)} degrees of sky over the horizon`);
  assert.equal(restFovDeg(1280, 720), 62);
  assert.ok(restFovDeg(402, 750) > 80 && restFovDeg(402, 750) <= 92, 'an upright phone sees wider');
});

test('an arrow to something behind the camera says "turn round": never up, and to the side it is on', () => {
  for (const screen of [{ W: 402, H: 750, touch: true }, { W: 320, H: 568, touch: true }, { W: 750, H: 402, touch: true }, { W: 1280, H: 720 }]) {
    const layout = flightLayout(screen), { W, H } = screen, at = {};
    const cx = layout.heli.x + layout.heli.w / 2, cy = layout.heli.y + layout.heli.h / 2;
    // wherever the mirrored projection puts it: over the middle or under it (a thing higher than the eye is put
    // under the middle), on the helicopter, off the screen. Whatever the nose and the camera are doing
    for (const y of [-4000, 0, H * 0.3, H / 2 - 1, H / 2 + 1, cy - 40, cy, cy + 30, H, 6000]) {
      for (const x of [-9000, 0, W / 2 - 60, W / 2 - 1, W / 2, W / 2 + 1, W / 2 + 60, W, 9000]) {
        const arrow = arrowPlace(layout, { x, y, behind: true }, 13, [], at);
        assert.ok(arrow.dy > 0 && Math.abs(Math.hypot(arrow.dx, arrow.dy) - 1) < 1e-9, `${W}x${H}: behind at ${x},${y} the arrow points ${arrow.dx.toFixed(2)},${arrow.dy.toFixed(2)}`);
        // mirrored: what is to the right of the tail is put left of the middle, and the shorter way round to it is right
        if (x !== W / 2) assert.equal(Math.sign(arrow.dx), Math.sign(W / 2 - x), `behind at ${x}: the shorter way round`);
        assert.ok(arrow.y <= layout.ringFloor + 1e-9 && arrow.y >= cy, 'it stands beside the helicopter or lower, no lower than the floor');
        // (its barbs reach 0.6 of its size back from its middle: squeezed in beside the number it stands that close)
        assert.ok(!boxesOverlap({ x: arrow.x - 7.8, y: arrow.y - 7.8, w: 15.6, h: 15.6 }, layout.heli), 'and not on the helicopter');
      }
    }
    // dead astern is straight down; just aft of abeam is nearly level; in between it turns evenly with the bearing
    assert.ok(arrowPlace(layout, { x: W / 2, y: 0, behind: true }, 13, [], at).dy > 0.999);
    assert.ok(Math.abs(arrowPlace(layout, { x: -1e6, y: 0, behind: true }, 13, [], at).dx - 1) < 1e-3);
    const off45 = arrowPlace(layout, { x: W / 2 - layout.focal, y: 0, behind: true }, 13, [], at);     // 45 degrees right of the tail
    assert.ok(Math.abs(off45.dx - off45.dy) < 1e-9 && off45.dx > 0);
    // what is ahead and out of view keeps its arrow towards where it is seen from the helicopter's place
    const ahead = arrowPlace(layout, { x: W + 300, y: -200, behind: false }, 13, [], at);
    assert.ok(Math.abs(ahead.dx / ahead.dy - (W + 300 - cx) / (-200 - cy)) < 1e-9 && ahead.dy < 0 && ahead.dx > 0);
    // a second and a third arrow the same way stand clear of the first
    const taken = [], spots = [];
    for (const size of [13, 10, 9, 9]) {
      const arrow = arrowPlace(layout, { x: W / 2 - 20, y: H, behind: true }, size, taken, {});
      for (const other of spots) {
        assert.ok(Math.abs(arrow.x - other.x) >= size + other.size || Math.abs(arrow.y - other.y) >= size + other.size, `${W}x${H}: two arrows on one spot`);
      }
      assert.ok(arrow.y <= layout.ringFloor + 1e-9 && arrow.y - size > 0 && arrow.x - size > 0 && arrow.x + size < W);
      spots.push({ x: arrow.x, y: arrow.y, size });
    }
    assert.equal(taken.length, 12);
  }
});

test('what is pressed out in the view is listed, each button by itself, for the painter to keep words off', () => {
  for (const screen of SCREENS) {
    for (const leftHand of screen.touch ? [false, true] : [false]) {
      const layout = flightLayout({ ...screen, leftHand });
      const wanted = ['wing', 'ctx', 'ammo', ...THUMBS].filter(name => layout[name]);
      assert.equal(layout.pressed.length, wanted.length);
      for (const name of wanted) assert.ok(layout.pressed.includes(layout[name]), `${screen.name}: ${name} is listed`);
      for (const b of layout.pressed) assert.ok(!boxesOverlap({ ...b, round: false }, layout.heli), 'and none is on the helicopter');
    }
  }
});

test('boxesOverlap knows a circle from its box', () => {
  const round = { x: 0, y: 0, w: 100, h: 100, round: true };
  assert.equal(boxesOverlap(round, { x: 90, y: 90, w: 20, h: 20 }), false, 'a box in the corner of the circle\'s box misses the circle');
  assert.equal(boxesOverlap(round, { x: 60, y: 60, w: 20, h: 20 }), true);
  assert.equal(boxesOverlap(round, { x: 95, y: 95, w: 100, h: 100, round: true }), false);
  assert.equal(boxesOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }), false, 'touching is not overlapping');
});
