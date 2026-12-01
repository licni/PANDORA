// 不開瀏覽器檢查所有物種的網格：node tools/mesh_check.js（建 LOD0／LOD1，列出頂點數、材質類別，檢查 NaN 與越界索引）
const fs = require('fs'), vm = require('vm');
const R = require('path').join(__dirname, '..', 'src') + '/';
const files = ['core/00_base.js', 'render/13_geo.js', 'fauna/59_design.js', 'fauna/60_rig.js', 'fauna/61_species_land.js', 'fauna/62_species_airsea.js'];
let code = files.map(f => fs.readFileSync(R + f, 'utf8')).join('\n');
code += `
const out = [];
for (const sp of SPECIES_LIST) for (const lod of [0, 1]) {
  const t0 = Date.now(); const b = sp.build(lod); const g = b.geo; let bad = 0, mx = 0;
  for (let i = 0; i < g.v.length; i++) if (!isFinite(g.v[i])) bad++;
  for (let i = 0; i < g.n; i++) { const o = i * g.S; mx = Math.max(mx, g.v[o + 20] + g.v[o + 21] + g.v[o + 22] + g.v[o + 23]); if (g.v[o + 16] >= b.rig.n || g.v[o+16] < 0) bad++; }
  const cls = {}; for (let i = 0; i < g.n; i++) { const c = Math.round(g.v[i * g.S + 12]); cls[c] = (cls[c] || 0) + 1; }
  let badIdx = 0; for (const x of g.i) if (x >= g.n) badIdx++;
  out.push(sp.id + ' L' + lod + ' verts=' + g.n + ' tris=' + g.i.length / 3 + ' bones=' + b.rig.n + ' nan=' + bad + ' badIdx=' + badIdx + ' ms=' + (Date.now() - t0) + ' cls=' + JSON.stringify(cls));
}
out.join('\\n');`;
const ctx = { console, Math, performance: { now: () => Date.now() }, document: { getElementById: () => null }, Float32Array, Uint32Array, Uint16Array, Uint8Array, Map, Set, JSON, Array, Object, Number, isFinite, Date };
vm.createContext(ctx);
try { console.log(vm.runInContext(code, ctx)); } catch (e) { console.log('ERR', e.stack.split('\n').slice(0, 6).join('\n')); }
