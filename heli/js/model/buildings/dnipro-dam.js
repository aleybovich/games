// The dam at Zaporizhzhia with its two power houses | 930 x 330 m | top 61 m. +Z front (downstream, the low water), Y up.
// Nothing here says where anything military is: a public landmark of 1932, from OpenStreetMap's outlines (ODbL). y = 0 is the
// low water below the dam; the high water behind it stands at 39 m. The dam is an arc of 47 equal bays, the newer power house
// stands along the arc in front of its left end (+x), the old one by itself at the right bank (-x). Heights above the water,
// colours and everything smaller than an outline are guesses.
export function build(add, { ruined = false, solid } = {}) {
  const concrete = 0xbdb7a9, pale = 0xcfc9ba, dark = 0x3a444c, steel = 0x55656e, road = 0x5d6062, glass = 0x41586a, tuff = 0xc9ae92, red = 0xa8503a, foam = 0xdfe6e6;
  const R = 575, BAY = 16.25, BAYS = 47, HALF = BAY * BAYS / 2, CROWN = -60;
  /** A point by the way along the arc (from its middle, to the left bank), how far upstream of it, and its height. */
  const at = (s, out, y) => { const a = s / R; return [(R + out) * Math.sin(a), y, CROWN + R - (R + out) * Math.cos(a)]; };
  const F = (colour, tag, ...points) => add.face(colour, tag, ...points);
  /** What a line of [out, y] points leaves behind when drawn along the arc from s0 to s1; the line goes round with the solid on its right. */
  function run(line, s0, s1, colour, tag = 'body') {
    for (let k = 1; k < line.length; k++) { const [a, b] = line[k - 1], [c, d] = line[k]; F(colour, tag, at(s0, c, d), at(s1, c, d), at(s1, a, b), at(s0, a, b)); }
  }
  /** The cut end of such a solid at s, seen from its left (dir 1) or right (dir -1). */
  const end = (line, s, dir, colour, tag = 'body') => { const p = line.map(([out, y]) => at(s, out, y)); F(colour, tag, ...(dir > 0 ? p : [p[0], ...p.slice(1).reverse()])); };
  /** An upright bar standing on the arc: four sides, a top if it is seen. */
  function post(s, out, half, deep, y0, y1, colour, tag, top = true) {
    const line = [[out + deep, y0], [out + deep, y1], [out - deep, y1], [out - deep, y0]];
    run(line.slice(0, 2), s - half, s + half, colour, tag); run(line.slice(2), s - half, s + half, colour, tag);
    if (top) run(line.slice(1, 3), s - half, s + half, colour, tag);
    end(line, s + half, 1, colour, tag); end(line, s - half, -1, colour, tag);
  }

  // One box tangent to the arc, wide enough at its outer edge.
  function block(s, half, back, front, bottom, top) {
    if (!solid) return;
    const [x, , z] = at(s, (back + front) / 2, 0);
    solid(x, z, -s / R, half * (R + back) / R, (back - front) / 2, bottom, top);
  }
  const NEW0 = 29, PIER = [[9, 0], [9, 43], [-7, 43], [-7, 36], [-16, 27], [-27, 0]];
  const newBay = k => k >= NEW0 - 0.5;      // from here on the bays feed the newer power house
  for (let k = 0; k <= BAYS; k++) {
    // the piers, their backs to the water
    const s = k * BAY - HALF;
    if (ruined && k > 14 && k < 18) continue;
    block(s, 1.6, 9, -7, 0, 43);
    block(s, 1.6, -7, -16, 0, 27);
    block(s, 1.6, -16, -27, 0, 12);
    run(PIER, s - 1.6, s + 1.6, concrete); end(PIER, s + 1.6, 1, concrete); end(PIER, s - 1.6, -1, concrete);
    post(s, 7, 0.7, 1, 43, 50, concrete, 'open', false);
  }
  for (let k = 0; k < BAYS; k++) {
    const s = k * BAY - HALF, a = s + 1.6, b = s + BAY - 1.6, e = s + BAY;
    const mid = s + BAY / 2;
    if (ruined && k >= 14 && k < 18) {
      for (let i = 0; i < 4; i++) {
        const [x, , z] = at(s + 3 + i * 3.5, 5 - (i * 13 + k * 7) % 29, 0);
        add.box(x, 31, z, 7, 4 + (k * 3 + i * 5) % 11, 9, i % 2 ? concrete : dark, 'body', i + k);
      }
      continue;
    }
    block(mid, BAY / 2, 5, -5, 0, 29);
    block(mid, BAY / 2, 6, -8, 42.6, 45.6);
    block(mid, BAY / 2, 9, 5, 43, 51.6);
    if (k % 3 === 1) block(s, 0.2, -7.6, -8, 45.6, 53.4);
    if (newBay(k)) {
      block(mid, BAY / 2, -5, -10, 19, 25);
      block(mid, BAY / 2, -5, -46, 0, 19);
      block(mid, BAY / 2, -45, -73, 0, 30.4);
      block(mid, BAY / 2, -72, -76, 8, 10);
    } else {
      block(mid, BAY / 2, -5, -11, 0, 23);
      block(mid, BAY / 2, -11, -19, 0, 11);
      block(mid, BAY / 2, -19, -27, 0, 4);
      block(mid, BAY / 2, -27, -37, 0, 1.4);
    }
    // the gate between two piers, two ribs across it, and the wall it stands on
    if (!ruined) {
      block(mid, BAY / 2, 2, 0, 29, 40.5);
      run([[2, 29], [2, 40.5], [1, 40.5], [1, 29]], a, b, steel, 'open');
      for (const y of [32.5, 36.5]) run([[1, y + 0.4], [0.3, y + 0.4], [0.3, y - 0.4]], a, b, dark, 'fine');
    }
    run([[5, 0], [5, 29]], a, b, concrete);
    if (newBay(k)) run([[5, 29], [-6, 29], [-14, 19], [-46, 19]], a, b, concrete);
    else {
      run([[5, 29], [-4, 28.6], [-11, 22.5], [-19, 10], [-26, 3.4], [-36, 1.2]], a, b, pale);
      if (k % 5 === 2) run([[-3.7, 29.1], [-10.7, 23], [-18.7, 10.5], [-25.7, 3.9], [-37, 1.4]], a + 1, b - 1, foam, 'open');      // a gate that lets some water by
      run([[-36, 1.2], [-36, 0]], a, b, pale);
    }
    // the road over the piers with its walls, the gallery above the gates and the lamps
    run([[6, 42.6], [6, 45.6], [5.6, 45.6], [5.6, 44.5], [-7.6, 44.5], [-7.6, 45.6], [-8, 45.6], [-8, 42.6], [6, 42.6]], s, e, concrete);
    run([[5.5, 44.53], [-7.5, 44.53]], s, e, road, 'open');
    run([[9, 50], [9, 51.6], [5, 51.6], [5, 50], [9, 50]], s, e, pale, 'open');
    if (k % 3 === 1) { post(s, -7.8, 0.17, 0.17, 45.6, 53.4, dark, 'fine', false); }
  }
  // the ends of the road and of the gallery, and a block with a small tower at either bank
  for (const dir of [-1, 1]) {
    const s = dir * (HALF + 9);
    block(s, 9, 15, -27, 0, 44.6);
    block(s, 6.2, 10, -2, 44.6, 56.2);
    post(s, -6, 9, 21, 0, 44.6, concrete, 'body'); post(s, 4, 5.5, 5, 44.6, 55, tuff, 'body'); post(s, 4, 6.2, 5.7, 55, 56.2, pale, 'open'); post(s, 4, 5.6, 2.6, 47.5, 52.5, glass, 'glass', false);
  }
  // the wings that hold the high water from the dam to where the banks rise over it
  for (const dir of [-1, 1]) for (let i = 0; i < 10; i++) {
    const s = dir * (HALF + 18 + 9.2 + i * 18.4);
    run([[9, 0], [9, 41.5], [-3, 41.5], [-14, 0]], s - 9.2, s + 9.2, i % 2 ? concrete : pale);
    if (i === 9) end([[9, 0], [9, 41.5], [-3, 41.5], [-14, 0]], s + dir * 9.2, dir, concrete);
    block(s, 9.2, 9, -3, 0, 41.5);
    block(s, 9.2, -3, -9, 0, 20);
    block(s, 9.2, -9, -14, 0, 8);
  }
  // two cranes that lift the gates
  for (const s of [-205, 148]) {
    block(s, 6.5, 9.6, 3, 51.6, 60.5);
    for (const u of [-5, 5]) for (const out of [8.4, 5.6]) post(s + u, out, 0.5, 0.5, 51.6, 57.5, red, 'fine', false);
    run([[9.6, 57.5], [9.6, 60.5], [3, 60.5], [3, 57.5], [9.6, 57.5]], s - 6.5, s + 6.5, red, 'open'); const l = [[9.6, 57.5], [9.6, 60.5], [3, 60.5], [3, 57.5]]; end(l, s + 6.5, 1, red, 'open'); end(l, s - 6.5, -1, red, 'open');
  }

  // the newer power house, along the arc: the draught openings, the hall with a window to each bay, a flat roof
  const S0 = NEW0 * BAY - HALF, S1 = HALF, shell = [[-46, 0], [-46, 29], [-72, 29], [-72, 0]], cap = [[-45.2, 29], [-45.2, 30.4], [-72.8, 30.4], [-72.8, 29]];
  for (let k = NEW0; k < BAYS; k++) {
    const s = k * BAY - HALF, e = s + BAY;
    run(shell, s, e, pale); run(cap, s, e, dark, 'open');
    run([[-72.1, 24.5], [-72.1, 12]], s + 2, e - 2, glass, 'glass'); run([[-45.9, 21.5], [-45.9, 27]], s + 2, e - 2, glass, 'glass');
    run([[-72, 10], [-76, 9.4], [-76, 8], [-72, 8]], s, e, concrete, 'open');
    run([[-72.1, 5.6], [-72.1, 0]], s + 1.5, s + 7.2, dark, 'open'); run([[-72.1, 5.6], [-72.1, 0]], e - 7.2, e - 1.5, dark, 'open');
    post(e - BAY / 2, -73, 0.6, 1, 10, 29, concrete, 'fine', false);
  }
  const ledge = [[-72, 8], [-72, 10], [-76, 9.4], [-76, 8]]; end(ledge, S1, 1, concrete, 'open'); end(ledge, S0, -1, concrete, 'open');
  end(shell, S1, 1, pale); end(shell, S0, -1, pale); end(cap, S1, 1, dark, 'open'); end(cap, S0, -1, dark, 'open');
  end([[-6, 0], [-6, 29], [-14, 19], [-46, 19], [-46, 0]], S0, -1, concrete);

  // the old power house at the right bank: a long hall of pinkish stone with one band of tall windows, a taller head at the dam's end
  const TURN = 0.6065, along = [Math.cos(TURN), -Math.sin(TURN)], ahead = [Math.sin(TURN), Math.cos(TURN)], X = -446.6, Z = 178.5;
  const B = (u, y, v, w, h, d, colour, tag = 'body') => add.box(X + along[0] * u + ahead[0] * v, y, Z + along[1] * u + ahead[1] * v, w, h, d, colour, tag, TURN);
  B(118, 21, -29, 46, 42, 32, concrete);
  B(0, 5, 0, 236, 10, 30, concrete);
  if (ruined) {
    B(-9, 18, 0, 218, 16, 22, 0x302c29);
    for (const side of [-11, 11]) B(-9, 20, side, 218, 20, 2, 0x514942);
    for (let k = 0; k < 14; k++) B(-114 + k * 16, 30, 0, 2, 2, 23, dark);
    B(109, 21, -1, 18, 22, 26, 0x453d38);
    return;
  }
  B(-9, 20, -2, 218, 20, 22, tuff); B(-9, 30.6, -2, 220, 1.2, 24, pale, 'open'); B(109, 23, -1, 18, 26, 26, tuff); B(109, 36.5, -1, 19.5, 1, 27.5, pale, 'open');
  B(-9, 13, 13.4, 218, 6, 3, tuff, 'open'); B(-9, 21.5, 9.1, 212, 11, 0.3, glass, 'glass'); B(109, 23, 12.1, 10, 16, 0.3, glass, 'glass'); B(-9, 25, -13.1, 212, 5, 0.3, glass, 'glass');
  for (let k = 0; k <= 27; k++) B(-114 + k * 7.8, 21.5, 9.6, 1.5, 12, 1.1, tuff, 'fine');
  for (let k = 0; k < 9; k++) B(-100 + k * 25, 4, 15.1, 15, 6, 0.4, dark, 'open');
}
