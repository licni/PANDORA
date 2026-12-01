/* ───────── shaders：地形 ─────────
   石灰岩（三向投影、岩層與垂直水痕、朝上面長苔）、草地（色相變化、乾濕）、森林地表、花海色斑、
   三種沙灘（白、黑、淡紫，有沙紋與濕沙）、海床（珊瑚碎屑）。夜晚森林地表的苔斑會微微發光。 */
SHLIB.terrainMat = { deps: ['light'], code: /*wgsl*/`
struct TM { c: vec3f, n: vec3f, r: f32, em: vec3f }
fn triW(N: vec3f) -> vec3f { var w: vec3f = abs(N); w = w * w; w = w * w; return w / (w.x + w.y + w.z); }
fn rockSample(p: vec3f, w: vec3f, f: f32) -> vec4f { return T2(tRock, p.zy * f) * w.x + T2(tRock, p.xz * f) * w.y + T2(tRock, p.xy * f) * w.z; }
fn terrainMaterial(wp: vec3f, N0: vec3f, m: vec4f, dist: f32) -> TM {
  let w: vec3f = triW(N0);
  let fade1: f32 = exp(-dist * 0.004); let fade2: f32 = exp(-dist * 0.025);
  let r1: vec4f = rockSample(wp, w, 0.031);
  let r2: vec4f = rockSample(wp, w, 0.13);
  let r3: vec4f = rockSample(wp, w, 0.55);
  let big: vec4f = nz(wp.xz * 0.05 + vec2f(wp.y * 0.03));
  let rh: f32 = r1.b * 0.55 + r2.b * 0.3 * fade1 + r3.b * 0.15 * fade2;
  // ── 石灰岩：灰米色、岩層帶、垂直暗色水痕、暖色鏽帶 ──
  let band: f32 = sin(wp.y * 0.21 + big.r * 6.0 + r1.b * 2.0) * 0.5 + 0.5;
  let streak: f32 = sstep(0.55, 0.85, nz(vec2f(wp.x + wp.z, wp.y * 0.08) * 0.35).g) * (1.0 - abs(N0.y));
  var rock: vec3f = mix(vec3f(0.17, 0.17, 0.19), vec3f(0.36, 0.34, 0.36), sat(r1.a * 1.4 - 0.2 + band * 0.25));
  rock = mix(rock, vec3f(0.36, 0.22, 0.2), sstep(0.62, 0.8, big.g) * 0.5);
  rock = rock * (1.0 - streak * 0.45) * (0.62 + 0.62 * rh);
  let mossy: f32 = sstep(0.25, 0.75, N0.y + big.b * 0.5 - 0.15) * sstep(0.3, 0.6, r2.a + big.r * 0.4);
  rock = mix(rock, vec3f(0.04, 0.14, 0.11) * (0.7 + 0.6 * r2.b), mossy * 0.9);
  // ── 草地與森林地表 ──
  let gn: vec4f = nz(wp.xz * 0.11);
  let gn2: vec4f = nz(wp.xz * 0.013 + vec2f(5.0, 3.0));
  var grass: vec3f = mix(vec3f(0.03, 0.10, 0.075), vec3f(0.08, 0.16, 0.08), gn.r);
  grass = mix(grass, vec3f(0.02, 0.09, 0.11), sstep(0.55, 0.8, gn2.g) * 0.6);
  grass = mix(grass, vec3f(0.09, 0.05, 0.12), sstep(0.6, 0.85, gn.a) * 0.35);
  grass = mix(grass, vec3f(0.17, 0.16, 0.07), sstep(0.62, 0.88, gn2.b) * 0.45 + sstep(300.0, 700.0, wp.y) * 0.35);
  // 林床：以深青綠苔蘚為主，夾雜紫色落葉斑塊（遠看是一片植被，而不是裸土）
  var flr: vec3f = mix(vec3f(0.02, 0.07, 0.055), vec3f(0.05, 0.1, 0.06), gn.g) * (0.8 + 0.4 * gn2.r);
  flr = mix(flr, vec3f(0.07, 0.04, 0.08), sstep(0.55, 0.75, gn2.b) * 0.6);
  var c: vec3f = mix(grass, flr, sat(m.z * 1.2));
  // 地表細節：落葉與土壤的小尺度明暗（借用岩石紋理的高頻通道）
  c = c * (0.62 + 0.55 * r2.b * fade1 + 0.35 * (r3.b - 0.5) * fade2);
  // 花海：遠看是一片片紫、粉、橙的色塊
  let fsel: f32 = gn2.a;
  let fcol: vec3f = select(select(vec3f(0.55, 0.18, 0.42), vec3f(0.75, 0.32, 0.08), fsel > 0.66), vec3f(0.38, 0.22, 0.62), fsel < 0.33);
  c = mix(c, fcol, m.w * sstep(0.35, 0.65, gn.b) * (1.0 - fade2 * 0.6) * 0.7);
  // ── 沙 ──
  let bi: vec4f = biome(wp.xz);
  let st: f32 = bi.b;
  var sand: vec3f = mix(vec3f(0.74, 0.70, 0.64), vec3f(0.10, 0.10, 0.11), sstep(0.25, 0.5, st) * (1.0 - sstep(0.75, 0.95, st)));
  sand = mix(sand, vec3f(0.62, 0.52, 0.72), sstep(0.75, 0.95, st));
  let rip: f32 = sin(dot(wp.xz, vec2f(0.9, 0.4)) + nz(wp.xz * 0.4).r * 6.0) * 0.5 + 0.5;
  sand = sand * (0.9 + 0.12 * rip * fade2) * (0.92 + 0.16 * gn.a);
  // 海床：珊瑚碎屑與藻斑
  let deep: f32 = sstep(-2.0, -30.0, wp.y);
  sand = mix(sand, sand * vec3f(0.85, 0.9, 0.95) * 0.75, deep);
  sand = mix(sand, mix(vec3f(0.55, 0.30, 0.42), vec3f(0.30, 0.25, 0.45), gn.b), bi.a * sstep(0.45, 0.7, gn2.r) * deep * 0.7);
  // 濕沙：水線附近變暗、變亮滑
  let wet: f32 = sstep(1.2, 0.0, wp.y - g.water.z) * m.y;
  sand = sand * (1.0 - wet * 0.35);
  c = mix(c, sand, sat(m.y * 1.4));
  // ── 岩石遮罩：依岩面高度起伏銳化 ──
  // 修正：舊公式在 m.x = 0（平地）時也恆為 1，整片地面都被畫成淺色石灰岩。
  // 現在依岩石權重加上岩面起伏做破碎邊界：平地無岩石、陡坡全岩石、中間交錯。
  let rm: f32 = sstep(0.42, 0.62, m.x + (rh - 0.5) * 0.7);
  let rockAmt: f32 = sat(max(rm, sstep(0.55, 0.9, m.x)));
  c = mix(c, rock, rockAmt);
  // 法線：岩石凹凸（三向投影的斜率）＋地表細碎起伏
  let gx: vec2f = (r1.rg - 0.5) * 3.0 + (r2.rg - 0.5) * 2.4 * fade1 + (r3.rg - 0.5) * 1.6 * fade2;
  let bump: vec3f = vec3f(gx.x * (w.y + w.z), 0.0, gx.y * (w.x + w.y)) * rockAmt + vec3f(gn.r - 0.5, 0.0, gn.g - 0.5) * 0.25 * fade2 * (1.0 - rockAmt);
  let N: vec3f = normalize(N0 - bump);
  var rgh: f32 = mix(mix(0.92, 0.88, m.y), 0.72, rockAmt); rgh = mix(rgh, 0.25, wet);
  // 暮光與夜晚：森林地表與草地的發光苔斑（青與紫兩種，成片分布）
  let spots: f32 = sstep(0.72, 0.84, nz(wp.xz * 0.6).g) * sstep(0.5, 0.85, nz(wp.xz * 0.05).b);
  let mossC: vec3f = mix(vec3f(0.05, 0.6, 0.8), vec3f(0.55, 0.15, 0.9), sstep(0.45, 0.6, nz(wp.xz * 0.02).r));
  var em: vec3f = mossC * spots * max(m.z, 0.35 * (1.0 - sat(m.y * 1.4))) * g.sunC.w * (1.0 - rockAmt) * fade1 * 2.2;
  // 夜晚的發光沙灘：水線附近的濕沙上散布藍色光點
  let shoreK: f32 = sstep(3.0, 0.2, wp.y - g.water.z) * sstep(-1.5, 0.0, wp.y - g.water.z) * sat(m.y * 1.4);
  em = em + vec3f(0.1, 0.55, 1.0) * shoreK * sstep(0.62, 0.85, nz(wp.xz * 1.3).g) * g.sunC.w * fade1 * 1.8;
  return TM(c, N, rgh, em);
}
` };
PROGS.terrain = {
  vin: VIN_TERR, vout: [['wp', 'vec3f'], ['n', 'vec3f'], ['m', 'vec4f']], libs: ['terrainMat'],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; o.clip = g.vp * vec4f(a.pos, 1.0); o.wp = a.pos; o.n = a.nrm; o.m = a.mat; return o; }
fn frag(v: VOut) -> vec4f {
  let dist: f32 = length(g.cam.xyz - v.wp);
  let N0: vec3f = normalize(v.n);
  let tm: TM = terrainMaterial(v.wp, N0, v.m, dist);
  var s: Surf = mkSurf(tm.c, tm.n); s.rough = tm.r; s.em = tm.em;
  s.sh = shadowAt(v.wp, N0);
  if (g.misc.y > 0.5) {
    if (g.misc.y < 1.5) { return vec4f(vec3f(s.sh) * 0.3, 1.0); }
    if (g.misc.y < 2.5) { let vz: f32 = dot(v.wp - g.cam.xyz, g.camF.xyz); var k: f32 = 3.0; if (vz < g.shS.x) { k = 0.0; } else if (vz < g.shS.y) { k = 1.0; } else if (vz < g.shS.z) { k = 2.0; }
      return vec4f(select(select(select(vec3f(0.3, 0.3, 0.3), vec3f(0.0, 0.0, 0.3), k < 2.5), vec3f(0.0, 0.3, 0.0), k < 1.5), vec3f(0.3, 0.0, 0.0), k < 0.5), 1.0); }
    return vec4f(N0 * 0.15 + 0.15, 1.0);
  }
  s.ao = 0.75 + 0.25 * sat(N0.y * 1.3);
  let c: vec3f = shade(s, v.wp);
  return vec4f(applyFog(c, v.wp), 1.0);
}` };
PROGS.terrainShadow = { vin: VIN_TERR, vout: [], noFrag: true, code: /*wgsl*/`fn vert(a: VIn) -> VOut { var o: VOut; o.clip = g.vp * vec4f(a.pos, 1.0); return o; }` };
