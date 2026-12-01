/* ───────── water：瀑布與浮空島湖泊 ─────────
   浮空島：有湖的島在湖面放水面，從湖靠島緣的一側溢流成瀑布，往下落入雲海（漂移的島，水面與瀑布跟著移動）。
   峽谷：沿峽谷兩側找落差夠大的崖頂，放置落入峽谷的瀑布。山區：在陡峭山壁上放幾道細長瀑布。
   每道瀑布底部有持續的水霧粒子，也提供環境音效的位置。 */
const Falls = {
  list: [], lakes: [],
  init() {
    const r = mulberry(WORLDGEN_SEED + 77);
    // ── 浮空島湖泊與溢流瀑布 ──
    for (const f of World.islands) {
      if (!f.lake) continue;
      const [lx, lz, lr] = f.lake;
      let rim = 1e9; for (let k = 0; k < 24; k++) { const a = k / 24 * TAU; rim = Math.min(rim, f.topH(lx + Math.cos(a) * lr * 1.05, lz + Math.sin(a) * lr * 1.05)); }
      const level = rim - .5, g = [];
      const S = 40, V = [lx, level, lz, 0, 0];
      for (let k = 1; k <= 3; k++) for (let j = 0; j < S; j++) { const a = j / S * TAU, rr = lr * 1.15 * k / 3; V.push(lx + Math.cos(a) * rr, level, lz + Math.sin(a) * rr, 0, 0); }
      const I = []; for (let j = 0; j < S; j++) I.push(0, 1 + (j + 1) % S, 1 + j);
      for (let k = 0; k < 2; k++) for (let j = 0; j < S; j++) { const a = 1 + k * S + j, b = 1 + k * S + (j + 1) % S, c = a + S, d = b + S; I.push(a, b, d, a, d, c); }
      // 頂點是相對島中心的座標，畫的時候加上島的位置與漂移量
      this.lakes.push({ f, mesh: { vb: GFX.vbuf(new Float32Array(V)), ib: GFX.ibuf(new Uint32Array(I)), count: I.length } });
      // 溢流方向：湖心往島緣
      let dir = norm([lx, 0, lz]); if (!isFinite(dir[0]) || Math.hypot(lx, lz) < 1) { const a = r() * TAU; dir = [Math.cos(a), 0, Math.sin(a)]; }
      const edge = f.R * .96, top = [dir[0] * edge, Math.min(level, f.topH(dir[0] * edge, dir[2] * edge)) - .3, dir[2] * edge];
      const h = Math.min(f.pos[1] - 140, 520 + r() * 200), w = 5 + f.R * .07;
      const gg = waterfallGeo(new Geo(), top, dir, w, h, 1.2);
      this.list.push({ mesh: gg.upload(), f, base: top.slice(), bottom: [top[0] + dir[0] * Math.min(h * .12, 24), top[1] - h, top[2] + dir[2] * Math.min(h * .12, 24)], w, h, island: true });
    }
    // ── 峽谷壁上的瀑布 ──
    const L = CAN_L, n = L.length;
    for (let k = 0; k < 7; k++) {
      const i = Math.floor((.12 + k * .11) * n), p = L[Math.min(i, n - 1)], q = L[Math.min(i + 1, n - 1)];
      const t = norm([q[0] - p[0], 0, q[1] - p[1]]), side = (k & 1 ? 1 : -1), nrm = [-t[2] * side, 0, t[0] * side];
      const floor = heightAt(p[0], p[1]);
      // 由谷底往外找第一個高出谷底 70 m 以上的崖頂
      for (let d = 40; d < 520; d += 6) {
        const x = p[0] + nrm[0] * d, z = p[1] + nrm[2] * d, h = heightAt(x, z);
        if (h - floor > 70) {
          const dirIn = [-nrm[0], 0, -nrm[2]], top = [x + dirIn[0] * 3, h - .2, z + dirIn[2] * 3];
          const drop = h - Math.max(floor, Water.levelAt(x, z)) + 2, w = 8 + r() * 10;
          this.list.push({ mesh: waterfallGeo(new Geo(), top, dirIn, w, drop, .6).upload(), f: null, base: top, bottom: [x + dirIn[0] * Math.min(drop * .12, 24), h - drop, z + dirIn[2] * Math.min(drop * .12, 24)], w, h: drop });
          break;
        }
      }
    }
    // ── 山壁上的細瀑布 ──
    let made = 0;
    for (let k = 0; k < 400 && made < 5; k++) {
      const x = -800 + r() * 2600, z = -2600 + r() * 1500; const h = heightAt(x, z); if (h < 250) continue;
      for (let a = 0; a < TAU && made < 5; a += TAU / 8) {
        const dir = [Math.cos(a), 0, Math.sin(a)], x2 = x + dir[0] * 40, z2 = z + dir[2] * 40, h2 = heightAt(x2, z2);
        if (h - h2 > 60) { const drop = h - h2 + 10; this.list.push({ mesh: waterfallGeo(new Geo(), [x, h - .3, z], dir, 4 + r() * 4, drop, .5).upload(), f: null, base: [x, h, z], bottom: [x2, h2, z2], w: 5, h: drop }); made++; break; }
      }
    }
    // 底部水霧
    for (const F of this.list) {
      Effects.emitters.push({ fall: F, p: F.bottom.slice(), r: 1500, rate: 6 + F.w * .8, fn: E => {
        const F = E.fall, o = F.f ? add(F.f.pos, F.f.off || [0, 0, 0]) : [0, 0, 0], b = add(F.bottom, o);
        // 落入雲海的島瀑布底部不產生水霧（看不到也碰不到水面）
        if (F.island) return;
        Effects.emit([b[0] + Effects.R(F.w * .6), b[1] + 1, b[2] + Effects.R(F.w * .6)], [Effects.R(3), 2 + Math.random() * 4, Effects.R(3)], 2 + F.w * .25, [.85, .9, .95, .22], 0, 3 + Math.random() * 2, { grow: 3 + F.w * .3, drag: .8, grav: -.2 });
      } });
    }
  },
  pos(F) { return F.f ? add(F.f.pos, F.f.off || [0, 0, 0]) : [0, 0, 0]; },
  draw() {
    const cam = Cam.pos;
    for (const L of this.lakes) { const o = add(L.f.pos, L.f.off || [0, 0, 0]); if (dist3(o, cam) > 5000 || !sphereVisible(Cam.planes, o[0], o[1], o[2], L.f.R)) continue; GFX.draw(PIPE.inland, L.mesh, null, 1, new Float32Array([1, 0, 0, 0, 0, .15, .5, 1.2, o[0], o[1], o[2], 6])); }
    for (const F of this.list) {
      const o = this.pos(F), b = add(F.base, o); if (dist3(b, cam) > 7000) continue;
      if (!sphereVisible(Cam.planes, b[0], b[1] - F.h / 2, b[2], F.h * .6 + F.w)) continue;
      GFX.draw(PIPE.waterfall, F.mesh, null, 1, new Float32Array([o[0], o[1], o[2], 0]));
    }
  },
  // 最近的瀑布（音效用）
  nearest(p) { let best = null, bd = 1e9; for (const F of this.list) { const o = this.pos(F), a = add(F.base, o), b = add(F.bottom, o), y = clamp(p[1], b[1], a[1]); const d = Math.hypot(p[0] - a[0], p[1] - y, p[2] - a[2]); if (d < bd) { bd = d; best = F; } } return best ? { F: best, d: bd } : null; },
};
Hooks.late.push(ev => { if (ev === 'init') Falls.init(); });
Hooks.transparent.push(() => Falls.draw());
