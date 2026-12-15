"""Offline desktop candidates. All outputs have larger values toward the viewer."""
import gc
import json
import os
from pathlib import Path
import sys

import cv2
import numpy as np

V2 = "depth-anything/Depth-Anything-V2-Large-hf"
V3 = "depth-anything/DA3MONO-LARGE"
REV2 = "7581137eff8d4e94f6e796d3baea0e9fa79b22d2"
REV3 = "f465978e618db8cc79c83b8bbf24964857db1875"

_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def _try_onnx_gpu_runner(name: str):
    """Use cross-vendor ONNX GPU session when runtime_choice.json (or env override) selects GPU."""
    mode = os.getenv("VIGIL_DEPTH_RUNTIME", "auto").strip().lower()
    if mode == "cpu":
        return None
    workspace = Path(__file__).resolve().parents[2] / "workspace"
    onnx_file = workspace / "onnx_gpu" / ("da3_mono_large_fp32.onnx" if name == "v3" else "da2_large_fp32.onnx")
    if not onnx_file.is_file():
        return None

    choice_file = workspace / "gpu_cache" / "runtime_choice.json"
    if mode == "auto" and choice_file.is_file():
        try:
            entries = json.loads(choice_file.read_text(encoding="utf-8"))
            prefix = f"{name}:{(REV3 if name == 'v3' else REV2)[:8]}::"
            matched = [v for k, v in entries.items() if k.startswith(prefix)]
            if matched and matched[0].get("chosen") == "cpu":
                return None
        except Exception:
            pass

    try:
        from gpu_runtime import create_onnx_session
        sess, info = create_onnx_session(onnx_file, preferred="auto")
    except Exception:
        return None

    if not info.get("isGpu"):
        return None

    hw = (504, 504) if name == "v3" else (518, 518)
    in_name = sess.get_inputs()[0].name
    out_name = sess.get_outputs()[0].name

    def run_onnx(bgr):
        h, w = bgr.shape[:2]
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        scale=min(hw[1]/w,hw[0]/h)
        nw,nh=max(1,round(scale*w)),max(1,round(scale*h))
        ox,oy=(hw[1]-nw)//2,(hw[0]-nh)//2
        resized=cv2.resize(rgb,(nw,nh),interpolation=cv2.INTER_CUBIC)
        x=cv2.copyMakeBorder(resized,oy,hw[0]-nh-oy,ox,hw[1]-nw-ox,cv2.BORDER_REPLICATE).astype(np.float32)/255.
        x = (x - _MEAN) / _STD
        tensor = x.transpose(2, 0, 1)[None, ...].copy()
        pred = np.squeeze(sess.run([out_name], {in_name: tensor})[0]).astype(np.float32)
        if pred.shape != hw:
            pred=cv2.resize(pred,hw[::-1],interpolation=cv2.INTER_LINEAR)
        out = cv2.resize(pred[oy:oy+nh,ox:ox+nw], (w, h), interpolation=cv2.INTER_CUBIC)
        if not np.isfinite(out).all() or np.ptp(out) < 1e-6:
            raise ValueError("Invalid ONNX depth field")
        return out

    return run_onnx


def load(name):
    gpu_runner = _try_onnx_gpu_runner(name)
    if gpu_runner is not None:
        return gpu_runner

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


def fuse(v2, v3, mask):
    """V3 prior, suppress the auxiliary view at occlusions or noisy edges."""
    if v2.shape != v3.shape or mask.shape != v3.shape:
        raise ValueError("Mismatched maps")
    valid=cv2.erode(mask.astype(np.uint8), np.ones((5,5),np.uint8))
    def noise(d):
        return cv2.GaussianBlur(np.abs(d-cv2.GaussianBlur(d,(0,0),1.4)),(0,0),2)
    agreement=np.exp(-np.square((v2-v3)/.14))
    weight=valid*agreement*np.clip(.32+4*(noise(v3)-noise(v2)),0,.55)
    return (v3+weight*(v2-v3)).astype(np.float32)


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
    return fuse(*fields, mask) if len(fields)==2 else fields[0]
