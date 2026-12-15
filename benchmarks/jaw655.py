"""Measure exported rest geometry. The mesh convention is +Y up and +Z front."""
from pathlib import Path
import json
import struct
import sys
import numpy as np


def clearance(path):
    raw = path.read_bytes()
    size = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20+size])

    def positions(prefix):
        node = next(x for x in doc['nodes'] if 'mesh' in x and
                    x.get('name', '').startswith(prefix))
        primitive = doc['meshes'][node['mesh']]['primitives'][0]
        accessor = doc['accessors'][primitive['attributes']['POSITION']]
        view = doc['bufferViews'][accessor['bufferView']]
        assert accessor['componentType'] == 5126 and view.get('byteStride',12)==12
        start = 28 + size + view.get('byteOffset',0) + accessor.get('byteOffset',0)
        return np.frombuffer(raw,'<f',accessor['count']*3,start).reshape(-1,3)*1000

    face = positions('head_face')
    neck = positions('neck')
    chin = face[152]
    assert abs(chin[1]-face[:,1].min()) < 6, 'Expected landmark-preserving face'
    near = neck[np.abs(neck[:,1]-chin[1])<18]
    return float(chin[2]-near[:,2].max())


if __name__ == '__main__':
    baseline,current = map(Path,sys.argv[1:])
    samples = sorted(baseline.glob('*/model.glb'))
    assert samples
    failures = []
    for original in samples:
        key = original.parent.name
        new = current/key/'model.glb'
        before,after = clearance(original),clearance(new)
        print(f'{key}: {before:.1f} -> {after:.1f} mm')
        if not 12 <= after <= 48:
            failures.append(key)
    if failures:
        raise SystemExit('Inspect jaw clearance: '+','.join(failures))
