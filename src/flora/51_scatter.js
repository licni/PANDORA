/* ───────── flora：植被擺放與串流 ─────────
   世界切成格（大型植物 256 m、地被 64 m）。每格每個物種的實例在需要時才產生（依距離），遠了就釋放。
   實例：ip = (x, y, z, 偏航角)、is = (縮放, 亂數, 色相, 發光相位)。浮空島頂的植被另外產生，跟著島一起漂移。 */
// 色盤：葉色 A/B（實例色相在兩者間）、發光色、發光強度
const PAL = {
  // 美術方向：異星森林——樹冠是青綠、藍綠與靛紫交錯，林下是發光的青、紫、洋紅、琥珀，
  // 草原與海岸保留一部分黃綠與暖色，避免整個世界只剩藍紫色。
  forest: { a: [.025, .13, .12], b: [.09, .07, .20], g: [.15, .85, 1.0], gi: 1.6 },
  canopyTeal: { a: [.02, .12, .15], b: [.05, .19, .14], g: [.3, .6, 1.0], gi: 1.4 },
  fern: { a: [.03, .15, .11], b: [.17, .05, .19], g: [.0, 1.0, .85], gi: 2.0 },
  violet: { a: [.36, .10, .52], b: [.14, .16, .62], g: [.7, .25, 1.0], gi: 3.4 },
  mush: { a: [.42, .55, .95], b: [.75, .45, .92], g: [.18, .55, 1.0], gi: 1.5 },
  glowcap: { a: [.14, .3, .2], b: [.3, .22, .35], g: [1.0, .62, .22], gi: 4.0 },
  hunger: { a: [.5, .04, .16], b: [.62, .08, .42], g: [1.0, .45, .25], gi: 2.6 },
  dream: { a: [.7, .45, .92], b: [.4, .62, .98], g: [.95, .45, 1.0], gi: 2.6 },
  spore: { a: [.18, .45, .38], b: [.32, .3, .5], g: [.4, 1.0, .75], gi: 3.4 },
  spiral: { a: [.8, .25, .07], b: [.9, .42, .12], g: [1.0, .4, .1], gi: 1.2 },
  grass: { a: [.03, .13, .10], b: [.08, .18, .09], g: [.1, .9, 1.0], gi: 2.2 },
  meadow: { a: [.12, .2, .05], b: [.16, .12, .18], g: [.2, .85, .9], gi: 1.0 },
  torch: { a: [.9, .32, .05], b: [.98, .5, .12], g: [1.0, .5, .1], gi: .8 },
  coral: { a: [.75, .22, .5], b: [.32, .3, .82], g: [.3, .9, 1.0], gi: 2.6 },
  coralWarm: { a: [.9, .38, .18], b: [.8, .18, .32], g: [1.0, .5, .3], gi: 1.8 },
  kelp: { a: [.22, .3, .08], b: [.12, .3, .2], g: [.2, .9, .6], gi: .9 },
  crystal: { a: [.5, .7, 1.0], b: [.8, .5, 1.0], g: [.45, .75, 1.0], gi: 4.0 },
  palm: { a: [.08, .2, .07], b: [.14, .24, .1], g: [.1, .8, .7], gi: .6 },
  rock: { a: [.2, .19, .22], b: [.3, .27, .3], g: [0, 0, 0], gi: 0 },
  vent: { a: [.7, .65, .6], b: [.8, .5, .45], g: [1.0, .35, .1], gi: 3.0 },
  pod: { a: [.6, .8, .95], b: [.85, .65, .95], g: [.4, .85, 1.0], gi: 2.2 },
};
// 物種表：cell 格大小、dens 每格數量（畫質 1 時）、maxD 最遠距離、lodD 換低模距離、rule 是否可長在此處
const FK = [];
function fk(o) { o.id = FK.length; o.variants = o.variants || 2; o.sc = o.sc || [.8, 1.2]; o.sway = o.sway === undefined ? 1 : o.sway; FK.push(o); return o; }
const slopeAt = (x, z) => { const e = 8; return Math.hypot(heightCoarse(x + e, z) - heightCoarse(x - e, z), heightCoarse(x, z + e) - heightCoarse(x, z - e)) / (2 * e); };
const onLand = (x, z, y, minAbove = 1) => y > waterLevelAt(x, z) + minAbove;
fk({ n: '巨木', build: mGiantTree, pal: 'forest', cell: 256, dens: 46, maxD: 3600, lodD: 230, farD: 650, sc: [.7, 1.35], shadow: 1, sink: 1.5, rule: (x, z, y, b, s) => b[0] > .35 && s < .5 && onLand(x, z, y, 2) && R.ch(b[0] * 1.2 - .3) });
fk({ n: '巨木（青）', build: (s, l) => mGiantTree(s + 50, l, 45), pal: 'canopyTeal', cell: 256, dens: 26, maxD: 2600, lodD: 200, farD: 550, sc: [.7, 1.2], shadow: 1, sink: 1, rule: (x, z, y, b, s) => b[0] > .2 && s < .55 && onLand(x, z, y, 2) });
fk({ n: '發光柳樹', build: mGlowWillow, pal: 'violet', cell: 256, dens: 10, maxD: 1500, lodD: 400, shadow: 1, rule: (x, z, y, b, s) => b[0] > .3 && s < .4 && onLand(x, z, y, 1) && (waterLevelAt(x, z) > 1 || R.ch(.4)) });
fk({ n: '巨型傘狀菌', build: mUmbrella, pal: 'mush', cell: 256, dens: 22, maxD: 1400, lodD: 300, sc: [.5, 1.6], shadow: 1, rule: (x, z, y, b, s) => b[0] > .4 && s < .5 && onLand(x, z, y) });
fk({ n: '發光孢子樹', build: mSporeTree, pal: 'spore', cell: 256, dens: 18, maxD: 900, lodD: 250, rule: (x, z, y, b, s) => b[0] > .3 && onLand(x, z, y) });
fk({ n: '紅樹林', build: mMangrove, pal: 'forest', cell: 256, dens: 30, maxD: 2000, lodD: 350, farD: 800, shadow: 1, sink: 0, rule: (x, z, y, b, s) => y < 1.5 && y > -2.5 && z > 1300 && x - coastX(z) > -80 });
fk({ n: '棕櫚', build: mPalm, pal: 'palm', cell: 256, dens: 26, maxD: 1800, lodD: 300, farD: 700, shadow: 1, rule: (x, z, y, b, s) => (flagAt(x, z) & 8) && y > 1.5 && y < 14 && s < .4 });
fk({ n: '巨石', build: mBoulder, pal: 'rock', cell: 256, dens: 14, maxD: 2500, lodD: 500, sc: [2, 9], shadow: 1, sink: 2, sway: 0, rule: (x, z, y, b, s) => (b[1] > .2 || x > 700) && onLand(x, z, y) && R.ch(.6) });
// 林下與草原的中景植被用 128 m 格（dens 仍以每 64² m 計），拉遠距離但不讓繪製次數暴增
fk({ n: '灌木', build: mBush, pal: 'forest', cell: 128, dens: 55, maxD: 650, lodD: 160, sc: [.9, 2.2], rule: (x, z, y, b, s) => onLand(x, z, y) && s < .7 && R.ch(.3 + b[0] * .7) });
fk({ n: '感應蕨類', build: mFern, pal: 'fern', cell: 128, dens: 140, maxD: 380, lodD: 100, sc: [.8, 2], retract: 1, rule: (x, z, y, b, s) => b[0] > .25 && onLand(x, z, y) && s < .7 });
fk({ n: '燈籠花', build: mGlowcap, pal: 'glowcap', cell: 128, dens: 30, maxD: 320, lodD: 80, rule: (x, z, y, b, s) => b[0] > .4 && onLand(x, z, y) });
fk({ n: '捕食植物', build: mHungerbloom, pal: 'hunger', cell: 128, dens: 12, maxD: 300, lodD: 80, sc: [.9, 2], rule: (x, z, y, b, s) => b[0] > .3 && onLand(x, z, y) });
fk({ n: '夢幻花', build: mDreamflower, pal: 'dream', cell: 128, dens: 30, maxD: 340, lodD: 90, sc: [.8, 1.8], rule: (x, z, y, b, s) => onLand(x, z, y) && (b[1] > .25 || b[0] > .5) });
fk({ n: '螺旋植物', build: mSpiral, pal: 'spiral', cell: 64, dens: 8, maxD: 260, lodD: 80, sc: [.8, 1.6], retract: 2, rule: (x, z, y, b, s) => b[0] > .3 && onLand(x, z, y) });
fk({ n: '夜光草', build: (s, l) => mGrass(s, l), pal: 'grass', cell: 64, dens: 900, maxD: 125, lodD: 40, sc: [.7, 1.4], glowStep: 1, rule: (x, z, y, b, s) => onLand(x, z, y, .3) && s < .9 && !(flagAt(x, z) & 8 && y < 6) });
fk({ n: '草原草', build: (s, l) => mGrass(s + 9, l, ATLAS_CELLS.grass, 1.1), pal: 'meadow', cell: 64, dens: 800, maxD: 150, lodD: 45, sc: [.8, 1.5], rule: (x, z, y, b, s) => b[0] < .35 && onLand(x, z, y, .5) && s < .6 });
fk({ n: '火炬花', build: mTorch, pal: 'torch', cell: 128, dens: 120, maxD: 280, lodD: 70, rule: (x, z, y, b, s) => b[1] > .3 && onLand(x, z, y) });
fk({ n: '紫花', build: (s, l) => mDreamflower(s + 3, l), pal: 'violet', cell: 128, dens: 170, maxD: 300, lodD: 75, sc: [.55, 1.1], rule: (x, z, y, b, s) => b[1] > .35 && onLand(x, z, y) });
fk({ n: '發光菌類', build: mGlowFungi, pal: 'mush', cell: 128, dens: 60, maxD: 260, lodD: 60, rule: (x, z, y, b, s) => b[0] > .5 && onLand(x, z, y) });
fk({ n: '分枝珊瑚', build: mCoralBranch, pal: 'coral', cell: 64, dens: 90, maxD: 260, lodD: 80, sc: [.8, 2.4], uw: 1, rule: (x, z, y, b, s) => y < -1.8 && y > -45 && b[3] > .2 });
fk({ n: '暖色珊瑚', build: (s, l) => mCoralBranch(s + 7, l), pal: 'coralWarm', cell: 64, dens: 60, maxD: 240, lodD: 80, sc: [.8, 2], uw: 1, rule: (x, z, y, b, s) => y < -1.8 && y > -35 && b[3] > .3 });
fk({ n: '海扇', build: mSeaFan, pal: 'coral', cell: 64, dens: 40, maxD: 220, lodD: 80, sc: [.7, 1.8], uw: 1, rule: (x, z, y, b, s) => y < -3 && y > -60 && b[3] > .15 });
fk({ n: '盤狀珊瑚', build: mCoralPlate, pal: 'coralWarm', cell: 64, dens: 30, maxD: 240, lodD: 80, sc: [1, 3], uw: 1, rule: (x, z, y, b, s) => y < -3 && y > -40 && b[3] > .25 });
fk({ n: '腦紋珊瑚', build: mBrainCoral, pal: 'coral', cell: 64, dens: 30, maxD: 200, lodD: 70, sc: [.6, 2], uw: 1, rule: (x, z, y, b, s) => y < -2 && y > -30 && b[3] > .3 });
fk({ n: '發光珊瑚花', build: mLumenbloom, pal: 'violet', cell: 64, dens: 30, maxD: 220, lodD: 70, sc: [1, 2.4], uw: 1, rule: (x, z, y, b, s) => y < -3 && y > -60 && b[3] > .15 });
fk({ n: '巨型海草', build: mKelp, pal: 'kelp', cell: 64, dens: 55, maxD: 300, lodD: 110, sc: [.8, 1.6], uw: 1, rule: (x, z, y, b, s) => y < -8 && y > -45 && (b[3] < .35 || R.ch(.2)) });
fk({ n: '海草床', build: mSeagrass, pal: 'kelp', cell: 64, dens: 500, maxD: 80, lodD: 35, sc: [.8, 1.6], uw: 1, rule: (x, z, y, b, s) => y < -1 && y > -14 });
fk({ n: '捕食海葵', build: mAnemone, pal: 'hunger', cell: 64, dens: 25, maxD: 200, lodD: 60, sc: [.8, 2], uw: 1, rule: (x, z, y, b, s) => y < -2 && y > -50 && b[3] > .2 });
fk({ n: '熱泉管群', build: mVentTubes, pal: 'vent', cell: 64, dens: 40, maxD: 300, lodD: 90, sc: [1, 2.5], uw: 1, rule: (x, z, y, b, s) => y < -350 && Math.abs(x - POI.vents[0]) < 220 });
fk({ n: '礁岩', build: mBoulder, pal: 'rock', cell: 256, dens: 30, maxD: 900, lodD: 250, sc: [2, 8], uw: 1, sway: 0, sink: 1.5, rule: (x, z, y, b, s) => y < -4 && y > -120 && R.ch(.6) });
// 浮空島與洞穴用（不在一般格子裡）
const FK_ISLAND = [0, 1, 3, 8, 9, 13, 14, 2];
const FK_CRYSTAL = fk({ n: '水晶', build: mCrystal, pal: 'crystal', cell: 0, dens: 0, maxD: 600, lodD: 150, sc: [.8, 3], sway: 0 });
const FK_VINE = fk({ n: '垂藤', build: mVine, pal: 'forest', cell: 0, dens: 0, maxD: 1600, lodD: 400, sc: [.8, 2.2] });
const FK_POD = fk({ n: '氣囊植物', build: mFloatPod, pal: 'pod', cell: 0, dens: 0, maxD: 700, lodD: 200, sc: [1, 3] });
const FK_LIFE = fk({ n: '生命樹', build: (s, l) => mTreeOfLife(l), pal: 'forest', cell: 0, dens: 0, maxD: 12000, lodD: 1800, variants: 1, sc: [1, 1], shadow: 1 });
const Flora = {
  meshes: [], chunks: new Map(), queue: [], special: [], frame: 0, instCount: 0,
  init() {
    for (const k of FK) {
      const vs = [];
      for (let v = 0; v < k.variants; v++) {
        const s = 1000 + k.id * 37 + v * 11, g1 = k.build(s, 1), m0 = k.build(s, 0).upload(), m1 = g1.upload();
        const m2 = k.farD ? mFarTree(m1.mn, m1.mx).upload() : m1;
        vs.push([m0, m1, m2]);
      }
      this.meshes[k.id] = vs;
    }
    this.placeSpecial();
  },
  // 生命樹、浮空島植被、洞穴水晶、浮空氣囊
  placeSpecial() {
    const add = (kind, list, off, feat) => { if (!list.length) return; const a = new Float32Array(list.length * 8); list.forEach((p, i) => a.set(p, i * 8)); this.special.push({ k: FK[kind], buf: GFX.vbuf(a), n: list.length, feat, cx: 0, cy: 0, cz: 0, r: 0, list }); this._bound(this.special[this.special.length - 1]); };
    const gt = POI.greatTree; add(FK_LIFE.id, [[gt[0], heightAt(gt[0], gt[2]) - 6, gt[2], .4, 1, .5, 0, 0]]);
    const r = mulberry(4401);
    for (const f of World.islands) {
      const per = {}; const lists = FK_ISLAND.map(() => []);
      const n = Math.round(f.R * f.R * .01 * Q.flora);
      for (let i = 0; i < n; i++) {
        const a = r() * TAU, d = Math.sqrt(r()) * f.R * .9, lx = Math.cos(a) * d, lz = Math.sin(a) * d;
        // 由上往下找頂面
        let y = f.bmax[1], v = sdIsland(f, lx, y, lz), hit = null;
        for (let s = 0; s < 40 && y > -f.T * .3; s++) { const st = Math.max(.5, v * .8); const v2 = sdIsland(f, lx, y - st, lz); if (v2 < 0) { hit = y - st * v / (v - v2); break; } y -= st; v = v2; }
        if (hit === null) continue;
        const kk = r(); let idx = kk < .12 ? 0 : kk < .2 ? 1 : kk < .3 ? 2 : kk < .45 ? 3 : kk < .7 ? 4 : kk < .8 ? 5 : kk < .9 ? 6 : 7;
        const K = FK[FK_ISLAND[idx]], sc = mix(K.sc[0], K.sc[1], r()) * (idx < 2 ? .55 : 1);
        lists[idx].push([lx, hit - (K.sink || 0) * .5, lz, r() * TAU, sc, r(), r(), r()]);
      }
      FK_ISLAND.forEach((k, i) => add(k, lists[i], null, f));
      // 底部垂藤
      const vl = []; for (let i = 0; i < Math.round(f.R * .5); i++) { const a = r() * TAU, d = Math.sqrt(r()) * f.R * .8; vl.push([Math.cos(a) * d, -f.T * (.2 + r() * .3) * (d / f.R), Math.sin(a) * d, r() * TAU, mix(.8, 2.2, r()), r(), r(), r()]); }
      add(FK_VINE.id, vl, null, f);
    }
    // 洞穴水晶與發光菌
    const m = World.feats.find(f => f.type === 'massif');
    if (m) { const cl = [], ch = m.chamber; for (let i = 0; i < 160; i++) { const a = r() * TAU, el = (r() - .3) * 2, p = [Math.cos(a) * Math.cos(el), Math.sin(el) / 1.6, Math.sin(a) * Math.cos(el)]; let t = ch[3] * .7; for (let s = 0; s < 30; s++) { const q = [ch[0] + p[0] * t, ch[1] + p[1] * t, ch[2] + p[2] * t]; if (sdMassif(m, q[0], q[1], q[2]) < 0) break; t += 1.5; } cl.push([m.pos[0] + ch[0] + p[0] * (t - 1), m.pos[1] + ch[1] + p[1] * (t - 1), m.pos[2] + ch[2] + p[2] * (t - 1), r() * TAU, mix(.8, 3, r()), r(), r(), r()]); } add(FK_CRYSTAL.id, cl); this.caveLights = cl.filter((c, i) => i % 8 === 0); }
    // 浮空氣囊植物：漂在浮空島周圍
    const pl = []; for (let i = 0; i < 120; i++) { const f = World.islands[Math.floor(r() * World.islands.length)]; const a = r() * TAU, d = f.R * (1.2 + r() * 1.5); pl.push([f.pos[0] + Math.cos(a) * d, f.pos[1] - f.T * .3 + (r() - .3) * f.T, f.pos[2] + Math.sin(a) * d, r() * TAU, mix(1, 3, r()), r(), r(), r()]); }
    add(FK_POD.id, pl);
  },
  _bound(sp) { let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const p of sp.list) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); } const ex = sp.k.id === FK_LIFE.id ? 300 : 30; sp.cx = (mn[0] + mx[0]) / 2; sp.cy = (mn[1] + mx[1]) / 2; sp.cz = (mn[2] + mx[2]) / 2; sp.r = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2 + ex; delete sp.list; },
  // 產生一格一物種的實例
  gen(k, ci, cj) {
    const C = k.cell, x0 = ci * C, z0 = cj * C;
    // 整格快速排除：水下物種在陸地格、陸地物種在深海格
    { let lo = 1e9, hi = -1e9; for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [.5, .5]]) { const h = heightCoarse(x0 + u * C, z0 + v * C); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      const empty = { buf: null, n: 0, cx: x0 + C / 2, cz: z0 + C / 2, used: 0 };
      if (k.uw && lo > 1) return empty; if (!k.uw && hi < -3) return empty; if (!inWorld(x0 + C / 2, z0 + C / 2) && !inWorld(x0, z0) && !inWorld(x0 + C, z0 + C)) return empty; }
    R.seed(hash2i(ci, cj, k.id * 131) * 1e9 | 0);
    const n = Math.round(k.dens * Q.flora * (C === 64 && k.dens > 100 ? Q.grass / Q.flora : 1) * (C * C) / (C === 256 ? 65536 : 4096));
    const out = [];
    for (let i = 0; i < n; i++) {
      const x = x0 + R.r() * C, z = z0 + R.r() * C;
      if (!inWorld(x, z)) continue;
      const y = heightAt(x, z), b = biomeAt(x, z), s = slopeAt(x, z);
      if (!k.rule(x, z, y, b, s)) continue;
      // 避開岩體內部
      if (World.feats.length && k.cell === 256 && World.sdf([x, y + 2, z]) < 0) continue;
      out.push(x, y - (k.sink || 0) - .05, z, R.r() * TAU, mix(k.sc[0], k.sc[1], R.r()), R.r(), R.r(), R.r());
    }
    return out.length ? { buf: GFX.vbuf(new Float32Array(out)), n: out.length / 8, cx: x0 + C / 2, cz: z0 + C / 2, y: out[1], used: 0 } : { buf: null, n: 0, cx: x0 + C / 2, cz: z0 + C / 2, used: 0 };
  },
  // 每幀：找出需要的格子並繪製
  draw(planes, cam, shadowK) {
    this.frame++; let built = 0; const t0 = performance.now(); this.instCount = 0;
    const camUW = Player.underwater;
    for (const k of FK) {
      if (!k.cell) continue;
      if (shadowK !== undefined && (!k.shadow || shadowK > 1)) continue;
      const C = k.cell, maxD = shadowK !== undefined ? Math.min(k.maxD * .35, Q.shadowDist * (shadowK ? .9 : .3)) : k.maxD * (k.cell < 256 ? Math.sqrt(Q.flora) : 1);
      const i0 = Math.floor((cam[0] - maxD) / C), i1 = Math.floor((cam[0] + maxD) / C), j0 = Math.floor((cam[2] - maxD) / C), j1 = Math.floor((cam[2] + maxD) / C);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const cx = (i + .5) * C, cz = (j + .5) * C, d = Math.hypot(cx - cam[0], cz - cam[2]) - C * .71;
        if (d > maxD) continue;
        const key = k.id * 1e8 + (i + 5000) * 1e4 + (j + 5000);
        let ch = this.chunks.get(key);
        // 相機周圍 60 m 內的格子不受每幀產生量限制（傳送後近景植被立刻出現，不會排在遠方大樹後面）
        if (!ch) { if (shadowK !== undefined || (d > 60 && !this.unlimited && built > 6 && performance.now() - t0 > 3)) continue; ch = this.gen(k, i, j); this.chunks.set(key, ch); built++; }
        ch.used = this.frame;
        if (!ch.n) continue;
        const gy = ch.y || 0;
        if (!sphereVisible(planes, cx, gy, cz, C * .75 + (k.cell === 256 ? 80 : 15))) continue;
        let lod = k.farD && d > k.farD ? 2 : d > k.lodD ? 1 : 0; if (shadowK !== undefined) lod = Math.max(lod, k.farD && d > 150 ? 2 : 1); const v = (((i * 7 + j * 13) % k.variants) + k.variants) % k.variants;
        GFX.draw(shadowK !== undefined ? PIPE.floraSh : PIPE.flora, this.meshes[k.id][v][lod], { buf: ch.buf, off: 0 }, ch.n, this.params(k, null));
        this.instCount += ch.n;
      }
    }
    for (const sp of this.special) {
      const k = sp.k, f = sp.feat, ox = f ? f.pos[0] + f.off[0] : 0, oy = f ? f.pos[1] + f.off[1] : 0, oz = f ? f.pos[2] + f.off[2] : 0;
      if (shadowK !== undefined && (!k.shadow || shadowK > 2)) continue;
      const d = Math.hypot(sp.cx + ox - cam[0], sp.cy + oy - cam[1], sp.cz + oz - cam[2]) - sp.r;
      if (d > k.maxD * (f ? 1.6 : 1)) continue;
      if (!sphereVisible(planes, sp.cx + ox, sp.cy + oy, sp.cz + oz, sp.r)) continue;
      GFX.draw(shadowK !== undefined ? PIPE.floraSh : PIPE.flora, this.meshes[k.id][0][d > k.lodD ? 1 : 0], { buf: sp.buf, off: 0 }, sp.n, this.params(k, [ox, oy, oz]));
      this.instCount += sp.n;
    }
    // 釋放遠方的格子
    if (shadowK === undefined && (this.frame & 63) === 0) for (const [key, ch] of this.chunks) if (this.frame - ch.used > 240) { if (ch.buf) GFX.free(ch.buf); this.chunks.delete(key); }
  },
  _p: new Float32Array(20),
  params(k, off) {
    const P = PAL[k.pal], p = this._p;
    p[0] = P.a[0]; p[1] = P.a[1]; p[2] = P.a[2]; p[3] = k.retract || 0;
    p[4] = P.b[0]; p[5] = P.b[1]; p[6] = P.b[2]; p[7] = k.uw ? 1 : 0;
    p[8] = P.g[0]; p[9] = P.g[1]; p[10] = P.g[2]; p[11] = P.gi;
    p[12] = off ? off[0] : 0; p[13] = off ? off[1] : 0; p[14] = off ? off[2] : 0; p[15] = k.sway;
    p[16] = k.glowStep || 0; p[17] = k.id; p[18] = 0; p[19] = 0;
    return new Float32Array(p);
  },
  clear() { for (const ch of this.chunks.values()) if (ch.buf) GFX.free(ch.buf); this.chunks.clear(); },
};
Hooks.late.push(async (ev) => { if (ev === 'init') Flora.init(); if (ev === 'quality') Flora.clear(); });
Hooks.pipelines.push(P => { P('flora', 'flora', { cull: 'none' }); P('floraSh', 'floraShadow', { target: 'shadow', cull: 'none' }); });
Hooks.opaque.push(() => Flora.draw(Cam.planes, Cam.pos));
Hooks.shadow.push((k, P) => Flora.draw(P, Cam.pos, k));
Hooks.lights.push(() => { if (Flora.caveLights && Math.hypot(Cam.pos[0] - POI.cave[0], Cam.pos[2] - POI.cave[2]) < 500) for (const c of Flora.caveLights) Lights.add(c, 30, [.4, .6, 1], 2.5); });
