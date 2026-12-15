"""Check the two desktop trials, then publish only to local Studio."""
from pathlib import Path
import hashlib
import json
import shutil
import struct

root = Path('services/engine-api/workspace/exports/v6.3')
dist = Path('apps/web-studio/dist')


def inspect(path):
    raw = path.read_bytes()
    length = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20+length])

    def digest(i):
        v = doc['bufferViews'][i]
        offset = 28 + length + v.get('byteOffset', 0)
        return hashlib.sha256(raw[offset:offset+v['byteLength']]).digest()

    mesh = [digest(doc['accessors'][i]['bufferView']) for m in doc['meshes']
            for p in m['primitives'] for i in [p['indices'], *p['attributes'].values()]]

    def images(key):
        return [digest(doc['images'][doc['textures'][t['index']]['source']]['bufferView'])
                for m in doc['materials'] if (t := m.get(key) or m.get('pbrMetallicRoughness', {}).get(key))]

    hits = {n['name']: count for n in doc['nodes']
            if (count := n.get('extras', {}).get('weave', {}).get('depthTexels'))}
    return mesh, images('baseColorTexture'), images('normalTexture'), hits


for person in ('original', 'player'):
    files = [root / stage / person / 'model.glb' for stage in ('baseHQ', 'vigil')]
    a, b = map(inspect, files)
    assert a[0] and a[1] and a[:2] == b[:2]
    assert b[3] and not any(k.startswith(('sleeve_', 'trouser_')) for k in b[3])
    assert len(a[2]) == len(b[2]) and a[2] != b[2]
    print(person, len(b[1]), 'base maps preserved,', sum(b[3].values()), 'texels,',
          sum(x != y for x, y in zip(a[2], b[2])), 'normal maps changed')
    for prefix, file in zip(('base-', 'hq-'), files):
        shutil.copyfile(file, dist / (prefix+person+'.glb'))
    image = next(files[1].parent.glob('input.*'))
    shutil.copyfile(image, dist / ('hq-'+person+image.suffix))

html = Path('benchmarks/view-v63.html').read_text(encoding='utf8')
start = html.index('<option value="lady">')
html = html[:start]+'<option value="player">Player</option>'+html[html.index('</select>', start):]
html = html.replace('V6.3','Desktop HQ').replace('V6.2','V6.3').replace('v63-', 'hq-').replace('v62-', 'base-')
html = html.replace("id+'.png'", "id+(id==='original'?'.jpg':'.png')").replace("if(params.get('compare')==='1')", '')
html = html.replace('Đai lưng', 'Vải').replace("const belt=entries[0]?.root.getObjectByName('waist_sash');if(belt)fit(new T.Box3().setFromObject(belt).getCenter(new T.Vector3()),new T.Vector3(0,0,-1),Math.max(.84,.67/cam.aspect))", "fit(new T.Vector3(0,1.23,0),new T.Vector3(.24,0,1),1.34)")
(dist/'hq.html').write_text(html, encoding='utf8')
