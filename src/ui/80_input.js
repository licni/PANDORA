/* ───────── ui：輸入（鍵盤、滑鼠、Pointer Lock、觸控雙搖桿） ─────────
   所有控制器只讀 Input 的狀態：move（-1..1 的 x 左右、y 前後）、look（本幀累積的 dx/dy）、up/down/fast/slow 等。 */
const Input = {
  keys: new Set(), pressed: new Set(), look: [0, 0], wheel: 0, locked: false, touch: false,
  move: [0, 0], stickL: null, stickR: null, mouseDown: false, onAction: null,
  down(c) { return this.keys.has(c); },
  hit(c) { return this.pressed.has(c); },           // 本幀剛按下
  axis() {
    let x = 0, y = 0;
    if (this.down('KeyW') || this.down('ArrowUp')) y += 1; if (this.down('KeyS') || this.down('ArrowDown')) y -= 1;
    if (this.down('KeyD') || this.down('ArrowRight')) x += 1; if (this.down('KeyA') || this.down('ArrowLeft')) x -= 1;
    if (this.stickL) { x += this.stickL.x; y += this.stickL.y; }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    this.move[0] = x; this.move[1] = y; return this.move;
  },
  get up() { return this.down('Space'); }, get dn() { return this.down('KeyQ'); },
  get fast() { return this.down('ShiftLeft') || this.down('ShiftRight'); }, get slow() { return this.down('ControlLeft') || this.down('ControlRight'); },
  endFrame() { this.pressed.clear(); this.look[0] = this.look[1] = 0; this.wheel = 0; },
  init(cv) {
    const typing = e => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
    addEventListener('keydown', e => {
      if (typing(e)) return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab', 'ControlLeft'].includes(e.code) || (e.ctrlKey && e.code === 'KeyW')) e.preventDefault();
      this.onAction && this.onAction(e.code, e);
    });
    addEventListener('keyup', e => { this.keys.delete(e.code); });
    addEventListener('blur', () => { this.keys.clear(); });
    cv.addEventListener('click', () => { if (!this.touch && document.body.classList.contains('started') && !UI.panelOpen()) cv.requestPointerLock && cv.requestPointerLock(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === cv; document.body.classList.toggle('locked', this.locked); });
    addEventListener('mousemove', e => {
      if (this.locked) { this.look[0] += e.movementX; this.look[1] += e.movementY; }
      else if (this.mouseDown && !UI.panelOpen()) { this.look[0] += e.movementX * 1.2; this.look[1] += e.movementY * 1.2; }
    });
    cv.addEventListener('mousedown', e => { if (e.button === 0) this.mouseDown = true; });
    addEventListener('mouseup', () => { this.mouseDown = false; });
    cv.addEventListener('wheel', e => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    // 觸控：左半邊＝移動搖桿，右半邊＝拖曳轉視角；按鈕送出對應按鍵
    const st = $('stL'), knob = st.querySelector('i'); const T = {};
    const tstart = e => {
      this.touch = true; document.body.classList.add('touch');
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * .45 && !this.stickL) { T[t.identifier] = 'L'; this.stickL = { x: 0, y: 0, ox: t.clientX, oy: t.clientY }; st.classList.remove('hide'); st.style.left = (t.clientX - 60) + 'px'; st.style.top = (t.clientY - 60) + 'px'; st.style.bottom = 'auto'; }
        else { T[t.identifier] = 'R'; this.stickR = { x: t.clientX, y: t.clientY }; }
      }
      e.preventDefault();
    };
    const tmove = e => {
      for (const t of e.changedTouches) {
        if (T[t.identifier] === 'L') { const dx = t.clientX - this.stickL.ox, dy = t.clientY - this.stickL.oy, l = Math.min(1, Math.hypot(dx, dy) / 50) / (Math.hypot(dx, dy) || 1); this.stickL.x = dx * l; this.stickL.y = -dy * l; knob.style.transform = 'translate(' + this.stickL.x * 35 + 'px,' + -this.stickL.y * 35 + 'px)'; }
        else if (T[t.identifier] === 'R') { this.look[0] += (t.clientX - this.stickR.x) * 2.2; this.look[1] += (t.clientY - this.stickR.y) * 2.2; this.stickR.x = t.clientX; this.stickR.y = t.clientY; }
      }
      e.preventDefault();
    };
    const tend = e => { for (const t of e.changedTouches) { if (T[t.identifier] === 'L') { this.stickL = null; st.classList.add('hide'); knob.style.transform = ''; } else if (T[t.identifier] === 'R') this.stickR = null; delete T[t.identifier]; } };
    cv.addEventListener('touchstart', tstart, { passive: false }); cv.addEventListener('touchmove', tmove, { passive: false }); cv.addEventListener('touchend', tend); cv.addEventListener('touchcancel', tend);
    document.querySelectorAll('#tbtn button').forEach(b => {
      const k = b.dataset.k;
      const on = e => { e.preventDefault(); b.classList.add('down'); if (!this.keys.has(k)) this.pressed.add(k); this.keys.add(k); this.onAction && this.onAction(k, e); };
      const off = e => { e.preventDefault(); b.classList.remove('down'); this.keys.delete(k); };
      b.addEventListener('touchstart', on, { passive: false }); b.addEventListener('touchend', off); b.addEventListener('mousedown', on); b.addEventListener('mouseup', off); b.addEventListener('mouseleave', off);
    });
    if (matchMedia('(pointer: coarse)').matches) { this.touch = true; document.body.classList.add('touch'); }
  },
};
