"""Optional local restoration for the V5 portrait UV texture.

Preserve the original image plane. Do not feed synthetic landmarks to the rig.
"""
import base64
from pathlib import Path
import cv2
import numpy as np


def restore_texture(image, top, height, mid):
    import mediapipe as mp
    from part_ai_refiner import _find_weight, _get_sess, run_gfpgan_face

    weights = _find_weight('gfpgan_1.4.onnx')
    task = Path(__file__).resolve().parents[4]/'apps/web-studio/public/face/face_landmarker.task'
    if not weights or not task.is_file():
        return None
    vision=mp.tasks.vision
    opts=vision.FaceLandmarkerOptions(base_options=mp.tasks.BaseOptions(model_asset_path=str(task)),
                                      num_faces=1, min_face_detection_confidence=.45)
    limit=512
    span=max(16,round(height*.214))
    x0=int(mid-span/2)
    y0=int(top+height*.095-span/2)
    factor=limit/span
    transform=np.array([[factor,0,-x0*factor],[0,factor,-y0*factor]],dtype=np.float64)
    view=cv2.warpAffine(image,transform,(limit,limit),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REFLECT)
    with vision.FaceLandmarker.create_from_options(opts) as detector:
        def detect(bgr):
            result=detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(bgr,cv2.COLOR_BGR2RGB)))
            if not result.face_landmarks:
                return None
            return np.array([(p.x,p.y) for p in result.face_landmarks[0]],np.float32)*limit
        pts=detect(view)
        if pts is None or len(pts)<478:
            return None
        eyes=pts[[468,473]]
        dx,dy=eyes[1]-eyes[0]
        if dx<24 or dx/factor>108:
            return None
        a,b=142*np.array([dx,dy])/(dx*dx+dy*dy)
        matrix=np.array([[a,b,0],[-b,a,0]],np.float32)
        matrix[:,2]=np.array([256,240])-matrix[:,:2]@eyes.mean(axis=0)
        original=cv2.warpAffine(view,matrix,(limit,limit),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REFLECT)
        detail=run_gfpgan_face(_get_sess(weights),original)
        enhanced=detect(detail)
        if enhanced is None:
            return None
        # Warp high frequency data into the measured feature locations using
        # a smooth displacement field. No changes to source proportions.
        predicted=pts@matrix[:,:2].T+matrix[:,2]
        key=[33,133,362,263,1,61,291,13,14,152,468,473,70,300]
        shift=enhanced[key]-predicted[key]
        error=float(np.sqrt((shift**2).sum(1).mean()))
        if error>18:
            return None
        y,x=np.indices((limit,limit),dtype=np.float32)
        sx=np.zeros_like(x)
        sy=np.zeros_like(x)
        total=np.full_like(x,.02)
        for (px,py),(u,v) in zip(predicted[key],shift):
            strength=np.exp(-((px-x)**2+(py-y)**2)/(2*24**2))
            sx+=strength*u
            sy+=strength*v
            total+=strength
        warped=cv2.remap(detail,x+sx/total,y+sy/total,cv2.INTER_CUBIC)
        delta=warped.astype(np.float32)-original.astype(np.float32)
        fine=delta-cv2.GaussianBlur(delta,(0,0),11)
        focus=np.clip((1-((x-256)/176)**2-((y-278)/209)**2)*4,0,1)
        correction=(np.clip(fine,-72,72)*.82+np.clip(delta,-27,27)*.23)*focus[:,:,None]
        recovered=cv2.warpAffine(correction,matrix,(limit,limit),flags=cv2.INTER_CUBIC|cv2.WARP_INVERSE_MAP)
        merged=np.clip(view.astype(np.float32)+recovered,0,255).astype(np.uint8)
        ok,buf=cv2.imencode('.jpg',merged,[cv2.IMWRITE_JPEG_QUALITY,97])
        if not ok:
            return None
        return dict(method='GFPGAN-1.4-residual',left=x0,top=y0,span=span,height=image.shape[0],
                    rmsPx=round(error,3),jpeg=base64.b64encode(buf).decode('ascii'))
