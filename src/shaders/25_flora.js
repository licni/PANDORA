/* ───────── shaders：植物與珊瑚（實例化） ─────────
   頂點：實例旋轉縮放、風（陣風與葉片顫動）或水流擺動、生物經過時被推開、感應植物收縮。
   片段：依材質類別著色——葉卡（圖集、透光、葉脈夜光）、樹皮（苔、根部發光紋）、發光體、菌傘、珊瑚、水晶、莖與觸鬚。
   發光：每株有自己的相位與週期，不會同步閃爍；夜光草會在生物踩過時亮起。
   材質類別：0 樹皮 1 葉卡 2 岩石 3 發光球 4 花瓣卡 5 菌傘 6 珊瑚 7 草卡 8 水晶 9 莖／組織 14 觸鬚 */
SHLIB.floraV = { deps: ['light'], code: /*wgsl*/`
struct FX { wp: vec3f, n: vec3f, prox: f32 }
fn floraXform(a: VIn) -> FX {
  let yaw: f32 = a.ip.w; let sc: f32 = a.is.x; let seed: f32 = a.is.y;
  let cy: f32 = cos(yaw); let sy: f32 = sin(yaw);
  let base: vec3f = a.ip.xyz + d.ofs.xyz;
  var prox: f32 = 0.0;
  for (var i: i32 = 0; i < 8; i++) { let ds: vec4f = g.dist[i]; let r: f32 = ds.w + 0.8 * sc; prox = max(prox, sat(1.0 - length(base - ds.xyz) / max(r, 0.01))); }
  var lp: vec3f = a.pos * sc;
  if (d.pa.w > 0.5) { let k: f32 = sstep(0.0, 0.6, prox) * select(0.7, 0.85, d.pa.w > 1.5); lp = vec3f(lp.x * (1.0 - k), lp.y * (1.0 - k * 0.75), lp.z * (1.0 - k)); }
  let rp: vec3f = vec3f(lp.x * cy + lp.z * sy, lp.y, -lp.x * sy + lp.z * cy);
  let rn: vec3f = vec3f(a.nrm.x * cy + a.nrm.z * sy, a.nrm.y, -a.nrm.x * sy + a.nrm.z * cy);
  var wp: vec3f = base + rp;
  let w: f32 = a.aux.z * d.ofs.w;
  if (w > 0.001) {
    let t: f32 = g.cam.w; let ph: f32 = seed * 6.283 + dot(base.xz, vec2f(0.05, 0.04));
    var sw: vec2f = vec2f(0.0);
    if (d.pb.w > 0.5) { sw = vec2f(sin(t * 0.55 + ph + lp.y * 0.15), cos(t * 0.42 + ph * 1.3 + lp.y * 0.12)) * 0.5 + vec2f(0.3, 0.12); }
    else { sw = g.wind.xy * (0.55 + 0.45 * sin(t * 1.25 + ph) + g.wind.z * 0.6) + vec2f(sin(t * 2.3 + ph * 1.7), cos(t * 1.9 + ph)) * 0.18 * (length(g.wind.xy) + 0.2); }
    let hh: f32 = max(lp.y, 0.0);
    let amp: f32 = w * w * (0.04 + 0.014 * hh) * select(1.0, 2.2, d.pb.w > 0.5);
    wp = wp + vec3f(sw.x * amp, -dot(sw, sw) * amp * 0.12, sw.y * amp);
    if (a.aux.x > 0.5 && a.aux.x < 1.5) { let fl: f32 = sin(t * 6.0 + a.aux.w * 40.0 + ph) * 0.04 * w * (0.4 + length(g.wind.xy)); wp = wp + rn * fl * sc; }
    // 生物經過：向外推開
    for (var i: i32 = 0; i < 8; i++) { let ds: vec4f = g.dist[i]; let dv: vec2f = wp.xz - ds.xz; let dl: f32 = length(dv);
      if (dl < ds.w && abs(wp.y - ds.y) < ds.w * 1.5) { wp = wp + vec3f(dv.x, 0.0, dv.y) / max(dl, 0.01) * (ds.w - dl) * 0.45 * w; } }
  }
  return FX(wp, rn, prox);
}
` };
PROGS.flora = {
  vin: VIN_STD, iin: VIN_INST, front: true, dr: ['pa', 'pb', 'gl', 'ofs', 'ex'], libs: ['floraV'],
  vout: [['wp', 'vec3f'], ['n', 'vec3f'], ['uv', 'vec2f'], ['col', 'vec4f'], ['aux', 'vec4f'], ['hp', 'vec4f']],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; let x: FX = floraXform(a); o.clip = g.vp * vec4f(x.wp, 1.0); o.wp = x.wp; o.n = x.n; o.uv = a.uv; o.col = a.col; o.aux = a.aux; o.hp = vec4f(a.is.z, a.is.w, x.prox, a.is.x); return o; }
fn frag(v: VOut) -> vec4f {
  let m: f32 = floor(v.aux.x + 0.5);
  let t: f32 = g.cam.w;
  var N: vec3f = normalize(v.n); if (!FRONT_) { N = -N; }
  let glowK: f32 = max(g.sunC.w, sstep(-40.0, -160.0, v.wp.y)) * 0.52 + 0.3;
  let ph: f32 = v.hp.y;
  let pulse: f32 = 0.72 + 0.18 * sin(t * (0.35 + ph * 0.6) + ph * 40.0) + 0.1 * sin(t * (1.1 + ph) + v.aux.w * 20.0);
  let leafC: vec3f = mix(d.pa.rgb, d.pb.rgb, v.hp.x) * v.col.rgb;
  let gc: vec3f = d.gl.rgb * d.gl.w;
  var alb: vec3f = leafC; var tr: f32 = 0.0; var trC: vec3f = leafC; var em: vec3f = vec3f(0.0); var rough: f32 = 0.75; var f0: f32 = 0.04; var ao: f32 = v.col.a;
  if (m == 1.0 || m == 4.0 || m == 7.0) {
    let tx: vec4f = T2(tAtlas, v.uv);
    if (tx.a < 0.42) { discard; }
    alb = leafC * (0.42 + 0.9 * tx.r);
    tr = select(0.75, 1.1, m == 4.0); trC = leafC * select(1.4, 2.0, m == 4.0);
    if (m == 4.0) { let ir: f32 = pow(1.0 - abs(dot(N, normalize(g.cam.xyz - v.wp))), 2.0); alb = mix(alb, alb.gbr * 1.2 + vec3f(0.05, 0.0, 0.1), ir * 0.45); rough = 0.45; }
    em = gc * tx.g * v.aux.y * glowK * pulse * 0.6;
    if (d.ex.x > 0.5) { em = em + gc * sstep(0.05, 0.5, v.hp.z) * (0.4 + glowK) * tx.r * 1.5; }
    ao = ao * (0.55 + 0.45 * sat(v.uv.y * 0.0 + v.aux.z + 0.3));
  } else if (m == 0.0) {
    let bn: f32 = nz(vec2f(v.uv.y * 9.0, v.uv.x * 50.0)).r; let bn2: f32 = nz(vec2f(v.uv.y * 31.0, v.uv.x * 140.0)).g;
    alb = v.col.rgb * (0.55 + 0.6 * bn) * (0.8 + 0.3 * bn2);
    let moss: f32 = sstep(0.1, 0.7, N.y + bn * 0.4 - 0.2);
    alb = mix(alb, vec3f(0.08, 0.15, 0.05), moss * 0.7);
    let vein: f32 = sstep(0.62, 0.7, nz(vec2f(v.uv.y * 4.0 + v.aux.w * 9.0, v.uv.x * 12.0)).b);
    // 沿樹幹蜿蜒向上的細發光紋（斷續），暮光與夜晚亮起
    // uv.x 沿長度（樹幹以 4 m 為一單位）、uv.y 繞圓周 0～1：每圈 3 條細紋，沿長度蜿蜒並斷續
    let wig: f32 = nz(vec2f(v.uv.x * 3.0, v.aux.w * 50.0)).r;
    let vline: f32 = sstep(0.0, 0.018, abs(fract(v.uv.y * 3.0 + wig * 0.4 + v.aux.w) - 0.5) - 0.477) * sstep(0.45, 0.62, nz(vec2f(v.uv.x * 1.5 + v.aux.w * 7.0, v.uv.y * 2.0)).g);
    em = gc * (v.aux.y * vein * 0.75 + vline * 0.55) * glowK * pulse;
    rough = 0.9;
  } else if (m == 2.0) {
    let rn: f32 = nz(v.wp.xz * 0.6 + vec2f(v.wp.y * 0.5)).r;
    alb = mix(d.pa.rgb, d.pb.rgb, v.hp.x) * (0.6 + 0.6 * rn) * (0.9 + 0.2 * v.col.rgb.x);
    alb = mix(alb, vec3f(0.08, 0.14, 0.05), sstep(0.5, 0.9, N.y) * sstep(0.45, 0.6, rn) * 0.6);
    rough = 0.85;
  } else if (m == 3.0) {
    alb = leafC * 0.4 + vec3f(0.15); em = gc * (0.25 + 0.75 * glowK) * pulse * 1.4; tr = 0.6; trC = gc * 0.1;
  } else if (m == 5.0) {
    alb = leafC * 0.9; tr = 1.2; trC = leafC * 1.3; rough = 0.5;
    em = gc * v.aux.y * (0.08 + glowK) * pulse * 0.9;
  } else if (m == 6.0) {
    let cn: f32 = nz(v.wp.xz * 3.0 + vec2f(v.wp.y * 2.0)).g;
    alb = mix(d.pa.rgb, d.pb.rgb, fract(v.hp.x + v.aux.w * 0.35)) * (0.6 + 0.6 * cn); rough = 0.6;
    em = gc * v.aux.y * (0.25 + glowK) * pulse; tr = 0.3; trC = alb;
  } else if (m == 8.0) {
    alb = leafC * 0.35; rough = 0.12; f0 = 0.08; tr = 0.8; trC = leafC;
    em = gc * (0.3 + 0.7 * v.aux.y) * pulse;
  } else {
    alb = leafC * 0.85; tr = 0.6; trC = leafC * 1.2; rough = 0.55;
    em = gc * v.aux.y * (0.1 + glowK) * pulse;
  }
  var s: Surf = mkSurf(alb, N); s.rough = rough; s.f0 = f0; s.tr = tr; s.trC = trC; s.em = em; s.ao = ao;
  s.sh = shadowAt(v.wp, N);
  return vec4f(applyFog(shade(s, v.wp), v.wp), 1.0);
}` };
PROGS.floraShadow = {
  vin: VIN_STD, iin: VIN_INST, front: true, dr: ['pa', 'pb', 'gl', 'ofs', 'ex'], libs: ['floraV'], noFrag: true, shadowFrag: true,
  vout: [['uv', 'vec2f'], ['m', 'f32']],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; let x: FX = floraXform(a); o.clip = g.vp * vec4f(x.wp, 1.0); o.uv = a.uv; o.m = floor(a.aux.x + 0.5); return o; }
fn frag(v: VOut) -> vec4f { if (v.m == 1.0 || v.m == 4.0 || v.m == 7.0) { return vec4f(1.0, 1.0, 1.0, T2L(tAtlas, v.uv, 1.0).a); } return vec4f(1.0); }` };
