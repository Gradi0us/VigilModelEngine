"""Inspect actual glTF indices, weights, topology and allocation."""
from pathlib import Path
import sys,struct,json,numpy as np
for path in Path(sys.argv[1]).glob('*/model.glb'):
    raw=path.read_bytes()
    n=struct.unpack_from('<I',raw,12)[0]
    doc=json.loads(raw[20:20+n])
    def get(i):
        acc=doc['accessors'][i]
        view=doc['bufferViews'][acc['bufferView']]
        dt={5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[acc['componentType']]
        return np.frombuffer(raw,dtype=dt,offset=28+n+view.get('byteOffset',0)+acc.get('byteOffset',0),count=acc['count']*{'VEC3':3,'VEC4':4,'SCALAR':1}[acc['type']]).reshape(acc['count'],-1)
    report={'hands':{},'tris':0}
    for node in doc['nodes']:
        if 'mesh' not in node:continue
        prim=doc['meshes'][node['mesh']]['primitives'][0]
        f=get(prim['indices']).reshape(-1,3)
        report['tris']+=len(f)
        attr=prim['attributes']
        p=get(attr['POSITION'])
        w=get(attr['WEIGHTS_0'])
        assert np.isfinite(p).all() and np.allclose(w.sum(1),1,atol=1e-5)
        if not node['name'].startswith('body_hand'):continue
        bones=get(attr['JOINTS_0'])
        edges=np.sort(np.vstack([f[:,[i,(i+1)%3]] for i in range(3)]),axis=1)
        unique,counts=np.unique(edges,axis=0,return_counts=True)
        euler=len(p)-len(unique)+len(f)
        report['hands'][node['name']]={'tris':len(f),'euler':euler,'badEdges':int(np.sum(counts!=2)),'bones':int(len(np.unique(bones[w>.01])))}
    print(path.parent.name,report,flush=True)
    (path.parent/'hands.json').write_text(json.dumps(report,indent=2))
    assert len(report['hands'])==2 and all(h['euler']==2 and h['badEdges']==0 and h['bones']==16 for h in report['hands'].values())
