"""Run after tripo_reference.py on compare, compare/old and compare/new."""
from pathlib import Path
import sys, json, hashlib
import cv2
import numpy as np
from scipy.spatial import cKDTree


angles = [0,90,180,270]
def compare(a,b):
    def distances(src,dst):
        return cKDTree(dst).query(src, distance_upper_bound=.021)[0]
    A,B = [np.load(d/'surface.npy') for d in (a,b)]
    for cloud in (A,B):
        if not len(cloud) or not np.isfinite(cloud).all():
            raise ValueError(f'Invalid surface at {a} or {b}')
    x,y = distances(A,B),distances(B,A)
    def f1(t):
        p,r = (x<=t).mean(),(y<=t).mean()
        return 2*p*r/(p+r) if p+r else 0.
    def image(d,k):
        img = cv2.imread(str(d/f'{k}.png'),-1)
        return img[:,:,3]>127, cv2.cvtColor(cv2.GaussianBlur(img[:,:,:3],(3,3),.8).astype(np.float32)/255,cv2.COLOR_BGR2LAB)
    views = {}
    for k in angles:
        m,c = image(a,k)
        n,d = image(b,k)
        overlap=m&n
        views[k]=dict(iou=overlap.sum()/(m|n).sum(),color=(np.linalg.norm((c-d)[overlap],axis=-1)<=18).mean())
    iou,color = np.mean([list(v.values()) for v in views.values()],axis=0)
    return dict(index=.35*f1(.015)+.35*iou+.30*color, surface=f1(.015),iou=iou,color=color,f1_01=f1(.01),f1_02=f1(.02),views=views)

if __name__=='__main__':
    root=Path(sys.argv[1])
    results={}
    for name in ['learner','man','player','woman']:
        ref=root/'posed'/name
        results[name]={}
        for version in ['old','new']:
            test=root/version/name
            meta=json.loads((test/'meta.json').read_text(encoding='utf8'))
            expected={'old':'6.0','new':'6.1'}[version]
            if meta['fit']['version']!=expected or meta['triangles']!=400000:
                raise ValueError(f'Unexpected version or budget at {test}')
            if (ref/'input.png').read_bytes()!=(test/'input.png').read_bytes() or hashlib.sha256((test/'input.png').read_bytes()).hexdigest()!=meta['digest']:
                raise ValueError(f'Mismatched input at {test}')
            results[name][version]=compare(ref,test)
            print(name,version,*[round(100*v,2) for v in list(results[name][version].values())[:-1]])
    avg={v:{k:np.mean([row[v][k] for row in results.values()]) for k in list(results['man'][v])[:-1]} for v in ['old','new']}
    print(avg)
    (root/'comparison.json').write_text(json.dumps(dict(results=results,average=avg),indent=2))
