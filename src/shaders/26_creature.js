/* ───────── shaders：生物 ─────────
   creature：骨架蒙皮（每實例一列骨頭矩陣），材質依類別：9 皮膚 10 甲殼 11 翼膜 12 眼 13 角／骨 14 鰭／觸鬚 3 發光器官
   皮膚花紋（條紋、斑點、側線發光點）、鱗片細節、半透明翼膜的翅脈與透光、虹彩、夜間生物發光（各自的節奏）。
   swarm：魚群、鳥群、昆蟲群（不需骨架，頂點著色器做身體擺動或振翅，並避開掠食者）。 */
const VIN_CI = [['ci', 'vec4f'], ['cj', 'vec4f']];
SHLIB.skin = { deps: ['light'], code: /*wgsl*/`
fn bApply(row: i32, b: f32, p: vec4f) -> vec3f {
  let bi: i32 = i32(b + 0.5) * 3;
  let r0: vec4f = TF(tBones, vec2i(bi, row), 0); let r1: vec4f = TF(tBones, vec2i(bi + 1, row), 0); let r2: vec4f = TF(tBones, vec2i(bi + 2, row), 0);
  return vec3f(dot(r0, p), dot(r1, p), dot(r2, p));
}
fn creaturePattern(uv: vec2f, seed: f32, ptype: f32) -> f32 {
  let w: f32 = nz(uv * vec2f(9.0, 3.0) + vec2f(seed * 17.0, 0.0)).r;
  let stripes: f32 = sstep(0.35, 0.65, sin(uv.x * 26.0 + w * 5.0 + uv.y * 3.0) * 0.5 + 0.5);
  let sp: vec2f = uv * vec2f(18.0, 7.0) + vec2f(seed * 9.0, 0.0); let cell: vec2f = fract(sp) - 0.5; let hh: f32 = hash12(floor(sp));
  let spots: f32 = sstep(0.3, 0.18, length(cell + (hash22(floor(sp)) - 0.5) * 0.4)) * step(0.35, hh);
  return select(select(stripes, spots, ptype > 1.5), stripes * 0.6 + spots * 0.6, ptype > 2.5);
}
` };
PROGS.creature = {
  vin: VIN_SKIN, iin: VIN_CI, front: true, dr: ['pa', 'pb', 'pc', 'pg', 'pm'], libs: ['skin'],
  vout: [['wp', 'vec3f'], ['n', 'vec3f'], ['uv', 'vec2f'], ['col', 'vec4f'], ['aux', 'vec4f'], ['ci', 'vec4f']],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut {
  var o: VOut; let row: i32 = i32(a.ci.x + 0.5);
  var lp: vec3f = a.pos;
  // 水母傘緣收縮：aux.z 越大越靠傘緣
  if (d.pm.w > 0.5 && a.aux.x > 10.5 && a.aux.x < 11.5) { let k: f32 = 1.0 - a.cj.x * 0.28 * a.aux.z; lp = vec3f(lp.x * k, lp.y + a.cj.x * 0.15 * a.aux.z, lp.z * k); }
  // 傘面上的發光輻管：依高度推算在傘上的位置，跟著傘一起收縮
  if (d.pm.w > 0.5 && a.aux.x > 15.5 && a.aux.x < 16.5 && a.pos.y > -0.12) { let rz: f32 = clamp((0.65 - a.pos.y) * 1.1, 0.0, 1.0); let k2: f32 = 1.0 - a.cj.x * 0.28 * rz; lp = vec3f(lp.x * k2, lp.y + a.cj.x * 0.15 * rz, lp.z * k2); }
  let p4: vec4f = vec4f(lp, 1.0); let n4: vec4f = vec4f(a.nrm, 0.0);
  var wp: vec3f = bApply(row, a.jnt.x, p4) * a.wgt.x; var wn: vec3f = bApply(row, a.jnt.x, n4) * a.wgt.x;
  if (a.wgt.y > 0.001) { wp = wp + bApply(row, a.jnt.y, p4) * a.wgt.y; wn = wn + bApply(row, a.jnt.y, n4) * a.wgt.y; }
  if (a.wgt.z > 0.001) { wp = wp + bApply(row, a.jnt.z, p4) * a.wgt.z; wn = wn + bApply(row, a.jnt.z, n4) * a.wgt.z; }
  o.clip = g.vp * vec4f(wp, 1.0); o.wp = wp; o.n = wn; o.uv = a.uv; o.col = a.col; o.aux = a.aux; o.ci = a.ci; return o;
}
fn frag(v: VOut) -> vec4f {
  let m: f32 = floor(v.aux.x + 0.5);
  var N: vec3f = normalize(v.n); if (!FRONT_) { N = -N; }
  let V: vec3f = normalize(g.cam.xyz - v.wp);
  let t: f32 = g.cam.w; let seed: f32 = v.ci.z;
  let glowK: f32 = max(g.sunC.w, sstep(-40.0, -180.0, v.wp.y)) * 0.5 + 0.32;
  let pulse: f32 = 0.7 + 0.3 * sin(t * (0.8 + seed * 0.7) + v.ci.w * 6.28 + v.uv.x * 6.0);
  let hueShift: f32 = (v.ci.y - 0.5) * 0.25;
  var pa: vec3f = d.pa.rgb * (1.0 + vec3f(hueShift, -hueShift * 0.5, -hueShift));
  var pb: vec3f = d.pb.rgb;
  let pat: f32 = creaturePattern(v.uv, seed, d.pa.w);
  var alb: vec3f = mix(pa, pb, v.col.r);
  alb = mix(alb, alb * 0.45 + d.pc.rgb * 0.25, pat * (1.0 - v.col.r) * 0.7);
  var rough: f32 = 0.6; var f0: f32 = 0.04; var tr: f32 = 0.15; var trC: vec3f = alb; var em: vec3f = vec3f(0.0);
  // 鱗片細節
  let sc: vec4f = nz(v.uv * vec2f(160.0, 60.0) + vec2f(seed * 31.0, 0.0));
  N = normalize(N + (vec3f(sc.r, sc.g, sc.b) - 0.5) * 0.12 * d.pm.z);
  if (m == 10.0) {
    alb = mix(pa, d.pc.rgb, 0.25) * (0.7 + 0.5 * sc.a); rough = 0.38; f0 = 0.07;
    let edge: f32 = sstep(0.42, 0.5, abs(fract(v.uv.x * 8.0) - 0.5)); alb = alb * (1.0 - edge * 0.45);
  } else if (m == 11.0 || m == 14.0) {
    // 翼膜／鰭：翅脈、半透明、邊緣顏色漸層、虹彩
    // 翅脈：fract 接近 0／1 的細線（abs(fract-0.5) 接近 0.5）
    let veinA: f32 = sstep(0.0, 0.04, abs(fract(v.uv.x * select(9.0, 14.0, m == 14.0) + v.uv.y * 0.6) - 0.5) - 0.455);
    let veinB: f32 = sstep(0.0, 0.03, abs(fract(v.uv.y * 5.0 + nz(v.uv * 6.0).r * 0.5) - 0.5) - 0.465) * 0.35;
    let veins: f32 = max(veinA, veinB);
    alb = mix(d.pc.rgb, d.pc.rgb * 0.35 + pa * 0.3, veins);
    alb = mix(alb, d.pb.rgb, sstep(0.55, 1.0, v.uv.y) * 0.45);
    let ir: f32 = pow(1.0 - abs(dot(N, V)), 2.0) * d.pb.w;
    alb = alb + vec3f(0.25, 0.05, 0.35) * ir + vec3f(0.0, 0.25, 0.3) * ir * sin(v.uv.x * 20.0);
    tr = d.pc.w; trC = d.pc.rgb * 1.8; rough = 0.45;
    em = d.pg.rgb * d.pg.w * (veins * 0.8 + select(0.06, 0.35, m == 14.0)) * v.aux.y * glowK * pulse;
  } else if (m == 12.0) {
    alb = vec3f(0.02, 0.025, 0.03); rough = 0.05; f0 = 0.1;
    em = d.pg.rgb * d.pg.w * 0.35 * sstep(0.3, 0.9, -dot(N, normalize(v.wp - g.cam.xyz))) * glowK;
  } else if (m == 13.0) {
    alb = mix(vec3f(0.62, 0.58, 0.5), pb, 0.3) * (0.75 + 0.35 * sc.r); rough = 0.4;
  } else if (m == 3.0) {
    alb = d.pg.rgb * 0.3; em = d.pg.rgb * d.pg.w * (0.4 + glowK) * pulse * 2.0;
  } else if (m == 15.0) {
    // 烘焙體色：頂點色就是體色（背深腹淺、斑駁、橫紋），每隻個體色相略有差異
    alb = v.col.rgb * (1.0 + vec3f(hueShift, -hueShift * 0.5, -hueShift) * 0.7);
    alb = alb * (0.86 + 0.28 * nz(v.uv * vec2f(90.0, 30.0) + vec2f(seed * 5.0, 0.0)).g);
    rough = select(0.6, v.aux.z, v.aux.z > 0.01); tr = 0.1; f0 = select(0.04, 0.06, v.aux.z > 0.01 && v.aux.z < 0.4);
    let ir15: f32 = pow(1.0 - abs(dot(N, V)), 3.0) * d.pb.w * (0.35 + v.aux.w);
    alb = alb + vec3f(0.05, 0.1, 0.2) * ir15;
    em = d.pg.rgb * d.pg.w * v.aux.y * glowK * pulse;
  } else if (m == 16.0) {
    // 發光體：呼吸（0）、沿神經流動（1）、閃爍（2），各自的相位
    let ph: f32 = v.aux.w;
    var pk: f32 = 0.78 + 0.22 * sin(t * (0.9 + fract(ph * 7.0) * 0.6) + ph * 6.28 + seed * 6.0);
    if (v.aux.z > 0.5 && v.aux.z < 1.5) { pk = 0.4 + 0.6 * pow(0.5 + 0.5 * sin(t * 2.1 - ph * 9.0 + seed * 6.0), 3.0); }
    if (v.aux.z > 1.5) { pk = 0.55 + 0.45 * sin(t * (2.5 + fract(ph * 13.0) * 2.0) + ph * 40.0); }
    alb = v.col.rgb * 0.22; rough = 0.25; f0 = 0.06; tr = 0.3; trC = v.col.rgb;
    em = v.col.rgb * v.aux.y * (glowK * 0.8 + 0.06) * pk;
  } else if (m == 17.0) {
    // 烘焙翼膜：翅肋、細脈、後緣、點列與人字紋（顏色來自頂點色與物種發光色）
    let u17: vec2f = v.uv;
    let rib: f32 = sstep(0.0, 0.05, abs(fract(u17.x * 7.0 + u17.y * 0.8) - 0.5) - 0.44);
    let fine: f32 = sstep(0.0, 0.03, abs(fract(u17.y * 6.0 + nz(u17 * 5.0 + vec2f(seed, 0.0)).r * 0.6) - 0.5) - 0.47) * 0.6;
    let edge: f32 = sstep(0.8, 1.0, u17.y);
    let gp: vec2f = u17 * vec2f(26.0, 8.0); let gc: vec2f = fract(gp) - 0.5; let gh: f32 = hash12(floor(gp));
    let dots: f32 = sstep(0.2, 0.08, length(gc * vec2f(1.0, 1.6))) * step(0.78, gh) * sstep(0.12, 0.3, u17.y) * sstep(0.95, 0.75, u17.y);
    let chv: f32 = sstep(0.06, 0.015, abs(fract(u17.x * 5.0 - abs(u17.y - 0.55) * 1.6) - 0.5)) * sstep(0.2, 0.45, u17.y) * sstep(0.92, 0.7, u17.y);
    alb = mix(v.col.rgb, v.col.rgb * 0.4, max(rib * 0.75, fine * 0.5));
    alb = mix(alb, d.pg.rgb * 0.3 + v.col.rgb * 0.7, edge * 0.5);
    let ir17: f32 = pow(1.0 - abs(dot(N, V)), 2.0) * d.pb.w * 0.5;
    alb = alb + vec3f(0.2, 0.05, 0.3) * ir17 + vec3f(0.0, 0.2, 0.25) * ir17 * sin(u17.x * 20.0);
    tr = d.pc.w; trC = v.col.rgb * 1.6 + d.pg.rgb * 0.15; rough = 0.45;
    em = d.pg.rgb * d.pg.w * (dots * 0.9 + chv * 0.22 + edge * 0.12 + rib * 0.04) * v.aux.y * glowK * pulse;
  } else {
    // 皮膚：側線發光點與花紋發光
    let lat: f32 = sstep(0.06, 0.0, abs(v.uv.y - 0.25) - 0.02) + sstep(0.06, 0.0, abs(v.uv.y - 0.75) - 0.02);
    let dots: f32 = sstep(0.35, 0.15, length(fract(v.uv * vec2f(40.0, 20.0)) - 0.5)) * lat;
    em = d.pg.rgb * d.pg.w * (v.aux.y * (pat * 0.6 + 0.4) + dots * 0.8) * glowK * pulse;
    rough = 0.62; tr = 0.12;
    let ir: f32 = pow(1.0 - abs(dot(N, V)), 3.0) * d.pb.w; alb = alb + vec3f(0.08, 0.12, 0.25) * ir;
    // 皮膚細部明暗（細鱗與皺褶）
    alb = alb * (0.84 + 0.32 * nz(v.uv * vec2f(90.0, 30.0) + vec2f(seed * 5.0, 0.0)).g);
    // 背側的螢光雀斑：點狀發光，每隻個體分布不同、各自緩慢明滅
    let fr: vec2f = v.uv * vec2f(70.0, 26.0) + vec2f(seed * 13.0, 0.0);
    let fh: f32 = hash12(floor(fr));
    let frk: f32 = sstep(0.3, 0.12, length(fract(fr) - 0.5 + (hash22(floor(fr)) - 0.5) * 0.4)) * step(0.62, fh) * (1.0 - v.col.r);
    em = em + d.pg.rgb * d.pg.w * frk * glowK * (0.5 + 0.5 * sin(t * 1.3 + fh * 30.0)) * 0.9;
  }
  // 輪廓微光：暮光與夜晚時生物的邊緣帶一圈自身發光色，剪影更清楚
  // 薄片（翼膜、鰭、傘）不加：斜看時整片都會被當成輪廓而發亮
  let rimK: f32 = pow(1.0 - abs(dot(N, V)), 4.0) * select(1.0, 0.0, m == 11.0 || m == 14.0 || m == 17.0);
  em = em + d.pg.rgb * d.pg.w * rimK * glowK * 0.16;
  var s: Surf = mkSurf(alb, N); s.rough = rough; s.f0 = f0; s.tr = tr; s.trC = trC; s.em = em; s.ao = v.col.a;
  s.sh = shadowAt(v.wp, N);
  return vec4f(applyFog(shade(s, v.wp), v.wp), 1.0);
}` };
PROGS.creatureShadow = { vin: VIN_SKIN, iin: VIN_CI, dr: ['pa', 'pb', 'pc', 'pg', 'pm'], libs: ['skin'], noFrag: true, vout: [], code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; let row: i32 = i32(a.ci.x + 0.5); let p4: vec4f = vec4f(a.pos, 1.0);
  var wp: vec3f = bApply(row, a.jnt.x, p4) * a.wgt.x + bApply(row, a.jnt.y, p4) * a.wgt.y; o.clip = g.vp * vec4f(wp, 1.0); return o; }` };
// ── 群體：魚群（身體波動）、鳥群（振翅）、昆蟲群（快速振翅與懸停） ──
const VIN_SW = [['so', 'vec4f'], ['ss', 'vec4f']];
PROGS.swarm = {
  vin: VIN_STD, iin: VIN_SW, front: true, ids: true, dr: ['sc', 'sv', 'sp', 'sa', 'ca', 'cb'], libs: ['light'],
  vout: [['wp', 'vec3f'], ['n', 'vec3f'], ['uv', 'vec2f'], ['aux', 'vec4f'], ['h', 'vec4f']],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut {
  var o: VOut;
  let t: f32 = g.cam.w; let kind: f32 = d.sa.x; let ph: f32 = a.so.w; let sc: f32 = a.ss.x;
  // 個體在群體中的位置：繞群心緩慢游移
  let wob: vec3f = vec3f(sin(t * 0.31 * a.ss.z + ph * 6.28), sin(t * 0.47 * a.ss.z + ph * 3.1) * 0.5, cos(t * 0.27 * a.ss.z + ph * 5.0)) * d.sv.w * 0.25;
  var c: vec3f = d.sc.xyz + a.so.xyz * d.sv.w + wob;
  // 避開掠食者／玩家：沿遠離方向推開（群體因此散開）
  let dv: vec3f = c - d.sp.xyz; let dl: f32 = length(dv);
  if (dl < d.sp.w) { c = c + dv / max(dl, 0.01) * (d.sp.w - dl) * 1.1; }
  var fwd: vec3f = normalize(d.sv.xyz + vec3f(cos(t * 0.7 + ph * 9.0), sin(t * 0.5 + ph * 4.0) * 0.3, sin(t * 0.6 + ph * 7.0)) * 0.25 + select(vec3f(0.0), dv / max(dl, 0.01) * 0.8, dl < d.sp.w));
  let right: vec3f = normalize(cross(vec3f(0.0, 1.0, 0.0), fwd)); let up: vec3f = cross(fwd, right);
  var lp: vec3f = a.pos * sc;
  if (kind < 0.5) {
    // 魚：沿身體的波動，越往尾巴越大
    let z: f32 = 1.0 - a.aux.z; lp.x = lp.x + sin(t * (7.0 + a.ss.z * 4.0) + ph * 20.0 - a.aux.z * 4.0) * 0.12 * sc * z * z;
  } else if (kind < 1.5) {
    // 鳥：振翅（翼尖幅度最大），偶爾滑翔
    let flap: f32 = sin(t * (6.0 + a.ss.z * 3.0) + ph * 30.0) * sstep(-0.6, 0.2, sin(t * 0.4 + ph * 9.0));
    lp.y = lp.y + flap * abs(lp.x) * 0.9;
  } else {
    let flap: f32 = sin(t * 60.0 + ph * 30.0); lp.y = lp.y + flap * abs(lp.x) * 1.2;
  }
  if (u32(d.sa.y) == a.iid) { lp = vec3f(0.0); }
  let wp: vec3f = c + right * lp.x + up * lp.y + fwd * lp.z;
  o.clip = g.vp * vec4f(wp, 1.0); o.wp = wp; o.n = right * a.nrm.x + up * a.nrm.y + fwd * a.nrm.z; o.uv = a.uv; o.aux = a.aux; o.h = vec4f(a.ss.y, ph, 0.0, 0.0);
  return o;
}
fn frag(v: VOut) -> vec4f {
  var N: vec3f = normalize(v.n); if (!FRONT_) { N = -N; }
  let m: f32 = floor(v.aux.x + 0.5);
  var alb: vec3f = mix(d.ca.rgb, d.cb.rgb, fract(v.h.x + v.aux.y * 0.5));
  // 側面條紋
  alb = mix(alb, d.cb.rgb * 0.4, sstep(0.45, 0.55, sin(v.uv.x * 30.0 + v.h.x * 6.0) * 0.5 + 0.5) * d.ca.w);
  if (m == 11.0) { alb = mix(alb, d.cb.rgb, 0.5); }
  var s: Surf = mkSurf(alb, N); s.rough = 0.4; s.f0 = 0.06; s.tr = select(0.1, 0.9, m == 11.0); s.trC = d.cb.rgb * 1.5;
  let glowK: f32 = max(g.sunC.w, sstep(-30.0, -150.0, v.wp.y)) * 0.7 + 0.3;
  s.em = d.cb.rgb * d.cb.w * glowK * (0.6 + 0.4 * sin(g.cam.w * 2.0 + v.h.y * 30.0)) * v.aux.y;
  s.sh = shadowAt(v.wp, N);
  return vec4f(applyFog(shade(s, v.wp), v.wp), 1.0);
}` };
