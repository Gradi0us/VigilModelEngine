"""Local SegFormer parsing. Class IDs follow Xenova/segformer_b2_clothes."""
import base64
import hashlib
from functools import lru_cache
from pathlib import Path
import cv2
import numpy as np

SHA = '12aee5578c95cd43706062d9a37e7359b320c147c92c437681c730a580716ef4'
PATH = Path(__file__).resolve().parents[2]/'workspace/segformer-clothes.onnx'


@lru_cache(maxsize=1)
def network():
    import onnxruntime as ort
    with PATH.open('rb') as file:
        if hashlib.file_digest(file, 'sha256').hexdigest() != SHA:
            raise ValueError('Unexpected clothes parser weights')
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 5
    return ort.InferenceSession(str(PATH), opts, providers=['CPUExecutionProvider'])


def classify(bgr):
    net = network()
    rgb = cv2.resize(bgr, (512, 512))[:, :, ::-1].astype(np.float32)/255
    x = ((rgb-[.485,.456,.406])/[.229,.224,.225]).astype(np.float32)
    def predict(image):
        return net.run(None, {net.get_inputs()[0].name: image.transpose(2,0,1)[None].copy()})[0][0]
    scores = predict(x)
    mirror = predict(x[:, ::-1])[:, :, ::-1]
    for i in (9, 12, 14):
        mirror[[i,i+1]] = mirror[[i+1,i]]
    return (scores+mirror)*.5


def parse(bgr):
    h,w = bgr.shape[:2]
    scale = min(1., 768/max(h,w))
    size = (max(1,round(w*scale)), max(1,round(h*scale)))
    image = cv2.resize(bgr, size, interpolation=cv2.INTER_AREA)
    logits = classify(bgr)
    prob = np.exp(logits-logits.max(0))
    prob /= prob.sum(0)
    labels = cv2.resize(prob.transpose(1,2,0), size).argmax(2).astype(np.uint8)
    # Grow the arm mask only within uncertain pixels next to strong seeds.
    # Graph cut aligns it to the local skin/fabric boundary at cuffs.
    arm = cv2.resize(prob[14]+prob[15], size)
    seed = arm>.85
    if seed.sum()>24 and (arm<.02).sum()>24:
        band = cv2.dilate((arm>.16).astype(np.uint8),np.ones((7,7),np.uint8))>0
        gc = np.where(seed,1,np.where(arm>.38,3,np.where(band,2,0))).astype(np.uint8)
        cv2.setRNGSeed(658)
        cv2.grabCut(image,gc,None,None,None,2,cv2.GC_INIT_WITH_MASK)
        labels[(gc%2==1)&(arm>.015)] = 14
    # A single arm id is deliberate: sides are decided in camera coordinates.
    labels[labels==15] = 14
    return dict(model='SegFormer-B2-clothes', width=size[0],height=size[1],
                classes=base64.b64encode(labels.tobytes()).decode(),
                counts=np.bincount(labels.ravel(),minlength=18).tolist())


def attach(result, frame):
    result.pop('clothParse',None)
    try:
        result['clothParse'] = parse(frame)
        result['vigilModel']['models'].append('SegFormer-B2-clothes')
    except Exception as exc:
        result['vigilModel']['parseSkip'] = type(exc).__name__
