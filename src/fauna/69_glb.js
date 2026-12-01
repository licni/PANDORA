/* ───────── fauna：GLB 資產傀儡（PGB1 格式解碼 → 剛體骨架） ─────────
   美術資產在 Blender 中以「每個身體部位＝一個獨立物件」匯出成 .glb（無骨骼蒙皮），
   經 tools/glb2pgb.py 轉成精簡二進位格式（PGB1），由 build.py 以 base64 內嵌成
   window.PGB_DATA（id → base64 字串）。

   本系統不替這類資產另外做一套渲染管線：每個部位＝綁在一根骨頭上、蒙皮權重 100% 的
   剛性網格，直接重用引擎既有的 Rig / Pose / creature 蒙皮著色器。部位的樞軸
   （Blender 物件原點）＝骨頭的綁定位置，頂點座標在解碼時已經加上樞軸、換算成與
   procedural 生物相同的「模型絕對座標」慣例（見 60_rig.js 的 CB.rigid 用法），
   所以蒙皮公式完全不須修改。

   部位命名慣例（同一批資產一致）：
     Body                      軀幹（根部位，不參與動畫）
     legL10/29/48/67, legR…    左右腿，依數字＝身體前後位置（越大越靠後），
                               共同決定步態（2 對＝quad，3 對＝hex，4 對＝oct）
     wingL / wingR             單段側翼或胸鰭（空中生物用拍動、水中生物用划動）
     wingL1 / wingL-1 等       雙段側翼（1＝內段，-1＝外段，外段相位落後）
     wingRearL / wingRearR     四翅生物的後翅（如飛蛾）
     tail                      尾部剛性塊
     tendril0..3               觸手／觸鬚（水母、頭足類）
     claw-1 / claw1            左右鉗爪（蟹類；-1＝左、1＝右）
   未能辨識的部位（通常只有 Body）維持靜止，隨根部位剛性移動。 */
const PGB_CACHE = {};
function pgbParse(id) {
  if (PGB_CACHE[id] !== undefined) return PGB_CACHE[id];
  const b64 = (typeof PGB_DATA !== 'undefined') ? PGB_DATA[id] : null;
  if (!b64) { console.warn('缺少 PGB 資產：' + id); return PGB_CACHE[id] = null; }
  const bin = atob(b64), n = bin.length, raw = new Uint8Array(n);
  for (let i = 0; i < n; i++) raw[i] = bin.charCodeAt(i);
  const dv = new DataView(raw.buffer);
  let o = 4; // 'PGB1'
  const pieceCount = dv.getUint16(o, true); o += 2;
  const mdlMin = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]; o += 12;
  const mdlMax = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]; o += 12;
  const pieces = [];
  for (let p = 0; p < pieceCount; p++) {
    const nameLen = dv.getUint8(o); o += 1;
    let name = ''; for (let k = 0; k < nameLen; k++) name += String.fromCharCode(raw[o + k]); o += nameLen;
    const pivot = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]; o += 12;
    const bmin = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]; o += 12;
    const bmax = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]; o += 12;
    o += 4; // metallic（未使用：單一剛性部位以 aux.x=15 直接用頂點色，省略逐頂點金屬度）
    o += 4; // roughness（同上，材質 15 用固定值）
    const baseColor = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]; o += 12;
    const emissive = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)]; o += 12;
    const vertCount = dv.getUint32(o, true); o += 4;
    const idxCount = dv.getUint32(o, true); o += 4;
    const idxWide = dv.getUint8(o); o += 1;
    const pos = new Float32Array(vertCount * 3), nrm = new Float32Array(vertCount * 3), col = new Float32Array(vertCount * 3);
    const sx = (bmax[0] - bmin[0]) / 65535, sy = (bmax[1] - bmin[1]) / 65535, sz = (bmax[2] - bmin[2]) / 65535;
    for (let i = 0; i < vertCount; i++) {
      pos[i * 3] = pivot[0] + bmin[0] + dv.getUint16(o, true) * sx;
      pos[i * 3 + 1] = pivot[1] + bmin[1] + dv.getUint16(o + 2, true) * sy;
      pos[i * 3 + 2] = pivot[2] + bmin[2] + dv.getUint16(o + 4, true) * sz;
      o += 6;
    }
    for (let i = 0; i < vertCount; i++) {
      const nx = dv.getInt8(o), ny = dv.getInt8(o + 1), nz = dv.getInt8(o + 2); o += 3;
      const l = Math.hypot(nx, ny, nz) || 1;
      nrm[i * 3] = nx / l; nrm[i * 3 + 1] = ny / l; nrm[i * 3 + 2] = nz / l;
    }
    for (let i = 0; i < vertCount; i++) {
      col[i * 3] = baseColor[0] * raw[o] / 255; col[i * 3 + 1] = baseColor[1] * raw[o + 1] / 255; col[i * 3 + 2] = baseColor[2] * raw[o + 2] / 255;
      o += 3;
    }
    let idx;
    if (idxWide) { idx = new Uint32Array(idxCount); for (let i = 0; i < idxCount; i++) { idx[i] = dv.getUint32(o, true); o += 4; } }
    else { idx = new Uint16Array(idxCount); for (let i = 0; i < idxCount; i++) { idx[i] = dv.getUint16(o, true); o += 2; } }
    pieces.push({ name, pivot, emissive, vertCount, pos, nrm, col, idx });
  }
  return PGB_CACHE[id] = { min: mdlMin, max: mdlMax, pieces };
}
// 由解碼後的部位建立 {rig, geo, R}：root 骨頭 + 每個部位各一根子骨頭（蒙皮權重 100%）
// K：資產原始比例（每個資產約 1～4 單位，與物種無關）換算成物種實際體型的縮放係數，
//    由呼叫端依 bounds.json 量測出的軸長與物種 size／span 算出（見各 regSpecies 旁的註解）。
function glbBuild(id, K) {
  const data = pgbParse(id);
  if (!data) return null;
  K = K || 1;
  const rig = new Rig(); rig.add('root', -1, [0, 0, 0]);
  const g = new Geo('skin');
  const legsBySide = { '-1': [], '1': [] }, wingsBySide = { '-1': [], '1': [] };
  const R = { tail: null, tendrils: [], claws: [], legs: [], wings: [], gait: 'quad' };
  for (const pc of data.pieces) {
    // 同名部位（例如 Body 常被拆成多個子網格、單腳常拆成腿部＋蹄部兩個子網格）共用同一根骨頭：
    // 它們的樞軸本就相同，共用骨頭才能讓同一隻腳／同一截身體的所有子網格一起動，不會各自獨立旋轉而裂開。
    const existing = rig.i(pc.name);
    const bi = existing !== undefined ? existing : rig.add(pc.name, 'root', scl(pc.pivot, K));
    const base = g.n, vc = pc.vertCount;
    for (let i = 0; i < vc; i++) {
      g.vert(
        [pc.pos[i * 3] * K, pc.pos[i * 3 + 1] * K, pc.pos[i * 3 + 2] * K],
        [pc.nrm[i * 3], pc.nrm[i * 3 + 1], pc.nrm[i * 3 + 2]],
        [0, 0], [pc.col[i * 3], pc.col[i * 3 + 1], pc.col[i * 3 + 2], 1],
        [15, pc.emissive[0], pc.emissive[1], pc.emissive[2]],
        [bi, 0, 0, 0], [1, 0, 0, 0]
      );
    }
    for (let k = 0; k < pc.idx.length; k++) g.i.push(base + pc.idx[k]);
    if (existing !== undefined) continue; // 同名部位只在第一次出現時分類一次，避免重複計入腿／翼對數
    let m;
    if ((m = pc.name.match(/^legL(\d+)$/))) legsBySide['-1'].push({ bone: bi, order: +m[1] });
    else if ((m = pc.name.match(/^legR(\d+)$/))) legsBySide['1'].push({ bone: bi, order: +m[1] });
    else if ((m = pc.name.match(/^wingRear([LR])$/))) (m[1] === 'L' ? wingsBySide['-1'] : wingsBySide['1']).push({ bone: bi, order: 9, seg: 'rear' });
    else if ((m = pc.name.match(/^wing([LR])(-1|1)?$/))) { const seg = m[2] === '-1' ? 'outer' : m[2] === '1' ? 'inner' : 'single'; (m[1] === 'L' ? wingsBySide['-1'] : wingsBySide['1']).push({ bone: bi, order: seg === 'outer' ? 1 : 0, seg }); }
    else if (pc.name === 'tail') R.tail = bi;
    else if ((m = pc.name.match(/^tendril(\d+)$/))) R.tendrils.push({ bone: bi, idx: +m[1] });
    else if ((m = pc.name.match(/^claw(-1|1)$/))) R.claws.push({ bone: bi, side: m[1] === '-1' ? -1 : 1 });
  }
  legsBySide['-1'].sort((a, b) => a.order - b.order); legsBySide['1'].sort((a, b) => a.order - b.order);
  const npair = Math.max(legsBySide['-1'].length, legsBySide['1'].length);
  for (let i = 0; i < npair; i++) { if (legsBySide['-1'][i]) R.legs.push({ bone: legsBySide['-1'][i].bone, side: -1 }); if (legsBySide['1'][i]) R.legs.push({ bone: legsBySide['1'][i].bone, side: 1 }); }
  wingsBySide['-1'].sort((a, b) => a.order - b.order); wingsBySide['1'].sort((a, b) => a.order - b.order);
  const nwing = Math.max(wingsBySide['-1'].length, wingsBySide['1'].length);
  for (let i = 0; i < nwing; i++) {
    if (wingsBySide['-1'][i]) R.wings.push({ bone: wingsBySide['-1'][i].bone, side: -1, seg: wingsBySide['-1'][i].seg });
    if (wingsBySide['1'][i]) R.wings.push({ bone: wingsBySide['1'][i].bone, side: 1, seg: wingsBySide['1'][i].seg });
  }
  R.gait = npair >= 4 ? 'oct' : npair === 3 ? 'hex' : 'quad';
  return { rig, geo: g, R };
}
