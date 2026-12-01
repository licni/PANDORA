/* ───────── render：WebGPU 後端 ─────────
   錄製式介面：每幀 begin() → pass()/draw()/copyTex() … → submit()。
   每次繪製的小常數（D 區塊）先寫進 CPU 環形緩衝，submit 時一次上傳，再用動態位移繫結。 */
const FMT_GPU = { rgba8: 'rgba8unorm', rgba16f: 'rgba16float', r16f: 'r16float', rgba32f: 'rgba32float', r32f: 'r32float', r8: 'r8unorm', rg8: 'rg8unorm', depth32f: 'depth32float' };
const BPP = { rgba8: 4, rgba16f: 8, r16f: 2, rgba32f: 16, r32f: 4, r8: 1, rg8: 2 };
// float32 → float16（上傳半精度貼圖用）
const _f32 = new Float32Array(1), _u32 = new Uint32Array(_f32.buffer);
function toHalf(v) {
  _f32[0] = v; const x = _u32[0], s = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) { if (e < -10) return s; m |= 0x800000; return s | ((m >> (1 - e)) + 0x1000) >> 13; }
  if (e >= 31) return s | 0x7c00;
  return s | (e << 10) | ((m + 0x1000) >> 13);
}
function halfArray(f) { const o = new Uint16Array(f.length); for (let i = 0; i < f.length; i++) o[i] = toHalf(f[i]); return o; }
// 在 CPU 產生 mipmap（8 位元貼圖）
function mipChain(data, w, h, ch) {
  const out = [data]; let cw = w, chh = h, p = data;
  while (cw > 1 || chh > 1) {
    const nw = Math.max(1, cw >> 1), nh = Math.max(1, chh >> 1), n = new Uint8Array(nw * nh * ch);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let c = 0; c < ch; c++) {
      const x0 = Math.min(cw - 1, x * 2), x1 = Math.min(cw - 1, x * 2 + 1), y0 = Math.min(chh - 1, y * 2), y1 = Math.min(chh - 1, y * 2 + 1);
      n[(y * nw + x) * ch + c] = (p[(y0 * cw + x0) * ch + c] + p[(y0 * cw + x1) * ch + c] + p[(y1 * cw + x0) * ch + c] + p[(y1 * cw + x1) * ch + c] + 2) >> 2;
    }
    out.push(n); p = n; cw = nw; chh = nh;
  }
  return out;
}

async function createGfxGPU(canvas) {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('沒有可用的 WebGPU 介面卡');
  const want = ['float32-filterable', 'rg11b10ufloat-renderable'].filter(f => adapter.features.has(f));
  const device = await adapter.requestDevice({ requiredFeatures: want, requiredLimits: { maxTextureDimension2D: Math.min(8192, adapter.limits.maxTextureDimension2D), maxBufferSize: Math.min(adapter.limits.maxBufferSize, 512 * 1024 * 1024), maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 256 * 1024 * 1024) } });
  let lost = null; device.lost.then(i => { lost = i; console.error('WebGPU 裝置遺失：' + i.message); });
  device.addEventListener && device.addEventListener('uncapturederror', e => { console.error('WebGPU 錯誤：' + e.error.message); GFX_ERR.push(e.error.message); });
  const ctx = canvas.getContext('webgpu'), screenFmt = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format: screenFmt, alphaMode: 'opaque' });
  const BU = GPUBufferUsage, TU = GPUTextureUsage, SS = GPUShaderStage;
  const samplers = {
    sRep: device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 }),
    sClamp: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }),
    sCmp: device.createSampler({ magFilter: 'linear', minFilter: 'linear', compare: 'less-equal' }),
    sNear: device.createSampler({}),
  };
  const sL = device.createSampler({ magFilter: 'linear', minFilter: 'linear' }), sLn = device.createSampler({});
  const vis = SS.VERTEX | SS.FRAGMENT;
  const L0 = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: vis, buffer: {} },
    { binding: 1, visibility: vis, sampler: {} }, { binding: 2, visibility: vis, sampler: {} }, { binding: 3, visibility: vis, sampler: { type: 'comparison' } }, { binding: 4, visibility: vis, sampler: { type: 'non-filtering' } },
    ...GTEX.map((t, i) => ({ binding: 5 + i, visibility: vis, texture: { sampleType: t[2], viewDimension: t[1] === '3d' ? '3d' : '2d' } }))] });
  const L1 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: vis, buffer: { hasDynamicOffset: true, minBindingSize: 256 } }] });
  const NSLOT = 16384, ringCPU = new Float32Array(NSLOT * 64), ringGPU = device.createBuffer({ size: NSLOT * 256, usage: BU.UNIFORM | BU.COPY_DST });
  const BG1 = device.createBindGroup({ layout: L1, entries: [{ binding: 0, resource: { buffer: ringGPU, size: 256 } }] });
  const NG = 8, gBufs = [], gCPU = [];
  for (let i = 0; i < NG; i++) { gBufs.push(device.createBuffer({ size: G_SIZE * 4, usage: BU.UNIFORM | BU.COPY_DST })); gCPU.push(new Float32Array(G_SIZE)); }
  const gtex = {}; let gver = 1; const bg0Cache = new Map();
  let nextId = 1;
  const G = {
    kind: 'webgpu', device, reversedZ: true, caps: { hdr: true, f32filter: want.includes('float32-filterable') }, screenFmt,
    stats: { draws: 0, tris: 0 },
    buf(data, usage, size) {
      const sz = Math.max(16, Math.ceil((data ? data.byteLength : size) / 4) * 4);
      const b = device.createBuffer({ size: sz, usage: usage | BU.COPY_DST, mappedAtCreation: !!data });
      if (data) { new Uint8Array(b.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)); b.unmap(); }
      return { b, size: sz, id: nextId++ };
    },
    vbuf(data, bytes) { return this.buf(data, BU.VERTEX, bytes); },
    ibuf(data) { const o = this.buf(data, BU.INDEX); o.u16 = data instanceof Uint16Array; return o; },
    write(buf, data, off = 0) { device.queue.writeBuffer(buf.b, off, data.buffer, data.byteOffset, data.byteLength); },
    free(o) { if (o && o.b) o.b.destroy(); if (o && o.t) o.t.destroy(); },
    tex(o) {
      const fmt = FMT_GPU[o.fmt], dim3 = o.dim === '3d';
      const levels = o.mips && o.fmt === 'rgba8' ? Math.floor(Math.log2(Math.max(o.w, o.h))) + 1 : 1;
      const usage = TU.TEXTURE_BINDING | TU.COPY_DST | (o.rt ? TU.RENDER_ATTACHMENT | TU.COPY_SRC : 0);
      const t = device.createTexture({ size: [o.w, o.h, o.d || 1], format: fmt, dimension: dim3 ? '3d' : '2d', mipLevelCount: levels, usage });
      const T = { t, view: t.createView(), w: o.w, h: o.h, d: o.d || 1, fmt: o.fmt, id: nextId++ };
      if (o.data) {
        if (levels > 1) { const ch = mipChain(o.data, o.w, o.h, 4); ch.forEach((a, i) => { const w = Math.max(1, o.w >> i), h = Math.max(1, o.h >> i); device.queue.writeTexture({ texture: t, mipLevel: i }, a, { bytesPerRow: w * 4, rowsPerImage: h }, [w, h]); }); }
        else this.writeTex(T, o.data);
      }
      return T;
    },
    writeTex(T, data, x = 0, y = 0, w = T.w, h = T.h) {
      let d = data; if ((T.fmt === 'rgba16f' || T.fmt === 'r16f') && data instanceof Float32Array) d = halfArray(data);
      device.queue.writeTexture({ texture: T.t, origin: [x, y, 0] }, d, { bytesPerRow: w * BPP[T.fmt], rowsPerImage: h }, [w, h, T.d]);
    },
    rt(o) {
      const R = { w: o.w, h: o.h, color: [], depth: null, id: nextId++ };
      for (const f of o.color || []) R.color.push(this.tex({ w: o.w, h: o.h, fmt: f, rt: true }));
      if (o.depth) { const t = device.createTexture({ size: [o.w, o.h], format: 'depth32float', usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING | TU.COPY_SRC | TU.COPY_DST }); R.depth = { t, view: t.createView(), w: o.w, h: o.h, fmt: 'depth32f', id: nextId++ }; }
      return R;
    },
    freeRT(R) { if (!R) return; R.color.forEach(c => c.t.destroy()); if (R.depth) R.depth.t.destroy(); },
    depthTex(w, h) { const t = device.createTexture({ size: [w, h], format: 'depth32float', usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING | TU.COPY_DST | TU.COPY_SRC }); return { t, view: t.createView(), w, h, fmt: 'depth32f', id: nextId++ }; },
    setGlobalTex(name, T) { if (gtex[name] !== T) { gtex[name] = T; gver++; } },
    setGlobals(slot, f32) { gCPU[slot].set(f32); device.queue.writeBuffer(gBufs[slot], 0, gCPU[slot]); },
    pipes: [],
    pipe(prog, st) {
      st = Object.assign({ target: 'hdr', blend: 'none', depth: 'main', write: true, cull: 'none', topo: 'tri' }, st || {});
      const P = PROGS[prog], code = buildWGSL(prog, true), shadow = st.target === 'shadow';
      const mod = device.createShaderModule({ code, label: prog });
      mod.getCompilationInfo().then(info => { for (const m of info.messages) if (m.type === 'error') { const r = shaderErrorReport(code, m.lineNum, m.message, prog); console.error(r); GFX_ERR.push(r); } });
      const layouts = [L0, L1]; let L2 = null;
      if (P.tex && P.tex.length) { L2 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: vis, sampler: {} }, { binding: 1, visibility: vis, sampler: { type: 'non-filtering' } }, ...P.tex.map((t, i) => ({ binding: 2 + i, visibility: vis, texture: { sampleType: t[1] === 'depth' ? 'depth' : t[1] === 'unf' ? 'unfilterable-float' : 'float' } }))] }); layouts.push(L2); }
      const bufs = [];
      const vin = P.vin || [], iin = P.iin || [];
      let loc = 0;
      if (vin.length) { let off = 0; bufs.push({ arrayStride: attrStride(vin) * 4, attributes: vin.map(a => { const r = { shaderLocation: loc++, offset: off, format: 'float32' + (ATTR_SIZE[a[1]] > 1 ? 'x' + ATTR_SIZE[a[1]] : '') }; off += ATTR_SIZE[a[1]] * 4; return r; }) }); }
      if (iin.length) { let off = 0; bufs.push({ arrayStride: attrStride(iin) * 4, stepMode: 'instance', attributes: iin.map(a => { const r = { shaderLocation: loc++, offset: off, format: 'float32' + (ATTR_SIZE[a[1]] > 1 ? 'x' + ATTR_SIZE[a[1]] : '') }; off += ATTR_SIZE[a[1]] * 4; return r; }) }); }
      const fmtOf = { hdr: 'rgba16float', half: 'rgba16float', lut: 'rgba16float', ldr: 'rgba8unorm', screen: screenFmt, r16: 'r16float' };
      const blends = { none: undefined, alpha: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } },
        premul: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } },
        add: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } } };
      const desc = { label: prog, layout: device.createPipelineLayout({ bindGroupLayouts: layouts }), vertex: { module: mod, entryPoint: 'vs', buffers: bufs },
        primitive: { topology: st.topo === 'strip' ? 'triangle-strip' : st.topo === 'line' ? 'line-list' : 'triangle-list', cullMode: st.cull, frontFace: 'ccw' } };
      if (shadow) { desc.depthStencil = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less-equal', depthBias: 2, depthBiasSlopeScale: 2.0, depthBiasClamp: 0.01 }; if (P.shadowFrag) desc.fragment = { module: mod, entryPoint: 'fsS', targets: [] }; }
      else {
        desc.fragment = { module: mod, entryPoint: 'fs', targets: [{ format: fmtOf[st.target], blend: blends[st.blend], writeMask: st.mask === undefined ? 0xF : st.mask }] };
        if (st.target === 'hdr') desc.depthStencil = { format: 'depth32float', depthWriteEnabled: st.depth !== 'none' && st.write, depthCompare: st.depth === 'none' ? 'always' : 'greater-equal' };
      }
      const pl = device.createRenderPipeline(desc);
      const o = { pl, L2, prog, st, id: nextId++, P }; this.pipes.push(o); return o;
    },
    // ── 錄製 ──
    _cmds: [], _ring: 0, _cur: null,
    begin() { this._cmds.length = 0; this._ring = 0; this._cur = null; this.stats.draws = 0; this.stats.tris = 0; },
    pass(o) { this._cur = { k: 'pass', o, draws: [] }; this._cmds.push(this._cur); return this._cur; },
    draw(P, mesh, inst, n, dr, ltex) {
      let slot = -1;
      if (dr) { slot = this._ring++; if (slot >= NSLOT) { console.warn('每幀繪製次數超過上限'); return; } ringCPU.set(dr, slot * 64); }
      this._cur.draws.push({ P, mesh, inst, n, slot, ltex });
    },
    copyTex(src, dst) { this._cmds.push({ k: 'copy', src, dst }); this._cur = null; },
    _bg0(slot, tgt) {
      // 正在被寫入的貼圖不能同時繫結，換成替身
      let busyKey = ''; const busy = new Set();
      if (tgt !== 'screen') { tgt.color.forEach(t => busy.add(t.id)); if (tgt.depth) busy.add(tgt.depth.id); }
      GTEX.forEach(t => { const T = gtex[t[0]]; if (T && busy.has(T.id)) busyKey += t[0]; });
      const key = slot + ':' + busyKey + ':' + gver; let bg = bg0Cache.get(key);
      if (!bg) {
        if (bg0Cache.size > 64) bg0Cache.clear();
        const entries = [{ binding: 0, resource: { buffer: gBufs[slot] } }, ...GSAMP.map((s, i) => ({ binding: 1 + i, resource: samplers[s] }))];
        GTEX.forEach((t, i) => { let T = gtex[t[0]]; if (T && busy.has(T.id)) T = t[1] === 'depth' ? gtex.__dummyDepth : t[1] === '3d' ? gtex.__dummy3D : t[2] === 'unfilterable-float' ? gtex.__dummyF : gtex.__dummy2D; entries.push({ binding: 5 + i, resource: T.view }); });
        bg = device.createBindGroup({ layout: L0, entries }); bg0Cache.set(key, bg);
      }
      return bg;
    },
    _bg2cache: new Map(),
    _bg2(P, ltex) {
      let key = P.prog; for (const t of P.P.tex) key += ':' + ltex[t[0]].id;
      let bg = this._bg2cache.get(key);
      if (!bg) { if (this._bg2cache.size > 256) this._bg2cache.clear(); bg = device.createBindGroup({ layout: P.L2, entries: [{ binding: 0, resource: sL }, { binding: 1, resource: sLn }, ...P.P.tex.map((t, i) => ({ binding: 2 + i, resource: ltex[t[0]].view }))] }); this._bg2cache.set(key, bg); }
      return bg;
    },
    submit() {
      if (lost) return;
      if (this._ring) device.queue.writeBuffer(ringGPU, 0, ringCPU.buffer, 0, this._ring * 256);
      const enc = device.createCommandEncoder();
      let screenView = null;
      for (const c of this._cmds) {
        if (c.k === 'copy') { enc.copyTextureToTexture({ texture: c.src.t }, { texture: c.dst.t }, [c.src.w, c.src.h]); continue; }
        const o = c.o, tgt = o.target;
        const pd = { colorAttachments: [] };
        if (tgt === 'screen') { if (!screenView) screenView = ctx.getCurrentTexture().createView(); pd.colorAttachments.push({ view: screenView, loadOp: o.clear ? 'clear' : 'load', clearValue: o.clear || [0, 0, 0, 1], storeOp: 'store' }); }
        else {
          for (const T of tgt.color) pd.colorAttachments.push({ view: T.view, loadOp: o.clear ? 'clear' : 'load', clearValue: o.clear || [0, 0, 0, 0], storeOp: 'store' });
          if (tgt.depth) pd.depthStencilAttachment = { view: tgt.depth.view, depthLoadOp: o.clearDepth ? 'clear' : 'load', depthClearValue: o.shadow ? 1 : 0, depthStoreOp: 'store' };
        }
        const ps = enc.beginRenderPass(pd);
        if (o.viewport) { const v = o.viewport; ps.setViewport(v[0], v[1], v[2], v[3], 0, 1); ps.setScissorRect(v[0] | 0, v[1] | 0, v[2] | 0, v[3] | 0); }
        ps.setBindGroup(0, this._bg0(o.globals || 0, tgt));
        let curP = null;
        for (const d of c.draws) {
          if (d.P !== curP) { ps.setPipeline(d.P.pl); curP = d.P; }
          ps.setBindGroup(1, BG1, [Math.max(0, d.slot) * 256]);
          if (d.P.L2) ps.setBindGroup(2, this._bg2(d.P, d.ltex));
          const m = d.mesh; let vbSlot = 0;
          if (m.vb) ps.setVertexBuffer(vbSlot++, m.vb.b);
          if (d.inst) ps.setVertexBuffer(vbSlot, d.inst.buf.b, d.inst.off || 0);
          if (m.ib) { ps.setIndexBuffer(m.ib.b, m.ib.u16 ? 'uint16' : 'uint32'); ps.drawIndexed(m.count, d.n || 1, m.first || 0); }
          else ps.draw(m.count, d.n || 1);
          this.stats.draws++; this.stats.tris += (m.count / 3) * (d.n || 1);
        }
        ps.end();
      }
      device.queue.submit([enc.finish()]);
      this.inflight++; device.queue.onSubmittedWorkDone().then(() => { this.inflight--; });
    },
    inflight: 0,
    resizeCanvas(w, h) { canvas.width = w; canvas.height = h; },
    lost: () => lost,
    // 除錯用：把 rgba8 貼圖讀回 CPU（無頭瀏覽器的截圖抓不到 WebGPU 畫布）
    async readTex(T) {
      const bpr = Math.ceil(T.w * 4 / 256) * 256, buf = device.createBuffer({ size: bpr * T.h, usage: BU.COPY_DST | BU.MAP_READ });
      const enc = device.createCommandEncoder(); enc.copyTextureToBuffer({ texture: T.t }, { buffer: buf, bytesPerRow: bpr }, [T.w, T.h]); device.queue.submit([enc.finish()]);
      await buf.mapAsync(GPUMapMode.READ); const src = new Uint8Array(buf.getMappedRange()), out = new Uint8ClampedArray(T.w * T.h * 4);
      for (let y = 0; y < T.h; y++) out.set(src.subarray(y * bpr, y * bpr + T.w * 4), y * T.w * 4);
      buf.unmap(); buf.destroy(); return out;
    },
  };
  G.setGlobalTex('__dummyDepth', G.depthTex(4, 4));
  G.setGlobalTex('__dummy2D', G.tex({ w: 1, h: 1, fmt: 'rgba16f', data: new Float32Array(4) }));
  G.setGlobalTex('__dummyF', G.tex({ w: 1, h: 1, fmt: 'rgba32f', data: new Float32Array(4) }));
  G.setGlobalTex('__dummy3D', G.tex({ w: 1, h: 1, d: 1, dim: '3d', fmt: 'r8', data: new Uint8Array(4) }));
  return G;
}
const GFX_ERR = [];
