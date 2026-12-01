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
// 通用的身體＋腿網格：體色烘焙（背深腹淺、斑駁、橫紋），回傳可查詢表面的前身 F、尾 T，供裝飾使用
function leggedMesh(R, o, lod, D) {
  const cb = new CB(R.rig), sides = lod ? 8 : 18, nF = lod ? 10 : 30, nT = lod ? 6 : 18;
  const fl = o.front[o.front.length - 1], tl = o.tail[o.tail.length - 1];
  const F = new Body(cb, [...R.fr, [0, fl[1], fl[0]]], nF, sides, o.profF, { D, shape: o.shapeF, capStart: false, glowFn: o.glowF, irid: o.irid, pigO: o.pigO });
  const T = new Body(cb, [...R.tl, [0, tl[1], tl[0]]], nT, sides, o.profT, { D, shape: o.shapeT, capStart: false, glowFn: o.glowT, irid: o.irid, pigO: o.pigO });
  for (const L of R.legs) {
    cb.sweep([L.u, L.l, L.f, L.toe], lod ? 5 : 14, lod ? 6 : 10, t => { const r = o.legR(t, L.pair); return [r, r * (t < .3 ? 1.25 : 1)]; }, {
      col: (t, a, p) => { const c = pigment(D, p, .5, 1.05 + .25 * Math.sin(a), { noAcc: 1 }), k = 1 - .45 * sstep(.4, 1, t); return [c[0] * k, c[1] * k, c[2] * k, .55 + .4 * (1 - t)]; },
      aux: t => [15, 0, t > .86 ? .4 : 0, 0] });
    if (!lod && o.claws !== false) cb.rigid(L.f, g => claws(g, D, L.ank, L.toe, o.legR(.92, L.pair) * (o.clawW || 1), o.claw || {}));
  }
  return { cb, F, T };
}
// 頭部套件：多層眼睛、下顎與口縫、牙齒（全部剛性掛在頭骨上）
function headKit(cb, F, D, rng, lod, o) {
  cb.rigid(o.bone, g => {
    const E = o.eye;
    for (const sd of [-1, 1]) {
      const s = F.at(E.t, sideA(sd, E.a)), c = add(s.p, scl(s.n, -E.r * (E.sink === undefined ? .45 : E.sink))), dir = norm(add(s.n, scl(s.T, E.fwd === undefined ? .45 : E.fwd)));
      if (lod) ellip(g, add(c, scl(dir, E.r * .3)), [E.r, E.r, E.r], [.02, .02, .03, 1], [12, 0, 0, 0], 0); else eye(g, D, c, dir, E.r, E);
    }
    const J = o.jaw; if (!J) return;
    const pts = [], rr = [];
    for (let i = 0; i <= 5; i++) { const t = mix(J.t0, J.t1 || .985, i / 5), s = F.at(t, Math.PI, -J.w * .25); pts.push(add(s.p, [0, -J.open * i / 5 - J.w * .15, 0])); rr.push(J.w * (1 - .7 * i / 5)); }
    g.tube(pts, (t, k) => rr[k], lod ? 6 : 10, { prof: () => [1.25, .55], col: (t, a, p) => pigment(D, p, 1, Math.PI), aux: () => [15, 0, .5, 0] });
    if (lod) return;
    for (const sd of [-1, 1]) {
      const mp = []; for (let i = 0; i <= 8; i++) { const t = mix(J.t0 + .015, (J.t1 || .985) - .005, i / 8), s = F.at(t, sideA(sd, J.a || 2.25), J.w * .05); mp.push(add(s.p, [0, -J.open * i / 8 * .5, 0])); }
      g.tube(mp, t => J.w * .14 * (1 - t * .5), 4, { col: () => [.025, .012, .02, .5], aux: () => [15, 0, .6, 0], capStart: false });
      if (J.teeth) teeth(g, D, s => { const k = Math.min(7, Math.floor(s * 8)), e = s * 8 - k; return lerp3(mp[k], mp[k + 1], e); }, J.teeth, J.tl || J.w * .8, J.w * .14, [0, -1, 0], rng);
    }
  });
}
// 背上的橫向發光肋紋（GPT 版的特徵：由脊線向兩側斜下的細光紋）
function dorsalRibs(B, D, n, t0, t1, r, o = {}) {
  for (let j = 0; j < n; j++) { const t = mix(t0, t1, j / Math.max(1, n - 1)); for (const sd of [-1, 1]) nerve(B, D, s => [t - s * (o.slant || .03), sideA(sd, mix(o.a0 || .22, o.a1 || 1.35, s))], 6, r, { kind: o.kind || 'lumen', mode: 0, ph: j * .37, str: o.str || 2.2, taper: true }); }
}
// 側腹與背上的發光點：沿兩側成帶狀分佈，背中線較疏
const flankMask = (t, a) => { const s = Math.abs(Math.sin(a)), c = Math.cos(a); return c < -.55 ? 0 : s > .45 ? 1 : .35; };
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
function wingMesh(R, o, lod, cb, D) {
  for (const w of R.wings) {
    const W = w.W, sd = w.side, n = lod ? 4 : 12, nv = lod ? 3 : 8;
    // 翼臂（肱骨→前臂→掌→第一指）：體色，前緣略帶發光
    cb.sweep([w.a, w.b, w.c, w.fingers[0].b, w.fingers[0].tip], lod ? 6 : 18, lod ? 5 : 8, t => { const r = W.thick * (1 - t * .85); return [r, r * .7]; }, { col: (t, a, p) => pigment(D, p, t, a, { noAcc: 1 }), aux: (t, a) => [15, Math.cos(a) > .6 && t > .2 ? .5 : 0, .5, .3] });
    // 其餘指骨：細長的翼肋（角質），翼膜在其間張開
    if (!lod) for (let k = 1; k < w.fingers.length; k++) { const f = w.fingers[k]; cb.sweep([w.c, f.b, f.tip], 8, 5, t => { const r = W.thick * .45 * (1 - t * .85); return [r, r * .7]; }, { col: (t, a, p) => [...scl(lerp3(D.k, D.d, .55), .9), .9], aux: () => [15, 0, .4, .2] }); }
    const chains = [[w.a, w.b, w.c, w.fingers[0].b, w.fingers[0].tip]];
    for (let k = 1; k < w.fingers.length; k++) chains.push([w.c, w.fingers[k].b, w.fingers[k].tip]);
    const mc = W.mem || D.mem, mc2 = W.mem2 || lerp3(scl(D.d, .9), D.g, .1);
    const colM = (u, v) => [...lerp3(mc, mc2, sat(v * .9 + .1 * Math.sin(u * 9))), 1], auxM = (u, v) => [17, W.glow === undefined ? 1 : W.glow, u, v];
    for (let k = 0; k < w.fingers.length - 1; k++) {
      const A = k === 0 ? [w.c, w.fingers[0].b, w.fingers[0].tip] : chains[k], B = chains[k + 1];
      cb.membrane(A, B, n, nv, { col: colM, aux: auxM, billow: [0, -W.thick * .6, 0] });
    }
    // 最後一指到身體（翼根）
    const last = w.fingers[w.fingers.length - 1];
    cb.membrane([w.c, last.b, last.tip], [w.a, [sd * W.x * .6, W.y - W.thick, W.z - W.rootLen * .5], [sd * W.x * .5, W.y - W.thick, W.z - W.rootLen]], n, nv, { col: colM, aux: auxM, billow: [0, -W.thick * .8, 0], scallop: .15, scN: 1 });
    // 前緣小膜（肩到腕）
    cb.membrane([w.a, w.b, w.c], [[sd * W.x * .7, W.y + W.thick * .4, W.z + W.arm * .25], [sd * (W.x + W.arm * .6), W.y + W.thick * .4, W.z + W.arm * .2], [sd * (W.x + W.arm + W.fore * .5), W.y + W.thick * .3, W.z + W.fore * .25]], 4, 2, { col: colM, aux: (u, v) => [17, .4, u, v] });
    // 腕上的拇爪與發光節點
    if (!lod) cb.rigid(w.c, g => { const p = w.wr; spike(g, [p, add(p, [sd * W.thick * .4, W.thick * .9, W.thick * 1.6]), add(p, [sd * W.thick * .2, W.thick * .3, W.thick * 2.8])], W.thick * .45, 4, [...D.k, 1], [15, 0, .3, 0]); dome(g, add(p, [0, W.thick * .55, 0]), [0, 1, 0], W.thick * .35, W.thick * .35, W.thick * .2, [...D.glow('pulse'), 1], [16, 3, 2, .3], null, null, 6); });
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
/* ───────── 以下為陸地物種（設計語彙：烘焙體色、側腹發光點與神經網、背部光肋、多層眼睛、腳爪） ───────── */
/* ── 異星六足馬（主要地面座騎）：修長頸部、強壯六足、流線身體、頸上發光鬃帆、頭後感應觸鬚 ── */
const D_HEX = dpal(0x2d496e, 0x9d8a70, 0x5cbcec, { nf: 2.2 });
regSpecies({
  id: 'hexsteed', name: '異星六足馬', en: 'Hexsteed', cat: '地面草食生物', habitat: '巨木森林、林緣草地', size: 4.6, span: 0, loco: 'walk', ride: 'ground',
  desc: '修長的六足奔跑者，頸部高舉、尾巴平衡。性情溫順，可作為主要地面座騎。頭後的感應觸鬚能與騎乘者建立連結，側腹的神經紋在奔跑時一陣陣亮起。',
  mv: { walk: 2.4, trot: 6, run: 13, sprint: 21, turn: 2.4, accel: 6, hip: 1.62, stride: 1.7 },
  pal: palOf(D_HEX, { gi: 1.7, irid: .5 }),
  rad: 1.1, eye: [0, .1, .25], mount: [0, .55, .15], ai: 'herd', gait: 'hex', pop: { n: 18, group: 6, habitat: 'forestEdge' },
  build(lod) {
    const D = D_HEX, rng = mulberry(101);
    const o = {
      front: [[0, 1.75], [.7, 1.82], [1.35, 1.9], [1.75, 2.35], [2.0, 2.9], [2.2, 3.15], [2.65, 3.05], [2.95, 2.9]],
      tail: [[0, 1.75], [-.6, 1.72], [-1.2, 1.55], [-1.8, 1.35], [-2.3, 1.1], [-2.7, .9]],
      legs: [{ z: 1.2, x: .28, hy: 1.62, upper: .78, lower: .8, foot: .22, pole: -1, splay: .08 }, { z: .45, x: .3, hy: 1.58, upper: .75, lower: .78, foot: .22, pole: 1, splay: .1 }, { z: -.35, x: .3, hy: 1.6, upper: .8, lower: .8, foot: .24, pole: 1, splay: .08 }],
      profF: t => { const neck = sstep(.35, .5, t), head = sstep(.8, .88, t); let w = mix(.42, .13, neck); w = mix(w, .15, head); if (t > .93) w *= 1 - (t - .93) * 10; const h = w * (t < .4 ? 1.25 : 1.08); return [Math.max(w, .02), Math.max(h, .02)]; },
      profT: t => { const w = .42 * Math.pow(1 - t, 1.2) + .025; return [w, w * 1.15]; },
      shapeF: (t, a) => 1 + .06 * Math.cos(a * 2) * (t < .4 ? 1 : 0) + .04 * Math.sin(t * 90 + a * 3) * (t < .45 ? 1 : 0),
      legR: (t, p) => (t < .1 ? .16 : t < .45 ? .1 - t * .06 : t < .8 ? .062 : .072), claw: { n: 3, spread: .38 }, clawW: .9,
    };
    const R = leggedRig(o), { cb, F, T } = leggedMesh(R, o, lod, D), head = R.fr[R.fr.length - 1];
    if (!lod) {
      spots(F, D, rng, 95, { t0: .02, t1: .46, mask: flankMask, size: .03 });
      spots(F, D, rng, 34, { t0: .46, t1: .8, mask: flankMask, size: .018 });
      spots(T, D, rng, 28, { t0: .03, t1: .85, mask: flankMask, size: .022 });
      nerveNet(F, D, rng, { t0: .05, t1: .44, r: .014, a0: 1.05, da: .34 });
      dorsalRibs(F, D, 7, .05, .4, .011);
      dorsalRibs(T, D, 4, .08, .5, .009, { a1: 1.1 });
    }
    sail(F, D, rng, { t0: .47, t1: .8, h: .2, back: .5, nu: lod ? 4 : 12, nv: lod ? 2 : 4, glow: 1, ribStep: lod ? 99 : 2 });
    headKit(cb, F, D, rng, lod, { bone: head, eye: { t: .875, a: 1.15, r: .052, fwd: .55 }, jaw: { t0: .83, w: .075, open: .02 } });
    // 頭後的感應觸鬚：四對，向後下方垂，交替角質與發光
    cb.rigid(head, g => { for (const sd of [-1, 1]) for (let j = 0; j < (lod ? 1 : 4); j++) { const s = F.at(.82 - j * .012, sideA(sd, .45 + j * .12), -.01), b = s.p; g.tube([b, add(b, [sd * (.06 + j * .02), .05 - j * .02, -.25 - j * .06]), add(b, [sd * (.1 + j * .03), -.12 - j * .05, -.55 - j * .08]), add(b, [sd * (.12 + j * .03), -.42 - j * .06, -.7 - j * .08])], t => (.024 - j * .003) * (1 - t * .75), 5, { col: () => j % 2 ? [...D.glow('lumen'), 1] : [...scl(D.d, .8), .8], aux: (t) => j % 2 ? [16, 1.6 + t * 1.4, 1, j * .2 + t] : [15, 0, .45, .3] }); } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 六足草食獸 Tharel：低重心、層疊背甲上方一道發光背帆、成群遷徙 ── */
const D_THAREL = dpal(0x566164, 0xa18e71, 0x73eaf5, { nf: 1.8, bands: 9, bandK: .35 });
regSpecies({
  id: 'tharel', name: '六足草食獸', en: 'Tharel Herdgrazer', cat: '地面草食生物', habitat: '林緣草地、草原', size: 5.2, loco: 'walk', ride: 'ground',
  desc: '群居的六足草食獸，背上一排層疊的甲片與一道會發光的背帆，用來溝通與警示。成群移動，在水邊飲水，遇到掠食者會一起奔逃。',
  mv: { walk: 1.8, trot: 4.5, run: 9, sprint: 13, turn: 1.6, accel: 4, hip: 1.25, stride: 1.4 },
  pal: palOf(D_THAREL, { gi: 2, irid: .25, bump: 1.4 }),
  rad: 1.4, eye: [0, .2, .2], mount: [0, .75, -.1], ai: 'herd', gait: 'hex', pop: { n: 40, group: 8, habitat: 'meadow' },
  build(lod) {
    const D = D_THAREL, rng = mulberry(202);
    const o = {
      front: [[0, 1.5], [.8, 1.6], [1.6, 1.55], [2.1, 1.35], [2.5, 1.15], [2.85, .95], [3.1, .85]],
      tail: [[0, 1.5], [-.7, 1.4], [-1.3, 1.15], [-1.8, .9], [-2.2, .7]],
      legs: [{ z: 1.6, x: .45, hy: 1.2, upper: .62, lower: .62, foot: .25, pole: -1, splay: .2 }, { z: .7, x: .5, hy: 1.2, upper: .6, lower: .62, foot: .25, pole: 1, splay: .22 }, { z: -.25, x: .48, hy: 1.25, upper: .64, lower: .64, foot: .26, pole: 1, splay: .2 }],
      profF: t => { let w = t < .55 ? .62 + .1 * Math.sin(t / .55 * Math.PI) : mix(.4, .19, sstep(.55, .85, t)); if (t > .92) w *= 1 - (t - .92) * 9; return [Math.max(w, .03), Math.max(w * .9, .03)]; },
      profT: t => { const w = .58 * Math.pow(1 - t, 1.1) + .035; return [w, w]; },
      shapeF: (t, a) => 1 + .08 * Math.max(0, Math.cos(a)) * (t < .55 ? 1 : 0),
      legR: (t) => (t < .1 ? .2 : t < .45 ? .14 : t < .8 ? .09 : .1), claw: { n: 3, spread: .5 }, clawW: 1.1,
    };
    const R = leggedRig(o), { cb, F, T } = leggedMesh(R, o, lod, D), head = R.fr[R.fr.length - 1];
    plates(F, D, rng, { t0: .0, t1: .56, count: lod ? 3 : 5, aw: 1.05, lift: .07, nu: lod ? 4 : 8, nv: lod ? 1 : 3, seam: !lod, awFn: u => 1 - .25 * u });
    plates(T, D, rng, { t0: .02, t1: .42, count: lod ? 1 : 3, aw: 1.0, lift: .06, nu: lod ? 4 : 8, nv: lod ? 1 : 3, seam: !lod, awFn: u => 1 - .4 * u });
    sail(F, D, rng, { t0: .04, t1: .54, h: .5, back: .2, nu: lod ? 5 : 14, nv: lod ? 2 : 5, glow: 1.1, ribStep: lod ? 99 : 2, a0: 0 });
    if (!lod) {
      spots(F, D, rng, 90, { t0: .03, t1: .62, mask: (t, a) => Math.abs(Math.sin(a)) > .75 && Math.cos(a) > -.6 ? 1 : 0, size: .032 });
      spots(T, D, rng, 30, { t0: .05, t1: .8, mask: (t, a) => Math.abs(Math.sin(a)) > .6 ? 1 : 0, size: .026 });
      nerveNet(F, D, rng, { t0: .06, t1: .55, r: .017, a0: 1.5, da: .28 });
    }
    headKit(cb, F, D, rng, lod, { bone: head, eye: { t: .84, a: 1.05, r: .06, fwd: .5 }, jaw: { t0: .79, w: .13, open: .03, teeth: 3, tl: .05 } });
    cb.rigid(head, g => { for (const sd of [-1, 1]) {
      const s = F.at(.8, sideA(sd, .7), -.02); spike(g, [s.p, add(s.p, [sd * .18, .2, -.22]), add(s.p, [sd * .26, .3, -.55]), add(s.p, [sd * .22, .26, -.78])], .05, lod ? 4 : 6, [...lerp3(D.k, D.d, .3), 1], [15, 0, .35, .2]);
      if (!lod) for (let j = 0; j < 2; j++) { const b = F.at(.86 - j * .03, sideA(sd, .3), -.005).p; g.tube([b, add(b, [sd * .1, .12, -.2 - j * .1]), add(b, [sd * .16, .1, -.45 - j * .12])], t => .014 * (1 - t * .7), 4, { col: () => [...D.glow('lumen'), 1], aux: (t) => [16, 2 + t, 1, t + j * .3] }); } } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 森林獵獸 Sarnex：修長六足、背上一列棘帆、尾端上下鰭帆、張開的利齒顎、帶刺的腳爪，擅長伏擊 ── */
const D_SARNEX = dpal(0x393953, 0x957d6b, 0xa580fb, { nf: 2.6, bands: 11, bandK: .55 });
regSpecies({
  id: 'sarnex', name: '森林獵獸', en: 'Sarnex Stalker', cat: '地面掠食生物', habitat: '巨木森林', size: 4.2, loco: 'walk', ride: 'ground',
  desc: '六足的森林掠食者，身體修長柔韌，背上一列棘帆、尾端有上下兩片鰭帆。擅長潛伏後短距離爆發衝刺，會巡邏領地、追捕草食獸，飽食後休息一段時間。',
  mv: { walk: 2, trot: 5, run: 14, sprint: 24, turn: 3.2, accel: 9, hip: 1.25, stride: 1.6 },
  pal: palOf(D_SARNEX, { gi: 1.6, irid: .45, bump: 1.2 }),
  rad: 1.0, eye: [0, .1, .2], mount: [0, .5, 0], ai: 'predator', gait: 'hex', pop: { n: 10, group: 1, habitat: 'forest' },
  build(lod) {
    const D = D_SARNEX, rng = mulberry(303);
    const o = {
      front: [[0, 1.3], [.6, 1.35], [1.2, 1.3], [1.6, 1.38], [1.95, 1.4], [2.35, 1.3]],
      tail: [[0, 1.3], [-.6, 1.28], [-1.2, 1.2], [-1.8, 1.15], [-2.4, 1.2], [-3.0, 1.35], [-3.5, 1.5]],
      legs: [{ z: 1.15, x: .3, hy: 1.12, upper: .62, lower: .62, foot: .3, pole: -1, splay: .2 }, { z: .45, x: .32, hy: 1.12, upper: .6, lower: .6, foot: .28, pole: 1, splay: .25 }, { z: -.3, x: .3, hy: 1.16, upper: .66, lower: .64, foot: .3, pole: 1, splay: .22 }],
      profF: t => { let w = t < .6 ? .34 + .06 * Math.sin(t / .6 * Math.PI) : mix(.24, .17, sstep(.6, .78, t)); if (t > .86) w *= 1 - (t - .86) * 6.2; return [Math.max(w, .02), Math.max(w * (t > .7 ? .85 : 1.05), .02)]; },
      profT: t => { const w = .3 * Math.pow(1 - t, 1.3) + .02; return [w, w]; },
      legR: (t) => (t < .1 ? .14 : t < .45 ? .1 : t < .8 ? .06 : .07), claw: { n: 3, spread: .55, spur: 1 }, clawW: 1.15,
    };
    const R = leggedRig(o), { cb, F, T } = leggedMesh(R, o, lod, D), head = R.fr[R.fr.length - 1];
    sail(F, D, rng, { t0: .02, t1: .66, h: .34, back: .55, pw: .6, nu: lod ? 5 : 16, nv: lod ? 2 : 4, glow: .9, ribStep: lod ? 99 : 1, ribR: .012 });
    sail(T, D, rng, { t0: .5, t1: .98, h: .32, back: .4, nu: lod ? 3 : 10, nv: lod ? 2 : 4, glow: 1.2, ribStep: lod ? 99 : 2 });
    sail(T, D, rng, { t0: .58, t1: .98, h: .24, back: .35, a0: Math.PI, nu: lod ? 3 : 8, nv: lod ? 2 : 3, glow: 1.2, ribs: false });
    if (!lod) {
      spots(F, D, rng, 70, { t0: .03, t1: .7, mask: flankMask, size: .022, kind: (i) => i % 5 ? 'lumen' : 'pulse' });
      spots(T, D, rng, 40, { t0: .03, t1: .9, mask: flankMask, size: .018 });
      nerveNet(F, D, rng, { t0: .06, t1: .6, r: .011, a0: 1.15, da: .32 });
      dorsalRibs(T, D, 6, .06, .6, .008, { kind: 'nerve', a1: 1.2 });
    }
    headKit(cb, F, D, rng, lod, { bone: head, eye: { t: .835, a: .78, r: .046, fwd: 1.1, warm: .8 }, jaw: { t0: .74, w: .11, open: .11, teeth: 7, tl: .07, a: 2.0 } });
    cb.rigid(head, g => { for (const sd of [-1, 1]) {
      const s = F.at(.76, sideA(sd, .55), -.01); spike(g, [s.p, add(s.p, [sd * .16, .12, -.3]), add(s.p, [sd * .2, .08, -.62])], .035, lod ? 4 : 6, [...lerp3(D.k, D.d, .2), 1], [15, 0, .35, .2]);
      if (!lod) for (let k = 0; k < 3; k++) { const b = F.at(.93, sideA(sd, 1.6 + k * .2), -.005).p; g.tube([b, add(b, [sd * .12, -.02 - k * .03, .05]), add(b, [sd * .26, -.08 - k * .05, -.04])], t => .006 * (1 - t * .8), 3, { col: () => [...D.glow('nerve'), 1], aux: (t) => [16, 1.5 + t * 2, 1, t] }); } } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 晶背蟹：八足、兩螯、拱起的甲殼上長出會發光的礦物水晶、柄眼 ── */
const D_CRAB = dpal(0x3a3c66, 0x8a8aca, 0xae96ff, { nf: 9 });
regSpecies({
  id: 'crab', name: '晶背蟹', en: 'Crystalback Crab', cat: '淺海生物', habitat: '海岸沙灘、潮間帶、礁岩', size: .9, loco: 'walk',
  desc: '甲殼上長著礦物水晶的蟹類，在沙灘與礁岩間覓食碎屑。受驚時橫向急逃，可以在淺水中行走。夜裡水晶會透出淡紫色的光。',
  mv: { walk: .6, trot: 1.4, run: 2.6, sprint: 3.4, turn: 3, accel: 6, hip: .32, stride: .35, amphib: 1 },
  pal: palOf(D_CRAB, { gi: 1.6, irid: .7 }),
  rad: .5, eye: [0, .12, .2], ai: 'critter', gait: 'oct', pop: { n: 40, group: 6, habitat: 'beach' },
  build(lod) {
    const D = D_CRAB, rng = mulberry(404);
    const o = {
      front: [[0, .38], [.2, .4], [.38, .36], [.45, .3]], tail: [[0, .38], [-.2, .37], [-.32, .33]],
      legs: [0, 1, 2, 3].map(k => ({ z: .2 - k * .15, x: .28, hy: .34, upper: .3, lower: .34, foot: .05, pole: 1, splay: .25 })),
      profF: t => [mix(.38, .2, t), mix(.17, .1, t)], profT: t => [mix(.38, .1, t), mix(.17, .06, t)],
      shapeF: (t, a) => 1 + .15 * Math.cos(a) * Math.cos(a), legR: t => t < .3 ? .035 : t < .85 ? .022 : .016, claws: false,
    };
    const R = leggedRig(o), { cb } = leggedMesh(R, o, lod, D);
    const kc = [...lerp3(D.d, D.g, .12), 1];
    cb.rigid('pelvis', g => {
      // 甲殼：拱起的盾形，邊緣鋸齒，背面有放射狀紋（烘焙在頂點色）
      g.blob(lod ? 1 : 3, q => { const a = Math.atan2(q[2], q[0]), saw = 1 + .06 * Math.max(0, Math.sin(a * 9)) * (1 - Math.abs(q[1])), y = Math.max(q[1], -.25), p = [q[0] * .44 * saw, .4 + y * .18 + (q[1] > 0 ? .04 * (1 - q[0] * q[0]) : 0), q[2] * .37 * saw];
        const n = vnoise3(p[0] * 14, p[1] * 14, p[2] * 14, 2), ray = Math.pow(Math.abs(Math.sin(a * 6)), 6), c = lerp3(lerp3(D.v, D.d, sstep(-.3, .4, q[1])), D.g, ray * .25 * sat(q[1] * 2)); return { p, col: [...scl(c, .8 + .35 * n), .5 + .5 * sat(q[1] + .5)], aux: [15, 0, .32, .7] }; });
      // 水晶簇：六角柱，發光
      const r = mulberry(5); for (let k = 0; k < (lod ? 4 : 13); k++) { const a = r() * TAU, d = Math.sqrt(r()) * .24, p = [Math.cos(a) * d, .55 - d * .35, Math.sin(a) * d * .9], q = qFromY(norm([Math.cos(a) * (.3 + d), 1, Math.sin(a) * (.3 + d)])), b = g.n, hh = .08 + r() * .16; const cs = 1.4 + r(), cph = r(); g.lathe([[.035, 0], [.04, hh * .3], [.036, hh], [0, hh + .06]], 6, { col: () => [...lerp3(D.g, [.85, .8, 1], .4), 1], aux: () => [16, cs, 0, cph] }); g.xform(b, p, q); }
      for (const sd of [-1, 1]) {
        // 螯：上臂、前臂、兩片鉗
        g.tube([[sd * .3, .38, .25], [sd * .38, .45, .45], [sd * .22, .43, .6]], t => .052 - t * .015, 7, { col: () => kc, aux: () => [15, 0, .35, .6] });
        ellip(g, [sd * .2, .43, .7], [.085, .06, .13], kc, [15, 0, .3, .7], 1);
        spike(g, [[sd * .2, .45, .78], [sd * .17, .45, .9], [sd * .12, .43, .97]], .035, 5, [...D.k, 1], [15, 0, .3, 0]);
        spike(g, [[sd * .23, .39, .78], [sd * .2, .37, .88], [sd * .15, .38, .93]], .028, 5, [...D.k, 1], [15, 0, .3, 0]);
        // 柄眼
        g.tube([[sd * .07, .45, .36], [sd * .09, .53, .4], [sd * .1, .58, .41]], t => .016, 5, { col: () => kc, aux: () => [15, 0, .4, 0] });
        if (lod) ellip(g, [sd * .1, .6, .42], [.025, .025, .025], [.02, .02, .03, 1], [12, 0, 0, 0], 0); else eye(g, D, [sd * .1, .6, .41], [sd * .4, .3, 1], .024, { brow: false, warm: .2 });
      }
    });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 河岸兩棲獸：羽狀發光外鰓、背鰭與尾鰭帆、大眼、腳蹼，陸地與水中皆可活動 ── */
const D_AMPHI = dpal(0x325d62, 0xa6a589, 0x7bffe1, { nf: 7, bands: 6, bandK: .4 });
regSpecies({
  id: 'amphib', name: '河岸兩棲獸', en: 'Rivermire Amphibian', cat: '兩棲生物', habitat: '河岸、湖邊、淺海', size: 1.4, loco: 'walk',
  desc: '有羽狀發光外鰓與腳蹼的兩棲動物，在河岸與淺水之間活動。在水中以長尾與尾鰭帆擺動推進，上岸後四足爬行。',
  mv: { walk: .7, trot: 1.6, run: 3, sprint: 4, turn: 2.6, accel: 5, hip: .3, stride: .4, amphib: 1, swim: 2.5 },
  pal: palOf(D_AMPHI, { gi: 1.5, irid: .75, bump: .8 }),
  rad: .5, eye: [0, .1, .1], ai: 'amphib', gait: 'quad', pop: { n: 24, group: 4, habitat: 'shore' },
  build(lod) {
    const D = D_AMPHI, rng = mulberry(505);
    const o = {
      front: [[0, .32], [.25, .34], [.45, .33], [.6, .32], [.72, .28]], tail: [[0, .32], [-.25, .3], [-.5, .27], [-.75, .24], [-1.0, .22]],
      legs: [{ z: .38, x: .14, hy: .27, upper: .15, lower: .15, foot: .09, pole: -1, splay: .14 }, { z: -.05, x: .14, hy: .27, upper: .16, lower: .15, foot: .1, pole: 1, splay: .14 }],
      profF: t => { let w = t < .6 ? .14 + .03 * Math.sin(t / .6 * Math.PI) : mix(.135, .11, t); if (t > .9) w *= 1 - (t - .9) * 7; return [Math.max(w * 1.15, .01), Math.max(w * .8, .01)]; },
      profT: t => { const w = .12 * (1 - t) + .01; return [w * .6, w * 1.4]; },
      legR: t => t < .2 ? .045 : t < .85 ? .03 : .026, claw: { n: 4, spread: .7 }, clawW: .9,
    };
    const R = leggedRig(o), { cb, F, T } = leggedMesh(R, o, lod, D), head = R.fr[R.fr.length - 1];
    sail(F, D, rng, { t0: .08, t1: .7, h: .07, back: .3, nu: lod ? 4 : 10, nv: lod ? 1 : 3, glow: 1.3, ribStep: lod ? 99 : 2 });
    sail(T, D, rng, { t0: .02, t1: 1, h: .13, back: .25, pw: .6, nu: lod ? 4 : 12, nv: lod ? 2 : 4, glow: 1.3, ribStep: lod ? 99 : 3 });
    sail(T, D, rng, { t0: .3, t1: 1, h: .09, back: .25, a0: Math.PI, nu: lod ? 3 : 9, nv: lod ? 1 : 3, glow: 1.3, ribs: false });
    if (!lod) {
      spots(F, D, rng, 60, { t0: .03, t1: .9, mask: (t, a) => Math.cos(a) > -.3 ? 1 : 0, size: .011, kind: (i) => i % 4 ? 'lumen' : 'nerve' });
      spots(T, D, rng, 26, { t0: .03, t1: .8, mask: flankMask, size: .009 });
      nerveNet(F, D, rng, { t0: .08, t1: .62, r: .004, a0: 1.35, da: .3, rows: 1 });
    }
    headKit(cb, F, D, rng, lod, { bone: head, eye: { t: .82, a: .62, r: .036, fwd: .25, sink: .2, warm: .6 }, jaw: { t0: .76, w: .075, open: .025, teeth: lod ? 0 : 6, tl: .014, a: 1.9 } });
    // 外鰓：每側三支羽狀鰓枝（發光羽片）
    cb.rigid(head, g => { const s0 = F.at(.72, 0); for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) {
      const s = F.at(.72 - k * .02, sideA(sd, .9 + k * .25)), b = s.p, d = norm(add(s.n, [0, .3 - k * .2, -.6])), L = .17 - k * .025, e = add(b, scl(d, L));
      g.tube([b, lerp3(b, e, .5), e], t => .012 * (1 - t * .6), 4, { col: () => [...scl(D.d, .9), .8], aux: () => [15, 0, .45, .4] });
      if (!lod) for (let f = 1; f < 7; f++) { const q = lerp3(b, e, f / 7), fl = .05 * (1 - f / 9); for (const up of [-1, 1]) g.tube([q, add(q, add(scl(d, fl * .5), [0, up * fl, 0]))], t => .005 * (1 - t * .7), 3, { col: () => [...D.glow(f % 3 ? 'lumen' : 'pulse'), 1], aux: (t) => [16, 1.6 + t, 0, f * .13 + k] }); }
    } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 發光角鹿 Neravi：修長四肢、高舉的頸、角質主幹加發光分叉的長角、背上一身斑點 ── */
const D_NERAVI = dpal(0x63554e, 0xc1a886, 0xff89f2, { nf: 4.5, acc: .3 });
regSpecies({
  id: 'neravi', name: '發光角鹿', en: 'Neravi', cat: '地面草食生物', habitat: '林緣草地、草原', size: 2.4, loco: 'walk',
  desc: '輕盈的四足草食獸，角質長角的每根分叉都會隨心跳發出粉紫色光，背上一身會發光的斑點。成群在草原與林緣吃草，受驚時整群跳躍奔逃，夜裡遠遠就能看到一片移動的光角。',
  mv: { walk: 1.6, trot: 4.2, run: 10, sprint: 15, turn: 2.8, accel: 7, hip: 1.18, stride: 1.15 },
  pal: palOf(D_NERAVI, { gi: 1.5, irid: .35, bump: .8 }),
  rad: .55, eye: [0, .1, .15], ai: 'herd', gait: 'quad', pop: { n: 24, group: 6, habitat: 'meadow' },
  build(lod) {
    const D = D_NERAVI, rng = mulberry(606);
    const o = {
      front: [[0, 1.3], [.45, 1.36], [.85, 1.4], [1.05, 1.62], [1.2, 1.92], [1.32, 2.12], [1.55, 2.16], [1.78, 2.06]],
      tail: [[0, 1.3], [-.35, 1.32], [-.6, 1.22], [-.75, 1.08]],
      legs: [{ z: .78, x: .17, hy: 1.2, upper: .6, lower: .6, foot: .1, pole: -1, splay: .03 }, { z: -.12, x: .17, hy: 1.22, upper: .62, lower: .62, foot: .1, pole: 1, splay: .03 }],
      profF: t => { const neck = sstep(.33, .45, t), head = sstep(.78, .86, t); let w = mix(.27 + .03 * Math.sin(Math.min(t / .33, 1) * Math.PI), .085, neck); w = mix(w, .1, head); if (t > .92) w *= 1 - (t - .92) * 9; return [Math.max(w * .9, .015), Math.max(w * 1.15, .015)]; },
      profT: t => { const w = .2 * (1 - t) + .02; return [w * .8, w]; },
      legR: t => (t < .1 ? .1 : t < .45 ? .065 - t * .03 : t < .85 ? .035 : .04), claw: { n: 2, spread: .16 }, clawW: .85,
    };
    const R = leggedRig(o), { cb, F, T } = leggedMesh(R, o, lod, D), head = R.fr[R.fr.length - 1];
    if (!lod) {
      spots(F, D, rng, 85, { t0: .02, t1: .42, mask: (t, a) => Math.cos(a) > -.1 ? 1 : 0, size: .02, kind: (i) => i % 6 ? 'lumen' : 'pulse' });
      spots(F, D, rng, 20, { t0: .42, t1: .76, mask: flankMask, size: .011 });
      dorsalRibs(F, D, 6, .04, .36, .007, { a1: 1.15 });
      nerveNet(F, D, rng, { t0: .05, t1: .36, r: .007, a0: 1.35, da: .3, rows: 1, segs: 2 });
    }
    headKit(cb, F, D, rng, lod, { bone: head, eye: { t: .86, a: 1.25, r: .042, fwd: .4, warm: .3 }, jaw: { t0: .87, w: .045, open: .012 } });
    cb.rigid(head, g => {
      for (const sd of [-1, 1]) {
        // 耳朵：葉片狀，內側淡色
        const es = F.at(.84, sideA(sd, .55)), eb = es.p; g.sheet(4, 3, (u, v) => { const w = Math.sin(Math.PI * v) * .055 * (1 - u * .6); return { p: add(eb, [sd * (u * .17), u * .07 + (v - .5) * w * 2 * .3, -u * .08 + (v - .5) * w * 2]), col: [...lerp3(D.d, D.v, v * .6), .8], aux: [15, 0, .5, .2] }; });
        // 分枝長角：角質主幹（向後上方彎）＋向前的發光分叉
        const beam = [add(F.at(.86, sideA(sd, .35)).p, [0, -.01, 0])]; for (const q of [[sd * .1, .23, -.09], [sd * .2, .47, -.17], [sd * .25, .7, -.26], [sd * .22, .91, -.34]]) beam.push(add(beam[0], q));
        g.tube(beam, t => .032 * (1 - t * .8), lod ? 4 : 7, { col: () => [...lerp3(D.k, D.d, .25), 1], aux: () => [15, 0, .4, .2] });
        for (let k = 1; k < 5; k++) { const b = beam[k], L = .27 - k * .035; g.tube([b, add(b, [sd * .04, L * .62, L * .55]), add(b, [sd * .07, L * 1.05, L * .62])], t => .014 * (1 - t * .75), lod ? 3 : 5, { col: () => [...D.glow(k % 2 ? 'lumen' : 'pulse'), 1], aux: (t) => [16, 1.6 + t * 2.2, 1, k * .2 + t] }); }
        g.tube([beam[3], beam[4], add(beam[4], [sd * -.03, .1, -.04])], t => .012 * (1 - t * .8), lod ? 3 : 5, { col: () => [...D.glow('lumen'), 1], aux: (t) => [16, 2.2 + t, 1, t] });
      }
    });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 重甲犀獸 Korun：層層重疊的背甲（縫隙發光）、背上低矮的棘帆、鼻端巨角與額上短角，粗壯四肢 ── */
const D_KORUN = dpal(0x544c62, 0x9e816b, 0x65d8fe, { nf: 1.6 });
regSpecies({
  id: 'korun', name: '重甲犀獸', en: 'Korun Plateback', cat: '地面草食生物', habitat: '林緣草地、草原', size: 5.6, loco: 'walk',
  desc: '全身覆蓋多層重疊甲殼的重型草食獸，鼻端一根巨大犄角、額上兩支短角。步伐緩慢沉重，遇到威脅時低頭以角衝撞。甲殼縫隙與背上的棘帆在入夜後透出青藍色微光。',
  mv: { walk: 1.1, trot: 2.6, run: 5.5, sprint: 8, turn: 1.0, accel: 2.4, hip: 1.32, stride: 1.05 },
  pal: palOf(D_KORUN, { gi: 1.6, irid: .2, bump: 1.8 }),
  rad: 1.6, eye: [0, .1, .2], ai: 'herd', gait: 'quad', pop: { n: 10, group: 3, habitat: 'meadow' },
  build(lod) {
    const D = D_KORUN, rng = mulberry(707);
    const o = {
      front: [[0, 1.75], [.8, 1.85], [1.5, 1.8], [2.0, 1.6], [2.35, 1.4], [2.7, 1.25], [2.95, 1.2]],
      tail: [[0, 1.75], [-.7, 1.68], [-1.3, 1.45], [-1.75, 1.2], [-2.05, 1.0]],
      legs: [{ z: 1.35, x: .5, hy: 1.35, upper: .66, lower: .62, foot: .3, pole: -1, splay: .14 }, { z: -.45, x: .52, hy: 1.4, upper: .7, lower: .64, foot: .3, pole: 1, splay: .14 }],
      profF: t => { let w = t < .5 ? .86 + .08 * Math.sin(t / .5 * Math.PI) : mix(.62, .36, sstep(.5, .85, t)); if (t > .9) w *= 1 - (t - .9) * 7; return [Math.max(w, .04), Math.max(w * .92, .04)]; },
      profT: t => { const w = .72 * Math.pow(1 - t, 1.1) + .05; return [w, w * .9]; },
      shapeF: (t, a) => 1 + .06 * Math.max(0, Math.cos(a)),
      legR: t => (t < .1 ? .3 : t < .45 ? .22 : t < .85 ? .17 : .19), claw: { n: 3, spread: .45 }, clawW: .8,
    };
    const R = leggedRig(o), { cb, F, T } = leggedMesh(R, o, lod, D), head = R.fr[R.fr.length - 1];
    plates(F, D, rng, { t0: -.02, t1: .62, count: lod ? 3 : 6, aw: 1.55, lift: .11, nu: lod ? 5 : 10, nv: lod ? 1 : 3, seam: !lod, seamR: .016, awFn: u => 1 - .2 * u, dark: .85 });
    plates(T, D, rng, { t0: .02, t1: .62, count: lod ? 2 : 4, aw: 1.4, lift: .1, nu: lod ? 5 : 10, nv: lod ? 1 : 3, seam: !lod, seamR: .014, awFn: u => 1 - .35 * u, dark: .85 });
    sail(F, D, rng, { t0: .04, t1: .5, h: .32, back: .3, pw: .9, nu: lod ? 4 : 10, nv: lod ? 2 : 3, glow: 1, ribStep: lod ? 99 : 2, a0: 0 });
    if (!lod) {
      spots(F, D, rng, 60, { t0: .05, t1: .62, mask: (t, a) => Math.cos(a) < .1 && Math.cos(a) > -.75 ? 1 : 0, size: .035 });
      nerveNet(F, D, rng, { t0: .06, t1: .6, r: .02, a0: 1.85, da: .24, rows: 1 });
    }
    headKit(cb, F, D, rng, lod, { bone: head, eye: { t: .8, a: 1.25, r: .055, fwd: .5, warm: .7 }, jaw: { t0: .8, w: .2, open: .03, teeth: lod ? 0 : 3, tl: .06 } });
    cb.rigid(head, g => {
      const kc = [...lerp3(D.k, [.78, .72, .62], .3), 1], n0 = F.at(.94, 0, -.03).p;
      spike(g, [n0, add(n0, [0, .3, .2]), add(n0, [0, .62, .25]), add(n0, [0, .85, .14])], .16, lod ? 5 : 9, kc, [15, 0, .3, .3]);
      if (!lod) dome(g, add(n0, [0, .25, .24]), norm([0, .3, 1]), .035, .05, .02, [...D.glow('lumen'), 1], [16, 2.4, 0, .2]);
      for (const sd of [-1, 1]) { const b = F.at(.82, sideA(sd, .5), -.03).p; spike(g, [b, add(b, [sd * .12, .2, -.04]), add(b, [sd * .22, .38, -.16])], .07, lod ? 4 : 6, kc, [15, 0, .3, .3]); }
    });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
