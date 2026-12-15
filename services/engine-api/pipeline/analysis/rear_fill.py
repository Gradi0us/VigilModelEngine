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


MI_SHA = '593eba0b7e04730f1b61c0a3cbca68d97d8d6a7ff5c6a44a7b9d7fcd880fc5ae'
MI_PATH = Path(__file__).resolve().parents[2]/'workspace/migan.onnx'


@lru_cache(maxsize=1)
def second_model():
    import onnxruntime as ort
    with MI_PATH.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != MI_SHA:
            raise ValueError('Unexpected MI-GAN weights')
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    return ort.InferenceSession(str(MI_PATH),opts,providers=['CPUExecutionProvider'])


def repair(raw):
    return restore(raw)[0]


def restore(raw):
    import numpy as np
    src = np.frombuffer(raw, np.uint8).reshape(512,512,4)
    mask = src[:,:,3] == 0
    if not mask.any() or mask.mean() > .18:
        raise ValueError('Invalid seam mask')
    rgb = src[:,:,:3].copy()
    # Estimate reconstruction error on two known strips beside the gap.
    # They are never written to the texture. Their contents can themselves
    # be estimated fabric, so this tests local continuity, not ground truth.
    probe = np.zeros_like(mask)
    cols = np.flatnonzero(mask.any(0))
    if MI_PATH.is_file() and cols[0]>=42 and cols[-1]<470:
        for x in (cols[0]-36,cols[-1]+12):
            probe[64:448,x:x+24] = True
    holes = mask | probe
    predicted = session().run(None, {
        'l_image_': rgb.transpose(2,0,1)[None].astype(np.float32)/255,
        'l_mask_': holes[None,None].astype(np.float32)
    })[0][0].transpose(1,2,0)
    if not np.isfinite(predicted).all():
        raise ValueError('Invalid LaMa result')
    result = np.clip(predicted,0,255).round().astype(np.uint8)
    chosen = 'LaMa'
    if probe.any():
        try:
            candidate = second_model().run(None,{
                'image':rgb.transpose(2,0,1)[None].copy(),
                'mask':(~holes)[None,None].astype(np.uint8)*255
            })[0][0].transpose(1,2,0)
            def error(img):
                delta = img[probe].astype(np.float32)-rgb[probe]
                return float(np.abs(delta).mean())
            if candidate.shape == rgb.shape and error(candidate)+.05 < error(result):
                result = candidate
                chosen = 'MI-GAN'
        except Exception as exc:
            print('MI-GAN unavailable:',type(exc).__name__,flush=True)
    rgb[mask] = result[mask]
    return rgb.tobytes(), chosen
