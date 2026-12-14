"""Extract 4x SR plates, YOLO26-Pose+Seg keypoints/masks, DA3+DA2-Base fused depth & normals, and 1:1 silhouette metrics."""
import json
import os
import subprocess
import sys
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import cv2
import numpy as np
import onnxruntime as ort
import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModelForDepthEstimation
from ultralytics import YOLO

HERE = Path(__file__).resolve().parent
SHOWCASE = HERE.parent
REF_PATH = SHOWCASE / "public" / "reference.jpg"
WEIGHTS_DIR = HERE / "weights"
VENV_TFLITE_PY = Path(r"D:\Vivo\.venv_tflite\Scripts\python.exe")
PLKSR_ONNX = Path(r"D:\Vivo\vigil_bench\zoom_models\real_plksr_detail_4x_fp16.onnx")


def run_tiled_sr_4x(sess, img_bgr, tile=192, overlap=16):
    """Run 4x Real-PLKSR super-resolution ONNX cleanly on CPU using overlapping tiles."""
    in_name = sess.get_inputs()[0].name
    h, w = img_bgr.shape[:2]
    rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    out_acc = np.zeros((h * 4, w * 4, 3), dtype=np.float32)
    out_w = np.zeros((h * 4, w * 4, 1), dtype=np.float32)

    step = tile - overlap * 2
    ys = list(range(0, max(1, h - tile + 1), step))
    if not ys or ys[-1] + tile < h:
        ys.append(max(0, h - tile))
    xs = list(range(0, max(1, w - tile + 1), step))
    if not xs or xs[-1] + tile < w:
        xs.append(max(0, w - tile))

    for y0 in ys:
        y1 = min(h, y0 + tile)
        y0 = max(0, y1 - tile)
        for x0 in xs:
            x1 = min(w, x0 + tile)
            x0 = max(0, x1 - tile)
            patch = rgb[y0:y1, x0:x1]
            ten = np.transpose(patch, (2, 0, 1))[None, ...].astype(np.float32)
            pred = sess.run(None, {in_name: ten})[0][0]
            pred = np.clip(np.transpose(pred, (1, 2, 0)), 0.0, 1.0)
            ph, pw = pred.shape[:2]
            wy = np.hanning(ph)[:, None] if ph > 8 else np.ones((ph, 1), np.float32)
            wx = np.hanning(pw)[None, :] if pw > 8 else np.ones((1, pw), np.float32)
            w_mask = np.maximum((wy * wx)[..., None], 0.05).astype(np.float32)
            out_acc[y0 * 4 : y1 * 4, x0 * 4 : x1 * 4] += pred * w_mask
            out_w[y0 * 4 : y1 * 4, x0 * 4 : x1 * 4] += w_mask

    sr_rgb = np.clip(out_acc / np.maximum(out_w, 1e-6), 0.0, 1.0)
    return cv2.cvtColor((sr_rgb * 255.0).astype(np.uint8), cv2.COLOR_RGB2BGR)


def run_da2_base(panels_dict):
    """Run Depth Anything V2 Base (fallback Small) via Transformers on CPU."""
    for model_id in ("depth-anything/Depth-Anything-V2-Base-hf", "depth-anything/Depth-Anything-V2-Small-hf"):
        try:
            print(f"[DA2] Loading {model_id}...", flush=True)
            proc = AutoImageProcessor.from_pretrained(model_id)
            model = AutoModelForDepthEstimation.from_pretrained(model_id)
            model.eval()
            out_depths = {}
            for name, img_bgr in panels_dict.items():
                h, w = img_bgr.shape[:2]
                rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
                inputs = proc(images=rgb, return_tensors="pt")
                with torch.no_grad():
                    pred = model(**inputs).predicted_depth
                    pred = torch.nn.functional.interpolate(
                        pred.unsqueeze(1), size=(h, w), mode="bicubic", align_corners=False
                    ).squeeze().cpu().numpy()
                mn, mx = float(pred.min()), float(pred.max())
                out_depths[name] = ((pred - mn) / max(mx - mn, 1e-6)).astype(np.float32)
            return model_id, out_depths
        except Exception as exc:
            print(f"[WARN] Failed {model_id}: {exc}", flush=True)
    raise RuntimeError("Could not load any Depth Anything V2 model")


def depth_to_normal_bgr(depth, strength=3.2):
    """Compute Tangent Space Normal Map (BGR uint8 for OpenCV PNG write) from [0..1] depth."""
    # Smooth tiny quantization noise before differentiating
    d = cv2.GaussianBlur(depth.astype(np.float32), (5, 5), 0.9)
    gx = cv2.Sobel(d, cv2.CV_32F, 1, 0, ksize=3) * strength
    gy = cv2.Sobel(d, cv2.CV_32F, 0, 1, ksize=3) * strength
    # In Blender tangent space: +X right, +Y up (so -gy since image Y goes down), +Z out
    nx = -gx
    ny = gy
    nz = np.ones_like(d)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    r = np.clip((nx / ln) * 0.5 + 0.5, 0.0, 1.0)
    g = np.clip((ny / ln) * 0.5 + 0.5, 0.0, 1.0)
    b = np.clip((nz / ln) * 0.5 + 0.5, 0.0, 1.0)
    return (np.stack([b, g, r], axis=2) * 255.0).astype(np.uint8)


def segment_foreground(img_bgr, yolo_seg_model):
    """Combine YOLO26-Seg person instance mask with studio background distance matte."""
    h, w = img_bgr.shape[:2]
    # 1. Studio background color sampled from four corners
    corners = np.concatenate(
        [
            img_bgr[:24, :24].reshape(-1, 3),
            img_bgr[:24, -24:].reshape(-1, 3),
            img_bgr[-24:, :24].reshape(-1, 3),
            img_bgr[-24:, -24:].reshape(-1, 3),
        ],
        axis=0,
    )
    bg_col = np.median(corners, axis=0).astype(np.float32)
    dist = np.linalg.norm(img_bgr.astype(np.float32) - bg_col[None, None, :], axis=2)
    bg_mask = (dist > 15.5).astype(np.uint8)

    # 2. YOLO26-Seg person mask (catches pale cream clothes close to grey studio backdrop)
    res = yolo_seg_model.predict(img_bgr, classes=[0], conf=0.25, verbose=False)[0]
    yolo_mask = np.zeros((h, w), dtype=np.uint8)
    if res.masks is not None and len(res.masks.data) > 0:
        # Pick largest person mask
        areas = [float(m.sum()) for m in res.masks.data]
        best_m = res.masks.data[int(np.argmax(areas))].cpu().numpy()
        yolo_mask = (cv2.resize(best_m, (w, h), interpolation=cv2.INTER_LINEAR) > 0.35).astype(np.uint8)

    # Fuse: keep bg_mask pixels OR yolo_mask pixels that aren't clearly flat backdrop
    combined = np.where((bg_mask > 0) | ((yolo_mask > 0) & (dist > 6.5)), 1, 0).astype(np.uint8)
    # Morphological cleanup + keep largest connected component
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    combined = cv2.morphologyEx(combined, cv2.MORPH_CLOSE, kernel)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(combined)
    if n > 1:
        best = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        combined = (labels == best).astype(np.uint8)
    return combined * 255


def detect_yolo26_pose(img_bgr, yolo_pose_model):
    """Run YOLO26-Pose and return 17 COCO keypoints dict normalized to [0..1] + pixels."""
    h, w = img_bgr.shape[:2]
    res = yolo_pose_model.predict(img_bgr, conf=0.20, verbose=False)[0]
    names = [
        "nose", "left_eye", "right_eye", "left_ear", "right_ear",
        "left_shoulder", "right_shoulder", "left_elbow", "right_elbow",
        "left_wrist", "right_wrist", "left_hip", "right_hip",
        "left_knee", "right_knee", "left_ankle", "right_ankle",
    ]
    out = {}
    if res.keypoints is not None and len(res.keypoints.xy) > 0:
        pts = res.keypoints.xy[0].cpu().numpy()
        confs = res.keypoints.conf[0].cpu().numpy() if res.keypoints.conf is not None else np.ones(17)
        for nm, (px, py), cf in zip(names, pts, confs):
            out[nm] = {
                "px": [float(px), float(py)],
                "norm": [round(float(px / w), 4), round(float(py / h), 4)],
                "conf": round(float(cf), 3),
            }
    return out


def measure_120_slices(mask, kpts, height_m=1.80):
    """Extract tight bbox, 120 horizontal silhouette widths, inner torso widths, and metric joint heights."""
    ys, xs = np.where(mask > 127)
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())
    px_h = max(1, y1 - y0 + 1)
    m_per_px = height_m / px_h
    mid_x = 0.5 * (x0 + x1)

    slices = []
    for i in range(120):
        frac_z = i / 119.0  # 0.0 = soles (y1) -> 1.0 = crown (y0)
        py = int(round(y1 - frac_z * (px_h - 1)))
        row = mask[py, x0 : x1 + 1] > 127
        hits = np.where(row)[0]
        if len(hits) == 0:
            slices.append({"z_m": round(frac_z * height_m, 4), "w_m": 0.0, "inner_w_m": 0.0, "x_l": 0.0, "x_r": 0.0})
            continue
        xl_px = x0 + int(hits[0])
        xr_px = x0 + int(hits[-1])
        w_m = (xr_px - xl_px) * m_per_px

        # Detect inner torso width when background gaps separate arms from torso
        # Find contiguous True runs in row
        padded = np.concatenate([[False], row, [False]])
        starts = np.where(~padded[:-1] & padded[1:])[0]
        ends = np.where(padded[:-1] & ~padded[1:])[0] - 1
        runs = [(int(s), int(e)) for s, e in zip(starts, ends) if (e - s) >= 4]
        if len(runs) >= 2:
            # Pick run containing or closest to bbox center
            center_local = mid_x - x0
            best_run = min(runs, key=lambda r: abs(0.5 * (r[0] + r[1]) - center_local))
            inner_w_m = (best_run[1] - best_run[0]) * m_per_px
        else:
            inner_w_m = w_m

        slices.append(
            {
                "z_m": round(frac_z * height_m, 4),
                "w_m": round(float(w_m), 4),
                "inner_w_m": round(float(inner_w_m), 4),
                "x_l": round(float((xl_px - mid_x) * m_per_px), 4),
                "x_r": round(float((xr_px - mid_x) * m_per_px), 4),
            }
        )

    def width_at(frac):
        idx = min(119, max(0, int(round(frac * 119))))
        return slices[idx]["w_m"], slices[idx]["inner_w_m"]

    joint_z = {}
    for nm, info in kpts.items():
        if info["conf"] > 0.25:
            py = info["px"][1]
            joint_z[nm] = round(float((y1 - py) * m_per_px), 4)

    return {
        "bbox_px": [x0, y0, x1, y1],
        "m_per_px": round(float(m_per_px), 6),
        "total_w_m": round(float((x1 - x0 + 1) * m_per_px), 4),
        "total_h_m": height_m,
        "joint_z_m": joint_z,
        "key_widths_m": {
            "hairpin_top": width_at(0.955)[0],
            "head": width_at(0.905)[0],
            "shoulder": width_at(0.785)[0],
            "waist_outer": width_at(0.625)[0],
            "waist_inner": width_at(0.625)[1],
            "hip": width_at(0.545)[1],
            "mid_skirt": width_at(0.350)[0],
            "hem": width_at(0.140)[0],
            "boots": width_at(0.035)[0],
        },
        "slices": slices,
    }


def make_inpainted_plate(img_bgr, mask, depth, bbox, out_w=1024, out_h=2048):
    """Tight-crop to figure bbox, inpaint/dilate foreground 32px outward to eliminate backdrop bleed, and resize."""
    x0, y0, x1, y1 = bbox
    crop_img = img_bgr[y0 : y1 + 1, x0 : x1 + 1]
    crop_msk = mask[y0 : y1 + 1, x0 : x1 + 1] > 127
    crop_dep = depth[y0 : y1 + 1, x0 : x1 + 1]

    # Nearest-pixel dilation outside foreground mask so grazing 3D edges never sample grey studio backdrop
    inpaint_img = crop_img.copy()
    cur_m = crop_msk.copy()
    for _ in range(36):
        dil = cv2.dilate(cur_m.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        border = dil & (~cur_m)
        if not border.any():
            break
        # Average 3x3 neighbor foreground pixels
        acc = np.zeros_like(inpaint_img, dtype=np.float32)
        cnt = np.zeros(cur_m.shape, dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                sh_m = np.roll(np.roll(cur_m, dy, axis=0), dx, axis=1)
                sh_i = np.roll(np.roll(inpaint_img, dy, axis=0), dx, axis=1)
                acc += sh_i * sh_m[..., None]
                cnt += sh_m
        fill = border & (cnt > 0)
        inpaint_img[fill] = (acc[fill] / cnt[fill][:, None]).astype(np.uint8)
        cur_m = cur_m | fill

    proj_rgb = cv2.resize(inpaint_img, (out_w, out_h), interpolation=cv2.INTER_CUBIC)
    proj_msk = cv2.resize(crop_msk.astype(np.uint8) * 255, (out_w, out_h), interpolation=cv2.INTER_NEAREST)
    proj_dep = cv2.resize(crop_dep.astype(np.float32), (out_w, out_h), interpolation=cv2.INTER_CUBIC)
    proj_nrm = depth_to_normal_bgr(proj_dep, strength=3.6)
    return proj_rgb, proj_msk, proj_dep, proj_nrm


def build_frontal_face_plate(sr_front, sr_face, kpts_front, kpts_face, depth_front, out_size=1024):
    """Build 1024x1024 dead-front face projection plate + exact landmarks + LAB skin color transfer from sr_face."""
    hf, wf = sr_front.shape[:2]
    le = np.array(kpts_front["left_eye"]["px"])
    re = np.array(kpts_front["right_eye"]["px"])
    nose = np.array(kpts_front["nose"]["px"])
    eye_mid = 0.5 * (le + re)
    iod = float(np.linalg.norm(le - re))
    # Crop centered on face: width ~ 3.4 * iod, height ~ 4.0 * iod so hairline, ears, chin, neck fit cleanly
    crop_w = max(int(round(iod * 3.8)), 160)
    crop_h = crop_w
    cx = int(round(eye_mid[0]))
    cy = int(round(eye_mid[1] + iod * 0.18))
    x0 = max(0, cx - crop_w // 2)
    y0 = max(0, cy - crop_h // 2)
    x1 = min(wf, x0 + crop_w)
    y1 = min(hf, y0 + crop_h)

    face_crop = sr_front[y0:y1, x0:x1]
    dep_crop = depth_front[y0:y1, x0:x1]
    plate = cv2.resize(face_crop, (out_size, out_size), interpolation=cv2.INTER_CUBIC)
    plate_dep = cv2.resize(dep_crop.astype(np.float32), (out_size, out_size), interpolation=cv2.INTER_CUBIC)

    # Transfer rich skin contrast/color statistics from high-res sr_face portrait cheek/forehead region
    nose_p = np.array(kpts_face["nose"]["px"])
    le_p = np.array(kpts_face["left_eye"]["px"])
    re_p = np.array(kpts_face["right_eye"]["px"])
    p_iod = max(20.0, float(np.linalg.norm(le_p - re_p)))
    px0 = max(0, int(nose_p[0] - p_iod * 0.9))
    py0 = max(0, int(nose_p[1] - p_iod * 0.8))
    px1 = min(sr_face.shape[1], int(nose_p[0] + p_iod * 0.9))
    py1 = min(sr_face.shape[0], int(nose_p[1] + p_iod * 0.9))
    ref_skin_patch = sr_face[py0:py1, px0:px1]

    # Sample median clean cheek skin color (avoid dark eyebrows/eyes by taking upper 65th percentile luminance)
    lab_patch = cv2.cvtColor(ref_skin_patch, cv2.COLOR_BGR2LAB)
    bright_mask = lab_patch[:, :, 0] > np.percentile(lab_patch[:, :, 0], 55)
    skin_bgr = np.median(ref_skin_patch[bright_mask], axis=0)
    skin_rgb = [round(float(skin_bgr[2] / 255.0), 4), round(float(skin_bgr[1] / 255.0), 4), round(float(skin_bgr[0] / 255.0), 4)]

    # Subtle unsharp detail boost on plate
    blur = cv2.GaussianBlur(plate, (0, 0), 2.0)
    plate = cv2.addWeighted(plate, 1.25, blur, -0.25, 0)
    plate_nrm = depth_to_normal_bgr(plate_dep, strength=3.2)

    def to_plate_uv(px_pt):
        u = (px_pt[0] - x0) / max(1, (x1 - x0))
        v = 1.0 - (px_pt[1] - y0) / max(1, (y1 - y0))  # v=0 bottom, v=1 top
        return [round(float(u), 4), round(float(v), 4)]

    # Estimate mouth center below nose based on facial canon (~0.85 * iod below eye line, or ~0.48 * iod below nose)
    mouth_px = np.array([nose[0], nose[1] + iod * 0.56])
    chin_px = np.array([nose[0], nose[1] + iod * 1.18])
    landmarks = {
        "eye_l": to_plate_uv(le),
        "eye_r": to_plate_uv(re),
        "nose_tip": to_plate_uv(nose),
        "mouth_center": to_plate_uv(mouth_px),
        "chin": to_plate_uv(chin_px),
        "skin_rgb_srgb": skin_rgb,
        "plate_size": out_size,
    }
    return plate, plate_dep, plate_nrm, landmarks


def main():
    WEIGHTS_DIR.mkdir(parents=True, exist_ok=True)
    ref = cv2.imread(str(REF_PATH))
    if ref is None:
        raise FileNotFoundError(f"Missing reference image: {REF_PATH}")

    # 1. Crop the 5 panels cleanly
    crops = {
        "3q": ref[:, 0:285],
        "front": ref[:, 285:495],
        "back": ref[:, 495:695],
        "face": ref[0:360, 700:1024],
        "detail": ref[365:576, 700:1024],
    }
    for name, img in crops.items():
        cv2.imwrite(str(HERE / f"panel_{name}.png"), img)

    # 2. Real-PLKSR 4x Super-Resolution ONNX on CPU
    print("[1/5] Running Real-PLKSR 4x Super-Resolution ONNX...", flush=True)
    plksr_sess = ort.InferenceSession(str(PLKSR_ONNX), providers=["CPUExecutionProvider"])
    sr_panels = {}
    for name in ("front", "back", "face", "detail"):
        sr = run_tiled_sr_4x(plksr_sess, crops[name])
        sr_panels[name] = sr
        cv2.imwrite(str(HERE / f"sr_{name}.png"), sr)
        print(f"   SR 4x {name}: {crops[name].shape[:2]} -> {sr.shape[:2]}", flush=True)

    # 3. YOLO26-Pose + YOLO26-Seg (latest Ultralytics v26)
    print("[2/5] Running YOLO26m-Pose & YOLO26m-Seg...", flush=True)
    yolo_pose = YOLO(str(WEIGHTS_DIR / "yolo26m-pose.pt"))
    yolo_seg = YOLO(str(WEIGHTS_DIR / "yolo26m-seg.pt"))

    mask_front = segment_foreground(sr_panels["front"], yolo_seg)
    mask_back = segment_foreground(sr_panels["back"], yolo_seg)
    cv2.imwrite(str(HERE / "mask_front.png"), mask_front)
    cv2.imwrite(str(HERE / "mask_back.png"), mask_back)

    kpts_front = detect_yolo26_pose(sr_panels["front"], yolo_pose)
    kpts_back = detect_yolo26_pose(sr_panels["back"], yolo_pose)
    kpts_face = detect_yolo26_pose(sr_panels["face"], yolo_pose)

    # 4. Depth Anything V3 TFLite (via D:\Vivo\.venv_tflite) + Depth Anything V2 Base
    print("[3/5] Running Depth Anything V3 TFLite + Depth Anything V2 Base...", flush=True)
    panel_order = list(crops.keys())
    da3_in_batch = []
    da3_boxes = []
    for name in panel_order:
        img_bgr = crops[name]
        h, w = img_bgr.shape[:2]
        scale = min(392 / w, 224 / h)
        nw, nh = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
        resized = cv2.resize(img_bgr, (nw, nh), interpolation=cv2.INTER_AREA)
        bg = np.median(img_bgr[:12, :12], axis=(0, 1)).astype(np.uint8)
        canvas = np.full((224, 392, 3), bg, dtype=np.uint8)
        x0 = (392 - nw) // 2
        y0 = (224 - nh) // 2
        canvas[y0 : y0 + nh, x0 : x0 + nw] = resized
        da3_in_batch.append(cv2.cvtColor(canvas, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0)
        da3_boxes.append((x0, y0, nw, nh, h, w))
    np.save(str(HERE / "da3_inputs.npy"), np.stack(da3_in_batch, axis=0))

    subprocess.run([str(VENV_TFLITE_PY), str(HERE / "run_da3_tflite.py"), str(HERE)], check=True)
    da3_raw = np.load(str(HERE / "da3_outputs.npy"))
    for idx_p, name in enumerate(panel_order):
        x0, y0, nw, nh, h, w = da3_boxes[idx_p]
        crop_d = da3_raw[idx_p, y0 : y0 + nh, x0 : x0 + nw]
        full_d = cv2.resize(crop_d, (w, h), interpolation=cv2.INTER_CUBIC).astype(np.float32)
        mn, mx = float(full_d.min()), float(full_d.max())
        norm_d = (full_d - mn) / max(mx - mn, 1e-6)
        np.save(str(HERE / f"da3_{name}.npy"), norm_d)

    da2_model_id, da2_depths = run_da2_base(crops)

    fused_depths = {}
    for name in crops:
        da3 = np.load(str(HERE / f"da3_{name}.npy"))
        da2 = da2_depths[name]
        # High-frequency micro-relief from DA2 Base + smooth stable macro depth from DA3
        da2_blur = cv2.GaussianBlur(da2, (0, 0), 4.0)
        da2_hp = da2 - da2_blur
        fused = 0.65 * da3 + 0.35 * np.clip(da2 + 0.35 * da2_hp, 0.0, 1.0)
        mn, mx = float(fused.min()), float(fused.max())
        fused = ((fused - mn) / max(mx - mn, 1e-6)).astype(np.float32)
        fused_depths[name] = fused
        np.save(str(HERE / f"depth_{name}.npy"), fused)
        cv2.imwrite(str(HERE / f"normal_{name}.png"), depth_to_normal_bgr(fused, strength=3.4))

    # Upscale fused depth to 4x SR panel dimensions for front & back
    depth_sr_front = cv2.resize(fused_depths["front"], (sr_panels["front"].shape[1], sr_panels["front"].shape[0]), interpolation=cv2.INTER_CUBIC)
    depth_sr_back = cv2.resize(fused_depths["back"], (sr_panels["back"].shape[1], sr_panels["back"].shape[0]), interpolation=cv2.INTER_CUBIC)

    # 5. Measure 120-slice 1:1 Silhouette + Joint Proportions
    print("[4/5] Computing 120-slice silhouette & projection plates...", flush=True)
    meas_front = measure_120_slices(mask_front, kpts_front, height_m=1.80)
    meas_back = measure_120_slices(mask_back, kpts_back, height_m=1.80)
    measurements = {
        "da2_model": da2_model_id,
        "da3_model": "depth_anything_v3_small_392x224_fp32.tflite",
        "sr_model": "real_plksr_detail_4x_fp16.onnx",
        "yolo_models": ["yolo26m-pose.pt", "yolo26m-seg.pt"],
        "front": meas_front,
        "back": meas_back,
    }
    with open(HERE / "reference_measurements.json", "w", encoding="utf-8") as f:
        json.dump(measurements, f, indent=2)

    proj_f_rgb, proj_f_msk, proj_f_dep, proj_f_nrm = make_inpainted_plate(
        sr_panels["front"], mask_front, depth_sr_front, meas_front["bbox_px"]
    )
    proj_b_rgb, proj_b_msk, proj_b_dep, proj_b_nrm = make_inpainted_plate(
        sr_panels["back"], mask_back, depth_sr_back, meas_back["bbox_px"]
    )
    cv2.imwrite(str(HERE / "proj_front_inpaint.png"), proj_f_rgb)
    cv2.imwrite(str(HERE / "proj_front_mask.png"), proj_f_msk)
    np.save(str(HERE / "proj_front_depth.npy"), proj_f_dep)
    cv2.imwrite(str(HERE / "proj_front_normal.png"), proj_f_nrm)

    cv2.imwrite(str(HERE / "proj_back_inpaint.png"), proj_b_rgb)
    cv2.imwrite(str(HERE / "proj_back_mask.png"), proj_b_msk)
    np.save(str(HERE / "proj_back_depth.npy"), proj_b_dep)
    cv2.imwrite(str(HERE / "proj_back_normal.png"), proj_b_nrm)

    proj_bounds = {
        "front_width_m": meas_front["total_w_m"],
        "front_height_m": meas_front["total_h_m"],
        "back_width_m": meas_back["total_w_m"],
        "back_height_m": meas_back["total_h_m"],
    }
    with open(HERE / "proj_bounds.json", "w", encoding="utf-8") as f:
        json.dump(proj_bounds, f, indent=2)

    # Extract real fabric swatches from sr_detail (hand/cuff/robe close-up)
    dh, dw = sr_panels["detail"].shape[:2]
    cv2.imwrite(str(HERE / "swatch_cream_brocade.png"), sr_panels["detail"][int(dh * 0.55) : int(dh * 0.92), int(dw * 0.05) : int(dw * 0.35)])
    cv2.imwrite(str(HERE / "swatch_sage_embroidery.png"), sr_panels["detail"][int(dh * 0.45) : int(dh * 0.90), int(dw * 0.42) : int(dw * 0.68)])
    cv2.imwrite(str(HERE / "swatch_bracer.png"), sr_panels["detail"][int(dh * 0.15) : int(dh * 0.50), int(dw * 0.10) : int(dw * 0.42)])

    # Frontal face projection plate
    face_plate, face_dep, face_nrm, face_lm = build_frontal_face_plate(
        sr_panels["front"], sr_panels["face"], kpts_front, kpts_face, depth_sr_front
    )
    cv2.imwrite(str(HERE / "proj_face_frontal.png"), face_plate)
    np.save(str(HERE / "proj_face_depth.npy"), face_dep)
    cv2.imwrite(str(HERE / "proj_face_normal.png"), face_nrm)
    with open(HERE / "face_landmarks.json", "w", encoding="utf-8") as f:
        json.dump(face_lm, f, indent=2)

    # 6. Build visual diagnostic collage analysis_debug.png
    print("[5/5] Writing analysis_debug.png diagnostic collage...", flush=True)
    viz_h, viz_w = 576, 260
    def prep_pose_viz(img, msk, kpts):
        vis = img.copy()
        edge = cv2.Canny(msk, 50, 150)
        vis[edge > 0] = [0, 255, 120]
        for nm, info in kpts.items():
            if info["conf"] > 0.25:
                px, py = int(info["px"][0]), int(info["px"][1])
                cv2.circle(vis, (px, py), 6, (0, 220, 255), -1)
        return cv2.resize(vis, (viz_w, viz_h))

    c1 = prep_pose_viz(sr_panels["front"], mask_front, kpts_front)
    c2 = cv2.resize(cv2.applyColorMap((fused_depths["front"] * 255).astype(np.uint8), cv2.COLORMAP_INFERNO), (viz_w, viz_h))
    c3 = cv2.resize(cv2.imread(str(HERE / "normal_front.png")), (viz_w, viz_h))
    c4 = prep_pose_viz(sr_panels["back"], mask_back, kpts_back)

    # Face plate with landmark dots
    fp_viz = cv2.resize(face_plate, (viz_h, viz_h))
    for k, uv in face_lm.items():
        if isinstance(uv, list) and len(uv) == 2:
            lx = int(uv[0] * viz_h)
            ly = int((1.0 - uv[1]) * viz_h)
            cv2.circle(fp_viz, (lx, ly), 6, (40, 240, 120), -1)
            cv2.putText(fp_viz, k, (lx + 6, ly), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (40, 240, 120), 1)

    collage = np.concatenate([c1, c2, c3, c4, fp_viz], axis=1)
    cv2.imwrite(str(HERE / "analysis_debug.png"), collage)
    print("ANALYSIS_COMPLETE:", json.dumps(meas_front["key_widths_m"]), "SKIN_RGB:", face_lm["skin_rgb_srgb"])


if __name__ == "__main__":
    main()
