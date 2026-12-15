"""Local LaMa on a fixed-size, cylindrical rear UV crop. Alpha=0 requests repair."""
from functools import lru_cache
import hashlib
from pathlib import Path

DIGEST = '351e481e287f345b7fbfd026068cfb9ec0c7f24b440e6501458ebe54a833d1a1'


@lru_cache(maxsize=1)
def session():
    import onnxruntime as ort
    path = Path(__file__).resolve().parents[2]/'workspace/lama.onnx'
    with path.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != DIGEST:
            raise ValueError('Unexpected LaMa weights')
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    return ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])


def repair(raw):
    import numpy as np
    src = np.frombuffer(raw, np.uint8).reshape(512,512,4)
    mask = src[:,:,3] == 0
    if not mask.any() or mask.mean() > .18:
        raise ValueError('Invalid seam mask')
    rgb = src[:,:,:3].copy()
    predicted = session().run(None, {
        'l_image_': rgb.transpose(2,0,1)[None].astype(np.float32)/255,
        'l_mask_': mask[None,None].astype(np.float32)
    })[0][0].transpose(1,2,0)
    if not np.isfinite(predicted).all():
        raise ValueError('Invalid LaMa result')
    rgb[mask] = np.clip(predicted[mask],0,255).round()
    return rgb.tobytes()
