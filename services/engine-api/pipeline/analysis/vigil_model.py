"""Desktop profile. One source, local weights only, optional cached Gemma analysis."""
import argparse
import base64
import hashlib
import json
import os
import tempfile
from pathlib import Path

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", YOLO_OFFLINE="true",
                  YOLO_AUTOINSTALL="false", HF_HUB_DISABLE_TELEMETRY="1")
import cv2
import numpy as np


def garment(image, used, profile=None):
    import universal_extract as cv
    h, w = image.shape[:2]
    weights = Path(os.getenv("VIGIL_WEIGHTS_DIR", cv.WEIGHTS_DIR))

    def predict(kind):
        path = weights / f"yolo26m-{kind}.pt"
        if not path.is_file():
            raise FileNotFoundError(path.name)
        pred = cv.YOLO(str(path)).predict(image, classes=[0], device="cpu",
                                          conf=.38, verbose=False, save=False)[0]
        if len(pred.boxes) != 1:
            raise ValueError("ambiguous person")
        used.append("YOLO26-" + kind)
        return pred

    seg = predict("seg")
    mask = cv2.resize(seg.masks.data[0].cpu().numpy(), (w, h)) > .5
    pose = predict("pose").keypoints.data[0].cpu().numpy()
    if min(pose[[5, 6, 11, 12], 2]) < .5:
        raise ValueError("uncertain torso")
    # Keep the collar, hands, sleeves and uncertain silhouettes untouched.
    torso = pose[[5, 6, 12, 11], :2]
    torso = torso.mean(0) + (torso - torso.mean(0)) * [.79, .89]
    gate = np.zeros((h, w), np.uint8)
    cv2.fillConvexPoly(gate, torso.astype(np.int32), 1)
    gate[~mask] = 0
    for x, y, confidence in pose[[9, 10]]:
        if confidence > .25:
            cv2.circle(gate, (round(x), round(y)), max(4, round(.065*h)), 0, -1)
    x, y, width, height = cv2.boundingRect(gate)
    if min(width, height) < 16:
        raise ValueError("small torso")
    mode = os.getenv("VIGIL_DEPTH", "v3")
    depth = None
    if mode in {"dual", "v2", "v3"}:
        from desktop_depth import estimate
        try:
            depth = estimate(image, mask, used, mode)
        except RuntimeError:
            print("Large depth unavailable, using original pipeline", flush=True)
    large = depth is not None
    if not large:
        with tempfile.TemporaryDirectory() as temp:
            depth, _ = cv.estimate_dual_depth(image, Path(temp), offline=True, used=used)
    if not np.isfinite(depth).all():
        raise ValueError("invalid depth")
    if profile is not None:
        try:
            from region_atlas import atlas
            profile["regionAtlas"] = atlas(image, mask, pose, depth, profile.get("details", {}))
        except Exception as exc:
            profile["vigilModel"]["atlasSkip"] = type(exc).__name__
            print("Region scan unavailable:", exc, flush=True)
    # Band-pass the relative depth. Reject large steps at occlusions.
    roi = np.s_[y:y+height, x:x+width]
    d = depth[roi]
    folds = d - cv2.GaussianBlur(d, (0, 0), max(2, height/24))
    detail = np.zeros_like(folds)
    sr = weights / cv.PLKSR_ONNX.name
    if not sr.exists():
        sr = cv.PLKSR_ONNX
    if sr.is_file() and max(width, height) <= 384:
        try:
            from gpu_runtime import create_onnx_session
            net, _ = create_onnx_session(sr, preferred="auto")
        except Exception:
            net = cv.ort.InferenceSession(str(sr), providers=["CPUExecutionProvider"])
        patch = cv.run_tiled_sr_4x(net, image[roi])
        gray = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY).astype(np.float32)
        detail = cv2.resize(gray - cv2.GaussianBlur(gray, (0, 0), 3),
                            (width, height), interpolation=cv2.INTER_AREA)
        used.append("Real-PLKSR-4x")
    fade = cv2.distanceTransform(gate, cv2.DIST_L2, 5)[roi]
    strength = np.clip(fade / max(3, width*.07), 0, 1) * np.clip(1-np.abs(folds)/.08, 0, 1)
    signal = np.rint(np.clip(420*folds + .65*detail, -18, 18)*strength).astype(np.int8)
    if not signal.any():
        raise ValueError("flat reference")
    result = dict(box=[x/w, y/h, width/w, height/h], width=width, height=height,
                  data=base64.b64encode(signal.tobytes()).decode("ascii"))
    if large:
        # Low-frequency displacement, independent from SR texture and shadows.
        radius = max(1., height/75)
        relief = cv2.GaussianBlur(folds*strength, (0,0), radius)
        relief *= np.clip(fade / max(3, width*.08), 0, 1)
        delta = np.rint(np.clip(520*relief, -18, 18)).astype(np.int8)
        # A relative shin-to-thigh slope is more stable than treating inverse
        # depth as metres. Only estimate stance when both legs are separated.
        rows = np.flatnonzero(mask.any(axis=1))
        def band(t):
            j = round(rows[0]+(rows[-1]-rows[0])*t)
            ids = np.flatnonzero(mask[j])
            if len(ids) < .025*h or np.ptp(ids) > .37*h:
                return None
            return float(np.median(depth[j,ids]))
        levels = [band(t) for t in (.60,.64,.81,.86,.90)]
        def separated(t):
            row = round(rows[0]+(rows[-1]-rows[0])*t)
            gaps = np.diff(np.flatnonzero(mask[row]))
            return np.max(gaps, initial=0) > .008*h
        if None not in levels and sum(map(separated, (.72,.81,.86,.9))) >= 2:
            result["stance"] = float(np.median(levels[2:])-np.mean(levels[:2]))
        result["relief"] = base64.b64encode(delta.tobytes()).decode("ascii")
    return result


def build(image, cached=None):
    if cached:
        result = json.loads(cached.read_text(encoding="utf8"))
        if result["sha256"] != hashlib.sha256(image.read_bytes()).hexdigest():
            raise ValueError("profile mismatch")
    else:
        from gemma_details import analyze
        result = analyze(image)
    used = []
    info = result["vigilModel"] = dict(models=used, cached=bool(cached), applied=False)
    result.pop("regionAtlas", None)
    result.pop("clothField", None)
    frame = None
    try:
        frame = cv2.imdecode(np.frombuffer(image.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
        if max(frame.shape[:2]) > 1536:
            scale = 1536/max(frame.shape[:2])
            frame = cv2.resize(frame, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        result["clothField"] = garment(frame, used, result)
        info["applied"] = True
    except Exception as exc:
        info["skip"] = type(exc).__name__
        print("Using base profile:", exc, flush=True)
    from cloth_parse import attach
    if frame is not None:
        attach(result, frame)
    from garment_graph import build_graph
    result["garmentGraph"] = build_graph(result)
    return result


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("image", type=Path)
    args.add_argument("output", type=Path)
    args.add_argument("--cached", type=Path)
    opt = args.parse_args()
    profile = build(opt.image, opt.cached)
    opt.output.write_text(json.dumps(profile), encoding="utf8")
    print(profile["vigilModel"])
