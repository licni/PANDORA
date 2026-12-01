/* ───────── shaders：後製 ─────────
   雲合成 → Bloom（13 點降採樣＋帳篷濾波升採樣）→ 曝光、ACES 色調映射、調色、暗角、水下扭曲 → FXAA */
const FS_VERT = /*wgsl*/`fn vert(a: VIn) -> VOut { var o: VOut; o.clip = fsPos(a.vid); o.uv = fsUV(a.vid); return o; }`;
PROGS.cloudComp = { vout: [['uv', 'vec2f']], code: FS_VERT + /*wgsl*/`
fn frag(v: VOut) -> vec4f { let c: vec4f = T2L(tCloud, v.uv, 0.0); return vec4f(c.rgb, c.a); }` };
PROGS.bloomPre = { vout: [['uv', 'vec2f']], tex: [['tA']], dr: ['p'], code: FS_VERT + /*wgsl*/`
fn smp(uv: vec2f) -> vec3f { return min(T2L(tA, uv, 0.0).rgb, vec3f(4000.0)); }
fn frag(v: VOut) -> vec4f {
  let px: vec2f = d.p.xy; let uv: vec2f = v.uv;
  var c: vec3f = smp(uv) * 0.125;
  c = c + (smp(uv + vec2f(-px.x, -px.y)) + smp(uv + vec2f(px.x, -px.y)) + smp(uv + vec2f(-px.x, px.y)) + smp(uv + vec2f(px.x, px.y))) * 0.125;
  c = c + (smp(uv + vec2f(-2.0 * px.x, 0.0)) + smp(uv + vec2f(2.0 * px.x, 0.0)) + smp(uv + vec2f(0.0, -2.0 * px.y)) + smp(uv + vec2f(0.0, 2.0 * px.y))) * 0.0625;
  c = c + (smp(uv + vec2f(-2.0 * px.x, -2.0 * px.y)) + smp(uv + vec2f(2.0 * px.x, -2.0 * px.y)) + smp(uv + vec2f(-2.0 * px.x, 2.0 * px.y)) + smp(uv + vec2f(2.0 * px.x, 2.0 * px.y))) * 0.03125;
  // 只取高亮部分（柔和門檻），避免整片畫面泛白
  let e: f32 = d.p.z; let l: f32 = luma(c) * e;
  let k: f32 = sat((l - 0.78) / 1.3); let w: f32 = k * k / max(l, 1e-4) * 1.75 + select(0.0, 0.1, d.p.w > 0.5);
  return vec4f(c * w * e, 1.0);
}` };
PROGS.bloomDown = { vout: [['uv', 'vec2f']], tex: [['tA']], dr: ['p'], code: FS_VERT + /*wgsl*/`
fn smp(uv: vec2f) -> vec3f { return T2L(tA, uv, 0.0).rgb; }
fn frag(v: VOut) -> vec4f {
  let px: vec2f = d.p.xy; let uv: vec2f = v.uv;
  var c: vec3f = smp(uv) * 0.125;
  c = c + (smp(uv + vec2f(-px.x, -px.y)) + smp(uv + vec2f(px.x, -px.y)) + smp(uv + vec2f(-px.x, px.y)) + smp(uv + vec2f(px.x, px.y))) * 0.125;
  c = c + (smp(uv + vec2f(-2.0 * px.x, 0.0)) + smp(uv + vec2f(2.0 * px.x, 0.0)) + smp(uv + vec2f(0.0, -2.0 * px.y)) + smp(uv + vec2f(0.0, 2.0 * px.y))) * 0.0625;
  c = c + (smp(uv + vec2f(-2.0 * px.x, -2.0 * px.y)) + smp(uv + vec2f(2.0 * px.x, -2.0 * px.y)) + smp(uv + vec2f(-2.0 * px.x, 2.0 * px.y)) + smp(uv + vec2f(2.0 * px.x, 2.0 * px.y))) * 0.03125;
  return vec4f(c, 1.0);
}` };
PROGS.bloomUp = { vout: [['uv', 'vec2f']], tex: [['tA']], dr: ['p'], code: FS_VERT + /*wgsl*/`
fn smp(uv: vec2f) -> vec3f { return T2L(tA, uv, 0.0).rgb; }
fn frag(v: VOut) -> vec4f {
  let px: vec2f = d.p.xy; let uv: vec2f = v.uv;
  var c: vec3f = smp(uv) * 4.0;
  c = c + (smp(uv + vec2f(-px.x, 0.0)) + smp(uv + vec2f(px.x, 0.0)) + smp(uv + vec2f(0.0, -px.y)) + smp(uv + vec2f(0.0, px.y))) * 2.0;
  c = c + smp(uv + vec2f(-px.x, -px.y)) + smp(uv + vec2f(px.x, -px.y)) + smp(uv + vec2f(-px.x, px.y)) + smp(uv + vec2f(px.x, px.y));
  return vec4f(c / 16.0 * d.p.z, 1.0);
}` };
PROGS.final = { vout: [['uv', 'vec2f']], tex: [['tA'], ['tB']], dr: ['p', 'q'], code: FS_VERT + /*wgsl*/`
fn aces(x: vec3f) -> vec3f { let a: f32 = 2.51; let b: f32 = 0.03; let c: f32 = 2.43; let dd: f32 = 0.59; let e: f32 = 0.14; return sat3((x * (a * x + b)) / (x * (c * x + dd) + e)); }
fn frag(v: VOut) -> vec4f {
  var uv: vec2f = v.uv;
  let uw: f32 = g.water.w;
  // 水下：輕微折射扭動
  if (uw > 0.5) { uv = uv + vec2f(sin(uv.y * 40.0 + g.cam.w * 1.7), cos(uv.x * 34.0 + g.cam.w * 1.3)) * 0.0012; }
  var c: vec3f = T2L(tA, uv, 0.0).rgb;
  let bl: vec3f = T2L(tB, uv, 0.0).rgb;
  let expo: f32 = g.amb.w;
  c = c * expo + bl * d.p.x;
  // 光束：從畫面上每個點朝太陽（夜晚改為氣態巨行星）方向，對 Bloom 高亮做徑向取樣，
  // 樹冠縫隙與雲隙的亮光會拖出一道道光束
  if (d.q.x > 0.001 && uw < 0.5) {
    let ld: vec3f = select(g.planet.xyz, g.sun.xyz, g.sun.y > -0.06);
    let su: vec3f = worldToUV(g.cam.xyz + ld * 1000.0);
    if (su.z > 0.0) {
      let dv: vec2f = (su.xy - v.uv) * (1.0 / 24.0);
      var tuv: vec2f = v.uv + dv * hash12(v.clip.xy + vec2f(g.misc.x));
      var acc: vec3f = vec3f(0.0); var w: f32 = 1.0;
      // 每個樣本限亮（太陽本體不會把整個畫面沖成一片），並只在太陽附近的畫面範圍內出現
      for (var i: i32 = 0; i < 24; i++) { tuv = tuv + dv; let sm: vec3f = T2L(tB, sat2(tuv), 0.0).rgb; acc = acc + sm / max(1.0, max(sm.r, max(sm.g, sm.b))) * w; w = w * 0.94; }
      let asp: f32 = g.res.x / g.res.y;
      let onS: f32 = sstep(1.3, 0.5, length(su.xy - 0.5)) * sstep(0.95, 0.1, length((su.xy - v.uv) * vec2f(asp, 1.0)));
      c = c + acc * (d.q.x / 24.0) * onS;
    }
  }
  // 調色：色調、飽和度
  c = c * g.grade.rgb;
  let l: f32 = luma(c); c = max(mix(vec3f(l), c, g.grade.w), vec3f(0.0));
  c = aces(c * 0.82);
  // 暗角
  let q: vec2f = v.uv - 0.5; c = c * (1.0 - dot(q, q) * d.p.y);
  // 雷擊時的閃光
  c = c + vec3f(0.55, 0.6, 0.75) * g.wthr.z * 0.15;
  c = pow(c, vec3f(1.0 / 2.2));
  // 細微抖動，消除色帶
  c = c + (hash12(v.clip.xy + vec2f(g.misc.x)) - 0.5) / 255.0;
  return vec4f(c, luma(c));
}` };
PROGS.fxaa = { vout: [['uv', 'vec2f']], tex: [['tA']], dr: ['p'], code: FS_VERT + /*wgsl*/`
fn L(uv: vec2f) -> f32 { return T2L(tA, uv, 0.0).a; }
fn frag(v: VOut) -> vec4f {
  let px: vec2f = d.p.xy; let uv: vec2f = v.uv;
  let c: vec3f = T2L(tA, uv, 0.0).rgb;
  if (d.p.z < 0.5) { return vec4f(c, 1.0); }
  let lm: f32 = L(uv); let ln: f32 = L(uv + vec2f(0.0, -px.y)); let ls: f32 = L(uv + vec2f(0.0, px.y)); let le: f32 = L(uv + vec2f(px.x, 0.0)); let lw: f32 = L(uv + vec2f(-px.x, 0.0));
  let mn: f32 = min(lm, min(min(ln, ls), min(le, lw))); let mx: f32 = max(lm, max(max(ln, ls), max(le, lw)));
  if (mx - mn < max(0.04, mx * 0.12)) { return vec4f(c, 1.0); }
  let lnw: f32 = L(uv + vec2f(-px.x, -px.y)); let lne: f32 = L(uv + vec2f(px.x, -px.y)); let lsw: f32 = L(uv + vec2f(-px.x, px.y)); let lse: f32 = L(uv + vec2f(px.x, px.y));
  var dir: vec2f = vec2f(-((lnw + lne) - (lsw + lse)), ((lnw + lsw) - (lne + lse)));
  let red: f32 = max((lnw + lne + lsw + lse) * 0.03125, 0.0078);
  let rc: f32 = 1.0 / (min(abs(dir.x), abs(dir.y)) + red);
  dir = clamp(dir * rc, vec2f(-8.0), vec2f(8.0)) * px;
  let a: vec3f = 0.5 * (T2L(tA, uv + dir * (1.0 / 3.0 - 0.5), 0.0).rgb + T2L(tA, uv + dir * (2.0 / 3.0 - 0.5), 0.0).rgb);
  let b: vec3f = a * 0.5 + 0.25 * (T2L(tA, uv - dir * 0.5, 0.0).rgb + T2L(tA, uv + dir * 0.5, 0.0).rgb);
  let lb: f32 = luma(b);
  return vec4f(select(b, a, lb < mn || lb > mx), 1.0);
}` };
