/* ───────── render：著色器共用層 ─────────
   所有著色器以「WGSL 子集」撰寫一次（以下稱 PSL），載入時：
   • WebGPU：補上繫結宣告與進入點，直接當 WGSL 編譯。
   • WebGL2：轉成 GLSL ES 3.00（型別、宣告、select、取樣函式等），再補上 in/out 與 main()。
   PSL 規則（寫著色器時務必遵守，轉換器會檢查一部分）：
   1. let/var 一律寫出型別：let x: f32 = ...;   2. 浮點常數一律帶小數點（2.0、.5），GLSL 不會自動把整數轉浮點。
   3. 不用三元運算子，用 select(假, 真, 條件)。   4. 不對多分量 swizzle 賦值（v.xy = ... 不行）。
   5. 取樣用巨集：T2(t,uv)、T2L(t,uv,lod)、T3L(t,uvw,lod)、TF(t,ivec2,lod)（回傳 vec4）、TFD(t,ivec2)（深度，回傳 f32）、SHC(uv,z)（陰影比較）、TSZ(t)（尺寸 vec2f）。
   6. 不用陣列、指標、switch、loop；不重載函式；識別字避開兩種語言的保留字。 */
const SHLIB = {};      // 共用函式庫：名稱 → PSL 原始碼
const PROGS = {};      // 程式定義：名稱 → { vin, iin, vout, dr, tex, libs, code, front, ids }

// 全域常數區塊（兩種語言的記憶體配置相同：只用 vec4／mat4／vec4 陣列）
const NLIGHT = 24, NDIST = 8;
const G_FIELDS = [
  ['vp', 'mat4x4f'], ['ivp', 'mat4x4f'], ['view', 'mat4x4f'], ['pvp', 'mat4x4f'],
  ['cam', 'vec4f'], ['camF', 'vec4f'], ['camR', 'vec4f'], ['camU', 'vec4f'], ['res', 'vec4f'],
  ['sun', 'vec4f'], ['sunC', 'vec4f'], ['moon', 'vec4f'], ['moonC', 'vec4f'], ['amb', 'vec4f'], ['ambG', 'vec4f'],
  ['fog', 'vec4f'], ['fogC', 'vec4f'], ['wind', 'vec4f'], ['wthr', 'vec4f'], ['water', 'vec4f'],
  ['sh0', 'mat4x4f'], ['sh1', 'mat4x4f'], ['sh2', 'mat4x4f'], ['sh3', 'mat4x4f'], ['shS', 'vec4f'], ['shQ', 'vec4f'],
  ['lamp', 'vec4f'], ['lampP', 'vec4f'], ['planet', 'vec4f'], ['planetB', 'vec4f'], ['grade', 'vec4f'], ['misc', 'vec4f'],
  ['cld', 'vec4f'], ['cld2', 'vec4f'], ['moonD', 'vec4f'], ['meteor', 'vec4f'], ['lightN', 'vec4f'],
  ['lights', 'vec4f', NLIGHT * 2], ['dist', 'vec4f', NDIST],
];
const G_SIZE = G_FIELDS.reduce((s, f) => s + (f[1] === 'mat4x4f' ? 16 : 4) * (f[2] || 1), 0);   // float 數
const G_OFF = {}; { let o = 0; for (const f of G_FIELDS) { G_OFF[f[0]] = o; o += (f[1] === 'mat4x4f' ? 16 : 4) * (f[2] || 1); } }
// 全域貼圖表：名稱、維度、取樣類型、取樣器
const GTEX = [
  ['tNoise', '2d', 'float', 'sRep'], ['tRock', '2d', 'float', 'sRep'], ['tAtlas', '2d', 'float', 'sRep'],
  ['tHeight', '2d', 'float', 'sClamp'], ['tBiome', '2d', 'float', 'sClamp'], ['tSky', '2d', 'float', 'sClamp'],
  ['tCaus', '3d', 'float', 'sRep'], ['tShadow', 'depth', 'depth', 'sCmp'], ['tSceneC', '2d', 'float', 'sClamp'],
  ['tSceneD', 'depth', 'depth', null], ['tBones', '2d', 'unfilterable-float', null], ['tCloud', '2d', 'float', 'sClamp'],
];
const GSAMP = ['sRep', 'sClamp', 'sCmp', 'sNear'];

/* ── PSL → GLSL ── */
const TYPE_MAP = { f32: 'float', i32: 'int', u32: 'uint', vec2f: 'vec2', vec3f: 'vec3', vec4f: 'vec4', vec2i: 'ivec2', vec3i: 'ivec3', vec4i: 'ivec4',
  vec2u: 'uvec2', vec3u: 'uvec3', vec4u: 'uvec4', mat2x2f: 'mat2', mat3x3f: 'mat3', mat4x4f: 'mat4', bool: 'bool' };
function stripComments(s) { return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''); }
// 找出 name( ... ) 的完整括號範圍，逐一改寫
function rewriteCalls(src, name, fn) {
  // 由外往內改寫；參數內若還有同名呼叫，重複直到全部轉完
  const re0 = new RegExp('\\b' + name + '\\s*\\('); let s = src, guard = 0;
  while (re0.test(s) && guard++ < 16) s = rewriteOnce(s, name, fn);
  return s;
}
function rewriteOnce(src, name, fn) {
  const re = new RegExp('\\b' + name + '\\s*\\(', 'g'); let out = '', last = 0, m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 1, args = [], cur = '';
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '(') depth++;
      else if (c === ')') { depth--; if (depth === 0) break; }
      if (c === ',' && depth === 1) { args.push(cur); cur = ''; } else cur += c;
    }
    args.push(cur);
    out += src.slice(last, m.index) + fn(args.map(a => a.trim()));
    last = i + 1; re.lastIndex = last;
  }
  return out + src.slice(last);
}
function pslToGlsl(src, texInfo) {
  let s = stripComments(src);
  // struct：欄位 a: T, → T a;
  s = s.replace(/struct\s+(\w+)\s*\{([^}]*)\}/g, (m, n, body) => 'struct ' + n + ' {' + body.split(',').map(f => f.trim()).filter(Boolean).map(f => { const [a, t] = f.split(':').map(x => x.trim()); return t + ' ' + a + ';'; }).join(' ') + '};');
  // 函式宣告
  s = s.replace(/\bfn\s+(\w+)\s*\(([^)]*)\)\s*(?:->\s*([\w]+))?\s*\{/g, (m, n, ps, r) => (r || 'void') + ' ' + n + '(' + ps.split(',').map(p => p.trim()).filter(Boolean).map(p => { const [a, t] = p.split(':').map(x => x.trim()); return t + ' ' + a; }).join(', ') + ') {');
  // 常數與變數
  s = s.replace(/\bconst\s+(\w+)\s*:\s*(\w+)\s*=/g, 'const $2 $1 =');
  s = s.replace(/\b(let|var)\s+(\w+)\s*:\s*(\w+)\s*(=|;)/g, '$3 $2 $4');
  const bad = s.match(/\b(let|var)\s+\w+\s*=/); if (bad) throw new Error('PSL：宣告缺少型別 → ' + bad[0]);
  // 型別與內建函式
  s = s.replace(/\b(f32|i32|u32|vec[234][fiu]|mat[234]x[234]f)\b/g, t => TYPE_MAP[t] || t);
  s = s.replace(/\binverseSqrt\b/g, 'inversesqrt').replace(/\batan2\b/g, 'atan').replace(/\bdpdx\b/g, 'dFdx').replace(/\bdpdy\b/g, 'dFdy');
  s = rewriteCalls(s, 'select', a => '((' + a[2] + ') ? (' + a[1] + ') : (' + a[0] + '))');
  s = rewriteCalls(s, 'T2', a => 'texture(' + a[0] + ', ' + a[1] + ')');
  s = rewriteCalls(s, 'T2L', a => 'textureLod(' + a[0] + ', ' + a[1] + ', ' + a[2] + ')');
  s = rewriteCalls(s, 'T3L', a => 'textureLod(' + a[0] + ', ' + a[1] + ', ' + a[2] + ')');
  s = rewriteCalls(s, 'TF', a => 'texelFetch(' + a[0] + ', ' + a[1] + ', ' + a[2] + ')');
  s = rewriteCalls(s, 'TFD', a => 'texelFetch(' + a[0] + ', ' + a[1] + ', 0).r');
  s = rewriteCalls(s, 'TSZ', a => 'vec2(textureSize(' + a[0] + ', 0))');
  s = rewriteCalls(s, 'SHC', a => 'texture(tShadow, vec3(' + a[0] + ', ' + a[1] + '))');
  s = s.replace(/\bFRONT_\b/g, 'gl_FrontFacing');
  return s;
}
function pslToWgsl(src, sampOf) {
  let s = stripComments(src);
  s = rewriteCalls(s, 'T2', a => 'textureSample(' + a[0] + ', ' + sampOf(a[0]) + ', ' + a[1] + ')');
  s = rewriteCalls(s, 'T2L', a => 'textureSampleLevel(' + a[0] + ', ' + sampOf(a[0]) + ', ' + a[1] + ', ' + a[2] + ')');
  s = rewriteCalls(s, 'T3L', a => 'textureSampleLevel(' + a[0] + ', ' + sampOf(a[0]) + ', ' + a[1] + ', ' + a[2] + ')');
  s = rewriteCalls(s, 'TF', a => 'textureLoad(' + a[0] + ', ' + a[1] + ', i32(' + a[2] + '))');
  s = rewriteCalls(s, 'TFD', a => 'textureLoad(' + a[0] + ', ' + a[1] + ', 0)');
  s = rewriteCalls(s, 'TSZ', a => 'vec2f(textureDimensions(' + a[0] + ', 0))');
  s = rewriteCalls(s, 'SHC', a => 'textureSampleCompareLevel(tShadow, sCmp, ' + a[0] + ', ' + a[1] + ')');
  return s;
}
/* ── 死碼移除：只保留從進入點可達的頂層函式／常數／結構（GLSL 頂點著色器不能含 dFdx 等片段專用函式） ── */
function topDecls(s) {
  const out = []; let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    const start = i; let depth = 0, end = -1;
    for (; i < s.length; i++) {
      const c = s[i];
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { end = i + 1; if (s[end] === ';') end++; break; } }
      else if (c === ';' && depth === 0) { end = i + 1; break; }
    }
    if (end < 0) end = s.length;
    const text = s.slice(start, end); i = end;
    let name = null, m;
    if ((m = text.match(/^\s*(?:fn\s+(\w+)|struct\s+(\w+)|const\s+(\w+)|(?:\w+)\s+(\w+)\s*\()/))) name = m[1] || m[2] || m[3] || m[4];
    if ((m = text.match(/^\s*const\s+\w+\s+(\w+)\s*=/))) name = m[1];        // GLSL 常數
    out.push({ name, text });
  }
  return out;
}
function dce(src, roots) {
  const D = topDecls(src), byName = new Map(); D.forEach((d, i) => { if (d.name) byName.set(d.name, i); });
  const keep = new Set(), stack = [...roots];
  while (stack.length) {
    const n = stack.pop(); const i = byName.get(n); if (i === undefined || keep.has(i)) continue; keep.add(i);
    for (const w of D[i].text.match(/\b[A-Za-z_]\w*\b/g) || []) if (byName.has(w) && !keep.has(byName.get(w))) stack.push(w);
  }
  return D.filter((d, i) => !d.name || keep.has(i)).map(d => d.text).join('\n');
}
const ATTR_SIZE = { f32: 1, vec2f: 2, vec3f: 3, vec4f: 4 };
function progSource(name) {
  const P = PROGS[name]; if (!P) throw new Error('沒有著色器程式 ' + name);
  const libs = []; const seen = new Set();
  const addLib = l => { if (seen.has(l)) return; seen.add(l); const L = SHLIB[l]; if (!L) throw new Error('沒有函式庫 ' + l); (L.deps || []).forEach(addLib); libs.push(L.code); };
  ['core', ...(P.libs || [])].forEach(addLib);
  return libs.join('\n') + '\n' + P.code;
}
// 產生 WGSL 模組（WebGPU）
function buildWGSL(name, reversedZ) {
  const P = PROGS[name], body = progSource(name);
  const ltex = P.tex || [];
  const sampOf = t => { const g = GTEX.find(x => x[0] === t); if (g) return g[3] || 'sNear'; const l = ltex.find(x => x[0] === t); return l && l[1] === 'near' ? 'sLn' : 'sL'; };
  let h = 'diagnostic(off, derivative_uniformity);\n';
  h += 'struct G {\n' + G_FIELDS.map(f => '  ' + f[0] + ': ' + (f[2] ? 'array<' + f[1] + ', ' + f[2] + '>' : f[1]) + ',').join('\n') + '\n};\n@group(0) @binding(0) var<uniform> g: G;\n';
  GSAMP.forEach((s, i) => { h += '@group(0) @binding(' + (1 + i) + ') var ' + s + ': ' + (s === 'sCmp' ? 'sampler_comparison' : 'sampler') + ';\n'; });
  GTEX.forEach((t, i) => { h += '@group(0) @binding(' + (5 + i) + ') var ' + t[0] + ': ' + (t[1] === 'depth' ? 'texture_depth_2d' : t[1] === '3d' ? 'texture_3d<f32>' : 'texture_2d<f32>') + ';\n'; });
  const dr = P.dr || [];
  h += 'struct D {\n' + (dr.length ? dr.map(f => '  ' + f + ': vec4f,').join('\n') : '  pad: vec4f,') + '\n};\n@group(1) @binding(0) var<uniform> d: D;\n';
  if (ltex.length) { h += '@group(2) @binding(0) var sL: sampler;\n@group(2) @binding(1) var sLn: sampler;\n'; ltex.forEach((t, i) => { h += '@group(2) @binding(' + (2 + i) + ') var ' + t[0] + ': ' + (t[1] === 'depth' ? 'texture_depth_2d' : 'texture_2d<f32>') + ';\n'; }); }
  h += 'const GPU: bool = true;\nconst FLIPY: f32 = -1.0;\nconst REVZ: f32 = ' + (reversedZ ? '1.0' : '0.0') + ';\n';
  if (P.front) h += 'var<private> FRONT_: bool;\n';
  const vin = P.vin || [], iin = P.iin || [];
  let loc = 0;
  h += 'struct VIn {\n' + [...vin, ...iin].map(a => '  @location(' + (loc++) + ') ' + a[0] + ': ' + a[1] + ',').join('\n') + (P.ids ? '\n  @builtin(vertex_index) vid: u32,\n  @builtin(instance_index) iid: u32,' : '') + (vin.length + iin.length || P.ids ? '' : '\n  @builtin(vertex_index) vid: u32,') + '\n};\n';
  h += 'struct VOut {\n  @builtin(position) clip: vec4f,\n' + (P.vout || []).map((a, i) => '  @location(' + i + ') ' + a[0] + ': ' + a[1] + ',').join('\n') + '\n};\n';
  const conv = pslToWgsl(body, sampOf);
  let entry = '@vertex fn vs(a: VIn) -> VOut { return vert(a); }\n';
  if (!P.noFrag) entry += '@fragment fn fs(v: VOut' + (P.front ? ', @builtin(front_facing) ff: bool' : '') + ') -> @location(0) vec4f { ' + (P.front ? 'FRONT_ = ff; ' : '') + 'return frag(v); }\n';
  if (P.shadowFrag) entry += '@fragment fn fsS(v: VOut' + (P.front ? ', @builtin(front_facing) ff: bool' : '') + ') { ' + (P.front ? 'FRONT_ = ff; ' : '') + 'let c: vec4f = frag(v); if (c.a < 0.5) { discard; } }\n';
  const roots = ['vert']; if (!P.noFrag || P.shadowFrag) roots.push('frag');
  return h + dce(conv, roots) + '\n' + entry;
}
// 產生 GLSL（WebGL2）：分別回傳頂點與片段原始碼
function buildGLSL(name, variant) {
  const P = PROGS[name], body = pslToGlsl(progSource(name));
  const ltex = P.tex || [];
  let h = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler3D;\nprecision highp sampler2DShadow;\n';
  h += 'layout(std140) uniform G_ {\n' + G_FIELDS.map(f => '  ' + TYPE_MAP[f[1]] + ' ' + f[0] + (f[2] ? '[' + f[2] + ']' : '') + ';').join('\n') + '\n} g;\n';
  const dr = P.dr || [];
  h += 'layout(std140) uniform D_ {\n' + (dr.length ? dr.map(f => '  vec4 ' + f + ';').join('\n') : '  vec4 pad;') + '\n} d;\n';
  GTEX.forEach(t => { h += 'uniform ' + (t[1] === 'depth' ? (t[3] === 'sCmp' ? 'sampler2DShadow' : 'sampler2D') : t[1] === '3d' ? 'sampler3D' : 'sampler2D') + ' ' + t[0] + ';\n'; });
  ltex.forEach(t => { h += 'uniform sampler2D ' + t[0] + ';\n'; });
  h += 'const bool GPU = false;\nconst float FLIPY = 1.0;\nconst float REVZ = 0.0;\n';
  const vin = P.vin || [], iin = P.iin || [], vout = P.vout || [];
  h += 'struct VIn { ' + [...vin, ...iin].map(a => TYPE_MAP[a[1]] + ' ' + a[0] + ';').join(' ') + (P.ids || !(vin.length + iin.length) ? ' uint vid; uint iid;' : '') + ' };\n';
  h += 'struct VOut { vec4 clip; ' + vout.map(a => TYPE_MAP[a[1]] + ' ' + a[0] + ';').join(' ') + ' };\n';
  // 頂點
  let vs = h + [...vin, ...iin].map(a => 'in ' + TYPE_MAP[a[1]] + ' a_' + a[0] + ';').join('\n') + '\n' + vout.map(a => 'out ' + TYPE_MAP[a[1]] + ' v_' + a[0] + ';').join('\n') + '\n';
  vs += dce(body, ['vert']) + '\nvoid main() {\n  VIn a;\n' + [...vin, ...iin].map(a => '  a.' + a[0] + ' = a_' + a[0] + ';').join('\n') + (P.ids || !(vin.length + iin.length) ? '\n  a.vid = uint(gl_VertexID); a.iid = uint(gl_InstanceID);' : '') +
    '\n  VOut o = vert(a);\n  gl_Position = o.clip;\n' + vout.map(a => '  v_' + a[0] + ' = o.' + a[0] + ';').join('\n') + '\n}\n';
  // 片段
  let fs = h + vout.map(a => 'in ' + TYPE_MAP[a[1]] + ' v_' + a[0] + ';').join('\n') + '\n';
  const shadowOnly = variant === 'shadow';
  if (!shadowOnly) fs += 'out vec4 o_col;\n';
  fs += dce(body, ['frag']) + '\nvoid main() {\n  VOut v;\n  v.clip = gl_FragCoord;\n' + vout.map(a => '  v.' + a[0] + ' = v_' + a[0] + ';').join('\n') +
    (shadowOnly ? (P.shadowFrag ? '\n  vec4 c = frag(v); if (c.a < 0.5) discard;\n' : '\n') : '\n  o_col = frag(v);\n') + '}\n';
  if (shadowOnly && !P.shadowFrag) fs = h + 'void main() {}\n';
  return { vs, fs };
}
function attrStride(list) { return list.reduce((s, a) => s + ATTR_SIZE[a[1]], 0); }
// 著色器錯誤時，印出出錯行的上下文
function shaderErrorReport(src, line, msg, label) {
  const L = src.split('\n'), a = Math.max(0, line - 4), b = Math.min(L.length, line + 2);
  let o = '【著色器錯誤】' + label + ' 第 ' + line + ' 行：' + msg + '\n';
  for (let i = a; i < b; i++) o += (i + 1 === line ? '>> ' : '   ') + (i + 1) + ': ' + L[i] + '\n';
  return o;
}
