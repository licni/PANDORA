/* ───────── terrain：四元樹分塊與 LOD ─────────
   根節點涵蓋 32 km（主世界 8 km ＋ 遠景延伸），越靠近相機切得越細；最細的葉節點 64 m、每格約 1 m。
   每個節點一份網格（含裙邊遮住接縫），在每幀的時間預算內由近到遠逐步建立，未完成前先畫父節點。
   頂點：pos3 nrm3 mat4（mat.x 岩石、y 沙、z 森林地表、w 花海） */
const TERR_ROOT = 32768, TERR_MIN = 64;
const Terrain = {
  nodes: new Map(), queue: [], drawList: [], idx: {}, built: 0, budgetMs: 5, maxCache: 360, frame: 0,
  key(l, i, j) { return l + ':' + i + ':' + j; },
  // 共用索引（含裙邊），依解析度快取
  indices(N) {
    if (this.idx[N]) return this.idx[N];
    const R = N + 1, I = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * R + i, b = a + 1, c = a + R, d = c + 1; I.push(a, c, d, a, d, b); }
    // 裙邊：四條邊各一列向下的頂點，接在主格點之後
    const base = R * R, edge = [];
    for (let i = 0; i < R; i++) edge.push(i);                 // 北
    for (let j = 1; j < R; j++) edge.push(j * R + N);           // 東
    for (let i = N - 1; i >= 0; i--) edge.push(N * R + i);      // 南
    for (let j = N - 1; j >= 1; j--) edge.push(j * R);          // 西
    const E = edge.length;
    for (let k = 0; k < E; k++) { const a = edge[k], b = edge[(k + 1) % E], c = base + k, d = base + (k + 1) % E; I.push(a, b, d, a, d, c); }
    return this.idx[N] = { ib: GFX.ibuf(new Uint32Array(I)), count: I.length, edge };
  },
  build(node) {
    const N = Q.terrRes, R = N + 1, sz = node.size, step = sz / N, x0 = node.x0, z0 = node.z0;
    const H = new Float32Array((R + 2) * (R + 2)), coarse = sz > 2048;
    for (let j = -1; j <= R; j++) for (let i = -1; i <= R; i++) { const x = x0 + i * step, z = z0 + j * step; H[(j + 1) * (R + 2) + i + 1] = coarse ? heightCoarse(x, z) : heightAt(x, z); }
    const ix = this.indices(N), E = ix.edge.length, V = new Float32Array((R * R + E) * 10);
    let mn = 1e9, mx = -1e9;
    const put = (o, x, y, z, nx, ny, nz, m0, m1, m2, m3) => { V[o] = x; V[o + 1] = y; V[o + 2] = z; V[o + 3] = nx; V[o + 4] = ny; V[o + 5] = nz; V[o + 6] = m0; V[o + 7] = m1; V[o + 8] = m2; V[o + 9] = m3; };
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const k = (j + 1) * (R + 2) + i + 1, h = H[k], x = x0 + i * step, z = z0 + j * step;
      let nx = H[k - 1] - H[k + 1], ny = 2 * step, nz = H[k - (R + 2)] - H[k + (R + 2)]; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const b = biomeAt(x, z), fl = flagAt(x, z);
      const det = inWorld(x, z) ? gridSample(HD, x, z) : 2;
      const rock = Math.max(sstep(.84, .62, ny), sstep(380, 760, h) * .75, (fl & 1) ? sstep(.9, .74, ny) : 0, sstep(2.5, 5, det) * sstep(.95, .8, ny));
      const wl = waterLevelAt(x, z);
      const sand = Math.max((fl & 8) ? sstep(9, 2.5, h - wl) : 0, sstep(-.5, -3, h - SEA) * (1 - b[3] * .6), (fl & 6) ? sstep(1.5, -.5, h - wl) : 0) * (1 - rock * .7);
      put((j * R + i) * 10, x, h, z, nx, ny, nz, rock, sand, b[0], b[1]);
      mn = Math.min(mn, h); mx = Math.max(mx, h);
    }
    const drop = step * 2.5 + 4;
    for (let k = 0; k < E; k++) { const s = ix.edge[k] * 10, o = (R * R + k) * 10; for (let c = 0; c < 10; c++) V[o + c] = V[s + c]; V[o + 1] -= drop; }
    node.vb = GFX.vbuf(V); node.mn = mn - drop; node.mx = mx;
    node.mesh = { vb: node.vb, ib: ix.ib, count: ix.count };
    node.ready = true; this.built++;
  },
  get(l, i, j) {
    const k = this.key(l, i, j); let n = this.nodes.get(k);
    if (!n) { const size = TERR_ROOT / (1 << l); n = { l, i, j, size, x0: -TERR_ROOT / 2 + i * size, z0: -TERR_ROOT / 2 + j * size, ready: false, queued: false, used: 0, mn: -200, mx: 900 }; n.cx = n.x0 + size / 2; n.cz = n.z0 + size / 2; this.nodes.set(k, n); }
    return n;
  },
  // 依相機位置選出要畫的節點
  update(cam, planes) {
    this.frame++; const out = this.drawList; out.length = 0; const want = [];
    const lodK = Q.terrLod;
    // 不變條件：只有在節點已建好時才會走到它（根節點在初始化時就建好）
    const visit = n => {
      n.used = this.frame;
      if (!sphereVisible(planes, n.cx, (n.mn + n.mx) / 2, n.cz, Math.hypot(n.size * .71, (n.mx - n.mn) * .5))) return;
      const cy = clamp(cam[1], n.mn, n.mx), dx = Math.max(Math.abs(cam[0] - n.cx) - n.size / 2, 0), dz = Math.max(Math.abs(cam[2] - n.cz) - n.size / 2, 0);
      const d = Math.hypot(dx, cam[1] - cy, dz);
      if (n.size > TERR_MIN && d < n.size * lodK) {
        let all = true; const ch = [];
        for (let c = 0; c < 4; c++) { const cn = this.get(n.l + 1, n.i * 2 + (c & 1), n.j * 2 + (c >> 1)); cn.used = this.frame; ch.push(cn); if (!cn.ready) { all = false; if (!cn.queued) { cn.queued = true; want.push([cn, d]); } } }
        if (all) { for (const cn of ch) visit(cn); return; }
      }
      out.push(n);
    };
    const root = this.get(0, 0, 0); if (!root.ready) this.build(root);
    visit(root);
    for (const w of want) this.queue.push(w);
    // 依距離建立
    if (this.queue.length) {
      this.queue.sort((a, b) => a[1] - b[1]);
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < this.budgetMs) { const [n] = this.queue.shift(); n.queued = false; if (!n.ready) this.build(n); }
      if (this.queue.length > 400) { this.queue.slice(400).forEach(w => w[0].queued = false); this.queue.length = 400; }
    }
    // 釋放太久沒用的節點
    if (this.nodes.size > this.maxCache && (this.frame & 31) === 0) {
      const arr = [...this.nodes.values()].filter(n => n.ready && n.l > 1 && this.frame - n.used > 120).sort((a, b) => a.used - b.used);
      for (let k = 0; k < arr.length && this.nodes.size > this.maxCache * .8; k++) { const n = arr[k]; GFX.free(n.vb); this.nodes.delete(this.key(n.l, n.i, n.j)); }
    }
    return out;
  },
  // 載入時先把相機附近建好
  prewarm(cam, planes, ms) { const b = this.budgetMs; this.budgetMs = ms; for (let k = 0; k < 6; k++) this.update(cam, planes); this.budgetMs = b; },
  clear() { for (const n of this.nodes.values()) if (n.vb) GFX.free(n.vb); this.nodes.clear(); this.queue.length = 0; for (const k in this.idx) GFX.free(this.idx[k].ib); this.idx = {}; },
};
