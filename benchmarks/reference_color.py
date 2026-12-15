"""Compare Blender renders under identical lighting on the same visible pixels."""
from pathlib import Path
import argparse
import json
import cv2
import numpy as np

def measure(source, mask, renders):
    ref = cv2.imread(str(source)).astype(np.float32)
    h,w = ref.shape[:2]
    assert (w,h)==(251,756), "The regions below belong to the studio fixture"
    overlap = cv2.resize(cv2.imread(str(mask),0),(w,h),interpolation=cv2.INTER_AREA)>127
    images = {}
    for path in renders:
        raw=cv2.imread(str(path),cv2.IMREAD_UNCHANGED)
        assert raw.shape==(2*h,2*w,4)
        img=cv2.resize(raw,(w,h),interpolation=cv2.INTER_AREA)
        overlap &= img[:,:,3]>250
        images[path.parent.name]=img[:,:,:3].astype(np.float32)
    result={}
    for name,(x,y,r,b) in dict(face=(117,78,151,123),hair=(108,38,160,78),
                               tunic=(38,135,220,278),skirt=(38,279,220,631),
                               boots=(38,632,220,675),all=(0,0,w,h)).items():
        region=overlap[y:b,x:r]
        target=ref[y:b,x:r][region]
        result[name]={'pixels':len(target)}
        for version,img in images.items():
            delta=img[y:b,x:r][region]-target
            result[name][version]={'rgbMAE':round(float(np.abs(delta).mean()),2),
                                  'bias':round(float(delta.mean()),2)}
    return result

if __name__=='__main__':
    p=argparse.ArgumentParser()
    for key in ['source','mask','output']:
        p.add_argument(key,type=Path)
    p.add_argument('renders',type=Path,nargs='+')
    a=p.parse_args()
    scores=measure(a.source,a.mask,a.renders)
    print(scores)
    a.output.write_text(json.dumps(scores,indent=2))
