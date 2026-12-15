"""Optional local high-resolution human matte for Vigil's offline profile."""
import os
from pathlib import Path
import cv2
import numpy as np


def session():
    local = Path(__file__).resolve().parent / 'weights'
    model = Path(os.environ.get('VIGIL_WEIGHTS_DIR', str(local))) / 'birefnet_lite.onnx'
    if not model.is_file():
        return None
    try:
        from gpu_runtime import create_onnx_session
        sess, _ = create_onnx_session(model, preferred='auto', cpu_threads=6)
        return sess
    except Exception:
        import onnxruntime as ort
        options = ort.SessionOptions()
        options.intra_op_num_threads = min(6, os.cpu_count() or 2)
        return ort.InferenceSession(str(model), options, providers=['CPUExecutionProvider'])


def infer(bgr,net):
    h,w=bgr.shape[:2]
    rgb=cv2.cvtColor(bgr,cv2.COLOR_BGR2RGB)
    x=cv2.resize(rgb,(1024,1024),interpolation=cv2.INTER_LINEAR).astype(np.float32)/255
    x=(x-np.float32([.485,.456,.406]))/np.float32([.229,.224,.225])
    logits=net.run(None,{net.get_inputs()[0].name:x.transpose(2,0,1)[None]})[0].squeeze()
    alpha=1/(1+np.exp(-np.clip(logits,-30,30)))
    alpha=cv2.resize(alpha,(w,h),interpolation=cv2.INTER_LINEAR)
    coverage=float((alpha>.5).mean())
    if not .005<coverage<.97:
        raise ValueError('Unreliable foreground coverage')
    # Refine only the uncertain band, including fine hair and sleeve openings.
    r=max(2,round(max(h,w)/400))
    if hasattr(cv2,'ximgproc'):
        filtered=cv2.ximgproc.guidedFilter(rgb.astype(np.float32)/255,alpha,r,.002)
        alpha=np.where((alpha>.015)&(alpha<.985),.7*filtered+.3*alpha,alpha)
    return np.round(255*np.clip((alpha-.02)/.96,0,1)).astype('uint8')


def profile(bgr):
    import base64
    net=session()
    if net is None:
        return None
    mask=infer(bgr,net)
    ok,data=cv2.imencode('.png',mask,[cv2.IMWRITE_PNG_COMPRESSION,7])
    if not ok or data.size>200000:
        return None
    return dict(method='BiRefNet-lite',png=base64.b64encode(data).decode('ascii'))


if __name__=='__main__':
    import sys
    net=session()
    if net is None:
        raise SystemExit('Missing birefnet_lite.onnx under VIGIL_WEIGHTS_DIR')
    for arg in sys.argv[1:]:
        source=Path(arg)
        pixels=cv2.imread(str(source))
        mask=infer(pixels,net)
        target=source.with_name(source.stem+'-alpha.png')
        if not cv2.imwrite(str(target),mask):
            raise OSError(target)
        print(target,flush=True)
