// The dam at Zaporizhzhia with its two power houses | 930 x 270 m | top 57 m. +Z front (downstream, the low water), Y up.
// Nothing here says where anything military is: a public landmark of 1932, from OpenStreetMap's outlines (ODbL). y = 0 is the
// low water below the dam; the high water behind it stands at 39 m. The dam is an arc of 47 equal bays, the newer power house
// stands along the arc in front of its left end (+x), the old one by itself at the right bank (-x). Heights above the water,
// colours and everything smaller than an outline are guesses.
export function build(add) {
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

  const NEW0 = 29, PIER = [[9, 0], [9, 43], [-7, 43], [-7, 36], [-16, 27], [-27, 0]];
  const newBay = k => k >= NEW0 - 0.5;      // from here on the bays feed the newer power house
  for (let k = 0; k <= BAYS; k++) {
    // the piers, their backs to the water
    const s = k * BAY - HALF;
    run(PIER, s - 1.6, s + 1.6, concrete); end(PIER, s + 1.6, 1, concrete); end(PIER, s - 1.6, -1, concrete);
    post(s, 7, 0.7, 1, 43, 50, concrete, 'open', false);
  }
  for (let k = 0; k < BAYS; k++) {
    const s = k * BAY - HALF, a = s + 1.6, b = s + BAY - 1.6, e = s + BAY;
    // the gate between two piers, two ribs across it, and the wall it stands on
    run([[2, 29], [2, 40.5], [1, 40.5], [1, 29]], a, b, steel, 'open');
    for (const y of [32.5, 36.5]) run([[1, y + 0.4], [0.3, y + 0.4], [0.3, y - 0.4]], a, b, dark, 'fine');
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
    post(s, -6, 9, 21, 0, 44.6, concrete, 'body'); post(s, 4, 5.5, 5, 44.6, 55, tuff, 'body'); post(s, 4, 6.2, 5.7, 55, 56.2, pale, 'open'); post(s, 4, 5.6, 2.6, 47.5, 52.5, glass, 'glass', false);
  }
  // two cranes that lift the gates
  for (const s of [-205, 148]) {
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
  B(0, 5, 0, 236, 10, 30, concrete); B(-9, 20, -2, 218, 20, 22, tuff); B(-9, 30.6, -2, 220, 1.2, 24, pale, 'open'); B(109, 23, -1, 18, 26, 26, tuff); B(109, 36.5, -1, 19.5, 1, 27.5, pale, 'open');
  B(-9, 13, 13.4, 218, 6, 3, tuff, 'open'); B(-9, 21.5, 9.1, 212, 11, 0.3, glass, 'glass'); B(109, 23, 12.1, 10, 16, 0.3, glass, 'glass'); B(-9, 25, -13.1, 212, 5, 0.3, glass, 'glass');
  for (let k = 0; k <= 27; k++) B(-114 + k * 7.8, 21.5, 9.6, 1.5, 12, 1.1, tuff, 'fine');
  for (let k = 0; k < 9; k++) B(-100 + k * 25, 4, 15.1, 15, 6, 0.4, dark, 'open');
  // the wall that holds the high water between the old power house and the dam
  B(118, 21, -29, 46, 42, 32, concrete);
}
