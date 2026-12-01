/* ───────── render：串接陰影（1–4 層，放在 2×2 圖集） ─────────
   每層以包圍球建立正交投影，中心對齊陰影貼圖的像素格，移動時陰影邊緣不會閃爍。 */
const Shadows = {
  rt: null, size: 0, mats: [M4.id(), M4.id(), M4.id(), M4.id()], splits: [0, 0, 0, 0], planes: [null, null, null, null], n: 0, G: new Float32Array(G_SIZE),
  init() { this.resize(); },
  resize() {
    const S = Q.shadow;
    if (this.rt && this.size === S) return;
    if (this.rt) GFX.freeRT(this.rt);
    this.size = S; this.rt = GFX.rt({ w: S, h: S, color: [], depth: 'cmp' }); GFX.setGlobalTex('tShadow', this.rt.depth);
  },
  compute() {
    const n = Q.cascades, D = Q.shadowDist; this.n = n;
    const fr = [[.06, 1], [.12, .4, 1], [.05, .18, .45, 1], [.035, .1, .28, 1]][n - 1].map(f => f * D);
    let prev = Cam.near; const L = Sky.sun[1] > .02 ? Sky.sun : PLANET_DIR;
    const asp = Frame.w / Frame.h, th = Math.tan(Cam.fov * DEG / 2);
    for (let k = 0; k < n; k++) {
      const far = fr[k];
      // 該段視錐的包圍球
      const mid = (prev + far) / 2, hw = far * th * Math.sqrt(1 + asp * asp);
      const r = Math.max(Math.hypot((far - prev) / 2, hw) * 1.04, 8);
      const e = Cam.eye || Cam.pos;
      let c = add(e, scl(Cam.f, mid));
      const S2 = this.size / 2, texel = 2 * r / S2;
      // 在光源空間對齊像素格
      const up = Math.abs(L[1]) > .99 ? [1, 0, 0] : [0, 1, 0];
      const lz = norm(L), lx = norm(cross(up, lz)), ly = cross(lz, lx);
      let px = dot(c, lx), py = dot(c, ly), pz = dot(c, lz);
      px = Math.floor(px / texel) * texel; py = Math.floor(py / texel) * texel;
      c = add(add(scl(lx, px), scl(ly, py)), scl(lz, pz));
      const back = r + 2200, eye = add(c, scl(lz, back));
      const view = M4.view(eye, scl(lz, -1), up), proj = M4.ortho(-r, r, -r, r, 1, back + r + 400, GFX.reversedZ);
      M4.mul(proj, view, this.mats[k]);
      this.planes[k] = frustumPlanes(this.mats[k], this.planes[k]);
      this.splits[k] = far; prev = far * .92;
    }
    for (let k = n; k < 4; k++) this.splits[k] = 1e9;
  },
  render(terrList) {
    const on = Q.cascades > 0 && (Sky.sun[1] > -.05 || Sky.moonC[2] > .02);
    gset4('shQ', 1 / this.size, Q.cascades, 0, on ? 1 : 0);
    if (!on) { GFX.setGlobals(0, G); return; }
    this.compute();
    for (let k = 0; k < 4; k++) gset('sh' + k, this.mats[Math.min(k, this.n - 1)]);
    gset4('shS', this.splits[0], this.splits[1], this.splits[2], this.splits[Math.max(0, this.n - 1)]);
    GFX.setGlobals(0, G);
    GFX.pass({ target: this.rt, clearDepth: true, shadow: true });
    const S2 = this.size / 2, gpu = GFX.kind === 'webgpu';
    const save = new Float32Array(G);
    for (let k = 0; k < this.n; k++) {
      this.G.set(save); this.G.set(this.mats[k], G_OFF.vp);
      GFX.setGlobals(1 + k, this.G);
      const cx = k % 2, cy = (k / 2) | 0;
      GFX.pass({ target: this.rt, shadow: true, globals: 1 + k, viewport: [cx * S2, (gpu ? cy : 1 - cy) * S2, S2, S2] });
      const P = this.planes[k];
      // 地形：近兩層才畫（遠層靠地形本身的明暗與 AO）
      if (k < 3) for (const n of terrList) { if (sphereVisible(P, n.cx, (n.mn + n.mx) / 2, n.cz, Math.hypot(n.size * .71, (n.mx - n.mn) * .5))) GFX.draw(PIPE.terrainSh, n.mesh, null, 1, null); }
      Hooks.shadow.forEach(f => f(k, P));
    }
  },
};
