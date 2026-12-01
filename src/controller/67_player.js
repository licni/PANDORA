/* ───────── controller：玩家（暫時版本：只有自由攝影機） ───────── */
const Player = {
  underwater: false, lamp: false,
  init() { Cam.pos = [POI.spawn[0], heightAt(POI.spawn[0], POI.spawn[2]) + 3, POI.spawn[2]]; Cam.yaw = -.8; const vp = location.hash.match(/vp=(\d)/); if (vp) this.goView(+vp[1] - 1); },
  goView(i) { const v = VIEWPOINTS[i]; if (!v) return; Cam.pos = v.p.slice(); Cam.pos[1] = Math.max(Cam.pos[1], heightAt(v.p[0], v.p[2]) + 2); Cam.yaw = v.yaw; Cam.pitch = v.pitch; },
  frameUpdate(dt) { if (Frame.started || 1) Cam.free(dt); this.underwater = Cam.pos[1] < Water.levelAt(Cam.pos[0], Cam.pos[2]); },
};
