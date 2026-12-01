/* ───────── fauna：空中與海洋物種 ─────────
   翼龍類共用 wyvern() 建模（翼展、頸長、頭冠、尾帶、四翼等參數不同 → 剪影完全不同），
   鯨類共用 cetacean()，水母共用 jellyBody()。 */
function wyvern(lod, P) {
  const s = P.s;
  const o = { front: P.front.map(p => [p[0] * s, p[1] * s]), tail: P.tail.map(p => [p[0] * s, p[1] * s]) };
  o.wings = P.wings.map(W => ({ at: W.at, x: W.x * s, y: W.y * s, z: W.z * s, arm: W.arm * s, fore: W.fore * s, fing: W.fing.map(f => [f[0] * s, f[1]]), thick: W.thick * s, rootLen: W.root * s, glow: W.glow || 0 }));
  const R = wingRig(o), cb = new CB(R.rig), sides = lod ? 8 : 14;
  const front = [...R.fr, [0, o.front[o.front.length - 1][1], o.front[o.front.length - 1][0]]], tail = [...R.tl, [0, o.tail[o.tail.length - 1][1], o.tail[o.tail.length - 1][0]]];
  cb.sweep(front, lod ? 10 : 26, sides, t => { const r = P.profF(t) * s; return [r * (P.flat || 1), r]; }, { shape: (t, a) => 1 + (P.keel || 0) * Math.max(0, -Math.cos(a)) * (t < .4 ? 1 : 0), col: (t, a) => [sstep(.3, -.7, Math.cos(a)), 0, 0, 1], aux: (t, a) => [9, P.glowF ? P.glowF(t, a) : 0, 0, 0], capStart: false });
  cb.sweep(tail, lod ? 8 : 18, lod ? 6 : 10, t => { const r = P.profT(t) * s; return [r, r]; }, { col: (t, a) => [sstep(.3, -.7, Math.cos(a)), 0, 0, 1], aux: (t, a) => [9, P.glowT ? P.glowT(t, a) : 0, 0, 0], capStart: false });
  wingMesh(R, o, lod, cb);
  // 收起的後腿
  for (const sd of [-1, 1]) cb.rigid('pelvis', g => g.tube([[sd * .12 * s, -.05 * s, -.1 * s], [sd * .18 * s, -.25 * s, -.3 * s], [sd * .15 * s, -.3 * s, -.6 * s], [sd * .15 * s, -.33 * s, -.75 * s]], [.07 * s, .05 * s, .035 * s, .02 * s], 6, { col: () => [.5, 0, 0, 1], aux: (t) => [t > .8 ? 13 : 9, 0, 0, 0] }));
  // 尾帶（半透明發光的長條）
  if (P.ribbons) { const tb = R.tl[R.tl.length - 1], tp = o.tail[o.tail.length - 1]; for (let k = 0; k < P.ribbons; k++) { const a = (k - (P.ribbons - 1) / 2) * .35; cb.membrane([tb, [0, tp[1], tp[0]]], [[Math.sin(a) * P.ribL * s * .5, tp[1] - .02 * s, tp[0] - P.ribL * s * .6], [Math.sin(a) * P.ribL * s, tp[1] - .05 * s, tp[0] - P.ribL * s]], lod ? 2 : 4, lod ? 3 : 8, { aux: (u, v) => [11, .9, u, v] }); } }
  // 頭部：眼、頭冠、顎
  const head = R.fr[R.fr.length - 1], hp = R.rig.b[R.rig.i(head)].pos;
  cb.rigid(head, g => {
    for (const sd of [-1, 1]) {
      g.blob(1, q => ({ p: [sd * P.eyeX * s + q[0] * .05 * s, hp[1] + P.eyeY * s + q[1] * .05 * s, hp[2] + P.eyeZ * s + q[2] * .05 * s], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] }));
      (P.crest || []).forEach(c => g.tube([[sd * c[0] * s, hp[1] + c[1] * s, hp[2] + c[2] * s], [sd * c[3] * s, hp[1] + c[4] * s, hp[2] + c[5] * s]], [c[6] * s, .005 * s], 5, { col: () => [1, 0, 0, 1], aux: () => [13, c[7] || 0, 0, 0] }));
    }
    if (P.crestSail) g.sheet(5, 3, (u, v) => ({ p: [0, hp[1] + .1 * s + v * P.crestSail * s * (1 - u * .6), hp[2] - u * P.crestSail * s * 1.6], col: [0, 0, 0, 1], aux: [11, .7, u, v] }));
    if (P.teeth) for (let k = 0; k < P.teeth; k++) for (const sd of [-1, 1]) g.tube([[sd * .06 * s, hp[1] - .04 * s, hp[2] + (.35 + k * .06) * s], [sd * .06 * s, hp[1] - .1 * s, hp[2] + (.35 + k * .06) * s]], [.012 * s, .001 * s], 3, { col: () => [1, 0, 0, 1], aux: () => [13, 0, 0, 0] });
  });
  return { rig: R.rig, geo: cb.finish(), R };
}
/* ── 翼龍座騎 Vaerun：6～9 m 翼展、修長頭部、半透明虹彩翼膜、多條尾帶 ── */
regSpecies({
  id: 'vaerun', name: '翼龍座騎', en: 'Vaerun', cat: '飛行生物', habitat: '浮空岩柱群、峭壁', size: 6.5, span: 8.9, loco: 'fly', ride: 'air',
  desc: '能長途飛行的共生座騎，翼膜半透明且帶虹彩，尾端有數條發光尾帶。可騎乘，擅長振翅爬升與長距離滑翔。',
  mv: { cruise: 22, max: 46, min: 9, turn: 1.25, climb: 9, mass: 1, flap: 2.4, glide: .9 },
  pal: { pa: C3(0x3b5a8a), pb: C3(0xd8d0c4), pc: C3(0xb8a8ff), pg: [.5, .7, 1], gi: 1.3, ptype: 1, irid: .9, bump: .7, tr: 1.4 },
  rad: 1.6, eye: [0, .15, .1], mount: [0, .42, .55], ai: 'flyer', pop: { n: 18, group: 1, habitat: 'islands' },
  build(lod) {
    return wyvern(lod, {
      s: 1, front: [[0, 0], [.6, .05], [1.15, .1], [1.55, .28], [1.95, .42], [2.45, .42], [2.95, .3]], tail: [[0, 0], [-.6, -.02], [-1.3, 0], [-2.0, .03], [-2.7, .06], [-3.3, .08]],
      wings: [{ at: 'f1', x: .22, y: .1, z: .95, arm: .95, fore: 1.15, fing: [[2.1, .1], [1.75, .75], [1.3, 1.35]], thick: .09, root: 1.7, glow: .3 }],
      profF: t => { let r = t < .4 ? .26 + .05 * Math.sin(t / .4 * Math.PI) : mix(.13, .1, sstep(.4, .7, t)); if (t > .8) r = mix(r, .02, sstep(.8, 1, t)); return r; },
      profT: t => .2 * (1 - t) + .02, ribbons: 3, ribL: 1.8, eyeX: .08, eyeY: .05, eyeZ: .2,
      crest: [[.04, .08, .05, .12, .25, -.35, .025, .6], [.05, .05, -.05, .14, .15, -.45, .02, .3]], glowF: (t, a) => Math.abs(Math.cos(a)) < .15 && t < .5 ? 1 : 0, keel: .25,
    });
  },
});
/* ── 天空霸主 Veltharon：45～60 m 翼展、四翼（前大後小）、橙紅與藍色翼膜 ── */
regSpecies({
  id: 'veltharon', name: '天空霸主', en: 'Veltharon', cat: '空中巨獸', habitat: '高空、浮空岩柱群', size: 34, span: 52, loco: 'fly',
  desc: '最大的空中掠食者，翼展可達六十公尺。乘著上升氣流盤旋數小時巡視領地，偶爾俯衝到海面抓魚。前翼巨大、後翼較小。',
  mv: { cruise: 30, max: 70, min: 16, turn: .45, climb: 7, mass: 30, flap: .55, glide: .97 },
  pal: { pa: C3(0x6a4a3a), pb: C3(0xc8b4a0), pc: C3(0xe0602a), pg: [.3, .6, 1], gi: 1.2, ptype: 3, irid: .3, bump: 1.6, tr: 1.2 },
  rad: 12, eye: [0, 1, .5], ai: 'apex', pop: { n: 3, group: 1, habitat: 'sky', global: 1 }, lod: { d1: 700, cull: 9000 },
  build(lod) {
    return wyvern(lod, {
      s: 6, front: [[0, 0], [.7, .05], [1.3, .1], [1.75, .22], [2.15, .3], [2.65, .26], [3.1, .1]], tail: [[0, 0], [-.6, -.02], [-1.25, 0], [-1.9, .02], [-2.6, .04], [-3.3, .04]],
      wings: [{ at: 'f1', x: .28, y: .12, z: 1.0, arm: .9, fore: 1.2, fing: [[2.4, .12], [1.9, .8], [1.4, 1.4]], thick: .1, root: 1.5, glow: .5 }, { at: 'pelvis', x: .2, y: .02, z: -.35, arm: .35, fore: .5, fing: [[1.0, .4], [.7, 1.2]], thick: .06, root: .9, glow: .3 }],
      profF: t => { let r = t < .45 ? .32 + .06 * Math.sin(t / .45 * Math.PI) : mix(.2, .16, sstep(.45, .7, t)); if (t > .85) r = mix(r, .03, sstep(.85, 1, t)); return r; },
      profT: t => .24 * (1 - t) + .02, eyeX: .12, eyeY: .08, eyeZ: .25, teeth: 6,
      crest: [[.08, .12, 0, .3, .5, -.6, .05, .4], [.1, .06, -.1, .35, .25, -.75, .04, .2], [.06, .15, .1, .15, .55, -.3, .035, .6]], crestSail: .35, glowF: (t, a) => (Math.cos(a) > .9 && t < .7) ? .8 : 0, keel: .3,
    });
  },
});
/* ── 暮光飛鳥 Rilak：小型、橙紫色翼膜，大群飛行（群體以實例化繪製，個體可化身） ── */
regSpecies({
  id: 'rilak', name: '暮光飛鳥', en: 'Rilak', cat: '飛行生物', habitat: '浮空岩柱群、森林上空', size: .9, span: 1.6, loco: 'fly',
  desc: '成群飛行的小型滑翔者，橙紫色翼膜在黃昏時特別醒目。以花蜜與空中孢子為食，受驚時整群一起起飛轉向。',
  mv: { cruise: 11, max: 22, min: 4, turn: 3.2, climb: 7, mass: .05, flap: 7, glide: .8 },
  pal: { pa: C3(0x5a4a6a), pb: C3(0xe8c8a0), pc: C3(0xff8a3a), pg: [1, .5, .3], gi: 1, ptype: 1, irid: .6, bump: .4, tr: 1.6 },
  rad: .3, eye: [0, .03, .02], ai: 'flyer', swarm: 'bird', pop: { n: 0 },
  build(lod) {
    return wyvern(lod, {
      s: .2, front: [[0, 0], [.6, .05], [1.1, .1], [1.5, .25], [1.85, .3], [2.3, .2]], tail: [[0, 0], [-.7, 0], [-1.4, .02], [-2.0, .04]],
      wings: [{ at: 'f1', x: .25, y: .1, z: .9, arm: .8, fore: 1.0, fing: [[1.8, .2], [1.4, .9], [1.0, 1.5]], thick: .1, root: 1.4 }],
      profF: t => t < .5 ? .28 : mix(.18, .03, sstep(.6, 1, t)), profT: t => .2 * (1 - t) + .04, eyeX: .1, eyeY: .06, eyeZ: .15, ribbons: 2, ribL: 1.2,
    });
  },
});
/* ── 授粉飛蟲 Glimmerwing：四翼、長口器，在花卉之間懸停 ── */
regSpecies({
  id: 'pollinator', name: '授粉飛蟲', en: 'Glimmerwing Pollinator', cat: '昆蟲及微型生物', habitat: '巨木森林花叢', size: .12, span: .16, loco: 'hover',
  desc: '四片透明翅膀的授粉昆蟲，以極高頻率振翅，能在花前懸停，用長口器取食花蜜，夜間翅膀帶有微光。',
  mv: { cruise: 2.5, max: 7, min: 0, turn: 6, climb: 3, mass: .001 },
  pal: { pa: C3(0x2a4a5a), pb: C3(0xd8c060), pc: C3(0xb0f0ff), pg: [.4, 1, .9], gi: 1.5, ptype: 1, irid: 1, bump: .3, tr: 1.8 },
  rad: .05, eye: [0, .006, .01], ai: 'insect', pop: { n: 36, group: 3, habitat: 'flowers' }, lod: { d1: 20, cull: 140 },
  build(lod) {
    const rig = new Rig(); rig.add('thorax', -1, [0, 0, 0]); rig.add('head', 'thorax', [0, .004, .03]); rig.add('abd', 'thorax', [0, 0, -.02]);
    for (const [n, sd, z] of [['wl0', -1, .008], ['wr0', 1, .008], ['wl1', -1, -.008], ['wr1', 1, -.008]]) rig.add(n, 'thorax', [sd * .01, .008, z]);
    const cb = new CB(rig);
    cb.sweep(['head', 'thorax', 'abd', [0, -.004, -.075]], lod ? 6 : 14, lod ? 6 : 10, t => { const r = t < .25 ? .009 : t < .4 ? .006 : .011 * Math.sin(Math.PI * Math.min(1, (t - .35) / .65)) + .002; return [r, r]; }, { col: (t) => [t > .4 ? .7 : 0, 0, 0, 1], aux: (t) => [10, t > .5 && (t * 12 % 1) < .3 ? .6 : 0, 0, 0] });
    cb.rigid('head', g => { g.tube([[0, .002, .04], [0, -.004, .07], [0, -.01, .085]], [.0015, .001, .0005], 4, { col: () => [0, 0, 0, 1], aux: () => [13, 0, 0, 0] }); for (const sd of [-1, 1]) g.blob(1, q => ({ p: [sd * .007 + q[0] * .005, .006 + q[1] * .005, .036 + q[2] * .005], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] })); });
    for (const [n, sd, L, ang] of [['wl0', -1, .075, .15], ['wr0', 1, .075, .15], ['wl1', -1, .06, .55], ['wr1', 1, .06, .55]]) cb.rigid(n, g => { const b = rig.b[rig.i(n)].pos; g.sheet(lod ? 3 : 6, lod ? 2 : 4, (u, v) => { const w = Math.sin(Math.PI * u) * .022 * (1 - u * .4); return { p: [b[0] + sd * u * L, b[1] + u * .01, b[2] - u * L * ang + (v - .5) * w], col: [0, 0, 0, 1], aux: [11, .7, u, v] }; }); });
    return { rig, geo: cb.finish() };
  },
});
/* ── 發光飛蛾 Lumen Moth：寬大半透明的翅膀、發光眼斑與翅脈、羽狀觸角；黃昏後才出來活動 ── */
regSpecies({
  id: 'glowmoth', name: '發光飛蛾', en: 'Lumen Moth', cat: '昆蟲及微型生物', habitat: '巨木森林、花叢（夜間）', size: .3, span: .46, loco: 'hover', noct: 1,
  desc: '翅膀寬大半透明的夜行飛蛾，翅面有會發光的眼斑與翅脈。白天停在林下，黃昏後成群飛出，聚集在發光植物周圍緩慢拍翅。',
  mv: { cruise: 1.3, max: 3.6, min: 0, turn: 3.2, climb: 1.6, mass: .003, hz: 13 },
  pal: { pa: C3(0x3a2e4e), pb: C3(0x9a80c8), pc: C3(0x4a6aa8), pg: [.55, .8, 1], gi: 2.2, ptype: 1, irid: 1, bump: .3, tr: .9 },
  rad: .12, eye: [0, .02, .03], ai: 'insect', pop: { n: 30, group: 3, habitat: 'flowers' }, lod: { d1: 30, cull: 220 },
  build(lod) {
    const rig = new Rig(); rig.add('thorax', -1, [0, 0, 0]); rig.add('head', 'thorax', [0, .006, .035]); rig.add('abd', 'thorax', [0, 0, -.025]);
    for (const [n, sd, z] of [['wl0', -1, .01], ['wr0', 1, .01], ['wl1', -1, -.012], ['wr1', 1, -.012]]) rig.add(n, 'thorax', [sd * .014, .01, z]);
    const cb = new CB(rig);
    cb.sweep(['head', 'thorax', 'abd', [0, -.006, -.11]], lod ? 6 : 14, lod ? 6 : 10, t => { const r = t < .22 ? .014 : t < .38 ? .012 : .017 * Math.sin(Math.PI * Math.min(1, (t - .3) / .7)) + .003; return [r, r]; }, { col: t => [t > .4 ? .6 : .2, 0, 0, 1], aux: t => [9, t > .5 && (t * 10 % 1) < .25 ? .7 : 0, 0, 0] });
    cb.rigid('head', g => {
      for (const sd of [-1, 1]) {
        g.blob(1, q => ({ p: [sd * .009 + q[0] * .007, .008 + q[1] * .007, .045 + q[2] * .007], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] }));
        g.tube([[sd * .005, .014, .048], [sd * .025, .04, .07], [sd * .045, .055, .08]], [.0018, .0014, .0008], 4, { col: () => [0, 0, 0, 1], aux: () => [14, .6, 0, 0] });
        if (!lod) for (let k = 1; k < 6; k++) { const t = k / 6, b = [sd * (.005 + .04 * t), .014 + .041 * t, .048 + .032 * t]; g.tube([b, [b[0] + sd * .008, b[1] + .004, b[2] - .006]], [.0007, .0003], 3, { col: () => [0, 0, 0, 1], aux: () => [14, .6, 0, 0] }); }
      }
    });
    // 前翅寬大、後翅較圓；每片翅膀上一個發光眼斑
    for (const [n, sd, L, sw, ch, fore] of [['wl0', -1, .23, .25, .13, 1], ['wr0', 1, .23, .25, .13, 1], ['wl1', -1, .16, .75, .11, 0], ['wr1', 1, .16, .75, .11, 0]]) cb.rigid(n, g => {
      const b = rig.b[rig.i(n)].pos;
      g.sheet(lod ? 4 : 9, lod ? 3 : 6, (u, v) => { const c = Math.sin(Math.PI * (u * .82 + .18)) * ch * (1 - u * .15); return { p: [b[0] + sd * u * L, b[1] + u * .015 + Math.sin(v * Math.PI) * .004, b[2] - u * L * sw + (v - (fore ? .35 : .5)) * c], col: [0, 0, 0, 1], aux: [11, .85, u, v] }; });
      const ep = [b[0] + sd * L * .62, b[1] + .013, b[2] - L * .62 * sw - (fore ? .012 : 0)], r0 = fore ? .02 : .016;
      g.blob(1, q => ({ p: [ep[0] + q[0] * r0, ep[1] + q[1] * .003, ep[2] + q[2] * r0], col: [0, 0, 0, 1], aux: [3, 1, 0, 0] }));
    });
    return { rig, geo: cb.finish() };
  },
});
/* ── 鯨類共用：流線身體、胸鰭、水平尾鰭、發光紋路 ── */
function cetacean(lod, P) {
  const s = P.s, S = P.spine.map(p => [p[0] * s, p[1] * s]);
  const R = swimRig({ spine: S, root: P.root, fins: P.fins.map(f => ({ z: f.z * s, x: f.x * s, y: f.y * s, len: f.len * s, sweep: f.sweep })) });
  const cb = new CB(R.rig), sides = lod ? 10 : 22;
  const tip = [0, S[0][1], S[0][0]], tail = [0, S[S.length - 1][1], S[S.length - 1][0]];
  // 由根部分兩段掃掠：向頭、向尾
  const frontChain = [...R.fw, tip], backChain = [...R.bw, tail];
  const nF = R.fw.length, nB = R.bw.length, tot = nF + nB;
  cb.sweep(frontChain, lod ? 10 : 26, sides, t => { const g0 = (nF - t * nF) / tot; const r = P.prof(clamp(g0, 0, 1)) * s; return [r * P.wide, r]; }, { col: (t, a) => [sstep(.1, -.6, Math.cos(a)), 0, 0, 1], aux: (t, a) => [9, P.glow ? P.glow((nF - t * nF) / tot, a) : 0, 0, 0], capStart: false, shape: (t, a) => 1 + (P.ventral || 0) * Math.max(0, -Math.cos(a)) * Math.sin(t * 3) });
  cb.sweep(backChain, lod ? 10 : 26, sides, t => { const g0 = (nF + t * nB) / tot; const r = P.prof(clamp(g0, 0, 1)) * s; return [r * P.wide, r]; }, { col: (t, a) => [sstep(.1, -.6, Math.cos(a)), 0, 0, 1], aux: (t, a) => [9, P.glow ? P.glow((nF + t * nB) / tot, a) : 0, 0, 0], capStart: false });
  for (const f of R.fins) cb.membrane([f.a, f.b, f.tip], [[f.pa[0], f.pa[1], f.pa[2] - f.fn.len * .45], [f.pb[0] * 1.05, f.pb[1], f.pb[2] - f.fn.len * .4], [f.tip[0], f.tip[1], f.tip[2] - f.fn.len * .08]], lod ? 3 : 6, lod ? 2 : 4, { aux: (u, v) => [14, .5, u, v], billow: [0, -f.fn.len * .04, 0] });
  // 尾鰭：水平（鯨）
  const lb = R.bw[R.bw.length - 1], lp = R.rig.b[R.rig.i(lb)].pos, F = P.fluke * s;
  for (const sd of [-1, 1]) cb.membrane([lb, tail], [[sd * F * .9, tail[1], tail[2] - F * .25], [sd * F * 1.0, tail[1], tail[2] - F * .55]], lod ? 2 : 4, lod ? 3 : 6, { aux: (u, v) => [14, .4, u, v], billow: [0, F * .03, 0] });
  return { cb, R, s };
}
/* ── 海洋巨鯨 Veilkhar：120～180 m，濾食的鬚板、側腹星點發光紋 ── */
regSpecies({
  id: 'veilkhar', name: '海洋巨鯨', en: 'Veilkhar', cat: '遠洋生物', habitat: '外海、珊瑚礁外緣', size: 150, loco: 'swim',
  desc: '巨大的濾食鯨，體長一百二十到一百八十公尺。緩慢巡游，每隔一段時間浮上海面換氣，偶爾躍出水面。小魚會跟隨在牠周圍。',
  mv: { cruise: 7, max: 16, min: 0, turn: .06, climb: 2, mass: 1e4, swim: 1 },
  pal: { pa: C3(0x2a3a5a), pb: C3(0xb8c4d0), pc: C3(0x3a6aa8), pg: [.4, .7, 1], gi: 1.4, ptype: 2, irid: .4, bump: 2, tr: .6 },
  rad: 20, eye: [0, .1, .3], ai: 'whale', pop: { n: 3, group: 1, habitat: 'ocean', global: 1 }, lod: { d1: 1500, cull: 9000 },
  build(lod) {
    const { cb, R, s } = cetacean(lod, {
      s: 15, spine: [[5.1, .1], [4.4, .25], [3.4, .3], [2.2, .25], [1.0, .2], [-.3, .15], [-1.6, .1], [-2.8, .05], [-3.9, 0], [-4.8, .02]], root: 4,
      fins: [{ z: 2.6, x: .55, y: -.25, len: 1.8, sweep: 1 }], fluke: 1.1, wide: 1.15, ventral: .08,
      prof: g0 => { const t = g0; return t < .08 ? .25 + t * 4 : t < .45 ? .58 + .1 * Math.sin((t - .08) / .37 * Math.PI) : .62 * Math.pow(1 - (t - .45) / .55, 1.3) + .05; },
      glow: (g0, a) => (Math.abs(Math.cos(a) - .2) < .25 && (g0 * 30 % 1) < .45) ? 1 : 0,
    });
    // 鬚板（嘴部的縱褶與發光鬚）
    const hb = R.fw[R.fw.length - 1], hp = R.rig.b[R.rig.i(hb)].pos;
    cb.rigid(hb, g => { for (let k = 0; k < (lod ? 6 : 16); k++) for (const sd of [-1, 1]) { const z = hp[2] - k * 1.4; g.tube([[sd * 4.2, hp[1] - 3, z], [sd * 3.0, hp[1] - 4.6, z - .4]], [.15, .08], 3, { col: () => [1, 0, 0, 1], aux: () => [14, .9, 0, 0] }); } for (const sd of [-1, 1]) g.blob(1, q => ({ p: [sd * 5.2 + q[0] * .6, hp[1] + .5 + q[1] * .6, hp[2] - 6 + q[2] * .6], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] })); });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 雲海巨鯨 Nimbora：180～260 m，背上的巨大氣囊、寬大的半透明鰭，緩慢穿越雲層 ── */
regSpecies({
  id: 'nimbora', name: '雲海巨鯨', en: 'Nimbora', cat: '空中巨獸', habitat: '雲海、高空', size: 220, loco: 'swimAir',
  desc: '靠背上氣囊浮在大氣中的巨獸，以寬大的鰭狀構造在雲海間緩慢划行，過濾空中的浮游生物。整個生態群落常跟隨牠移動。',
  mv: { cruise: 9, max: 18, min: 0, turn: .045, climb: 3, mass: 2e4, swim: 1 },
  pal: { pa: C3(0x4a5a8a), pb: C3(0xd8dce8), pc: C3(0x8ab0ff), pg: [.45, .7, 1], gi: 1.6, ptype: 2, irid: .6, bump: 1.6, tr: 1.2 },
  rad: 30, eye: [0, .1, .3], ai: 'skywhale', pop: { n: 2, group: 1, habitat: 'cloudsea', global: 1 }, lod: { d1: 2000, cull: 14000 },
  build(lod) {
    const { cb, R } = cetacean(lod, {
      s: 22, spine: [[5.0, .2], [4.2, .35], [3.2, .4], [2.0, .35], [.8, .3], [-.5, .2], [-1.7, .12], [-2.8, .06], [-3.8, .02], [-4.6, 0]], root: 4,
      fins: [{ z: 2.2, x: .5, y: -.1, len: 2.6, sweep: 1.3 }, { z: -1.0, x: .4, y: -.05, len: 1.5, sweep: 1.2 }], fluke: 1.3, wide: 1.25,
      prof: g0 => { const t = g0; return t < .07 ? .3 + t * 4 : t < .5 ? .6 + .08 * Math.sin((t - .07) / .43 * Math.PI) : .62 * Math.pow(1 - (t - .5) / .5, 1.4) + .04; },
      glow: (g0, a) => (Math.cos(a) > .8 && (g0 * 24 % 1) < .3) ? 1 : 0,
    });
    // 氣囊：背上一串半透明囊體
    R.fw.slice(0, 3).concat(R.bw.slice(1, 3)).forEach((b, i) => cb.rigid(b, g => { const p = R.rig.b[R.rig.i(b)].pos, r = 4.5 + 2 * Math.sin(i * 1.7); g.blob(lod ? 1 : 2, q => ({ p: [q[0] * r * 1.4, p[1] + 10 + q[1] * r, p[2] + q[2] * r * 1.6], col: [0, 0, 0, 1], aux: [11, .5, .5 + q[1] * .5, 0] })); }));
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 光翼魟魚 Lumenray：25～40 m 翼展，透明發光翼鰭，成群優雅游動 ── */
regSpecies({
  id: 'lumenray', name: '光翼魟魚', en: 'Lumenray', cat: '遠洋生物', habitat: '珊瑚礁外緣、中層海域', size: 18, span: 32, loco: 'swim',
  desc: '翼鰭寬大透明、帶有流動發光紋的魟類，成群在礁區上方滑翔般游動，以頭鰭把浮游生物導入口中。',
  mv: { cruise: 4, max: 11, min: 0, turn: .35, climb: 2, mass: 50, swim: 1, ray: 1 },
  pal: { pa: C3(0x2a3a6a), pb: C3(0xc0c8e8), pc: C3(0x8a9aff), pg: [.5, .6, 1], gi: 2, ptype: 1, irid: .8, bump: .5, tr: 1.6 },
  rad: 6, eye: [0, .5, .3], ai: 'school', pop: { n: 15, group: 3, habitat: 'reefDeep' }, lod: { d1: 400, cull: 3000 },
  build(lod) {
    const s = 3.2, S = [[3.0, 0], [2.2, .05], [1.2, .1], [.2, .08], [-.8, .05], [-1.8, 0], [-3.2, 0], [-5.5, 0]].map(p => [p[0] * s, p[1] * s]);
    const R = swimRig({ spine: S, root: 3, fins: [{ z: 1.2 * s, x: .5 * s, y: 0, len: 4.4 * s, sweep: .55 }] });
    const cb = new CB(R.rig);
    cb.sweep([...R.fw, [0, S[0][1], S[0][0]]], lod ? 6 : 14, lod ? 8 : 14, t => { const r = (.75 - t * .45) * s; return [r * 1.3, r * .45]; }, { col: (t, a) => [sstep(.2, -.6, Math.cos(a)), 0, 0, 1], aux: () => [9, 0, 0, 0], capStart: false });
    cb.sweep([...R.bw, [0, S[S.length - 1][1], S[S.length - 1][0]]], lod ? 8 : 18, lod ? 6 : 10, t => { const r = (.75 * Math.pow(1 - t, 1.8) + .03) * s; return [r * 1.2, r * .5]; }, { col: (t, a) => [sstep(.2, -.6, Math.cos(a)), 0, 0, 1], aux: () => [9, 0, 0, 0], capStart: false });
    for (const f of R.fins) cb.membrane([f.a, f.b, f.tip], [[f.pa[0] * .8, f.pa[1], f.pa[2] - 2.6 * s], [f.pb[0] * .9, f.pb[1], f.pb[2] - 1.6 * s], [f.tip[0], f.tip[1], f.tip[2] - .3 * s]], lod ? 4 : 10, lod ? 3 : 7, { aux: (u, v) => [11, 1, u, v], billow: [0, .1 * s, 0] });
    cb.rigid(R.fw[R.fw.length - 1], g => { for (const sd of [-1, 1]) { g.sheet(3, 2, (u, v) => ({ p: [sd * (.45 + v * .2) * s, -.05 * s, (2.6 + u * .9) * s], col: [0, 0, 0, 1], aux: [14, .5, u, v] })); g.blob(1, q => ({ p: [sd * .55 * s + q[0] * .1 * s, .1 * s + q[1] * .1 * s, 2.4 * s + q[2] * .1 * s], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] })); } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 虹彩礁魚 Reef Stalker：多層魚鰭、條紋，可化身（群體以實例化繪製） ── */
regSpecies({
  id: 'reeffish', name: '虹彩礁魚', en: 'Reef Stalker', cat: '淺海生物', habitat: '珊瑚礁、潟湖', size: .45, loco: 'swim',
  desc: '鮮豔條紋與多層魚鰭的礁區魚類，鱗片能改變反光顏色，成群在珊瑚間穿梭，遇到大型生物會整群閃避。',
  mv: { cruise: 1.2, max: 5, min: 0, turn: 4, climb: 2, mass: .01, swim: 1 },
  pal: { pa: C3(0x1a6aa8), pb: C3(0xf0c040), pc: C3(0xff6a3a), pg: [.3, .8, 1], gi: .8, ptype: 1, irid: 1, bump: .4, tr: 1.2 },
  rad: .1, eye: [0, .02, .03], ai: 'fish', swarm: 'fish', pop: { n: 0 }, lod: { d1: 25, cull: 200 },
  build(lod) {
    const s = .09, S = [[2.5, 0], [1.8, .1], [.8, .15], [-.2, .1], [-1.2, .05], [-2.0, 0], [-2.6, 0]].map(p => [p[0] * s, p[1] * s]);
    const R = swimRig({ spine: S, root: 2, fins: [{ z: .9 * s, x: .25 * s, y: -.2 * s, len: 1.0 * s, sweep: 1 }] }), cb = new CB(R.rig);
    const prof = t => Math.sin(Math.PI * Math.min(1, t * 1.1 + .05)) * .95 * s + .02 * s;
    cb.sweep([...R.fw, [0, S[0][1], S[0][0]]], lod ? 4 : 10, lod ? 6 : 12, t => { const r = prof(.4 - t * .4); return [r * .45, r * 1.3]; }, { col: (t, a) => [sstep(.2, -.6, Math.cos(a)), 0, 0, 1], aux: () => [9, 0, 0, 0], capStart: false });
    cb.sweep([...R.bw, [0, S[S.length - 1][1], S[S.length - 1][0]]], lod ? 4 : 10, lod ? 6 : 12, t => { const r = prof(.4 + t * .6); return [r * .45, r * 1.3]; }, { col: (t, a) => [sstep(.2, -.6, Math.cos(a)), 0, 0, 1], aux: () => [9, 0, 0, 0], capStart: false });
    const tb = R.bw[R.bw.length - 1], tp = [0, S[S.length - 1][1], S[S.length - 1][0]];
    cb.membrane([tb, tp], [[0, tp[1] + 1.1 * s, tp[2] - .9 * s], [0, tp[1] + 1.2 * s, tp[2] - 1.2 * s]], 2, 3, { aux: (u, v) => [14, .3, u, v] });
    cb.membrane([tb, tp], [[0, tp[1] - 1.1 * s, tp[2] - .9 * s], [0, tp[1] - 1.2 * s, tp[2] - 1.2 * s]], 2, 3, { aux: (u, v) => [14, .3, u, v] });
    cb.membrane([R.fw[0], R.bw[1], R.bw[2]], [[0, 1.6 * s, .6 * s], [0, 1.4 * s, -.6 * s], [0, .9 * s, -1.4 * s]], 4, 3, { aux: (u, v) => [14, .2, u, v] });
    for (const f of R.fins) cb.membrane([f.a, f.b, f.tip], [[f.pa[0], f.pa[1], f.pa[2] - .4 * s], [f.pb[0], f.pb[1], f.pb[2] - .4 * s], [f.tip[0], f.tip[1], f.tip[2] - .1 * s]], 2, 2, { aux: (u, v) => [14, .2, u, v] });
    cb.rigid(R.fw[R.fw.length - 1], g => { for (const sd of [-1, 1]) g.blob(1, q => ({ p: [sd * .3 * s + q[0] * .18 * s, .3 * s + q[1] * .18 * s, 1.9 * s + q[2] * .18 * s], col: [0, 0, 0, 1], aux: [12, 0, 0, 0] })); });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 水母共用：傘（收縮推進）＋多條觸手骨鏈 ── */
function jellyBody(lod, s, nT, tl, oral) {
  const rig = new Rig(); rig.add('bell', -1, [0, 0, 0]); const T = [];
  for (let k = 0; k < nT; k++) { const a = k / nT * TAU, r = .82 * s, chain = []; for (let j = 0; j < 5; j++) { const nm = 't' + k + '_' + j; rig.add(nm, j ? 't' + k + '_' + (j - 1) : 'bell', [Math.cos(a) * r * (1 - j * .05), -s * .1 - j * tl * s / 5, Math.sin(a) * r * (1 - j * .05)]); chain.push(nm); } T.push(chain); }
  const cb = new CB(rig);
  cb.rigid('bell', g => {
    g.lathe([[.0, .65 * s], [.35 * s, .6 * s], [.65 * s, .42 * s], [.85 * s, .15 * s], [.92 * s, -.08 * s], [.85 * s, -.12 * s], [.6 * s, .05 * s], [.25 * s, .1 * s], [0, .08 * s]], lod ? 12 : 28, { col: () => [0, 0, 0, 1], aux: (t, a) => [11, .3 + .7 * Math.pow(Math.abs(Math.cos(a * 4)), 8) * (t < .5 ? 1 : 0), Math.min(1, t * 1.6), t] });
    for (let k = 0; k < (oral || 4); k++) { const a = k / (oral || 4) * TAU + .3; g.tube([[0, 0, 0], [Math.cos(a) * .15 * s, -.4 * s, Math.sin(a) * .15 * s], [Math.cos(a) * .1 * s, -.9 * s, Math.sin(a) * .1 * s]], [.08 * s, .06 * s, .02 * s], 5, { col: () => [0, 0, 0, 1], aux: (t) => [14, .5 + .5 * t, 0, 0] }); }
  });
  for (const ch of T) { const tipP = add(rig.b[rig.i(ch[4])].pos, [0, -tl * s / 5, 0]); cb.sweep([...ch, tipP], lod ? 6 : 14, 4, t => { const r = .025 * s * (1 - t * .7); return [r, r]; }, { col: () => [0, 0, 0, 1], aux: (t) => [14, .4 + .6 * t, 0, 0], capStart: false }); }
  return { rig, geo: cb.finish(), T };
}
regSpecies({
  id: 'glassdrifter', name: '玻璃水母', en: 'Glassdrifter', cat: '淺海生物', habitat: '潟湖、珊瑚礁、外海表層', size: 1.6, loco: 'drift',
  desc: '近乎透明的鐘形水母，靠傘的收縮推進，細長觸手帶有藍紫色冷光，隨海流漂浮。',
  mv: { cruise: .5, max: 1.6, min: 0, turn: .8, climb: 1, mass: .5, pulse: 1.2 },
  pal: { pa: C3(0x8ab0ff), pb: C3(0xf0e0ff), pc: C3(0xb8c8ff), pg: [.55, .5, 1], gi: 2.4, ptype: 1, irid: 1, bump: 0, tr: 2, jelly: 1 },
  rad: .7, eye: [0, -.2, 0], ai: 'drifter', pop: { n: 40, group: 6, habitat: 'reef' },
  build(lod) { return jellyBody(lod, 1, 8, 3.2, 4); },
});
regSpecies({
  id: 'nemeth', name: '浮空水母', en: 'Nemeth Sky Jelly', cat: '飛行生物', habitat: '浮空岩柱群周圍', size: 1.4, loco: 'driftAir',
  desc: '以充氣的傘狀氣囊漂浮在空中的水母狀生物，緩慢升降，濾食空中浮游生物，夜晚群聚時發出粉紫色光芒。',
  mv: { cruise: .7, max: 2, min: 0, turn: .6, climb: 1, mass: .3, pulse: .8 },
  pal: { pa: C3(0xd8a0ff), pb: C3(0xfff0f8), pc: C3(0xffb0e8), pg: [1, .5, .9], gi: 2.4, ptype: 1, irid: 1, bump: 0, tr: 2, jelly: 1 },
  rad: .7, eye: [0, -.2, 0], ai: 'drifter', pop: { n: 40, group: 6, habitat: 'islandsAir' },
  build(lod) { return jellyBody(lod, 1.1, 10, 2.6, 3); },
});
/* ── 人形探索者（玩家） ── */
regSpecies({
  id: 'human', name: '探索者', en: 'Explorer', cat: '玩家', habitat: '—', size: 1.85, loco: 'walk', hidden: 1,
  desc: '穿著輕型探勘服的探索者。', mv: { walk: 1.6, trot: 3.2, run: 6, sprint: 8.5, turn: 8, accel: 12, hip: 1.0, stride: .85, swim: 1.6, amphib: 1 },
  pal: { pa: C3(0x3a4450), pb: C3(0xc8b8a0), pc: C3(0x6aa0c0), pg: [.4, .9, 1], gi: 1, ptype: 0, irid: 0, bump: .3, tr: .2 },
  rad: .35, eye: [0, 0, 0], gait: 'biped',
  build(lod) { return { rig: HUMAN_RIG, geo: humanMesh(lod) }; },
});
