"""Approximate silhouette checks for the three grey-background AI studio inputs."""
from pathlib import Path
import sys,json,cv2
import numpy as np
from reference_match import score,project

for name in sorted(p.name for p in Path(sys.argv[1]).iterdir() if (p/'model.glb').exists()):
    folder=Path(sys.argv[1])/name
    a=cv2.imread(str(next(folder.glob('input.*')))).astype(np.float32)
    h,w=a.shape[:2]
    left=np.median(a[:,:30],axis=1)[:,None,:]
    right=np.median(a[:,-30:],axis=1)[:,None,:]
    ref=None
    interp=np.linspace(0,1,w)[None,:,None]
    err=np.sqrt(np.mean((a-left*(1-interp)-right*interp)**2,axis=-1))
    results={}
    for threshold in (10,16,22):
        _,labels,stats,_=cv2.connectedComponentsWithStats((err>threshold).astype('uint8'))
        # Detached boots can be disconnected from pale hems at high thresholds.
        keep=stats[:,cv2.CC_STAT_AREA]>.002*w*h
        keep[0]=False
        ref=keep[labels]
        if name=='original':
            mask=Path('services/engine-api/workspace/outputs/f57dc9f752af49dc/mask_fg.png')
            ref=cv2.resize(cv2.imread(str(mask),0),(w,h),interpolation=cv2.INTER_AREA)>127
        ys,xs=np.where(ref)
        top,bot=int(ys.min()),int(ys.max())+1
        cx=float((xs.min()+xs.max()+1)*.5)
        if name=='original':
            rows=ref[int(top+.55*(bot-top)):int(top+.85*(bot-top))]
            cx=float(np.median((rows.argmax(axis=1)+w-rows[:,::-1].argmax(axis=1))*.5))
        pred=project(folder/'model.glb',w,h,cx,top,bot)
        results[threshold]={key:score(ref,pred,round(top+l*(bot-top)),round(top+r*(bot-top)))
            for key,l,r in [('body',0,1),('head',0,.15),('upper',.15,.54),('lower',.54,1)]}
        if threshold==16:
            camera=dict(height=h,width=w,first=top,last=bot,cx=cx)
    print(name,camera,results[16])
    (folder/'scores.json').write_text(json.dumps(dict(camera=camera,scores=results),indent=2))
