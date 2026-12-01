/* ───────── flora：植物與珊瑚的程序化模型 ─────────
   全部是本機座標（基部在原點、y 向上、單位公尺），實例化繪製時再旋轉、縮放、上色。
   頂點 aux：x 材質類別、y 發光遮罩、z 擺動權重（越高越會隨風／水流擺動）、w 部位亂數
   葉片卡片的 uv 直接是圖集座標（atlasUV）。 */
function atlasUV(cell, u, v) { const cx = cell % 4, cy = (cell / 4) | 0; return [(cx + .02 + u * .96) / 4, (cy + .02 + (1 - v) * .96) / 4]; }
// 一張可彎曲的葉片卡（沿 path 拉出 n 段，寬度 w），雙面
function card(g, cell, pts, w, side, mat, emis, sway0, sway1, tint) {
  const n = pts.length - 1;
  for (let i = 0; i <= n; i++) {
    const t = i / n, p = pts[i], ww = w * (typeof side === 'function' ? 1 : 1);
    const sd = typeof side === 'function' ? side(t) : side;
    const nrm = norm(cross(sd, sub(pts[Math.min(n, i + 1)], pts[Math.max(0, i - 1)])));
    const c = tint || [1, 1, 1, 1];
    g.vert([p[0] - sd[0] * ww / 2, p[1] - sd[1] * ww / 2, p[2] - sd[2] * ww / 2], nrm, atlasUV(cell, 0, t), c, [mat, emis, mix(sway0, sway1, t), Math.random()]);
    g.vert([p[0] + sd[0] * ww / 2, p[1] + sd[1] * ww / 2, p[2] + sd[2] * ww / 2], nrm, atlasUV(cell, 1, t), c, [mat, emis, mix(sway0, sway1, t), Math.random()]);
  }
  const base = g.n - (n + 1) * 2;
  for (let i = 0; i < n; i++) { const a = base + i * 2; g.i.push(a, a + 1, a + 3, a, a + 3, a + 2); }
}
// 葉團：在球冠上散佈卡片，法線朝外（柔和的體積光照）
function leafCluster(g, c, R, nCards, cell, r, tint, emis = 0, sway = .8) {
  for (let k = 0; k < nCards; k++) {
    const a = r() * TAU, el = r() * 1.2 - .25, d = R * (.4 + .6 * Math.sqrt(r()));
    const p = [c[0] + Math.cos(a) * Math.cos(el) * d, c[1] + Math.sin(el) * d * .6, c[2] + Math.sin(a) * Math.cos(el) * d];
    const out = norm(sub(p, [c[0], c[1] - R * .5, c[2]]));
    const s = R * (.55 + r() * .5), up = norm([out[0] * .3 + (r() - .5) * .4, 1, out[2] * .3 + (r() - .5) * .4]);
    const side = norm(cross(up, out));
    const q0 = sub(p, scl(up, s * .5)), q1 = add(p, scl(up, s * .5));
    const base = g.n;
    for (const [pp, v] of [[q0, 0], [q1, 1]]) for (const u of [0, 1]) g.vert(add(pp, scl(side, (u - .5) * s)), out, atlasUV(cell, u, v), tint, [1, emis, sway * (.6 + .4 * v), r()]);
    g.i.push(base, base + 1, base + 3, base, base + 3, base + 2);
  }
}
const barkCol = (k, moss) => [.15 * k, .12 * k, .16 * k, 1];  // 深色偏紫的樹皮，襯托發光紋路
// ── 巨木：板根、彎曲主幹、三層枝、樹冠葉團、垂藤，夜晚根部發光 ──
function mGiantTree(seed, lod, H = 70) {
  const g = new Geo(), r = mulberry(seed);
  const sides = lod ? 7 : 14, R0 = H * .045;
  const lean = [(r() - .5) * .12, 0, (r() - .5) * .12], bend = [(r() - .5) * .18, 0, (r() - .5) * .18];
  const trunk = []; for (let i = 0; i <= 18; i++) { const t = i / 18; trunk.push([lean[0] * H * t + bend[0] * H * Math.sin(t * 2.6), H * t, lean[2] * H * t + bend[2] * H * Math.sin(t * 2.6)]); }
  const tr = t => R0 * (1 + 1.8 * Math.pow(1 - Math.min(t * 5, 1), 2)) * (1 - .62 * t);
  g.tube(trunk, (t) => tr(t), sides, { uvLen: H / 4, prof: (t, a) => { const f = 1 + (t < .2 ? .35 * Math.pow(1 - t / .2, 2) * Math.max(0, Math.cos(a * 6)) : 0) + .05 * Math.sin(a * 11 + t * 9); return [f, f]; },
    col: (t, a) => { const k = .75 + .3 * Math.sin(a * 3 + t * 20); return barkCol(k); }, aux: (t) => [0, t < .08 ? .4 : 0, t * t * .25, r()] });
  // 板根
  const nr = lod ? 5 : 8;
  for (let i = 0; i < nr; i++) {
    const a = i / nr * TAU + r() * .5, L = R0 * (3 + r() * 3), pts = [];
    for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([Math.cos(a) * (R0 * .6 + L * t), H * .07 * (1 - t) * (1 - t) - t * 1.2, Math.sin(a) * (R0 * .6 + L * t)]); }
    g.tube(pts, t => R0 * .55 * (1 - t * .8), lod ? 5 : 8, { prof: () => [.45, 1.6], col: () => barkCol(.8), aux: (t) => [0, .9 * (1 - t), 0, r()] });
  }
  // 枝與葉團
  const nb = lod ? 6 : 9, tint = [1, 1, 1, 1];
  for (let i = 0; i < nb; i++) {
    const t0 = .5 + .45 * (i / nb) + r() * .05, base = crPoint(trunk, t0), a = i * 2.4 + r(), up = .25 + r() * .5;
    const L = H * (.22 + .18 * (1 - t0) + r() * .1), dir = norm([Math.cos(a), up, Math.sin(a)]), pts = [];
    for (let k = 0; k <= 5; k++) { const t = k / 5; pts.push([base[0] + dir[0] * L * t, base[1] + dir[1] * L * t + Math.sin(t * 2) * L * .12 - t * t * L * .1, base[2] + dir[2] * L * t]); }
    g.tube(pts, t => tr(t0) * (.55 - .4 * t), lod ? 5 : 7, { col: () => barkCol(.85), aux: (t) => [0, 0, .25 + .45 * t, r()] });
    const tip = pts[5];
    leafCluster(g, tip, H * (.1 + r() * .05), lod ? 5 : 11, ATLAS_CELLS.canopy, r, tint);
    // 次枝
    for (let j = 0; j < (lod ? 1 : 2); j++) {
      const b2 = pts[2 + j], a2 = a + (r() - .5) * 1.6, d2 = norm([Math.cos(a2), .5 + r() * .4, Math.sin(a2)]), L2 = L * .5;
      const p2 = [b2, add(b2, scl(d2, L2 * .5)), add(b2, scl(d2, L2))];
      g.tube(p2, t => tr(t0) * .22 * (1 - .6 * t), 5, { col: () => barkCol(.85), aux: (t) => [0, 0, .5 + .3 * t, r()] });
      leafCluster(g, p2[2], H * (.07 + r() * .04), lod ? 3 : 7, ATLAS_CELLS.canopy, r, tint);
    }
    // 垂藤
    if (!lod && r() < .7) { const p = pts[3 + Math.floor(r() * 2)], len = H * (.15 + r() * .35), vp = []; for (let k = 0; k <= 6; k++) vp.push([p[0] + Math.sin(k) * .4, p[1] - len * k / 6, p[2] + Math.cos(k * .7) * .4]); card(g, ATLAS_CELLS.vine, vp, 2.2, [Math.cos(a + 1.57), 0, Math.sin(a + 1.57)], 1, .35, .5, 1, [1, 1, 1, 1]); }
  }
  // 頂部樹冠
  leafCluster(g, crPoint(trunk, 1), H * .16, lod ? 6 : 14, ATLAS_CELLS.canopy, r, tint);
  return g.normals();
}
// ── 生命樹：數百公尺高，多層樹冠，垂落大量發光枝條，發光根系 ──
function mTreeOfLife(lod) {
  const g = mGiantTree(777, lod, 260), r = mulberry(778);
  for (let i = 0; i < (lod ? 30 : 90); i++) {
    const a = r() * TAU, d = 30 + r() * 70, y = 140 + r() * 110, len = 40 + r() * 90, pts = [];
    for (let k = 0; k <= 8; k++) pts.push([Math.cos(a) * d + Math.sin(k * .8) * 1.5, y - len * k / 8, Math.sin(a) * d]);
    card(g, ATLAS_CELLS.strands, pts, 4, [-Math.sin(a), 0, Math.cos(a)], 1, 1, .4, 1, [1, 1, 1, 1]);
  }
  return g.normals(g.n - (lod ? 30 : 90) * 18);
}
// ── 發光柳樹：大量垂落、會擺動的發光枝條 ──
function mGlowWillow(seed, lod) {
  const g = new Geo(), r = mulberry(seed), H = 16;
  const trunk = [[0, 0, 0], [.4, H * .4, .2], [-.3, H * .75, .5], [0, H, 0]];
  g.tube(trunk, t => .7 * (1 - .6 * t) * (t < .1 ? 1.5 - t * 5 : 1), lod ? 6 : 10, { col: () => barkCol(.7), aux: t => [0, 0, t * .2, r()] });
  for (let i = 0; i < (lod ? 14 : 36); i++) {
    const a = r() * TAU, d = 2 + r() * 6, y = H * (.7 + r() * .35), len = 6 + r() * 9, pts = [];
    for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([Math.cos(a) * (d + t * 1.5), y + 1.5 * Math.sin(t * 2) - len * t * t, Math.sin(a) * (d + t * 1.5)]); }
    card(g, ATLAS_CELLS.strands, pts, 1.6, [-Math.sin(a), 0, Math.cos(a)], 1, 1, .5, 1.3, [1, 1, 1, 1]);
  }
  leafCluster(g, [0, H, 0], 5, lod ? 4 : 9, ATLAS_CELLS.cluster, r, [1, 1, 1, 1], .2);
  return g.normals();
}
// ── 巨型傘狀菌：半透明傘蓋、放射狀發光紋 ──
function mUmbrella(seed, lod, H = 9) {
  const g = new Geo(), r = mulberry(seed), segs = lod ? 10 : 22;
  const stem = [[0, 0, 0], [.3, H * .35, 0], [-.2, H * .7, .2], [0, H, 0]];
  g.tube(stem, t => H * .05 * (1.3 - .5 * t), lod ? 6 : 10, { col: () => [.75, .78, .85, 1], aux: t => [9, .25 * t, t * .3, r()] });
  const R = H * (.45 + r() * .25);
  g.lathe([[.02, H + R * .32], [R * .35, H + R * .29], [R * .7, H + R * .18], [R * .95, H + R * .02], [R * 1.02, H - R * .06], [R * .9, H - R * .04], [R * .4, H - R * .02], [.1, H - R * .05]], segs,
    { col: (t) => [1, 1, 1, 1], aux: (t, a) => [5, .5 + .5 * Math.pow(Math.abs(Math.cos(a * 8)), 6), .35, r()] });
  return g.normals();
}
// ── 蕨類（感應蕨）：羽狀葉片向外彎垂 ──
function mFern(seed, lod) {
  const g = new Geo(), r = mulberry(seed), n = lod ? 5 : 10;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + r() * .4, L = 1.1 + r() * .8, el = .9 + r() * .4, pts = [];
    for (let k = 0; k <= 5; k++) { const t = k / 5; pts.push([Math.cos(a) * L * t * Math.cos(el * (1 - t * .9)), L * Math.sin(el) * t - L * .45 * t * t, Math.sin(a) * L * t * Math.cos(el * (1 - t * .9))]); }
    card(g, ATLAS_CELLS.fern, pts, .55 + r() * .2, [-Math.sin(a), 0, Math.cos(a)], 1, .15, .15, 1, [1, 1, 1, 1]);
  }
  return g.normals();
}
// ── 草叢（夜光草） ──
function mGrass(seed, lod, cell = ATLAS_CELLS.grass, H = .7) {
  const g = new Geo(), r = mulberry(seed), n = lod ? 2 : 4;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI + r() * .3, w = .9 + r() * .4, h = H * (.8 + r() * .5), lean = (r() - .5) * .3;
    card(g, cell, [[0, 0, 0], [Math.cos(a + 1.57) * lean * .3, h * .5, Math.sin(a + 1.57) * lean * .3], [Math.cos(a + 1.57) * lean, h, Math.sin(a + 1.57) * lean]], w, [Math.cos(a), 0, Math.sin(a)], 7, .6, 0, 1, [1, 1, 1, 1]);
  }
  return g.normals();
}
// ── 燈籠花 Glowcap：寬葉、下垂的發光囊苞 ──
function mGlowcap(seed, lod) {
  const g = new Geo(), r = mulberry(seed), H = 1 + r() * .5;
  g.tube([[0, 0, 0], [.05, H * .5, 0], [.15, H, .05]], t => .04 * (1 - .5 * t), 5, { col: () => [.4, .6, .4, 1], aux: t => [9, 0, t * .6, r()] });
  for (let i = 0; i < (lod ? 2 : 4); i++) { const a = i * 1.6 + r(), L = .6, pts = []; for (let k = 0; k <= 4; k++) { const t = k / 4; pts.push([Math.cos(a) * L * t, H * .3 + t * .35 - t * t * .4, Math.sin(a) * L * t]); } card(g, ATLAS_CELLS.leaf, pts, .35, [-Math.sin(a), 0, Math.cos(a)], 1, .2, .3, .9); }
  const top = [.15, H, .05];
  leafCluster(g, [top[0], top[1] + .1, top[2]], .45, lod ? 2 : 5, ATLAS_CELLS.petal, r, [1, 1, 1, 1], .3, .6);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + r() * .5, p = [top[0] + Math.cos(a) * .3, top[1] - .2 - r() * .25, top[2] + Math.sin(a) * .3];
    g.tube([add(top, [Math.cos(a) * .1, 0, Math.sin(a) * .1]), p], [.01, .01], 3, { col: () => [.5, .6, .4, 1], aux: () => [9, 0, .9, r()] });
    const base = g.n; g.blob(lod ? 0 : 1, q => ({ p: [p[0] + q[0] * .09, p[1] - .09 + q[1] * .13, p[2] + q[2] * .09], col: [1, 1, 1, 1], aux: [3, 1, .95, r()] }));
  }
  return g.normals();
}
// ── 捕食植物 Hungerbloom：厚實紅紫花瓣（緩慢開合）與發光觸鬚 ──
function mHungerbloom(seed, lod) {
  const g = new Geo(), r = mulberry(seed), n = 6, H = .9;
  g.tube([[0, 0, 0], [0, H * .6, 0], [0, H, 0]], t => .09 * (1.3 - .5 * t), 6, { col: () => [.25, .35, .2, 1], aux: () => [9, 0, .1, r()] });
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU, pts = []; for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([Math.cos(a) * (.1 + t * .75), H + t * .55 - t * t * .25, Math.sin(a) * (.1 + t * .75)]); }
    card(g, ATLAS_CELLS.petal, pts, .55, [-Math.sin(a), 0, Math.cos(a)], 4, .15, .3, .7, [1, 1, 1, 1]);
  }
  for (let i = 0; i < (lod ? 4 : 12); i++) { const a = r() * TAU, l = .5 + r() * .5, p0 = [0, H + .05, 0], p1 = [Math.cos(a) * .25, H + l * .7, Math.sin(a) * .25], p2 = [Math.cos(a) * .45, H + l, Math.sin(a) * .45]; g.tube([p0, p1, p2], [.012, .01, .006], 3, { col: () => [1, .8, .5, 1], aux: t => [3, t > .85 ? 1 : .2, .8 * t + .2, r()] }); }
  return g.normals();
}
// ── 夢幻花 Dreamflower：大型虹彩半透明花瓣 ──
function mDreamflower(seed, lod) {
  const g = new Geo(), r = mulberry(seed), H = 1.4 + r() * .8, n = 6;
  g.tube([[0, 0, 0], [.1, H * .5, 0], [0, H, .05]], t => .05 * (1.2 - .4 * t), 6, { col: () => [.3, .5, .3, 1], aux: t => [9, 0, t * .5, r()] });
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + r() * .2, L = 1 + r() * .3, pts = []; for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([Math.cos(a) * L * t, H + Math.sin(t * 2.2) * .45 - t * t * .3, Math.sin(a) * L * t]); }
    card(g, ATLAS_CELLS.petal, pts, .75, [-Math.sin(a), 0, Math.cos(a)], 4, .35, .3, .9, [1, 1, 1, 1]);
  }
  g.tube([[0, H, 0], [0, H + .5, 0]], [.03, .01], 4, { col: () => [1, .9, .6, 1], aux: () => [3, 1, .5, r()] });
  return g.normals();
}
// ── 發光孢子樹：細幹與發光球 ──
function mSporeTree(seed, lod) {
  const g = new Geo(), r = mulberry(seed), H = 3 + r() * 3;
  g.tube([[0, 0, 0], [.2, H * .5, .1], [0, H, 0]], t => .12 * (1 - .5 * t), lod ? 5 : 8, { col: () => [.35, .45, .3, 1], aux: t => [9, .2 * t, t * .4, r()] });
  for (let i = 0; i < (lod ? 4 : 9); i++) {
    const a = r() * TAU, el = r() * .8, l = .6 + r() * 1.2, p = [Math.cos(a) * l * Math.cos(el), H + Math.sin(el) * l, Math.sin(a) * l * Math.cos(el)], rr = .18 + r() * .22;
    g.tube([[0, H * .9, 0], p], [.04, .02], 3, { col: () => [.4, .5, .35, 1], aux: () => [9, 0, .6, r()] });
    g.blob(lod ? 0 : 1, q => ({ p: [p[0] + q[0] * rr, p[1] + q[1] * rr, p[2] + q[2] * rr], col: [1, 1, 1, 1], aux: [3, .9, .7, r()] }));
  }
  return g.normals();
}
// ── 螺旋植物：橙紅色螺旋葉，接近時沿螺旋收縮 ──
function mSpiral(seed, lod) {
  const g = new Geo(), r = mulberry(seed), H = 1.8 + r();
  g.tube([[0, 0, 0], [0, H * .8, 0]], t => .06 * (1 - .5 * t), 6, { col: () => [.5, .3, .2, 1], aux: t => [9, 0, t * .3, r()] });
  const pts = [], n = lod ? 24 : 48; for (let k = 0; k <= n; k++) { const t = k / n, a = t * TAU * 1.6, rr = .45 * (1 - t * .85); pts.push([Math.cos(a) * rr, H * .8 + Math.sin(t * Math.PI) * .25 + t * .3, Math.sin(a) * rr]); }
  g.tube(pts, t => .16 * (1 - t * .8), lod ? 5 : 8, { prof: () => [1.8, .35], col: (t) => [1, 1, 1, 1], aux: t => [9, .3 + .7 * t, .4 + .5 * t, 1] });
  return g.normals();
}
// ── 火炬花（草原上的橙色穗花） ──
function mTorch(seed, lod) { return mGrass(seed, lod, ATLAS_CELLS.torch, 1.3); }
// ── 灌木叢 ──
function mBush(seed, lod) { const g = new Geo(), r = mulberry(seed); leafCluster(g, [0, .9, 0], 1.3, lod ? 4 : 10, ATLAS_CELLS.cluster, r, [1, 1, 1, 1], 0, .5); leafCluster(g, [.5, .5, .3], .8, lod ? 2 : 6, ATLAS_CELLS.leaf, r, [1, 1, 1, 1], 0, .5); return g.normals(); }
// ── 紅樹林：拱起的支柱根插入水中 ──
function mMangrove(seed, lod) {
  const g = new Geo(), r = mulberry(seed), H = 12 + r() * 6;
  g.tube([[0, 3, 0], [.5, H * .5, .3], [0, H, 0]], t => .45 * (1 - .5 * t), lod ? 6 : 9, { col: () => barkCol(.75), aux: t => [0, 0, t * .2, r()] });
  for (let i = 0; i < (lod ? 5 : 10); i++) { const a = i / 10 * TAU + r() * .4, d = 2.5 + r() * 3, h0 = 2.5 + r() * 3; const pts = []; for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([Math.cos(a) * d * t, h0 * (1 - t) + Math.sin(t * Math.PI) * 1.8 - 2.2 * t, Math.sin(a) * d * t]); } g.tube(pts, t => .16 * (1 - .4 * t), 5, { col: () => barkCol(.7), aux: () => [0, 0, 0, r()] }); }
  for (let i = 0; i < 5; i++) { const a = i * 1.26 + r(); leafCluster(g, [Math.cos(a) * 3, H * (.8 + r() * .2), Math.sin(a) * 3], 3.2, lod ? 3 : 7, ATLAS_CELLS.leaf, r, [1, 1, 1, 1]); }
  return g.normals();
}
// ── 棕櫚 ──
function mPalm(seed, lod) {
  const g = new Geo(), r = mulberry(seed), H = 9 + r() * 5, lean = r() * .3;
  const tr = []; for (let k = 0; k <= 8; k++) { const t = k / 8; tr.push([Math.sin(t * 1.4) * H * lean, H * t, 0]); }
  g.tube(tr, t => .32 * (1 - .35 * t), lod ? 6 : 9, { col: (t, a) => barkCol(.8 + .15 * Math.sin(t * 60)), aux: t => [0, 0, t * .3, r()] });
  const top = tr[8];
  for (let i = 0; i < (lod ? 6 : 11); i++) { const a = i / 11 * TAU + r() * .3, L = 4 + r() * 2, pts = []; for (let k = 0; k <= 5; k++) { const t = k / 5; pts.push([top[0] + Math.cos(a) * L * t, top[1] + Math.sin(t * 1.5) * 1.2 - t * t * 2.6, top[2] + Math.sin(a) * L * t]); } card(g, ATLAS_CELLS.frond, pts, 1.6, [-Math.sin(a), 0, Math.cos(a)], 1, 0, .4, 1); }
  return g.normals();
}
// ── 垂藤（掛在浮空島底部與岩壁） ──
function mVine(seed, lod) { const g = new Geo(), r = mulberry(seed), L = 12 + r() * 25, pts = []; for (let k = 0; k <= 8; k++) pts.push([Math.sin(k * .9) * .6, -L * k / 8, Math.cos(k * .6) * .6]); card(g, ATLAS_CELLS.strands, pts, 3, [1, 0, 0], 1, .3, .2, 1); card(g, ATLAS_CELLS.vine, pts.map(p => [p[0] + .2, p[1], p[2] + .2]), 2, [0, 0, 1], 1, .2, .2, 1); return g.normals(); }
// ── 水晶簇 ──
function mCrystal(seed, lod) {
  const g = new Geo(), r = mulberry(seed);
  for (let i = 0; i < (lod ? 3 : 7); i++) {
    const d = norm([(r() - .5) * 1.2, 1, (r() - .5) * 1.2]), L = .8 + r() * 2.5, w = .15 + r() * .25, q = qFromY(d), base = g.n;
    g.lathe([[w, 0], [w, L * .8], [0, L]], 6, { col: () => [1, 1, 1, 1], aux: (t) => [8, .4 + .6 * t, 0, r()] });
    g.xform(base, [(r() - .5) * .6, 0, (r() - .5) * .6], q);
  }
  return g.normals();
}
// ── 珊瑚：分枝（發光尖端）、海扇、盤狀、腦紋、發光珊瑚花 ──
function mCoralBranch(seed, lod) {
  const g = new Geo(), r = mulberry(seed);
  const rec = (p, d, L, rad, lv) => {
    const e = add(p, scl(d, L)), m = add(lerp3(p, e, .5), [(r() - .5) * L * .2, 0, (r() - .5) * L * .2]);
    g.tube([p, m, e], [rad, rad * .85, rad * .7], lod ? 4 : 6, { col: () => [1, 1, 1, 1], aux: t => [6, lv >= 3 && t > .8 ? 1 : .05, .2 + lv * .15, r()], capEnd: lv >= 3 });
    if (lv < 3) for (let k = 0; k < 2 + (r() < .4 ? 1 : 0); k++) rec(e, norm([d[0] + (r() - .5) * 1.1, d[1] + .3, d[2] + (r() - .5) * 1.1]), L * .7, rad * .7, lv + 1);
  };
  for (let i = 0; i < 3; i++) rec([(r() - .5) * .3, 0, (r() - .5) * .3], norm([(r() - .5) * .6, 1, (r() - .5) * .6]), .55, .09, 0);
  return g.normals();
}
function mSeaFan(seed, lod) { const g = new Geo(), r = mulberry(seed), a = r() * TAU; card(g, ATLAS_CELLS.fan, [[0, 0, 0], [0, 1, 0], [0, 2, 0]], 2.4, [Math.cos(a), 0, Math.sin(a)], 6, .2, .2, .7); return g.normals(); }
function mCoralPlate(seed, lod) {
  const g = new Geo(), r = mulberry(seed);
  for (let k = 0; k < 3; k++) { const y = .3 + k * .45, R = 1.2 - k * .3, ox = (r() - .5) * .4; g.lathe([[.1, y - .05], [R * .6, y + .05], [R, y + .12], [R * .98, y + .08], [R * .5, y - .02], [.1, y - .1]], lod ? 9 : 18, { off: [ox, 0, 0], col: () => [1, 1, 1, 1], aux: (t, a) => [6, t > .4 && t < .7 ? .5 : 0, .05, r()], rmod: (t, a) => 1 + .15 * Math.sin(a * 3 + k) }); }
  g.tube([[0, 0, 0], [0, 1.3, 0]], [.15, .08], 6, { col: () => [1, 1, 1, 1], aux: () => [6, 0, 0, r()] });
  return g.normals();
}
function mBrainCoral(seed, lod) { const g = new Geo(), r = mulberry(seed); g.blob(lod ? 1 : 3, p => { const n = vnoise3(p[0] * 4 + seed, p[1] * 4, p[2] * 4, 3), cr = Math.abs(Math.sin((p[0] + p[2]) * 11 + n * 6)); const k = 1 + .06 * cr; return { p: [p[0] * k, Math.max(p[1], -.2) * .7 * k + .1, p[2] * k], col: [1, 1, 1, 1], aux: [6, cr > .9 ? .4 : 0, 0, r()] }; }); return g.normals(); }
function mLumenbloom(seed, lod) {
  const g = new Geo(), r = mulberry(seed);
  for (let i = 0; i < (lod ? 10 : 26); i++) { const a = r() * TAU, el = .5 + r() * .9, L = .5 + r() * .8, d = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)], p1 = scl(d, L); g.tube([[0, .05, 0], scl(d, L * .5), p1], [.05, .04, .03], 4, { col: () => [1, 1, 1, 1], aux: t => [6, t > .7 ? 1 : .2, .4 * t, r()] }); g.blob(0, q => ({ p: add(p1, scl(q, .07)), col: [1, 1, 1, 1], aux: [3, 1, .4, r()] })); }
  return g.normals();
}
// ── 巨型海草（長帶，隨海流擺動） ──
function mKelp(seed, lod) {
  const g = new Geo(), r = mulberry(seed), H = 10 + r() * 14;
  for (let s = 0; s < (lod ? 2 : 4); s++) { const a = r() * TAU, pts = []; for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push([Math.sin(t * 3 + a) * .8, H * t, Math.cos(t * 2.3 + a) * .8]); } card(g, ATLAS_CELLS.kelp, pts, 1.1, [Math.cos(a), 0, Math.sin(a)], 1, .08, .1, 1.6); }
  return g.normals();
}
function mSeagrass(seed, lod) { return mGrass(seed, lod, ATLAS_CELLS.seagrass, .9); }
// ── 捕食海葵 ──
function mAnemone(seed, lod) {
  const g = new Geo(), r = mulberry(seed);
  g.lathe([[.25, 0], [.3, .3], [.35, .45], [.2, .5]], lod ? 8 : 14, { col: () => [1, 1, 1, 1], aux: () => [6, 0, 0, r()] });
  for (let i = 0; i < (lod ? 10 : 28); i++) { const a = r() * TAU, d = .25 * Math.sqrt(r()), p0 = [Math.cos(a) * d, .48, Math.sin(a) * d], L = .4 + r() * .4; g.tube([p0, add(p0, [Math.cos(a) * L * .3, L * .6, Math.sin(a) * L * .3]), add(p0, [Math.cos(a) * L * .7, L * .8, Math.sin(a) * L * .7])], [.025, .02, .01], 3, { col: () => [1, 1, 1, 1], aux: t => [14, t > .8 ? .9 : .15, .3 + .7 * t, r()] }); }
  return g.normals();
}
// ── 熱泉管狀群落 ──
function mVentTubes(seed, lod) {
  const g = new Geo(), r = mulberry(seed);
  for (let i = 0; i < (lod ? 6 : 16); i++) { const a = r() * TAU, d = r() * 1.5, h = .8 + r() * 2.5, p = [Math.cos(a) * d, 0, Math.sin(a) * d]; g.tube([p, add(p, [0, h, 0])], [.12, .1], 6, { col: () => [1, 1, 1, 1], aux: t => [6, t > .9 ? 1 : 0, .1, r()] }); g.lathe([[.1, h], [.2, h + .2], [.05, h + .25]], 6, { off: p, col: () => [1, 1, 1, 1], aux: () => [3, 1, .6, r()] }); }
  return g.normals();
}
// ── 發光菌類（地面與洞穴） ──
function mGlowFungi(seed, lod) { const g = new Geo(), r = mulberry(seed); for (let i = 0; i < (lod ? 3 : 7); i++) { const p = [(r() - .5) * .8, 0, (r() - .5) * .8], h = .1 + r() * .35, R = .06 + r() * .12; g.tube([p, add(p, [0, h, 0])], [.02, .015], 4, { col: () => [1, 1, 1, 1], aux: () => [9, .3, .1, r()] }); g.lathe([[.01, h + R * .5], [R, h + R * .2], [R * .9, h], [.01, h]], 8, { off: p, col: () => [1, 1, 1, 1], aux: () => [5, .9, .1, r()] }); } return g.normals(); }
// ── 氣囊植物：漂浮的透明氣囊與垂絲 ──
function mFloatPod(seed, lod) { const g = new Geo(), r = mulberry(seed); g.blob(lod ? 1 : 2, q => ({ p: [q[0] * .6, q[1] * .75 + .3, q[2] * .6], col: [1, 1, 1, 1], aux: [5, .6 + .4 * q[1], .5, r()] })); for (let i = 0; i < 5; i++) { const a = i * 1.26; g.tube([[Math.cos(a) * .3, 0, Math.sin(a) * .3], [Math.cos(a) * .35, -1.2, Math.sin(a) * .35], [Math.cos(a) * .3, -2.5, Math.sin(a) * .3]], [.02, .015, .01], 3, { col: () => [1, 1, 1, 1], aux: t => [14, t > .8 ? .8 : .2, .9, r()] }); } return g.normals(); }
// ── 岩石（草原巨石、海床礁岩） ──
function mBoulder(seed, lod) { const g = new Geo(), r = mulberry(seed); g.blob(lod ? 1 : 3, p => { const k = 1 + (vnoise3(p[0] * 1.5 + seed, p[1] * 1.5, p[2] * 1.5, 9) - .5) * .7 + (vnoise3(p[0] * 4, p[1] * 4 + seed, p[2] * 4, 10) - .5) * .2; return { p: [p[0] * k, p[1] * k * .7 + .3, p[2] * k], col: [1, 1, 1, .6 + .4 * sstep(-.5, .8, p[1])], aux: [2, 0, 0, r()] }; }); return g.normals(); }

// ── 遠景低模：三片交叉的樹冠卡＋樹幹條（遠方樹木用，每株約 12 個三角形） ──
function mFarTree(mn, mx, palGround) {
  const g = new Geo(), H = mx[1], W = Math.max(mx[0] - mn[0], mx[2] - mn[2]) * .5;
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * Math.PI, sd = [Math.cos(a), 0, Math.sin(a)], nrm = [-sd[2], .3, sd[0]];
    const c0 = H * .45, c1 = H * 1.02, base = g.n;
    for (const [y, v] of [[c0, 0], [c1, 1]]) for (const u of [0, 1]) g.vert([sd[0] * (u - .5) * W * 2, y, sd[2] * (u - .5) * W * 2], norm(nrm), atlasUV(ATLAS_CELLS.canopy, u, v), [1, 1, 1, .8], [1, 0, .3 * v, 0]);
    g.i.push(base, base + 1, base + 3, base, base + 3, base + 2);
    const b2 = g.n, tw = H * .035;
    for (const [y, v] of [[0, 0], [c0 + 2, 1]]) for (const u of [0, 1]) g.vert([sd[0] * (u - .5) * tw * 2, y, sd[2] * (u - .5) * tw * 2], norm(nrm), [u, v], [.28, .22, .16, 1], [0, 0, 0, 0]);
    g.i.push(b2, b2 + 1, b2 + 3, b2, b2 + 3, b2 + 2);
  }
  return g;
}
