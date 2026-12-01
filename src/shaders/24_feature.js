/* ───────── shaders：立體岩體（浮空島、岩柱、石拱、洞穴岩體） ─────────
   與地形共用石灰岩材質；頂面（aux.z）長草與苔，底面垂掛苔絲的暗色與礦脈（夜晚微光）；col.a 是沿法線取樣得到的遮蔽。 */
PROGS.feature = {
  vin: VIN_STD, vout: [['wp', 'vec3f'], ['n', 'vec3f'], ['ao', 'f32'], ['top', 'f32'], ['sd', 'f32']], dr: ['m'], libs: ['terrainMat'],
  code: /*wgsl*/`
fn vert(a: VIn) -> VOut { var o: VOut; let wp: vec3f = a.pos + d.m.xyz; o.clip = g.vp * vec4f(wp, 1.0); o.wp = wp; o.n = a.nrm; o.ao = a.col.a; o.top = a.aux.z; o.sd = a.aux.w; return o; }
fn frag(v: VOut) -> vec4f {
  let dist: f32 = length(g.cam.xyz - v.wp);
  let N0: vec3f = normalize(v.n);
  let lp: vec3f = v.wp - d.m.xyz + vec3f(v.sd * 37.0, 0.0, v.sd * 11.0);
  let mossN: f32 = nz(lp.xz * 0.07 + vec2f(lp.y * 0.05)).r;
  let top: f32 = sat(v.top * 1.4 - 0.2 + (mossN - 0.5) * 0.6);
  let tm: TM = terrainMaterial(lp, N0, vec4f(1.0 - top, 0.0, top * 0.8, 0.0), dist);
  var c: vec3f = tm.c;
  // 底面：潮濕、苔絲垂掛處偏暗綠；礦脈
  let under: f32 = sstep(-0.2, -0.75, N0.y);
  let streak: f32 = sstep(0.62, 0.8, nz(vec2f(lp.x * 0.05 + lp.z * 0.05, lp.y * 0.012)).g);
  c = mix(c, vec3f(0.07, 0.12, 0.06), under * streak * 0.7);
  let vein: f32 = sstep(0.86, 0.9, nz(vec2f(lp.x + lp.z, lp.y * 0.6) * 0.09).b) * under;
  var em: vec3f = vec3f(0.25, 0.55, 1.0) * vein * (0.15 + g.sunC.w * 0.8);
  // 洞穴岩體內部：水晶的冷光由點光源提供，這裡加一點潮濕的反光
  var s: Surf = mkSurf(c, tm.n); s.rough = tm.r; s.em = em + tm.em * top;
  s.ao = v.ao * (0.8 + 0.2 * sat(N0.y + 0.5));
  s.sh = shadowAt(v.wp, N0);
  if (d.m.w > 0.5) { s.rough = mix(s.rough, 0.35, under); }
  return vec4f(applyFog(shade(s, v.wp), v.wp), 1.0);
}` };
PROGS.featureShadow = { vin: VIN_STD, vout: [], dr: ['m'], noFrag: true, code: /*wgsl*/`fn vert(a: VIn) -> VOut { var o: VOut; o.clip = g.vp * vec4f(a.pos + d.m.xyz, 1.0); return o; }` };
