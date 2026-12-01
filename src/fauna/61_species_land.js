/* ───────── fauna：物種登錄表（SpeciesRegistry）與骨架工廠、陸地物種 ─────────
   每個物種：speciesId、habitat、size、locomotionType、meshGenerator（build）、materialDefinition（pal）、
   animationController（anim）、behaviorController（ai）、movementParameters（mv）、cameraAnchors（eye）、
   mountPoints（mount）、collisionShape（rad）、lodSettings（lod）、圖鑑資料（codex）。
   新增物種只要在這裡登記，玩家控制與生態系統會自動套用對應的移動控制器與動畫。 */
const SPECIES = {}; const SPECIES_LIST = [];
function regSpecies(s) { s.lod = s.lod || { d1: 120 * Math.max(1, s.size / 4), cull: 900 * Math.max(1, Math.sqrt(s.size)) }; SPECIES[s.id] = s; SPECIES_LIST.push(s); return s; }
// 顏色工具
const C3 = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255].map(x => x * x);   // sRGB 近似轉線性
/* ── 四足／六足／八足骨架工廠 ──
   o.front：骨盆→頭尖的控制點 [[z,y],…]；o.tail：骨盆→尾尖；o.legs：[{z, x, upper, lower, foot, pole(+1 膝向前/-1 向後)}] */
function leggedRig(o) {
  const rig = new Rig(); const F = o.front, T = o.tail;
  rig.add('pelvis', -1, [0, F[0][1], F[0][0]]);
  const fr = ['pelvis']; for (let i = 1; i < F.length - 1; i++) { rig.add('f' + i, fr[fr.length - 1], [0, F[i][1], F[i][0]]); fr.push('f' + i); }
  const tl = ['pelvis']; for (let i = 1; i < T.length - 1; i++) { rig.add('t' + i, tl[tl.length - 1], [0, T[i][1], T[i][0]]); tl.push('t' + i); }
  const legs = [];
  o.legs.forEach((L, k) => {
    // 掛在 z 最接近的脊椎骨
    let best = 'pelvis', bd = 1e9; for (const n of [...fr, ...tl]) { const d = Math.abs(rig.b[rig.i(n)].pos[2] - L.z); if (d < bd) { bd = d; best = n; } }
    for (const sd of [-1, 1]) {
      const nm = (sd < 0 ? 'L' : 'R') + k, hy = L.hy;
      const hip = [sd * L.x, hy, L.z], knee = [sd * (L.x + L.splay * .5), hy - L.upper * .92, L.z + L.pole * L.upper * .35], ank = [sd * (L.x + L.splay), hy - L.upper * .92 - L.lower * .95, L.z - L.pole * L.lower * .2], toe = [sd * (L.x + L.splay), 0, L.z + L.foot * .9];
      rig.add(nm + 'u', best, hip); rig.add(nm + 'l', nm + 'u', knee); rig.add(nm + 'f', nm + 'l', [ank[0], ank[1], ank[2]]);
      legs.push({ u: rig.i(nm + 'u'), l: rig.i(nm + 'l'), f: rig.i(nm + 'f'), side: sd, pair: k, L, toe, hip, knee, ank, l1: len(sub(knee, hip)), l2: len(sub(ank, knee)), l3: len(sub(toe, ank)) });
    }
  });
  return { rig, fr, tl, legs };
}
// 通用的身體＋腿網格
function leggedMesh(R, o, lod) {
  const cb = new CB(R.rig), sides = lod ? 8 : 16, nF = lod ? 10 : 24, nT = lod ? 6 : 16;
  const front = [...R.fr, [0, o.front[o.front.length - 1][1], o.front[o.front.length - 1][0]]];
  const tail = [...R.tl, [0, o.tail[o.tail.length - 1][1], o.tail[o.tail.length - 1][0]]];
  cb.sweep(front, nF, sides, o.profF, { shape: o.shapeF, col: o.colF || ((t, a) => [sstep(.2, -.8, Math.cos(a)), 0, 0, 1]), aux: o.auxF || ((t, a) => [9, o.glowF ? o.glowF(t, a) : 0, 0, 0]), capStart: false, uvLen: 1 });
  cb.sweep(tail, nT, sides, o.profT, { shape: o.shapeT, col: (t, a) => [sstep(.2, -.8, Math.cos(a)), 0, 0, 1], aux: (t, a) => [9, o.glowT ? o.glowT(t, a) : 0, 0, 0], capStart: false });
  for (const L of R.legs) {
    const P = [L.u, L.l, L.f, L.toe];
    cb.sweep(P, lod ? 5 : 12, lod ? 6 : 10, t => { const r = o.legR(t, L.pair); return [r, r * (t < .3 ? 1.25 : 1)]; }, { col: () => [.6, 0, 0, 1], aux: (t) => [t > .85 ? 13 : 9, 0, 0, 0] });
  }
  return cb;
}
/* ── 有翼骨架：脊椎、雙翼（肱骨→前臂→掌→三指）、尾、尾帶 ── */
function wingRig(o) {
  const rig = new Rig(), F = o.front, T = o.tail;
  rig.add('pelvis', -1, [0, F[0][1], F[0][0]]);
  const fr = ['pelvis']; for (let i = 1; i < F.length - 1; i++) { rig.add('f' + i, fr[fr.length - 1], [0, F[i][1], F[i][0]]); fr.push('f' + i); }
  const tl = ['pelvis']; for (let i = 1; i < T.length - 1; i++) { rig.add('t' + i, tl[tl.length - 1], [0, T[i][1], T[i][0]]); tl.push('t' + i); }
  const wings = [];
  (o.wings || [o.wing]).forEach((W, wi) => {
    for (const sd of [-1, 1]) {
      const nm = (sd < 0 ? 'wl' : 'wr') + wi, at = W.at;
      const sh = [sd * W.x, W.y, W.z], el = [sd * (W.x + W.arm), W.y + W.arm * .08, W.z - W.arm * .05], wr = [sd * (W.x + W.arm + W.fore), W.y + W.arm * .05, W.z + W.fore * .05];
      rig.add(nm + 'a', at, sh); rig.add(nm + 'b', nm + 'a', el); rig.add(nm + 'c', nm + 'b', wr);
      const fingers = [];
      W.fing.forEach((fg, k) => { // fg: [長度, 後掠角]
        const a = fg[1], dir = [sd * Math.cos(a), 0, -Math.sin(a)], m = add(wr, scl(dir, fg[0] * .5)), tip = add(wr, scl(dir, fg[0]));
        rig.add(nm + 'k' + k, nm + 'c', wr); rig.add(nm + 'k' + k + 'b', nm + 'k' + k, m); fingers.push({ a: rig.i(nm + 'k' + k), b: rig.i(nm + 'k' + k + 'b'), tip, mid: m });
      });
      wings.push({ wi, side: sd, a: rig.i(nm + 'a'), b: rig.i(nm + 'b'), c: rig.i(nm + 'c'), fingers, sh, el, wr, W });
    }
  });
  return { rig, fr, tl, wings };
}
function wingMesh(R, o, lod, cb) {
  for (const w of R.wings) {
    const W = w.W, sd = w.side, n = lod ? 4 : 10, nv = lod ? 3 : 7;
    // 骨架（翼臂）
    cb.sweep([w.a, w.b, w.c, w.fingers[0].b, w.fingers[0].tip], lod ? 6 : 14, lod ? 5 : 8, t => { const r = W.thick * (1 - t * .85); return [r, r * .7]; }, { col: () => [.3, 0, 0, 1], aux: () => [9, 0, 0, 0] });
    // 膜：前緣（臂＋第一指）到每根指，最後一片接回身體
    const chains = [[w.a, w.b, w.c, w.fingers[0].b, w.fingers[0].tip]];
    for (let k = 1; k < w.fingers.length; k++) chains.push([w.c, w.fingers[k].b, w.fingers[k].tip]);
    const auxM = (u, v) => [11, W.glow || 0, Math.min(1, u * 1.5), v];
    for (let k = 0; k < w.fingers.length - 1; k++) {
      const A = k === 0 ? [w.c, w.fingers[0].b, w.fingers[0].tip] : chains[k], B = chains[k + 1];
      cb.membrane(A, B, n, nv, { aux: auxM, billow: [0, -W.thick * .6, 0] });
    }
    // 最後一指到身體（翼根）
    const last = w.fingers[w.fingers.length - 1], body = W.root;
    cb.membrane([w.c, last.b, last.tip], [w.a, [sd * W.x * .6, W.y - W.thick, W.z - W.rootLen * .5], [sd * W.x * .5, W.y - W.thick, W.z - W.rootLen]], n, nv, { aux: auxM, billow: [0, -W.thick * .8, 0], scallop: .15, scN: 1 });
    cb.membrane([w.a, w.b, w.c], [[sd * W.x * .7, W.y + W.thick * .4, W.z + W.arm * .25], [sd * (W.x + W.arm * .6), W.y + W.thick * .4, W.z + W.arm * .2], [sd * (W.x + W.arm + W.fore * .5), W.y + W.thick * .3, W.z + W.fore * .25]], 4, 2, { aux: auxM });
  }
  return cb;
}
/* ── 游泳骨架：頭→尾一條脊椎（根在中段），胸鰭兩節 ── */
function swimRig(o) {
  const rig = new Rig(), S = o.spine;   // [[z,y],...] 頭尖→尾尖
  const mid = o.root || Math.floor(S.length * .35);
  rig.add('s' + mid, -1, [0, S[mid][1], S[mid][0]]);
  const fw = ['s' + mid]; for (let i = mid - 1; i >= 1; i--) { rig.add('s' + i, fw[fw.length - 1], [0, S[i][1], S[i][0]]); fw.push('s' + i); }
  const bw = ['s' + mid]; for (let i = mid + 1; i < S.length - 1; i++) { rig.add('s' + i, bw[bw.length - 1], [0, S[i][1], S[i][0]]); bw.push('s' + i); }
  const fins = [];
  (o.fins || []).forEach((fn, k) => {
    let best = 's' + mid, bd = 1e9; for (const n of [...fw, ...bw]) { const d = Math.abs(rig.b[rig.i(n)].pos[2] - fn.z); if (d < bd) { bd = d; best = n; } }
    for (const sd of [-1, 1]) { const nm = (sd < 0 ? 'pl' : 'pr') + k; const a = [sd * fn.x, fn.y, fn.z], b = [sd * (fn.x + fn.len * .5), fn.y - fn.len * .08, fn.z - fn.len * .18 * fn.sweep], c = [sd * (fn.x + fn.len), fn.y - fn.len * .12, fn.z - fn.len * .45 * fn.sweep];
      rig.add(nm + 'a', best, a); rig.add(nm + 'b', nm + 'a', b); fins.push({ side: sd, a: rig.i(nm + 'a'), b: rig.i(nm + 'b'), tip: c, fn, pa: a, pb: b }); }
  });
  return { rig, fw, bw, fins, S };
}
/* ── 人形（探索者）：玩家在人形模式的模型 ── */
function humanRig() {
  const r = new Rig();
  r.add('pelvis', -1, [0, 1.02, 0]); r.add('spine', 'pelvis', [0, 1.22, 0]); r.add('chest', 'spine', [0, 1.45, 0]); r.add('neck', 'chest', [0, 1.62, 0]); r.add('head', 'neck', [0, 1.72, 0]);
  for (const sd of [-1, 1]) { const s = sd < 0 ? 'L' : 'R';
    r.add(s + 'arm', 'chest', [sd * .2, 1.55, 0]); r.add(s + 'fore', s + 'arm', [sd * .45, 1.52, 0]); r.add(s + 'hand', s + 'fore', [sd * .7, 1.5, 0]);
    r.add(s + 'thigh', 'pelvis', [sd * .1, 1.0, 0]); r.add(s + 'shin', s + 'thigh', [sd * .1, .55, .02]); r.add(s + 'foot', s + 'shin', [sd * .1, .08, 0]); }
  return r;
}
const HUMAN_RIG = humanRig();
function humanMesh(lod) {
  const cb = new CB(HUMAN_RIG), S = lod ? 6 : 12;
  const suit = () => [.2, 0, 0, 1];
  cb.sweep(['pelvis', 'spine', 'chest', 'neck', [0, 1.66, 0]], lod ? 6 : 14, S, t => { const w = t < .6 ? .16 + .05 * Math.sin(t / .6 * Math.PI) : .09; return [w * 1.25, w * .8]; }, { col: suit, aux: (t, a) => [10, t > .45 && t < .5 ? .8 : 0, 0, 0] });
  cb.sweep(['head', [0, 1.9, .01]], lod ? 4 : 10, S, t => { const r = .11 * Math.sin(Math.PI * (.12 + t * .85)) + .02; return [r * .9, r]; }, { col: () => [.9, 0, 0, 1], aux: () => [9, 0, 0, 0] });
  cb.rigid('head', g => g.lathe([[.0, 1.78], [.075, 1.79], [.09, 1.81], [.07, 1.83], [0, 1.835]], 10, { off: [0, 0, .07], col: () => [1, 1, 1, 1], aux: () => [12, 1, 0, 0] }));
  for (const s of ['L', 'R']) {
    cb.sweep([s + 'arm', s + 'fore', s + 'hand', [s === 'L' ? -.82 : .82, 1.49, 0]], lod ? 6 : 12, lod ? 5 : 8, t => { const r = .055 - t * .02; return [r, r]; }, { col: suit, aux: (t) => [t > .7 ? 9 : 10, t > .35 && t < .4 ? .6 : 0, 0, 0] });
    cb.sweep([s + 'thigh', s + 'shin', s + 'foot', [s === 'L' ? -.1 : .1, .03, .17]], lod ? 6 : 12, lod ? 5 : 8, t => { const r = t > .8 ? .05 : .085 - t * .035; return [r, r * (t > .8 ? .7 : 1)]; }, { col: suit, aux: (t) => [10, t > .45 && t < .5 ? .6 : 0, 0, 0] });
  }
  // 背包與探照燈
  cb.rigid('chest', g => { g.box([0, 1.38, -.15], [.13, .17, .07], [.4, 0, 0, 1]); g.lathe([[0, 0], [.03, 0], [.03, .06], [0, .06]], 8, { off: [.16, 1.5, .1], col: () => [1, 1, 1, 1], aux: () => [3, 1, 0, 0] }); });
  return cb.finish();
}
// 側向遮蔽 col.a（身體下方較暗）已在 col 中處理；以下為陸地物種
/* ── 異星六足馬（主要地面座騎）：修長頸部、強壯六足、流線身體與尾、頭部感應觸鬚、側腹青色發光紋 ── */
regSpecies({
  id: 'hexsteed', name: '異星六足馬', en: 'Hexsteed', cat: '地面草食生物', habitat: '巨木森林、林緣草地', size: 4.6, span: 0, loco: 'walk', ride: 'ground',
  desc: '修長的六足奔跑者，頸部高舉、尾巴平衡。性情溫順，可作為主要地面座騎。頭部兩條感應觸鬚能與騎乘者建立連結。',
  mv: { walk: 2.4, trot: 6, run: 13, sprint: 21, turn: 2.4, accel: 6, hip: 1.62, stride: 1.7 },
  pal: { pa: C3(0x3a4f6e), pb: C3(0x9ab0b8), pc: C3(0x2e8fa8), pg: [.1, .85, 1], gi: 1.6, ptype: 1, irid: .5, bump: 1 },
  rad: 1.1, eye: [0, .1, .25], mount: [0, 2.2, 0], ai: 'herd', gait: 'hex', pop: { n: 6, group: 6, habitat: 'forestEdge' },
  glb: 'direhorse', // 資產 direhorse 原始 Z 長 2.03 → 配合 size 4.6 的縮放係數 4.6/2.03
  build(lod) { return glbBuild('direhorse', 2.266); },
});
/* ── 六足草食獸 Tharel：低重心、背部發光骨板、成群遷徙 ── */
regSpecies({
  id: 'tharel', name: '六足草食獸', en: 'Tharel Herdgrazer', cat: '地面草食生物', habitat: '林緣草地、草原', size: 5.2, loco: 'walk', ride: 'ground',
  desc: '群居的六足草食獸，背上一排會發光的骨板用來溝通與警示。成群移動，在水邊飲水，遇到掠食者會一起奔逃。',
  mv: { walk: 1.8, trot: 4.5, run: 9, sprint: 13, turn: 1.6, accel: 4, hip: 1.25, stride: 1.4 },
  pal: { pa: C3(0x5a5466), pb: C3(0xa89a8c), pc: C3(0xb06ad8), pg: [.75, .35, 1], gi: 2.2, ptype: 2, irid: .2, bump: 1.4 },
  rad: 1.4, eye: [0, .2, .2], mount: [0, 1.84, 0], ai: 'herd', gait: 'hex', pop: { n: 14, group: 7, habitat: 'meadow' },
  glb: 'tharel', // 資產 tharel 原始 Z 長 2.05 → 配合 size 5.2 的縮放係數 5.2/2.05
  build(lod) { return glbBuild('tharel', 2.537); },
});
/* ── 森林獵獸 Sarnex：修長六足、可彎曲長尾、背脊刺、利爪，擅長伏擊 ── */
regSpecies({
  id: 'sarnex', name: '森林獵獸', en: 'Sarnex Stalker', cat: '地面掠食生物', habitat: '巨木森林', size: 4.2, loco: 'walk', ride: 'ground',
  desc: '六足的森林掠食者，身體修長柔韌，擅長潛伏後短距離爆發衝刺。會巡邏領地、追捕草食獸，飽食後休息一段時間。',
  mv: { walk: 2, trot: 5, run: 14, sprint: 24, turn: 3.2, accel: 9, hip: 1.25, stride: 1.6 },
  pal: { pa: C3(0x3c2f4a), pb: C3(0x8a7a8c), pc: C3(0x9a4ad8), pg: [.7, .3, 1], gi: 1.4, ptype: 3, irid: .4, bump: 1.2 },
  rad: 1.0, eye: [0, .1, .2], mount: [0, .65, 0], ai: 'predator', gait: 'hex', pop: { n: 4, group: 1, habitat: 'forest' },
  glb: 'sarnex', // 資產 sarnex 原始 Z 長 3.13 → 配合 size 4.2 的縮放係數 4.2/3.13
  build(lod) { return glbBuild('sarnex', 1.342); },
});
/* ── 晶背蟹：八足、兩螯、甲殼上長出會折射光的水晶 ── */
regSpecies({
  id: 'crab', name: '晶背蟹', en: 'Crystalback Crab', cat: '淺海生物', habitat: '海岸沙灘、潮間帶、礁岩', size: .9, loco: 'walk',
  desc: '甲殼上長著礦物水晶的蟹類，在沙灘與礁岩間覓食碎屑。受驚時橫向急逃，可以在淺水中行走。',
  mv: { walk: .6, trot: 1.4, run: 2.6, sprint: 3.4, turn: 3, accel: 6, hip: .32, stride: .35, amphib: 1 },
  pal: { pa: C3(0x7a5a8a), pb: C3(0xc8a0a0), pc: C3(0x8ad0ff), pg: [.5, .8, 1], gi: 1.5, ptype: 2, irid: .6, bump: 1 },
  rad: .5, eye: [0, .12, .2], ai: 'critter', gait: 'oct', pop: { n: 20, group: 5, habitat: 'beach' },
  build(lod) {
    const o = {
      front: [[0, .38], [.2, .4], [.38, .36], [.45, .3]], tail: [[0, .38], [-.2, .37], [-.32, .33]],
      legs: [0, 1, 2, 3].map(k => ({ z: .2 - k * .15, x: .28, hy: .34, upper: .3, lower: .34, foot: .05, pole: 1, splay: .25 })),
      profF: t => [mix(.38, .2, t), mix(.17, .1, t)], profT: t => [mix(.38, .1, t), mix(.17, .06, t)],
      shapeF: (t, a) => 1 + .15 * Math.cos(a) * Math.cos(a), legR: t => t < .3 ? .035 : .022,
    };
    const R = leggedRig(o); const cb = leggedMesh(R, o, lod);
    cb.rigid('pelvis', g => {
      g.blob(lod ? 1 : 2, q => ({ p: [q[0] * .42, .4 + Math.max(q[1], -.2) * .17, q[2] * .36], col: [0, 0, 0, 1], aux: [10, 0, q[0], 0] }));
      const r = mulberry(5); for (let k = 0; k < (lod ? 4 : 10); k++) { const a = r() * TAU, d = r() * .25, p = [Math.cos(a) * d, .52, Math.sin(a) * d], q = qFromY(norm([Math.cos(a) * .4, 1, Math.sin(a) * .4])), b = g.n; g.lathe([[.04, 0], [.04, .1 + r() * .12], [0, .2 + r() * .12]], 6, { col: () => [0, 0, 0, 1], aux: () => [3, .7, 0, 0] }); g.xform(b, p, q); }
      for (const sd of [-1, 1]) { g.tube([[sd * .3, .38, .25], [sd * .38, .45, .45], [sd * .2, .42, .62]], [.05, .05, .035], 6, { col: () => [0, 0, 0, 1], aux: () => [10, 0, 0, 0] }); g.blob(1, q => ({ p: [sd * .2 + q[0] * .09, .42 + q[1] * .06, .7 + q[2] * .13], col: [0, 0, 0, 1], aux: [10, 0, 0, 0] })); g.tube([[sd * .07, .45, .36], [sd * .09, .56, .4]], [.015, .012], 4, { col: () => [0, 0, 0, 1], aux: () => [13, 0, 0, 0] }); g.blob(1, q => ({ p: [sd * .09 + q[0] * .025, .57 + q[1] * .025, .4 + q[2] * .025], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] })); }
    });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 河岸兩棲獸：鰓狀羽飾、腳蹼、長尾，陸地與水中皆可活動 ── */
regSpecies({
  id: 'amphib', name: '河岸兩棲獸', en: 'Rivermire Amphibian', cat: '兩棲生物', habitat: '河岸、湖邊、淺海', size: 1.4, loco: 'walk',
  desc: '有羽狀外鰓與腳蹼的兩棲動物，在河岸與淺水之間活動。在水中以長尾擺動推進，上岸後四足爬行。',
  mv: { walk: .7, trot: 1.6, run: 3, sprint: 4, turn: 2.6, accel: 5, hip: .3, stride: .4, amphib: 1, swim: 2.5 },
  pal: { pa: C3(0x3d7a7a), pb: C3(0xd0c890), pc: C3(0xff7ad8), pg: [.2, .9, 1], gi: 1.4, ptype: 2, irid: .7, bump: .8 },
  rad: .5, eye: [0, .1, .1], ai: 'amphib', gait: 'quad', pop: { n: 10, group: 3, habitat: 'shore' },
  glb: 'amphi', // 資產 amphi 原始 Z 長 2.14 → 配合 size 1.4 的縮放係數 1.4/2.14
  build(lod) { return glbBuild('amphi', 0.654); },
});
/* ── 長頸森林巨獸 Veyrath：修長頸部、厚重身體、發光背鰭，以樹冠葉片為食 ── */
regSpecies({
  id: 'veyrath', name: '長頸森林巨獸', en: 'Veyrath', cat: '地面草食生物', habitat: '巨木森林', size: 14, loco: 'walk',
  desc: '修長頸部的六足巨型草食獸，伸長頸部取食樹冠高處的葉片。背上有一列發光鰭，行走時身體具有明顯重量感。',
  mv: { walk: 1.2, trot: 3, run: 6, sprint: 8, turn: 1, accel: 3, hip: 3.5, stride: 1.8 },
  pal: { pa: C3(0x3a5a3e), pb: C3(0xa8b89a), pc: C3(0x6ad8a0), pg: [.4, .9, .6], gi: 1.6, ptype: 1, irid: .2, bump: 1.2 },
  rad: 3.5, ai: 'herd', pop: { n: 6, group: 4, habitat: 'forest' },
  glb: 'veyrath', // 資產 veyrath 原始 Z 長 2.48 → 配合 size 14 的縮放係數 14/2.48
  build(lod) { return glbBuild('veyrath', 5.645); },
});
/* ── 重甲犀獸 Korun：多層甲殼、巨大犄角、粗壯四肢，行走緩慢且有重量感 ── */
regSpecies({
  id: 'korun', name: '重甲犀獸', en: 'Korun', cat: '地面草食生物', habitat: '林緣草地', size: 5.5, loco: 'walk',
  desc: '四足的重裝甲草食獸，背上多層甲殼與一對巨大犄角。行走緩慢沉重，受威脅時會低頭以角衝撞。',
  mv: { walk: .9, trot: 2, run: 3.5, sprint: 4.5, turn: .8, accel: 2.5, hip: 1.4, stride: .9 },
  pal: { pa: C3(0x5a5248), pb: C3(0x9a9086), pc: C3(0x8ab8d0), pg: [.5, .8, 1], gi: 1.2, ptype: 2, irid: .15, bump: 1.8 },
  rad: 1.7, ai: 'herd', pop: { n: 5, group: 2, habitat: 'forestEdge' },
  glb: 'korun', // 資產 korun 原始 Z 長 1.91 → 配合 size 5.5 的縮放係數 5.5/1.91
  build(lod) { return glbBuild('korun', 2.880); },
});
/* ── 發光角鹿 Neravi：分枝狀發光長角、修長腿部，成群奔跑及跳躍 ── */
regSpecies({
  id: 'neravi', name: '發光角鹿', en: 'Neravi', cat: '地面草食生物', habitat: '林緣草地、草原', size: 2.2, loco: 'walk',
  desc: '修長腿部的四足草食獸，頭上有一對會發光的分枝長角。成群在草原奔跑跳躍，受驚時整群一起逃散。',
  mv: { walk: 2, trot: 5, run: 11, sprint: 16, turn: 3, accel: 8, hip: .6, stride: .8 },
  pal: { pa: C3(0x6a5038), pb: C3(0xc8b090), pc: C3(0xffd060), pg: [1, .8, .3], gi: 2, ptype: 2, irid: .2, bump: .8 },
  rad: .55, ai: 'herd', pop: { n: 10, group: 5, habitat: 'meadow' },
  glb: 'neravi', // 資產 neravi 原始 Z 長 1.44 → 配合 size 2.2 的縮放係數 2.2/1.44
  build(lod) { return glbBuild('neravi', 1.528); },
});
/* ── 掘地獸 Urrik：小型甲背生物、敏感觸鬚及強壯前爪，於地面挖掘 ── */
regSpecies({
  id: 'urrik', name: '掘地獸', en: 'Urrik', cat: '地面草食生物', habitat: '林緣草地、草原', size: .6, loco: 'walk',
  desc: '小型的甲背挖掘生物，四肢粗短，前爪強壯適合挖土覓食，頭部有敏感的觸鬚。受驚時迅速鑽入地洞。',
  mv: { walk: .5, trot: 1.1, run: 2, sprint: 2.8, turn: 4, accel: 6, hip: .15, stride: .2 },
  pal: { pa: C3(0x5a4a38), pb: C3(0xa89878), pc: C3(0xd0a860), pg: [.9, .7, .3], gi: 1, ptype: 2, irid: .1, bump: 1.4 },
  rad: .18, ai: 'critter', pop: { n: 12, group: 2, habitat: 'forestEdge' },
  glb: 'urrik', // 資產 urrik 原始 Z 長 1.57 → 配合 size .6 的縮放係數 .6/1.57
  build(lod) { return glbBuild('urrik', 0.382); },
});
/* ── 巨型森林泰坦：極巨型草食巨獸，行走時具有明顯重量感 ── */
regSpecies({
  id: 'titan', name: '巨型森林泰坦', en: 'Forest Titan', cat: '地面草食生物', habitat: '巨木森林', size: 30, loco: 'walk',
  desc: '森林中最巨大的草食生物，六足厚重，每一步都讓地面震動。性情溫和，整片森林的植被生態都圍繞牠運作。',
  mv: { walk: .8, trot: 1.8, run: 3.5, sprint: 4.5, turn: .4, accel: 1.5, hip: 7, stride: 3.2 },
  pal: { pa: C3(0x3a4a30), pb: C3(0x8a9870), pc: C3(0x50a070), pg: [.3, .9, .4], gi: 1.1, ptype: 1, irid: .1, bump: 2 },
  rad: 9, ai: 'herd', pop: { n: 2, group: 1, habitat: 'forest' }, lod: { d1: 900, cull: 4000 },
  glb: 'titan', // 資產 titan 原始 Z 長 2.83 → 配合 size 30 的縮放係數 30/2.83
  build(lod) { return glbBuild('titan', 10.601); },
});
/* ── 脊帆奔跑獸 Sailback：背部橙紅色半透明扇形構造，擅長高速奔跑 ── */
regSpecies({
  id: 'sailback', name: '脊帆奔跑獸', en: 'Sailback Runner', cat: '地面草食生物', habitat: '林緣草地、草原', size: 3.2, loco: 'walk',
  desc: '背上有一片橙紅色半透明扇形帆狀構造的四足草食獸，擅長高速奔跑，帆面在陽光下會透光發亮。',
  mv: { walk: 2.2, trot: 6, run: 14, sprint: 20, turn: 2.8, accel: 9, hip: .85, stride: 1.1 },
  pal: { pa: C3(0x8a4a30), pb: C3(0xd8b090), pc: C3(0xff7a40), pg: [1, .4, .2], gi: 1.6, ptype: 2, irid: .3, bump: 1 },
  rad: .8, ai: 'herd', pop: { n: 8, group: 4, habitat: 'meadow' },
  glb: 'sailback', // 資產 sailback 原始 Z 長 1.54 → 配合 size 3.2 的縮放係數 3.2/1.54
  build(lod) { return glbBuild('sailback', 2.078); },
});
/* ── 樹冠攀爬獸 Crawler：多足結構，能攀爬樹幹及在樹冠間跳躍 ── */
regSpecies({
  id: 'crawler', name: '樹冠攀爬獸', en: 'Canopy Crawler', cat: '地面草食生物', habitat: '巨木森林', size: 1.8, loco: 'walk',
  desc: '六足的樹冠生物，擅長攀爬粗大樹幹並在樹冠間跳躍移動，性情機警，在地面與低矮樹冠之間覓食。',
  mv: { walk: 1.3, trot: 3, run: 6, sprint: 9, turn: 3.5, accel: 7, hip: .45, stride: .55 },
  pal: { pa: C3(0x3a5a3a), pb: C3(0x8ab890), pc: C3(0xc8ff80), pg: [.5, 1, .3], gi: 1.3, ptype: 3, irid: .4, bump: 1 },
  rad: .55, ai: 'critter', pop: { n: 8, group: 2, habitat: 'forest' },
  glb: 'crawler', // 資產 crawler 原始 Z 長 1.56 → 配合 size 1.8 的縮放係數 1.8/1.56
  build(lod) { return glbBuild('crawler', 1.154); },
});
/* ── 多足森林獵蟲：細長多節肢體、感應觸鬚、鮮豔警戒色 ── */
regSpecies({
  id: 'forestbug', name: '多足森林獵蟲', en: 'Forest Hunter Bug', cat: '昆蟲及微型生物', habitat: '巨木森林', size: .45, loco: 'walk',
  desc: '細長多節肢體的六足小型獵食昆蟲，體表有鮮豔的警戒色，靠敏感的觸鬚偵測獵物與威脅。',
  mv: { walk: .9, trot: 2, run: 4, sprint: 6, turn: 5, accel: 9, hip: .1, stride: .14 },
  pal: { pa: C3(0x4a1a2a), pb: C3(0xd8a020), pc: C3(0xff3a30), pg: [1, .2, .1], gi: 1.4, ptype: 2, irid: .3, bump: 1.2 },
  rad: .14, ai: 'insect', pop: { n: 10, group: 3, habitat: 'forest' },
  glb: 'beetle', // 資產 beetle 原始 Z 長 1.19 → 配合 size .45 的縮放係數 .45/1.19
  build(lod) { return glbBuild('beetle', 0.378); },
});
/* ── 礁岩巨獸 Reefstrider：六足、多層甲殼，可在海床步行 ── */
regSpecies({
  id: 'reefstrider', name: '礁岩巨獸', en: 'Reefstrider', cat: '淺海生物', habitat: '珊瑚礁、淺海海床', size: 16, loco: 'walk',
  desc: '六足的大型甲殼生物，披覆多層岩化甲殼，緩慢在海床與礁岩間步行覓食，可在陸地淺灘與水下皆活動。',
  mv: { walk: 1, trot: 2.2, run: 3.8, sprint: 5, turn: .7, accel: 2, hip: 3.8, stride: 1.9, amphib: 1 },
  pal: { pa: C3(0x3a4a48), pb: C3(0x8a9a90), pc: C3(0x50d0a0), pg: [.3, 1, .7], gi: 1.3, ptype: 2, irid: .4, bump: 1.8 },
  rad: 4, ai: 'critter', pop: { n: 3, group: 1, habitat: 'reef' },
  glb: 'reefstrider', // 資產 reefstrider 原始 Z 長 1.50 → 配合 size 16 的縮放係數 16/1.50
  build(lod) { return glbBuild('reefstrider', 10.667); },
});
/* ── 珊瑚巨龜 Coralbastion：背部長滿珊瑚及共生植物，形成移動生態圈 ── */
regSpecies({
  id: 'coralbastion', name: '珊瑚巨龜', en: 'Coralbastion', cat: '遠洋生物', habitat: '外海、珊瑚礁外緣', size: 48, loco: 'walk',
  desc: '背上長滿珊瑚與共生植物的巨型生物，本身就是一座移動的小型生態圈，緩慢在海床行走，偶爾上岸曬太陽。',
  mv: { walk: .6, trot: 1.2, run: 2, sprint: 2.6, turn: .3, accel: 1, hip: 9, stride: 3.4, amphib: 1 },
  pal: { pa: C3(0x3a5048), pb: C3(0xd89a7a), pc: C3(0xff8a60), pg: [1, .5, .3], gi: 1.2, ptype: 2, irid: .3, bump: 2 },
  rad: 12, ai: 'herd', pop: { n: 2, group: 1, habitat: 'ocean' }, lod: { d1: 1200, cull: 6000 },
  glb: 'coralbastion', // 資產 coralbastion 原始 Z 長 1.55 → 配合 size 48 的縮放係數 48/1.55
  build(lod) { return glbBuild('coralbastion', 30.968); },
});
/* ── 水晶背甲蟹：八足、兩螯，甲殼上長有水晶狀突起 ── */
regSpecies({
  id: 'crystalcrab2', name: '水晶背甲蟹（大型）', en: 'Crystalback Reef Crab', cat: '淺海生物', habitat: '海岸沙灘、潮間帶、礁岩', size: .9, loco: 'walk',
  desc: '甲殼上帶有虹彩水晶狀突起的蟹類，比晶背蟹稍大，在沙灘與礁岩間覓食碎屑，受驚時橫向急逃。',
  mv: { walk: .6, trot: 1.4, run: 2.6, sprint: 3.4, turn: 3, accel: 6, hip: .32, stride: .35, amphib: 1 },
  pal: { pa: C3(0x6a4a9a), pb: C3(0xb8c8ff), pc: C3(0x8ad0ff), pg: [.5, .8, 1], gi: 1.8, ptype: 2, irid: .8, bump: 1 },
  rad: .45, ai: 'critter', pop: { n: 10, group: 3, habitat: 'beach' },
  glb: 'crystalcrab', // 資產 crystalcrab 原始 Z 長 1.26 → 配合 size .9 的縮放係數 .9/1.26
  build(lod) { return glbBuild('crystalcrab', 0.714); },
});
/* ── 三足熱泉獸 Ventcrab：深海熱泉附近活動的甲殼生物 ── */
regSpecies({
  id: 'ventcrab', name: '熱泉甲殼獸', en: 'Ventcrab', cat: '深海生物', habitat: '深海熱泉', size: 1.3, loco: 'walk',
  desc: '八足的深海甲殼生物，常在熱泉管狀群落附近活動，靠熱泉周圍的化學合成生物為食，甲殼帶有暗紅色澤。',
  mv: { walk: .5, trot: 1.2, run: 2.2, sprint: 3, turn: 2.5, accel: 5, hip: .45, stride: .5, amphib: 1 },
  pal: { pa: C3(0x5a1a1a), pb: C3(0x9a4a30), pc: C3(0xff6a30), pg: [1, .3, .1], gi: 1.6, ptype: 2, irid: .2, bump: 1.6 },
  rad: .45, ai: 'critter', pop: { n: 6, group: 2, habitat: 'reefDeep' },
  glb: 'ventcrab', // 資產 ventcrab 原始 Z 長 1.25 → 配合 size 1.3 的縮放係數 1.3/1.25
  build(lod) { return glbBuild('ventcrab', 1.040); },
});
