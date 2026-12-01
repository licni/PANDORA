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
  rad: 1.6, eye: [0, .15, .1], mount: [0, .88, .3], ai: 'flyer', pop: { n: 8, group: 1, habitat: 'islands' },
  glb: 'vaerun', // 資產 vaerun 原始 Z 長 2.66 → 配合 size 6.5 的縮放係數 6.5/2.66
  build(lod) { return glbBuild('vaerun', 2.444); },
});
/* ── 天空霸主 Veltharon：45～60 m 翼展、四翼（前大後小）、橙紅與藍色翼膜 ── */
regSpecies({
  id: 'veltharon', name: '天空霸主', en: 'Veltharon', cat: '空中巨獸', habitat: '高空、浮空岩柱群', size: 34, span: 52, loco: 'fly',
  desc: '最大的空中掠食者，翼展可達六十公尺。乘著上升氣流盤旋數小時巡視領地，偶爾俯衝到海面抓魚。前翼巨大、後翼較小。',
  mv: { cruise: 30, max: 70, min: 16, turn: .45, climb: 7, mass: 30, flap: .55, glide: .97 },
  pal: { pa: C3(0x6a4a3a), pb: C3(0xc8b4a0), pc: C3(0xe0602a), pg: [.3, .6, 1], gi: 1.2, ptype: 3, irid: .3, bump: 1.6, tr: 1.2 },
  rad: 12, eye: [0, 1, .5], ai: 'apex', pop: { n: 3, group: 1, habitat: 'sky', global: 1 }, lod: { d1: 700, cull: 9000 },
  glb: 'veltharon', // 資產 veltharon 原始 Z 長 2.39 → 配合 size 34 的縮放係數 34/2.39
  build(lod) { return glbBuild('veltharon', 14.23); },
});
/* ── 暮光飛鳥 Rilak：小型、橙紫色翼膜，大群飛行（群體以實例化繪製，個體可化身） ── */
regSpecies({
  id: 'rilak', name: '暮光飛鳥', en: 'Rilak', cat: '飛行生物', habitat: '浮空岩柱群、森林上空', size: .9, span: 1.6, loco: 'fly',
  desc: '成群飛行的小型滑翔者，橙紫色翼膜在黃昏時特別醒目。以花蜜與空中孢子為食，受驚時整群一起起飛轉向。',
  mv: { cruise: 11, max: 22, min: 4, turn: 3.2, climb: 7, mass: .05, flap: 7, glide: .8 },
  pal: { pa: C3(0x5a4a6a), pb: C3(0xe8c8a0), pc: C3(0xff8a3a), pg: [1, .5, .3], gi: 1, ptype: 1, irid: .6, bump: .4, tr: 1.6 },
  rad: .3, eye: [0, .03, .02], ai: 'flyer', swarm: 'bird', pop: { n: 0 },
  glb: 'rilak', // 資產 rilak 原始 Z 長 1.79 → 配合 size .9 的縮放係數 .9/1.79
  build(lod) { return glbBuild('rilak', 0.503); },
});
/* ── 授粉飛蟲 Glimmerwing：四翼、長口器，在花卉之間懸停 ── */
regSpecies({
  id: 'pollinator', name: '授粉飛蟲', en: 'Glimmerwing Pollinator', cat: '昆蟲及微型生物', habitat: '巨木森林花叢', size: .12, span: .16, loco: 'hover',
  desc: '四片透明翅膀的授粉昆蟲，以極高頻率振翅，能在花前懸停，用長口器取食花蜜，夜間翅膀帶有微光。',
  mv: { cruise: 2.5, max: 7, min: 0, turn: 6, climb: 3, mass: .001 },
  pal: { pa: C3(0x2a4a5a), pb: C3(0xd8c060), pc: C3(0xb0f0ff), pg: [.4, 1, .9], gi: 1.5, ptype: 1, irid: 1, bump: .3, tr: 1.8 },
  rad: .05, eye: [0, .006, .01], ai: 'insect', pop: { n: 14, group: 1, habitat: 'flowers' }, lod: { d1: 20, cull: 140 },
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
  glb: 'veilkhar', // 資產 veilkhar 原始 Z 長 2.85 → 配合 size 150 的縮放係數 150/2.85
  build(lod) { return glbBuild('veilkhar', 52.63); },
});
/* ── 雲海巨鯨 Nimbora：180～260 m，背上的巨大氣囊、寬大的半透明鰭，緩慢穿越雲層 ── */
regSpecies({
  id: 'nimbora', name: '雲海巨鯨', en: 'Nimbora', cat: '空中巨獸', habitat: '雲海、高空', size: 220, loco: 'swimAir',
  desc: '靠背上氣囊浮在大氣中的巨獸，以寬大的鰭狀構造在雲海間緩慢划行，過濾空中的浮游生物。整個生態群落常跟隨牠移動。',
  mv: { cruise: 9, max: 18, min: 0, turn: .045, climb: 3, mass: 2e4, swim: 1 },
  pal: { pa: C3(0x4a5a8a), pb: C3(0xd8dce8), pc: C3(0x8ab0ff), pg: [.45, .7, 1], gi: 1.6, ptype: 2, irid: .6, bump: 1.6, tr: 1.2 },
  rad: 30, eye: [0, .1, .3], ai: 'skywhale', pop: { n: 2, group: 1, habitat: 'cloudsea', global: 1 }, lod: { d1: 2000, cull: 14000 },
  glb: 'nimbora', // 資產 nimbora 原始 Z 長 3.01 → 配合 size 220 的縮放係數 220/3.01
  build(lod) { return glbBuild('nimbora', 73.09); },
});
/* ── 光翼魟魚 Lumenray：25～40 m 翼展，透明發光翼鰭，成群優雅游動 ── */
regSpecies({
  id: 'lumenray', name: '光翼魟魚', en: 'Lumenray', cat: '遠洋生物', habitat: '珊瑚礁外緣、中層海域', size: 18, span: 32, loco: 'swim',
  desc: '翼鰭寬大透明、帶有流動發光紋的魟類，成群在礁區上方滑翔般游動，以頭鰭把浮游生物導入口中。',
  mv: { cruise: 4, max: 11, min: 0, turn: .35, climb: 2, mass: 50, swim: 1, ray: 1 },
  pal: { pa: C3(0x2a3a6a), pb: C3(0xc0c8e8), pc: C3(0x8a9aff), pg: [.5, .6, 1], gi: 2, ptype: 1, irid: .8, bump: .5, tr: 1.6 },
  rad: 6, eye: [0, .5, .3], ai: 'school', pop: { n: 6, group: 3, habitat: 'reefDeep' }, lod: { d1: 400, cull: 3000 },
  glb: 'lumenray', // 資產 lumenray 原始 Z 長 2.15 → 配合 size 18 的縮放係數 18/2.15
  build(lod) { return glbBuild('lumenray', 8.37); },
});
/* ── 虹彩礁魚 Reef Stalker：多層魚鰭、條紋，可化身（群體以實例化繪製） ── */
regSpecies({
  id: 'reeffish', name: '虹彩礁魚', en: 'Reef Stalker', cat: '淺海生物', habitat: '珊瑚礁、潟湖', size: .45, loco: 'swim',
  desc: '鮮豔條紋與多層魚鰭的礁區魚類，鱗片能改變反光顏色，成群在珊瑚間穿梭，遇到大型生物會整群閃避。',
  mv: { cruise: 1.2, max: 5, min: 0, turn: 4, climb: 2, mass: .01, swim: 1 },
  pal: { pa: C3(0x1a6aa8), pb: C3(0xf0c040), pc: C3(0xff6a3a), pg: [.3, .8, 1], gi: .8, ptype: 1, irid: 1, bump: .4, tr: 1.2 },
  rad: .1, eye: [0, .02, .03], ai: 'fish', swarm: 'fish', pop: { n: 0 }, lod: { d1: 25, cull: 200 },
  glb: 'reefstalker', // 資產 reefstalker 原始 Z 長 1.33 → 配合 size .45 的縮放係數 .45/1.33
  build(lod) { return glbBuild('reefstalker', 0.338); },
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
  rad: .7, eye: [0, -.2, 0], ai: 'drifter', pop: { n: 16, group: 4, habitat: 'reef' },
  glb: 'glassdrifter', // 資產 glassdrifter 原始 Y 高 1.55（鐘＋觸手的垂直範圍）→ 配合 size 1.6 的縮放係數 1.6/1.55
  build(lod) { return glbBuild('glassdrifter', 1.032); },
});
regSpecies({
  id: 'nemeth', name: '浮空水母', en: 'Nemeth Sky Jelly', cat: '飛行生物', habitat: '浮空岩柱群周圍', size: 1.4, loco: 'driftAir',
  desc: '以充氣的傘狀氣囊漂浮在空中的水母狀生物，緩慢升降，濾食空中浮游生物，夜晚群聚時發出粉紫色光芒。',
  mv: { cruise: .7, max: 2, min: 0, turn: .6, climb: 1, mass: .3, pulse: .8 },
  pal: { pa: C3(0xd8a0ff), pb: C3(0xfff0f8), pc: C3(0xffb0e8), pg: [1, .5, .9], gi: 2.4, ptype: 1, irid: 1, bump: 0, tr: 2, jelly: 1 },
  rad: .7, eye: [0, -.2, 0], ai: 'drifter', pop: { n: 14, group: 5, habitat: 'islandsAir' },
  glb: 'nemeth', // 資產 nemeth 原始 Y 高 1.31（囊體＋觸鬚的垂直範圍）→ 配合 size 1.4 的縮放係數 1.4/1.31
  build(lod) { return glbBuild('nemeth', 1.069); },
});
/* ── 人形探索者（玩家） ── */
regSpecies({
  id: 'human', name: '探索者', en: 'Explorer', cat: '玩家', habitat: '—', size: 1.85, loco: 'walk', hidden: 1,
  desc: '穿著輕型探勘服的探索者。', mv: { walk: 1.6, trot: 3.2, run: 6, sprint: 8.5, turn: 8, accel: 12, hip: 1.0, stride: .85, swim: 1.6, amphib: 1 },
  pal: { pa: C3(0x3a4450), pb: C3(0xc8b8a0), pc: C3(0x6aa0c0), pg: [.4, .9, 1], gi: 1, ptype: 0, irid: 0, bump: .3, tr: .2 },
  rad: .35, eye: [0, 0, 0], gait: 'biped',
  build(lod) { return { rig: HUMAN_RIG, geo: humanMesh(lod) }; },
});
