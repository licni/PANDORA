/* ───────── fauna：生物設計工具組（體色、發光點、神經紋、甲片、背帆、多層眼睛、牙、腳爪） ─────────
   所有裝飾都「長在身體表面上」：Body 記錄掃掠身體的每一圈截面與蒙皮權重，裝飾取樣表面點時一併繼承權重，
   所以發光點、神經紋、甲片、背帆會跟著脊椎彎曲，不會漂在身體外面。
   材質類別（aux.x）：15 烘焙體色（col.rgb＝體色，aux.y＝發光量，aux.z＝粗糙度，aux.w＝虹彩）、
   16 發光體（col.rgb＝光色，aux.y＝強度，aux.z＝節奏 0 呼吸／1 沿神經流動／2 閃爍，aux.w＝相位）、
   17 烘焙翼膜（col.rgb＝膜色，翅脈、點列、人字紋在著色器裡依 uv 畫出）。
   座標：模型空間 +z 向前、+y 向上、+x 向左右，單位公尺。 */
const HEXC = h => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255].map(x => x * x);
// 光色：Lumen 冰藍、Nerve 青、Pulse 洋紅、Lantern 琥珀（再和物種強調色混合）
const GLOWC = { lumen: [.72, .95, 1], nerve: [.32, .83, 1], pulse: [.93, .24, 1], lantern: [1, .6, .24] };
// 物種配色：d 背色、v 腹色、g 強調（發光）色；k 角質（爪、牙、角）
function dpal(d, v, g, o = {}) {
  const P = { d: HEXC(d), v: HEXC(v), g: HEXC(g), k: HEXC(o.k || 0x8a7a66), nf: o.nf || 3, bands: o.bands || 0, bandK: o.bandK === undefined ? .45 : o.bandK, acc: o.acc === undefined ? .25 : o.acc };
  P.glow = kind => lerp3(GLOWC[kind] || GLOWC.lumen, P.g, kind === 'lumen' ? .62 : .35).map(x => Math.min(1, x));
  P.mem = lerp3(scl(P.d, .55), P.g, .07);   // 翼膜底色（深，發光細節交給著色器的點列與人字紋）
  return P;
}
// 體色：背深腹淺＋斑駁＋背側橫紋＋稀疏強調色；col.a＝環境遮蔽（腹側、下方較暗）
function pigment(D, p, t, a, o = {}) {
  const ca = Math.cos(a), nf = (o.nf || D.nf);
  const n1 = vnoise3(p[0] * nf + 37, p[1] * nf + 19, p[2] * nf + 11, 3), n2 = vnoise3(p[0] * nf * 3.3, p[1] * nf * 3.3, p[2] * nf * 3.3, 9);
  const f = .5 + .5 * Math.sin(p[2] * nf * 4.5 + Math.sin(p[0] * nf * 1.8 + p[1] * nf * .7) * 2.7);
  const belly = sstep(-.3, -.88, ca + (o.bias || 0)) * .78;
  let c = lerp3(D.d, D.v, sat(belly + .2 * f * belly + .18 * (n1 - .5)));
  if (D.bands || o.bands) { const b = sstep(.62, .9, Math.sin(t * (o.bands || D.bands) * TAU + n1 * 4.5) * .5 + .5) * (1 - belly); c = lerp3(c, scl(D.d, .42), b * (o.bandK === undefined ? D.bandK : o.bandK)); }
  const ac = o.noAcc ? 0 : Math.pow(Math.max(0, Math.sin(p[2] * nf * 2 + Math.cos(p[1] * nf * 1.2) + p[0] * nf * .7)), 9) * D.acc * (1 - belly);
  c = lerp3(c, D.g, ac);
  c = scl(c, .84 + .3 * n2);
  if (o.tint) c = lerp3(c, o.tint, o.tintK || .3);
  return [c[0], c[1], c[2], .42 + .58 * sstep(-1, .35, ca)];
}
/* ── 可查詢表面的掃掠身體 ── */
class Body {
  // 與 CB.sweep 相同的參數；o.pig(t,a,p) → 體色，o.glowFn(t,a) → 發光量，o.rough、o.irid
  constructor(cb, chain, n, sides, prof, o = {}) {
    this.cb = cb; this.prof = prof; this.shapeF = o.shape; this.n = n;
    const P = cb.chainPath(chain, n); this.P = P; this.F = [];
    let N = norm(o.up || [0, 1, 0]); const m = P.length;
    for (let k = 0; k < m; k++) {
      const T = norm(sub(P[Math.min(k + 1, m - 1)].p, P[Math.max(k - 1, 0)].p)), d = dot(N, T);
      N = norm([N[0] - T[0] * d, N[1] - T[1] * d, N[2] - T[2] * d]); this.F.push({ p: P[k].p, T, N, B: cross(T, N) });
    }
    const D = o.D;
    cb.sweep(chain, n, sides, prof, { shape: o.shape, up: o.up, capStart: o.capStart, capEnd: o.capEnd, tip: o.tip, uvLen: o.uvLen,
      col: o.col || ((t, a, p) => D ? pigment(D, p, t, a, o.pigO) : [0, 0, 0, 1]),
      aux: o.aux || ((t, a) => [15, o.glowFn ? o.glowFn(t, a) : 0, o.rough || 0, o.irid || 0]) });
  }
  // 表面點：t 沿身體 0→1、a 截面角（0＝上方，±π/2＝兩側，π＝腹側）、h 沿法線抬高
  at(t, a, h = 0) {
    const f = clamp(t, 0, 1) * this.n, k0 = Math.min(Math.floor(f), this.n - 1), k1 = k0 + 1, e = f - k0, A = this.F[k0], Bf = this.F[k1];
    const c = lerp3(A.p, Bf.p, e), N = norm(lerp3(A.N, Bf.N, e)), B = norm(lerp3(A.B, Bf.B, e)), T = norm(lerp3(A.T, Bf.T, e));
    const pr = this.prof(clamp(t, 0, 1)), sh = this.shapeF ? this.shapeF(clamp(t, 0, 1), a) : 1, rx = Math.max(pr[0] * sh, 1e-4), ry = Math.max(pr[1] * sh, 1e-4);
    const cs = Math.cos(a), sn = Math.sin(a);
    const nr = norm(add(scl(N, cs / ry), scl(B, sn / rx)));
    const p = add(add(c, add(scl(N, cs * ry), scl(B, sn * rx))), scl(nr, h)), q = this.P[e < .5 ? k0 : k1];
    return { p, n: nr, T, N, j: q.j, w: q.w, r: Math.min(rx, ry) };
  }
}
// 截面角的左右：B = T×N，沿 +z 前進時 sin(a)>0 是 -x 側。side(+1＝+x) → 角度
const sideA = (sd, a) => sd > 0 ? -a : a;
/* ── 基本幾何（直接寫進 Geo；j/w 為蒙皮，rigid 內可省略） ── */
function tangents(n) { const t1 = norm(cross(Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0], n)); return [t1, cross(n, t1)]; }
// 圓頂：表面上的發光點、虹膜、瞳孔（rx/ry 可做成狹長形，up 決定長軸）
function dome(g, c, n, rx, ry, hgt, col, aux, j, w, segs = 6, up) {
  let t1, t2; if (up) { t2 = norm(sub(up, scl(n, dot(up, n)))); t1 = cross(t2, n); } else[t1, t2] = tangents(n);
  const ci = g.vert(add(c, scl(n, hgt)), null, [.5, .5], col, aux, j, w), b = g.n;
  for (let i = 0; i < segs; i++) { const an = i / segs * TAU; g.vert(add(c, add(scl(t1, Math.cos(an) * rx), add(scl(t2, Math.sin(an) * ry), scl(n, -Math.min(rx, ry) * .2)))), null, [.5 + .5 * Math.cos(an), .5 + .5 * Math.sin(an)], col, aux, j, w); }
  for (let i = 0; i < segs; i++) g.i.push(ci, b + i, b + (i + 1) % segs);
}
// 橢球（眼球、囊）
function ellip(g, c, r, col, aux, sub = 1, q) { g.blob(sub, u => { let v = [u[0] * r[0], u[1] * r[1], u[2] * r[2]]; if (q) v = qRot(q, v); return { p: add(c, v), col, aux }; }); }
// 錐（牙、爪、刺）：沿 path 由粗到尖
function spike(g, path, r0, segs, col, aux, j, w) {
  const m = path.length; g.tube(path, t => r0 * (1 - t * .96), segs, { col: () => col, aux: () => aux, jnt: j ? () => j : null, wgt: w ? () => w : null, capStart: true, capEnd: true });
}
/* ── 表面裝飾 ── */
// 發光點：mask(t,a) 回傳 0～1 的出現機率；kind 決定顏色；分佈依 rng 固定
function spots(B, D, rng, count, o = {}) {
  const g = B.cb.g, t0 = o.t0 === undefined ? .05 : o.t0, t1 = o.t1 === undefined ? .95 : o.t1;
  let made = 0;
  for (let k = 0; k < count * 8 && made < count; k++) {
    const t = mix(t0, t1, rng()), a = (rng() * 2 - 1) * Math.PI;
    if (o.mask && rng() > o.mask(t, a)) continue;
    const s = B.at(t, a), r = (o.size || .02) * (.45 + rng() * .8) * (o.sizeFn ? o.sizeFn(t) : 1), kind = o.kind ? o.kind(made, rng) : (made % 7 === 0 ? 'nerve' : 'lumen');
    dome(g, s.p, s.n, r, r * (o.elong || 1.4), r * .45, [...D.glow(kind), 1], [16, (o.str || 2.2) * (kind === 'pulse' ? 1.3 : 1), kind === 'pulse' ? 2 : 0, rng()], s.j, s.w, o.segs || 5, s.T);
    made++;
  }
}
// 神經紋：沿表面的一條發光細線，curve(s)→[t,a]；mode 1＝光沿線流動
function nerve(B, D, curve, n, r, o = {}) {
  const path = [], J = [], W = [];
  for (let i = 0; i <= n; i++) { const [t, a] = curve(i / n), s = B.at(t, a, r * .35); path.push(s.p); J.push(s.j); W.push(s.w); }
  const col = [...D.glow(o.kind || 'nerve'), 1], st = o.str || 2.6, ph = o.ph || 0;
  B.cb.g.tube(path, t => r * (o.taper ? 1 - t * .7 : 1), o.sides || 3, { col: () => col, aux: (t) => [16, st, o.mode === undefined ? 1 : o.mode, ph + t], jnt: (t, k) => J[k], wgt: (t, k) => W[k], capStart: false, capEnd: false });
}
// 側腹的神經網：每側 rows 條，沿身體起伏，夾著幾顆脈衝節點
function nerveNet(B, D, rng, o = {}) {
  const rows = o.rows || 2, t0 = o.t0 || .15, t1 = o.t1 || .85, r = o.r || .01;
  for (const sd of [-1, 1]) for (let j = 0; j < rows; j++) {
    const base = (o.a0 || 1.05) + j * (o.da || .32), w = .12 + rng() * .1, f = 9 + rng() * 9, ph = rng() * 6;
    const segs = o.segs || 3;
    for (let k = 0; k < segs; k++) {
      const s0 = mix(t0, t1, k / segs) + .02, s1 = mix(t0, t1, (k + 1) / segs) - .03;
      nerve(B, D, s => { const t = mix(s0, s1, s); return [t, sideA(sd, base + w * Math.sin(t * f + ph))]; }, o.n || 10, r * (j ? .6 : 1), { kind: (j + k) % 3 ? 'nerve' : 'pulse', ph: rng(), str: o.str });
      const tn = s1 + .015, sn = B.at(tn, sideA(sd, base + w * Math.sin(tn * f + ph)));
      if (j === 0 && o.nodes !== false) dome(B.cb.g, sn.p, sn.n, r * 2.6, r * 2.6, r * 1.4, [...D.glow('pulse'), 1], [16, 3.2, 2, rng()], sn.j, sn.w, 6, sn.T);
    }
  }
}
// 甲片：沿身體一片疊一片（後緣翹起、兩側收進皮膚），後緣有發光縫
function plates(B, D, rng, o) {
  const g = B.cb.g, cnt = o.count, nu = o.nu || 6, nv = o.nv || 3, a0 = o.a0 || 0, lift = o.lift;
  for (let i = 0; i < cnt; i++) {
    const ta = mix(o.t0, o.t1, i / cnt), tb = mix(o.t0, o.t1, (i + 1 + (o.overlap || .35)) / cnt), aw = o.aw * (o.awFn ? o.awFn(i / Math.max(1, cnt - 1)) : 1);
    const tone = lerp3(scl(D.d, o.dark || .75), D.g, .06 + rng() * .05), base = g.n;
    for (let j = 0; j <= nv + 1; j++) for (let k = 0; k <= nu; k++) {
      const v = Math.min(j, nv) / nv, u = k / nu, side = sstep(0, .2, u) * sstep(0, .2, 1 - u);
      const h = j > nv ? 0 : lift * (.15 + .85 * v) * side + lift * .35 * Math.sin(u * Math.PI) * (1 - Math.abs(2 * u - 1));
      const s = B.at(mix(ta, tb, v), a0 + (u * 2 - 1) * aw, h), n1 = vnoise3(s.p[0] * 9, s.p[1] * 9, s.p[2] * 9, 5);
      const c = scl(tone, .8 + .35 * n1 + .25 * v);
      g.vert(s.p, null, [u, v], [c[0], c[1], c[2], .85], [15, 0, .32, .6], s.j, s.w);
    }
    const R = nu + 1; for (let j = 0; j < nv + 1; j++) for (let k = 0; k < nu; k++) { const a = base + j * R + k, b = a + 1, c = a + R, d = c + 1; g.i.push(a, b, d, a, d, c); }
    if (o.seam !== false) nerve(B, D, s => [tb - .004, a0 + (s * 2 - 1) * aw * .82], 8, o.seamR || lift * .12, { kind: i % 3 ? 'nerve' : 'lumen', ph: rng(), str: 2.2, mode: 1 });
  }
}
// 背帆：沿背中線的半透明膜（class 17）＋支撐棘（角質）＋棘尖發光點
function sail(B, D, rng, o) {
  const g = B.cb.g, nu = o.nu || 10, nv = o.nv || 4, base = g.n, a0 = o.a0 || 0, H = o.h, back = o.back || .25;
  const top = u => { const t = mix(o.t0, o.t1, u), s = B.at(t, a0, -.002), h = H * Math.pow(Math.sin(Math.PI * u), o.pw || .8) * (o.hFn ? o.hFn(u) : 1); return { s, t, h, tip: add(add(s.p, scl(s.n, h)), scl(s.T, -h * back)) }; };
  const T = []; for (let i = 0; i <= nu; i++) T.push(top(i / nu));
  const mc = o.col || D.mem;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const v = j / nv, q = T[i], p = lerp3(q.s.p, q.tip, v); g.vert(p, null, [i / nu, v], [mc[0], mc[1], mc[2], 1], [17, o.glow || .8, i / nu, v], q.s.j, q.s.w); }
  const R = nu + 1; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * R + i, b = a + 1, c = a + R, d = c + 1; g.i.push(a, b, d, a, d, c); }
  if (o.ribs === false) return;
  const kc = [...lerp3(D.k, D.d, .4), 1];
  for (let i = 1; i < nu; i += o.ribStep || 2) {
    const q = T[i]; if (q.h < H * .15) continue;
    g.tube([q.s.p, lerp3(q.s.p, q.tip, .5), add(q.tip, scl(q.s.n, H * .04))], t => (o.ribR || H * .025) * (1 - t * .8), 4, { col: () => kc, aux: () => [15, 0, .35, .3], jnt: () => q.s.j, wgt: () => q.s.w, capStart: false });
    dome(g, add(q.tip, scl(q.s.n, H * .03)), q.s.n, H * .028, H * .028, H * .02, [...D.glow('lumen'), 1], [16, 3, 0, rng()], q.s.j, q.s.w, 5);
  }
}
// 多層眼睛（剛性附件，在 cb.rigid 裡呼叫）：c 眼球中心、dir 眼睛朝向、r 半徑
function eye(g, D, c, dir, r, o = {}) {
  dir = norm(dir); const up = [0, 1, 0], iris = o.iris ? HEXC(o.iris) : lerp3(D.g, [1, .85, .35], o.warm === undefined ? .45 : o.warm);
  // 眼窩隆起（暗色皮膚）、眼球、發光虹膜、狹長瞳孔、角膜反光
  ellip(g, add(c, scl(dir, -r * .15)), [r * 1.25, r * 1.05, r * 1.25], [...scl(D.d, .55), .7], [15, 0, .5, 0], 1);
  ellip(g, add(c, scl(dir, r * .2)), [r, r, r], [.025, .03, .04, 1], [12, 0, 0, 0], 1);
  const f = add(c, scl(dir, r * 1.16));
  dome(g, f, dir, r * .74, r * .74, r * .14, [...iris, 1], [16, o.irisK || 1.1, 0, .3], null, null, 10, up);
  dome(g, add(f, scl(dir, r * .1)), dir, r * .14, r * .52, r * .06, [.01, .01, .012, 1], [12, 0, 0, 0], null, null, 8, up);
  dome(g, add(add(f, scl(dir, r * .16)), add(scl(up, r * .32), scl(norm(cross(up, dir)), r * .22))), dir, r * .1, r * .1, r * .04, [1, 1, 1, 1], [16, 1.6, 0, 0], null, null, 5);
  // 眉骨
  if (o.brow !== false) { const sd = norm(cross(up, dir)); g.tube([add(c, add(scl(dir, -r * .6), add(scl(up, r * 1.05), scl(sd, -r * .9)))), add(c, add(scl(dir, r * .5), scl(up, r * 1.25))), add(c, add(scl(dir, r * 1.2), add(scl(up, r * .95), scl(sd, r * .6))))], t => r * .32 * (1 - Math.abs(t - .5)), 5, { col: () => [...scl(D.d, .8), .8], aux: () => [15, 0, .5, 0] }); }
}
// 一排牙（剛性）：沿顎緣 edge(s) 的點，向 down 方向長出
function teeth(g, D, edge, n, L, r, down, rng) {
  const kc = [...lerp3(D.k, [.92, .88, .8], .55), 1];
  for (let i = 0; i < n; i++) { const s = (i + .5) / n, p = edge(s), l = L * (.6 + .5 * Math.sin(Math.PI * s)) * (.8 + rng() * .4); spike(g, [p, add(p, scl(down, l * .55)), add(add(p, scl(down, l)), [0, 0, -l * .15])], r, 4, kc, [15, 0, .3, 0]); }
}
// 腳掌：三趾加彎爪（剛性附件在腳骨上），ank 腳踝、toe 趾尖著地點
function claws(g, D, ank, toe, w, o = {}) {
  const n = o.n || 3, sp = o.spread || .5, kc = [...lerp3(D.k, scl(D.d, .5), .3), 1], fw = norm([toe[0] - ank[0], 0, toe[2] - ank[2]]), sd = [fw[2], 0, -fw[0]];
  const L = Math.max(len(sub(toe, ank)) * .55, w * 2.2), base = lerp3(ank, toe, .55);
  for (let i = 0; i < n; i++) {
    const a = n === 1 ? 0 : (i / (n - 1) * 2 - 1) * sp, d = norm(add(scl(fw, Math.cos(a)), scl(sd, Math.sin(a)))), l = L * (i === (n - 1) / 2 ? 1 : .8);
    const p0 = [base[0], Math.max(base[1], w * .6), base[2]], p1 = add([p0[0], w * .55, p0[2]], scl(d, l * .55)), p2 = add([p0[0], w * .45, p0[2]], scl(d, l));
    g.tube([p0, p1, p2], t => w * .5 * (1 - t * .45), 5, { col: () => [...scl(D.d, .7), .6], aux: () => [15, 0, .5, 0] });
    spike(g, [p2, add(p2, add(scl(d, w * .9), [0, -w * .1, 0])), add(p2, add(scl(d, w * 1.5), [0, -w * .6, 0]))], w * .32, 4, kc, [15, 0, .3, 0]);
  }
  if (o.spur) spike(g, [add(ank, scl(fw, -w * .2)), add(ank, add(scl(fw, -w * 1.2), [0, -w * .4, 0]))], w * .3, 4, kc, [15, 0, .3, 0]);
}
// 由設計配色產生著色器用的物種調色（pa 背色、pb 腹色＋虹彩、pc 翼膜色＋透光、pg 發光色＋強度）
function palOf(D, o = {}) { return { pa: D.d, pb: D.v, pc: o.pc || D.mem, pg: o.pg || D.glow('lumen'), gi: o.gi || 1.6, ptype: 0, irid: o.irid === undefined ? .4 : o.irid, bump: o.bump || 1, tr: o.tr, jelly: o.jelly, D }; }
