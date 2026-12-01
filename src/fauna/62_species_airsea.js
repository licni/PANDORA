/* ───────── fauna：空中與海洋物種 ─────────
   翼龍類共用 wyvern() 建模（翼展、頸長、頭冠、尾帶、四翼等參數不同 → 剪影完全不同），
   鯨類共用 cetacean()，水母共用 jellyBody()。 */
function wyvern(lod, P) {
  const s = P.s, D = P.D, rng = mulberry(P.seed || 9);
  const o = { front: P.front.map(p => [p[0] * s, p[1] * s]), tail: P.tail.map(p => [p[0] * s, p[1] * s]) };
  o.wings = P.wings.map(W => ({ at: W.at, x: W.x * s, y: W.y * s, z: W.z * s, arm: W.arm * s, fore: W.fore * s, fing: W.fing.map(f => [f[0] * s, f[1]]), thick: W.thick * s, rootLen: W.root * s, glow: W.glow, mem: W.mem, mem2: W.mem2 }));
  const R = wingRig(o), cb = new CB(R.rig), sides = lod ? 8 : 16;
  const fl = o.front[o.front.length - 1], tl = o.tail[o.tail.length - 1];
  const F = new Body(cb, [...R.fr, [0, fl[1], fl[0]]], lod ? 10 : 30, sides, t => { const r = P.profF(t) * s; return [r * (P.flat || 1), r]; }, { D, shape: (t, a) => 1 + (P.keel || 0) * Math.max(0, -Math.cos(a)) * (t < .4 ? 1 : 0), capStart: false, irid: .5 });
  const T = new Body(cb, [...R.tl, [0, tl[1], tl[0]]], lod ? 8 : 20, lod ? 6 : 10, t => { const r = P.profT(t) * s; return [r, r * (P.tailH || 1)]; }, { D, capStart: false, irid: .5 });
  wingMesh(R, o, lod, cb, D);
  if (!lod) {
    spots(F, D, rng, P.spots || 70, { t0: .03, t1: .78, mask: (t, a) => Math.cos(a) > -.4 ? 1 : 0, size: .016 * s * (P.spotK || 1), kind: (i) => i % 6 ? 'lumen' : 'pulse' });
    spots(T, D, rng, (P.spots || 70) * .4 | 0, { t0: .02, t1: .9, mask: (t, a) => Math.cos(a) > -.2 ? 1 : 0, size: .012 * s * (P.spotK || 1) });
    nerveNet(F, D, rng, { t0: .04, t1: .5, r: .006 * s, a0: 1.2, da: .35, segs: 2 });
    dorsalRibs(T, D, P.tailRibs || 6, .05, .75, .005 * s, { a1: 1.1, kind: 'nerve' });
    nerve(F, D, u => [mix(.02, .8, u), 0], 24, .006 * s, { kind: 'lumen', mode: 1, str: 2.4 });
  }
  // 後腿：收在腹下的長腿與彎爪
  const legP = P.legs || { x: .12, len: .75 };
  cb.rigid('pelvis', g => { for (const sd of [-1, 1]) {
    const h = [sd * legP.x * s, -.05 * s, -.1 * s], k = [sd * (legP.x + .07) * s, -.25 * s, -.32 * s], a = [sd * (legP.x + .04) * s, -.3 * s, -.62 * s], f = [sd * (legP.x + .04) * s, -.34 * s, -legP.len * s];
    g.tube([h, k, a, f], (t, i) => [.07, .05, .033, .022][i] * s, lod ? 5 : 8, { col: (t, an, p) => pigment(D, p, .5, 1.3, { noAcc: 1 }), aux: () => [15, 0, .5, 0] });
    if (!lod) for (let j = 0; j < 3; j++) { const d = norm([sd * (j - 1) * .45, -.25, -1]), p1 = add(f, scl(d, .1 * s)), p2 = add(p1, [0, -.05 * s, -.02 * s]); g.tube([f, p1], t => .014 * s * (1 - t * .3), 5, { col: () => [...scl(D.d, .6), .7], aux: () => [15, 0, .5, 0] }); spike(g, [p1, add(p1, add(scl(d, .05 * s), [0, -.02 * s, 0])), add(p2, scl(d, .03 * s))], .011 * s, 4, [...D.k, 1], [15, 0, .3, 0]); }
  } });
  // 尾帶：半透明發光長條（翼膜材質），沿邊緣有光點
  if (P.ribbons) { const tb = R.tl[R.tl.length - 1], tp = o.tail[o.tail.length - 1]; for (let k = 0; k < P.ribbons; k++) { const a = (k - (P.ribbons - 1) / 2) * .35; cb.membrane([tb, [0, tp[1], tp[0]]], [[Math.sin(a) * P.ribL * s * .5, tp[1] - .02 * s, tp[0] - P.ribL * s * .6], [Math.sin(a) * P.ribL * s, tp[1] - .05 * s, tp[0] - P.ribL * s]], lod ? 2 : 4, lod ? 3 : 8, { col: () => [...lerp3(D.mem, D.g, .25), 1], aux: (u, v) => [17, 1.3, u, v] }); } }
  // 頭部：多層眼睛、下顎與牙、頭冠（角質棘＋發光線）、冠帆
  const head = R.fr[R.fr.length - 1], hp = R.rig.b[R.rig.i(head)].pos;
  headKit(cb, F, D, rng, lod, { bone: head, eye: { t: P.eyeT || .86, a: P.eyeA || 1.05, r: (P.eyeR || .045) * s, fwd: .7, warm: P.warm === undefined ? .5 : P.warm }, jaw: { t0: P.jawT || .84, w: (P.jawW || .07) * s, open: (P.open || .02) * s, teeth: lod ? 0 : (P.teeth || 0), tl: .05 * s } });
  cb.rigid(head, g => {
    for (const sd of [-1, 1]) (P.crest || []).forEach((c, i) => {
      const b = [sd * c[0] * s, hp[1] + c[1] * s, hp[2] + c[2] * s], e = [sd * c[3] * s, hp[1] + c[4] * s, hp[2] + c[5] * s];
      spike(g, [b, lerp3(b, e, .5), e], c[6] * s, lod ? 4 : 6, [...lerp3(D.k, D.d, .3), 1], [15, 0, .35, .3]);
      if (!lod && c[7]) g.tube([add(b, [0, c[6] * s * .7, 0]), add(lerp3(b, e, .5), [0, c[6] * s * .45, 0]), add(lerp3(b, e, .92), [0, c[6] * s * .1, 0])], t => c[6] * s * .22 * (1 - t * .6), 3, { col: () => [...D.glow(i % 2 ? 'pulse' : 'lumen'), 1], aux: (t) => [16, 2 + c[7] * 2, 1, t + i * .3] });
    });
    if (P.crestSail) g.sheet(6, 4, (u, v) => ({ p: [0, hp[1] + .1 * s + v * P.crestSail * s * (1 - u * .6), hp[2] - u * P.crestSail * s * 1.6], col: [...lerp3(D.mem, D.g, .2), 1], aux: [17, 1.2, u, v] }));
  });
  return { rig: R.rig, geo: cb.finish(), R };
}
const D_VAERUN = dpal(0x335681, 0xbca282, 0x60defc, { nf: 2.2 }), D_VELTH = dpal(0x56332a, 0xe9a56d, 0x51b7ff, { nf: .5, bands: 8, bandK: .4 }), D_RILAK = dpal(0x364969, 0xffbe75, 0x7ff6ff, { nf: 12 });
/* ── 翼龍座騎 Vaerun：6～9 m 翼展、修長頭部、半透明虹彩翼膜、多條尾帶 ── */
regSpecies({
  id: 'vaerun', name: '翼龍座騎', en: 'Vaerun', cat: '飛行生物', habitat: '浮空岩柱群、峭壁', size: 6.5, span: 8.9, loco: 'fly', ride: 'air',
  desc: '能長途飛行的共生座騎，翼膜半透明且帶虹彩，尾端有數條發光尾帶。可騎乘，擅長振翅爬升與長距離滑翔。',
  mv: { cruise: 22, max: 46, min: 9, turn: 1.25, climb: 9, mass: 1, flap: 2.4, glide: .9 },
  pal: palOf(D_VAERUN, { gi: 1.5, irid: .9, bump: .7, tr: .7 }),
  rad: 1.6, eye: [0, .15, .1], mount: [0, .42, .55], ai: 'flyer', pop: { n: 18, group: 1, habitat: 'islands' },
  build(lod) {
    return wyvern(lod, {
      D: D_VAERUN, seed: 11, spots: 80, eyeR: .042, teeth: 4, open: .025, legs: { x: .12, len: .82 },
      s: 1, front: [[0, 0], [.6, .05], [1.15, .1], [1.55, .28], [1.95, .42], [2.45, .42], [2.95, .3]], tail: [[0, 0], [-.6, -.02], [-1.3, 0], [-2.0, .03], [-2.7, .06], [-3.3, .08]],
      wings: [{ at: 'f1', x: .22, y: .1, z: .95, arm: .95, fore: 1.15, fing: [[2.1, .1], [1.75, .75], [1.3, 1.35]], thick: .09, root: 1.7, glow: .3 }],
      profF: t => { let r = t < .4 ? .26 + .05 * Math.sin(t / .4 * Math.PI) : mix(.13, .1, sstep(.4, .7, t)); if (t > .8) r = mix(r, .02, sstep(.8, 1, t)); return r; },
      profT: t => .2 * (1 - t) + .02, ribbons: 3, ribL: 1.8,
      crest: [[.04, .08, .05, .12, .25, -.35, .025, .6], [.05, .05, -.05, .14, .15, -.45, .02, .3], [.03, .1, .12, .06, .2, -.15, .016, .8]], keel: .25,
    });
  },
});
/* ── 天空霸主 Veltharon：45～60 m 翼展、四翼（前大後小）、橙紅與藍色翼膜 ── */
regSpecies({
  id: 'veltharon', name: '天空霸主', en: 'Veltharon', cat: '空中巨獸', habitat: '高空、浮空岩柱群', size: 34, span: 52, loco: 'fly',
  desc: '最大的空中掠食者，翼展可達六十公尺。乘著上升氣流盤旋數小時巡視領地，偶爾俯衝到海面抓魚。前翼巨大、後翼較小。',
  mv: { cruise: 30, max: 70, min: 16, turn: .45, climb: 7, mass: 30, flap: .55, glide: .97 },
  pal: palOf(D_VELTH, { gi: 1.5, irid: .35, bump: 1.6, tr: 1.2 }),
  rad: 12, eye: [0, 1, .5], ai: 'apex', pop: { n: 3, group: 1, habitat: 'sky', global: 1 }, lod: { d1: 700, cull: 9000 },
  build(lod) {
    return wyvern(lod, {
      D: D_VELTH, seed: 12, spots: 110, spotK: .8, eyeR: .04, teeth: 9, open: .05, jawW: .08, warm: .9, legs: { x: .14, len: .78 }, tailRibs: 9,
      s: 6, front: [[0, 0], [.7, .05], [1.3, .1], [1.75, .22], [2.15, .3], [2.65, .26], [3.1, .1]], tail: [[0, 0], [-.6, -.02], [-1.25, 0], [-1.9, .02], [-2.6, .04], [-3.3, .04]],
      wings: [{ at: 'f1', x: .28, y: .12, z: 1.0, arm: .9, fore: 1.2, fing: [[2.4, .12], [1.9, .8], [1.4, 1.4]], thick: .1, root: 1.5, glow: 1, mem: HEXC(0xc8481e), mem2: HEXC(0xe9a56d) }, { at: 'pelvis', x: .2, y: .02, z: -.35, arm: .35, fore: .5, fing: [[1.0, .4], [.7, 1.2]], thick: .06, root: .9, glow: 1.2, mem: HEXC(0x2a5a9a), mem2: HEXC(0x51b7ff) }],
      profF: t => { let r = t < .45 ? .32 + .06 * Math.sin(t / .45 * Math.PI) : mix(.2, .16, sstep(.45, .7, t)); if (t > .85) r = mix(r, .03, sstep(.85, 1, t)); return r; },
      profT: t => .24 * (1 - t) + .02,
      crest: [[.08, .12, 0, .3, .5, -.6, .05, .4], [.1, .06, -.1, .35, .25, -.75, .04, .2], [.06, .15, .1, .15, .55, -.3, .035, .6]], crestSail: .35, keel: .3,
    });
  },
});
/* ── 暮光飛鳥 Rilak：小型、橙紫色翼膜，大群飛行（群體以實例化繪製，個體可化身） ── */
regSpecies({
  id: 'rilak', name: '暮光飛鳥', en: 'Rilak', cat: '飛行生物', habitat: '浮空岩柱群、森林上空', size: .9, span: 1.6, loco: 'fly',
  desc: '成群飛行的小型滑翔者，橙紫色翼膜在黃昏時特別醒目。以花蜜與空中孢子為食，受驚時整群一起起飛轉向。',
  mv: { cruise: 11, max: 22, min: 4, turn: 3.2, climb: 7, mass: .05, flap: 7, glide: .8 },
  pal: palOf(D_RILAK, { gi: 1.4, irid: .6, bump: .4, tr: 1.6 }),
  rad: .3, eye: [0, .03, .02], ai: 'flyer', swarm: 'bird', pop: { n: 0 },
  build(lod) {
    return wyvern(lod, {
      D: D_RILAK, seed: 13, spots: 40, spotK: 1.4, eyeR: .06, legs: { x: .1, len: .6 },
      s: .2, front: [[0, 0], [.6, .05], [1.1, .1], [1.5, .25], [1.85, .3], [2.3, .2]], tail: [[0, 0], [-.7, 0], [-1.4, .02], [-2.0, .04]],
      wings: [{ at: 'f1', x: .25, y: .1, z: .9, arm: .8, fore: 1.0, fing: [[1.8, .2], [1.4, .9], [1.0, 1.5]], thick: .1, root: 1.4, glow: 1.2, mem: HEXC(0xd8703a), mem2: HEXC(0x8a5ad8) }],
      profF: t => t < .5 ? .28 : mix(.18, .03, sstep(.6, 1, t)), profT: t => .2 * (1 - t) + .04, ribbons: 2, ribL: 1.2,
    });
  },
});
/* ── 昆蟲共用：頭、胸、腹一條身體（烘焙體色＋腹節發光環）、大複眼、翅膀為烘焙翼膜 ── */
function insectBody(rig, lod, D, o) {
  const cb = new CB(rig), rng = mulberry(o.seed || 21);
  const B = new Body(cb, ['head', 'thorax', 'abd', o.tip], lod ? 6 : 18, lod ? 6 : 12, o.prof, { D, irid: .8, rough: .35, shape: (t, a) => 1 + (t > .4 ? .12 * Math.pow(Math.abs(Math.sin((t - .4) * 32)), 3) : 0) });
  if (!lod) {
    for (let k = 0; k < o.rings; k++) { const t = mix(.5, .92, k / Math.max(1, o.rings - 1)); for (const sd of [-1, 1]) nerve(B, D, u => [t, sideA(sd, mix(.15, 2.2, u))], 8, o.ringR, { kind: k % 2 ? 'lumen' : 'pulse', mode: 0, ph: k * .3, str: 2.4 }); }
    spots(B, D, rng, o.spots || 16, { t0: .15, t1: .45, size: o.ringR * 2.2, mask: (t, a) => Math.cos(a) > 0 ? 1 : 0 });
  }
  return { cb, B };
}
// 翅膀：前緣翅脈（角質）＋烘焙翼膜；shape(u)＝翅寬
function insectWing(cb, rig, n, sd, L, sweep, chord, fore, D, lod, o = {}) {
  cb.rigid(n, g => {
    const b = rig.b[rig.i(n)].pos, mc = o.mem || D.mem, mc2 = o.mem2 || lerp3(D.mem, D.v, .5);
    const P = (u, v) => { const c = Math.sin(Math.PI * (u * .82 + .18)) * chord * (1 - u * .15); return [b[0] + sd * u * L, b[1] + u * L * .06 + Math.sin(v * Math.PI) * chord * .03, b[2] - u * L * sweep + (v - (fore ? .3 : .5)) * c]; };
    g.sheet(lod ? 4 : 12, lod ? 3 : 7, (u, v) => ({ p: P(u, v), col: [...lerp3(mc, mc2, sat(u * .8 + v * .3)), 1], aux: [17, o.glow || 1, u, v] }));
    if (!lod) { const lead = []; for (let i = 0; i <= 8; i++) lead.push(add(P(i / 8, 0), [0, .0006, 0])); g.tube(lead, t => L * .012 * (1 - t * .7), 3, { col: () => [...scl(D.d, .7), 1], aux: () => [15, 0, .35, .4] }); }
    if (o.eyespot && !lod) { const ep = add(P(.62, .55), [0, L * .01, 0]), r0 = chord * (fore ? .2 : .17); dome(g, ep, [0, 1, 0], r0, r0, r0 * .15, [...D.glow('pulse'), 1], [16, 2.6, 0, fore ? .2 : .7], null, null, 10); dome(g, add(ep, [0, L * .004, 0]), [0, 1, 0], r0 * .55, r0 * .55, r0 * .1, [...D.glow('lumen'), 1], [16, 3.4, 0, fore ? .2 : .7], null, null, 8); dome(g, add(ep, [0, -L * .004, 0]), [0, -1, 0], r0, r0, r0 * .15, [...D.glow('pulse'), 1], [16, 2.6, 0, fore ? .2 : .7], null, null, 10); }
  });
}
/* ── 授粉飛蟲 Glimmerwing：四翼、長口器、大複眼、腹節發光環，在花卉之間懸停 ── */
const D_POLL = dpal(0x2a4a5a, 0xd8c060, 0x7bffe1, { nf: 60 });
regSpecies({
  id: 'pollinator', name: '授粉飛蟲', en: 'Glimmerwing Pollinator', cat: '昆蟲及微型生物', habitat: '巨木森林花叢', size: .12, span: .16, loco: 'hover',
  desc: '四片透明翅膀的授粉昆蟲，以極高頻率振翅，能在花前懸停，用長口器取食花蜜。腹部一節節的發光環在夜間像小燈籠。',
  mv: { cruise: 2.5, max: 7, min: 0, turn: 6, climb: 3, mass: .001 },
  pal: palOf(D_POLL, { gi: 1.8, irid: 1, bump: .3, tr: 1.8, pc: HEXC(0xb0f0ff) }),
  rad: .05, eye: [0, .006, .01], ai: 'insect', pop: { n: 36, group: 3, habitat: 'flowers' }, lod: { d1: 20, cull: 140 },
  build(lod) {
    const D = D_POLL, rig = new Rig(); rig.add('thorax', -1, [0, 0, 0]); rig.add('head', 'thorax', [0, .004, .03]); rig.add('abd', 'thorax', [0, 0, -.02]);
    for (const [n, sd, z] of [['wl0', -1, .008], ['wr0', 1, .008], ['wl1', -1, -.008], ['wr1', 1, -.008]]) rig.add(n, 'thorax', [sd * .01, .008, z]);
    const { cb } = insectBody(rig, lod, D, { tip: [0, -.004, -.075], prof: t => { const r = t < .25 ? .009 : t < .4 ? .006 : .011 * Math.sin(Math.PI * Math.min(1, (t - .35) / .65)) + .002; return [r, r]; }, rings: 4, ringR: .0011, spots: 10 });
    cb.rigid('head', g => {
      spike(g, [[0, .002, .04], [0, -.004, .07], [0, -.01, .085]], .0016, 4, [...D.k, 1], [15, 0, .3, 0]);
      for (const sd of [-1, 1]) { if (lod) ellip(g, [sd * .007, .006, .036], [.005, .005, .005], [.02, .02, .03, 1], [12, 0, 0, 0], 0); else eye(g, D, [sd * .0065, .006, .035], [sd, .2, .5], .0045, { brow: false, warm: .1, irisK: 1.6 });
        if (!lod) g.tube([[sd * .003, .009, .04], [sd * .01, .02, .05], [sd * .016, .025, .052]], t => .0007, 3, { col: () => [...D.glow('lumen'), 1], aux: (t) => [16, 2 * t, 1, t] }); }
    });
    for (const [n, sd, L, ang, fore] of [['wl0', -1, .075, .15, 1], ['wr0', 1, .075, .15, 1], ['wl1', -1, .06, .55, 0], ['wr1', 1, .06, .55, 0]]) insectWing(cb, rig, n, sd, L, ang, .022, fore, D, lod, { mem: HEXC(0x9ae8f0), mem2: HEXC(0xd8c060), glow: .8 });
    return { rig, geo: cb.finish() };
  },
});
/* ── 發光飛蛾 Lumen Moth：寬大半透明的翅膀、雙層發光眼斑、羽狀發光觸角；黃昏後才出來活動 ── */
const D_MOTH = dpal(0x494077, 0xd59afa, 0x9ad2ff, { nf: 40 });
regSpecies({
  id: 'glowmoth', name: '發光飛蛾', en: 'Lumen Moth', cat: '昆蟲及微型生物', habitat: '巨木森林、花叢（夜間）', size: .3, span: .46, loco: 'hover', noct: 1,
  desc: '翅膀寬大半透明的夜行飛蛾，翅面有會發光的眼斑與翅脈，觸角像發光的羽毛。白天停在林下，黃昏後成群飛出，聚集在發光植物周圍緩慢拍翅。',
  mv: { cruise: 1.3, max: 3.6, min: 0, turn: 3.2, climb: 1.6, mass: .003, hz: 13 },
  pal: palOf(D_MOTH, { gi: 2, irid: 1, bump: .3, tr: .9 }),
  rad: .12, eye: [0, .02, .03], ai: 'insect', pop: { n: 30, group: 3, habitat: 'flowers' }, lod: { d1: 30, cull: 220 },
  build(lod) {
    const D = D_MOTH, rig = new Rig(); rig.add('thorax', -1, [0, 0, 0]); rig.add('head', 'thorax', [0, .006, .035]); rig.add('abd', 'thorax', [0, 0, -.025]);
    for (const [n, sd, z] of [['wl0', -1, .01], ['wr0', 1, .01], ['wl1', -1, -.012], ['wr1', 1, -.012]]) rig.add(n, 'thorax', [sd * .014, .01, z]);
    const { cb } = insectBody(rig, lod, D, { tip: [0, -.006, -.11], prof: t => { const r = t < .22 ? .014 : t < .38 ? .013 : .017 * Math.sin(Math.PI * Math.min(1, (t - .3) / .7)) + .003; return [r, r]; }, rings: 5, ringR: .0016, spots: 18 });
    cb.rigid('head', g => {
      for (const sd of [-1, 1]) {
        if (lod) ellip(g, [sd * .009, .008, .045], [.007, .007, .007], [.02, .02, .03, 1], [12, 0, 0, 0], 0); else eye(g, D, [sd * .0085, .008, .044], [sd, .3, .6], .0065, { brow: false, warm: .05, irisK: 1.8 });
        // 羽狀觸角：主軸＋兩側細羽（發光）
        const ax = [[sd * .005, .014, .048], [sd * .025, .04, .07], [sd * .045, .055, .08]];
        g.tube(ax, t => .0017 * (1 - t * .5), 4, { col: () => [...scl(D.d, .8), 1], aux: () => [15, 0, .4, .3] });
        if (!lod) for (let k = 1; k < 8; k++) { const t = k / 8, bb = crPoint(ax, t); for (const up of [-1, 1]) g.tube([bb, add(bb, [sd * .004, up * .006 * (1 - t * .5), -.007])], u => .0006, 3, { col: () => [...D.glow('lumen'), 1], aux: (u) => [16, 1.5 + u * 1.5, 1, t + u * .2] }); }
      }
    });
    for (const [n, sd, L, sw, ch, fore] of [['wl0', -1, .23, .25, .13, 1], ['wr0', 1, .23, .25, .13, 1], ['wl1', -1, .16, .75, .11, 0], ['wr1', 1, .16, .75, .11, 0]]) insectWing(cb, rig, n, sd, L, sw, ch, fore, D, lod, { eyespot: 1, glow: 1.1, mem: HEXC(0x5a4a98), mem2: HEXC(0xd59afa) });
    return { rig, geo: cb.finish() };
  },
});
/* ── 鯨類共用：流線身體（烘焙體色）、胸鰭、水平尾鰭（烘焙鰭膜）、側腹星點與神經紋、多層眼睛、喉部縱褶 ── */
function cetacean(lod, P) {
  const s = P.s, D = P.D, rng = mulberry(P.seed || 31), S = P.spine.map(p => [p[0] * s, p[1] * s]);
  const R = swimRig({ spine: S, root: P.root, fins: P.fins.map(f => ({ z: f.z * s, x: f.x * s, y: f.y * s, len: f.len * s, sweep: f.sweep })) });
  const cb = new CB(R.rig), sides = lod ? 10 : 24;
  const tip = [0, S[0][1], S[0][0]], tail = [0, S[S.length - 1][1], S[S.length - 1][0]];
  const nF = R.fw.length, nB = R.bw.length, tot = nF + nB;
  const gF = t => (nF - t * nF) / tot, gB = t => (nF + t * nB) / tot;   // 局部 t → 全身 0（頭）～1（尾）
  const pf = t => { const r = P.prof(clamp(t, 0, 1)) * s; return [r * P.wide, r]; };
  const F = new Body(cb, [...R.fw, tip], lod ? 10 : 28, sides, t => pf(gF(t)), { D, capStart: false, irid: .5, shape: (t, a) => 1 + (P.ventral || 0) * Math.max(0, -Math.cos(a)) * Math.sin(t * 3), pigO: { bias: .15 } });
  const Bk = new Body(cb, [...R.bw, tail], lod ? 10 : 28, sides, t => pf(gB(t)), { D, capStart: false, irid: .5, pigO: { bias: .15 } });
  const mc = P.mem || lerp3(D.d, D.g, .2), mc2 = P.mem2 || lerp3(D.v, D.g, .25);
  for (const f of R.fins) cb.membrane([f.a, f.b, f.tip], [[f.pa[0], f.pa[1], f.pa[2] - f.fn.len * .45], [f.pb[0] * 1.05, f.pb[1], f.pb[2] - f.fn.len * .4], [f.tip[0], f.tip[1], f.tip[2] - f.fn.len * .08]], lod ? 3 : 8, lod ? 2 : 5, { col: (u, v) => [...lerp3(mc, mc2, v), 1], aux: (u, v) => [17, P.finGlow || .8, u, v], billow: [0, -f.fn.len * .04, 0] });
  // 尾鰭：水平（鯨）
  const lb = R.bw[R.bw.length - 1], Fl = P.fluke * s;
  for (const sd of [-1, 1]) cb.membrane([lb, tail], [[sd * Fl * .9, tail[1], tail[2] - Fl * .25], [sd * Fl * 1.0, tail[1], tail[2] - Fl * .55]], lod ? 2 : 5, lod ? 3 : 8, { col: (u, v) => [...lerp3(mc, mc2, v * .6), 1], aux: (u, v) => [17, P.finGlow || .8, u, v], billow: [0, Fl * .03, 0] });
  if (!lod) {
    const L = (P.spine[0][0] - P.spine[P.spine.length - 1][0]) * s;
    for (const B of [F, Bk]) {
      spots(B, D, rng, P.spots || 160, { t0: .03, t1: .97, size: L * .0035, mask: (t, a) => { const c = Math.cos(a); return c < -.55 ? 0 : Math.abs(c - .1) < .45 ? 1 : .3; }, kind: (i) => i % 9 ? 'lumen' : 'pulse', str: 2.6 });
      for (const sd of [-1, 1]) for (let j = 0; j < 2; j++) nerve(B, D, u => [mix(.04, .96, u), sideA(sd, 1.25 + j * .3 + .08 * Math.sin(u * 17 + j))], 40, L * .0016, { kind: j ? 'nerve' : 'lumen', mode: 1, ph: j * .5, str: 2.4 });
    }
    // 喉部縱褶：腹側一排暗色長紋
    for (let k = -4; k <= 4; k++) nerve(F, D, u => [mix(.55, .97, u), Math.PI + k * .13], 12, L * .002, { kind: 'nerve', mode: 0, str: .0, ph: 0 });
  }
  return { cb, R, s, F, Bk, rng };
}
/* ── 海洋巨鯨 Veilkhar：120～180 m，濾食的鬚板、側腹星點與流動的神經紋 ── */
const D_VEIL = dpal(0x163d66, 0x729db7, 0x46e5ff, { nf: .08, bands: 0 }), D_NIMB = dpal(0x2d4976, 0xb1beca, 0x7dd8ff, { nf: .05 });
regSpecies({
  id: 'veilkhar', name: '海洋巨鯨', en: 'Veilkhar', cat: '遠洋生物', habitat: '外海、珊瑚礁外緣', size: 150, loco: 'swim',
  desc: '巨大的濾食鯨，體長一百二十到一百八十公尺。側腹佈滿星點般的發光器官，兩條神經紋的光沿身體緩緩流動。緩慢巡游，每隔一段時間浮上海面換氣，偶爾躍出水面，小魚會跟隨在牠周圍。',
  mv: { cruise: 7, max: 16, min: 0, turn: .06, climb: 2, mass: 1e4, swim: 1 },
  pal: palOf(D_VEIL, { gi: 1.6, irid: .4, bump: 2, tr: .6 }),
  rad: 20, eye: [0, .1, .3], ai: 'whale', pop: { n: 3, group: 1, habitat: 'ocean', global: 1 }, lod: { d1: 1500, cull: 9000 },
  build(lod) {
    const { cb, R, F } = cetacean(lod, {
      D: D_VEIL, seed: 41, spots: 200, s: 15, spine: [[5.1, .1], [4.4, .25], [3.4, .3], [2.2, .25], [1.0, .2], [-.3, .15], [-1.6, .1], [-2.8, .05], [-3.9, 0], [-4.8, .02]], root: 4,
      fins: [{ z: 2.6, x: .55, y: -.25, len: 1.8, sweep: 1 }], fluke: 1.1, wide: 1.15, ventral: .08,
      prof: g0 => { const t = g0; return t < .08 ? .25 + t * 4 : t < .45 ? .58 + .1 * Math.sin((t - .08) / .37 * Math.PI) : .62 * Math.pow(1 - (t - .45) / .55, 1.3) + .05; },
    });
    const hb = R.fw[R.fw.length - 1], rng = mulberry(42);
    headKit(cb, F, D_VEIL, rng, lod, { bone: hb, eye: { t: .78, a: 1.75, r: 1.3, fwd: .3, warm: .2 } });
    // 鬚板：嘴角兩側垂下的發光鬚（濾食構造）
    cb.rigid(hb, g => { for (let k = 0; k < (lod ? 6 : 18); k++) for (const sd of [-1, 1]) { const s0 = F.at(mix(.8, .98, k / 17), sideA(sd, 2.25)); g.tube([s0.p, add(s0.p, [sd * .3, -1.4, -.3]), add(s0.p, [sd * .5, -2.4, -.7])], t => .14 * (1 - t * .6), 4, { col: () => [...D_VEIL.glow('lumen'), 1], aux: (t) => [16, .6 + t * 1.6, 1, k * .1 + t] }); } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 雲海巨鯨 Nimbora：180～260 m，背上一串半透明氣囊（內有發光器官）、寬大的鰭，緩慢穿越雲層 ── */
regSpecies({
  id: 'nimbora', name: '雲海巨鯨', en: 'Nimbora', cat: '空中巨獸', habitat: '雲海、高空', size: 220, loco: 'swimAir',
  desc: '靠背上一串氣囊浮在大氣中的巨獸，氣囊半透明、內部的發光器官隨呼吸明滅。以寬大的鰭狀構造在雲海間緩慢划行，過濾空中的浮游生物，整個生態群落常跟隨牠移動。',
  mv: { cruise: 9, max: 18, min: 0, turn: .045, climb: 3, mass: 2e4, swim: 1 },
  pal: palOf(D_NIMB, { gi: 1.8, irid: .6, bump: 1.6, tr: 1.2 }),
  rad: 30, eye: [0, .1, .3], ai: 'skywhale', pop: { n: 2, group: 1, habitat: 'cloudsea', global: 1 }, lod: { d1: 2000, cull: 14000 },
  build(lod) {
    const D = D_NIMB, { cb, R, F, Bk } = cetacean(lod, {
      D, seed: 51, spots: 220, finGlow: 1.1, s: 22, spine: [[5.0, .2], [4.2, .35], [3.2, .4], [2.0, .35], [.8, .3], [-.5, .2], [-1.7, .12], [-2.8, .06], [-3.8, .02], [-4.6, 0]], root: 4,
      fins: [{ z: 2.2, x: .5, y: -.1, len: 2.6, sweep: 1.3 }, { z: -1.0, x: .4, y: -.05, len: 1.5, sweep: 1.2 }], fluke: 1.3, wide: 1.25,
      prof: g0 => { const t = g0; return t < .07 ? .3 + t * 4 : t < .5 ? .6 + .08 * Math.sin((t - .07) / .43 * Math.PI) : .62 * Math.pow(1 - (t - .5) / .5, 1.4) + .04; },
    });
    const hb = R.fw[R.fw.length - 1], rng = mulberry(52);
    headKit(cb, F, D, rng, lod, { bone: hb, eye: { t: .8, a: 1.7, r: 1.6, fwd: .3, warm: .15 } });
    // 氣囊：背上一串半透明囊體，內含發光器官
    const sacs = [[F, .15], [F, .38], [F, .6], [Bk, .12], [Bk, .3]];
    sacs.forEach(([B, t], i) => { const sf = B.at(t, 0), r = 9 + 3 * Math.sin(i * 1.7);
      cb.rigid(sf.j[0], g => { const c = add(sf.p, [0, r * .7, 0]);
        g.blob(lod ? 1 : 2, q => ({ p: add(c, [q[0] * r * 1.3, q[1] * r, q[2] * r * 1.5]), col: [...lerp3(lerp3(D.d, D.g, .12), D.v, .25 + q[1] * .2), 1], aux: [17, .9, .5 + Math.atan2(q[2], q[0]) / TAU, .5 + q[1] * .5] }));
        // 囊壁上的發光器官：沿經線排列的光點
        if (!lod) for (let k = 0; k < 10; k++) for (let j = 1; j < 5; j++) { const a = k / 10 * TAU + i, e = j / 5 * 1.2 - .1, q = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], p = add(c, [q[0] * r * 1.3, q[1] * r, q[2] * r * 1.5]); dome(g, p, norm([q[0] / 1.3, q[1], q[2] / 1.5]), r * .05, r * .08, r * .02, [...D.glow((k + j) % 4 ? 'lumen' : 'pulse'), 1], [16, 2.2, (k + j) % 4 ? 0 : 2, k * .1 + j * .03 + i * .2], null, null, 5); }
      }); });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 光翼魟魚 Lumenray：25～40 m 翼展，半透明翼鰭上的點列與人字紋發光，成群優雅游動 ── */
const D_LRAY = dpal(0x283776, 0xa476d9, 0x6adeff, { nf: .5 });
regSpecies({
  id: 'lumenray', name: '光翼魟魚', en: 'Lumenray', cat: '遠洋生物', habitat: '珊瑚礁外緣、中層海域', size: 18, span: 32, loco: 'swim',
  desc: '翼鰭寬大透明、帶有點列與人字形發光紋的魟類，成群在礁區上方滑翔般游動，以頭鰭把浮游生物導入口中。',
  mv: { cruise: 4, max: 11, min: 0, turn: .35, climb: 2, mass: 50, swim: 1, ray: 1 },
  pal: palOf(D_LRAY, { gi: 1.7, irid: .8, bump: .5, tr: 1.1 }),
  rad: 6, eye: [0, .5, .3], ai: 'school', pop: { n: 15, group: 3, habitat: 'reefDeep' }, lod: { d1: 400, cull: 3000 },
  build(lod) {
    const D = D_LRAY, rng = mulberry(61), s = 3.2, S = [[3.0, 0], [2.2, .05], [1.2, .1], [.2, .08], [-.8, .05], [-1.8, 0], [-3.2, 0], [-5.5, 0]].map(p => [p[0] * s, p[1] * s]);
    const R = swimRig({ spine: S, root: 3, fins: [{ z: 1.2 * s, x: .5 * s, y: 0, len: 4.4 * s, sweep: .55 }] });
    const cb = new CB(R.rig);
    const F = new Body(cb, [...R.fw, [0, S[0][1], S[0][0]]], lod ? 6 : 18, lod ? 8 : 18, t => { const r = (.75 - t * .45) * s; return [r * 1.3, r * .45]; }, { D, capStart: false, irid: .6 });
    const Bt = new Body(cb, [...R.bw, [0, S[S.length - 1][1], S[S.length - 1][0]]], lod ? 8 : 22, lod ? 6 : 10, t => { const r = (.75 * Math.pow(1 - t, 1.8) + .03) * s; return [r * 1.2, r * .5]; }, { D, capStart: false, irid: .6 });
    const mc = lerp3(D.d, D.g, .18), mc2 = lerp3(D.v, D.g, .2);
    for (const f of R.fins) cb.membrane([f.a, f.b, f.tip], [[f.pa[0] * .8, f.pa[1], f.pa[2] - 2.6 * s], [f.pb[0] * .9, f.pb[1], f.pb[2] - 1.6 * s], [f.tip[0], f.tip[1], f.tip[2] - .3 * s]], lod ? 4 : 14, lod ? 3 : 9, { col: (u, v) => [...lerp3(mc, mc2, sat(v * .8 + u * .2)), 1], aux: (u, v) => [17, 1.4, u, v], billow: [0, .1 * s, 0] });
    if (!lod) {
      spots(F, D, rng, 50, { t0: .05, t1: .9, size: .05 * s, mask: (t, a) => Math.cos(a) > .2 ? 1 : 0 });
      spots(Bt, D, rng, 30, { t0: .02, t1: .9, size: .035 * s, mask: (t, a) => Math.cos(a) > 0 ? 1 : 0, kind: () => 'pulse' });
      nerve(Bt, D, u => [u * .98, 0], 30, .02 * s, { kind: 'lumen', mode: 1, str: 3 });
    }
    // 頭鰭與眼
    cb.rigid(R.fw[R.fw.length - 1], g => { for (const sd of [-1, 1]) {
      g.sheet(lod ? 3 : 6, lod ? 2 : 3, (u, v) => ({ p: [sd * (.45 + v * .2) * s, -.05 * s + Math.sin(u * 3) * .04 * s, (2.6 + u * .9) * s], col: [...lerp3(mc, D.g, .2), 1], aux: [17, 1, u, v] }));
      if (lod) ellip(g, [sd * .55 * s, .1 * s, 2.4 * s], [.1 * s, .1 * s, .1 * s], [.02, .02, .03, 1], [12, 0, 0, 0], 0); else eye(g, D, [sd * .55 * s, .08 * s, 2.4 * s], [sd, .5, .4], .08 * s, { warm: .2 });
    } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 虹彩礁魚 Reef Stalker：橙色身體配青色條紋、多層魚鰭、大眼，可化身（群體以實例化繪製） ── */
const D_REEF = dpal(0x655046, 0xff9c49, 0x65ffd8, { nf: 30, bands: 5, bandK: .7 });
regSpecies({
  id: 'reeffish', name: '虹彩礁魚', en: 'Reef Stalker', cat: '淺海生物', habitat: '珊瑚礁、潟湖', size: .45, loco: 'swim',
  desc: '鮮豔條紋與多層魚鰭的礁區魚類，鱗片能改變反光顏色，成群在珊瑚間穿梭，遇到大型生物會整群閃避。',
  mv: { cruise: 1.2, max: 5, min: 0, turn: 4, climb: 2, mass: .01, swim: 1 },
  pal: palOf(D_REEF, { gi: 1.2, irid: 1, bump: .4, tr: 1.2 }),
  rad: .1, eye: [0, .02, .03], ai: 'fish', swarm: 'fish', pop: { n: 0 }, lod: { d1: 25, cull: 200 },
  build(lod) {
    const D = D_REEF, rng = mulberry(71), s = .09, S = [[2.5, 0], [1.8, .1], [.8, .15], [-.2, .1], [-1.2, .05], [-2.0, 0], [-2.6, 0]].map(p => [p[0] * s, p[1] * s]);
    const R = swimRig({ spine: S, root: 2, fins: [{ z: .9 * s, x: .25 * s, y: -.2 * s, len: 1.0 * s, sweep: 1 }] }), cb = new CB(R.rig);
    const prof = t => Math.sin(Math.PI * Math.min(1, t * 1.1 + .05)) * .95 * s + .02 * s;
    const pig = (t, a, p) => { const c = pigment(D, p, t, a, { bias: .3 }), st = sstep(.55, .75, Math.sin(p[2] / s * 2.2 + Math.cos(a) * .6) * .5 + .5); return [...lerp3(c.slice(0, 3), lerp3(D.g, [.1, .3, .5], .4), st * .8), c[3]]; };
    const F = new Body(cb, [...R.fw, [0, S[0][1], S[0][0]]], lod ? 4 : 12, lod ? 6 : 14, t => { const r = prof(.4 - t * .4); return [r * .45, r * 1.3]; }, { capStart: false, col: pig, irid: .9 });
    const Bt = new Body(cb, [...R.bw, [0, S[S.length - 1][1], S[S.length - 1][0]]], lod ? 4 : 12, lod ? 6 : 14, t => { const r = prof(.4 + t * .6); return [r * .45, r * 1.3]; }, { capStart: false, col: pig, irid: .9 });
    const fc = (u, v) => [...lerp3(HEXC(0xff7a2a), D.g, v * .7), 1], tb = R.bw[R.bw.length - 1], tp = [0, S[S.length - 1][1], S[S.length - 1][0]];
    cb.membrane([tb, tp], [[0, tp[1] + 1.1 * s, tp[2] - .9 * s], [0, tp[1] + 1.2 * s, tp[2] - 1.2 * s]], 2, 4, { col: fc, aux: (u, v) => [17, .8, u, v] });
    cb.membrane([tb, tp], [[0, tp[1] - 1.1 * s, tp[2] - .9 * s], [0, tp[1] - 1.2 * s, tp[2] - 1.2 * s]], 2, 4, { col: fc, aux: (u, v) => [17, .8, u, v] });
    cb.membrane([R.fw[0], R.bw[1], R.bw[2]], [[0, 1.6 * s, .6 * s], [0, 1.4 * s, -.6 * s], [0, .9 * s, -1.4 * s]], 5, 3, { col: fc, aux: (u, v) => [17, .8, u, v] });
    cb.membrane([R.bw[1], R.bw[2], R.bw[3]], [[0, -1.1 * s, -.2 * s], [0, -1.0 * s, -1.0 * s], [0, -.6 * s, -1.6 * s]], 4, 2, { col: fc, aux: (u, v) => [17, .8, u, v] });
    for (const f of R.fins) cb.membrane([f.a, f.b, f.tip], [[f.pa[0], f.pa[1], f.pa[2] - .4 * s], [f.pb[0], f.pb[1], f.pb[2] - .4 * s], [f.tip[0], f.tip[1], f.tip[2] - .1 * s]], 2, 2, { col: fc, aux: (u, v) => [17, .6, u, v] });
    if (!lod) { spots(F, D, rng, 14, { size: .05 * s, mask: (t, a) => Math.abs(Math.sin(a)) > .6 ? 1 : 0 }); nerve(Bt, D, u => [u * .95, 1.57], 10, .02 * s, { kind: 'lumen', mode: 1 }); nerve(Bt, D, u => [u * .95, -1.57], 10, .02 * s, { kind: 'lumen', mode: 1 }); }
    cb.rigid(R.fw[R.fw.length - 1], g => { for (const sd of [-1, 1]) { if (lod) ellip(g, [sd * .3 * s, .3 * s, 1.9 * s], [.18 * s, .18 * s, .18 * s], [.02, .02, .03, 1], [12, 0, 0, 0], 0); else eye(g, D, [sd * .28 * s, .3 * s, 1.9 * s], [sd, .1, .35], .17 * s, { brow: false, warm: .7 }); } });
    return { rig: R.rig, geo: cb.finish(), R };
  },
});
/* ── 水母共用：半透明的傘（收縮推進）＋傘內發光的輻管與生殖腺＋多條掛著光珠的觸手骨鏈＋褶狀口腕 ── */
function jellyBody(lod, s, nT, tl, oral, D) {
  const rig = new Rig(); rig.add('bell', -1, [0, 0, 0]); const T = [], rng = mulberry(81 + nT);
  for (let k = 0; k < nT; k++) { const a = k / nT * TAU, r = .82 * s, chain = []; for (let j = 0; j < 5; j++) { const nm = 't' + k + '_' + j; rig.add(nm, j ? 't' + k + '_' + (j - 1) : 'bell', [Math.cos(a) * r * (1 - j * .05), -s * .1 - j * tl * s / 5, Math.sin(a) * r * (1 - j * .05)]); chain.push(nm); } T.push(chain); }
  const cb = new CB(rig), prof = [[.0, .65], [.35, .6], [.65, .42], [.85, .15], [.92, -.08], [.85, -.12], [.6, .05], [.25, .1], [0, .08]];
  cb.rigid('bell', g => {
    g.lathe(prof.map(q => [q[0] * s, q[1] * s]), lod ? 12 : 32, { col: (t, a) => [...lerp3(D.mem, D.v, sat(t * 1.4) * .6), 1], aux: (t, a) => [11, .3 + .7 * Math.pow(Math.abs(Math.cos(a * 4)), 8) * (t < .5 ? 1 : 0), Math.min(1, t * 1.6), t] });
    if (!lod) {
      // 傘面上的發光輻管與四葉生殖腺（著色器讓它們跟著傘一起收縮）
      for (let k = 0; k < 8; k++) { const a = k / 8 * TAU, pts = []; for (let i = 0; i <= 10; i++) { const q = crPoint(prof.slice(0, 5), .06 + i / 10 * .62); pts.push([Math.cos(a) * q[0] * s * 1.015 + Math.cos(a) * .006 * s, q[1] * s + .006 * s, Math.sin(a) * q[0] * s * 1.015 + Math.sin(a) * .006 * s]); } g.tube(pts, t => .011 * s * (1 - t * .4), 3, { col: () => [...D.glow(k % 2 ? 'lumen' : 'pulse'), 1], aux: (t) => [16, 1.5, 1, t + k * .1] }); }
      for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + .4, c = [Math.cos(a) * .2 * s, .62 * s, Math.sin(a) * .2 * s]; dome(g, c, norm([Math.cos(a) * .25, 1, Math.sin(a) * .25]), .1 * s, .07 * s, .02 * s, [...D.glow('pulse'), 1], [16, 1.3, 0, k * .25], null, null, 8, [Math.cos(a), 0, Math.sin(a)]); }
    }
    // 褶狀口腕：螺旋扭轉的長膜
    for (let k = 0; k < (oral || 4); k++) { const a = k / (oral || 4) * TAU + .3;
      g.sheet(lod ? 3 : 10, 2, (u, v) => { const y = -u * 1.1 * s, w = (.13 * (1 - u * .6) + .02) * s, tw = a + u * 4 + (v - .5) * 1.6, r0 = .1 * s * (1 - u * .4); return { p: [Math.cos(a) * r0 + Math.cos(tw) * w * (v - .5) * 2, y + Math.sin(v * Math.PI) * .03 * s, Math.sin(a) * r0 + Math.sin(tw) * w * (v - .5) * 2], col: [...lerp3(D.mem, D.g, .3 + u * .3), 1], aux: [17, 1, u, v] }; }); }
  });
  for (const ch of T) { const tipP = add(rig.b[rig.i(ch[4])].pos, [0, -tl * s / 5, 0]); const B = new Body(cb, [...ch, tipP], lod ? 6 : 16, 4, t => { const r = .025 * s * (1 - t * .7); return [r, r]; }, { capStart: false, col: () => [...lerp3(D.mem, D.g, .4), 1], aux: (t) => [14, .4 + .6 * t, 0, 0] });
    if (!lod) for (let i = 0; i < 7; i++) { const sf = B.at(.08 + i * .13, 0); dome(cb.g, sf.p, sf.n, .03 * s, .03 * s, .03 * s, [...D.glow(i % 3 ? 'lumen' : 'pulse'), 1], [16, 2.4, 0, rng()], sf.j, sf.w, 5); } }
  return { rig, geo: cb.finish(), T };
}
const D_GLASS = dpal(0x3a5a8f, 0x8f95d5, 0xa7eaff), D_NEMETH = dpal(0x4849b5, 0xe993e9, 0x9efaff);
regSpecies({
  id: 'glassdrifter', name: '玻璃水母', en: 'Glassdrifter', cat: '淺海生物', habitat: '潟湖、珊瑚礁、外海表層', size: 1.6, loco: 'drift',
  desc: '近乎透明的鐘形水母，靠傘的收縮推進，傘內的輻管與四葉生殖腺透出藍白色冷光，細長觸手上掛著一顆顆光珠，隨海流漂浮。',
  mv: { cruise: .5, max: 1.6, min: 0, turn: .8, climb: 1, mass: .5, pulse: 1.2 },
  pal: palOf(D_GLASS, { gi: 1.2, irid: 1, bump: 0, tr: .6, jelly: 1, pc: HEXC(0x34508a) }),
  rad: .7, eye: [0, -.2, 0], ai: 'drifter', pop: { n: 40, group: 6, habitat: 'reef' },
  build(lod) { return jellyBody(lod, 1, 8, 3.2, 4, D_GLASS); },
});
regSpecies({
  id: 'nemeth', name: '浮空水母', en: 'Nemeth Sky Jelly', cat: '飛行生物', habitat: '浮空岩柱群周圍', size: 1.4, loco: 'driftAir',
  desc: '以充氣的傘狀氣囊漂浮在空中的水母狀生物，緩慢升降，濾食空中浮游生物。傘內發光的輻管與觸手上的光珠在夜晚群聚時發出粉紫色光芒。',
  mv: { cruise: .7, max: 2, min: 0, turn: .6, climb: 1, mass: .3, pulse: .8 },
  pal: palOf(D_NEMETH, { gi: 1.2, irid: 1, bump: 0, tr: .6, jelly: 1, pc: HEXC(0x5a3aa8) }),
  rad: .7, eye: [0, -.2, 0], ai: 'drifter', pop: { n: 40, group: 6, habitat: 'islandsAir' },
  build(lod) { return jellyBody(lod, 1.1, 10, 2.6, 3, D_NEMETH); },
});
/* ── 人形探索者（玩家） ── */
regSpecies({
  id: 'human', name: '探索者', en: 'Explorer', cat: '玩家', habitat: '—', size: 1.85, loco: 'walk', hidden: 1,
  desc: '穿著輕型探勘服的探索者。', mv: { walk: 1.6, trot: 3.2, run: 6, sprint: 8.5, turn: 8, accel: 12, hip: 1.0, stride: .85, swim: 1.6, amphib: 1 },
  pal: { pa: C3(0x3a4450), pb: C3(0xc8b8a0), pc: C3(0x6aa0c0), pg: [.4, .9, 1], gi: 1, ptype: 0, irid: 0, bump: .3, tr: .2 },
  rad: .35, eye: [0, 0, 0], gait: 'biped',
  build(lod) { return { rig: HUMAN_RIG, geo: humanMesh(lod) }; },
});
