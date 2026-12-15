"""Orthographic silhouette checks for untransformed Vigil GLB exports.

The reference is a foreground matte, not an independent identity label.
All test versions share a 1.8 m studio scale and the same image axis.
"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np


def project(path, width, height, cx, first, last):
    blob=path.read_bytes()
    size=int.from_bytes(blob[12:16],"little")
    data=json.loads(blob[20:20+size])
    assert all(not set(node).intersection({"matrix","translation","rotation","scale"})
               for node in data["nodes"] if "mesh" in node), "Bake mesh transforms first"
    def read(index):
        item=data["accessors"][index]
        view=data["bufferViews"][item["bufferView"]]
        dtype={5126:"<f4",5125:"<u4",5123:"<u2",5121:"u1"}[item["componentType"]]
        offset=28+size+item.get("byteOffset",0)+view.get("byteOffset",0)
        cols={"VEC3":3,"SCALAR":1}[item["type"]]
        assert view.get("byteStride",cols*np.dtype(dtype).itemsize)==cols*np.dtype(dtype).itemsize
        return np.frombuffer(blob,dtype,count=cols*item["count"],offset=offset).reshape(-1,cols)
    aa=3
    mask=np.zeros((height*aa,width*aa),dtype=np.uint8)
    for mesh in data["meshes"]:
        for prim in mesh["primitives"]:
            p=read(prim["attributes"]["POSITION"])[:,:2]
            points=np.rint((p*[1,-1]*((last-first)/1.8)+[cx,last])*aa).astype("int32")
            triangles=points[read(prim["indices"]).reshape(-1,3)]
            for tri in triangles:
                cv2.fillConvexPoly(mask,tri,255)
    return cv2.resize(mask,(width,height),interpolation=cv2.INTER_AREA)>127


def score(ref,pred,start,end):
    ref,pred=ref[start:end],pred[start:end]
    def edges(mask):
        return mask.argmax(axis=1),mask[:,::-1].argmax(axis=1)
    row=ref.any(axis=1)&pred.any(axis=1)
    d=np.concatenate([abs(p[row]-r[row]) for p,r in zip(edges(pred),edges(ref))])
    return dict(iou=round(float((ref&pred).sum()/(ref|pred).sum()),4),
                meanOuterEdgeErrorPx=round(float(d.mean()),2),
                p95OuterEdgeErrorPx=round(float(np.percentile(d,95)),2))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("image",type=Path)
    parser.add_argument("matte",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("glbs",nargs='+',type=Path)
    args=parser.parse_args()
    h,w=cv2.imread(str(args.image),0).shape
    ref=cv2.resize(cv2.imread(str(args.matte),0),(w,h),interpolation=cv2.INTER_AREA)>127
    ys,xs=np.where(ref)
    top,bottom=int(ys.min()),int(ys.max())+1
    rows=ref[int(top+.55*(bottom-top)):int(top+.85*(bottom-top))]
    cx=float(np.median((rows.argmax(axis=1)+w-rows[:,::-1].argmax(axis=1))*.5))
    summary={}
    for path in args.glbs:
        pred=project(path,w,h,cx,top,bottom)
        summary[path.stem]={key:score(ref,pred,round(top+a*(bottom-top)),round(top+b*(bottom-top)))
            for key,a,b in [('body',0,1),('head',0,.15),('upper',.15,.54),('skirt',.54,.935),('foot',.935,1)]}
    args.output.write_text(json.dumps(dict(reference=args.image.name,axis=cx,results=summary),indent=2))
    for k,v in summary.items():
        print(k,v)


if __name__=='__main__':
    main()
