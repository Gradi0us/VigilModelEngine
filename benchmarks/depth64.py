"""Compare visible depth against front ray hits saved by tripo_reference.py."""
from pathlib import Path
import os, sys, time, json, gc
os.environ.update(HF_HUB_OFFLINE="1", YOLO_OFFLINE="true", YOLO_AUTOINSTALL="false")
import cv2
import numpy as np
sys.path.insert(0, str(Path("services/engine-api/pipeline/analysis").resolve()))
from desktop_depth import load, normalize

base = Path("services/engine-api/workspace/exports")
out = base/"v6.4"
refs = {name: base/"v6.1/compare/posed"/name for name in ("player","learner","man","woman")}
refs.update({name: base/"v6.3/colorTruth"/name for name in ("00","05","08")})


def errors(folder, image, fields):
    h,w = image.shape[:2]
    x,y,z = np.load(folder/"surface.npy").T
    # Keep nearest hit in each front-facing grid cell.
    depth = np.full((256,256),-np.inf)
    np.maximum.at(depth, (np.clip(((.5-z)*256).astype(int),0,255),
                          np.clip(((.5+x)*256).astype(int),0,255)), -y)
    row,col = np.where(np.isfinite(depth))
    u = np.int32(w/2 + ((col+.5)/256-.5)*h*.88)
    v = np.int32(h/2 + ((row+.5)/256-.5)*h*.88)
    keep = cv2.erode(np.uint8(image[:,:,3]>127), np.ones((5,5),np.uint8))[v,u]>0
    gt = depth[row,col][keep]
    scores = {}
    for key,field in fields.items():
        d = field[v,u][keep]
        # Relative depth only. Fit positive scale and offset per subject.
        scale = max(0, np.polyfit(d,gt,1)[0])
        err = np.abs((d-d.mean())*scale-(gt-gt.mean()))*100
        scores[key] = round(float(err.mean()),4)
    return scores


if __name__=="__main__":
    results={}
    for key in sys.argv[1:] or ["v3","v2","base"]:
        if key=="base":
            import universal_extract as cv
        else:
            model=load(key)
        for name,folder in refs.items():
            dest=out/name
            dest.mkdir(exist_ok=True,parents=True)
            img=cv2.imread(str(folder/"0.png"),-1)
            bgr=cv2.imread(str(folder/"0.png"))
            path=dest/(key+".npy")
            if not path.exists():
                t=time.monotonic()
                if key=="base":
                    used=[]
                    field,_=cv.estimate_dual_depth(bgr,dest,offline=True,used=used)
                    assert "DA3-Small" in used
                else:
                    field=model(bgr)
                np.save(path,field)
                print(key,name,round(time.monotonic()-t,2),flush=True)
            if all((dest/(k+".npy")).exists() for k in ["base","v2","v3"]):
                data={k:normalize(np.load(dest/(k+".npy")),img[:,:,3]>127) for k in ("v2","v3")}
                data["base"]=np.load(dest/"base.npy")
                data["dual"]=(data["v2"]+data["v3"])*.5
                results[name]=errors(folder,img,data)
        if key!="base":
            del model
            gc.collect()
    if len(results)==len(refs):
        print(results)
        (out/"results.json").write_text(json.dumps(results,indent=2))
