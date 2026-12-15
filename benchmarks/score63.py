"""Use frozen 6.2 criteria on both the development set and synthetic holdout."""
from pathlib import Path
import hashlib,sys,json
from tripo_score import compare
from statistics import mean
import numpy as np
from scipy.spatial import cKDTree
base=Path('services/engine-api/workspace/exports')
root=base/'v6.3'

def groups(d):
    xyz=np.load(d/'surface.npy')
    x,y,z=xyz.T
    t=.5-z
    return [xyz[region] for region in (t<.15,(t>.46)&(t<.59)&(abs(x)>.126),
              (t>.17)&(t<.47)&(abs(x)<.09)&(y>0))]
def metric(a,b):
    if not len(a) or not len(b):return 0.
    x=(cKDTree(a).query(b)[0]<=.015).mean()
    y=(cKDTree(b).query(a)[0]<=.015).mean()
    return 2*x*y/(x+y) if x+y else 0.

def evaluate(stage):
    hold=stage.startswith(('hold','color'))
    truth=root/('colorTruth' if stage.startswith('color') else 'truth') if hold else base/'v6.1/compare/posed'
    rows={}
    for name in ([f'{i:02d}' for i in range(12)] if hold else ['learner','man','player','woman']):
        ref=truth/name
        test=root/stage/name
        data=json.loads((test/'meta.json').read_text(encoding='utf8'))
        assert data['fit']['version']==('6.2' if stage in ['R1','R2','hold62','color62'] else '6.3')
        assert data['triangles']==400000 and data['boneCount']==53
        assert data['digest']==hashlib.sha256((ref/('0.png' if hold else 'input.png')).read_bytes()).hexdigest()
        for asset in ['0.png','90.png','180.png','270.png','surface.npy']:
            assert (test/asset).stat().st_mtime>=(test/'model.glb').stat().st_mtime
        s=compare(ref,test)
        s['head'],s['hands'],s['rear']=map(metric,groups(ref),groups(test))
        s['frontColor']=s['views'][0]['color']
        s['rearColor']=s['views'][180]['color']
        s['seconds']=data['seconds']
        rows[name]=s
    avg={k:mean(s[k] for s in rows.values()) for k in s if k!='views'}
    (root/stage/'comparison.json').write_text(json.dumps(dict(results=rows,average=avg),indent=2))
    print(stage,*(round(avg[k]*100,2) for k in ['index','surface','iou','color','head','hands','rear','frontColor','rearColor']),round(avg['seconds'],1),flush=True)
if __name__=='__main__':
    for stage in sys.argv[1:]:evaluate(stage)
