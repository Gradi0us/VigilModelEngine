from pathlib import Path
import sys,json,hashlib
from tripo_score import compare
base=Path('services/engine-api/workspace/exports')
ref=base/'v6.1/compare'
out=base/'v6.2'
def read(d):return json.loads(d.read_text(encoding='utf8'))
keys=['index','surface','iou','color','f1_01','f1_02']
def score(stage):
    rows={}
    for name in ['learner','man','player','woman']:
        src=ref/'posed'/name
        d=out/stage/name
        meta=read(d/'meta.json')
        assert meta['fit']['version']=='6.2' and meta['triangles']==400000
        assert (d/'input.png').read_bytes()==(src/'input.png').read_bytes()
        assert hashlib.sha256((d/'input.png').read_bytes()).hexdigest()==meta['digest']
        if stage in ('final','release','verified/release'):
            assert read(d/'gemma.json')['sha256']==meta['digest']
        for k in ['0.png','90.png','180.png','270.png','surface.npy']:
            assert (d/k).stat().st_mtime>=(d/'model.glb').stat().st_mtime
        rows[name]=compare(src,d)
        print(stage,name,round(rows[name]['index']*100,2))
    means={k:sum(r[k] for r in rows.values())/len(rows) for k in keys}
    print(stage,means)
    (out/stage/'comparison.json').write_text(json.dumps(dict(average=means,results=rows),indent=2))
for stage in sys.argv[1:]:score(stage)
