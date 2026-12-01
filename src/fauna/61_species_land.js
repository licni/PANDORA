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
  rad: 1.1, eye: [0, .1, .25], mount: [0, .55, .15], ai: 'herd', gait: 'hex', pop: { n: 18, group: 6, habitat: 'forestEdge' },
  build(lod) {
    const o = {
      front: [[0, 1.75], [.7, 1.82], [1.35, 1.9], [1.75, 2.35], [2.0, 2.9], [2.2, 3.15], [2.65, 3.05], [2.95, 2.9]],
      tail: [[0, 1.75], [-.6, 1.72], [-1.2, 1.55], [-1.8, 1.35], [-2.3, 1.1], [-2.7, .9]],
      legs: [{ z: 1.2, x: .28, hy: 1.62, upper: .78, lower: .8, foot: .22, pole: -1, splay: .08 }, { z: .45, x: .3, hy: 1.58, upper: .75, lower: .78, foot: .22, pole: 1, splay: .1 }, { z: -.35, x: .3, hy: 1.6, upper: .8, lower: .8, foot: .24, pole: 1, splay: .08 }],
      profF: t => { const neck = sstep(.35, .5, t), head = sstep(.82, .9, t); let w = mix(.42, .13, neck); w = mix(w, .14, head); if (t > .93) w *= 1 - (t - .93) * 10; const h = w * (t < .4 ? 1.25 : 1.05); return [Math.max(w, .02), Math.max(h, .02)]; },
      profT: t => { const w = .42 * (1 - t) + .03; return [w, w * 1.15]; },
      shapeF: (t, a) => 1 + .06 * Math.cos(a * 2) * (t < .4 ? 1 : 0),
      glowF: (t, a) => t < .45 && Math.abs(Math.cos(a)) < .25 ? 1 : 0, glowT: (t, a) => Math.abs(Math.cos(a)) < .2 ? .8 : 0,
      legR: (t, p) => (t < .1 ? .16 : t < .45 ? .1 - t * .06 : t < .8 ? .065 : .07),
    };
    const R = leggedRig(o); const cb = leggedMesh(R, o, lod);
    // 頭部：觸鬚與耳鰭、眼睛
    const head = R.fr[R.fr.length - 1];
    cb.rigid(head, g => {
      for (const sd of [-1, 1]) {
        g.tube([[sd * .06, 3.2, 2.35], [sd * .15, 3.35, 2.1], [sd * .2, 3.25, 1.8], [sd * .12, 2.95, 1.55]], [.025, .02, .015, .01], 5, { col: () => [.3, 0, 0, 1], aux: (t) => [14, t > .6 ? 1 : .3, 0, 0] });
        g.blob(1, q => ({ p: [sd * .11 + q[0] * .035, 3.12 + q[1] * .035, 2.62 + q[2] * .035], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] }));
        g.sheet(4, 3, (u, v) => ({ p: [sd * (.07 + v * .18), 3.2 + u * .15 + v * .08, 2.4 - u * .3], col: [0, 0, 0, 1], aux: [14, .5, v, u] }));
      }
    });
    // 背上的短鬃脊
    R.fr.slice(1, 4).forEach((b, i) => cb.rigid(b, g => { const p = R.rig.b[R.rig.i(b)].pos; g.sheet(3, 2, (u, v) => ({ p: [0, p[1] + .25 + v * .22 * (1 - u * .5), p[2] - .3 + u * .6], col: [0, 0, 0, 1], aux: [14, .6, u, v] })); }));
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 六足草食獸 Tharel：低重心、背部發光骨板、成群遷徙 ── */
regSpecies({
  id: 'tharel', name: '六足草食獸', en: 'Tharel Herdgrazer', cat: '地面草食生物', habitat: '林緣草地、草原', size: 5.2, loco: 'walk', ride: 'ground',
  desc: '群居的六足草食獸，背上一排會發光的骨板用來溝通與警示。成群移動，在水邊飲水，遇到掠食者會一起奔逃。',
  mv: { walk: 1.8, trot: 4.5, run: 9, sprint: 13, turn: 1.6, accel: 4, hip: 1.25, stride: 1.4 },
  pal: { pa: C3(0x5a5466), pb: C3(0xa89a8c), pc: C3(0xb06ad8), pg: [.75, .35, 1], gi: 2.2, ptype: 2, irid: .2, bump: 1.4 },
  rad: 1.4, eye: [0, .2, .2], mount: [0, .75, -.1], ai: 'herd', gait: 'hex', pop: { n: 40, group: 8, habitat: 'meadow' },
  build(lod) {
    const o = {
      front: [[0, 1.5], [.8, 1.6], [1.6, 1.55], [2.1, 1.35], [2.5, 1.15], [2.85, .95], [3.1, .85]],
      tail: [[0, 1.5], [-.7, 1.4], [-1.3, 1.15], [-1.8, .9], [-2.2, .7]],
      legs: [{ z: 1.6, x: .45, hy: 1.2, upper: .62, lower: .62, foot: .25, pole: -1, splay: .2 }, { z: .7, x: .5, hy: 1.2, upper: .6, lower: .62, foot: .25, pole: 1, splay: .22 }, { z: -.25, x: .48, hy: 1.25, upper: .64, lower: .64, foot: .26, pole: 1, splay: .2 }],
      profF: t => { let w = t < .55 ? .62 + .1 * Math.sin(t / .55 * Math.PI) : mix(.4, .18, sstep(.55, .85, t)); if (t > .9) w *= 1 - (t - .9) * 8; return [Math.max(w, .03), Math.max(w * .9, .03)]; },
      profT: t => { const w = .58 * (1 - t) + .04; return [w, w]; },
      shapeF: (t, a) => 1 + .08 * Math.max(0, Math.cos(a)) * (t < .55 ? 1 : 0),
      glowF: (t, a) => 0, legR: (t) => (t < .1 ? .2 : t < .45 ? .14 : t < .8 ? .09 : .1),
    };
    const R = leggedRig(o); const cb = leggedMesh(R, o, lod);
    // 背部骨板（發光）
    const plates = [...R.tl.slice(1, 3).reverse(), 'pelvis', ...R.fr.slice(1, 4)];
    plates.forEach((b, i) => cb.rigid(b, g => { const p = R.rig.b[R.rig.i(b)].pos, h = .35 + .25 * Math.sin((i + .5) / plates.length * Math.PI);
      for (const sd of [-1, 1]) g.sheet(4, 3, (u, v) => ({ p: [sd * (.06 + v * .12), p[1] + .5 + v * h, p[2] - .25 + u * .5 - v * .15], col: [.0, 0, 0, 1], aux: [14, .5 + .5 * v, u, v] })); }));
    const head = R.fr[R.fr.length - 1];
    cb.rigid(head, g => { for (const sd of [-1, 1]) { g.blob(1, q => ({ p: [sd * .16 + q[0] * .045, 1.05 + q[1] * .045, 2.75 + q[2] * .045], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] })); g.tube([[sd * .12, 1.15, 2.6], [sd * .3, 1.35, 2.4], [sd * .38, 1.5, 2.1]], [.05, .04, .02], 5, { col: () => [1, 0, 0, 1], aux: () => [13, 0, 0, 0] }); } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 森林獵獸 Sarnex：修長六足、可彎曲長尾、背脊刺、利爪，擅長伏擊 ── */
regSpecies({
  id: 'sarnex', name: '森林獵獸', en: 'Sarnex Stalker', cat: '地面掠食生物', habitat: '巨木森林', size: 4.2, loco: 'walk', ride: 'ground',
  desc: '六足的森林掠食者，身體修長柔韌，擅長潛伏後短距離爆發衝刺。會巡邏領地、追捕草食獸，飽食後休息一段時間。',
  mv: { walk: 2, trot: 5, run: 14, sprint: 24, turn: 3.2, accel: 9, hip: 1.25, stride: 1.6 },
  pal: { pa: C3(0x3c2f4a), pb: C3(0x8a7a8c), pc: C3(0x9a4ad8), pg: [.7, .3, 1], gi: 1.4, ptype: 3, irid: .4, bump: 1.2 },
  rad: 1.0, eye: [0, .1, .2], mount: [0, .5, 0], ai: 'predator', gait: 'hex', pop: { n: 10, group: 1, habitat: 'forest' },
  build(lod) {
    const o = {
      front: [[0, 1.3], [.6, 1.35], [1.2, 1.3], [1.6, 1.38], [1.95, 1.4], [2.35, 1.3]],
      tail: [[0, 1.3], [-.6, 1.28], [-1.2, 1.2], [-1.8, 1.15], [-2.4, 1.2], [-3.0, 1.35], [-3.5, 1.5]],
      legs: [{ z: 1.15, x: .3, hy: 1.12, upper: .62, lower: .62, foot: .3, pole: -1, splay: .2 }, { z: .45, x: .32, hy: 1.12, upper: .6, lower: .6, foot: .28, pole: 1, splay: .25 }, { z: -.3, x: .3, hy: 1.16, upper: .66, lower: .64, foot: .3, pole: 1, splay: .22 }],
      profF: t => { let w = t < .6 ? .34 + .06 * Math.sin(t / .6 * Math.PI) : mix(.24, .16, sstep(.6, .8, t)); if (t > .85) w *= 1 - (t - .85) * 6; return [Math.max(w, .02), Math.max(w * 1.05, .02)]; },
      profT: t => { const w = .3 * (1 - t) + .025; return [w, w]; },
      glowT: (t, a) => (Math.cos(a) > .85 && (t * 10 % 1) < .4) ? 1 : 0, legR: (t) => (t < .1 ? .14 : t < .45 ? .1 : t < .8 ? .06 : .07),
    };
    const R = leggedRig(o); const cb = leggedMesh(R, o, lod);
    const spines = [...R.fr.slice(0, 4)]; spines.forEach((b, i) => cb.rigid(b, g => { const p = R.rig.b[R.rig.i(b)].pos; for (let k = 0; k < 3; k++) g.tube([[0, p[1] + .25, p[2] - .2 + k * .2], [0, p[1] + .55 - k * .05, p[2] - .35 + k * .2]], [.04, .005], 4, { col: () => [0, 0, 0, 1], aux: () => [13, .3, 0, 0] }); }));
    const head = R.fr[R.fr.length - 1];
    cb.rigid(head, g => { for (const sd of [-1, 1]) { g.blob(1, q => ({ p: [sd * .14 + q[0] * .04, 1.5 + q[1] * .03, 2.3 + q[2] * .04], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] })); for (let k = 0; k < 4; k++) g.tube([[sd * .1, 1.25, 2.55 - k * .07], [sd * .1, 1.15, 2.57 - k * .07]], [.012, .002], 3, { col: () => [1, 0, 0, 1], aux: () => [13, 0, 0, 0] }); g.tube([[sd * .1, 1.55, 2.0], [sd * .3, 1.75, 1.6], [sd * .35, 1.7, 1.2]], [.03, .02, .004], 4, { col: () => [0, 0, 0, 1], aux: () => [13, .5, 0, 0] }); } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 晶背蟹：八足、兩螯、甲殼上長出會折射光的水晶 ── */
regSpecies({
  id: 'crab', name: '晶背蟹', en: 'Crystalback Crab', cat: '淺海生物', habitat: '海岸沙灘、潮間帶、礁岩', size: .9, loco: 'walk',
  desc: '甲殼上長著礦物水晶的蟹類，在沙灘與礁岩間覓食碎屑。受驚時橫向急逃，可以在淺水中行走。',
  mv: { walk: .6, trot: 1.4, run: 2.6, sprint: 3.4, turn: 3, accel: 6, hip: .32, stride: .35, amphib: 1 },
  pal: { pa: C3(0x7a5a8a), pb: C3(0xc8a0a0), pc: C3(0x8ad0ff), pg: [.5, .8, 1], gi: 1.5, ptype: 2, irid: .6, bump: 1 },
  rad: .5, eye: [0, .12, .2], ai: 'critter', gait: 'oct', pop: { n: 40, group: 6, habitat: 'beach' },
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
  rad: .5, eye: [0, .1, .1], ai: 'amphib', gait: 'quad', pop: { n: 24, group: 4, habitat: 'shore' },
  build(lod) {
    const o = {
      front: [[0, .32], [.25, .34], [.45, .33], [.6, .32], [.72, .28]], tail: [[0, .32], [-.25, .3], [-.5, .27], [-.75, .24], [-1.0, .22]],
      legs: [{ z: .38, x: .14, hy: .27, upper: .15, lower: .15, foot: .09, pole: -1, splay: .14 }, { z: -.05, x: .14, hy: .27, upper: .16, lower: .15, foot: .1, pole: 1, splay: .14 }],
      profF: t => { let w = t < .6 ? .14 + .03 * Math.sin(t / .6 * Math.PI) : mix(.13, .1, t); if (t > .9) w *= 1 - (t - .9) * 7; return [Math.max(w * 1.15, .01), Math.max(w * .8, .01)]; },
      profT: t => { const w = .12 * (1 - t) + .01; return [w * .6, w * 1.4]; }, glowT: (t, a) => Math.abs(Math.cos(a)) > .9 ? 1 : 0,
      legR: t => t < .2 ? .045 : .03,
    };
    const R = leggedRig(o); const cb = leggedMesh(R, o, lod);
    const head = R.fr[R.fr.length - 1];
    cb.rigid(head, g => { for (const sd of [-1, 1]) { g.blob(1, q => ({ p: [sd * .09 + q[0] * .035, .4 + q[1] * .035, .62 + q[2] * .035], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] })); for (let k = 0; k < 3; k++) g.sheet(3, 2, (u, v) => ({ p: [sd * (.12 + u * .16), .36 + k * .05 + u * .06, .5 - k * .03 - u * .05 + v * .05], col: [0, 0, 0, 1], aux: [14, .8, u, v] })); } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 發光角鹿 Neravi：修長四肢、高舉的頸、分枝狀發光長角，背脊一列螢光點，成群在草原奔跑 ── */
regSpecies({
  id: 'neravi', name: '發光角鹿', en: 'Neravi', cat: '地面草食生物', habitat: '林緣草地、草原', size: 2.4, loco: 'walk',
  desc: '輕盈的四足草食獸，頭上一對分枝狀長角會隨心跳發出青藍色光。成群在草原與林緣吃草，受驚時整群跳躍奔逃，夜裡遠遠就能看到一片移動的光角。',
  mv: { walk: 1.6, trot: 4.2, run: 10, sprint: 15, turn: 2.8, accel: 7, hip: 1.18, stride: 1.15 },
  pal: { pa: C3(0x5e4e78), pb: C3(0xd8ccc0), pc: C3(0x4ad0ff), pg: [.3, .85, 1], gi: 1.4, ptype: 2, irid: .35, bump: .8 },
  rad: .55, eye: [0, .1, .15], ai: 'herd', gait: 'quad', pop: { n: 24, group: 6, habitat: 'meadow' },
  build(lod) {
    const o = {
      front: [[0, 1.3], [.45, 1.36], [.85, 1.4], [1.05, 1.62], [1.2, 1.92], [1.32, 2.12], [1.55, 2.16], [1.78, 2.06]],
      tail: [[0, 1.3], [-.35, 1.32], [-.6, 1.22], [-.75, 1.08]],
      legs: [{ z: .78, x: .17, hy: 1.2, upper: .6, lower: .6, foot: .1, pole: -1, splay: .03 }, { z: -.12, x: .17, hy: 1.22, upper: .62, lower: .62, foot: .1, pole: 1, splay: .03 }],
      profF: t => { const neck = sstep(.33, .45, t), head = sstep(.78, .86, t); let w = mix(.27 + .03 * Math.sin(Math.min(t / .33, 1) * Math.PI), .085, neck); w = mix(w, .1, head); if (t > .92) w *= 1 - (t - .92) * 9; return [Math.max(w * .9, .015), Math.max(w * 1.15, .015)]; },
      profT: t => { const w = .2 * (1 - t) + .02; return [w * .8, w]; },
      glowF: (t, a) => t < .42 && Math.cos(a) > .55 && Math.sin(t * 70) > .5 ? 1 : 0,
      legR: t => (t < .1 ? .1 : t < .45 ? .065 - t * .03 : t < .85 ? .035 : .04),
    };
    const R = leggedRig(o); const cb = leggedMesh(R, o, lod);
    const head = R.fr[R.fr.length - 1];
    cb.rigid(head, g => {
      for (const sd of [-1, 1]) {
        g.blob(1, q => ({ p: [sd * .085 + q[0] * .03, 2.2 + q[1] * .03, 1.7 + q[2] * .03], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] }));
        g.sheet(3, 2, (u, v) => ({ p: [sd * (.07 + u * .16), 2.24 + u * .08 + v * .05, 1.52 - u * .1 + v * .04], col: [0, 0, 0, 1], aux: [14, .4, u, v] }));
        // 分枝狀發光長角：主幹向後上方彎，沿途長出向前的分叉
        const beam = [[sd * .05, 2.25, 1.56], [sd * .15, 2.48, 1.47], [sd * .25, 2.72, 1.39], [sd * .3, 2.95, 1.3], [sd * .27, 3.16, 1.22]];
        g.tube(beam, [.034, .028, .022, .015, .006], lod ? 4 : 6, { col: () => [0, 0, 0, 1], aux: () => [3, 1, 0, 0] });
        for (let k = 1; k < 4; k++) { const b = beam[k], L = .26 - k * .04; g.tube([b, [b[0] + sd * .05, b[1] + L * .7, b[2] + L * .65], [b[0] + sd * .07, b[1] + L * 1.05, b[2] + L * .7]], [.016, .009, .003], lod ? 3 : 5, { col: () => [0, 0, 0, 1], aux: () => [3, 1, 0, 0] }); }
      }
    });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 重甲犀獸 Korun：一片片重疊的背甲、鼻端巨角與額上短角，粗壯四肢，甲殼縫隙透出琥珀微光 ── */
regSpecies({
  id: 'korun', name: '重甲犀獸', en: 'Korun Plateback', cat: '地面草食生物', habitat: '林緣草地、草原', size: 5.6, loco: 'walk',
  desc: '全身覆蓋多層重疊甲殼的重型草食獸，鼻端一根巨大犄角、額上兩支短角。步伐緩慢沉重，遇到威脅時低頭以角衝撞。甲殼縫隙在入夜後透出琥珀色微光。',
  mv: { walk: 1.1, trot: 2.6, run: 5.5, sprint: 8, turn: 1.0, accel: 2.4, hip: 1.32, stride: 1.05 },
  pal: { pa: C3(0x4c4a56), pb: C3(0x9a9080), pc: C3(0xc89058), pg: [1, .62, .25], gi: 1.5, ptype: 1, irid: .15, bump: 1.8 },
  rad: 1.6, eye: [0, .1, .2], ai: 'herd', gait: 'quad', pop: { n: 10, group: 3, habitat: 'meadow' },
  build(lod) {
    const o = {
      front: [[0, 1.75], [.8, 1.85], [1.5, 1.8], [2.0, 1.6], [2.35, 1.4], [2.7, 1.25], [2.95, 1.2]],
      tail: [[0, 1.75], [-.7, 1.68], [-1.3, 1.45], [-1.75, 1.2], [-2.05, 1.0]],
      legs: [{ z: 1.35, x: .5, hy: 1.35, upper: .66, lower: .62, foot: .3, pole: -1, splay: .14 }, { z: -.45, x: .52, hy: 1.4, upper: .7, lower: .64, foot: .3, pole: 1, splay: .14 }],
      profF: t => { let w = t < .5 ? .86 + .08 * Math.sin(t / .5 * Math.PI) : mix(.62, .36, sstep(.5, .85, t)); if (t > .9) w *= 1 - (t - .9) * 7; return [Math.max(w, .04), Math.max(w * .92, .04)]; },
      profT: t => { const w = .72 * (1 - t) + .05; return [w, w * .9]; },
      shapeF: (t, a) => 1 + .06 * Math.max(0, Math.cos(a)),
      legR: t => (t < .1 ? .3 : t < .45 ? .22 : t < .85 ? .17 : .19),
    };
    const R = leggedRig(o); const cb = leggedMesh(R, o, lod);
    // 背甲：沿脊椎由尾到肩一片片弧形甲殼（前後重疊），後緣有一道發光縫
    const bones = [...R.tl.slice(1).reverse(), 'pelvis', ...R.fr.slice(1, 4)];
    bones.forEach((b, i) => cb.rigid(b, g => {
      const p = R.rig.b[R.rig.i(b)].pos, z = p[2];
      const w = z >= 0 ? o.profF(Math.min(z / 2.95, 1))[0] : o.profT(Math.min(-z / 2.05, 1))[0], r = w * 1.12 + .04, L = .5 + w * .35;
      g.sheet(lod ? 5 : 10, lod ? 2 : 3, (u, v) => { const ph = mix(.08, .92, u) * Math.PI; return { p: [Math.cos(ph) * r, p[1] + Math.sin(ph) * r * .96 + (1 - v) * .05, z - L * .45 + v * L + Math.sin(ph) * .08], col: [0, 0, 0, 1], aux: [10, 0, u, v] }; });
      if (!lod) g.sheet(8, 1, (u, v) => { const ph = mix(.12, .88, u) * Math.PI, rr = r - .03; return { p: [Math.cos(ph) * rr, p[1] + Math.sin(ph) * rr * .96, z - L * .45 - .02 + v * .06], col: [0, 0, 0, 1], aux: [3, .5, 0, 0] }; });
    }));
    const head = R.fr[R.fr.length - 1];
    cb.rigid(head, g => {
      g.tube([[0, 1.42, 2.88], [0, 1.72, 3.1], [0, 2.02, 3.18], [0, 2.22, 3.12]], [.14, .09, .045, .008], lod ? 5 : 8, { col: () => [1, 0, 0, 1], aux: () => [13, 0, 0, 0] });
      for (const sd of [-1, 1]) {
        g.tube([[sd * .2, 1.58, 2.5], [sd * .34, 1.8, 2.44], [sd * .42, 1.95, 2.3]], [.065, .035, .006], lod ? 4 : 6, { col: () => [1, 0, 0, 1], aux: () => [13, 0, 0, 0] });
        g.blob(1, q => ({ p: [sd * .3 + q[0] * .04, 1.42 + q[1] * .04, 2.6 + q[2] * .04], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] }));
      }
    });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
