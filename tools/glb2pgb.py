#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GLB -> PGB (Pandora GLB-lite) converter.

讀取 Blender 匯出的 .glb（無骨骼蒙皮、per-node 剛體分件、POSITION+NORMAL+COLOR_0
+ 不分段 index），轉成精簡的自訂二進位格式供引擎直接讀取：

每個 node（= 一個剛體部位，如 Body / legL10 / tail）可能包含多個 primitive
（= 不同材質的子網格）。每個 primitive 轉成一個 "piece"：
  - 節點樞軸 pivot (f32x3)：node.translation，動畫以此為旋轉/平移基準點
  - 頂點位置量化為 bbox 內的 uint16x3（配合 bboxMin/bboxMax f32x3x2 還原）
  - 法線量化為 int8x3（/127 還原後再正規化）
  - 頂點色 COLOR_0 量化為 uint8x3
  - 索引：uint16 或 uint32（依頂點數）
  - 材質：metallic, roughness, emissive(rgb，已乘上 extras.em), baseColor(rgb)

這樣每頂點從原本 36 bytes（pos f32x3+normal f32x3+color f32x3）降到 13 bytes
（pos u16x3=6 + normal i8x3=3 + color u8x3=3 + 1 pad），檔案大小約為原始 GLB
BIN 區段的 35~40%。

檔案配置（little-endian）：
  magic: 4 bytes 'PGB1'
  u16  pieceCount
  f32x3 modelBoundMin, f32x3 modelBoundMax      (整個模型的包圍盒，供引擎抓體型)
  repeat pieceCount:
    u8   partNameLen ; bytes partName (utf8)
    f32x3 pivot
    f32x3 bboxMin
    f32x3 bboxMax
    f32   metallic
    f32   roughness
    f32x3 baseColor
    f32x3 emissive
    u32  vertCount
    u32  idxCount
    u8   idxWide   (0 = u16, 1 = u32)
    -- vertex block --
    vertCount * (u16 x,y,z pos-quant)
    vertCount * (i8  x,y,z normal-quant)
    vertCount * (u8  r,g,b color)
    -- index block --
    idxCount * (u16 或 u32)
"""
import json
import struct
import sys
import os

COMP_SIZES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
COMP_FMT = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}
TYPE_NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, version, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF', path
    off = 12
    json_chunk = None
    bin_chunk = b''
    while off < len(data):
        clen, ctype = struct.unpack_from('<I4s', data, off)
        off += 8
        chunk = data[off:off + clen]
        off += clen
        if ctype == b'JSON':
            json_chunk = json.loads(chunk)
        elif ctype == b'BIN\x00':
            bin_chunk = chunk
    return json_chunk, bin_chunk


def read_accessor(gltf, bin_data, idx):
    acc = gltf['accessors'][idx]
    bv = gltf['bufferViews'][acc['bufferView']]
    comp_type = acc['componentType']
    ncomp = TYPE_NCOMP[acc['type']]
    count = acc['count']
    comp_size = COMP_SIZES[comp_type]
    elem_size = comp_size * ncomp
    stride = bv.get('byteStride', elem_size)
    base = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    fmt = '<' + COMP_FMT[comp_type] * ncomp
    out = []
    for i in range(count):
        off = base + i * stride
        vals = struct.unpack_from(fmt, bin_data, off)
        out.append(vals)
    normalized = acc.get('normalized', False)
    if normalized and comp_type == 5121:  # UBYTE normalized -> 0..1
        out = [tuple(v / 255.0 for v in t) for t in out]
    return out


def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def convert(glb_path, out_path, name_strip_prefix=None):
    gltf, bin_data = read_glb(glb_path)
    nodes = gltf.get('nodes', [])
    meshes = gltf.get('meshes', [])
    materials = gltf.get('materials', [])

    pieces = []
    model_min = [1e30, 1e30, 1e30]
    model_max = [-1e30, -1e30, -1e30]

    for node in nodes:
        if 'mesh' not in node:
            continue
        mesh = meshes[node['mesh']]
        pivot = node.get('translation', [0.0, 0.0, 0.0])
        pname = node.get('name', mesh.get('name', 'part'))
        if name_strip_prefix and pname.startswith(name_strip_prefix):
            pname = pname[len(name_strip_prefix):]
        # 去掉 Blender 自動加上的 ".001" 等尾綴
        if len(pname) > 4 and pname[-4] == '.' and pname[-3:].isdigit():
            pname = pname[:-4]

        for prim in mesh.get('primitives', []):
            attrs = prim['attributes']
            if 'POSITION' not in attrs:
                continue
            pos = read_accessor(gltf, bin_data, attrs['POSITION'])
            nrm = read_accessor(gltf, bin_data, attrs['NORMAL']) if 'NORMAL' in attrs else None
            col = read_accessor(gltf, bin_data, attrs['COLOR_0']) if 'COLOR_0' in attrs else None
            idx_acc = prim.get('indices')
            if idx_acc is not None:
                indices = [v[0] for v in read_accessor(gltf, bin_data, idx_acc)]
            else:
                indices = list(range(len(pos)))

            mat = materials[prim['material']] if prim.get('material') is not None else {}
            pbr = mat.get('pbrMetallicRoughness', {})
            metallic = float(pbr.get('metallicFactor', 1.0))
            roughness = float(pbr.get('roughnessFactor', 1.0))
            base_color = pbr.get('baseColorFactor', [1.0, 1.0, 1.0, 1.0])[:3]
            emissive_factor = mat.get('emissiveFactor', [0.0, 0.0, 0.0])
            em = float(mat.get('extras', {}).get('em', 0.0))
            emissive = [c * (1.0 + em * 3.0) for c in emissive_factor]

            bmin = [min(p[k] for p in pos) for k in range(3)]
            bmax = [max(p[k] for p in pos) for k in range(3)]
            for k in range(3):
                model_min[k] = min(model_min[k], bmin[k])
                model_max[k] = max(model_max[k], bmax[k])
                if bmax[k] - bmin[k] < 1e-6:
                    bmax[k] = bmin[k] + 1e-6

            pieces.append({
                'name': pname,
                'pivot': pivot,
                'bmin': bmin, 'bmax': bmax,
                'pos': pos, 'nrm': nrm, 'col': col,
                'idx': indices,
                'metallic': metallic, 'roughness': roughness,
                'baseColor': base_color, 'emissive': emissive,
                'matName': mat.get('name', ''),
            })

    with open(out_path, 'wb') as f:
        f.write(b'PGB1')
        f.write(struct.pack('<H', len(pieces)))
        f.write(struct.pack('<3f', *model_min))
        f.write(struct.pack('<3f', *model_max))

        for pc in pieces:
            nb = pc['name'].encode('utf-8')[:255]
            f.write(struct.pack('<B', len(nb)))
            f.write(nb)
            f.write(struct.pack('<3f', *pc['pivot']))
            f.write(struct.pack('<3f', *pc['bmin']))
            f.write(struct.pack('<3f', *pc['bmax']))
            f.write(struct.pack('<f', pc['metallic']))
            f.write(struct.pack('<f', pc['roughness']))
            f.write(struct.pack('<3f', *pc['baseColor']))
            f.write(struct.pack('<3f', *pc['emissive']))

            nvert = len(pc['pos'])
            nidx = len(pc['idx'])
            wide = 1 if nvert > 65535 else 0
            f.write(struct.pack('<II', nvert, nidx))
            f.write(struct.pack('<B', wide))

            bmin, bmax = pc['bmin'], pc['bmax']
            scale = [65535.0 / (bmax[k] - bmin[k]) for k in range(3)]
            posbuf = bytearray(nvert * 6)
            for i, p in enumerate(pc['pos']):
                for k in range(3):
                    q = int(round((p[k] - bmin[k]) * scale[k]))
                    q = clamp(q, 0, 65535)
                    struct.pack_into('<H', posbuf, i * 6 + k * 2, q)
            f.write(posbuf)

            nrmbuf = bytearray(nvert * 3)
            if pc['nrm']:
                for i, n in enumerate(pc['nrm']):
                    ln = (n[0] ** 2 + n[1] ** 2 + n[2] ** 2) ** 0.5 or 1.0
                    for k in range(3):
                        v = clamp(int(round(n[k] / ln * 127)), -127, 127)
                        struct.pack_into('<b', nrmbuf, i * 3 + k, v)
            else:
                for i in range(nvert):
                    struct.pack_into('<bbb', nrmbuf, i * 3, 0, 127, 0)
            f.write(nrmbuf)

            colbuf = bytearray(nvert * 3)
            if pc['col']:
                for i, c in enumerate(pc['col']):
                    for k in range(3):
                        v = clamp(int(round(c[k] * 255)), 0, 255)
                        struct.pack_into('<B', colbuf, i * 3 + k, v)
            else:
                for i in range(nvert):
                    struct.pack_into('<BBB', colbuf, i * 3, 200, 200, 200)
            f.write(colbuf)

            if wide:
                f.write(struct.pack('<%dI' % nidx, *pc['idx']))
            else:
                f.write(struct.pack('<%dH' % nidx, *pc['idx']))

    return len(pieces), os.path.getsize(out_path)


if __name__ == '__main__':
    src_dir = sys.argv[1]
    out_dir = sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    total_in = 0
    total_out = 0
    for fn in sorted(os.listdir(src_dir)):
        if not fn.endswith('.glb'):
            continue
        sid = fn[:-4]
        src = os.path.join(src_dir, fn)
        dst = os.path.join(out_dir, sid + '.pgb')
        npieces, osize = convert(src, dst)
        isize = os.path.getsize(src)
        total_in += isize
        total_out += osize
        print(f'{sid:16s} pieces={npieces:3d}  {isize/1e6:7.2f}MB -> {osize/1e6:7.2f}MB  ({osize/isize*100:4.1f}%)')
    print(f'TOTAL {total_in/1e6:.2f}MB -> {total_out/1e6:.2f}MB  ({total_out/total_in*100:.1f}%)')
