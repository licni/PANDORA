/* ───────── fauna：骨架、姿勢、蒙皮、程序化生物建模器 ─────────
   骨架的綁定姿勢中每根骨頭的方向都與模型座標軸一致，只記錄關節位置（模型座標：+z 前、+y 上、單位公尺）。
   姿勢 = 每根骨頭相對父骨的旋轉；世界變換由根部依序累積。蒙皮矩陣 = 世界變換 × 平移(-綁定位置)，
   每根骨頭 3 個 texel（3×4 矩陣的三列）寫進 tBones 貼圖，著色器用 texelFetch 讀取。 */
const MAXB = 64, BONE_ROWS = 320;
class Rig {
  constructor() { this.b = []; this.idx = {}; }
  add(name, parent, pos) { const p = typeof parent === 'string' ? this.idx[parent] : parent; this.b.push({ name, parent: p === undefined ? -1 : p, pos }); this.idx[name] = this.b.length - 1; return this.b.length - 1; }
  get n() { return this.b.length; }
  i(name) { return this.idx[name]; }
}
// 一隻生物的姿勢資料（重複使用，避免每幀配置記憶體）
class Pose {
  constructor(rig) { const n = rig.n; this.rig = rig; this.q = new Float32Array(n * 4); this.wq = new Float32Array(n * 4); this.wp = new Float32Array(n * 3); this.reset(); }
  reset() { for (let i = 0; i < this.rig.n; i++) { this.q[i * 4] = this.q[i * 4 + 1] = this.q[i * 4 + 2] = 0; this.q[i * 4 + 3] = 1; } }
  set(i, q) { this.q.set(q, i * 4); }
  mul(i, q) { const a = [this.q[i * 4], this.q[i * 4 + 1], this.q[i * 4 + 2], this.q[i * 4 + 3]]; this.q.set(qMul(a, q), i * 4); }
  // 由根部累積出世界變換
  solve(rootP, rootQ, s) {
    const B = this.rig.b, q = this.q, wq = this.wq, wp = this.wp;
    for (let i = 0; i < B.length; i++) {
      const pa = B[i].parent, lq = [q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]];
      if (pa < 0) { const r = qMul(rootQ, lq); wq.set(r, i * 4); const o = qRot(rootQ, scl(B[i].pos, s)); wp[i * 3] = rootP[0] + o[0]; wp[i * 3 + 1] = rootP[1] + o[1]; wp[i * 3 + 2] = rootP[2] + o[2]; continue; }
      const pq = [wq[pa * 4], wq[pa * 4 + 1], wq[pa * 4 + 2], wq[pa * 4 + 3]], off = qRot(pq, scl(sub(B[i].pos, B[pa].pos), s));
      wp[i * 3] = wp[pa * 3] + off[0]; wp[i * 3 + 1] = wp[pa * 3 + 1] + off[1]; wp[i * 3 + 2] = wp[pa * 3 + 2] + off[2];
      wq.set(qMul(pq, lq), i * 4);
    }
  }
  wpos(i) { return [this.wp[i * 3], this.wp[i * 3 + 1], this.wp[i * 3 + 2]]; }
  wrot(i) { return [this.wq[i * 4], this.wq[i * 4 + 1], this.wq[i * 4 + 2], this.wq[i * 4 + 3]]; }
  // 寫入蒙皮矩陣（每骨 12 float）
  write(out, off, s) {
    const B = this.rig.b;
    for (let i = 0; i < B.length; i++) {
      const x = this.wq[i * 4], y = this.wq[i * 4 + 1], z = this.wq[i * 4 + 2], w = this.wq[i * 4 + 3];
      const r00 = 1 - 2 * (y * y + z * z), r01 = 2 * (x * y - z * w), r02 = 2 * (x * z + y * w), r10 = 2 * (x * y + z * w), r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - x * w), r20 = 2 * (x * z - y * w), r21 = 2 * (y * z + x * w), r22 = 1 - 2 * (x * x + y * y);
      const bp = B[i].pos, px = this.wp[i * 3], py = this.wp[i * 3 + 1], pz = this.wp[i * 3 + 2], o = off + i * 12;
      out[o] = r00 * s; out[o + 1] = r01 * s; out[o + 2] = r02 * s; out[o + 3] = px - s * (r00 * bp[0] + r01 * bp[1] + r02 * bp[2]);
      out[o + 4] = r10 * s; out[o + 5] = r11 * s; out[o + 6] = r12 * s; out[o + 7] = py - s * (r10 * bp[0] + r11 * bp[1] + r12 * bp[2]);
      out[o + 8] = r20 * s; out[o + 9] = r21 * s; out[o + 10] = r22 * s; out[o + 11] = pz - s * (r20 * bp[0] + r21 * bp[1] + r22 * bp[2]);
    }
  }
}
// 把世界方向的旋轉換成某骨頭的局部旋轉
function qLocalFromWorld(pose, i, worldQ) { const pa = pose.rig.b[i].parent; if (pa < 0) return worldQ; const pq = pose.wrot(pa); return qMul([-pq[0], -pq[1], -pq[2], pq[3]], worldQ); }
// 讓骨頭 i 的「綁定方向 v」轉向世界方向 dir（最短旋轉）
function qFromTo(a, b) { a = norm(a); b = norm(b); const c = dot(a, b); if (c > .99999) return qId(); if (c < -.99999) { let ax = cross([1, 0, 0], a); if (len(ax) < .1) ax = cross([0, 1, 0], a); return qAxis(norm(ax), Math.PI); } const ax = cross(a, b); return qNorm([ax[0], ax[1], ax[2], 1 + c]); }
function aimBone(pose, i, bindDir, worldDir, twist) { const pa = pose.rig.b[i].parent; const pq = pa < 0 ? qId() : pose.wrot(pa); const wd = qFromTo(qRot(pq, bindDir), worldDir); let wq = qMul(wd, pq); if (twist) wq = qMul(wq, twist); pose.set(i, qLocalFromWorld(pose, i, wq)); }
/* ── 建模器：沿骨鏈掃掠出連續的身體、肢體、翼膜，並自動給權重 ── */
class CB {
  constructor(rig) { this.rig = rig; this.g = new Geo('skin'); }
  P(i) { return this.rig.b[typeof i === 'string' ? this.rig.i(i) : i].pos; }
  // 沿骨鏈的平滑路徑與權重：chain 為骨頭名稱或索引陣列（含末端點，可用 [x,y,z] 補一個尾端點）
  chainPath(chain, n) {
    const pts = chain.map(c => Array.isArray(c) ? c : this.P(c)), ids = chain.map(c => Array.isArray(c) ? -1 : (typeof c === 'string' ? this.rig.i(c) : c));
    const out = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n, f = t * (pts.length - 1), p = crPoint(pts, t);
      // 權重：在每個關節前後對稱地由父段骨轉移到子段骨（連續、不跳動）
      const J = Math.round(f), e = f - J, valid = i => { for (let q = Math.min(i, ids.length - 1); q >= 0; q--) if (ids[q] >= 0) return ids[q]; return ids.find(x => x >= 0); };
      const bJ = valid(J), bP = J > 0 ? valid(J - 1) : bJ, wJ = bJ === bP ? 1 : sstep(-.32, .32, e);
      out.push({ p, t, j: [bJ, bP, 0, 0], w: [wJ, 1 - wJ, 0, 0] });
    }
    return out;
  }
  // 身體／肢體：prof(t) → [寬, 高]；shape(t, 角度) → 截面倍率；col/aux 回呼
  sweep(chain, n, sides, prof, o = {}) {
    const P = this.chainPath(chain, n), path = P.map(q => q.p);
    this.g.tube(path, t => 1, sides, {
      up: o.up || [0, 1, 0],
      prof: (t, a) => { const pr = prof(t); const sh = o.shape ? o.shape(t, a) : 1; return [pr[0] * sh, pr[1] * sh]; },
      col: o.col || ((t) => [0, 0, 0, 1]), aux: o.aux || ((t) => [9, 0, t, 0]),
      jnt: (t, k) => P[k].j, wgt: (t, k) => P[k].w, capEnd: o.capEnd !== false, capStart: o.capStart !== false, tip: o.tip, uvLen: o.uvLen || 1,
    });
    return P;
  }
  // 剛性附件：bone 上的 Geo 片段（角、甲片、眼、脊刺）
  rigid(bone, fn) { const g = this.g, b = typeof bone === 'string' ? this.rig.i(bone) : bone, base = g.n; g.set({ jnt: [b, 0, 0, 0], wgt: [1, 0, 0, 0] }); fn(g); for (let i = base; i < g.n; i++) { g.v[i * 24 + 16] = b; g.v[i * 24 + 20] = 1; g.v[i * 24 + 21] = g.v[i * 24 + 22] = g.v[i * 24 + 23] = 0; } return this; }
  // 膜：由「前緣骨鏈」與「後緣點」張成的曲面；權重依最近的前緣骨（翼膜、魚鰭）
  membrane(edgeA, edgeB, nu, nv, o = {}) {
    const g = this.g, base = g.n, PA = this.chainPath(edgeA, nu), PB = edgeB.length === 1 ? null : this.chainPath(edgeB, nu);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, a = PA[i], b = PB ? PB[i] : { p: edgeB[0], j: a.j, w: a.w };
      let p = lerp3(a.p, b.p, v);
      if (o.billow) p = add(p, scl(o.billow, Math.sin(Math.PI * v) * Math.sin(Math.PI * u)));
      if (o.scallop) p = lerp3(p, a.p, o.scallop * Math.pow(Math.sin(Math.PI * (u * o.scN % 1)), 2) * v * v);
      const jw = v < .5 || !PB || b.j[0] === undefined ? a : b;
      g.vert(p, null, [u, v], o.col ? o.col(u, v) : [0, 0, 0, 1], o.aux ? o.aux(u, v) : [11, 0, u, v], jw.j, jw.w);
    }
    const R = nu + 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * R + i, b = a + 1, c = a + R, d = c + 1; g.i.push(a, b, d, a, d, c); }
    return this;
  }
  finish() { return this.g.normals(); }
}
// 兩骨 IK：由根 a、目標 t、上下段長 l1 l2、膝蓋朝向 pole，回傳膝蓋位置
function ik2(a, t, l1, l2, pole) {
  let d = sub(t, a), dl = len(d); const maxL = (l1 + l2) * .999; if (dl > maxL) { d = scl(d, maxL / dl); dl = maxL; } if (dl < 1e-4) dl = 1e-4;
  const dn = scl(d, 1 / dl), cosA = clamp((l1 * l1 + dl * dl - l2 * l2) / (2 * l1 * dl), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  let pp = sub(pole, scl(dn, dot(pole, dn))); const pl = len(pp); pp = pl > 1e-5 ? scl(pp, 1 / pl) : norm(cross(dn, [1, 0, 0]));
  return add(a, add(scl(dn, cosA * l1), scl(pp, sinA * l1)));
}
