"""Builds the 3D body models used by "Kako izgledaš" from MakeHuman's CC0 assets.

MakeHuman's base mesh and targets were released as CC0 in September 2020 (see the header of
each file). This script downloads them from one pinned commit, keeps only the body surface, and
writes one compact binary per sex to frontend/public/body3d/:

  base positions (float32), triangle indices (uint16), and 8 shape targets as int16 deltas:
  {min,average,max} muscle x {min,average,max} weight, without average/average (the base).

The base is the mesh plus the average of the three young adult ethnic targets for that sex, so
the shape is neutral. Run: python tools/body3d/build_body_model.py [cache dir]
"""

import json
import struct
import sys
import urllib.request
from pathlib import Path

COMMIT = 'a8bc2d54ff0ac92e78ff71431b1023eda42bf482'
RAW = f'https://raw.githubusercontent.com/makehumancommunity/makehuman/{COMMIT}/makehuman/data'
OUT = Path(__file__).resolve().parents[2] / 'frontend' / 'public' / 'body3d'
LEVELS = ('min', 'average', 'max')


def fetch(cache: Path, path: str) -> str:
    target = cache / path.replace('/', '__')
    if not target.exists():
        with urllib.request.urlopen(f'{RAW}/{path}') as response:  # noqa: S310 - fixed https URL
            target.write_bytes(response.read())
    return target.read_text(encoding='utf-8')


def read_obj(text: str):
    vertices, faces, group = [], [], None
    for line in text.splitlines():
        if line.startswith('v '):
            vertices.append(tuple(float(x) for x in line.split()[1:4]))
        elif line.startswith('g '):
            group = line.split()[1]
        elif line.startswith('f ') and group == 'body':
            faces.append([int(p.split('/')[0]) - 1 for p in line.split()[1:]])
    return vertices, faces


def read_target(text: str) -> dict[int, tuple[float, float, float]]:
    deltas = {}
    for line in text.splitlines():
        if line and not line.startswith('#'):
            index, x, y, z = line.split()
            deltas[int(index)] = (float(x), float(y), float(z))
    return deltas


def build(cache: Path, sex: str, vertices, faces) -> dict:
    used = sorted({i for face in faces for i in face})
    remap = {old: new for new, old in enumerate(used)}
    n = len(used)
    base = [list(vertices[i]) for i in used]
    ethnic = [read_target(fetch(cache, f'targets/macrodetails/{e}-{sex}-young.target')) for e in ('african', 'asian', 'caucasian')]
    for deltas in ethnic:
        for old, (dx, dy, dz) in deltas.items():
            if old in remap:
                p = base[remap[old]]
                p[0] += dx / 3; p[1] += dy / 3; p[2] += dz / 3
    morphs = []
    for muscle in LEVELS:
        for weight in LEVELS:
            if muscle == weight == 'average':
                continue
            deltas = read_target(fetch(cache, f'targets/macrodetails/universal-{sex}-young-{muscle}muscle-{weight}weight.target'))
            dense = [0.0] * (n * 3)
            for old, d in deltas.items():
                if old in remap:
                    dense[remap[old] * 3:remap[old] * 3 + 3] = d
            morphs.append((f'{muscle}muscle-{weight}weight', dense))
    triangles = []
    for face in faces:
        f = [remap[i] for i in face]
        triangles += [f[0], f[1], f[2]] + ([f[0], f[2], f[3]] if len(f) == 4 else [])
    ys = [p[1] for p in base]
    meta = {'vertices': n, 'indices': len(triangles), 'height': max(ys) - min(ys), 'minY': min(ys), 'morphs': []}
    blob = bytearray(struct.pack(f'<{n * 3}f', *[c for p in base for c in p]))
    blob += struct.pack(f'<{len(triangles)}H', *triangles)
    for name, dense in morphs:
        scale = max(1e-9, max(abs(c) for c in dense)) / 32767
        blob += struct.pack(f'<{n * 3}h', *[round(c / scale) for c in dense])
        meta['morphs'].append({'name': name, 'scale': scale})
    (OUT / f'{sex}.bin').write_bytes(bytes(blob))
    return meta


def main():
    cache = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('.body3d-cache')
    cache.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    vertices, faces = read_obj(fetch(cache, '3dobjs/base.obj'))
    meta = {sex: build(cache, sex, vertices, faces) for sex in ('male', 'female')}
    meta['source'] = f'MakeHuman (CC0), commit {COMMIT}'
    (OUT / 'meta.json').write_text(json.dumps(meta, indent=1), encoding='utf-8')
    print({sex: (m['vertices'], m['indices'] // 3, (OUT / f'{sex}.bin').stat().st_size) for sex, m in meta.items() if sex != 'source'})


if __name__ == '__main__':
    main()
