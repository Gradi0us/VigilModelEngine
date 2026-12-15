"""Diagnostic only. Requires local normalized Blender surface samples."""
from pathlib import Path
import json
import numpy as np
from scipy.spatial import cKDTree

root=Path('services/engine-api/workspace/exports')
ref=root/'v6.1/compare'
def regions(path):
    points=np.load(path/'surface.npy')
    x,y,z=points.T
    t=.5-z
    torso=(t>.17)&(t<.47)&(abs(x)<.09)
    masks=[t<.15,(t>.46)&(t<.59)&(abs(x)>.126),torso&(y>0),torso&(y<0)]
    return [points[m] for m in masks]

def f1(p,q):
    if not len(p) or not len(q):return 0.
    a=(cKDTree(q).query(p)[0]<=.015).mean()
    b=(cKDTree(p).query(q)[0]<=.015).mean()
    return 200*a*b/(a+b) if a+b else 0.

for version,src in [('6.1',ref/'new'),('6.2',root/'v6.2/verified/release')]:
    scores=json.loads((src.parent if version=='6.1' else src).joinpath('comparison.json').read_text())['results']
    rows=[]
    for n in ['learner','man','player','woman']:
        s=scores[n]['new'] if version=='6.1' else scores[n]
        geometry=[f1(a,b) for a,b in zip(regions(ref/'posed'/n),regions(src/n))]
        rows.append(geometry+[100*s['views'][k]['color'] for k in ['0','180']])
    print(version,'head / hands / torso front / back / color front / back',np.mean(rows,axis=0).round(2))
