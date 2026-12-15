"""Offline desktop candidates. All outputs have larger values toward the viewer."""
import gc
from pathlib import Path
import sys

import cv2
import numpy as np

V2 = "depth-anything/Depth-Anything-V2-Large-hf"
V3 = "depth-anything/DA3MONO-LARGE"
REV2 = "7581137eff8d4e94f6e796d3baea0e9fa79b22d2"
REV3 = "f465978e618db8cc79c83b8bbf24964857db1875"


def load(name):
    import torch
    from huggingface_hub import snapshot_download
    torch.set_num_threads(min(8, torch.get_num_threads()))
    if name == "v2":
        from transformers import AutoModelForDepthEstimation, AutoImageProcessor
        folder = snapshot_download(V2, revision=REV2, allow_patterns=["*.json","*.safetensors"], local_files_only=True)
        proc = AutoImageProcessor.from_pretrained(folder, local_files_only=True)
        net = AutoModelForDepthEstimation.from_pretrained(folder, local_files_only=True).eval()

        def predict(rgb):
            inputs = proc(images=rgb, return_tensors="pt")
            return net(**inputs).predicted_depth[0].numpy()
    elif name == "v3":
        folder = Path(snapshot_download(V3, revision=REV3, allow_patterns=["*.json","*.safetensors"], local_files_only=True))
        workspace = Path(__file__).resolve().parents[2] / "workspace"
        sys.path[:0] = [str(workspace/"da3-lib"), str(workspace/"da3-src/src")]
        from depth_anything_3.cfg import create_object
        from omegaconf import OmegaConf
        from safetensors.torch import load_file
        cfg = OmegaConf.load(workspace/"da3-src/src/depth_anything_3/configs/da3mono-large.yaml")
        net = create_object(cfg)
        weights = load_file(folder/"model.safetensors")
        net.load_state_dict({k.removeprefix("model."): v for k, v in weights.items()}, assign=True)
        net.eval()

        def predict(rgb):
            h, w = rgb.shape[:2]
            size = tuple(14*max(2, round(36*n/max(h,w))) for n in (w,h))
            x = cv2.resize(rgb, size, interpolation=cv2.INTER_CUBIC).astype(np.float32)/255
            x = (x-np.float32([.485,.456,.406]))/np.float32([.229,.224,.225])
            data = torch.from_numpy(x.transpose(2,0,1).copy())[None,None]
            depth = net(data).depth.squeeze().numpy()
            return 1/np.maximum(depth, 1e-5)
    else:
        raise ValueError(name)

    @torch.inference_mode()
    def run(bgr):
        h, w = bgr.shape[:2]
        field = predict(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
        out = cv2.resize(field, (w,h), interpolation=cv2.INTER_CUBIC)
        if not np.isfinite(out).all() or np.ptp(out) < 1e-6:
            raise ValueError("Invalid depth field")
        return out
    return run


def normalize(data, mask):
    lo, hi = np.percentile(data[mask], [2,98])
    if hi-lo < 1e-6:
        raise ValueError("Insufficient foreground depth variation")
    return np.clip((data-lo)/(hi-lo),0,1).astype(np.float32)


def estimate(image, mask, used, mode):
    fields = []
    for key in (["v2","v3"] if mode=="dual" else [mode]):
        try:
            field = load(key)(image)
            fields.append(normalize(field,mask))
            used.append({"v2":"DA2-Large","v3":"DA3Mono-Large"}[key])
        except Exception as exc:
            print("Unavailable depth candidate", key, exc, flush=True)
        finally:
            gc.collect()
    if not fields:
        raise RuntimeError("No large depth model available")
    return np.mean(fields,axis=0)
