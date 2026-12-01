/* ───────── render：WebGL2 後端（與 WebGPU 後端相同的錄製式介面） ───────── */
function createGfxGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) throw new Error('瀏覽器不支援 WebGL2');
  const cbf = !!gl.getExtension('EXT_color_buffer_float'); gl.getExtension('EXT_color_buffer_half_float');
  const f32lin = !!gl.getExtension('OES_texture_float_linear');
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const ALIGN = Math.max(256, gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT));
  const FMT = {
    rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], rgba16f: [gl.RGBA16F, gl.RGBA, gl.FLOAT], r16f: [gl.R16F, gl.RED, gl.FLOAT], rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
    r32f: [gl.R32F, gl.RED, gl.FLOAT], r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE], rg8: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE], depth32f: [gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT],
  };
  const hdrFmt = cbf ? 'rgba16f' : 'rgba8';
  let nextId = 1;
  const NSLOT = 16384, ringCPU = new Float32Array(NSLOT * ALIGN / 4), ring = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, ring); gl.bufferData(gl.UNIFORM_BUFFER, ringCPU.byteLength, gl.DYNAMIC_DRAW);
  const NG = 8, gBufs = [];
  for (let i = 0; i < NG; i++) { const b = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, b); gl.bufferData(gl.UNIFORM_BUFFER, G_SIZE * 4, gl.DYNAMIC_DRAW); gBufs.push(b); }
  const gtex = {};
  const fbCache = new Map(), readFB = gl.createFramebuffer(), drawFB = gl.createFramebuffer();
  const st = { prog: null, depthTest: null, depthWrite: null, blend: null, cull: null };
  const G = {
    kind: 'webgl2', gl, reversedZ: false, caps: { hdr: cbf, f32filter: f32lin }, hdrFmt, stats: { draws: 0, tris: 0 },
    vbuf(data, bytes) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); else gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW); return { b, size: data ? data.byteLength : bytes, id: nextId++, tgt: gl.ARRAY_BUFFER }; },
    ibuf(data) { const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW); return { b, size: data.byteLength, id: nextId++, u16: data instanceof Uint16Array, tgt: gl.ELEMENT_ARRAY_BUFFER }; },
    write(buf, data, off = 0) { gl.bindBuffer(gl.ARRAY_BUFFER, buf.b); gl.bufferSubData(gl.ARRAY_BUFFER, off, data); },
    free(o) { if (!o) return; if (o.b) gl.deleteBuffer(o.b); if (o.t) gl.deleteTexture(o.t); if (o.vaos) o.vaos.forEach(v => gl.deleteVertexArray(v)); },
    tex(o) {
      const t = gl.createTexture(), dim3 = o.dim === '3d', T3 = dim3 ? gl.TEXTURE_3D : gl.TEXTURE_2D, f = FMT[o.fmt];
      gl.bindTexture(T3, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (dim3) gl.texImage3D(T3, 0, f[0], o.w, o.h, o.d, 0, f[1], f[2], o.data || null);
      else gl.texImage2D(T3, 0, f[0], o.w, o.h, 0, f[1], f[2], o.data || null);
      const isF32 = o.fmt === 'rgba32f' || o.fmt === 'r32f', lin = o.filter !== 'nearest' && (!isF32 || f32lin) && o.fmt !== 'depth32f';
      const mips = o.mips && o.fmt === 'rgba8';
      if (mips) gl.generateMipmap(T3);
      gl.texParameteri(T3, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : lin ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(T3, gl.TEXTURE_MAG_FILTER, lin ? gl.LINEAR : gl.NEAREST);
      const wrap = o.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(T3, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(T3, gl.TEXTURE_WRAP_T, wrap); if (dim3) gl.texParameteri(T3, gl.TEXTURE_WRAP_R, wrap);
      if (mips && aniso) gl.texParameterf(T3, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      return { t, w: o.w, h: o.h, d: o.d || 1, fmt: o.fmt, dim3, id: nextId++ };
    },
    writeTex(T, data, x = 0, y = 0, w = T.w, h = T.h) {
      const f = FMT[T.fmt]; gl.bindTexture(gl.TEXTURE_2D, T.t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, f[1], f[2], data);
    },
    depthTex(w, h, cmp) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, cmp ? gl.LINEAR : gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, cmp ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (cmp) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
      return { t, w, h, fmt: 'depth32f', id: nextId++ };
    },
    rt(o) {
      const R = { w: o.w, h: o.h, color: [], depth: null, id: nextId++ };
      for (let f of o.color || []) { if (f === 'rgba16f' && !cbf) f = 'rgba8'; R.color.push(this.tex({ w: o.w, h: o.h, fmt: f })); }
      if (o.depth) R.depth = this.depthTex(o.w, o.h, o.depth === 'cmp');
      return R;
    },
    freeRT(R) { if (!R) return; R.color.forEach(c => gl.deleteTexture(c.t)); if (R.depth) gl.deleteTexture(R.depth.t); const fb = fbCache.get(R.id); if (fb) { gl.deleteFramebuffer(fb); fbCache.delete(R.id); } },
    setGlobalTex(name, T) { gtex[name] = T; },
    setGlobals(slot, f32) { gl.bindBuffer(gl.UNIFORM_BUFFER, gBufs[slot]); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, f32, 0, G_SIZE); },
    _compile(type, src, label) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s) || ''; const m = log.match(/ERROR:\s*\d+:(\d+):\s*(.*)/);
        const r = m ? shaderErrorReport(src, +m[1], m[2], label) : '【著色器錯誤】' + label + '\n' + log;
        console.error(r); GFX_ERR.push(r);
      }
      return s;
    },
    _progCache: new Map(),
    _program(prog, variant) {
      const key = prog + ':' + variant; if (this._progCache.has(key)) return this._progCache.get(key);
      const P = PROGS[prog], src = buildGLSL(prog, variant);
      const p = gl.createProgram();
      gl.attachShader(p, this._compile(gl.VERTEX_SHADER, src.vs, prog + '.vs')); gl.attachShader(p, this._compile(gl.FRAGMENT_SHADER, src.fs, prog + (variant === 'shadow' ? '.shadow' : '') + '.fs'));
      [...(P.vin || []), ...(P.iin || [])].forEach((a, i) => gl.bindAttribLocation(p, i, 'a_' + a[0]));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const r = '【著色器連結錯誤】' + prog + '：' + gl.getProgramInfoLog(p); console.error(r); GFX_ERR.push(r); }
      const bi = gl.getUniformBlockIndex(p, 'G_'); if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, 0);
      const bd = gl.getUniformBlockIndex(p, 'D_'); if (bd !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bd, 1);
      gl.useProgram(p); st.prog = p;
      GTEX.forEach((t, i) => { const u = gl.getUniformLocation(p, t[0]); if (u) gl.uniform1i(u, i); });
      (P.tex || []).forEach((t, i) => { const u = gl.getUniformLocation(p, t[0]); if (u) gl.uniform1i(u, GTEX.length + i); });
      const o = { p, P }; this._progCache.set(key, o); return o;
    },
    pipe(prog, s) {
      s = Object.assign({ target: 'hdr', blend: 'none', depth: 'main', write: true, cull: 'none', topo: 'tri' }, s || {});
      const pr = this._program(prog, s.target === 'shadow' ? 'shadow' : 'main');
      const P = PROGS[prog];
      return { prog, st: s, p: pr.p, P, id: nextId++, vin: P.vin || [], iin: P.iin || [], vstride: attrStride(P.vin || []) * 4, istride: attrStride(P.iin || []) * 4, lkey: (P.vin || []).map(a => a[1]).join(',') };
    },
    _cmds: [], _ring: 0, _cur: null,
    begin() { this._cmds.length = 0; this._ring = 0; this._cur = null; this.stats.draws = 0; this.stats.tris = 0; },
    pass(o) { this._cur = { k: 'pass', o, draws: [] }; this._cmds.push(this._cur); return this._cur; },
    draw(P, mesh, inst, n, dr, ltex) {
      let slot = -1;
      if (dr) { slot = this._ring++; if (slot >= NSLOT) return; ringCPU.set(dr, slot * ALIGN / 4); }
      this._cur.draws.push({ P, mesh, inst, n, slot, ltex });
    },
    copyTex(src, dst) { this._cmds.push({ k: 'copy', src, dst }); this._cur = null; },
    _fb(R) {
      let fb = fbCache.get(R.id); if (fb) return fb;
      fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      R.color.forEach((c, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, c.t, 0));
      if (R.depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, R.depth.t, 0);
      gl.drawBuffers(R.color.length ? R.color.map((c, i) => gl.COLOR_ATTACHMENT0 + i) : [gl.NONE]);
      const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER); if (s !== gl.FRAMEBUFFER_COMPLETE) console.error('FBO 不完整 ' + s);
      fbCache.set(R.id, fb); return fb;
    },
    _vao(mesh, P) {
      if (!mesh.vb) { if (!this._emptyVao) this._emptyVao = gl.createVertexArray(); return this._emptyVao; }
      mesh.vaos = mesh.vaos || new Map();
      let v = mesh.vaos.get(P.lkey + '|' + P.iin.length);
      if (!v) {
        v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vb.b);
        let off = 0; P.vin.forEach((a, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, ATTR_SIZE[a[1]], gl.FLOAT, false, P.vstride, off); gl.vertexAttribDivisor(i, 0); off += ATTR_SIZE[a[1]] * 4; });
        if (mesh.ib) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ib.b);
        mesh.vaos.set(P.lkey + '|' + P.iin.length, v);
      }
      return v;
    },
    _state(s) {
      const dt = s.target !== 'shadow' && s.depth === 'none' ? false : (s.target === 'hdr' || s.target === 'shadow');
      if (st.depthTest !== dt) { dt ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST); st.depthTest = dt; }
      if (dt) gl.depthFunc(gl.LEQUAL);
      const dw = dt && s.write !== false; if (st.depthWrite !== dw) { gl.depthMask(dw); st.depthWrite = dw; }
      if (st.blend !== s.blend) {
        if (s.blend === 'none') gl.disable(gl.BLEND);
        else { gl.enable(gl.BLEND); if (s.blend === 'alpha') gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); else if (s.blend === 'premul') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE); }
        st.blend = s.blend;
      }
      if (st.cull !== s.cull) { if (s.cull === 'none') gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(s.cull === 'front' ? gl.FRONT : gl.BACK); } st.cull = s.cull; }
      if (s.target === 'shadow') { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2.0, 4.0); } else gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.colorMask(true, true, true, s.mask === undefined || s.mask === 15);
    },
    submit() {
      if (gl.isContextLost()) return;
      if (this._ring) { gl.bindBuffer(gl.UNIFORM_BUFFER, ring); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, ringCPU, 0, this._ring * ALIGN / 4); }
      for (const c of this._cmds) {
        if (c.k === 'copy') {
          const isD = c.src.fmt === 'depth32f';
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFB); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawFB);
          const att = isD ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0;
          gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, isD ? gl.COLOR_ATTACHMENT0 : gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, null, 0);
          gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, isD ? gl.COLOR_ATTACHMENT0 : gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, null, 0);
          gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, att, gl.TEXTURE_2D, c.src.t, 0); gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, att, gl.TEXTURE_2D, c.dst.t, 0);
          if (!isD) { gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.drawBuffers([gl.COLOR_ATTACHMENT0]); } else { gl.readBuffer(gl.NONE); gl.drawBuffers([gl.NONE]); }
          gl.blitFramebuffer(0, 0, c.src.w, c.src.h, 0, 0, c.dst.w, c.dst.h, isD ? gl.DEPTH_BUFFER_BIT : gl.COLOR_BUFFER_BIT, gl.NEAREST);
          gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, att, gl.TEXTURE_2D, null, 0); gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, att, gl.TEXTURE_2D, null, 0);
          continue;
        }
        const o = c.o, tgt = o.target, scr = tgt === 'screen';
        gl.bindFramebuffer(gl.FRAMEBUFFER, scr ? null : this._fb(tgt));
        const W = scr ? canvas.width : tgt.w, H = scr ? canvas.height : tgt.h;
        if (o.viewport) { const v = o.viewport; const y = H - v[1] - v[3]; gl.viewport(v[0], y, v[2], v[3]); gl.enable(gl.SCISSOR_TEST); gl.scissor(v[0], y, v[2], v[3]); }
        else { gl.viewport(0, 0, W, H); gl.disable(gl.SCISSOR_TEST); }
        let bits = 0;
        if (o.clear && (scr || tgt.color.length)) { gl.colorMask(true, true, true, true); gl.clearColor(o.clear[0], o.clear[1], o.clear[2], o.clear[3]); bits |= gl.COLOR_BUFFER_BIT; }
        if (o.clearDepth && (scr || tgt.depth)) { gl.depthMask(true); st.depthWrite = true; gl.clearDepth(1); bits |= gl.DEPTH_BUFFER_BIT; }
        if (bits) gl.clear(bits);
        // 全域常數與貼圖；正在被寫入的貼圖換成替身，避免回饋迴圈
        gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, gBufs[o.globals || 0]);
        const busy = new Set(); if (!scr) { tgt.color.forEach(t => busy.add(t.id)); if (tgt.depth) busy.add(tgt.depth.id); }
        GTEX.forEach((t, i) => {
          let T = gtex[t[0]]; if (T && busy.has(T.id)) T = t[1] === 'depth' ? (t[3] === 'sCmp' ? gtex.__dummyCmp : gtex.__dummyDepth) : gtex.__dummy2D;
          gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(t[1] === '3d' ? gl.TEXTURE_3D : gl.TEXTURE_2D, T ? T.t : null);
        });
        let curP = null;
        for (const d of c.draws) {
          const P = d.P;
          if (P !== curP) { gl.useProgram(P.p); this._state(P.st); curP = P; }
          gl.bindBufferRange(gl.UNIFORM_BUFFER, 1, ring, Math.max(0, d.slot) * ALIGN, 256);
          if (P.P.tex) P.P.tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + GTEX.length + i); gl.bindTexture(gl.TEXTURE_2D, d.ltex[t[0]].t); });
          const m = d.mesh; gl.bindVertexArray(this._vao(m, P));
          if (d.inst && P.iin.length) {
            gl.bindBuffer(gl.ARRAY_BUFFER, d.inst.buf.b); let off = d.inst.off || 0; const base = P.vin.length;
            P.iin.forEach((a, i) => { gl.enableVertexAttribArray(base + i); gl.vertexAttribPointer(base + i, ATTR_SIZE[a[1]], gl.FLOAT, false, P.istride, off); gl.vertexAttribDivisor(base + i, 1); off += ATTR_SIZE[a[1]] * 4; });
          }
          const mode = P.st.topo === 'strip' ? gl.TRIANGLE_STRIP : P.st.topo === 'line' ? gl.LINES : gl.TRIANGLES;
          if (m.ib) gl.drawElementsInstanced(mode, m.count, m.ib.u16 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, (m.first || 0) * (m.ib.u16 ? 2 : 4), d.n || 1);
          else gl.drawArraysInstanced(mode, 0, m.count, d.n || 1);
          this.stats.draws++; this.stats.tris += (m.count / 3) * (d.n || 1);
        }
        gl.bindVertexArray(null);
      }
    },
    resizeCanvas(w, h) { canvas.width = w; canvas.height = h; },
    lost: () => gl.isContextLost(), inflight: 0,
  };
  G.setGlobalTex('__dummy2D', G.tex({ w: 1, h: 1, fmt: 'rgba8', data: new Uint8Array([0, 0, 0, 0]) }));
  G.setGlobalTex('__dummyDepth', G.depthTex(4, 4, false));
  G.setGlobalTex('__dummyCmp', G.depthTex(4, 4, true));
  return G;
}
