"""Compare exported GLB mesh buffers and embedded textures across animation revisions."""
import json,struct,hashlib
from pathlib import Path
root=Path('services/engine-api/workspace/exports/v6.3')
def read(path):return json.loads(path.read_text(encoding='utf8'))
def digest(path):
    data=path.read_bytes()
    n=struct.unpack_from('<I',data,12)[0]
    d=json.loads(data[20:20+n])
    h=hashlib.sha256()
    def add(i):
        view=d['bufferViews'][i]
        start=28+n+view.get('byteOffset',0)
        h.update(data[start:start+view['byteLength']])
    for m in d['meshes']:
        for p in m['primitives']:
            for i in [p['indices'],*p['attributes'].values()]:
                add(d['accessors'][i]['bufferView'])
    for image in d.get('images',[]):add(image['bufferView'])
    return h.hexdigest()
rows=[]
for stage in ['F','local','hold63','color63']:
    paths=list((root/stage).glob('*/model.glb'))
    assert len(paths)==(4 if stage in ['F','local'] else 12)
    for path in paths:
        dest=root/'guard'/stage/path.parent.name
        old,new=[read(d/'meta.json') for d in [path.parent,dest]]
        assert old['digest']==new['digest'] and old['triangles']==new['triangles']==400000
        assert digest(path)==digest(dest/'model.glb'),path
        g=new['grip']
        rows.append(dict(stage=stage,id=path.parent.name,old=old['grip']['passed'],new=g['passed'],
          sameClip=old['grip']['angles']==g['angles'],stretch=g['peakStretch'],proxy=g['tipProxyMm']))
        if not g['passed'] or not rows[-1]['sameClip']:print(rows[-1])
(root/'guard/results.json').write_text(json.dumps(rows,indent=2))
print(len(rows),sum(v['old'] for v in rows),sum(v['new'] for v in rows))
